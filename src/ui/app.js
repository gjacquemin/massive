/**
 * Interface de Massive : sélection des médias, édition et lancement des lots.
 * Les chemins identifient les fichiers ; les réglages de coupe sont conservés par fichier.
 * Les accès disque et les traitements passent exclusivement par window.massive (preload).
 */
"use strict";
const api = window.massive,
  $ = (id) => document.getElementById(id);
const state = {
  files: [],
  fileJobs: new Map(),
  batchPaths: [],
  batchAction: null,
  current: null,
  edits: {},
  busy: false,
  outputDir: "",
  script: "",
  segment: -1,
  previewSequence: 0,
  defaultRemoval: null,
  platform: "darwin",
  presets: { sizes: [], ratios: [] },
};
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const sec = (s) => {
  const v = String(s).trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?(?::\d+(?:\.\d+)?){0,2}$/.test(v))
    throw Error("Timecode invalide : " + v);
  const p = v.split(":").map(Number);
  if (p.length > 1 && p.slice(1).some((x) => x >= 60))
    throw Error("Timecode invalide");
  return p.reduce((a, b) => a * 60 + b, 0);
};
const tc = (n) => {
  n = Math.max(0, Number(n) || 0);
  return `${String(Math.floor(n / 3600)).padStart(2, "0")}:${String(Math.floor(n / 60) % 60).padStart(2, "0")}:${(n % 60).toFixed(3).padStart(6, "0")}`;
};
const current = () => state.files.find((f) => f.path === state.current);
// Crée à la demande les réglages du fichier sélectionné, sans toucher aux autres médias.
function edit() {
  const f = current();
  if (!f) return null;
  return (state.edits[f.path] ??= state.defaultRemoval
    ? {
        start: state.defaultRemoval.start,
        end: Math.max(0, f.duration - state.defaultRemoval.end),
        segments: [],
      }
    : { start: 0, end: f.duration || 0, segments: [] });
}
function log(message, cls = "") {
  const el = document.createElement("div");
  el.textContent = message;
  el.className = cls;
  $("log").append(el);
  while ($("log").children.length > 350) $("log").firstChild.remove();
  $("log").scrollTop = $("log").scrollHeight;
}
// Transforme les erreurs des actions d’interface en messages visibles dans le journal.
function guard(fn) {
  return async (...args) => {
    try {
      await fn(...args);
    } catch (e) {
      log(e.message, "log-error");
      $("status").textContent = "À vérifier";
    }
  };
}
function encodingState() {
  const forcedRate = $("opt-framerate")?.value === "30";
  for (const key of ["fast", "remux", "normalize"]) {
    const control = $("opt-" + key);
    if (!control) continue;
    if (forcedRate) control.checked = key === "normalize";
    control.disabled = state.busy || forcedRate;
  }
  const defaults = $("opt-ffmpegDefaults")?.checked;
  for (const name of ["crf", "videoMbps", "bitrate"])
    if ($("opt-" + name)) $("opt-" + name).disabled = state.busy || defaults;
  if ($("crf-value")) $("crf-value").textContent = $("opt-crf").value;
}
// Verrouille les commandes qui pourraient modifier un lot pendant son exécution.
function setBusy(b) {
  state.busy = b;
  if (!b) $("stop-after-current").disabled = true;
  $("concurrency").disabled = b;
  $("run").disabled = b;
  $("cancel").disabled = !b || !!state.scanning;
  for (const id of [
    "add",
    "add-folder",
    "add-paths",
    "clear",
    "action",
    "add-tree",
    "finder-selection",
    "output",
    "reset-output",
  ])
    $(id).disabled = b;
  document
    .querySelectorAll(
      "#settings input,#settings select,#settings button,#process-settings input,#process-settings select,#process-settings button,#editor input,#editor button",
    )
    .forEach((e) => (e.disabled = b));
  $("trash").disabled =
    b ||
    ["rename", "thumbnail", "csv", "duplicates"].includes($("action").value);
  document.querySelectorAll("[data-action]").forEach((el) => (el.disabled = b));
  $("status").textContent = b ? "Traitement en cours" : "Prêt";
  document
    .querySelectorAll("#duplicates button,#duplicates input,#duplicates select")
    .forEach((el) => (el.disabled = b));
  encodingState();
  if ($("opt-imageSize")) {
    const updateSize = () => {
      const mode = $("opt-imageSize").value;
      $("opt-imageWidth").closest("label").hidden = ![
        "width",
        "contain",
      ].includes(mode);
      $("opt-imageHeight").closest("label").hidden = ![
        "height",
        "contain",
      ].includes(mode);
    };
    $("opt-imageSize").onchange = updateSize;
    updateSize();
  }
}
// Les états suivent les chemins, indépendamment de la sélection et des rafraîchissements.
function fileJobMarkup(path) {
  const job = state.fileJobs.get(path);
  if (!job) return "";
  if (job.status === "done") return '<span class="file-done" title="Traitement réussi">✓ Traité</span>';
  if (job.status === "error") return '<span class="file-failed">Échec</span>';
  if (job.status === "cancelled") return '<span class="file-info">Annulé</span>';
  if (job.status !== "running") return "";
  const percent = Math.round(Math.max(0, Math.min(1, Number(job.progress) || 0)) * 100);
  return `<span class="file-progress"><progress max="100" value="${percent}" aria-label="Progression du fichier"></progress><span>${percent} %</span></span>`;
}
function refreshFileJobs() {
  // Ne pas reconstruire la liste à chaque événement FFmpeg : conserver focus et défilement.
  document.querySelectorAll("#files .file-row").forEach(row => {
    const file = state.files[Number(row.dataset.index)];
    const slot = row.querySelector(".file-job");
    if (file && slot) slot.innerHTML = fileJobMarkup(file.path);
  });
}
function recordFileResult(result) {
  const sources = state.batchAction === "concat" ? state.batchPaths : [result.source];
  for (const path of sources) state.fileJobs.set(path, { status: result.status });
  if (result.status === "done") {
    for (const path of result.outputs || []) state.fileJobs.set(path, { status: "done" });
  }
}
function renderFiles() {
  $("files").innerHTML = state.files.length
    ? state.files
        .map(
          (f, i) =>
            `<div class="file-row ${f.path === state.current ? "active" : ""}" data-index="${i}" draggable="${!state.busy}"><span class="file-icon">${{ video: "▶", audio: "♫", image: "▧" }[f.kind] || "◇"}</span><div class="file-details"><span class="file-name" title="${esc(f.path)}">${esc(f.name)}</span><span class="file-info">${f.width ? `${f.width} × ${f.height} · ` : ""}${f.duration ? tc(f.duration).split(".")[0] + " · " : ""}${(f.size / 1048576).toFixed(1)} Mo</span><div class="file-job">${fileJobMarkup(f.path)}</div></div><div class="file-buttons"><button data-reveal-file="1" title="${state.platform === "darwin" ? "Révéler dans le Finder" : "Afficher dans l’Explorateur"}" aria-label="Afficher le fichier">↗</button><button data-move="-1" title="Monter">▲</button><button data-move="1" title="Descendre">▼</button><button data-remove="1" title="Retirer de la liste">×</button></div></div>`,
        )
        .join("")
    : '';
  window.syncDuplicateSelection?.();
}
async function addPaths(paths, recursive = false) {
  if (!paths.length) return;
  if (state.busy) throw Error("Attendez la fin de la tâche en cours.");
  state.scanning = true;
  setBusy(true);
  $("cancel").disabled = true;
  $("status").textContent = "Recherche des fichiers…";
  $("progress-label").textContent = "Recherche des fichiers…";
  $("progress").style.width = "0%";
  try {
    const list = await api.scan(
      paths,
      recursive,
      Number($("concurrency").value),
    );
    for (const f of list)
      if (!state.files.some((x) => x.path === f.path)) state.files.push(f);
    renderFiles();
    if (!state.current && state.files.length) await select(state.files[0].path);
  } catch (error) {
    $("progress-label").textContent = "Scan interrompu — " + error.message;
    throw error;
  } finally {
    state.scanning = false;
    setBusy(false);
  }
}
// Les événements Dock arrivent parfois en rafale ou pendant un lot :
// un seul import à la fois, et les chemins restent en attente pendant l'activité.
let dockReady = false, dockDraining = false;
async function drainDock() {
  if (!dockReady || dockDraining || state.busy) return;
  dockDraining = true;
  try {
    const paths = await api.incoming();
    if (!paths.length) return;
    await addPaths(paths, true);
  } catch (error) { log("Dépôt Dock : " + error.message, "log-error"); }
  finally { dockDraining = false; }
}
setInterval(drainDock, 700);
// Le compteur d’aperçu empêche une réponse lente de remplacer un média sélectionné ensuite.
async function select(p) {
  pendingSeek = null;
  state.current = p;
  state.segment = -1;
  renderFiles();
  renderEditor();
  renderSettings();
  const f = current();
  $("current-name").textContent = f?.name || "Aperçu du fichier sélectionné";
  const seq = ++state.previewSequence;
  $("video").pause();
  $("video").removeAttribute("src");
  $("video").load();
  $("video").style.display = "none";
  $("image").style.display = "none";
  $("preview-empty").style.display = "block";
  if (!f) return;
  const url = await api.preview(p);
  if (seq !== state.previewSequence) return;
  if (f.kind === "image") {
    $("image").src = url;
    $("image").style.display = "block";
  } else {
    $("video").src = url;
    $("video").style.display = "block";
  }
  $("preview-empty").style.display = "none";
}
function renderEditor() {
  const f = current(),
    e = edit(),
    action = $("action").value;
  $("editor").hidden =
    !f || f.kind !== "video" || !["trim", "split"].includes(action);
  if (!e) return;
  $("editor-title").textContent =
    action === "split" ? "Segments" : "Raccourcir";
  $("trim-controls").hidden = action !== "trim";
  $("split-editor").hidden = action !== "split";
  for (const id of ["seek", "start-range", "end-range"])
    $(id).max = f.duration || 1;
  $("start-seconds").value = Number(e.start.toFixed(3));
  $("end-seconds").value = Number(e.end.toFixed(3));
  $("start").value = tc(e.start);
  $("end").value = tc(e.end);
  $("start-range").value = e.start;
  $("end-range").value = e.end;
  $("range-summary").textContent =
    `${tc(Math.max(0, e.end - e.start))} conservé · Réglages propres au fichier sélectionné.`;
  renderSegments();
}
function renderSegments() {
  const e = edit();
  $("segments").innerHTML = (e?.segments || [])
    .map(
      (s, i) =>
        `<div class="segment ${i === state.segment ? "selected" : ""}" data-seg="${i}"><span class="num">${String(i + 1).padStart(2, "0")}</span><input data-field="start" aria-label="Début segment ${i + 1}" value="${tc(s.start)}"><span>→</span><input data-field="end" aria-label="Fin segment ${i + 1}" value="${tc(s.end)}"><button data-edit="1">Éditer</button><button data-delete="1">×</button></div>`,
    )
    .join("");
}
function validRange(start, end) {
  const f = current();
  if (!f || start < 0 || end <= start || end > f.duration + 0.05)
    throw Error("Le début doit précéder la fin, dans la durée de la vidéo.");
}
function updateRange(start, end, seekTo) {
  validRange(start, end);
  Object.assign(edit(), { start, end });
  renderEditor();
  if (seekTo !== undefined) seekVideo(seekTo);
}
let pendingSeek = null;
// Mémorise le saut si le lecteur n’a pas encore reçu les métadonnées.
// La demande est réappliquée à loadedmetadata pour éviter un retour intempestif à zéro.
function seekVideo(t) {
  t = Math.max(0, Math.min(current()?.duration || 0, t));
  pendingSeek = t;
  $("video").pause();
  $("playhead").textContent = tc(t);
  $("seek").value = t;
  $("split-time").value = tc(t);
  if ($("video").readyState >= 1) {
    $("video").currentTime = t;
    pendingSeek = null;
  }
}
$("video").addEventListener("loadedmetadata", () => {
  if (pendingSeek !== null) {
    const t = pendingSeek;
    pendingSeek = null;
    seekVideo(t);
  }
});

const field = (name, label, type = "text", value = "") =>
  `<label>${label}<input id="opt-${name}" type="${type}" value="${esc(value)}"></label>`;
const selectField = (name, label, choices) =>
  `<label>${label}<select id="opt-${name}">${choices.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>`;
const check = (name, label, checked = false) =>
  `<label class="check"><input id="opt-${name}" type="checkbox" ${checked ? "checked" : ""}> ${label}</label>`;
let settingsMemory = {},
  settingsAction = null;
let trashPreference = true;
$("trash").onchange = () => {
  trashPreference = $("trash").checked;
};
// Retient séparément les choix de chaque traitement avant de reconstruire ses champs.
function saveSettings() {
  if (!settingsAction) return;
  const saved = (settingsMemory[settingsAction] ??= {});
  document
    .querySelectorAll(
      "#settings input,#settings select,#process-settings input,#process-settings select",
    )
    .forEach(
      (el) => (saved[el.id] = el.type === "checkbox" ? el.checked : el.value),
    );
}
// Construit les réglages du traitement, puis sépare encodage et paramètres spécifiques.
function renderSettings() {
  saveSettings();
  const viewer = document.querySelector(".viewer");
  if (["audio", "image"].includes($("action").value)) {
    viewer.after($("settings"));
    $("settings").after($("process-settings"));
  } else {
    viewer.after($("process-settings"));
    $("process-settings").after($("settings"));
  }
  // Le réglage de coupe précède l’encodage dans l’onglet Raccourcir.
  if (["trim", "split"].includes($("action").value))
    $("settings").before($("editor"));
  else $("settings").after($("editor"));
  $("process-settings").replaceChildren();
  const a = $("action").value;
  settingsAction = a;
  document.querySelector("main").classList.toggle("csv-mode", a === "csv");
  if (!$("csv-results")) {
    const box = document.createElement("section");
    box.id = "csv-results";
    box.innerHTML =
      '<p class="hint">Exportez le CSV pour afficher le tableau ici.</p>';
    viewer.after(box);
  }
  $("csv-results").hidden = a !== "csv";
  if (a === "csv") viewer.after($("csv-results"));
  const duplicatesMode = a === "duplicates";
  $("duplicates").hidden = !duplicatesMode;
  document.querySelector(".viewer").hidden = duplicatesMode || a === "rename";
  if (!$("rename-live")) {
    const box = document.createElement("section");
    box.id = "rename-live";
    box.className = "settings";
    viewer.after(box);
  }
  $("rename-live").hidden = a !== "rename";
  if (a === "rename") {
    viewer.after($("rename-live"));
    $("video").pause();
  }
  if (duplicatesMode) {
    $("settings").hidden = true;
    $("process-settings").hidden = true;
    document.querySelector(".destination").hidden = true;
    $("run").textContent = "Scan rapide / reprendre";
    $("trash").checked = false;
    setBusy(state.busy);
    return;
  }
  const csvMode = a === "csv";
  document.querySelector(".destination").hidden = csvMode;
  $("run").textContent = csvMode
    ? "Exporter le CSV"
    : "Lancer le traitement ↗";
  if (csvMode) {
    $("settings").hidden = true;
    $("settings").replaceChildren();
    $("process-settings").hidden = false;
    $("process-settings").innerHTML =
      '<h3>Inventaire des vidéos</h3><p>Une ligne par vidéo, dans l’ordre de la liste : titre, chemin, taille, durée, débits, codecs, dimensions, fréquence d’images, pistes audio, sous-titres, chapitres et dates.</p><p class="hint">CSV UTF-8 compatible Excel · séparateur point-virgule · valeurs absentes laissées vides. Les pistes audio sont séparées par « | ». Un dialogue permet de choisir où enregistrer le tableau.</p>';
    $("trash").checked = false;
    setBusy(state.busy);
    return;
  }

  let html = "",
    hint = "";
  const encoding = () =>
    selectField("codec", "Codec", [
      ["h264", "H.264 · compatibilité"],
      ["h265", "H.265 · compression"],
    ]) +
    selectField("framerate", "Fréquence d’images", [
      ["default", "Par défaut"],
      ["30", "Forcer à 30 ips"],
    ]) +
    `<label title="CRF faible = meilleure qualité / fichier plus gros. Sans réencodage, les flux doivent être compatibles MP4.">Qualité CRF <output id="crf-value">22</output><input id="opt-crf" type="range" min="0" max="51" step="1" value="22"></label>` +
    (state.platform === "darwin"
      ? check("hardware", "Accélération matérielle macOS", true)
      : "") +
    (state.platform === "darwin"
      ? field("videoMbps", "Débit matériel (Mbit/s)", "number", 5)
      : "") +
    field("bitrate", "Débit audio (kbit/s)", "number", 192);
  if (a === "convert") {
    html = encoding() + check("keepSmallerOriginal", "Garder l’original si le fichier est moins volumineux", true) + check("remux", "Changer seulement le conteneur");
    hint = "";
  }
  if (a === "trim" || a === "split") {
    html = encoding() + check("fast", "Coupe rapide sans réencodage", true);
    hint =
      "En mode rapide, les flux sont copiés sans réencodage : l’accélération matérielle n’intervient pas. Décochez la coupe rapide pour réencoder et couper précisément.";
  }
  if (a === "split") {
    html +=
      selectField("splitMode", "Créer les segments", [
        ["black", "Détection de noirs"],
        ["manual", "Segments manuels"],
        ["chapters", "Chapitres du fichier"],
      ]) +
      field("threshold", "Seuil noir (0–1)", "number", 0.1) +
      field("minBlack", "Noir minimum (s)", "number", 0.2) +
      '<button id="detect">Charger / détecter les segments</button>';
    hint +=
      " Les détections sont modifiables dans l’éditeur ; la coupe est placée au milieu des noirs.";
  }
  if (a === "concat") {
    html =
      encoding() +
      check("normalize", "Harmoniser les vidéos", true) +
      field("width", "Largeur", "number", 1920) +
      field("height", "Hauteur", "number", 1080);
    hint =
      "Ordre de la colonne de gauche. Harmonisation : 30 i/s, audio stéréo 48 kHz, bandes si nécessaire ; silence ajouté aux clips sans audio. Dates du premier fichier, réunion des tags. Sous-titres exclus de la concaténation.";
  }
  if (a === "resize") {
    html =
      encoding() +
      field("width", "Largeur", "number", 1920) +
      field("height", "Hauteur", "number", 1080) +
      selectField("fit", "Ajustement", [
        ["contain", "Tout montrer + bandes"],
        ["cover", "Remplir en recadrant"],
        ["stretch", "Étirer"],
      ]);
    hint = "Dimensions paires. Le recadrage est centré.";
  }
  if (a === "aspect") {
    html = encoding() + field("ratio", "Ratio d’affichage", "text", "16:9");
    hint =
      "Corrige le ratio d’affichage. Pour recadrer ou ajouter des bandes, choisissez « Recadrer une vidéo ».";
  }
  if (a === "audio") {
    html =
      selectField("format", "Format", [
        ["mp3", "MP3"],
        ["wav", "WAV PCM 24 bits"],
        ["flac", "FLAC"],
        ["m4a", "M4A / AAC"],
      ]) +
      field("bitrate", "Débit (kbit/s)", "number", 192) +
      field("audioTrack", "Piste audio (à partir de 0)", "number", 0) +
      check("audioCopy", "Extraire sans réencodage");
    hint =
      "Le même indice de piste est utilisé pour le lot. En copie, l’extension suit le codec d’origine.";
  }
  if (a === "image") {
    html =
      selectField("format", "Format", [
        ["jpg", "JPEG"],
        ["png", "PNG"],
        ["webp", "WebP"],
        ["tiff", "TIFF"],
        ["avif", "AVIF"],
      ]) +
      field("quality", "Qualité (1–100)", "number", 90) +
      selectField("imageSize", "Redimensionnement", [
        ["original", "Dimensions originales"],
        ["width", "Largeur précise"],
        ["height", "Hauteur précise"],
        ["contain", "Largeur et hauteur maximales"],
      ]) +
      field("imageWidth", "Largeur (px)", "number", 1920) +
      field("imageHeight", "Hauteur (px)", "number", 1080) +
      field("background", "Fond JPEG", "color", "#ffffff");
    hint =
      "Orientation appliquée, métadonnées compatibles conservées. Images animées ou multipages refusées pour éviter une perte silencieuse.";
  }
  if (a === "thumbnail") {
    html =
      field("thumbnailTime", "Timecode de la vignette", "text", "1") +
      '<button id="thumb-here">Utiliser la position de lecture</button>' +
      (state.platform === "darwin"
        ? check("setIcon", "Appliquer comme icône Finder", true)
        : "") +
      check("keepThumbnail", "Conserver le fichier JPEG", false);
    hint =
      "Le même timecode s’applique au lot. Aucun recadrage automatique à 50 %.";
  }
  if (a === "rename") {
    html =
      selectField("renameMode", "Règle", [
        ["date", "Nom d’après la date"],
        ["custom", "Mon script JavaScript"],
      ]) +
      selectField("dateSource", "Date utilisée", [
        ["modified", "Modification"],
        ["birth", "Création du fichier"],
        ["media", "Prise de vue (métadonnées)"],
      ]) +
      field("prefix", "Préfixe", "text", "") +
      check("keepOriginalName", "Garder le nom original comme préfixe") +
      `<button id="pick-script">Choisir un script .cjs</button><button id="edit-script">Éditer mon script</button><button id="rename-preview">Aperçu des noms</button>`;
    hint =
      "Nom : préfixe + YYYYMMDD HHmmss. Les collisions incrémentent les secondes du nom, sans changer les dates. Le script est votre code local de confiance.";
  }
  if (
    [
      "convert",
      "trim",
      "split",
      "concat",
      "resize",
      "aspect",
      "audio",
    ].includes(a)
  )
    html += check(
      "ffmpegDefaults",
      "Utiliser les paramètres de qualité par défaut de FFmpeg",
      true,
    );
  html += check("fullValidate", "Vérifier aussi le décodage complet");
  $("settings").innerHTML =
    `<h3>Encodage et conteneur</h3><div class="fields">${html}</div><p class="hint">${esc(hint)}</p>`;
  for (const [id, value] of Object.entries(settingsMemory[a] || {})) {
    const el = $(id);
    if (el) {
      if (el.type === "checkbox") el.checked = value;
      else if (
        el.tagName !== "SELECT" ||
        Array.from(el.options).some((x) => x.value === value)
      )
        el.value = value;
    }
  }

  const processNames =
    {
      split: ["splitMode", "threshold", "minBlack"],
      concat: ["normalize", "width", "height"],
      resize: ["width", "height", "fit"],
      aspect: ["ratio"],
      audio: ["audioTrack"],
      image: ["background"],
      thumbnail: ["thumbnailTime", "setIcon", "keepThumbnail"],
      rename: ["renameMode", "dateSource", "prefix", "keepOriginalName"],
    }[a] || [];
  const titles = {
    split: "Créer les segments",
    concat: "Harmoniser les vidéos",
    resize: "Dimensions et recadrage",
    aspect: "Anamorphose",
    audio: "Piste audio",
    image: "Fond de l’image",
    thumbnail: "Créer une vignette",
    rename: "Règles de renommage",
  };
  const panel = $("process-settings");
  panel.innerHTML = `<h3>${titles[a] || ""}</h3><div class="fields"></div>`;
  const target = panel.querySelector(".fields");
  for (const name of processNames) {
    const el = $("opt-" + name);
    if (el) target.append(el.closest("label"));
  }
  for (const id of [
    "detect",
    "thumb-here",
    "pick-script",
    "edit-script",
    "rename-preview",
  ])
    if ($(id)) target.append($(id));
  panel.hidden = !target.children.length;
  if (!panel.hidden) {
    const hint = $("settings").querySelector(".hint");
    panel.append(hint);
  } else if (a === "trim") {
    const hint = $("settings").querySelector(".hint");
    hint.textContent =
      "En coupe rapide, les flux sont copiés sans réencodage ; la précision dépend des images clés.";
  }
  if (["thumbnail", "rename"].includes(a)) {
    target.append($("opt-fullValidate").closest("label"));
    $("settings").hidden = true;
  } else $("settings").hidden = false;
  for (const container of [$("settings"), panel]) {
    const fields = container.querySelector(".fields");
    const checks = [...fields.querySelectorAll(":scope > .check")];
    if (checks.length) {
      const group = document.createElement("div");
      group.className = "checkbox-group";
      if (container === $("settings")) {
        const priority = ["opt-fast", "opt-ffmpegDefaults"];
        checks.sort((a, b) => {
          const rank = (c) => {
            const i = priority.indexOf(c.querySelector("input").id);
            return i < 0 ? priority.length : i;
          };
          return rank(a) - rank(b);
        });
      }
      checks.forEach((c) => group.append(c));
      fields.append(group);
    }
  }
  if (a === "resize" || a === "aspect") {
    const isSize = a === "resize",
      list = state.presets[isSize ? "sizes" : "ratios"] || [];
    const label = document.createElement("label");
    label.textContent = "Préréglage";
    const sel = document.createElement("select");
    sel.id = "preset";
    sel.innerHTML =
      '<option value="">Personnalisé</option>' +
      list
        .map((x, i) => `<option value="${i}">${esc(x.label)}</option>`)
        .join("");
    label.append(sel);
    target.prepend(label);
    sel.onchange = () => {
      if (sel.value === "") return;
      const v = list[Number(sel.value)];
      if (isSize) {
        $("opt-width").value = v.width;
        $("opt-height").value = v.height;
      } else $("opt-ratio").value = v.ratio;
    };
    const button = document.createElement("button");
    button.textContent = "Éditer les presets JSON";
    button.onclick = guard(() => api.editScript(state.presetsPath));
    target.append(button);
  }

  if (
    $("opt-fast") &&
    current()?.kind === "video" &&
    !/\.mp4$/i.test(current().path)
  )
    $("opt-fast").checked = false;
  if ($("opt-ffmpegDefaults")) $("opt-ffmpegDefaults").onchange = encodingState;
  if ($("opt-crf")) $("opt-crf").oninput = encodingState;
  if ($("opt-framerate")) $("opt-framerate").onchange = encodingState;
  encodingState();
  $("trash").disabled =
    state.busy || ["rename", "thumbnail", "csv", "duplicates"].includes(a);
  $("trash").checked =
    !["rename", "thumbnail", "csv", "duplicates"].includes(a) &&
    trashPreference;
  if ($("detect"))
    $("detect").onclick = guard(async () => {
      const f = current();
      if (!f || f.kind !== "video") throw Error("Sélectionnez une vidéo");
      const mode = $("opt-splitMode").value;
      let list;
      if (mode === "manual") {
        log("Utilisez Ajouter un segment, ou Scinder ici.");
        return;
      }
      if (mode === "chapters") {
        list = f.chapters || [];
        if (!list.length) throw Error("Cette vidéo ne contient aucun chapitre");
      } else {
        setBusy(true);
        try {
          list = await api.black(f.path, {
            threshold: $("opt-threshold").value,
            minBlack: $("opt-minBlack").value,
          });
        } finally {
          setBusy(false);
        }
      }
      edit().segments = list.map((s) => ({ start: s.start, end: s.end }));
      state.segment = -1;
      renderSegments();
      log(`${list.length} segments chargés pour ${f.name}`);
    });
  if ($("thumb-here"))
    $("thumb-here").onclick = () => {
      $("opt-thumbnailTime").value = tc($("video").currentTime);
    };
  if ($("pick-script"))
    $("pick-script").onclick = guard(async () => {
      const p = await api.pick("script");
      if (p[0]) {
        state.script = p[0];
        log("Script : " + state.script);
      }
    });
  if ($("edit-script"))
    $("edit-script").onclick = guard(() => api.editScript(state.script));
  if ($("rename-preview"))
    $("rename-preview").onclick = guard(async () => {
      const p = await api.renamePlan(
        compatible().map((f) => f.path),
        options(),
      );
      showModal(
        "Aperçu du renommage",
        `<table class="rename-preview"><thead><tr><th>Avant</th><th>Après</th></tr></thead><tbody>${p.map((x) => `<tr><td>${esc(x.from.split("/").pop())}</td><td>${esc(x.to.split("/").pop())}</td></tr>`).join("")}</tbody></table>`,
      );
    });
  if (a === "rename") {
    const presets = document.createElement("div");
    presets.className = "rename-presets";
    presets.innerHTML =
      '<input id="opt-renamePreset" type="hidden" value="personal">' +
      [
        ["name", "Garder le nom et ajouter la date"],
        ["prefix", "Garder le préfixe et ajouter la date"],
        ["script", "Renommer avec le script"],
        ["personal", "Personnalisé"],
      ]
        .map(
          ([value, title]) =>
            `<button type="button" data-rename-preset="${value}">${title}</button>`,
        )
        .join("");
    panel.querySelector("h3").after(presets);
    const choose = (value) => {
      $("opt-renamePreset").value = value;
      presets.querySelectorAll("button").forEach((b) => {
        b.classList.toggle("primary", b.dataset.renamePreset === value);
        b.setAttribute(
          "aria-pressed",
          String(b.dataset.renamePreset === value),
        );
      });
      for (const name of [
        "renameMode",
        "dateSource",
        "prefix",
        "keepOriginalName",
      ])
        $("opt-" + name).closest("label").hidden = value !== "personal";
      for (const id of ["pick-script", "edit-script"])
        $(id).hidden = !["personal", "script"].includes(value);
      renamePreviewKey = "";
    };
    presets
      .querySelectorAll("button")
      .forEach((b) => (b.onclick = () => choose(b.dataset.renamePreset)));
    choose(state.renamePreset || "personal");
    presets.addEventListener(
      "click",
      () => (state.renamePreset = $("opt-renamePreset").value),
    );
    $("rename-preview").hidden = true;
  }
  setBusy(state.busy);
}
// Un seul aperçu en vol ; une modification survenue entre-temps invalide sa réponse.
let renamePreviewKey = "",
  renamePreviewRunning = false;
setInterval(async () => {
  if ($("action").value !== "rename" || state.busy || renamePreviewRunning)
    return;
  renamePreviewRunning = true;
  try {
    const paths = compatible().map((f) => f.path),
      o = options();
    const revision = await api.scriptRevision(o.script);
    const key = JSON.stringify([paths, o, revision]);
    if (key === renamePreviewKey) return;
    renamePreviewKey = key;
    $("rename-live").textContent = "Actualisation des noms…";
    const plans = paths.length ? await api.renamePlan(paths, o) : [];
    if (
      $("action").value !== "rename" ||
      JSON.stringify(options()) !== JSON.stringify(o) ||
      JSON.stringify(compatible().map((f) => f.path)) !== JSON.stringify(paths)
    ) {
      renamePreviewKey = "";
      return;
    }
    const name = (p) => p.split(/[\\/]/).pop();
    $("rename-live").innerHTML =
      "<h3>Aperçu des noms</h3>" +
      (plans.length
        ? `<table class="rename-preview"><thead><tr><th>Avant</th><th>Après</th></tr></thead><tbody>${plans.map((p) => `<tr class="${p.from === p.to ? "rename-unchanged" : ""}"><td>${esc(name(p.from))}</td><td>${esc(name(p.to))}</td></tr>`).join("")}</tbody></table>`
        : "<p>Ajoutez des fichiers à gauche.</p>");
  } catch (error) {
    if ($("action").value === "rename")
      $("rename-live").textContent = "Aperçu indisponible : " + error.message;
  } finally {
    renamePreviewRunning = false;
  }
}, 600);
function compatible() {
  const a = $("action").value;
  return state.files.filter((f) =>
    a === "rename"
      ? true
      : a === "image"
        ? f.kind === "image"
        : a === "audio"
          ? ["audio", "video"].includes(f.kind)
          : f.kind === "video",
  );
}
// Assemble la recette envoyée au moteur, avec les exceptions de chaque fichier.
// Pour un lot mixte, les sources non MP4 sont réencodées même si la copie est cochée.
function options() {
  if (
    ["trim", "split"].includes($("action").value) &&
    current()?.kind === "video"
  ) {
    if ($("action").value === "trim")
      validRange(sec($("start").value), sec($("end").value));
    for (const row of document.querySelectorAll(".segment")) {
      const start = sec(row.querySelector("[data-field=start]").value),
        end = sec(row.querySelector("[data-field=end]").value);
      validRange(start, end);
    }
  }
  if ($("action").value === "trim" && current()?.kind === "video")
    validateTrimInputs();
  const o = {
    action: $("action").value,
    trash: $("trash").checked,
    outputDir: state.outputDir,
    script: state.script,
    perFile: {},
    concurrency: Number($("concurrency").value),
  };
  document
    .querySelectorAll(
      "#settings input,#settings select,#process-settings input,#process-settings select",
    )
    .forEach((el) => {
      if (!el.id.startsWith("opt-")) return;
      o[el.id.slice(4)] = el.type === "checkbox" ? el.checked : el.value;
    });
  if (o.action === "thumbnail" && state.platform !== "darwin") {
    o.setIcon = false;
    if (!o.keepThumbnail)
      throw Error(
        "Cochez « Conserver le fichier JPEG » pour enregistrer la vignette.",
      );
  }
  if (o.action === "trim")
    for (const f of compatible()) {
      const e =
        state.edits[f.path] ||
        (state.defaultRemoval
          ? {
              start: state.defaultRemoval.start,
              end: f.duration - state.defaultRemoval.end,
            }
          : { start: 0, end: f.duration });
      o.perFile[f.path] = {
        start: e.start,
        end: e.end,
        ...(!/\.mp4$/i.test(f.path) ? { fast: false } : {}),
      };
    }
  if (o.action === "split")
    for (const f of compatible()) {
      const segments = state.edits[f.path]?.segments;
      o.perFile[f.path] = !/\.mp4$/i.test(f.path) ? { fast: false } : {};
      if (segments?.length)
        Object.assign(o.perFile[f.path], { splitMode: "manual", segments });
      else if (o.splitMode === "manual")
        throw Error(`Ajoutez des segments pour ${f.name}`);
    }
  return o;
}
function showModal(title, html) {
  $("modal-title").textContent = title;
  $("modal-body").innerHTML = html;
  if (!$("modal").open) $("modal").showModal();
}
$("close-modal").onclick = () => $("modal").close();
$("finder-selection").onclick = guard(async () => {
  const paths = await api.finderSelection();
  if (!paths.length) {
    log("Aucun élément sélectionné dans le Finder.");
    return;
  }
  await addPaths(paths, true);
});
$("add-paths").onclick = () => {
  showModal("Ajouter des fichiers par leurs chemins", '<p>Un chemin complet par ligne. Les espaces dans les noms sont conservés.</p><textarea id="pasted-paths" rows="10" style="width:100%;box-sizing:border-box" aria-label="Chemins des fichiers" placeholder="/Users/nom/Vidéos/Mon film.mp4"></textarea><p id="paths-error" role="alert"></p><button id="submit-paths" class="primary">Ajouter à la liste</button>');
  $("pasted-paths").focus();
  $("submit-paths").onclick = guard(async () => {
    const paths = [...new Set($("pasted-paths").value.split(/\r?\n/).map(line => {
      let p = line.trim();
      if (p.length > 1 && ((p.startsWith('"') && p.endsWith('"')) || (p.startsWith("'") && p.endsWith("'")))) p = p.slice(1, -1);
      return p;
    }).filter(Boolean))];
    if (!paths.length) { $("paths-error").textContent = "Collez au moins un chemin."; return; }
    $("modal").close();
    await addPaths(paths, true);
  });
};
$("add").onclick = guard(async () => addPaths(await api.pick("files")));
$("add-folder").onclick = guard(async () =>
  addPaths(await api.pick("folders")),
);
$("add-tree").onclick = guard(async () =>
  addPaths(await api.pick("folders"), true),
);
$("clear").onclick = guard(async () => {
  state.files = [];
  state.current = null;
  state.edits = {};
  state.defaultRemoval = null;
  await select(null);
});
function chooseAction(value) {
  if (state.busy) return;
  $("action").value = value;
  document
    .querySelectorAll("[data-action]")
    .forEach((button) =>
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.action === value),
      ),
    );
  state.segment = -1;
  renderEditor();
  renderSettings();
}
document.querySelector(".action-strip").onclick = (event) => {
  const button = event.target.closest("[data-action]");
  if (button) chooseAction(button.dataset.action);
};
$("files").onclick = guard(async (event) => {
  const row = event.target.closest(".file-row");
  if (!row) return;
  const i = Number(row.dataset.index);
  if (event.target.dataset.revealFile) {
    await api.reveal(state.files[i].path);
    return;
  }
  if (event.target.dataset.remove) {
    if (state.busy) return;
    const was = state.files[i].path === state.current;
    delete state.edits[state.files[i].path];
    state.files.splice(i, 1);
    if (was) await select(state.files[0]?.path || null);
    else renderFiles();
    return;
  }
  if (event.target.dataset.move) {
    if (state.busy) return;
    const j = i + Number(event.target.dataset.move);
    if (j >= 0 && j < state.files.length)
      [state.files[i], state.files[j]] = [state.files[j], state.files[i]];
    renderFiles();
    return;
  }
  await select(state.files[i].path);
});
let dragIndex = -1;
$("files").ondragstart = (e) => {
  if (state.busy) {
    e.preventDefault();
    return;
  }
  const row = e.target.closest(".file-row");
  if (row) {
    dragIndex = Number(row.dataset.index);
    e.dataTransfer.setData("application/x-massive-row", String(dragIndex));
  }
};
$("files").ondragover = (e) => e.preventDefault();
$("files").ondrop = (e) => {
  if (!e.dataTransfer.types.includes("application/x-massive-row")) return;
  e.preventDefault();
  e.stopPropagation();
  const row = e.target.closest(".file-row");
  if (row && !state.busy) {
    const to = Number(row.dataset.index);
    const [f] = state.files.splice(dragIndex, 1);
    state.files.splice(to, 0, f);
    renderFiles();
  }
};
window.ondragover = (e) => {
  e.preventDefault();
  if (e.dataTransfer.types.includes("Files"))
    document.body.classList.add("drop-active");
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove("drop-active");
};
api.onDrop(
  guard(async ({ paths, error }) => {
    document.body.classList.remove("drop-active");
    if (error) throw Error(error);
    if (state.busy)
      throw Error(
        "Attendez la fin du traitement avant d’ajouter des fichiers.",
      );
    await addPaths(paths, true);
  }),
);
$("start-seconds").onchange = guard(() =>
  updateRange(
    sec($("start-seconds").value),
    edit().end,
    sec($("start-seconds").value),
  ),
);
$("end-seconds").onchange = guard(() =>
  updateRange(
    edit().start,
    sec($("end-seconds").value),
    sec($("end-seconds").value),
  ),
);
$("start").onchange = guard(() =>
  updateRange(sec($("start").value), edit().end, sec($("start").value)),
);
$("end").onchange = guard(() =>
  updateRange(edit().start, sec($("end").value), sec($("end").value)),
);
$("start-range").oninput = guard(() => {
  const t = Math.min(Number($("start-range").value), edit().end - 0.01);
  updateRange(t, edit().end, t);
});
$("end-range").oninput = guard(() => {
  const t = Math.max(Number($("end-range").value), edit().start + 0.01);
  updateRange(edit().start, t, t);
});
$("mark-in").onclick = guard(() =>
  updateRange($("video").currentTime, edit().end),
);
$("mark-out").onclick = guard(() =>
  updateRange(edit().start, $("video").currentTime),
);
$("seek").oninput = () => seekVideo(Number($("seek").value));
$("seek-time").onclick = guard(() => seekVideo(sec($("split-time").value)));
$("stamp-time").onclick = () => {
  $("split-time").value = tc($("video").currentTime);
};
$("video").ontimeupdate = () => {
  const t = pendingSeek ?? $("video").currentTime;
  $("playhead").textContent = tc(t);
  $("seek").value = t;
};
$("video").onerror = () =>
  log(
    "Lecture directe indisponible. Cliquez sur « Créer un aperçu compatible ».",
    "log-error",
  );
$("proxy").onclick = guard(async () => {
  if (!current() || current().kind !== "video") return;
  const p = state.current;
  log("Préparation de l’aperçu…");
  $("proxy").disabled = true;
  try {
    const url = await api.preview(p, true);
    if (state.current === p) {
      pendingSeek = pendingSeek ?? $("video").currentTime;
      $("video").src = url;
      $("video").style.display = "block";
      $("preview-empty").style.display = "none";
    }
  } finally {
    $("proxy").disabled = false;
  }
});
function validateTrimInputs() {
  const start = sec($("start-seconds").value),
    end = sec($("end-seconds").value);
  validRange(start, end);
  validRange(sec($("start").value), sec($("end").value));
  Object.assign(edit(), { start, end });
}
// L’application au lot propage les durées retirées, pas une fin absolue identique.
// Exemple : fin 117 s sur 120 s signifie retirer 3 s à chaque vidéo.
$("apply-removals").onclick = guard(async () => {
  validateTrimInputs();
  const start = edit().start,
    end = current().duration - edit().end;
  for (const f of state.files.filter((f) => f.kind === "video"))
    if (start + end >= f.duration)
      throw Error("Retrait trop long pour " + f.name);
  state.defaultRemoval = { start, end };
  for (const f of state.files.filter((f) => f.kind === "video"))
    state.edits[f.path] = {
      ...(state.edits[f.path] || { segments: [] }),
      start,
      end: f.duration - end,
    };
  renderEditor();
  log("Durées retirées appliquées à toutes les vidéos.");
  await launch();
});
$("add-segment").onclick = guard(() => {
  const e = edit(),
    start = $("video").currentTime,
    end = current().duration;
  validRange(start, end);
  e.segments.push({ start, end });
  state.segment = e.segments.length - 1;
  renderSegments();
});
$("update-segment").onclick = guard(() => {
  const e = edit();
  if (state.segment < 0) throw Error("Sélectionnez un segment avec « Éditer »");
  const start = e.segments[state.segment].start,
    end = $("video").currentTime;
  validRange(start, end);
  e.segments[state.segment] = { start, end };
  renderSegments();
});
$("cut-here").onclick = guard(() => {
  const e = edit(),
    t = $("video").currentTime;
  if (!e.segments.length) e.segments = [{ start: 0, end: current().duration }];
  const i = e.segments.findIndex((s) => s.start < t && s.end > t);
  if (i < 0) throw Error("Position hors des segments");
  const s = e.segments[i];
  e.segments.splice(i, 1, { start: s.start, end: t }, { start: t, end: s.end });
  state.segment = -1;
  renderSegments();
});
$("clear-segments").onclick = () => {
  edit().segments = [];
  state.segment = -1;
  renderSegments();
};
$("segments").onclick = guard((e) => {
  const row = e.target.closest(".segment");
  if (!row) return;
  const i = Number(row.dataset.seg);
  if (e.target.dataset.field) {
    state.segment = i;
    seekVideo(sec(e.target.value));
  }
  if (e.target.dataset.delete) {
    edit().segments.splice(i, 1);
    state.segment = -1;
    renderSegments();
  }
  if (e.target.dataset.edit) {
    state.segment = i;
    const s = edit().segments[i];
    seekVideo(s.start);
    renderSegments();
  }
});
$("segments").onchange = guard((e) => {
  const row = e.target.closest(".segment");
  if (!row || !e.target.dataset.field) return;
  const i = Number(row.dataset.seg),
    s = {
      ...edit().segments[i],
      [e.target.dataset.field]: sec(e.target.value),
    };
  validRange(s.start, s.end);
  edit().segments[i] = s;
  seekVideo(s[e.target.dataset.field]);
  renderSegments();
});
window.onkeydown = (e) => {
  if (
    /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) ||
    state.busy ||
    $("editor").hidden
  )
    return;
  if (e.key.toLowerCase() === "i") $("mark-in").click();
  if (e.key.toLowerCase() === "o") $("mark-out").click();
};
$("output").onclick = guard(async () => {
  const p = await api.pick("output");
  if (p[0]) {
    state.outputDir = p[0];
    $("output").textContent = "Sortie : " + p[0];
  }
});
$("reset-output").onclick = () => {
  state.outputDir = "";
  $("output").textContent = "Sortie : à côté des originaux";
};
// Même matrice que l'export : aucun parsing du CSV ni nouvelle analyse média.
function renderCSVTable() {
  const table = state.csvTable;
  if (!table) return;
  const sort = state.csvSort;
  // Repérer les colonnes par leur titre pour rester indépendant de leur ordre.
  const pathColumn = table.columns.indexOf("Chemin complet");
  const numericNames = new Set(["Taille (octets)", "Taille (Mio)", "Durée (secondes)", "Débit global (kbit/s)", "Débit vidéo (kbit/s)", "Largeur (px)", "Hauteur (px)", "Images par seconde", "Pistes audio", "Pistes sous-titres", "Chapitres", "Sobriété encodage (0–100, indicatif)", "Débit vidéo de référence (kbit/s)", "Dépassement du repère (%)"]);
  const numericColumns = new Set(table.columns.map((name, i) => numericNames.has(name) ? i : -1));
  const rows = table.rows.map((cells, index) => ({ cells, index }));
  if (sort.column >= 0)
    rows.sort((a, b) => {
      const x = String(a.cells[sort.column] ?? ""),
        y = String(b.cells[sort.column] ?? "");
      // Les valeurs inconnues restent en fin de tableau, dans les deux sens.
      if (!x || !y) return !x && !y ? a.index - b.index : !x ? 1 : -1;
      const order = numericColumns.has(sort.column)
        ? Number(x.replace(",", ".")) - Number(y.replace(",", "."))
        : x.localeCompare(y, "fr", { numeric: true, sensitivity: "base" });
      return order * sort.direction || a.index - b.index;
    });
  $("csv-results").innerHTML =
    `<div class="csv-heading"><strong>${rows.length} vidéo(s)</strong><button id="csv-reveal">Afficher le CSV dans son dossier</button></div><div class="csv-scroll" tabindex="0" aria-label="Tableau des vidéos exportées"><table><thead><tr>${table.columns.map((title, i) => `<th aria-sort="${sort.column !== i ? "none" : sort.direction === 1 ? "ascending" : "descending"}"><button data-csv-sort="${i}">${esc(title)} ${sort.column === i ? (sort.direction === 1 ? "↑" : "↓") : "↕"}</button></th>`).join("")}</tr></thead><tbody>${rows.map(({ cells, index }) => `<tr tabindex="0" data-csv-row="${index}" class="${cells[pathColumn] === state.current ? "selected" : ""}">${cells.map((cell) => `<td>${esc(String(cell ?? ""))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  $("csv-reveal").onclick = guard(() => api.reveal(state.csvPath));
  $("csv-results")
    .querySelectorAll("[data-csv-sort]")
    .forEach(
      (button) =>
        (button.onclick = () => {
          const column = Number(button.dataset.csvSort);
          state.csvSort = {
            column,
            direction: sort.column === column ? -sort.direction : 1,
          };
          const scroll = $("csv-results").querySelector(".csv-scroll");
          const left = scroll.scrollLeft;
          renderCSVTable();
          $("csv-results").querySelector(".csv-scroll").scrollLeft = left;
        }),
    );
  $("csv-results")
    .querySelectorAll("[data-csv-row]")
    .forEach((row) => {
      const activate = guard(async () => {
        const path = table.rows[Number(row.dataset.csvRow)][pathColumn];
        if (!state.files.some((f) => f.path === path))
          throw Error(
            "Ce fichier n’est plus dans la liste. Ajoutez-le à nouveau pour le prévisualiser.",
          );
        await select(path);
        $("csv-results")
          .querySelectorAll("[data-csv-row]")
          .forEach((r) => r.classList.toggle("selected", r === row));
      });
      row.onclick = activate;
      row.onkeydown = (event) => {
        if (["Enter", " "].includes(event.key)) {
          event.preventDefault();
          activate();
        }
      };
    });
}
// Valide la sélection puis confie le travail au processus principal.
// La progression et la fin arrivent ensuite par les événements IPC.
async function launch() {
  if (state.busy) return;
  if ($("action").value === "duplicates")
    return window.startDuplicates("quick");
  const list = compatible();
  if (!list.length)
    throw Error("Ajoutez des fichiers compatibles avec cette action");
  if ($("action").value === "csv") {
    setBusy(true);
    $("cancel").disabled = true;
    try {
      const result = await api.exportCSV(
        list.map((f) => f.path),
        Number($("concurrency").value),
      );
      if (result.canceled) {
        $("progress-label").textContent = "Export CSV annulé";
        $("progress").style.width = "0%";
      }
      if (!result.canceled) {
        $("progress").style.width = "100%";
        $("progress-label").textContent =
          `CSV exporté — ${result.count} vidéo(s)`;
        log(`CSV enregistré : ${result.path} — ${result.count} vidéo(s).`);
        if (result.errors)
          log(
            `${result.errors} fichier(s) illisible(s) : consultez la colonne Erreur.`,
            "log-error",
          );
        state.csvTable = result.table;
        state.csvPath = result.path;
        state.csvSort = { column: -1, direction: 1 };
        renderCSVTable();
      }
    } finally {
      setBusy(false);
    }
    return;
  }
  const opts = options();
  if (list.length < state.files.length)
    log(
      `${state.files.length - list.length} fichier(s) non compatible(s) ignoré(s).`,
    );
  setBusy(true);
  try {
    await api.start(
      list.map((f) => f.path),
      opts,
    );
  } catch (e) {
    setBusy(false);
    throw e;
  }
}
$("run").onclick = guard(launch);
$("stop-after-current").onclick = guard(async () => {
  await api.stopAfterCurrent();
  $("stop-after-current").disabled = true;
  log("Arrêt demandé : les traitements en cours vont se terminer, aucun nouveau fichier ne sera lancé.");
});
$("cancel").onclick = guard(() => api.cancel());
$("diagnostic").onclick = guard(async () => {
  document.querySelector(".app-menu").open = false;
  const s = await api.status();
  showModal(
    "Installation et outils",
    s.checks
      .map(
        (c) =>
          `<div class="check-result">${c.ok ? "✓" : "⚠"} ${esc(c.name)}<small>${esc(c.detail)}</small></div>`,
      )
      .join("") +
      "<p>Si nécessaire, consultez le README : installation de FFmpeg et compilation du composant macOS.</p>",
  );
});
$("history").onclick = guard(async () => {
  document.querySelector(".app-menu").open = false;
  const jobs = await api.history();
  showModal(
    "Historique des lots",
    jobs.length
      ? jobs
          .map(
            (j) =>
              `<div class="history-item"><strong>${esc(j.options.action)} · ${new Date(j.date).toLocaleString("fr-FR")}</strong><p>${esc(j.status)} — ${j.results.filter((r) => r.status === "done").length}/${j.paths.length} réussi(s) ${esc(j.error || "")}</p>${!["rename", "concat"].includes(j.options.action) ? `<button data-resume="${j.id}">Reprendre les fichiers non terminés</button>` : ""}${j.results
                .flatMap((r) => r.outputs || [])
                .slice(0, 3)
                .map(
                  (p) =>
                    `<button data-reveal="${esc(p)}">Voir ${esc(p.split("/").pop())}</button>`,
                )
                .join("")}</div>`,
          )
          .join("")
      : "Aucun lot exécuté.",
  );
});
$("modal-body").onclick = guard(async (e) => {
  if (e.target.dataset.reveal) await api.reveal(e.target.dataset.reveal);
  if (e.target.dataset.resume) {
    setBusy(true);
    try {
      await api.resume(e.target.dataset.resume);
      $("modal").close();
    } catch (error) {
      setBusy(false);
      throw error;
    }
  }
});
// Réception des événements du moteur : progression, résultats, journal et état disponible.
api.onEvent((e) => {
  if (e.type === "batch-progress") {
    for (const f of e.active) state.fileJobs.set(f.source, {status: "running", progress: f.progress});
    refreshFileJobs();
    $("progress").style.width = `${e.progress * 100}%`;
    $("progress-label").textContent =
      `${e.completed}/${e.total} terminé(s) — ` +
      e.active
        .map(
          (f) =>
            `${f.source.split(/[\\/]/).pop()} : ${Math.round(f.progress * 100)} %`,
        )
        .join(" · ");
    return;
  }
  if (e.type === "csv-progress") {
    $("progress").style.width =
      `${e.total ? (e.completed / e.total) * 95 : 0}%`;
    $("progress-label").textContent =
      e.phase === "write"
        ? "Écriture du CSV…"
        : `Analyse de la vidéo ${e.index} sur ${e.total} — ${e.file.split(/[\\/]/).pop()} (${e.completed} terminée(s))`;
    return;
  }
  if (e.type === "scan") {
    if (e.phase === "search") {
      $("status").textContent = "Recherche des fichiers…";
      $("progress-label").textContent =
        "Recherche des fichiers…" + (e.directory ? " — " + e.directory : "");
      $("progress").style.width = "0%";
    } else if (["file", "progress"].includes(e.phase)) {
      const text = `Analyse du fichier ${e.index} sur ${e.total} — ${e.file.split(/[\\/]/).pop()}`;
      $("status").textContent = `Analyse ${e.index}/${e.total}`;
      $("progress-label").textContent = text;
      $("progress").style.width =
        `${e.total ? (e.completed / e.total) * 100 : 0}%`;
    } else if (e.phase === "done") {
      $("progress").style.width = "100%";
      $("progress-label").textContent =
        `Scan terminé — ${e.added} média(s) chargé(s), ${e.ignored} ignoré(s)`;
    } else if (e.phase === "error") {
      $("progress-label").textContent = "Échec du scan — " + e.error;
    }
    return;
  }
  if (e.type === "menu-action" && !state.busy) {
    $(e.id)?.click();
  }
  if (e.type === "incoming") { drainDock(); }
  if (e.type === "log") log(e.message);
  if (e.type === "progress") {
    if (state.batchAction === "concat") {
      for (const path of state.batchPaths) state.fileJobs.set(path, {status: "running", progress: e.progress});
      refreshFileJobs();
    }
    $("progress").style.width = `${e.progress * 100}%`;
  }
  if (e.type === "batch-active") {
    $("stop-after-current").disabled = false;
    state.batchPaths = e.paths || [];
    state.batchAction = e.action;
    state.fileJobs.clear();
    if (e.action === "concat") for (const path of state.batchPaths)
      state.fileJobs.set(path, {status: "running", progress: 0});
    refreshFileJobs();
  }
  if (e.type === "start") {
    $("progress-label").textContent =
      `${e.index + 1} / ${e.total} · ${e.source.split("/").pop()}`;
    $("progress").style.width = "0%";
  }
  if (e.type === "item") {
    recordFileResult(e);
    refreshFileJobs();
    log(
      `${e.status === "done" ? "✓" : "✕"} ${e.source.split("/").pop()}${e.error ? " — " + e.error : ""}`,
      e.status === "done" ? "log-success" : "log-error",
    );
    for (const p of e.outputs || []) log("  → " + p);
  }
  if (e.type === "finished") {
    for (const result of e.results || []) recordFileResult(result);
    for (const [path, job] of state.fileJobs) if (job.status === "running")
      state.fileJobs.set(path, {status: e.status === "cancelled" ? "cancelled" : "error"});
    refreshFileJobs();
    if (e.options.action === "convert") {
      const summary = document.createElement("div");
      summary.className = "conversion-summary";
      const mo = bytes => typeof bytes === "number" && Number.isFinite(bytes)
        ? (bytes / 1000000).toLocaleString("fr-FR", {minimumFractionDigits: 2, maximumFractionDigits: 2})
        : "—";
      // Escaper les noms : le journal ne doit jamais interpréter un nom comme du HTML.
      summary.innerHTML = `<table><caption>Bilan des conversions</caption><thead><tr><th>Nom du fichier</th><th>Taille initiale (Mo)</th><th>Après conversion (Mo)</th><th>Remplacé</th></tr></thead><tbody>${(e.results || []).map(r => `<tr><td>${esc(r.source.split(/[\\/]/).pop())}${r.status === "done" ? "" : r.status === "cancelled" ? " (annulé)" : " (échec)"}</td><td>${mo(r.initialSize)}</td><td>${r.status === "done" ? mo(r.convertedSize) : "—"}</td><td>${r.status !== "done" ? "—" : r.keptOriginal ? "Non — original conservé" : r.replaced ? "Oui" : "Non — sortie séparée"}</td></tr>`).join("")}</tbody></table>`;
      $("log").append(summary);
      $("log").scrollTop = $("log").scrollHeight;
    }
    if (e.options.action === "rename" || e.options.trash) {
      const done = new Map(
        e.results.filter((r) => r.status === "done" && !r.keptOriginal).map((r) => [r.source, r]),
      );
      state.pendingRefresh = state.files.flatMap((f) => {
        const r = done.get(f.path);
        if (!r) return [f.path];
        return r.outputs?.length ? r.outputs : [f.path];
      });
      if (
        e.options.action === "concat" &&
        e.options.trash &&
        e.status === "done"
      )
        state.pendingRefresh = [...state.files
          .filter((f) => !e.paths.includes(f.path))
          .map((f) => f.path), ...e.results.flatMap(r => r.outputs || [])];
    }
    $("progress").style.width = e.status === "done" ? "100%" : "0%";
    $("progress-label").textContent =
      e.status === "done"
        ? "Lot terminé"
        : e.status === "stopped"
          ? "Lot arrêté — traitements en cours terminés"
          : e.status === "cancelled"
          ? "Lot annulé"
          : "Lot terminé avec erreurs";
    if (e.error) log(e.error, "log-error");
    log(
      "Journal enregistré. L’historique permet de reprendre les fichiers non terminés.",
    );
  }
  if (e.type === "fatal") log(e.error, "log-error");
  if (e.type === "idle") {
    for (const [path, job] of state.fileJobs) if (job.status === "running")
      state.fileJobs.set(path, {status: "error"});
    state.batchAction = null;
    refreshFileJobs();
    setBusy(false);
    if (state.pendingRefresh) {
      const paths = state.pendingRefresh;
      delete state.pendingRefresh;
      guard(async () => {
        state.files = [];
        state.current = null;
        state.edits = {};
        await select(null);
        if (paths.length) await addPaths(paths, true);
      })();
    }
  }
});
guard(async () => {
  const s = await api.status();
  state.script = s.script;
  state.platform = s.platform || "darwin";
  state.presets = s.presets || state.presets;
  state.presetsPath = s.presetsPath;
  renderSettings();
  const failed = s.checks.filter((c) => !c.ok);
  if (failed.length)
    log(
      "Installation à compléter : " + failed.map((c) => c.name).join(", "),
      "log-error",
    );
  $("finder-selection").hidden = state.platform !== "darwin";
  dockReady = true; await drainDock();
})();
