import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { BinderApi, BinderCard, BinderStats } from '@/lib/api';
import { getAllLists, MobileList } from '@/lib/lists';
import { getCachedCards, getCachedStats, setCachedCards, setCachedStats } from '@/lib/offline';
import { subscribeToBinderRealtime } from '@/lib/realtime';
import { getSessionState } from '@/lib/session';
import { replayPendingActions } from '@/lib/sync';
import { Theme } from '@/lib/theme';
import { useTheme } from '@/lib/useTheme';

const EMPTY_STATS: BinderStats = {
  totalCards: 0,
  totalCopies: 0,
  foilCount: 0,
  listCounts: {},
};

export default function ListsScreen() {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [syncMsg, setSyncMsg] = useState('');
  const [liveConnected, setLiveConnected] = useState(false);
  const [cards, setCards] = useState<BinderCard[]>([]);
  const [lists, setLists] = useState<MobileList[]>([]);
  const [stats, setStats] = useState<BinderStats>(EMPTY_STATS);
  const [userId, setUserId] = useState('');
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareCode, setShareCode] = useState('');

  async function loadData(refresh = false) {
    try {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setError('');

      const session = await getSessionState();
      setUserId(session.userId);
      const sessionUserId = session.userId;

      const syncResult = await replayPendingActions();
      if (syncResult.processed > 0 || syncResult.failed > 0) {
        setSyncMsg(`Synced ${syncResult.processed} queued action(s).${syncResult.failed ? ` ${syncResult.failed} pending.` : ''}`);
      } else {
        setSyncMsg('');
      }

      const [nextCards, nextStats] = await Promise.all([
        BinderApi.getCards(sessionUserId),
        BinderApi.getStats(sessionUserId),
      ]);
      setCards(Array.isArray(nextCards) ? nextCards : []);
      setLists(await getAllLists(Array.isArray(nextCards) ? nextCards : []));
      setStats(nextStats || EMPTY_STATS);
      await Promise.all([
        setCachedCards(sessionUserId, Array.isArray(nextCards) ? nextCards : []),
        setCachedStats(sessionUserId, nextStats || EMPTY_STATS),
      ]);
    } catch (err) {
      const session = await getSessionState();
      const [cachedCards, cachedStats] = await Promise.all([
        getCachedCards(session.userId),
        getCachedStats(session.userId),
      ]);
      setCards(cachedCards || []);
      setLists(await getAllLists(cachedCards || []));
      setStats(cachedStats || EMPTY_STATS);
      setError(err instanceof Error ? `${err.message} (showing cached data)` : 'Could not load Binder data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    let unsubscribe = () => {};

    const init = async () => {
      const session = await getSessionState();
      unsubscribe = subscribeToBinderRealtime(session.userId, {
        onConnectedChange: setLiveConnected,
        onCardCreated: () => loadData(true),
        onCardUpdated: () => loadData(true),
        onCardDeleted: () => loadData(true),
      });
    };

    init();
    return () => unsubscribe();
  }, []);

  async function generateShareCode() {
    try {
      const wishlist = lists.find((l) => l.isWishlist || l.name.toLowerCase() === 'wishlist');
      if (!wishlist) {
        alert('No wishlist found');
        return;
      }

      const result = await BinderApi.createShare(wishlist.id, wishlist.name, userId);
      if (result.error) {
        alert(`Error: ${result.error}`);
      } else {
        setShareCode(result.code);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to generate share code');
    }
  }

  const recentCards = useMemo(() => cards.slice(0, 20), [cards]);
  const listSummaries = useMemo(() => lists.map(list => ({
    ...list,
    count: cards.filter(card => (card.listId || card.list) === list.id || card.list === list.name).length,
  })), [lists, cards]);

  return (
    <>
      <View style={styles.screen}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Binder Mobile</Text>
            <Text style={styles.subtitle}>Your collection snapshot {liveConnected ? '• Live' : '• Offline sync'}</Text>
          </View>
          <Pressable style={styles.shareBtn} onPress={() => setShowShareModal(true)}>
            <Text style={styles.shareBtnText}>Share</Text>
          </Pressable>
        </View>

      <View style={styles.statsRow}>
        <View style={styles.statCard}><Text style={styles.statValue}>{stats.totalCards}</Text><Text style={styles.statLabel}>Cards</Text></View>
        <View style={styles.statCard}><Text style={styles.statValue}>{stats.totalCopies}</Text><Text style={styles.statLabel}>Copies</Text></View>
        <View style={styles.statCard}><Text style={styles.statValue}>{stats.foilCount}</Text><Text style={styles.statLabel}>Foils</Text></View>
      </View>

      <FlatList
        horizontal
        data={listSummaries}
        keyExtractor={(item) => item.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, marginBottom: 12 }}
        renderItem={({ item }) => (
          <View style={styles.listCard}>
            <Text style={styles.listName}>{item.name}</Text>
            <Text style={styles.listMeta}>{item.isWishlist ? 'Wishlist' : 'Collection'}</Text>
            <Text style={styles.listCount}>{item.count}</Text>
          </View>
        )}
      />

      {loading ? <ActivityIndicator style={{ marginTop: 24 }} /> : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {syncMsg ? <Text style={styles.syncText}>{syncMsg}</Text> : null}

      <FlatList
        data={recentCards}
        keyExtractor={(item, idx) => item._id || `${item.name}-${idx}`}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} />}
        contentContainerStyle={{ paddingBottom: 18 }}
        ListHeaderComponent={<Text style={styles.sectionTitle}>Recent Cards</Text>}
        ListEmptyComponent={!loading ? <Text style={styles.emptyText}>No cards yet. Add cards from the web app Search tab first.</Text> : null}
        renderItem={({ item }) => (
          <View style={styles.rowCard}>
            <Text style={styles.rowName}>{item.name}</Text>
            <Text style={styles.rowMeta}>{[item.game, item.set, item.setCode].filter(Boolean).join(' • ') || 'Unknown set'}</Text>
          </View>
        )}
      />
      </View>

      <Modal visible={showShareModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Share Your Wishlist</Text>

            <View style={styles.modalContent}>
              <Text style={styles.modalDescription}>Creates a read-only snapshot of your wishlist. Anyone with the code can view it. Codes expire after 30 days.</Text>

              {shareCode ? (
                <View style={styles.shareCodeBox}>
                  <Text style={styles.shareCodeLabel}>Your share code</Text>
                  <Text style={styles.shareCode}>{shareCode}</Text>
                  <Text style={styles.shareCodeHint}>Valid for 30 days • read-only snapshot</Text>
                </View>
              ) : (
                <Pressable style={styles.generateBtn} onPress={generateShareCode}>
                  <Text style={styles.generateBtnText}>Generate Share Code</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.modalActions}>
              <Pressable style={styles.closeBtn} onPress={() => { setShowShareModal(false); setShareCode(''); }}>
                <Text style={styles.closeBtnText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.bg, padding: 16, paddingTop: 20 },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 },
    title: { color: theme.gold2, fontSize: 28, fontWeight: '800' },
    subtitle: { color: theme.text2, marginTop: 4, fontSize: 13 },
    shareBtn: { borderRadius: 10, borderWidth: 1, borderColor: theme.green, backgroundColor: theme.bg4, paddingHorizontal: 13, paddingVertical: 9 },
    shareBtnText: { color: theme.green, fontWeight: '700', fontSize: 12 },
    statsRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
    statCard: { flex: 1, backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
    statValue: { color: theme.gold2, fontSize: 19, fontWeight: '800' },
    statLabel: { color: theme.text3, fontSize: 12 },
    listCard: { minWidth: 120, backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12 },
    listName: { color: theme.text, fontSize: 13, fontWeight: '700' },
    listMeta: { color: theme.text3, fontSize: 11, marginTop: 4 },
    listCount: { color: theme.gold2, fontSize: 20, fontWeight: '800', marginTop: 6 },
    sectionTitle: { color: theme.text, fontSize: 16, fontWeight: '700', marginBottom: 10 },
    rowCard: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12, marginBottom: 8 },
    rowName: { color: theme.text, fontSize: 14, fontWeight: '700' },
    rowMeta: { color: theme.text3, marginTop: 3, fontSize: 12 },
    errorText: { marginTop: 12, color: theme.red },
    syncText: { marginTop: 8, color: theme.green, fontSize: 12 },
    emptyText: { color: theme.text2, marginTop: 8 },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.55)', justifyContent: 'flex-end' },
    modal: { backgroundColor: theme.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 16 },
    modalTitle: { color: theme.gold2, fontSize: 18, fontWeight: '800', paddingHorizontal: 16, marginBottom: 12 },
    modalContent: { paddingHorizontal: 16, paddingBottom: 16 },
    modalDescription: { color: theme.text2, fontSize: 13, lineHeight: 18, marginBottom: 16 },
    shareCodeBox: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 16, alignItems: 'center' },
    shareCodeLabel: { color: theme.text3, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginBottom: 8 },
    shareCode: { color: theme.gold2, fontSize: 28, fontWeight: '700', letterSpacing: 2, marginBottom: 8, fontFamily: 'monospace' },
    shareCodeHint: { color: theme.text2, fontSize: 11 },
    generateBtn: { backgroundColor: theme.green, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
    generateBtnText: { color: theme.bg, fontWeight: '800', fontSize: 14 },
    modalActions: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 16, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 12 },
    closeBtn: { flex: 1, borderRadius: 10, borderWidth: 1, borderColor: theme.border2, backgroundColor: theme.bg2, paddingVertical: 12, alignItems: 'center' },
    closeBtnText: { color: theme.text, fontWeight: '700', fontSize: 14 },
  });
}
