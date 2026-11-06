#!/usr/bin/env node
/**
 * Interface en ligne de commande. Sans chemin, analyse le dossier courant ;
 * sans action, propose un menu. Les traitements utilisent le même moteur que la fenêtre.
 */
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const readline = require("node:readline/promises");
const { parseArgs } = require("node:util");
const { collect, inspect } = require("./core/media.cjs");
const { Engine } = require("./core/engine.cjs");
const { planRename } = require("./core/rename.cjs");
async function main() {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      action: { type: "string" },
      recursive: { type: "boolean", short: "r" },
      trash: { type: "boolean" },
      recipe: { type: "string" },
      format: { type: "string" },
      codec: { type: "string" },
      start: { type: "string" },
      end: { type: "string" },
      "trim-end": { type: "string" },
      segments: { type: "string" },
      "split-mode": { type: "string" },
      fast: { type: "boolean" },
      normalize: { type: "boolean" },
      width: { type: "string" },
      height: { type: "string" },
      fit: { type: "string" },
      ratio: { type: "string" },
      script: { type: "string" },
      "date-source": { type: "string" },
      prefix: { type: "string" },
      "keep-original-name": { type: "boolean" },
      utc: { type: "boolean" },
      output: { type: "string" },
      "dry-run": { type: "boolean" },
      help: { type: "boolean", short: "h" },
      "set-icon": { type: "boolean" },
      "thumbnail-time": { type: "string" },
      "keep-thumbnail": { type: "boolean" },
      "audio-copy": { type: "boolean" },
      "audio-track": { type: "string" },
      bitrate: { type: "string" },
      crf: { type: "string" },
      "full-validate": { type: "boolean" },
      hardware: { type: "boolean" },
      remux: { type: "boolean" },
      resume: { type: "string" },
      "custom-encoding": { type: "boolean" },
    },
  });
  if (v.help) {
    console.log(
      `Massive 2 — macOS / Windows\n\nmassive [fichiers ou dossiers...] [options]\nSans chemin : dossier courant. Sans action : menu interactif.\n\n--action convert|trim|concat|split|resize|aspect|thumbnail|audio|image|rename\n-r, --recursive        Inclure les sous-dossiers (désactivé par défaut)\n--trash                Corbeille native après réussite seulement\n--custom-encoding      Spécifier qualité/débits au lieu des défauts FFmpeg\n--codec h264|h265       --crf 22 --hardware --remux\n--start 5 --end 01:30   Début et fin CONSERVÉS\n--trim-end 3           Retirer 3 secondes de fin (si --end absent)\n--fast                 Coupes sans réencodage, aux images clés\n--split-mode chapters|black|manual\n--segments '0-10;12-25' Segments conservés en secondes ou HH:MM:SS\n--normalize            Harmoniser avant concaténation\n--width 1920 --height 1080 --fit contain|cover|stretch\n--ratio 16:9           Ratio d'affichage\n--format mp3|wav|flac|m4a ou jpg|png|webp|tiff|avif\n--bitrate 192 --audio-track 0 --audio-copy\n--thumbnail-time 1 --set-icon --keep-thumbnail\n--script /chemin/regle.cjs (code local de confiance)\n--date-source modified|birth|media --prefix 'Expo ' --utc\n--output /dossier      Sinon à côté des sources\n--recipe options.json --dry-run --full-validate\n--resume /chemin/job-ID.json\n`,
    );
    return;
  }
  let o = v.recipe
    ? JSON.parse(await fs.readFile(path.resolve(v.recipe), "utf8"))
    : {};
  const mapping = {
    action: "action",
    format: "format",
    codec: "codec",
    start: "start",
    end: "end",
    "trim-end": "trimEnd",
    fast: "fast",
    normalize: "normalize",
    width: "width",
    height: "height",
    fit: "fit",
    ratio: "ratio",
    script: "script",
    "date-source": "dateSource",
    prefix: "prefix",
    "keep-original-name": "keepOriginalName",
    utc: "utc",
    output: "outputDir",
    trash: "trash",
    "set-icon": "setIcon",
    "thumbnail-time": "thumbnailTime",
    "keep-thumbnail": "keepThumbnail",
    "audio-copy": "audioCopy",
    "audio-track": "audioTrack",
    bitrate: "bitrate",
    crf: "crf",
    "full-validate": "fullValidate",
    hardware: "hardware",
    remux: "remux",
    "split-mode": "splitMode",
  };
  for (const [k, value] of Object.entries(v))
    if (mapping[k]) o[mapping[k]] = value;
  if (v["custom-encoding"] || v.crf !== undefined || v.bitrate !== undefined)
    o.ffmpegDefaults = false;
  if (v.segments)
    o.segments = v.segments.split(";").map((s) => {
      const [start, end] = s.split("-");
      return { start, end };
    });
  if (o.script) o.renameMode = "custom";
  let files;
  if (v.resume) {
    const j = JSON.parse(await fs.readFile(path.resolve(v.resume), "utf8"));
    if (["rename", "concat"].includes(j.options.action))
      throw new Error(
        "Reprise automatique indisponible pour renommage/concaténation",
      );
    const done = new Set(
      j.results
        .filter((r) => r.status === "done" || r.outputs?.length)
        .map((r) => r.source),
    );
    files = j.paths.filter((p) => !done.has(p));
    o = j.options;
  } else
    files = await collect(
      positionals.length ? positionals : [process.cwd()],
      !!v.recursive,
    );
  if (!files.length) throw new Error("Aucun fichier à traiter");
  if (!o.action) {
    if (!process.stdin.isTTY)
      throw new Error("Indiquez --action en mode non interactif");
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const ask = (s, d) =>
      rl
        .question(`${s}${d !== undefined ? ` [${d}]` : ""} : `)
        .then((x) => x.trim() || d);
    try {
      const acts = [
        "trim",
        "convert",
        "concat",
        "split",
        "resize",
        "aspect",
        "thumbnail",
        "audio",
        "image",
        "rename",
      ];
      console.log(acts.map((a, i) => `${i + 1}. ${a}`).join("\n"));
      o.action = acts[Number(await ask("Action", 1)) - 1];
      if (o.action === "convert")
        o.codec = await ask("Codec h264 / h265", "h264");
      if (o.action === "trim") {
        o.start = await ask("Secondes à retirer au début", "0");
        o.trimEnd = await ask("Secondes à retirer à la fin", "0");
      }
      if (o.action === "split") {
        o.splitMode = await ask("chapters / black / manual", "chapters");
        if (o.splitMode === "manual")
          o.segments = (await ask("Segments 0-10;12-25"))
            .split(";")
            .map((x) => {
              const [start, end] = x.split("-");
              return { start, end };
            });
      }
      if (o.action === "concat")
        o.normalize = (await ask("Harmoniser ? o/n", "o")) === "o";
      if (o.action === "resize") {
        o.width = await ask("Largeur", "1920");
        o.height = await ask("Hauteur", "1080");
        o.fit = await ask("contain / cover / stretch", "contain");
      }
      if (o.action === "aspect") o.ratio = await ask("Ratio", "16:9");
      if (o.action === "audio" || o.action === "image")
        o.format = await ask("Format", o.action === "audio" ? "mp3" : "jpg");
      if (o.action === "thumbnail") {
        o.thumbnailTime = await ask("Timecode", "1");
        o.setIcon =
          (await ask("Appliquer comme icône Finder ? o/n", "o")) === "o";
        o.keepThumbnail = true;
      }
      if (o.action === "rename") {
        o.renameMode = await ask("date / custom", "date");
        if (o.renameMode === "custom")
          o.script = await ask("Chemin du script .cjs");
        else {
          o.dateSource = await ask("modified / birth / media", "modified");
          o.prefix = await ask("Préfixe", "");
        }
      }
      if (!["rename", "thumbnail"].includes(o.action))
        o.trash =
          (await ask(
            "Mettre les originaux à la corbeille après réussite ? o/n",
            "n",
          )) === "o";
    } finally {
      rl.close();
    }
  }
  const valid = [];
  for (const p of files) {
    if (o.action === "rename") {
      valid.push(p);
      continue;
    }
    try {
      const f = await inspect(p);
      if (
        o.action === "image"
          ? f.kind === "image"
          : o.action === "audio"
            ? f.kind === "audio" || f.kind === "video"
            : f.kind === "video"
      )
        valid.push(p);
    } catch (e) {
      console.error("Ignoré :", p, e.message);
    }
  }
  if (!valid.length) throw new Error("Aucun média compatible");
  if (v["dry-run"]) {
    if (o.action === "rename") {
      const list = [];
      for (const p of valid) {
        const s = await fs.stat(p);
        list.push({
          path: p,
          name: path.basename(p),
          mtime: s.mtimeMs,
          birthtime: s.birthtimeMs,
          ...(o.dateSource === "media" ? await inspect(p) : {}),
        });
      }
      console.log(JSON.stringify(await planRename(list, o), null, 2));
    } else console.log(JSON.stringify({ files: valid, options: o }, null, 2));
    return;
  }
  const ctrl = new AbortController();
  process.once("SIGINT", () => ctrl.abort());
  const engine = new Engine({
    onEvent: (e) => {
      if (e.type === "progress")
        process.stderr.write(`\r${Math.round(e.progress * 100)} %   `);
      else if (e.type === "log") console.log("\n" + e.message);
      else if (e.type === "start")
        console.log(`\n${e.index + 1}/${e.total} ${e.source}`);
      else if (e.type === "item")
        console.log(`\n${e.status}: ${e.source}`, e.error || e.outputs);
    },
  });
  const result = await engine.batch(valid, o, { signal: ctrl.signal });
  console.log("\nJournal :", result.journal);
  if (result.error) console.error(result.error);
  if (result.status !== "done") process.exitCode = 1;
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
