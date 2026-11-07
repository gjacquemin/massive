/** Le calcul visuel reste hors du thread Electron. FFmpeg utilise le pool partagé. */
const { parentPort, workerData } = require("node:worker_threads");
const { search } = require("./search.cjs");
const controller = new AbortController();
parentPort.on("message", (m) => {
  if (m === "cancel") controller.abort();
});
search({
  ...workerData,
  signal: controller.signal,
  emit: (event) => parentPort.postMessage(event),
})
  .catch((error) =>
    parentPort.postMessage({ type: "fatal", error: error.message }),
  )
  .finally(() => parentPort.close());
