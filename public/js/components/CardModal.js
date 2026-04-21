function CardModal({ mode, lists = [], initial, onSave, onClose, saving, onOpenSearch, onPreviewCard }) {
  const defaultListId = initial?.listId || mode || lists[0]?.id || '';
  const defaultListName = initial?.list || lists.find(l => l.id === defaultListId)?.name || '';
  const blank = { name:'', set:'', setCode:'', game:'MTG', quantity:1, condition:'NM', language:'EN', foil:false, notes:'', priority:'medium', maxPrice:'', imageUrl:'', apiId:'', typeLine:'', rarity:'', description:'', list: defaultListName, listId: defaultListId, graded:false, grade:'', gradingCompany:'' };
  const [form, setForm]           = useState(initial ? { ...blank, ...initial } : blank);
  const [selectedList, setSelectedList] = useState(defaultListId);
  const [selectedCard, setSelectedCard] = useState(
    initial?.imageUrl ? { name:initial.name, set:initial.set, imageUrl:initial.imageUrl, rarity:initial.rarity, typeLine:initial.typeLine } : null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searchGame, setSearchGame] = useState('All');
  const [cardAutoCompleteOpen, setCardAutoCompleteOpen] = useState(false);
  const [cardSuggestions, setCardSuggestions] = useState([]);
  const [cardSuggestionsLoading, setCardSuggestionsLoading] = useState(false);
  const [cardAutoCompleteQuery, setCardAutoCompleteQuery] = useState('');
  const cardSuggestAbortRef = useRef(null);
  const cardSuggestCacheRef = useRef(new Map());
  const cardSuggestPrefetchInFlightRef = useRef(new Set());
  const cardSuggestRequestIdRef = useRef(0);
  const lastCardSuggestRef = useRef({ q: '', results: [] });
  const [marketPriceLoading, setMarketPriceLoading] = useState(false);
  const [marketPriceError, setMarketPriceError] = useState('');
  const [marketPriceHint, setMarketPriceHint] = useState('');
  const f = (k, v) => setForm(p => ({ ...p, [k]: v }));
  const activeList = lists.find(l => l.id === selectedList);
  const isWL = !!activeList?.isWishlist || activeList?.name?.toLowerCase() === 'wishlist';

  useEffect(() => {
    setMarketPriceError('');
    setMarketPriceHint('');
  }, [form.name, form.game, form.setCode, form.number]);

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
      description: card.description || '',
      list:     activeList?.name || p.list,
      listId:   selectedList,
    }));
  }

  function clearCard() {
    setSelectedCard(null);
    setForm(p => ({ ...p, name:'', set:'', imageUrl:'', apiId:'', typeLine:'', rarity:'', description:'' }));
  }

  async function fetchMarketPrice() {
    const queryName = String(form.name || '').trim();
    if (!queryName) {
      setMarketPriceError('Enter or select a card first.');
      return;
    }

    setMarketPriceLoading(true);
    setMarketPriceError('');
    setMarketPriceHint('');
    try {
      const data = await API.getTcgplayerMarketPrice(queryName, form.game || 'MTG', form.setCode || '', form.number || '');
      const marketPrice = Number(data?.marketPrice || 0);
      if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
        throw new Error('No market price available for this card.');
      }
      f('maxPrice', marketPrice.toFixed(2));
      setMarketPriceHint(`Market Price: $${marketPrice.toFixed(2)} (${data?.productName || 'TCGplayer'})`);
    } catch (err) {
      setMarketPriceError(err?.message || 'Could not fetch market price.');
    } finally {
      setMarketPriceLoading(false);
    }
  }

  function getCachedPrefixSuggestions(cache, gameKey, q, maxItems = 8) {
    const normalizedQ = String(q || '').toLowerCase();
    for (let i = normalizedQ.length - 1; i >= 2; i -= 1) {
      const prefixKey = `${gameKey}|${normalizedQ.slice(0, i)}`;
      const cached = cache.get(prefixKey);
      if (!Array.isArray(cached) || !cached.length) continue;
      return cached.filter((card) => String(card?.name || '').toLowerCase().includes(normalizedQ)).slice(0, maxItems);
    }
    return [];
  }

  function dedupeSuggestions(list = [], maxItems = 8) {
    const deduped = [];
    const seen = new Set();
    for (const card of list) {
      const key = `${card?.name || ''}|${card?.set || ''}|${card?.game || ''}`;
      if (!card?.name || seen.has(key)) continue;
      seen.add(key);
      deduped.push(card);
      if (deduped.length >= maxItems) break;
    }
    return deduped;
  }

  function balanceSuggestionsByGame(list = [], maxItems = 8) {
    const grouped = new Map();
    for (const card of dedupeSuggestions(list, 120)) {
      const game = String(card?.game || 'Unknown');
      if (!grouped.has(game)) grouped.set(game, []);
      grouped.get(game).push(card);
    }
    const games = Array.from(grouped.keys());
    const balanced = [];
    while (balanced.length < maxItems && games.length) {
      let progressed = false;
      for (const game of games) {
        const queue = grouped.get(game) || [];
        if (!queue.length) continue;
        balanced.push(queue.shift());
        progressed = true;
        if (balanced.length >= maxItems) break;
      }
      if (!progressed) break;
    }
    return dedupeSuggestions(balanced, maxItems);
  }

  function getLikelyNextQueries(q, results = [], maxItems = 2) {
    const normalizedQ = String(q || '').toLowerCase();
    if (normalizedQ.length < 2) return [];
    const counts = new Map();
    for (const card of results || []) {
      const name = String(card?.name || '').toLowerCase();
      if (!name.startsWith(normalizedQ)) continue;
      const nextChar = name.charAt(normalizedQ.length);
      if (!nextChar || !/[a-z0-9]/.test(nextChar)) continue;
      counts.set(nextChar, (counts.get(nextChar) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, maxItems).map(([ch]) => `${q}${ch}`);
  }

  async function prefetchLikelyCardSuggestions(q, seedResults, gameKey, allGames) {
    const nextQueries = getLikelyNextQueries(q, seedResults, 2);
    if (!nextQueries.length) return;
    for (const nextQ of nextQueries) {
      const cacheKey = `${gameKey}|${String(nextQ).toLowerCase()}`;
      if (cardSuggestCacheRef.current.has(cacheKey)) continue;
      if (cardSuggestPrefetchInFlightRef.current.has(cacheKey)) continue;
      cardSuggestPrefetchInFlightRef.current.add(cacheKey);
      try {
        const raw = allGames
          ? await API.searchCards(nextQ, 'MTG', true, {}, 24)
          : await API.searchCards(nextQ, gameKey, false, {}, 12);
        const nextList = allGames
          ? balanceSuggestionsByGame(Array.isArray(raw) ? raw : [], 8)
          : dedupeSuggestions(Array.isArray(raw) ? raw : [], 8);
        cardSuggestCacheRef.current.set(cacheKey, nextList);
      } catch { } finally {
        cardSuggestPrefetchInFlightRef.current.delete(cacheKey);
      }
    }
  }

  useEffect(() => {
    return () => {
      if (cardSuggestAbortRef.current) cardSuggestAbortRef.current.abort();
      cardSuggestPrefetchInFlightRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const q = searchQuery.trim();
    const id = setTimeout(() => setCardAutoCompleteQuery(q), 90);
    return () => clearTimeout(id);
  }, [searchQuery]);

  useEffect(() => {
    const q = cardAutoCompleteQuery;
    const allGames = searchGame === 'All';
    if (q.length < 2) {
      setCardSuggestions([]);
      setCardSuggestionsLoading(false);
      return;
    }
    const cacheKey = `${searchGame}|${q.toLowerCase()}`;
    if (cardSuggestCacheRef.current.has(cacheKey)) {
      const cachedList = cardSuggestCacheRef.current.get(cacheKey) || [];
      setCardSuggestions(cachedList);
      lastCardSuggestRef.current = { q, results: cachedList };
      prefetchLikelyCardSuggestions(q, cachedList, searchGame, allGames);
      setCardSuggestionsLoading(false);
      return;
    }
    const prev = lastCardSuggestRef.current;
    if (prev.q && q.toLowerCase().startsWith(prev.q.toLowerCase()) && Array.isArray(prev.results) && prev.results.length) {
      const instant = prev.results.filter((card) => String(card?.name || '').toLowerCase().includes(q.toLowerCase())).slice(0, 8);
      if (instant.length) setCardSuggestions(instant);
    }
    const cachedPrefix = getCachedPrefixSuggestions(cardSuggestCacheRef.current, searchGame, q, 8);
    if (cachedPrefix.length) setCardSuggestions(cachedPrefix);
    if (cardSuggestAbortRef.current) cardSuggestAbortRef.current.abort();
    const requestId = ++cardSuggestRequestIdRef.current;
    const controller = new AbortController();
    cardSuggestAbortRef.current = controller;
    setCardSuggestionsLoading(true);
    const run = async () => {
      try {
        if (allGames) {
          const merged = await API.searchCards(q, 'MTG', true, { signal: controller.signal }, 24);
          if (controller.signal.aborted) return;
          const finalList = balanceSuggestionsByGame(Array.isArray(merged) ? merged : [], 8);
          cardSuggestCacheRef.current.set(cacheKey, finalList);
          lastCardSuggestRef.current = { q, results: finalList };
          setCardSuggestions(finalList);
          prefetchLikelyCardSuggestions(q, finalList, searchGame, allGames);
          return;
        }
        const results = await API.searchCards(q, searchGame, false, { signal: controller.signal }, 12);
        if (controller.signal.aborted) return;
        const finalList = dedupeSuggestions(Array.isArray(results) ? results : []);
        cardSuggestCacheRef.current.set(cacheKey, finalList);
        lastCardSuggestRef.current = { q, results: finalList };
        setCardSuggestions(finalList);
        prefetchLikelyCardSuggestions(q, finalList, searchGame, allGames);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setCardSuggestions([]);
      } finally {
        if (requestId === cardSuggestRequestIdRef.current) setCardSuggestionsLoading(false);
      }
    };
    run();
    return () => controller.abort();
  }, [cardAutoCompleteQuery, searchGame]);

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h2>{initial ? 'Edit card' : 'Add card'}</h2>

        {!initial && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 14 }}>
            <div className="search-wrap" style={{ flex: 1, position: 'relative' }}>
              <input
                className="search-input"
                style={{ width: '100%' }}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onFocus={() => setCardAutoCompleteOpen(true)}
                onBlur={() => setTimeout(() => setCardAutoCompleteOpen(false), 120)}
                placeholder="Search card name, set name, or both…"
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setCardAutoCompleteOpen(false);
                    if (onOpenSearch && searchQuery.trim()) { onOpenSearch(searchQuery.trim()); onClose(); }
                  } else if (e.key === 'Escape') {
                    setCardAutoCompleteOpen(false);
                  }
                }}
                autoComplete="off"
              />
              {cardSuggestionsLoading && (
                <div style={{position:'absolute',right:10,top:'50%',transform:'translateY(-50%)',width:14,height:14,border:'2px solid var(--border2)',borderTopColor:'var(--gold)',borderRadius:'50%',animation:'spin .7s linear infinite'}}/>
              )}
              {cardAutoCompleteOpen && (cardSuggestionsLoading || cardSuggestions.length > 0 || searchQuery.trim()) ? (
                <div className="search-results">
                  {cardSuggestionsLoading ? (
                    <div className="search-loading-row">
                      <span className="search-loading-dot" />
                      <span>Loading suggestions…</span>
                    </div>
                  ) : null}
                  {cardSuggestions.map((card, idx) => (
                    <div
                      key={`cs-${card.apiId || `${card.name}-${card.setCode}-${idx}`}`}
                      className="search-result-item"
                      onMouseDown={() => { setCardAutoCompleteOpen(false); if (onPreviewCard) { onPreviewCard(card); } else { pickCard(card); setSearchQuery(''); } }}
                    >
                      {card?.imageUrl ? (
                        <img className="sri-thumb" src={card.imageUrl} alt={card?.name || 'Card'} loading="lazy" />
                      ) : (
                        <div className="sri-thumb-ph">🃏</div>
                      )}
                      <div className="sri-info">
                        <div className="sri-name">{card?.name || 'Unknown card'}</div>
                        <div className="sri-sub">{[card?.game, card?.set, card?.setCode].filter(Boolean).join(' • ')}</div>
                      </div>
                    </div>
                  ))}
                  {searchQuery.trim() ? (
                    <div
                      className="search-result-item search-result-action"
                      onMouseDown={e => {
                        e.preventDefault();
                        setCardAutoCompleteOpen(false);
                        if (onOpenSearch) { onOpenSearch(searchQuery.trim()); onClose(); }
                      }}
                    >
                      <div className="sri-thumb-ph" aria-hidden="true">⌕</div>
                      <div className="sri-info">
                        <div className="sri-name">Find all matches for "{searchQuery.trim()}"</div>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
            <select
              style={{ background:'var(--bg3)', border:'1px solid var(--border)', color:'var(--text)', borderRadius:'var(--rsm)', padding:'9px 10px', fontSize:13, fontFamily:'DM Sans', minWidth: 120 }}
              value={searchGame}
              onChange={e => { setSearchGame(e.target.value); setSelectedCard(null); setCardSuggestions([]); setSearchQuery(''); }}
            >
              <option value="All">All games</option>
              {TCG_GAMES.map(g => <option key={g}>{g}</option>)}
            </select>
          </div>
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

        {!initial && (
          <div className="field">
            <label>List</label>
            <select value={selectedList} onChange={e => setSelectedList(e.target.value)}>
              {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
            </select>
          </div>
        )}

        {(selectedCard || initial) && (<>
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
                <div className="qty-stepper">
                  <button
                    type="button"
                    className="qty-btn"
                    aria-label="Decrease quantity"
                    onClick={() => f('quantity', Math.max(1, (parseInt(form.quantity, 10) || 1) - 1))}
                  >−</button>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    className="qty-input"
                    value={form.quantity === '' ? '' : String(form.quantity)}
                    onChange={e => {
                      const v = e.target.value.replace(/[^0-9]/g, '');
                      f('quantity', v === '' ? '' : parseInt(v, 10));
                    }}
                    onBlur={() => {
                      const n = parseInt(form.quantity, 10);
                      if (!n || n < 1) f('quantity', 1);
                    }}
                  />
                  <button
                    type="button"
                    className="qty-btn"
                    aria-label="Increase quantity"
                    onClick={() => f('quantity', (parseInt(form.quantity, 10) || 0) + 1)}
                  >+</button>
                </div>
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
            <div style={{ display:'flex', alignItems:'center', gap:8, marginTop:8, flexWrap:'wrap' }}>
              <button className="btn-cancel" type="button" onClick={fetchMarketPrice} disabled={marketPriceLoading}>
                {marketPriceLoading ? 'Fetching…' : 'Get Market Price'}
              </button>
              {marketPriceHint ? <span style={{ fontSize:11, color:'var(--green)' }}>{marketPriceHint}</span> : null}
            </div>
            {marketPriceError ? <div className="error-msg" style={{ marginTop:6 }}>{marketPriceError}</div> : null}
          </div>}
          <div className="toggle-row">
            <span style={{ fontSize:13, color:'var(--text2)' }}>Foil</span>
            <label className="toggle">
              <input type="checkbox" checked={form.foil} onChange={e => f('foil', e.target.checked)} />
              <div className="toggle-track"><div className="toggle-thumb" /></div>
            </label>
          </div>
          {!isWL && <div className="toggle-row">
            <span style={{ fontSize:13, color:'var(--text2)' }}>Graded</span>
            <label className="toggle">
              <input type="checkbox" checked={!!form.graded} onChange={e => f('graded', e.target.checked)} />
              <div className="toggle-track"><div className="toggle-thumb" /></div>
            </label>
          </div>}
          {!isWL && form.graded && (
            <div className="field-row">
              <div className="field">
                <label>Grading company</label>
                <select value={form.gradingCompany || ''} onChange={e => f('gradingCompany', e.target.value)}>
                  <option value="">— Select —</option>
                  {GRADING_COMPANIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Grade</label>
                <input value={form.grade || ''} onChange={e => f('grade', e.target.value)} placeholder="e.g. 10, 9.5, Pristine" />
              </div>
            </div>
          )}
          <div className="field" style={{marginTop:6}}>
            <label>Notes</label>
            <textarea value={form.notes} onChange={e => f('notes', e.target.value)} placeholder="Any extra info…" />
          </div>
        </>)}

        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
