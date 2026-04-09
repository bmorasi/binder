import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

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
  const [setSort, setSetSort] = useState<'newest' | 'oldest'>('newest');
  const [advancedSearch, setAdvancedSearch] = useState(false);
  const [setFiltersCollapsed, setSetFiltersCollapsed] = useState(false);
  const [nameQuery, setNameQuery] = useState('');
  const [nameGame, setNameGame] = useState('All');
  const [nameLoading, setNameLoading] = useState(false);
  const [nameError, setNameError] = useState('');
  const [nameResults, setNameResults] = useState<any[]>([]);
  const [nameSuggestQuery, setNameSuggestQuery] = useState('');
  const [nameSuggestions, setNameSuggestions] = useState<any[]>([]);
  const [nameSuggestionsLoading, setNameSuggestionsLoading] = useState(false);
  const [nameSuggestionsOpen, setNameSuggestionsOpen] = useState(false);
  const [setSuggestionsOpen, setSetSuggestionsOpen] = useState(false);
  const [nameViewOpen, setNameViewOpen] = useState(false);
  const nameSearchInFlightRef = useRef(false);
  const nameSearchAbortRef = useRef<AbortController | null>(null);
  const nameSearchRequestIdRef = useRef(0);
  const nameSuggestAbortRef = useRef<AbortController | null>(null);
  const nameSuggestCacheRef = useRef<Map<string, any[]>>(new Map());
  const nameSuggestPrefetchInFlightRef = useRef<Set<string>>(new Set());
  const nameSuggestRequestIdRef = useRef(0);
  const lastNameSuggestRef = useRef<{ q: string; results: any[] }>({ q: '', results: [] });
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
    return () => {
      if (nameSearchAbortRef.current) {
        nameSearchAbortRef.current.abort();
      }
      if (nameSuggestAbortRef.current) {
        nameSuggestAbortRef.current.abort();
      }
      nameSuggestPrefetchInFlightRef.current.clear();
      setNameSuggestionsLoading(false);
      nameSearchInFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    const q = nameQuery.trim();
    const id = setTimeout(() => setNameSuggestQuery(q), 90);
    return () => clearTimeout(id);
  }, [nameQuery]);

  function getCachedPrefixSuggestions(cache: Map<string, any[]>, gameKey: string, q: string, maxItems = 8) {
    const normalizedQ = String(q || '').toLowerCase();
    for (let i = normalizedQ.length - 1; i >= 2; i -= 1) {
      const prefixKey = `${gameKey}|${normalizedQ.slice(0, i)}`;
      const cached = cache.get(prefixKey);
      if (!Array.isArray(cached) || !cached.length) continue;
      return cached
        .filter((item) => String(item?.name || '').toLowerCase().includes(normalizedQ))
        .slice(0, maxItems);
    }
    return [];
  }

  function dedupeSuggestions(list: any[], maxItems = 8) {
    const seen = new Set<string>();
    const deduped: any[] = [];
    for (const item of list || []) {
      const key = `${item?.name || ''}|${item?.set || ''}|${item?.game || ''}`;
      if (!item?.name || seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
      if (deduped.length >= maxItems) break;
    }
    return deduped;
  }

  function balanceSuggestionsByGame(list: any[], maxItems = 8) {
    const grouped = new Map<string, any[]>();
    for (const item of dedupeSuggestions(list, 120)) {
      const gameKey = String(item?.game || 'Unknown');
      if (!grouped.has(gameKey)) grouped.set(gameKey, []);
      grouped.get(gameKey)?.push(item);
    }
    const games = Array.from(grouped.keys());
    const balanced: any[] = [];
    while (balanced.length < maxItems && games.length) {
      let progressed = false;
      for (const g of games) {
        const queue = grouped.get(g) || [];
        if (!queue.length) continue;
        balanced.push(queue.shift());
        progressed = true;
        if (balanced.length >= maxItems) break;
      }
      if (!progressed) break;
    }
    return dedupeSuggestions(balanced, maxItems);
  }

  function getLikelyNextQueries(q: string, results: any[] = [], maxItems = 2) {
    const normalizedQ = String(q || '').toLowerCase();
    if (normalizedQ.length < 2) return [];
    const counts = new Map<string, number>();
    for (const item of results || []) {
      const name = String(item?.name || '').toLowerCase();
      if (!name.startsWith(normalizedQ)) continue;
      const nextChar = name.charAt(normalizedQ.length);
      if (!nextChar || !/[a-z0-9]/.test(nextChar)) continue;
      counts.set(nextChar, (counts.get(nextChar) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxItems)
      .map(([ch]) => `${q}${ch}`);
  }

  async function prefetchLikelyNameSuggestions(q: string, seedResults: any[], gameKey: string, allGames: boolean) {
    const nextQueries = getLikelyNextQueries(q, seedResults, 2);
    if (!nextQueries.length) return;

    for (const nextQ of nextQueries) {
      const cacheKey = `${gameKey}|${String(nextQ).toLowerCase()}`;
      if (nameSuggestCacheRef.current.has(cacheKey)) continue;
      if (nameSuggestPrefetchInFlightRef.current.has(cacheKey)) continue;

      nameSuggestPrefetchInFlightRef.current.add(cacheKey);
      try {
        const raw = allGames
          ? await BinderApi.searchCards(nextQ, 'MTG', true, undefined, 24)
          : await BinderApi.searchCards(nextQ, gameKey, false, undefined, 12);
        const nextList = allGames
          ? balanceSuggestionsByGame(Array.isArray(raw) ? raw : [], 8)
          : dedupeSuggestions(Array.isArray(raw) ? raw : [], 8);
        nameSuggestCacheRef.current.set(cacheKey, nextList);
      } catch {
      } finally {
        nameSuggestPrefetchInFlightRef.current.delete(cacheKey);
      }
    }
  }

  useEffect(() => {
    const q = nameSuggestQuery;
    const allGames = nameGame === 'All';
    if (!nameSuggestionsOpen || q.length < 2) {
      setNameSuggestions([]);
      setNameSuggestionsLoading(false);
      return;
    }

    const cacheKey = `${nameGame}|${q.toLowerCase()}`;
    const cached = nameSuggestCacheRef.current.get(cacheKey);
    if (cached) {
      setNameSuggestions(cached);
      lastNameSuggestRef.current = { q, results: cached };
      prefetchLikelyNameSuggestions(q, cached, nameGame, allGames);
      setNameSuggestionsLoading(false);
      return;
    }

    const prev = lastNameSuggestRef.current;
    if (prev.q && q.toLowerCase().startsWith(prev.q.toLowerCase()) && Array.isArray(prev.results) && prev.results.length) {
      const instant = prev.results
        .filter((item) => String(item?.name || '').toLowerCase().includes(q.toLowerCase()))
        .slice(0, 8);
      if (instant.length) setNameSuggestions(instant);
    }

    const cachedPrefix = getCachedPrefixSuggestions(nameSuggestCacheRef.current, nameGame, q, 8);
    if (cachedPrefix.length) setNameSuggestions(cachedPrefix);

    if (nameSuggestAbortRef.current) {
      nameSuggestAbortRef.current.abort();
    }

    const controller = new AbortController();
    nameSuggestAbortRef.current = controller;
    const requestId = ++nameSuggestRequestIdRef.current;
    setNameSuggestionsLoading(true);

    const run = async () => {
      try {
        if (allGames) {
          const merged = await BinderApi.searchCards(q, 'MTG', true, { signal: controller.signal }, 24);
          if (controller.signal.aborted) return;
          const finalList = balanceSuggestionsByGame(Array.isArray(merged) ? merged : [], 8);
          nameSuggestCacheRef.current.set(cacheKey, finalList);
          lastNameSuggestRef.current = { q, results: finalList };
          setNameSuggestions(finalList);
          prefetchLikelyNameSuggestions(q, finalList, nameGame, allGames);
          return;
        }

        const results = await BinderApi.searchCards(q, nameGame, false, { signal: controller.signal }, 12);
        if (controller.signal.aborted) return;
        const finalList = dedupeSuggestions(Array.isArray(results) ? results : []);
        nameSuggestCacheRef.current.set(cacheKey, finalList);
        lastNameSuggestRef.current = { q, results: finalList };
        setNameSuggestions(finalList);
        prefetchLikelyNameSuggestions(q, finalList, nameGame, allGames);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setNameSuggestions([]);
      } finally {
        if (requestId === nameSuggestRequestIdRef.current) {
          setNameSuggestionsLoading(false);
        }
      }
    };
    run();

    return () => controller.abort();
  }, [nameSuggestQuery, nameGame, nameSuggestionsOpen]);

  useEffect(() => {
    setPage(1);
  }, [game, lang, query, setSort]);

  useEffect(() => {
    if (advancedSearch) {
      if (nameSearchAbortRef.current) {
        nameSearchAbortRef.current.abort();
        nameSearchAbortRef.current = null;
      }
      nameSearchInFlightRef.current = false;
      setNameLoading(false);
      setNameViewOpen(false);
      setNameError('');
      setNameResults([]);
      return;
    }

    setQuery('');
  }, [advancedSearch]);

  const filteredSets = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = !q ? sets : sets.filter(set =>
      String(set.name || '').toLowerCase().includes(q)
      || String(set.code || '').toLowerCase().includes(q)
    );
    return [...base].sort((a, b) => {
      const aTs = Number.isFinite(Date.parse(String(a?.releaseDate || ''))) ? Date.parse(String(a?.releaseDate || '')) : null;
      const bTs = Number.isFinite(Date.parse(String(b?.releaseDate || ''))) ? Date.parse(String(b?.releaseDate || '')) : null;

      if (aTs !== null && bTs !== null && aTs !== bTs) {
        return setSort === 'oldest' ? aTs - bTs : bTs - aTs;
      }
      if (aTs !== null && bTs === null) return -1;
      if (aTs === null && bTs !== null) return 1;
      return String(a?.name || '').localeCompare(String(b?.name || ''));
    });
  }, [sets, query, setSort]);

  const setSuggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!advancedSearch || !setSuggestionsOpen || q.length < 1) return [];

    return filteredSets.slice(0, 8);
  }, [advancedSearch, filteredSets, query, setSuggestionsOpen]);

  const totalPages = Math.max(1, Math.ceil(filteredSets.length / SETS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const paginatedSets = filteredSets.slice((safePage - 1) * SETS_PER_PAGE, safePage * SETS_PER_PAGE);

  function changePage(nextPage: number) {
    setPage(Math.max(1, Math.min(totalPages, nextPage)));
  }

  function openCardDetails(item: any) {
    router.push({
      pathname: '/card-details',
      params: {
        name: item?.name || '',
        game: item?.game || 'MTG',
        set: item?.set || '',
        setCode: item?.setCode || '',
        number: item?.number || '',
        rarity: item?.rarity || '',
        typeLine: item?.typeLine || '',
        language: item?.language || lang,
        description: item?.description || '',
        imageUrl: item?.imageUrl || '',
      },
    });
  }

  function openSet(item: BinderSet) {
    router.push({ pathname: '/set-cards', params: { game, lang, setCode: item.code || item.id || '', setName: item.name || '' } });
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
      if (allGames) {
        const merged = await BinderApi.searchCards(q, 'MTG', true, { signal: controller.signal });

        if (requestId !== nameSearchRequestIdRef.current || controller.signal.aborted) return;
        const nextResults = Array.isArray(merged) ? merged : [];
        setNameResults(nextResults);

        if (!nextResults.length) {
          setNameError('No cards found. Try card name, set name, or a combined query like "Pikachu Base Set".');
        }
      } else {
        const results = await BinderApi.searchCards(q, nameGame, false, { signal: controller.signal });
        if (requestId !== nameSearchRequestIdRef.current) return;
        const nextResults = Array.isArray(results) ? results : [];
        setNameResults(nextResults);
        if (!nextResults.length) {
          setNameError('No cards found. Try card name, set name, or a combined query like "Pikachu Base Set".');
        }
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
        <Text style={styles.title}>Search</Text>
        <Text style={styles.subtitle}>Use Search by Name or enable Advanced Search to browse sets.</Text>
      </View>

      <View style={styles.advancedToggleRow}>
        <Text style={styles.advancedToggleLabel}>Advanced Search</Text>
        <Pressable
          style={[styles.advancedToggleTrack, advancedSearch && styles.advancedToggleTrackOn]}
          onPress={() => setAdvancedSearch((v) => !v)}
        >
          <View style={[styles.advancedToggleThumb, advancedSearch && styles.advancedToggleThumbOn]} />
        </Pressable>
      </View>

      {!advancedSearch ? (
      <View style={styles.nameSearchCard}>
        <Text style={styles.nameSearchTitle}>Card Name Search</Text>
        <Text style={styles.nameSearchSubtitle}>Search one game or all games by card name.</Text>

        <TextInput
          style={styles.nameInput}
          value={nameQuery}
          onChangeText={setNameQuery}
          onFocus={() => setNameSuggestionsOpen(true)}
          onBlur={() => setTimeout(() => setNameSuggestionsOpen(false), 120)}
          placeholder="Card name, set name, or both"
          placeholderTextColor="#7f8797"
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={runNameSearch}
        />

        {nameSuggestionsOpen && (nameSuggestionsLoading || nameSuggestions.length) ? (
          <View style={styles.nameSuggestList}>
            {nameSuggestionsLoading ? (
              <View style={styles.nameSuggestLoadingRow}>
                <ActivityIndicator size="small" color={theme.gold2} />
                <Text style={styles.nameSuggestLoadingText}>Loading suggestions...</Text>
              </View>
            ) : null}
            {nameSuggestions.map((item, idx) => (
              <Pressable
                key={item.apiId || `${item.name}-${item.setCode}-${idx}`}
                style={styles.nameSuggestItem}
                onPress={() => {
                  setNameQuery(item.name || '');
                  setNameSuggestionsOpen(false);
                  openCardDetails(item);
                }}
              >
                <View style={styles.nameSuggestThumbWrap}>
                  {item.imageUrl ? (
                    <Image source={{ uri: item.imageUrl }} style={styles.nameSuggestThumb} resizeMode="cover" />
                  ) : (
                    <View style={styles.nameSuggestThumbFallback}>
                      <Text style={styles.nameSuggestThumbFallbackText}>CARD</Text>
                    </View>
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.nameSuggestName} numberOfLines={1}>{item.name || 'Unknown card'}</Text>
                  <Text style={styles.nameSuggestMeta} numberOfLines={1}>{[item.game, item.set, item.setCode].filter(Boolean).join(' • ')}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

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
      ) : null}

      {advancedSearch ? (
        <View style={styles.advancedFiltersCard}>
          <Pressable style={styles.advancedFiltersHead} onPress={() => setSetFiltersCollapsed((v) => !v)}>
            <Text style={styles.advancedFiltersTitle}>Set Filters</Text>
            <Text style={styles.advancedFiltersChevron}>{setFiltersCollapsed ? '▾' : '▴'}</Text>
          </Pressable>

          {!setFiltersCollapsed ? (
          <>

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

          <Text style={styles.modalLabel}>Set Order</Text>
          <View style={styles.modalChipRow}>
            <Pressable style={[styles.modalChip, setSort === 'newest' && styles.modalChipActive]} onPress={() => setSetSort('newest')}>
              <Text style={[styles.modalChipText, setSort === 'newest' && styles.modalChipTextActive]}>Newest to Oldest</Text>
            </Pressable>
            <Pressable style={[styles.modalChip, setSort === 'oldest' && styles.modalChipActive]} onPress={() => setSetSort('oldest')}>
              <Text style={[styles.modalChipText, setSort === 'oldest' && styles.modalChipTextActive]}>Oldest to Newest</Text>
            </Pressable>
          </View>

          <Text style={styles.modalLabel}>Set Filter</Text>
          <TextInput
            style={styles.modalInput}
            value={query}
            onChangeText={setQuery}
            onFocus={() => setSetSuggestionsOpen(true)}
            onBlur={() => setTimeout(() => setSetSuggestionsOpen(false), 120)}
            placeholder="Filter sets..."
            placeholderTextColor="#7f8797"
          />
          {setSuggestionsOpen && setSuggestions.length ? (
            <View style={styles.setSuggestList}>
              {setSuggestions.map((item, idx) => (
                <Pressable
                  key={item.id || `${item.name}-${idx}`}
                  style={styles.setSuggestItem}
                  onPress={() => {
                    setQuery(item.name || '');
                    setSetSuggestionsOpen(false);
                    openSet(item);
                  }}
                >
                  <View style={styles.setSuggestThumbWrap}>
                    {item.iconUrl ? (
                      <Image source={{ uri: item.iconUrl }} style={styles.setSuggestThumb} resizeMode="contain" />
                    ) : (
                      <View style={styles.setSuggestThumbFallback}>
                        <Text style={styles.setSuggestThumbFallbackText}>SET</Text>
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.setSuggestName} numberOfLines={1}>{item.name || 'Unnamed set'}</Text>
                    <Text style={styles.setSuggestMeta} numberOfLines={1}>{[item.code, item.releaseDate].filter(Boolean).join(' • ')}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
          </>
          ) : null}
        </View>
      ) : null}

      {!advancedSearch && nameViewOpen ? (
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

      {advancedSearch ? (
        <>
          {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          {!loading ? <Text style={styles.countText}>{filteredSets.length} set{filteredSets.length === 1 ? '' : 's'} found</Text> : null}
        </>
      ) : null}

      {advancedSearch ? (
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
    </View>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.bg, padding: 16, paddingTop: 20 },
    heroCard: { backgroundColor: theme.bg2, borderColor: theme.border, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 6 },
    title: { color: theme.gold2, fontSize: 24, fontWeight: '800' },
    subtitle: { color: theme.text2, marginTop: 4, fontSize: 13 },
    advancedToggleRow: { marginTop: 8, marginBottom: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
    advancedToggleLabel: { color: theme.text2, fontSize: 13, fontWeight: '700' },
    advancedToggleTrack: { width: 42, height: 24, borderRadius: 12, borderWidth: 1, borderColor: theme.border2, backgroundColor: theme.bg, paddingHorizontal: 2, justifyContent: 'center' },
    advancedToggleTrackOn: { borderColor: theme.gold, backgroundColor: theme.gold },
    advancedToggleThumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#f3f3f3' },
    advancedToggleThumbOn: { alignSelf: 'flex-end' },
    advancedFiltersCard: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12, marginBottom: 10 },
    advancedFiltersHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
    advancedFiltersTitle: { color: theme.text, fontSize: 14, fontWeight: '700' },
    advancedFiltersChevron: { color: theme.text2, fontSize: 14, fontWeight: '700' },
    nameSearchCard: { backgroundColor: theme.bg2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12, marginBottom: 10 },
    nameSearchTitle: { color: theme.text, fontSize: 14, fontWeight: '700' },
    nameSearchSubtitle: { color: theme.text3, fontSize: 12, marginTop: 4, marginBottom: 8 },
    nameInput: { borderWidth: 1, borderColor: theme.border, borderRadius: 10, backgroundColor: theme.bg, color: theme.text, paddingHorizontal: 12, paddingVertical: 10 },
    nameSuggestList: { marginTop: 6, borderWidth: 1, borderColor: theme.border, borderRadius: 10, overflow: 'hidden', backgroundColor: theme.bg },
    nameSuggestItem: { paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.border, flexDirection: 'row', alignItems: 'center', gap: 8 },
    nameSuggestThumbWrap: { width: 28, height: 40, borderRadius: 6, overflow: 'hidden', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.bg2 },
    nameSuggestThumb: { width: '100%', height: '100%' },
    nameSuggestThumbFallback: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
    nameSuggestThumbFallbackText: { color: theme.text3, fontSize: 7, fontWeight: '800' },
    nameSuggestName: { color: theme.text, fontSize: 12, fontWeight: '700' },
    nameSuggestMeta: { color: theme.text3, marginTop: 2, fontSize: 10 },
    nameSuggestLoadingRow: { paddingHorizontal: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: theme.border, flexDirection: 'row', alignItems: 'center', gap: 8 },
    nameSuggestLoadingText: { color: theme.text3, fontSize: 11, fontWeight: '600' },
    setSuggestList: { marginTop: -2, marginBottom: 4, borderWidth: 1, borderColor: theme.border, borderRadius: 10, overflow: 'hidden', backgroundColor: theme.bg },
    setSuggestItem: { paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.border, flexDirection: 'row', alignItems: 'center', gap: 8 },
    setSuggestThumbWrap: { width: 30, height: 30, borderRadius: 6, overflow: 'hidden', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.bg2, alignItems: 'center', justifyContent: 'center' },
    setSuggestThumb: { width: '100%', height: '100%' },
    setSuggestThumbFallback: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
    setSuggestThumbFallbackText: { color: theme.text3, fontSize: 8, fontWeight: '800' },
    setSuggestName: { color: theme.text, fontSize: 12, fontWeight: '700' },
    setSuggestMeta: { color: theme.text3, marginTop: 2, fontSize: 10 },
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
    modalLabel: { color: theme.text2, fontSize: 12, fontWeight: '700', marginTop: 8, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 },
    modalChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
    modalChip: { backgroundColor: theme.bg, borderWidth: 1, borderColor: theme.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
    modalChipActive: { borderColor: theme.gold, backgroundColor: theme.bg4 },
    modalChipText: { color: theme.text2, fontSize: 12, fontWeight: '600' },
    modalChipTextActive: { color: theme.gold2 },
    modalInput: { borderWidth: 1, borderColor: theme.border, borderRadius: 10, backgroundColor: theme.bg, color: theme.text, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8 },
  });
}
