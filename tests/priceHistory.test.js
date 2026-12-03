"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { encodeEntry, decodeEntry, decodeHistory, compactHistory } = require("../lib/priceHistory");

const old = (market, day, source = "tcgplayer", currency = "USD") =>
  ({ source, market, currency, recordedAt: new Date(Date.UTC(2026, 0, day, 5)) });

test("round trip keeps source, currency, price (to the cent) and time (to the second)", () => {
  const e = old(12.34, 3);
  const d = decodeEntry(encodeEntry(e));
  assert.equal(d.source, "tcgplayer");
  assert.equal(d.currency, "USD");
  assert.equal(d.market, 12.34);
  assert.equal(d.recordedAt.getTime(), e.recordedAt.getTime());
});

test("unknown source/currency pairs survive via the fallback slot", () => {
  const d = decodeEntry(encodeEntry(old(1.5, 4, "newsource", "gbp")));
  assert.equal(d.source, "newsource");
  assert.equal(d.currency, "GBP");
});

test("decodeHistory reads mixed legacy and compact entries, skipping junk", () => {
  const list = [old(1, 1), encodeEntry(old(2, 2)), null, "x", [1]];
  const out = decodeHistory(list);
  assert.deepEqual(out.map((e) => e.market), [1, 2]);
});

test("compactHistory sorts, de-duplicates and caps to the newest entries", () => {
  const list = [old(5, 5), old(1, 1), old(1, 1), old(3, 3), old(4, 4), old(2, 2)];
  const out = compactHistory(list, 3);
  assert.equal(out.length, 3);
  assert.deepEqual(decodeHistory(out).map((e) => e.market), [3, 4, 5]);
});

test("invalid prices are dropped", () => {
  assert.equal(encodeEntry(old(0, 1)), null);
  assert.equal(encodeEntry(old(-3, 1)), null);
  assert.equal(encodeEntry({ market: 5, recordedAt: "nope" }), null);
});

test("compact entries are much smaller than legacy objects", () => {
  const { BSON } = require("mongodb");
  const legacy = BSON.calculateObjectSize({ v: Array.from({ length: 30 }, (_, i) => old(10 + i, (i % 28) + 1, "cardmarket", "EUR")) });
  const compact = BSON.calculateObjectSize({ v: compactHistory(Array.from({ length: 30 }, (_, i) => old(10 + i, (i % 28) + 1, "cardmarket", "EUR")), 30) });
  assert.ok(compact < legacy / 2.5, `compact ${compact} vs legacy ${legacy}`);
});
