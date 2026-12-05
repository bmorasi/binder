"use strict";
// Matches one card read from a photo against the catalog.
//
// The old route ran every query against every game twice (a debug pass, then the real pass),
// one after another, which made multi-card scans slow enough to hit request timeouts. This runs
// the likeliest game first, in parallel, and only widens the search when that is not conclusive.

const { buildVisionQueries, scoreVisionCandidate, normalizeGameName } = require("./vision");

const ALL_GAMES = ["MTG", "Pokémon", "Lorcana", "Riftbound", "One Piece"];
const CONFIDENT = 0.85;
const MIN_KEPT = 0.25;
const MAX_MATCHES = 12;
const CONCURRENCY = 6;

// Each query plus a fallback without its last word (drops a trailing set code).
function expandQueries(extracted) {
  const out = [];
  const seen = new Set();
  const add = (q) => {
    const v = String(q || "").trim();
    if (!v || seen.has(v.toLowerCase())) return;
    seen.add(v.toLowerCase());
    out.push(v);
  };
  for (const q of buildVisionQueries(extracted)) {
    add(q);
    if (q.includes(" ")) add(q.split(" ").slice(0, -1).join(" "));
  }
  return out;
}

async function runLimited(tasks, limit) {
  const results = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

async function matchExtraction(extracted, { hintedGame = "", search, games = ALL_GAMES } = {}) {
  const queries = expandQueries(extracted);
  const preferred = normalizeGameName(extracted?.game) || normalizeGameName(hintedGame) || "";
  const ordered = preferred ? [preferred, ...games.filter((g) => g !== preferred)] : [...games];
  const merged = new Map();

  async function searchBatch(gameList) {
    const tasks = [];
    for (const q of queries) {
      for (const g of gameList) {
        tasks.push(async () => {
          try { return await search(q, g); } catch { return []; }
        });
      }
    }
    const batches = await runLimited(tasks, CONCURRENCY);
    for (const result of batches) {
      for (const card of result || []) {
        const score = scoreVisionCandidate(card, extracted);
        if (score.confidence < MIN_KEPT) continue;
        const key = String(card?.apiId || `${card?.name}-${card?.setCode}-${card?.game}`);
        const enriched = { ...card, ...score };
        const existing = merged.get(key);
        if (!existing || enriched.confidence > existing.confidence) merged.set(key, enriched);
      }
    }
  }

  const best = () => Math.max(0, ...[...merged.values()].map((c) => c.confidence));

  if (preferred) {
    await searchBatch([preferred]);
    if (best() < CONFIDENT) await searchBatch(ordered.slice(1));
  } else {
    await searchBatch(ordered);
  }

  const matches = [...merged.values()].sort((a, b) => b.confidence - a.confidence).slice(0, MAX_MATCHES);
  return {
    extracted,
    effectiveQueries: queries,
    matches,
    bestConfidence: matches[0]?.confidence || 0,
    bestConfidencePct: matches[0]?.confidencePct || 0,
  };
}

module.exports = { matchExtraction, expandQueries, ALL_GAMES };
