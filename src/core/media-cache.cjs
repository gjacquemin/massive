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
    // ctime peut changer lors d'une mise à jour Finder/quarantaine sans
    // modification du contenu. Le cache conserve néanmoins l'identité complète.
    for (let attempt = 0; attempt < 3; attempt++) {
      options.signal?.throwIfAborted();
      const before = await fs.stat(file), key = identity(before);
      const old = this.entries.get(file);
      if (old?.key === key) return old.value;
      const value = await this.probe(file, options);
      const after = await fs.stat(file);
      const contentStable = ["dev", "ino", "size", "mtimeMs"].every(k => before[k] === after[k]);
      if (contentStable) {
        const current = { ...value, size: after.size, mtime: after.mtimeMs, birthtime: after.birthtimeMs };
        this.entries.set(file, {key: identity(after), value: current});
        return current;
      }
      // Une copie encore en cours doit être réanalysée, jamais mise en cache à moitié.
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw Error("Le contenu du fichier change encore pendant l’analyse (copie ou téléchargement en cours) : " + file);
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
