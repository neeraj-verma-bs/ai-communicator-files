#!/usr/bin/env node
/**
 * READ-ONLY. Find DMS folders by a name pattern, whatever the exact spelling
 * (curly apostrophes, trailing spaces, other parents), and show what is in them.
 *
 *   settings: DATABASE_URL in the .env file next to this script
 *   node find-folders.js [--name "^(shawn|derrick|greg|corey)"] [--group OKC_Shared] [--include-deleted]
 *
 * For each matching folder: _id, the exact stored name (plus the char codes of
 * any non-ASCII or edge-whitespace characters), group/parent path, isDeleted,
 * deletionDate, and the LIVE contents below it (files and folders, all levels).
 * A folder with 0 live files can be deleted in the DMS without losing a file.
 * Only find() queries are run (secondary-preferred).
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

const { MongoClient, ObjectId } = require('mongodb');

const args = process.argv.slice(2);
const opt = { name: '^(shawn|derrick|greg|corey)', group: null, includeDeleted: false };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--name') opt.name = args[++i];
  else if (args[i] === '--group') opt.group = args[++i];
  else if (args[i] === '--include-deleted') opt.includeDeleted = true;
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

/** Name with the code points of anything that could hide a mismatch. */
function showName(n) {
  const odd = [...n]
    .map((ch, i) => ({ ch, i, cp: ch.codePointAt(0) }))
    .filter(({ ch, i, cp }) => cp > 126 || ((i === 0 || i === n.length - 1) && /\s/.test(ch)));
  const codes = odd.map(({ ch, i, cp }) => `pos ${i}: U+${cp.toString(16).toUpperCase().padStart(4, '0')}${/\s/.test(ch) ? ' (space)' : ` '${ch}'`}`);
  return `"${n}"${codes.length ? `  [${codes.join(', ')}]` : ''}`;
}

(async () => {
  const client = new MongoClient(uri, { readPreference: 'secondaryPreferred' });
  await client.connect();
  const db = client.db();
  const docs = db.collection('documents');

  const groups = new Map();
  for await (const g of db.collection('groups').find({}, { projection: { name: 1 } })) groups.set(String(g._id), g.name);
  const filter = { isFolder: true, name: { $regex: opt.name, $options: 'i' } };
  if (!opt.includeDeleted) filter.isDeleted = { $ne: true };
  if (opt.group) {
    const gid = [...groups].find(([, n]) => n.toLowerCase() === opt.group.toLowerCase())?.[0];
    if (!gid) throw new Error(`group not found: ${opt.group}`);
    filter.groupId = new ObjectId(gid);
  }

  const cache = new Map();
  async function parentPath(parentId, groupId) {
    const names = [];
    let cur = parentId;
    for (let guard = 0; cur && guard < 100; guard++) {
      const k = String(cur);
      let d = cache.get(k);
      if (!d) {
        d = await docs.findOne({ _id: cur }, { projection: { name: 1, parentId: 1 } });
        cache.set(k, d);
      }
      if (!d) break;
      names.unshift(d.name);
      cur = d.parentId;
    }
    return `${groups.get(String(groupId)) ?? groupId}/${names.join('/')}`;
  }

  let found = 0;
  for await (const f of docs.find(filter, { projection: { name: 1, parentId: 1, groupId: 1, isDeleted: 1, deletionDate: 1, createdAt: 1 } })) {
    found++;
    // Live contents, all levels below.
    let frontier = [f._id];
    let files = 0;
    let folders = 0;
    while (frontier.length) {
      const next = [];
      for (let i = 0; i < frontier.length; i += 500) {
        for await (const d of docs.find(
          { parentId: { $in: frontier.slice(i, i + 500) }, isDeleted: { $ne: true } },
          { projection: { isFolder: 1 } }
        )) {
          if (d.isFolder) { folders++; next.push(d._id); }
          else files++;
        }
      }
      frontier = next;
    }
    console.log(
      `\n_id        ${f._id}\n` +
      `name       ${showName(f.name)}\n` +
      `parent     ${await parentPath(f.parentId, f.groupId)}\n` +
      `deleted    ${f.isDeleted ? `yes (${f.deletionDate ? new Date(f.deletionDate).toISOString() : 'no date'})` : 'no'}\n` +
      `created    ${f.createdAt ? new Date(f.createdAt).toISOString().slice(0, 10) : ''}\n` +
      `live below ${files} files, ${folders} folders${files === 0 ? '  → empty: safe to delete' : ''}`
    );
  }
  console.log(`\n${found} folder(s) matched /${opt.name}/i${opt.group ? ` in ${opt.group}` : ''}${opt.includeDeleted ? ' (deleted included)' : ''}`);
  await client.close();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
