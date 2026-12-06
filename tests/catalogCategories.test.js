const test = require('node:test');
const assert = require('node:assert');
const { classifyVariant, categoryOrder } = require('../lib/catalogCategories');

const op = (artVersion, number = 'OP01-001') => classifyVariant({ game: 'onepiece', artVersion, number });

test('One Piece art versions map to standard categories', () => {
  assert.strictEqual(op('v1'), 'base');
  assert.strictEqual(op('p1'), 'alternate-art');
  assert.strictEqual(op('alternate-art-p1'), 'alternate-art');
  assert.strictEqual(op('spr-p2'), 'special');
  assert.strictEqual(op('sp-p3'), 'special');
  assert.strictEqual(op('sp-gold-p8'), 'special');
  assert.strictEqual(op('tr-p3'), 'special');
  assert.strictEqual(op('wanted-poster-p6'), 'special');
  assert.strictEqual(op('manga'), 'special');
  assert.strictEqual(op('manga-alternate-art'), 'special');
  assert.strictEqual(op('dash-pack'), 'promo');
  assert.strictEqual(op('dash-pack-p1'), 'promo');
  assert.strictEqual(op('boa-hancock', 'don_11'), 'don');
});

test('Riftbound versions come from the card name suffix', () => {
  const rb = (name, rarity = 'Rare') => classifyVariant({ game: 'riftbound', name, rarity });
  assert.strictEqual(rb('Jinx - Loose Cannon'), 'base');
  assert.strictEqual(rb('Recruit (271)'), 'base');
  assert.strictEqual(rb('Jinx - Loose Cannon (Alternate Art)'), 'alternate-art');
  assert.strictEqual(rb('Jinx - Loose Cannon (Overnumbered)'), 'overnumbered');
  assert.strictEqual(rb('Jinx - Loose Cannon (Signature)'), 'signature');
  assert.strictEqual(rb('Teemo - Swift Scout', 'Promo'), 'promo');
});

test('Lorcana enchanted is overnumbered; plain cards are base', () => {
  assert.strictEqual(classifyVariant({ game: 'lorcana', name: 'Elsa - Spirit of Winter', rarity: 'Enchanted' }), 'overnumbered');
  assert.strictEqual(classifyVariant({ game: 'lorcana', name: 'Elsa - Spirit of Winter', rarity: 'Legendary' }), 'base');
});

test('unknown labels land in other and sort last; base sorts first', () => {
  assert.strictEqual(classifyVariant({ game: 'mtg', artVersion: 'mystery-thing' }), 'other');
  assert.strictEqual(op('bentham'), 'base');
  assert.strictEqual(op('reprint'), 'reprint');
  assert.strictEqual(op('r1'), 'reprint');
  assert.strictEqual(op('galdino-reprint'), 'reprint');
  assert.strictEqual(op('reprint-p7'), 'alternate-art');
  assert.strictEqual(op('pirate-foil'), 'alternate-art');
  assert.strictEqual(op('textured-foil-p3'), 'special');
  assert.ok(categoryOrder('base') < categoryOrder('alternate-art'));
  assert.ok(categoryOrder('signature') < categoryOrder('other'));
  assert.strictEqual(categoryOrder('nonsense'), 90);
});

const { classifySet } = require('../lib/catalogCategories');

test('classifySet uses Scryfall set_type for MTG', () => {
  assert.strictEqual(classifySet({ game: 'mtg', setCode: 'DSK', setName: 'Duskmourn', sourceType: 'expansion' }), 'main');
  assert.strictEqual(classifySet({ game: 'mtg', setCode: 'DSC', setName: 'Duskmourn Commander', sourceType: 'commander' }), 'starter');
  assert.strictEqual(classifySet({ game: 'mtg', setCode: 'PDSK', setName: 'Duskmourn Promos', sourceType: 'promo' }), 'promo');
  assert.strictEqual(classifySet({ game: 'mtg', setCode: '2X2', setName: 'Double Masters 2022', sourceType: 'masters' }), 'special');
});

test('classifySet reads One Piece set code prefixes', () => {
  const op = (setCode, setName = '') => classifySet({ game: 'onepiece', setCode, setName });
  assert.strictEqual(op('OP-01', 'Romance Dawn'), 'main');
  assert.strictEqual(op('ST-10'), 'starter');
  assert.strictEqual(op('EB-01'), 'special');
  assert.strictEqual(op('PRB-02'), 'special');
  assert.strictEqual(op('OP-PR', 'Promotion Cards'), 'promo');
});

test('classifySet for Pokemon, Lorcana and Riftbound', () => {
  assert.strictEqual(classifySet({ game: 'pokemon', setCode: 'sv01', setName: 'Scarlet & Violet' }), 'main');
  assert.strictEqual(classifySet({ game: 'pokemon', setCode: 'svp', setName: 'SVP Black Star Promos' }), 'promo');
  assert.strictEqual(classifySet({ game: 'pokemon', setCode: 'sv03.5', setName: '151' }), 'special');
  assert.strictEqual(classifySet({ game: 'pokemon', setCode: 'tk-xy-n', setName: 'XY trainer Kit (Pikachu Libre)' }), 'starter');
  assert.strictEqual(classifySet({ game: 'lorcana', setCode: 'TFC', setName: 'The First Chapter' }), 'main');
  assert.strictEqual(classifySet({ game: 'lorcana', setCode: 'QU1', setName: "Illumineer's Quest" }), 'special');
  assert.strictEqual(classifySet({ game: 'riftbound', setCode: 'OGN', setName: 'Origins' }), 'main');
  assert.strictEqual(classifySet({ game: 'riftbound', setCode: 'OGS', setName: 'Proving Grounds' }), 'starter');
});

test('DON cards are found when the id is one of several joined numbers', () => {
  assert.strictEqual(classifyVariant({ game: 'onepiece', artVersion: 'uta', number: '77 don_77' }), 'don');
  assert.strictEqual(classifyVariant({ game: 'onepiece', artVersion: 'v1', number: 'OP01-001 1' }), 'base');
});
