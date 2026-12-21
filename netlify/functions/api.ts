import { getStore } from '@netlify/blobs'
import { handleApi } from '../../server/api'
import type { JsonStore } from '../../server/store'

/** A Netlify Blobs tároló a szerver JsonStore felületére igazítva, erős konzisztenciával. */
function blobStore(): JsonStore {
  const store = getStore({ name: 'advent-2026', consistency: 'strong' })
  return {
    async get<T>(key: string) {
      const entry = await store.getWithMetadata(key, { type: 'json' })
      return entry ? { value: entry.data as T, etag: entry.etag ?? '' } : null
    },
    async set(key, value, condition) {
      const result = await store.setJSON(key, value, condition)
      return result.modified
    },
  }
}

/** Szerveres mentés és rangsor: /api/register, /api/login, /api/progress, /api/logout, /api/leaderboard. */
export default async function api(request: Request): Promise<Response> {
  return handleApi(request, {
    store: blobStore(),
    pepper: process.env.PIN_PEPPER ?? '',
    unlockAll: process.env.UNLOCK_ALL === 'true',
  })
}

export const config = { path: '/api/*' }
