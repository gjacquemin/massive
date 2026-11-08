/** Vue des doublons. Les fichiers, le journal et la barre de tâches restent ceux de Massive. */
(() => {
  let session = { files: [], pairs: [], errors: [] },
    timer;
  const rank = (a, b) =>
    b.size - a.size || (b.bitRate || 0) - (a.bitRate || 0) || b.mtime - a.mtime;
  function groups() {
    const parent = new Map(session.files.map((f) => [f.path, f.path]));
    const root = (p) => {
      while (parent.get(p) !== p) p = parent.get(p);
      return p;
    };
    const pairs = session.pairs.filter(
      (p) => parent.has(p.a) && parent.has(p.b),
    );
    for (const p of pairs) parent.set(root(p.a), root(p.b));
    const map = new Map();
    for (const f of session.files) {
      const r = root(f.path);
      if (!map.has(r)) map.set(r, []);
      map.get(r).push(f);
    }
    return [...map.values()]
      .filter((g) => g.length > 1)
      .map((files) => ({
        files: files.sort(rank),
        pairs: pairs.filter((p) => files.some((f) => f.path === p.a)),
      }))
      .sort(
        (a, b) =>
          Math.max(...b.pairs.map((p) => p.confidence ?? p.score)) -
          Math.max(...a.pairs.map((p) => p.confidence ?? p.score)),
      );
  }
  const time = (n) => tc(n).split(".")[0];
  function render() {
    $("dup-selection").textContent =
      `${state.files.filter((f) => f.kind === "video").length} vidéo(s) dans la liste de gauche. Les fichiers audio et image sont ignorés. Ajoutez vos fichiers ici ou via le Dock, puis lancez le scan.`;
    const found = groups();
    $("dup-summary").textContent =
      `${session.files.length} vidéo(s) analysée(s) · ${found.length} groupe(s) · ${session.errors.length} erreur(s)${session.status === "cancelled" ? " · Interrompu — relancez pour reprendre" : ""}`;
    $("dup-results").innerHTML =
      found
        .map(
          (g, i) =>
            `<section class="dup-group"><h3>Groupe ${i + 1} · ${Math.max(...g.pairs.map((p) => p.score))} / 100</h3><p class="hint">Meilleure version à gauche : taille, puis débit, puis date. Un groupe peut réunir des liens indirects ; vérifiez les correspondances ci-dessous.</p><div class="dup-cards">${g.files.map((f, j) => `<article class="dup-card" data-file="${esc(f.path)}"><video controls preload="none" src="${esc(f.url)}" ${f.thumbUrl ? `poster="${esc(f.thumbUrl)}"` : ""}></video><input class="dup-title" aria-label="Nom du fichier" title="${esc(f.path)}" value="${esc(f.name)}" ${state.busy ? "disabled" : ""}><p>${j === 0 ? "★ " : ""}${time(f.duration)} · ${f.width} × ${f.height}<br>${(f.size / 1048576).toFixed(1)} Mo · ${((f.bitRate || 0) / 1e6).toFixed(2)} Mbit/s</p><div class="dup-actions"><button data-command="proxy" ${state.busy ? "disabled" : ""}>Aperçu</button><button data-command="reveal" title="${state.platform === "darwin" ? "Révéler dans le Finder" : "Afficher dans l’Explorateur"}" ${state.busy ? "disabled" : ""}>↗</button><button data-command="trash" ${state.busy ? "disabled" : ""}>Corbeille</button></div></article>`).join("")}</div><details open><summary>Correspondances visuelles</summary>${g.pairs.map((p) => `<div class="dup-evidence"><strong>${esc(p.classification)} · ${p.score} / 100 · ${p.mode === "exact" ? "copie binaire vérifiée" : p.mode === "quick" ? (p.matchPolicy === "temporal-supported" ? "piste prudente, à approfondir" : "scan rapide, à vérifier") : "analyse à 1 image/s"}</strong><p>${esc(session.files.find((f) => f.path === p.a)?.name)} : ${p.coverageA.toFixed(1)} % ↔ ${esc(session.files.find((f) => f.path === p.b)?.name)} : ${p.coverageB.toFixed(1)} % · ${p.common.toFixed(1)} s communes</p>${p.ranges.map((r) => `<button class="quiet" data-a="${esc(p.a)}" data-b="${esc(p.b)}" data-ta="${r.a[0]}" data-tb="${r.b[0]}">${time(r.a[0])}–${time(r.a[1])} ↔ ${time(r.b[0])}–${time(r.b[1])}</button>`).join("")}</div>`).join("")}</details></section>`,
        )
        .join("") ||
      '<p class="hint">Aucun groupe trouvé pour le moment. Une analyse approfondie peut retrouver des extraits manqués par le scan rapide.</p>';
    if (session.errors.length) {
      const el = document.createElement("details");
      el.innerHTML =
        "<summary>Fichiers ignorés / erreurs</summary>" +
        session.errors
          .map((e) => `<p>${esc(e.file || "")} — ${esc(e.error)}</p>`)
          .join("");
      $("dup-results").append(el);
    }
  }
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(render, 200);
  };
  // La liste commune est l’unique source de vérité, y compris les dépôts Dock.
  window.syncDuplicateSelection = () => {
    const paths = new Set(
      state.files.filter((f) => f.kind === "video").map((f) => f.path),
    );
    session.files = session.files.filter((f) => paths.has(f.path));
    session.pairs = session.pairs.filter(
      (p) => paths.has(p.a) && paths.has(p.b),
    );
    render();
  };
  window.startDuplicates = async (mode) => {
    if (state.busy) return;
    const paths = state.files
      .filter((f) => f.kind === "video")
      .map((f) => f.path);
    if (paths.length < 2)
      throw Error("Ajoutez au moins deux vidéos dans la liste de gauche.");
    const options = { mode, concurrency: Number($("concurrency").value) };
    for (const key of [
      "scene",
      "distance",
      "fastSamples",
      "denseDistance",
      "extendedDistance",
      "extendedMaxMean",
      "minMatches",
      "offsetTolerance",
      "minPercent",
      "endPercent",
      "minSeconds",
    ])
      options[key] = Number($("dup-" + key).value);
    options.quickMethod = $("dup-quickMethod").value;
    options.extendedEnabled = $("dup-extendedEnabled").checked;
    session = {
      paths,
      options,
      files: [],
      pairs: [],
      errors: [],
      status: "running",
    };
    render();
    setBusy(true);
    $("progress").style.width = "0%";
    log(
      `Doublons — ${mode === "deep" ? "analyse approfondie à 1 image/s" : "scan rapide"} : ${paths.length} vidéo(s) de la liste`,
    );
    try {
      await api.duplicatesStart(paths, options);
    } catch (error) {
      setBusy(false);
      throw error;
    }
  };
  $("dup-quick").onclick = guard(() => window.startDuplicates("quick"));
  $("dup-deep").onclick = guard(() => window.startDuplicates("deep"));
  async function change(file, operation, title) {
    if (state.busy) return;
    const before = new Set(session.files.map((f) => f.path));
    setBusy(true);
    try {
      session = await api.duplicatesAction(file, operation, title);
      const newFile = session.files.find((f) => !before.has(f.path));
      state.files = state.files.flatMap((f) =>
        f.path !== file ? [f] : newFile ? [newFile] : [],
      );
      if (state.current === file) {
        state.current = newFile?.path || null;
        await select(state.current);
      }
      renderFiles();
      render();
    } finally {
      setBusy(false);
    }
  }
  $("dup-results").addEventListener(
    "change",
    guard(async (e) => {
      if (!e.target.matches(".dup-title")) return;
      const file = e.target.closest("[data-file]").dataset.file;
      try {
        await change(file, "rename", e.target.value);
      } catch (error) {
        render();
        throw error;
      }
    }),
  );
  $("dup-results").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches(".dup-title")) e.target.blur();
  });
  $("dup-results").onclick = guard(async (e) => {
    const jump = e.target.closest("[data-ta]");
    if (jump) {
      for (const card of $("dup-results").querySelectorAll("[data-file]")) {
        const t =
          card.dataset.file === jump.dataset.a
            ? Number(jump.dataset.ta)
            : card.dataset.file === jump.dataset.b
              ? Number(jump.dataset.tb)
              : null;
        if (t !== null) {
          const v = card.querySelector("video");
          if (v.readyState) v.currentTime = t;
          else {
            v.addEventListener("loadedmetadata", () => (v.currentTime = t), {
              once: true,
            });
            v.load();
          }
        }
      }
      return;
    }
    const button = e.target.closest("[data-command]");
    if (!button || state.busy) return;
    const card = button.closest("[data-file]"),
      file = card.dataset.file;
    if (button.dataset.command === "trash") await change(file, "trash");
    if (button.dataset.command === "reveal") await api.reveal(file);
    if (button.dataset.command === "proxy") {
      setBusy(true);
      try {
        card.querySelector("video").src = await api.preview(file, true);
      } finally {
        setBusy(false);
      }
    }
  });
  api.onEvent((e) => {
    if (e.type === "duplicate-file") {
      session.files.push(e.file);
      schedule();
    }
    if (e.type === "duplicate-pair") {
      session.pairs.push(e.pair);
      schedule();
    }
    if (e.type === "duplicate-detail") {
      $("progress-label").textContent =
        `${e.phase} — ${e.file.split(/[\\/]/).pop()} · ${time(e.time)} / ${time(e.duration)}`;
    }
    if (e.type === "duplicate-progress") {
      $("progress-label").textContent =
        `${e.phase} — ${e.completed}/${e.total || "?"} · ${e.errors} erreur(s)${e.file ? " — " + e.file.split(/[\\/]/).pop() : ""}`;
      $("progress").style.width =
        `${e.total ? (100 * e.completed) / e.total : 0}%`;
    }
    if (e.type === "duplicate-done") {
      clearTimeout(timer);
      session = e.session;
      render();
      $("progress-label").textContent =
        `Doublons : ${session.status === "done" ? "analyse terminée" : "analyse interrompue"} — ${session.files.length} vidéo(s), ${session.errors.length} erreur(s)`;
      log($("progress-label").textContent);
      if (session.status === "done") $("progress").style.width = "100%";
    }
    if (e.type === "idle") schedule();
  });
  if (api.duplicatesRestore)
    guard(async () => {
      const restored = await api.duplicatesRestore();
      if (!restored) return;
      session = {
        ...restored,
        files: restored.files.filter((f) =>
          state.files.some((s) => s.path === f.path),
        ),
      };

      for (const key of [
        "scene",
        "distance",
        "fastSamples",
        "denseDistance",
        "extendedDistance",
        "extendedMaxMean",
        "minMatches",
        "offsetTolerance",
        "minPercent",
        "endPercent",
        "minSeconds",
      ])
        if (restored.options?.[key] != null)
          $("dup-" + key).value = restored.options[key];
      $("dup-quickMethod").value = restored.options?.quickMethod || "fast";
      $("dup-extendedEnabled").checked =
        restored.options?.extendedEnabled !== false;
      render();
    })();
})();
