/** File bornée de processus indépendants. Résultats dans l’ordre d’entrée. */
function concurrency(value) {
  return Math.max(1, Math.min(8, Math.trunc(Number(value) || 4)));
}
async function parallelMap(values, limit, task, { signal, shouldStop = () => false } = {}) {
  const results = new Array(values.length);
  let next = 0,
    failure;
  const workers = Array.from(
    { length: Math.min(values.length, concurrency(limit)) },
    async () => {
      while (next < values.length && !signal?.aborted && !shouldStop() && !failure) {
        const index = next++;
        try {
          results[index] = await task(values[index], index);
        } catch (error) {
          failure = error;
        }
      }
    },
  );
  // Attendre les tâches actives avant de libérer le lot, même après une erreur.
  await Promise.all(workers);
  if (failure) throw failure;
  return results;
}
module.exports = { parallelMap, concurrency };
