function ViewShared() {
  const { useState, useEffect, useRef } = React;
  const persistentState = loadViewSharedPersistentState();
  
  const [input, setInput]     = useState(() => persistentState?.input || '');
  const [result, setResult]   = useState(() => persistentState?.result || null);
  const [err, setErr]         = useState(() => persistentState?.err || '');
  const [loading, setLoading] = useState(false);
  // live-share state
  const [liveCards, setLiveCards]   = useState(() => persistentState?.liveCards || []);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveErr, setLiveErr]       = useState(() => persistentState?.liveErr || '');
  // profile-share state
  const [profileCards, setProfileCards]   = useState(() => persistentState?.profileCards || []);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileErr, setProfileErr]       = useState(() => persistentState?.profileErr || '');
  const [profileActiveList, setProfileActiveList] = useState(() => persistentState?.profileActiveList || '');
  const [profileListMeta, setProfileListMeta] = useState(() => persistentState?.profileListMeta || []);
  const [profileSearch, setProfileSearch] = useState('');
  const [profileFilterGame, setProfileFilterGame] = useState('');
  const previousProfileCodeRef = useRef(
    persistentState?.result?.type === 'profile' ? String(persistentState.result.code || '') : ''
  );

  // Clear stale profile-view state when switching to a different profile code.
  useEffect(() => {
    if (!result || result.type !== 'profile') return;
    const currentCode = String(result.code || '');
    const previousCode = String(previousProfileCodeRef.current || '');
    if (previousCode && previousCode !== currentCode) {
      setProfileCards([]);
      setProfileActiveList('');
      setProfileErr('');
      setProfileListMeta([]);
      setProfileSearch('');
      setProfileFilterGame('');
    }
    previousProfileCodeRef.current = currentCode;
  }, [result]);
  const [addOpen, setAddOpen]       = useState(false);
  const [addName, setAddName]       = useState('');
  const [addGame, setAddGame]       = useState('MTG');
  const [addSet, setAddSet]         = useState('');
  const [addSaving, setAddSaving]   = useState(false);

  // Persist entire state to sessionStorage whenever it changes
  useEffect(() => {
    const stateToSave = {
      input,
      result,
      err,
      liveCards,
      liveErr,
      profileCards,
      profileErr,
      profileActiveList,
      profileListMeta,
    };
    saveViewSharedPersistentState(stateToSave);
  }, [input, result, err, liveCards, liveErr, profileCards, profileErr, profileActiveList, profileListMeta]);

  async function load() {
    if (input.trim().length < 4) return;
    setLoading(true);
    setErr('');
    setResult(null);
    setLiveCards([]);
    setProfileCards([]);
    setProfileListMeta([]);
    setAddOpen(false);
    try {
      const data = await API.getShare(input.trim());
      if (data.error) {
        setErr(data.error);
      } else {
        setResult(data);
        if (data.type === 'live') {
          loadLiveCards(data.code);
        } else if (data.type === 'profile') {
          setProfileActiveList('');
          loadProfileCards(data.code);
        }
      }
    } catch {
      setErr('Could not load. Check the code and try again.');
    }
    setLoading(false);
  }

  async function loadLiveCards(code) {
    setLiveLoading(true);
    setLiveErr('');
    try {
      const cards = await API.getLiveShareCards(code);
      setLiveCards(Array.isArray(cards) ? cards : []);
    } catch (e) {
      setLiveErr(e.message || 'Could not load live cards.');
    }
    setLiveLoading(false);
  }

  async function loadProfileCards(code) {
    setProfileLoading(true);
    setProfileErr('');
    try {
      const [cards, listMeta] = await Promise.all([
        API.getShareCards(code),
        API.getShareLists(code).catch(() => []),
      ]);
      setProfileCards(Array.isArray(cards) ? cards : []);
      setProfileListMeta(Array.isArray(listMeta) ? listMeta : []);
    } catch (e) {
      setProfileErr(e.message || 'Could not load profile cards.');
    }
    setProfileLoading(false);
  }

  async function deleteCard(cardId) {
    if (!result) return;
    try {
      await API.deleteCardFromLiveShare(result.code, cardId);
      setLiveCards(prev => prev.filter(c => c._id !== cardId));
    } catch (e) {
      setLiveErr(e.message || 'Could not remove card.');
    }
  }

  async function addCard(e) {
    e.preventDefault();
    if (!addName.trim() || !result) return;
    setAddSaving(true);
    setLiveErr('');
    try {
      const saved = await API.addCardToLiveShare(result.code, { name: addName.trim(), game: addGame, set: addSet.trim() });
      setLiveCards(prev => [saved, ...prev]);
      setAddName('');
      setAddSet('');
      setAddOpen(false);
    } catch (e) {
      setLiveErr(e.message || 'Could not add card.');
    }
    setAddSaving(false);
  }

  // Real-time updates for live shares
  useEffect(() => {
    if (!result || result.type !== 'live') return;
    const socket = io();
    socket.on('card:created', (card) => {
      if (card.userId === result.userId && card.list === result.list && (!result.listId || card.listId === result.listId)) {
        setLiveCards(prev => [card, ...prev]);
      }
    });
    socket.on('card:updated', (card) => {
      if (card.userId === result.userId && card.list === result.list && (!result.listId || card.listId === result.listId)) {
        setLiveCards(prev => prev.map(c => c._id === card._id ? card : c));
      }
    });
    socket.on('card:deleted', (card) => {
      setLiveCards(prev => prev.filter(c => c._id !== card._id));
    });
    return () => socket.disconnect();
  }, [result]);

  // Real-time updates for profile shares
  useEffect(() => {
    if (!result || result.type !== 'profile') return;
    const socket = io();
    const normalizeToken = (value) => String(value || '').trim().toLowerCase();
    const privateSet = new Set(
      (Array.isArray(result.privateLists) ? result.privateLists : [])
        .map(normalizeToken)
        .filter(Boolean)
    );
    const isPrivate = (card) => {
      const cardListId = normalizeToken(card.listId);
      const cardListName = normalizeToken(card.list);
      return (privateSet.size && (privateSet.has(cardListId) || privateSet.has(cardListName)));
    };
    
    socket.on('card:created', (card) => {
      if (card.userId === result.userId && !isPrivate(card)) {
        setProfileCards(prev => [card, ...prev]);
      }
    });
    socket.on('card:updated', (card) => {
      if (card.userId === result.userId) {
        if (isPrivate(card)) {
          setProfileCards(prev => prev.filter(c => c._id !== card._id));
        } else {
          setProfileCards(prev => prev.map(c => c._id === card._id ? card : c));
        }
      }
    });
    socket.on('card:deleted', (card) => {
      setProfileCards(prev => prev.filter(c => c._id !== card._id));
    });
    return () => socket.disconnect();
  }, [result]);

  if (result) {
    const isLive = result.type === 'live';
    const isProfile = result.type === 'profile';
    const cards  = isLive ? liveCards : isProfile ? profileCards : (result.cards || []);
    const date   = new Date(result.createdAt).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' });
    
    const profileLists = isProfile ? buildProfileLists(cards, result.privateLists, profileListMeta) : [];

    const currentProfileList = profileLists.find((l) => l.key === profileActiveList) || null;
    const rawProfileCards = currentProfileList ? currentProfileList.cards : [];
    const profileGames = isProfile
      ? Array.from(new Set(cards.map((c) => c.game).filter(Boolean))).sort()
      : [];
    const searchLower = profileSearch.trim().toLowerCase();
    const currentProfileCards = rawProfileCards.filter((c) => {
      if (profileFilterGame && String(c.game || '') !== profileFilterGame) return false;
      if (!searchLower) return true;
      const hay = `${c.name || ''} ${c.set || ''} ${c.setCode || ''}`.toLowerCase();
      return hay.includes(searchLower);
    });
    const profileTotalCards = isProfile
      ? profileLists.reduce((s, l) => s + l.cardCount, 0)
      : 0;
    const profileTotalCopies = isProfile
      ? profileLists.reduce((s, l) => s + (l.totalCopies || 0), 0)
      : 0;
    const profileWishlistCount = isProfile
      ? profileLists.filter((l) => l.isWishlist).reduce((s, l) => s + l.cardCount, 0)
      : 0;
    
    return (
      <div>
        <div className="shared-header">
          <div className="shared-avatar">
            {isProfile && result.profilePicture ? (
              <img
                src={result.profilePicture}
                alt="Profile"
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '2px solid var(--border)'
                }}
              />
            ) : (
              '♠'
            )}
          </div>
          <div>
            <div style={{ fontWeight:600, fontSize:15 }}>{isProfile ? 'Shared profile' : result.list ? `Shared ${result.list}` : 'Shared List'}</div>
            {isProfile && result.nickname ? (
              <div style={{ fontSize:12, color:'var(--text3)', marginTop:2 }}>{result.nickname}</div>
            ) : null}
            <div style={{ display:'flex', gap:8, marginTop:4, flexWrap:'wrap' }}>
              <span className="badge mono">{result.code}</span>
              {isLive
                ? <span className="badge" style={{ background:'var(--green)', color:'var(--bg)', fontWeight:700 }}>● Live</span>
                : <span className="badge">{date}</span>
              }
              <span className="badge">{cards.length} card{cards.length !== 1 ? 's' : ''}</span>
              {isProfile && <span className="badge">{profileLists.length} list{profileLists.length !== 1 ? 's' : ''}</span>}
            </div>
          </div>
          <div style={{ marginLeft:'auto', display:'flex', gap:8, alignItems:'center' }}>
            {isLive && (
              <button className="add-btn" onClick={() => setAddOpen(o => !o)}>
                {addOpen ? '✕ Cancel' : '+ Add card'}
              </button>
            )}
            <button className="btn-cancel" onClick={() => { setResult(null); setLiveCards([]); setProfileCards([]); setProfileActiveList(''); setAddOpen(false); }}>✕ Close</button>
          </div>
        </div>

        {isLive && addOpen && (
          <form style={{ display:'flex', gap:8, flexWrap:'wrap', padding:'10px 0 14px', borderBottom:'1px solid var(--border)', marginBottom:14 }} onSubmit={addCard}>
            <input className="search-input" style={{ flex:'2 1 140px' }} value={addName} onChange={e => setAddName(e.target.value)} placeholder="Card name (required)" required />
            <select className="filter-select" value={addGame} onChange={e => setAddGame(e.target.value)}>
              {TCG_GAMES.map(g => <option key={g}>{g}</option>)}
            </select>
            <input className="search-input" style={{ flex:'1 1 110px' }} value={addSet} onChange={e => setAddSet(e.target.value)} placeholder="Set (optional)" />
            <button className="btn-save" type="submit" disabled={addSaving || !addName.trim()}>{addSaving ? 'Adding…' : 'Add'}</button>
          </form>
        )}

        {(liveErr || profileErr) && <div className="error-msg" style={{ marginBottom:8 }}>{liveErr || profileErr}</div>}
        {(liveLoading || profileLoading) && <div className="loading-ring" />}

        {isProfile && !profileActiveList ? (
          <>
            <div className="stats-bar" style={{ marginTop: 12 }}>
              <div className="stat-card"><div className="stat-num">{profileTotalCards}</div><div className="stat-label">Total cards</div></div>
              <div className="stat-card"><div className="stat-num">{profileTotalCopies}</div><div className="stat-label">Total copies</div></div>
              <div className="stat-card"><div className="stat-num">{profileWishlistCount}</div><div className="stat-label">Wishlist items</div></div>
            </div>
            <div style={{ marginTop: 12 }}>
              {profileLoading ? <div className="loading-ring" /> : profileLists.length === 0 ? (
                <div className="empty">
                  <div className="empty-icon">♦</div>
                  <h3>No lists yet</h3>
                  <p style={{ marginTop: 8 }}>This profile does not have any shared lists yet.</p>
                </div>
              ) : (
                <div className="list-pill-grid">
                  {profileLists.map((list) => {
                    const cardsInList = list.cardCount || 0;
                    const hasLogo = !!list.logoUrl;
                    return (
                      <div key={list.key} className="list-pill-wrap">
                        <button
                          type="button"
                          className={`list-pill-card${hasLogo ? ' has-logo' : ''}`}
                          style={hasLogo ? { '--list-bg': `url(${list.logoUrl})` } : undefined}
                          onClick={() => setProfileActiveList(list.key)}
                        >
                          <div className="list-pill-logo">
                            {hasLogo
                              ? <img src={list.logoUrl} alt="" />
                              : <span className="list-pill-logo-placeholder">♦</span>}
                          </div>
                          <div className="list-pill-title">{list.name}</div>
                          <div className="list-pill-meta">{cardsInList} card{cardsInList !== 1 ? 's' : ''}</div>
                          <div className="list-pill-meta">{list.isWishlist ? 'Wishlist' : 'Collection'}</div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : isProfile && profileActiveList ? (
          <>
            <div className="toolbar" style={{ alignItems: 'center', marginTop: 16 }}>
              <button className="add-btn" type="button" onClick={() => { setProfileActiveList(''); setProfileSearch(''); setProfileFilterGame(''); }}>← Back to lists</button>
              <div className="search-view-title">
                {currentProfileList?.name || 'List'} {currentProfileList?.isWishlist ? '(Wishlist)' : '(Collection)'}
              </div>
            </div>

            <div className="toolbar" style={{ marginTop: 10 }}>
              <input
                className="search-input"
                value={profileSearch}
                onChange={(e) => setProfileSearch(e.target.value)}
                placeholder="Search by name or set…"
              />
              {profileGames.length > 0 && (
                <select
                  className="filter-select"
                  value={profileFilterGame}
                  onChange={(e) => setProfileFilterGame(e.target.value)}
                >
                  <option value="">All games</option>
                  {profileGames.map((g) => <option key={g}>{g}</option>)}
                </select>
              )}
            </div>

            {profileLoading && <div className="loading-ring" />}
            {currentProfileCards.length === 0 && !profileLoading ? (
              <div className="empty">
                <div className="empty-icon">♦</div>
                <h3>{(profileSearch || profileFilterGame) ? 'No cards match' : 'No cards in this list'}</h3>
                <p style={{ marginTop: 8 }}>
                  {(profileSearch || profileFilterGame)
                    ? 'Try a different search term or filter.'
                    : "This list doesn't have any shared cards."}
                </p>
              </div>
            ) : (
              <SharedCardGrid
                cards={currentProfileCards}
                isLive={false}
                isProfile={true}
                showListName={false}
                onDelete={deleteCard}
              />
            )}
          </>
        ) : (
          <SharedCardGrid
            cards={cards}
            isLive={isLive}
            isProfile={isProfile}
            showListName={isProfile}
            onDelete={deleteCard}
          />
        )}
        {isLive && cards.length === 0 && !liveLoading && (
          <div className="empty" style={{ marginTop:24 }}>
            <div className="empty-icon">♦</div>
            <h3>No cards yet</h3>
            <p style={{ marginTop:8 }}>Use "+ Add card" above to add cards to this list.</p>
          </div>
        )}
        {isProfile && cards.length === 0 && !profileLoading && (
          <div className="empty" style={{ marginTop:24 }}>
            <div className="empty-icon">♦</div>
            <h3>No cards yet</h3>
            <p style={{ marginTop:8 }}>This profile does not have any shared cards yet.</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="enter-code-area">
      <div style={{ fontSize:36, marginBottom:12, opacity:.5 }}>♦</div>
      <h2>View a shared list</h2>
      <p style={{ fontSize:13, color:'var(--text3)', marginBottom:20, lineHeight:1.5 }}>
        Enter the 6-character code someone shared with you.
      </p>
      <input className="code-input" value={input} onChange={e => setInput(e.target.value.toUpperCase())}
        placeholder="ABC123" maxLength={8} onKeyDown={e => e.key === 'Enter' && load()} />
      {err && <div className="error-msg">{err}</div>}
      <button className="load-btn" onClick={load} disabled={loading || input.trim().length < 4}>
        {loading ? 'Loading…' : 'View list'}
      </button>
    </div>
  );
}
