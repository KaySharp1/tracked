'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, X, ArrowRight } from 'lucide-react'
import { getStoredLicense, daysUntilExpiry, isTrialLicense } from '@/lib/license'

export default function TrialBanner() {
  const router = useRouter()
  const [days, setDays]       = useState<number | null>(null)
  const [isTrial, setIsTrial] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    const lic = getStoredLicense()
    if (!lic?.valid) return
    setIsTrial(isTrialLicense(lic))
    setDays(daysUntilExpiry(lic))
  }, [])

  // Only show for trial licenses with ≤ 7 days left (or expired)
  if (!isTrial || days === null || days > 7 || dismissed) return null

  const isExpired = days === 0
  const label = isExpired
    ? 'Your trial has expired.'
    : days === 1 ? 'Your trial expires tomorrow.'
    : `Your trial expires in ${days} days.`

  return (
    <div className={`flex items-center justify-between px-4 py-2.5 text-sm
      ${isExpired
        ? 'bg-red-500/10 border-b border-red-500/20 text-red-400'
        : 'bg-yellow-500/10 border-b border-yellow-500/20 text-yellow-400'
      }`}>
      <div className="flex items-center gap-2">
        <AlertTriangle size={14} className="shrink-0" />
        <span>{label}</span>
      </div>
      <div className="flex items-center gap-3">
        <button onClick={() => router.push('/upgrade')}
          className="flex items-center gap-1 font-semibold underline hover:no-underline transition-all">
          Upgrade now <ArrowRight size={12} />
        </button>
        {!isExpired && (
          <button onClick={() => setDismissed(true)}
            className="opacity-60 hover:opacity-100 transition-opacity">
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  )
}
