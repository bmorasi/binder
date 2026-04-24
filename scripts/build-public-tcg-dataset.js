// Usage examples:
//   node scripts/build-public-tcg-dataset.js --games="Pokémon,One Piece" --max-sets-per-game=3 --max-cards-per-set=0
//   node scripts/build-public-tcg-dataset.js --games="MTG,Yu-Gi-Oh!,Pokémon,Lorcana,One Piece,Riftbound" --max-sets-per-game=50 --max-cards-per-set=500
//   node scripts/build-public-tcg-dataset.js --out-dir="data/public-tcg-dataset"
//   node scripts/build-public-tcg-dataset.js --games="Pokémon" --max-sets-per-game=0 --max-cards-per-set=0

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { parseCard: parseOnePieceCard, groupVariants: groupOnePieceVariants } = require('../lib/onePieceVariants');
const { getOnePieceReleaseDate } = require('../lib/onePieceSets');

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'data', 'public-tcg-dataset');
const DEFAULT_GAMES = ['MTG', 'Pokémon', 'Yu-Gi-Oh!', 'Lorcana', 'One Piece', 'Riftbound'];
const DEFAULT_MAX_SETS_PER_GAME = 0;
const DEFAULT_MAX_CARDS_PER_SET = 0;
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
  { locale: 'zh-tw', language: 'ZH' },
];
const YGO_LOCALES = [
  { query: 'fr', language: 'FR' },
  { query: 'de', language: 'DE' },
  { query: 'it', language: 'IT' },
  { query: 'es', language: 'ES' },
  { query: 'pt', language: 'PT' },
];

function getThrottleMs(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const pathName = parsed.pathname || '/';

    if (host === 'api.scryfall.com') {
      const strictPaths = new Set([
        '/cards/search',
        '/cards/named',
        '/cards/random',
        '/cards/collection',
      ]);
      return strictPaths.has(pathName) ? 500 : 100;
    }
  } catch {
    return 0;
  }

  return 0;
}

async function throttleRequest(url) {
  const throttleMs = getThrottleMs(url);
  if (!throttleMs) return;

  const key = (() => {
    try {
      const parsed = new URL(url);
      return `${parsed.hostname.toLowerCase()}${parsed.pathname}`;
    } catch {
      return url;
    }
  })();

  const now = Date.now();
  const lastAt = RATE_LIMIT_STATE.get(key) || 0;
  const waitMs = lastAt + throttleMs - now;
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  RATE_LIMIT_STATE.set(key, Date.now());
}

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
      args.games = arg
        .replace('--games=', '')
        .split(',')
        .map((v) => v.trim().replace(/^['\"]|['\"]$/g, ''))
        .filter(Boolean);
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

function getConcurrency(value, fallback = 1) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return Math.max(1, Math.floor(fallback));
  return Math.max(1, Math.floor(parsed));
}

async function processWithConcurrency(items, concurrency, worker) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return;

  const workerCount = Math.max(1, Math.min(list.length, getConcurrency(concurrency, 1)));
  let nextIndex = 0;

  async function runWorker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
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
  const body = rows.map((row) => columns.map((c) => csvEscape(row[c])).join(',')).join('\n');
  return `${header}${body ? `\n${body}` : ''}`;
}

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

async function writeJsonl(filePath, rows) {
  const text = rows.map((row) => JSON.stringify(row)).join('\n');
  await fs.writeFile(filePath, text ? `${text}\n` : '', 'utf8');
}

async function fetchJson(url, retries = 5) {
  let lastErr = null;
  for (let i = 0; i <= retries; i += 1) {
    try {
      await throttleRequest(url);
      const res = await fetch(url);
      if (!res.ok) {
        if (res.status === 429 && i < retries) {
          const retryAfterHeader = res.headers.get('retry-after');
          const retryAfterSeconds = Number(retryAfterHeader);
          const waitMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
            ? retryAfterSeconds * 1000
            : 1000 * (i + 1);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        throw new Error(`HTTP ${res.status}: ${url}`);
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (i < retries) await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw lastErr;
}

function normalizeCard(raw, game, source, language = 'EN', fallback = {}) {
  const apiId = firstNonEmpty(raw.apiId, raw.id, raw.card_id, raw.uuid, raw.uid, raw.card_set_id, raw.localId);
  const name = firstNonEmpty(raw.name, raw.card_name, raw.title, raw.Name);
  const setName = firstNonEmpty(raw.set, raw.set_name, raw.setName, raw.Set_Name, fallback.setName);
  const setCode = firstNonEmpty(raw.setCode, raw.set_code, raw.set_id, raw.setId, raw.Set_ID, fallback.setCode);
  const setLogo = firstNonEmpty(raw.setLogo, raw.set_logo, raw.setIcon, raw.set_icon, fallback.setLogo, fallback.setLogoUrl);
  const number = firstNonEmpty(raw.number, raw.collector_number, raw.collectorNumber, raw.localId, raw.card_number, raw.card_set_id);
  const localId = firstNonEmpty(raw.localId, raw.card_set_id, raw.card_number, raw.number, raw.collector_number, raw.collectorNumber);
  const imageUrl = firstNonEmpty(
    raw.imageUrl,
    raw.image_url,
    raw.image,
    raw.Image,
    raw.card_image,
    raw.image_uris?.normal,
    raw.card_faces?.[0]?.image_uris?.normal,
    raw.card_images?.[0]?.image_url,
    raw.card_images?.[0]?.image_url_small,
    raw.images?.large,
    raw.images?.small,
    raw.media?.image_url,
    raw.image ? `${raw.image}/high.png` : ''
  );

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
    rarity: firstNonEmpty(raw.rarity, raw.set_rarity, raw.Rarity),
    typeLine: firstNonEmpty(raw.typeLine, raw.type_line, raw.card_type, raw.type, raw.Type, Array.isArray(raw.types) ? raw.types.join(' / ') : ''),
    description: firstNonEmpty(raw.description, raw.desc, raw.text, raw.effect, raw.oracle_text, raw.flavorText, raw.rules_text),
    imageUrl,
    setLogo,
    releaseDate: firstNonEmpty(raw.releaseDate, raw.released_at, raw.release_date, raw.published_on, fallback.releaseDate),
    // Variant label extracted from parenthetical in card name, e.g. "Alternate Art"
    artVariant: String(raw.artVariant || '').trim(),
    variantLabels: Array.isArray(raw.variantLabels) ? raw.variantLabels : [],
    variantSuffix: String(raw.variantSuffix || '').trim(),
    variantType: String(raw.variantType || '').trim(),
    cardImageId: String(raw.cardImageId || raw.card_image_id || '').trim(),
    appearanceSetCode: String(raw.appearanceSetCode || raw.set_id || raw.setId || '').trim(),
    originSetCode: String(raw.originSetCode || '').trim(),
    isReprint: Boolean(raw.isReprint),
    variantGroupKey: String(raw.variantGroupKey || '').trim(),
  };
}

async function collectMtg(maxSets, maxCards) {
  const setsData = await fetchJson('https://api.scryfall.com/sets');
  const sets = (setsData.data || [])
    .filter((s) => (s.card_count || 0) > 0 && s.code)
    .slice(0, maxSets)
    .map((s) => ({ code: s.code, name: s.name, releaseDate: s.released_at, logoUrl: s.icon_svg_uri }));
  const perLocaleLimit = Number.isFinite(maxCards) && maxCards > 0 ? maxCards : Number.MAX_SAFE_INTEGER;

  const cards = [];
  console.log(`[MTG] sets discovered: ${sets.length}`);
  for (let setIndex = 0; setIndex < sets.length; setIndex += 1) {
    const set = sets[setIndex];
    console.log(`[MTG] (${setIndex + 1}/${sets.length}) ${set.code || set.name}`);
    for (const localeConfig of MTG_LOCALES) {
      try {
        let url = `https://api.scryfall.com/cards/search?order=name&q=${encodeURIComponent(`set:${set.code} lang:${localeConfig.query}`)}&unique=prints`;
        let pageNumber = 0;
        let addedForLocale = 0;
        while (url && addedForLocale < perLocaleLimit) {
          pageNumber += 1;
          const page = await fetchJson(url, 6);
          const remaining = perLocaleLimit === Number.MAX_SAFE_INTEGER ? Number.MAX_SAFE_INTEGER : Math.max(0, perLocaleLimit - addedForLocale);
          const pageCards = remaining === Number.MAX_SAFE_INTEGER ? (page.data || []) : (page.data || []).slice(0, remaining);
          for (const c of pageCards) {
            cards.push(normalizeCard({
              apiId: c.id,
              name: c.name,
              set: c.set_name,
              setCode: String(c.set || '').toUpperCase(),
              language: c.lang,
              image_uris: c.image_uris,
              card_faces: c.card_faces,
              type_line: c.type_line,
              rarity: c.rarity,
              collector_number: c.collector_number,
              oracle_text: c.oracle_text,
              releaseDate: c.released_at,
            }, 'MTG', 'scryfall', localeConfig.language, { setCode: set.code, setName: set.name, releaseDate: set.releaseDate, setLogo: set.logoUrl }));
          }
          addedForLocale += pageCards.length;
          console.log(`[MTG] ${set.code || set.name} ${localeConfig.language} page ${pageNumber}: +${pageCards.length}, locale total ${addedForLocale}`);
          if (!page.has_more || addedForLocale >= perLocaleLimit) break;
          url = page.next_page;
        }
      } catch (err) {
        console.warn(`[MTG] ${set.code || set.name} ${localeConfig.language} unavailable: ${err.message}`);
      }
    }
  }
  return { sets, cards };
}

async function collectPokemon(maxSets, maxCards, config = {}) {
  const setsData = await fetchJson('https://api.tcgdex.net/v2/en/sets/');
  const sets = (setsData || []).slice(0, maxSets).map((s) => ({ code: s.id, name: s.name, releaseDate: s.releaseDate, logo: s.logo }));
  const perSetLimit = Number.isFinite(maxCards) && maxCards > 0 ? maxCards : Number.MAX_SAFE_INTEGER;
  const localeConcurrency = getConcurrency(config.localeConcurrency, 3);

  const cards = [];
  console.log(`[Pokémon] sets discovered: ${sets.length}`);
  for (let i = 0; i < sets.length; i += 1) {
    const set = sets[i];
    console.log(`[Pokémon] (${i + 1}/${sets.length}) ${set.code || set.name}`);
    let addedForSet = 0;
    await processWithConcurrency(POKEMON_LOCALES, localeConcurrency, async (localeConfig) => {
      try {
        const details = await fetchJson(`https://api.tcgdex.net/v2/${localeConfig.locale}/sets/${encodeURIComponent(set.code)}`);
        const setCards = (details.cards || []).slice(0, perSetLimit);
        for (const c of setCards) {
          cards.push(normalizeCard({
            id: c.id,
            name: c.name,
            set: c.set?.name,
            setCode: c.set?.id,
            image: `${c.image}/high.png`,
            types: c.types,
            rarity: c.rarity,
            localId: c.localId,
            flavorText: c.flavorText,
            language: localeConfig.language,
          }, 'Pokémon', 'tcgdex', localeConfig.language, { setCode: set.code, setName: set.name, setLogo: set.logo, releaseDate: set.releaseDate }));
        }
        addedForSet += setCards.length;
        if (setCards.length > 0) {
          console.log(`[Pokémon] ${set.code || set.name} ${localeConfig.language}: +${setCards.length}`);
        }
      } catch (err) {
        console.warn(`[Pokémon] ${set.code || set.name} ${localeConfig.language} unavailable: ${err.message}`);
      }
    });
    console.log(`[Pokémon] Added ${addedForSet} cards from ${set.code || set.name} across locales; running total ${cards.length}`);
  }
  return { sets, cards };
}

async function collectYgo(maxSets, maxCards) {
  const setsData = await fetchJson('https://db.ygoprodeck.com/api/v7/cardsets.php');
  const sets = (setsData || []).slice(0, maxSets).map((s) => ({ code: s.set_code, name: s.set_name, releaseDate: s.tcg_date, logoUrl: s.set_image }));
  const perLocaleLimit = Number.isFinite(maxCards) && maxCards > 0 ? maxCards : Number.MAX_SAFE_INTEGER;

  const cards = [];
  console.log(`[Yu-Gi-Oh!] sets discovered: ${sets.length}`);
  for (let i = 0; i < sets.length; i += 1) {
    const set = sets[i];
    console.log(`[Yu-Gi-Oh!] (${i + 1}/${sets.length}) ${set.code || set.name}`);
    try {
      const baseData = await fetchJson(`https://db.ygoprodeck.com/api/v7/cardinfo.php?cardset=${encodeURIComponent(set.name)}`);
      const baseCards = (baseData.data || []).slice(0, perLocaleLimit);
      for (const c of baseCards) {
        const printing = (Array.isArray(c.card_sets) ? c.card_sets.find((p) => p.set_name === set.name) : null) || (c.card_sets || [])[0] || {};
        cards.push(normalizeCard({
          id: String(c.id),
          name: c.name,
          set: printing.set_name,
          setCode: printing.set_code,
          imageUrl: c.card_images?.[0]?.image_url || c.card_images?.[0]?.image_url_small || '',
          type: c.type,
          rarity: printing.set_rarity,
          number: printing.set_code,
          desc: c.desc,
        }, 'Yu-Gi-Oh!', 'ygoprodeck', 'EN', { setCode: set.code, setName: set.name, setLogo: set.logoUrl, releaseDate: set.releaseDate }));
      }
      if (baseCards.length > 0) {
        console.log(`[Yu-Gi-Oh!] ${set.code || set.name} EN: +${baseCards.length}; running total ${cards.length}`);
      }
    } catch (err) {
      console.warn(`[Yu-Gi-Oh!] ${set.code || set.name} EN unavailable: ${err.message}`);
    }

    for (const localeConfig of YGO_LOCALES) {
      try {
        const data = await fetchJson(`https://db.ygoprodeck.com/api/v7/cardinfo.php?cardset=${encodeURIComponent(set.name)}&language=${encodeURIComponent(localeConfig.query)}`);
        const before = cards.length;
        const localeCards = (data.data || []).slice(0, perLocaleLimit);
        for (const c of localeCards) {
          const printing = (Array.isArray(c.card_sets) ? c.card_sets.find((p) => p.set_name === set.name) : null) || (c.card_sets || [])[0] || {};
          cards.push(normalizeCard({
            id: String(c.id),
            name: c.name,
            set: printing.set_name,
            setCode: printing.set_code,
            imageUrl: c.card_images?.[0]?.image_url || c.card_images?.[0]?.image_url_small || '',
            type: c.type,
            rarity: printing.set_rarity,
            number: printing.set_code,
            desc: c.desc,
          }, 'Yu-Gi-Oh!', 'ygoprodeck', localeConfig.language, { setCode: set.code, setName: set.name, setLogo: set.logoUrl, releaseDate: set.releaseDate }));
        }
        const added = cards.length - before;
        if (added > 0) {
          console.log(`[Yu-Gi-Oh!] ${set.code || set.name} ${localeConfig.language}: +${added}; running total ${cards.length}`);
        }
      } catch (err) {
        console.warn(`[Yu-Gi-Oh!] ${set.code || set.name} ${localeConfig.language} unavailable: ${err.message}`);
      }
    }
  }
  return { sets, cards };
}

async function collectLorcana(maxSets, maxCards) {
  const setsData = await fetchJson('https://api.lorcana-api.com/bulk/sets');
  const sets = (setsData || []).slice(0, maxSets).map((s) => ({ code: String(s.Set_ID || s.set_id || s.set_num || ''), name: s.Name, releaseDate: s.Release_Date, logo: s.Logo }));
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
        id: String(c.Set_Num || c.id || ''),
        Name: c.Name,
        Set_Name: c.Set_Name,
        Set_ID: c.Set_ID,
        Image: c.Image,
        Type: c.Type,
        Rarity: c.Rarity,
        description: c.Text || c.text,
      }, 'Lorcana', 'lorcana-api', 'EN', { setCode: set.code, setName: set.name, setLogo: set.logo, releaseDate: set.releaseDate }));
      setCount += 1;
    }
    const added = cards.length - before;
    console.log(`[Lorcana] Added ${added} cards from ${setCode || set.name}; running total ${cards.length}`);
  }

  return { sets, cards };
}

async function collectOnePiece(maxSets, maxCards, config = {}) {
  const setsData = await fetchJson('https://optcgapi.com/api/allSets');
  const setList = Array.isArray(setsData) ? setsData : (setsData.data || []);
  const perSetLimit = Number.isFinite(maxCards) && maxCards > 0 ? maxCards : Number.MAX_SAFE_INTEGER;
  const setFetchConcurrency = getConcurrency(config.setFetchConcurrency, 4);
  const sets = setList.slice(0, maxSets).map((s) => ({
    code: firstNonEmpty(s.set_id, s.setId, s.id),
    name: firstNonEmpty(s.name, s.setName, s.set_name),
    releaseDate: firstNonEmpty(
      getOnePieceReleaseDate({
        setCode: firstNonEmpty(s.set_id, s.setId, s.id),
        setName: firstNonEmpty(s.name, s.setName, s.set_name),
      }),
      s.release_date,
      s.releaseDate
    ),
  }));

  const cards = [];
  console.log(`[One Piece] sets discovered: ${sets.length}`);

  async function fetchOnePieceSetCards(setCode) {
    const compactCode = String(setCode || '').replace(/[^A-Za-z0-9]/g, '');
    const possibleCodes = [...new Set([String(setCode || ''), compactCode].filter(Boolean))];
    const urls = [];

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
        const list = Array.isArray(data) ? data : (data.data || []);
        if (list.length) return { list, url };
      } catch {
        // Try the next fallback URL.
      }
    }

    return { list: [], url: '' };
  }

  await processWithConcurrency(sets.map((set, index) => ({ set, index })), setFetchConcurrency, async ({ set, index }) => {
    const setLabel = firstNonEmpty(set.code, set.name, `set-${index + 1}`);
    const resolvedSetReleaseDate = firstNonEmpty(
      getOnePieceReleaseDate({ setCode: set.code, setName: set.name }),
      set.releaseDate
    );
    console.log(`[One Piece] (${index + 1}/${sets.length}) ${setLabel}`);

    const { list: cardList, url } = await fetchOnePieceSetCards(set.code);
    if (!cardList.length) {
      console.warn(`[One Piece] No cards returned for ${setLabel}`);
      return;
    }

    const rawSetCards = cardList.slice(0, perSetLimit);
    const setCards = dedupeOnePieceProviderRows(rawSetCards, set.code);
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
        }, 'One Piece', 'optcgapi', c.language || c.lang || 'EN', {
          setCode: set.code,
          setName: set.name,
          releaseDate: resolvedSetReleaseDate,
        }));
      }
    }

    console.log(`[One Piece] Added ${setCards.length} cards from ${setLabel}${url ? ` via ${url}` : ''}; running total ${cards.length}`);
  });
  return { sets, cards };
}

async function collectRiftbound(maxSets) {
  const setsData = await fetchJson('https://api.riftcodex.com/sets');
  const sets = (setsData.items || []).slice(0, maxSets).map((s) => ({ code: s.set_id, name: s.name, releaseDate: s.published_on }));

  const cards = [];
  console.log(`[Riftbound] sets discovered: ${sets.length}`);
  for (let i = 0; i < sets.length; i += 1) {
    const set = sets[i];
    console.log(`[Riftbound] (${i + 1}/${sets.length}) ${set.code || set.name}`);
    try {
      const data = await fetchJson(`https://api.riftcodex.com/cards?set_id=${encodeURIComponent(set.code)}`);
      const before = cards.length;
      for (const c of data.items || []) {
        cards.push(normalizeCard({
          id: c.id,
          name: c.name,
          set: c.set?.label,
          setCode: c.set?.set_id,
          imageUrl: c.media?.image_url,
          typeLine: c.classification?.type,
          rarity: c.classification?.rarity,
          collector_number: c.collector_number,
          description: c.text || c.rules_text || c.description,
          releaseDate: c.published_on,
        }, 'Riftbound', 'riftcodex', 'EN', { setCode: set.code, setName: set.name }));
      }
      const added = cards.length - before;
      console.log(`[Riftbound] Added ${added} cards from ${set.code || set.name}; running total ${cards.length}`);
    } catch (err) {
      console.warn(`[Riftbound] Skipping ${set.code || set.name}: ${err.message}`);
    }
  }
  return { sets, cards };
}

const GAME_COLLECTORS = {
  MTG: collectMtg,
  'Pokémon': collectPokemon,
  'Yu-Gi-Oh!': collectYgo,
  Lorcana: collectLorcana,
  'One Piece': collectOnePiece,
  Riftbound: collectRiftbound,
};

async function run() {
  const config = parseArgs(process.argv);
  const setCap = getCap(config.maxSetsPerGame);
  const cardCap = getCap(config.maxCardsPerSet);
  await ensureDir(config.outDir);

  const perGame = {};
  const cards = [];

  for (const game of config.games) {
    const collector = GAME_COLLECTORS[game];
    if (!collector) {
      console.warn(`Skipping unsupported game: ${game}`);
      continue;
    }

    console.log(`Collecting ${game}...`);
    const { sets, cards: gameCards } = await collector(setCap, cardCap, config);
    perGame[game] = {
      sets: sets.length,
      cards: gameCards.length,
      sources: [...new Set(gameCards.map((c) => c.source).filter(Boolean))],
    };
    cards.push(...gameCards);
  }

  const dedupMap = new Map();
  for (const card of cards) {
    const variantPart = String(card.artVariant || '').trim().toLowerCase();
    const key = `${card.game}|${card.cardId}|${String(card.language || 'EN').toUpperCase()}|${variantPart}`;
    if (!dedupMap.has(key)) dedupMap.set(key, card);
  }

  const allCards = Array.from(dedupMap.values()).filter((c) => c.name && c.imageUrl);
  const train = [];
  const val = [];
  const test = [];

  for (const card of allCards) {
    const split = pickSplit(`${card.game}|${card.cardId}`);
    if (split === 'train') train.push(card);
    else if (split === 'val') val.push(card);
    else test.push(card);
  }

  const columns = [
    'cardId', 'apiId', 'game', 'source', 'language', 'name', 'setName', 'setCode', 'number',
    'rarity', 'typeLine', 'description', 'imageUrl', 'releaseDate',
  ];

  await writeJsonl(path.join(config.outDir, 'all.jsonl'), allCards);
  await writeJsonl(path.join(config.outDir, 'train.jsonl'), train);
  await writeJsonl(path.join(config.outDir, 'val.jsonl'), val);
  await writeJsonl(path.join(config.outDir, 'test.jsonl'), test);

  await fs.writeFile(path.join(config.outDir, 'all.csv'), toCsv(allCards, columns), 'utf8');
  await fs.writeFile(path.join(config.outDir, 'train.csv'), toCsv(train, columns), 'utf8');
  await fs.writeFile(path.join(config.outDir, 'val.csv'), toCsv(val, columns), 'utf8');
  await fs.writeFile(path.join(config.outDir, 'test.csv'), toCsv(test, columns), 'utf8');

  const imageUrls = [...new Set(allCards.map((card) => card.imageUrl).filter(Boolean))];
  await fs.writeFile(path.join(config.outDir, 'image-urls.txt'), `${imageUrls.join('\n')}\n`, 'utf8');

  const manifest = {
    generatedAt: new Date().toISOString(),
    config,
    totals: {
      cardsRaw: cards.length,
      cardsDeduped: dedupMap.size,
      cardsWithImages: allCards.length,
      imageUrls: imageUrls.length,
    },
    splits: {
      train: train.length,
      val: val.length,
      test: test.length,
    },
    perGame,
  };

  await fs.writeFile(path.join(config.outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`Done. Exported ${allCards.length} cards to ${config.outDir}`);
}

module.exports = {
  DEFAULT_GAMES,
  DEFAULT_MAX_SETS_PER_GAME,
  DEFAULT_MAX_CARDS_PER_SET,
  GAME_COLLECTORS,
  parseArgs,
  normalizeCard,
  collectMtg,
  collectPokemon,
  collectYgo,
  collectLorcana,
  collectOnePiece,
  collectRiftbound,
  fetchJson,
  firstNonEmpty,
};

if (require.main === module) {
  run().catch((err) => {
    console.error('Public dataset pipeline failed:', err.message);
    process.exit(1);
  });
}
