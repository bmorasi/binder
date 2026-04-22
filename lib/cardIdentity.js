// Game-agnostic card identity abstraction.
//
// Two levels of identity we care about:
//   • oracleKey — "same card" across all prints and locales (e.g. all Pikachus
//     with the same national-dex, stage, and attack signature; every printing
//     of Lightning Bolt regardless of set/art).
//   • printKey  — "same specific print" across locales (e.g. JP s12a-205 Pikachu
//     AR and EN swsh12.5-GG30 are one printKey; two locale faces of one card).
//
// Each game plugs in its own resolver. When metadata is insufficient we return
// null so callers can fall back to heuristics (illustrator match, pHash, etc.).

const pokemonSetPairs = require("./pokemonSetPairs");

// ─── Pokémon ────────────────────────────────────────────────────────────────
// TCGdex card shape — fields used: id, localId, set.id, dexId[], illustrator,
// hp, stage, name.
const pokemon = {
  /**
   * Oracle-level key: the same Pokémon card concept across all reprints.
   * Uses dexId + stage + hp + normalized english name. Falls back to name.
   */
  oracleKey(card) {
    const dex = Array.isArray(card?.dexId) ? card.dexId[0] : null;
    const name = String(card?.name || "").toLowerCase().trim();
    if (!dex && !name) return null;
    const stage = String(card?.stage || "").toLowerCase();
    const hp = card?.hp || "";
    return `pkm:${dex || "?"}:${name}:${stage}:${hp}`;
  },

  /**
   * Print-level key: the same individual print across locales. Anchor is the
   * EN (set, localId) tuple — JP/KO/ZH cards resolve to their EN twin via
   * the set-pair map + illustrator/dex anchor. Returns null if we can't
   * confidently identify the print (caller should fall back to heuristics).
   *
   * Accepts both TCGdex raw shapes (set.id) and normalizeCardItem shapes
   * (setCode flat field).
   */
  printKey(card, { enAnchor } = {}) {
    // If an EN anchor was passed (for JP/KO/ZH cards), derive from it.
    const enSetId   = enAnchor?.set?.id || enAnchor?.setCode;
    const enLocalId = enAnchor?.localId;
    if (enSetId && enLocalId != null) {
      return `pkm-print:${enSetId}:${enLocalId}`;
    }
    // EN card: prefer set.id (TCGdex shape), fall back to setCode (normalized shape).
    const setId   = card?.set?.id || card?.setCode;
    const localId = card?.localId;
    if (setId && localId != null) {
      return `pkm-print:${setId}:${localId}`;
    }
    return null;
  },

  /**
   * Given a non-EN card, return the list of candidate EN set IDs we'd look
   * in to find its twin. Empty array = no known pairing (search everywhere).
   */
  pairedEnSets(card) {
    const setId = card?.set?.id;
    return pokemonSetPairs.getEnSetsForJp(setId);
  },

  /**
   * Given an EN card, return the list of candidate JP set IDs that print it.
   */
  pairedJpSets(card) {
    const setId = card?.set?.id;
    return pokemonSetPairs.getJpSetsForEn(setId);
  },
};

// ─── MTG ────────────────────────────────────────────────────────────────────
// Scryfall already solves both levels for us — no heuristics needed.
const mtg = {
  oracleKey(card) {
    // Accept both raw Scryfall shape (oracle_id) and normalized shape (oracleId).
    const oid = card?.oracle_id || card?.oracleId;
    return oid ? `mtg:${oid}` : null;
  },
  printKey(card) {
    // Scryfall: all languages of a printing share (set code, collector_number).
    // Prefer setCode (short 3-letter code) over set (full name).
    const set = card?.setCode || card?.set;
    const num = card?.collector_number || card?.number;
    if (set && num != null) {
      return `mtg-print:${String(set).toLowerCase()}:${num}`;
    }
    return null;
  },
  pairedEnSets() { return []; },
  pairedJpSets() { return []; },
};

// ─── Yu-Gi-Oh! ──────────────────────────────────────────────────────────────
// Konami's password (8-digit code) is globally stable across locales; the
// set code + collector number is the print-level key.
const ygo = {
  oracleKey(card) {
    // konami_id / password is globally stable across locales.
    // Accept raw YGOProDeck shape and normalized shape.
    const pw = card?.konami_id || card?.password || card?.id;
    return pw ? `ygo:${pw}` : null;
  },
  printKey(card) {
    // YGOProDeck's set_code is the full print reference (e.g. "CT13-EN003").
    // setCode in the normalized shape holds the same value.
    const code = card?.set_code || card?.setCode;
    if (code) return `ygo-print:${code}`;
    return null;
  },
  pairedEnSets() { return []; },
  pairedJpSets() { return []; },
};

// ─── One Piece / Lorcana / Digimon ─────────────────────────────────────────
// These all use globally-aligned (set, number) strings → print key is trivial.
const simpleGlobal = (prefix) => ({
  oracleKey(card) {
    return card?.name ? `${prefix}:${String(card.name).toLowerCase().trim()}` : null;
  },
  printKey(card) {
    const set = card?.set?.id || card?.setCode;
    const num = card?.number || card?.localId;
    if (set && num != null) return `${prefix}-print:${set}:${num}`;
    return null;
  },
  pairedEnSets() { return []; },
  pairedJpSets() { return []; },
});

const REGISTRY = {
  "Pokémon":   pokemon,
  Pokemon:     pokemon,
  MTG:         mtg,
  "Yu-Gi-Oh!": ygo,
  YGO:         ygo,
  Lorcana:     simpleGlobal("lor"),
  "One Piece": simpleGlobal("op"),
  Digimon:     simpleGlobal("dgm"),
};

/** Get the identity resolver for a game; returns a no-op resolver if unknown. */
function getIdentity(game) {
  return REGISTRY[game] || {
    oracleKey: () => null,
    printKey:  () => null,
    pairedEnSets: () => [],
    pairedJpSets: () => [],
  };
}

module.exports = { getIdentity };
