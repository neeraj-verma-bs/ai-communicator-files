#!/usr/bin/env node
/**
 * READ-ONLY. Decide which DMS documents can be deleted safely because the same
 * content still exists in another live document.
 *
 * Built for the desktop agent's "missing locally" backlog: folders that were
 * moved on the file server (e.g. OKC_Shared/Development/Shawn's backup →
 * UserData/ssmith/...) left the old documents behind in the DMS next to the
 * newly uploaded copies.
 *
 * Inputs (any mix):
 *   --root "<Group>/<folder>/<folder>"   every live file under that DMS folder
 *                                        (repeatable; group and folder names
 *                                        are matched case-insensitively)
 *   --ids <file.csv>                     documents by id: a CSV whose header
 *                                        has `document_id` and optionally
 *                                        `hash` (the agent's last known content
 *                                        hash of the file, used when the DMS
 *                                        version has no hash) and `local_path`
 *   --out <report.csv>                   per-document report (default
 *                                        deletable-report.csv)
 *
 *   settings: DATABASE_URL in the .env file next to this script
 *   node scripts/check-deletable-docs.js --root "OKC_Shared/Development/Shawn's backup" \
 *        --root "OKC_Shared/Development/Derrick's Backup" --out backups.csv
 *
 * Classes (per file):
 *   SAFE        another live, non-deleted document (outside the checked set)
 *               has identical content (SHA-256 of its current version)
 *   UNIQUE      content known, but no other live document has it: do NOT delete
 *   NO_HASH     no content hash from the DMS or the --ids file: can't prove a
 *               copy exists; do NOT delete
 *   GONE        the document is already deleted or doesn't exist
 * Flags: SHARED (has DocumentShare rows), LOCKED (an edit lock exists).
 *
 * The script never writes to the database: it opens the connection with a
 * secondary-preferred read preference and only runs find/aggregate.
 * Delete what it reports as fully SAFE in the DMS web app (folder delete),
 * so the sync journal, copilot sidecars and thumbnails stay consistent.
 */

// Settings come ONLY from the .env file next to this script, never the shell:
// DATABASE_URL, API_TOKEN, API_ENDPOINT (KEY=value lines, # comments allowed).
const ENV = (() => {
  const file = require('path').join(__dirname, '.env');
  let text;
  try {
    text = require('fs').readFileSync(file, 'utf8');
  } catch {
    console.error(`missing ${file} (it holds DATABASE_URL, API_TOKEN, API_ENDPOINT)`);
    process.exit(2);
  }
  const vars = {};
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (v.length >= 2 && ((v[0] === '"' && v.at(-1) === '"') || (v[0] === "'" && v.at(-1) === "'"))) v = v.slice(1, -1);
    vars[m[1]] = v;
  }
  return vars;
})();

const fs = require('fs');
const { MongoClient, ObjectId } = require('mongodb');

// ---- args ------------------------------------------------------------------
const args = process.argv.slice(2);
const roots = [];
let idsFile = null;
let out = 'deletable-report.csv';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--root') roots.push(args[++i]);
  else if (args[i] === '--ids') idsFile = args[++i];
  else if (args[i] === '--out') out = args[++i];
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}
if (!roots.length && !idsFile) {
  console.error('nothing to check: pass --root "<Group>/<path>" and/or --ids <file.csv>');
  process.exit(2);
}
const uri = ENV.DATABASE_URL;
if (!uri) {
  console.error('DATABASE_URL is not set in .env');
  process.exit(2);
}

// ---- small helpers -----------------------------------------------------------
const bare = h => (typeof h === 'string' && h.length ? h.replace(/^sha256:/i, '').toLowerCase() : null);
const idStr = v => (v == null ? null : String(v));
const csvCell = v => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Minimal CSV reader (quoted fields, commas, CRLF). */
function readCsv(path) {
  const text = fs.readFileSync(path, 'utf8').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const header = rows.shift().map(h => h.trim().toLowerCase());
  return rows.filter(r => r.some(x => x.trim())).map(r => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
}

(async () => {
  const client = new MongoClient(uri, { readPreference: 'secondaryPreferred' });
  await client.connect();
  const db = client.db();
  const docs = db.collection('documents');
  const versions = db.collection('documentVersions');
  const groups = db.collection('groups');

  // Folder-name / path cache for printing locations.
  const nodeCache = new Map(); // id -> {name, parentId, groupId, isFolder, isDeleted}
  async function node(id) {
    const k = idStr(id);
    if (!k) return null;
    if (nodeCache.has(k)) return nodeCache.get(k);
    const d = await docs.findOne(
      { _id: new ObjectId(k) },
      { projection: { name: 1, parentId: 1, groupId: 1, isFolder: 1, isDeleted: 1 } }
    );
    nodeCache.set(k, d);
    return d;
  }
  const groupName = new Map();
  for await (const g of groups.find({}, { projection: { name: 1 } })) groupName.set(idStr(g._id), g.name);
  async function pathOf(id) {
    const parts = [];
    let cur = await node(id);
    let guard = 0;
    let gid = cur ? idStr(cur.groupId) : null;
    while (cur && guard++ < 100) {
      parts.unshift(cur.name);
      cur = cur.parentId ? await node(cur.parentId) : null;
    }
    return `${groupName.get(gid) ?? gid}/${parts.join('/')}`;
  }

  // ---- 1. collect the documents to check ------------------------------------
  const checked = new Map(); // id -> {agentHash, source}
  for (const spec of roots) {
    const [gName, ...names] = spec.split('/').filter(Boolean);
    const gid = [...groupName].find(([, n]) => n.toLowerCase() === gName.toLowerCase())?.[0];
    if (!gid) {
      console.warn(`SKIPPED root ${spec}: group "${gName}" not found`);
      continue;
    }
    let parent = null;
    let missingAt = null;
    for (const n of names) {
      const hit = await docs.findOne(
        { groupId: new ObjectId(gid), parentId: parent, isFolder: true, isDeleted: { $ne: true }, name: n },
        { collation: { locale: 'en', strength: 2 }, projection: { _id: 1 } }
      );
      if (!hit) {
        missingAt = n;
        break;
      }
      parent = hit._id;
    }
    // A root that is already deleted (or misspelled) must not abort the run;
    // the --ids file still covers its documents.
    if (missingAt !== null) {
      console.warn(`SKIPPED root ${spec}: no live folder "${missingAt}" (already deleted, or a name mismatch)`);
      continue;
    }
    // Walk the subtree (breadth-first by parentId).
    let frontier = [parent];
    let files = 0;
    while (frontier.length) {
      const next = [];
      for (let i = 0; i < frontier.length; i += 500) {
        const batch = frontier.slice(i, i + 500);
        for await (const d of docs.find(
          { parentId: { $in: batch }, isDeleted: { $ne: true } },
          { projection: { _id: 1, isFolder: 1 } }
        )) {
          if (d.isFolder) next.push(d._id);
          else if (!checked.has(idStr(d._id))) {
            checked.set(idStr(d._id), { agentHash: null, source: spec });
            files++;
          }
        }
      }
      frontier = next;
    }
    console.log(`root ${spec}: ${files} live files`);
  }
  if (idsFile) {
    let n = 0;
    for (const r of readCsv(idsFile)) {
      const id = r.document_id;
      if (!id || !/^[0-9a-f]{24}$/i.test(id)) continue;
      const prev = checked.get(id);
      checked.set(id, { agentHash: bare(r.hash) ?? prev?.agentHash ?? null, source: prev?.source ?? 'ids', localPath: r.local_path || null });
      n++;
    }
    console.log(`ids file ${idsFile}: ${n} documents`);
  }
  console.log(`documents to check: ${checked.size}`);

  // ---- 2. each checked document's current content hash ----------------------
  // Current = the version the document points at (fileMetaData.path), falling
  // back to the newest non-deleted version.
  const ids = [...checked.keys()];
  const meta = new Map(); // id -> doc
  for (let i = 0; i < ids.length; i += 1000) {
    const batch = ids.slice(i, i + 1000).map(x => new ObjectId(x));
    for await (const d of docs.find(
      { _id: { $in: batch } },
      { projection: { name: 1, parentId: 1, groupId: 1, isFolder: 1, isDeleted: 1, 'fileMetaData.path': 1 } }
    )) meta.set(idStr(d._id), d);
  }
  const current = new Map(); // id -> {hash, versions}
  for (let i = 0; i < ids.length; i += 1000) {
    const batch = ids.slice(i, i + 1000).map(x => new ObjectId(x));
    for await (const v of versions.find(
      { documentId: { $in: batch }, isDeleted: { $ne: true } },
      { projection: { documentId: 1, hash: 1, createdAt: 1, 'fileMetaData.path': 1 } }
    )) {
      const k = idStr(v.documentId);
      const d = meta.get(k);
      const cur = current.get(k) ?? { hash: null, at: 0, pinned: false, versions: 0 };
      cur.versions++;
      const pinned = d?.fileMetaData?.path && v.fileMetaData?.path === d.fileMetaData.path;
      const at = new Date(v.createdAt ?? 0).getTime();
      if (pinned || (!cur.pinned && at >= cur.at)) {
        cur.hash = bare(v.hash);
        cur.at = at;
        cur.pinned = cur.pinned || !!pinned;
      }
      current.set(k, cur);
    }
  }

  // Content hash to look for: the DMS version hash, else the agent's hash.
  const want = new Map(); // hash -> [checked ids]
  for (const [id, c] of checked) {
    const h = current.get(id)?.hash ?? c.agentHash;
    c.hash = h;
    if (h) {
      if (!want.has(h)) want.set(h, []);
      want.get(h).push(id);
    }
  }
  console.log(`distinct content hashes: ${want.size}; scanning versions for copies…`);

  // ---- 3. find live copies: one streaming scan of versions with a hash ------
  const copyCandidates = new Map(); // hash -> Set(docId)
  let scanned = 0;
  for await (const v of versions.find(
    { hash: { $type: 'string' }, isDeleted: { $ne: true } },
    { projection: { documentId: 1, hash: 1 } }
  )) {
    scanned++;
    const h = bare(v.hash);
    if (!want.has(h)) continue;
    const k = idStr(v.documentId);
    if (checked.has(k)) continue; // a copy must be outside the set being deleted
    if (!copyCandidates.has(h)) copyCandidates.set(h, new Set());
    copyCandidates.get(h).add(k);
  }
  console.log(`versions scanned: ${scanned}`);

  // Keep only copies whose document is live and whose CURRENT version has the hash.
  const copyIds = [...new Set([...copyCandidates.values()].flatMap(s => [...s]))];
  const liveCopy = new Map(); // docId -> current hash
  for (let i = 0; i < copyIds.length; i += 1000) {
    const batch = copyIds.slice(i, i + 1000).map(x => new ObjectId(x));
    const cdocs = new Map();
    for await (const d of docs.find(
      { _id: { $in: batch }, isDeleted: { $ne: true }, isFolder: { $ne: true } },
      { projection: { 'fileMetaData.path': 1, parentId: 1, name: 1, groupId: 1 } }
    )) cdocs.set(idStr(d._id), d);
    const best = new Map();
    for await (const v of versions.find(
      { documentId: { $in: [...cdocs.keys()].map(x => new ObjectId(x)) }, isDeleted: { $ne: true } },
      { projection: { documentId: 1, hash: 1, createdAt: 1, 'fileMetaData.path': 1 } }
    )) {
      const k = idStr(v.documentId);
      const d = cdocs.get(k);
      const b = best.get(k) ?? { hash: null, at: 0, pinned: false };
      const pinned = d?.fileMetaData?.path && v.fileMetaData?.path === d.fileMetaData.path;
      const at = new Date(v.createdAt ?? 0).getTime();
      if (pinned || (!b.pinned && at >= b.at)) best.set(k, { hash: bare(v.hash), at, pinned: b.pinned || !!pinned });
    }
    for (const [k, b] of best) if (b.hash) liveCopy.set(k, b.hash);
  }

  // ---- 4. shares and edit locks on the checked set -------------------------
  const shared = new Set();
  const locked = new Set();
  for (let i = 0; i < ids.length; i += 1000) {
    const batch = ids.slice(i, i + 1000).map(x => new ObjectId(x));
    for await (const s of db.collection('DocumentShare').find({ documentId: { $in: batch } }, { projection: { documentId: 1 } }))
      shared.add(idStr(s.documentId));
    for await (const l of db.collection('editing_documents').find({ documentId: { $in: batch } }, { projection: { documentId: 1 } }))
      locked.add(idStr(l.documentId));
  }

  // ---- 5. classify and write the report ------------------------------------
  const lines = [['class', 'flags', 'source', 'document_id', 'path', 'versions', 'content_hash', 'hash_from', 'copy_document_id', 'copy_path'].join(',')];
  const summary = new Map(); // source -> {SAFE, UNIQUE, NO_HASH, GONE}
  for (const [id, c] of checked) {
    const d = meta.get(id);
    let cls;
    let copy = null;
    if (!d || d.isDeleted) cls = 'GONE';
    else if (!c.hash) cls = 'NO_HASH';
    else {
      copy = [...(copyCandidates.get(c.hash) ?? [])].find(k => liveCopy.get(k) === c.hash) ?? null;
      cls = copy ? 'SAFE' : 'UNIQUE';
    }
    const flags = [shared.has(id) ? 'SHARED' : '', locked.has(id) ? 'LOCKED' : ''].filter(Boolean).join('|');
    const s = summary.get(c.source) ?? { SAFE: 0, UNIQUE: 0, NO_HASH: 0, GONE: 0, flagged: 0 };
    s[cls]++;
    if (flags) s.flagged++;
    summary.set(c.source, s);
    lines.push([
      cls,
      flags,
      c.source,
      id,
      d ? await pathOf(id) : c.localPath ?? '',
      current.get(id)?.versions ?? 0,
      c.hash ?? '',
      current.get(id)?.hash ? 'dms' : c.hash ? 'agent' : '',
      copy ?? '',
      copy ? await pathOf(copy) : '',
    ].map(csvCell).join(','));
  }
  fs.writeFileSync(out, lines.join('\r\n') + '\r\n');

  console.log('\nsource | SAFE | UNIQUE | NO_HASH | GONE | shared/locked');
  for (const [src, s] of summary) {
    const verdict = s.UNIQUE + s.NO_HASH === 0 ? '  → every live file has a copy: OK to delete this folder in the DMS' : '';
    console.log(`${src} | ${s.SAFE} | ${s.UNIQUE} | ${s.NO_HASH} | ${s.GONE} | ${s.flagged}${verdict}`);
  }
  console.log(`\nreport: ${out}  (read-only run; nothing was changed)`);
  await client.close();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
