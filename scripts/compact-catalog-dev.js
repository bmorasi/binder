#!/usr/bin/env node

// One-time / periodic storage compaction for catalog collections.
// - Trims long variant price history arrays.
// - Unsets legacy placeholder empty objects that waste document space.
//
// Usage examples:
//   node scripts/compact-catalog-dev.js --games="onepiece" --price-history-limit=30 --dry-run
//   node scripts/compact-catalog-dev.js --games="mtg,pokemon,onepiece,lorcana,riftbound" --price-history-limit=30
//   node scripts/compact-catalog-dev.js --prod --games="onepiece" --price-history-limit=14

require('dotenv').config();
const mongoose = require('mongoose');

const SUPPORTED_GAMES = ['mtg', 'pokemon', 'onepiece', 'lorcana', 'riftbound'];

function getHistoryLimit(value, fallback = 30) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.floor(n)) : fallback;
}

function normalizeGameKey(value) {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, '');

  if (normalized === 'onepiece') return 'onepiece';
  if (normalized === 'pokemon') return 'pokemon';
  return normalized;
}

function parseArgs(argv) {
  const isProd = argv.includes('--prod');
  const args = {
    dryRun: argv.includes('--dry-run') || argv.includes('--dryRun'),
    prod: isProd,
    games: [...SUPPORTED_GAMES],
    priceHistoryLimit: getHistoryLimit(process.env.npm_config_price_history_limit, 30),
    uri: String(process.env.npm_config_uri || '').trim()
      || (isProd ? '' : process.env.MONGODB_URI_DEV_CATALOG)
      || process.env.MONGODB_URI_CATALOG
      || '',
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--games=')) {
      args.games = arg
        .replace('--games=', '')
        .split(',')
        .map((v) => normalizeGameKey(v))
        .filter(Boolean);
    } else if (arg.startsWith('--price-history-limit=')) {
      args.priceHistoryLimit = getHistoryLimit(arg.replace('--price-history-limit=', ''), args.priceHistoryLimit);
    } else if (arg.startsWith('--uri=')) {
      args.uri = String(arg.replace('--uri=', '')).trim();
    }
  }

  args.games = Array.from(new Set(args.games.map(normalizeGameKey).filter(Boolean)));
  return args;
}

function hideSecret(uri) {
  return String(uri || '').replace(/:\/\/.*@/, '://***@');
}

async function runStep(collection, { label, filter, update }, dryRun) {
  const matched = await collection.countDocuments(filter);
  if (!matched) {
    console.log(`    ${label.padEnd(34)} matched=0 modified=0`);
    return { matched: 0, modified: 0 };
  }

  if (dryRun) {
    console.log(`    ${label.padEnd(34)} matched=${matched} modified=0 (dry-run)`);
    return { matched, modified: 0 };
  }

  const result = await collection.updateMany(filter, update);
  const modified = Number(result.modifiedCount || 0);
  console.log(`    ${label.padEnd(34)} matched=${matched} modified=${modified}`);
  return { matched, modified };
}

async function compactGame(db, game, config) {
  const variants = db.collection('catalog_variants');
  const printings = db.collection('catalog_printings');

  const historyPath = `priceHistory.${config.priceHistoryLimit}`;

  const steps = [
    {
      collection: variants,
      label: `trim priceHistory to ${config.priceHistoryLimit}`,
      filter: { game, [historyPath]: { $exists: true } },
      update: { $push: { priceHistory: { $each: [], $slice: -config.priceHistoryLimit } } },
    },
    {
      collection: variants,
      label: 'unset empty links',
      filter: { game, links: { $eq: {} } },
      update: { $unset: { links: '' } },
    },
    {
      collection: variants,
      label: 'unset empty imageOverride',
      filter: { game, imageOverride: { $eq: {} } },
      update: { $unset: { imageOverride: '' } },
    },
    {
      collection: variants,
      label: 'unset pending placeholder priceStatus',
      filter: { game, priceStatus: { $eq: { status: 'pending' } } },
      update: { $unset: { priceStatus: '' } },
    },
    {
      collection: variants,
      label: 'unset empty placeholder price',
      filter: { game, price: { $eq: { sources: {}, updatedAt: null } } },
      update: { $unset: { price: '' } },
    },
    {
      collection: printings,
      label: 'unset empty printing images',
      filter: { game, images: { $eq: {} } },
      update: { $unset: { images: '' } },
    },
  ];

  let matched = 0;
  let modified = 0;

  console.log(`\n  Game: ${game}`);
  for (const step of steps) {
    const stats = await runStep(step.collection, step, config.dryRun);
    matched += stats.matched;
    modified += stats.modified;
  }

  return { matched, modified };
}

async function run() {
  const config = parseArgs(process.argv);

  if (!config.uri) {
    console.error('\nError: no MongoDB URI. Set MONGODB_URI_DEV_CATALOG / MONGODB_URI_CATALOG or pass --uri=<uri>.\n');
    process.exit(1);
  }

  const selectedGames = config.games.filter((game) => SUPPORTED_GAMES.includes(game));
  const skippedGames = config.games.filter((game) => !SUPPORTED_GAMES.includes(game));

  if (!selectedGames.length) {
    console.error('\nError: no supported games selected.\n');
    process.exit(1);
  }

  if (skippedGames.length) {
    console.warn(`Skipping unsupported games: ${skippedGames.join(', ')}`);
  }

  console.log('\n── Compact Catalog Storage ──────────────────────────────');
  console.log('  Target      :', hideSecret(config.uri));
  console.log('  Games       :', selectedGames.join(', '));
  console.log('  History cap :', config.priceHistoryLimit);
  console.log('  Scope       :', config.prod ? 'PRODUCTION' : 'DEV');
  console.log('  Mode        :', config.dryRun ? 'dry-run' : 'write');
  console.log('─────────────────────────────────────────────────────────');

  const conn = await mongoose.createConnection(config.uri).asPromise();
  const db = conn.db;

  let totalMatched = 0;
  let totalModified = 0;

  try {
    for (const game of selectedGames) {
      const stats = await compactGame(db, game, config);
      totalMatched += stats.matched;
      totalModified += stats.modified;
    }
  } finally {
    await conn.close();
  }

  console.log('\n── Summary ──────────────────────────────────────────────');
  console.log(`  Total matched  : ${totalMatched}`);
  console.log(`  Total modified : ${totalModified}`);
  console.log('─────────────────────────────────────────────────────────\n');
}

run().catch((err) => {
  console.error('Fatal error:', err.message || err);
  process.exit(1);
});
