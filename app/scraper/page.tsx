'use client'

import { useEffect, useState, useMemo, Suspense, useCallback } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
  LineChart, Line, CartesianGrid,
} from 'recharts'
import {
  Search, Zap, AlertTriangle, ExternalLink, Save, ChevronDown,
  Award, MessageSquare, FileText, Clock, Activity, TrendingUp,
  Copy, Check, User, Users, RefreshCw, ExternalLink as Link2,
  Info, Link, Unlink, ShieldCheck, Key, Eye, EyeOff, Play,
  Heart, BarChart2, ChevronRight, CalendarDays, Hash, Download,
} from 'lucide-react'
import { createClient } from '@/lib/supabase'

// ─── Types ────────────────────────────────────────────────────────────────────

interface Account {
  id: string; handle: string; platform: string
  growth_24h: string; growth_7d: string; followers: string
  assigned_to: string | null
  assigned_profile: { id: string; full_name: string | null } | null
  onlyfans_url: string | null
  fansly_url: string | null
  linktree_url: string | null
}

interface Snapshot {
  id: string; account_id: string; created_at: string
  followers: number; following: number; posts: number
  bio: string | null; bio_link: string | null
}

interface SocialScanResult {
  blocked: boolean; error?: string; username?: string; message?: string
  followers?: number; following?: number; posts?: number
  bio?: string; bioLink?: string
  isPrivate?: boolean; isVerified?: boolean
  likes?: number; avatar?: string; fullName?: string
  source?: string; authMethod?: string
  recentPosts?: IgPost[]
  topPosts?: IgPost[]
  topHashtags?: { tag: string; count: number }[]
  engagementRate?: number
  avgLikes?: number
  avgComments?: number
  avgViews?: number
  videos?: TikTokVideo[]
  rateLimited?: boolean
}

interface IgPost {
  id: string; shortcode: string; url: string; thumb: string
  likes: number; comments: number; isVideo: boolean
  videoViews: number; videoUrl?: string; caption: string; timestamp: number
  hashtags?: string[]
}

interface TikTokVideo {
  id: string; description: string; playCount: number; likeCount: number
  commentCount: number; shareCount: number; createTime: number
  cover: string; url: string; videoUrl?: string
}

interface TikTokVideoResult {
  blocked: boolean; error?: string; videos: TikTokVideo[]
  totalViews: number; avgViews: number; videoCount: number
}

interface RedditPost {
  id: string; title: string; subreddit: string
  score: number; upvoteRatio: number; created: number
  url: string; numComments: number
}
interface BioLink { url: string; label: string }
interface RedditData {
  username: string; isSuspended: boolean; isShadowbanned: boolean
  karma: { total: number; post: number; comment: number }
  accountAge: string; accountCreated: number
  bio: string; bioLinks: BioLink[]; icon: string
  posts: RedditPost[]
  total_posts_fetched?: number; pages_fetched?: number
  oldest_post_date?: string; high_volume?: boolean
}

type DateRange  = '24h' | '7d' | '30d' | '90d'
type MainTab    = 'reddit' | 'instagram' | 'tiktok' | 'twitter' | 'youtube' | 'threads'

interface OAuthStatus {
  connected: boolean
  expiresAt: string | null
  updatedAt: string | null
  scopes: string[] | null
}

const RANGE_SECONDS: Record<DateRange, number> = { '24h': 86400, '7d': 604800, '30d': 2592000, '90d': 7776000 }
const RANGE_DAYS:    Record<DateRange, number> = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 }
const DAY_NAMES  = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
const HOUR_LABELS = Array.from({ length: 24 }, (_, h) => h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`)
const SCAN_KEY   = (id: string) => `trackify_scan_${id}`

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}
function timeAgo(unix: number) {
  const d = Math.floor((Date.now() / 1000 - unix) / 86400)
  if (d < 1) return 'today'; if (d < 7) return `${d}d ago`
  if (d < 30) return `${Math.floor(d / 7)}w ago`
  if (d < 365) return `${Math.floor(d / 30)}mo ago`
  return `${Math.floor(d / 365)}y ago`
}
function toDateStr(unix: number) { return new Date(unix * 1000).toDateString() }

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text) } catch {
    const el = document.createElement('textarea')
    el.value = text; el.style.cssText = 'position:fixed;opacity:0;top:0;left:0'
    document.body.appendChild(el); el.focus(); el.select()
    document.execCommand('copy'); document.body.removeChild(el)
  }
}

function saveScanToStorage(id: string, data: RedditData) {
  try { localStorage.setItem(SCAN_KEY(id), JSON.stringify({ ts: Date.now(), data })) } catch {}
}
function loadScanFromStorage(id: string): RedditData | null {
  try { const r = localStorage.getItem(SCAN_KEY(id)); return r ? (JSON.parse(r) as { data: RedditData }).data : null } catch { return null }
}
function getScanAge(id: string): string | null {
  try {
    const r = localStorage.getItem(SCAN_KEY(id)); if (!r) return null
    const mins = Math.floor((Date.now() - (JSON.parse(r) as { ts: number }).ts) / 60000)
    if (mins < 1) return 'just now'; if (mins < 60) return `${mins}m ago`
    const hrs = Math.floor(mins / 60); if (hrs < 24) return `${hrs}h ago`
    return `${Math.floor(hrs / 24)}d ago`
  } catch { return null }
}

// ─── Scan timestamp helpers ───────────────────────────────────────────────────

function tsToAge(ts: number): string {
  const mins = Math.floor((Date.now() - ts) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}
function saveScanTs(key: string) {
  try { localStorage.setItem(key, String(Date.now())) } catch {}
}
function loadScanTs(key: string): string | null {
  try { const v = localStorage.getItem(key); return v ? tsToAge(parseInt(v)) : null } catch { return null }
}

// ─── ScanBar ──────────────────────────────────────────────────────────────────

function ScanBar({ onScan, loading, disabled, handle, scanAge, label = 'Scan Account', onScanDirect, loadingDirect }: {
  onScan: () => void; loading: boolean; disabled: boolean
  handle: string; scanAge: string | null; label?: string
  onScanDirect?: () => void; loadingDirect?: boolean
}) {
  return (
    <div className="bg-[#0f1117] border border-purple-600/20 rounded-xl px-5 py-4 flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-white text-sm font-semibold truncate">
          {handle ? <><span className="text-gray-500 font-normal">@</span>{handle}</> : <span className="text-gray-500">No account selected</span>}
        </p>
        <p className="text-gray-600 text-xs mt-0.5">
          {scanAge ? <>Last scanned: <span className="text-gray-400">{scanAge}</span></> : 'Not scanned yet'}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {onScanDirect && (
          <button onClick={onScanDirect} disabled={loadingDirect || loading || disabled}
            className="flex items-center gap-2 px-4 py-2.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-40 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap">
            {loadingDirect
              ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Scanning…</>
              : <><Zap size={15} />Scraper</>}
          </button>
        )}
        <button onClick={onScan} disabled={loading || (loadingDirect ?? false) || disabled}
          className="flex items-center gap-2 px-5 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap">
          {loading
            ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Scanning…</>
            : <><Zap size={15} />{label}</>}
        </button>
      </div>
    </div>
  )
}

function profileUrl(platform: string, handle: string) {
  if (platform === 'instagram') return `https://www.instagram.com/${handle}/`
  if (platform === 'tiktok')    return `https://www.tiktok.com/@${handle}`
  if (platform === 'reddit')    return `https://www.reddit.com/user/${handle}`
  return '#'
}

// ─── Shared Sub-components ────────────────────────────────────────────────────

function StatCard({ label, value, sub, icon: Icon, iconColor, iconBg }: {
  label: string; value: string; sub?: string; icon: React.ElementType; iconColor: string; iconBg: string
}) {
  return (
    <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-4 flex items-center gap-4">
      <div className={`w-10 h-10 rounded-lg ${iconBg} flex items-center justify-center shrink-0`}>
        <Icon size={17} className={iconColor} />
      </div>
      <div className="min-w-0">
        <p className="text-xl font-bold text-white truncate">{value}</p>
        <p className="text-gray-500 text-xs mt-0.5">{label}</p>
        {sub && <p className="text-gray-600 text-xs">{sub}</p>}
      </div>
    </div>
  )
}

function CopyChip({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-1">
      <button onClick={async () => { await copyText(url); setCopied(true); setTimeout(() => setCopied(false), 2000) }}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-600/10 hover:bg-purple-600/20 border border-purple-600/20 text-purple-300 text-xs transition-colors max-w-[220px]" title={url}>
        {copied ? <Check size={10} className="shrink-0 text-green-400" /> : <Copy size={10} className="shrink-0" />}
        <span className="truncate">{url.replace(/^https?:\/\//, '').slice(0, 45)}</span>
      </button>
      <a href={url} target="_blank" rel="noopener noreferrer" className="text-gray-600 hover:text-gray-400 transition-colors p-0.5"><ExternalLink size={10} /></a>
    </div>
  )
}

// ─── InfoTip ──────────────────────────────────────────────────────────────────

function InfoTip({ text }: { text: string }) {
  const [show, setShow] = useState(false)
  return (
    <span className="relative inline-flex items-center">
      <button
        onMouseEnter={() => setShow(true)}
        onMouseLeave={() => setShow(false)}
        onClick={() => setShow(v => !v)}
        className="text-gray-600 hover:text-gray-400 transition-colors ml-1 align-middle"
        aria-label="Info"
      >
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

// ─── Image proxy helper ───────────────────────────────────────────────────────

const PROXY_HOSTS = ['cdninstagram', 'fbcdn.net', 'instagram.com', 'tiktokcdn', 'tiktok.com', 'p16-sign', 'p19-sign', 'p77-sign', 'twimg.com']
function proxyImg(url?: string | null): string {
  if (!url) return ''
  try {
    const host = new URL(url).hostname
    if (PROXY_HOSTS.some(h => host.includes(h))) return `/api/proxy-image?url=${encodeURIComponent(url)}`
  } catch {}
  return url
}

// ─── Video download helper ────────────────────────────────────────────────────

function triggerDownload(videoUrl: string, filename: string) {
  const a = document.createElement('a')
  a.href = `/api/proxy-video?url=${encodeURIComponent(videoUrl)}&filename=${encodeURIComponent(filename)}`
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

// ─── Social Profile Card ──────────────────────────────────────────────────────

function SocialProfileCard({ result, platform }: {
  result: SocialScanResult
  platform: 'instagram' | 'tiktok'
}) {
  const avatarUrl = proxyImg(result.avatar)
  const displayName = result.fullName || result.username || ''
  const isTT = platform === 'tiktok'
  const accentClass = isTT ? 'text-cyan-400' : 'text-pink-400'
  const borderAccent = isTT ? 'border-cyan-500/20' : 'border-pink-500/20'

  return (
    <div className={`bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5`}>
      <div className="flex items-start gap-4">
        {/* Avatar */}
        {avatarUrl ? (
          <img src={avatarUrl} alt={displayName}
            className={`w-16 h-16 rounded-full object-cover border-2 ${borderAccent} shrink-0`}
            onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
        ) : (
          <div className={`w-16 h-16 rounded-full ${isTT ? 'bg-cyan-500/10 text-cyan-400' : 'bg-pink-500/10 text-pink-400'} flex items-center justify-center text-xl font-bold shrink-0`}>
            {(displayName || result.username || '?')[0]?.toUpperCase()}
          </div>
        )}

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {displayName && <span className="text-white font-bold text-base leading-tight">{displayName}</span>}
            {result.isVerified && (
              <span className={`text-xs px-2 py-0.5 rounded-full ${isTT ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20' : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'}`}>
                Verified
              </span>
            )}
            {result.isPrivate && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-gray-500/10 text-gray-400 border border-gray-500/20">Private</span>
            )}
          </div>
          <p className={`text-sm mt-0.5 ${accentClass}`}>@{result.username || ''}</p>

          {result.bio && (
            <p className="text-gray-300 text-sm mt-2 leading-relaxed whitespace-pre-line">{result.bio}</p>
          )}

          {result.bioLink && (
            <div className="mt-2">
              <CopyChip url={result.bioLink} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Hashtag Cloud ────────────────────────────────────────────────────────────

function HashtagCloud({ hashtags, accentColor = 'purple' }: {
  hashtags: { tag: string; count: number }[]
  accentColor?: 'purple' | 'pink' | 'cyan'
}) {
  if (!hashtags.length) return null
  const max = hashtags[0].count
  const colors: Record<string, { bg: string; text: string; border: string }> = {
    purple: { bg: 'bg-purple-500/10', text: 'text-purple-300', border: 'border-purple-500/20' },
    pink:   { bg: 'bg-pink-500/10',   text: 'text-pink-300',   border: 'border-pink-500/20' },
    cyan:   { bg: 'bg-cyan-500/10',   text: 'text-cyan-300',   border: 'border-cyan-500/20' },
  }
  const c = colors[accentColor]
  return (
    <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2">
        <Hash size={15} className={c.text} />
        <h3 className="font-semibold text-white text-sm">Top Hashtags</h3>
        <span className="text-gray-600 text-xs ml-auto">{hashtags.length} tags</span>
      </div>
      <div className="p-5 space-y-4">
        {/* Bar chart for top 10 */}
        <div className="space-y-2">
          {hashtags.slice(0, 10).map(({ tag, count }) => (
            <div key={tag} className="flex items-center gap-3">
              <span className="text-gray-400 text-xs w-28 truncate shrink-0">#{tag}</span>
              <div className="flex-1 h-3 bg-[#1a1d2e] rounded-full overflow-hidden">
                <div className={`h-full rounded-full ${accentColor === 'cyan' ? 'bg-cyan-600/70' : accentColor === 'pink' ? 'bg-pink-600/70' : 'bg-purple-600/70'}`}
                  style={{ width: `${Math.round((count / max) * 100)}%` }} />
              </div>
              <span className="text-gray-500 text-xs w-6 text-right shrink-0">{count}</span>
            </div>
          ))}
        </div>
        {/* Tag cloud for remaining */}
        {hashtags.length > 10 && (
          <div className="flex flex-wrap gap-2 pt-2 border-t border-[#1a1d2e]">
            {hashtags.slice(10).map(({ tag, count }) => (
              <span key={tag} className={`px-2.5 py-1 rounded-full text-xs border ${c.bg} ${c.text} ${c.border}`}>
                #{tag} <span className="opacity-60">{count}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// Local YYYY-MM-DD — avoids UTC shift that hides today/yesterday in UTC+ timezones
function ldate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

// ─── Posting Calendar ────────────────────────────────────────────────────────

interface CalendarEntry {
  ts: number
  title?: string
  url?: string
  score?: number
  meta?: string
}

async function upsertPostDates(accountId: string, timestamps: number[], platform: string) {
  if (!accountId || !timestamps.length) return
  const counts: Record<string, number> = {}
  for (const ts of timestamps) {
    if (!ts || isNaN(ts)) continue
    counts[new Date(ts * 1000).toISOString().slice(0, 10)] = (counts[new Date(ts * 1000).toISOString().slice(0, 10)] || 0) + 1
  }
  const rows = Object.entries(counts).map(([post_date, post_count]) => ({ account_id: accountId, post_date, post_count, platform }))
  const supabase = createClient()
  await supabase.from('account_post_dates').upsert(rows, { onConflict: 'account_id,post_date' })
}

function PostingCalendar({
  entries, persistedCounts, label = 'posts', emptyMessage, onRescan, rescanning,
}: {
  entries?: CalendarEntry[]
  persistedCounts?: { date: string; count: number }[]
  label?: string
  emptyMessage?: string
  onRescan?: (months: number) => void
  rescanning?: boolean
}) {
  const [selMonths, setSelMonths] = useState<1|2|3|6|12>(3)
  const [useCustom, setUseCustom] = useState(false)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  const { rangeStart, rangeEnd } = useMemo(() => {
    if (useCustom && customFrom && customTo) {
      return { rangeStart: new Date(customFrom + 'T00:00:00'), rangeEnd: new Date(customTo + 'T23:59:59') }
    }
    const end = new Date(); end.setHours(23, 59, 59, 0)
    const start = new Date(); start.setHours(0, 0, 0, 0)
    start.setMonth(start.getMonth() - selMonths)
    start.setDate(start.getDate() + 1)
    return { rangeStart: start, rangeEnd: end }
  }, [selMonths, useCustom, customFrom, customTo])

  const dayCounts = useMemo(() => {
    const c: Record<string, number> = {}
    const hasLive = entries && entries.length > 0
    if (hasLive) {
      for (const e of entries!) {
        if (!e.ts || isNaN(e.ts)) continue
        const d = new Date(e.ts * 1000)
        if (d < rangeStart || d > rangeEnd) continue
        const key = ldate(d)
        c[key] = (c[key] || 0) + 1
      }
    } else if (persistedCounts) {
      for (const { date, count } of persistedCounts) {
        const d = new Date(date + 'T12:00:00')
        if (d < rangeStart || d > rangeEnd) continue
        c[date] = count
      }
    }
    return c
  }, [entries, persistedCounts, rangeStart, rangeEnd])

  const { hourCounts, dowCounts } = useMemo(() => {
    const hc = Array(24).fill(0); const dc = Array(7).fill(0)
    for (const e of (entries || [])) {
      if (!e.ts) continue
      const d = new Date(e.ts * 1000)
      if (d < rangeStart || d > rangeEnd) continue
      hc[d.getHours()]++; dc[d.getDay()]++
    }
    return { hourCounts: hc, dowCounts: dc }
  }, [entries, rangeStart, rangeEnd])

  const stats = useMemo(() => {
    const days = Object.keys(dayCounts).filter(k => dayCounts[k] > 0).sort()
    const totalPosts = Object.values(dayCounts).reduce((s, c) => s + c, 0)
    let longest = 0, run = 0
    for (let i = 0; i < days.length; i++) {
      run = i === 0 ? 1 : Math.round((new Date(days[i]).getTime() - new Date(days[i-1]).getTime()) / 86400000) === 1 ? run + 1 : 1
      longest = Math.max(longest, run)
    }
    let current = 0
    const tod = new Date(); tod.setHours(0,0,0,0)
    for (let i = 0; i <= 365; i++) {
      const d = new Date(tod); d.setDate(d.getDate() - i)
      if (dayCounts[ldate(d)]) current++
      else if (i > 0) break
    }
    const DOW = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
    const fmtHr = (h: number) => h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h-12}pm`
    const maxDow = dowCounts.indexOf(Math.max(...dowCounts))
    const maxHr  = hourCounts.indexOf(Math.max(...hourCounts))
    return {
      totalPosts, activeDays: days.length, longest, current,
      bestDay: totalPosts > 0 ? DOW[maxDow] : '—',
      bestHour: totalPosts > 0 ? fmtHr(maxHr) : '—',
    }
  }, [dayCounts, hourCounts, dowCounts])

  const { calWeeks, monthLabels } = useMemo(() => {
    const WEEKS = Math.min(Math.ceil((rangeEnd.getTime() - rangeStart.getTime()) / (7*86400000)) + 1, 60)
    const todayD = new Date(); todayD.setHours(0,0,0,0)
    const gridStart = new Date(todayD)
    gridStart.setDate(gridStart.getDate() - WEEKS * 7 + 1)
    gridStart.setDate(gridStart.getDate() - gridStart.getDay())
    const weeks: { dateStr: string; count: number; isToday: boolean; isFuture: boolean }[][] = []
    const mLabels: { week: number; label: string }[] = []
    const cursor = new Date(gridStart); let lastMonth = -1
    const todayStr = ldate(todayD)
    for (let w = 0; w < WEEKS + 1; w++) {
      if (cursor > todayD && weeks.length >= WEEKS) break
      const week: typeof weeks[0] = []
      for (let d = 0; d < 7; d++) {
        if (d === 0 && cursor.getMonth() !== lastMonth) {
          mLabels.push({ week: weeks.length, label: cursor.toLocaleString('en-US', { month: 'short' }) })
          lastMonth = cursor.getMonth()
        }
        const key = ldate(cursor)
        week.push({ dateStr: key, count: dayCounts[key] || 0, isToday: key === todayStr, isFuture: cursor > todayD })
        cursor.setDate(cursor.getDate() + 1)
      }
      weeks.push(week)
    }
    return { calWeeks: weeks, monthLabels: mLabels }
  }, [dayCounts, rangeStart, rangeEnd])

  const cellBg = (count: number, isFuture: boolean) => {
    if (isFuture || count === 0) return '#1a1f35'
    if (count <= 2)  return '#3b1f7a'
    if (count <= 5)  return '#6d28d9'
    if (count <= 10) return '#8b5cf6'
    return '#c4b5fd'
  }

  const dayPosts = useMemo(() => {
    if (!selectedDay || !entries) return []
    return entries.filter(e => e.ts && ldate(new Date(e.ts * 1000)) === selectedDay)
  }, [selectedDay, entries])

  const isEmpty = Object.keys(dayCounts).length === 0

  const rangeLabel = (() => {
    const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' })
    if (useCustom && customFrom && customTo) {
      return `${fmt(rangeStart)} – ${fmt(rangeEnd)}`
    }
    return `${fmt(rangeStart)} – ${fmt(rangeEnd)} · ${selMonths}M`
  })()

  return (
    <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarDays size={15} className="text-purple-400" />
          <h3 className="font-semibold text-white text-sm">Consistency</h3>
        </div>
        <span className="text-gray-500 text-xs">{rangeLabel}</span>
      </div>

      <div className="p-5 space-y-4">
        {/* Range selector + Rescan */}
        <div className="flex items-center gap-2 flex-wrap">
          {([1, 2, 3, 6, 12] as const).map(m => (
            <button key={m} onClick={() => { setSelMonths(m); setUseCustom(false) }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${!useCustom && selMonths === m ? 'bg-purple-600 text-white' : 'bg-[#0a0c12] border border-[#1a1d2e] text-gray-400 hover:text-white hover:border-gray-600'}`}>
              {m}M
            </button>
          ))}
          {onRescan && !useCustom && (
            <button onClick={() => onRescan(selMonths)} disabled={rescanning}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-purple-600/10 border border-purple-600/30 text-purple-300 hover:bg-purple-600/20 disabled:opacity-40 transition-colors ml-1">
              {rescanning
                ? <><span className="w-3 h-3 border border-purple-400/30 border-t-purple-400 rounded-full animate-spin" />Scanning…</>
                : <><RefreshCw size={11} />Rescan {selMonths}M</>}
            </button>
          )}
          <div className="flex items-center gap-1.5 ml-1">
            <input type="date" value={customFrom}
              onChange={e => { setCustomFrom(e.target.value); if (e.target.value && customTo) setUseCustom(true) }}
              className="px-2 py-1.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-lg text-xs text-gray-400 focus:outline-none focus:border-purple-600 [color-scheme:dark]" />
            <span className="text-gray-600 text-xs">–</span>
            <input type="date" value={customTo}
              onChange={e => { setCustomTo(e.target.value); if (customFrom && e.target.value) setUseCustom(true) }}
              className="px-2 py-1.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-lg text-xs text-gray-400 focus:outline-none focus:border-purple-600 [color-scheme:dark]" />
          </div>
        </div>

        {isEmpty ? (
          <div className="py-10 text-center">
            <CalendarDays size={24} className="text-gray-700 mx-auto mb-2" />
            <p className="text-gray-500 text-sm">{emptyMessage || `Scan this account to see ${label} activity`}</p>
          </div>
        ) : (
          <>
            {/* Calendar grid */}
            <div className="overflow-x-auto pb-1">
              {/* Month labels */}
              <div className="flex mb-[3px] ml-[34px] min-w-max">
                {calWeeks.map((_, wi) => {
                  const ml = monthLabels.find(m => m.week === wi)
                  return <div key={wi} className="w-[28px] mr-0 shrink-0 text-[10px] text-gray-500 font-semibold leading-none">{ml?.label ?? ''}</div>
                })}
              </div>
              <div className="flex gap-[2px] min-w-max">
                {/* Day-of-week labels */}
                <div className="flex flex-col gap-[2px] mr-[4px] shrink-0">
                  {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d, i) => (
                    <div key={i} className="w-[26px] h-[26px] text-[9px] text-gray-600 flex items-center justify-end pr-[3px]">{d}</div>
                  ))}
                </div>
                {/* Week columns */}
                {calWeeks.map((week, wi) => (
                  <div key={wi} className="flex flex-col gap-[2px] shrink-0">
                    {week.map((day, di) => (
                      <div
                        key={di}
                        onClick={() => !day.isFuture && setSelectedDay(prev => prev === day.dateStr ? null : day.dateStr)}
                        title={day.isFuture ? '' : day.count > 0
                          ? `${day.count} ${day.count === 1 ? label.replace(/s$/,'') : label} — ${new Date(day.dateStr+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}`
                          : new Date(day.dateStr+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}
                        className={`w-[26px] h-[26px] rounded-md transition-all flex items-center justify-center ${day.isFuture ? 'opacity-0 pointer-events-none' : day.count > 0 ? 'cursor-pointer hover:brightness-125' : 'cursor-default'} ${day.isToday ? 'ring-1 ring-purple-400' : ''} ${selectedDay === day.dateStr ? 'ring-2 ring-white/40' : ''}`}
                        style={{ background: cellBg(day.count, day.isFuture) }}
                      >
                        {!day.isFuture && (
                          <span className={`text-[10px] font-medium leading-none select-none pointer-events-none ${day.count > 0 ? 'text-white/90' : 'text-[#3d4d75]'}`}>
                            {parseInt(day.dateStr.slice(8, 10))}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            {/* Legend */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-gray-600">Less</span>
              {['#1a1f35','#3b1f7a','#6d28d9','#8b5cf6','#c4b5fd'].map((c,i) => (
                <div key={i} style={{ background: c }} className="w-[14px] h-[14px] rounded-sm" />
              ))}
              <span className="text-[10px] text-gray-600">More</span>
            </div>

            {/* Stats bar */}
            <div className="flex flex-wrap gap-2">
              {([
                { label: 'Total',           value: String(stats.totalPosts) },
                { label: 'Active Days',     value: String(stats.activeDays) },
                { label: 'Longest Streak',  value: `${stats.longest}d`      },
                { label: 'Current Streak',  value: `${stats.current}d`      },
                { label: 'Best Day',        value: stats.bestDay            },
                { label: 'Best Hour',       value: stats.bestHour           },
              ] as const).map(({ label, value }) => (
                <div key={label} className="bg-[#0a0c12] border border-[#1a1d2e] rounded-lg px-3 py-2 flex flex-col items-center min-w-[76px]">
                  <span className="text-white font-bold text-sm">{value}</span>
                  <span className="text-gray-600 text-[10px] mt-0.5">{label}</span>
                </div>
              ))}
            </div>

            {/* Clicked-day posts */}
            {selectedDay && (
              <div className="border border-purple-600/20 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-purple-600/5 border-b border-purple-600/20 flex items-center gap-2">
                  <CalendarDays size={12} className="text-purple-400" />
                  <span className="text-purple-300 text-xs font-medium">
                    {new Date(selectedDay+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'})}
                    {' '}— {dayCounts[selectedDay] || 0} {label}
                  </span>
                  <button onClick={() => setSelectedDay(null)} className="ml-auto text-gray-600 hover:text-gray-300 text-xs transition-colors">✕</button>
                </div>
                {dayPosts.length > 0 ? (
                  <div className="divide-y divide-[#1a1d2e] max-h-52 overflow-y-auto">
                    {dayPosts.map((post, i) => (
                      <div key={i} className="px-4 py-2.5 flex items-start gap-3 hover:bg-white/[0.02]">
                        <div className="flex-1 min-w-0">
                          <p className="text-gray-300 text-xs leading-relaxed line-clamp-2">{post.title || 'No title'}</p>
                          {post.meta && <p className="text-gray-600 text-[10px] mt-0.5">{post.meta}</p>}
                        </div>
                        {post.score !== undefined && <span className="text-gray-500 text-xs shrink-0">{fmt(post.score)}</span>}
                        {post.url && (
                          <a href={post.url} target="_blank" rel="noopener noreferrer" className="text-gray-700 hover:text-gray-400 shrink-0 transition-colors">
                            <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="px-4 py-3 text-gray-600 text-xs">Post details unavailable — re-scan to see content from this day.</p>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

// ─── Growth Chart ─────────────────────────────────────────────────────────────

type ChartRange = 30 | 60 | 90

function GrowthChart({ snapshots, accountId }: { snapshots: Snapshot[]; accountId: string }) {
  const [range, setRange] = useState<ChartRange>(30)

  const { data, growth } = useMemo(() => {
    const cutoff = Date.now() - range * 86400000
    const filtered = snapshots.filter(s => new Date(s.created_at).getTime() > cutoff)
    const chartData = filtered.map(s => ({
      date: new Date(s.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      followers: s.followers,
    }))
    const growthAbs = chartData.length >= 2
      ? chartData[chartData.length - 1].followers - chartData[0].followers
      : null
    return { data: chartData, growth: growthAbs }
  }, [snapshots, range])

  if (snapshots.length === 0) {
    return (
      <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-8 text-center">
        <TrendingUp size={20} className="text-gray-600 mx-auto mb-2" />
        <p className="text-gray-500 text-sm">No snapshots yet.</p>
        <p className="text-gray-600 text-xs mt-1">Save a snapshot below to start tracking growth.</p>
      </div>
    )
  }

  return (
    <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <TrendingUp size={15} className="text-purple-400" />
          <h3 className="font-semibold text-white text-sm">Follower Growth</h3>
          {growth !== null && (
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${growth >= 0 ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>
              {growth >= 0 ? '+' : ''}{fmt(growth)} in {range}d
            </span>
          )}
        </div>
        <div className="flex gap-1">
          {([30, 60, 90] as ChartRange[]).map(r => (
            <button key={r} onClick={() => setRange(r)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${range === r ? 'bg-purple-600 text-white' : 'text-gray-400 hover:text-white'}`}>
              {r}d
            </button>
          ))}
        </div>
      </div>
      <div className="p-5">
        {data.length < 2 ? (
          <p className="text-gray-500 text-sm text-center py-6">Add more snapshots to see growth trend.</p>
        ) : (
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={data} margin={{ top: 5, right: 10, bottom: 0, left: -15 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1a1d2e" />
              <XAxis dataKey="date" tick={{ fill: '#6b7280', fontSize: 10 }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={{ fill: '#6b7280', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={fmt} />
              <Tooltip
                contentStyle={{ background: '#0f1117', border: '1px solid #1a1d2e', borderRadius: 8, fontSize: 12 }}
                formatter={(v: number) => [fmt(v), 'Followers']}
              />
              <Line type="monotone" dataKey="followers" stroke="#a855f7" strokeWidth={2} dot={{ fill: '#a855f7', r: 3 }} activeDot={{ r: 5 }} />
            </LineChart>
          </ResponsiveContainer>
        )}
        <p className="text-gray-600 text-xs mt-2 text-right">{snapshots.length} total snapshot{snapshots.length !== 1 ? 's' : ''} · account {accountId.slice(0, 8)}…</p>
      </div>
    </div>
  )
}

// ─── Manual Form ──────────────────────────────────────────────────────────────

function ManualForm({ accountId, platform, onSaved }: {
  accountId: string; platform: string; onSaved: (snap: Snapshot) => void
}) {
  const [form, setForm] = useState({ followers: '', following: '', posts: '', bio: '', bioLink: '' })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  const f = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.value }))

  const handleSave = async () => {
    if (!form.followers) { setError('Followers count is required.'); return }
    setSaving(true); setError('')
    try {
      const res = await fetch('/api/snapshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account_id: accountId,
          followers:  parseInt(form.followers.replace(/[^0-9]/g, '')) || 0,
          following:  parseInt(form.following.replace(/[^0-9]/g, '')) || 0,
          posts:      parseInt(form.posts.replace(/[^0-9]/g, ''))     || 0,
          bio:        form.bio     || null,
          bio_link:   form.bioLink || null,
        }),
      })
      const json = await res.json() as { snapshot?: Snapshot; error?: string }
      if (!res.ok) throw new Error(json.error || 'Save failed')
      // Also update followers on the account record
      const supabase = createClient()
      await supabase.from('social_accounts').update({ followers: form.followers }).eq('id', accountId)
      onSaved(json.snapshot!)
      setSaved(true); setTimeout(() => setSaved(false), 3000)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save')
    } finally { setSaving(false) }
  }

  // Public method to pre-fill from scan result
  ;(ManualForm as { prefill?: (v: typeof form) => void }).prefill = (v) => setForm(v)

  const inputCls = 'w-full px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600'

  return (
    <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2">
        <Save size={15} className="text-green-400" />
        <h3 className="font-semibold text-white text-sm">Manual Update</h3>
        <span className="text-gray-500 text-xs ml-1">— always available even when auto-scan is blocked</span>
      </div>
      <div className="p-5 space-y-4">
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="text-xs text-gray-400 mb-1 block">Followers *</label>
            <input value={form.followers} onChange={f('followers')} placeholder="e.g. 124200" className={inputCls} />
          </div>
          <div>
            <label className="text-xs text-gray-400 mb-1 block">Following</label>
            <input value={form.following} onChange={f('following')} placeholder="e.g. 850" className={inputCls} />
          </div>
          <div>
            <label className="text-xs text-gray-400 mb-1 block">{platform === 'tiktok' ? 'Videos' : 'Posts'}</label>
            <input value={form.posts} onChange={f('posts')} placeholder="e.g. 340" className={inputCls} />
          </div>
        </div>
        <div>
          <label className="text-xs text-gray-400 mb-1 block">Bio</label>
          <textarea value={form.bio} onChange={f('bio')} rows={2} placeholder="Account bio..."
            className="w-full px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600 resize-none" />
        </div>
        <div>
          <label className="text-xs text-gray-400 mb-1 block">Bio Link</label>
          <input value={form.bioLink} onChange={f('bioLink')} placeholder="https://..." className={inputCls} />
        </div>
        {error && <p className="text-red-400 text-sm">{error}</p>}
        <div className="flex items-center justify-between">
          <p className="text-gray-600 text-xs">Saves a timestamped snapshot + updates the account record.</p>
          <button onClick={handleSave} disabled={saving}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${saved ? 'bg-green-600 text-white' : 'bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-40'}`}>
            <Save size={13} />{saving ? 'Saving…' : saved ? 'Saved!' : 'Save Snapshot'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Social Tab (Instagram / TikTok) ─────────────────────────────────────────

function SocialTab({ platform, accounts, initialAccountId }: { platform: 'instagram' | 'tiktok'; accounts: Account[]; initialAccountId?: string }) {
  const [selectedId, setSelectedId]   = useState(initialAccountId || '')
  const [freeHandle, setFreeHandle]   = useState('')
  const [scanning, setScanning]       = useState(false)
  const [scanResult, setScanResult]   = useState<SocialScanResult | null>(null)
  const [snapshots, setSnapshots]     = useState<Snapshot[]>([])
  const [loadingSnaps, setLoadingSnaps] = useState(false)
  const [prefillKey, setPrefillKey]   = useState(0)
  const [oauthStatus, setOAuthStatus] = useState<OAuthStatus | null>(null)
  const [loadingOAuth, setLoadingOAuth] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [refreshingToken, setRefreshingToken] = useState(false)
  const [oauthMsg, setOAuthMsg] = useState('')

  const platformAccounts = accounts.filter(a => a.platform === platform)
  const selected = platformAccounts.find(a => a.id === selectedId)
  // activeHandle: what we actually scan/display — free-typed overrides saved account
  const activeHandle = freeHandle.replace(/^@/, '').trim() || selected?.handle || ''
  const hasAccount = !!selectedId && !!selected

  const [prefillData, setPrefillData] = useState<{ followers: string; following: string; posts: string; bio: string; bioLink: string } | null>(null)

  // ─ Scan age ─
  const [scanAge, setScanAge] = useState<string | null>(null)
  // Load scan age whenever activeHandle changes
  useEffect(() => {
    const key = `trackify_${platform}_scan_${activeHandle}`
    setScanAge(activeHandle ? loadScanTs(key) : null)
  }, [activeHandle, platform])

  // ─ Instagram cookie auth ─
  const [igCookie, setIgCookie]             = useState('')
  const [savedCookie, setSavedCookie]       = useState('')
  const [cookieUpdatedAt, setCookieUpdatedAt] = useState<string | null>(null)
  const [showCookie, setShowCookie]         = useState(false)
  const [cookieExpanded, setCookieExpanded] = useState(false)
  const [cookieSaving, setCookieSaving]     = useState(false)
  const [cookieMsg, setCookieMsg]           = useState('')
  const [scanMethod, setScanMethod]         = useState<'authenticated' | 'public' | null>(null)

  // ─ Persisted post dates ─
  const [persistedDates, setPersistedDates] = useState<{ date: string; count: number }[]>([])

  // ─ TikTok video data ─
  const [videoData, setVideoData]         = useState<TikTokVideoResult | null>(null)
  const [fetchingVideos, setFetchingVideos] = useState(false)
  const [videoRange, setVideoRange]       = useState<'7d' | '30d' | '90d' | 'all'>('all')

  // ─ Rescan with limit ─
  const [rescanning, setRescanning] = useState(false)

  const loadSnapshots = useCallback(async (id: string) => {
    setLoadingSnaps(true)
    try {
      const res = await fetch(`/api/snapshots?account_id=${id}`)
      const json = await res.json() as { snapshots?: Snapshot[] }
      setSnapshots(json.snapshots || [])
    } catch { setSnapshots([]) }
    finally { setLoadingSnaps(false) }
  }, [])

  const loadOAuthStatus = useCallback(async (id: string) => {
    setLoadingOAuth(true)
    try {
      const res = await fetch(`/api/oauth/status?account_id=${id}&platform=${platform}`)
      const json = await res.json() as OAuthStatus
      setOAuthStatus(json)
    } catch { setOAuthStatus(null) }
    finally { setLoadingOAuth(false) }
  }, [platform])

  useEffect(() => {
    if (selectedId) {
      setScanResult(null)
      setOAuthStatus(null)
      setOAuthMsg('')
      setCookieMsg('')
      setVideoData(null)
      loadSnapshots(selectedId)
      // Load persisted post dates
      const supabase = createClient()
      supabase.from('account_post_dates').select('post_date,post_count').eq('account_id', selectedId)
        .then(({ data }) => setPersistedDates((data || []).map((r: { post_date: string; post_count: number }) => ({ date: r.post_date, count: r.post_count }))))
      if (platform === 'instagram') {
        loadOAuthStatus(selectedId)
        // Load saved IG session cookie
        supabase.from('social_accounts')
          .select('ig_session_cookie, ig_session_cookie_updated_at').eq('id', selectedId).single()
          .then(({ data }) => {
            const c = data?.ig_session_cookie || ''
            setSavedCookie(c); setIgCookie(c)
            setCookieUpdatedAt(data?.ig_session_cookie_updated_at || null)
          })
      } else {
        loadOAuthStatus(selectedId)
      }
    } else {
      setSnapshots([])
      setOAuthStatus(null)
      setSavedCookie(''); setIgCookie(''); setCookieUpdatedAt(null); setScanMethod(null)
      setVideoData(null)
      setPersistedDates([])
    }
  }, [selectedId, loadSnapshots, loadOAuthStatus, platform])

  const handleDisconnect = async () => {
    if (!selectedId) return
    setDisconnecting(true)
    try {
      const res = await fetch('/api/oauth/disconnect', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account_id: selectedId, platform }),
      })
      if (res.ok) { setOAuthStatus({ connected: false, expiresAt: null, updatedAt: null, scopes: null }); setOAuthMsg('Disconnected.') }
      else setOAuthMsg('Disconnect failed.')
    } catch { setOAuthMsg('Disconnect failed.') }
    finally { setDisconnecting(false) }
  }

  const handleRefreshToken = async () => {
    if (!selectedId) return
    setRefreshingToken(true); setOAuthMsg('')
    try {
      const res = await fetch(`/api/refresh/${platform}?account_id=${selectedId}`)
      const json = await res.json() as { refreshed?: number; results?: { success: boolean; error?: string }[] }
      const result = json.results?.[0]
      if (result?.success) {
        setOAuthMsg('Token refreshed — latest stats saved.')
        await loadOAuthStatus(selectedId)
        await loadSnapshots(selectedId)
      } else {
        setOAuthMsg(result?.error || 'Refresh failed.')
      }
    } catch { setOAuthMsg('Refresh failed.') }
    finally { setRefreshingToken(false) }
  }

  const handleAutoScan = async () => {
    if (!activeHandle) return
    setScanning(true); setScanResult(null); setScanMethod(null)
    try {
      const usingCookie = platform === 'instagram' && !!savedCookie
      let url = `/api/scrape/${platform === 'instagram' ? 'instagram' : 'tiktok'}?username=${encodeURIComponent(activeHandle)}`
      if (usingCookie) {
        url += `&sessionid=${encodeURIComponent(savedCookie)}`
      }
      const res  = await fetch(url)
      const json = await res.json() as SocialScanResult
      // Use authMethod from the API response (reflects which path actually worked)
      if (platform === 'instagram') {
        setScanMethod(json.authMethod === 'authenticated' ? 'authenticated' : 'public')
      }
      setScanResult(json)
      if (!json.blocked && !json.error) {
        setPrefillData({
          followers: String(json.followers || ''),
          following: String(json.following || ''),
          posts:     String(json.posts || ''),
          bio:       json.bio || '',
          bioLink:   json.bioLink || '',
        })
        setPrefillKey(k => k + 1)
        saveScanTs(`trackify_${platform}_scan_${activeHandle}`)
        setScanAge('just now')
        // Persist post dates if we have an account ID and posts
        if (selectedId && json.recentPosts && json.recentPosts.length > 0) {
          upsertPostDates(selectedId, json.recentPosts.map((p: { timestamp: number }) => p.timestamp), platform)
        }
        // Auto-populate TikTok video data from scan result
        if (platform === 'tiktok' && json.videos && json.videos.length > 0) {
          const vids = json.videos
          const totalViews = vids.reduce((s, v) => s + v.playCount, 0)
          setVideoData({
            blocked: false,
            videos: vids,
            totalViews,
            avgViews: json.avgViews || Math.round(totalViews / vids.length),
            videoCount: vids.length,
          })
          if (selectedId) {
            upsertPostDates(selectedId, vids.map(v => v.createTime).filter(Boolean), 'tiktok')
          }
        }
      }
    } catch {
      setScanResult({ blocked: true })
    } finally { setScanning(false) }
  }

  const handleSaveCookie = async () => {
    if (!selectedId) return
    setCookieSaving(true); setCookieMsg('')
    try {
      const supabase = createClient()
      const now = new Date().toISOString()
      // Decode URL-encoded cookie values (e.g. %3A → :) before storing
      const cookieToSave = igCookie ? decodeURIComponent(igCookie.trim()) : null
      const { error } = await supabase.from('social_accounts')
        .update({
          ig_session_cookie:            cookieToSave,
          ig_session_cookie_updated_at: cookieToSave ? now : null,
        })
        .eq('id', selectedId)
      if (error) {
        console.error('[cookie] save error:', error)
        setCookieMsg(`Error: ${error.message}`)
      } else {
        if (cookieToSave) setIgCookie(cookieToSave)   // show decoded value in input
        setSavedCookie(cookieToSave || '')
        setCookieUpdatedAt(cookieToSave ? now : null)
        setCookieMsg(igCookie ? 'Cookie saved ✓' : 'Cookie cleared')
        setTimeout(() => setCookieMsg(''), 3000)
      }
    } catch (e) {
      setCookieMsg(`Failed: ${String(e)}`)
    } finally { setCookieSaving(false) }
  }

  // Rescan with a higher post/video limit based on calendar range (months)
  const handleRescanWithLimit = async (months: number) => {
    if (!activeHandle || rescanning) return
    setRescanning(true)
    const limit = Math.min(Math.ceil(months * 15), 200) // ~15 posts/videos per month
    try {
      const url = platform === 'instagram'
        ? `/api/scrape/instagram?username=${encodeURIComponent(activeHandle)}&limit=${limit}`
        : `/api/scrape/tiktok?username=${encodeURIComponent(activeHandle)}&limit=${limit}`
      const res  = await fetch(url)
      const json = await res.json() as SocialScanResult
      if (!json.blocked) {
        setScanResult(json)
        setPrefillData({
          followers: String(json.followers || ''),
          following: String(json.following || ''),
          posts:     String(json.posts || ''),
          bio:       json.bio || '',
          bioLink:   json.bioLink || '',
        })
        setPrefillKey(k => k + 1)
        if (platform === 'tiktok' && json.videos && json.videos.length > 0) {
          const vids = json.videos
          setVideoData({ blocked: false, videos: vids, totalViews: vids.reduce((s, v) => s + v.playCount, 0), avgViews: json.avgViews || 0, videoCount: vids.length })
          if (selectedId) upsertPostDates(selectedId, vids.map(v => v.createTime).filter(Boolean), 'tiktok')
        }
        if (selectedId && json.recentPosts && json.recentPosts.length > 0) {
          upsertPostDates(selectedId, json.recentPosts.map(p => p.timestamp), platform)
          const supabase = createClient()
          supabase.from('account_post_dates').select('post_date,post_count').eq('account_id', selectedId)
            .then(({ data }) => setPersistedDates((data || []).map((r: { post_date: string; post_count: number }) => ({ date: r.post_date, count: r.post_count }))))
        }
      }
    } catch { /* silent */ }
    finally { setRescanning(false) }
  }

  const handleFetchVideos = async () => {
    if (!activeHandle) return
    setFetchingVideos(true); setVideoData(null)
    try {
      const res = await fetch(`/api/scrape/tiktok/videos?username=${encodeURIComponent(activeHandle)}`)
      const json = await res.json() as TikTokVideoResult
      setVideoData(json)
      if (!json.blocked && selectedId && json.videos.length > 0) {
        upsertPostDates(selectedId, json.videos.map((v: { createTime: number }) => v.createTime).filter(Boolean), 'tiktok')
      }
    } catch {
      setVideoData({ blocked: true, videos: [], totalViews: 0, avgViews: 0, videoCount: 0 })
    } finally { setFetchingVideos(false) }
  }

  const onSnapshotSaved = (snap: Snapshot) => {
    setSnapshots(prev => [...prev, snap])
  }

  const latestSnap = snapshots[snapshots.length - 1]
  const prevWeekSnap = snapshots.slice().reverse().find(s =>
    Date.now() - new Date(s.created_at).getTime() > 604800000
  )
  const prev30Snap = snapshots.slice().reverse().find(s =>
    Date.now() - new Date(s.created_at).getTime() > 2592000000
  )

  const isTT = platform === 'tiktok'
  const platformLabel = isTT ? 'TikTok' : 'Instagram'

  return (
    <div className="space-y-5">
      {/* ── Scan bar — always at top ─────────────────────────────────────── */}
      <ScanBar
        handle={activeHandle}
        onScan={handleAutoScan}
        loading={scanning}
        disabled={!activeHandle}
        scanAge={scanAge}
        label={savedCookie && platform === 'instagram' ? 'Scan (Authenticated)' : 'Scan'}
      />

      {/* Account selector */}
      <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
        <div className="flex gap-3 items-end">
          <div className="flex-1 space-y-2">
            {platformAccounts.length > 0 && (
              <>
                <label className="text-xs text-gray-400 block">Saved {platformLabel} accounts</label>
                <div className="relative">
                  <select value={selectedId} onChange={e => {
                    const id = e.target.value
                    setSelectedId(id)
                    const acc = platformAccounts.find(a => a.id === id)
                    if (acc) setFreeHandle('')
                    setScanResult(null); setOAuthStatus(null); setOAuthMsg('')
                  }}
                    className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600 appearance-none pr-8">
                    <option value="">— choose a saved account —</option>
                    {platformAccounts.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.handle}{a.assigned_profile?.full_name ? ` · ${a.assigned_profile.full_name}` : ''}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-px bg-[#1a1d2e]" />
                  <span className="text-gray-600 text-xs">or search any username</span>
                  <div className="flex-1 h-px bg-[#1a1d2e]" />
                </div>
              </>
            )}
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input value={freeHandle} onChange={e => { setFreeHandle(e.target.value); setSelectedId(''); setScanResult(null) }}
                onKeyDown={e => { if (e.key === 'Enter' && freeHandle.trim()) handleAutoScan() }}
                placeholder={`@${platformLabel.toLowerCase()} username`}
                className="w-full pl-9 pr-4 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600" />
            </div>
          </div>
          {activeHandle && (
            <a href={profileUrl(platform, activeHandle)} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white hover:border-gray-600 text-sm font-medium transition-colors whitespace-nowrap self-end">
              <Link2 size={14} />Open Profile
            </a>
          )}
        </div>

        {/* OAuth badge (only when connected) */}
        {selected && oauthStatus?.connected && !loadingOAuth && (
          <div className="mt-4 p-3 rounded-xl border bg-green-500/10 border-green-500/20 text-sm flex flex-wrap items-center gap-3">
            <ShieldCheck size={14} className="text-green-400 shrink-0" />
            <span className="text-green-300 font-medium text-xs">Connected via Official API</span>
            <InfoTip text={`${platformLabel} account is connected via OAuth. Refresh to pull live stats directly from the API.`} />
            {oauthStatus.expiresAt && <span className="text-gray-500 text-xs">expires {new Date(oauthStatus.expiresAt).toLocaleDateString()}</span>}
            <div className="flex gap-2 ml-auto shrink-0">
              <button onClick={handleRefreshToken} disabled={refreshingToken}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-600/20 hover:bg-green-600/30 text-green-300 text-xs font-medium transition-colors disabled:opacity-40">
                {refreshingToken ? <span className="w-3 h-3 border border-green-400/30 border-t-green-400 rounded-full animate-spin" /> : <RefreshCw size={12} />}
                Refresh
              </button>
              <button onClick={handleDisconnect} disabled={disconnecting}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/10 hover:bg-red-600/20 text-red-400 text-xs font-medium transition-colors disabled:opacity-40">
                <Unlink size={12} />Disconnect
              </button>
            </div>
          </div>
        )}
        {oauthMsg && (
          <p className={`mt-2 text-xs ${oauthMsg.toLowerCase().includes('fail') ? 'text-red-400' : 'text-green-400'}`}>{oauthMsg}</p>
        )}

        {/* Instagram session cookie */}
        {platform === 'instagram' && (
          <div className="mt-4">
            <button onClick={() => setCookieExpanded(v => !v)}
              className="flex items-center gap-2 text-xs text-gray-500 hover:text-gray-300 transition-colors w-full">
              <Key size={12} />
              <span>Session Cookie Auth</span>
              {savedCookie
                ? <span className="ml-1 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-green-500/10 border border-green-500/20 text-green-400"><Check size={9} />Active</span>
                : <span className="ml-1 text-gray-600">not set</span>
              }
              <ChevronRight size={12} className={`ml-auto transition-transform ${cookieExpanded ? 'rotate-90' : ''}`} />
            </button>

            {cookieExpanded && (
              <div className="mt-3 space-y-2">
                <p className="text-gray-600 text-xs leading-relaxed">
                  Add your <span className="text-gray-400">sessionid</span> cookie for authenticated scraping.
                  Find it in Chrome → DevTools → Application → Cookies → instagram.com → <code className="text-purple-400">sessionid</code>
                </p>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showCookie ? 'text' : 'password'}
                      value={igCookie}
                      onChange={e => setIgCookie(e.target.value)}
                      placeholder="Paste sessionid value here…"
                      className="w-full pl-3 pr-8 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-xs text-white placeholder-gray-700 focus:outline-none focus:border-purple-600 font-mono"
                    />
                    <button onClick={() => setShowCookie(v => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-600 hover:text-gray-400">
                      {showCookie ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                  </div>
                  <button onClick={handleSaveCookie} disabled={cookieSaving || !selectedId}
                    className="px-3 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap">
                    {cookieSaving ? 'Saving…' : igCookie ? 'Save' : 'Clear'}
                  </button>
                </div>
                {cookieUpdatedAt && (
                  <p className="text-gray-600 text-xs">
                    Last saved: <span className="text-gray-400">
                      {(() => {
                        const mins = Math.floor((Date.now() - new Date(cookieUpdatedAt).getTime()) / 60000)
                        if (mins < 1) return 'just now'
                        if (mins < 60) return `${mins}m ago`
                        const hrs = Math.floor(mins / 60)
                        if (hrs < 24) return `${hrs}h ago`
                        return `${Math.floor(hrs / 24)}d ago`
                      })()}
                    </span>
                  </p>
                )}
                {cookieMsg && (
                  <p className={`text-xs ${cookieMsg.includes('✓') ? 'text-green-400' : cookieMsg === 'Cookie cleared' ? 'text-gray-400' : 'text-red-400'}`}>
                    {cookieMsg}
                  </p>
                )}
                {!selectedId && (
                  <p className="text-gray-600 text-xs">Select a saved account above to store the cookie.</p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Auto-scan result — success only or subtle unavailable notice */}
        {scanResult && !scanResult.blocked && (
          <div className="mt-4 p-3 rounded-xl border bg-green-500/10 border-green-500/20 text-sm flex items-center gap-3 flex-wrap">
            <Check size={14} className="text-green-400 shrink-0" />
            <span className="text-green-300 font-medium">Scraped!</span>
            {scanMethod && platform === 'instagram' && (
              <span className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border font-medium ${
                scanMethod === 'authenticated'
                  ? 'bg-purple-500/10 border-purple-500/20 text-purple-400'
                  : 'bg-gray-500/10 border-gray-500/20 text-gray-400'
              }`}>
                {scanMethod === 'authenticated' ? <ShieldCheck size={10} /> : <Eye size={10} />}
                {scanMethod === 'authenticated' ? 'Authenticated scan' : 'Public scan'}
              </span>
            )}
            <span className="text-white font-semibold">{fmt(scanResult.followers || 0)} followers</span>
            {scanResult.following !== undefined && <span className="text-gray-400">{fmt(scanResult.following)} following</span>}
            {scanResult.posts !== undefined && <span className="text-gray-400">{fmt(scanResult.posts)} posts</span>}
            {isTT && scanResult.likes !== undefined && <span className="text-gray-400">{fmt(scanResult.likes)} likes</span>}
            {scanResult.isVerified && <span className="bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded-full text-xs">Verified</span>}
            <span className="text-green-400/60 text-xs ml-auto">Form pre-filled ↓</span>
          </div>
        )}
        {scanResult?.blocked && (
          <div className={`mt-4 px-3 py-2.5 rounded-xl border space-y-1 ${
            scanResult.rateLimited
              ? 'bg-orange-500/5 border-orange-500/20'
              : 'bg-[#1a1d2e] border-[#2a2d3e]'
          }`}>
            <div className="flex items-center gap-2">
              <AlertTriangle size={12} className={`shrink-0 ${scanResult.rateLimited ? 'text-orange-400' : 'text-yellow-500'}`} />
              <span className="text-gray-400 text-xs font-medium">
                {scanResult.rateLimited
                  ? 'Rate limited by Instagram — wait 5–10 min and retry'
                  : 'Auto-scan unavailable — use Manual Update below'}
              </span>
            </div>
            {platform === 'instagram' && scanResult.message && (
              <p className="text-xs text-gray-500 pl-4">
                {scanResult.message}{' '}
                {!scanResult.rateLimited && (
                  <button onClick={() => setCookieExpanded(true)} className="text-purple-400 hover:text-purple-300 underline">
                    Add session cookie ↑
                  </button>
                )}
              </p>
            )}
          </div>
        )}

        {/* Add to Accounts banner — shown when free-typed handle isn't in saved accounts */}
        {freeHandle.trim() && !platformAccounts.find(a => a.handle.toLowerCase() === freeHandle.replace(/^@/, '').trim().toLowerCase()) && (
          <div className="mt-3 flex items-center gap-3 px-3 py-2.5 bg-purple-600/5 border border-purple-600/20 rounded-xl">
            <Info size={13} className="text-purple-400 shrink-0" />
            <span className="text-gray-400 text-xs flex-1"><span className="text-white font-medium">@{freeHandle.replace(/^@/, '').trim()}</span> isn&apos;t in your saved accounts.</span>
            <a href={`/accounts`}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0">
              + Add to Accounts
            </a>
          </div>
        )}

        {platformAccounts.length === 0 && !freeHandle && (
          <p className="mt-3 text-gray-600 text-sm">No saved {platformLabel} accounts yet — type a username above or add accounts on the Accounts page.</p>
        )}

      </div>

      {activeHandle && (
        <>
          {/* ── 0. Profile card ──────────────────────────────────────────────── */}
          {scanResult && !scanResult.blocked && (
            <SocialProfileCard result={scanResult} platform={platform} />
          )}

          {/* ── 1. Scan-result stats ─────────────────────────────────────────── */}

          {/* Instagram engagement stats */}
          {platform === 'instagram' && scanResult && !scanResult.blocked && scanResult.recentPosts && scanResult.recentPosts.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <StatCard label="Avg Likes"      value={scanResult.avgLikes !== undefined ? fmt(scanResult.avgLikes) : '—'} icon={Heart} iconColor="text-pink-400" iconBg="bg-pink-500/10" />
              <StatCard label="Avg Comments"   value={scanResult.avgComments !== undefined ? fmt(scanResult.avgComments) : '—'} icon={MessageSquare} iconColor="text-purple-400" iconBg="bg-purple-500/10" />
              <StatCard label="Eng. Rate"      value={scanResult.engagementRate !== undefined ? `${scanResult.engagementRate}%` : '—'} sub="(likes+comments)/followers" icon={TrendingUp} iconColor="text-green-400" iconBg="bg-green-500/10" />
              <StatCard label="Posts Analysed" value={String(scanResult.recentPosts.length)} icon={FileText} iconColor="text-blue-400" iconBg="bg-blue-500/10" />
            </div>
          )}

          {/* TikTok profile stats */}
          {platform === 'tiktok' && scanResult && !scanResult.blocked && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              <StatCard label="Followers"   value={fmt(scanResult.followers || 0)} icon={Users} iconColor="text-cyan-400" iconBg="bg-cyan-500/10" />
              <StatCard label="Following"   value={fmt(scanResult.following || 0)} icon={Users} iconColor="text-blue-400" iconBg="bg-blue-500/10" />
              <StatCard label="Videos"      value={fmt(scanResult.posts || 0)} icon={Play} iconColor="text-purple-400" iconBg="bg-purple-500/10" />
              <StatCard label="Total Likes" value={scanResult.likes !== undefined ? fmt(scanResult.likes) : '—'} icon={Heart} iconColor="text-pink-400" iconBg="bg-pink-500/10" />
              <StatCard label="Avg Views"   value={scanResult.avgViews !== undefined ? fmt(scanResult.avgViews) : '—'} icon={Play} iconColor="text-cyan-300" iconBg="bg-cyan-500/10" />
              <StatCard label="Eng. Rate"   value={scanResult.engagementRate !== undefined ? `${scanResult.engagementRate}%` : '—'} sub="(likes+comments)/followers" icon={TrendingUp} iconColor="text-green-400" iconBg="bg-green-500/10" />
            </div>
          )}

          {/* ── 2. Consistency calendar ──────────────────────────────────────── */}

          {platform === 'instagram' && (scanResult?.recentPosts?.length || persistedDates.length > 0) && (
            <PostingCalendar
              entries={scanResult?.recentPosts?.map(p => ({ ts: p.timestamp, title: p.caption?.slice(0, 100) || (p.isVideo ? 'Video' : 'Post'), url: p.url, score: p.likes, meta: `${fmt(p.likes)} likes · ${p.comments} comments` }))}
              persistedCounts={persistedDates}
              label="posts"
              onRescan={handleRescanWithLimit}
              rescanning={rescanning}
            />
          )}

          {platform === 'tiktok' && (videoData?.videos?.length || persistedDates.length > 0) && (
            <PostingCalendar
              entries={videoData?.videos?.map(v => ({ ts: v.createTime, title: v.description?.slice(0, 100) || 'Video', url: v.url, score: v.playCount, meta: `${fmt(v.playCount)} views · ${fmt(v.likeCount)} likes` }))}
              persistedCounts={persistedDates}
              label="videos"
              onRescan={handleRescanWithLimit}
              rescanning={rescanning}
            />
          )}

          {/* ── 3. Hashtag clouds ────────────────────────────────────────────── */}

          {platform === 'instagram' && scanResult && !scanResult.blocked && scanResult.topHashtags && scanResult.topHashtags.length > 0 && (
            <HashtagCloud hashtags={scanResult.topHashtags} accentColor="pink" />
          )}

          {platform === 'tiktok' && scanResult && !scanResult.blocked && scanResult.topHashtags && scanResult.topHashtags.length > 0 && (
            <HashtagCloud hashtags={scanResult.topHashtags} accentColor="cyan" />
          )}

          {/* ── 4. Content (posts / videos) ──────────────────────────────────── */}

          {/* TikTok recent videos grid (mirrors Instagram grid) */}
          {platform === 'tiktok' && scanResult && !scanResult.blocked && scanResult.videos && scanResult.videos.length > 0 && (
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2">
                <Play size={15} className="text-cyan-400" />
                <h3 className="font-semibold text-white text-sm">Recent Videos</h3>
                <span className="text-gray-600 text-xs ml-auto">{scanResult.videos.length} videos</span>
              </div>
              <div className="grid grid-cols-4 gap-0.5 p-0.5">
                {scanResult.videos.slice(0, 12).map((v: { id: string; url: string; cover: string; playCount: number; likeCount: number; commentCount: number; description: string }) => (
                  <a key={v.id} href={v.url} target="_blank" rel="noopener noreferrer"
                    className="relative group aspect-square bg-[#0a0c12] overflow-hidden">
                    {v.cover
                      ? <img src={proxyImg(v.cover)} alt="" className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                          onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                      : <div className="w-full h-full flex items-center justify-center text-gray-700"><Play size={20} /></div>
                    }
                    <div className="absolute top-1 right-1 bg-black/60 rounded px-1 py-0.5 flex items-center gap-0.5">
                      <Play size={8} className="text-white fill-white" />
                      <span className="text-white text-[10px]">{fmt(v.playCount)}</span>
                    </div>
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3 text-white text-xs">
                      <span className="flex items-center gap-0.5"><Heart size={10} className="fill-white" />{fmt(v.likeCount)}</span>
                      <span className="flex items-center gap-0.5"><MessageSquare size={10} />{fmt(v.commentCount)}</span>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Instagram recent posts grid */}
          {platform === 'instagram' && scanResult && !scanResult.blocked && scanResult.recentPosts && scanResult.recentPosts.length > 0 && (
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2">
                <FileText size={15} className="text-pink-400" />
                <h3 className="font-semibold text-white text-sm">Recent Posts</h3>
                <span className="text-gray-600 text-xs ml-auto">{scanResult.recentPosts.length} posts</span>
              </div>
              <div className="grid grid-cols-4 gap-0.5 p-0.5">
                {scanResult.recentPosts.slice(0, 12).map(post => (
                  <div key={post.id} className="relative group aspect-square bg-[#0a0c12] overflow-hidden">
                    <a href={post.url} target="_blank" rel="noopener noreferrer" className="block w-full h-full">
                      {post.thumb
                        ? <img src={proxyImg(post.thumb)} alt="" className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                            onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                        : <div className="w-full h-full flex items-center justify-center text-gray-700"><FileText size={20} /></div>
                      }
                    </a>
                    {post.isVideo && (
                      <div className="absolute top-1 right-1 bg-black/60 rounded px-1 py-0.5 flex items-center gap-0.5 pointer-events-none">
                        <Play size={8} className="text-white fill-white" />
                        <span className="text-white text-[10px]">{fmt(post.videoViews)}</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3 text-white text-xs pointer-events-none">
                      <span className="flex items-center gap-0.5"><Heart size={10} className="fill-white" />{fmt(post.likes)}</span>
                      <span className="flex items-center gap-0.5"><MessageSquare size={10} />{fmt(post.comments)}</span>
                    </div>
                    {post.isVideo && post.videoUrl && (
                      <button
                        onClick={() => triggerDownload(post.videoUrl!, (post.caption?.slice(0, 40) || `instagram_${post.id}`))}
                        className="absolute bottom-1 right-1 z-10 p-1 bg-black/70 hover:bg-black/90 rounded text-white transition-colors opacity-0 group-hover:opacity-100"
                        title="Download video">
                        <Download size={10} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TikTok video section */}
          {platform === 'tiktok' && (
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BarChart2 size={15} className="text-cyan-400" />
                  <h3 className="font-semibold text-white text-sm">Top Videos</h3>
                  {videoData && !videoData.blocked && (
                    <span className="text-gray-600 text-xs">
                      {videoData.videoCount} total · avg {fmt(videoData.avgViews)} views
                    </span>
                  )}
                </div>
                <button onClick={handleFetchVideos} disabled={fetchingVideos || !activeHandle}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white hover:border-cyan-600 text-xs font-medium transition-colors disabled:opacity-40">
                  {fetchingVideos
                    ? <><span className="w-3 h-3 border border-white/30 border-t-white rounded-full animate-spin" />Fetching…</>
                    : <><Zap size={12} />Fetch Live Videos</>}
                </button>
              </div>

              {!videoData && !fetchingVideos && (
                <div className="p-6 text-center">
                  <Play size={20} className="text-gray-700 mx-auto mb-2" />
                  <p className="text-gray-500 text-sm">Scan account to load real-time video data.</p>
                </div>
              )}

              {videoData?.blocked && (
                <div className="p-4 flex items-center gap-2">
                  <AlertTriangle size={14} className="text-yellow-400 shrink-0" />
                  <p className="text-gray-400 text-sm">{videoData.error || 'Could not fetch video data.'}</p>
                </div>
              )}

              {videoData && !videoData.blocked && videoData.videos.length > 0 && (() => {
                const cutoffSecs: Record<string, number> = { '7d': 604800, '30d': 2592000, '90d': 7776000, 'all': 0 }
                const cutoff = videoRange === 'all' ? 0 : Date.now() / 1000 - cutoffSecs[videoRange]
                const filteredVideos = videoRange === 'all' ? videoData.videos : videoData.videos.filter(v => (v.createTime || 0) >= cutoff)
                const maxViews0 = filteredVideos[0]?.playCount || 1
                return (
                <>
                <div className="px-5 py-3 border-b border-[#1a1d2e] flex items-center gap-2 flex-wrap">
                  <span className="text-gray-500 text-xs">Time range:</span>
                  {(['7d','30d','90d','all'] as const).map(r => (
                    <button key={r} onClick={() => setVideoRange(r)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${videoRange === r ? 'bg-cyan-600 text-white' : 'bg-[#0a0c12] border border-[#1a1d2e] text-gray-400 hover:text-white'}`}>
                      {r}
                    </button>
                  ))}
                  <span className="text-gray-600 text-xs ml-1">{filteredVideos.length} videos</span>
                </div>
                <div className="divide-y divide-[#1a1d2e]">
                  {filteredVideos.map((v, i) => {
                    const maxViews = maxViews0
                    const pct = maxViews > 0 ? Math.round((v.playCount / maxViews) * 100) : 0
                    return (
                      <div key={v.id} className="flex items-start gap-3 p-4 hover:bg-white/[0.02] transition-colors">
                        <span className={`text-sm font-bold shrink-0 w-5 text-right ${i === 0 ? 'text-yellow-400' : 'text-gray-600'}`}>
                          {i + 1}
                        </span>
                        {v.cover && (
                          <a href={v.url} target="_blank" rel="noopener noreferrer" className="shrink-0">
                            <img src={proxyImg(v.cover)} alt="" className="w-10 h-14 object-cover rounded-lg bg-[#0a0c12]"
                              onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                          </a>
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-white text-xs font-medium line-clamp-2 mb-1.5 leading-relaxed">
                            {v.description || <span className="text-gray-600 italic">No description</span>}
                          </p>
                          <div className="flex items-center gap-3 text-xs text-gray-500 mb-2">
                            <span className="flex items-center gap-1"><Play size={10} className="text-cyan-400" />{fmt(v.playCount)}</span>
                            <span className="flex items-center gap-1"><Heart size={10} className="text-pink-400" />{fmt(v.likeCount)}</span>
                            <span className="flex items-center gap-1"><MessageSquare size={10} />{fmt(v.commentCount)}</span>
                            <span className="ml-auto text-gray-700">{v.createTime ? new Date(v.createTime * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' }) : ''}</span>
                          </div>
                          <div className="h-1 bg-[#1a1d2e] rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${i === 0 ? 'bg-cyan-500' : 'bg-cyan-900'}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                        <div className="flex flex-col gap-1 shrink-0 mt-1">
                          <a href={v.url} target="_blank" rel="noopener noreferrer"
                            className="text-gray-700 hover:text-gray-400 transition-colors" title="Open on TikTok">
                            <ExternalLink size={12} />
                          </a>
                          {v.videoUrl && (
                            <button
                              onClick={() => triggerDownload(v.videoUrl!, (v.description?.slice(0, 40) || `tiktok_${v.id}`))}
                              className="text-gray-700 hover:text-cyan-400 transition-colors" title="Download video">
                              <Download size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
                </>
              )})()}
            </div>
          )}

          {/* ── 5. Posting heatmap ───────────────────────────────────────────── */}

          {/* Instagram posting heatmap */}
          {platform === 'instagram' && scanResult && !scanResult.blocked && scanResult.recentPosts && scanResult.recentPosts.length > 0 && (() => {
            const dowCounts = Array(7).fill(0)
            const hourCounts = Array(24).fill(0)
            for (const p of scanResult.recentPosts) {
              if (p.timestamp) {
                const d = new Date(p.timestamp * 1000)
                dowCounts[d.getDay()]++
                hourCounts[d.getHours()]++
              }
            }
            const maxDow  = Math.max(...dowCounts, 1)
            const maxHour = Math.max(...hourCounts, 1)
            const dayLabels = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
            return (
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2">
                  <Clock size={15} className="text-pink-400" />
                  <h3 className="font-semibold text-white text-sm">Posting Pattern</h3>
                  <span className="text-gray-600 text-xs ml-auto">{scanResult.recentPosts.length} recent posts</span>
                </div>
                <div className="p-5 grid grid-cols-2 gap-6">
                  <div>
                    <p className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-3">By Day of Week</p>
                    <div className="space-y-1.5">
                      {dayLabels.map((label, i) => (
                        <div key={label} className="flex items-center gap-2">
                          <span className="text-gray-500 text-xs w-7 shrink-0">{label}</span>
                          <div className="flex-1 h-4 bg-[#1a1d2e] rounded-full overflow-hidden">
                            <div className="h-full rounded-full bg-pink-600/70" style={{ width: `${Math.round((dowCounts[i] / maxDow) * 100)}%` }} />
                          </div>
                          <span className="text-gray-500 text-xs w-4 text-right shrink-0">{dowCounts[i]}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-3">By Hour (Local)</p>
                    <div className="grid grid-cols-12 gap-0.5">
                      {hourCounts.map((count, h) => (
                        <div key={h} title={`${h}:00 — ${count} post${count !== 1 ? 's' : ''}`}
                          className="flex flex-col items-center gap-0.5">
                          <div className="w-full rounded-sm" style={{ height: 40, background: count > 0 ? `rgba(236,72,153,${0.15 + 0.75 * count / maxHour})` : '#1a1d2e' }} />
                          {h % 6 === 0 && <span className="text-[8px] text-gray-700">{h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h-12}p`}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )
          })()}

          {/* TikTok posting heatmap — uses video createTime from fetched videos */}
          {platform === 'tiktok' && videoData && !videoData.blocked && videoData.videos.length > 0 && (() => {
            const dowCounts = Array(7).fill(0)
            const hourCounts = Array(24).fill(0)
            for (const v of videoData.videos) {
              if (v.createTime) {
                const d = new Date(v.createTime * 1000)
                dowCounts[d.getDay()]++
                hourCounts[d.getHours()]++
              }
            }
            const maxDow  = Math.max(...dowCounts, 1)
            const maxHour = Math.max(...hourCounts, 1)
            const dayLabels = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
            return (
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2">
                  <Clock size={15} className="text-cyan-400" />
                  <h3 className="font-semibold text-white text-sm">Posting Pattern</h3>
                  <span className="text-gray-600 text-xs ml-auto">{videoData.videos.length} videos analysed</span>
                </div>
                <div className="p-5 grid grid-cols-2 gap-6">
                  <div>
                    <p className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-3">By Day of Week</p>
                    <div className="space-y-1.5">
                      {dayLabels.map((label, i) => (
                        <div key={label} className="flex items-center gap-2">
                          <span className="text-gray-500 text-xs w-7 shrink-0">{label}</span>
                          <div className="flex-1 h-4 bg-[#1a1d2e] rounded-full overflow-hidden">
                            <div className="h-full rounded-full bg-cyan-600/70" style={{ width: `${Math.round((dowCounts[i] / maxDow) * 100)}%` }} />
                          </div>
                          <span className="text-gray-500 text-xs w-4 text-right shrink-0">{dowCounts[i]}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-3">By Hour (Local)</p>
                    <div className="grid grid-cols-12 gap-0.5">
                      {hourCounts.map((count, h) => (
                        <div key={h} title={`${h}:00 — ${count} video${count !== 1 ? 's' : ''}`}
                          className="flex flex-col items-center gap-0.5">
                          <div className="w-full rounded-sm" style={{ height: 40, background: count > 0 ? `rgba(6,182,212,${0.15 + 0.75 * count / maxHour})` : '#1a1d2e' }} />
                          {h % 6 === 0 && <span className="text-[8px] text-gray-700">{h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h-12}p`}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )
          })()}

          {/* ── 6. Growth history (saved accounts only) ─────────────────────── */}

          {hasAccount && latestSnap && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <StatCard label="Current Followers" value={fmt(latestSnap.followers)} sub={`as of ${new Date(latestSnap.created_at).toLocaleDateString()}`} icon={User} iconColor="text-purple-400" iconBg="bg-purple-500/10" />
              <StatCard label="7d Growth" value={prevWeekSnap ? `${latestSnap.followers - prevWeekSnap.followers >= 0 ? '+' : ''}${fmt(latestSnap.followers - prevWeekSnap.followers)}` : '—'} sub="vs 7 days ago" icon={TrendingUp} iconColor="text-green-400" iconBg="bg-green-500/10" />
              <StatCard label="30d Growth" value={prev30Snap ? `${latestSnap.followers - prev30Snap.followers >= 0 ? '+' : ''}${fmt(latestSnap.followers - prev30Snap.followers)}` : '—'} sub="vs 30 days ago" icon={Activity} iconColor="text-blue-400" iconBg="bg-blue-500/10" />
              <StatCard label="Snapshots" value={String(snapshots.length)} sub="data points tracked" icon={Clock} iconColor="text-orange-400" iconBg="bg-orange-500/10" />
            </div>
          )}
          {hasAccount && (loadingSnaps
            ? <div className="h-48 bg-[#0f1117] border border-[#1a1d2e] rounded-xl animate-pulse" />
            : <GrowthChart snapshots={snapshots} accountId={selectedId} />)}

          {/* ── 7. Manual Update — always at the bottom ─────────────────────── */}
          <ManualFormWithPrefill
            key={prefillKey}
            accountId={selectedId}
            platform={platform}
            prefill={prefillData}
            onSaved={onSnapshotSaved}
            selectedAccount={selected}
          />
        </>
      )}
    </div>
  )
}

// Wrapper that applies prefill after mount (key forces remount to re-apply)
function ManualFormWithPrefill({ accountId, platform, prefill, onSaved, selectedAccount, key: _key }: {
  accountId: string; platform: string
  prefill: Partial<ManualFormValues> | null
  onSaved: (s: Snapshot) => void
  selectedAccount?: Account
  key?: number
}) {
  return <ManualFormControlled accountId={accountId} platform={platform} initialValues={prefill} onSaved={onSaved} selectedAccount={selectedAccount} />
}

interface ManualFormValues {
  followers: string; following: string; posts: string
  bio: string; bioLink: string
}

const EMPTY_MANUAL: ManualFormValues = {
  followers: '', following: '', posts: '', bio: '', bioLink: '',
}

function ManualFormControlled({ accountId, platform, initialValues, onSaved, selectedAccount }: {
  accountId: string; platform: string
  initialValues: Partial<ManualFormValues> | null
  onSaved: (s: Snapshot) => void
  selectedAccount?: Account
}) {
  const canSave = !!accountId

  const [form, setForm] = useState<ManualFormValues>({
    ...EMPTY_MANUAL,
    followers: selectedAccount?.followers || '',
    ...initialValues,
  })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  const f = (k: keyof ManualFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.value }))
  const parseNum = (s: string) => parseInt(s.replace(/[^0-9]/g, '')) || 0

  const handleSave = async () => {
    if (!canSave) { setError('Select a saved account to save snapshots.'); return }
    if (!form.followers) { setError('Followers count is required.'); return }
    setSaving(true); setError('')
    try {
      // 1. Create follower snapshot (tracks growth over time)
      const res = await fetch('/api/snapshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account_id: accountId,
          followers:  parseNum(form.followers),
          following:  parseNum(form.following),
          posts:      parseNum(form.posts),
          bio:        form.bio     || null,
          bio_link:   form.bioLink || null,
        }),
      })
      const json = await res.json() as { snapshot?: Snapshot; error?: string }
      if (!res.ok) throw new Error(json.error || 'Save failed')

      // 2. Update followers on account record
      const supabase = createClient()
      await supabase.from('social_accounts').update({
        followers: form.followers,
      }).eq('id', accountId)

      onSaved(json.snapshot!)
      setSaved(true); setTimeout(() => setSaved(false), 3000)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save')
    } finally { setSaving(false) }
  }

  const ic = 'w-full px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600'
  const isTT = platform === 'tiktok'

  return (
    <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Save size={15} className="text-green-400" />
          <h3 className="font-semibold text-white text-sm">Manual Update</h3>
        </div>
        <span className="text-gray-600 text-xs">Saves a snapshot + updates account stats</span>
      </div>
      <div className="p-5 space-y-4">

        {/* Row 1: Core audience */}
        <div>
          <p className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-2">Audience</p>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Followers *</label>
              <input value={form.followers} onChange={f('followers')} placeholder="124200" className={ic} />
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Following</label>
              <input value={form.following} onChange={f('following')} placeholder="850" className={ic} />
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">{isTT ? 'Videos' : 'Posts'}</label>
              <input value={form.posts} onChange={f('posts')} placeholder="340" className={ic} />
            </div>
          </div>
        </div>

        {/* Row 2: Bio */}
        <div>
          <p className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-2">Profile</p>
          <div className="space-y-2">
            <textarea value={form.bio} onChange={f('bio')} rows={2} placeholder="Account bio..."
              className="w-full px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600 resize-none" />
            <input value={form.bioLink} onChange={f('bioLink')} placeholder="Bio link (https://...)" className={ic} />
          </div>
        </div>

        {error && <p className="text-red-400 text-sm">{error}</p>}
        <div className="flex items-center justify-between pt-1">
          {!canSave
            ? <p className="text-gray-600 text-xs flex items-center gap-1.5"><Link size={11} />Select a saved account above to save snapshots &amp; track growth.</p>
            : <span />
          }
          <button onClick={handleSave} disabled={saving || !canSave}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${saved ? 'bg-green-600 text-white' : 'bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-40'}`}>
            <Save size={13} />{saving ? 'Saving…' : saved ? 'Saved!' : 'Save Snapshot'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Reddit Tab ───────────────────────────────────────────────────────────────

function RedditTab({ accounts, accountParam }: { accounts: Account[]; accountParam: string | null }) {
  const [selectedId, setSelectedId]   = useState(accountParam || '')
  const [freeHandle, setFreeHandle]   = useState('')
  const [loading, setLoading]         = useState(false)
  const [progress, setProgress]       = useState(0)
  const [result, setResult]           = useState<RedditData | null>(null)
  const [error, setError]             = useState('')
  const [saving, setSaving]           = useState(false)
  const [saved, setSaved]             = useState(false)
  const [dateRange, setDateRange]     = useState<DateRange>('30d')
  const [copiedSub, setCopiedSub]     = useState<string | null>(null)
  const [followersInput, setFollowers]= useState('')
  const [scanAge, setScanAge]         = useState<string | null>(null)
  const [persistedDates, setPersistedDates] = useState<{ date: string; count: number }[]>([])
  const [loadingDirect, setLoadingDirect] = useState(false)

  const redditAccounts = accounts.filter(a => a.platform === 'reddit')
  const selectedAccount = redditAccounts.find(a => a.id === selectedId)
  const activeHandle = freeHandle.replace(/^@/, '').trim() || selectedAccount?.handle || ''
  const hasAccount = !!selectedId && !!selectedAccount

  useEffect(() => {
    if (!accountParam || accounts.length === 0) return
    setSelectedId(accountParam)
    const cached = loadScanFromStorage(accountParam)
    if (cached) { setResult(cached); setFollowers(fmt(cached.karma.total)); setScanAge(getScanAge(accountParam)) }
  }, [accountParam, accounts])

  useEffect(() => {
    if (!selectedId) { setPersistedDates([]); return }
    const supabase = createClient()
    supabase.from('account_post_dates').select('post_date,post_count').eq('account_id', selectedId)
      .then(({ data }) => setPersistedDates((data || []).map((r: { post_date: string; post_count: number }) => ({ date: r.post_date, count: r.post_count }))))
  }, [selectedId])

  const { filteredPosts, subreddits, peakHours, topPosts, stats, accountValue } = useMemo(() => {
    if (!result) return { filteredPosts: [], subreddits: [], topPosts: [], stats: null, peakHours: Array.from({ length: 24 }, (_, h) => ({ hour: h, count: 0 })), accountValue: 0 }
    const cutoff = Date.now() / 1000 - RANGE_SECONDS[dateRange]
    const fp = result.posts.filter(p => p.created >= cutoff)
    const rangeDays = RANGE_DAYS[dateRange]
    const uniqueDaySet = new Set(fp.map(p => toDateStr(p.created)))
    const uniqueDays = uniqueDaySet.size
    const avgScore = fp.length > 0 ? fp.reduce((s, p) => s + p.score, 0) / fp.length : 0
    const avgPerDay = fp.length / rangeDays
    const dayBuckets = [0, 0, 0, 0, 0, 0, 0]
    fp.forEach(p => dayBuckets[new Date(p.created * 1000).getDay()]++)
    const maxDayIdx = dayBuckets.indexOf(Math.max(...dayBuckets))
    const mostActiveDay = fp.length > 0 ? DAY_NAMES[maxDayIdx] : '—'
    const subMap: Record<string, number> = {}
    fp.forEach(p => { subMap[p.subreddit] = (subMap[p.subreddit] || 0) + 1 })
    const subs = Object.entries(subMap).map(([name, count]) => ({ name, count, pct: Math.round((count / Math.max(fp.length, 1)) * 100) })).sort((a, b) => b.count - a.count)
    const hm: Record<number, number> = {}; for (let i = 0; i < 24; i++) hm[i] = 0
    fp.forEach(p => { const h = new Date(p.created * 1000).getUTCHours(); hm[h]++ })
    const ph = Array.from({ length: 24 }, (_, h) => ({ hour: h, count: hm[h] }))
    const tp = [...fp].sort((a, b) => b.score - a.score).slice(0, 10)
    const posts30 = result.posts.filter(p => Date.now() / 1000 - p.created < 2592000)
    const ud30 = new Set(posts30.map(p => toDateStr(p.created))).size
    const av = Math.round(Math.min(result.karma.total / 50000, 1) * 400 + Math.min(posts30.length / 30, 1) * 300 + (ud30 / 30) * 300)
    return { filteredPosts: fp, subreddits: subs, peakHours: ph, topPosts: tp, stats: { uniqueDays, rangeDays, avgScore, avgPerDay, mostActiveDay }, accountValue: av }
  }, [result, dateRange])

  const maxHour = Math.max(...peakHours.map(h => h.count), 1)

  const RANGE_DAYS_MAP: Record<DateRange, number> = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 }

  const handleScan = async () => {
    if (!activeHandle) return
    setLoading(true); setError(''); setResult(null); setSaved(false); setProgress(10); setScanAge(null)
    // Slow ticker — high-volume accounts can take 10–30s to paginate
    const ticker = setInterval(() => setProgress(p => p < 75 ? p + 1.5 : p), 400)
    try {
      // Always fetch 90 days so the PostingCalendar has full data regardless of the stats range
      const res = await fetch(`/api/scrape/reddit?username=${encodeURIComponent(activeHandle)}&range=90`)
      const json = await res.json() as RedditData & { error?: string }
      clearInterval(ticker)
      if (!res.ok) { setError((json as { error?: string }).error || 'Scan failed.'); setProgress(0) }
      else {
        setProgress(100); setTimeout(() => setProgress(0), 500)
        setResult(json); setFollowers(fmt(json.karma.total)); saveScanToStorage(selectedId, json); setScanAge('just now')
        if (selectedId && json.posts && json.posts.length > 0) {
          upsertPostDates(selectedId, json.posts.map((p: { created: number }) => p.created), 'reddit')
        }
      }
    } catch { clearInterval(ticker); setError('Network error.'); setProgress(0) }
    finally { setLoading(false) }
  }

  const handleScanDirect = async () => {
    if (!activeHandle) return
    setLoadingDirect(true); setError(''); setResult(null); setSaved(false); setProgress(10); setScanAge(null)
    const ticker = setInterval(() => setProgress(p => p < 75 ? p + 1.5 : p), 400)
    try {
      const res = await fetch(`/api/scrape/reddit-direct?username=${encodeURIComponent(activeHandle)}&range=90`)
      const json = await res.json() as RedditData & { error?: string }
      clearInterval(ticker)
      if (!res.ok) { setError((json as { error?: string }).error || 'Scan failed.'); setProgress(0) }
      else {
        setProgress(100); setTimeout(() => setProgress(0), 500)
        setResult(json); setFollowers(fmt(json.karma.total)); saveScanToStorage(selectedId, json); setScanAge('just now')
        if (selectedId && json.posts && json.posts.length > 0) {
          upsertPostDates(selectedId, json.posts.map((p: { created: number }) => p.created), 'reddit')
        }
      }
    } catch { clearInterval(ticker); setError('Network error.'); setProgress(0) }
    finally { setLoadingDirect(false) }
  }

  const handleSave = async () => {
    if (!selectedId || !followersInput.trim()) return
    setSaving(true)
    const supabase = createClient()
    await supabase.from('social_accounts').update({ followers: followersInput.trim() }).eq('id', selectedId)
    setSaving(false); setSaved(true); setTimeout(() => setSaved(false), 3000)
  }

  const copySub = async (name: string) => { await copyText(`r/${name}`); setCopiedSub(name); setTimeout(() => setCopiedSub(null), 2000) }
  const copyAllSubs = async () => { await copyText(subreddits.map(s => `r/${s.name}`).join(', ')); setCopiedSub('__all__'); setTimeout(() => setCopiedSub(null), 2000) }

  return (
    <div className="space-y-5">
      {/* ── Scan bar — always at top ─────────────────────────────────────── */}
      <ScanBar
        handle={activeHandle}
        onScan={handleScan}
        loading={loading}
        disabled={!activeHandle}
        scanAge={scanAge}
        label={result ? 'Apify Scraper' : 'Apify Scraper'}
        onScanDirect={handleScanDirect}
        loadingDirect={loadingDirect}
      />

      <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
        <div className="flex gap-3 items-end">
          <div className="flex-1 space-y-2">
            {redditAccounts.length > 0 && (
              <>
                <label className="text-xs text-gray-400 block">Saved Reddit accounts</label>
                <div className="relative">
                  <select value={selectedId} onChange={e => {
                    const id = e.target.value; setSelectedId(id); setFreeHandle(''); setError(''); setSaved(false)
                    const c = id ? loadScanFromStorage(id) : null
                    if (c) { setResult(c); setFollowers(fmt(c.karma.total)); setScanAge(getScanAge(id)) }
                    else { setResult(null); setFollowers(''); setScanAge(null) }
                  }}
                    className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600 appearance-none pr-8">
                    <option value="">— choose a saved account —</option>
                    {redditAccounts.map(a => <option key={a.id} value={a.id}>{a.handle}{a.assigned_profile?.full_name ? ` · ${a.assigned_profile.full_name}` : ''}</option>)}
                  </select>
                  <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-px bg-[#1a1d2e]" />
                  <span className="text-gray-600 text-xs">or search any username</span>
                  <div className="flex-1 h-px bg-[#1a1d2e]" />
                </div>
              </>
            )}
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input value={freeHandle} onChange={e => { setFreeHandle(e.target.value); setSelectedId(''); setResult(null); setScanAge(null) }}
                onKeyDown={e => { if (e.key === 'Enter' && freeHandle.trim()) handleScan() }}
                placeholder="u/username or username"
                className="w-full pl-9 pr-4 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600" />
            </div>
          </div>
          {activeHandle && (
            <a href={profileUrl('reddit', activeHandle)} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white hover:border-gray-600 text-sm font-medium transition-colors whitespace-nowrap self-end">
              <Link2 size={14} />Open Profile
            </a>
          )}
        </div>

        {hasAccount && selectedAccount && (
          <div className="mt-3 flex items-center gap-4 text-xs text-gray-500 flex-wrap">
            {selectedAccount.assigned_profile?.full_name && <span className="flex items-center gap-1"><User size={11} className="text-purple-400" />Assigned to <span className="text-purple-400 font-medium ml-0.5">{selectedAccount.assigned_profile.full_name}</span></span>}
            {scanAge && <span>Last scan: <span className="text-gray-400">{scanAge}</span></span>}
          </div>
        )}
        {!hasAccount && scanAge && (
          <p className="mt-2 text-gray-500 text-xs">Last scan: <span className="text-gray-400">{scanAge}</span></p>
        )}

        {result && hasAccount && (
          <div className="mt-4 pt-4 border-t border-[#1a1d2e] flex items-center gap-3">
            <label className="text-xs text-gray-400 shrink-0">Save karma/followers count:</label>
            <input value={followersInput} onChange={e => setFollowers(e.target.value)} placeholder="e.g. 124.2K"
              className="flex-1 max-w-[180px] px-3 py-1.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-lg text-sm text-white focus:outline-none focus:border-purple-600" />
            <button onClick={handleSave} disabled={saving || !followersInput.trim()}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors ${saved ? 'bg-green-600 text-white' : 'bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-40'}`}>
              <Save size={13} />{saving ? 'Saving…' : saved ? 'Saved!' : 'Save'}
            </button>
          </div>
        )}
        {result && !hasAccount && (
          <p className="mt-3 text-gray-600 text-xs flex items-center gap-1.5"><Link size={11} />Select a saved account to save karma count &amp; track growth.</p>
        )}

        {/* Add to Accounts banner — shown when free-typed handle isn't in saved Reddit accounts */}
        {freeHandle.trim() && !redditAccounts.find(a => a.handle.toLowerCase() === freeHandle.replace(/^@?u\//, '').trim().toLowerCase()) && (
          <div className="mt-3 flex items-center gap-3 px-3 py-2.5 bg-purple-600/5 border border-purple-600/20 rounded-xl">
            <Info size={13} className="text-purple-400 shrink-0" />
            <span className="text-gray-400 text-xs flex-1"><span className="text-white font-medium">u/{freeHandle.replace(/^@?u\//, '').trim()}</span> isn&apos;t in your saved accounts.</span>
            <a href="/accounts"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0">
              + Add to Accounts
            </a>
          </div>
        )}

        {progress > 0 && (
          <div className="mt-3 space-y-1.5">
            <div className="h-1 bg-[#1a1d2e] rounded-full overflow-hidden">
              <div className="h-full bg-purple-500 rounded-full transition-all duration-300" style={{ width: `${progress}%` }} />
            </div>
            <p className="text-gray-600 text-[10px]">Fetching all posts — high-volume accounts may take up to 30s…</p>
          </div>
        )}
      </div>

      {error && <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 flex items-start gap-3"><AlertTriangle size={16} className="text-red-400 shrink-0 mt-0.5" /><p className="text-red-400 text-sm">{error}</p></div>}

      {result && (
        <>
          {(result.isSuspended || result.isShadowbanned) && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 flex items-center gap-3">
              <AlertTriangle size={16} className="text-red-400 shrink-0" />
              <p className="text-red-400 text-sm font-medium">{result.isShadowbanned ? 'This account appears to be shadowbanned.' : 'This account is suspended.'}</p>
            </div>
          )}

          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
            <div className="flex items-start gap-4">
              {result.icon ? <img src={result.icon} alt="" className="w-12 h-12 rounded-full bg-[#1a1d2e] shrink-0 object-cover" /> : <div className="w-12 h-12 rounded-full bg-orange-600/20 flex items-center justify-center text-orange-400 font-bold text-xl shrink-0">{result.username[0]?.toUpperCase()}</div>}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-white font-bold text-lg">u/{result.username}</h2>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${result.isSuspended ? 'bg-red-500/20 text-red-400' : result.isShadowbanned ? 'bg-yellow-500/20 text-yellow-400' : 'bg-green-500/20 text-green-400'}`}>{result.isSuspended ? 'Suspended' : result.isShadowbanned ? 'Shadowbanned' : 'Active'}</span>
                  {selectedAccount?.assigned_profile?.full_name && <span className="text-xs px-2 py-0.5 rounded-full bg-purple-600/15 border border-purple-600/20 text-purple-400 flex items-center gap-1"><User size={9} />{selectedAccount.assigned_profile.full_name}</span>}
                </div>
                <p className="text-gray-400 text-sm mt-0.5">Account age: {result.accountAge}</p>
                {result.bio && <p className="text-gray-500 text-xs mt-1 max-w-2xl">{result.bio}</p>}
                {result.bioLinks.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2 items-center">
                    <span className="text-xs text-gray-600">Links:</span>
                    {result.bioLinks.map(l => (
                      <div key={l.url} className="flex items-center gap-1">
                        <a href={l.url} target="_blank" rel="noopener noreferrer"
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-600/10 hover:bg-purple-600/20 border border-purple-600/20 text-purple-300 text-xs transition-colors max-w-[200px]">
                          <ExternalLink size={9} className="shrink-0" />
                          <span className="font-medium shrink-0">{l.label}</span>
                          <span className="text-purple-400/60 truncate">{l.url.replace(/^https?:\/\//, '').slice(0, 30)}</span>
                        </a>
                        <CopyChip url={l.url} />
                      </div>
                    ))}
                  </div>
                )}
                {result.bioLinks.length === 0 && <p className="text-xs text-gray-700 mt-2">No external links in bio.</p>}
              </div>
            </div>
          </div>

          {result.high_volume && (
            <div className="flex items-start gap-2.5 px-4 py-3 bg-yellow-500/8 border border-yellow-500/20 rounded-xl">
              <AlertTriangle size={14} className="text-yellow-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-yellow-300 text-xs font-medium">High-volume account — 1,000 post limit reached</p>
                <p className="text-yellow-500/80 text-xs mt-0.5">
                  Fetched {result.total_posts_fetched?.toLocaleString()} posts across {result.pages_fetched} pages.
                  {result.oldest_post_date && <> Data goes back to <span className="text-yellow-300 font-medium">{result.oldest_post_date}</span> — older posts not shown.</>}
                </p>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-gray-500 text-xs">Time range:</span>
            {(['24h','7d','30d','90d'] as DateRange[]).map(r => <button key={r} onClick={() => setDateRange(r)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${dateRange === r ? 'bg-purple-600 text-white' : 'bg-[#0f1117] border border-[#1a1d2e] text-gray-400 hover:text-white hover:border-gray-600'}`}>{r}</button>)}
            <span className="text-gray-600 text-xs ml-1">{filteredPosts.length} posts in window
              {result.total_posts_fetched ? ` (of ${result.total_posts_fetched.toLocaleString()} fetched)` : ` (of ${result.posts.length} fetched)`}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-4">
            <StatCard label="Total Karma" value={fmt(result.karma.total)} icon={Award} iconColor="text-orange-400" iconBg="bg-orange-500/10" />
            <StatCard label="Post Karma" value={fmt(result.karma.post)} icon={FileText} iconColor="text-blue-400" iconBg="bg-blue-500/10" />
            <StatCard label="Comment Karma" value={fmt(result.karma.comment)} icon={MessageSquare} iconColor="text-green-400" iconBg="bg-green-500/10" />
            <StatCard label="Account Age" value={result.accountAge} icon={Clock} iconColor="text-purple-400" iconBg="bg-purple-500/10" />
          </div>

          {stats && (
            <div className="grid grid-cols-4 gap-4">
              <StatCard label={`Posts (${dateRange})`} value={String(filteredPosts.length)} sub={`${stats.avgPerDay.toFixed(1)}/day avg`} icon={Activity} iconColor="text-cyan-400" iconBg="bg-cyan-500/10" />
              <StatCard label="Avg Post Score" value={fmt(stats.avgScore)} sub="upvotes per post" icon={TrendingUp} iconColor="text-yellow-400" iconBg="bg-yellow-500/10" />
              <StatCard label="Most Active Day" value={stats.mostActiveDay} sub="day of week" icon={Award} iconColor="text-pink-400" iconBg="bg-pink-500/10" />
              <StatCard label="Account Value" value={`${accountValue}/1000`} sub="karma+activity+consistency" icon={Zap} iconColor="text-purple-400" iconBg="bg-purple-500/10" />
            </div>
          )}

          <PostingCalendar
            entries={result.posts.map(p => ({ ts: p.created, title: p.title, url: p.url, score: p.score, meta: `r/${p.subreddit} · ${p.numComments} comments` }))}
            persistedCounts={persistedDates}
            label="posts"
          />

          <div className="grid grid-cols-2 gap-4">
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2"><Activity size={15} className="text-blue-400" /><h3 className="font-semibold text-white text-sm">Post Activity</h3></div>
              <div className="p-5 space-y-3">{(['24h','7d','30d','90d'] as DateRange[]).map(key => { const count = result.posts.filter(p => p.created >= Date.now()/1000 - RANGE_SECONDS[key]).length; return <div key={key} className="flex items-center justify-between"><span className="text-gray-400 text-sm">Last {key}</span><span className={`font-semibold text-sm ${dateRange === key ? 'text-purple-400' : 'text-white'}`}>{count} posts</span></div> })}</div>
            </div>
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center justify-between">
                <div className="flex items-center gap-2"><TrendingUp size={15} className="text-green-400" /><h3 className="font-semibold text-white text-sm">Top Subreddits</h3><span className="text-gray-500 text-xs">({dateRange} · {subreddits.length})</span></div>
                {subreddits.length > 0 && <button onClick={copyAllSubs} className="flex items-center gap-1 text-xs text-gray-400 hover:text-white transition-colors">{copiedSub === '__all__' ? <Check size={11} className="text-green-400" /> : <Copy size={11} />}Copy All</button>}
              </div>
              <div className="p-5 space-y-2 max-h-64 overflow-y-auto">{subreddits.length === 0 ? <p className="text-gray-500 text-sm">No data.</p> : subreddits.map(({ name, count, pct }) => <div key={name} className="flex items-center gap-2"><div className="flex-1 min-w-0 flex items-center gap-2"><span className="text-gray-300 text-xs truncate w-28 shrink-0">r/{name}</span><div className="flex-1 h-1.5 bg-[#1a1d2e] rounded-full overflow-hidden"><div className="h-full bg-orange-500 rounded-full" style={{ width: `${pct}%` }} /></div></div><span className="text-gray-500 text-xs w-14 text-right shrink-0">{count} ({pct}%)</span><button onClick={() => copySub(name)} className="shrink-0 text-gray-600 hover:text-gray-300 transition-colors ml-1">{copiedSub === name ? <Check size={11} className="text-green-400" /> : <Copy size={11} />}</button></div>)}</div>
            </div>
          </div>

          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2"><Clock size={15} className="text-purple-400" /><h3 className="font-semibold text-white text-sm">Peak Posting Hours</h3><span className="text-gray-500 text-xs ml-1">(UTC · {dateRange})</span></div>
            <div className="p-5">{filteredPosts.length === 0 ? <p className="text-gray-500 text-sm">No data.</p> : <ResponsiveContainer width="100%" height={160}><BarChart data={peakHours} margin={{ top: 0, right: 0, bottom: 0, left: -20 }}><XAxis dataKey="hour" tickFormatter={h => HOUR_LABELS[h]} tick={{ fill: '#6b7280', fontSize: 10 }} axisLine={false} tickLine={false} interval={2} /><YAxis tick={{ fill: '#6b7280', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} /><Tooltip cursor={{ fill: 'rgba(255,255,255,0.03)' }} contentStyle={{ background: '#0f1117', border: '1px solid #1a1d2e', borderRadius: 8, fontSize: 12 }} labelFormatter={h => `${HOUR_LABELS[h as number]} UTC`} formatter={(v: number) => [`${v} post${v !== 1 ? 's' : ''}`, '']} /><Bar dataKey="count" radius={[3, 3, 0, 0]} maxBarSize={24}>{peakHours.map(e => <Cell key={e.hour} fill={e.count === maxHour && maxHour > 0 ? '#a855f7' : '#6d28d9'} fillOpacity={e.count > 0 ? 1 : 0.2} />)}</Bar></BarChart></ResponsiveContainer>}</div>
          </div>

          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2"><Award size={15} className="text-yellow-400" /><h3 className="font-semibold text-white text-sm">Best Performing Posts</h3><span className="text-gray-500 text-xs ml-1">top 10 · {dateRange}</span></div>
            {topPosts.length === 0 ? <div className="p-5 text-gray-500 text-sm">No posts in this range.</div> : (
              <div className="divide-y divide-[#1a1d2e]">{topPosts.map((post, i) => (
                <div key={post.id} className="px-5 py-3 flex items-start gap-4 hover:bg-white/[0.02] transition-colors">
                  <span className="text-gray-600 text-sm font-mono w-5 shrink-0 mt-0.5">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <a href={post.url} target="_blank" rel="noopener noreferrer" className="text-white text-sm font-medium hover:text-purple-300 line-clamp-2 flex items-start gap-1.5">{post.title}<ExternalLink size={11} className="shrink-0 mt-0.5 opacity-50" /></a>
                    <div className="flex items-center gap-3 mt-1"><span className="text-orange-400 text-xs">r/{post.subreddit}</span><span className="text-gray-500 text-xs">{Math.round(post.upvoteRatio * 100)}% upvoted</span><span className="text-gray-500 text-xs">{post.numComments} comments</span><span className="text-gray-600 text-xs">{timeAgo(post.created)}</span></div>
                  </div>
                  <div className="text-right shrink-0"><span className="text-white font-bold text-sm">{fmt(post.score)}</span><p className="text-gray-500 text-xs">score</p></div>
                </div>
              ))}</div>
            )}
          </div>

        </>
      )}

      {!result && !error && !loading && (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="w-14 h-14 rounded-2xl bg-purple-700/10 flex items-center justify-center mb-4"><Search size={24} className="text-purple-400" /></div>
          <h3 className="text-white font-semibold mb-1">Select an account or type any Reddit username</h3>
          <p className="text-gray-500 text-sm max-w-xs">Previous scans load automatically when you select a saved account.</p>
        </div>
      )}
    </div>
  )
}

// ─── Scan All Accounts ────────────────────────────────────────────────────────

interface ScanAllState {
  running: boolean; current: number; total: number
  results: { handle: string; platform: string; success: boolean; followers?: number; error?: string }[]
}

// ─── Main Inner Component ─────────────────────────────────────────────────────

function ScraperInner() {
  const router       = useRouter()
  const searchParams = useSearchParams()
  const accountParam   = searchParams.get('account')
  const connectedParam = searchParams.get('connected')
  const oauthErrorParam = searchParams.get('oauth_error')

  const [accounts, setAccounts]   = useState<Account[]>([])
  const [tab, setTab]             = useState<MainTab>('reddit')
  const [scanAll, setScanAll]     = useState<ScanAllState>({ running: false, current: 0, total: 0, results: [] })
  const [oauthBanner, setOAuthBanner] = useState<{ type: 'success' | 'error'; msg: string } | null>(
    oauthErrorParam ? { type: 'error', msg: decodeURIComponent(oauthErrorParam) } : null
  )

  useEffect(() => {
    const supabase = createClient()
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }
      const { data } = await supabase
        .from('social_accounts')
        .select('id, handle, platform, growth_24h, growth_7d, followers, assigned_to, assigned_profile:assigned_to(id, full_name), onlyfans_url, fansly_url, linktree_url')
        .order('handle')
      if (data) setAccounts(data as unknown as Account[])
    }
    load()
  }, [router])

  // Auto-switch tab if ?account= or ?connected= param matches a non-reddit account
  useEffect(() => {
    const id = accountParam || connectedParam
    if (!id || accounts.length === 0) return
    const acc = accounts.find(a => a.id === id)
    if (!acc) return
    if (acc.platform !== 'reddit') setTab(acc.platform as MainTab)
    // Show success banner when coming back from OAuth
    if (connectedParam) {
      setOAuthBanner({ type: 'success', msg: `${acc.handle} connected successfully via Official API!` })
      setTimeout(() => setOAuthBanner(null), 6000)
    }
  }, [accountParam, connectedParam, accounts])

  const handleScanAll = async () => {
    const targets = accounts.filter(a => a.platform === 'instagram' || a.platform === 'tiktok')
    if (targets.length === 0) return
    setScanAll({ running: true, current: 0, total: targets.length, results: [] })

    for (const acc of targets) {
      const route = acc.platform === 'instagram' ? '/api/scrape/instagram' : '/api/scrape/tiktok'
      try {
        const res  = await fetch(`${route}?username=${encodeURIComponent(acc.handle)}`)
        const json = await res.json() as SocialScanResult
        if (!json.blocked && !json.error) {
          await fetch('/api/snapshots', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ account_id: acc.id, followers: json.followers || 0, following: json.following || 0, posts: json.posts || 0, bio: json.bio || null, bio_link: json.bioLink || null }),
          })
          setScanAll(p => ({ ...p, current: p.current + 1, results: [...p.results, { handle: acc.handle, platform: acc.platform, success: true, followers: json.followers }] }))
        } else {
          setScanAll(p => ({ ...p, current: p.current + 1, results: [...p.results, { handle: acc.handle, platform: acc.platform, success: false, error: 'Blocked' }] }))
        }
      } catch {
        setScanAll(p => ({ ...p, current: p.current + 1, results: [...p.results, { handle: acc.handle, platform: acc.platform, success: false, error: 'Error' }] }))
      }
    }
    setScanAll(p => ({ ...p, running: false }))
  }

  const socialCount = accounts.filter(a => a.platform === 'instagram' || a.platform === 'tiktok').length

  return (
    
      <main className="p-4 md:p-6 space-y-5">

        {/* OAuth redirect banner */}
        {oauthBanner && (
          <div className={`flex items-center gap-3 p-4 rounded-xl border text-sm ${oauthBanner.type === 'success' ? 'bg-green-500/10 border-green-500/20 text-green-300' : 'bg-red-500/10 border-red-500/20 text-red-300'}`}>
            {oauthBanner.type === 'success' ? <Check size={15} className="shrink-0 text-green-400" /> : <AlertTriangle size={15} className="shrink-0 text-red-400" />}
            <span>{oauthBanner.msg}</span>
            <button onClick={() => setOAuthBanner(null)} className="ml-auto text-gray-500 hover:text-gray-300 text-xs">Dismiss</button>
          </div>
        )}

        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-white">Account Intelligence</h1>
            <p className="text-gray-500 text-sm mt-0.5">Analytics & growth tracking for all platforms</p>
          </div>
          {socialCount > 0 && (
            <button onClick={handleScanAll} disabled={scanAll.running}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#1a1d2e] text-gray-300 hover:text-white hover:border-purple-600 text-sm font-semibold transition-colors disabled:opacity-50">
              {scanAll.running
                ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Scanning {scanAll.current}/{scanAll.total}…</>
                : <><RefreshCw size={14} />Scan All ({socialCount} accounts)</>}
            </button>
          )}
        </div>

        {/* Scan All progress */}
        {(scanAll.running || scanAll.results.length > 0) && (
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5 space-y-3">
            {scanAll.running && (
              <div>
                <div className="flex items-center justify-between mb-2"><span className="text-gray-400 text-sm">Scanning accounts…</span><span className="text-gray-500 text-xs">{scanAll.current}/{scanAll.total}</span></div>
                <div className="h-1.5 bg-[#1a1d2e] rounded-full overflow-hidden"><div className="h-full bg-purple-500 rounded-full transition-all duration-300" style={{ width: `${scanAll.total > 0 ? (scanAll.current/scanAll.total)*100 : 0}%` }} /></div>
              </div>
            )}
            {!scanAll.running && scanAll.results.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-white text-sm font-semibold">Scan complete — {scanAll.results.filter(r => r.success).length}/{scanAll.results.length} succeeded</span>
                  <button onClick={() => setScanAll({ running: false, current: 0, total: 0, results: [] })} className="text-gray-500 hover:text-gray-300 text-xs transition-colors">Clear</button>
                </div>
                <div className="grid grid-cols-3 gap-2 max-h-32 overflow-y-auto">
                  {scanAll.results.map((r, i) => (
                    <div key={i} className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs ${r.success ? 'bg-green-500/10 text-green-400' : 'bg-red-500/10 text-red-400'}`}>
                      {r.success ? <Check size={11} /> : <AlertTriangle size={11} />}
                      <span className="truncate">{r.handle}</span>
                      {r.success && r.followers !== undefined && <span className="ml-auto shrink-0">{fmt(r.followers)}</span>}
                      {!r.success && <span className="ml-auto shrink-0 opacity-70">{r.error}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Platform tabs */}
        <div className="overflow-x-auto pb-1">
        <div className="flex gap-1 bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-1 w-fit min-w-max">
          {([
            ['reddit', 'Reddit'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'],
            ['twitter', 'Twitter/X'], ['youtube', 'YouTube'], ['threads', 'Threads'],
          ] as [MainTab, string][]).map(([t, label]) => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-3 md:px-4 py-2 rounded-lg text-xs md:text-sm font-semibold transition-colors whitespace-nowrap ${tab === t ? 'bg-purple-600 text-white' : 'text-gray-400 hover:text-white'}`}>
              {label}
            </button>
          ))}
        </div>
        </div>

        {tab === 'reddit'    && <RedditTab accounts={accounts} accountParam={accountParam} />}
        {tab === 'instagram' && <SocialTab platform="instagram" accounts={accounts} initialAccountId={connectedParam && accounts.find(a => a.id === connectedParam)?.platform === 'instagram' ? connectedParam : accountParam && accounts.find(a => a.id === accountParam)?.platform === 'instagram' ? accountParam : undefined} />}
        {tab === 'tiktok'    && <SocialTab platform="tiktok" accounts={accounts} initialAccountId={connectedParam && accounts.find(a => a.id === connectedParam)?.platform === 'tiktok' ? connectedParam : accountParam && accounts.find(a => a.id === accountParam)?.platform === 'tiktok' ? accountParam : undefined} />}
        {tab === 'twitter'   && <TwitterTab accounts={accounts.filter(a => a.platform === 'twitter')} />}
        {tab === 'youtube'   && <YoutubeTab accounts={accounts.filter(a => a.platform === 'youtube')} />}
        {tab === 'threads'   && <ThreadsTab accounts={accounts.filter(a => a.platform === 'threads')} />}

      </main>
    
  )
}

// ─── Twitter Tab ──────────────────────────────────────────────────────────────

interface TwitterTweet {
  id?: string; text: string; url: string; createdAt?: string; timestamp?: number
  likes: number; retweets: number; replies?: number; quotes?: number; views?: number; bookmarks?: number
  lang?: string; isReply?: boolean; isQuote?: boolean; hashtags?: string[]
  // legacy compat
  link?: string; date?: string
}
interface TwitterResult {
  blocked: boolean; error?: string; username?: string; name?: string
  bio?: string; bioLink?: string; bioLinks?: string[]; followers?: number; following?: number
  tweets?: number; verified?: boolean; accountCreated?: string; avatar?: string
  recentTweets?: TwitterTweet[]; topTweets?: TwitterTweet[]
  topHashtags?: { tag: string; count: number }[]
  engagementRate?: number; avgLikes?: number; avgRetweets?: number; avgViews?: number
  source?: string
}

function TwitterTab({ accounts }: { accounts: Account[] }) {
  const [selectedId, setSelectedId] = useState('')
  const [query, setQuery]       = useState('')
  const [loading, setLoading]   = useState(false)
  const [result, setResult]     = useState<TwitterResult | null>(null)
  const [error, setError]       = useState('')
  const [copied, setCopied]     = useState(false)
  const [scanAge, setScanAge]   = useState<string | null>(null)

  const selected = accounts.find(a => a.id === selectedId)
  const activeHandle = query.replace(/^@/, '').trim() || selected?.handle || ''

  const scan = async (username?: string) => {
    const u = (username || activeHandle).replace(/^@/, '').trim()
    if (!u) return
    setLoading(true); setResult(null); setError('')
    try {
      const res = await fetch(`/api/scrape/twitter?username=${encodeURIComponent(u)}`)
      const data = await res.json() as TwitterResult
      setResult(data)
      if (data.blocked) setError('Could not retrieve profile — the account may be private or suspended.')
      else { saveScanTs(`trackify_twitter_scan_${u}`); setScanAge('just now') }
    } catch {
      setError('Request failed. Check your connection.')
    }
    setLoading(false)
  }

  const ratio = result?.followers && result.following
    ? (result.followers / Math.max(result.following, 1)).toFixed(1)
    : null

  return (
    <div className="space-y-4">
      {/* ── Scan bar — always at top ─────────────────────────────────────── */}
      <ScanBar
        handle={activeHandle}
        onScan={() => scan()}
        loading={loading}
        disabled={!activeHandle}
        scanAge={scanAge}
        label="Scan Account"
      />

      {/* Search */}
      <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5 space-y-3">
        <h2 className="font-semibold text-white">Twitter/X Account Intelligence</h2>
        {accounts.length > 0 && (
          <>
            <label className="text-xs text-gray-400 block">Saved Twitter/X accounts</label>
            <div className="relative">
              <select value={selectedId} onChange={e => {
                const id = e.target.value; setSelectedId(id); setQuery(''); setResult(null); setError(''); setScanAge(null)
                if (id) {
                  const acc = accounts.find(a => a.id === id)
                  if (acc) scan(acc.handle)
                }
              }}
                className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-sky-600 appearance-none pr-8">
                <option value="">— choose a saved account —</option>
                {accounts.map(a => <option key={a.id} value={a.id}>{a.handle}{a.assigned_profile?.full_name ? ` · ${a.assigned_profile.full_name}` : ''}</option>)}
              </select>
              <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 h-px bg-[#1a1d2e]" />
              <span className="text-gray-600 text-xs">or search any username</span>
              <div className="flex-1 h-px bg-[#1a1d2e]" />
            </div>
          </>
        )}
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input value={query} onChange={e => { setQuery(e.target.value); setSelectedId('') }}
            onKeyDown={e => e.key === 'Enter' && scan()}
            placeholder="@username or username"
            className="w-full pl-9 pr-4 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-sky-600" />
        </div>
        {selected?.assigned_profile?.full_name && (
          <p className="text-xs text-gray-500 flex items-center gap-1"><User size={11} className="text-purple-400" />Assigned to <span className="text-purple-400 font-medium ml-0.5">{selected.assigned_profile.full_name}</span></p>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-3 px-5 py-4 bg-red-500/5 border border-red-500/20 rounded-xl">
          <AlertTriangle size={16} className="text-red-400 shrink-0" />
          <p className="text-red-300 text-sm">{error}</p>
        </div>
      )}

      {loading && (
        <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-8 flex items-center justify-center gap-3">
          <div className="w-5 h-5 border-2 border-purple-600 border-t-transparent rounded-full animate-spin" />
          <span className="text-gray-400 text-sm">Fetching Twitter/X profile…</span>
        </div>
      )}

      {result && !result.blocked && (
        <>
          {/* Profile card */}
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
            <div className="flex items-start gap-4">
              {result.avatar ? (
                <img src={proxyImg(result.avatar)} alt={result.name || ''} className="w-16 h-16 rounded-full object-cover border-2 border-[#1a1d2e] shrink-0"
                  onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
              ) : (
                <div className="w-16 h-16 rounded-full bg-sky-500/10 text-sky-400 flex items-center justify-center text-xl font-bold shrink-0">
                  {result.name ? result.name[0].toUpperCase() : '?'}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-white font-bold text-lg">{result.name || result.username}</span>
                  {result.verified && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400 border border-sky-500/20">Verified</span>
                  )}
                </div>
                <p className="text-gray-500 text-sm">@{result.username}</p>
                {result.bio && <p className="text-gray-300 text-sm mt-2 leading-relaxed">{result.bio}</p>}
                {result.bioLink && (
                  <div className="mt-2">
                    <CopyChip url={result.bioLink} />
                  </div>
                )}
                {result.accountCreated && (
                  <p className="text-gray-600 text-xs mt-2">
                    Joined {new Date(result.accountCreated).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <StatCard label="Followers"   value={fmt(result.followers || 0)} icon={Users} iconColor="text-sky-400" iconBg="bg-sky-500/10" />
            <StatCard label="Following"   value={fmt(result.following || 0)} icon={Users} iconColor="text-blue-400" iconBg="bg-blue-500/10" />
            <StatCard label="Tweets"      value={fmt(result.tweets || 0)} icon={MessageSquare} iconColor="text-purple-400" iconBg="bg-purple-500/10" />
            <StatCard label="Avg Likes"   value={result.avgLikes !== undefined ? fmt(result.avgLikes) : '—'} icon={Heart} iconColor="text-pink-400" iconBg="bg-pink-500/10" />
            <StatCard label="Avg Views"   value={result.avgViews !== undefined ? fmt(result.avgViews) : '—'} icon={Eye} iconColor="text-cyan-400" iconBg="bg-cyan-500/10" />
            <StatCard label="Eng. Rate"   value={result.engagementRate !== undefined ? `${result.engagementRate}%` : (ratio ? `${ratio}:1` : '—')} sub={result.engagementRate !== undefined ? '(likes+rts)/followers' : 'followers/following'} icon={TrendingUp} iconColor="text-green-400" iconBg="bg-green-500/10" />
          </div>

          {/* Consistency calendar */}
          {result.recentTweets && result.recentTweets.length > 0 && (
            <PostingCalendar
              entries={result.recentTweets.map(t => ({
                ts: t.timestamp || (t.createdAt ? Math.floor(new Date(t.createdAt).getTime() / 1000) : t.date ? Math.floor(new Date(t.date).getTime() / 1000) : 0),
                title: t.text?.slice(0, 100),
                url:   t.url || t.link,
                score: t.likes,
                meta:  `${fmt(t.likes)} likes · ${fmt(t.retweets)} retweets${t.views ? ` · ${fmt(t.views)} views` : ''}`,
              })).filter(e => e.ts > 0)}
              label="tweets"
            />
          )}

          {/* Hashtag cloud */}
          {result.topHashtags && result.topHashtags.length > 0 && (
            <HashtagCloud hashtags={result.topHashtags} accentColor="purple" />
          )}

          {/* Top tweets */}
          {(result.topTweets || result.recentTweets) && ((result.topTweets || result.recentTweets) || []).length > 0 && (
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2">
                <Award size={15} className="text-sky-400" />
                <h3 className="font-semibold text-white text-sm">Top Tweets</h3>
                <span className="text-gray-600 text-xs ml-auto">by likes · via {result.source}</span>
              </div>
              <div className="divide-y divide-[#1a1d2e]">
                {(result.topTweets || result.recentTweets || []).slice(0, 10).map((t, i) => (
                  <div key={t.id || i} className="p-4 hover:bg-white/[0.02] transition-colors">
                    <div className="flex items-start gap-3">
                      <span className={`text-sm font-bold shrink-0 w-5 text-right mt-0.5 ${i === 0 ? 'text-yellow-400' : 'text-gray-600'}`}>{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-gray-300 text-sm leading-relaxed mb-2">{t.text}</p>
                        <div className="flex items-center flex-wrap gap-3 text-xs text-gray-600">
                          <span className="flex items-center gap-1"><Heart size={11} className="text-pink-500" />{fmt(t.likes)}</span>
                          <span className="flex items-center gap-1"><RefreshCw size={11} className="text-green-500" />{fmt(t.retweets)}</span>
                          {t.replies !== undefined && <span className="flex items-center gap-1"><MessageSquare size={11} />{fmt(t.replies)}</span>}
                          {t.views !== undefined && t.views > 0 && <span className="flex items-center gap-1"><Eye size={11} className="text-sky-500" />{fmt(t.views)}</span>}
                          {(t.createdAt || t.date) && (
                            <span className="text-gray-700">{new Date((t.createdAt || t.date)!).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' })}</span>
                          )}
                          {(t.url || t.link) && (
                            <a href={t.url || t.link} target="_blank" rel="noopener noreferrer" className="ml-auto text-sky-600 hover:text-sky-400 transition-colors">
                              <ExternalLink size={11} />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Posting heatmap */}
          {result.recentTweets && result.recentTweets.length > 0 && (() => {
            const dowCounts = Array(7).fill(0)
            const hourCounts = Array(24).fill(0)
            for (const t of result.recentTweets) {
              const ts = t.timestamp || (t.createdAt ? Math.floor(new Date(t.createdAt).getTime() / 1000) : t.date ? Math.floor(new Date(t.date).getTime() / 1000) : 0)
              if (ts) { const d = new Date(ts * 1000); dowCounts[d.getDay()]++; hourCounts[d.getHours()]++ }
            }
            const maxDow = Math.max(...dowCounts, 1); const maxHour = Math.max(...hourCounts, 1)
            const dayLabels = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
            return (
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2">
                  <Clock size={15} className="text-sky-400" />
                  <h3 className="font-semibold text-white text-sm">Posting Pattern</h3>
                  <span className="text-gray-600 text-xs ml-auto">{result.recentTweets.length} tweets analysed</span>
                </div>
                <div className="p-5 grid grid-cols-2 gap-6">
                  <div>
                    <p className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-3">By Day of Week</p>
                    <div className="space-y-1.5">
                      {dayLabels.map((label, i) => (
                        <div key={label} className="flex items-center gap-2">
                          <span className="text-gray-500 text-xs w-7 shrink-0">{label}</span>
                          <div className="flex-1 h-4 bg-[#1a1d2e] rounded-full overflow-hidden">
                            <div className="h-full rounded-full bg-sky-600/70" style={{ width: `${Math.round((dowCounts[i] / maxDow) * 100)}%` }} />
                          </div>
                          <span className="text-gray-500 text-xs w-4 text-right shrink-0">{dowCounts[i]}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-3">By Hour (Local)</p>
                    <div className="grid grid-cols-12 gap-0.5">
                      {hourCounts.map((count, h) => (
                        <div key={h} title={`${h}:00 — ${count} tweet${count !== 1 ? 's' : ''}`} className="flex flex-col items-center gap-0.5">
                          <div className="w-full rounded-sm" style={{ height: 40, background: count > 0 ? `rgba(14,165,233,${0.15 + 0.75 * count / maxHour})` : '#1a1d2e' }} />
                          {h % 6 === 0 && <span className="text-[8px] text-gray-700">{h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h-12}p`}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )
          })()}
        </>
      )}

      {/* Manual input fallback */}
      {!result && !loading && (
        <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
          <p className="text-gray-500 text-sm text-center py-4">
            Enter a Twitter/X username above to scan the profile.
            <br />
            <span className="text-gray-600 text-xs mt-1 block">Works without an API key using the public syndication endpoint.</span>
          </p>
        </div>
      )}
    </div>
  )
}

// ─── YouTube Tab (manual-input only) ─────────────────────────────────────────

function YoutubeTab({ accounts }: { accounts: Account[] }) {
  const [selectedId, setSelectedId] = useState('')
  const [freeHandle, setFreeHandle] = useState('')
  const [form, setForm] = useState({ subscribers: '', videos: '', totalViews: '', channelUrl: '' })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [snapshots, setSnapshots] = useState<Snapshot[]>([])

  const selected = accounts.find(a => a.id === selectedId)
  const activeHandle = freeHandle.replace(/^@/, '').trim() || selected?.handle || ''
  const canSave = !!selectedId

  useEffect(() => {
    if (!selectedId) { setSnapshots([]); return }
    fetch(`/api/snapshots?account_id=${selectedId}`)
      .then(r => r.json()).then((j: { snapshots?: Snapshot[] }) => setSnapshots(j.snapshots || []))
      .catch(() => setSnapshots([]))
  }, [selectedId])

  const ic = 'w-full px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-red-600'

  const handleSave = async () => {
    if (!canSave || (!form.subscribers && !form.totalViews)) return
    setSaving(true)
    try {
      await fetch('/api/snapshots', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account_id: selectedId, followers: parseInt(form.subscribers.replace(/\D/g,''))||0, posts: parseInt(form.videos.replace(/\D/g,''))||0 }),
      })
      const supabase = createClient()
      await supabase.from('social_accounts').update({
        followers: form.subscribers || null,
        total_views: parseInt(form.totalViews.replace(/\D/g,''))||null,
        channel_url: form.channelUrl || null,
      }).eq('id', selectedId)
      setSaved(true); setTimeout(() => setSaved(false), 3000)
    } finally { setSaving(false) }
  }

  const ytHandle = freeHandle.replace(/^@/, '').trim() || selected?.handle || ''
  const ytScanAge = ytHandle ? loadScanTs(`trackify_youtube_saved_${ytHandle}`) : null

  return (
    <div className="space-y-5">
      <div className="bg-[#0f1117] border border-purple-600/10 rounded-xl px-5 py-4 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-white text-sm font-semibold truncate">
            {ytHandle ? <><span className="text-gray-500 font-normal">@</span>{ytHandle}</> : <span className="text-gray-500">No channel selected</span>}
          </p>
          <p className="text-gray-600 text-xs mt-0.5">{ytScanAge ? <>Last saved: <span className="text-gray-400">{ytScanAge}</span></> : 'No auto-scan — update manually below'}</p>
        </div>
        <span className="text-xs text-gray-600 bg-[#1a1d2e] px-3 py-1.5 rounded-xl">Manual only</span>
      </div>

      <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-red-500/20 flex items-center justify-center shrink-0">
            <Activity size={15} className="text-red-400" />
          </div>
          <div>
            <h2 className="text-white font-semibold">YouTube Channel Stats</h2>
            <p className="text-gray-500 text-xs">Manual input — auto-scraping not available for YouTube</p>
          </div>
        </div>
        {accounts.length > 0 && (
          <>
            <div className="relative">
              <select value={selectedId} onChange={e => { setSelectedId(e.target.value); setFreeHandle('') }}
                className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-red-600 appearance-none pr-8">
                <option value="">— choose a saved account —</option>
                {accounts.map(a => <option key={a.id} value={a.id}>{a.handle}</option>)}
              </select>
              <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 h-px bg-[#1a1d2e]" />
              <span className="text-gray-600 text-xs">or enter any channel handle</span>
              <div className="flex-1 h-px bg-[#1a1d2e]" />
            </div>
          </>
        )}
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input value={freeHandle} onChange={e => { setFreeHandle(e.target.value); setSelectedId('') }}
            placeholder="@channelhandle"
            className="w-full pl-9 pr-4 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-red-600" />
        </div>
        {activeHandle && (
          <a href={`https://youtube.com/@${activeHandle}`} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-xs text-red-400 hover:text-red-300 transition-colors w-fit">
            <ExternalLink size={11} />Open youtube.com/@{activeHandle}
          </a>
        )}
        {accounts.length === 0 && !freeHandle && <p className="text-gray-600 text-sm">Type a channel handle above or add YouTube accounts on the Accounts page.</p>}
      </div>

      {activeHandle && (
        <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2">
            <Save size={14} className="text-green-400" />
            <h3 className="text-white font-semibold text-sm">Update Stats — @{activeHandle}</h3>
          </div>
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Subscribers</label>
                <input value={form.subscribers} onChange={e => setForm(f=>({...f,subscribers:e.target.value}))} placeholder="e.g. 124000" className={ic} />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Videos</label>
                <input value={form.videos} onChange={e => setForm(f=>({...f,videos:e.target.value}))} placeholder="e.g. 340" className={ic} />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Total Views (lifetime)</label>
                <input value={form.totalViews} onChange={e => setForm(f=>({...f,totalViews:e.target.value}))} placeholder="e.g. 4200000" className={ic} />
              </div>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1 block">Channel URL</label>
              <input value={form.channelUrl} onChange={e => setForm(f=>({...f,channelUrl:e.target.value}))} placeholder="https://youtube.com/@channel" className={ic} />
            </div>
            <div className="flex items-center justify-between">
              {!canSave && <p className="text-gray-600 text-xs flex items-center gap-1.5"><Link size={11} />Select a saved account to save snapshots &amp; track growth.</p>}
              <button onClick={handleSave} disabled={saving || !canSave}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-colors ml-auto ${saved ? 'bg-green-600 text-white' : 'bg-red-600 hover:bg-red-700 text-white disabled:opacity-40'}`}>
                <Save size={13} />{saving ? 'Saving…' : saved ? 'Saved!' : 'Save Snapshot'}
              </button>
            </div>
          </div>
        </div>
      )}

      {canSave && snapshots.length > 0 && (
        <GrowthChart snapshots={snapshots} accountId={selectedId} />
      )}
    </div>
  )
}

// ─── Threads Tab (manual-input only) ─────────────────────────────────────────

function ThreadsTab({ accounts }: { accounts: Account[] }) {
  const [selectedId, setSelectedId] = useState('')
  const [freeHandle, setFreeHandle] = useState('')
  const [form, setForm] = useState({ followers: '', posts: '', bio: '', bioLink: '' })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [snapshots, setSnapshots] = useState<Snapshot[]>([])

  const selected = accounts.find(a => a.id === selectedId)
  const activeHandle = freeHandle.replace(/^@/, '').trim() || selected?.handle || ''
  const canSave = !!selectedId

  useEffect(() => {
    if (!selectedId) { setSnapshots([]); return }
    fetch(`/api/snapshots?account_id=${selectedId}`)
      .then(r => r.json()).then((j: { snapshots?: Snapshot[] }) => setSnapshots(j.snapshots || []))
      .catch(() => setSnapshots([]))
  }, [selectedId])

  const ic = 'w-full px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-gray-600'

  const handleSave = async () => {
    if (!canSave || !form.followers) return
    setSaving(true)
    try {
      await fetch('/api/snapshots', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          account_id: selectedId,
          followers: parseInt(form.followers.replace(/\D/g,''))||0,
          posts: parseInt(form.posts.replace(/\D/g,''))||0,
          bio: form.bio || null, bio_link: form.bioLink || null,
        }),
      })
      const supabase = createClient()
      await supabase.from('social_accounts').update({ followers: form.followers }).eq('id', selectedId)
      setSaved(true); setTimeout(() => setSaved(false), 3000)
    } finally { setSaving(false) }
  }

  const thHandle = freeHandle.replace(/^@/, '').trim() || selected?.handle || ''
  const thScanAge = thHandle ? loadScanTs(`trackify_threads_saved_${thHandle}`) : null

  return (
    <div className="space-y-5">
      <div className="bg-[#0f1117] border border-purple-600/10 rounded-xl px-5 py-4 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-white text-sm font-semibold truncate">
            {thHandle ? <><span className="text-gray-500 font-normal">@</span>{thHandle}</> : <span className="text-gray-500">No account selected</span>}
          </p>
          <p className="text-gray-600 text-xs mt-0.5">{thScanAge ? <>Last saved: <span className="text-gray-400">{thScanAge}</span></> : 'No auto-scan — update manually below'}</p>
        </div>
        <span className="text-xs text-gray-600 bg-[#1a1d2e] px-3 py-1.5 rounded-xl">Manual only</span>
      </div>

      <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gray-500/20 flex items-center justify-center shrink-0">
            <Users size={15} className="text-gray-300" />
          </div>
          <div>
            <h2 className="text-white font-semibold">Threads Account Stats</h2>
            <p className="text-gray-500 text-xs">Manual input — Threads has no public API</p>
          </div>
        </div>
        {accounts.length > 0 && (
          <>
            <div className="relative">
              <select value={selectedId} onChange={e => { setSelectedId(e.target.value); setFreeHandle('') }}
                className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-gray-600 appearance-none pr-8">
                <option value="">— choose a saved account —</option>
                {accounts.map(a => <option key={a.id} value={a.id}>{a.handle}</option>)}
              </select>
              <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 h-px bg-[#1a1d2e]" />
              <span className="text-gray-600 text-xs">or enter any username</span>
              <div className="flex-1 h-px bg-[#1a1d2e]" />
            </div>
          </>
        )}
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input value={freeHandle} onChange={e => { setFreeHandle(e.target.value); setSelectedId('') }}
            placeholder="@username"
            className="w-full pl-9 pr-4 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-gray-600" />
        </div>
        {activeHandle && (
          <a href={`https://www.threads.net/@${activeHandle}`} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-gray-300 transition-colors w-fit">
            <ExternalLink size={11} />Open threads.net/@{activeHandle}
          </a>
        )}
        {accounts.length === 0 && !freeHandle && <p className="text-gray-600 text-sm">Type a username above or add Threads accounts on the Accounts page.</p>}
      </div>

      {activeHandle && (
        <>
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#1a1d2e] flex items-center gap-2">
              <Save size={14} className="text-green-400" />
              <h3 className="text-white font-semibold text-sm">Manual Update — @{activeHandle}</h3>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Followers *</label>
                  <input value={form.followers} onChange={e => setForm(f=>({...f,followers:e.target.value}))} placeholder="e.g. 48500" className={ic} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 mb-1 block">Posts</label>
                  <input value={form.posts} onChange={e => setForm(f=>({...f,posts:e.target.value}))} placeholder="e.g. 120" className={ic} />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Bio</label>
                <textarea value={form.bio} onChange={e => setForm(f=>({...f,bio:e.target.value}))} rows={2} placeholder="Account bio..."
                  className="w-full px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-gray-600 resize-none" />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Bio Link</label>
                <input value={form.bioLink} onChange={e => setForm(f=>({...f,bioLink:e.target.value}))} placeholder="https://..." className={ic} />
              </div>
              <div className="flex items-center justify-between">
                {!canSave && <p className="text-gray-600 text-xs flex items-center gap-1.5"><Link size={11} />Select a saved account to save snapshots &amp; track growth.</p>}
                <button onClick={handleSave} disabled={saving || !form.followers || !canSave}
                  className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-colors ml-auto ${saved ? 'bg-green-600 text-white' : 'bg-gray-600 hover:bg-gray-700 text-white disabled:opacity-40'}`}>
                  <Save size={13} />{saving ? 'Saving…' : saved ? 'Saved!' : 'Save Snapshot'}
                </button>
              </div>
            </div>
          </div>
          {canSave && snapshots.length > 0 && <GrowthChart snapshots={snapshots} accountId={selectedId} />}
        </>
      )}
    </div>
  )
}

export default function ScraperPage() {
  return <Suspense><ScraperInner /></Suspense>
}
