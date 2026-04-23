function CardDetailsModal({
  card,
  onClose,
  lists = [],
  defaultListId = '',
  onAddCard,
  activeLanguage = 'EN',
  requestedLanguages = [],
  availableLanguages = [],
  unavailableLanguages = [],
  languageErrors = {},
  languageLoading = false,
  languageError = '',
  onSelectLanguage,
}) {
  if (!card) return null;

  const [selectedListId, setSelectedListId] = useState(defaultListId || lists[0]?.id || '');
  const [quantity, setQuantity] = useState(String(Math.max(1, Number(card.quantity) || 1)));
  const [condition, setCondition] = useState(card.condition || 'NM');
  const [priority, setPriority] = useState(card.priority || 'medium');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    setSelectedListId(defaultListId || lists[0]?.id || '');
    setQuantity(String(Math.max(1, Number(card.quantity) || 1)));
    setCondition(card.condition || 'NM');
    setPriority(card.priority || 'medium');
    setAdding(false);
  }, [card, defaultListId, lists]);

  const selectedList = lists.find((list) => list.id === selectedListId) || null;
  const isWishlistTarget = !!selectedList?.isWishlist || String(selectedList?.name || '').toLowerCase() === 'wishlist';
  const languageCodes = (requestedLanguages.length ? requestedLanguages : ['EN']).map((lang) => String(lang || '').toUpperCase());
  const availableSet = new Set((availableLanguages || []).map((lang) => String(lang || '').toUpperCase()));
  const unavailableSet = new Set((unavailableLanguages || []).map((lang) => String(lang || '').toUpperCase()));

  const cardmarketGamePath = {
    MTG: 'Magic',
    'Pokémon': 'Pokemon',
    'Yu-Gi-Oh!': 'Yugioh',
    Lorcana: 'Lorcana',
    Riftbound: 'riftbound',
    'One Piece': 'OnePiece',
  }[card.game] || 'Pokemon';
  const cardmarketQuery = [card.name, card.setCode || card.set].filter(Boolean).join(' ').trim();
  const cardmarketUrl = `https://www.cardmarket.com/en/${cardmarketGamePath}/Products/Search?searchString=${encodeURIComponent(cardmarketQuery)}`;

  const details = [
    { label: 'Name', value: card.name },
    { label: 'Set', value: card.set },
    { label: 'Set Code', value: card.setCode },
    { label: 'Number', value: card.number },
    { label: 'Rarity', value: card.rarity },
    { label: 'Type', value: card.typeLine },
    { label: 'Language', value: card.language && card.language !== 'EN' ? card.language : 'EN' },
    { label: 'Image', value: card.imageFallbackUsed ? `Fallback (${card.imageFallbackLabel || card.imageLanguage || 'EN'})` : '' },
    { label: 'Foil', value: card.foil ? 'Yes' : '' },
    { label: 'Priority', value: card.priority },
    { label: 'Max Price', value: card.maxPrice ? String(card.maxPrice) : '' },
  ].filter(item => String(item.value || '').trim());

  const description = String(card.description || '').trim();
  const notes = String(card.notes || '').trim();

  async function handleAddFromModal() {
    if (!selectedListId || typeof onAddCard !== 'function') return;
    setAdding(true);
    try {
      await onAddCard(card, selectedListId, { quantity, condition, priority });
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal card-details-modal">
        <div className="card-details-head">
          <h2>Card Details</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <a className="market-link" href={cardmarketUrl} target="_blank" rel="noopener noreferrer">↗ Cardmarket</a>
            <button className="btn-cancel" onClick={onClose}>Close</button>
          </div>
        </div>

        <div className="card-language-nav-wrap">
          <div className="card-details-label">Language Variants</div>
          <div className="card-language-nav" role="tablist" aria-label="Card languages">
            {languageCodes.map((lang) => {
              const isActive = String(activeLanguage || '').toUpperCase() === lang;
              const isAvailable = availableSet.has(lang) || isActive;
              const hasError = !!languageErrors?.[lang];
              const isUnavailable = unavailableSet.has(lang) || (!isAvailable && !languageLoading);
              const disabled = languageLoading || isUnavailable;
              return (
                <button
                  key={lang}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`card-language-pill${isActive ? ' active' : ''}${disabled ? ' disabled' : ''}${hasError ? ' warn' : ''}`}
                  disabled={disabled}
                  onClick={() => {
                    if (typeof onSelectLanguage === 'function' && !disabled) onSelectLanguage(lang);
                  }}
                  title={hasError ? String(languageErrors[lang]) : (isUnavailable ? `No ${lang} variant found` : `View ${lang} variant`)}
                >
                  {lang}
                </button>
              );
            })}
          </div>
          {languageLoading ? <div className="card-language-status">Loading language variants…</div> : null}
          {!languageLoading && languageError ? <div className="error-msg card-language-status">{languageError}</div> : null}
        </div>

        <div className="card-details-content">
          <div className="card-details-image-wrap">
            <CardImage card={card} />
          </div>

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
            <div className="field-row">
              <div className="field">
                <label>Quantity</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={quantity}
                  onChange={e => setQuantity(e.target.value)}
                />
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
            </div>
            <div className="modal-actions card-details-actions">
              <button className="btn-save" onClick={handleAddFromModal} disabled={!selectedListId || adding}>
                {adding ? 'Adding…' : 'Add Card'}
              </button>
            </div>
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
