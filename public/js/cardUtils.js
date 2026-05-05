// ─── cardUtils ────────────────────────────────────────────────────────────────
// Pure client-side card identity and matching helpers.
// These are module-scope globals referenced by app.js and components.

function compactIdentityPart(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function baseApiId(value) {
  return String(value || '').trim().split('@')[0].split('|')[0];
}

function deriveCardId(card) {
  const explicit = String(card?.cardId || '').trim();
  if (explicit) return explicit;
  const apiId = String(card?.apiId || '').trim();
  if (apiId) return apiId;
  const game = compactIdentityPart(card?.game || 'MTG') || 'mtg';
  const setCode = compactIdentityPart(card?.setCode || card?.set || '') || 'set';
  const number = compactIdentityPart(card?.number || card?.localId || card?.cardSetId || '') || 'na';
  const name = compactIdentityPart(card?.name || '') || 'card';
  const lang = compactIdentityPart(card?.language || 'EN') || 'en';
  const foil = card?.foil ? 'foil' : 'normal';
  return `${game}:${setCode}:${number}:${name}:${lang}:${foil}`;
}

function deriveGroupId(card) {
  const explicit = String(card?.groupId || '').trim();
  if (explicit) return explicit;
  const printKey = String(card?.printKey || '').trim();
  if (printKey) return printKey;
  const variantGroupKey = String(card?.variantGroupKey || '').trim();
  if (variantGroupKey) return variantGroupKey;
  const base = baseApiId(card?.apiId);
  if (base) return base;
  const game = compactIdentityPart(card?.game || 'MTG') || 'mtg';
  const setCode = compactIdentityPart(card?.setCode || card?.set || '') || 'set';
  const number = compactIdentityPart(card?.number || card?.localId || card?.cardSetId || '') || 'na';
  const name = compactIdentityPart(card?.name || '') || 'card';
  return `${game}:${setCode}:${number}:${name}`;
}

function withIdentity(card) {
  return {
    ...card,
    cardId: deriveCardId(card),
    groupId: deriveGroupId(card),
    oracleId: String(card?.oracleId || ''),
  };
}

function cardMatches(a, b) {
  if (!a || !b) return false;
  const aCardId = deriveCardId(a);
  const bCardId = deriveCardId(b);
  if (aCardId && bCardId) return aCardId === bCardId;
  if (a.apiId && b.apiId) return a.apiId === b.apiId;
  return a.name === b.name && a.set === b.set && a.game === b.game;
}

// ─── Riftbound symbol rendering ───────────────────────────────────────────────
const RIFTBOUND_SYMBOLS = {
  ':rb_energy_0:':     { label: '0 Energy' },
  ':rb_energy_1:':     { label: '1 Energy' },
  ':rb_energy_2:':     { label: '2 Energy' },
  ':rb_energy_3:':     { label: '3 Energy' },
  ':rb_energy_4:':     { label: '4 Energy' },
  ':rb_energy_5:':     { label: '5 Energy' },
  ':rb_energy_6:':     { label: '6 Energy' },
  ':rb_energy_7:':     { label: '7 Energy' },
  ':rb_energy_8:':     { label: '8 Energy' },
  ':rb_energy_9:':     { label: '9 Energy' },
  ':rb_energy_10:':    { label: '10 Energy' },
  ':rb_energy_11:':    { label: '11 Energy' },
  ':rb_energy_12:':    { label: '12 Energy' },
  ':rb_rune_rainbow:': { label: 'Rune' },
  ':rb_rune_fury:':    { label: 'Fury Rune' },
  ':rb_rune_mind:':    { label: 'Mind Rune' },
  ':rb_rune_chaos:':   { label: 'Chaos Rune' },
  ':rb_rune_calm:':    { label: 'Calm Rune' },
  ':rb_rune_body:':    { label: 'Body Rune' },
  ':rb_might:':        { label: 'Might' },
  ':rb_exhaust:':      { label: 'Exhaust' },
};

// Splits a string containing :rb_*: tokens into an array of strings and
// React <img> elements. Falls back to the raw token if no mapping exists.
// Returns the original string when no tokens are present.
function renderRiftboundSymbols(text) {
  if (!text || typeof text !== 'string') return text;
  const tokenRegex = /:rb_[a-z0-9_]+:/g;
  const parts = [];
  let lastIndex = 0;
  let match;
  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
    const token = match[0];
    const key = token.slice(1, -1); // strip surrounding colons
    const sym = RIFTBOUND_SYMBOLS[token];
    if (sym) {
      parts.push(React.createElement('img', {
        key: key + '-' + match.index,
        src: '/images/riftbound-symbols/' + key + '.svg',
        alt: sym.label,
        title: sym.label,
        className: 'rb-symbol-img',
        style: { width: '1.1em', height: '1.1em', verticalAlign: 'middle', display: 'inline-block', margin: '0 1px' },
      }));
    } else {
      parts.push(token);
    }
    lastIndex = tokenRegex.lastIndex;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts.length ? parts : text;
}
