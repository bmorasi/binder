// Which database URI holds a game's catalog. Pure (no database imports) so scripts can use it.
// Order: explicit --uri, then the game's own MONGODB_URI_CATALOG_<GAME> (only when
// CATALOG_PER_GAME=1), then the shared catalog URI.
const { normalizeCatalogGame } = require("./catalogKeys");

const KNOWN_GAMES = ["mtg", "pokemon", "lorcana", "onepiece", "riftbound"];

function envSuffix(gameKey) {
  return String(gameKey).toUpperCase().replace(/[^A-Z0-9]/g, "_");
}

function uriForGame(gameKey, env = process.env) {
  const dev = env.NODE_ENV === "development";
  const prefix = dev ? "MONGODB_URI_DEV_CATALOG_" : "MONGODB_URI_CATALOG_";
  return String(env[prefix + envSuffix(gameKey)] || "").trim();
}

function perGameEnabled(env = process.env) {
  return String(env.CATALOG_PER_GAME || "") === "1";
}

function resolveCatalogUri(game, { prod = false, explicitUri = "", env = process.env } = {}) {
  const explicit = String(explicitUri || "").trim();
  if (explicit) return explicit;
  if (perGameEnabled(env)) {
    const own = uriForGame(normalizeCatalogGame(game), env);
    if (own) return own;
  }
  return prod
    ? String(env.MONGODB_URI_CATALOG || "")
    : String(env.MONGODB_URI_DEV_CATALOG || env.MONGODB_URI_CATALOG || "");
}

module.exports = { KNOWN_GAMES, envSuffix, uriForGame, perGameEnabled, resolveCatalogUri };
