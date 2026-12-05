const test = require('node:test');
const assert = require('node:assert');
const { escapeRegex } = require('../lib/search/text');
const { buildOnePieceCatalogPrintingClauses, sortOnePieceSets } = require('../lib/search/onePiece');

test('escapeRegex escapes metacharacters', () => {
  assert.strictEqual(new RegExp(escapeRegex('a.b(c)')).test('a.b(c)'), true);
  assert.strictEqual(new RegExp(escapeRegex('a.b')).test('axb'), false);
});

test('buildOnePieceCatalogPrintingClauses returns an array', () => {
  assert.ok(Array.isArray(buildOnePieceCatalogPrintingClauses('OP01')));
});

test('sortOnePieceSets keeps every set', () => {
  const sets = [{ setCode: 'OP02', setName: 'Two' }, { setCode: 'OP01', setName: 'One' }];
  assert.strictEqual(sortOnePieceSets(sets).length, 2);
});
