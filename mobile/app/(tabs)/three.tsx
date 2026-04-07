import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { BinderApi, BinderCard, SharedWishlist } from '@/lib/api';

export default function SharedScreen() {
  const [code, setCode] = useState('');
  const [shared, setShared] = useState<(SharedWishlist & { cards: BinderCard[] }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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
        setShared(data as SharedWishlist & { cards: BinderCard[] });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load shared wishlist');
    } finally {
      setLoading(false);
    }
  }

  if (shared) {
    const cardCount = shared.cards.length;
    const createdDate = new Date(shared.createdAt).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Shared Wishlist</Text>
            <Text style={styles.headerSubtitle}>{shared.code} • {cardCount} cards • {createdDate}</Text>
          </View>
          <Pressable style={styles.closeBtn} onPress={() => { setShared(null); setCode(''); }}>
            <Text style={styles.closeBtnText}>✕</Text>
          </Pressable>
        </View>

        <View style={styles.cardGrid}>
          {shared.cards.map((card, idx) => (
            <View key={card._id || `${card.name}-${idx}`} style={styles.cardItem}>
              {card.imageUrl ? (
                <Image source={{ uri: card.imageUrl }} style={styles.cardImage} />
              ) : (
                <View style={styles.cardImagePlaceholder}>
                  <Text style={styles.cardImagePlaceholderText}>♠</Text>
                </View>
              )}
              <View style={styles.cardBody}>
                <Text style={styles.cardName} numberOfLines={2}>
                  {card.name}
                </Text>
                <Text style={styles.cardSet}>{[card.game, card.set].filter(Boolean).join(' • ')}</Text>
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
                      <Text style={styles.tagText}>✦ Foil</Text>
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
                        {card.priority === 'high' ? '● High' : card.priority === 'medium' ? '◎ Med' : '○ Low'}
                      </Text>
                    </View>
                  )}
                </View>
                {card.notes && (
                  <Text style={styles.cardNotes} numberOfLines={2}>
                    "{card.notes}"
                  </Text>
                )}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.centerContent}>
        <Text style={styles.icon}>♦</Text>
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

        <Pressable style={[styles.loadBtn, (loading || code.trim().length < 4) && styles.disabledBtn]} onPress={loadShared} disabled={loading || code.trim().length < 4}>
          <Text style={styles.loadBtnText}>{loading ? 'Loading...' : 'View Wishlist'}</Text>
        </Pressable>
      </View>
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
  loadBtn: { borderRadius: 8, backgroundColor: '#3f8e64', paddingHorizontal: 24, paddingVertical: 12, width: '100%', alignItems: 'center' },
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
});
