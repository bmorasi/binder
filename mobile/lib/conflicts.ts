import AsyncStorage from '@react-native-async-storage/async-storage';

export type ConflictPolicy = 'merge' | 'duplicate' | 'skip';

const CONFLICT_POLICY_KEY = 'tcg-vault-mobile-conflict-policy';

export async function getConflictPolicy(): Promise<ConflictPolicy> {
  const raw = await AsyncStorage.getItem(CONFLICT_POLICY_KEY);
  if (raw === 'duplicate' || raw === 'skip' || raw === 'merge') return raw;
  return 'merge';
}

export async function setConflictPolicy(policy: ConflictPolicy) {
  await AsyncStorage.setItem(CONFLICT_POLICY_KEY, policy);
}
