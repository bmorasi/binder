const { useState, useEffect, useRef } = React;

const CONDITIONS = ['NM','LP','MP','HP','DMG'];
const LANGUAGES  = ['EN','DE','FR','IT','ES','PT','JP','KO','ZH','RU'];
const SET_LANGUAGES = ['EN','JP','KO','ZH','FR','DE'];
const TCG_GAMES  = ['MTG','Pokémon','Yu-Gi-Oh!','Lorcana','One Piece','Riftbound'];
const SEARCHABLE = new Set(['MTG','Pokémon','Yu-Gi-Oh!','Lorcana']);
const CLIENT_ID_KEY = 'tcg-vault-user-id';

function getClientId() {
  let id = localStorage.getItem(CLIENT_ID_KEY);
  if (!id) {
    id = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : `u_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
    localStorage.setItem(CLIENT_ID_KEY, id);
  }
  return id;
}

const CLIENT_ID = getClientId();

const NICKNAME_KEY = 'tcg-vault-nickname';
function getNickname() { return localStorage.getItem(NICKNAME_KEY) || ''; }
function saveNickname(name) { localStorage.setItem(NICKNAME_KEY, String(name || '').trim()); }

const PROFILE_PICTURE_KEY = 'tcg-vault-profile-picture';
function getProfilePicture() { return localStorage.getItem(PROFILE_PICTURE_KEY) || ''; }
function saveProfilePicture(url) { localStorage.setItem(PROFILE_PICTURE_KEY, String(url || '')); }

function appendQuery(url, params = {}) {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') q.set(key, value);
  });
  return q.toString() ? `${url}?${q.toString()}` : url;
}

async function requestJson(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = data?.error || data?.message || res.statusText || 'Request failed';
    throw new Error(err);
  }
  return data;
}

const API = {
  getCards:     (list, listId) => requestJson(appendQuery('/api/cards', { list, listId, userId: CLIENT_ID })),
  addCard:      (data) => requestJson('/api/cards', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ ...data, userId: CLIENT_ID }) }),
  updateCard:   (id,data) => requestJson(`/api/cards/${id}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ ...data, userId: CLIENT_ID }) }),
  deleteCard:   (id) => requestJson(appendQuery(`/api/cards/${id}`, { userId: CLIENT_ID }), { method:'DELETE' }),
  getStats:     () => requestJson(appendQuery('/api/stats', { userId: CLIENT_ID })),
  createShare:  (list, listId, type='snapshot', privateLists=[], nickname='') => requestJson('/api/share', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ list, listId, type, userId: CLIENT_ID, privateLists, nickname }) }),
  getShare:     (code) => requestJson(`/api/share/${code}`),
  getShareCards: (code) => requestJson(`/api/share/${code}/cards`),
  getLiveShareCards:      (code) => requestJson(`/api/share/${code}/cards`),
  addCardToLiveShare:     (code, card) => requestJson(`/api/share/${code}/cards`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(card) }),
  deleteCardFromLiveShare:(code, cardId) => requestJson(`/api/share/${code}/cards/${cardId}`, { method:'DELETE' }),
  searchCards:  (q, game='MTG', allGames=false, options={}, limit='') => requestJson(appendQuery('/api/search-card', {
    q,
    game,
    allGames: allGames ? 'true' : '',
    limit: limit ? String(limit) : '',
  }), options),
  scanCard: async (file, game='MTG', lang='EN', allGames=false) => {
    const form = new FormData();
    form.append('image', file);
    form.append('game', game);
    form.append('lang', lang);
    form.append('allGames', allGames ? 'true' : 'false');
    return requestJson('/api/scan-card', { method: 'POST', body: form });
  },
  scanFeedback: (payload) => requestJson('/api/scan-feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  }),
  uploadProfilePicture: (file) => {
    const form = new FormData();
    form.append('profilePicture', file);
    form.append('userId', CLIENT_ID);
    return requestJson('/api/profile-picture', { method: 'POST', body: form });
  },
  getSets:      (game, lang='EN') => requestJson(`/api/sets?game=${encodeURIComponent(game)}&lang=${encodeURIComponent(lang)}`),
  getSetCards:  (game, setCode, lang='EN', setName='') => requestJson(`/api/set-cards?game=${encodeURIComponent(game)}&setCode=${encodeURIComponent(setCode || '')}&setName=${encodeURIComponent(setName || '')}&lang=${encodeURIComponent(lang)}`),
  getTcgplayerMarketPrice: (q, game='MTG', setCode='', number='') => requestJson(appendQuery('/api/tcgplayer/market-price', {
    q,
    game,
    setCode,
    number,
  })),
};

function cmLink(name, game='Pokémon', setCode='') {
  const gameMap = {
    'MTG': 'Magic',
    'Pokémon': 'Pokemon',
    'Yu-Gi-Oh!': 'Yugioh',
    'Lorcana': 'Lorcana',
    'Riftbound': 'riftbound',
    'One Piece': 'OnePiece'
  };
  const gamePath = gameMap[game] || 'Pokemon';
  const searchStr = setCode ? `${name} ${setCode}` : name;
  return `https://www.cardmarket.com/en/${gamePath}/Products/Search?searchString=${encodeURIComponent(searchStr)}`;
}

function ebayLink(name) {
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(name + ' card')}&LH_Sold=1&LH_Complete=1`;
}

function formatCardSet(card) {
  const base = [card.game, card.set].filter(Boolean).join(' · ');
  const number = card.setCode && card.number ? `${card.setCode} ${card.number}` : '';
  return [base, number].filter(Boolean).join(base && number ? ' ' : '');
}

function normalizeRarityText(r = '') {
  return String(r).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function rarityBucket(game = '', rarity = '') {
  const s = normalizeRarityText(rarity);
  if (!s) return 'default';

  // High-end buckets first so "secret rare" does not collapse to plain "rare".
  if (
    s.includes('mythic') || s.includes('legendary') || s.includes('enchanted') ||
    s.includes('ghost') || s.includes('ultimate') || s.includes('starlight') ||
    s.includes('quartercentury') || s.includes('collectors') || s.includes('serialized') ||
    s === 'sec' || s.includes('secretrare') || s === 'sp'
  ) return 'mythic';

  if (
    s.includes('ultra') || s.includes('super') || s.includes('hyper') ||
    s.includes('double') || s.includes('illustration') || s.includes('alt') ||
    s === 'sr' || s === 'ur' || s === 'ar' || s === 'sir'
  ) return 'rare';

  if (s.includes('uncommon') || s === 'uc') return 'uncommon';
  if (s.includes('common') || s === 'c') return 'common';
  if (s.includes('rare') || s === 'r') return 'rare';

  return 'default';
}

function rarityRank(game = '', rarity = '') {
  const s = normalizeRarityText(rarity);
  const baseRanks = { common: 1, uncommon: 2, rare: 3, mythic: 4, default: 5 };

  // One Piece uses compact rarity codes heavily; rank those explicitly.
  if (String(game) === 'One Piece') {
    const onePieceRanks = {
      c: 1,
      uc: 2,
      r: 3,
      sr: 4,
      sec: 5,
      l: 6,
      sp: 7,
      tr: 8,
      don: 8,
    };
    if (onePieceRanks[s] !== undefined) return onePieceRanks[s];
  }

  return baseRanks[rarityBucket(game, rarity)] || 99;
}

function rarityClass(r = '', game = '') {
  const bucket = rarityBucket(game, r);
  if (bucket === 'mythic') return 'rarity-mythicrare';
  if (bucket === 'rare') return 'rarity-rare';
  if (bucket === 'uncommon') return 'rarity-uncommon';
  if (bucket === 'common') return 'rarity-common';
  return 'rarity-default';
}

function useDebounce(value, delay) {
  const [debouncedValue, setDebouncedValue] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebouncedValue(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debouncedValue;
}
