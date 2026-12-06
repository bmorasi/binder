// Set types in the order the filter shows them, with their button labels.
const SET_TYPE_ORDER = ['main', 'starter', 'special', 'promo', 'other'];
const SET_TYPE_LABELS = { all: 'All', main: 'Main Sets', starter: 'Starter Decks', special: 'Special', promo: 'Promos', other: 'Other' };

// The rarity name a card is filtered by: the catalog's clean label, else the raw value.
function cardRarityName(card = {}) {
  return String(card?.rarityLabel || card?.rarity || '').trim();
}

function useSearchState({ cards, isWishlistCard, isActive = false }) {
  const { useState, useEffect, useRef, useMemo, useCallback } = React;

  function getOnePieceSetCategory(set = {}) {
    const code = String(set?.code || set?.id || '').trim().toUpperCase();
    const name = String(set?.name || set?.englishName || '').trim().toLowerCase();
    if (/^ST-?\d{1,3}$/i.test(code)) return 'starter-decks';
    if (name.includes('starter deck')) return 'starter-decks';
    return 'sets';
  }

  const [searchGame, setSearchGame] = useState('MTG');
  const [searchSetLanguage, setSearchSetLanguage] = useState('EN');
  const [onePieceSetCategory, setOnePieceSetCategory] = useState('sets');
  const [searchSets, setSearchSets] = useState([]);
  const [searchSetsSource, setSearchSetsSource] = useState({ game: '', lang: '' });
  const [searchSetFilter, setSearchSetFilter] = useState('');
  const [searchSetsSort, setSearchSetsSort] = useState('newest');
  const [searchSetsPage, setSearchSetsPage] = useState(1);
  const [selectedSearchSet, setSelectedSearchSet] = useState('');
  const [cardsSort, setCardsSort] = useState('number');
  const [cardsSortDir, setCardsSortDir] = useState('asc');
  const [searchSetCards, setSearchSetCards] = useState([]);
  const [searchLoadingSets, setSearchLoadingSets] = useState(false);
  const [searchLoadingCards, setSearchLoadingCards] = useState(false);
  const [searchSwitchingGame, setSearchSwitchingGame] = useState(false);
  const [searchSetQuery, setSearchSetQuery] = useState('');
  // Set type from the catalog (main, starter, special, promo, other); One Piece keeps its own toggle.
  const [setTypeFilter, setSetTypeFilter] = useState('all');
  // Rarity and main card type filters inside an open set ('' = all).
  const [cardRarityFilter, setCardRarityFilter] = useState('');
  const [cardTypeFilter, setCardTypeFilter] = useState('');
  const searchSetsRequestRef = useRef(0);
  const searchCardsRequestRef = useRef(0);

  // Guards against unnecessary refetches
  const lastSetParamsRef = useRef('');
  const loadingSetRef = useRef(false);

  async function loadSearchSets(game, lang, options = {}) {
    const { resetSetFilter = false, query = '' } = options;
    const requestId = ++searchSetsRequestRef.current;
    searchCardsRequestRef.current += 1;
    setSearchSwitchingGame(true);
    setSearchLoadingSets(true);
    setSearchLoadingCards(false);
    if (resetSetFilter) setSearchSetFilter('');
    setSearchSets([]);
    setSearchSetsSource({ game: '', lang: '' });
    setSelectedSearchSet('');
    setSearchSetCards([]);
    try {
      const sets = await API.getSets(game, lang, searchSetsSort, query);
      if (requestId !== searchSetsRequestRef.current) return;
      setSearchSets(Array.isArray(sets) ? sets : []);
      setSearchSetsSource({ game, lang });
    } catch {
      if (requestId !== searchSetsRequestRef.current) return;
      setSearchSets([]);
      setSearchSetsSource({ game, lang });
    }
    if (requestId !== searchSetsRequestRef.current) return;
    setSearchLoadingSets(false);
    setSearchSwitchingGame(false);
  }

  async function loadSearchSetCards(game, setCode, lang, setName = '') {
    if (!setCode && !setName) return;
    const requestId = ++searchCardsRequestRef.current;
    setSearchLoadingCards(true);
    setSearchSetCards([]);
    try {
      const cards = await API.getSetCards(game, setCode, lang, setName);
      if (requestId !== searchCardsRequestRef.current) return;
      const dir = cardsSortDir === 'desc' ? -1 : 1;
      const sortedCards = Array.isArray(cards)
        ? cards.sort((a, b) => {
            if (cardsSort === 'rarity') {
              const rarityDiff = rarityRank(game, a.rarity) - rarityRank(game, b.rarity);
              if (rarityDiff !== 0) return rarityDiff * dir;
              return String(a.rarity || '').localeCompare(String(b.rarity || '')) * dir;
            }
            if (cardsSort === 'number') {
              const aNum = parseInt(String(a.number || '').replace(/[^0-9]/g, ''), 10);
              const bNum = parseInt(String(b.number || '').replace(/[^0-9]/g, ''), 10);
              if (!Number.isNaN(aNum) && !Number.isNaN(bNum) && aNum !== bNum) return (aNum - bNum) * dir;
              return String(a.number || '').localeCompare(String(b.number || '')) * dir;
            }
            return String(a[cardsSort] || '').localeCompare(String(b[cardsSort] || '')) * dir;
          })
        : [];

      setSearchSetCards(sortedCards);
    } catch {
      if (requestId !== searchCardsRequestRef.current) return;
      setSearchSetCards([]);
    }
    if (requestId !== searchCardsRequestRef.current) return;
    setSearchLoadingCards(false);
  }

  function resetSearchViewForSourceChange() {
    searchSetsRequestRef.current += 1;
    searchCardsRequestRef.current += 1;
    setSelectedSearchSet('');
    setSearchSets([]);
    setSearchSetsSource({ game: '', lang: '' });
    setSearchSetCards([]);
    setSearchSetQuery('');
    setSearchSetsPage(1);
    setSearchLoadingSets(false);
    setSearchLoadingCards(false);
    setSearchSwitchingGame(true);
  }

  function backToSetsFromCards() {
    searchCardsRequestRef.current += 1;
    setSelectedSearchSet('');
    setSearchSetCards([]);
    setSearchSetQuery('');
    setSearchLoadingCards(false);

    // Always refresh set list after leaving card view to avoid stale set data.
    setSearchSets([]);
    setSearchSetsSource({ game: '', lang: '' });
    loadSearchSets(searchGame, searchSetLanguage);
  }

  function handleSearchSetsPageChange(nextPage) {
    setSearchSetsPage(Math.max(1, Number(nextPage) || 1));
  }

  // ── Effects ──

   // Reset card-view and filter when game/language changes
  useEffect(() => {
    searchCardsRequestRef.current += 1;
    setSelectedSearchSet('');
    setSearchSetCards([]);
    setSearchSetQuery('');
    setSearchSetsPage(1);
    setSearchLoadingCards(false);
    setSearchSetFilter('');
    setSetTypeFilter('all');
    if (searchGame !== 'One Piece') {
      setOnePieceSetCategory('sets');
    }
  }, [searchGame, searchSetLanguage]);

  // A newly opened set starts with no rarity or type filter, like its card filter text.
  useEffect(() => {
    setCardRarityFilter('');
    setCardTypeFilter('');
  }, [selectedSearchSet]);

  // Load sets when game/language changes only - filter is handled client-side
  // Guard: only fetch when the Search tab is actually visible to avoid
  // burning network on every page load with a full MTG set list download.
  useEffect(() => {
    if (!isActive) return;
    loadSearchSets(searchGame, searchSetLanguage);
  }, [searchGame, searchSetLanguage, isActive]);

  // Load cards when a set is selected (with guard)
  useEffect(() => {
    if (!selectedSearchSet) {
      setSearchSetCards([]);
      setSearchLoadingCards(false);
      lastSetParamsRef.current = '';   // ★ reset guard when leaving a set
      return;
    }

    const selectedSet = searchSets.find(set => set.id === selectedSearchSet);
    if (!selectedSet) return;

    const paramKey = JSON.stringify({
      selectedSearchSet,
      searchGame,
      searchSetLanguage,
    });

  if (lastSetParamsRef.current === paramKey) return;
    lastSetParamsRef.current = paramKey;

    if (loadingSetRef.current) return;
    loadingSetRef.current = true;
    setSearchSetQuery('');

    loadSearchSetCards(
      searchGame,
      selectedSet.code || selectedSearchSet,
      searchSetLanguage,
      selectedSet.name || ''
    ).finally(() => { loadingSetRef.current = false; });
  }, [selectedSearchSet, searchGame, searchSetLanguage, searchSets]);

  // 🔁 Local sort – no network call, instant cards re‑order
  useEffect(() => {
    if (!selectedSearchSet || !searchSetCards.length) return;

    const dir = cardsSortDir === 'desc' ? -1 : 1;
    const sorted = [...searchSetCards].sort((a, b) => {
      if (cardsSort === 'rarity') {
        const rarityDiff = rarityRank(searchGame, a.rarity) - rarityRank(searchGame, b.rarity);
        if (rarityDiff !== 0) return rarityDiff * dir;
        return String(a.rarity || '').localeCompare(String(b.rarity || '')) * dir;
      }
      if (cardsSort === 'number') {
        const aNum = parseInt(String(a.number || '').replace(/[^0-9]/g, ''), 10);
        const bNum = parseInt(String(b.number || '').replace(/[^0-9]/g, ''), 10);
        if (!Number.isNaN(aNum) && !Number.isNaN(bNum) && aNum !== bNum) return (aNum - bNum) * dir;
        return String(a.number || '').localeCompare(String(b.number || '')) * dir;
      }
      return String(a[cardsSort] || '').localeCompare(String(b[cardsSort] || '')) * dir;
    });

    setSearchSetCards(sorted);
  }, [cardsSort, cardsSortDir, selectedSearchSet, searchGame]);

  // ── Derived data (all memoized for stability) ──

  const filteredSearchSets = useMemo(() =>
    searchSets.filter(set => {
      if (searchGame === 'One Piece') {
        const setCategory = getOnePieceSetCategory(set);
        if (setCategory !== onePieceSetCategory) return false;
      } else if (setTypeFilter !== 'all' && (set.setType || 'other') !== setTypeFilter) {
        return false;
      }
      const q = searchSetFilter.toLowerCase();
      return !q
        || String(set.name || '').toLowerCase().includes(q)
        || String(set.englishName || '').toLowerCase().includes(q)
        || String(set.code || '').toLowerCase().includes(q);
    }),
    [searchSets, searchSetFilter, searchGame, onePieceSetCategory, setTypeFilter]
  );

  // Set types present in this game's sets, in a fixed order. Empty when the sets carry none.
  const availableSetTypes = useMemo(() => {
    if (searchGame === 'One Piece' || !searchSets.some(set => set.setType)) return [];
    const present = new Set(searchSets.map(set => set.setType || 'other'));
    return SET_TYPE_ORDER.filter(type => present.has(type));
  }, [searchSets, searchGame]);

  const sortedSearchSets = useMemo(() => {
    const sorted = [...filteredSearchSets];
    const sortMode = searchSetsSort;

    // Name A‑Z
    if (sortMode === 'name_asc') {
      sorted.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    }
    // Name Z‑A
    else if (sortMode === 'name_desc') {
      sorted.sort((a, b) => (b.name || '').localeCompare(a.name || ''));
    }
    // Newest / Oldest (by release date)
    else if (sortMode === 'newest' || sortMode === 'oldest') {
      sorted.sort((a, b) => {
        const aTs = Number.isFinite(Date.parse(String(a?.releaseDate || ''))) ? Date.parse(String(a?.releaseDate || '')) : null;
        const bTs = Number.isFinite(Date.parse(String(b?.releaseDate || ''))) ? Date.parse(String(b?.releaseDate || '')) : null;
        if (aTs !== null && bTs !== null && aTs !== bTs) {
          return sortMode === 'newest' ? bTs - aTs : aTs - bTs;
        }
        if (aTs !== null && bTs === null) return -1;
        if (aTs === null && bTs !== null) return 1;
        return (a.name || '').localeCompare(b.name || '');
      });
    }
    // Fallback (should not happen)
    else {
      sorted.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    }

    return sorted;
  }, [filteredSearchSets, searchSetsSort]);

  // Reset set-page when filters change
  useEffect(() => {
    setSearchSetsPage(1);
  }, [searchSetFilter, searchGame, searchSetLanguage, searchSetsSort, onePieceSetCategory, setTypeFilter]);

  const searchSetsAreCurrent =
    searchSetsSource.game === searchGame && searchSetsSource.lang === searchSetLanguage;

  const selectedSearchSetObj = useMemo(
    () => searchSets.find(set => set.id === selectedSearchSet),
    [searchSets, selectedSearchSet]
  );

  const collectionCardsForGame = useMemo(
    () => cards.filter(card => card.game === searchGame && !isWishlistCard(card)),
    [cards, searchGame, isWishlistCard]
  );

  const ownedSetCounts = useMemo(() => {
    const byCode = new Map();
    const byName = new Map();
    for (const card of collectionCardsForGame) {
      const codeKey = String(card.setCode || '').trim().toLowerCase();
      const nameKey = String(card.set || '').trim().toLowerCase();
      if (codeKey) byCode.set(codeKey, (byCode.get(codeKey) || 0) + 1);
      if (nameKey) byName.set(nameKey, (byName.get(nameKey) || 0) + 1);
    }
    return { byCode, byName };
  }, [collectionCardsForGame]);

  const getOwnedCountForSet = useCallback((set) => {
    const codeKey = String(set?.code || set?.id || '').trim().toLowerCase();
    const nameKey = String(set?.name || '').trim().toLowerCase();
    if (codeKey && ownedSetCounts.byCode.has(codeKey)) return ownedSetCounts.byCode.get(codeKey) || 0;
    if (nameKey && ownedSetCounts.byName.has(nameKey)) return ownedSetCounts.byName.get(nameKey) || 0;
    return 0;
  }, [ownedSetCounts]);

  // ⭐ The key fix: filteredSearchCards keeps the same reference unless data or query changes
  const filteredSearchCards = useMemo(() => {
    const q = searchSetQuery.toLowerCase();
    if (!q && !cardRarityFilter && !cardTypeFilter) return searchSetCards; // no filter → stable reference
    return searchSetCards.filter(card => {
      if (cardRarityFilter && cardRarityName(card) !== cardRarityFilter) return false;
      if (cardTypeFilter && String(card?.primaryType || '') !== cardTypeFilter) return false;
      if (!q) return true;
      const name = String(card?.name || '').toLowerCase();
      const set = String(card?.set || '').toLowerCase();
      return name.includes(q) || set.includes(q);
    });
  }, [searchSetCards, searchSetQuery, cardRarityFilter, cardTypeFilter]);

  // Filter choices come from the cards in the open set: rarities by rank, types by name.
  const cardRarityOptions = useMemo(() => {
    const byName = new Map();
    for (const card of searchSetCards) {
      const name = cardRarityName(card);
      if (!name || byName.has(name)) continue;
      byName.set(name, Number(card.rarityRank) || rarityRank(searchGame, card.rarity) * 10);
    }
    return [...byName.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([name]) => name);
  }, [searchSetCards, searchGame]);

  const cardTypeOptions = useMemo(() => {
    const types = new Set(searchSetCards.map(card => String(card?.primaryType || '')).filter(Boolean));
    return [...types].sort((a, b) => a.localeCompare(b));
  }, [searchSetCards]);

  const SEARCH_SETS_PER_PAGE = 24;
  const totalSearchSetPages = Math.max(1, Math.ceil(sortedSearchSets.length / SEARCH_SETS_PER_PAGE));
  const safeSearchSetsPage = Math.min(searchSetsPage, totalSearchSetPages);
  const paginatedSearchSets = sortedSearchSets.slice(
    (safeSearchSetsPage - 1) * SEARCH_SETS_PER_PAGE,
    safeSearchSetsPage * SEARCH_SETS_PER_PAGE
  );

  return {
    searchGame,
    setSearchGame,
    searchSetLanguage,
    setSearchSetLanguage,
    onePieceSetCategory,
    setOnePieceSetCategory,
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
    setTypeFilter,
    setSetTypeFilter,
    availableSetTypes,
    cardRarityFilter,
    setCardRarityFilter,
    cardTypeFilter,
    setCardTypeFilter,
    cardRarityOptions,
    cardTypeOptions,
    cardsSort,
    setCardsSort,
    cardsSortDir,
    setCardsSortDir,
    searchSwitchingGame,
    searchLoadingSets,
    searchSetsAreCurrent,
    searchLoadingCards,
    paginatedSearchSets,
    filteredSearchCards,
    safeSearchSetsPage,
    totalSearchSetPages,
    setSearchSetsPage,
    handleSearchSetsPageChange,
    searchCardsRequestRef,
    setSearchSetCards,
    setSearchLoadingCards,
    resetSearchViewForSourceChange,
    getOwnedCountForSet,
    backToSetsFromCards,
  };
}