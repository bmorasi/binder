#!/usr/bin/env node
// Read-only report of where catalog storage goes. Safe to run on production.
//
//   node scripts/storage-report.js [--prod] [--games=all|mtg,pokemon] [--uri=<mongo uri>]
// Visits each database once (per-game catalogs when CATALOG_PER_GAME=1, else the shared one).
require('dotenv').config();
const mongoose = require('mongoose');
const { catalogTargets, parseGames, describeHost } = require('../lib/catalogUri');
const { findOrphans } = require('../lib/catalogOrphans');

const prod = process.argv.includes('--prod');
const uriArg = (process.argv.find((a) => a.startsWith('--uri=')) || '').slice(6);
const gamesArg = (process.argv.find((a) => a.startsWith('--games=')) || '').slice(8) || 'all';

const mb = (n) => `${(Number(n || 0) / 1024 / 1024).toFixed(1)} MB`;
const COLLECTIONS = ['catalog_sets', 'catalog_cards', 'catalog_printings', 'catalog_variants'];

async function reportTarget({ uri, games }) {
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  try {
    console.log(`\n══ ${describeHost(uri)}  (games: ${games.join(', ')}) ${prod ? 'PRODUCTION' : 'dev'}`);
    const dbStats = await db.command({ dbStats: 1 });
    console.log(`Database: data ${mb(dbStats.dataSize)}, storage ${mb(dbStats.storageSize)}, indexes ${mb(dbStats.indexSize)}`);
    const logical = Number(dbStats.dataSize) + Number(dbStats.indexSize);
    console.log(`Atlas free-tier measure (logical data + indexes): ~${mb(logical)} of 512 MB (${Math.round(logical / 1024 / 1024 / 512 * 100)}%)\n`);

    const names = new Set((await db.listCollections().toArray()).map((c) => c.name));
    const all = [...COLLECTIONS, ...[...names].filter((n) => !COLLECTIONS.includes(n))].filter((n) => names.has(n));
    for (const name of all) {
      const s = await db.command({ collStats: name });
      console.log(`${name.padEnd(22)} docs=${String(s.count).padStart(8)} data=${mb(s.size).padStart(9)} storage=${mb(s.storageSize).padStart(9)} indexes=${mb(s.totalIndexSize).padStart(9)} avgDoc=${Math.round(s.avgObjSize || 0)}B`);
      const idx = Object.entries(s.indexSizes || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
      for (const [iname, size] of idx) console.log(`    index ${iname.padEnd(40)} ${mb(size)}`);
    }

    if (names.has('catalog_variants')) {
      console.log('\nVariant field sizes (sample of up to 5000 documents)');
      const [r] = await db.collection('catalog_variants').aggregate([
        { $sample: { size: 5000 } },
        { $project: {
            doc: { $bsonSize: '$$ROOT' },
            history: { $bsonSize: { h: { $ifNull: ['$priceHistory', []] } } },
            historyLen: { $size: { $ifNull: ['$priceHistory', []] } },
            legacyEntries: { $size: { $filter: { input: { $ifNull: ['$priceHistory', []] }, as: 'e', cond: { $eq: [{ $type: '$$e' }, 'object'] } } } },
            price: { $bsonSize: { $ifNull: ['$price', {}] } },
            links: { $bsonSize: { $ifNull: ['$links', {}] } },
            providerVariantIds: { $bsonSize: { $ifNull: ['$providerVariantIds', {}] } },
        } },
        { $group: { _id: null, n: { $sum: 1 }, doc: { $avg: '$doc' }, history: { $avg: '$history' }, historyLen: { $avg: '$historyLen' },
            legacy: { $sum: '$legacyEntries' }, price: { $avg: '$price' }, links: { $avg: '$links' }, ids: { $avg: '$providerVariantIds' } } },
      ]).toArray();
      if (r) {
        const pct = (x) => `${Math.round((x / r.doc) * 100)}%`;
        console.log(`  sampled ${r.n}; avg document ${Math.round(r.doc)}B`);
        console.log(`  priceHistory   ${Math.round(r.history)}B avg (${pct(r.history)}), ${r.historyLen.toFixed(1)} entries avg, ${r.legacy} legacy object entries in sample`);
        console.log(`  price          ${Math.round(r.price)}B (${pct(r.price)})`);
        console.log(`  providerIds    ${Math.round(r.ids)}B (${pct(r.ids)})`);
        console.log(`  links          ${Math.round(r.links)}B (${pct(r.links)})`);
      }
    }

    // Per game: document counts, version categories, and rows that point at nothing.
    for (const game of games) {
      const count = (name, filter = {}) => (names.has(name) ? db.collection(name).countDocuments({ game, ...filter }) : 0);
      const [sets, cards, printings, variants, priced, uncategorized] = await Promise.all([
        count('catalog_sets'), count('catalog_cards'), count('catalog_printings'), count('catalog_variants'),
        count('catalog_variants', { 'price.sources': { $exists: true, $ne: {} } }),
        count('catalog_variants', { $or: [{ category: { $exists: false } }, { category: '' }] }),
      ]);
      if (!cards && !variants) continue;
      console.log(`\n[${game}] sets=${sets} cards=${cards} printings=${printings} variants=${variants} priced=${priced} uncategorized=${uncategorized}`);
      const orphans = await findOrphans(db, game);
      const orphanVariants = orphans.variantPrintingKeys.length
        ? await db.collection('catalog_variants').countDocuments({ game, printingKey: { $in: orphans.variantPrintingKeys } }) : 0;
      console.log(`[${game}] orphans: variants without printing=${orphanVariants}, printings without variants=${orphans.printingKeys.length}, cards without printings=${orphans.oracleKeys.length}`);
    }
  } finally {
    await conn.close();
  }
}

async function main() {
  const targets = catalogTargets(parseGames(gamesArg), { prod, explicitUri: uriArg });
  if (!targets.length) { console.error('No MongoDB URI (set MONGODB_URI_CATALOG[_<GAME>] or pass --uri=).'); process.exit(1); }
  for (const target of targets) await reportTarget(target);
}
main().catch((e) => { console.error('Fatal:', e.message || e); process.exit(1); });
