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

// The distinct databases behind a list of games: [{ uri, games: [...] }]. Games that share a
// database (e.g. the shared catalog) come back as one target, so a database is visited once.
function catalogTargets(games = KNOWN_GAMES, { prod = false, explicitUri = "", env = process.env } = {}) {
  const byUri = new Map();
  for (const game of games) {
    const uri = resolveCatalogUri(game, { prod, explicitUri, env });
    if (!uri) continue;
    if (!byUri.has(uri)) byUri.set(uri, []);
    byUri.get(uri).push(game);
  }
  return [...byUri.entries()].map(([uri, list]) => ({ uri, games: list }));
}

// "--games=all" / "mtg,pokemon" -> validated list.
function parseGames(raw = "all") {
  const text = String(raw || "all").trim();
  const games = text === "all" ? KNOWN_GAMES : text.split(",").map((g) => g.trim().toLowerCase()).filter(Boolean);
  const unknown = games.filter((g) => !KNOWN_GAMES.includes(g));
  if (unknown.length) throw new Error(`Unknown game(s): ${unknown.join(", ")}. Use: all, ${KNOWN_GAMES.join(", ")}`);
  return games;
}

function describeHost(uri) {
  const m = String(uri || "").match(/@([^/?]+)\/?([^?]*)/);
  return m ? `${m[1]}${m[2] ? `/${m[2]}` : ""}` : "(uri)";
}

module.exports = { KNOWN_GAMES, envSuffix, uriForGame, perGameEnabled, resolveCatalogUri, catalogTargets, parseGames, describeHost };
