const test = require('node:test');
const assert = require('node:assert/strict');
const { sharedCatalogNeeded } = require('../lib/db');

const all = {
  CATALOG_PER_GAME: '1',
  MONGODB_URI_CATALOG_MTG: 'mongodb://a/mtg',
  MONGODB_URI_CATALOG_POKEMON: 'mongodb://a/pokemon',
  MONGODB_URI_CATALOG_LORCANA: 'mongodb://a/lorcana',
  MONGODB_URI_CATALOG_ONEPIECE: 'mongodb://a/onepiece',
  MONGODB_URI_CATALOG_RIFTBOUND: 'mongodb://a/riftbound',
};

test('shared catalog not needed once every game has its own database', () => {
  assert.equal(sharedCatalogNeeded(all), false);
});

test('shared catalog still needed when a game lacks its own URI or the flag is off', () => {
  assert.equal(sharedCatalogNeeded({ ...all, MONGODB_URI_CATALOG_LORCANA: '' }), true);
  assert.equal(sharedCatalogNeeded({ ...all, CATALOG_PER_GAME: '' }), true);
});
