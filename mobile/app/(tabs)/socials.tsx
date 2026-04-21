import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { BinderApi } from '@/lib/api';
import { getClientId } from '@/lib/clientId';
import { useTheme } from '@/lib/useTheme';
import { Theme } from '@/lib/theme';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

type SocialsSubTab = 'feed' | 'friends' | 'requests';

interface Post {
  _id: string;
  userId: string;
  nickname?: string;
  profilePicture?: string;
  text?: string;
  imageUrl?: string;
  likes?: string[];
  createdAt: string;
}

interface FriendUser {
  userId: string;
  nickname?: string;
  profilePicture?: string;
}

interface FriendRequest {
  _id: string;
  fromUserId: string;
  toUserId: string;
  fromNickname?: string;
  status?: string;
  createdAt?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function timeAgo(raw: string): string {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return '';
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days === 1) return 'yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ─────────────────────────────────────────────────────────────────────────────
// Feed sub-tab
// ─────────────────────────────────────────────────────────────────────────────

function FeedTab({ userId, theme, styles }: { userId: string; theme: Theme; styles: ReturnType<typeof createStyles> }) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [scope, setScope] = useState<'global' | 'friends'>('global');
  const [sort, setSort] = useState<'recent' | 'top'>('recent');

  async function loadPosts(isRefresh = false) {
    try {
      if (isRefresh) setRefreshing(true); else setLoading(true);
      setError('');
      const data = await BinderApi.getPosts(userId, scope, sort);
      setPosts(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load posts');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => { if (userId) loadPosts(); }, [userId, scope, sort]);

  async function handleLike(postId: string) {
    try {
      await BinderApi.likePost(postId, userId);
      setPosts((prev) =>
        prev.map((p) => {
          if (p._id !== postId) return p;
          const likes = p.likes || [];
          const liked = likes.includes(userId);
          return { ...p, likes: liked ? likes.filter((id) => id !== userId) : [...likes, userId] };
        })
      );
    } catch { /* silent */ }
  }

  async function handleDelete(postId: string) {
    try {
      await BinderApi.deletePost(postId, userId);
      setPosts((prev) => prev.filter((p) => p._id !== postId));
    } catch { /* silent */ }
  }

  return (
    <View style={{ flex: 1 }}>
      {/* Controls */}
      <View style={styles.controlRow}>
        <View style={styles.chipRow}>
          {(['global', 'friends'] as const).map((s) => (
            <Pressable
              key={s}
              style={[styles.chip, scope === s && styles.chipActive]}
              onPress={() => setScope(s)}
            >
              <Text style={[styles.chipText, scope === s && styles.chipTextActive]}>
                {s === 'global' ? 'Everyone' : 'Friends'}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.chipRow}>
          {(['recent', 'top'] as const).map((s) => (
            <Pressable
              key={s}
              style={[styles.chip, sort === s && styles.chipActive]}
              onPress={() => setSort(s)}
            >
              <Text style={[styles.chipText, sort === s && styles.chipTextActive]}>
                {s === 'recent' ? 'Recent' : 'Top'}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {loading && !refreshing ? (
        <ActivityIndicator style={{ marginTop: 20 }} color={theme.gold} />
      ) : error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(p) => p._id}
          contentContainerStyle={{ paddingBottom: 20 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadPosts(true)} tintColor={theme.gold} />
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyText}>No posts yet.{scope === 'friends' ? ' Follow some friends to see their posts.' : ''}</Text>
            </View>
          }
          renderItem={({ item: post }) => {
            const liked = (post.likes || []).includes(userId);
            const isOwn = post.userId === userId;
            return (
              <View style={styles.postCard}>
                <View style={styles.postHeader}>
                  {post.profilePicture ? (
                    <Image source={{ uri: post.profilePicture }} style={styles.avatar} />
                  ) : (
                    <View style={[styles.avatar, styles.avatarPlaceholder]}>
                      <Text style={styles.avatarText}>{(post.nickname || '?')[0].toUpperCase()}</Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.postNick}>{post.nickname || 'Unknown'}</Text>
                    <Text style={styles.postTime}>{timeAgo(post.createdAt)}</Text>
                  </View>
                  {isOwn && (
                    <Pressable onPress={() => handleDelete(post._id)} style={styles.deleteBtn}>
                      <Text style={styles.deleteBtnText}>✕</Text>
                    </Pressable>
                  )}
                </View>
                {post.text ? <Text style={styles.postText}>{post.text}</Text> : null}
                {post.imageUrl ? (
                  <Image source={{ uri: post.imageUrl }} style={styles.postImage} resizeMode="cover" />
                ) : null}
                <View style={styles.postActions}>
                  <Pressable style={styles.likeBtn} onPress={() => handleLike(post._id)}>
                    <Text style={[styles.likeBtnText, liked && styles.likeBtnActive]}>
                      {liked ? '♥' : '♡'} {(post.likes || []).length}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Friends sub-tab
// ─────────────────────────────────────────────────────────────────────────────

function FriendsTab({ userId, theme, styles }: { userId: string; theme: Theme; styles: ReturnType<typeof createStyles> }) {
  const [friends, setFriends] = useState<FriendUser[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<FriendUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    BinderApi.getFriends(userId)
      .then((data) => setFriends(Array.isArray(data) ? data : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [userId]);

  useEffect(() => {
    if (!searchQ.trim()) { setSearchResults([]); return; }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(async () => {
      try {
        setSearching(true);
        const data = await BinderApi.searchUsers(searchQ.trim(), userId);
        setSearchResults(Array.isArray(data) ? data : []);
      } catch { /* silent */ } finally {
        setSearching(false);
      }
    }, 400);
  }, [searchQ, userId]);

  async function sendRequest(toUserId: string) {
    try {
      await BinderApi.sendFriendRequest(userId, toUserId);
      setSearchResults((prev) => prev.filter((u) => u.userId !== toUserId));
    } catch { /* silent */ }
  }

  async function removeFriend(friendId: string) {
    try {
      await BinderApi.removeFriend(userId, friendId);
      setFriends((prev) => prev.filter((f) => f.userId !== friendId));
    } catch { /* silent */ }
  }

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
      <TextInput
        style={styles.searchInput}
        value={searchQ}
        onChangeText={setSearchQ}
        placeholder="Search users to add…"
        placeholderTextColor={theme.text3}
        autoCorrect={false}
      />
      {searching && <ActivityIndicator color={theme.gold} style={{ marginBottom: 8 }} />}
      {searchResults.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Search Results</Text>
          {searchResults.map((u) => (
            <View key={u.userId} style={styles.userRow}>
              <Text style={styles.userNick}>{u.nickname || u.userId}</Text>
              <Pressable style={styles.actionChip} onPress={() => sendRequest(u.userId)}>
                <Text style={styles.actionChipText}>+ Add</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}
      {loading ? <ActivityIndicator color={theme.gold} /> : (
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Your Friends ({friends.length})</Text>
          {friends.length === 0 && <Text style={styles.emptyText}>No friends yet. Search above to add some!</Text>}
          {friends.map((f) => (
            <View key={f.userId} style={styles.userRow}>
              {f.profilePicture ? (
                <Image source={{ uri: f.profilePicture }} style={styles.avatarSm} />
              ) : (
                <View style={[styles.avatarSm, styles.avatarPlaceholder]}>
                  <Text style={[styles.avatarText, { fontSize: 11 }]}>{(f.nickname || '?')[0].toUpperCase()}</Text>
                </View>
              )}
              <Text style={[styles.userNick, { flex: 1 }]}>{f.nickname || f.userId}</Text>
              <Pressable style={[styles.actionChip, { borderColor: theme.red }]} onPress={() => removeFriend(f.userId)}>
                <Text style={[styles.actionChipText, { color: theme.red }]}>Remove</Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Requests sub-tab
// ─────────────────────────────────────────────────────────────────────────────

function RequestsTab({ userId, theme, styles }: { userId: string; theme: Theme; styles: ReturnType<typeof createStyles> }) {
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequest[]>([]);
  const [loading, setLoading] = useState(false);

  async function load() {
    if (!userId) return;
    setLoading(true);
    try {
      const data = await BinderApi.getFriendRequests(userId);
      setIncoming(data.incoming || []);
      setOutgoing(data.outgoing || []);
    } catch { /* silent */ } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [userId]);

  async function respond(requestId: string, action: 'accept' | 'decline') {
    try {
      await BinderApi.respondFriendRequest(requestId, action, userId);
      setIncoming((prev) => prev.filter((r) => r._id !== requestId));
    } catch { /* silent */ }
  }

  if (loading) return <ActivityIndicator color={theme.gold} style={{ marginTop: 20 }} />;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>Incoming ({incoming.length})</Text>
        {incoming.length === 0 && <Text style={styles.emptyText}>No incoming requests.</Text>}
        {incoming.map((r) => (
          <View key={r._id} style={styles.userRow}>
            <Text style={[styles.userNick, { flex: 1 }]}>{r.fromNickname || r.fromUserId}</Text>
            <Pressable style={styles.actionChip} onPress={() => respond(r._id, 'accept')}>
              <Text style={styles.actionChipText}>✓ Accept</Text>
            </Pressable>
            <Pressable style={[styles.actionChip, { borderColor: theme.red, marginLeft: 6 }]} onPress={() => respond(r._id, 'decline')}>
              <Text style={[styles.actionChipText, { color: theme.red }]}>✕</Text>
            </Pressable>
          </View>
        ))}
      </View>
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>Sent ({outgoing.length})</Text>
        {outgoing.length === 0 && <Text style={styles.emptyText}>No pending outgoing requests.</Text>}
        {outgoing.map((r) => (
          <View key={r._id} style={styles.userRow}>
            <Text style={[styles.userNick, { flex: 1 }]}>{r.toUserId}</Text>
            <View style={[styles.actionChip, { borderColor: theme.text3 }]}>
              <Text style={[styles.actionChipText, { color: theme.text3 }]}>Pending</Text>
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Socials screen
// ─────────────────────────────────────────────────────────────────────────────

export default function SocialsScreen() {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [userId, setUserId] = useState('');
  const [subTab, setSubTab] = useState<SocialsSubTab>('feed');
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    getClientId().then(setUserId);
  }, []);

  useEffect(() => {
    if (!userId) return;
    BinderApi.getFriendRequests(userId)
      .then((data) => setPendingCount((data.incoming || []).length))
      .catch(() => {});
  }, [userId, subTab]);

  const SUB_TABS: Array<{ id: SocialsSubTab; label: string }> = [
    { id: 'feed', label: 'Feed' },
    { id: 'friends', label: 'Friends' },
    { id: 'requests', label: pendingCount > 0 ? `Requests (${pendingCount})` : 'Requests' },
  ];

  return (
    <View style={styles.screen}>
      {/* Sub-tab bar */}
      <View style={styles.subTabRow}>
        {SUB_TABS.map(({ id, label }) => (
          <Pressable
            key={id}
            style={[styles.subTab, subTab === id && styles.subTabActive]}
            onPress={() => setSubTab(id)}
          >
            <Text style={[styles.subTabText, subTab === id && styles.subTabTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.content}>
        {subTab === 'feed' && <FeedTab userId={userId} theme={theme} styles={styles} />}
        {subTab === 'friends' && <FriendsTab userId={userId} theme={theme} styles={styles} />}
        {subTab === 'requests' && <RequestsTab userId={userId} theme={theme} styles={styles} />}
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────

function createStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.bg },
    content: { flex: 1, paddingHorizontal: 12 },
    subTabRow: {
      flexDirection: 'row',
      backgroundColor: theme.bg2,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      paddingHorizontal: 12,
      paddingTop: 8,
      gap: 4,
    },
    subTab: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 8,
      marginBottom: 8,
    },
    subTabActive: { backgroundColor: theme.bg3 },
    subTabText: { color: theme.text3, fontWeight: '600', fontSize: 13 },
    subTabTextActive: { color: theme.gold2, fontWeight: '700' },
    controlRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 8,
      gap: 8,
    },
    chipRow: { flexDirection: 'row', gap: 6 },
    chip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.bg2,
    },
    chipActive: { borderColor: theme.gold, backgroundColor: theme.bg3 },
    chipText: { color: theme.text3, fontSize: 12, fontWeight: '600' },
    chipTextActive: { color: theme.gold2, fontWeight: '700' },
    postCard: {
      backgroundColor: theme.bg2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      padding: 12,
      marginBottom: 10,
      marginTop: 2,
    },
    postHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
    avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: theme.bg3 },
    avatarSm: { width: 28, height: 28, borderRadius: 14, backgroundColor: theme.bg3 },
    avatarPlaceholder: { alignItems: 'center', justifyContent: 'center' },
    avatarText: { color: theme.text2, fontSize: 14, fontWeight: '700' },
    postNick: { color: theme.text, fontWeight: '700', fontSize: 14 },
    postTime: { color: theme.text3, fontSize: 11 },
    deleteBtn: { padding: 4 },
    deleteBtnText: { color: theme.text3, fontSize: 16 },
    postText: { color: theme.text, fontSize: 14, lineHeight: 20, marginBottom: 8 },
    postImage: { width: '100%', aspectRatio: 4 / 3, borderRadius: 8, backgroundColor: theme.bg3, marginBottom: 8 },
    postActions: { flexDirection: 'row', gap: 12, marginTop: 4 },
    likeBtn: { paddingVertical: 4 },
    likeBtnText: { color: theme.text3, fontSize: 14, fontWeight: '600' },
    likeBtnActive: { color: theme.red },
    emptyWrap: { alignItems: 'center', marginTop: 40 },
    emptyText: { color: theme.text3, fontSize: 14, textAlign: 'center' },
    errorText: { color: theme.red, fontSize: 13, margin: 16 },
    searchInput: {
      backgroundColor: theme.bg2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: theme.text,
      fontSize: 14,
      marginVertical: 10,
    },
    section: { marginBottom: 16 },
    sectionLabel: {
      color: theme.text3,
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginBottom: 8,
      marginTop: 8,
    },
    userRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: theme.bg2,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      padding: 10,
      marginBottom: 8,
    },
    userNick: { color: theme.text, fontSize: 14, fontWeight: '600' },
    actionChip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: theme.gold,
    },
    actionChipText: { color: theme.gold, fontSize: 12, fontWeight: '700' },
  });
}
