#!/usr/bin/env node

// Usage examples:
//   node scripts/fetch-catalog-dev.js --games="Pokémon" --max-sets-per-game=3 --max-cards-per-set=0 --dry-run
//   node scripts/fetch-catalog-dev.js --games="One Piece" --max-sets-per-game=5 --max-cards-per-set=120
//   node scripts/fetch-catalog-dev.js --games="MTG,Yu-Gi-Oh!,Pokémon,Lorcana,One Piece,Riftbound" --max-sets-per-game=50 --max-cards-per-set=500

require("dotenv").config();
const mongoose = require("mongoose");
const {
  DEFAULT_GAMES,
  DEFAULT_MAX_SETS_PER_GAME,
  DEFAULT_MAX_CARDS_PER_SET,
  GAME_COLLECTORS,
  firstNonEmpty,
} = require("./build-public-tcg-dataset");
const { buildCatalogKeysFromLegacyCard } = require("../lib/catalogKeys");

function formatProgressBar(current, total, width = 28) {
  const safeTotal = Math.max(1, Number(total) || 1);
  const clampedCurrent = Math.min(Math.max(0, Number(current) || 0), safeTotal);
  const ratio = clampedCurrent / safeTotal;
  const filled = Math.round(ratio * width);
  return `[${"=".repeat(filled)}${".".repeat(Math.max(0, width - filled))}] ${String(clampedCurrent).padStart(String(safeTotal).length)} / ${safeTotal} ${String(Math.round(ratio * 100)).padStart(3)}%`;
}

function createProgressReporter(label, total) {
  const canRedraw = Boolean(process.stdout && process.stdout.isTTY);
  let lastRenderedLength = 0;

  function render(current, suffix = "") {
    const line = `${label} ${formatProgressBar(current, total)}${suffix ? ` ${suffix}` : ""}`;
    if (!canRedraw) {
      if (current === total) console.log(line);
      return;
    }
    const padded = line.padEnd(lastRenderedLength, " ");
    process.stdout.write(`\r${padded}`);
    lastRenderedLength = Math.max(lastRenderedLength, line.length);
  }

  function done(suffix = "") {
    render(total, suffix);
    if (canRedraw) process.stdout.write("\n");
  }

  return { render, done };
}

function getConcurrency(value, fallback = 8) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.max(1, Math.floor(parsed));
}

function getBulkBatchSize(value, fallback = 250) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.max(25, Math.floor(parsed));
}

function chunkArray(items, size) {
  const list = Array.isArray(items) ? items : [];
  const chunkSize = Math.max(1, Number(size) || 1);
  const output = [];
  for (let i = 0; i < list.length; i += chunkSize) {
    output.push(list.slice(i, i + chunkSize));
  }
  return output;
}

async function processWithConcurrency(items, concurrency, worker) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return;

  const workerCount = Math.max(1, Math.min(list.length, getConcurrency(concurrency, 1)));
  let nextIndex = 0;

  async function runWorker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= list.length) return;
      await worker(list[index], index);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
}

const TARGET_URI = process.env.MONGODB_URI_DEV_CATALOG;

function parseArgs(argv) {
  const args = {
    dryRun: argv.includes("--dry-run"),
    games: DEFAULT_GAMES,
    maxSetsPerGame: DEFAULT_MAX_SETS_PER_GAME,
    maxCardsPerSet: DEFAULT_MAX_CARDS_PER_SET,
    concurrency: getConcurrency(process.env.npm_config_concurrency, 8),
    bulkBatchSize: getBulkBatchSize(process.env.npm_config_bulk_batch_size, 250),
  };

  for (const arg of argv.slice(2)) {
    if (arg.startsWith("--games=")) {
      args.games = arg.replace("--games=", "").split(",").map((value) => value.trim()).filter(Boolean);
    } else if (arg.startsWith("--max-sets-per-game=")) {
      const parsed = Number(arg.replace("--max-sets-per-game=", ""));
      if (Number.isFinite(parsed)) args.maxSetsPerGame = parsed;
    } else if (arg.startsWith("--max-cards-per-set=")) {
      const parsed = Number(arg.replace("--max-cards-per-set=", ""));
      if (Number.isFinite(parsed)) args.maxCardsPerSet = parsed;
    } else if (arg.startsWith("--concurrency=")) {
      args.concurrency = getConcurrency(arg.replace("--concurrency=", ""), args.concurrency);
    } else if (arg.startsWith("--bulk-batch-size=")) {
      args.bulkBatchSize = getBulkBatchSize(arg.replace("--bulk-batch-size=", ""), args.bulkBatchSize);
    }
  }

  return args;
}

function getGameCardCap(config) {
  if (!Number.isFinite(config.maxCardsPerSet) || config.maxCardsPerSet <= 0) return Number.MAX_SAFE_INTEGER;
  return Math.max(1, Math.floor(config.maxCardsPerSet));
}

function getSetCap(config) {
  if (!Number.isFinite(config.maxSetsPerGame) || config.maxSetsPerGame <= 0) return Number.MAX_SAFE_INTEGER;
  return Math.max(1, Math.floor(config.maxSetsPerGame));
}

function compactObject(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null && entry !== ""));
}

function compactUpdate(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}

function newCollectionStats() {
  return { inserted: 0, updated: 0, unchanged: 0 };
}

function classifyWriteResult(result) {
  if (result?.upsertedCount > 0) return "inserted";
  if (result?.modifiedCount > 0) return "updated";
  return "unchanged";
}

function bumpWrite(stats, collectionName, result) {
  const bucket = classifyWriteResult(result);
  stats[collectionName][bucket] += 1;
}

function bumpBulkWrite(stats, collectionName, totalOps, result, errorCount = 0) {
  const upserted = Number(result?.upsertedCount || 0);
  const modified = Number(result?.modifiedCount || 0);
  const succeeded = Math.max(0, Number(totalOps || 0) - Number(errorCount || 0));
  const unchanged = Math.max(0, succeeded - upserted - modified);

  stats[collectionName].inserted += upserted;
  stats[collectionName].updated += modified;
  stats[collectionName].unchanged += unchanged;
}

function printCollectionSummaryRow(name, row) {
  console.log(`    ${name.padEnd(17)} inserted=${String(row.inserted).padStart(5)} updated=${String(row.updated).padStart(5)} unchanged=${String(row.unchanged).padStart(5)}`);
}

function normalizeCatalogCard(rawCard) {
  return {
    name: rawCard.name,
    set: rawCard.setName,
    setCode: rawCard.setCode,
    game: rawCard.game,
    language: rawCard.language,
    foil: false,
    imageUrl: rawCard.imageUrl,
    apiId: rawCard.apiId || rawCard.cardId,
    typeLine: rawCard.typeLine,
    rarity: rawCard.rarity,
    description: rawCard.description,
    number: rawCard.number,
    localId: rawCard.localId || rawCard.card_set_id || "",
    cardSetId: rawCard.cardSetId || rawCard.card_set_id || "",
    releaseDate: rawCard.releaseDate,
    artVariant: rawCard.artVariant || "",
    appearanceSetCode: rawCard.appearanceSetCode || rawCard.set_id || rawCard.setCode || "",
    originSetCode: rawCard.originSetCode || "",
    isReprint: Boolean(rawCard.isReprint),
    variantGroupKey: rawCard.variantGroupKey || "",
  };
}

function buildSetDoc(card, keys) {
  return compactObject({
    game: keys.game,
    setKey: `${keys.game}:${String(card.setCode || card.set || "unknown").toLowerCase()}`,
    setCode: String(card.setCode || "").trim(),
    setName: String(card.set || "").trim(),
    releaseDate: card.releaseDate ? new Date(card.releaseDate) : undefined,
    languageAvailability: keys.language ? [keys.language] : [],
    providerSetIds: compactObject({
      optcgSetId: keys.game === "onepiece" ? String(card.setCode || "").trim() : undefined,
    }),
  });
}

function buildCardDoc(card, keys) {
  return compactObject({
    game: keys.game,
    oracleKey: keys.oracleKey,
    canonicalCode: String(card.apiId || "").trim(),
    canonicalName: String(card.name || "").trim(),
    normalizedName: String(card.name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
    rarityHint: String(card.rarity || "").trim(),
    cardType: String(card.typeLine || "").trim(),
    names: keys.language ? { [keys.language]: String(card.name || "").trim() } : {},
    effects: keys.language ? { [keys.language]: String(card.description || "").trim() } : {},
    imageUrls: keys.language && card.imageUrl ? { [keys.language]: String(card.imageUrl).trim() } : {},
    providerIds: compactObject({
      externalId: String(card.apiId || "").trim() || undefined,
      optcgId: keys.game === "onepiece" ? String(card.apiId || "").trim() : undefined,
    }),
    aliases: Array.from(new Set([String(card.name || "").replace(/\s+/g, ".")].filter(Boolean))),
    searchTokens: Array.from(new Set([
      String(card.apiId || "").toLowerCase(),
      String(card.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
      String(card.setCode || "").toLowerCase(),
    ].filter(Boolean))),
  });
}

function buildPrintingDoc(card, keys, setDoc) {
  return compactObject({
    game: keys.game,
    printingKey: keys.printingKey,
    oracleKey: keys.oracleKey,
    setKey: setDoc.setKey,
    number: keys.number,
    releaseDate: card.releaseDate ? new Date(card.releaseDate) : undefined,
    images: card.imageUrl ? { normal: String(card.imageUrl).trim() } : {},
    providerPrintIds: compactObject({
      externalId: String(card.apiId || "").trim() || undefined,
      optcgCardId: keys.game === "onepiece" ? String(card.apiId || "").trim() : undefined,
    }),
    metadata: compactObject({
      localId: String(card.localId || keys.number || "").trim(),
      cardSetId: String(card.cardSetId || card.localId || "").trim(),
      appearanceSetCode: String(card.appearanceSetCode || card.setCode || "").trim(),
      originSetCode: String(card.originSetCode || "").trim(),
      isReprint: card.isReprint ? true : undefined,
      variantGroupKey: String(card.variantGroupKey || "").trim(),
      typeLine: String(card.typeLine || "").trim(),
    }),
  });
}

function buildPriceSnapshot(card) {
  return {
    sources: {},
    updatedAt: null,
  };
}

function buildVariantDoc(card, keys) {
  return compactObject({
    game: keys.game,
    variantKey: keys.variantKey,
    printingKey: keys.printingKey,
    language: keys.language,
    finish: card.foil ? "foil" : "normal",
    rarity: String(card.rarity || "").trim() || "unknown",
    edition: "standard",
    artVersion: card.artVariant ? card.artVariant.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") : "v1",
    artVariantLabel: String(card.artVariant || "").trim(),
    variantLabel: [String(keys.language || "en").toUpperCase(), card.foil ? "Foil" : "Normal", card.artVariant || ""].filter(Boolean).join(" "),
    displayOrder: 10,
    links: {},
    imageOverride: card.imageUrl ? { normal: String(card.imageUrl).trim() } : {},
    price: buildPriceSnapshot(card),
    priceStatus: {
      status: "pending",
    },
  });
}

function buildUpsertOperations(rawCard, writeCache = null) {
  const card = normalizeCatalogCard(rawCard);
  const keys = buildCatalogKeysFromLegacyCard(card);
  const setDoc = buildSetDoc(card, keys);
  const cardDoc = buildCardDoc(card, keys);
  const printingDoc = buildPrintingDoc(card, keys, setDoc);
  const variantDoc = buildVariantDoc(card, keys);

  const operations = {
    setOp: null,
    cardOp: null,
    printingOp: null,
    variantOp: null,
  };

  const setCache = writeCache?.setKeys;
  const shouldWriteSet = !(setCache instanceof Set) || !setCache.has(setDoc.setKey);
  if (shouldWriteSet) {
    const setUpdate = compactUpdate({
      $set: compactObject({
        game: setDoc.game,
        setCode: setDoc.setCode,
        setName: setDoc.setName,
        releaseDate: setDoc.releaseDate,
        providerSetIds: setDoc.providerSetIds,
        updatedAt: new Date(),
      }),
      $setOnInsert: { createdAt: new Date() },
      $addToSet: setDoc.languageAvailability?.length
        ? { languageAvailability: { $each: setDoc.languageAvailability } }
        : undefined,
    });
    operations.setOp = {
      updateOne: {
        filter: { setKey: setDoc.setKey },
        update: setUpdate,
        upsert: true,
      },
    };
    if (setCache instanceof Set) setCache.add(setDoc.setKey);
  }

  const isEnglish = keys.language === "en";

  operations.cardOp = {
    updateOne: {
      filter: { oracleKey: cardDoc.oracleKey },
      update: {
        $set: compactObject({
          game: cardDoc.game,
          ...(isEnglish ? {
            canonicalCode: cardDoc.canonicalCode,
            canonicalName: cardDoc.canonicalName,
            normalizedName: cardDoc.normalizedName,
            rarityHint: cardDoc.rarityHint,
            cardType: cardDoc.cardType,
            providerIds: cardDoc.providerIds,
            aliases: cardDoc.aliases,
            searchTokens: cardDoc.searchTokens,
          } : {}),
          [`names.${keys.language}`]: card.name,
          [`effects.${keys.language}`]: card.description || "",
          ...(card.imageUrl ? { [`imageUrls.${keys.language}`]: card.imageUrl } : {}),
          updatedAt: new Date(),
        }),
        $setOnInsert: {
          createdAt: new Date(),
          ...(!isEnglish ? {
            canonicalCode: cardDoc.canonicalCode,
            canonicalName: cardDoc.canonicalName,
            normalizedName: cardDoc.normalizedName,
            rarityHint: cardDoc.rarityHint,
            cardType: cardDoc.cardType,
            providerIds: cardDoc.providerIds,
            aliases: cardDoc.aliases,
            searchTokens: cardDoc.searchTokens,
          } : {}),
        },
      },
      upsert: true,
    },
  };

  operations.printingOp = {
    updateOne: {
      filter: { printingKey: printingDoc.printingKey },
      update: {
        $set: compactObject({
          game: printingDoc.game,
          oracleKey: printingDoc.oracleKey,
          setKey: printingDoc.setKey,
          number: printingDoc.number,
          releaseDate: printingDoc.releaseDate,
          images: printingDoc.images,
          providerPrintIds: printingDoc.providerPrintIds,
          metadata: printingDoc.metadata,
          updatedAt: new Date(),
        }),
        $setOnInsert: { createdAt: new Date() },
      },
      upsert: true,
    },
  };

  operations.variantOp = {
    updateOne: {
      filter: { variantKey: variantDoc.variantKey },
      update: {
        $set: compactObject({
          game: variantDoc.game,
          printingKey: variantDoc.printingKey,
          language: variantDoc.language,
          finish: variantDoc.finish,
          rarity: variantDoc.rarity,
          edition: variantDoc.edition,
          artVersion: variantDoc.artVersion,
          artVariantLabel: variantDoc.artVariantLabel,
          variantLabel: variantDoc.variantLabel,
          displayOrder: variantDoc.displayOrder,
          links: variantDoc.links,
          imageOverride: variantDoc.imageOverride,
          price: variantDoc.price,
          priceStatus: variantDoc.priceStatus,
          updatedAt: new Date(),
        }),
        $setOnInsert: { createdAt: new Date() },
      },
      upsert: true,
    },
  };

  return operations;
}

async function executeBulkCollection(targetDb, collectionName, operations, config, counters) {
  const chunks = chunkArray(operations, config.bulkBatchSize);
  await processWithConcurrency(chunks, config.concurrency, async (chunk) => {
    const result = await targetDb.collection(collectionName).bulkWrite(chunk, { ordered: false });
    bumpBulkWrite(counters, collectionName, chunk.length, result, 0);
  });
}

async function run() {
  if (!TARGET_URI) {
    console.error("\nError: MONGODB_URI_DEV_CATALOG is not set in your .env file.\n");
    process.exit(1);
  }

  const config = parseArgs(process.argv);
  console.log("\n── Fetch Catalog (dev) ───────────────────────────────────");
  console.log("  Target :", TARGET_URI.replace(/:\/\/.*@/, "://***@"));
  console.log("  Games  :", config.games.join(", "));
  const setLimitLabel = Number.isFinite(config.maxSetsPerGame) && config.maxSetsPerGame > 0 ? config.maxSetsPerGame : "unlimited";
  const cardLimitLabel = Number.isFinite(config.maxCardsPerSet) && config.maxCardsPerSet > 0 ? config.maxCardsPerSet : "unlimited";
  console.log("  Limits :", `sets/game=${setLimitLabel}, cards/set=${cardLimitLabel}`);
  console.log("  Bulk writes:", `batch-size=${config.bulkBatchSize}, concurrency=${config.concurrency}`);
  console.log("  Mode   :", config.dryRun ? "dry-run" : "write");
  console.log("──────────────────────────────────────────────────────────\n");

  const counters = {
    fetched: 0,
    catalog_sets: newCollectionStats(),
    catalog_cards: newCollectionStats(),
    catalog_printings: newCollectionStats(),
    catalog_variants: newCollectionStats(),
  };
  const writeCache = { setKeys: new Set() };
  const targetConn = config.dryRun ? null : await mongoose.createConnection(TARGET_URI).asPromise();
  const targetDb = targetConn?.db;

  for (const game of config.games) {
    const collector = GAME_COLLECTORS[game];
    if (!collector) {
      console.warn(`Skipping unsupported game: ${game}`);
      continue;
    }

    console.log(`Collecting ${game}...`);
    const { cards } = await collector(getSetCap(config), getGameCardCap(config));
    console.log(`  -> fetched ${cards.length} records for ${game}, processing ${cards.length}`);

    if (config.dryRun) {
      counters.fetched += cards.length;
      continue;
    }

    const progress = createProgressReporter(`  -> upserting ${game}:`, cards.length);
    let processedForGame = 0;
    progress.render(0);

    const setOps = [];
    const cardOps = [];
    const printingOps = [];
    const variantOps = [];

    for (const card of cards) {
      const ops = buildUpsertOperations(card, writeCache);
      if (ops.setOp) setOps.push(ops.setOp);
      if (ops.cardOp) cardOps.push(ops.cardOp);
      if (ops.printingOp) printingOps.push(ops.printingOp);
      if (ops.variantOp) variantOps.push(ops.variantOp);
      processedForGame += 1;
      progress.render(processedForGame);
    }

    await executeBulkCollection(targetDb, "catalog_sets", setOps, config, counters);
    await executeBulkCollection(targetDb, "catalog_cards", cardOps, config, counters);
    await executeBulkCollection(targetDb, "catalog_printings", printingOps, config, counters);
    await executeBulkCollection(targetDb, "catalog_variants", variantOps, config, counters);

    counters.fetched += cards.length;

    progress.done();
  }

  if (targetConn) await targetConn.close();

  console.log("\n  Summary");
  console.log(`    fetched   : ${counters.fetched}`);
  printCollectionSummaryRow("catalog_sets", counters.catalog_sets);
  printCollectionSummaryRow("catalog_cards", counters.catalog_cards);
  printCollectionSummaryRow("catalog_printings", counters.catalog_printings);
  printCollectionSummaryRow("catalog_variants", counters.catalog_variants);
  console.log("\n  ✔ Fetch complete.\n");
}

run().catch((err) => {
  console.error("Fatal error:", err.message || err);
  process.exit(1);
});