const test = require('node:test');
const assert = require('node:assert');
const store = require('../lib/catalogStore');
const db = require('../lib/db');

test('games share the default catalog until they get their own URI', () => {
  assert.strictEqual(store.getCatalogModels('pokemon').CatalogPrinting, db.CatalogPrinting);
  assert.strictEqual(store.getCatalogModels('Pokémon').CatalogVariant, db.CatalogVariant);
  assert.strictEqual(store.isSplit('pokemon'), false);
});

test('uriForGame reads the per-game environment variable', () => {
  assert.strictEqual(store.uriForGame('pokemon', { MONGODB_URI_CATALOG_POKEMON: ' mongodb://x/p ' }), 'mongodb://x/p');
  assert.strictEqual(store.uriForGame('onepiece', { MONGODB_URI_CATALOG_ONEPIECE: 'mongodb://x/o' }), 'mongodb://x/o');
  assert.strictEqual(store.uriForGame('mtg', {}), '');
});

test('development uses the DEV variables only', () => {
  const env = { NODE_ENV: 'development', MONGODB_URI_CATALOG_MTG: 'prod', MONGODB_URI_DEV_CATALOG_MTG: 'dev' };
  assert.strictEqual(store.uriForGame('mtg', env), 'dev');
});

test('configuredGames lists only games with a URI', () => {
  assert.deepStrictEqual(store.configuredGames({ CATALOG_PER_GAME: '1', MONGODB_URI_CATALOG_LORCANA: 'a', MONGODB_URI_CATALOG_MTG: '' }), ['lorcana']);
  // Ignored until the opt-in flag is set.
  assert.deepStrictEqual(store.configuredGames({ MONGODB_URI_CATALOG_LORCANA: 'a' }), []);
});

test('getAllCatalogModels always includes the shared database', () => {
  assert.strictEqual(store.getAllCatalogModels()[0].CatalogSet, db.CatalogSet);
});

const { resolveCatalogUri } = require('../lib/catalogUri');

test('resolveCatalogUri: explicit, then own database (opt-in), then shared', () => {
  const env = { MONGODB_URI_CATALOG: 'shared', MONGODB_URI_DEV_CATALOG: 'shared-dev', MONGODB_URI_CATALOG_POKEMON: 'pk' };
  assert.strictEqual(resolveCatalogUri('pokemon', { prod: true, explicitUri: 'x', env }), 'x');
  // own URI ignored until CATALOG_PER_GAME=1
  assert.strictEqual(resolveCatalogUri('pokemon', { prod: true, env }), 'shared');
  assert.strictEqual(resolveCatalogUri('pokemon', { prod: true, env: { ...env, CATALOG_PER_GAME: '1' } }), 'pk');
  assert.strictEqual(resolveCatalogUri('Pokémon', { prod: true, env: { ...env, CATALOG_PER_GAME: '1' } }), 'pk');
  assert.strictEqual(resolveCatalogUri('mtg', { prod: true, env: { ...env, CATALOG_PER_GAME: '1' } }), 'shared');
  assert.strictEqual(resolveCatalogUri('mtg', { prod: false, env }), 'shared-dev');
});
