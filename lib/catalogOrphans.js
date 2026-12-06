// Catalog rows that point at nothing: variants whose printing is gone, printings with no
// variants, cards with no printings. Left behind when keys change between syncs.
async function findOrphans(db, game) {
  const [printingKeys, variantPrintingKeys, oracleKeys, printingOracleKeys] = await Promise.all([
    db.collection('catalog_printings').distinct('printingKey', { game }),
    db.collection('catalog_variants').distinct('printingKey', { game }),
    db.collection('catalog_cards').distinct('oracleKey', { game }),
    db.collection('catalog_printings').distinct('oracleKey', { game }),
  ]);
  return diffOrphans({ printingKeys, variantPrintingKeys, oracleKeys, printingOracleKeys });
}

// Pure part, for tests: which keys are orphaned.
function diffOrphans({ printingKeys = [], variantPrintingKeys = [], oracleKeys = [], printingOracleKeys = [] }) {
  const p = new Set(printingKeys);
  const vp = new Set(variantPrintingKeys);
  const po = new Set(printingOracleKeys);
  return {
    variantPrintingKeys: variantPrintingKeys.filter((k) => !p.has(k)),
    printingKeys: printingKeys.filter((k) => !vp.has(k)),
    oracleKeys: oracleKeys.filter((k) => !po.has(k)),
  };
}

// Loose identity of a printingKey ("game:game:set:number[:type]"): set + number with case,
// punctuation and leading zeros ignored. Two keys that agree here are the same printing
// written two ways, which is what a key-format change between syncs leaves behind.
function looseKey(key) {
  const [, , set = '', number = ''] = String(key).split(':');
  const clean = (v) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${clean(set)}|${clean(number).replace(/^0+(?=\w)/, '')}`;
}

// Orphan printingKeys that match a live printing loosely, and the sets the orphans come from.
function describeOrphanKeys(orphanKeys = [], liveKeys = []) {
  const live = new Set(liveKeys.map(looseKey));
  const bySet = new Map();
  let nearLive = 0;
  for (const k of orphanKeys) {
    if (live.has(looseKey(k))) nearLive++;
    const set = String(k).split(':')[2] || '?';
    bySet.set(set, (bySet.get(set) || 0) + 1);
  }
  const topSets = [...bySet.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
  return { nearLive, setCount: bySet.size, topSets };
}

module.exports = { findOrphans, diffOrphans, looseKey, describeOrphanKeys };
