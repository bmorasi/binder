// JP ↔ EN set pairs for Pokémon TCG (TCGdex set IDs).
//
// Purpose: anchor JP/KO/ZH-TW prints to their EN counterparts when collector
// numbers don't line up (e.g. JP s12a-205 Pikachu AR ↔ EN swsh12.5-GG30
// Crown Zenith Galarian Gallery). Illustrator + localId alone can't bridge
// these because the EN set renumbers the JP Character Rare subset into its
// own "GG" subseries.
//
// Each EN entry may be an array when a JP set splits into multiple EN sets
// (main + subset / Trainer Gallery / Galarian Gallery etc.).
//
// Keys use the TCGdex set IDs as returned by /v2/{locale}/cards/{id} - i.e.
// the `id` field on the `set` object, NOT the human set name.

// JP → one or more EN set IDs
const JP_TO_EN = Object.freeze({
  // ─── Black & White era ──────────────────────────────────────────────────
  // TCGdex JP set IDs for BW era use the "bw" prefix
  bwp:  ["bwp"],               // BW Promos
  bw1:  ["bw1"],               // Black Collection / White Collection → Black & White
  bw2:  ["bw2"],               // Red Collection → Emerging Powers
  bw3:  ["bw3"],               // Psycho Drive / Hail Blizzard → Noble Victories
  bw4:  ["bw4"],               // Cold Flare / Freeze Bolt → Next Destinies
  bw5:  ["bw5"],               // Dark Rush → Dark Explorers
  bw6:  ["bw6"],               // Dragon Blade / Dragon Blast → Dragons Exalted
  bw7:  ["bw7"],               // Boundaries Crossed
  bw8:  ["bw8"],               // Plasma Gale → Plasma Storm
  bw9:  ["bw9"],               // Spiral Force / Thunder Knuckle → Plasma Freeze
  bw10: ["bw10"],              // Megalo Cannon → Plasma Blast
  bw11: ["bw11"],              // Legendary Treasures
  bwPromo: ["bwp"],

  // ─── XY era ─────────────────────────────────────────────────────────────
  xyp:  ["xyp"],               // XY Promos
  xy1:  ["xy1"],               // Collection X / Collection Y → XY Base
  xy2:  ["xy2"],               // Wild Blaze → Flashfire
  xy3:  ["xy3"],               // Rising Fist → Furious Fists
  xy4:  ["xy4"],               // Phantom Gate → Phantom Forces
  xy5:  ["xy5"],               // Gaia Volcano / Tidal Storm → Primal Clash
  xy6:  ["xy6"],               // Emerald Break → Roaring Skies
  xy7:  ["xy7"],               // Blue Shock / Red Flash → Ancient Origins
  xy8:  ["xy8"],               // Blue Ring / Red Circle → BREAKthrough
  xy9:  ["xy9"],               // Rage of the Broken Heavens → BREAKpoint
  xy10: ["xy10"],              // Awakening Psychic King → Fates Collide
  xy11: ["xy11"],              // Steam Siege
  xy12: ["xy12"],              // Evolutions

  // ─── Sun & Moon era ─────────────────────────────────────────────────────
  smp:  ["smp"],               // SM Promos
  sm1:  ["sm1"],               // Collection Sun / Collection Moon → Sun & Moon Base
  sm2:  ["sm2"],               // Islands Waiting / Alolan Moonlight → Guardians Rising
  sm3:  ["sm3"],               // Facing a New Trial → Burning Shadows
  sm4:  ["sm4"],               // The Awoken Hero / The Transdimensional Beast → Crimson Invasion
  sm5:  ["sm5"],               // Ultra Sun / Ultra Moon → Ultra Prism
  sm6:  ["sm6"],               // Forbidden Light
  sm7:  ["sm7"],               // Celestial Storm
  sm8:  ["sm8"],               // Dragon Storm / Thunderclap Spark → Lost Thunder
  sm9:  ["sm9"],               // Night Unison / Full Metal Wall → Team Up
  sm10: ["sm10"],              // Double Blaze / GX Ultra Shiny → Unbroken Bonds
  sm11: ["sm11"],              // Miracle Twin / Dream League → Unified Minds
  sm12: ["sm12"],              // Alter Genesis / High Class Pack → Cosmic Eclipse

  // ─── Sword & Shield era ─────────────────────────────────────────────────
  s1W:  ["swsh1"],
  s1H:  ["swsh1"],
  s2:   ["swsh2"],
  s3:   ["swsh3"],
  s3a:  ["swsh3.5"],              // Legendary Heartbeat → Champion's Path
  s4:   ["swsh4"],
  s4a:  ["swsh4.5"],              // Shiny Star V → Shining Fates (TGdex merges shiny vault)
  s5R:  ["swsh5"],
  s5I:  ["swsh5"],
  s6:   ["swsh6"],
  s6a:  ["swsh6"],
  s6H:  ["swsh6"],
  s6K:  ["swsh6"],
  s7R:  ["swsh7"],
  s7D:  ["swsh7"],
  s8:   ["swsh8"],
  s8a:  ["cel25"],
  s8b:  ["swsh9"],               // Fusion Arts / VMAX Climax
  s9:   ["swsh9"],               // Star Birth → Brilliant Stars
  s9a:  ["swsh10"],              // Battle Region / Time Gazer / Space Juggler → Astral Radiance
  s10D: ["swsh10"],
  s10P: ["swsh10"],
  s10a: ["swsh10"],
  s10b: ["swsh10.5"],            // Pokémon GO (JP) → swsh10.5 on TCGdex (EN)
  s11:  ["swsh11"],              // Lost Abyss → Lost Origin
  s11a: ["swsh12"],              // Incandescent Arcana → Silver Tempest (TG cards merge)
  s12:  ["swsh12"],
  s12a: ["swsh12.5"],          // VSTAR Universe → Crown Zenith (incl. Galarian Gallery)

  // ─── Scarlet & Violet era ───────────────────────────────────────────────
  sv1S: ["sv01"],
  sv1V: ["sv01"],
  sv1a: ["sv01", "sv02"],
  sv2a: ["sv03.5"],
  sv2D: ["sv02"],
  sv2P: ["sv02"],
  sv3:  ["sv03"],
  sv3a: ["sv03"],
  sv4a: ["sv04.5"],
  sv4K: ["sv04"],
  sv4M: ["sv04"],
  sv5a: ["sv05"],
  sv5K: ["sv05"],
  sv5M: ["sv05"],
  sv6:  ["sv06"],
  sv6a: ["sv06"],
  sv7:  ["sv07"],
  sv7a: ["sv07"],
  sv8:  ["sv08"],
  sv8a: ["sv08"],
});

// Auto-derived reverse map: EN → JP set IDs
const EN_TO_JP = (() => {
  const out = {};
  for (const [jp, enList] of Object.entries(JP_TO_EN)) {
    for (const en of enList) {
      if (!out[en]) out[en] = [];
      out[en].push(jp);
    }
  }
  return Object.freeze(out);
})();

// Case-insensitive index built once at load: TCGdex is inconsistent about set
// ID casing (JP returns `S12a`/`SV2a`, EN returns `swsh12.5`/`sv03.5`).
const JP_LC = Object.fromEntries(Object.entries(JP_TO_EN).map(([k, v]) => [k.toLowerCase(), v]));
const EN_LC = Object.fromEntries(Object.entries(EN_TO_JP).map(([k, v]) => [k.toLowerCase(), v]));

/** Get the list of EN set IDs a JP set maps to (empty array if unknown). */
function getEnSetsForJp(jpSetId) {
  if (!jpSetId) return [];
  return JP_LC[String(jpSetId).toLowerCase()] || [];
}

/** Get the list of JP set IDs an EN set maps to (empty array if unknown). */
function getJpSetsForEn(enSetId) {
  if (!enSetId) return [];
  return EN_LC[String(enSetId).toLowerCase()] || [];
}

module.exports = {
  JP_TO_EN,
  EN_TO_JP,
  getEnSetsForJp,
  getJpSetsForEn,
};
