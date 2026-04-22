import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Image,
  Modal,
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

type SocialsSubTab = 'feed' | 'friends' | 'requests' | 'conventions';

interface Post {
  _id: string;
  userId: string;
  nickname?: string;
  profilePicture?: string;
  text?: string;
  imageUrl?: string;
  likes?: string[];
  reports?: string[];
  createdAt: string;
}

interface Comment {
  _id: string;
  userId: string;
  nickname?: string;
  text: string;
  createdAt: string;
  deleted?: boolean;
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

interface Convention {
  _id: string;
  name: string;
  location?: string;
  region?: string;
  startDate?: string;
  endDate?: string;
  attendees?: string[];
  createdBy?: string;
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

  // ── Delete undo ────────────────────────────────────────────────────────────
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoAnim = useRef(new Animated.Value(0)).current;

  // ── Report modal ───────────────────────────────────────────────────────────
  const [reportModal, setReportModal] = useState<{ visible: boolean; postId: string }>({ visible: false, postId: '' });
  const [reportReason, setReportReason] = useState('');
  const [reportNotes, setReportNotes] = useState('');
  const REPORT_REASONS = ['Spam', 'Inappropriate content', 'Misinformation', 'Harassment', 'Other'];

  // ── Comments ───────────────────────────────────────────────────────────────
  const [expandedComments, setExpandedComments] = useState<Set<string>>(new Set());
  const [comments, setComments] = useState<Record<string, Comment[]>>({});
  const [commentInput, setCommentInput] = useState<Record<string, string>>({});
  const [commentLoading, setCommentLoading] = useState<Record<string, boolean>>({});

  // ── User profile ───────────────────────────────────────────────────────────
  const [profileModal, setProfileModal] = useState<{ visible: boolean; targetUserId: string; nickname: string; posts: Post[] }>({
    visible: false, targetUserId: '', nickname: '', posts: [],
  });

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

  // Cleanup delete timer on unmount
  useEffect(() => () => { if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current); }, []);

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

  function startDeleteUndo(postId: string) {
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    // Optimistically hide post
    setPosts((prev) => prev.filter((p) => p._id !== postId));
    setPendingDelete(postId);
    Animated.timing(undoAnim, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    deleteTimerRef.current = setTimeout(async () => {
      setPendingDelete(null);
      Animated.timing(undoAnim, { toValue: 0, duration: 150, useNativeDriver: true }).start();
      try { await BinderApi.deletePost(postId, userId); } catch { /* silent */ }
    }, 5000);
  }

  function cancelDeleteUndo(postId: string) {
    if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
    // Reload to restore the post
    loadPosts();
    setPendingDelete(null);
    Animated.timing(undoAnim, { toValue: 0, duration: 150, useNativeDriver: true }).start();
  }

  async function submitReport() {
    if (!reportReason) return;
    try {
      await BinderApi.reportPost(reportModal.postId, userId, reportReason, reportNotes);
      setPosts((prev) => prev.map((p) =>
        p._id === reportModal.postId ? { ...p, reports: [...(p.reports || []), userId] } : p
      ));
    } catch { /* silent */ }
    setReportModal({ visible: false, postId: '' });
    setReportReason('');
    setReportNotes('');
  }

  async function handleUnreport(postId: string) {
    try {
      await BinderApi.unreportPost(postId, userId);
      setPosts((prev) => prev.map((p) =>
        p._id === postId ? { ...p, reports: (p.reports || []).filter((id) => id !== userId) } : p
      ));
    } catch { /* silent */ }
  }

  async function toggleComments(postId: string) {
    const next = new Set(expandedComments);
    if (next.has(postId)) {
      next.delete(postId);
    } else {
      next.add(postId);
      if (!comments[postId]) {
        setCommentLoading((prev) => ({ ...prev, [postId]: true }));
        try {
          const data = await BinderApi.getComments(postId);
          setComments((prev) => ({ ...prev, [postId]: Array.isArray(data) ? data : [] }));
        } catch { /* silent */ } finally {
          setCommentLoading((prev) => ({ ...prev, [postId]: false }));
        }
      }
    }
    setExpandedComments(next);
  }

  async function submitComment(postId: string) {
    const text = (commentInput[postId] || '').trim();
    if (!text) return;
    try {
      const newComment = await BinderApi.addComment(postId, userId, text);
      setComments((prev) => ({ ...prev, [postId]: [...(prev[postId] || []), newComment] }));
      setCommentInput((prev) => ({ ...prev, [postId]: '' }));
    } catch { /* silent */ }
  }

  async function deleteComment(postId: string, commentId: string) {
    try {
      await BinderApi.deleteComment(postId, commentId, userId);
      setComments((prev) => ({
        ...prev,
        [postId]: (prev[postId] || []).map((c) => c._id === commentId ? { ...c, deleted: true, text: '[deleted]' } : c),
      }));
    } catch { /* silent */ }
  }

  async function openUserProfile(targetUserId: string, nickname: string) {
    if (targetUserId === userId) return;
    try {
      const data = await BinderApi.getUserPosts(targetUserId, userId);
      setProfileModal({ visible: true, targetUserId, nickname, posts: Array.isArray(data) ? data : [] });
    } catch {
      setProfileModal({ visible: true, targetUserId, nickname, posts: [] });
    }
  }

  return (
    <View style={{ flex: 1 }}>
      {/* Controls */}
      <View style={styles.controlRow}>
        <View style={styles.chipRow}>
          {(['global', 'friends'] as const).map((s) => (
            <Pressable key={s} style={[styles.chip, scope === s && styles.chipActive]} onPress={() => setScope(s)}>
              <Text style={[styles.chipText, scope === s && styles.chipTextActive]}>{s === 'global' ? 'Everyone' : 'Friends'}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.chipRow}>
          {(['recent', 'top'] as const).map((s) => (
            <Pressable key={s} style={[styles.chip, sort === s && styles.chipActive]} onPress={() => setSort(s)}>
              <Text style={[styles.chipText, sort === s && styles.chipTextActive]}>{s === 'recent' ? 'Recent' : 'Top'}</Text>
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
          contentContainerStyle={{ paddingBottom: 80 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadPosts(true)} tintColor={theme.gold} />}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyText}>No posts yet.{scope === 'friends' ? ' Follow some friends to see their posts.' : ''}</Text>
            </View>
          }
          renderItem={({ item: post }) => {
            const liked = (post.likes || []).includes(userId);
            const reported = (post.reports || []).includes(userId);
            const isOwn = post.userId === userId;
            const commentsOpen = expandedComments.has(post._id);
            const postComments = comments[post._id] || [];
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
                    <Pressable onPress={() => openUserProfile(post.userId, post.nickname || post.userId)}>
                      <Text style={[styles.postNick, !isOwn && { textDecorationLine: 'underline' }]}>{post.nickname || 'Unknown'}</Text>
                    </Pressable>
                    <Text style={styles.postTime}>{timeAgo(post.createdAt)}</Text>
                  </View>
                  {isOwn ? (
                    <Pressable onPress={() => startDeleteUndo(post._id)} style={styles.deleteBtn}>
                      <Text style={styles.deleteBtnText}>✕</Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={() => reported ? handleUnreport(post._id) : setReportModal({ visible: true, postId: post._id })}
                      style={styles.deleteBtn}
                    >
                      <Text style={[styles.deleteBtnText, reported && { color: theme.red }]}>{reported ? '⚑' : '⚐'}</Text>
                    </Pressable>
                  )}
                </View>
                {post.text ? <Text style={styles.postText}>{post.text}</Text> : null}
                {post.imageUrl ? <Image source={{ uri: post.imageUrl }} style={styles.postImage} resizeMode="cover" /> : null}
                <View style={styles.postActions}>
                  <Pressable style={styles.likeBtn} onPress={() => handleLike(post._id)}>
                    <Text style={[styles.likeBtnText, liked && styles.likeBtnActive]}>{liked ? '♥' : '♡'} {(post.likes || []).length}</Text>
                  </Pressable>
                  <Pressable style={styles.likeBtn} onPress={() => toggleComments(post._id)}>
                    <Text style={styles.likeBtnText}>💬 {commentsOpen ? 'Hide' : `Comments`}</Text>
                  </Pressable>
                </View>
                {/* Comments section */}
                {commentsOpen && (
                  <View style={styles.commentsSection}>
                    {commentLoading[post._id] && <ActivityIndicator size="small" color={theme.gold} />}
                    {postComments.map((c) => (
                      <View key={c._id} style={styles.commentRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.commentNick}>{c.nickname || c.userId}</Text>
                          <Text style={[styles.commentText, c.deleted && { color: theme.text3, fontStyle: 'italic' }]}>{c.text}</Text>
                        </View>
                        {(c.userId === userId && !c.deleted) && (
                          <Pressable onPress={() => deleteComment(post._id, c._id)}>
                            <Text style={[styles.deleteBtnText, { fontSize: 12 }]}>✕</Text>
                          </Pressable>
                        )}
                      </View>
                    ))}
                    <View style={styles.commentInputRow}>
                      <TextInput
                        style={styles.commentInput}
                        value={commentInput[post._id] || ''}
                        onChangeText={(t) => setCommentInput((prev) => ({ ...prev, [post._id]: t }))}
                        placeholder="Add a comment…"
                        placeholderTextColor={theme.text3}
                        returnKeyType="send"
                        onSubmitEditing={() => submitComment(post._id)}
                        maxLength={500}
                      />
                      <Pressable style={styles.commentSendBtn} onPress={() => submitComment(post._id)}>
                        <Text style={styles.commentSendText}>Send</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </View>
            );
          }}
        />
      )}

      {/* Undo delete toast */}
      {pendingDelete && (
        <Animated.View style={[styles.undoToast, { opacity: undoAnim }]}>
          <Text style={styles.undoToastText}>Post deleted</Text>
          <Pressable style={styles.undoBtn} onPress={() => cancelDeleteUndo(pendingDelete)}>
            <Text style={styles.undoBtnText}>Undo</Text>
          </Pressable>
        </Animated.View>
      )}

      {/* Report modal */}
      <Modal visible={reportModal.visible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Report Post</Text>
            <Text style={styles.modalSubtitle}>Why are you reporting this post?</Text>
            {REPORT_REASONS.map((r) => (
              <Pressable
                key={r}
                style={[styles.reportOption, reportReason === r && styles.reportOptionActive]}
                onPress={() => setReportReason(r)}
              >
                <Text style={[styles.reportOptionText, reportReason === r && styles.reportOptionTextActive]}>{r}</Text>
              </Pressable>
            ))}
            <TextInput
              style={[styles.searchInput, { marginTop: 10 }]}
              value={reportNotes}
              onChangeText={setReportNotes}
              placeholder="Additional notes (optional)…"
              placeholderTextColor={theme.text3}
              multiline
              maxLength={300}
            />
            <View style={styles.modalActions}>
              <Pressable style={styles.closeBtn} onPress={() => { setReportModal({ visible: false, postId: '' }); setReportReason(''); setReportNotes(''); }}>
                <Text style={styles.closeBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={[styles.actionChip, { flex: 1, alignItems: 'center', paddingVertical: 12, opacity: reportReason ? 1 : 0.4 }]} onPress={submitReport}>
                <Text style={styles.actionChipText}>Submit Report</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* User profile modal */}
      <Modal visible={profileModal.visible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { maxHeight: '80%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{profileModal.nickname || profileModal.targetUserId}</Text>
              <Pressable onPress={() => setProfileModal((p) => ({ ...p, visible: false }))}>
                <Text style={[styles.deleteBtnText, { fontSize: 18 }]}>✕</Text>
              </Pressable>
            </View>
            <Text style={styles.modalSubtitle}>{profileModal.posts.length} post{profileModal.posts.length !== 1 ? 's' : ''}</Text>
            <FlatList
              data={profileModal.posts}
              keyExtractor={(p) => p._id}
              contentContainerStyle={{ paddingBottom: 16 }}
              ListEmptyComponent={<Text style={styles.emptyText}>No posts yet.</Text>}
              renderItem={({ item: post }) => (
                <View style={[styles.postCard, { marginHorizontal: 0 }]}>
                  {post.text ? <Text style={styles.postText}>{post.text}</Text> : null}
                  {post.imageUrl ? <Image source={{ uri: post.imageUrl }} style={styles.postImage} resizeMode="cover" /> : null}
                  <Text style={styles.postTime}>{timeAgo(post.createdAt)}</Text>
                </View>
              )}
            />
          </View>
        </View>
      </Modal>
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
// Conventions sub-tab
// ─────────────────────────────────────────────────────────────────────────────

function ConventionsTab({ userId, theme, styles }: { userId: string; theme: Theme; styles: ReturnType<typeof createStyles> }) {
  const [conventions, setConventions] = useState<Convention[]>([]);
  const [loading, setLoading] = useState(false);
  const [regions, setRegions] = useState<string[]>([]);
  const [activeRegion, setActiveRegion] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', location: '', startDate: '', endDate: '' });

  async function load() {
    setLoading(true);
    try {
      const [convs, regs] = await Promise.all([
        BinderApi.getConventions(activeRegion),
        regions.length ? Promise.resolve(regions) : BinderApi.getConventionRegions(),
      ]);
      setConventions(Array.isArray(convs) ? convs : []);
      if (!regions.length && Array.isArray(regs)) setRegions(regs);
    } catch { /* silent */ } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (userId) load(); }, [userId, activeRegion]);

  async function attend(id: string) {
    try {
      await BinderApi.attendConvention(id, userId);
      setConventions((prev) =>
        prev.map((c) => c._id === id
          ? { ...c, attendees: (c.attendees || []).includes(userId) ? (c.attendees || []).filter((u) => u !== userId) : [...(c.attendees || []), userId] }
          : c
        )
      );
    } catch { /* silent */ }
  }

  async function createConvention() {
    if (!form.name.trim()) return;
    setCreating(true);
    try {
      await BinderApi.createConvention({ ...form, createdBy: userId });
      setForm({ name: '', location: '', startDate: '', endDate: '' });
      setShowCreate(false);
      load();
    } catch { /* silent */ } finally {
      setCreating(false);
    }
  }

  async function deleteConvention(id: string) {
    try {
      await BinderApi.deleteConvention(id, userId);
      setConventions((prev) => prev.filter((c) => c._id !== id));
    } catch { /* silent */ }
  }

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 30 }}>
      {/* Region filter */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 8 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 2 }}>
        <Pressable style={[styles.chip, !activeRegion && styles.chipActive]} onPress={() => setActiveRegion('')}>
          <Text style={[styles.chipText, !activeRegion && styles.chipTextActive]}>All</Text>
        </Pressable>
        {regions.map((r) => (
          <Pressable key={r} style={[styles.chip, activeRegion === r && styles.chipActive]} onPress={() => setActiveRegion(r)}>
            <Text style={[styles.chipText, activeRegion === r && styles.chipTextActive]}>{r}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* Create button */}
      <Pressable style={[styles.actionChip, { marginBottom: 12, alignSelf: 'flex-start' }]} onPress={() => setShowCreate((v) => !v)}>
        <Text style={styles.actionChipText}>+ Add Convention</Text>
      </Pressable>

      {showCreate && (
        <View style={[styles.postCard, { marginBottom: 16 }]}>
          <Text style={styles.sectionLabel}>New Convention</Text>
          {(['name', 'location', 'startDate', 'endDate'] as const).map((field) => (
            <TextInput
              key={field}
              style={[styles.searchInput, { marginBottom: 8 }]}
              value={form[field]}
              onChangeText={(t) => setForm((prev) => ({ ...prev, [field]: t }))}
              placeholder={{ name: 'Name *', location: 'Location', startDate: 'Start date (YYYY-MM-DD)', endDate: 'End date (YYYY-MM-DD)' }[field]}
              placeholderTextColor={theme.text3}
              autoCorrect={false}
            />
          ))}
          <Pressable style={[styles.actionChip, { opacity: creating ? 0.4 : 1 }]} onPress={createConvention} disabled={creating}>
            <Text style={styles.actionChipText}>{creating ? 'Creating…' : 'Create'}</Text>
          </Pressable>
        </View>
      )}

      {loading ? <ActivityIndicator color={theme.gold} /> : null}
      {conventions.length === 0 && !loading && <Text style={styles.emptyText}>No conventions found.</Text>}
      {conventions.map((conv) => {
        const attending = (conv.attendees || []).includes(userId);
        const isOwn = conv.createdBy === userId;
        return (
          <View key={conv._id} style={styles.postCard}>
            <View style={styles.postHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.postNick}>{conv.name}</Text>
                {conv.location ? <Text style={styles.postTime}>{conv.location}</Text> : null}
                {conv.region ? <Text style={styles.postTime}>{conv.region}</Text> : null}
              </View>
              {isOwn && (
                <Pressable onPress={() => deleteConvention(conv._id)} style={styles.deleteBtn}>
                  <Text style={styles.deleteBtnText}>✕</Text>
                </Pressable>
              )}
            </View>
            {(conv.startDate || conv.endDate) ? (
              <Text style={styles.postTime}>
                {[conv.startDate, conv.endDate].filter(Boolean).join(' → ')}
              </Text>
            ) : null}
            <View style={styles.postActions}>
              <Pressable style={[styles.actionChip, attending && { borderColor: theme.green }]} onPress={() => attend(conv._id)}>
                <Text style={[styles.actionChipText, attending && { color: theme.green }]}>
                  {attending ? '✓ Attending' : 'Attend'} ({(conv.attendees || []).length})
                </Text>
              </Pressable>
            </View>
          </View>
        );
      })}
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
    { id: 'conventions', label: 'Events' },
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
        {subTab === 'conventions' && <ConventionsTab userId={userId} theme={theme} styles={styles} />}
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
    // ── Comments ──────────────────────────────────────────────────────────────
    commentsSection: {
      marginTop: 10,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      paddingTop: 8,
    },
    commentRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      marginBottom: 8,
    },
    commentNick: { color: theme.gold2, fontSize: 12, fontWeight: '700', marginBottom: 2 },
    commentText: { color: theme.text, fontSize: 13, lineHeight: 18 },
    commentInputRow: { flexDirection: 'row', gap: 6, marginTop: 6 },
    commentInput: {
      flex: 1,
      backgroundColor: theme.bg3,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 7,
      color: theme.text,
      fontSize: 13,
    },
    commentSendBtn: {
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.gold,
      paddingHorizontal: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    commentSendText: { color: theme.gold, fontWeight: '700', fontSize: 12 },
    // ── Undo toast ─────────────────────────────────────────────────────────────
    undoToast: {
      position: 'absolute',
      bottom: 12,
      left: 0,
      right: 0,
      marginHorizontal: 12,
      backgroundColor: theme.bg3,
      borderWidth: 1,
      borderColor: theme.border2,
      borderRadius: 12,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      paddingVertical: 10,
      gap: 10,
      zIndex: 100,
      shadowColor: '#000',
      shadowOpacity: 0.15,
      shadowRadius: 6,
      elevation: 5,
    },
    undoToastText: { flex: 1, color: theme.text2, fontSize: 13, fontWeight: '600' },
    undoBtn: { borderRadius: 6, borderWidth: 1, borderColor: theme.gold, paddingHorizontal: 10, paddingVertical: 5 },
    undoBtnText: { color: theme.gold2, fontWeight: '800', fontSize: 12 },
    // ── Report modal ───────────────────────────────────────────────────────────
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 },
    modal: { backgroundColor: theme.bg2, borderRadius: 16, padding: 16, width: '100%' },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
    modalTitle: { color: theme.gold2, fontSize: 17, fontWeight: '800' },
    modalSubtitle: { color: theme.text3, fontSize: 12, marginBottom: 12 },
    modalActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
    closeBtn: { flex: 1, borderRadius: 8, borderWidth: 1, borderColor: theme.border2, backgroundColor: theme.bg3, paddingVertical: 10, alignItems: 'center' },
    closeBtnText: { color: theme.text, fontWeight: '700', fontSize: 13 },
    reportOption: {
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.bg3,
      paddingHorizontal: 12,
      paddingVertical: 8,
      marginBottom: 6,
    },
    reportOptionActive: { borderColor: theme.gold, backgroundColor: theme.bg4 },
    reportOptionText: { color: theme.text2, fontSize: 13, fontWeight: '600' },
    reportOptionTextActive: { color: theme.gold2 },
  });
}
