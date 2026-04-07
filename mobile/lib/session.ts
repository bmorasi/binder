import AsyncStorage from '@react-native-async-storage/async-storage';

const DEVICE_ID_KEY = 'tcg-vault-mobile-device-id';
const VAULT_KEY_KEY = 'tcg-vault-mobile-vault-key';

function generateId(prefix: string) {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export type SessionState = {
  deviceId: string;
  vaultKey: string;
  userId: string;
};

async function getOrCreate(key: string, prefix: string) {
  const existing = await AsyncStorage.getItem(key);
  if (existing) return existing;
  const created = generateId(prefix);
  await AsyncStorage.setItem(key, created);
  return created;
}

export async function getSessionState(): Promise<SessionState> {
  const [deviceId, vaultKey] = await Promise.all([
    getOrCreate(DEVICE_ID_KEY, 'dev'),
    getOrCreate(VAULT_KEY_KEY, 'vault'),
  ]);

  // No-account strategy: vaultKey acts as portable identity; user can transfer it across devices.
  return {
    deviceId,
    vaultKey,
    userId: vaultKey,
  };
}

export async function setVaultKey(value: string): Promise<SessionState> {
  const next = value.trim();
  if (!next) throw new Error('Vault key cannot be empty.');
  await AsyncStorage.setItem(VAULT_KEY_KEY, next);
  return getSessionState();
}

export async function rotateVaultKey(): Promise<SessionState> {
  const next = generateId('vault');
  await AsyncStorage.setItem(VAULT_KEY_KEY, next);
  return getSessionState();
}

const NICKNAME_KEY = 'tcg-vault-nickname';

export async function getNickname(): Promise<string> {
  const v = await AsyncStorage.getItem(NICKNAME_KEY);
  return v || '';
}

export async function setNickname(name: string): Promise<void> {
  await AsyncStorage.setItem(NICKNAME_KEY, String(name || '').trim());
}
