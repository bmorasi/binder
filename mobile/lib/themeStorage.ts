import AsyncStorage from '@react-native-async-storage/async-storage';
import { THEME_OPTIONS, ThemeType } from './theme';

const THEME_KEY = 'tcg-vault-mobile-theme';

export async function getTheme(): Promise<ThemeType> {
  const stored = await AsyncStorage.getItem(THEME_KEY);
  if (stored && THEME_OPTIONS.includes(stored as ThemeType)) {
    return stored as ThemeType;
  }
  return 'obsidian'; // default
}

export async function setTheme(theme: ThemeType): Promise<void> {
  if (!THEME_OPTIONS.includes(theme)) {
    throw new Error('Invalid theme');
  }
  await AsyncStorage.setItem(THEME_KEY, theme);
}
