'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import { linkLicenseToAgency, getStoredLicense, activateLicense } from '@/lib/license'

export default function LoginPage() {
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState('')
  const router    = useRouter()
  const supabase  = createClient()

  const handleLogin = async () => {
    setLoading(true)
    setError('')

    const { error: authErr } = await supabase.auth.signInWithPassword({ email, password })
    if (authErr) {
      setError(authErr.message)
      setLoading(false)
      return
    }

    // ── Post-login license linking ────────────────────────────────────────────
    // 1. If a license key was entered before login (stored in localStorage),
    //    link it to this user's agency now.
    const storedLic = getStoredLicense()

    // 2. Check the user's profile for a previously linked key (survives cache clears).
    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      const { data: prof } = await supabase
        .from('profiles').select('license_key').eq('id', user.id).single()

      if (storedLic?.valid && storedLic.key) {
        // Have a key in localStorage — link it (idempotent, safe to re-call)
        await linkLicenseToAgency(storedLic.key)
      } else if (prof?.license_key) {
        // localStorage was cleared but key is in profile — restore it
        await activateLicense(prof.license_key)
      }
      // If neither: user still needs to activate (middleware will redirect)
    }

    router.push('/dashboard')
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0f1117]">
      <div className="w-full max-w-md p-8 rounded-2xl bg-[#1a1d27] border border-[#2a2d3a]">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-white">Trackify</h1>
          <p className="text-gray-400 mt-2">Sign in to your agency</p>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-sm text-gray-400 mb-1 block">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleLogin() }}
              placeholder="you@agency.com"
              className="w-full px-4 py-3 rounded-xl bg-[#0f1117] border border-[#2a2d3a] text-white placeholder-gray-600 focus:outline-none focus:border-purple-500 transition"
            />
          </div>
          <div>
            <label className="text-sm text-gray-400 mb-1 block">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleLogin() }}
              placeholder="••••••••"
              className="w-full px-4 py-3 rounded-xl bg-[#0f1117] border border-[#2a2d3a] text-white placeholder-gray-600 focus:outline-none focus:border-purple-500 transition"
            />
          </div>
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <button
            onClick={handleLogin}
            disabled={loading}
            className="w-full py-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold transition disabled:opacity-50"
          >
            {loading ? 'Signing in…' : 'Sign In'}
          </button>
        </div>
        <p className="text-center text-gray-500 text-sm mt-6">
          Don&apos;t have an account?{' '}
          <a href="/signup" className="text-purple-400 hover:text-purple-300">
            Create your agency
          </a>
        </p>
      </div>
    </div>
  )
}
