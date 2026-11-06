const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path");
const { mediaResponse } = require("../src/core/media-response.cjs");
test("aperçu : lecture complète, plages avant/arrière, suffixes et HEAD", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "massive-ranges-"));
  const file = path.join(dir, "vidéo.mp4");
  await fs.writeFile(file, Buffer.from("0123456789"));
  try {
    for (const [range, status, body] of [
      [null, 200, "0123456789"],
      ["bytes=7-", 206, "789"],
      ["bytes=1-3", 206, "123"],
      ["bytes=-2", 206, "89"],
      ["bytes=99-", 416, ""],
    ]) {
      const r = await mediaResponse(
        file,
        new Request("http://localhost/video", {
          headers: range ? { Range: range } : {},
        }),
      );
      assert.equal(r.status, status);
      assert.equal(await r.text(), body);
      assert.equal(r.headers.get("accept-ranges"), "bytes");
    }
    const r = await mediaResponse(
      file,
      new Request("http://localhost/video", { method: "HEAD" }),
    );
    assert.equal(r.headers.get("content-length"), "10");
    assert.equal(await r.text(), "");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
