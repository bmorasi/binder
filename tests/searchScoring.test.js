const test = require('node:test');
const assert = require('node:assert');
const { normalizeScoreText, scoreSearchCardResult, isStrongSearchCardMatch } = require('../lib/search/scoring');
const { detectImageMediaType } = require('../lib/search/vision');

test('normalizeScoreText strips accents, punctuation and case', () => {
  assert.strictEqual(normalizeScoreText('  Pokémon: Ex!! '), 'pokemon ex');
});

test('exact name outranks partial name', () => {
  const exact = scoreSearchCardResult({ name: 'Lightning Bolt' }, 'lightning bolt');
  const partial = scoreSearchCardResult({ name: 'Lightning Helix' }, 'lightning bolt');
  assert.ok(exact > partial);
  assert.ok(isStrongSearchCardMatch({ name: 'Lightning Bolt' }, 'lightning bolt', exact));
});

test('detectImageMediaType reads magic bytes', () => {
  assert.strictEqual(detectImageMediaType(Buffer.from([0xff, 0xd8, 0xff, 0x00]), 'image/png'), 'image/jpeg');
});
