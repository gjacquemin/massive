const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
function preload() {
  const handlers = {},
    nativeFiles = new Map();
  let api;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../src/preload.cjs"), "utf8"),
    {
      require: (name) => {
        assert.equal(name, "electron");
        return {
          contextBridge: {
            exposeInMainWorld: (_, value) => {
              api = value;
            },
          },
          ipcRenderer: { invoke() {}, on() {} },
          webUtils: {
            getPathForFile: (file) => {
              assert.ok(
                nativeFiles.has(file),
                "Native File identity must be preserved",
              );
              return nativeFiles.get(file);
            },
          },
        };
      },
      window: {
        addEventListener: (name, callback, capture) => {
          assert.equal(capture, true);
          handlers[name] = callback;
        },
      },
    },
  );
  return { api, handlers, nativeFiles };
}
test("dépôt : fichiers natifs résolus avant le pont, seuls les chemins sont transmis", () => {
  const { api, handlers, nativeFiles } = preload();
  const first = {},
    second = {};
  nativeFiles.set(first, "/Users/test/Film avec espace.mp4");
  nativeFiles.set(second, "/Users/test/Dossier");
  let payload,
    prevented = false,
    stopped = false;
  api.onDrop((value) => {
    payload = value;
  });
  // FileList-like, deliberately not an Array; never sent across contextBridge.
  handlers.drop({
    dataTransfer: {
      types: ["Files"],
      files: { 0: first, 1: second, length: 2 },
    },
    preventDefault() {
      prevented = true;
    },
    stopImmediatePropagation() {
      stopped = true;
    },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(payload)), {
    paths: ["/Users/test/Film avec espace.mp4", "/Users/test/Dossier"],
  });
  assert.ok(prevented && stopped);
});
test("réordonnancement interne non intercepté ; dépôt illisible signalé", () => {
  const { api, handlers, nativeFiles } = preload();
  let payload;
  api.onDrop((value) => {
    payload = value;
  });
  handlers.drop({
    dataTransfer: { types: ["application/x-massive-row"], files: [] },
    preventDefault() {
      throw Error("Intercepted internal drag");
    },
  });
  assert.equal(payload, undefined);
  const unknown = {};
  nativeFiles.set(unknown, "");
  handlers.drop({
    dataTransfer: { types: ["Files"], files: [unknown] },
    preventDefault() {},
    stopImmediatePropagation() {},
  });
  assert.match(payload.error, /aucun fichier local/);
});

test("qualité FFmpeg : défauts sans CRF/preset/débit, réglages explicites sur demande", () => {
  const { videoEncoding, audioEncoding } = require("../src/core/engine.cjs");
  for (const args of [
    videoEncoding({ crf: 17, videoMbps: 12 }),
    audioEncoding({ bitrate: 256 }),
    audioEncoding({ format: "m4a", bitrate: 256 }),
  ]) {
    for (const flag of ["-crf", "-preset", "-b:v", "-b:a"])
      assert.equal(args.includes(flag), false);
  }
  assert.ok(videoEncoding({ ffmpegDefaults: false, crf: 17 }).includes("17"));
  assert.ok(
    audioEncoding({ ffmpegDefaults: false, bitrate: 256 }).includes("256k"),
  );
  if (process.platform !== "darwin")
    assert.ok(videoEncoding({ hardware: true }).includes("libx264"));
});
