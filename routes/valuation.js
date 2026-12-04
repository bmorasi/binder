// ─── Routes: Collection valuation & exchange rates ────────────────────────────

const { Router } = require("express");
const {
  Card,
  ListModel,
  CollectionSnapshot,
} = require("../lib/db");
const { findTcgplayerMarketPrice } = require("../lib/tcgplayer");
const { toCatalogGameKey } = require("../lib/catalogKeys");
const { getCatalogModels } = require("../lib/catalogStore");

const { resolveUserId } = require("../lib/auth");

const router = Router();

// ── Concurrency helper ─────────────────────────────────────────────────────────
async function pLimit(tasks, limit = 10) {
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < tasks.length) {
      const i = idx++;
      results[i] = await tasks[i]().catch(() => null);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

function normalizeTagToken(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseVariantTagFromApiId(apiId) {
  const raw = String(apiId || "").trim();
  if (!raw.includes("|")) return null;

  const afterPipe = raw.split("|")[1] || "";
  const parts = afterPipe.split("-").map(normalizeTagToken).filter(Boolean);
  if (!parts.length) return null;

  return {
    finish: parts[0] || "",
    rarity: parts[1] || "",
    edition: parts[2] || "",
    artVersion: parts[3] || "",
  };
}

function extractVariantMarketPrice(variant) {
  if (!variant) return null;

  const statusMarket = Number(variant.priceStatus?.market);
  const statusCurrency = String(variant.priceStatus?.currency || "").toUpperCase();
  if (Number.isFinite(statusMarket) && statusMarket > 0 && statusCurrency) {
    return { price: statusMarket, currency: statusCurrency };
  }

  const sources = variant.price?.sources || {};
  for (const payload of Object.values(sources)) {
    const market = Number(payload?.market ?? payload?.price ?? payload?.marketPrice);
    const currency = String(payload?.currency || "").toUpperCase();
    if (Number.isFinite(market) && market > 0 && currency) {
      return { price: market, currency };
    }
  }

  return null;
}

// ── Database price lookup ─────────────────────────────────────────────────────
async function lookupCatalogVariantPrice(card) {
  try {
    const game = toCatalogGameKey(card.game);   // now always matches the catalog
    const { CatalogPrinting, CatalogVariant } = getCatalogModels(game);
    const apiId = String(card.apiId || "").trim();
    const setCode = String(card.setCode || "").trim();
    const number = String(card.number || card.localId || "").trim();
    const language = String(card.language || "EN").toUpperCase();
    const foil = !!card.foil;

    const providerIdCandidates = [];
    if (apiId) {
      providerIdCandidates.push(apiId);
      const base = apiId.split("@")[0].split("|")[0];
      if (base !== apiId) providerIdCandidates.push(base);
    }
    if (setCode && number) {
      providerIdCandidates.push(`${setCode}-${number}`);
    }

    if (!providerIdCandidates.length) return null;

    const orConditions = [];
    for (const candidate of providerIdCandidates) {
      orConditions.push(
        { "providerPrintIds.externalId": candidate },
        { "providerPrintIds.optcgCardId": candidate },
        { "providerPrintIds.apiId": candidate },
        { "providerPrintIds.scryfallId": candidate },
        { "providerPrintIds.cardId": candidate }
      );
    }

    let printingDoc = await CatalogPrinting.findOne({
      game: game,
      $or: orConditions,
    }).lean();

    if (!printingDoc && setCode && number) {
      printingDoc = await CatalogPrinting.findOne({
        game: game,
        setKey: `${game}:${setCode.toLowerCase()}`,
        number: number,
      }).lean();
    }

    if (!printingDoc) return null;

    const requestedTag = parseVariantTagFromApiId(apiId);
    const requestedFinish = requestedTag?.finish || (foil ? "foil" : "normal");

    const candidates = await CatalogVariant.find({
      printingKey: printingDoc.printingKey,
      language: { $in: [language, language.toLowerCase()] },
    }).lean();

    if (!candidates.length) {
      return null;
    }

    // 1) Exact/near-exact variant tag match from apiId (most reliable).
    if (requestedTag) {
      for (const variant of candidates) {
        const finish = normalizeTagToken(variant.finish);
        const rarity = normalizeTagToken(variant.rarity);
        const edition = normalizeTagToken(variant.edition);
        const artVersion = normalizeTagToken(variant.artVersion);
        if (finish !== requestedTag.finish) continue;
        if (requestedTag.rarity && rarity && rarity !== requestedTag.rarity) continue;
        if (requestedTag.edition && edition && edition !== requestedTag.edition) continue;
        if (requestedTag.artVersion && artVersion && artVersion !== requestedTag.artVersion) continue;
        const matchedPrice = extractVariantMarketPrice(variant);
        if (matchedPrice) return matchedPrice;
      }
    }

    // 2) Legacy foil/normal fallback.
    for (const variant of candidates) {
      if (normalizeTagToken(variant.finish) !== normalizeTagToken(requestedFinish)) continue;
      const matchedPrice = extractVariantMarketPrice(variant);
      if (matchedPrice) return matchedPrice;
    }

    // 3) Any priced variant for this printing in requested language.
    for (const variant of candidates) {
      const matchedPrice = extractVariantMarketPrice(variant);
      if (matchedPrice) return matchedPrice;
    }

    return null;
  } catch (err) {
    console.error("[lookupCatalogVariantPrice] error:", err.message);
    return null;
  }
}

// ── Collection value ───────────────────────────────────────────────────────────

router.get("/api/collection-value", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const reqListId   = String(req.query.listId   || "").trim();
    const reqListType = reqListId ? "list" : (req.query.listType === "wishlist" ? "wishlist" : "collection");

    const allCards  = await Card.find({ userId }).lean();
    const listMeta  = await ListModel.find({ userId }).lean();
    const wishlistIds = new Set(listMeta.filter((l) => l.isWishlist).map((l) => l.listId));

    let collectionCards;
    if (reqListId) {
      collectionCards = allCards.filter((c) => c.listId === reqListId);
    } else if (reqListType === "wishlist") {
      collectionCards = allCards.filter((c) => wishlistIds.has(c.listId));
    } else {
      collectionCards = allCards.filter((c) => !wishlistIds.has(c.listId));
    }

    // Unique cards for price lookup
    const uniqueCards = new Map();
    for (const card of collectionCards) {
      const key = `${card.game}|${card.apiId || card.name}`;
      if (!uniqueCards.has(key)) uniqueCards.set(key, card);
    }

    const uniqueList = Array.from(uniqueCards.values()).slice(0, 500);
    const priceTasks = uniqueList.map(card => async () => {
      const result = await lookupCatalogVariantPrice(card);
      return { key: `${card.game}|${card.apiId || card.name}`, result };
    });
    const priceResults = await pLimit(priceTasks, 10);

    const priceMap = new Map();
    for (const r of priceResults) {
      if (r?.result) priceMap.set(r.key, r.result);
    }

    let totalUSD = 0;
    let totalEUR = 0;
    const perGame = {};
    let pricedCount = 0;
    const breakdown = [];

    for (const card of collectionCards) {
      const key       = `${card.game}|${card.apiId || card.name}`;
      const priceData = priceMap.get(key);
      const qty       = Math.max(1, Number(card.quantity) || 1);
      if (priceData) {
        const lineValue = priceData.price * qty;
        if (!perGame[card.game]) perGame[card.game] = { usd: 0, eur: 0 };
        if (priceData.currency === "EUR") {
          totalEUR += lineValue;
          perGame[card.game].eur += lineValue;
        } else {
          totalUSD += lineValue;
          perGame[card.game].usd += lineValue;
        }
        pricedCount++;
        breakdown.push({
          name: card.name, game: card.game,
          price: priceData.price, currency: priceData.currency,
          quantity: qty, lineValue, listId: card.listId, list: card.list,
        });
      }
    }

    totalUSD = Math.round(totalUSD * 100) / 100;
    totalEUR = Math.round(totalEUR * 100) / 100;
    for (const g of Object.keys(perGame)) {
      perGame[g].usd = Math.round((perGame[g].usd || 0) * 100) / 100;
      perGame[g].eur = Math.round((perGame[g].eur || 0) * 100) / 100;
    }

    res.json({
      totalUSD, totalEUR, perGame,
      listType: reqListType, listId: reqListId,
      cardCount: collectionCards.length, pricedCount,
      uniquePriced: priceMap.size, breakdown,
    });
  } catch (err) {
    console.error("[collection-value] error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Snapshot ───────────────────────────────────────────────────────────────────

router.post("/api/collection-value/snapshot", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const { totalUSD = 0, totalEUR = 0, perGame = {}, cardCount = 0, pricedCount = 0 } = req.body;
    const listType = ["collection", "wishlist", "list"].includes(req.body.listType) ? req.body.listType : "collection";
    const listId   = String(req.body.listId || "").trim();

    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const scopeFilter = { userId, listType, listId, createdAt: { $gte: todayStart } };
    const exists = await CollectionSnapshot.findOne(scopeFilter).lean();
    if (exists) {
      await CollectionSnapshot.updateOne(
        { _id: exists._id },
        { $set: { totalUSD, totalEUR, perGame, cardCount, pricedCount } }
      );
      return res.json({ ok: true, updated: true });
    }

    const snapshot = await CollectionSnapshot.create({
      userId, listType, listId,
      totalUSD: Number(totalUSD) || 0,
      totalEUR: Number(totalEUR) || 0,
      perGame:  typeof perGame === "object" ? perGame : {},
      cardCount: Number(cardCount) || 0,
      pricedCount: Number(pricedCount) || 0,
    });
    res.json({ ok: true, updated: false, snapshot });
  } catch (err) {
    console.error("[collection-value/snapshot] error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/collection-value/history", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const reqListId = String(req.query.listId || "").trim();
    const listType  = reqListId ? "list" : (req.query.listType === "wishlist" ? "wishlist" : "collection");
    const filter    = { userId, listType, listId: reqListId };

    const snapshots = await CollectionSnapshot
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(90)
      .lean();

    res.json(snapshots.reverse());
  } catch (err) {
    console.error("[collection-value/history] error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Exchange rates ─────────────────────────────────────────────────────────────

let _fxCache    = null;
let _fxCachedAt = 0;

router.get("/api/exchange-rates", async (req, res) => {
  try {
    const TTL = 6 * 60 * 60 * 1000;
    if (_fxCache && Date.now() - _fxCachedAt < TTL) return res.json(_fxCache);
    const r = await fetch("https://api.frankfurter.app/latest?from=EUR&to=USD,GBP,JPY,CAD,AUD");
    if (!r.ok) return res.status(502).json({ error: "Upstream error" });
    const data = await r.json();
    _fxCache    = { EUR: 1, ...data.rates };
    _fxCachedAt = Date.now();
    res.json(_fxCache);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── TCGplayer market price ─────────────────────────────────────────────────────

router.get("/api/tcgplayer/market-price", async (req, res) => {
  try {
    const q       = String(req.query.q       || "").trim();
    const game    = String(req.query.game    || "MTG").trim();
    const setCode = String(req.query.setCode || "").trim();
    const number  = String(req.query.number  || "").trim();

    if (!q) return res.status(400).json({ error: "Missing q parameter." });

    const price = await findTcgplayerMarketPrice({ q, game, setCode, number });
    res.json(price);
  } catch (err) {
    res.status(502).json({
      error: err?.message || "Could not fetch market price from TCGplayer.",
      source: "tcgplayer",
    });
  }
});

module.exports = router;