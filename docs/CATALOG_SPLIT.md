# Splitting the catalog per game

Goal: keep every database inside the free Atlas size limit by giving big games their own database.

## What exists now

- `lib/catalogStore.js` returns the catalog models for a game. With no configuration every game
  uses the shared catalog (`MONGODB_URI_CATALOG`), so nothing changes.
- `routes/cards.js` and `routes/valuation.js` already ask for models by game.
- `scripts/split-catalog-game.js` copies one game's catalog to another database.

## Status

Code is ready for a first game to move: `routes/search.js`, `routes/cards.js` and `routes/valuation.js`
read through `getCatalogModels(game)`, and `sync-catalog.js`, `sync-prices.js` and `match-cardmarket.js`
resolve each game's database with `lib/catalogUri.js` (explicit `--uri`, then
`MONGODB_URI_CATALOG_<GAME>`, then the shared URI). Per-game URIs are ignored unless
`CATALOG_PER_GAME=1`, so setting one early cannot point reads at an empty database.

Not yet per game: `compact-*`, `storage-report`, `drop-redundant-indexes` and the GitHub
workflow secrets (each game's URI must be added as `MONGODB_URI_CATALOG_<GAME>`). Not tested against
a real second database yet; try with a free cluster and Pokémon or Magic first.

## Procedure

1. Create a free Atlas cluster for the game and get its URI.
2. Dry run: `node scripts/split-catalog-game.js --game=pokemon --target-uri=<uri> --prod`
3. Copy: add `--copy`. It upserts by key and verifies counts; safe to repeat.
4. On the host set `MONGODB_URI_CATALOG_POKEMON=<uri>` and `CATALOG_PER_GAME=1`, redeploy, check search.
5. Free the shared database: rerun with `--copy --delete-source`.
