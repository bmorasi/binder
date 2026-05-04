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
  const [searchResults, setSearchResults] = useState([]);
  const [availableCards, setAvailableCards] = useState([]);
  const [loadingAvailableCards, setLoadingAvailableCards] = useState(false);
  const [availableSetLabel, setAvailableSetLabel] = useState('');
  const [addQuantity, setAddQuantity] = useState('1');
  const [importText, setImportText] = useState('');
  const [importJson, setImportJson] = useState('');
  const [shareCodeInput, setShareCodeInput] = useState('');
  const [sharedDeck, setSharedDeck] = useState(null);
  const [sharedCopying, setSharedCopying] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [detailCard, setDetailCard] = useState(null);
  const [detailEnriched, setDetailEnriched] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [stage, setStage] = useState('selector'); // 'selector' | 'builder'

  const KNOWN_FORMATS_BY_GAME = {
    'One Piece': ['Standard', 'CUSTOM'],
    'Pokémon': ['Standard', 'CUSTOM'],
    MTG: ['Standard', 'Commander', 'CUSTOM'],
    Lorcana: ['Standard', 'CUSTOM'],
    Riftbound: ['Standard', 'CUSTOM'],
  };

  function getKnownFormatsForGame(game) {
    const normalizedGame = String(game || '').trim();
    return KNOWN_FORMATS_BY_GAME[normalizedGame] || ['Standard', 'CUSTOM'];
  }

  const createDeckFormatOptions = useMemo(() => getKnownFormatsForGame(newDeckGame), [newDeckGame]);
  const selectedDeck = useMemo(
    () => decks.find((deck) => String(deck._id || '') === String(selectedDeckId || '')) || null,
    [decks, selectedDeckId]
  );
  const selectedDeckFormatOptions = useMemo(() => getKnownFormatsForGame(selectedDeck?.game), [selectedDeck?.game]);
  const selectedDeckFormatValue = useMemo(() => {
    const currentFormat = String(selectedDeck?.format || 'Standard').trim() || 'Standard';
    return selectedDeckFormatOptions.includes(currentFormat) ? currentFormat : 'CUSTOM';
  }, [selectedDeck?.format, selectedDeckFormatOptions]);

  const classifyCardType = (card) => {
    const typeText = String(card.typeLine || '').toLowerCase();
    const rarityText = String(card.rarity || '').toLowerCase();
    if (typeText.includes("leader")) return "leader";
    if (typeText.includes("don") || rarityText.includes("don")) return "don";
    return "main";
  };

  const groupedDeckCards = useMemo(() => {
    const groups = { main: [], leader: [], don: [] };
    (selectedDeck?.cards || []).forEach((card) => {
      const type = classifyCardType(card);
      if (groups[type]) groups[type].push(card);
    });
    return groups;
  }, [selectedDeck?.cards]);

  async function loadDecks() {
    setLoading(true);
    try {
      const rows = await API.getDecks();
      const list = Array.isArray(rows) ? rows : [];
      setDecks(list);
      if (!selectedDeckId && list.length) setSelectedDeckId(String(list[0]._id || ''));
      if (selectedDeckId && !list.some((deck) => String(deck._id || '') === String(selectedDeckId))) {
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
    if (stage === 'builder' && !loading && !selectedDeck) {
      setStage('selector');
    }
  }, [stage, loading, selectedDeck]);

  useEffect(() => {
    const game = String(selectedDeck?.game || '').trim();
    if (!selectedDeck || !game) {
      setAvailableCards([]);
      setAvailableSetLabel('');
      return;
    }

    let cancelled = false;
    (async () => {
      setLoadingAvailableCards(true);
      try {
        const sets = await API.getSets(game, 'EN', 'newest', '');
        const list = Array.isArray(sets) ? sets : [];
        if (!list.length) {
          if (!cancelled) { setAvailableCards([]); setAvailableSetLabel(''); }
          return;
        }

        const allCards = [];
        const settled = await Promise.allSettled(
          list
            .filter((set) => String(set?.setCode || set?.code || set?.id || '').trim())
            .map(async (set) => {
              const setCode = String(set?.setCode || set?.code || set?.id || '').trim();
              const setName = String(set?.name || set?.setName || '').trim();
              const cards = await API.getSetCards(game, setCode, 'EN', setName);
              return Array.isArray(cards) ? cards : [];
            })
        );
        for (const result of settled) {
          if (result.status === 'fulfilled') allCards.push(...result.value);
        }

        if (!cancelled) {
          setAvailableCards(allCards);
          setAvailableSetLabel(`All ${game} cards`);
        }
      } catch {
        if (!cancelled) { setAvailableCards([]); setAvailableSetLabel(''); }
      } finally {
        if (!cancelled) setLoadingAvailableCards(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedDeckId, selectedDeck?.game]);

  async function openCardDetail(card) {
    setDetailCard(card);
    setDetailEnriched(null);

    const game = String(selectedDeck?.game || card.game || 'One Piece').trim();
    const query = [card.setCode || card.set, card.number].filter(Boolean).join(' ').trim()
      || [card.name, card.setCode || card.set].filter(Boolean).join(' ').trim();
    if (!query) return;

    setDetailLoading(true);
    try {
      const results = await API.searchCards(query, game, false, {}, 8, 0, 'EN');
      const rows = Array.isArray(results) ? results : [];
      const apiId = String(card.apiId || card.cardId || '').toLowerCase();
      const cardName = String(card.name || '').toLowerCase();
      const cardNumber = String(card.number || '').toLowerCase();
      const match = rows.find((r) => {
        const rApiId = String(r.apiId || '').toLowerCase();
        const rName = String(r.name || '').toLowerCase();
        const rNumber = String(r.number || '').toLowerCase();
        if (apiId && rApiId && (apiId === rApiId || apiId === rApiId.split('@')[0])) return true;
        if (cardNumber && rNumber && cardNumber === rNumber) return true;
        return cardName && rName && cardName === rName;
      });
      setDetailEnriched(match || rows[0] || null);
    } catch {
      setDetailEnriched(null);
    } finally {
      setDetailLoading(false);
    }
  }

  async function createDeck() {
    const name = String(newDeckName || '').trim();
    if (!name) return;
    setCreating(true);
    try {
      const created = await API.createDeck({ name, game: newDeckGame, format: newDeckFormat });
      setNewDeckName('');
      setDecks((prev) => [created, ...prev]);
      setSelectedDeckId(String(created?._id || ''));
      setStage('builder');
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

  async function addCardToDeck(card, quantityOverride = null) {
    if (!selectedDeck) return;
    try {
      const quantity = quantityOverride == null ? Math.max(1, Number(addQuantity) || 1) : Math.max(1, Number(quantityOverride) || 1);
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
        quantity,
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
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullLink);
      } else {
        const input = document.createElement('input');
        input.value = fullLink;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        input.remove();
      }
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
      setStage('shared-preview');
    } catch (err) {
      setSharedDeck(null);
      showToast && showToast(err?.message || 'Could not load shared deck.', true);
    }
  }

  async function copySharedDeck() {
    if (!sharedDeck?.deck) return;
    const src = sharedDeck.deck;
    setSharedCopying(true);
    try {
      const created = await API.createDeck({
        name: `${src.name || 'Shared Deck'} (copy)`,
        game: src.game || 'One Piece',
        format: src.format || 'Standard',
      });
      const deckId = String(created._id);
      for (const card of (src.cards || [])) {
        await API.addDeckCard(deckId, {
          apiId: card.apiId || '',
          cardId: card.cardId || '',
          name: card.name || '',
          set: card.set || '',
          setCode: card.setCode || '',
          number: card.number || '',
          rarity: card.rarity || '',
          typeLine: card.typeLine || '',
          imageUrl: card.imageUrl || '',
          quantity: card.quantity || 1,
        });
      }
      await loadDecks();
      setSelectedDeckId(deckId);
      setSharedDeck(null);
      setShareCodeInput('');
      setStage('builder');
      showToast && showToast('Deck copied!');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not copy deck.', true);
    } finally {
      setSharedCopying(false);
    }
  }

  function renderCardTile(card, index, quantityOverride = 1) {
    const key = `${card.apiId || card.cardId || card.name || 'card'}-${index}`;
    const meta = [card.setCode || card.set, card.number, card.rarity, card.typeLine].filter(Boolean).join(' • ');
    return (
      <div key={key} className="card-item deckbuilder-card-item card-clickable" onClick={() => openCardDetail(card)}>
        <div className="card-img-wrap">
          {card.imageUrl ? (
            <img src={card.imageUrl} alt={card.name || 'Card image'} loading="lazy" />
          ) : (
            <div className="card-img-placeholder">
              <div className="ph-icon">🃏</div>
              <div className="ph-no-image">No image</div>
            </div>
          )}
          {card.rarity && <span className="rarity-ribbon rarity-default">{card.rarity}</span>}
        </div>
        <div className="card-body">
          <div className="card-name">{card.name || 'Unnamed card'}</div>
          <div className="card-set">{meta || 'No metadata available'}</div>
          <div className="search-action-row">
            <button
              className="add-btn deckbuilder-add-btn"
              onClick={(event) => { event.stopPropagation(); addCardToDeck(card, quantityOverride); }}
            >Add to deck</button>
          </div>
        </div>
      </div>
    );
  }

  const q = String(searchQuery || '').trim().toLowerCase();
  const filteredCards = q.length >= 1
    ? availableCards.filter((card) => {
        return (
          String(card.name || '').toLowerCase().includes(q) ||
          String(card.setCode || card.set || '').toLowerCase().includes(q) ||
          String(card.number || '').toLowerCase().includes(q) ||
          String(card.typeLine || '').toLowerCase().includes(q) ||
          String(card.rarity || '').toLowerCase().includes(q)
        );
      })
    : availableCards;

  const validation = selectedDeck?.validation || null;
  const rules = validation?.rules || null;
  const stats = validation?.stats || null;
  const builderIsLegal = !validation?.issues?.length;

  function renderDetailModal(canAddToDeck = false) {
    if (!detailCard) return null;

    const d = detailEnriched || detailCard;
    const imageUrl = String(d.imageUrl || detailCard.imageUrl || '').trim();
    const name = String(d.name || detailCard.name || 'Unknown card').trim();
    const typeLine = String(d.typeLine || detailCard.typeLine || '').trim();
    const rarity = String(d.rarity || detailCard.rarity || '').trim();
    const setCode = String(d.setCode || d.set || detailCard.setCode || detailCard.set || '').trim();
    const number = String(d.number || detailCard.number || '').trim();
    const description = String(d.description || d.effect || d.text || '').trim();
    const power = String(d.power || d.hp || '').trim();
    const color = String(d.color || d.colors?.join(', ') || '').trim();
    const artist = String(d.artist || '').trim();

    return (
      <div className="overlay" onClick={(event) => event.target === event.currentTarget && setDetailCard(null)}>
        <div className="modal deckbuilder-detail-modal">
          <div className="deckbuilder-detail-header">
            <h2 style={{ margin: 0 }}>{name}</h2>
            <button className="btn-close-sticky" onClick={() => setDetailCard(null)}>×</button>
          </div>

          <div className="deckbuilder-detail-body">
            <div className="deckbuilder-detail-image-col">
              {imageUrl ? (
                <img src={imageUrl} alt={name} className="deckbuilder-detail-img" />
              ) : (
                <div className="deckbuilder-detail-img-placeholder">
                  {detailLoading ? <div className="loading-ring" style={{ margin: 0 }} /> : '🃏'}
                </div>
              )}
              {detailLoading && !imageUrl && (
                <div style={{ textAlign: 'center', marginTop: 8, fontSize: 11, color: 'var(--text3)' }}>Loading details…</div>
              )}
            </div>

            <div className="deckbuilder-detail-info-col">
              {typeLine && (
                <div className="card-details-row">
                  <div className="card-details-label">Type</div>
                  <div className="card-details-value">{typeLine}</div>
                </div>
              )}
              {rarity && (
                <div className="card-details-row">
                  <div className="card-details-label">Rarity</div>
                  <div className="card-details-value">{rarity}</div>
                </div>
              )}
              {(setCode || number) && (
                <div className="card-details-row">
                  <div className="card-details-label">Set / Number</div>
                  <div className="card-details-value">{[setCode, number].filter(Boolean).join(' · ')}</div>
                </div>
              )}
              {power && (
                <div className="card-details-row">
                  <div className="card-details-label">{d.hp ? 'HP' : 'Power'}</div>
                  <div className="card-details-value">{power}</div>
                </div>
              )}
              {color && (
                <div className="card-details-row">
                  <div className="card-details-label">Color</div>
                  <div className="card-details-value">{color}</div>
                </div>
              )}
              {description && (
                <div className="card-details-row" style={{ gridColumn: 'span 2' }}>
                  <div className="card-details-label">Effect / Text</div>
                  <div className="card-details-value" style={{ fontSize: 12, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{description}</div>
                </div>
              )}
              {artist && (
                <div className="card-details-row">
                  <div className="card-details-label">Artist</div>
                  <div className="card-details-value">{artist}</div>
                </div>
              )}
              {detailLoading && !detailEnriched && (
                <div style={{ fontSize: 12, color: 'var(--text3)', fontStyle: 'italic' }}>Fetching card details…</div>
              )}
            </div>
          </div>

          <div className="modal-actions">
            <button className="btn-cancel" onClick={() => setDetailCard(null)}>Close</button>
            {canAddToDeck && selectedDeck && (
              <button
                className="add-btn"
                onClick={() => { addCardToDeck(detailCard, 1); setDetailCard(null); }}
              >Add to deck</button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── SHARED DECK PREVIEW STAGE ────────────────────────────────────────
  if (stage === 'shared-preview' && sharedDeck?.deck) {
    const sd = sharedDeck.deck;
    return (
      <div>
        <div className="panel deckbuilder-builder-header">
          <button className="btn-cancel" onClick={() => { setStage('selector'); setSharedDeck(null); setShareCodeInput(''); }} style={{ whiteSpace: 'nowrap' }}>← Back</button>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 18 }}>{sd.name || 'Shared Deck'}</div>
            <div style={{ color: 'var(--text3)', fontSize: 13, marginTop: 2 }}>{sd.game} • {sd.format || 'Standard'} • {(sd.cards || []).length} cards • Not saved yet</div>
          </div>
          <button className="add-btn" onClick={copySharedDeck} disabled={sharedCopying}>
            {sharedCopying ? 'Saving…' : 'Save a copy'}
          </button>
        </div>

        <div className="panel" style={{ marginTop: 12 }}>
          <div className="deckbuilder-section-header" style={{ marginBottom: 12 }}>
            <h4 style={{ margin: 0 }}>Cards</h4>
            <span>{(sd.cards || []).length} unique cards</span>
          </div>
          <div className="socials-list">
            {(sd.cards || []).length === 0 && <div className="deckbuilder-empty">No cards in this deck.</div>}
            {(sd.cards || []).map((card, idx) => (
              <div key={card._id || idx} className="socials-row deckbuilder-deck-row">
                <button
                  type="button"
                  className="socials-user deckbuilder-deck-row-btn"
                  onClick={() => openCardDetail(card)}
                  title="View card details"
                >
                  <div className="deckbuilder-row-thumb">
                    {card.imageUrl
                      ? <img src={card.imageUrl} alt={card.name || 'Card'} loading="lazy" />
                      : <span>🃏</span>}
                  </div>
                  <div style={{ flex: 1, textAlign: 'left' }}>
                    <div className="socials-name">{card.name || card.apiId || 'Unnamed card'}</div>
                    <div className="socials-sub">{[card.setCode, card.number, card.rarity, card.typeLine].filter(Boolean).join(' • ') || 'No metadata'}</div>
                  </div>
                </button>
                <div style={{ color: 'var(--text2)', fontWeight: 600, fontSize: 14, minWidth: 28, textAlign: 'right' }}>×{card.quantity || 1}</div>
              </div>
            ))}
          </div>
        </div>

        {renderDetailModal(false)}
      </div>
    );
  }

  // ── SELECTOR STAGE ──────────────────────────────────────────────────
  if (stage === 'selector') {
    return (
      <div className="panel deckbuilder-selector">
        <h3 style={{ marginTop: 0 }}>Deck Builder</h3>
        <p style={{ color: 'var(--text3)', marginTop: 0, marginBottom: 20 }}>Create or select a deck to start building.</p>

        <div className="deckbuilder-selector-top">
          <div className="deckbuilder-selector-col">
            <div className="deckbuilder-section">
              <div className="deckbuilder-section-header"><h4>Create Deck</h4></div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <input className="search-input" placeholder="Deck name" value={newDeckName} onChange={(event) => setNewDeckName(event.target.value)} />
                <select
                  className="search-input"
                  value={newDeckGame}
                  onChange={(event) => {
                    const nextGame = event.target.value;
                    setNewDeckGame(nextGame);
                    setNewDeckFormat(getKnownFormatsForGame(nextGame)[0] || 'Standard');
                  }}
                >
                  <option>One Piece</option>
                  <option>Pokémon</option>
                  <option>MTG</option>
                  <option>Lorcana</option>
                  <option>Riftbound</option>
                </select>
                <select className="search-input" value={createDeckFormatOptions.includes(newDeckFormat) ? newDeckFormat : 'CUSTOM'} onChange={(event) => setNewDeckFormat(event.target.value)}>
                  {createDeckFormatOptions.map((formatOption) => (
                    <option key={formatOption} value={formatOption}>{formatOption}</option>
                  ))}
                </select>
                <button className="add-btn" onClick={createDeck} disabled={creating || !String(newDeckName || '').trim()}>
                  {creating ? 'Creating…' : 'Create Deck'}
                </button>
              </div>
            </div>

            <div className="deckbuilder-section" style={{ marginTop: 12 }}>
              <div className="deckbuilder-section-header"><h4>View Shared Deck</h4></div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="search-input" value={shareCodeInput} onChange={(event) => setShareCodeInput(event.target.value)} placeholder="Share code" />
                <button className="add-btn" onClick={loadSharedDeck}>Load</button>
              </div>
            </div>
          </div>

          <div className="deckbuilder-selector-col">
            <div className="deckbuilder-section">
              <div className="deckbuilder-section-header">
                <h4>My Decks</h4>
                <span>{decks.length} deck{decks.length !== 1 ? 's' : ''}</span>
              </div>
              {loading ? <div className="loading-ring" style={{ marginTop: 8 }} /> : (
                <div className="socials-list" style={{ marginTop: 8 }}>
                  {decks.length === 0 && (
                    <div style={{ color: 'var(--text3)', fontSize: 13 }}>No decks yet. Create one to get started.</div>
                  )}
                  {decks.map((deck) => (
                    <div key={deck._id} className="socials-row">
                      <div style={{ flex: 1 }}>
                        <div className="socials-name" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span>{deck.name || 'Untitled deck'}</span>
                          <span className={`deckbuilder-status-pill ${deck.validation?.issues?.length ? 'deckbuilder-status-warn' : 'deckbuilder-status-ok'}`}>
                            {deck.validation?.issues?.length ? 'Needs fixes' : 'Legal'}
                          </span>
                        </div>
                        <div className="socials-sub">{deck.game || 'Unknown'} • {deck.format || 'Standard'} • {deck.validation?.stats?.totalCopies || 0} cards</div>
                      </div>
                      <div className="socials-actions">
                        <button
                          className="add-btn"
                          onClick={() => { setSelectedDeckId(String(deck._id || '')); setStage('builder'); }}
                        >Edit Deck</button>
                        <button className="btn-cancel" onClick={() => removeDeck(deck._id)}>Delete</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── BUILDER STAGE ───────────────────────────────────────────────────
  return (
    <div>
      <div className="panel deckbuilder-builder-header">
        <button className="btn-cancel" onClick={() => setStage('selector')} style={{ whiteSpace: 'nowrap' }}>← Decks</button>
        <div style={{ flex: 1, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong>{selectedDeck?.name || 'Untitled deck'}</strong>
            <span className={`deckbuilder-status-pill ${builderIsLegal ? 'deckbuilder-status-ok' : 'deckbuilder-status-warn'}`}>
              {builderIsLegal ? 'Legal' : 'Needs fixes'}
            </span>
          </div>
          <div className="deckbuilder-header-fields">
            <input className="search-input" value={selectedDeck?.name || ''} onChange={(event) => patchDeck({ name: event.target.value })} />
            <select
              className="search-input"
              value={selectedDeck?.game || ''}
              onChange={(event) => {
                const nextGame = event.target.value;
                patchDeck({ game: nextGame, format: getKnownFormatsForGame(nextGame)[0] || 'Standard' });
              }}
            >
              <option>One Piece</option>
              <option>Pokémon</option>
              <option>MTG</option>
              <option>Lorcana</option>
              <option>Riftbound</option>
            </select>
            <select className="search-input" value={selectedDeckFormatValue} onChange={(event) => patchDeck({ format: event.target.value })}>
              {selectedDeckFormatOptions.map((formatOption) => (
                <option key={formatOption} value={formatOption}>{formatOption}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="deckbuilder-header-actions">
          <button className="share-btn" onClick={() => setTransferModalOpen(true)}>Import / Export</button>
          <button className="share-btn" onClick={() => setShareModalOpen(true)}>Share Deck</button>
        </div>
      </div>

      <div className="deckbuilder-layout" style={{ marginTop: 12 }}>
        <section className="panel deckbuilder-sidebar">
          <div className="deckbuilder-rules-card">
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Deck Rules</div>
            {rules && (
              <>
                {rules.description && (
                  <div style={{ color: 'var(--text2)', fontSize: 12, marginBottom: 8, fontStyle: 'italic', lineHeight: 1.4 }}>
                    {rules.description}
                  </div>
                )}
                <div style={{ color: 'var(--text2)', fontSize: 13 }}>
                  {rules.game} {rules.format} • Main {rules.mainDeckMin}{rules.mainDeckMin !== rules.mainDeckMax ? `–${rules.mainDeckMax}` : ''} • Per-card {rules.perCardMax === Infinity ? '∞' : rules.perCardMax}
                  {rules.allowLeader && (
                    <>
                      {' • Leader '}
                      {rules.leaderMin}
                      {rules.leaderMin !== rules.leaderMax && `–${rules.leaderMax}`}
                    </>
                  )}
                  {rules.allowDon && (
                    <>
                      {' • DON '}
                      {rules.donMin}
                      {rules.donMin !== rules.donMax && `–${rules.donMax}`}
                    </>
                  )}
                </div>
              </>
            )}
            {stats && (
              <div style={{ marginTop: 8, color: 'var(--text2)', fontSize: 13 }}>
                Main: {stats.mainDeckCount}
                {rules.allowLeader && ` • Leader: ${stats.leaderCount}`}
                {rules.allowDon && ` • DON: ${stats.donCount}`}
                {' • Total: '}
                {stats.totalCopies}
              </div>
            )}
            {validation?.issues?.length > 0 && (
              <ul style={{ marginTop: 8, marginBottom: 0, color: 'var(--issue-red, #ff5252)', fontSize: 13 }}>
                {validation.issues.map((issue, index) => <li key={`${issue}-${index}`}>{issue}</li>)}
              </ul>
            )}
            {validation?.isValid && stats && (
              <div style={{ marginTop: 8, color: 'var(--success-green, #4caf50)', fontSize: 13, fontWeight: 600 }}>
                ✓ Deck is legal
              </div>
            )}
          </div>

          <div className="deckbuilder-section" style={{ marginTop: 12 }}>
            <div className="deckbuilder-section-header">
              <h4>Deck List</h4>
              <span>{(selectedDeck?.cards || []).length} unique cards</span>
            </div>
            <div className="socials-list" style={{ marginTop: 8 }}>
              {(selectedDeck?.cards || []).length === 0 && <div className="deckbuilder-empty">No cards in deck yet.</div>}

              {/* Leader Section */}
              {groupedDeckCards.leader.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ paddingLeft: 10, marginBottom: 8, borderLeft: "3px solid var(--gold2)", fontSize: 12, fontWeight: 600, color: "var(--gold2)", textTransform: "uppercase" }}>
                    Leader ({groupedDeckCards.leader.length})
                  </div>
                  {groupedDeckCards.leader.map((card) => (
                    <div key={card._id} className="socials-row deckbuilder-deck-row">
                      <button
                        type="button"
                        className="socials-user deckbuilder-deck-row-btn"
                        onClick={() => openCardDetail(card)}
                        title="View card details"
                      >
                        <div className="deckbuilder-row-thumb">
                          {card.imageUrl ? <img src={card.imageUrl} alt={card.name || 'Deck card'} loading="lazy" /> : <span>🃏</span>}
                        </div>
                        <div style={{ textAlign: 'left' }}>
                          <div className="socials-name">{card.name || card.apiId || 'Unnamed card'}</div>
                          <div className="socials-sub">{[card.setCode, card.number, card.rarity, card.typeLine].filter(Boolean).join(' • ') || 'No metadata yet'}</div>
                        </div>
                      </button>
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
              )}

              {/* DON Section (One Piece only) */}
              {groupedDeckCards.don.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ paddingLeft: 10, marginBottom: 8, borderLeft: "3px solid var(--gold2)", fontSize: 12, fontWeight: 600, color: "var(--gold2)", textTransform: "uppercase" }}>
                    DON ({groupedDeckCards.don.length})
                  </div>
                  {groupedDeckCards.don.map((card) => (
                    <div key={card._id} className="socials-row deckbuilder-deck-row">
                      <button
                        type="button"
                        className="socials-user deckbuilder-deck-row-btn"
                        onClick={() => openCardDetail(card)}
                        title="View card details"
                      >
                        <div className="deckbuilder-row-thumb">
                          {card.imageUrl ? <img src={card.imageUrl} alt={card.name || 'Deck card'} loading="lazy" /> : <span>🃏</span>}
                        </div>
                        <div style={{ textAlign: 'left' }}>
                          <div className="socials-name">{card.name || card.apiId || 'Unnamed card'}</div>
                          <div className="socials-sub">{[card.setCode, card.number, card.rarity, card.typeLine].filter(Boolean).join(' • ') || 'No metadata yet'}</div>
                        </div>
                      </button>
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
              )}

              {/* Main Deck Section */}
              {groupedDeckCards.main.length > 0 && (
                <div>
                  <div style={{ paddingLeft: 10, marginBottom: 8, borderLeft: "3px solid var(--text2)", fontSize: 12, fontWeight: 600, color: "var(--text2)", textTransform: "uppercase" }}>
                    Main ({groupedDeckCards.main.length})
                  </div>
                  {groupedDeckCards.main.map((card) => (
                    <div key={card._id} className="socials-row deckbuilder-deck-row">
                      <button
                        type="button"
                        className="socials-user deckbuilder-deck-row-btn"
                        onClick={() => openCardDetail(card)}
                        title="View card details"
                      >
                        <div className="deckbuilder-row-thumb">
                          {card.imageUrl ? <img src={card.imageUrl} alt={card.name || 'Deck card'} loading="lazy" /> : <span>🃏</span>}
                        </div>
                        <div style={{ textAlign: 'left' }}>
                          <div className="socials-name">{card.name || card.apiId || 'Unnamed card'}</div>
                          <div className="socials-sub">{[card.setCode, card.number, card.rarity, card.typeLine].filter(Boolean).join(' • ') || 'No metadata yet'}</div>
                        </div>
                      </button>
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
              )}
            </div>
          </div>
        </section>

        <section className="panel deckbuilder-main">
          <div className="deckbuilder-section">
            <div className="deckbuilder-section-header">
              <h4>Available Cards</h4>
              <span>
                {loadingAvailableCards
                  ? `Loading ${selectedDeck?.game} cards…`
                  : `${availableSetLabel || selectedDeck?.game}${q.length >= 1 ? ` — ${filteredCards.length} result${filteredCards.length !== 1 ? 's' : ''}` : ` (${availableCards.length})`}`
                }
              </span>
            </div>
            <input
              className="search-input"
              placeholder={`Filter ${selectedDeck?.game} cards…`}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              style={{ marginBottom: 10 }}
            />
            {loadingAvailableCards && <div className="loading-ring" style={{ marginTop: 8 }} />}
            {!loadingAvailableCards && filteredCards.length > 0 && (
              <div className="card-grid deckbuilder-card-grid">
                {filteredCards.map((card, index) => renderCardTile(card, index, 1))}
              </div>
            )}
            {!loadingAvailableCards && availableCards.length > 0 && filteredCards.length === 0 && (
              <div className="deckbuilder-empty">No cards match that filter.</div>
            )}
            {!loadingAvailableCards && availableCards.length === 0 && (
              <div className="deckbuilder-empty">Could not load cards for this game yet.</div>
            )}
          </div>
        </section>
      </div>

      {renderDetailModal(true)}

      {transferModalOpen && (
        <div className="overlay" onClick={(event) => event.target === event.currentTarget && setTransferModalOpen(false)}>
          <div className="modal" style={{ maxWidth: 640 }}>
            <h2>Import / Export Deck</h2>
            <div className="deckbuilder-modal-grid">
              <section className="deckbuilder-modal-card">
                <div className="deckbuilder-modal-title">Export</div>
                <p className="deckbuilder-modal-copy">Download your active deck as JSON or plain text.</p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="add-btn" onClick={() => exportDeck('json')} disabled={!selectedDeck}>Export JSON</button>
                  <button className="add-btn" onClick={() => exportDeck('text')} disabled={!selectedDeck}>Export Text</button>
                </div>
              </section>
              <section className="deckbuilder-modal-card">
                <div className="deckbuilder-modal-title">Import</div>
                <p className="deckbuilder-modal-copy">Paste exported deck content and import it as a new deck.</p>
                <textarea className="search-input" style={{ minHeight: 90, width: '100%' }} placeholder="Paste JSON deck export" value={importJson} onChange={(event) => setImportJson(event.target.value)} />
                <button className="add-btn" style={{ marginTop: 8 }} onClick={() => importDeck('json')} disabled={!String(importJson || '').trim()}>Import JSON</button>
                <textarea className="search-input" style={{ minHeight: 90, width: '100%', marginTop: 8 }} placeholder="Paste text list (e.g. 4 Nami [op01-016])" value={importText} onChange={(event) => setImportText(event.target.value)} />
                <button className="add-btn" style={{ marginTop: 8 }} onClick={() => importDeck('text')} disabled={!String(importText || '').trim()}>Import Text</button>
              </section>
            </div>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setTransferModalOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {shareModalOpen && (
        <div className="overlay" onClick={(event) => event.target === event.currentTarget && setShareModalOpen(false)}>
          <div className="modal" style={{ maxWidth: 560 }}>
            <h2>Share Deck</h2>
            <div className="deckbuilder-modal-card">
              <div className="deckbuilder-modal-title">Create Shareable Link</div>
              <p className="deckbuilder-modal-copy">Generate a share link for the selected deck and copy it to clipboard.</p>
              <button className="add-btn" onClick={createShareLink} disabled={!selectedDeck}>Create + Copy Link</button>
            </div>

            <div className="deckbuilder-modal-card" style={{ marginTop: 10 }}>
              <div className="deckbuilder-modal-title">Load Shared Deck</div>
              <p className="deckbuilder-modal-copy">Paste a share code to preview a shared deck snapshot.</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="search-input" value={shareCodeInput} onChange={(event) => setShareCodeInput(event.target.value)} placeholder="Share code" />
                <button className="add-btn" onClick={() => { setShareModalOpen(false); loadSharedDeck(); }}>Load</button>
              </div>
            </div>

            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setShareModalOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
