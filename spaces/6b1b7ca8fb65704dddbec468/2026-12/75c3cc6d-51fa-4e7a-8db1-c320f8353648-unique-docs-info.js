#!/usr/bin/env node
/**
 * READ-ONLY. Dates, author and version count for the documents that
 * `check-deletable-docs.js` marked UNIQUE (no identical copy anywhere), by
 * default those in Corey's Folder, to decide whether they can go.
 *
 *   settings: DATABASE_URL in the .env file next to this script
 *   node unique-docs-info.js --report deletable-report.csv \
 *        [--prefix "OKC_Shared/Development/Corey's Folder"] [--out unique-docs-info.csv]
 *
 * Per document: path, file type, created (document) and by whom, number of
 * live versions, first and latest version dates, who uploaded the latest
 * version, last update time, deleted flag. Then a summary: by year of the
 * latest version, by uploader, by file type, and how many have >1 version.
 * The script only runs find() queries (secondary-preferred); the CSV stays local.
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

const args = process.argv.slice(2);
const opt = { report: null, prefix: "OKC_Shared/Development/Corey's Folder", out: 'unique-docs-info.csv' };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--report') opt.report = args[++i];
  else if (args[i] === '--prefix') opt.prefix = args[++i];
  else if (args[i] === '--out') opt.out = args[++i];
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}
if (!opt.report) {
  console.error('usage: --report deletable-report.csv [--prefix "<Group>/<folder>"] [--out unique-docs-info.csv]');
  process.exit(2);
}
const uri = ENV.DATABASE_URL;
if (!uri) {
  console.error('DATABASE_URL is not set in .env');
  process.exit(2);
}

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
const csvCell = v => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const key = p => p.replace(/\\/g, '/').replace(/[‘’`]/g, "'").replace(/\/+$/, '').toLowerCase();
const iso = d => (d ? new Date(d).toISOString().slice(0, 10) : '');

(async () => {
  const prefix = key(opt.prefix) + '/';
  const rows = readCsv(opt.report).filter(r => r.class === 'UNIQUE' && key(r.path).startsWith(prefix));
  console.log(`UNIQUE documents under ${opt.prefix}: ${rows.length}`);
  if (!rows.length) return;

  const client = new MongoClient(uri, { readPreference: 'secondaryPreferred' });
  await client.connect();
  const db = client.db();
  const ids = rows.map(r => new ObjectId(r.document_id));

  const docs = new Map();
  const vers = new Map(); // id -> {count, first, last, lastBy}
  for (let i = 0; i < ids.length; i += 1000) {
    const batch = ids.slice(i, i + 1000);
    for await (const d of db.collection('documents').find(
      { _id: { $in: batch } },
      { projection: { name: 1, userId: 1, createdAt: 1, updatedAt: 1, isDeleted: 1, deletionDate: 1 } }
    )) docs.set(String(d._id), d);
    for await (const v of db.collection('documentVersions').find(
      { documentId: { $in: batch }, isDeleted: { $ne: true } },
      { projection: { documentId: 1, createdAt: 1, updatedBy: 1 } }
    )) {
      const k = String(v.documentId);
      const at = v.createdAt ? new Date(v.createdAt) : null;
      const s = vers.get(k) ?? { count: 0, first: null, last: null, lastBy: null };
      s.count++;
      if (at && (!s.first || at < s.first)) s.first = at;
      if (at && (!s.last || at > s.last)) { s.last = at; s.lastBy = v.updatedBy; }
      vers.set(k, s);
    }
  }

  // Resolve user ids to names / emails.
  const userIds = new Set();
  for (const d of docs.values()) if (d.userId) userIds.add(String(d.userId));
  for (const s of vers.values()) if (s.lastBy) userIds.add(String(s.lastBy));
  const users = new Map();
  const uidList = [...userIds].map(x => new ObjectId(x));
  for (let i = 0; i < uidList.length; i += 1000) {
    for await (const u of db.collection('users').find(
      { _id: { $in: uidList.slice(i, i + 1000) } },
      { projection: { firstName: 1, lastName: 1, email: 1 } }
    )) users.set(String(u._id), [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || String(u._id));
  }
  const who = id => (id ? users.get(String(id)) ?? String(id) : '');

  const lines = [[
    'document_id', 'path', 'type', 'created', 'created_by', 'versions', 'first_version', 'latest_version',
    'latest_uploaded_by', 'last_updated', 'deleted_in_dms',
  ].join(',')];
  const byYear = {};
  const byUploader = {};
  const byType = {};
  let multi = 0;
  for (const r of rows) {
    const d = docs.get(r.document_id);
    const s = vers.get(r.document_id) ?? { count: 0 };
    const name = d?.name ?? r.path.split('/').pop();
    const type = (name.includes('.') ? name.split('.').pop() : '(none)').toLowerCase();
    const year = s.last ? String(s.last.getUTCFullYear()) : 'unknown';
    const uploader = who(s.lastBy) || who(d?.userId) || 'unknown';
    byYear[year] = (byYear[year] ?? 0) + 1;
    byUploader[uploader] = (byUploader[uploader] ?? 0) + 1;
    byType[type] = (byType[type] ?? 0) + 1;
    if (s.count > 1) multi++;
    lines.push([
      r.document_id, r.path, type, iso(d?.createdAt), who(d?.userId), s.count, iso(s.first), iso(s.last),
      who(s.lastBy), iso(d?.updatedAt), d ? (d.isDeleted ? 'yes' : 'no') : 'not found',
    ].map(csvCell).join(','));
  }
  fs.writeFileSync(opt.out, lines.join('\r\n') + '\r\n');

  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k}: ${v}`).join(', ');
  console.log(`latest version by year: ${top(byYear, 20)}`);
  console.log(`latest uploader (top 10): ${top(byUploader, 10)}`);
  console.log(`file types (top 10): ${top(byType, 10)}`);
  console.log(`documents with more than one version: ${multi}`);
  console.log(`written: ${opt.out} (read-only run; keep it on the server, it contains paths and names)`);
  await client.close();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
