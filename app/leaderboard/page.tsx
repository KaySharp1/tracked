'use client'

import { useEffect, useState, useMemo, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import {
  Trophy, TrendingUp, Eye, Heart, Star, Filter,
  Download, RefreshCw,
} from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────

type Range = 'week' | 'month' | 'all'
type SortKey = 'score' | 'posts' | 'views' | 'likes' | 'rating'

interface SocialAccount {
  id: string
  handle: string
  platform: string
  agency_id: string
}

interface VaultItem {
  id: string
  account_id: string | null
  platform: string
  view_count: number | null
  like_count: number | null
  performance_rating: number | null
  created_at: string
}

interface LeaderboardEntry {
  account: SocialAccount
  posts: number
  totalViews: number
  totalLikes: number
  avgViews: number
  avgLikes: number
  avgRating: number
  score: number
}

// ─── Constants ────────────────────────────────────────────────────────────────

const RANGE_LABELS: Record<Range, string> = {
  week:  'This Week',
  month: 'This Month',
  all:   'All Time',
}

const SORT_LABELS: Record<SortKey, string> = {
  score:  'Score',
  posts:  'Posts',
  views:  'Views',
  likes:  'Likes',
  rating: 'Rating',
}

const PLATFORM_COLORS: Record<string, string> = {
  instagram: 'text-pink-400   bg-pink-500/10   border-pink-500/20',
  tiktok:    'text-cyan-400   bg-cyan-500/10   border-cyan-500/20',
  twitter:   'text-sky-400    bg-sky-500/10    border-sky-500/20',
  youtube:   'text-red-400    bg-red-500/10    border-red-500/20',
  reddit:    'text-orange-400 bg-orange-500/10 border-orange-500/20',
  threads:   'text-gray-300   bg-gray-500/10   border-gray-500/20',
  other:     'text-gray-400   bg-gray-500/10   border-gray-500/20',
}

const PLATFORM_ICONS: Record<string, string> = {
  instagram: '📸', tiktok: '🎵', twitter: '𝕏',
  youtube: '▶️', reddit: '🟠', threads: '🧵', other: '🌐',
}

const MEDALS = ['🥇', '🥈', '🥉']

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}

function StarRow({ value }: { value: number }) {
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map(n => (
        <Star key={n} size={11}
          className={n <= Math.round(value) ? 'text-yellow-400 fill-yellow-400' : 'text-gray-700'} />
      ))}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function LeaderboardPage() {
  const router  = useRouter()
  const [loading,   setLoading]   = useState(true)
  const [accounts,  setAccounts]  = useState<SocialAccount[]>([])
  const [items,     setItems]     = useState<VaultItem[]>([])
  const [range,     setRange]     = useState<Range>('month')
  const [sortKey,   setSortKey]   = useState<SortKey>('score')
  const [platform,  setPlatform]  = useState<string>('all')
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    setRefreshing(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { router.push('/login'); return }

    const { data: prof } = await supabase
      .from('profiles').select('agency_id').eq('id', user.id).single()
    if (!prof?.agency_id) { setLoading(false); setRefreshing(false); return }
    const aid = prof.agency_id

    // Time boundary
    let since: string | null = null
    if (range === 'week') {
      const d = new Date(); d.setDate(d.getDate() - 7); since = d.toISOString()
    } else if (range === 'month') {
      const n = new Date(); since = new Date(n.getFullYear(), n.getMonth(), 1).toISOString()
    }

    let vaultQ = supabase
      .from('content_vault')
      .select('id, account_id, platform, view_count, like_count, performance_rating, created_at')
      .eq('agency_id', aid)
      .not('account_id', 'is', null)
    if (since) vaultQ = vaultQ.gte('created_at', since)

    const [accsRes, vaultRes] = await Promise.all([
      supabase.from('social_accounts').select('id, handle, platform, agency_id').eq('agency_id', aid).order('handle'),
      vaultQ,
    ])

    setAccounts((accsRes.data as SocialAccount[]) || [])
    setItems((vaultRes.data as VaultItem[]) || [])
    setLoading(false); setRefreshing(false)
  }, [range, router])

  useEffect(() => { load() }, [load])

  const leaderboard = useMemo((): LeaderboardEntry[] => {
    const filtered = platform === 'all'
      ? accounts
      : accounts.filter(a => a.platform === platform)

    const entries: LeaderboardEntry[] = filtered.map(acc => {
      const accItems = items.filter(i => i.account_id === acc.id)
      const posts = accItems.length
      if (posts === 0) return null

      const totalViews  = accItems.reduce((s, i) => s + (i.view_count  || 0), 0)
      const totalLikes  = accItems.reduce((s, i) => s + (i.like_count  || 0), 0)
      const ratedItems  = accItems.filter(i => i.performance_rating !== null)
      const avgRating   = ratedItems.length > 0
        ? ratedItems.reduce((s, i) => s + (i.performance_rating || 0), 0) / ratedItems.length
        : 0
      const avgViews    = posts > 0 ? totalViews / posts : 0
      const avgLikes    = posts > 0 ? totalLikes / posts : 0

      // Composite score: normalize later
      const rawScore = posts * 10 + avgViews * 0.001 + avgLikes * 0.01 + avgRating * 5
      return { account: acc, posts, totalViews, totalLikes, avgViews, avgLikes, avgRating, score: rawScore }
    }).filter(Boolean) as LeaderboardEntry[]

    if (entries.length === 0) return []

    // Normalize score to 0–100
    const maxScore = Math.max(...entries.map(e => e.score), 1)
    const normalized = entries.map(e => ({ ...e, score: Math.min(100, Math.round((e.score / maxScore) * 100)) }))

    return normalized.sort((a, b) => {
      if (sortKey === 'posts')  return b.posts - a.posts
      if (sortKey === 'views')  return b.totalViews - a.totalViews
      if (sortKey === 'likes')  return b.totalLikes - a.totalLikes
      if (sortKey === 'rating') return b.avgRating - a.avgRating
      return b.score - a.score
    })
  }, [accounts, items, platform, sortKey])

  const platforms = useMemo(() => {
    const seen = new Set(accounts.map(a => a.platform))
    return ['all', ...Array.from(seen)]
  }, [accounts])

  const exportCSV = () => {
    const headers = ['Rank', 'Handle', 'Platform', 'Posts', 'Total Views', 'Total Likes', 'Avg Rating', 'Score']
    const rows = leaderboard.map((e, i) => [
      i + 1, `@${e.account.handle}`, e.account.platform,
      e.posts, e.totalViews, e.totalLikes, e.avgRating.toFixed(1), e.score,
    ])
    const csv = [headers, ...rows].map(r => r.join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `content-leaderboard-${range}.csv`; a.click()
    URL.revokeObjectURL(a.href)
  }

  // Summary stats
  const totalPosts  = leaderboard.reduce((s, e) => s + e.posts, 0)
  const totalViews  = leaderboard.reduce((s, e) => s + e.totalViews, 0)
  const totalLikes  = leaderboard.reduce((s, e) => s + e.totalLikes, 0)
  const topAccount  = leaderboard[0]

  return (
    
      <main className="p-4 md:p-6 space-y-5">

        {/* Header */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-white flex items-center gap-2">
              <Trophy size={22} className="text-yellow-400" /> Content Leaderboard
            </h1>
            <p className="text-gray-500 text-sm mt-0.5">Ranked by posting activity and performance metrics</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => load()} disabled={refreshing}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white hover:border-gray-600 text-sm transition-colors disabled:opacity-40">
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            </button>
            <button onClick={exportCSV}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white text-sm transition-colors">
              <Download size={14} /> Export
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-3 flex-wrap">
          {/* Range */}
          <div className="flex bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-0.5 gap-0.5">
            {(Object.entries(RANGE_LABELS) as [Range, string][]).map(([r, label]) => (
              <button key={r} onClick={() => setRange(r)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${range === r ? 'bg-purple-600 text-white' : 'text-gray-400 hover:text-white'}`}>
                {label}
              </button>
            ))}
          </div>

          {/* Sort */}
          <div className="flex items-center gap-1.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl px-3 py-1.5">
            <Filter size={12} className="text-gray-500" />
            <select value={sortKey} onChange={e => setSortKey(e.target.value as SortKey)}
              className="bg-transparent text-xs text-gray-300 focus:outline-none cursor-pointer">
              {(Object.entries(SORT_LABELS) as [SortKey, string][]).map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </select>
          </div>

          {/* Platform */}
          {platforms.length > 2 && (
            <div className="flex bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-0.5 gap-0.5">
              {platforms.map(p => (
                <button key={p} onClick={() => setPlatform(p)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-all ${platform === p ? 'bg-purple-600 text-white' : 'text-gray-400 hover:text-white'}`}>
                  {p === 'all' ? 'All' : `${PLATFORM_ICONS[p] || ''} ${p}`}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Summary cards */}
        {!loading && leaderboard.length > 0 && (
          <div className="grid grid-cols-4 gap-4">
            {[
              { label: 'Accounts Ranked', value: leaderboard.length.toString(), icon: <Trophy size={16} className="text-yellow-400" />, color: 'bg-yellow-500/10' },
              { label: 'Total Posts',     value: fmt(totalPosts),  icon: <TrendingUp size={16} className="text-purple-400" />, color: 'bg-purple-500/10' },
              { label: 'Total Views',     value: fmt(totalViews),  icon: <Eye size={16} className="text-blue-400" />,    color: 'bg-blue-500/10' },
              { label: 'Total Likes',     value: fmt(totalLikes),  icon: <Heart size={16} className="text-pink-400" />,  color: 'bg-pink-500/10' },
            ].map(({ label, value, icon, color }) => (
              <div key={label} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-4 flex items-center gap-3">
                <div className={`w-9 h-9 rounded-xl ${color} flex items-center justify-center shrink-0`}>{icon}</div>
                <div>
                  <p className="text-white text-lg font-bold leading-none">{value}</p>
                  <p className="text-gray-500 text-xs mt-0.5">{label}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Top 3 podium */}
        {!loading && leaderboard.length >= 3 && (
          <div className="grid grid-cols-3 gap-4">
            {[leaderboard[1], leaderboard[0], leaderboard[2]].map((entry, podiumIdx) => {
              const rank = podiumIdx === 0 ? 1 : podiumIdx === 1 ? 0 : 2
              const realRank = rank + 1
              const heights = ['h-24', 'h-32', 'h-20']
              const borderColors = ['border-gray-400/30', 'border-yellow-500/40', 'border-orange-400/30']
              return (
                <div key={entry.account.id}
                  className={`bg-[#0f1117] border ${borderColors[podiumIdx]} rounded-xl p-5 flex flex-col items-center text-center gap-2 ${podiumIdx === 1 ? 'ring-1 ring-yellow-500/20' : ''}`}>
                  <div className="text-2xl">{MEDALS[rank]}</div>
                  <div className={`text-xs px-2 py-0.5 rounded-full border font-medium ${PLATFORM_COLORS[entry.account.platform] || PLATFORM_COLORS.other}`}>
                    {PLATFORM_ICONS[entry.account.platform]} {entry.account.platform}
                  </div>
                  <p className="text-white font-bold text-sm">@{entry.account.handle}</p>
                  <div className="flex items-center gap-3 text-xs text-gray-400">
                    <span className="flex items-center gap-1"><TrendingUp size={11} />{entry.posts} posts</span>
                    <span className="flex items-center gap-1"><Eye size={11} />{fmt(entry.totalViews)}</span>
                  </div>
                  <div className="w-full bg-[#1a1d2e] rounded-full h-1.5 mt-1">
                    <div className="h-full rounded-full bg-gradient-to-r from-purple-500 to-purple-400" style={{ width: `${entry.score}%` }} />
                  </div>
                  <span className="text-xs text-purple-400 font-semibold">{entry.score} pts</span>
                </div>
              )
            })}
          </div>
        )}

        {/* Full table */}
        <section className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1a1d2e]">
            <h2 className="font-semibold text-white text-sm">Full Rankings</h2>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4, 5].map(i => (
                <div key={i} className="h-14 bg-white/5 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : leaderboard.length === 0 ? (
            <div className="p-12 text-center">
              <Trophy size={40} className="text-gray-700 mx-auto mb-3" />
              <p className="text-gray-400 font-medium">No content data yet</p>
              <p className="text-gray-600 text-sm mt-1">
                Add posts to the <a href="/vault" className="text-purple-400 hover:text-purple-300">Content Vault</a> with account tags to see rankings.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#1a1d2e]">
              {/* Column headers */}
              <div className="px-6 py-2.5 grid grid-cols-[2rem_1fr_5rem_6rem_6rem_5rem_5rem_4rem] gap-4 text-xs text-gray-600 uppercase tracking-wider font-semibold">
                <span>#</span>
                <span>Account</span>
                <span className="text-right">Posts</span>
                <span className="text-right">Total Views</span>
                <span className="text-right">Total Likes</span>
                <span className="text-right">Avg Views</span>
                <span className="text-right">Rating</span>
                <span className="text-right">Score</span>
              </div>

              {leaderboard.map((entry, idx) => (
                <div key={entry.account.id}
                  className="px-6 py-4 grid grid-cols-[2rem_1fr_5rem_6rem_6rem_5rem_5rem_4rem] gap-4 items-center hover:bg-white/[0.02] transition-colors">
                  {/* Rank */}
                  <div className="text-sm font-bold">
                    {idx < 3
                      ? <span>{MEDALS[idx]}</span>
                      : <span className="text-gray-500">#{idx + 1}</span>}
                  </div>

                  {/* Account */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm shrink-0 border ${PLATFORM_COLORS[entry.account.platform] || PLATFORM_COLORS.other}`}>
                      {PLATFORM_ICONS[entry.account.platform] || '🌐'}
                    </div>
                    <div className="min-w-0">
                      <p className="text-white text-sm font-medium truncate">@{entry.account.handle}</p>
                      <p className="text-gray-600 text-xs capitalize">{entry.account.platform}</p>
                    </div>
                  </div>

                  {/* Posts */}
                  <div className="text-right">
                    <span className="text-white text-sm font-semibold">{entry.posts}</span>
                  </div>

                  {/* Total views */}
                  <div className="text-right">
                    <span className="text-white text-sm">{fmt(entry.totalViews)}</span>
                  </div>

                  {/* Total likes */}
                  <div className="text-right">
                    <span className="text-white text-sm">{fmt(entry.totalLikes)}</span>
                  </div>

                  {/* Avg views */}
                  <div className="text-right">
                    <span className="text-gray-300 text-sm">{fmt(entry.avgViews)}</span>
                  </div>

                  {/* Rating */}
                  <div className="flex justify-end">
                    {entry.avgRating > 0
                      ? <StarRow value={entry.avgRating} />
                      : <span className="text-gray-700 text-xs">—</span>}
                  </div>

                  {/* Score bar */}
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-purple-400 text-xs font-bold">{entry.score}</span>
                    <div className="w-full h-1 bg-[#1a1d2e] rounded-full overflow-hidden">
                      <div className="h-full bg-purple-500 rounded-full" style={{ width: `${entry.score}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Footer note */}
        <p className="text-gray-700 text-xs pb-2">
          Score = weighted formula: posts × 10 + avg views / 1K + avg likes / 100 + avg rating × 5, normalised to 100.
          Data sourced from <a href="/vault" className="text-gray-500 hover:text-gray-400">Content Vault</a>.
        </p>

      </main>
    
  )
}
