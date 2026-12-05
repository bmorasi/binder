function ListsTab({
  stats,
  wishlistCount,
  search,
  setSearch,
  games,
  filterGame,
  setFilterGame,
  filterType,
  setFilterType,
  cardTypes,
  activeList,
  setActiveList,
  lists,
  activeListIsWishlist,
  setListWishlist,
  activeListIsPrivate,
  setListPrivate,
  createList,
  deleteList,
  loading,
  currentList,
  listSort,
  setListSort,
  onChangeQuantity,
  showToast,
  setModal,
  newIds,
  removeCardFromList,
  onPreviewCard,
  onOpenCreateList,
  onEditListLogo,
  onOpenShare,
  currency,
  exchangeRates,
  priceSource,
}) {
  const [listSettingsOpen, setListSettingsOpen] = React.useState(false);
  const [pillSettingsOpen, setPillSettingsOpen] = React.useState(null);
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [confirmDeleteList, setConfirmDeleteList] = React.useState(null);

  React.useEffect(() => {
    function handleDocClick() {
      setListSettingsOpen(false);
      setPillSettingsOpen(null);
      setFiltersOpen(false);
    }
    document.addEventListener('click', handleDocClick);
    return () => document.removeEventListener('click', handleDocClick);
  }, []);

  const selectedListObj = lists.find(l => l.id === activeList);
  const selectedListName = selectedListObj?.name || activeList;
  const listCardCount = lists.length > 0 && activeList 
    ? lists.find(l => l.id === activeList)?.totalCopyCount || 0 
    : 0;

  const listTotal = activeList ? currentList.reduce((sum, c) => {
    const n = Number(c.marketPrice);
    if (!Number.isFinite(n) || n <= 0) return sum;
    return sum + convertCurrencyAmount(n, c.marketPriceCurrency || 'USD', String(currency).toUpperCase(), exchangeRates) * (c.quantity || 1);
  }, 0) : 0;
  const filtersActive = (filterGame ? 1 : 0) + (filterType ? 1 : 0);

  return (
    <>
      <div className="stats-bar">
        <div className="stat-card"><div className="stat-num">{stats.totalCards}</div><div className="stat-label">Unique cards</div></div>
        <div className="stat-card"><div className="stat-num">{stats.totalCopies}</div><div className="stat-label">Copies</div></div>
        <div className="stat-card"><div className="stat-num">{wishlistCount}</div><div className="stat-label">Wishlist items</div></div>
      </div>

      <AdPlaceholder placement="lists" />

      {!activeList ? (
        <>
          <CollectionValue currency={currency} exchangeRates={exchangeRates} priceSource={priceSource} />

          <div className="toolbar">
            <input className="search-input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search lists…" />
            <button className="add-btn" onClick={onOpenCreateList}>+ Create list</button>
          </div>

          <div style={{ marginTop: 16 }}>
            {loading ? <div className="loading-ring" /> : lists.length === 0 ? (
              <div className="empty">
                <div className="empty-icon">♦</div>
                <h3>No lists yet</h3>
                <p style={{ marginTop: 8 }}>Create a list to get started.</p>
              </div>
            ) : (
              <div className="list-pill-grid">
                {lists
                  .filter(list => !search || list.name.toLowerCase().includes(search.toLowerCase()))
                  .map(list => {
                    const uniqueCardsInList = list.uniqueCardCount || list.cardCount || 0;
                    const totalCopiesInList = list.totalCopyCount || 0;
                    const hasLogo = !!list.logoUrl;
                    return (
                      <div key={list.id} className="list-pill-wrap">
                        <button
                          type="button"
                          className={`list-pill-card${hasLogo ? ' has-logo' : ''}`}
                          style={hasLogo ? { '--list-bg': `url(${list.logoUrl})` } : undefined}
                          onClick={() => setActiveList(list.id)}
                        >
                          <div className="list-pill-logo">
                            {hasLogo
                              ? <img src={list.logoUrl} alt="" />
                              : <span className="list-pill-logo-placeholder">♦</span>}
                          </div>
                          <div className="list-pill-title">{list.name}</div>
                          <div className="list-pill-meta">{uniqueCardsInList} unique • {totalCopiesInList} total</div>
                          <div className="list-pill-meta">{list.isWishlist ? 'Wishlist' : 'Collection'}{list.isPrivate ? ' • Private' : ''}</div>
                        </button>
                        <div className="list-pill-settings-wrap">
                          <button
                            type="button"
                            className="list-pill-edit"
                            onClick={e => { e.stopPropagation(); setPillSettingsOpen(pillSettingsOpen === list.id ? null : list.id); }}
                            title="List settings"
                          >
                            ⚙
                          </button>
                          {pillSettingsOpen === list.id && (
                            <div className="list-settings-dropdown" onClick={e => e.stopPropagation()}>
                              <button type="button" className="list-settings-item" onClick={() => { onEditListLogo && onEditListLogo(list); setPillSettingsOpen(null); }}>
                                ✎ Edit Logo
                              </button>
                              <label className="list-settings-item list-settings-toggle">
                                <span>Wishlist</span>
                                <input type="checkbox" checked={!!list.isWishlist} onChange={e => setListWishlist(list.id, e.target.checked)} />
                              </label>
                              <label className="list-settings-item list-settings-toggle">
                                <span>Private</span>
                                <input type="checkbox" checked={!!list.isPrivate} onChange={e => setListPrivate(list.id, e.target.checked)} />
                              </label>
                              <button type="button" className="list-settings-item list-settings-danger" onClick={() => { setConfirmDeleteList({ id: list.id, name: list.name }); setPillSettingsOpen(null); }}>
                                🗑 Delete list
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="toolbar" style={{ alignItems: 'center' }}>
            <button className="add-btn add-btn--ghost" type="button" onClick={() => setActiveList('')}>← Back to lists</button>
            <div className="search-view-title">{selectedListName} {activeListIsWishlist ? '(Wishlist)' : '(Collection)'}</div>
            {listTotal > 0 && <div className="list-total" title="Estimated market value of this list">≈ {formatDisplayCurrency(listTotal, currency)}</div>}
          </div>

          <CollectionValue
            listId={activeList}
            listName={selectedListName}
            isWishlist={activeListIsWishlist}
            currency={currency}
            exchangeRates={exchangeRates}
            priceSource={priceSource}
          />

          <div className="toolbar" style={{ marginTop: 10 }}>
            <button className="add-btn" onClick={() => setModal({ initial: null })}>+ Add card</button>
            <div className="list-settings-wrap" style={{ marginLeft: 'auto' }} onClick={e => e.stopPropagation()}>
              <button
                className="add-btn add-btn--ghost"
                type="button"
                onClick={() => setListSettingsOpen(o => !o)}
              >
                ⚙ List Settings
              </button>
              {listSettingsOpen && (
                <div className="list-settings-dropdown">
                  <button
                    type="button"
                    className="list-settings-item"
                    disabled={!onOpenShare || listCardCount === 0}
                    title={listCardCount === 0 ? 'Add a card before sharing' : `Share ${selectedListName}`}
                    onClick={() => { onOpenShare && onOpenShare(); setListSettingsOpen(false); }}
                  >
                    ↗ Share list
                  </button>
                  <button type="button" className="list-settings-item" onClick={() => { onEditListLogo && onEditListLogo(selectedListObj); setListSettingsOpen(false); }}>
                    ✎ Edit Logo
                  </button>
                  <label className="list-settings-item list-settings-toggle">
                    <span>Wishlist</span>
                    <input type="checkbox" checked={activeListIsWishlist} onChange={e => setListWishlist(activeList, e.target.checked)} />
                  </label>
                  <label className="list-settings-item list-settings-toggle">
                    <span>Private list</span>
                    <input type="checkbox" checked={activeListIsPrivate} onChange={e => setListPrivate(activeList, e.target.checked)} />
                  </label>
                  <button type="button" className="list-settings-item list-settings-danger" onClick={() => { setConfirmDeleteList({ id: activeList, name: selectedListName }); setListSettingsOpen(false); }}>
                    🗑 Delete list
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="toolbar" style={{ marginTop: 10 }}>
            <div className="search-clear-wrap">
              <input className="search-input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name or set…" aria-label="Search this list" />
              {search && <button type="button" className="search-clear" aria-label="Clear search" onClick={() => setSearch('')}>✕</button>}
            </div>
            <select className="filter-select" value={listSort} onChange={e => setListSort(e.target.value)} aria-label="Sort cards">
              {LIST_SORTS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </select>
            {(games.length > 0 || cardTypes.length > 0) && (
              <div className="list-settings-wrap" onClick={e => e.stopPropagation()}>
                <button
                  className="add-btn add-btn--ghost"
                  type="button"
                  onClick={() => setFiltersOpen(o => !o)}
                >
                  {filtersActive ? `⚙ Filters (${filtersActive})` : '⚙ Filters'}
                </button>
                {filtersActive > 0 && <button type="button" className="search-clear" style={{ position: 'static', marginLeft: 6 }} aria-label="Clear filters" title="Clear filters" onClick={() => { setFilterGame(''); setFilterType(''); }}>✕</button>}
                {filtersOpen && (
                  <div className="list-settings-dropdown list-settings-dropdown--right">
                    {games.length > 0 && (
                      <label className="list-settings-item list-settings-toggle" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                        <span>Game</span>
                        <select className="filter-select" style={{ width: '100%', marginTop: 2 }} value={filterGame} onChange={e => setFilterGame(e.target.value)}>
                          <option value="">All games</option>
                          {games.map(g => <option key={g}>{g}</option>)}
                        </select>
                      </label>
                    )}
                    {cardTypes.length > 0 && (
                      <label className="list-settings-item list-settings-toggle" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                        <span>Card type</span>
                        <select className="filter-select" style={{ width: '100%', marginTop: 2 }} value={filterType} onChange={e => setFilterType(e.target.value)}>
                          <option value="">All card types</option>
                          {cardTypes.map(type => <option key={type} value={type}>{type}</option>)}
                        </select>
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {loading ? <div className="loading-ring" /> : currentList.length === 0 ? (
            <div className="empty">
              <div className="empty-icon">♦</div>
              <h3>{search ? 'No cards match' : `${selectedListName} is empty`}</h3>
              <p style={{ marginTop: 8 }}>{search ? 'Try a different search term.' : 'Click "+ Add card" to add cards to this list.'}</p>
            </div>
          ) : (
            <div className="card-grid">
              {currentList.map(card => (
                <CardItem key={card._id} card={card} isNew={newIds.has(card._id)}
                  isWishlist={activeListIsWishlist}
                  onPreview={onPreviewCard}
                  onChangeQuantity={onChangeQuantity}
                  currency={currency} exchangeRates={exchangeRates}
                  onEdit={c => setModal({ initial: c })}
                  onDelete={card => removeCardFromList(card, activeList)} />
              ))}
            </div>
          )}
        </>
      )}      {confirmDeleteList && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setConfirmDeleteList(null)}>
          <div className="modal">
            <h2>Delete list?</h2>
            <p style={{ marginBottom: 16, color: 'var(--text2)', fontSize: 14 }}>
              "{confirmDeleteList.name}" and all its cards will be removed. You'll have 5 seconds to undo.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setConfirmDeleteList(null)}>Cancel</button>
              <button type="button" className="btn-danger" onClick={() => { deleteList(confirmDeleteList.id); setConfirmDeleteList(null); }}>Delete</button>
            </div>
          </div>
        </div>
      )}    </>
  );
}
