const test = require('node:test');
const assert = require('node:assert');
const { riftboundNumber, riftboundName, preferRiftboundPrint } = require('../scripts/build-public-tcg-dataset');
const { buildCatalogKeysFromLegacyCard } = require('../lib/catalogKeys');

const keyOf = (c, setCode) => buildCatalogKeysFromLegacyCard({
  game: 'Riftbound', name: riftboundName(c), setCode, number: riftboundNumber(c), rarity: c.classification.rarity,
});

test('riftboundNumber reads the print code from riftbound_id', () => {
  assert.strictEqual(riftboundNumber({ riftbound_id: 'ogn-302*-298', collector_number: 302 }), '302*');
  assert.strictEqual(riftboundNumber({ riftbound_id: 'ogn-302-298', collector_number: 302 }), '302');
  assert.strictEqual(riftboundNumber({ riftbound_id: 'ven-088a-166', collector_number: 88 }), '88a');
  assert.strictEqual(riftboundNumber({ riftbound_id: 'ven-r04', collector_number: 4 }), 'R4');
  assert.strictEqual(riftboundNumber({ riftbound_id: 'ven-sp2-006', collector_number: 2 }), 'SP2');
  assert.strictEqual(riftboundNumber({ riftbound_id: 'opp-013-221', collector_number: 13 }), '13/221');
  assert.strictEqual(riftboundNumber({ collector_number: 7 }), '7');
});

test('riftboundName adds the version a print is missing', () => {
  assert.strictEqual(riftboundName({ name: 'Jayce, Hammer in Hand', riftbound_id: 'ven-088a-166', metadata: {} }), 'Jayce, Hammer in Hand (Alternate Art)');
  assert.strictEqual(riftboundName({ name: 'Darius (Signature)', riftbound_id: 'ogn-302*-298', metadata: { signature: true } }), 'Darius (Signature)');
  assert.strictEqual(riftboundName({ name: 'Darius', riftbound_id: 'ogn-253-298', metadata: {} }), 'Darius');
});

test('Signature and Overnumbered legends no longer share a key', () => {
  const sig = { name: 'Darius - Hand of Noxus (Signature)', riftbound_id: 'ogn-302*-298', classification: { rarity: 'Showcase' }, metadata: { signature: true } };
  const over = { name: 'Darius - Hand of Noxus (Overnumbered)', riftbound_id: 'ogn-302-298', classification: { rarity: 'Showcase' }, metadata: { overnumbered: true } };
  const a = keyOf(sig, 'OGN');
  const b = keyOf(over, 'OGN');
  assert.notStrictEqual(a.printingKey, b.printingKey);
  assert.notStrictEqual(a.variantKey, b.variantKey);
  assert.strictEqual(a.printingKey, 'riftbound:riftbound:ogn:302s');
});

test('a Metal print gets its own key next to the plain promo', () => {
  const plain = { name: 'Ahri - Nine-Tailed Fox', riftbound_id: 'opp-255-298', classification: { rarity: 'Promo' }, metadata: {} };
  const metal = { name: 'Ahri - Nine-Tailed Fox (Metal)', riftbound_id: 'opp-255-298', classification: { rarity: 'Promo' }, metadata: {} };
  assert.strictEqual(riftboundNumber(metal), '255m/298');
  assert.notStrictEqual(keyOf(plain, 'OPP').printingKey, keyOf(metal, 'OPP').printingKey);
});

test('of two records for one print, the one naming its champion is kept', () => {
  const short = { name: 'Rogue Assassin', riftbound_id: 'ven-139-166', media: { image_url: 'x' } };
  const full = { name: 'Akali - Rogue Assassin', riftbound_id: 'ven-139-166', media: { image_url: 'x' } };
  assert.strictEqual(preferRiftboundPrint(full, short), true);
  assert.strictEqual(preferRiftboundPrint(short, full), false);
});

test('the final record beats the placeholder even when the names match', () => {
  const placeholder = { name: 'Sky Cruiser', tcgplayer_id: null, metadata: { updated_on: '2026-07-11T00:15:36Z' } };
  const final = { name: 'Sky Cruiser', tcgplayer_id: '706109', metadata: { updated_on: '2026-07-17T20:38:06Z' } };
  assert.strictEqual(preferRiftboundPrint(placeholder, final), false);
  assert.strictEqual(preferRiftboundPrint(final, placeholder), true);
});
