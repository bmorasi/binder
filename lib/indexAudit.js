"use strict";
// Finds indexes that add nothing because another index on the same collection
// starts with exactly the same keys (a prefix), so queries use the bigger index.
// Conservative: unique, sparse, partial, TTL, collation, text and geo indexes
// are never reported, and _id is never touched.

function plainKeys(index) {
  const entries = Object.entries(index.key || {});
  return entries.every(([, dir]) => dir === 1 || dir === -1) ? entries : null;
}

function isPlain(index) {
  if (index.name === "_id_") return false;
  if (index.unique || index.sparse || index.partialFilterExpression || index.expireAfterSeconds !== undefined) return false;
  if (index.collation || index.weights || index.hidden) return false;
  return !!plainKeys(index);
}

// Returns [{ name, coveredBy }]
function findRedundantIndexes(indexes = []) {
  const out = [];
  for (const idx of indexes) {
    if (!isPlain(idx)) continue;
    const mine = plainKeys(idx);
    const cover = indexes.find((other) => {
      if (other.name === idx.name) return false;
      const theirs = Object.entries(other.key || {});
      if (theirs.length <= mine.length) return false; // must be strictly longer
      if (other.sparse || other.partialFilterExpression || other.collation) return false;
      return mine.every(([field, dir], i) => theirs[i] && theirs[i][0] === field && theirs[i][1] === dir);
    });
    if (cover) out.push({ name: idx.name, coveredBy: cover.name });
  }
  return out;
}

module.exports = { findRedundantIndexes };
