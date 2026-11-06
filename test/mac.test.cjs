const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { Metadata } = require("../src/core/metadata.cjs");
test(
  "macOS : dates, tags colorés, icône native et corbeille native",
  { skip: process.platform !== "darwin" },
  async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "massive-mac-test-"));
    const m = new Metadata();
    await m.ready();
    try {
      const src = path.join(dir, "original.txt"),
        dest = path.join(dir, "copie.txt"),
        image = path.join(dir, "icon.png");
      await fs.writeFile(src, "native test");
      await fs.writeFile(dest, "native copy");
      const initial = await m.snapshot(src);
      initial.mac.birth = 1000000000;
      initial.mac.modified = 1100000000;
      initial.mac.tags = ["Rouge\n6", "Massive test\n0"];
      initial.mtime = 1100000000000;
      await m.apply(src, initial);
      await require("sharp")({
        create: { width: 128, height: 128, channels: 4, background: "#f7b65d" },
      })
        .png()
        .toFile(image);
      await m.icon(src, image);
      await m.apply(src, initial, { preserveIcon: false });
      const snapshot = await m.snapshot(src);
      assert.ok(snapshot.mac.icon);
      assert.deepEqual(snapshot.mac.tags, initial.mac.tags);
      await m.apply(dest, snapshot);
      const result = await m.snapshot(dest);
      assert.equal(result.mac.birth, initial.mac.birth);
      assert.equal(result.mac.modified, initial.mac.modified);
      assert.deepEqual(result.mac.tags, initial.mac.tags);
      assert.ok(result.mac.icon);
      await m.trash(dest);
      await assert.rejects(() => fs.stat(dest), { code: "ENOENT" });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
);
