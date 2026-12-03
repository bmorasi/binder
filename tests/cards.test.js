const test = require('node:test');
const assert = require('node:assert');
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:1/x';
const { pickCardFields } = require('../routes/cards');

test('pickCardFields drops owner, ids and unknown fields', () => {
  const out = pickCardFields({ name: 'Bolt', userId: 'victim', _id: 'x', createdAt: 'y', evil: 1, listId: 'l1' });
  assert.deepStrictEqual(out, { name: 'Bolt', listId: 'l1' });
});

test('pickCardFields clamps quantity', () => {
  assert.strictEqual(pickCardFields({ quantity: -5 }).quantity, 1);
  assert.strictEqual(pickCardFields({ quantity: '3' }).quantity, 3);
  assert.strictEqual(pickCardFields({ quantity: 10 ** 9 }).quantity, 9999);
  assert.strictEqual(pickCardFields({ quantity: 'abc' }).quantity, 1);
  assert.strictEqual(pickCardFields({}).quantity, undefined);
});
