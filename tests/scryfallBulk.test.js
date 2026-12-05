const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { downloadUrlOf, iterateBulkCards } = require('../lib/scryfallBulk');

test('downloadUrlOf prefers jsonl and ignores non-URLs', () => {
  assert.equal(downloadUrlOf({ jsonl_download_uri: 'https://data.scryfall.io/a.jsonl.gz' }), 'https://data.scryfall.io/a.jsonl.gz');
  assert.equal(downloadUrlOf({ download_uri: 'https://x/a.json' }), 'https://x/a.json');
  assert.equal(downloadUrlOf({ name: 'x' }), '');
  assert.equal(downloadUrlOf(null), '');
});

test('iterateBulkCards reads .json, .jsonl and .jsonl.gz', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bulk-'));
  const rows = [{ id: 'a' }, { id: 'b' }];
  const jsonl = rows.map(r => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(rows));
  fs.writeFileSync(path.join(dir, 'a.jsonl'), jsonl);
  fs.writeFileSync(path.join(dir, 'a.jsonl.gz'), zlib.gzipSync(jsonl));
  for (const name of ['a.json', 'a.jsonl', 'a.jsonl.gz']) {
    const ids = [];
    for await (const card of iterateBulkCards(path.join(dir, name))) ids.push(card.id);
    assert.deepEqual(ids, ['a', 'b'], name);
  }
});
