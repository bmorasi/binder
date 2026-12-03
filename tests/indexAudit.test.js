"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { findRedundantIndexes } = require("../lib/indexAudit");

const idx = (name, key, extra = {}) => ({ name, key, ...extra });

test("flags prefix indexes covered by a longer index", () => {
  const out = findRedundantIndexes([
    idx("_id_", { _id: 1 }),
    idx("game_1", { game: 1 }),
    idx("game_1_variantKey_1", { game: 1, variantKey: 1 }, { unique: true }),
    idx("printingKey_1", { printingKey: 1 }),
    idx("printingKey_1_language_1", { printingKey: 1, language: 1 }),
  ]);
  assert.deepEqual(out.map((r) => r.name).sort(), ["game_1", "printingKey_1"]);
});

test("never flags unique, ttl, text, _id, differing direction, or non-prefix indexes", () => {
  const out = findRedundantIndexes([
    idx("_id_", { _id: 1 }),
    idx("u", { a: 1 }, { unique: true }),
    idx("ttl", { b: 1 }, { expireAfterSeconds: 10 }),
    idx("txt", { c: "text" }),
    idx("desc", { d: -1 }),
    idx("not_prefix", { e: 1 }),
    idx("big", { a: 1, b: 1, c: 1, d: 1, f: 1, e: -1 }),
    idx("big2", { x: 1, e: 1 }),
    idx("big3", { d: 1, z: 1 }),
  ]);
  assert.deepEqual(out, []);
});
