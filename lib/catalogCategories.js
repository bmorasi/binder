// One standard category per card version, the same across games, so versions can be
// sorted (base first) and filtered. Raw source labels (artVersion, rarity, name suffix)
// are left untouched: they feed variant keys and public ids.
const { versionRank } = require('./cardmarketMatch');

const CATEGORY_ORDER = {
  base: 10,
  'alternate-art': 20,
  overnumbered: 30,
  signature: 40,
  promo: 50,
  special: 60,
  don: 70,
  other: 90,
};
const CATEGORIES = Object.keys(CATEGORY_ORDER);

const PROMO = /(^|-)(promo|dash|pack|tournament|championship|judge|prize|winner|event|celebration|anniversary|film|premium|launch|store|regional|treasure-cup|pre-?release|stamp(ed)?)(-|$)/;
const SPECIAL = /(^|-)(manga|wanted|poster|tr|treasure|gold|sp|spr|special|heroine|leader|full-art|textured|serial|showcase|foil-etched|borderless|extended)(-|$)/;
const ALTERNATE = /(^|-)(p\d+|parallel|alternate|alt|alternate-art|v\d+|variant)(-|$)/;
const NAME_RANK = { 1: 'alternate-art', 2: 'overnumbered', 3: 'signature' };

function slug(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// { game, name, artVersion, rarity, number } -> 'base' | 'alternate-art' | ...
function classifyVariant({ game = '', name = '', artVersion = '', rarity = '', number = '' } = {}) {
  const art = slug(artVersion);
  const rare = slug(rarity);
  const g = slug(game);

  if (g === 'onepiece' && /^don/i.test(String(number || '').trim())) return 'don';
  if (art.includes('signature') || rare.includes('signature')) return 'signature';

  // Riftbound (and others) put the version on the card name: "Jinx - Loose Cannon (Signature)".
  const fromName = NAME_RANK[versionRank(name)];
  if (fromName) return fromName;

  if (/(^|-)promo(-|$)/.test(rare)) return 'promo';
  if (g === 'lorcana' && rare === 'enchanted') return 'overnumbered';
  if (rare === 'overnumbered') return 'overnumbered';

  if (!art || art === 'v1' || art === 'base' || art === 'normal') return 'base';
  if (/overnumbered/.test(art)) return 'overnumbered';
  if (PROMO.test(art)) return 'promo';
  if (SPECIAL.test(art)) return 'special';
  if (ALTERNATE.test(art)) return 'alternate-art';
  return 'other';
}

function categoryOrder(category) {
  return CATEGORY_ORDER[category] ?? CATEGORY_ORDER.other;
}

module.exports = { CATEGORIES, CATEGORY_ORDER, classifyVariant, categoryOrder };
