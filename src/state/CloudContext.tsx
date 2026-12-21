import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as cloud from '../lib/cloud'
import type { Settings } from './settings'
import {
  clearCloudSession,
  loadCloudSession,
  saveCloudSession,
  type CloudSession,
} from './storage'
import { CloudCtx, type CloudContextValue, type CloudStatus } from './useCloud'
import { useProgress } from './useProgress'
import { useSettings } from './useSettings'

/** Ennyi nyugalom után megy fel a változás (több gyors lépés egy kérés lesz). */
export const SYNC_DELAY_MS = 1500
/** Sikertelen mentés után ennyi idő múlva próbálja újra. */
export const RETRY_DELAY_MS = 30_000

/**
 * Szerveres mentés: belépés után az előrehaladás és a beállítások minden változása magától felmegy.
 * Induláskor (ha van elmentett munkamenet) egyszer összefésüli az eszköz állapotát a szerverével,
 * így a másik eszközön szerzett napok is megjelennek. A helyi mentés (localStorage) közben
 * ugyanúgy működik, mint eddig; a szerver csak kiegészíti.
 */
export function CloudProvider({ children }: { children: ReactNode }) {
  const { state, dispatch } = useProgress()
  const { settings, updateSettings } = useSettings()
  const [session, setSession] = useState<CloudSession | null>(loadCloudSession)
  const [status, setStatus] = useState<CloudStatus>(session ? 'syncing' : 'off')
  // Amit legutóbb a szerverrel egyeztettünk; ha az állapot ezzel egyezik, nincs mit küldeni.
  const synced = useRef<string | null>(null)
  // Az induló összefésülés lefutott-e már ebben a munkamenetben.
  const merged = useRef(false)
  const [retry, setRetry] = useState(0)

  /** A szerver válaszát átveszi: előrehaladás és (ha van) beállítások. */
  const adopt = useCallback(
    (data: cloud.SyncData, fallback: Settings) => {
      dispatch({ type: 'HYDRATE', data: data.save })
      const next = data.settings ?? fallback
      if (data.settings) updateSettings(data.settings)
      synced.current = cloud.snapshot({ save: data.save, settings: next })
    },
    [dispatch, updateSettings],
  )

  const startSession = useCallback(
    (data: cloud.AccountData) => {
      const next = { nickname: data.nickname, token: data.token }
      saveCloudSession(next)
      merged.current = true
      adopt(data, settings)
      setSession(next)
      setStatus('synced')
    },
    [adopt, settings],
  )

  const endSession = useCallback((nextStatus: CloudStatus) => {
    clearCloudSession()
    synced.current = null
    merged.current = false
    setSession(null)
    setStatus(nextStatus)
  }, [])

  // Változáskor (és induláskor) a szerverre: kis késleltetéssel, hogy a gyors lépések egy kérés legyenek.
  useEffect(() => {
    if (!session) return
    const current = cloud.snapshot({ save: state, settings })
    if (merged.current && current === synced.current) return

    const timer = window.setTimeout(
      async () => {
        setStatus('syncing')
        const firstSync = !merged.current
        const result = await cloud.pushProgress(session, state, settings, firstSync)
        if (result.ok) {
          merged.current = true
          if (firstSync) adopt(result.data, settings)
          else synced.current = current
          setStatus('synced')
        } else if (result.error === 'unauthorized') {
          endSession('expired')
        } else {
          setStatus('error')
          window.setTimeout(() => setRetry((n) => n + 1), RETRY_DELAY_MS)
        }
      },
      merged.current ? SYNC_DELAY_MS : 0,
    )
    return () => window.clearTimeout(timer)
  }, [session, state, settings, retry, adopt, endSession])

  const register = useCallback(
    async (nickname: string, pin: string) => {
      const result = await cloud.register(nickname, pin, state, settings)
      if (result.ok) startSession(result.data)
      return result
    },
    [state, settings, startSession],
  )

  const login = useCallback(
    async (nickname: string, pin: string) => {
      const result = await cloud.login(nickname, pin, state, settings)
      if (result.ok) startSession(result.data)
      return result
    },
    [state, settings, startSession],
  )

  const logout = useCallback(async () => {
    if (session) await cloud.logout(session)
    endSession('off')
  }, [session, endSession])

  const value = useMemo<CloudContextValue>(
    () => ({ session, status, register, login, logout }),
    [session, status, register, login, logout],
  )
  return <CloudCtx.Provider value={value}>{children}</CloudCtx.Provider>
}
