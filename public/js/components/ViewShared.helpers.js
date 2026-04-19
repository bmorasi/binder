function loadViewSharedPersistentState() {
  try {
    const saved = sessionStorage.getItem('viewSharedState');
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

function saveViewSharedPersistentState(state) {
  try {
    sessionStorage.setItem('viewSharedState', JSON.stringify(state));
  } catch {
    // Ignore session storage errors (private mode, quota exceeded).
  }
}

function normalizeProfileListValue(value) {
  return String(value || '').trim();
}

function getProfileCardListMeta(card) {
  const rawId = normalizeProfileListValue(card?.listId);
  const rawName = normalizeProfileListValue(card?.list);
  const id = rawId || rawName || 'Untitled list';
  const name = rawName || rawId || 'Untitled list';
  const idNorm = id.toLowerCase();
  const nameNorm = name.toLowerCase();
  return {
    id,
    name,
    idNorm,
    nameNorm,
    tokens: [idNorm, nameNorm].filter(Boolean)
  };
}

function buildProfileLists(cards, privateLists, listMeta = []) {
  const privateListSet = new Set(
    (Array.isArray(privateLists) ? privateLists : [])
      .map((value) => normalizeProfileListValue(value).toLowerCase())
      .filter(Boolean)
  );

  // Build lookup from list metadata (logoUrl, isWishlist) keyed by id/name tokens.
  const metaByToken = new Map();
  (Array.isArray(listMeta) ? listMeta : []).forEach((m) => {
    const idTok = normalizeProfileListValue(m?.listId).toLowerCase();
    const nameTok = normalizeProfileListValue(m?.name).toLowerCase();
    const entry = {
      id: normalizeProfileListValue(m?.listId) || normalizeProfileListValue(m?.name),
      name: normalizeProfileListValue(m?.name) || normalizeProfileListValue(m?.listId),
      logoUrl: String(m?.logoUrl || ''),
      isWishlist: !!m?.isWishlist,
    };
    if (idTok) metaByToken.set(idTok, entry);
    if (nameTok && !metaByToken.has(nameTok)) metaByToken.set(nameTok, entry);
  });

  const grouped = [];
  cards.forEach((card, index) => {
    const meta = getProfileCardListMeta(card);

    if (privateListSet.size && (privateListSet.has(meta.idNorm) || privateListSet.has(meta.nameNorm))) {
      return;
    }

    const matchIndex = grouped.findIndex((list) => list.tokens.some((token) => meta.tokens.includes(token)));
    if (matchIndex >= 0) {
      const existing = grouped[matchIndex];
      const mergedTokens = new Set([...existing.tokens, ...meta.tokens]);
      existing.tokens = [...mergedTokens];
      if (!existing.name || existing.name === 'Untitled list') existing.name = meta.name;
      existing.cards.push(card);
      return;
    }

    grouped.push({
      key: `${meta.idNorm || meta.nameNorm || 'untitled'}::${index}`,
      id: meta.id,
      name: meta.name,
      tokens: [...meta.tokens],
      cards: [card]
    });
  });

  // Seed empty lists from metadata so logo/wishlist flags show even when
  // the list has no publicly visible cards yet.
  (Array.isArray(listMeta) ? listMeta : []).forEach((m, idx) => {
    const idTok = normalizeProfileListValue(m?.listId).toLowerCase();
    const nameTok = normalizeProfileListValue(m?.name).toLowerCase();
    if (!idTok && !nameTok) return;
    if (privateListSet.has(idTok) || privateListSet.has(nameTok)) return;
    const alreadyIn = grouped.some((l) => l.tokens.some((t) => t === idTok || t === nameTok));
    if (alreadyIn) return;
    grouped.push({
      key: `meta-${idTok || nameTok}::${idx}`,
      id: normalizeProfileListValue(m?.listId) || normalizeProfileListValue(m?.name),
      name: normalizeProfileListValue(m?.name) || normalizeProfileListValue(m?.listId) || 'Untitled list',
      tokens: [idTok, nameTok].filter(Boolean),
      cards: [],
    });
  });

  return grouped
    .map((list) => {
      // attach metadata if present
      let extra = null;
      for (const t of list.tokens) {
        if (metaByToken.has(t)) { extra = metaByToken.get(t); break; }
      }
      return {
        ...list,
        cardCount: list.cards.length,
        totalCopies: list.cards.reduce((sum, c) => sum + (Number(c.quantity) || 1), 0),
        logoUrl: extra?.logoUrl || '',
        isWishlist: !!extra?.isWishlist,
      };
    })
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}
