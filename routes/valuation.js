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
const { pickVariantPrice, normalizePriceSource, currentPriceSource } = require("../lib/priceSource");
const { loadPokemonProviderPriceSources } = require("../lib/search/pokemonPrices");

// Older snapshots have no priceSource and count as "auto".
function priceSourceFilter(source) {
  return source === "auto" ? { priceSource: { $in: ["auto", null] } } : { priceSource: source };
}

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
  const hit = pickVariantPrice(variant);
  return hit ? { price: hit.price, currency: hit.currency } : null;
}

// ── Live price fallback ───────────────────────────────────────────────────────
// Used when the catalog has no synced price yet (for example a brand-new set).
// Mirrors what the card details modal shows. Cached so a refresh does not re-hit TCGdex.
const livePriceCache = new Map();
const LIVE_PRICE_TTL_MS = 60 * 60 * 1000;

function pickLiveSourcePrice(live, preferred) {
  const cm = live?.cardmarket?.variants?.normal || null;
  const cmPrice = cm ? Number(cm.trend ?? cm.avg7 ?? cm.avg1 ?? cm.avg ?? cm.avg30 ?? cm.low ?? cm.market) : NaN;
  const tcg = live?.tcgplayer?.variants?.normal || null;
  const tcgPrice = tcg ? Number(tcg.market) : NaN;
  const options = {
    cardmarket: Number.isFinite(cmPrice) && cmPrice > 0 ? { price: cmPrice, currency: "EUR" } : null,
    tcgplayer: Number.isFinite(tcgPrice) && tcgPrice > 0 ? { price: tcgPrice, currency: "USD" } : null,
  };
  if (preferred !== "auto" && options[preferred]) return options[preferred];
  return options.cardmarket || options.tcgplayer || null;
}

async function lookupLivePrice(card) {
  if (toCatalogGameKey(card.game) !== "pokemon") return null;
  const apiId = String(card.apiId || "").trim();
  if (!apiId) return null;
  const language = String(card.language || "EN").toUpperCase();
  const cacheKey = `${apiId}|${language}`;
  const hit = livePriceCache.get(cacheKey);
  let live;
  if (hit && hit.expiresAt > Date.now()) {
    live = hit.value;
  } else {
    live = await loadPokemonProviderPriceSources({ apiId, language }).catch(() => null);
    livePriceCache.set(cacheKey, { value: live, expiresAt: Date.now() + LIVE_PRICE_TTL_MS });
    if (livePriceCache.size > 2000) livePriceCache.delete(livePriceCache.keys().next().value);
  }
  return pickLiveSourcePrice(live, currentPriceSource());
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

    if (!providerIdCandidates.length) return { miss: "no id, set code or number on the card" };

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

    if (!printingDoc) return { miss: "card not found in the catalog" };

    const requestedTag = parseVariantTagFromApiId(apiId);
    const requestedFinish = requestedTag?.finish || (foil ? "foil" : "normal");

    let candidates = await CatalogVariant.find({
      printingKey: printingDoc.printingKey,
      language: { $in: [language, language.toLowerCase()] },
    }).lean();

    // No variant in the card's language: price from any language of the same printing.
    if (!candidates.length) {
      candidates = await CatalogVariant.find({ printingKey: printingDoc.printingKey }).lean();
    }
    if (!candidates.length) return { miss: "catalog has no variants for this card" };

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

    return { miss: "no price synced for this card yet" };
  } catch (err) {
    console.error("[lookupCatalogVariantPrice] error:", err.message);
    return { miss: "price lookup failed" };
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
    let liveBudget = 60; // cap live provider lookups per request; results are cached for an hour
    const priceTasks = uniqueList.map(card => async () => {
      let result = await lookupCatalogVariantPrice(card);
      if (result?.miss && liveBudget-- > 0) result = (await lookupLivePrice(card)) || result;
      return { key: `${card.game}|${card.apiId || card.name}`, result };
    });
    const priceResults = await pLimit(priceTasks, 10);

    const priceMap = new Map();
    const missReasons = new Map();
    for (const r of priceResults) {
      if (!r?.result) continue;
      if (r.result.miss) missReasons.set(r.key, r.result.miss);
      else priceMap.set(r.key, r.result);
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

    const unpriced = [];
    const seenUnpriced = new Set();
    for (const card of collectionCards) {
      const key = `${card.game}|${card.apiId || card.name}`;
      if (priceMap.has(key) || seenUnpriced.has(key)) continue;
      seenUnpriced.add(key);
      unpriced.push({
        name: card.name, game: card.game, setCode: card.setCode || "", number: card.number || "",
        reason: missReasons.get(key) || "not looked up (list is over 500 unique cards)",
      });
      if (unpriced.length >= 50) break;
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
      uniquePriced: priceMap.size, breakdown, unpriced,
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

    const { perGame = {}, cardCount = 0, pricedCount = 0 } = req.body;
    // A collection can never be worth less than nothing.
    const totalUSD = Math.max(0, Number(req.body.totalUSD) || 0);
    const totalEUR = Math.max(0, Number(req.body.totalEUR) || 0);
    const listType = ["collection", "wishlist", "list"].includes(req.body.listType) ? req.body.listType : "collection";
    const listId   = String(req.body.listId || "").trim();
    const priceSource = normalizePriceSource(req.body.priceSource);

    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const scopeFilter = { userId, listType, listId, createdAt: { $gte: todayStart }, ...priceSourceFilter(priceSource) };
    const exists = await CollectionSnapshot.findOne(scopeFilter).lean();
    if (exists) {
      await CollectionSnapshot.updateOne(
        { _id: exists._id },
        { $set: { totalUSD, totalEUR, perGame, cardCount, pricedCount } }
      );
      return res.json({ ok: true, updated: true });
    }

    const snapshot = await CollectionSnapshot.create({
      userId, listType, listId, priceSource,
      totalUSD,
      totalEUR,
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
    const filter    = { userId, listType, listId: reqListId, ...priceSourceFilter(normalizePriceSource(req.query.priceSource)) };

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
module.exports.pickLiveSourcePrice = pickLiveSourcePrice;