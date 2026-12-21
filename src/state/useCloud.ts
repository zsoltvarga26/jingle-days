import { createContext, useContext } from 'react'
import type { AccountData, CloudResult } from '../lib/cloud'
import type { CloudSession } from './storage'

/**
 * A szerveres mentés állapota:
 * - `off`: nincs belépve senki,
 * - `syncing`: éppen ment vagy tölt,
 * - `synced`: a szerveren lévő állapot egyezik az eszközével,
 * - `error`: a legutóbbi mentés nem sikerült (később újrapróbálja),
 * - `expired`: a szerver nem fogadta el a belépést, újra be kell lépni.
 */
export type CloudStatus = 'off' | 'syncing' | 'synced' | 'error' | 'expired'

export interface CloudContextValue {
  session: CloudSession | null
  status: CloudStatus
  register: (nickname: string, pin: string) => Promise<CloudResult<AccountData>>
  login: (nickname: string, pin: string) => Promise<CloudResult<AccountData>>
  logout: () => Promise<void>
}

export const CloudCtx = createContext<CloudContextValue | null>(null)

export function useCloud(): CloudContextValue {
  const value = useContext(CloudCtx)
  if (!value) throw new Error('A useCloud csak a CloudProvider alatt használható.')
  return value
}
