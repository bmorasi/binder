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

const DEFAULT_RETRY_ATTEMPTS = 5;
const DEFAULT_RETRY_BASE_DELAY_MS = 800;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableMongoError(err) {
  const message = String(err?.message || "").toLowerCase();
  if (!message) return false;
  return [
    "econnrefused",
    "etimedout",
    "timed out",
    "connection",
    "network",
    "server selection",
    "topology",
    "closed",
    "not primary",
    "node is recovering",
  ].some((token) => message.includes(token));
}

async function withRetry(task, { label = "operation", attempts = DEFAULT_RETRY_ATTEMPTS, baseDelayMs = DEFAULT_RETRY_BASE_DELAY_MS } = {}) {
  let lastError = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await task();
    } catch (err) {
      lastError = err;
      const retryable = isRetryableMongoError(err);
      if (!retryable || attempt >= attempts) break;

      const jitter = Math.floor(Math.random() * 300);
      const waitMs = baseDelayMs * (2 ** (attempt - 1)) + jitter;
      console.warn(`[retry] ${label} failed (attempt ${attempt}/${attempts}): ${err.message}. Retrying in ${waitMs}ms...`);
      await sleep(waitMs);
    }
  }

  throw lastError;
}

function createProgressReporter(label, total) {
  const canRedraw = Boolean(process.stdout && process.stdout.isTTY);
  const safeTotal = Math.max(1, Number(total) || 1);
  let lastRenderedLength = 0;

  function render(current, suffix = "") {
    const clampedCurrent = Math.min(Math.max(0, Number(current) || 0), safeTotal);
    const ratio = clampedCurrent / safeTotal;
    const width = 28;
    const filled = Math.round(ratio * width);
    const bar = `[${"=".repeat(filled)}${".".repeat(Math.max(0, width - filled))}]`;
    const line = `${label} ${bar} ${String(clampedCurrent).padStart(String(safeTotal).length)} / ${safeTotal} ${String(Math.round(ratio * 100)).padStart(3)}%${suffix ? ` ${suffix}` : ""}`;

    if (!canRedraw) {
      if (clampedCurrent === safeTotal) console.log(line);
      return;
    }

    const padded = line.padEnd(lastRenderedLength, " ");
    process.stdout.write(`\r${padded}`);
    lastRenderedLength = Math.max(lastRenderedLength, line.length);
  }

  function done(suffix = "") {
    render(safeTotal, suffix);
    if (canRedraw) process.stdout.write("\n");
  }

  return { render, done };
}

function formatMiniProgress({ selectedCollections, countsByCollection, scannedByCollection }) {
  const aliases = {
    catalog_sets: "sets",
    catalog_cards: "cards",
    catalog_printings: "prints",
    catalog_variants: "variants",
  };

  const parts = selectedCollections.map((entry) => {
    const total = Math.max(0, Number(countsByCollection.get(entry.name) || 0));
    const scanned = Math.max(0, Number(scannedByCollection.get(entry.name) || 0));
    const percent = total > 0 ? Math.min(100, Math.round((scanned / total) * 100)) : 100;
    const label = aliases[entry.name] || entry.name;
    return `${label} ${String(percent).padStart(3)}%`;
  });

  return parts.join(" | ");
}

function parseArgs(argv) {
  const collectionAliasMap = {
    sets: "catalog_sets",
    cards: "catalog_cards",
    printings: "catalog_printings",
    variants: "catalog_variants",
  };
  const gameAliasMap = {
    mtg: "mtg",
    magic: "mtg",
    pokemon: "pokemon",
    "pokémon": "pokemon",
    onepiece: "onepiece",
    "one piece": "onepiece",
    optcg: "onepiece",
    lorcana: "lorcana",
    riftbound: "riftbound",
  };

  const normalizeCollection = (value = "") => {
    const raw = String(value || "").trim().toLowerCase();
    if (!raw) return "";
    if (collectionAliasMap[raw]) return collectionAliasMap[raw];
    if (raw.startsWith("catalog_")) return raw;
    return `catalog_${raw}`;
  };

  const normalizeGame = (value = "") => {
    const raw = String(value || "").trim().toLowerCase();
    if (!raw) return "";
    const compact = raw.replace(/[^a-z0-9]+/g, "");
    if (gameAliasMap[raw]) return gameAliasMap[raw];
    if (gameAliasMap[compact]) return gameAliasMap[compact];
    return compact || raw;
  };

  const args = {
    dryRun: argv.includes("--dry-run"),
    batchSize: 500,
    collections: COLLECTIONS.map((entry) => entry.name),
    sinceHours: null,
    games: [],
  };

  const positionalCollections = [];

  for (const arg of argv.slice(2)) {
    if (arg.startsWith("--batch-size=")) {
      const parsed = Number(arg.replace("--batch-size=", ""));
      if (Number.isFinite(parsed) && parsed > 0) args.batchSize = Math.max(50, Math.floor(parsed));
    } else if (arg.startsWith("--collections=")) {
      const values = arg.replace("--collections=", "")
        .split(",")
        .map((value) => normalizeCollection(value))
        .filter(Boolean);
      if (values.length) args.collections = values;
    } else if (arg.startsWith("--collection=")) {
      const value = normalizeCollection(arg.replace("--collection=", ""));
      if (value) args.collections = [value];
    } else if (arg.startsWith("--since-hours=")) {
      const parsed = Number(arg.replace("--since-hours=", ""));
      if (Number.isFinite(parsed) && parsed > 0) args.sinceHours = parsed;
    } else if (arg.startsWith("--games=")) {
      const values = arg.replace("--games=", "")
        .split(",")
        .map((value) => normalizeGame(value))
        .filter(Boolean);
      if (values.length) args.games = Array.from(new Set(values));
    } else if (arg.startsWith("--game=")) {
      const value = normalizeGame(arg.replace("--game=", ""));
      if (value) args.games = [value];
    } else if (!arg.startsWith("--")) {
      const value = normalizeCollection(arg);
      if (value) positionalCollections.push(value);
    }
  }

  if (positionalCollections.length) {
    args.collections = Array.from(new Set(positionalCollections));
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

function buildSyncQuery({ sinceHours, games = [] }) {
  const sinceQuery = buildSinceQuery(sinceHours);
  const normalizedGames = Array.from(new Set(
    (Array.isArray(games) ? games : [])
      .map((value) => String(value || "").trim().toLowerCase())
      .filter(Boolean),
  ));

  if (!normalizedGames.length) return sinceQuery;
  return {
    ...sinceQuery,
    game: { $in: normalizedGames },
  };
}

async function syncCollection({ srcDb, dstDb, collectionName, keyField, dryRun, batchSize, query, onBatchScanned }) {
  const sourceCollection = srcDb.collection(collectionName);
  const targetCollection = dstDb.collection(collectionName);

  const cursor = sourceCollection.find(query).batchSize(batchSize);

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
    if (typeof onBatchScanned === "function") onBatchScanned(docs.length);

    const keys = docs
      .map((doc) => doc?.[keyField])
      .filter((value) => value !== undefined && value !== null && String(value).trim() !== "");

    const targetDocs = await withRetry(
      () => targetCollection.find({ [keyField]: { $in: keys } }).toArray(),
      { label: `${collectionName} target lookup` },
    );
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

    const result = await withRetry(
      () => targetCollection.bulkWrite(operations, { ordered: false }),
      { label: `${collectionName} bulkWrite` },
    );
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
    throw new Error("No valid collections selected. Use positional collections (e.g. catalog_sets catalog_cards) or --collections=... .");
  }

  const query = buildSyncQuery({ sinceHours: config.sinceHours, games: config.games });
  const selectedGames = Array.isArray(config.games) ? config.games.filter(Boolean) : [];
  const scopeLabel = Number.isFinite(config.sinceHours) && config.sinceHours > 0
    ? `incremental (last ${config.sinceHours}h)`
    : "full compare";

  console.log("\n── Push Catalog Dev -> Prod ─────────────────────────────");
  console.log("  Source:", redactUri(SOURCE_URI));
  console.log("  Target:", redactUri(TARGET_URI));
  console.log("  Scope :", scopeLabel);
  console.log("  Batch :", config.batchSize);
  console.log("  Mode  :", config.dryRun ? "dry-run" : "write");
  console.log("  Games :", selectedGames.length ? selectedGames.join(", ") : "all");
  console.log("  Collections:", selectedCollections.map((entry) => entry.name).join(", "));
  console.log("──────────────────────────────────────────────────────────\n");

  let sourceConn = null;
  let targetConn = null;
  try {
    sourceConn = await withRetry(
      () => mongoose.createConnection(SOURCE_URI).asPromise(),
      { label: "connect source", attempts: 6, baseDelayMs: 1000 },
    );
    targetConn = await withRetry(
      () => mongoose.createConnection(TARGET_URI).asPromise(),
      { label: "connect target", attempts: 6, baseDelayMs: 1000 },
    );

    const sourceDb = sourceConn.db;
    const targetDb = targetConn.db;

    const docCounts = await Promise.all(
      selectedCollections.map(async (entry) => {
        const count = await withRetry(
          () => sourceDb.collection(entry.name).countDocuments(query),
          { label: `${entry.name} countDocuments` },
        );
        return { name: entry.name, count };
      }),
    );
    const countsByCollection = new Map(docCounts.map((item) => [item.name, Number(item.count || 0)]));
    const scannedByCollection = new Map(selectedCollections.map((entry) => [entry.name, 0]));
    const totalDocs = docCounts.reduce((sum, item) => sum + Number(item.count || 0), 0);
    let scannedSoFar = 0;
    const progress = createProgressReporter("  Progress", totalDocs);
    progress.render(0, `scanned | ${formatMiniProgress({ selectedCollections, countsByCollection, scannedByCollection })}`);

    const totals = {
      scanned: 0,
      unchanged: 0,
      changed: 0,
      inserted: 0,
      updated: 0,
    };

    const collectionResults = await Promise.all(selectedCollections.map(async (entry) => {
      console.log(`Syncing ${entry.name}...`);
      const stats = await syncCollection({
        srcDb: sourceDb,
        dstDb: targetDb,
        collectionName: entry.name,
        keyField: entry.keyField,
        dryRun: config.dryRun,
        batchSize: config.batchSize,
        query,
        onBatchScanned: (count) => {
          const delta = Number(count || 0);
          scannedSoFar += delta;
          scannedByCollection.set(entry.name, Number(scannedByCollection.get(entry.name) || 0) + delta);
          progress.render(scannedSoFar, `scanned | ${formatMiniProgress({ selectedCollections, countsByCollection, scannedByCollection })}`);
        },
      });
      console.log(`  ${entry.name}: scanned=${stats.scanned} unchanged=${stats.unchanged} changed=${stats.changed} inserted=${stats.inserted} updated=${stats.updated}`);
      return stats;
    }));

    progress.done(`scanned | ${formatMiniProgress({ selectedCollections, countsByCollection, scannedByCollection })}`);

    for (const stats of collectionResults) {
      totals.scanned += stats.scanned;
      totals.unchanged += stats.unchanged;
      totals.changed += stats.changed;
      totals.inserted += stats.inserted;
      totals.updated += stats.updated;
    }

    console.log("\n  Summary");
    console.log(`    scanned   ${totals.scanned}`);
    console.log(`    unchanged ${totals.unchanged}`);
    console.log(`    changed   ${totals.changed}`);
    console.log(`    inserted  ${totals.inserted}`);
    console.log(`    updated   ${totals.updated}`);
    console.log(config.dryRun ? "\n  Dry run complete.\n" : "\n  Push complete.\n");
  } finally {
    await Promise.allSettled([
      sourceConn ? sourceConn.close() : Promise.resolve(),
      targetConn ? targetConn.close() : Promise.resolve(),
    ]);
  }
}

run().catch((err) => {
  console.error("Fatal:", err.message || err);
  process.exit(1);
});
