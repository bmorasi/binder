// Finds trading cards in a phone photo and flattens each one (OpenCV.js), so OCR can read a
// straight, evenly lit card instead of a tilted photo. Pure functions: the OpenCV module and
// the pixels are passed in, so the same code runs in the browser and in Node tests.
(function (root) {
  const CARD_W = 630, CARD_H = 880;          // standard 63 x 88 mm card ratio
  const MIN_AREA = 0.04, MAX_AREA = 0.95;    // card area as a share of the photo
  const MIN_RATIO = 0.62, MAX_RATIO = 0.82;  // short side / long side (cards are about 0.716)
  const MIN_FILL = 0.85;                     // contour area / bounding rectangle area

  function orderCorners(pts) {
    // returns [topLeft, topRight, bottomRight, bottomLeft]
    const sum = pts.map((p) => p.x + p.y);
    const diff = pts.map((p) => p.y - p.x);
    const at = (arr, fn) => pts[arr.indexOf(fn(...arr))];
    return [at(sum, Math.min), at(diff, Math.min), at(sum, Math.max), at(diff, Math.max)];
  }

  // rgba: Uint8ClampedArray/Uint8Array of width*height*4. Returns quads in original-photo pixels.
  function detectCards(cv, rgba, width, height) {
    const scale = Math.min(1, 1200 / Math.max(width, height));
    const src = cv.matFromArray(height, width, cv.CV_8UC4, rgba);
    const small = new cv.Mat();
    const dsize = new cv.Size(Math.round(width * scale), Math.round(height * scale));
    cv.resize(src, small, dsize, 0, 0, cv.INTER_AREA);
    const rgb = new cv.Mat(); cv.cvtColor(small, rgb, cv.COLOR_RGBA2RGB);
    const lab = new cv.Mat(); cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);
    const planes = new cv.MatVector(); cv.split(lab, planes);
    const l = planes.get(0);
    const clahe = new cv.CLAHE(3.0, new cv.Size(8, 8));
    const eq = new cv.Mat(); clahe.apply(l, eq);
    const blur = new cv.Mat(); cv.GaussianBlur(eq, blur, new cv.Size(5, 5), 0);
    const total = small.cols * small.rows;
    const found = [];
    const kernel = cv.Mat.ones(9, 9, cv.CV_8U);

    for (const [lo, hi] of [[30, 90], [15, 45], [50, 150]]) {
      const edges = new cv.Mat();
      cv.Canny(blur, edges, lo, hi);
      cv.morphologyEx(edges, edges, cv.MORPH_CLOSE, kernel);
      const contours = new cv.MatVector(), hier = new cv.Mat();
      cv.findContours(edges, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      for (let i = 0; i < contours.size(); i++) {
        const c = contours.get(i);
        const area = cv.contourArea(c);
        if (area >= MIN_AREA * total && area <= MAX_AREA * total) {
          const rect = cv.minAreaRect(c);
          const rw = rect.size.width, rh = rect.size.height;
          if (rw > 0 && rh > 0) {
            const ratio = Math.min(rw, rh) / Math.max(rw, rh);
            const fill = area / (rw * rh);
            if (ratio >= MIN_RATIO && ratio <= MAX_RATIO && fill >= MIN_FILL) {
              const pts = cv.RotatedRect.points(rect).map((p) => ({ x: p.x / scale, y: p.y / scale }));
              found.push({ area, center: rect.center, short: Math.min(rw, rh), corners: orderCorners(pts) });
            }
          }
        }
        c.delete();
      }
      edges.delete(); contours.delete(); hier.delete();
      if (found.length) break;
    }

    [src, small, rgb, lab, l, eq, blur, kernel].forEach((m) => m.delete());
    planes.delete(); clahe.delete();

    found.sort((a, b) => b.area - a.area);
    const keep = [];
    for (const f of found) {
      const dup = keep.some((k) => Math.hypot(k.center.x - f.center.x, k.center.y - f.center.y) < 0.3 * f.short);
      if (!dup) keep.push(f);
    }
    return keep.slice(0, 6).map((k) => k.corners);
  }

  // Warps one quad of the source photo to an upright CARD_W x CARD_H card. Returns RGBA pixels.
  function warpCard(cv, rgba, width, height, corners) {
    const src = cv.matFromArray(height, width, cv.CV_8UC4, rgba);
    const wd = Math.hypot(corners[0].x - corners[1].x, corners[0].y - corners[1].y);
    const hd = Math.hypot(corners[0].x - corners[3].x, corners[0].y - corners[3].y);
    // If the card is lying sideways, rotate the corner order so the long side becomes the height.
    const c = hd >= wd ? corners : [corners[1], corners[2], corners[3], corners[0]];
    const from = cv.matFromArray(4, 1, cv.CV_32FC2, c.flatMap((p) => [p.x, p.y]));
    const to = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, CARD_W, 0, CARD_W, CARD_H, 0, CARD_H]);
    const M = cv.getPerspectiveTransform(from, to);
    const out = new cv.Mat();
    cv.warpPerspective(src, out, M, new cv.Size(CARD_W, CARD_H), cv.INTER_CUBIC);
    const data = new Uint8ClampedArray(out.data);
    [src, from, to, M, out].forEach((m) => m.delete());
    return { data, width: CARD_W, height: CARD_H };
  }

  const api = { CARD_W, CARD_H, detectCards, warpCard };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CardVision = api;
})(typeof window !== 'undefined' ? window : globalThis);
