// Real media seek test using the same byte-range responder as the Electron protocol.
const { chromium } = require(
  process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES + "/playwright",
);
const fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path"),
  http = require("node:http");
const { Readable } = require("node:stream");
const { run } = require("../src/core/process.cjs");
const { mediaResponse } = require("../src/core/media-response.cjs");
(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "massive-seek-"));
  let browser, server;
  try {
    const file = path.join(dir, "sample.webm");
    await run("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=160x90:rate=10",
      "-t",
      "10",
      "-c:v",
      "libvpx",
      "-g",
      "10",
      "-an",
      file,
    ]);
    server = http.createServer(async (req, res) => {
      try {
        const r = await mediaResponse(
          file,
          new Request("http://localhost/video", {
            headers: req.headers,
            method: req.method,
          }),
        );
        res.writeHead(r.status, Object.fromEntries(r.headers));
        if (r.body) Readable.fromWeb(r.body).pipe(res);
        else res.end();
      } catch {
        res.writeHead(500).end();
      }
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.MASSIVE_TEST_CHROME,
      args: ["--no-sandbox"],
    });
    const page = await browser.newPage();
    await page.setContent(
      `<video controls preload="auto" src="http://127.0.0.1:${server.address().port}/video"></video>`,
    );
    await page.waitForFunction(
      () => document.querySelector("video").readyState >= 2,
    );
    for (const t of [8, 2, 6]) {
      await page.evaluate(
        (t) =>
          new Promise((resolve, reject) => {
            const v = document.querySelector("video");
            const timer = setTimeout(() => reject(Error("seek timeout")), 5000);
            v.addEventListener(
              "seeked",
              () => {
                clearTimeout(timer);
                Math.abs(v.currentTime - t) < 0.1
                  ? resolve()
                  : reject(Error("wrong time"));
              },
              { once: true },
            );
            v.currentTime = t;
          }),
        t,
      );
    }
    console.log("Real video: forward/backward seeks to 8s, 2s, 6s OK");
  } finally {
    await browser?.close();
    if (server) await new Promise((r) => server.close(r));
    await fs.rm(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
