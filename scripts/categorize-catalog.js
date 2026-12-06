// Sets the standard version category (lib/catalogCategories.js) and the matching
// displayOrder, rarity label/rank on existing catalog variants, the primary card type on
// catalog cards and the set type on catalog sets,
// without a full catalog re-sync.
//   node scripts/categorize-catalog.js --games=onepiece,riftbound [--prod] [--write]
// Default is a dry run that prints, per game, how each raw art version is categorised,
// so the rules can be checked before anything is stored.
require('dotenv').config();
const mongoose = require('mongoose');
const { resolveCatalogUri, KNOWN_GAMES } = require('../lib/catalogUri');
const { classifyVariant, categoryOrder, CATEGORIES, classifySet, SET_TYPES } = require('../lib/catalogCategories');
const { normalizeRarity, primaryCardType } = require('../lib/catalogRarity');

function arg(name, fallback = '') {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function summary(md) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  try { require('fs').appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n'); } catch (_err) { /* best effort */ }
}

// Scryfall set code (upper case) -> set_type, e.g. DSK -> expansion, DSC -> commander.
async function fetchScryfallSetTypes() {
  const res = await fetch('https://api.scryfall.com/sets', { headers: { 'User-Agent': 'BinderSync/1.0', Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Scryfall sets: HTTP ${res.status}`);
  const data = (await res.json()).data || [];
  return new Map(data.map((s) => [String(s.code || '').toUpperCase(), String(s.set_type || '')]));
}

async function runGame(game, { prod, write }) {
  const uri = resolveCatalogUri(game, { prod });
  if (!uri) throw new Error(`Missing catalog Mongo URI for ${game}`);
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  try {
    const [printings, variants, cards] = await Promise.all([
      db.collection('catalog_printings').find({ game }, { projection: { printingKey: 1, oracleKey: 1, number: 1, metadata: 1, providerPrintIds: 1 } }).toArray(),
      db.collection('catalog_variants').find({ game }, { projection: { variantKey: 1, printingKey: 1, artVersion: 1, rarity: 1, category: 1, displayOrder: 1, rarityLabel: 1, rarityRank: 1 } }).toArray(),
      db.collection('catalog_cards').find({ game }, { projection: { oracleKey: 1, canonicalName: 1, names: 1, rarityHint: 1, cardType: 1, primaryType: 1, cardCategory: 1 } }).toArray(),
    ]);
    const nameByOracle = new Map(cards.map((c) => [c.oracleKey, c.canonicalName || c.names?.en || '']));
    const printingByKey = new Map(printings.map((p) => [p.printingKey, p]));
    const rarityMap = new Map(); // "raw -> label" -> count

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
        number: [p.metadata?.localId, p.metadata?.cardSetId, p.providerPrintIds?.externalId, p.number].filter(Boolean).join(' '),
      });
      counts[category] += 1;
      const artKey = `${category} <- ${v.artVersion || 'v1'}${category !== 'base' && (!v.artVersion || v.artVersion === 'v1') ? ` (rarity ${v.rarity || '?'})` : ''}`;
      byArt.set(artKey, (byArt.get(artKey) || 0) + 1);
      const displayOrder = categoryOrder(category);
      // Same input as the catalog sync (the variant's own rarity), so the two never disagree.
      const rawRarity = String(v.rarity || '').trim();
      const { label: rarityLabel, rank: rarityRank } = normalizeRarity(rawRarity);
      const rk = `${rawRarity || '(none)'} -> ${rarityLabel || '(none)'}`;
      rarityMap.set(rk, (rarityMap.get(rk) || 0) + 1);
      if (v.category !== category || v.displayOrder !== displayOrder || v.rarityLabel !== rarityLabel || v.rarityRank !== rarityRank) {
        ops.push({ updateOne: { filter: { game, variantKey: v.variantKey }, update: { $set: { category, displayOrder, rarityLabel, rarityRank } } } });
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

    // Rarity and card type reports.
    const rarityRows = [...rarityMap.entries()].sort((a, b) => b[1] - a[1]);
    console.log(`[${game}] rarities (raw -> label):`);
    for (const [k, n] of rarityRows.slice(0, 60)) console.log(`  ${String(n).padStart(5)}  ${k}`);
    const typeMap = new Map();
    const cardOps = [];
    for (const c of cards) {
      const primaryType = primaryCardType(game, c.cardType, { category: c.cardCategory, name: c.canonicalName || c.names?.en || '' });
      const tk = `${c.cardType || '(none)'} -> ${primaryType || '(none)'}`;
      typeMap.set(tk, (typeMap.get(tk) || 0) + 1);
      if ((c.primaryType || '') !== primaryType) cardOps.push({ updateOne: { filter: { game, oracleKey: c.oracleKey }, update: { $set: { primaryType } } } });
    }
    const typeRows = [...typeMap.entries()].sort((a, b) => b[1] - a[1]);
    const byPrimary = {};
    for (const [k, n] of typeRows) { const t = k.split(' -> ')[1]; byPrimary[t] = (byPrimary[t] || 0) + n; }
    console.log(`[${game}] ${cards.length} cards by primary type:`, JSON.stringify(byPrimary));
    for (const [k, n] of typeRows.slice(0, 30)) console.log(`  ${String(n).padStart(5)}  ${k}`);
    summary([
      `### ${game}: rarities`, '', '| Variants | Raw -> label |', '| --- | --- |', ...rarityRows.slice(0, 100).map(([k, n]) => `| ${n} | ${k.replace(/\|/g, '/')} |`), '',
      `### ${game}: card types (${cardOps.length} cards to update)`, '', '| Cards | Raw -> primary type |', '| --- | --- |', ...typeRows.slice(0, 100).map(([k, n]) => `| ${n} | ${k.replace(/\|/g, '/')} |`), '',
    ].join('\n'));

    // Set types. MTG uses Scryfall's own set_type (the same value the catalog sync stores).
    const scryfallTypes = game === 'mtg' ? await fetchScryfallSetTypes() : new Map();
    const sets = await db.collection('catalog_sets').find({ game }, { projection: { setKey: 1, setCode: 1, setName: 1, setType: 1 } }).toArray();
    const setCounts = Object.fromEntries(SET_TYPES.map((t) => [t, 0]));
    const setRows = [];
    const setOps = [];
    for (const set of sets) {
      const setType = classifySet({ game, setCode: set.setCode, setName: set.setName, sourceType: scryfallTypes.get(String(set.setCode || '').toUpperCase()) || '' });
      setCounts[setType] = (setCounts[setType] || 0) + 1;
      setRows.push(`| ${setType} | ${String(set.setCode || '').replace(/\|/g, '/')} | ${String(set.setName || '').replace(/\|/g, '/')} |`);
      if (set.setType !== setType) setOps.push({ updateOne: { filter: { game, setKey: set.setKey }, update: { $set: { setType } } } });
    }
    console.log(`[${game}] ${sets.length} sets:`, JSON.stringify(setCounts));
    for (const type of SET_TYPES.filter((t) => t !== 'main')) {
      const names = sets.filter((x) => classifySet({ game, setCode: x.setCode, setName: x.setName, sourceType: scryfallTypes.get(String(x.setCode || '').toUpperCase()) || '' }) === type).map((x) => `${x.setCode} ${x.setName}`);
      if (names.length) console.log(`  ${type}: ${names.slice(0, 40).join(' | ')}${names.length > 40 ? ` ... +${names.length - 40}` : ''}`);
    }
    summary([
      `### ${game}: ${sets.length} sets, ${setOps.length} to update`, '',
      '| Type | Sets |', '| --- | --- |', ...Object.entries(setCounts).map(([t, n]) => `| ${t} | ${n} |`), '',
      '<details><summary>Sets</summary>', '', '| Type | Code | Name |', '| --- | --- | --- |', ...setRows.sort(), '', '</details>', '',
    ].join('\n'));

    if (!write) { console.log(`[${game}] dry run: ${ops.length} variants, ${cardOps.length} cards and ${setOps.length} sets would change.`); return; }
    for (let i = 0; i < cardOps.length; i += 500) {
      await db.collection('catalog_cards').bulkWrite(cardOps.slice(i, i + 500), { ordered: false });
    }
    if (cardOps.length) console.log(`[${game}] wrote primaryType to ${cardOps.length} cards.`);
    if (setOps.length) {
      const out = await db.collection('catalog_sets').bulkWrite(setOps, { ordered: false });
      console.log(`[${game}] wrote setType to ${out.modifiedCount} sets.`);
    }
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
