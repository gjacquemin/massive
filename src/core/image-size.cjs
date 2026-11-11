/** Dimensions après orientation EXIF ; Sharp calcule l’autre côté sans déformer. */
function imageSize(o = {}) {
  const mode = o.imageSize || "original";
  if (mode === "original") return null;
  if (!["width", "height", "contain"].includes(mode))
    throw Error("Mode de redimensionnement invalide");
  const dimension = (key) => {
    const n = Number(o[key]);
    if (!Number.isInteger(n) || n < 1 || n > 32768)
      throw Error("Dimension image invalide (1 à 32768 px)");
    return n;
  };
  return {
    width: mode !== "height" ? dimension("imageWidth") : undefined,
    height: mode !== "width" ? dimension("imageHeight") : undefined,
    fit: "inside",
    withoutEnlargement: mode === "contain",
  };
}
module.exports = { imageSize };
