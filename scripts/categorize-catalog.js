// Sets the standard version category (lib/catalogCategories.js) and the matching
// displayOrder on existing catalog variants, without a full catalog re-sync.
//   node scripts/categorize-catalog.js --games=onepiece,riftbound [--prod] [--write]
// Default is a dry run that prints, per game, how each raw art version is categorised,
// so the rules can be checked before anything is stored.
require('dotenv').config();
const mongoose = require('mongoose');
const { resolveCatalogUri, KNOWN_GAMES } = require('../lib/catalogUri');
const { classifyVariant, categoryOrder, CATEGORIES } = require('../lib/catalogCategories');

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function summary(md) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  try { require('fs').appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n'); } catch (_err) { /* best effort */ }
}

async function runGame(game, { prod, write }) {
  const uri = resolveCatalogUri(game, { prod });
  if (!uri) throw new Error(`Missing catalog Mongo URI for ${game}`);
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  try {
    const [printings, variants, cards] = await Promise.all([
      db.collection('catalog_printings').find({ game }, { projection: { printingKey: 1, oracleKey: 1, number: 1, metadata: 1 } }).toArray(),
      db.collection('catalog_variants').find({ game }, { projection: { variantKey: 1, printingKey: 1, artVersion: 1, rarity: 1, category: 1, displayOrder: 1 } }).toArray(),
      db.collection('catalog_cards').find({ game }, { projection: { oracleKey: 1, canonicalName: 1, names: 1 } }).toArray(),
    ]);
    const nameByOracle = new Map(cards.map((c) => [c.oracleKey, c.canonicalName || c.names?.en || '']));
    const printingByKey = new Map(printings.map((p) => [p.printingKey, p]));

    const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
    const byArt = new Map(); // "category <- artVersion" -> count
    const ops = [];
    for (const v of variants) {
      const p = printingByKey.get(v.printingKey) || {};
      const category = classifyVariant({
        game,
        name: nameByOracle.get(p.oracleKey) || '',
        artVersion: v.artVersion,
        rarity: v.rarity,
        number: p.metadata?.localId || p.metadata?.cardSetId || p.number || '',
      });
      counts[category] += 1;
      const artKey = `${category} <- ${v.artVersion || 'v1'}${category !== 'base' && (!v.artVersion || v.artVersion === 'v1') ? ` (rarity ${v.rarity || '?'})` : ''}`;
      byArt.set(artKey, (byArt.get(artKey) || 0) + 1);
      const displayOrder = categoryOrder(category);
      if (v.category !== category || v.displayOrder !== displayOrder) {
        ops.push({ updateOne: { filter: { game, variantKey: v.variantKey }, update: { $set: { category, displayOrder } } } });
      }
    }

    console.log(`\n[${game}] ${variants.length} variants:`, JSON.stringify(counts));
    // Every non-base label, most common first, so wrong rules are easy to spot.
    const labels = [...byArt.entries()].filter(([k]) => !k.startsWith('base <- v1')).sort((a, b) => b[1] - a[1]);
    for (const [label, n] of labels.slice(0, 80)) console.log(`  ${String(n).padStart(5)}  ${label}`);
    if (labels.length > 80) console.log(`  ... ${labels.length - 80} more labels`);
    summary([
      `### ${game}: ${variants.length} variants, ${ops.length} to update`, '',
      '| Category | Variants |', '| --- | --- |', ...Object.entries(counts).map(([c, n]) => `| ${c} | ${n} |`), '',
      '<details><summary>Labels</summary>', '', '| Variants | Category <- art version |', '| --- | --- |',
      ...labels.slice(0, 300).map(([k, n]) => `| ${n} | ${k.replace(/\|/g, '/')} |`), '', '</details>', '',
    ].join('\n'));

    if (!write) { console.log(`[${game}] dry run: ${ops.length} variants would change.`); return; }
    let modified = 0;
    for (let i = 0; i < ops.length; i += 500) {
      const out = await db.collection('catalog_variants').bulkWrite(ops.slice(i, i + 500), { ordered: false });
      modified += out.modifiedCount;
    }
    console.log(`[${game}] wrote category to ${modified} variants.`);
  } finally {
    await conn.close();
  }
}

async function main() {
  const raw = arg('games', 'all');
  const games = raw === 'all' ? KNOWN_GAMES : raw.split(',').map((g) => g.trim()).filter(Boolean);
  const unknown = games.filter((g) => !KNOWN_GAMES.includes(g));
  if (unknown.length) throw new Error(`Unknown game(s): ${unknown.join(', ')}. Use: ${KNOWN_GAMES.join(', ')}`);
  const opts = { prod: process.argv.includes('--prod'), write: process.argv.includes('--write') };
  let failed = 0;
  for (const game of games) {
    try { await runGame(game, opts); } catch (err) { failed += 1; console.error(`[${game}] ${err.message}`); }
  }
  if (failed) process.exit(1);
}

main().catch((err) => { console.error(err.message); process.exit(1); });
