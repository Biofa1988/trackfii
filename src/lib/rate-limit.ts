// In-memory, per-user throttle shared by the server functions that call external services or the AI
// gateway. It is best-effort: state lives in the worker and resets on deploy, so it complements the
// provider quotas and RLS rather than replacing them. Covered by src/lib/rate-limit.test.ts.

export interface RateLimitOptions {
  /** Sliding window length in milliseconds. */
  windowMs: number;
  /** Maximum accepted calls per key inside the window. */
  max: number;
  /** Upper bound on tracked keys, to keep a burst of ids from growing the map forever. */
  maxKeys?: number;
}

export interface RateLimiter {
  /** Records a call for `key` and returns false when the key is over the limit. */
  take(key: string, now?: number): boolean;
  /** Number of tracked keys (used by tests and diagnostics). */
  size(): number;
  reset(): void;
}

export function createRateLimiter({
  windowMs,
  max,
  maxKeys = 1_000,
}: RateLimitOptions): RateLimiter {
  const hits = new Map<string, number[]>();

  function prune(now: number) {
    for (const [key, times] of hits) {
      const recent = times.filter((t) => now - t < windowMs);
      if (recent.length === 0) hits.delete(key);
      else hits.set(key, recent);
    }
    // Deleting expired keys keeps the map small in the common case. If a burst of distinct keys is
    // still over the cap, drop the oldest ones (Map preserves insertion order).
    while (hits.size > maxKeys) {
      const oldest = hits.keys().next();
      if (oldest.done) break;
      hits.delete(oldest.value);
    }
  }

  return {
    take(key: string, now = Date.now()): boolean {
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      // Re-insert so the key moves to the end of the insertion order (oldest key first).
      hits.delete(key);
      hits.set(key, recent);
      if (hits.size > maxKeys) prune(now);
      return true;
    },
    size() {
      return hits.size;
    },
    reset() {
      hits.clear();
    },
  };
}
