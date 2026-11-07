const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { Engine } = require("../src/core/engine.cjs");
const { Metadata } = require("../src/core/metadata.cjs");
const { collect, inspect, seconds } = require("../src/core/media.cjs");
const { run, binary } = require("../src/core/process.cjs");
const { planRename } = require("../src/core/rename.cjs");
let dir, source, audio;
const originalTime = new Date("2007-04-05T12:34:56Z");
test.before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "massive-test-"));
  source = path.join(dir, 'un $dollar "quote" # intact.mp4');
  audio = path.join(dir, "audio.wav");
  await run(binary("ffmpeg"), [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=160x120:rate=25",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:sample_rate=48000",
    "-t",
    "3",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-metadata",
    "creation_time=2001-02-03T04:05:06Z",
    source,
  ]);
  await run(binary("ffmpeg"), [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=880:sample_rate=48000",
    "-t",
    "2",
    audio,
  ]);
  await fs.utimes(source, originalTime, originalTime);
});
test.after(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});
const out = async (n) => {
  const p = path.join(dir, n);
  await fs.mkdir(p, { recursive: true });
  return p;
};
const engine = (meta = new Metadata()) =>
  new Engine({ metadata: meta, cacheDir: path.join(dir, "jobs") });
async function execute(files, o, meta) {
  const result = await engine(meta).batch(files, o);
  assert.equal(result.status, "done", JSON.stringify(result));
  return result.results.flatMap((r) => r.outputs);
}
test("timecodes stricts", () => {
  assert.equal(seconds("01:02:03.5"), 3723.5);
  assert.equal(seconds("2,5"), 2.5);
  assert.throws(() => seconds("-1"));
  assert.throws(() => seconds("00:70"));
  assert.throws(() => seconds("1+2"));
});
test("non-récursif, récursif, liens ignorés et dédoublonnage", async () => {
  const p = await out("collect");
  await fs.writeFile(path.join(p, "a.txt"), "a");
  await fs.mkdir(path.join(p, "sub"));
  await fs.writeFile(path.join(p, "sub", "b.txt"), "b");
  await fs.symlink(p, path.join(p, "loop"));
  assert.equal((await collect([p, p], false)).length, 1);
  assert.equal((await collect([p], true)).length, 2);
});
test("conversion réelle, nom littéral #, métadonnées internes et mtime", async () => {
  const [p] = await execute([source], {
    action: "convert",
    outputDir: await out("converted"),
    fullValidate: true,
  });
  assert.match(path.basename(p), /# intact/);
  assert.equal(
    (await fs.stat(p)).mtime.toISOString(),
    originalTime.toISOString(),
  );
  assert.equal((await inspect(p)).video.codec_name, "h264");
  assert.match((await inspect(p)).tags.creation_time, /2001-02-03/);
});
test("trim précis et split multiples", async () => {
  const [p] = await execute([source], {
    action: "trim",
    start: 0.4,
    end: 1.6,
    outputDir: await out("trim"),
  });
  assert.ok(Math.abs((await inspect(p)).duration - 1.2) < 0.15);
  const list = await execute([source], {
    action: "split",
    segments: [
      { start: 0, end: 1 },
      { start: 1.5, end: 2.7 },
    ],
    outputDir: await out("split"),
  });
  assert.equal(list.length, 2);
});
test("audio extraction copy et conversion WAV → MP3", async () => {
  const [p] = await execute([source], {
    action: "audio",
    audioCopy: true,
    outputDir: await out("audio-copy"),
  });
  assert.equal(path.extname(p), ".m4a");
  assert.equal((await inspect(p)).audio[0].codec_name, "aac");
  const [q] = await execute([audio], {
    action: "audio",
    format: "mp3",
    bitrate: 192,
    outputDir: await out("mp3"),
  });
  assert.equal((await inspect(q)).audio[0].codec_name, "mp3");
});
test("WebP transparent → JPEG, pixels et dates", async () => {
  const image = path.join(dir, "transparent.webp");
  await require("sharp")({
    create: {
      width: 64,
      height: 48,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .webp()
    .toFile(image);
  await fs.utimes(image, originalTime, originalTime);
  const [p] = await execute([image], {
    action: "image",
    format: "jpg",
    background: "#ffffff",
    outputDir: await out("jpg"),
  });
  assert.equal(
    (await fs.stat(p)).mtime.toISOString(),
    originalTime.toISOString(),
  );
  const stats = await require("sharp")(p).stats();
  assert.ok(stats.channels[0].mean > 250);
});
test("resize, ratio et vignette", async () => {
  const [p] = await execute([source], {
    action: "resize",
    width: 320,
    height: 180,
    fit: "contain",
    outputDir: await out("resize"),
  });
  assert.equal((await inspect(p)).width, 320);
  const [r] = await execute([source], {
    action: "aspect",
    ratio: "16:9",
    outputDir: await out("aspect"),
  });
  assert.equal((await inspect(r)).video.display_aspect_ratio, "16:9");
  const [q] = await execute([source], {
    action: "thumbnail",
    thumbnailTime: 0.5,
    outputDir: await out("thumb"),
  });
  assert.equal((await inspect(q)).kind, "image");
});
test("échec FFmpeg : aucune corbeille, original intact", async () => {
  let trashed = false;
  const m = new Metadata({
    trash: async () => {
      trashed = true;
    },
  });
  const failing = engine(m);
  failing.executeFF = () =>
    run(binary("ffmpeg"), ["-this_option_does_not_exist"]);
  const result = await failing.batch([source], {
    action: "convert",
    trash: true,
    outputDir: await out("failure"),
  });
  assert.equal(result.status, "errors");
  assert.equal(trashed, false);
  assert.ok((await fs.stat(source)).size > 0);
});
test("échec métadonnées : aucune sortie publiée ni corbeille", async () => {
  let trashed = false;
  const m = new Metadata({
    trash: async () => {
      trashed = true;
    },
  });
  m.apply = async () => {
    throw Error("metadata failure");
  };
  const dest = await out("metadata-fail");
  const result = await engine(m).batch([audio], {
    action: "audio",
    format: "mp3",
    trash: true,
    outputDir: dest,
  });
  assert.equal(result.status, "errors");
  assert.equal(trashed, false);
  assert.deepEqual(await fs.readdir(dest), []);
});
test("corbeille appelée après validation et publication", async () => {
  let called = false;
  const dest = await out("trash-success");
  const m = new Metadata({
    trash: async (p) => {
      assert.equal(p, audio);
      assert.equal(
        (await fs.readdir(dest)).filter((n) => n.endsWith(".mp3")).length,
        1,
      );
      called = true;
    },
  });
  await execute(
    [audio],
    { action: "audio", format: "mp3", trash: true, outputDir: dest },
    m,
  );
  assert.equal(called, true);
});
test("pas d’écrasement d’une sortie existante", async () => {
  const dest = await out("collision");
  const p = path.join(dest, path.basename(source));
  await fs.writeFile(p, "KEEP");
  const [q] = await execute([source], { action: "convert", outputDir: dest });
  assert.notEqual(q, p);
  assert.equal(await fs.readFile(p, "utf8"), "KEEP");
});
test("concaténation directe avec apostrophe dans le chemin", async () => {
  const second = path.join(dir, "second's.mp4");
  await fs.copyFile(source, second);
  const [p] = await execute([source, second], {
    action: "concat",
    outputDir: await out("concat"),
  });
  assert.ok(Math.abs((await inspect(p)).duration - 6) < 0.2);
});
test("concaténation harmonisée avec clip sans audio et dimensions différentes", async () => {
  const clip = path.join(dir, "silent.mp4");
  await run(binary("ffmpeg"), [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=red:size=120x160:rate=24",
    "-t",
    "1",
    "-c:v",
    "libx264",
    clip,
  ]);
  const [p] = await execute([source, clip], {
    action: "concat",
    normalize: true,
    width: 320,
    height: 180,
    outputDir: await out("normalized"),
  });
  const info = await inspect(p);
  assert.equal(info.width, 320);
  assert.equal(info.audio.length, 1);
  assert.ok(Math.abs(info.duration - 4) < 0.2);
});
test("détection de noirs utilisable comme segments", async () => {
  const clip = path.join(dir, "black.mp4");
  await run(binary("ffmpeg"), [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=white:size=160x120:rate=25:d=3,drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='between(t,1,1.5)'",
    "-c:v",
    "libx264",
    clip,
  ]);
  const seg = await engine().analyzeBlack(clip);
  assert.equal(seg.length, 2);
  assert.ok(seg[0].end > 1 && seg[0].end < 1.6);
});
test("annulation : aucune mise à la corbeille", async () => {
  let called = false;
  const m = new Metadata({
    trash: async () => {
      called = true;
    },
  });
  const ctrl = new AbortController();
  ctrl.abort();
  const result = await engine(m).batch(
    [source],
    { action: "convert", trash: true },
    { signal: ctrl.signal },
  );
  assert.equal(result.status, "cancelled");
  assert.equal(called, false);
});
test("renommage par date : secondes incrémentées, dates inchangées", async () => {
  const p = await out("rename");
  const paths = [path.join(p, "a.txt"), path.join(p, "b.txt")];
  for (const f of paths) {
    await fs.writeFile(f, "test");
    await fs.utimes(f, originalTime, originalTime);
  }
  const outputs = await execute(paths, {
    action: "rename",
    utc: true,
    prefix: "Expo ",
  });
  assert.equal(path.basename(outputs[0]), "Expo 20070405 123456.txt");
  assert.equal(path.basename(outputs[1]), "Expo 20070405 123457.txt");
  for (const f of outputs)
    assert.equal(
      (await fs.stat(f)).mtime.toISOString(),
      originalTime.toISOString(),
    );
});
test("script custom et prévisualisation, traversée de chemin refusée", async () => {
  const p = await out("custom");
  const f = path.join(p, "VID_Hello_World.txt");
  await fs.writeFile(f, "test");
  const script = path.resolve(__dirname, "../examples/rename.custom.cjs");
  const [renamed] = await execute([f], {
    action: "rename",
    renameMode: "custom",
    script,
  });
  assert.equal(path.basename(renamed), "Hello World.txt");
  const bad = path.join(p, "bad.cjs");
  await fs.writeFile(bad, "module.exports = () => '../outside'");
  await assert.rejects(
    () =>
      planRename(
        [{ path: renamed, name: "Hello World.txt", mtime: Date.now() }],
        { renameMode: "custom", script: bad },
      ),
    /invalide/,
  );
});
test("H.265, remux et chapitres", async () => {
  const [h] = await execute([source], {
    action: "convert",
    codec: "h265",
    outputDir: await out("h265"),
  });
  assert.equal((await inspect(h)).video.codec_name, "hevc");
  const [r] = await execute([source], {
    action: "convert",
    remux: true,
    outputDir: await out("remux"),
  });
  assert.equal((await inspect(r)).video.codec_name, "h264");
  const metadata = path.join(dir, "chapters.txt"),
    chaptered = path.join(dir, "chapters.mp4");
  await fs.writeFile(
    metadata,
    ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1000\ntitle=One\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=1000\nEND=3000\ntitle=Two\n",
  );
  await run(binary("ffmpeg"), [
    "-v",
    "error",
    "-i",
    source,
    "-i",
    metadata,
    "-map_metadata",
    "1",
    "-map_chapters",
    "1",
    "-c",
    "copy",
    chaptered,
  ]);
  const parts = await execute([chaptered], {
    action: "split",
    splitMode: "chapters",
    outputDir: await out("chapters-out"),
  });
  assert.equal(parts.length, 2);
  assert.ok((await inspect(parts[0])).duration < 1.2);
});
test("même dossier + corbeille : nom exact, ancien média conservé par la corbeille simulée", async () => {
  const p = await out("replace-exact"),
    src = path.join(p, "Film.MP4"),
    archived = path.join(p, "original-archive.bin");
  await fs.copyFile(source, src);
  await fs.utimes(src, originalTime, originalTime);
  const before = await fs.readFile(src);
  let calls = 0;
  const m = new Metadata({
    trash: async (target) => {
      assert.notEqual(target, src);
      assert.equal(path.basename(target), path.basename(src));
      assert.ok((await inspect(src)).duration < 1.4);
      calls++;
      await fs.rename(target, archived);
    },
  });
  const worker = engine(m),
    ff = worker.executeFF.bind(worker);
  worker.executeFF = async (args, ...rest) => {
    await assert.rejects(() => fs.stat(src), { code: "ENOENT" });
    assert.match(args[args.indexOf("-i") + 1], /\.massive-original-/);
    return ff(args, ...rest);
  };
  const batch = await worker.batch([src], {
    action: "trim",
    start: 0,
    end: 1.2,
    trash: true,
  });
  assert.equal(batch.status, "done", JSON.stringify(batch));
  const result = batch.results[0].outputs[0];
  assert.equal(result, src);
  assert.equal(calls, 1);
  assert.deepEqual(await fs.readFile(archived), before);
  assert.ok((await inspect(result)).duration < 1.4);
  assert.equal(
    (await fs.stat(result)).mtime.toISOString(),
    originalTime.toISOString(),
  );
  assert.equal(
    (await fs.readdir(p)).some((n) => n.includes("(2)")),
    false,
  );
});
test("corbeille décochée : original conservé et suffixe toujours nécessaire", async () => {
  const p = await out("keep-original"),
    src = path.join(p, "Film.mp4");
  await fs.copyFile(source, src);
  const before = await fs.readFile(src);
  const [result] = await execute([src], {
    action: "trim",
    start: 0,
    end: 1,
    trash: false,
  });
  assert.equal(path.basename(result), "Film (2).mp4");
  assert.deepEqual(await fs.readFile(src), before);
});
test("corbeille refusée au même nom : original intact et résultat récupérable", async () => {
  const p = await out("replace-refused"),
    src = path.join(p, "audio.wav");
  await fs.copyFile(audio, src);
  const before = await fs.readFile(src);
  const m = new Metadata({
    trash: async () => {
      throw Error("Corbeille refusée");
    },
  });
  const result = await engine(m).batch([src], {
    action: "audio",
    format: "wav",
    trash: true,
  });
  assert.equal(result.status, "errors");
  const holding = (await fs.readdir(p)).find((n) =>
    n.startsWith(".massive-original-"),
  );
  assert.ok(holding);
  assert.deepEqual(
    await fs.readFile(path.join(p, holding, "audio.wav")),
    before,
  );
  const recovery = result.results[0].outputs[0];
  assert.equal(recovery, src);
  assert.equal((await inspect(recovery)).kind, "audio");
  assert.match(result.results[0].error, /récupération/);
});
test("collision concurrente pendant encodage : conserver le fichier concurrent et l’original", async () => {
  const p = await out("replace-race"),
    src = path.join(p, "audio.wav");
  await fs.copyFile(audio, src);
  const before = await fs.readFile(src);
  let trashed = false;
  const m = new Metadata({
    trash: async () => {
      trashed = true;
    },
  });
  const worker = engine(m),
    ff = worker.executeFF.bind(worker);
  worker.executeFF = async (...args) => {
    const result = await ff(...args);
    await fs.writeFile(src, "CONCURRENT");
    return result;
  };
  const result = await worker.batch([src], {
    action: "audio",
    format: "wav",
    trash: true,
  });
  assert.equal(result.status, "errors");
  assert.equal(trashed, false);
  assert.equal(await fs.readFile(src, "utf8"), "CONCURRENT");
  const holding = (await fs.readdir(p)).find((n) =>
    n.startsWith(".massive-original-"),
  );
  assert.deepEqual(
    await fs.readFile(path.join(p, holding, "audio.wav")),
    before,
  );
});
test("annulation pendant la corbeille : terminer la publication au nom original", async () => {
  const p = await out("replace-cancel"),
    src = path.join(p, "audio.wav"),
    archive = path.join(p, "archive.bin");
  await fs.copyFile(audio, src);
  const ctrl = new AbortController();
  const m = new Metadata({
    trash: async (target) => {
      await fs.rename(target, archive);
      ctrl.abort();
    },
  });
  const result = await engine(m).batch(
    [src],
    { action: "audio", format: "wav", trash: true },
    { signal: ctrl.signal },
  );
  assert.equal(result.results[0].status, "done");
  assert.equal(result.results[0].outputs[0], src);
  assert.equal((await inspect(src)).kind, "audio");
});
test("autre extension avec fichier homonyme existant : ne jamais le remplacer", async () => {
  const p = await out("replace-unrelated"),
    src = path.join(p, "audio.wav"),
    other = path.join(p, "audio.mp3");
  await fs.copyFile(audio, src);
  await fs.writeFile(other, "KEEP");
  const m = new Metadata({
    trash: async (target) => {
      await fs.rename(target, path.join(p, "archive.bin"));
    },
  });
  const [result] = await execute(
    [src],
    { action: "audio", format: "mp3", trash: true },
    m,
  );
  assert.equal(path.basename(result), "audio (2).mp3");
  assert.equal(await fs.readFile(other, "utf8"), "KEEP");
});

test("échec après renommage initial : restaurer automatiquement l’original", async () => {
  const p = await out("restore-after-failure"),
    src = path.join(p, "Film.mp4");
  await fs.copyFile(source, src);
  const before = await fs.readFile(src);
  let trashed = false;
  const m = new Metadata({
    trash: async () => {
      trashed = true;
    },
  });
  const worker = engine(m);
  worker.executeFF = async () => {
    await assert.rejects(() => fs.stat(src), { code: "ENOENT" });
    throw Error("Encoding failed");
  };
  const result = await worker.batch([src], {
    action: "trim",
    start: 0,
    end: 1,
    trash: true,
  });
  assert.equal(result.status, "errors");
  assert.deepEqual(await fs.readFile(src), before);
  assert.equal(trashed, false);
  assert.deepEqual(await fs.readdir(p), ["Film.mp4"]);
});

test("inventaire CSV à partir d’une vraie vidéo FFprobe", async () => {
  const before = await fs.stat(source);
  const info = await inspect(source);
  const csv = require("../src/core/csv.cjs").videoCSV([info]);
  assert.ok(info.bitRate > 0);
  assert.ok(info.formatName.includes("mp4"));
  assert.ok(csv.includes('"h264"'));
  assert.ok(csv.includes('"aac"'));
  assert.ok(csv.includes('"160";"120";"25"'));
  assert.equal((await fs.stat(source)).mtimeMs, before.mtimeMs);
});

test("lot parallèle : deux conversions actives et sorties valides", async () => {
  const p = await out("parallel");
  const a = path.join(p, "a.mp4"),
    b = path.join(p, "b.mp4");
  await fs.copyFile(source, a);
  await fs.copyFile(source, b);
  const worker = engine();
  let active = 0,
    peak = 0;
  const execute = worker.executeFF;
  worker.executeFF = async function (...args) {
    active++;
    peak = Math.max(peak, active);
    try {
      return await execute.apply(this, args);
    } finally {
      active--;
    }
  };
  const result = await worker.batch([a, b], {
    action: "convert",
    concurrency: 2,
    outputDir: path.join(p, "results"),
  });
  assert.equal(result.status, "done");
  assert.equal(peak, 2);
  assert.equal(result.results.length, 2);
  for (const r of result.results)
    assert.equal((await inspect(r.outputs[0])).kind, "video");
});
