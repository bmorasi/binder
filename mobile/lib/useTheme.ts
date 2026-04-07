import { createContext, useContext } from 'react';
import { THEMES, ThemeType } from '@/lib/theme';

export const ThemeContext = createContext<{
  current: ThemeType;
  theme: typeof THEMES['obsidian'];
  setTheme: (theme: ThemeType) => Promise<void>;
}>({
  current: 'obsidian',
  theme: THEMES.obsidian,
  setTheme: async () => {},
});

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
