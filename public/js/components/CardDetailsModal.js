function CardDetailsModal({ card, variants = [], allCards = [], onClose, lists = [], defaultListId = '', onAddCard, onRemoveCard }) {
  if (!card) return null;

  // Strip known variant suffixes to find the base card name for grouping.
  // "parallel art" must come before "parallel" so the longer form matches first.
  const stripVariantSuffix = (name) => String(name || '')
    .replace(/\s*\((alternate art|parallel art|parallel|red super alternate art|wanted|manga|showcase|overnumbered|signature)\)\s*/gi, '')
    .trim();

  // Key used to group sibling variants regardless of language.
  //   printKey → server-assigned stable print key (most reliable; set on all
  //              Pokémon cards once the anchor fires, also on MTG/YGO).
  //   MTG      → oracleId (same across all language prints of the same card)
  //   One Piece → apiId with @LANG suffix AND |variant-slug stripped, so
  //              "OP01-024", "OP01-024|parallel", "OP01-024|alternate-art"
  //              all resolve to the same group key "id:OP01-024".
  //   Fallback → English name + set
  const groupKeyFor = (c) => {
    if (!c) return '';
    if (c.printKey) return c.printKey;
    if (c.oracleId) return `oracle:${c.oracleId}`;
    const apiId = String(c.apiId || '');
    if (apiId) return `id:${apiId.split('@')[0].split('|')[0]}`;
    const nameAnchor = stripVariantSuffix(c.englishName || c.name || '');
    return `name:${nameAnchor}|${c.setCode || c.set || ''}`;
  };

  // Consistent per-card identity key: base apiId (no @LANG suffix) + normalized
  // language. This collapses collection cards ("sv3pt5-245") and search results
  // ("sv3pt5-245@EN") for the same language into one entry, while keeping EN and
  // FR copies of the same print distinct.
  const cardPoolKey = (c) => {
    const raw = String(c?.apiId || '');
    const base = raw.split('@')[0];
    if (!base) return `${c?.name || ''}-${c?.setCode || c?.set || ''}`;
    const lang = String(c?.language || 'EN').toUpperCase();
    return `${base}@${lang}`;
  };

  // Compute sibling variants from the passed list (match by language-agnostic key,
  // or by identical English base-name+set for the legacy same-language case).
  const baseCardName = stripVariantSuffix(card.englishName || card.name);
  const cardSetCode = card.setCode || card.set || '';
  const cardGroupKey = groupKeyFor(card);
  const currentPoolKey = cardPoolKey(card);

  // Build a merged pool: collection entries first (they have _id/quantity), then
  // any search-result variants not already represented. This ensures collection
  // siblings are always visible even when infinite-scroll hasn't loaded them yet.
  // cardPoolKey normalizes @LANG so "sv3pt5-245" and "sv3pt5-245@EN" collapse to one.
  const seenPoolKeys = new Set();
  const siblingPool = [];
  for (const c of (allCards || [])) {
    const k = cardPoolKey(c);
    if (!seenPoolKeys.has(k)) { seenPoolKeys.add(k); siblingPool.push(c); }
  }
  for (const v of (variants || [])) {
    const k = cardPoolKey(v);
    if (!seenPoolKeys.has(k)) { seenPoolKeys.add(k); siblingPool.push(v); }
  }

  const siblings = siblingPool.filter(v => {
    if (groupKeyFor(v) === cardGroupKey) return true;
    return stripVariantSuffix(v.englishName || v.name) === baseCardName &&
           (v.setCode || v.set || '') === cardSetCode;
  });
  // Ensure the current card is in the list (it might be from a collection, not search results)
  const allVariants = siblings.some(v => cardPoolKey(v) === currentPoolKey)
    ? siblings
    : [card, ...siblings];
  const variantIndex = allVariants.findIndex(v => cardPoolKey(v) === currentPoolKey);

  // Look up a card's actual collection entry so quantity/condition/_id reflect ownership.
  // Strips @LANG from apiId before comparing so search results ("sv3pt5-245@EN") match
  // collection cards saved without suffix ("sv3pt5-245"), and checks language too.
  function findCollectionEntry(ac) {
    if (!ac) return null;
    const acBase = String(ac.apiId || '').split('@')[0];
    const acLang = String(ac.language || 'EN').toUpperCase();
    return allCards.find(c => {
      if (acBase && c.apiId) {
        const cBase = String(c.apiId).split('@')[0];
        const cLang = String(c.language || 'EN').toUpperCase();
        return cBase === acBase && cLang === acLang;
      }
      return ac.name === c.name && (ac.set || ac.setCode) && (ac.set === c.set || ac.setCode === c.setCode) && ac.game === c.game;
    }) || null;
  }

  function resolveCardState(ac) {
    const entry = findCollectionEntry(ac);
    const src = entry || ac;
    return {
      listId:    src.listId || defaultListId || lists[0]?.id || '',
      quantity:  Math.max(0, Number(src.quantity) || 0),
      condition: src.condition || 'NM',
      priority:  src.priority  || 'medium',
      _id:       src._id       || null,
    };
  }

  const [activeIdx, setActiveIdx] = useState(Math.max(0, variantIndex));
  const activeCard = allVariants[activeIdx] || card;

  const initial = resolveCardState(card);
  const [selectedListId, setSelectedListId] = useState(initial.listId);
  const [quantity, setQuantity] = useState(initial.quantity);
  const [condition, setCondition] = useState(initial.condition);
  const [priority, setPriority] = useState(initial.priority);
  const [adding, setAdding] = useState(false);
  const [localId, setLocalId] = useState(initial._id);
  const [linkReported, setLinkReported] = useState(false);
  const [linkReporting, setLinkReporting] = useState(false);

  // Reset all form state when the card prop changes (new card opened)
  useEffect(() => {
    const startIdx = Math.max(0, variantIndex);
    const ac = allVariants[startIdx] || card;
    const s = resolveCardState(ac);
    setActiveIdx(startIdx);
    setSelectedListId(s.listId);
    setQuantity(s.quantity);
    setCondition(s.condition);
    setPriority(s.priority);
    setAdding(false);
    setLocalId(s._id);
    setLinkReported(false);
    setLinkReporting(false);
  }, [card, defaultListId]);

  // Sync form state when navigating to a different variant (‹ ›)
  function navigateToVariant(newIdx) {
    const ac = allVariants[newIdx] || card;
    const s = resolveCardState(ac);
    setActiveIdx(newIdx);
    setSelectedListId(s.listId);
    setQuantity(s.quantity);
    setCondition(s.condition);
    setPriority(s.priority);
    setAdding(false);
    setLocalId(s._id);
    setLinkReported(false);
  }

  async function handleStep(newQty) {
    if (!selectedListId) return;
    setQuantity(newQty);
    setAdding(true);
    try {
      if (newQty <= 0) {
        const removeFromId = activeCard.listId || selectedListId;
        if (typeof onRemoveCard === 'function') await onRemoveCard({ ...activeCard, _id: localId }, removeFromId);
        setLocalId(null);
      } else {
        const cardForAdd = localId ? { ...activeCard, _id: localId } : { ...activeCard, _id: undefined };
        const saved = typeof onAddCard === 'function' ? await onAddCard(cardForAdd, selectedListId, { quantity: String(newQty), condition, priority }) : null;
        if (saved?._id) setLocalId(saved._id);
      }
    } finally {
      setAdding(false);
    }
  }
  const selectedList = lists.find((list) => list.id === selectedListId) || null;
  const isWishlistTarget = !!selectedList?.isWishlist || String(selectedList?.name || '').toLowerCase() === 'wishlist';

  const cardmarketGamePath = {
    MTG: 'Magic',
    'Pokémon': 'Pokemon',
    'Yu-Gi-Oh!': 'Yugioh',
    Lorcana: 'Lorcana',
    Riftbound: 'riftbound',
    'One Piece': 'OnePiece',
  }[activeCard.game] || 'Pokemon';
  const cardmarketQuery = [activeCard.name, activeCard.setCode || activeCard.set].filter(Boolean).join(' ').trim();
  const cardmarketUrl = activeCard.cardmarketUrl || `https://www.cardmarket.com/en/${cardmarketGamePath}/Products/Search?searchString=${encodeURIComponent(cardmarketQuery)}`;

  async function handleReportBrokenLink(e) {
    e.preventDefault();
    if (linkReported || linkReporting) return;
    setLinkReporting(true);
    try {
      await fetch('/api/broken-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          game: activeCard.game || '',
          cardName: activeCard.name || '',
          setCode: activeCard.setCode || activeCard.set || '',
          cardmarketUrl,
        }),
      });
      setLinkReported(true);
    } finally {
      setLinkReporting(false);
    }
  }

  const details = [
    { label: 'Name', value: activeCard.name },
    { label: 'Set', value: activeCard.set },
    { label: 'Set Code', value: activeCard.setCode },
    { label: 'Number', value: activeCard.number },
    { label: 'Rarity', value: activeCard.rarity },
    { label: 'Type', value: activeCard.typeLine },
    { label: 'Language', value: activeCard.language && activeCard.language !== 'EN' ? activeCard.language : '' },
    { label: 'Image', value: activeCard.imageFallbackUsed ? `Fallback (${activeCard.imageFallbackLabel || activeCard.imageLanguage || 'EN'})` : '' },
    { label: 'Foil', value: activeCard.foil ? 'Yes' : '' },
    { label: 'Priority', value: activeCard.priority },
    { label: 'Max Price', value: activeCard.maxPrice ? String(activeCard.maxPrice) : '' },
  ].filter(item => String(item.value || '').trim());

  const description = String(activeCard.description || '').trim();
  const notes = String(activeCard.notes || '').trim();

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal card-details-modal">
        <div className="card-details-head">
          <div className="head-nav">
          <h2>Card Details</h2>
          {allVariants.length > 1 && (() => {
            const curLang = String(activeCard.language || 'EN').toUpperCase();
            const sameLangIdxs = allVariants
              .map((v, i) => ({ v, i }))
              .filter(({ v }) => String(v.language || 'EN').toUpperCase() === curLang)
              .map(({ i }) => i);
            const pos = sameLangIdxs.indexOf(activeIdx);
            const prevIdx = pos > 0 ? sameLangIdxs[pos - 1] : -1;
            const nextIdx = pos >= 0 && pos < sameLangIdxs.length - 1 ? sameLangIdxs[pos + 1] : -1;
            if (sameLangIdxs.length < 2) return null;
            return (
              <div className="variant-nav-arrows">
                <button className="variant-nav-btn" onClick={() => prevIdx >= 0 && navigateToVariant(prevIdx)} disabled={prevIdx < 0} title="Previous variant (same language)">‹</button>
                <span className="variant-nav-label">{activeCard.name}{curLang !== 'EN' ? ` · ${curLang}` : ''}</span>
                <button className="variant-nav-btn" onClick={() => nextIdx >= 0 && navigateToVariant(nextIdx)} disabled={nextIdx < 0} title="Next variant (same language)">›</button>
              </div>
            );
          })()}
          {allVariants.length > 1 && (() => {
            const LANG_BUTTONS = [
              { code: 'EN', label: 'EN' },
              { code: 'JP', label: 'JP' },
              { code: 'CN', label: 'CN' },
              { code: 'KR', label: 'KR' },
              { code: 'DE', label: 'DE' },
              { code: 'FR', label: 'FR' },
              { code: 'IT', label: 'IT' },
              { code: 'ES', label: 'ES' },
              { code: 'PT', label: 'PT' },
            ];
            const normLang = (v) => String(v.language || 'EN').toUpperCase();
            const langIndices = {};
            allVariants.forEach((v, i) => {
              const l = normLang(v);
              if (!langIndices[l]) langIndices[l] = [];
              langIndices[l].push(i);
            });
            const activeLang = normLang(activeCard);
            const handleLangClick = (code) => {
              const idxs = langIndices[code];
              if (!idxs || !idxs.length) return;
              if (code === activeLang && idxs.length > 1) {
                const pos = idxs.indexOf(activeIdx);
                navigateToVariant(idxs[(pos + 1) % idxs.length]);
              } else {
                navigateToVariant(idxs[0]);
              }
            };
            // Include any unexpected language codes present in data as extra buttons
            const extraLangs = Object.keys(langIndices).filter(l => !LANG_BUTTONS.some(b => b.code === l));
            const buttons = [...LANG_BUTTONS, ...extraLangs.map(l => ({ code: l, label: l }))];
            return (
              <div className="variant-nav">
                {buttons.map(b => {
                  const available = !!(langIndices[b.code] && langIndices[b.code].length);
                  const isActive = b.code === activeLang;
                  const count = available ? langIndices[b.code].length : 0;
                  return (
                    <button
                      key={b.code}
                      className={`variant-lang-btn${isActive ? ' active' : ''}`}
                      onClick={() => handleLangClick(b.code)}
                      disabled={!available}
                      title={available ? (count > 1 ? `${b.label} (${count} prints — click to cycle)` : b.label) : `${b.label} (not available)`}
                    >{b.label}{count > 1 ? <sup>{count}</sup> : null}</button>
                  );
                })}
              </div>
            );
          })()}
          </div>
          <div className="head-sub">
            <a className="market-link" href={cardmarketUrl} target="_blank" rel="noopener noreferrer">↗ Cardmarket</a>
            <button
              className="btn-link-report"
              onClick={handleReportBrokenLink}
              disabled={linkReported || linkReporting}
              title="Report this Cardmarket link as broken"
            >{linkReported ? '✓ Reported' : linkReporting ? '…' : '⚑ Broken link?'}</button>
            <button className="btn-close-sticky" onClick={onClose} title="Close">✕</button>
          </div>
        </div>

        <div className="card-details-content">
          <div className="card-details-image-wrap">
            <CardImage card={activeCard} />
          </div>

          {typeof onAddCard === 'function' ? (
          <div className="card-details-add-panel">
            <div className="card-details-label">Add To Collection</div>
            <div className="field-row">
              <div className="field">
                <label>List</label>
                <select value={selectedListId} onChange={e => setSelectedListId(e.target.value)}>
                  <option value="">Select a list…</option>
                  {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Condition</label>
                <select value={condition} onChange={e => setCondition(e.target.value)}>
                  {CONDITIONS.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </div>
            </div>
            {isWishlistTarget ? (
              <div className="field">
                <label>Priority</label>
                <select value={priority} onChange={e => setPriority(e.target.value)}>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
            ) : null}
            <div className="field">
              <label>{adding ? ' — saving…' : ''}</label>
              <div className="qty-stepper">
                <button type="button" className="qty-btn" onClick={() => handleStep(Math.max(0, quantity - 1))}>−</button>
                <div className="qty-stepper-status">
                  <span className="qty-owned-label">{quantity > 0 ? 'Owned' : 'Not Owned'}</span>
                  {quantity > 0 && <span className="qty-owned-amount">Amount: {quantity}</span>}
                </div>
                <button type="button" className="qty-btn" onClick={() => handleStep(quantity + 1)}>+</button>
              </div>
            </div>
          </div>
        ) : null}

          <PriceTrend card={activeCard} />

          <div className="card-details-grid">
            {details.map(item => (
              <div key={item.label} className="card-details-row">
                <div className="card-details-label">{item.label}</div>
                <div className="card-details-value">{item.value}</div>
              </div>
            ))}
          </div>
        </div>

        {description ? (
          <div className="card-details-notes">
            <div className="card-details-label">Description</div>
            <div className="card-details-value">{description}</div>
          </div>
        ) : null}

        {notes ? (
          <div className="card-details-notes">
            <div className="card-details-label">Notes</div>
            <div className="card-details-value">{notes}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
