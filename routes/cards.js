// ─── Routes: Card CRUD, Stats, pHash ─────────────────────────────────────────

const { Router } = require("express");
const { Card, ListModel, CardImageHash, CatalogSet, CatalogCard, CatalogPrinting, CatalogVariant } = require("../lib/db");
const { dhash: computeDhash, hammingDistance, THRESHOLD } = require("../lib/phash");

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

  for (const [gameKey, gameCards] of byGame.entries()) {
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

    if (!printingOr.length) continue;

    const printings = await CatalogPrinting.find({
      game: gameKey,
      $or: printingOr,
    }).lean();
    if (!printings.length) continue;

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
      const providerApiId = resolveCatalogProviderApiId({ card: catalogCard, printing });
      const variantTag = [variant.finish, variant.rarity, variant.edition, variant.artVersion]
        .map((value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
        .filter(Boolean)
        .join("-");
      const publicApiId = variant.variantKey
        ? `${providerApiId}@${language}${variantTag ? `|${variantTag}` : ""}`
        : providerApiId;

      const setDoc = setByKey.get(String(printing.setKey || ""));
      const enriched = {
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
        rarity: String(variant.rarity || catalogCard.rarityHint || ""),
        description: getLocalizedText(catalogCard.effects, language.toLowerCase()) || "",
        englishName: getLocalizedText(catalogCard.names, "en") || catalogCard.canonicalName || "",
        apiId: publicApiId || providerApiId || "",
        variantLabel: String(variant.variantLabel || ""),
        artVariantLabel: String(variant.artVariantLabel || ""),
        variantType: String(variant.artVersion || ""),
        price: variant.price,
        priceHistory: variant.priceHistory,
        marketPrice: variant.priceStatus?.market ?? null,
        marketPriceCurrency: variant.priceStatus?.currency ?? "",
        marketPriceSource: variant.priceStatus?.source ?? "",
      };

      // Store exact match by publicApiId (variant‑aware)
      if (publicApiId) exactApiMap.set(publicApiId, enriched);

      // Fallback key (setCode + number + language) – this is generic and could be shared by variants.
      // We'll still store it, but only use it if no exact match exists.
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
      // 1) Exact match by full publicApiId
      const cardApiId = String(card?.apiId || "").trim();
      const exact = exactApiMap.get(cardApiId);
      if (exact) {
        enrichedByKey.set(String(card?._id || card?.cardId || ""), exact);
        continue;
      }

      // 2) For games that do not use variant‑specific apiIds (MTG, Pokémon, YGO, Lorcana, Riftbound),
      //    we allow the generic fallback.  For One Piece, the apiId contains the variant, so if
      //    we didn't find an exact match we keep the card as‑is to avoid mixing up variants.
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
      // For One Piece, fallback is intentionally skipped → the card keeps its original data.
    }
  }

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
  return payload;
}

// ── Card CRUD ─────────────────────────────────────────────────────────────────

router.get("/api/cards", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const filter = { userId };
    if (req.query.listId) filter.listId = req.query.listId;
    else if (req.query.list) filter.list = req.query.list;
    const cards = await Card.find(filter).sort({ createdAt: -1 });
    const enrichedCards = await enrichOwnedCards(cards);
    res.json(enrichedCards);
  } catch (err) {
    console.error("[cards] GET error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/cards", async (req, res) => {
  try {
    if (!req.body.userId) return res.status(400).json({ error: "Missing userId" });
    const payload = ensureCardIdentity(req.body);
    const card = await Card.create(payload);
    console.log(`[cards] POST userId=${req.body.userId} name="${req.body.name}" game=${req.body.game} id=${card._id}`);
    res.status(201).json(card);
  } catch (err) {
    console.error(`[cards] POST error userId=${req.body?.userId}:`, err.message);
    res.status(400).json({ error: err.message });
  }
});

router.put("/api/cards/:id", async (req, res) => {
  try {
    if (!req.body.userId) return res.status(400).json({ error: "Missing userId" });
    const payload = ensureCardIdentity(req.body);
    const card = await Card.findOneAndUpdate(
      { _id: req.params.id, userId: req.body.userId },
      payload,
      { new: true, runValidators: true }
    );
    if (!card) return res.status(404).json({ error: "Card not found" });
    console.log(`[cards] PUT id=${req.params.id} userId=${req.body.userId} name="${card.name}"`);
    res.json(card);
  } catch (err) {
    console.error(`[cards] PUT error id=${req.params.id}:`, err.message);
    res.status(400).json({ error: err.message });
  }
});

router.delete("/api/cards/:id", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const card = await Card.findOneAndDelete({ _id: req.params.id, userId });
    if (!card) return res.status(404).json({ error: "Card not found" });
    console.log(`[cards] DELETE id=${req.params.id} userId=${userId} name="${card.name}"`);
    res.json({ success: true });
  } catch (err) {
    console.error(`[cards] DELETE error id=${req.params.id}:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Stats ─────────────────────────────────────────────────────────────────────

router.get("/api/stats", async (req, res) => {
  try {
    const userId = req.query.userId;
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
