const test = require('node:test');
const assert = require('node:assert');
const { parsePriceGuide, buildCardmarketSource, fetchPriceGuide } = require('../lib/cardmarket');

const sample = { version: 1, priceGuides: [
  { idProduct: 100, avg: 1.5, low: 0.9, trend: 1.4, avg1: 1.3, avg7: 1.45, avg30: 1.6, 'trend-foil': 4.2, 'avg-foil': 0 },
  { idProduct: 101, avg: 0, low: 0, trend: 0 },
  { idProduct: null, trend: 3 },
] };

test('parsePriceGuide keys rows by product id and drops empty prices', () => {
  const map = parsePriceGuide(sample);
  assert.strictEqual(map.size, 1);
  const row = map.get('100');
  assert.strictEqual(row.cardmarketTrend, 1.4);
  assert.strictEqual(row.cardmarketTrendFoil, 4.2);
  assert.strictEqual(row.cardmarketAvgFoil, undefined);
});

test('buildCardmarketSource prefers trend and is EUR', () => {
  const src = buildCardmarketSource(parsePriceGuide(sample).get('100'));
  assert.strictEqual(src.market, 1.4);
  assert.strictEqual(src.currency, 'EUR');
  assert.strictEqual(buildCardmarketSource(undefined), null);
});

test('fetchPriceGuide throws on HTTP errors and ignores unsupported games', async () => {
  await assert.rejects(fetchPriceGuide('mtg', { fetchImpl: async () => ({ ok: false, status: 403 }) }), /403/);
  assert.strictEqual((await fetchPriceGuide('sorcery')).size, 0);
  const ok = await fetchPriceGuide('mtg', { fetchImpl: async () => ({ ok: true, json: async () => sample }) });
  assert.strictEqual(ok.size, 1);
});

test('parsePriceGuide reads Pokemon "-holo" columns as foil fields', () => {
  const map = parsePriceGuide({ priceGuides: [{ idProduct: 7, trend: 1, 'trend-holo': 3.5, 'avg7-holo': 3.2 }] });
  assert.strictEqual(map.get('7').cardmarketTrendFoil, 3.5);
  assert.strictEqual(map.get('7').cardmarketAvg7Foil, 3.2);
});

test('buildCardmarketSource falls back from sales to foil sales to the lowest listing', () => {
  const guide = parsePriceGuide({ priceGuides: [
    { idProduct: 1, trend: 0, avg7: null, low: 299.99, 'trend-foil': 562.52 },
    { idProduct: 2, trend: null, low: 1540, 'low-foil': 1540 },
    { idProduct: 3, low: 100000, 'low-foil': 100000 },
  ] });
  assert.deepStrictEqual([buildCardmarketSource(guide.get('1')).market, buildCardmarketSource(guide.get('1')).marketBasis], [562.52, 'trendFoil']);
  assert.deepStrictEqual([buildCardmarketSource(guide.get('2')).market, buildCardmarketSource(guide.get('2')).marketBasis], [1540, 'low']);
  assert.strictEqual(buildCardmarketSource(guide.get('3')), null);
});
