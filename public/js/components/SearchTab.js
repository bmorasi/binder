// ────────────────────────────────────────────────────────────────────────────
// SearchTab.js – Full updated version with Pokédex grid mode for Pokémon
// ────────────────────────────────────────────────────────────────────────────

const POKEMON_LIST_CACHE_KEY = 'mimix.pokedex.list';
const POKEMON_LIST_TTL = 86400000; // 24 hours

async function fetchPokedexList() {
  const cached = (() => {
    try {
      const data = JSON.parse(localStorage.getItem(POKEMON_LIST_CACHE_KEY) || 'null');
      if (data && Array.isArray(data.list) && data.list.length && data.list[0]?.id && data.list[0]?.name) {
        if (Date.now() - data.fetchedAt < POKEMON_LIST_TTL) return data.list;
      }
    } catch {}
    return null;
  })();
  if (cached) return cached;

  try {
    const res = await fetch('https://pokeapi.co/api/v2/pokemon?limit=2000');
    const json = await res.json();
    
    const regionalSuffixes = ['alola', 'galar', 'hisui', 'paldea'];
    const excludeContains = ['mega', 'gigantamax', 'primal', 'origin', 'therian', 'eternal', 'totem', 'battle', 'dynamax'];
    
    const bases = [];
    const regionals = [];
    
    for (const p of json.results) {
      const name = p.name;
      if (excludeContains.some(bad => name.includes(bad))) continue;
      
      const id = parseInt(p.url.split('/').filter(Boolean).pop(), 10);
      
      if (!name.includes('-')) {
        const displayName = name.charAt(0).toUpperCase() + name.slice(1);
        bases.push({ id, displayName, baseName: name });
      } else {
        const [base, suffix] = name.split('-');
        if (regionalSuffixes.includes(suffix)) {
          const regionMap = {
            'alola': 'Alolan',
            'galar': 'Galarian',
            'hisui': 'Hisuian',
            'paldea': 'Paldean'
          };
          const region = regionMap[suffix];
          const baseCap = base.charAt(0).toUpperCase() + base.slice(1);
          const displayName = `${region} ${baseCap}`;
          regionals.push({ id, displayName, baseName: base, region });
        }
      }
    }
    
    // Sort bases by Pokédex ID (ascending)
    bases.sort((a, b) => a.id - b.id);
    
    // Regionals already sorted by base name then region
    regionals.sort((a, b) => {
      if (a.baseName !== b.baseName) return a.baseName.localeCompare(b.baseName);
      return a.region.localeCompare(b.region);
    });
    
    const finalList = [];
    const usedBases = new Set();
    for (const base of bases) {
      finalList.push({ id: base.id, name: base.displayName });
      usedBases.add(base.baseName);
      const matchingRegionals = regionals.filter(r => r.baseName === base.baseName);
      for (const reg of matchingRegionals) {
        finalList.push({ id: reg.id, name: reg.displayName });
      }
    }
    for (const reg of regionals) {
      if (!usedBases.has(reg.baseName)) {
        finalList.push({ id: reg.id, name: reg.displayName });
      }
    }
    
    // Deduplicate by name
    const unique = new Map();
    for (const item of finalList) {
      if (!unique.has(item.name) || item.id < unique.get(item.name).id) {
        unique.set(item.name, item);
      }
    }
    const uniqueList = Array.from(unique.values());
    
    localStorage.setItem(POKEMON_LIST_CACHE_KEY, JSON.stringify({ list: uniqueList, fetchedAt: Date.now() }));
    return uniqueList;
  } catch (err) {
    console.error('Failed to fetch Pokédex list:', err);
    return [];
  }
}

function PokemonImage({ id, name, isOwned }) {
  const [src, setSrc] = React.useState(null);
  const [error, setError] = React.useState(false);

  React.useEffect(() => {
    if (error) return;
    const img = new Image();
    const officialArt = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;
    img.onload = () => setSrc(officialArt);
    img.onerror = () => setError(true);
    img.src = officialArt;
  }, [id, error]);

  if (error) return <div className="pokemon-picker-fallback">🐾</div>;
  if (!src) return <div className="pokemon-picker-fallback" style={{ fontSize: '24px', color: 'var(--text2)' }}>⋯</div>;

  return (
    <img
      src={src}
      alt={name}
      className={!isOwned ? "pokemon-image-silhouette" : ""}
      style={{ width: '64px', height: '64px', objectFit: 'contain' }}
    />
  );
}

function SearchTab({
  searchGame,
  setSearchGame,
  searchSetLanguage,
  setSearchSetLanguage,
  onePieceSetCategory,
  setOnePieceSetCategory,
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
  setTypeFilter,
  setSetTypeFilter,
  availableSetTypes = [],
  cardRarityFilter,
  setCardRarityFilter,
  cardTypeFilter,
  setCardTypeFilter,
  cardRarityOptions = [],
  cardTypeOptions = [],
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
  ownedPokemonSet,
}) {
  const ONE_PIECE_DECK_COLORS = ['RED', 'BLUE', 'GREEN', 'PURPLE', 'BLACK', 'YELLOW'];

  function normalizeOnePieceDeckColor(value = '') {
    const compact = String(value || '').trim().toUpperCase();
    return ONE_PIECE_DECK_COLORS.includes(compact) ? compact : '';
  }

  function extractOnePieceDeckColorsFromText(value = '') {
    const text = String(value || '').toUpperCase();
    if (!text) return [];
    const found = new Set();
    for (const token of ONE_PIECE_DECK_COLORS) {
      if (new RegExp(`\\b${token}\\b`, 'i').test(text)) found.add(token);
    }
    return ONE_PIECE_DECK_COLORS.filter((token) => found.has(token));
  }

  function extractOnePieceDeckColorsFromCards(cards = []) {
    if (!Array.isArray(cards) || !cards.length) return [];

    const isLeaderCard = (card = {}) => /\bleader\b/i.test(String(card?.typeLine || card?.card_type || ''));
    const collectColors = (rows = []) => {
      const found = new Set();
      for (const card of rows) {
        // Split on spaces or slashes to handle multi-color strings like "Purple Black" or "PURPLE/BLACK"
        for (const token of String(card?.color || '').split(/[\s/]+/)) {
          const c = normalizeOnePieceDeckColor(token);
          if (c) found.add(c);
        }

        const rawColors = Array.isArray(card?.colors) ? card.colors : [];
        for (const candidate of rawColors) {
          const normalized = normalizeOnePieceDeckColor(candidate);
          if (normalized) found.add(normalized);
        }
      }
      return ONE_PIECE_DECK_COLORS.filter((token) => found.has(token));
    };

    // Primary rule: infer deck color(s) from Leader cards.
    const leaderCards = cards.filter(isLeaderCard);
    const leaderColors = collectColors(leaderCards);
    if (leaderColors.length) return leaderColors;

    // Fallback: if leader metadata is missing, use any card colors we have.
    return collectColors(cards);
  }

  function formatOnePieceDeckColorSubtitle(colors = []) {
    const normalized = Array.isArray(colors)
      ? ONE_PIECE_DECK_COLORS.filter((token) => colors.includes(token))
      : [];
    return normalized.length ? normalized.join(' / ') : '';
  }

  function getOnePieceDeckColorClass(color = '') {
    const normalized = normalizeOnePieceDeckColor(color);
    return normalized ? `set-picker-color-pill is-${normalized.toLowerCase()}` : 'set-picker-color-pill';
  }

  function stripOnePieceDeckColorsFromTitle(value = '', colors = []) {
    const title = String(value || '').trim();
    const normalizedColors = Array.isArray(colors)
      ? ONE_PIECE_DECK_COLORS.filter((token) => colors.includes(token))
      : [];
    if (!title || !normalizedColors.length) return title;

    const escapedColors = normalizedColors.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const colorSequencePattern = `(?:${escapedColors.join('|')})(?:\\s*(?:/)\\s*(?:${escapedColors.join('|')}))*`;

    if (title.includes(':')) {
      const [prefix, ...rest] = title.split(':');
      const suffix = rest.join(':').trim();
      const cleanedSuffix = suffix
        .replace(new RegExp(`^${colorSequencePattern}\\s+`, 'i'), '')
        .trim();
      if (cleanedSuffix) return `${prefix.trim()}: ${cleanedSuffix}`;
    }

    return title
      .replace(new RegExp(`\\b${colorSequencePattern}\\b`, 'i'), '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  const TCG_PICKER_LOGOS = {
    MTG: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ad/Magic_the_Gathering_2017.svg/1920px-Magic_the_Gathering_2017.svg.png',
    'Pokémon': 'https://upload.wikimedia.org/wikipedia/commons/9/98/International_Pok%C3%A9mon_logo.svg',
    Lorcana: 'https://upload.wikimedia.org/wikipedia/en/0/08/Disney_Lorcana_Logo.png',
    'One Piece': 'https://upload.wikimedia.org/wikipedia/en/c/c2/One_Piece_Card_Game_logo.webp',
    Riftbound: 'https://upload.wikimedia.org/wikipedia/en/2/2c/Riftbound_League_of_Legends_Trading_Card_Game_cover.png',
  };

  // ── Global search state ──
  const [globalSearchQuery, setGlobalSearchQuery] = React.useState('');
  const [globalSearchGame, setGlobalSearchGame] = React.useState('All');
  const [globalSearchLoading, setGlobalSearchLoading] = React.useState(false);
  const [globalSearchError, setGlobalSearchError] = React.useState('');
  const [globalSearchResults, setGlobalSearchResults] = React.useState([]);
  const [globalSearchTotal, setGlobalSearchTotal] = React.useState(0);
  const [globalSearchHasMore, setGlobalSearchHasMore] = React.useState(false);
  const [globalSearchLoadingMore, setGlobalSearchLoadingMore] = React.useState(false);
  const [globalSearchViewOpen, setGlobalSearchViewOpen] = React.useState(false);
  const [selectedSearchGame, setSelectedSearchGame] = React.useState('');
  const [cardAutoCompleteQuery, setCardAutoCompleteQuery] = React.useState('');
  const [cardAutoCompleteOpen, setCardAutoCompleteOpen] = React.useState(false);
  const [cardSuggestions, setCardSuggestions] = React.useState([]);
  const [cardSuggestionsLoading, setCardSuggestionsLoading] = React.useState(false);
  const [setAutoCompleteOpen, setSetAutoCompleteOpen] = React.useState(false);
  const [setViewAutoCompleteOpen, setSetViewAutoCompleteOpen] = React.useState(false);
  const [pokemonFilterText, setPokemonFilterText] = React.useState('');
  const [starterDeckColorsBySetId, setStarterDeckColorsBySetId] = React.useState({});

  // ── Pokédex mode state ──────────────────────────────────────────
  const [pokedexMode, setPokedexMode] = React.useState(false);
  const [pokedexOptions, setPokedexOptions] = React.useState([]);
  const [pokedexLoading, setPokedexLoading] = React.useState(false);
  const [selectedPokemon, setSelectedPokemon] = React.useState('');

  function isOnePieceStarterSet(set = {}) {
    const code = String(set?.code || set?.id || '').trim().toUpperCase();
    const name = String(set?.name || set?.englishName || '').trim().toLowerCase();
    if (/^ST-?\d{1,3}$/i.test(code)) return true;
    if (name.includes('starter deck')) return true;
    return false;
  }

  // ── Refs for cancelling requests ────────────────────────────────
  const globalSearchInFlightRef = React.useRef(false);
  const globalSearchAbortRef = React.useRef(null);
  const globalSearchRequestIdRef = React.useRef(0);
  const cardSuggestAbortRef = React.useRef(null);
  const cardSuggestCacheRef = React.useRef(new Map());
  const cardSuggestPrefetchInFlightRef = React.useRef(new Set());
  const cardSuggestRequestIdRef = React.useRef(0);
  const lastCardSuggestRef = React.useRef({ q: '', results: [] });
  const starterDeckColorFetchRef = React.useRef(new Set());

  const globalSearchResultsRef = React.useRef(globalSearchResults);
  const fetchingRemainingRef = React.useRef(false);
  const fetchRemainingAbortRef = React.useRef(null);
  const fetchRemainingRequestIdRef = React.useRef(0);
  const globalSearchHasMoreRef = React.useRef(false);
  const globalSearchLoadingRef = React.useRef(false);

  // Keep refs in sync with state
  React.useEffect(() => { globalSearchResultsRef.current = globalSearchResults; }, [globalSearchResults]);
  React.useEffect(() => { globalSearchHasMoreRef.current = globalSearchHasMore; }, [globalSearchHasMore]);
  React.useEffect(() => { globalSearchLoadingRef.current = globalSearchLoading; }, [globalSearchLoading]);

  // Cleanup on unmount
  React.useEffect(() => {
    return () => {
      if (globalSearchAbortRef.current) globalSearchAbortRef.current.abort();
      if (cardSuggestAbortRef.current) cardSuggestAbortRef.current.abort();
      if (fetchRemainingAbortRef.current) fetchRemainingAbortRef.current.abort();
      cardSuggestPrefetchInFlightRef.current.clear();
      setCardSuggestionsLoading(false);
      globalSearchInFlightRef.current = false;
      fetchingRemainingRef.current = false;
    };
  }, []);

  // Load Pokémon list when Pokédex mode is enabled
  React.useEffect(() => {
    if (!pokedexMode || pokedexOptions.length) return;
    setPokedexLoading(true);
    fetchPokedexList().then(list => {
      setPokedexOptions(list);
      setPokedexLoading(false);
    });
  }, [pokedexMode, pokedexOptions.length]);

  React.useEffect(() => {
    if (selectedSearchGame !== 'One Piece' || onePieceSetCategory !== 'starter-decks') return;

    const starterDecks = (Array.isArray(filteredSearchSets) ? filteredSearchSets : []).filter(isOnePieceStarterSet);
    if (!starterDecks.length) return;

    const immediateUpdates = {};
    const fetchTargets = [];

    for (const set of starterDecks) {
      const setKey = String(set?.id || set?.code || '').trim();
      if (!setKey) continue;

      if (starterDeckColorsBySetId[setKey]) continue;

      const fromName = extractOnePieceDeckColorsFromText(`${set?.name || ''} ${set?.englishName || ''}`);
      if (fromName.length) {
        immediateUpdates[setKey] = fromName;
        continue;
      }

      if (starterDeckColorFetchRef.current.has(setKey)) continue;
      starterDeckColorFetchRef.current.add(setKey);
      fetchTargets.push(set);
    }

    if (Object.keys(immediateUpdates).length) {
      setStarterDeckColorsBySetId((prev) => ({ ...prev, ...immediateUpdates }));
    }
    if (!fetchTargets.length) return;

    let cancelled = false;

    (async () => {
      const updates = {};
      await Promise.all(fetchTargets.map(async (set) => {
        const setKey = String(set?.id || set?.code || '').trim();
        try {
          const cards = await API.getSetCards('One Piece', set?.code || set?.id || '', searchSetLanguage, set?.name || '');
          const inferred = extractOnePieceDeckColorsFromCards(cards);
          if (inferred.length) updates[setKey] = inferred;
        } catch {
          // Best-effort inference only.
        }
      }));

      if (!cancelled && Object.keys(updates).length) {
        setStarterDeckColorsBySetId((prev) => ({ ...prev, ...updates }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedSearchGame, onePieceSetCategory, filteredSearchSets, searchSetLanguage]);

  // Debounce query -> autocomplete
  React.useEffect(() => {
    const q = globalSearchQuery.trim();
    const id = setTimeout(() => setCardAutoCompleteQuery(q), 90);
    return () => clearTimeout(id);
  }, [globalSearchQuery]);

  // Initial query from outside (if any)
  React.useEffect(() => {
    if (!initialQuery) return;
    setGlobalSearchQuery(initialQuery);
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

  // ── Helper functions for autocomplete ──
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

  // Autocomplete effect
  React.useEffect(() => {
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

  // Set suggestions (computed values)
  const setSuggestions = (() => {
    const q = String(searchSetFilter || '').trim().toLowerCase();
    if (q.length < 1) return [];
    const source = (Array.isArray(searchSets) ? searchSets : []).filter((set) => {
      if (selectedSearchGame !== 'One Piece') return true;
      const isStarter = isOnePieceStarterSet(set);
      return onePieceSetCategory === 'starter-decks' ? isStarter : !isStarter;
    });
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

  const ownedCountsMap = React.useMemo(() => {
    const map = new Map();
    for (const set of filteredSearchSets || []) {
      map.set(set.id, getOwnedCountForSet(set));
    }
    return map;
  }, [filteredSearchSets, getOwnedCountForSet]);

  const ownedPokedexCount = React.useMemo(() => {
    if (!pokedexOptions.length) return { owned: 0, total: 0, percent: 0 };
    let owned = 0;
    for (const pokemon of pokedexOptions) {
      const normalizedName = pokemon.name.toLowerCase();
      if (ownedPokemonSet.has(normalizedName)) {
        owned++;
      }
    }
    const total = pokedexOptions.length;
    const percent = total > 0 ? (owned / total) * 100 : 0;
    return { owned, total, percent };
  }, [pokedexOptions, ownedPokemonSet]);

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

  // ── Global search functions ──
  async function runGlobalCardSearch() {
    if (globalSearchInFlightRef.current) return;

    const q = globalSearchQuery.trim();
    if (!q) {
      setGlobalSearchError('Enter a card name, set name, or both.');
      setGlobalSearchResults([]);
      return;
    }

    if (globalSearchAbortRef.current) globalSearchAbortRef.current.abort();
    if (fetchRemainingAbortRef.current) fetchRemainingAbortRef.current.abort();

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
    if (fetchRemainingAbortRef.current) {
      fetchRemainingAbortRef.current.abort();
    }
    globalSearchInFlightRef.current = false;
    fetchingRemainingRef.current = false;
    setGlobalSearchQuery('');
    setGlobalSearchError('');
    setGlobalSearchResults([]);
    setGlobalSearchTotal(0);
    setGlobalSearchHasMore(false);
    setGlobalSearchLoadingMore(false);
    setGlobalSearchViewOpen(false);
    setGlobalSearchLoading(false);
  }

  async function loadMoreGlobalSearchResults() {
    if (
      globalSearchLoading ||
      globalSearchLoadingMore ||
      !globalSearchHasMore ||
      fetchingRemainingRef.current
    ) return;

    const q = globalSearchQuery.trim();
    if (!q) return;
    const offset = globalSearchResults.length;
    const reqId = globalSearchRequestIdRef.current;
    setGlobalSearchLoadingMore(true);

    try {
      const allGames = globalSearchGame === 'All';
      const payload = await API.searchCardsPaged(q, allGames ? 'MTG' : globalSearchGame, allGames, {}, 120, offset);
      if (reqId !== globalSearchRequestIdRef.current) return;
      const next = Array.isArray(payload?.results) ? payload.results : [];

      if (!next.length) {
        setGlobalSearchHasMore(false);
        return;
      }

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

      setGlobalSearchHasMore(!!payload?.hasMore);
    } catch {
      // silently stop
    } finally {
      if (reqId === globalSearchRequestIdRef.current) setGlobalSearchLoadingMore(false);
    }
  }

  const loadMoreRef = React.useRef(loadMoreGlobalSearchResults);
  React.useEffect(() => { loadMoreRef.current = loadMoreGlobalSearchResults; });

  const stableLoadMore = React.useCallback(() => {
    if (loadMoreRef.current) loadMoreRef.current();
  }, []);

  async function fetchRemainingAndUpdateVariants() {
    if (!globalSearchHasMoreRef.current || globalSearchLoadingRef.current || !globalSearchQuery.trim()) return;
    if (fetchingRemainingRef.current) return;

    if (fetchRemainingAbortRef.current) fetchRemainingAbortRef.current.abort();

    const q = globalSearchQuery.trim();
    const allGames = globalSearchGame === 'All';
    const reqId = globalSearchRequestIdRef.current;
    const abortCtrl = new AbortController();
    fetchRemainingAbortRef.current = abortCtrl;
    fetchRemainingRequestIdRef.current = ++fetchRemainingRequestIdRef.current;
    fetchingRemainingRef.current = true;

    let accumulated = globalSearchResultsRef.current.slice();
    let offset = accumulated.length;
    let hasMore = true;

    while (hasMore) {
      if (abortCtrl.signal.aborted) break;
      if (reqId !== globalSearchRequestIdRef.current) break;
      try {
        const payload = await API.searchCardsPaged(q, allGames ? 'MTG' : globalSearchGame, allGames, { signal: abortCtrl.signal }, 120, offset);
        const next = Array.isArray(payload?.results) ? payload.results : [];
        if (next.length) {
          const seen = new Set(accumulated.map((c) => c.apiId || `${c.name}-${c.setCode}-${c.game}`));
          for (const card of next) {
            const key = card.apiId || `${card.name}-${card.setCode}-${card.game}`;
            if (!seen.has(key)) {
              seen.add(key);
              accumulated.push(card);
            }
          }
          setGlobalSearchResults(accumulated.slice());
          if (typeof onVariantsReady === 'function') {
            onVariantsReady(accumulated.slice());
          }
        }
        hasMore = !!payload?.hasMore;
        offset = accumulated.length;
      } catch {
        break;
      }
    }

    if (!abortCtrl.signal.aborted && reqId === globalSearchRequestIdRef.current) {
      setGlobalSearchHasMore(false);
    }

    fetchingRemainingRef.current = false;
    fetchRemainingAbortRef.current = null;
  }

  const handleCardPreview = React.useCallback((card) => {
    if (typeof onPreviewCard === 'function') {
      onPreviewCard(card, globalSearchResultsRef.current);
    }
    fetchRemainingAndUpdateVariants();
  }, [onPreviewCard, globalSearchQuery, globalSearchGame]);

  // ── Set view helpers ──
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
    setOnePieceSetCategory('sets');
    setPokedexMode(false);
    setSelectedPokemon('');
    setGlobalSearchViewOpen(false);
  }

  function handleBackToTcgPicker() {
    setSelectedSearchSet('');
    setSelectedSearchGame('');
    setSearchSetFilter('');
    setSearchSetQuery('');
    setSetAutoCompleteOpen(false);
    setPokedexMode(false);
    setSelectedPokemon('');
    setGlobalSearchViewOpen(false);
  }

  function handleSetSuggestionSelect(set) {
    if (!set) return;
    setSearchSetFilter(String(set?.name || ''));
    setSetAutoCompleteOpen(false);
    setSelectedSearchSet(set.id);
  }

  function handleCardSuggestionSelect(card, querySetter, closeSetter) {
    if (!card) return;
    if (typeof querySetter === 'function') querySetter(String(card?.name || ''));
    if (typeof closeSetter === 'function') closeSetter(false);
    if (typeof onPreviewCard === 'function') onPreviewCard(card);
  }

  // ── Pokédex functions ──
  function searchPokemonCards(name) {
    if (!name) return;
    setSelectedPokemon(name);
    setGlobalSearchQuery(name);
    setGlobalSearchGame('Pokémon');
    setSelectedSearchSet('');
    setGlobalSearchViewOpen(true);
    runGlobalCardSearch();
  }

  function clearPokedexSelection() {
    setSelectedPokemon('');
    setGlobalSearchViewOpen(false);
    setGlobalSearchResults([]);
    setGlobalSearchQuery('');
  }

  async function fetchPokemonCards(name) {
    if (!name) return;
    
    const requestId = ++globalSearchRequestIdRef.current;
    const controller = new AbortController();
    if (globalSearchAbortRef.current) globalSearchAbortRef.current.abort();
    globalSearchAbortRef.current = controller;
    
    setGlobalSearchLoading(true);
    setGlobalSearchError('');
    
    try {
      const { results, total, hasMore } = await API.searchCardsPaged(
        name,
        'Pokémon',
        false,
        { signal: controller.signal },
        120,
        0
      );
      if (requestId !== globalSearchRequestIdRef.current) return;
      const nextResults = Array.isArray(results) ? results : [];
      setGlobalSearchResults(nextResults);
      setGlobalSearchTotal(Number(total) || nextResults.length);
      setGlobalSearchHasMore(!!hasMore);
      if (!nextResults.length) {
        setGlobalSearchError(`No cards found for ${name}.`);
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (requestId === globalSearchRequestIdRef.current) {
        setGlobalSearchError('Failed to load cards.');
        setGlobalSearchResults([]);
      }
    } finally {
      if (requestId === globalSearchRequestIdRef.current) {
        setGlobalSearchLoading(false);
      }
    }
  }

  // ── Render ──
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
                  placeholder="Search cards or sets, e.g. Charizard Base Set"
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
                          onEdit={handleCardPreview}
                          onPreview={handleCardPreview}
                        />
                      ))}
                    </div>
                    {globalSearchHasMore ? (
                      <SearchLoadMoreSentinel onVisible={stableLoadMore} loading={globalSearchLoadingMore} />
                    ) : null}
                  </>
                ) : (
                  <div className="empty"><div className="empty-icon">♣</div><h3>No cards found</h3><p>Try card name + set name for a tighter match.</p></div>
                )}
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
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="name_asc">Name A–Z</option>
                    <option value="name_desc">Name Z–A</option>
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
                      placeholder="Filter by set name or code…"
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

                {selectedSearchGame === 'One Piece' ? (
                  <label className="search-inline-filter search-inline-filter-wide">
                    <span>One Piece View</span>
                    <div className="search-set-type-toggle" role="group" aria-label="One Piece set type filter">
                      <button
                        type="button"
                        className={`search-set-type-btn${onePieceSetCategory === 'sets' ? ' is-active' : ''}`}
                        onClick={() => setOnePieceSetCategory('sets')}
                      >
                        Sets
                      </button>
                      <button
                        type="button"
                        className={`search-set-type-btn${onePieceSetCategory === 'starter-decks' ? ' is-active' : ''}`}
                        onClick={() => setOnePieceSetCategory('starter-decks')}
                      >
                        Starter Decks
                      </button>
                    </div>
                  </label>
                ) : availableSetTypes.length > 1 ? (
                  <label className="search-inline-filter search-inline-filter-wide">
                    <span>Set Type</span>
                    <div className="search-set-type-toggle" role="group" aria-label="Set type filter">
                      {['all', ...availableSetTypes].map(type => (
                        <button
                          key={`set-type-${type}`}
                          type="button"
                          className={`search-set-type-btn${setTypeFilter === type ? ' is-active' : ''}`}
                          aria-pressed={setTypeFilter === type}
                          onClick={() => setSetTypeFilter(type)}
                        >
                          {SET_TYPE_LABELS[type] || type}
                        </button>
                      ))}
                    </div>
                  </label>
                ) : null}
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
                  <div className="search-view-title">{selectedSearchGame} {!pokedexMode ? 'sets' : 'Pokédex'}</div>

                  {/* Filter input inside toolbar (only in Pokédex mode when no Pokémon selected) */}
                  {selectedSearchGame === 'Pokémon' && pokedexMode && !selectedPokemon && (
                    <div className="search-wrap" style={{ marginLeft: 'auto', marginRight: 8 }}>
                      <input
                        className="search-input"
                        value={pokemonFilterText}
                        onChange={e => setPokemonFilterText(e.target.value)}
                        placeholder="Filter Pokémon…"
                        style={{ width: 180 }}
                      />
                    </div>
                  )}

                  {selectedSearchGame === 'Pokémon' && (
                    <button
                      className="add-btn"
                      type="button"
                      onClick={() => {
                        setPokedexMode(!pokedexMode);
                        setSelectedPokemon('');
                        setPokemonFilterText('');
                        setGlobalSearchViewOpen(false);
                        setGlobalSearchResults([]);
                      }}
                      style={{ marginLeft: (selectedSearchGame === 'Pokémon' && pokedexMode && !selectedPokemon) ? 0 : 'auto' }}
                    >
                      {pokedexMode ? '← Browse Sets' : 'Pokédex Search'}
                    </button>
                  )}
                </div>

                {!pokedexMode ? (
                  searchSwitchingGame || searchLoadingSets || !searchSetsAreCurrent ? (
                    <div className="loading-ring" />
                  ) : filteredSearchSets.length === 0 ? (
                    <div className="empty"><div className="empty-icon">♣</div><h3>No sets found</h3><p>Try changing language or your set filter.</p></div>
                  ) : (
                    <div className="set-picker-grid">
                      {filteredSearchSets.map(set => (
                        (() => {
                          const setKey = String(set?.id || set?.code || '').trim();
                          const starterDeckColors = (selectedSearchGame === 'One Piece' && onePieceSetCategory === 'starter-decks')
                            ? (starterDeckColorsBySetId[setKey] || extractOnePieceDeckColorsFromText(`${set?.name || ''} ${set?.englishName || ''}`))
                            : [];
                          const starterDeckSubtitle = formatOnePieceDeckColorSubtitle(starterDeckColors);
                          const setTitle = (selectedSearchGame === 'One Piece' && onePieceSetCategory === 'starter-decks' && starterDeckSubtitle)
                            ? stripOnePieceDeckColorsFromTitle(set.name || set.englishName, starterDeckColors)
                            : (set.name || set.englishName);

                          return (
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
                            <div className="set-picker-title">{setTitle}</div>
                            {starterDeckSubtitle ? (
                              <div className="set-picker-subtitle set-picker-subtitle-row">
                                {starterDeckColors.map((color) => (
                                  <span key={`${setKey}-${color}`} className={getOnePieceDeckColorClass(color)}>
                                    {color}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                            {set.englishName && set.name !== set.englishName && (
                              <div className="set-picker-subtitle">{set.englishName}</div>
                            )}
                            <div className="set-picker-meta">{set.code || set.id || 'No code'}</div>
                            <div className="set-picker-meta">{set.releaseDate || 'Release date unknown'}</div>
                            <div className="set-picker-count">Owned: {ownedCountsMap.get(set.id) ?? 0}{set.totalCards ? ` / ${set.totalCards}` : ''}</div>
                          </div>
                        </button>
                          );
                        })()
                      ))}
                    </div>
                  )
                ) : (
                  // ── POKÉDEX MODE: searchable grid ──────────────────────────
                  <div style={{ marginTop: 16 }}>
                    {!selectedPokemon ? (
                      <>
                        {/* Completion indicator only (no filter input here) */}
                        <div className="pokedex-completion-wrap" style={{ marginBottom: 16 }}>
                          <div className="pokedex-completion-ring">
                            <svg viewBox="0 0 36 36" className="pokedex-completion-svg">
                              <path
                                className="pokedex-completion-bg"
                                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                fill="none"
                                stroke="var(--border)"
                                strokeWidth="3"
                              />
                              <path
                                className="pokedex-completion-fill"
                                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                fill="none"
                                stroke="var(--gold)"
                                strokeWidth="3"
                                strokeDasharray={`${ownedPokedexCount.percent}, 100`}
                                strokeLinecap="round"
                              />
                              <text x="18" y="20.5" className="pokedex-completion-text">
                                {Math.round(ownedPokedexCount.percent)}%
                              </text>
                            </svg>
                          </div>
                          <div className="pokedex-completion-stats">
                            <div className="pokedex-completion-label">Pokédex completion</div>
                            <div className="pokedex-completion-count">
                              {ownedPokedexCount.owned} / {ownedPokedexCount.total} species
                            </div>
                          </div>
                        </div>

                        {pokedexLoading && <div className="loading-ring" style={{ marginBottom: 16 }} />}

                        {!pokedexLoading && pokedexOptions.length > 0 && (
                          <div className="pokemon-picker-grid">
                            {pokedexOptions
                              .filter(item => item && item.name && item.name.toLowerCase().includes(pokemonFilterText.toLowerCase()))
                              .map(({ id, name }) => {
                                const isOwned = ownedPokemonSet.has(name.toLowerCase());
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    className="pokemon-picker-card"
                                    onClick={() => {
                                      setSelectedPokemon(name);
                                      setGlobalSearchLoading(true);
                                      setGlobalSearchResults([]);
                                      setGlobalSearchError('');
                                      fetchPokemonCards(name);
                                      setPokemonFilterText('');
                                    }}
                                  >
                                    <div className="pokemon-picker-thumb">
                                      <PokemonImage id={id} name={name} isOwned={isOwned} />
                                    </div>
                                    <div className="pokemon-picker-name">{name}</div>
                                    <div className="pokemon-picker-number">#{id.toString().padStart(3, '0')}</div>
                                  </button>
                                );
                              })}
                          </div>
                        )}
                        {!pokedexLoading && pokedexOptions.filter(item => item.name.toLowerCase().includes(pokemonFilterText.toLowerCase())).length === 0 && (
                          <div className="empty"><div className="empty-icon">🐾</div><h3>No Pokémon found</h3><p>Try a different name.</p></div>
                        )}
                      </>
                    ) : (
                      // Show cards for selected Pokémon
                      <>
                        <div className="toolbar" style={{ alignItems: 'center', marginBottom: 10 }}>
                          <button
                            className="btn-cancel"
                            type="button"
                            onClick={() => {
                              setSelectedPokemon('');
                              setGlobalSearchResults([]);
                              setGlobalSearchError('');
                            }}
                          >
                            ← Back to Pokédex
                          </button>
                          <div className="search-view-title">Cards matching “{selectedPokemon}”</div>
                        </div>
                        {globalSearchLoading ? (
                          <div className="loading-ring" />
                        ) : globalSearchResults.length ? (
                          <div className="card-grid">
                            {globalSearchResults.map(card => (
                              <SearchResultCard
                                key={`pokedex-${card.apiId || `${card.name}-${card.setCode}`}`}
                                card={card}
                                inList={isInList(card, targetList)}
                                existingCard={getExistingCard ? getExistingCard(card, targetList) : null}
                                listId={targetList}
                                listName={lists.find(l => l.id === targetList)?.name || ''}
                                onAdd={addCardToList}
                                onRemove={removeCardFromList}
                                onEdit={card => onPreviewCard(card, globalSearchResults)}
                                onPreview={card => onPreviewCard(card, globalSearchResults)}
                              />
                            ))}
                          </div>
                        ) : globalSearchError ? (
                          <div className="error-msg">{globalSearchError}</div>
                        ) : null}
                      </>
                    )}
                  </div>
                )}

                {!pokedexMode && !searchSwitchingGame && !searchLoadingSets && searchSetsAreCurrent && totalSearchSetPages > 1 ? (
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
            <div style={{ marginLeft: 'auto' }} />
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
                        {card?.setLogo ? (
                          <img className="sri-thumb" src={card.setLogo} alt={card?.name || 'Card'} loading="lazy" />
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

            {cardRarityOptions.length > 1 ? (
              <label className="search-inline-filter">
                <span>Rarity</span>
                <select value={cardRarityFilter} onChange={e => setCardRarityFilter(e.target.value)}>
                  <option value="">All rarities</option>
                  {cardRarityOptions.map(name => <option key={`rarity-${name}`} value={name}>{name}</option>)}
                </select>
              </label>
            ) : null}

            {cardTypeOptions.length > 1 ? (
              <label className="search-inline-filter">
                <span>Type</span>
                <select value={cardTypeFilter} onChange={e => setCardTypeFilter(e.target.value)}>
                  <option value="">All types</option>
                  {cardTypeOptions.map(name => <option key={`type-${name}`} value={name}>{name}</option>)}
                </select>
              </label>
            ) : null}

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
                <VirtualCardGrid
                  cards={filteredSearchCards}
                  renderCard={(card) => (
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
                  )}
                />
              )
            )}
          </div>
        </>
      ) : null}
    </>
  );
}

// ── VirtualCardGrid ─────────────────────────────────────────────────
const VIRTUAL_PAGE_SIZE = 40;

function VirtualCardGrid({ cards, renderCard }) {
  const [visibleCount, setVisibleCount] = React.useState(VIRTUAL_PAGE_SIZE);
  const sentinelRef = React.useRef(null);

  React.useEffect(() => {
    setVisibleCount(VIRTUAL_PAGE_SIZE);
  }, [cards]);

  React.useEffect(() => {
    if (!sentinelRef.current || typeof IntersectionObserver === 'undefined') return;
    const node = sentinelRef.current;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + VIRTUAL_PAGE_SIZE, cards.length));
        }
      }
    }, { rootMargin: '300px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [cards.length]);

  const visible = cards.slice(0, visibleCount);
  const hasMore = visibleCount < cards.length;

  return (
    <>
      <div className="card-grid">
        {visible.map(renderCard)}
      </div>
      {hasMore && (
        <div ref={sentinelRef} style={{ padding: '16px 0', display: 'flex', justifyContent: 'center' }}>
          <div className="loading-ring" />
        </div>
      )}
    </>
  );
}

// ── SearchLoadMoreSentinel ──────────────────────────────────────────
function SearchLoadMoreSentinel({ onVisible, loading }) {
  const ref = React.useRef(null);
  React.useEffect(() => {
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