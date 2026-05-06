#!/usr/bin/env node
// scripts/enrich-phash.js
//
// Batch-compute dHash values for Pokémon card images and store them in MongoDB.
// Run on-demand (not in the hot path):
//
//   node scripts/enrich-phash.js [--game Pokémon] [--limit 500] [--concurrency 8]
//
// The hash is stored on the card's collection document (if it exists) and also
// in a separate `CardImageHash` collection keyed by (game, apiId) so it is
// available even for cards not yet in anyone's collection.
//
// Re-running is safe: existing hashes are skipped unless --force is passed.

require("dotenv").config();
const mongoose = require("mongoose");
const { dhash } = require("../lib/phash");

// ─── CLI args ────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const getArg = (flag, def) => {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : def;
};
const GAME        = getArg("--game", "Pokémon");
const LIMIT       = parseInt(getArg("--limit", "500"), 10);
const CONCURRENCY = parseInt(getArg("--concurrency", "6"), 10);
const FORCE       = args.includes("--force");

// ─── MongoDB schema ───────────────────────────────────────────────────────────
const hashSchema = new mongoose.Schema({
  game:       { type: String, required: true },
  apiId:      { type: String, required: true },  // EN anchor ID (no @LANG suffix)
  imageUrl:   { type: String },
  dhash:      { type: String },                   // 16-char hex
  hashSize:   { type: Number, default: 8 },
  computedAt: { type: Date,   default: Date.now },
});
hashSchema.index({ game: 1, apiId: 1 }, { unique: true });
const CardImageHash = mongoose.model("CardImageHash", hashSchema);

// ─── Helpers ─────────────────────────────────────────────────────────────────
async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.json();
}

async function getImageUrlForCard(apiId) {
  try {
    const card = await fetchJson(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(apiId)}`);
    return card.image ? `${card.image}/high.webp` : null;
  } catch {
    return null;
  }
}

async function processCard(apiId, imageUrl) {
  // Skip if already hashed (unless --force).
  if (!FORCE) {
    const existing = await CardImageHash.findOne({ game: GAME, apiId });
    if (existing?.dhash) return { apiId, status: "skipped" };
  }

  const url = imageUrl || (await getImageUrlForCard(apiId));
  if (!url) return { apiId, status: "no-image" };

  const hash = await dhash(url);
  if (!hash) return { apiId, status: "hash-failed" };

  await CardImageHash.updateOne(
    { game: GAME, apiId },
    { $set: { game: GAME, apiId, imageUrl: url, dhash: hash, computedAt: new Date() } },
    { upsert: true }
  );
  return { apiId, status: "ok", hash };
}

// ─── Pokémon card list source ─────────────────────────────────────────────────
async function getPokemonCardIds(limit) {
  // Paginate TCGdex EN card list to collect up to `limit` card IDs.
  const PAGE = 100;
  const ids = [];
  let page = 1;
  while (ids.length < limit) {
    try {
      const cards = await fetchJson(
        `https://api.tcgdex.net/v2/en/cards?pagination:itemsPerPage=${PAGE}&pagination:page=${page}`
      );
      if (!Array.isArray(cards) || !cards.length) break;
      for (const c of cards) {
        if (c.id) ids.push({ apiId: c.id, imageUrl: c.image ? `${c.image}/high.webp` : null });
      }
      if (cards.length < PAGE) break;
      page++;
    } catch (err) {
      console.error(`[enrich-phash] page ${page} error:`, err.message);
      break;
    }
  }
  return ids.slice(0, limit);
}

// ─── Concurrency pool ─────────────────────────────────────────────────────────
async function runPool(items, concurrency, fn) {
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const item = items[idx++];
      results.push(await fn(item));
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

// ─── Main ─────────────────────────────────────────────────────────────────────
(async () => {
  await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/tcg-vault");
  console.log(`[enrich-phash] connected. game=${GAME} limit=${LIMIT} concurrency=${CONCURRENCY} force=${FORCE}`);

  let items;
  if (GAME === "Pokémon") {
    console.log("[enrich-phash] fetching card list from TCGdex EN…");
    items = await getPokemonCardIds(LIMIT);
  } else {
    console.error(`[enrich-phash] game "${GAME}" not yet supported`);
    process.exit(1);
  }

  console.log(`[enrich-phash] ${items.length} cards to process`);

  const results = await runPool(items, CONCURRENCY, ({ apiId, imageUrl }) =>
    processCard(apiId, imageUrl).catch((err) => ({ apiId, status: "error", error: err.message }))
  );

  const counts = results.reduce((acc, r) => {
    acc[r.status] = (acc[r.status] || 0) + 1;
    return acc;
  }, {});
  console.log("[enrich-phash] done:", counts);

  await mongoose.disconnect();
})().catch(async (err) => {
  console.error("[enrich-phash] fatal:", err?.message || err);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
