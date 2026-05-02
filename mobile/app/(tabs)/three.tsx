import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { BinderApi, BinderCard, SharedWishlist } from '@/lib/api';
import { getAllLists, MobileList } from '@/lib/lists';
import { subscribeToBinderRealtime } from '@/lib/realtime';
import { getSessionState } from '@/lib/session';

type Mode = 'view' | 'generate';
type ShareGenerateType = 'snapshot' | 'live' | 'profile';

const CARDMARKET_GAME_PATH: Record<string, string> = {
  MTG: 'Magic',
  'PokÃ©mon': 'Pokemon',
  Lorcana: 'Lorcana',
  Riftbound: 'riftbound',
  'One Piece': 'OnePiece',
};

export default function SharedScreen() {
  const [mode, setMode] = useState<Mode>('view');
  const [code, setCode] = useState('');
  const [shared, setShared] = useState<(SharedWishlist & { cards: BinderCard[] }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Generate mode state
  const [lists, setLists] = useState<MobileList[]>([]);
  const [selectedList, setSelectedList] = useState('');
  const [shareType, setShareType] = useState<ShareGenerateType>('snapshot');
  const [generatedCode, setGeneratedCode] = useState('');
  const [generateLoading, setGenerateLoading] = useState(false);
  const [generateError, setGenerateError] = useState('');
  const [copied, setCopied] = useState(false);
  const realtimeUnsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const loadLists = async () => {
      try {
        const allLists = await getAllLists();
        setLists(allLists);
        if (allLists.length > 0) {
          setSelectedList(allLists[0].id);
        }
      } catch (err) {
        console.error('Failed to load lists:', err);
      }
    };
    loadLists();
  }, []);

  async function loadShared() {
    const trimmedCode = code.trim().toUpperCase();
    if (trimmedCode.length < 4) {
      setError('Code must be at least 4 characters');
      return;
    }

    try {
      setLoading(true);
      setError('');
      const data = await BinderApi.getShare(trimmedCode);
      if (data.error) {
        setError(data.error);
      } else {
        setShared(data as SharedWishlist & { cards: BinderCard[]; userId?: string });

        // Subscribe to real-time updates for live shares
        if (data.type === 'live' && (data as any).userId) {
          realtimeUnsubRef.current?.();
          realtimeUnsubRef.current = subscribeToBinderRealtime((data as any).userId, {
            onCardCreated: async () => {
              const updated = await BinderApi.getShare(trimmedCode);
              if (!updated.error) setShared(updated as any);
            },
            onCardUpdated: async () => {
              const updated = await BinderApi.getShare(trimmedCode);
              if (!updated.error) setShared(updated as any);
            },
            onCardDeleted: async () => {
              const updated = await BinderApi.getShare(trimmedCode);
              if (!updated.error) setShared(updated as any);
            },
          });
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load shared wishlist');
    } finally {
      setLoading(false);
    }
  }

  // Cleanup realtime subscription when screen unmounts or share is closed
  useEffect(() => {
    return () => { realtimeUnsubRef.current?.(); };
  }, []);

  async function generateCode() {
    if (!selectedList && shareType !== 'profile') {
      setGenerateError('Please select a list');
      return;
    }

    try {
      setGenerateLoading(true);
      setGenerateError('');
      const session = await getSessionState();
      const list = lists.find((l) => l.id === selectedList);
      const data = await BinderApi.createShareWithProfile(
        session.userId,
        shareType,
        shareType === 'profile' ? '' : (list?.name || ''),
        shareType === 'profile' ? '' : selectedList,
        [],
        ''
      );
      if (data.error) {
        setGenerateError(data.error);
      } else {
        setGeneratedCode(data.code);
      }
    } catch (err) {
      setGenerateError(err instanceof Error ? err.message : 'Could not generate share code');
    } finally {
      setGenerateLoading(false);
    }
  }

  function copyCode() {
    // In React Native, you'd use react-native-clipboard or similar
    // For now, we'll just show a copied indicator
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (shared) {
    const cardCount = shared.cards.length;
    const createdDate = new Date(shared.createdAt).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const isLive = shared.type === 'live';

    const getCardmarketUrl = (card: BinderCard) => {
      const gamePath = CARDMARKET_GAME_PATH[card.game || ''] || 'Pokemon';
      const q = [card.name, card.setCode || card.set].filter(Boolean).join(' ');
      return `https://www.cardmarket.com/en/${gamePath}/Products/Search?searchString=${encodeURIComponent(q)}`;
    };

    const getEbayUrl = (card: BinderCard) => {
      const q = [card.name, card.set].filter(Boolean).join(' ') + ' sold';
      return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_Sold=1&LH_Complete=1`;
    };

    async function openUrl(url: string) {
      try {
        if (await Linking.canOpenURL(url)) await Linking.openURL(url);
      } catch { /* ignore */ }
    }

    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Shared Wishlist</Text>
            <Text style={styles.headerSubtitle}>
              {shared.code} â€¢ {cardCount} cards â€¢ {createdDate}
              {isLive ? ' â€¢ ðŸ”´ Live' : ''}
            </Text>
          </View>
          <Pressable style={styles.closeBtn} onPress={() => {
            realtimeUnsubRef.current?.();
            realtimeUnsubRef.current = null;
            setShared(null);
            setCode('');
          }}>
            <Text style={styles.closeBtnText}>âœ•</Text>
          </Pressable>
        </View>

        <View style={styles.cardGrid}>
          {shared.cards.map((card, idx) => (
            <View key={card._id || `${card.name}-${idx}`} style={styles.cardItem}>
              {card.imageUrl ? (
                <Image source={{ uri: card.imageUrl }} style={styles.cardImage} />
              ) : (
                <View style={styles.cardImagePlaceholder}>
                  <Text style={styles.cardImagePlaceholderText}>â™ </Text>
                </View>
              )}
              <View style={styles.cardBody}>
                <Text style={styles.cardName} numberOfLines={2}>
                  {card.name}
                </Text>
                <Text style={styles.cardSet}>{[card.game, card.set].filter(Boolean).join(' â€¢ ')}</Text>
                <View style={styles.tagRow}>
                  {card.language && card.language !== 'EN' && (
                    <View style={styles.tag}>
                      <Text style={styles.tagText}>{card.language}</Text>
                    </View>
                  )}
                  {!card.imageUrl && (
                    <View style={styles.tag}>
                      <Text style={styles.tagText}>No Img</Text>
                    </View>
                  )}
                  {card.foil && (
                    <View style={styles.tag}>
                      <Text style={styles.tagText}>âœ¦ Foil</Text>
                    </View>
                  )}
                  {card.priority && (
                    <View style={[styles.tag, card.priority === 'high' ? styles.tagHigh : card.priority === 'medium' ? styles.tagMed : styles.tagLow]}>
                      <Text
                        style={[
                          styles.tagText,
                          card.priority === 'high' ? styles.tagHighText : card.priority === 'medium' ? styles.tagMedText : styles.tagLowText,
                        ]}
                      >
                        {card.priority === 'high' ? 'â- High' : card.priority === 'medium' ? 'â-Ž Med' : 'â-‹ Low'}
                      </Text>
                    </View>
                  )}
                </View>
                {card.notes && (
                  <Text style={styles.cardNotes} numberOfLines={2}>
                    "{card.notes}"
                  </Text>
                )}
                <View style={styles.cardLinks}>
                  <Pressable onPress={() => openUrl(getCardmarketUrl(card))}>
                    <Text style={styles.cardLinkText}>Cardmarket â†-</Text>
                  </Pressable>
                  <Pressable onPress={() => openUrl(getEbayUrl(card))}>
                    <Text style={styles.cardLinkText}>eBay Sold â†-</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    );
  }

  if (generatedCode) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.centerContent}>
          <Text style={styles.icon}>âœ“</Text>
          <Text style={styles.title}>Share Code Generated</Text>
          <View style={styles.codeBox}>
            <Text style={styles.code}>{generatedCode}</Text>
          </View>
          <Pressable style={styles.loadBtn} onPress={copyCode}>
            <Text style={styles.loadBtnText}>{copied ? 'âœ“ Copied!' : 'Copy Code'}</Text>
          </Pressable>
          <Pressable
            style={[styles.loadBtn, { backgroundColor: '#666' }]}
            onPress={() => {
              setGeneratedCode('');
              setMode('view');
            }}
          >
            <Text style={styles.loadBtnText}>Back</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.tabButtons}>
        <Pressable
          style={[styles.tabButton, mode === 'view' && styles.tabButtonActive]}
          onPress={() => setMode('view')}
        >
          <Text style={[styles.tabButtonText, mode === 'view' && styles.tabButtonTextActive]}>
            View Shared
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tabButton, mode === 'generate' && styles.tabButtonActive]}
          onPress={() => setMode('generate')}
        >
          <Text style={[styles.tabButtonText, mode === 'generate' && styles.tabButtonTextActive]}>
            Create Share
          </Text>
        </Pressable>
      </View>

      {mode === 'view' ? (
        <View style={styles.centerContent}>
          <Text style={styles.icon}>â™¦</Text>
          <Text style={styles.title}>View a Shared Wishlist</Text>
          <Text style={styles.subtitle}>Enter the code someone shared with you</Text>

          <TextInput
            style={styles.input}
            value={code}
            onChangeText={(v) => setCode(v.toUpperCase())}
            placeholder="ABC123"
            maxLength={8}
            placeholderTextColor="#7f8797"
            onSubmitEditing={loadShared}
          />

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <Pressable
            style={[styles.loadBtn, (loading || code.trim().length < 4) && styles.disabledBtn]}
            onPress={loadShared}
            disabled={loading || code.trim().length < 4}
          >
            <Text style={styles.loadBtnText}>{loading ? 'Loading...' : 'View Wishlist'}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.centerContent}>
          <Text style={styles.icon}>âœŽ</Text>
          <Text style={styles.title}>Create a Share Code</Text>
          <Text style={styles.subtitle}>Share your wishlist with others</Text>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Select List</Text>
            <ScrollView horizontal style={styles.listChips} showsHorizontalScrollIndicator={false}>
              {lists.map((list) => (
                <Pressable
                  key={list.id}
                  style={[styles.chip, selectedList === list.id && styles.chipActive]}
                  onPress={() => setSelectedList(list.id)}
                >
                  <Text
                    style={[
                      styles.chipText,
                      selectedList === list.id && styles.chipTextActive,
                    ]}
                  >
                    {list.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Share Type</Text>
            <View style={styles.typeButtons}>
              <Pressable
                style={[
                  styles.typeButton,
                  shareType === 'snapshot' && styles.typeButtonActive,
                ]}
                onPress={() => setShareType('snapshot')}
              >
                <Text
                  style={[
                    styles.typeButtonText,
                    shareType === 'snapshot' && styles.typeButtonTextActive,
                  ]}
                >
                  ðŸ“· Read-only
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.typeButton,
                  shareType === 'live' && styles.typeButtonActive,
                ]}
                onPress={() => setShareType('live')}
              >
                <Text
                  style={[
                    styles.typeButtonText,
                    shareType === 'live' && styles.typeButtonTextActive,
                  ]}
                >
                  âœï¸ Live
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.typeButton,
                  shareType === 'profile' && styles.typeButtonActive,
                ]}
                onPress={() => setShareType('profile')}
              >
                <Text
                  style={[
                    styles.typeButtonText,
                    shareType === 'profile' && styles.typeButtonTextActive,
                  ]}
                >
                  ðŸ‘¤ Profile
                </Text>
              </Pressable>
            </View>
            {shareType === 'profile' && (
              <Text style={[styles.fieldLabel, { fontSize: 11, marginTop: 8, opacity: 0.7 }]}>
                Profile shares include all your lists (respecting private settings).
              </Text>
            )}
          </View>

          {generateError ? <Text style={styles.errorText}>{generateError}</Text> : null}

          <Pressable
            style={[styles.loadBtn, generateLoading && styles.disabledBtn]}
            onPress={generateCode}
            disabled={generateLoading || (!selectedList && shareType !== 'profile')}
          >
            <Text style={styles.loadBtnText}>
              {generateLoading ? 'Generating...' : 'Generate Code'}
            </Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#12141a' },
  content: { padding: 16, paddingTop: 20, minHeight: '100%', justifyContent: 'center' },
  centerContent: { alignItems: 'center' },
  icon: { fontSize: 48, color: '#8db26c', opacity: 0.6, marginBottom: 16 },
  title: { color: '#efe6d1', fontSize: 22, fontWeight: '700', marginBottom: 8, textAlign: 'center' },
  subtitle: { color: '#9ca3b4', fontSize: 14, marginBottom: 24, textAlign: 'center' },
  input: { width: '100%', borderWidth: 1, borderColor: '#2a3146', borderRadius: 10, backgroundColor: '#1b2030', color: '#efe6d1', paddingHorizontal: 12, paddingVertical: 10, marginBottom: 12, fontSize: 16, textAlign: 'center', textTransform: 'uppercase', letterSpacing: 1 },
  errorText: { color: '#ff8f8f', fontSize: 13, marginBottom: 12, textAlign: 'center' },
  loadBtn: { borderRadius: 8, backgroundColor: '#3f8e64', paddingHorizontal: 24, paddingVertical: 12, width: '100%', alignItems: 'center', marginBottom: 12 },
  loadBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  disabledBtn: { opacity: 0.5 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#2a3146' },
  headerTitle: { color: '#efe6d1', fontSize: 20, fontWeight: '700' },
  headerSubtitle: { color: '#9ca3b4', fontSize: 12, marginTop: 4 },
  closeBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  closeBtnText: { color: '#9ca3b4', fontSize: 20 },
  cardGrid: { gap: 12 },
  cardItem: { flexDirection: 'row', gap: 10, backgroundColor: '#1b2030', borderWidth: 1, borderColor: '#2a3146', borderRadius: 12, padding: 10, overflow: 'hidden' },
  cardImage: { width: 52, height: 72, borderRadius: 6, backgroundColor: '#111' },
  cardImagePlaceholder: { width: 52, height: 72, borderRadius: 6, backgroundColor: '#252d40', alignItems: 'center', justifyContent: 'center' },
  cardImagePlaceholderText: { color: '#9ca3b4', fontSize: 16 },
  cardBody: { flex: 1 },
  cardName: { color: '#fff2d9', fontSize: 14, fontWeight: '600' },
  cardSet: { color: '#9ca3b4', fontSize: 12, marginTop: 2 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  tag: { backgroundColor: '#2a3146', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 3 },
  tagText: { color: '#d8dfec', fontSize: 11, fontWeight: '600' },
  tagHigh: { backgroundColor: '#3d2a2a' },
  tagHighText: { color: '#ff9999' },
  tagMed: { backgroundColor: '#2a3d2a' },
  tagMedText: { color: '#99ff99' },
  tagLow: { backgroundColor: '#2a2a3d' },
  tagLowText: { color: '#9999ff' },
  cardNotes: { color: '#9ca3b4', fontSize: 11, marginTop: 6, fontStyle: 'italic' },
  cardLinks: { flexDirection: 'row', gap: 10, marginTop: 6 },
  cardLinkText: { color: '#6ea5f2', fontSize: 11, fontWeight: '600' },
  tabButtons: { flexDirection: 'row', gap: 8, marginBottom: 24, width: '100%' },
  tabButton: { flex: 1, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: '#1b2030', borderWidth: 1, borderColor: '#2a3146' },
  tabButtonActive: { backgroundColor: '#3f8e64', borderColor: '#3f8e64' },
  tabButtonText: { color: '#9ca3b4', fontSize: 13, fontWeight: '600', textAlign: 'center' },
  tabButtonTextActive: { color: '#fff' },
  field: { width: '100%', marginBottom: 20 },
  fieldLabel: { color: '#d8dfec', fontSize: 13, fontWeight: '600', marginBottom: 10 },
  listChips: { marginBottom: 0 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6, backgroundColor: '#1b2030', borderWidth: 1, borderColor: '#2a3146', marginRight: 8 },
  chipActive: { backgroundColor: '#3f8e64', borderColor: '#3f8e64' },
  chipText: { color: '#9ca3b4', fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: '#fff' },
  typeButtons: { flexDirection: 'row', gap: 10 },
  typeButton: { flex: 1, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 8, backgroundColor: '#1b2030', borderWidth: 1, borderColor: '#2a3146' },
  typeButtonActive: { backgroundColor: '#3f8e64', borderColor: '#3f8e64' },
  typeButtonText: { color: '#9ca3b4', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  typeButtonTextActive: { color: '#fff' },
  codeBox: { backgroundColor: '#1b2030', borderWidth: 1, borderColor: '#2a3146', borderRadius: 8, padding: 16, marginBottom: 20, width: '100%' },
  code: { color: '#fff2d9', fontSize: 18, fontWeight: '700', letterSpacing: 2, textAlign: 'center', fontFamily: 'monospace' },
});

