/**
 * Point d’entrée Electron : fenêtre, menus, dialogues et échanges IPC.
 * Le processus principal est seul autorisé à accéder aux fichiers et au moteur.
 */
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  protocol,
  net,
  Menu,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { pathToFileURL } = require("node:url");
const crypto = require("node:crypto");
const { Worker } = require("node:worker_threads");
const { MediaCache } = require("./core/media-cache.cjs");
const mediaCache = new MediaCache();
let duplicateSession = null;
const { Engine } = require("./core/engine.cjs");
const { Metadata } = require("./core/metadata.cjs");
const { collect, inspect } = require("./core/media.cjs");
const { planRename } = require("./core/rename.cjs");
const { run, binary, ffmpeg } = require("./core/process.cjs");
app.setName("Massive");
protocol.registerSchemesAsPrivileged([
  {
    scheme: "massive-media",
    privileges: {
      standard: true,
      secure: true,
      stream: true,
      supportFetchAPI: true,
    },
  },
]);
let win,
  engine,
  controller,
  busy = false,
  scanBusy = false,
  queued = [],
  items = new Map(),
  mediaTokens = new Map(),
  cacheDir;
const previews = new Map();
const dockProgress = require("./core/dock-progress.cjs").createDockProgress(value => {
  if (win && !win.isDestroyed()) win.setProgressBar(value);
});
function emit(event) {
  dockProgress(event);
  if (win && !win.isDestroyed()) win.webContents.send("event", event);
}
// Register before ready: Dock drops can arrive during application startup.
app.on("open-file", (event, file) => {
  event.preventDefault();
  queued.push(file);
  if (win) flush();
});
const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
function queueArguments(argv) {
  if (process.platform === "darwin") return;
  queued.push(
    ...argv
      .slice(app.isPackaged ? 1 : 2)
      .filter((p) => !p.startsWith("-") && path.isAbsolute(p)),
  );
}
queueArguments(process.argv);
app.on("second-instance", (_, argv) => {
  queueArguments(argv);
  flush();
});
function flush() {
  win?.show();
  win?.focus();
  emit({ type: "incoming" });
}
// Le lecteur reçoit un identifiant opaque ; le protocole ne sert que les chemins autorisés.
function token(file) {
  const id = crypto.randomUUID();
  mediaTokens.set(id, file);
  return `massive-media://local/${id}`;
}
// Évite les scans concurrents et ignore les fichiers que l’inspection ne reconnaît pas.
async function scan(paths, recursive, concurrency = 4) {
  if (busy || scanBusy)
    throw new Error("Un traitement ou une analyse est en cours");
  scanBusy = true;
  try {
    return await require("./core/scan.cjs").scanMedia(paths, recursive, {
      emit,
      concurrency,
      inspectFile: (p) => mediaCache.get(p),
      onMedia: (file, info) => items.set(file, info),
    });
  } finally {
    scanBusy = false;
  }
}
async function status() {
  const checks = [];
  for (const name of ["ffmpeg", "ffprobe"])
    try {
      const r = await run(binary(name), ["-version"]);
      checks.push({ name, ok: true, detail: r.stdout.split("\n")[0] });
    } catch (e) {
      checks.push({ name, ok: false, detail: e.message });
    }
  try {
    await engine.meta.ready();
    checks.push({
      name:
        process.platform === "darwin"
          ? "Intégration macOS"
          : "Intégration système",
      ok: true,
      detail:
        process.platform === "darwin"
          ? "Prête"
          : "Fonctions Finder désactivées ; corbeille système disponible",
    });
  } catch (e) {
    checks.push({
      name: "Intégration macOS",
      ok: false,
      detail: "Lancez npm run setup:mac",
    });
  }
  const presetsPath = path.join(cacheDir, "presets.json");
  let presets;
  try {
    presets = JSON.parse(await fs.readFile(presetsPath, "utf8"));
    if (!Array.isArray(presets.sizes) || !Array.isArray(presets.ratios))
      throw Error("Tableaux sizes et ratios requis");
  } catch (e) {
    checks.push({ name: "Presets JSON", ok: false, detail: e.message });
    presets = { sizes: [], ratios: [] };
  }
  return {
    checks,
    platform: process.platform,
    presets,
    presetsPath,
    script: path.join(cacheDir, "rename.custom.cjs"),
  };
}
function selected(paths) {
  if (!Array.isArray(paths) || !paths.length) throw new Error("Sélection vide");
  return paths.map((p) => {
    if (!items.has(p)) throw new Error("Fichier non chargé");
    return items.get(p);
  });
}
// Lance le traitement en arrière-plan afin de laisser l’interface réactive.
async function start(paths, options) {
  if (busy || scanBusy) throw new Error("Une tâche est déjà en cours");
  selected(paths);
  busy = true;
  controller = new AbortController();
  emit({type:"batch-active", paths, action: options.action});
  engine
    .batch(paths, options, { signal: controller.signal })
    .catch((e) => emit({ type: "fatal", error: e.message }))
    .finally(() => {
      busy = false;
      controller = null;
      emit({ type: "idle" });
    });
  return true;
}
app.whenReady().then(async () => {
  cacheDir = app.getPath("userData");
  await fs.mkdir(cacheDir, { recursive: true });
  const helper = app.isPackaged
    ? path.join(process.resourcesPath, "massive-mac")
    : path.resolve(__dirname, "../native/massive-mac");
  engine = new Engine({
    metadata: new Metadata({ helper, trash: (p) => shell.trashItem(p) }),
    cacheDir,
    onEvent: emit,
  });
  const script = path.join(cacheDir, "rename.custom.cjs");
  try {
    await fs.access(script);
  } catch {
    await fs.copyFile(
      app.isPackaged
        ? path.join(process.resourcesPath, "rename.custom.cjs")
        : path.resolve(__dirname, "../examples/rename.custom.cjs"),
      script,
    );
  }
  const presetsFile = path.join(cacheDir, "presets.json");
  try {
    await fs.access(presetsFile);
  } catch {
    await fs.copyFile(
      app.isPackaged
        ? path.join(process.resourcesPath, "presets.json")
        : path.resolve(__dirname, "../resources/presets.json"),
      presetsFile,
    );
  }
  protocol.handle("massive-media", (request) => {
    const p = mediaTokens.get(new URL(request.url).pathname.slice(1));
    if (!p) return new Response("Not found", { status: 404 });
    return require("./core/media-response.cjs")
      .mediaResponse(p, request)
      .catch(() => new Response("Media unavailable", { status: 404 }));
  });
  const dialogPaths = new (require("./core/dialog-paths.cjs").DialogPaths)(
    path.join(cacheDir, "dialog-paths.json"),
    app.getPath("home"),
  );
  ipcMain.handle("finder-selection", () =>
    require("./core/finder.cjs").finderSelection(),
  );
  ipcMain.handle("pick", async (_, type) => {
    const opts =
      type === "script"
        ? {
            properties: ["openFile"],
            filters: [{ name: "JavaScript CommonJS", extensions: ["cjs"] }],
          }
        : type === "output"
          ? { properties: ["openDirectory", "createDirectory"] }
          : type === "folders"
            ? { properties: ["openDirectory", "multiSelections"] }
            : { properties: ["openFile", "multiSelections"] };
    opts.defaultPath = await dialogPaths.initial();
    const r = await dialog.showOpenDialog(win, opts);
    try {
      await dialogPaths.remember(r, type === "folders" || type === "output");
    } catch (error) {
      emit({
        type: "log",
        message: "Impossible de mémoriser le dossier : " + error.message,
      });
    }
    return r.canceled ? [] : r.filePaths;
  });
  // Export documentaire : aucun passage par le moteur ni par la corbeille.
  ipcMain.handle("export-csv", async (_, paths, concurrency = 4) => {
    if (busy || scanBusy) throw new Error("Une tâche est déjà en cours");
    const files = selected(paths).filter((file) => file.kind === "video");
    if (!files.length) throw new Error("Aucune vidéo à exporter");
    busy = true;
    try {
      const choice = await dialog.showSaveDialog(win, {
        title: "Exporter l’inventaire des vidéos",
        defaultPath: path.join(app.getPath("documents"), "Massive-videos.csv"),
        filters: [{ name: "Tableau CSV", extensions: ["csv"] }],
      });
      if (choice.canceled || !choice.filePath) return { canceled: true };
      const destination = /\.csv$/i.test(choice.filePath)
        ? choice.filePath
        : choice.filePath + ".csv";
      if (
        Array.from(items.keys()).some(
          (p) =>
            path.resolve(p).toLowerCase() ===
            path.resolve(destination).toLowerCase(),
        )
      )
        throw new Error("Le CSV ne peut pas remplacer un fichier source");
      let completed = 0;
      const rows = await require("./core/pool.cjs").parallelMap(
        files,
        concurrency,
        async (file, index) => {
          emit({
            type: "csv-progress",
            phase: "file",
            file: file.path,
            index: index + 1,
            total: files.length,
            completed,
          });
          let row;
          try {
            row = { ...await mediaCache.get(file.path),
              conversionAttempt: await new (require("./core/conversion-cache.cjs").ConversionCache)(cacheDir).get(file.path) };
          } catch (error) {
            row = { path: file.path, name: file.name, error: error.message };
          }
          completed++;
          emit({
            type: "csv-progress",
            phase: "progress",
            file: file.path,
            index: index + 1,
            total: files.length,
            completed,
          });
          return row;
        },
      );
      emit({
        type: "csv-progress",
        phase: "write",
        total: files.length,
        completed,
      });
      // Remplacer le fichier CSV lui-même, sans suivre un éventuel lien symbolique.
      const temporary = await fs.mkdtemp(
        path.join(path.dirname(destination), ".massive-csv-"),
      );
      try {
        const staged = path.join(temporary, "export.csv");
        await fs.writeFile(
          staged,
          require("./core/csv.cjs").videoCSV(rows),
          "utf8",
        );
        await fs.rename(staged, destination);
      } finally {
        await fs.rm(temporary, { recursive: true, force: true });
      }
      return {
        path: destination,
        count: rows.length,
        table: require("./core/csv.cjs").videoTable(rows),
        errors: rows.filter((row) => row.error).length,
      };
    } finally {
      busy = false;
      emit({type: "dock-clear"});
    }
  });
  const duplicateCache = path.join(cacheDir, "duplicates");
  await fs.mkdir(duplicateCache, { recursive: true });
  const duplicateFile = (f) => ({
    ...f,
    url: token(f.path),
    thumbUrl: f.thumb ? token(path.join(duplicateCache, f.thumb)) : null,
  });
  const publicSession = (s) =>
    s ? { ...s, files: s.files.map(duplicateFile) } : null;
  ipcMain.handle("duplicates-restore", async () => {
    if (busy || scanBusy) throw Error("Une tâche est déjà en cours");
    duplicateSession = await require("./core/duplicates/search.cjs").restore(
      duplicateCache,
      emit,
    );
    for (const f of duplicateSession?.files || []) items.set(f.path, f);
    return publicSession(duplicateSession);
  });
  ipcMain.handle("duplicates-start", async (_, inputPaths, options) => {
    if (busy || scanBusy) throw Error("Une tâche est déjà en cours");
    const paths = [
      ...new Set(
        selected(inputPaths)
          .filter((f) => ["video", "image"].includes(f.kind))
          .map((f) => f.path),
      ),
    ];
    if (paths.length < 2)
      throw Error(
        "Ajoutez au moins deux vidéos ou images dans la liste de gauche",
      );
    busy = true;
    controller = new AbortController();
    duplicateSession = {
      paths,
      options,
      files: [],
      pairs: [],
      errors: [],
      status: "running",
    };
    let worker;
    try {
      worker = new Worker(path.join(__dirname, "core/duplicates/worker.cjs"), {
        workerData: {
          paths,
          cacheDir: duplicateCache,
          options,
          knownMetadata: [...mediaCache.entries],
        },
      });
    } catch (error) {
      busy = false;
      controller = null;
      throw error;
    }
    controller.signal.addEventListener(
      "abort",
      () => worker.postMessage("cancel"),
      { once: true },
    );
    worker.on("message", (event) => {
      if (event.type === "duplicate-file") {
        duplicateSession.files.push(event.file);
        items.set(event.file.path, event.file);
        mediaCache
          .seed(event.file.path, event.file, event.file.cacheKey)
          .catch(() => {});
        emit({ ...event, file: duplicateFile(event.file) });
        return;
      }
      if (event.type === "duplicate-pair")
        duplicateSession.pairs.push(event.pair);
      if (event.type === "duplicate-done") {
        duplicateSession = event.session;
        emit({ ...event, session: publicSession(duplicateSession) });
        return;
      }
      emit(event);
    });
    worker.once("error", (error) =>
      emit({ type: "fatal", error: error.message }),
    );
    worker.once("exit", (code) => {
      if (code)
        emit({
          type: "fatal",
          error:
            "Analyse doublons interrompue (" +
            code +
            "). Les analyses terminées restent en cache.",
        });
      busy = false;
      controller = null;
      emit({ type: "idle" });
    });
    return true;
  });
  ipcMain.handle("duplicates-action", async (_, file, operation, title) => {
    if (busy || scanBusy) throw Error("Attendez la fin de l’analyse");
    if (!duplicateSession) throw Error("Aucun résultat");
    busy = true;
    try {
      await require("./core/duplicates/actions.cjs").mutate(
        duplicateSession,
        file,
        operation,
        title,
        { metadata: engine.meta, cacheDir: duplicateCache },
      );
      mediaCache.invalidate(file);
      items.delete(file);
      previews.delete(file);
      for (const [id, p] of mediaTokens) if (p === file) mediaTokens.delete(id);
      for (const f of duplicateSession.files) items.set(f.path, f);
      emit({
        type: "log",
        message:
          (operation === "trash" ? "Corbeille : " : "Renommage : ") + file,
      });
      return publicSession(duplicateSession);
    } finally {
      busy = false;
    }
  });
  ipcMain.handle("scan", (_, p, r, c) => scan(p, !!r, c));
  ipcMain.handle("incoming", () => {
    // Ne pas retirer les dépôts tant que le scan ne peut pas les prendre.
    if (busy || scanBusy) return [];
    const p = [...new Set(queued)];
    queued = [];
    return p;
  });
  ipcMain.handle("status", status);
  ipcMain.handle("start", (_, p, o) => start(p, o));
  ipcMain.handle("stop-after-current", () => {
    if (busy && engine) engine.stopAfterCurrent = true;
  });
  ipcMain.handle("cancel", () => {
    controller?.abort();
  });
  // L’aperçu converti est un cache de lecture uniquement ; il ne remplace jamais la source.
  ipcMain.handle("preview", async (_, p, proxy = false) => {
    const f = selected([p])[0];
    if (!proxy) return token(p);
    if (busy)
      throw new Error("Attendez la fin du lot avant de générer un aperçu");
    if (previews.has(p)) return previews.get(p);
    const task = (async () => {
      const dir = path.join(cacheDir, "previews");
      await fs.mkdir(dir, { recursive: true });
      const hash = crypto
        .createHash("sha256")
        .update(`${p}:${f.mtime}:${f.size}`)
        .digest("hex");
      const output = path.join(dir, hash + ".mp4");
      try {
        await fs.access(output);
      } catch {
        const tmp = path.join(dir, hash + "-" + crypto.randomUUID() + ".mp4");
        emit({ type: "log", message: "Création d’un aperçu compatible…" });
        try {
          await ffmpeg(
            [
              "-i",
              p,
              "-map",
              "0:v:0",
              "-map",
              "0:a:0?",
              "-vf",
              "scale=960:-2",
              "-c:v",
              "libx264",
              "-preset",
              "ultrafast",
              "-crf",
              "28",
              "-c:a",
              "aac",
              "-b:a",
              "96k",
              "-movflags",
              "+faststart",
              tmp,
            ],
            { onLog: (message) => emit({ type: "log", message }) },
          );
          await fs.rename(tmp, output);
        } finally {
          await fs.rm(tmp, { force: true });
        }
      }
      return token(output);
    })();
    previews.set(p, task);
    try {
      return await task;
    } catch (e) {
      previews.delete(p);
      throw e;
    }
  });
  ipcMain.handle("black", async (_, p, o) => {
    if (busy) throw new Error("Une tâche est déjà en cours");
    selected([p]);
    busy = true;
    controller = new AbortController();
    try {
      return await engine.analyzeBlack(p, { ...o, signal: controller.signal });
    } finally {
      busy = false;
      controller = null;
      emit({ type: "idle" });
    }
  });
  ipcMain.handle("rename-plan", async (_, p, o) => {
    const list = selected(p);
    if (
      (!o.renamePreset || o.renamePreset === "personal") &&
      o.renameMode !== "custom" &&
      o.dateSource === "media" &&
      list.some((f) => !f.tags?.creation_time && !f.video?.tags?.creation_time)
    )
      throw new Error("Date de prise de vue absente de certains fichiers");
    return planRename(list, o);
  });
  ipcMain.handle("reveal", (_, p) => shell.showItemInFolder(p));
  // Une signature légère détecte aussi les sauvegardes atomiques des éditeurs.
  ipcMain.handle("script-revision", async (_, p) => {
    try {
      const s = await fs.stat(p);
      return `${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
    } catch {
      return "absent";
    }
  });
  ipcMain.handle("edit-script", (_, p) => shell.openPath(p));
  ipcMain.handle("history", async () => {
    const names = (await fs.readdir(cacheDir)).filter((n) =>
      /^job-.*\.json$/.test(n),
    );
    const jobs = [];
    for (const n of names) {
      try {
        const job = JSON.parse(
          await fs.readFile(path.join(cacheDir, n), "utf8"),
        );
        jobs.push(job);
      } catch {}
    }
    return jobs.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  });
  // La reprise ignore les fichiers terminés ou ayant déjà publié une sortie.
  ipcMain.handle("resume", async (_, id) => {
    if (!/^[a-f0-9-]+$/.test(id)) throw new Error("Lot invalide");
    const j = JSON.parse(
      await fs.readFile(path.join(cacheDir, `job-${id}.json`), "utf8"),
    );
    if (j.options.action === "concat" || j.options.action === "rename")
      throw new Error(
        "Pour concaténer ou renommer, rechargez la sélection après vérification des sorties existantes",
      );
    const completed = new Set(
      j.results
        .filter((r) => r.status === "done" || r.outputs?.length)
        .map((r) => r.source),
    );
    const remaining = j.paths.filter((p) => !completed.has(p));
    if (!remaining.length) throw new Error("Aucun fichier restant à reprendre");
    await scan(remaining, false);
    return start(remaining, j.options);
  });
  win = new BrowserWindow({
    width: 1420,
    height: 940,
    minWidth: 1080,
    minHeight: 740,
    backgroundColor: "#101318",
    title: "Massive",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("close", (e) => {
    if (busy) {
      e.preventDefault();
      emit({
        type: "log",
        message: "Annulez le traitement avant de fermer la fenêtre.",
      });
    }
  });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "Massive",
        submenu: [{ role: "about" }, { type: "separator" }, { role: "quit" }],
      },
      {
        label: "Fichier",
        submenu: [
          {
            label: "Ajouter un fichier…",
            accelerator: "CmdOrCtrl+O",
            click: () => emit({ type: "menu-action", id: "add" }),
          },
          {
            label: "Ajouter un dossier…",
            click: () => emit({ type: "menu-action", id: "add-folder" }),
          },
          {
            label: "Ajouter un dossier et ses sous-dossiers…",
            click: () => emit({ type: "menu-action", id: "add-tree" }),
          },
          { type: "separator" },
          {
            label: "Historique",
            click: () => emit({ type: "menu-action", id: "history" }),
          },
          {
            label: "Installation",
            click: () => emit({ type: "menu-action", id: "diagnostic" }),
          },
        ],
      },
      {
        label: "Édition",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      { label: "Fenêtre", submenu: [{ role: "minimize" }, { role: "zoom" }] },
    ]),
  );
  await win.loadFile(path.join(__dirname, "ui/index.html"));
});
app.on("before-quit", (e) => {
  if (busy) {
    e.preventDefault();
    controller?.abort();
    emit({
      type: "log",
      message:
        "Annulation en cours. Quittez à nouveau lorsque le lot est arrêté.",
    });
  }
});
app.on("window-all-closed", () => app.quit());
