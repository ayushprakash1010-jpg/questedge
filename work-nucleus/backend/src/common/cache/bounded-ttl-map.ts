/**
 * Bounded LRU + TTL Map that prevents unbounded heap growth in long-lived Node processes.
 * Iterates on pruneExpired only when inserting at capacity, keeping steady-state hits O(1).
 */
export class BoundedTtlMap<K, V> {
  private readonly store = new Map<K, { value: V; expiresAt: number }>();

  constructor(
    private readonly maxEntries: number,
    private readonly defaultTtlMs: number,
  ) {
    if (!Number.isFinite(maxEntries) || maxEntries < 1) {
      throw new Error('BoundedTtlMap maxEntries must be >= 1');
    }
  }

  get size(): number {
    return this.store.size;
  }

  get(key: K, now = Date.now()): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh insertion order so active entries stay warm under LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, ttlMs = this.defaultTtlMs, now = Date.now()): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      this.pruneExpired(now);
      while (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey === undefined) break;
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expiresAt: now + ttlMs });
  }

  delete(key: K): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  pruneExpired(now = Date.now()): number {
    let removed = 0;
    for (const [k, entry] of this.store.entries()) {
      if (entry.expiresAt <= now) {
        this.store.delete(k);
        removed++;
      }
    }
    return removed;
  }
}
