import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { BinderApi, BinderCard } from '@/lib/api';
import { getSessionState } from '@/lib/session';
import { Theme } from '@/lib/theme';
import { useTheme } from '@/lib/useTheme';

type ListCardParams = {
  listId?: string;
  listName?: string;
};

export default function ListCardsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const params = useLocalSearchParams<ListCardParams>();
  const listId = String(params.listId || '');
  const listName = String(params.listName || 'List');

  const [cards, setCards] = useState<BinderCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filterGame, setFilterGame] = useState('');
  const [filterType, setFilterType] = useState('');
  const [cardImageErrors, setCardImageErrors] = useState<Set<string>>(new Set());

  function setCardImageError(id: string) {
    setCardImageErrors((prev) => new Set([...prev, id]));
  }

  function getCardTypeLabel(card: BinderCard) {
    const raw = String(card?.typeLine || '').trim();
    if (!raw) return '';
    const base = raw.split(/\s[—-]\s/)[0] || raw;
    return String(base || '').trim();
  }

  async function loadCards(refresh = false) {
    try {
      if (refresh) setRefreshing(true);
      else { setLoading(true); setCards([]); }
      setError('');

      const session = await getSessionState();
      const allCards = await BinderApi.getCards(session.userId);
      const nextCards = (Array.isArray(allCards) ? allCards : []).filter((card) => {
        const cardListId = String(card.listId || card.list || '');
        if (listId) return cardListId === listId;
        return String(card.list || '').toLowerCase() === listName.toLowerCase();
      });
      setCards(nextCards);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load list cards.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadCards();
  }, [listId, listName]);

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byName = cards.filter((card) => {
      const matchesGame = !filterGame || card.game === filterGame;
      const matchesType = !filterType || getCardTypeLabel(card) === filterType;
      if (!matchesGame || !matchesType) return false;
      if (!q) return true;
      return String(card.name || '').toLowerCase().includes(q)
        || String(card.set || '').toLowerCase().includes(q)
        || String(card.game || '').toLowerCase().includes(q)
        || String(card.number || '').toLowerCase().includes(q);
    });
    return byName.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [cards, query, filterGame, filterType]);

  const cardGames = useMemo(() => {
    const games = [...new Set(cards.map((c) => c.game).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b));
    return games;
  }, [cards]);

  const cardTypes = useMemo(() => {
    const types = [...new Set(cards.map(getCardTypeLabel).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b));
    return types;
  }, [cards]);

  return (
    <View style={styles.screen}>
      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>List Details</Text>
        <Text style={styles.title}>{listName}</Text>
        <Text style={styles.subtitle}>{filteredCards.length} card{filteredCards.length === 1 ? '' : 's'}</Text>
      </View>

      <TextInput
        style={styles.searchInput}
        value={query}
        onChangeText={setQuery}
        placeholder="Search cards in this list..."
        placeholderTextColor={theme.text3}
      />

      {cardGames.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.typeChipsRow}>
          <Pressable style={[styles.typeChip, !filterGame && styles.typeChipActive]} onPress={() => setFilterGame('')}>
            <Text style={[styles.typeChipText, !filterGame && styles.typeChipTextActive]}>All games</Text>
          </Pressable>
          {cardGames.map((game) => (
            <Pressable key={game} style={[styles.typeChip, filterGame === game && styles.typeChipActive]} onPress={() => setFilterGame(game)}>
              <Text style={[styles.typeChipText, filterGame === game && styles.typeChipTextActive]}>{game}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}

      {cardTypes.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.typeChipsRow}>
          <Pressable style={[styles.typeChip, !filterType && styles.typeChipActive]} onPress={() => setFilterType('')}>
            <Text style={[styles.typeChipText, !filterType && styles.typeChipTextActive]}>All types</Text>
          </Pressable>
          {cardTypes.map((type) => (
            <Pressable key={type} style={[styles.typeChip, filterType === type && styles.typeChipActive]} onPress={() => setFilterType(type)}>
              <Text style={[styles.typeChipText, filterType === type && styles.typeChipTextActive]}>{type}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {loading ? <ActivityIndicator style={{ marginTop: 22 }} color={theme.gold2} /> : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <FlatList
        data={filteredCards}
        keyExtractor={(item, index) => item._id || `${item.name}-${item.setCode || 'set'}-${index}`}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadCards(true)} tintColor={theme.gold2} />}
        contentContainerStyle={{ paddingBottom: 20 }}
        ListEmptyComponent={!loading ? <Text style={styles.emptyText}>No cards found in this list.</Text> : null}
        renderItem={({ item }) => (
          <Pressable
            style={styles.cardRow}
            onPress={() => router.push({
              pathname: '/card-details',
              params: {
                cardId: item._id || '',
                name: item.name || '',
                game: item.game || '',
                set: item.set || '',
                setCode: item.setCode || '',
                number: item.number || '',
                rarity: item.rarity || '',
                typeLine: item.typeLine || '',
                language: item.language || 'EN',
                description: item.description || '',
                imageUrl: item.imageUrl || '',
                quantity: String(item.quantity || 1),
                condition: item.condition || 'NM',
                foil: item.foil ? '1' : '0',
                notes: item.notes || '',
                priority: item.priority || 'medium',
                listId: item.listId || item.list || listId || 'collection',
              },
            })}
          >
            <View style={styles.thumbWrap}>
              {item.imageUrl && !cardImageErrors.has(item._id || '') ? (
                <Image source={{ uri: item.imageUrl }} style={styles.thumb} resizeMode="cover" onError={() => setCardImageError(item._id || '')} />
              ) : (
                <View style={styles.thumbFallback}>
                  <Text style={styles.thumbFallbackIcon}>♠</Text>
                  <Text style={styles.thumbFallbackText}>{item.game || 'Card'}</Text>
                </View>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardName} numberOfLines={1}>{item.name}</Text>
              <Text style={styles.cardMeta} numberOfLines={1}>{[item.game, item.set, item.setCode].filter(Boolean).join(' • ') || 'Unknown set'}</Text>
            </View>
            <View style={styles.qtyPill}>
              <Text style={styles.qtyText}>x{Math.max(1, Number(item.quantity || 1))}</Text>
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.bg, padding: 16, paddingTop: 16 },
    heroCard: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 14, padding: 14, marginBottom: 12 },
    eyebrow: { color: theme.text3, fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, fontWeight: '700', marginBottom: 4 },
    title: { color: theme.gold2, fontSize: 24, fontWeight: '800' },
    subtitle: { color: theme.text2, marginTop: 4, fontSize: 13 },
    searchInput: {
      backgroundColor: theme.bg2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      color: theme.text,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 14,
      marginBottom: 10,
    },
    typeChipsRow: { gap: 8, paddingBottom: 10 },
    typeChip: {
      backgroundColor: theme.bg2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    typeChipActive: { borderColor: theme.gold, backgroundColor: theme.bg4 },
    typeChipText: { color: theme.text2, fontSize: 12, fontWeight: '600' },
    typeChipTextActive: { color: theme.gold2 },
    cardRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.bg2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      padding: 12,
      marginBottom: 8,
      gap: 10,
    },
    thumbWrap: {
      width: 48,
      height: 68,
      borderRadius: 8,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.bg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    thumb: { width: '100%', height: '100%' },
    thumbFallback: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, gap: 4, flex: 1 },
    thumbFallbackIcon: { color: theme.text3, fontSize: 20, opacity: 0.4 },
    thumbFallbackText: { color: theme.text3, fontSize: 8, textAlign: 'center', fontWeight: '700', opacity: 0.5 },
    cardName: { color: theme.text, fontSize: 14, fontWeight: '700' },
    cardMeta: { color: theme.text3, fontSize: 12, marginTop: 4 },
    qtyPill: {
      borderWidth: 1,
      borderColor: theme.border2,
      backgroundColor: theme.bg3,
      borderRadius: 999,
      minWidth: 34,
      alignItems: 'center',
      paddingVertical: 5,
      paddingHorizontal: 8,
    },
    qtyText: { color: theme.gold2, fontSize: 12, fontWeight: '800' },
    errorText: { marginTop: 8, color: theme.red },
    emptyText: { marginTop: 8, color: theme.text2 },
  });
}
