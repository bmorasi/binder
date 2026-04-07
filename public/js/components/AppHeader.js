function AppHeader({
  connected,
  activeList,
  currentListLength,
  onOpenShare,
  nickname,
}) {
  return (
    <div className="header">
      <div className="logo">
        <div className="logo-icon">♠</div>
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
