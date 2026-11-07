/** Cache persistant et orchestration. Aucun fichier n'est écrit dans le dossier source. */
const fs = require("node:fs/promises"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { run, binary } = require("../process.cjs");
const { collect } = require("../media.cjs");
const { MediaCache, identity } = require("../media-cache.cjs");
const { parallelMap } = require("../pool.cjs");
const { signatures } = require("./signature.cjs");
const { compare, settings } = require("./compare.cjs");
const VERSION = 1;
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
const cacheName = (file, mode, scene) =>
  hash(file + ":" + mode + ":" + scene) + ".json";
async function atomic(file, value) {
  const temp = file + "." + crypto.randomUUID() + ".tmp";
  try {
    await fs.writeFile(temp, JSON.stringify(value));
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}
async function read(file) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return null;
  }
}
async function analyze(
  file,
  cacheDir,
  options,
  { signal, emit = () => {}, mediaCache = new MediaCache() } = {},
) {
  const o = settings(options),
    key = identity(await fs.stat(file));
  const destination = path.join(cacheDir, cacheName(file, o.mode, o.scene));
  const cached = await read(destination);
  if (cached?.version === VERSION && cached.key === key) {
    emit({ type: "log", message: "Cache doublons : " + file });
    return cached;
  }
  const info = await mediaCache.get(file, { signal });
  if (info.kind !== "video") return null;
  const tmp = await fs.mkdtemp(path.join(cacheDir, "extract-"));
  const rawFile = path.join(tmp, "frames.raw");
  const times = [];
  let pending = "",
    lastFeedback = 0;
  // Un seul décodage. Le secours de 8 s couvre aussi les longs plans sans coupe.
  const filter =
    o.mode === "deep"
      ? "fps=1"
      : `select='isnan(prev_selected_t)+gte(t-prev_selected_t,0.5)*gt(scene,${o.scene})+gte(t-prev_selected_t,8)'`;
  const args = [
    "-hide_banner",
    "-nostdin",
    "-nostats",
    "-loglevel",
    "info",
    "-n",
    "-i",
    file,
    "-map",
    "0:v:0",
    "-an",
    "-vf",
    filter + ",scale=160:120,format=gray,showinfo",
    "-fps_mode",
    "vfr",
    "-threads",
    "1",
    "-f",
    "rawvideo",
    rawFile,
  ];
  emit({
    type: "log",
    message:
      "$ " +
      [binary("ffmpeg"), ...args].map((x) => JSON.stringify(x)).join(" "),
  });
  try {
    await run(binary("ffmpeg"), args, {
      signal,
      outputMode: "tail",
      onLine(chunk) {
        pending += chunk;
        const lines = pending.split(/[\r\n]/);
        pending = lines.pop();
        for (const line of lines) {
          const m = line.match(
            /Parsed_showinfo.*\bn:\s*\d+.*pts_time:([\d.e+-]+)/,
          );
          if (m) {
            times.push(Number(m[1]));
            if (Date.now() - lastFeedback > 500) {
              lastFeedback = Date.now();
              emit({
                type: "duplicate-detail",
                file,
                time: Number(m[1]),
                duration: info.duration,
                phase: "Décodage",
              });
            }
          }
        }
      },
    });
    const handle = await fs.open(rawFile, "r"),
      frames = [];
    let thumb;
    try {
      for (let i = 0; i < times.length; i++) {
        if (signal?.aborted) throw Error("Annulé");
        const raw = Buffer.alloc(160 * 120);
        const { bytesRead } = await handle.read(
          raw,
          0,
          raw.length,
          i * raw.length,
        );
        if (bytesRead !== raw.length)
          throw Error("Images extraites incomplètes");
        const views = await signatures(raw);
        if (Date.now() - lastFeedback > 500) {
          lastFeedback = Date.now();
          emit({
            type: "duplicate-detail",
            file,
            time: times[i],
            duration: info.duration,
            phase: "Signatures",
          });
        }
        if (views.length) {
          frames.push({ t: times[i], views });
          if (!thumb) {
            thumb = hash(file + key) + ".thumb";
            await require("sharp")(raw, {
              raw: { width: 160, height: 120, channels: 1 },
            })
              .jpeg()
              .toFile(path.join(cacheDir, thumb));
          }
        }
      }
    } finally {
      await handle.close();
    }
    if (identity(await fs.stat(file)) !== key)
      throw Error("Fichier modifié pendant son analyse");
    const result = {
      version: VERSION,
      key,
      info,
      frames,
      thumb,
      mode: o.mode,
      scene: o.scene,
    };
    await atomic(destination, result);
    return result;
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}
async function search({
  root,
  cacheDir,
  options = {},
  emit = () => {},
  signal,
  knownMetadata = [],
}) {
  const o = settings(options);
  await fs.mkdir(cacheDir, { recursive: true });
  const actualRoot = await fs.realpath(root),
    actualCache = await fs.realpath(cacheDir);
  if (
    actualCache === actualRoot ||
    actualCache.startsWith(actualRoot + path.sep)
  )
    throw Error(
      "Choisissez un dossier qui ne contient pas le cache de Massive.",
    );
  const session = {
    root: actualRoot,
    options: o,
    files: [],
    pairs: [],
    errors: [],
    status: "running",
  };
  const sessionPath = path.join(cacheDir, "session.json");
  let saves = Promise.resolve();
  const save = () => {
    const snapshot = JSON.parse(JSON.stringify(session));
    saves = saves.then(() => atomic(sessionPath, snapshot));
    return saves;
  };
  const progress = (phase, completed, total, file) =>
    emit({
      type: "duplicate-progress",
      phase,
      completed,
      total,
      file,
      errors: session.errors.length,
    });
  const mediaCache = new MediaCache();
  mediaCache.entries = new Map(knownMetadata);
  const analyzed = [];
  let completed = 0,
    comparisons = 0;
  progress("Recherche des fichiers", 0, 0);
  const paths = await collect([actualRoot], true, {
    signal,
    onDirectory: (p) =>
      emit({ type: "log", message: "Dossier doublons : " + p }),
  });
  // Les fichiers non vidéo sont inspectés comme dans l'import standard, sans supposer une extension.
  let comparisonQueue = Promise.resolve();
  try {
    await parallelMap(
      paths,
      o.concurrency,
      async (file) => {
        try {
          progress("Analyse visuelle", completed, paths.length, file);
          const entry = await analyze(file, cacheDir, o, {
            signal,
            emit,
            mediaCache,
          });
          if (entry) {
            const publicInfo = {
              ...entry.info,
              cacheKey: entry.key,
              thumb: entry.thumb,
            };
            session.files.push(publicInfo);
            emit({ type: "duplicate-file", file: publicInfo });
            // Une file de comparaisons évite les courses entre les analyses parallèles.
            comparisonQueue = comparisonQueue.then(async () => {
              for (const previous of analyzed) {
                if (signal?.aborted) return;
                const pair = await compare(previous, entry, o, signal);
                comparisons++;
                progress(
                  "Comparaisons",
                  comparisons,
                  (session.files.length * (session.files.length - 1)) / 2,
                );
                if (pair) {
                  session.pairs.push(pair);
                  emit({ type: "duplicate-pair", pair });
                  await save();
                }
              }
              analyzed.push(entry);
            });
            // Absorber immédiatement le rejet, puis le propager après les tâches actives.
            comparisonQueue.catch(() => {});
          }
        } catch (error) {
          if (!signal?.aborted) {
            session.errors.push({ file, error: error.message });
            emit({
              type: "log",
              message: "Doublons — " + file + " : " + error.message,
            });
          }
        }
        completed++;
        progress("Analyse visuelle", completed, paths.length, file);
        await save();
      },
      { signal },
    );
    await comparisonQueue;
    session.status = signal?.aborted ? "cancelled" : "done";
  } catch (error) {
    session.status = signal?.aborted ? "cancelled" : "error";
    if (!signal?.aborted) session.errors.push({ error: error.message });
  }
  await save();
  await saves;
  emit({ type: "duplicate-done", session });
  return session;
}
async function restore(cacheDir) {
  const s = await read(path.join(cacheDir, "session.json"));
  if (!s) return null;
  const valid = [];
  for (const f of s.files) {
    try {
      if (identity(await fs.stat(f.path)) === f.cacheKey) valid.push(f);
    } catch {}
  }
  s.files = valid;
  s.pairs = s.pairs.filter(
    (p) =>
      valid.some((f) => f.path === p.a) && valid.some((f) => f.path === p.b),
  );
  return s;
}
module.exports = { search, analyze, restore, atomic, read, cacheName };
