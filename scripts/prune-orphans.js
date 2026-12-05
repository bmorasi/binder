#!/usr/bin/env node
// Deletes catalog rows that point at nothing (see lib/catalogOrphans.js). Dry run by default.
//   node scripts/prune-orphans.js --prod --games=lorcana [--write]
require('dotenv').config();
const mongoose = require('mongoose');
const { catalogTargets, parseGames, describeHost } = require('../lib/catalogUri');
const { findOrphans } = require('../lib/catalogOrphans');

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
main().catch((e) => { console.error('Fatal:', e.message || e); process.exit(1); });
