/** Images fixes : empreinte perceptuelle + couleur, sans confusion avec les images vidéo. */
const sharp = require("sharp");
const { fingerprintDetails, distance } = require("./fingerprint.cjs");
async function imageSignature(info) {
  if (info.pages > 1)
    throw Error(
      "Image animée/multipage : comparaison visuelle non prise en charge.",
    );
  const pipeline = sharp(info.path)
    .autoOrient()
    .toColourspace("srgb")
    .flatten({ background: "#ffffff" });
  const { info: oriented } = await pipeline
    .clone()
    .resize({ width: 480, height: 480, fit: "inside" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const gray = await pipeline
    .clone()
    .resize(96, 96, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer();
  const full = fingerprintDetails(
    gray,
    oriented.width / oriented.height,
    96,
  ).find((v) => v.rect.every((n, i) => n === [0, 0, 96, 96][i]));
  const rgb = await pipeline
    .clone()
    .resize(32, 32, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer();
  return {
    hash: full?.hash || null,
    rgb: [...rgb],
    ratio: oriented.width / oriented.height,
  };
}
function compareImages(a, b, o) {
  const x = a.imageSignature,
    y = b.imageSignature;
  if (!x || !y || !x.hash || !y.hash) return null;
  if (Math.abs(Math.log(x.ratio / y.ratio)) > 0.05) return null;
  const d = distance(x.hash, y.hash);
  const color =
    x.rgb.reduce((n, v, i) => n + Math.abs(v - y.rgb[i]), 0) /
    (x.rgb.length * 255);
  if (d > o.imageDistance || color > o.imageColor) return null;
  const score = Math.min(99, Math.round(100 * (1 - d / 126 - color / 2)));
  return {
    a: a.info.path,
    b: b.info.path,
    score,
    confidence: score,
    image: true,
    mode: "image",
    classification: "Images visuellement similaires",
    meanDistance: d,
    colorDifference: color,
    coverageA: 100,
    coverageB: 100,
    common: 0,
    ranges: [],
  };
}
module.exports = { imageSignature, compareImages };
