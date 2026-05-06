#!/usr/bin/env node

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const ROOT = process.cwd();
const INPUT_FILE = path.join(ROOT, 'scan-feedback.jsonl');
const OUT_DIR = path.join(ROOT, 'data', 'scanner-dataset');

function parseApiBaseArg(argv) {
  const withEquals = argv.find((arg) => arg.startsWith('--api-base='));
  if (withEquals) return withEquals.replace('--api-base=', '').replace(/\/$/, '');

  const idx = argv.indexOf('--api-base');
  if (idx !== -1 && argv[idx + 1]) {
    return String(argv[idx + 1]).replace(/\/$/, '');
  }

  return '';
}

const API_BASE = parseApiBaseArg(process.argv);

function hashToUnit(value) {
  const hash = crypto.createHash('sha1').update(String(value)).digest('hex').slice(0, 8);
  const int = parseInt(hash, 16);
  return int / 0xffffffff;
}

function splitName(unit) {
  if (unit < 0.8) return 'train';
  if (unit < 0.9) return 'val';
  return 'test';
}

function csvEscape(value) {
  const text = String(value ?? '');
  if (text.includes(',') || text.includes('"') || text.includes('\n')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function toCsv(rows, columns) {
  const header = columns.join(',');
  const body = rows.map((row) => columns.map((col) => csvEscape(row[col])).join(',')).join('\n');
  return `${header}${body ? `\n${body}` : ''}`;
}

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

async function writeJsonl(filePath, rows) {
  const payload = rows.map((row) => JSON.stringify(row)).join('\n');
  await fs.writeFile(filePath, payload ? `${payload}\n` : '', 'utf8');
}

async function tryEnrichCandidate(game, name, apiId) {
  if (!API_BASE || !name) return null;
  try {
    const res = await fetch(`${API_BASE}/api/search-card?q=${encodeURIComponent(name)}&game=${encodeURIComponent(game || 'MTG')}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data)) return null;
    if (apiId) {
      const exact = data.find((item) => String(item?.apiId || '') === String(apiId));
      if (exact) return exact;
    }
    return data[0] || null;
  } catch {
    return null;
  }
}

function normalizeCandidate(candidate) {
  return {
    apiId: String(candidate?.apiId || ''),
    name: String(candidate?.name || ''),
    setCode: String(candidate?.setCode || ''),
    confidencePct: Number(candidate?.confidencePct || 0),
  };
}

async function run() {
  await ensureDir(OUT_DIR);

  let raw = '';
  try {
    raw = await fs.readFile(INPUT_FILE, 'utf8');
  } catch {
    const manifest = {
      generatedAt: new Date().toISOString(),
      inputFile: INPUT_FILE,
      inputFound: false,
      message: 'No scan-feedback.jsonl found yet. Collect scan interactions first.',
      counts: { events: 0, pairs: 0 },
      splits: { train: 0, val: 0, test: 0 },
      apiEnrichment: API_BASE ? 'requested' : 'disabled',
    };
    await fs.writeFile(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    console.log('No scan feedback file found. Wrote empty manifest at data/scanner-dataset/manifest.json');
    return;
  }

  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const parsed = [];
  for (const line of lines) {
    try {
      parsed.push(JSON.parse(line));
    } catch {
      // Ignore invalid line.
    }
  }

  const events = [];
  const pairs = [];

  for (const item of parsed) {
    const candidates = Array.isArray(item.candidates) ? item.candidates.map(normalizeCandidate) : [];
    const selectedApiId = String(item.selectedApiId || '');
    const selectedName = String(item.selectedName || '');
    const selectedIdx = candidates.findIndex((c) => c.apiId && c.apiId === selectedApiId);
    const selectedConfidencePct = selectedIdx >= 0 ? Number(candidates[selectedIdx].confidencePct || 0) : 0;
    const top = candidates[0] || { apiId: '', name: '', setCode: '', confidencePct: 0 };

    const eventId = crypto
      .createHash('sha1')
      .update([item.ts, item.game, item.lang, item.queryUsed, selectedApiId, selectedName].join('|'))
      .digest('hex');

    let selectedSnapshot = null;
    if (selectedName || selectedApiId) {
      selectedSnapshot = await tryEnrichCandidate(item.game, selectedName || top.name, selectedApiId);
    }

    const eventRow = {
      eventId,
      ts: String(item.ts || ''),
      source: String(item.source || ''),
      userId: String(item.userId || ''),
      game: String(item.game || ''),
      lang: String(item.lang || ''),
      queryUsed: String(item.queryUsed || ''),
      selectedApiId,
      selectedName,
      selectedCandidateRank: selectedIdx >= 0 ? selectedIdx + 1 : 0,
      selectedConfidencePct,
      topCandidateApiId: top.apiId,
      topCandidateName: top.name,
      topCandidateConfidencePct: Number(top.confidencePct || 0),
      candidatesCount: candidates.length,
      ocrText: String(item.ocrText || ''),
      candidates: candidates,
      selectedSnapshot: selectedSnapshot || null,
    };

    events.push(eventRow);

    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      pairs.push({
        eventId,
        ts: eventRow.ts,
        game: eventRow.game,
        lang: eventRow.lang,
        queryUsed: eventRow.queryUsed,
        selectedApiId,
        candidateApiId: c.apiId,
        candidateName: c.name,
        candidateSetCode: c.setCode,
        candidateRank: i + 1,
        candidateConfidencePct: Number(c.confidencePct || 0),
        label: selectedApiId && c.apiId === selectedApiId ? 1 : 0,
      });
    }
  }

  const splitBuckets = {
    train: { events: [], pairs: [] },
    val: { events: [], pairs: [] },
    test: { events: [], pairs: [] },
  };

  const splitByEventId = new Map();
  for (const event of events) {
    const split = splitName(hashToUnit(event.eventId));
    splitByEventId.set(event.eventId, split);
    splitBuckets[split].events.push(event);
  }

  for (const pair of pairs) {
    const split = splitByEventId.get(pair.eventId) || 'train';
    splitBuckets[split].pairs.push(pair);
  }

  const eventsDir = path.join(OUT_DIR, 'events');
  const pairsDir = path.join(OUT_DIR, 'pairs');
  await ensureDir(eventsDir);
  await ensureDir(pairsDir);

  const eventCsvColumns = [
    'eventId',
    'ts',
    'source',
    'userId',
    'game',
    'lang',
    'queryUsed',
    'selectedApiId',
    'selectedName',
    'selectedCandidateRank',
    'selectedConfidencePct',
    'topCandidateApiId',
    'topCandidateName',
    'topCandidateConfidencePct',
    'candidatesCount',
    'ocrText',
  ];
  const pairCsvColumns = [
    'eventId',
    'ts',
    'game',
    'lang',
    'queryUsed',
    'selectedApiId',
    'candidateApiId',
    'candidateName',
    'candidateSetCode',
    'candidateRank',
    'candidateConfidencePct',
    'label',
  ];

  await writeJsonl(path.join(eventsDir, 'all.jsonl'), events);
  await writeJsonl(path.join(pairsDir, 'all.jsonl'), pairs);
  await fs.writeFile(path.join(eventsDir, 'all.csv'), toCsv(events, eventCsvColumns), 'utf8');
  await fs.writeFile(path.join(pairsDir, 'all.csv'), toCsv(pairs, pairCsvColumns), 'utf8');

  for (const split of ['train', 'val', 'test']) {
    await writeJsonl(path.join(eventsDir, `${split}.jsonl`), splitBuckets[split].events);
    await writeJsonl(path.join(pairsDir, `${split}.jsonl`), splitBuckets[split].pairs);
    await fs.writeFile(path.join(eventsDir, `${split}.csv`), toCsv(splitBuckets[split].events, eventCsvColumns), 'utf8');
    await fs.writeFile(path.join(pairsDir, `${split}.csv`), toCsv(splitBuckets[split].pairs, pairCsvColumns), 'utf8');
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    inputFile: INPUT_FILE,
    inputFound: true,
    counts: {
      events: events.length,
      pairs: pairs.length,
    },
    splits: {
      train: splitBuckets.train.events.length,
      val: splitBuckets.val.events.length,
      test: splitBuckets.test.events.length,
    },
    apiEnrichment: API_BASE ? 'enabled' : 'disabled',
    outputs: {
      eventsDir,
      pairsDir,
      files: [
        'events/all.jsonl', 'events/all.csv',
        'events/train.jsonl', 'events/train.csv',
        'events/val.jsonl', 'events/val.csv',
        'events/test.jsonl', 'events/test.csv',
        'pairs/all.jsonl', 'pairs/all.csv',
        'pairs/train.jsonl', 'pairs/train.csv',
        'pairs/val.jsonl', 'pairs/val.csv',
        'pairs/test.jsonl', 'pairs/test.csv',
      ],
    },
  };

  await fs.writeFile(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`Export complete. events=${events.length}, pairs=${pairs.length}`);
  console.log(`Output: ${OUT_DIR}`);
}

run().catch((err) => {
  console.error('Dataset export failed:', err.message);
  process.exit(1);
});
