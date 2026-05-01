const fetch = require('node-fetch');
const { buildCatalogKeysFromLegacyCard } = require('./lib/catalogKeys.js');
async function fetchJson(url, retries = 5) {
  let lastErr = null;
  for (let i = 0; i <= retries; i += 1) {
    try {
      await throttleRequest(url);
      const res = await fetch(url);
      if (!res.ok) {
        if (res.status === 429 && i < retries) {
          const retryAfterHeader = res.headers.get('retry-after');
          const retryAfterSeconds = Number(retryAfterHeader);
          const waitMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
            ? retryAfterSeconds * 1000
            : 1000 * (i + 1);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
function firstNonEmpty(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
async function collectOnePiece(maxSets, maxCards) {
  const setsData = await fetchJson('https://optcgapi.com/api/allSets');
  const setList = Array.isArray(setsData) ? setsData : (setsData.data || []);
  const perSetLimit = Number.isFinite(maxCards) && maxCards > 0 ? maxCards : Number.MAX_SAFE_INTEGER;
  const sets = setList.slice(0, maxSets).map((s) => ({
    code: firstNonEmpty(s.set_id, s.setId, s.id),
    name: firstNonEmpty(s.name, s.setName, s.set_name),
    releaseDate: firstNonEmpty(s.release_date, s.releaseDate),
  }));

  const cards = [];
  console.log(`[One Piece] sets discovered: ${sets.length}`);

  async function fetchOnePieceSetCards(setCode) {
    const compactCode = String(setCode || '').replace(/[^A-Za-z0-9]/g, '');
    const possibleCodes = [...new Set([String(setCode || ''), compactCode].filter(Boolean))];
    const urls = [];

    for (const code of possibleCodes) {
      urls.push(`https://optcgapi.com/api/sets/filtered/?set_id=${encodeURIComponent(code)}`);
      urls.push(`https://optcgapi.com/api/sets/filtered?set_id=${encodeURIComponent(code)}`);
      urls.push(`https://optcgapi.com/api/sets/${encodeURIComponent(code)}`);
      urls.push(`https://www.optcgapi.com/api/sets/filtered/?set_id=${encodeURIComponent(code)}`);
      urls.push(`https://www.optcgapi.com/api/sets/${encodeURIComponent(code)}`);
    }

    for (const url of urls) {
      try {
        const data = await fetchJson(url, 3);
        const list = Array.isArray(data) ? data : (data.data || []);
        if (list.length) return { list, url };
      } catch {
        // Try the next fallback URL.
      }
    }

    return { list: [], url: '' };
  }

  for (let i = 0; i < sets.length; i += 1) {
    const set = sets[i];
    const setLabel = firstNonEmpty(set.code, set.name, `set-${i + 1}`);
    console.log(`[One Piece] (${i + 1}/${sets.length}) ${setLabel}`);

    const { list: cardList, url } = await fetchOnePieceSetCards(set.code);
    if (!cardList.length) {
      console.warn(`[One Piece] No cards returned for ${setLabel}`);
      continue;
    }

    const rawSetCards = cardList.slice(0, perSetLimit);
    const setCards = dedupeOnePieceProviderRows(rawSetCards, set.code);
    if (setCards.length !== rawSetCards.length) {
      console.warn(`[One Piece] Removed ${rawSetCards.length - setCards.length} duplicate provider rows from ${setLabel}`);
    }
    const groupedCards = groupOnePieceVariants(setCards);
    for (const group of Object.values(groupedCards)) {
      const cardsInGroup = [group.base, ...(group.variants || [])].filter(Boolean);
      for (const c of cardsInGroup) {
        const parsed = parseOnePieceCard(c);
        cards.push(normalizeCard({
          id: c.id,
          card_id: c.card_id,
          card_set_id: c.card_set_id,
          cardSetId: c.card_set_id,
          name: parsed.base_name || c.name,
          card_name: parsed.base_name || c.card_name || c.name,
          artVariant: parsed.art_variant || '',
          variantLabels: parsed.variant_labels,
          variantSuffix: parsed.variant_suffix || '',
          variantType: parsed.variant_type || '',
          appearanceSetCode: parsed.appearance_set_code || c.set_id || c.setId || '',
          originSetCode: parsed.origin_set_code || '',
          isReprint: parsed.is_reprint,
          variantGroupKey: parsed.variant_group_key || '',
          cardImageId: c.card_image_id || c.image_id || '',
          set: c.set,
          setName: c.setName,
          set_name: c.set_name,
          set_id: c.set_id,
          setId: c.setId,
          image_url: c.image_url,
          imageUrl: c.imageUrl,
          card_image: c.card_image,
          card_type: c.card_type,
          type: c.type,
          language: c.language || c.lang,
          rarity: c.rarity,
          number: c.card_set_id ? parseInt(String(c.card_set_id).split('-')[1], 10) || '' : '',
          description: c.effect || c.text || c.card_effect || c.card_text,
        }, 'One Piece', 'optcgapi', c.language || c.lang || 'EN', { setCode: set.code, setName: set.name }));
      }
    }

    console.log(`[One Piece] Added ${setCards.length} cards from ${setLabel}${url ? ` via ${url}` : ''}; running total ${cards.length}`);
  }
  return { sets, cards };
}
async function run() {
  try {
    const cards = await collectOnePiece(100, 1000);
    const groups = {};
    cards.forEach(card => {
      const keys = buildCatalogKeysFromLegacyCard(card);
      const variantKey = keys.variantKey;
      if (!groups[variantKey]) groups[variantKey] = [];
      groups[variantKey].push(card);
    });
    const duplicates = Object.entries(groups).filter(([key, group]) => group.length > 1);
    if (duplicates.length === 0) { console.log('No duplicates found.'); return; }
    const [variantKey, group] = duplicates[0];
    console.log('VariantKey:', variantKey);
    group.forEach(row => {
      console.log(JSON.stringify({
        apiId: row.apiId, localId: row.localId, cardSetId: row.cardSetId, setCode: row.setCode,
        appearanceSetCode: row.appearanceSetCode, originSetCode: row.originSetCode,
        artVariant: row.artVariant, rarity: row.rarity, language: row.language,
        imageUrl: row.imageUrl, name: row.name, number: row.number, modifier: row.modifier
      }, null, 2));
    });
  } catch (err) { console.error(err); process.exit(1); }
}
run();