#!/usr/bin/env node
// scripts/validate-set-pairs.js
//
// Validates every EN set ID in lib/pokemonSetPairs.js by fetching its set page
// from TCGdex and asserting HTTP 200.
//
// JP set IDs in the map are *inputs* - they come from TCGdex card responses
// and are never used as direct API queries, so only the EN side needs to be
// verified here.
//
// Run with:
//   node scripts/validate-set-pairs.js
//
// Exit code 0 = all valid, 1 = at least one failure.

const { JP_TO_EN } = require("../lib/pokemonSetPairs");

const BASE = "https://api.tcgdex.net/v2";
const CONCURRENCY = 8;

async function checkEnSet(enSetId) {
  const url = `${BASE}/en/sets/${encodeURIComponent(enSetId)}`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    return { enSetId, url, ok: r.ok, status: r.status };
  } catch (err) {
    return { enSetId, url, ok: false, status: 0, error: err.message };
  }
}

async function runPool(items, concurrency, fn) {
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const item = items[idx++];
      results.push(await fn(item));
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

(async () => {
  // Collect all unique EN set IDs referenced in the map.
  const enSetIds = new Set();
  for (const enList of Object.values(JP_TO_EN)) {
    for (const en of enList) enSetIds.add(en);
  }

  const items = [...enSetIds];
  console.log(`[validate-set-pairs] checking ${items.length} EN sets (${CONCURRENCY} concurrent)…`);
  console.log(`[validate-set-pairs] JP set IDs are API inputs - not validated here (they come from TCGdex card responses)\n`);

  const results = await runPool(items, CONCURRENCY, checkEnSet);

  const ok      = results.filter((r) => r.ok).sort((a, b) => a.enSetId.localeCompare(b.enSetId));
  const failed  = results.filter((r) => !r.ok).sort((a, b) => a.enSetId.localeCompare(b.enSetId));

  if (failed.length) {
    console.error(`❌ ${failed.length} FAILURES:\n`);
    for (const f of failed) {
      console.error(`  ${f.enSetId.padEnd(14)} HTTP ${f.status}  ${f.url}${f.error ? "  (" + f.error + ")" : ""}`);
    }
    console.log();
  }

  if (ok.length) {
    console.log(`✓ ${ok.length} OK:  ${ok.map((r) => r.enSetId).join("  ")}`);
  }

  console.log(`\n[validate-set-pairs] ${ok.length}/${results.length} EN sets valid`);
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error("[validate-set-pairs] fatal:", err?.message || err);
  process.exit(1);
});

