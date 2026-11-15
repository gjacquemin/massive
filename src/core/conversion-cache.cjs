/** Dernière tentative de conversion, persistée hors des dossiers de médias.
 * Une identité disque différente rend l'information caduque, sans toucher au média.
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const {identity} = require('./media-cache.cjs');
class ConversionCache {
  constructor(root) { this.dir = path.join(root, 'conversion-attempts'); }
  location(file) { return path.join(this.dir, createHash('sha256').update(path.resolve(file)).digest('hex') + '.json'); }
  async get(file) {
    try {
      const record = JSON.parse(await fs.readFile(this.location(file), 'utf8'));
      return record.identity === identity(await fs.stat(file)) ? record.description : 'Non';
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return 'Non';
      throw error;
    }
  }
  async record(result) {
    await fs.mkdir(this.dir, {recursive:true});
    const targets = new Map();
    targets.set(result.source, result.status === 'done'
      ? result.keptOriginal ? 'Oui — original conservé (conversion plus volumineuse)' : 'Oui — original conservé, version convertie séparée'
      : result.status === 'cancelled' ? 'Oui — tentative annulée, original conservé' : 'Oui — échec, original conservé');
    if (result.status === 'done' && !result.keptOriginal)
      for (const output of result.outputs) targets.set(output, 'Oui — version convertie conservée');
    for (const [file, description] of targets) {
      let stat;
      try { stat = await fs.stat(file); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      const destination = this.location(file), temp = destination + '.' + randomUUID() + '.tmp';
      try {
        await fs.writeFile(temp, JSON.stringify({identity:identity(stat), date:new Date().toISOString(), description}));
        await fs.rename(temp, destination);
      } finally { await fs.rm(temp, {force:true}); }
    }
  }
}
module.exports = {ConversionCache};
