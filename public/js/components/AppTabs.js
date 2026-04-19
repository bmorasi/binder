function AppTabs({ tab, setTab, listCount, friendRequestCount = 0, socialBadge = 0 }) {
  const badgeCount = socialBadge > 0 ? socialBadge : friendRequestCount;
  return (
    <div className="tabs">
      <button className={`tab${tab === 'lists' ? ' active' : ''}`} onClick={() => setTab('lists')}>
        My lists {listCount > 0 && <span className="tab-badge">{listCount}</span>}
      </button>
      <button className={`tab${tab === 'search' ? ' active' : ''}`} onClick={() => setTab('search')}>
        Search
      </button>
      <button
        className={`tab tab-disabled${tab === 'scanner' ? ' active' : ''}`}
        onClick={() => setTab('scanner')}
        title="Scanner is under construction"
      >
        📷 Scanner <span className="tab-wip">WIP</span>
      </button>
      <button className={`tab${tab === 'socials' ? ' active' : ''}`} onClick={() => setTab('socials')}>
        ♦ Socials {badgeCount > 0 && <span className="tab-badge">{badgeCount}</span>}
      </button>
      <button className={`tab${tab === 'shared' ? ' active' : ''}`} onClick={() => setTab('shared')}>
        View shared
      </button>
      <button className={`tab${tab === 'settings' ? ' active' : ''}`} onClick={() => setTab('settings')}>
        ⚙ Settings
      </button>
    </div>
  );
}
