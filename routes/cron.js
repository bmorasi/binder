const express = require("express");
const mongoose = require("mongoose");

const { runCatalogSyncChunk } = require("../scripts/sync-catalog");
const { runPriceSyncChunk } = require("../scripts/sync-prices");

const router = express.Router();

function parseBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  const normalized = String(value).trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function parsePositiveInt(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.max(1, Math.floor(parsed));
}

function resolveCatalogUri(prod, explicit = "") {
  const direct = String(explicit || "").trim();
  if (direct) return direct;
  return prod
    ? String(process.env.MONGODB_URI_CATALOG || "").trim()
    : String(process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG || "").trim();
}

function getUtcCycleKey(kind) {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  return kind === "monthly" ? `${year}-${month}` : `${year}-${month}-${day}`;
}

function normalizeGames(value, fallback) {
  const raw = String(value || "").trim();
  if (!raw) return fallback;
  return raw.split(",").map((entry) => entry.trim()).filter(Boolean);
}

function getBearerToken(req) {
  const auth = String(req.headers.authorization || "").trim();
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

function safeEqual(a, b) {
  const crypto = require("crypto");
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Fails closed: with no CRON_SECRET configured the endpoint is disabled.
// The secret is accepted only in the Authorization header, never the URL.
function requireCronAuth(req, res, next) {
  const expected = String(process.env.CRON_SECRET || "").trim();
  if (!expected) return res.status(503).json({ error: "Cron endpoint disabled: CRON_SECRET is not set" });
  const received = getBearerToken(req);
  if (!received || !safeEqual(received, expected)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  return next();
}

async function withCatalogStateCollection(prod, explicitUri, worker) {
  const uri = resolveCatalogUri(prod, explicitUri);
  if (!uri) throw new Error("Missing catalog MongoDB URI");
  const conn = await mongoose.createConnection(uri).asPromise();
  try {
    return await worker(conn.db.collection("cron_job_state"), uri);
  } finally {
    await conn.close();
  }
}

async function loadJobState(collection, jobKey, cycleKey, defaults = {}) {
  const existing = await collection.findOne({ jobKey });
  if (existing && existing.cycleKey === cycleKey) {
    return existing;
  }
  return {
    jobKey,
    cycleKey,
    gameIndex: 0,
    cursors: {},
    completedGames: [],
    completedAt: null,
    updatedAt: new Date(),
    createdAt: existing?.createdAt || new Date(),
    ...defaults,
  };
}

function getNextIncompleteGame(games, completedGames = [], startIndex = 0) {
  const completed = new Set(completedGames);
  for (let i = 0; i < games.length; i += 1) {
    const index = (startIndex + i) % games.length;
    const game = games[index];
    if (!completed.has(game)) return { game, index };
  }
  return { game: null, index: 0 };
}

router.get("/api/cron/prices", requireCronAuth, async (req, res) => {
  const prod = parseBoolean(req.query.prod, true);
  const uri = String(req.query.uri || "").trim();
  const games = normalizeGames(req.query.games, ["mtg", "pokemon", "onepiece"])
    .map((game) => String(game || "").trim().toLowerCase())
    .filter(Boolean);
  const jobKey = String(req.query.jobKey || `prices-${prod ? "prod" : "dev"}`).trim();
  const chunkSize = parsePositiveInt(req.query.chunkSize, 100);
  const maxChunks = parsePositiveInt(req.query.maxChunks, 1);
  const concurrency = parsePositiveInt(req.query.concurrency, 24);
  const writeConcurrency = parsePositiveInt(req.query.writeConcurrency, 8);
  const bulkBatchSize = parsePositiveInt(req.query.bulkBatchSize, 250);
  const cycleKey = getUtcCycleKey("daily");

  try {
    const result = await withCatalogStateCollection(prod, uri, async (collection, resolvedUri) => {
      let state = await loadJobState(collection, jobKey, cycleKey, { type: "prices", prod });
      const runs = [];

      for (let step = 0; step < maxChunks; step += 1) {
        const next = getNextIncompleteGame(games, state.completedGames, state.gameIndex);
        if (!next.game) break;

        const cursor = String(state.cursors?.[next.game] || "").trim();
        const run = await runPriceSyncChunk({
          prod,
          uri: resolvedUri,
          game: next.game,
          cursor,
          chunkSize,
          concurrency,
          writeConcurrency,
          bulkBatchSize,
        });
        runs.push(run);

        state.gameIndex = next.index;
        state.updatedAt = new Date();
        state.lastRunAt = new Date();
        state.cursors = { ...(state.cursors || {}) };

        if (run.hasMore) {
          state.cursors[next.game] = run.nextCursor;
          break;
        }

        state.cursors[next.game] = "";
        state.completedGames = Array.from(new Set([...(state.completedGames || []), next.game]));
        const nextGame = getNextIncompleteGame(games, state.completedGames, next.index + 1);
        state.gameIndex = nextGame.index;
      }

      const isComplete = state.completedGames.length >= games.length;
      if (isComplete) state.completedAt = new Date();

      await collection.updateOne(
        { jobKey },
        {
          $set: {
            type: "prices",
            prod,
            cycleKey,
            gameIndex: state.gameIndex,
            cursors: state.cursors,
            completedGames: state.completedGames,
            completedAt: state.completedAt,
            lastRunAt: state.lastRunAt || null,
            updatedAt: new Date(),
          },
          $setOnInsert: { createdAt: state.createdAt || new Date() },
        },
        { upsert: true },
      );

      return { cycleKey, jobKey, complete: isComplete, completedGames: state.completedGames, runs };
    });

    return res.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron:prices] failed:", error?.stack || error?.message || error);
    return res.status(500).json({ error: "cron_prices_failed", message: String(error?.message || error) });
  }
});

router.get("/api/cron/catalog", requireCronAuth, async (req, res) => {
  const prod = parseBoolean(req.query.prod, true);
  const uri = String(req.query.uri || "").trim();
  const games = normalizeGames(req.query.games, ["MTG", "Pokémon", "Lorcana", "One Piece", "Riftbound"]);
  const jobKey = String(req.query.jobKey || `catalog-${prod ? "prod" : "dev"}`).trim();
  const setChunkSize = parsePositiveInt(req.query.setChunkSize, 2);
  const maxChunks = parsePositiveInt(req.query.maxChunks, 1);
  const maxCardsPerSet = parsePositiveInt(req.query.maxCardsPerSet, 0);
  const concurrency = parsePositiveInt(req.query.concurrency, 6);
  const setFetchConcurrency = parsePositiveInt(req.query.setFetchConcurrency, 4);
  const localeConcurrency = parsePositiveInt(req.query.localeConcurrency, 3);
  const bulkBatchSize = parsePositiveInt(req.query.bulkBatchSize, 200);
  const cycleKey = getUtcCycleKey("monthly");

  try {
    const result = await withCatalogStateCollection(prod, uri, async (collection, resolvedUri) => {
      let state = await loadJobState(collection, jobKey, cycleKey, { type: "catalog", prod, offsets: {} });
      const runs = [];

      for (let step = 0; step < maxChunks; step += 1) {
        const next = getNextIncompleteGame(games, state.completedGames, state.gameIndex);
        if (!next.game) break;

        const setOffset = Math.max(0, Number(state.offsets?.[next.game]) || 0);
        const run = await runCatalogSyncChunk({
          prod,
          uri: resolvedUri,
          game: next.game,
          setOffset,
          setChunkSize,
          maxCardsPerSet,
          concurrency,
          setFetchConcurrency,
          localeConcurrency,
          bulkBatchSize,
        });
        runs.push(run);

        state.gameIndex = next.index;
        state.updatedAt = new Date();
        state.lastRunAt = new Date();
        state.offsets = { ...(state.offsets || {}) };

        if (run.hasMore) {
          state.offsets[next.game] = run.nextSetOffset;
          break;
        }

        state.offsets[next.game] = 0;
        state.completedGames = Array.from(new Set([...(state.completedGames || []), next.game]));
        const nextGame = getNextIncompleteGame(games, state.completedGames, next.index + 1);
        state.gameIndex = nextGame.index;
      }

      const isComplete = state.completedGames.length >= games.length;
      if (isComplete) state.completedAt = new Date();

      await collection.updateOne(
        { jobKey },
        {
          $set: {
            type: "catalog",
            prod,
            cycleKey,
            gameIndex: state.gameIndex,
            offsets: state.offsets,
            completedGames: state.completedGames,
            completedAt: state.completedAt,
            lastRunAt: state.lastRunAt || null,
            updatedAt: new Date(),
          },
          $setOnInsert: { createdAt: state.createdAt || new Date() },
        },
        { upsert: true },
      );

      return { cycleKey, jobKey, complete: isComplete, completedGames: state.completedGames, runs };
    });

    return res.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron:catalog] failed:", error?.stack || error?.message || error);
    return res.status(500).json({ error: "cron_catalog_failed", message: String(error?.message || error) });
  }
});

module.exports = router;