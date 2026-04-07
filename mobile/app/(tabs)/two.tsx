import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import { BinderApi, BinderCard, BinderSet } from '@/lib/api';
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
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanQuery, setScanQuery] = useState('');
  const [scanBestConfidencePct, setScanBestConfidencePct] = useState(0);
  const [scanOcrText, setScanOcrText] = useState('');
  const [scanResults, setScanResults] = useState<Array<BinderCard & { confidencePct?: number }>>([]);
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

  async function runScan(source: 'camera' | 'library') {
    try {
      setScanLoading(true);
      setScanError('');

      if (source === 'camera' && Platform.OS !== 'web') {
        const cameraPermission = await ImagePicker.requestCameraPermissionsAsync();
        if (!cameraPermission.granted) {
          setScanError('Camera permission is required to take a photo.');
          return;
        }
      }

      const picker = source === 'camera' && Platform.OS !== 'web'
        ? ImagePicker.launchCameraAsync
        : ImagePicker.launchImageLibraryAsync;

      const result = await picker({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
      });

      if (result.canceled || !result.assets?.[0]?.uri) return;

      const asset = result.assets[0];
      const form = new FormData();
      form.append('game', game);
      form.append('lang', lang);
      form.append('image', {
        uri: asset.uri,
        name: asset.fileName || `scan-${Date.now()}.jpg`,
        type: asset.mimeType || 'image/jpeg',
      } as any);

      const response = await BinderApi.scanCard(form);
      const matches = Array.isArray(response.matches) ? response.matches : [];
      setScanResults(matches);
      setScanQuery(response.queryUsed || '');
      setScanBestConfidencePct(Number(response.bestConfidencePct || 0));
      setScanOcrText(String(response.ocrText || ''));
      if (!matches.length) {
        setScanError('No close matches found. Try a clearer image with only one card visible.');
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Could not scan image.');
      setScanResults([]);
    } finally {
      setScanLoading(false);
    }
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

      <View style={styles.scanCard}>
        <Text style={styles.scanTitle}>Card Scanner (Phase 1)</Text>
        <Text style={styles.scanSubtitle}>Use camera or image file to find likely card matches.</Text>
        <View style={styles.scanActions}>
          <Pressable style={styles.scanBtn} onPress={() => runScan('camera')} disabled={scanLoading}>
            <Text style={styles.scanBtnText}>{scanLoading ? 'Scanning...' : Platform.OS === 'web' ? 'Use Image' : 'Camera'}</Text>
          </Pressable>
          <Pressable style={styles.scanBtnSecondary} onPress={() => runScan('library')} disabled={scanLoading}>
            <Text style={styles.scanBtnSecondaryText}>Upload</Text>
          </Pressable>
        </View>
        {scanQuery ? <Text style={styles.scanMeta}>Best OCR query: {scanQuery}</Text> : null}
        {!!scanBestConfidencePct ? <Text style={styles.scanMeta}>Top confidence: {scanBestConfidencePct}%</Text> : null}
        {scanError ? <Text style={styles.errorText}>{scanError}</Text> : null}
      </View>

      {scanResults.length ? (
        <View style={styles.scanResultsWrap}>
          <Text style={styles.scanResultsTitle}>Scanner Matches ({scanResults.length})</Text>
          <FlatList
            data={scanResults}
            horizontal
            keyExtractor={(item, idx) => item.apiId || `${item.name}-${idx}`}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingVertical: 4 }}
            renderItem={({ item }) => (
              <Pressable
                style={styles.scanResultCard}
                onPress={() => {
                  BinderApi.scanFeedback({
                    source: 'mobile-search-tab',
                    game,
                    lang,
                    queryUsed: scanQuery,
                    selectedApiId: item.apiId || '',
                    selectedName: item.name || '',
                    ocrText: scanOcrText,
                    candidates: scanResults.map((candidate) => ({
                      apiId: candidate.apiId,
                      name: candidate.name,
                      setCode: candidate.setCode,
                      confidencePct: candidate.confidencePct,
                    })),
                  }).catch(() => {});

                  router.push({ pathname: '/card-details', params: {
                    name: item.name || '', game: item.game || game, set: item.set || '', setCode: item.setCode || '', number: item.number || '', rarity: item.rarity || '', typeLine: item.typeLine || '', language: item.language || lang, description: item.description || '', imageUrl: item.imageUrl || ''
                  } });
                }}
              >
                <Text style={styles.scanResultName} numberOfLines={2}>{item.name || 'Unknown card'}</Text>
                <Text style={styles.scanResultMeta} numberOfLines={1}>{[item.set, item.setCode].filter(Boolean).join(' • ') || 'No metadata'}</Text>
                {typeof item.confidencePct === 'number' ? <Text style={styles.scanConfidence}>{item.confidencePct}% confidence</Text> : null}
              </Pressable>
            )}
          />
        </View>
      ) : null}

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
    scanCard: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12, marginBottom: 8 },
    scanTitle: { color: theme.text, fontSize: 14, fontWeight: '700' },
    scanSubtitle: { color: theme.text3, fontSize: 12, marginTop: 4 },
    scanActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
    scanBtn: { borderRadius: 10, borderWidth: 1, borderColor: theme.green, backgroundColor: theme.bg4, paddingHorizontal: 12, paddingVertical: 8 },
    scanBtnText: { color: theme.green, fontSize: 12, fontWeight: '700' },
    scanBtnSecondary: { borderRadius: 10, borderWidth: 1, borderColor: theme.border2, backgroundColor: theme.bg, paddingHorizontal: 12, paddingVertical: 8 },
    scanBtnSecondaryText: { color: theme.text2, fontSize: 12, fontWeight: '700' },
    scanMeta: { color: theme.text3, fontSize: 11, marginTop: 8 },
    scanResultsWrap: { marginBottom: 8 },
    scanResultsTitle: { color: theme.text2, fontSize: 12, marginBottom: 6 },
    scanResultCard: { width: 180, backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 10, padding: 10 },
    scanResultName: { color: theme.text, fontSize: 13, fontWeight: '700' },
    scanResultMeta: { color: theme.text3, fontSize: 11, marginTop: 4 },
    scanConfidence: { color: theme.gold2, fontSize: 11, marginTop: 6, fontWeight: '700' },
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
