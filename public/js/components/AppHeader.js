function AppHeader({
  theme,
  setTheme,
  themeOptions,
  connected,
  activeList,
  currentListLength,
  onOpenShare,
}) {
  return (
    <div className="header">
      <div className="logo">
        <div className="logo-icon">♠</div>
        <div><h1>Binder</h1><span>Your Digital Card Binder</span></div>
      </div>
      <div className="header-right">
        <select className="theme-select" value={theme} onChange={e => setTheme(e.target.value)} aria-label="Choose theme">
          {themeOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
        <div className={`conn-dot${connected ? ' on' : ''}`} title={connected ? 'Live sync' : 'Connecting…'} />
        <span className="conn-label">{connected ? 'Live' : 'Connecting…'}</span>
        {activeList && <button className="share-btn" onClick={onOpenShare} disabled={currentListLength === 0}>
          Share {activeList} ↗
        </button>}
      </div>
    </div>
  );
}
