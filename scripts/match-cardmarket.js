// Matches our catalog variants to Cardmarket listings and (optionally) stores the
// Cardmarket product id on each variant as providerVariantIds.cardmarketId.
//   node scripts/match-cardmarket.js --game=onepiece [--prod] [--write] [--limit-report=25]
// Default is a dry run that only prints match rates and examples of what failed.
require('dotenv').config();
const mongoose = require('mongoose');
const { GAME_IDS } = require('../lib/cardmarket');
const { resolveCatalogUri } = require('../lib/catalogUri');
const { matchByNumber, matchByNameAndSet, versionRank } = require('../lib/cardmarketMatch');

const BASE = 'https://downloads.s3.cardmarket.com/productCatalog/productList';
const HEADERS = { 'User-Agent': 'BinderSync/1.0 (+https://github.com/bmorasi/binder)', Accept: 'application/json' };
const CM_GAME_IDS = GAME_IDS;
const STRATEGY = { onepiece: 'number', lorcana: 'name', riftbound: 'name' };

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

async function main() {
  const game = arg('game');
  const prod = process.argv.includes('--prod');
  const write = process.argv.includes('--write');
  const lenient = process.argv.includes('--lenient');
  const reportLimit = Number(arg('limit-report', '25'));
  if (!STRATEGY[game]) throw new Error(`--game must be one of: ${Object.keys(STRATEGY).join(', ')}`);

  const uri = resolveCatalogUri(game, { prod });
  if (!uri) throw new Error('Missing catalog Mongo URI (MONGODB_URI_CATALOG / MONGODB_URI_DEV_CATALOG).');

  const res = await fetch(`${BASE}/products_singles_${CM_GAME_IDS[game]}.json`, { headers: HEADERS });
  if (!res.ok) throw new Error(`Cardmarket product list: HTTP ${res.status}`);
  const products = (await res.json()).products || [];
  console.log(`[${game}] ${products.length} Cardmarket listings`);

  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  try {
    const [printings, variants, oracleCards] = await Promise.all([
      db.collection('catalog_printings').find({ game }, { projection: { printingKey: 1, oracleKey: 1, setKey: 1, number: 1, providerPrintIds: 1, metadata: 1 } }).toArray(),
      db.collection('catalog_variants').find({ game }, { projection: { variantKey: 1, printingKey: 1, artVersion: 1, providerVariantIds: 1 } }).toArray(),
      db.collection('catalog_cards').find({ game }, { projection: { oracleKey: 1, canonicalName: 1, names: 1 } }).toArray(),
    ]);
    const nameByOracle = new Map(oracleCards.map((c) => [c.oracleKey, c.canonicalName || (c.names && (c.names.en || Object.values(c.names)[0])) || '']));
    const variantsByPrinting = new Map();
    for (const v of variants) {
      if (!variantsByPrinting.has(v.printingKey)) variantsByPrinting.set(v.printingKey, []);
      variantsByPrinting.get(v.printingKey).push({ variantKey: v.variantKey, artVersion: v.artVersion });
    }
    // One entry per printing; for number matching, fold printings that share a number.
    const entries = printings.map((p) => ({
      setKey: p.setKey,
      number: String(p.metadata?.cardSetId || p.providerPrintIds?.externalId || p.number || '').trim(),
      name: nameByOracle.get(p.oracleKey) || '',
      variants: variantsByPrinting.get(p.printingKey) || [],
    })).filter((e) => e.variants.length);

    const matchFn = (opts) => (STRATEGY[game] === 'number' ? matchByNumber(entries, products, opts) : matchByNameAndSet(entries, products, opts));
    const strict = matchFn({ lenient: false });
    const result = lenient ? matchFn({ lenient: true }) : strict;
    if (!lenient) {
      console.log(`[${game}] --lenient would add ${matchFn({ lenient: true }).matches.length - strict.matches.length} more variants (base art only)`);
    }
    const totalVariants = entries.reduce((n, e) => n + e.variants.length, 0);
    console.log(`[${game}] strategy=${STRATEGY[game]}: matched ${result.matches.length} of ${totalVariants} variants (${(100 * result.matches.length / Math.max(1, totalVariants)).toFixed(1)}%)`);
    if (STRATEGY[game] === 'name') {
      // Coverage per kind of version, so a gap in e.g. overnumbered or signature cards is visible.
      const kinds = ['base', 'alternate art', 'overnumbered', 'signature', 'other'];
      const matchedKeys = new Set(result.matches.map((m) => m.variantKey));
      const byKind = Object.fromEntries(kinds.map((k) => [k, { cards: 0, matched: 0 }]));
      for (const e of entries) {
        const kind = kinds[versionRank(e.name)];
        for (const v of e.variants) { byKind[kind].cards += 1; if (matchedKeys.has(v.variantKey)) byKind[kind].matched += 1; }
      }
      console.log(`[${game}] matched by version type:`, JSON.stringify(byKind));
      const sample = entries.filter((e) => versionRank(e.name) >= 2).slice(0, 8)
        .map((e) => ({ set: e.setKey, number: e.number, name: e.name, ids: e.variants.map((v) => v.variantKey).map((k) => result.matches.find((m) => m.variantKey === k)?.idProduct || null) }));
      console.log(`[${game}] sample overnumbered/signature rows:`, JSON.stringify(sample));
    }
    const reasons = new Map();
    for (const u of result.unmatched) reasons.set(u.reason.replace(/\d+/g, 'N'), (reasons.get(u.reason.replace(/\d+/g, 'N')) || 0) + 1);
    console.log(`[${game}] unmatched cards: ${result.unmatched.length}`, Object.fromEntries(reasons));
    // How far apart are our version counts and Cardmarket's listing counts?
    const gap = new Map();
    for (const u of result.unmatched) {
      if (typeof u.theirs !== 'number') continue;
      const key = `ours ${u.ours.length} / theirs ${u.theirs}`;
      gap.set(key, (gap.get(key) || 0) + 1);
    }
    if (gap.size) console.log(`[${game}] count gaps (top 15):`, Object.fromEntries([...gap].sort((a, b) => b[1] - a[1]).slice(0, 15)));
    // Show a few examples of each kind of failure rather than only the first rows.
    const shown = new Map();
    for (const u of result.unmatched) {
      const kind = u.reason.replace(/\d+/g, 'N');
      if ((shown.get(kind) || 0) >= Math.ceil(reportLimit / Math.max(1, reasons.size))) continue;
      shown.set(kind, (shown.get(kind) || 0) + 1);
      console.log('  -', JSON.stringify(u));
    }

    // Full list of what is left, for review (Actions run page), so a name-to-id mapping can be made.
    if (process.env.GITHUB_STEP_SUMMARY && result.unmatched.length) {
      const rows = result.unmatched.slice(0, 400).map((u) => `| ${String(u.setKey || u.number || '').replace(/\|/g, '/')} | ${String(u.name || '').replace(/\|/g, '/')} | ${String(u.reason).replace(/\|/g, '/')} |`);
      const md = [`### ${game}: ${result.unmatched.length} unmatched`, '', '| Set | Card | Reason |', '| --- | --- | --- |', ...rows, ''].join('\n');
      try { require('fs').appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n'); } catch (_err) { /* best effort */ }
    }

    if (!write) { console.log('Dry run: nothing written. Add --write to store ids.'); return; }
    const ops = result.matches.map((m) => ({
      updateOne: { filter: { game, variantKey: m.variantKey }, update: { $set: { 'providerVariantIds.cardmarketId': m.idProduct } } },
    }));
    let modified = 0;
    for (let i = 0; i < ops.length; i += 500) {
      const out = await db.collection('catalog_variants').bulkWrite(ops.slice(i, i + 500), { ordered: false });
      modified += out.modifiedCount;
    }
    console.log(`[${game}] wrote cardmarketId to ${modified} variants (${ops.length - modified} unchanged)`);
  } finally {
    await conn.close();
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
