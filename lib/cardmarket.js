// Cardmarket's official daily price guide download.
// https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_<gameId>.json
// Only Magic (1), Yu-Gi-Oh! (3) and Pokemon (6) are published. Rows are keyed by
// Cardmarket's idProduct, which we join to catalog cards (Scryfall exposes it as
// `cardmarket_id`).

// Ids confirmed by the probe log (scripts/probe-cardmarket.js). onepiece, lorcana and
// riftbound are inferred from sample card names in that log.
const GAME_IDS = { mtg: 1, yugioh: 3, pokemon: 6, onepiece: 18, lorcana: 19, riftbound: 22 };
const BASE_URL = 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide';

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// Convert one price-guide row into our field names (EUR). Foil fields keep the "Foil" suffix.
function normalizeRow(row = {}) {
  // Pokemon's guide names the foil columns "-holo", every other game uses "-foil".
  const foil = (field) => row[`${field}-foil`] ?? row[`${field}-holo`];
  const out = {
    cardmarketLow: num(row.low),
    cardmarketTrend: num(row.trend),
    cardmarketAvg: num(row.avg),
    cardmarketAvg1: num(row.avg1),
    cardmarketAvg7: num(row.avg7),
    cardmarketAvg30: num(row.avg30),
    cardmarketLowFoil: num(foil('low')),
    cardmarketTrendFoil: num(foil('trend')),
    cardmarketAvgFoil: num(foil('avg')),
    cardmarketAvg7Foil: num(foil('avg7')),
    cardmarketAvg30Foil: num(foil('avg30')),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== null));
}

function parsePriceGuide(json) {
  const rows = Array.isArray(json) ? json : json?.priceGuides;
  const map = new Map();
  if (!Array.isArray(rows)) return map;
  for (const row of rows) {
    const id = String(row?.idProduct ?? '').trim();
    if (!id) continue;
    const fields = normalizeRow(row);
    if (Object.keys(fields).length) map.set(id, fields);
  }
  return map;
}

async function fetchPriceGuide(game, { fetchImpl = fetch, headers = {} } = {}) {
  const gameId = GAME_IDS[game];
  if (!gameId) return new Map();
  const res = await fetchImpl(`${BASE_URL}/price_guide_${gameId}.json`, { headers });
  if (!res.ok) throw new Error(`Cardmarket price guide ${game}: HTTP ${res.status}`);
  return parsePriceGuide(await res.json());
}

// Lows above this are Cardmarket's "nobody sells it" placeholder, not a price.
const PLACEHOLDER_LOW = 100000;

// Build the extra price source stored next to the primary one. Sales-based figures first
// (trend, 7-day, 30-day, average), non-foil before foil; the lowest listing only when there
// are no sales at all (new or very rare cards). `marketBasis` records which one was used.
function buildCardmarketSource(fields) {
  if (!fields) return null;
  const order = [
    ['trend', fields.cardmarketTrend], ['avg7', fields.cardmarketAvg7], ['avg30', fields.cardmarketAvg30], ['avg', fields.cardmarketAvg],
    ['trendFoil', fields.cardmarketTrendFoil], ['avg7Foil', fields.cardmarketAvg7Foil], ['avg30Foil', fields.cardmarketAvg30Foil], ['avgFoil', fields.cardmarketAvgFoil],
    ['low', fields.cardmarketLow < PLACEHOLDER_LOW ? fields.cardmarketLow : null],
    ['lowFoil', fields.cardmarketLowFoil < PLACEHOLDER_LOW ? fields.cardmarketLowFoil : null],
  ];
  const hit = order.find(([, value]) => value);
  if (!hit) return null;
  return { market: hit[1], marketBasis: hit[0], currency: 'EUR', ...fields };
}

module.exports = { GAME_IDS, parsePriceGuide, fetchPriceGuide, buildCardmarketSource };
