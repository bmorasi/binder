// Copies one game's catalog from the shared catalog database into its own database,
// so the shared one drops under the free-plan size limit once the game is removed.
//
//   node scripts/split-catalog-game.js --game=pokemon --target-uri=mongodb+srv://... [--prod] [--copy] [--delete-source]
//
// Default is a dry run that only counts documents. --copy copies them (idempotent upserts
// by key, safe to repeat). --delete-source removes the game from the shared database and
// only runs after every copied collection has been verified to have the same count.
// After a split, set MONGODB_URI_CATALOG_<GAME> on the app (see lib/catalogStore.js).
require('dotenv').config();
const { uriForGame } = require('../lib/catalogUri');
const { normalizeCatalogGame } = require('../lib/catalogKeys');
const mongoose = require('mongoose');

const COLLECTIONS = ['catalog_sets', 'catalog_cards', 'catalog_printings', 'catalog_variants'];
const KEY = { catalog_sets: 'setKey', catalog_cards: 'oracleKey', catalog_printings: 'printingKey', catalog_variants: 'variantKey' };

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}
const flag = (name) => process.argv.includes(`--${name}`);

async function main() {
  const game = arg('game');
  const targetUri = arg('target-uri') || process.env.SPLIT_TARGET_URI || (game ? uriForGame(normalizeCatalogGame(game)) : '');
  const prod = flag('prod');
  const copy = flag('copy');
  const deleteSource = flag('delete-source');
  if (!game) throw new Error('--game is required (mtg, pokemon, lorcana, onepiece, riftbound)');
  if (!targetUri) throw new Error('--target-uri, SPLIT_TARGET_URI or MONGODB_URI_CATALOG_<GAME> is required');
  const sourceUri = (prod ? process.env.MONGODB_URI_CATALOG : (process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG)) || '';
  if (!sourceUri) throw new Error('Missing source catalog URI (MONGODB_URI_CATALOG / MONGODB_URI_DEV_CATALOG).');
  if (sourceUri === targetUri) throw new Error('Source and target are the same database.');

  const source = (await mongoose.createConnection(sourceUri).asPromise()).db;
  const targetConn = await mongoose.createConnection(targetUri).asPromise();
  const target = targetConn.db;
  try {
    for (const name of COLLECTIONS) {
      const total = await source.collection(name).countDocuments({ game });
      let copied = 0;
      if (copy) {
        const cursor = source.collection(name).find({ game });
        let batch = [];
        const flush = async () => {
          if (!batch.length) return;
          await target.collection(name).bulkWrite(batch.map((doc) => ({
            replaceOne: { filter: { game, [KEY[name]]: doc[KEY[name]] }, replacement: doc, upsert: true },
          })), { ordered: false });
          copied += batch.length;
          batch = [];
        };
        for await (const doc of cursor) { batch.push(doc); if (batch.length >= 500) await flush(); }
        await flush();
      }
      const inTarget = await target.collection(name).countDocuments({ game });
      console.log(`[${game}] ${name}: source ${total}, target ${inTarget}${copy ? `, copied ${copied}` : ''}`);
      if (copy && inTarget < total) throw new Error(`${name}: target has fewer documents than source; stopping.`);
    }
    if (deleteSource) {
      if (!copy) throw new Error('--delete-source needs --copy in the same run so counts are verified first.');
      for (const name of COLLECTIONS) {
        const out = await source.collection(name).deleteMany({ game });
        console.log(`[${game}] deleted ${out.deletedCount} from shared ${name}`);
      }
    } else if (!copy) {
      console.log('Dry run: nothing copied. Add --copy to copy; add --delete-source to free the shared database afterwards.');
    }
  } finally {
    await targetConn.close();
  }
}

main().then(() => process.exit(0)).catch((err) => { console.error(err.message); process.exit(1); });
