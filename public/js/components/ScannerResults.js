function ScannerResults({ detections, onSelectCard, onClose, targetList, lists, isInList, addCardToList, removeCardFromList }) {
  const list = Array.isArray(detections) ? detections : [];
  const [altOpen, setAltOpen] = useState({});
  if (!list.length) return null;

  const targetListMeta = lists.find(l => l.id === targetList) || { name: 'collection' };

  function toggleAlt(idx) {
    setAltOpen(prev => ({ ...prev, [idx]: !prev[idx] }));
  }

  const cardCount = list.length;
  const gridClass = cardCount === 1
    ? 'scanner-detections scanner-detections-1'
    : cardCount <= 4
      ? 'scanner-detections scanner-detections-2'
      : 'scanner-detections scanner-detections-3';

  return (
    <div className="scanner-results-overlay">
      <div className="scanner-results-head">
        <h2>{cardCount === 1 ? 'Card detected' : `${cardCount} cards detected`}</h2>
        <button className="btn-cancel" onClick={onClose}>Close</button>
      </div>

      <div className="scanner-results-content">
        <div className={gridClass}>
          {list.map((detection, idx) => {
            const extracted = detection?.extracted || {};
            const matches = Array.isArray(detection?.matches) ? detection.matches : [];
            const top = matches[0];
            const alternates = matches.slice(1, 6);
            const lang = String(extracted.language || '').toUpperCase();
            const isOpen = !!altOpen[idx];

            return (
              <div key={`detection-${idx}`} className="scanner-detection-card">
                <div className="scanner-detection-head">
                  <div className="scanner-detection-title">
                    {extracted.name || top?.name || 'Unknown card'}
                    {lang && lang !== 'EN' && <span className="scanner-detection-lang">{lang}</span>}
                  </div>
                  {extracted.code && <div className="scanner-detection-code">{extracted.code}</div>}
                </div>

                {top ? (
                  <>
                    {top.imageUrl ? (
                      <img src={top.imageUrl} alt={top.name} className="scanner-detection-image" />
                    ) : (
                      <div className="scanner-detection-image scanner-no-image">No image</div>
                    )}
                    <div className="scanner-detection-body">
                      <div className="scanner-detection-name">{top.name}</div>
                      <div className="scanner-detection-meta">
                        {top.game}{top.set ? ` • ${top.set}` : ''}{top.setCode ? ` (${top.setCode})` : ''}
                      </div>
                      {top.confidencePct ? (
                        <div className="scanner-detection-confidence">{top.confidencePct}% match</div>
                      ) : null}
                      <div className="scanner-detection-actions">
                        <button
                          className="add-btn"
                          onClick={() => onSelectCard(top)}
                          disabled={!targetList}
                        >
                          ✓ Add to {targetListMeta.name}
                        </button>
                        {alternates.length > 0 && (
                          <button
                            type="button"
                            className="btn-cancel scanner-alt-toggle"
                            onClick={() => toggleAlt(idx)}
                          >
                            {isOpen ? 'Hide alternates' : `Alternates (${alternates.length})`}
                          </button>
                        )}
                      </div>
                    </div>
                    {isOpen && alternates.length > 0 && (
                      <div className="scanner-alt-grid">
                        {alternates.map(card => (
                          <div
                            key={`alt-${idx}-${card.apiId || card.name}-${card.setCode || ''}`}
                            className="scanner-alt-card"
                            onClick={() => onSelectCard(card)}
                          >
                            {card.imageUrl ? (
                              <img src={card.imageUrl} alt={card.name} className="scanner-alt-image" />
                            ) : (
                              <div className="scanner-alt-image scanner-no-image">No img</div>
                            )}
                            <div className="scanner-alt-body">
                              <div className="scanner-alt-name">{card.name}</div>
                              <div className="scanner-alt-meta">{card.game}</div>
                              {card.confidencePct ? (
                                <div className="scanner-alt-confidence">{card.confidencePct}%</div>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="scanner-detection-empty">
                    <p>No matches found in our databases.</p>
                    {extracted.name && <p className="scanner-detection-meta">AI read: "{extracted.name}"{extracted.code ? ` • ${extracted.code}` : ''}</p>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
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
