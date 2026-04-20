function CardDetailsModal({ card, onClose, lists = [], defaultListId = '', onAddCard, onRemoveCard }) {
  if (!card) return null;

  const [selectedListId, setSelectedListId] = useState(card.listId || defaultListId || lists[0]?.id || '');
  const [quantity, setQuantity] = useState(Math.max(0, Number(card.quantity) || 0));
  const [condition, setCondition] = useState(card.condition || 'NM');
  const [priority, setPriority] = useState(card.priority || 'medium');
  const [adding, setAdding] = useState(false);
  const [localId, setLocalId] = useState(card._id || null);

  useEffect(() => {
    setSelectedListId(card.listId || defaultListId || lists[0]?.id || '');
    setQuantity(Math.max(0, Number(card.quantity) || 0));
    setCondition(card.condition || 'NM');
    setPriority(card.priority || 'medium');
    setAdding(false);
    setLocalId(card._id || null);
  }, [card, defaultListId]);

  async function handleStep(newQty) {
    if (!selectedListId) return;
    setQuantity(newQty);
    setAdding(true);
    try {
      if (newQty <= 0) {
        const removeFromId = card.listId || selectedListId;
        if (typeof onRemoveCard === 'function') await onRemoveCard({ ...card, _id: localId }, removeFromId);
        setLocalId(null);
      } else {
        const cardForAdd = localId ? { ...card, _id: localId } : { ...card, _id: undefined };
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
    { label: 'Language', value: card.language && card.language !== 'EN' ? card.language : '' },
    { label: 'Image', value: card.imageFallbackUsed ? `Fallback (${card.imageFallbackLabel || card.imageLanguage || 'EN'})` : '' },
    { label: 'Foil', value: card.foil ? 'Yes' : '' },
    { label: 'Priority', value: card.priority },
    { label: 'Max Price', value: card.maxPrice ? String(card.maxPrice) : '' },
  ].filter(item => String(item.value || '').trim());

  const description = String(card.description || '').trim();
  const notes = String(card.notes || '').trim();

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

        <div className="card-details-content">
          <div className="card-details-image-wrap">
            <CardImage card={card} />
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
