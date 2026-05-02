function AppHeader({
  connectionStatus,
  nickname,
  profilePicture,
  onOpenSettings,
  onNotificationsClick,
  notificationCount = 0,
  authUser,
  onSignInClick,
  onSignOut,
}) {
  const brand = window.APP_BRAND || {};
  const appName = brand.appName;
  const defaultTagline = brand.tagline || 'Your Digital Card Binder';
  const status = connectionStatus === 'live' ? 'live' : connectionStatus === 'connecting' ? 'connecting' : 'offline';
  const statusLabel = status === 'live' ? 'Live' : status === 'connecting' ? 'Connecting…' : 'Offline';
  const statusTitle = status === 'live' ? 'Live sync' : status === 'connecting' ? 'Connecting…' : 'Realtime unavailable';

  return (
    <div className="header">
      <div className="logo">
        <div className="logo-icon">
          {profilePicture ? (
            <img
              src={profilePicture}
              alt="Profile"
              style={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                objectFit: 'cover',
                border: '2px solid var(--gold)'
              }}
            />
          ) : (
            '♠'
          )}
        </div>
        <div>
          <h1>{appName}</h1>
          <span>{nickname || defaultTagline}</span>
        </div>
      </div>
      <div className="header-right">
        <div className={`conn-dot${status === 'live' ? ' on' : ''}`} title={statusTitle} />
        <span className="conn-label">{statusLabel}</span>
        <button
          className="header-notif-btn"
          onClick={onNotificationsClick}
          title="Notifications"
          aria-label={`Notifications${notificationCount > 0 ? `, ${notificationCount} unread` : ''}`}
        >
          🔔
          {notificationCount > 0 && (
            <span className="notif-badge">{notificationCount > 99 ? '99+' : notificationCount}</span>
          )}
        </button>
        <button className="header-settings-btn" onClick={onOpenSettings} title="Settings">⚙</button>
        {authUser ? (
          <button
            className="header-auth-btn signed-in"
            onClick={onSignOut}
            title={`Signed in as ${authUser.email || 'you'} — click to sign out`}
          >
            Sign out
          </button>
        ) : (
          <button
            className="header-auth-btn"
            onClick={onSignInClick}
            title="Sign in or create account"
          >
            Sign in
          </button>
        )}
      </div>
    </div>
  );
}
