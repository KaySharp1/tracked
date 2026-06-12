'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { Zap, Key, Check, AlertTriangle, ArrowRight, Copy, Shield } from 'lucide-react'
import {
  activateLicense, linkLicenseToAgency,
  getStoredLicense, daysUntilExpiry, type LicenseInfo,
} from '@/lib/license'

export default function ActivatePage() {
  const router = useRouter()
  const [input,      setInput]      = useState('')
  const [loading,    setLoading]    = useState(false)
  const [error,      setError]      = useState('')
  const [license,    setLicense]    = useState<LicenseInfo | null>(null)
  const [copied,     setCopied]     = useState(false)
  const [checking,   setChecking]   = useState(true)
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [countdown,  setCountdown]  = useState<number | null>(null)

  useEffect(() => {
    console.log('[activate] page mount — checking session')
    const supabase = createClient()
    supabase.auth.getUser().then(({ data: { user } }) => {
      console.log('[activate] user:', user?.id ?? 'not logged in')
      setIsLoggedIn(!!user)
      const stored = getStoredLicense()
      console.log('[activate] stored license:', stored)
      if (stored?.valid) {
        if (user) {
          console.log('[activate] already valid + logged in → /dashboard')
          router.replace('/dashboard')
        } else {
          setLicense(stored)
        }
      }
      setChecking(false)
    })
  }, [router])

  // Auto-redirect countdown after successful activation (not logged in)
  useEffect(() => {
    if (countdown === null) return
    if (countdown <= 0) { router.push('/login'); return }
    const t = setTimeout(() => setCountdown(c => (c ?? 1) - 1), 1000)
    return () => clearTimeout(t)
  }, [countdown, router])

  // Accept any key with letters, numbers, hyphens — preserve long admin keys
  const handleInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '')
    setInput(val)
    setError('')
  }

  // Key looks "valid enough" when >= 10 chars (covers both formats)
  const keyLooksValid = input.trim().length >= 10

  const handleActivate = async () => {
    const key = input.trim().toUpperCase()
    if (key.length < 10) {
      setError('Please enter a valid license key (at least 10 characters).')
      return
    }

    console.log('[activate] starting activation for key:', key)
    setLoading(true)
    setError('')

    try {
      console.log('[activate] calling activateLicense...')
      const result = await activateLicense(key)
      console.log('[activate] activateLicense result:', result)

      if (result.valid) {
        setLicense(result)

        if (isLoggedIn) {
          console.log('[activate] logged in → linking to agency then /dashboard')
          await linkLicenseToAgency(key)
          router.push('/dashboard')
        } else {
          // Show success screen, auto-redirect to /login after 2s
          console.log('[activate] not logged in → showing success, redirect in 2s')
          setCountdown(2)
        }
      } else {
        const reason = result.reason || 'License key is invalid or expired.'
        console.warn('[activate] validation failed:', reason)
        setError(reason)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('[activate] unexpected error:', msg)
      setError(`Network error — check your connection. (${msg})`)
    }

    setLoading(false)
  }

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (checking) {
    return (
      <div className="min-h-screen bg-[#0a0c12] flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-purple-600 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  const days = license ? daysUntilExpiry(license) : null
  const planColors: Record<string, string> = {
    trial:      'text-yellow-400 bg-yellow-500/10 border-yellow-500/20',
    starter:    'text-blue-400   bg-blue-500/10   border-blue-500/20',
    pro:        'text-purple-400 bg-purple-500/10 border-purple-500/20',
    enterprise: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  }

  return (
    <div className="min-h-screen bg-[#0a0c12] flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="flex items-center justify-center gap-3 mb-10">
          <div className="w-10 h-10 rounded-xl bg-purple-700 flex items-center justify-center">
            <Zap size={18} className="text-white fill-white" />
          </div>
          <span className="text-2xl font-bold text-white tracking-tight">Trackify</span>
        </div>

        <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-8 shadow-2xl">

          {/* ─── Success screen (not logged in) ─── */}
          {license && !isLoggedIn ? (
            <div className="space-y-6">
              <div className="text-center">
                <div className="w-14 h-14 rounded-2xl bg-green-500/10 flex items-center justify-center mx-auto mb-4">
                  <Check size={24} className="text-green-400" />
                </div>
                <h1 className="text-xl font-bold text-white mb-1">License Activated</h1>
                <p className="text-gray-400 text-sm">Your Trackify license is valid and ready.</p>
                {countdown !== null && (
                  <p className="text-gray-500 text-xs mt-2">
                    Redirecting to sign in in {countdown}s…
                  </p>
                )}
              </div>

              {/* Plan badge */}
              <div className={`flex items-center justify-between px-4 py-3 rounded-xl border ${planColors[license.plan] || planColors.trial}`}>
                <div className="flex items-center gap-2">
                  <Shield size={14} />
                  <span className="font-semibold capitalize">{license.plan} Plan</span>
                </div>
                {days !== null && (
                  <span className="text-xs font-medium">
                    {days === 0 ? 'Expired' : days === 1 ? '1 day left' : `${days} days left`}
                  </span>
                )}
              </div>

              {/* Limits */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-[#0a0c12] border border-[#1a1d2e] rounded-xl p-4 text-center">
                  <p className="text-2xl font-bold text-white">
                    {license.max_accounts === -1 ? '∞' : license.max_accounts}
                  </p>
                  <p className="text-gray-500 text-xs mt-0.5">Accounts</p>
                </div>
                <div className="bg-[#0a0c12] border border-[#1a1d2e] rounded-xl p-4 text-center">
                  <p className="text-2xl font-bold text-white">
                    {license.max_users === -1 ? '∞' : license.max_users}
                  </p>
                  <p className="text-gray-500 text-xs mt-0.5">Users</p>
                </div>
              </div>

              {/* Key display */}
              <div className="flex items-center gap-2 px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl">
                <Key size={13} className="text-gray-500 shrink-0" />
                <span className="flex-1 font-mono text-xs text-gray-400 truncate">{license.key}</span>
                <button onClick={() => handleCopy(license.key)}
                  className="text-gray-600 hover:text-gray-300 transition-colors shrink-0">
                  {copied ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
                </button>
              </div>

              <button onClick={() => router.push('/login')}
                className="w-full flex items-center justify-center gap-2 py-3 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl transition-colors">
                Continue to Sign In <ArrowRight size={16} />
              </button>
            </div>
          ) : (
            /* ─── Enter key form ─── */
            <div className="space-y-6">
              <div className="text-center">
                <div className="w-14 h-14 rounded-2xl bg-purple-500/10 flex items-center justify-center mx-auto mb-4">
                  <Key size={24} className="text-purple-400" />
                </div>
                <h1 className="text-xl font-bold text-white mb-1">Activate Trackify</h1>
                <p className="text-gray-400 text-sm">Enter your license key to continue.</p>
              </div>

              <div>
                <label className="text-xs text-gray-400 mb-2 block">License Key</label>
                <div className="relative">
                  <input
                    value={input}
                    onChange={handleInput}
                    onKeyDown={e => { if (e.key === 'Enter') handleActivate() }}
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                    spellCheck={false}
                    autoCapitalize="characters"
                    className="w-full px-4 py-3 pr-10 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-white font-mono text-sm placeholder-gray-700 focus:outline-none focus:border-purple-600 transition-colors tracking-widest"
                  />
                  {keyLooksValid && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2">
                      <Check size={16} className="text-green-400" />
                    </div>
                  )}
                </div>
              </div>

              {/* Error — always shown, always specific */}
              {error && (
                <div className="flex items-start gap-2.5 px-4 py-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                  <AlertTriangle size={14} className="text-red-400 shrink-0 mt-0.5" />
                  <p className="text-red-400 text-sm leading-snug">{error}</p>
                </div>
              )}

              <button
                onClick={handleActivate}
                disabled={loading || !keyLooksValid}
                className="w-full flex items-center justify-center gap-2 py-3 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white font-semibold rounded-xl transition-colors"
              >
                {loading
                  ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Validating…</>
                  : <><Zap size={15} />Activate License</>}
              </button>

              <p className="text-center text-gray-600 text-xs">
                Don&apos;t have a key?{' '}
                <a href="https://t.me/luciannx2610" target="_blank" rel="noopener noreferrer"
                  className="text-purple-400 hover:text-purple-300 transition-colors">
                  Contact support
                </a>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
