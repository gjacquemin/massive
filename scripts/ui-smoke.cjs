// DOM/UI smoke test with a mocked local bridge (does not validate Electron IPC).
const { chromium } = require(
  process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES
    ? process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES + "/playwright"
    : "playwright",
);
const path = require("node:path");
const { pathToFileURL } = require("node:url");
(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.MASSIVE_TEST_CHROME
      ? { executablePath: process.env.MASSIVE_TEST_CHROME }
      : {}),
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({
    viewport: { width: 1420, height: 1050 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((platform) => {
    const files = [
      {
        path: "/media/Atelier robots.mp4",
        name: "Atelier robots.mp4",
        kind: "video",
        size: 32450000,
        width: 1920,
        height: 1080,
        duration: 120,
        mtime: 1600000000000,
        birthtime: 1500000000000,
        chapters: [
          { start: 0, end: 45 },
          { start: 45, end: 120 },
        ],
        audio: [{ codec_name: "aac" }],
      },
      {
        path: "/media/Entretien.mp4",
        name: "Entretien.mp4",
        kind: "video",
        size: 22340000,
        width: 1920,
        height: 1080,
        duration: 90,
        mtime: 1600000000000,
        birthtime: 1500000000000,
        audio: [],
      },
    ];
    window.renameCalls = 0;
    window.massive = {
      status: async () => ({
        checks: [{ name: "ffmpeg", ok: true }],
        script: "/custom.cjs",
        platform,
        presets: {
          sizes: [{ label: "FullHD portrait", width: 1080, height: 1920 }],
          ratios: [{ label: "4:3 portrait", ratio: "3:4" }],
        },
      }),
      incoming: async () => [],
      pick: async () => ["/media"],
      scan: async () => files,
      preview: async () => "",
      onEvent: (fn) => {
        (window.eventListeners ||= []).push(fn);
        window.sendEvent = (event) =>
          window.eventListeners.forEach((listener) => listener(event));
      },
      exportCSV: async (paths) => {
        window.csvPaths = paths;
        return {
          path: "/media/export.csv",
          count: paths.length,
          errors: 0,
          table: {
            columns: [
              "Titre",
              "Nom",
              "Chemin complet",
              "Conteneur",
              "Extension",
              "Taille (octets)",
            ],
            rows: Array.from({ length: 70 }, (_, i) => [
              "Vidéo " + i,
              "Test.mp4",
              paths[0],
              "mp4",
              ".mp4",
              i === 0 ? "100" : String(i),
            ]),
          },
        };
      },
      start: async (paths, o) => {
        window.started = { paths, o };
      },
      cancel: async () => {},
      onDrop: (fn) => {
        window.sendDrop = fn;
      },
      black: async () => [
        { start: 0, end: 60 },
        { start: 60, end: 120 },
      ],
      scriptRevision: async () => String(window.scriptVersion || 0),
      renamePlan: async () => (
        ++window.renameCalls,
        [
          { from: files[0].path, to: "/media/20200101 120000.mp4" },
          { from: files[1].path, to: files[1].path },
        ]
      ),
      editScript: async () => {},
      history: async () => [],
      resume: async () => {},
      reveal: async () => {},
    };
  }, process.env.MASSIVE_TEST_PLATFORM || "darwin");
  await page.goto(
    pathToFileURL(path.resolve(__dirname, "../src/ui/index.html")).href,
  );
  await page.evaluate(() => window.sendDrop({ paths: ["/media"] }));
  await page.waitForSelector(".file-row");
  await page.evaluate(() =>
    window.sendEvent({
      type: "scan",
      phase: "file",
      index: 2,
      total: 3,
      completed: 1,
      file: "/media/Test.mp4",
    }),
  );
  if (
    !(await page.locator("#progress-label").textContent()).includes(
      "Analyse du fichier 2 sur 3 — Test.mp4",
    )
  )
    throw Error("Scan progress missing");
  await page.evaluate(() =>
    window.sendEvent({
      type: "scan",
      phase: "done",
      total: 3,
      completed: 3,
      added: 2,
      ignored: 1,
    }),
  );
  if (
    !(await page.locator("#progress-label").textContent()).includes(
      "2 média(s) chargé(s), 1 ignoré(s)",
    )
  )
    throw Error("Scan summary missing");

  await page.click('[data-action="trim"]');
  for (const id of process.env.MASSIVE_TEST_PLATFORM === "win32"
    ? ["opt-fast", "trash"]
    : ["opt-fast", "opt-hardware", "trash"])
    if (!(await page.isChecked("#" + id)))
      throw Error("Default checkbox missing: " + id);
  await page.click('[data-action="rename"]');
  if (await page.isChecked("#trash")) throw Error("Trash active for rename");
  await page.click('[data-action="trim"]');
  if (!(await page.isChecked("#trash"))) throw Error("Trash preference lost");
  await page.uncheck("#opt-fast");
  await page.click('[data-action="convert"]');
  await page.click('[data-action="trim"]');
  if (await page.isChecked("#opt-fast")) throw Error("User choice lost");
  await page.check("#opt-fast");
  await page.fill("#start-seconds", "4");
  await page.locator("#start-seconds").dispatchEvent("change");
  if ((await page.inputValue("#start")) !== "00:00:04.000")
    throw Error("Seconds/timecode sync failed");
  await page.fill("#start", "5");
  await page.locator("#start").dispatchEvent("change");
  await page.fill("#end", "01:30");
  await page.locator("#end").dispatchEvent("change");
  if ((await page.inputValue("#start-seconds")) !== "5")
    throw Error("Timecode/seconds sync failed");
  const ordered = await page
    .locator("#settings .checkbox-group input")
    .evaluateAll((es) => es.map((e) => e.id));
  if (ordered[0] !== "opt-fast" || ordered[1] !== "opt-ffmpegDefaults")
    throw Error("Checkbox order");
  if (await page.locator("#play-range").count())
    throw Error("Old playback button remains");
  if ((await page.inputValue("#start")) !== "00:00:05.000")
    throw Error("Trim field not synchronized");
  if (await page.locator("#remove-start,#remove-end").count())
    throw Error("Old removal fields remain");
  await page.fill("#end-seconds", "117");
  await page.locator("#end-seconds").dispatchEvent("change");
  if (
    (await page.inputValue("#start")) !== "00:00:05.000" ||
    (await page.inputValue("#end")) !== "00:01:57.000"
  )
    throw Error("Removal inputs do not update selection immediately");
  if (
    !(await page.locator("#range-summary").textContent()).includes(
      "00:01:52.000",
    )
  )
    throw Error("Remaining duration not updated");
  await page.click("#run");
  let submitted = await page.evaluate(() => window.started);
  if (
    submitted.o.perFile["/media/Atelier robots.mp4"].start !== 5 ||
    submitted.o.perFile["/media/Atelier robots.mp4"].end !== 117
  )
    throw Error("Run ignores typed removals");
  if (submitted.o.perFile["/media/Entretien.mp4"].start !== 0)
    throw Error("Typing unexpectedly changes other files");
  await page.evaluate(() => {
    window.started = null;
    window.sendEvent({ type: "idle" });
  });
  await page.fill("#start-seconds", "2.5");
  await page.locator("#start-seconds").dispatchEvent("change");
  if (
    (await page.inputValue("#start")) !== "00:00:02.500" ||
    (await page.inputValue("#start-seconds")) !== "2.5"
  )
    throw Error("Decimal comma/cursor input changed");
  await page.fill("#end-seconds", "999");
  await page.click("#run");
  if ((await page.evaluate(() => window.started)) !== null)
    throw Error("Invalid removal launched job");
  await page.fill("#end-seconds", "");
  await page.click("#run");
  if ((await page.evaluate(() => window.started)) !== null)
    throw Error("Empty removal launched job");
  await page.fill("#end-seconds", "117");
  await page.locator("#end-seconds").dispatchEvent("change");
  await page.locator(".file-row").nth(1).click();
  await page.locator(".file-row").first().click();
  if (
    (await page.inputValue("#start")) !== "00:00:02.500" ||
    (await page.inputValue("#end")) !== "00:01:57.000"
  )
    throw Error("Removal not retained per file");
  await page.fill("#start-seconds", "2");
  await page.locator("#start-seconds").dispatchEvent("change");
  await page.fill("#end-seconds", "117");
  await page.locator("#end-seconds").dispatchEvent("change");
  await page.click("#apply-removals");
  if (
    !(await page.evaluate(() => window.started))?.o.perFile[
      "/media/Entretien.mp4"
    ]
  )
    throw Error("Apply did not launch");
  await page.evaluate(() => window.sendEvent({ type: "idle" }));
  await page.click('[data-action="split"]');
  if (!(await page.isChecked("#opt-fast")))
    throw Error("Split default not fast");
  if (await page.locator("#start").isVisible())
    throw Error("Trim controls visible for split");
  if ((await page.inputValue("#opt-splitMode")) !== "black")
    throw Error("Black detection not default");
  await page.selectOption("#opt-splitMode", "chapters");
  await page.click("#detect");
  if ((await page.locator(".segment").count()) !== 2)
    throw Error("Missing chapters");
  await page.locator(".segment").first().locator("[data-field=end]").click();
  if ((await page.inputValue("#seek")) !== "45")
    throw Error("Segment end did not seek");
  await page.locator(".segment").first().locator("[data-field=start]").click();
  if ((await page.inputValue("#seek")) !== "0")
    throw Error("Segment start did not seek");
  await page.locator(".segment").first().locator("[data-edit]").click();
  await page.locator(".segment").first().locator("[data-field=end]").fill("40");
  await page
    .locator(".segment")
    .first()
    .locator("[data-field=end]")
    .dispatchEvent("change");
  if (
    (await page
      .locator(".segment")
      .first()
      .locator("[data-field=end]")
      .inputValue()) !== "00:00:40.000"
  )
    throw Error("Segment edit failed");
  await page.click('[data-action="concat"]');
  await page.locator(".file-row").first().locator('[data-move="1"]').click();
  if (
    !(await page.locator(".file-name").first().textContent()).includes(
      "Entretien",
    )
  )
    throw Error("Order not changed");
  await page.click('[data-action="trim"]');
  await page.locator(".file-row").nth(1).click();
  await page.screenshot({
    path: path.resolve(__dirname, "../../ui-review.png"),
    fullPage: true,
  });
  await page.click("#run");
  const job = await page.evaluate(() => window.started);
  if (
    job.paths.length !== 2 ||
    job.o.perFile["/media/Entretien.mp4"].start !== 2
  )
    throw Error("Batch trim recipe lost");
  await page.evaluate(() => window.sendEvent({ type: "idle" }));
  await page.click('[data-action="rename"]');
  if (await page.locator("#opt-utc").count()) throw Error("UTC option remains");
  await page.waitForFunction(() =>
    document.querySelector("#rename-live").textContent.includes("20200101"),
  );
  if (await page.locator(".viewer").isVisible())
    throw Error("Rename video visible");
  await page.click('[data-rename-preset="name"]');
  if (await page.locator("#opt-prefix").isVisible())
    throw Error("Custom fields visible in preset");
  await page.click('[data-rename-preset="personal"]');
  if (!(await page.locator("#opt-prefix").isVisible()))
    throw Error("Custom fields missing");
  await page.waitForFunction(() =>
    document.querySelector("#rename-live .rename-unchanged"),
  );
  if (
    (await page
      .locator(".rename-unchanged")
      .evaluate((el) => getComputedStyle(el).opacity)) !== "0.5"
  )
    throw Error("Unchanged opacity");
  await page.waitForTimeout(700);
  const beforeScriptSave = await page.evaluate(() => window.renameCalls);
  await page.evaluate(() => (window.scriptVersion = 1));
  await page.waitForFunction((n) => window.renameCalls > n, beforeScriptSave);
  await page.waitForTimeout(700);
  const beforeGUI = await page.evaluate(() => window.renameCalls);
  await page.fill("#opt-prefix", "Expo ");
  await page.waitForFunction((n) => window.renameCalls > n, beforeGUI);
  await page.click('[data-action="resize"]');
  await page.selectOption("#preset", "0");
  if (
    (await page.inputValue("#opt-width")) !== "1080" ||
    (await page.inputValue("#opt-height")) !== "1920"
  )
    throw Error("Preset failed");
  if (
    !(await page.evaluate(
      () =>
        !!(
          document
            .querySelector(".viewer")
            .compareDocumentPosition(
              document.querySelector("#process-settings"),
            ) & Node.DOCUMENT_POSITION_FOLLOWING
        ),
    ))
  )
    throw Error("Preview must precede process settings");
  await page.click('[data-action="aspect"]');
  await page.click('[data-action="resize"]');
  if ((await page.inputValue("#opt-width")) !== "1080")
    throw Error("Process settings not retained");
  await page.click('[data-action="convert"]');
  if (
    !(await page.isChecked("#opt-ffmpegDefaults")) ||
    !(await page.isDisabled("#opt-crf"))
  )
    throw Error("Defaults not applied");
  await page.uncheck("#opt-ffmpegDefaults");
  if (await page.isDisabled("#opt-crf"))
    throw Error("Custom quality unavailable");
  await page.click('[data-action="thumbnail"]');
  if (
    (await page.isChecked("#opt-keepThumbnail")) ||
    (await page.locator("#editor").isVisible())
  )
    throw Error("Thumbnail layout/default wrong");
  if (
    process.env.MASSIVE_TEST_PLATFORM === "win32" &&
    (await page.locator("#opt-setIcon").count())
  )
    throw Error("Finder checkbox exposed on Windows");
  await page.evaluate(() => {
    window.massive.scan = async () => [
      {
        path: "/media/test.AVI",
        name: "test.AVI",
        kind: "video",
        duration: 60,
        size: 1000,
      },
    ];
  });
  await page.click("#clear");
  await page.evaluate(() => window.sendDrop({ paths: ["/media/test.AVI"] }));
  await page.waitForSelector(".file-row");
  await page.click('[data-action="trim"]');
  if (await page.isChecked("#opt-fast"))
    throw Error("Fast mode active for AVI");
  await page.click('[data-action="csv"]');
  if ((await page.isChecked("#trash")) || !(await page.isDisabled("#trash")))
    throw Error("CSV trash active");
  if (await page.locator("#settings").isVisible())
    throw Error("CSV encoding shown");
  await page.click("#run");
  if ((await page.evaluate(() => window.csvPaths))?.length !== 1)
    throw Error("CSV selection not sent");
  await page.waitForSelector("#csv-results tbody tr");
  await page.click('[data-csv-sort="5"]');
  if (
    (await page
      .locator("#csv-results tbody tr")
      .first()
      .locator("td")
      .last()
      .textContent()) !== "1"
  )
    throw Error("CSV numeric sorting");
  await page.click('[data-csv-sort="5"]');
  if (
    (await page
      .locator("#csv-results tbody tr")
      .first()
      .locator("td")
      .last()
      .textContent()) !== "100"
  )
    throw Error("CSV descending sorting");
  const viewerBefore = await page.locator(".viewer").boundingBox();
  await page
    .locator(".csv-scroll")
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  const viewerAfter = await page.locator(".viewer").boundingBox();
  if (viewerBefore.y !== viewerAfter.y || viewerAfter.y < 0)
    throw Error("CSV preview scrolls away");
  await page.locator(".csv-scroll").evaluate((el) => (el.scrollTop = 0));
  await page.locator("#csv-results tbody tr").first().click();
  if (!(await page.locator("#csv-results tr.selected").count()))
    throw Error("CSV row selection");
  await page.click('[data-action="trim"]');
  if (!(await page.locator("#settings").isVisible()))
    throw Error("Encoding not restored");
  await page.evaluate(() =>
    window.sendEvent({
      type: "batch-progress",
      completed: 1,
      total: 3,
      progress: 0.5,
      active: [{ source: "/media/b.mp4", progress: 0.5 }],
    }),
  );
  if (!(await page.textContent("#progress-label")).includes("b.mp4 : 50 %"))
    throw Error("Parallel progress missing");
  await page.evaluate(() =>
    window.sendEvent({
      type: "csv-progress",
      phase: "progress",
      index: 2,
      total: 3,
      completed: 2,
      file: "/media/b.mp4",
    }),
  );
  if (!(await page.textContent("#progress-label")).includes("2 sur 3"))
    throw Error("CSV progress missing");
  await page.evaluate(() =>
    window.sendEvent({
      type: "csv-progress",
      phase: "write",
      total: 3,
      completed: 3,
    }),
  );
  if (!(await page.textContent("#progress-label")).includes("Écriture du CSV"))
    throw Error("CSV write phase missing");
  await page.evaluate(() => {
    window.massive.duplicatesStart = async (paths, options) => {
      window.duplicatePaths = paths;
      window.duplicateOptions = options;
    };
    window.massive.duplicatesAction = async (file, op, title) => {
      window.duplicateAction = { file, op, title };
      const s = window.duplicateFixture;
      if (op === "trash") {
        s.files = s.files.filter((f) => f.path !== file);
        s.pairs = [];
      }
      if (op === "rename") {
        const f = s.files.find((f) => f.path === file);
        f.name = title + ".mp4";
        f.path = "/media/" + f.name;
        for (const p of s.pairs) {
          if (p.a === file) p.a = f.path;
          if (p.b === file) p.b = f.path;
        }
      }
      return s;
    };
  });
  if ((await page.inputValue("#concurrency")) !== "4")
    throw Error("Parallel default must be 4");
  await page.click('[data-action="duplicates"]');
  if (await page.locator(".viewer").isVisible())
    throw Error("Generic preview visible in duplicate mode");
  if (await page.locator("#dup-folder").count())
    throw Error("Duplicate folder picker still present");
  await page.evaluate(async () => {
    window.massive.scan = async () => [
      {
        path: "/media/small.mp4",
        name: "small.mp4",
        kind: "video",
        size: 100,
        duration: 40,
      },
      {
        path: "/other/best.mp4",
        name: "best.mp4",
        kind: "video",
        size: 200,
        duration: 40,
      },
      {
        path: "/media/audio.wav",
        name: "audio.wav",
        kind: "audio",
        size: 10,
        duration: 40,
      },
    ];
    window.massive.incoming = async () => [
      "/media/small.mp4",
      "/other/best.mp4",
      "/media/audio.wav",
    ];
    window.sendEvent({ type: "incoming" });
  });
  await page.waitForFunction(
    () => document.querySelectorAll(".file-row").length === 4,
  );

  await page.click("#dup-quick");
  if ((await page.evaluate(() => window.duplicateOptions)).concurrency !== 4)
    throw Error("Duplicate concurrency not transmitted");
  const detection = await page.evaluate(() => window.duplicateOptions);
  if (
    detection.quickMethod !== "fast" ||
    detection.fastSamples !== 16 ||
    detection.denseDistance !== 12 ||
    detection.offsetTolerance !== 0.3 ||
    detection.extendedEnabled !== true ||
    detection.minSeconds !== 8
  )
    throw Error("Reference detection defaults must reach the worker");
  const submittedDuplicates = await page.evaluate(() => window.duplicatePaths);
  if (
    submittedDuplicates.length !== 3 ||
    submittedDuplicates.includes("/media/audio.wav") ||
    !submittedDuplicates.includes("/other/best.mp4")
  )
    throw Error("Duplicate selection differs from loaded videos");
  await page.evaluate(() => {
    const files = [
      {
        path: "/media/small.mp4",
        name: "small.mp4",
        kind: "video",
        size: 100,
        duration: 40,
        width: 320,
        height: 240,
        bitRate: 1000,
        mtime: 1,
        url: "",
      },
      {
        path: "/other/best.mp4",
        name: "best.mp4",
        kind: "video",
        size: 200,
        duration: 40,
        width: 640,
        height: 480,
        bitRate: 2000,
        mtime: 1,
        url: "",
      },
    ];
    const pair = {
      a: files[0].path,
      b: files[1].path,
      score: 99,
      classification: "Doublon visuel complet",
      mode: "quick",
      coverageA: 95,
      coverageB: 95,
      common: 38,
      ranges: [{ a: [0, 38], b: [0, 38] }],
    };
    window.duplicateFixture = {
      root: "/media",
      files,
      pairs: [pair],
      errors: [],
      status: "done",
    };
    window.sendEvent({
      type: "duplicate-done",
      session: window.duplicateFixture,
    });
    window.sendEvent({ type: "idle" });
  });
  await page.waitForSelector(".dup-card");
  if (!(await page.locator(".dup-card video").first().isVisible()))
    throw Error("Duplicate players hidden");
  if (process.env.MASSIVE_TEST_SCREENSHOT)
    await page.screenshot({ path: process.env.MASSIVE_TEST_SCREENSHOT });
  if ((await page.locator(".dup-title").first().inputValue()) !== "best.mp4")
    throw Error("Best duplicate must be first");
  const styles = await page.locator(".dup-card").evaluateAll((cards) =>
    cards.map((c) => ({
      duration: getComputedStyle(c.querySelector('[data-field="duration"]'))
        .opacity,
      resolution: getComputedStyle(c.querySelector('[data-field="resolution"]'))
        .opacity,
      size: getComputedStyle(c.querySelector('[data-field="size"]')).opacity,
      important: c
        .querySelector('[data-command="trash"]')
        .classList.contains("primary"),
    })),
  );
  if (
    styles[0].duration !== "1" ||
    styles[1].duration !== "0.3" ||
    styles[1].resolution !== "1" ||
    styles[1].size !== "1" ||
    styles[0].important ||
    !styles[1].important
  )
    throw Error("Duplicate comparison highlighting incorrect");
  // Simuler les événements médias asynchrones pour vérifier les deux sens et les offsets.
  await page.evaluate(() => {
    window.duplicateFixture.pairs[0].ranges = [{ a: [5, 25], b: [20, 40] }];
    for (const video of document.querySelectorAll(".dup-card video")) {
      let paused = true,
        time = 0;
      Object.defineProperties(video, {
        readyState: { get: () => 1 },
        paused: { get: () => paused },
        currentTime: {
          get: () => time,
          set: (v) => {
            time = v;
          },
        },
      });
      video.play = async () => {
        if (paused) {
          paused = false;
          setTimeout(() => video.dispatchEvent(new Event("play")), 0);
        }
      };
      video.pause = () => {
        if (!paused) {
          paused = true;
          setTimeout(() => video.dispatchEvent(new Event("pause")), 0);
        }
      };
    }
    document.querySelectorAll(".dup-card video")[0].play();
  });
  await page.waitForFunction(() => {
    const v = [...document.querySelectorAll(".dup-card video")];
    return (
      v.every((x) => !x.paused) &&
      v[0].currentTime === 20 &&
      v[1].currentTime === 5
    );
  });
  await page.evaluate(() => document.querySelector(".dup-card video").pause());
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".dup-card video")].every((v) => v.paused),
  );
  await page.evaluate(() =>
    document.querySelectorAll(".dup-card video")[1].play(),
  );
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".dup-card video")].every((v) => !v.paused),
  );
  await page.locator(".dup-title").first().fill("Modifié");
  await page.locator(".dup-title").first().press("Enter");
  await page.waitForFunction(() => window.duplicateAction?.op === "rename");
  await page.waitForFunction(
    () => document.querySelector(".dup-title").value === "Modifié.mp4",
  );
  await page.locator('[data-command="trash"]').first().click();
  await page.waitForFunction(() => window.duplicateAction?.op === "trash");
  await page.waitForFunction(() => !document.querySelector(".dup-card"));
  await page.evaluate(() => {
    const files = ["a", "b", "c", "d"].map((n, i) => ({
      path: "/" + n + ".mp4",
      name: n + ".mp4",
      kind: "video",
      size: 400 - i,
      duration: 40,
      width: 320,
      height: 240,
      bitRate: 1000,
      mtime: 1,
      url: "",
    }));
    const pairs = [
      [0, 1],
      [1, 2],
      [1, 3],
    ].map(([a, b]) => ({
      a: files[a].path,
      b: files[b].path,
      score: 90,
      classification: "Segments communs",
      coverageA: 80,
      coverageB: 80,
      common: 32,
      ranges: [],
    }));
    state.files = files.map((f) => ({ ...f }));
    window.queueFixture = { files, pairs, errors: [], status: "done" };
    window.trashCalls = [];
    window.massive.duplicatesAction = (file) =>
      new Promise((resolve, reject) => {
        window.trashCalls.push(file);
        window.finishTrash = (fail) => {
          if (fail) return reject(Error("Corbeille indisponible"));
          window.queueFixture.files = window.queueFixture.files
            .filter((f) => f.path !== file)
            .map((f) => ({ ...f, reviewGroup: "family" }));
          window.queueFixture.pairs = window.queueFixture.pairs.filter(
            (p) => p.a !== file && p.b !== file,
          );
          resolve(structuredClone(window.queueFixture));
        };
      });
    window.sendEvent({
      type: "duplicate-done",
      session: structuredClone(window.queueFixture),
    });
  });
  await page.locator('[data-file="/b.mp4"] [data-command="trash"]').click();
  if ((await page.locator(".dup-card").count()) !== 3)
    throw Error("Bridge deletion must immediately preserve remaining group");
  if (
    await page
      .locator('[data-file="/c.mp4"] [data-command="trash"]')
      .isDisabled()
  )
    throw Error("Trash must not block review");
  await page.locator('[data-file="/c.mp4"] [data-command="trash"]').click();
  if ((await page.locator(".dup-card").count()) !== 2)
    throw Error("Second queued deletion must be immediate");
  if ((await page.evaluate(() => window.trashCalls.length)) !== 1)
    throw Error("Native operations must be serialized");
  await page.evaluate(() => window.finishTrash(false));
  await page.waitForFunction(() => window.trashCalls.length === 2);
  if ((await page.locator(".dup-card").count()) !== 2)
    throw Error("Pending card resurrected by prior response");
  await page.evaluate(() => window.finishTrash(true));
  await page.waitForFunction(
    () => document.querySelectorAll(".dup-card").length === 3,
  );
  if (!(await page.locator(".dup-group").textContent()).includes("À revoir"))
    throw Error("Indirect group must remain explicit");
  await page.click('[data-action="trim"]');
  if (!(await page.locator(".viewer").isVisible()))
    throw Error("Preview not restored");
  if ((await page.locator("#opt-framerate").inputValue()) !== "default")
    throw Error("Framerate default missing");
  await page.locator("#opt-framerate").selectOption("30");
  if (
    (await page.locator("#opt-fast").isChecked()) ||
    !(await page.locator("#opt-fast").isDisabled())
  )
    throw Error("30 fps requires encoding");
  if ((await page.evaluate(() => options().framerate)) !== "30")
    throw Error("Framerate not transmitted");
  await page.locator("#opt-framerate").selectOption("default");
  if (await page.locator("#opt-fast").isDisabled())
    throw Error("Fast mode remains locked");
  for (const action of ["audio", "image"]) {
    await page.click(`[data-action="${action}"]`);
    const order = await page.evaluate(() => {
      const a = document.getElementById("settings"),
        b = document.getElementById("process-settings");
      return !!(
        a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
      );
    });
    if (!order)
      throw Error("Encoding must precede process block for " + action);
  }
  await page.locator("#opt-imageSize").selectOption("width");
  if (
    !(await page.locator("#opt-imageWidth").isVisible()) ||
    (await page.locator("#opt-imageHeight").isVisible())
  )
    throw Error("Width mode fields");
  await page.locator("#opt-imageSize").selectOption("height");
  if (
    (await page.locator("#opt-imageWidth").isVisible()) ||
    !(await page.locator("#opt-imageHeight").isVisible())
  )
    throw Error("Height mode fields");
  await page.locator("#opt-imageSize").selectOption("contain");
  if (
    !(await page.locator("#opt-imageWidth").isVisible()) ||
    !(await page.locator("#opt-imageHeight").isVisible())
  )
    throw Error("Contain mode fields");
  await page.evaluate(() => {
    window.scannedPaths = [];
    window.massive.scan = async (paths, recursive) => {
      window.scannedPaths.push({ paths, recursive });
      return [];
    };
    window.massive.finderSelection = async () => ["/finder-selected"];
    state.current = null;
    state.files = [];
  });
  if (process.env.MASSIVE_TEST_PLATFORM !== "win32") {
    await page.click("#finder-selection");
    await page.waitForFunction(() => window.scannedPaths.length === 1);
  } else if (await page.locator("#finder-selection").isVisible())
    throw Error("Finder button on Windows");
  await page.evaluate(async () => {
    await window.sendDrop({ paths: ["/dropped-folder"] });
  });
  await page.evaluate(() => {
    window.massive.incoming = async () => ["/dock-folder"];
    window.sendEvent({ type: "incoming" });
  });
  await page.waitForFunction(() =>
    window.scannedPaths.some((s) => s.paths.includes("/dock-folder")),
  );
  if (
    !(await page.evaluate(() => window.scannedPaths.every((s) => s.recursive)))
  )
    throw Error("Dropped directories must recurse");
  await page.click('[data-action="duplicates"]');
  await page.evaluate(() => {
    const files = [1, 2].map((i) => ({
      path: `/image${i}.png`,
      name: `image${i}.png`,
      kind: "image",
      format: "png",
      size: 100 + i,
      width: 400,
      height: 300,
      url: "",
      thumbUrl: "",
    }));
    state.files = files;
    window.sendEvent({
      type: "duplicate-done",
      session: {
        files,
        pairs: [
          {
            a: files[0].path,
            b: files[1].path,
            image: true,
            mode: "image",
            score: 99,
            classification: "Images similaires",
            ranges: [],
          },
        ],
        errors: [],
        status: "done",
      },
    });
  });
  if (
    (await page.locator(".dup-image").count()) !== 2 ||
    (await page.locator(".dup-card video").count())
  )
    throw Error("Image review rendering");
  if ((await page.locator("#dup-results").textContent()).includes("NaN"))
    throw Error("Video time on image result");
  if (errors.length) throw Error(errors.join("\n"));
  console.log(
    "UI: files, ordering, trim, chapters, segment editing, batch recipe and rename preview OK",
  );
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
