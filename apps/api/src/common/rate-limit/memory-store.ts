/** Per-instance fixed-window counters, used only while Redis is unreachable. */
export class MemoryRateStore {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly maxKeys = 10_000) {}

  hit(key: string, windowSeconds: number, now = Date.now()): { count: number; ttlSeconds: number } {
    let entry = this.windows.get(key);
    if (!entry || entry.resetAt <= now) {
      if (this.windows.size >= this.maxKeys) this.evict(now);
      entry = { count: 0, resetAt: now + windowSeconds * 1000 };
      this.windows.set(key, entry);
    }
    entry.count += 1;
    return { count: entry.count, ttlSeconds: Math.ceil((entry.resetAt - now) / 1000) };
  }

  get size(): number {
    return this.windows.size;
  }

  private evict(now: number): void {
    for (const [key, value] of this.windows) {
      if (value.resetAt <= now) this.windows.delete(key);
    }
    // Still full (attack with many keys): drop the oldest half (Map keeps insertion order).
    if (this.windows.size >= this.maxKeys) {
      let toDrop = Math.ceil(this.windows.size / 2);
      for (const key of this.windows.keys()) {
        if (toDrop-- <= 0) break;
        this.windows.delete(key);
      }
    }
  }
}
