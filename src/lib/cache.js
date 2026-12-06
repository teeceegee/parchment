/**
 * Single-value TTL cache with inflight promise coalescing.
 */
export function createAsyncCache(ttlMs) {
  let value = null;
  let fetchedAt = 0;
  let inflight = null;

  return {
    get cached() {
      return value;
    },
    invalidate() {
      value = null;
      fetchedAt = 0;
    },
    async get(loader, { force = false } = {}) {
      if (!force && value !== null && Date.now() - fetchedAt < ttlMs) {
        return value;
      }
      if (!inflight || force) {
        inflight = Promise.resolve()
          .then(loader)
          .then((result) => {
            value = result;
            fetchedAt = Date.now();
            return result;
          })
          .finally(() => {
            inflight = null;
          });
      }
      return inflight;
    },
  };
}

/**
 * Bounded in-memory LRU cache with per-entry TTL and inflight coalescing.
 */
export class LruCache {
  constructor(maxEntries = 250) {
    this.maxEntries = maxEntries;
    this.store = new Map();
    this.inflight = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh recency
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs = 0) {
    if (this.store.has(key)) this.store.delete(key);
    this.store.set(key, {
      value,
      expiresAt: ttlMs > 0 ? Date.now() + ttlMs : 0,
    });
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      this.store.delete(oldestKey);
    }
  }

  async getOrLoad(key, ttlMs, loader) {
    const hit = this.get(key);
    if (hit !== undefined) return hit;
    if (this.inflight.has(key)) return this.inflight.get(key);
    const promise = Promise.resolve()
      .then(loader)
      .then((value) => {
        if (value !== undefined && value !== null) {
          this.set(key, value, ttlMs);
        }
        return value;
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, promise);
    return promise;
  }

  get size() {
    return this.store.size;
  }
}
