'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import dynamic from 'next/dynamic'
import {
  Sparkles, Copy, Check, ChevronDown, Camera, Bird,
  RefreshCw, AlertCircle, Music, Hash, Zap, Search,
} from 'lucide-react'

const RedditSubTab = dynamic(() => import('./RedditSubTab'), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center py-12 text-gray-600 text-sm gap-2">
      <RefreshCw size={14} className="animate-spin" />Loading Reddit tools…
    </div>
  ),
})

// ── Types ─────────────────────────────────────────────────────────────────────

type Tab = 'reddit' | 'instagram' | 'tiktok' | 'twitter'

interface Model {
  id: string
  name: string
  photo_url: string | null
}

interface SocialAccount {
  id: string
  platform: string
  handle: string
  model_id: string | null
}

interface Caption {
  caption: string
  topic?: string
  inspiration?: string
  hook?: string
  charCount?: number
}

interface AudioRec {
  strategy: string
  reason: string
}

interface AIResult {
  captions: Caption[]
  hashtags: string[]
  audioRecommendations?: AudioRec[]
  trendingTitles?: string[]
  topMusic?: string[]
  stats?: {
    followers?: number
    avgLikes?: number
    avgComments?: number
    avgRetweets?: number
    avgViews?: number
    engagementRate?: number
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}

function initials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || '?'
}

// ── CopyButton ────────────────────────────────────────────────────────────────

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <button
      onClick={copy}
      className="p-1.5 rounded-lg text-gray-500 hover:text-purple-400 hover:bg-purple-500/10 transition-all"
      title="Copy"
    >
      {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
    </button>
  )
}

// ── SkeletonCard ──────────────────────────────────────────────────────────────

function SkeletonCard() {
  return (
    <div className="bg-[#13151f] border border-[#1a1d2e] rounded-xl p-4 animate-pulse">
      <div className="h-3 bg-[#1a1d2e] rounded w-3/4 mb-2" />
      <div className="h-3 bg-[#1a1d2e] rounded w-1/2 mb-2" />
      <div className="h-3 bg-[#1a1d2e] rounded w-2/3" />
    </div>
  )
}

// ── HashtagPack ───────────────────────────────────────────────────────────────

function HashtagPack({ tags }: { tags: string[] }) {
  const [copied, setCopied] = useState(false)
  if (!tags.length) return null
  const text = tags.map(t => `#${t.replace(/^#/, '')}`).join(' ')
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div className="bg-[#13151f] border border-[#1a1d2e] rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Hash size={15} className="text-purple-400" />
          <span className="text-sm font-semibold text-white">Hashtag Pack</span>
          <span className="text-xs text-gray-500">({tags.length} tags)</span>
        </div>
        <button
          onClick={copy}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-gray-400 hover:text-purple-400 hover:bg-purple-500/10 border border-[#1a1d2e] transition-all"
        >
          {copied ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
          {copied ? 'Copied!' : 'Copy all'}
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {tags.map((tag, i) => (
          <span key={i} className="px-2 py-0.5 rounded-full text-xs bg-purple-500/10 text-purple-400 border border-purple-500/20">
            #{tag.replace(/^#/, '')}
          </span>
        ))}
      </div>
    </div>
  )
}

// ── CaptionCard ───────────────────────────────────────────────────────────────

function CaptionCard({ caption, meta, index }: { caption: Caption; meta?: string; index: number }) {
  return (
    <div className="bg-[#13151f] border border-[#1a1d2e] rounded-xl p-4 group">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-5 h-5 rounded-full bg-purple-600/20 border border-purple-600/30 flex items-center justify-center text-[10px] font-bold text-purple-400">
              {index + 1}
            </span>
            {meta && (
              <span className="text-[11px] text-gray-500 truncate">{meta}</span>
            )}
            {caption.charCount !== undefined && (
              <span className={`ml-auto text-[11px] font-mono ${caption.charCount > 260 ? 'text-red-400' : 'text-gray-600'}`}>
                {caption.charCount}/280
              </span>
            )}
          </div>
          <p className="text-sm text-gray-200 leading-relaxed">{caption.caption}</p>
        </div>
        <CopyButton text={caption.caption} />
      </div>
    </div>
  )
}

// ── StatBadge ─────────────────────────────────────────────────────────────────

function StatBadge({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex flex-col items-center px-3 py-2 rounded-lg bg-[#0f1117] border border-[#1a1d2e]">
      <span className="text-[10px] text-gray-500 uppercase tracking-widest">{label}</span>
      <span className="text-sm font-bold text-white mt-0.5">{value}</span>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'reddit',    label: 'Reddit',    icon: Search },
  { id: 'instagram', label: 'Instagram', icon: Camera },
  { id: 'tiktok',    label: 'TikTok',   icon: Music },
  { id: 'twitter',   label: 'Twitter/X', icon: Bird },
]

const TONES = ['flirty', 'bold', 'playful', 'mysterious', 'confident', 'funny']
const PLATFORMS = ['OnlyFans', 'Fansly', 'Both']
const DEFAULT_SUBREDDITS = 'onlyfans,fansly,AdultContentCreators,OnlyFansAdvice'

export default function AIStudioPage() {
  const router = useRouter()
  const [loading, setLoading]     = useState(true)
  const [models, setModels]       = useState<Model[]>([])
  const [accounts, setAccounts]   = useState<SocialAccount[]>([])
  const [selectedModel, setSelectedModel] = useState<string>('')
  const [tab, setTab]             = useState<Tab>('reddit')
  const [tone, setTone]           = useState('flirty')
  const [platform, setPlatform]   = useState('OnlyFans')
  const [niche, setNiche]         = useState('adult content creator')

  // Reddit
  const [subreddits, setSubreddits] = useState(DEFAULT_SUBREDDITS)

  // Running state per tab
  const [running, setRunning]     = useState<Record<Tab, boolean>>({ reddit: false, instagram: false, tiktok: false, twitter: false })
  const [results, setResults]     = useState<Record<Tab, AIResult | null>>({ reddit: null, instagram: null, tiktok: null, twitter: null })
  const [errors, setErrors]       = useState<Record<Tab, string | null>>({ reddit: null, instagram: null, tiktok: null, twitter: null })

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) { router.push('/login'); return }
      const { data: prof } = await supabase.from('profiles').select('agency_id').eq('id', user.id).single()
      if (!prof?.agency_id) { setLoading(false); return }
      const aid = prof.agency_id
      const [{ data: ms }, { data: accs }] = await Promise.all([
        supabase.from('models').select('id, name, photo_url').eq('agency_id', aid).eq('status', 'active').order('name'),
        supabase.from('social_accounts').select('id, platform, handle, model_id').eq('agency_id', aid).in('platform', ['instagram', 'tiktok', 'twitter', 'reddit']).order('handle'),
      ])
      setModels(ms ?? [])
      setAccounts(accs ?? [])
      if (ms?.length) setSelectedModel(ms[0].id)
      setLoading(false)
    })
  }, [router])

  // Get handles for selected model + current tab platform
  const handlesForTab = useCallback((t: Tab): string[] => {
    const platform_key = t === 'twitter' ? 'twitter' : t
    return accounts
      .filter(a => a.platform === platform_key && (!selectedModel || a.model_id === selectedModel))
      .map(a => a.handle)
  }, [accounts, selectedModel])

  const firstHandle = handlesForTab(tab)[0] ?? ''

  const generate = async () => {
    setRunning(r => ({ ...r, [tab]: true }))
    setErrors(e => ({ ...e, [tab]: null }))
    setResults(r => ({ ...r, [tab]: null }))
    try {
      let url = ''
      const params = new URLSearchParams({ tone, platform, niche })
      if (tab === 'reddit') {
        params.set('subreddits', subreddits)
        url = `/api/ai-studio/reddit?${params}`
      } else {
        if (!firstHandle) throw new Error(`No ${tab} account linked to this model. Add one in Accounts.`)
        params.set('username', firstHandle)
        url = `/api/ai-studio/${tab}?${params}`
      }
      const res = await fetch(url)
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`)
      setResults(r => ({ ...r, [tab]: data }))
    } catch (err) {
      setErrors(e => ({ ...e, [tab]: err instanceof Error ? err.message : 'Unknown error' }))
    } finally {
      setRunning(r => ({ ...r, [tab]: false }))
    }
  }

  const result  = results[tab]
  const isRunning = running[tab]
  const error   = errors[tab]

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-6 h-6 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">

      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-purple-700 flex items-center justify-center shrink-0">
          <Sparkles size={18} className="text-white" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-white">AI Studio</h1>
          <p className="text-xs text-gray-500">Generate captions, hashtags & content ideas powered by Claude</p>
        </div>
      </div>

      {/* Config row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {/* Model picker */}
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-gray-500 uppercase tracking-widest font-semibold">Model</label>
          <div className="relative">
            <select
              value={selectedModel}
              onChange={e => setSelectedModel(e.target.value)}
              className="w-full bg-[#13151f] border border-[#1a1d2e] rounded-xl px-3 py-2.5 text-sm text-white appearance-none pr-8 focus:outline-none focus:border-purple-600/50"
            >
              <option value="">All models</option>
              {models.map(m => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
            <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
          </div>
        </div>

        {/* Tone */}
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-gray-500 uppercase tracking-widest font-semibold">Tone</label>
          <div className="relative">
            <select
              value={tone}
              onChange={e => setTone(e.target.value)}
              className="w-full bg-[#13151f] border border-[#1a1d2e] rounded-xl px-3 py-2.5 text-sm text-white appearance-none pr-8 focus:outline-none focus:border-purple-600/50"
            >
              {TONES.map(t => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
            </select>
            <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
          </div>
        </div>

        {/* Platform */}
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-gray-500 uppercase tracking-widest font-semibold">Platform</label>
          <div className="relative">
            <select
              value={platform}
              onChange={e => setPlatform(e.target.value)}
              className="w-full bg-[#13151f] border border-[#1a1d2e] rounded-xl px-3 py-2.5 text-sm text-white appearance-none pr-8 focus:outline-none focus:border-purple-600/50"
            >
              {PLATFORMS.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
          </div>
        </div>

        {/* Niche */}
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-gray-500 uppercase tracking-widest font-semibold">Niche</label>
          <input
            value={niche}
            onChange={e => setNiche(e.target.value)}
            placeholder="adult content creator"
            className="w-full bg-[#13151f] border border-[#1a1d2e] rounded-xl px-3 py-2.5 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600/50"
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-[#13151f] border border-[#1a1d2e] rounded-2xl overflow-hidden">
        <div className="flex border-b border-[#1a1d2e]">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex-1 flex items-center justify-center gap-2 py-3 text-sm font-medium transition-all ${
                tab === id
                  ? 'text-purple-400 border-b-2 border-purple-500 bg-purple-500/5'
                  : 'text-gray-500 hover:text-gray-300 hover:bg-white/3'
              }`}
            >
              <Icon size={15} />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>

        <div className="p-5 space-y-4">
          {/* Reddit tab — full rebuild with sub-tabs */}
          {tab === 'reddit' && (
            <RedditSubTab
              tone={tone}
              platform={platform}
              niche={niche}
              accounts={accounts}
            />
          )}

          {tab !== 'reddit' && (
            <div className="flex items-center justify-between bg-[#0f1117] border border-[#1a1d2e] rounded-xl px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-2 h-2 rounded-full shrink-0 ${firstHandle ? 'bg-green-400' : 'bg-gray-600'}`} />
                <div className="min-w-0">
                  <p className="text-xs text-gray-500">Scraping account for</p>
                  <p className="text-sm font-medium text-white truncate">
                    {firstHandle ? `@${firstHandle}` : <span className="text-gray-600 italic">No {tab} account linked</span>}
                  </p>
                </div>
              </div>
              {handlesForTab(tab).length > 1 && (
                <span className="text-xs text-gray-500 shrink-0">+{handlesForTab(tab).length - 1} more</span>
              )}
            </div>
          )}

          {/* Generate button — non-Reddit tabs only */}
          {tab !== 'reddit' && (
          <button
            onClick={generate}
            disabled={isRunning || !firstHandle}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all"
          >
            {isRunning ? (
              <>
                <RefreshCw size={15} className="animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Zap size={15} />
                Generate Captions
              </>
            )}
          </button>
          )}

          {/* Error */}
          {tab !== 'reddit' && error && (
            <div className="flex items-start gap-2.5 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3">
              <AlertCircle size={15} className="text-red-400 shrink-0 mt-0.5" />
              <p className="text-sm text-red-400">{error}</p>
            </div>
          )}

          {/* Skeleton while loading */}
          {tab !== 'reddit' && isRunning && (
            <div className="space-y-3">
              {[1, 2, 3].map(i => <SkeletonCard key={i} />)}
            </div>
          )}

          {/* Results */}
          {tab !== 'reddit' && result && !isRunning && (
            <div className="space-y-4">
              {/* Stats bar */}
              {result.stats && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {result.stats.followers !== undefined && result.stats.followers > 0 && (
                    <StatBadge label="Followers" value={fmt(result.stats.followers)} />
                  )}
                  {result.stats.engagementRate !== undefined && result.stats.engagementRate > 0 && (
                    <StatBadge label="Eng. Rate" value={`${result.stats.engagementRate}%`} />
                  )}
                  {result.stats.avgLikes !== undefined && result.stats.avgLikes > 0 && (
                    <StatBadge label="Avg Likes" value={fmt(result.stats.avgLikes)} />
                  )}
                  {result.stats.avgViews !== undefined && result.stats.avgViews > 0 && (
                    <StatBadge label="Avg Views" value={fmt(result.stats.avgViews)} />
                  )}
                  {result.stats.avgComments !== undefined && result.stats.avgComments > 0 && (
                    <StatBadge label="Avg Comments" value={fmt(result.stats.avgComments)} />
                  )}
                  {result.stats.avgRetweets !== undefined && result.stats.avgRetweets > 0 && (
                    <StatBadge label="Avg RTs" value={fmt(result.stats.avgRetweets)} />
                  )}
                </div>
              )}

              {/* Trending titles (Reddit only) */}
              {result.trendingTitles?.length ? (
                <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-4">
                  <p className="text-[11px] text-gray-500 uppercase tracking-widest font-semibold mb-2">Trending Reddit Posts Used</p>
                  <ul className="space-y-1">
                    {result.trendingTitles.slice(0, 5).map((t, i) => (
                      <li key={i} className="text-xs text-gray-400 flex gap-2">
                        <span className="text-gray-600 shrink-0">{i + 1}.</span>
                        <span className="truncate">{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {/* Top music (TikTok only) */}
              {result.topMusic?.length ? (
                <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Music size={13} className="text-purple-400" />
                    <p className="text-[11px] text-gray-500 uppercase tracking-widest font-semibold">Sounds Used by @{firstHandle}</p>
                  </div>
                  <div className="space-y-1">
                    {result.topMusic.map((m, i) => (
                      <p key={i} className="text-xs text-gray-400 flex gap-2">
                        <span className="text-gray-600 shrink-0">{i + 1}.</span>
                        {m}
                      </p>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Captions */}
              <div>
                <p className="text-[11px] text-gray-500 uppercase tracking-widest font-semibold mb-2">Generated Captions</p>
                <div className="space-y-2">
                  {result.captions.map((c, i) => (
                    <CaptionCard
                      key={i}
                      caption={c}
                      meta={c.topic || c.inspiration || c.hook}
                      index={i}
                    />
                  ))}
                </div>
              </div>

              {/* Hashtags */}
              <HashtagPack tags={result.hashtags} />

              {/* Audio recommendations (TikTok only) */}
              {result.audioRecommendations?.length ? (
                <div className="bg-[#13151f] border border-[#1a1d2e] rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <Music size={15} className="text-purple-400" />
                    <span className="text-sm font-semibold text-white">Audio Strategy</span>
                  </div>
                  <div className="space-y-3">
                    {result.audioRecommendations.map((a, i) => (
                      <div key={i} className="flex gap-3">
                        <span className="w-5 h-5 rounded-full bg-purple-600/20 border border-purple-600/30 flex items-center justify-center text-[10px] font-bold text-purple-400 shrink-0 mt-0.5">
                          {i + 1}
                        </span>
                        <div>
                          <p className="text-sm text-white font-medium">{a.strategy}</p>
                          <p className="text-xs text-gray-500 mt-0.5">{a.reason}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* Empty state — non-Reddit only */}
          {tab !== 'reddit' && !result && !isRunning && !error && (
            <div className="text-center py-10 text-gray-600">
              <Sparkles size={32} className="mx-auto mb-3 opacity-30" />
              <p className="text-sm">Configure your settings and hit Generate</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
