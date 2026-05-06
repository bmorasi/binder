#!/usr/bin/env node

require("dotenv").config();
const mongoose = require("mongoose");

const DEFAULT_GAMES = ["mtg", "pokemon", "lorcana", "onepiece", "riftbound"];

function parseArgs(argv) {
  const isProd = argv.includes("--prod");
  const out = {
    isProd,
    uri: isProd
      ? (process.env.MONGODB_URI_CATALOG || "")
      : (process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG || ""),
    limit: 10,
    requireGames: DEFAULT_GAMES,
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--limit=")) {
      out.limit = Math.max(1, Number(arg.split("=")[1]) || out.limit);
      continue;
    }
    if (arg === "--limit") {
      out.limit = Math.max(1, Number(argv[i + 1]) || out.limit);
      i += 1;
      continue;
    }
    if (arg.startsWith("--require-games=")) {
      const games = arg
        .split("=")[1]
        .split(",")
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean);
      if (games.length) out.requireGames = games;
      continue;
    }
    if (arg === "--require-games") {
      const games = String(argv[i + 1] || "")
        .split(",")
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean);
      if (games.length) out.requireGames = games;
      i += 1;
    } else if (arg === "--prod" || arg === "--dev") {
      // handled above via isProd
    }
  }

  return out;
}

const ARGS = parseArgs(process.argv);
const LIMIT = ARGS.limit;
const TARGET_URI = ARGS.uri;

async function getCountsByGame(collection) {
  return collection.aggregate([
    { $group: { _id: "$game", count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ]).toArray();
}

async function getDuplicateKeyCount(collection, keyField) {
  const rows = await collection.aggregate([
    { $match: { [keyField]: { $exists: true, $ne: "" } } },
    { $group: { _id: `$${keyField}`, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $count: "duplicates" },
  ]).toArray();
  return rows[0]?.duplicates || 0;
}

function redactMongoUri(uri) {
  return String(uri || "").replace(/:\/\/.*@/, "://***@");
}

async function run() {
  if (!TARGET_URI) {
    console.error("\nError: no MongoDB URI. Set MONGODB_URI_DEV_CATALOG (dev) or MONGODB_URI_CATALOG (prod), or pass --prod.\n");
    process.exit(1);
  }

  console.log("\n-- Verify Catalog -------------------------------------------");
  console.log("  Target :", redactMongoUri(TARGET_URI));
  console.log("  Mode   :", ARGS.isProd ? "production" : "dev");
  console.log("  Limit  :", LIMIT);
  console.log("  Games  :", ARGS.requireGames.join(", "));
  console.log("──────────────────────────────────────────────────────────\n");

  const conn = await mongoose.createConnection(TARGET_URI).asPromise();

  try {
    const db = conn.db;
    const collections = ["catalog_sets", "catalog_cards", "catalog_printings", "catalog_variants"];
    const counts = {};
    const countsByGame = {};
    const failures = [];

    for (const name of collections) {
      counts[name] = await db.collection(name).countDocuments();
      countsByGame[name] = await getCountsByGame(db.collection(name));
    }

    const duplicateCounts = {
      catalog_sets: await getDuplicateKeyCount(db.collection("catalog_sets"), "setKey"),
      catalog_cards: await getDuplicateKeyCount(db.collection("catalog_cards"), "oracleKey"),
      catalog_printings: await getDuplicateKeyCount(db.collection("catalog_printings"), "printingKey"),
      catalog_variants: await getDuplicateKeyCount(db.collection("catalog_variants"), "variantKey"),
    };

    const [orphanPrintings, orphanVariants] = await Promise.all([
      db.collection("catalog_printings").aggregate([
        {
          $lookup: {
            from: "catalog_cards",
            localField: "oracleKey",
            foreignField: "oracleKey",
            as: "cardDocs",
          },
        },
        {
          $lookup: {
            from: "catalog_sets",
            localField: "setKey",
            foreignField: "setKey",
            as: "setDocs",
          },
        },
        {
          $match: {
            $or: [
              { cardDocs: { $size: 0 } },
              { setDocs: { $size: 0 } },
            ],
          },
        },
        { $count: "count" },
      ]).toArray(),
      db.collection("catalog_variants").aggregate([
        {
          $lookup: {
            from: "catalog_printings",
            localField: "printingKey",
            foreignField: "printingKey",
            as: "printingDocs",
          },
        },
        { $match: { printingDocs: { $size: 0 } } },
        { $count: "count" },
      ]).toArray(),
    ]);

    const orphanPrintingCount = orphanPrintings[0]?.count || 0;
    const orphanVariantCount = orphanVariants[0]?.count || 0;

    const topPrintingVariantCounts = await db.collection("catalog_variants").aggregate([
      { $group: { _id: "$printingKey", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: LIMIT },
    ]).toArray();

    const topOracleGroups = await db.collection("catalog_printings").aggregate([
      {
        $lookup: {
          from: "catalog_variants",
          localField: "printingKey",
          foreignField: "printingKey",
          as: "variants",
        },
      },
      {
        $project: {
          oracleKey: 1,
          variantCount: { $size: "$variants" },
        },
      },
      {
        $group: {
          _id: "$oracleKey",
          printingCount: { $sum: 1 },
          variantCount: { $sum: "$variantCount" },
        },
      },
      { $sort: { variantCount: -1, printingCount: -1 } },
      { $limit: LIMIT },
    ]).toArray();

    console.log("Counts:");
    for (const [name, value] of Object.entries(counts)) {
      console.log(`  ${name.padEnd(17)} ${value}`);
    }

    console.log("\nCounts by game:");
    for (const name of collections) {
      const rows = countsByGame[name];
      const text = rows.length
        ? rows.map((row) => `${row._id || "(empty)"}:${row.count}`).join(", ")
        : "(none)";
      console.log(`  ${name.padEnd(17)} ${text}`);
    }

    console.log("\nDuplicate key groups:");
    for (const [name, value] of Object.entries(duplicateCounts)) {
      console.log(`  ${name.padEnd(17)} ${value}`);
      if (value > 0) failures.push(`${name} has ${value} duplicate key groups`);
    }

    console.log("\nReferential integrity:");
    console.log(`  orphan printings   ${orphanPrintingCount}`);
    console.log(`  orphan variants    ${orphanVariantCount}`);
    if (orphanPrintingCount > 0) failures.push(`catalog_printings has ${orphanPrintingCount} orphans (missing card or set)`);
    if (orphanVariantCount > 0) failures.push(`catalog_variants has ${orphanVariantCount} orphans (missing printing)`);

    const cardsByGameMap = new Map(countsByGame.catalog_cards.map((row) => [String(row._id || "").toLowerCase(), row.count]));
    const printingsByGameMap = new Map(countsByGame.catalog_printings.map((row) => [String(row._id || "").toLowerCase(), row.count]));
    const variantsByGameMap = new Map(countsByGame.catalog_variants.map((row) => [String(row._id || "").toLowerCase(), row.count]));
    for (const game of ARGS.requireGames) {
      const cardCount = cardsByGameMap.get(game) || 0;
      const printingCount = printingsByGameMap.get(game) || 0;
      const variantCount = variantsByGameMap.get(game) || 0;
      if (cardCount === 0 || printingCount === 0 || variantCount === 0) {
        failures.push(`missing coverage for game=${game} (cards=${cardCount}, printings=${printingCount}, variants=${variantCount})`);
      }
    }

    console.log("\nTop printings by variant count:");
    for (const row of topPrintingVariantCounts) {
      console.log(`  ${row._id} -> ${row.count}`);
    }

    console.log("\nTop oracle groups (modal grouping signal):");
    for (const row of topOracleGroups) {
      console.log(`  ${row._id} -> printings=${row.printingCount}, variants=${row.variantCount}`);
    }

    if (failures.length) {
      console.error("\n  ✖ Verification failed:");
      for (const failure of failures) {
        console.error(`    - ${failure}`);
      }
      console.error();
      process.exitCode = 1;
      return;
    }

    console.log("\n  ✔ Verification complete.\n");
  } finally {
    await conn.close();
  }
}

run().catch((err) => {
  console.error("Fatal error:", err.message || err);
  process.exit(1);
});