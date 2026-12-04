const test = require('node:test');
const assert = require('node:assert');
const { normalizePriceSource, pickVariantPrice } = require('../lib/priceSource');

const variant = {
  priceStatus: { market: 12, currency: 'USD', source: 'tcgplayer' },
  price: { sources: {
    tcgplayer: { market: 12, currency: 'USD' },
    cardmarket: { market: 9.5, currency: 'EUR' },
  } },
};

test('normalizePriceSource accepts known sources only', () => {
  assert.strictEqual(normalizePriceSource('CardMarket'), 'cardmarket');
  assert.strictEqual(normalizePriceSource('tcgplayer'), 'tcgplayer');
  assert.strictEqual(normalizePriceSource('ebay'), 'auto');
  assert.strictEqual(normalizePriceSource(undefined), 'auto');
});

test('auto keeps the variant default price', () => {
  assert.deepStrictEqual(pickVariantPrice(variant, 'auto'), { price: 12, currency: 'USD', source: 'tcgplayer' });
});

test('chosen source wins when the variant has it', () => {
  assert.deepStrictEqual(pickVariantPrice(variant, 'cardmarket'), { price: 9.5, currency: 'EUR', source: 'cardmarket' });
  assert.strictEqual(pickVariantPrice(variant, 'tcgplayer').currency, 'USD');
});

test('falls back to the default price when the chosen source is missing', () => {
  const onlyTcg = { priceStatus: variant.priceStatus, price: { sources: { tcgplayer: variant.price.sources.tcgplayer } } };
  assert.deepStrictEqual(pickVariantPrice(onlyTcg, 'cardmarket'), { price: 12, currency: 'USD', source: 'tcgplayer' });
  assert.strictEqual(pickVariantPrice({}, 'cardmarket'), null);
});

test('uses priceStatus when it names the chosen source and sources are empty', () => {
  const v = { priceStatus: { market: 3, currency: 'EUR', source: 'cardmarket' } };
  assert.strictEqual(pickVariantPrice(v, 'cardmarket').price, 3);
});
