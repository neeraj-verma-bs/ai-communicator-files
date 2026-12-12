#!/usr/bin/env node
/**
 * Mark the copilot S3 sidecars of already-deleted documents as deleted.
 *
 * Why: DELETE /document/:id stamps the sidecar (`<file path>.metadata.json`,
 * `metadataAttributes.isDeleted = true`) only when its lookup finds the
 * document, and that lookup filters `isDeleted: false`. Migration imports have
 * no `isDeleted` field, so for them the delete worked but the sidecar was left
 * saying "live", and the copilot can still surface them.
 *
 * Input: one or more cleanup logs (`--log cleanup-log-corey.csv --log …`); the
 * rows with result `deleted` are taken. For each document it reads
 * `fileMetaData.path` from Mongo (read-only), GETs the sidecar from S3 and, if
 * it isn't already `isDeleted: true`, PUTs it back with that one attribute
 * changed (same JSON otherwise). Exactly what the API does when it can.
 *
 * Dry run by default (only reads S3 and counts). `--apply` writes.
 *
 *   settings (.env next to this script): DATABASE_URL, AWS_REGION, AWS_S3_BUCKET,
 *     AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY  (the same values the DMS API uses)
 *   npm i @aws-sdk/client-s3        (once, in this folder)
 *   node fix-sidecars.js --log cleanup-log-corey.csv [--log …] [--concurrency 16] [--apply]
 *
 * Results go to fix-sidecars-log.csv (document_id, result). A document with no
 * sidecar was never indexed: nothing to fix.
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
const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');

const args = process.argv.slice(2);
const opt = { logs: [], concurrency: 16, apply: false, out: 'fix-sidecars-log.csv' };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--log') opt.logs.push(args[++i]);
  else if (args[i] === '--concurrency') opt.concurrency = Math.max(1, Math.min(64, parseInt(args[++i], 10) || 16));
  else if (args[i] === '--apply') opt.apply = true;
  else if (args[i] === '--out') opt.out = args[++i];
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}
if (!opt.logs.length) {
  console.error('usage: --log cleanup-log-corey.csv [--log …] [--concurrency 16] [--apply]');
  process.exit(2);
}
for (const k of ['DATABASE_URL', 'AWS_REGION', 'AWS_S3_BUCKET', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']) {
  if (!ENV[k]) {
    console.error(`${k} is not set in .env`);
    process.exit(2);
  }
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

(async () => {
  // 1. Deleted document ids from the cleanup logs.
  const ids = new Set();
  for (const l of opt.logs) for (const r of readCsv(l)) if (r.result === 'deleted' && /^[0-9a-f]{24}$/i.test(r.document_id)) ids.add(r.document_id);
  console.log(`deleted documents in ${opt.logs.length} log(s): ${ids.size}`);

  // 2. Their file paths (read-only). Only documents that are deleted now.
  const client = new MongoClient(ENV.DATABASE_URL, { readPreference: 'secondaryPreferred' });
  await client.connect();
  const docs = client.db().collection('documents');
  const work = [];
  const list = [...ids];
  let notDeleted = 0;
  for (let i = 0; i < list.length; i += 1000) {
    for await (const d of docs.find(
      { _id: { $in: list.slice(i, i + 1000).map(x => new ObjectId(x)) } },
      { projection: { isDeleted: 1, isFolder: 1, 'fileMetaData.path': 1 } }
    )) {
      if (d.isDeleted !== true) { notDeleted++; continue; } // restored meanwhile: leave its sidecar alone
      if (d.isFolder || !d.fileMetaData?.path) continue;
      work.push({ id: String(d._id), key: `${d.fileMetaData.path}.metadata.json` });
    }
  }
  await client.close();
  console.log(`files to check: ${work.length}${notDeleted ? ` (skipped ${notDeleted} no longer deleted)` : ''}`);

  // 3. Check / fix each sidecar, N at a time.
  const s3 = new S3Client({
    region: ENV.AWS_REGION,
    credentials: { accessKeyId: ENV.AWS_ACCESS_KEY_ID, secretAccessKey: ENV.AWS_SECRET_ACCESS_KEY },
  });
  const counts = { already: 0, fixed: 0, would_fix: 0, no_sidecar: 0, failed: 0 };
  const out = fs.createWriteStream(opt.out, { flags: 'a' });
  if (!fs.existsSync(opt.out) || fs.statSync(opt.out).size === 0) out.write('time,document_id,result,detail\r\n');
  let next = 0;
  let consecutiveFailures = 0;
  let stop = null;
  async function worker() {
    while (!stop) {
      const i = next++;
      if (i >= work.length) return;
      const { id, key } = work[i];
      let result;
      let detail = '';
      try {
        const got = await s3.send(new GetObjectCommand({ Bucket: ENV.AWS_S3_BUCKET, Key: key }));
        const sidecar = JSON.parse(await got.Body.transformToString());
        const attrs = sidecar.metadataAttributes ?? {};
        if (attrs.isDeleted === true) result = 'already';
        else if (!opt.apply) result = 'would_fix';
        else {
          attrs.isDeleted = true;
          sidecar.metadataAttributes = attrs;
          // PutObject replaces the whole object: carry over the existing
          // content type and user metadata so only the JSON attribute changes.
          await s3.send(new PutObjectCommand({
            Bucket: ENV.AWS_S3_BUCKET,
            Key: key,
            Body: JSON.stringify(sidecar),
            ContentType: got.ContentType || 'application/json',
            ...(got.Metadata && Object.keys(got.Metadata).length ? { Metadata: got.Metadata } : {}),
          }));
          result = 'fixed';
        }
        consecutiveFailures = 0;
      } catch (e) {
        if (e?.name === 'NoSuchKey' || e?.name === 'NotFound') {
          result = 'no_sidecar';
          consecutiveFailures = 0;
        } else {
          result = 'failed';
          detail = `${e?.name ?? ''} ${e?.message ?? e}`.trim();
          if (/AccessDenied|InvalidAccessKeyId|SignatureDoesNotMatch|ExpiredToken/i.test(detail)) stop = detail;
          else if (++consecutiveFailures >= 10) stop = `10 failures in a row (last: ${detail})`;
        }
      }
      counts[result]++;
      out.write(`${new Date().toISOString()},${id},${result},"${detail.replace(/"/g, '""')}"\r\n`);
    }
  }
  const started = Date.now();
  await Promise.all(Array.from({ length: opt.concurrency }, worker));
  out.end();
  if (stop) console.error(`STOPPED: ${stop}`);
  console.log(
    `${opt.apply ? 'fixed' : 'would fix'} ${opt.apply ? counts.fixed : counts.would_fix}, already deleted ${counts.already}, ` +
      `no sidecar ${counts.no_sidecar}, failed ${counts.failed} in ${Math.round((Date.now() - started) / 1000)} s (log: ${opt.out})`
  );
  if (!opt.apply) console.log('DRY RUN: nothing written. Re-run with --apply.');
  if (stop || counts.failed) process.exitCode = 1;
})().catch(e => {
  console.error(e);
  process.exit(1);
});
