import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { BinderApi, BinderSet } from '@/lib/api';
import { getCachedSets, setCachedSets } from '@/lib/offline';
import { Theme } from '@/lib/theme';
import { useTheme } from '@/lib/useTheme';

const GAMES = ['MTG', 'Pokémon', 'Yu-Gi-Oh!', 'Lorcana', 'One Piece', 'Riftbound'];
const LANGS = ['EN', 'JP', 'KO', 'ZH', 'FR', 'DE'];
const SETS_PER_PAGE = 24;

export default function SearchScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [game, setGame] = useState('MTG');
  const [lang, setLang] = useState('EN');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sets, setSets] = useState<BinderSet[]>([]);

  async function loadSets(nextGame = game, nextLang = lang) {
    try {
      setLoading(true);
      setError('');
      const data = await BinderApi.getSets(nextGame, nextLang);
      const next = Array.isArray(data) ? data : [];
      setSets(next);
      await setCachedSets(nextGame, nextLang, next);
    } catch (err) {
      const cached = await getCachedSets(nextGame, nextLang);
      setSets(cached || []);
      setError(err instanceof Error ? `${err.message} (showing cached sets)` : 'Could not load sets.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSets();
  }, [game, lang]);

  useEffect(() => {
    setPage(1);
  }, [game, lang, query]);

  const filteredSets = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sets;
    return sets.filter(set =>
      String(set.name || '').toLowerCase().includes(q)
      || String(set.code || '').toLowerCase().includes(q)
    );
  }, [sets, query]);

  const totalPages = Math.max(1, Math.ceil(filteredSets.length / SETS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const paginatedSets = filteredSets.slice((safePage - 1) * SETS_PER_PAGE, safePage * SETS_PER_PAGE);

  async function changePage(nextPage: number) {
    const targetPage = Math.max(1, Math.min(totalPages, nextPage));
    setPage(targetPage);
    await loadSets(game, lang);
  }

  return (
    <View style={styles.screen}>
      <View style={styles.heroCard}>
        <Text style={styles.title}>Search Sets</Text>
        <Text style={styles.subtitle}>Browse by game and language, then dive into set cards.</Text>
      </View>

      <FlatList
        horizontal
        data={GAMES}
        keyExtractor={item => item}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
        renderItem={({ item }) => (
          <Pressable style={[styles.chip, item === game && styles.chipActive]} onPress={() => setGame(item)}>
            <Text style={[styles.chipText, item === game && styles.chipTextActive]}>{item}</Text>
          </Pressable>
        )}
      />

      <FlatList
        horizontal
        data={LANGS}
        keyExtractor={item => item}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.chipsRow, { marginTop: 2 }]}
        renderItem={({ item }) => (
          <Pressable style={[styles.chipSmall, item === lang && styles.chipActive]} onPress={() => setLang(item)}>
            <Text style={[styles.chipText, item === lang && styles.chipTextActive]}>{item}</Text>
          </Pressable>
        )}
      />

      <TextInput
        style={styles.input}
        value={query}
        onChangeText={setQuery}
        placeholder="Filter sets..."
        placeholderTextColor="#7f8797"
      />

      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {!loading ? <Text style={styles.countText}>{filteredSets.length} set{filteredSets.length === 1 ? '' : 's'} found</Text> : null}

      <FlatList
        data={paginatedSets}
        keyExtractor={(item, idx) => item.id || `${item.name}-${idx}`}
        contentContainerStyle={{ paddingBottom: 20 }}
        ListEmptyComponent={!loading ? <Text style={styles.emptyText}>No sets found.</Text> : null}
        ListFooterComponent={filteredSets.length > SETS_PER_PAGE ? (
          <View style={styles.paginationRow}>
            <Pressable style={[styles.pageBtn, safePage <= 1 && styles.pageBtnDisabled]} disabled={safePage <= 1} onPress={() => changePage(safePage - 1)}>
              <Text style={styles.pageBtnText}>Prev</Text>
            </Pressable>
            <Text style={styles.pageText}>Page {safePage} / {totalPages}</Text>
            <Pressable style={[styles.pageBtn, safePage >= totalPages && styles.pageBtnDisabled]} disabled={safePage >= totalPages} onPress={() => changePage(safePage + 1)}>
              <Text style={styles.pageBtnText}>Next</Text>
            </Pressable>
          </View>
        ) : null}
        renderItem={({ item }) => (
          <Pressable
            style={styles.setRow}
            onPress={() => router.push({ pathname: '/set-cards', params: { game, lang, setCode: item.code || item.id || '', setName: item.name || '' } })}
          >
            <Text style={styles.setName}>{item.name || 'Unnamed set'}</Text>
            <Text style={styles.setMeta}>{[item.code, item.releaseDate].filter(Boolean).join(' • ') || 'No metadata'}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.bg, padding: 16, paddingTop: 20 },
    heroCard: { backgroundColor: theme.bg2, borderColor: theme.border, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 6 },
    title: { color: theme.gold2, fontSize: 24, fontWeight: '800' },
    subtitle: { color: theme.text2, marginTop: 4, fontSize: 13 },
    chipsRow: { gap: 8, paddingVertical: 6 },
    chip: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
    chipSmall: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
    chipActive: { backgroundColor: theme.bg4, borderColor: theme.gold },
    chipText: { color: theme.text2, fontSize: 12, fontWeight: '600' },
    chipTextActive: { color: theme.gold2 },
    input: { marginTop: 8, marginBottom: 10, borderWidth: 1, borderColor: theme.border, borderRadius: 12, backgroundColor: theme.bg2, color: theme.text, paddingHorizontal: 12, paddingVertical: 10 },
    setRow: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 14, marginBottom: 8 },
    setName: { color: theme.text, fontSize: 14, fontWeight: '700' },
    setMeta: { color: theme.text3, marginTop: 4, fontSize: 12 },
    countText: { color: theme.text3, fontSize: 12, marginBottom: 8, marginLeft: 2 },
    paginationRow: { marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
    pageBtn: { borderRadius: 999, borderWidth: 1, borderColor: theme.border2, backgroundColor: theme.bg2, paddingHorizontal: 12, paddingVertical: 7 },
    pageBtnDisabled: { opacity: 0.45 },
    pageBtnText: { color: theme.text, fontSize: 12, fontWeight: '700' },
    pageText: { color: theme.text2, fontSize: 12, fontWeight: '600' },
    errorText: { marginTop: 8, color: theme.red },
    emptyText: { color: theme.text2, marginTop: 10 },
  });
}
