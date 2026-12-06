#!/usr/bin/env node
// Deletes catalog rows that point at nothing (see lib/catalogOrphans.js). Dry run by default.
//   node scripts/prune-orphans.js --prod --games=lorcana [--write]
require('dotenv').config();
const mongoose = require('mongoose');
const { catalogTargets, parseGames, describeHost } = require('../lib/catalogUri');
const { findOrphans, describeOrphanKeys } = require('../lib/catalogOrphans');

const argv = process.argv.slice(2);
const prod = argv.includes('--prod');
const write = argv.includes('--write');
const opt = (n, d = '') => (argv.find((a) => a.startsWith(`${n}=`)) || '').slice(n.length + 1) || d;

async function main() {
  const targets = catalogTargets(parseGames(opt('--games', 'all')), { prod, explicitUri: opt('--uri') });
  if (!targets.length) { console.error('No MongoDB URI.'); process.exit(1); }
  console.log(`\nPrune orphans: ${prod ? 'PRODUCTION' : 'dev'}, ${write ? 'WRITE' : 'DRY RUN'}`);
  for (const { uri, games } of targets) {
    console.log(`\n══ ${describeHost(uri)}  (games: ${games.join(', ')})`);
    const conn = await mongoose.createConnection(uri).asPromise();
    const db = conn.db;
    try {
      for (const game of games) {
        const o = await findOrphans(db, game);
        const vFilter = { game, printingKey: { $in: o.variantPrintingKeys } };
        const pFilter = { game, printingKey: { $in: o.printingKeys } };
        const cFilter = { game, oracleKey: { $in: o.oracleKeys } };
        const variants = o.variantPrintingKeys.length ? await db.collection('catalog_variants').countDocuments(vFilter) : 0;
        console.log(`[${game}] variants without printing=${variants}, printings without variants=${o.printingKeys.length}, cards without printings=${o.oracleKeys.length}`);
        if (variants) await explainVariants(db, game, o.variantPrintingKeys, vFilter);
        if (o.printingKeys.length) console.log(`  sample printings: ${o.printingKeys.slice(0, 10).join(', ')}`);
        if (o.oracleKeys.length) console.log(`  sample cards: ${o.oracleKeys.slice(0, 10).join(', ')}`);
        if (!write) continue;
        if (variants) console.log(`  deleted ${(await db.collection('catalog_variants').deleteMany(vFilter)).deletedCount} variants`);
        if (o.printingKeys.length) console.log(`  deleted ${(await db.collection('catalog_printings').deleteMany(pFilter)).deletedCount} printings`);
        if (o.oracleKeys.length) console.log(`  deleted ${(await db.collection('catalog_cards').deleteMany(cFilter)).deletedCount} cards`);
      }
    } finally {
      await conn.close();
    }
  }
  if (!write) console.log('\nDry run only. Re-run with --write to delete.');
}
// What the orphan variants are, so a big number can be checked before anything is deleted.
async function explainVariants(db, game, orphanKeys, vFilter) {
  const live = await db.collection('catalog_printings').distinct('printingKey', { game });
  const d = describeOrphanKeys(orphanKeys, live);
  const coll = db.collection('catalog_variants');
  const [priced, withCm, newest] = await Promise.all([
    coll.countDocuments({ ...vFilter, 'priceStatus.status': 'available' }),
    coll.countDocuments({ ...vFilter, 'providerVariantIds.cardmarketId': { $exists: true, $ne: null } }),
    coll.find(vFilter, { projection: { 'price.updatedAt': 1 } }).sort({ 'price.updatedAt': -1 }).limit(1).toArray(),
  ]);
  const lastPriced = newest[0]?.price?.updatedAt ? new Date(newest[0].price.updatedAt).toISOString().slice(0, 10) : 'never';
  console.log(`  orphan printing keys=${orphanKeys.length} across ${d.setCount} sets; ${d.nearLive} look like a live printing written another way`);
  console.log(`  orphan variants priced=${priced}, with cardmarket id=${withCm}, last price update=${lastPriced}`);
  console.log(`  top sets: ${d.topSets.map(([s, n]) => `${s}=${n}`).join(', ')}`);
  console.log(`  sample printing keys: ${orphanKeys.slice(0, 10).join(', ')}`);
  const sample = await coll.find(vFilter, { projection: { variantKey: 1 } }).limit(5).toArray();
  console.log(`  sample variant keys: ${sample.map((v) => v.variantKey).join(', ')}`);
}

main().catch((e) => { console.error('Fatal:', e.message || e); process.exit(1); });
