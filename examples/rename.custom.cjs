/** Votre script personnel. Retourner le nom SANS extension, jamais un chemin.
 * file: {path, name, basename, ext, index, mtime, birthtime}
 * helpers.formatDate(timestamp, utc=false) → "YYYYMMDD HHmmss"
 * Code de confiance : Node.js complet est disponible. Garder cette fonction pure
 * pour que l'aperçu et l'exécution produisent le même résultat.
 * Les collisions ajoutent un horodatage et incrémentent ses secondes.
 */
module.exports = function rename(file, { formatDate }) {
  // Exemple : retirer un préfixe, remplacer les underscores, nettoyer les espaces.
  return file.basename
    .replace(/^VID[_ -]?/i, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Autre exemple : return `Expo ${formatDate(file.mtime)}`;
};
