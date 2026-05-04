import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { BinderApi, BinderCard } from '@/lib/api';
import { getAllLists, MobileList } from '@/lib/lists';
import { enqueueAction, getCachedCards, getCachedSetCards, setCachedCards, setCachedSetCards } from '@/lib/offline';
import { subscribeToBinderRealtime } from '@/lib/realtime';
import { getSessionState } from '@/lib/session';
import { cardsMatch, replayPendingActions } from '@/lib/sync';

const SORT_OPTIONS = ['number', 'name', 'rarity'] as const;
type SortOption = typeof SORT_OPTIONS[number];

const SORT_LABELS: Record<SortOption, string> = {
  number: 'Number',
  name: 'Name',
  rarity: 'Rarity',
};

function normalizeRarityText(value: string = ''): string {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function rarityBucket(_game: string = '', rarity: string = ''): 'common' | 'uncommon' | 'rare' | 'mythic' | 'default' {
  const s = normalizeRarityText(rarity);
  if (!s) return 'default';

  if (
    s.includes('mythic') || s.includes('legendary') || s.includes('enchanted') ||
    s.includes('ghost') || s.includes('ultimate') || s.includes('starlight') ||
    s.includes('quartercentury') || s.includes('collectors') || s.includes('serialized') ||
    s === 'sec' || s.includes('secretrare') || s === 'sp'
  ) return 'mythic';

  if (
    s.includes('ultra') || s.includes('super') || s.includes('hyper') ||
    s.includes('double') || s.includes('illustration') || s.includes('alt') ||
    s === 'sr' || s === 'ur' || s === 'ar' || s === 'sir'
  ) return 'rare';

  if (s.includes('uncommon') || s === 'uc') return 'uncommon';
  if (s.includes('common') || s === 'c') return 'common';
  if (s.includes('rare') || s === 'r') return 'rare';
  return 'default';
}

function rarityRank(game: string = '', rarity: string = ''): number {
  const s = normalizeRarityText(rarity);
  const baseRanks: Record<string, number> = { common: 1, uncommon: 2, rare: 3, mythic: 4, default: 5 };

  if (String(game || '').trim().toLowerCase() === 'one piece'.toLowerCase()) {
    const onePieceRanks: Record<string, number> = {
      c: 1,
      uc: 2,
      r: 3,
      l: 4,
      sr: 5,
      sec: 6,
      sp: 7,
      manga: 8,
      tr: 9,
      pr: 10,
      event: 11,
      don: 12,
    };
    if (s.includes('manga')) return onePieceRanks.manga;
    if (s.includes('event')) return onePieceRanks.event;
    if (s.startsWith('don')) return onePieceRanks.don;
    if (onePieceRanks[s] !== undefined) return onePieceRanks[s];
  }

  return baseRanks[rarityBucket(game, rarity)] || 99;
}

export default function SetCardsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ game?: string; lang?: string; setCode?: string; setName?: string }>();
  const game = String(params.game || 'MTG');
  const lang = String(params.lang || 'EN');
  const setCode = String(params.setCode || '');
  const setName = String(params.setName || '');
  const setRef = setCode || setName;

  const [userId, setUserId] = useState('');
  const [targetList, setTargetList] = useState('collection');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [filterSuggestOpen, setFilterSuggestOpen] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('number');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [cards, setCards] = useState<BinderCard[]>([]);
  const [ownedCards, setOwnedCards] = useState<BinderCard[]>([]);
  const [lists, setLists] = useState<MobileList[]>([]);
  const [syncMessage, setSyncMessage] = useState('');
  const [listPickerOpen, setListPickerOpen] = useState(false);
  const [sortPickerOpen, setSortPickerOpen] = useState(false);

  async function loadCards() {
    if (!setRef) return;
    try {
      setLoading(true);
      setError('');

      const session = await getSessionState();
      setUserId(session.userId);

      const [remoteSetCards, remoteOwnedCards] = await Promise.all([
        BinderApi.getSetCards(game, setCode, lang, setName),
        BinderApi.getCards(session.userId),
      ]);

      const nextSetCards = Array.isArray(remoteSetCards) ? remoteSetCards : [];
      const nextOwnedCards = Array.isArray(remoteOwnedCards) ? remoteOwnedCards : [];

      setCards(nextSetCards);
      setOwnedCards(nextOwnedCards);
      setLists(await getAllLists(nextOwnedCards));
      await Promise.all([
        setCachedSetCards(game, setRef, lang, nextSetCards),
        setCachedCards(session.userId, nextOwnedCards),
      ]);
    } catch (err) {
      const [cachedSetCards, cachedOwnedCards] = await Promise.all([
        getCachedSetCards(game, setRef, lang),
        getCachedCards(userId),
      ]);
      setCards(cachedSetCards || []);
      setOwnedCards(cachedOwnedCards || []);
      setLists(await getAllLists(cachedOwnedCards || []));
      setError(err instanceof Error ? `${err.message} (showing cached data)` : 'Offline mode: showing cached data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCards();
  }, [game, lang, setCode, setName]);

  useEffect(() => {
    if (!userId) return;
    const unsubscribe = subscribeToBinderRealtime(userId, {
      onConnectedChange: setLiveConnected,
      onCardCreated: () => loadCards(),
      onCardUpdated: () => loadCards(),
      onCardDeleted: () => loadCards(),
    });
    return unsubscribe;
  }, [userId, game, lang, setCode, setName]);

  async function syncNow() {
    try {
      setSyncing(true);
      setSyncMessage('');
      await replayPendingActions();
      await loadCards();
      setSyncMessage('Sync complete. Latest data loaded.');
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Could not sync right now.');
    } finally {
      setSyncing(false);
    }
  }

  const filteredOwned = useMemo(() => ownedCards.filter(card => card.listId === targetList), [ownedCards, targetList]);
  const targetListMeta = useMemo(() => lists.find((item) => item.id === targetList) || { id: 'collection', name: 'collection', isWishlist: false }, [lists, targetList]);

  const filteredCards = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const next = cards.filter(card => {
      if (!q) return true;
      return String(card.name || '').toLowerCase().includes(q)
        || String(card.set || '').toLowerCase().includes(q)
        || String(card.number || '').toLowerCase().includes(q);
    });

    const dir = sortDir === 'desc' ? -1 : 1;
    return next.sort((a, b) => {
      if (sortBy === 'rarity') {
        const rarityDiff = rarityRank(game, String(a.rarity || '')) - rarityRank(game, String(b.rarity || ''));
        if (rarityDiff !== 0) return rarityDiff * dir;
        return String(a.rarity || '').localeCompare(String(b.rarity || '')) * dir;
      }
      if (sortBy === 'name') return String(a.name || '').localeCompare(String(b.name || '')) * dir;
      const aNum = parseInt(String(a.number || '').replace(/[^0-9]/g, ''), 10);
      const bNum = parseInt(String(b.number || '').replace(/[^0-9]/g, ''), 10);
      if (!Number.isNaN(aNum) && !Number.isNaN(bNum) && aNum !== bNum) return (aNum - bNum) * dir;
      return String(a.number || '').localeCompare(String(b.number || '')) * dir;
    });
  }, [cards, filter, sortBy, sortDir]);

  const filterSuggestions = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (q.length < 1) return [];

    const seen = new Set<string>();
    const suggestions: BinderCard[] = [];
    for (const card of cards) {
      const name = String(card?.name || '').trim();
      if (!name || !name.toLowerCase().includes(q)) continue;
      const key = `${name.toLowerCase()}|${String(card?.number || '')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push(card);
      if (suggestions.length >= 8) break;
    }
    return suggestions;
  }, [cards, filter]);

  function existingOwned(card: BinderCard) {
    return filteredOwned.find(item => cardsMatch(item, card));
  }

  async function addCard(card: BinderCard) {
    if (!userId) return;
    const payload = {
      ...card,
      userId,
      listId: targetList,
      list: targetListMeta.name,
      quantity: 1,
      condition: 'NM',
      language: card.language || lang,
      foil: false,
      notes: '',
      priority: targetListMeta.isWishlist ? 'medium' as const : undefined,
      maxPrice: null,
    };

    try {
      const saved = await BinderApi.addCard(payload);
      const nextOwned = [saved, ...ownedCards];
      setOwnedCards(nextOwned);
      setLists(await getAllLists(nextOwned));
    } catch {
      await enqueueAction({ type: 'add-card', payload: { userId, card: payload } });
      const nextOwned = [{ ...payload, _id: `pending-${Date.now()}` }, ...ownedCards];
      setOwnedCards(nextOwned);
      setLists(await getAllLists(nextOwned));
    }
  }

  async function removeCard(card: BinderCard) {
    if (!userId) return;
    const found = existingOwned(card);
    if (!found?._id) return;

    try {
      await BinderApi.deleteCard(found._id, userId);
    } catch {
      await enqueueAction({ type: 'delete-card', payload: { userId, cardId: found._id } });
    }
    const nextOwned = ownedCards.filter(item => item._id !== found._id);
    setOwnedCards(nextOwned);
    setLists(await getAllLists(nextOwned));
  }

  function openCardDetails(item: BinderCard) {
    const ownedCard = existingOwned(item);
    router.push({ pathname: '/card-details', params: {
      name: item.name || '', game: item.game || game, set: item.set || '', setCode: item.setCode || '', number: item.number || '', rarity: item.rarity || '', typeLine: item.typeLine || '', language: item.language || lang, description: item.description || '', imageUrl: item.imageUrl || '', cardId: ownedCard?._id || '', quantity: ownedCard?.quantity?.toString() || '', condition: ownedCard?.condition || '', foil: ownedCard?.foil ? '1' : '0', notes: ownedCard?.notes || '', priority: ownedCard?.priority || '', listId: ownedCard?.listId || ''
    } });
  }

  return (
    <View style={styles.screen}>
      <View style={styles.topRow}>
        <Text style={styles.title}>{setName || setCode || 'Set Cards'}</Text>
        <View style={styles.topActions}>
          <Pressable style={styles.syncBtn} onPress={syncNow} disabled={syncing}>
            <Text style={styles.syncBtnText}>{syncing ? 'Syncing...' : 'Sync'}</Text>
          </Pressable>
        </View>
      </View>
      <Text style={styles.subtitle}>{[game, lang, liveConnected ? 'Live' : 'Offline sync'].join(' • ')}</Text>
      <Text style={styles.subtitle}>Owned: {filteredOwned.length} / {filteredCards.length}</Text>
      {syncMessage ? <Text style={styles.syncMessage}>{syncMessage}</Text> : null}

      <View style={styles.controlRow}>
        <Text style={styles.controlLabel}>List</Text>
        <Pressable style={styles.dropdownBtn} onPress={() => setListPickerOpen(true)}>
          <Text style={styles.dropdownText}>{targetListMeta.name || 'Select list'}</Text>
          <Text style={styles.dropdownChevron}>▾</Text>
        </Pressable>
      </View>

      <View style={styles.controlRow}>
        <Text style={styles.controlLabel}>Sort By</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable style={[styles.dropdownBtn, { flex: 1 }]} onPress={() => setSortPickerOpen(true)}>
            <Text style={styles.dropdownText}>{SORT_LABELS[sortBy]}</Text>
            <Text style={styles.dropdownChevron}>▾</Text>
          </Pressable>
          <Pressable
            style={[styles.dropdownBtn, { paddingHorizontal: 14 }]}
            onPress={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')}
          >
            <Text style={[styles.dropdownText, { fontSize: 16 }]}>{sortDir === 'asc' ? '↑' : '↓'}</Text>
          </Pressable>
        </View>
      </View>

      <TextInput
        style={styles.input}
        value={filter}
        onChangeText={setFilter}
        onFocus={() => setFilterSuggestOpen(true)}
        onBlur={() => setTimeout(() => setFilterSuggestOpen(false), 120)}
        placeholder="Filter cards..."
        placeholderTextColor="#7f8797"
      />

      {filterSuggestOpen && filterSuggestions.length ? (
        <View style={styles.suggestList}>
          {filterSuggestions.map((item, idx) => (
            <Pressable
              key={item.apiId || `${item.name}-${item.number}-${idx}`}
              style={styles.suggestItem}
              onPress={() => {
                setFilter(String(item.name || ''));
                setFilterSuggestOpen(false);
                openCardDetails(item);
              }}
            >
              <View style={styles.suggestThumbWrap}>
                {item.imageUrl ? (
                  <Image source={{ uri: item.imageUrl }} style={styles.suggestThumb} resizeMode="cover" />
                ) : (
                  <View style={styles.suggestThumbFallback}>
                    <Text style={styles.suggestThumbFallbackText}>♠</Text>
                  </View>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.suggestName} numberOfLines={1}>{item.name || 'Unknown card'}</Text>
                <Text style={styles.suggestMeta} numberOfLines={1}>{[item.number, item.rarity].filter(Boolean).join(' • ')}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <FlatList
        data={filteredCards}
        keyExtractor={(item, idx) => item.apiId || `${item.name}-${idx}`}
        contentContainerStyle={{ paddingBottom: 20 }}
        renderItem={({ item }) => {
          const inList = !!existingOwned(item);
          const ownedCard = inList ? existingOwned(item) : null;
          return (
            <View style={styles.cardRow}>
              {item.imageUrl ? <Image source={{ uri: item.imageUrl }} style={styles.thumb} /> : <View style={styles.thumbPlaceholder}><Text style={styles.thumbPlaceholderIcon}>♠</Text><Text style={styles.thumbPlaceholderText}>{item.game || 'Card'}</Text></View>}
              <Pressable
                style={{ flex: 1 }}
                onPress={() => router.push({ pathname: '/card-details', params: {
                  name: item.name || '', game: item.game || game, set: item.set || '', setCode: item.setCode || '', number: item.number || '', rarity: item.rarity || '', typeLine: item.typeLine || '', language: item.language || lang, description: item.description || '', imageUrl: item.imageUrl || '', cardId: ownedCard?._id || '', quantity: ownedCard?.quantity?.toString() || '', condition: ownedCard?.condition || '', foil: ownedCard?.foil ? '1' : '0', notes: ownedCard?.notes || '', priority: ownedCard?.priority || '', listId: ownedCard?.listId || ''
                } })}
              >
                <Text style={styles.cardName}>{item.name}</Text>
                <Text style={styles.cardMeta}>{[item.set, item.setCode].filter(Boolean).join(' • ')}</Text>
                <View style={styles.badgeRow}>
                  {!!(item.language && item.language !== 'EN') && (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{item.language}</Text>
                    </View>
                  )}
                  {!item.imageUrl && (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>No Img</Text>
                    </View>
                  )}
                  {ownedCard?.foil && (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>✦ Foil</Text>
                    </View>
                  )}
                  {!!item.rarity && (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{item.rarity}</Text>
                    </View>
                  )}
                </View>
              </Pressable>
              <Pressable style={[styles.actionBtn, inList ? styles.removeBtn : styles.addBtn]} onPress={() => inList ? removeCard(item) : addCard(item)}>
                <Text style={styles.actionText}>{inList ? 'Remove' : 'Add'}</Text>
              </Pressable>
            </View>
          );
        }}
        ListEmptyComponent={!loading ? <Text style={styles.emptyText}>No cards found for this set.</Text> : null}
      />

      <Modal visible={listPickerOpen} transparent animationType="fade" onRequestClose={() => setListPickerOpen(false)}>
        <Pressable style={styles.menuOverlay} onPress={() => setListPickerOpen(false)}>
          <View style={styles.menuCard}>
            <Text style={styles.menuTitle}>Select List</Text>
            {lists.map((list) => (
              <Pressable
                key={list.id}
                style={[styles.menuOption, targetList === list.id && styles.menuOptionActive]}
                onPress={() => {
                  setTargetList(list.id);
                  setListPickerOpen(false);
                }}
              >
                <Text style={styles.menuOptionText}>{list.name}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>

      <Modal visible={sortPickerOpen} transparent animationType="fade" onRequestClose={() => setSortPickerOpen(false)}>
        <Pressable style={styles.menuOverlay} onPress={() => setSortPickerOpen(false)}>
          <View style={styles.menuCard}>
            <Text style={styles.menuTitle}>Sort Cards By</Text>
            {SORT_OPTIONS.map((option) => (
              <Pressable
                key={option}
                style={[styles.menuOption, sortBy === option && styles.menuOptionActive]}
                onPress={() => {
                  setSortBy(option);
                  setSortPickerOpen(false);
                }}
              >
                <Text style={styles.menuOptionText}>{SORT_LABELS[option]}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#12141a', padding: 16, paddingTop: 20 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  topActions: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  title: { color: '#efe6d1', fontSize: 22, fontWeight: '700', flex: 1, paddingRight: 10 },
  subtitle: { color: '#9ca3b4', marginTop: 3, marginBottom: 10 },
  syncMessage: { color: '#9fd7a4', marginTop: -4, marginBottom: 10, fontSize: 12 },
  controlRow: { marginBottom: 10 },
  controlLabel: { color: '#9ca3b4', fontSize: 12, fontWeight: '700', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.6 },
  dropdownBtn: { borderWidth: 1, borderColor: '#2a3146', borderRadius: 10, backgroundColor: '#1b2030', paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dropdownText: { color: '#efe6d1', fontSize: 13, fontWeight: '600' },
  dropdownChevron: { color: '#9ca3b4', fontSize: 13 },
  input: { marginBottom: 10, borderWidth: 1, borderColor: '#2a3146', borderRadius: 10, backgroundColor: '#1b2030', color: '#efe6d1', paddingHorizontal: 12, paddingVertical: 10 },
  suggestList: { marginTop: -4, marginBottom: 10, borderWidth: 1, borderColor: '#2a3146', borderRadius: 10, overflow: 'hidden', backgroundColor: '#1b2030' },
  suggestItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#2a3146' },
  suggestThumbWrap: { width: 30, height: 42, borderRadius: 6, overflow: 'hidden', borderWidth: 1, borderColor: '#2a3146', backgroundColor: '#252d40' },
  suggestThumb: { width: '100%', height: '100%' },
  suggestThumbFallback: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  suggestThumbFallbackText: { color: '#9ca3b4', fontSize: 12, fontWeight: '400', opacity: 0.4 },
  suggestName: { color: '#fff2d9', fontSize: 12, fontWeight: '700' },
  suggestMeta: { color: '#9ca3b4', marginTop: 1, fontSize: 10 },
  syncBtn: { borderRadius: 999, borderWidth: 1, borderColor: '#49627a', paddingHorizontal: 12, paddingVertical: 7 },
  syncBtnText: { color: '#c6dbf2', fontSize: 12, fontWeight: '700' },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#1b2030', borderWidth: 1, borderColor: '#2a3146', borderRadius: 12, padding: 10, marginBottom: 8 },
  thumb: { width: 52, height: 72, borderRadius: 6, backgroundColor: '#111' },
  thumbPlaceholder: { width: 52, height: 72, borderRadius: 6, backgroundColor: '#252d40', alignItems: 'center', justifyContent: 'center', gap: 2 },
  thumbPlaceholderIcon: { color: '#9ca3b4', fontSize: 18, opacity: 0.4 },
  thumbPlaceholderText: { color: '#9ca3b4', fontSize: 8, opacity: 0.4 },
  cardName: { color: '#fff2d9', fontSize: 14, fontWeight: '600' },
  cardMeta: { color: '#9ca3b4', marginTop: 4, fontSize: 12 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 },
  badge: { backgroundColor: '#2a3146', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 3 },
  badgeText: { color: '#d8dfec', fontSize: 10, fontWeight: '600' },
  actionBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  addBtn: { backgroundColor: '#3f8e64' },
  removeBtn: { backgroundColor: '#a95050' },
  actionText: { color: 'white', fontWeight: '700', fontSize: 12 },
  errorText: { color: '#ff8f8f', marginBottom: 8 },
  emptyText: { color: '#9ca3b4', marginTop: 12 },
  menuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  menuCard: { backgroundColor: '#1b2030', borderWidth: 1, borderColor: '#2a3146', borderRadius: 12, padding: 12 },
  menuTitle: { color: '#efe6d1', fontSize: 15, fontWeight: '700', marginBottom: 10 },
  menuOption: { paddingHorizontal: 10, paddingVertical: 10, borderRadius: 8 },
  menuOptionActive: { backgroundColor: '#2c3d23', borderWidth: 1, borderColor: '#8db26c' },
  menuOptionText: { color: '#d8dfec', fontSize: 13, fontWeight: '600' },
});
