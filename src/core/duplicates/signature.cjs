/** Signatures perceptuelles : bandes noires retirées, étirement normalisé et vues centrales. */
const sharp = require("sharp");
const N = 32;
const cos = Array.from({ length: 8 }, (_, u) =>
  Array.from({ length: N }, (_, x) =>
    Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N)),
  ),
);
function descriptor(pixels) {
  if (pixels.length !== N * N)
    throw Error("Signature : image monochrome 32 × 32 requise");
  const mean = pixels.reduce((a, b) => a + b, 0) / pixels.length;
  const sd = Math.sqrt(
    pixels.reduce((a, b) => a + (b - mean) ** 2, 0) / pixels.length,
  );
  if (sd < 10) return null; // Noir, carton uni ou fondu : trop peu d'information.
  const coefficients = [];
  for (let v = 0; v < 8; v++)
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++)
          sum += pixels[y * N + x] * cos[u][x] * cos[v][y];
      coefficients.push(sum);
    }
  const median = [...coefficients.slice(1)].sort((a, b) => a - b)[31];
  const bytes = new Array(8).fill(0);
  coefficients.forEach((c, i) => {
    if (i && c > median) bytes[i >> 3] |= 1 << i % 8;
  });
  const grid = [];
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      let sum = 0;
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 4; i++) sum += pixels[(y * 4 + j) * 32 + x * 4 + i];
      grid.push(Math.round(((sum / 16 - mean) / sd) * 32));
    }
  return { h: bytes, g: grid };
}
async function signatures(raw, width = 160, height = 120) {
  // Les bords réellement noirs sont éliminés, au maximum 35 % par côté.
  const rowDark = (y) => {
    let n = 0;
    for (let x = 0; x < width; x++) if (raw[y * width + x] < 24) n++;
    return n / width > 0.97;
  };
  const colDark = (x) => {
    let n = 0;
    for (let y = 0; y < height; y++) if (raw[y * width + x] < 24) n++;
    return n / height > 0.97;
  };
  let top = 0,
    bottom = height - 1,
    left = 0,
    right = width - 1;
  while (top < height * 0.35 && rowDark(top)) top++;
  while (bottom > height * 0.65 && rowDark(bottom)) bottom--;
  while (left < width * 0.35 && colDark(left)) left++;
  while (right > width * 0.65 && colDark(right)) right--;
  const views = [];
  // Vues centrées horizontale/verticale pour recadrages modérés, pas de rotation implicite.
  for (const [sx, sy] of [
    [1, 1],
    [0.75, 1],
    [1, 0.75],
    [0.5625, 1],
    [1, 0.5625],
  ]) {
    const w = Math.max(2, Math.round((right - left + 1) * sx)),
      h = Math.max(2, Math.round((bottom - top + 1) * sy));
    const p = await sharp(raw, { raw: { width, height, channels: 1 } })
      .extract({
        left: left + Math.floor((right - left + 1 - w) / 2),
        top: top + Math.floor((bottom - top + 1 - h) / 2),
        width: w,
        height: h,
      })
      .resize(32, 32, { fit: "fill" })
      .greyscale()
      .raw()
      .toBuffer();
    const d = descriptor(p);
    if (d) views.push(d);
  }
  return views;
}
const bits = Array.from(
  { length: 256 },
  (_, n) => n.toString(2).replaceAll("0", "").length,
);
function distance(a, b) {
  let h = 0,
    g = 0;
  for (let i = 0; i < 8; i++) h += bits[a.h[i] ^ b.h[i]];
  for (let i = 0; i < 64; i++) g += Math.abs(a.g[i] - b.g[i]);
  return { h, g: g / (64 * 64) };
}
module.exports = { signatures, distance };
