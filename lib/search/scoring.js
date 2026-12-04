// Text normalisation and relevance scoring for card search results.

const stripDiacritics = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "");

function normalizeScoreText(value = "") {
  return stripDiacritics(value).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

function compactScoreText(value = "") {
  return stripDiacritics(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function tokenSimilarity(a = "", b = "") {
  const na = normalizeScoreText(a);
  const nb = normalizeScoreText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.92;
  const sa = new Set(na.split(" ").filter(Boolean));
  const sb = new Set(nb.split(" ").filter(Boolean));
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const token of sa) if (sb.has(token)) inter += 1;
  return inter / Math.max(sa.size, sb.size);
}

function scoreSearchCardResult(card, query = "") {
  const q = String(query || "").trim();
  if (!q) return 0;
  const qNorm    = normalizeScoreText(q);
  const qCompact = compactScoreText(q);
  const cardName    = String(card?.name || "");
  const englishName = String(card?.englishName || "");
  const setName     = String(card?.set  || "");
  const setCode     = String(card?.setCode || "");
  const combined     = `${cardName} ${englishName} ${setName} ${setCode}`.trim();
  const combinedNorm = normalizeScoreText(combined);
  const combinedCompact = compactScoreText(combined);

  let score = 0;
  score = Math.max(score, tokenSimilarity(cardName, q) * 1.0);
  if (englishName) score = Math.max(score, tokenSimilarity(englishName, q) * 1.0);
  score = Math.max(score, tokenSimilarity(setName, q) * 0.92);
  score = Math.max(score, tokenSimilarity(combined, q) * 1.08);
  if (combinedNorm.includes(qNorm)) score += 0.18;
  if (normalizeScoreText(cardName).startsWith(qNorm)) score += 0.12;
  if (englishName && normalizeScoreText(englishName).startsWith(qNorm)) score += 0.12;

  const qTokens = qNorm.split(" ").filter(Boolean);
  if (qTokens.length) {
    const overlap = qTokens.filter(t => combinedNorm.includes(t)).length;
    score += (overlap / qTokens.length) * 0.25;
    const compactTokens = qTokens.map(t => compactScoreText(t)).filter(Boolean);
    if (compactTokens.length) {
      const compactOverlap = compactTokens.filter(t => combinedCompact.includes(t)).length;
      score += (compactOverlap / compactTokens.length) * 0.2;
    }
  }
  if (qCompact && combinedCompact.includes(qCompact)) score += 0.14;
  return score;
}

function isStrongSearchCardMatch(card, query = "", score = 0) {
  const qNorm = normalizeScoreText(query);
  const qCompact = compactScoreText(query);
  if (!qNorm) return false;
  const nameNorm = normalizeScoreText(card?.name || "");
  const englishNameNorm = normalizeScoreText(card?.englishName || "");
  const setNorm  = normalizeScoreText(card?.set  || "");
  const setCodeNorm = normalizeScoreText(card?.setCode || "");
  const combinedNorm = `${nameNorm} ${englishNameNorm} ${setNorm} ${setCodeNorm}`.trim();
  const combinedCompact = compactScoreText(`${card?.name || ""} ${card?.englishName || ""} ${card?.set || ""} ${card?.setCode || ""}`);
  if (nameNorm.includes(qNorm) || englishNameNorm.includes(qNorm) || setNorm.includes(qNorm) || setCodeNorm === qNorm || (qCompact && combinedCompact.includes(qCompact))) return true;
  const tokens = qNorm.split(" ").filter(t => t.length >= 2);
  const nameOverlap = tokens.filter(t => nameNorm.includes(t) || englishNameNorm.includes(t)).length;
  const combinedOverlap = tokens.filter(t => combinedNorm.includes(t)).length;
  const compactTokens = tokens.map(t => compactScoreText(t)).filter(Boolean);
  const compactOverlap = compactTokens.filter(t => combinedCompact.includes(t)).length;
  if (tokens.length >= 2) {
    if (nameOverlap === 0) return false;
    if ((combinedOverlap >= 2 || compactOverlap >= 2) && score >= 0.28) return true;
    return score >= 0.68 && nameOverlap >= 1;
  }
  if (tokens.length === 1 && combinedOverlap >= 1 && score >= 0.42) return true;
  return score >= 0.55;
}

module.exports = { normalizeScoreText, compactScoreText, scoreSearchCardResult, isStrongSearchCardMatch };
