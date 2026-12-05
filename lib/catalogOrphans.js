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

module.exports = { findOrphans, diffOrphans };
