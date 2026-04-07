function ScannerResults({ cards, onSelectCard, onClose, targetList, lists, isInList, addCardToList, removeCardFromList }) {
  if (!cards || cards.length === 0) return null;

  const topCard = cards[0];
  const restCards = cards.slice(1);
  const targetListMeta = lists.find(l => l.id === targetList) || { name: 'collection' };

  const handleCardClick = (card) => {
    onSelectCard(card);
  };

  return (
    <div className="scanner-results-overlay">
      <div className="scanner-results-head">
        <h2>Scanner Results - All Games</h2>
        <button className="btn-cancel" onClick={onClose}>Close</button>
      </div>

      <div className="scanner-results-content">
        <div className="scanner-top-result">
          <div className="scanner-top-inner">
            {topCard.imageUrl ? (
              <img src={topCard.imageUrl} alt={topCard.name} className="scanner-top-image" />
            ) : (
              <div className="scanner-top-image scanner-no-image">
                No image available
              </div>
            )}
            <div>
              <h1 className="scanner-top-name">{topCard.name}</h1>
              <p className="scanner-top-meta">
                {topCard.game} • {topCard.set || 'Unknown'} {topCard.setCode ? `(${topCard.setCode})` : ''}
              </p>
              {topCard.rarity && <p className="scanner-top-rarity">Rarity: {topCard.rarity}</p>}
              {topCard.typeLine && <p className="scanner-top-type">Type: {topCard.typeLine}</p>}
              {topCard.description && <p className="scanner-top-description">{topCard.description}</p>}
              <div className="scanner-confirm-row">
                <button
                  className="add-btn"
                  onClick={() => handleCardClick(topCard)}
                >
                  ✓ Confirm — Add to {targetListMeta.name}
                </button>
              </div>
              {topCard.confidencePct ? (
                <p className="scanner-top-confidence">
                  Match confidence: {topCard.confidencePct}%
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {restCards.length > 0 && (
          <div className="scanner-other-matches">
            <h3>Other matches</h3>
            <div className="scanner-other-grid">
              {restCards.map(card => {
                const inList = isInList(card, targetList);
                return (
                  <div
                    key={`scanner-${card.apiId || `${card.name}-${card.setCode}`}`}
                    onClick={() => handleCardClick(card)}
                    className="scanner-other-card"
                  >
                    {card.imageUrl ? (
                      <img src={card.imageUrl} alt={card.name} className="scanner-other-image" />
                    ) : (
                      <div className="scanner-other-image scanner-no-image">No img</div>
                    )}
                    <div className="scanner-other-body">
                      <div className="scanner-other-name">{card.name}</div>
                      <div className="scanner-other-game">{card.game}</div>
                      {card.confidencePct ? (
                        <div className="scanner-other-confidence">{card.confidencePct}% match</div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
