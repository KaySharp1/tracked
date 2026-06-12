'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import {
  Shield, Plus, Search, RefreshCw, Copy, Check,
  Ban, RotateCcw, CalendarPlus, Smartphone, AlertTriangle, Lock,
  Activity, Building2, Key, Monitor, Users, TrendingUp,
} from 'lucide-react'

// ─── Plan defaults ────────────────────────────────────────────────────────────
const PLAN_DEFAULTS: Record<string, { users: string; accounts: string; devices: string; days: number | null }> = {
  trial:      { users: '5',   accounts: '3',   devices: '2',   days: 14   },
  starter:    { users: '10',  accounts: '10',  devices: '3',   days: 30   },
  pro:        { users: '25',  accounts: '25',  devices: '5',   days: 90   },
  enterprise: { users: '999', accounts: '999', devices: '999', days: null },
}

interface Agency {
  id: string; name: string; slug: string | null; created_at: string
  member_count: number
  licenses: { key: string; plan: string; status: string; expires_at: string | null; max_users: number; max_accounts: number; max_devices: number }[]
}

interface LicenseEvent {
  id: string
  key: string
  agency_id: string | null
  event_type: string
  details: string | null
  ip_address: string | null
  created_at: string
  agency: { name: string } | null
}

interface LicenseKey {
  id: string
  key: string
  plan: string
  status: string
  max_users: number
  max_accounts: number
  max_devices: number
  expires_at: string | null
  activated_at: string | null
  last_validated_at: string | null
  machine_id: string | null
  notes: string | null
  created_at: string
  agency: { name: string } | null
  device_count: number
}

const planColors: Record<string, string> = {
  trial:      'text-yellow-400  bg-yellow-500/10  border-yellow-500/20',
  starter:    'text-blue-400    bg-blue-500/10    border-blue-500/20',
  pro:        'text-purple-400  bg-purple-500/10  border-purple-500/20',
  enterprise: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
}
const statusColors: Record<string, string> = {
  active:    'text-green-400  bg-green-500/10  border-green-500/20',
  revoked:   'text-red-400    bg-red-500/10    border-red-500/20',
  expired:   'text-gray-400   bg-gray-500/10   border-gray-500/20',
  suspended: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20',
}

function fmtDate(s: string | null) {
  if (!s) return '—'
  return new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function AdminPage() {
  const router = useRouter()
  const [role, setRole]           = useState<string | null>(null)
  const [roleLoading, setRoleLoading] = useState(true)

  const [activeTab, setActiveTab] = useState<'keys' | 'agencies' | 'events'>('keys')
  const [keys, setKeys]           = useState<LicenseKey[]>([])
  const [agencies, setAgencies]   = useState<Agency[]>([])
  const [loading, setLoading]     = useState(false)
  const [agLoading, setAgLoading] = useState(false)
  const [query, setQuery]         = useState('')
  const [error, setError]         = useState('')
  const [copied, setCopied]       = useState<string | null>(null)

  // Generate form
  const [showGen, setShowGen]     = useState(false)
  const [genPlan, setGenPlan]     = useState('pro')
  const [genUsers, setGenUsers]   = useState('25')
  const [genAccounts, setGenAccounts] = useState('25')
  const [genDevices, setGenDevices] = useState('5')
  const [genExpiry, setGenExpiry] = useState('')
  const [genNotes, setGenNotes]   = useState('')
  const [genLoading, setGenLoading] = useState(false)
  const [genKey, setGenKey]       = useState('')

  // Extend modal
  const [extendId, setExtendId]   = useState<string | null>(null)
  const [extendDate, setExtendDate] = useState('')

  const [actionId, setActionId]   = useState<string | null>(null)

  // Events log
  const [events,        setEvents]        = useState<LicenseEvent[]>([])
  const [eventsLoading, setEventsLoading] = useState(false)
  const [eventsKeyFilter,  setEventsKeyFilter]  = useState('')
  const [eventsTypeFilter, setEventsTypeFilter] = useState('')

  // ── Check role (fresh DB read every mount) ───────────────────────────────────
  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) { router.push('/login'); return }
      const { data, error } = await supabase
        .from('profiles').select('role').eq('id', user.id).single()
      console.log('[Admin] email:', user.email, '| role:', data?.role, '| error:', error?.message)
      setRole(data?.role ?? null)
      setRoleLoading(false)
    })
  }, [router])

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const res = await fetch('/api/admin/licenses')
    if (res.status === 403) { setError('Access denied — API returned 403.'); setLoading(false); return }
    const json = await res.json() as { keys?: LicenseKey[]; error?: string }
    if (json.error) { setError(json.error); setLoading(false); return }
    setKeys(json.keys || [])
    setLoading(false)
  }, [])

  const loadAgencies = useCallback(async () => {
    setAgLoading(true)
    const res = await fetch('/api/admin/licenses?section=agencies')
    const json = await res.json() as { agencies?: Agency[]; error?: string }
    setAgencies(json.agencies || [])
    setAgLoading(false)
  }, [])

  const loadEvents = useCallback(async () => {
    setEventsLoading(true)
    const params = new URLSearchParams()
    if (eventsKeyFilter)  params.set('key',   eventsKeyFilter)
    if (eventsTypeFilter) params.set('type',  eventsTypeFilter)
    params.set('limit', '200')
    const res = await fetch(`/api/admin/events?${params}`)
    const json = await res.json() as { events?: LicenseEvent[]; error?: string }
    setEvents(json.events || [])
    setEventsLoading(false)
  }, [eventsKeyFilter, eventsTypeFilter])

  useEffect(() => {
    if (role === 'super_admin') load()
  }, [role, load])

  useEffect(() => {
    if (role === 'super_admin' && activeTab === 'agencies' && agencies.length === 0) loadAgencies()
  }, [role, activeTab, agencies.length, loadAgencies])

  useEffect(() => {
    if (role === 'super_admin' && activeTab === 'events') loadEvents()
  }, [role, activeTab, loadEvents])

  const generate = async () => {
    setGenLoading(true); setGenKey('')
    const res = await fetch('/api/admin/licenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plan: genPlan,
        max_users: Number(genUsers),
        max_accounts: Number(genAccounts),
        max_devices: Number(genDevices),
        expires_at: genExpiry || null,
        notes: genNotes || null,
      }),
    })
    const json = await res.json() as { key?: string; error?: string }
    if (json.key) { setGenKey(json.key); load() }
    else if (json.error) setError(json.error)
    setGenLoading(false)
  }

  const action = async (id: string, act: 'revoke' | 'reactivate' | 'extend' | 'clear_machine', extra?: object) => {
    setActionId(id)
    const res = await fetch('/api/admin/licenses', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action: act, ...extra }),
    })
    if (!res.ok) { const j = await res.json() as { error?: string }; setError(j.error || 'Action failed') }
    setActionId(null)
    setExtendId(null)
    load()
  }

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(text); setTimeout(() => setCopied(null), 2000)
  }

  const filtered = keys.filter(k =>
    k.key.toLowerCase().includes(query.toLowerCase()) ||
    (k.agency?.name || '').toLowerCase().includes(query.toLowerCase()) ||
    k.plan.includes(query.toLowerCase()) ||
    (k.notes || '').toLowerCase().includes(query.toLowerCase())
  )

  // ── Loading role ─────────────────────────────────────────────────────────────
  if (roleLoading) {
    return (
      
      <main className="flex items-center justify-center">
          <div className="w-6 h-6 border-2 border-purple-600 border-t-transparent rounded-full animate-spin" />
        </main>
    
    )
  }

  // ── Access denied ─────────────────────────────────────────────────────────────
  if (role !== 'super_admin') {
    return (
      
      <main className="p-8">
          <div className="max-w-2xl">
            <div className="text-center mb-8">
              <div className="w-14 h-14 rounded-2xl bg-red-500/10 flex items-center justify-center mx-auto mb-4">
                <Lock size={24} className="text-red-400" />
              </div>
              <h1 className="text-white font-bold text-xl mb-2">Access Denied</h1>
              <p className="text-gray-400 text-sm mb-1">This page requires the <code className="text-purple-400">super_admin</code> role.</p>
              <p className="text-gray-600 text-xs">
                Role returned from DB: <code className="text-yellow-400 text-sm font-bold">{role ?? 'null / undefined'}</code>
              </p>
            </div>
            <button onClick={() => router.push('/dashboard')}
              className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors">
              Back to Dashboard
            </button>
          </div>
        </main>
    
    )
  }

  // ── Admin panel ───────────────────────────────────────────────────────────────
  return (
    
      <main className="p-8">

        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 flex items-center justify-center">
              <Shield size={18} className="text-purple-400" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-white">Admin Panel</h1>
              <p className="text-gray-500 text-sm mt-0.5">License & agency management</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => { load(); loadAgencies() }} disabled={loading}
              className="flex items-center gap-2 px-3 py-2 bg-[#0f1117] border border-[#1a1d2e] text-gray-400 hover:text-white rounded-xl text-sm transition-colors">
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            </button>
            <button onClick={() => { setShowGen(v => !v); setGenKey(''); setActiveTab('keys') }}
              className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors">
              <Plus size={15} /> Generate Key
            </button>
          </div>
        </div>

        {/* Stats cards */}
        {!loading && keys.length > 0 && (() => {
          const active   = keys.filter(k => k.status === 'active').length
          const expired  = keys.filter(k => k.status === 'expired' || k.status === 'revoked').length
          const withAgency = keys.filter(k => k.agency).length
          const plans: Record<string, number> = {}
          for (const k of keys) plans[k.plan] = (plans[k.plan] || 0) + 1
          const topPlan = Object.entries(plans).sort((a, b) => b[1] - a[1])[0]
          return (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              {[
                { label: 'Total Keys',   value: keys.length,   icon: Key,       color: 'text-purple-400', bg: 'bg-purple-500/10' },
                { label: 'Active',       value: active,        icon: TrendingUp, color: 'text-green-400',  bg: 'bg-green-500/10'  },
                { label: 'Revoked/Exp',  value: expired,       icon: Ban,        color: 'text-red-400',    bg: 'bg-red-500/10'    },
                { label: 'Linked Agencies', value: withAgency, icon: Building2,  color: 'text-blue-400',   bg: 'bg-blue-500/10'   },
              ].map(({ label, value, icon: Icon, color, bg }) => (
                <div key={label} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-4 flex items-center gap-3">
                  <div className={`w-9 h-9 rounded-lg ${bg} flex items-center justify-center shrink-0`}>
                    <Icon size={16} className={color} />
                  </div>
                  <div>
                    <p className="text-white font-bold text-lg">{value}</p>
                    <p className="text-gray-500 text-xs">{label}</p>
                  </div>
                </div>
              ))}
            </div>
          )
        })()}

        {/* Tabs */}
        <div className="flex items-center gap-1 mb-6 bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-1 w-fit">
          {(['keys', 'agencies', 'events'] as const).map(t => (
            <button key={t} onClick={() => setActiveTab(t)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-colors capitalize ${activeTab === t ? 'bg-purple-600 text-white' : 'text-gray-400 hover:text-white'}`}>
              {t === 'keys' && <Key size={13} />}
              {t === 'agencies' && <Building2 size={13} />}
              {t === 'events' && <Activity size={13} />}
              {t.charAt(0).toUpperCase() + t.slice(1)}
              {t === 'keys' && keys.length > 0 && <span className="ml-1 text-xs opacity-70">{keys.length}</span>}
              {t === 'agencies' && agencies.length > 0 && <span className="ml-1 text-xs opacity-70">{agencies.length}</span>}
            </button>
          ))}
        </div>

        {error && (
          <div className="flex items-center gap-2.5 px-4 py-3 bg-red-500/10 border border-red-500/20 rounded-xl mb-6">
            <AlertTriangle size={14} className="text-red-400 shrink-0" />
            <p className="text-red-400 text-sm">{error}</p>
            <button onClick={() => setError('')} className="ml-auto text-red-600 hover:text-red-400 text-xs">✕</button>
          </div>
        )}

        {/* Generate form */}
        {showGen && (
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-6 mb-6">
            <h2 className="text-white font-semibold mb-4">Generate New License Key</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block">Plan</label>
                <select value={genPlan} onChange={e => {
                  const p = e.target.value
                  setGenPlan(p)
                  const d = PLAN_DEFAULTS[p]
                  if (d) {
                    setGenUsers(d.users)
                    setGenAccounts(d.accounts)
                    setGenDevices(d.devices)
                    if (d.days) {
                      const dt = new Date(); dt.setDate(dt.getDate() + d.days)
                      setGenExpiry(dt.toISOString().split('T')[0])
                    } else {
                      setGenExpiry('')
                    }
                  }
                }}
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] text-white rounded-xl text-sm focus:outline-none focus:border-purple-600">
                  {['trial','starter','pro','enterprise'].map(p => (
                    <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block">Expires <span className="text-gray-700">(blank = lifetime)</span></label>
                <input type="date" value={genExpiry} onChange={e => setGenExpiry(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] text-white rounded-xl text-sm focus:outline-none focus:border-purple-600" />
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block">Max Users</label>
                <input type="number" value={genUsers} onChange={e => setGenUsers(e.target.value)} min={1}
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] text-white rounded-xl text-sm focus:outline-none focus:border-purple-600" />
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block">Max Accounts</label>
                <input type="number" value={genAccounts} onChange={e => setGenAccounts(e.target.value)} min={1}
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] text-white rounded-xl text-sm focus:outline-none focus:border-purple-600" />
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block">Max Devices</label>
                <input type="number" value={genDevices} onChange={e => setGenDevices(e.target.value)} min={1}
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] text-white rounded-xl text-sm focus:outline-none focus:border-purple-600" />
              </div>
            </div>
            <div className="mb-4">
              <label className="text-xs text-gray-500 mb-1.5 block">Notes (optional)</label>
              <input value={genNotes} onChange={e => setGenNotes(e.target.value)} placeholder="Customer name, order ref…"
                className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] text-white rounded-xl text-sm focus:outline-none focus:border-purple-600 placeholder-gray-700" />
            </div>

            {genKey && (
              <div className="flex items-center gap-2 px-3 py-2.5 bg-green-500/10 border border-green-500/20 rounded-xl mb-4">
                <span className="flex-1 font-mono text-sm text-green-400 tracking-widest">{genKey}</span>
                <button onClick={() => copy(genKey)} className="text-green-600 hover:text-green-300 transition-colors">
                  {copied === genKey ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>
            )}

            <button onClick={generate} disabled={genLoading}
              className="w-full flex items-center justify-center gap-2 py-3 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white font-semibold rounded-xl text-sm transition-colors">
              {genLoading
                ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Generating…</>
                : <><Plus size={14} />Generate Key</>}
            </button>
          </div>
        )}

        {/* Search (keys tab only) */}
        {activeTab === 'keys' && (
          <div className="flex items-center gap-2 px-3 py-2.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl mb-4">
            <Search size={14} className="text-gray-500 shrink-0" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search keys, agencies, plans…"
              className="flex-1 bg-transparent text-white text-sm placeholder-gray-600 focus:outline-none" />
          </div>
        )}

        {/* Extend modal */}
        {extendId && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-6 w-full max-w-sm">
              <h3 className="text-white font-semibold mb-4">Extend License</h3>
              <label className="text-xs text-gray-500 mb-1.5 block">New expiry date</label>
              <input type="date" value={extendDate} onChange={e => setExtendDate(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] text-white rounded-xl text-sm focus:outline-none focus:border-purple-600 mb-4" />
              <div className="flex gap-2">
                <button onClick={() => setExtendId(null)}
                  className="flex-1 py-2.5 text-gray-500 border border-[#1a1d2e] rounded-xl text-sm hover:text-gray-300 transition-colors">
                  Cancel
                </button>
                <button onClick={() => action(extendId, 'extend', { expires_at: extendDate })}
                  disabled={!extendDate}
                  className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white font-semibold rounded-xl text-sm transition-colors">
                  Extend
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Keys Tab */}
        {activeTab === 'keys' && (loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-6 h-6 border-2 border-purple-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl overflow-hidden overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1a1d2e]">
                  {['Key','Agency','Plan','Status','Limits','Devices','Expires','Created','Actions'].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500 whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a1d2e]">
                {filtered.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-gray-600">No keys found</td></tr>
                )}
                {filtered.map(k => (
                  <tr key={k.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs text-gray-300 tracking-wider">{k.key.length > 14 ? k.key.slice(0, 14) + '…' : k.key}</span>
                        <button onClick={() => copy(k.key)} className="text-gray-600 hover:text-gray-300 transition-colors">
                          {copied === k.key ? <Check size={11} className="text-green-400" /> : <Copy size={11} />}
                        </button>
                      </div>
                      {k.notes && <p className="text-gray-600 text-xs mt-0.5 max-w-[140px] truncate">{k.notes}</p>}
                    </td>
                    <td className="px-4 py-3 text-gray-400 text-xs">{k.agency?.name || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-lg border text-xs font-medium capitalize ${planColors[k.plan] || ''}`}>
                        {k.plan}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-lg border text-xs font-medium capitalize ${statusColors[k.status] || ''}`}>
                        {k.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-400 text-xs whitespace-nowrap">
                      {k.max_accounts === -1 ? '∞' : k.max_accounts} accts ·{' '}
                      {k.max_users === -1 ? '∞' : k.max_users} users
                    </td>
                    <td className="px-4 py-3 text-gray-400 text-xs whitespace-nowrap">
                      <span className={k.device_count > 0 ? 'text-blue-400' : 'text-gray-600'}>
                        {k.device_count}
                      </span>
                      <span className="text-gray-700"> / {k.max_devices === 999 ? '∞' : (k.max_devices || 3)}</span>
                    </td>
                    <td className="px-4 py-3 text-gray-400 text-xs whitespace-nowrap">{fmtDate(k.expires_at)}</td>
                    <td className="px-4 py-3 text-gray-600 text-xs whitespace-nowrap">{fmtDate(k.created_at)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        {k.status === 'active' ? (
                          <button onClick={() => action(k.id, 'revoke')} disabled={actionId === k.id}
                            title="Revoke"
                            className="p-1.5 rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors">
                            <Ban size={13} />
                          </button>
                        ) : (
                          <button onClick={() => action(k.id, 'reactivate')} disabled={actionId === k.id}
                            title="Reactivate"
                            className="p-1.5 rounded-lg text-gray-500 hover:text-green-400 hover:bg-green-500/10 transition-colors">
                            <RotateCcw size={13} />
                          </button>
                        )}
                        <button onClick={() => { setExtendId(k.id); setExtendDate('') }}
                          title="Extend"
                          className="p-1.5 rounded-lg text-gray-500 hover:text-blue-400 hover:bg-blue-500/10 transition-colors">
                          <CalendarPlus size={13} />
                        </button>
                        {k.machine_id && (
                          <button onClick={() => action(k.id, 'clear_machine')} disabled={actionId === k.id}
                            title="Clear device lock"
                            className="p-1.5 rounded-lg text-gray-500 hover:text-yellow-400 hover:bg-yellow-500/10 transition-colors">
                            <Monitor size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-4 py-2.5 border-t border-[#1a1d2e] text-xs text-gray-600">
              {filtered.length} of {keys.length} keys
            </div>
          </div>
        ))}

        {/* ── Agencies Tab ────────────────────────────────────────────────────── */}
        {activeTab === 'agencies' && (agLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-6 h-6 border-2 border-purple-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : agencies.length === 0 ? (
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-12 text-center">
            <Building2 size={32} className="text-gray-700 mx-auto mb-3" />
            <p className="text-gray-500 text-sm">No agencies yet</p>
          </div>
        ) : (
          <div className="space-y-3">
            {agencies.map(ag => {
              const activeLic = ag.licenses.find(l => l.status === 'active')
              const anyLic    = activeLic || ag.licenses[0]
              const licPlan   = anyLic?.plan ?? null
              const licStatus = anyLic?.status ?? null
              const licExpiry = anyLic?.expires_at ?? null
              const daysLeft  = licExpiry ? Math.ceil((new Date(licExpiry).getTime() - Date.now()) / 86400000) : null
              return (
                <div key={ag.id} className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-5 hover:border-[#2a2d3e] transition-colors">
                  <div className="flex items-start justify-between gap-4">
                    {/* Left: agency info */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-blue-500/10 flex items-center justify-center shrink-0">
                        <Building2 size={16} className="text-blue-400" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-white font-semibold truncate">{ag.name}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          {ag.slug && <span className="text-gray-600 text-xs">{ag.slug}</span>}
                          <span className="text-gray-700 text-xs">·</span>
                          <span className="text-gray-500 text-xs flex items-center gap-1">
                            <Users size={10} />
                            {ag.member_count} {ag.member_count === 1 ? 'member' : 'members'}
                          </span>
                          <span className="text-gray-700 text-xs">·</span>
                          <span className="text-gray-600 text-xs">Since {fmtDate(ag.created_at)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Right: license badges */}
                    <div className="flex items-center gap-2 shrink-0">
                      {licPlan && (
                        <span className={`px-2.5 py-1 rounded-xl border text-xs font-semibold capitalize ${planColors[licPlan] || ''}`}>
                          {licPlan}
                        </span>
                      )}
                      {licStatus && (
                        <span className={`px-2.5 py-1 rounded-xl border text-xs font-medium capitalize ${statusColors[licStatus] || ''}`}>
                          {licStatus}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* License details row */}
                  {anyLic && (
                    <div className="mt-4 pt-4 border-t border-[#1a1d2e] grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div>
                        <p className="text-gray-600 text-xs mb-0.5">Key</p>
                        <div className="flex items-center gap-1">
                          <span className="font-mono text-xs text-gray-400 tracking-wider">
                            {anyLic.key.slice(0, 9)}…
                          </span>
                          <button onClick={() => copy(anyLic.key)} className="text-gray-700 hover:text-gray-400 transition-colors">
                            {copied === anyLic.key ? <Check size={10} className="text-green-400" /> : <Copy size={10} />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <p className="text-gray-600 text-xs mb-0.5">Limits</p>
                        <p className="text-gray-400 text-xs">
                          {anyLic.max_accounts === 999 ? '∞' : anyLic.max_accounts} accts ·{' '}
                          {anyLic.max_users === 999 ? '∞' : anyLic.max_users} users ·{' '}
                          {anyLic.max_devices === 999 ? '∞' : anyLic.max_devices} devices
                        </p>
                      </div>
                      <div>
                        <p className="text-gray-600 text-xs mb-0.5">Expiry</p>
                        <p className={`text-xs ${daysLeft !== null && daysLeft <= 7 && daysLeft > 0 ? 'text-yellow-400' : daysLeft === 0 ? 'text-red-400' : 'text-gray-400'}`}>
                          {licExpiry ? fmtDate(licExpiry) : 'Never'}
                          {daysLeft !== null && daysLeft > 0 && daysLeft <= 30 && (
                            <span className="ml-1 text-gray-600">({daysLeft}d)</span>
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-gray-600 text-xs mb-0.5">Keys</p>
                        <p className="text-gray-400 text-xs">{ag.licenses.length} total · {ag.licenses.filter(l => l.status === 'active').length} active</p>
                      </div>
                    </div>
                  )}

                  {ag.licenses.length === 0 && (
                    <div className="mt-3 pt-3 border-t border-[#1a1d2e]">
                      <p className="text-gray-600 text-xs italic">No license assigned</p>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ))}

        {/* ── Events Tab ──────────────────────────────────────────────────────── */}
        {activeTab === 'events' && (
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl overflow-hidden">
              {/* Filters */}
              <div className="flex items-center gap-3 p-4 border-b border-[#1a1d2e]">
                <div className="flex items-center gap-2 flex-1 px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl">
                  <Search size={13} className="text-gray-500 shrink-0" />
                  <input value={eventsKeyFilter} onChange={e => setEventsKeyFilter(e.target.value)}
                    placeholder="Filter by key…"
                    className="flex-1 bg-transparent text-white text-xs placeholder-gray-600 focus:outline-none" />
                </div>
                <select value={eventsTypeFilter} onChange={e => setEventsTypeFilter(e.target.value)}
                  className="px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] text-white rounded-xl text-xs focus:outline-none">
                  <option value="">All types</option>
                  {['activated','validated','failed','revoked','expired','limit_reached'].map(t => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
                <button onClick={loadEvents} disabled={eventsLoading}
                  className="flex items-center gap-1.5 px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] text-gray-400 hover:text-white rounded-xl text-xs transition-colors">
                  <RefreshCw size={12} className={eventsLoading ? 'animate-spin' : ''} />
                  Refresh
                </button>
              </div>

              {eventsLoading ? (
                <div className="flex items-center justify-center py-10">
                  <div className="w-5 h-5 border-2 border-purple-600 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#1a1d2e]">
                        {['Time','Key','Agency','Event','Details'].map(h => (
                          <th key={h} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1a1d2e]">
                      {events.length === 0 && (
                        <tr><td colSpan={5} className="px-4 py-10 text-center text-gray-600 text-xs">No events found</td></tr>
                      )}
                      {events.map(ev => {
                        const typeColor: Record<string, string> = {
                          activated:     'text-green-400  bg-green-500/10  border-green-500/20',
                          validated:     'text-blue-400   bg-blue-500/10   border-blue-500/20',
                          failed:        'text-red-400    bg-red-500/10    border-red-500/20',
                          revoked:       'text-red-400    bg-red-500/10    border-red-500/20',
                          expired:       'text-gray-400   bg-gray-500/10   border-gray-500/20',
                          limit_reached: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20',
                        }
                        return (
                          <tr key={ev.id} className="hover:bg-white/[0.02] transition-colors">
                            <td className="px-4 py-3 text-gray-600 text-xs whitespace-nowrap">
                              {new Date(ev.created_at).toLocaleString('en-US', {
                                month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
                              })}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-xs text-gray-300">
                                  {ev.key.length > 12 ? ev.key.slice(0, 12) + '…' : ev.key}
                                </span>
                                <button onClick={() => copy(ev.key)} className="text-gray-700 hover:text-gray-400 transition-colors">
                                  {copied === ev.key ? <Check size={10} className="text-green-400" /> : <Copy size={10} />}
                                </button>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-gray-400 text-xs">{ev.agency?.name || '—'}</td>
                            <td className="px-4 py-3">
                              <span className={`px-2 py-0.5 rounded-lg border text-xs font-medium ${typeColor[ev.event_type] || ''}`}>
                                {ev.event_type}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-gray-500 text-xs max-w-[200px] truncate">
                              {ev.details || '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  {events.length > 0 && (
                    <div className="px-4 py-2.5 border-t border-[#1a1d2e] text-xs text-gray-600">
                      {events.length} events
                    </div>
                  )}
                </div>
              )}
            </div>
        )}

      </main>
    
  )
}
