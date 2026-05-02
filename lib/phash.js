// Perceptual image hashing (dHash â€” difference hash).
//
// Algorithm: resize to (hashSize+1) Ã- hashSize greyscale, compare each pixel
// to its right neighbour, pack results into a BigInt bitmask.
// Result: a 64-bit hex string (16 hex chars) for hashSize=8.
//
// Hamming distance â‰¤ 6 is generally "same artwork"; â‰¤ 10 is "visually similar".
// These thresholds are tuned for card-art comparisons where the frame/border
// differs between locales but the illustration is identical.

const sharp = require("sharp");

const HASH_SIZE = 8; // produces an 8Ã-8 = 64-bit hash

/**
 * Compute a dHash for an image supplied as a URL, Buffer, or file path.
 * Returns a 16-char lowercase hex string, or null on failure.
 *
 * @param {string|Buffer} source  URL string, local file path, or raw Buffer.
 * @param {AbortSignal}  [signal] Optional AbortSignal to cancel the fetch.
 */
async function dhash(source, signal) {
  try {
    let inputBuffer;

    if (Buffer.isBuffer(source)) {
      inputBuffer = source;
    } else if (typeof source === "string" && /^https?:\/\//i.test(source)) {
      const fetchOptions = signal ? { signal } : {};
      const res = await fetch(source, fetchOptions);
      if (!res.ok) return null;
      inputBuffer = Buffer.from(await res.arrayBuffer());
    } else {
      // Local file path
      inputBuffer = source;
    }

    // Resize to (hashSize+1) Ã- hashSize greyscale, no smoothing (nearest).
    const { data } = await sharp(inputBuffer)
      .resize(HASH_SIZE + 1, HASH_SIZE, { fit: "fill", kernel: "nearest" })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    // Build 64-bit hash: for each row, compare pixel[x] < pixel[x+1].
    let bits = 0n;
    for (let row = 0; row < HASH_SIZE; row++) {
      for (let col = 0; col < HASH_SIZE; col++) {
        const idx = row * (HASH_SIZE + 1) + col;
        bits = (bits << 1n) | (data[idx] < data[idx + 1] ? 1n : 0n);
      }
    }

    return bits.toString(16).padStart(16, "0");
  } catch (err) {
    console.error("[phash] dhash failed:", err);
    return null;
  }
}

/**
 * Hamming distance between two dHash hex strings.
 * Returns Infinity if either is null/undefined.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function hammingDistance(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    const xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    // Count bits set (popcount of a nibble)
    dist += (xor & 1) + ((xor >> 1) & 1) + ((xor >> 2) & 1) + ((xor >> 3) & 1);
  }
  return dist;
}

/** Thresholds for card-art comparisons. */
const THRESHOLD = {
  SAME_ART:     6,   // Almost certainly the same illustration
  SIMILAR_ART: 10,   // Visually similar; likely same print, confirm with metadata
};

module.exports = { dhash, hammingDistance, THRESHOLD };

