#!/usr/bin/env node

// Usage examples:
//   node scripts/sync-catalog-dev.js --games="Pokémon,One Piece" --max-sets-per-game=3 --max-cards-per-set=0 --dry-run
//   node scripts/sync-catalog-dev.js --games="MTG,Yu-Gi-Oh!,Pokémon,Lorcana,One Piece,Riftbound" --max-sets-per-game=50 --max-cards-per-set=500
//   npm run sync:catalog:dev -- --games="Pokémon,One Piece" --max-sets-per-game=3 --max-cards-per-set=0

require("dotenv").config();
const mongoose = require("mongoose");
const {
  DEFAULT_GAMES,
  DEFAULT_MAX_SETS_PER_GAME,
  DEFAULT_MAX_CARDS_PER_SET,
  GAME_COLLECTORS,
} = require("./build-public-tcg-dataset");
const { buildCatalogKeysFromLegacyCard } = require("../lib/catalogKeys");

function parseArgs(argv) {
  const envDryRunRaw = process.env.npm_config_dry_run ?? process.env.npm_config_dryrun;
  const envDryRun = (() => {
    if (envDryRunRaw === undefined) return false;
    if (envDryRunRaw === "" || envDryRunRaw === null) return true;
    const normalized = String(envDryRunRaw).trim().toLowerCase();
    return normalized === "" || normalized === "true" || normalized === "1" || normalized === "yes";
  })();

  const envGames = String(process.env.npm_config_games || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const envMaxSets = Number(process.env.npm_config_max_sets_per_game || "");
  const envMaxCards = Number(process.env.npm_config_max_cards_per_set || "");
  const envUri = String(process.env.npm_config_uri || "").trim();

  const args = {
    dryRun: envDryRun || argv.includes("--dry-run") || argv.includes("--dryRun"),
    games: envGames.length ? envGames : DEFAULT_GAMES,
    maxSetsPerGame: Number.isFinite(envMaxSets) ? envMaxSets : DEFAULT_MAX_SETS_PER_GAME,
    maxCardsPerSet: Number.isFinite(envMaxCards) ? envMaxCards : DEFAULT_MAX_CARDS_PER_SET,
    continueOnError: !argv.includes("--fail-fast"),
    uri: envUri || process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG || "",
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--games=")) {
      args.games = arg.replace("--games=", "").split(",").map((value) => value.trim()).filter(Boolean);
    } else if (arg.startsWith("--max-sets-per-game=")) {
      const parsed = Number(arg.replace("--max-sets-per-game=", ""));
      if (Number.isFinite(parsed)) args.maxSetsPerGame = parsed;
    } else if (arg.startsWith("--max-cards-per-set=")) {
      const parsed = Number(arg.replace("--max-cards-per-set=", ""));
      if (Number.isFinite(parsed)) args.maxCardsPerSet = parsed;
    } else if (arg.startsWith("--uri=")) {
      args.uri = String(arg.replace("--uri=", "")).trim();
    } else if (arg === "--uri") {
      args.uri = String(argv[i + 1] || "").trim();
      i += 1;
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
    artVariant: rawCard.artVariant || '',
    appearanceSetCode: rawCard.appearanceSetCode || rawCard.set_id || rawCard.setCode || '',
    originSetCode: rawCard.originSetCode || '',
    isReprint: Boolean(rawCard.isReprint),
    variantGroupKey: rawCard.variantGroupKey || '',
  };
}

function scoreCatalogCardForDedupe(card = {}) {
  let score = 0;
  if (String(card.apiId || '').trim()) score += 1;
  if (String(card.imageUrl || '').trim()) score += 1;
  if (String(card.description || '').trim()) score += 1;
  if (String(card.name || '').trim()) score += 1;
  if (String(card.localId || '').trim()) score += 1;
  if (String(card.cardSetId || '').trim()) score += 1;
  if (String(card.originSetCode || '').trim()) score += 1;
  if (String(card.appearanceSetCode || '').trim()) score += 1;
  return score;
}

function dedupeCatalogInputCards(rawCards = []) {
  const byVariantKey = new Map();

  for (const rawCard of rawCards) {
    const normalized = normalizeCatalogCard(rawCard);
    const keys = buildCatalogKeysFromLegacyCard(normalized);

    const existing = byVariantKey.get(keys.variantKey);
    if (!existing) {
      byVariantKey.set(keys.variantKey, { rawCard, score: scoreCatalogCardForDedupe(normalized) });
      continue;
    }

    const candidateScore = scoreCatalogCardForDedupe(normalized);
    if (candidateScore > existing.score) {
      byVariantKey.set(keys.variantKey, { rawCard, score: candidateScore });
    }
  }

  return Array.from(byVariantKey.values()).map((entry) => entry.rawCard);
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

function buildPriceSnapshot() {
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
    price: buildPriceSnapshot(),
    priceStatus: {
      status: "pending",
    },
  });
}

function newCollectionStats() {
  return { inserted: 0, updated: 0, unchanged: 0 };
}

function newGameStats() {
  return {
    fetched: 0,
    processed: 0,
    errors: 0,
    catalog_sets: newCollectionStats(),
    catalog_cards: newCollectionStats(),
    catalog_printings: newCollectionStats(),
    catalog_variants: newCollectionStats(),
  };
}

function newStats() {
  return {
    fetched: 0,
    processed: 0,
    errors: 0,
    catalog_sets: newCollectionStats(),
    catalog_cards: newCollectionStats(),
    catalog_printings: newCollectionStats(),
    catalog_variants: newCollectionStats(),
    games: {},
  };
}

function classifyWriteResult(result) {
  if (result?.upsertedCount > 0) return "inserted";
  if (result?.modifiedCount > 0) return "updated";
  return "unchanged";
}

function ensureGameStats(stats, game) {
  if (!stats.games[game]) stats.games[game] = newGameStats();
  return stats.games[game];
}

function bumpWrite(stats, game, collectionName, result) {
  const bucket = classifyWriteResult(result);
  stats[collectionName][bucket] += 1;
  const gameStats = ensureGameStats(stats, game);
  gameStats[collectionName][bucket] += 1;
}

async function upsertCard(targetDb, rawCard, stats) {
  const card = normalizeCatalogCard(rawCard);
  const keys = buildCatalogKeysFromLegacyCard(card);
  const game = card.game || "unknown";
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
    }),
    $setOnInsert: { createdAt: new Date() },
    $addToSet: setDoc.languageAvailability?.length
      ? { languageAvailability: { $each: setDoc.languageAvailability } }
      : undefined,
  });

  const setResult = await targetDb.collection("catalog_sets").updateOne({ setKey: setDoc.setKey }, setUpdate, { upsert: true });
  bumpWrite(stats, game, "catalog_sets", setResult);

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
      }),
      $setOnInsert: {
        createdAt: new Date(),
        // Only seed these on insert when $set hasn't already claimed the same paths.
        // When isEnglish=true the fields are already in $set; including them here too
        // causes a MongoDB "conflict" error on the same path.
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
  bumpWrite(stats, game, "catalog_cards", cardResult);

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
      }),
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true }
  );
  bumpWrite(stats, game, "catalog_printings", printingResult);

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
      }),
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true }
  );
  bumpWrite(stats, game, "catalog_variants", variantResult);

  stats.processed += 1;
  ensureGameStats(stats, game).processed += 1;
}

function printCollectionSummaryRow(name, row) {
  console.log(`    ${name.padEnd(17)} inserted=${String(row.inserted).padStart(5)} updated=${String(row.updated).padStart(5)} unchanged=${String(row.unchanged).padStart(5)}`);
}

function printSummary(stats) {
  console.log("\n  Summary");
  console.log(`    fetched            ${stats.fetched}`);
  console.log(`    processed          ${stats.processed}`);
  console.log(`    errors             ${stats.errors}`);
  printCollectionSummaryRow("catalog_sets", stats.catalog_sets);
  printCollectionSummaryRow("catalog_cards", stats.catalog_cards);
  printCollectionSummaryRow("catalog_printings", stats.catalog_printings);
  printCollectionSummaryRow("catalog_variants", stats.catalog_variants);

  const games = Object.keys(stats.games).sort();
  if (games.length) {
    console.log("\n  By game");
    for (const game of games) {
      const gameStats = stats.games[game];
      console.log(`    ${game}  fetched=${gameStats.fetched} processed=${gameStats.processed} errors=${gameStats.errors}`);
      printCollectionSummaryRow("catalog_sets", gameStats.catalog_sets);
      printCollectionSummaryRow("catalog_cards", gameStats.catalog_cards);
      printCollectionSummaryRow("catalog_printings", gameStats.catalog_printings);
      printCollectionSummaryRow("catalog_variants", gameStats.catalog_variants);
    }
  }
}

async function run() {
  const config = parseArgs(process.argv);
  if (!config.uri && !config.dryRun) {
    console.error("\nError: missing target URI. Set MONGODB_URI_DEV_CATALOG or pass --uri.\n");
    process.exit(1);
  }

  console.log("\n── Sync Catalog (dev) ────────────────────────────────────");
  console.log("  Target :", config.uri ? config.uri.replace(/:\/\/.*@/, "://***@") : "(dry-run)");
  console.log("  Games  :", config.games.join(", "));
  const setLimitLabel = Number.isFinite(config.maxSetsPerGame) && config.maxSetsPerGame > 0 ? config.maxSetsPerGame : "unlimited";
  const cardLimitLabel = Number.isFinite(config.maxCardsPerSet) && config.maxCardsPerSet > 0 ? config.maxCardsPerSet : "unlimited";
  console.log("  Limits :", `sets/game=${setLimitLabel}, cards/set=${cardLimitLabel}`);
  console.log("  Mode   :", config.dryRun ? "dry-run" : "write");
  console.log("  Errors :", config.continueOnError ? "continue" : "fail-fast");
  console.log("──────────────────────────────────────────────────────────\n");

  const stats = newStats();
  const targetConn = config.dryRun ? null : await mongoose.createConnection(config.uri).asPromise();
  const targetDb = targetConn?.db;

  try {
    for (const game of config.games) {
      const collector = GAME_COLLECTORS[game];
      if (!collector) {
        console.warn(`Skipping unsupported game: ${game}`);
        continue;
      }

      const gameStats = ensureGameStats(stats, game);
      console.log(`Collecting ${game}...`);
      const { cards } = await collector(getSetCap(config), getGameCardCap(config));
      const cardsToProcess = dedupeCatalogInputCards(cards);
      gameStats.fetched += cards.length;
      stats.fetched += cards.length;
      console.log(`  -> fetched ${cards.length} records for ${game}, processing ${cardsToProcess.length}`);
      if (cardsToProcess.length !== cards.length) {
        console.warn(`  -> skipped ${cards.length - cardsToProcess.length} duplicate input rows for ${game}`);
      }

      if (config.dryRun) continue;

      for (const rawCard of cardsToProcess) {
        try {
          await upsertCard(targetDb, rawCard, stats);
        } catch (err) {
          stats.errors += 1;
          gameStats.errors += 1;
          const msg = err?.message || String(err);
          console.warn(`  ! upsert failed game=${game} apiId=${rawCard?.apiId || rawCard?.cardId || "unknown"} error=${msg}`);
          if (!config.continueOnError) throw err;
        }
      }
    }
  } finally {
    if (targetConn) await targetConn.close();
  }

  printSummary(stats);

  if (stats.errors > 0) {
    console.log("\n  Completed with errors.\n");
    process.exit(1);
  }

  console.log("\n  Sync complete.\n");
}

run().catch((err) => {
  console.error("Fatal error:", err.message || err);
  process.exit(1);
});
