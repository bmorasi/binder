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

const PRICE_LOOKUP_CACHE = new Map();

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
      // Non-interactive terminals do not support carriage-return redraw.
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
  const envConcurrency = Number(process.env.npm_config_concurrency || "");
  const envBulkBatchSize = Number(process.env.npm_config_bulk_batch_size || "");
  const envUri = String(process.env.npm_config_uri || "").trim();

  const args = {
    dryRun: envDryRun || argv.includes("--dry-run") || argv.includes("--dryRun"),
    games: envGames.length ? envGames : DEFAULT_GAMES,
    maxSetsPerGame: Number.isFinite(envMaxSets) ? envMaxSets : DEFAULT_MAX_SETS_PER_GAME,
    maxCardsPerSet: Number.isFinite(envMaxCards) ? envMaxCards : DEFAULT_MAX_CARDS_PER_SET,
    concurrency: getConcurrency(envConcurrency, 8),
    bulkBatchSize: getBulkBatchSize(envBulkBatchSize, 250),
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
    } else if (arg.startsWith("--concurrency=")) {
      args.concurrency = getConcurrency(arg.replace("--concurrency=", ""), args.concurrency);
    } else if (arg.startsWith("--bulk-batch-size=")) {
      args.bulkBatchSize = getBulkBatchSize(arg.replace("--bulk-batch-size=", ""), args.bulkBatchSize);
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

function getPriceCacheKey(card = {}) {
  return [
    String(card.game || "").trim(),
    String(card.apiId || "").trim(),
    String(card.name || "").trim().toLowerCase(),
    String(card.setCode || "").trim().toLowerCase(),
    String(card.number || "").trim(),
    String(card.cardImageId || "").trim(),   // <-- NEW
  ].join("|");
}

function setPriceCacheValue(cacheKey, value) {
  PRICE_LOOKUP_CACHE.set(cacheKey, value);
  if (PRICE_LOOKUP_CACHE.size > 5000) {
    const firstKey = PRICE_LOOKUP_CACHE.keys().next().value;
    if (firstKey) PRICE_LOOKUP_CACHE.delete(firstKey);
  }
}

function compactPriceObject(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null));
}

function parsePositiveNumber(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function getBestValue(items = []) {
  for (const item of items) {
    const parsed = parsePositiveNumber(item);
    if (parsed) return parsed;
  }
  return null;
}

function buildPriceResult(source, currency, market, extra = {}) {
  if (!parsePositiveNumber(market)) return null;
  return {
    source,
    currency,
    market: Number(market),
    details: compactPriceObject(extra),
  };
}

async function fetchMtgPrice(card) {
  const apiId = String(card.apiId || "").trim();
  if (!apiId) return null;

  const response = await fetch(`https://api.scryfall.com/cards/${encodeURIComponent(apiId)}`);
  if (!response.ok) return null;

  const payload = await response.json();
  const prices = payload?.prices || {};
  const usd = parsePositiveNumber(prices.usd);
  const usdFoil = parsePositiveNumber(prices.usd_foil);
  const eur = parsePositiveNumber(prices.eur);
  const tix = parsePositiveNumber(prices.tix);

  return buildPriceResult(
    "scryfall",
    usd || usdFoil ? "USD" : eur ? "EUR" : "USD",
    usd || usdFoil || eur,
    {
      usd,
      usdFoil,
      eur,
      tix,
    }
  );
}

async function fetchPokemonPrice(card) {
  const apiId = String(card.apiId || "").trim();
  if (!apiId) return null;

  const response = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(apiId)}`);
  if (!response.ok) return null;

  const payload = await response.json();
  const pricing = payload?.pricing || {};
  const cardmarket = pricing.cardmarket || {};
  const tcgplayer = pricing.tcgplayer || {};

  const cardmarketAvg7 = parsePositiveNumber(cardmarket.avg7);
  const cardmarketAvg1 = parsePositiveNumber(cardmarket.avg1);
  const cardmarketAvg30 = parsePositiveNumber(cardmarket.avg30);
  const cardmarketTrend = parsePositiveNumber(cardmarket.trend);

  const tcgMarket = getBestValue([
    tcgplayer.normal?.marketPrice,
    tcgplayer.holofoil?.marketPrice,
    tcgplayer["reverse-holofoil"]?.marketPrice,
  ]);

  if (cardmarketAvg7 || cardmarketAvg1 || cardmarketAvg30 || cardmarketTrend) {
    return buildPriceResult(
      "tcgdex",
      "EUR",
      cardmarketAvg7 || cardmarketAvg1 || cardmarketTrend || cardmarketAvg30,
      {
        cardmarketAvg7,
        cardmarketAvg1,
        cardmarketAvg30,
        cardmarketTrend,
        tcgplayerMarketUsd: tcgMarket,
      }
    );
  }

  if (tcgMarket) {
    return buildPriceResult(
      "tcgdex",
      "USD",
      tcgMarket,
      {
        tcgplayerMarketUsd: tcgMarket,
      }
    );
  }

  return null;
}

async function fetchYugiohPrice(card) {
  const apiId = String(card.apiId || "").trim();
  if (!apiId) return null;

  const response = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${encodeURIComponent(apiId)}`);
  if (!response.ok) return null;

  const payload = await response.json();
  const row = payload?.data?.[0]?.card_prices?.[0] || {};
  const usd = parsePositiveNumber(row.tcgplayer_price);
  const eur = parsePositiveNumber(row.cardmarket_price);
  const ebay = parsePositiveNumber(row.ebay_price);
  const amazon = parsePositiveNumber(row.amazon_price);
  const coolstuffinc = parsePositiveNumber(row.coolstuffinc_price);

  return buildPriceResult(
    "ygoprodeck",
    usd ? "USD" : eur ? "EUR" : "USD",
    usd || eur,
    {
      tcgplayerUsd: usd,
      cardmarketEur: eur,
      ebayUsd: ebay,
      amazonUsd: amazon,
      coolstuffincUsd: coolstuffinc,
    }
  );
}

async function fetchOnePiecePrice(card) {
  const marketPrice = parsePositiveNumber(card.marketPrice);
  const inventoryPrice = parsePositiveNumber(card.inventoryPrice);
  const market = marketPrice || inventoryPrice;
  if (!market) return null;

  return buildPriceResult(
    "optcgapi",
    "USD",
    market,
    {
      marketPrice,
      inventoryPrice,
    }
  );
}

async function fetchPriceIfAvailable(card) {
  const cacheKey = getPriceCacheKey(card);
  if (PRICE_LOOKUP_CACHE.has(cacheKey)) return PRICE_LOOKUP_CACHE.get(cacheKey);

  let result = null;
  try {
    if (card.game === "MTG") {
      result = await fetchMtgPrice(card);
    } else if (card.game === "Pokémon") {
      result = await fetchPokemonPrice(card);
    } else if (card.game === "Yu-Gi-Oh!") {
      result = await fetchYugiohPrice(card);
    } else if (card.game === "One Piece") {
      result = await fetchOnePiecePrice(card);
    }
  } catch {
    result = null;
  }

  setPriceCacheValue(cacheKey, result);
  return result;
}

function normalizeCatalogCard(rawCard) {
  return {
    name: rawCard.name,
    canonicalName: rawCard.canonicalName || rawCard.name,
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
    // NEW: carry the per-variant image ID
    cardImageId: rawCard.cardImageId || rawCard.card_image_id || "",
    inventoryPrice: rawCard.inventoryPrice || rawCard.inventory_price || null,
    marketPrice: rawCard.marketPrice || rawCard.market_price || null,
    releaseDate: rawCard.releaseDate,
    artVariant: rawCard.artVariant || '',
    setLogo: rawCard.setLogo || '',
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
    setLogo: String(card.setLogo || "").trim(),
    languageAvailability: keys.language ? [keys.language] : [],
    providerSetIds: compactObject({
      optcgSetId: keys.game === "onepiece" ? String(card.setCode || "").trim() : undefined,
    }),
  });
}

function buildCardDoc(card, keys) {
  const langKey = String(keys.language || "en").toLowerCase();   // ← lowercase
  return compactObject({
    game: keys.game,
    oracleKey: keys.oracleKey,
    canonicalCode: String(card.apiId || "").trim(),
    canonicalName: String(card.canonicalName || card.name || "").trim(),
    normalizedName: String(card.canonicalName || card.name || "").trim()
      .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
    rarityHint: String(card.rarity || "").trim(),
    cardType: String(card.typeLine || "").trim(),
    names: { [langKey]: String(card.name || "").trim() },
    effects: { [langKey]: String(card.description || "").trim() },
    imageUrls: card.imageUrl ? { [langKey]: String(card.imageUrl).trim() } : {},
    providerIds: compactObject({
      externalId: String(card.apiId || "").trim() || undefined,
      optcgId: keys.game === "onepiece" ? String(card.apiId || "").trim() : undefined,
    }),
    aliases: Array.from(new Set([String(card.canonicalName || card.name || "").replace(/\s+/g, ".")].filter(Boolean))),
    searchTokens: Array.from(new Set([
      String(card.apiId || "").toLowerCase(),
      String(card.canonicalName || card.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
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

function applyPriceToVariantDoc(variantDoc, priceResult) {
  if (!priceResult?.source || !parsePositiveNumber(priceResult.market)) return variantDoc;

  const nowIso = new Date().toISOString();
  const mergedSources = {
    ...(variantDoc.price?.sources || {}),
    [priceResult.source]: compactPriceObject({
      market: Number(priceResult.market),
      currency: String(priceResult.currency || "USD").toUpperCase(),
      ...priceResult.details,
      updatedAt: nowIso,
    }),
  };

  return {
    ...variantDoc,
    price: {
      sources: mergedSources,
      updatedAt: nowIso,
    },
    priceStatus: {
      status: "available",
      source: priceResult.source,
      currency: String(priceResult.currency || "USD").toUpperCase(),
      market: Number(priceResult.market),
      updatedAt: nowIso,
    },
  };
}

function buildVariantDoc(card, keys) {
  const langUpper = String(keys.language || "en").toUpperCase();  // still use uppercase for display if needed
  const langKey = String(keys.language || "en").toLowerCase();    // lowercase for data keys
  return compactObject({
    game: keys.game,
    variantKey: keys.variantKey,
    printingKey: keys.printingKey,
    language: langUpper,          // keep the display field uppercase (API lowercases for lookup)
    finish: card.foil ? "foil" : "normal",
    rarity: String(card.rarity || "").trim() || "unknown",
    edition: "standard",
    artVersion: card.artVariant ? card.artVariant.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") : "v1",
    artVariantLabel: String(card.artVariant || "").trim(),
    variantLabel: [langUpper, card.foil ? "Foil" : "Normal", card.artVariant || ""].filter(Boolean).join(" "),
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

function bumpBulkWrite(stats, game, collectionName, totalOps, result, errorCount = 0) {
  const upserted = Number(result?.upsertedCount || 0);
  const modified = Number(result?.modifiedCount || 0);
  const succeeded = Math.max(0, Number(totalOps || 0) - Number(errorCount || 0));
  const unchanged = Math.max(0, succeeded - upserted - modified);

  stats[collectionName].inserted += upserted;
  stats[collectionName].updated += modified;
  stats[collectionName].unchanged += unchanged;

  const gameStats = ensureGameStats(stats, game);
  gameStats[collectionName].inserted += upserted;
  gameStats[collectionName].updated += modified;
  gameStats[collectionName].unchanged += unchanged;
}

async function buildUpsertOperations(rawCard, writeCache = null) {
  const card = normalizeCatalogCard(rawCard);
  const keys = buildCatalogKeysFromLegacyCard(card);
  const game = card.game || "unknown";
  const setDoc = buildSetDoc(card, keys);
  const cardDoc = buildCardDoc(card, keys);
  const printingDoc = buildPrintingDoc(card, keys, setDoc);
  let variantDoc = buildVariantDoc(card, keys);
  const priceResult = await fetchPriceIfAvailable(card);
  if (priceResult) {
    variantDoc = applyPriceToVariantDoc(variantDoc, priceResult);
  }

  const operations = {
    game,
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
        ...(setDoc.setLogo ? { setLogo: setDoc.setLogo } : {}),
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
        }),
        $setOnInsert: { createdAt: new Date() },
      },
      upsert: true,
    },
  };

  return operations;
}

async function executeBulkCollection(targetDb, collectionName, operations, config, stats, game) {
  const chunks = chunkArray(operations, config.bulkBatchSize);
  await processWithConcurrency(chunks, config.concurrency, async (chunk) => {
    let result = null;
    let errorCount = 0;
    try {
      result = await targetDb.collection(collectionName).bulkWrite(chunk, { ordered: !config.continueOnError });
    } catch (err) {
      result = err?.result || err?.writeResult || null;
      errorCount = Array.isArray(err?.writeErrors) ? err.writeErrors.length : 1;
      stats.errors += errorCount;
      ensureGameStats(stats, game).errors += errorCount;
      if (!config.continueOnError) throw err;
    }
    bumpBulkWrite(stats, game, collectionName, chunk.length, result, errorCount);
  });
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
  console.log("  Bulk writes:", `batch-size=${config.bulkBatchSize}, concurrency=${config.concurrency}`);
  console.log("  Mode   :", config.dryRun ? "dry-run" : "write");
  console.log("  Errors :", config.continueOnError ? "continue" : "fail-fast");
  console.log("──────────────────────────────────────────────────────────\n");

  const stats = newStats();
  const writeCache = { setKeys: new Set() };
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

      // Separate English from non‑English
      const enCards = [];
      const nonEnCards = [];
      for (const card of cardsToProcess) {
        if (String(card.language || '').toLowerCase() === 'en') enCards.push(card);
        else nonEnCards.push(card);
      }

      gameStats.fetched += cards.length;
      stats.fetched += cards.length;
      console.log(`  -> fetched ${cards.length} records for ${game}, ${enCards.length} EN + ${nonEnCards.length} non‑EN`);
      if (cardsToProcess.length !== cards.length) {
        console.warn(`  -> skipped ${cards.length - cardsToProcess.length} duplicate input rows for ${game}`);
      }

      if (config.dryRun) continue;

      // Reusable batch processor
      async function processBatch(batch, batchLabel) {
        if (!batch.length) return;

        const priceProgress = createProgressReporter(`  -> pre-fetching prices for ${game} ${batchLabel}:`, batch.length);
        let priceFetched = 0;
        priceProgress.render(0);
        await processWithConcurrency(batch, config.concurrency, async (rawCard) => {
          const card = normalizeCatalogCard(rawCard);
          await fetchPriceIfAvailable(card);
          priceFetched += 1;
          priceProgress.render(priceFetched);
        });
        priceProgress.done();

        const progress = createProgressReporter(`  -> upserting ${game} ${batchLabel}:`, batch.length);
        let processedForBatch = 0;
        progress.render(0);

        const setOps = [];
        const cardOps = [];
        const printingOps = [];
        const variantOps = [];

        await processWithConcurrency(batch, config.concurrency, async (rawCard) => {
          try {
            const ops = await buildUpsertOperations(rawCard, writeCache);
            if (ops.setOp) setOps.push(ops.setOp);
            if (ops.cardOp) cardOps.push(ops.cardOp);
            if (ops.printingOp) printingOps.push(ops.printingOp);
            if (ops.variantOp) variantOps.push(ops.variantOp);
          } catch (err) {
            stats.errors += 1;
            gameStats.errors += 1;
            const msg = err?.message || String(err);
            console.warn(`  ! op-build failed game=${game} apiId=${rawCard?.apiId || rawCard?.cardId || "unknown"} error=${msg}`);
            if (!config.continueOnError) throw err;
          } finally {
            processedForBatch += 1;
            progress.render(processedForBatch);
          }
        });

        await Promise.all([
          executeBulkCollection(targetDb, "catalog_sets", setOps, config, stats, game),
          executeBulkCollection(targetDb, "catalog_cards", cardOps, config, stats, game),
          executeBulkCollection(targetDb, "catalog_printings", printingOps, config, stats, game),
          executeBulkCollection(targetDb, "catalog_variants", variantOps, config, stats, game),
        ]);

        stats.processed += processedForBatch;
        gameStats.processed += processedForBatch;
        progress.done();
      }

      // English first, then other languages
      await processBatch(enCards, 'EN');
      await processBatch(nonEnCards, 'non‑EN');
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