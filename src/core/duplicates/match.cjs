/** Repris de duplicate.zip fourni par Guillaume ; adaptation CommonJS pour Massive. */
const { bands, lookupKeys, distance } = require("./fingerprint.cjs");
const { compareSparse } = require("./sparse-match.cjs");

// Candidate retrieval is deliberately permissive. Alignment is checked separately.
function candidatePairs(
  items,
  onProgress = () => {},
  cancelled = () => false,
  options = {},
) {
  const index = new Map(),
    candidates = new Set();
  let skipped = 0;
  items.forEach((item, i) => {
    if (cancelled()) throw new Error("Analyse arrêtée");
    const votes = new Map();
    for (const frame of item.frames) {
      if (cancelled()) throw new Error("Analyse arrêtée");
      const frameHits = new Set();
      for (const h of frame.h) {
        const seen = new Set();
        for (const key of lookupKeys(h)) {
          const bucket = index.get(key) || [];
          if (bucket.length > 6000) {
            skipped++;
            continue;
          }
          for (const entry of bucket) {
            if (seen.has(entry)) continue;
            seen.add(entry);
            if (
              distance(h, entry.h) <= Math.max(12, options.matchDistance ?? 10)
            )
              frameHits.add(entry.i);
          }
        }
      }
      for (const j of frameHits) votes.set(j, (votes.get(j) || 0) + 1);
    }
    for (const [j, n] of votes) if (n >= 2) candidates.add(`${j}:${i}`);
    // Collapse identical hashes within each video to avoid static scenes flooding buckets.
    const local = new Set();
    for (const frame of item.frames)
      for (const h of frame.h) {
        const sig = h.join(":");
        if (local.has(sig)) continue;
        local.add(sig);
        const entry = { i, h };
        for (const key of bands(h)) {
          if (!index.has(key)) index.set(key, []);
          const b = index.get(key);
          if (b.length <= 6000) b.push(entry);
        }
      }
    onProgress(i + 1, items.length);
  });
  return {
    pairs: [...candidates].map((k) => k.split(":").map(Number)),
    skipped,
  };
}
function bestDistance(a, b) {
  let best = 64;
  for (const x of a.h)
    for (const y of b.h) {
      const d = distance(x, y);
      if (d < best) best = d;
      if (best === 0) return 0;
    }
  return best;
}
async function compare(
  a,
  b,
  step = 4,
  minSeconds = 8,
  cancelled = () => false,
  options = {},
) {
  if (!a.frames.length || !b.frames.length) return null;
  if (a.frames.some((f) => f.sparse) || b.frames.some((f) => f.sparse))
    return compareSparse(a, b, minSeconds, { ...options, cancelled });
  const adaptive =
    a.frames.some((f) => f.adaptive) || b.frames.some((f) => f.adaptive);
  const quantum = adaptive ? 0.25 : step;
  const idx = new Map();
  b.frames.forEach((f, j) =>
    f.h.forEach((h) =>
      bands(h).forEach((k) => {
        if (!idx.has(k)) idx.set(k, new Set());
        idx.get(k).add(j);
      }),
    ),
  );
  const histogram = new Map();
  for (const fa of a.frames) {
    await new Promise((r) => setImmediate(r));
    if (cancelled()) throw new Error("Analyse arrêtée");
    const js = new Set();
    for (const h of fa.h)
      for (const key of lookupKeys(h))
        for (const j of idx.get(key) || []) js.add(j);
    for (const j of js) {
      const fb = b.frames[j];
      const d = bestDistance(fa, fb);
      if (d > (options.denseDistance ?? 12)) continue;
      const offset = Math.round((fb.t - fa.t) / quantum) * quantum;
      histogram.set(offset, (histogram.get(offset) || 0) + (1 - d / 16));
    }
  }
  const offsets = [...histogram]
    .sort((x, y) => y[1] - x[1])
    .slice(0, 12)
    .map((x) => x[0]);
  const byT = new Map(b.frames.map((f) => [Math.round(f.t / step), f]));
  let best = null;
  function near(t, last) {
    let lo = 0,
      hi = b.frames.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (b.frames[mid].t < t - step * 0.55) lo = mid + 1;
      else hi = mid;
    }
    const out = [];
    for (
      let j = lo;
      j < b.frames.length && b.frames[j].t <= t + step * 0.55;
      j++
    )
      if (b.frames[j].t > last) out.push(b.frames[j]);
    return out;
  }
  for (const offset of offsets) {
    await new Promise((r) => setImmediate(r));
    if (cancelled()) throw Error("Annulé");
    let run = [],
      lastB = -Infinity;
    const runs = [];
    for (const fa of a.frames) {
      const fb = adaptive
        ? near(fa.t + offset, lastB).sort(
            (x, y) =>
              bestDistance(fa, x) +
              Math.abs(x.t - fa.t - offset) * 3 -
              (bestDistance(fa, y) + Math.abs(y.t - fa.t - offset) * 3),
          )[0]
        : byT.get(Math.round((fa.t + offset) / step));
      const d = fb ? bestDistance(fa, fb) : 64;
      if (d <= (options.denseDistance ?? 12)) {
        if (run.length && fa.t - run.at(-1).t > step * 2.1) {
          runs.push(run);
          run = [];
        }
        run.push({ t: fa.t, b: fb.t, d, h: fa.h[0] });
        lastB = fb.t;
      }
    }
    if (run.length) runs.push(run);
    for (const rows of runs) {
      const first = rows[0],
        last = rows.at(-1),
        n = rows.length;
      const common = Math.min(
        last.t - first.t + step,
        a.file.duration - first.t,
        b.file.duration - first.b,
      );
      const density = Math.min(
        1,
        n /
          Math.max(
            1,
            adaptive
              ? a.frames.filter((f) => f.t >= first.t && f.t <= last.t).length
              : (last.t - first.t) / step + 1,
          ),
      );
      if (adaptive && new Set(rows.map((r) => Math.floor(r.t / step))).size < 3)
        continue;
      if (n < (step === 1 ? 5 : 3) || common < minSeconds || density < 0.65)
        continue;
      // Reject sequences made only of one unchanging card/logo.
      const varied = rows.some((r) => distance(r.h, first.h) > 5);
      if (!varied) continue;
      const avg = rows.reduce((s, r) => s + r.d, 0) / n;
      const visual = 1 - avg / 32,
        evidence = Math.min(1, n / 8);
      const score = Math.min(
        99,
        Math.round(100 * (0.65 * visual + 0.2 * density + 0.15 * evidence)),
      );
      const coverageA = Math.min(1, common / a.file.duration),
        coverageB = Math.min(1, common / b.file.duration);
      const type =
        Math.min(coverageA, coverageB) >= 0.85
          ? "quasi"
          : Math.max(coverageA, coverageB) >= 0.8
            ? "inclusion"
            : "passage";
      const result = {
        score,
        common,
        startA: first.t,
        startB: first.b,
        endA: first.t + common,
        endB: first.b + common,
        coverageA,
        coverageB,
        type,
        matchedFrames: n,
        meanDistance: avg,
        step,
        level: step === 1 ? "deep" : "quick",
      };
      if (
        !best ||
        score + Math.min(common, 120) / 20 >
          best.score + Math.min(best.common, 120) / 20
      )
        best = result;
    }
  }
  return best;
}

module.exports = { candidatePairs, compare };
