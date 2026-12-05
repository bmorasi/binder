"use strict";
// Turns raw OCR text from a card photo into what the catalog matcher needs: a set code
// (One Piece: OP06-118), a collector number (123/191), the likely game and name candidates.
// OCR is noisy, so everything here is tolerant and returns several candidates.

const OP_CODE = /\b(OP\d{2}|ST\d{2}|EB\d{2}|PRB\d{2}|P)\s*-\s*(\d{3})\b/i;
const NUMBER = /\b0*(\d{1,3})\s*\/\s*0*(\d{2,3})\b/;

const NOISE_LINE = /^(illus\.?|illustrator|©|tm\b|weakness|resistance|retreat|ability|attack|trigger|counter|cost|power|life|rule|evolves? from|basic|stage|trainer|energy|item|supporter|rare|common|uncommon)/i;

function guessGame(text, code) {
  if (code) return "One Piece";
  if (/illumineer|lorcana|©\s*disney|disney/i.test(text)) return "Lorcana";
  if (/pok[eé]mon|\bHP\s*\d{2,3}\b|\bstage\s*[12]\b|weakness|resistance/i.test(text)) return "Pokémon";
  if (/wizards of the coast|\b(creature|instant|sorcery|planeswalker|enchantment|artifact)\b/i.test(text)) return "MTG";
  return "";
}

function cleanName(line) {
  return String(line || "")
    .replace(/\bHP\s*\d+\b/gi, " ")
    .replace(/\b(basic|stage\s*[12]|mega|vmax|vstar)\b/gi, (m) => (/mega|vmax|vstar/i.test(m) ? m : " "))
    .replace(/[^\p{L}\p{N}' ,.:\-&]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\d.,:\-]+|[\s\d.,:\-]+$/g, "")
    .trim();
}

function nameCandidates(text) {
  const out = [];
  const seen = new Set();
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length < 3 || line.length > 60) continue;
    if (NOISE_LINE.test(line)) continue;
    const letters = (line.match(/\p{L}/gu) || []).length;
    if (letters < 3 || letters / line.length < 0.6) continue;
    const name = cleanName(line);
    if (name.length < 3) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= 3) break;
  }
  return out;
}

function parseOcrText(text) {
  const raw = String(text || "");
  const op = OP_CODE.exec(raw);
  const code = op ? `${op[1].toUpperCase()}-${op[2]}` : "";
  const num = NUMBER.exec(raw);
  return {
    code,
    number: num ? String(Number(num[1])) : "",
    game: guessGame(raw, code),
    names: nameCandidates(raw),
  };
}

module.exports = { parseOcrText, nameCandidates };
