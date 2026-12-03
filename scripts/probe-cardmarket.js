// Finds which games Cardmarket publishes download files for and how usable they are.
// Tries game ids 1-40 and prints, per game: product count, price rows, expansions,
// sample names, and how many names carry a "[Variant]" suffix. Read-only, no database.
//   node scripts/probe-cardmarket.js [maxGameId]
const BASE = 'https://downloads.s3.cardmarket.com/productCatalog';
const HEADERS = { 'User-Agent': 'BinderSync/1.0 (+https://github.com/bmorasi/binder)', Accept: 'application/json' };
const max = Number(process.argv[2]) || 40;

async function get(url) {
  try {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(120000) });
    if (!res.ok) return { status: res.status };
    return { status: 200, json: await res.json() };
  } catch (err) { return { status: `error: ${err.message}` }; }
}

(async () => {
  console.log('id | singles | status | products | priceRows | expansions | withVariant | priceGuideDate | sample');
  for (let id = 1; id <= max; id++) {
    const products = await get(`${BASE}/productList/products_singles_${id}.json`);
    const guide = await get(`${BASE}/priceGuide/price_guide_${id}.json`);
    if (products.status !== 200 && guide.status !== 200) { console.log(`${id} | - | products ${products.status}, guide ${guide.status}`); continue; }
    const list = products.json?.products || [];
    const rows = guide.json?.priceGuides || [];
    const expansions = new Set(list.map((p) => p.idExpansion)).size;
    const variant = list.filter((p) => / \[.*\]/.test(p.name || '')).length;
    const priced = rows.filter((r) => Number(r.trend) > 0 || Number(r.avg) > 0).length;
    console.log([id, 'yes', `products ${products.status}/guide ${guide.status}`, list.length, `${rows.length} (${priced} priced)`, expansions, variant,
      guide.json?.createdAt || '', list.slice(0, 3).map((p) => p.name).join('; ')].join(' | '));
    if (list[0]) console.log('   keys:', Object.keys(list[0]).join(','), '| price keys:', Object.keys(rows[0] || {}).join(','));
  }
})();
