const test = require('node:test');
const assert = require('node:assert/strict');
const { parseOcrText } = require('../lib/search/ocrParse');
const { scoreVisionCandidate } = require('../lib/search/vision');

test('reads a One Piece set code and guesses the game', () => {
  const p = parseOcrText('Monkey.D.Luffy\n5000 Power\nOP06-118 SR\nIllus. Someone');
  assert.equal(p.code, 'OP06-118');
  assert.equal(p.game, 'One Piece');
  assert.ok(p.names[0].toLowerCase().includes('monkey'));
});

test('reads a Pokemon collector number and name, ignoring HP and noise lines', () => {
  const p = parseOcrText('Basic Pokémon\nCharizard ex HP 330\nWeakness Water\n125/191\nIllus. Someone');
  assert.equal(p.number, '125');
  assert.equal(p.game, 'Pokémon');
  assert.equal(p.names[0], 'Charizard ex');
});

test('leading zeros in numbers are dropped and garbage yields no names', () => {
  assert.equal(parseOcrText('045/198').number, '45');
  assert.deepEqual(parseOcrText('@@ 12 ## \n..').names, []);
});

test('a matching collector number raises the score', () => {
  const card = { name: 'Charizard ex', number: '125', game: 'Pokémon' };
  const withNum = scoreVisionCandidate(card, { name: 'Charizard ex', number: '125', game: 'Pokémon' });
  const without = scoreVisionCandidate(card, { name: 'Charizard ex', game: 'Pokémon' });
  assert.ok(withNum.confidence > without.confidence);
  assert.ok(withNum.confidence >= 0.75);
});
