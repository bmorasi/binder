const test = require('node:test');
const assert = require('node:assert');
const { normalizeRarity, primaryCardType } = require('../lib/catalogRarity');

const label = (r) => normalizeRarity(r).label;

test('rarity codes and names map to one label per meaning', () => {
  assert.strictEqual(label('C'), 'Common');
  assert.strictEqual(label('common'), 'Common');
  assert.strictEqual(label('UC'), 'Uncommon');
  assert.strictEqual(label('R'), 'Rare');
  assert.strictEqual(label('SR'), 'Super Rare');
  assert.strictEqual(label('Super Rare'), 'Super Rare');
  assert.strictEqual(label('SEC'), 'Secret Rare');
  assert.strictEqual(label('L'), 'Leader');
  assert.strictEqual(label('SP CARD'), 'Special');
  assert.strictEqual(label('TR'), 'Treasure Rare');
  assert.strictEqual(label('P'), 'Promo');
  assert.strictEqual(label('mythic'), 'Mythic');
  assert.strictEqual(label('Rare Holo'), 'Rare Holo');
  assert.strictEqual(label('Special illustration rare'), 'Special Illustration Rare');
  assert.strictEqual(label('Illustration rare'), 'Illustration Rare');
  assert.strictEqual(label('Double rare'), 'Double Rare');
  assert.strictEqual(label('Enchanted'), 'Enchanted');
  assert.strictEqual(label('Showcase'), 'Showcase');
  assert.strictEqual(label('unknown'), '');
  assert.strictEqual(label(''), '');
  assert.strictEqual(label('Weird Thing'), 'Weird Thing');
});

test('rarity ranks order common < rare < secret', () => {
  const rank = (r) => normalizeRarity(r).rank;
  assert.ok(rank('C') < rank('UC'));
  assert.ok(rank('UC') < rank('R'));
  assert.ok(rank('R') < rank('SR'));
  assert.ok(rank('SR') < rank('SEC'));
  assert.ok(rank('Enchanted') < rank('Iconic'));
});

test('primaryCardType picks the main type per game', () => {
  assert.strictEqual(primaryCardType('mtg', 'Legendary Creature — Elf Druid'), 'Creature');
  assert.strictEqual(primaryCardType('mtg', 'Artifact Creature — Golem'), 'Creature');
  assert.strictEqual(primaryCardType('mtg', 'Basic Land — Forest'), 'Land');
  assert.strictEqual(primaryCardType('pokemon', 'Trainer'), 'Trainer');
  assert.strictEqual(primaryCardType('pokemon', 'Pokemon'), 'Pokémon');
  assert.strictEqual(primaryCardType('pokemon', 'Water'), 'Pokémon');
  assert.strictEqual(primaryCardType('pokemon', 'Grass / Darkness'), 'Pokémon');
  assert.strictEqual(primaryCardType('pokemon', '', { name: 'Basic Fire Energy' }), 'Energy');
  assert.strictEqual(primaryCardType('pokemon', '', { name: "Professor's Research" }), '');
  assert.strictEqual(primaryCardType('pokemon', '', { category: 'Trainer', name: "Professor's Research" }), 'Trainer');
  assert.strictEqual(primaryCardType('pokemon', 'Water', { category: 'Trainer' }), 'Trainer');
  assert.strictEqual(primaryCardType('mtg', 'Card // Card'), '');
  assert.strictEqual(primaryCardType('mtg', 'Summon Dragon'), 'Creature');
  assert.strictEqual(primaryCardType('mtg', 'Ongoing Scheme'), 'Scheme');
  assert.strictEqual(primaryCardType('lorcana', 'Action - Song'), 'Action');
  assert.strictEqual(primaryCardType('onepiece', 'LEADER'), 'Leader');
  assert.strictEqual(primaryCardType('riftbound', 'Champion Unit'), 'Unit');
  assert.strictEqual(primaryCardType('riftbound', ''), '');
});
