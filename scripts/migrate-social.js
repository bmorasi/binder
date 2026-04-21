#!/usr/bin/env node
/**
 * migrate-social.js
 * One-time migration: copies all social collections from the core cluster
 * (MONGODB_URI) to the social cluster (MONGODB_URI_SOCIAL).
 *
 * Collections migrated:
 *   friendrequests, friends, posts, conventions,
 *   notifications, notifprefs, appupdates
 *
 * Safe to re-run — uses insertMany with ordered:false, so already-migrated
 * docs (duplicate _id) are skipped without aborting the rest.
 *
 * Usage:
 *   node scripts/migrate-social.js
 */

require('dotenv').config();
const mongoose = require('mongoose');

const CORE_URI   = process.env.MONGODB_URI        || 'mongodb://localhost:27017/tcg-vault';
const SOCIAL_URI = process.env.MONGODB_URI_SOCIAL;

if (!SOCIAL_URI) {
  console.error('\nError: MONGODB_URI_SOCIAL is not set in your .env file.\n');
  process.exit(1);
}

// Collections to migrate (MongoDB collection names, lowercase plural)
const COLLECTIONS = [
  'friendrequests',
  'friends',
  'posts',
  'conventions',
  'notifications',
  'notifprefs',
  'appupdates',
];

async function migrate() {
  console.log('\n── TCG Vault Social Migration ───────────────────────────────');
  console.log('  Source :', CORE_URI.replace(/:\/\/.*@/, '://***@'));
  console.log('  Target :', SOCIAL_URI.replace(/:\/\/.*@/, '://***@'));
  console.log('─────────────────────────────────────────────────────────────\n');

  const sourceConn = await mongoose.createConnection(CORE_URI).asPromise();
  const targetConn = await mongoose.createConnection(SOCIAL_URI).asPromise();

  console.log('  ✔ Both clusters connected\n');

  const sourceDb = sourceConn.db;
  const targetDb = targetConn.db;

  let totalMigrated = 0;
  let totalSkipped  = 0;

  for (const collName of COLLECTIONS) {
    process.stdout.write(`  Migrating ${collName.padEnd(20)}`);

    const docs = await sourceDb.collection(collName).find({}).toArray();

    if (docs.length === 0) {
      console.log('— 0 docs, skipped');
      continue;
    }

    let inserted = 0;
    let skipped  = 0;

    try {
      const result = await targetDb.collection(collName).insertMany(docs, { ordered: false });
      inserted = result.insertedCount;
    } catch (err) {
      // BulkWriteError: extract inserted vs duplicate counts
      if (err.code === 11000 || err.name === 'MongoBulkWriteError') {
        inserted = err.result?.nInserted ?? err.insertedCount ?? 0;
        skipped  = docs.length - inserted;
      } else {
        console.log(`\n    ✗ Error: ${err.message}`);
        continue;
      }
    }

    totalMigrated += inserted;
    totalSkipped  += skipped;

    const note = skipped > 0 ? ` (${skipped} already existed, skipped)` : '';
    console.log(`✔ ${inserted} / ${docs.length} inserted${note}`);
  }

  console.log('\n─────────────────────────────────────────────────────────────');
  console.log(`  Total inserted : ${totalMigrated}`);
  console.log(`  Total skipped  : ${totalSkipped} (duplicate _id — already in target)`);
  console.log('─────────────────────────────────────────────────────────────\n');

  await sourceConn.close();
  await targetConn.close();

  console.log('  ✔ Done. You can now restart the server with both URIs set.\n');
}

migrate().catch(err => {
  console.error('Fatal error:', err.message);
  process.exit(1);
});
