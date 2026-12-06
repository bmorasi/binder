const LIST_SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'name', label: 'Name A-Z' },
  { value: 'set', label: 'Set' },
  { value: 'quantity', label: 'Quantity' },
  { value: 'rarity', label: 'Rarity' },
  { value: 'price', label: 'Price (high to low)' },
];

function cardUnitPriceUsd(card, exchangeRates) {
  const n = Number(card.marketPrice);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return convertCurrencyAmount(n, card.marketPriceCurrency || 'USD', 'USD', exchangeRates);
}

function sortCards(list, mode, exchangeRates) {
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));
  const time = (c) => new Date(c.createdAt || 0).getTime() || 0;
  const copy = [...list];
  switch (mode) {
    case 'oldest': return copy.sort((a, b) => time(a) - time(b));
    case 'name': return copy.sort(byName);
    case 'set': return copy.sort((a, b) => String(a.set || a.setCode || '').localeCompare(String(b.set || b.setCode || '')) || byName(a, b));
    case 'quantity': return copy.sort((a, b) => (b.quantity || 1) - (a.quantity || 1) || byName(a, b));
    case 'price': return copy.sort((a, b) => cardUnitPriceUsd(b, exchangeRates) - cardUnitPriceUsd(a, exchangeRates) || byName(a, b));
    case 'rarity': return copy.sort((a, b) => String(a.rarity || '~').localeCompare(String(b.rarity || '~')) || byName(a, b));
    default: return copy.sort((a, b) => time(b) - time(a));
  }
}

function App() {
  const { useState, useEffect } = React;
  const STORAGE_KEY = `mimix-state-${CLIENT_ID}`;
  const settingsHydratedRef = React.useRef(false);
  const settingsSaveTimerRef = React.useRef(null);
  const [tab, setTab] = useState(() => {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return data?.tab || 'search';
    } catch {
      return 'search';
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
  const [priceSource, setPriceSource] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))?.priceSource;
      return ['auto', 'cardmarket', 'tcgplayer'].includes(saved) ? saved : 'auto';
    } catch { return 'auto'; }
  });
  window.__priceSource = priceSource; // read by requestJson for the X-Price-Source header
  const [currency, setCurrency] = useState(() => {
    const valid = ['usd','eur','gbp','jpy','cad','aud'];
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (valid.includes(data?.currency)) return data.currency;
    } catch {}
    // Infer from browser locale when no saved preference exists.
    try {
      const localeCurrency = (
        new Intl.NumberFormat().resolvedOptions().currency ||
        new Intl.NumberFormat(navigator.language).resolvedOptions().currency ||
        ''
      ).toLowerCase();
      if (valid.includes(localeCurrency)) return localeCurrency;
      // Fallback: map region from locale tag (e.g. "en-GB" → "gbp")
      const region = (navigator.language || '').split('-')[1]?.toUpperCase();
      const regionMap = {
        US: 'usd', CA: 'cad', AU: 'aud', NZ: 'aud',
        GB: 'gbp', JP: 'jpy',
        DE: 'eur', FR: 'eur', IT: 'eur', ES: 'eur', NL: 'eur',
        BE: 'eur', AT: 'eur', PT: 'eur', IE: 'eur', FI: 'eur',
        GR: 'eur', LU: 'eur', SK: 'eur', SI: 'eur', EE: 'eur',
        LV: 'eur', LT: 'eur', CY: 'eur', MT: 'eur',
      };
      if (regionMap[region]) return regionMap[region];
    } catch {}
    return 'usd';
  });
  const [exchangeRates, setExchangeRates] = useState(() => {
    try {
      const cached = JSON.parse(localStorage.getItem('mimix.exchangeRates') || 'null');
      if (cached && Date.now() - cached.fetchedAt < 6 * 60 * 60 * 1000) return cached.rates;
    } catch {}
    return null;
  });
  const [customTheme, setCustomTheme] = useState(() => {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return normalizeCustomTheme(data?.customTheme || {});
    } catch {
      return { ...THEME_PRESETS.obsidian };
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
  const [newListPrivate, setNewListPrivate] = useState(false);
  const [stats, setStats] = useState({ totalCards: 0, totalCopies: 0, foilCount: 0, listCounts: {} });
  const [loading, setLoading] = useState(true);
  const [nickname, setNickname] = useState(() => getNickname());
  const [profilePicture, setProfilePicture] = useState(() => getProfilePicture());
  const [modal, setModal] = useState(null);
  const [pendingSearchQuery, setPendingSearchQuery] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [profileShareOpen, setProfileShareOpen] = useState(false);
  const [createListOpen, setCreateListOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [previewCard, setPreviewCard] = useState(null);
  const [previewVariants, setPreviewVariants] = useState([]);
  const openPreview = (card, variants) => { setPreviewCard(card); setPreviewVariants(Array.isArray(variants) ? variants : []); };
  const [tutorialOpen, setTutorialOpen] = useState(() => !localStorage.getItem('mimix.tutorialDone'));
  const [scannerTask, setScannerTask] = useState(() => ({
    id: 0,
    status: 'idle',
    progress: 0,
    message: '',
    error: '',
    detections: [],
    fileName: '',
  }));
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [listSort, setListSort] = useState(() => {
    try { return localStorage.getItem('listSort') || 'newest'; } catch { return 'newest'; }
  });
  useEffect(() => { try { localStorage.setItem('listSort', listSort); } catch {} }, [listSort]);
  const [filterGame, setFilterGame] = useState('');
  const [filterType, setFilterType] = useState('');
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
          isPrivate: typeof item?.isPrivate === 'boolean' ? item.isPrivate : !!item?.private,
        };
      });
    } catch {
      return [];
    }
  });
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [authUser, setAuthUser] = useState(null);       // null = not loaded yet | false = anonymous | object = logged in
  const [authReady, setAuthReady] = useState(false);    // true once session check complete
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [newIds, setNewIds] = useState(new Set());
  const [toast, setToast] = useState({ msg:'', err:false, action:null });
  const toastRef = useRef();
  const [pendingAddCard, setPendingAddCard] = useState(null); // { card, defaultListId }
  const [logoModalList, setLogoModalList] = useState(null);
  const scannerTaskIdRef = useRef(0);
  const pendingCreateListResolverRef = React.useRef(null);

  function resolvePendingCreateList(result) {
    const resolver = pendingCreateListResolverRef.current;
    if (typeof resolver === 'function') {
      pendingCreateListResolverRef.current = null;
      resolver(result || null);
    }
  }

  function openCreateListModal(options = {}) {
    const nextName = String(options?.name || '').trim();
    setNewListName(nextName);
    setNewListPrivate(!!options?.isPrivate);
    setCreateListOpen(true);
  }

  function closeCreateListModal() {
    setCreateListOpen(false);
    setNewListName('');
    setNewListPrivate(false);
    resolvePendingCreateList(null);
  }

  function requestCreateListFromCardDetails(options = {}) {
    if (pendingCreateListResolverRef.current) {
      resolvePendingCreateList(null);
    }
    openCreateListModal({
      name: options?.name || '',
      isPrivate: !!options?.isPrivate,
    });
    return new Promise((resolve) => {
      pendingCreateListResolverRef.current = resolve;
    });
  }

  async function startScannerTask(file, options = {}) {
    if (!file) return;
    const activeId = ++scannerTaskIdRef.current;
    const game = options.game || '';
    const lang = options.lang || 'EN';

    setScannerTask({
      id: activeId,
      status: 'running',
      progress: 4,
      message: 'Uploading image...',
      error: '',
      detections: [],
      fileName: file.name || 'scan-image',
    });

    let processingTimer = null;
    const startProcessingTimer = () => {
      if (processingTimer) return;
      processingTimer = setInterval(() => {
        setScannerTask(prev => {
          if (prev.id !== activeId) return prev;
          if (prev.status !== 'running' && prev.status !== 'processing') return prev;
          const nextProgress = Math.min(95, Math.max(prev.progress, prev.progress + 4));
          return {
            ...prev,
            status: 'processing',
            progress: nextProgress,
            message: 'Analyzing cards...',
          };
        });
      }, 320);
    };

    try {
      // 1) Free path: find and read each card on this device (OCR), match the text on the server.
      let ocrResponse = null;
      try {
        const texts = await API.ocrCardImage(file, (status, progress) => {
          setScannerTask(prev => {
            if (prev.id !== activeId) return prev;
            return { ...prev, status: 'running', progress: Math.max(prev.progress, Math.round(4 + progress * 40)), message: 'Reading card...' };
          });
        });
        const found = [];
        for (const text of texts) {
          if (!text || text.trim().length <= 3) continue;
          const r = await API.scanCardText(text, game);
          if (r?.accepted && Array.isArray(r.detections) && r.detections.length) found.push(r);
        }
        if (found.length) {
          ocrResponse = {
            ...found[0],
            detections: found.flatMap(r => r.detections),
            bestConfidence: Math.max(...found.map(r => r.bestConfidence || 0)),
          };
        }
      } catch { /* fall back to the paid reader */ }

      // 2) Fallback: the vision model (counts against the daily scan limit).
      const response = ocrResponse || await API.scanCardWithProgress(file, game, lang, (pct) => {
        setScannerTask(prev => {
          if (prev.id !== activeId) return prev;
          const nextProgress = Math.max(4, Math.min(72, Math.round((pct / 100) * 72)));
          return {
            ...prev,
            status: 'running',
            progress: nextProgress,
            message: pct >= 100 ? 'Processing scan...' : 'Uploading image...',
          };
        });
        if (pct >= 100) startProcessingTimer();
      });

      startProcessingTimer();

      if (response?.error === 'scan_limit_reached') {
        setScannerTask(prev => {
          if (prev.id !== activeId) return prev;
          return {
            ...prev,
            status: 'error',
            progress: 100,
            message: '',
            error: 'Scan limit reached. Upgrade to Pro for more scans.',
            detections: [],
          };
        });
        return;
      }

      const detections = Array.isArray(response?.detections) ? response.detections : [];
      if (!detections.length) {
        setScannerTask(prev => {
          if (prev.id !== activeId) return prev;
          return {
            ...prev,
            status: 'error',
            progress: 100,
            message: '',
            error: 'No cards detected in that image.',
            detections: [],
          };
        });
        return;
      }

      setScannerTask(prev => {
        if (prev.id !== activeId) return prev;
        return {
          ...prev,
          status: 'complete',
          progress: 100,
          message: 'Scan complete.',
          error: '',
          detections,
          bestConfidence: response?.bestConfidence || 0,
        };
      });
    } catch (err) {
      setScannerTask(prev => {
        if (prev.id !== activeId) return prev;
        return {
          ...prev,
          status: 'error',
          progress: 100,
          message: '',
          error: err?.message || 'Failed to scan card',
          detections: [],
        };
      });
    } finally {
      if (processingTimer) clearInterval(processingTimer);
    }
  }

  function clearScannerTaskResults() {
    setScannerTask(prev => {
      if (prev.status === 'running' || prev.status === 'processing') return prev;
      return {
        ...prev,
        status: 'idle',
        progress: 0,
        message: '',
        error: '',
        detections: [],
        fileName: '',
      };
    });
  }

  const {
    friendRequestCount, setFriendRequestCount,
    newPostsCount, setNewPostsCount,
    notifPanelOpen, setNotifPanelOpen,
    notifItems, notifUnread, notifLoading,
    openNotifPanel,
    handleMarkNotifRead,
    handleMarkAllNotifRead,
    handleClearAllNotifs,
  } = useNotifications({ showToast });

  const manualListByName = new Map(manualLists.map(item => [item.name.toLowerCase(), item]));
  function getCardListId(card) {
    const name = card.list || '';
    return card.listId || manualListByName.get(name.toLowerCase())?.id || name;
  }

  const manualListById = new Map(manualLists.map(item => [item.id, item]));

  // Build listMap from cards and manualLists
  const listMap = new Map();
  cards.forEach(c => {
    const id = getCardListId(c);
    if (!id) return;
    const knownList = manualListByName.get((c.list || '').toLowerCase()) || manualListById.get(id);
    const name = c.list || knownList?.name || c.listId || '';
    const isWishlist = !!knownList?.isWishlist || name.toLowerCase() === 'wishlist';
    if (!listMap.has(id)) listMap.set(id, { id, name, isWishlist, logoUrl: knownList?.logoUrl || '' });
  });
  manualLists.forEach(list => {
    if (!list?.id || !list?.name) return;
    listMap.set(list.id, { id: list.id, name: list.name, isWishlist: !!list.isWishlist, isPrivate: !!list.isPrivate, logoUrl: list.logoUrl || '' });
  });
  const listCountMetricsById = cards.reduce((acc, card) => {
    const listId = getCardListId(card);
    if (!listId) return acc;
    if (!acc[listId]) acc[listId] = { unique: 0, total: 0 };
    acc[listId].unique += 1;
    acc[listId].total += Math.max(1, Number(card?.quantity) || 1);
    return acc;
  }, {});
  const lists = [...listMap.values()].map(list => ({
    ...list,
    cardCount: listCountMetricsById[list.id]?.unique || 0,
    uniqueCardCount: listCountMetricsById[list.id]?.unique || 0,
    totalCopyCount: listCountMetricsById[list.id]?.total || 0,
  })).sort((a,b) => a.name.localeCompare(b.name));
  const wishlistListIds = new Set(lists.filter(list => list.isWishlist).map(list => list.id));

  // ── isWishlistCard must be defined before ownedPokemonSet ───────────
  function isWishlistCard(card) {
    const listId = getCardListId(card);
    if (wishlistListIds.has(listId)) return true;
    const listName = String(card?.list || '').toLowerCase();
    if (listName === 'wishlist') return true;
    return !!manualListByName.get(listName)?.isWishlist;
  }

  // ── Owned Pokémon set (needs isWishlistCard) ───────────────────────
  const ownedPokemonSet = React.useMemo(() => {
    const set = new Set();
    for (const card of cards) {
      if (card.game === 'Pokémon' && !isWishlistCard(card)) {
        const name = card.name?.toLowerCase().trim();
        if (name) set.add(name);
      }
    }
    return set;
  }, [cards, isWishlistCard]);
  const wishlistCount = cards.filter(isWishlistCard).length;

  const {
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
  } = useSearchState({ cards, isWishlistCard, isActive: tab === 'search' });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ tab, activeList, targetList, manualLists, theme, customTheme, currency, priceSource }));
  }, [tab, activeList, targetList, manualLists, theme, customTheme, currency, priceSource]);

  // ── Auth: check server session cookie + listen for Supabase OAuth callbacks ──
  useEffect(() => {
    let cancelled = false;
    // Check if we already have a valid HttpOnly session cookie.
    // Use /api/auth/session/check (returns 200 always) to avoid spurious 401
    // console errors when the user is simply not logged in.
    fetch('/api/auth/session/check', { credentials: 'include' })
      .then(r => r.json())
      .then(data => {
        if (cancelled) return;
        setAuthUser(data?.userId && !data.isAnonymous ? data : false);
        setAuthReady(true);
      })
      .catch(() => { if (!cancelled) { setAuthUser(false); setAuthReady(true); } });

    // Handle OAuth redirect / token refresh from Supabase
    const supabase = window.__supabaseClient;
    if (!supabase) return () => { cancelled = true; };
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (cancelled) return;
      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.access_token && !session.user?.is_anonymous) {
        try {
          const res = await fetch('/api/auth/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ accessToken: session.access_token }),
          });
          if (res.ok) {
            const data = await res.json();
            setAuthUser(data?.userId ? data : false);
            setLoginModalOpen(false);
          }
        } catch {}
      } else if (event === 'SIGNED_OUT') {
        setAuthUser(false);
      }
    });
    return () => { cancelled = true; subscription.unsubscribe(); };
  }, []);

  // Load account-scoped settings from the server so they travel across devices.
  useEffect(() => {
    let cancelled = false;
    let shouldSeedRemoteSettings = false;
    API.getUserSettings()
      .then((payload) => {
        if (cancelled) return;
        setIsAdmin(payload?.isAdmin === true);
        const settings = payload?.settings && typeof payload.settings === 'object' ? payload.settings : {};
        shouldSeedRemoteSettings = Object.keys(settings).length === 0;

        if (typeof settings.tab === 'string' && settings.tab) setTab(settings.tab);
        if (typeof settings.activeList === 'string') setActiveList(settings.activeList);
        if (typeof settings.targetList === 'string') setTargetList(settings.targetList);
        if (Array.isArray(settings.manualLists)) setManualLists(settings.manualLists);
        if (typeof settings.theme === 'string' && THEME_OPTIONS.some(option => option.id === settings.theme)) setTheme(settings.theme);
        if (settings.customTheme && typeof settings.customTheme === 'object') setCustomTheme(normalizeCustomTheme(settings.customTheme));
        if (typeof settings.currency === 'string' && ['usd','eur','gbp','jpy','cad','aud'].includes(settings.currency)) setCurrency(settings.currency);
        if (['auto', 'cardmarket', 'tcgplayer'].includes(settings.priceSource)) setPriceSource(settings.priceSource);
        if (typeof settings.tutorialDone === 'boolean') {
          if (settings.tutorialDone) localStorage.setItem('mimix.tutorialDone', '1');
          else localStorage.removeItem('mimix.tutorialDone');
          setTutorialOpen(!settings.tutorialDone);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (cancelled) return;
        settingsHydratedRef.current = true;
        if (shouldSeedRemoteSettings) {
          API.saveUserSettings({
            tab,
            activeList,
            targetList,
            manualLists,
            theme,
            customTheme,
            currency,
            priceSource,
            tutorialDone: !tutorialOpen,
          }).catch(() => {});
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Persist app settings to the account so linked devices share preferences.
  useEffect(() => {
    if (!settingsHydratedRef.current) return;
    const settings = {
      tab,
      activeList,
      targetList,
      manualLists,
      theme,
      customTheme,
      currency,
      priceSource,
      tutorialDone: !tutorialOpen,
    };
    if (settingsSaveTimerRef.current) clearTimeout(settingsSaveTimerRef.current);
    settingsSaveTimerRef.current = setTimeout(() => {
      API.saveUserSettings(settings).catch(() => {});
    }, 450);

    return () => {
      if (settingsSaveTimerRef.current) {
        clearTimeout(settingsSaveTimerRef.current);
        settingsSaveTimerRef.current = null;
      }
    };
  }, [tab, activeList, targetList, manualLists, theme, customTheme, currency, priceSource, tutorialOpen]);

  // Fetch exchange rates from Frankfurter (free, no key). Rates are relative to 1 EUR.
  useEffect(() => {
    const RATES_KEY = 'mimix.exchangeRates';
    const TTL = 6 * 60 * 60 * 1000; // 6 hours
    const cached = (() => { try { return JSON.parse(localStorage.getItem(RATES_KEY) || 'null'); } catch { return null; } })();
    if (cached && Date.now() - cached.fetchedAt < TTL) { setExchangeRates(cached.rates); return; }
    fetch('/api/exchange-rates')
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(rates => {
        localStorage.setItem(RATES_KEY, JSON.stringify({ rates, fetchedAt: Date.now() }));
        setExchangeRates(rates);
      })
      .catch(() => {}); // silently fail - component shows raw values
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const activeTheme = theme || 'obsidian';
    const preset = THEME_PRESETS[activeTheme];

    if (activeTheme === 'custom') {
      root.setAttribute('data-theme', 'custom');
      THEME_VAR_KEYS.forEach((key) => {
        root.style.setProperty(`--${key}`, normalizeHex(customTheme?.[key], THEME_PRESETS.obsidian[key]));
      });
      return;
    }

    if (preset) {
      root.setAttribute('data-theme', activeTheme);
      THEME_VAR_KEYS.forEach((key) => {
        root.style.setProperty(`--${key}`, preset[key]);
      });
      return;
    }

    root.setAttribute('data-theme', 'obsidian');
    THEME_VAR_KEYS.forEach((key) => {
      root.style.removeProperty(`--${key}`);
    });
  }, [theme, customTheme]);

  useEffect(() => {
    if (activeList && lists.length && !lists.some(list => list.id === activeList)) setActiveList('');
    if (lists.length && !lists.some(list => list.id === targetList)) setTargetList(lists[0].id);
  }, [lists.map(list => list.id).join('|')]);

  // Keep plan in a global so lightweight UI features (like ad placeholders)
  // can gate without additional prop-drilling.
  useEffect(() => {
    window.MIMIX_PLAN = 'free';
    if (!CLIENT_ID) return;
    API.getUser(CLIENT_ID)
      .then((data) => {
        if (!data || data.error) return;
        if (data.nickname && !String(nickname || '').trim()) {
          saveNickname(data.nickname);
          setNickname(data.nickname);
        }
        if (data.profilePicture && !String(profilePicture || '').trim()) {
          saveProfilePicture(data.profilePicture);
          setProfilePicture(data.profilePicture);
        }
        window.MIMIX_PLAN = (data.plan || 'free').toLowerCase();
      })
      .catch(() => {});
  }, []);

  // Sync user profile (nickname + pfp) to server so others can find them.
  useEffect(() => {
    const trimmed = String(nickname || '').trim();
    if (!trimmed) return;
    const timer = setTimeout(() => {
      API.upsertUser(trimmed, profilePicture || '')
        .then((data) => {
          if (!data || data.error) return;
          window.MIMIX_PLAN = (data.plan || 'free').toLowerCase();
        })
        .catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [nickname, profilePicture]);

  // Sync list metadata (including logo, privacy) to server for sharing with friends.
  useEffect(() => {
    const payload = manualLists
      .filter(l => l?.id && l?.name)
      .map(l => ({
        listId: l.id,
        name: l.name,
        isPrivate: !!l.isPrivate,
        isWishlist: !!l.isWishlist,
        logoUrl: l.logoUrl || '',
      }));
    const timer = setTimeout(() => {
      API.syncLists(payload).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [manualLists]);

  function showToast(msg, err=false, action=null) {
    setToast({ msg, err, action });
    clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast({ msg:'', err:false, action:null }), action ? 5000 : 2400);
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

  function findExistingCard(card, listId) {
    const match = cards.find(item => getCardListId(item) === listId && cardMatches(item, card));
    return match;
  }

  async function addCardToList(card, listId, options = {}) {
    if (!card || !listId) return;
    const list = lists.find(l => l.id === listId);
    if (!list) return;
    const quantity = Math.max(1, parseInt(String(options?.quantity || 1), 10) || 1);
    const condition = CONDITIONS.includes(String(options?.condition || '')) ? String(options.condition) : 'NM';
    const priority = list.isWishlist
      ? (['high', 'medium', 'low'].includes(String(options?.priority || '')) ? String(options.priority) : 'medium')
      : undefined;
    const identifiedCard = withIdentity(card);
    const payload = {
      ...identifiedCard,
      list: list.name,
      listId,
      quantity,
      condition,
      language: card.language || 'EN',
      foil: !!options?.foil,
      notes: String(options?.notes || ''),
      priority,
      maxPrice: null,
      graded: !list.isWishlist && !!options?.graded,
      grade: (!list.isWishlist && options?.graded) ? String(options?.grade || '') : '',
      gradingCompany: (!list.isWishlist && options?.graded) ? String(options?.gradingCompany || '') : '',
    };
    try {
      // The server adds to the quantity when the card is already in the list.
      const { _id, ...insertData } = payload;
      const saved = await API.addCard(insertData);
      if (!saved || saved.error) throw new Error(saved?.error || 'Could not add card.');
      // Keep enrichment (image, prices) the server attached earlier; the POST returns the raw document.
      setCards(p => p.some(c => c._id === saved._id)
        ? p.map(c => c._id === saved._id ? { ...c, ...saved } : c)
        : [{ ...card, ...saved }, ...p]);
      showToast(saved.quantity > quantity
        ? `${card.name} now x${saved.quantity} in ${list.name}.`
        : `${card.name} added to ${list.name}.`);
      return saved;
    } catch (err) {
      showToast(err.message || 'Could not add card.', true);
      return null;
    }
  }

  function openAddCardConfirm(card, defaultListId) {
    if (!card) return;
    const id = defaultListId || targetList || lists[0]?.id || '';
    setPendingAddCard({ card, defaultListId: id });
  }

  async function handleConfirmAddCard(options) {
    if (!pendingAddCard) return;
    const listId = options?.listId || pendingAddCard.defaultListId;
    const card = pendingAddCard.card;
    setSaving(true);
    try {
      await addCardToList(card, listId, options);
    } finally {
      setSaving(false);
      setPendingAddCard(null);
    }
  }

  function updateListLogo(listId, logoUrl) {
    const list = lists.find(l => l.id === listId);
    if (!list) return;
    setManualLists(prev => {
      const index = prev.findIndex(item => item.id === listId);
      if (index >= 0) {
        const next = [...prev];
        next[index] = { ...next[index], logoUrl: logoUrl || '' };
        return next;
      }
      return [...prev, { id: list.id, name: list.name, isWishlist: !!list.isWishlist, isPrivate: !!list.isPrivate, logoUrl: logoUrl || '' }];
    });
    showToast(logoUrl ? `Updated logo for ${list.name}.` : `Removed logo from ${list.name}.`);
  }

  async function removeCardFromList(card, listId) {
    const list = lists.find(l => l.id === listId);
    const existing = card._id ? card : findExistingCard(card, listId);
    if (!existing) {
      showToast(`${card.name} not found in ${list?.name || 'this list'}.`, true);
      return;
    }
    // Remove from the screen now; the delete is sent after 5 seconds unless Undo is pressed.
    setCards(p => p.filter(c => c._id !== existing._id));
    let undone = false;
    const timer = setTimeout(async () => {
      if (undone) return;
      try {
        await API.deleteCard(existing._id);
      } catch {
        setCards(p => p.some(c => c._id === existing._id) ? p : [existing, ...p]);
        showToast('Could not remove card.', true);
      }
    }, 5000);
    showToast(`${card.name} removed from ${list?.name || 'this list'}.`, false, {
      label: 'Undo',
      onClick: () => {
        undone = true;
        clearTimeout(timer);
        setCards(p => p.some(c => c._id === existing._id) ? p : [existing, ...p]);
      },
    });
  }

  async function loadAll({ silent = false } = {}) {
    if (!silent) setLoading(true);
    try {
      const [allCards, statsData] = await Promise.all([API.getCards(), API.getStats()]);
      setCards(Array.isArray(allCards) ? allCards : []);
      setStats(statsData || { totalCards: 0, totalCopies: 0, foilCount: 0, listCounts: {} });
    } catch (err) { showToast(`Could not connect to server${err?.message ? ` (${err.message})` : ''}`, true); }
    if (!silent) setLoading(false);
  }

  const firstPriceSourceRun = React.useRef(true);
  useEffect(() => {
    if (firstPriceSourceRun.current) { firstPriceSourceRun.current = false; return; }
    loadAll({ silent: true });
  }, [priceSource]);

  useEffect(() => {
    loadAll();
    const realtimeUrl = String(window.APP_BRAND?.realtimeUrl || '').trim();
    if (!window.io || !realtimeUrl) {
      setConnectionStatus('offline');
      return;
    }

    setConnectionStatus('connecting');
    const socket = window.io(realtimeUrl, {
      auth: window.getSocketAuth,
      timeout: 8000,
      transports: ['websocket', 'polling'],
    });

    const connectTimeout = setTimeout(() => {
      setConnectionStatus((prev) => (prev === 'connecting' ? 'offline' : prev));
    }, 10000);

    socket.on('connect', () => {
      clearTimeout(connectTimeout);
      setConnectionStatus('live');
    });
    socket.on('disconnect', () => setConnectionStatus('offline'));
    socket.on('connect_error', () => setConnectionStatus('offline'));
    // Realtime events carry the raw document without catalog enrichment (prices, images),
    // so merge into what we already have and refresh once things settle.
    let refreshTimer = null;
    const scheduleRefresh = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => loadAll({ silent: true }), 1500);
    };
    socket.on('card:created', (card) => {
      setCards(p => p.some(c => c._id === card._id) ? p : [card, ...p]);
      flashNew(card._id);
      scheduleRefresh();
    });
    socket.on('card:updated', (card) => {
      setCards(p => p.some(c => c._id === card._id) ? p.map(c => c._id === card._id ? { ...c, ...card } : c) : [card, ...p]);
    });
    socket.on('card:deleted', ({ _id }) => {
      setCards(p => p.filter(c => c._id !== _id));
      scheduleRefresh();
    });
    return () => {
      clearTimeout(connectTimeout);
      clearTimeout(refreshTimer);
      socket.disconnect();
    };
  }, []);

  function isInList(card, listId) {
    return !!findExistingCard(card, listId);
  }

  function getCardTypeLabel(card) {
    const raw = String(card?.typeLine || '').trim();
    if (!raw) return '';
    const base = raw.split(/\s(?:\u2014|-)\s/)[0] || raw;
    return String(base || '').trim();
  }

  const activeCards = cards.filter(c => getCardListId(c) === activeList);
  const activeListMeta = lists.find(list => list.id === activeList);
  const activeListIsWishlist = !!activeListMeta?.isWishlist;
  const activeListIsPrivate = !!activeListMeta?.isPrivate;
  const cardTypes = [...new Set(activeCards.map(getCardTypeLabel).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const currentList = activeCards.filter(c => {
    const q = search.toLowerCase();
    return (c.name.toLowerCase().includes(q) || (c.set||'').toLowerCase().includes(q))
      && (!filterGame || c.game === filterGame)
      && (!filterType || getCardTypeLabel(c) === filterType);
  });
  const sortedCurrentList = sortCards(currentList, listSort, exchangeRates);
  const games = [...new Set(cards.map(c => c.game).filter(Boolean))];
  const listCounts = lists.reduce((acc, list) => {
    acc[list.name] = cards.filter(c => getCardListId(c) === list.id).length;
    return acc;
  }, {});

  function createListByName(rawName, options = {}) {
    const name = String(rawName || '').trim();
    if (!name) return false;
    if (lists.some(l => l.name.toLowerCase() === name.toLowerCase())) {
      showToast('List already exists.', true);
      return null;
    }
    const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `l_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
    const created = { id, name, isWishlist: false, isPrivate: !!options.isPrivate };
    setManualLists(p => [...p, created]);
    if (options.makeActive !== false) {
      setActiveList(id);
      setTargetList(id);
    }
    showToast(`Created list ${name}.`);
    return created;
  }

  function createList() {
    const created = createListByName(newListName, { isPrivate: newListPrivate, makeActive: true });
    if (!created) return null;
    setNewListName('');
    setNewListPrivate(false);
    return created;
  }

  function handleCreateList() {
    const created = createList();
    if (created) {
      setCreateListOpen(false);
      resolvePendingCreateList(created);
    }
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

  function setListPrivate(listId, isPrivate) {
    const list = lists.find(item => item.id === listId);
    if (!list) return;
    setManualLists(prev => {
      const index = prev.findIndex(item => item.id === listId);
      if (index >= 0) {
        const next = [...prev];
        next[index] = { ...next[index], isPrivate: !!isPrivate };
        return next;
      }
      return [...prev, { id: list.id, name: list.name, isPrivate: !!isPrivate }];
    });
    showToast(`${list.name} marked as ${isPrivate ? 'private' : 'public'}.`);
  }

  async function deleteList(listId) {
    const list = lists.find(l => l.id === listId);
    if (!list) return;
    const cardsToRemove = cards.filter(c => getCardListId(c) === listId);
    // Optimistically remove from UI
    setCards(p => p.filter(c => c.listId !== listId));
    setManualLists(p => p.filter(item => item.id !== listId));
    const remainingLists = lists.filter(item => item.id !== listId);
    setActiveList(remainingLists[0]?.id || '');
    if (targetList === listId) setTargetList(remainingLists[0]?.id || '');
    let undone = false;
    const undoTimer = setTimeout(async () => {
      if (undone) return;
      try {
        await Promise.all(cardsToRemove.map(card => API.deleteCard(card._id)));
      } catch {
        // Restore on failure
        setCards(p => [...cardsToRemove, ...p]);
        setManualLists(p => [list, ...p]);
        showToast('Could not delete list.', true);
      }
    }, 5000);
    showToast(
      `Deleted list "${list.name}".`,
      false,
      {
        label: 'Undo',
        onClick: () => {
          undone = true;
          clearTimeout(undoTimer);
          setCards(p => [...cardsToRemove, ...p]);
          setManualLists(p => {
            const without = p.filter(item => item.id !== listId);
            return [list, ...without];
          });
          setActiveList(listId);
        },
      }
    );
  }

  async function changeCardQuantity(card, delta) {
    const quantity = Math.min(9999, Math.max(1, (parseInt(card.quantity, 10) || 1) + delta));
    if (quantity === card.quantity) return;
    setCards(p => p.map(c => c._id === card._id ? { ...c, quantity } : c));
    try {
      const { _id, ...rest } = card;
      const saved = await API.updateCard(card._id, { ...rest, quantity });
      if (!saved || saved.error) throw new Error(saved?.error || 'Could not update quantity.');
    } catch (err) {
      setCards(p => p.map(c => c._id === card._id ? { ...c, quantity: card.quantity } : c));
      showToast(err.message || 'Could not update quantity.', true);
    }
  }

  async function saveCard(cardData) {
    if (!cardData) return;
    setSaving(true);
    try {
      const normalizedCardData = withIdentity(cardData);
      if (cardData._id) {
        const updated = await API.updateCard(cardData._id, normalizedCardData);
        if (!updated || updated.error) throw new Error(updated?.error || 'Could not update card.');
        setCards(p => p.map(c => c._id === updated._id ? updated : c));
        showToast('Card updated.');
      } else {
        const saved = await API.addCard(normalizedCardData);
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
        connectionStatus={connectionStatus}
        nickname={nickname}
        profilePicture={profilePicture}
        onOpenSettings={() => setTab('settings')}
        onNotificationsClick={openNotifPanel}
        notificationCount={notifUnread}
        authUser={authUser}
        onSignInClick={() => setLoginModalOpen(true)}
        onSignOut={async () => {
          await fetch('/api/auth/session', { method: 'DELETE', credentials: 'include' });
          window.__supabaseClient?.auth.signOut().catch(() => {});
          setAuthUser(false);
        }}
      />
      {notifPanelOpen && (
        <NotificationPanel
          items={notifItems}
          unreadCount={notifUnread}
          loading={notifLoading}
          onMarkRead={handleMarkNotifRead}
          onMarkAllRead={handleMarkAllNotifRead}
          onClearAll={handleClearAllNotifs}
          onClose={() => setNotifPanelOpen(false)}
          onNavigate={setTab}
        />
      )}

      <AppTabs
        tab={tab}
        setTab={(nextTab) => {
          const GATED = ['scanner', 'socials'];
          if (GATED.includes(nextTab) && !authUser) {
            setLoginModalOpen(true);
            return;
          }
          setTab(nextTab);
        }}
        listCount={lists.length}
        friendRequestCount={friendRequestCount}
        socialBadge={friendRequestCount + newPostsCount}
      />

      <BackToTop />

      {tab === 'search' && (
        <SearchTab ownedPokemonSet={ownedPokemonSet}
          searchGame={searchGame}
          setSearchGame={setSearchGame}
          searchSetLanguage={searchSetLanguage}
          setSearchSetLanguage={setSearchSetLanguage}
          onePieceSetCategory={onePieceSetCategory}
          setOnePieceSetCategory={setOnePieceSetCategory}
          targetList={targetList}
          setTargetList={setTargetList}
          lists={lists}
          setManualLists={setManualLists}
          searchSetFilter={searchSetFilter}
          setSearchSetFilter={setSearchSetFilter}
          searchSetsSort={searchSetsSort}
          setSearchSetsSort={setSearchSetsSort}
          searchSets={searchSets}
          selectedSearchSet={selectedSearchSet}
          setSelectedSearchSet={setSelectedSearchSet}
          selectedSearchSetObj={selectedSearchSetObj}
          searchSetQuery={searchSetQuery}
          setSearchSetQuery={setSearchSetQuery}
          setTypeFilter={setTypeFilter}
          setSetTypeFilter={setSetTypeFilter}
          availableSetTypes={availableSetTypes}
          cardRarityFilter={cardRarityFilter}
          setCardRarityFilter={setCardRarityFilter}
          cardTypeFilter={cardTypeFilter}
          setCardTypeFilter={setCardTypeFilter}
          cardRarityOptions={cardRarityOptions}
          cardTypeOptions={cardTypeOptions}
          cardsSort={cardsSort}
          setCardsSort={setCardsSort}
          cardsSortDir={cardsSortDir}
          setCardsSortDir={setCardsSortDir}
          searchSwitchingGame={searchSwitchingGame}
          searchLoadingSets={searchLoadingSets}
          searchSetsAreCurrent={searchSetsAreCurrent}
          searchLoadingCards={searchLoadingCards}
          filteredSearchSets={paginatedSearchSets}
          filteredSearchCards={filteredSearchCards}
          searchSetsPage={safeSearchSetsPage}
          totalSearchSetPages={totalSearchSetPages}
          setSearchSetsPage={setSearchSetsPage}
          onSearchSetsPageChange={handleSearchSetsPageChange}
          searchCardsRequestRef={searchCardsRequestRef}
          setSearchSetCards={setSearchSetCards}
          setSearchLoadingCards={setSearchLoadingCards}
          resetSearchViewForSourceChange={resetSearchViewForSourceChange}
          getOwnedCountForSet={getOwnedCountForSet}
          isInList={isInList}
          getExistingCard={findExistingCard}
          addCardToList={openAddCardConfirm}
          removeCardFromList={removeCardFromList}
          onBackToSets={backToSetsFromCards}
          onPreviewCard={openPreview}
          onVariantsReady={setPreviewVariants}
          onOpenCreateList={() => openCreateListModal()}
          initialQuery={pendingSearchQuery}
          onInitialQueryConsumed={() => setPendingSearchQuery(null)}
        />
      )}
      {tab === 'decks' && (
        <DeckBuilderTab showToast={showToast} lists={lists} addCardToList={addCardToList} createList={createListByName} />
      )}

      {tab === 'scanner' && !authUser && authReady && (
        <div className="auth-gate">
          <h3>Sign in to use the Scanner</h3>
          <p>Scan and identify your TCG cards instantly. Create an account to get started.</p>
          <button className="auth-gate-btn" onClick={() => setLoginModalOpen(true)}>Sign in</button>
        </div>
      )}
      {tab === 'scanner' && authUser && (
        <ScannerTab
          targetList={targetList}
          setTargetList={setTargetList}
          lists={lists}
          setManualLists={setManualLists}
          isInList={isInList}
          getExistingCard={findExistingCard}
          addCardToList={openAddCardConfirm}
          removeCardFromList={removeCardFromList}
          onPreviewCard={openPreview}
          scanTask={scannerTask}
          onStartScan={startScannerTask}
          onClearScanResults={clearScannerTaskResults}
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
          filterType={filterType}
          setFilterType={setFilterType}
          cardTypes={cardTypes}
          activeList={activeList}
          setActiveList={setActiveList}
          lists={lists}
          activeListIsWishlist={activeListIsWishlist}
          setListWishlist={setListWishlist}
          activeListIsPrivate={activeListIsPrivate}
          setListPrivate={setListPrivate}
          createList={createList}
          deleteList={deleteList}
          loading={loading}
          currentList={sortedCurrentList}
          listSort={listSort}
          setListSort={setListSort}
          onChangeQuantity={changeCardQuantity}
          showToast={showToast}
          setModal={setModal}
          newIds={newIds}
          removeCardFromList={removeCardFromList}
          onPreviewCard={openPreview}
          onOpenCreateList={() => openCreateListModal()}
          onEditListLogo={(list) => setLogoModalList(list)}
          onOpenShare={() => setShareOpen(true)}
          currency={currency}
          exchangeRates={exchangeRates}
          priceSource={priceSource}
        />
      )}

      {tab === 'socials' && !authUser && authReady && (
        <div className="auth-gate">
          <h3>Sign in to access Socials</h3>
          <p>Connect with other collectors, share your collection and discover new friends.</p>
          <button className="auth-gate-btn" onClick={() => setLoginModalOpen(true)}>Sign in</button>
        </div>
      )}
      {tab === 'socials' && authUser && (
        <SocialsTab
          nickname={nickname}
          showToast={showToast}
          onPreviewCard={openPreview}
          initialSubTab="your-feed"
          newPostsCount={newPostsCount}
          onFeedViewed={() => {
            localStorage.setItem('mimix.lastSeenPosts', new Date().toISOString());
            sessionStorage.setItem('mimix.lastNewPosts', '0');
            setNewPostsCount(0);
          }}
          onFriendsViewed={() => {
            localStorage.setItem('mimix.lastSeenFriends', new Date().toISOString());
          }}
        />
      )}

      {tab === 'shared' && (
        <SocialsTab
          nickname={nickname}
          showToast={showToast}
          onPreviewCard={openPreview}
          initialSubTab="shared"
          newPostsCount={newPostsCount}
          onFeedViewed={() => {
            localStorage.setItem('mimix.lastSeenPosts', new Date().toISOString());
            sessionStorage.setItem('mimix.lastNewPosts', '0');
            setNewPostsCount(0);
          }}
          onFriendsViewed={() => {
            localStorage.setItem('mimix.lastSeenFriends', new Date().toISOString());
          }}
        />
      )}

      {tab === 'settings' && (
        <SettingsTab
          isAdmin={isAdmin}
          nickname={nickname}
          onSaveNickname={handleRenameNickname}
          profilePicture={profilePicture}
          onSaveProfilePicture={setProfilePicture}
          theme={theme}
          setTheme={setTheme}
          themeOptions={THEME_OPTIONS}
          currency={currency}
          setCurrency={setCurrency}
          priceSource={priceSource}
          setPriceSource={setPriceSource}
          exchangeRates={exchangeRates}
          customTheme={customTheme}
          setCustomTheme={setCustomTheme}
          themePresets={THEME_PRESETS}
          onOpenProfileShare={() => setProfileShareOpen(true)}
          onRedoTutorial={() => { localStorage.removeItem('mimix.tutorialDone'); setTutorialOpen(true); }}
        />
      )}

      {tutorialOpen && (
        <TutorialOverlay
          onClose={() => setTutorialOpen(false)}
          onNavigate={setTab}
        />
      )}

      {modal && (
        <CardModal mode={activeList} lists={lists}
          initial={modal.initial} onSave={saveCard} onClose={() => setModal(null)} saving={saving}
          onOpenSearch={(q) => { setModal(null); setPendingSearchQuery(q); setTab('search'); }}
          onPreviewCard={(card) => { if (activeList) setTargetList(activeList); setPreviewCard(card); }}
        />
      )}
      {previewCard && <CardDetailsModal card={previewCard} variants={previewVariants} onClose={() => { setPreviewCard(null); setPreviewVariants([]); }} lists={lists} allCards={cards} defaultListId={targetList || getCardListId(previewCard) || lists[0]?.id || ''} onAddCard={addCardToList} onRemoveCard={removeCardFromList} onCreateList={createListByName} onRequestCreateList={requestCreateListFromCardDetails} currency={currency} exchangeRates={exchangeRates} />}
      {shareOpen && <ShareModal listName={lists.find(l => l.id === activeList)?.name || ''} listId={activeList} itemCount={activeCards.length} onClose={() => setShareOpen(false)} manualLists={manualLists} />}
      {profileShareOpen && <ShareModal profile onClose={() => setProfileShareOpen(false)} manualLists={manualLists} nickname={nickname} />}
      {createListOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && closeCreateListModal()}>
          <div className="modal">
            <h2>Create a list</h2>
            <div className="field" style={{ marginBottom: 14 }}>
              <label>List name</label>
              <input className="search-input" value={newListName} onChange={e => setNewListName(e.target.value)} placeholder="New list name…" autoFocus />
            </div>
            <div className="toggle-row" style={{ marginBottom: 14 }}>
              <span style={{ fontSize:13, color:'var(--text2)' }}>Private list</span>
              <label className="toggle">
                <input type="checkbox" checked={newListPrivate} onChange={e => setNewListPrivate(e.target.checked)} />
                <div className="toggle-track"><div className="toggle-thumb" /></div>
              </label>
            </div>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={closeCreateListModal}>Cancel</button>
              <button className="btn-save" disabled={!newListName.trim()} onClick={handleCreateList}>
                Create list
              </button>
            </div>
          </div>
        </div>
      )}
      {pendingAddCard && (
        <AddCardConfirmModal
          card={pendingAddCard.card}
          lists={lists}
          defaultListId={pendingAddCard.defaultListId}
          onConfirm={handleConfirmAddCard}
          onClose={() => setPendingAddCard(null)}
          saving={saving}
        />
      )}
      {logoModalList && (
        <ListLogoModal
          list={logoModalList}
          cards={cards}
          onSave={(url) => {
            updateListLogo(logoModalList.id, url);
            setLogoModalList(null);
          }}
          onClose={() => setLogoModalList(null)}
        />
      )}
      {loginModalOpen && (
        <AuthModal
          onClose={() => setLoginModalOpen(false)}
          onAuth={(session, user) => {
            setAuthUser({ userId: user.id, email: user.email, role: user.role });
            setLoginModalOpen(false);
          }}
        />
      )}

      {toast.msg && (
        <div className={`toast${toast.err?' err':''}${toast.action?' has-action':''}`}>
          {toast.msg}
          {toast.action && (
            <button
              type="button"
              className="toast-action-btn"
              onClick={() => { clearTimeout(toastRef.current); setToast({ msg:'', err:false, action:null }); toast.action.onClick(); }}
            >{toast.action.label}</button>
          )}
        </div>
      )}
      <CookieBanner />
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('app')).render(<App />);
