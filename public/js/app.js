function App() {
  const { useState, useEffect } = React;
  const STORAGE_KEY = `tcg-vault-state-${CLIENT_ID}`;
  const THEME_PRESETS = {
    obsidian: {
      bg: '#0f1117', bg2: '#181c27', bg3: '#1e2336', bg4: '#252a3f',
      gold: '#c9a84c', gold2: '#e8c97a', gold3: '#f5e0a8',
      text: '#e8e4d9', text2: '#9b9486', text3: '#6b6660',
      green: '#4caf82', red: '#e05c5c', blue: '#5b8ef0', purple: '#9b7fe8',
      border: '#2e3347', border2: '#3a4060',
    },
    ivory: {
      bg: '#f4f2ec', bg2: '#ebe8df', bg3: '#e4dfd2', bg4: '#dcd4c2',
      gold: '#2f7f73', gold2: '#3d9487', gold3: '#1f6c61',
      text: '#232015', text2: '#615946', text3: '#8b806c',
      green: '#2d8f63', red: '#c84f4f', blue: '#3f78d4', purple: '#7565b8',
      border: '#ccc4b2', border2: '#b6ad97',
    },
    forest: {
      bg: '#0f1814', bg2: '#18251f', bg3: '#223329', bg4: '#2a4032',
      gold: '#d0ad57', gold2: '#eccf84', gold3: '#fae7b8',
      text: '#e9f0e7', text2: '#a7baa4', text3: '#6d876e',
      green: '#5ec18b', red: '#de6c58', blue: '#6ea5f2', purple: '#9e8ae0',
      border: '#32503d', border2: '#40664d',
    },
    sunset: {
      bg: '#1e1316', bg2: '#2b1b20', bg3: '#3a2429', bg4: '#4a2d33',
      gold: '#ff9b54', gold2: '#ffbf77', gold3: '#ffd6a3',
      text: '#f6e8df', text2: '#ccad9a', text3: '#9e7f6e',
      green: '#70c49a', red: '#f56e62', blue: '#6f96e8', purple: '#b985d6',
      border: '#5b3941', border2: '#71464f',
    },
    aurora: {
      bg: '#101626', bg2: '#172039', bg3: '#1d2b49', bg4: '#23365b',
      gold: '#68d6ff', gold2: '#9be7ff', gold3: '#c9f4ff',
      text: '#edf5ff', text2: '#b2c4da', text3: '#7d91ab',
      green: '#65d8b5', red: '#ff7e8b', blue: '#7ab0ff', purple: '#b198ff',
      border: '#314566', border2: '#3d5580',
    },
    graphite: {
      bg: '#121212', bg2: '#1b1b1d', bg3: '#242428', bg4: '#2d2d33',
      gold: '#f2c879', gold2: '#ffdca3', gold3: '#ffeac3',
      text: '#f1f1f2', text2: '#b8b8be', text3: '#8e8e97',
      green: '#6ecf98', red: '#ef7a7a', blue: '#7ca8ff', purple: '#b59ae8',
      border: '#3d3d45', border2: '#4b4b56',
    },
    rosewood: {
      bg: '#1a1014', bg2: '#26171e', bg3: '#322029', bg4: '#402832',
      gold: '#f0b27a', gold2: '#f6c99a', gold3: '#fde1c3',
      text: '#f9ebe8', text2: '#d1b2aa', text3: '#a07f79',
      green: '#8cc8a8', red: '#f07f7f', blue: '#8cabf0', purple: '#c19cdc',
      border: '#543642', border2: '#694552',
    },
    glacier: {
      bg: '#f1f7fb', bg2: '#e6f0f7', bg3: '#d9e8f3', bg4: '#cbdfed',
      gold: '#2d6b8f', gold2: '#3f85aa', gold3: '#5aa2c7',
      text: '#1d2b35', text2: '#415766', text3: '#6d8190',
      green: '#2f8f75', red: '#c45462', blue: '#3f78d4', purple: '#7b68c2',
      border: '#b7ccdb', border2: '#9eb8cc',
    },
    lavender: {
      bg: '#d4cde5', bg2: '#f0ebfc', bg3: '#e6e0f9', bg4: '#dcd4f5',
      gold: '#8b7cf6', gold2: '#a699f8', gold3: '#c1b5fa',
      text: '#2d1b69', text2: '#5a4a8c', text3: '#8b7bb0',
      green: '#7cb518', red: '#e63946', blue: '#457b9d', purple: '#9d4edd',
      border: '#d0c4e8', border2: '#b8a8d4',
    },
    mint: {
      bg: '#f0fdf4', bg2: '#e6f9ea', bg3: '#d3f0dd', bg4: '#c0e6cf',
      gold: '#059669', gold2: '#10b981', gold3: '#34d399',
      text: '#064e3b', text2: '#065f46', text3: '#047857',
      green: '#16a34a', red: '#dc2626', blue: '#2563eb', purple: '#7c3aed',
      border: '#a7f3d0', border2: '#6ee7b7',
    },
    peach: {
      bg: '#fef7ed', bg2: '#fdf3e7', bg3: '#fce7d3', bg4: '#f9d3b4',
      gold: '#ea580c', gold2: '#f97316', gold3: '#fb923c',
      text: '#9a3412', text2: '#c2410c', text3: '#ea580c',
      green: '#16a34a', red: '#dc2626', blue: '#2563eb', purple: '#9333ea',
      border: '#fed7aa', border2: '#fdba74',
    },
    sky: {
      bg: '#f0f9ff', bg2: '#e0f2fe', bg3: '#bae6fd', bg4: '#7dd3fc',
      gold: '#0369a1', gold2: '#0284c7', gold3: '#0ea5e9',
      text: '#0c4a6e', text2: '#075985', text3: '#0369a1',
      green: '#059669', red: '#dc2626', blue: '#1d4ed8', purple: '#7c3aed',
      border: '#7dd3fc', border2: '#38bdf8',
    },
    lilac: {
      bg: '#faf5ff', bg2: '#f3e8ff', bg3: '#e9d5ff', bg4: '#d8b4fe',
      gold: '#a855f7', gold2: '#c084fc', gold3: '#d946ef',
      text: '#581c87', text2: '#7c2d92', text3: '#a855f7',
      green: '#16a34a', red: '#dc2626', blue: '#2563eb', purple: '#c026d3',
      border: '#d8b4fe', border2: '#c084fc',
    },
    sage: {
      bg: '#f7f9f7', bg2: '#eff2ef', bg3: '#e5e9e5', bg4: '#dadedb',
      gold: '#16a34a', gold2: '#22c55e', gold3: '#4ade80',
      text: '#14532d', text2: '#166534', text3: '#15803d',
      green: '#16a34a', red: '#dc2626', blue: '#2563eb', purple: '#7c3aed',
      border: '#bbf7d0', border2: '#86efac',
    },
  };
  const THEME_VAR_KEYS = Object.keys(THEME_PRESETS.obsidian);

  function normalizeHex(value, fallback) {
    const raw = String(value || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
      const r = raw[1];
      const g = raw[2];
      const b = raw[3];
      return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
    return fallback;
  }

  function normalizeCustomTheme(input) {
    const base = THEME_PRESETS.obsidian;
    const next = {};
    THEME_VAR_KEYS.forEach((key) => {
      next[key] = normalizeHex(input?.[key], base[key]);
    });
    return next;
  }

  const THEME_OPTIONS = [
    { id: 'obsidian', label: 'Obsidian Gold' },
    { id: 'ivory', label: 'Ivory Mint' },
    { id: 'forest', label: 'Forest Atlas' },
    { id: 'sunset', label: 'Sunset Ember' },
    { id: 'aurora', label: 'Aurora Drift' },
    { id: 'graphite', label: 'Graphite Glow' },
    { id: 'rosewood', label: 'Rosewood Dust' },
    { id: 'glacier', label: 'Glacier Tide' },
    { id: 'lavender', label: 'Lavender Dream' },
    { id: 'mint', label: 'Mint Breeze' },
    { id: 'peach', label: 'Peach Blossom' },
    { id: 'sky', label: 'Sky Horizon' },
    { id: 'lilac', label: 'Lilac Whisper' },
    { id: 'sage', label: 'Sage Meadow' },
    { id: 'custom', label: 'Custom Colors' },
  ];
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
      const cached = JSON.parse(localStorage.getItem('tcgvault.exchangeRates') || 'null');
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
  const [previewCard, setPreviewCard] = useState(null);
  const [previewVariants, setPreviewVariants] = useState([]);
  const openPreview = (card, variants) => { setPreviewCard(card); setPreviewVariants(Array.isArray(variants) ? variants : []); };
  const [tutorialOpen, setTutorialOpen] = useState(() => !localStorage.getItem('tcgvault.tutorialDone'));
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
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
  const [connected, setConnected] = useState(false);
  const [newIds, setNewIds] = useState(new Set());
  const [toast, setToast] = useState({ msg:'', err:false, action:null });
  const toastRef = useRef();
  const [pendingAddCard, setPendingAddCard] = useState(null); // { card, defaultListId }
  const [logoModalList, setLogoModalList] = useState(null);
  const [friendRequestCount, setFriendRequestCount] = useState(0);
  const [newPostsCount, setNewPostsCount] = useState(0);
  const [notifPanelOpen, setNotifPanelOpen] = useState(false);
  const [notifItems, setNotifItems] = useState([]);
  const [notifUnread, setNotifUnread] = useState(0);
  const [notifLoading, setNotifLoading] = useState(false);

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
  const lists = [...listMap.values()].map(list => ({
    ...list,
    cardCount: cards.filter(c => getCardListId(c) === list.id).length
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
  } = useSearchState({ cards, isWishlistCard });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ tab, activeList, targetList, manualLists, theme, customTheme, currency }));
  }, [tab, activeList, targetList, manualLists, theme, customTheme, currency]);

  // Fetch exchange rates from Frankfurter (free, no key). Rates are relative to 1 EUR.
  useEffect(() => {
    const RATES_KEY = 'tcgvault.exchangeRates';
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

  // Sync user profile (nickname + pfp) to server so others can find them.
  useEffect(() => {
    const trimmed = String(nickname || '').trim();
    if (!trimmed) return;
    const timer = setTimeout(() => {
      API.upsertUser(trimmed, profilePicture || '').catch(() => {});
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

  // Poll / refresh pending friend request count (incoming only for badge).
  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      try {
        const sincePosts = localStorage.getItem('tcgvault.lastSeenPosts') || new Date(Date.now() - 7 * 86400000).toISOString();
        const sinceFriends = localStorage.getItem('tcgvault.lastSeenFriends') || new Date(Date.now() - 7 * 86400000).toISOString();
        const n = await API.getNotifications({ sincePosts, sinceFriends });
        if (cancelled || !n || n.error) return;
        setFriendRequestCount(Number(n.incomingRequests) || 0);
        setNewPostsCount(Number(n.newPosts) || 0);
        const newFriends = Array.isArray(n.newFriends) ? n.newFriends : [];
        // Toast for each brand-new accepted friend (once per session).
        const seenKey = 'tcgvault.seenNewFriendIds';
        const seen = new Set(JSON.parse(sessionStorage.getItem(seenKey) || '[]'));
        for (const f of newFriends) {
          if (!seen.has(f.userId)) {
            seen.add(f.userId);
            showToast(`♦ ${f.nickname || 'Someone'} accepted your friend request.`);
          }
        }
        sessionStorage.setItem(seenKey, JSON.stringify(Array.from(seen)));
        // Toast on new incoming request count rising.
        const prevIncoming = Number(sessionStorage.getItem('tcgvault.lastIncoming') || '0');
        if (n.incomingRequests > prevIncoming) {
          showToast(`♦ You have ${n.incomingRequests} friend request${n.incomingRequests === 1 ? '' : 's'}.`);
        }
        sessionStorage.setItem('tcgvault.lastIncoming', String(n.incomingRequests));
        // Toast on new posts count rising.
        const prevPosts = Number(sessionStorage.getItem('tcgvault.lastNewPosts') || '0');
        if (n.newPosts > prevPosts && n.newPosts > 0) {
          showToast(`✦ ${n.newPosts} new post${n.newPosts === 1 ? '' : 's'} from your friends.`);
        }
        sessionStorage.setItem('tcgvault.lastNewPosts', String(n.newPosts));
      } catch {}
    }
    refresh();
    const id = setInterval(refresh, 30000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  // Poll notification inbox unread count every 60s.
  useEffect(() => {
    let cancelled = false;
    async function refreshInbox() {
      try {
        const res = await API.getNotificationInbox({ limit: 50 });
        if (cancelled || !res || res.error) return;
        setNotifItems(res.items || []);
        setNotifUnread(res.unreadCount || 0);
      } catch {}
    }
    refreshInbox();
    const id = setInterval(refreshInbox, 60000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  async function openNotifPanel() {
    setNotifPanelOpen(true);
    setNotifLoading(true);
    try {
      const res = await API.getNotificationInbox({ limit: 50 });
      if (res && !res.error) {
        setNotifItems(res.items || []);
        setNotifUnread(res.unreadCount || 0);
      }
    } catch {}
    setNotifLoading(false);
  }

  async function handleMarkNotifRead(ids) {
    try {
      await API.markNotificationsRead(ids);
      setNotifItems(prev => prev.map(n => ids.includes(n._id) ? { ...n, read: true } : n));
      setNotifUnread(prev => Math.max(0, prev - ids.length));
    } catch {}
  }

  async function handleMarkAllNotifRead() {
    try {
      await API.markAllNotificationsRead();
      setNotifItems(prev => prev.map(n => ({ ...n, read: true })));
      setNotifUnread(0);
    } catch {}
  }

  async function handleClearAllNotifs() {
    try {
      await API.clearAllNotifications();
      setNotifItems([]);
      setNotifUnread(0);
    } catch {}
  }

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

  function compactIdentityPart(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function baseApiId(value) {
    return String(value || '').trim().split('@')[0].split('|')[0];
  }

  function deriveCardId(card) {
    const explicit = String(card?.cardId || '').trim();
    if (explicit) return explicit;
    const apiId = String(card?.apiId || '').trim();
    if (apiId) return apiId;
    const game = compactIdentityPart(card?.game || 'MTG') || 'mtg';
    const setCode = compactIdentityPart(card?.setCode || card?.set || '') || 'set';
    const number = compactIdentityPart(card?.number || card?.localId || card?.cardSetId || '') || 'na';
    const name = compactIdentityPart(card?.name || '') || 'card';
    const lang = compactIdentityPart(card?.language || 'EN') || 'en';
    const foil = card?.foil ? 'foil' : 'normal';
    return `${game}:${setCode}:${number}:${name}:${lang}:${foil}`;
  }

  function deriveGroupId(card) {
    const explicit = String(card?.groupId || '').trim();
    if (explicit) return explicit;
    const printKey = String(card?.printKey || '').trim();
    if (printKey) return printKey;
    const variantGroupKey = String(card?.variantGroupKey || '').trim();
    if (variantGroupKey) return variantGroupKey;
    const base = baseApiId(card?.apiId);
    if (base) return base;
    const game = compactIdentityPart(card?.game || 'MTG') || 'mtg';
    const setCode = compactIdentityPart(card?.setCode || card?.set || '') || 'set';
    const number = compactIdentityPart(card?.number || card?.localId || card?.cardSetId || '') || 'na';
    const name = compactIdentityPart(card?.name || '') || 'card';
    return `${game}:${setCode}:${number}:${name}`;
  }

  function withIdentity(card) {
    return {
      ...card,
      cardId: deriveCardId(card),
      groupId: deriveGroupId(card),
      oracleId: String(card?.oracleId || ''),
    };
  }

  function cardMatches(a, b) {
    if (!a || !b) return false;
    const aCardId = deriveCardId(a);
    const bCardId = deriveCardId(b);
    if (aCardId && bCardId) return aCardId === bCardId;
    if (a.apiId && b.apiId) return a.apiId === b.apiId;
    return a.name === b.name && a.set === b.set && a.game === b.game;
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
    console.log('[addCardToList] received card:', {
      name: card.name,
      apiId: card.apiId,
    });
    console.log('[addCardToList] identifiedCard:', {
      name: identifiedCard.name,
      cardId: identifiedCard.cardId,
      apiId: identifiedCard.apiId,
    });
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
      const existingId = card._id || findExistingCard(card, listId)?._id;
      let saved;
      if (existingId) {
        const { _id, ...updateData } = payload;
        saved = await API.updateCard(existingId, updateData);
      } else {
        const { _id, ...insertData } = payload;
        saved = await API.addCard(insertData);
      }
      if (!saved || saved.error) throw new Error(saved?.error || 'Could not add card.');
      setCards(p => p.some(c => c._id === saved._id) ? p.map(c => c._id === saved._id ? saved : c) : [saved, ...p]);
      showToast(`${card.name} added to ${list.name}.`);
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

  function getCardTypeLabel(card) {
    const raw = String(card?.typeLine || '').trim();
    if (!raw) return '';
    const base = raw.split(/\s[—-]\s/)[0] || raw;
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
  const games = [...new Set(cards.map(c => c.game).filter(Boolean))];
  const listCounts = lists.reduce((acc, list) => {
    acc[list.name] = cards.filter(c => getCardListId(c) === list.id).length;
    return acc;
  }, {});

  function createList() {
    const name = newListName.trim();
    if (!name) return false;
    if (lists.some(l => l.name.toLowerCase() === name.toLowerCase())) {
      showToast('List already exists.', true);
      return false;
    }
    const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `l_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
    setManualLists(p => [...p, { id, name, isWishlist: false, isPrivate: newListPrivate }]);
    setNewListName('');
    setNewListPrivate(false);
    setActiveList(id);
    setTargetList(id);
    showToast(`Created list ${name}.`);
    return true;
  }

  function handleCreateList() {
    if (createList()) {
      setCreateListOpen(false);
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
        connected={connected}
        nickname={nickname}
        profilePicture={profilePicture}
        onOpenSettings={() => setTab('settings')}
        onNotificationsClick={openNotifPanel}
        notificationCount={notifUnread}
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
        setTab={setTab}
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
          validCardBinderUrls={validCardBinderUrls}
          getCardBinderUrl={getCardBinderUrl}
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
          onOpenCreateList={() => setCreateListOpen(true)}
          initialQuery={pendingSearchQuery}
          onInitialQueryConsumed={() => setPendingSearchQuery(null)}
        />
      )}

      {tab === 'scanner' && (
        <ScannerTab
          targetList={targetList}
          setTargetList={setTargetList}
          lists={lists}
          setManualLists={setManualLists}
          isInList={isInList}
          getExistingCard={findExistingCard}
          addCardToList={openAddCardConfirm}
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
          currentList={currentList}
          showToast={showToast}
          setModal={setModal}
          newIds={newIds}
          removeCardFromList={removeCardFromList}
          onPreviewCard={openPreview}
          onOpenCreateList={() => setCreateListOpen(true)}
          onEditListLogo={(list) => setLogoModalList(list)}
          onOpenShare={() => setShareOpen(true)}
          currency={currency}
          exchangeRates={exchangeRates}
        />
      )}

      {tab === 'socials' && (
        <SocialsTab
          nickname={nickname}
          showToast={showToast}
          onPreviewCard={setPreviewCard}
          newPostsCount={newPostsCount}
          onFeedViewed={() => {
            localStorage.setItem('tcgvault.lastSeenPosts', new Date().toISOString());
            sessionStorage.setItem('tcgvault.lastNewPosts', '0');
            setNewPostsCount(0);
          }}
          onFriendsViewed={() => {
            localStorage.setItem('tcgvault.lastSeenFriends', new Date().toISOString());
          }}
        />
      )}

      {/* Persist shared profile code across tab switches using sessionStorage */}
      {tab === 'shared' && <ViewShared />}

      {tab === 'settings' && (
        <SettingsTab
          nickname={nickname}
          onSaveNickname={handleRenameNickname}
          profilePicture={profilePicture}
          onSaveProfilePicture={setProfilePicture}
          theme={theme}
          setTheme={setTheme}
          themeOptions={THEME_OPTIONS}
          currency={currency}
          setCurrency={setCurrency}
          exchangeRates={exchangeRates}
          customTheme={customTheme}
          setCustomTheme={setCustomTheme}
          themePresets={THEME_PRESETS}
          onOpenProfileShare={() => setProfileShareOpen(true)}
          onRedoTutorial={() => { localStorage.removeItem('tcgvault.tutorialDone'); setTutorialOpen(true); }}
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
      {previewCard && <CardDetailsModal card={previewCard} variants={previewVariants} onClose={() => { setPreviewCard(null); setPreviewVariants([]); }} lists={lists} allCards={cards} defaultListId={targetList || getCardListId(previewCard) || lists[0]?.id || ''} onAddCard={addCardToList} onRemoveCard={removeCardFromList} />}
      {shareOpen && <ShareModal listName={lists.find(l => l.id === activeList)?.name || ''} listId={activeList} itemCount={activeCards.length} onClose={() => setShareOpen(false)} manualLists={manualLists} />}
      {profileShareOpen && <ShareModal profile onClose={() => setProfileShareOpen(false)} manualLists={manualLists} nickname={nickname} />}
      {createListOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setCreateListOpen(false)}>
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
              <button className="btn-cancel" onClick={() => { setCreateListOpen(false); setNewListName(''); setNewListPrivate(false); }}>Cancel</button>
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
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('app')).render(<App />);
