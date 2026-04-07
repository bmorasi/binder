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
  searchCardsPage,
  totalSearchCardPages,
  setSearchCardsPage,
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
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [globalSearchGame, setGlobalSearchGame] = useState('All');
  const [globalSearchLoading, setGlobalSearchLoading] = useState(false);
  const [globalSearchError, setGlobalSearchError] = useState('');
  const [globalSearchResults, setGlobalSearchResults] = useState([]);
  const [globalSearchViewOpen, setGlobalSearchViewOpen] = useState(false);
  const globalSearchInFlightRef = useRef(false);
  const globalSearchAbortRef = useRef(null);
  const globalSearchRequestIdRef = useRef(0);

  useEffect(() => {
    return () => {
      if (globalSearchAbortRef.current) {
        globalSearchAbortRef.current.abort();
      }
      globalSearchInFlightRef.current = false;
    };
  }, []);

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
    try {
      const allGames = globalSearchGame === 'All';
      const results = await API.searchCards(q, allGames ? 'MTG' : globalSearchGame, allGames, { signal: controller.signal });
      if (requestId !== globalSearchRequestIdRef.current) return;
      setGlobalSearchResults(Array.isArray(results) ? results : []);
      if (!Array.isArray(results) || results.length === 0) {
        setGlobalSearchError('No matching cards found. Try card name, set name, or a combined query like "Pikachu Base Set".');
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

  return (
    <>
      <div className="toolbar">
        <select className="list-select" value={targetList} onChange={e => handleTargetListChange(e.target.value)}>
          <option value="">Select a list…</option>
          {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
          <option value="__CREATE__">+ Create new list</option>
        </select>
        <button className="add-btn" type="button" onClick={() => setFiltersOpen(true)}>Filters</button>
        <div className="search-filter-summary">
          <span>{searchGame}</span>
          <span>{searchSetLanguage}</span>
          <span>{searchSetFilter.trim() ? `"${searchSetFilter.trim()}"` : 'All sets'}</span>
        </div>
      </div>

      <div className="folder-block" style={{ marginBottom: 12 }}>
        <div className="folder-content">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              className="search-input"
              style={{ minWidth: 220, flex: 1 }}
              value={globalSearchQuery}
              onChange={e => setGlobalSearchQuery(e.target.value)}
              placeholder="Search card name, set name, or both (e.g. Charizard Base Set)"
              onKeyDown={e => {
                if (e.key === 'Enter') runGlobalCardSearch();
              }}
            />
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
                  ← Back to sets
                </button>
                <div style={{ color: 'var(--text2)', fontSize: 12 }}>
                  Card search results ({globalSearchResults.length})
                </div>
              </div>
              {globalSearchResults.length ? (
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


      {!globalSearchViewOpen && !selectedSearchSet ? (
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
      ) : (!globalSearchViewOpen ? (
        <>
          <div className="toolbar" style={{ alignItems:'center' }}>
            <button className="add-btn" type="button" onClick={onBackToSets}>← Back to sets</button>
            <div className="search-view-title">{selectedSearchSetObj?.name || 'Selected Set'} {selectedSearchSetObj?.code ? `(${selectedSearchSetObj.code})` : ''}</div>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button className="btn-cancel" type="button" onClick={() => setFiltersOpen(true)}>Filters</button>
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
            {!searchSwitchingGame && !searchLoadingCards && totalSearchCardPages > 1 ? (
              <div className="pagination-row">
                <button className="btn-cancel" onClick={() => setSearchCardsPage(Math.max(1, searchCardsPage - 1))} disabled={searchCardsPage <= 1}>Prev</button>
                <span className="pagination-label">Cards page {searchCardsPage} / {totalSearchCardPages}</span>
                <button className="btn-cancel" onClick={() => setSearchCardsPage(Math.min(totalSearchCardPages, searchCardsPage + 1))} disabled={searchCardsPage >= totalSearchCardPages}>Next</button>
              </div>
            ) : null}
          </div>
        </>
      ) : null)}

      {filtersOpen ? (
        <div className="overlay" onClick={() => setFiltersOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>Search Filters</h2>

            <div className="field">
              <label>Game</label>
              <select value={searchGame} onChange={e => {
                resetSearchViewForSourceChange();
                setSearchGame(e.target.value);
              }}>
                {TCG_GAMES.map(g => <option key={g}>{g}</option>)}
              </select>
            </div>

            <div className="field">
              <label>Language</label>
              <select value={searchSetLanguage} onChange={e => {
                resetSearchViewForSourceChange();
                setSearchSetLanguage(e.target.value);
              }}>
                {SET_LANGUAGES.map(lang => <option key={lang} value={lang}>{lang}</option>)}
              </select>
            </div>

            <div className="field">
              <label>Set Filter</label>
              <input value={searchSetFilter} onChange={e => setSearchSetFilter(e.target.value)} placeholder="Filter sets…" />
            </div>

            {selectedSearchSet ? (
              <>
                <div className="field">
                  <label>Card Filter</label>
                  <input value={searchSetQuery} onChange={e => setSearchSetQuery(e.target.value)} placeholder="Filter cards in set…" />
                </div>

                <div className="field">
                  <label>Sort</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <select style={{ flex: 1 }} value={cardsSort} onChange={e => setCardsSort(e.target.value)}>
                      <option value="number">Number</option>
                      <option value="name">Name</option>
                      <option value="rarity">Rarity</option>
                    </select>
                    <button
                      type="button"
                      style={{ padding: '0 10px', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 'var(--r)', color: 'var(--text1)', cursor: 'pointer', fontWeight: 700, fontSize: 15 }}
                      title={cardsSortDir === 'asc' ? 'Ascending' : 'Descending'}
                      onClick={() => setCardsSortDir(d => d === 'asc' ? 'desc' : 'asc')}
                    >{cardsSortDir === 'asc' ? '↑' : '↓'}</button>
                  </div>
                </div>
              </>
            ) : null}

            <div className="modal-actions">
              <button className="btn-save" type="button" onClick={() => setFiltersOpen(false)}>Done</button>
            </div>
          </div>
        </div>
      ) : null}

    </>
  );
}
