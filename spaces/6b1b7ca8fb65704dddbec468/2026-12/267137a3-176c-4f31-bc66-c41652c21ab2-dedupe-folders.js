#!/usr/bin/env node
/**
 * Merge duplicate folder documents: folders that share (group, parent, name)
 * case-insensitively while both are active. Reports by default; `--apply`
 * merges each set into its oldest member (re-parents the others' active
 * children into it, fixes item counts, soft-deletes the now-empty extras).
 *
 *   settings: DATABASE_URL in the .env file next to this script
 *   node scripts/dedupe-folders.js                 # report only
 *   node scripts/dedupe-folders.js --apply [--undo-log dedupe-undo.csv]
 *
 * With --apply it repeats rounds until no duplicate set is left (merging two
 * folders can make their same-named subfolders duplicates one level down),
 * at most 20 rounds.
 *
 * Undo record: before every change it appends a row to the undo CSV
 * (default dedupe-undo-<timestamp>.csv):
 *   action=reparent  id=<child>        from=<old parent> to=<kept folder>
 *   action=delete    id=<extra folder> from=<its parent>  to=
 *   action=count     id=<kept folder>  from=<+n>          to=
 * Reversing a merge = set each reparented child's parentId back to `from`,
 * un-delete the extra folder, and subtract the count.
 *
 * Run it BEFORE the server can create the unique folder-name index
 * (`uniq_folder_name_in_parent`); the index refuses to build while duplicates
 * exist, so restart the API afterwards. The script talks to Mongo directly, so
 * the sync-events journal does not see the re-parenting: the desktop agent
 * reconciles the moved children by path on its next full pass (same names,
 * same ids). Run it between agent full passes, not during one.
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
const apply = args.includes('--apply');
const undoIdx = args.indexOf('--undo-log');
const undoPath =
  undoIdx >= 0 ? args[undoIdx + 1] : `dedupe-undo-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
const uri = ENV.DATABASE_URL;
if (!uri) {
  console.error('DATABASE_URL is not set in .env');
  process.exit(2);
}
const MAX_ROUNDS = 20;

(async () => {
  const client = new MongoClient(uri);
  await client.connect();
  const docs = client.db().collection('documents');

  let undo = null;
  const record = (action, id, from, to) => {
    if (!undo) {
      const fresh = !fs.existsSync(undoPath);
      undo = fs.openSync(undoPath, 'a');
      if (fresh) fs.writeSync(undo, 'time,action,id,from,to\r\n');
    }
    fs.writeSync(undo, `${new Date().toISOString()},${action},${id},${from ?? ''},${to ?? ''}\r\n`);
  };

  /** One pass over all active folders: the sets of (group, parent, lower(name)). */
  async function findDuplicateSets() {
    const sets = new Map();
    for await (const f of docs.find(
      { isFolder: true, isDeleted: { $ne: true } },
      { projection: { name: 1, parentId: 1, groupId: 1, createdAt: 1 } }
    )) {
      const key = `${f.groupId}|${f.parentId ?? ''}|${String(f.name).toLowerCase()}`;
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key).push(f);
    }
    return [...sets.values()].filter(v => v.length > 1);
  }

  let merged = 0;
  let reparented = 0;
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const dups = await findDuplicateSets();
    console.log(`${apply ? `round ${round}: ` : ''}duplicate folder sets: ${dups.length}`);
    if (!dups.length) break;
    for (const set of dups) {
      set.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      const keeper = set[0];
      const extras = set.slice(1);
      const counts = [];
      for (const e of extras) {
        counts.push(await docs.countDocuments({ parentId: e._id, isDeleted: { $ne: true } }));
      }
      console.log(
        `  "${keeper.name}" keep ${keeper._id} (${new Date(keeper.createdAt).toISOString().slice(0, 10)}); ` +
          extras.map((e, i) => `merge ${e._id} (${counts[i]} active children)`).join(', ')
      );
      if (!apply) continue;
      for (const e of extras) {
        // Record every child before moving it, so the merge can be reversed.
        const children = await docs
          .find({ parentId: e._id, isDeleted: { $ne: true } }, { projection: { _id: 1 } })
          .toArray();
        for (const c of children) record('reparent', c._id, e._id, keeper._id);
        const moved = await docs.updateMany(
          { _id: { $in: children.map(c => c._id) } },
          { $set: { parentId: keeper._id, updatedAt: new Date() } }
        );
        record('delete', e._id, e.parentId, '');
        await docs.updateOne(
          { _id: e._id },
          { $set: { isDeleted: true, deletionDate: new Date(), updatedAt: new Date() } }
        );
        record('count', keeper._id, `+${moved.modifiedCount}`, '');
        await docs.updateOne({ _id: keeper._id }, { $inc: { totalItems: moved.modifiedCount } });
        reparented += moved.modifiedCount;
        merged++;
      }
    }
    if (!apply) break; // the report is a single pass
    if (round === MAX_ROUNDS) console.log(`stopped after ${MAX_ROUNDS} rounds; run again to continue`);
  }
  if (undo !== null) fs.closeSync(undo);
  console.log(
    apply
      ? `merged ${merged} extra folders, re-parented ${reparented} items; undo record: ${undoPath}`
      : 'dry run; re-run with --apply to merge (nested duplicates are handled in further rounds)'
  );
  await client.close();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
