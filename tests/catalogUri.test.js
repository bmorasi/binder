const test = require('node:test');
const assert = require('node:assert');

test('catalogTargets groups games by database and parseGames validates', () => {
  const { catalogTargets, parseGames } = require('../lib/catalogUri');
  const env = { CATALOG_PER_GAME: '1', MONGODB_URI_CATALOG: 'mongodb://shared', MONGODB_URI_CATALOG_MTG: 'mongodb://mtg' };
  assert.deepStrictEqual(catalogTargets(['mtg', 'pokemon', 'lorcana'], { prod: true, env }), [
    { uri: 'mongodb://mtg', games: ['mtg'] },
    { uri: 'mongodb://shared', games: ['pokemon', 'lorcana'] },
  ]);
  assert.deepStrictEqual(parseGames('all').length, 5);
  assert.deepStrictEqual(parseGames('MTG, riftbound'), ['mtg', 'riftbound']);
  assert.throws(() => parseGames('yugioh'), /Unknown game/);
});
