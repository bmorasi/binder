import { StatusBar } from 'expo-status-bar';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View as RNView } from 'react-native';
import { useEffect, useMemo, useState } from 'react';

import { API_BASE_URL } from '@/lib/api';
import { Text, View } from '@/components/Themed';
import { ConflictPolicy, getConflictPolicy, setConflictPolicy } from '@/lib/conflicts';
import { createList, deleteList, getAllLists, MobileList, updateList } from '@/lib/lists';
import { getPendingActions } from '@/lib/offline';
import { getSessionState, rotateVaultKey, setVaultKey } from '@/lib/session';
import { useTheme } from '@/lib/useTheme';
import { THEME_OPTIONS, Theme } from '@/lib/theme';

const THEME_LABELS: Record<string, string> = {
  obsidian: 'Obsidian Gold',
  ivory: 'Ivory Mint',
  forest: 'Forest Atlas',
  sunset: 'Sunset Ember',
  aurora: 'Aurora Drift',
  graphite: 'Graphite Glow',
  rosewood: 'Rosewood Dust',
  glacier: 'Glacier Tide',
  custom: 'Custom Colors',
};

export default function ModalScreen() {
  const { current, setTheme, theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [vaultKey, setVaultKeyText] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [inputVault, setInputVault] = useState('');
  const [message, setMessage] = useState('');
  const [newListName, setNewListName] = useState('');
  const [lists, setLists] = useState<MobileList[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [policy, setPolicyState] = useState<ConflictPolicy>('merge');

  async function refreshSession() {
    const session = await getSessionState();
    setVaultKeyText(session.vaultKey);
    setDeviceId(session.deviceId);
    setInputVault(session.vaultKey);
    setLists(await getAllLists());
    setPendingCount((await getPendingActions()).length);
    setPolicyState(await getConflictPolicy());
  }

  useEffect(() => {
    refreshSession();
  }, []);

  async function applyVaultKey() {
    try {
      await setVaultKey(inputVault);
      await refreshSession();
      setMessage('Vault key updated. This device now points to that shared binder identity.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not update vault key.');
    }
  }

  async function rotateKey() {
    await rotateVaultKey();
    await refreshSession();
    setMessage('New vault key generated for this device.');
  }

  async function addList() {
    try {
      await createList(newListName, false);
      setNewListName('');
      await refreshSession();
      setMessage('Custom list created.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not create list.');
    }
  }

  async function toggleWishlist(list: MobileList) {
    try {
      await updateList(list.id, { isWishlist: !list.isWishlist });
      await refreshSession();
      setMessage(`${list.name} updated.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not update list.');
    }
  }

  async function removeList(list: MobileList) {
    try {
      await deleteList(list.id);
      await refreshSession();
      setMessage(`${list.name} deleted.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not delete list.');
    }
  }

  async function changePolicy(nextPolicy: ConflictPolicy) {
    await setConflictPolicy(nextPolicy);
    await refreshSession();
    setMessage(`Conflict policy set to ${nextPolicy}.`);
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <Text style={styles.title}>Binder Mobile Setup</Text>
      <View style={styles.separator} />

      <Text style={[styles.body, { marginTop: 12, marginBottom: 8 }]}>Theme</Text>
      <RNView style={styles.themeRow}>
        {THEME_OPTIONS.map((theme) => (
          <Pressable
            key={theme}
            style={[styles.themeBtn, current === theme && styles.themeBtnActive]}
            onPress={() => setTheme(theme)}
          >
            <Text style={[styles.themeBtnText, current === theme && styles.themeBtnTextActive]}>
              {THEME_LABELS[theme] || theme}
            </Text>
          </Pressable>
        ))}
      </RNView>

      <Text style={styles.body}>Current API base URL:</Text>
      <Text style={styles.code}>{API_BASE_URL}</Text>
      <Text style={styles.body}>To connect a physical phone, set EXPO_PUBLIC_API_BASE_URL to your computer's LAN IP and port 3000.</Text>

      <Text style={[styles.body, { marginTop: 16 }]}>No-account session strategy</Text>
      <Text style={styles.meta}>Device ID: {deviceId || '...'}</Text>
      <Text style={styles.meta}>Vault key (portable identity):</Text>
      <TextInput style={styles.input} value={inputVault} onChangeText={setInputVault} autoCapitalize="none" autoCorrect={false} />
      <View style={styles.actions}>
        <Pressable style={styles.actionBtn} onPress={applyVaultKey}><Text style={styles.actionText}>Use Key</Text></Pressable>
        <Pressable style={[styles.actionBtn, styles.actionAlt]} onPress={rotateKey}><Text style={styles.actionText}>Rotate Key</Text></Pressable>
      </View>
      <Text style={styles.meta}>Active key: {vaultKey || '...'}</Text>
      <Text style={[styles.body, { marginTop: 18 }]}>Offline conflict policy</Text>
      <Text style={styles.meta}>Queued actions waiting to sync: {pendingCount}</Text>
      <RNView style={styles.actions}>
        {(['merge', 'duplicate', 'skip'] as ConflictPolicy[]).map((item) => (
          <Pressable key={item} style={[styles.actionBtn, policy === item && styles.actionSelected]} onPress={() => changePolicy(item)}>
            <Text style={styles.actionText}>{item}</Text>
          </Pressable>
        ))}
      </RNView>
      <Text style={styles.meta}>Merge = increase quantity on duplicate. Duplicate = keep both. Skip = ignore duplicate queued adds.</Text>

      <Text style={[styles.body, { marginTop: 18 }]}>Custom lists</Text>
      <TextInput style={styles.input} value={newListName} onChangeText={setNewListName} placeholder="Create a new list" placeholderTextColor={theme.text3} />
      <Pressable style={styles.actionBtn} onPress={addList}><Text style={styles.actionText}>Create List</Text></Pressable>
      {lists.map((list) => (
        <RNView key={list.id} style={styles.listRow}>
          <RNView style={{ flex: 1 }}>
            <Text style={styles.listName}>{list.name}</Text>
            <Text style={styles.meta}>{list.isWishlist ? 'Wishlist list' : 'Collection list'}</Text>
          </RNView>
          {!['collection', 'wishlist'].includes(list.id) ? <Pressable style={[styles.actionBtn, styles.actionAlt]} onPress={() => removeList(list)}><Text style={styles.actionText}>Delete</Text></Pressable> : null}
          <Pressable style={[styles.actionBtn, styles.actionSelected]} onPress={() => toggleWishlist(list)}><Text style={styles.actionText}>{list.isWishlist ? 'Set Collection' : 'Set Wishlist'}</Text></Pressable>
        </RNView>
      ))}

      {message ? <Text style={styles.message}>{message}</Text> : null}

      {/* Use a light status bar on iOS to account for the black space above the modal */}
      <StatusBar style={Platform.OS === 'ios' ? 'light' : 'auto'} />
    </ScrollView>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    scroll: { flex: 1, backgroundColor: theme.bg },
    container: {
      alignItems: 'center',
      justifyContent: 'center',
      padding: 20,
      backgroundColor: theme.bg,
    },
    title: {
      fontSize: 20,
      fontWeight: 'bold',
      color: theme.gold2,
    },
    body: {
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
      marginHorizontal: 16,
      color: theme.text2,
    },
    code: {
      fontSize: 13,
      marginVertical: 12,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: 8,
      overflow: 'hidden',
      fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
      color: theme.text,
      backgroundColor: theme.bg2,
      borderWidth: 1,
      borderColor: theme.border,
    },
    input: {
      width: '100%',
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.bg2,
      color: theme.text,
      marginTop: 8,
      marginBottom: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 8,
    },
    actionBtn: {
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.green,
      backgroundColor: theme.bg3,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    actionAlt: {
      borderColor: theme.red,
      backgroundColor: theme.bg3,
    },
    actionSelected: {
      borderColor: theme.blue,
      backgroundColor: theme.bg4,
    },
    actionText: {
      color: theme.text,
      fontWeight: '700',
      fontSize: 12,
    },
    meta: {
      fontSize: 12,
      opacity: 0.9,
      marginBottom: 4,
      color: theme.text3,
    },
    message: {
      marginTop: 4,
      fontSize: 12,
      color: theme.green,
      textAlign: 'center',
    },
    listRow: {
      width: '100%',
      marginTop: 8,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      padding: 10,
      gap: 8,
      backgroundColor: theme.bg2,
    },
    listName: {
      fontSize: 14,
      fontWeight: '700',
      color: theme.text,
    },
    separator: {
      marginVertical: 30,
      height: 1,
      width: '80%',
      backgroundColor: theme.border,
    },
    themeRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 16,
      justifyContent: 'center',
    },
    themeBtn: {
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.bg2,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    themeBtnActive: {
      borderColor: theme.gold,
      backgroundColor: theme.bg4,
    },
    themeBtnText: {
      color: theme.text2,
      fontWeight: '600',
      fontSize: 12,
    },
    themeBtnTextActive: {
      color: theme.gold2,
    },
  });
}
