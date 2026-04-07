import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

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
  const [nameQuery, setNameQuery] = useState('');
  const [nameGame, setNameGame] = useState('All');
  const [nameLoading, setNameLoading] = useState(false);
  const [nameError, setNameError] = useState('');
  const [nameResults, setNameResults] = useState<any[]>([]);
  const [nameViewOpen, setNameViewOpen] = useState(false);
  const nameSearchInFlightRef = useRef(false);
  const nameSearchAbortRef = useRef<AbortController | null>(null);
  const nameSearchRequestIdRef = useRef(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sets, setSets] = useState<BinderSet[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);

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
    return () => {
      if (nameSearchAbortRef.current) {
        nameSearchAbortRef.current.abort();
      }
      nameSearchInFlightRef.current = false;
    };
  }, []);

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

  function changePage(nextPage: number) {
    setPage(Math.max(1, Math.min(totalPages, nextPage)));
  }

  async function runNameSearch() {
    if (nameSearchInFlightRef.current) return;

    const q = nameQuery.trim();
    if (!q) {
      setNameError('Enter a card name, set name, or both.');
      setNameResults([]);
      return;
    }

    if (nameSearchAbortRef.current) {
      nameSearchAbortRef.current.abort();
    }
    const requestId = ++nameSearchRequestIdRef.current;
    const controller = new AbortController();
    nameSearchAbortRef.current = controller;
    nameSearchInFlightRef.current = true;

    setNameLoading(true);
    setNameError('');
    setNameViewOpen(true);
    setNameResults([]);
    try {
      const allGames = nameGame === 'All';
      const results = await BinderApi.searchCards(q, allGames ? 'MTG' : nameGame, allGames, { signal: controller.signal });
      if (requestId !== nameSearchRequestIdRef.current) return;
      const nextResults = Array.isArray(results) ? results : [];
      setNameResults(nextResults);
      if (!nextResults.length) {
        setNameError('No cards found. Try card name, set name, or a combined query like "Pikachu Base Set".');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (requestId !== nameSearchRequestIdRef.current) return;
      setNameResults([]);
      setNameError(err instanceof Error ? err.message : 'Card name search failed.');
    } finally {
      if (requestId === nameSearchRequestIdRef.current) {
        setNameLoading(false);
        nameSearchInFlightRef.current = false;
      }
    }
  }

  function clearNameSearch() {
    if (nameSearchAbortRef.current) {
      nameSearchAbortRef.current.abort();
      nameSearchAbortRef.current = null;
    }
    nameSearchInFlightRef.current = false;
    setNameQuery('');
    setNameError('');
    setNameResults([]);
    setNameViewOpen(false);
    setNameLoading(false);
  }

  return (
    <View style={styles.screen}>
      <View style={styles.heroCard}>
        <Text style={styles.title}>Search Sets</Text>
        <Text style={styles.subtitle}>Browse by game and language, then dive into set cards.</Text>
      </View>

      <View style={styles.filtersSummaryRow}>
        <Pressable style={styles.filterBtn} onPress={() => setFiltersOpen(true)}>
          <Text style={styles.filterBtnText}>Filters</Text>
        </Pressable>
        <View style={styles.summaryChips}>
          <View style={styles.summaryChip}><Text style={styles.summaryChipText}>{game}</Text></View>
          <View style={styles.summaryChip}><Text style={styles.summaryChipText}>{lang}</Text></View>
          <View style={styles.summaryChip}><Text style={styles.summaryChipText}>{query.trim() ? `"${query.trim()}"` : 'All sets'}</Text></View>
        </View>
      </View>

      <View style={styles.nameSearchCard}>
        <Text style={styles.nameSearchTitle}>Card Name Search</Text>
        <Text style={styles.nameSearchSubtitle}>Search one game or all games by card name.</Text>

        <TextInput
          style={styles.nameInput}
          value={nameQuery}
          onChangeText={setNameQuery}
          placeholder="Card name, set name, or both"
          placeholderTextColor="#7f8797"
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={runNameSearch}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.nameGameRow}>
          <Pressable
            style={[styles.nameGameChip, nameGame === 'All' && styles.nameGameChipActive]}
            onPress={() => setNameGame('All')}
          >
            <Text style={[styles.nameGameChipText, nameGame === 'All' && styles.nameGameChipTextActive]}>All</Text>
          </Pressable>
          {GAMES.map((item) => (
            <Pressable
              key={`name-${item}`}
              style={[styles.nameGameChip, nameGame === item && styles.nameGameChipActive]}
              onPress={() => setNameGame(item)}
            >
              <Text style={[styles.nameGameChipText, nameGame === item && styles.nameGameChipTextActive]}>{item}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={styles.nameActionsRow}>
          <Pressable style={styles.nameSearchBtn} onPress={runNameSearch} disabled={nameLoading}>
            <Text style={styles.nameSearchBtnText}>{nameLoading ? 'Searching...' : 'Search cards'}</Text>
          </Pressable>
          <Pressable style={styles.nameClearBtn} onPress={clearNameSearch} disabled={nameLoading}>
            <Text style={styles.nameClearBtnText}>Clear</Text>
          </Pressable>
        </View>

        {nameError ? <Text style={styles.errorText}>{nameError}</Text> : null}
      </View>

      {nameViewOpen ? (
        <View style={styles.nameResultsWrap}>
          <View style={styles.nameResultsHead}>
            <Pressable style={styles.backToSetsBtn} onPress={() => setNameViewOpen(false)}>
              <Text style={styles.backToSetsBtnText}>← Back to sets</Text>
            </Pressable>
            <Text style={styles.nameResultsTitle}>Card results ({nameResults.length})</Text>
          </View>
          {nameLoading ? (
            <View style={styles.nameLoadingWrap}>
              <ActivityIndicator />
            </View>
          ) : nameResults.length ? (
            <FlatList
              data={nameResults}
              keyExtractor={(item, idx) => item.apiId || `${item.name}-${item.setCode}-${idx}`}
              contentContainerStyle={styles.nameResultsList}
              renderItem={({ item }) => (
                <Pressable
                  style={styles.nameResultRow}
                  onPress={() => {
                    router.push({
                      pathname: '/card-details',
                      params: {
                        name: item.name || '',
                        game: item.game || 'MTG',
                        set: item.set || '',
                        setCode: item.setCode || '',
                        number: item.number || '',
                        rarity: item.rarity || '',
                        typeLine: item.typeLine || '',
                        language: item.language || lang,
                        description: item.description || '',
                        imageUrl: item.imageUrl || '',
                      },
                    });
                  }}
                >
                  <View style={styles.nameResultThumbWrap}>
                    {item.imageUrl ? (
                      <Image source={{ uri: item.imageUrl }} style={styles.nameResultThumb} resizeMode="cover" />
                    ) : (
                      <View style={styles.nameResultThumbFallback}>
                        <Text style={styles.nameResultThumbFallbackText}>CARD</Text>
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.nameResultName} numberOfLines={1}>{item.name || 'Unknown card'}</Text>
                    <Text style={styles.nameResultMeta} numberOfLines={1}>{[item.game, item.set, item.setCode].filter(Boolean).join(' • ') || 'No metadata'}</Text>
                  </View>
                </Pressable>
              )}
            />
          ) : (
            <Text style={styles.emptyText}>No cards found for that query.</Text>
          )}
        </View>
      ) : null}

      {!nameViewOpen ? (
        <>
          {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          {!loading ? <Text style={styles.countText}>{filteredSets.length} set{filteredSets.length === 1 ? '' : 's'} found</Text> : null}
        </>
      ) : null}

      {!nameViewOpen ? (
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
              <View style={styles.setRowIconWrap}>
                {item.iconUrl ? (
                  <Image source={{ uri: item.iconUrl }} style={styles.setRowIcon} resizeMode="contain" />
                ) : (
                  <View style={styles.setRowIconFallback}>
                    <Text style={styles.setRowIconFallbackText}>SET</Text>
                  </View>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.setName}>{item.name || 'Unnamed set'}</Text>
                <Text style={styles.setMeta}>{[item.code, item.releaseDate].filter(Boolean).join(' • ') || 'No metadata'}</Text>
              </View>
            </Pressable>
          )}
        />
      ) : null}

      <Modal visible={filtersOpen} transparent animationType="slide" onRequestClose={() => setFiltersOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Search Filters</Text>
            <ScrollView contentContainerStyle={styles.modalContent}>
              <Text style={styles.modalLabel}>Game</Text>
              <View style={styles.modalChipRow}>
                {GAMES.map((item) => (
                  <Pressable key={item} style={[styles.modalChip, item === game && styles.modalChipActive]} onPress={() => setGame(item)}>
                    <Text style={[styles.modalChipText, item === game && styles.modalChipTextActive]}>{item}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.modalLabel}>Language</Text>
              <View style={styles.modalChipRow}>
                {LANGS.map((item) => (
                  <Pressable key={item} style={[styles.modalChip, item === lang && styles.modalChipActive]} onPress={() => setLang(item)}>
                    <Text style={[styles.modalChipText, item === lang && styles.modalChipTextActive]}>{item}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.modalLabel}>Set Filter</Text>
              <TextInput
                style={styles.modalInput}
                value={query}
                onChangeText={setQuery}
                placeholder="Filter sets..."
                placeholderTextColor="#7f8797"
              />
            </ScrollView>
            <View style={styles.modalActions}>
              <Pressable style={styles.modalDoneBtn} onPress={() => setFiltersOpen(false)}>
                <Text style={styles.modalDoneText}>Done</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.bg, padding: 16, paddingTop: 20 },
    heroCard: { backgroundColor: theme.bg2, borderColor: theme.border, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 6 },
    title: { color: theme.gold2, fontSize: 24, fontWeight: '800' },
    subtitle: { color: theme.text2, marginTop: 4, fontSize: 13 },
    filtersSummaryRow: { marginTop: 8, marginBottom: 10, flexDirection: 'row', gap: 8, alignItems: 'center' },
    filterBtn: { borderRadius: 10, borderWidth: 1, borderColor: theme.gold, backgroundColor: theme.bg2, paddingHorizontal: 12, paddingVertical: 8 },
    filterBtnText: { color: theme.gold2, fontSize: 12, fontWeight: '700' },
    summaryChips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    summaryChip: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
    summaryChipText: { color: theme.text2, fontSize: 11, fontWeight: '600' },
    nameSearchCard: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12, marginBottom: 10 },
    nameSearchTitle: { color: theme.text, fontSize: 14, fontWeight: '700' },
    nameSearchSubtitle: { color: theme.text3, fontSize: 12, marginTop: 4, marginBottom: 8 },
    nameInput: { borderWidth: 1, borderColor: theme.border, borderRadius: 10, backgroundColor: theme.bg, color: theme.text, paddingHorizontal: 12, paddingVertical: 10 },
    nameGameRow: { flexDirection: 'row', gap: 8, paddingTop: 10, paddingBottom: 4 },
    nameGameChip: { backgroundColor: theme.bg, borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7 },
    nameGameChipActive: { borderColor: theme.gold, backgroundColor: theme.bg4 },
    nameGameChipText: { color: theme.text2, fontSize: 12, fontWeight: '600' },
    nameGameChipTextActive: { color: theme.gold2 },
    nameActionsRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
    nameSearchBtn: { flex: 1, borderRadius: 10, borderWidth: 1, borderColor: theme.gold, backgroundColor: theme.gold, paddingVertical: 9, alignItems: 'center' },
    nameSearchBtnText: { color: '#111', fontSize: 12, fontWeight: '800' },
    nameClearBtn: { borderRadius: 10, borderWidth: 1, borderColor: theme.border2, backgroundColor: theme.bg, paddingHorizontal: 14, justifyContent: 'center' },
    nameClearBtnText: { color: theme.text2, fontSize: 12, fontWeight: '700' },
    nameResultsWrap: { marginBottom: 8, flex: 1 },
    nameLoadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 24 },
    nameResultsList: { paddingBottom: 20 },
    nameResultsHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' },
    backToSetsBtn: { borderRadius: 999, borderWidth: 1, borderColor: theme.border2, backgroundColor: theme.bg2, paddingHorizontal: 10, paddingVertical: 6 },
    backToSetsBtnText: { color: theme.text2, fontSize: 11, fontWeight: '700' },
    nameResultsTitle: { color: theme.text2, fontSize: 12, marginLeft: 2 },
    nameResultRow: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 10, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 10 },
    nameResultThumbWrap: { width: 40, height: 56, borderRadius: 7, overflow: 'hidden', backgroundColor: theme.bg, borderWidth: 1, borderColor: theme.border },
    nameResultThumb: { width: '100%', height: '100%' },
    nameResultThumbFallback: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
    nameResultThumbFallbackText: { color: theme.text3, fontSize: 9, fontWeight: '800' },
    nameResultName: { color: theme.text, fontSize: 13, fontWeight: '700' },
    nameResultMeta: { color: theme.text3, marginTop: 3, fontSize: 11 },
    chipsRow: { gap: 8, paddingVertical: 6 },
    chip: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
    chipSmall: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
    chipActive: { backgroundColor: theme.bg4, borderColor: theme.gold },
    chipText: { color: theme.text2, fontSize: 12, fontWeight: '600' },
    chipTextActive: { color: theme.gold2 },
    input: { marginTop: 8, marginBottom: 10, borderWidth: 1, borderColor: theme.border, borderRadius: 12, backgroundColor: theme.bg2, color: theme.text, paddingHorizontal: 12, paddingVertical: 10 },
    setRow: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 10 },
    setRowIconWrap: {
      width: 46,
      height: 46,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.bg,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    setRowIcon: { width: 40, height: 40 },
    setRowIconFallback: { alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%' },
    setRowIconFallbackText: { color: theme.text3, fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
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
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    modal: { backgroundColor: theme.bg2, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: theme.border2, maxHeight: '86%', paddingTop: 14 },
    modalTitle: { color: theme.gold2, fontSize: 18, fontWeight: '800', paddingHorizontal: 16, marginBottom: 12 },
    modalContent: { paddingHorizontal: 16, paddingBottom: 16 },
    modalLabel: { color: theme.text2, fontSize: 12, fontWeight: '700', marginTop: 8, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 },
    modalChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
    modalChip: { backgroundColor: theme.bg, borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
    modalChipActive: { borderColor: theme.gold, backgroundColor: theme.bg4 },
    modalChipText: { color: theme.text2, fontSize: 12, fontWeight: '600' },
    modalChipTextActive: { color: theme.gold2 },
    modalInput: { borderWidth: 1, borderColor: theme.border, borderRadius: 10, backgroundColor: theme.bg, color: theme.text, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8 },
    modalActions: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: theme.border },
    modalDoneBtn: { borderRadius: 10, borderWidth: 1, borderColor: theme.gold, backgroundColor: theme.gold, paddingVertical: 10, alignItems: 'center' },
    modalDoneText: { color: '#111', fontSize: 13, fontWeight: '800' },
  });
}
