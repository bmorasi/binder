function CardSearchField({ game, onSelect }) {
  const [query, setQuery]     = useState('');
  const [results, setResults] = useState([]);
  const [sets, setSets] = useState([]);
  const [selectedSet, setSelectedSet] = useState('');
  const [setCards, setSetCards] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingSet, setLoadingSet] = useState(false);
  const [open, setOpen]       = useState(false);
  const [focused, setFocused] = useState(-1);
  const debouncedQ = useDebounce(query, 300);
  const wrapRef = useRef();

  useEffect(() => {
    setSelectedSet('');
    setSetCards([]);
    setSets([]);
    if (!SEARCHABLE.has(game)) return;
    API.getSets(game)
      .then(r => setSets(Array.isArray(r) ? r : []))
      .catch(() => setSets([]));
  }, [game]);

  useEffect(() => {
    if (!selectedSet) return;
    setLoadingSet(true);
    setOpen(false);
    API.getSetCards(game, selectedSet)
      .then(r => { setSetCards(Array.isArray(r) ? r : []); setOpen(true); })
      .catch(() => { setSetCards([]); setOpen(true); })
      .finally(() => setLoadingSet(false));
  }, [selectedSet, game]);

  useEffect(() => {
    if (selectedSet) return;
    if (!debouncedQ.trim() || debouncedQ.length < 2) { setResults([]); setOpen(false); return; }
    setLoading(true);
    API.searchCards(debouncedQ, game)
      .then(r => { setResults(Array.isArray(r) ? r : []); setOpen(true); })
      .catch(() => setResults([]))
      .finally(() => setLoading(false));
  }, [debouncedQ, game, selectedSet]);

  const filteredSetCards = selectedSet
    ? setCards.filter(c => {
        const q = debouncedQ.toLowerCase();
        return !q || c.name.toLowerCase().includes(q) || (c.set || '').toLowerCase().includes(q);
      })
    : [];

  const displayResults = selectedSet ? filteredSetCards : results;

  useEffect(() => {
    if (focused >= displayResults.length) setFocused(-1);
  }, [displayResults.length]);

  useEffect(() => {
    function handler(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  function pick(card) {
    onSelect(card);
    setQuery('');
    setResults([]);
    setSelectedSet('');
    setSetCards([]);
    setOpen(false);
    setFocused(-1);
  }

  function handleKey(e) {
    if (!open || !displayResults.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setFocused(f => Math.min(f+1, displayResults.length-1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setFocused(f => Math.max(f-1, 0)); }
    else if (e.key === 'Enter' && focused >= 0) { e.preventDefault(); pick(displayResults[focused]); }
    else if (e.key === 'Escape') { setOpen(false); }
  }

  if (!SEARCHABLE.has(game)) {
    return <div style={{fontSize:12,color:'var(--text3)',padding:'8px 0'}}>Manual entry only for {game} — no public API available yet.</div>;
  }

  return (
    <div className="search-wrap" ref={wrapRef}>
      {sets.length > 0 && (
        <div style={{ display:'flex', gap:8, alignItems:'center', marginBottom:10 }}>
          <label style={{ color:'var(--text2)', fontSize:12, minWidth:40 }}>Set</label>
          <select
            value={selectedSet}
            onChange={e => { setSelectedSet(e.target.value); setQuery(''); setFocused(-1); }}
            style={{ flex:1, background:'var(--bg3)', border:'1px solid var(--border)', color:'var(--text)', borderRadius:'var(--rsm)', padding:'8px 10px', fontSize:13, fontFamily:'DM Sans' }}
          >
            <option value="">Choose a set…</option>
            {sets.map(set => (
              <option key={set.id} value={set.id}>{set.name}{set.code ? ` (${set.code})` : ''}</option>
            ))}
          </select>
          {selectedSet && <button type="button" className="icon-btn" style={{ width:28, height:28 }} onClick={() => setSelectedSet('')}>×</button>}
        </div>
      )}
      <div style={{position:'relative'}}>
        <input
          value={query}
          onChange={e => { setQuery(e.target.value); setFocused(-1); }}
          onKeyDown={handleKey}
          placeholder={selectedSet ? `Search ${game} cards in set…` : `Search ${game} cards…`}
          style={{width:'100%',background:'var(--bg3)',border:'1px solid var(--border)',color:'var(--text)',borderRadius:'var(--rsm)',padding:'9px 36px 9px 12px',fontSize:13,fontFamily:'DM Sans',outline:'none'}}
          onFocus={() => displayResults.length && setOpen(true)}
          autoComplete="off"
        />
        {(loading || loadingSet) && (
          <div style={{position:'absolute',right:10,top:'50%',transform:'translateY(-50%)',width:14,height:14,border:'2px solid var(--border2)',borderTopColor:'var(--gold)',borderRadius:'50%',animation:'spin .7s linear infinite'}}/>
        )}
      </div>
      {open && displayResults.length > 0 && (
        <div className="search-results">
          {displayResults.map((card, i) => (
            <div key={card.apiId || i} className={`search-result-item${focused===i?' focused':''}`}
              onMouseEnter={() => setFocused(i)} onMouseDown={() => pick(card)}>
              {card.imageUrl
                ? <img className="sri-thumb" src={card.imageUrl} alt="" loading="lazy" onError={e=>e.target.style.display='none'}/>
                : <div className="sri-thumb-ph">♠</div>
              }
              <div className="sri-info">
                <div className="sri-name">{card.name}</div>
                <div className="sri-sub">{[card.set, card.setCode].filter(Boolean).join(' · ')}</div>
              </div>
              {card.rarity && (
                <span className={`sri-rarity ${rarityClass(card.rarity)}`}>{card.rarity}</span>
              )}
            </div>
          ))}
        </div>
      )}
      {open && !loading && !loadingSet && displayResults.length === 0 && (
        <div className="search-results">
          <div className="search-hint">No cards found. You can still add it manually below.</div>
        </div>
      )}
    </div>
  );
}

function CardModal({ mode, initial, onSave, onClose, saving }) {
  const blank = { name:'', set:'', setCode:'', game:'MTG', quantity:1, condition:'NM', language:'EN', foil:false, notes:'', priority:'medium', maxPrice:'', imageUrl:'', apiId:'', typeLine:'', rarity:'' };
  const [form, setForm]           = useState(initial ? { ...blank, ...initial } : blank);
  const [manualMode, setManualMode] = useState(!!initial);
  const [selectedCard, setSelectedCard] = useState(
    initial?.imageUrl ? { name:initial.name, set:initial.set, imageUrl:initial.imageUrl, rarity:initial.rarity, typeLine:initial.typeLine } : null
  );
  const f = (k, v) => setForm(p => ({ ...p, [k]: v }));
  const isWL = mode?.toLowerCase() === 'wishlist';

  function pickCard(card) {
    setSelectedCard(card);
    setForm(p => ({
      ...p,
      name:     card.name,
      set:      card.set     || p.set,
      setCode:  card.setCode || p.setCode,
      game:     card.game    || p.game,
      language: card.language || p.language,
      imageUrl: card.imageUrl || '',
      apiId:    card.apiId   || '',
      typeLine: card.typeLine || '',
      rarity:   card.rarity  || '',
      list:     mode || p.list,
    }));
    setManualMode(true);
  }

  function clearCard() {
    setSelectedCard(null);
    setManualMode(false);
    setForm(p => ({ ...p, name:'', set:'', imageUrl:'', apiId:'', typeLine:'', rarity:'' }));
  }

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h2>{initial ? 'Edit card' : 'Add card'}</h2>
        {!initial && (
          <div className="field" style={{marginBottom:14}}>
            <label>Game</label>
            <select value={form.game} onChange={e => { f('game', e.target.value); setManualMode(false); setSelectedCard(null); }}>
              {TCG_GAMES.map(g => <option key={g}>{g}</option>)}
            </select>
          </div>
        )}
        {!manualMode && !initial && (
          <>
            <div className="field">
              <label>Search card</label>
              <CardSearchField game={form.game} onSelect={pickCard} />
            </div>
            <div className="manual-link" onClick={() => setManualMode(true)}>
              Enter manually instead
            </div>
          </>
        )}
        {selectedCard && (
          <div className="selected-card-preview" style={{marginBottom:14}}>
            {selectedCard.imageUrl
              ? <img className="scp-img" src={selectedCard.imageUrl} alt={selectedCard.name} />
              : <div className="scp-img-ph">♠</div>}
            <div className="scp-info">
              <div className="scp-name">{selectedCard.name}</div>
              <div className="scp-sub">{[selectedCard.set, selectedCard.rarity].filter(Boolean).join(' · ')}</div>
              {selectedCard.typeLine && <div className="scp-sub" style={{marginTop:2}}>{selectedCard.typeLine}</div>}
            </div>
            {!initial && <button className="scp-clear" onClick={clearCard} title="Change card">✕</button>}
          </div>
        )}
        {(manualMode || initial) && (<>
          <div className="field">
            <label>Card name *</label>
            <input value={form.name} onChange={e => f('name', e.target.value)} placeholder="e.g. Black Lotus" autoFocus={!selectedCard} />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Set / Edition</label>
              <input value={form.set} onChange={e => f('set', e.target.value)} placeholder="e.g. Alpha" />
            </div>
            {initial && (
              <div className="field">
                <label>Game</label>
                <select value={form.game} onChange={e => f('game', e.target.value)}>
                  {TCG_GAMES.map(g => <option key={g}>{g}</option>)}
                </select>
              </div>
            )}
          </div>
          <div className="field-row">
            {!isWL && <>
              <div className="field">
                <label>Condition</label>
                <select value={form.condition} onChange={e => f('condition', e.target.value)}>
                  {CONDITIONS.map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Quantity</label>
                <input type="number" min="1" value={form.quantity} onChange={e => f('quantity', +e.target.value || 1)} />
              </div>
            </>}
            <div className="field">
              <label>Language</label>
              <select value={form.language} onChange={e => f('language', e.target.value)}>
                {LANGUAGES.map(l => <option key={l}>{l}</option>)}
              </select>
            </div>
            {isWL && <div className="field">
              <label>Priority</label>
              <select value={form.priority} onChange={e => f('priority', e.target.value)}>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>}
          </div>
          {isWL && <div className="field">
            <label>Max price (€/$)</label>
            <input type="number" step="0.01" value={form.maxPrice} onChange={e => f('maxPrice', e.target.value)} placeholder="e.g. 12.50" />
          </div>}
          <div className="toggle-row">
            <span style={{ fontSize:13, color:'var(--text2)' }}>Foil</span>
            <label className="toggle">
              <input type="checkbox" checked={form.foil} onChange={e => f('foil', e.target.checked)} />
              <div className="toggle-track"><div className="toggle-thumb" /></div>
            </label>
          </div>
          <div className="field" style={{marginTop:6}}>
            <label>Notes</label>
            <textarea value={form.notes} onChange={e => f('notes', e.target.value)} placeholder="Any extra info…" />
          </div>
        </>)}
        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose}>Cancel</button>
          <button className="btn-save" disabled={!form.name.trim() || saving || (!manualMode && !initial && SEARCHABLE.has(form.game))}
            onClick={() => onSave({ ...form, list: mode })}>
            {saving ? 'Saving…' : 'Save card'}
          </button>
        </div>
      </div>
    </div>
  );
}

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

function CardItem({ card, onEdit, onDelete, isNew }) {
  const isWL = card.list?.toLowerCase() === 'wishlist';
  return (
    <div className={`card-item${isNew ? ' new-flash' : ''}`}>
      <div className="card-actions">
        <button className="icon-btn" onClick={() => onEdit(card)} title="Edit">✎</button>
        <button className="icon-btn del" onClick={() => onDelete(card)} title="Remove">✕</button>
      </div>
      <div className="card-img-wrap">
        <CardImage card={card} />
      </div>
      <div className="card-body">
        <div className="card-name">{card.name}</div>
        <div className="card-set">{[card.game, card.set].filter(Boolean).join(' · ')}</div>
        <div className="card-tags">
          {!isWL && <span className="tag tag-cond">{card.condition}</span>}
          {!isWL && card.quantity > 1 && <span className="tag tag-qty">×{card.quantity}</span>}
          {card.language && card.language !== 'EN' && <span className="tag tag-lang">{card.language}</span>}
          {card.foil && <span className="tag tag-foil">✦ Foil</span>}
          {isWL && <span className={`tag tag-priority-${card.priority==='high'?'high':card.priority==='medium'?'med':'low'}`}>
            {card.priority==='high'?'● High':card.priority==='medium'?'◎ Med':'○ Low'}
          </span>}
          {isWL && card.maxPrice && <span className="tag tag-price">≤ {parseFloat(card.maxPrice).toFixed(2)}</span>}
        </div>
        {card.notes && <div className="card-notes">"{card.notes}"</div>}
        <div className="market-row">
          <a className="market-link" href={cmLink(card.name, card.game, card.setCode)} target="_blank" rel="noopener noreferrer">↗ Cardmarket</a>
          {isWL && <a className="market-link" href={ebayLink(card.name)} target="_blank" rel="noopener noreferrer">↗ eBay sold</a>}
        </div>
      </div>
    </div>
  );
}

function SearchResultCard({ card, inList, listName, onAdd, onRemove }) {
  return (
    <div className="card-item">
      <div className="card-img-wrap">
        <CardImage card={card} />
      </div>
      <div className="card-body">
        <div className="card-name">{card.name}</div>
        <div className="card-set">{[card.game, card.set].filter(Boolean).join(' · ')}</div>
        <div className="card-tags">
          {card.language && card.language !== 'EN' && <span className="tag tag-lang">{card.language}</span>}
          {card.foil && <span className="tag tag-foil">✦ Foil</span>}
          {card.rarity && <span className={`tag ${rarityClass(card.rarity)}`}>{card.rarity}</span>}
        </div>
        <div className="search-action-row">
          {inList ? (
            <button className="action-btn remove" onClick={() => onRemove(card, listName)}>Remove from {listName || 'list'}</button>
          ) : (
            <button className="action-btn add" onClick={() => onAdd(card, listName)} disabled={!listName}>Add to {listName || 'list'}</button>
          )}
        </div>
      </div>
    </div>
  );
}

function ShareModal({ wishlistCount, onClose }) {
  const [code, setCode]     = useState(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr]       = useState('');

  async function generate() {
    setLoading(true); setErr('');
    try {
      const data = await API.createShare();
      if (data.error) { setErr(data.error); }
      else setCode(data.code);
    } catch {
      setErr('Could not generate share code.');
    }
    setLoading(false);
  }

  function copy() {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h2>Share your wishlist</h2>
        <p style={{ fontSize:13, color:'var(--text2)', lineHeight:1.5, marginBottom:16 }}>
          Creates a read-only snapshot of your current wishlist. Anyone with the code can view it under "View shared". Codes expire after 30 days.
        </p>
        {!code ? (<>
          <div style={{ background:'var(--bg3)', border:'1px solid var(--border)', borderRadius:'var(--r)', padding:14, marginBottom:16 }}>
            <div style={{ fontSize:12, color:'var(--text3)', marginBottom:4 }}>Wishlist snapshot</div>
            <div style={{ fontSize:15, color:'var(--gold2)', fontWeight:600 }}>{wishlistCount} card{wishlistCount !== 1 ? 's' : ''}</div>
          </div>
          {err && <div className="error-msg" style={{ marginBottom:10 }}>{err}</div>}
          <button className="btn-save" style={{ width:'100%' }} onClick={generate} disabled={loading || !wishlistCount}>
            {loading ? 'Generating…' : 'Generate share code'}
          </button>
          {!wishlistCount && <div className="error-msg" style={{ textAlign:'center', marginTop:8 }}>Add cards to your wishlist first</div>}
        </>) : (
          <div className="share-code-box">
            <div style={{ fontSize:11, color:'var(--text3)', marginBottom:8 }}>Your share code</div>
            <div className="share-code">{code}</div>
            <div className="share-hint">Valid for 30 days · read-only snapshot</div>
            <button className={`copy-btn${copied?' copied':''}`} onClick={copy}>{copied ? '✓ Copied!' : 'Copy code'}</button>
          </div>
        )}
        <div className="modal-actions" style={{ marginTop:16 }}>
          <button className="btn-cancel" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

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
            <div style={{ fontWeight:600, fontSize:15 }}>Shared Wishlist</div>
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
                <div className="card-set">{[card.game, card.set].filter(Boolean).join(' · ')}</div>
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
      <h2>View a shared wishlist</h2>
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
