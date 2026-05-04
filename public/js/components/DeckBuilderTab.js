function DeckBuilderTab({ showToast }) {
  const { useEffect, useMemo, useState } = React;
  const [decks, setDecks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newDeckName, setNewDeckName] = useState('');
  const [selectedDeckId, setSelectedDeckId] = useState('');
  const [addCard, setAddCard] = useState({ name: '', apiId: '', quantity: '1' });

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

  async function createDeck() {
    const name = String(newDeckName || '').trim();
    if (!name) return;
    setCreating(true);
    try {
      const created = await API.createDeck({ name, game: 'One Piece' });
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

  async function addCardToDeck() {
    if (!selectedDeck) return;
    const payload = {
      name: String(addCard.name || '').trim(),
      apiId: String(addCard.apiId || '').trim(),
      quantity: Math.max(1, Number(addCard.quantity) || 1),
    };

    if (!payload.name && !payload.apiId) {
      showToast && showToast('Enter card name or apiId first.', true);
      return;
    }

    try {
      const updated = await API.addDeckCard(selectedDeck._id, payload);
      setDecks((prev) => prev.map((deck) => String(deck._id || '') === String(updated._id || '') ? updated : deck));
      setAddCard({ name: '', apiId: '', quantity: '1' });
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

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16 }}>
      <section className="panel">
        <h3 style={{ marginTop: 0 }}>Deck Builder</h3>
        <p style={{ color: 'var(--text3)', marginTop: 0 }}>Phase 1 foundation: create decks and manage card entries.</p>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <input
            className="search-input"
            placeholder="New deck name"
            value={newDeckName}
            onChange={(event) => setNewDeckName(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') createDeck(); }}
          />
          <button className="add-btn" onClick={createDeck} disabled={creating || !String(newDeckName || '').trim()}>
            {creating ? 'Adding…' : 'Add'}
          </button>
        </div>

        {loading ? <div className="loading-ring" /> : (
          <div className="socials-list">
            {decks.length === 0 && (
              <div style={{ color: 'var(--text3)', fontSize: 13 }}>No decks yet.</div>
            )}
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
                      <div className="socials-sub">{deck.game || 'Unknown game'} • {(deck.cards || []).length} unique cards</div>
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
          <div style={{ color: 'var(--text3)' }}>Pick a deck to start adding cards.</div>
        ) : (
          <>
            <h3 style={{ marginTop: 0 }}>{selectedDeck.name}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 100px 90px', gap: 8, marginBottom: 12 }}>
              <input
                className="search-input"
                placeholder="Card name"
                value={addCard.name}
                onChange={(event) => setAddCard((prev) => ({ ...prev, name: event.target.value }))}
              />
              <input
                className="search-input"
                placeholder="apiId (optional)"
                value={addCard.apiId}
                onChange={(event) => setAddCard((prev) => ({ ...prev, apiId: event.target.value }))}
              />
              <input
                className="search-input"
                placeholder="Qty"
                value={addCard.quantity}
                onChange={(event) => setAddCard((prev) => ({ ...prev, quantity: event.target.value }))}
              />
              <button className="add-btn" onClick={addCardToDeck}>Add card</button>
            </div>

            <div className="socials-list">
              {(selectedDeck.cards || []).length === 0 && (
                <div style={{ color: 'var(--text3)', fontSize: 13 }}>No cards in this deck yet.</div>
              )}

              {(selectedDeck.cards || []).map((card) => (
                <div key={card._id} className="socials-row">
                  <div className="socials-user">
                    <div>
                      <div className="socials-name">{card.name || card.apiId || 'Unnamed card'}</div>
                      <div className="socials-sub">{[card.setCode, card.number, card.rarity].filter(Boolean).join(' • ') || 'No metadata yet'}</div>
                    </div>
                  </div>
                  <div className="socials-actions" style={{ gap: 8 }}>
                    <input
                      className="search-input"
                      style={{ width: 72 }}
                      value={String(card.quantity || 1)}
                      onChange={(event) => {
                        const nextQty = Math.max(1, Number(event.target.value) || 1);
                        changeQuantity(card._id, nextQty);
                      }}
                    />
                    <button className="btn-cancel" onClick={() => removeCard(card._id)}>Remove</button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
