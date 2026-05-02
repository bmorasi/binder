function CardSearchField({ game, onSelect, onQueryChange }) {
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
    return <div style={{fontSize:12,color:'var(--text3)',padding:'8px 0'}}>Manual entry only for {game} - no public API available yet.</div>;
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
            <option value="">All sets</option>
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
          onChange={e => { setQuery(e.target.value); setFocused(-1); if (typeof onQueryChange === 'function') onQueryChange(e.target.value); }}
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
