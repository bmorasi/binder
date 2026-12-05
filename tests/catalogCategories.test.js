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
  assert.strictEqual(op('mystery-thing'), 'other');
  assert.ok(categoryOrder('base') < categoryOrder('alternate-art'));
  assert.ok(categoryOrder('signature') < categoryOrder('other'));
  assert.strictEqual(categoryOrder('nonsense'), 90);
});
