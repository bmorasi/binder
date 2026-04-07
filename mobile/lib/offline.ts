import AsyncStorage from '@react-native-async-storage/async-storage';

import { BinderCard, BinderSet, BinderStats } from '@/lib/api';

const CACHE_PREFIX = 'tcg-vault-mobile-cache';
const ACTION_QUEUE_KEY = 'tcg-vault-mobile-action-queue';

export type CachedBundle = {
  cards?: BinderCard[];
  stats?: BinderStats;
  sets?: BinderSet[];
  setCards?: BinderCard[];
};

export type PendingAction =
  | { id: string; type: 'add-card'; payload: { userId: string; card: BinderCard & { listId: string; list: string } } }
  | { id: string; type: 'delete-card'; payload: { userId: string; cardId: string } };

function cacheKey(scope: string) {
  return `${CACHE_PREFIX}:${scope}`;
}

function makeId(prefix: string) {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

async function readJson<T>(key: string): Promise<T | null> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeJson(key: string, data: unknown) {
  await AsyncStorage.setItem(key, JSON.stringify(data));
}

export async function getCachedCards(userId: string): Promise<BinderCard[] | null> {
  return readJson<BinderCard[]>(cacheKey(`cards:${userId}`));
}

export async function setCachedCards(userId: string, cards: BinderCard[]) {
  await writeJson(cacheKey(`cards:${userId}`), cards || []);
}

export async function getCachedStats(userId: string): Promise<BinderStats | null> {
  return readJson<BinderStats>(cacheKey(`stats:${userId}`));
}

export async function setCachedStats(userId: string, stats: BinderStats) {
  await writeJson(cacheKey(`stats:${userId}`), stats);
}

export async function getCachedSets(game: string, lang: string): Promise<BinderSet[] | null> {
  return readJson<BinderSet[]>(cacheKey(`sets:${game}:${lang}`));
}

export async function setCachedSets(game: string, lang: string, sets: BinderSet[]) {
  await writeJson(cacheKey(`sets:${game}:${lang}`), sets || []);
}

export async function getCachedSetCards(game: string, setRef: string, lang: string): Promise<BinderCard[] | null> {
  return readJson<BinderCard[]>(cacheKey(`setcards:${game}:${setRef}:${lang}`));
}

export async function setCachedSetCards(game: string, setRef: string, lang: string, cards: BinderCard[]) {
  await writeJson(cacheKey(`setcards:${game}:${setRef}:${lang}`), cards || []);
}

export async function getPendingActions(): Promise<PendingAction[]> {
  return (await readJson<PendingAction[]>(ACTION_QUEUE_KEY)) || [];
}

export async function enqueueAction(action: Omit<PendingAction, 'id'>) {
  const queue = await getPendingActions();
  queue.push({ ...action, id: makeId('qa') } as PendingAction);
  await writeJson(ACTION_QUEUE_KEY, queue);
}

export async function clearPendingActions() {
  await writeJson(ACTION_QUEUE_KEY, []);
}

export async function replacePendingActions(actions: PendingAction[]) {
  await writeJson(ACTION_QUEUE_KEY, actions);
}
