// One Piece set and variant helpers used by catalog search.
const { normalizeOnePieceSetCode } = require("../onePieceSets");
const { escapeRegex } = require("./text");

function onePieceArtFamily(artVersion = "") {
  return String(artVersion || "")
    .toLowerCase()
    .replace(/-p\d+$/i, "");
}

function isOnePieceIndexedArt(artVersion = "") {
  return /-p\d+$/i.test(String(artVersion || ""));
}

function parseOnePieceSetCode(value = "") {
  const raw = String(value || "").trim().toUpperCase();
  const compact = raw.replace(/[^A-Z0-9-]/g, "");

  const opHybrid = compact.match(/^OP-?(\d{1,3})-?EB-?(\d{1,3})$/i);
  if (opHybrid) {
    return {
      kind: "op-eb",
      opNum: Number(opHybrid[1]),
      ebNum: Number(opHybrid[2]),
      raw,
      compact,
    };
  }

  const op = compact.match(/^OP-?(\d{1,3})$/i);
  if (op) {
    return {
      kind: "op",
      opNum: Number(op[1]),
      ebNum: null,
      raw,
      compact,
    };
  }

  const eb = compact.match(/^EB-?(\d{1,3})$/i);
  if (eb) {
    return {
      kind: "eb",
      opNum: null,
      ebNum: Number(eb[1]),
      raw,
      compact,
    };
  }

  return {
    kind: "other",
    opNum: null,
    ebNum: null,
    raw,
    compact,
  };
}

function sortOnePieceSets(sets = []) {
  const parsed = (sets || []).map((set, index) => {
    const code = String(set?.code || set?.id || "");
    return {
      set,
      index,
      parsedCode: parseOnePieceSetCode(code),
    };
  });

  const ebAnchorByNum = new Map();
  const ebFallbackAnchorByNum = new Map([
    [1, 7],
    [2, 11],
    [3, 14],
    [4, 14],
  ]);
  for (const item of parsed) {
    if (item.parsedCode.kind !== "op-eb") continue;
    const existing = ebAnchorByNum.get(item.parsedCode.ebNum);
    if (!Number.isFinite(existing) || item.parsedCode.opNum < existing) {
      ebAnchorByNum.set(item.parsedCode.ebNum, item.parsedCode.opNum);
    }
  }
  const kindRank = {
    op: 0,
    "op-eb": 1,
    eb: 2,
    other: 3,
  };

  parsed.sort((a, b) => {
    const pa = a.parsedCode;
    const pb = b.parsedCode;

    const anchorA = pa.kind === "op" || pa.kind === "op-eb"
      ? pa.opNum
      : pa.kind === "eb"
        ? (ebAnchorByNum.get(pa.ebNum) ?? ebFallbackAnchorByNum.get(pa.ebNum) ?? (1000 + pa.ebNum))
        : Number.MAX_SAFE_INTEGER;
    const anchorB = pb.kind === "op" || pb.kind === "op-eb"
      ? pb.opNum
      : pb.kind === "eb"
        ? (ebAnchorByNum.get(pb.ebNum) ?? ebFallbackAnchorByNum.get(pb.ebNum) ?? (1000 + pb.ebNum))
        : Number.MAX_SAFE_INTEGER;

    if (anchorA !== anchorB) return anchorA - anchorB;

    const kindDiff = (kindRank[pa.kind] ?? 99) - (kindRank[pb.kind] ?? 99);
    if (kindDiff !== 0) return kindDiff;

    if (pa.kind === "op-eb" && pb.kind === "op-eb" && pa.ebNum !== pb.ebNum) {
      return pa.ebNum - pb.ebNum;
    }

    if (pa.kind === "eb" && pb.kind === "eb" && pa.ebNum !== pb.ebNum) {
      return pa.ebNum - pb.ebNum;
    }

    const codeDiff = String(pa.compact || pa.raw || "").localeCompare(String(pb.compact || pb.raw || ""));
    if (codeDiff !== 0) return codeDiff;

    return a.index - b.index;
  });

  return parsed.map((item) => item.set);
}

function dedupeOnePieceSets(sets = []) {
  const list = Array.isArray(sets) ? sets : [];
  const byIdentity = new Map();

  for (const set of list) {
    const code = String(set?.code || set?.id || "");
    const parsed = parseOnePieceSetCode(code);
    const name = String(set?.englishName || set?.name || "").trim().toLowerCase();
    const releaseDate = String(set?.releaseDate || "").trim();
    const identityKey = `${name}|${releaseDate}`;

    const existing = byIdentity.get(identityKey);
    if (!existing) {
      byIdentity.set(identityKey, set);
      continue;
    }

    const existingCode = String(existing?.code || existing?.id || "");
    const existingParsed = parseOnePieceSetCode(existingCode);
    const sameFamily = Number.isFinite(parsed.opNum)
      && Number.isFinite(existingParsed.opNum)
      && parsed.opNum === existingParsed.opNum;
    const shouldPreferCurrent = sameFamily
      && parsed.kind === "op-eb"
      && existingParsed.kind === "op";

    if (shouldPreferCurrent) {
      byIdentity.set(identityKey, set);
    }
  }

  return Array.from(byIdentity.values());
}

// ── loadCatalogSetCards helpers ────────────────────────────────────────────────

/**
 * For One Piece, remove duplicate art variants:
 *  - If indexed arts (p2, p3…) exist for a family, drop the un-indexed variant.
 *  - Drop v1 images that are identical to an indexed-art image.
 */
function filterOnePieceVariants(variants) {
  if (variants.length <= 1) return variants;

  const indexedFamilies = new Set(
    variants
      .filter((v) => isOnePieceIndexedArt(v.artVersion))
      .map((v) => onePieceArtFamily(v.artVersion))
  );

  let filtered = variants.filter((v) => {
    const artVersion = String(v.artVersion || "").toLowerCase();
    if (isOnePieceIndexedArt(artVersion)) return true;
    if (!indexedFamilies.size) return true;
    return !indexedFamilies.has(onePieceArtFamily(artVersion));
  });

  const indexedImages = new Set(
    filtered
      .filter((v) => isOnePieceIndexedArt(v.artVersion))
      .map((v) => String(v.imageOverride?.normal || v.imageOverride?.large || ""))
      .filter(Boolean)
  );

  return filtered.filter((v) => {
    const artVersion = String(v.artVersion || "").toLowerCase();
    if (artVersion !== "v1") return true;
    const img = String(v.imageOverride?.normal || v.imageOverride?.large || "");
    if (!img || !/_p\d+/i.test(img)) return true;
    return !indexedImages.has(img);
  });
}

function filterOnePieceFinalRows(rows) {
  const familyKeysWithIndexed = new Set();
  for (const row of rows) {
    const variantType = String(row.variantType || "base").toLowerCase();
    const normalized = variantType === "base" ? "v1" : variantType;
    if (!isOnePieceIndexedArt(normalized)) continue;
    const family = onePieceArtFamily(normalized);
    const key = [row.setCode, row.number, row.typeLine, row.language, family]
      .map((v) => String(v || "").toLowerCase()).join("|");
    familyKeysWithIndexed.add(key);
  }
  return rows.filter((row) => {
    const variantType = String(row.variantType || "base").toLowerCase();
    const normalized = variantType === "base" ? "v1" : variantType;
    if (normalized === "v1" || isOnePieceIndexedArt(normalized)) return true;
    const family = onePieceArtFamily(normalized);
    const key = [row.setCode, row.number, row.typeLine, row.language, family]
      .map((v) => String(v || "").toLowerCase()).join("|");
    return !familyKeysWithIndexed.has(key);
  });
}

function buildOnePieceCatalogPrintingClauses(setRef = "") {
  const normalizedRef = normalizeOnePieceSetCode(setRef);
  const parsed = parseOnePieceSetCode(normalizedRef);
  const clauses = [];

  if (parsed.kind === "op" && Number.isFinite(parsed.opNum)) {
    const opCode = `OP${String(parsed.opNum).padStart(2, "0")}`;
    clauses.push({
      "metadata.appearanceSetCode": { $regex: `^${escapeRegex(opCode)}-?EB\\d+$`, $options: "i" },
    });
  }

  if (parsed.kind === "op-eb" && Number.isFinite(parsed.opNum)) {
    const opCode = `OP${String(parsed.opNum).padStart(2, "0")}`;
    clauses.push({
      "metadata.appearanceSetCode": { $regex: `^${escapeRegex(opCode)}-?EB\\d+$`, $options: "i" },
    });
  }

  return clauses;
}

module.exports = { sortOnePieceSets, dedupeOnePieceSets, filterOnePieceVariants, filterOnePieceFinalRows, buildOnePieceCatalogPrintingClauses };
