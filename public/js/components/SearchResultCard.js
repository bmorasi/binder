function SearchResultCard({ card, inList, existingCard, listId, listName, onAdd, onRemove, onEdit, onPreview }) {
  return (
    <div className="card-item card-clickable" onClick={() => onPreview && onPreview(card)}>
      <div className="card-img-wrap">
        <CardImage card={card} />
      </div>
      <div className="card-body">
        <div className="card-name">{card.name}</div>
        <div className="card-set">{formatCardSet(card)}</div>
        <div className="card-tags">
          {typeof card.confidencePct === 'number' && <span className="tag tag-price">{card.confidencePct}%</span>}
          {card.language && card.language !== 'EN' && <span className="tag tag-lang">{card.language}</span>}
          {card.imageFallbackUsed && <span className="tag tag-img-fallback">Img {card.imageLanguage || 'EN'}</span>}
          {card.foil && <span className="tag tag-foil">✦ Foil</span>}
          {card.rarity && <span className={`tag ${rarityClass(card.rarity, card.game)}`} title={card.rarity}>{rarityAbbr(card.rarity)}</span>}
        </div>
      </div>
    </div>
  );
}
