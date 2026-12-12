#!/usr/bin/env node
/**
 * READ-ONLY. Before deploying DMS fix D2: which live documents point to a
 * version that is NOT their newest one (someone used "make this version
 * current" in the web app)? Today the sync bootstrap reports the newest
 * version for them; after D2 it reports the pointed-to version, so the desktop
 * agent will download that content over the file on the share at its next
 * full pass (when the hashes differ). This lists them so it is not a surprise.
 *
 *   settings: DATABASE_URL in the .env file next to this script
 *   node count-repointed-docs.js [--out repointed-docs.csv]
 *
 * Prints how many live files point to an older version, how many of those
 * would change content for sync (both hashes known and different), and how
 * many can't be compared (a hash missing). Writes the list to a local CSV.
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
const { MongoClient } = require('mongodb');

const args = process.argv.slice(2);
let out = 'repointed-docs.csv';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i];
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}
if (!ENV.DATABASE_URL) {
  console.error('DATABASE_URL is not set in .env');
  process.exit(2);
}
const bare = h => (typeof h === 'string' && h ? h.replace(/^sha256:/i, '').toLowerCase() : null);
const csvCell = v => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

(async () => {
  const client = new MongoClient(ENV.DATABASE_URL, { readPreference: 'secondaryPreferred' });
  await client.connect();
  const db = client.db();

  // Per live file: its pointed path, the newest live version, and the version
  // matching the pointed path (if any). One aggregation, server-side.
  const cursor = db.collection('documents').aggregate(
    [
      { $match: { isFolder: { $ne: true }, isDeleted: { $ne: true }, 'fileMetaData.path': { $type: 'string' } } },
      {
        $lookup: {
          from: 'documentVersions',
          let: { docId: '$_id' },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ['$documentId', '$$docId'] }, { $ne: ['$isDeleted', true] }] } } },
            { $sort: { createdAt: -1 } },
            { $project: { _id: 1, hash: 1, path: '$fileMetaData.path', createdAt: 1 } },
          ],
          as: 'versions',
        },
      },
      { $match: { 'versions.1': { $exists: true } } }, // only documents with 2+ versions can differ
      {
        $project: {
          name: 1,
          path: '$fileMetaData.path',
          newest: { $arrayElemAt: ['$versions', 0] },
          pinned: {
            $first: { $filter: { input: '$versions', as: 'v', cond: { $eq: ['$$v.path', '$fileMetaData.path'] } } },
          },
        },
      },
      { $match: { $expr: { $and: [{ $ne: ['$pinned', null] }, { $ne: ['$pinned._id', '$newest._id'] }] } } },
    ],
    { allowDiskUse: true }
  );

  const lines = ['document_id,name,pointed_version_id,pointed_hash,newest_version_id,newest_hash,content_change'];
  let total = 0;
  let change = 0;
  let unknown = 0;
  for await (const d of cursor) {
    total++;
    const a = bare(d.pinned?.hash);
    const b = bare(d.newest?.hash);
    const kind = a && b ? (a === b ? 'same' : 'yes') : 'unknown';
    if (kind === 'yes') change++;
    if (kind === 'unknown') unknown++;
    lines.push([String(d._id), d.name, String(d.pinned._id), a ?? '', String(d.newest._id), b ?? '', kind].map(csvCell).join(','));
  }
  fs.writeFileSync(out, lines.join('\r\n') + '\r\n');
  console.log(`live files pointing to an older version: ${total}`);
  console.log(`  content would change for sync after D2: ${change}`);
  console.log(`  same content (no effect): ${total - change - unknown}`);
  console.log(`  a hash missing (can't compare; may download): ${unknown}`);
  console.log(`written: ${out} (read-only run; keep it local)`);
  await client.close();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
