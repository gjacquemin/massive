/** Repris de duplicate.zip fourni par Guillaume ; adaptation CommonJS pour Massive. */
// Compact pHash (63 AC bits), several spatial hypotheses, no neural model.
const N = 32;
const COS = Array.from({ length: 8 }, (_, k) =>
  Float64Array.from({ length: N }, (_, x) =>
    Math.cos((Math.PI * (2 * x + 1) * k) / (2 * N)),
  ),
);
function popcount(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
function distance(a, b) {
  return popcount(a[0] ^ b[0]) + popcount(a[1] ^ b[1]);
}
function hash(frame, size, rect) {
  const [rx, ry, rw, rh] = rect;
  const pix = new Float64Array(N * N);
  let sum = 0,
    sq = 0;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      // Area averaging keeps rescaled/recompressed pictures comparable.
      const x0 = Math.floor(rx + (x * rw) / N),
        x1 = Math.max(x0 + 1, Math.floor(rx + ((x + 1) * rw) / N));
      const y0 = Math.floor(ry + (y * rh) / N),
        y1 = Math.max(y0 + 1, Math.floor(ry + ((y + 1) * rh) / N));
      let v = 0,
        n = 0;
      for (let yy = y0; yy < Math.min(size, y1); yy++)
        for (let xx = x0; xx < Math.min(size, x1); xx++) {
          v += frame[yy * size + xx];
          n++;
        }
      v /= n || 1;
      pix[y * N + x] = v;
      sum += v;
      sq += v * v;
    }
  if (Math.sqrt(Math.max(0, sq / (N * N) - (sum / (N * N)) ** 2)) < 9)
    return null;
  const row = new Float64Array(N * 8),
    ac = [];
  for (let y = 0; y < N; y++)
    for (let u = 0; u < 8; u++) {
      let s = 0;
      for (let x = 0; x < N; x++) s += pix[y * N + x] * COS[u][x];
      row[y * 8 + u] = s;
    }
  for (let v = 0; v < 8; v++)
    for (let u = 0; u < 8; u++) {
      if (!u && !v) continue;
      let s = 0;
      for (let y = 0; y < N; y++) s += row[y * 8 + u] * COS[v][y];
      ac.push(s);
    }
  const median = [...ac].sort((a, b) => a - b)[31];
  let lo = 0,
    hi = 0;
  ac.forEach((v, i) => {
    if (v > median) {
      if (i < 32) lo |= 1 << i;
      else hi |= 1 << (i - 32);
    }
  });
  return [lo >>> 0, hi >>> 0];
}
function fingerprintDetails(frame, aspect = 16 / 9, size = 96) {
  // Conservative per-image black-border trimming; full-frame hash is retained too.
  let left = 0,
    right = size,
    top = 0,
    bottom = size;
  const blackRow = (y) => {
    let n = 0;
    for (let x = 0; x < size; x++) if (frame[y * size + x] < 22) n++;
    return n / size > 0.98;
  };
  const blackCol = (x) => {
    let n = 0;
    for (let y = 0; y < size; y++) if (frame[y * size + x] < 22) n++;
    return n / size > 0.98;
  };
  while (top < size * 0.28 && blackRow(top)) top++;
  while (bottom > size * 0.72 && blackRow(bottom - 1)) bottom--;
  while (left < size * 0.28 && blackCol(left)) left++;
  while (right > size * 0.72 && blackCol(right - 1)) right--;
  const w = right - left,
    h = bottom - top,
    effective = (aspect * w) / h;
  const rects = [
    [0, 0, size, size],
    [left, top, w, h],
    [left + w * 0.1, top + h * 0.1, w * 0.8, h * 0.8],
  ];
  for (const target of [9 / 16, 1, 16 / 9]) {
    if (Math.abs(Math.log(target / effective)) < 0.08) continue;
    const cw = target < effective ? (w * target) / effective : w;
    const ch = target > effective ? (h * effective) / target : h;
    for (const p of [0.2, 0.5, 0.8])
      rects.push([left + (w - cw) * p, top + (h - ch) * p, cw, ch]);
  }
  const seen = new Set(),
    out = [];
  for (const rect of rects) {
    const a = hash(frame, size, rect);
    if (!a) continue;
    const k = a.join(":");
    if (!seen.has(k)) {
      seen.add(k);
      out.push({ hash: a, rect });
    }
  }
  return out;
}
function bands(h) {
  const out = [];
  for (let i = 0; i < 4; i++)
    out.push(i * 65536 + ((h[i < 2 ? 0 : 1] >>> ((i % 2) * 16)) & 65535));
  return out;
}
// Multi-probe: 16-bit bands, including one flipped bit. Much smaller buckets
// than 8-bit bands; exact retrieval through distance 7, approximate above it.
function lookupKeys(h) {
  const out = [];
  for (const key of bands(h)) {
    out.push(key);
    for (let b = 0; b < 16; b++) out.push(key ^ (1 << b));
  }
  return out;
}

function fingerprints(frame, aspect = 16 / 9, size = 96) {
  return fingerprintDetails(frame, aspect, size).map((v) => v.hash);
}

module.exports = {
  popcount,
  distance,
  fingerprintDetails,
  fingerprints,
  bands,
  lookupKeys,
};
