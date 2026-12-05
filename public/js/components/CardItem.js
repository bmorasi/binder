function CardItem({ card, onEdit, onDelete, isNew, isWishlist = false, onPreview, onChangeQuantity, currency = 'usd', exchangeRates = null }) {
  const isWL = isWishlist || card.list?.toLowerCase() === 'wishlist';
  const unit = Number(card.marketPrice);
  const hasPrice = Number.isFinite(unit) && unit > 0;
  const unitConverted = hasPrice ? convertCurrencyAmount(unit, card.marketPriceCurrency || 'USD', String(currency).toUpperCase(), exchangeRates) : 0;
  const qty = card.quantity || 1;
  const change = hasPrice ? computeCardPriceChange(card, currency, exchangeRates) : null;
  const open = () => onPreview && onPreview(card);
  return (
    <div className={`card-item card-clickable${isNew ? ' new-flash' : ''}`}
      role="button" tabIndex={0} aria-label={`View ${card.name}`}
      onClick={open}
      onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } }}>
      <div className="card-actions">
        <button className="icon-btn" onClick={e => { e.stopPropagation(); onEdit(card); }} title="Edit" aria-label={`Edit ${card.name}`}>✎</button>
        <button className="icon-btn del" onClick={e => { e.stopPropagation(); onDelete(card); }} title="Remove" aria-label={`Remove ${card.name}`}>✕</button>
      </div>
      <div className="card-img-wrap">
        <CardImage card={card} />
      </div>
      <div className="card-body">
        <div className="card-name">{card.name}</div>
        <div className="card-set">{formatCardSet(card)}</div>
        <div className="card-tags">
          {!isWL && <span className="tag tag-cond">{card.condition}</span>}
          {!isWL && !onChangeQuantity && card.quantity > 1 && <span className="tag tag-qty">×{card.quantity}</span>}
          {card.graded && <span className="tag tag-graded">◆ {[card.gradingCompany, card.grade].filter(Boolean).join(' ') || 'Graded'}</span>}
          {card.rarity && <span className={`tag ${rarityClass(card.rarity, card.game)}`} title={card.rarity}>{rarityAbbr(card.rarity)}</span>}
          {card.language && card.language !== 'EN' && <span className="tag tag-lang">{card.language}</span>}
          {card.foil && <span className="tag tag-foil">✦ Foil</span>}
          {isWL && <span className={`tag tag-priority-${card.priority==='high'?'high':card.priority==='medium'?'med':'low'}`}>
            {card.priority==='high'?'● High':card.priority==='medium'?'◎ Med':'○ Low'}
          </span>}
          {isWL && card.maxPrice && <span className="tag tag-price">≤ {parseFloat(card.maxPrice).toFixed(2)}</span>}
        </div>
        {!isWL && onChangeQuantity && (
          <div className="qty-stepper" onClick={e => e.stopPropagation()}>
            <button type="button" aria-label={`Decrease quantity of ${card.name}`} disabled={(card.quantity || 1) <= 1} onClick={() => onChangeQuantity(card, -1)}>−</button>
            <span className="qty-value" aria-live="polite">×{card.quantity || 1}</span>
            <button type="button" aria-label={`Increase quantity of ${card.name}`} onClick={() => onChangeQuantity(card, 1)}>+</button>
          </div>
        )}
        {hasPrice && (
          <div className="card-price" title={card.marketPriceSource || ''}>
            {formatDisplayCurrency(unitConverted, currency)}
            {change && Math.abs(change.delta) >= 0.005 && (
              <span className={`price-change ${change.delta > 0 ? 'up' : 'down'}`} title={`Since ${change.since.toLocaleDateString()}`}> {formatPriceChange(change, currency)}</span>
            )}
            {!isWL && qty > 1 && <span className="card-price-total"> · {formatDisplayCurrency(unitConverted * qty, currency)} total</span>}
          </div>
        )}
        {card.notes && <div className="card-notes">"{card.notes}"</div>}
        <div className="market-row">
          <a className="market-link" href={cmLink(card.name, card.game, card.setCode)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>↗ Cardmarket</a>
          {isWL && <a className="market-link" href={ebayLink(card.name)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>↗ eBay sold</a>}
        </div>
      </div>
    </div>
  );
}
