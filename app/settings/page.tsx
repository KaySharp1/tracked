'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { Save, Mail, Shield, Trash2, Check, Globe, Clock, Bell, Link, Unlink, RefreshCw, Info, ShieldCheck, AlertCircle, AlertTriangle, Key, Zap, LogOut, User, Lock, Eye, EyeOff } from 'lucide-react'
import { checkUserLimit, getLicenseUsage, type LicenseUsage } from '@/lib/limits'
import { getLicenseStatus, daysUntilExpiry, clearLicense, type LicenseInfo } from '@/lib/license'
import { clearCache } from '@/lib/offline-store'

type Role = 'owner' | 'manager' | 'chatter'

interface Agency { id: string; name: string; slug: string | null; owner_id: string }
interface Profile { id: string; full_name: string | null; email: string | null }

interface SocialAccount { id: string; handle: string; platform: string }
interface OAuthStatus { connected: boolean; expiresAt: string | null; updatedAt: string | null }
type PlatformTokenMap = Record<string, OAuthStatus>

export default function SettingsPage() {
  const router = useRouter()
  const [loading, setLoading]   = useState(true)
  const [agency, setAgency]     = useState<Agency | null>(null)
  const [profile, setProfile]   = useState<Profile | null>(null)
  const [agencyName, setAgencyName]   = useState('')
  const [agencyEmail, setAgencyEmail] = useState('')
  const [timezone, setTimezone]       = useState('America/New_York')
  const [savingAgency, setSavingAgency]   = useState(false)
  const [savedAgency, setSavedAgency]     = useState(false)

  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole]   = useState<Role>('chatter')
  const [inviteStatus, setInviteStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [inviteMsg, setInviteMsg]     = useState('')
  const [userLimitModal, setUserLimitModal] = useState<{ current: number; max: number; plan: string } | null>(null)

  const [notifyShifts, setNotifyShifts] = useState(true)
  const [notifyPosts,  setNotifyPosts]  = useState(false)
  const [notifyTeam,   setNotifyTeam]   = useState(true)

  const [deleteConfirm, setDeleteConfirm] = useState('')

  // Account info
  const [userEmail,    setUserEmail]    = useState('')
  const [createdAt,    setCreatedAt]    = useState<string | null>(null)
  const [newEmail,     setNewEmail]     = useState('')
  const [emailMsg,     setEmailMsg]     = useState<{ ok: boolean; text: string } | null>(null)
  const [savingEmail,  setSavingEmail]  = useState(false)
  const [showEmailForm, setShowEmailForm] = useState(false)
  const [currentPwd,   setCurrentPwd]  = useState('')
  const [newPwd,       setNewPwd]       = useState('')
  const [confirmPwd,   setConfirmPwd]   = useState('')
  const [showPwd,      setShowPwd]      = useState(false)
  const [pwdMsg,       setPwdMsg]       = useState<{ ok: boolean; text: string } | null>(null)
  const [savingPwd,    setSavingPwd]    = useState(false)
  const [showPwdForm,  setShowPwdForm]  = useState(false)

  // License
  const [userRole, setUserRole] = useState<string | null>(null)

  const [license,      setLicense]      = useState<LicenseInfo | null>(null)
  const [licenseUsage, setLicenseUsage] = useState<LicenseUsage | null>(null)
  const [licenseLoading, setLicenseLoading] = useState(true)

  // Platform Connections state
  const [socialAccounts, setSocialAccounts] = useState<SocialAccount[]>([])
  const [igTokens, setIgTokens]   = useState<PlatformTokenMap>({})
  const [ttTokens, setTtTokens]   = useState<PlatformTokenMap>({})
  const [loadingConns, setLoadingConns] = useState(false)
  const [refreshingAll, setRefreshingAll] = useState(false)
  const [connMsg, setConnMsg] = useState<{ id: string; msg: string; ok: boolean } | null>(null)

  // Instagram session cookies (per account)
  const [igCookies, setIgCookies] = useState<Record<string, string>>({})
  const [igCookieUpdatedAt, setIgCookieUpdatedAt] = useState<Record<string, string | null>>({})
  const [igCookieExpanded, setIgCookieExpanded] = useState<Record<string, boolean>>({})
  const [igCookieVisible, setIgCookieVisible] = useState<Record<string, boolean>>({})
  const [savingCookie, setSavingCookie] = useState<Record<string, boolean>>({})
  const [cookieMsg, setCookieMsg] = useState<Record<string, { ok: boolean; text: string }>>({})

  useEffect(() => {
    const supabase = createClient()
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }

      setUserEmail(user.email || '')
      setCreatedAt(user.created_at || null)

      const { data: prof } = await supabase
        .from('profiles').select('id, full_name, email, agency_id, role').eq('id', user.id).single()
      if (!prof) { setLoading(false); return }

      setUserRole((prof as unknown as { role?: string }).role ?? null)
      setProfile(prof)
      setAgencyEmail(prof.email || user.email || '')

      if (prof.agency_id) {
        const { data: ag } = await supabase
          .from('agencies').select('*').eq('id', prof.agency_id).single()
        if (ag) {
          setAgency(ag)
          setAgencyName(ag.name)
        }
        // Load social accounts and their OAuth status
        setLoadingConns(true)
        const { data: accs } = await supabase
          .from('social_accounts')
          .select('id, handle, platform, ig_session_cookie, ig_session_cookie_updated_at')
          .in('platform', ['instagram', 'tiktok'])
          .order('platform').order('handle')
        if (accs) {
          setSocialAccounts(accs as SocialAccount[])
          const cookies: Record<string, string> = {}
          const updatedAts: Record<string, string | null> = {}
          for (const a of accs as (SocialAccount & { ig_session_cookie?: string; ig_session_cookie_updated_at?: string })[]) {
            if (a.platform === 'instagram') {
              cookies[a.id] = a.ig_session_cookie || ''
              updatedAts[a.id] = a.ig_session_cookie_updated_at || null
            }
          }
          setIgCookies(cookies)
          setIgCookieUpdatedAt(updatedAts)
        }
        const [igRes, ttRes] = await Promise.all([
          fetch('/api/oauth/status?platform=instagram'),
          fetch('/api/oauth/status?platform=tiktok'),
        ])
        const igJson = igRes.ok ? await igRes.json() as { tokens: PlatformTokenMap } : null
        const ttJson = ttRes.ok ? await ttRes.json() as { tokens: PlatformTokenMap } : null
        if (igJson?.tokens) setIgTokens(igJson.tokens)
        if (ttJson?.tokens) setTtTokens(ttJson.tokens)
        setLoadingConns(false)
      }
      setLoading(false)

      // Load license info
      const lic = await getLicenseStatus()
      setLicense(lic)
      if (lic?.valid) {
        const usage = await getLicenseUsage()
        setLicenseUsage(usage)
      }
      setLicenseLoading(false)
    }
    load()
  }, [router])

  const getToken = (id: string, platform: string): OAuthStatus | null => {
    const map = platform === 'instagram' ? igTokens : ttTokens
    return map[id] ?? null
  }

  const handleDisconnect = async (accountId: string, platform: string) => {
    setConnMsg(null)
    const res = await fetch('/api/oauth/disconnect', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account_id: accountId, platform }),
    })
    if (res.ok) {
      const setter = platform === 'instagram' ? setIgTokens : setTtTokens
      setter(prev => { const next = { ...prev }; delete next[accountId]; return next })
      setConnMsg({ id: accountId, msg: 'Disconnected.', ok: true })
    } else {
      setConnMsg({ id: accountId, msg: 'Disconnect failed.', ok: false })
    }
  }

  const handleRefreshOne = async (accountId: string, platform: string) => {
    setConnMsg(null)
    const res = await fetch(`/api/refresh/${platform}?account_id=${accountId}`)
    const json = await res.json() as { results?: { success: boolean; error?: string }[] }
    const r = json.results?.[0]
    if (r?.success) {
      // Re-fetch status for this account
      const statusRes = await fetch(`/api/oauth/status?account_id=${accountId}&platform=${platform}`)
      if (statusRes.ok) {
        const s = await statusRes.json() as OAuthStatus
        const setter = platform === 'instagram' ? setIgTokens : setTtTokens
        setter(prev => ({ ...prev, [accountId]: s }))
      }
      setConnMsg({ id: accountId, msg: 'Refreshed — latest stats saved.', ok: true })
    } else {
      setConnMsg({ id: accountId, msg: r?.error || 'Refresh failed.', ok: false })
    }
  }

  const handleRefreshAll = async () => {
    setRefreshingAll(true); setConnMsg(null)
    await Promise.all([
      fetch('/api/refresh/instagram'),
      fetch('/api/refresh/tiktok'),
    ])
    // Reload tokens
    const [igRes, ttRes] = await Promise.all([
      fetch('/api/oauth/status?platform=instagram'),
      fetch('/api/oauth/status?platform=tiktok'),
    ])
    if (igRes.ok) { const j = await igRes.json() as { tokens: PlatformTokenMap }; setIgTokens(j.tokens || {}) }
    if (ttRes.ok) { const j = await ttRes.json() as { tokens: PlatformTokenMap }; setTtTokens(j.tokens || {}) }
    setRefreshingAll(false)
    setConnMsg({ id: 'all', msg: 'All connected accounts refreshed.', ok: true })
    setTimeout(() => setConnMsg(null), 4000)
  }

  const handleSaveIgCookie = async (accountId: string) => {
    setSavingCookie(prev => ({ ...prev, [accountId]: true }))
    setCookieMsg(prev => { const n = { ...prev }; delete n[accountId]; return n })
    const supabase = createClient()
    const cookieVal = igCookies[accountId]?.trim() || null
    const now = new Date().toISOString()
    const { error } = await supabase.from('social_accounts')
      .update({ ig_session_cookie: cookieVal, ig_session_cookie_updated_at: cookieVal ? now : null })
      .eq('id', accountId)
    if (error) {
      setCookieMsg(prev => ({ ...prev, [accountId]: { ok: false, text: 'Save failed: ' + error.message } }))
    } else {
      setIgCookieUpdatedAt(prev => ({ ...prev, [accountId]: cookieVal ? now : null }))
      setCookieMsg(prev => ({ ...prev, [accountId]: { ok: true, text: cookieVal ? 'Cookie saved.' : 'Cookie cleared.' } }))
      setTimeout(() => setCookieMsg(prev => { const n = { ...prev }; delete n[accountId]; return n }), 3000)
    }
    setSavingCookie(prev => ({ ...prev, [accountId]: false }))
  }

  const expiryLabel = (expiresAt: string | null): string => {
    if (!expiresAt) return ''
    const days = Math.round((new Date(expiresAt).getTime() - Date.now()) / 86400000)
    if (days < 0) return 'Expired'
    if (days === 0) return 'Expires today'
    if (days < 7) return `Expires in ${days}d`
    return `Expires ${new Date(expiresAt).toLocaleDateString()}`
  }

  const handleSignOut = async () => {
    const supabase = createClient()
    clearLicense()
    try { await clearCache() } catch { /* ignore */ }
    if (typeof window !== 'undefined') {
      const keys: string[] = []
      for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)!)
      keys.forEach(k => localStorage.removeItem(k))
    }
    await supabase.auth.signOut()
    router.push('/login')
  }

  const handleChangeEmail = async () => {
    if (!newEmail.trim()) return
    setSavingEmail(true); setEmailMsg(null)
    const supabase = createClient()
    const { error } = await supabase.auth.updateUser({ email: newEmail.trim() })
    if (error) {
      setEmailMsg({ ok: false, text: error.message })
    } else {
      setEmailMsg({ ok: true, text: 'Confirmation sent — check your new inbox.' })
      setUserEmail(newEmail.trim()); setNewEmail(''); setShowEmailForm(false)
    }
    setSavingEmail(false)
  }

  const handleChangePassword = async () => {
    if (!newPwd) return
    if (newPwd !== confirmPwd) { setPwdMsg({ ok: false, text: 'Passwords do not match.' }); return }
    if (newPwd.length < 8)    { setPwdMsg({ ok: false, text: 'Password must be at least 8 characters.' }); return }
    setSavingPwd(true); setPwdMsg(null)
    const supabase = createClient()
    // Re-authenticate with current password first
    const { data: { user } } = await supabase.auth.getUser()
    if (user?.email && currentPwd) {
      const { error: signInErr } = await supabase.auth.signInWithPassword({ email: user.email, password: currentPwd })
      if (signInErr) { setPwdMsg({ ok: false, text: 'Current password is incorrect.' }); setSavingPwd(false); return }
    }
    const { error } = await supabase.auth.updateUser({ password: newPwd })
    if (error) {
      setPwdMsg({ ok: false, text: error.message })
    } else {
      setPwdMsg({ ok: true, text: 'Password updated successfully.' })
      setCurrentPwd(''); setNewPwd(''); setConfirmPwd(''); setShowPwdForm(false)
    }
    setSavingPwd(false)
  }

  const handleSaveAgency = async () => {
    if (!agency) return
    setSavingAgency(true)
    const supabase = createClient()
    const slug = agencyName.toLowerCase().replace(/\s+/g, '-')
    await supabase.from('agencies').update({ name: agencyName, slug }).eq('id', agency.id)
    setAgency((a) => a ? { ...a, name: agencyName, slug } : a)
    setSavingAgency(false); setSavedAgency(true)
    setTimeout(() => setSavedAgency(false), 2000)
  }

  const handleInvite = async () => {
    if (!inviteEmail.trim()) return
    const limit = await checkUserLimit()
    if (!limit.allowed) {
      setUserLimitModal({ current: limit.current, max: limit.max, plan: limit.plan })
      return
    }
    setInviteStatus('sending')
    try {
      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Invite failed')
      setInviteStatus('sent')
      setInviteMsg(`Invite sent to ${inviteEmail}`)
      setTimeout(() => { setInviteStatus('idle'); setInviteEmail('') }, 3000)
    } catch (err: unknown) {
      setInviteStatus('error')
      setInviteMsg(err instanceof Error ? err.message : 'Failed to send invite')
    }
  }

  const InfoTip = ({ text }: { text: string }) => {
    const [show, setShow] = useState(false)
    return (
      <span className="relative inline-flex items-center">
        <button onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)} onClick={() => setShow(v => !v)}
          className="text-gray-600 hover:text-gray-400 transition-colors ml-1 align-middle" aria-label="Info">
          <Info size={13} />
        </button>
        {show && (
          <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 px-3 py-2 bg-[#1a1d2e] border border-[#2a2d3e] rounded-xl text-gray-300 text-xs leading-relaxed shadow-xl z-50 pointer-events-none">
            {text}
            <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-[#1a1d2e]" />
          </span>
        )}
      </span>
    )
  }

  const Toggle = ({ value, set }: { value: boolean; set: (v: boolean) => void }) => (
    <button onClick={() => set(!value)}
      className={`relative w-11 h-6 rounded-full transition-colors ${value ? 'bg-purple-600' : 'bg-[#1a1d2e]'}`}>
      <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${value ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  )

  return (
    <>

      {/* User limit modal */}
      {userLimitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setUserLimitModal(null)} />
          <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-2xl w-full max-w-sm p-6 shadow-2xl text-center">
            <div className="w-12 h-12 rounded-2xl bg-yellow-500/10 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle size={22} className="text-yellow-400" />
            </div>
            <h3 className="text-white font-bold text-lg mb-1">Team Member Limit Reached</h3>
            <p className="text-gray-400 text-sm mb-2">
              You&apos;ve used <span className="text-white font-semibold">{userLimitModal.current}</span> of{' '}
              <span className="text-white font-semibold">{userLimitModal.max}</span> team members on the{' '}
              <span className="capitalize text-purple-400">{userLimitModal.plan}</span> plan.
            </p>
            <p className="text-gray-500 text-xs mb-5">Upgrade your plan to invite more team members.</p>
            <div className="flex gap-2">
              <button onClick={() => setUserLimitModal(null)}
                className="flex-1 py-3 border border-[#1a1d2e] text-gray-500 hover:text-gray-300 rounded-xl text-sm transition-colors">
                Cancel
              </button>
              <button onClick={() => { setUserLimitModal(null); router.push('/upgrade') }}
                className="flex-1 py-3 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors">
                Upgrade Plan
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="p-4 md:p-6 space-y-6 max-w-4xl">

        <div>
          <h1 className="text-2xl font-bold text-white">Settings</h1>
          <p className="text-gray-500 text-sm mt-0.5">Manage your agency preferences and team access</p>
        </div>

        {/* Account Information */}
        <section className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1a1d2e] flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-700/20 flex items-center justify-center"><User size={15} className="text-blue-400" /></div>
            <div>
              <h2 className="font-semibold text-white">Account Information</h2>
              <p className="text-gray-500 text-xs">Your login details and plan</p>
            </div>
          </div>
          <div className="divide-y divide-[#1a1d2e]">

            {/* Email row */}
            <div className="p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-500 mb-0.5">Email Address</p>
                  <p className="text-white text-sm font-medium">{userEmail || '—'}</p>
                </div>
                <button onClick={() => { setShowEmailForm(v => !v); setEmailMsg(null) }}
                  className="text-xs text-purple-400 hover:text-purple-300 transition-colors">
                  {showEmailForm ? 'Cancel' : 'Change'}
                </button>
              </div>
              {showEmailForm && (
                <div className="space-y-2 pt-1">
                  <input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)}
                    placeholder="new@email.com"
                    className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600" />
                  {emailMsg && (
                    <p className={`text-xs ${emailMsg.ok ? 'text-green-400' : 'text-red-400'}`}>{emailMsg.text}</p>
                  )}
                  <button onClick={handleChangeEmail} disabled={savingEmail || !newEmail.trim()}
                    className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors">
                    {savingEmail ? 'Saving…' : 'Update Email'}
                  </button>
                </div>
              )}
            </div>

            {/* Password row */}
            <div className="p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-500 mb-0.5">Password</p>
                  <p className="text-white text-sm font-medium tracking-widest">••••••••</p>
                </div>
                <button onClick={() => { setShowPwdForm(v => !v); setPwdMsg(null) }}
                  className="text-xs text-purple-400 hover:text-purple-300 transition-colors">
                  {showPwdForm ? 'Cancel' : 'Change'}
                </button>
              </div>
              {showPwdForm && (
                <div className="space-y-2 pt-1">
                  {[
                    { label: 'Current password', value: currentPwd, set: setCurrentPwd },
                    { label: 'New password',     value: newPwd,     set: setNewPwd },
                    { label: 'Confirm new password', value: confirmPwd, set: setConfirmPwd },
                  ].map(({ label, value, set }) => (
                    <div key={label} className="relative">
                      <input type={showPwd ? 'text' : 'password'} value={value}
                        onChange={e => set(e.target.value)} placeholder={label}
                        className="w-full px-3 py-2.5 pr-9 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600" />
                    </div>
                  ))}
                  <button onClick={() => setShowPwd(v => !v)}
                    className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-300 transition-colors">
                    {showPwd ? <EyeOff size={12} /> : <Eye size={12} />}
                    {showPwd ? 'Hide' : 'Show'} passwords
                  </button>
                  {pwdMsg && (
                    <p className={`text-xs ${pwdMsg.ok ? 'text-green-400' : 'text-red-400'}`}>{pwdMsg.text}</p>
                  )}
                  <button onClick={handleChangePassword} disabled={savingPwd || !newPwd}
                    className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors">
                    <Lock size={13} />{savingPwd ? 'Saving…' : 'Update Password'}
                  </button>
                </div>
              )}
            </div>

            {/* Plan + key + created */}
            <div className="p-6 grid grid-cols-3 gap-6">
              <div>
                <p className="text-xs text-gray-500 mb-1">Current Plan</p>
                {license?.valid ? (
                  <span className={`inline-flex px-2.5 py-1 rounded-lg border text-xs font-semibold capitalize ${
                    license.plan === 'enterprise' ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                    : license.plan === 'pro'      ? 'text-purple-400 bg-purple-500/10 border-purple-500/20'
                    : license.plan === 'starter'  ? 'text-blue-400 bg-blue-500/10 border-blue-500/20'
                    : 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20'}`}>
                    {license.plan}
                  </span>
                ) : <span className="text-gray-500 text-sm">—</span>}
              </div>
              <div>
                <p className="text-xs text-gray-500 mb-1">License Key</p>
                {license?.key ? (
                  <span className="font-mono text-xs text-gray-300">
                    {(() => {
                      const parts = license.key.split('-')
                      if (parts.length <= 2) return license.key
                      return [parts[0], ...parts.slice(1, -1).map(() => '****'), parts[parts.length - 1]].join('-')
                    })()}
                  </span>
                ) : <span className="text-gray-500 text-sm">—</span>}
              </div>
              <div>
                <p className="text-xs text-gray-500 mb-1">Member Since</p>
                <p className="text-white text-sm">
                  {createdAt ? new Date(createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                </p>
              </div>
            </div>

          </div>
        </section>

        {/* Agency Info */}
        <section className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1a1d2e] flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-purple-700/20 flex items-center justify-center"><Globe size={15} className="text-purple-400" /></div>
            <div>
              <h2 className="font-semibold text-white">Agency Information</h2>
              <p className="text-gray-500 text-xs">Basic details about your agency</p>
            </div>
          </div>
          <div className="p-6 space-y-5">
            {loading ? (
              <div className="space-y-3">
                <div className="h-10 bg-white/5 rounded-xl animate-pulse" />
                <div className="h-10 bg-white/5 rounded-xl animate-pulse" />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-5">
                  <div>
                    <label className="text-xs text-gray-400 mb-1.5 block">Agency Name</label>
                    <input value={agencyName} onChange={(e) => setAgencyName(e.target.value)}
                      className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600 transition-colors" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 mb-1.5 block">Contact Email</label>
                    <input type="email" value={agencyEmail} onChange={(e) => setAgencyEmail(e.target.value)}
                      className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600 transition-colors" />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-gray-400 mb-1.5 block">Timezone</label>
                  <div className="relative">
                    <Clock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                    <select value={timezone} onChange={(e) => setTimezone(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600 appearance-none">
                      <option value="America/New_York">Eastern Time (ET) — UTC-5</option>
                      <option value="America/Chicago">Central Time (CT) — UTC-6</option>
                      <option value="America/Denver">Mountain Time (MT) — UTC-7</option>
                      <option value="America/Los_Angeles">Pacific Time (PT) — UTC-8</option>
                      <option value="Europe/London">London (GMT) — UTC+0</option>
                      <option value="Europe/Paris">Paris (CET) — UTC+1</option>
                      <option value="Asia/Dubai">Dubai (GST) — UTC+4</option>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button onClick={handleSaveAgency} disabled={savingAgency}
                    className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all disabled:opacity-50 ${savedAgency ? 'bg-green-600 text-white' : 'bg-purple-600 hover:bg-purple-700 text-white'}`}>
                    {savedAgency ? <Check size={15} /> : <Save size={15} />}
                    {savingAgency ? 'Saving…' : savedAgency ? 'Saved!' : 'Save Changes'}
                  </button>
                </div>
              </>
            )}
          </div>
        </section>

        {/* Notifications */}
        <section className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1a1d2e] flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-700/20 flex items-center justify-center"><Bell size={15} className="text-blue-400" /></div>
            <div>
              <h2 className="font-semibold text-white">Notifications</h2>
              <p className="text-gray-500 text-xs">Control what alerts you receive</p>
            </div>
          </div>
          <div className="p-6 space-y-4">
            {[
              { label: 'Shift Alerts', sub: 'Get notified when shifts start or end',     value: notifyShifts, set: setNotifyShifts },
              { label: 'Post Logs',    sub: 'Notifications when team members log posts',  value: notifyPosts,  set: setNotifyPosts },
              { label: 'Team Activity', sub: 'When team members come online or offline',  value: notifyTeam,   set: setNotifyTeam },
            ].map(({ label, sub, value, set }) => (
              <div key={label} className="flex items-center justify-between py-1">
                <div>
                  <p className="text-white text-sm font-medium">{label}</p>
                  <p className="text-gray-500 text-xs mt-0.5">{sub}</p>
                </div>
                <Toggle value={value} set={set} />
              </div>
            ))}
          </div>
        </section>

        {/* Platform Connections */}
        {socialAccounts.length > 0 && (
          <section className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1a1d2e] flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-purple-700/20 flex items-center justify-center"><ShieldCheck size={15} className="text-purple-400" /></div>
              <div className="flex-1">
                <div className="flex items-center gap-1">
                  <h2 className="font-semibold text-white">Platform Connections</h2>
                  <InfoTip text="Connect Instagram and TikTok accounts via OAuth to get accurate stats directly from their official APIs. Connected accounts get automatic daily snapshot tracking, bypassing scraping blocks. Tokens expire periodically — use Refresh to extend them." />
                </div>
                <p className="text-gray-500 text-xs">Official API connections for Instagram & TikTok accounts</p>
              </div>
              {socialAccounts.some(a => getToken(a.id, a.platform)?.connected) && (
                <button onClick={handleRefreshAll} disabled={refreshingAll}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white hover:border-purple-600 text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap">
                  {refreshingAll ? <span className="w-3 h-3 border border-white/30 border-t-white rounded-full animate-spin" /> : <RefreshCw size={13} />}
                  Refresh All
                </button>
              )}
            </div>
            <div className="p-6 space-y-4">
              {connMsg?.id === 'all' && (
                <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm ${connMsg.ok ? 'bg-green-500/10 border border-green-500/20 text-green-300' : 'bg-red-500/10 border border-red-500/20 text-red-300'}`}>
                  {connMsg.ok ? <Check size={14} /> : <AlertCircle size={14} />}{connMsg.msg}
                </div>
              )}
              {loadingConns ? (
                <div className="space-y-3">
                  {[1, 2].map(i => <div key={i} className="h-16 bg-white/5 rounded-xl animate-pulse" />)}
                </div>
              ) : (
                <>
                  {(['instagram', 'tiktok'] as const).map(plat => {
                    const platAccounts = socialAccounts.filter(a => a.platform === plat)
                    if (platAccounts.length === 0) return null
                    return (
                      <div key={plat}>
                        <p className="text-gray-400 text-xs font-semibold uppercase tracking-wider mb-3">
                          {plat === 'instagram' ? 'Instagram' : 'TikTok'}
                        </p>
                        <div className="space-y-2">
                          {platAccounts.map(acc => {
                            const tok = getToken(acc.id, acc.platform)
                            const isConnected = !!tok?.connected
                            const expiry = tok?.expiresAt ? expiryLabel(tok.expiresAt) : null
                            const isExpiringSoon = tok?.expiresAt ? new Date(tok.expiresAt).getTime() - Date.now() < 7 * 86400000 : false
                            return (
                              <div key={acc.id} className="bg-[#0a0c12] border border-[#1a1d2e] rounded-xl overflow-hidden">
                                {/* Account row */}
                                <div className="flex items-center gap-4 p-4">
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="text-white text-sm font-medium truncate">@{acc.handle}</span>
                                      {isConnected
                                        ? <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-500/20 text-green-400 text-xs"><ShieldCheck size={10} />Connected</span>
                                        : <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-500/20 text-gray-500 text-xs">Not connected</span>
                                      }
                                      {acc.platform === 'instagram' && igCookies[acc.id] && (
                                        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 text-xs">Cookie set</span>
                                      )}
                                    </div>
                                    {isConnected && expiry && (
                                      <p className={`text-xs mt-0.5 ${isExpiringSoon ? 'text-yellow-400' : 'text-gray-500'}`}>
                                        {isExpiringSoon && '⚠ '}{expiry}
                                        {tok?.updatedAt && <span className="text-gray-600 ml-2">· synced {new Date(tok.updatedAt).toLocaleDateString()}</span>}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    {connMsg?.id === acc.id && (
                                      <span className={`text-xs ${connMsg.ok ? 'text-green-400' : 'text-red-400'}`}>{connMsg.msg}</span>
                                    )}
                                    {acc.platform === 'instagram' && (
                                      <button
                                        onClick={() => setIgCookieExpanded(prev => ({ ...prev, [acc.id]: !prev[acc.id] }))}
                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/10 hover:bg-blue-600/20 text-blue-400 text-xs font-medium transition-colors">
                                        <Key size={12} />Cookie
                                      </button>
                                    )}
                                    {isConnected ? (
                                      <>
                                        <button onClick={() => handleRefreshOne(acc.id, acc.platform)}
                                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600/10 hover:bg-purple-600/20 text-purple-400 text-xs font-medium transition-colors">
                                          <RefreshCw size={12} />Refresh
                                        </button>
                                        <button onClick={() => handleDisconnect(acc.id, acc.platform)}
                                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/10 hover:bg-red-600/20 text-red-400 text-xs font-medium transition-colors">
                                          <Unlink size={12} />Disconnect
                                        </button>
                                      </>
                                    ) : (
                                      <a href={`/api/auth/${acc.platform}/connect?account_id=${acc.id}`}
                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold transition-colors">
                                        <Link size={12} />Connect
                                      </a>
                                    )}
                                  </div>
                                </div>
                                {/* Instagram session cookie panel */}
                                {acc.platform === 'instagram' && igCookieExpanded[acc.id] && (
                                  <div className="px-4 pb-4 border-t border-[#1a1d2e] pt-3 space-y-2">
                                    <p className="text-gray-500 text-xs leading-relaxed">
                                      Paste your <span className="text-gray-300 font-mono">sessionid</span> cookie for authenticated scraping.
                                      In Chrome: DevTools → Application → Cookies → instagram.com → <span className="text-purple-400 font-mono">sessionid</span>
                                    </p>
                                    <div className="flex gap-2">
                                      <div className="relative flex-1">
                                        <input
                                          type={igCookieVisible[acc.id] ? 'text' : 'password'}
                                          value={igCookies[acc.id] || ''}
                                          onChange={e => setIgCookies(prev => ({ ...prev, [acc.id]: e.target.value }))}
                                          placeholder="Paste sessionid value…"
                                          className="w-full pl-3 pr-8 py-2 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-xs text-white placeholder-gray-700 focus:outline-none focus:border-purple-600 font-mono"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => setIgCookieVisible(prev => ({ ...prev, [acc.id]: !prev[acc.id] }))}
                                          className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-600 hover:text-gray-400">
                                          {igCookieVisible[acc.id] ? <EyeOff size={13} /> : <Eye size={13} />}
                                        </button>
                                      </div>
                                      <button
                                        onClick={() => handleSaveIgCookie(acc.id)}
                                        disabled={savingCookie[acc.id]}
                                        className="px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap">
                                        {savingCookie[acc.id] ? 'Saving…' : 'Save'}
                                      </button>
                                      {igCookies[acc.id] && (
                                        <button
                                          onClick={async () => {
                                            setIgCookies(prev => ({ ...prev, [acc.id]: '' }))
                                            setSavingCookie(prev => ({ ...prev, [acc.id]: true }))
                                            const supabase = createClient()
                                            await supabase.from('social_accounts')
                                              .update({ ig_session_cookie: null, ig_session_cookie_updated_at: null })
                                              .eq('id', acc.id)
                                            setIgCookieUpdatedAt(prev => ({ ...prev, [acc.id]: null }))
                                            setCookieMsg(prev => ({ ...prev, [acc.id]: { ok: true, text: 'Cookie cleared.' } }))
                                            setSavingCookie(prev => ({ ...prev, [acc.id]: false }))
                                            setTimeout(() => setCookieMsg(prev => { const n = { ...prev }; delete n[acc.id]; return n }), 3000)
                                          }}
                                          disabled={savingCookie[acc.id]}
                                          className="px-3 py-2 bg-red-600/10 hover:bg-red-600/20 text-red-400 text-xs font-medium rounded-xl transition-colors disabled:opacity-50">
                                          Clear
                                        </button>
                                      )}
                                    </div>
                                    {cookieMsg[acc.id] && (
                                      <p className={`text-xs ${cookieMsg[acc.id].ok ? 'text-green-400' : 'text-red-400'}`}>
                                        {cookieMsg[acc.id].text}
                                      </p>
                                    )}
                                    {igCookieUpdatedAt[acc.id] && (
                                      <p className="text-gray-600 text-xs">Last updated: {new Date(igCookieUpdatedAt[acc.id]!).toLocaleString()}</p>
                                    )}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </>
              )}
              <p className="text-gray-600 text-xs pt-1">
                Manage accounts on the <a href="/accounts" className="text-purple-400 hover:text-purple-300 underline underline-offset-2">Accounts page</a>.
                Once connected, stats update automatically via the <a href="/scraper" className="text-purple-400 hover:text-purple-300 underline underline-offset-2">Account Intel</a> refresh buttons.
              </p>
            </div>
          </section>
        )}

        {/* Invite Team Member */}
        <section className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1a1d2e] flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-green-700/20 flex items-center justify-center"><Mail size={15} className="text-green-400" /></div>
            <div>
              <h2 className="font-semibold text-white">Invite Team Member</h2>
              <p className="text-gray-500 text-xs">Send an invite link to a new team member</p>
            </div>
          </div>
          <div className="p-6">
            {inviteStatus === 'sent' ? (
              <div className="flex items-center gap-3 p-4 bg-green-500/10 border border-green-500/20 rounded-xl">
                <Check size={16} className="text-green-400 shrink-0" />
                <p className="text-green-400 text-sm">{inviteMsg}</p>
              </div>
            ) : (
              <>
                <div className="flex gap-3">
                  <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="colleague@example.com"
                    className="flex-1 px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600" />
                  <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)}
                    className="px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-gray-300 focus:outline-none focus:border-purple-600">
                    <option value="chatter">Chatter</option>
                    <option value="manager">Manager</option>
                    <option value="owner">Owner</option>
                  </select>
                  <button onClick={handleInvite} disabled={inviteStatus === 'sending' || !inviteEmail.trim()}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-semibold whitespace-nowrap transition-colors">
                    <Mail size={14} />{inviteStatus === 'sending' ? 'Sending…' : 'Send Invite'}
                  </button>
                </div>
                {inviteStatus === 'error' && <p className="text-red-400 text-sm mt-2">{inviteMsg}</p>}
                <p className="text-gray-600 text-xs mt-3">
                  They&apos;ll receive an email with a link to create their account and join your agency.
                  Requires <code className="text-gray-500">SUPABASE_SERVICE_ROLE_KEY</code> in .env.local.
                </p>
              </>
            )}
          </div>
        </section>

        {/* Security */}
        <section className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1a1d2e] flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-yellow-700/20 flex items-center justify-center"><Shield size={15} className="text-yellow-400" /></div>
            <div>
              <h2 className="font-semibold text-white">Security</h2>
              <p className="text-gray-500 text-xs">Manage authentication and access settings</p>
            </div>
          </div>
          <div className="p-6 flex items-center justify-between">
            <div>
              <p className="text-white text-sm font-medium">Two-Factor Authentication</p>
              <p className="text-gray-500 text-xs mt-0.5">Add an extra layer of security to your account</p>
            </div>
            <button className="px-4 py-2 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white hover:border-gray-600 text-sm font-medium transition-colors">Enable 2FA</button>
          </div>
        </section>

        {/* ── License ────────────────────────────────────────────────────────── */}
        <section className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1a1d2e] flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-purple-700/20 flex items-center justify-center">
              <Key size={15} className="text-purple-400" />
            </div>
            <div>
              <h2 className="font-semibold text-white">License</h2>
              <p className="text-gray-500 text-xs">Current plan and usage limits</p>
            </div>
          </div>

          {licenseLoading ? (
            <div className="p-6 flex items-center gap-2 text-gray-600 text-sm">
              <div className="w-4 h-4 border-2 border-purple-600 border-t-transparent rounded-full animate-spin" />
              Loading…
            </div>
          ) : !license?.valid ? (
            <div className="p-6 flex items-center justify-between">
              <div>
                <p className="text-gray-400 text-sm">No active license</p>
                <p className="text-gray-600 text-xs mt-0.5">Activate a key to unlock Trackify</p>
              </div>
              <button onClick={() => router.push('/activate')}
                className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors">
                <Zap size={14} /> Activate
              </button>
            </div>
          ) : (
            <div className="p-6 space-y-4">
              {/* Plan + key row */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={`px-3 py-1 rounded-xl border text-xs font-semibold capitalize ${
                    license.plan === 'enterprise' ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                    : license.plan === 'pro'      ? 'text-purple-400 bg-purple-500/10 border-purple-500/20'
                    : license.plan === 'starter'  ? 'text-blue-400   bg-blue-500/10   border-blue-500/20'
                    :                               'text-yellow-400 bg-yellow-500/10 border-yellow-500/20'
                  }`}>
                    {license.plan} plan
                  </span>
                  {(() => {
                    const days = daysUntilExpiry(license)
                    if (days === null) return <span className="text-gray-500 text-xs">Lifetime</span>
                    if (days === 0)    return <span className="text-red-400 text-xs">Expired</span>
                    if (days <= 7)     return <span className="text-yellow-400 text-xs">{days}d left</span>
                    return <span className="text-gray-500 text-xs">{days} days left</span>
                  })()}
                </div>
                <button onClick={() => router.push('/license')}
                  className="text-xs text-purple-400 hover:text-purple-300 transition-colors">
                  Manage →
                </button>
              </div>

              {/* Usage bars */}
              {licenseUsage && (
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: 'Accounts', current: licenseUsage.accounts.current, max: license.max_accounts },
                    { label: 'Team Members', current: licenseUsage.users.current, max: license.max_users },
                  ].map(({ label, current, max }) => {
                    const unlimited = max === -1 || max >= 999
                    const pct = unlimited ? 0 : Math.min(100, (current / max) * 100)
                    const barColor = pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-yellow-500' : 'bg-purple-500'
                    return (
                      <div key={label} className="bg-[#0a0c12] border border-[#1a1d2e] rounded-xl p-4">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-gray-400 text-xs">{label}</span>
                          <span className="text-white text-xs font-semibold">
                            {unlimited
                              ? <span className="text-emerald-400">Unlimited</span>
                              : `${current} / ${max}`}
                          </span>
                        </div>
                        {!unlimited && (
                          <div className="h-1 bg-[#1a1d2e] rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Admin Panel shortcut — only for super_admin */}
        {userRole === 'super_admin' && (
          <section className="bg-[#0f1117] border border-purple-500/20 rounded-xl overflow-hidden">
            <div className="p-6 flex items-center justify-between">
              <div>
                <p className="text-white text-sm font-medium flex items-center gap-2">
                  <ShieldCheck size={14} className="text-purple-400" /> Admin Panel
                </p>
                <p className="text-gray-500 text-xs mt-0.5">Manage license keys and users</p>
              </div>
              <button onClick={() => router.push('/admin')}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold transition-colors">
                Open →
              </button>
            </div>
          </section>
        )}

        {/* Sign Out */}
        <section className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1a1d2e]">
            <h2 className="font-semibold text-white">Account</h2>
          </div>
          <div className="p-6 flex items-center justify-between">
            <div>
              <p className="text-white text-sm font-medium">Sign Out</p>
              <p className="text-gray-500 text-xs mt-0.5">Sign out of your account and clear all local data</p>
            </div>
            <button onClick={handleSignOut}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-800 border border-[#2a2d3a] text-gray-300 text-sm font-medium hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/20 transition-colors">
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        </section>

        {/* Danger Zone */}
        <section className="bg-[#0f1117] border border-red-900/30 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-red-900/30">
            <h2 className="font-semibold text-red-400">Danger Zone</h2>
            <p className="text-gray-500 text-xs mt-0.5">Irreversible — proceed with caution</p>
          </div>
          <div className="p-6 flex items-center justify-between">
            <div>
              <p className="text-white text-sm font-medium">Delete Agency</p>
              <p className="text-gray-500 text-xs mt-0.5">Permanently delete this agency and all data</p>
            </div>
            <div className="flex items-center gap-3">
              <input value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)}
                placeholder='Type "DELETE" to confirm'
                className="px-3 py-2 bg-[#0a0c12] border border-red-900/40 rounded-xl text-sm text-white placeholder-gray-700 focus:outline-none focus:border-red-600 w-48" />
              <button disabled={deleteConfirm !== 'DELETE'}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600/10 border border-red-600/20 text-red-400 text-sm font-medium hover:bg-red-600/20 disabled:opacity-30 disabled:cursor-not-allowed transition-colors">
                <Trash2 size={14} /> Delete
              </button>
            </div>
          </div>
        </section>
      </main>
    </>
  )
}
