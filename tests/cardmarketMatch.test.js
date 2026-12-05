const test = require('node:test');
const assert = require('node:assert');
const m = require('../lib/cardmarketMatch');

test('parseProductName splits number and tag and decodes entities', () => {
  assert.deepStrictEqual(m.parseProductName('Roronoa Zoro (OP01-001)'), { baseName: 'Roronoa Zoro', number: 'OP01-001', tag: '' });
  assert.deepStrictEqual(m.parseProductName('Weedle [Multiply]'), { baseName: 'Weedle', number: '', tag: 'Multiply' });
  assert.strictEqual(m.parseProductName('Whis&#39;s Coercion').baseName, "Whis's Coercion");
  assert.strictEqual(m.parseProductName('Auron (1-001)').number, '1-001');
});

test('matchByNumber pairs art versions with duplicate listings in order', () => {
  const products = [
    { idProduct: 20, name: 'Roronoa Zoro (OP01-001)' },
    { idProduct: 10, name: 'Roronoa Zoro (OP01-001)' },
    { idProduct: 30, name: 'Usopp (OP01-004)' },
  ];
  const cards = [
    { number: 'OP01-001', name: 'Roronoa Zoro', variants: [{ variantKey: 'a', artVersion: 'v1' }, { variantKey: 'a-foil', artVersion: 'v1' }, { variantKey: 'b', artVersion: 'p1' }] },
    { number: 'OP01-004', name: 'Usopp', variants: [{ variantKey: 'c', artVersion: 'v1' }] },
    { number: 'OP01-009', name: 'Missing', variants: [{ variantKey: 'd', artVersion: 'v1' }] },
  ];
  const { matches, unmatched } = m.matchByNumber(cards, products);
  const byKey = Object.fromEntries(matches.map((x) => [x.variantKey, x.idProduct]));
  assert.deepStrictEqual(byKey, { a: '10', 'a-foil': '10', b: '20', c: '30' });
  assert.strictEqual(unmatched.length, 1);
});

test('matchByNumber refuses groups whose counts differ', () => {
  const products = [{ idProduct: 1, name: 'X (OP01-001)' }, { idProduct: 2, name: 'X (OP01-001)' }];
  const cards = [{ number: 'OP01-001', name: 'X', variants: [{ variantKey: 'a', artVersion: 'v1' }] }];
  const { matches, unmatched } = m.matchByNumber(cards, products);
  assert.strictEqual(matches.length, 0);
  assert.match(unmatched[0].reason, /1 versions vs 2 listings/);
});

test('matchByNameAndSet maps a set to its expansion and matches by name', () => {
  const products = [
    { idProduct: 1, idExpansion: 100, name: 'Mickey Mouse - Brave Little Tailor' },
    { idProduct: 2, idExpansion: 100, name: 'Elsa - Snow Queen' },
    { idProduct: 3, idExpansion: 200, name: 'Elsa - Snow Queen' },
    { idProduct: 4, idExpansion: 200, name: 'Stitch - Rock Star' },
  ];
  const cards = [
    { setKey: 's1', number: '1', name: 'Mickey Mouse - Brave Little Tailor', variants: [{ variantKey: 'k1' }] },
    { setKey: 's1', number: '2', name: 'Elsa - Snow Queen', variants: [{ variantKey: 'k2' }] },
    { setKey: 's2', number: '1', name: 'Stitch - Rock Star', variants: [{ variantKey: 'k3' }] },
    { setKey: 's2', number: '2', name: 'Elsa - Snow Queen', variants: [{ variantKey: 'k4' }] },
  ];
  const { matches, unmatched } = m.matchByNameAndSet(cards, products);
  assert.deepStrictEqual(Object.fromEntries(matches.map((x) => [x.variantKey, x.idProduct])), { k1: '1', k2: '2', k3: '4', k4: '3' });
  assert.strictEqual(unmatched.length, 0);
});

test('compareArtVersions puts v-series before p-series', () => {
  assert.deepStrictEqual(['p1', 'v2', 'v1'].sort(m.compareArtVersions), ['v1', 'v2', 'p1']);
});

test('matchByNumber ignores reprint listings in other expansions', () => {
  const products = [
    { idProduct: 1, idExpansion: 10, name: 'Zoro (OP01-001)' },
    { idProduct: 2, idExpansion: 10, name: 'Zoro (OP01-002)' },
    { idProduct: 3, idExpansion: 10, name: 'Zoro (OP01-003)' },
    { idProduct: 90, idExpansion: 99, name: 'Zoro (OP01-001)' },
  ];
  const cards = [{ number: 'OP01-001', name: 'Zoro', variants: [{ variantKey: 'a', artVersion: 'v1' }] }];
  const { matches } = m.matchByNumber(cards, products);
  assert.deepStrictEqual(matches, [{ variantKey: 'a', idProduct: '1' }]);
});

test('matchByNumber lenient assigns only the base art when counts differ', () => {
  const products = [{ idProduct: 5, idExpansion: 1, name: 'A (OP01-001)' }, { idProduct: 4, idExpansion: 1, name: 'A (OP01-001)' }];
  const cards = [{ number: 'OP01-001', name: 'A', variants: [{ variantKey: 'a', artVersion: 'v1' }] }];
  assert.strictEqual(m.matchByNumber(cards, products).matches.length, 0);
  assert.deepStrictEqual(m.matchByNumber(cards, products, { lenient: true }).matches, [{ variantKey: 'a', idProduct: '4' }]);
  const many = [{ number: 'OP01-001', name: 'A', variants: [{ variantKey: 'a', artVersion: 'v1' }, { variantKey: 'b', artVersion: 'p1' }, { variantKey: 'c', artVersion: 'p2' }] }];
  assert.strictEqual(m.matchByNumber(many, products.slice(0, 1), { lenient: true }).matches.length, 1);
  assert.deepStrictEqual(m.matchByNumber(many, products, { lenient: true }).matches, [{ variantKey: 'a', idProduct: '4' }]);
});

test('matchByNumber lenient gives a lone alt art the higher of two listings', () => {
  const products = [{ idProduct: 5, idExpansion: 1, name: 'A (OP01-001)' }, { idProduct: 4, idExpansion: 1, name: 'A (OP01-001)' }];
  const alt = [{ number: 'OP01-001', name: 'A', variants: [{ variantKey: 'x', artVersion: 'p2' }] }];
  assert.strictEqual(m.matchByNumber(alt, products).matches.length, 0);
  assert.deepStrictEqual(m.matchByNumber(alt, products, { lenient: true }).matches, [{ variantKey: 'x', idProduct: '5' }]);
  const three = [...products, { idProduct: 6, idExpansion: 1, name: 'A (OP01-001)' }];
  assert.strictEqual(m.matchByNumber(alt, three, { lenient: true }).matches.length, 0);
});

test('matchByNameAndSet pools alt-art and signature rows under the plain name', () => {
  assert.strictEqual(m.baseCardName('Jinx - Loose Cannon (Signature)'), 'Jinx - Loose Cannon');
  assert.strictEqual(m.baseCardName('Recruit (271) // Buff'), 'Recruit');
  const products = [
    { idProduct: 30, idExpansion: 1, name: 'Jinx, Loose Cannon' },
    { idProduct: 10, idExpansion: 1, name: 'Jinx, Loose Cannon' },
    { idProduct: 20, idExpansion: 1, name: 'Jinx, Loose Cannon' },
  ];
  const cards = [
    { setKey: 's', number: '299', name: 'Jinx, Loose Cannon (Signature)', variants: [{ variantKey: 'sig' }] },
    { setKey: 's', number: '10', name: 'Jinx, Loose Cannon', variants: [{ variantKey: 'base' }] },
    { setKey: 's', number: '250', name: 'Jinx, Loose Cannon (Alternate Art)', variants: [{ variantKey: 'alt' }] },
  ];
  const { matches } = m.matchByNameAndSet(cards, products);
  assert.deepStrictEqual(Object.fromEntries(matches.map((x) => [x.variantKey, x.idProduct])), { base: '10', alt: '20', sig: '30' });
});

test('matchByNameAndSet lenient pairs the base card with the lowest listing id', () => {
  const products = [{ idProduct: 9, idExpansion: 1, name: 'Ahri' }, { idProduct: 4, idExpansion: 1, name: 'Ahri' }];
  const cards = [{ setKey: 's', number: '1', name: 'Ahri', variants: [{ variantKey: 'a' }] }];
  assert.strictEqual(m.matchByNameAndSet(cards, products).matches.length, 0);
  assert.deepStrictEqual(m.matchByNameAndSet(cards, products, { lenient: true }).matches, [{ variantKey: 'a', idProduct: '4' }]);
});

test('matchByNameAndSet accepts a name that is the Cardmarket name minus a prefix', () => {
  const products = [
    { idProduct: 1, idExpansion: 1, name: 'Renekton, Butcher of the Sands' },
    { idProduct: 2, idExpansion: 1, name: 'Nasus, Curator of the Sands' },
    { idProduct: 3, idExpansion: 1, name: 'Elsa Snow Queen' },
  ];
  const cards = [
    { setKey: 's', number: '1', name: 'Butcher of the Sands', variants: [{ variantKey: 'a' }] },
    { setKey: 's', number: '2', name: 'Curator of the Sands', variants: [{ variantKey: 'b' }] },
    { setKey: 's', number: '3', name: 'Elsa Snow Queen', variants: [{ variantKey: 'c' }] },
  ];
  const { matches } = m.matchByNameAndSet(cards, products);
  assert.deepStrictEqual(Object.fromEntries(matches.map((x) => [x.variantKey, x.idProduct])), { a: '1', b: '2', c: '3' });
});

test('matchByNameAndSet lines versions up base < alt art < overnumbered < signature, whatever their numbers', () => {
  const products = [30, 10, 40, 20].map((id) => ({ idProduct: id, idExpansion: 1, name: 'Jinx, Loose Cannon' }));
  const cards = [
    { setKey: 's', number: '229', name: 'Jinx, Loose Cannon (Signature)', variants: [{ variantKey: 'sig' }] },
    { setKey: 's', number: '229', name: 'Jinx, Loose Cannon (Overnumbered)', variants: [{ variantKey: 'over' }] },
    { setKey: 's', number: '40a', name: 'Jinx, Loose Cannon (Alternate Art)', variants: [{ variantKey: 'alt' }] },
    { setKey: 's', number: '40', name: 'Jinx, Loose Cannon', variants: [{ variantKey: 'base' }] },
  ];
  const { matches } = m.matchByNameAndSet(cards, products);
  assert.deepStrictEqual(Object.fromEntries(matches.map((x) => [x.variantKey, x.idProduct])), { base: '10', alt: '20', over: '30', sig: '40' });
});

test('matchByNameAndSet lenient pairs base with the lowest id and signature with the highest', () => {
  const products = [30, 10, 20].map((id) => ({ idProduct: id, idExpansion: 1, name: 'Kai Sa' }));
  const cards = [
    { setKey: 's', number: '299', name: 'Kai Sa (Signature)', variants: [{ variantKey: 'sig' }] },
    { setKey: 's', number: '40', name: 'Kai Sa', variants: [{ variantKey: 'base' }] },
  ];
  const { matches } = m.matchByNameAndSet(cards, products, { lenient: true });
  assert.deepStrictEqual(Object.fromEntries(matches.map((x) => [x.variantKey, x.idProduct])), { base: '10', sig: '30' });
});

test('matchByNameAndSet lenient gives a lone alt art the higher of two listings, but never the base listing', () => {
  const two = [{ idProduct: 4, idExpansion: 1, name: 'Sett Kingpin' }, { idProduct: 9, idExpansion: 1, name: 'Sett Kingpin' }];
  const alt = [{ setKey: 's', number: '1', name: 'Sett Kingpin (Alternate Art)', variants: [{ variantKey: 'a' }] }];
  assert.deepStrictEqual(m.matchByNameAndSet(alt, two, { lenient: true }).matches, [{ variantKey: 'a', idProduct: '9' }]);
  const three = [...two, { idProduct: 12, idExpansion: 1, name: 'Sett Kingpin' }];
  assert.strictEqual(m.matchByNameAndSet(alt, three, { lenient: true }).matches.length, 0);
});

test('matchByNameAndSet lenient never gives a signature or alt art the base listing', () => {
  const products = [{ idProduct: 4, idExpansion: 1, name: 'Ahri Inquisitive' }, { idProduct: 9, idExpansion: 1, name: 'Ahri Inquisitive' }];
  const cards = [{ setKey: 's', number: '1', name: 'Ahri Inquisitive (Signature)', variants: [{ variantKey: 'a' }] }];
  assert.deepStrictEqual(m.matchByNameAndSet(cards, products, { lenient: true }).matches, [{ variantKey: 'a', idProduct: '9' }]);
});

test('matchByNameAndSet matches promo sets against the expansions no set claimed', () => {
  const products = [
    { idProduct: 1, idExpansion: 100, name: 'Annie Fiery' }, { idProduct: 2, idExpansion: 100, name: 'Ahri Charmer' },
    { idProduct: 3, idExpansion: 100, name: 'Teemo Scout' },
    { idProduct: 50, idExpansion: 900, name: 'Annie Fiery' },
  ];
  const cards = [
    { setKey: 'main', number: '1', name: 'Annie Fiery', variants: [{ variantKey: 'm1' }] },
    { setKey: 'main', number: '2', name: 'Ahri Charmer', variants: [{ variantKey: 'm2' }] },
    { setKey: 'main', number: '3', name: 'Teemo Scout', variants: [{ variantKey: 'm3' }] },
    { setKey: 'promo', number: '1', name: 'Annie Fiery', variants: [{ variantKey: 'p1' }] },
    { setKey: 'promo', number: '2', name: 'Mystery Card', variants: [{ variantKey: 'p2' }] },
    { setKey: 'promo', number: '3', name: 'Other Mystery', variants: [{ variantKey: 'p3' }] },
  ];
  const { matches, unmatched } = m.matchByNameAndSet(cards, products);
  assert.deepStrictEqual(Object.fromEntries(matches.map((x) => [x.variantKey, x.idProduct])), { m1: '1', m2: '2', m3: '3', p1: '50' });
  assert.deepStrictEqual(unmatched.map((u) => u.name).sort(), ['Mystery Card', 'Other Mystery']);
});
