// ─── PriceTrend ───────────────────────────────────────────────────────────────
// Fetches price data from /api/card-prices and renders a Chart.js line/bar
// chart + stat pills. Only rendered when data is actually available.
// Sources: cardmarket (line chart: avg30→avg7→avg1→trend), tcgplayer (bar:
// low/mid/market/high per variant), scryfall, ygoprodeck (bar of prices).

function PriceTrend({ card }) {
  const [data, setData]       = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const [source, setSource]   = React.useState(null);
  const [variant, setVariant] = React.useState(null);
  const canvasRef  = React.useRef(null);
  const chartRef   = React.useRef(null);
  const fetchedKey = React.useRef(null);

  // ── Fetch prices when card changes ──────────────────────────────────────────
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

    const params = new URLSearchParams({ game: card.game, name: card.name });
    if (card.apiId) params.set('apiId', card.apiId);
    if (card.setCode) params.set('setCode', card.setCode);

    fetch(`/api/card-prices?${params}`)
      .then(r => r.ok ? r.json() : { sources: [] })
      .then(d => {
        if (cancelled) return;
        // If the API returned nothing useful, fall back to price data already
        // on the card object (written by sync-prices-dev.js).
        const resolved = (d.sources?.length ? d : null) || normalizeCardPriceData(card);
        setData(resolved);
        const first = resolved?.sources?.[0] || null;
        setSource(first);
        if (first && resolved[first]?.variants) {
          setVariant(Object.keys(resolved[first].variants)[0] || null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          const fallback = normalizeCardPriceData(card);
          setData(fallback);
          const first = fallback?.sources?.[0] || null;
          setSource(first);
          if (first && fallback?.[first]?.variants) {
            setVariant(Object.keys(fallback[first].variants)[0] || null);
          }
          setLoading(false);
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [card?.apiId, card?.name, card?.game, card?.setCode]);

  // ── Rebuild chart when source/variant/data changes ──────────────────────────
  React.useEffect(() => {
    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }
    if (!canvasRef.current || !source || !variant || !data?.[source]?.variants?.[variant]) return;
    if (typeof Chart === 'undefined') return;

    const vData = source === 'history'
      ? sourceData.variants?.trend    // array of { recordedAt, market }
      : data[source].variants[variant];
    const { labels, values, currency: rawCurrency } = priceTrendBuildChartData(source, vData);
    const currency = rawCurrency || (sourceData?.currency === 'EUR' ? '€' : sourceData?.currency === 'USD' ? '$' : '');
    if (!values.length) return;

    const isLine = source === 'cardmarket' || source === 'history';
    const ctx = canvasRef.current.getContext('2d');
    chartRef.current = new Chart(ctx, {
      type: isLine ? 'line' : 'bar',
      data: {
        labels,
        datasets: [{
          label: currency,
          data: values,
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
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: ctx => ` ${currency}${Number(ctx.parsed.y).toFixed(2)}`,
            },
          },
        },
        scales: {
          y: {
            beginAtZero: false,
            ticks: { color: '#999', callback: v => `${currency}${Number(v).toFixed(2)}` },
            grid: { color: 'rgba(255,255,255,0.06)' },
          },
          x: {
            ticks: { color: '#999' },
            grid: { display: false },
          },
        },
      },
    });
  }, [source, variant, data]);

  // Destroy chart on unmount
  React.useEffect(() => {
    return () => { if (chartRef.current) { chartRef.current.destroy(); chartRef.current = null; } };
  }, []);

  if (loading) return <div className="price-trend-loading">Loading prices…</div>;
  if (!data || !data.sources?.length) return null;

  const sourceData  = source ? data[source] : null;
  const variantData = source && variant ? sourceData?.variants?.[variant] : null;
  const variantKeys = sourceData ? Object.keys(sourceData.variants || {}) : [];

  function handleSourceChange(s) {
    setSource(s);
    setVariant(Object.keys(data[s]?.variants || {})[0] || null);
  }

  return (
    <div className="price-trend-wrap">
      <div className="price-trend-header">
        <span className="card-details-label">Price Data</span>
        <div className="price-trend-source-tabs">
          {data.sources.map(s => (
            <button
              key={s}
              className={`price-source-tab${source === s ? ' active' : ''}`}
              onClick={() => handleSourceChange(s)}
            >
              {priceTrendSourceLabel(s)}
            </button>
          ))}
        </div>
      </div>

      {variantKeys.length > 1 && (
        <div className="price-trend-variant-tabs">
          {variantKeys.map(v => (
            <button
              key={v}
              className={`price-variant-tab${variant === v ? ' active' : ''}`}
              onClick={() => setVariant(v)}
            >
              {priceTrendFormatVariant(v)}
            </button>
          ))}
        </div>
      )}

      <div className="price-trend-chart-wrap">
        <canvas ref={canvasRef} />
      </div>

      {variantData && (
        <div className="price-trend-stats">
          {priceTrendBuildStats(source, variantData).map(({ label, value }) => (
            <div key={label} className="price-stat">
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
          {sourceData?.updatedAt && (
            <div className="price-stat price-stat-updated">
              <span>Updated</span>
              <strong>{priceTrendFormatDate(sourceData.updatedAt)}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Card-level price normalizer ───────────────────────────────────────────────
// Transforms price data already on the card object into the shape PriceTrend
// expects from the API, so the chart renders even when /api/card-prices returns
// nothing. Handles two formats:
//
// 1. Flat fields (current activeCard shape):
//    { marketPrice: 0.02, marketPriceCurrency: 'EUR', marketPriceSource: 'tcgdex' }
//
// 2. Nested DB shape (written by sync-prices-dev.js):
//    { price: { sources: { scryfall: { market, usd, ... } } } }
//
// Output shape PriceTrend expects:
//   { sources: ['tcgdex'], tcgdex: { variants: { normal: { market: 0.02 } }, updatedAt, currency } }
function normalizeCardPriceData(card) {
  const history = Array.isArray(card?.priceHistory) ? card.priceHistory : [];

  // ── History line chart (preferred when 2+ data points exist) ─────────────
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

  // ── Format 1: flat marketPrice fields ────────────────────────────────────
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

  // ── Format 2: nested card.price.sources ──────────────────────────────────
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

// ── Helpers ───────────────────────────────────────────────────────────────────

function priceTrendBuildChartData(source, vData) {
  // Time-series history — vData is an array of { recordedAt, market }
  if (source === 'history') {
    const pts = Array.isArray(vData) ? vData : [];
    return {
      labels: pts.map(p => priceTrendFormatDate(p.recordedAt)),
      values: pts.map(p => p.market),
      currency: '', // caller overlays currency from sourceData.currency
    };
  }
  if (source === 'cardmarket') {
    const pts = [
      { label: '30d avg', val: vData.avg30 },
      { label: '7d avg',  val: vData.avg7  },
      { label: '1d avg',  val: vData.avg1  },
      { label: 'Trend',   val: vData.trend },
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
  // scryfall / ygoprodeck / tcgdex / generic
  const FIELD_LABELS = {
    market: 'Market', usd: 'USD', usdFoil: 'Foil', eur: 'EUR', tix: 'Tix',
    tcgplayerUsd: 'TCGplayer', cardmarketEur: 'Cardmarket',
    ebayUsd: 'eBay', amazonUsd: 'Amazon', coolstuffincUsd: 'CSI',
    cardmarketAvg7: '7d Avg', cardmarketAvg1: '1d Avg',
    cardmarketAvg30: '30d Avg', cardmarketTrend: 'Trend',
    tcgplayerMarketUsd: 'TCGplayer',
  };
  const entries = Object.entries(vData).filter(([, v]) => typeof v === 'number' && v > 0);
  const currency = (source === 'scryfall' || source === 'tcgplayer' || source === 'ygoprodeck') ? '$' : source === 'tcgdex' ? '€' : '';
  return {
    labels: entries.map(([k]) => FIELD_LABELS[k] || priceTrendFormatVariant(k)),
    values: entries.map(([, v]) => v),
    currency,
  };
}

function priceTrendBuildStats(source, vData) {
  const stats = [];
  if (source === 'cardmarket') {
    if (vData.averageSell != null) stats.push({ label: 'Avg Sell', value: `€${Number(vData.averageSell).toFixed(2)}` });
    if (vData.low        != null) stats.push({ label: 'Low',      value: `€${Number(vData.low).toFixed(2)}` });
    if (vData.trend      != null) stats.push({ label: 'Trend',    value: `€${Number(vData.trend).toFixed(2)}` });
    if (vData.avg1       != null) stats.push({ label: '1d Avg',   value: `€${Number(vData.avg1).toFixed(2)}` });
    if (vData.avg7       != null) stats.push({ label: '7d Avg',   value: `€${Number(vData.avg7).toFixed(2)}` });
    if (vData.avg30      != null) stats.push({ label: '30d Avg',  value: `€${Number(vData.avg30).toFixed(2)}` });
  } else if (source === 'tcgplayer') {
    if (vData.market    != null) stats.push({ label: 'Market',     value: `$${Number(vData.market).toFixed(2)}` });
    if (vData.low       != null) stats.push({ label: 'Low',        value: `$${Number(vData.low).toFixed(2)}` });
    if (vData.mid       != null) stats.push({ label: 'Mid',        value: `$${Number(vData.mid).toFixed(2)}` });
    if (vData.high      != null) stats.push({ label: 'High',       value: `$${Number(vData.high).toFixed(2)}` });
    if (vData.directLow != null) stats.push({ label: 'Direct Low', value: `$${Number(vData.directLow).toFixed(2)}` });
  } else {
    Object.entries(vData)
      .filter(([, v]) => typeof v === 'number' && v != null)
      .forEach(([k, v]) => stats.push({ label: priceTrendFormatVariant(k), value: String(v) }));
  }
  return stats;
}

function priceTrendSourceLabel(s) {
  return { cardmarket: 'Cardmarket', tcgplayer: 'TCGplayer', scryfall: 'Scryfall', ygoprodeck: 'YGOProDeck' }[s] || s;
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
  return String(v)
    .replace(/-/g, ' ')
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, s => s.toUpperCase())
    .trim();
}