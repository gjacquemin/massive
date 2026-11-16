/** Inventaire vidéo : UTF-8 avec BOM, séparateur point-virgule et décimales françaises. */
const path = require("node:path");
const { encodingScore } = require("./encoding-score.cjs");
function numeric(value, digits = 3) {
  const n = Number(value);
  return value !== undefined &&
    value !== null &&
    value !== "" &&
    Number.isFinite(n)
    ? Number(n.toFixed(digits)).toString().replace(".", ",")
    : "";
}
function rate(value) {
  const [n, d = 1] = String(value || "")
    .split("/")
    .map(Number);
  return d && Number.isFinite(n / d) ? n / d : undefined;
}
function cell(value) {
  let text = String(value ?? "");
  // Les titres et chemins sont du texte, jamais des formules de tableur.
  if (/^[\s]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
const columns = [
  "Chemin complet",
  "Taille (Mio)",
  "Durée (secondes)",
  "Débit global (kbit/s)",
  "Largeur (px)",
  "Hauteur (px)",
  "Images par seconde",
  "Sobriété encodage (0–100, indicatif)",
  "Avis volume",
  "Dépassement du repère (%)",
  "Titre",
  "Nom du fichier",
  "Conteneur",
  "Extension",
  "Taille (octets)",
  "Durée (HH:MM:SS.mmm)",
  "Débit vidéo (kbit/s)",
  "Codec vidéo",
  "Profil vidéo",
  "Ratio affichage",
  "Format pixels",
  "Pistes audio",
  "Codecs audio",
  "Débits audio (kbit/s)",
  "Fréquences audio (Hz)",
  "Canaux audio",
  "Langues audio",
  "Pistes sous-titres",
  "Chapitres",
  "Création fichier (ISO)",
  "Modification fichier (ISO)",
  "Date média",
  "Base de calcul sobriété",
  "Débit vidéo de référence (kbit/s)",
  "Tentative de conversion",
  "Erreur"
];
function date(value) {
  return Number.isFinite(value) ? new Date(value).toISOString() : "";
}
function timecode(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const ms = Math.round(seconds * 1000);
  return `${String(Math.floor(ms / 3600000)).padStart(2, "0")}:${String(Math.floor(ms / 60000) % 60).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
}
function videoTable(files) {
  const rows = files.map((f) => {
    if (f.error) {
      // Un fichier illisible n’a pas zéro piste : ses mesures sont inconnues.
      const row = Array(columns.length).fill("");
      row[10] = f.tags?.title || path.parse(f.path).name;
      row[11] = f.name || path.basename(f.path);
      row[0] = f.path;
      row[row.length - 1] = f.error;
      return row;
    }

    const v = f.video || {},
      audio = f.audio || [];
    const efficiency = encodingScore(f);
    const join = (fn) => audio.map(fn).join(" | ");
    return [
      f.path,
      numeric(f.size / 1048576),
      numeric(f.duration),
      numeric(f.bitRate ? f.bitRate / 1000 : undefined),
      f.width ?? "",
      f.height ?? "",
      numeric(rate(v.avg_frame_rate) || rate(v.r_frame_rate)),
      efficiency.score ?? "",
      efficiency.label,
      numeric(efficiency.excess, 1),
      f.tags?.title || path.parse(f.path).name,
      f.name || path.basename(f.path),
      f.formatName || "",
      path.extname(f.path),
      f.size ?? "",
      timecode(f.duration),
      numeric(v.bit_rate ? Number(v.bit_rate) / 1000 : undefined),
      v.codec_name,
      v.profile,
      v.display_aspect_ratio,
      v.pix_fmt,
      audio.length,
      join((a) => a.codec_name || ""),
      join((a) => numeric(a.bit_rate ? Number(a.bit_rate) / 1000 : undefined)),
      join((a) => a.sample_rate || ""),
      join((a) => a.channels ?? ""),
      join((a) => a.tags?.language || ""),
      (f.streams || []).filter((s) => s.codec_type === "subtitle").length,
      f.chapters?.length ?? 0,
      date(f.birthtime),
      date(f.mtime),
      f.tags?.creation_time || v.tags?.creation_time || "",
      efficiency.basis,
      numeric(efficiency.reference),
      f.conversionAttempt || "Non",
      f.error || "",
    ];
  });
  return { columns, rows };
}
function videoCSV(files) {
  const { rows } = videoTable(files);
  return (
    "\uFEFF" +
    [columns, ...rows].map((row) => row.map(cell).join(";")).join("\r\n") +
    "\r\n"
  );
}
module.exports = { videoCSV, videoTable, columns };
