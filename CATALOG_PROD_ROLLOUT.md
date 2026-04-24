# Catalog Migration Production Rollout

This runbook covers production rollout of catalog-backed reads after dev migration validation.

## Scope

- Search reads via route flag: `CATALOG_SEARCH_READS_ENABLED`
- Set and set-cards reads via route flag: `CATALOG_SET_READS_ENABLED`
- Data source: catalog collections in production catalog database

## Preconditions

1. Production catalog URI is configured:
- `MONGODB_URI_CATALOG`

2. Production app can connect to all required databases:
- Core DB
- Social DB
- Catalog DB

3. Migration scripts are available in the deployed build:
- `scripts/fetch-catalog-dev.js` (or prod equivalent wrapper)
- `scripts/verify-catalog-dev.js`
- `scripts/verify-search-catalog-dev.js`
- `scripts/verify-modal-grouping-dev.js`

4. Feature flags are present in runtime environment:
- `CATALOG_SEARCH_READS_ENABLED`
- `CATALOG_SET_READS_ENABLED`

## Rollout Phases

### Phase 0: Preflight

1. Snapshot/backup production databases.
2. Ensure app instances are healthy with catalog flags disabled:
- `CATALOG_SEARCH_READS_ENABLED=0`
- `CATALOG_SET_READS_ENABLED=0`
3. Confirm current baseline metrics:
- Search success rate
- Search latency p50/p95
- Error rate on `/api/search-card`
- Error rate on `/api/sets` and `/api/set-cards`

### Phase 1: Backfill Production Catalog

1. Run production catalog ingestion/backfill.
2. Execute verification script against production catalog URI.
3. Required pass criteria:
- No duplicate key groups for set/card/printing/variant keys
- No orphan printings
- No orphan variants
- Non-zero coverage for games: mtg, pokemon, yugioh, lorcana, onepiece, riftbound

### Phase 2: Canary Enable Set Reads

1. Enable only set reads:
- `CATALOG_SET_READS_ENABLED=1`
- `CATALOG_SEARCH_READS_ENABLED=0`
2. Deploy to canary instance(s) only.
3. Smoke test:
- Set list loads for each game
- Set card pages load and sort correctly
- Card details modal opens from set cards
4. Monitor for 30-60 minutes.

### Phase 3: Canary Enable Search Reads

1. Enable search reads on canary:
- `CATALOG_SEARCH_READS_ENABLED=1`
- Keep `CATALOG_SET_READS_ENABLED=1`
2. Smoke test:
- One Piece query returns cards with non-empty `printKey`
- MTG query returns catalog-style `oracleId`
- Modal sibling navigation works for cards with multiple variants
3. Monitor for 30-60 minutes:
- Search error rate
- Search latency
- Empty-result anomaly rate

### Phase 4: Gradual Rollout

1. Expand to 25% traffic.
2. Expand to 50% traffic.
3. Expand to 100% traffic.
4. At each step run smoke checks and monitor error/latency for at least 15 minutes.

### Phase 5: Post-Rollout Validation

1. Run catalog verification job.
2. Run search and modal regression scripts against production.
3. Confirm no sustained increase in:
- 5xx rate
- Search timeout rate
- User-reported missing variants

## Rollback Plan

If regressions occur, toggle reads back to legacy immediately:

- `CATALOG_SEARCH_READS_ENABLED=0`
- `CATALOG_SET_READS_ENABLED=0`

Then:

1. Redeploy/restart app nodes.
2. Confirm legacy search and set endpoints are healthy.
3. Capture failing queries and game labels from logs.
4. Re-run catalog verification and inspect missing keys/coverage.
5. Patch and re-run canary phases.

## Operational Checklist

- [ ] Backups completed
- [ ] Production backfill completed
- [ ] Verification pass (keys/integrity/coverage)
- [ ] Canary set reads pass
- [ ] Canary search reads pass
- [ ] Gradual rollout to 100%
- [ ] Post-rollout regressions pass
- [ ] Rollback drill documented

## Recommended Commands

```powershell
# Verify catalog integrity and coverage
npm run verify:catalog:dev -- --limit=20

# Verify search catalog behavior
npm run verify:search:catalog:dev

# Verify modal grouping from search payloads
npm run verify:modal:grouping:dev
```
