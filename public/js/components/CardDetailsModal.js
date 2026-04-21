function CardDetailsModal({ card, variants = [], allCards = [], onClose, lists = [], defaultListId = '', onAddCard, onRemoveCard }) {
  if (!card) return null;

  // Strip known variant suffixes to find the base card name for grouping
  const stripVariantSuffix = (name) => String(name || '')
    .replace(/\s*\((alternate art|parallel art|red super alternate art|wanted|manga|showcase|overnumbered|signature)\)\s*/gi, '')
    .trim();

  // Compute sibling variants from the passed list (same base name + same set)
  const baseCardName = stripVariantSuffix(card.name);
  const cardSetCode = card.setCode || card.set || '';
  const siblings = variants.filter(v =>
    stripVariantSuffix(v.name) === baseCardName &&
    (v.setCode || v.set || '') === cardSetCode
  );
  // Ensure the current card is in the list (it might be from a collection, not search results)
  const allVariants = siblings.some(v => (v.apiId || `${v.name}-${v.setCode}`) === (card.apiId || `${card.name}-${card.setCode}`))
    ? siblings
    : [card, ...siblings];
  const variantIndex = allVariants.findIndex(v => (v.apiId || `${v.name}-${v.setCode}`) === (card.apiId || `${card.name}-${card.setCode}`));

  // Look up a card's actual collection entry so quantity/condition/_id reflect ownership
  function findCollectionEntry(ac) {
    if (!ac) return null;
    return allCards.find(c => {
      if (ac.apiId && c.apiId) return ac.apiId === c.apiId;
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
          <h2>Card Details</h2>
          {allVariants.length > 1 && (
            <div className="variant-nav">
              <button className="variant-nav-btn" onClick={() => navigateToVariant(Math.max(0, activeIdx - 1))} disabled={activeIdx === 0}>‹</button>
              <span className="variant-nav-label">{activeCard.name}</span>
              <button className="variant-nav-btn" onClick={() => navigateToVariant(Math.min(allVariants.length - 1, activeIdx + 1))} disabled={activeIdx === allVariants.length - 1}>›</button>
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <a className="market-link" href={cardmarketUrl} target="_blank" rel="noopener noreferrer">↗ Cardmarket</a>
            <button
              className="btn-link-report"
              onClick={handleReportBrokenLink}
              disabled={linkReported || linkReporting}
              title="Report this Cardmarket link as broken"
            >{linkReported ? '✓ Reported' : linkReporting ? '…' : '⚑ Broken link?'}</button>
            <button className="btn-cancel" onClick={onClose}>Close</button>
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
