function CardImage({ card }) {
  const [err, setErr] = useState(false);
  const language = String(card?.language || 'EN').toLowerCase();
  const imageFromMap = card?.imageUrls && typeof card.imageUrls === 'object'
    ? (card.imageUrls[language] || card.imageUrls.en || card.imageUrls.EN || '')
    : '';
  const imageUrl = String(
    card?.imageUrl
      || card?.images?.normal
      || card?.images?.large
      || card?.images?.small
      || imageFromMap
      || ''
  ).trim();

  // If a previous card image failed, allow retry for the next card/image source.
  useEffect(() => {
    setErr(false);
  }, [imageUrl]);

  if (!imageUrl || err) {
    return (
      <div className="card-img-placeholder">
        <div className="ph-icon">♠</div>
        <div className="ph-text">{card.game || 'TCG'}</div>
        <div className="ph-no-image">No image available</div>
      </div>
    );
  }
  return <img src={imageUrl} alt={card.name} loading="lazy" onError={() => setErr(true)} />;
}
