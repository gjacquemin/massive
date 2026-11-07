/** Analyse des entrées avec journal et progression indépendants des traitements. */
const { collect, inspect } = require("./media.cjs");
async function scanMedia(
  paths,
  recursive,
  {
    concurrency = 4,
    emit = () => {},
    onMedia = () => {},
    collectFiles = collect,
    inspectFile = inspect,
  } = {},
) {
  const log = (message) => emit({ type: "log", message });
  let total = 0,
    completed = 0,
    ignored = 0;
  const output = [];
  emit({ type: "scan", phase: "search" });
  log(
    `Début du scan — ${paths.length} entrée(s), sous-dossiers ${recursive ? "inclus" : "exclus"}.`,
  );
  paths.forEach((p) => log(`Entrée : ${p}`));
  try {
    const files = await collectFiles(paths, recursive, {
      onDirectory: (directory) => {
        log(`Dossier analysé : ${directory}`);
        emit({ type: "scan", phase: "search", directory });
      },
    });
    total = files.length;
    log(`${total} fichier(s) trouvé(s) à analyser.`);
    await require("./pool.cjs").parallelMap(
      files,
      concurrency,
      async (file, i) => {
        emit({
          type: "scan",
          phase: "file",
          index: i + 1,
          total,
          completed,
          file,
        });
        log(`Analyse ${i + 1}/${total} : ${file}`);
        try {
          const media = await inspectFile(file);
          onMedia(file, media);
          output[i] = media;
          log(`Ajouté (${media.kind}) : ${file}`);
        } catch (error) {
          ignored++;
          log(`Ignoré : ${file} — ${error.message}`);
        }
        completed++;
        emit({
          type: "scan",
          phase: "progress",
          index: i + 1,
          total,
          completed,
          file,
        });
      },
    );
    const loaded = output.filter(Boolean);
    log(
      `Scan terminé : ${loaded.length} média(s) chargé(s), ${ignored} fichier(s) ignoré(s), ${total} analysé(s).`,
    );
    emit({
      type: "scan",
      phase: "done",
      total,
      completed,
      added: loaded.length,
      ignored,
    });
    return loaded;
  } catch (error) {
    log(`Échec du scan : ${error.message}`);
    emit({
      type: "scan",
      phase: "error",
      total,
      completed,
      error: error.message,
    });
    throw error;
  }
}
module.exports = { scanMedia };
