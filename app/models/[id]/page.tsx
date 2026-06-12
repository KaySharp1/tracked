'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter, useParams } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import { createClient } from '@/lib/supabase'
import {
  ArrowLeft, ExternalLink, Users, DollarSign, Clock,
  TrendingUp, Star, Activity,
} from 'lucide-react'

interface Model {
  id: string; name: string; photo_url: string | null
  onlyfans_url: string | null; fansly_url: string | null
  split_percentage: number; agency_percentage: number
  status: string; notes: string | null; created_at: string
}
interface Account {
  id: string; platform: string; handle: string; status: string
  followers: string; weekly_views: number | null; total_views: number | null
}
interface Shift {
  id: string; started_at: string; ended_at: string | null
  employee: { full_name: string | null } | null
  account: { handle: string | null } | null
}
interface RevRow {
  gross_amount: number; model_cut: number | null; agency_cut: number | null; created_at: string
}

const platformMap: Record<string, { label: string; cls: string; color: string }> = {
  instagram: { label: 'Instagram', cls: 'bg-pink-500/10 text-pink-400 border border-pink-500/20',      color: '#ec4899' },
  tiktok:    { label: 'TikTok',    cls: 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20',      color: '#06b6d4' },
  reddit:    { label: 'Reddit',    cls: 'bg-orange-500/10 text-orange-400 border border-orange-500/20', color: '#f97316' },
  onlyfans:  { label: 'OnlyFans',  cls: 'bg-blue-500/10 text-blue-400 border border-blue-500/20',      color: '#3b82f6' },
  twitter:   { label: 'Twitter/X', cls: 'bg-sky-500/10 text-sky-400 border border-sky-500/20',         color: '#0ea5e9' },
}
const statusBadge = (s: string) => ({
  active:       'bg-green-500/10 text-green-400 border border-green-500/20',
  inactive:     'bg-gray-500/10 text-gray-400 border border-gray-500/20',
  paused:       'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20',
  shadowbanned: 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20',
  suspended:    'bg-red-500/10 text-red-400 border border-red-500/20',
}[s] || 'bg-gray-500/10 text-gray-400 border border-gray-500/20')

function fmt(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}
function initials(name: string | null) {
  if (!name) return '?'
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
}
function duration(start: string, end: string | null) {
  const ms = (end ? new Date(end) : new Date()).getTime() - new Date(start).getTime()
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

export default function ModelDetailPage() {
  const router   = useRouter()
  const { id }   = useParams<{ id: string }>()
  const [loading, setLoading] = useState(true)
  const [model, setModel]     = useState<Model | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [shifts, setShifts]     = useState<Shift[]>([])
  const [revenue, setRevenue]   = useState<RevRow[]>([])
  const [chatters, setChatters] = useState<{ id: string; full_name: string | null; shifts: number }[]>([])

  const load = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { router.push('/login'); return }

    const { data: profile } = await supabase.from('profiles').select('agency_id').eq('id', user.id).single()
    if (!profile?.agency_id) { setLoading(false); return }

    const now   = new Date()
    const weekAgo  = new Date(now.getTime() - 7  * 86400_000).toISOString()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()

    const [{ data: mod }, { data: accs }, { data: recentShifts }, { data: rev }] = await Promise.all([
      supabase.from('models').select('*').eq('id', id).single(),
      supabase.from('social_accounts').select('id, platform, handle, status, followers, weekly_views, total_views')
        .eq('model_id', id).order('platform'),
      supabase.from('shifts')
        .select('id, started_at, ended_at, employee:employee_id(full_name), account:account_id(handle)')
        .in('account_id', []) // will be filled after we have accounts
        .limit(0), // placeholder
      supabase.from('revenue').select('gross_amount, model_cut, agency_cut, created_at')
        .eq('model_id', id).order('created_at', { ascending: false }),
    ])

    setModel(mod)
    const accList = (accs || []) as Account[]
    setAccounts(accList)
    setRevenue((rev || []) as RevRow[])

    // Fetch shifts for these accounts (last 20)
    if (accList.length > 0) {
      const accIds = accList.map(a => a.id)
      const { data: sh } = await supabase.from('shifts')
        .select('id, started_at, ended_at, employee:employee_id(full_name), account:account_id(handle)')
        .in('account_id', accIds)
        .order('started_at', { ascending: false })
        .limit(20)
      setShifts((sh as unknown as Shift[]) || [])

      // Build chatter map
      const chatterMap: Record<string, { full_name: string | null; shifts: number }> = {}
      for (const s of sh || []) {
        const sh2 = s as unknown as Shift
        if (!sh2.employee) continue
        const key = String((s as Record<string, unknown>).employee_id || '')
        if (!key) continue
        if (!chatterMap[key]) chatterMap[key] = { full_name: sh2.employee.full_name, shifts: 0 }
        chatterMap[key].shifts++
      }
      setChatters(Object.entries(chatterMap).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.shifts - a.shifts))
    }

    setLoading(false)
  }, [id, router])

  useEffect(() => { load() }, [load])

  // Revenue calculations
  const now = new Date()
  const weekAgo   = new Date(now.getTime() - 7  * 86400_000)
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

  const revWeek   = revenue.filter(r => new Date(r.created_at) >= weekAgo).reduce((s, r) => s + (r.gross_amount || 0), 0)
  const revMonth  = revenue.filter(r => new Date(r.created_at) >= monthStart).reduce((s, r) => s + (r.gross_amount || 0), 0)
  const revTotal  = revenue.reduce((s, r) => s + (r.gross_amount || 0), 0)
  const agencyTotal = revenue.reduce((s, r) => s + (r.agency_cut || 0), 0)

  if (!loading && !model) {
    return (
      <div className="flex bg-[#0a0c12] min-h-screen">
        <Sidebar />
        <main className="flex-1 ml-60 p-6 flex items-center justify-center">
          <div className="text-center">
            <p className="text-white font-semibold text-lg">Model not found</p>
            <button onClick={() => router.push('/models')} className="mt-4 text-purple-400 hover:text-purple-300 text-sm">
              ← Back to Models
            </button>
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="flex bg-[#0a0c12] min-h-screen">
      <Sidebar />
      <main className="flex-1 ml-60 p-6 space-y-5">

        {/* Back */}
        <button onClick={() => router.push('/models')}
          className="flex items-center gap-2 text-gray-500 hover:text-white text-sm transition-colors mb-1">
          <ArrowLeft size={15} /> Back to Models
        </button>

        {/* Header */}
        {loading ? (
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-6 flex items-center gap-5">
            <div className="w-20 h-20 rounded-full bg-white/5 animate-pulse shrink-0" />
            <div className="flex-1 space-y-3">
              <div className="h-6 bg-white/5 rounded w-48 animate-pulse" />
              <div className="h-4 bg-white/5 rounded w-32 animate-pulse" />
            </div>
          </div>
        ) : model && (
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-6">
            <div className="flex items-start gap-5">
              {model.photo_url ? (
                <img src={model.photo_url} alt={model.name}
                  className="w-20 h-20 rounded-full object-cover border-2 border-purple-600/30 shrink-0" />
              ) : (
                <div className="w-20 h-20 rounded-full bg-purple-700/20 text-purple-400 flex items-center justify-center text-2xl font-bold shrink-0">
                  {initials(model.name)}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3 flex-wrap">
                  <h1 className="text-2xl font-bold text-white">{model.name}</h1>
                  <span className={`text-xs px-2.5 py-1 rounded-full font-medium capitalize border ${statusBadge(model.status)}`}>
                    {model.status}
                  </span>
                </div>
                <p className="text-purple-400 text-sm font-medium mt-1">
                  {model.split_percentage}% model · {model.agency_percentage}% agency
                </p>
                {model.notes && <p className="text-gray-500 text-sm mt-2">{model.notes}</p>}
                <div className="flex items-center gap-4 mt-3">
                  {model.onlyfans_url && (
                    <a href={model.onlyfans_url} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-blue-400 hover:text-blue-300 text-sm transition-colors">
                      <ExternalLink size={13} /> OnlyFans
                    </a>
                  )}
                  {model.fansly_url && (
                    <a href={model.fansly_url} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-purple-400 hover:text-purple-300 text-sm transition-colors">
                      <ExternalLink size={13} /> Fansly
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Revenue summary */}
        <div className="grid grid-cols-4 gap-4">
          {[
            { label: 'This Week',    value: `$${revWeek.toFixed(2)}`,   icon: TrendingUp,  color: 'text-green-400',  bg: 'bg-green-500/10' },
            { label: 'This Month',   value: `$${revMonth.toFixed(2)}`,  icon: DollarSign,  color: 'text-blue-400',   bg: 'bg-blue-500/10' },
            { label: 'All Time',     value: `$${revTotal.toFixed(2)}`,  icon: Star,        color: 'text-purple-400', bg: 'bg-purple-500/10' },
            { label: 'Agency Earned', value: `$${agencyTotal.toFixed(2)}`, icon: Activity, color: 'text-yellow-400', bg: 'bg-yellow-500/10' },
          ].map(({ label, value, icon: Icon, color, bg }) => (
            <div key={label} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-gray-400 text-sm">{label}</p>
                  <p className="text-xl font-bold text-white mt-1">
                    {loading ? <span className="inline-block w-16 h-6 bg-white/5 rounded animate-pulse" /> : value}
                  </p>
                </div>
                <div className={`w-9 h-9 rounded-xl ${bg} flex items-center justify-center`}>
                  <Icon size={16} className={color} />
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-4 items-start">

          {/* Social Accounts */}
          <div className="col-span-2 bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center justify-between">
              <h2 className="font-semibold text-white flex items-center gap-2"><Users size={15} className="text-purple-400" /> Social Accounts</h2>
              <span className="text-gray-500 text-xs">{accounts.length} linked</span>
            </div>
            {loading ? (
              <div className="p-4 space-y-3">
                {[1,2,3].map(i => <div key={i} className="h-14 bg-white/5 rounded-xl animate-pulse" />)}
              </div>
            ) : accounts.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-gray-600 text-sm">No accounts linked yet.</p>
                <a href="/accounts" className="text-purple-400 hover:text-purple-300 text-xs mt-1 inline-block">
                  Link accounts from Accounts page →
                </a>
              </div>
            ) : (
              <div className="divide-y divide-[#1a1d2e]">
                {accounts.map(acc => (
                  <div key={acc.id} className="flex items-center gap-4 px-5 py-3.5 hover:bg-white/[0.02] transition-colors">
                    <span className={`text-xs font-medium px-2.5 py-1 rounded-full border ${(platformMap[acc.platform] || platformMap.instagram).cls}`}>
                      {(platformMap[acc.platform] || { label: acc.platform }).label}
                    </span>
                    <span className="text-white font-semibold flex-1">@{acc.handle}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full border capitalize ${statusBadge(acc.status)}`}>{acc.status}</span>
                    <div className="text-right shrink-0">
                      <p className="text-white text-sm font-medium">{acc.followers || '—'}</p>
                      <p className="text-gray-600 text-xs">followers</p>
                    </div>
                    {acc.weekly_views != null && (
                      <div className="text-right shrink-0">
                        <p className="text-purple-400 text-sm font-medium">{fmt(acc.weekly_views)}</p>
                        <p className="text-gray-600 text-xs">wk views</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right column: chatters + recent shifts */}
          <div className="space-y-4">
            {/* Assigned Chatters */}
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
              <div className="px-4 py-3.5 border-b border-[#1a1d2e]">
                <h2 className="font-semibold text-white text-sm">Assigned Chatters</h2>
              </div>
              <div className="p-2">
                {loading ? (
                  <div className="h-20 animate-pulse bg-white/5 rounded-lg" />
                ) : chatters.length === 0 ? (
                  <p className="text-gray-600 text-xs px-3 py-4 text-center">No shift data yet</p>
                ) : chatters.slice(0, 5).map(c => (
                  <div key={c.id} className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-white/5 transition-colors">
                    <div className="w-8 h-8 rounded-full bg-purple-700/20 text-purple-400 flex items-center justify-center text-xs font-bold shrink-0">
                      {initials(c.full_name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-xs font-medium truncate">{c.full_name || 'Unknown'}</p>
                      <p className="text-gray-500 text-xs">{c.shifts} shift{c.shifts !== 1 ? 's' : ''}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Recent Shifts */}
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
              <div className="px-4 py-3.5 border-b border-[#1a1d2e] flex items-center justify-between">
                <h2 className="font-semibold text-white text-sm flex items-center gap-2"><Clock size={13} className="text-blue-400" /> Recent Shifts</h2>
              </div>
              <div className="p-2 space-y-0.5">
                {loading ? (
                  <div className="h-20 animate-pulse bg-white/5 rounded-lg" />
                ) : shifts.length === 0 ? (
                  <p className="text-gray-600 text-xs px-3 py-4 text-center">No shifts recorded</p>
                ) : shifts.slice(0, 8).map(s => (
                  <div key={s.id} className="px-3 py-2.5 rounded-lg hover:bg-white/5 transition-colors">
                    <div className="flex items-center justify-between">
                      <p className="text-white text-xs font-medium">{s.employee?.full_name || 'Unknown'}</p>
                      <span className="text-gray-500 text-xs">{duration(s.started_at, s.ended_at)}</span>
                    </div>
                    <p className="text-gray-600 text-xs mt-0.5">
                      @{s.account?.handle || '—'} · {new Date(s.started_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

      </main>
    </div>
  )
}
