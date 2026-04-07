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
  addCardToList,
  removeCardFromList,
  onBackToSets,
  onPreviewCard,
}) {
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [globalSearchGame, setGlobalSearchGame] = useState('All');
  const [globalSearchLoading, setGlobalSearchLoading] = useState(false);
  const [globalSearchError, setGlobalSearchError] = useState('');
  const [globalSearchResults, setGlobalSearchResults] = useState([]);
  const [globalSearchViewOpen, setGlobalSearchViewOpen] = useState(false);
  const [advancedSearch, setAdvancedSearch] = useState(false);
  const [cardAutoCompleteQuery, setCardAutoCompleteQuery] = useState('');
  const [cardAutoCompleteOpen, setCardAutoCompleteOpen] = useState(false);
  const [cardSuggestions, setCardSuggestions] = useState([]);
  const [setAutoCompleteOpen, setSetAutoCompleteOpen] = useState(false);
  const [setViewAutoCompleteOpen, setSetViewAutoCompleteOpen] = useState(false);
  const globalSearchInFlightRef = useRef(false);
  const globalSearchAbortRef = useRef(null);
  const globalSearchRequestIdRef = useRef(0);
  const cardSuggestAbortRef = useRef(null);
  const cardSuggestCacheRef = useRef(new Map());
  const lastCardSuggestRef = useRef({ q: '', results: [] });

  useEffect(() => {
    return () => {
      if (globalSearchAbortRef.current) {
        globalSearchAbortRef.current.abort();
      }
      if (cardSuggestAbortRef.current) {
        cardSuggestAbortRef.current.abort();
      }
      globalSearchInFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    const q = globalSearchQuery.trim();
    const id = setTimeout(() => setCardAutoCompleteQuery(q), 140);
    return () => clearTimeout(id);
  }, [globalSearchQuery]);

  useEffect(() => {
    const q = cardAutoCompleteQuery;
    if (q.length < 2) {
      setCardSuggestions([]);
      return;
    }

    const cacheKey = `${globalSearchGame}|${q.toLowerCase()}`;
    if (cardSuggestCacheRef.current.has(cacheKey)) {
      setCardSuggestions(cardSuggestCacheRef.current.get(cacheKey) || []);
      lastCardSuggestRef.current = { q, results: cardSuggestCacheRef.current.get(cacheKey) || [] };
      return;
    }

    const prev = lastCardSuggestRef.current;
    if (prev.q && q.toLowerCase().startsWith(prev.q.toLowerCase()) && Array.isArray(prev.results) && prev.results.length) {
      const instant = prev.results
        .filter((card) => String(card?.name || '').toLowerCase().includes(q.toLowerCase()))
        .slice(0, 8);
      if (instant.length) setCardSuggestions(instant);
    }

    if (cardSuggestAbortRef.current) {
      cardSuggestAbortRef.current.abort();
    }
    const controller = new AbortController();
    cardSuggestAbortRef.current = controller;

    const allGames = globalSearchGame === 'All';
    const dedupeSuggestions = (list = [], maxItems = 8) => {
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
    };

    const balanceSuggestionsByGame = (list = [], maxItems = 8) => {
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
    };

    const run = async () => {
      try {
        if (allGames) {
          let merged = [];
          await Promise.allSettled(
            TCG_GAMES.map(async (game) => {
              const batch = await API.searchCards(q, game, false, { signal: controller.signal }, 12);
              if (controller.signal.aborted) return;
              if (Array.isArray(batch) && batch.length) {
                merged = dedupeSuggestions([...merged, ...batch], 120);
                setCardSuggestions(balanceSuggestionsByGame(merged, 8));
              }
            })
          );
          if (controller.signal.aborted) return;
          const finalList = balanceSuggestionsByGame(merged, 8);
          cardSuggestCacheRef.current.set(cacheKey, finalList);
          lastCardSuggestRef.current = { q, results: finalList };
          setCardSuggestions(finalList);
          return;
        }

        const results = await API.searchCards(q, globalSearchGame, false, { signal: controller.signal }, 12);
        if (controller.signal.aborted) return;
        const finalList = dedupeSuggestions(Array.isArray(results) ? results : []);
        cardSuggestCacheRef.current.set(cacheKey, finalList);
        lastCardSuggestRef.current = { q, results: finalList };
        setCardSuggestions(finalList);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setCardSuggestions([]);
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
    try {
      const allGames = globalSearchGame === 'All';
      if (allGames) {
        let merged = [];
        const gameErrors = [];
        await Promise.allSettled(
          TCG_GAMES.map(async (game) => {
            try {
              const batch = await API.searchCards(q, game, false, { signal: controller.signal });
              if (requestId !== globalSearchRequestIdRef.current || controller.signal.aborted) return;
              if (Array.isArray(batch) && batch.length) {
                merged = mergeUniqueCards(merged, batch);
                setGlobalSearchResults(merged);
              }
            } catch (err) {
              if (err?.name !== 'AbortError') gameErrors.push(err);
            }
          })
        );

        if (requestId !== globalSearchRequestIdRef.current || controller.signal.aborted) return;

        if (!merged.length) {
          if (gameErrors.length === TCG_GAMES.length) {
            setGlobalSearchError('Card name search failed.');
          } else {
            setGlobalSearchError('No matching cards found. Try card name, set name, or a combined query like "Pikachu Base Set".');
          }
        }
      } else {
        const results = await API.searchCards(q, globalSearchGame, false, { signal: controller.signal });
        if (requestId !== globalSearchRequestIdRef.current) return;
        setGlobalSearchResults(Array.isArray(results) ? results : []);
        if (!Array.isArray(results) || results.length === 0) {
          setGlobalSearchError('No matching cards found. Try card name, set name, or a combined query like "Pikachu Base Set".');
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (requestId !== globalSearchRequestIdRef.current) return;
      setGlobalSearchResults([]);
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
    setGlobalSearchViewOpen(false);
    setGlobalSearchLoading(false);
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
      const name = prompt('Enter new list name:');
      if (name && name.trim()) {
        const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `l_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
        setManualLists(p => [...p, { id, name: name.trim(), isWishlist: false }]);
        setTargetList(id);
      }
      return;
    }
    setTargetList(value);
  }

  function handleAdvancedSearchToggle(enabled) {
    setAdvancedSearch(enabled);
    if (!enabled) setSelectedSearchSet('');
  }

  return (
    <>
      <div className="toolbar">
        <label className="search-toolbar-control search-toolbar-control-wide">
          <span>Add Cards To List</span>
          <select className="list-select" value={targetList} onChange={e => handleTargetListChange(e.target.value)} title="Choose which list receives cards from search/scanner actions">
            <option value="">Select a list…</option>
            {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
            <option value="__CREATE__">+ Create new list</option>
          </select>
        </label>

        <label className="search-toggle-inline" title="Enable to browse sets and filter within sets. Disable to use card name search.">
          <span className="search-toggle-label">Advanced Search</span>
          <span className="toggle">
            <input type="checkbox" checked={advancedSearch} onChange={e => handleAdvancedSearchToggle(e.target.checked)} />
            <span className="toggle-track"><span className="toggle-thumb" /></span>
          </span>
        </label>
      </div>

      {advancedSearch && !selectedSearchSet ? (
        <div className="search-inline-filters">
          <label className="search-inline-filter">
            <span>Game</span>
            <select value={searchGame} onChange={e => {
              resetSearchViewForSourceChange();
              setSearchGame(e.target.value);
            }}>
              {TCG_GAMES.map(g => <option key={g}>{g}</option>)}
            </select>
          </label>

          <label className="search-inline-filter">
            <span>Language</span>
            <select value={searchSetLanguage} onChange={e => {
              resetSearchViewForSourceChange();
              setSearchSetLanguage(e.target.value);
            }}>
              {SET_LANGUAGES.map(lang => <option key={lang} value={lang}>{lang}</option>)}
            </select>
          </label>

          <label className="search-inline-filter">
            <span>Set Order</span>
            <select value={searchSetsSort} onChange={e => setSearchSetsSort(e.target.value)}>
              <option value="newest">Newest to Oldest</option>
              <option value="oldest">Oldest to Newest</option>
            </select>
          </label>

          <label className="search-inline-filter search-inline-filter-wide">
            <span>Set Filter</span>
            <div className="search-wrap">
              <input
                value={searchSetFilter}
                onChange={e => setSearchSetFilter(e.target.value)}
                onFocus={() => setSetAutoCompleteOpen(true)}
                onBlur={() => setTimeout(() => setSetAutoCompleteOpen(false), 120)}
                placeholder="Filter sets…"
              />
              {setAutoCompleteOpen && setSuggestions.length ? (
                <div className="search-results">
                  {setSuggestions.map((item, idx) => (
                    <div
                      key={`set-suggest-${idx}`}
                      className="search-result-item"
                      onMouseDown={() => {
                        setSearchSetFilter(item.value);
                        setSetAutoCompleteOpen(false);
                      }}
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
        </div>
      ) : null}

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
                  if (e.key === 'Enter') runGlobalCardSearch();
                }}
              />
              {cardAutoCompleteOpen && cardSuggestions.length ? (
                <div className="search-results">
                  {cardSuggestions.map((card, idx) => (
                    <div
                      key={`card-suggest-${card.apiId || `${card.name}-${card.setCode}-${idx}`}`}
                      className="search-result-item"
                      onMouseDown={() => {
                        setGlobalSearchQuery(card?.name || '');
                        setCardAutoCompleteOpen(false);
                      }}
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
            <button className="add-btn" type="button" onClick={runGlobalCardSearch} disabled={globalSearchLoading}>
              {globalSearchLoading ? 'Searching…' : 'Search cards'}
            </button>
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
                  Card search results ({globalSearchResults.length})
                </div>
              </div>
              {globalSearchLoading ? (
              <div className="loading-ring" />
              ) : globalSearchResults.length ? (
              <div className="card-grid">
                {globalSearchResults.map(card => (
                  <SearchResultCard
                    key={`global-${card.apiId || `${card.name}-${card.setCode}-${card.game}`}`}
                    card={card}
                    inList={isInList(card, targetList)}
                    listId={targetList}
                    listName={lists.find(l => l.id === targetList)?.name || ''}
                    onAdd={addCardToList}
                    onRemove={removeCardFromList}
                    onPreview={onPreviewCard}
                  />
                ))}
              </div>
              ) : <div className="empty"><div className="empty-icon">♣</div><h3>No cards found</h3><p>Try card name + set name for a tighter match.</p></div>}
            </div>
          ) : null}
        </div>
      </div>
      ) : null}


      {advancedSearch && !globalSearchViewOpen && !selectedSearchSet ? (
        <>
          <div style={{ marginTop: 16 }}>
            {searchSwitchingGame || searchLoadingSets || !searchSetsAreCurrent ? <div className="loading-ring" /> : (
              filteredSearchSets.length === 0 ? (
                <div className="empty"><div className="empty-icon">♣</div><h3>No sets found</h3><p>Try changing game, language, or your set filter.</p></div>
              ) : (
                <div className="set-picker-grid">
                  {filteredSearchSets.map(set => (
                    <button
                      key={set.id}
                      type="button"
                      className={`set-picker-card${set.iconUrl ? ' has-logo' : ''}`}
                      style={set.iconUrl ? { '--set-bg': `url(${set.iconUrl})` } : undefined}
                      onClick={() => setSelectedSearchSet(set.id)}
                    >
                      <div className="set-picker-title">{set.name || 'Unnamed set'}</div>
                      <div className="set-picker-meta">{set.code || set.id || 'No code'}</div>
                      <div className="set-picker-meta">{set.releaseDate || 'Release date unknown'}</div>
                      <div className="set-picker-count">Owned: {getOwnedCountForSet(set)}{set.totalCards ? ` / ${set.totalCards}` : ''}</div>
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
          </div>
        </>
      ) : (advancedSearch && !globalSearchViewOpen ? (
        <>
          <div className="toolbar" style={{ alignItems:'center' }}>
            <button className="add-btn" type="button" onClick={onBackToSets}>← Back to sets</button>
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
                        onMouseDown={() => {
                          setSearchSetQuery(card?.name || '');
                          setSetViewAutoCompleteOpen(false);
                        }}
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
                      listId={targetList}
                      listName={lists.find(l => l.id === targetList)?.name || ''}
                      onAdd={addCardToList}
                      onRemove={removeCardFromList}
                      onPreview={onPreviewCard}
                    />
                  ))}
                </div>
              )
            )}
          </div>
        </>
      ) : null)}

    </>
  );
}
