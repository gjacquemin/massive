/** Alignement à vitesse constante : vote sur les décalages puis intervalles vérifiés. */
const { distance } = require("./signature.cjs");
const tick = () => new Promise((r) => setImmediate(r));
function settings(o = {}) {
  const number = (k, d, min, max) =>
    Math.min(
      max,
      Math.max(min, Number.isFinite(Number(o[k])) ? Number(o[k]) : d),
    );
  return {
    mode: o.mode === "deep" ? "deep" : "quick",
    scene: number("scene", 0.22, 0.01, 1),
    distance: number("distance", 10, 0, 24),
    pixel: number("pixel", 0.22, 0.01, 0.6),
    minPercent: number("minPercent", 0, 0, 100),
    endPercent: number("endPercent", 10, 0, 50),
    minSeconds: number("minSeconds", 3, 1, 120),
    concurrency: number("concurrency", 4, 1, 8),
  };
}
function merged(intervals) {
  const out = [];
  for (const [s, e] of intervals.sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && s <= last[1] + 0.01) last[1] = Math.max(e, last[1]);
    else out.push([s, e]);
  }
  return out;
}
async function compare(a, b, options = {}, signal) {
  const o = settings(options),
    index = new Map();
  // Index par octet du hash. Limite la recherche sans comparer tous les timecodes entre eux.
  b.frames.forEach((f, j) =>
    f.views.forEach((v) =>
      v.h.forEach((n, k) => {
        const key = k + ":" + n;
        if (!index.has(key)) index.set(key, new Set());
        index.get(key).add(j);
      }),
    ),
  );
  const votes = new Map();
  let loops = 0;
  for (const fa of a.frames) {
    if (signal?.aborted) throw Error("Annulé");
    const candidates = new Set();
    fa.views.forEach((v) =>
      v.h.forEach((n, k) =>
        index.get(k + ":" + n)?.forEach((j) => candidates.add(j)),
      ),
    );
    const hits = [];
    for (const j of candidates) {
      const fb = b.frames[j];
      let best = null;
      for (const va of fa.views)
        for (const vb of fb.views) {
          const d = distance(va, vb);
          if (
            d.h <= o.distance &&
            d.g <= o.pixel &&
            (!best || d.h + d.g * 16 < best.h + best.g * 16)
          )
            best = d;
        }
      if (best) hits.push({ ta: fa.t, tb: fb.t, d: best.h, g: best.g });
      if (++loops % 1500 === 0) {
        await tick();
        if (signal?.aborted) throw Error("Annulé");
      }
    }
    // Les répétitions visuelles peuvent voter pour plusieurs décalages ; pas d'unicité prématurée.
    for (const h of hits) {
      const k = Math.round(h.tb - h.ta);
      if (!votes.has(k)) votes.set(k, []);
      votes.get(k).push(h);
    }
  }
  let winner = null;
  for (const [offset] of [...votes]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 12)) {
    const matches = [
      ...(votes.get(offset - 1) || []),
      ...(votes.get(offset) || []),
      ...(votes.get(offset + 1) || []),
    ].filter((h) => Math.abs(h.tb - h.ta - offset) <= 0.8);
    // Un seul correspondant par image de chaque vidéo.
    matches.sort((a, b) => a.d - b.d || a.g - b.g);
    const usedA = new Set(),
      usedB = new Set(),
      unique = [];
    for (const h of matches)
      if (!usedA.has(h.ta) && !usedB.has(h.tb)) {
        usedA.add(h.ta);
        usedB.add(h.tb);
        unique.push(h);
      }
    unique.sort((a, b) => a.ta - b.ta);
    if (unique.length < 3) continue;
    const radius = o.mode === "deep" ? 0.5 : 4;
    const ranges = merged(
      unique
        .map((h) => [
          Math.max(0, h.ta - radius, -offset),
          Math.min(a.info.duration, b.info.duration - offset, h.ta + radius),
        ])
        .filter(([s, e]) => e > s),
    );
    const common = ranges.reduce((n, [s, e]) => n + e - s, 0);
    if (common < o.minSeconds) continue;
    // Pourcentage : deux couvertures, filtre basé sur la vidéo la PLUS COURTE.
    const coverageA = (100 * common) / a.info.duration,
      coverageB = (100 * common) / b.info.duration;
    if (Math.max(coverageA, coverageB) < o.minPercent) continue;
    if (
      o.endPercent > 0 &&
      unique.every(
        (h) =>
          h.ta >= a.info.duration * (1 - o.endPercent / 100) &&
          h.tb >= b.info.duration * (1 - o.endPercent / 100),
      )
    )
      continue;
    const score = Math.round(
      100 * (1 - unique.reduce((n, h) => n + h.d / 64, 0) / unique.length),
    );
    const classification =
      Math.min(coverageA, coverageB) >= 90
        ? "Doublon visuel complet"
        : Math.max(coverageA, coverageB) >= 90
          ? Math.min(a.info.duration, b.info.duration) /
              Math.max(a.info.duration, b.info.duration) >=
            0.5
            ? "Version raccourcie"
            : "Extrait inclus"
          : "Segments communs";
    const result = {
      a: a.info.path,
      b: b.info.path,
      score,
      confidence: Math.round(
        score * 0.6 + Math.min(coverageA, coverageB) * 0.4,
      ),
      common,
      coverageA,
      coverageB,
      offset,
      matches: unique.length,
      classification,
      mode: o.mode,
      ranges: ranges.map(([start, end]) => ({
        a: [start, end],
        b: [start + offset, end + offset],
      })),
    };
    if (!winner || common > winner.common) winner = result;
  }
  return winner;
}
function rank(a, b) {
  return (
    b.size - a.size || (b.bitRate || 0) - (a.bitRate || 0) || b.mtime - a.mtime
  );
}
function groups(files, pairs) {
  const byPath = new Map(files.map((f) => [f.path, f])),
    parent = new Map(files.map((f) => [f.path, f.path]));
  const root = (p) => {
    while (parent.get(p) !== p) p = parent.get(p);
    return p;
  };
  const valid = pairs.filter((p) => byPath.has(p.a) && byPath.has(p.b));
  for (const p of valid) parent.set(root(p.a), root(p.b));
  const buckets = new Map();
  for (const f of files) {
    const k = root(f.path);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(f);
  }
  return [...buckets.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({
      files: g.sort(rank),
      pairs: valid.filter((p) => g.some((f) => f.path === p.a)),
      score: Math.max(
        ...valid
          .filter((p) => g.some((f) => f.path === p.a))
          .map((p) => p.confidence ?? p.score),
      ),
    }))
    .sort((a, b) => b.score - a.score);
}
module.exports = { compare, settings, groups };
