function SharedCardTile({ card, isLive, isProfile, showListName, onDelete }) {
  return (
    <div className="card-item" style={isLive ? { position: 'relative' } : undefined}>
      {isLive && (
        <button
          onClick={() => onDelete(card._id)}
          title="Remove from list"
          style={{
            position: 'absolute',
            top: 6,
            right: 6,
            width: 22,
            height: 22,
            borderRadius: '50%',
            background: 'var(--bg3)',
            border: '1px solid var(--border)',
            color: 'var(--text2)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 11,
            fontWeight: 700,
            zIndex: 1,
            lineHeight: 1,
            padding: 0
          }}
        >
          ✕
        </button>
      )}
      <div className="card-img-wrap"><CardImage card={card} /></div>
      <div className="card-body">
        {isProfile && showListName && <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 6 }}>{card.list || card.listId || 'Untitled list'}</div>}
        <div className="card-name">{card.name}</div>
        <div className="card-set">{formatCardSet(card)}</div>
        <div className="card-tags">
          {card.language && card.language !== 'EN' && <span className="tag tag-lang">{card.language}</span>}
          {card.foil && <span className="tag tag-foil">✦ Foil</span>}
          {card.priority && <span className={`tag tag-priority-${card.priority === 'high' ? 'high' : card.priority === 'medium' ? 'med' : 'low'}`}>
            {card.priority === 'high' ? '● High' : card.priority === 'medium' ? '◎ Med' : '○ Low'}
          </span>}
          {card.maxPrice && <span className="tag tag-price">≤ {parseFloat(card.maxPrice).toFixed(2)}</span>}
        </div>
        {card.notes && <div className="card-notes">"{card.notes}"</div>}
        <div className="market-row">
          <a className="market-link" href={cmLink(card.name, card.game, card.setCode)} target="_blank" rel="noopener noreferrer">↗ Cardmarket</a>
          <a className="market-link" href={ebayLink(card.name)} target="_blank" rel="noopener noreferrer">↗ eBay sold</a>
        </div>
      </div>
    </div>
  );
}

function SharedCardGrid({ cards, isLive, isProfile, showListName = false, onDelete }) {
  return (
    <div className="card-grid">
      {cards.map((card) => (
        <SharedCardTile
          key={card._id || card.apiId}
          card={card}
          isLive={isLive}
          isProfile={isProfile}
          showListName={showListName}
          onDelete={onDelete}
        />
      ))}
    </div>
  );
}
