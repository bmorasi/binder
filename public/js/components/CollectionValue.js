// --- CollectionValue ----------------------------------------------------------
// Overview (no listId): shows a "Collection / Wishlist" toggle + history chart.
// List view (listId provided): shows value of that specific list only.
// Auto-fetches on mount and whenever the scope changes; manual refresh available.

function CollectionValue({ listId = null, listName = null, isWishlist = false, currency = 'usd', exchangeRates = null, priceSource = 'auto' }) {

  // Currency metadata: code must match Frankfurter API key (relative to EUR baseline)
  const CURRENCY_META = {
    usd: { code: 'USD', sym: '$',    dec: 2 },
    eur: { code: 'EUR', sym: '\u20ac', dec: 2 },
    gbp: { code: 'GBP', sym: '\u00a3', dec: 2 },
    jpy: { code: 'JPY', sym: '\u00a5', dec: 0 },
    cad: { code: 'CAD', sym: 'CA$',  dec: 2 },
    aud: { code: 'AUD', sym: 'A$',   dec: 2 },
  };

  // Convert raw USD+EUR amounts to the selected display currency.
  // Frankfurter rates are all relative to 1 EUR (e.g. rates.USD = 1.08 means 1 EUR = $1.08).
  function toDisplay(totalUSD, totalEUR, currId, rates) {
    const meta = CURRENCY_META[currId] || CURRENCY_META.usd;
    if (!rates || !rates.USD) {
      // No rates available - return whichever raw amount matches; don't convert
      const raw = currId === 'eur' ? (totalEUR || totalUSD) : (totalUSD || totalEUR);
      return { value: Math.max(0, raw || 0), sym: meta.sym, dec: meta.dec };
    }
    const eurPerUSD     = 1 / rates.USD;          // how many EUR = 1 USD
    const totalInEUR    = totalEUR + totalUSD * eurPerUSD;
    const rate          = meta.code === 'EUR' ? 1 : (rates[meta.code] || 1);
    return { value: Math.max(0, totalInEUR * rate), sym: meta.sym, dec: meta.dec };
  }
  // In overview mode, user can toggle between collection and wishlist tabs.
  // In list mode this is fixed to 'list'.
  const [listType, setListType] = React.useState(
    listId ? 'list' : (isWishlist ? 'wishlist' : 'collection')
  );
  const [data,     setData]     = React.useState(null);
  const [history,  setHistory]  = React.useState([]);
  const [loading,  setLoading]  = React.useState(false);
  const [saving,   setSaving]   = React.useState(false);
  const [error,    setError]    = React.useState(null);
  const [expanded, setExpanded] = React.useState(false);
  const canvasRef = React.useRef(null);
  const chartRef  = React.useRef(null);
  const requestRef = React.useRef(0);

  // Effective params used in API calls
  const effectiveListId   = listId || '';
  const effectiveListType = listId ? 'list' : listType;

  // -- Refresh: fetch live prices, save snapshot, reload history ----------------
  const handleRefresh = React.useCallback(async () => {
    if (!CLIENT_ID) return;
    // Only the newest request may update state, so switching list or price source mid-load never shows stale data.
    const requestId = ++requestRef.current;
    const isStale = () => requestId !== requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const valueParams = new URLSearchParams({ userId: CLIENT_ID });
      if (effectiveListId) valueParams.set('listId', effectiveListId);
      else                 valueParams.set('listType', effectiveListType);

      const r = await authedFetch(`/api/collection-value?${valueParams}`);
      if (!r.ok) throw new Error(`Server error ${r.status}`);
      const result = await r.json();
      if (isStale()) return;
      setData(result);

      // Auto-save snapshot
      setSaving(true);
      try {
        await authedFetch('/api/collection-value/snapshot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId:      CLIENT_ID,
            listType:    effectiveListType,
            listId:      effectiveListId,
            totalUSD:    result.totalUSD,
            totalEUR:    result.totalEUR,
            perGame:     result.perGame,
            cardCount:   result.cardCount,
            pricedCount: result.pricedCount,
            priceSource,
          }),
        });
        const histParams = new URLSearchParams({ userId: CLIENT_ID, priceSource });
        if (effectiveListId) histParams.set('listId', effectiveListId);
        else                 histParams.set('listType', effectiveListType);
        const hr = await authedFetch(`/api/collection-value/history?${histParams}`);
        if (hr.ok) {
          const rows = await hr.json();
          if (isStale()) return;
          setHistory(Array.isArray(rows) ? rows : []);
        }
      } catch {}
      setSaving(false);

      if (!isStale()) setExpanded(true);
    } catch (err) {
      if (!isStale()) setError(err.message || 'Failed to fetch collection value');
    } finally {
      if (!isStale()) setLoading(false);
    }
  }, [effectiveListId, effectiveListType, priceSource]);

  // -- Auto-fetch whenever scope changes (mount + tab/list switches) ------------
  React.useEffect(() => {
    if (!CLIENT_ID) return;
    setData(null);
    setHistory([]);
    handleRefresh();
  }, [handleRefresh]);

  // -- Rebuild chart whenever history / expanded changes ------------------------
  React.useEffect(() => {
    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }
    if (!canvasRef.current || !expanded || history.length < 1) return;
    if (typeof Chart === 'undefined') return;

    const labels = history.map(s => new Date(s.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
    // Convert history snapshots to the display currency
    const toChartValue = s => {
      const { value, dec } = toDisplay(Number(s.totalUSD) || 0, Number(s.totalEUR) || 0, currency, exchangeRates);
      const f = Math.pow(10, dec);
      return Math.round(value * f) / f;
    };
    const { sym, dec: decimals } = toDisplay(0, 0, currency, exchangeRates);
    const values = history.map(toChartValue);

    const ctx = canvasRef.current.getContext('2d');
    chartRef.current = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Value',
          data: values,
          borderColor: '#4caf82',
          backgroundColor: 'rgba(76,175,130,0.12)',
          tension: 0.3,
          fill: true,
          pointRadius: 4,
          pointHoverRadius: 6,
          borderWidth: 2,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: { label: ctx => ` ${sym}${ctx.parsed.y.toFixed(decimals)}` },
          },
        },
        scales: {
          x: {
            ticks: { color: '#c0c8d8', font: { size: 12 } },
            grid:  { color: 'rgba(255,255,255,0.07)' },
          },
          y: {
            min: 0,
            suggestedMax: Math.max(1, ...values) * 1.1,
            ticks: {
              color: '#c0c8d8',
              font: { size: 12 },
              callback: v => `${sym}${Number(v).toFixed(decimals)}`,
            },
            grid: { color: 'rgba(255,255,255,0.07)' },
          },
        },
      },
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [history, expanded, currency, exchangeRates]);

  // -- Formatting helpers -------------------------------------------------------
  const totalDisplay = () => {
    if (!data) return null;
    const { value, sym, dec } = toDisplay(Number(data.totalUSD) || 0, Number(data.totalEUR) || 0, currency, exchangeRates);
    return value > 0 ? `${sym}${value.toFixed(dec)}` : null;
  };

  const gameBreakdown = () => {
    if (!data?.perGame) return [];
    return Object.entries(data.perGame)
      .map(([game, vals]) => {
        const { value, sym, dec } = toDisplay(Number(vals.usd) || 0, Number(vals.eur) || 0, currency, exchangeRates);
        return value > 0 ? { game, value: `${sym}${value.toFixed(dec)}`, total: value } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.total - a.total);
  };

  const latestSnapshotDisplay = () => {
    if (!history.length) return null;
    const s = history[history.length - 1];
    const { value, sym, dec } = toDisplay(Number(s.totalUSD) || 0, Number(s.totalEUR) || 0, currency, exchangeRates);
    return value > 0 ? `${sym}${value.toFixed(dec)}` : null;
  };

  const displayValue = totalDisplay() || latestSnapshotDisplay();

  // Change between the newest snapshot and the one before it (both in the display currency).
  const snapshotChange = () => {
    if (history.length < 2) return null;
    const asValue = (s) => toDisplay(Number(s.totalUSD) || 0, Number(s.totalEUR) || 0, currency, exchangeRates);
    const last = asValue(history[history.length - 1]);
    const prev = asValue(history[history.length - 2]);
    const delta = last.value - prev.value;
    const pct = prev.value > 0 ? (delta / prev.value) * 100 : null;
    return { delta, pct, sym: last.sym, dec: last.dec, since: new Date(history[history.length - 2].createdAt) };
  };
  const change = snapshotChange();

  // -- Tab bar (overview-only) --------------------------------------------------
  const tabBtnStyle = (active) => ({
    padding: '5px 14px',
    borderRadius: 'var(--rsm, 6px)',
    border: '1px solid var(--border)',
    background: active ? 'var(--accent, #7c6ff7)' : 'var(--bg3)',
    color: active ? '#fff' : 'var(--text2, #8892a4)',
    cursor: 'pointer',
    fontSize: '12px',
    fontWeight: active ? '600' : '400',
    transition: 'background 0.15s, color 0.15s',
  });

  const scopeLabel = listId
    ? (listName || 'This list')
    : (effectiveListType === 'wishlist' ? 'Wishlist Value' : 'Collection Value');

  return (
    <div style={{
      background: 'var(--bg2)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--r)',
      padding: '16px',
      marginBottom: '16px',
    }}>
      {/* Tab toggle: overview only */}
      {!listId && (
        <div style={{ display: 'flex', gap: '6px', marginBottom: '12px' }}>
          <button style={tabBtnStyle(listType === 'collection')} onClick={() => setListType('collection')}>
            Collection
          </button>
          <button style={tabBtnStyle(listType === 'wishlist')} onClick={() => setListType('wishlist')}>
            Wishlist
          </button>
        </div>
      )}

      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: '12px', color: 'var(--text2, #8892a4)', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {scopeLabel}
          </div>
          {displayValue ? (
            <div style={{ fontSize: '24px', fontWeight: '700', color: 'var(--green, #4caf82)', lineHeight: 1.2 }}>
              {displayValue}
            </div>
          ) : loading ? (
            <div style={{ fontSize: '14px', color: 'var(--text2, #8892a4)' }}>
              Calculating…
            </div>
          ) : (
            <div style={{ fontSize: '14px', color: 'var(--text2, #8892a4)' }}>
              Unavailable
            </div>
          )}
          {change && (
            <div style={{
              fontSize: '13px', fontWeight: 600, marginTop: '3px',
              color: change.delta > 0 ? 'var(--green, #4caf82)' : change.delta < 0 ? 'var(--red, #e05c5c)' : 'var(--text2, #8892a4)',
            }}>
              {change.delta > 0 ? '▲' : change.delta < 0 ? '▼' : '■'}{' '}
              {change.delta > 0 ? '+' : change.delta < 0 ? '-' : ''}{change.sym}{Math.abs(change.delta).toFixed(change.dec)}
              {change.pct !== null && ` (${change.delta > 0 ? '+' : change.delta < 0 ? '-' : ''}${Math.abs(change.pct).toFixed(1)}%)`}
              <span style={{ fontWeight: 400, color: 'var(--text2, #8892a4)' }}> since {change.since.toLocaleDateString()}</span>
            </div>
          )}
          {data && (
            <div style={{ fontSize: '11px', color: 'var(--text2, #8892a4)', marginTop: '3px' }}>
              {data.pricedCount} / {data.cardCount} cards priced
              {Array.isArray(data.unpriced) && data.unpriced.length > 0 && (
                <details style={{ marginTop: '4px' }}>
                  <summary style={{ cursor: 'pointer' }}>Why are some cards not priced?</summary>
                  <ul style={{ margin: '4px 0 0', paddingLeft: '16px' }}>
                    {data.unpriced.map((u, i) => (
                      <li key={i}>{u.name}{u.setCode ? ` (${u.setCode}${u.number ? ' ' + u.number : ''})` : ''}: {u.reason}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
          {!data && history.length > 0 && (
            <div style={{ fontSize: '11px', color: 'var(--text2, #8892a4)', marginTop: '3px' }}>
              Last updated {new Date(history[history.length - 1].createdAt).toLocaleDateString()}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {history.length >= 1 && (
            <button
              onClick={() => setExpanded(e => !e)}
              style={{
                padding: '7px 12px',
                borderRadius: 'var(--rsm, 6px)',
                border: '1px solid var(--border)',
                background: 'var(--bg3)',
                color: 'var(--text, #e8ecf0)',
                cursor: 'pointer',
                fontSize: '12px',
              }}
            >
              {expanded ? 'Hide Chart' : 'Show Chart'}
            </button>
          )}
          <button
            onClick={handleRefresh}
            disabled={loading}
            style={{
              padding: '7px 14px',
              borderRadius: 'var(--rsm, 6px)',
              border: 'none',
              background: loading ? 'var(--bg4)' : 'var(--accent, #7c6ff7)',
              color: '#fff',
              cursor: loading ? 'default' : 'pointer',
              fontSize: '13px',
              fontWeight: '600',
              opacity: loading ? 0.7 : 1,
              transition: 'opacity 0.15s',
            }}
          >
            {loading ? (saving ? 'Saving\u2026' : 'Calculating\u2026') : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div style={{ marginTop: '10px', fontSize: '13px', color: 'var(--red, #e05c5c)' }}>
          {error}
        </div>
      )}

      {/* Per-game breakdown pills */}
      {data && gameBreakdown().length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '12px' }}>
          {gameBreakdown().map(({ game, value }) => (
            <span key={game} style={{
              padding: '4px 10px',
              borderRadius: '99px',
              background: 'var(--bg3)',
              border: '1px solid var(--border)',
              fontSize: '12px',
              color: 'var(--text, #e8ecf0)',
            }}>
              <span style={{ color: 'var(--text2, #8892a4)', marginRight: '4px' }}>{game}</span>
              {value}
            </span>
          ))}
        </div>
      )}

      {/* Historical chart */}
      {expanded && history.length >= 1 && (
        <div style={{ marginTop: '16px' }}>
          <div style={{ height: '180px', position: 'relative' }}>
            <canvas ref={canvasRef} />
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text2, #8892a4)', marginTop: '6px' }}>
            {history.length === 1
              ? `Tracking started ${new Date(history[0].createdAt).toLocaleDateString()}. The line appears after the next daily snapshot.`
              : `Tracking since ${new Date(history[0].createdAt).toLocaleDateString()}. One point per day.`}
          </div>
        </div>
      )}
    </div>
  );
}
