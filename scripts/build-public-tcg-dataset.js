// Usage examples:
//   node scripts/build-public-tcg-dataset.js --games="Pokémon,One Piece" --max-sets-per-game=3 --max-cards-per-set=0
//   node scripts/build-public-tcg-dataset.js --games="MTG,Pokémon,Lorcana,One Piece,Riftbound" --max-sets-per-game=50 --max-cards-per-set=500
//   node scripts/build-public-tcg-dataset.js --out-dir="data/public-tcg-dataset"
//   node scripts/build-public-tcg-dataset.js --games="Pokémon" --max-sets-per-game=0 --max-cards-per-set=0

const fs = require('fs/promises');
const { createWriteStream, createReadStream } = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const { downloadBulk, iterateBulkCards } = require('../lib/scryfallBulk');

const { parseCard: parseOnePieceCard, groupVariants: groupOnePieceVariants } = require('../lib/onePieceVariants');
const { getOnePieceReleaseDate, normalizeOnePieceSetCode } = require('../lib/onePieceSets');

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'data', 'public-tcg-dataset');
const DEFAULT_GAMES = ['MTG', 'Pokémon', 'Lorcana', 'One Piece', 'Riftbound'];
const DEFAULT_MAX_SETS_PER_GAME = 0;
const DEFAULT_MAX_CARDS_PER_SET = 0;
const DEFAULT_FETCH_TIMEOUT_MS = (() => {
  const raw = Number(process.env.npm_config_fetch_timeout_ms || process.env.FETCH_TIMEOUT_MS || 20000);
  if (!Number.isFinite(raw) || raw <= 0) return 20000;
  return Math.max(1000, Math.floor(raw));
})();
const RATE_LIMIT_STATE = new Map();
const MTG_LOCALES = [
  { query: 'en', language: 'EN' },
  { query: 'fr', language: 'FR' },
  { query: 'de', language: 'DE' },
  { query: 'it', language: 'IT' },
  { query: 'es', language: 'ES' },
  { query: 'pt', language: 'PT' },
  { query: 'ja', language: 'JP' },
  { query: 'ko', language: 'KO' },
  { query: 'zht', language: 'ZH' },
];
const POKEMON_LOCALES = [
  { locale: 'en', language: 'EN' },
  { locale: 'fr', language: 'FR' },
  { locale: 'de', language: 'DE' },
  { locale: 'it', language: 'IT' },
  { locale: 'es', language: 'ES' },
  { locale: 'pt', language: 'PT' },
  { locale: 'ja', language: 'JP' },
  { locale: 'ko', language: 'KO' },
  { locale: 'zh-cn', language: 'ZH' },
  { locale: 'zh-tw', language: 'ZH' },
];

// ── Throttling helpers (unchanged) ──────────────────────────────────────────
function getThrottleMs(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const pathName = parsed.pathname || '/';
    if (host === 'api.scryfall.com') {
      const strictPaths = new Set(['/cards/search', '/cards/named', '/cards/random', '/cards/collection']);
      return strictPaths.has(pathName) ? 500 : 100;
    }
  } catch { return 0; }
  return 0;
}

async function throttleRequest(url) {
  const throttleMs = getThrottleMs(url);
  if (!throttleMs) return;
  const key = (() => {
    try {
      const parsed = new URL(url);
      return `${parsed.hostname.toLowerCase()}${parsed.pathname}`;
    } catch { return url; }
  })();
  const now = Date.now();
  const lastAt = RATE_LIMIT_STATE.get(key) || 0;
  const waitMs = lastAt + throttleMs - now;
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  RATE_LIMIT_STATE.set(key, Date.now());
}

// ── Argument parsing (unchanged) ────────────────────────────────────────────
function parseArgs(argv) {
  const args = {
    games: DEFAULT_GAMES,
    maxSetsPerGame: DEFAULT_MAX_SETS_PER_GAME,
    maxCardsPerSet: DEFAULT_MAX_CARDS_PER_SET,
    outDir: OUT_DIR,
    setFetchConcurrency: 4,
    localeConcurrency: 3,
  };
  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--games=')) {
      args.games = arg.replace('--games=', '').split(',').map(v => v.trim().replace(/^['\"]|['\"]$/g, '')).filter(Boolean);
    } else if (arg.startsWith('--max-sets-per-game=')) {
      const parsed = Number(arg.replace('--max-sets-per-game=', ''));
      if (Number.isFinite(parsed)) args.maxSetsPerGame = parsed;
    } else if (arg.startsWith('--max-cards-per-set=')) {
      const parsed = Number(arg.replace('--max-cards-per-set=', ''));
      if (Number.isFinite(parsed)) args.maxCardsPerSet = parsed;
    } else if (arg.startsWith('--out-dir=')) {
      const value = arg.replace('--out-dir=', '').trim();
      if (value) args.outDir = path.isAbsolute(value) ? value : path.join(ROOT, value);
    } else if (arg.startsWith('--set-fetch-concurrency=')) {
      const parsed = Number(arg.replace('--set-fetch-concurrency=', ''));
      if (Number.isFinite(parsed) && parsed > 0) args.setFetchConcurrency = Math.max(1, Math.floor(parsed));
    } else if (arg.startsWith('--locale-concurrency=')) {
      const parsed = Number(arg.replace('--locale-concurrency=', ''));
      if (Number.isFinite(parsed) && parsed > 0) args.localeConcurrency = Math.max(1, Math.floor(parsed));
    }
  }
  return args;
}

function getCap(value) {
  if (!Number.isFinite(value) || value <= 0) return Number.MAX_SAFE_INTEGER;
  return Math.max(1, Math.floor(value));
}

function getWindowedItems(items, offset = 0, limit = 0) {
  const list = Array.isArray(items) ? items : [];
  const safeOffset = Math.max(0, Number(offset) || 0);
  if (!Number.isFinite(limit) || limit <= 0) return list.slice(safeOffset);
  return list.slice(safeOffset, safeOffset + Math.max(1, Math.floor(limit)));
}

function getConcurrency(value, fallback = 1) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return Math.max(1, Math.floor(fallback));
  return Math.max(1, Math.floor(parsed));
}

function formatProgressBar(current, total, width = 28) {
  const safeTotal = Math.max(1, Number(total) || 1);
  const clampedCurrent = Math.min(Math.max(0, Number(current) || 0), safeTotal);
  const ratio = clampedCurrent / safeTotal;
  const filled = Math.round(ratio * width);
  return `[${'='.repeat(filled)}${'.'.repeat(Math.max(0, width - filled))}] ${String(clampedCurrent).padStart(String(safeTotal).length)} / ${safeTotal} ${String(Math.round(ratio * 100)).padStart(3)}%`;
}

function createProgressReporter(label, total) {
  const canRedraw = Boolean(process.stdout && process.stdout.isTTY);
  let lastRenderedLength = 0;

  function render(current, suffix = '') {
    const line = `${label} ${formatProgressBar(current, total)}${suffix ? ` ${suffix}` : ''}`;
    if (!canRedraw) {
      if (current === total) console.log(line);
      return;
    }
    const padded = line.padEnd(lastRenderedLength, ' ');
    process.stdout.write(`\r${padded}`);
    lastRenderedLength = Math.max(lastRenderedLength, line.length);
  }

  function done(suffix = '') {
    render(total, suffix);
    if (canRedraw) process.stdout.write('\n');
  }

  return { render, done };
}

async function processWithConcurrency(items, concurrency, worker) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return;
  const workerCount = Math.max(1, Math.min(list.length, getConcurrency(concurrency, 1)));
  let nextIndex = 0;
  async function runWorker() {
    while (true) {
      const index = nextIndex++;
      if (index >= list.length) return;
      await worker(list[index], index);
    }
  }
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
}

function firstNonEmpty(...values) {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return '';
}

function firstFiniteNumber(...values) {
  for (const value of values) {
    if (value === undefined || value === null || value === '') continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function extractPokemonPricing(raw = {}) {
  const cardmarket = raw?.pricing?.cardmarket || raw?.cardmarket || {};
  const tcgplayer = raw?.pricing?.tcgplayer || raw?.tcgplayer || {};

  const cardmarketMarket = firstFiniteNumber(
    cardmarket.avg7,
    cardmarket.avg1,
    cardmarket.trend,
    cardmarket.avg30,
    cardmarket.avg,
    cardmarket.low,
    cardmarket.prices?.trendPrice,
    cardmarket.prices?.averageSellPrice
  );
  if (cardmarketMarket !== null) {
    return {
      marketPrice: cardmarketMarket,
      marketPriceCurrency: 'EUR',
      marketPriceSource: 'cardmarket',
    };
  }

  const tcgMarket = firstFiniteNumber(
    tcgplayer.normal?.marketPrice,
    tcgplayer.holofoil?.marketPrice,
    tcgplayer['reverse-holofoil']?.marketPrice,
    tcgplayer.prices?.holofoil?.market,
    tcgplayer.prices?.normal?.market,
    tcgplayer.prices?.reverseHolofoil?.market
  );
  if (tcgMarket !== null) {
    return {
      marketPrice: tcgMarket,
      marketPriceCurrency: 'USD',
      marketPriceSource: 'tcgplayer',
    };
  }

  return {
    marketPrice: '',
    marketPriceCurrency: '',
    marketPriceSource: '',
  };
}

function dedupeOnePieceProviderRows(cards = [], fallbackSetCode = '') {
  const seen = new Set();
  const deduped = [];
  for (const card of cards) {
    const signature = [
      String(card.set_id || card.setId || fallbackSetCode || '').trim().toUpperCase(),
      String(card.card_set_id || card.cardSetId || '').trim().toUpperCase(),
      String(card.card_image_id || card.image_id || '').trim().toLowerCase(),
      String(card.name || card.card_name || '').trim().toLowerCase(),
      String(card.language || card.lang || 'EN').trim().toUpperCase(),
      String(card.rarity || '').trim().toUpperCase(),
      String(card.image_url || card.imageUrl || card.card_image || '').trim(),
    ].join('|');
    if (seen.has(signature)) continue;
    seen.add(signature);
    deduped.push(card);
  }
  return deduped;
}

function hashUnit(value) {
  const h = crypto.createHash('sha1').update(String(value)).digest('hex').slice(0, 8);
  const n = parseInt(h, 16);
  return n / 0xffffffff;
}

function pickSplit(id) {
  const unit = hashUnit(id);
  if (unit < 0.8) return 'train';
  if (unit < 0.9) return 'val';
  return 'test';
}

function csvEscape(value) {
  const text = String(value ?? '');
  if (text.includes(',') || text.includes('"') || text.includes('\n')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function toCsv(rows, columns) {
  const header = columns.join(',');
  const body = rows.map(row => columns.map(c => csvEscape(row[c])).join(',')).join('\n');
  return `${header}${body ? `\n${body}` : ''}`;
}

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

async function writeJsonl(filePath, rows) {
  const text = rows.map(row => JSON.stringify(row)).join('\n');
  await fs.writeFile(filePath, text ? `${text}\n` : '', 'utf8');
}

const HTTP_HEADERS = { 'User-Agent': 'BinderSync/1.0 (+https://github.com/bmorasi/binder)', Accept: 'application/json;q=0.9,*/*;q=0.8' };

async function fetchJson(url, retries = 5) {
  let lastErr = null;
  for (let i = 0; i <= retries; i += 1) {
    try {
      await throttleRequest(url);
      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(new Error(`Request timeout after ${DEFAULT_FETCH_TIMEOUT_MS}ms`)), DEFAULT_FETCH_TIMEOUT_MS);
      let res;
      try {
        res = await fetch(url, { signal: controller.signal, headers: HTTP_HEADERS });
      } finally {
        clearTimeout(timeoutHandle);
      }
      if (!res.ok) {
        if (res.status === 429 && i < retries) {
          const retryAfterHeader = res.headers.get('retry-after');
          const retryAfterSeconds = Number(retryAfterHeader);
          const waitMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
            ? retryAfterSeconds * 1000
            : 1000 * (i + 1);
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }
        throw new Error(`HTTP ${res.status}: ${url}`);
      }
      return await res.json();
    } catch (err) {
      const isTimeout = err?.name === 'AbortError' || /timeout/i.test(String(err?.message || ''));
      lastErr = isTimeout
        ? new Error(`Request timed out after ${DEFAULT_FETCH_TIMEOUT_MS}ms: ${url}`)
        : err;
      if (i < retries) await new Promise(r => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw lastErr;
}

// ─── Card normalisation (unchanged) ────────────────────────────────────────
function normalizeCard(raw, game, source, language = 'EN', fallback = {}) {
  const apiId = firstNonEmpty(raw.apiId, raw.id, raw.card_id, raw.uuid, raw.uid, raw.card_set_id, raw.localId);
  const name = firstNonEmpty(raw.name, raw.card_name, raw.title, raw.Name);
  const setName = firstNonEmpty(raw.set, raw.set_name, raw.setName, raw.Set_Name, fallback.setName);
  const setCode = firstNonEmpty(raw.setCode, raw.set_code, raw.set_id, raw.setId, raw.Set_ID, fallback.setCode);
  const setLogo = firstNonEmpty(raw.setLogo, raw.set_logo, raw.setIcon, raw.set_icon, fallback.setLogo, fallback.setLogoUrl);
  const number = firstNonEmpty(raw.number, raw.collector_number, raw.collectorNumber, raw.localId, raw.card_number, raw.card_set_id);
  const localId = firstNonEmpty(raw.localId, raw.card_set_id, raw.card_number, raw.number, raw.collector_number, raw.collectorNumber);
  const imageUrl = firstNonEmpty(
    raw.imageUrl, raw.image_url, raw.image, raw.Image, raw.card_image,
    raw.image_uris?.normal, raw.card_faces?.[0]?.image_uris?.normal,
    raw.card_images?.[0]?.image_url, raw.card_images?.[0]?.image_url_small,
    raw.images?.large, raw.images?.small, raw.media?.image_url,
    raw.image ? `${raw.image}/high.png` : ''
  );
  const marketPrice = firstNonEmpty(raw.marketPrice, raw.market_price);
  const marketPriceCurrency = firstNonEmpty(raw.marketPriceCurrency, raw.market_price_currency);
  const marketPriceSource = firstNonEmpty(raw.marketPriceSource, raw.market_price_source);

  return {
    cardId: apiId || `${game}-${setCode || setName}-${name}`,
    apiId: apiId || '',
    game,
    source,
    language: String(language || 'EN').toUpperCase(),
    name,
    setName,
    setCode,
    number,
    localId,
    cardSetId: String(raw.cardSetId || raw.card_set_id || '').trim(),
    inventoryPrice: firstNonEmpty(raw.inventoryPrice, raw.inventory_price),
    marketPrice,
    marketPriceCurrency,
    marketPriceSource,
    rarity: firstNonEmpty(raw.rarity, raw.set_rarity, raw.Rarity),
    typeLine: firstNonEmpty(raw.typeLine, raw.type_line, raw.card_type, raw.type, raw.Type, Array.isArray(raw.types) ? raw.types.join(' / ') : ''),
    description: firstNonEmpty(raw.description, raw.desc, raw.text, raw.effect, raw.oracle_text, raw.flavorText, raw.rules_text),
    imageUrl,
    setLogo,
    releaseDate: firstNonEmpty(raw.releaseDate, raw.released_at, raw.release_date, raw.published_on, fallback.releaseDate),
    artVariant: String(raw.artVariant || '').trim(),
    setType: String(raw.setType || raw.set_type || fallback.setType || '').trim(),
    cardCategory: String(raw.cardCategory || raw.category || '').trim(),
    variantLabels: Array.isArray(raw.variantLabels) ? raw.variantLabels : [],
    variantSuffix: String(raw.variantSuffix || '').trim(),
    variantType: String(raw.variantType || '').trim(),
    cardImageId: String(raw.cardImageId || raw.card_image_id || '').trim(),
    appearanceSetCode: String(raw.appearanceSetCode || raw.set_id || raw.setId || '').trim(),
    originSetCode: String(raw.originSetCode || '').trim(),
    isReprint: Boolean(raw.isReprint),
    variantGroupKey: String(raw.variantGroupKey || '').trim(),
    canonicalName: firstNonEmpty(raw.canonicalName, raw.name, raw.card_name, raw.title, raw.Name),
    enId: firstNonEmpty(raw.enId, raw.apiId, raw.id, raw.card_id),
    color: firstNonEmpty(raw.color, raw.card_color, raw.cardColor, raw.colour) || '',
    domains: Array.isArray(raw.domains) ? raw.domains.map((d) => String(d || '').trim()).filter(Boolean) : [],
    energy: raw.energy != null ? Number(raw.energy) : undefined,
    might: raw.might != null ? Number(raw.might) : undefined,
    power: raw.power != null ? Number(raw.power) : undefined,
    cost: (() => { const v = raw.cost ?? raw.card_cost ?? raw.cmc ?? raw.mv ?? raw.energy ?? raw.inkCost; if (v == null) return undefined; const n = Number(String(v).match(/-?\d+(?:\.\d+)?/)?.[0] ?? ''); return Number.isFinite(n) ? n : undefined; })(),
    statPower: (() => { const v = raw.statPower ?? raw.card_power ?? raw.hp ?? raw.might; if (v == null) return undefined; const n = Number(String(v).match(/-?\d+(?:\.\d+)?/)?.[0] ?? ''); return Number.isFinite(n) ? n : undefined; })(),
  };
}

// ─── MTG (streaming bulk) ───────────────────────────────────────────────────
async function collectMtg(maxSets, maxCards, config = {}) {
  const perSetLimit = Number.isFinite(maxCards) && maxCards > 0 ? maxCards : Number.MAX_SAFE_INTEGER;
  const setOffset = Math.max(0, Number(config.setOffset) || 0);
  const targetSetCount = Number.isFinite(maxSets) && maxSets > 0 ? maxSets : Number.MAX_SAFE_INTEGER;
  const requiredSetCount = targetSetCount === Number.MAX_SAFE_INTEGER ? Number.MAX_SAFE_INTEGER : setOffset + targetSetCount;

  // 1. Download bulk file to disk (stream to avoid memory)
  console.log('[MTG] Downloading Scryfall default cards bulk file...');
  const tmpFile = await downloadBulk('default_cards', path.join(__dirname, '../data/scryfall-bulk'), { fetchJson, headers: HTTP_HEADERS });
  console.log(`[MTG] Download complete (${tmpFile}).`);

  // 2. First pass: discover set codes (stop after the requested window)
  console.log('[MTG] First pass – discovering sets...');
  const setCodesSet = new Set();
  for await (const card of iterateBulkCards(tmpFile)) {
    if (!card.set) continue;
    const code = String(card.set).toUpperCase();
    if (!setCodesSet.has(code)) {
      setCodesSet.add(code);
      if (setCodesSet.size >= requiredSetCount) break;
    }
  }

  const setCodes = getWindowedItems(Array.from(setCodesSet), setOffset, targetSetCount);
  console.log(`[MTG] Found ${setCodes.length} sets (offset ${setOffset}, limit ${targetSetCount === Number.MAX_SAFE_INTEGER ? 'all' : targetSetCount})`);

  // 3. Build set objects (metadata will be filled from the first card)
  const sets = setCodes.map(code => ({ code, name: '', releaseDate: '', logoUrl: '' }));
  const setMap = new Map(sets.map(s => [s.code, s]));

  // 4. Second pass: collect cards only for those sets, respecting perSetLimit
  console.log('[MTG] Second pass – collecting cards...');
  const cards = [];
  const countsBySet = new Map();
  for await (const card of iterateBulkCards(tmpFile)) {
    const setCode = String(card.set || '').toUpperCase();
    if (!setMap.has(setCode)) continue;

    const currentCount = countsBySet.get(setCode) || 0;
    if (currentCount >= perSetLimit) continue;

    if (currentCount === 0) {
      const setInfo = setMap.get(setCode);
      setInfo.name = card.set_name;
      setInfo.releaseDate = card.released_at;
      setInfo.logoUrl = card.set_icon_svg_uri;
    }

    countsBySet.set(setCode, currentCount + 1);

    const imageUrl = card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal || '';
    cards.push(normalizeCard({
      apiId: card.id,
      name: card.printed_name || card.name,
      canonicalName: card.name,
      enId: card.id,
      set: card.set_name,
      setCode: String(card.set || '').toUpperCase(),
      setType: card.set_type,
      language: card.lang || 'en',
      imageUrl,
      type_line: card.type_line,
      rarity: card.rarity,
      collector_number: card.collector_number,
      oracle_text: card.oracle_text,
      releaseDate: card.released_at,
      prices: card.prices,
      cmc: card.cmc,
      statPower: card.power,
    }, 'MTG', 'scryfall', card.lang || 'en', {
      setCode,
      setName: card.set_name,
      releaseDate: card.released_at,
      setLogo: card.set_icon_svg_uri,
    }));
  }

  // Clean up temp file
  await fs.unlink(tmpFile).catch(() => {});
  console.log(`[MTG] Collected ${cards.length} cards across ${sets.length} sets`);
  return { sets, cards };
}

// ─── Pokémon (unchanged, includes all language fixes) ────────────────────────
async function collectPokemon(maxSets, maxCards, config = {}) {
  const localeConcurrency = getConcurrency(config.localeConcurrency, 3);
  const setListConcurrency = 3;
  const setConcurrency = getConcurrency(config.setFetchConcurrency, 4);
  const CARD_FETCH_CONCURRENCY = 20;
  const setOffset = Math.max(0, Number(config.setOffset) || 0);

  // Fetch set lists from all locales concurrently
  const allLocaleSetLists = await Promise.all(
    POKEMON_LOCALES.map(async (localeConfig) => {
      console.log(`[Pokémon] Fetching set list for ${localeConfig.locale}...`);
      try {
        const sets = await fetchJson(`https://api.tcgdex.net/v2/${localeConfig.locale}/sets/`);
        return (Array.isArray(sets) ? sets : []).map(s => ({
          ...s,
          originalLocale: localeConfig.locale,
          langCode: localeConfig.language,
        }));
      } catch (err) {
        console.warn(`[Pokémon] Failed to fetch set list for ${localeConfig.locale}: ${err.message}`);
        return [];
      }
    })
  );

  // Merge sets by ID, keeping all localized data
  const setsMap = new Map(); // key: set.id -> merged object
  for (const localeList of allLocaleSetLists) {
    for (const set of localeList) {
      const existing = setsMap.get(set.id);
      const lang = set.langCode; // e.g., "EN", "JP"
      if (!existing) {
        setsMap.set(set.id, {
          id: set.id,
          // Primary fields: first encountered (English if present, otherwise first)
          name: set.name,
          releaseDate: set.releaseDate,
          logo: set.logo ? `${set.logo}.webp` : '',
          // Localized data
          localizedNames: { [lang]: set.name },
          localizedReleaseDates: { [lang]: set.releaseDate },
          localizedLogos: { [lang]: set.logo ? `${set.logo}.webp` : '' },
        });
      } else {
        // Add localized name if not already present
        if (!existing.localizedNames[lang]) {
          existing.localizedNames[lang] = set.name;
        }
        // Add localized release date if not already present
        if (!existing.localizedReleaseDates[lang] && set.releaseDate) {
          existing.localizedReleaseDates[lang] = set.releaseDate;
        }
        // Add localized logo if not already present
        if (!existing.localizedLogos[lang] && set.logo) {
          existing.localizedLogos[lang] = `${set.logo}.webp`;
        }
        // Optionally upgrade primary fields to English if we now encounter English
        if (lang === 'EN') {
          existing.name = set.name;
          if (set.releaseDate) existing.releaseDate = set.releaseDate;
          if (set.logo) existing.logo = `${set.logo}.webp`;
        }
      }
    }
  }

  let allSets = Array.from(setsMap.values());
  allSets = getWindowedItems(allSets, setOffset, maxSets);
  console.log(`[Pokémon] Total unique sets after merging: ${allSets.length}`);

  const perSetLimit = Number.isFinite(maxCards) && maxCards > 0 ? maxCards : Number.MAX_SAFE_INTEGER;
  const NON_EN_LOCALES = POKEMON_LOCALES.filter(l => l.locale !== 'en');
  const allCards = [];

  await processWithConcurrency(allSets, setConcurrency, async (set, idx) => {
    console.log(`[Pokémon] (${idx + 1}/${allSets.length}) Processing set: ${set.id} – ${set.name}`);
    let addedCount = 0;
    let resolvedSetReleaseDate = String(set.releaseDate || '').trim();

    // English set details (needed for card mapping)
    let enSetDetail = { cards: [] };
    try {
      enSetDetail = await fetchJson(`https://api.tcgdex.net/v2/en/sets/${set.id}`);
      if (!enSetDetail.cards) enSetDetail = { cards: [] };
      if (!resolvedSetReleaseDate && enSetDetail?.releaseDate) {
        resolvedSetReleaseDate = String(enSetDetail.releaseDate).trim();
      }
    } catch (err) {
      if (!err.message.includes('404')) {
        console.warn(`  → English set details not available: ${err.message}`);
      }
    }

    if (resolvedSetReleaseDate && !set.releaseDate) {
      set.releaseDate = resolvedSetReleaseDate;
      if (set.localizedReleaseDates && typeof set.localizedReleaseDates === 'object' && !set.localizedReleaseDates.EN) {
        set.localizedReleaseDates.EN = resolvedSetReleaseDate;
      }
    }

    const briefCards = enSetDetail.cards.slice(0, perSetLimit);
    const enCardMap = new Map();

    // Fetch full English cards in parallel
    let englishCount = 0;
    const fetchEnglishCard = async (brief) => {
      const encodedId = encodeURIComponent(brief.id);
      let fullCard;
      try {
        fullCard = await fetchJson(`https://api.tcgdex.net/v2/en/cards/${encodedId}`);
      } catch (err) {
        if (err.message.includes('404')) {
          console.warn(`  → Card ${brief.id} not found (404), skipping.`);
        } else {
          console.warn(`  → Failed to fetch card ${brief.id}: ${err.message}`);
        }
        return;
      }
      if (!fullCard) return;

      const localIdKey = String(fullCard.localId || '');
      const imageUrl = fullCard.image ? `${fullCard.image}/high.webp` : '';
      const pricing = extractPokemonPricing(fullCard);
      enCardMap.set(localIdKey, {
        name: fullCard.name,
        id: fullCard.id,
        imageUrl,
        rarity: fullCard.rarity || null,
        types: fullCard.types || [],
        category: fullCard.category || '',
        hp: fullCard.hp,
        stage: fullCard.stage,
        marketPrice: pricing.marketPrice,
        marketPriceCurrency: pricing.marketPriceCurrency,
        marketPriceSource: pricing.marketPriceSource,
      });
      allCards.push(normalizeCard({
        id: fullCard.id,
        name: fullCard.name,
        canonicalName: fullCard.name,
        enId: fullCard.id,
        set: fullCard.set?.name || set.name,
        setCode: set.id,
        image: imageUrl,
        types: fullCard.types,
        category: fullCard.category,
        rarity: fullCard.rarity,
        localId: fullCard.localId,
        statPower: fullCard.hp,
        flavorText: fullCard.flavorText,
        marketPrice: pricing.marketPrice,
        marketPriceCurrency: pricing.marketPriceCurrency,
        marketPriceSource: pricing.marketPriceSource,
        language: 'EN',
      }, 'Pokémon', 'tcgdex', 'EN', {
        setCode: set.id,
        setName: set.name,
        setLogo: set.logo,
        releaseDate: resolvedSetReleaseDate,
      }));
    };

    for (let i = 0; i < briefCards.length; i += CARD_FETCH_CONCURRENCY) {
      const chunk = briefCards.slice(i, i + CARD_FETCH_CONCURRENCY);
      await Promise.all(chunk.map(fetchEnglishCard));
      englishCount += chunk.length;
    }
    addedCount += englishCount;
    if (englishCount > 0) {
      console.log(`  → EN cards: ${englishCount}`);
    } else {
      console.log(`  → No English cards found for this set: ${set.id} – ${set.name}`);
    }

    // Process non‑English locales; use the set’s primary name/logo/releaseDate (English) for consistency,
    // but you could also pass localized data to normalizeCard if needed.
    await processWithConcurrency(NON_EN_LOCALES, localeConcurrency, async (localeConfig) => {
      try {
        const localeDetail = await fetchJson(`https://api.tcgdex.net/v2/${localeConfig.locale}/sets/${set.id}`);
        if (!resolvedSetReleaseDate && localeDetail?.releaseDate) {
          resolvedSetReleaseDate = String(localeDetail.releaseDate).trim();
          set.releaseDate = resolvedSetReleaseDate;
        }
        if (resolvedSetReleaseDate && set.localizedReleaseDates && typeof set.localizedReleaseDates === 'object' && !set.localizedReleaseDates[localeConfig.language]) {
          set.localizedReleaseDates[localeConfig.language] = resolvedSetReleaseDate;
        }
        const localeCards = (localeDetail.cards || []).slice(0, perSetLimit);
        let matched = 0, standalone = 0;
        for (const c of localeCards) {
          const localIdKey = String(c.localId || '');
          const enEntry = enCardMap.get(localIdKey);
          if (enEntry) {
            allCards.push(normalizeCard({
              id: c.id,
              name: c.name,
              canonicalName: enEntry.name,
              enId: enEntry.id,
              set: localeDetail.name || set.name,
              setCode: set.id,
              image: enEntry.imageUrl || (c.image ? `${c.image}/high.webp` : ''),
              types: enEntry.types,
              category: enEntry.category,
              rarity: enEntry.rarity,
              localId: c.localId,
              statPower: enEntry.hp,
              flavorText: c.flavorText,
              marketPriceCurrency: enEntry.marketPriceCurrency,
              marketPriceSource: enEntry.marketPriceSource,
              language: localeConfig.language,
            }, 'Pokémon', 'tcgdex', localeConfig.language, {
              setCode: set.id,
              setName: set.name,        // using English primary name (can be changed later)
              setLogo: set.logo,
              releaseDate: resolvedSetReleaseDate,
            }));
            matched++;
          } else {
            const imageUrl = c.image ? `${c.image}/high.webp` : '';
            allCards.push(normalizeCard({
              id: c.id,
              name: c.name,
              canonicalName: c.name,
              enId: c.id,
              set: localeDetail.name || set.name,
              setCode: set.id,
              image: imageUrl,
              types: c.types,
              category: c.category,
              rarity: c.rarity,
              localId: c.localId,
              statPower: c.hp,
              flavorText: c.flavorText,
              language: localeConfig.language,
            }, 'Pokémon', 'tcgdex', localeConfig.language, {
              setCode: set.id,
              setName: set.name,
              setLogo: set.logo,
              releaseDate: resolvedSetReleaseDate,
            }));
            standalone++;
          }
        }
        addedCount += localeCards.length;
        if (localeCards.length > 0) {
          console.log(`  → ${localeConfig.language}: +${localeCards.length} (${matched} linked, ${standalone} standalone)`);
        }
      } catch (err) {
        if (!err.message.includes('404')) {
          console.warn(`  → ${localeConfig.language} details unavailable: ${err.message}`);
        }
      }
    });

    console.log(`  Total added from set ${set.id}: ${addedCount}`);
  });

  // Return sets with the localized metadata attached (so you can later store it)
  return { sets: allSets, cards: allCards };
}

// lorcana-api.com: `Set_Num` is the set's ordinal (same for every card in the set), so the
// card number comes from `Card_Num` and the unique id from `Card_ID`.
function lorcanaCardNumber(c = {}) {
  return String(c.Card_Num ?? c.card_num ?? c.Number ?? c.number ?? '').trim();
}
function lorcanaCardId(c = {}, setCode = '') {
  const direct = String(c.Card_ID || c.card_id || c.id || '').trim();
  if (direct) return direct;
  const num = lorcanaCardNumber(c);
  return num ? `${setCode}-${num}` : '';
}

async function collectLorcana(maxSets, maxCards, config = {}) {
  const setsData = await fetchJson('https://api.lorcana-api.com/bulk/sets');
  const setOffset = Math.max(0, Number(config.setOffset) || 0);
  const sets = getWindowedItems((setsData || []), setOffset, maxSets).map((s) => ({ code: String(s.Set_ID || s.set_id || s.set_num || ''), name: s.Name, releaseDate: s.Release_Date, logo: s.Logo }));
  console.log(`[Lorcana] sets discovered: ${sets.length}`);
  const perSetLimit = Number.isFinite(maxCards) && maxCards > 0 ? maxCards : Number.MAX_SAFE_INTEGER;

  let allCards = [];
  try {
    const cardsData = await fetchJson('https://api.lorcana-api.com/bulk/cards');
    allCards = Array.isArray(cardsData) ? cardsData : cardsData.cards || [];
  } catch {
    allCards = [];
  }

  const setCodes = new Set(sets.map((s) => String(s.code)));
  const cards = [];
  for (let i = 0; i < sets.length; i += 1) {
    const set = sets[i];
    const setCode = String(set.code || '');
    const before = cards.length;
    console.log(`[Lorcana] (${i + 1}/${sets.length}) ${setCode || set.name}`);
    let setCount = 0;
    for (const c of allCards) {
      const cardSetCode = String(c.Set_ID || c.set_id || c.set_num || '');
      if (cardSetCode !== setCode) continue;
      if (setCount >= perSetLimit) break;
      cards.push(normalizeCard({
        id: lorcanaCardId(c, setCode),
        number: lorcanaCardNumber(c),
        localId: lorcanaCardNumber(c),
        name: c.Name,
        canonicalName: c.Name,
        setName: c.Set_Name,
        setId: c.Set_ID,
        image: c.Image,
        type: c.Type,
        rarity: c.Rarity,
        description: c.Text || c.text,
        cost: c.Cost ?? c.cost ?? c.inkCost,
        statPower: c.Strength ?? c.strength ?? c.lore ?? c.Lore,
        color: c.Color || c.Ink || c.ink || c.color,
      }, 'Lorcana', 'lorcana-api', 'EN', { setCode: set.code, setName: set.name, setLogo: set.logo, releaseDate: set.releaseDate }));
      setCount += 1;
    }
    const added = cards.length - before;
    console.log(`[Lorcana] Added ${added} cards from ${setCode || set.name}; running total ${cards.length}`);
  }

  return { sets, cards };
}

async function collectOnePiece(maxSets, maxCards, config = {}) {
  const setOffset = Math.max(0, Number(config.setOffset) || 0);
  const normalizeOnePieceCode = (value = '') => {
    const normalized = normalizeOnePieceSetCode(value);
    if (normalized) return normalized;
    return String(value || '').trim().toUpperCase();
  };

  const setsData = await fetchJson('https://optcgapi.com/api/allSets');
  const setList = Array.isArray(setsData) ? setsData : (setsData.data || []);

  const perSetLimit = Number.isFinite(maxCards) && maxCards > 0 ? maxCards : Number.MAX_SAFE_INTEGER;
  const setFetchConcurrency = getConcurrency(config.setFetchConcurrency, 4);
  const sets = getWindowedItems(setList, setOffset, maxSets).map((s) => ({
    code: normalizeOnePieceCode(firstNonEmpty(s.set_id, s.setId, s.id)),
    name: firstNonEmpty(s.name, s.setName, s.set_name),
    releaseDate: firstNonEmpty(
      getOnePieceReleaseDate({
        setCode: normalizeOnePieceCode(firstNonEmpty(s.set_id, s.setId, s.id)),
        setName: firstNonEmpty(s.name, s.setName, s.set_name),
      }),
      s.release_date,
      s.releaseDate
    ),
  }));

  const setByCode = new Map();
  for (const set of sets) {
    const key = normalizeOnePieceCode(set.code);
    if (!key) continue;
    if (!setByCode.has(key)) setByCode.set(key, set);
  }

  const addSetIfMissing = ({ code = '', name = '', releaseDate = '' }) => {
    const normalizedCode = normalizeOnePieceCode(code);
    if (!normalizedCode) return;
    if (setByCode.has(normalizedCode)) return;
    const next = {
      code: normalizedCode,
      name: String(name || '').trim() || normalizedCode,
      releaseDate: firstNonEmpty(
        getOnePieceReleaseDate({ setCode: normalizedCode, setName: String(name || '').trim() }),
        releaseDate
      ),
    };
    setByCode.set(normalizedCode, next);
    sets.push(next);
  };

  const tryExtractCodeFromDonName = (value = '') => {
    const text = String(value || '');
    const match = text.match(/\(([A-Z]{2,4}-?\d{1,3}|OP-PR|OPDD|PRB-\d{2}|EB-\d{2}|ST-\d{2})\)\s*$/i);
    return match ? String(match[1]).toUpperCase() : '';
  };

  const inferOriginSetCodeFromCardSetId = (value = '') => {
    const cardSetId = String(value || '').trim().toUpperCase();
    if (!cardSetId) return '';
    const prefix = cardSetId.split('-')[0] || '';
    return normalizeOnePieceCode(prefix);
  };

  const inferSetCodeFromProviderRow = (row = {}, sourceLabel = '') => {
    const setName = String(firstNonEmpty(row.set_name, row.setName, row.set) || '').toLowerCase();
    const isPromoRow = sourceLabel === 'allPromos' || setName.includes('promotion');
    if (isPromoRow) return normalizeOnePieceCode('OP-PR');

    const fromDonName = tryExtractCodeFromDonName(
      row.optcg_don_name || row.optcg_promo_name || row.optcg_name || row.card_name || row.name || ''
    );
    if (fromDonName) return normalizeOnePieceCode(fromDonName);

    const direct = firstNonEmpty(row.appearance_set_code, row.set_id, row.setId, row.setCode, row.origin_set_code);
    if (direct) return normalizeOnePieceCode(direct);

    const cardSetId = String(firstNonEmpty(row.card_set_id, row.cardSetId, row.card_image_id, row.image_id) || '').trim().toUpperCase();
    if (/^ST\d{2}/.test(cardSetId)) return normalizeOnePieceCode(`ST-${cardSetId.slice(2, 4)}`);
    if (/^[A-Z]{2,4}\d{2}-\d{3}[A-Z]?$/.test(cardSetId)) return normalizeOnePieceCode(cardSetId.slice(0, cardSetId.indexOf('-')).toUpperCase());

    return '';
  };

  const inferSetNameFromProviderRow = (row = {}, fallbackCode = '', sourceLabel = '') => {
    const direct = firstNonEmpty(row.set_name, row.setName, row.set, row.structure_deck_name);
    if (direct) return String(direct).trim();

    const optcgNamed = String(firstNonEmpty(row.optcg_don_name, row.optcg_promo_name, row.optcg_name) || '');
    const split = optcgNamed.split(' - ');
    if (split.length > 1) {
      const tail = split.slice(1).join(' - ').replace(/\s*\([A-Z]{2,4}-?\d{1,3}\)\s*$/i, '').trim();
      if (tail) return tail;
    }

    if (sourceLabel === 'allPromos' || String(fallbackCode || '').toUpperCase() === 'OP-PR') return 'One Piece Promotion Cards';
    if (sourceLabel === 'allDonCards') return 'DON!! Cards';
    return String(fallbackCode || '').trim();
  };

  const normalizeProviderCards = (rawCards = [], sourceLabel = '', defaultSetCode = '', defaultSetName = '') => {
    const mapped = [];
    for (const row of rawCards || []) {
      const providerSetCode = normalizeOnePieceCode(
        firstNonEmpty(row.set_id, row.setId, row.setCode, row.appearance_set_code, row.origin_set_code)
      );
      const providerOriginSetCode = normalizeOnePieceCode(
        firstNonEmpty(
          row.origin_set_code,
          row.originSetCode,
          inferOriginSetCodeFromCardSetId(firstNonEmpty(row.card_set_id, row.cardSetId))
        )
      );
      const inferredSetCode = inferSetCodeFromProviderRow(row, sourceLabel) || normalizeOnePieceCode(defaultSetCode);
      const inferredSetName = inferSetNameFromProviderRow(row, inferredSetCode, sourceLabel) || String(defaultSetName || '').trim();
      const isPromoAppearance = inferredSetCode === 'OP-PR';
      const appearanceSetCode = inferredSetCode || providerSetCode;
      const originSetCode = isPromoAppearance
        ? (providerSetCode || providerOriginSetCode || inferOriginSetCodeFromCardSetId(firstNonEmpty(row.card_set_id, row.cardSetId)))
        : providerOriginSetCode;

      addSetIfMissing({ code: inferredSetCode, name: inferredSetName });

      mapped.push({
        ...row,
        set_id: firstNonEmpty(appearanceSetCode, row.set_id, row.setId, inferredSetCode),
        setId: firstNonEmpty(appearanceSetCode, row.setId, row.set_id, inferredSetCode),
        set_name: firstNonEmpty(inferredSetName, row.set_name, row.setName, row.set),
        setName: firstNonEmpty(inferredSetName, row.setName, row.set_name, row.set),
        set: firstNonEmpty(inferredSetName, row.set, row.setName, row.set_name),
        appearance_set_code: firstNonEmpty(row.appearance_set_code, appearanceSetCode),
        origin_set_code: firstNonEmpty(row.origin_set_code, row.originSetCode, originSetCode),
      });
    }
    return dedupeOnePieceProviderRows(mapped, defaultSetCode || '');
  };

  const parseSetSequence = (setCode = '') => {
    const code = String(setCode || '').trim().toUpperCase();
    const m = code.match(/^(OP|EB|PRB|ST)-?(\d{1,3})$/);
    if (!m) return Number.POSITIVE_INFINITY;
    const groupWeight = { OP: 10, EB: 20, PRB: 30, ST: 40 };
    return (groupWeight[m[1]] || 90) * 1000 + Number(m[2]);
  };

  const shouldIncludeSet = (code = '') => {
    const normalized = String(code || '').trim().toUpperCase();
    if (!normalized) return true;
    if (!Number.isFinite(maxSets) || maxSets <= 0) return true;
    const eligible = Array.from(setByCode.keys())
      .map((item) => ({ code: item, seq: parseSetSequence(item) }))
      .filter((item) => Number.isFinite(item.seq))
      .sort((a, b) => a.seq - b.seq)
      .slice(0, maxSets)
      .map((item) => item.code);
    if (!eligible.length) return true;
    return eligible.includes(normalized);
  };

  async function fetchSupplementalOnePieceRows() {
    const endpoints = [
      { label: 'allPromos', url: 'https://www.optcgapi.com/api/allPromos/' },
      { label: 'allSTCards', url: 'https://www.optcgapi.com/api/allSTCards/' },
      { label: 'allDonCards', url: 'https://www.optcgapi.com/api/allDonCards/' },
    ];

    const aggregated = [];
    for (const endpoint of endpoints) {
      try {
        const data = await fetchJson(endpoint.url, 3);
        const list = Array.isArray(data) ? data : (data.data || []);
        if (!list.length) {
          console.log(`[One Piece] ${endpoint.label}: 0 rows`);
          continue;
        }
        const normalized = normalizeProviderCards(list, endpoint.label);
        for (const row of normalized) {
          if (!shouldIncludeSet(row.set_id || row.setId || row.setCode)) continue;
          aggregated.push(row);
        }
        console.log(`[One Piece] ${endpoint.label}: +${normalized.length} rows`);
      } catch (err) {
        console.warn(`[One Piece] Failed ${endpoint.label}: ${err.message}`);
      }
    }

    try {
      const decks = await fetchJson('https://www.optcgapi.com/api/allDecks/', 3);
      const deckList = Array.isArray(decks) ? decks : (decks.data || []);
      for (const deck of deckList) {
        addSetIfMissing({
          code: firstNonEmpty(deck.structure_deck_id, deck.set_id, deck.setId),
          name: firstNonEmpty(deck.structure_deck_name, deck.set_name, deck.name),
        });
      }
      console.log(`[One Piece] allDecks: ${deckList.length} deck sets merged`);
    } catch (err) {
      console.warn(`[One Piece] Failed allDecks: ${err.message}`);
    }

    return dedupeOnePieceProviderRows(aggregated);
  }

  const supplementalRows = await fetchSupplementalOnePieceRows();
  const supplementalSetCodes = new Set(
    supplementalRows
      .map((row) => normalizeOnePieceCode(firstNonEmpty(row.set_id, row.setId, row.setCode) || ''))
      .filter(Boolean)
  );
  const supplementalOnlySetCodes = new Set(['OP-PR', 'OPDD']);

  const cards = [];
  console.log(`[One Piece] sets discovered: ${sets.length}`);
  const setProgress = createProgressReporter('[One Piece] fetching sets:', sets.length);
  let completedSetFetches = 0;
  let inFlightSetFetches = 0;
  const setFetchStartedAt = Date.now();
  const renderSetProgress = () => {
    const elapsedSeconds = Math.floor((Date.now() - setFetchStartedAt) / 1000);
    setProgress.render(
      completedSetFetches,
      `in-flight=${inFlightSetFetches} cards=${cards.length} elapsed=${elapsedSeconds}s`
    );
  };
  const setProgressHeartbeat = process.stdout?.isTTY
    ? setInterval(() => renderSetProgress(), 1000)
    : null;

  renderSetProgress();

  async function fetchOnePieceSetCards(setCode) {
    const normalizedCode = normalizeOnePieceCode(setCode);
    const rawCode = String(setCode || '').trim().toUpperCase();
    const compactCode = normalizedCode.replace(/[^A-Za-z0-9]/g, '');
    const possibleCodes = [...new Set([normalizedCode, rawCode, compactCode].filter(Boolean))];
    const isStarterDeckCode = /^ST-\d{2,3}$/i.test(normalizedCode);
    const isPromoCode = /^OP-PR$/i.test(normalizedCode);
    const urls = [];

    // Starter Decks are often exposed via /api/decks/ST-xx rather than set-filtered endpoints.
    if (isStarterDeckCode) {
      for (const code of possibleCodes) {
        urls.push(`https://optcgapi.com/api/decks/${encodeURIComponent(code)}`);
        urls.push(`https://optcgapi.com/api/decks/${encodeURIComponent(code)}/`);
        urls.push(`https://www.optcgapi.com/api/decks/${encodeURIComponent(code)}`);
        urls.push(`https://www.optcgapi.com/api/decks/${encodeURIComponent(code)}/`);
      }
    }

    // Promo sets can be exposed via /api/promos/OP-PR in some provider deployments.
    if (isPromoCode) {
      for (const code of possibleCodes) {
        urls.push(`https://optcgapi.com/api/promos/${encodeURIComponent(code)}`);
        urls.push(`https://optcgapi.com/api/promos/${encodeURIComponent(code)}/`);
        urls.push(`https://www.optcgapi.com/api/promos/${encodeURIComponent(code)}`);
        urls.push(`https://www.optcgapi.com/api/promos/${encodeURIComponent(code)}/`);
      }
    }

    for (const code of possibleCodes) {
      urls.push(`https://optcgapi.com/api/sets/filtered/?set_id=${encodeURIComponent(code)}`);
      urls.push(`https://optcgapi.com/api/sets/filtered?set_id=${encodeURIComponent(code)}`);
      urls.push(`https://optcgapi.com/api/sets/${encodeURIComponent(code)}`);
      urls.push(`https://www.optcgapi.com/api/sets/filtered/?set_id=${encodeURIComponent(code)}`);
      urls.push(`https://www.optcgapi.com/api/sets/${encodeURIComponent(code)}`);
    }

    for (const url of urls) {
      try {
        const data = await fetchJson(url, 3);
        const list = Array.isArray(data)
          ? data
          : (Array.isArray(data?.data)
            ? data.data
            : (Array.isArray(data?.cards)
              ? data.cards
              : (Array.isArray(data?.items) ? data.items : [])));
        if (list.length) return { list, url };
      } catch {
        // Try the next fallback URL.
      }
    }

    return { list: [], url: '' };
  }

  await processWithConcurrency(sets.map((set, index) => ({ set, index })), setFetchConcurrency, async ({ set, index }) => {
    const setLabel = firstNonEmpty(set.code, set.name, `set-${index + 1}`);
    const normalizedSetCode = normalizeOnePieceCode(set.code);
    const isStarterDeckSet = /^ST-\d{2,3}$/i.test(normalizedSetCode);
    const resolvedSetReleaseDate = firstNonEmpty(
      getOnePieceReleaseDate({ setCode: set.code, setName: set.name }),
      set.releaseDate
    );
    inFlightSetFetches += 1;
    renderSetProgress();
    try {
      if (supplementalSetCodes.has(normalizedSetCode) && supplementalOnlySetCodes.has(normalizedSetCode)) {
        if (!process.stdout?.isTTY) {
          console.log(`[One Piece] Skipping per-set fetch for ${setLabel} (covered by batch supplemental endpoint)`);
        }
        return;
      }

      if (isStarterDeckSet && supplementalSetCodes.has(normalizedSetCode)) {
        if (!process.stdout?.isTTY) {
          console.log(`[One Piece] Skipping per-set fetch for ${setLabel} (covered by allSTCards batch endpoint)`);
        }
        return;
      }

      const { list: cardList, url } = await fetchOnePieceSetCards(set.code);
      if (!cardList.length) {
        if (supplementalSetCodes.has(normalizedSetCode)) {
          console.log(`[One Piece] No set-filtered rows for ${setLabel} (covered by supplemental endpoint data)`);
        } else {
          console.warn(`[One Piece] No cards returned for ${setLabel}`);
        }
        return;
      }

      const rawSetCards = cardList.slice(0, perSetLimit);
      const normalizedRows = normalizeProviderCards(rawSetCards, 'setFiltered', set.code, set.name);
      const setCards = dedupeOnePieceProviderRows(normalizedRows, set.code);
      if (setCards.length !== rawSetCards.length) {
        console.warn(`[One Piece] Removed ${rawSetCards.length - setCards.length} duplicate provider rows from ${setLabel}`);
      }
      const groupedCards = groupOnePieceVariants(setCards);
      for (const group of Object.values(groupedCards)) {
        const cardsInGroup = [group.base, ...(group.variants || [])].filter(Boolean);
        for (const c of cardsInGroup) {
          const parsed = parseOnePieceCard(c);
          cards.push(normalizeCard({
            id: c.id,
            card_id: c.card_id,
            card_set_id: c.card_set_id,
            cardSetId: c.card_set_id,
            name: parsed.base_name || c.name,
            card_name: parsed.base_name || c.card_name || c.name,
            artVariant: parsed.art_variant || '',
            variantLabels: parsed.variant_labels,
            variantSuffix: parsed.variant_suffix || '',
            variantType: parsed.variant_type || '',
            appearanceSetCode: parsed.appearance_set_code || c.set_id || c.setId || '',
            originSetCode: parsed.origin_set_code || '',
            isReprint: parsed.is_reprint,
            variantGroupKey: parsed.variant_group_key || '',
            cardImageId: c.card_image_id || c.image_id || '',
            set: c.set,
            setName: c.setName,
            set_name: c.set_name,
            set_id: c.set_id,
            setId: c.setId,
            image_url: c.image_url,
            imageUrl: c.imageUrl,
            card_image: c.card_image,
            card_type: c.card_type,
            pricing: parsed.pricing || c.inventory_price || c.market_price || c.price || '',
            inventory_price: c.inventory_price,
            market_price: c.market_price,
            type: c.type,
            language: c.language || c.lang,
            rarity: c.rarity,
            number: c.card_set_id ? parseInt(String(c.card_set_id).split('-')[1], 10) || '' : '',
            releaseDate: firstNonEmpty(
              getOnePieceReleaseDate({
                setCode: parsed.appearance_set_code || c.set_id || c.setId || set.code,
                setName: c.set || c.setName || c.set_name || set.name,
              }),
              c.release_date,
              c.releaseDate,
              resolvedSetReleaseDate
            ),
            description: c.effect || c.text || c.card_effect || c.card_text,
            card_color: c.card_color,
            card_cost: c.card_cost,
            card_power: c.card_power,
          }, 'One Piece', 'optcgapi', c.language || c.lang || 'EN', {
            setCode: set.code,
            setName: set.name,
            releaseDate: resolvedSetReleaseDate,
          }));
        }
      }
      if (!process.stdout?.isTTY) {
        console.log(`[One Piece] Added ${setCards.length} cards from ${setLabel}${url ? ` via ${url}` : ''}; running total ${cards.length}`);
      }
    } finally {
      inFlightSetFetches = Math.max(0, inFlightSetFetches - 1);
      completedSetFetches += 1;
      renderSetProgress();
    }
  });

  if (setProgressHeartbeat) clearInterval(setProgressHeartbeat);
  const totalElapsedSeconds = Math.floor((Date.now() - setFetchStartedAt) / 1000);
  setProgress.done(`in-flight=0 cards=${cards.length} elapsed=${totalElapsedSeconds}s`);

  if (supplementalRows.length) {
    console.log(`[One Piece] Integrating supplemental rows: ${supplementalRows.length}`);
    const groupedSupplemental = groupOnePieceVariants(supplementalRows);
    for (const group of Object.values(groupedSupplemental)) {
      const cardsInGroup = [group.base, ...(group.variants || [])].filter(Boolean).slice(0, perSetLimit);
      for (const c of cardsInGroup) {
        const parsed = parseOnePieceCard(c);
        const inferredSetCode = inferSetCodeFromProviderRow(c, 'supplemental');
        const inferredSetName = inferSetNameFromProviderRow(c, inferredSetCode, 'supplemental');
        const resolvedSetReleaseDate = firstNonEmpty(
          getOnePieceReleaseDate({ setCode: inferredSetCode, setName: inferredSetName }),
          c.release_date,
          c.releaseDate
        );

        cards.push(normalizeCard({
          id: firstNonEmpty(c.id, c.card_id, c.card_set_id, c.card_image_id),
          card_id: c.card_id,
          card_set_id: firstNonEmpty(c.card_set_id, c.cardSetId, c.card_image_id),
          cardSetId: firstNonEmpty(c.cardSetId, c.card_set_id, c.card_image_id),
          name: parsed.base_name || c.name || c.card_name,
          card_name: parsed.base_name || c.card_name || c.name,
          artVariant: parsed.art_variant || '',
          variantLabels: parsed.variant_labels,
          variantSuffix: parsed.variant_suffix || '',
          variantType: parsed.variant_type || '',
          appearanceSetCode: parsed.appearance_set_code || inferredSetCode,
          originSetCode: parsed.origin_set_code || '',
          isReprint: parsed.is_reprint,
          variantGroupKey: parsed.variant_group_key || '',
          cardImageId: firstNonEmpty(c.card_image_id, c.image_id),
          set: firstNonEmpty(c.set, c.setName, c.set_name, inferredSetName),
          setName: firstNonEmpty(c.setName, c.set, c.set_name, inferredSetName),
          set_name: firstNonEmpty(c.set_name, c.setName, c.set, inferredSetName),
          set_id: firstNonEmpty(c.set_id, c.setId, inferredSetCode),
          setId: firstNonEmpty(c.setId, c.set_id, inferredSetCode),
          image_url: firstNonEmpty(c.image_url, c.card_image, c.imageUrl),
          imageUrl: firstNonEmpty(c.imageUrl, c.image_url, c.card_image),
          card_image: firstNonEmpty(c.card_image, c.image_url, c.imageUrl),
          card_type: firstNonEmpty(c.card_type, c.type),
          inventory_price: c.inventory_price,
          market_price: c.market_price,
          type: c.type,
          language: c.language || c.lang,
          rarity: c.rarity || 'DON!!',
          number: c.card_set_id ? parseInt(String(c.card_set_id).split('-')[1], 10) || '' : '',
          releaseDate: resolvedSetReleaseDate,
          description: c.effect || c.text || c.card_effect || c.card_text,
          card_color: c.card_color,
        }, 'One Piece', 'optcgapi', c.language || c.lang || 'EN', {
          setCode: inferredSetCode,
          setName: inferredSetName,
          releaseDate: resolvedSetReleaseDate,
        }));
      }
    }
    console.log(`[One Piece] Added ${supplementalRows.length} supplemental rows; running total ${cards.length}`);
  }

  sets.sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true }));
  return { sets, cards };
}

// Riftcodex gives several prints the same collector number: a legend's Overnumbered and
// Signature prints (302 and 302*), a card and its alternate art (88 and 88a), a rune and
// a card (r04 and 004), special and token prints (sp2, t03). Its riftbound_id
// ("ogn-302*-298", "ven-088a-166", "ven-r04") tells them apart, so the printed number
// comes from there: "302*", "88a", "R4", "SP2", "T3".
// Promo sets (OPP, PR, JDG) reprint cards from several sets under the numbers they have
// there, so 13 can be three different cards; their number keeps the home set's total:
// "opp-013-221" is "13/221".
const RIFTBOUND_PROMO_SETS = new Set(['opp', 'pr', 'jdg']);

function riftboundNumber(c = {}) {
  const [prefix = '', code = '', total = ''] = String(c.riftbound_id || '').split('-');
  const m = code.match(/^([a-z]*)(\d+)([a-z*]*)$/i);
  if (!m) return c.collector_number != null ? String(c.collector_number) : code;
  // A Metal (plated) print shares its riftbound_id with the plain promo: "opp-255-298".
  const metal = /\(metal\)\s*$/i.test(String(c.name || '')) ? 'm' : '';
  const number = `${m[1].toUpperCase()}${Number(m[2])}${m[3].toLowerCase()}${metal}`;
  return RIFTBOUND_PROMO_SETS.has(prefix.toLowerCase()) && /^\d+$/.test(total) ? `${number}/${Number(total)}` : number;
}

// Riftcodex sometimes names an alternate-art or special print like its base card. Each
// print is its own card here, so the name carries its version: "Jayce (Alternate Art)".
function riftboundName(c = {}) {
  const name = String(c.name || '').trim();
  if (/\([^)]*\)\s*$/.test(name)) return name;
  const meta = c.metadata || {};
  const code = String(c.riftbound_id || '').split('-')[1] || '';
  if (meta.signature || code.endsWith('*')) return `${name} (Signature)`;
  if (meta.overnumbered) return `${name} (Overnumbered)`;
  if (meta.alternate_art || /\da$/i.test(code)) return `${name} (Alternate Art)`;
  return name;
}

// Which of two records for one print to keep. Riftcodex lists 131 Vendetta prints twice:
// an early placeholder (no TCGplayer id, older, sometimes without the champion's name:
// "Rogue Assassin") and the final record ("Akali - Rogue Assassin"). Same image, same
// print, not two versions. Keep the final one: TCGplayer id first, then the newer update,
// then the name that names its champion, then the image.
function preferRiftboundPrint(a = {}, b = {}) {
  const score = (c) => [
    c.tcgplayer_id ? 1 : 0,
    Date.parse(c.metadata?.updated_on || '') || 0,
    / - /.test(c.name || '') ? 1 : 0,
    c.media?.image_url ? 1 : 0,
  ];
  const [x, y] = [score(a), score(b)];
  for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

async function collectRiftbound(maxSets, maxCards, config = {}) {
  const setsData = await fetchJson('https://api.riftcodex.com/sets');
  const setOffset = Math.max(0, Number(config.setOffset) || 0);
  const sets = getWindowedItems((setsData.items || []), setOffset, maxSets).map((s) => ({ code: s.set_id, name: s.name, releaseDate: s.published_on }));

  const cards = [];
  const setFetchConcurrency = getConcurrency(config.setFetchConcurrency, 4);
  console.log(`[Riftbound] sets discovered: ${sets.length}`);
  await processWithConcurrency(sets.map((set, i) => ({ set, i })), setFetchConcurrency, async ({ set, i }) => {
    console.log(`[Riftbound] (${i + 1}/${sets.length}) ${set.code || set.name}`);
    try {
      let added = 0;
      let page = 1;
      // Riftcodex can list one print twice, once without its champion ("Rogue Assassin"
      // and "Akali - Rogue Assassin"). One card per number; the fuller name wins.
      const byNumber = new Map();
      let hasMore = true;
      
      // Paginate through all cards for this set
      while (hasMore) {
        const url = `https://api.riftcodex.com/cards?set_id=${encodeURIComponent(set.code)}&page=${page}`;
        const data = await fetchJson(url);
        
        if (!data.items || data.items.length === 0) {
          hasMore = false;
          break;
        }
        
        for (const c of data.items) {
          // Extract description from Riftbound card, handling JSON string payloads
          let description = '';
          if (typeof c.text === 'string') {
            // Check if it's a JSON string
            const trimmed = c.text.trim();
            if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
              try {
                const parsed = JSON.parse(trimmed);
                description = parsed.plain || parsed.text || parsed.rich || c.text;
              } catch {
                description = c.text;
              }
            } else {
              description = c.text;
            }
          } else if (typeof c.text === 'object' && c.text) {
            description = c.text.plain || c.text.text || c.text.content || JSON.stringify(c.text);
          } else {
            description = c.rules_text || c.description || '';
          }

          const card = normalizeCard({
            id: c.id,
            name: riftboundName(c),
            set: c.set?.label,
            setCode: c.set?.set_id,
            market_price: c.market_price,
            price: c.price,
            marketPriceCurrency: c.market_price_currency || c.currency || 'USD',
            marketPriceSource: 'riftcodex',
            imageUrl: c.media?.image_url,
            typeLine: c.classification?.type,
            rarity: c.classification?.rarity,
            domains: c.classification?.domain || [],
            energy: c.attributes?.energy != null ? c.attributes.energy : undefined,
            might: c.attributes?.might != null ? c.attributes.might : undefined,
            power: c.attributes?.power != null ? c.attributes.power : undefined,
            number: riftboundNumber(c),
            collector_number: c.collector_number,
            description,
            releaseDate: c.published_on,
          }, 'Riftbound', 'riftcodex', 'EN', { setCode: set.code, setName: set.name });
          const key = riftboundNumber(c);
          const prev = byNumber.get(key);
          if (!prev || preferRiftboundPrint(c, prev.raw)) byNumber.set(key, { raw: c, card });
        }
        
        // Check if there are more pages
        if (data.page && data.pages && data.page >= data.pages) {
          hasMore = false;
        } else {
          page += 1;
        }
      }
      for (const { card } of byNumber.values()) { cards.push(card); added += 1; }
      console.log(`[Riftbound] Added ${added} cards from ${set.code || set.name}; running total ${cards.length}`);
    } catch (err) {
      console.warn(`[Riftbound] Skipping ${set.code || set.name}: ${err.message}`);
    }
  });
  return { sets, cards };
}

// ─── Game collectors (unchanged) ────────────────────────────────────────────
const GAME_COLLECTORS = {
  MTG: collectMtg,
  'Pokémon': collectPokemon,
  Lorcana: collectLorcana,
  'One Piece': collectOnePiece,
  Riftbound: collectRiftbound,
};

// ─── Run pipeline (unchanged) ───────────────────────────────────────────────
async function run() {
  const config = parseArgs(process.argv);
  await ensureDir(config.outDir);

  const allSets = [];
  const allCards = [];

  for (const game of config.games) {
    const collector = GAME_COLLECTORS[game];
    if (!collector) {
      console.warn(`Skipping unsupported game: ${game}`);
      continue;
    }

    console.log(`Collecting ${game}...`);
    const { sets, cards } = await collector(config.maxSetsPerGame, config.maxCardsPerSet);

    // Add game field to each set
    for (const set of sets) {
      set.game = game;
      allSets.push(set);
    }

    // Add game field to each card and compute split
    for (const card of cards) {
      card.game = game;
      card.split = pickSplit(card.cardId);
      allCards.push(card);
    }

    console.log(`  Collected ${sets.length} sets, ${cards.length} cards for ${game}`);
  }

  // Deduplicate cards by cardId (per game)
  const dedupMap = new Map();
  for (const card of allCards) {
    const key = `${card.game}|${card.cardId}`;
    if (!dedupMap.has(key)) dedupMap.set(key, card);
  }
  const uniqueCards = Array.from(dedupMap.values());

  // Write sets.jsonl
  const setsPath = path.join(config.outDir, 'sets.jsonl');
  await writeJsonl(setsPath, allSets);
  console.log(`Wrote ${allSets.length} sets to ${setsPath}`);

  // Write all cards JSONL
  const cardsPath = path.join(config.outDir, 'cards.jsonl');
  await writeJsonl(cardsPath, uniqueCards);
  console.log(`Wrote ${uniqueCards.length} cards to ${cardsPath}`);

  // Split into train/val/test
  const train = uniqueCards.filter(c => c.split === 'train');
  const val   = uniqueCards.filter(c => c.split === 'val');
  const test  = uniqueCards.filter(c => c.split === 'test');

  // Write JSONL splits
  await writeJsonl(path.join(config.outDir, 'train.jsonl'), train);
  await writeJsonl(path.join(config.outDir, 'val.jsonl'),   val);
  await writeJsonl(path.join(config.outDir, 'test.jsonl'),  test);

  // Write CSV splits
  const columns = [
    'cardId', 'apiId', 'game', 'source', 'language', 'name', 'setName', 'setCode', 'number',
    'rarity', 'typeLine', 'description', 'imageUrl', 'releaseDate', 'split'
  ];
  await fs.writeFile(path.join(config.outDir, 'all.csv'),  toCsv(uniqueCards, columns), 'utf8');
  await fs.writeFile(path.join(config.outDir, 'train.csv'), toCsv(train, columns), 'utf8');
  await fs.writeFile(path.join(config.outDir, 'val.csv'),   toCsv(val,   columns), 'utf8');
  await fs.writeFile(path.join(config.outDir, 'test.csv'),  toCsv(test,  columns), 'utf8');

  // Write image URLs list
  const imageUrls = [...new Set(uniqueCards.map(c => c.imageUrl).filter(Boolean))];
  await fs.writeFile(path.join(config.outDir, 'image-urls.txt'), imageUrls.join('\n') + '\n', 'utf8');

  // Write manifest
  const manifest = {
    generatedAt: new Date().toISOString(),
    config,
    totals: {
      sets: allSets.length,
      cardsRaw: allCards.length,
      cardsDeduped: uniqueCards.length,
      imageUrls: imageUrls.length,
    },
    splits: { train: train.length, val: val.length, test: test.length },
  };
  await fs.writeFile(path.join(config.outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  console.log(`\n  Dataset built in ${config.outDir}`);
  console.log(`  Sets: ${allSets.length}, Cards: ${uniqueCards.length}, Images: ${imageUrls.length}`);
}

module.exports = {
  DEFAULT_GAMES, DEFAULT_MAX_SETS_PER_GAME, DEFAULT_MAX_CARDS_PER_SET,
  GAME_COLLECTORS, parseArgs, normalizeCard,
  collectMtg, collectPokemon, collectLorcana, collectOnePiece, collectRiftbound, riftboundNumber, riftboundName, preferRiftboundPrint,
  fetchJson, firstNonEmpty,
};

if (require.main === module) {
  run().catch(err => {
    console.error('Public dataset pipeline failed:', err.message);
    process.exit(1);
  });
}