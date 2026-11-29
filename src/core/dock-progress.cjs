/** Traduit les événements existants en progression native Electron.
 * -1 masque la barre, 2 indique une opération de durée inconnue.
 */
function createDockProgress(update) {
  let aggregate = false;
  const fraction = (done, total) => Number(total) > 0 ? Number(done) / Number(total) : 2;
  const show = value => update(Number.isFinite(value) ? (value > 1 ? 2 : Math.max(0, value)) : 2);
  return event => {
    const {type, phase} = event;
    if (["finished", "idle", "fatal", "duplicate-done", "dock-clear"].includes(type)) {
      aggregate = false; update(-1); return;
    }
    if (type === "batch-active") { aggregate = false; show(2); }
    else if (type === "batch-progress") { aggregate = true; show(event.progress); }
    // Ne jamais remplacer l'avancement du lot par celui d'un seul fichier.
    else if (type === "progress" && !aggregate) show(event.progress);
    else if (type === "scan") {
      if (["done", "error"].includes(phase)) update(-1);
      else show(phase === "search" ? 2 : fraction(event.completed, event.total));
    } else if (type === "csv-progress") {
      show(phase === "write" ? .95 : .95 * fraction(event.completed, event.total));
    } else if (type === "duplicate-progress") show(fraction(event.completed, event.total));
  };
}
module.exports = {createDockProgress};
