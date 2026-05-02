import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import { adoptAccount, getClientId } from '@/lib/clientId';
import { getNickname, setNickname as saveNickname } from '@/lib/session';
import { THEME_OPTIONS, THEME_PRESETS, Theme, ThemeType } from '@/lib/theme';
import { useTheme } from '@/lib/useTheme';
import { BinderApi } from '@/lib/api';

const THEME_LABELS: Record<ThemeType, string> = {
  obsidian: 'Obsidian Gold',
  ivory: 'Ivory Mint',
  forest: 'Forest Atlas',
  sunset: 'Sunset Ember',
  aurora: 'Aurora Drift',
  graphite: 'Graphite Glow',
  rosewood: 'Rosewood Dust',
  glacier: 'Glacier Tide',
  lavender: 'Lavender Dream',
  mint: 'Mint Breeze',
  peach: 'Peach Blossom',
  sky: 'Sky Horizon',
  lilac: 'Lilac Whisper',
  sage: 'Sage Meadow',
  custom: 'Custom Colors',
};

const CUSTOM_THEME_FIELDS: Array<{ key: keyof Theme; label: string }> = [
  { key: 'bg', label: 'Base Background' },
  { key: 'bg2', label: 'Surface 1' },
  { key: 'bg3', label: 'Surface 2' },
  { key: 'bg4', label: 'Surface 3' },
  { key: 'text', label: 'Primary Text' },
  { key: 'text2', label: 'Secondary Text' },
  { key: 'text3', label: 'Muted Text' },
  { key: 'gold', label: 'Primary Accent' },
  { key: 'gold2', label: 'Bright Accent' },
  { key: 'gold3', label: 'Soft Accent' },
  { key: 'border', label: 'Border' },
  { key: 'border2', label: 'Strong Border' },
  { key: 'green', label: 'Success' },
  { key: 'red', label: 'Danger' },
  { key: 'blue', label: 'Info' },
  { key: 'purple', label: 'Highlight' },
];

function normalizeHex(value: string, fallback: string): string {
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

export default function SettingsScreen() {
  const { current: currentTheme, theme, customTheme, setTheme, setCustomTheme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [nickname, setNickname] = useState('');
  const [draft, setDraft] = useState('');
  const [nicknameSaved, setNicknameSaved] = useState(false);
  const [profilePicture, setProfilePicture] = useState('');
  const [profilePictureDraft, setProfilePictureDraft] = useState('');
  const [profilePictureSaved, setProfilePictureSaved] = useState(false);
  const [profilePictureUploading, setProfilePictureUploading] = useState(false);
  const [customDraft, setCustomDraft] = useState<Theme>(customTheme);

  // â”€â”€ Notification preferences â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const NOTIF_PREF_KEYS = [
    { key: 'friend_request', label: 'Friend Requests' },
    { key: 'friend_accepted', label: 'Friend Accepted' },
    { key: 'new_comment', label: 'New Comments' },
    { key: 'new_post', label: 'New Posts from Friends' },
    { key: 'app_update', label: 'App Updates' },
    { key: 'convention_update', label: 'Convention Updates' },
  ] as const;
  const [notifPrefs, setNotifPrefs] = useState<Record<string, boolean>>({});
  const [notifPrefsSaved, setNotifPrefsSaved] = useState(false);
  // â”€â”€ End notification preferences â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  // â”€â”€ Link device â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const [currentDeviceId, setCurrentDeviceId] = useState('');
  const [linkCode, setLinkCode] = useState('');
  const [linkError, setLinkError] = useState('');
  const [linkSuccess, setLinkSuccess] = useState(false);
  const [linking, setLinking] = useState(false);
  const linkSuccessTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    getClientId().then(setCurrentDeviceId);
  }, []);

  useEffect(() => {
    // Load notification preferences
    getClientId().then(async (clientId) => {
      try {
        const prefs = await BinderApi.getNotifPrefs(clientId);
        if (prefs && typeof prefs === 'object') setNotifPrefs(prefs);
      } catch { /* silent fail â€” prefs UI still renders with defaults */ }
    });
  }, []);

  async function handleLinkDevice() {
    const code = linkCode.trim().toUpperCase();
    if (code.length !== 8) { setLinkError('Enter the 8-character code from the web app.'); return; }
    setLinkError('');
    setLinking(true);
    try {
      const result = await BinderApi.adoptByCode(code);
      if (result?.error) { setLinkError(result.error); return; }
      if (!result?.userId) { setLinkError('Invalid response from server.'); return; }
      await adoptAccount(result.userId);
      setCurrentDeviceId(result.userId);
      setLinkCode('');
      setLinkSuccess(true);
      if (linkSuccessTimer.current) clearTimeout(linkSuccessTimer.current);
      linkSuccessTimer.current = setTimeout(() => setLinkSuccess(false), 4000);
    } catch (err: any) {
      setLinkError(err?.message || 'Could not link device.');
    } finally {
      setLinking(false);
    }
  }
  // â”€â”€ End link device â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  useEffect(() => {
    getNickname().then((v) => {
      setNickname(v);
      setDraft(v);
    });
  }, []);

  useEffect(() => {
    // Load profile picture from storage
    const stored = localStorage?.getItem?.('profile-picture') || '';
    setProfilePicture(stored);
    setProfilePictureDraft(stored);
  }, []);

  useEffect(() => {
    setCustomDraft(customTheme);
  }, [customTheme]);

  async function commitNickname() {
    const trimmed = draft.trim();
    await saveNickname(trimmed);
    setNickname(trimmed);
    setNicknameSaved(true);
    setTimeout(() => setNicknameSaved(false), 1800);
  }

  async function commitProfilePicture() {
    const trimmed = profilePictureDraft.trim();
    localStorage?.setItem?.('profile-picture', trimmed);
    setProfilePicture(trimmed);
    setProfilePictureSaved(true);
    setTimeout(() => setProfilePictureSaved(false), 1800);
  }

  async function pickAndUploadProfilePicture() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission required', 'Allow access to your photo library to upload a profile picture.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    const uri = result.assets[0].uri;
    setProfilePictureUploading(true);
    try {
      const { url } = await BinderApi.uploadProfilePicture(uri);
      setProfilePicture(url);
      setProfilePictureDraft(url);
      localStorage?.setItem?.('profile-picture', url);
      setProfilePictureSaved(true);
      setTimeout(() => setProfilePictureSaved(false), 2000);
    } catch (err: any) {
      Alert.alert('Upload failed', err?.message || 'Could not upload profile picture.');
    } finally {
      setProfilePictureUploading(false);
    }
  }

  function updateCustomDraft(key: keyof Theme, value: string) {
    setCustomDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function commitCustomField(key: keyof Theme) {
    const fallback = customTheme[key] || THEME_PRESETS.obsidian[key];
    const normalized = normalizeHex(customDraft[key], fallback);
    setCustomDraft((prev) => ({ ...prev, [key]: normalized }));
    await setCustomTheme({ [key]: normalized });
  }

  async function toggleNotifPref(key: string, value: boolean) {
    const next = { ...notifPrefs, [key]: value };
    setNotifPrefs(next);
    try {
      const clientId = await getClientId();
      await BinderApi.setNotifPrefs(clientId, next);
      setNotifPrefsSaved(true);
      setTimeout(() => setNotifPrefsSaved(false), 1500);
    } catch { /* silent fail */ }
  }

  async function copyPresetToCustom(themeId: Exclude<ThemeType, 'custom'>) {
    await setCustomTheme(THEME_PRESETS[themeId]);
    await setTheme('custom');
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
            placeholder="Enter a nicknameâ€¦"
            placeholderTextColor={theme.text3}
            maxLength={40}
            returnKeyType="done"
            onSubmitEditing={commitNickname}
          />
          <Pressable
            style={[styles.saveBtn, nicknameSaved && styles.saveBtnDone]}
            onPress={commitNickname}
          >
            <Text style={styles.saveBtnText}>{nicknameSaved ? 'âœ“ Saved' : 'Save'}</Text>
          </Pressable>
        </View>

        <View style={{ marginTop: 16, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 12 }} />

        <Text style={styles.label}>Profile Picture</Text>
        <Text style={styles.hint}>Upload a photo from your library, or paste a URL below</Text>
        <View style={styles.row}>
          {profilePicture ? (
            <Image source={{ uri: profilePicture }} style={{ width: 56, height: 56, borderRadius: 28, marginRight: 10, backgroundColor: theme.bg3 }} />
          ) : (
            <View style={{ width: 56, height: 56, borderRadius: 28, marginRight: 10, backgroundColor: theme.bg3, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: theme.text3, fontSize: 22 }}>ðŸ‘¤</Text>
            </View>
          )}
          <Pressable
            style={[styles.saveBtn, profilePictureUploading && { opacity: 0.5 }]}
            onPress={pickAndUploadProfilePicture}
            disabled={profilePictureUploading}
          >
            <Text style={styles.saveBtnText}>{profilePictureUploading ? 'Uploadingâ€¦' : profilePictureSaved ? 'âœ“ Saved' : 'Upload'}</Text>
          </Pressable>
        </View>
        <View style={[styles.row, { marginTop: 8 }]}>
          <TextInput
            style={styles.input}
            value={profilePictureDraft}
            onChangeText={setProfilePictureDraft}
            placeholder="Or paste image URLâ€¦"
            placeholderTextColor={theme.text3}
            returnKeyType="done"
            onSubmitEditing={commitProfilePicture}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Pressable
            style={[styles.saveBtn, profilePictureSaved && styles.saveBtnDone]}
            onPress={commitProfilePicture}
          >
            <Text style={styles.saveBtnText}>{profilePictureSaved ? 'âœ“' : 'Save'}</Text>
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
                {currentTheme === id ? 'â- ' : 'â-‹ '}
                {THEME_LABELS[id]}
              </Text>
            </Pressable>
          ))}
        </View>

        {currentTheme === 'custom' ? (
          <View style={styles.customWrap}>
            <View style={styles.copyPresetRow}>
              {(['obsidian', 'ivory', 'forest', 'sunset', 'aurora', 'graphite', 'rosewood', 'glacier', 'lavender', 'mint', 'peach', 'sky', 'lilac', 'sage'] as Array<Exclude<ThemeType, 'custom'>>).map((id) => (
                <Pressable key={`copy-${id}`} style={styles.copyPresetBtn} onPress={() => copyPresetToCustom(id)}>
                  <Text style={styles.copyPresetBtnText}>{id === 'obsidian' ? 'Reset' : THEME_LABELS[id]}</Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.customGrid}>
              {CUSTOM_THEME_FIELDS.map((field) => (
                <View key={field.key} style={styles.customField}>
                  <Text style={styles.customFieldLabel}>{field.label}</Text>
                  <View style={styles.customInputRow}>
                    <View style={[styles.colorSwatch, { backgroundColor: normalizeHex(customDraft[field.key], customTheme[field.key]) }]} />
                    <TextInput
                      style={styles.customInput}
                      value={customDraft[field.key]}
                      onChangeText={(value) => updateCustomDraft(field.key, value)}
                      onBlur={() => commitCustomField(field.key)}
                      autoCapitalize="none"
                      autoCorrect={false}
                      placeholder="#000000"
                      placeholderTextColor={theme.text3}
                    />
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>

      {/* Link Device */}
      <Text style={styles.sectionHeader}>Account</Text>
      <View style={styles.card}>
        <Text style={styles.label}>Link This Device to Web Account</Text>
        <Text style={styles.hint}>
          On the web app, go to Settings â†’ Generate Link Code. Enter the 8-character code below to merge this device with your web account.
        </Text>

        <View style={styles.row}>
          <TextInput
            style={[styles.input, { fontFamily: 'SpaceMono', letterSpacing: 2, textTransform: 'uppercase' }]}
            value={linkCode}
            onChangeText={(v) => { setLinkCode(v.toUpperCase()); setLinkError(''); }}
            placeholder="XXXXXXXX"
            placeholderTextColor={theme.text3}
            maxLength={8}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={handleLinkDevice}
          />
          <Pressable
            style={[styles.saveBtn, linkSuccess && styles.saveBtnDone, linking && { opacity: 0.6 }]}
            onPress={handleLinkDevice}
            disabled={linking}
          >
            <Text style={styles.saveBtnText}>{linkSuccess ? 'âœ“ Linked' : linking ? 'â€¦' : 'Link'}</Text>
          </Pressable>
        </View>

        {linkError ? <Text style={[styles.hint, { color: theme.red, marginTop: 6 }]}>{linkError}</Text> : null}
        {linkSuccess ? <Text style={[styles.hint, { color: theme.green, marginTop: 6 }]}>Device linked! Your data will now sync with your web account.</Text> : null}

        <View style={{ marginTop: 14, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10 }}>
          <Text style={[styles.hint, { marginBottom: 0 }]}>Current device ID: <Text style={{ fontFamily: 'SpaceMono', fontSize: 10 }}>{currentDeviceId || 'â€¦'}</Text></Text>
        </View>
      </View>

      {/* Notification Preferences */}
      <Text style={styles.sectionHeader}>Notifications{notifPrefsSaved ? ' âœ”' : ''}</Text>
      <View style={styles.card}>
        {NOTIF_PREF_KEYS.map(({ key, label }) => (
          <View
            key={key}
            style={[styles.row, { justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }]}
          >
            <Text style={[styles.label, { marginBottom: 0 }]}>{label}</Text>
            <Switch
              value={notifPrefs[key] !== false}
              onValueChange={(v) => toggleNotifPref(key, v)}
              trackColor={{ false: theme.border2, true: theme.gold }}
              thumbColor={theme.text}
            />
          </View>
        ))}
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
    customWrap: { marginTop: 14, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 12, gap: 10 },
    copyPresetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    copyPresetBtn: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 6,
      backgroundColor: theme.bg,
    },
    copyPresetBtnText: { color: theme.text2, fontSize: 11, fontWeight: '700' },
    customGrid: { gap: 10 },
    customField: { gap: 6 },
    customFieldLabel: { color: theme.text3, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    customInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    colorSwatch: { width: 26, height: 26, borderRadius: 6, borderWidth: 1, borderColor: theme.border },
    customInput: {
      flex: 1,
      backgroundColor: theme.bg,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 9,
      paddingHorizontal: 10,
      paddingVertical: 7,
      color: theme.text,
      fontSize: 13,
      fontFamily: 'SpaceMono',
    },
  });
}

