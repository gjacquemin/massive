/** Adaptateur du moteur fourni : même détection, résultats au format de Massive. */
const { compare: referenceCompare } = require("./match.cjs");
function settings(o = {}) {
  const n = (key, value, min, max) =>
    Math.max(
      min,
      Math.min(max, Number.isFinite(Number(o[key])) ? Number(o[key]) : value),
    );
  return {
    mode: o.mode === "deep" ? "deep" : "quick",
    quickMethod: o.quickMethod === "scenes" ? "scenes" : "fast",
    fastSamples: Math.round(n("fastSamples", 16, 4, 64)),
    scene: n("scene", 0.3, 0.01, 1),
    distance: n("distance", 10, 0, 20),
    denseDistance: n("denseDistance", 12, 0, 24),
    extendedEnabled: o.extendedEnabled !== false,
    extendedDistance: n("extendedDistance", 16, 0, 24),
    extendedMaxMean: n("extendedMaxMean", 13, 0, 24),
    minMatches: Math.round(n("minMatches", 3, 3, 16)),
    offsetTolerance: n("offsetTolerance", 0.3, 0.05, 2),
    imageDistance: n("imageDistance", 10, 0, 24),
    imageColor: n("imageColor", 0.12, 0, 1),
    minPercent: n("minPercent", 0, 0, 100),
    endPercent: n("endPercent", 10, 0, 50),
    minSeconds: n("minSeconds", 8, 1, 120),
    concurrency: n("concurrency", 4, 1, 8),
  };
}
async function compare(a, b, options = {}, signal) {
  const o = settings(options);
  if (a.info.kind !== b.info.kind) return null;
  if (a.info.kind === "image")
    return require("./image.cjs").compareImages(a, b, o);
  const r = await referenceCompare(
    { file: a.info, frames: a.frames },
    { file: b.info, frames: b.frames },
    o.mode === "deep" ? 1 : 4,
    o.minSeconds,
    () => !!signal?.aborted,
    {
      matchDistance: o.distance,
      denseDistance: o.denseDistance,
      extendedEnabled: o.extendedEnabled,
      extendedDistance: Math.max(o.distance, o.extendedDistance),
      extendedMaxMean: Math.min(o.extendedMaxMean, o.extendedDistance),
      minMatches: o.minMatches,
      offsetTolerance: o.offsetTolerance,
    },
  );
  if (!r) return null;
  // Même règle de présentation que l'outil fourni : les inclusions ne sont pas filtrées.
  if (r.type === "passage") {
    if (Math.max(r.coverageA, r.coverageB) * 100 < o.minPercent) return null;
    if (
      o.endPercent > 0 &&
      (r.startA >= a.info.duration * (1 - o.endPercent / 100) - 1e-6 ||
        r.startB >= b.info.duration * (1 - o.endPercent / 100) - 1e-6)
    )
      return null;
  }
  const classification =
    r.type === "quasi"
      ? "Doublon visuel complet"
      : r.type === "inclusion"
        ? Math.min(a.info.duration, b.info.duration) /
            Math.max(a.info.duration, b.info.duration) >=
          0.5
          ? "Version raccourcie"
          : "Extrait inclus"
        : "Segments communs";
  return {
    a: a.info.path,
    b: b.info.path,
    score: r.score,
    confidence: r.score,
    common: r.common,
    coverageA: r.coverageA * 100,
    coverageB: r.coverageB * 100,
    offset: r.timeOffset ?? r.startB - r.startA,
    matches: r.matchedFrames,
    meanDistance: r.meanDistance,
    classification,
    mode: o.mode,
    estimated: !!r.estimated,
    matchPolicy: r.matchPolicy || "strict",
    ranges: [{ a: [r.startA, r.endA], b: [r.startB, r.endB] }],
  };
}
module.exports = { compare, settings };
