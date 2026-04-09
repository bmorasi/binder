import FontAwesome from '@expo/vector-icons/FontAwesome';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import 'react-native-reanimated';

import { useColorScheme } from '@/components/useColorScheme';
import { ThemeContext } from '@/lib/useTheme';
import { Theme, THEMES, THEME_PRESETS, ThemeType } from '@/lib/theme';
import { getCustomTheme, getTheme, setCustomTheme as saveCustomTheme, setTheme as saveTheme } from '@/lib/themeStorage';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  initialRouteName: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
    ...FontAwesome.font,
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return <RootLayoutNav />;
}

function RootLayoutNav() {
  const colorScheme = useColorScheme();
  const [currentTheme, setCurrentTheme] = useState<ThemeType>('obsidian');
  const [customTheme, setCustomThemeState] = useState<Theme>({ ...THEME_PRESETS.obsidian });
  const [themeReady, setThemeReady] = useState(false);

  useEffect(() => {
    const loadTheme = async () => {
      const [theme, custom] = await Promise.all([getTheme(), getCustomTheme()]);
      setCurrentTheme(theme);
      setCustomThemeState(custom);
      setThemeReady(true);
    };
    loadTheme();
  }, []);

  const handleSetTheme = async (theme: ThemeType) => {
    setCurrentTheme(theme);
    await saveTheme(theme);
  };

  const handleSetCustomTheme = async (theme: Partial<Theme> | Theme) => {
    const merged = { ...customTheme, ...(theme || {}) };
    const saved = await saveCustomTheme(merged);
    setCustomThemeState(saved);
  };

  if (!themeReady) {
    return null;
  }

  const resolvedTheme = currentTheme === 'custom'
    ? customTheme
    : THEMES[currentTheme];

  return (
    <ThemeContext.Provider
      value={{
        current: currentTheme,
        theme: resolvedTheme,
        customTheme,
        setTheme: handleSetTheme,
        setCustomTheme: handleSetCustomTheme,
      }}
    >
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
          <Stack.Screen name="set-cards" options={{ title: 'Set Cards' }} />
          <Stack.Screen name="list-cards" options={{ title: 'List Cards' }} />
          <Stack.Screen name="card-details" options={{ title: 'Card Details' }} />
        </Stack>
      </ThemeProvider>
    </ThemeContext.Provider>
  );
}
