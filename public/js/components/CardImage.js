function CardImage({ card }) {
  const [err, setErr] = useState(false);
  if (!card.imageUrl || err) {
    return (
      <div className="card-img-placeholder">
        <div className="ph-icon">♠</div>
        <div className="ph-text">{card.game || 'TCG'}</div>
      </div>
    );
  }
  return <img src={card.imageUrl} alt={card.name} loading="lazy" onError={() => setErr(true)} />;
}
