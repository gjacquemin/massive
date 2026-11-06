const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { planRename, stamp } = require("../src/core/rename.cjs");

test("préfixe original : extension unique, collisions et script personnalisé", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "massive-names-"));
  try {
    const source = path.join(dir, "Vacances.été.MP4");
    await fs.writeFile(source, "source");
    const before = await fs.stat(source);
    const file = {
      path: source,
      name: path.basename(source),
      mtime: before.mtimeMs,
    };
    const opts = { keepOriginalName: true, prefix: "Expo " };
    const [first] = await planRename([file], opts);
    assert.equal(
      path.basename(first.to),
      `Vacances.été Expo ${stamp(file.mtime)}.MP4`,
    );
    await fs.writeFile(first.to, "existing");
    const [collision] = await planRename([file], opts);
    assert.equal(
      path.basename(collision.to),
      `Vacances.été Expo ${stamp(file.mtime + 1000)}.MP4`,
    );
    const [plain] = await planRename([file], {});
    assert.equal(path.basename(plain.to), `${stamp(file.mtime)}.MP4`);
    const script = path.join(dir, "rule.cjs");
    await fs.writeFile(script, 'module.exports = () => "Version courte";');
    const [custom] = await planRename([file], {
      keepOriginalName: true,
      renameMode: "custom",
      script,
    });
    assert.equal(path.basename(custom.to), "Vacances.été Version courte.MP4");
    assert.equal((await fs.stat(source)).mtimeMs, before.mtimeMs);
    assert.equal(await fs.readFile(first.to, "utf8"), "existing");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
