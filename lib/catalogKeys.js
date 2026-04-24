const { getIdentity } = require("./cardIdentity");

const GAME_MAP = {
  MTG: "mtg",
  "Pokémon": "pokemon",
  Pokemon: "pokemon",
  "Yu-Gi-Oh!": "yugioh",
  YGO: "yugioh",
  Lorcana: "lorcana",
  "One Piece": "onepiece",
  Riftbound: "riftbound",
};

function normalizeCatalogGame(game) {
  return GAME_MAP[String(game || "").trim()] || String(game || "other").trim().toLowerCase() || "other";
}

function slugify(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    || "unknown";
}

function normalizeLanguage(language) {
  const value = String(language || "EN").trim().toLowerCase();
  const mapping = {
    zh: "zh-tw",
  };
  return mapping[value] || value || "en";
}

function extractCardNumber(card = {}) {
  const direct = card.number || card.localId;
  if (direct != null && String(direct).trim()) return String(direct).trim();
  const apiId = String(card.apiId || "");
  const match = apiId.match(/(?:^|[-:])([A-Z]?\d{1,4}[A-Z]?)$/i);
  if (match) return match[1];
  return "unknown";
}

function buildOracleKey(card = {}) {
  const game = normalizeCatalogGame(card.game);
  const identity = getIdentity(card.game);
  const raw = identity.oracleKey(card);
  if (raw) {
    const [, rest = raw] = String(raw).split(/:(.+)/);
    return `${game}:${rest}`;
  }
  return `${game}:${slugify(card.name)}`;
}

function buildPrintingKey(card = {}) {
  const game = normalizeCatalogGame(card.game);
  const setCode = slugify(card.setCode || card.set);
  const onePieceLocalId = game === "onepiece" ? String(card.localId || card.card_set_id || "").trim() : "";
  const onePieceType = game === "onepiece"
    ? slugify(card.typeLine || card.card_type || card.type || "")
    : "";
  const number = slugify(onePieceLocalId || extractCardNumber(card));
  return `${game}:${game}:${setCode}:${number}${onePieceType ? `:${onePieceType}` : ""}`;
}

function buildVariantKey(card = {}) {
  const printingKey = buildPrintingKey(card);
  const language = normalizeLanguage(card.language);
  const finish = card.foil ? "foil" : "normal";
  const rarity = slugify(card.rarity || "unknown").toUpperCase();
  const edition = "standard";
  // Use the artVariant field (e.g. "Alternate Art", "Parallel") if present so
  // same-number variants get distinct keys instead of overwriting each other.
  // Avoid slugify("") which returns "unknown" via the fallback — base cards must use "v1".
  const artVersion = card.artVariant ? slugify(card.artVariant) || "v1" : "v1";
  return `${printingKey}:${language}:${finish}:${rarity}:${edition}:${artVersion}`;
}

function buildCatalogKeysFromLegacyCard(card = {}) {
  return {
    game: normalizeCatalogGame(card.game),
    language: normalizeLanguage(card.language),
    oracleKey: buildOracleKey(card),
    printingKey: buildPrintingKey(card),
    variantKey: buildVariantKey(card),
    number: extractCardNumber(card),
  };
}

module.exports = {
  normalizeCatalogGame,
  normalizeLanguage,
  extractCardNumber,
  buildOracleKey,
  buildPrintingKey,
  buildVariantKey,
  buildCatalogKeysFromLegacyCard,
};