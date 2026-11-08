/** Réutiliser Electron installé et son cache, sans second téléchargement par le constructeur. */
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(__dirname, "..");
function run(script, args = []) {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    stdio: "inherit",
  });
  if (r.error) throw r.error;
  if (r.status !== 0)
    throw Error("Préparation de l’application interrompue (" + r.status + ")");
}
if (process.platform !== "darwin")
  throw Error("Construction macOS à lancer sur un Mac.");
run(path.join(root, "node_modules/electron/install.js"));
const distribution = path.join(root, "node_modules/electron/dist");
if (!fs.existsSync(path.join(distribution, "Electron.app")))
  throw Error(
    "Electron local absent. Vérifiez que son téléchargement est autorisé. Les caches ont été conservés.",
  );
console.log("Construction avec la copie locale d’Electron. Caches conservés.");
run(path.join(root, "node_modules/electron-builder/cli.js"), [
  "--mac",
  "dir",
  "--" + process.arch,
  "-c.electronDist=" + distribution,
]);
