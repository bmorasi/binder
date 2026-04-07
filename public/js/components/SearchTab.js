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
  const [scanFile, setScanFile] = useState(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanInfo, setScanInfo] = useState(null);
  const [scanResults, setScanResults] = useState([]);
  const [scanOcrText, setScanOcrText] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);

  async function runScan() {
    if (!scanFile) return;
    setScanLoading(true);
    setScanError('');
    try {
      const data = await API.scanCard(scanFile, searchGame, searchSetLanguage);
      const matches = Array.isArray(data?.matches) ? data.matches : [];
      setScanResults(matches);
      setScanInfo({ queryUsed: data?.queryUsed || '', queries: data?.queries || [] });
      setScanOcrText(String(data?.ocrText || ''));
      if (!matches.length) {
        setScanError('No close matches found. Try a clearer photo, stronger lighting, or crop tighter to the card name.');
      }
    } catch (err) {
      setScanError(err?.message || 'Could not scan card image.');
      setScanResults([]);
    } finally {
      setScanLoading(false);
    }
  }

  function clearScan() {
    setScanFile(null);
    setScanError('');
    setScanInfo(null);
    setScanResults([]);
    setScanOcrText('');
  }

  function submitScanFeedback(card) {
    API.scanFeedback({
      source: 'web-search-tab',
      game: searchGame,
      lang: searchSetLanguage,
      queryUsed: scanInfo?.queryUsed || '',
      selectedApiId: card?.apiId || '',
      selectedName: card?.name || '',
      ocrText: scanOcrText,
      candidates: scanResults.map(item => ({
        apiId: item.apiId,
        name: item.name,
        setCode: item.setCode,
        confidencePct: item.confidencePct,
      })),
    }).catch(() => {});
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
            <input type="file" accept="image/*" onChange={(e) => setScanFile(e.target.files?.[0] || null)} />
            <button className="add-btn" type="button" disabled={!scanFile || scanLoading} onClick={runScan}>
              {scanLoading ? 'Scanning…' : 'Scan card image'}
            </button>
            <button className="btn-cancel" type="button" onClick={clearScan} disabled={scanLoading}>Clear</button>
          </div>
          <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text3)' }}>
            Upload a card photo. OCR extracts the name, then searches {searchGame} cards.
          </div>
          {scanInfo?.queryUsed ? (
            <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text2)' }}>
              Best OCR query: <span className="mono">{scanInfo.queryUsed}</span>
            </div>
          ) : null}
          {scanError ? <div className="error-msg" style={{ marginTop: 8 }}>{scanError}</div> : null}
          {scanResults.length ? (
            <div style={{ marginTop: 12 }}>
              <div style={{ marginBottom: 8, color: 'var(--text2)', fontSize: 12 }}>
                Scanner matches ({scanResults.length})
              </div>
              <div className="card-grid">
                {scanResults.map(card => (
                  <SearchResultCard
                    key={`scan-${card.apiId || `${card.name}-${card.setCode}`}`}
                    card={card}
                    inList={isInList(card, targetList)}
                    listId={targetList}
                    listName={lists.find(l => l.id === targetList)?.name || ''}
                    onAdd={addCardToList}
                    onRemove={removeCardFromList}
                      onPreview={(nextCard) => {
                        submitScanFeedback(nextCard);
                        onPreviewCard && onPreviewCard(nextCard);
                      }}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {!selectedSearchSet ? (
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
      ) : (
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
      )}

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
