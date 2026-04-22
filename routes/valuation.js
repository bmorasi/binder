// ─── Routes: Collection valuation & exchange rates ────────────────────────────

const { Router } = require("express");
const { Card, ListModel, CollectionSnapshot } = require("../lib/db");
const { findTcgplayerMarketPrice } = require("../lib/tcgplayer");

const router = Router();

// ── Concurrency helper ─────────────────────────────────────────────────────────

async function pLimit(tasks, limit = 5) {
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

// ── Card price lookup ──────────────────────────────────────────────────────────

async function lookupCardPrice(game, apiId, name) {
  try {
    if (game === "MTG" && apiId) {
      const r = await fetch(`https://api.scryfall.com/cards/${encodeURIComponent(apiId)}`);
      if (!r.ok) return null;
      const card = await r.json();
      const usd = parseFloat(card.prices?.usd);
      if (Number.isFinite(usd) && usd > 0) return { price: usd, currency: "USD" };
      const eur = parseFloat(card.prices?.eur);
      if (Number.isFinite(eur) && eur > 0) return { price: eur, currency: "EUR" };
    } else if (game === "Pokémon") {
      const lookupId = apiId || "";
      if (!lookupId) return null;
      // Primary — TCGdex
      try {
        const r = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(lookupId)}`);
        if (r.ok) {
          const card = await r.json();
          const p = card.pricing || {};
          const eur = parseFloat(p.cardmarket?.avg7 ?? p.cardmarket?.avg ?? p.cardmarket?.trend);
          if (Number.isFinite(eur) && eur > 0) return { price: eur, currency: "EUR" };
          const tcgVariants = p.tcgplayer || {};
          for (const key of ["normal", "holofoil", "reverse-holofoil"]) {
            const usd = parseFloat(tcgVariants[key]?.marketPrice);
            if (Number.isFinite(usd) && usd > 0) return { price: usd, currency: "USD" };
          }
        }
      } catch {}
      // Fallback — pokemontcg.io
      try {
        const headers = process.env.POKEMONTCG_IO_API_KEY
          ? { "X-Api-Key": process.env.POKEMONTCG_IO_API_KEY }
          : {};
        const pr = await fetch(
          `https://api.pokemontcg.io/v2/cards/${encodeURIComponent(lookupId)}`,
          { headers }
        );
        if (pr.ok) {
          const pj = await pr.json();
          const card = pj.data;
          if (card) {
            const cmPrices = card.cardmarket?.prices || {};
            const eurP = parseFloat(cmPrices.avg7 ?? cmPrices.averageSellPrice ?? cmPrices.trendPrice);
            if (Number.isFinite(eurP) && eurP > 0) return { price: eurP, currency: "EUR" };
            const tcp = card.tcgplayer?.prices || {};
            for (const key of ["normal", "holofoil", "reverseHolofoil", "1stEditionHolofoil", "1stEdition", "unlimited", "unlimitedHolofoil"]) {
              const usd = parseFloat(tcp[key]?.market);
              if (Number.isFinite(usd) && usd > 0) return { price: usd, currency: "USD" };
            }
          }
        }
      } catch {}
    } else if (game === "Yu-Gi-Oh!" && apiId) {
      const r = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${encodeURIComponent(apiId)}`);
      if (!r.ok) return null;
      const data = await r.json();
      const cp = data.data?.[0]?.card_prices?.[0];
      if (!cp) return null;
      const usd = parseFloat(cp.tcgplayer_price);
      if (Number.isFinite(usd) && usd > 0) return { price: usd, currency: "USD" };
      const eur = parseFloat(cp.cardmarket_price);
      if (Number.isFinite(eur) && eur > 0) return { price: eur, currency: "EUR" };
    }
  } catch {}
  return null;
}

// ── Collection value ───────────────────────────────────────────────────────────

router.get("/api/collection-value", async (req, res) => {
  try {
    const userId = String(req.query.userId || req.clientId || "").trim();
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

    const uniqueKeys = new Map();
    for (const card of collectionCards) {
      const key = `${card.game}|${card.apiId || card.name}`;
      if (!uniqueKeys.has(key)) {
        uniqueKeys.set(key, { game: String(card.game || ""), apiId: String(card.apiId || ""), name: String(card.name || "") });
      }
    }

    const uniqueList = Array.from(uniqueKeys.entries()).slice(0, 500);
    const priceTasks = uniqueList.map(([key, { game, apiId, name }]) => async () => {
      const result = await lookupCardPrice(game, apiId, name);
      return { key, result };
    });
    const priceResults = await pLimit(priceTasks, 5);

    const priceMap = new Map();
    for (const r of priceResults) {
      if (r && r.result) priceMap.set(r.key, r.result);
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
          perGame[card.game].eur = (perGame[card.game].eur || 0) + lineValue;
        } else {
          totalUSD += lineValue;
          perGame[card.game].usd = (perGame[card.game].usd || 0) + lineValue;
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

router.post("/api/collection-value/snapshot", async (req, res) => {
  try {
    const userId = String(req.body.userId || req.clientId || "").trim();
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
    const userId = String(req.query.userId || req.clientId || "").trim();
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
