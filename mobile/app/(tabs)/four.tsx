import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { getNickname, setNickname as saveNickname } from '@/lib/session';
import { THEME_OPTIONS, ThemeType } from '@/lib/theme';
import { Theme } from '@/lib/theme';
import { useTheme } from '@/lib/useTheme';

const THEME_LABELS: Record<ThemeType, string> = {
  obsidian: 'Obsidian Gold',
  ivory: 'Ivory Mint',
  forest: 'Forest Atlas',
  sunset: 'Sunset Ember',
};

export default function SettingsScreen() {
  const { current: currentTheme, theme, setTheme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [nickname, setNickname] = useState('');
  const [draft, setDraft] = useState('');
  const [nicknameSaved, setNicknameSaved] = useState(false);

  useEffect(() => {
    getNickname().then((v) => {
      setNickname(v);
      setDraft(v);
    });
  }, []);

  async function commitNickname() {
    const trimmed = draft.trim();
    await saveNickname(trimmed);
    setNickname(trimmed);
    setNicknameSaved(true);
    setTimeout(() => setNicknameSaved(false), 1800);
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: 40 }}>

      {/* Profile */}
      <Text style={styles.sectionHeader}>Profile</Text>
      <View style={styles.card}>
        <Text style={styles.label}>Nickname</Text>
        <Text style={styles.hint}>Shown as your subtitle on the Lists screen</Text>
        <View style={styles.row}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder="Enter a nickname…"
            placeholderTextColor={theme.text3}
            maxLength={40}
            returnKeyType="done"
            onSubmitEditing={commitNickname}
          />
          <Pressable
            style={[styles.saveBtn, nicknameSaved && styles.saveBtnDone]}
            onPress={commitNickname}
          >
            <Text style={styles.saveBtnText}>{nicknameSaved ? '✓ Saved' : 'Save'}</Text>
          </Pressable>
        </View>
      </View>

      {/* Theme */}
      <Text style={styles.sectionHeader}>Theme</Text>
      <View style={styles.card}>
        <View style={styles.themeGrid}>
          {THEME_OPTIONS.map((id) => (
            <Pressable
              key={id}
              style={[styles.themeBtn, currentTheme === id && styles.themeBtnActive]}
              onPress={() => setTheme(id)}
            >
              <Text style={[styles.themeBtnText, currentTheme === id && styles.themeBtnTextActive]}>
                {currentTheme === id ? '● ' : '○ '}
                {THEME_LABELS[id]}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

    </ScrollView>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.bg, padding: 16, paddingTop: 20 },
    sectionHeader: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.text3,
      textTransform: 'uppercase',
      letterSpacing: 1,
      marginBottom: 8,
      marginTop: 20,
    },
    card: {
      backgroundColor: theme.bg2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 14,
      padding: 16,
    },
    label: { color: theme.text, fontSize: 14, fontWeight: '600', marginBottom: 2 },
    hint: { color: theme.text3, fontSize: 12, marginBottom: 10 },
    row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    input: {
      flex: 1,
      backgroundColor: theme.bg,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 9,
      paddingHorizontal: 12,
      paddingVertical: 8,
      color: theme.text,
      fontSize: 14,
    },
    saveBtn: {
      backgroundColor: theme.green,
      borderRadius: 9,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    saveBtnDone: { backgroundColor: theme.text3 },
    saveBtnText: { color: theme.bg, fontWeight: '700', fontSize: 13 },
    themeGrid: { gap: 8 },
    themeBtn: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingVertical: 12,
      paddingHorizontal: 14,
      backgroundColor: theme.bg,
    },
    themeBtnActive: { borderColor: theme.gold2, backgroundColor: theme.bg3 },
    themeBtnText: { color: theme.text2, fontSize: 14, fontWeight: '500' },
    themeBtnTextActive: { color: theme.gold2, fontWeight: '700' },
  });
}
