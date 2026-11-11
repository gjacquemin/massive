/** Lire la sélection Finder via un script fixe, jamais un chemin interpolé dans du code. */
const { fileURLToPath } = require("node:url");
const { run } = require("./process.cjs");
async function finderSelection() {
  if (process.platform !== "darwin")
    throw Error("Le Finder est disponible uniquement sur macOS.");
  try {
    const result = await run("/usr/bin/osascript", [
      "-l",
      "JavaScript",
      "-e",
      "JSON.stringify(Application('Finder').selection().map(item => item.url()))",
    ]);
    const urls = JSON.parse(result.stdout.trim());
    if (!Array.isArray(urls)) throw Error("Réponse Finder invalide");
    return urls.map((url) => fileURLToPath(url));
  } catch (error) {
    throw Error(
      "Impossible de lire la sélection du Finder. Autorisez Massive à contrôler le Finder dans Réglages Système > Confidentialité et sécurité > Automatisation. " +
        error.message,
    );
  }
}
module.exports = { finderSelection };
