// Consistent rarity labels/ranks and primary card types across games. The raw source values
// stay where they are (variant.rarity feeds the variant key); these are extra fields.

// Ordered: the first rule whose pattern matches the compact rarity text wins, so the more
// specific names come before the plain ones ("special illustration rare" before "rare").
// Rank: higher is rarer. Used for sorting only.
const RARITY_RULES = [
  [/^(unknown|none|n\/a|-)?$/, '', 0],
  [/^don/, 'DON!!', 5],
  [/specialillustrationrare|^sir$/, 'Special Illustration Rare', 70],
  [/illustrationrare|^ir$|^ar$|artrare/, 'Illustration Rare', 55],
  [/hyperrare|^hr$|rainbow/, 'Hyper Rare', 75],
  [/secretrare|^sec$|^secret$/, 'Secret Rare', 65],
  [/ultrarare|^ur$/, 'Ultra Rare', 50],
  [/doublerare|^rr$/, 'Double Rare', 40],
  [/superrare|^sr$/, 'Super Rare', 45],
  [/treasure|^tr$/, 'Treasure Rare', 80],
  [/manga/, 'Manga Rare', 85],
  [/^sp(card)?$|^special$/, 'Special', 70],
  [/iconic/, 'Iconic', 80],
  [/enchanted/, 'Enchanted', 75],
  [/acespec/, 'ACE SPEC Rare', 50],
  [/shiny/, 'Shiny Rare', 55],
  [/radiant/, 'Radiant Rare', 50],
  [/amazing/, 'Amazing Rare', 50],
  [/showcase/, 'Showcase', 60],
  [/mythic/, 'Mythic', 60],
  [/legendary/, 'Legendary', 50],
  [/^l$|^leader$/, 'Leader', 32],
  [/epic/, 'Epic', 45],
  [/bonus/, 'Bonus', 60],
  [/rareholo|holorare/, 'Rare Holo', 35],
  [/^(p|pr|promo)$|promo/, 'Promo', 25],
  [/uncommon|^uc$|^u$/, 'Uncommon', 20],
  [/common|^c$/, 'Common', 10],
  [/rare|^r$/, 'Rare', 30],
];

function compact(value) {
  return String(value || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9/-]/g, '').replace(/[/-]/g, '');
}

// -> { label, rank }. Unrecognised values keep their own text (title-cased) with rank 30.
function normalizeRarity(raw) {
  const text = compact(raw);
  for (const [pattern, label, rank] of RARITY_RULES) {
    if (pattern.test(text)) return { label, rank };
  }
  const original = String(raw || '').trim();
  return { label: original.replace(/\b\w/g, (ch) => ch.toUpperCase()), rank: 30 };
}

// Per game: the type words to look for, most specific first.
const TYPE_RULES = {
  mtg: [['summon', 'Creature'], ['eaturecray', 'Creature'], ['creature', 'Creature'], ['planeswalker', 'Planeswalker'], ['battle', 'Battle'], ['instant', 'Instant'], ['sorcery', 'Sorcery'], ['artifact', 'Artifact'], ['enchantment', 'Enchantment'], ['land', 'Land'], ['token', 'Token'],
    ['scheme', 'Scheme'], ['plane', 'Plane'], ['phenomenon', 'Phenomenon'], ['phenome-nom', 'Phenomenon'], ['vanguard', 'Vanguard'],
    ['conspiracy', 'Conspiracy'], ['dungeon', 'Dungeon'], ['emblem', 'Emblem'], ['stickers', 'Sticker'], ['sticker', 'Sticker']],
  pokemon: [['energy', 'Energy'], ['trainer', 'Trainer'], ['supporter', 'Trainer'], ['item', 'Trainer'], ['stadium', 'Trainer'], ['tool', 'Trainer'], ['pokemon', 'Pokémon'], ['pokémon', 'Pokémon']],
  lorcana: [['character', 'Character'], ['song', 'Action'], ['action', 'Action'], ['item', 'Item'], ['location', 'Location']],
  onepiece: [['leader', 'Leader'], ['character', 'Character'], ['event', 'Event'], ['stage', 'Stage'], ['don', 'DON!!']],
  riftbound: [['battlefield', 'Battlefield'], ['legend', 'Legend'], ['champion', 'Unit'], ['unit', 'Unit'], ['spell', 'Spell'], ['gear', 'Gear'], ['rune', 'Rune'], ['token', 'Token']],
};

const POKEMON_ENERGY_TYPES = /^(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy|dragon|colorless)\b/;

function pokemonType(typeLine, { category = '', name = '' } = {}) {
  const cat = String(category || '').toLowerCase();
  if (/trainer/.test(cat)) return 'Trainer';
  if (/energy/.test(cat)) return 'Energy';
  if (/pok[eé]mon/.test(cat)) return 'Pokémon';
  const text = String(typeLine || '').trim().toLowerCase();
  // Our catalog stores a Pokémon's energy type(s) as its type line; only Pokémon have one.
  if (POKEMON_ENERGY_TYPES.test(text) || /pok[eé]mon/.test(text)) return 'Pokémon';
  if (/energy/.test(text)) return 'Energy';
  if (/trainer|item|supporter|stadium|tool/.test(text)) return 'Trainer';
  // No type and no category: an Energy if the name says so; otherwise unknown (could be a
  // Trainer or a Pokémon with missing data). The catalog sync fills it from tcgdex's category.
  if (!text) return /\benergy\b/i.test(String(name || '')) ? 'Energy' : '';
  return '';
}

// `extra` = { category, name }: the source's own card category when it has one (Pokémon).
function primaryCardType(game, typeLine, extra = {}) {
  const g = String(game || '').toLowerCase();
  if (g === 'pokemon') return pokemonType(typeLine, extra);
  const text = String(typeLine || '').toLowerCase().split(/\s+[—–-]\s+/)[0];
  // Scryfall gives double-faced cards without a type line as "Card // Card": nothing to tell.
  if (!text.trim() || /^card(\s*\/\/\s*card)?$/.test(text.trim())) return '';
  const rules = TYPE_RULES[g] || [];
  for (const [word, label] of rules) {
    if (new RegExp(`(^|[^a-zé])${word}([^a-zé]|$)`).test(text)) return label;
  }
  const first = text.trim().split(/[\s/,]+/)[0] || '';
  return first.charAt(0).toUpperCase() + first.slice(1);
}

// The rarity to show for a variant: its own unless the source left it empty/"unknown",
// then the card's rarity hint.
function variantRarity(variant = {}, card = {}) {
  const own = String(variant.rarity || '').trim();
  if (own && own.toLowerCase() !== 'unknown') return own;
  const hint = String(card.rarityHint || '').trim();
  return hint.toLowerCase() === 'unknown' ? '' : hint;
}

module.exports = { normalizeRarity, primaryCardType, variantRarity };
