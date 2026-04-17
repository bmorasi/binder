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

function buildProfileLists(cards, privateLists) {
  const privateListSet = new Set(
    (Array.isArray(privateLists) ? privateLists : [])
      .map((value) => normalizeProfileListValue(value).toLowerCase())
      .filter(Boolean)
  );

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

  return grouped
    .map((list) => ({
      ...list,
      cardCount: list.cards.length
    }))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}
