// ─── useNotifications ─────────────────────────────────────────────────────────
// Encapsulates all notification-related state and real-time updates.
// Uses Socket.io for immediate delivery; polling runs every 5 minutes as a
// fallback in case the socket connection is unavailable.
// The `showToast` callback is passed in from the parent App component.

function useNotifications({ showToast }) {
  const { useState, useEffect, useRef } = React;

  const [friendRequestCount, setFriendRequestCount] = useState(0);
  const [newPostsCount, setNewPostsCount] = useState(0);
  const [notifPanelOpen, setNotifPanelOpen] = useState(false);
  const [notifItems, setNotifItems] = useState([]);
  const [notifUnread, setNotifUnread] = useState(0);
  const [notifLoading, setNotifLoading] = useState(false);

  // Keep a stable ref to refresh() so socket handlers can call the latest version.
  const refreshRef = useRef(null);

  // ── Badge counts: real-time via socket, 5-min poll as fallback ──────────────
  useEffect(() => {
    let cancelled = false;

    async function refresh() {
      try {
        const sincePosts = localStorage.getItem('mimix.lastSeenPosts') || new Date(Date.now() - 7 * 86400000).toISOString();
        const sinceFriends = localStorage.getItem('mimix.lastSeenFriends') || new Date(Date.now() - 7 * 86400000).toISOString();
        const n = await API.getNotifications({ sincePosts, sinceFriends });
        if (cancelled || !n || n.error) return;
        setFriendRequestCount(Number(n.incomingRequests) || 0);
        setNewPostsCount(Number(n.newPosts) || 0);
        const newFriends = Array.isArray(n.newFriends) ? n.newFriends : [];
        // Toast for each brand-new accepted friend (once per session).
        const seenKey = 'mimix.seenNewFriendIds';
        const seen = new Set(JSON.parse(sessionStorage.getItem(seenKey) || '[]'));
        for (const f of newFriends) {
          if (!seen.has(f.userId)) {
            seen.add(f.userId);
            showToast(`♦ ${f.nickname || 'Someone'} accepted your friend request.`);
          }
        }
        sessionStorage.setItem(seenKey, JSON.stringify(Array.from(seen)));
        // Toast when incoming request count rises.
        const prevIncoming = Number(sessionStorage.getItem('mimix.lastIncoming') || '0');
        if (n.incomingRequests > prevIncoming) {
          showToast(`♦ You have ${n.incomingRequests} friend request${n.incomingRequests === 1 ? '' : 's'}.`);
        }
        sessionStorage.setItem('mimix.lastIncoming', String(n.incomingRequests));
        // Toast when new-posts count rises.
        const prevPosts = Number(sessionStorage.getItem('mimix.lastNewPosts') || '0');
        if (n.newPosts > prevPosts && n.newPosts > 0) {
          showToast(`✦ ${n.newPosts} new post${n.newPosts === 1 ? '' : 's'} from your friends.`);
        }
        sessionStorage.setItem('mimix.lastNewPosts', String(n.newPosts));
      } catch {}
    }

    refreshRef.current = refresh;
    refresh();
    // 5-minute fallback poll (socket handles the real-time path).
    const id = setInterval(refresh, 5 * 60 * 1000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  // ── Notification inbox: real-time via socket, 5-min poll as fallback ────────
  useEffect(() => {
    let cancelled = false;

    async function refreshInbox() {
      try {
        const res = await API.getNotificationInbox({ limit: 50 });
        if (cancelled || !res || res.error) return;
        setNotifItems(res.items || []);
        setNotifUnread(res.unreadCount || 0);
      } catch {}
    }

    refreshInbox();
    // 5-minute fallback poll.
    const id = setInterval(refreshInbox, 5 * 60 * 1000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  // ── Socket.io: join user room + listen for push events ──────────────────────
  useEffect(() => {
    const realtimeUrl = String(window.APP_BRAND?.realtimeUrl || '').trim();
    const socket = window.io && realtimeUrl ? window.io(realtimeUrl, { auth: window.getSocketAuth }) : null;
    if (!socket) return;

    // Join a room named after this client so the server can target us directly.
    function joinRoom() {
      // Room membership is assigned by the server from the verified token.
    }
    joinRoom();
    socket.on('connect', joinRoom);

    // Server pushes a full notification doc when one is created for this user.
    function onNotifNew(notif) {
      setNotifItems(prev => {
        if (prev.some(n => String(n._id) === String(notif._id))) return prev;
        return [notif, ...prev];
      });
      setNotifUnread(prev => prev + 1);
    }

    // Server signals that badge counts may have changed (friend requests / posts).
    function onNotifRefresh() {
      if (refreshRef.current) refreshRef.current();
    }

    socket.on('notif:new', onNotifNew);
    socket.on('notif:refresh', onNotifRefresh);

    return () => {
      socket.off('connect', joinRoom);
      socket.off('notif:new', onNotifNew);
      socket.off('notif:refresh', onNotifRefresh);
    };
  }, []);

  async function openNotifPanel() {
    setNotifPanelOpen(true);
    setNotifLoading(true);
    try {
      const res = await API.getNotificationInbox({ limit: 50 });
      if (res && !res.error) {
        setNotifItems(res.items || []);
        setNotifUnread(res.unreadCount || 0);
      }
    } catch {}
    setNotifLoading(false);
  }

  async function handleMarkNotifRead(ids) {
    try {
      await API.markNotificationsRead(ids);
      setNotifItems(prev => prev.map(n => ids.includes(n._id) ? { ...n, read: true } : n));
      setNotifUnread(prev => Math.max(0, prev - ids.length));
    } catch {}
  }

  async function handleMarkAllNotifRead() {
    try {
      await API.markAllNotificationsRead();
      setNotifItems(prev => prev.map(n => ({ ...n, read: true })));
      setNotifUnread(0);
    } catch {}
  }

  async function handleClearAllNotifs() {
    try {
      await API.clearAllNotifications();
      setNotifItems([]);
      setNotifUnread(0);
    } catch {}
  }

  return {
    friendRequestCount,
    setFriendRequestCount,
    newPostsCount,
    setNewPostsCount,
    notifPanelOpen,
    setNotifPanelOpen,
    notifItems,
    notifUnread,
    notifLoading,
    openNotifPanel,
    handleMarkNotifRead,
    handleMarkAllNotifRead,
    handleClearAllNotifs,
  };
}
