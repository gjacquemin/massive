/** Dernier dossier choisi, partagé entre dialogues et conservé entre les lancements. */
const fs = require("node:fs/promises"),
  path = require("node:path");
class DialogPaths {
  constructor(file, fallback) {
    this.file = file;
    this.fallback = fallback;
    this.last = null;
  }
  async initial() {
    if (this.last === null) {
      try {
        const saved = JSON.parse(await fs.readFile(this.file, "utf8"));
        this.last =
          typeof saved.lastDirectory === "string" ? saved.lastDirectory : "";
      } catch {
        this.last = "";
      }
    }
    let candidate = this.last;
    while (candidate && path.isAbsolute(candidate)) {
      try {
        if ((await fs.stat(candidate)).isDirectory()) return candidate;
      } catch {}
      const parent = path.dirname(candidate);
      if (parent === candidate) break;
      candidate = parent;
    }
    return this.fallback;
  }
  async remember(result, isDirectory) {
    if (result.canceled || !result.filePaths?.length) return;
    this.last = isDirectory
      ? result.filePaths[0]
      : path.dirname(result.filePaths[0]);
    const temp = this.file + ".tmp";
    await fs.writeFile(temp, JSON.stringify({ lastDirectory: this.last }));
    await fs.rename(temp, this.file);
  }
}
module.exports = { DialogPaths };
