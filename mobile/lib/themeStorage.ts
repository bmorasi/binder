import AsyncStorage from '@react-native-async-storage/async-storage';
import { THEME_OPTIONS, THEME_PRESETS, Theme, ThemeType } from './theme';

const THEME_KEY = 'tcg-vault-mobile-theme';
const CUSTOM_THEME_KEY = 'tcg-vault-mobile-custom-theme';

const THEME_KEYS: Array<keyof Theme> = [
  'bg', 'bg2', 'bg3', 'bg4',
  'gold', 'gold2', 'gold3',
  'text', 'text2', 'text3',
  'green', 'red', 'blue', 'purple',
  'border', 'border2',
];

function normalizeHex(value: unknown, fallback: string): string {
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

function sanitizeTheme(input: Partial<Theme> | null | undefined): Theme {
  const fallback = THEME_PRESETS.obsidian;
  const next = { ...fallback };
  THEME_KEYS.forEach((key) => {
    next[key] = normalizeHex(input?.[key], fallback[key]);
  });
  return next;
}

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

export async function getCustomTheme(): Promise<Theme> {
  try {
    const stored = await AsyncStorage.getItem(CUSTOM_THEME_KEY);
    if (!stored) return { ...THEME_PRESETS.obsidian };
    return sanitizeTheme(JSON.parse(stored) as Partial<Theme>);
  } catch {
    return { ...THEME_PRESETS.obsidian };
  }
}

export async function setCustomTheme(nextTheme: Partial<Theme> | Theme): Promise<Theme> {
  const sanitized = sanitizeTheme(nextTheme);
  await AsyncStorage.setItem(CUSTOM_THEME_KEY, JSON.stringify(sanitized));
  return sanitized;
}
