const test = require('node:test');
const assert = require('node:assert');
const { diffOrphans } = require('../lib/catalogOrphans');

test('diffOrphans finds rows that point at nothing', () => {
  const out = diffOrphans({
    printingKeys: ['p1', 'p2'],
    variantPrintingKeys: ['p1', 'gone'],
    oracleKeys: ['c1', 'c2'],
    printingOracleKeys: ['c1'],
  });
  assert.deepStrictEqual(out.variantPrintingKeys, ['gone']);
  assert.deepStrictEqual(out.printingKeys, ['p2']);
  assert.deepStrictEqual(out.oracleKeys, ['c2']);
});

const { looseKey, describeOrphanKeys } = require('../lib/catalogOrphans');

test('looseKey ignores case, punctuation and leading zeros', () => {
  assert.strictEqual(looseKey('mtg:mtg:LEA:007'), looseKey('mtg:mtg:lea:7'));
  assert.notStrictEqual(looseKey('mtg:mtg:lea:7'), looseKey('mtg:mtg:leb:7'));
  assert.strictEqual(looseKey('mtg:mtg:lea:0'), 'lea|0');
});

test('describeOrphanKeys counts near-live keys and groups by set', () => {
  const d = describeOrphanKeys(['mtg:mtg:lea:007', 'mtg:mtg:lea:8', 'mtg:mtg:old:1'], ['mtg:mtg:lea:7']);
  assert.strictEqual(d.nearLive, 1);
  assert.strictEqual(d.setCount, 2);
  assert.deepStrictEqual(d.topSets[0], ['lea', 2]);
});
