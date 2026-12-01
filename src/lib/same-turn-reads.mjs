/**
 * Coalesce identical reads queued in the same turn, without caching results or
 * sharing a request that has already started. Each later refresh stays fresh.
 * @template K, V
 * @param {(key: K) => Promise<V>} load
 */
export function batchSameTurnReads(load) {
  /** @type {Map<K, Promise<V>>} */
  const queued = new Map();
  return (/** @type {K} */ key) => {
    const existing = queued.get(key);
    if (existing) return existing;
    const pending = Promise.resolve().then(() => {
      queued.delete(key);
      return load(key);
    });
    queued.set(key, pending);
    return pending;
  };
}
