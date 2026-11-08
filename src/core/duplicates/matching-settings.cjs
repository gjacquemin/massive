/** Repris de duplicate.zip fourni par Guillaume ; adaptation CommonJS pour Massive. */
const defaults = {
  matchDistance: 10,
  extendedDistance: 16,
  minMatches: 3,
  offsetTolerance: 0.3,
  extendedMaxMean: 13,
  extendedEnabled: true,
};
function validateSettings(value = {}) {
  const s = { ...defaults, ...value };
  if (Object.keys(value).some((k) => !(k in defaults)))
    throw new Error("Réglage inconnu");
  for (const [k, min, max, integer] of [
    ["matchDistance", 0, 20, true],
    ["extendedDistance", 0, 24, true],
    ["minMatches", 3, 16, true],
    ["offsetTolerance", 0.05, 2, false],
    ["extendedMaxMean", 0, 24, false],
  ]) {
    if (
      typeof s[k] !== "number" ||
      !Number.isFinite(s[k]) ||
      s[k] < min ||
      s[k] > max ||
      (integer && !Number.isInteger(s[k]))
    )
      throw new Error("Réglage invalide : " + k);
  }
  if (
    typeof s.extendedEnabled !== "boolean" ||
    s.extendedDistance < s.matchDistance ||
    s.extendedMaxMean > s.extendedDistance
  )
    throw new Error("Seuils incohérents");
  return s;
}

module.exports = { defaults, validateSettings };
