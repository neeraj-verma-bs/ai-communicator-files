#!/usr/bin/env node
/**
 * Merge duplicate folder documents: folders that share (group, parent, name)
 * case-insensitively while both are active. Reports by default; `--apply`
 * merges each set into its oldest member (re-parents the others' active
 * children into it, fixes item counts, soft-deletes the now-empty extras).
 *
 *   cd <repo>; set DATABASE_URL=...; node scripts/dedupe-folders.js [--apply]
 *
 * Run it BEFORE the server can create the unique folder-name index
 * (`uniq_folder_name_in_parent`); the index refuses to build while duplicates
 * exist. The script talks to Mongo directly, so the sync-events journal does
 * not see the re-parenting: the desktop agent reconciles the moved children
 * by path on its next full pass (same names, same ids).
 */
const { MongoClient, ObjectId } = require('mongodb');

const apply = process.argv.includes('--apply');
const uri = process.env.DATABASE_URL;
if (!uri) {
  console.error('DATABASE_URL is not set');
  process.exit(2);
}

(async () => {
  const client = new MongoClient(uri);
  await client.connect();
  const docs = client.db().collection('documents');

  // Group active folders by (group, parent, lower(name)).
  const sets = new Map();
  for await (const f of docs.find(
    { isFolder: true, isDeleted: { $ne: true } },
    { projection: { name: 1, parentId: 1, groupId: 1, createdAt: 1 } }
  )) {
    const key = `${f.groupId}|${f.parentId ?? ''}|${String(f.name).toLowerCase()}`;
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(f);
  }
  const dups = [...sets.values()].filter(v => v.length > 1);
  console.log(`duplicate folder sets: ${dups.length}`);
  let merged = 0;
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
      const moved = await docs.updateMany(
        { parentId: e._id, isDeleted: { $ne: true } },
        { $set: { parentId: keeper._id, updatedAt: new Date() } }
      );
      await docs.updateOne(
        { _id: e._id },
        { $set: { isDeleted: true, deletionDate: new Date(), updatedAt: new Date() } }
      );
      await docs.updateOne({ _id: keeper._id }, { $inc: { totalItems: moved.modifiedCount } });
      merged++;
    }
  }
  console.log(apply ? `merged ${merged} extra folders` : 'dry run; re-run with --apply to merge');
  await client.close();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
