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
