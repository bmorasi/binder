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
  showToast,
  setModal,
  newIds,
  removeCardFromList,
  onPreviewCard,
  onOpenCreateList,
  onEditListLogo,
  onOpenShare,
}) {
  const selectedListObj = lists.find(l => l.id === activeList);
  const selectedListName = selectedListObj?.name || activeList;
  const listCardCount = lists.length > 0 && activeList 
    ? lists.find(l => l.id === activeList)?.cardCount || 0 
    : 0;

  return (
    <>
      <div className="stats-bar">
        <div className="stat-card"><div className="stat-num">{stats.totalCards}</div><div className="stat-label">Total cards</div></div>
        <div className="stat-card"><div className="stat-num">{stats.totalCopies}</div><div className="stat-label">Total copies</div></div>
        <div className="stat-card"><div className="stat-num">{wishlistCount}</div><div className="stat-label">Wishlist items</div></div>
      </div>

      {!activeList ? (
        <>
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
                    const cardsInList = list.cardCount || 0;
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
                          <div className="list-pill-meta">{cardsInList} card{cardsInList !== 1 ? 's' : ''}</div>
                          <div className="list-pill-meta">{list.isWishlist ? 'Wishlist' : 'Collection'}{list.isPrivate ? ' • Private' : ''}</div>
                        </button>
                        <button
                          type="button"
                          className="list-pill-edit"
                          onClick={e => { e.stopPropagation(); onEditListLogo && onEditListLogo(list); }}
                          title="Edit logo"
                        >
                          ✎ Logo
                        </button>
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
            <button className="add-btn" type="button" onClick={() => setActiveList('')}>← Back to lists</button>
            <div className="search-view-title">{selectedListName} {activeListIsWishlist ? '(Wishlist)' : '(Collection)'}</div>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                className="share-btn"
                type="button"
                onClick={() => onOpenShare && onOpenShare()}
                disabled={!onOpenShare || listCardCount === 0}
                title={listCardCount === 0 ? 'Add a card before sharing' : `Share ${selectedListName}`}
              >
                Share {selectedListName} ↗
              </button>
              <button className="add-btn" type="button" onClick={() => onEditListLogo && onEditListLogo(selectedListObj)}>
                ✎ Logo
              </button>
              <label className="list-wishlist-toggle">
                <span>Private list</span>
                <input type="checkbox" checked={activeListIsPrivate} onChange={e => setListPrivate(activeList, e.target.checked)} />
              </label>
              <label className="list-wishlist-toggle">
                <span>Wishlist</span>
                <input type="checkbox" checked={activeListIsWishlist} onChange={e => setListWishlist(activeList, e.target.checked)} />
              </label>
              <button className="add-btn" style={{ background:'#e05c5c', color:'#fff' }} onClick={() => deleteList(activeList)}>
                Delete list
              </button>
            </div>
          </div>

          <div className="toolbar" style={{ marginTop: 10 }}>
            <input className="search-input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name or set…" />
            {games.length > 0 && (
              <select className="filter-select" value={filterGame} onChange={e => setFilterGame(e.target.value)}>
                <option value="">All games</option>
                {games.map(g => <option key={g}>{g}</option>)}
              </select>
            )}
            {cardTypes.length > 0 && (
              <select className="filter-select" value={filterType} onChange={e => setFilterType(e.target.value)}>
                <option value="">All card types</option>
                {cardTypes.map(type => <option key={type} value={type}>{type}</option>)}
              </select>
            )}
            <button className="add-btn" onClick={() => setModal({ initial: null })}>+ Add card</button>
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
                  onEdit={c => setModal({ initial: c })}
                  onDelete={card => removeCardFromList(card, activeList)} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
