function ScannerResults({ detections, onSelectCard, onClose, targetList, lists, isInList, addCardToList, removeCardFromList }) {
  const { useState } = React;
  if (!Array.isArray(detections) || !detections.length) return null;

  // Flatten all matches across detections, deduplicate, sort by confidence desc
  const seen = new Set();
  const allMatches = [];
  for (const detection of detections) {
    for (const card of (detection?.matches || [])) {
      const key = card.apiId || `${card.name}-${card.setCode}-${card.game}`;
      if (!seen.has(key)) { seen.add(key); allMatches.push(card); }
    }
  }
  allMatches.sort((a, b) => (b.confidence || 0) - (a.confidence || 0));

  const [selectedIdx, setSelectedIdx] = useState(0);
  const top = allMatches[selectedIdx] || allMatches[0];
  const targetListMeta = lists.find(l => l.id === targetList) || { name: 'collection' };
  const cardInList = top && isInList(top, targetList);

  if (!top) return null;

  return (
    <div className="scanner-results-overlay" style={{ zIndex: 200 }}>
      <div className="scanner-results-head">
        <h2>{allMatches.length === 1 ? '1 match found' : `${allMatches.length} matches found`}</h2>
        <button className="btn-cancel" onClick={onClose}>Close</button>
      </div>

      <div className="scanner-results-content" style={{ alignItems: 'center' }}>
        <div className="scanner-detections scanner-detections-1">
          <div className="scanner-detection-card">
            {top.imageUrl ? (
              <img src={top.imageUrl} alt={top.name} className="scanner-detection-image" onClick={() => onSelectCard && onSelectCard(top)} style={{ cursor: 'pointer' }} />
            ) : (
              <div className="scanner-detection-image scanner-no-image">No image</div>
            )}

            <div className="scanner-detection-body">
              <div className="scanner-detection-name">{top.name}</div>
              <div className="scanner-detection-meta">
                {top.game}{top.set ? ` • ${top.set}` : ''}{top.setCode ? ` (${top.setCode})` : ''}
              </div>
              {top.confidencePct != null && (
                <div className="scanner-detection-confidence">{top.confidencePct}% match</div>
              )}

              <div className="scanner-detection-actions">
                <button className="add-btn" onClick={() => onSelectCard && onSelectCard(top)}>
                  {cardInList ? `✓ In ${targetListMeta.name}` : `+ Add to Collection`}
                </button>
              </div>

              {allMatches.length > 1 && (
                <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                  <div style={{ fontSize: 11, color: 'var(--text3)', marginBottom: 6 }}>
                    All matches ({allMatches.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 220, overflowY: 'auto' }}>
                    {allMatches.map((card, idx) => (
                      <div
                        key={card.apiId || `${card.name}-${card.setCode}-${card.game}-${idx}`}
                        onClick={() => setSelectedIdx(idx)}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer',
                          padding: '5px 6px', borderRadius: 'var(--rsm)',
                          background: idx === selectedIdx ? 'var(--bg4)' : 'transparent',
                          border: `1px solid ${idx === selectedIdx ? 'var(--gold)' : 'transparent'}`,
                          transition: 'background .12s, border-color .12s',
                        }}
                      >
                        {card.imageUrl ? (
                          <img src={card.imageUrl} alt={card.name} style={{ width: 32, height: 44, objectFit: 'cover', borderRadius: 3, flexShrink: 0, background: 'var(--bg)' }} />
                        ) : (
                          <div style={{ width: 32, height: 44, borderRadius: 3, background: 'var(--bg3)', flexShrink: 0 }} />
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{card.name}</div>
                          <div style={{ fontSize: 10, color: 'var(--text3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {card.game}{card.set ? ` • ${card.set}` : ''}{card.setCode ? ` (${card.setCode})` : ''}
                          </div>
                        </div>
                        {card.confidencePct != null && (
                          <div style={{ fontSize: 11, color: 'var(--gold2)', fontWeight: 600, flexShrink: 0 }}>{card.confidencePct}%</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
