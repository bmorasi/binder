#!/usr/bin/env node

// Usage examples:
//   node scripts/sync-catalog.js --games="Pokémon,One Piece" --max-sets-per-game=3 --max-cards-per-set=0 --dry-run
//   node scripts/sync-catalog.js --games="MTG,Pokémon,Lorcana,One Piece,Riftbound" --max-sets-per-game=50 --max-cards-per-set=500
//   npm run sync:catalog -- --games="Pokémon,One Piece" --max-sets-per-game=3 --max-cards-per-set=0
//   node scripts/sync-catalog.js --prod --games="One Piece"  (targets MONGODB_URI_CATALOG)

require("dotenv").config();
const { classifyVariant, categoryOrder, classifySet } = require("../lib/catalogCategories");
const { normalizeRarity, primaryCardType } = require("../lib/catalogRarity");
const { resolveCatalogUri } = require('../lib/catalogUri');
const mongoose = require("mongoose");
const {
  DEFAULT_GAMES,
  DEFAULT_MAX_SETS_PER_GAME,
  DEFAULT_MAX_CARDS_PER_SET,
  GAME_COLLECTORS,
} = require("./build-public-tcg-dataset");
const { buildCatalogKeysFromLegacyCard, normalizeCatalogGame } = require("../lib/catalogKeys");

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

function parseArgs(argv) {
  const isProd = argv.includes("--prod");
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
  const envGameConcurrency = Number(process.env.npm_config_game_concurrency || "");
  const envBulkBatchSize = Number(process.env.npm_config_bulk_batch_size || "");
  const envSetFetchConcurrency = Number(process.env.npm_config_set_fetch_concurrency || "");
  const envLocaleConcurrency = Number(process.env.npm_config_locale_concurrency || "");
  const envUri = String(process.env.npm_config_uri || "").trim();

  const args = {
    dryRun: envDryRun || argv.includes("--dry-run") || argv.includes("--dryRun"),
    games: envGames.length ? envGames : DEFAULT_GAMES,
    maxSetsPerGame: Number.isFinite(envMaxSets) ? envMaxSets : DEFAULT_MAX_SETS_PER_GAME,
    maxCardsPerSet: Number.isFinite(envMaxCards) ? envMaxCards : DEFAULT_MAX_CARDS_PER_SET,
    concurrency: getConcurrency(envConcurrency, 8),
    gameConcurrency: getConcurrency(envGameConcurrency, 2),
    bulkBatchSize: getBulkBatchSize(envBulkBatchSize, 250),
    setFetchConcurrency: getConcurrency(envSetFetchConcurrency, 6),
    localeConcurrency: getConcurrency(envLocaleConcurrency, 3),
    continueOnError: !argv.includes("--fail-fast"),
    removeStale: argv.includes("--remove-stale"),
    uri: envUri || process.env.MONGODB_URI_CATALOG || "",
    explicitUri: envUri,
    prod: isProd,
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
    } else if (arg.startsWith("--game-concurrency=")) {
      args.gameConcurrency = getConcurrency(arg.replace("--game-concurrency=", ""), args.gameConcurrency);
    } else if (arg.startsWith("--set-fetch-concurrency=")) {
      args.setFetchConcurrency = getConcurrency(arg.replace("--set-fetch-concurrency=", ""), args.setFetchConcurrency);
    } else if (arg.startsWith("--locale-concurrency=")) {
      args.localeConcurrency = getConcurrency(arg.replace("--locale-concurrency=", ""), args.localeConcurrency);
    } else if (arg === "--uri") {
      args.uri = String(argv[i + 1] || "").trim();
      i += 1;
    } else if (arg === "--prod" || arg === "--dev") {
      // handled above via isProd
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

const ONE_PIECE_CARD_COLORS = ["RED", "BLUE", "GREEN", "PURPLE", "BLACK", "YELLOW"];

function normalizeCatalogCardColor(value = "") {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function toPositiveNumber(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function splitOnePieceCardColors(value = "") {
  const tokens = String(value || "")
    .toUpperCase()
    .split(/[^A-Z]+/)
    .map((token) => token.trim())
    .filter((token) => ONE_PIECE_CARD_COLORS.includes(token));
  return Array.from(new Set(tokens));
}

function normalizeCatalogCard(rawCard) {
  const normalizedTypeLine = String(rawCard.typeLine || rawCard.type_line || rawCard.card_type || rawCard.type || "").trim();
  const normalizedColor = normalizeCatalogCardColor(
    rawCard.color || rawCard.card_color || rawCard.cardColor || rawCard.colour || ""
  );
  return {
    name: rawCard.name,
    canonicalName: rawCard.canonicalName || rawCard.name,
    set: rawCard.setName,
    setCode: rawCard.setCode,
    setType: rawCard.setType || "",
    cardCategory: rawCard.cardCategory || "",
    game: rawCard.game,
    language: rawCard.language,
    foil: false,
    imageUrl: rawCard.imageUrl,
    apiId: rawCard.apiId || rawCard.cardId,
    typeLine: normalizedTypeLine,
    rarity: rawCard.rarity,
    description: rawCard.description,
    number: rawCard.number,
    localId: rawCard.localId || rawCard.card_set_id || "",
    cardSetId: rawCard.cardSetId || rawCard.card_set_id || "",
    cardImageId: rawCard.cardImageId || rawCard.card_image_id || "",
    inventoryPrice: rawCard.inventoryPrice || rawCard.inventory_price || null,
    marketPrice: rawCard.marketPrice || rawCard.market_price || null,
    marketPriceCurrency: rawCard.marketPriceCurrency || rawCard.market_price_currency || null,
    marketPriceSource: rawCard.marketPriceSource || rawCard.market_price_source || null,
    releaseDate: rawCard.releaseDate,
    artVariant: rawCard.artVariant || '',
    setLogo: rawCard.setLogo || '',
    appearanceSetCode: rawCard.appearanceSetCode || rawCard.set_id || rawCard.setCode || '',
    originSetCode: rawCard.originSetCode || '',
    isReprint: Boolean(rawCard.isReprint),
    variantGroupKey: rawCard.variantGroupKey || '',
    color: normalizedColor,
    domains: Array.isArray(rawCard.domains) ? rawCard.domains.map((d) => String(d || '').trim()).filter(Boolean) : [],
    cost: rawCard.cost != null && Number.isFinite(Number(rawCard.cost)) ? Number(rawCard.cost) : null,
    power: rawCard.statPower != null && Number.isFinite(Number(rawCard.statPower)) ? Number(rawCard.statPower) : null,
    energy: rawCard.energy,
    might: rawCard.might,
  };
}

function isPokemonPocketSet(setCode = "", setLogo = "", setName = "") {
  const codeUpper = String(setCode || "").trim().toUpperCase();
  const logoLower = String(setLogo || "").trim().toLowerCase();
  const nameLower = String(setName || "").trim().toLowerCase();

  if (logoLower.includes("/tcgp/")) return true;
  if (codeUpper === "P-A") return true;
  if (/^[AB]\d{1,2}[A-Z]?$/.test(codeUpper)) return true;
  if (nameLower.includes("tcg pocket") || nameLower.includes("pokemon pocket") || nameLower.includes("pokémon pocket")) {
    return true;
  }
  return false;
}

function shouldSkipCatalogCard(rawCard = {}) {
  const gameLower = String(rawCard?.game || "").trim().toLowerCase();
  if (gameLower !== "pokemon" && gameLower !== "pokémon") return false;

  return isPokemonPocketSet(
    rawCard?.setCode,
    rawCard?.setLogo,
    rawCard?.setName,
  );
}

function getPokemonSetDisplayName(setCode = "", fallbackName = "") {
  const codeUpper = String(setCode || "").trim().toUpperCase();
  const overrides = {
    MEP: "MEP Black Star Promos",
  };
  return overrides[codeUpper] || String(fallbackName || "").trim();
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
  const resolvedSetName = keys.game === "pokemon"
    ? getPokemonSetDisplayName(card.setCode, card.set)
    : String(card.set || "").trim();

  return compactObject({
    game: keys.game,
    setKey: `${keys.game}:${String(card.setCode || card.set || "unknown").toLowerCase()}`,
    setCode: String(card.setCode || "").trim(),
    setName: resolvedSetName,
    setType: classifySet({ game: keys.game, setCode: card.setCode, setName: resolvedSetName, sourceType: card.setType }),
    releaseDate: card.releaseDate ? new Date(card.releaseDate) : undefined,
    setLogo: String(card.setLogo || "").trim(),
    languageAvailability: keys.language ? [keys.language] : [],
    providerSetIds: compactObject({
      optcgSetId: keys.game === "onepiece" ? String(card.setCode || "").trim() : undefined,
    }),
  });
}

function buildCardDoc(card, keys) {
  const langKey = String(keys.language || "en").toLowerCase();
  const color = normalizeCatalogCardColor(card.color || "");
  const isOnePieceLeader = keys.game === "onepiece" && /\bleader\b/i.test(String(card.typeLine || ""));
  const isRiftbound = keys.game === "riftbound";
  const gameplayAttributes = compactObject({
    ...(isOnePieceLeader && color ? { colors: splitOnePieceCardColors(color) } : {}),
    ...(isRiftbound && Array.isArray(card.domains) && card.domains.length ? { domains: card.domains } : {}),
    ...(isRiftbound && card.energy != null && Number.isFinite(card.energy) ? { energy: card.energy } : {}),
    ...(isRiftbound && card.might != null && Number.isFinite(card.might) ? { might: card.might } : {}),
    ...(isRiftbound && card.power != null && Number.isFinite(card.power) ? { power: card.power } : {}),
  });
  const cardCost = card.cost != null && Number.isFinite(Number(card.cost)) ? Number(card.cost) : null;
  const cardPower = card.power != null && Number.isFinite(Number(card.power)) ? Number(card.power) : null;
  return compactObject({
    game: keys.game,
    oracleKey: keys.oracleKey,
    canonicalCode: String(card.apiId || "").trim(),
    canonicalName: String(card.canonicalName || card.name || "").trim(),
    normalizedName: String(card.canonicalName || card.name || "").trim()
      .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
    rarityHint: String(card.rarity || "").trim(),
    cardType: String(card.typeLine || "").trim(),
    cardCategory: String(card.cardCategory || "").trim(),
    primaryType: primaryCardType(keys.game, card.typeLine, { category: card.cardCategory, name: card.name }),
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
    color,
    cost: cardCost,
    power: cardPower,
    gameplayAttributes,
  });
}

function buildPrintingDoc(card, keys, setDoc) {
  const isBaseArt = !String(card.artVariant || "").trim();
  return compactObject({
    game: keys.game,
    printingKey: keys.printingKey,
    oracleKey: keys.oracleKey,
    setKey: setDoc.setKey,
    number: keys.number,
    releaseDate: card.releaseDate ? new Date(card.releaseDate) : undefined,
    images: card.imageUrl && isBaseArt ? { normal: String(card.imageUrl).trim() } : undefined,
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
  const langUpper = String(keys.language || "en").toUpperCase();
  const normalizedArtVersion = card.artVariant
    ? card.artVariant.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    : "v1";
  const imageOverride = card.imageUrl ? { normal: String(card.imageUrl).trim() } : undefined;
  const category = classifyVariant({
    game: keys.game,
    name: card.name,
    artVersion: normalizedArtVersion,
    rarity: card.rarity,
    number: [card.localId, card.cardSetId, card.apiId, card.number, keys.number].filter(Boolean).join(' '),
  });
  const initialMarket = toPositiveNumber(card.marketPrice);
  const initialCurrency = String(card.marketPriceCurrency || '').trim().toUpperCase();
  const initialSource = String(card.marketPriceSource || (keys.game === 'riftbound' ? 'riftcodex' : 'catalog')).trim().toLowerCase();
  return compactObject({
    game: keys.game,
    variantKey: keys.variantKey,
    printingKey: keys.printingKey,
    language: langUpper,
    finish: card.foil ? "foil" : "normal",
    rarity: String(card.rarity || "").trim() || "unknown",
    edition: "standard",
    artVersion: normalizedArtVersion,
    artVariantLabel: String(card.artVariant || "").trim(),
    variantLabel: [langUpper, card.foil ? "Foil" : "Normal", card.artVariant || ""].filter(Boolean).join(" "),
    category,
    displayOrder: categoryOrder(category),
    rarityLabel: normalizeRarity(card.rarity).label,
    rarityRank: normalizeRarity(card.rarity).rank,
    imageOverride,
    price: initialMarket ? {
      sources: {
        [initialSource]: compactObject({
          market: initialMarket,
          currency: initialCurrency,
        }),
      },
    } : undefined,
    priceStatus: initialMarket ? compactObject({
      status: 'available',
      source: initialSource,
      currency: initialCurrency,
      market: initialMarket,
    }) : undefined,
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
  const variantDoc = buildVariantDoc(card, keys);
  // No price fetching – prices will be inserted by a separate script later

  const operations = {
    game,
    setOp: null,
    cardOp: null,
    printingOp: null,
    variantOp: null,
  };

  const setCache = writeCache?.setKeys;
  const langCache = writeCache?.setLangKeys;
  const setReleaseDateCache = writeCache?.setReleaseDateKeys;
  const langKey = setDoc.languageAvailability?.[0];
  const langCacheKey = langKey ? `${setDoc.setKey}:${langKey}` : null;

  const shouldWriteSetMeta = !(setCache instanceof Set) || !setCache.has(setDoc.setKey);
  const shouldWriteLang = langCacheKey && (!(langCache instanceof Set) || !langCache.has(langCacheKey));
  const shouldBackfillSetReleaseDate = Boolean(setDoc.releaseDate)
    && (!(setReleaseDateCache instanceof Set) || !setReleaseDateCache.has(setDoc.setKey));

  if (shouldWriteSetMeta || shouldWriteLang || shouldBackfillSetReleaseDate) {
    const setFields = compactObject({
      ...(shouldWriteSetMeta ? {
        game: setDoc.game,
        setCode: setDoc.setCode,
        setName: setDoc.setName,
        setType: setDoc.setType,
        providerSetIds: setDoc.providerSetIds,
        ...(setDoc.setLogo ? { setLogo: setDoc.setLogo } : {}),
      } : {}),
      ...(shouldWriteSetMeta || shouldBackfillSetReleaseDate ? { releaseDate: setDoc.releaseDate } : {}),
    });

    const setUpdate = compactUpdate({
      ...(Object.keys(setFields).length ? { $set: setFields } : {}),
      $setOnInsert: { createdAt: new Date() },
      ...(shouldWriteLang && setDoc.languageAvailability?.length ? {
        $addToSet: { languageAvailability: { $each: setDoc.languageAvailability } },
      } : {}),
    });

    operations.setOp = {
      updateOne: {
        filter: { setKey: setDoc.setKey },
        update: setUpdate,
        upsert: true,
      },
    };
    if (shouldWriteSetMeta && setCache instanceof Set) setCache.add(setDoc.setKey);
    if (shouldWriteLang && langCache instanceof Set) langCache.add(langCacheKey);
    if (shouldBackfillSetReleaseDate && setReleaseDateCache instanceof Set) setReleaseDateCache.add(setDoc.setKey);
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
            primaryType: cardDoc.primaryType,
            cardCategory: cardDoc.cardCategory,
            providerIds: cardDoc.providerIds,
            aliases: cardDoc.aliases,
            searchTokens: cardDoc.searchTokens,
          } : {}),
          [`names.${keys.language}`]: card.name,
          ...(String(card.description || "").trim() ? { [`effects.${keys.language}`]: card.description } : {}),
          ...(card.imageUrl ? { [`imageUrls.${keys.language}`]: card.imageUrl } : {}),
          ...(cardDoc.color ? { color: cardDoc.color } : {}),
          ...(Object.keys(cardDoc.gameplayAttributes || {}).length ? { gameplayAttributes: cardDoc.gameplayAttributes } : {}),
        }),
        $setOnInsert: {
          createdAt: new Date(),
          ...(!isEnglish ? {
            canonicalCode: cardDoc.canonicalCode,
            canonicalName: cardDoc.canonicalName,
            normalizedName: cardDoc.normalizedName,
            rarityHint: cardDoc.rarityHint,
            cardType: cardDoc.cardType,
            primaryType: cardDoc.primaryType,
            cardCategory: cardDoc.cardCategory,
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
          category: variantDoc.category,
          displayOrder: variantDoc.displayOrder,
          rarityLabel: variantDoc.rarityLabel,
          rarityRank: variantDoc.rarityRank,
          imageOverride: variantDoc.imageOverride,
        }),
        $setOnInsert: { createdAt: new Date() },
      },
      upsert: true,
    },
  };

  return operations;
}

async function executeBulkCollection(targetDb, collectionName, operations, config, stats, game, options = {}) {
  const onChunkCompleted = typeof options.onChunkCompleted === "function" ? options.onChunkCompleted : null;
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
    if (onChunkCompleted) onChunkCompleted(chunk.length);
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

// host/database of a Mongo URI without credentials
function describeUri(uri) {
  try {
    const u = new URL(String(uri).replace(/^mongodb(\+srv)?:/, "https:"));
    return `${u.hostname}${u.pathname}`;
  } catch (_err) {
    return "(invalid uri)";
  }
}

// Markdown table on the GitHub Actions run page (no-op outside Actions).
function writeStepSummary(envLabel, stats) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  const rows = Object.entries(stats.games).map(([game, gs]) => {
    const v = gs.catalog_variants || {};
    const status = gs.failed ? `failed: ${String(gs.failed).replace(/\|/g, "/")}` : "ok";
    return `| ${game} | ${gs.fetched} | ${gs.processed} | ${v.inserted || 0} | ${v.updated || 0} | ${status} |`;
  });
  const md = [`### Catalog sync (${envLabel})`, "", "| Game | Fetched | Processed | Variants new | Variants changed | Status |", "| --- | ---: | ---: | ---: | ---: | --- |", ...rows, ""].join("\n");
  try { require("fs").appendFileSync(file, md + "\n"); } catch (_err) { /* best effort */ }
}

async function writeCatalogCardsForGame(targetDb, game, cardsToProcess, config, stats, writeCache) {
  const enCards = [];
  const nonEnCards = [];
  for (const card of cardsToProcess) {
    if (String(card.language || '').toLowerCase() === 'en') enCards.push(card);
    else nonEnCards.push(card);
  }

  const processBatch = async (batch, batchLabel) => {
    if (!batch.length) return;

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
        ensureGameStats(stats, game).errors += 1;
        const msg = err?.message || String(err);
        console.warn(`  ! op-build failed game=${game} apiId=${rawCard?.apiId || rawCard?.cardId || "unknown"} error=${msg}`);
        if (!config.continueOnError) throw err;
      } finally {
        processedForBatch += 1;
        progress.render(processedForBatch);
      }
    });

    const totalBulkOps = setOps.length + cardOps.length + printingOps.length + variantOps.length;
    const writeProgress = createProgressReporter(`  -> writing  ${game} ${batchLabel}:`, Math.max(1, totalBulkOps));
    let writtenOps = 0;
    const onChunkCompleted = (delta = 0) => {
      writtenOps += Math.max(0, Number(delta) || 0);
      writeProgress.render(Math.min(writtenOps, Math.max(1, totalBulkOps)));
    };

    if (totalBulkOps === 0) {
      writeProgress.done("no-op");
    } else {
      writeProgress.render(0);
    }

    await Promise.all([
      executeBulkCollection(targetDb, "catalog_sets", setOps, config, stats, game, { onChunkCompleted }),
      executeBulkCollection(targetDb, "catalog_cards", cardOps, config, stats, game, { onChunkCompleted }),
      executeBulkCollection(targetDb, "catalog_printings", printingOps, config, stats, game, { onChunkCompleted }),
      executeBulkCollection(targetDb, "catalog_variants", variantOps, config, stats, game, { onChunkCompleted }),
    ]);

    if (totalBulkOps > 0) {
      writeProgress.done();
    }

    stats.processed += processedForBatch;
    ensureGameStats(stats, game).processed += processedForBatch;
    progress.done();
  };

  await processBatch(enCards, 'EN');
  await processBatch(nonEnCards, 'non\u2011EN');
}

async function runCatalogSyncChunk(options = {}) {
  const prod = !!options.prod;
  const game = String(options.game || '').trim();
  if (!game) throw new Error('Missing catalog sync game');

  const config = {
    dryRun: !!options.dryRun,
    games: [game],
    maxSetsPerGame: Math.max(1, Number(options.setChunkSize) || 1),
    maxCardsPerSet: Number.isFinite(Number(options.maxCardsPerSet)) ? Number(options.maxCardsPerSet) : DEFAULT_MAX_CARDS_PER_SET,
    concurrency: getConcurrency(options.concurrency, 8),
    gameConcurrency: 1,
    bulkBatchSize: getBulkBatchSize(options.bulkBatchSize, 250),
    setFetchConcurrency: getConcurrency(options.setFetchConcurrency, 6),
    localeConcurrency: getConcurrency(options.localeConcurrency, 3),
    continueOnError: options.continueOnError !== false,
    uri: resolveCatalogUri(game, { prod, explicitUri: options.uri }),
  };
  const setOffset = Math.max(0, Number(options.setOffset) || 0);

  if (!config.uri && !config.dryRun) {
    throw new Error('Missing target URI. Set MONGODB_URI_CATALOG (or the per-game MONGODB_URI_CATALOG_<GAME>).');
  }

  const collector = GAME_COLLECTORS[game];
  if (!collector) {
    throw new Error(`Unsupported catalog sync game: ${game}`);
  }

  const stats = newStats();
  const writeCache = { setKeys: new Set(), setLangKeys: new Set(), setReleaseDateKeys: new Set() };
  const targetConn = config.dryRun ? null : await mongoose.createConnection(config.uri).asPromise();
  const targetDb = targetConn?.db;

  try {
    const gameStats = ensureGameStats(stats, game);
    console.log(`Collecting ${game} chunk at set offset ${setOffset}...`);
    const { sets, cards } = await collector(config.maxSetsPerGame, config.maxCardsPerSet, {
      setFetchConcurrency: config.setFetchConcurrency,
      localeConcurrency: config.localeConcurrency,
      setOffset,
    });
    const cardsToProcessRaw = dedupeCatalogInputCards(cards);
    const cardsToProcess = cardsToProcessRaw.filter((card) => !shouldSkipCatalogCard(card));

    gameStats.fetched += cards.length;
    stats.fetched += cards.length;

    if (!config.dryRun && cardsToProcess.length) {
      await writeCatalogCardsForGame(targetDb, game, cardsToProcess, config, stats, writeCache);
    }

    return {
      game,
      setOffset,
      nextSetOffset: setOffset + sets.length,
      fetchedSets: sets.length,
      fetchedCards: cards.length,
      processedCards: cardsToProcess.length,
      hasMore: sets.length === config.maxSetsPerGame,
      stats,
    };
  } finally {
    if (targetConn) await targetConn.close();
  }
}

// --remove-stale: after a clean full sync of a game, delete its printings and variants the
// source no longer has (keys that changed or prints that were dropped), then cards left
// with no printing. Skipped when the run had errors or wrote far fewer printings than the
// database holds, so a partial fetch never empties the catalog.
async function removeStaleRows(db, game, cards, gameStats) {
  const gameKey = normalizeCatalogGame(game);
  if (gameStats.errors > 0) {
    console.warn(`  -> [${game}] remove-stale skipped: the sync had ${gameStats.errors} errors`);
    return;
  }
  const printingKeys = new Set();
  const variantKeys = new Set();
  for (const card of cards) {
    const keys = buildCatalogKeysFromLegacyCard(normalizeCatalogCard(card));
    printingKeys.add(keys.printingKey);
    variantKeys.add(keys.variantKey);
  }
  const printings = db.collection("catalog_printings");
  const variants = db.collection("catalog_variants");
  const existing = await printings.countDocuments({ game: gameKey });
  if (printingKeys.size < existing * 0.8) {
    console.warn(`  -> [${game}] remove-stale skipped: wrote ${printingKeys.size} printings, the database has ${existing}`);
    return;
  }
  const v = await variants.deleteMany({ game: gameKey, variantKey: { $nin: [...variantKeys] } });
  const p = await printings.deleteMany({ game: gameKey, printingKey: { $nin: [...printingKeys] } });
  const kept = await printings.distinct("oracleKey", { game: gameKey });
  const c = await db.collection("catalog_cards").deleteMany({ game: gameKey, oracleKey: { $nin: kept } });
  console.log(`  -> [${game}] removed stale rows: ${v.deletedCount} variants, ${p.deletedCount} printings, ${c.deletedCount} cards`);
}

async function run() {
  const config = parseArgs(process.argv);
  const envLabel = config.prod ? "PRODUCTION" : "DEV";
  const targetFor = (game) => resolveCatalogUri(game, { prod: config.prod, explicitUri: config.explicitUri });
  const missing = config.games.filter((game) => GAME_COLLECTORS[game] && !targetFor(game));
  if (missing.length && !config.dryRun) {
    console.error(`\nError: no catalog URI for ${missing.join(", ")}. Set MONGODB_URI_CATALOG (or MONGODB_URI_CATALOG_<GAME>), or pass --uri.\n`);
    process.exit(1);
  }

  console.log(`\n── Sync Catalog (${envLabel}) ─────────────────────────────`);
  for (const game of config.games) {
    console.log(`  Target ${String(game).padEnd(9)}:`, config.dryRun ? "(dry-run)" : describeUri(targetFor(game)));
  }
  console.log("  Games  :", config.games.join(", "));
  const setLimitLabel = Number.isFinite(config.maxSetsPerGame) && config.maxSetsPerGame > 0 ? config.maxSetsPerGame : "unlimited";
  const cardLimitLabel = Number.isFinite(config.maxCardsPerSet) && config.maxCardsPerSet > 0 ? config.maxCardsPerSet : "unlimited";
  console.log("  Limits :", `sets/game=${setLimitLabel}, cards/set=${cardLimitLabel}`);
  console.log("  Fetch  :", `set-fetch-concurrency=${config.setFetchConcurrency}, locale-concurrency=${config.localeConcurrency}`);
  console.log("  Bulk writes:", `batch-size=${config.bulkBatchSize}, concurrency=${config.concurrency}, game-concurrency=${config.gameConcurrency}`);
  console.log("  Mode   :", config.dryRun ? "dry-run" : "write");
  console.log("  Errors :", config.continueOnError ? "continue" : "fail-fast");
  console.log("──────────────────────────────────────────────────────────\n");

  const stats = newStats();
  const writeCache = { setKeys: new Set(), setLangKeys: new Set(), setReleaseDateKeys: new Set() };
  // One connection per distinct database; games with their own URI (CATALOG_PER_GAME=1) get theirs.
  const targetConns = new Map(); // uri -> Promise<connection>
  async function targetDbFor(game) {
    const uri = resolveCatalogUri(game, { prod: config.prod, explicitUri: config.explicitUri });
    if (!targetConns.has(uri)) targetConns.set(uri, mongoose.createConnection(uri).asPromise());
    return (await targetConns.get(uri)).db;
  }
  const fetchProgress = createProgressReporter("  -> fetching games:", config.games.length);
  let fetchedGames = 0;

  fetchProgress.render(0);

  try {
    await processWithConcurrency(config.games, config.gameConcurrency, async (game) => {
      try {
        const collector = GAME_COLLECTORS[game];
        if (!collector) {
          console.warn(`Skipping unsupported game: ${game}`);
          return;
        }

        const gameStats = ensureGameStats(stats, game);
        if (process.stdout?.isTTY) process.stdout.write("\n");
        console.log(`Collecting ${game}...`);
        const { cards } = await collector(getSetCap(config), getGameCardCap(config), {
          setFetchConcurrency: config.setFetchConcurrency,
          localeConcurrency: config.localeConcurrency,
        });
        const cardsToProcessRaw = dedupeCatalogInputCards(cards);
        const cardsToProcess = cardsToProcessRaw.filter((card) => !shouldSkipCatalogCard(card));
        let enCount = 0;
        let nonEnCount = 0;
        for (const card of cardsToProcess) {
          if (String(card.language || '').toLowerCase() === 'en') enCount += 1;
          else nonEnCount += 1;
        }

        gameStats.fetched += cards.length;
        stats.fetched += cards.length;
        console.log(`  -> fetched ${cards.length} records for ${game}, ${enCount} EN + ${nonEnCount} non‑EN`);
        if (cardsToProcessRaw.length !== cards.length) {
          console.warn(`  -> skipped ${cards.length - cardsToProcessRaw.length} duplicate input rows for ${game}`);
        }
        if (cardsToProcess.length !== cardsToProcessRaw.length) {
          console.warn(`  -> skipped ${cardsToProcessRaw.length - cardsToProcess.length} Pocket set rows for ${game}`);
        }

        if (config.dryRun) return;
        const targetDb = await targetDbFor(game);
        await writeCatalogCardsForGame(targetDb, game, cardsToProcess, config, stats, writeCache);
        if (config.removeStale) await removeStaleRows(targetDb, game, cardsToProcess, gameStats);
      } catch (err) {
        // One failing game must not abort the others; it is reported and fails the run at the end.
        console.error(`\n  [${game}] FAILED: ${err.message}`);
        ensureGameStats(stats, game).failed = err.message;
        stats.errors += 1;
        if (!config.continueOnError) throw err;
      } finally {
        fetchedGames += 1;
        fetchProgress.render(fetchedGames);
      }
    });
    fetchProgress.done();
  } finally {
    await Promise.all([...targetConns.values()].map(async (p) => (await p).close()));
  }

  printSummary(stats);
  writeStepSummary(envLabel, stats);

  if (stats.errors > 0) {
    console.log("\n  Completed with errors.\n");
    process.exit(1);
  }

  console.log("\n  Sync complete.\n");
}

module.exports = {
  parseArgs,
  run,
  runCatalogSyncChunk,
};

if (require.main === module) {
  run().catch((err) => {
    console.error("Fatal error:", err.message || err);
    process.exit(1);
  });
}