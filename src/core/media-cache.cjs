/** Métadonnées partagées en mémoire. Une identité disque complète invalide chaque entrée. */
const fs = require("node:fs/promises");
const path = require("node:path");
const { inspect } = require("./media.cjs");
function identity(s) {
  return [s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs].join(":");
}
class MediaCache {
  constructor(probe = inspect) {
    this.probe = probe;
    this.entries = new Map();
  }
  async get(file, options = {}) {
    file = path.resolve(file);
    const key = identity(await fs.stat(file));
    const old = this.entries.get(file);
    if (old?.key === key) return old.value;
    const value = await this.probe(file, options);
    if (identity(await fs.stat(file)) !== key)
      throw Error("Fichier modifié pendant son analyse : " + file);
    this.entries.set(file, { key, value });
    return value;
  }
  async seed(file, value, key) {
    if (identity(await fs.stat(file)) === key)
      this.entries.set(file, { key, value });
  }
  invalidate(file) {
    this.entries.delete(path.resolve(file));
  }
}
module.exports = { MediaCache, identity };
