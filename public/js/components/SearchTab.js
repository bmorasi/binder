function SearchTab({
  searchGame,
  setSearchGame,
  searchSetLanguage,
  setSearchSetLanguage,
  targetList,
  setTargetList,
  lists,
  setManualLists,
  searchSetFilter,
  setSearchSetFilter,
  searchSetsSort,
  setSearchSetsSort,
  searchSets,
  selectedSearchSet,
  setSelectedSearchSet,
  selectedSearchSetObj,
  searchSetQuery,
  setSearchSetQuery,
  cardsSort,
  setCardsSort,
  cardsSortDir,
  setCardsSortDir,
  searchSwitchingGame,
  searchLoadingSets,
  searchSetsAreCurrent,
  searchLoadingCards,
  filteredSearchSets,
  filteredSearchCards,
  searchSetsPage,
  totalSearchSetPages,
  setSearchSetsPage,
  onSearchSetsPageChange,
  validCardBinderUrls,
  getCardBinderUrl,
  searchCardsRequestRef,
  setSearchSetCards,
  setSearchLoadingCards,
  resetSearchViewForSourceChange,
  getOwnedCountForSet,
  isInList,
  getExistingCard,
  addCardToList,
  removeCardFromList,
  onBackToSets,
  onPreviewCard,
  onVariantsReady,
  onOpenCreateList,
  initialQuery,
  onInitialQueryConsumed,
}) {
  const TCG_PICKER_LOGOS = {
    MTG: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ad/Magic_the_Gathering_2017.svg/1920px-Magic_the_Gathering_2017.svg.png',
    'Pokémon': 'https://upload.wikimedia.org/wikipedia/commons/9/98/International_Pok%C3%A9mon_logo.svg',
    'Yu-Gi-Oh!': 'https://upload.wikimedia.org/wikipedia/en/0/0a/Yu-Gi-Oh%21_Trading_Card_Game_logo.png',
    Lorcana: 'https://upload.wikimedia.org/wikipedia/en/0/08/Disney_Lorcana_Logo.png',
    'One Piece': 'https://upload.wikimedia.org/wikipedia/en/c/c2/One_Piece_Card_Game_logo.webp',
    Riftbound: 'https://upload.wikimedia.org/wikipedia/en/2/2c/Riftbound_League_of_Legends_Trading_Card_Game_cover.png',
  };

  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [globalSearchGame, setGlobalSearchGame] = useState('All');
  const [globalSearchLoading, setGlobalSearchLoading] = useState(false);
  const [globalSearchError, setGlobalSearchError] = useState('');
  const [globalSearchResults, setGlobalSearchResults] = useState([]);
  const [globalSearchTotal, setGlobalSearchTotal] = useState(0);
  const [globalSearchHasMore, setGlobalSearchHasMore] = useState(false);
  const [globalSearchLoadingMore, setGlobalSearchLoadingMore] = useState(false);
  const [globalSearchViewOpen, setGlobalSearchViewOpen] = useState(false);
  const [selectedSearchGame, setSelectedSearchGame] = useState('');
  const [cardAutoCompleteQuery, setCardAutoCompleteQuery] = useState('');
  const [cardAutoCompleteOpen, setCardAutoCompleteOpen] = useState(false);
  const [cardSuggestions, setCardSuggestions] = useState([]);
  const [cardSuggestionsLoading, setCardSuggestionsLoading] = useState(false);
  const [setAutoCompleteOpen, setSetAutoCompleteOpen] = useState(false);
  const [setViewAutoCompleteOpen, setSetViewAutoCompleteOpen] = useState(false);
  const globalSearchInFlightRef = useRef(false);
  const globalSearchAbortRef = useRef(null);
  const globalSearchRequestIdRef = useRef(0);
  const cardSuggestAbortRef = useRef(null);
  const cardSuggestCacheRef = useRef(new Map());
  const cardSuggestPrefetchInFlightRef = useRef(new Set());
  const cardSuggestRequestIdRef = useRef(0);
  const lastCardSuggestRef = useRef({ q: '', results: [] });

  useEffect(() => {
    return () => {
      if (globalSearchAbortRef.current) {
        globalSearchAbortRef.current.abort();
      }
      if (cardSuggestAbortRef.current) {
        cardSuggestAbortRef.current.abort();
      }
      cardSuggestPrefetchInFlightRef.current.clear();
      setCardSuggestionsLoading(false);
      globalSearchInFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    const q = globalSearchQuery.trim();
    const id = setTimeout(() => setCardAutoCompleteQuery(q), 90);
    return () => clearTimeout(id);
  }, [globalSearchQuery]);

  useEffect(() => {
    if (!initialQuery) return;
    setGlobalSearchQuery(initialQuery);
    // Small delay so the query state has settled before triggering search
    const id = setTimeout(() => {
      if (typeof onInitialQueryConsumed === 'function') onInitialQueryConsumed();
      setGlobalSearchViewOpen(true);
      setGlobalSearchLoading(true);
      setGlobalSearchError('');
      setGlobalSearchResults([]);
      setGlobalSearchTotal(0);
      setGlobalSearchHasMore(false);
      const abortCtrl = new AbortController();
      globalSearchAbortRef.current = abortCtrl;
      const reqId = ++globalSearchRequestIdRef.current;
      globalSearchInFlightRef.current = true;
      API.searchCardsPaged(initialQuery.trim(), 'MTG', true, { signal: abortCtrl.signal }, 120, 0)
        .then(({ results, total, hasMore }) => {
          if (reqId !== globalSearchRequestIdRef.current) return;
          const next = Array.isArray(results) ? results : [];
          setGlobalSearchResults(next);
          setGlobalSearchTotal(Number(total) || next.length);
          setGlobalSearchHasMore(!!hasMore);
          if (!next.length) setGlobalSearchError('No matching cards found. Try card name, set name, or a combined query like "Pikachu Base Set".');
        })
        .catch(err => {
          if (err?.name === 'AbortError' || reqId !== globalSearchRequestIdRef.current) return;
          setGlobalSearchResults([]);
          setGlobalSearchError('Search failed. Please try again.');
        })
        .finally(() => {
          if (reqId === globalSearchRequestIdRef.current) {
            setGlobalSearchLoading(false);
            globalSearchInFlightRef.current = false;
          }
        });
    }, 60);
    return () => clearTimeout(id);
  }, [initialQuery]);

  function getCachedPrefixSuggestions(cache, gameKey, q, maxItems = 8) {
    const normalizedQ = String(q || '').toLowerCase();
    for (let i = normalizedQ.length - 1; i >= 2; i -= 1) {
      const prefixKey = `${gameKey}|${normalizedQ.slice(0, i)}`;
      const cached = cache.get(prefixKey);
      if (!Array.isArray(cached) || !cached.length) continue;
      return cached
        .filter((card) => String(card?.name || '').toLowerCase().includes(normalizedQ))
        .slice(0, maxItems);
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
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxItems)
      .map(([ch]) => `${q}${ch}`);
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
      } catch {
      } finally {
        cardSuggestPrefetchInFlightRef.current.delete(cacheKey);
      }
    }
  }

  useEffect(() => {
    const q = cardAutoCompleteQuery;
    const allGames = globalSearchGame === 'All';
    if (q.length < 2) {
      setCardSuggestions([]);
      setCardSuggestionsLoading(false);
      return;
    }

    const cacheKey = `${globalSearchGame}|${q.toLowerCase()}`;
    if (cardSuggestCacheRef.current.has(cacheKey)) {
      const cachedList = cardSuggestCacheRef.current.get(cacheKey) || [];
      setCardSuggestions(cachedList);
      lastCardSuggestRef.current = { q, results: cachedList };
      prefetchLikelyCardSuggestions(q, cachedList, globalSearchGame, allGames);
      setCardSuggestionsLoading(false);
      return;
    }

    const prev = lastCardSuggestRef.current;
    if (prev.q && q.toLowerCase().startsWith(prev.q.toLowerCase()) && Array.isArray(prev.results) && prev.results.length) {
      const instant = prev.results
        .filter((card) => String(card?.name || '').toLowerCase().includes(q.toLowerCase()))
        .slice(0, 8);
      if (instant.length) setCardSuggestions(instant);
    }

    const cachedPrefix = getCachedPrefixSuggestions(cardSuggestCacheRef.current, globalSearchGame, q, 8);
    if (cachedPrefix.length) setCardSuggestions(cachedPrefix);

    if (cardSuggestAbortRef.current) {
      cardSuggestAbortRef.current.abort();
    }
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
          prefetchLikelyCardSuggestions(q, finalList, globalSearchGame, allGames);
          return;
        }

        const results = await API.searchCards(q, globalSearchGame, false, { signal: controller.signal }, 12);
        if (controller.signal.aborted) return;
        const finalList = dedupeSuggestions(Array.isArray(results) ? results : []);
        cardSuggestCacheRef.current.set(cacheKey, finalList);
        lastCardSuggestRef.current = { q, results: finalList };
        setCardSuggestions(finalList);
        prefetchLikelyCardSuggestions(q, finalList, globalSearchGame, allGames);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setCardSuggestions([]);
      } finally {
        if (requestId === cardSuggestRequestIdRef.current) {
          setCardSuggestionsLoading(false);
        }
      }
    };
    run();

    return () => controller.abort();
  }, [cardAutoCompleteQuery, globalSearchGame]);

  const setSuggestions = (() => {
    const q = String(searchSetFilter || '').trim().toLowerCase();
    if (q.length < 1) return [];
    const source = Array.isArray(searchSets) ? searchSets : [];
    return source
      .filter((set) => String(set?.name || '').toLowerCase().includes(q) || String(set?.code || '').toLowerCase().includes(q))
      .slice(0, 8)
      .map((set) => ({
        label: [set?.name, set?.code].filter(Boolean).join(' • '),
        value: String(set?.name || ''),
        set,
      }));
  })();

  const setViewCardSuggestions = (() => {
    const q = String(searchSetQuery || '').trim().toLowerCase();
    if (q.length < 1) return [];
    const source = Array.isArray(filteredSearchCards) ? filteredSearchCards : [];
    const seen = new Set();
    const suggestions = [];
    for (const card of source) {
      const name = String(card?.name || '').trim();
      if (!name) continue;
      const key = `${name.toLowerCase()}|${String(card?.setCode || '')}|${String(card?.number || '')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push(card);
      if (suggestions.length >= 8) break;
    }
    return suggestions;
  })();

  function mergeUniqueCards(existing, incoming) {
    const map = new Map();
    for (const card of existing || []) {
      const key = card?.apiId || `${card?.name}-${card?.setCode}-${card?.game}`;
      if (key) map.set(String(key), card);
    }
    for (const card of incoming || []) {
      const key = card?.apiId || `${card?.name}-${card?.setCode}-${card?.game}`;
      if (key && !map.has(String(key))) map.set(String(key), card);
    }
    return Array.from(map.values());
  }

  async function runGlobalCardSearch() {
    if (globalSearchInFlightRef.current) return;

    const q = globalSearchQuery.trim();
    if (!q) {
      setGlobalSearchError('Enter a card name, set name, or both.');
      setGlobalSearchResults([]);
      return;
    }

    if (globalSearchAbortRef.current) {
      globalSearchAbortRef.current.abort();
    }
    const requestId = ++globalSearchRequestIdRef.current;
    const controller = new AbortController();
    globalSearchAbortRef.current = controller;
    globalSearchInFlightRef.current = true;

    setGlobalSearchLoading(true);
    setGlobalSearchError('');
    setGlobalSearchViewOpen(true);
    setGlobalSearchResults([]);
    setGlobalSearchTotal(0);
    setGlobalSearchHasMore(false);
    setCardAutoCompleteOpen(false);
    try {
      const allGames = globalSearchGame === 'All';
      if (allGames) {
        const { results: merged, total, hasMore } = await API.searchCardsPaged(q, 'MTG', true, { signal: controller.signal }, 120, 0);

        if (requestId !== globalSearchRequestIdRef.current || controller.signal.aborted) return;
        const nextResults = mergeUniqueCards([], Array.isArray(merged) ? merged : []);
        setGlobalSearchResults(nextResults);
        setGlobalSearchTotal(Number(total) || nextResults.length);
        setGlobalSearchHasMore(!!hasMore);

        if (!nextResults.length) {
          setGlobalSearchError('No matching cards found. Try card name, set name, or a combined query like "Pikachu Base Set".');
        }
      } else {
        const { results, total, hasMore } = await API.searchCardsPaged(q, globalSearchGame, false, { signal: controller.signal }, 120, 0);
        if (requestId !== globalSearchRequestIdRef.current) return;
        const nextResults = Array.isArray(results) ? results : [];
        setGlobalSearchResults(nextResults);
        setGlobalSearchTotal(Number(total) || nextResults.length);
        setGlobalSearchHasMore(!!hasMore);
        if (!nextResults.length) {
          setGlobalSearchError('No matching cards found. Try card name, set name, or a combined query like "Pikachu Base Set".');
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (requestId !== globalSearchRequestIdRef.current) return;
      setGlobalSearchResults([]);
      setGlobalSearchTotal(0);
      setGlobalSearchHasMore(false);
      setGlobalSearchError(err?.message || 'Card name search failed.');
    } finally {
      if (requestId === globalSearchRequestIdRef.current) {
        setGlobalSearchLoading(false);
        globalSearchInFlightRef.current = false;
      }
    }
  }

  function clearGlobalCardSearch() {
    if (globalSearchAbortRef.current) {
      globalSearchAbortRef.current.abort();
      globalSearchAbortRef.current = null;
    }
    globalSearchInFlightRef.current = false;
    setGlobalSearchQuery('');
    setGlobalSearchError('');
    setGlobalSearchResults([]);
    setGlobalSearchTotal(0);
    setGlobalSearchHasMore(false);
    setGlobalSearchLoadingMore(false);
    setGlobalSearchViewOpen(false);
    setGlobalSearchLoading(false);
  }

  // Infinite-scroll loader: fetches the next page of the current query and
  // appends to the result list. Guarded against concurrent invocations and
  // request-id races with fresh searches.
  async function loadMoreGlobalSearchResults() {
    if (globalSearchLoading || globalSearchLoadingMore || !globalSearchHasMore) return;
    const q = globalSearchQuery.trim();
    if (!q) return;
    const offset = globalSearchResults.length;
    const reqId = globalSearchRequestIdRef.current;
    setGlobalSearchLoadingMore(true);
    try {
      const allGames = globalSearchGame === 'All';
      const payload = await API.searchCardsPaged(q, allGames ? 'MTG' : globalSearchGame, allGames, {}, 120, offset);
      // Drop the result if the user started a new search in the meantime.
      if (reqId !== globalSearchRequestIdRef.current) return;
      const next = Array.isArray(payload?.results) ? payload.results : [];
      if (next.length) {
        setGlobalSearchResults((prev) => {
          const seen = new Set(prev.map((c) => c.apiId || `${c.name}-${c.setCode}-${c.game}`));
          const appended = prev.slice();
          for (const card of next) {
            const key = card.apiId || `${card.name}-${card.setCode}-${card.game}`;
            if (!seen.has(key)) {
              seen.add(key);
              appended.push(card);
            }
          }
          return appended;
        });
      }
      setGlobalSearchTotal(Number(payload?.total) || 0);
      setGlobalSearchHasMore(!!payload?.hasMore);
    } catch {
      // Silently stop paginating on error; user can retry by scrolling again.
    } finally {
      if (reqId === globalSearchRequestIdRef.current) setGlobalSearchLoadingMore(false);
    }
  }


  function changeSetsPage(nextPage) {
    if (typeof onSearchSetsPageChange === 'function') {
      onSearchSetsPageChange(nextPage);
      return;
    }
    setSearchSetsPage(Math.max(1, Number(nextPage) || 1));
  }

  function handleTargetListChange(value) {
    if (value === '__CREATE__') {
      if (typeof onOpenCreateList === 'function') {
        onOpenCreateList();
      }
      return;
    }
    setTargetList(value);
  }

  function handleSelectSearchGame(game) {
    const nextGame = String(game || '');
    if (!nextGame) return;
    setSelectedSearchGame(nextGame);
    setGlobalSearchGame(nextGame);
    if (nextGame !== searchGame) {
      resetSearchViewForSourceChange();
      setSearchGame(nextGame);
    }
    setSelectedSearchSet('');
    setSearchSetFilter('');
    setSearchSetQuery('');
  }

  function handleBackToTcgPicker() {
    setSelectedSearchSet('');
    setSelectedSearchGame('');
    setSearchSetFilter('');
    setSearchSetQuery('');
    setSetAutoCompleteOpen(false);
  }

  function handleSetSuggestionSelect(set) {
    if (!set) return;
    setSearchSetFilter(String(set?.name || ''));
    setSetAutoCompleteOpen(false);
    setSelectedSearchSet(set.id);
  }

  // When a card is clicked to preview, eagerly fetch any remaining search pages
  // so the variant list in the modal is complete even if the user hasn't scrolled.
  // Updates globalSearchResults in-place (keeps the scroll view in sync too) and
  // calls onVariantsReady with the final merged list once all pages are done.
  async function fetchRemainingAndUpdateVariants(startingResults) {
    if (!globalSearchHasMore || globalSearchLoading || !globalSearchQuery.trim()) return;
    const q = globalSearchQuery.trim();
    const allGames = globalSearchGame === 'All';
    const reqId = globalSearchRequestIdRef.current;
    let accumulated = startingResults.slice();
    let offset = accumulated.length;
    let hasMore = true;
    while (hasMore) {
      try {
        const payload = await API.searchCardsPaged(q, allGames ? 'MTG' : globalSearchGame, allGames, {}, 120, offset);
        if (reqId !== globalSearchRequestIdRef.current) return; // new search started
        const next = Array.isArray(payload?.results) ? payload.results : [];
        if (next.length) {
          const seen = new Set(accumulated.map(c => c.apiId || `${c.name}-${c.setCode}-${c.game}`));
          for (const card of next) {
            const key = card.apiId || `${card.name}-${card.setCode}-${card.game}`;
            if (!seen.has(key)) { seen.add(key); accumulated.push(card); }
          }
          setGlobalSearchResults(accumulated.slice());
          if (typeof onVariantsReady === 'function') onVariantsReady(accumulated.slice());
        }
        hasMore = !!payload?.hasMore;
        offset = accumulated.length;
      } catch {
        break;
      }
    }
  }

  function handleCardSuggestionSelect(card, querySetter, closeSetter) {
    if (!card) return;
    if (typeof querySetter === 'function') querySetter(String(card?.name || ''));
    if (typeof closeSetter === 'function') closeSetter(false);
    if (typeof onPreviewCard === 'function') onPreviewCard(card);
  }

  return (
    <>
      {!selectedSearchSet ? (
      <div className="folder-block autocomplete-panel" style={{ marginBottom: 12 }}>
        <div className="folder-content">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="search-wrap" style={{ minWidth: 220, flex: 1 }}>
              <input
                className="search-input"
                style={{ width: '100%' }}
                value={globalSearchQuery}
                onChange={e => setGlobalSearchQuery(e.target.value)}
                onFocus={() => setCardAutoCompleteOpen(true)}
                onBlur={() => setTimeout(() => setCardAutoCompleteOpen(false), 120)}
                placeholder="Search card name, set name, or both (e.g. Charizard Base Set)"
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setCardAutoCompleteOpen(false);
                    runGlobalCardSearch();
                  } else if (e.key === 'Escape') {
                    setCardAutoCompleteOpen(false);
                  }
                }}
              />
              {cardAutoCompleteOpen && (cardSuggestionsLoading || cardSuggestions.length || globalSearchQuery.trim()) ? (
                <div className="search-results">
                  {cardSuggestionsLoading ? (
                    <div className="search-loading-row">
                      <span className="search-loading-dot" />
                      <span>Loading suggestions…</span>
                    </div>
                  ) : null}
                  {cardSuggestions.map((card, idx) => (
                    <div
                      key={`card-suggest-${card.apiId || `${card.name}-${card.setCode}-${idx}`}`}
                      className="search-result-item"
                      onMouseDown={() => handleCardSuggestionSelect(card, setGlobalSearchQuery, setCardAutoCompleteOpen)}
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
                  {globalSearchQuery.trim() ? (
                    <div
                      className="search-result-item search-result-action"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setCardAutoCompleteOpen(false);
                        runGlobalCardSearch();
                      }}
                    >
                      <div className="sri-thumb-ph" aria-hidden="true">⌕</div>
                      <div className="sri-info">
                        <div className="sri-name">Find all matches for “{globalSearchQuery.trim()}”</div>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
            <select
              className="game-search-select"
              style={{ width: 'auto', minWidth: 140 }}
              value={globalSearchGame}
              onChange={e => setGlobalSearchGame(e.target.value)}
            >
              <option value="All">All games</option>
              {TCG_GAMES.map(g => <option key={`g-${g}`} value={g}>{g}</option>)}
            </select>
            <button className="btn-cancel" type="button" onClick={clearGlobalCardSearch} disabled={globalSearchLoading}>Clear</button>
          </div>

          {globalSearchError ? <div className="error-msg" style={{ marginTop: 8 }}>{globalSearchError}</div> : null}

          {globalSearchViewOpen ? (
            <div style={{ marginTop: 12 }}>
              <div className="toolbar" style={{ alignItems:'center', marginBottom: 10 }}>
                <button className="btn-cancel" type="button" onClick={() => setGlobalSearchViewOpen(false)}>
                  ← Back to card search
                </button>
                <div style={{ color: 'var(--text2)', fontSize: 12 }}>
                  Card search results ({globalSearchResults.length}{globalSearchTotal > globalSearchResults.length ? ` of ${globalSearchTotal}` : ''})
                </div>
              </div>
              {globalSearchLoading ? (
              <div className="loading-ring" />
              ) : globalSearchResults.length ? (
              <>
              <div className="card-grid">
                {globalSearchResults.map(card => (
                  <SearchResultCard
                    key={`global-${card.apiId || `${card.name}-${card.setCode}-${card.game}`}`}
                    card={card}
                    inList={isInList(card, targetList)}
                    existingCard={getExistingCard ? getExistingCard(card, targetList) : null}
                    listId={targetList}
                    listName={lists.find(l => l.id === targetList)?.name || ''}
                    onAdd={addCardToList}
                    onRemove={removeCardFromList}
                    onEdit={card => { onPreviewCard(card, globalSearchResults); fetchRemainingAndUpdateVariants(globalSearchResults); }}
                    onPreview={card => { onPreviewCard(card, globalSearchResults); fetchRemainingAndUpdateVariants(globalSearchResults); }}
                  />
                ))}
              </div>
              {globalSearchHasMore ? (
                <SearchLoadMoreSentinel onVisible={loadMoreGlobalSearchResults} loading={globalSearchLoadingMore} />
              ) : null}
              </>
              ) : <div className="empty"><div className="empty-icon">♣</div><h3>No cards found</h3><p>Try card name + set name for a tighter match.</p></div>}
            </div>
          ) : null}
        </div>
      </div>
      ) : null}

      {!globalSearchViewOpen && !selectedSearchSet ? (
        <>
          <div className="search-inline-filters">
            <label className="search-inline-filter">
              <span>Language</span>
              <select value={searchSetLanguage} onChange={e => {
                resetSearchViewForSourceChange();
                setSearchSetLanguage(e.target.value);
                if (selectedSearchGame) setSearchGame(selectedSearchGame);
              }}>
                {SET_LANGUAGES.map(lang => <option key={lang} value={lang}>{lang}</option>)}
              </select>
            </label>

            {selectedSearchGame ? (
              <>
                <label className="search-inline-filter">
                  <span>Set Order</span>
                  <select value={searchSetsSort} onChange={e => setSearchSetsSort(e.target.value)}>
                    <option value="newest">Newest to Oldest</option>
                    <option value="oldest">Oldest to Newest</option>
                  </select>
                </label>

                <label className="search-inline-filter search-inline-filter-wide">
                  <span>Set/Card Filter</span>
                  <div className="search-wrap">
                    <input
                      value={searchSetFilter}
                      onChange={e => setSearchSetFilter(e.target.value)}
                      onFocus={() => setSetAutoCompleteOpen(true)}
                      onBlur={() => setTimeout(() => setSetAutoCompleteOpen(false), 120)}
                      placeholder="Filter set names or card names..."
                    />
                    {setAutoCompleteOpen && setSuggestions.length ? (
                      <div className="search-results">
                        {setSuggestions.map((item, idx) => (
                          <div
                            key={`set-suggest-${idx}`}
                            className="search-result-item"
                            onMouseDown={() => handleSetSuggestionSelect(item.set)}
                          >
                            <div className="sri-info">
                              <div className="sri-name">{item.label}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </label>
              </>
            ) : null}
          </div>

          <div style={{ marginTop: 16 }}>
            {!selectedSearchGame ? (
              <div className="tcg-picker-grid">
                {TCG_GAMES.map(game => (
                  <button
                    key={`tcg-picker-${game}`}
                    type="button"
                    className={`tcg-picker-card${selectedSearchGame === game ? ' is-active' : ''}`}
                    onClick={() => handleSelectSearchGame(game)}
                  >
                    <div className="tcg-picker-thumb" aria-hidden="true">
                      {TCG_PICKER_LOGOS[game] ? (
                        <img
                          src={TCG_PICKER_LOGOS[game]}
                          alt=""
                          loading="lazy"
                          onError={(e) => {
                            const thumb = e.currentTarget.closest('.tcg-picker-thumb');
                            if (thumb) thumb.classList.add('is-broken');
                          }}
                        />
                      ) : null}
                      <div className="tcg-picker-fallback">{game}</div>
                    </div>
                    <div className="tcg-picker-name">{game}</div>
                  </button>
                ))}
              </div>
            ) : (
              <>
                <div className="toolbar" style={{ alignItems:'center', marginBottom: 10 }}>
                  <button className="btn-cancel" type="button" onClick={handleBackToTcgPicker}>← Back to TCGs</button>
                  <div className="search-view-title">{selectedSearchGame} sets</div>
                </div>

                {searchSwitchingGame || searchLoadingSets || !searchSetsAreCurrent ? <div className="loading-ring" /> : (
                  filteredSearchSets.length === 0 ? (
                    <div className="empty"><div className="empty-icon">♣</div><h3>No sets found</h3><p>Try changing language or your set/card filter.</p></div>
                  ) : (
                    <div className="set-picker-grid">
                      {filteredSearchSets.map(set => (
                        <button
                          key={set.id}
                          type="button"
                          className="set-picker-card"
                          onClick={() => setSelectedSearchSet(set.id)}
                        >
                          <div className="set-picker-thumb" aria-hidden="true">
                            {set.iconUrl ? (
                              <img
                                src={set.iconUrl}
                                alt=""
                                loading="lazy"
                                onError={(e) => {
                                  const thumb = e.currentTarget.closest('.set-picker-thumb');
                                  if (thumb) thumb.classList.add('is-broken');
                                }}
                              />
                            ) : null}
                            <div className="set-picker-fallback">{set.code || set.id || 'Set'}</div>
                          </div>
                          <div className="set-picker-body">
                            <div className="set-picker-title">{set.name || 'Unnamed set'}</div>
                            <div className="set-picker-meta">{set.code || set.id || 'No code'}</div>
                            <div className="set-picker-meta">{set.releaseDate || 'Release date unknown'}</div>
                            <div className="set-picker-count">Owned: {getOwnedCountForSet(set)}{set.totalCards ? ` / ${set.totalCards}` : ''}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )
                )}

                {!searchSwitchingGame && !searchLoadingSets && searchSetsAreCurrent && totalSearchSetPages > 1 ? (
                  <div className="pagination-row">
                    <button className="btn-cancel" onClick={() => changeSetsPage(searchSetsPage - 1)} disabled={searchSetsPage <= 1}>Prev</button>
                    <span className="pagination-label">Sets page {searchSetsPage} / {totalSearchSetPages}</span>
                    <button className="btn-cancel" onClick={() => changeSetsPage(Math.min(totalSearchSetPages, searchSetsPage + 1))} disabled={searchSetsPage >= totalSearchSetPages}>Next</button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </>
      ) : null}

      {!globalSearchViewOpen && selectedSearchSet ? (
        <>
          <div className="toolbar" style={{ alignItems:'center' }}>
            <button className="add-btn" type="button" onClick={onBackToSets}>← Back to sets</button>
            <button className="btn-cancel" type="button" onClick={handleBackToTcgPicker}>Back to TCGs</button>
            <div className="search-view-title">{selectedSearchSetObj?.name || 'Selected Set'} {selectedSearchSetObj?.code ? `(${selectedSearchSetObj.code})` : ''}</div>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {(() => {
                const buyUrl = selectedSearchSetObj ? getCardBinderUrl(searchGame, selectedSearchSetObj.code || selectedSearchSetObj.id, selectedSearchSetObj.name) : null;
                return buyUrl && validCardBinderUrls.has(buyUrl) ? (
                  <a className="add-btn" href={buyUrl} target="_blank" rel="noreferrer noopener">
                    Find this set on Card-Binder.com
                  </a>
                ) : null;
              })()}
            </div>
          </div>
          <div className="search-inline-filters" style={{ marginTop: 10 }}>
            <label className="search-inline-filter search-inline-filter-wide">
              <span>Card Filter</span>
              <div className="search-wrap">
                <input
                  value={searchSetQuery}
                  onChange={e => setSearchSetQuery(e.target.value)}
                  onFocus={() => setSetViewAutoCompleteOpen(true)}
                  onBlur={() => setTimeout(() => setSetViewAutoCompleteOpen(false), 120)}
                  placeholder="Filter cards in set…"
                />
                {setViewAutoCompleteOpen && setViewCardSuggestions.length ? (
                  <div className="search-results">
                    {setViewCardSuggestions.map((card, idx) => (
                      <div
                        key={`set-card-suggest-${card.apiId || `${card.name}-${card.setCode}-${idx}`}`}
                        className="search-result-item"
                        onMouseDown={() => handleCardSuggestionSelect(card, setSearchSetQuery, setSetViewAutoCompleteOpen)}
                      >
                        {card?.imageUrl ? (
                          <img className="sri-thumb" src={card.imageUrl} alt={card?.name || 'Card'} loading="lazy" />
                        ) : (
                          <div className="sri-thumb-ph">🃏</div>
                        )}
                        <div className="sri-info">
                          <div className="sri-name">{card?.name || 'Unknown card'}</div>
                          <div className="sri-sub">{[card?.number, card?.rarity].filter(Boolean).join(' • ')}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </label>

            <label className="search-inline-filter">
              <span>Sort</span>
              <select value={cardsSort} onChange={e => setCardsSort(e.target.value)}>
                <option value="number">Number</option>
                <option value="name">Name</option>
                <option value="rarity">Rarity</option>
              </select>
            </label>

            <label className="search-inline-filter">
              <span>Direction</span>
              <select value={cardsSortDir} onChange={e => setCardsSortDir(e.target.value)}>
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </select>
            </label>
          </div>
          <div style={{ marginTop: 16 }}>
            {searchSwitchingGame ? (
              <div className="loading-ring" />
            ) : searchLoadingCards ? <div className="loading-ring" /> : (
              filteredSearchCards.length === 0 ? (
                <div className="empty"><div className="empty-icon">♣</div><h3>No cards in this set</h3><p>Try a different filter or go back and select another set.</p></div>
              ) : (
                <div className="card-grid">
                  {filteredSearchCards.map(card => (
                    <SearchResultCard key={card.apiId || `${card.name}-${card.setCode}`}
                      card={card}
                      inList={isInList(card, targetList)}
                      existingCard={getExistingCard ? getExistingCard(card, targetList) : null}
                      listId={targetList}
                      listName={lists.find(l => l.id === targetList)?.name || ''}
                      onAdd={addCardToList}
                      onRemove={removeCardFromList}
                      onEdit={card => onPreviewCard(card, filteredSearchCards)}
                      onPreview={card => onPreviewCard(card, filteredSearchCards)}
                    />
                  ))}
                </div>
              )
            )}
          </div>
        </>
      ) : null}

    </>
  );
}

// Sentinel element that triggers `onVisible` when it intersects the viewport.
// Used for infinite-scroll pagination in the global card search view.
function SearchLoadMoreSentinel({ onVisible, loading }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return;
    const node = ref.current;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && typeof onVisible === 'function') onVisible();
      }
    }, { rootMargin: '400px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [onVisible]);
  return (
    <div ref={ref} style={{ padding: '16px 0', display: 'flex', justifyContent: 'center' }}>
      {loading ? <div className="loading-ring" /> : <span style={{ color: 'var(--text2)', fontSize: 12 }}>Scroll for more…</span>}
    </div>
  );
}
