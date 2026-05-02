function AppHeader({
  connected,
  nickname,
  profilePicture,
  onOpenSettings,
  onNotificationsClick,
  notificationCount = 0,
}) {
  const brand = window.APP_BRAND || {};
  const appName = brand.appName || 'YourAppName';
  const defaultTagline = brand.tagline || 'Your Digital Card Binder';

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
        <div className={`conn-dot${connected ? ' on' : ''}`} title={connected ? 'Live sync' : 'Connecting…'} />
        <span className="conn-label">{connected ? 'Live' : 'Connecting…'}</span>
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
      </div>
    </div>
  );
}
