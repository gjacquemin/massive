/** Indicateur heuristique de sobriété, jamais une mesure de qualité visuelle.
 * Repère choisi pour une lecture sur ordinateur : H.264 1080p30 à 5 Mbit/s.
 * Le débit vidéo connu évite de pénaliser les fichiers à plusieurs pistes audio.
 */
function encodingScore(f) {
  const v = f.video || {},
    w = Number(f.width),
    h = Number(f.height);
  const ratio = (value) => {
    const [n, d = 1] = String(value || "")
      .split("/")
      .map(Number);
    return d ? n / d : 0;
  };
  const fps = ratio(v.avg_frame_rate) || ratio(v.r_frame_rate);
  const factors = {
    h264: 1,
    hevc: 0.65,
    av1: 0.55,
    vp9: 0.7,
    mpeg4: 1.5,
    mpeg2video: 2,
    vp8: 1.3,
  };
  const factor = factors[v.codec_name];
  if (
    !(
      w > 0 &&
      h > 0 &&
      fps > 0 &&
      Number.isFinite(fps) &&
      f.duration > 0 &&
      f.size > 0 &&
      factor
    )
  )
    return {
      label: "Non évalué",
      basis: "Métadonnées insuffisantes ou codec sans repère",
    };
  let bitrate = Number(v.bit_rate),
    basis = "Débit vidéo mesuré";
  if (!(bitrate > 0)) {
    const audio = f.audio || [];
    if (audio.some((a) => !(Number(a.bit_rate) > 0)))
      return {
        label: "Non évalué",
        basis: "Débits vidéo et audio inconnus : poids non attribuable",
      };
    bitrate =
      (f.size * 8) / f.duration -
      audio.reduce((n, a) => n + Number(a.bit_rate), 0);
    basis =
      "Débit vidéo estimé depuis taille/durée moins audio (inclut autres flux et conteneur)";
  }
  if (!(bitrate > 0 && Number.isFinite(bitrate)))
    return { label: "Non évalué", basis: "Débit invalide" };
  // Exposant sous-linéaire : le débit nécessaire ne croît pas comme les pixels.
  const reference =
    5e6 *
    Math.pow((w * h) / (1920 * 1080), 0.75) *
    Math.pow(fps / 30, 0.5) *
    factor;
  const excess = Math.max(0, (bitrate / reference - 1) * 100);
  return {
    score: Math.round(100 * Math.min(1, reference / bitrate)),
    reference: reference / 1000,
    excess,
    label:
      excess <= 25
        ? "Volume raisonnable"
        : excess <= 100
          ? "À examiner"
          : "Volumineux — réencodage à envisager",
    basis,
  };
}
module.exports = { encodingScore };
