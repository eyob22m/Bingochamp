/**
 * Lightweight SWR-style cache for admin list/settings fetches.
 * Keeps UI responsive without adding React Query/SWR as a dependency.
 */

type CacheEntry<T> = {
  data: T;
  updatedAt: number;
  promise?: Promise<T>;
};

const store = new Map<string, CacheEntry<unknown>>();

export function getCachedQuery<T>(key: string): T | undefined {
  const hit = store.get(key) as CacheEntry<T> | undefined;
  return hit?.data;
}

export function setCachedQuery<T>(key: string, data: T): void {
  store.set(key, { data, updatedAt: Date.now() });
}

export function invalidateCachedQuery(prefix: string): void {
  for (const key of store.keys()) {
    if (key === prefix || key.startsWith(prefix)) store.delete(key);
  }
}

/** Stale-while-revalidate: return cache immediately, revalidate in background when stale. */
export async function cachedFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  opts?: { ttlMs?: number; force?: boolean }
): Promise<{ data: T; fromCache: boolean }> {
  const ttlMs = opts?.ttlMs ?? 30_000;
  const existing = store.get(key) as CacheEntry<T> | undefined;
  const fresh = existing && Date.now() - existing.updatedAt < ttlMs;

  if (!opts?.force && existing?.data !== undefined && fresh) {
    return { data: existing.data, fromCache: true };
  }

  if (!opts?.force && existing?.data !== undefined) {
    // Serve stale, refresh in background once.
    if (!existing.promise) {
      existing.promise = fetcher()
        .then((data) => {
          store.set(key, { data, updatedAt: Date.now() });
          return data;
        })
        .finally(() => {
          const cur = store.get(key) as CacheEntry<T> | undefined;
          if (cur) cur.promise = undefined;
        });
    }
    return { data: existing.data, fromCache: true };
  }

  if (existing?.promise) {
    const data = await existing.promise;
    return { data, fromCache: false };
  }

  const promise = fetcher();
  store.set(key, { data: existing?.data as T, updatedAt: existing?.updatedAt ?? 0, promise });
  try {
    const data = await promise;
    store.set(key, { data, updatedAt: Date.now() });
    return { data, fromCache: false };
  } finally {
    const cur = store.get(key) as CacheEntry<T> | undefined;
    if (cur) cur.promise = undefined;
  }
}
