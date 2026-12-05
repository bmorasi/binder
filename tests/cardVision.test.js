const test = require('node:test');
const assert = require('node:assert/strict');
const CardVision = require('../public/js/cardVision.js');

async function loadCv() {
  let cv = require('@techstark/opencv-js');
  if (cv && typeof cv.then === 'function') cv = await cv;
  else if (!cv.Mat) await new Promise((r) => { cv.onRuntimeInitialized = r; });
  return cv;
}

// A dark photo with one tilted, lighter "card" (63:88 ratio) and some texture inside it.
function syntheticPhoto(w, h) {
  const px = new Uint8ClampedArray(w * h * 4);
  const cx = w / 2, cy = h / 2, cw = 300, ch = 420, a = (12 * Math.PI) / 180;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - cx, dy = y - cy;
    const u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
    const inside = Math.abs(u) < cw / 2 && Math.abs(v) < ch / 2;
    const i = (y * w + x) * 4;
    const val = inside ? 150 + ((Math.floor(u / 20) + Math.floor(v / 20)) % 2 ? 40 : 0) : 25;
    px[i] = val; px[i + 1] = val; px[i + 2] = val; px[i + 3] = 255;
  }
  return px;
}

test('detects a tilted card and flattens it to 630x880', async () => {
  const cv = await loadCv();
  const w = 900, h = 700, px = syntheticPhoto(w, h);
  const quads = CardVision.detectCards(cv, px, w, h);
  assert.equal(quads.length, 1);
  const side = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const q = quads[0];
  const ratio = Math.min(side(q[0], q[1]), side(q[0], q[3])) / Math.max(side(q[0], q[1]), side(q[0], q[3]));
  assert.ok(Math.abs(ratio - 300 / 420) < 0.05, `ratio ${ratio}`);
  const out = CardVision.warpCard(cv, px, w, h, q);
  assert.equal(out.width, 630);
  assert.equal(out.height, 880);
  assert.equal(out.data.length, 630 * 880 * 4);
});

test('finds nothing in an empty photo', async () => {
  const cv = await loadCv();
  const px = new Uint8ClampedArray(400 * 300 * 4).fill(60);
  assert.equal(CardVision.detectCards(cv, px, 400, 300).length, 0);
});
