/**
 * Lightweight in-memory TTL cache for read-only semantic queries.
 * Eliminates repeated 2-5s remote Supabase round-trips during tab navigation.
 */
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const globalForCache = globalThis as unknown as {
  __oplusReadCache?: Map<string, CacheEntry<unknown>>;
};

const store =
  globalForCache.__oplusReadCache ??
  (globalForCache.__oplusReadCache = new Map<string, CacheEntry<unknown>>());

export async function withReadCache<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const hit = store.get(key) as CacheEntry<T> | undefined;
  if (hit && hit.expiresAt > now) {
    return hit.value;
  }
  const value = await loader();
  // Cap cache size to prevent unbounded memory growth
  if (store.size > 400) {
    const firstKey = store.keys().next().value;
    if (firstKey) store.delete(firstKey);
  }
  store.set(key, { value, expiresAt: now + ttlMs });
  return value;
}

export function invalidateReadCache(prefix?: string) {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const k of store.keys()) {
    if (k.includes(prefix)) {
      store.delete(k);
    }
  }
}
