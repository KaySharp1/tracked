'use client'

import { useEffect, useState } from 'react'
import { WifiOff, Wifi, RefreshCw, X } from 'lucide-react'
import { useOnlineStatus, useSyncOnReconnect } from '@/lib/sync'

export default function OfflineBanner() {
  const isOnline  = useOnlineStatus()
  const syncState = useSyncOnReconnect()

  const [dismissed, setDismissed] = useState(false)
  const [visible,   setVisible]   = useState(false)

  // Show the banner when offline; auto-dismiss on reconnect after sync
  useEffect(() => {
    if (!isOnline) {
      setDismissed(false)
      setVisible(true)
    } else if (syncState === 'syncing' || syncState === 'done') {
      setDismissed(false)
      setVisible(true)
    } else if (syncState === 'idle' && isOnline) {
      // Fade out once sync is complete and we're back to idle
      const t = setTimeout(() => setVisible(false), 500)
      return () => clearTimeout(t)
    }
  }, [isOnline, syncState])

  if (!visible || dismissed) return null

  // ─── Offline banner ───────────────────────────────────────────────────────
  if (!isOnline) {
    return (
      <div className="fixed top-0 left-0 right-0 z-[9999] flex items-center justify-between gap-3 px-4 py-2.5 bg-yellow-500/10 border-b border-yellow-500/30 backdrop-blur-sm animate-in slide-in-from-top duration-300">
        <div className="flex items-center gap-2.5">
          <WifiOff size={15} className="text-yellow-400 shrink-0" />
          <p className="text-yellow-300 text-sm font-medium">
            You&apos;re offline — changes will sync automatically when reconnected
          </p>
        </div>
        <button
          onClick={() => setDismissed(true)}
          className="text-yellow-500 hover:text-yellow-300 transition-colors shrink-0"
          aria-label="Dismiss"
        >
          <X size={14} />
        </button>
      </div>
    )
  }

  // ─── Syncing banner ───────────────────────────────────────────────────────
  if (syncState === 'syncing') {
    return (
      <div className="fixed top-0 left-0 right-0 z-[9999] flex items-center gap-3 px-4 py-2.5 bg-blue-500/10 border-b border-blue-500/30 backdrop-blur-sm animate-in slide-in-from-top duration-300">
        <RefreshCw size={14} className="text-blue-400 shrink-0 animate-spin" />
        <p className="text-blue-300 text-sm font-medium">
          Back online — syncing offline changes…
        </p>
      </div>
    )
  }

  // ─── Sync complete banner ─────────────────────────────────────────────────
  if (syncState === 'done') {
    return (
      <div className="fixed top-0 left-0 right-0 z-[9999] flex items-center justify-between gap-3 px-4 py-2.5 bg-green-500/10 border-b border-green-500/30 backdrop-blur-sm animate-in slide-in-from-top duration-300">
        <div className="flex items-center gap-2.5">
          <Wifi size={14} className="text-green-400 shrink-0" />
          <p className="text-green-300 text-sm font-medium">Sync complete ✓</p>
        </div>
        <button
          onClick={() => setDismissed(true)}
          className="text-green-500 hover:text-green-300 transition-colors shrink-0"
          aria-label="Dismiss"
        >
          <X size={14} />
        </button>
      </div>
    )
  }

  return null
}
