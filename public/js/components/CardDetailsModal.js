function CardDetailsModal({ card, onClose }) {
  if (!card) return null;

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
