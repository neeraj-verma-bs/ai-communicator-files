#!/usr/bin/env node
/**
 * READ-ONLY. Find live documents that the DMS UI cannot reach because a folder
 * above them is soft-deleted. The sync delete (POST /sync/delete) removes only
 * the folder document itself, so files under a folder the agent deleted stay
 * live but hidden (Corey's Folder, Nov 2026).
 *
 *   settings: DATABASE_URL in the .env file next to this script
 *   node find-hidden-docs.js [--out hidden-docs.csv] [--top 50]
 *
 * Prints, per deleted folder that hides something: its id, path, deletion
 * date and how many live files / folders are hidden below it (topmost deleted
 * folder only, so nothing is counted twice), plus live documents whose parent
 * no longer exists at all. Writes every hidden live file to the CSV
 * (document_id, hidden_by_folder_id, path). Only find() queries are run
 * (secondary-preferred); the CSV contains paths, so keep it local.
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
const opt = { out: 'hidden-docs.csv', top: 50 };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') opt.out = args[++i];
  else if (args[i] === '--top') opt.top = parseInt(args[++i], 10) || 50;
  else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}
const uri = ENV.DATABASE_URL;
if (!uri) {
  console.error('DATABASE_URL is not set in .env');
  process.exit(2);
}
const csvCell = v => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

(async () => {
  const client = new MongoClient(uri, { readPreference: 'secondaryPreferred' });
  await client.connect();
  const db = client.db();
  const docs = db.collection('documents');

  const groups = new Map();
  for await (const g of db.collection('groups').find({}, { projection: { name: 1 } })) groups.set(String(g._id), g.name);

  // 1. Every folder, deleted or not: id -> {name, parent, group, deleted, at}.
  const folders = new Map();
  for await (const f of docs.find(
    { isFolder: true },
    { projection: { name: 1, parentId: 1, groupId: 1, isDeleted: 1, deletionDate: 1 } }
  )) {
    folders.set(String(f._id), {
      name: f.name,
      parent: f.parentId ? String(f.parentId) : null,
      group: String(f.groupId),
      deleted: f.isDeleted === true,
      at: f.deletionDate ? new Date(f.deletionDate).toISOString().slice(0, 16).replace('T', ' ') : '',
    });
  }
  console.log(`folders: ${folders.size}`);

  // 2. For each folder, the TOPMOST deleted folder on its path (itself
  //    included), or null when the whole chain is live. Memoised.
  const topDeleted = new Map();
  function hiddenBy(id, depth = 0) {
    if (topDeleted.has(id)) return topDeleted.get(id);
    const f = folders.get(id);
    if (!f || depth > 200) return null;
    // The topmost deleted folder above wins; otherwise this one if it is deleted.
    const above = f.parent ? hiddenBy(f.parent, depth + 1) : null;
    const top = above ?? (f.deleted ? id : null);
    topDeleted.set(id, top);
    return top;
  }
  function pathOf(id) {
    const names = [];
    let cur = id;
    let group = null;
    for (let g = 0; cur && g < 200; g++) {
      const f = folders.get(cur);
      if (!f) break;
      names.unshift(f.name);
      group = f.group;
      cur = f.parent;
    }
    return `${groups.get(group) ?? group}/${names.join('/')}`;
  }

  // 3. Stream every LIVE document; count those under a deleted folder.
  const perFolder = new Map(); // topmost deleted folder id -> {files, folders}
  let orphans = 0;
  let hiddenFiles = 0;
  const out = fs.createWriteStream(opt.out);
  out.write('document_id,hidden_by_folder_id,hidden_by_path,name\r\n');
  for await (const d of docs.find(
    { isDeleted: { $ne: true }, parentId: { $ne: null } },
    { projection: { parentId: 1, isFolder: 1, name: 1 } }
  )) {
    const parent = String(d.parentId);
    if (!folders.has(parent)) {
      orphans++;
      continue;
    }
    const top = hiddenBy(parent);
    if (!top) continue;
    const s = perFolder.get(top) ?? { files: 0, folders: 0 };
    if (d.isFolder) s.folders++;
    else {
      s.files++;
      hiddenFiles++;
      out.write([String(d._id), top, pathOf(top), d.name].map(csvCell).join(',') + '\r\n');
    }
    perFolder.set(top, s);
  }
  out.end();

  const rows = [...perFolder.entries()].sort((a, b) => b[1].files - a[1].files);
  console.log(`\nhidden live files: ${hiddenFiles} under ${rows.length} deleted folder(s); live documents whose parent no longer exists: ${orphans}`);
  console.log(`\ntop ${Math.min(opt.top, rows.length)} deleted folders by hidden files:`);
  for (const [id, s] of rows.slice(0, opt.top)) {
    console.log(`  ${String(s.files).padStart(7)} files ${String(s.folders).padStart(5)} folders  deleted ${folders.get(id).at || '?'}  ${id}  ${pathOf(id)}`);
  }
  console.log(`\nwritten: ${opt.out} (read-only run; contains paths, keep it local)`);
  await client.close();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
