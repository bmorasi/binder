import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { BinderApi } from '@/lib/api';
import { getAllLists, MobileList } from '@/lib/lists';
import { getSessionState } from '@/lib/session';

const CONDITIONS = ['NM', 'LP', 'MP', 'HP', 'DMG'];

function stripHtmlToText(value: unknown): string {
  return String(value || '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/p\s*>/gi, '\n')
    .replace(/<\s*p[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const RIFTBOUND_SYMBOLS: Record<string, string> = {
  ':rb_energy_0:': '⓪',
  ':rb_energy_1:': '①',
  ':rb_energy_2:': '②',
  ':rb_energy_3:': '③',
  ':rb_energy_4:': '④',
  ':rb_energy_5:': '⑤',
  ':rb_energy_6:': '⑥',
  ':rb_energy_7:': '⑦',
  ':rb_energy_8:': '⑧',
  ':rb_energy_9:': '⑨',
  ':rb_energy_10:': '⑩',
  ':rb_energy_11:': '⑪',
  ':rb_energy_12:': '⑫',
  ':rb_rune_rainbow:': '◇',
  ':rb_rune_fury:': '⚡',
  ':rb_rune_mind:': '🧠',
  ':rb_rune_chaos:': '⚛',
  ':rb_rune_calm:': '☮',
  ':rb_rune_body:': '❤',
  ':rb_might:': '⚔',
  ':rb_exhaust:': '💫',
};

function renderRiftboundSymbols(text: string): string {
  if (!text || typeof text !== 'string') return text;
  let result = text;
  for (const [symbol, unicode] of Object.entries(RIFTBOUND_SYMBOLS)) {
    result = result.split(symbol).join(unicode);
  }
  return result;
}

function extractDescriptionText(value: unknown, depth = 0): string {
  if (depth > 5 || value === undefined || value === null) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value.map((item) => extractDescriptionText(item, depth + 1)).filter(Boolean).join('\n').trim();
  }
  if (typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const preferred = ['plain', 'text', 'description', 'effect', 'flavour', 'flavor', 'en', 'EN', 'rich', 'value'];
    for (const key of preferred) {
      if (!(key in source)) continue;
      const extracted = extractDescriptionText(source[key], depth + 1);
      if (extracted) return extracted;
    }
    for (const nested of Object.values(source)) {
      const extracted = extractDescriptionText(nested, depth + 1);
      if (extracted) return extracted;
    }
    return '';
  }
  const raw = String(value || '').trim();
  if (!raw) return '';
  if ((raw.startsWith('{') && raw.endsWith('}')) || (raw.startsWith('[') && raw.endsWith(']'))) {
    try {
      const parsed = JSON.parse(raw);
      const extracted = extractDescriptionText(parsed, depth + 1);
      if (extracted) return extracted;
    } catch {
      // Fall through to HTML/text cleanup.
    }
  }
  return stripHtmlToText(raw);
}

export default function CardDetailsScreen() {
  const params = useLocalSearchParams<{
    name?: string;
    game?: string;
    set?: string;
    setCode?: string;
    number?: string;
    rarity?: string;
    typeLine?: string;
    language?: string;
    description?: string;
    imageUrl?: string;
    cardId?: string;
    quantity?: string;
    condition?: string;
    foil?: string;
    graded?: string;
    gradedCompany?: string;
    gradedGrade?: string;
    notes?: string;
    priority?: string;
    maxPrice?: string;
    listId?: string;
  }>();

  const description = extractDescriptionText(params.description);
  const initialQuantity = Math.max(1, parseInt(String(params.quantity || '1'), 10) || 1);
  const initialCondition = String(params.condition || 'NM');
  const initialFoil = String(params.foil || '0') === '1';
  const initialGraded = String(params.graded || '0') === '1';
  const initialGradedCompany = String(params.gradedCompany || '');
  const initialGradedGrade = String(params.gradedGrade || '');
  const initialNotes = String(params.notes || '');
  const initialPriority = String(params.priority || 'medium');
  const initialMaxPrice = params.maxPrice ? parseFloat(params.maxPrice) : null;
  const initialListId = String(params.listId || 'collection');

  const [lists, setLists] = useState<MobileList[]>([]);
  const [currentCardId, setCurrentCardId] = useState(String(params.cardId || ''));
  const [showEditModal, setShowEditModal] = useState(false);
  const [editForm, setEditForm] = useState({ quantity: initialQuantity, condition: initialCondition, foil: initialFoil, graded: initialGraded, gradedCompany: initialGradedCompany, gradedGrade: initialGradedGrade, notes: initialNotes, priority: initialPriority, maxPrice: initialMaxPrice as number | null, listId: initialListId });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [marketPriceLoading, setMarketPriceLoading] = useState(false);
  const [marketPriceHint, setMarketPriceHint] = useState('');

  const isOwned = !!currentCardId;

  const cardmarketGamePath: Record<string, string> = {
    MTG: 'Magic',
    'Pokémon': 'Pokemon',
    Lorcana: 'Lorcana',
    Riftbound: 'riftbound',
    'One Piece': 'OnePiece',
  };

  const cardmarketQuery = [String(params.name || ''), String(params.setCode || params.set || '')]
    .filter(Boolean)
    .join(' ')
    .trim();
  const cardmarketUrl = `https://www.cardmarket.com/en/${cardmarketGamePath[String(params.game || '')] || 'Pokemon'}/Products/Search?searchString=${encodeURIComponent(cardmarketQuery)}`;

  useEffect(() => {
    const loadLists = async () => {
      try {
        const allLists = await getAllLists();
        setLists(allLists);
      } catch (err) {
        console.error('Failed to load lists:', err);
      }
    };
    loadLists();
  }, []);

  useEffect(() => {
    setCurrentCardId(String(params.cardId || ''));
    setEditForm({
      quantity: initialQuantity,
      condition: initialCondition,
      foil: initialFoil,
      graded: initialGraded,
      gradedCompany: initialGradedCompany,
      gradedGrade: initialGradedGrade,
      notes: initialNotes,
      priority: initialPriority,
      maxPrice: initialMaxPrice,
      listId: initialListId,
    });
    setError('');
    setShowEditModal(false);
  }, [params.cardId, params.quantity, params.condition, params.foil, params.graded, params.gradedCompany, params.gradedGrade, params.notes, params.priority, params.maxPrice, params.listId]);

  const activeList = lists.find((list) => list.id === editForm.listId) || lists[0];
  const isWishlist = !!activeList?.isWishlist || activeList?.name?.toLowerCase() === 'wishlist';

  async function saveEdit() {
    try {
      setSaving(true);
      setError('');
      const session = await getSessionState();

      const payload = {
        name: String(params.name || ''),
        set: String(params.set || ''),
        setCode: String(params.setCode || ''),
        game: String(params.game || 'MTG'),
        imageUrl: String(params.imageUrl || ''),
        rarity: String(params.rarity || ''),
        typeLine: String(params.typeLine || ''),
        language: String(params.language || 'EN'),
        apiId: '',
        description: String(params.description || ''),
        userId: session.userId,
        listId: editForm.listId,
        list: activeList?.name || 'collection',
        quantity: editForm.quantity,
        condition: editForm.condition,
        foil: editForm.foil,
        graded: editForm.graded,
        gradedCompany: editForm.graded ? editForm.gradedCompany : undefined,
        gradedGrade: editForm.graded ? editForm.gradedGrade : undefined,
        notes: editForm.notes,
        priority: isWishlist ? (editForm.priority as 'high' | 'medium' | 'low') : undefined,
        maxPrice: isWishlist ? (editForm.maxPrice ?? null) : null,
      };

      if (currentCardId) {
        const updated = await BinderApi.updateCard(currentCardId, payload);
        setCurrentCardId(updated?._id || currentCardId);
      } else {
        const created = await BinderApi.addCard(payload);
        setCurrentCardId(created?._id || '');
      }

      setShowEditModal(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save';
      setError(message);
    } finally {
      setSaving(false);
    }
  }

  async function openCardmarket() {
    try {
      const canOpen = await Linking.canOpenURL(cardmarketUrl);
      if (canOpen) await Linking.openURL(cardmarketUrl);
    } catch {
      // Ignore open failures; detail view still works normally.
    }
  }

  async function fetchMarketPrice() {
    const queryName = String(params.name || '').trim();
    if (!queryName) {
      setError('Enter or select a card first.');
      return;
    }

    setMarketPriceLoading(true);
    setError('');
    setMarketPriceHint('');
    try {
      const data = await BinderApi.getTcgplayerMarketPrice(
        queryName,
        String(params.game || 'MTG'),
        String(params.setCode || ''),
        String(params.number || '')
      );
      const marketPrice = Number(data?.marketPrice || 0);
      if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
        throw new Error('No market price available for this card.');
      }
      setEditForm((prev) => ({ ...prev, maxPrice: marketPrice }));
      setMarketPriceHint(`Market Price: $${marketPrice.toFixed(2)} (${data?.productName || 'TCGplayer'})`);
    } catch (err) {
      setError((err instanceof Error ? err.message : 'Could not fetch market price.'));
    } finally {
      setMarketPriceLoading(false);
    }
  }

  return (
    <>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{params.name || 'Card Details'}</Text>
            <Text style={styles.subtitle}>{[params.game, params.set].filter(Boolean).join(' • ')}</Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable style={styles.marketBtn} onPress={openCardmarket}>
              <Text style={styles.marketBtnText}>Cardmarket</Text>
            </Pressable>
            {isOwned && (
              <Pressable
                style={[styles.marketBtn, marketPriceLoading && { opacity: 0.6 }]}
                onPress={fetchMarketPrice}
                disabled={marketPriceLoading}
              >
                <Text style={styles.marketBtnText}>{marketPriceLoading ? 'Fetching...' : 'TCGplayer'}</Text>
              </Pressable>
            )}
            <Pressable style={styles.editBtn} onPress={() => setShowEditModal(true)}>
              <Text style={styles.editBtnText}>{isOwned ? 'Edit' : 'Add'}</Text>
            </Pressable>
          </View>
        </View>

        {params.imageUrl ? (
          <Image source={{ uri: String(params.imageUrl) }} style={styles.image} />
        ) : (
          <View style={styles.imagePlaceholder}>
            <Text style={styles.imagePlaceholderIcon}>♠</Text>
            <Text style={styles.imagePlaceholderText}>{params.game || 'Card'}</Text>
          </View>
        )}

        <View style={styles.grid}>
          {renderRow('Set Code', params.setCode)}
          {renderRow('Number', params.number)}
          {renderRow('Rarity', params.rarity)}
          {renderRow('Type', params.typeLine)}
          {renderRow('Language', params.language)}
        </View>

        {isOwned && (
          <View style={styles.ownedSection}>
            <Text style={styles.sectionTitle}>Your Copy</Text>
            <View style={styles.grid}>
              {renderRow('Quantity', String(editForm.quantity))}
              {renderRow('Condition', editForm.condition)}
              {editForm.foil && renderRow('Foil', 'Yes')}
              {editForm.graded && renderRow('Graded', [editForm.gradedCompany, editForm.gradedGrade].filter(Boolean).join(' ') || 'Yes')}
              {renderRow('List', activeList?.name)}
              {editForm.notes && renderRow('Notes', editForm.notes)}
              {editForm.priority !== 'medium' && isWishlist && renderRow('Priority', editForm.priority)}
              {isWishlist && editForm.maxPrice != null && renderRow('Max Price', `$${editForm.maxPrice.toFixed(2)}`)}
            </View>
          </View>
        )}

        {description ? (
          <View style={styles.descriptionWrap}>
            <Text style={styles.label}>Description</Text>
            <Text style={styles.value}>{(String(params.game || '').trim().toLowerCase() === 'riftbound' || /:rb_[a-z0-9_]+:/i.test(String(description || ''))) ? renderRiftboundSymbols(description) : description}</Text>
          </View>
        ) : null}
      </ScrollView>

      <Modal visible={showEditModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>{isOwned ? 'Edit Card' : 'Add Card'}</Text>

            <ScrollView contentContainerStyle={styles.modalContent}>
              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Quantity</Text>
                <TextInput
                  style={styles.fieldInput}
                  value={String(editForm.quantity)}
                  onChangeText={(v) => setEditForm({ ...editForm, quantity: Math.max(1, parseInt(v, 10) || 1) })}
                  keyboardType="numeric"
                  placeholder="1"
                />
              </View>

              {!isWishlist && (
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Condition</Text>
                  <View style={styles.selectRow}>
                    {CONDITIONS.map((cond) => (
                      <Pressable
                        key={cond}
                        style={[styles.selectChip, editForm.condition === cond && styles.selectChipActive]}
                        onPress={() => setEditForm({ ...editForm, condition: cond })}
                      >
                        <Text style={[styles.selectChipText, editForm.condition === cond && styles.selectChipTextActive]}>
                          {cond}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}

              <View style={styles.toggleRow}>
                <Text style={styles.fieldLabel}>Foil</Text>
                <Pressable
                  style={[styles.toggleBtn, editForm.foil && styles.toggleBtnActive]}
                  onPress={() => setEditForm({ ...editForm, foil: !editForm.foil })}
                >
                  <Text style={[styles.toggleBtnText, editForm.foil && styles.toggleBtnTextActive]}>
                    {editForm.foil ? 'Yes' : 'No'}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.toggleRow}>
                <Text style={styles.fieldLabel}>Graded</Text>
                <Pressable
                  style={[styles.toggleBtn, editForm.graded && styles.toggleBtnActive]}
                  onPress={() => setEditForm({ ...editForm, graded: !editForm.graded })}
                >
                  <Text style={[styles.toggleBtnText, editForm.graded && styles.toggleBtnTextActive]}>
                    {editForm.graded ? 'Yes' : 'No'}
                  </Text>
                </Pressable>
              </View>

              {editForm.graded && (
                <>
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>Grading Company</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={editForm.gradedCompany}
                      onChangeText={(v) => setEditForm({ ...editForm, gradedCompany: v })}
                      placeholder="PSA, BGS, CGC…"
                    />
                  </View>
                  <View style={styles.field}>
                    <Text style={styles.fieldLabel}>Grade</Text>
                    <TextInput
                      style={styles.fieldInput}
                      value={editForm.gradedGrade}
                      onChangeText={(v) => setEditForm({ ...editForm, gradedGrade: v })}
                      placeholder="10, 9.5, 9…"
                      keyboardType="decimal-pad"
                    />
                  </View>
                </>
              )}

              <View style={styles.field}>
                <Text style={styles.fieldLabel}>List</Text>
                <View style={styles.selectRow}>
                  {lists.map((list) => (
                    <Pressable
                      key={list.id}
                      style={[styles.selectChip, editForm.listId === list.id && styles.selectChipActive]}
                      onPress={() => setEditForm({ ...editForm, listId: list.id })}
                    >
                      <Text
                        style={[styles.selectChipText, editForm.listId === list.id && styles.selectChipTextActive]}
                        numberOfLines={1}
                      >
                        {list.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {isWishlist && (
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Max Price (USD)</Text>
                  <TextInput
                    style={styles.fieldInput}
                    value={editForm.maxPrice != null ? String(editForm.maxPrice) : ''}
                    onChangeText={(v) => {
                      const n = parseFloat(v);
                      setEditForm({ ...editForm, maxPrice: Number.isFinite(n) ? n : null });
                    }}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                  />
                </View>
              )}

              {isWishlist && (
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Priority</Text>
                  <View style={styles.selectRow}>
                    {['high', 'medium', 'low'].map((pri) => (
                      <Pressable
                        key={pri}
                        style={[styles.selectChip, editForm.priority === pri && styles.selectChipActive]}
                        onPress={() => setEditForm({ ...editForm, priority: pri })}
                      >
                        <Text
                          style={[styles.selectChipText, editForm.priority === pri && styles.selectChipTextActive]}
                        >
                          {pri.charAt(0).toUpperCase() + pri.slice(1)}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}

              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Notes</Text>
                <TextInput
                  style={[styles.fieldInput, styles.fieldTextarea]}
                  value={editForm.notes}
                  onChangeText={(v) => setEditForm({ ...editForm, notes: v })}
                  placeholder="Any extra info…"
                  multiline
                />
              </View>

              {marketPriceHint ? (
                <View style={styles.field}>
                  <Text style={{ color: '#4caf82', fontSize: 13, fontWeight: '600' }}>
                    {marketPriceHint}
                  </Text>
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable
                style={[styles.actionBtn, styles.cancelBtn]}
                onPress={() => setShowEditModal(false)}
                disabled={saving}
              >
                <Text style={styles.actionBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.actionBtn, styles.saveBtn, saving && styles.disabledBtn]}
                onPress={saveEdit}
                disabled={saving}
              >
                <Text style={styles.actionBtnText}>
                  {saving ? 'Saving...' : isOwned ? 'Save Changes' : 'Add Card'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function renderRow(label: string, value?: string | string[]) {
  const text = String(value || '').trim();
  if (!text) return null;
  return (
    <View style={styles.row} key={label}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#12141a' },
  content: { padding: 16, paddingBottom: 24 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  marketBtn: { borderRadius: 8, borderWidth: 1, borderColor: '#cba255', backgroundColor: '#3a2d18', paddingHorizontal: 12, paddingVertical: 8 },
  marketBtnText: { color: '#f0cc88', fontWeight: '700', fontSize: 12 },
  editBtn: { borderRadius: 8, borderWidth: 1, borderColor: '#8db26c', backgroundColor: '#2c3d23', paddingHorizontal: 12, paddingVertical: 8 },
  editBtnText: { color: '#8db26c', fontWeight: '700', fontSize: 12 },
  title: { color: '#efe6d1', fontSize: 24, fontWeight: '700' },
  subtitle: { color: '#9ca3b4', marginTop: 4, marginBottom: 12 },
  image: { width: '100%', aspectRatio: 3 / 4.2, borderRadius: 12, backgroundColor: '#1d2333' },
  imagePlaceholder: { width: '100%', aspectRatio: 3 / 4.2, borderRadius: 12, backgroundColor: '#1d2333', alignItems: 'center', justifyContent: 'center', gap: 8 },
  imagePlaceholderIcon: { color: '#9ca3b4', fontSize: 32, opacity: 0.3 },
  imagePlaceholderText: { color: '#9ca3b4', fontSize: 10, opacity: 0.4, fontFamily: 'monospace' },
  grid: { marginTop: 12, gap: 8 },
  row: { borderWidth: 1, borderColor: '#2a3146', borderRadius: 10, backgroundColor: '#1b2030', padding: 10 },
  label: { color: '#9ca3b4', fontSize: 11, textTransform: 'uppercase', marginBottom: 4 },
  value: { color: '#efe6d1', fontSize: 14, lineHeight: 20 },
  descriptionWrap: { marginTop: 12, borderWidth: 1, borderColor: '#2a3146', borderRadius: 10, backgroundColor: '#1b2030', padding: 10 },
  ownedSection: { marginTop: 20, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#2a3146' },
  sectionTitle: { color: '#efe6d1', fontSize: 14, fontWeight: '700', marginBottom: 12 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' },
  modal: { backgroundColor: '#12141a', borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 16, maxHeight: '90%' },
  modalTitle: { color: '#efe6d1', fontSize: 18, fontWeight: '700', paddingHorizontal: 16, marginBottom: 16 },
  modalContent: { paddingHorizontal: 16, paddingBottom: 16 },
  field: { marginBottom: 16 },
  fieldLabel: { color: '#9ca3b4', fontSize: 12, fontWeight: '700', marginBottom: 8, textTransform: 'uppercase' },
  fieldInput: { borderWidth: 1, borderColor: '#2a3146', borderRadius: 8, backgroundColor: '#1b2030', color: '#efe6d1', paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  fieldTextarea: { textAlignVertical: 'top', height: 80 },
  selectRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  selectChip: { borderRadius: 8, borderWidth: 1, borderColor: '#2a3146', backgroundColor: '#1b2030', paddingHorizontal: 12, paddingVertical: 8 },
  selectChipActive: { borderColor: '#8db26c', backgroundColor: '#2c3d23' },
  selectChipText: { color: '#d8dfec', fontSize: 12, fontWeight: '600' },
  selectChipTextActive: { color: '#8db26c' },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  toggleBtn: { borderRadius: 8, borderWidth: 1, borderColor: '#2a3146', backgroundColor: '#1b2030', paddingHorizontal: 16, paddingVertical: 9 },
  toggleBtnActive: { borderColor: '#8db26c', backgroundColor: '#2c3d23' },
  toggleBtnText: { color: '#d8dfec', fontSize: 13, fontWeight: '600' },
  toggleBtnTextActive: { color: '#8db26c' },
  modalActions: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 16, borderTopWidth: 1, borderTopColor: '#2a3146', paddingTop: 12 },
  actionBtn: { flex: 1, borderRadius: 8, paddingVertical: 12, alignItems: 'center' },
  cancelBtn: { borderWidth: 1, borderColor: '#49627a', backgroundColor: 'transparent' },
  saveBtn: { backgroundColor: '#3f8e64' },
  actionBtnText: { color: '#efe6d1', fontWeight: '700', fontSize: 14 },
  disabledBtn: { opacity: 0.5 },
  errorText: { color: '#ff8f8f', marginBottom: 12, fontSize: 12 },
});
