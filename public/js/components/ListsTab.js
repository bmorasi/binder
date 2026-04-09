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
  newListName,
  setNewListName,
  createList,
  deleteList,
  loading,
  currentList,
  showToast,
  setModal,
  newIds,
  removeCardFromList,
  onPreviewCard,
}) {
  return (
    <>
      <div className="stats-bar">
        <div className="stat-card"><div className="stat-num">{stats.totalCards}</div><div className="stat-label">Total cards</div></div>
        <div className="stat-card"><div className="stat-num">{stats.totalCopies}</div><div className="stat-label">Total copies</div></div>
        <div className="stat-card"><div className="stat-num">{wishlistCount}</div><div className="stat-label">Wishlist items</div></div>
      </div>

      <div className="toolbar">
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
        <button className="add-btn" onClick={() => activeList ? setModal({ initial: null }) : showToast('Select or create a list first.', true)} disabled={!activeList}>+ Add card</button>
      </div>

      <div className="toolbar" style={{ marginTop: 10, gap: 6 }}>
        <select className="filter-select" value={activeList} onChange={e => setActiveList(e.target.value)}>
          <option value="">Select a list…</option>
          {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
        </select>
        <label className="list-wishlist-toggle">
          <span>Wishlist list</span>
          <input type="checkbox" checked={activeListIsWishlist} disabled={!activeList} onChange={e => setListWishlist(activeList, e.target.checked)} />
        </label>
        <input className="search-input" value={newListName} onChange={e => setNewListName(e.target.value)} placeholder="New list name…" />
        <button className="add-btn" onClick={createList}>Create list</button>
        <button className="add-btn" style={{ background:'#e05c5c', color:'#fff' }} disabled={!activeList} onClick={() => deleteList(activeList)}>
          Delete list
        </button>
      </div>

      {loading ? <div className="loading-ring" /> : currentList.length === 0 ? (
        <div className="empty">
          <div className="empty-icon">♦</div>
          <h3>{search ? 'No cards match' : activeList ? `${activeList} is empty` : 'No list selected'}</h3>
          <p style={{ marginTop:8 }}>{search ? 'Try a different search term.' : 'Use the add button or import cards.'}</p>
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
  );
}
