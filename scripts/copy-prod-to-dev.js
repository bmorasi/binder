#!/usr/bin/env node
/**
 * copy-prod-to-dev.js
 *
 * Copies all production collections to the development databases, wiping
 * the dev collections first so the result is an exact mirror.
 *
 * Clusters copied:
 *   MONGODB_URI        → MONGODB_URI_DEV         (core: cards, users, lists…)
 *   MONGODB_URI_SOCIAL → MONGODB_URI_DEV_SOCIAL  (social: posts, friends…)
 *
 * Usage:
 *   node scripts/copy-prod-to-dev.js [--dry-run]
 *
 * Flags:
 *   --dry-run   Print what would be copied without writing anything.
 *
 * ⚠️  This WIPES the dev databases before writing. Never point the dev URIs
 *    at production clusters.
 */

require("dotenv").config();
const mongoose = require("mongoose");

const DRY_RUN = process.argv.includes("--dry-run");

// ─── Cluster pairs ────────────────────────────────────────────────────────────
const CLUSTER_PAIRS = [
  {
    label: "core",
    src: process.env.MONGODB_URI,
    dst: process.env.MONGODB_URI_DEV,
  },
  {
    label: "social",
    src: process.env.MONGODB_URI_SOCIAL,
    dst: process.env.MONGODB_URI_DEV_SOCIAL,
  },
];

// ─── Safety guard ─────────────────────────────────────────────────────────────
function assertNotSameCluster(src, dst, label) {
  // Strip credentials and query params, compare host+db path.
  const normalize = (uri) => uri.replace(/\/\/[^@]+@/, "//").replace(/\?.*$/, "").toLowerCase();
  if (normalize(src) === normalize(dst)) {
    console.error(`\n❌ [${label}] Source and destination appear to be the same cluster.`);
    console.error("   Aborting to prevent overwriting production data.\n");
    process.exit(1);
  }
}

function redactMongoUri(uri) {
  return String(uri || "").replace(/:\/\/[^@]+@/, "://***@");
}

// ─── Copy one cluster ─────────────────────────────────────────────────────────
async function copyCluster({ label, src, dst }) {
  if (!src) { console.warn(`⚠️  [${label}] Source URI not set - skipping.`); return; }
  if (!dst) { console.warn(`⚠️  [${label}] Dev URI not set - skipping.`); return; }

  assertNotSameCluster(src, dst, label);

  let srcConn = null;
  let dstConn = null;
  try {
    srcConn = await mongoose.createConnection(src).asPromise();
    dstConn = await mongoose.createConnection(dst).asPromise();

    const srcDb = srcConn.db;
    const dstDb = dstConn.db;

    const collections = await srcDb.listCollections().toArray();
    const names = collections.map((c) => c.name).sort();

    console.log(`\n── ${label.toUpperCase()} (${names.length} collections) ${"─".repeat(Math.max(0, 50 - label.length))}`);
    console.log(`   src: ${redactMongoUri(src)}`);
    console.log(`   dst: ${redactMongoUri(dst)}\n`);

    let totalCopied = 0;

    for (const name of names) {
      const docs = await srcDb.collection(name).find({}).toArray();
      process.stdout.write(`   ${name.padEnd(24)} ${String(docs.length).padStart(6)} docs  `);

      if (DRY_RUN) {
        console.log("(dry-run - skipped)");
        continue;
      }

      if (docs.length === 0) {
        // Still drop+recreate so the collection exists in dev.
        await dstDb.collection(name).drop().catch(() => {});
        console.log("cleared (was empty)");
        continue;
      }

      // Wipe existing dev data for this collection, then bulk-insert.
      await dstDb.collection(name).drop().catch(() => {});
      const result = await dstDb.collection(name).insertMany(docs, { ordered: false });
      totalCopied += result.insertedCount;
      console.log(`✔ copied`);
    }

    if (!DRY_RUN) console.log(`\n   ✔ ${label} total: ${totalCopied} documents copied`);
  } finally {
    await Promise.allSettled([
      srcConn ? srcConn.close() : Promise.resolve(),
      dstConn ? dstConn.close() : Promise.resolve(),
    ]);
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────
(async () => {
  console.log("\n══════════════════════════════════════════════════════════");
  console.log("  copy-prod-to-dev  -  mirror production → dev");
  if (DRY_RUN) console.log("  ⚠️  DRY RUN - no data will be written");
  console.log("══════════════════════════════════════════════════════════");

  for (const pair of CLUSTER_PAIRS) {
    await copyCluster(pair);
  }

  console.log("\n══════════════════════════════════════════════════════════");
  console.log(DRY_RUN ? "  Dry run complete." : "  ✅ Done. Dev databases are now a copy of production.");
  console.log("══════════════════════════════════════════════════════════\n");
})().catch((err) => {
  console.error("\nFatal:", err.message);
  process.exit(1);
});
