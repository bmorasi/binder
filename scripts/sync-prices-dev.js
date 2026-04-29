#!/usr/bin/env node

// Lightweight daily price refresh — reads existing variants from the DB and
// updates only the price + priceStatus fields.  Card data, sets, and printings
// are left untouched.
//
// MTG  : one bulk download from Scryfall (replaces thousands of per-card calls)
// YGO  : one bulk fetch from ygoprodeck  (replaces thousands of per-card calls)
// Pokémon: still per-card (no bulk price endpoint), but fully parallelised
//
// Usage examples:
//   node scripts/sync-prices-dev.js
//   node scripts/sync-prices-dev.js --games="MTG,Yu-Gi-Oh!" --dry-run
//   node scripts/sync-prices-dev.js --concurrency=32 --bulk-batch-size=500

require('dotenv').config();
const mongoose = require('mongoose');
const { parseCard: parseOnePieceCard, slugifyVariant } = require('../lib/onePieceVariants');

// ── Tiny utilities ────────────────────────────────────────────────────────────

function parsePositiveNumber(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function compactObject(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined && v !== null),
  );
}

function chunkArray(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function getConcurrency(value, fallback = 16) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.floor(n)) : fallback;
}

function getBulkBatchSize(value, fallback = 500) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.max(25, Math.floor(n)) : fallback;
}

function shouldStoreHistory(prev, next) {
  if (!prev) return true;

  const prevVal = Number(prev.market);
  const nextVal = Number(next.market);

  if (!Number.isFinite(prevVal) || !Number.isFinite(nextVal)) return true;
  if (prevVal === 0) return true;

  const diff = Math.abs(prevVal - nextVal) / prevVal;
  return diff >= 0.01;
}

async function processWithConcurrency(items, concurrency, worker) {
  if (!items.length) return;
  const count = Math.min(items.length, getConcurrency(concurrency, 1));
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: count }, run));
}

// ── Progress bar ──────────────────────────────────────────────────────────────

function createProgressReporter(label, total) {
  const tty = Boolean(process.stdout?.isTTY);
  let lastLen = 0;
  function bar(current) {
    const width = 28;
    const ratio = Math.min(1, current / Math.max(1, total));
    const filled = Math.round(ratio * width);
    return `[${'='.repeat(filled)}${'.'.repeat(width - filled)}] ${String(current).padStart(String(total).length)} / ${total} ${String(Math.round(ratio * 100)).padStart(3)}%`;
  }
  function render(current, suffix = '') {
    const line = `${label} ${bar(current)}${suffix ? ` ${suffix}` : ''}`;
    if (!tty) { if (current === total) console.log(line); return; }
    process.stdout.write(`\r${line.padEnd(lastLen)}`);
    lastLen = Math.max(lastLen, line.length);
  }
  function done(suffix = '') { render(total, suffix); if (tty) process.stdout.write('\n'); }
  return { render, done };
}

// ── Argument parsing ──────────────────────────────────────────────────────────

const SUPPORTED_GAMES = ['mtg', 'pokemon', 'yugioh', 'onepiece', 'lorcana', 'riftbound'];

function parseArgs(argv) {
  const args = {
    dryRun: argv.includes('--dry-run') || argv.includes('--dryRun'),
    debug: argv.includes('--debug'),
    games: SUPPORTED_GAMES,
    concurrency: getConcurrency(process.env.npm_config_concurrency, 16),
    bulkBatchSize: getBulkBatchSize(process.env.npm_config_bulk_batch_size, 500),
    continueOnError: !argv.includes('--fail-fast'),
    uri: String(process.env.npm_config_uri || '').trim()
      || process.env.MONGODB_URI_DEV_CATALOG
      || process.env.MONGODB_URI_CATALOG
      || '',
  };

  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--games='))
      args.games = arg.replace('--games=', '').split(',').map(v => v.trim()).filter(Boolean);
    else if (arg.startsWith('--concurrency='))
      args.concurrency = getConcurrency(arg.replace('--concurrency=', ''), args.concurrency);
    else if (arg.startsWith('--bulk-batch-size='))
      args.bulkBatchSize = getBulkBatchSize(arg.replace('--bulk-batch-size=', ''), args.bulkBatchSize);
    else if (arg.startsWith('--uri='))
      args.uri = String(arg.replace('--uri=', '')).trim();
  }

  return args;
}

// ── HTTP fetch with retry ─────────────────────────────────────────────────────

async function fetchJson(url, retries = 3) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        if (res.status === 429 && i < retries) {
          const wait = (Number(res.headers.get('retry-after')) || 0) * 1000 || 1000 * (i + 1);
          await new Promise(r => setTimeout(r, wait));
          continue;
        }
        throw new Error(`HTTP ${res.status}: ${url}`);
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (i < retries) await new Promise(r => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastErr;
}

// ── Price map builders ────────────────────────────────────────────────────────

/**
 * MTG — one bulk download from Scryfall's default_cards file.
 * Contains every printing with current market prices.
 * Replaces N individual /cards/:id calls with a single download.
 */
async function buildMtgPriceMap() {
  console.log('[mtg] Fetching Scryfall bulk-data index...');
  const index = await fetchJson('https://api.scryfall.com/bulk-data');
  const entry = (index.data || []).find(e => e.type === 'default_cards');
  if (!entry?.download_uri) throw new Error('[mtg] default_cards bulk entry not found in Scryfall index');

  const sizeMb = Math.round((entry.size || 0) / 1024 / 1024);
  console.log(`[mtg] Downloading bulk card file (~${sizeMb} MB)...`);
  const res = await fetch(entry.download_uri);
  if (!res.ok) throw new Error(`[mtg] Bulk download failed: HTTP ${res.status}`);

  const allCards = await res.json();
  const priceMap = new Map(); // scryfall UUID → priceResult

  for (const card of allCards) {
    if (!card.id) continue;
    const p = card.prices || {};
    const usd     = parsePositiveNumber(p.usd);
    const usdFoil = parsePositiveNumber(p.usd_foil);
    const eur     = parsePositiveNumber(p.eur);
    const tix     = parsePositiveNumber(p.tix);
    const market  = usd || usdFoil || eur;
    if (!market) continue;
    priceMap.set(card.id, {
      source: (usd || usdFoil) ? 'tcgplayer' : 'cardmarket',
      currency: (usd || usdFoil) ? 'USD' : 'EUR',
      market,
      details: compactObject({ usd, usdFoil, eur, tix }),
    });
  }

  console.log(`[mtg] Price map: ${priceMap.size} / ${allCards.length} cards have prices`);
  return priceMap;
}

/**
 * Yu-Gi-Oh! — one request to ygoprodeck returns all cards with prices when
 * no filters are applied. Replaces N individual /cardinfo.php?id=X calls.
 */
async function buildYgoPriceMap() {
  console.log('[yugioh] Fetching all cards from ygoprodeck...');
  const data = await fetchJson('https://db.ygoprodeck.com/api/v7/cardinfo.php?misc=yes');
  const priceMap = new Map(); // stringified card ID → priceResult

  for (const card of data.data || []) {
    const row = card.card_prices?.[0] || {};
    const usd = parsePositiveNumber(row.tcgplayer_price);
    const eur = parsePositiveNumber(row.cardmarket_price);
    const market = usd || eur;
    if (!market) continue;
    priceMap.set(String(card.id), {
      source: usd ? 'tcgplayer' : 'cardmarket',
      currency: usd ? 'USD' : 'EUR',
      market,
      details: compactObject({
        tcgplayerUsd:     usd,
        cardmarketEur:    eur,
        ebayUsd:          parsePositiveNumber(row.ebay_price),
        amazonUsd:        parsePositiveNumber(row.amazon_price),
        coolstuffincUsd:  parsePositiveNumber(row.coolstuffinc_price),
      }),
    });
  }

  console.log(`[yugioh] Price map: ${priceMap.size} cards have prices`);
  return priceMap;
}

/**
 * Pokémon — tcgdex has no bulk price endpoint, so we still fetch per-card.
 * Runs all requests in parallel, keyed by apiId.
 * `printings` is an array of { apiId, printingKey } loaded from catalog_printings.
 */
async function buildPokemonPriceMap(printings, concurrency) {
  const priceMap = new Map(); // apiId → priceResult
  let done = 0;
  const progress = createProgressReporter('[pokemon] Fetching prices:', printings.length);
  progress.render(0);

  await processWithConcurrency(printings, concurrency, async ({ apiId }) => {
    if (apiId) {
      try {
        const res = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(apiId)}`);
        if (res.ok) {
          const payload = await res.json();
          const cm  = payload?.pricing?.cardmarket || {};
          const tcp = payload?.pricing?.tcgplayer  || {};

          const cmAvg7   = parsePositiveNumber(cm.avg7);
          const cmAvg1   = parsePositiveNumber(cm.avg1);
          const cmTrend  = parsePositiveNumber(cm.trend);
          const cmAvg30  = parsePositiveNumber(cm.avg30);
          const tcgMkt   = parsePositiveNumber(tcp.normal?.marketPrice)
                        || parsePositiveNumber(tcp.holofoil?.marketPrice)
                        || parsePositiveNumber(tcp['reverse-holofoil']?.marketPrice);

          const isCardmarket = Boolean(cmAvg7 || cmAvg1 || cmTrend || cmAvg30);
          const market = cmAvg7 || cmAvg1 || cmTrend || cmAvg30 || tcgMkt;

          if (market) {
            priceMap.set(apiId, {
              source: isCardmarket ? 'cardmarket' : 'tcgplayer',
              currency: isCardmarket ? 'EUR' : 'USD',
              market,
              details: compactObject({
                cardmarketAvg7:     cmAvg7,
                cardmarketAvg1:     cmAvg1,
                cardmarketAvg30:    cmAvg30,
                cardmarketTrend:    cmTrend,
                tcgplayerMarketUsd: tcgMkt,
              }),
            });
          }
        }
      } catch { /* skip — unavailable cards are not an error */ }
    }
    done++;
    progress.render(done);
  });

  progress.done();
  console.log(`[pokemon] Price map: ${priceMap.size} / ${printings.length} cards have prices`);
  return priceMap;
}

// ── DB write ──────────────────────────────────────────────────────────────────

/**
 * Inspect a sample printing document and return a function that extracts the
 * apiId from any printing document.  Tries common field paths in order and
 * falls back gracefully.  When --debug is set, logs the sample document and
 * the chosen path so mismatches are immediately visible.
 */
function resolveOnePieceSetCode(printing = {}) {
  const explicit = String(printing?.metadata?.appearanceSetCode || '').trim().toUpperCase();
  if (explicit) return explicit;

  const externalId = String(printing?.apiId || '').trim().toUpperCase();
  const match = externalId.match(/^[A-Z]+-?\d+/);
  return match ? match[0] : '';
}

function getOnePiecePriceKeys(card = {}) {
  const parsed = parseOnePieceCard(card);
  const baseId = String(card.id || card.card_id || card.card_set_id || '').trim();
  const variantSlug = parsed.variant_slug || slugifyVariant(parsed.variant_suffix || '');
  const uniqueId = variantSlug && baseId ? `${baseId}|${variantSlug}` : '';
  const cardId = String(card.card_id || '').trim();
  const cardSetId = String(card.card_set_id || '').trim();

  return Array.from(new Set([uniqueId, baseId, cardId, cardSetId].filter(Boolean)));
}

async function fetchOnePieceSetCards(setCode) {
  const urls = [
    `https://www.optcgapi.com/api/sets/filtered/?set_id=${encodeURIComponent(setCode)}`,
    `https://optcgapi.com/api/sets/filtered/?set_id=${encodeURIComponent(setCode)}`,
    `https://www.optcgapi.com/api/sets/filtered?set_id=${encodeURIComponent(setCode)}`,
    `https://optcgapi.com/api/sets/filtered?set_id=${encodeURIComponent(setCode)}`,
  ];

  for (const url of urls) {
    try {
      const payload = await fetchJson(url, 1);
      const cards = Array.isArray(payload) ? payload : (payload?.data || payload?.cards || payload?.items || payload?.results || []);
      if (Array.isArray(cards) && cards.length) return cards;
    } catch {
      // try the next URL variation
    }
  }

  return [];
}

async function buildOnePiecePriceMap(printings, concurrency) {
  const priceMap = new Map();
  const setCodes = Array.from(new Set(printings.map(resolveOnePieceSetCode).filter(Boolean)));
  let done = 0;
  const progress = createProgressReporter('[onepiece] Fetching prices:', setCodes.length);
  progress.render(0);

  await processWithConcurrency(setCodes, Math.min(getConcurrency(concurrency, 8), 8), async (setCode) => {
    const cards = await fetchOnePieceSetCards(setCode);

    for (const card of cards) {
      const marketPrice = parsePositiveNumber(card.market_price ?? card.marketPrice);
      const inventoryPrice = parsePositiveNumber(card.inventory_price ?? card.inventoryPrice);
      const market = marketPrice || inventoryPrice;
      if (!market) continue;

      const result = {
        source: 'tcgplayer',
        currency: 'USD',
        market,
        details: compactObject({
          marketPrice,
          inventoryPrice,
        }),
      };

      for (const key of getOnePiecePriceKeys(card)) {
        if (!priceMap.has(key)) priceMap.set(key, result);
      }
    }

    done++;
    progress.render(done);
  });

  progress.done();
  console.log(`[onepiece] Price map: ${priceMap.size} keys across ${setCodes.length} sets`);
  return priceMap;
}

function resolveApiIdExtractor(samplePrinting, game, debug) {
  if (!samplePrinting) return () => '';

  // Candidates in priority order — add new paths here if the schema changes.
  const candidates = [
    { label: 'providerPrintIds.externalId',  fn: p => p.providerPrintIds?.externalId },
    { label: 'providerPrintIds.apiId',        fn: p => p.providerPrintIds?.apiId },
    { label: 'providerPrintIds.scryfallId',   fn: p => p.providerPrintIds?.scryfallId },
    { label: 'providerPrintIds.cardId',       fn: p => p.providerPrintIds?.cardId },
    { label: 'apiId (top-level)',             fn: p => p.apiId },
    { label: 'externalId (top-level)',        fn: p => p.externalId },
  ];

  if (debug) {
    console.log(`\n  [${game}] Sample catalog_printings doc:`);
    console.log('  ', JSON.stringify(samplePrinting, null, 2).split('\n').join('\n  '));
  }

  for (const { label, fn } of candidates) {
    if (fn(samplePrinting)) {
      console.log(`  [${game}] Using apiId path: ${label}`);
      return fn;
    }
  }

  // Nothing matched — log what providerPrintIds actually contains to help diagnose.
  console.warn(`  [${game}] WARNING: Could not find apiId in printing doc. providerPrintIds keys: ${Object.keys(samplePrinting.providerPrintIds || {}).join(', ') || '(none)'}`);
  console.warn(`  [${game}] Top-level keys: ${Object.keys(samplePrinting).join(', ')}`);
  console.warn(`  [${game}] Run with --debug to see the full document.`);
  return () => '';
}

/**
 * Given a pre-built priceMap (apiId → priceResult), load all variants for
 * the game from the DB, match them to prices via catalog_printings, and write
 * back only the price + priceStatus fields.
 */
async function syncGamePrices(db, game, priceMap, config, stats) {
  // Resolve apiId for each printing in this game.
  const printings = await db.collection('catalog_printings')
    .find({ game }, { projection: { printingKey: 1, providerPrintIds: 1, apiId: 1, externalId: 1 } })
    .toArray();

  if (config.debug) {
    console.log(`\n  [${game}] catalog_printings count: ${printings.length}`);
  }

  const extractApiId = resolveApiIdExtractor(printings[0], game, config.debug);

  const apiIdByPrintingKey = new Map();
  for (const p of printings) {
    const apiId = String(extractApiId(p) || '').trim();
    if (apiId) apiIdByPrintingKey.set(p.printingKey, apiId);
  }

  // Load all variants for the game.
  const variants = await db.collection('catalog_variants')
    .find({ game }, { projection: { variantKey: 1, printingKey: 1, priceStatus: 1 } })
    .toArray();

  if (config.debug) {
    console.log(`  [${game}] catalog_variants count: ${variants.length}`);
    if (variants[0]) {
      console.log(`  [${game}] Sample catalog_variants doc:`);
      console.log('  ', JSON.stringify(variants[0], null, 2).split('\n').join('\n  '));
    }
    // Cross-check: how many printingKeys from variants exist in our apiId map?
    const matched = variants.filter(v => apiIdByPrintingKey.has(v.printingKey)).length;
    console.log(`  [${game}] printingKey cross-match: ${matched} / ${variants.length} variants matched to a printing apiId`);
    // Sample a few priceMap keys vs apiIds to check for format mismatches
    const sampleApiIds = [...apiIdByPrintingKey.values()].slice(0, 3);
    console.log(`  [${game}] Sample apiIds from printings:`, sampleApiIds);
    const samplePriceKeys = [...priceMap.keys()].slice(0, 3);
    console.log(`  [${game}] Sample keys in priceMap:     `, samplePriceKeys);
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const ops = [];
  let priced = 0;
  let noPrice = 0;

  for (const variant of variants) {
    const apiId = apiIdByPrintingKey.get(variant.printingKey);
    const result = apiId ? priceMap.get(apiId) : null;

    if (!result) {
      noPrice++;
      continue;
    }

    const historyEntry = {
      source: String(result.source || ''),
      market: Number(result.market),
      currency: String(result.currency || '').toUpperCase(),
      recordedAt: nowDate,
    };
    const update = {
      $set: {
        price: {
          sources: {
            [result.source]: compactObject({
              market:    Number(result.market),
              currency:  result.currency,
              ...result.details,
              updatedAt: now,
            }),
          },
          updatedAt: now,
        },
        priceStatus: {
          status:   'available',
          source:   result.source,
          currency: result.currency,
          market:   Number(result.market),
          updatedAt: now,
        },
      },
    };

    if (shouldStoreHistory(variant.priceStatus, historyEntry)) {
      update.$push = {
        priceHistory: {
          $each: [historyEntry],
          $slice: -100,
        },
      };
    }

    ops.push({
      updateOne: {
        filter: { variantKey: variant.variantKey },
        update,
      },
    });
    priced++;
  }

  console.log(
    `[${game}] ${variants.length} variants — ${priced} to update, ${noPrice} no price data`,
  );
  stats.games[game] = { total: variants.length, updated: priced, skipped: noPrice };
  stats.updated += priced;
  stats.skipped += noPrice;

  if (config.dryRun || ops.length === 0) return;

  const chunks = chunkArray(ops, config.bulkBatchSize);
  const progress = createProgressReporter(`  -> writing ${game}:`, chunks.length);
  let written = 0;
  progress.render(0);

  // All chunks for one game can be written concurrently — no ordering needed.
  await Promise.all(chunks.map(async (chunk) => {
    try {
      await db.collection('catalog_variants').bulkWrite(chunk, { ordered: false });
    } catch (err) {
      stats.errors++;
      if (!config.continueOnError) throw err;
      console.warn(`\n  ! bulkWrite error [${game}]: ${err.message}`);
    }
    written++;
    progress.render(written);
  }));

  progress.done();
}

// ── Entry point ───────────────────────────────────────────────────────────────

async function run() {
  const config = parseArgs(process.argv);

  if (!config.uri && !config.dryRun) {
    console.error('\nError: no MongoDB URI. Set MONGODB_URI_DEV_CATALOG or pass --uri=<uri>\n');
    process.exit(1);
  }

  console.log('\n── Sync Prices (dev) ─────────────────────────────────────');
  console.log('  Target      :', config.uri ? config.uri.replace(/:\/\/.*@/, '://***@') : '(dry-run)');
  console.log('  Games       :', config.games.join(', '));
  console.log('  Concurrency :', config.concurrency, '(Pokémon per-card fetches only)');
  console.log('  Batch size  :', config.bulkBatchSize);
  console.log('  Mode        :', config.dryRun ? 'dry-run' : 'write');
  if (config.debug) console.log('  Debug       : on');
  console.log('─────────────────────────────────────────────────────────\n');

  const stats = { updated: 0, skipped: 0, errors: 0, games: {} };

  // Mongoose's createConnection().db gives the native driver Db instance, but
  // only after the connection is fully open.  Calling .asPromise() ensures that.
  // We also explicitly grab the db by name from the URI so the wrong default db
  // is never used (e.g. 'admin' or 'test').
  let conn = null;
  let db = null;
  if (!config.dryRun) {
    conn = await mongoose.createConnection(config.uri).asPromise();
    // conn.db is the native driver Db for the database named in the URI.
    // If for any reason it is undefined, fall back to conn.useDb().
    db = conn.db ?? conn.useDb(new URL(config.uri.replace('mongodb+srv://', 'https://')).pathname.slice(1)).db;
    if (config.debug) {
      console.log('  [DB] connected, db name:', db.databaseName);
      const allCollections = await db.listCollections().toArray();
      console.log('  [DB] collections in this database:');
      for (const col of allCollections) console.log(`    - ${col.name}`);

      // Sample the distinct game values actually stored so we can confirm the
      // filter strings used by this script match what's in the documents.
      const distinctGamesVariants  = await db.collection('catalog_variants').distinct('game');
      const distinctGamesPrintings = await db.collection('catalog_printings').distinct('game');
      console.log('  [DB] distinct game values in catalog_variants: ', distinctGamesVariants);
      console.log('  [DB] distinct game values in catalog_printings:', distinctGamesPrintings);
      console.log('  [DB] games this script will query for:         ', SUPPORTED_GAMES);
      console.log('');
    }
  }

  try {
    for (const game of config.games) {
      if (!SUPPORTED_GAMES.includes(game)) {
        console.warn(`Skipping unsupported game for price sync: ${game}`);
        continue;
      }

      console.log(`\nProcessing ${game}...`);

      let priceMap = new Map();

      if (game === 'mtg') {
        priceMap = await buildMtgPriceMap();
      } else if (game === 'yugioh') {
        priceMap = await buildYgoPriceMap();
      } else if (game === 'pokemon') {
        if (config.dryRun) {
          console.log('[pokemon] Skipping per-card price fetch in dry-run mode');
        } else {
          const rows = await db.collection('catalog_printings')
            .find({ game: 'pokemon' }, { projection: { printingKey: 1, providerPrintIds: 1 } })
            .toArray();
          const printings = rows.map(p => ({
            apiId:       p.providerPrintIds?.externalId || '',
            printingKey: p.printingKey,
          }));
          priceMap = await buildPokemonPriceMap(printings, config.concurrency);
        }
      } else {
        console.log(`[${game}] No price source configured — skipping price fetch.`);
      }

      if (game === 'onepiece' && !config.dryRun) {
        const rows = await db.collection('catalog_printings')
          .find(
            { game: 'onepiece' },
            { projection: { printingKey: 1, providerPrintIds: 1, metadata: 1 } },
          )
          .toArray();
        const printings = rows.map(p => ({
          apiId: p.providerPrintIds?.externalId || p.providerPrintIds?.optcgCardId || '',
          printingKey: p.printingKey,
          metadata: p.metadata || {},
        }));
        priceMap = await buildOnePiecePriceMap(printings, config.concurrency);
      }

      if (!config.dryRun) {
        await syncGamePrices(db, game, priceMap, config, stats);
      }
    }
  } finally {
    if (conn) await conn.close();
  }

  console.log('\n── Summary ───────────────────────────────────────────────');
  console.log(`  Updated : ${stats.updated}`);
  console.log(`  Skipped : ${stats.skipped}`);
  console.log(`  Errors  : ${stats.errors}`);
  if (Object.keys(stats.games).length) {
    console.log('\n  By game');
    for (const [game, gs] of Object.entries(stats.games)) {
      console.log(`    ${game.padEnd(14)} total=${gs.total}  updated=${gs.updated}  skipped=${gs.skipped}`);
    }
  }
  console.log('─────────────────────────────────────────────────────────\n');

  if (stats.errors > 0) {
    console.log('  Completed with errors.\n');
    process.exit(1);
  }
  console.log('  Price sync complete.\n');
}

run().catch(err => {
  console.error('Fatal error:', err.message || err);
  process.exit(1);
});
