/**
 * Préparation des nouveaux noms, sans modifier les fichiers.
 * Les collisions par date ajoutent des secondes au nom, jamais aux dates du fichier.
 */
const path = require("node:path");
const fs = require("node:fs/promises");
const { Worker } = require("node:worker_threads");
function stamp(date, utc = false) {
  const d = new Date(date);
  if (!Number.isFinite(d.getTime()))
    throw new Error("Date absente ou invalide");
  const g = (k) => d[`${utc ? "getUTC" : "get"}${k}`](),
    p = (n) => String(n).padStart(2, "0");
  return `${g("FullYear")}${p(g("Month") + 1)}${p(g("Date"))} ${p(g("Hours"))}${p(g("Minutes"))}${p(g("Seconds"))}`;
}
// Limite à dix secondes l’exécution du script pour ne pas bloquer indéfiniment le lot.
function runCustom(script, files) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, "rename-worker.cjs"), {
      workerData: { script: path.resolve(script), files },
    });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error("Le script de renommage a dépassé 10 secondes"));
    }, 10000);
    worker.once("message", (m) => {
      clearTimeout(timer);
      worker.terminate();
      m.error ? reject(new Error(m.error)) : resolve(m.names);
    });
    worker.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    worker.once("exit", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error("Script interrompu"));
    });
  });
}
// Vérifie les collisions sur disque et entre les noms prévus avant toute modification.
async function planRename(files, o) {
  // Les presets sont résolus ici pour partager exactement aperçu et exécution.
  const preset = o.renamePreset || "personal";
  if (preset !== "personal")
    o = {
      ...o,
      renameMode: preset === "script" ? "custom" : "date",
      prefix: "",
      keepOriginalName: false,
      dateSource: "modified",
      utc: false,
    };
  if (o.renameMode === "custom" && !o.script)
    throw new Error("Choisissez votre script .cjs");
  const custom =
    o.renameMode === "custom" ? await runCustom(o.script, files) : null;
  const reserved = new Set(),
    plans = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i],
      ext = path.extname(f.path),
      dir = path.dirname(f.path);
    const date =
      o.dateSource === "birth"
        ? f.birthtime
        : o.dateSource === "media"
          ? f.tags?.creation_time || f.video?.tags?.creation_time
          : f.mtime;
    if (!custom && date == null)
      throw new Error(`Date de prise de vue absente : ${f.name}`);
    const sourceDate = date ?? f.mtime;
    let candidate;
    for (let n = 0; n < 100000; n++) {
      let stem = custom
        ? String(custom[i])
        : `${o.prefix || ""}${stamp(new Date(sourceDate).getTime() + n * 1000, !!o.utc)}`;
      if (custom && n)
        stem += ` ${stamp(new Date(f.mtime).getTime() + n * 1000, !!o.utc)}`;
      if (!stem || stem === "." || stem === ".." || /[\/:\x00-\x1f]/.test(stem))
        throw new Error("Nom de fichier invalide : " + stem);
      // Le nom source sert de préfixe sans dupliquer son extension.
      // La règle (date ou script) et ses collisions restent calculées comme auparavant.
      if (o.keepOriginalName) stem = `${path.parse(f.path).name} ${stem}`;
      if (preset === "name" || preset === "prefix") {
        // Conserver la première occurrence de chaque bloc, dans son ordre initial.
        const seen = new Set();
        const blocks = path.parse(f.path).name.trim().split(/\s+/).filter(block => {
          const key = block.normalize("NFC").toLocaleLowerCase("fr");
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        // Le préfixe comprend tous les blocs non numériques, pas seulement le premier mot.
        const name =
          preset === "prefix"
            ? blocks.filter((b) => !/^\d+$/.test(b)).join(" ")
            : blocks.filter((b) => !/^(?:v)?\d+$/i.test(b)).join(" ");
        stem = [name, stem].filter(Boolean).join(" ");
      }
      const target = path.join(dir, stem + ext),
        key = target.normalize("NFC").toLowerCase();
      let present = false;
      try {
        await fs.lstat(target);
        present = true;
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      if (!reserved.has(key) && (!present || target === f.path)) {
        candidate = target;
        reserved.add(key);
        break;
      }
    }
    if (!candidate) throw new Error("Trop de collisions");
    plans.push({ from: f.path, to: candidate });
  }
  return plans;
}
module.exports = { planRename, stamp };
