const test = require('node:test');
const assert = require('node:assert');
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:1/x';
const { buildCardPriceSnapshotSources } = require('../lib/search/cardPrices');

test('buildCardPriceSnapshotSources groups each source with its variants', () => {
  const out = buildCardPriceSnapshotSources([
    { finish: 'normal', price: { sources: { cardmarket: { market: 9.5, currency: 'EUR', trend: 9.1 } } } },
  ]);
  assert.ok(out && out.cardmarket, 'cardmarket source present');
  assert.strictEqual(out.cardmarket.currency, 'EUR');
  assert.ok(Object.keys(out.cardmarket.variants).length >= 1);
});

test('buildCardPriceSnapshotSources ignores variants without prices', () => {
  const out = buildCardPriceSnapshotSources([{ finish: 'normal', price: { sources: {} } }, {}]);
  assert.deepStrictEqual(out, {});
});
