#!/usr/bin/env node

require("dotenv").config();
const mongoose = require("mongoose");

function parseArgs(argv) {
  const args = {
    dryRun: false,
    prod: false,
    uri: "",
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = String(argv[i] || "");
    if (arg === "--dry-run" || arg === "--dryRun") {
      args.dryRun = true;
    } else if (arg === "--prod" || arg === "--production") {
      args.prod = true;
    } else if (arg.startsWith("--uri=")) {
      args.uri = String(arg.replace("--uri=", "") || "").trim();
    } else if (arg === "--uri") {
      args.uri = String(argv[i + 1] || "").trim();
      i += 1;
    }
  }

  return args;
}

function resolveCatalogUri({ prod = false, uri = "" } = {}) {
  const fromArg = String(uri || "").trim();
  if (fromArg) return fromArg;
  if (prod) return process.env.MONGODB_URI_CATALOG || "";
  return process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG || "";
}

function sanitizeUri(uri = "") {
  return String(uri || "").replace(/:\/\/.*@/, "://***@");
}

function uniqueStrings(values = []) {
  return Array.from(new Set((Array.isArray(values) ? values : []).map((v) => String(v || "").trim()).filter(Boolean)));
}

function buildPocketSetQuery() {
  return {
    game: "pokemon",
    $or: [
      { setLogo: /\/tcgp\//i },
      { setCode: /^P-A$/i },
      { setCode: /^[AB]\d{1,2}[A-Z]?$/i },
      { setName: /(?:^|\s)(?:tcg\s*pocket|pok[eé]mon\s*pocket)(?:\s|$)/i },
    ],
  };
}

async function run() {
  const args = parseArgs(process.argv);
  const uri = resolveCatalogUri(args);

  if (!uri) {
    console.error("Error: missing catalog URI. Set MONGODB_URI_DEV_CATALOG or pass --uri (or use --prod).");
    process.exit(1);
  }

  console.log("\n── Delete Pocket Pokemon Sets ───────────────────────────");
  console.log("  Target :", sanitizeUri(uri));
  console.log("  Mode   :", args.dryRun ? "dry-run" : "write");
  console.log("──────────────────────────────────────────────────────────\n");

  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;

  try {
    const setsCollection = db.collection("catalog_sets");
    const printingsCollection = db.collection("catalog_printings");
    const variantsCollection = db.collection("catalog_variants");
    const cardsCollection = db.collection("catalog_cards");

    const pocketSets = await setsCollection.find(buildPocketSetQuery(), {
      projection: { _id: 1, setKey: 1, setCode: 1, setName: 1, setLogo: 1 },
    }).toArray();

    if (!pocketSets.length) {
      console.log("No Pocket Pokemon sets found. Nothing to delete.\n");
      return;
    }

    const setKeys = uniqueStrings(pocketSets.map((s) => s?.setKey));
    const setCodes = uniqueStrings(pocketSets.map((s) => s?.setCode));

    const impactedPrintings = await printingsCollection.find({
      game: "pokemon",
      setKey: { $in: setKeys },
    }, {
      projection: { printingKey: 1, oracleKey: 1 },
    }).toArray();

    const printingKeys = uniqueStrings(impactedPrintings.map((p) => p?.printingKey));
    const oracleKeysFromPocketPrintings = uniqueStrings(impactedPrintings.map((p) => p?.oracleKey));

    let orphanOracleKeys = [];
    if (oracleKeysFromPocketPrintings.length) {
      const stillReferencedRows = await printingsCollection.aggregate([
        {
          $match: {
            game: "pokemon",
            oracleKey: { $in: oracleKeysFromPocketPrintings },
            printingKey: { $nin: printingKeys },
          },
        },
        { $group: { _id: "$oracleKey" } },
      ]).toArray();

      const stillReferenced = new Set(stillReferencedRows.map((row) => String(row?._id || "")).filter(Boolean));
      orphanOracleKeys = oracleKeysFromPocketPrintings.filter((key) => !stillReferenced.has(key));
    }

    console.log(`Pocket sets matched         : ${pocketSets.length}`);
    console.log(`Pocket set keys             : ${setKeys.length}`);
    console.log(`Pocket set codes            : ${setCodes.join(", ")}`);
    console.log(`Impacted printings          : ${printingKeys.length}`);
    console.log(`Potentially orphaned cards  : ${orphanOracleKeys.length}`);

    if (args.dryRun) {
      console.log("\nDry run complete. No records were deleted.\n");
      return;
    }

    const variantDeleteResult = printingKeys.length
      ? await variantsCollection.deleteMany({ game: "pokemon", printingKey: { $in: printingKeys } })
      : { deletedCount: 0 };

    const printingDeleteResult = setKeys.length
      ? await printingsCollection.deleteMany({ game: "pokemon", setKey: { $in: setKeys } })
      : { deletedCount: 0 };

    const cardDeleteResult = orphanOracleKeys.length
      ? await cardsCollection.deleteMany({ game: "pokemon", oracleKey: { $in: orphanOracleKeys } })
      : { deletedCount: 0 };

    const setDeleteResult = setKeys.length
      ? await setsCollection.deleteMany({ game: "pokemon", setKey: { $in: setKeys } })
      : { deletedCount: 0 };

    console.log("\nDeleted records:");
    console.log(`  catalog_variants  : ${Number(variantDeleteResult?.deletedCount || 0)}`);
    console.log(`  catalog_printings : ${Number(printingDeleteResult?.deletedCount || 0)}`);
    console.log(`  catalog_cards     : ${Number(cardDeleteResult?.deletedCount || 0)}`);
    console.log(`  catalog_sets      : ${Number(setDeleteResult?.deletedCount || 0)}`);
    console.log("\nCleanup complete.\n");
  } finally {
    await conn.close();
  }
}

run().catch((err) => {
  console.error("Fatal error:", err?.message || err);
  process.exit(1);
});
