/**
 * Collecte des chemins et inspection des médias avec FFprobe ou Sharp.
 * Les segments utilisent des secondes absolues dans la vidéo source.
 */
const fs = require("node:fs/promises");
const path = require("node:path");
const { run, binary } = require("./process.cjs");
const IMAGE = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".tif",
  ".tiff",
  ".avif",
  ".gif",
  ".heic",
  ".heif",
]);
// Parcours non récursif par défaut. Ignore les liens symboliques et les entrées cachées.
async function collect(
  inputs,
  recursive = false,
  { onDirectory, signal } = {},
) {
  const result = [],
    seen = new Set();
  async function visit(p, explicit = false) {
    if (signal?.aborted) throw Error("Annulé");
    p = path.resolve(p);
    const st = await fs.lstat(p);
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) {
      if (seen.has(p)) return;
      seen.add(p);
      onDirectory?.(p);
      const entries = await fs.readdir(p, { withFileTypes: true });
      entries.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      );
      for (const e of entries) {
        if (e.name.startsWith(".")) continue;
        if (e.isFile() || (recursive && e.isDirectory()))
          await visit(path.join(p, e.name));
      }
    } else if (st.isFile() && !seen.has(p)) {
      seen.add(p);
      result.push(p);
    }
  }
  for (const p of inputs) await visit(p, true);
  return result;
}
// Les pochettes audio ne sont pas considérées comme de véritables flux vidéo.
async function inspect(file, { signal } = {}) {
  const st = await fs.stat(file),
    base = {
      path: file,
      name: path.basename(file),
      size: st.size,
      mtime: st.mtimeMs,
      birthtime: st.birthtimeMs,
    };
  if (IMAGE.has(path.extname(file).toLowerCase())) {
    const m = await require("sharp")(file).metadata();
    return {
      ...base,
      kind: "image",
      width: m.width,
      height: m.height,
      format: m.format,
      pages: m.pages || 1,
    };
  }
  const { stdout } = await run(
    binary("ffprobe"),
    [
      "-v",
      "error",
      "-show_format",
      "-show_streams",
      "-show_chapters",
      "-of",
      "json",
      file,
    ],
    { signal },
  );
  const p = JSON.parse(stdout),
    v = p.streams.find(
      (s) => s.codec_type === "video" && !s.disposition?.attached_pic,
    ),
    a = p.streams.filter((s) => s.codec_type === "audio");
  if (!v && !a.length) throw new Error("Aucun flux audio/vidéo exploitable");
  return {
    ...base,
    kind: v ? "video" : "audio",
    duration: Number(p.format.duration || v?.duration || a[0]?.duration || 0),
    width: v?.width,
    height: v?.height,
    formatName: p.format.format_name || "",
    bitRate: Number(p.format.bit_rate) || undefined,
    video: v,
    audio: a,
    streams: p.streams,
    tags: p.format.tags || {},
    chapters: (p.chapters || []).map((c) => ({
      start: Number(c.start_time),
      end: Number(c.end_time),
      title: c.tags?.title || "",
    })),
  };
}
// Accepte les secondes décimales ou un timecode, sans évaluer de code utilisateur.
function seconds(value) {
  if (typeof value === "number") {
    if (Number.isFinite(value) && value >= 0) return value;
    throw new Error("Temps invalide");
  }
  const s = String(value).trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?(?::\d+(?:\.\d+)?){0,2}$/.test(s))
    throw new Error(`Timecode invalide : ${s}`);
  const parts = s.split(":").map(Number);
  if (parts.length > 1 && parts.slice(1).some((x) => x >= 60))
    throw new Error("Minutes/secondes doivent être inférieures à 60");
  return parts.reduce((a, b) => a * 60 + b, 0);
}
function segmentsFor(file, opts) {
  if (opts.action === "trim") {
    const start = seconds(opts.start || 0),
      end =
        opts.end != null && opts.end !== ""
          ? seconds(opts.end)
          : file.duration - seconds(opts.trimEnd || 0);
    return validateSegments([{ start, end }], file.duration);
  }
  return validateSegments(opts.segments || [], file.duration);
}
// Vérifie que chaque intervalle reste dans le média, avec une faible tolérance de durée.
function validateSegments(list, duration) {
  if (!list.length) throw new Error("Aucun segment");
  return list.map((s) => {
    const start = seconds(s.start),
      end = seconds(s.end);
    if (end <= start || end > duration + 0.05)
      throw new Error(
        `Segment hors limites : ${start} → ${end} (durée ${duration})`,
      );
    return { start, end: Math.min(end, duration) };
  });
}
module.exports = { collect, inspect, seconds, segmentsFor, validateSegments };
