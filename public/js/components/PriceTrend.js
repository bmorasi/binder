// ─── PriceTrend ───────────────────────────────────────────────────────────────
// Fetches price data from /api/card-prices and renders a Chart.js chart.

function PriceTrend({ card, currency = 'usd', exchangeRates = null }) {
  const [data, setData]       = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const [source, setSource]   = React.useState(null);
  const [variant, setVariant] = React.useState(null);
  const canvasRef  = React.useRef(null);
  const chartRef   = React.useRef(null);
  const fetchedKey = React.useRef(null);

  function getRawVariantSuffix(apiId) {
    if (!apiId) return '';
    const pipe = apiId.lastIndexOf('|');
    return pipe !== -1 ? apiId.slice(pipe + 1).toLowerCase() : '';
  }

  function normalizeVariantToken(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .replace(/-l(?:-standard)?$/, '')
      .replace(/-standard$/, '');
  }

  React.useEffect(() => {
    if (!card?.game || !card?.name) return;
    const key = `${card.game}|${card.apiId || card.name}|${card.setCode || ''}`;
    if (fetchedKey.current === key) return;
    fetchedKey.current = key;

    let cancelled = false;
    setLoading(true);
    setData(null);
    setSource(null);
    setVariant(null);

    const hasVariant = card.apiId && card.apiId.includes('|');
    let cardLevel = hasVariant ? null : normalizeCardPriceData(card);

    if (cardLevel) {
      setData(cardLevel);
      const first = cardLevel.sources?.[0] || null;
      setSource(first);
      setVariant(first ? Object.keys(cardLevel[first]?.variants || {})[0] || null : null);
      setLoading(false);
      return () => { cancelled = true; };
    }

    const params = new URLSearchParams({ game: card.game, name: card.name });
    if (card.apiId) params.set('apiId', card.apiId);
    if (card.setCode) params.set('setCode', card.setCode);

    fetch(`/api/card-prices?${params}`)
      .then(r => r.ok ? r.json() : { sources: [] })
      .then(d => {
        if (cancelled) return;

        const variantSuffix = getRawVariantSuffix(card.apiId);
        const artKeywords = ['alternate', 'parallel', 'manga', 'wanted', 'sp', 'treasure', 'golden', 'promo'];

        if (variantSuffix) {
          const segments = variantSuffix.split('-');
          const finish   = segments[0] || '';
          const hasArt   = artKeywords.some(kw => variantSuffix.includes(kw));
          const normalizedSuffix = normalizeVariantToken(variantSuffix);

          const filteredSources = d.sources.filter(src => {
            const payload = d[src];
            if (!payload?.variants) return false;
            let kept = {};

            // Prefer strict token matching so the chart reflects only the selected print variant.
            Object.entries(payload.variants).forEach(([vKey, val]) => {
              const normalizedKey = normalizeVariantToken(vKey);
              if (normalizedKey === normalizedSuffix) {
                kept[vKey] = val;
              }
            });

            if (!Object.keys(kept).length) {
              Object.entries(payload.variants).forEach(([vKey, val]) => {
                const normalizedKey = normalizeVariantToken(vKey);
                if (normalizedKey.includes(normalizedSuffix) || normalizedSuffix.includes(normalizedKey)) {
                  kept[vKey] = val;
                }
              });
            }

            if (!Object.keys(kept).length) {
              Object.entries(payload.variants).forEach(([vKey, val]) => {
                const lowerKey = vKey.toLowerCase();

                if (hasArt) {
                  const found = artKeywords.filter(kw => lowerKey.includes(kw));
                  if (found.length && found.some(kw => variantSuffix.includes(kw))) {
                    kept[vKey] = val;
                  }
                } else {
                  if (finish === 'normal') {
                    if (lowerKey === 'normal' || lowerKey === 'normal-normal') {
                      kept[vKey] = val;
                    }
                  } else {
                    if (lowerKey.includes(finish)) {
                      kept[vKey] = val;
                    }
                  }
                }
              });
            }

            if (Object.keys(kept).length) {
              d[src] = { ...payload, variants: kept };
              return true;
            }
            return false;
          });

          if (filteredSources.length) {
            d = { ...d, sources: filteredSources };
          } else {
            d = { sources: [] };
          }
        }

        setData(d.sources.length ? d : null);
  const firstSrc = d.sources?.find(src => src !== 'history') || d.sources?.[0] || null;
        setSource(firstSrc);

        let initialVariant = null;
        if (firstSrc && d[firstSrc]?.variants) {
          const variantKeys = Object.keys(d[firstSrc].variants);
          if (firstSrc === 'history') {
            const suffix = getRawVariantSuffix(card.apiId);
            if (suffix) {
              const normalize = (str) => str.toLowerCase().replace(/-l(?:-standard)?/, '').replace(/-standard/, '').replace(/^-+|-+$/g, '');
              const normSuffix = normalize(suffix);
              let matched = variantKeys.find(key => normalize(key) === normSuffix);
              if (!matched) matched = variantKeys.find(key => normalize(key).includes(normSuffix) || normSuffix.includes(normalize(key)));
              initialVariant = matched || variantKeys[0];
            } else {
              initialVariant = variantKeys[0];
            }
          } else {
            const suffix = getRawVariantSuffix(card.apiId);
            if (suffix) {
              let matched = variantKeys.find(key => key === suffix);
              if (!matched) matched = variantKeys.find(key => key.includes(suffix) || suffix.includes(key));
              initialVariant = matched || variantKeys[0];
            } else {
              initialVariant = variantKeys[0];
            }
          }
        }
        setVariant(initialVariant);
        setLoading(false);
      })
      .catch(() => { if (!cancelled) { setData(null); setLoading(false); } });

    return () => { cancelled = true; };
  }, [card?.apiId, card?.name, card?.game, card?.setCode]);

  // ── Rebuild chart when source/variant/data changes ────────────────────
  React.useEffect(() => {
    if (chartRef.current) { chartRef.current.destroy(); chartRef.current = null; }
    if (!canvasRef.current || !source || !data?.[source]) return;
    if (typeof Chart === 'undefined') return;

    const sourceData = data[source];
    if (!variant || !sourceData?.variants?.[variant]) return;

    const vData = sourceData.variants[variant];
    const { labels, values, currency: rawCurrency } = priceTrendBuildChartData(source, vData);
    if (!values.length) return;

    const selectedCurrencyMeta = getDisplayCurrencyMeta(currency);
    const inferredSourceCurrency = rawCurrency
      || sourceData?.currency
      || ((source === 'tcgdex' && priceTrendHasCardmarketAggregates(vData)) ? 'EUR' : 'USD');
    const sourceCurrencyCode = normalizeCurrencyCode(inferredSourceCurrency);
    const convertedValues = values.map((value) => convertCurrencyAmount(value, sourceCurrencyCode, selectedCurrencyMeta.code, exchangeRates));
    const currencySymbol = selectedCurrencyMeta.symbol;
    const currencyDecimals = selectedCurrencyMeta.decimals;

    const isLine = (source === 'history') || (source === 'optcgapi') || priceTrendIsLineSource(source, vData);
    const ctx = canvasRef.current.getContext('2d');
    chartRef.current = new Chart(ctx, {
      type: isLine ? 'line' : 'bar',
      data: {
        labels,
        datasets: [{
          label: currencySymbol,
          data: convertedValues,
          borderColor: '#7c6ff7',
          backgroundColor: isLine ? 'rgba(124,111,247,0.12)' : 'rgba(124,111,247,0.65)',
          tension: 0.35,
          fill: isLine,
          pointRadius: 5,
          pointHoverRadius: 7,
          borderWidth: 2,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${currencySymbol}${Number(ctx.parsed.y).toFixed(currencyDecimals)}` } } },
        scales: {
          y: { beginAtZero: isLine, ticks: { color: '#999', callback: v => `${currencySymbol}${Number(v).toFixed(currencyDecimals)}` }, grid: { color: 'rgba(255,255,255,0.06)' } },
          x: { ticks: { color: '#999' }, grid: { display: false } },
        },
      },
    });
  }, [source, variant, data, currency, exchangeRates]);

  React.useEffect(() => () => { if (chartRef.current) { chartRef.current.destroy(); chartRef.current = null; } }, []);

  if (loading) return <div className="price-trend-loading">Loading prices…</div>;
  if (!data || !data.sources?.length) return null;

  const visibleSources = data.sources.filter(s => {
    if (s !== 'history') return true;
    const providerSource = data.history?.source;
    return !providerSource || !data.sources.includes(providerSource);
  });
  const sourceData = source ? data[source] : null;
  const variantData = sourceData?.variants?.[variant] ?? null;
  const variantKeys = (sourceData && sourceData.variants) ? Object.keys(sourceData.variants) : [];

  function handleSourceChange(s) {
    setSource(s);
    const newVariantKeys = Object.keys(data[s]?.variants || {});
    setVariant(newVariantKeys[0] || null);
  }

  return (
    <div className="price-trend-wrap">
      <div className="price-trend-header">
        <span className="card-details-label">Price Data</span>
        <div className="price-trend-source-tabs">
          {visibleSources.map(s => (
            <button key={s} className={`price-source-tab${source === s ? ' active' : ''}`} onClick={() => handleSourceChange(s)}>
              {priceTrendSourceLabel(s, data[s]?.source)}
            </button>
          ))}
        </div>
      </div>
      {variantKeys.length > 1 && (
        <div className="price-trend-variant-tabs">
          {variantKeys.map(v => (
            <button key={v} className={`price-variant-tab${variant === v ? ' active' : ''}`} onClick={() => setVariant(v)}>
              {priceTrendFormatVariant(v)}
            </button>
          ))}
        </div>
      )}
      <div className="price-trend-chart-wrap"><canvas ref={canvasRef} /></div>
      {variantData && (
        <div className="price-trend-stats">
          {priceTrendBuildStats(source, variantData, { currency, exchangeRates, sourceCurrency: sourceData?.currency }).map(({ label, value }) => (
            <div key={label} className="price-stat"><span>{label}</span><strong>{value}</strong></div>
          ))}
          {sourceData?.updatedAt && <div className="price-stat price-stat-updated"><span>Updated</span><strong>{priceTrendFormatDate(sourceData.updatedAt)}</strong></div>}
        </div>
      )}
    </div>
  );
}

// ── Card-level price normalizer ───────────────────────────────────────────────
function normalizeCardPriceData(card) {
  const history = Array.isArray(card?.priceHistory) ? card.priceHistory : [];

  if (history.length >= 2) {
    const currency = history[history.length - 1]?.currency || '';
    const source   = history[history.length - 1]?.source   || 'history';
    return {
      sources: ['history'],
      history: {
        variants: {
          trend: history.map(h => ({
            recordedAt: h.recordedAt,
            market:     h.market,
          })),
        },
        currency,
        source,
        updatedAt: history[history.length - 1]?.recordedAt || null,
      },
    };
  }

  const flatPrice    = typeof card?.marketPrice === 'number' ? card.marketPrice : null;
  const flatCurrency = card?.marketPriceCurrency || '';
  const flatSource   = card?.marketPriceSource   || '';

  if (flatPrice > 0 && flatSource) {
    return {
      sources: [flatSource],
      [flatSource]: {
        variants: { normal: { market: flatPrice } },
        updatedAt: null,
        currency: flatCurrency,
      },
    };
  }

  const raw = card?.price?.sources;
  if (!raw || typeof raw !== 'object') return null;

  const sourceNames = Object.keys(raw).filter(k => raw[k] && typeof raw[k] === 'object');
  if (!sourceNames.length) return null;

  const out = { sources: [] };
  for (const src of sourceNames) {
    const { updatedAt, currency, ...priceFields } = raw[src];
    const variantData = Object.fromEntries(
      Object.entries(priceFields).filter(([, v]) => typeof v === 'number' && v > 0)
    );
    if (!Object.keys(variantData).length) continue;
    out[src] = {
      variants: { normal: variantData },
      updatedAt: updatedAt || card.price?.updatedAt || null,
      currency: currency || (src === 'cardmarket' ? 'EUR' : 'USD'),
    };
    out.sources.push(src);
  }

  return out.sources.length ? out : null;
}

// Cardmarket figures to show. Normal cards have trend and 1/7/30-day averages. Rare or new
// cards often have none of those, only foil sales or a lowest listing, so fall back to those
// (and finally the stored market value) instead of showing an empty panel.
function priceTrendCardmarketPoints(vData) {
  const pick = (...vals) => vals.find(v => typeof v === 'number' && v > 0) ?? null;
  const main = [
    { label: '30d avg', stat: '30d Avg', val: pick(vData.avg30, vData.cardmarketAvg30) },
    { label: '7d avg',  stat: '7d Avg',  val: pick(vData.avg7,  vData.cardmarketAvg7)  },
    { label: '1d avg',  stat: '1d Avg',  val: pick(vData.avg1,  vData.cardmarketAvg1)  },
    { label: 'Today',   stat: 'Trend',   val: pick(vData.trend, vData.cardmarketTrend) },
  ].filter(p => p.val != null);
  if (main.length) return main;
  const foil = [
    { label: 'Foil 30d', stat: 'Foil 30d Avg', val: pick(vData.cardmarketAvg30Foil) },
    { label: 'Foil 7d',  stat: 'Foil 7d Avg',  val: pick(vData.cardmarketAvg7Foil)  },
    { label: 'Foil avg', stat: 'Foil Avg',     val: pick(vData.cardmarketAvgFoil)   },
    { label: 'Foil trend', stat: 'Foil Trend', val: pick(vData.cardmarketTrendFoil) },
  ].filter(p => p.val != null);
  const low = [
    { label: 'Lowest', stat: 'Lowest listing', val: pick(vData.cardmarketLow) },
    { label: 'Foil low', stat: 'Lowest foil', val: pick(vData.cardmarketLowFoil) },
  ].filter(p => p.val != null);
  const out = [...foil, ...low];
  if (out.length) return out;
  const market = pick(vData.market);
  return market != null ? [{ label: 'Market', stat: 'Market', val: market }] : [];
}

// ── Helpers (uncharted but necessary) ───────────────────────────────────────
function priceTrendBuildChartData(source, vData) {
  if (source === 'history') {
    const pts = Array.isArray(vData) ? vData : [];
    if (pts.length === 1) {
      const dayBefore = new Date(pts[0].recordedAt);
      dayBefore.setDate(dayBefore.getDate() - 1);
      return {
        labels: [priceTrendFormatDate(dayBefore), priceTrendFormatDate(pts[0].recordedAt)],
        values: [0, pts[0].market],
        currency: '',
      };
    }
    return {
      labels: pts.map(p => priceTrendFormatDate(p.recordedAt)),
      values: pts.map(p => p.market),
      currency: '',
    };
  }
  if (source === 'cardmarket') {
    const pts = priceTrendCardmarketPoints(vData);
    return { labels: pts.map(p => p.label), values: pts.map(p => p.val), currency: '€' };
  }
  if ((source === 'tcgdex' || source === 'cardmarket') && priceTrendHasCardmarketAggregates(vData)) {
    const pts = [
      { label: '30d avg', val: vData.cardmarketAvg30 },
      { label: '7d avg',  val: vData.cardmarketAvg7  },
      { label: '1d avg',  val: vData.cardmarketAvg1  },
      { label: 'Today',   val: vData.cardmarketTrend },
    ].filter(p => p.val != null);
    return { labels: pts.map(p => p.label), values: pts.map(p => p.val), currency: '€' };
  }
  if (source === 'tcgplayer') {
    const pts = [
      { label: 'Low',    val: vData.low    },
      { label: 'Mid',    val: vData.mid    },
      { label: 'Market', val: vData.market },
      { label: 'High',   val: vData.high   },
    ].filter(p => p.val != null);
    return { labels: pts.map(p => p.label), values: pts.map(p => p.val), currency: '$' };
  }
  if (source === 'optcgapi') {
    const pts = [];
    if (vData.market != null) pts.push({ label: 'Market', val: vData.market });
    return { labels: pts.map(p => p.label), values: pts.map(p => p.val), currency: '$' };
  }
  const marketVal = vData.market ?? vData.marketPrice ?? vData.inventoryPrice;
  if (marketVal != null) {
    return { labels: ['Market'], values: [marketVal], currency: '' };
  }
  const FIELD_LABELS = {
    market: 'Market', usd: 'USD', usdFoil: 'Foil', eur: 'EUR', tix: 'Tix',
    tcgplayerUsd: 'TCGplayer', cardmarketEur: 'Cardmarket',
    ebayUsd: 'eBay', amazonUsd: 'Amazon', coolstuffincUsd: 'CSI',
    cardmarketAvg7: '7d Avg', cardmarketAvg1: '1d Avg',
    cardmarketAvg30: '30d Avg', cardmarketTrend: 'Today',
    tcgplayerMarketUsd: 'TCGplayer',
    inventoryPrice: 'Inventory Price', marketPrice: 'Market Price',
  };
  const rawEntries = Object.entries(vData).filter(([, v]) => typeof v === 'number' && v > 0);
  const marketVal2 = vData.market;
  const entries = rawEntries.filter(([k, v]) => {
    if (k === 'marketPrice' && marketVal2 != null && Math.abs(v - marketVal2) < 0.001) return false;
    return true;
  });
  const currency = (source === 'tcgplayer' || source === 'scryfall' || source === 'optcgapi') ? '$' : (source === 'cardmarket' || source === 'tcgdex') ? '€' : '';
  return {
    labels: entries.map(([k]) => FIELD_LABELS[k] || priceTrendFormatVariant(k)),
    values: entries.map(([, v]) => v),
    currency,
  };
}

function priceTrendBuildStats(source, vData, options = {}) {
  const selectedMeta = getDisplayCurrencyMeta(options.currency || 'usd');
  const defaultSourceCurrency = (source === 'cardmarket' || (source === 'tcgdex' && priceTrendHasCardmarketAggregates(vData)))
    ? 'EUR'
    : 'USD';
  const sourceCurrencyCode = normalizeCurrencyCode(options.sourceCurrency || defaultSourceCurrency);
  const formatValue = (value) => {
    const converted = convertCurrencyAmount(value, sourceCurrencyCode, selectedMeta.code, options.exchangeRates || null);
    return `${selectedMeta.symbol}${converted.toFixed(selectedMeta.decimals)}`;
  };
  const stats = [];
  if (source === 'cardmarket') {
    const byLabel = Object.fromEntries(priceTrendCardmarketPoints(vData).map(p => [p.stat, p.val]));
    // Keep the established order for normal cards: Trend, 1d, 7d, 30d.
    const order = ['Trend', '1d Avg', '7d Avg', '30d Avg'];
    const keys = Object.keys(byLabel);
    const ordered = keys.some(k => order.includes(k)) ? order.filter(k => k in byLabel) : keys;
    ordered.forEach(k => stats.push({ label: k, value: formatValue(byLabel[k]) }));
  } else if ((source === 'tcgdex' || source === 'cardmarket') && priceTrendHasCardmarketAggregates(vData)) {
    if (vData.cardmarketTrend != null) stats.push({ label: 'Trend', value: formatValue(vData.cardmarketTrend) });
    if (vData.cardmarketAvg1 != null) stats.push({ label: '1d Avg', value: formatValue(vData.cardmarketAvg1) });
    if (vData.cardmarketAvg7 != null) stats.push({ label: '7d Avg', value: formatValue(vData.cardmarketAvg7) });
    if (vData.cardmarketAvg30 != null) stats.push({ label: '30d Avg', value: formatValue(vData.cardmarketAvg30) });
  } else if (source === 'tcgplayer') {
    if (vData.market != null) stats.push({ label: 'Market', value: formatValue(vData.market) });
    if (vData.low != null) stats.push({ label: 'Low', value: formatValue(vData.low) });
    if (vData.mid != null) stats.push({ label: 'Mid', value: formatValue(vData.mid) });
    if (vData.high != null) stats.push({ label: 'High', value: formatValue(vData.high) });
  } else if (source === 'optcgapi') {
    if (vData.market != null) stats.push({ label: 'Market', value: formatValue(vData.market) });
    if (vData.inventoryPrice != null) stats.push({ label: 'Inventory', value: formatValue(vData.inventoryPrice) });
  } else {
    Object.entries(vData)
      .filter(([, v]) => typeof v === 'number' && v != null)
      .forEach(([k, v]) => stats.push({ label: priceTrendFormatVariant(k), value: formatValue(v) }));
  }
  return stats;
}

function priceTrendHasCardmarketAggregates(vData) {
  return [
    vData?.cardmarketAvg30,
    vData?.cardmarketAvg7,
    vData?.cardmarketAvg1,
    vData?.cardmarketTrend,
  ].some(value => typeof value === 'number' && value > 0);
}

function priceTrendIsLineSource(source, vData) {
  if (source === 'cardmarket') return true;
  if (source === 'tcgdex' && priceTrendHasCardmarketAggregates(vData)) return true;
  return false;
}

function priceTrendGetLineStepSize(values = []) {
  const numericValues = (values || []).filter(value => typeof value === 'number' && Number.isFinite(value));
  if (!numericValues.length) return 0.01;
  const min = Math.min(...numericValues);
  const max = Math.max(...numericValues);
  const range = Math.max(0, max - min);
  if (range <= 0.05) return 0.01;
  if (range <= 0.1) return 0.02;
  if (range <= 0.25) return 0.05;
  if (range <= 0.5) return 0.1;
  return Math.max(0.01, Number((range / 5).toFixed(2)));
}

function priceTrendSourceLabel(s, sourceName) {
  if (s === 'history' && sourceName) {
    const label = sourceName.charAt(0).toUpperCase() + sourceName.slice(1);
    return `${label}`;
  }
  return { tcgplayer: 'TCGplayer', cardmarket: 'Cardmarket' }[s] || s;
}

function priceTrendFormatDate(raw) {
  if (!raw) return '';
  const d = new Date(typeof raw === 'number' ? raw : raw);
  if (isNaN(d)) return String(raw);
  const now = new Date();
  const diffMs = now - d;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 1)   return 'Just now';
  if (diffMins < 60)  return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7)   return `${diffDays} days ago`;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function priceTrendFormatVariant(v) {
  const text = String(v || "");
  const numberedMatch = text.match(/^(.+)-([a-z]{1,4}\d[\w-]*)$/i);
  if (numberedMatch) {
    const base = priceTrendFormatVariant(numberedMatch[1]);
    const suffix = numberedMatch[2].toUpperCase();
    return `${base} ${suffix}`;
  }
  return String(v)
    .replace(/-/g, ' ')
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, s => s.toUpperCase())
    .trim();
}