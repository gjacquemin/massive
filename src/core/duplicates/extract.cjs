/** Captures du projet duplicate, exécutées avec les outils et l'annulation de Massive. */
const fs = require("node:fs/promises"),
  path = require("node:path");
const { run, binary } = require("../process.cjs");
const { fingerprints } = require("./fingerprint.cjs");
// Distances fixes aux DEUX extrémités : une coupe du début conserve les repères de fin.
function sampleTimes(duration, limit = 16) {
  const count = Math.max(
    1,
    Math.min(Math.max(4, Math.min(64, Math.floor(limit))), Math.ceil(duration)),
  );
  if (count === 1) return [0];
  const end = Math.max(0, duration - Math.min(1, duration / 4)),
    anchors = Math.max(1, Math.floor(count / 3)),
    times = new Set();
  const add = (t) =>
    times.add(Math.round(Math.max(0, Math.min(end, t)) * 1e6) / 1e6);
  for (let i = 0; i < anchors; i++) {
    add(i * 4);
    add(end - i * 4);
  }
  const middle = count - times.size;
  for (let i = 1; i <= middle; i++) add((end * i) / (middle + 1));
  for (let i = 0; times.size < count && i < count * 4; i++)
    add((end * i) / (count * 4 - 1));
  return [...times].sort((a, b) => a - b);
}
function aspect(info) {
  const v = info.video || {},
    sar = (v.sample_aspect_ratio || "1:1").split(":").map(Number);
  let ratio = (info.width / info.height) * (sar[0] / sar[1] || 1);
  const rotation = Number(
    v.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ||
      v.tags?.rotate ||
      0,
  );
  if (Math.abs(rotation) % 180 === 90) ratio = 1 / ratio;
  return ratio;
}
async function extract(info, tmp, o, { signal, emit }) {
  const frames = [],
    rawFile = path.join(tmp, "frames.raw"),
    ratio = aspect(info);
  let preview;
  const invoke = async (args, onLine) => {
    emit({
      type: "log",
      message:
        "$ " +
        [binary("ffmpeg"), ...args]
          .map((x) => "'" + String(x).replaceAll("'", "'\"'\"'") + "'")
          .join(" "),
    });
    return run(binary("ffmpeg"), args, { signal, outputMode: "tail", onLine });
  };
  const base = [
    "-hide_banner",
    "-nostdin",
    "-nostats",
    "-threads",
    "2",
    "-filter_threads",
    "1",
  ];
  const progress = (t) =>
    emit({
      type: "duplicate-detail",
      file: info.path,
      time: t,
      duration: info.duration,
      phase: "Empreintes",
    });
  const add = (raw, t, flags) => {
    const h = fingerprints(raw, ratio);
    if (h.length) {
      frames.push({ t, h, ...flags });
      preview ??= Buffer.from(raw);
    }
  };
  if (o.mode === "quick" && o.quickMethod === "fast") {
    for (const t of sampleTimes(info.duration, o.fastSamples)) {
      if (signal?.aborted) throw Error("Annulé");
      await invoke([
        ...base,
        "-loglevel",
        "error",
        "-y",
        "-ss",
        String(t),
        "-i",
        info.path,
        "-map",
        "0:v:0",
        "-an",
        "-sn",
        "-frames:v",
        "1",
        "-vf",
        "scale=96:96:flags=area,format=gray",
        "-threads",
        "1",
        "-f",
        "rawvideo",
        rawFile,
      ]);
      const raw = await fs.readFile(rawFile);
      if (raw.length !== 9216) throw Error("Capture incomplète à " + t + " s");
      add(raw, t, { sparse: true });
      progress(t);
    }
  } else {
    const times = [];
    let pending = "",
      last = 0;
    const filter =
      o.mode === "deep"
        ? "setpts=PTS-STARTPTS,fps=1:start_time=0:round=near,scale=96:96:flags=area"
        : `setpts=PTS-STARTPTS,scale=96:96:flags=area,select='eq(n,0)+gt(floor(t/4),floor(prev_t/4))+gt(scene,${o.scene})*gte(t-prev_selected_t,0.5)'`;
    await invoke(
      [
        ...base,
        "-loglevel",
        "info",
        "-n",
        "-i",
        info.path,
        "-map",
        "0:v:0",
        "-an",
        "-sn",
        "-vf",
        filter + ",format=gray,showinfo=checksum=0",
        "-fps_mode",
        "vfr",
        "-threads",
        "1",
        "-f",
        "rawvideo",
        rawFile,
      ],
      (chunk) => {
        pending += chunk;
        const lines = pending.split(/[\r\n]/);
        pending = lines.pop();
        for (const line of lines) {
          const m = /showinfo.*\bn:\s*(\d+).*?pts_time:\s*([-+\d.eE]+)/.exec(
            line,
          );
          if (m) {
            times[Number(m[1])] = Number(m[2]);
            if (Date.now() - last > 500) {
              progress(Number(m[2]));
              last = Date.now();
            }
          }
        }
      },
    );
    const handle = await fs.open(rawFile, "r");
    try {
      if ((await handle.stat()).size !== times.length * 9216)
        throw Error("Désynchronisation des images et timecodes");
      for (let i = 0; i < times.length; i++) {
        if (signal?.aborted) throw Error("Annulé");
        if (!Number.isFinite(times[i])) throw Error("Timecode manquant");
        const raw = Buffer.alloc(9216);
        if ((await handle.read(raw, 0, 9216, i * 9216)).bytesRead !== 9216)
          throw Error("Lecture incomplète");
        if (times[i] < info.duration)
          add(raw, times[i], o.mode === "deep" ? {} : { adaptive: true });
        if (i % 16 === 0) {
          progress(times[i]);
          await new Promise((r) => setImmediate(r));
        }
      }
    } finally {
      await handle.close();
    }
  }
  return { frames, preview };
}
module.exports = { extract, sampleTimes, aspect };
