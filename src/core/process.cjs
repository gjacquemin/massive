/**
 * Exécution des outils externes, annulation et journal des commandes.
 * Les arguments sont transmis séparément, sans interprétation par un shell.
 */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
function binary(name) {
  const custom = process.env[`MASSIVE_${name.toUpperCase()}`];
  if (custom) return custom;
  if (process.platform === "win32") return name + ".exe";
  for (const dir of ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) return p;
  }
  return name;
}
// No shell: paths, apostrophes and dollar signs remain literal arguments.
function run(
  exe,
  args,
  { signal, onLine, input, maxOutput = 16 * 1024 * 1024 } = {},
) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("Annulé"));
    const child = spawn(exe, args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    let out = "",
      err = "",
      pending = "",
      timer;
    const abort = () => {
      child.kill("SIGTERM");
      timer = setTimeout(() => child.kill("SIGKILL"), 2500);
      timer.unref();
    };
    signal?.addEventListener("abort", abort, { once: true });
    child.stdout.on("data", (b) => {
      out = (out + b).slice(-maxOutput);
      pending += b;
      const lines = pending.split(/[\r\n]/);
      pending = lines.pop();
      lines.forEach((l) => onLine?.(l));
    });
    child.stderr.on("data", (b) => {
      err = (err + b).slice(-maxOutput);
      onLine?.(b.toString());
    });
    child.on("error", done);
    child.on("close", (code) =>
      done(
        code === 0
          ? null
          : new Error(
              signal?.aborted
                ? "Annulé"
                : `${path.basename(exe)} (${code}) : ${err.slice(-4500)}`,
            ),
      ),
    );
    let settled = false;
    function done(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      error ? reject(error) : resolve({ stdout: out, stderr: err });
    }
    child.stdin.on("error", () => {});
    child.stdin.end(input || undefined);
  });
}
async function ffmpeg(args, { signal, onProgress, duration = 0, onLog } = {}) {
  const executable = binary("ffmpeg");
  const argv = [
    "-hide_banner",
    "-nostdin",
    "-nostats",
    "-loglevel",
    "warning",
    "-n",
    "-progress",
    "pipe:1",
    ...args,
  ];
  // Quoting is for a copyable log only; execution still uses spawn without a shell.
  const quote = (value) =>
    /^[a-zA-Z0-9_./:=+,-]+$/.test(String(value))
      ? String(value)
      : "'" + String(value).replaceAll("'", "'\"'\"'") + "'";
  onLog?.("$ " + [executable, ...argv].map(quote).join(" "));
  return run(executable, argv, {
    signal,
    onLine(line) {
      const m = line.match(/^out_time_us=(\d+)/);
      if (m && duration)
        onProgress?.(Math.min(0.99, Number(m[1]) / 1e6 / duration));
      if (
        !/^(frame|fps|stream_|bitrate|total_size|out_time|dup_frames|drop_frames|speed|progress)=?/.test(
          line,
        )
      )
        onLog?.(line);
    },
  });
}
module.exports = { binary, run, ffmpeg };
