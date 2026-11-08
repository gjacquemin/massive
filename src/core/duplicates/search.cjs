/** Cache persistant et orchestration. Aucun fichier n'est écrit dans le dossier source. */
const fs = require("node:fs/promises"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { run, binary } = require("../process.cjs");
const { MediaCache, identity } = require("../media-cache.cjs");
const { parallelMap } = require("../pool.cjs");
const { extract } = require("./extract.cjs");
const { exactPair } = require("./exact.cjs");
const { compare, settings } = require("./compare.cjs");
const VERSION = 2;
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
const cacheName = (file, mode, scene, quickMethod = "fast", fastSamples = 16) =>
  hash(
    JSON.stringify([
      file,
      mode,
      mode === "deep" ? null : quickMethod === "scenes" ? scene : fastSamples,
      mode === "deep" ? null : quickMethod,
    ]),
  ) + ".json";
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
  const destination = path.join(
    cacheDir,
    cacheName(file, o.mode, o.scene, o.quickMethod, o.fastSamples),
  );
  const cached = await read(destination);
  if (cached?.version === VERSION && cached.key === key) {
    emit({ type: "log", message: "Cache doublons : " + file });
    return cached;
  }
  const info = await mediaCache.get(file, { signal });
  if (info.kind !== "video") return null;
  const tmp = await fs.mkdtemp(path.join(cacheDir, "extract-"));
  try {
    const { frames, preview } = await extract(info, tmp, o, { signal, emit });
    let thumb;
    if (preview) {
      thumb = hash(file + key) + ".thumb";
      await require("sharp")(preview, {
        raw: { width: 96, height: 96, channels: 1 },
      })
        .jpeg()
        .toFile(path.join(cacheDir, thumb));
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
      quickMethod: o.quickMethod,
      fastSamples: o.fastSamples,
    };
    await atomic(destination, result);
    return result;
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

async function search({
  paths: inputPaths,
  cacheDir,
  options = {},
  emit = () => {},
  signal,
  knownMetadata = [],
}) {
  const o = settings(options);
  await fs.mkdir(cacheDir, { recursive: true });
  if (!Array.isArray(inputPaths) || !inputPaths.length)
    throw Error("Aucune vidéo à analyser");
  // La sélection est explicite : ne jamais parcourir les dossiers voisins.
  const paths = [...new Set(inputPaths.map((p) => path.resolve(p)))];
  const actualCache = await fs.realpath(cacheDir);
  if (
    paths.some((p) => p === actualCache || p.startsWith(actualCache + path.sep))
  )
    throw Error("Le cache de Massive ne peut pas être analysé comme source");
  const session = {
    version: VERSION,
    paths,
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
  progress("Vidéos de la liste", 0, paths.length);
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
                const saveEntry = (record) =>
                  atomic(
                    path.join(
                      cacheDir,
                      cacheName(
                        record.info.path,
                        record.mode,
                        record.scene,
                        record.quickMethod,
                        record.fastSamples,
                      ),
                    ),
                    record,
                  );
                const pair =
                  (await exactPair(previous, entry, {
                    signal,
                    save: saveEntry,
                    emit,
                  })) || (await compare(previous, entry, o, signal));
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
  if (!s || s.version !== VERSION) return null;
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
