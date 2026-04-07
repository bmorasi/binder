function AppTabs({ tab, setTab, listCount }) {
  return (
    <div className="tabs">
      <button className={`tab${tab === 'lists' ? ' active' : ''}`} onClick={() => setTab('lists')}>
        My lists {listCount > 0 && <span className="tab-badge">{listCount}</span>}
      </button>
      <button className={`tab${tab === 'search' ? ' active' : ''}`} onClick={() => setTab('search')}>
        Search
           <button className={`tab${tab === 'scanner' ? ' active' : ''}`} onClick={() => setTab('scanner')}>
             📷 Scanner
           </button>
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
