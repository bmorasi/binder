function ScannerResults({ cards, onSelectCard, onClose, targetList, lists, isInList, addCardToList, removeCardFromList }) {
  if (!cards || cards.length === 0) return null;

  const topCard = cards[0];
  const restCards = cards.slice(1);
  const targetListMeta = lists.find(l => l.id === targetList) || { name: 'collection' };

  const handleCardClick = (card) => {
    onSelectCard(card);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.8)', display: 'flex', flexDirection: 'column', zIndex: 1000 }}>
      {/* Header */}
      <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, color: 'var(--text1)', fontSize: 18 }}>Scanner Results — All Games</h2>
        <button className="btn-cancel" onClick={onClose} style={{ padding: '6px 12px' }}>Close</button>
      </div>

      {/* Main content */}
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        {/* Top result - large detail view */}
        <div style={{ padding: '24px', borderBottom: '2px solid var(--border)', backgroundColor: 'var(--bg2)' }}>
          <div style={{ maxWidth: 600, margin: '0 auto' }}>
            {topCard.imageUrl ? (
              <img src={topCard.imageUrl} alt={topCard.name} style={{ width: '100%', maxHeight: 400, borderRadius: 'var(--r)', marginBottom: 16, objectFit: 'cover' }} />
            ) : (
              <div style={{ width: '100%', height: 300, backgroundColor: 'var(--bg1)', borderRadius: 'var(--r)', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text3)' }}>
                No image available
              </div>
            )}
            <div>
              <h1 style={{ margin: '0 0 8px 0', color: 'var(--text1)', fontSize: 24 }}>{topCard.name}</h1>
              <p style={{ margin: '0 0 12px 0', color: 'var(--text2)', fontSize: 14 }}>
                {topCard.game} • {topCard.set || 'Unknown'} {topCard.setCode ? `(${topCard.setCode})` : ''}
              </p>
              {topCard.rarity && <p style={{ margin: '0 0 12px 0', color: 'var(--gold2)', fontSize: 13 }}>Rarity: {topCard.rarity}</p>}
              {topCard.typeLine && <p style={{ margin: '0 0 12px 0', color: 'var(--text2)', fontSize: 13 }}>Type: {topCard.typeLine}</p>}
              {topCard.description && <p style={{ margin: '0 0 12px 0', color: 'var(--text2)', fontSize: 13, lineHeight: 1.5, maxHeight: 120, overflowY: 'auto' }}>{topCard.description}</p>}
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="add-btn"
                  onClick={() => handleCardClick(topCard)}
                  style={{ flex: 1, padding: '10px 16px' }}
                >
                  ✓ Confirm — Add to {targetListMeta.name}
                </button>
              </div>
              {topCard.confidencePct ? (
                <p style={{ margin: '12px 0 0 0', color: 'var(--text3)', fontSize: 11, textAlign: 'center' }}>
                  Match confidence: {topCard.confidencePct}%
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {/* Rest of results */}
        {restCards.length > 0 && (
          <div style={{ padding: '16px', flex: 1, overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 12px 0', color: 'var(--text2)', fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Other matches</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 12 }}>
              {restCards.map(card => {
                const inList = isInList(card, targetList);
                return (
                  <div
                    key={`scanner-${card.apiId || `${card.name}-${card.setCode}`}`}
                    onClick={() => handleCardClick(card)}
                    style={{
                      cursor: 'pointer',
                      backgroundColor: 'var(--bg1)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--r)',
                      overflow: 'hidden',
                      transition: 'border-color 0.2s',
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.borderColor = 'var(--gold2)'}
                    onMouseLeave={(e) => e.currentTarget.style.borderColor = 'var(--border)'}
                  >
                    {card.imageUrl ? (
                      <img src={card.imageUrl} alt={card.name} style={{ width: '100%', height: 180, objectFit: 'cover' }} />
                    ) : (
                      <div style={{ width: '100%', height: 180, backgroundColor: 'var(--bg2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text3)', fontSize: 12 }}>No img</div>
                    )}
                    <div style={{ padding: 8 }}>
                      <div style={{ color: 'var(--text1)', fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{card.name}</div>
                      <div style={{ color: 'var(--text3)', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{card.game}</div>
                      {card.confidencePct ? (
                        <div style={{ color: 'var(--gold2)', fontSize: 10, marginTop: 4 }}>{card.confidencePct}% match</div>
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
