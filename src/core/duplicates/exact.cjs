/** Les copies binaires sont vérifiées indépendamment des images (même noires ou fixes). */
const fs = require("node:fs/promises"),
  { createReadStream } = require("node:fs"),
  crypto = require("node:crypto");
const { identity } = require("../media-cache.cjs");
async function unchanged(entry) {
  if (identity(await fs.stat(entry.info.path)) !== entry.key)
    throw Error("Fichier modifié pendant la comparaison : " + entry.info.path);
}
async function digest(entry, full, signal, save) {
  const field = full ? "sha" : "sampleSha";
  await unchanged(entry);
  if (entry[field]) return entry[field];
  const hash = crypto.createHash("sha256");
  if (full) {
    for await (const chunk of createReadStream(entry.info.path, { signal }))
      hash.update(chunk);
  } else {
    const handle = await fs.open(entry.info.path, "r"),
      size = entry.info.size,
      block = Math.min(65536, size);
    try {
      hash.update(String(size));
      for (const position of new Set([
        0,
        Math.max(0, Math.floor((size - block) / 2)),
        Math.max(0, size - block),
      ])) {
        if (signal?.aborted) throw Error("Annulé");
        const buffer = Buffer.alloc(block);
        let offset = 0;
        while (offset < block) {
          const { bytesRead } = await handle.read(
            buffer,
            offset,
            block - offset,
            position + offset,
          );
          if (!bytesRead) throw Error("Lecture incomplète");
          offset += bytesRead;
        }
        hash.update(buffer);
      }
    } finally {
      await handle.close();
    }
  }
  await unchanged(entry);
  entry[field] = hash.digest("hex");
  await save(entry);
  return entry[field];
}
async function exactPair(a, b, { signal, save, emit }) {
  if (a.info.size !== b.info.size) return null;
  if (
    (await digest(a, false, signal, save)) !==
    (await digest(b, false, signal, save))
  )
    return null;
  emit({
    type: "log",
    message: "Vérification SHA-256 : " + a.info.name + " ↔ " + b.info.name,
  });
  if (
    (await digest(a, true, signal, save)) !==
    (await digest(b, true, signal, save))
  )
    return null;
  const image = a.info.kind === "image";
  const common = image ? 0 : Math.min(a.info.duration, b.info.duration);
  return {
    a: a.info.path,
    b: b.info.path,
    score: 100,
    confidence: 100,
    image,
    common,
    coverageA: 100,
    coverageB: 100,
    offset: 0,
    matches: 0,
    classification: "Copie identique (SHA-256)",
    mode: "exact",
    ranges: image ? [] : [{ a: [0, common], b: [0, common] }],
  };
}
module.exports = { exactPair };
