function ViewShared() {
  const [input, setInput]     = useState('');
  const [result, setResult]   = useState(null);
  const [err, setErr]         = useState('');
  const [loading, setLoading] = useState(false);
  // live-share state
  const [liveCards, setLiveCards]   = useState([]);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveErr, setLiveErr]       = useState('');
  const [addOpen, setAddOpen]       = useState(false);
  const [addName, setAddName]       = useState('');
  const [addGame, setAddGame]       = useState('MTG');
  const [addSet, setAddSet]         = useState('');
  const [addSaving, setAddSaving]   = useState(false);

  async function load() {
    if (input.trim().length < 4) return;
    setLoading(true); setErr(''); setResult(null); setLiveCards([]); setAddOpen(false);
    try {
      const data = await API.getShare(input.trim());
      if (data.error) { setErr(data.error); }
      else {
        setResult(data);
        if (data.type === 'live') loadLiveCards(data.code);
      }
    } catch {
      setErr('Could not load. Check the code and try again.');
    }
    setLoading(false);
  }

  async function loadLiveCards(code) {
    setLiveLoading(true); setLiveErr('');
    try {
      const cards = await API.getLiveShareCards(code);
      setLiveCards(Array.isArray(cards) ? cards : []);
    } catch (e) {
      setLiveErr(e.message || 'Could not load live cards.');
    }
    setLiveLoading(false);
  }

  async function deleteCard(cardId) {
    if (!result) return;
    try {
      await API.deleteCardFromLiveShare(result.code, cardId);
      setLiveCards(prev => prev.filter(c => c._id !== cardId));
    } catch (e) {
      setLiveErr(e.message || 'Could not remove card.');
    }
  }

  async function addCard(e) {
    e.preventDefault();
    if (!addName.trim() || !result) return;
    setAddSaving(true); setLiveErr('');
    try {
      const saved = await API.addCardToLiveShare(result.code, { name: addName.trim(), game: addGame, set: addSet.trim() });
      setLiveCards(prev => [saved, ...prev]);
      setAddName(''); setAddSet(''); setAddOpen(false);
    } catch (e) {
      setLiveErr(e.message || 'Could not add card.');
    }
    setAddSaving(false);
  }

  if (result) {
    const isLive = result.type === 'live';
    const cards  = isLive ? liveCards : (result.cards || []);
    const date   = new Date(result.createdAt).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' });
    return (
      <div>
        <div className="shared-header">
          <div className="shared-avatar">♠</div>
          <div>
            <div style={{ fontWeight:600, fontSize:15 }}>{result.list ? `Shared ${result.list}` : 'Shared List'}</div>
            <div style={{ display:'flex', gap:8, marginTop:4, flexWrap:'wrap' }}>
              <span className="badge mono">{result.code}</span>
              {isLive
                ? <span className="badge" style={{ background:'var(--green)', color:'var(--bg)', fontWeight:700 }}>● Live</span>
                : <span className="badge">{date}</span>
              }
              <span className="badge">{cards.length} card{cards.length !== 1 ? 's' : ''}</span>
            </div>
          </div>
          <div style={{ marginLeft:'auto', display:'flex', gap:8, alignItems:'center' }}>
            {isLive && (
              <button className="add-btn" onClick={() => setAddOpen(o => !o)}>
                {addOpen ? '✕ Cancel' : '+ Add card'}
              </button>
            )}
            <button className="btn-cancel" onClick={() => { setResult(null); setLiveCards([]); setAddOpen(false); }}>✕ Close</button>
          </div>
        </div>

        {isLive && addOpen && (
          <form style={{ display:'flex', gap:8, flexWrap:'wrap', padding:'10px 0 14px', borderBottom:'1px solid var(--border)', marginBottom:14 }} onSubmit={addCard}>
            <input className="search-input" style={{ flex:'2 1 140px' }} value={addName} onChange={e => setAddName(e.target.value)} placeholder="Card name (required)" required />
            <select className="filter-select" value={addGame} onChange={e => setAddGame(e.target.value)}>
              {TCG_GAMES.map(g => <option key={g}>{g}</option>)}
            </select>
            <input className="search-input" style={{ flex:'1 1 110px' }} value={addSet} onChange={e => setAddSet(e.target.value)} placeholder="Set (optional)" />
            <button className="btn-save" type="submit" disabled={addSaving || !addName.trim()}>{addSaving ? 'Adding…' : 'Add'}</button>
          </form>
        )}

        {liveErr && <div className="error-msg" style={{ marginBottom:8 }}>{liveErr}</div>}
        {liveLoading && <div className="loading-ring" />}

        <div className="card-grid">
          {cards.map(card => (
            <div key={card._id || card.apiId} className="card-item" style={{ position:'relative' }}>
              {isLive && (
                <button onClick={() => deleteCard(card._id)} title="Remove from list"
                  style={{ position:'absolute', top:6, right:6, width:22, height:22, borderRadius:'50%', background:'var(--bg3)', border:'1px solid var(--border)', color:'var(--text2)', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:700, zIndex:1, lineHeight:1, padding:0 }}>✕</button>
              )}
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
        {isLive && cards.length === 0 && !liveLoading && (
          <div className="empty" style={{ marginTop:24 }}>
            <div className="empty-icon">♦</div>
            <h3>No cards yet</h3>
            <p style={{ marginTop:8 }}>Use "+ Add card" above to add cards to this list.</p>
          </div>
        )}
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
        {loading ? 'Loading…' : 'View list'}
      </button>
    </div>
  );
}
