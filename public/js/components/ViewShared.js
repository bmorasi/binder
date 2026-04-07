function ViewShared() {
  const [input, setInput]     = useState('');
  const [result, setResult]   = useState(null);
  const [err, setErr]         = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    if (input.trim().length < 4) return;
    setLoading(true); setErr(''); setResult(null);
    try {
      const data = await API.getShare(input.trim());
      if (data.error) setErr(data.error);
      else setResult(data);
    } catch {
      setErr('Could not load. Check the code and try again.');
    }
    setLoading(false);
  }

  if (result) {
    const date = new Date(result.createdAt).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' });
    return (
      <div>
        <div className="shared-header">
          <div className="shared-avatar">♠</div>
          <div>
            <div style={{ fontWeight:600, fontSize:15 }}>{result.list ? `Shared ${result.list}` : 'Shared Wishlist'}</div>
            <div style={{ display:'flex', gap:8, marginTop:4, flexWrap:'wrap' }}>
              <span className="badge mono">{result.code}</span>
              <span className="badge">{result.cards.length} cards</span>
              <span className="badge">{date}</span>
            </div>
          </div>
          <button className="btn-cancel" style={{ marginLeft:'auto' }} onClick={() => setResult(null)}>✕ Close</button>
        </div>
        <div className="card-grid">
          {result.cards.map(card => (
            <div key={card._id || card.apiId} className="card-item">
              <div className="card-img-wrap"><CardImage card={card} /></div>
              <div className="card-body">
                <div className="card-name">{card.name}</div>
                <div className="card-set">{formatCardSet(card)}</div>
                <div className="card-tags">
                  {card.language && card.language !== 'EN' && <span className="tag tag-lang">{card.language}</span>}
                  {card.foil && <span className="tag tag-foil">✦ Foil</span>}
                  {card.priority && <span className={`tag tag-priority-${card.priority==='high'?'high':card.priority==='medium'?'med':'low'}`}>
                    {card.priority==='high'?'● High':card.priority==='medium'?'◎ Med':'○ Low'}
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
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="enter-code-area">
      <div style={{ fontSize:36, marginBottom:12, opacity:.5 }}>♦</div>
      <h2>View a shared list</h2>
      <p style={{ fontSize:13, color:'var(--text3)', marginBottom:20, lineHeight:1.5 }}>
        Enter the 6-character code someone shared with you.
      </p>
      <input className="code-input" value={input} onChange={e => setInput(e.target.value.toUpperCase())}
        placeholder="ABC123" maxLength={8} onKeyDown={e => e.key === 'Enter' && load()} />
      {err && <div className="error-msg">{err}</div>}
      <button className="load-btn" onClick={load} disabled={loading || input.trim().length < 4}>
        {loading ? 'Loading…' : 'View wishlist'}
      </button>
    </div>
  );
}
