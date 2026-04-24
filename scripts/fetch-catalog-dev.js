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

const TARGET_URI = process.env.MONGODB_URI_DEV_CATALOG;

function parseArgs(argv) {
  const args = {
    dryRun: argv.includes("--dry-run"),
    games: DEFAULT_GAMES,
    maxSetsPerGame: DEFAULT_MAX_SETS_PER_GAME,
    maxCardsPerSet: DEFAULT_MAX_CARDS_PER_SET,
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

async function upsertCard(targetDb, rawCard, counters) {
  const card = normalizeCatalogCard(rawCard);
  const keys = buildCatalogKeysFromLegacyCard(card);
  const setDoc = buildSetDoc(card, keys);
  const cardDoc = buildCardDoc(card, keys);
  const printingDoc = buildPrintingDoc(card, keys, setDoc);
  const variantDoc = buildVariantDoc(card, keys);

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
  const setResult = await targetDb.collection("catalog_sets").updateOne({ setKey: setDoc.setKey }, setUpdate, { upsert: true });
  bumpWrite(counters, "catalog_sets", setResult);

  const isEnglish = keys.language === "en";

  const cardResult = await targetDb.collection("catalog_cards").updateOne(
    { oracleKey: cardDoc.oracleKey },
    {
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
    { upsert: true }
  );
  bumpWrite(counters, "catalog_cards", cardResult);

  const printingResult = await targetDb.collection("catalog_printings").updateOne(
    { printingKey: printingDoc.printingKey },
    {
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
    { upsert: true }
  );
  bumpWrite(counters, "catalog_printings", printingResult);

  const variantResult = await targetDb.collection("catalog_variants").updateOne(
    { variantKey: variantDoc.variantKey },
    {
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
    { upsert: true }
  );
  bumpWrite(counters, "catalog_variants", variantResult);

  counters.fetched += 1;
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
  console.log("  Mode   :", config.dryRun ? "dry-run" : "write");
  console.log("──────────────────────────────────────────────────────────\n");

  const counters = {
    fetched: 0,
    catalog_sets: newCollectionStats(),
    catalog_cards: newCollectionStats(),
    catalog_printings: newCollectionStats(),
    catalog_variants: newCollectionStats(),
  };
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

    for (const card of cards) {
      await upsertCard(targetDb, card, counters);
    }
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