// ─── Routes: Card search, scan, sets, set-cards, card-prices ─────────────────

const path = require("path");
const fs   = require("fs/promises");
const { Router } = require("express");
const { getIdentity }     = require("../lib/cardIdentity");
const { getEnSetsForJp }  = require("../lib/pokemonSetPairs");
const { upload }          = require("../lib/r2");
const { parseCard: parseOnePieceCard, slugifyVariant } = require("../lib/onePieceVariants");
const { getOnePieceReleaseDate } = require("../lib/onePieceSets");
const { CatalogSet, CatalogCard, CatalogPrinting, CatalogVariant } = require("../lib/db");

const router = Router();
const CATALOG_SET_READS_ENABLED = process.env.CATALOG_SET_READS_ENABLED !== "0";
const CATALOG_SEARCH_READS_ENABLED = process.env.CATALOG_SEARCH_READS_ENABLED !== "0";

function toCatalogGameKey(game = "") {
  const normalized = String(game || "").trim().toLowerCase();
  if (normalized === "mtg") return "mtg";
  if (normalized === "pokémon" || normalized === "pokemon") return "pokemon";
  if (normalized === "yu-gi-oh!" || normalized === "yugioh" || normalized === "ygo") return "yugioh";
  if (normalized === "lorcana") return "lorcana";
  if (normalized === "one piece" || normalized === "onepiece") return "onepiece";
  if (normalized === "riftbound") return "riftbound";
  return normalized || "other";
}

function getLocalizedText(value, language = "en") {
  if (!value) return "";
  if (typeof value === "string") return value;
  const lang = String(language || "en").toLowerCase();
  return String(
    value[lang]
    || value.en
    || value[lang.toUpperCase()]
    || value.EN
    || Object.values(value)[0]
    || ""
  );
}

function getCatalogSetSortNumber(value = "") {
  const text = String(value || "");
  const parsed = parseInt(text.replace(/[^0-9]/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function escapeRegex(value = "") {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveCatalogProviderApiId({ card = {}, printing = {} } = {}) {
  return String(
    printing.providerPrintIds?.optcgCardId
    || printing.providerPrintIds?.externalId
    || card.providerIds?.optcgId
    || card.providerIds?.externalId
    || ""
  );
}

function onePieceArtFamily(artVersion = "") {
  return String(artVersion || "")
    .toLowerCase()
    .replace(/-p\d+$/i, "");
}

function isOnePieceIndexedArt(artVersion = "") {
  return /-p\d+$/i.test(String(artVersion || ""));
}

function parseOnePieceSetCode(value = "") {
  const raw = String(value || "").trim().toUpperCase();
  const compact = raw.replace(/[^A-Z0-9-]/g, "");

  const opHybrid = compact.match(/^OP-?(\d{1,3})-?EB-?(\d{1,3})$/i);
  if (opHybrid) {
    return {
      kind: "op-eb",
      opNum: Number(opHybrid[1]),
      ebNum: Number(opHybrid[2]),
      raw,
      compact,
    };
  }

  const op = compact.match(/^OP-?(\d{1,3})$/i);
  if (op) {
    return {
      kind: "op",
      opNum: Number(op[1]),
      ebNum: null,
      raw,
      compact,
    };
  }

  const eb = compact.match(/^EB-?(\d{1,3})$/i);
  if (eb) {
    return {
      kind: "eb",
      opNum: null,
      ebNum: Number(eb[1]),
      raw,
      compact,
    };
  }

  return {
    kind: "other",
    opNum: null,
    ebNum: null,
    raw,
    compact,
  };
}

function sortOnePieceSets(sets = []) {
  const parsed = (sets || []).map((set, index) => {
    const code = String(set?.code || set?.id || "");
    return {
      set,
      index,
      parsedCode: parseOnePieceSetCode(code),
    };
  });

  // If both "OPxx-EByy" and standalone "EByy" exist, anchor standalone EByy
  // to the OPxx family so JP split set naming stays near the same expansion.
  const ebAnchorByNum = new Map();
  const ebFallbackAnchorByNum = new Map([
    [1, 7],
    [2, 11],
    [3, 14],
    [4, 14],
  ]);
  for (const item of parsed) {
    if (item.parsedCode.kind !== "op-eb") continue;
    const existing = ebAnchorByNum.get(item.parsedCode.ebNum);
    if (!Number.isFinite(existing) || item.parsedCode.opNum < existing) {
      ebAnchorByNum.set(item.parsedCode.ebNum, item.parsedCode.opNum);
    }
  }

  const kindRank = {
    op: 0,
    "op-eb": 1,
    eb: 2,
    other: 3,
  };

  parsed.sort((a, b) => {
    const pa = a.parsedCode;
    const pb = b.parsedCode;

    const anchorA = pa.kind === "op" || pa.kind === "op-eb"
      ? pa.opNum
      : pa.kind === "eb"
        ? (ebAnchorByNum.get(pa.ebNum) ?? ebFallbackAnchorByNum.get(pa.ebNum) ?? (1000 + pa.ebNum))
        : Number.MAX_SAFE_INTEGER;
    const anchorB = pb.kind === "op" || pb.kind === "op-eb"
      ? pb.opNum
      : pb.kind === "eb"
        ? (ebAnchorByNum.get(pb.ebNum) ?? ebFallbackAnchorByNum.get(pb.ebNum) ?? (1000 + pb.ebNum))
        : Number.MAX_SAFE_INTEGER;

    if (anchorA !== anchorB) return anchorA - anchorB;

    const kindDiff = (kindRank[pa.kind] ?? 99) - (kindRank[pb.kind] ?? 99);
    if (kindDiff !== 0) return kindDiff;

    if (pa.kind === "op-eb" && pb.kind === "op-eb" && pa.ebNum !== pb.ebNum) {
      return pa.ebNum - pb.ebNum;
    }

    if (pa.kind === "eb" && pb.kind === "eb" && pa.ebNum !== pb.ebNum) {
      return pa.ebNum - pb.ebNum;
    }

    const codeDiff = String(pa.compact || pa.raw || "").localeCompare(String(pb.compact || pb.raw || ""));
    if (codeDiff !== 0) return codeDiff;

    return a.index - b.index;
  });

  return parsed.map((item) => item.set);
}

async function loadCatalogSetCards({ game = "", setCode = "", setName = "", lang = "EN" }) {
  const gameKey = toCatalogGameKey(game);
  const language = String(lang || "EN").toLowerCase();

  const setQuery = { game: gameKey };
  const setCodeNormalized = String(setCode || "").trim();
  const setNameNormalized = String(setName || "").trim();
  if (setCodeNormalized || setNameNormalized) {
    setQuery.$or = [];
    if (setCodeNormalized) setQuery.$or.push({ setCode: setCodeNormalized });
    if (setCodeNormalized) setQuery.$or.push({ setCode: setCodeNormalized.toUpperCase() });
    if (setCodeNormalized) setQuery.$or.push({ setCode: setCodeNormalized.toLowerCase() });
    if (setNameNormalized) setQuery.$or.push({ setName: setNameNormalized });
  }

  const setDoc = await CatalogSet.findOne(setQuery).lean();
  if (!setDoc) return [];

  const printings = await CatalogPrinting.find({ game: gameKey, setKey: setDoc.setKey }).lean();
  if (!printings.length) return [];

  const printingKeys = printings.map((printing) => printing.printingKey).filter(Boolean);
  const oracleKeys = Array.from(new Set(printings.map((printing) => printing.oracleKey).filter(Boolean)));

  const [variants, cards] = await Promise.all([
    CatalogVariant.find({ printingKey: { $in: printingKeys } }).lean(),
    CatalogCard.find({ oracleKey: { $in: oracleKeys } }).lean(),
  ]);

  const variantsByPrinting = new Map();
  for (const variant of variants) {
    if (!variantsByPrinting.has(variant.printingKey)) variantsByPrinting.set(variant.printingKey, []);
    variantsByPrinting.get(variant.printingKey).push(variant);
  }

  const cardsByOracle = new Map(cards.map((card) => [card.oracleKey, card]));
  const fallbackSetName = String(setDoc.setName || setName || "");
  const fallbackSetCode = String(setDoc.setCode || setCode || "");

  const output = [];

  for (const printing of printings) {
    const card = cardsByOracle.get(printing.oracleKey) || {};
    const printingVariants = variantsByPrinting.get(printing.printingKey) || [];

    // Keep all variants for the requested language to avoid collapsing base/parallel prints.
    // Fallback order: requested lang -> EN -> any available variant.
    let selectedVariants = printingVariants.filter((variant) => String(variant.language || "en").toLowerCase() === language);
    if (!selectedVariants.length) {
      selectedVariants = printingVariants.filter((variant) => String(variant.language || "en").toLowerCase() === "en");
    }
    if (!selectedVariants.length) {
      selectedVariants = printingVariants.length ? printingVariants : [{}];
    }

    if (gameKey === "onepiece" && selectedVariants.length > 1) {
      const indexedFamilies = new Set(
        selectedVariants
          .filter((variant) => isOnePieceIndexedArt(variant.artVersion))
          .map((variant) => onePieceArtFamily(variant.artVersion))
      );

      // If a pN-specific variant exists for a family (e.g. "parallel-p1"),
      // hide legacy non-indexed family rows (e.g. "parallel") that were
      // created before pN-aware variant keys.
      selectedVariants = selectedVariants.filter((variant) => {
        const artVersion = String(variant.artVersion || "").toLowerCase();
        if (isOnePieceIndexedArt(artVersion)) return true;
        if (!indexedFamilies.size) return true;
        return !indexedFamilies.has(onePieceArtFamily(artVersion));
      });

      // Hide stale base rows if they point at a parallel image that is already
      // represented by an indexed variant in the same printing/language.
      const indexedImages = new Set(
        selectedVariants
          .filter((variant) => isOnePieceIndexedArt(variant.artVersion))
          .map((variant) => String(variant.imageOverride?.normal || variant.imageOverride?.large || ""))
          .filter(Boolean)
      );
      selectedVariants = selectedVariants.filter((variant) => {
        const artVersion = String(variant.artVersion || "").toLowerCase();
        if (artVersion !== "v1") return true;
        const imageOverride = String(variant.imageOverride?.normal || variant.imageOverride?.large || "");
        if (!imageOverride) return true;
        if (!/_p\d+/i.test(imageOverride)) return true;
        return !indexedImages.has(imageOverride);
      });
    }

    // Compute the canonical printKey via the same identity resolver used by the
    // direct-API path so that variant grouping in the CardDetailsModal matches
    // regardless of which code path produced the card objects.
    const printingIdentity = getIdentity(game);
    const computedPrintKey = printingIdentity.printKey({
      setCode: String(printing.metadata?.appearanceSetCode || fallbackSetCode || ""),
      number: String(printing.number || ""),
      localId: String(printing.metadata?.localId || printing.metadata?.cardSetId || ""),
      typeLine: String(printing.metadata?.typeLine || card.cardType || ""),
    }) || String(printing.printingKey || "");

    for (const selectedVariant of selectedVariants) {
      const cardLanguage = String(selectedVariant.language || language || "en").toUpperCase();
      const imageOverride = selectedVariant.imageOverride?.normal || selectedVariant.imageOverride?.large || "";
      const localizedImage = getLocalizedText(card.imageUrls, cardLanguage.toLowerCase()) || getLocalizedText(card.imageUrls, "en");
      let imageUrl = String(imageOverride || printing.images?.normal || localizedImage || "");
      // One Piece base variants may have stale _p1 image data written before the
      // parallel-aware variant key fix. Strip the parallel suffix so base cards
      // always show their actual base art.
      if (gameKey === "onepiece" && String(selectedVariant.artVersion || "") === "v1" && imageUrl.includes("_p1")) {
        imageUrl = imageUrl.replace(/_p1(\.\w+)$/, "$1");
      }
      const localizedName = getLocalizedText(card.names, cardLanguage.toLowerCase()) || card.canonicalName || "";
      const localizedEffect = getLocalizedText(card.effects, cardLanguage.toLowerCase()) || "";
      const providerApiId = resolveCatalogProviderApiId({ card, printing });
      const apiIdBase = String(providerApiId || printing.printingKey || card.oracleKey || "");
      const variantTag = [selectedVariant.finish, selectedVariant.rarity, selectedVariant.edition, selectedVariant.artVersion]
        .map((value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
        .filter(Boolean)
        .join("-");
      const variantAwareApiId = selectedVariant.variantKey
        ? `${apiIdBase}@${cardLanguage}${variantTag ? `|${variantTag}` : ""}`
        : apiIdBase;
      const groupId = String(computedPrintKey || printing.printingKey || "").trim();

      const artVariantLabel = String(selectedVariant.artVariantLabel || "").trim();
      const variantSources = selectedVariant.price?.sources || {};
      let sourceMarket = null;
      let sourceCurrency = "";
      let sourceName = "";
      for (const [candidateSource, payload] of Object.entries(variantSources)) {
        const market = firstNumber(payload?.market, payload?.price, payload?.marketPrice);
        if (market === null) continue;
        sourceMarket = market;
        sourceCurrency = String(payload?.currency || "").toUpperCase();
        sourceName = String(candidateSource || "");
        break;
      }
      const statusMarket = firstNumber(selectedVariant.priceStatus?.market);
      const marketPrice = firstNumber(statusMarket, sourceMarket);
      const marketPriceCurrency = String(selectedVariant.priceStatus?.currency || sourceCurrency || "").toUpperCase();
      const marketPriceSource = String(selectedVariant.priceStatus?.source || sourceName || "");

      output.push({
        apiId: variantAwareApiId,
        cardId: variantAwareApiId,
        groupId,
        oracleId: String(card.oracleKey || ""),
        // Keep the public card name as the base name. Variant identity/labels
        // are carried by variantType/variantLabel, not by mutating name text.
        name: String(localizedName || ""),
        set: fallbackSetName,
        setCode: fallbackSetCode,
        game,
        language: cardLanguage,
        imageUrl,
        typeLine: String(printing.metadata?.typeLine || card.cardType || ""),
        rarity: String(selectedVariant.rarity || card.rarityHint || ""),
        number: String(printing.number || ""),
        description: String(localizedEffect || ""),
        marketPrice,
        marketPriceCurrency,
        marketPriceSource,
        cardmarketUrl: "",
        isReprint: Boolean(printing.metadata?.isReprint),
        appearanceSetCode: String(printing.metadata?.appearanceSetCode || fallbackSetCode || ""),
        originSetCode: String(printing.metadata?.originSetCode || ""),
        variantGroupKey: String(printing.metadata?.variantGroupKey || printing.printingKey || ""),
        variantType: String(selectedVariant.artVersion || "v1") === "v1" ? "base" : String(selectedVariant.artVersion || ""),
        variantLabel: String(selectedVariant.variantLabel || ""),
        artVariantLabel,
        printKey: computedPrintKey,
      });
    }
  }

  // Collapse exact duplicate rows only (same apiId).
  // Do not collapse by image/name/rarity surface keys here because that can hide
  // legitimate base prints or non-rare variants.
  const byApiId = new Map();
  for (const row of output) {
    const key = String(row.apiId || "");
    if (!key) continue;
    if (!byApiId.has(key)) byApiId.set(key, row);
  }
  const deduped = Array.from(byApiId.values());

  let finalRows = deduped;
  if (gameKey === "onepiece" && deduped.length) {
    const familyKeysWithIndexed = new Set();
    const indexedImageKeys = new Set();

    for (const row of deduped) {
      const variantType = String(row.variantType || "base").toLowerCase();
      const normalized = variantType === "base" ? "v1" : variantType;
      if (!isOnePieceIndexedArt(normalized)) continue;

      const family = onePieceArtFamily(normalized);
      const cardFamilyKey = [
        String(row.setCode || "").toLowerCase(),
        String(row.number || "").toLowerCase(),
        String(row.typeLine || "").toLowerCase(),
        String(row.language || "").toLowerCase(),
        family,
      ].join("|");
      familyKeysWithIndexed.add(cardFamilyKey);

      const image = String(row.imageUrl || "");
      if (image) {
        const cardImageKey = [
          String(row.setCode || "").toLowerCase(),
          String(row.number || "").toLowerCase(),
          String(row.typeLine || "").toLowerCase(),
          String(row.language || "").toLowerCase(),
          image,
        ].join("|");
        indexedImageKeys.add(cardImageKey);
      }
    }

    finalRows = deduped.filter((row) => {
      const variantType = String(row.variantType || "base").toLowerCase();
      const normalized = variantType === "base" ? "v1" : variantType;
      const family = onePieceArtFamily(normalized);
      const cardFamilyKey = [
        String(row.setCode || "").toLowerCase(),
        String(row.number || "").toLowerCase(),
        String(row.typeLine || "").toLowerCase(),
        String(row.language || "").toLowerCase(),
        family,
      ].join("|");

      // Drop legacy family variants (parallel/super/wanted without pN) when
      // pN-specific variants are available for the same family.
      if (normalized !== "v1" && !isOnePieceIndexedArt(normalized) && familyKeysWithIndexed.has(cardFamilyKey)) {
        return false;
      }

      return true;
    });
  }

  finalRows.sort((a, b) => {
    const numDiff = getCatalogSetSortNumber(a.number) - getCatalogSetSortNumber(b.number);
    if (numDiff !== 0) return numDiff;
    const exactNumDiff = String(a.number || "").localeCompare(String(b.number || ""));
    if (exactNumDiff !== 0) return exactNumDiff;
    return String(a.apiId || "").localeCompare(String(b.apiId || ""));
  });

  return finalRows;
}

async function loadCatalogSets({ game = "", lang = "EN" }) {
  const gameKey = toCatalogGameKey(game);
  const language = String(lang || "EN").toUpperCase();
  const sets = await CatalogSet.find({ game: gameKey }).sort({ setCode: 1, setName: 1 }).lean();
  const mapped = sets.map((setDoc) => ({
    id: String(setDoc.setCode || setDoc.setKey || ""),
    name: String(setDoc.setName || setDoc.setCode || setDoc.setKey || ""),
    code: String(setDoc.setCode || ""),
    iconUrl: String(setDoc.setLogo || ""),
    releaseDate: firstNonEmpty(
      formatReleaseDate(setDoc.releaseDate),
      gameKey === "onepiece"
        ? getOnePieceReleaseDate({ setCode: setDoc.setCode, setName: setDoc.setName })
        : ""
    ),
    totalCards: 0,
    language,
    game,
  }));
  return gameKey === "onepiece" ? sortOnePieceSets(mapped) : mapped;
}

// ── Cache ──────────────────────────────────────────────────────────────────────
const SEARCH_CACHE_TTL_MS    = 30 * 1000;
const SEARCH_CACHE_MAX_ENTRIES = 400;
const searchCardCache = new Map();

function getSearchCache(key) {
  const entry = searchCardCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) { searchCardCache.delete(key); return null; }
  return entry.value;
}

function setSearchCache(key, value) {
  searchCardCache.set(key, { value, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });
  if (searchCardCache.size > SEARCH_CACHE_MAX_ENTRIES) {
    const firstKey = searchCardCache.keys().next().value;
    if (firstKey) searchCardCache.delete(firstKey);
  }
}

// ── Utility helpers ────────────────────────────────────────────────────────────

const SCAN_FEEDBACK_FILE = path.join(__dirname, "../scan-feedback.jsonl");

async function appendScanFeedback(payload) {
  await fs.appendFile(SCAN_FEEDBACK_FILE, `${JSON.stringify(payload)}\n`, "utf8");
}

const firstNonEmpty = (...values) => {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return "";
};

const toNumberOrZero = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

function formatReleaseDate(value) {
  if (value === undefined || value === null) return "";
  const text = String(value).trim();
  if (!text) return "";

  const isoPrefix = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) return isoPrefix[1];

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text;
  return parsed.toISOString().slice(0, 10);
}

const toFiniteNumber = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const firstNumber = (...values) => {
  for (const value of values) {
    const parsed = toFiniteNumber(value);
    if (parsed !== null) return parsed;
  }
  return null;
};

function extractText(value, depth = 0) {
  if (depth > 4 || value === undefined || value === null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return value.map(item => extractText(item, depth + 1)).filter(Boolean).join(" ").trim();
  if (typeof value === "object") {
    const preferredKeys = ["en", "EN", "english", "text", "description", "effect", "value", "oracle_text", "name"];
    for (const key of preferredKeys) {
      if (!(key in value)) continue;
      const extracted = extractText(value[key], depth + 1);
      if (extracted) return extracted;
    }
    for (const nested of Object.values(value)) {
      const extracted = extractText(nested, depth + 1);
      if (extracted) return extracted;
    }
  }
  return "";
}

function extractMarketPrice(raw = {}, game = "") {
  if (game === "MTG") {
    const usd = firstNumber(raw.prices?.usd, raw.prices?.usd_foil, raw.prices?.usd_etched);
    if (usd !== null) return { price: usd, currency: "USD", source: "TCGplayer" };
    const eur = firstNumber(raw.prices?.eur, raw.prices?.eur_foil);
    if (eur !== null) return { price: eur, currency: "EUR", source: "Cardmarket" };
  }
  if (game === "Pokémon") {
    const cardmarket = firstNumber(raw.cardmarket?.prices?.trendPrice, raw.cardmarket?.prices?.averageSellPrice);
    if (cardmarket !== null) return { price: cardmarket, currency: "EUR", source: "Cardmarket" };
    const tcgMarket = firstNumber(
      raw.tcgplayer?.prices?.holofoil?.market, raw.tcgplayer?.prices?.normal?.market,
      raw.tcgplayer?.prices?.reverseHolofoil?.market, raw.tcgplayer?.prices?.firstEditionHolofoil?.market,
      raw.tcgplayer?.prices?.firstEditionNormal?.market, raw.tcgplayer?.prices?.unlimitedHolofoil?.market,
      raw.tcgplayer?.prices?.unlimitedNormal?.market
    );
    if (tcgMarket !== null) return { price: tcgMarket, currency: "USD", source: "TCGplayer" };
  }
  if (game === "Yu-Gi-Oh!") {
    const cp = raw.card_prices?.[0] || {};
    const tcg = firstNumber(cp.tcgplayer_price);
    if (tcg !== null) return { price: tcg, currency: "USD", source: "TCGplayer" };
    const cardmarket = firstNumber(cp.cardmarket_price);
    if (cardmarket !== null) return { price: cardmarket, currency: "EUR", source: "Cardmarket" };
  }
  const generic = firstNumber(raw.market_price, raw.marketPrice, raw.price, raw.prices?.market, raw.prices?.usd, raw.prices?.eur);
  if (generic !== null) return { price: generic, currency: raw.prices?.eur ? "EUR" : "USD", source: game || "unknown" };
  return { price: null, currency: "", source: "" };
}

const cmSlug = (s) =>
  String(s || "")
    .replace(/\(\d+\)/g, "")
    .replace(/['.!?,]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const CM_GAME_PATH = {
  MTG: "Magic", "Pokémon": "Pokemon", "Yu-Gi-Oh!": "YuGiOh",
  Lorcana: "Lorcana", Riftbound: "Riftbound", "One Piece": "OnePiece",
};

const buildCardmarketUrl = (game, setName, cardName) => {
  const gamePath = CM_GAME_PATH[game];
  if (!gamePath || !setName || !cardName) return "";
  return `https://www.cardmarket.com/en/${gamePath}/Products/Singles/${cmSlug(setName)}/${cmSlug(cardName)}`;
};

const buildRiftboundCardmarketUrl = (c) => {
  const setName  = String(c.set?.label || "").trim();
  const rawName  = String(c.name || "").trim();
  if (!setName || !rawName) return "";
  const rarity = String(c.classification?.rarity || "").trim();
  const meta   = c.metadata || {};
  const cardName = rawName.replace(/\s*\((alternate art|overnumbered|showcase|signature)\)\s*/gi, "").trim();
  const setSlug  = cmSlug(setName);
  const cardSlug = cmSlug(cardName);
  const base     = `https://www.cardmarket.com/en/Riftbound/Products/Singles/${setSlug}/${cardSlug}`;
  if (meta.overnumbered)                           return `${base}-V2-Overnumbered`;
  if (meta.alternate_art || rarity === "Showcase") return `${base}-V2-Showcase`;
  if (meta.signature)                              return `${base}-V2-Signature`;
  if (rarity && rarity !== "Promo")                return `${base}-V1-${rarity}`;
  return base;
};

const buildOptcgCardmarketUrl = (c) => {
  const setName   = String(c.set_name || c.setName || c.set || "").trim();
  const rawName   = String(c.card_name || c.name || "").trim();
  const cardSetId = String(c.card_set_id || "").trim();
  if (!setName || !rawName || !cardSetId) return "";
  const lang = String(c.language || c.lang || c.locale || "en").toLowerCase();
  const isEN = lang === "en" || lang === "english" || lang === "";

  // Determine set number for the OP-prefix sets (e.g. "OP14-045" → 14).
  // For OP14+, Cardmarket dropped the card-set-id from the slug.
  const opSetNumMatch = cardSetId.match(/^OP(\d+)-/i);
  const opSetNum = opSetNumMatch ? parseInt(opSetNumMatch[1], 10) : 0;
  const useShortSlug = opSetNum >= 14;

  let version = "V1";
  if (/\(alternate art\)|\(parallel art\)|\(parallel\)/i.test(rawName)) version = "V2";
  else if (/\(red super alternate art\)/i.test(rawName))                 version = isEN ? "V6" : "V4";
  else if (/\(wanted\)/i.test(rawName))                                  version = isEN ? "V3" : "V5";
  else if (/\(manga\)/i.test(rawName))                                   version = "V3";

  const cardName = rawName
    .replace(/\s*\((alternate art|parallel art|parallel|red super alternate art|wanted|manga)\)\s*/gi, "")
    .trim();

  const cardSlug = cmSlug(cardName);
  const setSlug  = cmSlug(setName);
  if (useShortSlug) {
    return `https://www.cardmarket.com/en/OnePiece/Products/Singles/${setSlug}/${cardSlug}-${version}`;
  }
  return `https://www.cardmarket.com/en/OnePiece/Products/Singles/${setSlug}/${cardSlug}-${cardSetId}-${version}`;
};

function normalizeCardPriceName(value = "") {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function slugifyCardPriceVariant(value = "") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildCardPriceVariantName(variant = {}, existing = {}) {
  const compactLabel = String(variant.variantLabel || "").replace(/^[A-Z]{2}\s+/, "").trim();
  const base =
    slugifyCardPriceVariant(
      compactLabel
      || variant.artVariantLabel
      || variant.finish
      || variant.variantKey
      || "normal"
    )
    || "normal";

  if (!existing[base]) return base;

  const disambiguator = slugifyCardPriceVariant(
    variant.printingNumber
    || variant.localId
    || variant.cardSetId
    || variant.printingKey
    || ""
  );
  if (disambiguator) {
    const candidate = `${base}-${disambiguator}`;
    if (!existing[candidate]) return candidate;
  }

  let index = 2;
  let key = `${base}-${index}`;
  while (existing[key]) {
    index += 1;
    key = `${base}-${index}`;
  }
  return key;
}

function normalizePriceFields(raw = {}) {
  const out = {};
  for (const [key, value] of Object.entries(raw || {})) {
    const parsed = toFiniteNumber(value);
    if (parsed !== null) out[key] = parsed;
  }
  return out;
}

function assignLatestTimestamp(currentValue, nextValue) {
  const currentTime = currentValue ? new Date(currentValue).getTime() : 0;
  const nextTime = nextValue ? new Date(nextValue).getTime() : 0;
  return nextTime > currentTime ? nextValue : currentValue;
}

function buildCardPriceHistorySource(variants = []) {
  const history = { variants: {}, currency: "", updatedAt: null };

  for (const variant of variants) {
    const rawHistory = Array.isArray(variant.priceHistory) ? variant.priceHistory : [];
    const points = rawHistory
      .map((entry) => {
        const market = toFiniteNumber(entry?.market);
        const recordedAt = entry?.recordedAt ? new Date(entry.recordedAt).toISOString() : "";
        if (market === null || !recordedAt) return null;
        return { recordedAt, market };
      })
      .filter(Boolean)
      .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime())
      .slice(-100);

    if (points.length < 2) continue;

    const variantName = buildCardPriceVariantName(variant, history.variants);
    history.variants[variantName] = points;

    const latestEntry = rawHistory
      .map((entry) => ({
        currency: String(entry?.currency || "").toUpperCase(),
        recordedAt: entry?.recordedAt ? new Date(entry.recordedAt).toISOString() : "",
      }))
      .filter((entry) => entry.recordedAt)
      .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())[0];

    if (latestEntry?.currency && !history.currency) history.currency = latestEntry.currency;
    history.updatedAt = assignLatestTimestamp(history.updatedAt, latestEntry?.recordedAt || points[points.length - 1]?.recordedAt || null);
  }

  return Object.keys(history.variants).length ? history : null;
}

function buildCardPriceSnapshotSources(variants = []) {
  const sources = {};

  for (const variant of variants) {
    const sourcePayloads = variant?.price?.sources;
    if (!sourcePayloads || typeof sourcePayloads !== "object") continue;

    for (const [sourceName, payload] of Object.entries(sourcePayloads)) {
      if (!payload || typeof payload !== "object") continue;

      const numericFields = normalizePriceFields(payload);
      if (!Object.keys(numericFields).length) continue;

      if (!sources[sourceName]) {
        sources[sourceName] = { variants: {}, currency: "", updatedAt: null };
      }

      const variantName = buildCardPriceVariantName(variant, sources[sourceName].variants);
      sources[sourceName].variants[variantName] = numericFields;

      const currency = String(payload.currency || "").toUpperCase();
      if (currency && !sources[sourceName].currency) sources[sourceName].currency = currency;
      sources[sourceName].updatedAt = assignLatestTimestamp(
        sources[sourceName].updatedAt,
        payload.updatedAt ? new Date(payload.updatedAt).toISOString() : variant?.price?.updatedAt ? new Date(variant.price.updatedAt).toISOString() : null
      );
    }
  }

  return Object.fromEntries(
    Object.entries(sources).filter(([, value]) => Object.keys(value.variants || {}).length)
  );
}

async function loadCardPriceVariants({ game = "", name = "", apiId = "", setCode = "" } = {}) {
  const gameKey = toCatalogGameKey(game);
  const fullApiId = String(apiId || "").trim();
  const cleanApiId = fullApiId.split("@")[0].trim();
  const cleanName = String(name || "").trim();
  const cleanSetCode = String(setCode || "").trim();

  let printings = [];

  if (cleanApiId) {
    printings = await CatalogPrinting.find({
      game: gameKey,
      $or: [
        { printingKey: cleanApiId },
        { "providerPrintIds.externalId": cleanApiId },
        { "providerPrintIds.apiId": cleanApiId },
        { "providerPrintIds.scryfallId": cleanApiId },
        { "providerPrintIds.cardId": cleanApiId },
        { "providerPrintIds.optcgCardId": cleanApiId },
      ],
    }, {
      printingKey: 1,
      oracleKey: 1,
    }).lean();
  }

  if (!printings.length && cleanName && cleanSetCode) {
    const setDoc = await CatalogSet.findOne({
      game: gameKey,
      $or: [
        { setCode: cleanSetCode },
        { setCode: cleanSetCode.toUpperCase() },
        { setCode: cleanSetCode.toLowerCase() },
        { setKey: `${gameKey}:${cleanSetCode.toLowerCase()}` },
      ],
    }, {
      setKey: 1,
    }).lean();

    if (!setDoc?.setKey) return [];

    const normalizedName = normalizeCardPriceName(cleanName);
    const nameRegex = new RegExp(`^${escapeRegex(cleanName)}$`, "i");
    const alias = cleanName.replace(/\s+/g, ".");

    const cards = await CatalogCard.find({
      game: gameKey,
      $or: [
        { normalizedName },
        { canonicalName: nameRegex },
        { aliases: alias },
      ],
    }, {
      oracleKey: 1,
    }).lean();

    const oracleKeys = Array.from(new Set(cards.map((card) => String(card.oracleKey || "")).filter(Boolean)));
    if (!oracleKeys.length) return [];

    printings = await CatalogPrinting.find({
      game: gameKey,
      setKey: setDoc.setKey,
      oracleKey: { $in: oracleKeys },
    }, {
      printingKey: 1,
    }).lean();
  }

  const printingKeys = Array.from(new Set(printings.map((printing) => String(printing.printingKey || "")).filter(Boolean)));
  if (!printingKeys.length) return [];

  const printingByKey = new Map(
    printings.map((printing) => [String(printing.printingKey || ""), printing])
  );

  const variants = await CatalogVariant.find({
    printingKey: { $in: printingKeys },
  }, {
    variantKey: 1,
    variantLabel: 1,
    artVariantLabel: 1,
    finish: 1,
    language: 1,
    edition: 1,
    artVersion: 1,
    printingKey: 1,
    providerVariantIds: 1,
    price: 1,
    priceStatus: 1,
    priceHistory: 1,
    displayOrder: 1,
  }).sort({
    displayOrder: 1,
    language: 1,
    finish: 1,
    edition: 1,
    artVersion: 1,
  }).lean();

  const hydratedVariants = variants.map((variant) => {
    const printing = printingByKey.get(String(variant.printingKey || "")) || {};
    const providerApiId = String(
      printing.providerPrintIds?.optcgCardId
      || printing.providerPrintIds?.externalId
      || printing.providerPrintIds?.apiId
      || printing.providerPrintIds?.scryfallId
      || printing.providerPrintIds?.cardId
      || printing.printingKey
      || ""
    ).trim();
    const cardLanguage = String(variant.language || "en").toUpperCase();
    const variantTag = [variant.finish, variant.rarity, variant.edition, variant.artVersion]
      .map((value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
      .filter(Boolean)
      .join("-");
    const publicApiId = variant.variantKey
      ? `${providerApiId}@${cardLanguage}${variantTag ? `|${variantTag}` : ""}`
      : providerApiId;

    return {
      ...variant,
      publicApiId,
      printingNumber: String(printing.number || printing.metadata?.localId || "").trim(),
      localId: String(printing.metadata?.localId || "").trim(),
      cardSetId: String(printing.metadata?.cardSetId || "").trim(),
    };
  });

  if (fullApiId.includes("@")) {
    const exactMatch = hydratedVariants.filter((variant) => String(variant.publicApiId || "") === fullApiId);
    if (exactMatch.length) return exactMatch;
  }

  return hydratedVariants;
}

const getTcgdexLocale = (value) => {
  const n = String(value || "EN").toUpperCase();
  if (n === "JP") return "ja";
  if (n === "KO") return "ko";
  if (n === "ZH") return "zh-tw";
  if (n === "FR") return "fr";
  if (n === "DE") return "de";
  if (n === "IT") return "it";
  if (n === "ES") return "es";
  if (n === "PT") return "pt";
  return "en";
};

const getScryfallLang = (value) => {
  const n = String(value || "EN").toUpperCase();
  if (n === "JP") return "ja";
  if (n === "KO") return "ko";
  if (n === "ZH") return "zhs";
  if (n === "FR") return "fr";
  if (n === "DE") return "de";
  if (n === "IT") return "it";
  if (n === "ES") return "es";
  if (n === "PT") return "pt";
  return "en";
};

async function enrichPokemonSetReleaseDates(sets = [], lang = "EN") {
  const input = Array.isArray(sets) ? sets : [];
  if (!input.length) return input;

  const missing = input.some((set) => !String(set?.releaseDate || "").trim());
  if (!missing) return input;

  const locale = getTcgdexLocale(lang);
  let response = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/`);
  if (!response.ok && locale !== "en") {
    response = await fetch("https://api.tcgdex.net/v2/en/sets/");
  }
  if (!response.ok) return input;

  const providerSets = await response.json();
  const releaseDateByCode = new Map(
    (Array.isArray(providerSets) ? providerSets : [])
      .map((set) => [String(set?.id || "").trim().toLowerCase(), formatReleaseDate(set?.releaseDate)])
      .filter(([code, releaseDate]) => code && releaseDate)
  );

  const missingCodes = Array.from(new Set(
    input
      .filter((set) => !formatReleaseDate(set?.releaseDate))
      .map((set) => String(set?.code || set?.id || "").trim().toLowerCase())
      .filter(Boolean)
  ));

  for (const code of missingCodes) {
    if (releaseDateByCode.get(code)) continue;

    let detailResponse = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/${encodeURIComponent(code)}`);
    if (!detailResponse.ok && locale !== "en") {
      detailResponse = await fetch(`https://api.tcgdex.net/v2/en/sets/${encodeURIComponent(code)}`);
    }
    if (!detailResponse.ok) continue;

    const detail = await detailResponse.json();
    const detailDate = formatReleaseDate(detail?.releaseDate);
    if (detailDate) releaseDateByCode.set(code, detailDate);
  }

  return input.map((set) => {
    const existingDate = formatReleaseDate(set?.releaseDate);
    if (existingDate) return { ...set, releaseDate: existingDate };
    const code = String(set?.code || set?.id || "").trim().toLowerCase();
    const fallbackDate = releaseDateByCode.get(code) || "";
    return fallbackDate ? { ...set, releaseDate: fallbackDate } : set;
  });
}

// ── Normalization ──────────────────────────────────────────────────────────────

const normalizeSetItem = (raw, game, language = "EN") => {
  const id   = firstNonEmpty(raw.id, raw.set_id, raw.Set_ID, raw.code, raw.setCode, raw.set_num, raw.set_name, raw.name, raw.Name);
  const name = firstNonEmpty(raw.name, raw.Name, raw.set_name, raw.setName, raw.label, id);
  const code = firstNonEmpty(raw.code, raw.set_code, raw.setCode, raw.set_id, raw.Set_ID, raw.id, id);
  const iconUrl = firstNonEmpty(raw.iconUrl, raw.icon_svg_uri, raw.icon_png, raw.set_image, raw.logo ? `${raw.logo}.webp` : "", raw.image_url, raw.imageUrl);
  return {
    id, name, code, iconUrl,
    releaseDate: formatReleaseDate(firstNonEmpty(raw.releaseDate, raw.released_at, raw.release_date, raw.Release_Date, raw.tcg_date, raw.published_on)),
    totalCards: toNumberOrZero(raw.totalCards ?? raw.card_count ?? raw.num_of_cards ?? raw.Cards ?? raw.cardCount?.total),
    language: String(language || "EN").toUpperCase(),
    game,
  };
};

function normalizeTcgdexImageUrl(rawImage) {
  const image = String(rawImage || "").trim();
  if (!image) return "";
  if (image.includes("{quality}.{extension}")) return image.replace("{quality}.{extension}", "high.png");
  if (/\/high\.(png|webp|jpg|jpeg)$/i.test(image)) return image;
  return `${image}/high.png`;
}

const normalizeCardItem = (raw, game, language = "EN", fallback = {}) => {
  const onePieceMeta = game === "One Piece" ? parseOnePieceCard(raw) : null;
  const apiId    = firstNonEmpty(raw.apiId, raw.id, raw.card_id, raw.card_set_id, raw.uuid, raw.uid);
  const name     = firstNonEmpty(raw.name, raw.card_name, raw.title, raw.Name);
  const set      = firstNonEmpty(raw.set, raw.set_name, raw.setName, raw.Set_Name, raw.series, fallback.setName);
  const setCode  = firstNonEmpty(raw.setCode, raw.set_code, raw.set_id, raw.setId, raw.Set_ID, fallback.setCode);
  const number   = firstNonEmpty(raw.number, raw.collector_number, raw.collectorNumber, raw.localId, raw.card_number, raw.card_set_id);
  const imageUrl = firstNonEmpty(
    raw.imageUrl, raw.image_url, raw.image, raw.Image, raw.card_image,
    raw.image_uris?.normal, raw.card_faces?.[0]?.image_uris?.normal,
    raw.card_images?.[0]?.image_url_small, raw.card_images?.[0]?.image_url,
    raw.images?.large, raw.images?.small, raw.media?.image_url,
    normalizeTcgdexImageUrl(raw.image)
  );
  const typeLine  = firstNonEmpty(raw.typeLine, raw.type_line, raw.card_type, raw.type, raw.Type, Array.isArray(raw.types) ? raw.types.join(" / ") : "");
  const rarity    = firstNonEmpty(raw.rarity, raw.set_rarity, raw.Rarity);
  const requestedLanguage = String(fallback.requestedLanguage || language || "EN").toUpperCase();
  const imageLanguage     = String(fallback.imageLanguage     || language || "EN").toUpperCase();
  const market    = extractMarketPrice(raw, game);
  const computedPrintKey = firstNonEmpty(raw.printKey, getIdentity(game).printKey(raw, { enAnchor: raw._enAnchor }));
  const normalizedApiId = apiId || `${game}-${setCode || set}-${name}`;
  const apiBase = String(normalizedApiId).split("@")[0].split("|")[0];
  const cardId = firstNonEmpty(raw.cardId, normalizedApiId);
  const groupId = firstNonEmpty(raw.groupId, computedPrintKey, raw.variantGroupKey, apiBase, `${game}:${setCode || set}:${number || name}`);
  const description = firstNonEmpty(
    extractText(raw.description), extractText(raw.desc), extractText(raw.text),
    extractText(raw.effect), extractText(raw.oracle_text), extractText(raw.flavorText),
    extractText(raw.flavor_text), extractText(raw.card_faces?.[0]?.oracle_text),
    extractText(raw.card_faces?.[0]?.text), extractText(raw.rules), extractText(raw.rule_text),
    extractText(raw.abilitiesText), extractText(raw.abilities), extractText(raw.attacks),
    extractText(raw.card_effect)
  );
  return {
    apiId: normalizedApiId,
    cardId,
    groupId,
    oracleId:    firstNonEmpty(raw.oracleId, raw.oracle_id) || "",
    englishName: firstNonEmpty(raw.englishName, raw.english_name) || "",
    name, set, setCode, game,
    language: String(language || "EN").toUpperCase(),
    imageUrl, typeLine, rarity, number, description,
    marketPrice: market.price, marketPriceCurrency: market.currency, marketPriceSource: market.source,
    cardmarketUrl: firstNonEmpty(raw.cardmarket?.url, raw.cardmarketUrl) || "",
    imageLanguage,
    imageFallbackUsed: !!imageUrl && requestedLanguage !== "EN" && imageLanguage !== requestedLanguage,
    imageFallbackLabel: requestedLanguage !== imageLanguage ? `${requestedLanguage} -> ${imageLanguage}` : "",
    isReprint: Boolean(raw.isReprint || onePieceMeta?.is_reprint),
    appearanceSetCode: firstNonEmpty(raw.appearanceSetCode, raw.set_id, raw.setId, setCode),
    originSetCode: firstNonEmpty(raw.originSetCode, onePieceMeta?.origin_set_code),
    variantGroupKey: firstNonEmpty(raw.variantGroupKey, onePieceMeta?.variant_group_key),
    variantType: firstNonEmpty(raw.variantType, onePieceMeta?.variant_type, "base"),
    printKey: computedPrintKey,
  };
};

const normalizeYgoPrinting = (card, requestedSetRef = "") => {
  const ref = String(requestedSetRef || "").trim().toLowerCase();
  const printings = Array.isArray(card?.card_sets) ? card.card_sets : [];
  if (!printings.length) return null;
  const exact = printings.find(item => {
    const setName = String(item?.set_name || "").trim().toLowerCase();
    const setCode = String(item?.set_code || "").trim().toLowerCase();
    return !!ref && (setName === ref || setCode === ref);
  });
  return exact || printings[0];
};

// ── Scoring helpers ────────────────────────────────────────────────────────────

const stripDiacritics = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "");

function normalizeScoreText(value = "") {
  return stripDiacritics(value).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

function compactScoreText(value = "") {
  return stripDiacritics(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function tokenSimilarity(a = "", b = "") {
  const na = normalizeScoreText(a);
  const nb = normalizeScoreText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.92;
  const sa = new Set(na.split(" ").filter(Boolean));
  const sb = new Set(nb.split(" ").filter(Boolean));
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const token of sa) if (sb.has(token)) inter += 1;
  return inter / Math.max(sa.size, sb.size);
}

function scoreCandidate(card, { queries = [], hints = { setCodes: [], numbers: [] }, game = "MTG" } = {}) {
  const name    = String(card?.name || "");
  const setCode = String(card?.setCode || "").toLowerCase();
  const number  = String(card?.number || "").toLowerCase().replace(/\s+/g, "");

  let nameScore = 0;
  for (const q of queries) nameScore = Math.max(nameScore, tokenSimilarity(name, q));

  let bonus = 0;
  const reason = [];

  if (game === "Pokémon") {
    if (hints.setCodes?.some(v => String(v).toLowerCase() === setCode)) { bonus += 0.18; reason.push("set"); }
    if (hints.numbers?.some(v => {
      const vv = String(v).toLowerCase();
      if (vv === number) return true;
      const left = vv.split("/")[0] || "";
      return !!left && left === number;
    })) { bonus += 0.24; reason.push("number"); }
  }

  const confidence = Math.max(0.01, Math.min(0.99, (nameScore * 0.78) + bonus));
  return { confidence, confidencePct: Math.round(confidence * 100), confidenceReason: reason.join("+") || "name" };
}

function scoreSearchCardResult(card, query = "") {
  const q = String(query || "").trim();
  if (!q) return 0;
  const qNorm    = normalizeScoreText(q);
  const qCompact = compactScoreText(q);
  const cardName    = String(card?.name || "");
  const englishName = String(card?.englishName || "");
  const setName     = String(card?.set  || "");
  const setCode     = String(card?.setCode || "");
  const combined     = `${cardName} ${englishName} ${setName} ${setCode}`.trim();
  const combinedNorm = normalizeScoreText(combined);
  const combinedCompact = compactScoreText(combined);

  let score = 0;
  score = Math.max(score, tokenSimilarity(cardName, q) * 1.0);
  if (englishName) score = Math.max(score, tokenSimilarity(englishName, q) * 1.0);
  score = Math.max(score, tokenSimilarity(setName, q) * 0.92);
  score = Math.max(score, tokenSimilarity(combined, q) * 1.08);
  if (combinedNorm.includes(qNorm)) score += 0.18;
  if (normalizeScoreText(cardName).startsWith(qNorm)) score += 0.12;
  if (englishName && normalizeScoreText(englishName).startsWith(qNorm)) score += 0.12;

  const qTokens = qNorm.split(" ").filter(Boolean);
  if (qTokens.length) {
    const overlap = qTokens.filter(t => combinedNorm.includes(t)).length;
    score += (overlap / qTokens.length) * 0.25;
    const compactTokens = qTokens.map(t => compactScoreText(t)).filter(Boolean);
    if (compactTokens.length) {
      const compactOverlap = compactTokens.filter(t => combinedCompact.includes(t)).length;
      score += (compactOverlap / compactTokens.length) * 0.2;
    }
  }
  if (qCompact && combinedCompact.includes(qCompact)) score += 0.14;
  return score;
}

function isStrongSearchCardMatch(card, query = "", score = 0) {
  const qNorm = normalizeScoreText(query);
  const qCompact = compactScoreText(query);
  if (!qNorm) return false;
  const nameNorm = normalizeScoreText(card?.name || "");
  const englishNameNorm = normalizeScoreText(card?.englishName || "");
  const setNorm  = normalizeScoreText(card?.set  || "");
  const setCodeNorm = normalizeScoreText(card?.setCode || "");
  const combinedNorm = `${nameNorm} ${englishNameNorm} ${setNorm} ${setCodeNorm}`.trim();
  const combinedCompact = compactScoreText(`${card?.name || ""} ${card?.englishName || ""} ${card?.set || ""} ${card?.setCode || ""}`);
  if (nameNorm.includes(qNorm) || englishNameNorm.includes(qNorm) || setNorm.includes(qNorm) || setCodeNorm === qNorm || (qCompact && combinedCompact.includes(qCompact))) return true;
  const tokens = qNorm.split(" ").filter(t => t.length >= 2);
  const nameOverlap = tokens.filter(t => nameNorm.includes(t) || englishNameNorm.includes(t)).length;
  const combinedOverlap = tokens.filter(t => combinedNorm.includes(t)).length;
  const compactTokens = tokens.map(t => compactScoreText(t)).filter(Boolean);
  const compactOverlap = compactTokens.filter(t => combinedCompact.includes(t)).length;
  if (tokens.length >= 2) {
    if (nameOverlap === 0) return false;
    if ((combinedOverlap >= 2 || compactOverlap >= 2) && score >= 0.28) return true;
    return score >= 0.68 && nameOverlap >= 1;
  }
  if (tokens.length === 1 && combinedOverlap >= 1 && score >= 0.42) return true;
  return score >= 0.55;
}

// ── Scan helpers ───────────────────────────────────────────────────────────────

const ANTHROPIC_MODEL   = process.env.ANTHROPIC_SCAN_MODEL || "claude-opus-4-5";
const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const VISION_PROMPT  = [
  "You are an expert trading card identifier.",
  "The image may contain one or more TCG cards (Magic: The Gathering, Pokémon, Yu-Gi-Oh!, Lorcana, Riftbound, One Piece, etc.).",
  "Cards may be in ANY language (English, Japanese, Korean, Chinese, French, German, Spanish, Italian, Portuguese, etc.).",
  "Set codes (e.g. OP01-001, ST04-003, PH-001) are always printed in Latin characters regardless of language — prioritise finding them.",
  "",
  "Identify EVERY card that is at least partially visible. Return ONLY a valid JSON array (no prose, no markdown fences).",
  "Each element must be an object with the shape:",
  '{"name":"<card name in English if known, else as printed>","code":"<set code like OP01-001 or empty string>","game":"<One Piece|MTG|Pokémon|Yu-Gi-Oh!|Lorcana|Riftbound|Other>","language":"<EN|JP|KO|ZH|FR|DE|ES|IT|PT|Other>","confidence":"<high|medium|low>"}',
  "",
  "If you can only read one field, still include the object with empty strings for missing fields. Never omit the JSON array wrapper.",
].join("\n");

function detectImageMediaType(buffer, fallback) {
  if (!buffer || buffer.length < 4) return fallback || "image/jpeg";
  const [b0, b1, b2, b3] = [buffer[0], buffer[1], buffer[2], buffer[3]];
  if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) return "image/png";
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) return "image/jpeg";
  if (b0 === 0x47 && b1 === 0x49 && b2 === 0x46) return "image/gif";
  if (buffer.length >= 12 && buffer.slice(0, 4).toString() === "RIFF" && buffer.slice(8, 12).toString() === "WEBP") return "image/webp";
  const mt = String(fallback || "").toLowerCase();
  if (mt.startsWith("image/")) return mt;
  return "image/jpeg";
}

function parseVisionExtractions(text) {
  if (!text) return [];
  let trimmed = String(text).trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  const arrayStart = trimmed.indexOf("[");
  const arrayEnd   = trimmed.lastIndexOf("]");
  if (arrayStart !== -1 && arrayEnd > arrayStart) {
    try {
      const arr = JSON.parse(trimmed.slice(arrayStart, arrayEnd + 1));
      if (Array.isArray(arr)) return arr.map(normalizeExtraction).filter(Boolean);
    } catch {}
  }
  const recovered = [];
  const re = /\{[^{}]*\}/g;
  let match;
  while ((match = re.exec(trimmed))) {
    try {
      const norm = normalizeExtraction(JSON.parse(match[0]));
      if (norm) recovered.push(norm);
    } catch {}
  }
  return recovered;
}

function normalizeExtraction(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim();
  const code = String(raw.code || raw.setCode || "").trim();
  if (!name && !code) return null;
  return {
    name, code,
    game:       String(raw.game       || "").trim(),
    language:   String(raw.language   || "").trim().toUpperCase(),
    confidence: String(raw.confidence || "").trim().toLowerCase(),
  };
}

function normalizeGameName(value) {
  const g = String(value || "").trim().toLowerCase();
  if (!g) return "";
  if (g.includes("one piece") || g === "optcg") return "One Piece";
  if (g.includes("pokemon") || g.includes("pokémon")) return "Pokémon";
  if (g.includes("yu-gi") || g.includes("yugioh")) return "Yu-Gi-Oh!";
  if (g.includes("magic") || g === "mtg") return "MTG";
  if (g.includes("lorcana")) return "Lorcana";
  if (g.includes("riftbound")) return "Riftbound";
  return "";
}

function buildVisionQueries(extracted) {
  const queries = [];
  const seen = new Set();
  const push = (q) => {
    const v = String(q || "").trim();
    if (!v) return;
    const key = v.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queries.push(v);
  };
  if (extracted?.code) push(extracted.code);
  if (extracted?.name) push(extracted.name);
  if (extracted?.name && extracted?.code) push(`${extracted.name} ${extracted.code}`);
  return queries;
}

function scoreVisionCandidate(card, extracted) {
  const cardName = String(card?.name || "").toLowerCase();
  const cardCode = String(card?.setCode || card?.collectorNumber || card?.apiId || "").toLowerCase();
  const exName = String(extracted?.name || "").toLowerCase();
  const exCode = String(extracted?.code || "").toLowerCase();
  let score = 0;
  if (exCode && cardCode.includes(exCode)) score += 0.65;
  else if (exCode && cardCode && cardCode.replace(/[^a-z0-9]/g, "").includes(exCode.replace(/[^a-z0-9]/g, ""))) score += 0.5;
  if (exName && cardName === exName) score += 0.45;
  else if (exName && cardName.includes(exName)) score += 0.3;
  else if (exName) {
    const tokens = exName.split(/\s+/).filter(Boolean);
    const hits = tokens.filter(t => cardName.includes(t)).length;
    if (tokens.length) score += 0.25 * (hits / tokens.length);
  }
  const preferredGame = normalizeGameName(extracted?.game);
  if (preferredGame && card?.game === preferredGame) score += 0.1;
  score = Math.max(0, Math.min(1, score));
  return { confidence: score, confidencePct: Math.round(score * 100) };
}

async function extractCardsWithAnthropic({ apiKey, base64Image, mediaType, hintedGame }) {
  const hintLine = hintedGame ? `\nHint: the user expects the game "${hintedGame}" — use this only as a tiebreaker.` : "";
  const payload = {
    model: ANTHROPIC_MODEL,
    max_tokens: 4096,
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: mediaType, data: base64Image } },
        { type: "text", text: VISION_PROMPT + hintLine },
      ],
    }],
  };
  const res = await fetch(ANTHROPIC_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 429) throw new Error("Scanner is temporarily rate-limited. Please wait a moment and try again.");
    if (res.status === 401 || res.status === 403) throw new Error("Anthropic API key is invalid or expired. Please update ANTHROPIC_API_KEY in .env.");
    throw new Error(`Anthropic API ${res.status}: ${body.slice(0, 300)}`);
  }
  const data = await res.json();
  const text = data?.content?.filter(b => b.type === "text").map(b => b.text).join("\n") || "";
  return parseVisionExtractions(text);
}

function extractScanQueries(ocrText = "") {
  const STOP_WORDS = new Set([
    "the","and","for","card","cards","deck","your","with","from","this","that",
    "damage","attack","turn","when","you","target","creature","player","opponent",
  ]);
  const lines = String(ocrText || "").split(/\r?\n/).map(line => line.replace(/[^\p{L}\p{N}'\- /]+/gu, " ").trim()).filter(Boolean);
  const candidates = lines
    .map(line => {
      const words = line.split(/\s+/).filter(Boolean);
      const usefulWords = words.filter(w => { const lw = w.toLowerCase(); return lw.length > 1 && !STOP_WORDS.has(lw); });
      const cleaned = usefulWords.join(" ").trim();
      const alphaChars = (cleaned.match(/\p{L}/gu) || []).length;
      const digitChars = (cleaned.match(/\p{N}/gu) || []).length;
      return { cleaned, score: alphaChars - digitChars * 0.35 };
    })
    .filter(item => item.cleaned.length >= 3)
    .sort((a, b) => b.score - a.score)
    .map(item => item.cleaned);
  return [...new Set(candidates)].slice(0, 6);
}

function extractPokemonHints(ocrText = "") {
  const text = String(ocrText || "").toLowerCase();
  const setCodeMatches = text.match(/\b([a-z]{2,5}\d[a-z0-9]{0,2})\b/g) || [];
  const numberMatches  = text.match(/\b(\d{1,3}\s*\/\s*\d{1,3})\b/g) || [];
  return {
    setCodes: [...new Set(setCodeMatches.map(v => v.replace(/\s+/g, "").trim()))].slice(0, 4),
    numbers:  [...new Set(numberMatches .map(v => v.replace(/\s+/g, "")))].slice(0, 6),
  };
}

async function resolvePokemonByHints({ setCodes = [], numbers = [], lang = "EN" }) {
  if (!setCodes.length || !numbers.length) return [];
  const locale = getTcgdexLocale(lang);
  const results = [];
  const seen = new Set();
  for (const setCode of setCodes) {
    let r = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/${encodeURIComponent(setCode)}`);
    let imageLanguage = String(lang || "EN").toUpperCase();
    if (!r.ok && locale !== "en") {
      r = await fetch(`https://api.tcgdex.net/v2/en/sets/${encodeURIComponent(setCode)}`);
      if (r.ok) imageLanguage = "EN";
    }
    if (!r.ok) continue;
    const data  = await r.json();
    const cards = Array.isArray(data?.cards) ? data.cards : [];
    for (const c of cards) {
      const normalized = normalizeCardItem({
        id: c.id, name: c.name, set: c.set?.name, setCode: c.set?.id,
        tcgplayer: c.tcgplayer, cardmarket: c.cardmarket,
        imageUrl: c.image ? `${c.image}/high.webp` : "",
        types: c.types, rarity: c.rarity, localId: c.localId,
        flavorText: c.flavorText, attacks: c.attacks,
      }, "Pokémon", imageLanguage, {
        setCode, setName: c.set?.name || "",
        requestedLanguage: String(lang || "EN").toUpperCase(), imageLanguage,
      });
      const cardNumber = String(normalized.number || "").replace(/\s+/g, "").toLowerCase();
      const fullNumber = numbers.some(v => cardNumber === v.toLowerCase());
      const partialNumber = numbers.some(v => {
        const leftSide = String(v).split("/")[0] || "";
        return leftSide && cardNumber === leftSide;
      });
      if (!fullNumber && !partialNumber) continue;
      const key = String(normalized.apiId || `${normalized.name}-${normalized.setCode}`);
      if (seen.has(key)) continue;
      seen.add(key);
      results.push(normalized);
      if (results.length >= 12) return results;
    }
  }
  return results;
}

async function searchCardsByGameFromCatalog(q, game = "MTG") {
  const gameKey = toCatalogGameKey(game);
  const normalized = normalizeScoreText(q);
  const compact = compactScoreText(q);
  if (!normalized) return [];

  const tokens = normalized.split(" ").filter(token => token.length >= 2).slice(0, 8);
  const regex = new RegExp(escapeRegex(normalized), "i");

  const cardQuery = {
    game: gameKey,
    $or: [
      { canonicalName: regex },
      { normalizedName: regex },
      ...(compact ? [{ aliases: { $elemMatch: { $regex: new RegExp(escapeRegex(compact), "i") } } }] : []),
      ...(tokens.length ? [{ searchTokens: { $in: tokens } }] : []),
    ],
  };

  const cardDocs = await CatalogCard.find(cardQuery).limit(80).lean();
  if (!cardDocs.length) return [];

  const cardsByOracle = new Map(cardDocs.map(card => [card.oracleKey, card]));
  const oracleKeys = Array.from(cardsByOracle.keys());
  const printings = await CatalogPrinting.find({ game: gameKey, oracleKey: { $in: oracleKeys } }).limit(500).lean();
  if (!printings.length) return [];

  const printingKeys = printings.map(printing => printing.printingKey).filter(Boolean);
  const setKeys = Array.from(new Set(printings.map(printing => printing.setKey).filter(Boolean)));
  const [variants, sets] = await Promise.all([
    CatalogVariant.find({ printingKey: { $in: printingKeys } }).limit(1200).lean(),
    CatalogSet.find({ setKey: { $in: setKeys } }).lean(),
  ]);

  const variantsByPrinting = new Map();
  for (const variant of variants) {
    if (!variantsByPrinting.has(variant.printingKey)) variantsByPrinting.set(variant.printingKey, []);
    variantsByPrinting.get(variant.printingKey).push(variant);
  }

  const setsByKey = new Map(sets.map(set => [set.setKey, set]));
  const out = [];

  for (const printing of printings) {
    const card = cardsByOracle.get(printing.oracleKey);
    if (!card) continue;
    const setDoc = setsByKey.get(printing.setKey) || {};
    const printingVariants = variantsByPrinting.get(printing.printingKey) || [{}];

    for (const variant of printingVariants) {
      const lang = String(variant.language || "en").toLowerCase();
      const langUpper = String(lang || "en").toUpperCase();
      const localizedName = getLocalizedText(card.names, lang) || card.canonicalName || "";
      const englishName = getLocalizedText(card.names, "en") || card.canonicalName || "";
      const localizedEffect = getLocalizedText(card.effects, lang) || "";
      const localizedImage = getLocalizedText(card.imageUrls, lang) || getLocalizedText(card.imageUrls, "en") || "";
      const imageOverride = variant.imageOverride?.normal || variant.imageOverride?.large || "";
      const imageUrl = String(imageOverride || printing.images?.normal || localizedImage || "");
      const providerApiId = resolveCatalogProviderApiId({ card, printing });
      const apiIdBase = String(providerApiId || printing.printingKey || printing.oracleKey || "");
      const variantTag = [variant.finish, variant.rarity, variant.edition, variant.artVersion]
        .map((value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
        .filter(Boolean)
        .join("-");
      const apiId = variant.variantKey
        ? `${apiIdBase}@${langUpper}${variantTag ? `|${variantTag}` : ""}`
        : apiIdBase;

      out.push({
        apiId,
        oracleId: String(card.oracleKey || ""),
        englishName,
        name: String(localizedName || ""),
        set: String(setDoc.setName || ""),
        setCode: String(setDoc.setCode || ""),
        game,
        language: langUpper,
        imageUrl,
        typeLine: String(printing.metadata?.typeLine || card.cardType || ""),
        rarity: String(variant.rarity || card.rarityHint || ""),
        number: String(printing.number || ""),
        description: String(localizedEffect || ""),
        marketPrice: null,
        marketPriceCurrency: "",
        marketPriceSource: "",
        cardmarketUrl: buildCardmarketUrl(game, setDoc.setName || "", localizedName || englishName || ""),
        printKey: String(printing.printingKey || ""),
      });
    }
  }

  const deduped = new Map();
  for (const row of out) {
    const key = String(row.apiId || `${row.name}|${row.setCode}|${row.number}|${row.language}`);
    if (!deduped.has(key)) deduped.set(key, row);
  }
  return Array.from(deduped.values());
}

// ── Main search function ───────────────────────────────────────────────────────

async function searchCardsByGame(q, game = "MTG") {
  if (!String(q || "").trim()) return [];
  try {
    if (CATALOG_SEARCH_READS_ENABLED) {
      try {
        const catalogResults = await searchCardsByGameFromCatalog(q, game);
        if (catalogResults.length) {
          console.log(`[search] catalog hit q="${q}" game=${game} total=${catalogResults.length}`);
          return catalogResults;
        }
        console.log(`[search] catalog miss q="${q}" game=${game}; falling back to provider APIs`);
      } catch (catalogErr) {
        console.warn(`[search] catalog error q="${q}" game=${game}: ${catalogErr.message}`);
      }
    }

    let results = [];

    if (game === "MTG") {
      const r = await fetch(`https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&include_multilingual=true&unique=prints`);
      if (r.ok) {
        const data = await r.json();
        results = (data.data || []).slice(0, 40).map(c => normalizeCardItem({
          apiId: c.id, oracleId: c.oracle_id,
          name: c.printed_name || c.name, englishName: c.name,
          set: c.set_name, setCode: String(c.set || "").toUpperCase(),
          number: c.collector_number, language: c.lang || "en",
          prices: c.prices, image_uris: c.image_uris,
          card_faces: c.card_faces, type_line: c.type_line,
          rarity: c.rarity, oracle_text: c.oracle_text,
          cardmarketUrl: buildCardmarketUrl(game, c.set_name, c.name),
        }, game, String(c.lang || "en").toUpperCase()));
      }
    }

    else if (game === "Pokémon") {
      const rawQuery = String(q || "").trim();
      const PAGE_SIZE = 100;
      const MAX_BRIEFS = 300;
      let briefs = [];
      let page = 1;
      while (briefs.length < MAX_BRIEFS) {
        const r = await fetch(`https://api.tcgdex.net/v2/en/cards?name=${encodeURIComponent(rawQuery)}&pagination:itemsPerPage=${PAGE_SIZE}&pagination:page=${page}`);
        if (!r.ok) break;
        const pageData = await r.json();
        const pageCards = Array.isArray(pageData) ? pageData : [];
        briefs = briefs.concat(pageCards);
        if (pageCards.length < PAGE_SIZE) break;
        page++;
      }

      const isCjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff66-\uff9f]/.test(rawQuery);
      if (briefs.length === 0 && isCjk) {
        const nativeLocales = ["ja", "ko", "zh-tw"];
        const dexIdSet = new Set();
        const nativeBriefLists = await Promise.all(
          nativeLocales.map(loc =>
            fetch(`https://api.tcgdex.net/v2/${loc}/cards?name=${encodeURIComponent(rawQuery)}&pagination:itemsPerPage=50`)
              .then(r => (r.ok ? r.json() : []))
              .catch(() => [])
          )
        );
        const probeTasks = [];
        for (let i = 0; i < nativeLocales.length; i++) {
          const loc = nativeLocales[i];
          const list = Array.isArray(nativeBriefLists[i]) ? nativeBriefLists[i].slice(0, 10) : [];
          for (const b of list) {
            probeTasks.push(
              fetch(`https://api.tcgdex.net/v2/${loc}/cards/${encodeURIComponent(b.id)}`)
                .then(r => (r.ok ? r.json() : null))
                .catch(() => null)
            );
          }
        }
        const probed = await Promise.all(probeTasks);
        for (const c of probed) {
          const d = Array.isArray(c?.dexId) ? c.dexId[0] : null;
          if (d) dexIdSet.add(d);
        }
        if (dexIdSet.size) {
          const enByDexBriefs = await Promise.all(
            Array.from(dexIdSet).map(d =>
              fetch(`https://api.tcgdex.net/v2/en/cards?dexId.0=${encodeURIComponent(d)}&pagination:itemsPerPage=100`)
                .then(r => (r.ok ? r.json() : []))
                .catch(() => [])
            )
          );
          briefs = enByDexBriefs.flat().filter(Boolean);
        }
        console.log(`[search] Pokémon CJK bootstrap q="${rawQuery}" dexIds=${dexIdSet.size} reseeded-briefs=${briefs.length}`);
      }

      const BATCH = 15;
      const fullCards = [];
      for (let i = 0; i < briefs.length; i += BATCH) {
        const batch = briefs.slice(i, i + BATCH);
        const enriched = await Promise.all(
          batch.map(b =>
            fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(b.id)}`)
              .then(r2 => (r2.ok ? r2.json() : b))
              .catch(() => b)
          )
        );
        fullCards.push(...enriched);
      }

      results = fullCards.map(c => normalizeCardItem({
        id: c.id, name: c.name,
        set: c.set?.name, setCode: c.set?.id || (typeof c.id === "string" ? c.id.split("-").slice(0, -1).join("-") : ""),
        imageUrl: c.image ? `${c.image}/high.webp` : "",
        types: c.types, rarity: c.rarity, localId: c.localId, flavorText: c.description,
      }, game, "EN"));

      const ID_ALIGNED_LOCALES = [
        { locale: "de", lang: "DE" }, { locale: "fr", lang: "FR" },
        { locale: "it", lang: "IT" }, { locale: "es", lang: "ES" }, { locale: "pt", lang: "PT" },
      ];
      const DEX_ID_LOCALES = [
        { locale: "ja", lang: "JP" }, { locale: "ko", lang: "KO" }, { locale: "zh-tw", lang: "ZH" },
      ];
      const TOP_N = Math.min(fullCards.length, 10);
      const foreignTasks = [];

      for (let i = 0; i < TOP_N; i++) {
        const base = fullCards[i];
        if (!base?.id) continue;
        for (const { locale, lang } of ID_ALIGNED_LOCALES) {
          foreignTasks.push(
            fetch(`https://api.tcgdex.net/v2/${locale}/cards/${encodeURIComponent(base.id)}`)
              .then(r2 => (r2.ok ? r2.json() : null))
              .then(c => {
                if (!c || !c.name) return null;
                return normalizeCardItem({
                  id: `${c.id}@${lang}`, name: c.name, englishName: base.name,
                  set: c.set?.name || base.set?.name, setCode: c.set?.id || base.set?.id || "",
                  imageUrl: c.image ? `${c.image}/high.webp` : "",
                  types: c.types, rarity: c.rarity, localId: c.localId, flavorText: c.description,
                }, game, lang);
              })
              .catch(() => null)
          );
        }
      }

      const normLocal   = v => String(v || "").replace(/^0+/, "").toLowerCase();
      const compactIllust = v => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const enByDex    = new Map();
      const enByIdCache = new Map();
      const addToEnByDex = (en) => {
        const dex = Array.isArray(en?.dexId) ? en.dexId[0] : null;
        if (!dex || !en?.id) return;
        if (enByIdCache.has(en.id)) return;
        enByIdCache.set(en.id, en);
        if (!enByDex.has(dex)) enByDex.set(dex, []);
        enByDex.get(dex).push(en);
      };
      for (const en of fullCards) addToEnByDex(en);

      const pairFetchCache = new Map();
      const ensurePairedEn = (dex, jpSetId) => {
        if (!dex || !jpSetId) return Promise.resolve();
        const enSets = getEnSetsForJp(jpSetId);
        if (!enSets.length) return Promise.resolve();
        const tasks = enSets.map(enSet => {
          const key = `${enSet}|${dex}`;
          if (pairFetchCache.has(key)) return pairFetchCache.get(key);
          const p = (async () => {
            try {
              const r = await fetch(`https://api.tcgdex.net/v2/en/cards?set.id=${encodeURIComponent(enSet)}&dexId.0=${encodeURIComponent(dex)}&pagination:itemsPerPage=30`);
              if (!r.ok) return;
              const pBriefs = await r.json();
              if (!Array.isArray(pBriefs) || !pBriefs.length) return;
              const enriched = await Promise.all(pBriefs.slice(0, 30).map(b =>
                fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(b.id)}`).then(rr => (rr.ok ? rr.json() : b)).catch(() => b)
              ));
              for (const en of enriched) addToEnByDex(en);
            } catch {}
          })();
          pairFetchCache.set(key, p);
          return p;
        });
        return Promise.all(tasks);
      };

      const findAnchor = (c) => {
        const cDex = Array.isArray(c?.dexId) ? c.dexId[0] : null;
        if (!cDex) return null;
        const allCandidates = enByDex.get(cDex) || [];
        if (!allCandidates.length) return null;
        const pairedSets = getEnSetsForJp(c?.set?.id);
        const pairedPool = pairedSets.length ? allCandidates.filter(en => pairedSets.includes(en?.set?.id)) : [];
        const candidates = pairedPool.length ? pairedPool : allCandidates;
        const cIllust = compactIllust(c.illustrator);
        const cLoc    = normLocal(c.localId);
        const isFormatMatch = en => {
          const cLegal = !!(c?.legal?.standard || c?.legal?.expanded);
          const eLegal = !!(en?.legal?.standard || en?.legal?.expanded);
          return cLegal === eLegal;
        };
        const preferFormat = list => { if (list.length <= 1) return list; const fmt = list.filter(isFormatMatch); return fmt.length ? fmt : list; };
        if (cIllust && cLoc) {
          const hits = preferFormat(candidates.filter(en => compactIllust(en.illustrator) === cIllust && normLocal(en.localId) === cLoc));
          if (hits.length >= 1) return hits[0];
        }
        if (cIllust) {
          const byIllust = preferFormat(candidates.filter(en => compactIllust(en.illustrator) === cIllust));
          if (byIllust.length === 1) return byIllust[0];
        }
        if (cLoc && c?.hp && c?.stage) {
          const stageLower = String(c.stage).toLowerCase();
          const byLocFp = preferFormat(candidates.filter(en => normLocal(en.localId) === cLoc && en.hp === c.hp && String(en.stage || "").toLowerCase() === stageLower));
          if (byLocFp.length === 1) return byLocFp[0];
        }
        if (pairedPool.length && c?.hp && c?.stage) {
          const stageLower = String(c.stage).toLowerCase();
          const byHpStage = candidates.filter(en => en.hp === c.hp && String(en.stage || "").toLowerCase() === stageLower);
          if (byHpStage.length === 1) return byHpStage[0];
        }
        return null;
      };

      const dexMap = new Map();
      for (let i = 0; i < TOP_N; i++) {
        const base = fullCards[i];
        const dexId = Array.isArray(base?.dexId) ? base.dexId[0] : null;
        if (!dexId || dexMap.has(dexId)) continue;
        dexMap.set(dexId, { englishName: base.name, baseId: base.id });
      }

      for (const [dexId, meta] of dexMap) {
        for (const { locale, lang } of DEX_ID_LOCALES) {
          foreignTasks.push(
            fetch(`https://api.tcgdex.net/v2/${locale}/cards?dexId.0=${encodeURIComponent(dexId)}&pagination:itemsPerPage=60`)
              .then(r2 => (r2.ok ? r2.json() : null))
              .then(async (dexBriefs) => {
                if (!Array.isArray(dexBriefs) || !dexBriefs.length) return [];
                const slice = dexBriefs.slice(0, 30);
                const enriched = await Promise.all(slice.map(b =>
                  fetch(`https://api.tcgdex.net/v2/${locale}/cards/${encodeURIComponent(b.id)}`).then(rr => (rr.ok ? rr.json() : b)).catch(() => b)
                ));
                await Promise.all(enriched.map(c => ensurePairedEn(dexId, c?.set?.id)));
                return enriched.map(c => {
                  const enMatch  = findAnchor(c);
                  const anchorId = enMatch?.id || c.id;
                  return normalizeCardItem({
                    id: `${anchorId}@${lang}`, name: c.name,
                    englishName: enMatch?.name || meta.englishName,
                    set: enMatch?.set?.name || c.set?.name, setCode: enMatch?.set?.id || c.set?.id || "",
                    imageUrl: c.image ? `${c.image}/high.webp` : "",
                    types: c.types, rarity: c.rarity, localId: c.localId, flavorText: c.description,
                    _enAnchor: enMatch,
                  }, game, lang);
                });
              })
              .catch(() => [])
          );
        }
      }

      if (foreignTasks.length) {
        const foreignResults = (await Promise.all(foreignTasks)).flat().filter(Boolean);
        results = results.concat(foreignResults);
      }

      const noImage = results.filter(c => !c.imageUrl).length;
      console.log(`[search] Pokémon TCGdex q="${rawQuery}" pages=${page} briefs=${briefs.length} enriched=${fullCards.length} results=${results.length} no-image=${noImage}`);
    }

    else if (game === "Yu-Gi-Oh!") {
      const r = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?fname=${encodeURIComponent(q)}`);
      if (r.ok) {
        const data = await r.json();
        results = (data.data || []).map(c => {
          const printing = normalizeYgoPrinting(c) || {};
          return normalizeCardItem({
            id: String(c.id), konami_id: c.misc_info?.[0]?.konami_id || c.id,
            password: c.id, oracleId: String(c.misc_info?.[0]?.konami_id || c.id),
            name: c.name, set: printing.set_name, setCode: String(c.set || "").toUpperCase(),
            number: printing.set_number, card_prices: c.card_prices,
            imageUrl: c.card_images?.[0]?.image_url_small || c.card_images?.[0]?.image_url || "",
            type: c.type, rarity: printing.set_rarity, desc: c.desc,
          }, game, "EN");
        });
      }
    }

    else if (game === "Lorcana") {
      const r = await fetch(`https://api.lorcana-api.com/cards/fetch?search=${encodeURIComponent(q)}`);
      if (r.ok) {
        const data  = await r.json();
        const cards = Array.isArray(data) ? data : data.cards || [];
        results = cards.slice(0, 20).map(c => normalizeCardItem({
          id: String(c.Set_Num || c.id || ""), Name: c.Name,
          Set_Name: c.Set_Name, Set_ID: c.Set_ID,
          prices: c.prices, price: c.price, Image: c.Image,
          Type: c.Type, Rarity: c.Rarity,
          description: c.Text, text: c.text, abilities: c.abilities,
          cardmarketUrl: buildCardmarketUrl(game, c.Set_Name, c.Name),
        }, game, "EN"));
      }
    }

    else if (game === "Riftbound") {
      const r = await fetch(`https://api.riftcodex.com/cards?name=${encodeURIComponent(q)}`);
      if (r.ok) {
        const data  = await r.json();
        const cards = (data.items || []).slice(0, 20);
        results = cards.map(c => normalizeCardItem({
          id: c.id, name: c.name, set: c.set?.label, setCode: c.set?.set_id,
          market_price: c.market_price, price: c.price, imageUrl: c.media?.image_url,
          typeLine: c.classification?.type, rarity: c.classification?.rarity,
          description: c.text || c.rules_text || c.description,
          cardmarketUrl: buildRiftboundCardmarketUrl(c),
        }, game, "EN"));
      }
    }

    else if (game === "One Piece") {
      const query = String(q || "").trim();
      // OPTCG names use dots as word separators (e.g. "Monkey.D.Luffy").
      // Convert any spaces in the user query to dots so both "Monkey D Luffy"
      // and "Monkey.D.Luffy" resolve correctly against the API.
      const dotQuery = query.replace(/\s+/g, ".");
      const queryNorm   = normalizeScoreText(query);
      const queryTokens = queryNorm.split(" ").filter(Boolean);
      const compactText = value => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const queryCompact  = compactText(query);
      const setHintMatch  = queryCompact.match(/(op|st|eb|prb)\d{1,3}/);
      const setHintToken  = setHintMatch ? setHintMatch[0] : "";
      const fallbackNameQuery = queryTokens
        .filter(token => !setHintToken || !setHintToken.includes(compactText(token)))
        .join(" ").trim();

      // Build endpoint list: try both the original query and the dot-variant.
      // Use a Set to avoid duplicate URLs when the query has no spaces.
      const endpointSet = new Set([
        `https://www.optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(query)}`,
        `https://optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(query)}`,
        `https://optcgapi.com/api/cards?name=${encodeURIComponent(query)}`,
        `https://www.optcgapi.com/api/cards?name=${encodeURIComponent(query)}`,
        `https://optcgapi.com/api/cards?search=${encodeURIComponent(query)}`,
        `https://www.optcgapi.com/api/cards?search=${encodeURIComponent(query)}`,
        `https://optcgapi.com/api/cards?card_name=${encodeURIComponent(query)}`,
        `https://www.optcgapi.com/api/cards?card_name=${encodeURIComponent(query)}`,
        `https://www.optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(dotQuery)}`,
        `https://optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(dotQuery)}`,
        `https://optcgapi.com/api/cards?name=${encodeURIComponent(dotQuery)}`,
        `https://www.optcgapi.com/api/cards?name=${encodeURIComponent(dotQuery)}`,
      ]);
      const endpoints = Array.from(endpointSet);

      const deduped = new Map();
      const addNormalizedCard = (c) => {
        const parsed = parseOnePieceCard(c);
        const variantSlug = parsed.variant_slug || slugifyVariant(parsed.variant_suffix || "");
        const baseId = c.id || c.card_id || c.card_set_id;
        const uniqueId = variantSlug ? `${baseId}|${variantSlug}` : baseId;

        const normalized = normalizeCardItem({
          id: uniqueId, card_id: c.card_id, card_set_id: c.card_set_id,
          localId: c.card_set_id || "",
          name: c.name, card_name: c.card_name,
          set: c.set, setName: c.setName, set_name: c.set_name, set_id: c.set_id, setId: c.setId,
          image_url: c.image_url, imageUrl: c.imageUrl, card_image: c.card_image,
          price: c.price, prices: c.prices, market_price: c.market_price,
          inventory_price: c.inventory_price, tcgplayer: c.tcgplayer, cardmarket: c.cardmarket,
          cardmarketUrl: buildOptcgCardmarketUrl(c),
          card_type: c.card_type, type: c.type, rarity: c.rarity,
          description: c.description, card_text: c.card_text,
          effect: c.effect, text: c.text, card_effect: c.card_effect,
        }, game, "EN");
        if (setHintToken) {
          const setCompact = compactText(`${normalized.set || ""} ${normalized.setCode || ""}`);
          if (!setCompact.includes(setHintToken)) return;
        }
        const key = String(normalized.apiId || `${normalized.name}-${normalized.setCode}`);
        if (!deduped.has(key)) deduped.set(key, normalized);
      };

      for (const url of endpoints) {
        const r = await fetch(url);
        if (!r.ok) continue;
        const data  = await r.json();
        const cards = Array.isArray(data) ? data : (data.data || data.cards || data.items || data.results || []);
        for (const c of cards || []) addNormalizedCard(c);
        if (deduped.size >= 60) break;
      }

      if (!deduped.size && setHintToken && fallbackNameQuery) {
        const dotFallback = fallbackNameQuery.replace(/\s+/g, ".");
        for (const url of [
          `https://www.optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(fallbackNameQuery)}`,
          `https://optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(fallbackNameQuery)}`,
          `https://www.optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(dotFallback)}`,
          `https://optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(dotFallback)}`,
        ]) {
          const r = await fetch(url);
          if (!r.ok) continue;
          const data  = await r.json();
          const cards = Array.isArray(data) ? data : (data.data || data.cards || data.items || data.results || []);
          for (const c of cards || []) addNormalizedCard(c);
          if (deduped.size >= 60) break;
        }
      }

      results = Array.from(deduped.values());
    }

    else {
      return [];
    }

    return results;
  } catch (err) {
    throw err;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Routes
// ─────────────────────────────────────────────────────────────────────────────

router.get("/api/search-card", async (req, res) => {
  const { q = "", game = "MTG", allGames = "false", limit = "", offset = "" } = req.query;
  if (!q.trim()) return res.json([]);

  const parsedLimit    = Number(limit);
  const parsedOffset   = Math.max(0, Number(offset) || 0);
  const wantsPagination = String(limit) !== "" || String(offset) !== "";
  const pageLimit = wantsPagination
    ? Math.max(1, Math.min(2000, Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 120))
    : Infinity;
  const allGamesEnabled = String(allGames).toLowerCase() === "true";
  const cacheKey = `${String(q).trim().toLowerCase()}|${String(game)}|${allGamesEnabled ? "all" : "single"}|full`;

  const sendPage = (fullList) => {
    if (!wantsPagination) return res.json(fullList);
    const slice = fullList.slice(parsedOffset, parsedOffset + pageLimit);
    return res.json({ results: slice, total: fullList.length, offset: parsedOffset, limit: pageLimit, hasMore: parsedOffset + slice.length < fullList.length });
  };

  const cached = getSearchCache(cacheKey);
  if (cached) {
    console.log(`[search] cache hit q="${q}" game=${allGamesEnabled ? "all" : game} total=${cached.length} offset=${parsedOffset}`);
    return sendPage(cached);
  }

  try {
    if (allGamesEnabled) {
      const gamesToSearch = ["MTG", "Pokémon", "Yu-Gi-Oh!", "Lorcana", "Riftbound", "One Piece"];
      const merged = new Map();
      const settledResults = await Promise.allSettled(gamesToSearch.map(g => searchCardsByGame(q, g)));
      settledResults.forEach((state, idx) => {
        if (state.status !== "fulfilled") return;
        const g = gamesToSearch[idx];
        for (const card of state.value || []) {
          const key = String(card?.apiId || `${card?.name}-${card?.setCode}-${card?.game || g}`);
          if (!merged.has(key)) merged.set(key, card);
        }
      });
      const isCjkQueryAll = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff66-\uff9f]/.test(String(q));
      // Games whose card names can appear in CJK scripts — keep all their results for CJK queries
      // even if the scoring can't match the romanised name against the CJK query string.
      // Games with no CJK editions (Riftbound, Lorcana) are still filtered by score.
      const CJK_NATIVE_GAMES = new Set(["Pokémon", "Yu-Gi-Oh!", "One Piece", "MTG"]);
      const scoredAll = Array.from(merged.values()).map(card => ({ card, score: scoreSearchCardResult(card, q) }));
      const strongAll = scoredAll.filter(item => {
        if (!isCjkQueryAll) return isStrongSearchCardMatch(item.card, q, item.score);
        return item.score > 0.01 || CJK_NATIVE_GAMES.has(item.card.game);
      }).sort((a, b) => b.score - a.score);
      const PER_LANG_RESERVE_ALL = 12;
      const reserveWindow = Math.min(120, strongAll.length);
      const headAll = strongAll.slice(0, reserveWindow);
      const tailAll = strongAll.slice(reserveWindow);
      const pickedAll   = new Set(headAll.map(it => it.card.apiId));
      const langCountsAll = {};
      for (const it of headAll) { const L = String(it.card.language || "EN").toUpperCase(); langCountsAll[L] = (langCountsAll[L] || 0) + 1; }
      const byLangAll = new Map();
      for (const it of strongAll) {
        const L = String(it.card.language || "EN").toUpperCase();
        if (L === "EN") continue;
        if (!byLangAll.has(L)) byLangAll.set(L, []);
        byLangAll.get(L).push(it);
      }
      const promotionsAll = [];
      for (const [L, items] of byLangAll) {
        const have = langCountsAll[L] || 0;
        const need = Math.max(0, PER_LANG_RESERVE_ALL - have);
        if (!need) continue;
        let added = 0;
        for (const it of items) {
          if (pickedAll.has(it.card.apiId)) continue;
          promotionsAll.push(it); pickedAll.add(it.card.apiId); added++;
          if (added >= need) break;
        }
      }
      const keepAll = Math.max(0, reserveWindow - promotionsAll.length);
      const rankedHead  = headAll.slice(0, keepAll).concat(promotionsAll);
      const evictedHeadAll = headAll.slice(keepAll);
      const headIds    = new Set(rankedHead.map(it => it.card.apiId));
      const rankedTail = evictedHeadAll.concat(tailAll).filter(it => !headIds.has(it.card.apiId));
      const ranked = rankedHead.concat(rankedTail).map(it => it.card);
      if (ranked.length > 0) setSearchCache(cacheKey, ranked);
      console.log(`[search] all-games q="${q}" total=${ranked.length} promoted=${promotionsAll.length}`);
      return sendPage(ranked);
    }

    const results = await searchCardsByGame(q, game);
    const isCjkQuery = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff66-\uff9f]/.test(String(q));
    const scored = (results || []).map(card => ({ card, score: scoreSearchCardResult(card, q) }));
    // For single-game CJK queries bypass the match filter entirely — the API already filtered
    // by query in the game's own locale; score=0 just means the romanised name != CJK query.
    const strong = scored.filter(item => isCjkQuery || isStrongSearchCardMatch(item.card, q, item.score)).sort((a, b) => b.score - a.score);
    const PER_LANG_RESERVE = 12;
    const reserveWin = Math.min(120, strong.length);
    const head = strong.slice(0, reserveWin);
    const tail = strong.slice(reserveWin);
    const picked = new Set(head.map(it => it.card.apiId));
    const langCounts = {};
    for (const it of head) { const L = String(it.card.language || "EN").toUpperCase(); langCounts[L] = (langCounts[L] || 0) + 1; }
    const byLang = new Map();
    for (const it of strong) {
      const L = String(it.card.language || "EN").toUpperCase();
      if (L === "EN") continue;
      if (!byLang.has(L)) byLang.set(L, []);
      byLang.get(L).push(it);
    }
    const promotions = [];
    for (const [L, items] of byLang) {
      const have = langCounts[L] || 0;
      const need = Math.max(0, PER_LANG_RESERVE - have);
      if (!need) continue;
      let added = 0;
      for (const it of items) {
        if (picked.has(it.card.apiId)) continue;
        promotions.push(it); picked.add(it.card.apiId); added++;
        if (added >= need) break;
      }
    }
    const keep = Math.max(0, reserveWin - promotions.length);
    const rankedHeadSingle = head.slice(0, keep).concat(promotions);
    const evictedHead = head.slice(keep);
    const headIdsSingle = new Set(rankedHeadSingle.map(it => it.card.apiId));
    const tailWithEvicted = evictedHead.concat(tail);
    const rankedTailSingle = tailWithEvicted.filter(it => !headIdsSingle.has(it.card.apiId));
    const ranked = rankedHeadSingle.concat(rankedTailSingle).map(it => it.card);
    if (ranked.length > 0) setSearchCache(cacheKey, ranked);
    console.log(`[search] q="${q}" game=${game} raw=${results.length} total=${ranked.length} promoted=${promotions.length}`);
    return sendPage(ranked);
  } catch (err) {
    console.error(`[search] error q="${q}" game=${game}:`, err.message);
    res.status(502).json({ error: "Card search failed", detail: err.message });
  }
});

router.post("/api/scan-card", upload.single("image"), async (req, res) => {
  const { game = "", lang = "EN" } = req.body || {};
  if (!req.file?.buffer) return res.status(400).json({ error: "Missing image file" });

  // ── MOCK MODE ──────────────────────────────────────────────────────────────
  {
    const mockCard = {
      apiId: "scryfall-b0faa7f2-b547-42c4-a810-839da50dadfe", name: "Black Lotus",
      set: "Alpha", setCode: "LEA", game: "MTG", rarity: "rare", typeLine: "Artifact",
      imageUrl: "https://cards.scryfall.io/large/front/b/0/b0faa7f2-b547-42c4-a810-839da50dadfe.jpg",
      description: "{T}, Sacrifice Black Lotus: Add three mana of any one color.",
      condition: "NM", language: "EN", foil: false, confidence: 0.99, confidencePct: 99,
    };
    const mockCard2 = {
      apiId: "scryfall-5f8287b1-5bb6-4baf-95cc-d27c7b8f4315", name: "Black Lotus",
      set: "Beta", setCode: "LEB", game: "MTG", rarity: "rare", typeLine: "Artifact",
      imageUrl: "https://cards.scryfall.io/large/front/5/f/5f8287b1-5bb6-4baf-95cc-d27c7b8f4315.jpg",
      description: "{T}, Sacrifice Black Lotus: Add three mana of any one color.",
      condition: "NM", language: "EN", foil: false, confidence: 0.85, confidencePct: 85,
    };
    const detection = {
      extracted: { name: "Black Lotus", game: "MTG", set: "Alpha", code: "LEA", language: "EN" },
      queries: ["Black Lotus"], matches: [mockCard, mockCard2],
      bestConfidence: mockCard.confidence, bestConfidencePct: mockCard.confidencePct,
    };
    return res.json({
      source: "vision", detections: [detection],
      game: "MTG", queryUsed: "Black Lotus", queries: ["Black Lotus"],
      matches: [mockCard, mockCard2], bestConfidence: mockCard.confidence,
      bestConfidencePct: mockCard.confidencePct, ocrText: "",
    });
  }
  // ── END MOCK MODE ──────────────────────────────────────────────────────────

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "Vision scanner not configured", detail: "ANTHROPIC_API_KEY is not set on the server." });

  try {
    const mediaType   = detectImageMediaType(req.file.buffer, req.file.mimetype);
    const base64Image = req.file.buffer.toString("base64");
    const extractions = await extractCardsWithAnthropic({ apiKey, base64Image, mediaType, hintedGame: game || "" });
    const gamesToSearch = ["MTG", "Pokémon", "Yu-Gi-Oh!", "Lorcana", "Riftbound", "One Piece"];

    const detections = await Promise.all(extractions.map(async (extracted) => {
      const queries = buildVisionQueries(extracted);
      const mergedMap = new Map();
      const preferredGame = normalizeGameName(extracted.game) || game || "";
      const orderedGames = preferredGame ? [preferredGame, ...gamesToSearch.filter(g => g !== preferredGame)] : gamesToSearch;

      for (const q of queries) {
        for (const g of orderedGames) {
          let result;
          try { result = await searchCardsByGame(q, g); } catch { result = []; }
          for (const card of result || []) {
            const key = String(card?.apiId || `${card?.name}-${card?.setCode}-${card?.game}`);
            const score = scoreVisionCandidate(card, extracted);
            const enriched = { ...card, ...score };
            const existing = mergedMap.get(key);
            if (!existing || enriched.confidence > existing.confidence) mergedMap.set(key, enriched);
          }
          if (mergedMap.size >= 12) break;
        }
        if (mergedMap.size >= 12) break;
      }

      const ranked = Array.from(mergedMap.values()).sort((a, b) => b.confidence - a.confidence).slice(0, 12);
      return { extracted, queries, matches: ranked, bestConfidence: ranked[0]?.confidence || 0, bestConfidencePct: ranked[0]?.confidencePct || 0 };
    }));

    const primary = detections[0] || { matches: [], queries: [] };
    res.json({
      source: "vision", detections,
      game: detections[0]?.extracted?.game || game || "all",
      queryUsed: primary.queries?.[0] || "", queries: primary.queries || [],
      matches: primary.matches, bestConfidence: primary.bestConfidence || 0,
      bestConfidencePct: primary.bestConfidencePct || 0, ocrText: "",
    });
  } catch (err) {
    console.error(`[scan] error game=${game} lang=${lang}:`, err.message);
    res.status(500).json({ error: "Card scan failed", detail: err.message });
  }
});

router.post("/api/broken-link", async (req, res) => {
  try {
    const { game = "", cardName = "", setCode = "", cardmarketUrl = "", userId = "" } = req.body || {};
    const entry = JSON.stringify({
      type: "broken-cardmarket-link", ts: new Date().toISOString(),
      game: String(game || "").slice(0, 50), cardName: String(cardName || "").slice(0, 200),
      setCode: String(setCode || "").slice(0, 50), cardmarketUrl: String(cardmarketUrl || "").slice(0, 500),
      userId: String(userId || "").slice(0, 100),
    }) + "\n";
    await fs.appendFile(SCAN_FEEDBACK_FILE, entry, "utf8");
    res.json({ ok: true });
  } catch (err) {
    console.error("broken-link report failed:", err.message);
    res.status(500).json({ error: "Could not store report" });
  }
});

router.post("/api/scan-feedback", async (req, res) => {
  try {
    const {
      game = "MTG", lang = "EN", queryUsed = "", selectedApiId = "", selectedName = "",
      candidates = [], ocrText = "", userId = "", source = "unknown",
    } = req.body || {};

    const safeCandidates = Array.isArray(candidates)
      ? candidates.slice(0, 20).map(item => ({
          apiId: String(item?.apiId || ""), name: String(item?.name || ""),
          setCode: String(item?.setCode || ""), confidencePct: Number(item?.confidencePct || 0),
        }))
      : [];

    await appendScanFeedback({
      ts: new Date().toISOString(),
      game: String(game || "MTG"), lang: String(lang || "EN"),
      queryUsed: String(queryUsed || ""), selectedApiId: String(selectedApiId || ""),
      selectedName: String(selectedName || ""), source: String(source || "unknown"),
      userId: String(userId || ""), ocrText: String(ocrText || "").slice(0, 12000),
      candidates: safeCandidates,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("scan feedback failed:", err.message);
    res.status(500).json({ error: "Could not store scan feedback" });
  }
});

router.get("/api/sets", async (req, res) => {
  const { game = "MTG", lang = "EN" } = req.query;
  const langUpper = String(lang || "EN").toUpperCase();
  try {
    if (CATALOG_SET_READS_ENABLED) {
      let catalogSets = await loadCatalogSets({ game: String(game || "MTG"), lang: langUpper });
      if (String(game || "").trim().toLowerCase() === "pokémon" || String(game || "").trim().toLowerCase() === "pokemon") {
        catalogSets = await enrichPokemonSetReleaseDates(catalogSets, langUpper);
      }
      if (catalogSets.length) {
        console.log(`[sets] catalog hit game=${game} lang=${langUpper} total=${catalogSets.length}`);
        return res.json(catalogSets);
      }
      console.log(`[sets] catalog miss game=${game}; falling back to provider APIs`);
    }

    let sets = [];
    if (game === "MTG") {
      const r = await fetch("https://api.scryfall.com/sets");
      if (r.ok) {
        const data = await r.json();
        sets = (data.data || []).map(set => normalizeSetItem({
          id: set.code, name: set.name, code: set.code,
          icon_svg_uri: set.icon_svg_uri, icon_png: set.icon_png,
          released_at: set.released_at, card_count: set.card_count,
        }, game, langUpper));
      }
    } else if (game === "Pokémon") {
      const locale = getTcgdexLocale(langUpper);
      let r = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/`);
      if (!r.ok && locale !== "en") r = await fetch("https://api.tcgdex.net/v2/en/sets/");
      if (r.ok) {
        const data = await r.json();
        sets = (data || []).map(set => normalizeSetItem({
          id: set.id, name: set.name, code: set.id,
          logo: set.logo, releaseDate: set.releaseDate, cardCount: set.cardCount,
        }, game, langUpper));
      }
    } else if (game === "Yu-Gi-Oh!") {
      const r = await fetch("https://db.ygoprodeck.com/api/v7/cardsets.php");
      if (r.ok) {
        const data = await r.json();
        sets = (data || []).map(set => normalizeSetItem({
          id: set.set_name, name: set.set_name, code: set.set_code,
          set_image: set.set_image, tcg_date: set.tcg_date, num_of_cards: set.num_of_cards,
        }, game, langUpper));
      }
    } else if (game === "Lorcana") {
      const r = await fetch("https://api.lorcana-api.com/bulk/sets");
      if (r.ok) {
        const data = await r.json();
        sets = (data || []).map(set => normalizeSetItem({
          id: set.set_num, Name: set.Name, Set_ID: set.Set_ID, Release_Date: set.Release_Date, Cards: set.Cards,
        }, game, langUpper));
      }
    } else if (game === "Riftbound") {
      const r = await fetch("https://api.riftcodex.com/sets");
      if (r.ok) {
        const data = await r.json();
        sets = (data.items || []).map(set => normalizeSetItem({
          set_id: set.set_id, name: set.name, published_on: set.published_on, card_count: set.card_count,
        }, game, langUpper));
      }
    } else if (game === "One Piece") {
      const r = await fetch("https://optcgapi.com/api/allSets");
      if (r.ok) {
        const data   = await r.json();
        const setList = Array.isArray(data) ? data : (data.data || []);
        sets = setList.map(set => normalizeSetItem({
          id: set.id, set_id: set.set_id, name: set.name, setName: set.setName, set_name: set.set_name,
          releaseDate: firstNonEmpty(
            getOnePieceReleaseDate({
              setCode: firstNonEmpty(set.set_id, set.setId, set.id),
              setName: firstNonEmpty(set.name, set.setName, set.set_name),
            }),
            set.release_date,
            set.releaseDate
          ),
          total_cards: set.total_cards, totalCards: set.totalCards,
        }, game, langUpper));
        sets = sortOnePieceSets(sets);
      }
    }
    res.json(sets);
  } catch (err) {
    console.error(`[sets] error game=${game}:`, err.message);
    res.status(502).json({ error: "Set lookup failed", detail: err.message });
  }
});

router.get("/api/set-cards", async (req, res) => {
  const { game = "MTG", setCode = "", setName = "", lang = "EN" } = req.query;
  const langUpper = String(lang || "EN").toUpperCase();
  const setRef = firstNonEmpty(setCode, setName);
  if (!setRef) return res.status(400).json({ error: "Missing setCode" });
  try {
    if (CATALOG_SET_READS_ENABLED) {
      const catalogCards = await loadCatalogSetCards({
        game: String(game || "MTG"),
        setCode: String(setCode || ""),
        setName: String(setName || ""),
        lang: langUpper,
      });
      if (catalogCards.length) {
        console.log(`[set-cards] catalog hit game=${game} setCode=${setRef} lang=${langUpper} cards=${catalogCards.length}`);
        return res.json(catalogCards);
      }
      console.log(`[set-cards] catalog miss game=${game} setCode=${setRef}; falling back to provider APIs`);
    }

    let cards = [];
    if (game === "MTG") {
      const scryfallLang = getScryfallLang(langUpper);
      const q = scryfallLang === "en" ? `set:${setRef}` : `set:${setRef} lang:${scryfallLang}`;
      let r = await fetch(`https://api.scryfall.com/cards/search?order=name&q=${encodeURIComponent(q)}&unique=cards`);
      if (!r.ok && scryfallLang !== "en") r = await fetch(`https://api.scryfall.com/cards/search?order=name&q=${encodeURIComponent(`set:${setRef}`)}&unique=cards`);
      if (r.ok) {
        const data = await r.json();
        cards = (data.data || []).map(c => normalizeCardItem({
          apiId: c.id, name: c.name, set: c.set_name, setCode: String(c.set || "").toUpperCase(),
          language: c.lang, prices: c.prices, image_uris: c.image_uris, card_faces: c.card_faces,
          type_line: c.type_line, rarity: c.rarity, collector_number: c.collector_number,
          oracle_text: c.oracle_text, cardmarketUrl: buildCardmarketUrl(game, c.set_name, c.name),
        }, game, c.lang || langUpper, { setCode: setRef, setName, requestedLanguage: langUpper, imageLanguage: c.lang || langUpper }));
      }
    } else if (game === "Pokémon") {
      const locale = getTcgdexLocale(langUpper);
      let pokemonImageLanguage = locale === "en" ? "EN" : langUpper;
      let r = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/${encodeURIComponent(setRef)}`);
      if (!r.ok && locale !== "en") {
        r = await fetch(`https://api.tcgdex.net/v2/en/sets/${encodeURIComponent(setRef)}`);
        if (r.ok) pokemonImageLanguage = "EN";
      }
      if (r.ok) {
        const data = await r.json();
        cards = (data.cards || []).map(c => normalizeCardItem({
          id: c.id, name: c.name, set: c.set?.name, setCode: c.set?.id,
          tcgplayer: c.tcgplayer, cardmarket: c.cardmarket,
          imageUrl: c.image ? `${c.image}/high.webp` : "",
          types: c.types, rarity: c.rarity, localId: c.localId,
          flavorText: c.flavorText, attacks: c.attacks,
        }, game, pokemonImageLanguage, { setCode: setRef, setName, requestedLanguage: langUpper, imageLanguage: pokemonImageLanguage }));
      }
    } else if (game === "Yu-Gi-Oh!") {
      let r = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?cardset=${encodeURIComponent(setName || setRef)}`);
      if (!r.ok && setCode && setName && setCode !== setName) r = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?cardset=${encodeURIComponent(setCode)}`);
      if (r.ok) {
        const data = await r.json();
        cards = (data.data || []).map(c => {
          const printing = normalizeYgoPrinting(c, setName || setRef) || {};
          return normalizeCardItem({
            id: String(c.id), name: c.name, set: printing.set_name, setCode: setRef,
            card_prices: c.card_prices, imageUrl: c.card_images?.[0]?.image_url_small || c.card_images?.[0]?.image_url || "",
            type: c.type, rarity: printing.set_rarity, number: printing.set_code, desc: c.desc,
          }, game, "EN", { setCode: setRef, setName: setName || setRef, requestedLanguage: langUpper, imageLanguage: "EN" });
        });
      }
    } else if (game === "Riftbound") {
      const r = await fetch(`https://api.riftcodex.com/cards?set_id=${encodeURIComponent(setRef)}`);
      if (r.ok) {
        const data = await r.json();
        cards = (data.items || []).map(c => normalizeCardItem({
          id: c.id, name: c.name, set: c.set?.label, setCode: c.set?.set_id,
          market_price: c.market_price, price: c.price, imageUrl: c.media?.image_url,
          typeLine: c.classification?.type, rarity: c.classification?.rarity,
          collector_number: c.collector_number,
          description: c.text || c.rules_text || c.description, cardmarketUrl: buildRiftboundCardmarketUrl(c),
        }, game, "EN", { setCode: setRef, setName, requestedLanguage: langUpper, imageLanguage: "EN" }));
      }
    } else if (game === "One Piece") {
      const r = await fetch(`https://www.optcgapi.com/api/sets/filtered/?set_id=${encodeURIComponent(setRef)}`);
      if (r.ok) {
        const data   = await r.json();
        const cardList = Array.isArray(data) ? data : (data.data || []);
        console.log(c.price);
        cards = cardList.map(c => normalizeCardItem({
          id: c.id, card_id: c.card_id, card_set_id: c.card_set_id,
          name: c.name, card_name: c.card_name,
          set: c.set, setName: c.setName, set_name: c.set_name, set_id: c.set_id, setId: c.setId,
          image_url: c.image_url, imageUrl: c.imageUrl, card_image: c.card_image,
          price: c.price, prices: c.prices, tcgplayer: c.tcgplayer, cardmarket: c.cardmarket,
          cardmarketUrl: buildOptcgCardmarketUrl(c),
          card_type: c.card_type, type: c.type, rarity: c.rarity,
          localId: c.card_set_id || "",
          number: c.card_set_id ? parseInt(String(c.card_set_id).split("-")[1], 10) || "" : "",
          description: c.description, effect: c.effect, text: c.text, card_effect: c.card_effect,
        }, game, "EN", { setCode: setRef, setName, requestedLanguage: langUpper, imageLanguage: "EN" }));
      }
    }
    res.json(cards);
  } catch (err) {
    console.error(`[set-cards] error game=${game} setCode=${setRef}:`, err.message);
    res.status(502).json({ error: "Failed to load set cards", detail: err.message });
  }
});

router.get("/api/card-prices", async (req, res, next) => {
  const game = String(req.query.game || "").trim();
  const name = String(req.query.name || "").trim();
  const setCode = String(req.query.setCode || "").trim();
  const apiId = String(req.query.apiId || "").trim();

  if (!game || (!apiId && !name)) {
    return res.status(400).json({ error: "Missing game and identifier" });
  }

  try {
    const variants = await loadCardPriceVariants({ game, name, apiId, setCode });
    if (!variants.length) return next();

    const historySource = buildCardPriceHistorySource(variants);
    const snapshotSources = buildCardPriceSnapshotSources(variants);
    const response = { sources: [] };

    if (historySource) {
      response.sources.push("history");
      response.history = historySource;
    }

    for (const [sourceName, payload] of Object.entries(snapshotSources)) {
      response.sources.push(sourceName);
      response[sourceName] = payload;
    }

    return res.json(response.sources.length ? response : { sources: [] });
  } catch (err) {
    console.error(`[card-prices] error game=${game} name="${name}" apiId="${apiId}" setCode="${setCode}":`, err.message);
    return res.json({ sources: [] });
  }
});

router.get("/api/card-prices", async (req, res) => {
  const { game, name, setCode } = req.query;
  const apiId = req.query.apiId ? String(req.query.apiId).split("@")[0] : undefined;
  if (!game || !name) return res.status(400).json({ error: "Missing game or name" });

  try {
    if (game === "Pokémon") {
      const PTCG_HEADERS = process.env.POKEMONTCG_IO_API_KEY ? { "X-Api-Key": process.env.POKEMONTCG_IO_API_KEY } : {};

      const buildFromPtcg = (card) => {
        if (!card) return null;
        const cm = card.cardmarket?.prices || {};
        const tcp = card.tcgplayer?.prices || {};
        const cmVariants = {};
        if (cm.trendPrice != null)       cmVariants["Trend"]   = { market: parseFloat(cm.trendPrice) };
        if (cm.avg7 != null)             cmVariants["7-Day"]   = { market: parseFloat(cm.avg7) };
        if (cm.avg1 != null)             cmVariants["1-Day"]   = { market: parseFloat(cm.avg1) };
        if (cm.averageSellPrice != null) cmVariants["Average"] = { market: parseFloat(cm.averageSellPrice) };
        const tcgVariants = {};
        const tcgKeyMap = {
          "normal": "Normal", "holofoil": "Holo", "reverseHolofoil": "Reverse Holo",
          "1stEditionHolofoil": "1st Ed. Holo", "1stEditionNormal": "1st Ed. Normal",
          "unlimitedHolofoil": "Unlimited Holo", "unlimited": "Unlimited",
        };
        for (const [key, label] of Object.entries(tcgKeyMap)) {
          if (tcp[key]?.market != null) tcgVariants[label] = { market: parseFloat(tcp[key].market) };
        }
        const cmSources = Object.keys(cmVariants).length ? ["cardmarket"] : [];
        const tcgSources = Object.keys(tcgVariants).length ? ["tcgplayer"] : [];
        if (!cmSources.length && !tcgSources.length) return null;
        return {
          sources: [...cmSources, ...tcgSources],
          ...(cmSources.length  ? { cardmarket: { currency: "EUR", variants: cmVariants,  url: card.cardmarket?.url  || "" } } : {}),
          ...(tcgSources.length ? { tcgplayer:  { currency: "USD", variants: tcgVariants, url: card.tcgplayer?.url   || "" } } : {}),
        };
      };

      if (apiId) {
        const r = await fetch(`https://api.pokemontcg.io/v2/cards/${encodeURIComponent(apiId)}`, { headers: PTCG_HEADERS });
        if (r.ok) {
          const pj = await r.json();
          const result = buildFromPtcg(pj.data);
          if (result) return res.json(result);
        }
      }

      const cardName = String(name || "").trim();
      const qParts = [`name:"${cardName}"`];
      if (setCode) qParts.push(`set.id:${setCode}`);
      const sr = await fetch(`https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(qParts.join(" "))}&pageSize=20`, { headers: PTCG_HEADERS });
      if (sr.ok) {
        const j  = await sr.json();
        const list = Array.isArray(j.data) ? j.data : [];
        const localId = apiId ? String(apiId).split("-").pop() : null;
        const byNum = localId ? list.find(c => String(c.number) === String(localId) || String(c.number) === String(parseInt(localId, 10))) : null;
        const ptcgCard = byNum || list[0] || null;
        const ptcgResult = buildFromPtcg(ptcgCard);
        if (ptcgResult) return res.json(ptcgResult);
      }

      console.log(`[card-prices] Pokémon no-prices name="${name}" apiId=${apiId}`);
      return res.json({ sources: [] });
    }

    if (game === "MTG" && apiId) {
      const r = await fetch(`https://api.scryfall.com/cards/${encodeURIComponent(apiId)}`);
      if (!r.ok) return res.json({ sources: [] });
      const card = await r.json();
      const p = card.prices || {};
      const variants = {};
      if (p.usd != null)       variants["USD"]       = { market: parseFloat(p.usd) };
      if (p.usd_foil != null)  variants["USD Foil"]  = { market: parseFloat(p.usd_foil) };
      if (p.usd_etched != null) variants["USD Etched"] = { market: parseFloat(p.usd_etched) };
      if (p.eur != null)       variants["EUR"]       = { market: parseFloat(p.eur) };
      if (p.eur_foil != null)  variants["EUR Foil"]  = { market: parseFloat(p.eur_foil) };
      if (!Object.keys(variants).length) return res.json({ sources: [] });
      const preferredSource = (p.usd != null || p.usd_foil != null || p.usd_etched != null) ? "tcgplayer" : "cardmarket";
      const currency = preferredSource === "tcgplayer" ? "USD" : "EUR";
      return res.json({ sources: [preferredSource], [preferredSource]: { variants, currency } });
    }

    if (game === "Yu-Gi-Oh!" && apiId) {
      const r = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${encodeURIComponent(apiId)}`);
      if (!r.ok) return res.json({ sources: [] });
      const data = await r.json();
      const card = data.data?.[0];
      if (!card?.card_prices?.length) return res.json({ sources: [] });
      const p = card.card_prices[0];
      const variants = {};
      if (p.tcgplayer_price)  variants["TCGplayer"]  = { market: parseFloat(p.tcgplayer_price) };
      if (p.cardmarket_price) variants["Cardmarket"] = { market: parseFloat(p.cardmarket_price) };
      if (p.ebay_price)       variants["eBay"]       = { market: parseFloat(p.ebay_price) };
      if (p.amazon_price)     variants["Amazon"]     = { market: parseFloat(p.amazon_price) };
      if (!Object.keys(variants).length) return res.json({ sources: [] });
      const preferredSource = p.tcgplayer_price ? "tcgplayer" : "cardmarket";
      const currency = preferredSource === "tcgplayer" ? "USD" : "EUR";
      return res.json({ sources: [preferredSource], [preferredSource]: { variants, currency } });
    }

    return res.json({ sources: [] });
  } catch (err) {
    console.error(`[card-prices] error game=${game} name="${name}":`, err.message);
    return res.json({ sources: [] });
  }
});

module.exports = router;
