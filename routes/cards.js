// ─── Routes: Card CRUD, Stats, pHash ─────────────────────────────────────────

const { Router } = require("express");
const { variantRarity } = require("../lib/catalogRarity");
const { Card, ListModel, CardImageHash } = require("../lib/db");
const { decodeHistory } = require("../lib/priceHistory");
const { dhash: computeDhash, hammingDistance, THRESHOLD } = require("../lib/phash");
const { toCatalogGameKey, getLocalizedText } = require("../lib/catalogKeys");
const { resolveUserId } = require("../lib/auth");
const { getCatalogModels } = require("../lib/catalogStore");

const { deriveStackKey } = require("../lib/cardStack");
const { pickVariantPrice } = require("../lib/priceSource");
const router = Router();

function compactIdentityPart(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function baseApiId(value) {
  return String(value || "").trim().split("@")[0].split("|")[0];
}

function resolveCatalogProviderApiId({ card = {}, printing = {} } = {}) {
  return String(
    printing.providerPrintIds?.optcgCardId
    || printing.providerPrintIds?.externalId
    || printing.providerPrintIds?.apiId
    || printing.providerPrintIds?.scryfallId
    || printing.providerPrintIds?.cardId
    || card.providerIds?.optcgId
    || card.providerIds?.externalId
    || ""
  );
}

// ── Catalog enrichment helpers ─────────────────────────────────────────────────

/** Build the $or conditions used to find CatalogPrintings for a batch of cards. */
function buildCatalogQueryConditions(gameKey, gameCards) {
  const apiBases = Array.from(new Set(gameCards.map((card) => baseApiId(card?.apiId)).filter(Boolean)));
  const setCodes = Array.from(new Set(gameCards.map((card) => String(card?.setCode || "").trim()).filter(Boolean)));
  const printingOr = [];
  if (apiBases.length) {
    printingOr.push({ printingKey: { $in: apiBases } });
    printingOr.push({ "providerPrintIds.externalId": { $in: apiBases } });
    printingOr.push({ "providerPrintIds.apiId": { $in: apiBases } });
    printingOr.push({ "providerPrintIds.scryfallId": { $in: apiBases } });
    printingOr.push({ "providerPrintIds.cardId": { $in: apiBases } });
    printingOr.push({ "providerPrintIds.optcgCardId": { $in: apiBases } });
  }
  return { apiBases, setCodes, printingOr };
}

/** Build the enriched data object for a single catalog variant. */
function buildEnrichedVariant({ variant, printing, catalogCard, setDoc, language }) {
  const providerApiId = resolveCatalogProviderApiId({ card: catalogCard, printing });
  const variantTag = [variant.finish, variant.rarity, variant.edition, variant.artVersion]
    .map((value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
    .filter(Boolean)
    .join("-");
  const publicApiId = variant.variantKey
    ? `${providerApiId}@${language}${variantTag ? `|${variantTag}` : ""}`
    : providerApiId;

  return {
    publicApiId,
    data: {
      name: getLocalizedText(catalogCard.names, language.toLowerCase()) || catalogCard.canonicalName || "",
      set: String(setDoc?.setName || ""),
      setCode: String(setDoc?.setCode || ""),
      number: String(printing.number || printing.metadata?.localId || ""),
      imageUrl: String(
        variant.imageOverride?.normal
        || variant.imageOverride?.large
        || printing.images?.normal
        || getLocalizedText(catalogCard.imageUrls, language.toLowerCase())
        || getLocalizedText(catalogCard.imageUrls, "en")
        || ""
      ),
      typeLine: String(printing.metadata?.typeLine || catalogCard.cardType || ""),
      rarity: variantRarity(variant, catalogCard),
      description: getLocalizedText(catalogCard.effects, language.toLowerCase()) || "",
      englishName: getLocalizedText(catalogCard.names, "en") || catalogCard.canonicalName || "",
      apiId: publicApiId || providerApiId || "",
      variantLabel: String(variant.variantLabel || ""),
      artVariantLabel: String(variant.artVariantLabel || ""),
      variantType: String(variant.artVersion || ""),
      price: variant.price,
      priceHistory: decodeHistory(variant.priceHistory),
      ...(() => {
        const picked = pickVariantPrice(variant);
        return {
          marketPrice: picked ? picked.price : (variant.priceStatus?.market ?? null),
          marketPriceCurrency: picked ? picked.currency : (variant.priceStatus?.currency ?? ""),
          marketPriceSource: picked ? picked.source : (variant.priceStatus?.source ?? ""),
        };
      })(),
      ...(Array.isArray(catalogCard.gameplayAttributes?.domains) && catalogCard.gameplayAttributes.domains.length
        ? { domains: catalogCard.gameplayAttributes.domains }
        : {}),
      ...(catalogCard.gameplayAttributes?.energy != null ? { energy: catalogCard.gameplayAttributes.energy } : {}),
      ...(catalogCard.gameplayAttributes?.might != null ? { might: catalogCard.gameplayAttributes.might } : {}),
      ...(catalogCard.gameplayAttributes?.power != null ? { power: catalogCard.gameplayAttributes.power } : {}),
    },
  };
}

async function enrichOwnedCards(cards = []) {
  const list = Array.isArray(cards) ? cards : [];
  if (!list.length) return list;

  const byGame = new Map();
  for (const card of list) {
    const gameKey = toCatalogGameKey(card?.game || "");
    if (!byGame.has(gameKey)) byGame.set(gameKey, []);
    byGame.get(gameKey).push(card);
  }

  const enrichedByKey = new Map();

  // Run per-game catalog lookups in parallel.
  await Promise.all(
    Array.from(byGame.entries()).map(async ([gameKey, gameCards]) => {
    const { CatalogSet, CatalogCard, CatalogPrinting, CatalogVariant } = getCatalogModels(gameKey);
    const { setCodes, printingOr } = buildCatalogQueryConditions(gameKey, gameCards);

    let setDocs = [];
    if (setCodes.length) {
      setDocs = await CatalogSet.find({
        game: gameKey,
        $or: [
          { setCode: { $in: setCodes } },
          { setCode: { $in: setCodes.map((value) => value.toUpperCase()) } },
          { setCode: { $in: setCodes.map((value) => value.toLowerCase()) } },
        ],
      }).lean();
      const setKeys = setDocs.map((setDoc) => String(setDoc.setKey || "")).filter(Boolean);
      if (setKeys.length) printingOr.push({ setKey: { $in: setKeys } });
    }

    if (!printingOr.length) return;

    const printings = await CatalogPrinting.find({
      game: gameKey,
      $or: printingOr,
    }).lean();
    if (!printings.length) return;

    const printingByKey = new Map(printings.map((printing) => [String(printing.printingKey || ""), printing]));
    const printingKeys = Array.from(printingByKey.keys());
    const oracleKeys = Array.from(new Set(printings.map((printing) => String(printing.oracleKey || "")).filter(Boolean)));
    const setByKey = new Map(setDocs.map((setDoc) => [String(setDoc.setKey || ""), setDoc]));

    const [variants, catalogCards] = await Promise.all([
      CatalogVariant.find({ printingKey: { $in: printingKeys } }).lean(),
      CatalogCard.find({ oracleKey: { $in: oracleKeys } }).lean(),
    ]);

    const cardByOracle = new Map(catalogCards.map((card) => [String(card.oracleKey || ""), card]));
    const exactApiMap = new Map();
    const fallbackMap = new Map();

    for (const variant of variants) {
      const printing = printingByKey.get(String(variant.printingKey || ""));
      const catalogCard = cardByOracle.get(String(printing?.oracleKey || ""));
      if (!printing || !catalogCard) continue;

      const language = String(variant.language || "en").toUpperCase();
      const setDoc = setByKey.get(String(printing.setKey || ""));
      const { publicApiId, data: enriched } = buildEnrichedVariant({ variant, printing, catalogCard, setDoc, language });

      if (publicApiId) exactApiMap.set(publicApiId, enriched);

      // Fallback key (setCode + number + language) – used only when no exact match exists.
      const fallbackKey = [
        gameKey,
        String(setDoc?.setCode || "").trim().toLowerCase(),
        String(printing.number || printing.metadata?.localId || "").trim().toLowerCase(),
        language,
      ].join("|");
      if (!fallbackMap.has(fallbackKey)) fallbackMap.set(fallbackKey, []);
      fallbackMap.get(fallbackKey).push(enriched);
    }

    for (const card of gameCards) {
      const cardApiId = String(card?.apiId || "").trim();
      const exact = exactApiMap.get(cardApiId);
      if (exact) {
        enrichedByKey.set(String(card?._id || card?.cardId || ""), exact);
        continue;
      }

      // For One Piece the apiId encodes the variant; skip generic fallback to avoid mixing variants.
      if (gameKey !== "onepiece") {
        const fallbackKey = [
          gameKey,
          String(card?.setCode || "").trim().toLowerCase(),
          String(card?.number || card?.localId || card?.cardSetId || "").trim().toLowerCase(),
          String(card?.language || "EN").toUpperCase(),
        ].join("|");
        const fallbacks = fallbackMap.get(fallbackKey);
        if (fallbacks && fallbacks.length) {
          enrichedByKey.set(String(card?._id || card?.cardId || ""), fallbacks[0]);
        }
      }
    }
  })
  );

  return list.map((card) => {
    const enriched = enrichedByKey.get(String(card?._id || card?.cardId || ""));
    return enriched ? { ...card.toObject?.() || card, ...enriched } : card;
  });
}

function deriveCardId(input = {}) {
  const explicit = String(input.cardId || "").trim();
  if (explicit) return explicit;

  const apiId = String(input.apiId || "").trim();
  if (apiId) return apiId;

  const game = compactIdentityPart(input.game || "MTG") || "mtg";
  const setCode = compactIdentityPart(input.setCode || input.set || "") || "set";
  const number = compactIdentityPart(input.number || input.localId || input.cardSetId || "") || "na";
  const name = compactIdentityPart(input.name || "") || "card";
  const lang = compactIdentityPart(input.language || "EN") || "en";
  const foil = input.foil ? "foil" : "normal";
  return `${game}:${setCode}:${number}:${name}:${lang}:${foil}`;
}

function deriveGroupId(input = {}) {
  const explicit = String(input.groupId || "").trim();
  if (explicit) return explicit;

  const printKey = String(input.printKey || "").trim();
  if (printKey) return printKey;

  const variantGroupKey = String(input.variantGroupKey || "").trim();
  if (variantGroupKey) return variantGroupKey;

  const base = baseApiId(input.apiId);
  if (base) return base;

  const game = compactIdentityPart(input.game || "MTG") || "mtg";
  const setCode = compactIdentityPart(input.setCode || input.set || "") || "set";
  const number = compactIdentityPart(input.number || input.localId || input.cardSetId || "") || "na";
  const name = compactIdentityPart(input.name || "") || "card";
  return `${game}:${setCode}:${number}:${name}`;
}

function ensureCardIdentity(input = {}) {
  const payload = { ...input };
  payload.cardId = deriveCardId(payload);
  payload.groupId = deriveGroupId(payload);
  payload.oracleId = String(payload.oracleId || "").trim();
  payload.stackKey = deriveStackKey(payload);
  return payload;
}

// ── Card CRUD ─────────────────────────────────────────────────────────────────

const CARD_WRITABLE_FIELDS = [
  "name", "set", "setCode", "game", "quantity", "condition", "language", "foil", "notes",
  "list", "listId", "imageUrl", "apiId", "cardId", "groupId", "oracleId", "typeLine", "rarity",
  "description", "priority", "maxPrice", "graded", "grade", "gradingCompany",
  "number", "localId", "cardSetId", "printKey", "variantGroupKey",
];
const MAX_QUANTITY = 9999;

// Only known fields are accepted; ids, owner and timestamps are never client-controlled.
function pickCardFields(body = {}) {
  const out = {};
  for (const key of CARD_WRITABLE_FIELDS) {
    if (body[key] !== undefined) out[key] = body[key];
  }
  if (out.quantity !== undefined) {
    const q = parseInt(String(out.quantity), 10);
    out.quantity = Number.isFinite(q) ? Math.min(MAX_QUANTITY, Math.max(1, q)) : 1;
  }
  for (const key of ["notes", "description", "name"]) {
    if (typeof out[key] === "string") out[key] = out[key].slice(0, key === "name" ? 200 : 2000);
  }
  return out;
}

const isDuplicateKey = (err) => err && (err.code === 11000 || /E11000/.test(String(err.message)));

router.get("/api/cards", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const filter = { userId };
    if (req.query.listId) filter.listId = req.query.listId;
    else if (req.query.list) filter.list = req.query.list;
    const cards = await Card.find(filter).sort({ createdAt: -1, _id: -1 }).lean();
    const enrichedCards = await enrichOwnedCards(cards);
    res.json(enrichedCards);
  } catch (err) {
    console.error("[cards] GET error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Adding a card that is already in the list adds to its quantity instead of failing
// on the unique (user, list, card) index. `?mode=set` replaces the quantity instead.
router.post("/api/cards", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const picked = pickCardFields(req.body);
    const payload = ensureCardIdentity({ ...picked, userId });
    const { quantity = 1, ...rest } = payload;
    delete rest.userId; delete rest.listId; delete rest.cardId; delete rest.stackKey;
    const filter = { userId, listId: payload.listId, cardId: payload.cardId, stackKey: payload.stackKey };
    const existing = await Card.exists(filter);
    const card = await Card.findOneAndUpdate(
      filter,
      { $setOnInsert: { ...rest, userId }, $inc: { quantity } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    if (card.quantity > MAX_QUANTITY) {
      card.quantity = MAX_QUANTITY;
      await card.save();
    }
    res.status(existing ? 200 : 201).json(card);
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ error: "You already have that card with the same condition, foil and language in this list." });
    console.error(`[cards] POST error:`, err.message);
    res.status(400).json({ error: err.message });
  }
});

router.put("/api/cards/:id", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const payload = ensureCardIdentity({ ...pickCardFields(req.body), userId });
    delete payload.userId;
    const card = await Card.findOneAndUpdate(
      { _id: req.params.id, userId },
      { $set: payload },
      { new: true, runValidators: true }
    );
    if (!card) return res.status(404).json({ error: "Card not found" });
    res.json(card);
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ error: "You already have that card with the same condition, foil and language in this list. Change its quantity instead." });
    console.error(`[cards] PUT error id=${req.params.id}:`, err.message);
    res.status(400).json({ error: err.message });
  }
});

router.delete("/api/cards/:id", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const card = await Card.findOneAndDelete({ _id: req.params.id, userId });
    if (!card) return res.status(404).json({ error: "Card not found" });
    res.json({ success: true });
  } catch (err) {
    console.error(`[cards] DELETE error id=${req.params.id}:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Stats ─────────────────────────────────────────────────────────────────────

router.get("/api/stats", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const filter = { userId };
    const [totalCards, totalCopiesResult, foilCount, collectionCount, wishlistCount, listCountsAgg] = await Promise.all([
      Card.countDocuments(filter),
      Card.aggregate([{ $match: filter }, { $group: { _id: null, total: { $sum: "$quantity" } } }]),
      Card.countDocuments({ ...filter, foil: true }),
      Card.countDocuments({ ...filter, list: "collection" }),
      Card.countDocuments({ ...filter, list: "wishlist" }),
      Card.aggregate([{ $match: filter }, { $group: { _id: "$list", count: { $sum: 1 } } }]),
    ]);
    const listCounts = (listCountsAgg || []).reduce((acc, item) => {
      if (item._id) acc[item._id] = item.count;
      return acc;
    }, {});
    res.json({
      totalCards,
      totalCopies: totalCopiesResult[0]?.total || 0,
      foilCount,
      collectionCount,
      wishlistCount,
      listCounts,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── pHash endpoints ───────────────────────────────────────────────────────────

router.get("/api/card-phash/similar", async (req, res) => {
  try {
    const game    = String(req.query.game    || "").trim();
    const apiId   = String(req.query.apiId   || "").trim().split("@")[0];
    const maxDist = Math.min(20, Math.max(0, parseInt(String(req.query.maxDist || "6"), 10)));
    if (!game || !apiId) return res.status(400).json({ error: "Missing game or apiId" });

    const anchor = await CardImageHash.findOne({ game, apiId }).lean();
    if (!anchor?.dhash) return res.status(404).json({ error: "No hash for this card" });

    const candidates = await CardImageHash.find({ game, dhash: { $ne: null } }).lean();
    const similar = candidates
      .map(c => ({ apiId: c.apiId, dhash: c.dhash, dist: hammingDistance(anchor.dhash, c.dhash) }))
      .filter(c => c.dist <= maxDist && c.apiId !== apiId)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 20);

    res.json({ anchor: { apiId, dhash: anchor.dhash }, similar, thresholds: THRESHOLD });
  } catch (err) {
    console.error("[/api/card-phash/similar]", err.message);
    res.status(500).json({ error: "Internal error" });
  }
});

router.get("/api/card-phash", async (req, res) => {
  try {
    const game  = String(req.query.game  || "").trim();
    const apiId = String(req.query.apiId || "").trim().split("@")[0];
    if (!game || !apiId) return res.status(400).json({ error: "Missing game or apiId" });

    const record = await CardImageHash.findOne({ game, apiId }).lean();
    if (!record) return res.status(404).json({ error: "Not found" });
    res.json({ apiId: record.apiId, dhash: record.dhash, computedAt: record.computedAt });
  } catch (err) {
    console.error("[/api/card-phash]", err.message);
    res.status(500).json({ error: "Internal error" });
  }
});

router.post("/api/card-phash", async (req, res) => {
  try {
    const game     = String(req.body.game     || "").trim();
    const apiId    = String(req.body.apiId    || "").trim().split("@")[0];
    const imageUrl = String(req.body.imageUrl || "").trim() || null;
    if (!game || !apiId) return res.status(400).json({ error: "Missing game or apiId" });

    let url = imageUrl;
    if (!url && game === "Pokémon") {
      try {
        const card = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(apiId)}`);
        if (card.ok) {
          const data = await card.json();
          url = data.image ? `${data.image}/high.webp` : null;
        }
      } catch {}
    }
    if (!url) return res.status(422).json({ error: "Could not resolve image URL" });

    const hash = await computeDhash(url);
    if (!hash) return res.status(422).json({ error: "Hash computation failed" });

    await CardImageHash.updateOne(
      { game, apiId },
      { $set: { game, apiId, imageUrl: url, dhash: hash, computedAt: new Date() } },
      { upsert: true }
    );
    res.json({ apiId, dhash: hash });
  } catch (err) {
    console.error("[POST /api/card-phash]", err.message);
    res.status(500).json({ error: "Internal error" });
  }
});

module.exports = router;
module.exports.pickCardFields = pickCardFields;
