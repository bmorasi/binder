// Checks that every per-game catalog URI (MONGODB_URI_CATALOG_<GAME>) is set and reachable.
// Prints only game names, host-free status and document counts; never the connection string.
require('dotenv').config();
const mongoose = require('mongoose');
const { KNOWN_GAMES, uriForGame, envSuffix } = require('../lib/catalogUri');

async function main() {
  const shared = String(process.env.MONGODB_URI_CATALOG || '');
  const seen = new Map();
  let failed = 0;
  for (const game of KNOWN_GAMES) {
    const name = `MONGODB_URI_CATALOG_${envSuffix(game)}`;
    const uri = uriForGame(game);
    if (!uri) { console.log(`[${game}] ${name}: NOT SET`); failed++; continue; }
    if (uri === shared) { console.log(`[${game}] ${name}: same as the shared catalog URI (not a separate cluster)`); failed++; continue; }
    if (seen.has(uri)) console.log(`[${game}] shares a cluster with ${seen.get(uri)} (fine if intended; use different database names inside it)`);
    seen.set(uri, game);
    try {
      const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 15000 }).asPromise();
      const db = conn.db;
      const stats = await db.stats();
      const variants = await db.collection('catalog_variants').countDocuments({ game }).catch(() => 0);
      console.log(`[${game}] ${name}: reachable, database "${db.databaseName}", ${(stats.dataSize / 1048576).toFixed(1)} MB data, ${variants} ${game} variants already there`);
      await conn.close();
    } catch (err) {
      console.log(`[${game}] ${name}: CANNOT CONNECT (${err.message.split('\n')[0].slice(0, 120)})`);
      failed++;
    }
  }
  console.log(failed ? `${failed} problem(s) above.` : 'All per-game catalog URIs look good.');
}
main().then(() => process.exit(0)).catch((err) => { console.error(err.message); process.exit(1); });
