const test = require('node:test');
const assert = require('node:assert/strict');
const { matchExtraction, expandQueries } = require('../lib/search/scanMatch');

const card = (over) => ({ apiId: 'a1', name: 'Luffy', setCode: 'OP01', number: 'OP01-001', game: 'One Piece', ...over });

test('expandQueries adds a fallback without the trailing set code and has no duplicates', () => {
  const q = expandQueries({ name: 'Monkey D Luffy', code: 'OP01-001' });
  assert.ok(q.includes('OP01-001') && q.includes('Monkey D Luffy OP01-001') && q.includes('Monkey D Luffy'));
  assert.equal(new Set(q.map((x) => x.toLowerCase())).size, q.length);
});

test('a confident match in the likely game does not search the other games', async () => {
  const calls = [];
  const search = async (q, g) => { calls.push(g); return g === 'One Piece' ? [card({})] : []; };
  const r = await matchExtraction({ name: 'Luffy', code: 'OP01-001', game: 'One Piece' }, { search });
  assert.ok(r.bestConfidence >= 0.85);
  assert.deepEqual([...new Set(calls)], ['One Piece']);
});

test('widens to other games when the likely game has no good match', async () => {
  const search = async (q, g) => (g === 'MTG' ? [card({ apiId: 'm1', name: 'Luffy', game: 'MTG', setCode: 'XYZ', number: '1' })] : []);
  const r = await matchExtraction({ name: 'Luffy', code: '', game: 'Pokémon' }, { search });
  assert.equal(r.matches[0].game, 'MTG');
});

test('a failing search does not break the scan', async () => {
  const search = async (q, g) => { if (g === 'MTG') throw new Error('boom'); return [card({})]; };
  const r = await matchExtraction({ name: 'Luffy', code: 'OP01-001', game: '' }, { search });
  assert.equal(r.matches.length, 1);
});
