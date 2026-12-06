// One standard category per card version, the same across games, so versions can be
// sorted (base first) and filtered. Raw source labels (artVersion, rarity, name suffix)
// are left untouched: they feed variant keys and public ids.
const { versionRank } = require('./cardmarketMatch');

const CATEGORY_ORDER = {
  base: 10,
  reprint: 15,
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
const ALTERNATE = /(^|-)(p\d+|parallel|alternate|alt|alternate-art|v\d+|variant|foil|art)(-|$)/;
// A base-art copy of a card printed again in a later set ("reprint", "r1", "galdino-reprint").
const REPRINT = /(^|-)(reprint|r\d+)$/;
const NAME_RANK = { 1: 'alternate-art', 2: 'overnumbered', 3: 'signature' };

function slug(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// { game, name, artVersion, rarity, number } -> 'base' | 'alternate-art' | ...
function classifyVariant({ game = '', name = '', artVersion = '', rarity = '', number = '' } = {}) {
  const art = slug(artVersion);
  const rare = slug(rarity);
  const g = slug(game);

  // `number` may hold several ids joined by spaces (local id, card set id, number).
  if (g === 'onepiece' && /(^|\s)don/i.test(String(number || '').trim())) return 'don';
  if (art.includes('signature') || rare.includes('signature')) return 'signature';

  // Riftbound (and others) put the version on the card name: "Jinx - Loose Cannon (Signature)".
  const fromName = NAME_RANK[versionRank(name)];
  if (fromName) return fromName;

  if (/(^|-)promo(-|$)/.test(rare)) return 'promo';
  if (g === 'lorcana' && rare === 'enchanted') return 'overnumbered';
  if (rare === 'overnumbered') return 'overnumbered';

  if (!art || art === 'v1' || art === 'base' || art === 'normal') return 'base';
  if (/overnumbered/.test(art)) return 'overnumbered';
  if (REPRINT.test(art)) return 'reprint';
  if (PROMO.test(art)) return 'promo';
  if (SPECIAL.test(art)) return 'special';
  if (ALTERNATE.test(art)) return 'alternate-art';
  // One Piece puts character aliases in brackets ("Mr.2 Bon Kurei (Bentham)"): same card art.
  if (g === 'onepiece') return 'base';
  return 'other';
}

function categoryOrder(category) {
  return CATEGORY_ORDER[category] ?? CATEGORY_ORDER.other;
}

// ── Set types ───────────────────────────────────────────────────────────────
// main (regular booster sets), starter (decks), special (extra/premium/collector sets),
// promo, other. `sourceType` is the provider's own type when it has one (Scryfall set_type).
const SET_TYPES = ['main', 'starter', 'special', 'promo', 'other'];

const MTG_SET_TYPES = {
  expansion: 'main', core: 'main',
  starter: 'starter', duel_deck: 'starter', commander: 'starter', planechase: 'starter', archenemy: 'starter', premium_deck: 'starter', box: 'special',
  promo: 'promo',
  token: 'other', memorabilia: 'other', minigame: 'other', vanguard: 'other', alchemy: 'other',
};

function classifySet({ game = '', setCode = '', setName = '', sourceType = '' } = {}) {
  const g = slug(game);
  const code = String(setCode || '').trim().toUpperCase();
  const name = String(setName || '').toLowerCase();
  const src = String(sourceType || '').trim().toLowerCase();

  if (g === 'mtg' && src) return MTG_SET_TYPES[src] || 'special';
  if (/promo|black star|judge|prize|championship|tournament/.test(name)) return 'promo';

  if (g === 'onepiece') {
    if (/^(OP|P)-?PR|^P-\d|^PROMO/.test(code)) return 'promo';
    if (/^DON/.test(code) || /don!!/.test(name)) return 'other';
    if (/^OP-?\d/.test(code)) return 'main';
    if (/^ST-?\d/.test(code)) return 'starter';
    if (/^(EB|PRB)-?\d/.test(code)) return 'special';
  }
  if (g === 'pokemon') {
    if (/trainer kit|theme deck|starter|battle (deck|academy)|league battle deck/.test(name)) return 'starter';
    if (/mcdonald|trick or trade|pop series|celebrations|shining|shiny vault|hidden fates|crown zenith|paldean fates|prismatic|151|pok[eé]mon go|futsal|classic|collection|gallery|dragon majesty|champion'?s path|generations|double crisis|southern islands|legendary treasures|radiant|kalos starter/.test(name)) return 'special';
    if (/\.\d|PT5/i.test(code)) return 'special';
    return 'main';
  }
  if (g === 'lorcana') {
    if (/^Q\w?\d/.test(code) || /quest/.test(name)) return 'special';
    return 'main';
  }
  if (/starter|deck|proving grounds|trainer kit|theme/.test(name)) return 'starter';
  if (/box set|gift|bundle|collection|anniversary|premium|special/.test(name)) return 'special';
  if (g === 'mtg') return 'main';
  return code || name ? 'main' : 'other';
}

module.exports = { CATEGORIES, CATEGORY_ORDER, classifyVariant, categoryOrder, SET_TYPES, classifySet };
