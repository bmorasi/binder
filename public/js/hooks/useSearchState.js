function useSearchState({ cards, isWishlistCard }) {
  const [searchGame, setSearchGame] = useState('MTG');
  const [searchSetLanguage, setSearchSetLanguage] = useState('EN');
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
  const [validCardBinderUrls, setValidCardBinderUrls] = useState(new Set());
  const searchSetsRequestRef = useRef(0);
  const searchCardsRequestRef = useRef(0);

  async function loadSearchSets(game, lang, options = {}) {
    const { resetSetFilter = true } = options;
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
      const sets = await API.getSets(game, lang);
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
      console.log('[set-cards] response JSON', {
        game,
        setCode,
        setName,
        lang,
        payload: cards,
      });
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

  function getCardBinderUrl(game, setCode, setName) {
    if (!setName) return null;
    const slug = String(setName || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const gamePrefix = {
      MTG: 'magic-the-gathering',
        'Pokémon': 'pokemon',
      'Yu-Gi-Oh!': 'yugioh',
      Lorcana: 'lorcana',
      'One Piece': 'one-piece',
      Riftbound: 'riftbound',
    }[game];

    if (!gamePrefix) return null;
    if (game === 'One Piece') {
      return `https://card-binder.com/products/${gamePrefix}-${setCode}-${slug}-booster-pack`;
    }
    return `https://card-binder.com/products/${gamePrefix}-${slug}-booster-pack`;
  }

  useEffect(() => {
    if (!selectedSearchSet) return;
    const selectedSet = searchSets.find(set => set.id === selectedSearchSet);
    loadSearchSetCards(searchGame, selectedSet?.code || selectedSearchSet, searchSetLanguage, selectedSet?.name || '');
  }, [cardsSort, cardsSortDir]);

  useEffect(() => {
    // Always reset card-view state when source game/language changes.
    searchCardsRequestRef.current += 1;
    setSelectedSearchSet('');
    setSearchSetCards([]);
    setSearchSetQuery('');
    setSearchSetsPage(1);
    setSearchLoadingCards(false);
  }, [searchGame, searchSetLanguage]);

  useEffect(() => {
    loadSearchSets(searchGame, searchSetLanguage);
  }, [searchGame, searchSetLanguage]);

  useEffect(() => {
    setSearchSetQuery('');
    if (!selectedSearchSet) {
      setSearchSetCards([]);
      setSearchLoadingCards(false);
      return;
    }
    const selectedSet = searchSets.find(set => set.id === selectedSearchSet);
    loadSearchSetCards(searchGame, selectedSet?.code || selectedSearchSet, searchSetLanguage, selectedSet?.name || '');
  }, [selectedSearchSet]);

  useEffect(() => {
    if (!selectedSearchSet) return;
    const selectedSet = searchSets.find(set => set.id === selectedSearchSet);
    if (!selectedSet) return;
    const buyUrl = getCardBinderUrl(searchGame, selectedSet.code || selectedSet.id, selectedSet.name);
    if (!buyUrl) return;
    if (validCardBinderUrls.has(buyUrl)) return;

    const checkUrl = async () => {
      try {
        const res = await fetch(buyUrl, { method: 'HEAD', mode: 'no-cors' });
        if (res.ok || res.status === 0) {
          setValidCardBinderUrls(p => new Set([...p, buyUrl]));
        }
      } catch {
        // URL is invalid or unreachable
      }
    };
    checkUrl();
  }, [selectedSearchSet, searchGame, searchSets, validCardBinderUrls]);

  const filteredSearchSets = searchSets.filter(set => {
    const q = searchSetFilter.toLowerCase();
    return !q
      || String(set.name || '').toLowerCase().includes(q)
      || String(set.code || '').toLowerCase().includes(q);
  });

  const sortedSearchSets = [...filteredSearchSets].sort((a, b) => {
    const aTs = Number.isFinite(Date.parse(String(a?.releaseDate || ''))) ? Date.parse(String(a?.releaseDate || '')) : null;
    const bTs = Number.isFinite(Date.parse(String(b?.releaseDate || ''))) ? Date.parse(String(b?.releaseDate || '')) : null;

    if (aTs !== null && bTs !== null && aTs !== bTs) {
      return searchSetsSort === 'oldest' ? aTs - bTs : bTs - aTs;
    }
    if (aTs !== null && bTs === null) return -1;
    if (aTs === null && bTs !== null) return 1;
    return String(a?.name || '').localeCompare(String(b?.name || ''));
  });

  useEffect(() => {
    setSearchSetsPage(1);
  }, [searchSetFilter, searchGame, searchSetLanguage, searchSetsSort]);

  const searchSetsAreCurrent =
    searchSetsSource.game === searchGame && searchSetsSource.lang === searchSetLanguage;

  const selectedSearchSetObj = searchSets.find(set => set.id === selectedSearchSet);

  const collectionCardsForGame = cards.filter(card => card.game === searchGame && !isWishlistCard(card));
  const ownedSetCounts = collectionCardsForGame.reduce((acc, card) => {
    const codeKey = String(card.setCode || '').trim().toLowerCase();
    const nameKey = String(card.set || '').trim().toLowerCase();
    if (codeKey) acc.byCode.set(codeKey, (acc.byCode.get(codeKey) || 0) + 1);
    if (nameKey) acc.byName.set(nameKey, (acc.byName.get(nameKey) || 0) + 1);
    return acc;
  }, { byCode: new Map(), byName: new Map() });

  function getOwnedCountForSet(set) {
    const codeKey = String(set?.code || set?.id || '').trim().toLowerCase();
    const nameKey = String(set?.name || '').trim().toLowerCase();
    if (codeKey && ownedSetCounts.byCode.has(codeKey)) return ownedSetCounts.byCode.get(codeKey) || 0;
    if (nameKey && ownedSetCounts.byName.has(nameKey)) return ownedSetCounts.byName.get(nameKey) || 0;
    return 0;
  }

  const filteredSearchCards = searchSetCards.filter(card => {
    const q = searchSetQuery.toLowerCase();
    const name = String(card?.name || '').toLowerCase();
    const set = String(card?.set || '').toLowerCase();
    return !q || name.includes(q) || set.includes(q);
  });

  const SEARCH_SETS_PER_PAGE = 24;
  const totalSearchSetPages = Math.max(1, Math.ceil(sortedSearchSets.length / SEARCH_SETS_PER_PAGE));
  const safeSearchSetsPage = Math.min(searchSetsPage, totalSearchSetPages);
  const paginatedSearchSets = sortedSearchSets.slice((safeSearchSetsPage - 1) * SEARCH_SETS_PER_PAGE, safeSearchSetsPage * SEARCH_SETS_PER_PAGE);

  return {
    searchGame,
    setSearchGame,
    searchSetLanguage,
    setSearchSetLanguage,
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
    paginatedSearchSets,
    filteredSearchCards,
    safeSearchSetsPage,
    totalSearchSetPages,
    setSearchSetsPage,
    handleSearchSetsPageChange,
    validCardBinderUrls,
    getCardBinderUrl,
    searchCardsRequestRef,
    setSearchSetCards,
    setSearchLoadingCards,
    resetSearchViewForSourceChange,
    getOwnedCountForSet,
    backToSetsFromCards,
  };
}
