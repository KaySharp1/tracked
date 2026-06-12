'use client'

import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { useRouter } from 'next/navigation'

export default function SignupPage() {
  const [agencyName, setAgencyName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [checkEmail, setCheckEmail] = useState(false)
  const router = useRouter()

  const handleSignup = async () => {
    if (!agencyName || !email || !password || !confirmPassword || !fullName) {
      setError('All fields are required.')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    setLoading(true)
    setError('')

    try {
      const supabase = createClient()

      // 1. Create auth user — pass full_name in metadata so the
      //    handle_new_user trigger can populate it immediately.
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName, role: 'owner' },
        },
      })
      if (authError) throw authError
      if (!authData.user) throw new Error('No user returned from signup.')

      // If email confirmation is enabled, there's no session yet.
      // Show the check-email screen and skip DB operations.
      if (!authData.session) {
        setCheckEmail(true)
        setLoading(false)
        return
      }

      const userId = authData.user.id

      // 2. Generate agency ID client-side so we can use it immediately
      //    without a SELECT (the SELECT policy can't see the row yet because
      //    the profile's agency_id hasn't been set yet).
      const agencyId = crypto.randomUUID()
      const slug = agencyName.toLowerCase().replace(/\s+/g, '-')

      const { error: agencyError } = await supabase
        .from('agencies')
        .insert({ id: agencyId, name: agencyName, slug, owner_id: userId })
      if (agencyError) throw agencyError

      // 3. Update the profile the trigger already created — set agency_id,
      //    full_name, and role to 'owner'.
      const { error: profileError } = await supabase
        .from('profiles')
        .update({ agency_id: agencyId, full_name: fullName, role: 'owner' })
        .eq('id', userId)
      if (profileError) throw profileError

      // 4. Generate a 14-day trial license for the new agency.
      //    Best-effort — don't block signup if it fails.
      await supabase.rpc('create_trial_license', { p_agency_id: agencyId }).catch(() => {})

      router.push('/activate')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Signup failed.')
      setLoading(false)
    }
  }

  if (checkEmail) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0f1117]">
        <div className="w-full max-w-md p-8 rounded-2xl bg-[#1a1d27] border border-[#2a2d3a] text-center">
          <div className="w-12 h-12 rounded-full bg-purple-700/20 flex items-center justify-center mx-auto mb-4">
            <svg className="w-6 h-6 text-purple-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-white mb-2">Check your email</h2>
          <p className="text-gray-400 text-sm">
            We sent a confirmation link to <span className="text-white">{email}</span>.<br />
            Click it to activate your account, then come back and sign in.
          </p>
          <a href="/login" className="mt-6 inline-block text-purple-400 hover:text-purple-300 text-sm">
            Back to sign in →
          </a>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0f1117]">
      <div className="w-full max-w-md p-8 rounded-2xl bg-[#1a1d27] border border-[#2a2d3a]">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-white">Trackify</h1>
          <p className="text-gray-400 mt-2">Create your agency account</p>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-sm text-gray-400 mb-1 block">Agency Name</label>
            <input
              type="text"
              value={agencyName}
              onChange={(e) => setAgencyName(e.target.value)}
              placeholder="My Agency"
              className="w-full px-4 py-3 rounded-xl bg-[#0f1117] border border-[#2a2d3a] text-white placeholder-gray-600 focus:outline-none focus:border-purple-500 transition"
            />
          </div>
          <div>
            <label className="text-sm text-gray-400 mb-1 block">Your Full Name</label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="John Doe"
              className="w-full px-4 py-3 rounded-xl bg-[#0f1117] border border-[#2a2d3a] text-white placeholder-gray-600 focus:outline-none focus:border-purple-500 transition"
            />
          </div>
          <div>
            <label className="text-sm text-gray-400 mb-1 block">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@agency.com"
              className="w-full px-4 py-3 rounded-xl bg-[#0f1117] border border-[#2a2d3a] text-white placeholder-gray-600 focus:outline-none focus:border-purple-500 transition"
            />
          </div>
          <div>
            <label className="text-sm text-gray-400 mb-1 block">Password</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-4 py-3 pr-11 rounded-xl bg-[#0f1117] border border-[#2a2d3a] text-white placeholder-gray-600 focus:outline-none focus:border-purple-500 transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 transition"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          <div>
            <label className="text-sm text-gray-400 mb-1 block">Confirm Password</label>
            <div className="relative">
              <input
                type={showConfirm ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-4 py-3 pr-11 rounded-xl bg-[#0f1117] border border-[#2a2d3a] text-white placeholder-gray-600 focus:outline-none focus:border-purple-500 transition"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 transition"
              >
                {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <button
            onClick={handleSignup}
            disabled={loading}
            className="w-full py-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold transition disabled:opacity-50"
          >
            {loading ? 'Creating agency...' : 'Create Agency'}
          </button>
        </div>
        <p className="text-center text-gray-500 text-sm mt-6">
          Already have an account?{' '}
          <a href="/login" className="text-purple-400 hover:text-purple-300">Sign in</a>
        </p>
      </div>
    </div>
  )
}
