// Per-request price source preference ("auto" | "cardmarket" | "tcgplayer").
// The client sends it in the X-Price-Source header; AsyncLocalStorage carries it to the
// price helpers so no function signature in the search/cards/valuation paths has to change.
const { AsyncLocalStorage } = require("node:async_hooks");

const VALID = ["auto", "cardmarket", "tcgplayer"];
const store = new AsyncLocalStorage();

function normalizePriceSource(value) {
  const v = String(value || "").trim().toLowerCase();
  return VALID.includes(v) ? v : "auto";
}

function priceSourceMiddleware(req, _res, next) {
  store.run({ source: normalizePriceSource(req.get("x-price-source")) }, next);
}

function currentPriceSource() {
  return store.getStore()?.source || "auto";
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

function readSource(name, payload) {
  const price = num(payload?.market ?? payload?.price ?? payload?.marketPrice);
  if (price === null) return null;
  return { price, currency: String(payload?.currency || "").toUpperCase(), source: String(name || "") };
}

// Picks one price for a catalog variant. A chosen source wins when the variant has it;
// otherwise it falls back to the variant's default price so cards never lose their price.
function pickVariantPrice(variant, preferred = currentPriceSource()) {
  if (!variant) return null;
  const sources = variant.price?.sources || {};
  const want = normalizePriceSource(preferred);

  if (want !== "auto") {
    for (const [name, payload] of Object.entries(sources)) {
      if (String(name).toLowerCase() !== want) continue;
      const hit = readSource(name, payload);
      if (hit && hit.currency) return hit;
    }
    // priceStatus names the source it came from; use it when it matches.
    const status = variant.priceStatus;
    if (status && String(status.source || "").toLowerCase() === want) {
      const price = num(status.market);
      if (price !== null && status.currency) return { price, currency: String(status.currency).toUpperCase(), source: want };
    }
  }

  const status = variant.priceStatus;
  const statusPrice = num(status?.market);
  if (statusPrice !== null && status?.currency) {
    return { price: statusPrice, currency: String(status.currency).toUpperCase(), source: String(status.source || "") };
  }
  for (const [name, payload] of Object.entries(sources)) {
    const hit = readSource(name, payload);
    if (hit && hit.currency) return hit;
  }
  return null;
}

module.exports = { VALID, normalizePriceSource, priceSourceMiddleware, currentPriceSource, pickVariantPrice };
