// Reads card photos with the Anthropic vision API and turns them into search queries.

const ANTHROPIC_MODEL   = process.env.ANTHROPIC_SCAN_MODEL || "claude-haiku-4-5";
const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const VISION_PROMPT = [
  "You are an expert trading card identifier.",
  "The image may contain one or more trading card game cards.",
  "IMPORTANT: Identify the set code VERY carefully. Set codes appear as small text, often as 'OP06-118', 'ST04-003', 'PH-001', etc. They are always printed in Latin characters and are case‑sensitive.",
  "If you are unsure of the set code, leave it empty – never guess.",
  "Cards may be in ANY language, but the set code is always in Latin letters.",
  "",
  "Return ONLY a valid JSON array (no prose, no markdown fences).",
  "Each element must be an object with the shape:",
  '{"name":"<card name in English if known, else as printed>","code":"<set code like OP01-001 or empty string>","game":"<One Piece|MTG|Pokémon|Lorcana|Riftbound|Other>","language":"<EN|JP|KO|ZH|FR|DE|ES|IT|PT|Other>","confidence":"<high|medium|low>"}',
].join("\n");

function detectImageMediaType(buffer, fallback) {
  if (!buffer || buffer.length < 4) return fallback || "image/jpeg";
  const [b0, b1, b2, b3] = [buffer[0], buffer[1], buffer[2], buffer[3]];
  if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) return "image/png";
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) return "image/jpeg";
  if (b0 === 0x47 && b1 === 0x49 && b2 === 0x46) return "image/gif";
  if (buffer.length >= 12 && buffer.slice(0, 4).toString() === "RIFF" && buffer.slice(8, 12).toString() === "WEBP") return "image/webp";
  const mt = String(fallback || "").toLowerCase();
  if (mt.startsWith("image/")) return mt;
  return "image/jpeg";
}

function parseVisionExtractions(text) {
  if (!text) return [];
  let trimmed = String(text).trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  const arrayStart = trimmed.indexOf("[");
  const arrayEnd   = trimmed.lastIndexOf("]");
  if (arrayStart !== -1 && arrayEnd > arrayStart) {
    try {
      const arr = JSON.parse(trimmed.slice(arrayStart, arrayEnd + 1));
      if (Array.isArray(arr)) return arr.map(normalizeExtraction).filter(Boolean);
    } catch {}
  }
  const recovered = [];
  const re = /\{[^{}]*\}/g;
  let match;
  while ((match = re.exec(trimmed))) {
    try {
      const norm = normalizeExtraction(JSON.parse(match[0]));
      if (norm) recovered.push(norm);
    } catch {}
  }
  return recovered;
}

function normalizeExtraction(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim();
  const code = String(raw.code || raw.setCode || "").trim();
  if (!name && !code) return null;
  return {
    name, code,
    game:       String(raw.game       || "").trim(),
    language:   String(raw.language   || "").trim().toUpperCase(),
    confidence: String(raw.confidence || "").trim().toLowerCase(),
  };
}

function normalizeGameName(value) {
  const g = String(value || "").trim().toLowerCase();
  if (!g) return "";
  if (g.includes("one piece") || g === "optcg") return "One Piece";
  if (g.includes("pokemon") || g.includes("pokémon")) return "Pokémon";
  if (g.includes("magic") || g === "mtg") return "MTG";
  if (g.includes("lorcana")) return "Lorcana";
  if (g.includes("riftbound")) return "Riftbound";
  return "";
}

function buildVisionQueries(extracted) {
  const queries = [];
  const seen = new Set();
  const push = (q) => {
    const v = String(q || "").trim();
    if (!v) return;
    const key = v.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queries.push(v);
  };
  if (extracted?.code) push(extracted.code);
  if (extracted?.name) push(extracted.name);
  if (extracted?.name && extracted?.code) push(`${extracted.name} ${extracted.code}`);
  return queries;
}

function scoreVisionCandidate(card, extracted) {
  const cardName = String(card?.name || "").toLowerCase();
  const exName   = String(extracted?.name || "").toLowerCase();
  const exCode   = String(extracted?.code || "").toLowerCase();

  // All possible fields that could contain a card code
  const codeCandidates = [
    String(card?.apiId || ""),
    String(card?.setCode || ""),
    String(card?.number || ""),
    String(card?.collectorNumber || ""),
    String(card?.appearanceSetCode || ""),
    String(card?.originSetCode || ""),
    String(card?.cardId || ""),
  ]
    .filter(Boolean)
    .map((v) => v.toLowerCase());

  let score = 0;

  // ── Card‑code bonus ─────────────────────────────────────────────
  if (exCode) {
    const cleanExCode = exCode.replace(/[^a-z0-9]/g, "");
    for (const candidate of codeCandidates) {
      const cleanCandidate = candidate.replace(/[^a-z0-9]/g, "");
      if (candidate.includes(exCode) || cleanCandidate.includes(cleanExCode)) {
        score += 0.65;
        break;
      }
    }
  }

  // ── Collector-number bonus (e.g. "123" from 123/191), used by the OCR path ──
  const exNumber = String(extracted?.number || "").replace(/^0+/, "");
  if (exNumber) {
    const cardNumbers = [card?.number, card?.collectorNumber, card?.localId]
      .map((v) => String(v || "").split("/")[0].replace(/^0+/, ""))
      .filter(Boolean);
    if (cardNumbers.includes(exNumber)) score += 0.25;
  }

  // ── Name bonus ───────────────────────────────────────────────────
  if (exName) {
    if (cardName === exName) {
      score += 0.45;
    } else if (cardName.includes(exName)) {
      score += 0.3;
    } else {
      const tokens = exName.split(/\s+/).filter(Boolean);
      const hits = tokens.filter((t) => cardName.includes(t)).length;
      if (tokens.length) score += 0.25 * (hits / tokens.length);
    }
  }

  // ── Game preference ──────────────────────────────────────────────
  const preferredGame = normalizeGameName(extracted?.game);
  if (preferredGame && card?.game === preferredGame) score += 0.1;

  score = Math.max(0, Math.min(0.99, score));
  return { confidence: score, confidencePct: Math.round(score * 100) };
}

async function extractCardsWithAnthropic({ apiKey, base64Image, mediaType, hintedGame }) {
  const hintLine = hintedGame ? `\nHint: the user expects the game "${hintedGame}" - use this only as a tiebreaker.` : "";
  const payload = {
    model: ANTHROPIC_MODEL,
    max_tokens: 4096,
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: mediaType, data: base64Image } },
        { type: "text", text: VISION_PROMPT + hintLine },
      ],
    }],
  };
  const res = await fetch(ANTHROPIC_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45000),
  }).catch((err) => {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") throw new Error("The card reader took too long. Please try again.");
    throw err;
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 429) throw new Error("Scanner is temporarily rate-limited. Please wait a moment and try again.");
    if (res.status === 401 || res.status === 403) throw new Error("Anthropic API key is invalid or expired. Please update ANTHROPIC_API_KEY in .env.");
    throw new Error(`Anthropic API ${res.status}: ${body.slice(0, 300)}`);
  }
  const data = await res.json();
  const text = data?.content?.filter(b => b.type === "text").map(b => b.text).join("\n") || "";
  return parseVisionExtractions(text);
}

module.exports = { detectImageMediaType, normalizeGameName, buildVisionQueries, scoreVisionCandidate, extractCardsWithAnthropic };
