// Where each game's catalog lives.
//
// By default every game shares the one catalog database (MONGODB_URI_CATALOG). To stay
// inside the free Atlas size limit a game can move to its own database by setting
//   MONGODB_URI_CATALOG_<GAME>   e.g. MONGODB_URI_CATALOG_POKEMON
// (MONGODB_URI_DEV_CATALOG_<GAME> when NODE_ENV=development). Games without their own
// variable keep using the shared database, so nothing changes until a variable is set.
//
// Callers ask for models by game:  const { CatalogPrinting } = getCatalogModels("pokemon");
// Code that queries the catalog without a game (cross-game search) must use
// getAllCatalogModels() and merge the results.

const mongoose = require("mongoose");
const db = require("./db");
const { normalizeCatalogGame } = require("./catalogKeys");

const MODEL_NAMES = ["CatalogSet", "CatalogCard", "CatalogPrinting", "CatalogVariant"];
const KNOWN_GAMES = ["mtg", "pokemon", "lorcana", "onepiece", "riftbound"];

const sharedModels = Object.fromEntries(MODEL_NAMES.map((name) => [name, db[name]]));
const perGame = new Map(); // gameKey -> { conn, models, uri }

function envSuffix(gameKey) {
  return String(gameKey).toUpperCase().replace(/[^A-Z0-9]/g, "_");
}

function uriForGame(gameKey, env = process.env) {
  const dev = env.NODE_ENV === "development";
  const prefix = dev ? "MONGODB_URI_DEV_CATALOG_" : "MONGODB_URI_CATALOG_";
  return String(env[prefix + envSuffix(gameKey)] || "").trim();
}

// Games that have their own database configured. Off unless CATALOG_PER_GAME=1: routes/search.js
// still reads the shared catalog directly, so it must be migrated to getCatalogModels() before
// any game is really moved. Until then the URIs are ignored and a warning is logged.
function configuredGames(env = process.env) {
  const withUri = KNOWN_GAMES.filter((game) => uriForGame(game, env));
  if (!withUri.length) return [];
  if (String(env.CATALOG_PER_GAME || '') !== '1') {
    console.warn(`[catalogStore] per-game catalog URIs for ${withUri.join(', ')} are ignored: set CATALOG_PER_GAME=1 once routes/search.js uses getCatalogModels().`);
    return [];
  }
  return withUri;
}

function bindModels(conn) {
  return Object.fromEntries(MODEL_NAMES.map((name) => [name, conn.model(name, db.catalogSchemas[name])]));
}

// Opens a connection for each game that has its own URI. Call once after connectDB().
async function connectGameCatalogs(env = process.env) {
  const games = configuredGames(env);
  await Promise.all(games.map(async (game) => {
    if (perGame.has(game)) return;
    const uri = uriForGame(game, env);
    const conn = mongoose.createConnection();
    await conn.openUri(uri);
    perGame.set(game, { conn, uri, models: bindModels(conn) });
    console.log(`✓ MongoDB catalog connected for ${game} (own database)`);
  }));
  return games;
}

function getCatalogModels(game) {
  const entry = perGame.get(normalizeCatalogGame(game));
  return entry ? entry.models : sharedModels;
}

// One models object per distinct database, for queries that span games.
function getAllCatalogModels() {
  return [sharedModels, ...[...perGame.values()].map((entry) => entry.models)];
}

function isSplit(game) {
  return perGame.has(normalizeCatalogGame(game));
}

module.exports = { getCatalogModels, getAllCatalogModels, connectGameCatalogs, configuredGames, uriForGame, isSplit, KNOWN_GAMES };
