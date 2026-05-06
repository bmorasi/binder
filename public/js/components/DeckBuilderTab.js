function DeckBuilderTab({ showToast, lists = [], addCardToList, createList }) {
  const { useEffect, useMemo, useRef, useState } = React;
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
  const [importMode, setImportMode] = useState('new'); // 'new' | 'add' | 'replace'
  const [exportToListId, setExportToListId] = useState('');
  const [exportingToList, setExportingToList] = useState(false);
  const [shareCodeInput, setShareCodeInput] = useState('');
  const [sharedDeck, setSharedDeck] = useState(null);
  const [sharedCopying, setSharedCopying] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [deleteDeckTarget, setDeleteDeckTarget] = useState(null); // { id, name }
  const [addToListTarget, setAddToListTarget] = useState(null); // { deck }
  const [addToListId, setAddToListId] = useState('');
  const [addToListBusy, setAddToListBusy] = useState(false);
  const [newListInput, setNewListInput] = useState('');
  const [newListCreating, setNewListCreating] = useState(false);
  const CREATE_NEW_LIST_VALUE = '__create_new_list__';
  const [deckEditModalOpen, setDeckEditModalOpen] = useState(false);
  const [editDeckName, setEditDeckName] = useState('');
  const deckNameDebounceRef = useRef(null);
  const [detailCard, setDetailCard] = useState(null);
  const [detailEnriched, setDetailEnriched] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [draggingCardId, setDraggingCardId] = useState('');
  const [dragOverSectionKey, setDragOverSectionKey] = useState('');
  const [showNeedHints, setShowNeedHints] = useState(false);
  const [ownedCards, setOwnedCards] = useState([]);
  const [ownedCardsLoading, setOwnedCardsLoading] = useState(false);
  const [builderEditorTab, setBuilderEditorTab] = useState('deck'); // 'deck' | 'add' | 'stats'
  const [deckBrowserTab, setDeckBrowserTab] = useState('mine'); // 'mine' | 'browse'
  const [deckBrowserAction, setDeckBrowserAction] = useState(''); // '' | 'create' | 'shared'
  const [browseDecks, setBrowseDecks] = useState([]);
  const [browseDecksLoading, setBrowseDecksLoading] = useState(false);
  const [browseDecksError, setBrowseDecksError] = useState('');
  const [browseDeckGame, setBrowseDeckGame] = useState('');
  const [browseDeckFormat, setBrowseDeckFormat] = useState('');
  const [browseDeckQuery, setBrowseDeckQuery] = useState('');
  const [sharedPreviewTab, setSharedPreviewTab] = useState('cards');
  const [stage, setStage] = useState('selector'); // 'selector' | 'builder'
  const [deckPickLeaderActive, setDeckPickLeaderActive] = useState(false);
  const [leaderPickSearchQuery, setLeaderPickSearchQuery] = useState('');
  const [leaderPickAdding, setLeaderPickAdding] = useState(false);
  const [metaGame, setMetaGame] = useState('');
  const [metaFormat, setMetaFormat] = useState('');
  const [metaSinceDays, setMetaSinceDays] = useState('30');
  const [metaData, setMetaData] = useState(null);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState('');

  const KNOWN_FORMATS_BY_GAME = {
    'One Piece': ['Standard', 'CUSTOM'],
    'Pokémon': ['Standard', 'Expanded', 'Unlimited', 'CUSTOM'],
    MTG: ['Standard', 'Commander', 'Pioneer', 'Modern', 'Pauper', 'Legacy', 'Vintage', 'CUSTOM'],
    Lorcana: ['Core Constructed', 'Infinity Constructed', 'Standard', 'CUSTOM'],
    Riftbound: ['Standard', 'CUSTOM'],
  };

  const TCG_PICKER_LOGOS = {
    MTG: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ad/Magic_the_Gathering_2017.svg/1920px-Magic_the_Gathering_2017.svg.png',
    'Pokémon': 'https://upload.wikimedia.org/wikipedia/commons/9/98/International_Pok%C3%A9mon_logo.svg',
    Lorcana: 'https://upload.wikimedia.org/wikipedia/en/0/08/Disney_Lorcana_Logo.png',
    'One Piece': 'https://upload.wikimedia.org/wikipedia/en/c/c2/One_Piece_Card_Game_logo.webp',
    Riftbound: 'https://upload.wikimedia.org/wikipedia/en/2/2c/Riftbound_League_of_Legends_Trading_Card_Game_cover.png',
  };

  function getKnownFormatsForGame(game) {
    const normalizedGame = String(game || '').trim();
    return KNOWN_FORMATS_BY_GAME[normalizedGame] || ['Standard', 'CUSTOM'];
  }

  function needsLeaderPick(game, format) {
    const g = String(game || '').trim();
    const f = String(format || '').trim();
    if (g === 'One Piece') return true;
    if (g === 'Riftbound') return true;
    if (g === 'MTG' && f === 'Commander') return true;
    return false;
  }

  function getLeaderPickLabel(game, format) {
    const g = String(game || '').trim();
    const f = String(format || '').trim();
    if (g === 'One Piece') return 'Leader';
    if (g === 'Riftbound') return 'Legend';
    if (g === 'MTG' && f === 'Commander') return 'Commander';
    return 'Leader';
  }

  function isLeaderTypeCard(card, game, format) {
    const g = String(game || '').trim();
    const f = String(format || '').trim();
    const typeLine = String(card?.typeLine || '').toLowerCase();
    if (g === 'One Piece') return typeLine.includes('leader');
    if (g === 'Riftbound') return typeLine.includes('legend');
    if (g === 'MTG' && f === 'Commander') {
      return typeLine.includes('legendary') && (typeLine.includes('creature') || typeLine.includes('planeswalker'));
    }
    return false;
  }

  const createDeckGameOptions = useMemo(() => Object.keys(KNOWN_FORMATS_BY_GAME), []);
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

  function sortDecksByRecentOpen(deckList = []) {
    const parseMs = (value) => {
      const ms = new Date(value || 0).getTime();
      return Number.isFinite(ms) ? ms : 0;
    };

    return [...(Array.isArray(deckList) ? deckList : [])].sort((a, b) => {
      const byOpened = parseMs(b?.lastOpenedAt) - parseMs(a?.lastOpenedAt);
      if (byOpened !== 0) return byOpened;
      return parseMs(b?.updatedAt) - parseMs(a?.updatedAt);
    });
  }

  const deckSections = useMemo(() => {
    const game = String(selectedDeck?.game || '').trim();
    const format = String(selectedDeck?.format || 'Standard').trim() || 'Standard';

    if (game === 'One Piece') {
      return [
        { key: 'leader', label: 'Leader', color: 'var(--gold2)' },
        { key: 'don', label: 'DON', color: 'var(--gold2)' },
        { key: 'main', label: 'Main', color: 'var(--text2)' },
      ];
    }

    if (game === 'Pokémon') {
      return [
        { key: 'pokemon', label: 'Pokémon', color: 'var(--gold2)' },
        { key: 'trainer', label: 'Trainer', color: 'var(--text2)' },
        { key: 'energy', label: 'Energy', color: 'var(--success-green, #4caf50)' },
        { key: 'other', label: 'Other', color: 'var(--text2)' },
      ];
    }

    if (game === 'MTG' && format === 'Commander') {
      return [
        { key: 'commander', label: 'Commander', color: 'var(--gold2)' },
        { key: 'main', label: 'Main', color: 'var(--text2)' },
      ];
    }

    if (game === 'Lorcana') {
      return [
        { key: 'character', label: 'Character', color: 'var(--gold2)' },
        { key: 'action', label: 'Action', color: 'var(--text2)' },
        { key: 'item', label: 'Item', color: 'var(--text2)' },
        { key: 'location', label: 'Location', color: 'var(--text2)' },
        { key: 'song', label: 'Song', color: 'var(--success-green, #4caf50)' },
        { key: 'other', label: 'Other', color: 'var(--text2)' },
      ];
    }

    if (game === 'Riftbound') {
      return [
        { key: 'legend', label: 'Legend', color: 'var(--gold2)' },
        { key: 'rune', label: 'Runes', color: 'var(--success-green, #4caf50)' },
        { key: 'battlefield', label: 'Battlefields', color: '#8a98a8' },
        { key: 'main', label: 'Main', color: 'var(--text2)' },
        { key: 'sideboard', label: 'Sideboard', color: 'var(--blue)' },
      ];
    }

    return [{ key: 'main', label: 'Main', color: 'var(--text2)' }];
  }, [selectedDeck?.game, selectedDeck?.format]);

  const classifyCardType = (card, game, format) => {
    const typeText = String(card.typeLine || '').toLowerCase();
    const rarityText = String(card.rarity || '').toLowerCase();

    if (game === 'One Piece') {
      if (typeText.includes('leader')) return 'leader';
      if (typeText.includes('don') || rarityText.includes('don')) return 'don';
      return 'main';
    }

    if (game === 'Pokémon') {
      if (typeText.includes('energy')) return 'energy';
      if (typeText.includes('trainer')) return 'trainer';
      if (typeText.includes('pokemon') || typeText.includes('pokémon')) return 'pokemon';
      return 'other';
    }

    if (game === 'MTG' && format === 'Commander') {
      if (typeText.includes('commander') || typeText.includes('leader')) return 'commander';
      return 'main';
    }

    if (game === 'Lorcana') {
      if (typeText.includes('song')) return 'song';
      if (typeText.includes('character')) return 'character';
      if (typeText.includes('action')) return 'action';
      if (typeText.includes('item')) return 'item';
      if (typeText.includes('location')) return 'location';
      return 'other';
    }

    if (game === 'Riftbound') {
      if (String(card.section || '').trim().toLowerCase() === 'sideboard') return 'sideboard';
      if (typeText.includes('legend')) return 'legend';
      if (String(card.section || '').trim().toLowerCase() === 'rune' || typeText.includes('rune')) return 'rune';
      if (String(card.section || '').trim().toLowerCase() === 'battlefield' || typeText.includes('battlefield')) return 'battlefield';
      return 'main';
    }

    if (typeText.includes('leader')) return 'leader';
    if (typeText.includes('don') || rarityText.includes('don')) return 'don';
    return 'main';
  };

  const groupedDeckCards = useMemo(() => {
    const game = String(selectedDeck?.game || '').trim();
    const format = String(selectedDeck?.format || 'Standard').trim() || 'Standard';
    const groups = {};

    deckSections.forEach((section) => {
      groups[section.key] = [];
    });

    (selectedDeck?.cards || []).forEach((card) => {
      const type = classifyCardType(card, game, format);
      if (!groups[type]) groups[type] = [];
      groups[type].push(card);
    });

    return groups;
  }, [selectedDeck?.cards, selectedDeck?.game, selectedDeck?.format, deckSections]);

  async function loadDecks() {
    setLoading(true);
    try {
      const rows = await API.getDecks();
      const list = Array.isArray(rows) ? rows : [];
      const sortedList = sortDecksByRecentOpen(list);
      setDecks(sortedList);
      if (!selectedDeckId && sortedList.length) setSelectedDeckId(String(sortedList[0]._id || ''));
      if (selectedDeckId && !sortedList.some((deck) => String(deck._id || '') === String(selectedDeckId))) {
        setSelectedDeckId(sortedList[0]?._id || '');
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
    if (deckBrowserTab !== 'browse') return;
    loadBrowseDecks();
  }, [deckBrowserTab]);

  useEffect(() => {
    if (stage === 'builder' && !loading && !selectedDeck) {
      setStage('selector');
      setDeckPickLeaderActive(false);
    }
  }, [stage, loading, selectedDeck]);

  useEffect(() => {
    if (!showNeedHints) return;

    let cancelled = false;
    (async () => {
      setOwnedCardsLoading(true);
      try {
        const rows = await API.getCards();
        if (cancelled) return;
        const list = Array.isArray(rows) ? rows : [];
        // Hints compare against actually owned cards only; ignore wishlist entries.
        const ownedOnly = list.filter((card) => String(card?.list || '').trim().toLowerCase() !== 'wishlist');
        setOwnedCards(ownedOnly);
      } catch {
        if (!cancelled) setOwnedCards([]);
      } finally {
        if (!cancelled) setOwnedCardsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [showNeedHints]);

  const activeCatalogGame = useMemo(() => {
    if (stage === 'shared-preview' && sharedDeck?.deck?.game) {
      return String(sharedDeck.deck.game || '').trim();
    }
    return String(selectedDeck?.game || '').trim();
  }, [stage, sharedDeck?.deck?.game, selectedDeck?.game]);

  async function fetchGameCatalogCards(game, { onProgress } = {}) {
    const sets = await API.getSets(game, 'EN', 'newest', '');
    const setList = (Array.isArray(sets) ? sets : [])
      .filter((set) => String(set?.setCode || set?.code || set?.id || '').trim());

    if (!setList.length) return [];

    const allCards = [];
    const CHUNK_SIZE = 6;
    let processedSets = 0;

    for (let index = 0; index < setList.length; index += CHUNK_SIZE) {
      const chunk = setList.slice(index, index + CHUNK_SIZE);
      const settled = await Promise.allSettled(
        chunk.map(async (set) => {
          const setCode = String(set?.setCode || set?.code || set?.id || '').trim();
          const setName = String(set?.name || set?.setName || '').trim();
          const cards = await API.getSetCards(game, setCode, 'EN', setName);
          return Array.isArray(cards) ? cards : [];
        })
      );

      for (const result of settled) {
        if (result.status === 'fulfilled') allCards.push(...result.value);
      }

      processedSets += chunk.length;
      if (typeof onProgress === 'function') {
        onProgress({ cards: [...allCards], processedSets, totalSets: setList.length });
      }
    }

    return allCards;
  }

  useEffect(() => {
    const game = activeCatalogGame;
    if (!game) {
      setAvailableCards([]);
      setAvailableSetLabel('');
      return;
    }

    let cancelled = false;
    (async () => {
      setLoadingAvailableCards(true);
      setAvailableCards([]);
      setAvailableSetLabel(`Loading ${game} cards…`);
      try {
        const allCards = await fetchGameCatalogCards(game, {
          onProgress: ({ cards, processedSets, totalSets }) => {
            if (cancelled) return;
            setAvailableCards(cards);
            setAvailableSetLabel(`Loading ${game} cards… ${processedSets}/${totalSets} sets (${cards.length} cards)`);
          },
        });

        if (!cancelled) {
          setAvailableCards([...allCards]);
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
  }, [activeCatalogGame]);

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
      setDeckBrowserAction('');
      setStage('builder');
      if (needsLeaderPick(newDeckGame, newDeckFormat)) {
        setDeckPickLeaderActive(true);
        setLeaderPickSearchQuery('');
      }
      showToast && showToast('Deck created.');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not create deck.', true);
    } finally {
      setCreating(false);
    }
  }

  async function addLeaderAndProceed(card) {
    setLeaderPickAdding(true);
    try {
      await addCardToDeck(card, 1);
    } finally {
      setLeaderPickAdding(false);
      setDeckPickLeaderActive(false);
      setLeaderPickSearchQuery('');
    }
  }

  async function patchDeck(patch) {
    if (!selectedDeck) return;
    try {
      const updated = await API.updateDeck(selectedDeck._id, patch || {});
      setDecks((prev) => sortDecksByRecentOpen(prev.map((deck) => String(deck._id || '') === String(updated._id || '') ? updated : deck)));
    } catch (err) {
      showToast && showToast(err?.message || 'Could not update deck.', true);
    }
  }

  // Keep editDeckName in sync when a different deck is selected
  useEffect(() => {
    setEditDeckName(selectedDeck?.name || '');
    if (deckNameDebounceRef.current) {
      clearTimeout(deckNameDebounceRef.current);
      deckNameDebounceRef.current = null;
    }
  }, [selectedDeck?._id]);

  async function markDeckOpened(deckId) {
    const id = String(deckId || '');
    if (!id) return;

    const openedAt = new Date().toISOString();
    setDecks((prev) => sortDecksByRecentOpen(prev.map((deck) => (
      String(deck?._id || '') === id ? { ...deck, lastOpenedAt: openedAt } : deck
    ))));

    try {
      const updated = await API.updateDeck(id, { lastOpenedAt: openedAt });
      setDecks((prev) => sortDecksByRecentOpen(prev.map((deck) => (
        String(deck?._id || '') === String(updated?._id || '') ? updated : deck
      ))));
    } catch {
      // Non-fatal: opening still works even if recent-open marker fails to persist.
    }
  }

  function openDeckBuilder(deckId) {
    const id = String(deckId || '');
    if (!id) return;
    setSelectedDeckId(id);
    setStage('builder');
    markDeckOpened(id);
  }

  async function removeDeck(id) {
    const deck = decks.find((d) => String(d._id || '') === String(id));
    setDeleteDeckTarget({ id, name: deck?.name || 'this deck' });
  }

  async function confirmRemoveDeck() {
    if (!deleteDeckTarget) return;
    const { id } = deleteDeckTarget;
    const snapshot = decks.find((d) => String(d._id || '') === String(id));
    setDeleteDeckTarget(null);
    // Optimistically remove from UI
    const next = decks.filter((d) => String(d._id || '') !== String(id));
    setDecks(next);
    if (String(selectedDeckId) === String(id)) setSelectedDeckId(next[0]?._id || '');
    let undid = false;
    showToast && showToast('Deck deleted.', false, {
      label: 'Undo',
      onClick: () => {
        undid = true;
        if (snapshot) {
          setDecks((prev) => prev.some((d) => String(d._id || '') === String(id)) ? prev : [...prev, snapshot]);
          if (String(selectedDeckId) === String(id)) setSelectedDeckId(id);
        }
      },
    });
    // Wait for the undo window (toast action duration is 5s)
    await new Promise((resolve) => setTimeout(resolve, 5200));
    if (undid) return;
    try {
      await API.deleteDeck(id);
    } catch (err) {
      showToast && showToast(err?.message || 'Could not delete deck.', true);
      if (snapshot) setDecks((prev) => prev.some((d) => String(d._id || '') === String(id)) ? prev : [...prev, snapshot]);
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
        description: extractDescriptionText(
          card.description
          || card.effect
          || card.text
          || card.rulesText
          || card.oracleText
          || card.abilityText
          || card.abilities
          || card.gameplayAttributes?.description
          || card.gameplayAttributes?.effect
          || card.gameplayAttributes?.text
          || ''
        ),
        imageUrl: card.imageUrl || '',
        color: card.color || '',
        domains: Array.isArray(card.domains) ? card.domains : [],
        cost: card.cost != null ? card.cost : null,
        power: card.power != null ? card.power : null,
        quantity,
      });
      setDecks((prev) => prev.map((deck) => String(deck._id || '') === String(updated._id || '') ? updated : deck));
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

  async function incrementCardQuantity(card) {
    const currentQty = Math.max(1, Number(card?.quantity) || 1);
    await changeQuantity(card._id, currentQty + 1);
  }

  async function decrementCardQuantity(card) {
    const currentQty = Math.max(1, Number(card?.quantity) || 1);
    if (currentQty <= 1) {
      await removeCard(card._id);
      return;
    }
    await changeQuantity(card._id, currentQty - 1);
  }

  function getRiftboundIntrinsicSection(card) {
    const typeText = String(card?.typeLine || '').toLowerCase();
    if (typeText.includes('legend')) return 'legend';
    if (typeText.includes('rune')) return 'rune';
    if (typeText.includes('battlefield')) return 'battlefield';
    return 'main';
  }

  function getCardIdentityKeys(card = {}) {
    const apiId = String(card.apiId || '').trim().toLowerCase();
    const cardId = String(card.cardId || '').trim().toLowerCase();
    const name = String(card.name || '').trim().toLowerCase();
    const setCode = String(card.setCode || '').trim().toLowerCase();
    const number = String(card.number || '').trim().toLowerCase();
    const fallback = `${name}|${setCode}|${number}`;

    const keys = [];
    if (apiId) keys.push(`api:${apiId}`);
    if (cardId) keys.push(`card:${cardId}`);
    if (fallback !== '||') keys.push(`fallback:${fallback}`);
    return keys;
  }

  const ownedCountByIdentity = useMemo(() => {
    const counts = new Map();
    ownedCards.forEach((card) => {
      const qty = Math.max(1, Number(card?.quantity) || 1);
      const keys = getCardIdentityKeys(card);
      keys.forEach((key) => {
        counts.set(key, (counts.get(key) || 0) + qty);
      });
    });
    return counts;
  }, [ownedCards]);

  function getOwnedCopiesForDeckCard(deckCard) {
    const keys = getCardIdentityKeys(deckCard);
    for (const key of keys) {
      if (ownedCountByIdentity.has(key)) return Number(ownedCountByIdentity.get(key) || 0);
    }
    return 0;
  }

  function canMoveCardToSection(card, targetSectionKey) {
    if (String(selectedDeck?.game || '').trim() !== 'Riftbound') return false;
    const target = String(targetSectionKey || '').trim().toLowerCase();
    if (!['legend', 'rune', 'battlefield', 'main', 'sideboard'].includes(target)) return false;

    const intrinsic = getRiftboundIntrinsicSection(card);
    if (intrinsic === 'legend') return target === 'legend';
    if (intrinsic === 'rune') return target === 'rune';
    if (intrinsic === 'battlefield') return target === 'battlefield' || target === 'sideboard';
    return target === 'main' || target === 'sideboard';
  }

  async function moveCardToSection(card, targetSectionKey) {
    if (!selectedDeck || !card?._id) return;
    if (!canMoveCardToSection(card, targetSectionKey)) return;

    try {
      const updated = await API.updateDeckCard(selectedDeck._id, card._id, { section: targetSectionKey });
      setDecks((prev) => prev.map((deck) => String(deck._id || '') === String(updated._id || '') ? updated : deck));
    } catch (err) {
      showToast && showToast(err?.message || 'Could not move card section.', true);
    }
  }

  async function exportDeckToList() {
    if (!selectedDeck || !exportToListId || !addCardToList) return;
    const cards = selectedDeck.cards || [];
    if (!cards.length) { showToast && showToast('Deck has no cards to export.', true); return; }
    setExportingToList(true);
    let added = 0, failed = 0;
    for (const card of cards) {
      try {
        const saved = await addCardToList(card, exportToListId, { quantity: Math.max(1, Number(card.quantity) || 1) });
        if (saved) added++;
        else failed++;
      } catch {
        failed++;
      }
    }
    setExportingToList(false);
    const targetList = lists.find((l) => l.id === exportToListId);
    if (failed) showToast && showToast(`Added ${added} card(s) to ${targetList?.name || 'list'}. ${failed} failed.`, true);
    else showToast && showToast(`Added ${added} card(s) to ${targetList?.name || 'list'}.`);
  }

  async function confirmAddDeckToList() {
    if (!addToListTarget || !addToListId || !addCardToList) return;
    let targetListId = addToListId;
    if (addToListId === CREATE_NEW_LIST_VALUE) {
      const name = String(newListInput || '').trim();
      if (!name) {
        showToast && showToast('Enter a list name first.', true);
        return;
      }
      if (!createList) {
        showToast && showToast('List creation is unavailable right now.', true);
        return;
      }
      setNewListCreating(true);
      const created = createList(name);
      setNewListCreating(false);
      if (!created || !created.id) return;
      targetListId = created.id;
      setAddToListId(created.id);
      setNewListInput('');
    }
    const cards = addToListTarget.deck.cards || [];
    if (!cards.length) { showToast && showToast('Deck has no cards.', true); return; }
    setAddToListBusy(true);
    let added = 0, failed = 0;
    for (const card of cards) {
      try {
        const saved = await addCardToList(card, targetListId, { quantity: Math.max(1, Number(card.quantity) || 1) });
        if (saved) added++;
        else failed++;
      } catch {
        failed++;
      }
    }
    setAddToListBusy(false);
    setAddToListTarget(null);
    const targetList = lists.find((l) => l.id === targetListId);
    if (failed) showToast && showToast(`Added ${added} card(s) to ${targetList?.name || 'list'}. ${failed} failed.`, true);
    else showToast && showToast(`Added ${added} card(s) to ${targetList?.name || 'list'}.`);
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
      if ((importMode === 'add' || importMode === 'replace') && selectedDeck) {
        const updated = await API.importDeckInto(selectedDeck._id, {
          format,
          mode: importMode,
          content,
        });
        setDecks((prev) => prev.map((deck) => String(deck._id || '') === String(updated._id || '') ? updated : deck));
        setImportJson('');
        setImportText('');
        showToast && showToast(importMode === 'replace' ? 'Deck replaced.' : 'Cards added to deck.');
      } else {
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
      }
    } catch (err) {
      showToast && showToast(err?.message || 'Could not import deck.', true);
    }
  }

  async function createShareLink() {
    if (!selectedDeck) return;
    try {
      const shared = await API.createDeckShare(selectedDeck._id);
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(shared.code);
      } else {
        const input = document.createElement('input');
        input.value = shared.code;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        input.remove();
      }
      showToast && showToast(`Deck share code copied: ${shared.code}`);
    } catch (err) {
      showToast && showToast(err?.message || 'Could not create share link.', true);
    }
  }

  async function loadSharedDeckByCode(codeInput = shareCodeInput) {
    const code = String(codeInput || '').trim();
    if (!code) return;
    try {
      const payload = await API.getDeckShare(code);
      setSharedDeck(payload);
      setSharedPreviewTab('cards');
      setDeckBrowserAction('');
      setStage('shared-preview');
    } catch (err) {
      setSharedDeck(null);
      showToast && showToast(err?.message || 'Could not load shared deck.', true);
    }
  }

  async function loadSharedDeck() {
    return loadSharedDeckByCode(shareCodeInput);
  }

  async function loadBrowseDecks() {
    setBrowseDecksLoading(true);
    setBrowseDecksError('');
    try {
      const rows = await API.getBrowseDecks({
        game: browseDeckGame || undefined,
        format: browseDeckFormat || undefined,
        q: browseDeckQuery || undefined,
        limit: 24,
      });
      setBrowseDecks(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setBrowseDecks([]);
      setBrowseDecksError(err?.message || 'Could not load shared decks.');
    } finally {
      setBrowseDecksLoading(false);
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

  const selectedDeckGame = String(selectedDeck?.game || '').trim();
  const selectedDeckFormat = String(selectedDeck?.format || 'Standard').trim() || 'Standard';
  const selectedDeckLeaderCard = useMemo(() => getDeckLeaderCard(selectedDeck || {}), [selectedDeck]);
  const selectedDeckAllowedAffinities = useMemo(() => {
    if (!needsLeaderPick(selectedDeckGame, selectedDeckFormat)) return [];
    if (!selectedDeckLeaderCard) return [];
    return normalizeDeckAffinities(selectedDeckLeaderCard, selectedDeckGame);
  }, [selectedDeckGame, selectedDeckFormat, selectedDeckLeaderCard]);
  const selectedDeckAffinityFilterLabel = selectedDeckAllowedAffinities.join(' / ');

  const colorFilteredAvailableCards = useMemo(() => {
    if (!selectedDeckAllowedAffinities.length) return availableCards;

    const allowed = new Set(selectedDeckAllowedAffinities.map((value) => String(value || '').toLowerCase()));
    return availableCards.filter((card) => {
      const type = classifyCardType(card, selectedDeckGame, selectedDeckFormat);
      if (type === 'leader' || type === 'legend' || type === 'commander' || type === 'don') return true;

      const affinities = normalizeDeckAffinities(card, selectedDeckGame);
      if (!affinities.length) return true;

      return affinities.every((affinity) => allowed.has(String(affinity || '').toLowerCase()));
    });
  }, [availableCards, selectedDeckAllowedAffinities, selectedDeckGame, selectedDeckFormat]);

  const q = String(searchQuery || '').trim().toLowerCase();
  const filteredCards = q.length >= 1
    ? colorFilteredAvailableCards.filter((card) => {
        return (
          String(card.name || '').toLowerCase().includes(q) ||
          String(card.setCode || card.set || '').toLowerCase().includes(q) ||
          String(card.number || '').toLowerCase().includes(q) ||
          String(card.typeLine || '').toLowerCase().includes(q) ||
          String(card.rarity || '').toLowerCase().includes(q)
        );
      })
    : colorFilteredAvailableCards;

  const validation = selectedDeck?.validation || null;
  const rules = validation?.rules || null;
  const stats = validation?.stats || null;
  const builderIsLegal = !validation?.issues?.length;
  const totalDeckCopies = (selectedDeck?.cards || []).reduce((sum, card) => sum + Math.max(1, Number(card?.quantity) || 1), 0);
  const leaderLabel = String(rules?.leaderLabel || (String(rules?.game || '') === 'MTG' ? 'Commander' : 'Leader'));
  const sectionCopyStats = useMemo(() => {
    return deckSections.map((section) => {
      const cards = groupedDeckCards[section.key] || [];
      const copies = cards.reduce((sum, card) => sum + Math.max(1, Number(card?.quantity) || 1), 0);
      return { ...section, copies };
    });
  }, [deckSections, groupedDeckCards]);

  function getDeckLeaderCard(deck = {}) {
    const cards = Array.isArray(deck?.cards) ? deck.cards : [];
    const game = String(deck?.game || '').trim();
    const format = String(deck?.format || 'Standard').trim() || 'Standard';
    const faceCardEntryId = String(deck?.faceCardEntryId || '').trim();

    if (game === 'Pokémon' && faceCardEntryId) {
      const selectedFaceCard = cards.find((card) => String(card?._id || '') === faceCardEntryId);
      if (selectedFaceCard) return selectedFaceCard;
    }

    const preferredTypeOrder = (() => {
      if (game === 'One Piece') return ['leader'];
      if (game === 'Riftbound') return ['legend'];
      if (game === 'MTG' && format === 'Commander') return ['commander'];
      return ['leader', 'legend', 'commander'];
    })();

    const typedCards = cards.map((card) => ({ card, type: classifyCardType(card, game, format) }));
    for (const preferredType of preferredTypeOrder) {
      const match = typedCards.find((entry) => entry.type === preferredType)?.card;
      if (match) return match;
    }

    const genericLeader = typedCards.find((entry) => ['leader', 'legend', 'commander'].includes(entry.type))?.card;
    return genericLeader || cards.find((card) => String(card?.imageUrl || '').trim()) || cards[0] || null;
  }

  function parseThumbnailPosition(value = '') {
    const match = String(value || '').trim().match(/^(-?\d+(?:\.\d+)?)%\s+(-?\d+(?:\.\d+)?)%$/);
    if (!match) return { x: 50, y: 50, css: '50% 50%' };
    const x = Math.max(0, Math.min(100, Math.round(Number(match[1]) || 50)));
    const y = Math.max(0, Math.min(100, Math.round(Number(match[2]) || 50)));
    return { x, y, css: `${x}% ${y}%` };
  }

  const selectedThumbnailPosition = useMemo(
    () => parseThumbnailPosition(selectedDeck?.thumbnailPosition),
    [selectedDeck?.thumbnailPosition]
  );

  function updateThumbnailPosition(nextX, nextY) {
    if (!selectedDeck) return;
    const x = Math.max(0, Math.min(100, Math.round(Number(nextX) || 0)));
    const y = Math.max(0, Math.min(100, Math.round(Number(nextY) || 0)));
    const css = `${x}% ${y}%`;
    if (css === selectedThumbnailPosition.css) return;
    patchDeck({ thumbnailPosition: css });
  }

  const [localThumbPos, setLocalThumbPos] = React.useState(null);
  const thumbDragRef = React.useRef(null);
  const thumbDragState = React.useRef(null);

  const displayThumbPos = localThumbPos || selectedThumbnailPosition;

  function startThumbDrag(clientX, clientY) {
    const container = thumbDragRef.current;
    if (!container) return;
    thumbDragState.current = {
      startMouseX: clientX,
      startMouseY: clientY,
      startPosX: displayThumbPos.x,
      startPosY: displayThumbPos.y,
      containerWidth: container.offsetWidth,
      containerHeight: container.offsetHeight,
    };
  }

  function computeThumbPos(clientX, clientY) {
    const s = thumbDragState.current;
    if (!s) return null;
    const dx = clientX - s.startMouseX;
    const dy = clientY - s.startMouseY;
    return {
      x: Math.max(0, Math.min(100, Math.round(s.startPosX - (dx / s.containerWidth * 100)))),
      y: Math.max(0, Math.min(100, Math.round(s.startPosY - (dy / s.containerHeight * 100)))),
    };
  }

  function onThumbMouseDown(e) {
    if (!selectedDeck) return;
    e.preventDefault();
    startThumbDrag(e.clientX, e.clientY);
    function onMouseMove(ev) {
      const pos = computeThumbPos(ev.clientX, ev.clientY);
      if (pos) setLocalThumbPos(pos);
    }
    function onMouseUp(ev) {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      const pos = computeThumbPos(ev.clientX, ev.clientY);
      thumbDragState.current = null;
      setLocalThumbPos(null);
      if (pos) updateThumbnailPosition(pos.x, pos.y);
    }
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  function onThumbTouchStart(e) {
    if (!selectedDeck) return;
    e.preventDefault();
    const touch = e.touches[0];
    if (!touch) return;
    startThumbDrag(touch.clientX, touch.clientY);
    function onTouchMove(ev) {
      const t = ev.touches[0] || ev.changedTouches[0];
      if (!t) return;
      const pos = computeThumbPos(t.clientX, t.clientY);
      if (pos) setLocalThumbPos(pos);
    }
    function onTouchEnd(ev) {
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      const t = ev.changedTouches[0];
      const pos = t ? computeThumbPos(t.clientX, t.clientY) : null;
      thumbDragState.current = null;
      setLocalThumbPos(null);
      if (pos) updateThumbnailPosition(pos.x, pos.y);
    }
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
  }

  const availableCardLookup = useMemo(() => {
    const lookup = new Map();
    availableCards.forEach((card) => {
      const keys = [
        `api:${String(card?.apiId || '').trim().toLowerCase()}`,
        `card:${String(card?.cardId || '').trim().toLowerCase()}`,
        `set:${String(card?.setCode || card?.set || '').trim().toLowerCase()}|${String(card?.number || '').trim().toLowerCase()}`,
        `name:${String(card?.name || '').trim().toLowerCase()}`,
      ].filter((key) => !key.endsWith(':') && !key.endsWith('|'));
      keys.forEach((key) => {
        if (!lookup.has(key)) lookup.set(key, card);
      });
    });
    return lookup;
  }, [availableCards]);

  function parseStatNumber(...values) {
    for (const value of values) {
      const str = String(value ?? '').trim();
      if (!str) continue;
      const match = str.match(/-?\d+(?:\.\d+)?/);
      if (!match) continue;
      const parsed = Number(match[0]);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  }

  function normalizeRiftboundDomains(card = {}) {
    const raw = [];
    if (Array.isArray(card?.domains)) raw.push(...card.domains);
    if (Array.isArray(card?.gameplayAttributes?.domains)) raw.push(...card.gameplayAttributes.domains);
    if (Array.isArray(card?.colors)) raw.push(...card.colors);
    if (Array.isArray(card?.color)) raw.push(...card.color);
    if (typeof card?.domains === 'string') raw.push(...card.domains.split(/[\/,&]/));
    if (typeof card?.colors === 'string') raw.push(...card.colors.split(/[\/,&]/));
    if (typeof card?.color === 'string') raw.push(...card.color.split(/[\/,&]/));

    return Array.from(new Set(raw
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .map((value) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase())));
  }

  function normalizeRiftboundCardType(typeLine = '') {
    const raw = String(typeLine || '').toLowerCase();
    if (raw.includes('unit')) return 'Unit';
    if (raw.includes('spell')) return 'Spell';
    if (raw.includes('gear')) return 'Gear';
    if (raw.includes('battlefield')) return 'Battlefield';
    if (raw.includes('rune')) return 'Rune';
    if (raw.includes('legend')) return 'Legend';
    return 'Other';
  }

  function splitStatTokens(value = '') {
    return String(value || '')
      .split(/[\/,&|+]/)
      .map((token) => token.trim())
      .filter(Boolean);
  }

  function stripHtmlToText(value = '') {
    return String(value || '')
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\s*\/p\s*>/gi, '\n')
      .replace(/<\s*p[^>]*>/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function extractDescriptionText(value, depth = 0) {
    if (depth > 6 || value == null) return '';
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) {
      return value.map((item) => extractDescriptionText(item, depth + 1)).filter(Boolean).join('\n').trim();
    }
    if (typeof value === 'object') {
      const preferred = ['plain', 'text', 'description', 'effect', 'rulesText', 'oracleText', 'flavour', 'flavor', 'en', 'EN', 'value'];
      for (const key of preferred) {
        if (!(key in value)) continue;
        const extracted = extractDescriptionText(value[key], depth + 1);
        if (extracted) return extracted;
      }
      for (const nested of Object.values(value)) {
        const extracted = extractDescriptionText(nested, depth + 1);
        if (extracted) return extracted;
      }
      return '';
    }
    const raw = String(value || '').trim();
    if (!raw) return '';
    if ((raw.startsWith('{') && raw.endsWith('}')) || (raw.startsWith('[') && raw.endsWith(']'))) {
      try {
        const parsed = JSON.parse(raw);
        // Always return the extracted result (even empty) — never fall through
        // to rendering the raw JSON string as plain text.
        return extractDescriptionText(parsed, depth + 1);
      } catch {
        // Fall through to plain text handling.
      }
    }
    return stripHtmlToText(raw);
  }

  function normalizeDeckAffinities(card = {}, game = '') {
    const normalizedGame = String(game || '').trim();
    if (normalizedGame === 'Riftbound') return normalizeRiftboundDomains(card);

    const raw = [];
    if (Array.isArray(card?.domains)) raw.push(...card.domains);
    if (Array.isArray(card?.colors)) raw.push(...card.colors);
    if (Array.isArray(card?.color)) raw.push(...card.color);
    if (Array.isArray(card?.ink)) raw.push(...card.ink);
    if (Array.isArray(card?.inks)) raw.push(...card.inks);
    if (typeof card?.domains === 'string') raw.push(...splitStatTokens(card.domains));
    if (typeof card?.colors === 'string') raw.push(...splitStatTokens(card.colors));
    if (typeof card?.color === 'string') raw.push(...splitStatTokens(card.color));
    if (typeof card?.ink === 'string') raw.push(...splitStatTokens(card.ink));
    if (typeof card?.inks === 'string') raw.push(...splitStatTokens(card.inks));

    if (normalizedGame === 'MTG') {
      const mtgMap = {
        w: 'White',
        u: 'Blue',
        b: 'Black',
        r: 'Red',
        g: 'Green',
      };
      return Array.from(new Set(raw
        .map((value) => String(value || '').trim())
        .filter(Boolean)
        .map((value) => {
          const lower = value.toLowerCase();
          return mtgMap[lower] || value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
        })));
    }

    return Array.from(new Set(raw
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .map((value) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase())));
  }

  function normalizeDeckCardTypeByGame(typeLine = '', game = '') {
    const raw = String(typeLine || '').toLowerCase();
    const normalizedGame = String(game || '').trim();

    if (normalizedGame === 'Riftbound') return normalizeRiftboundCardType(typeLine);

    if (normalizedGame === 'One Piece') {
      if (raw.includes('leader')) return 'Leader';
      if (raw.includes('character')) return 'Character';
      if (raw.includes('event')) return 'Event';
      if (raw.includes('stage')) return 'Stage';
      if (raw.includes('don')) return 'DON!!';
      return 'Other';
    }

    if (normalizedGame === 'Pokémon') {
      if (raw.includes('pokemon') || raw.includes('pokémon')) return 'Pokemon';
      if (raw.includes('trainer')) return 'Trainer';
      if (raw.includes('supporter')) return 'Supporter';
      if (raw.includes('item')) return 'Item';
      if (raw.includes('stadium')) return 'Stadium';
      if (raw.includes('energy')) return 'Energy';
      return 'Other';
    }

    if (normalizedGame === 'MTG') {
      if (raw.includes('creature')) return 'Creature';
      if (raw.includes('instant')) return 'Instant';
      if (raw.includes('sorcery')) return 'Sorcery';
      if (raw.includes('artifact')) return 'Artifact';
      if (raw.includes('enchantment')) return 'Enchantment';
      if (raw.includes('planeswalker')) return 'Planeswalker';
      if (raw.includes('battle')) return 'Battle';
      if (raw.includes('land')) return 'Land';
      return 'Other';
    }

    if (normalizedGame === 'Lorcana') {
      if (raw.includes('character')) return 'Character';
      if (raw.includes('song')) return 'Song';
      if (raw.includes('action')) return 'Action';
      if (raw.includes('item')) return 'Item';
      if (raw.includes('location')) return 'Location';
      return 'Other';
    }

    return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Other';
  }

  function getDeckStatsConfig(game = '') {
    const normalizedGame = String(game || '').trim();
    if (normalizedGame === 'Riftbound') {
      return {
        resourceLabel: 'Energy',
        combatLabel: 'Might',
        affinityLabel: 'Domains',
      };
    }
    if (normalizedGame === 'One Piece') {
      return {
        resourceLabel: 'Cost',
        combatLabel: 'Power',
        affinityLabel: 'Colors',
      };
    }
    if (normalizedGame === 'Pokémon') {
      return {
        resourceLabel: 'Energy Cost',
        combatLabel: 'HP',
        affinityLabel: 'Types',
      };
    }
    if (normalizedGame === 'MTG') {
      return {
        resourceLabel: 'Mana Value',
        combatLabel: 'Power',
        affinityLabel: 'Colors',
      };
    }
    if (normalizedGame === 'Lorcana') {
      return {
        resourceLabel: 'Ink Cost',
        combatLabel: 'Strength',
        affinityLabel: 'Inks',
      };
    }
    return {
      resourceLabel: 'Cost',
      combatLabel: 'Power',
      affinityLabel: 'Attributes',
    };
  }

  function buildDeckStatsData(deck = {}) {
    const cards = Array.isArray(deck?.cards) ? deck.cards : [];
    const game = String(deck?.game || '').trim();
    const format = String(deck?.format || 'Standard').trim() || 'Standard';
    if (!game) return null;

    const config = getDeckStatsConfig(game);

    const statsCards = cards.filter((card) => {
      const section = classifyCardType(card, game, format);
      if (game === 'Riftbound') return section === 'main';
      if (game === 'One Piece') return section === 'main';
      if (game === 'MTG' && format === 'Commander') return section === 'main';
      return section !== 'sideboard';
    });

    const affinities = {};
    const cardTypes = {};
    const energyCurve = {};
    const powerCurve = {};
    let totalCards = 0;
    let totalEnergy = 0;
    let totalPower = 0;

    const resolveCatalogCard = (card) => {
      const keys = [
        `api:${String(card?.apiId || '').trim().toLowerCase()}`,
        `card:${String(card?.cardId || '').trim().toLowerCase()}`,
        `set:${String(card?.setCode || card?.set || '').trim().toLowerCase()}|${String(card?.number || '').trim().toLowerCase()}`,
        `name:${String(card?.name || '').trim().toLowerCase()}`,
      ];
      const catalogCard = keys.map((key) => availableCardLookup.get(key)).find(Boolean);
      if (!catalogCard) return card;
      const resolved = {
        ...catalogCard,
        cost: catalogCard.cost != null ? catalogCard.cost : card.cost,
        power: catalogCard.power != null ? catalogCard.power : card.power,
        color: catalogCard.color || card.color || '',
        domains: (catalogCard.domains?.length ? catalogCard.domains : null) ?? (card.domains?.length ? card.domains : []),
      };
      return resolved;
    };

    statsCards.forEach((card) => {
      const quantity = Math.max(1, Number(card?.quantity) || 1);
      const enriched = resolveCatalogCard(card);
      const affinitiesResolved = normalizeDeckAffinities(enriched, game);
      const energyRaw = parseStatNumber(
        enriched?.energy,
        enriched?.cost,
        enriched?.energyCost,
        enriched?.resourceCost,
        enriched?.manaCost,
        enriched?.inkCost,
        enriched?.ink,
        enriched?.mv,
        enriched?.cmc
      );
      const powerRaw = parseStatNumber(
        enriched?.power,
        enriched?.attack,
        enriched?.strength,
        enriched?.hp,
        enriched?.might
      );
      const energy = Math.max(0, Math.round(energyRaw));
      const power = Math.max(0, Math.round(game === 'Pokémon' ? powerRaw / 10 : powerRaw));
      const primaryAffinity = affinitiesResolved[0] || 'Unknown';
      const cardType = normalizeDeckCardTypeByGame(enriched?.typeLine || card?.typeLine || '', game);

      totalCards += quantity;
      totalEnergy += energy * quantity;
      totalPower += power * quantity;
      affinities[primaryAffinity] = (affinities[primaryAffinity] || 0) + quantity;
      cardTypes[cardType] = (cardTypes[cardType] || 0) + quantity;

      if (!energyCurve[energy]) energyCurve[energy] = {};
      energyCurve[energy][primaryAffinity] = (energyCurve[energy][primaryAffinity] || 0) + quantity;

      if (!powerCurve[power]) powerCurve[power] = {};
      powerCurve[power][primaryAffinity] = (powerCurve[power][primaryAffinity] || 0) + quantity;
    });

    return {
      game,
      config,
      totalCards,
      avgEnergy: totalCards ? (totalEnergy / totalCards).toFixed(1) : '0.0',
      avgPower: totalCards ? (totalPower / totalCards).toFixed(1) : '0.0',
      affinities,
      cardTypes,
      energyCurve,
      powerCurve,
    };
  }

  function renderDeckCurveChart(title, curveMap = {}, legendCounts = {}) {
    const knownColors = {
      Calm: '#3aa65b',
      Chaos: '#8b5ad6',
      Fury: '#e84b3c',
      Mind: '#3c78d8',
      Body: '#e28a2f',
      Order: '#e4c34a',
      Unknown: '#7b8190',
      White: '#f5f1df',
      Blue: '#4d8dff',
      Black: '#2b2b30',
      Red: '#ff5c4d',
      Green: '#33b26d',
    };
    const palette = ['#22c38e', '#8854d0', '#ff8c42', '#4d8dff', '#f4c542', '#ff5c4d', '#2ec4b6', '#7b8190'];
    const domainNames = Object.keys(legendCounts);
    const dynamicColors = {};
    domainNames.forEach((name, index) => {
      dynamicColors[name] = knownColors[name] || palette[index % palette.length];
    });
    const buckets = Object.keys(curveMap).map(Number).filter(Number.isFinite).sort((left, right) => left - right);
    const maxBucket = buckets.length ? buckets[buckets.length - 1] : 0;
    const maxColumns = 12;
    const baseColumns = title.toLowerCase().includes('cost') || title.toLowerCase().includes('mana') || title.toLowerCase().includes('ink') || title.toLowerCase().includes('energy')
      ? 9
      : 5;
    const step = maxBucket + 1 > maxColumns ? Math.ceil((maxBucket + 1) / maxColumns) : 1;
    const chartBuckets = [];
    for (let bucket = 0; bucket <= maxBucket; bucket += step) {
      chartBuckets.push(bucket);
    }
    if (!chartBuckets.length) {
      for (let index = 0; index < baseColumns; index += 1) chartBuckets.push(index);
    }

    const resolveBucketSegments = (bucketStart) => {
      if (step === 1) return curveMap[bucketStart] || {};
      const merged = {};
      for (let bucket = bucketStart; bucket < bucketStart + step; bucket += 1) {
        const segment = curveMap[bucket] || {};
        Object.entries(segment).forEach(([label, value]) => {
          merged[label] = (merged[label] || 0) + Number(value || 0);
        });
      }
      return merged;
    };

    const maxCount = Math.max(1, ...chartBuckets.map((bucket) => {
      const segment = resolveBucketSegments(bucket);
      return Object.values(segment).reduce((sum, value) => sum + value, 0);
    }));

    return (
      <div className="deckbuilder-section">
        <div className="deckbuilder-section-header">
          <h4>{title}</h4>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {domainNames.map((domain) => (
              <span key={domain} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text3)' }}>
                <span style={{ width: 9, height: 9, borderRadius: '999px', background: dynamicColors[domain] || knownColors.Unknown }} />
                {domain}
              </span>
            ))}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${chartBuckets.length}, minmax(0, 1fr))`, gap: 10, alignItems: 'end', height: 180, marginTop: 12 }}>
          {chartBuckets.map((bucket) => {
            const segments = resolveBucketSegments(bucket);
            const total = Object.values(segments).reduce((sum, value) => sum + value, 0);
            return (
              <div key={`${title}-${bucket}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <div style={{ fontSize: 11, color: 'var(--text3)', minHeight: 14 }}>{total || ''}</div>
                <div style={{ width: '100%', maxWidth: 44, height: 126, borderRadius: 8, background: 'var(--bg3)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column-reverse', overflow: 'hidden' }}>
                  {domainNames.map((domain) => {
                    const value = Number(segments[domain] || 0);
                    if (!value) return null;
                    return (
                      <div
                        key={`${bucket}-${domain}`}
                        style={{
                          height: `${(value / maxCount) * 100}%`,
                          background: dynamicColors[domain] || knownColors.Unknown,
                          minHeight: 4,
                        }}
                      />
                    );
                  })}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text2)' }}>
                  {step === 1 ? bucket : `${bucket}-${Math.min(maxBucket, bucket + step - 1)}`}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  function renderBreakdownDonut(title, counts = {}) {
    const palette = ['#4d8dff', '#8854d0', '#ff8c42', '#22c38e', '#f4c542', '#7b8190'];
    const knownLabelColors = {
      // Common TCG color identities
      White: '#f5f1df',
      Blue: '#4d8dff',
      Black: '#2b2b30',
      Red: '#ff5c4d',
      Green: '#33b26d',
      Yellow: '#f4c542',
      Purple: '#8854d0',

      // Lorcana inks
      Amber: '#f3b33d',
      Amethyst: '#8c55d8',
      Emerald: '#2ca86f',
      Ruby: '#d14a4a',
      Sapphire: '#3f72d8',
      Steel: '#8a98a8',

      // Riftbound domains
      Calm: '#3aa65b',
      Chaos: '#8b5ad6',
      Fury: '#e84b3c',
      Mind: '#3c78d8',
      Body: '#e28a2f',
      Order: '#e4c34a',

      // Pokemon types
      Grass: '#4caf50',
      Fire: '#ff7043',
      Water: '#42a5f5',
      Lightning: '#f6d54a',
      Psychic: '#ab47bc',
      Fighting: '#8d6e63',
      Darkness: '#2f2f36',
      Metal: '#90a4ae',
      Dragon: '#5c6bc0',
      Fairy: '#ec80c2',
      Colorless: '#b0bec5',

      // Card type accents
      Leader: '#dcb352',
      Commander: '#dcb352',
      Legend: '#dcb352',
      Character: '#4d8dff',
      Unit: '#4d8dff',
      Spell: '#8854d0',
      Event: '#ff8c42',
      Action: '#ff8c42',
      Song: '#9c6ade',
      Trainer: '#22c38e',
      Supporter: '#2ec4b6',
      Item: '#7b8190',
      Stadium: '#33b26d',
      Energy: '#f4c542',
      Creature: '#33b26d',
      Instant: '#4d8dff',
      Sorcery: '#ff8c42',
      Artifact: '#8a98a8',
      Enchantment: '#8854d0',
      Planeswalker: '#dcb352',
      Battle: '#ff5c4d',
      Land: '#8d6e63',
      Rune: '#22c38e',
      Battlefield: '#8a98a8',
      Location: '#7b8190',
      Other: '#7b8190',
      Unknown: '#7b8190',
    };

    const resolveLabelColor = (label, index) => {
      const raw = String(label || '').trim();
      if (!raw) return palette[index % palette.length];

      const normalized = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
      if (knownLabelColors[raw]) return knownLabelColors[raw];
      if (knownLabelColors[normalized]) return knownLabelColors[normalized];

      return palette[index % palette.length];
    };

    const entries = Object.entries(counts).filter(([, value]) => Number(value) > 0);
    const total = entries.reduce((sum, [, value]) => sum + Number(value || 0), 0);
    const segments = [];
    let cursor = 0;
    const colorByLabel = {};

    entries.forEach(([label], index) => {
      colorByLabel[label] = resolveLabelColor(label, index);
    });

    entries.forEach(([label, value], index) => {
      const portion = total ? (Number(value) / total) * 100 : 0;
      const next = cursor + portion;
      segments.push(`${colorByLabel[label] || palette[index % palette.length]} ${cursor}% ${next}%`);
      cursor = next;
    });

    return (
      <div className="deckbuilder-section">
        <div className="deckbuilder-section-header"><h4>{title}</h4></div>
        <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap', marginTop: 12 }}>
          <div style={{ width: 108, height: 108, borderRadius: '999px', background: entries.length ? `conic-gradient(${segments.join(', ')})` : 'var(--bg3)', position: 'relative', flexShrink: 0 }}>
            <div style={{ position: 'absolute', inset: 22, borderRadius: '999px', background: 'var(--bg2)' }} />
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            {entries.length === 0 && <div style={{ fontSize: 12, color: 'var(--text3)' }}>No data available.</div>}
            {entries.map(([label, value], index) => (
              <div key={`${title}-${label}`} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                <span style={{ width: 10, height: 10, borderRadius: '999px', background: colorByLabel[label] || palette[index % palette.length] }} />
                <span style={{ color: 'var(--text2)' }}>{label}</span>
                <span style={{ color: 'var(--text)', fontWeight: 600 }}>{value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  function renderDeckStatsPanel(deck = {}, statsData = null) {
    const game = String(deck?.game || '').trim();
    const config = getDeckStatsConfig(game);

    if (loadingAvailableCards && !availableCards.length) {
      return <div className="loading-ring" style={{ margin: '32px auto' }} />;
    }

    if (!statsData || !statsData.totalCards) {
      return (
        <div className="deckbuilder-section">
          <div className="deckbuilder-section-header"><h4>Deck Stats</h4></div>
          <div className="deckbuilder-empty" style={{ paddingTop: 18 }}>No {game || 'deck'} stats available yet.</div>
        </div>
      );
    }

    return (
      <div style={{ display: 'grid', gap: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
          {[
            { label: 'Total Cards', value: statsData.totalCards },
            { label: `Avg ${config.resourceLabel}`, value: statsData.avgEnergy },
            { label: `Avg ${config.combatLabel}`, value: statsData.avgPower },
          ].map((item) => (
            <div key={item.label} className="deckbuilder-section" style={{ marginTop: 0 }}>
              <div style={{ fontSize: 28, fontWeight: 700, textAlign: 'center', marginTop: 6 }}>{item.value}</div>
              <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--text3)', marginTop: 6, textTransform: 'uppercase', letterSpacing: '.08em' }}>{item.label}</div>
            </div>
          ))}
        </div>
        {renderDeckCurveChart(`${config.resourceLabel} Curve`, statsData.energyCurve, statsData.affinities)}
        {renderDeckCurveChart(`${config.combatLabel} Curve`, statsData.powerCurve, statsData.affinities)}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16 }}>
          {renderBreakdownDonut(config.affinityLabel, statsData.affinities)}
          {renderBreakdownDonut('Card Types', statsData.cardTypes)}
        </div>
      </div>
    );
  }

  const selectedDeckStatsData = useMemo(() => buildDeckStatsData(selectedDeck), [selectedDeck, availableCardLookup]);
  const sharedDeckStatsData = useMemo(() => buildDeckStatsData(sharedDeck?.deck), [sharedDeck?.deck, availableCardLookup]);

  async function setPokemonFaceCard(cardEntryId) {
    if (!selectedDeck || String(selectedDeck?.game || '').trim() !== 'Pokémon') return;
    try {
      const updated = await API.updateDeck(selectedDeck._id, { faceCardEntryId: String(cardEntryId || '').trim() });
      setDecks((prev) => prev.map((deck) => String(deck._id || '') === String(updated._id || '') ? updated : deck));
      showToast && showToast('Face card updated.');
    } catch (err) {
      showToast && showToast(err?.message || 'Could not set face card.', true);
    }
  }

  async function loadMetaData() {
    setMetaLoading(true);
    setMetaError('');
    try {
      const result = await API.getGlobalDeckMeta({
        game: metaGame || undefined,
        format: metaFormat || undefined,
        sinceDays: metaSinceDays && metaSinceDays !== 'all' ? Number(metaSinceDays) : undefined,
        topCards: 20,
        topTypes: 20,
      });
      setMetaData(result);
    } catch (err) {
      setMetaError(err?.message || 'Failed to load meta data.');
    } finally {
      setMetaLoading(false);
    }
  }

  function renderMetaFilters() {
    const knownGames = ['One Piece', 'Pokémon', 'MTG', 'Lorcana', 'Riftbound'];
    return (
      <div className="deckbuilder-section" style={{ marginTop: 12 }}>
        <div className="deckbuilder-section-header">
          <h4>Meta Filters</h4>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
          <div>
            <label style={{ fontSize: 11, color: 'var(--text3)', display: 'block', marginBottom: 3 }}>Game</label>
            <select
              className="search-input"
              value={metaGame}
              onChange={(ev) => setMetaGame(ev.target.value)}
              style={{ width: '100%', padding: '4px 6px' }}
            >
              <option value="">All games</option>
              {knownGames.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
          <div>
            <label style={{ fontSize: 11, color: 'var(--text3)', display: 'block', marginBottom: 3 }}>Format</label>
            <input
              className="search-input"
              value={metaFormat}
              onChange={(ev) => setMetaFormat(ev.target.value)}
              placeholder="Any format"
              style={{ width: '100%', padding: '4px 6px' }}
            />
          </div>
          <div>
            <label style={{ fontSize: 11, color: 'var(--text3)', display: 'block', marginBottom: 3 }}>Since</label>
            <select
              className="search-input"
              value={metaSinceDays}
              onChange={(ev) => setMetaSinceDays(ev.target.value)}
              style={{ width: '100%', padding: '4px 6px' }}
            >
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="all">All time</option>
            </select>
          </div>
          <button className="add-btn" onClick={loadMetaData} disabled={metaLoading} style={{ marginTop: 4 }}>
            {metaLoading ? 'Loading…' : 'Load Meta'}
          </button>
        </div>
      </div>
    );
  }

  function renderMetaPanel() {
    if (!metaData && !metaLoading && !metaError) {
      return (
        <div className="deckbuilder-section" style={{ marginTop: 12 }}>
          <div className="deckbuilder-empty" style={{ padding: '24px 0', textAlign: 'center' }}>
            Configure filters and click <strong>Load Meta</strong> to see global deck statistics.
          </div>
        </div>
      );
    }
    if (metaLoading) {
      return <div className="loading-ring" style={{ margin: '32px auto' }} />;
    }
    if (metaError) {
      return <div style={{ color: 'var(--issue-red, #ff5252)', fontSize: 13, padding: 8 }}>{metaError}</div>;
    }

    const { summary = {}, byGame = [], byFormat = [], topCards = [], topTypeLines = [] } = metaData || {};
    const maxGameCount = Math.max(1, ...byGame.map((g) => g.deckCount || 0));
    const maxTypeCount = Math.max(1, ...topTypeLines.map((t) => t.deckCount || 0));
    const maxCardCount = Math.max(1, ...topCards.map((c) => c.deckCount || 0));

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 12 }}>
        {/* Summary */}
        <div className="deckbuilder-section">
          <div className="deckbuilder-section-header"><h4>Summary</h4></div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 10 }}>
            {[
              { label: 'Decks', value: summary.deckCount ?? '—' },
              { label: 'Players', value: summary.userCount ?? '—' },
              { label: 'Total copies', value: summary.totalCopies ?? '—' },
            ].map(({ label, value }) => (
              <div key={label} style={{ textAlign: 'center', flex: '1 1 80px' }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--gold2, #b8860b)' }}>{value}</div>
                <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>{label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* By Game */}
        {byGame.length > 0 && (
          <div className="deckbuilder-section">
            <div className="deckbuilder-section-header"><h4>By Game</h4></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              {byGame.map((row) => (
                <div key={row._id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 90, fontSize: 12, color: 'var(--text2)', flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row._id || 'Unknown'}</div>
                  <div style={{ flex: 1, background: 'var(--bg3)', borderRadius: 4, height: 14, overflow: 'hidden' }}>
                    <div style={{ width: `${Math.round((row.deckCount / maxGameCount) * 100)}%`, height: '100%', background: 'var(--gold2, #b8860b)', borderRadius: 4, transition: 'width .3s' }} />
                  </div>
                  <div style={{ width: 32, fontSize: 11, color: 'var(--text3)', textAlign: 'right', flexShrink: 0 }}>{row.deckCount}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* By Format */}
        {byFormat.length > 0 && (
          <div className="deckbuilder-section">
            <div className="deckbuilder-section-header"><h4>By Format</h4></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8 }}>
              {byFormat.map((row) => {
                const label = row._id?.format ? `${row._id.game} — ${row._id.format}` : (row._id?.game || 'Unknown');
                const maxFmt = Math.max(1, ...byFormat.map((r) => r.deckCount || 0));
                return (
                  <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ width: 130, fontSize: 11, color: 'var(--text2)', flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</div>
                    <div style={{ flex: 1, background: 'var(--bg3)', borderRadius: 4, height: 10, overflow: 'hidden' }}>
                      <div style={{ width: `${Math.round((row.deckCount / maxFmt) * 100)}%`, height: '100%', background: 'var(--gold, #d4af37)', borderRadius: 4, transition: 'width .3s' }} />
                    </div>
                    <div style={{ width: 28, fontSize: 11, color: 'var(--text3)', textAlign: 'right', flexShrink: 0 }}>{row.deckCount}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Top Cards */}
        {topCards.length > 0 && (
          <div className="deckbuilder-section">
            <div className="deckbuilder-section-header"><h4>Top Cards</h4></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              {topCards.map((row) => (
                <div key={row._id?.cardId || row._id?.name} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {row.imageUrl && <img src={row.imageUrl} alt="" style={{ width: 28, height: 'auto', borderRadius: 3, flexShrink: 0, objectFit: 'cover' }} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginBottom: 3 }}>{row._id?.name || row._id?.cardId || 'Unknown'}</div>
                    <div style={{ background: 'var(--bg3)', borderRadius: 4, height: 8, overflow: 'hidden' }}>
                      <div style={{ width: `${Math.round((row.deckCount / maxCardCount) * 100)}%`, height: '100%', background: 'var(--gold2, #b8860b)', borderRadius: 4, transition: 'width .3s' }} />
                    </div>
                  </div>
                  <div style={{ width: 32, fontSize: 11, color: 'var(--text3)', textAlign: 'right', flexShrink: 0 }}>{row.deckCount}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Top Type Lines */}
        {topTypeLines.length > 0 && (
          <div className="deckbuilder-section">
            <div className="deckbuilder-section-header"><h4>Top Type Lines</h4></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8 }}>
              {topTypeLines.map((row) => (
                <div key={row._id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 120, fontSize: 11, color: 'var(--text2)', flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row._id || 'Unknown'}</div>
                  <div style={{ flex: 1, background: 'var(--bg3)', borderRadius: 4, height: 10, overflow: 'hidden' }}>
                    <div style={{ width: `${Math.round((row.deckCount / maxTypeCount) * 100)}%`, height: '100%', background: 'var(--gold, #d4af37)', borderRadius: 4, transition: 'width .3s' }} />
                  </div>
                  <div style={{ width: 28, fontSize: 11, color: 'var(--text3)', textAlign: 'right', flexShrink: 0 }}>{row.deckCount}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  function renderDeckListSection() {
    return (
      <div className="deckbuilder-section">
        <div className="deckbuilder-section-header">
          <h4>Deck List</h4>
          <span>{(selectedDeck?.cards || []).length} unique • {totalDeckCopies} total</span>
        </div>
        <div className="socials-list" style={{ marginTop: 8 }}>
          {(selectedDeck?.cards || []).length === 0 && <div className="deckbuilder-empty">No cards in deck yet.</div>}

          {(String(selectedDeckGame || '').trim() === 'Riftbound'
            ? deckSections
            : deckSections.filter((section) => (groupedDeckCards[section.key] || []).length > 0)
          )
            .map((section, sectionIndex) => {
              const cards = groupedDeckCards[section.key] || [];
              const sectionCopies = cards.reduce((sum, card) => sum + Math.max(1, Number(card?.quantity) || 1), 0);
              const canDropHere = String(selectedDeckGame || '').trim() === 'Riftbound';
              return (
                <div
                  key={section.key}
                  style={{
                    marginBottom: sectionIndex < deckSections.length - 1 ? 16 : 0,
                    borderRadius: 8,
                    padding: canDropHere ? 6 : 0,
                    border: canDropHere && dragOverSectionKey === section.key ? '1px dashed var(--gold2)' : '1px dashed transparent',
                    background: canDropHere && dragOverSectionKey === section.key ? 'color-mix(in srgb, var(--gold2) 10%, transparent)' : 'transparent',
                  }}
                  onDragOver={(event) => {
                    if (!canDropHere) return;
                    event.preventDefault();
                    setDragOverSectionKey(section.key);
                  }}
                  onDragLeave={() => {
                    if (!canDropHere) return;
                    setDragOverSectionKey((prev) => (prev === section.key ? '' : prev));
                  }}
                  onDrop={async (event) => {
                    if (!canDropHere) return;
                    event.preventDefault();
                    const movedCardId = String(event.dataTransfer?.getData('text/plain') || draggingCardId || '');
                    const movedCard = (selectedDeck?.cards || []).find((entry) => String(entry?._id || '') === movedCardId);
                    if (movedCard && canMoveCardToSection(movedCard, section.key)) {
                      await moveCardToSection(movedCard, section.key);
                    }
                    setDragOverSectionKey('');
                    setDraggingCardId('');
                  }}
                >
                  <div style={{ paddingLeft: 10, marginBottom: 8, borderLeft: `3px solid ${section.color}`, fontSize: 12, fontWeight: 600, color: section.color, textTransform: 'uppercase' }}>
                    {section.label} ({sectionCopies})
                  </div>
                  {cards.length === 0 && String(selectedDeckGame || '').trim() === 'Riftbound' && (
                    <div className="deckbuilder-empty" style={{ paddingTop: 0 }}>Drag cards here</div>
                  )}
                  {cards.map((card) => (
                    (() => {
                      const ownedCopies = getOwnedCopiesForDeckCard(card);
                      const neededCopies = Math.max(0, Math.max(1, Number(card?.quantity) || 1) - ownedCopies);
                      return (
                        <div
                          key={card._id}
                          className="socials-row deckbuilder-deck-row"
                          draggable={String(selectedDeckGame || '').trim() === 'Riftbound'}
                          onDragStart={(event) => {
                            setDraggingCardId(String(card?._id || ''));
                            event.dataTransfer?.setData('text/plain', String(card?._id || ''));
                            event.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragEnd={() => {
                            setDraggingCardId('');
                            setDragOverSectionKey('');
                          }}
                        >
                          <button
                            type="button"
                            className="socials-user deckbuilder-deck-row-btn"
                            onClick={() => openCardDetail(card)}
                            title="View card details"
                          >
                            <div className="deckbuilder-row-thumb">
                              {card.imageUrl ? <img src={card.imageUrl} alt={card.name || 'Deck card'} loading="lazy" /> : <span>🃏</span>}
                            </div>
                            <div style={{ textAlign: 'left', flex: 1, minWidth: 0 }}>
                              <div className="socials-name">{card.name || card.apiId || 'Unnamed card'}</div>
                              <div className="socials-sub">{[card.setCode, card.number, card.rarity, card.typeLine].filter(Boolean).join(' • ') || 'No metadata yet'}</div>
                              {showNeedHints && !ownedCardsLoading && (
                                <div style={{ marginTop: 4, fontSize: 11, color: neededCopies > 0 ? 'var(--issue-red, #ff5252)' : 'var(--success-green, #4caf50)' }}>
                                  {neededCopies > 0
                                    ? `Need ${neededCopies} more (own ${ownedCopies}/${Math.max(1, Number(card?.quantity) || 1)})`
                                    : `Owned ${ownedCopies}/${Math.max(1, Number(card?.quantity) || 1)}`}
                                </div>
                              )}
                            </div>
                          </button>
                          <div className="socials-actions" style={{ gap: 8 }}>
                            {String(selectedDeckGame || '').trim() === 'Pokémon' && (
                              <button
                                className={String(selectedDeck?.faceCardEntryId || '') === String(card?._id || '') ? 'add-btn' : 'btn-cancel'}
                                title="Set this as deck face card"
                                onClick={() => setPokemonFaceCard(card._id)}
                              >
                                Face
                              </button>
                            )}
                            <button className="btn-cancel" title="Decrease quantity" onClick={() => decrementCardQuantity(card)}>-</button>
                            <div className="socials-tag" style={{ minWidth: 52, textAlign: 'center', justifyContent: 'center' }}>x{Math.max(1, Number(card.quantity) || 1)}</div>
                            <button className="add-btn" title="Increase quantity" onClick={() => incrementCardQuantity(card)}>+</button>
                          </div>
                        </div>
                      );
                    })()
                  ))}
                </div>
              );
            })}
        </div>
      </div>
    );
  }

  function renderDetailModal(canAddToDeck = false) {
    if (!detailCard) return null;

    const d = detailEnriched || detailCard;
    const imageUrl = String(d.imageUrl || detailCard.imageUrl || '').trim();
    const name = String(d.name || detailCard.name || 'Unknown card').trim();
    const typeLine = String(d.typeLine || detailCard.typeLine || '').trim();
    const rarity = String(d.rarity || detailCard.rarity || '').trim();
    const setCode = String(d.setCode || d.set || detailCard.setCode || detailCard.set || '').trim();
    const number = String(d.number || detailCard.number || '').trim();
    const detailLookupKeys = [
      `api:${String(d?.apiId || detailCard?.apiId || '').trim().toLowerCase()}`,
      `card:${String(d?.cardId || detailCard?.cardId || '').trim().toLowerCase()}`,
      `set:${String(setCode || '').trim().toLowerCase()}|${String(number || '').trim().toLowerCase()}`,
      `name:${String(d?.name || detailCard?.name || '').trim().toLowerCase()}`,
    ];
    const catalogDetail = detailLookupKeys.map((key) => availableCardLookup.get(key)).find(Boolean) || null;
    const description = extractDescriptionText(
      d.description
      || d.effect
      || d.text
      || d.rulesText
      || d.oracleText
      || d.abilityText
      || d.abilities
      || catalogDetail?.description
      || catalogDetail?.effect
      || catalogDetail?.text
      || catalogDetail?.rulesText
      || catalogDetail?.oracleText
      || catalogDetail?.abilityText
      || catalogDetail?.abilities
      || catalogDetail?.gameplayAttributes?.description
      || catalogDetail?.gameplayAttributes?.effect
      || catalogDetail?.gameplayAttributes?.text
      || d.gameplayAttributes?.description
      || d.gameplayAttributes?.effect
      || d.gameplayAttributes?.text
      || ''
    );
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
                  <div className="card-details-value" style={{ fontSize: 12, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                    {(String(d.game || '').trim().toLowerCase() === 'riftbound' || /:rb_[a-z0-9_]+:/i.test(String(description || '')))
                      ? renderRiftboundSymbols(description)
                      : description}
                  </div>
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
                onClick={() => { addCardToDeck(detailEnriched || detailCard, 1); setDetailCard(null); }}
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
          <div className="socials-subtabs" style={{ marginBottom: 12 }}>
            <button className={`socials-subtab ${sharedPreviewTab === 'cards' ? 'active' : ''}`} onClick={() => setSharedPreviewTab('cards')}>Cards</button>
            <button className={`socials-subtab ${sharedPreviewTab === 'stats' ? 'active' : ''}`} onClick={() => setSharedPreviewTab('stats')}>Stats</button>
          </div>
          {sharedPreviewTab === 'cards' && (
            <>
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
            </>
          )}
          {sharedPreviewTab === 'stats' && renderDeckStatsPanel(sd, sharedDeckStatsData)}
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

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
          <div className="socials-subtabs" style={{ marginBottom: 0, flex: '0 1 auto' }}>
            <button
              className={`socials-subtab ${deckBrowserTab === 'mine' ? 'active' : ''}`}
              onClick={() => setDeckBrowserTab('mine')}
            >
              My Decks
            </button>
            <button
              className={`socials-subtab ${deckBrowserTab === 'browse' ? 'active' : ''}`}
              onClick={() => setDeckBrowserTab('browse')}
            >
              Browse Decks
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              className={deckBrowserAction === 'create' ? 'add-btn' : 'share-btn'}
              onClick={() => setDeckBrowserAction((prev) => (prev === 'create' ? '' : 'create'))}
            >
              Create Deck
            </button>
            <button
              className={deckBrowserAction === 'shared' ? 'add-btn' : 'share-btn'}
              onClick={() => setDeckBrowserAction((prev) => (prev === 'shared' ? '' : 'shared'))}
            >
              View Shared Deck
            </button>
          </div>
        </div>

        {deckBrowserTab === 'browse' && (
          <div className="deckbuilder-selector-top" style={{ alignItems: 'flex-start' }}>
            <div className="deckbuilder-selector-col">
              <div className="deckbuilder-section">
                <div className="deckbuilder-section-header"><h4>Browse Filters</h4></div>
                <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                  <select className="search-input" value={browseDeckGame} onChange={(event) => setBrowseDeckGame(event.target.value)}>
                    <option value="">All games</option>
                    <option value="One Piece">One Piece</option>
                    <option value="Pokémon">Pokémon</option>
                    <option value="MTG">MTG</option>
                    <option value="Lorcana">Lorcana</option>
                    <option value="Riftbound">Riftbound</option>
                  </select>
                  <input className="search-input" value={browseDeckFormat} onChange={(event) => setBrowseDeckFormat(event.target.value)} placeholder="Any format" />
                  <input className="search-input" value={browseDeckQuery} onChange={(event) => setBrowseDeckQuery(event.target.value)} placeholder="Search deck name or share code" />
                  <button className="add-btn" onClick={loadBrowseDecks} disabled={browseDecksLoading}>{browseDecksLoading ? 'Loading…' : 'Refresh Browse Decks'}</button>
                </div>
              </div>
            </div>
            <div className="deckbuilder-selector-col">
              <div className="deckbuilder-section">
                <div className="deckbuilder-section-header">
                  <h4>Shared Deck Library</h4>
                  <span>{browseDecks.length} deck{browseDecks.length !== 1 ? 's' : ''}</span>
                </div>
                {browseDecksLoading && <div className="loading-ring" style={{ marginTop: 8 }} />}
                {!browseDecksLoading && browseDecksError && <div style={{ color: 'var(--issue-red, #ff5252)', fontSize: 13, marginTop: 8 }}>{browseDecksError}</div>}
                {!browseDecksLoading && !browseDecksError && (
                  <div className="socials-list" style={{ marginTop: 8 }}>
                    {browseDecks.length === 0 && (
                      <div style={{ color: 'var(--text3)', fontSize: 13 }}>No shared decks matched those filters.</div>
                    )}
                    {browseDecks.map((deck) => {
                      const rowBackground = String(deck.previewImageUrl || '').trim();
                      const thumbnailPosition = parseThumbnailPosition(deck.thumbnailPosition).css;
                      return (
                      <div
                        key={deck.code}
                        className="socials-row"
                        style={rowBackground
                          ? {
                              backgroundImage: `linear-gradient(rgba(8, 12, 24, 0.82), rgba(8, 12, 24, 0.92)), url("${rowBackground}")`,
                              backgroundSize: 'cover',
                              backgroundPosition: thumbnailPosition,
                              backgroundRepeat: 'no-repeat',
                            }
                          : undefined}
                      >
                        <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="socials-name">{deck.name || 'Untitled deck'}</div>
                            <div className="socials-sub">{[deck.game, deck.format, `${deck.cardCount || 0} cards`, deck.code].filter(Boolean).join(' • ')}</div>
                            {deck.description && <div className="socials-sub" style={{ marginTop: 4 }}>{deck.description}</div>}
                          </div>
                        </div>
                        <div className="socials-actions">
                          <button className="add-btn" onClick={() => loadSharedDeckByCode(deck.code)}>Open</button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {deckBrowserTab === 'mine' && (
          <>
            <p style={{ color: 'var(--text3)', marginTop: 0, marginBottom: 20 }}>Create or select a deck to start building.</p>
            <div>
            <div className="deckbuilder-section">
              {loading ? <div className="loading-ring" style={{ marginTop: 8 }} /> : (
                <div className="socials-list" style={{ marginTop: 8, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: 10 }}>
                  {decks.length === 0 && (
                    <div style={{ color: 'var(--text3)', fontSize: 13, gridColumn: '1 / -1' }}>No decks yet. Create one to get started.</div>
                  )}
                  {decks.map((deck) => {
                    const leaderCard = getDeckLeaderCard(deck);
                    const rowBackground = String(leaderCard?.imageUrl || '').trim();
                    const thumbnailPosition = parseThumbnailPosition(deck?.thumbnailPosition).css;
                    return (
                    <div
                      key={deck._id}
                      className="socials-row"
                      style={{
                        minWidth: 0,
                        ...(rowBackground
                          ? {
                              backgroundImage: `linear-gradient(rgba(8, 12, 24, 0.82), rgba(8, 12, 24, 0.92)), url("${rowBackground}")`,
                              backgroundSize: 'cover',
                              backgroundPosition: thumbnailPosition,
                              backgroundRepeat: 'no-repeat',
                            }
                          : {}),
                      }}
                    >
                      <div
                        style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                        onClick={() => openDeckBuilder(deck._id)}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="socials-name" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span>{deck.name || 'Untitled deck'}</span>
                          <span className={`deckbuilder-status-pill ${deck.validation?.issues?.length ? 'deckbuilder-status-warn' : 'deckbuilder-status-ok'}`}>
                            {deck.validation?.issues?.length ? 'Needs fixes' : 'Legal'}
                          </span>
                        </div>
                        <div className="socials-sub">{deck.game || 'Unknown'} • {deck.format || 'Standard'} • {deck.validation?.stats?.totalCopies || 0} cards</div>
                        </div>
                      </div>
                      <div className="socials-actions">
                        {addCardToList && (
                          <button className="add-btn" style={{ fontSize: 11 }} onClick={() => { setAddToListId(lists[0]?.id || CREATE_NEW_LIST_VALUE); setNewListInput(''); setAddToListTarget({ deck }); }}>Add to list</button>
                        )}
                        <button className="btn-cancel" onClick={() => removeDeck(deck._id)}>Delete</button>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          </>
        )}

        {deckBrowserAction === 'create' && (
          <div className="overlay" onClick={(event) => event.target === event.currentTarget && setDeckBrowserAction('')}>
            <div className="modal" style={{ maxWidth: 520 }}>
              <h2>Create Deck</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <input className="search-input" placeholder="Deck name" value={newDeckName} onChange={(event) => setNewDeckName(event.target.value)} />
                <div className="deckbuilder-create-game-grid" role="radiogroup" aria-label="Choose TCG">
                  {createDeckGameOptions.map((gameOption) => {
                    const isSelected = newDeckGame === gameOption;
                    return (
                      <button
                        key={gameOption}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        className={`deckbuilder-create-game-card${isSelected ? ' is-active' : ''}`}
                        style={{
                          backgroundImage: `url("${TCG_PICKER_LOGOS[gameOption]}")`,
                          backgroundSize: 'contain',
                          backgroundPosition: 'center',
                          backgroundRepeat: 'no-repeat',
                        }}
                        onClick={() => {
                          setNewDeckGame(gameOption);
                          setNewDeckFormat(getKnownFormatsForGame(gameOption)[0] || 'Standard');
                        }}
                      >
                        <span className="deckbuilder-create-game-overlay" />
                        <span className="deckbuilder-create-game-name">{gameOption}</span>
                      </button>
                    );
                  })}
                </div>
                <select className="search-input" value={createDeckFormatOptions.includes(newDeckFormat) ? newDeckFormat : 'CUSTOM'} onChange={(event) => setNewDeckFormat(event.target.value)}>
                  {createDeckFormatOptions.map((formatOption) => (
                    <option key={formatOption} value={formatOption}>{formatOption}</option>
                  ))}
                </select>
              </div>
              <div className="modal-actions">
                <button className="btn-cancel" onClick={() => setDeckBrowserAction('')}>Cancel</button>
                <button className="add-btn" onClick={createDeck} disabled={creating || !String(newDeckName || '').trim()}>
                  {creating ? 'Creating…' : 'Create Deck'}
                </button>
              </div>
            </div>
          </div>
        )}

        {deckBrowserAction === 'shared' && (
          <div className="overlay" onClick={(event) => event.target === event.currentTarget && setDeckBrowserAction('')}>
            <div className="modal" style={{ maxWidth: 520 }}>
              <h2>View Shared Deck</h2>
              <div className="deckbuilder-modal-copy" style={{ marginBottom: 10 }}>Paste a share code to open a deck someone else shared.</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="search-input" value={shareCodeInput} onChange={(event) => setShareCodeInput(event.target.value)} placeholder="Share code" />
                <button className="add-btn" onClick={loadSharedDeck} disabled={!String(shareCodeInput || '').trim()}>Load</button>
              </div>
              <div className="modal-actions">
                <button className="btn-cancel" onClick={() => setDeckBrowserAction('')}>Close</button>
              </div>
            </div>
          </div>
        )}

        {deleteDeckTarget && (
          <div className="overlay" onClick={(event) => event.target === event.currentTarget && setDeleteDeckTarget(null)}>
            <div className="modal" style={{ maxWidth: 420 }}>
              <h2>Delete Deck</h2>
              <p style={{ color: 'var(--text2)', marginBottom: 20 }}>
                Are you sure you want to delete <strong style={{ color: 'var(--text)' }}>{deleteDeckTarget.name}</strong>? You'll have a few seconds to undo after confirming.
              </p>
              <div className="modal-actions">
                <button className="btn-cancel" onClick={() => setDeleteDeckTarget(null)}>Cancel</button>
                <button className="add-btn" style={{ background: 'var(--red, #c0392b)', borderColor: 'var(--red, #c0392b)' }} onClick={confirmRemoveDeck}>Delete</button>
              </div>
            </div>
          </div>
        )}

        {addToListTarget && (
          <div className="overlay" onClick={(event) => event.target === event.currentTarget && setAddToListTarget(null)}>
            <div className="modal" style={{ maxWidth: 420 }}>
              <h2>Add Deck to List</h2>
              <p style={{ color: 'var(--text2)', marginBottom: 14 }}>
                Choose a list to add <strong style={{ color: 'var(--text)' }}>{addToListTarget.deck.name || 'this deck'}</strong>'s cards to, or create a new one.
              </p>
              <select
                className="search-input"
                style={{ width: '100%', marginBottom: 12 }}
                value={addToListId}
                onChange={(event) => setAddToListId(event.target.value)}
              >
                <option value="">Select list…</option>
                {lists.map((l) => React.createElement('option', { key: l.id, value: l.id }, (l.isWishlist ? '★ ' : '') + l.name))}
                {createList && <option value={CREATE_NEW_LIST_VALUE}>+ Create new list…</option>}
              </select>
              {addToListId === CREATE_NEW_LIST_VALUE && (
                <input
                  className="search-input"
                  style={{ width: '100%', marginBottom: 16 }}
                  placeholder="New list name"
                  value={newListInput}
                  onChange={(event) => setNewListInput(event.target.value)}
                />
              )}
              <div className="modal-actions">
                <button className="btn-cancel" onClick={() => setAddToListTarget(null)}>Cancel</button>
                <button className="add-btn" onClick={confirmAddDeckToList} disabled={!addToListId || addToListBusy || newListCreating || (addToListId === CREATE_NEW_LIST_VALUE && !String(newListInput || '').trim())}>
                  {addToListBusy ? 'Adding…' : 'Add to list'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── LEADER / LEGEND / COMMANDER PICK STAGE ──────────────────────────
  if (stage === 'builder' && deckPickLeaderActive && selectedDeck) {
    const pickGame = String(selectedDeck.game || '').trim();
    const pickFormat = String(selectedDeck.format || '').trim();
    const pickLabel = getLeaderPickLabel(pickGame, pickFormat);
    const lq = String(leaderPickSearchQuery || '').trim().toLowerCase();

    const leaderCards = availableCards.filter((card) => isLeaderTypeCard(card, pickGame, pickFormat));
    const filteredLeaderCards = lq.length >= 1
      ? leaderCards.filter((card) =>
          String(card.name || '').toLowerCase().includes(lq) ||
          String(card.setCode || card.set || '').toLowerCase().includes(lq) ||
          String(card.number || '').toLowerCase().includes(lq)
        )
      : leaderCards;

    return (
      <div>
        <div className="panel deckbuilder-builder-header">
          <button className="btn-cancel" onClick={() => { setDeckPickLeaderActive(false); setLeaderPickSearchQuery(''); }} style={{ whiteSpace: 'nowrap' }}>
            Skip →
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>
              {selectedDeck.name || 'New Deck'} — Pick a {pickLabel}
            </div>
            <div style={{ color: 'var(--text3)', fontSize: 12, marginTop: 3 }}>
              {pickGame} • {pickFormat} • Choose your {pickLabel} to start building
            </div>
          </div>
        </div>

        <div className="panel" style={{ marginTop: 12 }}>
          <div className="deckbuilder-section">
            <div className="deckbuilder-section-header">
              <h4>Choose Your {pickLabel}</h4>
              <span>
                {loadingAvailableCards
                  ? `Loading ${pickGame} cards…`
                  : `${filteredLeaderCards.length} ${pickLabel.toLowerCase()}${filteredLeaderCards.length !== 1 ? 's' : ''}`
                }
              </span>
            </div>
            <input
              className="search-input"
              placeholder={`Search ${pickLabel.toLowerCase()} cards…`}
              value={leaderPickSearchQuery}
              onChange={(event) => setLeaderPickSearchQuery(event.target.value)}
              style={{ marginBottom: 10 }}
            />
            {loadingAvailableCards && leaderCards.length === 0 && (
              <div className="loading-ring" style={{ marginTop: 8 }} />
            )}
            {!loadingAvailableCards && leaderCards.length === 0 && (
              <div className="deckbuilder-empty">No {pickLabel.toLowerCase()} cards found. You can skip and add one manually.</div>
            )}
            {filteredLeaderCards.length > 0 && (
              <div className="card-grid deckbuilder-card-grid">
                {filteredLeaderCards.map((card, index) => {
                  const key = `${card.apiId || card.cardId || card.name || 'card'}-${index}`;
                  const meta = [card.setCode || card.set, card.number, card.rarity].filter(Boolean).join(' • ');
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
                            disabled={leaderPickAdding}
                            onClick={(event) => { event.stopPropagation(); addLeaderAndProceed(card); }}
                          >
                            {leaderPickAdding ? 'Adding…' : `Pick ${pickLabel}`}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {!loadingAvailableCards && leaderCards.length > 0 && filteredLeaderCards.length === 0 && (
              <div className="deckbuilder-empty">No {pickLabel.toLowerCase()} cards match that search.</div>
            )}
          </div>
        </div>

        {renderDetailModal(false)}
      </div>
    );
  }

  // ── BUILDER STAGE ───────────────────────────────────────────────────
  return (
    <div>
      <div className="panel deckbuilder-builder-header">
        <button className="btn-cancel" onClick={() => { setStage('selector'); setDeckPickLeaderActive(false); }} style={{ whiteSpace: 'nowrap' }}>← Decks</button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15 }}>{selectedDeck?.name || 'Untitled deck'}</strong>
            <span className={`deckbuilder-status-pill ${builderIsLegal ? 'deckbuilder-status-ok' : 'deckbuilder-status-warn'}`}>
              {builderIsLegal ? 'Legal' : 'Needs fixes'}
            </span>
          </div>
          <div style={{ color: 'var(--text3)', fontSize: 12, marginTop: 3 }}>
            {[selectedDeck?.game, selectedDeck?.format].filter(Boolean).join(' • ')}
          </div>
        </div>
        <div className="deckbuilder-header-actions">
          <button className="share-btn" onClick={() => setDeckEditModalOpen(true)}>Edit</button>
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
                      {` • ${leaderLabel} `}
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
                  {rules.allowRunes && (
                    <>
                      {' • Runes '}
                      {rules.runeMin}
                      {rules.runeMin !== rules.runeMax && `–${rules.runeMax}`}
                    </>
                  )}
                  {rules.allowSideboard && (
                    <>
                      {' • Sideboard '}
                      {rules.sideboardAllowedTotals?.join(' or ') || `${rules.sideboardMin}–${rules.sideboardMax}`}
                    </>
                  )}
                </div>
              </>
            )}
            {stats && (
              <div style={{ marginTop: 8, color: 'var(--text2)', fontSize: 13 }}>
                Main: {stats.mainDeckCount}
                {rules.allowLeader && ` • ${leaderLabel}: ${stats.leaderCount}`}
                {rules.allowDon && ` • DON: ${stats.donCount}`}
                {rules.allowRunes && ` • Runes: ${stats.runeCount || 0}`}
                {rules.allowSideboard && ` • Sideboard: ${stats.sideboardCount || 0}`}
                {' • Total: '}
                {stats.totalCopies}
              </div>
            )}
            <label style={{ marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text2)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showNeedHints}
                onChange={(event) => setShowNeedHints(event.target.checked)}
                style={{ accentColor: 'var(--gold2)' }}
              />
              Show missing-card hints
              {showNeedHints && ownedCardsLoading && <span style={{ color: 'var(--text3)' }}>loading owned cards…</span>}
            </label>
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

          <div className="socials-subtabs" style={{ marginTop: 12 }}>
            <button
              className={`socials-subtab ${builderEditorTab === 'deck' ? 'active' : ''}`}
              onClick={() => setBuilderEditorTab('deck')}
            >
              Deck Cards
            </button>
            <button
              className={`socials-subtab ${builderEditorTab === 'add' ? 'active' : ''}`}
              onClick={() => setBuilderEditorTab('add')}
            >
              Add Cards
            </button>
          </div>

          {builderEditorTab === 'add' && (
            <div className="deckbuilder-section" style={{ marginTop: 12 }}>
              <div className="deckbuilder-section-header">
                <h4>Deck Statistics</h4>
                <span>{builderIsLegal ? 'Legal' : 'Needs fixes'}</span>
              </div>
              <div className="socials-list" style={{ marginTop: 8 }}>
                {sectionCopyStats
                  .filter((section) => String(selectedDeckGame || '').trim() === 'Riftbound' || section.copies > 0)
                  .map((section) => (
                    <div key={section.key} className="socials-row" style={{ padding: '8px 10px' }}>
                      <div className="socials-name" style={{ fontSize: 12 }}>{section.label}</div>
                      <div className="socials-tag">{section.copies}</div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {builderEditorTab === 'deck' && renderDeckStatsPanel(selectedDeck, selectedDeckStatsData)}
        </section>

        <section className="panel deckbuilder-main">
          {builderEditorTab === 'add' && (
          <div className="deckbuilder-section">
            <div className="deckbuilder-section-header">
              <h4>Available Cards</h4>
              <span>
                {loadingAvailableCards
                  ? (availableSetLabel || `Loading ${selectedDeck?.game} cards…`)
                  : `${availableSetLabel || selectedDeck?.game}${q.length >= 1 ? ` — ${filteredCards.length} result${filteredCards.length !== 1 ? 's' : ''}` : ` (${colorFilteredAvailableCards.length})`}`
                }
              </span>
            </div>
            {selectedDeckAffinityFilterLabel && (
              <div style={{ marginBottom: 8, fontSize: 12, color: 'var(--text3)' }}>
                Showing cards in {selectedDeckAffinityFilterLabel}
              </div>
            )}
            <input
              className="search-input"
              placeholder={`Filter ${selectedDeck?.game} cards…`}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              style={{ marginBottom: 10 }}
            />
            {loadingAvailableCards && <div className="loading-ring" style={{ marginTop: 8 }} />}
            {filteredCards.length > 0 && (
              <div className="card-grid deckbuilder-card-grid">
                {filteredCards.map((card, index) => renderCardTile(card, index, 1))}
              </div>
            )}
            {!loadingAvailableCards && colorFilteredAvailableCards.length > 0 && filteredCards.length === 0 && (
              <div className="deckbuilder-empty">No cards match that search.</div>
            )}
            {!loadingAvailableCards && availableCards.length > 0 && colorFilteredAvailableCards.length === 0 && (
              <div className="deckbuilder-empty">No cards match this deck's color identity.</div>
            )}
            {!loadingAvailableCards && availableCards.length === 0 && (
              <div className="deckbuilder-empty">Could not load cards for this game yet.</div>
            )}
          </div>
          )}
          {builderEditorTab === 'deck' && (
            renderDeckListSection()
          )}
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
                {lists.length > 0 && addCardToList && (
                  React.createElement(React.Fragment, null,
                    React.createElement('div', { style: { marginTop: 12, fontSize: 11, color: 'var(--text3)', fontWeight: 600, marginBottom: 4 } }, 'Add deck cards to a collection / wishlist'),
                    React.createElement('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
                      React.createElement('select', {
                        className: 'search-input',
                        style: { flex: 1 },
                        value: exportToListId,
                        onChange: (event) => setExportToListId(event.target.value),
                      },
                        React.createElement('option', { value: '' }, 'Select list\u2026'),
                        lists.map((l) => React.createElement('option', { key: l.id, value: l.id }, (l.isWishlist ? '\u2605 ' : '') + l.name))
                      ),
                      React.createElement('button', {
                        className: 'add-btn',
                        onClick: exportDeckToList,
                        disabled: !selectedDeck || !exportToListId || exportingToList,
                      }, exportingToList ? 'Adding\u2026' : 'Add to list')
                    )
                  )
                )}
              </section>
              <section className="deckbuilder-modal-card">
                <div className="deckbuilder-modal-title">Import</div>
                {selectedDeck && (
                  <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                    {[
                      { value: 'new', label: 'New deck' },
                      { value: 'add', label: 'Add to current' },
                      { value: 'replace', label: 'Replace current' },
                    ].map(({ value, label }) => (
                      <button
                        key={value}
                        onClick={() => setImportMode(value)}
                        style={{
                          flex: 1, padding: '6px 0', fontSize: 11, fontWeight: 600,
                          borderRadius: 'var(--r)',
                          border: `1px solid ${importMode === value ? 'var(--gold2)' : 'var(--border)'}`,
                          background: importMode === value ? 'var(--bg3)' : 'var(--bg2)',
                          color: importMode === value ? 'var(--gold2)' : 'var(--text2)',
                          cursor: 'pointer',
                        }}
                      >{label}</button>
                    ))}
                  </div>
                )}
                <p className="deckbuilder-modal-copy">
                  {importMode === 'add' && selectedDeck
                    ? `Cards will be merged into "${selectedDeck.name}".`
                    : importMode === 'replace' && selectedDeck
                      ? `All cards in "${selectedDeck.name}" will be replaced.`
                      : 'Paste exported deck content and import it as a new deck.'}
                </p>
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

      {deleteDeckTarget && (
        <div className="overlay" onClick={(event) => event.target === event.currentTarget && setDeleteDeckTarget(null)}>
          <div className="modal" style={{ maxWidth: 420 }}>
            <h2>Delete Deck</h2>
            <p style={{ color: 'var(--text2)', marginBottom: 20 }}>
              Are you sure you want to delete <strong style={{ color: 'var(--text)' }}>{deleteDeckTarget.name}</strong>? You'll have a few seconds to undo after confirming.
            </p>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setDeleteDeckTarget(null)}>Cancel</button>
              <button className="add-btn" style={{ background: 'var(--red, #c0392b)', borderColor: 'var(--red, #c0392b)' }} onClick={confirmRemoveDeck}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {addToListTarget && (
        <div className="overlay" onClick={(event) => event.target === event.currentTarget && setAddToListTarget(null)}>
          <div className="modal" style={{ maxWidth: 420 }}>
            <h2>Add Deck to List</h2>
            <p style={{ color: 'var(--text2)', marginBottom: 14 }}>
              Choose a list to add <strong style={{ color: 'var(--text)' }}>{addToListTarget.deck.name || 'this deck'}</strong>'s cards to, or create a new one.
            </p>
            <select
              className="search-input"
              style={{ width: '100%', marginBottom: 12 }}
              value={addToListId}
              onChange={(event) => setAddToListId(event.target.value)}
            >
              <option value="">Select list…</option>
              {lists.map((l) => React.createElement('option', { key: l.id, value: l.id }, (l.isWishlist ? '★ ' : '') + l.name))}
              {createList && <option value={CREATE_NEW_LIST_VALUE}>+ Create new list…</option>}
            </select>
            {addToListId === CREATE_NEW_LIST_VALUE && (
              <input
                className="search-input"
                style={{ width: '100%', marginBottom: 16 }}
                placeholder="New list name"
                value={newListInput}
                onChange={(event) => setNewListInput(event.target.value)}
              />
            )}
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setAddToListTarget(null)}>Cancel</button>
              <button className="add-btn" onClick={confirmAddDeckToList} disabled={!addToListId || addToListBusy || newListCreating || (addToListId === CREATE_NEW_LIST_VALUE && !String(newListInput || '').trim())}>
                {addToListBusy ? 'Adding…' : 'Add to list'}
              </button>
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

      {deckEditModalOpen && (
        <div className="overlay" onClick={(event) => event.target === event.currentTarget && setDeckEditModalOpen(false)}>
          <div className="modal" style={{ maxWidth: 480 }}>
            <h2>Edit Deck</h2>
            <div style={{ display: 'grid', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 600, display: 'block', marginBottom: 4 }}>Name</label>
                <input
                  className="search-input"
                  style={{ width: '100%' }}
                  value={editDeckName}
                  onChange={(event) => {
                    const name = event.target.value;
                    setEditDeckName(name);
                    if (deckNameDebounceRef.current) clearTimeout(deckNameDebounceRef.current);
                    deckNameDebounceRef.current = setTimeout(() => { patchDeck({ name }); }, 600);
                  }}
                  onBlur={() => {
                    if (deckNameDebounceRef.current) {
                      clearTimeout(deckNameDebounceRef.current);
                      deckNameDebounceRef.current = null;
                    }
                    patchDeck({ name: editDeckName });
                  }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 600, display: 'block', marginBottom: 4 }}>Game</label>
                  <select
                    className="search-input"
                    style={{ width: '100%' }}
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
                </div>
                <div>
                  <label style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 600, display: 'block', marginBottom: 4 }}>Format</label>
                  <select className="search-input" style={{ width: '100%' }} value={selectedDeckFormatValue} onChange={(event) => patchDeck({ format: event.target.value })}>
                    {selectedDeckFormatOptions.map((formatOption) => (
                      <option key={formatOption} value={formatOption}>{formatOption}</option>
                    ))}
                  </select>
                </div>
              </div>
              {(() => {
                const leaderCard = getDeckLeaderCard(selectedDeck);
                const thumbImageUrl = String(leaderCard?.imageUrl || '').trim();
                return (
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                      <label style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 600 }}>Thumbnail Position</label>
                      <button
                        type="button"
                        className="btn-cancel"
                        style={{ padding: '4px 8px', fontSize: 11 }}
                        onClick={() => updateThumbnailPosition(50, 50)}
                        disabled={displayThumbPos.x === 50 && displayThumbPos.y === 50}
                      >
                        Reset
                      </button>
                    </div>
                    <div
                      ref={thumbDragRef}
                      onMouseDown={onThumbMouseDown}
                      onTouchStart={onThumbTouchStart}
                      className="deck-thumb-drag-preview"
                      style={{
                        backgroundImage: thumbImageUrl
                          ? `linear-gradient(rgba(8,12,24,0.55), rgba(8,12,24,0.7)), url("${thumbImageUrl}")`
                          : undefined,
                        backgroundSize: 'cover',
                        backgroundPosition: `${displayThumbPos.x}% ${displayThumbPos.y}%`,
                        backgroundRepeat: 'no-repeat',
                      }}
                    >
                      {!thumbImageUrl && (
                        <span style={{ fontSize: 12, color: 'var(--text3)', pointerEvents: 'none' }}>
                          No image — add a leader / face card first
                        </span>
                      )}
                      <span className="deck-thumb-drag-coords" style={{ pointerEvents: 'none' }}>
                        {displayThumbPos.x}% {displayThumbPos.y}%
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 5, textAlign: 'center' }}>
                      Drag to reposition thumbnail
                    </div>
                  </div>
                );
              })()}
            </div>
            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setDeckEditModalOpen(false)}>Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
