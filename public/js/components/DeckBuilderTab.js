function DeckBuilderTab({ showToast }) {
  const { useEffect, useMemo, useState } = React;
  const [decks, setDecks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newDeckName, setNewDeckName] = useState('');
  const [newDeckGame, setNewDeckGame] = useState('One Piece');
  const [newDeckFormat, setNewDeckFormat] = useState('Standard');
  const [selectedDeckId, setSelectedDeckId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchingCards, setSearchingCards] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [addQuantity, setAddQuantity] = useState('1');
  const [importText, setImportText] = useState('');
  const [importJson, setImportJson] = useState('');
  const [shareCodeInput, setShareCodeInput] = useState('');
  const [sharedDeck, setSharedDeck] = useState(null);

  const selectedDeck = useMemo(
    () => decks.find((deck) => String(deck._id || '') === String(selectedDeckId || '')) || null,
    [decks, selectedDeckId]
  );

  async function loadDecks() {
    setLoading(true);
    try {
      const rows = await API.getDecks();
      const list = Array.isArray(rows) ? rows : [];
      setDecks(list);
      if (!selectedDeckId && list.length) setSelectedDeckId(String(list[0]._id || ''));
      if (selectedDeckId && !list.some((d) => String(d._id || '') === String(selectedDeckId))) {
        setSelectedDeckId(list[0]?._id || '');
      }
    } catch (err) {
      showToast && showToast(err?.message || 'Could not load decks.', true);
      setDecks([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDecks();
  }, []);

  useEffect(() => {
    const q = String(searchQuery || '').trim();
    if (!selectedDeck || q.length < 2) {
      setSearchResults([]);
      return;
    }

    let cancelled = false;
    (async () => {
      setSearchingCards(true);
      try {
        const rows = await API.searchCards(q, selectedDeck.game || 'One Piece', false, {}, 20, 0, 'EN');
        if (!cancelled) setSearchResults(Array.isArray(rows) ? rows.slice(0, 15) : []);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearchingCards(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [searchQuery, selectedDeckId]);

  async function createDeck() {
    const name = String(newDeckName || '').trim();
    if (!name) return;
    setCreating(true);
    try {
      const created = await API.createDeck({ name, game: newDeckGame, format: newDeckFormat });
      setNewDeckName('');
      setDecks((prev) => [created, ...prev]);
      setSelectedDeckId(String(created?._id || ''));
      showToast && showToast('Deck created.');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not create deck.', true);
    } finally {
      setCreating(false);
    }
  }

  async function patchDeck(patch) {
    if (!selectedDeck) return;
    try {
      const updated = await API.updateDeck(selectedDeck._id, patch || {});
      setDecks((prev) => prev.map((deck) => String(deck._id || '') === String(updated._id || '') ? updated : deck));
    } catch (err) {
      showToast && showToast(err?.message || 'Could not update deck.', true);
    }
  }

  async function removeDeck(id) {
    if (!window.confirm('Delete this deck?')) return;
    try {
      await API.deleteDeck(id);
      const next = decks.filter((deck) => String(deck._id || '') !== String(id));
      setDecks(next);
      if (String(selectedDeckId) === String(id)) {
        setSelectedDeckId(next[0]?._id || '');
      }
      showToast && showToast('Deck deleted.');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not delete deck.', true);
    }
  }

  async function addSearchResultToDeck(card) {
    if (!selectedDeck) return;
    try {
      const updated = await API.addDeckCard(selectedDeck._id, {
        apiId: card.apiId || card.cardId || '',
        cardId: card.cardId || card.apiId || '',
        name: card.name || '',
        set: card.set || '',
        setCode: card.setCode || '',
        number: card.number || '',
        rarity: card.rarity || '',
        typeLine: card.typeLine || '',
        imageUrl: card.imageUrl || '',
        quantity: Math.max(1, Number(addQuantity) || 1),
      });
      setDecks((prev) => prev.map((deck) => String(deck._id || '') === String(updated._id || '') ? updated : deck));
      setSearchQuery('');
      setSearchResults([]);
      setAddQuantity('1');
      showToast && showToast('Card added to deck.');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not add card.', true);
    }
  }

  async function changeQuantity(cardEntryId, quantity) {
    if (!selectedDeck) return;
    try {
      const updated = await API.updateDeckCard(selectedDeck._id, cardEntryId, { quantity });
      setDecks((prev) => prev.map((deck) => String(deck._id || '') === String(updated._id || '') ? updated : deck));
    } catch (err) {
      showToast && showToast(err?.message || 'Could not update quantity.', true);
    }
  }

  async function removeCard(cardEntryId) {
    if (!selectedDeck) return;
    try {
      const updated = await API.removeDeckCard(selectedDeck._id, cardEntryId);
      setDecks((prev) => prev.map((deck) => String(deck._id || '') === String(updated._id || '') ? updated : deck));
      showToast && showToast('Card removed from deck.');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not remove card.', true);
    }
  }

  async function exportDeck(format) {
    if (!selectedDeck) return;
    try {
      const payload = await API.exportDeck(selectedDeck._id, format);
      const blob = new Blob([String(payload.content || '')], { type: format === 'json' ? 'application/json' : 'text/plain' });
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = payload.filename || `deck.${format === 'json' ? 'json' : 'txt'}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(href);
    } catch (err) {
      showToast && showToast(err?.message || 'Could not export deck.', true);
    }
  }

  async function importDeck(format) {
    try {
      const content = format === 'json' ? importJson : importText;
      const created = await API.importDeck({
        format,
        game: newDeckGame,
        deckFormat: newDeckFormat,
        name: `${newDeckName || 'Imported Deck'} (${format.toUpperCase()})`,
        content,
      });
      setDecks((prev) => [created, ...prev]);
      setSelectedDeckId(String(created?._id || ''));
      setImportJson('');
      setImportText('');
      showToast && showToast('Deck imported.');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not import deck.', true);
    }
  }

  async function createShareLink() {
    if (!selectedDeck) return;
    try {
      const shared = await API.createDeckShare(selectedDeck._id);
      const fullLink = `${window.location.origin}/api/deck-share/${shared.code}`;
      await navigator.clipboard.writeText(fullLink);
      showToast && showToast(`Deck share link copied (${shared.code}).`);
    } catch (err) {
      showToast && showToast(err?.message || 'Could not create share link.', true);
    }
  }

  async function loadSharedDeck() {
    const code = String(shareCodeInput || '').trim();
    if (!code) return;
    try {
      const payload = await API.getDeckShare(code);
      setSharedDeck(payload);
    } catch (err) {
      setSharedDeck(null);
      showToast && showToast(err?.message || 'Could not load shared deck.', true);
    }
  }

  const validation = selectedDeck?.validation || null;
  const rules = validation?.rules || null;
  const stats = validation?.stats || null;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16 }}>
      <section className="panel">
        <h3 style={{ marginTop: 0 }}>Deck Builder</h3>
        <p style={{ color: 'var(--text3)', marginTop: 0 }}>Search and add cards from catalog data, then validate against TCG deck rules.</p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 8, marginBottom: 10 }}>
          <input className="search-input" placeholder="New deck name" value={newDeckName} onChange={(event) => setNewDeckName(event.target.value)} />
          <select className="search-input" value={newDeckGame} onChange={(event) => setNewDeckGame(event.target.value)}>
            <option>One Piece</option>
            <option>Pokémon</option>
            <option>MTG</option>
            <option>Lorcana</option>
            <option>Riftbound</option>
          </select>
          <input className="search-input" placeholder="Format (Standard, etc.)" value={newDeckFormat} onChange={(event) => setNewDeckFormat(event.target.value)} />
          <button className="add-btn" onClick={createDeck} disabled={creating || !String(newDeckName || '').trim()}>
            {creating ? 'Adding…' : 'Create deck'}
          </button>
        </div>

        <div style={{ borderTop: '1px solid var(--border)', margin: '12px 0' }} />

        {loading ? <div className="loading-ring" /> : (
          <div className="socials-list">
            {decks.length === 0 && <div style={{ color: 'var(--text3)', fontSize: 13 }}>No decks yet.</div>}
            {decks.map((deck) => {
              const active = String(deck._id || '') === String(selectedDeckId || '');
              return (
                <div key={deck._id} className="socials-row" style={{ borderColor: active ? 'var(--gold2)' : undefined }}>
                  <button
                    type="button"
                    className="socials-user"
                    style={{ background: 'transparent', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer' }}
                    onClick={() => setSelectedDeckId(String(deck._id || ''))}
                  >
                    <div>
                      <div className="socials-name">{deck.name || 'Untitled deck'}</div>
                      <div className="socials-sub">{deck.game || 'Unknown'} • {(deck.validation?.stats?.totalCopies || 0)} cards</div>
                    </div>
                  </button>
                  <div className="socials-actions">
                    <button className="btn-cancel" onClick={() => removeDeck(deck._id)}>Delete</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="panel">
        {!selectedDeck ? (
          <div style={{ color: 'var(--text3)' }}>Pick a deck to begin.</div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                className="search-input"
                style={{ maxWidth: 340 }}
                value={selectedDeck.name || ''}
                onChange={(event) => patchDeck({ name: event.target.value })}
              />
              <select className="search-input" style={{ maxWidth: 150 }} value={selectedDeck.game || ''} onChange={(event) => patchDeck({ game: event.target.value })}>
                <option>One Piece</option>
                <option>Pokémon</option>
                <option>MTG</option>
                <option>Lorcana</option>
                <option>Riftbound</option>
              </select>
              <input className="search-input" style={{ maxWidth: 180 }} value={selectedDeck.format || ''} onChange={(event) => patchDeck({ format: event.target.value })} />
            </div>

            <div style={{ marginTop: 12, padding: 10, border: '1px solid var(--border)', borderRadius: 10 }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>Deck Rules</div>
              {rules && (
                <div style={{ color: 'var(--text2)', fontSize: 13 }}>
                  {rules.game} {rules.format} • Main {rules.mainDeckMin}-{rules.mainDeckMax} • Per-card max {rules.perCardMax}
                  {rules.allowLeader ? ` • Leader ${rules.leaderMin}-${rules.leaderMax}` : ''}
                  {rules.allowDon ? ` • DON ${rules.donMin}-${rules.donMax}` : ''}
                </div>
              )}
              {stats && (
                <div style={{ marginTop: 6, color: 'var(--text2)', fontSize: 13 }}>
                  Main: {stats.mainDeckCount} • Leader: {stats.leaderCount} • DON: {stats.donCount} • Total: {stats.totalCopies}
                </div>
              )}
              {validation?.issues?.length > 0 && (
                <ul style={{ marginTop: 8, marginBottom: 0, color: 'var(--text2)', fontSize: 13 }}>
                  {validation.issues.map((issue, index) => <li key={`${issue}-${index}`}>{issue}</li>)}
                </ul>
              )}
            </div>

            <div style={{ marginTop: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 100px', gap: 8 }}>
                <input
                  className="search-input"
                  placeholder="Search cards to add to deck"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
                <input className="search-input" placeholder="Qty" value={addQuantity} onChange={(event) => setAddQuantity(event.target.value)} />
              </div>
              {searchingCards && <div className="loading-ring" style={{ marginTop: 8 }} />}
              {!searchingCards && searchResults.length > 0 && (
                <div className="socials-list" style={{ marginTop: 8 }}>
                  {searchResults.map((card, index) => (
                    <div key={`${card.apiId || card.cardId || card.name || 'card'}-${index}`} className="socials-row">
                      <div className="socials-user">
                        <div>
                          <div className="socials-name">{card.name || 'Unnamed card'}</div>
                          <div className="socials-sub">{[card.setCode, card.number, card.rarity, card.typeLine].filter(Boolean).join(' • ')}</div>
                        </div>
                      </div>
                      <div className="socials-actions">
                        <button className="add-btn" onClick={() => addSearchResultToDeck(card)}>Add</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="socials-list" style={{ marginTop: 12 }}>
              {(selectedDeck.cards || []).length === 0 && <div style={{ color: 'var(--text3)', fontSize: 13 }}>No cards in deck yet.</div>}
              {(selectedDeck.cards || []).map((card) => (
                <div key={card._id} className="socials-row">
                  <div className="socials-user">
                    <div>
                      <div className="socials-name">{card.name || card.apiId || 'Unnamed card'}</div>
                      <div className="socials-sub">{[card.setCode, card.number, card.rarity, card.typeLine].filter(Boolean).join(' • ') || 'No metadata yet'}</div>
                    </div>
                  </div>
                  <div className="socials-actions" style={{ gap: 8 }}>
                    <input
                      className="search-input"
                      style={{ width: 72 }}
                      value={String(card.quantity || 1)}
                      onChange={(event) => changeQuantity(card._id, Math.max(1, Number(event.target.value) || 1))}
                    />
                    <button className="btn-cancel" onClick={() => removeCard(card._id)}>Remove</button>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ marginTop: 16, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10 }}>
                <div style={{ fontWeight: 700, marginBottom: 8 }}>Export / Import</div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <button className="add-btn" onClick={() => exportDeck('json')}>Export JSON</button>
                  <button className="add-btn" onClick={() => exportDeck('text')}>Export Text</button>
                </div>
                <textarea className="search-input" style={{ minHeight: 90, width: '100%' }} placeholder="Paste JSON deck export" value={importJson} onChange={(event) => setImportJson(event.target.value)} />
                <button className="add-btn" style={{ marginTop: 8 }} onClick={() => importDeck('json')} disabled={!String(importJson || '').trim()}>Import JSON</button>
                <textarea className="search-input" style={{ minHeight: 90, width: '100%', marginTop: 8 }} placeholder="Paste text list (e.g. 4 Nami [op01-016])" value={importText} onChange={(event) => setImportText(event.target.value)} />
                <button className="add-btn" style={{ marginTop: 8 }} onClick={() => importDeck('text')} disabled={!String(importText || '').trim()}>Import Text</button>
              </div>

              <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10 }}>
                <div style={{ fontWeight: 700, marginBottom: 8 }}>Shareable Deck Link</div>
                <button className="add-btn" onClick={createShareLink}>Create + Copy Share Link</button>
                <div style={{ borderTop: '1px solid var(--border)', margin: '10px 0' }} />
                <div style={{ color: 'var(--text3)', fontSize: 13, marginBottom: 8 }}>Load a shared deck by code:</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="search-input" value={shareCodeInput} onChange={(event) => setShareCodeInput(event.target.value)} placeholder="Share code" />
                  <button className="add-btn" onClick={loadSharedDeck}>Load</button>
                </div>
                {sharedDeck?.deck && (
                  <div style={{ marginTop: 10, color: 'var(--text2)', fontSize: 13 }}>
                    <div style={{ fontWeight: 700 }}>{sharedDeck.deck.name}</div>
                    <div>{sharedDeck.deck.game} • {sharedDeck.deck.format || 'Standard'}</div>
                    <div>{(sharedDeck.deck.cards || []).length} unique cards</div>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
