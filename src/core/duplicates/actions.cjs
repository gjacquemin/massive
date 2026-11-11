/** Actions manuelles seulement. Publication exclusive du nom, corbeille native injectée. */
const fs = require("node:fs/promises"),
  path = require("node:path");
const { identity } = require("../media-cache.cjs");
const { atomic, read, cacheName } = require("./search.cjs");
async function mutate(
  session,
  file,
  operation,
  title,
  { metadata, cacheDir } = {},
) {
  const entry = session.files.find((f) => f.path === file);
  if (!entry) throw Error("Vidéo absente des résultats");
  if (identity(await fs.stat(file)) !== entry.cacheKey)
    throw Error("Le fichier a changé. Relancez le scan avant de le modifier.");
  // Conserver la famille de revue même si le fichier supprimé reliait deux sous-groupes.
  const parent = new Map(session.files.map((f) => [f.path, f.path]));
  const root = (p) => {
    while (parent.get(p) !== p) p = parent.get(p);
    return p;
  };
  const prior = new Map();
  for (const f of session.files)
    if (f.reviewGroup) {
      if (prior.has(f.reviewGroup))
        parent.set(root(f.path), root(prior.get(f.reviewGroup)));
      else prior.set(f.reviewGroup, f.path);
    }
  for (const p of session.pairs)
    if (parent.has(p.a) && parent.has(p.b)) parent.set(root(p.a), root(p.b));
  for (const f of session.files) f.reviewGroup = root(f.path);
  let target = null;
  if (operation === "trash") await metadata.trash(file);
  else if (operation === "rename") {
    const ext = path.extname(file);
    let stem = String(title).trim();
    if (stem.toLowerCase().endsWith(ext.toLowerCase()))
      stem = stem.slice(0, -ext.length);
    if (!stem || stem === "." || stem === ".." || /[\\/:\x00-\x1f]/.test(stem))
      throw Error("Nom invalide");
    if (stem + ext === path.basename(file)) return session;
    // Un lien exclusif ne peut jamais écraser un fichier concurrent. Même inode : tags/dates conservés.
    for (let i = 0; i < 10000; i++) {
      const candidate = path.join(
        path.dirname(file),
        stem + (i ? ` (${i + 1})` : "") + ext,
      );
      try {
        await fs.link(file, candidate);
        target = candidate;
        break;
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
    }
    if (!target) throw Error("Trop de collisions");
    try {
      await fs.unlink(file);
    } catch (e) {
      await fs.unlink(target);
      throw e;
    }
  } else throw Error("Action inconnue");
  const key = target ? identity(await fs.stat(target)) : null;
  // Actualiser immédiatement le résultat, puis les signatures de tous les modes.
  if (target) {
    Object.assign(entry, {
      path: target,
      name: path.basename(target),
      cacheKey: key,
    });
    for (const p of session.pairs) {
      if (p.a === file) p.a = target;
      if (p.b === file) p.b = target;
    }
  } else {
    session.files = session.files.filter((f) => f.path !== file);
    session.pairs = session.pairs.filter((p) => p.a !== file && p.b !== file);
  }
  await atomic(path.join(cacheDir, "session.json"), session);
  for (const name of await fs.readdir(cacheDir)) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const old = path.join(cacheDir, name),
      record = await read(old);
    if (record?.info?.path !== file) continue;
    if (target) {
      record.info.path = target;
      record.info.name = path.basename(target);
      record.key = key;
      await atomic(
        path.join(
          cacheDir,
          cacheName(
            target,
            record.mode,
            record.scene,
            record.quickMethod,
            record.fastSamples,
          ),
        ),
        record,
      );
    }
    await fs.rm(old, { force: true });
    if (!target && record.thumb)
      await fs.rm(path.join(cacheDir, record.thumb), { force: true });
  }
  return session;
}
module.exports = { mutate };
