#!/usr/bin/env node
// Drops catalog indexes that are a strict prefix of another index (see lib/indexAudit.js).
// Dry run by default; pass --write to drop. Dropping frees space even on a cluster
// that is over quota and blocking writes.
//
//   node scripts/drop-redundant-indexes.js --prod
//   node scripts/drop-redundant-indexes.js --prod --write
require('dotenv').config();
const mongoose = require('mongoose');
const { findRedundantIndexes } = require('../lib/indexAudit');
const { catalogTargets, parseGames, describeHost } = require('../lib/catalogUri');

const argv = process.argv.slice(2);
const prod = argv.includes('--prod');
const write = argv.includes('--write');
const uriArg = (argv.find((a) => a.startsWith('--uri=')) || '').slice(6);
const gamesArg = (argv.find((a) => a.startsWith('--games=')) || '').slice(8) || 'all';
const COLLECTIONS = ['catalog_sets', 'catalog_cards', 'catalog_printings', 'catalog_variants'];
const mb = (n) => `${(Number(n || 0) / 1024 / 1024).toFixed(2)} MB`;

async function main() {
  const targets = catalogTargets(parseGames(gamesArg), { prod, explicitUri: uriArg });
  if (!targets.length) { console.error('No MongoDB URI.'); process.exit(1); }
  console.log(`\nRedundant index check: ${prod ? 'PRODUCTION' : 'dev'}, ${write ? 'WRITE' : 'DRY RUN'}`);
  let freed = 0;
  for (const { uri, games } of targets) {
    console.log(`\n══ ${describeHost(uri)}  (games: ${games.join(', ')})`);
    freed += await checkTarget(uri);
  }
  console.log(`\n${write ? 'Freed' : 'Would free'} about ${mb(freed)} of index space.`);
  if (!write) console.log('Dry run only. Re-run with --write to apply.');
}

async function checkTarget(uri) {
  const conn = await mongoose.createConnection(uri).asPromise();
  let freed = 0;
  try {
    for (const name of COLLECTIONS) {
      const coll = conn.db.collection(name);
      let indexes;
      try { indexes = await coll.indexes(); } catch { continue; }
      const stats = await conn.db.command({ collStats: name });
      for (const r of findRedundantIndexes(indexes)) {
        const size = stats.indexSizes?.[r.name] || 0;
        console.log(`  ${name}.${r.name}  ${mb(size)}  (covered by ${r.coveredBy})`);
        if (write) {
          await coll.dropIndex(r.name);
          console.log('    dropped');
        }
        freed += size;
      }
    }
  } finally {
    await conn.close();
  }
  return freed;
}
main().catch((e) => { console.error('Fatal:', e.message || e); process.exit(1); });
