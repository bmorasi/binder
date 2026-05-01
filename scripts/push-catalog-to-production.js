#!/usr/bin/env node

require("dotenv").config();
const mongoose = require("mongoose");

const SOURCE_URI = process.env.MONGODB_URI_DEV_CATALOG || "";
const TARGET_URI = process.env.MONGODB_URI_CATALOG || "";

const COLLECTIONS = [
  { name: "catalog_sets", keyField: "setKey" },
  { name: "catalog_cards", keyField: "oracleKey" },
  { name: "catalog_printings", keyField: "printingKey" },
  { name: "catalog_variants", keyField: "variantKey" },
];

function parseArgs(argv) {
  const args = {
    dryRun: argv.includes("--dry-run"),
    batchSize: 500,
    collections: COLLECTIONS.map((entry) => entry.name),
    sinceHours: null,
  };

  for (const arg of argv.slice(2)) {
    if (arg.startsWith("--batch-size=")) {
      const parsed = Number(arg.replace("--batch-size=", ""));
      if (Number.isFinite(parsed) && parsed > 0) args.batchSize = Math.max(50, Math.floor(parsed));
    } else if (arg.startsWith("--collections=")) {
      const values = arg.replace("--collections=", "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      if (values.length) args.collections = values;
    } else if (arg.startsWith("--since-hours=")) {
      const parsed = Number(arg.replace("--since-hours=", ""));
      if (Number.isFinite(parsed) && parsed > 0) args.sinceHours = parsed;
    }
  }

  return args;
}

function redactUri(uri = "") {
  return String(uri || "").replace(/:\/\/.*@/, "://***@");
}

function normalizeUri(uri = "") {
  return String(uri || "")
    .replace(/\/\/[^@]+@/, "//")
    .replace(/\?.*$/, "")
    .toLowerCase();
}

function assertSafeClusters(sourceUri, targetUri) {
  if (!sourceUri || !targetUri) {
    throw new Error("Missing URI. Set MONGODB_URI_DEV_CATALOG and MONGODB_URI_CATALOG.");
  }
  if (normalizeUri(sourceUri) === normalizeUri(targetUri)) {
    throw new Error("Source and target catalog URIs are the same. Aborting.");
  }
}

function stripId(doc) {
  if (!doc || typeof doc !== "object") return doc;
  const { _id, ...rest } = doc;
  return rest;
}

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}

function docsEqual(a, b) {
  return stableStringify(stripId(a)) === stableStringify(stripId(b));
}

function buildSinceQuery(sinceHours) {
  if (!Number.isFinite(sinceHours) || sinceHours <= 0) return {};
  const sinceDate = new Date(Date.now() - sinceHours * 60 * 60 * 1000);
  return {
    $or: [
      { updatedAt: { $gte: sinceDate } },
      { createdAt: { $gte: sinceDate } },
    ],
  };
}

async function syncCollection({ srcDb, dstDb, collectionName, keyField, dryRun, batchSize, sinceQuery }) {
  const sourceCollection = srcDb.collection(collectionName);
  const targetCollection = dstDb.collection(collectionName);

  const cursor = sourceCollection.find(sinceQuery).batchSize(batchSize);

  const stats = {
    scanned: 0,
    unchanged: 0,
    changed: 0,
    inserted: 0,
    updated: 0,
  };

  let batch = [];

  async function flushBatch() {
    if (!batch.length) return;

    const docs = batch;
    batch = [];

    const keys = docs
      .map((doc) => doc?.[keyField])
      .filter((value) => value !== undefined && value !== null && String(value).trim() !== "");

    const targetDocs = await targetCollection.find({ [keyField]: { $in: keys } }).toArray();
    const targetByKey = new Map(targetDocs.map((doc) => [String(doc[keyField]), doc]));

    const operations = [];
    for (const doc of docs) {
      stats.scanned += 1;
      const keyValue = doc?.[keyField];
      if (keyValue === undefined || keyValue === null || String(keyValue).trim() === "") {
        stats.unchanged += 1;
        continue;
      }

      const existing = targetByKey.get(String(keyValue));
      if (existing && docsEqual(existing, doc)) {
        stats.unchanged += 1;
        continue;
      }

      stats.changed += 1;
      operations.push({
        replaceOne: {
          filter: { [keyField]: keyValue },
          replacement: stripId(doc),
          upsert: true,
        },
      });
    }

    if (!operations.length || dryRun) return;

    const result = await targetCollection.bulkWrite(operations, { ordered: false });
    stats.inserted += Number(result?.upsertedCount || 0);
    stats.updated += Number(result?.modifiedCount || 0);
  }

  for await (const doc of cursor) {
    batch.push(doc);
    if (batch.length >= batchSize) {
      await flushBatch();
    }
  }

  await flushBatch();
  await cursor.close();
  return stats;
}

async function run() {
  const config = parseArgs(process.argv);
  assertSafeClusters(SOURCE_URI, TARGET_URI);

  const selectedCollections = COLLECTIONS.filter((entry) => config.collections.includes(entry.name));
  if (!selectedCollections.length) {
    throw new Error("No valid collections selected. Use --collections=catalog_sets,catalog_cards,...");
  }

  const sinceQuery = buildSinceQuery(config.sinceHours);
  const scopeLabel = Object.keys(sinceQuery).length ? `incremental (last ${config.sinceHours}h)` : "full compare";

  console.log("\n── Push Catalog Dev -> Prod ─────────────────────────────");
  console.log("  Source:", redactUri(SOURCE_URI));
  console.log("  Target:", redactUri(TARGET_URI));
  console.log("  Scope :", scopeLabel);
  console.log("  Batch :", config.batchSize);
  console.log("  Mode  :", config.dryRun ? "dry-run" : "write");
  console.log("  Collections:", selectedCollections.map((entry) => entry.name).join(", "));
  console.log("──────────────────────────────────────────────────────────\n");

  const sourceConn = await mongoose.createConnection(SOURCE_URI).asPromise();
  const targetConn = await mongoose.createConnection(TARGET_URI).asPromise();

  try {
    const sourceDb = sourceConn.db;
    const targetDb = targetConn.db;

    const totals = {
      scanned: 0,
      unchanged: 0,
      changed: 0,
      inserted: 0,
      updated: 0,
    };

    for (const entry of selectedCollections) {
      console.log(`Syncing ${entry.name}...`);
      const stats = await syncCollection({
        srcDb: sourceDb,
        dstDb: targetDb,
        collectionName: entry.name,
        keyField: entry.keyField,
        dryRun: config.dryRun,
        batchSize: config.batchSize,
        sinceQuery,
      });

      totals.scanned += stats.scanned;
      totals.unchanged += stats.unchanged;
      totals.changed += stats.changed;
      totals.inserted += stats.inserted;
      totals.updated += stats.updated;

      console.log(`  scanned=${stats.scanned} unchanged=${stats.unchanged} changed=${stats.changed} inserted=${stats.inserted} updated=${stats.updated}`);
    }

    console.log("\n  Summary");
    console.log(`    scanned   ${totals.scanned}`);
    console.log(`    unchanged ${totals.unchanged}`);
    console.log(`    changed   ${totals.changed}`);
    console.log(`    inserted  ${totals.inserted}`);
    console.log(`    updated   ${totals.updated}`);
    console.log(config.dryRun ? "\n  Dry run complete.\n" : "\n  Push complete.\n");
  } finally {
    await sourceConn.close();
    await targetConn.close();
  }
}

run().catch((err) => {
  console.error("Fatal:", err.message || err);
  process.exit(1);
});
