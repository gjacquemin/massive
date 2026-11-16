/**
 * Pont minimal entre la page isolée et Electron.
 * On expose des opérations précises, jamais un accès général à Node.js.
 */
const { contextBridge, ipcRenderer, webUtils } = require("electron");
const call =
  (name) =>
  (...args) =>
    ipcRenderer.invoke(name, ...args);
const dropListeners = new Set();
// Resolve native File objects here, in the preload context. A FileList must not
// cross contextBridge: only serializable paths are delivered to the UI.
window.addEventListener(
  "dragover",
  (event) => {
    if (Array.from(event.dataTransfer?.types || []).includes("Files")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  },
  true,
);
window.addEventListener(
  "drop",
  (event) => {
    const transfer = event.dataTransfer;
    if (
      !Array.from(transfer?.types || []).includes("Files") &&
      !transfer?.files?.length
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    let payload;
    try {
      const paths = Array.from(transfer.files)
        .map((file) => webUtils.getPathForFile(file))
        .filter(Boolean);
      payload = paths.length
        ? { paths }
        : { error: "Le dépôt ne contient aucun fichier local accessible." };
    } catch (error) {
      payload = {
        error: "Impossible de lire les fichiers déposés : " + error.message,
      };
    }
    for (const listener of dropListeners) listener(payload);
  },
  true,
);
contextBridge.exposeInMainWorld("massive", {
  pick: call("pick"),
  finderSelection: call("finder-selection"),
  scan: call("scan"),
  incoming: call("incoming"),
  status: call("status"),
  start: call("start"),
  exportCSV: call("export-csv"),
  duplicatesStart: call("duplicates-start"),
  duplicatesRestore: call("duplicates-restore"),
  duplicatesAction: call("duplicates-action"),
  cancel: call("cancel"),
  stopAfterCurrent: call("stop-after-current"),
  preview: call("preview"),
  black: call("black"),
  scriptRevision: call("script-revision"),
  renamePlan: call("rename-plan"),
  reveal: call("reveal"),
  editScript: call("edit-script"),
  history: call("history"),
  resume: call("resume"),
  onDrop: (fn) => {
    dropListeners.add(fn);
    return () => dropListeners.delete(fn);
  },
  onEvent: (fn) => ipcRenderer.on("event", (_, event) => fn(event)),
});
