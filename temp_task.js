const fs = require('fs');
const content = fs.readFileSync('./scripts/build-public-tcg-dataset.js', 'utf8');

const f1Str = 'async function fetchJson';
const f1Start = content.indexOf(f1Str);
const f1End = content.indexOf('}', f1Start) + 1;
const fetchJsonBody = content.substring(f1Start, f1End);

const f2Str = 'function firstNonEmpty';
const f2Start = content.indexOf(f2Str);
const f2End = content.indexOf('}', f2Start) + 1;
const firstBody = content.substring(f2Start, f2End);

const startIdx = content.indexOf('async function collectOnePiece');
let braceCount = 0, endIdx = -1, started = false;
for (let i = startIdx; i < content.length; i++) {
  if (content[i] === '{') { braceCount++; started = true; }
  else if (content[i] === '}') {
    braceCount--;
    if (started && braceCount === 0) { endIdx = i + 1; break; }
  }
}
const collectBody = content.substring(startIdx, endIdx);

const script = "const fetch = require('node-fetch');\n" +
  "const { buildCatalogKeysFromLegacyCard } = require('./lib/catalogKeys.js');\n" +
  fetchJsonBody + "\n" +
  firstBody + "\n" +
  collectBody + "\n" +
  "async function run() {\n" +
  "  try {\n" +
  "    const cards = await collectOnePiece(100, 1000);\n" +
  "    const groups = {};\n" +
  "    cards.forEach(card => {\n" +
  "      const keys = buildCatalogKeysFromLegacyCard(card);\n" +
  "      const variantKey = keys.variantKey;\n" +
  "      if (!groups[variantKey]) groups[variantKey] = [];\n" +
  "      groups[variantKey].push(card);\n" +
  "    });\n" +
  "    const duplicates = Object.entries(groups).filter(([key, group]) => group.length > 1);\n" +
  "    if (duplicates.length === 0) { console.log('No duplicates found.'); return; }\n" +
  "    const [variantKey, group] = duplicates[0];\n" +
  "    console.log('VariantKey:', variantKey);\n" +
  "    group.forEach(row => {\n" +
  "      console.log(JSON.stringify({\n" +
  "        apiId: row.apiId, localId: row.localId, cardSetId: row.cardSetId, setCode: row.setCode,\n" +
  "        appearanceSetCode: row.appearanceSetCode, originSetCode: row.originSetCode,\n" +
  "        artVariant: row.artVariant, rarity: row.rarity, language: row.language,\n" +
  "        imageUrl: row.imageUrl, name: row.name, number: row.number, modifier: row.modifier\n" +
  "      }, null, 2));\n" +
  "    });\n" +
  "  } catch (err) { console.error(err); process.exit(1); }\n" +
  "}\n" +
  "run();";
fs.writeFileSync('temp_task_2.js', script);
