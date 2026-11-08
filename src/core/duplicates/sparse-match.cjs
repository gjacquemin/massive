/** Repris de duplicate.zip fourni par Guillaume ; adaptation CommonJS pour Massive. */
const { defaults } = require("./matching-settings.cjs");
const { distance } = require("./fingerprint.cjs");
function delta(a, b) {
  let d = 64;
  for (const x of a.h) for (const y of b.h) d = Math.min(d, distance(x, y));
  return d;
}
// Sparse images establish a candidate, not continuous identity between observations.
async function compareSparse(a, b, minSeconds = 8, options = {}) {
  const settings = { ...defaults, ...options };
  const links = [],
    bins = new Map();
  let iterations = 0;
  for (let i = 0; i < a.frames.length; i++)
    for (let j = 0; j < b.frames.length; j++) {
      if (++iterations % 2048 === 0) {
        await new Promise((r) => setImmediate(r));
        if (options.cancelled?.()) throw Error("Annulé");
      }
      const d = delta(a.frames[i], b.frames[j]);
      if (
        d >
        Math.max(
          settings.matchDistance,
          settings.extendedEnabled ? settings.extendedDistance : 0,
        )
      )
        continue;
      const offset = b.frames[j].t - a.frames[i].t;
      links.push({ i, j, d, offset });
      const key = Math.round(offset * 4) / 4;
      bins.set(key, (bins.get(key) || 0) + 1 - d / 20);
    }
  // End-anchored captures now share an actual constant offset. Avoid adding
  // nearby but unrelated observations that would distort the start position.
  const tolerance = settings.offsetTolerance;
  let best = null;
  for (const extended of settings.extendedEnabled ? [false, true] : [false]) {
    for (const [offset] of [...bins].sort((x, y) => y[1] - x[1]).slice(0, 20)) {
      const rows = [];
      let last = -1;
      for (let i = 0; i < a.frames.length; i++) {
        const chosen = links
          .filter(
            (x) =>
              x.i === i &&
              x.j > last &&
              (extended || x.d <= settings.matchDistance) &&
              Math.abs(x.offset - offset) <= tolerance,
          )
          .sort(
            (x, y) =>
              x.d - y.d ||
              Math.abs(x.offset - offset) - Math.abs(y.offset - offset),
          )[0];
        if (chosen) {
          rows.push(chosen);
          last = chosen.j;
        }
      }
      const strongMatches = rows.filter(
        (r) => r.d <= settings.matchDistance,
      ).length;
      if (
        rows.length <
          (extended ? Math.max(4, settings.minMatches) : settings.minMatches) ||
        (extended && strongMatches < 2)
      )
        continue;
      const first = rows[0],
        end = rows.at(-1),
        offsets = rows.map((r) => r.offset).sort((x, y) => x - y);
      const timeOffset = offsets[Math.floor(offsets.length / 2)];
      // Use the consensus offset, not a potentially approximate first pair.
      const startA = Math.max(a.frames[first.i].t, -timeOffset),
        startB = startA + timeOffset;
      const common = Math.min(
        a.frames[end.i].t - startA,
        b.frames[end.j].t - startB,
        a.file.duration - startA,
        b.file.duration - startB,
      );
      if (
        common < minSeconds ||
        !rows.some(
          (r) => distance(a.frames[r.i].h[0], a.frames[first.i].h[0]) > 5,
        )
      )
        continue;
      const meanDistance = rows.reduce((s, r) => s + r.d, 0) / rows.length;
      if (
        extended &&
        (meanDistance > settings.extendedMaxMean ||
          common < Math.max(12, minSeconds))
      )
        continue;
      const proportion =
        rows.length / Math.max(1, Math.min(a.frames.length, b.frames.length));
      const score = Math.min(
        extended ? 75 : 92,
        Math.round(55 + 25 * (1 - meanDistance / 12) + 12 * proportion),
      );
      const coverageA = common / a.file.duration,
        coverageB = common / b.file.duration;
      const type =
        Math.min(coverageA, coverageB) >= 0.75
          ? "quasi"
          : Math.max(coverageA, coverageB) >= 0.7
            ? "inclusion"
            : "passage";
      const result = {
        score,
        common,
        startA,
        startB,
        endA: startA + common,
        endB: startB + common,
        coverageA,
        coverageB,
        type,
        matchedFrames: rows.length,
        meanDistance,
        timeOffset,
        strongMatches,
        matchPolicy: extended ? "temporal-supported" : "strict",
        step: 4,
        level: "sparse",
        estimated: true,
      };
      if (
        !best ||
        score > best.score ||
        (score === best.score && common > best.common)
      )
        best = result;
    }
    if (best) return best;
  }
  return best;
}

module.exports = { compareSparse };
