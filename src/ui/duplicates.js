/** Vue des doublons. Les fichiers, le journal et la barre de tâches restent ceux de Massive. */
(() => {
  let session = { files: [], pairs: [], errors: [] },
    timer;
  const pendingTrash = new Set();
  let trashQueue = Promise.resolve();
  const rank = (a, b) =>
    b.size - a.size || (b.bitRate || 0) - (a.bitRate || 0) || b.mtime - a.mtime;
  function groups() {
    const visible = session.files.filter((f) => !pendingTrash.has(f.path));
    const parent = new Map(visible.map((f) => [f.path, f.path]));
    const root = (p) => {
      while (parent.get(p) !== p) p = parent.get(p);
      return p;
    };
    const prior = new Map();
    for (const f of visible)
      if (f.reviewGroup) {
        if (prior.has(f.reviewGroup))
          parent.set(root(f.path), root(prior.get(f.reviewGroup)));
        else prior.set(f.reviewGroup, f.path);
      }
    const pairs = session.pairs.filter(
      (p) => parent.has(p.a) && parent.has(p.b),
    );
    for (const p of pairs) parent.set(root(p.a), root(p.b));
    const map = new Map();
    for (const f of visible) {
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
          Math.max(0, ...b.pairs.map((p) => p.confidence ?? p.score)) -
          Math.max(0, ...a.pairs.map((p) => p.confidence ?? p.score)),
      );
  }
  const time = (n) => tc(n).split(".")[0];
  // Atténuer chaque valeur identique à la carte de référence, jamais toute la carte.
  // Comparer les données brutes : un arrondi identique peut masquer une différence.
  function sameField(file, reference, keys) {
    return (
      file !== reference &&
      keys.every(
        (key) =>
          file[key] != null &&
          reference[key] != null &&
          file[key] === reference[key],
      )
    );
  }
  function field(file, reference, key, label, keys = [key]) {
    return `<span data-field="${key}" class="${sameField(file, reference, keys) ? "dup-identical" : ""}">${esc(label)}</span>`;
  }
  function metadata(file, reference) {
    if (file.kind === "image")
      return (
        field(file, reference, "resolution", `${file.width} × ${file.height}`, [
          "width",
          "height",
        ]) +
        " · " +
        field(
          file,
          reference,
          "size",
          `${(file.size / 1048576).toFixed(1)} Mo`,
        ) +
        " · " +
        esc(file.format || "image")
      );
    return (
      [
        field(file, reference, "duration", time(file.duration)),
        field(file, reference, "resolution", `${file.width} × ${file.height}`, [
          "width",
          "height",
        ]),
      ].join(" · ") +
      "<br>" +
      [
        field(
          file,
          reference,
          "size",
          `${(file.size / 1048576).toFixed(1)} Mo`,
        ),
        field(
          file,
          reference,
          "bitRate",
          `${((file.bitRate || 0) / 1e6).toFixed(2)} Mbit/s`,
        ),
      ].join(" · ")
    );
  }
  function render() {
    $("dup-selection").textContent =
      `${state.files.filter((f) => ["video", "image"].includes(f.kind)).length} média(s) dans la liste de gauche. Vidéos et images sont comparées séparément ; les fichiers audio sont ignorés. Ajoutez vos fichiers ici ou via le Dock, puis lancez le scan.`;
    const found = groups();
    $("dup-summary").textContent =
      `${session.files.length} média(s) analysé(s) · ${found.length} groupe(s) · ${session.errors.length} erreur(s)${session.status === "cancelled" ? " · Interrompu — relancez pour reprendre" : ""}`;
    $("dup-results").innerHTML =
      found
        .map(
          (g, i) =>
            `<section class="dup-group"><h3>Groupe ${i + 1} · ${g.pairs.length ? Math.max(...g.pairs.map((p) => p.score)) + " / 100" : "À revoir — lien indirect"}</h3><p class="hint">Meilleure version à gauche : taille, puis débit, puis date. Un groupe peut réunir des liens indirects ; vérifiez les correspondances ci-dessous.</p><div class="dup-cards">${g.files.map((f, j) => `<article class="dup-card" data-file="${esc(f.path)}">${f.kind === "image" ? `<img class="dup-image" src="${esc(f.thumbUrl || f.url)}" alt="${esc(f.name)}">` : `<video controls preload="none" src="${esc(f.url)}" ${f.thumbUrl ? `poster="${esc(f.thumbUrl)}"` : ""}></video>`}<input class="dup-title${sameField(f, g.files[0], ["name"]) ? " dup-identical" : ""}" aria-label="Nom du fichier" title="${esc(f.path)}" value="${esc(f.name)}" ${state.busy ? "disabled" : ""}><p>${j === 0 ? "★ " : ""}${metadata(f, g.files[0])}</p><div class="dup-actions">${f.kind === "image" ? "" : `<button data-command="proxy" ${state.busy ? "disabled" : ""}>Aperçu</button>`}<button data-command="reveal" title="${state.platform === "darwin" ? "Révéler dans le Finder" : "Afficher dans l’Explorateur"}" ${state.busy ? "disabled" : ""}>↗</button><button class="${j > 0 ? "primary" : ""}" data-command="trash" ${state.busy ? "disabled" : ""}>Corbeille</button></div></article>`).join("")}</div><details open><summary>Correspondances visuelles</summary>${g.pairs.map((p) => `<div class="dup-evidence"><strong>${esc(p.classification)} · ${p.score} / 100 · ${p.mode === "exact" ? "copie binaire vérifiée" : p.image ? "comparaison d’images" : p.mode === "quick" ? (p.matchPolicy === "temporal-supported" ? "piste prudente, à approfondir" : "scan rapide, à vérifier") : "analyse à 1 image/s"}</strong>${p.image ? "<p>Image entière comparée ; vérifiez les détails avant de jeter une version.</p>" : `<p>${esc(session.files.find((f) => f.path === p.a)?.name)} : ${p.coverageA.toFixed(1)} % ↔ ${esc(session.files.find((f) => f.path === p.b)?.name)} : ${p.coverageB.toFixed(1)} % · ${p.common.toFixed(1)} s communes</p>`}${p.ranges.map((r) => `<button class="quiet" data-a="${esc(p.a)}" data-b="${esc(p.b)}" data-ta="${r.a[0]}" data-tb="${r.b[0]}">${time(r.a[0])}–${time(r.a[1])} ↔ ${time(r.b[0])}–${time(r.b[1])}</button>`).join("")}</div>`).join("")}</details></section>`,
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
      state.files
        .filter((f) => ["video", "image"].includes(f.kind))
        .map((f) => f.path),
    );
    session.files = session.files.filter((f) => paths.has(f.path));
    session.pairs = session.pairs.filter(
      (p) => paths.has(p.a) && paths.has(p.b),
    );
    render();
  };
  window.startDuplicates = async (mode) => {
    if (state.busy) return;
    if (pendingTrash.size)
      throw Error("Les mises à la corbeille sont encore en cours.");
    const paths = state.files
      .filter((f) => ["video", "image"].includes(f.kind))
      .map((f) => f.path);
    if (paths.length < 2)
      throw Error(
        "Ajoutez au moins deux vidéos ou images dans la liste de gauche.",
      );
    const options = { mode, concurrency: Number($("concurrency").value) };
    for (const key of [
      "imageDistance",
      "imageColor",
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
  function trashImmediately(file) {
    if (pendingTrash.has(file)) return;
    // Figer les familles avant de masquer une carte : ne pas perdre les liens indirects.
    for (const group of groups()) {
      const id = group.files[0].reviewGroup || group.files[0].path;
      for (const f of group.files) f.reviewGroup = id;
    }
    pendingTrash.add(file);
    render();
    // Les appels natifs sont sérialisés ; les clics suivants restent immédiats.
    trashQueue = trashQueue.then(async () => {
      try {
        session = await api.duplicatesAction(file, "trash");
        state.files = state.files.filter((f) => f.path !== file);
        if (state.current === file) state.current = null;
        renderFiles();
      } catch (error) {
        log("Échec de mise à la corbeille : " + file + " — " + error.message);
      } finally {
        pendingTrash.delete(file);
        render();
      }
    });
  }
  async function change(file, operation, title) {
    if (state.busy) return;
    if (pendingTrash.size)
      throw Error(
        "Attendez la fin des mises à la corbeille avant de renommer.",
      );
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
  // Une lecture synchronisée suit un lien réel, jamais un lien indirect du groupe.
  const automaticPlay = new WeakSet();
  const activePlayback = new WeakMap();
  const review = $("dup-results");
  async function seekReady(video, time) {
    if (!video.readyState) {
      await new Promise((resolve, reject) => {
        const cleanup = () => {
          video.removeEventListener("loadedmetadata", loaded);
          video.removeEventListener("error", failed);
          clearTimeout(timeout);
        };
        const loaded = () => {
          cleanup();
          resolve();
        };
        const failed = () => {
          cleanup();
          reject(Error("Aperçu indisponible : utilisez le bouton Aperçu."));
        };
        const timeout = setTimeout(failed, 15000);
        video.addEventListener("loadedmetadata", loaded);
        video.addEventListener("error", failed);
        video.load();
      });
    }
    video.currentTime = Math.max(0, time);
  }
  review.addEventListener(
    "play",
    guard(async (event) => {
      const source = event.target;
      if (!source.matches("video")) return;
      if (automaticPlay.delete(source)) return;
      const group = source.closest(".dup-group");
      const file = source.closest("[data-file]").dataset.file;
      const pair = session.pairs
        .filter((p) => p.a === file || p.b === file)
        .sort((a, b) => b.score - a.score)[0];
      if (!pair?.ranges?.length) return;
      const range = pair.ranges[0];
      const cards = [...group.querySelectorAll("[data-file]")];
      const left = cards
        .find((c) => c.dataset.file === pair.a)
        ?.querySelector("video");
      const right = cards
        .find((c) => c.dataset.file === pair.b)
        ?.querySelector("video");
      if (!left || !right) return;
      // Arrêter une éventuelle comparaison précédente avant de préparer celle-ci.
      activePlayback.delete(group);
      for (const video of group.querySelectorAll("video")) video.pause();
      const token = { videos: [left, right], preparing: true };
      activePlayback.set(group, token);
      try {
        await Promise.all([
          seekReady(left, range.a[0]),
          seekReady(right, range.b[0]),
        ]);
        if (activePlayback.get(group) !== token || !source.isConnected) return;
        token.preparing = false;
        for (const video of token.videos) automaticPlay.add(video);
        await Promise.all(token.videos.map((video) => video.play()));
      } catch (error) {
        activePlayback.delete(group);
        for (const video of token.videos) {
          automaticPlay.delete(video);
          video.pause();
        }
        throw error;
      }
    }),
    true,
  );
  for (const event of ["pause", "ended"])
    review.addEventListener(
      event,
      (e) => {
        if (
          !e.target.matches("video") ||
          (e.type === "pause" && !e.target.paused)
        )
          return;
        const group = e.target.closest(".dup-group"),
          active = activePlayback.get(group);
        if (!active || active.preparing || !active.videos.includes(e.target))
          return;
        activePlayback.delete(group);
        for (const video of active.videos) video.pause();
      },
      true,
    );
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
    if (button.dataset.command === "trash") trashImmediately(file);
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
        "imageDistance",
        "imageColor",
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
