/**
 * sync.ts
 *
 * Online/offline detection hooks and automatic sync-on-reconnect.
 * Import useSyncOnReconnect() in a client layout or provider component.
 */

'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase'
import {
  getPendingActions,
  removePendingAction,
  incrementRetry,
  type PendingAction,
} from '@/lib/offline-store'

// ─── useOnlineStatus ──────────────────────────────────────────────────────────

/**
 * Returns true when the browser has network connectivity.
 * Updates in real time via the online/offline window events.
 */
export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )

  useEffect(() => {
    const setOnline  = () => setIsOnline(true)
    const setOffline = () => setIsOnline(false)
    window.addEventListener('online',  setOnline)
    window.addEventListener('offline', setOffline)
    return () => {
      window.removeEventListener('online',  setOnline)
      window.removeEventListener('offline', setOffline)
    }
  }, [])

  return isOnline
}

// ─── syncPending ──────────────────────────────────────────────────────────────

/**
 * Replays all queued offline actions against Supabase.
 * Returns { succeeded, failed } counts.
 */
export async function syncPending(): Promise<{ succeeded: number; failed: number }> {
  const supabase = createClient()
  const actions  = await getPendingActions()
  if (actions.length === 0) return { succeeded: 0, failed: 0 }

  let succeeded = 0
  let failed    = 0

  for (const action of actions) {
    try {
      let error: { message: string } | null = null

      if (action.operation === 'insert') {
        const res = await supabase.from(action.table).insert(action.payload)
        error = res.error
      } else if (action.operation === 'update') {
        const { id, ...rest } = action.payload as { id: string } & Record<string, unknown>
        const res = await supabase.from(action.table).update(rest).eq('id', id)
        error = res.error
      } else if (action.operation === 'delete') {
        const res = await supabase.from(action.table).delete().eq('id', action.payload.id as string)
        error = res.error
      }

      if (error) {
        await incrementRetry(action)
        failed++
      } else {
        await removePendingAction(action.id)
        succeeded++
      }
    } catch {
      await incrementRetry(action)
      failed++
    }
  }

  return { succeeded, failed }
}

// ─── useSyncOnReconnect ───────────────────────────────────────────────────────

export type SyncState = 'idle' | 'syncing' | 'done' | 'error'

/**
 * Automatically calls syncPending() whenever the app comes back online.
 * Returns the current sync state so UI can show a toast/banner.
 *
 * Usage in a client component:
 *   const syncState = useSyncOnReconnect()
 */
export function useSyncOnReconnect(): SyncState {
  const isOnline     = useOnlineStatus()
  const [state, setState] = useState<SyncState>('idle')
  const wasOnline    = useRef(isOnline)
  const timerRef     = useRef<ReturnType<typeof setTimeout> | null>(null)

  const runSync = useCallback(async () => {
    setState('syncing')
    try {
      const { succeeded, failed } = await syncPending()
      setState(failed > 0 && succeeded === 0 ? 'error' : 'done')
    } catch {
      setState('error')
    }
    // Auto-reset after 4 s
    timerRef.current = setTimeout(() => setState('idle'), 4000)
  }, [])

  useEffect(() => {
    // Came back online → sync
    if (isOnline && !wasOnline.current) {
      runSync()
    }
    wasOnline.current = isOnline
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [isOnline, runSync])

  return state
}
