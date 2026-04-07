import AsyncStorage from '@react-native-async-storage/async-storage';

import { BinderCard } from '@/lib/api';

const LISTS_KEY = 'tcg-vault-mobile-manual-lists';

export type MobileList = {
  id: string;
  name: string;
  isWishlist: boolean;
};

const BASE_LISTS: MobileList[] = [
  { id: 'collection', name: 'collection', isWishlist: false },
  { id: 'wishlist', name: 'wishlist', isWishlist: true },
];

function makeId() {
  const rand = Math.random().toString(36).slice(2, 9);
  return `list_${Date.now().toString(36)}_${rand}`;
}

async function readStoredLists(): Promise<MobileList[]> {
  const raw = await AsyncStorage.getItem(LISTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as MobileList[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeStoredLists(lists: MobileList[]) {
  await AsyncStorage.setItem(LISTS_KEY, JSON.stringify(lists));
}

export async function getStoredLists(): Promise<MobileList[]> {
  return readStoredLists();
}

export async function getAllLists(cards: BinderCard[] = []): Promise<MobileList[]> {
  const stored = await readStoredLists();
  const byId = new Map<string, MobileList>();

  BASE_LISTS.forEach((list) => byId.set(list.id, list));
  stored.forEach((list) => {
    if (!list?.id || !list?.name) return;
    byId.set(list.id, { ...list, isWishlist: !!list.isWishlist });
  });
  cards.forEach((card) => {
    const id = String(card.listId || card.list || '').trim();
    const name = String(card.list || card.listId || '').trim();
    if (!id || !name) return;
    if (!byId.has(id)) {
      byId.set(id, { id, name, isWishlist: name.toLowerCase() === 'wishlist' });
    }
  });

  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function createList(name: string, isWishlist = false): Promise<MobileList[]> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('List name cannot be empty.');
  const stored = await readStoredLists();
  if ([...BASE_LISTS, ...stored].some((item) => item.name.toLowerCase() === trimmed.toLowerCase())) {
    throw new Error('List already exists.');
  }
  const next = [...stored, { id: makeId(), name: trimmed, isWishlist }];
  await writeStoredLists(next);
  return getAllLists();
}

export async function updateList(listId: string, patch: Partial<MobileList>): Promise<MobileList[]> {
  const stored = await readStoredLists();
  const next = stored.map((item) => item.id === listId ? { ...item, ...patch } : item);
  await writeStoredLists(next);
  return getAllLists();
}

export async function deleteList(listId: string): Promise<MobileList[]> {
  if (BASE_LISTS.some((item) => item.id === listId)) {
    throw new Error('Built-in lists cannot be deleted.');
  }
  const stored = await readStoredLists();
  await writeStoredLists(stored.filter((item) => item.id !== listId));
  return getAllLists();
}
