const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { run } = require("../src/core/process.cjs");
const { Metadata } = require("../src/core/metadata.cjs");

test("réponse JSON dépassant 16 Mio : icône et tags reçus intégralement", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "massive-json-"));
  try {
    const helper = path.join(dir, "helper");
    await fs.writeFile(
      helper,
      `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on('end',()=>process.stdout.write(JSON.stringify({icon:'u/+Xq7v/'.repeat(2300000),tags:['Été\\n6']})));\n`,
      { mode: 0o755 },
    );
    const result = await new Metadata({ helper }).native({
      op: "snapshot",
      path: "/fake",
    });
    assert.equal(result.icon.length, 18400000);
    assert.equal(result.icon.slice(0, 8), "u/+Xq7v/");
    assert.deepEqual(result.tags, ["Été\n6"]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("réponse structurée trop grande : erreur explicite, jamais une fin tronquée", async () => {
  await assert.rejects(
    run(process.execPath, ["-e", "process.stdout.write('x'.repeat(2048))"], {
      maxOutput: 1024,
    }),
    /réponse trop volumineuse/,
  );
  const result = await run(
    process.execPath,
    ["-e", "process.stdout.write('a'.repeat(2048)+'fin')"],
    { maxOutput: 1024, outputMode: "tail" },
  );
  assert.equal(result.stdout.length, 1024);
  assert.ok(result.stdout.endsWith("fin"));
});

test("UTF-8 réparti sur plusieurs blocs conservé", async () => {
  const result = await run(process.execPath, [
    "-e",
    "process.stdout.write(Buffer.from([0xc3]));setTimeout(()=>process.stdout.write(Buffer.from([0xa9])),30)",
  ]);
  assert.equal(result.stdout, "é");
});
