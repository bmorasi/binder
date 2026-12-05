#!/usr/bin/env node

// Lightweight daily price refresh - reads existing variants from the DB and
// updates only the price + priceStatus fields.  Card data, sets, and printings
// are left untouched.
//
// MTG  : streaming bulk download (no pagination)
// Pokémon: still per-card (no bulk price endpoint), but fully parallelised
//
// Usage examples:
//   node scripts/sync-prices.js
//   node scripts/sync-prices.js --games="MTG" --dry-run
//   node scripts/sync-prices-dev.js --concurrency=32 --bulk-batch-size=500

require('dotenv').config();
const { encodeEntry, decodeEntry } = require('../lib/priceHistory');
const { fetchPriceGuide, buildCardmarketSource } = require('../lib/cardmarket');
const { resolveCatalogUri } = require('../lib/catalogUri');
const mongoose = require('mongoose');
const { createWriteStream, createReadStream } = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const JSONStream = require('JSONStream');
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

function normalizePokemonApiId(value) {
  return String(value || '').trim().split('@')[0].split('|')[0].trim();
}

let tcgplayerTokenCache = { accessToken: '', expiresAt: 0 };

async function getOptionalTcgplayerToken() {
  if (tcgplayerTokenCache.accessToken && tcgplayerTokenCache.expiresAt > Date.now() + 5000) {
    return tcgplayerTokenCache.accessToken;
  }

  const publicKey = String(process.env.TCGPLAYER_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.TCGPLAYER_PRIVATE_KEY || '').trim();
  if (!publicKey || !privateKey) return '';

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: publicKey,
    client_secret: privateKey,
  });

  const res = await fetch('https://api.tcgplayer.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`TCGplayer token request failed (${res.status}): ${text || res.statusText}`);
  }

  const payload = await res.json();
  const accessToken = String(payload?.access_token || '').trim();
  const expiresIn = Math.max(30, Number(payload?.expires_in) || 3600);
  if (!accessToken) throw new Error('TCGplayer token response missing access_token');

  tcgplayerTokenCache = {
    accessToken,
    expiresAt: Date.now() + (expiresIn - 10) * 1000,
  };

  return accessToken;
}

function resolvePrintingApiId(printing = {}, game = '') {
  const provider = printing?.providerPrintIds || {};
  const candidates = [
    provider.externalId,
    provider.apiId,
    provider.scryfallId,
    provider.cardId,
    provider.optcgCardId,
    printing.apiId,
    printing.externalId,
  ];

  for (const candidate of candidates) {
    const raw = String(candidate || '').trim();
    if (!raw) continue;
    return game === 'pokemon' ? normalizePokemonApiId(raw) : raw;
  }
  return '';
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

function getHistoryLimit(value, fallback = 30) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.floor(n)) : fallback;
}

function shouldStoreDailySnapshot(variant, todayDate) {
  const history = Array.isArray(variant.priceHistory) ? variant.priceHistory : [];
  if (!history.length) return true;
  const lastEntry = decodeEntry(history[history.length - 1]) || {};
  const lastDate = lastEntry.recordedAt ? new Date(lastEntry.recordedAt) : null;
  if (!lastDate || isNaN(lastDate)) return true;
  const lastDateStr = lastDate.toISOString().slice(0, 10);
  const todayStr = todayDate.toISOString().slice(0, 10);
  return lastDateStr !== todayStr;
}

function parseRecordedAt(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function normalizeHistoryEntries(entries, defaults = {}) {
  const sourceDefault = String(defaults.source || '').trim();
  const currencyDefault = String(defaults.currency || '').trim().toUpperCase();
  const list = Array.isArray(entries) ? entries : [];
  const normalized = [];

  for (const rawEntry of list) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const market = parsePositiveNumber(
      rawEntry.market
      ?? rawEntry.marketPrice
      ?? rawEntry.value
      ?? rawEntry.price,
    );
    if (!market) continue;

    const recordedAt = parseRecordedAt(rawEntry.recordedAt ?? rawEntry.date ?? rawEntry.updatedAt);
    if (!recordedAt) continue;

    normalized.push({
      source: String(rawEntry.source || sourceDefault || '').trim(),
      market: Number(market),
      currency: String(rawEntry.currency || currencyDefault || '').trim().toUpperCase(),
      recordedAt,
    });
  }

  // Keep deterministic order and avoid duplicates when upstream sends repeated points.
  normalized.sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  const deduped = [];
  const seen = new Set();
  for (const entry of normalized) {
    const signature = `${entry.source}|${entry.currency}|${entry.market}|${entry.recordedAt.toISOString()}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    deduped.push(entry);
  }

  return deduped;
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
const SUPPORTED_GAMES = ['mtg', 'pokemon', 'onepiece', 'lorcana', 'riftbound'];

function parseArgs(argv) {
  const isProd = argv.includes('--prod');
  const args = {
    dryRun: argv.includes('--dry-run') || argv.includes('--dryRun'),
    debug: argv.includes('--debug'),
    prod: isProd,
    games: SUPPORTED_GAMES,
    concurrency: getConcurrency(process.env.npm_config_concurrency, 32),
    writeConcurrency: getConcurrency(process.env.npm_config_write_concurrency, 12),
    bulkBatchSize: getBulkBatchSize(process.env.npm_config_bulk_batch_size, 500),
    priceHistoryLimit: getHistoryLimit(process.env.npm_config_price_history_limit, 30),
    continueOnError: !argv.includes('--fail-fast'),
    uri: String(process.env.npm_config_uri || '').trim()
      || (isProd ? null : process.env.MONGODB_URI_DEV_CATALOG)
      || process.env.MONGODB_URI_CATALOG
      || '',
  };

  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--games='))
      args.games = arg.replace('--games=', '').split(',').map(v => v.trim()).filter(Boolean);
    else if (arg.startsWith('--concurrency='))
      args.concurrency = getConcurrency(arg.replace('--concurrency=', ''), args.concurrency);
    else if (arg.startsWith('--write-concurrency='))
      args.writeConcurrency = getConcurrency(arg.replace('--write-concurrency=', ''), args.writeConcurrency);
    else if (arg.startsWith('--bulk-batch-size='))
      args.bulkBatchSize = getBulkBatchSize(arg.replace('--bulk-batch-size=', ''), args.bulkBatchSize);
    else if (arg.startsWith('--price-history-limit='))
      args.priceHistoryLimit = getHistoryLimit(arg.replace('--price-history-limit=', ''), args.priceHistoryLimit);
    else if (arg.startsWith('--uri=')) {
      args.uri = String(arg.replace('--uri=', '')).trim();
      args.explicitUri = args.uri;
    }
  }

  return args;
}

const HTTP_HEADERS = { 'User-Agent': 'BinderSync/1.0 (+https://github.com/bmorasi/binder)', Accept: 'application/json;q=0.9,*/*;q=0.8' };

// ── HTTP fetch with retry ─────────────────────────────────────────────────────
async function fetchJson(url, retries = 3) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, { headers: HTTP_HEADERS });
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

async function buildMtgPriceMap() {
  console.log('[mtg] Fetching Scryfall bulk-data index...');
  const downloadUrlOf = (e) => {
    if (!e || typeof e !== 'object') return '';
    for (const k of ['download_uri', 'download_url', 'downloadUri', 'url']) {
      if (typeof e[k] === 'string' && /^https?:/.test(e[k])) return e[k];
    }
    return Object.values(e).find(v => typeof v === 'string' && /^https?:\/\/.+\.json$/.test(v)) || '';
  };
  let entry = null;
  try {
    const index = await fetchJson('https://api.scryfall.com/bulk-data');
    const found = (index.data || []).find(e => e.type === 'default_cards');
    if (downloadUrlOf(found)) entry = found;
    else console.warn(`[mtg] index entry unusable; entry keys: ${found ? Object.keys(found).join(',') : '(none)'}; trying direct endpoint`);
  } catch (err) {
    console.warn(`[mtg] bulk-data index failed (${err.message}); trying direct endpoint`);
  }
  if (!entry) {
    const direct = await fetchJson('https://api.scryfall.com/bulk-data/default-cards');
    if (!downloadUrlOf(direct)) throw new Error(`[mtg] no bulk download URL (direct endpoint keys: ${Object.keys(direct || {}).join(',')})`);
    entry = direct;
  }
  entry = { ...entry, download_uri: downloadUrlOf(entry) };

  const tmpFile = path.join(__dirname, '../data/scryfall-prices-bulk.json');
  console.log(`[mtg] Downloading bulk card file to ${tmpFile}...`);
  const res = await fetch(entry.download_uri, { headers: HTTP_HEADERS });
  if (!res.ok) throw new Error(`[mtg] Bulk download failed: HTTP ${res.status}`);

  const writeStream = createWriteStream(tmpFile);
  const nodeReadable = Readable.fromWeb(res.body);
  await pipeline(nodeReadable, writeStream);
  console.log('[mtg] Download complete.');

  console.log('[mtg] Streaming bulk file to build price map...');
  const priceMap = new Map();
  let total = 0, priced = 0;

  await new Promise((resolve, reject) => {
    const readStream = createReadStream(tmpFile);
    const parser = JSONStream.parse('*');
    readStream.pipe(parser);
    parser.on('data', card => {
      total++;
      if (!card.id) return;
      const p = card.prices || {};
      const usd = parsePositiveNumber(p.usd);
      const usdFoil = parsePositiveNumber(p.usd_foil);
      const eur = parsePositiveNumber(p.eur);
      const tix = parsePositiveNumber(p.tix);
      const market = usd || usdFoil || eur;
      if (!market) return;
      priceMap.set(card.id, {
        source: (usd || usdFoil) ? 'tcgplayer' : 'cardmarket',
        currency: (usd || usdFoil) ? 'USD' : 'EUR',
        market,
        details: compactObject({ usd, usdFoil, eur, tix }),
        cardmarketId: card.cardmarket_id ? String(card.cardmarket_id) : '',
      });
      priced++;
    });
    parser.on('end', () => {
      console.log(`[mtg] Price map: ${priced} / ${total} cards have prices`);
      resolve();
    });
    parser.on('error', reject);
    readStream.on('error', reject);
  });

  await require('fs/promises').unlink(tmpFile).catch(() => {});
  return enrichWithCardmarket('mtg', priceMap);
}

// Attach Cardmarket's official price guide (trend/avg/low, EUR) to MTG entries that
// carry a Cardmarket product id. Failures are non-fatal: Scryfall prices remain.
async function enrichWithCardmarket(game, priceMap) {
  try {
    const guide = await fetchPriceGuide(game, { headers: HTTP_HEADERS });
    let matched = 0;
    for (const result of priceMap.values()) {
      if (!result.cardmarketId) continue;
      const source = buildCardmarketSource(guide.get(result.cardmarketId));
      if (!source) continue;
      result.extraSources = { cardmarket: source };
      if (result.source === 'cardmarket') {
        result.market = source.market;
        result.currency = 'EUR';
      }
      matched++;
    }
    console.log(`[${game}] Cardmarket price guide: ${guide.size} rows, ${matched} cards matched`);
  } catch (err) {
    console.warn(`[${game}] Cardmarket price guide skipped: ${err.message}`);
  }
  return priceMap;
}

async function buildMtgPriceMapForPrintings(printings, concurrency) {
  const priceMap = new Map();
  let done = 0;
  const progress = createProgressReporter('[mtg] Fetching prices:', printings.length);
  progress.render(0);

  await processWithConcurrency(printings, concurrency, async ({ apiId }) => {
    const rawId = String(apiId || '').trim();
    if (!rawId) {
      done++;
      progress.render(done);
      return;
    }

    try {
      const payload = await fetchJson(`https://api.scryfall.com/cards/${encodeURIComponent(rawId)}`, 2);
      const prices = payload?.prices || {};
      const usd = parsePositiveNumber(prices.usd);
      const usdFoil = parsePositiveNumber(prices.usd_foil);
      const eur = parsePositiveNumber(prices.eur);
      const tix = parsePositiveNumber(prices.tix);
      const market = usd || usdFoil || eur;
      if (market) {
        priceMap.set(rawId, {
          source: (usd || usdFoil) ? 'tcgplayer' : 'cardmarket',
          currency: (usd || usdFoil) ? 'USD' : 'EUR',
          market,
          details: compactObject({ usd, usdFoil, eur, tix }),
          cardmarketId: payload?.cardmarket_id ? String(payload.cardmarket_id) : '',
        });
      }
    } catch {}

    done++;
    progress.render(done);
  });

  progress.done();
  console.log(`[mtg] Price map: ${priceMap.size} / ${printings.length} cards have prices`);
  return enrichWithCardmarket('mtg', priceMap);
}

async function buildPokemonPriceMap(printings, concurrency) {
  const priceMap = new Map();
  let done = 0;
  const progress = createProgressReporter('[pokemon] Fetching prices:', printings.length);
  progress.render(0);

  await processWithConcurrency(printings, concurrency, async ({ apiId }) => {
    const normalizedApiId = normalizePokemonApiId(apiId);
    if (!normalizedApiId) return;
    try {
      const res = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(normalizedApiId)}`, { headers: HTTP_HEADERS });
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
        const source = isCardmarket ? 'cardmarket' : 'tcgplayer';
        const currency = isCardmarket ? 'EUR' : 'USD';
        const market = cmAvg7 || cmAvg1 || cmTrend || cmAvg30 || tcgMkt;
        const historyEntries = normalizeHistoryEntries(
          payload?.priceHistory
            || payload?.pricing?.history
            || payload?.pricing?.cardmarket?.history
            || payload?.pricing?.tcgplayer?.history,
          { source, currency },
        );
        const latestHistoryEntry = historyEntries[historyEntries.length - 1] || null;
        const resolvedMarket = market || latestHistoryEntry?.market || null;

        if (resolvedMarket) {
          const result = {
            source,
            currency,
            market: resolvedMarket,
            details: compactObject({
              cardmarketAvg7:     cmAvg7,
              cardmarketAvg1:     cmAvg1,
              cardmarketAvg30:    cmAvg30,
              cardmarketTrend:    cmTrend,
              tcgplayerMarketUsd: tcgMkt,
            }),
            historyEntries,
            cardmarketId: cm.idProduct ? String(cm.idProduct) : '',
          };
          priceMap.set(normalizedApiId, result);
          const originalApiId = String(apiId || '').trim();
          if (originalApiId && originalApiId !== normalizedApiId) {
            priceMap.set(originalApiId, result);
          }
        }
      }
    } catch {}
    done++;
    progress.render(done);
  });

  progress.done();
  console.log(`[pokemon] Price map: ${priceMap.size} / ${printings.length} cards have prices`);
  return enrichWithCardmarket('pokemon', priceMap);
}

// ── One Piece helpers ─────────────────────────────────────────────────────────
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
    } catch {}
  }
  return [];
}

function ingestOnePieceCardsIntoPriceMap(cards, priceMap) {
  let ingested = 0;
  for (const card of cards) {
    const marketPrice = parsePositiveNumber(card.market_price ?? card.marketPrice);
    const inventoryPrice = parsePositiveNumber(card.inventory_price ?? card.inventoryPrice);
    const market = marketPrice || inventoryPrice;
    if (!market) continue;
    const result = {
      source: 'tcgplayer',
      currency: 'USD',
      market,
      details: compactObject({ marketPrice, inventoryPrice }),
    };
    for (const key of getOnePiecePriceKeys(card)) {
      if (!priceMap.has(key)) priceMap.set(key, result);
    }
    ingested++;
  }
  return ingested;
}

async function buildOnePiecePriceMap(printings, concurrency) {
  const priceMap = new Map();

  // ── Phase 1: Seed from supplemental batch endpoints ──────────────────────
  // These return prices for ST cards, DON!! cards, and promos all at once.
  const supplementalBatchEndpoints = [
    { label: 'allSTCards',  url: 'https://www.optcgapi.com/api/allSTCards/' },
    { label: 'allDonCards', url: 'https://www.optcgapi.com/api/allDonCards/' },
    { label: 'allPromos',   url: 'https://www.optcgapi.com/api/allPromos/' },
  ];
  const supplementalCoveredKeys = new Set();

  for (const { label, url } of supplementalBatchEndpoints) {
    try {
      const payload = await fetchJson(url, 2);
      const cards = Array.isArray(payload) ? payload : (payload?.data || payload?.cards || payload?.items || []);
      const ingested = ingestOnePieceCardsIntoPriceMap(cards, priceMap);
      // Track which set codes are covered so we can skip them in phase 2.
      for (const card of cards) {
        const setCode = String(card.set_id || card.setId || '').trim().toUpperCase();
        if (setCode) supplementalCoveredKeys.add(setCode);
      }
      console.log(`[onepiece] ${label}: ${ingested} / ${cards.length} cards priced`);
    } catch (err) {
      console.warn(`[onepiece] Failed ${label}: ${err.message}`);
    }
  }

  // ── Phase 2: Per-set fetch for regular sets not covered by batch endpoints ─
  const setCodes = Array.from(new Set(printings.map(resolveOnePieceSetCode).filter(Boolean)));
  const regularSetCodes = setCodes.filter(code => !supplementalCoveredKeys.has(code));
  let done = 0;
  const progress = createProgressReporter('[onepiece] Fetching prices:', regularSetCodes.length);
  progress.render(0);

  await processWithConcurrency(regularSetCodes, Math.min(getConcurrency(concurrency, 8), 8), async (setCode) => {
    const cards = await fetchOnePieceSetCards(setCode);
    ingestOnePieceCardsIntoPriceMap(cards, priceMap);
    done++;
    progress.render(done);
  });

  if (regularSetCodes.length) progress.done();
  console.log(`[onepiece] Price map: ${priceMap.size} keys across ${supplementalBatchEndpoints.length} batch + ${regularSetCodes.length} per-set fetches`);
  return priceMap;
}

// ── Riftbound helpers ───────────────────────────────────────────────────────
function resolveRiftboundSetCode(printing = {}) {
  const metadata = printing?.metadata || {};
  const candidates = [
    metadata.appearanceSetCode,
    metadata.originSetCode,
    metadata.setCode,
    metadata.set_id,
  ];

  for (const candidate of candidates) {
    const code = String(candidate || '').trim();
    if (code) return code;
  }
  return '';
}

function getRiftboundPriceKeys(card = {}) {
  const cardId = String(card.id || card.apiId || card.card_id || '').trim();
  const collectorNumber = String(card.collector_number || card.number || '').trim();
  const tcgplayerId = String(card.tcgplayer_id || card.tcgplayerId || '').trim();
  return Array.from(new Set([cardId, collectorNumber, tcgplayerId].filter(Boolean)));
}

async function fetchRiftboundSetCards(setCode) {
  const cards = [];
  let page = 1;

  while (true) {
    const url = `https://api.riftcodex.com/cards?set_id=${encodeURIComponent(setCode)}&page=${page}`;
    const payload = await fetchJson(url, 2);
    const items = Array.isArray(payload?.items)
      ? payload.items
      : (Array.isArray(payload?.data) ? payload.data : []);

    if (!items.length) break;
    cards.push(...items);

    if (payload?.page && payload?.pages && Number(payload.page) >= Number(payload.pages)) break;
    page += 1;

    // Safety cap in case upstream pagination metadata is missing.
    if (page > 100) break;
  }

  return cards;
}

function ingestRiftboundCardsIntoPriceMap(cards, priceMap) {
  let ingested = 0;

  for (const card of cards) {
    const marketPrice = parsePositiveNumber(card.market_price ?? card.marketPrice);
    const listPrice = parsePositiveNumber(card.price);
    const market = marketPrice || listPrice;
    if (!market) continue;

    const currency = String(card.currency || card.market_price_currency || card.marketPriceCurrency || 'USD').trim().toUpperCase();
    const result = {
      source: 'riftcodex',
      currency,
      market,
      details: compactObject({ marketPrice, price: listPrice }),
    };

    for (const key of getRiftboundPriceKeys(card)) {
      if (!priceMap.has(key)) priceMap.set(key, result);
    }
    ingested += 1;
  }

  return ingested;
}

async function fetchTcgplayerPricingByProductIds(productIds = []) {
  const ids = Array.from(new Set((Array.isArray(productIds) ? productIds : [])
    .map((value) => String(value || '').trim())
    .filter(Boolean)));
  if (!ids.length) return new Map();

  const token = await getOptionalTcgplayerToken();
  if (!token) return new Map();

  const out = new Map();
  const chunks = chunkArray(ids, 80);

  for (const chunk of chunks) {
    const res = await fetch(`https://api.tcgplayer.com/pricing/product/${encodeURIComponent(chunk.join(','))}`, {
      headers: { Authorization: `bearer ${token}` },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`TCGplayer pricing request failed (${res.status}): ${text || res.statusText}`);
    }

    const payload = await res.json();
    const rows = Array.isArray(payload?.results) ? payload.results : [];
    const byProduct = new Map();

    for (const row of rows) {
      const productId = String(row?.productId || '').trim();
      if (!productId) continue;
      const market = parsePositiveNumber(row?.marketPrice ?? row?.midPrice ?? row?.lowPrice);
      if (!market) continue;
      const candidate = {
        market,
        lowPrice: parsePositiveNumber(row?.lowPrice),
        midPrice: parsePositiveNumber(row?.midPrice),
      };
      const existing = byProduct.get(productId);
      if (!existing || market > existing.market) byProduct.set(productId, candidate);
    }

    for (const [productId, pricing] of byProduct.entries()) {
      out.set(productId, pricing);
    }
  }

  return out;
}

async function ingestRiftboundTcgplayerFallback(cards, priceMap) {
  const productIds = Array.from(new Set((Array.isArray(cards) ? cards : [])
    .map((card) => String(card?.tcgplayer_id || '').trim())
    .filter(Boolean)));
  if (!productIds.length) return { priced: 0, fetched: 0 };

  const pricingByProduct = await fetchTcgplayerPricingByProductIds(productIds);
  let priced = 0;

  for (const card of cards) {
    const productId = String(card?.tcgplayer_id || '').trim();
    if (!productId) continue;
    const pricing = pricingByProduct.get(productId);
    if (!pricing?.market) continue;

    const result = {
      source: 'tcgplayer',
      currency: 'USD',
      market: Number(pricing.market),
      details: compactObject({
        tcgplayerProductId: Number(productId),
        marketPrice: pricing.market,
        lowPrice: pricing.lowPrice,
        midPrice: pricing.midPrice,
      }),
    };

    let attached = false;
    for (const key of getRiftboundPriceKeys(card)) {
      if (!priceMap.has(key)) {
        priceMap.set(key, result);
        attached = true;
      }
    }
    if (attached) priced += 1;
  }

  return { priced, fetched: pricingByProduct.size };
}

async function buildRiftboundPriceMap(printings, concurrency) {
  const priceMap = new Map();
  const setCodes = Array.from(new Set(printings.map(resolveRiftboundSetCode).filter(Boolean)));
  const hasTcgKeys = Boolean(String(process.env.TCGPLAYER_PUBLIC_KEY || '').trim())
    && Boolean(String(process.env.TCGPLAYER_PRIVATE_KEY || '').trim());
  if (!hasTcgKeys) {
    console.warn('[riftbound] TCGPLAYER_PUBLIC_KEY/TCGPLAYER_PRIVATE_KEY not configured; only direct Riftcodex prices will be used.');
  }
  let done = 0;
  const progress = createProgressReporter('[riftbound] Fetching prices:', setCodes.length);
  progress.render(0);

  await processWithConcurrency(setCodes, Math.min(getConcurrency(concurrency, 8), 8), async (setCode) => {
    try {
      const cards = await fetchRiftboundSetCards(setCode);
      const directCount = ingestRiftboundCardsIntoPriceMap(cards, priceMap);
      if (directCount === 0 && hasTcgKeys) {
        try {
          await ingestRiftboundTcgplayerFallback(cards, priceMap);
        } catch (err) {
          console.warn(`[riftbound] TCGplayer fallback failed for ${setCode}: ${err.message}`);
        }
      }
    } catch (err) {
      console.warn(`[riftbound] Failed set ${setCode}: ${err.message}`);
    }
    done += 1;
    progress.render(done);
  });

  progress.done();
  console.log(`[riftbound] Price map: ${priceMap.size} keys across ${setCodes.length} sets`);
  return priceMap;
}

// ── Core price sync ──────────────────────────────────────────────────────────
async function syncGamePrices(db, game, priceMap, config, stats, options = {}) {
  const printingKeys = Array.isArray(options.printingKeys) ? options.printingKeys.filter(Boolean) : [];
  const printingFilter = printingKeys.length ? { game, printingKey: { $in: printingKeys } } : { game };
  const printings = await db.collection('catalog_printings')
    .find(printingFilter, { projection: { printingKey: 1, providerPrintIds: 1, apiId: 1, externalId: 1, metadata: 1 } })
    .toArray();

  const apiIdByPrintingKey = new Map();
  for (const p of printings) {
    const apiId = resolvePrintingApiId(p, game);
    const fallbackRiftboundId = game === 'riftbound'
      ? String(p?.metadata?.cardSetId || p?.metadata?.localId || '').trim()
      : '';
    const matchId = apiId || fallbackRiftboundId;
    if (matchId) apiIdByPrintingKey.set(p.printingKey, matchId);
  }

  const variantFilter = printingKeys.length ? { game, printingKey: { $in: printingKeys } } : { game };
  const variants = await db.collection('catalog_variants')
    .find(variantFilter, { projection: { variantKey: 1, printingKey: 1, priceStatus: 1, artVersion: 1, variantLabel: 1, priceHistory: 1, 'providerVariantIds.cardmarketId': 1 } })
    .toArray();

  function variantPriceLookupKey(apiId, variant) {
    const raw = String(variant.artVersion || '').trim().toLowerCase();
    if (!raw || raw === 'v1') return '';
    const slug = raw.replace(/[^a-z0-9-]/g, '');
    return slug ? `${apiId}|${slug}` : '';
  }

  // Games without a Cardmarket id on the source API get ids from scripts/match-cardmarket.js,
  // stored on each variant. Load the price guide once if any variant has one.
  let cardmarketGuide = null;
  if (['onepiece', 'lorcana', 'riftbound'].includes(game) && variants.some((v) => v.providerVariantIds?.cardmarketId)) {
    try {
      cardmarketGuide = await fetchPriceGuide(game, { headers: HTTP_HEADERS });
      console.log(`[${game}] Cardmarket price guide: ${cardmarketGuide.size} rows`);
    } catch (err) {
      console.warn(`[${game}] Cardmarket price guide skipped: ${err.message}`);
    }
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const ops = [];
  let priced = 0, noPrice = 0;

  for (const variant of variants) {
    const apiId = apiIdByPrintingKey.get(variant.printingKey);
    const cardmarketId = String(variant.providerVariantIds?.cardmarketId || '');
    if (!apiId && !(cardmarketGuide && cardmarketId)) { noPrice++; continue; }

    const specificKey = variantPriceLookupKey(apiId, variant);
    let result = null;

    if (game === 'onepiece') {
      if (specificKey) {
        result = priceMap.get(specificKey) || null;
      } else {
        result = priceMap.get(apiId) || null;
      }
    } else {
      result = (specificKey && priceMap.get(specificKey)) || priceMap.get(apiId) || null;
    }

    const cardmarketSource = cardmarketGuide && cardmarketId ? buildCardmarketSource(cardmarketGuide.get(cardmarketId)) : null;
    if (cardmarketSource) {
      result = result
        ? { ...result, extraSources: { ...(result.extraSources || {}), cardmarket: cardmarketSource } }
        : { source: 'cardmarket', currency: 'EUR', market: cardmarketSource.market, details: { ...cardmarketSource } };
    }

    if (!result) { noPrice++; continue; }

    const resultSource = String(result.source || '');
    const resultCurrency = String(result.currency || '').toUpperCase();
    const historyEntriesFromResult = normalizeHistoryEntries(result.historyEntries, {
      source: resultSource,
      currency: resultCurrency,
    });

    let historyEntriesToPush = [];
    if (historyEntriesFromResult.length) {
      const existing = Array.isArray(variant.priceHistory) ? variant.priceHistory : [];
      const existingSignatures = new Set(
        existing
          .map(decodeEntry)
          .map((entry) => {
            const parsedDate = parseRecordedAt(entry?.recordedAt);
            const market = parsePositiveNumber(entry?.market);
            if (!parsedDate || !market) return null;
            const source = String(entry?.source || resultSource || '').trim();
            const currency = String(entry?.currency || resultCurrency || '').trim().toUpperCase();
            return `${source}|${currency}|${Number(market)}|${parsedDate.toISOString()}`;
          })
          .filter(Boolean),
      );

      historyEntriesToPush = historyEntriesFromResult.filter((entry) => {
        const signature = `${entry.source}|${entry.currency}|${entry.market}|${entry.recordedAt.toISOString()}`;
        if (existingSignatures.has(signature)) return false;
        existingSignatures.add(signature);
        return true;
      });
    } else if (shouldStoreDailySnapshot(variant, nowDate)) {
      historyEntriesToPush = [{
        source: resultSource,
        market: Number(result.market),
        currency: resultCurrency,
        recordedAt: nowDate,
      }];
    }

    const update = {
      $set: {
        price: {
          sources: {
            [resultSource]: compactObject({
              market: Number(result.market),
              currency: resultCurrency,
              ...result.details,
              updatedAt: now,
            }),
            ...Object.fromEntries(Object.entries(result.extraSources || {})
              .filter(([name]) => name !== resultSource)
              .map(([name, src]) => [name, compactObject({ ...src, updatedAt: now })])),
          },
          updatedAt: now,
        },
        priceStatus: {
          status: 'available',
          source: resultSource,
          currency: resultCurrency,
          market: Number(result.market),
          updatedAt: now,
        },
      },
    };

    if (historyEntriesToPush.length) {
      update.$push = {
        priceHistory: {
          $each: historyEntriesToPush.map(encodeEntry).filter(Boolean),
          $slice: -config.priceHistoryLimit,
        },
      };
    }

    ops.push({ updateOne: { filter: { variantKey: variant.variantKey }, update } });
    priced++;
  }

  console.log(`[${game}] ${variants.length} variants - ${priced} to update, ${noPrice} no price data`);
  stats.games[game] = { total: variants.length, updated: priced, skipped: noPrice };
  stats.updated += priced;
  stats.skipped += noPrice;

  if (config.dryRun || ops.length === 0) return;

  const chunks = chunkArray(ops, config.bulkBatchSize);
  const progress = createProgressReporter(`  -> writing ${game}:`, chunks.length);
  let written = 0;
  progress.render(0);

  // Cap concurrent bulkWrite calls to avoid overwhelming Atlas connection pool.
  await processWithConcurrency(chunks, config.writeConcurrency, async (chunk) => {
    try {
      await db.collection('catalog_variants').bulkWrite(chunk, { ordered: false });
    } catch (err) {
      stats.errors++;
      if (!config.continueOnError) throw err;
      console.warn(`\n  ! bulkWrite error [${game}]: ${err.message}`);
    }
    written++;
    progress.render(written);
  });

  progress.done();
}

async function loadPriceChunkPrintings(db, game, cursor = '', chunkSize = 100) {
  const safeChunkSize = Math.max(1, Number(chunkSize) || 100);
  const safeCursor = String(cursor || '').trim();
  const filter = { game };
  if (safeCursor) filter.printingKey = { $gt: safeCursor };

  const rows = await db.collection('catalog_printings')
    .find(filter, {
      projection: { printingKey: 1, providerPrintIds: 1, apiId: 1, externalId: 1, metadata: 1 },
      sort: { printingKey: 1 },
      limit: safeChunkSize + 1,
    })
    .toArray();

  const hasMore = rows.length > safeChunkSize;
  const chunkRows = hasMore ? rows.slice(0, safeChunkSize) : rows;
  const nextCursor = chunkRows.length ? chunkRows[chunkRows.length - 1].printingKey : safeCursor;
  return { rows: chunkRows, hasMore, nextCursor };
}

async function runPriceSyncChunk(options = {}) {
  const prod = !!options.prod;
  const game = String(options.game || '').trim().toLowerCase();
  if (!game) throw new Error('Missing price sync game');
  if (!SUPPORTED_GAMES.includes(game)) throw new Error(`Unsupported price sync game: ${game}`);

  const config = {
    dryRun: !!options.dryRun,
    debug: !!options.debug,
    prod,
    games: [game],
    concurrency: getConcurrency(options.concurrency, 24),
    writeConcurrency: getConcurrency(options.writeConcurrency, 8),
    bulkBatchSize: getBulkBatchSize(options.bulkBatchSize, 250),
    priceHistoryLimit: getHistoryLimit(options.priceHistoryLimit, 30),
    continueOnError: options.continueOnError !== false,
    uri: resolveCatalogUri(game, { prod, explicitUri: options.uri }),
  };
  const cursor = String(options.cursor || '').trim();
  const chunkSize = Math.max(1, Number(options.chunkSize) || 100);

  if (!config.uri && !config.dryRun) {
    throw new Error('Missing target URI. Set MONGODB_URI_DEV_CATALOG or MONGODB_URI_CATALOG.');
  }

  const stats = { updated: 0, skipped: 0, errors: 0, games: {} };
  const conn = config.dryRun ? null : await mongoose.createConnection(config.uri).asPromise();
  const db = conn?.db ?? null;

  try {
    if (config.dryRun) {
      return { game, cursor, nextCursor: cursor, processedPrintings: 0, hasMore: false, stats };
    }

    const { rows, hasMore, nextCursor } = await loadPriceChunkPrintings(db, game, cursor, chunkSize);
    if (!rows.length) {
      return { game, cursor, nextCursor: '', processedPrintings: 0, hasMore: false, stats };
    }

    let priceMap = new Map();
    if (game === 'mtg') {
      const printings = rows
        .map((printing) => ({
          printingKey: printing.printingKey,
          apiId: resolvePrintingApiId(printing, 'mtg'),
        }))
        .filter((printing) => printing.apiId);
      priceMap = await buildMtgPriceMapForPrintings(printings, config.concurrency);
    } else if (game === 'pokemon') {
      const printings = rows
        .map((printing) => ({
          printingKey: printing.printingKey,
          apiId: resolvePrintingApiId(printing, 'pokemon'),
        }))
        .filter((printing) => printing.apiId);
      priceMap = await buildPokemonPriceMap(printings, config.concurrency);
    } else if (game === 'onepiece') {
      const printings = rows.map((printing) => ({
        apiId: printing.providerPrintIds?.externalId || printing.providerPrintIds?.optcgCardId || '',
        printingKey: printing.printingKey,
        metadata: printing.metadata || {},
      }));
      priceMap = await buildOnePiecePriceMap(printings, config.concurrency);
    } else if (game === 'riftbound') {
      const printings = rows.map((printing) => ({
        apiId: resolvePrintingApiId(printing, 'riftbound'),
        printingKey: printing.printingKey,
        metadata: printing.metadata || {},
      }));
      priceMap = await buildRiftboundPriceMap(printings, config.concurrency);
    }

    await syncGamePrices(db, game, priceMap, config, stats, {
      printingKeys: rows.map((row) => row.printingKey),
    });

    return {
      game,
      cursor,
      nextCursor: hasMore ? nextCursor : '',
      processedPrintings: rows.length,
      hasMore,
      stats,
    };
  } finally {
    if (conn) await conn.close();
  }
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
  console.log('  Concurrency :', config.concurrency, '(per-card API fetches)');
  console.log('  Write conc. :', config.writeConcurrency, '(DB bulkWrite workers)');
  console.log('  Batch size  :', config.bulkBatchSize);
  console.log('  Target      :', config.prod ? 'PRODUCTION' : 'DEV');
  console.log('  Mode        :', config.dryRun ? 'dry-run' : 'write');
  if (config.debug) console.log('  Debug       : on');
  console.log('─────────────────────────────────────────────────────────\n');

  const stats = { updated: 0, skipped: 0, errors: 0, games: {} };
  // One connection per distinct database: games with their own URI (CATALOG_PER_GAME=1) get theirs.
  const conns = new Map(); // uri -> connection
  async function dbFor(game) {
    if (config.dryRun) return null;
    const uri = resolveCatalogUri(game, { prod: config.prod, explicitUri: config.explicitUri });
    if (!conns.has(uri)) conns.set(uri, mongoose.createConnection(uri).asPromise());
    const conn = await conns.get(uri);
    return conn.db ?? conn.useDb(new URL(uri.replace('mongodb+srv://', 'https://')).pathname.slice(1)).db;
  }

  try {
    await Promise.all(config.games.map(async (rawGame) => {
      const game = String(rawGame || '').trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
      if (!SUPPORTED_GAMES.includes(game)) {
        console.warn(`Skipping unsupported game for price sync: ${rawGame}`);
        return;
      }

      console.log(`\nProcessing ${game}...`);
      try {
      const db = await dbFor(game);
      let priceMap = new Map();

      if (game === 'mtg') {
        priceMap = await buildMtgPriceMap();
      } else if (game === 'pokemon') {
        if (!config.dryRun) {
          const rows = await db.collection('catalog_printings')
            .find({ game: 'pokemon' }, { projection: { printingKey: 1, providerPrintIds: 1, apiId: 1, externalId: 1 } })
            .toArray();
          const printings = rows
            .map(p => ({
              printingKey: p.printingKey,
              apiId: resolvePrintingApiId(p, 'pokemon'),
            }))
            .filter((p) => p.apiId);
          priceMap = await buildPokemonPriceMap(printings, config.concurrency);
        }
      }

      if (game === 'onepiece' && !config.dryRun) {
        const rows = await db.collection('catalog_printings')
          .find({ game: 'onepiece' }, { projection: { printingKey: 1, providerPrintIds: 1, metadata: 1 } })
          .toArray();
        const printings = rows.map(p => ({
          apiId: p.providerPrintIds?.externalId || p.providerPrintIds?.optcgCardId || '',
          printingKey: p.printingKey,
          metadata: p.metadata || {},
        }));
        priceMap = await buildOnePiecePriceMap(printings, config.concurrency);
      }

      if (game === 'riftbound' && !config.dryRun) {
        const rows = await db.collection('catalog_printings')
          .find({ game: 'riftbound' }, { projection: { printingKey: 1, providerPrintIds: 1, apiId: 1, externalId: 1, metadata: 1 } })
          .toArray();
        const printings = rows.map(p => ({
          apiId: resolvePrintingApiId(p, 'riftbound'),
          printingKey: p.printingKey,
          metadata: p.metadata || {},
        }));
        priceMap = await buildRiftboundPriceMap(printings, config.concurrency);
      }

      if (!config.dryRun) {
        await syncGamePrices(db, game, priceMap, config, stats);
      }
      } catch (err) {
        // One game failing must not abort the others; the run still exits non-zero.
        console.error(`[${game}] price sync failed: ${err.message || err}`);
        stats.errors += 1;
      }
    }));
  } finally {
    await Promise.all([...conns.values()].map(async (p) => (await p).close()));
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
  if (stats.errors > 0) { console.log('  Completed with errors.\n'); process.exit(1); }
  console.log('  Price sync complete.\n');
}

module.exports = {
  parseArgs,
  run,
  runPriceSyncChunk,
};

if (require.main === module) {
  run().catch(err => {
    console.error('Fatal error:', err.message || err);
    process.exit(1);
  });
}