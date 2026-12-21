/** Egy JSON-érték a tárolóban, a verziójával (ETag), hogy a következő írás feltételes lehessen. */
export interface Versioned<T> {
  value: T
  etag: string
}

export type WriteCondition = { onlyIfNew: true } | { onlyIfMatch: string }

/**
 * A szerver ennyit vár a tárolótól. Élesben a Netlify Blobs adja (netlify/functions/api.ts),
 * a tesztekben a memóriás változat. Minden írás feltételes, így két egyszerre érkező kérés
 * nem írja felül egymást észrevétlenül.
 */
export interface JsonStore {
  get<T>(key: string): Promise<Versioned<T> | null>
  /** Igazat ad, ha az írás megtörtént; hamisat, ha a feltétel nem teljesült. */
  set(key: string, value: unknown, condition: WriteCondition): Promise<boolean>
}

export class StoreConflictError extends Error {
  constructor(key: string) {
    super(`Túl sok egyidejű módosítás: ${key}`)
  }
}

/**
 * Feltételes módosítás újrapróbálással: beolvassa az értéket, kiszámolja az újat, és csak akkor
 * írja vissza, ha közben senki nem módosította. Ha a `change` null-t ad, nincs írás.
 */
export async function updateJson<T>(
  store: JsonStore,
  key: string,
  change: (current: T | null) => T | null,
  attempts = 5,
): Promise<T | null> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const current = await store.get<T>(key)
    const next = change(current?.value ?? null)
    if (next === null) return current?.value ?? null
    const written = await store.set(
      key,
      next,
      current ? { onlyIfMatch: current.etag } : { onlyIfNew: true },
    )
    if (written) return next
  }
  throw new StoreConflictError(key)
}

/** Memóriás tároló a tesztekhez, ugyanazokkal a feltételes írási szabályokkal. */
export function memoryStore(): JsonStore & { dump(): Record<string, unknown> } {
  const data = new Map<string, { json: string; etag: string }>()
  let version = 0
  return {
    async get<T>(key: string) {
      const entry = data.get(key)
      return entry ? { value: JSON.parse(entry.json) as T, etag: entry.etag } : null
    },
    async set(key, value, condition) {
      const entry = data.get(key)
      if ('onlyIfNew' in condition && entry) return false
      if ('onlyIfMatch' in condition && entry?.etag !== condition.onlyIfMatch) return false
      data.set(key, { json: JSON.stringify(value), etag: `v${++version}` })
      return true
    },
    dump() {
      return Object.fromEntries([...data].map(([key, entry]) => [key, JSON.parse(entry.json)]))
    },
  }
}
