#!/usr/bin/env node
// Convert variant priceHistory entries from { source, market, currency, recordedAt }
// objects to compact [epochSeconds, cents, pairCode] tuples (see lib/priceHistory.js),
// and cap the length. Dry run by default; pass --write to change data.
//
//   node scripts/compact-price-history.js --prod                 # dry run, prints savings
//   node scripts/compact-price-history.js --prod --write
//   options: --games=mtg,pokemon  --limit=30  --batch=500  --uri=<mongo uri>
require('dotenv').config();
const mongoose = require('mongoose');
const { BSON } = require('mongodb');
const { compactHistory } = require('../lib/priceHistory');

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d = '') => (argv.find((a) => a.startsWith(`${n}=`)) || '').slice(n.length + 1) || d;

const prod = flag('--prod');
const write = flag('--write');
const limit = Math.max(1, Number(opt('--limit', '30')) || 30);
const batchSize = Math.max(50, Number(opt('--batch', '500')) || 500);
const { catalogTargets, parseGames, describeHost } = require('../lib/catalogUri');
const targets = catalogTargets(parseGames(opt('--games', 'all')), { prod, explicitUri: opt('--uri') });
const size = (v) => BSON.calculateObjectSize({ v });
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

let scanned = 0, changed = 0, before = 0, after = 0;

async function main() {
  if (!targets.length) { console.error('No MongoDB URI.'); process.exit(1); }
  console.log(`\nCompact price history: ${prod ? 'PRODUCTION' : 'dev'}, cap=${limit}, ${write ? 'WRITE' : 'DRY RUN'}`);
  for (const target of targets) {
    console.log(`\n══ ${describeHost(target.uri)}  (games: ${target.games.join(', ')})`);
    await compactTarget(target);
  }
  printTotals();
}

async function compactTarget({ uri, games }) {
  const conn = await mongoose.createConnection(uri).asPromise();
  const coll = conn.db.collection('catalog_variants');
  try {
    for (const game of games) {
      // Needs conversion: any non-array (legacy object) entry, or longer than the cap.
      const filter = { game, $or: [
        { priceHistory: { $elemMatch: { recordedAt: { $exists: true } } } },
        { [`priceHistory.${limit}`]: { $exists: true } },
      ] };
      const cursor = coll.find(filter, { projection: { priceHistory: 1 } }).batchSize(batchSize);
      let ops = [];
      for await (const doc of cursor) {
        scanned++;
        const next = compactHistory(doc.priceHistory, limit);
        before += size(doc.priceHistory || []);
        after += size(next);
        changed++;
        if (write) ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set: { priceHistory: next } } } });
        if (ops.length >= batchSize) { await coll.bulkWrite(ops, { ordered: false }); ops = []; process.stdout.write('.'); }
      }
      if (ops.length) await coll.bulkWrite(ops, { ordered: false });
      console.log(`\n  ${game}: processed so far ${scanned}`);
    }
  } finally {
    await conn.close();
  }
}

function printTotals() {
  console.log(`\nVariants ${write ? 'converted' : 'that would be converted'}: ${changed}`);
  console.log(`priceHistory bytes: ${mb(before)} -> ${mb(after)} (saves ${mb(before - after)}, ${before ? Math.round((1 - after / before) * 100) : 0}%)`);
  if (!write) console.log('Dry run only. Re-run with --write to apply.');
  else console.log('Note: Atlas may keep freed space until it is reused; re-check with scripts/storage-report.js.');
}
main().catch((e) => { console.error('Fatal:', e.message || e); process.exit(1); });
