function SocialsTab({ nickname, showToast, onPreviewCard, newPostsCount = 0, onFeedViewed, onFriendsViewed, initialSubTab = 'your-feed' }) {
  const [subTab, setSubTab] = useState(initialSubTab);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [friends, setFriends] = useState([]);
  const [incoming, setIncoming] = useState([]);
  const [outgoing, setOutgoing] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedFriend, setSelectedFriend] = useState(null);

  const debouncedQuery = useDebounce(query, 300);

  async function refresh() {
    setLoading(true);
    try {
      const [fr, reqs] = await Promise.all([API.getFriends(), API.getFriendRequests()]);
      setFriends(Array.isArray(fr) ? fr : []);
      setIncoming(Array.isArray(reqs?.incoming) ? reqs.incoming : []);
      setOutgoing(Array.isArray(reqs?.outgoing) ? reqs.outgoing : []);
    } catch (err) {
      showToast && showToast('Could not load socials.', true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    setSubTab(initialSubTab || 'your-feed');
  }, [initialSubTab]);

  useEffect(() => {
    const q = String(debouncedQuery || '').trim();
    if (!q) { setSearchResults([]); return; }
    let cancelled = false;
    (async () => {
      setSearching(true);
      try {
        const results = await API.searchUsers(q);
        if (!cancelled) setSearchResults(Array.isArray(results) ? results : []);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    })();
    return () => { cancelled = true; };
  }, [debouncedQuery]);

  async function sendRequest(userId) {
    try {
      await API.sendFriendRequest(userId);
      showToast && showToast('Friend request sent.');
      refresh();
    } catch (err) {
      showToast && showToast(err?.message || 'Could not send request.', true);
    }
  }

  async function respond(requestId, accept) {
    try {
      await API.respondFriendRequest(requestId, accept);
      showToast && showToast(accept ? 'Friend added.' : 'Request declined.');
      refresh();
    } catch (err) {
      showToast && showToast(err?.message || 'Could not respond to request.', true);
    }
  }

  async function cancelRequest(requestId) {
    try {
      await API.cancelFriendRequest(requestId);
      showToast && showToast('Request cancelled.');
      refresh();
    } catch (err) {
      showToast && showToast(err?.message || 'Could not cancel request.', true);
    }
  }

  async function removeFriend(friendId) {
    if (!window.confirm('Remove this friend?')) return;
    try {
      await API.removeFriend(friendId);
      showToast && showToast('Friend removed.');
      if (selectedFriend?.userId === friendId) setSelectedFriend(null);
      refresh();
    } catch (err) {
      showToast && showToast(err?.message || 'Could not remove friend.', true);
    }
  }

  function closeFriend() {
    setSelectedFriend(null);
  }

  const outgoingIdSet = new Set(outgoing.map(r => r.peerId));
  const incomingIdSet = new Set(incoming.map(r => r.peerId));
  const friendIdSet = new Set(friends.map(f => f.userId));

  function statusFor(userId) {
    if (friendIdSet.has(userId)) return 'friend';
    if (outgoingIdSet.has(userId)) return 'pending-out';
    if (incomingIdSet.has(userId)) return 'pending-in';
    return 'none';
  }

  if (selectedFriend) {
    return (
      <UserProfileView
        user={selectedFriend}
        onBack={closeFriend}
        backLabel="Back to socials"
        showToast={showToast}
        onPreviewCard={onPreviewCard}
      />
    );
  }

  return (
    <>
      <div className="socials-subtabs">
        <button
          type="button"
          className={`socials-subtab${subTab === 'your-feed' ? ' active' : ''}`}
          onClick={() => setSubTab('your-feed')}
        >
          Your Feed
        </button>
        <button
          type="button"
          className={`socials-subtab${subTab === 'friend-feed' ? ' active' : ''}`}
          onClick={() => { setSubTab('friend-feed'); onFeedViewed && onFeedViewed(); }}
        >
          Friend Feed {newPostsCount > 0 && <span className="tab-badge">{newPostsCount}</span>}
        </button>
        <button
          type="button"
          className={`socials-subtab${subTab === 'friends' ? ' active' : ''}`}
          onClick={() => { setSubTab('friends'); onFriendsViewed && onFriendsViewed(); }}
        >
          Friends {incoming.length > 0 && <span className="tab-badge">{incoming.length}</span>}
        </button>
        <button
          type="button"
          className={`socials-subtab${subTab === 'conventions' ? ' active' : ''}`}
          onClick={() => setSubTab('conventions')}
        >
          Conventions
        </button>
        <button
          type="button"
          className={`socials-subtab${subTab === 'shared' ? ' active' : ''}`}
          onClick={() => setSubTab('shared')}
        >
          View Shared
        </button>
      </div>

      {subTab === 'your-feed' && (
        <BlogFeed key="your-feed" defaultScope="global" hideScope showToast={showToast} onPreviewCard={onPreviewCard} />
      )}

      {subTab === 'friend-feed' && (
        <BlogFeed key="friend-feed" defaultScope="friends" hideScope showToast={showToast} onPreviewCard={onPreviewCard} onFeedViewed={onFeedViewed} />
      )}

      {subTab === 'conventions' && (
        <ConventionsTab showToast={showToast} />
      )}

      {subTab === 'shared' && <ViewShared />}

      {subTab === 'friends' && (
        <>
      <div className="socials-section">
        <h3 className="socials-heading">Find people</h3>
        <div className="toolbar">
          <input
            className="search-input"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search by nickname"
          />
        </div>
        {searching && <div className="loading-ring" />}
        {!searching && debouncedQuery && searchResults.length === 0 && (
          <div className="empty">
            <div className="empty-icon">◌</div>
            <h3>No users found</h3>
            <p style={{ marginTop:8 }}>Try a different nickname.</p>
          </div>
        )}
        {!searching && searchResults.length > 0 && (
          <div className="socials-list">
            {searchResults.map(user => {
              const status = statusFor(user.userId);
              return (
                <div key={user.userId} className="socials-row">
                  <div className="socials-user">
                    {user.profilePicture
                      ? <img className="socials-avatar" src={user.profilePicture} alt="" />
                      : <div className="socials-avatar socials-avatar-ph">{(user.nickname || '?').slice(0,1).toUpperCase()}</div>}
                    <div>
                      <div className="socials-name">{user.nickname || '(no nickname)'}</div>
                      <div className="socials-sub">{user.userId.slice(0, 12)}…</div>
                    </div>
                  </div>
                  <div className="socials-actions">
                    {status === 'friend' && <span className="socials-tag">Friends</span>}
                    {status === 'pending-out' && <span className="socials-tag socials-tag-pending">Request sent</span>}
                    {status === 'pending-in' && <span className="socials-tag socials-tag-pending">Respond below</span>}
                    {status === 'none' && (
                      <button className="add-btn" onClick={() => sendRequest(user.userId)}>+ Add friend</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="socials-section">
        <h3 className="socials-heading">Incoming requests ({incoming.length})</h3>
        {loading && incoming.length === 0 ? <div className="loading-ring" /> : incoming.length === 0 ? (
          <div style={{ color:'var(--text3)', fontSize:13 }}>No incoming friend requests.</div>
        ) : (
          <div className="socials-list">
            {incoming.map(req => (
              <div key={req._id} className="socials-row">
                <div className="socials-user">
                  {req.profilePicture
                    ? <img className="socials-avatar" src={req.profilePicture} alt="" />
                    : <div className="socials-avatar socials-avatar-ph">{(req.nickname || '?').slice(0,1).toUpperCase()}</div>}
                  <div>
                    <div className="socials-name">{req.nickname || '(no nickname)'}</div>
                    <div className="socials-sub">wants to be friends</div>
                  </div>
                </div>
                <div className="socials-actions">
                  <button className="add-btn" onClick={() => respond(req._id, true)}>Accept</button>
                  <button className="btn-cancel" onClick={() => respond(req._id, false)}>Decline</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="socials-section">
        <h3 className="socials-heading">Outgoing requests ({outgoing.length})</h3>
        {outgoing.length === 0 ? (
          <div style={{ color:'var(--text3)', fontSize:13 }}>No outgoing requests.</div>
        ) : (
          <div className="socials-list">
            {outgoing.map(req => (
              <div key={req._id} className="socials-row">
                <div className="socials-user">
                  {req.profilePicture
                    ? <img className="socials-avatar" src={req.profilePicture} alt="" />
                    : <div className="socials-avatar socials-avatar-ph">{(req.nickname || '?').slice(0,1).toUpperCase()}</div>}
                  <div>
                    <div className="socials-name">{req.nickname || '(no nickname)'}</div>
                    <div className="socials-sub">Request pending</div>
                  </div>
                </div>
                <div className="socials-actions">
                  <button className="btn-cancel" onClick={() => cancelRequest(req._id)}>Cancel</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="socials-section">
        <h3 className="socials-heading">Friends ({friends.length})</h3>
        {loading && friends.length === 0 ? <div className="loading-ring" /> : friends.length === 0 ? (
          <div className="empty">
            <div className="empty-icon">♢</div>
            <h3>No friends yet</h3>
            <p style={{ marginTop:8 }}>Search for people above to send a friend request.</p>
          </div>
        ) : (
          <div className="socials-list">
            {friends.map(friend => (
              <div key={friend.userId} className="socials-row">
                <div
                  className="socials-user"
                  style={{ cursor:'pointer' }}
                  onClick={() => setSelectedFriend(friend)}
                >
                  {friend.profilePicture
                    ? <img className="socials-avatar" src={friend.profilePicture} alt="" />
                    : <div className="socials-avatar socials-avatar-ph">{(friend.nickname || '?').slice(0,1).toUpperCase()}</div>}
                  <div>
                    <div className="socials-name">{friend.nickname || '(no nickname)'}</div>
                    <div className="socials-sub">Click to view profile</div>
                  </div>
                </div>
                <div className="socials-actions">
                  <button className="add-btn" onClick={() => setSelectedFriend(friend)}>View profile</button>
                  <button className="btn-cancel" onClick={() => removeFriend(friend.userId)}>Remove</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
        </>
      )}
    </>
  );
}


// ── Shared helpers ────────────────────────────────────────────────────────────
function formatWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return d.toLocaleDateString();
}

// ── UserProfileView ───────────────────────────────────────────────────────────
// Shared component used when opening a user profile from the feed or friends list.
// Shows Posts / Replies / Lists tabs for that user.
function UserProfileView({ user, onBack, backLabel, showToast, onPreviewCard }) {
  const [tab, setTab] = useState('posts');
  const [posts, setPosts] = useState(null);
  const [replies, setReplies] = useState(null);
  const [listsData, setListsData] = useState(null);
  const [activeListId, setActiveListId] = useState('');
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [loadingLists, setLoadingLists] = useState(false);

  useEffect(() => { loadPosts(); }, []);

  useEffect(() => {
    if (tab === 'replies' && replies === null) loadReplies();
    if (tab === 'lists' && listsData === null) loadLists();
  }, [tab]);

  async function loadPosts() {
    setLoadingPosts(true);
    try {
      const rows = await API.getUserPosts(user.userId);
      setPosts(Array.isArray(rows) ? rows : []);
    } catch (err) {
      showToast && showToast(err?.message || 'Could not load posts.', true);
      setPosts([]);
    } finally {
      setLoadingPosts(false);
    }
  }

  async function loadReplies() {
    setLoadingReplies(true);
    try {
      const rows = await API.getUserReplies(user.userId);
      setReplies(Array.isArray(rows) ? rows : []);
    } catch (err) {
      showToast && showToast(err?.message || 'Could not load replies.', true);
      setReplies([]);
    } finally {
      setLoadingReplies(false);
    }
  }

  async function loadLists() {
    setLoadingLists(true);
    try {
      const data = await API.getFriendLists(user.userId);
      setListsData(data);
    } catch {
      setListsData({ lists: [], cards: [] });
    } finally {
      setLoadingLists(false);
    }
  }

  function renderPost(post) {
    return (
      <div key={post._id} className="post-card">
        <div className="post-header">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="socials-sub">{formatWhen(post.createdAt)}</div>
          </div>
        </div>
        {post.text && <div className="post-text">{post.text}</div>}
        {post.imageUrl && (
          <a href={post.imageUrl} target="_blank" rel="noopener noreferrer" className="post-image-wrap">
            <img src={post.imageUrl} alt="" className="post-image" loading="lazy" />
          </a>
        )}
        {post.cardRef?.name && (
          <div className="post-card-ref" onClick={() => onPreviewCard && onPreviewCard(post.cardRef)}>
            {post.cardRef.imageUrl && <img src={post.cardRef.imageUrl} alt="" />}
            <div>
              <div className="sri-name">{post.cardRef.name}</div>
              <div className="sri-sub">{[post.cardRef.game, post.cardRef.set].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
        )}
        {post.deckRef?.name && (
          <div className="post-deck-ref" style={{ marginTop: post.cardRef?.name ? 8 : 0 }}>
            <span className="post-deck-ref-icon">🃏</span>
            {post.deckRef.imageUrl && <img src={post.deckRef.imageUrl} alt="" />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="sri-name">{post.deckRef.name}</div>
              <div className="sri-sub">{[post.deckRef.game, post.deckRef.format, `${Number(post.deckRef.cardCount || 0)} cards`].filter(Boolean).join(' · ')}</div>
            </div>
            {post.deckRef.shareCode && (
              <button
                type="button"
                className="add-btn"
                style={{ padding: '4px 10px', fontSize: 11 }}
                onClick={() => window.open(`/api/deck-share/${encodeURIComponent(post.deckRef.shareCode)}`, '_blank', 'noopener,noreferrer')}
              >
                View Deck
              </button>
            )}
          </div>
        )}
        <div className="post-actions">
          <span className="post-action">♡ {post.likes?.length || 0}</span>
          <span className="post-action">💬 {post.comments?.length || 0}</span>
        </div>
      </div>
    );
  }

  function renderReply(post) {
    const userComments = (post.comments || []).filter(c => c.userId === user.userId);
    if (!userComments.length) return null;
    return (
      <div key={post._id} className="post-card">
        <div className="post-header">
          {post.author?.profilePicture
            ? <img className="socials-avatar" src={post.author.profilePicture} alt="" />
            : <div className="socials-avatar socials-avatar-ph">{(post.author?.nickname || '?').slice(0, 1).toUpperCase()}</div>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="socials-name">{post.author?.nickname || '(no nickname)'}</div>
            <div className="socials-sub">{formatWhen(post.createdAt)}</div>
          </div>
        </div>
        {post.text && <div className="post-text" style={{ opacity: 0.65, fontSize: 13 }}>{post.text}</div>}
        {userComments.map((c, i) => (
          <div key={i} className="post-comment" style={{ marginTop: 8, background: 'var(--bg2)', borderRadius: 6, padding: '8px 10px' }}>
            <div className="post-comment-meta">
              <span className="post-comment-author">{user.nickname || 'Anonymous'}</span>
              <span className="post-comment-when">{formatWhen(c.deleted ? (c.deletedAt || c.createdAt) : c.createdAt)}</span>
            </div>
            {c.deleted
              ? <div style={{ fontStyle: 'italic', opacity: 0.7 }}>{c.deletedBy === 'author' ? 'Comment removed by the post author.' : 'Comment removed by the commenter.'}</div>
              : <div>{c.text}</div>}
          </div>
        ))}
      </div>
    );
  }

  const visibleLists = listsData?.lists || [];
  const listCards = listsData?.cards || [];
  const activeList = visibleLists.find(l => l.listId === activeListId);

  return (
    <>
      <div className="toolbar" style={{ alignItems: 'center' }}>
        <button className="add-btn" type="button" onClick={onBack}>← {backLabel || 'Back'}</button>
        <div className="search-view-title">{user.nickname || 'Anonymous'}</div>
        <button
          type="button"
          className="btn-cancel"
          style={{ marginLeft: 'auto', padding: '4px 10px', fontSize: 12 }}
          onClick={async () => {
            if (!window.confirm(`Block ${user.nickname || 'this user'}? You won't see their posts and any friendship is removed.`)) return;
            try { await API.blockUser(user.userId); showToast && showToast('User blocked.'); onBack && onBack(); }
            catch (err) { showToast && showToast(err?.message || 'Could not block user.', true); }
          }}
        >
          🚫 Block
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0 8px' }}>
        {user.profilePicture
          ? <img className="socials-avatar" src={user.profilePicture} alt="" style={{ width: 48, height: 48 }} />
          : <div className="socials-avatar socials-avatar-ph" style={{ width: 48, height: 48, fontSize: 20 }}>{(user.nickname || '?').slice(0, 1).toUpperCase()}</div>}
        <div>
          <div style={{ fontWeight: 600, fontSize: 16 }}>{user.nickname || '(no nickname)'}</div>
          <div style={{ color: 'var(--text3)', fontSize: 12 }}>{user.userId.slice(0, 12)}…</div>
        </div>
      </div>

      <div className="socials-subtabs" style={{ marginBottom: 0 }}>
        <button type="button" className={`socials-subtab${tab === 'posts' ? ' active' : ''}`} onClick={() => setTab('posts')}>Posts</button>
        <button type="button" className={`socials-subtab${tab === 'replies' ? ' active' : ''}`} onClick={() => setTab('replies')}>Replies</button>
        <button type="button" className={`socials-subtab${tab === 'lists' ? ' active' : ''}`} onClick={() => setTab('lists')}>Lists</button>
      </div>

      {tab === 'posts' && (
        <div className="socials-section" style={{ paddingTop: 8 }}>
          {loadingPosts ? <div className="loading-ring" /> : (
            !posts || posts.length === 0 ? (
              <div className="empty">
                <div className="empty-icon">✦</div>
                <h3>No posts yet</h3>
              </div>
            ) : (
              <div className="post-list">{posts.map(renderPost)}</div>
            )
          )}
        </div>
      )}

      {tab === 'replies' && (
        <div className="socials-section" style={{ paddingTop: 8 }}>
          {loadingReplies ? <div className="loading-ring" /> : (
            !replies || replies.length === 0 ? (
              <div className="empty">
                <div className="empty-icon">💬</div>
                <h3>No replies yet</h3>
              </div>
            ) : (
              <div className="post-list">{replies.map(renderReply).filter(Boolean)}</div>
            )
          )}
        </div>
      )}

      {tab === 'lists' && !activeListId && (
        <div className="socials-section" style={{ paddingTop: 8 }}>
          {loadingLists ? <div className="loading-ring" /> : (
            visibleLists.length === 0 ? (
              <div className="empty">
                <div className="empty-icon">♦</div>
                <h3>No public lists</h3>
                <p style={{ marginTop: 8 }}>This user has no public lists to share.</p>
              </div>
            ) : (
              <div className="list-pill-grid" style={{ marginTop: 16 }}>
                {visibleLists.map(list => {
                  const count = listCards.filter(c => String(c.listId) === list.listId).length;
                  const hasLogo = !!list.logoUrl;
                  return (
                    <button
                      key={list.listId}
                      type="button"
                      className={`list-pill-card${hasLogo ? ' has-logo' : ''}`}
                      style={hasLogo ? { '--list-bg': `url(${list.logoUrl})` } : undefined}
                      onClick={() => setActiveListId(list.listId)}
                    >
                      <div className="list-pill-logo">
                        {hasLogo ? <img src={list.logoUrl} alt="" /> : <span className="list-pill-logo-placeholder">♦</span>}
                      </div>
                      <div className="list-pill-title">{list.name}</div>
                      <div className="list-pill-meta">{count} card{count !== 1 ? 's' : ''}</div>
                      <div className="list-pill-meta">{list.isWishlist ? 'Wishlist' : 'Collection'}</div>
                    </button>
                  );
                })}
              </div>
            )
          )}
        </div>
      )}

      {tab === 'lists' && activeListId && (
        <>
          <div className="toolbar" style={{ alignItems: 'center', marginTop: 10 }}>
            <button className="add-btn" type="button" onClick={() => setActiveListId('')}>← Back to lists</button>
            <div className="search-view-title">
              {activeList?.name || 'List'} {activeList?.isWishlist ? '(Wishlist)' : '(Collection)'}
            </div>
          </div>
          {listCards.filter(c => String(c.listId) === activeListId).length === 0 ? (
            <div className="empty">
              <div className="empty-icon">♦</div>
              <h3>List is empty</h3>
            </div>
          ) : (
            <div className="card-grid">
              {listCards.filter(c => String(c.listId) === activeListId).map(card => (
                <div key={card._id} className="card-item card-clickable" onClick={() => onPreviewCard && onPreviewCard(card)}>
                  <div className="card-img-wrap">
                    <CardImage card={card} />
                  </div>
                  <div className="card-body">
                    <div className="card-name">{card.name}</div>
                    <div className="card-set">{formatCardSet(card)}</div>
                    <div className="card-tags">
                      {card.condition && !activeList?.isWishlist && <span className="tag tag-cond">{card.condition}</span>}
                      {!activeList?.isWishlist && card.quantity > 1 && <span className="tag tag-qty">×{card.quantity}</span>}
                      {card.graded && <span className="tag tag-graded">◆ {[card.gradingCompany, card.grade].filter(Boolean).join(' ') || 'Graded'}</span>}
                      {card.rarity && <span className={`tag ${rarityClass(card.rarity, card.game)}`}>{card.rarity}</span>}
                      {card.language && card.language !== 'EN' && <span className="tag tag-lang">{card.language}</span>}
                      {card.foil && <span className="tag tag-foil">✦ Foil</span>}
                    </div>
                    {card.notes && <div className="card-notes">"{card.notes}"</div>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

function BlogFeed({ showToast, onPreviewCard, onFeedViewed, defaultScope, hideScope }) {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [posting, setPosting] = useState(false);
  const [commentDrafts, setCommentDrafts] = useState({});
  const [openComments, setOpenComments] = useState({});
  const [pendingImageUrl, setPendingImageUrl] = useState('');
  const [pendingDeckRef, setPendingDeckRef] = useState(null);
  const [myDecks, setMyDecks] = useState([]);
  const [deckPickerOpen, setDeckPickerOpen] = useState(false);
  const [loadingDecks, setLoadingDecks] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [unlockedPosts, setUnlockedPosts] = useState(() => {
    try {
      const raw = localStorage.getItem('mimix.unlockedPosts');
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch { return new Set(); }
  });
  const [confirmBlockPost, setConfirmBlockPost] = useState(null);
  const [confirmReportPost, setConfirmReportPost] = useState(null);
  const [reportReason, setReportReason] = useState('');
  const [reportNotes, setReportNotes] = useState('');
  const [confirmDeletePost, setConfirmDeletePost] = useState(null);
  const [confirmDeleteComment, setConfirmDeleteComment] = useState(null); // { post, comment }
  const [undoComment, setUndoComment] = useState(null); // { post, comment, expiresAt }
  const undoTimerRef = useRef(null);
  const fileInputRef = useRef(null);
  const myId = (typeof CLIENT_ID !== 'undefined') ? CLIENT_ID : '';
  // Tracks post IDs already logged as impressions this session, to avoid
  // spamming the server with duplicate writes while scrolling.
  const impressionLoggedRef = useRef(new Set());

  // ── User profile viewer ──────────────────────────────────────────────────
  const [viewingUser, setViewingUser] = useState(null);

  function openUserProfile(userId, nickname, profilePicture) {
    setViewingUser({ userId, nickname: nickname || '', profilePicture: profilePicture || '' });
  }

  function closeUserProfile() {
    setViewingUser(null);
  }

  function persistUnlocked(next) {
    try { localStorage.setItem('mimix.unlockedPosts', JSON.stringify(Array.from(next))); } catch {}
  }

  function getDeckTotalCards(deck = {}) {
    return (Array.isArray(deck.cards) ? deck.cards : []).reduce((sum, card) => {
      return sum + Math.max(1, Math.floor(Number(card?.quantity) || 1));
    }, 0);
  }

  function getDeckCoverImage(deck = {}) {
    const cards = Array.isArray(deck.cards) ? deck.cards : [];
    const byFace = String(deck.faceCardEntryId || '').trim();
    if (byFace) {
      const face = cards.find((card) => String(card?._id || '') === byFace && String(card?.imageUrl || '').trim());
      if (face) return String(face.imageUrl || '').trim();
    }
    const leaderLike = cards.find((card) => String(card?.typeLine || '').toLowerCase().includes('leader') || String(card?.typeLine || '').toLowerCase().includes('legend') || String(card?.typeLine || '').toLowerCase().includes('commander'));
    if (leaderLike?.imageUrl) return String(leaderLike.imageUrl || '').trim();
    const firstWithImage = cards.find((card) => String(card?.imageUrl || '').trim());
    return String(firstWithImage?.imageUrl || '').trim();
  }

  async function loadMyDecksForComposer(force = false) {
    if (!force && myDecks.length > 0) return myDecks;
    setLoadingDecks(true);
    try {
      const rows = await API.getDecks();
      const list = Array.isArray(rows) ? rows : [];
      setMyDecks(list);
      return list;
    } catch (err) {
      showToast && showToast(err?.message || 'Could not load decks.', true);
      return [];
    } finally {
      setLoadingDecks(false);
    }
  }

  async function attachDeckToComposer(deckId) {
    const targetId = String(deckId || '').trim();
    if (!targetId) return;
    setPosting(true);
    try {
      const decks = await loadMyDecksForComposer(false);
      const deck = decks.find((entry) => String(entry?._id || '') === targetId);
      if (!deck) throw new Error('Deck not found.');

      const share = await API.createDeckShare(targetId);
      const shareCode = String(share?.code || '').trim().toUpperCase();
      const shareUrl = shareCode ? `${window.location.origin}/api/deck-share/${shareCode}` : '';
      setPendingDeckRef({
        deckId: targetId,
        shareCode,
        shareUrl,
        name: String(deck.name || 'Untitled Deck'),
        game: String(deck.game || ''),
        format: String(deck.format || ''),
        imageUrl: getDeckCoverImage(deck),
        cardCount: Number(deck?.validation?.stats?.totalCopies || getDeckTotalCards(deck) || 0),
      });
      setDeckPickerOpen(false);
      showToast && showToast('Deck attached to post.');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not attach deck.', true);
    } finally {
      setPosting(false);
    }
  }

  const [feedScope, setFeedScope] = useState(defaultScope || 'friends');
  const [feedSort, setFeedSort] = useState(() => {
    try { return localStorage.getItem('mimix.feedSort') || 'top'; } catch { return 'top'; }
  });

  async function loadFeed(scope, sortOverride) {
    setLoading(true);
    try {
      const activeScope = scope || feedScope;
      const activeSort = sortOverride || feedSort;
      // Global feed respects the Top/Recent toggle; friends feed is always chronological.
      const ranked = activeScope === 'global' && activeSort === 'top';
      const rows = await API.getFeed({ scope: activeScope, ranked });
      setPosts(Array.isArray(rows) ? rows : []);
    } catch (err) {
      showToast && showToast(err?.message || 'Could not load feed.', true);
    } finally {
      setLoading(false);
    }
  }

  function switchFeedScope(scope) {
    setFeedScope(scope);
    loadFeed(scope);
  }

  function switchFeedSort(sort) {
    setFeedSort(sort);
    try { localStorage.setItem('mimix.feedSort', sort); } catch {}
    loadFeed(feedScope, sort);
  }

  useEffect(() => { loadFeed(defaultScope || 'friends'); onFeedViewed && onFeedViewed(); }, []);

  // Impression tracking: observe post cards that scroll into view, batch-flush
  // IDs to the server so the ranker can penalize repeats.
  useEffect(() => {
    if (!posts.length) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const loggedRef = impressionLoggedRef.current;
    const pending = new Set();
    let flushTimer = null;

    function flush() {
      flushTimer = null;
      if (!pending.size) return;
      const batch = Array.from(pending);
      pending.clear();
      batch.forEach(id => loggedRef.add(id));
      API.logImpressions(batch).catch(() => {
        // On failure allow re-logging later this session
        batch.forEach(id => loggedRef.delete(id));
      });
    }

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = entry.target.getAttribute('data-post-id');
        if (!id || loggedRef.has(id) || pending.has(id)) continue;
        // Require at least ~50% visible so quick scrolls don't log spam
        if (entry.intersectionRatio < 0.5) continue;
        pending.add(id);
        observer.unobserve(entry.target);
      }
      if (pending.size && !flushTimer) flushTimer = setTimeout(flush, 2000);
    }, { threshold: [0.5] });

    const nodes = document.querySelectorAll('.post-card[data-post-id]');
    nodes.forEach(n => {
      const id = n.getAttribute('data-post-id');
      if (id && !loggedRef.has(id)) observer.observe(n);
    });

    return () => {
      observer.disconnect();
      if (flushTimer) {
        clearTimeout(flushTimer);
        flush();
      } else if (pending.size) {
        flush();
      }
    };
  }, [posts]);

  async function submitPost() {
    const trimmed = text.trim();
    if (!trimmed && !pendingImageUrl && !pendingDeckRef) return;
    setPosting(true);
    try {
      const saved = await API.createPost({ text: trimmed, imageUrl: pendingImageUrl, deckRef: pendingDeckRef || undefined });
      if (saved && !saved.error) {
        setPosts(p => [saved, ...p]);
        setText('');
        setPendingImageUrl('');
        setPendingDeckRef(null);
      } else {
        throw new Error(saved?.error || 'Could not post.');
      }
    } catch (err) {
      showToast && showToast(err?.message || 'Could not post.', true);
    } finally {
      setPosting(false);
    }
  }

  async function handleImageFile(file) {
    if (!file) return;
    if (!file.type?.startsWith('image/')) {
      showToast && showToast('Please select an image file.', true);
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showToast && showToast('Image must be under 8MB.', true);
      return;
    }
    setUploadingImage(true);
    try {
      const res = await API.uploadPostImage(file);
      if (res && res.imageUrl) setPendingImageUrl(res.imageUrl);
      else throw new Error(res?.error || 'Upload failed.');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not upload image.', true);
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function toggleLike(post) {
    try {
      const res = await API.likePost(post._id);
      if (res && !res.error) {
        setPosts(list => list.map(p => {
          if (p._id !== post._id) return p;
          const liked = res.liked;
          const likes = liked
            ? Array.from(new Set([...(p.likes || []), myId]))
            : (p.likes || []).filter(u => u !== myId);
          return { ...p, likes };
        }));
      }
    } catch (err) {
      showToast && showToast(err?.message || 'Could not update like.', true);
    }
  }

  async function submitComment(post) {
    const draft = String(commentDrafts[post._id] || '').trim();
    if (!draft) return;
    try {
      const saved = await API.addPostComment(post._id, draft);
      if (saved && !saved.error) {
        setPosts(list => list.map(p => (p._id === post._id ? saved : p)));
        setCommentDrafts(d => ({ ...d, [post._id]: '' }));
      } else {
        throw new Error(saved?.error || 'Could not comment.');
      }
    } catch (err) {
      showToast && showToast(err?.message || 'Could not comment.', true);
    }
  }

  async function deleteComment(post, comment) {
    if (!comment?._id) return;
    setConfirmDeleteComment({ post, comment });
  }

  async function doDeleteComment() {
    const ctx = confirmDeleteComment;
    setConfirmDeleteComment(null);
    if (!ctx) return;
    const { post, comment } = ctx;
    try {
      const saved = await API.deletePostComment(post._id, comment._id);
      if (saved && !saved.error) {
        setPosts(list => list.map(p => (p._id === post._id ? saved : p)));
        // Show undo toast for 8 seconds.
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
        setUndoComment({ postId: post._id, commentId: comment._id, expiresAt: Date.now() + 8000 });
        undoTimerRef.current = setTimeout(() => setUndoComment(null), 8000);
      } else {
        throw new Error(saved?.error || 'Could not remove comment.');
      }
    } catch (err) {
      showToast && showToast(err?.message || 'Could not remove comment.', true);
    }
  }

  async function undoDeleteComment() {
    const ctx = undoComment;
    if (!ctx) return;
    setUndoComment(null);
    if (undoTimerRef.current) { clearTimeout(undoTimerRef.current); undoTimerRef.current = null; }
    try {
      const saved = await API.restorePostComment(ctx.postId, ctx.commentId);
      if (saved && !saved.error) {
        setPosts(list => list.map(p => (p._id === ctx.postId ? saved : p)));
      } else {
        throw new Error(saved?.error || 'Could not restore comment.');
      }
    } catch (err) {
      showToast && showToast(err?.message || 'Could not restore comment.', true);
    }
  }

  async function deletePost(post) {
    setConfirmDeletePost(post);
  }

  async function doDeletePost(post) {
    setConfirmDeletePost(null);
    // Optimistically remove from list
    setPosts(list => list.filter(p => p._id !== post._id));
    // Give the user a timed undo window
    let undone = false;
    const undoTimer = setTimeout(async () => {
      if (undone) return;
      try {
        const res = await API.deletePost(post._id);
        if (res?.error) {
          // Deletion failed - restore post
          setPosts(list => [post, ...list].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
          showToast && showToast(res.error, true);
        }
      } catch (err) {
        setPosts(list => [post, ...list].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
        showToast && showToast(err?.message || 'Could not delete.', true);
      }
    }, 5000);
    showToast && showToast(
      'Post deleted.',
      false,
      { label: 'Undo', onClick: () => { undone = true; clearTimeout(undoTimer); setPosts(list => [post, ...list].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))); } }
    );
  }

  async function doBlockAuthor(post) {
    setConfirmBlockPost(null);
    const blockedId = post.userId;
    const name = post.author?.nickname || 'this user';
    try {
      await API.blockUser(blockedId);
      setPosts(list => list.filter(p => p.userId !== blockedId));
      showToast && showToast(
        `Blocked ${name}. You won't see their posts.`,
        false,
        { label: 'Undo', onClick: () => { API.unblockUser(blockedId).then(() => showToast && showToast('Unblocked. Refresh to see their posts.')).catch(() => {}); } }
      );
    } catch (err) {
      showToast && showToast(err?.message || 'Could not block user.', true);
    }
  }

  async function reportPost(post) {
    setReportReason('');
    setReportNotes('');
    setConfirmReportPost(post);
  }

  async function doReportPost(post, reason, notes) {
    setConfirmReportPost(null);
    try {
      const res = await API.reportPost(post._id, reason, notes);
      if (res && !res.error) {
        setPosts(list => list.map(p => {
          if (p._id !== post._id) return p;
          const reports = Array.from(new Set([...(p.reports || []), myId]));
          return { ...p, reports };
        }));
        showToast && showToast('Post reported and hidden.');
      } else {
        throw new Error(res?.error || 'Could not report.');
      }
    } catch (err) {
      showToast && showToast(err?.message || 'Could not report.', true);
    }
  }

  async function unreportPost(post) {
    try {
      const res = await API.unreportPost(post._id);
      if (res && !res.error) {
        setPosts(list => list.map(p => {
          if (p._id !== post._id) return p;
          const reports = (p.reports || []).filter(id => id !== myId);
          return { ...p, reports };
        }));
        showToast && showToast('Report removed.');
      } else {
        throw new Error(res?.error || 'Could not undo report.');
      }
    } catch (err) {
      showToast && showToast(err?.message || 'Could not undo report.', true);
    }
  }

  function toggleUnlock(postId) {
    setUnlockedPosts(prev => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      persistUnlocked(next);
      return next;
    });
  }

  return (
    <>
      {viewingUser ? (
        <UserProfileView
          user={viewingUser}
          onBack={closeUserProfile}
          backLabel="Back to feed"
          showToast={showToast}
          onPreviewCard={onPreviewCard}
        />
      ) : (
      <>
      <div className="socials-section">
        <h3 className="socials-heading">New post</h3>
        <div className="post-composer">
          <textarea
            className="post-composer-input"
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder="Share a pull, a deck update, or a hot take…"
            rows={3}
            maxLength={4000}
          />
          {pendingImageUrl && (
            <div className="post-composer-preview">
              <img src={pendingImageUrl} alt="" />
              <button
                type="button"
                className="post-composer-preview-remove"
                onClick={() => setPendingImageUrl('')}
                aria-label="Remove image"
              >×</button>
            </div>
          )}
          {pendingDeckRef && (
            <div className="post-deck-ref" style={{ marginTop: 10 }}>
              <span className="post-deck-ref-icon">🃏</span>
              {pendingDeckRef.imageUrl && <img src={pendingDeckRef.imageUrl} alt="" />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="sri-name">{pendingDeckRef.name || 'Deck'}</div>
                <div className="sri-sub">{[pendingDeckRef.game, pendingDeckRef.format, `${pendingDeckRef.cardCount || 0} cards`].filter(Boolean).join(' · ')}</div>
              </div>
              <button
                type="button"
                className="btn-cancel"
                style={{ padding: '4px 10px' }}
                onClick={() => setPendingDeckRef(null)}
                aria-label="Remove deck"
              >
                Remove
              </button>
            </div>
          )}
          {deckPickerOpen && (
            <div className="socials-list" style={{ marginTop: 8, maxHeight: 220, overflow: 'auto' }}>
              {loadingDecks && <div className="loading-ring" style={{ margin: 8 }} />}
              {!loadingDecks && myDecks.length === 0 && (
                <div style={{ color: 'var(--text3)', fontSize: 13, padding: '6px 8px' }}>No decks available.</div>
              )}
              {!loadingDecks && myDecks.map((deck) => (
                <button
                  key={deck._id}
                  type="button"
                  className="socials-row"
                  style={{ width: '100%', textAlign: 'left', border: 0, background: 'transparent', cursor: 'pointer' }}
                  onClick={() => attachDeckToComposer(deck._id)}
                >
                  <div className="socials-user" style={{ width: '100%' }}>
                    {getDeckCoverImage(deck)
                      ? <img className="socials-avatar" src={getDeckCoverImage(deck)} alt="" />
                      : <div className="socials-avatar socials-avatar-ph">🃏</div>}
                    <div style={{ minWidth: 0 }}>
                      <div className="socials-name">{deck.name || 'Untitled deck'}</div>
                      <div className="socials-sub">{[deck.game, deck.format, `${Number(deck?.validation?.stats?.totalCopies || getDeckTotalCards(deck) || 0)} cards`].filter(Boolean).join(' · ')}</div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display:'none' }}
            onChange={e => handleImageFile(e.target.files?.[0])}
          />
          <div className="post-composer-actions">
            <div className="post-composer-count">{text.length}/4000</div>
            <div style={{ display:'flex', gap:8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-cancel"
                disabled={uploadingImage || posting}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadingImage ? 'Uploading…' : (pendingImageUrl ? 'Replace image' : '📷 Add image')}
              </button>
              <button
                type="button"
                className="btn-cancel"
                disabled={posting || loadingDecks}
                onClick={async () => {
                  const nextOpen = !deckPickerOpen;
                  setDeckPickerOpen(nextOpen);
                  if (nextOpen) await loadMyDecksForComposer(false);
                }}
              >
                {pendingDeckRef ? 'Swap deck' : 'Share deck'}
              </button>
              <button
                type="button"
                className="add-btn"
                disabled={posting || (!text.trim() && !pendingImageUrl && !pendingDeckRef)}
                onClick={submitPost}
              >
                {posting ? 'Posting…' : 'Post'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="socials-section">
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:10, gap:8, flexWrap:'wrap' }}>
          <h3 className="socials-heading" style={{ marginBottom:0 }}>Feed</h3>
          <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
            {feedScope === 'global' && (
              <div className="feed-scope-pills" role="tablist" aria-label="Feed sort">
                <button
                  type="button"
                  className={`feed-scope-pill${feedSort === 'top' ? ' active' : ''}`}
                  onClick={() => switchFeedSort('top')}
                  aria-pressed={feedSort === 'top'}
                  title="Personalized ranking based on recency, engagement, and your interests"
                >Top</button>
                <button
                  type="button"
                  className={`feed-scope-pill${feedSort === 'recent' ? ' active' : ''}`}
                  onClick={() => switchFeedSort('recent')}
                  aria-pressed={feedSort === 'recent'}
                  title="Newest posts first"
                >Recent</button>
              </div>
            )}
            {!hideScope && (
              <div className="feed-scope-pills">
                <button
                  type="button"
                  className={`feed-scope-pill${feedScope === 'global' ? ' active' : ''}`}
                  onClick={() => switchFeedScope('global')}
                >Your Feed</button>
                <button
                  type="button"
                  className={`feed-scope-pill${feedScope === 'friends' ? ' active' : ''}`}
                  onClick={() => switchFeedScope('friends')}
                >Friend Feed</button>
              </div>
            )}
          </div>
        </div>
        {loading && posts.length === 0 ? <div className="loading-ring" /> : posts.length === 0 ? (
          <div className="empty">
            <div className="empty-icon">✦</div>
            <h3>Nothing here yet</h3>
            <p style={{ marginTop:8 }}>{feedScope === 'friends' ? 'Add friends or post something to start your feed.' : 'No posts yet. Be the first!'}</p>
          </div>
        ) : (
          <div className="post-list">
            {posts.map(post => {
              const likedByMe = (post.likes || []).includes(myId);
              const reportedByMe = (post.reports || []).includes(myId);
              const commentsOpen = !!openComments[post._id];
              const comments = post.comments || [];
              const isMine = post.userId === myId;
              const isCensored = reportedByMe && !unlockedPosts.has(post._id);
              return (
                <div key={post._id} data-post-id={post._id} className={`post-card${isCensored ? ' post-censored' : ''}`}>
                  <div className="post-header">
                    {post.author?.profilePicture
                      ? <img className="socials-avatar" src={post.author.profilePicture} alt="" />
                      : <div className="socials-avatar socials-avatar-ph">{(post.author?.nickname || '?').slice(0,1).toUpperCase()}</div>}
                    <div style={{ flex:1, minWidth:0 }}>
                      {post.userId === myId
                        ? <div className="socials-name">{post.author?.nickname || '(no nickname)'}</div>
                        : <button type="button" className="post-author-btn" onClick={() => openUserProfile(post.userId, post.author?.nickname, post.author?.profilePicture)}>{post.author?.nickname || '(no nickname)'}</button>}
                      <div className="socials-sub">{formatWhen(post.createdAt)}</div>
                    </div>
                    {isMine && (
                      <button className="btn-cancel" style={{ padding:'4px 10px', fontSize:11 }} onClick={() => deletePost(post)}>Delete</button>
                    )}
                  </div>

                  {isCensored ? (
                    <div className="post-censor-notice">
                      <div className="post-censor-icon">⚠</div>
                      <div className="post-censor-text">
                        <div className="post-censor-title">This post has been reported</div>
                        <div className="post-censor-sub">You hid this content. You can unlock it to view it anyway.</div>
                      </div>
                      <button type="button" className="add-btn" onClick={() => toggleUnlock(post._id)}>Unlock</button>
                    </div>
                  ) : (
                    <>
                      {post.text && <div className="post-text">{post.text}</div>}
                      {post.imageUrl && (
                        <a href={post.imageUrl} target="_blank" rel="noopener noreferrer" className="post-image-wrap">
                          <img src={post.imageUrl} alt="" className="post-image" loading="lazy" />
                        </a>
                      )}
                      {post.cardRef?.name && (
                        <div
                          className="post-card-ref"
                          onClick={() => { API.logFeedEvent(post._id, 'cardClick'); onPreviewCard && onPreviewCard(post.cardRef); }}
                        >
                          {post.cardRef.imageUrl && <img src={post.cardRef.imageUrl} alt="" />}
                          <div>
                            <div className="sri-name">{post.cardRef.name}</div>
                            <div className="sri-sub">{[post.cardRef.game, post.cardRef.set].filter(Boolean).join(' · ')}</div>
                          </div>
                        </div>
                      )}
                      {post.deckRef?.name && (
                        <div className="post-card-ref" style={{ marginTop: post.cardRef?.name ? 8 : 0 }}>
                          {post.deckRef.imageUrl && <img src={post.deckRef.imageUrl} alt="" />}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="sri-name">{post.deckRef.name}</div>
                            <div className="sri-sub">{[post.deckRef.game, post.deckRef.format, `${Number(post.deckRef.cardCount || 0)} cards`].filter(Boolean).join(' · ')}</div>
                          </div>
                          {post.deckRef.shareCode && (
                            <button
                              type="button"
                              className="add-btn"
                              style={{ padding: '4px 10px', fontSize: 11 }}
                              onClick={() => window.open(`/api/deck-share/${encodeURIComponent(post.deckRef.shareCode)}`, '_blank', 'noopener,noreferrer')}
                            >
                              View Deck
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  <div className="post-actions">
                    <button
                      type="button"
                      className={`post-action${likedByMe ? ' active' : ''}`}
                      onClick={() => toggleLike(post)}
                    >
                      {likedByMe ? '♥' : '♡'} {post.likes?.length || 0}
                    </button>
                    <button
                      type="button"
                      className="post-action"
                      onClick={() => setOpenComments(o => {
                        const willOpen = !o[post._id];
                        if (willOpen) API.logFeedEvent(post._id, 'expand');
                        return { ...o, [post._id]: willOpen };
                      })}
                    >
                      💬 {comments.length}
                    </button>
                    {reportedByMe ? (
                      <button
                        type="button"
                        className="post-action post-action-report"
                        onClick={() => unreportPost(post)}
                      >
                        ⚑ Undo Report
                      </button>
                    ) : (
                      !isMine && (
                        <button
                          type="button"
                          className="post-action post-action-report"
                          onClick={() => reportPost(post)}
                        >
                          ⚑ Report
                        </button>
                      )
                    )}
                    {!isMine && (
                      <button
                        type="button"
                        className="post-action post-action-report"
                        onClick={() => setConfirmBlockPost(post)}
                      >
                        🚫 Block
                      </button>
                    )}
                  </div>

                  {commentsOpen && (
                    <div className="post-comments">
                      {comments.map((c, idx) => {
                        const canDelete = !c.deleted && (c.userId === myId || post.userId === myId);
                        if (c.deleted) {
                          const tombstone = c.deletedBy === 'author'
                            ? 'Comment removed by the post author.'
                            : 'Comment removed by the commenter.';
                          return (
                            <div key={c._id || idx} className="post-comment post-comment-deleted">
                              <div className="post-comment-meta">
                                <span className="post-comment-when">{formatWhen(c.deletedAt || c.createdAt)}</span>
                              </div>
                              <div style={{ fontStyle: 'italic', opacity: 0.7 }}>{tombstone}</div>
                            </div>
                          );
                        }
                        return (
                          <div key={c._id || idx} className="post-comment">
                            <div className="post-comment-meta">
                              {c.userId === myId
                                ? <span className="post-comment-author">You</span>
                                : <button type="button" className="post-author-btn" onClick={() => openUserProfile(c.userId, c.authorNickname, '')}>{c.authorNickname || 'Anonymous'}</button>}
                              <span className="post-comment-when">{formatWhen(c.createdAt)}</span>
                              {canDelete && (
                                <button
                                  type="button"
                                  className="post-comment-delete"
                                  onClick={() => deleteComment(post, c)}
                                  title={c.userId === myId ? 'Remove your comment' : 'Remove as post author'}
                                  aria-label="Remove comment"
                                >×</button>
                              )}
                            </div>
                            <div>{c.text}</div>
                          </div>
                        );
                      })}
                      <div className="post-comment-composer">
                        <input
                          className="search-input"
                          placeholder="Write a comment…"
                          value={commentDrafts[post._id] || ''}
                          onChange={e => setCommentDrafts(d => ({ ...d, [post._id]: e.target.value }))}
                          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submitComment(post); } }}
                        />
                        <button
                          type="button"
                          className="add-btn"
                          disabled={!String(commentDrafts[post._id] || '').trim()}
                          onClick={() => submitComment(post)}
                        >
                          Send
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      </>
      )}
      {confirmBlockPost && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setConfirmBlockPost(null)}>
          <div className="modal">
            <h2>Block {confirmBlockPost.author?.nickname || 'this user'}?</h2>
            <p style={{ marginBottom: 16, color: 'var(--text2)', fontSize: 14 }}>
              You won't see their posts, and they can't comment on yours or send you friend requests. Any friendship is removed. You can undo right after.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setConfirmBlockPost(null)}>Cancel</button>
              <button type="button" className="btn-danger" onClick={() => doBlockAuthor(confirmBlockPost)}>Block</button>
            </div>
          </div>
        </div>
      )}
      {confirmReportPost && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setConfirmReportPost(null)}>
          <div className="modal">
            <h2>Report post?</h2>
            <p style={{ marginBottom: 12, color: 'var(--text2)', fontSize: 14 }}>
              This post will be marked as inappropriate and hidden from your feed.
            </p>
            <div className="field" style={{ marginBottom: 12 }}>
              <label>Reason</label>
              <select value={reportReason} onChange={e => setReportReason(e.target.value)}>
                <option value="">Select a reason…</option>
                <option value="spam">Spam or misleading</option>
                <option value="harassment">Harassment or bullying</option>
                <option value="hate">Hate speech or discrimination</option>
                <option value="inappropriate">Inappropriate content</option>
                <option value="misinformation">Misinformation</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="field" style={{ marginBottom: 16 }}>
              <label>Additional notes <span style={{ color: 'var(--text3)', fontWeight: 400 }}>(optional)</span></label>
              <textarea
                value={reportNotes}
                onChange={e => setReportNotes(e.target.value)}
                maxLength={500}
                rows={3}
                placeholder="Any additional context…"
                style={{ resize: 'vertical', minHeight: 64 }}
              />
            </div>
            <div className="modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setConfirmReportPost(null)}>Cancel</button>
              <button type="button" className="btn-danger" onClick={() => doReportPost(confirmReportPost, reportReason, reportNotes)}>Report</button>
            </div>
          </div>
        </div>
      )}
      {confirmDeletePost && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setConfirmDeletePost(null)}>
          <div className="modal">
            <h2>Delete post?</h2>
            <p style={{ marginBottom: 16, color: 'var(--text2)', fontSize: 14 }}>
              This will permanently delete your post. You'll have 5 seconds to undo after confirming.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setConfirmDeletePost(null)}>Cancel</button>
              <button type="button" className="btn-danger" onClick={() => doDeletePost(confirmDeletePost)}>Delete</button>
            </div>
          </div>
        </div>
      )}
      {confirmDeleteComment && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setConfirmDeleteComment(null)}>
          <div className="modal">
            <h2>Remove comment?</h2>
            <p style={{ marginBottom: 16, color: 'var(--text2)', fontSize: 14 }}>
              {confirmDeleteComment.comment.userId === myId
                ? 'Your comment will be hidden from the feed. You can undo for a few seconds.'
                : 'As the post author, you can remove this comment. You can undo for a few seconds.'}
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-cancel" onClick={() => setConfirmDeleteComment(null)}>Cancel</button>
              <button type="button" className="btn-danger" onClick={doDeleteComment}>Remove</button>
            </div>
          </div>
        </div>
      )}
      {undoComment && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>Comment removed.</span>
          <button type="button" className="undo-toast-btn" onClick={undoDeleteComment}>Undo</button>
        </div>
      )}
    </>
  );
}

function ConventionsTab({ showToast }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [form, setForm] = useState({ title:'', location:'', region:'North America', startDate:'', endDate:'', url:'', notes:'' });
  const [showPast, setShowPast] = useState(false);
  const [saving, setSaving] = useState(false);
  const [regionFilter, setRegionFilter] = useState([]); // empty = All
  const [attendingOnly, setAttendingOnly] = useState(false);
  const myId = (typeof CLIENT_ID !== 'undefined') ? CLIENT_ID : '';
  const REGIONS = [
    'North America','Europe','Asia','Oceania'
  ];

  function toggleRegion(r) {
    setRegionFilter(list => list.includes(r) ? list.filter(x => x !== r) : [...list, r]);
  }

  async function load() {
    setLoading(true);
    try {
      const rows = await API.listConventions({
        region: regionFilter.length ? regionFilter : '',
        attendingOnly,
      });
      setItems(Array.isArray(rows) ? rows : []);
    } catch (err) {
      showToast && showToast(err?.message || 'Could not load conventions.', true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [regionFilter.join('|'), attendingOnly]);

  async function submit() {
    if (!form.title.trim()) { showToast && showToast('Add a title.', true); return; }
    if (!form.startDate) { showToast && showToast('Pick a start date.', true); return; }
    setSaving(true);
    try {
      const saved = await API.createConvention({
        title: form.title.trim(),
        location: form.location.trim(),
        region: form.region,
        startDate: form.startDate,
        endDate: form.endDate || null,
        url: form.url.trim(),
        notes: form.notes.trim(),
      });
      if (saved && !saved.error) {
        setItems(list => [...list, saved].sort((a,b) => new Date(a.startDate) - new Date(b.startDate)));
        setForm({ title:'', location:'', region:'North America', startDate:'', endDate:'', url:'', notes:'' });
        setComposerOpen(false);
        showToast && showToast('Convention added.');
      } else {
        throw new Error(saved?.error || 'Could not save.');
      }
    } catch (err) {
      showToast && showToast(err?.message || 'Could not save.', true);
    } finally {
      setSaving(false);
    }
  }

  async function remove(id) {
    if (!window.confirm('Remove this convention?')) return;
    try {
      const res = await API.deleteConvention(id);
      if (res && !res.error) setItems(list => list.filter(c => c._id !== id));
    } catch (err) {
      showToast && showToast(err?.message || 'Could not delete.', true);
    }
  }

  async function toggleAttend(conv) {
    const wasAttending = Array.isArray(conv.attendees) && conv.attendees.includes(myId);
    const want = !wasAttending;
    // optimistic update
    setItems(list => list.map(c => {
      if (c._id !== conv._id) return c;
      const attendees = Array.isArray(c.attendees) ? c.attendees.slice() : [];
      const attendeesInfo = Array.isArray(c.attendeesInfo) ? c.attendeesInfo.slice() : [];
      if (want) {
        if (!attendees.includes(myId)) attendees.push(myId);
        if (!attendeesInfo.find(a => a.userId === myId)) {
          attendeesInfo.push({ userId: myId, nickname: '', profilePicture: '' });
        }
      } else {
        const i = attendees.indexOf(myId);
        if (i >= 0) attendees.splice(i, 1);
        const j = attendeesInfo.findIndex(a => a.userId === myId);
        if (j >= 0) attendeesInfo.splice(j, 1);
      }
      return { ...c, attendees, attendeesInfo, attendeeCount: attendees.length };
    }));
    try {
      const res = await API.setConventionAttendance(conv._id, want);
      if (!res || res.error) throw new Error(res?.error || 'Could not update attendance.');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not update attendance.', true);
      load();
    }
  }

  function formatRange(conv) {
    try {
      const s = new Date(conv.startDate);
      const opts = { month:'short', day:'numeric', year:'numeric' };
      const start = s.toLocaleDateString(undefined, opts);
      if (conv.endDate) {
        const e = new Date(conv.endDate);
        if (e.toDateString() === s.toDateString()) return start;
        return `${start} – ${e.toLocaleDateString(undefined, opts)}`;
      }
      return start;
    } catch { return ''; }
  }

  const now = Date.now();
  const upcoming = items.filter(c => {
    const end = c.endDate ? new Date(c.endDate) : new Date(c.startDate);
    return end.getTime() >= now - 86400000;
  });
  const past = items.filter(c => {
    const end = c.endDate ? new Date(c.endDate) : new Date(c.startDate);
    return end.getTime() < now - 86400000;
  }).reverse();
  const visible = showPast ? past : upcoming;

  return (
    <>
      <div className="socials-section">
        <div className="conv-region-bar">
          <div className="conv-region-label">Regions:</div>
          <div className="conv-region-pills">
            <button
              type="button"
              className={`conv-region-pill${regionFilter.length === 0 ? ' active' : ''}`}
              onClick={() => setRegionFilter([])}
            >All</button>
            {REGIONS.map(r => (
              <button
                key={r}
                type="button"
                className={`conv-region-pill${regionFilter.includes(r) ? ' active' : ''}`}
                onClick={() => toggleRegion(r)}
              >{r}</button>
            ))}
          </div>
          <label className="conv-attending-toggle">
            <input
              type="checkbox"
              checked={attendingOnly}
              onChange={e => setAttendingOnly(e.target.checked)}
            />
            <span>Only ones I'm attending</span>
          </label>
        </div>

        <div className="toolbar" style={{ justifyContent:'space-between', alignItems:'center' }}>
          <h3 className="socials-heading" style={{ margin:0 }}>
            {showPast ? `Past (${past.length})` : `Upcoming (${upcoming.length})`}
          </h3>
          <div style={{ display:'flex', gap:6 }}>
            <button
              type="button"
              className="btn-cancel"
              onClick={() => setShowPast(p => !p)}
            >
              {showPast ? 'Show upcoming' : 'Show past'}
            </button>
            <button
              type="button"
              className="add-btn"
              onClick={() => setComposerOpen(o => !o)}
            >
              {composerOpen ? 'Cancel' : '+ Add'}
            </button>
          </div>
        </div>

        {composerOpen && (
          <div className="conv-composer">
            <div className="field">
              <label>Title</label>
              <input
                className="search-input"
                value={form.title}
                maxLength={200}
                onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                placeholder="e.g. MagicCon Las Vegas"
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label>Start date</label>
                <input
                  type="date"
                  className="search-input"
                  value={form.startDate}
                  onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>End date (optional)</label>
                <input
                  type="date"
                  className="search-input"
                  value={form.endDate}
                  onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))}
                />
              </div>
            </div>
            <div className="field">
              <label>Location</label>
              <input
                className="search-input"
                value={form.location}
                maxLength={300}
                onChange={e => setForm(f => ({ ...f, location: e.target.value }))}
                placeholder="City, venue, etc."
              />
            </div>
            <div className="field">
              <label>Region</label>
              <select
                className="search-input"
                value={form.region}
                onChange={e => setForm(f => ({ ...f, region: e.target.value }))}
              >
                {REGIONS.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div className="field">
              <label>URL</label>
              <input
                className="search-input"
                value={form.url}
                maxLength={500}
                onChange={e => setForm(f => ({ ...f, url: e.target.value }))}
                placeholder="https://…"
              />
            </div>
            <div className="field">
              <label>Notes</label>
              <textarea
                value={form.notes}
                maxLength={2000}
                rows={2}
                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                placeholder="Anything else…"
              />
            </div>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setComposerOpen(false)}>Cancel</button>
              <button className="btn-save" onClick={submit} disabled={saving}>
                {saving ? 'Saving…' : 'Add convention'}
              </button>
            </div>
          </div>
        )}

        {loading && items.length === 0 ? <div className="loading-ring" /> : visible.length === 0 ? (
          <div className="empty">
            <div className="empty-icon">🎪</div>
            <h3>{showPast ? 'No past conventions' : 'No upcoming conventions'}</h3>
            <p style={{ marginTop:8 }}>{showPast ? 'Anything that has passed will show here.' : 'Add one to get started, or check back later.'}</p>
          </div>
        ) : (
          <div className="conv-list">
            {visible.map(conv => {
              const isMine = conv.userId === myId;
              const attendees = Array.isArray(conv.attendeesInfo) ? conv.attendeesInfo : [];
              const iAmAttending = Array.isArray(conv.attendees) && conv.attendees.includes(myId);
              const attendeeCount = typeof conv.attendeeCount === 'number'
                ? conv.attendeeCount
                : attendees.length;
              return (
                <div key={conv._id} className="conv-card">
                  <div className="conv-date">{formatRange(conv)}</div>
                  <div className="conv-title">
                    {conv.title}
                    {conv.region && <span className="conv-region-tag">{conv.region}</span>}
                  </div>
                  {conv.location && <div className="conv-location">📍 {conv.location}</div>}
                  {conv.notes && <div className="conv-notes">{conv.notes}</div>}
                  <div className="conv-attendees">
                    <button
                      type="button"
                      className={iAmAttending ? 'btn-save' : 'add-btn'}
                      onClick={() => toggleAttend(conv)}
                    >
                      {iAmAttending ? '✓ Attending' : 'Mark as attending'}
                    </button>
                    <div className="conv-attendee-count">
                      {attendeeCount === 0
                        ? 'No one attending yet'
                        : `${attendeeCount} attending`}
                    </div>
                  </div>
                  {attendees.length > 0 && (
                    <div className="conv-attendee-list">
                      {attendees.slice(0, 12).map(a => {
                        const name = a.nickname || (a.userId.slice(0, 6) + '…');
                        const initial = (name[0] || '?').toUpperCase();
                        return (
                          <div key={a.userId} className="conv-attendee-chip" title={name}>
                            {a.profilePicture
                              ? <img src={a.profilePicture} alt="" />
                              : <span className="conv-attendee-initial">{initial}</span>}
                            <span>{name}</span>
                          </div>
                        );
                      })}
                      {attendees.length > 12 && (
                        <div className="conv-attendee-chip">+{attendees.length - 12} more</div>
                      )}
                    </div>
                  )}
                  <div className="conv-footer">
                    <div className="conv-author">
                      added by {conv.author?.nickname || (conv.userId.slice(0,8) + '…')}
                    </div>
                    <div style={{ display:'flex', gap:6 }}>
                      {conv.url && (
                        <a className="btn-cancel" href={conv.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration:'none' }}>
                          Open link
                        </a>
                      )}
                      {isMine && (
                        <button className="btn-cancel" onClick={() => remove(conv._id)}>Delete</button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
