"use strict";
// Compact storage for catalog variant price history.
//
// Old entry (about 90 bytes of BSON):  { source, market, currency, recordedAt }
// New entry (about 30 bytes of BSON):  [epochSeconds, cents, pairCode]
//                                      [epochSeconds, cents, -1, "source|CUR"]  (unknown pair)
//
// Readers decode both shapes, so old and new entries can live in one array and
// the migration can run at any time. The API and the client still see objects.

// Append only. The array index is stored in the database, so never reorder.
const PAIRS = [
  "tcgplayer|USD",
  "cardmarket|EUR",
  "riftcodex|USD",
  "tcgplayer|EUR",
  "cardmarket|USD",
  "riftcodex|EUR",
];

function pairKey(source, currency) {
  return `${String(source || "").trim()}|${String(currency || "").trim().toUpperCase()}`;
}

function toDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function encodeEntry(entry) {
  if (Array.isArray(entry)) return entry; // already compact
  if (!entry || typeof entry !== "object") return null;
  const at = toDate(entry.recordedAt);
  const market = Number(entry.market);
  if (!at || !Number.isFinite(market) || market <= 0) return null;
  const cents = Math.round(market * 100);
  if (cents <= 0) return null;
  const sec = Math.floor(at.getTime() / 1000);
  const key = pairKey(entry.source, entry.currency);
  const code = PAIRS.indexOf(key);
  return code >= 0 ? [sec, cents, code] : [sec, cents, -1, key];
}

function decodeEntry(entry) {
  if (Array.isArray(entry)) {
    const [sec, cents, code, custom] = entry;
    if (!Number.isFinite(sec) || !Number.isFinite(cents)) return null;
    const key = code >= 0 ? PAIRS[code] : custom;
    if (!key) return null;
    const [source, currency] = String(key).split("|");
    return { source, market: cents / 100, currency, recordedAt: new Date(sec * 1000) };
  }
  if (entry && typeof entry === "object") return entry;
  return null;
}

function decodeHistory(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const entry of list) {
    const decoded = decodeEntry(entry);
    if (decoded) out.push(decoded);
  }
  return out;
}

// Convert any mix of old/new entries to compact, sorted, de-duplicated, capped at `limit`.
function compactHistory(list, limit = 30) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const enc = encodeEntry(raw);
    if (!enc) continue;
    const sig = enc.join("|");
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(enc);
  }
  out.sort((a, b) => a[0] - b[0]);
  return limit > 0 ? out.slice(-limit) : out;
}

module.exports = { PAIRS, encodeEntry, decodeEntry, decodeHistory, compactHistory };
