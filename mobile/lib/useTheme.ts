import { createContext, useContext } from 'react';
import { Theme, THEMES, ThemeType } from '@/lib/theme';

export const ThemeContext = createContext<{
  current: ThemeType;
  theme: Theme;
  customTheme: Theme;
  setTheme: (theme: ThemeType) => Promise<void>;
  setCustomTheme: (theme: Partial<Theme> | Theme) => Promise<void>;
}>({
  current: 'obsidian',
  theme: THEMES.obsidian,
  customTheme: THEMES.obsidian,
  setTheme: async () => {},
  setCustomTheme: async () => {},
});

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
