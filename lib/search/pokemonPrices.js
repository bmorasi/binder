// Live Pokémon prices from TCGdex (Cardmarket and TCGplayer), used when the catalog has none yet.

const { firstNumber } = require("./numbers");

async function loadPokemonProviderPriceSources({ apiId = "", language = "EN" } = {}) {
  const baseId = String(apiId || "").split("@")[0].split("|")[0].trim();
  if (!baseId) return null;

  const locale = getTcgdexLocale(language || "EN");
  const locales = Array.from(new Set([locale, "en"]));
  let payload = null;

  for (const loc of locales) {
    try {
      const response = await fetch(`https://api.tcgdex.net/v2/${loc}/cards/${encodeURIComponent(baseId)}`);
      if (!response.ok) continue;
      payload = await response.json();
      if (payload) break;
    } catch {}
  }

  if (!payload) return null;

  const cardmarket = payload?.pricing?.cardmarket || {};
  const tcgplayer = payload?.pricing?.tcgplayer || {};
  const response = { sources: [] };

  const cardmarketPayload = {};
  const cmAvg30 = firstNumber(cardmarket.avg30);
  const cmAvg7 = firstNumber(cardmarket.avg7);
  const cmAvg1 = firstNumber(cardmarket.avg1);
  const cmTrend = firstNumber(cardmarket.trend);
  const cmLow = firstNumber(cardmarket.low);
  const cmAvg = firstNumber(cardmarket.avg);
  if (cmAvg30 !== null) cardmarketPayload.avg30 = cmAvg30;
  if (cmAvg7 !== null) cardmarketPayload.avg7 = cmAvg7;
  if (cmAvg1 !== null) cardmarketPayload.avg1 = cmAvg1;
  if (cmTrend !== null) cardmarketPayload.trend = cmTrend;
  if (cmLow !== null) cardmarketPayload.low = cmLow;
  if (cmAvg !== null) cardmarketPayload.avg = cmAvg;
  if (!Object.keys(cardmarketPayload).length) {
    const market = firstNumber(cmAvg7, cmAvg1, cmTrend, cmAvg30, cmAvg, cmLow);
    if (market !== null) cardmarketPayload.market = market;
  }

  if (Object.keys(cardmarketPayload).length) {
    response.sources.push("cardmarket");
    response.cardmarket = {
      variants: { normal: cardmarketPayload },
      currency: "EUR",
      updatedAt: cardmarket.updated || null,
      source: "cardmarket",
    };
  }

  const tcgMarket = firstNumber(
    tcgplayer.normal?.marketPrice,
    tcgplayer.holofoil?.marketPrice,
    tcgplayer["reverse-holofoil"]?.marketPrice
  );
  if (tcgMarket !== null) {
    response.sources.push("tcgplayer");
    response.tcgplayer = {
      variants: {
        normal: {
          market: tcgMarket,
          low: firstNumber(tcgplayer.normal?.lowPrice, tcgplayer.holofoil?.lowPrice),
          mid: firstNumber(tcgplayer.normal?.midPrice, tcgplayer.holofoil?.midPrice),
          high: firstNumber(tcgplayer.normal?.highPrice, tcgplayer.holofoil?.highPrice),
        },
      },
      currency: "USD",
      updatedAt: payload.updated || null,
      source: "tcgplayer",
    };
  }

  return response.sources.length ? response : null;
}

const getTcgdexLocale = (value) => {
  const n = String(value || "EN").toUpperCase();
  if (n === "JP") return "ja";
  if (n === "KO") return "ko";
  if (n === "ZH") return "zh-tw";
  if (n === "FR") return "fr";
  if (n === "DE") return "de";
  if (n === "IT") return "it";
  if (n === "ES") return "es";
  if (n === "PT") return "pt";
  return "en";
};

module.exports = { loadPokemonProviderPriceSources, getTcgdexLocale };
