# Splitting the catalog per game

Goal: keep every database inside the free Atlas size limit by giving big games their own database.

## What exists now

- `lib/catalogStore.js` returns the catalog models for a game. With no configuration every game
  uses the shared catalog (`MONGODB_URI_CATALOG`), so nothing changes.
- `routes/cards.js` and `routes/valuation.js` already ask for models by game.
- `scripts/split-catalog-game.js` copies one game's catalog to another database.

## What is still missing before a game can really move

`routes/search.js` (about 30 queries) still imports the catalog models directly, so it only reads
the shared database. Each query there needs `const { CatalogPrinting, ... } = getCatalogModels(gameKey)`;
cross-game queries must use `getAllCatalogModels()` and merge. Also `scripts/sync-catalog.js`,
`scripts/sync-prices.js` and `scripts/match-cardmarket.js` take one `--prod` URI and need a
per-game target. Because of this, the per-game URIs are ignored unless `CATALOG_PER_GAME=1`.

## Procedure once search.js is migrated

1. Create a free Atlas cluster for the game and get its URI.
2. Dry run: `node scripts/split-catalog-game.js --game=pokemon --target-uri=<uri> --prod`
3. Copy: add `--copy`. It upserts by key and verifies counts; safe to repeat.
4. On the host set `MONGODB_URI_CATALOG_POKEMON=<uri>` and `CATALOG_PER_GAME=1`, redeploy, check search.
5. Free the shared database: rerun with `--copy --delete-source`.
