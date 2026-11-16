/**
 * Moteur de traitement commun à Electron et à la ligne de commande.
 * Ordre de sécurité : encoder en temporaire → valider → restaurer les métadonnées
 * → publier sans écrasement → mettre la source à la corbeille si demandé.
 */
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { ffmpeg, run, binary } = require("./process.cjs");
const {
  inspect,
  segmentsFor,
  validateSegments,
  seconds,
} = require("./media.cjs");
const { Metadata } = require("./metadata.cjs");
const { planRename } = require("./rename.cjs");
function checkAbort(signal) {
  if (signal?.aborted) throw new Error("Annulé");
}
async function exists(p) {
  try {
    await fs.lstat(p);
    return true;
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
}
// Cherche un nom libre et réserve aussi les noms déjà prévus dans ce lot.
async function unique(dir, stem, ext, reserved = new Set()) {
  for (let n = 0; n < 100000; n++) {
    const p = path.join(dir, stem + (n ? ` (${n + 1})` : "") + ext),
      key = p.normalize("NFC").toLowerCase();
    if (!reserved.has(key) && !(await exists(p))) {
      reserved.add(key);
      return p;
    }
  }
  throw new Error("Impossible de trouver un nom libre");
}
// Keep codec/container choices explicit, leave encoder tuning to FFmpeg by default.
// Le mode par défaut omet la qualité logicielle ; VideoToolbox utilise 5 Mbit/s.
function videoEncoding(o = {}) {
  const custom = o.ffmpegDefaults === false;
  const crf = Number(o.crf ?? 22),
    mbps = Number(o.videoMbps ?? 5);
  if (
    custom &&
    (!Number.isFinite(crf) ||
      crf < 0 ||
      crf > 51 ||
      !Number.isFinite(mbps) ||
      mbps <= 0)
  )
    throw new Error("Qualité vidéo invalide");
  const hardware = process.platform === "darwin" && o.hardware;
  return [
    "-c:v",
    hardware
      ? o.codec === "h265"
        ? "hevc_videotoolbox"
        : "h264_videotoolbox"
      : o.codec === "h265"
        ? "libx265"
        : "libx264",
    ...(hardware
      ? ["-b:v", `${custom ? mbps : 5}M`]
      : custom ? ["-preset", "medium", "-crf", String(crf)] : []),
    ...(String(o.framerate) === "30" ? ["-r", "30"] : []),
    "-pix_fmt",
    "yuv420p",
    ...(o.codec === "h265" ? ["-tag:v", "hvc1"] : []),
  ];
}
function audioEncoding(o = {}) {
  const fmt = o.format || "mp3",
    rate = Number(o.bitrate ?? 192),
    custom = o.ffmpegDefaults === false;
  if (custom && (!Number.isFinite(rate) || rate < 32 || rate > 320))
    throw new Error("Débit audio invalide");
  return [
    "-c:a",
    fmt === "wav"
      ? "pcm_s24le"
      : fmt === "flac"
        ? "flac"
        : fmt === "m4a"
          ? "aac"
          : "libmp3lame",
    ...(custom && !["wav", "flac"].includes(fmt) ? ["-b:a", `${rate}k`] : []),
  ];
}
// Conserve la vidéo, les pistes audio et les sous-titres texte compatibles MP4.
function videoMaps(f, { subtitles = true } = {}) {
  const a = ["-map", "0:v:0", "-map", "0:a?"];
  if (subtitles) {
    for (const s of f.streams || [])
      if (
        s.codec_type === "subtitle" &&
        ["subrip", "ass", "ssa", "mov_text", "webvtt", "text"].includes(
          s.codec_name,
        )
      )
        a.push("-map", `0:${s.index}`);
    a.push("-c:s", "mov_text");
  }
  return a;
}
// Construit le filtre de dimensions : bandes, recadrage centré ou étirement.
function fitFilter(o, f) {
  const w = Number(o.width || 1920),
    h = Number(o.height || 1080);
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 2 ||
    h < 2 ||
    w > 16384 ||
    h > 16384 ||
    w % 2 ||
    h % 2
  )
    throw new Error("Dimensions paires requises, de 2 à 16384");
  const mode = o.fit || "contain";
  if (mode === "stretch") return `scale=${w}:${h},setsar=1`;
  if (mode === "cover")
    return `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1`;
  return `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}
async function commit(temp, dest) {
  // Hard-link publication is exclusive (EEXIST), never overwrites a concurrent file.
  await fs.link(temp, dest);
  await fs.unlink(temp);
}
class Engine {
  constructor({ metadata, cacheDir, onEvent = () => {} } = {}) {
    this.meta = metadata || new Metadata();
    this.cacheDir = cacheDir || require("./platform.cjs").dataDir();
    this.emit = onEvent;
  }
  async executeFF(args, signal, duration) {
    return ffmpeg(args, {
      signal,
      duration,
      onProgress: (p) => this.emit({ type: "progress", progress: p }),
      onLog: (l) => this.emit({ type: "log", message: l }),
    });
  }
  // Détecte les plages noires puis place les coupes au milieu de ces plages.
  async analyzeBlack(file, { threshold = 0.1, minBlack = 0.2, signal } = {}) {
    threshold = Number(threshold);
    minBlack = Number(minBlack);
    if (!(threshold > 0 && threshold < 1 && minBlack > 0))
      throw new Error("Seuils de noir invalides");
    const f = await inspect(file, { signal });
    if (f.kind !== "video") throw new Error("Une vidéo est requise");
    const { stderr } = await this.executeFF(
      [
        "-loglevel",
        "info",
        "-i",
        file,
        "-an",
        "-vf",
        `blackdetect=d=${minBlack}:pix_th=${threshold}`,
        "-f",
        "null",
        "-",
      ],
      signal,
      f.duration,
    );
    const cuts = [0];
    for (const m of stderr.matchAll(
      /black_start:([\d.]+) black_end:([\d.]+) black_duration:([\d.]+)/g,
    )) {
      const cut = (Number(m[1]) + Number(m[2])) / 2;
      if (cut > 0.05 && cut < f.duration - 0.05 && cut > cuts.at(-1) + 0.05)
        cuts.push(cut);
    }
    cuts.push(f.duration);
    return cuts.slice(0, -1).map((start, i) => ({ start, end: cuts[i + 1] }));
  }
  // Contrôle le résultat avant toute publication ou mise à la corbeille.
  async validate(
    temp,
    { kind, duration, accurate = true, fullValidate = false, signal } = {},
  ) {
    const s = await fs.stat(temp);
    if (s.size === 0) throw new Error("Sortie vide");
    const f = await inspect(temp, { signal });
    if (f.kind !== kind)
      throw new Error(`Sortie incorrecte : ${f.kind}, attendu ${kind}`);
    if (
      duration &&
      Math.abs(f.duration - duration) >
        Math.max(accurate ? 0.5 : 3, duration * 0.015)
    )
      throw new Error("Durée de sortie incohérente");
    if (fullValidate && kind !== "image")
      await this.executeFF(
        [
          "-v",
          "error",
          "-xerror",
          "-i",
          temp,
          "-map",
          "0:v?",
          "-map",
          "0:a?",
          "-f",
          "null",
          "-",
        ],
        signal,
        f.duration,
      );
    if (kind === "image") await require("sharp")(temp).stats();
    return f;
  }
  // Libère le nom original avant l’encodage lorsque la sortie doit le réutiliser.
  // En cas d’échec, tente de restaurer la source sans écraser un fichier concurrent.
  async processOne(f, o, signal) {
    const outDir = o.outputDir
      ? path.resolve(o.outputDir)
      : path.dirname(f.path);
    const eligible =
      o.trash &&
      ["convert", "trim", "resize", "aspect", "audio", "image"].includes(
        o.action,
      );
    if (!eligible) return this.processPrepared(f, o, signal);
    await fs.mkdir(outDir, { recursive: true });
    if (
      (await fs.realpath(outDir)) !== (await fs.realpath(path.dirname(f.path)))
    )
      return this.processPrepared(f, o, signal);
    checkAbort(signal);
    const source = f.path,
      meta = await this.meta.snapshot(source);
    const holding = await fs.mkdtemp(
      path.join(path.dirname(source), ".massive-original-"),
    );
    const staged = path.join(holding, path.basename(source));
    let moved = false;
    try {
      await fs.writeFile(
        path.join(holding, "recovery.json"),
        JSON.stringify(
          { original: source, staged, date: new Date().toISOString() },
          null,
          2,
        ),
      );
      await this.meta.assertUnchanged(source, meta);
      checkAbort(signal);
      // Private directory guarantees that rename cannot overwrite an existing file.
      await fs.rename(source, staged);
      moved = true;
      this.emit({
        type: "log",
        message: `Original renommé avant conversion : ${source} → ${staged}`,
      });
      const result = await this.processPrepared(
        { ...f, path: staged },
        { ...o, outputDir: outDir, replacementOriginal: source },
        signal,
      );
      if (result.keptOriginal) {
        // Restaurer le nom libéré sans écraser un éventuel fichier concurrent.
        await fs.link(staged, source);
        await fs.unlink(staged);
        result.outputs = [source];
      }
      return { ...result, source };
    } catch (error) {
      if (moved && (await exists(staged))) {
        try {
          // Exclusive restore: never overwrite a published result or a concurrent file.
          await fs.link(staged, source);
          await fs.unlink(staged);
          this.emit({ type: "log", message: `Original restauré : ${source}` });
        } catch (restoreError) {
          error.recoveryOriginal = staged;
          error.message += ` — Original conservé pour récupération : ${staged}`;
        }
      }
      throw error;
    } finally {
      if (!(await exists(staged)))
        await fs.rm(holding, { recursive: true, force: true });
    }
  }
  // Produit les sorties dans un répertoire temporaire du dossier de destination.
  // Les liens physiques assurent une publication exclusive sur le même volume.
  async processPrepared(f, o, signal) {
    checkAbort(signal);
    const original = await this.meta.snapshot(f.path);
    await this.meta.assertUnchanged(f.path, original);
    const outDir = o.outputDir
      ? path.resolve(o.outputDir)
      : path.dirname(f.path);
    await fs.mkdir(outDir, { recursive: true });
    const work = await fs.mkdtemp(path.join(outDir, ".massive-"));
    const pending = [],
      published = [];
    const base = path.parse(f.path).name;
    const make = async (ext, suffix = "") => {
      const exact =
        o.replacementOriginal &&
        !suffix &&
        ext.toLowerCase() === path.extname(o.replacementOriginal).toLowerCase();
      const dest = exact
        ? o.replacementOriginal
        : await unique(outDir, base + suffix, ext);
      const temp = path.join(work, crypto.randomUUID() + ext);
      const item = { dest, temp };
      pending.push(item);
      return item;
    };
    let iconOnly = false;
    try {
      if (o.action === "image") {
        if (f.kind !== "image") throw new Error("Une image est requise");
        if (f.pages > 1)
          throw new Error(
            "Image animée/multipage : conversion refusée pour éviter de perdre des images",
          );
        const fmt = o.format || "jpg";
        if (!["jpg", "png", "webp", "tiff", "avif"].includes(fmt))
          throw new Error("Format image invalide");
        const quality = Number(o.quality || 90);
        if (!Number.isInteger(quality) || quality < 1 || quality > 100)
          throw new Error("Qualité image invalide");
        const item = await make("." + fmt);
        let img = require("sharp")(f.path).autoOrient().keepMetadata();
        const size = require("./image-size.cjs").imageSize(o);
        if (size) img = img.resize(size);
        if (fmt === "jpg")
          img = img.flatten({ background: o.background || "#ffffff" });
        await img
          .toFormat(fmt === "jpg" ? "jpeg" : fmt, { quality })
          .toFile(item.temp);
        item.expect = { kind: "image" };
      } else if (o.action === "audio") {
        if (!f.audio?.length) throw new Error("Aucune piste audio");
        const index = Number(o.audioTrack || 0);
        if (!Number.isInteger(index) || !f.audio[index])
          throw new Error("Piste audio introuvable");
        let ext = "." + (o.format || "mp3");
        if (![".mp3", ".wav", ".flac", ".m4a"].includes(ext))
          throw new Error("Format audio invalide");
        if (o.audioCopy) {
          const codecs = {
            aac: ".m4a",
            mp3: ".mp3",
            flac: ".flac",
            opus: ".opus",
            vorbis: ".ogg",
            pcm_s16le: ".wav",
            pcm_s24le: ".wav",
            alac: ".m4a",
          };
          ext = codecs[f.audio[index].codec_name];
          if (!ext)
            throw new Error("Copie audio non prise en charge pour ce codec");
        }
        const item = await make(ext);
        await this.executeFF(
          [
            "-i",
            f.path,
            "-map",
            `0:a:${index}`,
            "-vn",
            "-map_metadata",
            "0",
            ...(o.audioCopy ? ["-c:a", "copy"] : audioEncoding(o)),
            item.temp,
          ],
          signal,
          f.duration,
        );
        item.expect = { kind: "audio", duration: f.duration };
      } else if (o.action === "thumbnail") {
        if (f.kind !== "video") throw new Error("Une vidéo est requise");
        const at = seconds(o.thumbnailTime ?? 1);
        if (at >= f.duration)
          throw new Error("Timecode de vignette hors vidéo");
        const item = await make(".jpg", " vignette");
        await this.executeFF(
          [
            "-ss",
            String(at),
            "-i",
            f.path,
            "-frames:v",
            "1",
            "-q:v",
            "2",
            item.temp,
          ],
          signal,
          0,
        );
        item.expect = { kind: "image" };
        iconOnly = !!o.setIcon && !o.keepThumbnail;
      } else {
        if (f.kind !== "video") throw new Error("Une vidéo est requise");
        if (o.action === "trim" || o.action === "split") {
          let segments =
            o.action === "split" && o.splitMode === "chapters"
              ? validateSegments(f.chapters, f.duration)
              : o.action === "split" && o.splitMode === "black"
                ? await this.analyzeBlack(f.path, { ...o, signal })
                : segmentsFor(f, o);
          for (let i = 0; i < segments.length; i++) {
            checkAbort(signal);
            const seg = segments[i],
              item = await make(
                ".mp4",
                o.action === "split"
                  ? ` ${String(i + 1).padStart(3, "0")}`
                  : "",
              );
            await this.executeFF(
              [
                "-ss",
                String(seg.start),
                "-i",
                f.path,
                "-t",
                String(seg.end - seg.start),
                ...videoMaps(f),
                "-map_metadata",
                "0",
                "-map_chapters",
                "-1",
                ...(o.fast && String(o.framerate) !== "30"
                  ? ["-c:v", "copy", "-c:a", "copy"]
                  : [
                      ...videoEncoding(o),
                      "-vf",
                      "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                      ...audioEncoding({ ...o, format: "m4a" }),
                    ]),
                "-movflags",
                "+faststart",
                item.temp,
              ],
              signal,
              seg.end - seg.start,
            );
            item.expect = {
              kind: "video",
              duration: seg.end - seg.start,
              accurate: !o.fast || String(o.framerate) === "30",
            };
          }
        } else {
          if (!["convert", "resize", "aspect"].includes(o.action))
            throw new Error("Action inconnue");
          const item = await make(".mp4");
          const filters =
            o.action === "resize"
              ? ["-vf", fitFilter(o, f)]
              : o.action === "aspect"
                ? ["-aspect", String(o.ratio || "16:9")]
                : ["-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2"];
          if (
            o.action === "aspect" &&
            !/^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(o.ratio || "16:9")
          )
            throw new Error("Ratio invalide");
          await this.executeFF(
            [
              "-i",
              f.path,
              ...videoMaps(f),
              "-map_metadata",
              "0",
              "-map_chapters",
              "0",
              ...(o.remux &&
              o.action === "convert" &&
              String(o.framerate) !== "30"
                ? ["-c:v", "copy", "-c:a", "copy"]
                : [
                    ...filters,
                    ...videoEncoding(o),
                    ...audioEncoding({ ...o, format: "m4a" }),
                  ]),
              "-movflags",
              "+faststart",
              item.temp,
            ],
            signal,
            f.duration,
          );
          item.expect = { kind: "video", duration: f.duration };
        }
      }
      // Entire split is validated before publishing anything or disposing of its source.
      for (const item of pending) {
        checkAbort(signal);
        await this.validate(item.temp, {
          ...item.expect,
          fullValidate: o.fullValidate,
          signal,
        });
        await this.meta.apply(item.temp, original);
      }
      await this.meta.assertUnchanged(f.path, original);
      checkAbort(signal);
      if (o.action === "convert" && o.keepSmallerOriginal !== false) {
        const convertedSize = (await Promise.all(pending.map(item => fs.stat(item.temp))))
          .reduce((sum, stat) => sum + stat.size, 0);
        if (convertedSize > f.size) {
          this.emit({ type: "log", message: "Conversion plus volumineuse : original conservé." });
          return { status: "done", source: f.path, outputs: [f.path],
            keptOriginal: true, replaced: false, convertedSize };
        }
      }
      if (o.action === "thumbnail" && o.setIcon) {
        try {
          await this.meta.icon(f.path, pending[0].temp);
        } finally {
          await this.meta.apply(f.path, original, { preserveIcon: false });
        }
      }
      if (!iconOnly) {
        for (const item of pending) {
          checkAbort(signal);
          await fs.link(item.temp, item.dest);
          published.push(item.dest);
          await fs.unlink(item.temp);
        }
      }
      if (o.trash && o.action !== "thumbnail") {
        await this.meta.assertUnchanged(f.path, original);
        checkAbort(signal);
        await this.meta.trash(f.path);
      }
      return {
        status: "done",
        source: f.path,
        outputs: published,
        ...(o.action === "convert" ? { replaced: !!o.trash, keptOriginal: false } : {}),
        icon: !!o.setIcon,
      };
    } catch (e) {
      e.outputs = published;
      throw e;
    } finally {
      await fs.rm(work, { recursive: true, force: true });
    }
  }
  // Suit l’ordre fourni par l’interface. L’harmonisation rend les clips compatibles ;
  // sinon, les flux doivent déjà être compatibles pour une simple concaténation.
  async concatenate(files, o, signal) {
    if (files.length < 2 || files.some((f) => f.kind !== "video"))
      throw new Error("Sélectionnez au moins deux vidéos");
    const metas = [];
    for (const f of files) metas.push(await this.meta.snapshot(f.path));
    const outDir = o.outputDir
      ? path.resolve(o.outputDir)
      : path.dirname(files[0].path);
    await fs.mkdir(outDir, { recursive: true });
    const work = await fs.mkdtemp(path.join(outDir, ".massive-")),
      published = [];
    const dest = await unique(
      outDir,
      path.parse(files[0].path).name + " concat",
      ".mp4",
    );
    try {
      const clips = [];
      if (o.normalize || String(o.framerate) === "30") {
        for (let i = 0; i < files.length; i++) {
          const f = files[i],
            out = path.join(work, `clip-${i}.mp4`),
            args = ["-i", f.path];
          if (!f.audio.length)
            args.push(
              "-f",
              "lavfi",
              "-i",
              "anullsrc=channel_layout=stereo:sample_rate=48000",
            );
          args.push(
            "-map",
            "0:v:0",
            "-map",
            f.audio.length ? "0:a:0" : "1:a:0",
            "-vf",
            fitFilter(
              { ...o, width: o.width || 1920, height: o.height || 1080 },
              f,
            ) + ",fps=30",
            ...videoEncoding(o),
            ...audioEncoding({ ...o, format: "m4a" }),
            "-ar",
            "48000",
            "-ac",
            "2",
            "-t",
            String(f.duration),
            "-map_chapters",
            "-1",
            out,
          );
          await this.executeFF(args, signal, f.duration);
          clips.push(out);
        }
      } else {
        const signature = (f) =>
          JSON.stringify(
            f.streams
              .filter(
                (s) => s.codec_type === "video" || s.codec_type === "audio",
              )
              .map((s) => [
                s.codec_type,
                s.codec_name,
                s.profile,
                s.width,
                s.height,
                s.pix_fmt,
                s.sample_rate,
                s.channels,
                s.channel_layout,
                s.time_base,
                s.r_frame_rate,
                s.extradata_size,
              ]),
          );
        if (files.some((f) => signature(f) !== signature(files[0])))
          throw new Error(
            "Flux différents : activez « Harmoniser les vidéos »",
          );
        // Safe relative ASCII paths avoid ffconcat quote/newline injection.
        for (let i = 0; i < files.length; i++) {
          const out = path.join(
            work,
            `clip-${i}${path.extname(files[i].path)}`,
          );
          if (process.platform === "win32")
            await fs.copyFile(files[i].path, out);
          else await fs.symlink(files[i].path, out);
          clips.push(out);
        }
      }
      const list = path.join(work, "concat.txt");
      await fs.writeFile(
        list,
        clips.map((p) => `file '${path.basename(p)}'`).join("\n"),
      );
      const temp = path.join(work, "result.mp4"),
        duration = files.reduce((n, f) => n + f.duration, 0);
      await this.executeFF(
        [
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          list,
          "-i",
          files[0].path,
          "-map",
          "0:v:0",
          "-map",
          "0:a?",
          "-map_metadata",
          "1",
          "-map_chapters",
          "-1",
          "-c",
          "copy",
          "-movflags",
          "+faststart",
          temp,
        ],
        signal,
        duration,
      );
      await this.validate(temp, {
        kind: "video",
        duration,
        fullValidate: o.fullValidate,
        signal,
      });
      const meta = structuredClone(metas[0]);
      if (meta.mac)
        meta.mac.tags = [...new Set(metas.flatMap((m) => m.mac?.tags || []))];
      await this.meta.apply(temp, meta);
      for (let i = 0; i < files.length; i++)
        await this.meta.assertUnchanged(files[i].path, metas[i]);
      checkAbort(signal);
      await commit(temp, dest);
      published.push(dest);
      if (o.trash) {
        for (let i = 0; i < files.length; i++) {
          checkAbort(signal);
          await this.meta.assertUnchanged(files[i].path, metas[i]);
          await this.meta.trash(files[i].path);
        }
      }
      return {
        status: "done",
        source: files.map((f) => f.path).join("\n"),
        outputs: published,
      };
    } catch (e) {
      e.outputs = published;
      throw e;
    } finally {
      await fs.rm(work, { recursive: true, force: true });
    }
  }
  // Applique le plan validé en conservant les métadonnées des fichiers.
  async rename(files, o, signal) {
    const plan = await planRename(files, o);
    const result = [];
    for (const item of plan) {
      checkAbort(signal);
      if (item.from === item.to) {
        result.push({ status: "done", source: item.from, outputs: [item.to] });
        continue;
      }
      const meta = await this.meta.snapshot(item.from);
      await this.meta.assertUnchanged(item.from, meta);
      // Link first; original survives a metadata failure. Local regular files only.
      await fs.link(item.from, item.to);
      try {
        await this.meta.apply(item.to, meta);
        await this.meta.assertUnchanged(item.from, meta);
        await fs.unlink(item.from);
      } catch (e) {
        await fs.unlink(item.to).catch(() => {});
        throw e;
      }
      const r = { status: "done", source: item.from, outputs: [item.to] };
      result.push(r);
      this.emit({ type: "item", ...r });
    }
    return result;
  }
  // Orchestre le lot et écrit un journal après chaque résultat pour permettre la reprise.
  async batch(paths, opts, { signal } = {}) {
    this.stopAfterCurrent = false;
    await this.meta.ready();
    await fs.mkdir(this.cacheDir, { recursive: true });
    const id = crypto.randomUUID();
    const journal = path.join(this.cacheDir, `job-${id}.json`);
    const state = {
      id,
      date: new Date().toISOString(),
      paths,
      options: opts,
      status: "running",
      results: [],
    };
    const save = async () => {
      await fs.writeFile(journal + ".tmp", JSON.stringify(state, null, 2));
      await fs.rename(journal + ".tmp", journal);
    };
    await save();
    try {
      if (opts.action === "rename") {
        const files = [];
        for (const p of paths) {
          const s = await fs.stat(p);
          files.push({
            path: p,
            name: path.basename(p),
            mtime: s.mtimeMs,
            birthtime: s.birthtimeMs,
            ...(opts.dateSource === "media"
              ? await inspect(p, { signal })
              : {}),
          });
        }
        // Persist each rename as it succeeds, so interruption never hides completed moves.
        const originalEmit = this.emit;
        let writes = Promise.resolve();
        this.emit = (e) => {
          originalEmit(e);
          if (e.type === "item") {
            state.results.push(e);
            writes = writes.then(save);
          }
        };
        try {
          const results = await this.rename(files, opts, signal);
          await writes;
          state.results = results;
        } finally {
          this.emit = originalEmit;
          await writes;
        }
      } else if (opts.action === "concat") {
        const files = [];
        for (const p of paths) files.push(await inspect(p, { signal }));
        state.results.push(await this.concatenate(files, opts, signal));
        this.emit({ type: "item", ...state.results[0] });
      } else {
        let completed = 0,
          writes = Promise.resolve();
        const active = new Map(),
          locks = new Map();
        await require("./pool.cjs").parallelMap(
          paths,
          opts.concurrency,
          async (source, i) => {
            // Les sources homonymes du même dossier de sortie sont traitées en série.
            const key = path
              .join(
                opts.outputDir || path.dirname(source),
                path.parse(source).name,
              )
              .normalize("NFC")
              .toLowerCase();
            const previous = locks.get(key) || Promise.resolve();
            let release;
            const gate = new Promise((resolve) => {
              release = resolve;
            });
            locks.set(
              key,
              previous.then(() => gate),
            );
            await previous;
            if (this.stopAfterCurrent) { release(); return; }
            let result, initialSize;
            try {
              checkAbort(signal);
              active.set(source, 0);
              const report = () =>
                this.emit({
                  type: "batch-progress",
                  completed,
                  total: paths.length,
                  active: Array.from(active, ([source, progress]) => ({
                    source,
                    progress,
                  })),
                  progress:
                    (completed +
                      Array.from(active.values()).reduce((a, b) => a + b, 0)) /
                    paths.length,
                });
              report();
              const worker = new Engine({
                metadata: this.meta,
                cacheDir: this.cacheDir,
                onEvent: (event) => {
                  if (event.type === "progress") {
                    active.set(source, event.progress);
                    report();
                  } else this.emit({ ...event, source });
                },
              });
              worker.executeFF = this.executeFF.bind(worker);
              const file = await inspect(source, { signal });
              initialSize = file.size;
              result = await worker.processOne(
                file,
                { ...opts, ...(opts.perFile?.[source] || {}) },
                signal,
              );
            } catch (error) {
              result = {
                status: signal?.aborted ? "cancelled" : "error",
                source,
                error: error.message,
                outputs: error.outputs || [],
              };
            } finally {
              release();
            }
            if (opts.action === "convert") {
              // Mesurer la source avant traitement : elle peut ensuite partir à la corbeille.
              result.initialSize = initialSize;
              if (result.status === "done" && !result.keptOriginal) {
                try {
                  const stats = await Promise.all(result.outputs.map(p => fs.stat(p)));
                  result.convertedSize = stats.reduce((sum, stat) => sum + stat.size, 0);
                } catch {
                  // Une mesure indisponible ne transforme pas une conversion réussie en échec.
                  result.convertedSize = null;
                }
              }
            }
            if (opts.action === "convert") {
              try { await new (require("./conversion-cache.cjs").ConversionCache)(this.cacheDir).record(result); }
              catch (error) { this.emit({type:"log", message:"Cache de conversion non enregistré : " + error.message}); }
            }
            active.delete(source);
            completed++;
            state.results.push(result);
            this.emit({ type: "item", ...result });
            this.emit({
              type: "batch-progress",
              completed,
              total: paths.length,
              active: Array.from(active, ([source, progress]) => ({
                source,
                progress,
              })),
              progress:
                (completed +
                  Array.from(active.values()).reduce((a, b) => a + b, 0)) /
                paths.length,
            });
            // Les écritures du journal restent séquentielles même si les traitements ne le sont pas.
            writes = writes.then(save);
            await writes;
          },
          { signal, shouldStop: () => this.stopAfterCurrent },
        );
        await writes;
      }
      state.status = signal?.aborted
        ? "cancelled"
        : this.stopAfterCurrent && state.results.length < paths.length && !["concat", "rename"].includes(opts.action)
          ? "stopped"
          : state.results.some((r) => r.status === "error")
          ? "errors"
          : "done";
    } catch (e) {
      state.status = signal?.aborted ? "cancelled" : "error";
      state.error = e.message;
      if (e.outputs) state.outputs = e.outputs;
    }
    await save();
    this.emit({ type: "finished", ...state, journal });
    return { ...state, journal };
  }
}
module.exports = {
  Engine,
  unique,
  videoEncoding,
  audioEncoding,
  fitFilter,
  commit,
};
