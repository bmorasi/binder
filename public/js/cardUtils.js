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
