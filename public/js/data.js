const { useState, useEffect, useRef } = React;

const CONDITIONS = ['NM','LP','MP','HP','DMG'];
const LANGUAGES  = ['EN','DE','FR','IT','ES','PT','JP','KO','ZH','RU'];
const SET_LANGUAGES = ['EN','JP','KO','ZH','FR','DE'];
const TCG_GAMES  = ['Pokémon','One Piece','MTG','Lorcana','Riftbound'];
const SEARCHABLE = new Set(['MTG','Pokémon','Lorcana']);
const CLIENT_ID_KEY = 'mimix-user-id';
const CLIENT_ID_COOKIE = 'mimix-uid';

function setClientIdCookie(id) {
  const exp = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toUTCString();
  // Secure + SameSite=Strict: no cross-site leaks, HTTPS-only in production.
  // (Browsers silently accept Secure on http://localhost for dev.)
  const secure = (typeof location !== 'undefined' && location.protocol === 'https:') ? ';Secure' : '';
  document.cookie = `${CLIENT_ID_COOKIE}=${encodeURIComponent(id)};expires=${exp};path=/;SameSite=Strict${secure}`;
}

function getClientIdCookie() {
  const m = document.cookie.match(/(?:^|;\s*)mimix-uid=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function getClientId() {
  let id = localStorage.getItem(CLIENT_ID_KEY);
  if (!id) id = getClientIdCookie();
  if (!id) {
    id = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : `u_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
  }
  localStorage.setItem(CLIENT_ID_KEY, id);
  setClientIdCookie(id);
  return id;
}

function adoptUserId(newId) {
  localStorage.setItem(CLIENT_ID_KEY, newId);
  setClientIdCookie(newId);
  window.location.reload();
}

const CLIENT_ID = getClientId();

const LEGACY_NICKNAME_KEY = 'tcg-vault-nickname';
function getNicknameKey() { return `tcg-vault-nickname:${CLIENT_ID}`; }
function getNickname() {
  return localStorage.getItem(getNicknameKey()) || localStorage.getItem(LEGACY_NICKNAME_KEY) || '';
}
function saveNickname(name) {
  const trimmed = String(name || '').trim();
  localStorage.setItem(getNicknameKey(), trimmed);
  if (localStorage.getItem(LEGACY_NICKNAME_KEY) !== null) localStorage.removeItem(LEGACY_NICKNAME_KEY);
}

const LEGACY_PROFILE_PICTURE_KEY = 'tcg-vault-profile-picture';
function getProfilePictureKey() { return `tcg-vault-profile-picture:${CLIENT_ID}`; }
function getProfilePicture() {
  return localStorage.getItem(getProfilePictureKey()) || localStorage.getItem(LEGACY_PROFILE_PICTURE_KEY) || '';
}
function saveProfilePicture(url) {
  const safe = String(url || '');
  localStorage.setItem(getProfilePictureKey(), safe);
  if (localStorage.getItem(LEGACY_PROFILE_PICTURE_KEY) !== null) localStorage.removeItem(LEGACY_PROFILE_PICTURE_KEY);
}

function appendQuery(url, params = {}) {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') q.set(key, value);
  });
  return q.toString() ? `${url}?${q.toString()}` : url;
}

// ── Identity bootstrap ───────────────────────────────────────────────────────
// Every browser gets a real Supabase session (anonymous until the user signs in
// with an email). The server no longer trusts the old random X-Client-Id.
// Data created under the old random id is moved onto the verified account once.
const LEGACY_CLAIMED_KEY = 'mimix-legacy-claimed';
let _sessionPromise = null;
let _authError = '';

// ── hCaptcha (invisible) ─────────────────────────────────────────────────────
// Supabase rejects sign-ins without a token when captcha protection is on.
// Tokens are single-use, so the widget is reset after every request.
let _hcaptchaLoad = null;
let _hcaptchaWidget = null;

function loadHcaptcha() {
  if (window.hcaptcha) return Promise.resolve();
  if (_hcaptchaLoad) return _hcaptchaLoad;
  _hcaptchaLoad = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://js.hcaptcha.com/1/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { _hcaptchaLoad = null; reject(new Error('Could not load the captcha. Check your connection or ad blocker.')); };
    document.head.appendChild(s);
  });
  return _hcaptchaLoad;
}

async function getCaptchaToken() {
  const siteKey = String(window.__APP_CONFIG?.captchaSiteKey || '').trim();
  if (!siteKey) return undefined; // captcha not configured
  await loadHcaptcha();
  if (_hcaptchaWidget === null) {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;bottom:0;left:0;';
    document.body.appendChild(host);
    _hcaptchaWidget = window.hcaptcha.render(host, { sitekey: siteKey, size: 'invisible' });
  }
  try {
    const { response } = await window.hcaptcha.execute(_hcaptchaWidget, { async: true });
    return response;
  } finally {
    try { window.hcaptcha.reset(_hcaptchaWidget); } catch {}
  }
}
window.getCaptchaToken = getCaptchaToken;

function ensureSession() {
  if (_sessionPromise) return _sessionPromise;
  _sessionPromise = (async () => {
    const supabase = window.__supabaseClient;
    if (!supabase) return null;
    try {
      let { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        const captchaToken = await getCaptchaToken();
        const res = await supabase.auth.signInAnonymously(captchaToken ? { options: { captchaToken } } : undefined);
        if (res.error) { _authError = res.error.message; console.warn('[auth] anonymous sign-in failed:', res.error.message); return null; }
        session = res.data.session;
      }
      const verifiedId = session?.user?.id;
      if (verifiedId && verifiedId !== CLIENT_ID) {
        if (!localStorage.getItem(LEGACY_CLAIMED_KEY)) {
          try {
            await fetch('/api/account/claim-legacy', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
              body: JSON.stringify({ legacyId: CLIENT_ID }),
            });
          } catch {}
          localStorage.setItem(LEGACY_CLAIMED_KEY, '1');
        }
        adoptUserId(verifiedId); // reloads once so CLIENT_ID matches the verified id
        return new Promise(() => {});
      }
      return session;
    } catch (err) {
      _authError = err?.message || String(err);
      console.warn('[auth] session bootstrap failed:', _authError);
      return null;
    }
  })();
  return _sessionPromise;
}

async function getAccessToken() {
  await ensureSession();
  try {
    const { data: { session } } = await window.__supabaseClient.auth.getSession();
    return session?.access_token || '';
  } catch { return ''; }
}

// socket.io `auth` callback: sends the verified token on every (re)connect.
window.getSocketAuth = (cb) => { getAccessToken().then((token) => cb({ token })); };

// fetch() that carries the verified Bearer token; use for any /api call that needs a user.
async function authedFetch(url, options = {}) {
  const token = await getAccessToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
  if (window.__priceSource && window.__priceSource !== 'auto') headers.set('X-Price-Source', window.__priceSource);
  return fetch(url, { ...options, headers });
}

async function requestJson(url, options = {}) {
  await ensureSession();
  const opts = { ...options };
  // Always attach the client id via header so it stops leaking through query
  // strings (access logs, Referer). FormData bodies keep their auto headers;
  // JSON bodies keep whatever the caller set.
  const headers = new Headers(opts.headers || {});
  // Attach Bearer token when available so auth works even when the HttpOnly
  // session cookie is not sent (e.g. SameSite=Strict on mobile browsers).
  if (!headers.has('Authorization') && window.__supabaseClient) {
    try {
      const { data: { session } } = await window.__supabaseClient.auth.getSession();
      if (session?.access_token) headers.set('Authorization', `Bearer ${session.access_token}`);
    } catch {}
  }
  if (window.__priceSource && window.__priceSource !== 'auto') headers.set('X-Price-Source', window.__priceSource);
  opts.headers = headers;
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    let err = data?.error || data?.message || res.statusText || 'Request failed';
    if (res.status === 401 && _authError) err = `Sign-in failed: ${_authError}`;
    const wrapped = new Error(err);
    wrapped.payload = data;
    throw wrapped;
  }
  return data;
}

const API = {
  getCards:     (list, listId) => requestJson(appendQuery('/api/cards', { list, listId })),
  addCard:      (data) => requestJson('/api/cards', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ ...data, userId: CLIENT_ID }) }),
  updateCard:   (id,data) => requestJson(`/api/cards/${id}`, { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ ...data, userId: CLIENT_ID }) }),
  deleteCard:   (id) => requestJson(`/api/cards/${id}`, { method:'DELETE' }),
  getDecks:     () => requestJson('/api/decks'),
  getBrowseDecks: ({ game = '', format = '', q = '', limit = 24 } = {}) => requestJson(appendQuery('/api/decks/browse', {
    game,
    format,
    q,
    limit,
    userId: CLIENT_ID,
  })),
  createDeck:   (payload = {}) => requestJson('/api/decks', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ ...payload, userId: CLIENT_ID }),
  }),
  updateDeck:   (id, payload = {}) => requestJson(`/api/decks/${encodeURIComponent(id)}`, {
    method:'PATCH', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ ...payload, userId: CLIENT_ID }),
  }),
  deleteDeck:   (id) => requestJson(`/api/decks/${encodeURIComponent(id)}`, { method:'DELETE' }),
  getDeckRules: (game = 'One Piece', format = 'Standard') => requestJson(appendQuery('/api/decks/rules', {
    game,
    format,
  })),
  getGlobalDeckMeta: ({ game = '', format = '', sinceDays = '', topCards = 20, topTypes = 20 } = {}) => requestJson(appendQuery('/api/decks/meta/global', {
    game,
    format,
    sinceDays,
    topCards,
    topTypes,
  })),
  validateDeck: (id) => requestJson(`/api/decks/${encodeURIComponent(id)}/validate`),
  exportDeck:   (id, format = 'json') => requestJson(appendQuery(`/api/decks/${encodeURIComponent(id)}/export`, { format })),
  importDeck:   (payload = {}) => requestJson('/api/decks/import', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ ...payload, userId: CLIENT_ID }),
  }),
  importDeckInto: (id, payload = {}) => requestJson(`/api/decks/${encodeURIComponent(id)}/import`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ ...payload, userId: CLIENT_ID }),
  }),
  createDeckShare: (id) => requestJson(`/api/decks/${encodeURIComponent(id)}/share`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ userId: CLIENT_ID }),
  }),
  getDeckShare: (code) => requestJson(`/api/deck-share/${encodeURIComponent(code)}`),
  addDeckCard:  (id, card = {}) => requestJson(`/api/decks/${encodeURIComponent(id)}/cards`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ ...card, userId: CLIENT_ID }),
  }),
  updateDeckCard: (id, cardEntryId, payload = {}) => requestJson(`/api/decks/${encodeURIComponent(id)}/cards/${encodeURIComponent(cardEntryId)}`, {
    method:'PATCH', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ ...payload, userId: CLIENT_ID }),
  }),
  removeDeckCard: (id, cardEntryId) => requestJson(`/api/decks/${encodeURIComponent(id)}/cards/${encodeURIComponent(cardEntryId)}`, {
    method:'DELETE',
  }),
  getStats:     () => requestJson('/api/stats'),
  createShare:  (list, listId, type='snapshot', privateLists=[], nickname='') => requestJson('/api/share', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ list, listId, type, userId: CLIENT_ID, privateLists, nickname }) }),
  getShare:     (code) => requestJson(`/api/share/${code}`),
  getShareCards: (code) => requestJson(`/api/share/${code}/cards`),
  getShareLists: (code) => requestJson(`/api/share/${code}/lists`),
  getLiveShareCards:      (code) => requestJson(`/api/share/${code}/cards`),
  addCardToLiveShare:     (code, card) => requestJson(`/api/share/${code}/cards`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(card) }),
  deleteCardFromLiveShare:(code, cardId) => requestJson(`/api/share/${code}/cards/${cardId}`, { method:'DELETE' }),
  searchCards:  (q, game='MTG', allGames=false, options={}, limit='', offset='', lang='EN') => requestJson(appendQuery('/api/search-card', {
    q,
    game,
    lang,
    allGames: allGames ? 'true' : '',
    limit: limit ? String(limit) : '',
    offset: offset ? String(offset) : '',
  }), options).then((payload) => {
    // Server may respond with either a plain array (legacy / unpaginated) or
    // a pagination envelope {results,total,offset,limit,hasMore}. Callers of
    // `searchCards` always expect a plain array - unwrap here.
    if (Array.isArray(payload)) return payload;
    if (payload && Array.isArray(payload.results)) return payload.results;
    return [];
  }),
  searchCardsPaged: (q, game='MTG', allGames=false, options={}, limit=120, offset=0, lang='EN') => requestJson(appendQuery('/api/search-card', {
    q,
    game,
    lang,
    allGames: allGames ? 'true' : '',
    limit: String(Math.max(1, Number(limit) || 120)),
    offset: String(Math.max(0, Number(offset) || 0)),
  }), options).then((payload) => {
    if (payload && Array.isArray(payload.results)) return payload;
    // Legacy array response → synthesize an envelope.
    const arr = Array.isArray(payload) ? payload : [];
    return { results: arr, total: arr.length, offset: 0, limit: arr.length, hasMore: false };
  }),
  scanCard: async (file, game='', lang='EN') => {
    const form = new FormData();
    form.append('image', file);
    if (game) form.append('game', game);
    form.append('lang', lang);
    return requestJson('/api/scan-card', { method: 'POST', body: form });
  },
  // Free on-device reading: find each card in the photo (OpenCV.js), flatten it, and OCR the
  // card (Tesseract.js). Returns one text per card found; [] when OCR is unavailable.
  ocrCardImage: async (file, onStatus) => {
    const loadScript = (src) => new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src; el.async = true; el.onload = resolve; el.onerror = reject;
      document.head.appendChild(el);
    });
    const status = (m, p = 0) => { if (typeof onStatus === 'function') onStatus(m, p); };
    try {
      // 1) Photo -> pixels (max 2000px on the long side)
      const bitmap = await createImageBitmap(file);
      const k = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * k); canvas.height = Math.round(bitmap.height * k);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);

      // 2) Card detection (best effort: without it the whole photo is read)
      let cardCanvases = [];
      try {
        status('Finding card', 0.05);
        if (!window.cv) await loadScript('https://docs.opencv.org/4.10.0/opencv.js');
        let cv = window.cv;
        if (cv && typeof cv.then === 'function') cv = await cv;
        else if (cv && !cv.Mat) await new Promise((resolve) => { cv.onRuntimeInitialized = resolve; });
        window.cv = cv;
        const quads = window.CardVision.detectCards(cv, img.data, img.width, img.height);
        cardCanvases = quads.map((q) => {
          const w = window.CardVision.warpCard(cv, img.data, img.width, img.height, q);
          const c = document.createElement('canvas'); c.width = w.width; c.height = w.height;
          c.getContext('2d').putImageData(new ImageData(w.data, w.width, w.height), 0, 0);
          return c;
        });
      } catch { cardCanvases = []; }
      if (!cardCanvases.length) cardCanvases = [canvas];

      // 3) OCR: name/number bands first (cleaner text), then the whole card
      if (!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
      const worker = await window.Tesseract.createWorker('eng', 1, {
        logger: (m) => { if (m?.status) status(m.status, m.progress || 0); },
      });
      const crop = (src, y0, y1) => {
        const c = document.createElement('canvas');
        c.width = src.width * 2; c.height = Math.max(8, Math.round(src.height * (y1 - y0) * 2));
        const g = c.getContext('2d');
        g.filter = 'grayscale(1) contrast(1.4)';
        g.drawImage(src, 0, src.height * y0, src.width, src.height * (y1 - y0), 0, 0, c.width, c.height);
        return c;
      };
      const texts = [];
      try {
        for (const card of cardCanvases) {
          let text = '';
          await worker.setParameters({ tessedit_pageseg_mode: '6' });
          const whole = card === canvas;
          const bands = whole ? [] : [[0, 0.16], [0.55, 0.75], [0.72, 0.92], [0.88, 1]];
          for (const [y0, y1] of bands) {
            const { data } = await worker.recognize(crop(card, y0, y1));
            text += String(data?.text || '') + '\n';
          }
          await worker.setParameters({ tessedit_pageseg_mode: '11' });
          const { data } = await worker.recognize(card);
          text += String(data?.text || '');
          texts.push(text);
        }
      } finally {
        await worker.terminate();
      }
      return texts;
    } catch { return []; }
  },
  scanCardText: (text, game = '') => requestJson('/api/scan-text', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, game }),
  }),
  scanCardWithProgress: (file, game = '', lang = 'EN', onProgress) => new Promise(async (resolve, reject) => {
    const form = new FormData();
    form.append('image', file);
    if (game) form.append('game', game);
    form.append('lang', lang);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/scan-card', true);
    await ensureSession();
    // Attach Bearer token for mobile browsers where SameSite=Strict cookies may not be sent.
    try {
      const { data: { session } } = await (window.__supabaseClient?.auth.getSession() || Promise.resolve({ data: {} }));
      if (session?.access_token) xhr.setRequestHeader('Authorization', `Bearer ${session.access_token}`);
    } catch {}

    if (typeof onProgress === 'function') {
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const pct = Math.max(0, Math.min(100, Math.round((event.loaded / event.total) * 100)));
        onProgress(pct);
      };
    }

    xhr.onerror = () => reject(new Error('Network error during scan'));
    xhr.onload = () => {
      let data = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data || {});
        return;
      }

      reject(new Error(data?.error || data?.message || 'Failed to scan card'));
    };

    xhr.send(form);
  }),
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
  getSets: async (game, lang, sort = 'code', query = '') => {
    const url = `/api/sets?game=${encodeURIComponent(game)}&lang=${encodeURIComponent(lang)}&sort=${encodeURIComponent(sort)}${query ? `&q=${encodeURIComponent(query)}` : ''}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Failed to fetch sets');
    return res.json();
  },
  getSetCards:  (game, setCode, lang='EN', setName='') => requestJson(`/api/set-cards?game=${encodeURIComponent(game)}&setCode=${encodeURIComponent(setCode || '')}&setName=${encodeURIComponent(setName || '')}&lang=${encodeURIComponent(lang)}`),
  getSetCardVariants: (params = {}) => requestJson(appendQuery('/api/set-card-variants', {
    game: params.game || 'MTG',
    setCode: params.setCode || '',
    setName: params.setName || '',
    cardId: params.cardId || '',
    name: params.name || '',
    number: params.number || '',
    languages: Array.isArray(params.languages) ? params.languages.join(',') : (params.languages || ''),
  })),
  getTcgplayerMarketPrice: (q, game='MTG', setCode='', number='') => requestJson(appendQuery('/api/tcgplayer/market-price', {
    q,
    game,
    setCode,
    number,
  })),
  upsertUser: (nickname, profilePicture) => requestJson('/api/users/upsert', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, nickname, profilePicture }),
  }),
  searchUsers: (q) => requestJson(appendQuery('/api/users/search', { q, excludeId: CLIENT_ID })),
  getUser: (userId) => requestJson(`/api/users/${encodeURIComponent(userId)}`),
  submitFeedback: (message, category = 'general') => requestJson('/api/feedback', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, message, category }),
  }),
  syncLists: (lists) => requestJson('/api/lists', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, lists }),
  }),
  getMyLists: () => requestJson('/api/lists'),
  getUserSettings: () => requestJson('/api/users/settings'),
  saveUserSettings: (settings) => requestJson('/api/users/settings', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, settings: settings || {} }),
  }),
  uploadListLogo: (file) => {
    const form = new FormData();
    form.append('logo', file);
    form.append('userId', CLIENT_ID);
    return requestJson('/api/list-logo', { method: 'POST', body: form });
  },
  sendFriendRequest: (toUserId) => requestJson('/api/friends/request', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromUserId: CLIENT_ID, toUserId }),
  }),
  respondFriendRequest: (requestId, accept) => requestJson('/api/friends/respond', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, requestId, accept }),
  }),
  cancelFriendRequest: (requestId) => requestJson(
    `/api/friends/requests/${requestId}`,
    { method: 'DELETE' }
  ),
  getFriends: () => requestJson('/api/friends'),
  getFriendRequests: () => requestJson('/api/friends/requests'),
  removeFriend: (friendId) => requestJson(
    `/api/friends/${encodeURIComponent(friendId)}`,
    { method: 'DELETE' }
  ),
  getFriendLists: (friendId) => requestJson(
    appendQuery(`/api/friends/${encodeURIComponent(friendId)}/lists`, { viewerId: CLIENT_ID })
  ),
  createPost: ({ text, imageUrl, cardRef, deckRef } = {}) => requestJson('/api/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, text, imageUrl, cardRef, deckRef }),
  }),
  uploadPostImage: (file) => {
    const form = new FormData();
    form.append('image', file);
    form.append('userId', CLIENT_ID);
    return requestJson('/api/posts/image', { method: 'POST', body: form });
  },
  getFeed: ({ before, limit, scope, ranked, excludeIds } = {}) => requestJson(appendQuery('/api/posts/feed', {
    before,
    limit,
    scope: scope || 'friends',
    ranked: ranked ? '1' : '',
    excludeIds: Array.isArray(excludeIds) ? excludeIds.join(',') : (excludeIds || ''),
  })),
  logImpressions: (postIds) => requestJson('/api/posts/impressions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, postIds: Array.isArray(postIds) ? postIds : [] }),
  }),
  logFeedEvent: (postId, kind) => requestJson('/api/posts/feed-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, postId, kind }),
  }).catch(() => {}),
  getUserPosts: (userId) => requestJson(appendQuery(
    `/api/posts/user/${encodeURIComponent(userId)}`,
    { viewerId: CLIENT_ID }
  )),
  getUserReplies: (userId) => requestJson(appendQuery(
    `/api/posts/user/${encodeURIComponent(userId)}/replies`,
    { viewerId: CLIENT_ID }
  )),
  likePost: (postId) => requestJson(`/api/posts/${encodeURIComponent(postId)}/like`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID }),
  }),
  reportPost: (postId, reason = '', notes = '') => requestJson(`/api/posts/${encodeURIComponent(postId)}/report`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, reason, notes }),
  }),
  getBlocks: () => requestJson('/api/users/blocks'),
  blockUser: (userId) => requestJson(`/api/users/blocks/${encodeURIComponent(userId)}`, { method: 'POST' }),
  unblockUser: (userId) => requestJson(`/api/users/blocks/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  unreportPost: (postId) => requestJson(`/api/posts/${encodeURIComponent(postId)}/report`, {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID }),
  }),
  addPostComment: (postId, text) => requestJson(`/api/posts/${encodeURIComponent(postId)}/comments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, text }),
  }),
  deletePostComment: (postId, commentId) => requestJson(
    `/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: CLIENT_ID }) }
  ),
  restorePostComment: (postId, commentId) => requestJson(
    `/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/restore`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: CLIENT_ID }) }
  ),
  deletePost: (postId) => requestJson(
    `/api/posts/${encodeURIComponent(postId)}`,
    { method: 'DELETE' }
  ),
  getNotifications: ({ sincePosts, sinceFriends } = {}) => requestJson(
    appendQuery('/api/notifications', {
      sincePosts: sincePosts || '',
      sinceFriends: sinceFriends || '',
    })
  ),
  getNotificationInbox: ({ limit } = {}) => requestJson(
    appendQuery('/api/notifications/inbox', { limit: limit || '' })
  ),
  markNotificationsRead: (ids) => requestJson('/api/notifications/mark-read', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, ids }),
  }),
  markAllNotificationsRead: () => requestJson('/api/notifications/mark-all-read', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID }),
  }),
  clearAllNotifications: () => requestJson(
    '/api/notifications/clear-all',
    { method: 'DELETE' }
  ),
  getNotifPrefs: () => requestJson('/api/notification-prefs'),
  saveNotifPrefs: (prefs) => requestJson('/api/notification-prefs', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID, ...prefs }),
  }),
  getAppUpdates: () => requestJson('/api/app-updates'),
  listConventions: ({ mineOnly, attendingOnly, region } = {}) => requestJson(
    appendQuery('/api/conventions', {
      userId: CLIENT_ID,
      mineOnly: mineOnly ? '1' : '',
      attendingOnly: attendingOnly ? '1' : '',
      region: Array.isArray(region) ? region.join(',') : (region || ''),
    })
  ),
  getConventionRegions: () => requestJson('/api/conventions/regions'),
  createConvention: (payload) => requestJson('/api/conventions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, userId: CLIENT_ID }),
  }),
  setConventionAttendance: (id, attending) => requestJson(
    `/api/conventions/${encodeURIComponent(id)}/attend`,
    {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: CLIENT_ID, attending }),
    }
  ),
  deleteConvention: (id) => requestJson(
    appendQuery(`/api/conventions/${encodeURIComponent(id)}`, { userId: CLIENT_ID }),
    { method: 'DELETE' }
  ),
  createLinkCode: () => requestJson('/api/account/link-code', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: CLIENT_ID }),
  }),
  adoptLinkCode: (code, keepListKeys = null) => requestJson('/api/account/adopt', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, fromUserId: CLIENT_ID, keepListKeys: Array.isArray(keepListKeys) ? keepListKeys : undefined }),
  }),
};

const DISPLAY_CURRENCY_META = {
  usd: { id: 'usd', code: 'USD', symbol: '$', decimals: 2 },
  eur: { id: 'eur', code: 'EUR', symbol: '€', decimals: 2 },
  gbp: { id: 'gbp', code: 'GBP', symbol: '£', decimals: 2 },
  jpy: { id: 'jpy', code: 'JPY', symbol: '¥', decimals: 0 },
  cad: { id: 'cad', code: 'CAD', symbol: 'CA$', decimals: 2 },
  aud: { id: 'aud', code: 'AUD', symbol: 'A$', decimals: 2 },
};

function normalizeCurrencyCode(value = '') {
  const raw = String(value || '').trim().toUpperCase();
  if (!raw) return 'USD';
  if (raw === '$' || raw === 'US$') return 'USD';
  if (raw === '€' || raw === 'EUR') return 'EUR';
  if (raw === '£' || raw === 'GBP') return 'GBP';
  if (raw === '¥' || raw === 'JPY' || raw === 'JP¥') return 'JPY';
  if (raw === 'CAD' || raw === 'CA$' || raw === 'C$') return 'CAD';
  if (raw === 'AUD' || raw === 'A$') return 'AUD';
  return raw;
}

function getDisplayCurrencyMeta(currency = 'usd') {
  const id = String(currency || 'usd').toLowerCase();
  return DISPLAY_CURRENCY_META[id] || DISPLAY_CURRENCY_META.usd;
}

function convertCurrencyAmount(amount, fromCurrency = 'USD', toCurrency = 'USD', exchangeRates = null) {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount)) return 0;

  const from = normalizeCurrencyCode(fromCurrency || 'USD');
  const to = normalizeCurrencyCode(toCurrency || 'USD');
  if (from === to) return numericAmount;

  const rates = exchangeRates && typeof exchangeRates === 'object' ? exchangeRates : null;
  if (!rates || typeof rates.USD !== 'number' || rates.USD <= 0) return numericAmount;

  const fromRate = from === 'EUR' ? 1 : Number(rates[from] || 0);
  const toRate = to === 'EUR' ? 1 : Number(rates[to] || 0);
  if ((from !== 'EUR' && fromRate <= 0) || (to !== 'EUR' && toRate <= 0)) return numericAmount;

  const amountInEur = from === 'EUR' ? numericAmount : (numericAmount / fromRate);
  return to === 'EUR' ? amountInEur : (amountInEur * toRate);
}

function formatDisplayCurrency(value, currency = 'usd', options = {}) {
  const meta = getDisplayCurrencyMeta(currency);
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  const decimals = Number.isFinite(options.decimals) ? options.decimals : meta.decimals;
  return `${meta.symbol}${safe.toFixed(decimals)}`;
}

// Change between the two most recent price points of a card (same source and currency as the newest one).
// Returns { delta, pct, since } in the display currency, or null when there is no earlier point.
function computeCardPriceChange(card, currency = 'usd', exchangeRates = null) {
  const raw = Array.isArray(card?.priceHistory) ? card.priceHistory : [];
  const points = raw
    .map(e => ({ at: new Date(e?.recordedAt).getTime(), market: Number(e?.market), source: e?.source || '', currency: e?.currency || '' }))
    .filter(e => Number.isFinite(e.at) && Number.isFinite(e.market) && e.market > 0)
    .sort((a, b) => a.at - b.at);
  if (points.length < 2) return null;
  const latest = points[points.length - 1];
  const sameSeries = points.filter(p => p.source === latest.source && p.currency === latest.currency && p.at < latest.at);
  const prev = sameSeries[sameSeries.length - 1];
  if (!prev || prev.market <= 0) return null;
  const to = String(currency).toUpperCase();
  const from = latest.currency || 'USD';
  const delta = convertCurrencyAmount(latest.market - prev.market, from, to, exchangeRates);
  return { delta, pct: ((latest.market - prev.market) / prev.market) * 100, since: new Date(prev.at) };
}

function formatPriceChange(change, currency = 'usd') {
  if (!change) return '';
  const sign = change.delta > 0 ? '+' : change.delta < 0 ? '-' : '';
  const arrow = change.delta > 0 ? '▲' : change.delta < 0 ? '▼' : '■';
  const pct = Math.abs(change.pct).toFixed(1);
  return `${arrow} ${sign}${formatDisplayCurrency(Math.abs(change.delta), currency)} (${sign}${pct}%)`;
}

const GRADING_COMPANIES = ['PSA', 'BGS', 'CGC', 'SGC', 'TAG', 'GMA', 'HGA', 'Other'];

function cmLink(name, game='Pokémon', setCode='') {
  const gameMap = {
    'MTG': 'Magic',
    'Pokémon': 'Pokemon',
    'Lorcana': 'Lorcana',
    'Riftbound': 'Riftbound',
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
  if (String(game || '').trim().toLowerCase() === 'one piece'.toLowerCase()) {
    const onePieceRanks = {
      c: 1,
      uc: 2,
      r: 3,
      l: 4,
      sr: 5,
      sec: 6,
      sp: 7,
      manga: 8,
      tr: 9,
      pr: 10,
      event: 11,
      don: 12,
    };
    if (s.includes('manga')) return onePieceRanks.manga;
    if (s.includes('event')) return onePieceRanks.event;
    if (s.startsWith('don')) return onePieceRanks.don;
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

function rarityAbbr(r = '') {
  if (!r) return r;
  // Known abbreviations (space- or underscore-separated)
  const map = {
    'Special Illustration Rare': 'SIR',
    'Illustration Rare': 'IR',
    'Double Rare': 'RR',
    'Triple Rare': 'RRR',
    'Hyper Rare': 'HR',
    'Ultra Rare': 'UR',
    'Super Rare': 'SR',
    'Secret Rare': 'SEC',
    'Alt Art': 'AA',
    'Alternate Art': 'AA',
    'Full Art': 'FA',
    'Rainbow Rare': 'RR',
    'Amazing Rare': 'AR',
    'Shiny Rare': 'SR',
    'Quarter Century Secret Rare': 'QCSR',
    'Collectors Rare': 'CR',
    'Starlight Rare': 'SLR',
    'Ghost Rare': 'GR',
    'Ultimate Rare': 'UtR',
    'Mega_Attack_Rare': 'MAR',
  };
  const key = Object.keys(map).find(k => k.toLowerCase() === r.trim().toLowerCase());
  if (key) return map[key];
  // Already a single word/code - no abbreviation needed
  if (!r.trim().includes(' ') && !r.trim().includes('_')) return r;
  // Fallback: initials of each word (split on spaces or underscores)
  return r.trim().split(/[\s_]+/).map(w => w[0].toUpperCase()).join('');
}

function useDebounce(value, delay) {
  const [debouncedValue, setDebouncedValue] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebouncedValue(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debouncedValue;
}
