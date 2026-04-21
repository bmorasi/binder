import { Platform } from 'react-native';
import { getClientId } from './clientId';

export type BinderCard = {
  _id?: string;
  userId?: string;
  name: string;
  game?: string;
  set?: string;
  setCode?: string;
  imageUrl?: string;
  rarity?: string;
  language?: string;
  quantity?: number;
  condition?: string;
  foil?: boolean;
  notes?: string;
  priority?: 'high' | 'medium' | 'low';
  list?: string;
  listId?: string;
  apiId?: string;
  typeLine?: string;
  number?: string;
  description?: string;
};

export type BinderStats = {
  totalCards: number;
  totalCopies: number;
  foilCount: number;
  listCounts: Record<string, number>;
};

export type BinderSet = {
  id: string;
  name: string;
  code?: string;
  iconUrl?: string;
  releaseDate?: string;
  totalCards?: number;
  language?: string;
  game?: string;
};

export type SharedWishlist = {
  code: string;
  list: string;
  type?: 'snapshot' | 'live';
  cards: BinderCard[];
  createdAt: string;
};

export type ScanCardResponse = {
  source: 'ocr';
  game: string;
  queryUsed: string;
  queries: string[];
  matches: Array<BinderCard & {
    confidence?: number;
    confidencePct?: number;
    confidenceReason?: string;
  }>;
  bestConfidence?: number;
  bestConfidencePct?: number;
  ocrText?: string;
};

const envBaseUrl = (globalThis as any)?.process?.env?.EXPO_PUBLIC_API_BASE_URL as string | undefined;

function getDefaultBaseUrl() {
  if (Platform.OS === 'android') return 'http://10.0.2.2:3000';
  return 'http://localhost:3000';
}

export const API_BASE_URL = envBaseUrl || getDefaultBaseUrl();

function appendQuery(path: string, params: Record<string, string>) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) search.set(key, value);
  });
  const suffix = search.toString();
  return suffix ? `${path}?${suffix}` : path;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  // Always attach the mobile client id so the server can scope writes/reads
  // to this account. Without this, requests fall through to endpoints that
  // filter by `req.query.userId`, which would return or mutate other users' data.
  const clientId = await getClientId();
  const headers = new Headers(init?.headers || {});
  if (!headers.has('X-Client-Id')) headers.set('X-Client-Id', clientId);
  const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = data?.error || data?.message || `HTTP ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

type AddCardPayload = BinderCard & {
  listId: string;
  list: string;
  userId: string;
  condition?: string;
  foil?: boolean;
  notes?: string;
  priority?: 'high' | 'medium' | 'low';
  maxPrice?: number | null;
};

export const BinderApi = {
  getStats: (userId: string) => requestJson<BinderStats>(appendQuery('/api/stats', { userId })),
  getCards: (userId: string) => requestJson<BinderCard[]>(appendQuery('/api/cards', { userId })),
  getSets: (game: string, lang = 'EN') => requestJson<BinderSet[]>(appendQuery('/api/sets', { game, lang })),
  getSetCards: (game: string, setCode: string, lang = 'EN', setName = '') =>
    requestJson<BinderCard[]>(appendQuery('/api/set-cards', { game, setCode, setName, lang })),
  searchCards: (q: string, game = 'MTG', allGames = false, init?: RequestInit, limit?: number) =>
    requestJson<BinderCard[]>(appendQuery('/api/search-card', {
      q,
      game,
      allGames: allGames ? 'true' : '',
      limit: limit ? String(limit) : '',
    }), init),
  addCard: (payload: AddCardPayload) =>
    requestJson<BinderCard>('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteCard: (cardId: string, userId: string) =>
    requestJson<{ success: boolean }>(appendQuery(`/api/cards/${cardId}`, { userId }), { method: 'DELETE' }),
  updateCard: (cardId: string, payload: AddCardPayload) =>
    requestJson<BinderCard>(`/api/cards/${cardId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  createShare: (listId: string, list: string, userId: string, type: 'snapshot' | 'live' = 'snapshot') =>
    requestJson<{ code: string; type?: string; error?: string }>('/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ listId, list, userId, type }),
    }),
  getShare: (code: string) =>
    requestJson<SharedWishlist & { error?: string }>(`/api/share/${code}`),
  getLiveShareCards: (code: string) =>
    requestJson<BinderCard[]>(`/api/share/${code}/cards`),
  addCardToLiveShare: (code: string, card: Partial<BinderCard>) =>
    requestJson<BinderCard>(`/api/share/${code}/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(card),
    }),
  deleteCardFromLiveShare: (code: string, cardId: string) =>
    requestJson<{ success: boolean }>(`/api/share/${code}/cards/${cardId}`, { method: 'DELETE' }),
  scanCard: async (formData: FormData) => {
    const res = await fetch(`${API_BASE_URL}/api/scan-card`, {
      method: 'POST',
      body: formData,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const message = data?.error || data?.message || `HTTP ${res.status}`;
      throw new Error(message);
    }
    return data as ScanCardResponse;
  },
  scanFeedback: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean }>('/api/scan-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    }),
  getTcgplayerMarketPrice: (q: string, game = 'MTG', setCode = '', number = '') =>
    requestJson<{ marketPrice?: number; productName?: string }>(appendQuery('/api/tcgplayer/market-price', { q, game, setCode, number })),
  createShareWithProfile: (userId: string, type: 'snapshot' | 'live' | 'profile' = 'snapshot', list = '', listId = '', privateLists: string[] = [], nickname = '') =>
    requestJson<{ code: string; type?: string; error?: string }>('/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ listId, list, userId, type, privateLists, nickname }),
    }),
  getShareCards: (code: string) =>
    requestJson<BinderCard[]>(`/api/share/${code}/cards`),
  // Account linking: generate a code on this device (then enter it on another),
  // or adopt an account by entering a code generated on the primary device.
  generateLinkCode: (userId: string) =>
    requestJson<{ code: string; expiresAt: string }>('/api/account/link-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    }),
  adoptByCode: (code: string) =>
    requestJson<{ userId: string; error?: string }>('/api/account/adopt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }),
};
