import AsyncStorage from '@react-native-async-storage/async-storage';

const CLIENT_ID_KEY = 'tcg-vault-mobile-user-id';

function createFallbackId() {
  const rand = Math.random().toString(36).slice(2, 10);
  return `m_${Date.now().toString(36)}_${rand}`;
}

export async function getClientId(): Promise<string> {
  const existing = await AsyncStorage.getItem(CLIENT_ID_KEY);
  if (existing) return existing;

  const id = createFallbackId();
  await AsyncStorage.setItem(CLIENT_ID_KEY, id);
  return id;
}

/** Overwrite the stored client id with the one from the linked web account. */
export async function adoptAccount(newUserId: string): Promise<void> {
  await AsyncStorage.setItem(CLIENT_ID_KEY, newUserId);
}
