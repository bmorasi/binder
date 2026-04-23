function AppTabs({ tab, setTab, listCount, friendRequestCount = 0, socialBadge = 0 }) {
  const badgeCount = socialBadge > 0 ? socialBadge : friendRequestCount;
  return (
    <div className="tabs">
      <button className={`tab${tab === 'lists' ? ' active' : ''}`} onClick={() => setTab('lists')}>
        Collection {listCount > 0 && <span className="tab-badge">{listCount}</span>}
      </button>
      <button className={`tab${tab === 'search' ? ' active' : ''}`} onClick={() => setTab('search')}>
        Search
      </button>
      <button
        className={`tab${tab === 'scanner' ? ' active' : ''}`}
        onClick={() => setTab('scanner')}
      >
        Scanner 
        <span className="tab-badge" style={{ background: 'var(--text3)', color: 'var(--bg)', fontSize: 9, letterSpacing: '.04em' }}>WIP</span>
      </button>
      <button className={`tab${tab === 'socials' ? ' active' : ''}`} onClick={() => setTab('socials')}>
        ♦ Socials {badgeCount > 0 && <span className="tab-badge">{badgeCount}</span>}
      </button>
      <button className={`tab${tab === 'shared' ? ' active' : ''}`} onClick={() => setTab('shared')}>
        View shared
      </button>
    </div>
  );
}
