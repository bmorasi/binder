// ─── TCGplayer API helpers ─────────────────────────────────────────────────────
// OAuth2 token management, category lookup, product search, and market pricing.

const TCGPLAYER_API_BASE             = "https://api.tcgplayer.com";
const TCGPLAYER_CATEGORY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;  // 6 hours
const TCGPLAYER_PRICE_CACHE_TTL_MS    = 10 * 60 * 1000;       // 10 minutes

let tcgplayerTokenCache    = { accessToken: "", expiresAt: 0 };
let tcgplayerCategoryCache = { categories: [], expiresAt: 0 };
const tcgplayerPriceCache  = new Map();

function normalizeTcgText(value = "") {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const TCGPLAYER_PRICE_CACHE_MAX = 300;

// LRU cache: JS Map preserves insertion order. On read, delete + re-insert to
// promote the entry to most-recently-used. On write overflow, evict the first
// (least-recently-used) key.
function getTcgplayerPriceCache(cacheKey) {
  const entry = tcgplayerPriceCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    tcgplayerPriceCache.delete(cacheKey);
    return null;
  }
  // Promote to MRU position.
  tcgplayerPriceCache.delete(cacheKey);
  tcgplayerPriceCache.set(cacheKey, entry);
  return entry.value;
}

function setTcgplayerPriceCache(cacheKey, value) {
  // Remove before re-inserting to guarantee MRU position.
  tcgplayerPriceCache.delete(cacheKey);
  tcgplayerPriceCache.set(cacheKey, {
    value,
    expiresAt: Date.now() + TCGPLAYER_PRICE_CACHE_TTL_MS,
  });
  // Evict LRU (first entry) when over capacity.
  if (tcgplayerPriceCache.size > TCGPLAYER_PRICE_CACHE_MAX) {
    const lruKey = tcgplayerPriceCache.keys().next().value;
    if (lruKey !== undefined) tcgplayerPriceCache.delete(lruKey);
  }
}

async function getTcgplayerToken() {
  if (tcgplayerTokenCache.accessToken && tcgplayerTokenCache.expiresAt > Date.now() + 5000) {
    return tcgplayerTokenCache.accessToken;
  }

  const publicKey  = String(process.env.TCGPLAYER_PUBLIC_KEY  || "").trim();
  const privateKey = String(process.env.TCGPLAYER_PRIVATE_KEY || "").trim();
  if (!publicKey || !privateKey) {
    throw new Error("TCGplayer API keys are not configured.");
  }

  const body = new URLSearchParams({
    grant_type:    "client_credentials",
    client_id:     publicKey,
    client_secret: privateKey,
  });

  const res = await fetch(`${TCGPLAYER_API_BASE}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`TCGplayer token request failed (${res.status}): ${text || res.statusText}`);
  }

  const data = await res.json();
  const accessToken = String(data?.access_token || "").trim();
  const expiresIn   = Math.max(30, Number(data?.expires_in) || 3600);
  if (!accessToken) throw new Error("TCGplayer token response missing access_token.");

  tcgplayerTokenCache = {
    accessToken,
    expiresAt: Date.now() + (expiresIn - 10) * 1000,
  };
  return accessToken;
}

async function getTcgplayerCategories(token) {
  if (tcgplayerCategoryCache.categories.length && tcgplayerCategoryCache.expiresAt > Date.now()) {
    return tcgplayerCategoryCache.categories;
  }

  const res = await fetch(`${TCGPLAYER_API_BASE}/catalog/categories?sortOrder=categoryId`, {
    headers: { Authorization: `bearer ${token}` },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`TCGplayer categories request failed (${res.status}): ${text || res.statusText}`);
  }

  const data = await res.json();
  const categories = Array.isArray(data?.results) ? data.results : [];
  tcgplayerCategoryCache = { categories, expiresAt: Date.now() + TCGPLAYER_CATEGORY_CACHE_TTL_MS };
  return categories;
}

function matchTcgplayerCategory(categories, game) {
  const gameKey = String(game || "MTG").trim();
  const aliases = {
    MTG: ["magic", "magic the gathering"],
    "Pokémon": ["pokemon"],
    Lorcana: ["lorcana"],
    "One Piece": ["one piece"],
    Riftbound: ["riftbound"],
  }[gameKey] || [normalizeTcgText(gameKey)];

  const normalizedAliases = aliases.map(normalizeTcgText).filter(Boolean);
  for (const category of categories || []) {
    const name = normalizeTcgText(category?.name || "");
    if (!name) continue;
    if (normalizedAliases.some((alias) => name.includes(alias) || alias.includes(name))) {
      return category;
    }
  }
  return null;
}

/** Rank products by name similarity to the search query and return the top N. */
function rankTcgplayerProducts(products, normalizedQuery, topN = 6) {
  return [...products]
    .sort((a, b) => {
      const aName  = normalizeTcgText(a?.name || "");
      const bName  = normalizeTcgText(b?.name || "");
      const aExact = aName === normalizedQuery ? 2 : aName.includes(normalizedQuery) ? 1 : 0;
      const bExact = bName === normalizedQuery ? 2 : bName.includes(normalizedQuery) ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return Number(a?.productId || 0) - Number(b?.productId || 0);
    })
    .slice(0, topN);
}

/**
 * Given ranked products and a pricing map, return the first product that has a
 * valid market price together with its best-priced pricing row.
 */
function selectBestPricedProduct(topProducts, pricingByProduct) {
  for (const product of topProducts) {
    const rows = pricingByProduct.get(Number(product.productId)) || [];
    const best = rows
      .map((row) => ({
        row,
        price: Number(row?.marketPrice ?? row?.midPrice ?? row?.lowPrice ?? 0),
      }))
      .filter((item) => Number.isFinite(item.price) && item.price > 0)
      .sort((a, b) => b.price - a.price)[0];
    if (best) return { product, priceEntry: best };
  }
  return null;
}

async function findTcgplayerMarketPrice({ q = "", game = "MTG", setCode = "", number = "" }) {
  const searchText = String(q || "").trim();
  if (!searchText) throw new Error("Missing query text.");

  const cacheKey = `${normalizeTcgText(searchText)}|${String(game)}|${String(setCode)}|${String(number)}`;
  const cached = getTcgplayerPriceCache(cacheKey);
  if (cached) return cached;

  const token      = await getTcgplayerToken();
  const categories = await getTcgplayerCategories(token);
  const category   = matchTcgplayerCategory(categories, game);
  if (!category?.categoryId) {
    throw new Error(`TCGplayer category not found for game ${game}.`);
  }

  const productRes = await fetch(
    `${TCGPLAYER_API_BASE}/catalog/products?categoryId=${encodeURIComponent(String(category.categoryId))}&productName=${encodeURIComponent(searchText)}&limit=12&offset=0&getExtendedFields=true`,
    { headers: { Authorization: `bearer ${token}` } }
  );
  if (!productRes.ok) {
    const text = await productRes.text().catch(() => "");
    throw new Error(`TCGplayer product search failed (${productRes.status}): ${text || productRes.statusText}`);
  }

  const productData = await productRes.json();
  const products    = Array.isArray(productData?.results) ? productData.results : [];
  if (!products.length) throw new Error("No TCGplayer products matched this card.");

  const normalizedQuery = normalizeTcgText(searchText);
  const topProducts = rankTcgplayerProducts(products, normalizedQuery);

  const pricingIds = topProducts.map((p) => p?.productId).filter(Boolean).join(",");
  if (!pricingIds) throw new Error("No TCGplayer product IDs available for pricing.");

  const pricingRes = await fetch(`${TCGPLAYER_API_BASE}/pricing/product/${encodeURIComponent(pricingIds)}`, {
    headers: { Authorization: `bearer ${token}` },
  });
  if (!pricingRes.ok) {
    const text = await pricingRes.text().catch(() => "");
    throw new Error(`TCGplayer pricing failed (${pricingRes.status}): ${text || pricingRes.statusText}`);
  }

  const pricingData    = await pricingRes.json();
  const pricingRows    = Array.isArray(pricingData?.results) ? pricingData.results : [];
  const pricingByProduct = new Map();
  for (const row of pricingRows) {
    const productId = Number(row?.productId || 0);
    if (!productId) continue;
    if (!pricingByProduct.has(productId)) pricingByProduct.set(productId, []);
    pricingByProduct.get(productId).push(row);
  }

  const match = selectBestPricedProduct(topProducts, pricingByProduct);
  if (!match) throw new Error("TCGplayer returned no market pricing for this card.");

  const { product: bestProduct, priceEntry: bestPrice } = match;
  const value = {
    success:     true,
    source:      "tcgplayer",
    currency:    "USD",
    marketPrice: Number(bestPrice.row?.marketPrice ?? bestPrice.price),
    midPrice:    Number(bestPrice.row?.midPrice  ?? 0) || null,
    lowPrice:    Number(bestPrice.row?.lowPrice  ?? 0) || null,
    productId:   Number(bestProduct.productId),
    productName: String(bestProduct.name || searchText),
    game:        String(game || "MTG"),
    categoryId:  Number(category.categoryId),
    categoryName:String(category.name || ""),
  };

  setTcgplayerPriceCache(cacheKey, value);
  return value;
}

module.exports = {
  normalizeTcgText,
  getTcgplayerToken,
  getTcgplayerCategories,
  matchTcgplayerCategory,
  findTcgplayerMarketPrice,
  getTcgplayerPriceCache,
  setTcgplayerPriceCache,
};
