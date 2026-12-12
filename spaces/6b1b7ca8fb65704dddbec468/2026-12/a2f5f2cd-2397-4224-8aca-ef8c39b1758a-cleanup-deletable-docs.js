#!/usr/bin/env node
/**
 * Soft-delete the documents that `check-deletable-docs.js` classified SAFE
 * (an identical live copy exists elsewhere), concurrently, through the DMS API.
 *
 * Why the API and not a direct DB write: `DELETE /document/:id` is what the
 * web app does. It writes the sync-events journal (the desktop agent picks the
 * delete up within ~30 s), marks the copilot S3 sidecar deleted, and keeps the
 * soft delete restorable from the DMS trash. A raw `updateMany` would skip all
 * of that.
 *
 * Safety:
 *  - Dry run by default. Nothing is deleted without `--apply`.
 *  - Only rows whose class is SAFE, and only under the `--prefix` paths you
 *    name (or every SAFE row with `--all-safe`).
 *  - Every document is RE-VERIFIED against the database right before deleting:
 *    it is still live, its current content hash still equals the report's,
 *    and the copy the report named is still live with that same content.
 *    Anything that changed since the report is skipped and logged.
 *  - Idempotent and resumable: results are appended to `--log`; ids already
 *    deleted there (or already deleted in the DMS) are skipped on a re-run.
 *
 * Settings (the .env file next to this script, nothing else):
 *   DATABASE_URL   Mongo connection (used READ-ONLY, for verification)
 *   API_ENDPOINT   the API base the desktop agent uses (its "server" setting);
 *                  requests go to  <API_ENDPOINT>/document/<id>
 *   API_TOKEN      a bearer token of an account with the DELETE permission
 *                  (e.g. copied from the web app). If it expires mid-run the
 *                  script stops cleanly; set a fresh token and re-run: the log
 *                  makes it resume where it stopped.
 *
 * Usage:
 *   node cleanup-deletable-docs.js --report deletable-report.csv \
 *     --prefix "OKC_Shared/Development/Shawn's backup" \
 *     --prefix "OKC_Shared/Development/Derrick's Backup" \
 *     [--concurrency 16] [--delete-empty-folders] [--log cleanup-log.csv] [--apply]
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
const argv = process.argv.slice(2);
const opt = { prefixes: [], concurrency: 12, apply: false, allSafe: false, emptyFolders: false, report: null, log: 'cleanup-log.csv', classes: ['SAFE'] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--report') opt.report = argv[++i];
  else if (a === '--prefix') opt.prefixes.push(argv[++i]);
  else if (a === '--concurrency') opt.concurrency = Math.max(1, Math.min(64, parseInt(argv[++i], 10) || 12));
  else if (a === '--log') opt.log = argv[++i];
  else if (a === '--apply') opt.apply = true;
  else if (a === '--all-safe') opt.allSafe = true;
  else if (a === '--delete-empty-folders') opt.emptyFolders = true;
  else if (a === '--classes') opt.classes = String(argv[++i] || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  else if (a === '--limit') opt.limit = Math.max(1, parseInt(argv[++i], 10) || 1); // canary: delete only the first N
  else die(`unknown argument: ${a}`);
}
if (!opt.report) die('--report <deletable-report.csv> is required');
if (!opt.prefixes.length && !opt.allSafe) die('name what to clean: --prefix "<Group>/<folder path>" (repeatable), or --all-safe');
// UNIQUE = no other copy anywhere: deleting it is a decision, so it must be
// asked for explicitly and only under named folders (never with --all-safe).
// NO_HASH / GONE rows are never deleted.
if (!opt.classes.length || opt.classes.some(c => c !== 'SAFE' && c !== 'UNIQUE'))
  die('--classes takes SAFE and/or UNIQUE, e.g. --classes SAFE,UNIQUE');
if (opt.classes.includes('UNIQUE') && (opt.allSafe || !opt.prefixes.length))
  die('UNIQUE rows can only be deleted under explicit --prefix folders, not with --all-safe');
const DB_URL = ENV.DATABASE_URL;
if (!DB_URL) die('DATABASE_URL is not set in .env');
const API = (ENV.API_ENDPOINT || '').replace(/\/+$/, '');
if (opt.apply && !API) die('API_ENDPOINT is not set in .env');
if (opt.apply && !ENV.API_TOKEN) die('API_TOKEN is not set in .env (a bearer token with the DELETE permission)');

function die(msg) {
  console.error(msg);
  process.exit(2);
}

// ---- helpers -----------------------------------------------------------------
const bare = h => (typeof h === 'string' && h.length ? h.replace(/^sha256:/i, '').toLowerCase() : null);
const norm = p => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const csvCell = v => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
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
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- API client: bearer token, retry/backoff, stop on auth errors ------------
// Tolerate a pasted "Bearer …", quotes or line breaks around the token.
const token = (ENV.API_TOKEN || '')
  .trim()
  .replace(/^["']|["']$/g, '')
  .replace(/^bearer\s+/i, '')
  .replace(/\s+/g, '') || null;
class Fatal extends Error {}
/** An auth failure, whatever status the API wraps it in (it answers a bad
 *  signature with 400, not 401): stop the whole run, every request would fail. */
const isAuthError = (status, body) =>
  status === 401 || status === 403 || /signature|jwt|token|unauthori[sz]ed|forbidden|expired/i.test(body);
async function apiDelete(id) {
  for (let attempt = 1; ; attempt++) {
    let r;
    try {
      r = await fetch(`${API}/document/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}`, 'X-Sync-Client': 'cleanup-deletable-docs' },
      });
    } catch (e) {
      if (attempt >= 5) throw e;
      await sleep(500 * 2 ** attempt);
      continue;
    }
    if (r.ok) return 'deleted';
    const body = (await r.text()).slice(0, 300);
    // Gone already (deleted meanwhile, or an earlier attempt went through
    // before a network retry): nothing left to do, not a failure.
    if (r.status === 404) return 'already_deleted';
    if (r.status === 403) throw new Fatal(`HTTP 403: ${body} (the account needs the DELETE permission)`);
    if (isAuthError(r.status, body))
      throw new Fatal(`HTTP ${r.status}: the token was rejected (${body}). Use a token from the same environment as API_ENDPOINT, without "Bearer " or quotes; re-run resumes`);
    if ((r.status === 429 || r.status >= 500) && attempt < 5) {
      await sleep(500 * 2 ** attempt + Math.random() * 250);
      continue;
    }
    throw new Error(`HTTP ${r.status}: ${body}`);
  }
}

// ---- main ---------------------------------------------------------------------
(async () => {
  // 1. Select rows of the requested classes (SAFE by default) under the prefixes.
  const want = opt.prefixes.map(norm);
  const rows = readCsv(opt.report).filter(r => opt.classes.includes(r.class));
  const selected = rows.filter(r => opt.allSafe || want.some(p => norm(r.path).startsWith(p + '/')));
  const byClass = c => selected.filter(r => r.class === c).length;
  console.log(
    `report: ${rows.length} ${opt.classes.join('+')} rows; selected: ${selected.length}` +
      ` (${opt.classes.map(c => `${c} ${byClass(c)}`).join(', ')})` +
      `${opt.allSafe ? ' (all SAFE)' : ` under ${opt.prefixes.length} prefix(es)`}`
  );

  // Resume: skip ids already deleted in an earlier run.
  const done = new Set();
  if (fs.existsSync(opt.log)) {
    for (const r of readCsv(opt.log)) if (r.result === 'deleted' || r.result === 'already_deleted') done.add(r.document_id);
    console.log(`log ${opt.log}: ${done.size} already done, skipped`);
  } else {
    fs.writeFileSync(opt.log, 'time,document_id,result,detail\r\n');
  }
  const todo = selected.filter(r => !done.has(r.document_id));

  // 2. Re-verify in batches (read-only).
  const client = new MongoClient(DB_URL, { readPreference: 'secondaryPreferred', maxPoolSize: 20 });
  await client.connect();
  const db = client.db();
  const docs = db.collection('documents');
  const versions = db.collection('documentVersions');

  /** Current content hash per doc id (the version the doc points at, else newest). */
  async function currentHashes(ids) {
    const meta = new Map();
    for await (const d of docs.find(
      { _id: { $in: ids.map(x => new ObjectId(x)) } },
      { projection: { isDeleted: 1, isFolder: 1, 'fileMetaData.path': 1 } }
    )) meta.set(String(d._id), d);
    const best = new Map();
    for await (const v of versions.find(
      { documentId: { $in: ids.map(x => new ObjectId(x)) }, isDeleted: { $ne: true } },
      { projection: { documentId: 1, hash: 1, createdAt: 1, 'fileMetaData.path': 1 } }
    )) {
      const k = String(v.documentId);
      const d = meta.get(k);
      const b = best.get(k) ?? { hash: null, at: 0, pinned: false };
      const pinned = !!(d?.fileMetaData?.path && v.fileMetaData?.path === d.fileMetaData.path);
      const at = new Date(v.createdAt ?? 0).getTime();
      if (pinned || (!b.pinned && at >= b.at)) best.set(k, { hash: bare(v.hash), at, pinned: b.pinned || pinned });
    }
    return { meta, best };
  }

  const verified = [];
  const skipped = new Map(); // reason -> count
  const logLines = [];
  const skip = (r, reason, detail = '') => {
    skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
    logLines.push([new Date().toISOString(), r.document_id, reason, detail].map(csvCell).join(','));
  };
  for (let i = 0; i < todo.length; i += 1000) {
    const batch = todo.slice(i, i + 1000);
    const ids = batch.map(r => r.document_id);
    const copies = [...new Set(batch.map(r => r.copy_document_id).filter(Boolean))];
    const [mine, theirs] = await Promise.all([currentHashes(ids), currentHashes(copies)]);
    for (const r of batch) {
      const want = bare(r.content_hash);
      const d = mine.meta.get(r.document_id);
      if (!d || d.isDeleted) { skip(r, 'already_deleted'); continue; }
      if (d.isFolder) { skip(r, 'skipped_is_folder'); continue; }
      if (mine.best.get(r.document_id)?.hash !== want) { skip(r, 'skipped_content_changed'); continue; }
      // UNIQUE: no copy to re-check; "live and unchanged since the report" is the check.
      if (r.class === 'UNIQUE') { verified.push(r); continue; }
      const c = theirs.meta.get(r.copy_document_id);
      if (!c || c.isDeleted) { skip(r, 'skipped_copy_gone', r.copy_document_id); continue; }
      if (theirs.best.get(r.copy_document_id)?.hash !== want) { skip(r, 'skipped_copy_changed', r.copy_document_id); continue; }
      verified.push(r);
    }
    process.stdout.write(`\rverified ${Math.min(i + 1000, todo.length)}/${todo.length}`);
  }
  process.stdout.write('\n');
  if (logLines.length) fs.appendFileSync(opt.log, logLines.join('\r\n') + '\r\n');
  console.log(`ready to delete: ${verified.length}`);
  for (const [k, n] of skipped) console.log(`  ${k}: ${n}`);
  if (opt.limit && verified.length > opt.limit) {
    verified.length = opt.limit;
    console.log(`--limit ${opt.limit}: only the first ${opt.limit} this run (re-run without it to continue; the log skips what is done)`);
  }

  // 3a. Pre-flight: one read-only, authenticated call with the same token
  //     against the same API. A bad token, wrong environment or wrong URL
  //     stops here, before a single delete is sent. Also runs in a dry run
  //     when API_ENDPOINT and API_TOKEN are set, so the token is proven first.
  if (verified.length && API && token) {
    let r;
    try {
      // GET /groups: read-only, needs the bearer token, and does not depend on
      // any document being visible. (GET /document/:id answers "Document not
      // found" for live documents under a deleted folder or without an
      // isDeleted field, although DELETE /document/:id still works for them.)
      r = await fetch(`${API}/groups`, { headers: { Authorization: `Bearer ${token}` } });
    } catch (e) {
      die(`pre-flight failed: cannot reach ${API} (${e.message})`);
    }
    if (!r.ok) {
      const body = (await r.text()).slice(0, 300);
      die(`pre-flight failed: GET /groups → HTTP ${r.status} ${body}\n` +
        'Check that API_TOKEN in .env is a token of the same environment as API_ENDPOINT (and DATABASE_URL), pasted without "Bearer " or quotes.');
    }
    console.log('pre-flight OK: the API accepts the token');
  } else if (!opt.apply) {
    console.log('pre-flight skipped: set API_ENDPOINT and API_TOKEN in .env to check the token in the dry run');
  }

  if (!opt.apply) {
    console.log('\nDRY RUN: nothing deleted. Re-run with --apply to soft-delete the verified documents.');
    await client.close();
    return;
  }

  // 3b. Delete concurrently through the API.
  const log = fs.createWriteStream(opt.log, { flags: 'a' });
  let next = 0;
  let ok = 0;
  let failed = 0;
  let fatal = null;
  // Circuit breaker: this many failures in a row means something systemic
  // (not one bad document); stop instead of failing the whole list.
  const MAX_CONSECUTIVE_FAILURES = 10;
  let consecutiveFailures = 0;
  const started = Date.now();
  const progress = setInterval(() => {
    const n = ok + failed;
    const rate = n / ((Date.now() - started) / 1000 || 1);
    const eta = rate > 0 ? Math.round((verified.length - n) / rate) : 0;
    process.stdout.write(`\rdeleted ${ok}, failed ${failed} of ${verified.length} (${rate.toFixed(1)}/s, ~${eta}s left)   `);
  }, 2000);
  async function worker() {
    while (!fatal) {
      const i = next++;
      if (i >= verified.length) return;
      const r = verified[i];
      try {
        const result = await apiDelete(r.document_id);
        ok++;
        consecutiveFailures = 0;
        log.write([new Date().toISOString(), r.document_id, result, ''].map(csvCell).join(',') + '\r\n');
      } catch (e) {
        if (e instanceof Fatal) fatal = e;
        else if (++consecutiveFailures >= MAX_CONSECUTIVE_FAILURES && !fatal)
          fatal = new Error(`${MAX_CONSECUTIVE_FAILURES} deletes failed in a row (last: ${e.message}); stopped. Fix the cause and re-run; it resumes`);
        failed++;
        log.write([new Date().toISOString(), r.document_id, 'failed', e.message].map(csvCell).join(',') + '\r\n');
      }
    }
  }
  await Promise.all(Array.from({ length: opt.concurrency }, worker));
  clearInterval(progress);
  process.stdout.write('\n');
  if (fatal) console.error(`STOPPED: ${fatal.message}`);
  console.log(`deleted ${ok}, failed ${failed} in ${Math.round((Date.now() - started) / 1000)} s (log: ${opt.log})`);

  // 4. Optional: delete each prefix folder once nothing live is left in it.
  if (opt.emptyFolders && !fatal) {
    const groups = new Map();
    for await (const g of db.collection('groups').find({}, { projection: { name: 1 } })) groups.set(g.name.toLowerCase(), g._id);
    for (const spec of opt.prefixes) {
      const [gName, ...names] = spec.split('/').filter(Boolean);
      const gid = groups.get(gName.toLowerCase());
      let parent = null;
      let folder = null;
      for (const n of names) {
        folder = gid && (await docs.findOne(
          { groupId: gid, parentId: parent, isFolder: true, isDeleted: { $ne: true }, name: n },
          { collation: { locale: 'en', strength: 2 }, projection: { _id: 1 } }
        ));
        if (!folder) break;
        parent = folder._id;
      }
      if (!folder) { console.log(`folder ${spec}: not found (already deleted?)`); continue; }
      // Count live files anywhere below it.
      let frontier = [folder._id];
      let liveFiles = 0;
      while (frontier.length && liveFiles === 0) {
        const nextLevel = [];
        for await (const d of docs.find({ parentId: { $in: frontier }, isDeleted: { $ne: true } }, { projection: { isFolder: 1 } })) {
          if (d.isFolder) nextLevel.push(d._id);
          else liveFiles++;
        }
        frontier = nextLevel;
      }
      if (liveFiles > 0) { console.log(`folder ${spec}: kept, live files remain inside`); continue; }
      try {
        await apiDelete(String(folder._id));
        log.write([new Date().toISOString(), String(folder._id), 'deleted', `folder ${spec}`].map(csvCell).join(',') + '\r\n');
        console.log(`folder ${spec}: deleted (soft, restorable from the DMS trash)`);
      } catch (e) {
        console.log(`folder ${spec}: delete failed: ${e.message}`);
      }
    }
  }
  log.end();
  await client.close();
  if (fatal || failed) process.exitCode = 1;
})().catch(e => {
  console.error(e);
  process.exit(1);
});
