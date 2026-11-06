/**
 * Exécution du script de renommage dans un thread séparé.
 * Le script est du code local de confiance : le Worker ne constitue pas une sandbox.
 */
// This is your local, trusted code, not a security sandbox. It runs off the UI thread.
const { parentPort, workerData } = require("node:worker_threads");
const path = require("node:path");
const { stamp } = require("./rename.cjs");
(async () => {
  try {
    const fn = require(workerData.script);
    if (typeof fn !== "function")
      throw new Error("Le script doit exporter une fonction");
    const names = [];
    for (let index = 0; index < workerData.files.length; index++) {
      const f = workerData.files[index];
      names.push(
        await fn(
          {
            ...f,
            basename: path.parse(f.path).name,
            ext: path.extname(f.path),
            index,
          },
          { formatDate: stamp },
        ),
      );
    }
    if (names.some((n) => typeof n !== "string"))
      throw new Error("Chaque nom doit être une chaîne sans extension");
    parentPort.postMessage({ names });
  } catch (e) {
    parentPort.postMessage({ error: e.message });
  }
})();
