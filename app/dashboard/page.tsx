'use client'

import { useEffect, useState, useMemo, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import {
  Users, Clock, FileText, TrendingUp, TrendingDown,
  ArrowUpRight, Eye, ExternalLink, Settings2, Check, X,
  Star, Trophy, Activity, AlertTriangle, Flame,
} from 'lucide-react'
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
} from 'recharts'

// ─── Types ────────────────────────────────────────────────────────────────────

interface Account {
  id: string; platform: string; handle: string; status: string
  followers: string; growth_24h: string; growth_7d: string; posts_24h: number
  assigned_profile: { full_name: string | null } | null
  model_id: string | null
  model: { id: string; name: string; photo_url: string | null; talent_agency_id: string | null; talent_agency: { id: string; name: string } | null } | null
  total_views: number | null; weekly_views: number | null
  most_viewed_post_url: string | null; most_viewed_post_title: string | null
  most_viewed_post_views: number | null
  app_used: string | null; content_type: string | null
  onlyfans_url: string | null; fansly_url: string | null
  linktree_url: string | null; bio_link_url: string | null
}
interface Shift {
  id: string; started_at: string
  employee: { full_name: string | null } | null
  account: { handle: string | null } | null
}
interface Profile {
  id: string; full_name: string | null; role: string
  online: boolean; last_seen: string | null
}

interface Widgets {
  platformBreakdown: boolean
  accountHealth:     boolean
  contentTools:      boolean
  topAccount:        boolean
  bestPost:          boolean
  weeklyViews:       boolean
}

// ─── Constants ────────────────────────────────────────────────────────────────

const WIDGETS_KEY = 'trackify_dash_widgets'

const DEFAULT_WIDGETS: Widgets = {
  platformBreakdown: true,
  accountHealth:     true,
  contentTools:      false,
  topAccount:        true,
  bestPost:          true,
  weeklyViews:       true,
}

const WIDGET_LABELS: Record<keyof Widgets, string> = {
  platformBreakdown: 'Platform Breakdown',
  accountHealth:     'Account Health',
  contentTools:      'Content & Tools',
  topAccount:        'Top Account',
  bestPost:          'Best Post This Week',
  weeklyViews:       'Weekly Views',
}

const platformMap: Record<string, { label: string; cls: string; color: string }> = {
  instagram: { label: 'Instagram', cls: 'bg-pink-500/10 text-pink-400 border border-pink-500/20',        color: '#ec4899' },
  tiktok:    { label: 'TikTok',    cls: 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20',        color: '#06b6d4' },
  reddit:    { label: 'Reddit',    cls: 'bg-orange-500/10 text-orange-400 border border-orange-500/20',  color: '#f97316' },
  twitter:   { label: 'Twitter/X', cls: 'bg-sky-500/20 text-sky-400 border border-sky-500/20',           color: '#0ea5e9' },
  threads:   { label: 'Threads',   cls: 'bg-gray-500/20 text-gray-300 border border-gray-500/20',        color: '#9ca3af' },
  youtube:   { label: 'YouTube',   cls: 'bg-red-500/20 text-red-400 border border-red-500/20',           color: '#ef4444' },
  snapchat:  { label: 'Snapchat',  cls: 'bg-yellow-400/20 text-yellow-400 border border-yellow-400/20', color: '#facc15' },
  onlyfans:  { label: 'OnlyFans',  cls: 'bg-blue-500/20 text-blue-400 border border-blue-500/20',        color: '#3b82f6' },
  fansly:    { label: 'Fansly',    cls: 'bg-purple-500/20 text-purple-400 border border-purple-500/20', color: '#a855f7' },
}
const statusMap: Record<string, string> = {
  active:       'bg-green-500/10 text-green-400 border border-green-500/20',
  shadowbanned: 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20',
  suspended:    'bg-red-500/10 text-red-400 border border-red-500/20',
  inactive:     'bg-gray-500/10 text-gray-400 border border-gray-500/20',
}
const CONTENT_COLORS = ['#a855f7', '#06b6d4', '#10b981', '#f59e0b', '#6b7280']

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}
function initials(name: string | null | undefined) {
  if (!name) return '?'
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
}
function elapsed(isoDate: string) {
  const d = Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000)
  const h = Math.floor(d / 3600), m = Math.floor((d % 3600) / 60)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}
function GrowthCell({ value }: { value: string }) {
  const pos = value?.startsWith('+'), neg = value?.startsWith('-')
  return (
    <span className={`flex items-center justify-end gap-1 font-medium text-sm ${pos ? 'text-green-400' : neg ? 'text-red-400' : 'text-gray-500'}`}>
      {pos && <TrendingUp size={12} />}{neg && <TrendingDown size={12} />}
      {!value || value === '0' ? <span className="text-gray-600">—</span> : value}
    </span>
  )
}
function SkeletonRow({ cols = 8 }: { cols?: number }) {
  return (
    <tr className="border-b border-[#1a1d2e]">
      {Array.from({ length: cols }).map((_, i) => (
        <td key={i} className="px-4 py-4"><div className="h-4 bg-white/5 rounded animate-pulse" /></td>
      ))}
    </tr>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function DashboardPage() {
  const router = useRouter()
  const [loading, setLoading]     = useState(true)
  const [agencyId, setAgencyId]   = useState<string | null>(null)
  const [agencyInfo, setAgencyInfo] = useState<{ name: string | null; created_at: string | null; plan: string | null } | null>(null)
  const [accounts, setAccounts]   = useState<Account[]>([])
  const [activeShifts, setShifts] = useState<Shift[]>([])
  const [team, setTeam]           = useState<Profile[]>([])
  const [accountsPostedToday, setAccountsPostedToday] = useState(0)
  const [topChatter, setTopChatter] = useState<{ name: string | null; score: number; shifts: number } | null>(null)

  // Customization
  const [widgets, setWidgets]         = useState<Widgets>(DEFAULT_WIDGETS)
  const [showCustomize, setShowCustomize] = useState(false)

  // Table filters
  const [tablePlatform, setTablePlatform] = useState<string>('all')
  const [tableModel, setTableModel]       = useState<string>('all')
  const [tableAgency, setTableAgency]     = useState<string>('all')

  // Load widget prefs from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(WIDGETS_KEY)
      if (raw) setWidgets({ ...DEFAULT_WIDGETS, ...JSON.parse(raw) as Partial<Widgets> })
    } catch {}
  }, [])

  const saveWidget = useCallback((key: keyof Widgets, val: boolean) => {
    setWidgets(prev => {
      const next = { ...prev, [key]: val }
      try { localStorage.setItem(WIDGETS_KEY, JSON.stringify(next)) } catch {}
      return next
    })
  }, [])

  // Data fetch
  useEffect(() => {
    const supabase = createClient()
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }

      const { data: profile } = await supabase
        .from('profiles').select('agency_id').eq('id', user.id).single()
      if (!profile?.agency_id) { setLoading(false); return }
      const aid = profile.agency_id
      setAgencyId(aid)

      // Fetch agency info
      const { data: agData } = await supabase.from('agencies').select('name, created_at, plan').eq('id', aid).single()
      if (agData) setAgencyInfo(agData as { name: string | null; created_at: string | null; plan: string | null })

      const today = new Date(); today.setHours(0, 0, 0, 0)

      const [{ data: accs }, { data: shifts }, { data: members }, { data: ptCount }] = await Promise.all([
        supabase.from('social_accounts')
          .select('id, platform, handle, status, followers, growth_24h, growth_7d, posts_24h, assigned_profile:assigned_to(full_name), model_id, model:model_id(id, name, photo_url, talent_agency_id, talent_agency:talent_agency_id(id, name)), total_views, weekly_views, most_viewed_post_url, most_viewed_post_title, most_viewed_post_views, app_used, content_type, onlyfans_url, fansly_url, linktree_url, bio_link_url')
          .eq('agency_id', aid)
          .order('created_at', { ascending: false }),
        supabase.from('shifts')
          .select('id, started_at, employee:employee_id(full_name), account:account_id(handle)')
          .eq('agency_id', aid).is('ended_at', null),
        supabase.from('profiles')
          .select('id, full_name, role, online, last_seen')
          .eq('agency_id', aid).order('online', { ascending: false }),
        supabase.from('posts')
          .select('account_id')
          .eq('agency_id', aid).gte('created_at', today.toISOString()),
      ])

      setAccounts((accs as unknown as Account[]) || [])
      setShifts((shifts as unknown as Shift[]) || [])
      setTeam((members as Profile[]) || [])
      const uniqueAccountsPosted = new Set((ptCount as unknown as { account_id: string | null }[] || []).map(p => p.account_id).filter(Boolean)).size
      setAccountsPostedToday(uniqueAccountsPosted)

      // Top chatter by shift count this week
      const weekAgo = new Date(Date.now() - 7 * 86400_000)
      const { data: weekShifts } = await supabase.from('shifts')
        .select('employee_id, employee:employee_id(full_name), started_at, ended_at')
        .eq('agency_id', aid).gte('started_at', weekAgo.toISOString())
      if (weekShifts && weekShifts.length > 0) {
        const chatterMap: Record<string, { name: string | null; shifts: number; hours: number; accounts: Set<string> }> = {}
        for (const s of weekShifts as unknown as { employee_id: string | null; employee: { full_name: string | null } | null; started_at: string; ended_at: string | null; account_id?: string }[]) {
          if (!s.employee_id) continue
          if (!chatterMap[s.employee_id]) chatterMap[s.employee_id] = { name: s.employee?.full_name || null, shifts: 0, hours: 0, accounts: new Set() }
          chatterMap[s.employee_id].shifts++
          const ms = (s.ended_at ? new Date(s.ended_at) : new Date()).getTime() - new Date(s.started_at).getTime()
          chatterMap[s.employee_id].hours += ms / 3_600_000
          if (s.account_id) chatterMap[s.employee_id].accounts.add(s.account_id)
        }
        const best = Object.values(chatterMap).sort((a, b) => b.shifts - a.shifts)[0]
        if (best) {
          const rawScore = best.shifts * 0.5 + best.hours * 0.3 + best.accounts.size * 0.2
          setTopChatter({ name: best.name, score: Math.min(100, Math.round(rawScore)), shifts: best.shifts })
        }
      }
      setLoading(false)
    }
    load()
  }, [router])

  // Derived analytics (only from accounts that actually have data)
  const analytics = useMemo(() => {
    // Platform breakdown
    const platCounts: Record<string, number> = {}
    accounts.forEach(a => { platCounts[a.platform] = (platCounts[a.platform] || 0) + 1 })
    const platformData = Object.entries(platCounts)
      .map(([name, value]) => ({ name: platformMap[name]?.label || name, value, color: platformMap[name]?.color || '#6b7280' }))

    // Content & app breakdown (only accounts that filled this in)
    const ctCounts: Record<string, number> = {}
    accounts.forEach(a => { if (a.content_type) ctCounts[a.content_type] = (ctCounts[a.content_type] || 0) + 1 })
    const contentData = Object.entries(ctCounts).map(([name, value]) => ({ name, value }))

    const appCounts: Record<string, number> = {}
    accounts.forEach(a => { if (a.app_used) appCounts[a.app_used] = (appCounts[a.app_used] || 0) + 1 })
    const appData = Object.entries(appCounts).sort((a, b) => b[1] - a[1])

    // Top account by most_viewed_post_views (reliable — manually entered)
    const topAccount = [...accounts]
      .filter(a => a.most_viewed_post_views && a.most_viewed_post_views > 0)
      .sort((a, b) => (b.most_viewed_post_views || 0) - (a.most_viewed_post_views || 0))[0]

    // Best post
    const bestPost = [...accounts]
      .filter(a => a.most_viewed_post_views && a.most_viewed_post_views > 0 && a.most_viewed_post_url)
      .sort((a, b) => (b.most_viewed_post_views || 0) - (a.most_viewed_post_views || 0))[0]

    // Weekly views
    const totalWeeklyViews = accounts.reduce((sum, a) => sum + (a.weekly_views || 0), 0)
    const topByWeekly = [...accounts]
      .filter(a => (a.weekly_views || 0) > 0)
      .sort((a, b) => (b.weekly_views || 0) - (a.weekly_views || 0))
      .slice(0, 5)

    // Parse growth values (strings like "+5", "-2", "1.2K")
    function parseGrowth(v: string): number {
      if (!v || v === '0') return 0
      const clean = v.replace(/[^0-9.\-+KkMm]/g, '')
      const sign = v.startsWith('-') ? -1 : 1
      const num = parseFloat(clean.replace(/[KkMm]/, ''))
      if (isNaN(num)) return 0
      if (/[Kk]/.test(clean)) return sign * num * 1000
      if (/[Mm]/.test(clean)) return sign * num * 1_000_000
      return sign * num
    }

    // Follower growth (7d) — only accounts with actual data
    const withGrowthData = accounts.filter(a => a.growth_7d && a.growth_7d !== '0')
    const total7dGrowth = withGrowthData.reduce((s, a) => s + parseGrowth(a.growth_7d), 0)
    const topGrowing = [...withGrowthData]
      .sort((a, b) => parseGrowth(b.growth_7d) - parseGrowth(a.growth_7d))
      .slice(0, 5)
    const topDeclining = [...withGrowthData]
      .filter(a => parseGrowth(a.growth_7d) < 0)
      .sort((a, b) => parseGrowth(a.growth_7d) - parseGrowth(b.growth_7d))
      .slice(0, 3)

    // Account health
    const statusCounts = {
      active:       accounts.filter(a => a.status === 'active').length,
      shadowbanned: accounts.filter(a => a.status === 'shadowbanned').length,
      suspended:    accounts.filter(a => a.status === 'suspended').length,
      inactive:     accounts.filter(a => a.status === 'inactive').length,
    }

    // Accounts needing attention: active but 0 posts in 24h
    const needsAttention = accounts.filter(a => a.status === 'active' && a.posts_24h === 0)

    return { platformData, contentData, appData, topAccount, bestPost, totalWeeklyViews, topByWeekly, total7dGrowth, topGrowing, topDeclining, statusCounts, needsAttention, parseGrowth }
  }, [accounts])

  // Filtered accounts for table
  const tableAccounts = useMemo(() => accounts.filter(a =>
    (tablePlatform === 'all' || a.platform === tablePlatform) &&
    (tableModel === 'all' || a.model_id === tableModel || (tableModel === 'none' && !a.model_id)) &&
    (tableAgency === 'all' || a.model?.talent_agency?.id === tableAgency || (tableAgency === 'none' && !a.model?.talent_agency_id))
  ), [accounts, tablePlatform, tableModel, tableAgency])

  // Unique models for filter
  const modelOptions = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; photo_url: string | null }>()
    for (const a of accounts) {
      if (a.model_id && a.model && !seen.has(a.model_id)) seen.set(a.model_id, a.model)
    }
    return [...seen.values()]
  }, [accounts])

  // Unique talent agencies for filter (from models linked to accounts)
  const agencyOptions = useMemo(() => {
    const seen = new Map<string, { id: string; name: string }>()
    for (const a of accounts) {
      const ta = a.model?.talent_agency
      if (ta && !seen.has(ta.id)) seen.set(ta.id, ta)
    }
    return [...seen.values()]
  }, [accounts])

  const onlineCount  = team.filter(m => m.online).length
  const today        = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  const availablePlatforms = [...new Set(accounts.map(a => a.platform))]

  const activeAccounts      = accounts.filter(a => a.status === 'active').length
  const shadowbannedCount   = accounts.filter(a => a.status === 'shadowbanned').length
  const suspendedCount      = accounts.filter(a => a.status === 'suspended').length

  // Stat cards — only 4 solid ones that reflect real DB state
  const statCards = [
    {
      label: 'Total Accounts', value: accounts.length,
      sub:   `${availablePlatforms.length} platform${availablePlatforms.length !== 1 ? 's' : ''}`,
      icon: Users, iconColor: 'text-purple-400', iconBg: 'bg-purple-500/10',
    },
    {
      label: 'Live Activity',
      value: `${activeShifts.length} / ${onlineCount}`,
      sub:   `active shifts · team online`,
      icon: Clock, iconColor: 'text-blue-400', iconBg: 'bg-blue-500/10',
    },
    {
      label: 'Accounts Posted Today',
      value: `${accountsPostedToday} / ${accounts.length}`,
      sub:   'accounts posted today',
      icon: FileText, iconColor: 'text-green-400', iconBg: 'bg-green-500/10',
    },
    {
      label: 'Active Accounts', value: activeAccounts,
      sub:   `${shadowbannedCount} shadowbanned · ${suspendedCount} suspended`,
      icon: Activity, iconColor: 'text-emerald-400', iconBg: 'bg-emerald-500/10',
    },
  ]

  return (
    
      <main className="p-4 md:p-6 space-y-5">

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-white">Dashboard</h1>
            <p className="text-gray-500 text-sm mt-0.5">{today}</p>
          </div>
          <div className="flex items-center gap-3">
            {activeShifts.length > 0 && (
              <div className="flex items-center gap-2 px-3 py-1.5 bg-green-500/10 border border-green-500/20 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                <span className="text-green-400 text-xs font-medium">{activeShifts.length} active shift{activeShifts.length !== 1 ? 's' : ''}</span>
              </div>
            )}
            {/* Customize button */}
            <div className="relative">
              <button
                onClick={() => setShowCustomize(v => !v)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${showCustomize ? 'bg-purple-600/20 border-purple-600/40 text-purple-300' : 'border-[#1a1d2e] text-gray-400 hover:text-white hover:border-gray-600'}`}>
                <Settings2 size={13} />Customize
              </button>
              {showCustomize && (
                <div className="absolute right-0 top-full mt-2 w-56 bg-[#0f1117] border border-[#1a1d2e] rounded-xl shadow-2xl z-50 p-3 space-y-1">
                  <div className="flex items-center justify-between px-1 pb-2 mb-1 border-b border-[#1a1d2e]">
                    <span className="text-white text-xs font-semibold">Toggle widgets</span>
                    <button onClick={() => setShowCustomize(false)}><X size={13} className="text-gray-500 hover:text-white" /></button>
                  </div>
                  {(Object.keys(widgets) as (keyof Widgets)[]).map(key => (
                    <button key={key} onClick={() => saveWidget(key, !widgets[key])}
                      className="w-full flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-white/5 transition-colors text-left">
                      <div className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${widgets[key] ? 'bg-purple-600 border-purple-600' : 'border-[#2a2d3e]'}`}>
                        {widgets[key] && <Check size={10} className="text-white" />}
                      </div>
                      <span className="text-gray-300 text-xs">{WIDGET_LABELS[key]}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Agency info bar */}
        {agencyInfo && (
          <div className="flex items-center gap-4 px-4 py-2.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-xs text-gray-500 flex-wrap">
            <span className="flex items-center gap-1.5 text-gray-400 font-semibold">
              <span className="w-2 h-2 rounded-full bg-purple-500 shrink-0" />
              {agencyInfo.name || 'My Agency'}
            </span>
            {agencyInfo.plan && (
              <span className={`px-2 py-0.5 rounded-full font-semibold uppercase tracking-wider text-[10px] ${
                agencyInfo.plan === 'enterprise' ? 'bg-yellow-500/20 text-yellow-400' :
                agencyInfo.plan === 'pro' ? 'bg-purple-500/20 text-purple-400' :
                'bg-gray-500/20 text-gray-400'
              }`}>{agencyInfo.plan}</span>
            )}
            <span className="flex items-center gap-1"><Users size={11} />{team.length} team member{team.length !== 1 ? 's' : ''}</span>
            <span className="flex items-center gap-1"><Star size={11} />{accounts.filter(a => a.model_id).length > 0 ? `${[...new Set(accounts.map(a => a.model_id).filter(Boolean))].length} model${[...new Set(accounts.map(a => a.model_id).filter(Boolean))].length !== 1 ? 's' : ''}` : 'No models yet'}</span>
            {agencyInfo.created_at && (
              <span className="ml-auto text-gray-600">Joined {new Date(agencyInfo.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</span>
            )}
          </div>
        )}

        {/* ── Stat cards — always visible ──────────────────────────────── */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
          {statCards.map((card, i) => (
            <div key={i} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-4 flex items-start gap-3">
              <div className={`w-9 h-9 rounded-lg ${card.iconBg} flex items-center justify-center shrink-0 mt-0.5`}>
                <card.icon size={17} className={card.iconColor} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-gray-500 text-xs">{card.label}</p>
                <p className="text-white font-semibold text-lg leading-tight">
                  {loading ? <span className="inline-block h-5 w-12 bg-white/5 rounded animate-pulse" /> : card.value}
                </p>
                <p className="text-gray-600 text-xs mt-0.5">{card.sub}</p>
              </div>
            </div>
          ))}
        </div>

        {/* ── Platform Breakdown (widget toggle) ───────────────────────── */}
        {widgets.platformBreakdown && analytics.platformData.length > 0 && (
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
            <h2 className="font-semibold text-white text-sm mb-4">Platform Breakdown</h2>
            <div className="flex items-center gap-8">
              <ResponsiveContainer width={120} height={120}>
                <PieChart>
                  <Pie data={analytics.platformData} cx="50%" cy="50%" innerRadius={30} outerRadius={55} dataKey="value" stroke="none">
                    {analytics.platformData.map((entry, i) => (
                      <Cell key={i} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => [v, '']} contentStyle={{ background: '#0f1117', border: '1px solid #1a1d2e', borderRadius: 8, fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex flex-wrap gap-2">
                {analytics.platformData.map((d) => (
                  <div key={d.name} className="flex items-center gap-2 px-3 py-1.5 bg-white/[0.03] rounded-lg">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: d.color }} />
                    <span className="text-gray-300 text-xs">{d.name}</span>
                    <span className="text-white text-xs font-semibold">{d.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── Account Health (widget toggle) ────────────────────────────── */}
        {widgets.accountHealth && accounts.length > 0 && (
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-white text-sm">Account Health</h2>
              {analytics.statusCounts.shadowbanned + analytics.statusCounts.suspended > 0 && (
                <div className="flex items-center gap-1.5 text-xs text-yellow-400">
                  <AlertTriangle size={12} />
                  {analytics.statusCounts.shadowbanned + analytics.statusCounts.suspended} need attention
                </div>
              )}
            </div>
            <div className="grid grid-cols-4 gap-3 mb-4">
              {[
                { label: 'Active',       value: analytics.statusCounts.active,       color: 'text-green-400',  bg: 'bg-green-500/10',  bar: 'bg-green-500' },
                { label: 'Shadowbanned', value: analytics.statusCounts.shadowbanned, color: 'text-yellow-400', bg: 'bg-yellow-500/10', bar: 'bg-yellow-500' },
                { label: 'Suspended',   value: analytics.statusCounts.suspended,    color: 'text-red-400',    bg: 'bg-red-500/10',    bar: 'bg-red-500' },
                { label: 'Inactive',    value: analytics.statusCounts.inactive,     color: 'text-gray-500',   bg: 'bg-gray-500/10',   bar: 'bg-gray-500' },
              ].map(item => (
                <div key={item.label} className={`${item.bg} rounded-xl p-3`}>
                  <p className={`text-2xl font-bold ${item.color}`}>{item.value}</p>
                  <p className="text-gray-500 text-xs mt-1">{item.label}</p>
                  <div className="mt-2 h-1 bg-black/20 rounded-full overflow-hidden">
                    <div className={`h-full ${item.bar} rounded-full`} style={{ width: `${accounts.length > 0 ? Math.round((item.value / accounts.length) * 100) : 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
            {analytics.needsAttention.length > 0 && (
              <div className="bg-orange-500/10 border border-orange-500/20 rounded-xl px-4 py-3">
                <div className="flex items-center gap-2 mb-2">
                  <Flame size={13} className="text-orange-400" />
                  <span className="text-orange-300 text-xs font-semibold">{analytics.needsAttention.length} active account{analytics.needsAttention.length !== 1 ? 's' : ''} haven&apos;t posted in 24h</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {analytics.needsAttention.slice(0, 6).map(a => (
                    <span key={a.id} className="text-[11px] px-2 py-0.5 rounded-full bg-orange-500/10 border border-orange-500/20 text-orange-400">
                      {a.handle}
                    </span>
                  ))}
                  {analytics.needsAttention.length > 6 && (
                    <span className="text-[11px] text-orange-500">+{analytics.needsAttention.length - 6} more</span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Content & Tools (widget toggle, off by default) ───────────── */}
        {widgets.contentTools && (analytics.contentData.length > 0 || analytics.appData.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {analytics.contentData.length > 0 && (
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
                <h2 className="font-semibold text-white text-sm mb-4">Content Type</h2>
                <div className="flex items-center gap-6">
                  <ResponsiveContainer width={100} height={100}>
                    <PieChart>
                      <Pie data={analytics.contentData} cx="50%" cy="50%" innerRadius={25} outerRadius={45} dataKey="value" stroke="none">
                        {analytics.contentData.map((_, i) => <Cell key={i} fill={CONTENT_COLORS[i % CONTENT_COLORS.length]} />)}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="space-y-1.5">
                    {analytics.contentData.map((d, i) => (
                      <div key={d.name} className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: CONTENT_COLORS[i % CONTENT_COLORS.length] }} />
                        <span className="text-gray-400 text-xs capitalize">{d.name}</span>
                        <span className="text-gray-500 text-xs ml-auto">{d.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {analytics.appData.length > 0 && (
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
                <h2 className="font-semibold text-white text-sm mb-4">App Used</h2>
                <div className="space-y-2">
                  {analytics.appData.slice(0, 5).map(([app, count], i) => (
                    <div key={app} className="flex items-center gap-3">
                      <div className="w-5 h-5 rounded bg-white/5 flex items-center justify-center text-gray-500 text-[10px] font-bold shrink-0">{i + 1}</div>
                      <span className="text-gray-300 text-xs capitalize flex-1">{app}</span>
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-1.5 bg-white/5 rounded-full overflow-hidden">
                          <div className="h-full bg-purple-500/60 rounded-full" style={{ width: `${Math.round((count / accounts.length) * 100)}%` }} />
                        </div>
                        <span className="text-gray-500 text-xs w-5 text-right">{count}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Main Grid — Social Accounts + Team (top) ─────────────────── */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">

          {/* Accounts Table */}
          <div className="col-span-2 bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#1a1d2e]">
              <h2 className="font-semibold text-white">Social Accounts</h2>
              <a href="/accounts" className="flex items-center gap-1 text-purple-400 text-sm hover:text-purple-300 transition-colors">
                View all <ArrowUpRight size={14} />
              </a>
            </div>

            {/* Platform filter tabs */}
            <div className="flex items-center gap-1 px-4 py-2.5 border-b border-[#1a1d2e] overflow-x-auto">
              <button
                onClick={() => setTablePlatform('all')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${tablePlatform === 'all' ? 'bg-purple-600 text-white' : 'text-gray-500 hover:text-white'}`}>
                All ({accounts.length})
              </button>
              {availablePlatforms.map(p => {
                const count = accounts.filter(a => a.platform === p).length
                return (
                  <button key={p} onClick={() => setTablePlatform(p)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${tablePlatform === p ? 'bg-purple-600 text-white' : 'text-gray-500 hover:text-white'}`}>
                    {(platformMap[p] || { label: p }).label} ({count})
                  </button>
                )
              })}
              {/* Model filter */}
              {modelOptions.length > 0 && (
                <div className="ml-auto flex items-center gap-1 shrink-0">
                  <span className="text-gray-600 text-xs mr-1">Model:</span>
                  <button onClick={() => setTableModel('all')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${tableModel === 'all' ? 'bg-purple-600/80 text-white' : 'text-gray-500 hover:text-white'}`}>
                    All
                  </button>
                  {modelOptions.map(m => (
                    <button key={m.id} onClick={() => setTableModel(tableModel === m.id ? 'all' : m.id)}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${tableModel === m.id ? 'bg-purple-600/80 text-white' : 'text-gray-500 hover:text-white'}`}>
                      {m.photo_url && <img src={m.photo_url} alt={m.name} className="w-3.5 h-3.5 rounded-full object-cover" />}
                      {m.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Agency filter row */}
            {agencyOptions.length > 0 && (
              <div className="flex items-center gap-1 px-4 py-2 border-b border-[#1a1d2e] overflow-x-auto">
                <span className="text-gray-600 text-xs mr-1 shrink-0">Agency:</span>
                <button onClick={() => setTableAgency('all')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${tableAgency === 'all' ? 'bg-indigo-600 text-white' : 'text-gray-500 hover:text-white'}`}>
                  All
                </button>
                {agencyOptions.map(ta => (
                  <button key={ta.id} onClick={() => setTableAgency(tableAgency === ta.id ? 'all' : ta.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${tableAgency === ta.id ? 'bg-indigo-600 text-white' : 'text-gray-500 hover:text-white'}`}>
                    {ta.name}
                  </button>
                ))}
                <button onClick={() => setTableAgency(tableAgency === 'none' ? 'all' : 'none')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${tableAgency === 'none' ? 'bg-indigo-600 text-white' : 'text-gray-500 hover:text-white'}`}>
                  No Agency
                </button>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#1a1d2e]">
                    {['Platform','Handle','Links','Model','Status','Followers','Content'].map((h, i) => (
                      <th key={h} className={`text-gray-500 font-medium text-xs uppercase tracking-wide px-4 py-3 whitespace-nowrap ${i === 5 ? 'text-right' : 'text-left'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    [1,2,3,4].map(i => <SkeletonRow key={i} cols={7} />)
                  ) : tableAccounts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-12 text-center text-gray-600">
                        {accounts.length === 0
                          ? <><a href="/accounts" className="text-purple-400 hover:text-purple-300">Add your first account →</a></>
                          : `No ${(platformMap[tablePlatform] || { label: tablePlatform }).label} accounts.`}
                      </td>
                    </tr>
                  ) : tableAccounts.slice(0, 12).map(acc => (
                    <tr key={acc.id} className="border-b border-[#1a1d2e] last:border-0 hover:bg-white/[0.02] transition-colors">
                      <td className="px-4 py-3">
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${(platformMap[acc.platform] || platformMap.instagram).cls}`}>
                          {(platformMap[acc.platform] || { label: acc.platform }).label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-white font-medium">{acc.handle}</td>
                      {/* Links column */}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {acc.linktree_url && (
                            <a href={acc.linktree_url} target="_blank" rel="noopener noreferrer" title={`Linktree: ${acc.linktree_url}`}
                              className="w-5 h-5 rounded-md bg-green-500/15 flex items-center justify-center text-green-400 hover:bg-green-500/30 transition-colors text-[9px] font-bold">L</a>
                          )}
                          {acc.bio_link_url && (
                            <a href={acc.bio_link_url} target="_blank" rel="noopener noreferrer" title={`Bio link: ${acc.bio_link_url}`}
                              className="w-5 h-5 rounded-md bg-blue-500/15 flex items-center justify-center text-blue-400 hover:bg-blue-500/30 transition-colors text-[9px] font-bold">B</a>
                          )}
                          {acc.onlyfans_url && (
                            <a href={acc.onlyfans_url} target="_blank" rel="noopener noreferrer" title={`OnlyFans: ${acc.onlyfans_url}`}
                              className="w-5 h-5 rounded-md bg-blue-500/15 flex items-center justify-center text-blue-400 hover:bg-blue-500/30 transition-colors text-[9px] font-bold">OF</a>
                          )}
                          {acc.fansly_url && (
                            <a href={acc.fansly_url} target="_blank" rel="noopener noreferrer" title={`Fansly: ${acc.fansly_url}`}
                              className="w-5 h-5 rounded-md bg-purple-500/15 flex items-center justify-center text-purple-400 hover:bg-purple-500/30 transition-colors text-[9px] font-bold">F</a>
                          )}
                          {!acc.linktree_url && !acc.bio_link_url && !acc.onlyfans_url && !acc.fansly_url && (
                            <span className="text-gray-700 text-xs">—</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {acc.model ? (
                          <a href={`/models/${acc.model.id}`}
                            className="flex items-center gap-1.5 text-purple-400 hover:text-purple-300 text-xs font-medium transition-colors w-fit">
                            {acc.model.photo_url
                              ? <img src={acc.model.photo_url} alt={acc.model.name} className="w-4 h-4 rounded-full object-cover" />
                              : <span className="w-4 h-4 rounded-full bg-purple-700/30 text-purple-400 flex items-center justify-center text-[9px] font-bold">{acc.model.name[0]}</span>
                            }
                            {acc.model.name}
                          </a>
                        ) : <span className="text-gray-600 text-xs">—</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full capitalize ${statusMap[acc.status] || statusMap.inactive}`}>{acc.status}</span>
                      </td>
                      <td className="px-4 py-3 text-right text-gray-300">{acc.followers || '—'}</td>
                      <td className="px-4 py-3">
                        {(acc.linktree_url || acc.bio_link_url) ? (
                          <a href={(acc.linktree_url || acc.bio_link_url)!} target="_blank" rel="noopener noreferrer"
                            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-green-500/10 border border-green-500/20 text-green-400 hover:bg-green-500/20 text-xs font-medium transition-colors w-fit max-w-[160px]">
                            <ExternalLink size={10} className="shrink-0" />
                            <span className="truncate">{(acc.linktree_url || acc.bio_link_url)!.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>
                          </a>
                        ) : (
                          <span className="text-gray-700 text-xs">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Column */}
          <div className="space-y-4">

            {/* Active Shifts */}
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#1a1d2e]">
                <div>
                  <h2 className="font-semibold text-white text-sm">Active Shifts</h2>
                  {activeShifts.length > 0 && (
                    <p className="text-gray-600 text-xs mt-0.5">{onlineCount} team member{onlineCount !== 1 ? 's' : ''} online</p>
                  )}
                </div>
                <a href="/shifts" className="text-purple-400 text-xs hover:text-purple-300">View all</a>
              </div>
              <div className="p-2 space-y-0.5">
                {loading ? (
                  [1,2].map(i => (
                    <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                      <div className="w-8 h-8 rounded-full bg-white/5 animate-pulse" />
                      <div className="flex-1 space-y-1.5">
                        <div className="h-3 w-24 bg-white/5 rounded animate-pulse" />
                        <div className="h-2.5 w-16 bg-white/5 rounded animate-pulse" />
                      </div>
                    </div>
                  ))
                ) : activeShifts.length === 0 ? (
                  <p className="text-gray-600 text-xs px-3 py-4 text-center">No active shifts right now</p>
                ) : activeShifts.map(s => (
                  <div key={s.id} className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-white/5 transition-colors">
                    <div className="w-8 h-8 rounded-full bg-purple-700/20 text-purple-400 flex items-center justify-center text-xs font-bold shrink-0">
                      {initials(s.employee?.full_name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-xs font-medium truncate">{s.employee?.full_name || 'Unknown'}</p>
                      <p className="text-gray-500 text-xs truncate">{s.account?.handle || '—'}</p>
                    </div>
                    <span className="text-green-400 text-xs font-medium shrink-0">{elapsed(s.started_at)}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Team Status */}
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#1a1d2e]">
                <div>
                  <h2 className="font-semibold text-white text-sm">Team</h2>
                  <p className="text-gray-600 text-xs mt-0.5">{onlineCount} of {team.length} online</p>
                </div>
                <a href="/employees" className="text-purple-400 text-xs hover:text-purple-300">View all</a>
              </div>
              <div className="p-2 space-y-0.5">
                {loading ? (
                  [1,2,3].map(i => (
                    <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                      <div className="w-8 h-8 rounded-full bg-white/5 animate-pulse" />
                      <div className="flex-1 space-y-1.5">
                        <div className="h-3 w-20 bg-white/5 rounded animate-pulse" />
                        <div className="h-2.5 w-12 bg-white/5 rounded animate-pulse" />
                      </div>
                    </div>
                  ))
                ) : team.length === 0 ? (
                  <p className="text-gray-600 text-xs px-3 py-4 text-center">No team members yet</p>
                ) : team.slice(0, 6).map(m => (
                  <div key={m.id} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-white/5 transition-colors">
                    <div className="relative shrink-0">
                      <div className="w-8 h-8 rounded-full bg-[#1a1d2e] text-gray-400 flex items-center justify-center text-xs font-bold">
                        {initials(m.full_name)}
                      </div>
                      <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#0f1117] ${m.online ? 'bg-green-400' : 'bg-gray-600'}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-xs font-medium truncate">{m.full_name || 'Unknown'}</p>
                      <p className="text-gray-500 text-xs capitalize">{m.role}</p>
                    </div>
                    <span className={`text-xs shrink-0 ${m.online ? 'text-green-400' : 'text-gray-600'}`}>
                      {m.online ? 'Online' : m.last_seen ? new Date(m.last_seen).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Offline'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

          </div>
        </div>

        {/* ── Optional widgets row ──────────────────────────────────────── */}
        {(widgets.topAccount || widgets.bestPost || widgets.weeklyViews) && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

            {/* Top Account */}
            {widgets.topAccount && (
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-semibold text-white text-sm">Top Account</h2>
                  <Trophy size={14} className="text-yellow-500" />
                </div>
                {loading ? (
                  <div className="space-y-2">
                    <div className="h-4 w-28 bg-white/5 rounded animate-pulse" />
                    <div className="h-3 w-20 bg-white/5 rounded animate-pulse" />
                  </div>
                ) : analytics.topAccount ? (
                  <div>
                    <p className="text-white font-semibold text-base">{analytics.topAccount.handle}</p>
                    <p className="text-gray-500 text-xs mt-0.5 capitalize">{analytics.topAccount.platform}</p>
                    <div className="mt-3 flex items-center gap-2">
                      <Eye size={12} className="text-gray-500" />
                      <span className="text-gray-300 text-xs">{fmt(analytics.topAccount.most_viewed_post_views || 0)} views on top post</span>
                    </div>
                    {analytics.topAccount.most_viewed_post_url && (
                      <a href={analytics.topAccount.most_viewed_post_url} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-1 text-purple-400 text-xs mt-2 hover:text-purple-300">
                        View post <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="text-gray-600 text-xs">No post view data yet</p>
                )}
              </div>
            )}

            {/* Best Post */}
            {widgets.bestPost && (
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-semibold text-white text-sm">Best Post This Week</h2>
                  <Star size={14} className="text-purple-400" />
                </div>
                {loading ? (
                  <div className="space-y-2">
                    <div className="h-4 w-32 bg-white/5 rounded animate-pulse" />
                    <div className="h-3 w-24 bg-white/5 rounded animate-pulse" />
                  </div>
                ) : analytics.bestPost ? (
                  <div>
                    <p className="text-white font-semibold text-base line-clamp-2 text-sm leading-snug">
                      {analytics.bestPost.most_viewed_post_title || analytics.bestPost.handle}
                    </p>
                    <p className="text-gray-500 text-xs mt-1">{analytics.bestPost.handle} · {analytics.bestPost.platform}</p>
                    <div className="mt-3 flex items-center gap-2">
                      <Eye size={12} className="text-gray-500" />
                      <span className="text-gray-300 text-xs">{fmt(analytics.bestPost.most_viewed_post_views || 0)} views</span>
                    </div>
                    {analytics.bestPost.most_viewed_post_url && (
                      <a href={analytics.bestPost.most_viewed_post_url} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-1 text-purple-400 text-xs mt-2 hover:text-purple-300">
                        Open post <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="text-gray-600 text-xs">No post data yet</p>
                )}
              </div>
            )}

            {/* Weekly Views */}
            {widgets.weeklyViews && (
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-semibold text-white text-sm">Weekly Views</h2>
                  <Activity size={14} className="text-blue-400" />
                </div>
                {loading ? (
                  <div className="h-5 w-20 bg-white/5 rounded animate-pulse" />
                ) : (
                  <>
                    <p className="text-white font-bold text-xl">{fmt(analytics.totalWeeklyViews)}</p>
                    <p className="text-gray-500 text-xs mt-0.5">across {analytics.topByWeekly.length} active accounts</p>
                    <div className="mt-3 space-y-1.5">
                      {analytics.topByWeekly.slice(0, 4).map(a => (
                        <div key={a.id} className="flex items-center gap-2">
                          <span className="text-gray-500 text-xs w-24 truncate">{a.handle}</span>
                          <div className="flex-1 h-1 bg-white/5 rounded-full overflow-hidden">
                            <div className="h-full bg-blue-500/60 rounded-full" style={{ width: `${Math.round(((a.weekly_views || 0) / (analytics.totalWeeklyViews || 1)) * 100)}%` }} />
                          </div>
                          <span className="text-gray-500 text-xs shrink-0">{fmt(a.weekly_views || 0)}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

          </div>
        )}

        {/* ── Growth & Consistency Overview (bottom) ───────────────────── */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

          {/* 7-Day Follower Movement */}
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-white text-sm">7-Day Growth</h2>
              <TrendingUp size={14} className={analytics.total7dGrowth >= 0 ? 'text-green-400' : 'text-red-400'} />
            </div>
            {loading ? (
              <div className="space-y-2">{[1,2,3].map(i => <div key={i} className="h-3 bg-white/5 rounded animate-pulse" />)}</div>
            ) : analytics.topGrowing.length === 0 ? (
              <p className="text-gray-600 text-xs">No growth data yet — add 7d growth values in Accounts.</p>
            ) : (
              <>
                <div className="mb-3">
                  <p className={`text-2xl font-bold ${analytics.total7dGrowth >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                    {analytics.total7dGrowth >= 0 ? '+' : ''}{fmt(analytics.total7dGrowth)}
                  </p>
                  <p className="text-gray-500 text-xs mt-0.5">total across {analytics.topGrowing.length} accounts</p>
                </div>
                <div className="space-y-1.5">
                  {analytics.topGrowing.slice(0, 4).map(a => {
                    const g = analytics.parseGrowth(a.growth_7d)
                    const maxG = analytics.parseGrowth(analytics.topGrowing[0]?.growth_7d || '1')
                    return (
                      <div key={a.id} className="flex items-center gap-2">
                        <span className="text-gray-500 text-xs w-24 truncate">{a.handle}</span>
                        <div className="flex-1 h-1.5 bg-white/5 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full ${g >= 0 ? 'bg-green-500/60' : 'bg-red-500/60'}`}
                            style={{ width: `${maxG > 0 ? Math.round((Math.abs(g) / Math.abs(maxG)) * 100) : 0}%` }} />
                        </div>
                        <span className={`text-xs shrink-0 font-medium ${g >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {g >= 0 ? '+' : ''}{a.growth_7d}
                        </span>
                      </div>
                    )
                  })}
                </div>
                {analytics.topDeclining.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-[#1a1d2e]">
                    <p className="text-[11px] text-gray-600 uppercase tracking-widest mb-1.5">Declining</p>
                    {analytics.topDeclining.map(a => (
                      <div key={a.id} className="flex items-center justify-between py-0.5">
                        <span className="text-gray-500 text-xs truncate max-w-[120px]">{a.handle}</span>
                        <span className="text-red-400 text-xs font-medium">{a.growth_7d}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Posting Consistency */}
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-white text-sm">Posting Today</h2>
              <FileText size={14} className="text-purple-400" />
            </div>
            {loading ? (
              <div className="space-y-2">{[1,2].map(i => <div key={i} className="h-4 bg-white/5 rounded animate-pulse" />)}</div>
            ) : (
              <>
                <div className="flex items-end gap-2 mb-2">
                  <p className="text-3xl font-bold text-white">{accountsPostedToday}</p>
                  <p className="text-gray-500 text-sm mb-1">/ {accounts.length} accounts</p>
                </div>
                {/* Progress ring-style bar */}
                <div className="h-2 bg-white/5 rounded-full overflow-hidden mb-3">
                  <div
                    className="h-full bg-purple-500 rounded-full transition-all"
                    style={{ width: `${accounts.length > 0 ? Math.round((accountsPostedToday / accounts.length) * 100) : 0}%` }}
                  />
                </div>
                <p className="text-gray-500 text-xs">
                  {accounts.length > 0 ? Math.round((accountsPostedToday / accounts.length) * 100) : 0}% consistency rate today
                </p>
                {analytics.needsAttention.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-[#1a1d2e]">
                    <p className="text-[11px] text-gray-600 uppercase tracking-widest mb-1.5">Not posted yet (active)</p>
                    <div className="space-y-1">
                      {analytics.needsAttention.slice(0, 4).map(a => (
                        <div key={a.id} className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-orange-400 shrink-0" />
                          <span className="text-gray-400 text-xs truncate">{a.handle}</span>
                          <span className={`text-[10px] ml-auto px-1.5 py-0.5 rounded-full ${(platformMap[a.platform] || platformMap.instagram).cls}`}>
                            {(platformMap[a.platform] || { label: a.platform }).label}
                          </span>
                        </div>
                      ))}
                      {analytics.needsAttention.length > 4 && (
                        <p className="text-gray-600 text-xs">+{analytics.needsAttention.length - 4} more</p>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Top Chatter + Leaderboard teaser */}
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-white text-sm">Top Chatter</h2>
              <Trophy size={14} className="text-yellow-500" />
            </div>
            {loading ? (
              <div className="space-y-2">{[1,2].map(i => <div key={i} className="h-4 bg-white/5 rounded animate-pulse" />)}</div>
            ) : topChatter ? (
              <>
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-full bg-yellow-500/20 text-yellow-400 flex items-center justify-center font-bold text-sm shrink-0">
                    {initials(topChatter.name)}
                  </div>
                  <div>
                    <p className="text-white font-semibold text-sm">{topChatter.name || 'Unknown'}</p>
                    <p className="text-gray-500 text-xs">{topChatter.shifts} shifts this week</p>
                  </div>
                </div>
                {/* Score bar */}
                <div className="bg-[#0a0c12] rounded-xl p-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-gray-500 text-xs">Performance score</span>
                    <span className="text-yellow-400 text-xs font-bold">{topChatter.score}/100</span>
                  </div>
                  <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                    <div className="h-full bg-yellow-500/70 rounded-full" style={{ width: `${topChatter.score}%` }} />
                  </div>
                </div>
                <a href="/leaderboard" className="flex items-center gap-1 text-purple-400 text-xs mt-3 hover:text-purple-300 transition-colors">
                  Full leaderboard <ArrowUpRight size={11} />
                </a>
              </>
            ) : (
              <>
                <p className="text-gray-600 text-xs">No shift data this week.</p>
                <a href="/shifts" className="flex items-center gap-1 text-purple-400 text-xs mt-3 hover:text-purple-300 transition-colors">
                  Manage shifts <ArrowUpRight size={11} />
                </a>
              </>
            )}
          </div>

        </div>

      </main>
    
  )
}
