const ONE_PIECE_RELEASE_DATES_BY_CODE = {
  "ST-01": "2022-12-02",
  "ST-02": "2022-12-02",
  "ST-03": "2022-12-02",
  "ST-04": "2022-12-02",
  "ST-05": "2023-02-03",
  "ST-06": "2023-03-10",
  "ST-07": "2023-06-30",
  "ST-08": "2023-08-11",
  "ST-09": "2023-08-11",
  "ST-10": "2023-11-10",
  "ST-11": "2024-02-02",
  "ST-12": "2024-03-15",
  "ST-13": "2024-04-19",
  "ST-14": "2024-08-16",
  "ST-15": "2024-10-25",
  "ST-16": "2024-10-25",
  "ST-17": "2024-10-25",
  "ST-18": "2024-10-25",
  "ST-19": "2024-10-25",
  "ST-20": "2024-10-25",
  "ST-21": "2025-03-14",
  "ST-22": "2025-09-05",
  "ST-23": "2025-06-06",
  "ST-24": "2025-06-06",
  "ST-25": "2025-06-06",
  "ST-26": "2025-06-06",
  "ST-27": "2025-06-06",
  "ST-28": "2025-06-06",
  "ST-29": "2026-01-16",
  "OP-01": "2022-12-02",
  "OP-02": "2023-03-10",
  "OP-03": "2023-06-30",
  "OP-04": "2023-09-22",
  "OP-05": "2023-12-08",
  "OP-06": "2024-03-15",
  "EB-01": "2024-05-03",
  "OP-07": "2024-06-28",
  "OP-08": "2024-09-13",
  "PRB-01": "2024-11-08",
  "OP-09": "2024-12-13",
  "OP-10": "2025-03-21",
  "EB-02": "2025-05-09",
  "OP-11": "2025-06-06",
  "OP-12": "2025-08-22",
  "PRB-02": "2025-10-03",
  "OP-14": "2026-01-16",
  "EB-03": "2026-02-20",
  "OP-15": "2026-04-03",
};

const ONE_PIECE_RELEASE_DATES_BY_NAME = {
  "carrying on his will": "2025-11-07",
};

function normalizeOnePieceSetCode(value = "") {
  const raw = String(value || "").trim().toUpperCase();
  if (!raw) return "";

  const compact = raw.replace(/[^A-Z0-9]/g, "");

  const op = compact.match(/^OP(\d{1,3})$/);
  if (op) return `OP-${String(Number(op[1])).padStart(2, "0")}`;

  const eb = compact.match(/^EB(\d{1,3})$/);
  if (eb) return `EB-${String(Number(eb[1])).padStart(2, "0")}`;

  const prb = compact.match(/^PRB(\d{1,3})$/);
  if (prb) return `PRB-${String(Number(prb[1])).padStart(2, "0")}`;

  const st = compact.match(/^ST(\d{1,3})$/);
  if (st) return `ST-${String(Number(st[1])).padStart(2, "0")}`;

  const opEb = compact.match(/^OP(\d{1,3})EB(\d{1,3})$/);
  if (opEb) {
    return `OP${String(Number(opEb[1])).padStart(2, "0")}-EB${String(Number(opEb[2])).padStart(2, "0")}`;
  }

  return raw;
}

function normalizeOnePieceSetName(value = "") {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function getOnePieceReleaseDate({ setCode = "", setName = "" } = {}) {
  const normalizedCode = normalizeOnePieceSetCode(setCode);
  if (normalizedCode && ONE_PIECE_RELEASE_DATES_BY_CODE[normalizedCode]) {
    return ONE_PIECE_RELEASE_DATES_BY_CODE[normalizedCode];
  }

  // Some provider set codes use JP-split format like OP14-EB04.
  // Fall back to the OP family release date when present.
  const opFamily = normalizedCode.match(/^OP-?(\d{2,3})(?:-?EB\d{2,3})?$/i);
  if (opFamily) {
    const opKey = `OP-${String(Number(opFamily[1])).padStart(2, "0")}`;
    if (ONE_PIECE_RELEASE_DATES_BY_CODE[opKey]) {
      return ONE_PIECE_RELEASE_DATES_BY_CODE[opKey];
    }
  }

  const ebFamily = normalizedCode.match(/^EB-?(\d{2,3})$/i);
  if (ebFamily) {
    const ebKey = `EB-${String(Number(ebFamily[1])).padStart(2, "0")}`;
    if (ONE_PIECE_RELEASE_DATES_BY_CODE[ebKey]) {
      return ONE_PIECE_RELEASE_DATES_BY_CODE[ebKey];
    }
  }

  const normalizedName = normalizeOnePieceSetName(setName);
  if (normalizedName && ONE_PIECE_RELEASE_DATES_BY_NAME[normalizedName]) {
    return ONE_PIECE_RELEASE_DATES_BY_NAME[normalizedName];
  }

  return "";
}

module.exports = {
  normalizeOnePieceSetCode,
  getOnePieceReleaseDate,
};