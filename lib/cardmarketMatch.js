// Matching our catalog to Cardmarket product listings (see lib/cardmarket.js).
// Pure functions: no network, no database.

const ENTITIES = { '&#39;': "'", '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>' };

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&(?:#39|quot|amp|lt|gt);/g, (m) => ENTITIES[m] || m);
}

// "Roronoa Zoro (OP01-001)" -> { baseName: "Roronoa Zoro", number: "OP01-001" }
// "Weedle [Multiply]"       -> { baseName: "Weedle", tag: "Multiply" }
function parseProductName(rawName) {
  let name = decodeEntities(rawName).trim();
  let number = '';
  let tag = '';
  const tagMatch = name.match(/\s*\[(.*)\]\s*$/);
  if (tagMatch) { tag = tagMatch[1].trim(); name = name.slice(0, tagMatch.index).trim(); }
  const numMatch = name.match(/\s*\(([A-Za-z0-9]+(?:-[A-Za-z0-9]+)+)\)\s*$/);
  if (numMatch) { number = numMatch[1].toUpperCase(); name = name.slice(0, numMatch.index).trim(); }
  return { baseName: name, number, tag };
}

function normalizeName(text) {
  return decodeEntities(text)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function normalizeNumber(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

// Cardmarket lists every art version of a card as its own product, in the order it
// was added. We pair them with our art versions in order and only accept a group when
// the counts are identical; otherwise the group is reported and left alone.
function assignInOrder(versions, products) {
  if (!versions.length || !products.length) return { reason: 'nothing to match' };
  if (versions.length !== products.length) return { reason: `${versions.length} versions vs ${products.length} listings` };
  const sorted = [...products].sort((a, b) => Number(a.idProduct) - Number(b.idProduct));
  return { pairs: versions.map((version, i) => ({ version, idProduct: String(sorted[i].idProduct) })) };
}

// versionOrder: "v1","v2","p1"... -> v-series first, then p-series, numeric within each.
function compareArtVersions(a, b) {
  const rank = (v) => {
    const m = String(v || 'v1').toLowerCase().match(/^([a-z]*)(\d*)$/);
    const prefix = m ? m[1] : String(v);
    const n = m && m[2] ? Number(m[2]) : 0;
    return [prefix === 'v' || prefix === '' ? 0 : 1, prefix, n];
  };
  const [ga, pa, na] = rank(a); const [gb, pb, nb] = rank(b);
  return ga - gb || pa.localeCompare(pb) || na - nb;
}

// Cardmarket also lists reprints of a card number inside other expansions (starter decks,
// premium boosters...). The "home" expansion of a number prefix such as OP01 is the one
// holding most of that prefix's listings; only listings there are paired with our versions.
function homeExpansions(products) {
  const counts = new Map(); // prefix -> Map(expansion -> count)
  for (const product of products) {
    const { number } = parseProductName(product.name);
    if (!number) continue;
    const prefix = normalizeNumber(number).split('-')[0];
    if (!counts.has(prefix)) counts.set(prefix, new Map());
    const byExpansion = counts.get(prefix);
    const key = String(product.idExpansion);
    byExpansion.set(key, (byExpansion.get(key) || 0) + 1);
  }
  const home = new Map();
  for (const [prefix, byExpansion] of counts) {
    home.set(prefix, [...byExpansion].sort((a, b) => b[1] - a[1])[0][0]);
  }
  return home;
}

// Games whose Cardmarket names carry the collector number: group products by number.
function matchByNumber(cards, products, { lenient = false } = {}) {
  const home = homeExpansions(products);
  const byNumber = new Map();
  for (const product of products) {
    const { number } = parseProductName(product.name);
    if (!number) continue;
    const key = normalizeNumber(number);
    if (String(product.idExpansion) !== home.get(key.split('-')[0])) continue;
    if (!byNumber.has(key)) byNumber.set(key, []);
    byNumber.get(key).push(product);
  }
  const matches = [];
  const unmatched = [];
  for (const card of cards) {
    const listings = byNumber.get(normalizeNumber(card.number)) || [];
    const versions = [...new Set(card.variants.map((v) => v.artVersion || 'v1'))].sort(compareArtVersions);
    let result = assignInOrder(versions, listings);
    // Lenient: Cardmarket adds the base art first, so v1 is the lowest listing id whatever the
    // counts. A lone non-base art next to two listings is the higher one. Our other art
    // versions stay unpriced rather than risk a wrong price.
    if (!result.pairs && lenient && listings.length) {
      const sorted = [...listings].sort((a, b) => Number(a.idProduct) - Number(b.idProduct));
      if (versions[0] === 'v1') result = { pairs: [{ version: 'v1', idProduct: String(sorted[0].idProduct) }] };
      else if (versions.length === 1 && listings.length === 2) result = { pairs: [{ version: versions[0], idProduct: String(sorted[1].idProduct) }] };
    }
    if (result.pairs) {
      for (const { version, idProduct } of result.pairs) {
        for (const variant of card.variants.filter((v) => (v.artVersion || 'v1') === version)) {
          matches.push({ variantKey: variant.variantKey, idProduct });
        }
      }
    } else unmatched.push({ number: card.number, name: card.name, reason: result.reason, ours: versions, theirs: listings.length });
  }
  return { matches, unmatched };
}

// Our catalog lists alternate arts, signatures and overnumbered cards as separate cards with
// a suffix ("Jinx - Loose Cannon (Signature)", "Recruit (271) // Buff"); Cardmarket lists them
// all under the plain name, in the order they were added. Strip the suffix to pool them.
function baseCardName(name) {
  let out = String(name || '').replace(/\s*\/\/.*$/, '');
  for (let i = 0; i < 3; i += 1) out = out.replace(/\s*\([^)]*\)\s*$/, '');
  return out.trim() || String(name || '');
}

// "butcher of the sands" is close enough to "renekton butcher of the sands": one name is the
// other with extra whole words at either end. Returns the single Cardmarket name that fits, or ''.
function closeNameKey(key, candidates, taken) {
  if (key.length < 8) return '';
  const hits = [];
  for (const other of candidates) {
    if (taken.has(other) || other === key) continue;
    const [short, long] = key.length < other.length ? [key, other] : [other, key];
    if (short.length < 8) continue;
    if (long.startsWith(short + ' ') || long.endsWith(' ' + short)) hits.push(other);
  }
  return hits.length === 1 ? hits[0] : '';
}

// Cardmarket adds the versions of a card in this order (checked against its price guide:
// base < overnumbered < signature), so our rows are lined up the same way before pairing.
function versionRank(name) {
  const tag = (String(name || '').match(/\(([^)]*)\)\s*$/) || [])[1] || '';
  const t = tag.toLowerCase();
  if (!t || /^\d+$/.test(t)) return 0;
  if (t.includes('alternate')) return 1;
  if (t.includes('overnumbered')) return 2;
  if (t.includes('signature')) return 3;
  return 4;
}

// Pair one name group (our versions of a card, any set) with Cardmarket's listings of that name.
function matchNameGroup(key, group, names, claimedKeys, lenient, matches, unmatched) {
  group.sort((a, b) => versionRank(a.name) - versionRank(b.name) || String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
  let listings = names.get(key);
  if (!listings) {
    const close = closeNameKey(key, names.keys(), claimedKeys);
    listings = close ? names.get(close) : [];
  }
  let result = assignInOrder(group.map((_, i) => i), listings);
  // Lenient: Cardmarket has more listings than we have cards (versions our catalog lacks).
  // Its ids rise base < alt art < overnumbered < signature, so only the two ends are certain:
  // our base card is the lowest id, our signature is the highest id (when there are 3+),
  // and a lone non-base card next to a base listing is the highest id. Anything in the
  // middle stays unpriced rather than risk a wrong price.
  if (!result.pairs && lenient && listings.length > group.length) {
    const sorted = [...listings].sort((a, b) => Number(a.idProduct) - Number(b.idProduct));
    const pairs = [];
    const first = group[0];
    const last = group[group.length - 1];
    if (versionRank(first.name) === 0) pairs.push({ version: 0, idProduct: String(sorted[0].idProduct) });
    if (versionRank(last.name) === 3 && listings.length >= 3) pairs.push({ version: group.length - 1, idProduct: String(sorted[sorted.length - 1].idProduct) });
    else if (group.length === 1 && versionRank(first.name) > 0 && listings.length === 2) pairs.push({ version: 0, idProduct: String(sorted[1].idProduct) });
    if (pairs.length) result = { pairs };
  }
  if (!result.pairs) { for (const c of group) unmatched.push({ setKey: c.setKey, name: c.name, reason: result.reason }); return; }
  for (const { version, idProduct } of result.pairs) {
    for (const variant of group[version].variants) matches.push({ variantKey: variant.variantKey, idProduct });
  }
}

function groupByBaseName(cards) {
  const byName = new Map();
  for (const c of cards) {
    const key = normalizeName(baseCardName(c.name));
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(c);
  }
  return byName;
}

// Games with names only: each of our sets is mapped to the Cardmarket expansion that
// contains most of its card names, then cards are matched by exact normalized name.
// Promo sets (no expansion of their own) are then matched against the expansions no set
// claimed, which is where Cardmarket keeps promo printings.
function matchByNameAndSet(cards, products, { lenient = false } = {}) {
  const productsByExpansion = new Map();
  for (const product of products) {
    const key = String(product.idExpansion);
    if (!productsByExpansion.has(key)) productsByExpansion.set(key, new Map());
    const names = productsByExpansion.get(key);
    const name = normalizeName(parseProductName(product.name).baseName);
    if (!names.has(name)) names.set(name, []);
    names.get(name).push(product);
  }

  const cardsBySet = new Map();
  for (const card of cards) {
    if (!cardsBySet.has(card.setKey)) cardsBySet.set(card.setKey, []);
    cardsBySet.get(card.setKey).push(card);
  }

  const matches = [];
  const unmatched = [];
  const claimed = new Set();
  const promoCards = [];
  for (const [setKey, setCards] of cardsBySet) {
    let best = null;
    for (const [expansion, names] of productsByExpansion) {
      const hits = setCards.filter((c) => {
        const key = normalizeName(baseCardName(c.name));
        return names.has(key) || closeNameKey(key, names.keys(), new Set());
      }).length;
      if (!best || hits > best.hits) best = { expansion, hits };
    }
    if (!best || best.hits < Math.max(1, Math.ceil(setCards.length * 0.5))) {
      promoCards.push(...setCards.map((c) => ({ ...c, setKey })));
      continue;
    }
    claimed.add(best.expansion);
    const names = productsByExpansion.get(best.expansion);
    // Cards sharing a name inside one set (different numbers or art) are matched in order.
    const byName = groupByBaseName(setCards.map((c) => ({ ...c, setKey })));
    for (const [key, group] of byName) matchNameGroup(key, group, names, byName, lenient, matches, unmatched);
  }

  if (promoCards.length) {
    const pool = new Map();
    for (const [expansion, names] of productsByExpansion) {
      if (claimed.has(expansion)) continue;
      for (const [name, list] of names) {
        if (!pool.has(name)) pool.set(name, []);
        pool.get(name).push(...list);
      }
    }
    const byName = groupByBaseName(promoCards);
    for (const [key, group] of byName) {
      if (!pool.has(key)) { for (const c of group) unmatched.push({ setKey: c.setKey, name: c.name, reason: 'no Cardmarket expansion matches this set' }); continue; }
      matchNameGroup(key, group, pool, byName, lenient, matches, unmatched);
    }
  }
  return { matches, unmatched };
}

module.exports = { versionRank, baseCardName, decodeEntities, parseProductName, normalizeName, normalizeNumber, assignInOrder, compareArtVersions, matchByNumber, matchByNameAndSet };
