import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import { BinderApi } from '@/lib/api';
import { Theme } from '@/lib/theme';
import { useTheme } from '@/lib/useTheme';

export default function ScannerScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanQuery, setScanQuery] = useState('');
  const [scanBestConfidencePct, setScanBestConfidencePct] = useState(0);
  const [scanOcrText, setScanOcrText] = useState('');
  const [scanResults, setScanResults] = useState<any[]>([]);

  function promptStartCamera() {
    if (Platform.OS === 'web') {
      setScanError('Camera capture is only available on mobile. Use Upload Image on web.');
      return;
    }

    Alert.alert(
      'Start Camera',
      'Open your phone camera to take a card photo?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Start Camera', onPress: () => { void runScan('camera'); } },
      ]
    );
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
      form.append('game', 'MTG'); // Default game, doesn't matter when scanning all TCGs
      form.append('lang', 'EN');
      form.append('allGames', 'true'); // Always search all TCGs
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

  function clearScan() {
    setScanResults([]);
    setScanQuery('');
    setScanBestConfidencePct(0);
    setScanOcrText('');
    setScanError('');
  }

  return (
    <View style={styles.screen}>
      <View style={styles.heroCard}>
        <Text style={styles.title}>Card Scanner</Text>
        <Text style={styles.subtitle}>Search across all TCGs with a single photo.</Text>
      </View>

      <View style={styles.scanCard}>
        <Text style={styles.scanTitle}>Upload Card Image</Text>
        <Text style={styles.scanSubtitle}>Use camera or image file to find card matches across all TCGs.</Text>
        <View style={styles.scanActions}>
          <Pressable style={styles.scanBtn} onPress={promptStartCamera} disabled={scanLoading}>
            <Text style={styles.scanBtnText}>{scanLoading ? 'Scanning...' : 'Start Camera'}</Text>
          </Pressable>
          <Pressable style={styles.scanBtnSecondary} onPress={() => runScan('library')} disabled={scanLoading}>
            <Text style={styles.scanBtnSecondaryText}>Upload Image</Text>
          </Pressable>
        </View>
        {scanQuery ? <Text style={styles.scanMeta}>Best OCR query: {scanQuery}</Text> : null}
        {!!scanBestConfidencePct ? <Text style={styles.scanMeta}>Top confidence: {scanBestConfidencePct}%</Text> : null}
        {scanError ? <Text style={styles.errorText}>{scanError}</Text> : null}
      </View>

      {scanResults.length ? (
        <View style={styles.resultsSection}>
          <View style={styles.resultsHeader}>
            <Text style={styles.resultsTitle}>Found {scanResults.length} Match{scanResults.length === 1 ? '' : 'es'}</Text>
            <Pressable onPress={clearScan}>
              <Text style={styles.clearBtn}>Clear</Text>
            </Pressable>
          </View>
          
          <View style={styles.resultsContainer}>
            {scanResults.map((card, idx) => (
              <Pressable
                key={card.apiId || `${card.name}-${idx}`}
                style={styles.resultCard}
                onPress={() => {
                  BinderApi.scanFeedback({
                    source: 'mobile-scanner-tab',
                    game: card?.game || 'MTG',
                    lang: 'EN',
                    queryUsed: scanQuery,
                    selectedApiId: card.apiId || '',
                    selectedName: card.name || '',
                    ocrText: scanOcrText,
                    candidates: scanResults.map((candidate) => ({
                      apiId: candidate.apiId,
                      name: candidate.name,
                      setCode: candidate.setCode,
                      confidencePct: candidate.confidencePct,
                      game: candidate.game,
                    })),
                  }).catch(() => {});

                  router.push({ pathname: '/card-details', params: {
                    name: card.name || '',
                    game: card.game || 'MTG',
                    set: card.set || '',
                    setCode: card.setCode || '',
                    number: card.number || '',
                    rarity: card.rarity || '',
                    typeLine: card.typeLine || '',
                    language: 'EN',
                    description: card.description || '',
                    imageUrl: card.imageUrl || ''
                  } });
                }}
              >
                <View style={styles.resultRow}>
                  <View style={styles.resultInfo}>
                    <Text style={styles.resultName} numberOfLines={2}>{card.name || 'Unknown card'}</Text>
                    <Text style={styles.resultSet} numberOfLines={1}>{[card.game, card.set, card.setCode].filter(Boolean).join(' • ') || 'No metadata'}</Text>
                    {typeof card.confidencePct === 'number' && (
                      <Text style={styles.confidence}>{card.confidencePct}% confidence</Text>
                    )}
                  </View>
                  <View style={styles.gameTag}>
                    <Text style={styles.gameTagText}>{card.game || 'MTG'}</Text>
                  </View>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: theme.bg,
      padding: 16,
      paddingTop: 20,
    },
    heroCard: {
      backgroundColor: theme.bg2,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 14,
      marginBottom: 12,
    },
    title: {
      color: theme.gold2,
      fontSize: 28,
      fontWeight: '800',
    },
    subtitle: {
      color: theme.text2,
      marginTop: 6,
      fontSize: 14,
    },
    scanCard: {
      backgroundColor: theme.bg2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      padding: 14,
      marginBottom: 12,
    },
    scanTitle: {
      color: theme.text,
      fontSize: 15,
      fontWeight: '700',
    },
    scanSubtitle: {
      color: theme.text3,
      fontSize: 13,
      marginTop: 6,
    },
    scanActions: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 12,
    },
    scanBtn: {
      flex: 1,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.green,
      backgroundColor: theme.bg4,
      paddingVertical: 11,
      alignItems: 'center',
    },
    scanBtnText: {
      color: theme.green,
      fontSize: 13,
      fontWeight: '700',
    },
    scanBtnSecondary: {
      flex: 1,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border2,
      backgroundColor: theme.bg,
      paddingVertical: 11,
      alignItems: 'center',
    },
    scanBtnSecondaryText: {
      color: theme.text2,
      fontSize: 13,
      fontWeight: '700',
    },
    scanMeta: {
      color: theme.text3,
      fontSize: 12,
      marginTop: 10,
    },
    errorText: {
      marginTop: 10,
      color: theme.red,
      fontSize: 12,
    },
    resultsSection: {
      flex: 1,
    },
    resultsHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    resultsTitle: {
      color: theme.text2,
      fontSize: 14,
      fontWeight: '700',
    },
    clearBtn: {
      color: theme.text3,
      fontSize: 12,
      fontWeight: '600',
      textDecorationLine: 'underline',
    },
    resultsContainer: {
      gap: 8,
    },
    resultCard: {
      backgroundColor: theme.bg2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      padding: 12,
    },
    resultRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    resultInfo: {
      flex: 1,
    },
    resultName: {
      color: theme.text,
      fontSize: 14,
      fontWeight: '700',
    },
    resultSet: {
      color: theme.text3,
      fontSize: 12,
      marginTop: 4,
    },
    confidence: {
      color: theme.gold2,
      fontSize: 12,
      marginTop: 6,
      fontWeight: '700',
    },
    gameTag: {
      backgroundColor: theme.bg4,
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 4,
      marginLeft: 10,
    },
    gameTagText: {
      color: theme.text2,
      fontSize: 11,
      fontWeight: '700',
    },
  });
}
