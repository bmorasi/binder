'use strict';

// Scryfall bulk-data helpers. Scryfall has moved from a JSON array (`download_uri`)
// to gzipped JSON Lines (`jsonl_download_uri`); both shapes are supported.

const fs = require('fs');
const zlib = require('zlib');
const readline = require('readline');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const JSONStream = require('JSONStream');

const BULK_INDEX_URL = 'https://api.scryfall.com/bulk-data';

function downloadUrlOf(entry) {
  if (!entry || typeof entry !== 'object') return '';
  for (const key of ['jsonl_download_uri', 'download_uri', 'download_url', 'downloadUri']) {
    if (typeof entry[key] === 'string' && /^https?:\/\//.test(entry[key])) return entry[key];
  }
  return '';
}

// Resolve the bulk entry of `type` (e.g. 'default_cards'); falls back to the direct endpoint.
async function resolveBulkEntry(type, fetchJson) {
  try {
    const index = await fetchJson(BULK_INDEX_URL);
    const found = (index.data || []).find(e => e.type === type);
    if (downloadUrlOf(found)) return found;
  } catch (_err) { /* fall through to the direct endpoint */ }
  const direct = await fetchJson(`${BULK_INDEX_URL}/${type.replace(/_/g, '-')}`);
  if (!downloadUrlOf(direct)) {
    throw new Error(`Scryfall bulk entry ${type} has no download URL (keys: ${Object.keys(direct || {}).join(',')})`);
  }
  return direct;
}

// Download the bulk file next to `destBase`, keeping the extension of the source URL.
async function downloadBulk(type, destBase, { fetchJson, headers }) {
  const entry = await resolveBulkEntry(type, fetchJson);
  const url = downloadUrlOf(entry);
  const ext = /\.jsonl\.gz(\?|$)/.test(url) ? '.jsonl.gz' : /\.jsonl(\?|$)/.test(url) ? '.jsonl' : '.json';
  const file = `${destBase}${ext}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Scryfall bulk download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(file));
  return file;
}

// Async iterator over the cards in a downloaded bulk file (.json, .jsonl or .jsonl.gz).
async function* iterateBulkCards(file) {
  if (/\.jsonl(\.gz)?$/.test(file)) {
    let input = fs.createReadStream(file);
    if (file.endsWith('.gz')) input = input.pipe(zlib.createGunzip());
    const rl = readline.createInterface({ input, crlfDelay: Infinity });
    try {
      for await (const line of rl) {
        if (line.trim()) yield JSON.parse(line);
      }
    } finally {
      rl.close();
      input.destroy();
    }
    return;
  }
  const readStream = fs.createReadStream(file);
  const parser = readStream.pipe(JSONStream.parse('*'));
  try {
    for await (const card of new Readable({ objectMode: true }).wrap(parser)) yield card;
  } finally {
    readStream.destroy();
  }
}

module.exports = { downloadUrlOf, resolveBulkEntry, downloadBulk, iterateBulkCards };
