function AppHeader({
  connected,
  activeList,
  currentListLength,
  onOpenShare,
  nickname,
  profilePicture,
}) {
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
          <h1>Binder</h1>
          <span>{nickname || 'Your Digital Card Binder'}</span>
        </div>
      </div>
      <div className="header-right">
        <div className={`conn-dot${connected ? ' on' : ''}`} title={connected ? 'Live sync' : 'Connecting…'} />
        <span className="conn-label">{connected ? 'Live' : 'Connecting…'}</span>
        {activeList && <button className="share-btn" onClick={onOpenShare} disabled={currentListLength === 0}>
          Share {activeList} ↗
        </button>}
      </div>
    </div>
  );
}
