// ─── Routes: Card search, scan, sets, set-cards, card-prices ─────────────────

const { Router } = require("express");
const { getIdentity }     = require("../lib/cardIdentity");
const { getEnSetsForJp }  = require("../lib/pokemonSetPairs");
const { upload, uploadToR2 } = require("../lib/r2");
const { parseCard: parseOnePieceCard, slugifyVariant } = require("../lib/onePieceVariants");
const { getOnePieceReleaseDate, normalizeOnePieceSetCode } = require("../lib/onePieceSets");
const { getCatalogModels } = require("../lib/catalogStore");
const { decodeHistory } = require("../lib/priceHistory");
const { toCatalogGameKey, getLocalizedText } = require("../lib/catalogKeys");

const router = Router();
const CATALOG_SET_READS_ENABLED = process.env.CATALOG_SET_READS_ENABLED !== "0";
const CATALOG_SEARCH_READS_ENABLED = process.env.CATALOG_SEARCH_READS_ENABLED !== "0";

function getCatalogSetSortNumber(value = "") {
  const text = String(value || "");
  const parsed = parseInt(text.replace(/[^0-9]/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function escapeRegex(value = "") {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getCatalogLanguageCandidates(value = "EN") {
  const normalized = String(value || "EN").trim().toLowerCase();

  if (["zh", "zh-tw", "zh-cn", "zht", "zhs"].includes(normalized)) {
    return {
      requestedLower: "zh",
      variantUpper: ["ZH", "ZH-TW", "ZH-CN"],
      setLower: ["zh", "zh-tw", "zh-cn"],
    };
  }

  if (["ko", "kr"].includes(normalized)) {
    return {
      requestedLower: "ko",
      variantUpper: ["KO", "KR"],
      setLower: ["ko", "kr"],
    };
  }

  if (["jp", "ja"].includes(normalized)) {
    return {
      requestedLower: "jp",
      variantUpper: ["JP", "JA"],
      setLower: ["jp", "ja"],
    };
  }

  const upper = normalized.toUpperCase();
  return {
    requestedLower: normalized || "en",
    variantUpper: [upper],
    setLower: [normalized || "en"],
  };
}

function isPokemonPocketSet({ setCode = "", setLogo = "", setName = "" } = {}) {
  const codeUpper = String(setCode || "").trim().toUpperCase();
  const logoLower = String(setLogo || "").trim().toLowerCase();
  const nameLower = String(setName || "").trim().toLowerCase();

  // TCGdex Pocket assets are served under /tcgp/ and are the most reliable marker.
  if (logoLower.includes("/tcgp/")) return true;

  // Pocket set IDs currently use A*/B* families plus Pocket promo set P-A.
  if (codeUpper === "P-A") return true;
  if (/^[AB]\d{1,2}[A-Z]?$/.test(codeUpper)) return true;

  if (nameLower.includes("tcg pocket") || nameLower.includes("pokemon pocket") || nameLower.includes("pokémon pocket")) {
    return true;
  }

  return false;
}

function getPokemonSetDisplayName(setCode = "", fallbackName = "") {
  const codeUpper = String(setCode || "").trim().toUpperCase();
  const overrides = {
    MEP: "MEP Black Star Promos",
  };
  return overrides[codeUpper] || String(fallbackName || "").trim();
}

function matchesRequestedLanguage(cardLanguage = "EN", requestedLanguage = "EN") {
  const candidates = getCatalogLanguageCandidates(requestedLanguage);
  const allowed = new Set(candidates.variantUpper.map((entry) => String(entry || "").toUpperCase()));
  return allowed.has(String(cardLanguage || "").toUpperCase());
}

function filterCardsByRequestedLanguage(cards = [], requestedLanguage = "EN") {
  const list = Array.isArray(cards) ? cards : [];
  return list.filter((card) => matchesRequestedLanguage(card?.language || "EN", requestedLanguage));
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

function dedupeOnePieceSets(sets = []) {
  const list = Array.isArray(sets) ? sets : [];
  const byIdentity = new Map();

  for (const set of list) {
    const code = String(set?.code || set?.id || "");
    const parsed = parseOnePieceSetCode(code);
    const name = String(set?.englishName || set?.name || "").trim().toLowerCase();
    const releaseDate = String(set?.releaseDate || "").trim();
    const identityKey = `${name}|${releaseDate}`;

    const existing = byIdentity.get(identityKey);
    if (!existing) {
      byIdentity.set(identityKey, set);
      continue;
    }

    const existingCode = String(existing?.code || existing?.id || "");
    const existingParsed = parseOnePieceSetCode(existingCode);
    const sameFamily = Number.isFinite(parsed.opNum)
      && Number.isFinite(existingParsed.opNum)
      && parsed.opNum === existingParsed.opNum;
    const shouldPreferCurrent = sameFamily
      && parsed.kind === "op-eb"
      && existingParsed.kind === "op";

    if (shouldPreferCurrent) {
      byIdentity.set(identityKey, set);
    }
  }

  return Array.from(byIdentity.values());
}

// ── loadCatalogSetCards helpers ────────────────────────────────────────────────

/**
 * For One Piece, remove duplicate art variants:
 *  - If indexed arts (p2, p3…) exist for a family, drop the un-indexed variant.
 *  - Drop v1 images that are identical to an indexed-art image.
 */
function filterOnePieceVariants(variants) {
  if (variants.length <= 1) return variants;

  const indexedFamilies = new Set(
    variants
      .filter((v) => isOnePieceIndexedArt(v.artVersion))
      .map((v) => onePieceArtFamily(v.artVersion))
  );

  let filtered = variants.filter((v) => {
    const artVersion = String(v.artVersion || "").toLowerCase();
    if (isOnePieceIndexedArt(artVersion)) return true;
    if (!indexedFamilies.size) return true;
    return !indexedFamilies.has(onePieceArtFamily(artVersion));
  });

  const indexedImages = new Set(
    filtered
      .filter((v) => isOnePieceIndexedArt(v.artVersion))
      .map((v) => String(v.imageOverride?.normal || v.imageOverride?.large || ""))
      .filter(Boolean)
  );

  return filtered.filter((v) => {
    const artVersion = String(v.artVersion || "").toLowerCase();
    if (artVersion !== "v1") return true;
    const img = String(v.imageOverride?.normal || v.imageOverride?.large || "");
    if (!img || !/_p\d+/i.test(img)) return true;
    return !indexedImages.has(img);
  });
}

function pickPreferredCatalogVariant(variants = [], requestedLanguage = "EN") {
  if (!Array.isArray(variants) || !variants.length) return {};
  const requestedUpper = String(requestedLanguage || "EN").toUpperCase();
  const scored = variants.map((variant) => {
    const language = String(variant.language || "EN").toUpperCase();
    const artVersion = String(variant.artVersion || "").toLowerCase();
    let score = 0;
    if (language === requestedUpper) score += 100;
    if (!artVersion || artVersion === "v1") score += 50;
    if (artVersion === "parallel") score -= 10;
    if (variant.imageOverride?.normal || variant.imageOverride?.large) score += 5;
    return { variant, score };
  }).sort((a, b) => b.score - a.score);

  return scored[0]?.variant || variants[0] || {};
}

/** Build a single output row for one catalog variant. */
function buildVariantOutputRow({
  variant, printing, card, game, gameKey, language,
  computedPrintKey, fallbackSetName, fallbackSetCode,
}) {
  const cardLanguage = String(variant.language || language || "en").toUpperCase();
  const imageOverride = variant.imageOverride?.normal || variant.imageOverride?.large || "";
  const localizedImage = getLocalizedText(card.imageUrls, cardLanguage.toLowerCase()) || getLocalizedText(card.imageUrls, "en");
  let imageUrl = String(imageOverride || printing.images?.normal || localizedImage || "");
  if (gameKey === "onepiece" && String(variant.artVersion || "") === "v1" && imageUrl.includes("_p1")) {
    imageUrl = imageUrl.replace(/_p1(\.\w+)$/, "$1");
  }

  const localizedName = getLocalizedText(card.names, cardLanguage.toLowerCase())
    || getLocalizedText(card.names, "en")
    || card.canonicalName || "";
  const localizedEffect = getLocalizedText(card.effects, cardLanguage.toLowerCase()) || "";

  const providerApiId = resolveCatalogProviderApiId({ card, printing });
  const apiIdBase = String(providerApiId || printing.printingKey || card.oracleKey || "");
  const variantTag = [variant.finish, variant.rarity, variant.edition, variant.artVersion]
    .map((value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
    .filter(Boolean)
    .join("-");
  const variantAwareApiId = variant.variantKey
    ? `${apiIdBase}@${cardLanguage}${variantTag ? `|${variantTag}` : ""}`
    : apiIdBase;

  const variantSources = variant.price?.sources || {};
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
  const marketPrice = firstNumber(variant.priceStatus?.market, sourceMarket);
  const marketPriceCurrency = String(variant.priceStatus?.currency || sourceCurrency || "").toUpperCase();
  const marketPriceSource = String(variant.priceStatus?.source || sourceName || "");

  return {
    apiId: variantAwareApiId,
    cardId: variantAwareApiId,
    groupId: String(computedPrintKey || printing.printingKey || "").trim(),
    oracleId: String(card.oracleKey || ""),
    name: String(localizedName || ""),
    set: fallbackSetName,
    setCode: fallbackSetCode,
    game,
    language: cardLanguage,
    imageUrl,
    color: String(card.color || ""),
    typeLine: String(printing.metadata?.typeLine || card.cardType || ""),
    rarity: String(variant.rarity || card.rarityHint || ""),
    number: String(printing.number || ""),
    description: String(localizedEffect || ""),
    cost: card.cost != null ? card.cost : (card.gameplayAttributes?.energy != null ? card.gameplayAttributes.energy : null),
    power: card.power != null ? card.power : (card.gameplayAttributes?.might != null ? card.gameplayAttributes.might : (card.gameplayAttributes?.power != null ? card.gameplayAttributes.power : null)),
    domains: Array.isArray(card.gameplayAttributes?.domains) ? card.gameplayAttributes.domains : [],
    marketPrice,
    marketPriceCurrency,
    marketPriceSource,
    cardmarketUrl: "",
    isReprint: Boolean(printing.metadata?.isReprint),
    appearanceSetCode: String(printing.metadata?.appearanceSetCode || fallbackSetCode || ""),
    originSetCode: String(printing.metadata?.originSetCode || ""),
    variantGroupKey: String(printing.metadata?.variantGroupKey || printing.printingKey || ""),
    variantType: String(variant.artVersion || "v1") === "v1" ? "base" : String(variant.artVersion || ""),
    variantLabel: String(variant.variantLabel || ""),
    artVariantLabel: String(variant.artVariantLabel || "").trim(),
    printKey: computedPrintKey,
  };
}

/**
 * Post-deduplication filter for One Piece: if a card-family has any indexed-art
 * variants, drop the plain non-indexed variants for that family.
 */
function filterOnePieceFinalRows(rows) {
  const familyKeysWithIndexed = new Set();
  for (const row of rows) {
    const variantType = String(row.variantType || "base").toLowerCase();
    const normalized = variantType === "base" ? "v1" : variantType;
    if (!isOnePieceIndexedArt(normalized)) continue;
    const family = onePieceArtFamily(normalized);
    const key = [row.setCode, row.number, row.typeLine, row.language, family]
      .map((v) => String(v || "").toLowerCase()).join("|");
    familyKeysWithIndexed.add(key);
  }
  return rows.filter((row) => {
    const variantType = String(row.variantType || "base").toLowerCase();
    const normalized = variantType === "base" ? "v1" : variantType;
    if (normalized === "v1" || isOnePieceIndexedArt(normalized)) return true;
    const family = onePieceArtFamily(normalized);
    const key = [row.setCode, row.number, row.typeLine, row.language, family]
      .map((v) => String(v || "").toLowerCase()).join("|");
    return !familyKeysWithIndexed.has(key);
  });
}

function buildOnePieceCatalogPrintingClauses(setRef = "") {
  const normalizedRef = normalizeOnePieceSetCode(setRef);
  const parsed = parseOnePieceSetCode(normalizedRef);
  const clauses = [];

  if (parsed.kind === "op" && Number.isFinite(parsed.opNum)) {
    const opCode = `OP${String(parsed.opNum).padStart(2, "0")}`;
    clauses.push({
      "metadata.appearanceSetCode": { $regex: `^${escapeRegex(opCode)}-?EB\\d+$`, $options: "i" },
    });
  }

  if (parsed.kind === "op-eb" && Number.isFinite(parsed.opNum)) {
    const opCode = `OP${String(parsed.opNum).padStart(2, "0")}`;
    clauses.push({
      "metadata.appearanceSetCode": { $regex: `^${escapeRegex(opCode)}-?EB\\d+$`, $options: "i" },
    });
  }

  return clauses;
}

async function loadCatalogSetCards({ game = "", setCode = "", setName = "", lang = "EN" }) {
  const gameKey = toCatalogGameKey(game);
  const { CatalogSet, CatalogCard, CatalogPrinting, CatalogVariant } = getCatalogModels(gameKey);
  const languageCandidates = getCatalogLanguageCandidates(lang);
  const language = languageCandidates.requestedLower;
  const variantLanguagesLower = new Set(
    languageCandidates.variantUpper.map((entry) => String(entry || "").toLowerCase())
  );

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

  const setDocs = await CatalogSet.find(setQuery).lean();
  const fallbackSetDoc = setDocs[0] || null;
  const printingClauses = [];
  const matchedSetKeys = Array.from(new Set(setDocs.map((setDoc) => String(setDoc?.setKey || "")).filter(Boolean)));
  if (matchedSetKeys.length) {
    printingClauses.push({ setKey: { $in: matchedSetKeys } });
  }

  if (gameKey === "onepiece" && setCodeNormalized) {
    printingClauses.push(...buildOnePieceCatalogPrintingClauses(setCodeNormalized));
  }

  if (!printingClauses.length) return [];

  const printings = await CatalogPrinting.find({ game: gameKey, $or: printingClauses }).lean();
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
  const fallbackSetName = String(fallbackSetDoc?.setName || setName || "");
  const fallbackSetCode = String(fallbackSetDoc?.setCode || setCode || "");
  const printingIdentity = getIdentity(game);

  const output = [];

  for (const printing of printings) {
    const card = cardsByOracle.get(printing.oracleKey) || {};
    const printingVariants = variantsByPrinting.get(printing.printingKey) || [];

    let selectedVariants = printingVariants.filter(
      (v) => variantLanguagesLower.has(String(v.language || "en").toLowerCase())
    );
    if (!selectedVariants.length) continue;

    if (gameKey === "onepiece" && selectedVariants.length > 1) {
      selectedVariants = filterOnePieceVariants(selectedVariants);
    }

    const computedPrintKey = printingIdentity.printKey({
      setCode: String(printing.metadata?.appearanceSetCode || fallbackSetCode || ""),
      number: String(printing.number || ""),
      localId: String(printing.metadata?.localId || printing.metadata?.cardSetId || ""),
      typeLine: String(printing.metadata?.typeLine || card.cardType || ""),
    }) || String(printing.printingKey || "");

    for (const selectedVariant of selectedVariants) {
      output.push(buildVariantOutputRow({
        variant: selectedVariant,
        printing,
        card,
        game,
        gameKey,
        language: String(selectedVariant.language || language).toLowerCase(),
        computedPrintKey, fallbackSetName, fallbackSetCode,
      }));
    }
  }

  // Deduplicate by apiId (keep first occurrence).
  const byApiId = new Map();
  for (const row of output) {
    const key = String(row.apiId || "");
    if (key && !byApiId.has(key)) byApiId.set(key, row);
  }
  const deduped = Array.from(byApiId.values());

  const finalRows = gameKey === "onepiece" && deduped.length
    ? filterOnePieceFinalRows(deduped)
    : deduped;

  finalRows.sort((a, b) => {
    const numDiff = getCatalogSetSortNumber(a.number) - getCatalogSetSortNumber(b.number);
    if (numDiff !== 0) return numDiff;
    const exactNumDiff = String(a.number || "").localeCompare(String(b.number || ""));
    if (exactNumDiff !== 0) return exactNumDiff;
    return String(a.apiId || "").localeCompare(String(b.apiId || ""));
  });

  return finalRows;
}

function normalizeOnePieceDeckColorValue(value = "") {
  const upper = String(value || "").trim().toUpperCase();
  const allowed = new Set(["RED", "BLUE", "GREEN", "PURPLE", "BLACK", "YELLOW"]);
  return allowed.has(upper) ? upper : "";
}

function normalizeOnePieceCardNumber(value = "") {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const tail = raw.includes("-") ? String(raw.split("-").pop() || "") : raw;
  const digits = tail.replace(/[^0-9]/g, "");
  if (!digits) return raw.toLowerCase();
  return String(parseInt(digits, 10));
}

async function enrichOnePieceStarterDeckColors(cards = [], setRef = "") {
  if (!Array.isArray(cards) || !cards.length) return cards;

  const normalizedSetRef = normalizeOnePieceSetCode(setRef);
  if (!/^ST-\d{2,3}$/i.test(normalizedSetRef)) return cards;

  const urls = [
    `https://www.optcgapi.com/api/decks/${encodeURIComponent(normalizedSetRef)}`,
    `https://optcgapi.com/api/decks/${encodeURIComponent(normalizedSetRef)}`,
  ];

  let providerRows = [];
  for (const url of urls) {
    try {
      const r = await fetch(url);
      if (!r.ok) continue;
      const data = await r.json();
      const list = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
      if (list.length) {
        providerRows = list;
        break;
      }
    } catch {
      // Continue to next URL.
    }
  }

  if (!providerRows.length) return cards;

  const colorByNumber = new Map();
  for (const row of providerRows) {
    const color = normalizeOnePieceDeckColorValue(row?.card_color || row?.cardColor || row?.color);
    if (!color) continue;
    const numberSource = firstNonEmpty(row?.card_set_id, row?.cardSetId, row?.number);
    const number = normalizeOnePieceCardNumber(numberSource);
    if (!number || colorByNumber.has(number)) continue;
    colorByNumber.set(number, color);
  }

  if (!colorByNumber.size) return cards;

  return cards.map((card) => {
    const existingColor = normalizeOnePieceDeckColorValue(card?.color);
    if (existingColor) return card;
    const number = normalizeOnePieceCardNumber(card?.number);
    const color = colorByNumber.get(number) || "";
    if (!color) return card;
    return { ...card, color };
  });
}

async function loadCatalogSets({ game = "", lang = "EN", sort = "code", query = "" }) {
  const gameKey = toCatalogGameKey(game);
  const { CatalogSet, CatalogCard, CatalogPrinting, CatalogVariant } = getCatalogModels(gameKey);
  const languageCandidates = getCatalogLanguageCandidates(lang);
  const langLower = languageCandidates.requestedLower;
  const langUpperCandidates = languageCandidates.variantUpper;
  const langLowerCandidates = languageCandidates.setLower;
  const queryLower = String(query || "").toLowerCase().trim();

  // Fast path for Pokemon: language availability is reliable and avoids expensive variant distinct scans.
  let sets;
  if (gameKey === "pokemon") {
    sets = await CatalogSet.find({
      game: gameKey,
      languageAvailability: { $in: langLowerCandidates },
    }, {
      setKey: 1,
      setCode: 1,
      setName: 1,
      setLogo: 1,
      releaseDate: 1,
    }).lean();
  } else {
    // Step 1: Find all set keys that have at least one variant in the requested language
    const printingKeysWithVariants = await CatalogVariant.distinct("printingKey", {
      game: gameKey,
      language: { $in: langUpperCandidates },
    });
    const setKeysFromVariants = await CatalogPrinting.distinct("setKey", {
      game: gameKey,
      printingKey: { $in: printingKeysWithVariants },
    });

    // Step 2: Fetch sets that have the requested language (languageAvailability) AND have at least one variant
    sets = await CatalogSet.find({
      game: gameKey,
      languageAvailability: { $in: langLowerCandidates },
      setKey: { $in: setKeysFromVariants },
    }, {
      setKey: 1,
      setCode: 1,
      setName: 1,
      setLogo: 1,
      releaseDate: 1,
    }).lean();
  }

  if (gameKey === "pokemon" && sets.length) {
    sets = sets.map((setDoc) => ({
      ...setDoc,
      setName: getPokemonSetDisplayName(setDoc?.setCode, setDoc?.setName),
    }));

    sets = sets.filter((setDoc) => !isPokemonPocketSet({
      setCode: setDoc?.setCode,
      setLogo: setDoc?.setLogo,
      setName: setDoc?.setName,
    }));

    const missingSetKeys = sets
      .filter((setDoc) => !formatReleaseDate(setDoc?.releaseDate))
      .map((setDoc) => String(setDoc?.setKey || "").trim())
      .filter(Boolean);

    if (missingSetKeys.length) {
      const releaseRows = await CatalogPrinting.aggregate([
        {
          $match: {
            game: gameKey,
            setKey: { $in: Array.from(new Set(missingSetKeys)) },
            releaseDate: { $ne: null },
          },
        },
        {
          $group: {
            _id: "$setKey",
            releaseDate: { $min: "$releaseDate" },
          },
        },
      ]);

      const releaseBySetKey = new Map(
        (releaseRows || []).map((row) => [String(row?._id || ""), row?.releaseDate || null])
      );

      sets = sets.map((setDoc) => {
        if (formatReleaseDate(setDoc?.releaseDate)) return setDoc;
        const fallback = releaseBySetKey.get(String(setDoc?.setKey || ""));
        return fallback ? { ...setDoc, releaseDate: fallback } : setDoc;
      });
    }
  }

  // Step 3: Get English names for all these sets
  const setKeys = sets.map(s => s.setKey);
  const englishSets = await CatalogSet.find({
    game: gameKey,
    setKey: { $in: setKeys },
    languageAvailability: "en",
  }, {
    setKey: 1,
    setName: 1,
  }).lean();
  const englishMap = new Map(englishSets.map(s => [s.setKey, s]));

  // Step 4: Filter by query (English name or localised name)
  let filtered = sets;
  if (queryLower) {
    filtered = sets.filter(set => {
      const localizedName = (set.setName || "").toLowerCase();
      const englishSet = englishMap.get(set.setKey);
      const englishName = (englishSet?.setName || set.setName || "").toLowerCase();
      return localizedName.includes(queryLower) || englishName.includes(queryLower);
    });
  }

  // Step 5: Build output objects
  let mapped = filtered.map(setDoc => {
    const englishSet = englishMap.get(setDoc.setKey);
    const englishName = englishSet?.setName || setDoc.setName || "";
    return {
      id: String(setDoc.setCode || setDoc.setKey || ""),
      name: String(setDoc.setName || ""),          // localised name
      englishName: String(englishName),            // English name
      code: String(setDoc.setCode || ""),
      iconUrl: String(setDoc.setLogo || ""),
      releaseDate: firstNonEmpty(
        formatReleaseDate(setDoc.releaseDate),
        gameKey === "onepiece"
          ? getOnePieceReleaseDate({ setCode: setDoc.setCode, setName: setDoc.setName })
          : ""
      ),
      totalCards: 0,
      language: langUpperCandidates[0] || langLower.toUpperCase(),
      game,
    };
  });

  // Step 6: Apply sorting
  if (gameKey === "onepiece") {
    mapped = dedupeOnePieceSets(mapped);
    mapped = sortOnePieceSets(mapped);
  } else if (sort === "name_asc") {
    mapped.sort((a, b) => a.englishName.localeCompare(b.englishName));
  } else if (sort === "name_desc") {
    mapped.sort((a, b) => b.englishName.localeCompare(a.englishName));
  } else {
    mapped.sort((a, b) => String(a.code).localeCompare(String(b.code)));
  }

  return mapped;
}

// ── Cache ──────────────────────────────────────────────────────────────────────
const SEARCH_CACHE_TTL_MS    = 30 * 1000;
const SEARCH_CACHE_MAX_ENTRIES = 400;
const searchCardCache = new Map();
const SETS_CACHE_TTL_MS = 60 * 1000;
const SETS_CACHE_MAX_ENTRIES = 200;
const setListCache = new Map();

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

function getSetListCache(key) {
  const entry = setListCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    setListCache.delete(key);
    return null;
  }
  return entry.value;
}

function setSetListCache(key, value) {
  setListCache.set(key, { value, expiresAt: Date.now() + SETS_CACHE_TTL_MS });
  if (setListCache.size > SETS_CACHE_MAX_ENTRIES) {
    const firstKey = setListCache.keys().next().value;
    if (firstKey) setListCache.delete(firstKey);
  }
}

function buildSetListCacheKey({ game = "MTG", langUpper = "EN", sort = "code", query = "" } = {}) {
  return [
    String(game || "MTG"),
    String(langUpper || "EN").toUpperCase(),
    String(sort || "code"),
    String(query || "").trim().toLowerCase(),
    CATALOG_SET_READS_ENABLED ? "catalog:on" : "catalog:off",
  ].join("|");
}

function isPokemonGame(value = "") {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "pok\u00e9mon" || normalized === "pokemon";
}

function hasCompletePokemonSetData(sets = []) {
  const list = Array.isArray(sets) ? sets : [];
  if (!list.length) return true;
  return list.every((set) => {
    const id = String(set?.id || "").trim();
    const code = String(set?.code || "").trim();
    const name = String(set?.name || "").trim();
    const englishName = String(set?.englishName || set?.name || "").trim();
    return Boolean(id && code && name && englishName);
  });
}

async function loadSetsForResponse({
  game = "MTG",
  langUpper = "EN",
  sort = "code",
  query = "",
} = {}) {
  if (CATALOG_SET_READS_ENABLED) {
    const catalogSets = await loadCatalogSets({ game: String(game || "MTG"), lang: langUpper, sort, query });
    if (catalogSets.length) {
      return catalogSets;
    }
  }

  // Keep behaviour identical to current route by not prewarming provider fallback.
  return [];
}

let setListPrewarmStarted = false;

function scheduleSetListPrewarm() {
  const prewarmEnabled = process.env.SETS_CACHE_PREWARM_ENABLED === "1";
  if (!prewarmEnabled) return;
  if (setListPrewarmStarted) return;
  setListPrewarmStarted = true;

  const prewarmTargets = [
    { game: "Pokémon", langUpper: "EN" },
    { game: "Pokémon", langUpper: "JP" },
    { game: "Pokémon", langUpper: "KO" },
    { game: "Pokémon", langUpper: "ZH" },
    { game: "One Piece", langUpper: "EN" },
  ];

  // Run asynchronously and delayed so normal startup requests are not contended.
  setTimeout(async () => {
    for (const target of prewarmTargets) {
      const cacheKey = buildSetListCacheKey({
        game: target.game,
        langUpper: target.langUpper,
        sort: "code",
        query: "",
      });
      if (getSetListCache(cacheKey)) continue;

      try {
        const sets = await loadSetsForResponse({
          game: target.game,
          langUpper: target.langUpper,
          sort: "code",
          query: "",
        });
        if (Array.isArray(sets) && sets.length) {
          setSetListCache(cacheKey, sets);
        }
      } catch (err) {
        console.warn(`[sets] prewarm failed game=${target.game} lang=${target.langUpper}: ${err.message}`);
      }
    }
  }, 15_000);
}

// ── Utility helpers ────────────────────────────────────────────────────────────

async function appendScanFeedback(payload) {
  const ts = new Date().toISOString();
  const day = ts.slice(0, 10);
  const rand = Math.random().toString(36).slice(2, 10);
  const key = `scan-feedback/${day}/${ts.replace(/[:.]/g, "-")}-${rand}.jsonl`;
  await uploadToR2(Buffer.from(`${JSON.stringify(payload)}\n`, "utf8"), key, "application/x-ndjson");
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

function invalidateSetListCacheForGame(game = "") {
  const gameLabel = String(game || "").trim();
  if (!gameLabel) return;
  for (const key of Array.from(setListCache.keys())) {
    if (String(key || "").startsWith(`${gameLabel}|`)) {
      setListCache.delete(key);
    }
  }
}

async function persistCatalogSetMetadata({ game = "", setCode = "", setName = "", setLogo = "", releaseDate = "", language = "" } = {}) {
  const gameKey = toCatalogGameKey(game);
  const { CatalogSet, CatalogCard, CatalogPrinting, CatalogVariant } = getCatalogModels(gameKey);
  const normalizedCode = String(setCode || "").trim().toLowerCase();
  if (!gameKey || !normalizedCode) return;

  const updateSet = {
    ...(setName ? { setName: String(setName).trim() } : {}),
    ...(setLogo ? { setLogo: String(setLogo).trim() } : {}),
  };

  const normalizedDate = formatReleaseDate(releaseDate);
  if (normalizedDate) {
    updateSet.releaseDate = new Date(normalizedDate);
  }

  const updateDoc = {
    ...(Object.keys(updateSet).length ? { $set: updateSet } : {}),
    ...(language ? { $addToSet: { languageAvailability: String(language).trim().toLowerCase() } } : {}),
  };

  if (!Object.keys(updateDoc).length) return;

  try {
    await CatalogSet.updateOne(
      { game: gameKey, setKey: `${gameKey}:${normalizedCode}` },
      updateDoc,
      { upsert: false }
    );
    invalidateSetListCacheForGame(game === "Pokémon" ? "Pokémon" : game);
    if (game === "Pokémon") invalidateSetListCacheForGame("Pokemon");
  } catch (err) {
    console.warn(`[set-meta] persist failed game=${game} setCode=${setCode}: ${err.message}`);
  }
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
  if (game === "Pokémon" || game === "Pokemon") {
    // tcgdex payloads can arrive as either legacy cardmarket/tcgplayer blocks
    // or the newer pricing.cardmarket/pricing.tcgplayer object.
    const cardmarket = firstNumber(
      raw.pricing?.cardmarket?.avg7,
      raw.pricing?.cardmarket?.avg1,
      raw.pricing?.cardmarket?.trend,
      raw.pricing?.cardmarket?.avg30,
      raw.pricing?.cardmarket?.avg,
      raw.pricing?.cardmarket?.low,
      raw.cardmarket?.prices?.trendPrice,
      raw.cardmarket?.prices?.averageSellPrice
    );
    if (cardmarket !== null) return { price: cardmarket, currency: "EUR", source: "Cardmarket" };
    const tcgMarket = firstNumber(
      raw.pricing?.tcgplayer?.normal?.marketPrice,
      raw.pricing?.tcgplayer?.holofoil?.marketPrice,
      raw.pricing?.tcgplayer?.["reverse-holofoil"]?.marketPrice,
      raw.tcgplayer?.prices?.holofoil?.market, raw.tcgplayer?.prices?.normal?.market,
      raw.tcgplayer?.prices?.reverseHolofoil?.market, raw.tcgplayer?.prices?.firstEditionHolofoil?.market,
      raw.tcgplayer?.prices?.firstEditionNormal?.market, raw.tcgplayer?.prices?.unlimitedHolofoil?.market,
      raw.tcgplayer?.prices?.unlimitedNormal?.market
    );
    if (tcgMarket !== null) return { price: tcgMarket, currency: "USD", source: "TCGplayer" };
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
  MTG: "Magic", "Pokémon": "Pokemon",
  Lorcana: "Lorcana", Riftbound: "Riftbound", "One Piece": "OnePiece",
  mtg: "Magic", pokemon: "Pokemon", lorcana: "Lorcana", riftbound: "Riftbound", onepiece: "OnePiece",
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
  const history = { variants: {}, currency: "", updatedAt: null, source: "" };

  for (const variant of variants) {
    const rawHistory = decodeHistory(variant.priceHistory);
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

    if (points.length < 1) continue;

    const variantName = buildCardPriceVariantName(variant, history.variants);
    history.variants[variantName] = points;

    const latestEntry = rawHistory
      .map((entry) => ({
        source: String(entry?.source || ""),
        currency: String(entry?.currency || "").toUpperCase(),
        recordedAt: entry?.recordedAt ? new Date(entry.recordedAt).toISOString() : "",
      }))
      .filter((entry) => entry.recordedAt)
      .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())[0];

    if (latestEntry?.currency && !history.currency) history.currency = latestEntry.currency;
    if (latestEntry?.source && !history.source) history.source = latestEntry.source;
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
  const { CatalogSet, CatalogCard, CatalogPrinting, CatalogVariant } = getCatalogModels(gameKey);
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

async function loadPokemonProviderPriceSources({ apiId = "", language = "EN" } = {}) {
  const baseId = String(apiId || "").split("@")[0].split("|")[0].trim();
  if (!baseId) return null;

  const locale = getTcgdexLocale(language || "EN");
  const locales = Array.from(new Set([locale, "en"]));
  let payload = null;

  for (const loc of locales) {
    try {
      const response = await fetch(`https://api.tcgdex.net/v2/${loc}/cards/${encodeURIComponent(baseId)}`);
      if (!response.ok) continue;
      payload = await response.json();
      if (payload) break;
    } catch {}
  }

  if (!payload) return null;

  const cardmarket = payload?.pricing?.cardmarket || {};
  const tcgplayer = payload?.pricing?.tcgplayer || {};
  const response = { sources: [] };

  const cardmarketPayload = {};
  const cmAvg30 = firstNumber(cardmarket.avg30);
  const cmAvg7 = firstNumber(cardmarket.avg7);
  const cmAvg1 = firstNumber(cardmarket.avg1);
  const cmTrend = firstNumber(cardmarket.trend);
  const cmLow = firstNumber(cardmarket.low);
  const cmAvg = firstNumber(cardmarket.avg);
  if (cmAvg30 !== null) cardmarketPayload.avg30 = cmAvg30;
  if (cmAvg7 !== null) cardmarketPayload.avg7 = cmAvg7;
  if (cmAvg1 !== null) cardmarketPayload.avg1 = cmAvg1;
  if (cmTrend !== null) cardmarketPayload.trend = cmTrend;
  if (cmLow !== null) cardmarketPayload.low = cmLow;
  if (cmAvg !== null) cardmarketPayload.avg = cmAvg;
  if (!Object.keys(cardmarketPayload).length) {
    const market = firstNumber(cmAvg7, cmAvg1, cmTrend, cmAvg30, cmAvg, cmLow);
    if (market !== null) cardmarketPayload.market = market;
  }

  if (Object.keys(cardmarketPayload).length) {
    response.sources.push("cardmarket");
    response.cardmarket = {
      variants: { normal: cardmarketPayload },
      currency: "EUR",
      updatedAt: cardmarket.updated || null,
      source: "cardmarket",
    };
  }

  const tcgMarket = firstNumber(
    tcgplayer.normal?.marketPrice,
    tcgplayer.holofoil?.marketPrice,
    tcgplayer["reverse-holofoil"]?.marketPrice
  );
  if (tcgMarket !== null) {
    response.sources.push("tcgplayer");
    response.tcgplayer = {
      variants: {
        normal: {
          market: tcgMarket,
          low: firstNumber(tcgplayer.normal?.lowPrice, tcgplayer.holofoil?.lowPrice),
          mid: firstNumber(tcgplayer.normal?.midPrice, tcgplayer.holofoil?.midPrice),
          high: firstNumber(tcgplayer.normal?.highPrice, tcgplayer.holofoil?.highPrice),
        },
      },
      currency: "USD",
      updatedAt: payload.updated || null,
      source: "tcgplayer",
    };
  }

  return response.sources.length ? response : null;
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
  const color = firstNonEmpty(raw.color, raw.card_color, raw.cardColor, raw.colour);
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
    extractText(raw.card_effect), extractText(raw.card_text)
  );
  const costRaw = firstNonEmpty(raw.cost, raw.card_cost, raw.energyCost, raw.energy, raw.mv, raw.cmc, raw.inkCost, raw.ink_cost);
  const powerRaw = firstNonEmpty(raw.power, raw.card_power, raw.might, raw.hp, raw.strength);
  const extractStatNum = (v) => { if (v == null) return null; const s = String(v).trim(); const m = s.match(/-?\d+(?:\.\d+)?/); if (!m) return null; const n = Number(m[0]); return Number.isFinite(n) ? n : null; };
  return {
    apiId: normalizedApiId,
    cardId,
    groupId,
    oracleId:    firstNonEmpty(raw.oracleId, raw.oracle_id) || "",
    englishName: firstNonEmpty(raw.englishName, raw.english_name) || "",
    name, set, setCode, game,
    language: String(language || "EN").toUpperCase(),
    imageUrl, color: String(color || ""), typeLine, rarity, number, description,
    cost: extractStatNum(costRaw),
    power: extractStatNum(powerRaw),
    domains: Array.isArray(raw.domains) ? raw.domains.map((d) => String(d || '').trim()).filter(Boolean) : [],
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

const ANTHROPIC_MODEL   = process.env.ANTHROPIC_SCAN_MODEL || "claude-haiku-4-5";
const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const VISION_PROMPT = [
  "You are an expert trading card identifier.",
  "The image may contain one or more trading card game cards.",
  "IMPORTANT: Identify the set code VERY carefully. Set codes appear as small text, often as 'OP06-118', 'ST04-003', 'PH-001', etc. They are always printed in Latin characters and are case‑sensitive.",
  "If you are unsure of the set code, leave it empty – never guess.",
  "Cards may be in ANY language, but the set code is always in Latin letters.",
  "",
  "Return ONLY a valid JSON array (no prose, no markdown fences).",
  "Each element must be an object with the shape:",
  '{"name":"<card name in English if known, else as printed>","code":"<set code like OP01-001 or empty string>","game":"<One Piece|MTG|Pokémon|Lorcana|Riftbound|Other>","language":"<EN|JP|KO|ZH|FR|DE|ES|IT|PT|Other>","confidence":"<high|medium|low>"}',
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
  const exName   = String(extracted?.name || "").toLowerCase();
  const exCode   = String(extracted?.code || "").toLowerCase();

  // All possible fields that could contain a card code
  const codeCandidates = [
    String(card?.apiId || ""),
    String(card?.setCode || ""),
    String(card?.number || ""),
    String(card?.collectorNumber || ""),
    String(card?.appearanceSetCode || ""),
    String(card?.originSetCode || ""),
    String(card?.cardId || ""),
  ]
    .filter(Boolean)
    .map((v) => v.toLowerCase());

  let score = 0;

  // ── Card‑code bonus ─────────────────────────────────────────────
  if (exCode) {
    const cleanExCode = exCode.replace(/[^a-z0-9]/g, "");
    for (const candidate of codeCandidates) {
      const cleanCandidate = candidate.replace(/[^a-z0-9]/g, "");
      if (candidate.includes(exCode) || cleanCandidate.includes(cleanExCode)) {
        score += 0.65;
        break;
      }
    }
  }

  // ── Name bonus ───────────────────────────────────────────────────
  if (exName) {
    if (cardName === exName) {
      score += 0.45;
    } else if (cardName.includes(exName)) {
      score += 0.3;
    } else {
      const tokens = exName.split(/\s+/).filter(Boolean);
      const hits = tokens.filter((t) => cardName.includes(t)).length;
      if (tokens.length) score += 0.25 * (hits / tokens.length);
    }
  }

  // ── Game preference ──────────────────────────────────────────────
  const preferredGame = normalizeGameName(extracted?.game);
  if (preferredGame && card?.game === preferredGame) score += 0.1;

  score = Math.max(0, Math.min(0.99, score));
  return { confidence: score, confidencePct: Math.round(score * 100) };
}

async function extractCardsWithAnthropic({ apiKey, base64Image, mediaType, hintedGame }) {
  const hintLine = hintedGame ? `\nHint: the user expects the game "${hintedGame}" - use this only as a tiebreaker.` : "";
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

async function searchCardsByGameFromCatalog(q, game = "MTG", requestedLanguage = "EN") {
  const gameKey = toCatalogGameKey(game);
  const { CatalogSet, CatalogCard, CatalogPrinting, CatalogVariant } = getCatalogModels(gameKey);
  const languageCandidates = getCatalogLanguageCandidates(requestedLanguage);
  const languageUpperCandidates = languageCandidates.variantUpper;
  const normalized = normalizeScoreText(q);
  const compact = compactScoreText(q);
  if (!normalized) return [];

  // ── Direct printing lookup for card‑code queries (e.g. OP01‑001, P‑001) ─
  const codePattern = /^[A-Z]{2,5}\d{1,2}[A-Z]?-?\d{1,3}[A-Z]?$/i;
  const simpleCodePattern = /^[A-Z]+-\d{1,3}[A-Z]?$/i;
  const isPokemonNumber = /^\d{1,3}\/\d{1,3}$/.test(q);

  if (!isPokemonNumber && (codePattern.test(q) || simpleCodePattern.test(q))) {
    const printing = await CatalogPrinting.findOne({
      game: gameKey,
      $or: [
        { "providerPrintIds.externalId": q },
        { "providerPrintIds.optcgCardId": q },
        { "providerPrintIds.externalId": q.toUpperCase() },
      ],
    }).lean();

    if (printing) {
      const card = await CatalogCard.findOne({ oracleKey: printing.oracleKey }).lean();
      if (card) {
        const setDoc = await CatalogSet.findOne({ setKey: printing.setKey }).lean();
        const variantRows = await CatalogVariant.find({
          printingKey: printing.printingKey,
          language: { $in: languageUpperCandidates },
        }).limit(20).lean();
        const variant = pickPreferredCatalogVariant(variantRows, requestedLanguage);
        const languageLower = String(variant.language || languageCandidates.requestedLower || "en").toLowerCase();
        const languageUpper = String(variant.language || languageUpperCandidates[0] || "EN").toUpperCase();
        const locImage = getLocalizedText(card.imageUrls, languageLower) || getLocalizedText(card.imageUrls, "en") || "";
        const imageUrl = variant.imageOverride?.normal || variant.imageOverride?.large || printing.images?.normal || locImage || "";
        const apiIdBase = resolveCatalogProviderApiId({ card, printing }) || printing.printingKey || card.oracleKey || "";
        const variantTag = [variant.finish, variant.rarity, variant.edition, variant.artVersion]
          .map(v => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
          .filter(Boolean).join("-");
        const apiId = variant.variantKey ? `${apiIdBase}@${languageUpper}${variantTag ? `|${variantTag}` : ""}` : apiIdBase;

        return [{
          apiId,
          oracleId: card.oracleKey || "",
          englishName: getLocalizedText(card.names, "en") || card.canonicalName || "",
          name: getLocalizedText(card.names, languageLower) || getLocalizedText(card.names, "en") || card.canonicalName || "",
          set: setDoc?.setName || "",
          setCode: setDoc?.setCode || "",
          game,
          language: languageUpper,
          imageUrl,
          typeLine: printing.metadata?.typeLine || card.cardType || "",
          rarity: variant.rarity || card.rarityHint || "",
          number: printing.number || "",
          description: getLocalizedText(card.effects, languageLower) || getLocalizedText(card.effects, "en") || "",
          marketPrice: null,
          marketPriceCurrency: "",
          marketPriceSource: "",
          cardmarketUrl: "",
          printKey: printing.printingKey || "",
        }];
      }
    }
  }

  // ── Pokémon collector‑number lookup (e.g. 271/217) ─────────────────
  if (/^\d{1,3}\/\d{1,3}$/.test(q) && gameKey === 'pokemon') {
    const pureNumber = q.split('/')[0];
    const printing = await CatalogPrinting.findOne({
      game: 'pokemon',
      number: pureNumber,
    }).lean();

    if (printing) {
      const card = await CatalogCard.findOne({ oracleKey: printing.oracleKey }).lean();
      if (card) {
        const setDoc = await CatalogSet.findOne({ setKey: printing.setKey }).lean();
        const variantRows = await CatalogVariant.find({
          printingKey: printing.printingKey,
          language: { $in: languageUpperCandidates },
        }).limit(20).lean();
        const variant = pickPreferredCatalogVariant(variantRows, requestedLanguage);
        const languageLower = String(variant.language || languageCandidates.requestedLower || 'en').toLowerCase();
        const languageUpper = String(variant.language || languageUpperCandidates[0] || 'EN').toUpperCase();
        const locImage = getLocalizedText(card.imageUrls, languageLower) || getLocalizedText(card.imageUrls, 'en') || '';
        const imageUrl = variant.imageOverride?.normal || variant.imageOverride?.large || printing.images?.normal || locImage || '';
        const apiIdBase = resolveCatalogProviderApiId({ card, printing }) || printing.printingKey || card.oracleKey || '';
        const variantTag = [variant.finish, variant.rarity, variant.edition, variant.artVersion]
          .map(v => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''))
          .filter(Boolean).join('-');
        const apiId = variant.variantKey ? `${apiIdBase}@${languageUpper}${variantTag ? `|${variantTag}` : ''}` : apiIdBase;

        return [{
          apiId,
          oracleId: card.oracleKey || '',
          englishName: getLocalizedText(card.names, 'en') || card.canonicalName || '',
          name: getLocalizedText(card.names, languageLower) || getLocalizedText(card.names, 'en') || card.canonicalName || '',
          set: setDoc?.setName || '',
          setCode: setDoc?.setCode || '',
          game,
          language: languageUpper,
          imageUrl,
          typeLine: printing.metadata?.typeLine || card.cardType || '',
          rarity: variant.rarity || card.rarityHint || '',
          number: printing.number || '',
          description: getLocalizedText(card.effects, languageLower) || getLocalizedText(card.effects, 'en') || '',
          marketPrice: null,
          marketPriceCurrency: '',
          marketPriceSource: '',
          cardmarketUrl: '',
          printKey: printing.printingKey || '',
        }];
      }
    }
  }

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
    CatalogVariant.find({
      printingKey: { $in: printingKeys },
      language: { $in: languageUpperCandidates },
    }).limit(1200).lean(),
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
      const localizedName = getLocalizedText(card.names, lang)
        || getLocalizedText(card.names, "en")
        || card.canonicalName || "";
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

async function searchCardsByGame(q, game = "MTG", requestedLanguage = "EN") {
  if (!String(q || "").trim()) return [];
  try {
    if (CATALOG_SEARCH_READS_ENABLED) {
      try {
        const catalogResults = await searchCardsByGameFromCatalog(q, game, requestedLanguage);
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
          cost: c.attributes?.energy ?? c.cost ?? c.energy_cost ?? c.energy,
          might: c.attributes?.might ?? c.might ?? c.base_might,
          power: c.attributes?.power ?? c.power,
          domains: Array.isArray(c.classification?.domain) ? c.classification.domain : [],
          description: c.text?.plain || c.text || c.rules_text || c.description,
          cardmarketUrl: buildRiftboundCardmarketUrl(c),
        }, game, "EN"));
      }
    }

    else if (game === "One Piece") {
      const query = String(q || "").trim();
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

      if (/^[A-Za-z]+-\d+/.test(q)) {
        endpoints.push(`https://www.optcgapi.com/api/cards/${encodeURIComponent(q)}`);
        endpoints.push(`https://optcgapi.com/api/cards/${encodeURIComponent(q)}`);
      }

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
          color: c.color, card_color: c.card_color,
          cost: c.card_cost ?? c.cost, card_cost: c.card_cost,
          power: c.card_power ?? c.power, card_power: c.card_power,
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

    return filterCardsByRequestedLanguage(results, requestedLanguage);
  } catch (err) {
    throw err;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Routes
// ─────────────────────────────────────────────────────────────────────────────

router.get("/api/search-card", async (req, res) => {
  const { q = "", game = "MTG", allGames = "false", lang = "EN", limit = "", offset = "" } = req.query;
  const langUpper = String(lang || "EN").toUpperCase();
  if (!q.trim()) return res.json([]);

  const parsedLimit    = Number(limit);
  const parsedOffset   = Math.max(0, Number(offset) || 0);
  const wantsPagination = String(limit) !== "" || String(offset) !== "";
  const pageLimit = wantsPagination
    ? Math.max(1, Math.min(2000, Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 120))
    : Infinity;
  const allGamesEnabled = String(allGames).toLowerCase() === "true";
  const cacheKey = `${String(q).trim().toLowerCase()}|${String(game)}|${langUpper}|${allGamesEnabled ? "all" : "single"}|full`;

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
      const gamesToSearch = ["MTG", "Pokémon", "Lorcana", "Riftbound", "One Piece"];
      const merged = new Map();
      const settledResults = await Promise.allSettled(gamesToSearch.map(g => searchCardsByGame(q, g, langUpper)));
      settledResults.forEach((state, idx) => {
        if (state.status !== "fulfilled") return;
        const g = gamesToSearch[idx];
        for (const card of state.value || []) {
          const key = String(card?.apiId || `${card?.name}-${card?.setCode}-${card?.game || g}`);
          if (!merged.has(key)) merged.set(key, card);
        }
      });
      const isCjkQueryAll = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff66-\uff9f]/.test(String(q));
      const CJK_NATIVE_GAMES = new Set(["Pokémon", "One Piece", "MTG"]);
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

    const results = await searchCardsByGame(q, game, langUpper);
    const isCjkQuery = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff66-\uff9f]/.test(String(q));
    const scored = (results || []).map(card => ({ card, score: scoreSearchCardResult(card, q) }));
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
  // ── Daily scan limit check ──────────────────────────────────────────────
  const { enforceScanLimit, refundScanLimit } = require('../lib/scanLimit');
  if (!req.principal || req.principal.isAnonymous) {
    return res.status(401).json({ error: "Sign in to use the scanner" });
  }
  const scanCheck = await enforceScanLimit(req.principal.userId);
  if (!scanCheck.allowed) {
    return res.status(402).json({ error: scanCheck.reason });
  }
  const { game = "", lang = "EN" } = req.body || {};
  if (!req.file?.buffer) return res.status(400).json({ error: "Missing image file" });

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "Vision scanner not configured", detail: "ANTHROPIC_API_KEY is not set on the server." });

  try {
    // Resize to max 1024px on the longest side before sending to the vision API.
    // Typical phone photos are 3–12MP; this alone cuts token count 4–8x.
    const sharp = require("sharp");
    const SCAN_MAX_PX = 1024;
    let imageBuffer = req.file.buffer;
    try {
      const meta = await sharp(imageBuffer).metadata();
      if ((meta.width || 0) > SCAN_MAX_PX || (meta.height || 0) > SCAN_MAX_PX) {
        imageBuffer = await sharp(imageBuffer)
          .resize(SCAN_MAX_PX, SCAN_MAX_PX, { fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
      }
    } catch {
      // If sharp fails (e.g. unsupported format) fall back to the original buffer
    }
    const mediaType   = detectImageMediaType(imageBuffer, req.file.mimetype);
    const base64Image = imageBuffer.toString("base64");
    const extractions = await extractCardsWithAnthropic({ apiKey, base64Image, mediaType, hintedGame: game || "" });
    const gamesToSearch = ["MTG", "Pokémon", "Lorcana", "Riftbound", "One Piece"];

    const detections = await Promise.all(extractions.map(async (extracted) => {
      const rawQueries = buildVisionQueries(extracted);

      // Build fallback queries that drop the set code if the combined query fails
      const effectiveQueries = [];
      for (const q of rawQueries) {
        effectiveQueries.push(q);
        if (q.includes(" ")) {
          const fallback = q.split(" ").slice(0, -1).join(" ");
          if (fallback) effectiveQueries.push(fallback);
        }
      }
      const mergedMap = new Map();
      const preferredGame = normalizeGameName(extracted.game) || game || "";
      const otherGames = gamesToSearch.filter(g => g !== preferredGame);
      const orderedGames = preferredGame ? [preferredGame, ...otherGames] : gamesToSearch;

      // ── Debug (optional): log search attempts ─────────────────────
      console.log('[scan] queries for', extracted.name, extracted.code, ':', effectiveQueries);
      for (const q of effectiveQueries) {
          for (const g of orderedGames) {
              let res;
              try { res = await searchCardsByGame(q, g); } catch { res = []; }
              console.log(`[scan] search q="${q}" game=${g} returned ${res.length} cards`);
              for (const c of res.slice(0, 3)) console.log(`  - ${c.name} (${c.game}) conf ${scoreVisionCandidate(c, extracted).confidencePct}%`);
          }
      }
      // ── End debug ─────────────────────────────────────────────────

      for (const q of effectiveQueries) {
          for (const g of orderedGames) {
              let result;
              try { result = await searchCardsByGame(q, g); } catch { result = []; }
              for (const card of result || []) {
                  const key = String(card?.apiId || `${card?.name}-${card?.setCode}-${card?.game}`);
                  const score = scoreVisionCandidate(card, extracted);
                  // ── Skip irrelevant matches ──────────────────────
                  if (score.confidence < 0.25) continue;
                  const enriched = { ...card, ...score };
                  const existing = mergedMap.get(key);
                  if (!existing || enriched.confidence > existing.confidence) mergedMap.set(key, enriched);
              }
              //if (mergedMap.size >= 12) break;
          }
          //if (mergedMap.size >= 12) break;
      }

      const ranked = Array.from(mergedMap.values())
          .sort((a, b) => b.confidence - a.confidence)
          .slice(0, 12);
      return { extracted, effectiveQueries, matches: ranked, bestConfidence: ranked[0]?.confidence || 0, bestConfidencePct: ranked[0]?.confidencePct || 0 };
    }));

    const primary = detections[0] || { matches: [], effectiveQueries: [] };

    // If no match across all detections has confidence >= 75%, refund the scan use.
    const hasHighConfidence = detections.some((d) =>
      Array.isArray(d.matches) && d.matches.some((m) => (m.confidence || 0) >= 0.75)
    );
    if (!hasHighConfidence) {
      refundScanLimit(req.principal.userId).catch(() => {});
    }

    res.json({
      source: "vision", detections,
      game: detections[0]?.extracted?.game || game || "all",
      queryUsed: primary.effectiveQueries?.[0] || "", queries: primary.effectiveQueries || [],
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
    await appendScanFeedback({
      type: "broken-cardmarket-link", ts: new Date().toISOString(),
      game: String(game || "").slice(0, 50), cardName: String(cardName || "").slice(0, 200),
      setCode: String(setCode || "").slice(0, 50), cardmarketUrl: String(cardmarketUrl || "").slice(0, 500),
      userId: String(userId || "").slice(0, 100),
    });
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
  const { game = "MTG", lang = "EN", sort = "code", q: query = "" } = req.query;
  const langUpper = String(lang || "EN").toUpperCase();
  const cacheKey = buildSetListCacheKey({ game, langUpper, sort, query });
  const pokemonGame = isPokemonGame(game);

  const cachedSets = getSetListCache(cacheKey);
  if (cachedSets) {
    if (!pokemonGame || hasCompletePokemonSetData(cachedSets)) {
      return res.json(cachedSets);
    }
    setListCache.delete(cacheKey);
  }

  try {
    const catalogSets = await loadSetsForResponse({ game, langUpper, sort, query });
    if (catalogSets.length) {
      if (!pokemonGame || hasCompletePokemonSetData(catalogSets)) {
        setSetListCache(cacheKey, catalogSets);
      } else {
      }
      return res.json(catalogSets);
    }
    if (CATALOG_SET_READS_ENABLED) {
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
        sets = sets.map(s => ({ ...s, englishName: s.name }));
      }
    } else if (game === "Pokémon") {
      const locale = getTcgdexLocale(langUpper);
      let r = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/`);
      if (!r.ok && locale !== "en") r = await fetch("https://api.tcgdex.net/v2/en/sets/");
      if (r.ok) {
        const data = await r.json();
        sets = (data || []).map(set => normalizeSetItem({
          id: set.id, name: getPokemonSetDisplayName(set.id, set.name), code: set.id,
          logo: set.logo, releaseDate: set.releaseDate, cardCount: set.cardCount,
        }, game, langUpper));
        sets = sets.filter((set) => !isPokemonPocketSet({
          setCode: set?.code,
          setLogo: set?.iconUrl,
          setName: set?.name,
        }));
        sets = sets.map(s => ({ ...s, englishName: s.name }));
      }
    } else if (game === "Lorcana") {
      const r = await fetch("https://api.lorcana-api.com/bulk/sets");
      if (r.ok) {
        const data = await r.json();
        sets = (data || []).map(set => normalizeSetItem({
          id: set.set_num, Name: set.Name, Set_ID: set.Set_ID, Release_Date: set.Release_Date, Cards: set.Cards,
        }, game, langUpper));
        sets = sets.map(s => ({ ...s, englishName: s.name }));
      }
    } else if (game === "Riftbound") {
      const r = await fetch("https://api.riftcodex.com/sets");
      if (r.ok) {
        const data = await r.json();
        sets = (data.items || []).map(set => normalizeSetItem({
          set_id: set.set_id, name: set.name, published_on: set.published_on, card_count: set.card_count,
        }, game, langUpper));
        sets = sets.map(s => ({ ...s, englishName: s.name }));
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
        sets = dedupeOnePieceSets(sets.map(s => ({ ...s, englishName: s.name })));
        sets = sortOnePieceSets(sets);
        sets = sets.map(s => ({ ...s, englishName: s.englishName || s.name }));
      }
    }

    if (sets.length) {
      const gameKey = toCatalogGameKey(game);
      const { CatalogSet, CatalogPrinting, CatalogVariant } = getCatalogModels(gameKey);
      const printingKeys = await CatalogVariant.distinct("printingKey", { game: gameKey, language: langUpper });
      if (printingKeys.length) {
        const setKeys = await CatalogPrinting.distinct("setKey", { game: gameKey, printingKey: { $in: printingKeys } });
        const validSetCodes = new Set(
          (await CatalogSet.find({ setKey: { $in: setKeys } }, { setCode: 1 }).lean())
            .map(s => s.setCode)
            .filter(Boolean)
        );
        if (validSetCodes.size) {
          sets = sets.filter(s => validSetCodes.has(s.code));
        } else {
          sets = [];
        }
      } else {
        // No variants at all for this language → no sets should be shown
        sets = [];
      }
    }

    if (!pokemonGame || hasCompletePokemonSetData(sets)) {
      setSetListCache(cacheKey, sets);
    } else {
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
      let catalogCards = await loadCatalogSetCards({
        game: String(game || "MTG"),
        setCode: String(setCode || ""),
        setName: String(setName || ""),
        lang: langUpper,
      });
      if (catalogCards.length) {
        if (game === "One Piece") {
          const setRefNormalized = normalizeOnePieceSetCode(firstNonEmpty(setCode, setName));
          const hasColorData = catalogCards.some((card) => String(card?.color || "").trim().length > 0);
          if (/^ST-\d{2,3}$/i.test(setRefNormalized) && !hasColorData) {
            catalogCards = await enrichOnePieceStarterDeckColors(catalogCards, setRefNormalized);
          }
        }
        return res.json(catalogCards);
      }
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
          cmc: c.cmc, mv: c.cmc, power: c.power, strength: c.toughness,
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
        await persistCatalogSetMetadata({
          game,
          setCode: firstNonEmpty(data?.id, setRef),
          setName: getPokemonSetDisplayName(
            firstNonEmpty(data?.id, setRef),
            firstNonEmpty(data?.name, setName)
          ),
          setLogo: data?.logo ? `${data.logo}.webp` : "",
          releaseDate: firstNonEmpty(data?.releaseDate, data?.release_date),
          language: pokemonImageLanguage,
        });
        cards = (data.cards || []).map(c => normalizeCardItem({
          id: c.id, name: c.name, set: c.set?.name, setCode: c.set?.id,
          tcgplayer: c.tcgplayer, cardmarket: c.cardmarket,
          imageUrl: c.image ? `${c.image}/high.webp` : "",
          types: c.types, rarity: c.rarity, localId: c.localId,
          hp: c.hp, flavorText: c.flavorText, attacks: c.attacks,
        }, game, pokemonImageLanguage, { setCode: setRef, setName, requestedLanguage: langUpper, imageLanguage: pokemonImageLanguage }));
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
          cost: c.attributes?.energy ?? c.cost ?? c.energy_cost ?? c.energy,
          might: c.attributes?.might ?? c.might ?? c.base_might,
          power: c.attributes?.power ?? c.power,
          domains: Array.isArray(c.classification?.domain) ? c.classification.domain : [],
          description: c.text?.plain || c.text || c.rules_text || c.description, cardmarketUrl: buildRiftboundCardmarketUrl(c),
        }, game, "EN", { setCode: setRef, setName, requestedLanguage: langUpper, imageLanguage: "EN" }));
      }
    } else if (game === "One Piece") {
      const normalizedSetRef = normalizeOnePieceSetCode(setRef) || String(setRef || "").toUpperCase();
      const onePieceUrls = [];
      if (/^ST-\d{2,3}$/i.test(normalizedSetRef)) {
        onePieceUrls.push(`https://www.optcgapi.com/api/decks/${encodeURIComponent(normalizedSetRef)}`);
        onePieceUrls.push(`https://optcgapi.com/api/decks/${encodeURIComponent(normalizedSetRef)}`);
      }
      onePieceUrls.push(`https://www.optcgapi.com/api/sets/filtered/?set_id=${encodeURIComponent(setRef)}`);
      onePieceUrls.push(`https://optcgapi.com/api/sets/filtered/?set_id=${encodeURIComponent(setRef)}`);

      let cardList = [];
      for (const url of onePieceUrls) {
        try {
          const r = await fetch(url);
          if (!r.ok) continue;
          const data = await r.json();
          const candidate = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
          if (candidate.length) {
            cardList = candidate;
            break;
          }
        } catch {
          // Fallback URL chain continues.
        }
      }

      cards = cardList.map(c => normalizeCardItem({
        id: c.id, card_id: c.card_id, card_set_id: c.card_set_id,
        name: c.name, card_name: c.card_name,
        set: c.set, setName: c.setName, set_name: c.set_name, set_id: c.set_id, setId: c.setId,
        image_url: c.image_url, imageUrl: c.imageUrl, card_image: c.card_image,
        color: c.color, card_color: c.card_color, cardColor: c.cardColor,
        cost: c.card_cost ?? c.cost, card_cost: c.card_cost,
        power: c.card_power ?? c.power, card_power: c.card_power,
        price: c.price, prices: c.prices, tcgplayer: c.tcgplayer, cardmarket: c.cardmarket,
        cardmarketUrl: buildOptcgCardmarketUrl(c),
        card_type: c.card_type, type: c.type, rarity: c.rarity,
        localId: c.card_set_id || "",
        number: c.card_set_id ? parseInt(String(c.card_set_id).split("-")[1], 10) || "" : "",
        description: c.description, effect: c.effect, text: c.text, card_effect: c.card_effect, card_text: c.card_text,
      }, game, "EN", { setCode: setRef, setName, requestedLanguage: langUpper, imageLanguage: "EN" }));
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
    if (!variants.length) {
      if (game === "Pokémon" || game === "Pokemon") {
        const languageFromApiId = String(apiId || "").match(/@([A-Z]{2,3})/i)?.[1] || "EN";
        const providerFallback = await loadPokemonProviderPriceSources({ apiId, language: languageFromApiId });
        if (providerFallback) return res.json(providerFallback);
      }
      return next();
    }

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

    if (!response.sources.length && (game === "Pokémon" || game === "Pokemon")) {
      const languageFromApiId = String(apiId || "").match(/@([A-Z]{2,3})/i)?.[1] || "EN";
      const providerFallback = await loadPokemonProviderPriceSources({ apiId, language: languageFromApiId });
      if (providerFallback) return res.json(providerFallback);
    }

    return res.json(response.sources.length ? response : { sources: [] });
  } catch (err) {
    console.error(`[card-prices] error game=${game} name="${name}" apiId="${apiId}" setCode="${setCode}":`, err.message);
    return res.json({ sources: [] });
  }
});

scheduleSetListPrewarm();

module.exports = router;