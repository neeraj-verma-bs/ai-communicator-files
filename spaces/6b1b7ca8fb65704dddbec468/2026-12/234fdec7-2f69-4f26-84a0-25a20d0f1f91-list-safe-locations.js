#!/usr/bin/env node
/**
 * OFFLINE (no database). For every document `check-deletable-docs.js` marked
 * SAFE, list where the file was expected and where its identical copy actually
 * is, split into "Corey's Folder" and "scattered" (everything except the three
 * backup folders already cleaned up).
 *
 * Inputs (both CSVs stay on the server):
 *   --report      deletable-report.csv            (from check-deletable-docs.js)
 *   --candidates  delete-candidates-YYYY-MM-DD.csv (agent export: document_id,
 *                 hash, local_path, state, first_missing_at_utc, copy_count,
 *                 example_copy_path)
 *   --out         safe-locations.csv              (default)
 *
 *   node list-safe-locations.js --report deletable-report.csv \
 *        --candidates delete-candidates-2026-12-11.csv --out safe-locations.csv
 *
 * Output columns:
 *   category            corey | scattered
 *   document_id         the DMS document that would be deleted
 *   expected_dms_path   where that document lives in the DMS
 *   expected_local_path where the agent last saw the file on the share
 *   actual_document_id  the live DMS document with identical content
 *   actual_dms_path     where that copy lives in the DMS
 *   actual_local_path   an identical file on the share (agent export)
 *   change              moved (same name, other folder) | renamed (same folder,
 *                       other name) | moved+renamed | other-group
 *   copies_on_share     how many identical files the agent knows (capped at 3)
 *   missing_since_utc   when the agent first saw the file missing
 */
const fs = require('fs');

const args = process.argv.slice(2);
const opt = { report: null, candidates: null, out: 'safe-locations.csv' };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--report') opt.report = args[++i];
  else if (args[i] === '--candidates') opt.candidates = args[++i];
  else if (args[i] === '--out') opt.out = args[++i];
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}
if (!opt.report || !opt.candidates) {
  console.error('usage: --report deletable-report.csv --candidates delete-candidates.csv [--out safe-locations.csv]');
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
// Case- and apostrophe-insensitive path key (’ and ' both occur in folder names).
const key = p => p.replace(/\\/g, '/').replace(/[‘’`]/g, "'").toLowerCase();
const parts = p => p.replace(/\\/g, '/').split('/').filter(Boolean);

const BACKUPS = [
  "okc_shared/development/shawn's backup/",
  "okc_shared/development/derrick's backup/",
  "okc_shared/development/greg's backup 6-30-15/",
];
const COREY = "okc_shared/development/corey's folder/";

const candidates = new Map();
for (const c of readCsv(opt.candidates)) candidates.set(c.document_id, c);

const out = [[
  'category', 'document_id', 'expected_dms_path', 'expected_local_path',
  'actual_document_id', 'actual_dms_path', 'actual_local_path',
  'change', 'copies_on_share', 'missing_since_utc',
].join(',')];
const counts = { corey: 0, scattered: 0 };
const changes = { corey: {}, scattered: {} };
for (const r of readCsv(opt.report)) {
  if (r.class !== 'SAFE') continue;
  const k = key(r.path);
  if (BACKUPS.some(b => k.startsWith(b))) continue;
  const category = k.startsWith(COREY) ? 'corey' : 'scattered';

  const a = parts(r.path);
  const b = parts(r.copy_path);
  const sameGroup = a[0]?.toLowerCase() === b[0]?.toLowerCase();
  const sameName = a.at(-1)?.toLowerCase() === b.at(-1)?.toLowerCase();
  const sameFolder = key(a.slice(0, -1).join('/')) === key(b.slice(0, -1).join('/'));
  const change = !sameGroup ? 'other-group'
    : sameName && !sameFolder ? 'moved'
    : !sameName && sameFolder ? 'renamed'
    : 'moved+renamed';

  const c = candidates.get(r.document_id) ?? {};
  out.push([
    category, r.document_id, r.path, c.local_path ?? '',
    r.copy_document_id, r.copy_path, c.example_copy_path ?? '',
    change, c.copy_count ?? '', c.first_missing_at_utc ?? '',
  ].map(csvCell).join(','));
  counts[category]++;
  changes[category][change] = (changes[category][change] ?? 0) + 1;
}
fs.writeFileSync(opt.out, out.join('\r\n') + '\r\n');
for (const cat of ['corey', 'scattered']) {
  const detail = Object.entries(changes[cat]).map(([k, n]) => `${k} ${n}`).join(', ');
  console.log(`${cat}: ${counts[cat]} SAFE  (${detail || 'none'})`);
}
console.log(`written: ${opt.out}`);
