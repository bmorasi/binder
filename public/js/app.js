function App() {
  const STORAGE_KEY = `tcg-vault-state-${CLIENT_ID}`;
  const THEME_OPTIONS = [
    { id: 'obsidian', label: 'Obsidian Gold' },
    { id: 'ivory', label: 'Ivory Mint' },
    { id: 'forest', label: 'Forest Atlas' },
    { id: 'sunset', label: 'Sunset Ember' },
  ];
  const [tab, setTab] = useState(() => {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return data?.tab || 'lists';
    } catch {
      return 'lists';
    }
  });
  const [cards, setCards] = useState([]);
  const [theme, setTheme] = useState(() => {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      const nextTheme = String(data?.theme || 'obsidian');
      return THEME_OPTIONS.some(option => option.id === nextTheme) ? nextTheme : 'obsidian';
    } catch {
      return 'obsidian';
    }
  });
  const [activeList, setActiveList] = useState(() => {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return data?.activeList || '';
    } catch {
      return '';
    }
  });
  const [newListName, setNewListName] = useState('');
  const [stats, setStats] = useState({ totalCards: 0, totalCopies: 0, foilCount: 0, listCounts: {} });
  const [loading, setLoading] = useState(true);
  const [nickname, setNickname] = useState(() => getNickname());
  const [modal, setModal] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [previewCard, setPreviewCard] = useState(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [filterGame, setFilterGame] = useState('');
  const [targetList, setTargetList] = useState(() => {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return data?.targetList || '';
    } catch {
      return '';
    }
  });
  const [manualLists, setManualLists] = useState(() => {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!Array.isArray(data?.manualLists)) return [];
      return data.manualLists.map(item => {
        if (typeof item === 'string') {
          const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `l_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
          return { id, name: item, isWishlist: item.toLowerCase() === 'wishlist' };
        }
        return {
          ...item,
          isWishlist: typeof item?.isWishlist === 'boolean' ? item.isWishlist : String(item?.name || '').toLowerCase() === 'wishlist',
        };
      });
    } catch {
      return [];
    }
  });
  const [connected, setConnected] = useState(false);
  const [newIds, setNewIds] = useState(new Set());
  const [toast, setToast] = useState({ msg:'', err:false });
  const toastRef = useRef();

  const manualListByName = new Map(manualLists.map(item => [item.name.toLowerCase(), item]));
  function getCardListId(card) {
    const name = card.list || '';
    return card.listId || manualListByName.get(name.toLowerCase())?.id || name;
  }

  const listMap = new Map();
  cards.forEach(c => {
    const id = getCardListId(c);
    if (!id) return;
    const knownList = manualListByName.get((c.list || '').toLowerCase());
    const name = c.list || knownList?.name || c.listId || '';
    const isWishlist = !!knownList?.isWishlist || name.toLowerCase() === 'wishlist';
    if (!listMap.has(id)) listMap.set(id, { id, name, isWishlist });
  });
  manualLists.forEach(list => {
    if (!list?.id || !list?.name) return;
    listMap.set(list.id, { id: list.id, name: list.name, isWishlist: !!list.isWishlist });
  });
  const lists = [...listMap.values()].sort((a,b) => a.name.localeCompare(b.name));
  const wishlistListIds = new Set(lists.filter(list => list.isWishlist).map(list => list.id));

  function isWishlistCard(card) {
    const listId = getCardListId(card);
    if (wishlistListIds.has(listId)) return true;
    const listName = String(card?.list || '').toLowerCase();
    if (listName === 'wishlist') return true;
    return !!manualListByName.get(listName)?.isWishlist;
  }

  const wishlistCount = cards.filter(isWishlistCard).length;

  const {
    searchGame,
    setSearchGame,
    searchSetLanguage,
    setSearchSetLanguage,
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
    paginatedSearchSets,
    paginatedSearchCards,
    safeSearchSetsPage,
    totalSearchSetPages,
    setSearchSetsPage,
    handleSearchSetsPageChange,
    safeSearchCardsPage,
    totalSearchCardPages,
    setSearchCardsPage,
    validCardBinderUrls,
    getCardBinderUrl,
    searchCardsRequestRef,
    setSearchSetCards,
    setSearchLoadingCards,
    resetSearchViewForSourceChange,
    getOwnedCountForSet,
    backToSetsFromCards,
  } = useSearchState({ cards, isWishlistCard });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ tab, activeList, targetList, manualLists, theme }));
  }, [tab, activeList, targetList, manualLists, theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme || 'obsidian');
  }, [theme]);

  useEffect(() => {
    if (lists.length && !lists.some(list => list.id === activeList)) setActiveList(lists[0].id);
    if (lists.length && !lists.some(list => list.id === targetList)) setTargetList(lists[0].id);
  }, [lists.map(list => list.id).join('|')]);

  function showToast(msg, err=false) {
    setToast({ msg, err });
    clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast({ msg:'', err:false }), 2400);
  }

  function handleRenameNickname(name) {
    const trimmed = String(name || '').trim();
    saveNickname(trimmed);
    setNickname(trimmed);
  }

  function flashNew(id) {
    setNewIds(p => new Set([...p, id]));
    setTimeout(() => setNewIds(p => { const n = new Set(p); n.delete(id); return n; }), 900);
  }

  function cardMatches(a, b) {
    if (!a || !b) return false;
    if (a.apiId && b.apiId) return a.apiId === b.apiId;
    return a.name === b.name && a.set === b.set && a.game === b.game;
  }

  function findExistingCard(card, listId) {
    return cards.find(item => getCardListId(item) === listId && cardMatches(item, card));
  }

  async function addCardToList(card, listId) {
    if (!card || !listId) return;
    const list = lists.find(l => l.id === listId);
    if (!list) return;
    const payload = {
      ...card,
      list: list.name,
      listId,
      quantity: 1,
      condition: 'NM',
      language: card.language || 'EN',
      foil: false,
      notes: '',
      priority: 'medium',
      maxPrice: null,
    };
    try {
      const saved = await API.addCard(payload);
      if (!saved || saved.error) throw new Error(saved?.error || 'Could not add card.');
      showToast(`${card.name} added to ${list.name}.`);
    } catch (err) {
      showToast(err.message || 'Could not add card.', true);
    }
  }

  async function removeCardFromList(card, listId) {
    const list = lists.find(l => l.id === listId);
    const existing = findExistingCard(card, listId);
    if (!existing) {
      showToast(`${card.name} not found in ${list?.name || 'this list'}.`, true);
      return;
    }
    try {
      await API.deleteCard(existing._id);
      setCards(p => p.filter(c => c._id !== existing._id));
      showToast(`${card.name} removed from ${list?.name || 'this list'}.`);
    } catch {
      showToast('Could not remove card.', true);
    }
  }

  async function loadAll() {
    setLoading(true);
    try {
      const [allCards, statsData] = await Promise.all([API.getCards(), API.getStats()]);
      setCards(Array.isArray(allCards) ? allCards : []);
      setStats(statsData || { totalCards: 0, totalCopies: 0, foilCount: 0, listCounts: {} });
    } catch { showToast('Could not connect to server', true); }
    setLoading(false);
  }

  useEffect(() => {
    loadAll();
    const socket = window.io ? window.io() : null;
    if (!socket) return;
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('card:created', (card) => {
      setCards(p => p.some(c => c._id === card._id) ? p : [card, ...p]);
      flashNew(card._id);
    });
    socket.on('card:updated', (card) => {
      setCards(p => p.map(c => c._id === card._id ? card : c));
    });
    socket.on('card:deleted', ({ _id }) => {
      setCards(p => p.filter(c => c._id !== _id));
      loadAll();
    });
    return () => socket.disconnect();
  }, []);

  function isInList(card, listId) {
    return !!findExistingCard(card, listId);
  }

  const activeCards = cards.filter(c => getCardListId(c) === activeList);
  const activeListMeta = lists.find(list => list.id === activeList);
  const activeListIsWishlist = !!activeListMeta?.isWishlist;
  const currentList = activeCards.filter(c => {
    const q = search.toLowerCase();
    return (c.name.toLowerCase().includes(q) || (c.set||'').toLowerCase().includes(q))
      && (!filterGame || c.game === filterGame);
  });
  const games = [...new Set(cards.map(c => c.game).filter(Boolean))];
  const listCounts = lists.reduce((acc, list) => {
    acc[list.name] = cards.filter(c => getCardListId(c) === list.id).length;
    return acc;
  }, {});

  function createList() {
    const name = newListName.trim();
    if (!name) return;
    if (lists.some(l => l.name.toLowerCase() === name.toLowerCase())) {
      showToast('List already exists.', true);
      return;
    }
    const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `l_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
    setManualLists(p => [...p, { id, name, isWishlist: false }]);
    setNewListName('');
    setActiveList(id);
    setTargetList(id);
    showToast(`Created list ${name}.`);
  }

  function setListWishlist(listId, isWishlist) {
    const list = lists.find(item => item.id === listId);
    if (!list) return;
    setManualLists(prev => {
      const index = prev.findIndex(item => item.id === listId);
      if (index >= 0) {
        const next = [...prev];
        next[index] = { ...next[index], isWishlist: !!isWishlist };
        return next;
      }
      return [...prev, { id: list.id, name: list.name, isWishlist: !!isWishlist }];
    });
    showToast(`${list.name} marked as ${isWishlist ? 'wishlist' : 'collection list'}.`);
  }

  async function deleteList(listId) {
    const list = lists.find(l => l.id === listId);
    if (!list) return;
    if (!window.confirm(`Delete the list “${list.name}”? This will remove all cards in that collection.`)) return;
    const cardsToRemove = cards.filter(c => getCardListId(c) === listId);
    try {
      await Promise.all(cardsToRemove.map(card => API.deleteCard(card._id)));
    } catch {
      showToast('Could not remove all cards from the list.', true);
      return;
    }
    setCards(p => p.filter(c => c.listId !== listId));
    setManualLists(p => p.filter(item => item.id !== listId));
    const remainingLists = lists.filter(item => item.id !== listId);
    setActiveList(remainingLists[0]?.id || '');
    if (targetList === listId) setTargetList(remainingLists[0]?.id || '');
    showToast(`Deleted list ${list.name}.`);
  }

  async function saveCard(cardData) {
    if (!cardData) return;
    setSaving(true);
    try {
      if (cardData._id) {
        const updated = await API.updateCard(cardData._id, cardData);
        if (!updated || updated.error) throw new Error(updated?.error || 'Could not update card.');
        setCards(p => p.map(c => c._id === updated._id ? updated : c));
        showToast('Card updated.');
      } else {
        const saved = await API.addCard(cardData);
        if (!saved || saved.error) throw new Error(saved?.error || 'Could not add card.');
        setCards(p => [saved, ...p]);
        showToast('Card added.');
        flashNew(saved._id);
      }
      setModal(null);
    } catch (err) {
      showToast(err.message || 'Could not save card.', true);
    }
    setSaving(false);
  }

  return (
    <div className="app">
      <AppHeader
        connected={connected}
        activeList={lists.find(l => l.id === activeList)?.name || activeList}
        currentListLength={activeCards.length}
        onOpenShare={() => setShareOpen(true)}
        nickname={nickname}
      />

      <AppTabs
        tab={tab}
        setTab={setTab}
        listCount={lists.length}
      />

      {tab === 'search' && (
        <SearchTab
          searchGame={searchGame}
          setSearchGame={setSearchGame}
          searchSetLanguage={searchSetLanguage}
          setSearchSetLanguage={setSearchSetLanguage}
          targetList={targetList}
          setTargetList={setTargetList}
          lists={lists}
          setManualLists={setManualLists}
          searchSetFilter={searchSetFilter}
          setSearchSetFilter={setSearchSetFilter}
          selectedSearchSet={selectedSearchSet}
          setSelectedSearchSet={setSelectedSearchSet}
          selectedSearchSetObj={selectedSearchSetObj}
          searchSetQuery={searchSetQuery}
          setSearchSetQuery={setSearchSetQuery}
          cardsSort={cardsSort}
          setCardsSort={setCardsSort}
          cardsSortDir={cardsSortDir}
          setCardsSortDir={setCardsSortDir}
          searchSwitchingGame={searchSwitchingGame}
          searchLoadingSets={searchLoadingSets}
          searchSetsAreCurrent={searchSetsAreCurrent}
          searchLoadingCards={searchLoadingCards}
          filteredSearchSets={paginatedSearchSets}
          filteredSearchCards={paginatedSearchCards}
          searchSetsPage={safeSearchSetsPage}
          totalSearchSetPages={totalSearchSetPages}
          setSearchSetsPage={setSearchSetsPage}
          onSearchSetsPageChange={handleSearchSetsPageChange}
          searchCardsPage={safeSearchCardsPage}
          totalSearchCardPages={totalSearchCardPages}
          setSearchCardsPage={setSearchCardsPage}
          validCardBinderUrls={validCardBinderUrls}
          getCardBinderUrl={getCardBinderUrl}
          searchCardsRequestRef={searchCardsRequestRef}
          setSearchSetCards={setSearchSetCards}
          setSearchLoadingCards={setSearchLoadingCards}
          resetSearchViewForSourceChange={resetSearchViewForSourceChange}
          getOwnedCountForSet={getOwnedCountForSet}
          isInList={isInList}
          addCardToList={addCardToList}
          removeCardFromList={removeCardFromList}
          onBackToSets={backToSetsFromCards}
          onPreviewCard={setPreviewCard}
        />
      )}

      {tab === 'scanner' && (
        <ScannerTab
          targetList={targetList}
          setTargetList={setTargetList}
          lists={lists}
          setManualLists={setManualLists}
          isInList={isInList}
          addCardToList={addCardToList}
          removeCardFromList={removeCardFromList}
          onPreviewCard={setPreviewCard}
        />
      )}

      {tab === 'lists' && (
        <ListsTab
          stats={stats}
          wishlistCount={wishlistCount}
          search={search}
          setSearch={setSearch}
          games={games}
          filterGame={filterGame}
          setFilterGame={setFilterGame}
          activeList={activeList}
          setActiveList={setActiveList}
          lists={lists}
          activeListIsWishlist={activeListIsWishlist}
          setListWishlist={setListWishlist}
          newListName={newListName}
          setNewListName={setNewListName}
          createList={createList}
          deleteList={deleteList}
          loading={loading}
          currentList={currentList}
          showToast={showToast}
          setModal={setModal}
          newIds={newIds}
          removeCardFromList={removeCardFromList}
          onPreviewCard={setPreviewCard}
        />
      )}

      {tab === 'shared' && <ViewShared />}

      {tab === 'settings' && (
        <SettingsTab
          nickname={nickname}
          onSaveNickname={handleRenameNickname}
          theme={theme}
          setTheme={setTheme}
          themeOptions={THEME_OPTIONS}
        />
      )}

      {modal && (
        <CardModal mode={activeList} lists={lists}
          initial={modal.initial} onSave={saveCard} onClose={() => setModal(null)} saving={saving} />
      )}
      {previewCard && <CardDetailsModal card={previewCard} onClose={() => setPreviewCard(null)} />}
      {shareOpen && <ShareModal listName={lists.find(l => l.id === activeList)?.name || ''} listId={activeList} itemCount={activeCards.length} onClose={() => setShareOpen(false)} />}
      {toast.msg && <div className={`toast${toast.err?' err':''}`}>{toast.msg}</div>}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('app')).render(<App />);
