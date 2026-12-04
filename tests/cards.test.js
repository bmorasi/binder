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

test('deriveStackKey separates condition, foil, language and grading', () => {
  const { deriveStackKey } = require('../lib/cardStack');
  const nm = deriveStackKey({ condition: 'NM' });
  assert.notStrictEqual(nm, deriveStackKey({ condition: 'LP' }));
  assert.notStrictEqual(nm, deriveStackKey({ condition: 'NM', foil: true }));
  assert.notStrictEqual(nm, deriveStackKey({ condition: 'NM', language: 'JA' }));
  assert.notStrictEqual(nm, deriveStackKey({ condition: 'NM', graded: true, gradingCompany: 'PSA', grade: '10' }));
  assert.strictEqual(nm, deriveStackKey({ condition: 'nm', language: 'en' }));
});
