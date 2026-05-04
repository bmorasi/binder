function CardDetailsModal({ card, variants = [], allCards = [], onClose, lists = [], defaultListId = '', onAddCard, onRemoveCard, onCreateList, onRequestCreateList, currency = 'usd', exchangeRates = null }) {
  if (!card) return null;

  const CREATE_LIST_OPTION = '__create_new_list__';

  const hasText = (value) => String(value || '').trim().length > 0;
  const normalizeLang = (value) => String(value || 'EN').toUpperCase();
  const normalizeType = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const baseApiId = (value) => String(value || '').split('@')[0].split('|')[0];
  const variantAwareApiId = (value) => {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const [base, scoped = ''] = raw.split('@');
    if (!scoped) return base;
    const pipeIdx = scoped.indexOf('|');
    if (pipeIdx === -1) return base;
    const variantTag = scoped.slice(pipeIdx + 1).trim();
    return variantTag ? `${base}|${variantTag}` : base;
  };
  const normalizeName = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const stripHtmlToText = (value) => String(value || '')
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

  // Riftbound symbol mappings for rendering
  const RIFTBOUND_SYMBOLS = {
    ':rb_energy_0:':  { label: '0 Energy' },
    ':rb_energy_1:':  { label: '1 Energy' },
    ':rb_energy_2:':  { label: '2 Energy' },
    ':rb_energy_3:':  { label: '3 Energy' },
    ':rb_energy_4:':  { label: '4 Energy' },
    ':rb_energy_5:':  { label: '5 Energy' },
    ':rb_energy_6:':  { label: '6 Energy' },
    ':rb_energy_7:':  { label: '7 Energy' },
    ':rb_energy_8:':  { label: '8 Energy' },
    ':rb_energy_9:':  { label: '9 Energy' },
    ':rb_energy_10:': { label: '10 Energy' },
    ':rb_energy_11:': { label: '11 Energy' },
    ':rb_energy_12:': { label: '12 Energy' },
    ':rb_rune_rainbow:': { label: 'Rune' },
    ':rb_rune_fury:':    { label: 'Fury Rune' },
    ':rb_rune_mind:':    { label: 'Mind Rune' },
    ':rb_rune_order:':   { label: 'Order Rune' },
    ':rb_rune_chaos:':   { label: 'Chaos Rune' },
    ':rb_rune_calm:':    { label: 'Calm Rune' },
    ':rb_rune_body:':    { label: 'Body Rune' },
    ':rb_might:':   { label: 'Might' },
    ':rb_exhaust:': { label: 'Exhaust' },
  };

  const renderRiftboundSymbols = (text) => {
    if (!text || typeof text !== 'string') return text;
    const tokenRegex = /:rb_[a-z0-9_]+:/g;
    const parts = [];
    let lastIndex = 0;
    let match;
    while ((match = tokenRegex.exec(text)) !== null) {
      if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
      const token = match[0];
      const key = token.slice(1, -1);
      const sym = RIFTBOUND_SYMBOLS[token];
      if (sym) {
        parts.push(React.createElement('img', {
          key: key + '-' + match.index,
          src: '/images/riftbound-symbols/' + key + '.svg',
          alt: sym.label,
          title: sym.label,
          className: 'rb-symbol-img',
          style: { width: '1.1em', height: '1.1em', verticalAlign: 'middle', display: 'inline-block', margin: '0 1px' },
        }));
      } else {
        parts.push(token);
      }
      lastIndex = tokenRegex.lastIndex;
    }
    if (lastIndex < text.length) parts.push(text.slice(lastIndex));
    return parts.length ? parts : text;
  };
  const extractDescriptionText = (value, depth = 0) => {
    if (depth > 5 || value == null) return '';
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) {
      return value.map((item) => extractDescriptionText(item, depth + 1)).filter(Boolean).join('\n').trim();
    }
    if (typeof value === 'object') {
      const preferred = ['plain', 'text', 'description', 'effect', 'flavour', 'flavor', 'en', 'EN', 'rich', 'value'];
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
    
    // Handle JSON strings (including escaped JSON)
    if ((raw.startsWith('{') && raw.endsWith('}')) || (raw.startsWith('[') && raw.endsWith(']'))) {
      try {
        const parsed = JSON.parse(raw);
        const extracted = extractDescriptionText(parsed, depth + 1);
        if (extracted) return extracted;
      } catch {
        // Fall through to HTML/text handling.
      }
    }
    
    return stripHtmlToText(raw);
  };
  const resolveImageUrl = (candidate) => {
    if (!candidate) return '';
    const lang = String(candidate.language || 'EN').toLowerCase();
    const fromMap = candidate.imageUrls && typeof candidate.imageUrls === 'object'
      ? (candidate.imageUrls[lang] || candidate.imageUrls.en || candidate.imageUrls.EN || '')
      : '';
    return String(
      candidate.imageUrl
      || candidate.images?.normal
      || candidate.images?.large
      || candidate.images?.small
      || fromMap
      || ''
    ).trim();
  };

  const isNonVariantParenthetical = (value) => {
    const text = String(value || '').trim();
    if (!text) return true;
    // Keep collector-number / set-code style parentheticals as non-variant info.
    if (/^\d+$/.test(text)) return true;
    if (/^(?:[a-z]{1,4}\d{1,4}-\d{1,4}[a-z]?)$/i.test(text)) return true;
    return false;
  };

  // Generic variant suffix stripping: removes variant-like trailing parentheticals
  // across games (Parallel, Alternate Art, SP, future labels), while preserving
  // non-variant trailing identifiers like (015) or (OP01-024).
  const stripVariantSuffix = (name) => {
    const source = String(name || '').trim();
    if (!source) return '';
    return source.replace(/\s*\(([^)]+)\)\s*/g, (full, inner) => {
      return isNonVariantParenthetical(inner) ? full : ' ';
    }).replace(/\s+/g, ' ').trim();
  };

  // Key used to group sibling variants regardless of language.
  //   printKey → server-assigned stable print key (most reliable; set on all
  //              Pokémon cards once the anchor fires, also on MTG).
  //   MTG      → oracleId (same across all language prints of the same card)
  //   One Piece → apiId with @LANG suffix AND |variant-slug stripped, so
  //              "OP01-024", "OP01-024|parallel", "OP01-024|alternate-art"
  //              all resolve to the same group key "id:OP01-024".
  //   Fallback → English name + set
  const groupKeyFor = (c) => {
    if (!c) return '';
    if (c.groupId) return String(c.groupId);
    if (c.printKey) return c.printKey;
    if (c.oracleId) return `oracle:${c.oracleId}`;
    const apiId = String(c.apiId || '');
    if (apiId) return `id:${apiId.split('@')[0].split('|')[0]}`;
    const nameAnchor = stripVariantSuffix(c.englishName || c.name || '');
    return `name:${nameAnchor}|${c.setCode || c.set || ''}`;
  };

  // Consistent per-card identity key: base apiId (no @LANG suffix) + normalized
  // language. This collapses collection cards ("sv3pt5-245") and search results
  // ("sv3pt5-245@EN") for the same language into one entry, while keeping EN and
  // FR copies of the same print distinct.
  const cardPoolKey = (c) => {
    const explicit = String(c?.cardId || '').trim();
    if (explicit) return explicit;
    const raw = String(c?.apiId || '');
    const variantScoped = variantAwareApiId(raw);
    if (!variantScoped) return `${c?.name || ''}-${c?.setCode || c?.set || ''}`;
    const lang = String(c?.language || 'EN').toUpperCase();
    return `${variantScoped}@${lang}`;
  };

  // Compute sibling variants from the passed list (match by language-agnostic key,
  // or by identical English base-name+set for the legacy same-language case).
  const baseCardName = stripVariantSuffix(card.englishName || card.name);
  const cardSetCode = card.setCode || card.set || '';
  const cardGroupKey = groupKeyFor(card);
  const currentPoolKey = cardPoolKey(card);
  const baseCardType = normalizeType(card.typeLine || card.type || card.card_type || '');
  const baseCardNumber = String(card.number || card.localId || card.cardSetId || '').trim().toLowerCase();
  const requiresTypeMatch = String(card.game || '').toLowerCase() === 'one piece';

  // Build a merged pool with search-result variants first so ordering remains
  // stable while collection state updates after add/remove.
  // cardPoolKey normalizes @LANG so "sv3pt5-245" and "sv3pt5-245@EN" collapse to one.
  const seenPoolKeys = new Set();
  const siblingPool = [];
  for (const v of (variants || [])) {
    const k = cardPoolKey(v);
    if (!seenPoolKeys.has(k)) { seenPoolKeys.add(k); siblingPool.push(v); }
  }
  for (const c of (allCards || [])) {
    const k = cardPoolKey(c);
    if (!seenPoolKeys.has(k)) { seenPoolKeys.add(k); siblingPool.push(c); }
  }

  const siblings = siblingPool.filter(v => {
      const candidateType = normalizeType(v.typeLine || v.type || v.card_type || '');
      if (requiresTypeMatch && baseCardType && candidateType && baseCardType !== candidateType) return false;
      if (groupKeyFor(v) === cardGroupKey) return true;
      const candidateNumber = String(v.number || v.localId || v.cardSetId || '').trim().toLowerCase();
      const sameNumber = !baseCardNumber || !candidateNumber || baseCardNumber === candidateNumber;
    return stripVariantSuffix(v.englishName || v.name) === baseCardName &&
        (v.setCode || v.set || '') === cardSetCode &&
        sameNumber &&
        (!requiresTypeMatch || !baseCardType || !candidateType || baseCardType === candidateType);
  });
  // Ensure the current card is in the list (it might be from a collection, not search results)
  const allVariants = siblings.some(v => cardPoolKey(v) === currentPoolKey)
    ? siblings
    : [card, ...siblings];
  const variantIndex = allVariants.findIndex(v => cardPoolKey(v) === currentPoolKey);

  // Look up a card's actual collection entry so quantity/condition/_id reflect ownership.
  // Strips @LANG from apiId before comparing so search results ("sv3pt5-245@EN") match
  // collection cards saved without suffix ("sv3pt5-245"), and checks language too.
  function findCollectionEntry(ac) {
    if (!ac) return null;
    const acCardId = String(ac.cardId || '').trim();
    if (acCardId) {
      const byCardId = allCards.find(c => String(c.cardId || '').trim() === acCardId);
      if (byCardId) return byCardId;
    }
    const acVariantScoped = variantAwareApiId(ac.apiId);
    const acLang = String(ac.language || 'EN').toUpperCase();
    return allCards.find(c => {
      if (acVariantScoped && c.apiId) {
        const cVariantScoped = variantAwareApiId(c.apiId);
        const cLang = String(c.language || 'EN').toUpperCase();
        return cVariantScoped === acVariantScoped && cLang === acLang;
      }
      return ac.name === c.name && (ac.set || ac.setCode) && (ac.set === c.set || ac.setCode === c.setCode) && ac.game === c.game;
    }) || null;
  }

  function resolveCardState(ac) {
    const entry = findCollectionEntry(ac);
    const src = entry || ac;
    return {
      listId:    src.listId || defaultListId || lists[0]?.id || '',
      quantity:  Math.max(0, Number(src.quantity) || 0),
      condition: src.condition || 'NM',
      priority:  src.priority  || 'medium',
      _id:       src._id       || null,
    };
  }

  const [activeIdx, setActiveIdx] = useState(Math.max(0, variantIndex));
  const activeCard = allVariants[activeIdx] || card;

  const initial = resolveCardState(card);
  const [selectedListId, setSelectedListId] = useState(initial.listId);
  const [quantity, setQuantity] = useState(initial.quantity);
  const [condition, setCondition] = useState(initial.condition);
  const [priority, setPriority] = useState(initial.priority);
  const [adding, setAdding] = useState(false);
  const [localId, setLocalId] = useState(initial._id);
  const [linkReported, setLinkReported] = useState(false);
  const [linkReporting, setLinkReporting] = useState(false);
  const [enrichedCard, setEnrichedCard] = useState(null);
  const [enriching, setEnriching] = useState(false);
  const [providerMarketPriceDisplay, setProviderMarketPriceDisplay] = useState('');

  // Reset all form state when the card prop changes (new card opened)
  useEffect(() => {
    const startIdx = Math.max(0, variantIndex);
    const ac = allVariants[startIdx] || card;
    const s = resolveCardState(ac);
    setActiveIdx(startIdx);
    setSelectedListId(s.listId);
    setQuantity(s.quantity);
    setCondition(s.condition);
    setPriority(s.priority);
    setAdding(false);
    setLocalId(s._id);
    setLinkReported(false);
    setLinkReporting(false);
  }, [card, defaultListId]);

  // Sync form state when navigating to a different variant (‹ ›)
  function navigateToVariant(newIdx) {
    const ac = allVariants[newIdx] || card;
    const s = resolveCardState(ac);
    setActiveIdx(newIdx);
    setSelectedListId(s.listId);
    setQuantity(s.quantity);
    setCondition(s.condition);
    setPriority(s.priority);
    setAdding(false);
    setLocalId(s._id);
    setLinkReported(false);
  }

function chooseBestEnrichedCard(target, results) {
  if (!Array.isArray(results) || !results.length) return null;
  const targetApiId = String(target?.apiId || "").trim();
  const targetPrintKey = String(target?.printKey || "").trim();
  const targetLang = normalizeLang(target?.language);
  const targetName = normalizeName(target?.name || target?.englishName);
  const targetSetCode = String(target?.setCode || "").trim().toLowerCase();
  const targetSet = String(target?.set || "").trim().toLowerCase();
  const targetNumber = String(target?.number || "").trim().toLowerCase();

  const scored = results.map((candidate) => {
    let score = 0;
    const candApiId = String(candidate?.apiId || "").trim();
    const candLang = normalizeLang(candidate?.language);
    const candName = normalizeName(candidate?.name || candidate?.englishName);
    const candSetCode = String(candidate?.setCode || "").trim().toLowerCase();
    const candSet = String(candidate?.set || "").trim().toLowerCase();
    const candNumber = String(candidate?.number || "").trim().toLowerCase();
    const candPrintKey = String(candidate?.printKey || "").trim();

    // Exact variant match (apiId identical) → huge bonus
    if (targetApiId && candApiId && targetApiId === candApiId) score += 500;
    else if (targetApiId && candApiId) {
      // Base match (same base id) → 120
      if (baseApiId(targetApiId) === baseApiId(candApiId)) score += 120;
    }
    if (targetPrintKey && candPrintKey && targetPrintKey === candPrintKey) score += 100;
    if (targetLang && candLang && targetLang === candLang) score += 20;
    if (targetName && candName && targetName === candName) score += 40;
    if (targetSetCode && candSetCode && targetSetCode === candSetCode) score += 18;
    if (!targetSetCode && targetSet && candSet && targetSet === candSet) score += 12;
    if (targetNumber && candNumber && targetNumber === candNumber) score += 14;
    if (hasText(candidate?.typeLine)) score += 3;
    if (hasText(candidate?.description)) score += 3;
    const strongIdentityMatch =
      (targetApiId && candApiId && targetApiId === candApiId) ||
      (targetPrintKey && candPrintKey && targetPrintKey === candPrintKey) ||
      (
        targetSetCode && candSetCode && targetSetCode === candSetCode &&
        targetNumber && candNumber && targetNumber === candNumber &&
        (!targetLang || !candLang || targetLang === candLang)
      );
    return { candidate, score, strongIdentityMatch };
  });

  scored.sort((a, b) => b.score - a.score);
    // Only accept if the best has a strong identity match and a positive score
    return scored[0]?.strongIdentityMatch && scored[0]?.score > 0 ? scored[0].candidate : null;
  }

  // Fill sparse collection cards with catalog/search metadata for display only.
  useEffect(() => {
    let cancelled = false;
    setEnrichedCard(null);

    const needsEnrichment = !hasText(activeCard?.typeLine)
      || !hasText(activeCard?.rarity)
      || !hasText(activeCard?.number)
      || !hasText(activeCard?.setCode)
      || !hasText(extractDescriptionText(activeCard?.description))
      || !hasText(resolveImageUrl(activeCard));
    if (!needsEnrichment || typeof API?.searchCards !== 'function') return;

    const preciseQuery = [activeCard?.setCode || activeCard?.set, activeCard?.number]
      .filter(Boolean)
      .join(' ')
      .trim();
    const fallbackQuery = [activeCard?.englishName || activeCard?.name, activeCard?.setCode || activeCard?.set, activeCard?.number]
      .filter(Boolean)
      .join(' ')
      .trim();
    const query = preciseQuery || fallbackQuery;
    if (!query) return;

    (async () => {
      setEnriching(true);
      try {
        let results = await API.searchCards(query, activeCard?.game || 'MTG', false);
        let best = chooseBestEnrichedCard(displayCard, results);
        if (!best && fallbackQuery && fallbackQuery !== query) {
          results = await API.searchCards(fallbackQuery, activeCard?.game || 'MTG', false);
          best = chooseBestEnrichedCard(displayCard, results);
        }
        if (cancelled) return;
        setEnrichedCard(best || null);
      } catch {
        if (!cancelled) setEnrichedCard(null);
      } finally {
        if (!cancelled) setEnriching(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeCard?.apiId, activeCard?.name, activeCard?.game, activeCard?.setCode, activeCard?.set, activeCard?.number, activeCard?.language]);

  const displayCard = {
    ...enrichedCard,
    ...activeCard,
    name: stripVariantSuffix(hasText(enrichedCard?.name) ? enrichedCard.name : (activeCard?.name || '')),
    set: hasText(enrichedCard?.set) ? enrichedCard.set : (activeCard?.set || ''),
    setCode: hasText(enrichedCard?.setCode) ? enrichedCard.setCode : (activeCard?.setCode || ''),
    number: hasText(enrichedCard?.number) ? enrichedCard.number : (activeCard?.number || ''),
    rarity: hasText(enrichedCard?.rarity) ? enrichedCard.rarity : (activeCard?.rarity || ''),
    typeLine: hasText(enrichedCard?.typeLine) ? enrichedCard.typeLine : (activeCard?.typeLine || ''),
    description: hasText(extractDescriptionText(enrichedCard?.description))
      ? extractDescriptionText(enrichedCard?.description)
      : extractDescriptionText(activeCard?.description || ''),
    imageUrl: (enrichedCard && String(enrichedCard.apiId || "") === String(activeCard.apiId || "") ? resolveImageUrl(enrichedCard) : resolveImageUrl(activeCard)),
    printKey: hasText(enrichedCard?.printKey) ? enrichedCard.printKey : (activeCard?.printKey || ''),
    englishName: hasText(enrichedCard?.englishName) ? enrichedCard.englishName : (activeCard?.englishName || ''),
    cardmarketUrl: hasText(enrichedCard?.cardmarketUrl) ? enrichedCard.cardmarketUrl : (activeCard?.cardmarketUrl || ''),
    apiId: hasText(enrichedCard?.apiId) ? enrichedCard.apiId : (activeCard?.apiId || ''),
    marketPrice: activeCard?.price ?? activeCard?.marketPrice ?? activeCard?.market_price ?? enrichedCard?.marketPrice ?? enrichedCard?.market_price ?? null,
    marketPriceCurrency: activeCard?.marketPriceCurrency || activeCard?.market_price_currency || enrichedCard?.marketPriceCurrency || enrichedCard?.market_price_currency || '',
    marketPriceSource: activeCard?.marketPriceSource || activeCard?.market_price_source || enrichedCard?.marketPriceSource || enrichedCard?.market_price_source || '',
    // Pass priceHistory through so PriceTrend can render a time-series line chart.
    // activeCard owns this - enrichedCard is a search result and will not have it.
    priceHistory: activeCard?.priceHistory || null,
    price: activeCard?.price || null,
  };

  const marketPriceNumber = Number(displayCard.marketPrice);
  const selectedCurrencyMeta = getDisplayCurrencyMeta(currency);
  const sourceCurrencyCode = normalizeCurrencyCode(displayCard.marketPriceCurrency || 'USD');
  const convertedMarketPrice = convertCurrencyAmount(
    marketPriceNumber,
    sourceCurrencyCode,
    selectedCurrencyMeta.code,
    exchangeRates
  );
  const marketPriceDisplay = Number.isFinite(marketPriceNumber) && marketPriceNumber > 0
    ? `${formatDisplayCurrency(convertedMarketPrice, currency)}${displayCard.marketPriceSource ? ` (${displayCard.marketPriceSource})` : ''}`
    : '';

  useEffect(() => {
    let cancelled = false;

    if (marketPriceDisplay) {
      setProviderMarketPriceDisplay('');
      return () => {
        cancelled = true;
      };
    }

    const apiId = String(displayCard.apiId || '').trim();
    const game = String(displayCard.game || '').trim();
    const name = String(displayCard.name || '').trim();
    const setCode = String(displayCard.setCode || '').trim();
    if (!game || !apiId || !name) {
      setProviderMarketPriceDisplay('');
      return () => {
        cancelled = true;
      };
    }

    const firstNumeric = (...values) => {
      for (const value of values) {
        const parsed = Number(value);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
      return null;
    };

    const pickPriceFromPayload = (payload = {}) => {
      const sources = Array.isArray(payload.sources) ? payload.sources : [];
      for (const sourceName of sources) {
        const sourcePayload = payload[sourceName] || {};
        const variantsMap = sourcePayload.variants && typeof sourcePayload.variants === 'object'
          ? sourcePayload.variants
          : {};
        for (const variantData of Object.values(variantsMap)) {
          const variant = variantData && typeof variantData === 'object' ? variantData : {};
          const market = firstNumeric(
            variant.market,
            variant.trend,
            variant.avg7,
            variant.avg1,
            variant.avg30,
            variant.avg,
            variant.low,
            variant.marketPrice,
            variant.inventoryPrice,
            variant.cardmarketTrend,
            variant.cardmarketAvg7,
            variant.cardmarketAvg1,
            variant.cardmarketAvg30,
            variant.tcgplayerMarketUsd
          );
          if (market === null) continue;
          return {
            value: market,
            currency: normalizeCurrencyCode(sourcePayload.currency || (sourceName === 'cardmarket' ? 'EUR' : 'USD')),
            source: sourceName,
          };
        }
      }
      return null;
    };

    (async () => {
      try {
        const params = new URLSearchParams({ game, name, apiId, setCode });
        const response = await fetch(`/api/card-prices?${params.toString()}`);
        if (!response.ok) return;
        const payload = await response.json();
        if (cancelled) return;
        const resolved = pickPriceFromPayload(payload);
        if (!resolved) {
          setProviderMarketPriceDisplay('');
          return;
        }
        const converted = convertCurrencyAmount(
          resolved.value,
          resolved.currency,
          selectedCurrencyMeta.code,
          exchangeRates
        );
        setProviderMarketPriceDisplay(
          `${formatDisplayCurrency(converted, currency)}${resolved.source ? ` (${resolved.source})` : ''}`
        );
      } catch {
        if (!cancelled) setProviderMarketPriceDisplay('');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [marketPriceDisplay, displayCard.apiId, displayCard.game, displayCard.name, displayCard.setCode, currency, exchangeRates, selectedCurrencyMeta.code]);

  async function handleListChange(nextListId) {
    let newListId = String(nextListId || '');

    if (newListId === CREATE_LIST_OPTION) {
      if (typeof onRequestCreateList === 'function') {
        const created = await onRequestCreateList({ makeActive: false, isPrivate: false });
        if (!created?.id) return;
        newListId = String(created.id);
      } else if (typeof onCreateList === 'function') {
        return;
      } else {
        return;
      }
    }

    if (newListId === selectedListId) return;

    const previousListId = selectedListId;
    setSelectedListId(newListId);

    // Only move persisted owned cards automatically.
    if (!newListId || !localId || quantity <= 0 || typeof onAddCard !== 'function') return;

    setAdding(true);
    try {
      const cardForMove = { ...activeCard, _id: localId };
      const saved = await onAddCard(cardForMove, newListId, {
        quantity: String(quantity),
        condition,
        priority,
      });
      if (!saved) {
        setSelectedListId(previousListId);
        return;
      }
      if (saved?._id) setLocalId(saved._id);
      if (saved?.listId) setSelectedListId(saved.listId);
    } finally {
      setAdding(false);
    }
  }

  async function handleStep(newQty) {
    if (!selectedListId) return;
    setQuantity(newQty);
    setAdding(true);
    try {
      if (newQty <= 0) {
        const removeFromId = activeCard.listId || selectedListId;
        if (typeof onRemoveCard === 'function') await onRemoveCard({ ...activeCard, _id: localId }, removeFromId);
        setLocalId(null);
      } else {
        const cardForAdd = localId ? { ...activeCard, _id: localId } : { ...activeCard, _id: undefined };

        const saved = typeof onAddCard === 'function' ? await onAddCard(cardForAdd, selectedListId, { quantity: String(newQty), condition, priority }) : null;
        if (saved?._id) setLocalId(saved._id);
      }
    } finally {
      setAdding(false);
    }
  }
  const selectedList = lists.find((list) => list.id === selectedListId) || null;
  const isWishlistTarget = !!selectedList?.isWishlist || String(selectedList?.name || '').toLowerCase() === 'wishlist';

  const cardmarketGamePath = {
    MTG: 'Magic',         mtg: 'Magic',
    'Pokémon': 'Pokemon', pokemon: 'Pokemon',
    Lorcana: 'Lorcana',   lorcana: 'Lorcana',
    Riftbound: 'Riftbound', riftbound: 'Riftbound',
    'One Piece': 'OnePiece', onepiece: 'OnePiece',
    }[displayCard.game] || 'Magic';

  const cardmarketQuery = [displayCard.name, displayCard.setCode || displayCard.set].filter(Boolean).join(' ').trim();
  const cardmarketUrl = displayCard.cardmarketUrl || `https://www.cardmarket.com/en/${cardmarketGamePath}/Products/Search?searchString=${encodeURIComponent(cardmarketQuery)}`;

  async function handleReportBrokenLink(e) {
    e.preventDefault();
    if (linkReported || linkReporting) return;
    setLinkReporting(true);
    try {
      await fetch('/api/broken-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          game: displayCard.game || '',
          cardName: displayCard.name || '',
          setCode: displayCard.setCode || displayCard.set || '',
          cardmarketUrl,
        }),
      });
      setLinkReported(true);
    } finally {
      setLinkReporting(false);
    }
  }

  const details = [
    { label: 'Name', value: displayCard.name },
    { label: 'Set', value: displayCard.set },
    { label: 'Set Code', value: displayCard.setCode },
    { label: 'Number', value: displayCard.number },
    { label: 'Rarity', value: displayCard.rarity },
    { label: 'Type', value: displayCard.typeLine },
    { label: 'Color', value: (() => {
      if (Array.isArray(displayCard.domains) && displayCard.domains.length) return displayCard.domains.join(' / ');
      if (Array.isArray(displayCard.colors) && displayCard.colors.length) return displayCard.colors.join(' / ');
      return displayCard.color || '';
    })() },
    { label: displayCard.game === 'Riftbound' ? 'Energy' : displayCard.game === 'Lorcana' ? 'Ink Cost' : displayCard.game === 'MTG' ? 'Mana Value' : displayCard.game === 'Pokémon' ? 'Energy Cost' : 'Cost',
      value: displayCard.cost != null ? String(displayCard.cost) : '' },
    { label: displayCard.game === 'Riftbound' ? 'Might' : displayCard.game === 'Pokémon' ? 'HP' : displayCard.game === 'Lorcana' ? 'Strength' : 'Power',
      value: displayCard.power != null ? String(displayCard.power) : '' },
    { label: 'Language', value: displayCard.language && displayCard.language !== 'EN' ? displayCard.language : '' },
    { label: 'Image', value: displayCard.imageFallbackUsed ? `Fallback (${displayCard.imageFallbackLabel || displayCard.imageLanguage || 'EN'})` : '' },
    { label: 'Foil', value: displayCard.foil ? 'Yes' : '' },
    { label: 'Market Price', value: marketPriceDisplay || providerMarketPriceDisplay },
    { label: 'Priority', value: displayCard.priority },
    { label: 'Max Price', value: displayCard.maxPrice ? String(displayCard.maxPrice) : '' },
  ].filter(item => String(item.value || '').trim());

  const description = displayCard.description || '';
  const notes = String(displayCard.notes || '').trim();

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal card-details-modal">
        <div className="card-details-head">
          <div className="head-nav">
          <h2>Card Details</h2>
          {allVariants.length > 1 && (() => {
            const curLang = String(activeCard.language || 'EN').toUpperCase();
            const sameLangIdxs = allVariants
              .map((v, i) => ({ v, i }))
              .filter(({ v }) => String(v.language || 'EN').toUpperCase() === curLang)
              .map(({ i }) => i);
            const pos = sameLangIdxs.indexOf(activeIdx);
            const prevIdx = pos > 0 ? sameLangIdxs[pos - 1] : -1;
            const nextIdx = pos >= 0 && pos < sameLangIdxs.length - 1 ? sameLangIdxs[pos + 1] : -1;
            if (sameLangIdxs.length < 2) return null;
            return (
              <div className="variant-nav-arrows">
                <button className="variant-nav-btn" onClick={() => prevIdx >= 0 && navigateToVariant(prevIdx)} disabled={prevIdx < 0} title="Previous variant (same language)">‹</button>
                <span className="variant-nav-label">{activeCard.name}{curLang !== 'EN' ? ` · ${curLang}` : ''}</span>
                <button className="variant-nav-btn" onClick={() => nextIdx >= 0 && navigateToVariant(nextIdx)} disabled={nextIdx < 0} title="Next variant (same language)">›</button>
              </div>
            );
          })()}
          {allVariants.length > 1 && (() => {
            const LANG_BUTTONS = [
              { code: 'EN', label: 'EN' },
              { code: 'JP', label: 'JP' },
              { code: 'CN', label: 'CN' },
              { code: 'KR', label: 'KR' },
              { code: 'DE', label: 'DE' },
              { code: 'FR', label: 'FR' },
              { code: 'IT', label: 'IT' },
              { code: 'ES', label: 'ES' },
              { code: 'PT', label: 'PT' },
            ];
            const normLang = (v) => String(v.language || 'EN').toUpperCase();
            const langIndices = {};
            allVariants.forEach((v, i) => {
              const l = normLang(v);
              if (!langIndices[l]) langIndices[l] = [];
              langIndices[l].push(i);
            });
            const activeLang = normLang(activeCard);
            const handleLangClick = (code) => {
              const idxs = langIndices[code];
              if (!idxs || !idxs.length) return;
              if (code === activeLang && idxs.length > 1) {
                const pos = idxs.indexOf(activeIdx);
                navigateToVariant(idxs[(pos + 1) % idxs.length]);
              } else {
                navigateToVariant(idxs[0]);
              }
            };
            // Include any unexpected language codes present in data as extra buttons
            const extraLangs = Object.keys(langIndices).filter(l => !LANG_BUTTONS.some(b => b.code === l));
            const buttons = [...LANG_BUTTONS, ...extraLangs.map(l => ({ code: l, label: l }))];
            return (
              <div className="variant-nav">
                {buttons.map(b => {
                  const available = !!(langIndices[b.code] && langIndices[b.code].length);
                  const isActive = b.code === activeLang;
                  const count = available ? langIndices[b.code].length : 0;
                  return (
                    <button
                      key={b.code}
                      className={`variant-lang-btn${isActive ? ' active' : ''}`}
                      onClick={() => handleLangClick(b.code)}
                      disabled={!available}
                      title={available ? (count > 1 ? `${b.label} (${count} prints - click to cycle)` : b.label) : `${b.label} (not available)`}
                    >{b.label}{count > 1 ? <sup>{count}</sup> : null}</button>
                  );
                })}
              </div>
            );
          })()}
          </div>
          <div className="head-sub">
            <a className="market-link" href={cardmarketUrl} target="_blank" rel="noopener noreferrer">↗ Cardmarket</a>
            <button
              className="btn-link-report"
              onClick={handleReportBrokenLink}
              disabled={linkReported || linkReporting}
              title="Report this Cardmarket link as broken"
            >{linkReported ? '✓ Reported' : linkReporting ? '…' : '⚑ Broken link?'}</button>
            <button className="btn-close-sticky" onClick={onClose} title="Close">✕</button>
          </div>
        </div>

        <div className="card-details-content">
          <div className="card-details-image-wrap">
            <CardImage card={displayCard} />
          </div>

          {typeof onAddCard === 'function' ? (
          <div className="card-details-add-panel">
            <div className="card-details-label">Add To Collection</div>
            <div className="field-row">
              <div className="field">
                <label>List</label>
                <select value={selectedListId} onChange={e => handleListChange(e.target.value)}>
                  <option value="">Select a list…</option>
                  {lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
                  <option value={CREATE_LIST_OPTION}>+ Create new list...</option>
                </select>
              </div>
              <div className="field">
                <label>Condition</label>
                <select value={condition} onChange={e => setCondition(e.target.value)}>
                  {CONDITIONS.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </div>
            </div>
            {isWishlistTarget ? (
              <div className="field">
                <label>Priority</label>
                <select value={priority} onChange={e => setPriority(e.target.value)}>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
            ) : null}
            <div className="field">
              <label>{adding ? 'Saving...' : ''}</label>
              <div className="qty-stepper">
                <button type="button" className="qty-btn" onClick={() => handleStep(Math.max(0, quantity - 1))}>−</button>
                <div className="qty-stepper-status">
                  <span className="qty-owned-label">{quantity > 0 ? 'Owned' : 'Not Owned'}</span>
                  {quantity > 0 && <span className="qty-owned-amount">Amount: {quantity}</span>}
                </div>
                <button type="button" className="qty-btn" onClick={() => handleStep(quantity + 1)}>+</button>
              </div>
            </div>
          </div>
        ) : null}

          <PriceTrend card={displayCard} currency={currency} exchangeRates={exchangeRates} />

          {enriching ? <div className="card-details-value" style={{ marginBottom: 8 }}>Loading full card metadata…</div> : null}

          <div className="card-details-grid">
            {details.map(item => (
              <div key={item.label} className="card-details-row">
                <div className="card-details-label">{item.label}</div>
                <div className="card-details-value">{item.value}</div>
              </div>
            ))}
          </div>
        </div>

        {description ? (
          <div className="card-details-notes">
            <div className="card-details-label">Description</div>
            <div className="card-details-value">{card.game === 'Riftbound' ? renderRiftboundSymbols(description) : description}</div>
          </div>
        ) : null}

        {notes ? (
          <div className="card-details-notes">
            <div className="card-details-label">Notes</div>
            <div className="card-details-value">{notes}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}