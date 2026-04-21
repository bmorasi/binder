// ─── NotificationPanel ────────────────────────────────────────────────────────
// Bell button lives in AppHeader; panel is rendered here as a dropdown overlay.

const NOTIF_ICONS = {
  friend_request:   '👤',
  friend_accepted:  '🤝',
  new_post:         '📝',
  new_comment:      '💬',
  app_update:       '🚀',
  convention_update:'📅',
};

function notifLabel(item) {
  const d = item.data || {};
  switch (item.type) {
    case 'friend_request':
      return `${d.fromNickname || 'Someone'} sent you a friend request`;
    case 'friend_accepted':
      return `${d.byNickname || 'Someone'} accepted your friend request`;
    case 'new_post':
      return `${d.byNickname || 'Someone'} made a new post${d.preview ? ': ' + d.preview : ''}`;
    case 'new_comment':
      return `${d.byNickname || 'Someone'} commented on your post${d.preview ? ': ' + d.preview : ''}`;
    case 'app_update':
      return `Update ${d.version || ''}: ${d.title || 'New update available'}`;
    case 'convention_update':
      return `Convention updated: ${d.title || ''}`;
    default:
      return item.type;
  }
}

function timeAgo(dateStr) {
  const ms = Date.now() - new Date(dateStr).getTime();
  const s = Math.floor(ms / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  return `${days}d ago`;
}

function NotificationPanel({ items = [], unreadCount = 0, loading = false, onMarkAllRead, onMarkRead, onClearAll, onClose, onNavigate }) {
  const panelRef = React.useRef(null);

  // Close on outside click
  React.useEffect(() => {
    function handleClick(e) {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        onClose();
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [onClose]);

  // Close on Escape key
  React.useEffect(() => {
    function handleKey(e) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  // Group into sections
  const sections = [
    { key: 'friend_request',   label: 'Friend Requests' },
    { key: 'friend_accepted',  label: 'New Friends' },
    { key: 'new_comment',      label: 'Comments' },
    { key: 'new_post',         label: 'New Posts' },
    { key: 'app_update',       label: 'App Updates' },
    { key: 'convention_update',label: 'Convention Updates' },
  ];

  const grouped = {};
  for (const item of items) {
    if (!grouped[item.type]) grouped[item.type] = [];
    grouped[item.type].push(item);
  }

  function handleItemClick(item) {
    if (!item.read) onMarkRead([item._id]);
    // Navigate contextually
    if (item.type === 'friend_request' || item.type === 'friend_accepted' || item.type === 'new_post' || item.type === 'new_comment') {
      onNavigate('socials');
    }
    onClose();
  }

  return (
    <div className="notif-panel" ref={panelRef} role="dialog" aria-label="Notifications">
      <div className="notif-panel-header">
        <span className="notif-panel-title">
          Notifications
          {unreadCount > 0 && <span className="notif-panel-count">{unreadCount}</span>}
        </span>
        <div className="notif-panel-actions">
          {unreadCount > 0 && (
            <button className="notif-action-btn" onClick={onMarkAllRead} title="Mark all as read">
              ✓ Read all
            </button>
          )}
          {items.length > 0 && (
            <button className="notif-action-btn notif-action-btn--danger" onClick={onClearAll} title="Clear all notifications">
              🗑 Clear
            </button>
          )}
          <button className="notif-close-btn" onClick={onClose} title="Close" aria-label="Close notifications">
            ✕
          </button>
        </div>
      </div>

      {loading && <div className="notif-loading">Loading…</div>}

      {!loading && items.length === 0 && (
        <div className="notif-empty">No notifications yet.</div>
      )}

      {!loading && sections.map(({ key, label }) => {
        const sectionItems = grouped[key];
        if (!sectionItems || sectionItems.length === 0) return null;
        return (
          <div key={key} className="notif-section">
            <div className="notif-section-head">{label}</div>
            {sectionItems.map(item => (
              <div
                key={item._id}
                className={`notif-item${item.read ? '' : ' notif-item--unread'}`}
                onClick={() => handleItemClick(item)}
                role="button"
                tabIndex={0}
                onKeyDown={e => e.key === 'Enter' && handleItemClick(item)}
              >
                <span className="notif-icon">{NOTIF_ICONS[item.type] || '🔔'}</span>
                <span className="notif-text">{notifLabel(item)}</span>
                <span className="notif-time">{timeAgo(item.createdAt)}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// ─── NotifPrefsSection ───────────────────────────────────────────────────────
// Rendered inside SettingsTab to manage notification preferences.

function NotifPrefsSection() {
  const [prefs, setPrefs] = React.useState(null);
  const [saving, setSaving] = React.useState(false);
  const [msg, setMsg] = React.useState('');

  React.useEffect(() => {
    API.getNotifPrefs().then(setPrefs).catch(() => {});
  }, []);

  async function save(update) {
    const next = { ...prefs, ...update };
    setPrefs(next);
    setSaving(true);
    try {
      await API.saveNotifPrefs(update);
      setMsg('Saved.');
      setTimeout(() => setMsg(''), 2000);
    } catch {
      setMsg('Save failed.');
    }
    setSaving(false);
  }

  if (!prefs) return <div className="notif-prefs-loading">Loading prefs…</div>;

  const toggles = [
    { key: 'friendRequest',   label: 'Friend requests' },
    { key: 'friendAccepted',  label: 'Friend request accepted' },
    { key: 'newPost',         label: 'New posts from friends' },
    { key: 'newComment',      label: 'Comments on my posts' },
    { key: 'appUpdate',       label: 'App updates & announcements' },
    { key: 'conventionUpdate',label: 'Convention updates' },
  ];

  return (
    <div className="notif-prefs-section">
      <h3 className="settings-section-title">Notification Preferences</h3>
      {toggles.map(({ key, label }) => (
        <label key={key} className="notif-pref-row">
          <input
            type="checkbox"
            checked={!!prefs[key]}
            onChange={e => save({ [key]: e.target.checked })}
            disabled={saving}
          />
          <span>{label}</span>
        </label>
      ))}
      {msg && <div className="notif-pref-msg">{msg}</div>}
    </div>
  );
}
