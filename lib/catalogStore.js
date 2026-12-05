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
const { KNOWN_GAMES, uriForGame, perGameEnabled } = require("./catalogUri");

const sharedModels = Object.fromEntries(MODEL_NAMES.map((name) => [name, db[name]]));
const perGame = new Map(); // gameKey -> { conn, models, uri }

// Games that have their own database configured. Opt-in with CATALOG_PER_GAME=1 so a URI that is
// set early (before the data is copied) cannot switch reads to an empty database.
function configuredGames(env = process.env) {
  const withUri = KNOWN_GAMES.filter((game) => uriForGame(game, env));
  if (!withUri.length) return [];
  if (!perGameEnabled(env)) {
    console.warn(`[catalogStore] per-game catalog URIs for ${withUri.join(', ')} are ignored: set CATALOG_PER_GAME=1 after the data has been copied.`);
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
  const own = [...perGame.values()].map((entry) => entry.models);
  return db.sharedCatalogNeeded() ? [sharedModels, ...own] : own;
}

function isSplit(game) {
  return perGame.has(normalizeCatalogGame(game));
}

module.exports = { getCatalogModels, getAllCatalogModels, connectGameCatalogs, configuredGames, uriForGame, isSplit, KNOWN_GAMES, ...require('./catalogUri') };
