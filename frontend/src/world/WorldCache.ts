import type { Snapshot } from './WorldSpace';

const lifetime = 60 * 60 * 1000;

// One per room and signed-in account. Only unfiltered first pages are shared.
export class WorldCache {
  private pages = new Map<string, { data: Snapshot; expires: number }>();
  private pending = new Map<string, Promise<Snapshot>>();

  get(key: string) {
    const entry = this.pages.get(key);
    if (entry && entry.expires > Date.now()) return entry.data;
  }

  has(key: string) {
    return !!this.get(key);
  }

  delete(key: string) {
    this.pages.delete(key);
    this.pending.delete(key);
  }

  clear() {
    this.pages.clear();
    this.pending.clear();
  }

  async load(key: string, fetchPage: () => Promise<Snapshot>, force = false) {
    const current = this.pending.get(key);
    if (current && !force) return current;
    const request = fetchPage();
    this.pending.set(key, request);
    try {
      const data = await request;
      // An older preload must never overwrite newer results or an invalidation.
      if (this.pending.get(key) === request)
        this.pages.set(key, { data, expires: Date.now() + lifetime });
      return data;
    } finally {
      if (this.pending.get(key) === request) this.pending.delete(key);
    }
  }
}
