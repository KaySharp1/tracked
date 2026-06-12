'use client'

import { useState } from 'react'
import {
  Search, Users, Copy, Check, RefreshCw, Zap, ChevronRight,
  AlertCircle, ArrowRight, Sparkles, X, Loader2, Save,
} from 'lucide-react'

interface SocialAccount { id: string; platform: string; handle: string; model_id: string | null }

interface SubResult {
  subreddit: string
  score: number | null
  subscribers: number
  isPublic?: boolean
  isNSFW: boolean
  requiresVerification: boolean | null
  verificationNote?: string | null
  requiresNudity?: boolean | null
  allowsOC: boolean | null
  reason: string
}

interface CaptionResult {
  subreddit: string
  captions: string[]
  topPostTitles: string[]
  subscribers: number
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}

function CopyBtn({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const doCopy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <button onClick={doCopy} className="p-1.5 rounded-lg text-gray-600 hover:text-purple-400 hover:bg-purple-500/10 transition-all shrink-0" title="Copy">
      {copied ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
    </button>
  )
}

function ScoreBadge({ score }: { score: number | null }) {
  if (score === null) return (
    <span className="px-1.5 py-0.5 rounded-md border text-[10px] text-gray-600 border-[#1a1d2e] shrink-0 animate-pulse">…</span>
  )
  const cls = score >= 8 ? 'bg-green-500/20 border-green-500/40 text-green-300'
    : score >= 5 ? 'bg-yellow-500/20 border-yellow-500/40 text-yellow-300'
    : 'bg-red-500/20 border-red-500/40 text-red-300'
  return (
    <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${cls}`}>
      {score}/10
    </span>
  )
}

// ─── Subreddit Finder card ────────────────────────────────────────────────────

function SubCard({ sub, selected, onToggle }: { sub: SubResult; selected: boolean; onToggle: () => void }) {
  return (
    <div
      onClick={onToggle}
      className={`relative border rounded-xl p-3 space-y-1.5 cursor-pointer transition-all ${
        selected ? 'border-purple-500/50 bg-purple-500/5'
        : sub.requiresVerification === true ? 'border-yellow-500/30 bg-[#13151f] hover:border-yellow-500/50'
        : sub.requiresVerification === false ? 'border-[#1a1d2e] bg-[#13151f] hover:border-green-500/30'
        : 'border-[#1a1d2e] bg-[#13151f] hover:border-[#2a2d3e]'
      }`}
    >
      {/* Row 1: name + score */}
      <div className="flex items-start justify-between gap-1.5 pr-5">
        <a
          href={`https://reddit.com/r/${sub.subreddit}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={e => e.stopPropagation()}
          className="text-xs font-bold text-white hover:text-purple-400 transition-colors leading-tight"
        >
          r/{sub.subreddit}
        </a>
        <ScoreBadge score={sub.score} />
      </div>

      {/* Row 2: stats + badges */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[10px] text-gray-600 flex items-center gap-1">
          <Users size={9} />{fmtNum(sub.subscribers)}
        </span>
        {/* Verification badge */}
        {sub.requiresVerification === true ? (
          <span
            className="text-[9px] px-1.5 py-0.5 bg-yellow-500/15 text-yellow-400 border border-yellow-500/30 rounded font-semibold cursor-help"
            title={sub.verificationNote ?? 'Verification required before posting'}
          >
            ⚠ Verify
          </span>
        ) : sub.requiresVerification === false ? (
          <span className="text-[9px] px-1.5 py-0.5 bg-green-500/15 text-green-400 border border-green-500/30 rounded font-semibold">
            ✓ Free
          </span>
        ) : null}
        {/* Nudity required badge */}
        {sub.requiresNudity === true && (
          <span className="text-[9px] px-1.5 py-0.5 bg-red-500/15 text-red-400 border border-red-500/30 rounded font-semibold" title="Rules require fully nude/explicit content">
            🔞 Nude required
          </span>
        )}
        {sub.requiresNudity === false && (
          <span className="text-[9px] px-1.5 py-0.5 bg-blue-500/15 text-blue-400 border border-blue-500/30 rounded font-semibold">
            ✓ Clothed OK
          </span>
        )}
        {sub.isNSFW && (
          <span className="text-[9px] px-1 py-0.5 bg-red-500/20 text-red-400 border border-red-500/30 rounded font-bold">18+</span>
        )}
      </div>

      {/* Row 3: reason */}
      <p className="text-[10px] text-gray-500 leading-relaxed line-clamp-2">{sub.reason}</p>

      {/* Select indicator */}
      <div className={`absolute top-2.5 right-2.5 w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center transition-all ${
        selected ? 'border-purple-500 bg-purple-500' : 'border-[#2a2d3e]'
      }`}>
        {selected && <Check size={8} className="text-white" />}
      </div>
    </div>
  )
}

function SubCardSkeleton() {
  return (
    <div className="border border-[#1a1d2e] bg-[#13151f] rounded-xl p-3 animate-pulse space-y-2">
      <div className="h-2.5 bg-[#1a1d2e] rounded w-2/3" />
      <div className="h-2 bg-[#1a1d2e] rounded w-1/3" />
      <div className="h-2 bg-[#1a1d2e] rounded w-full" />
      <div className="h-2 bg-[#1a1d2e] rounded w-4/5" />
    </div>
  )
}

// ─── Caption result card ──────────────────────────────────────────────────────

function CaptionCard({ result, onRefresh, refreshing }: {
  result: CaptionResult
  onRefresh: () => void
  refreshing: boolean
}) {
  const [showPosts, setShowPosts] = useState(false)
  return (
    <div className="border border-[#1a1d2e] bg-[#13151f] rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1a1d2e]">
        <div className="flex items-center gap-2 min-w-0">
          <a
            href={`https://reddit.com/r/${result.subreddit}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-bold text-white hover:text-purple-400 transition-colors truncate"
          >
            r/{result.subreddit}
          </a>
          {result.subscribers > 0 && (
            <span className="text-[10px] text-gray-600 shrink-0">{fmtNum(result.subscribers)}</span>
          )}
        </div>
        <button
          onClick={onRefresh}
          disabled={refreshing}
          title="Regenerate"
          className="p-1.5 rounded-lg text-gray-600 hover:text-purple-400 hover:bg-purple-500/10 disabled:opacity-40 transition-all shrink-0"
        >
          <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>
      <div className="p-4 space-y-2.5">
        {result.captions.map((caption, i) => (
          <div key={i} className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-purple-600/20 border border-purple-600/30 flex items-center justify-center text-[10px] font-bold text-purple-400 shrink-0 mt-0.5">
              {i + 1}
            </span>
            <p className="text-sm text-gray-200 leading-relaxed flex-1">{caption}</p>
            <CopyBtn text={caption} />
          </div>
        ))}
        {result.topPostTitles?.length > 0 && (
          <div className="pt-1">
            <button
              onClick={() => setShowPosts(p => !p)}
              className="flex items-center gap-1 text-[10px] text-gray-600 hover:text-gray-400 transition-colors"
            >
              <ChevronRight size={10} className={`transition-transform ${showPosts ? 'rotate-90' : ''}`} />
              Posts used ({result.topPostTitles.length})
            </button>
            {showPosts && (
              <ul className="mt-2 space-y-0.5 pl-3">
                {result.topPostTitles.map((t, i) => (
                  <li key={i} className="text-[10px] text-gray-600 flex gap-1.5 truncate">
                    <span className="shrink-0 text-gray-700">{i + 1}.</span>
                    <span className="truncate">{t}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function RedditSubTab({
  tone, platform, niche, accounts,
}: {
  tone: string
  platform: string
  niche: string
  accounts: SocialAccount[]
}) {
  const [subTab, setSubTab] = useState<'finder' | 'captions'>('finder')

  // Finder state
  const [finderNiche, setFinderNiche]         = useState(niche)
  const [finderContentType, setFinderContentType] = useState<'any'|'nude'|'softcore'|'notnude'>('any')
  const [finderBodyFeatures, setFinderBodyFeatures] = useState('')
  const [finderAge, setFinderAge]             = useState('')
  const [finderAccount, setFinderAccount]     = useState('')
  const [finderLoading, setFinderLoading]     = useState(false)
  const [finderResults, setFinderResults]     = useState<SubResult[]>([])
  const [finderStatus, setFinderStatus]       = useState('')
  const [finderError, setFinderError]         = useState<string | null>(null)
  const [selectedSubs, setSelectedSubs]       = useState<string[]>([])
  const [saveAcct, setSaveAcct]               = useState('')
  const [savingAcct, setSavingAcct]           = useState(false)
  const [savedAcctOk, setSavedAcctOk]         = useState(false)
  const [showLowScores, setShowLowScores]     = useState(false)

  // Caption state
  const [captionAccount, setCaptionAccount] = useState('')
  const [captionSubs, setCaptionSubs]       = useState('onlyfans\nfansly\nAdultContentCreators')
  const [captionCount, setCaptionCount]     = useState(2)
  const [captionLoading, setCaptionLoading] = useState(false)
  const [captionStatus, setCaptionStatus]   = useState('')
  const [captionResults, setCaptionResults] = useState<CaptionResult[]>([])
  const [captionError, setCaptionError]     = useState<string | null>(null)
  const [refreshing, setRefreshing]         = useState<Record<string, boolean>>({})
  const [loadingAccount, setLoadingAccount] = useState(false)

  const redditAccounts = accounts.filter(a => a.platform === 'reddit')

  // ── Finder actions ──────────────────────────────────────────────────────────

  const runFinder = async () => {
    if (!finderNiche.trim()) return
    setFinderLoading(true)
    setFinderError(null)
    setFinderResults([])
    setFinderStatus('')
    setShowLowScores(false)

    try {
      const res = await fetch('/api/ai-studio/subreddit-finder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          niche: finderNiche,
          contentType: finderContentType,
          bodyFeatures: finderBodyFeatures,
          age: finderAge,
        }),
      })
      if (!res.ok || !res.body) throw new Error(`Request failed (${res.status})`)

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event = JSON.parse(line.slice(6))
            if (event.type === 'status') {
              setFinderStatus(event.message)
            } else if (event.type === 'sub') {
              // Card arrives unscored — add it immediately
              setFinderResults(prev => {
                if (prev.some(p => p.subreddit === event.data.subreddit)) return prev
                return [...prev, event.data as SubResult]
              })
            } else if (event.type === 'scored') {
              // Replace unscored cards with scored versions
              setFinderResults(event.ranked as SubResult[])
              setFinderStatus('')
            } else if (event.type === 'error') {
              setFinderError(event.message)
            } else if (event.type === 'done') {
              setFinderStatus('')
            }
          } catch { /* malformed event */ }
        }
      }
    } catch (e) {
      setFinderError(e instanceof Error ? e.message : 'Unknown error')
    } finally {
      setFinderLoading(false)
      setFinderStatus('')
    }
  }

  const toggleSub = (name: string) =>
    setSelectedSubs(prev => prev.includes(name) ? prev.filter(s => s !== name) : [...prev, name])

  const sendToCaptions = () => {
    if (!selectedSubs.length) return
    setCaptionSubs(selectedSubs.join('\n'))
    setSubTab('captions')
  }

  const copySelectedList = () => {
    if (!selectedSubs.length) return
    navigator.clipboard.writeText(selectedSubs.join('\n'))
  }

  const norm = (s: string) => s.trim().replace(/^r\//i, '').toLowerCase()

  const saveSubsToAccount = async () => {
    if (!saveAcct || !selectedSubs.length) return
    setSavingAcct(true)
    const existing: string[] = await fetch(`/api/accounts/${saveAcct}/subreddits`).then(r => r.json()).then(d => d.subreddits ?? [])
    const seen = new Set(existing.map(norm))
    const toAdd = selectedSubs.filter(s => !seen.has(norm(s)))
    const merged = [...existing, ...toAdd]
    await fetch(`/api/accounts/${saveAcct}/subreddits`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subreddits: merged }),
    })
    setSavingAcct(false)
    setSavedAcctOk(true)
    setTimeout(() => setSavedAcctOk(false), 2500)
  }

  // ── Caption actions ─────────────────────────────────────────────────────────

  const loadAccountSubs = async (accountId: string) => {
    const acct = accounts.find(a => a.id === accountId)
    if (!acct) return
    setLoadingAccount(true)
    try {
      const res = await fetch(`/api/scrape/reddit?username=${encodeURIComponent(acct.handle)}&range=90`)
      const d = await res.json()
      if (d.posts?.length) {
        const seen = new Set<string>()
        const subs = (d.posts as { subreddit: string }[]).map(p => p.subreddit).filter(s => s && !seen.has(s) && seen.add(s))
        if (subs.length) setCaptionSubs(subs.join('\n'))
      }
    } catch { /* ignore */ } finally {
      setLoadingAccount(false)
    }
  }

  const parseSubList = (text: string) =>
    text.split(/[\n,]+/).map(s => s.trim()).filter(Boolean)

  const generateCaptions = async (overrideSubs?: string[]) => {
    const subList = (overrideSubs ?? parseSubList(captionSubs)).slice(0, 30)
    if (!subList.length) return
    setCaptionLoading(true)
    setCaptionStatus('')
    setCaptionError(null)
    setCaptionResults([])

    try {
      const res = await fetch('/api/ai-studio/reddit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subreddits: subList, tone, platform, niche, captionCount }),
      })

      if (!res.ok || !res.body) throw new Error(`Request failed (${res.status})`)

      // Single sub — JSON response (from refresh or 1-sub lists)
      const contentType = res.headers.get('content-type') ?? ''
      if (contentType.includes('application/json')) {
        const d = await res.json()
        if (d.error) throw new Error(d.error)
        setCaptionResults(d.results ?? [])
        return
      }

      // Multi-sub — SSE stream
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event = JSON.parse(line.slice(6))
            if (event.type === 'status') {
              setCaptionStatus(event.message)
            } else if (event.type === 'batch') {
              setCaptionResults(prev => {
                const next = [...prev]
                for (const r of event.results as CaptionResult[]) {
                  const idx = next.findIndex(p => p.subreddit === r.subreddit)
                  if (idx >= 0) next[idx] = r; else next.push(r)
                }
                return next
              })
            } else if (event.type === 'error') {
              setCaptionError(event.message)
            } else if (event.type === 'done') {
              setCaptionStatus('')
            }
          } catch { /* malformed line */ }
        }
      }
    } catch (e) {
      setCaptionError(e instanceof Error ? e.message : 'Unknown error')
    } finally {
      setCaptionLoading(false)
      setCaptionStatus('')
    }
  }

  const refreshSub = async (subreddit: string) => {
    setRefreshing(r => ({ ...r, [subreddit]: true }))
    try {
      const res = await fetch('/api/ai-studio/reddit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subreddits: [subreddit], tone, platform, niche, captionCount }),
      })
      const d = await res.json()
      if (res.ok && d.results?.length) {
        setCaptionResults(prev => prev.map(r => r.subreddit === subreddit ? d.results[0] : r))
      }
    } catch { /* ignore */ } finally {
      setRefreshing(r => ({ ...r, [subreddit]: false }))
    }
  }

  const selectCls = 'w-full bg-[#0f1117] border border-[#1a1d2e] rounded-xl px-3 py-2.5 text-sm text-white appearance-none pr-8 focus:outline-none focus:border-purple-600/50'

  const subCount = parseSubList(captionSubs).length

  return (
    <div className="space-y-4">

      {/* Sub-tab bar */}
      <div className="flex gap-1 bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-1 w-fit">
        {(['finder', 'captions'] as const).map(t => (
          <button
            key={t}
            onClick={() => setSubTab(t)}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-all ${
              subTab === t ? 'bg-purple-600 text-white' : 'text-gray-500 hover:text-gray-300'
            }`}
          >
            {t === 'finder' ? 'Subreddit Finder' : 'Caption Generator'}
          </button>
        ))}
      </div>

      {/* ── SUBREDDIT FINDER ─────────────────────────────────────────── */}
      {subTab === 'finder' && (
        <div className="space-y-4">
          {/* Model profile inputs */}
          <div className="border border-[#1a1d2e] rounded-xl p-3 space-y-3 bg-[#0f1117]">
            <p className="text-[10px] text-gray-500 uppercase tracking-widest font-semibold">Model Profile</p>

            {/* Niche + age row */}
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 flex flex-col gap-1">
                <label className="text-[10px] text-gray-600">Niche / keywords</label>
                <input
                  value={finderNiche}
                  onChange={e => setFinderNiche(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && runFinder()}
                  placeholder="big ass, curvy, milf, cosplay…"
                  className="w-full bg-[#0a0c12] border border-[#1a1d2e] rounded-lg px-2.5 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600/50"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-gray-600">Age (optional)</label>
                <input
                  value={finderAge}
                  onChange={e => setFinderAge(e.target.value)}
                  placeholder="e.g. 28"
                  className="w-full bg-[#0a0c12] border border-[#1a1d2e] rounded-lg px-2.5 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600/50"
                />
              </div>
            </div>

            {/* Content type pills */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] text-gray-600">Content type</label>
              <div className="flex gap-1.5 flex-wrap">
                {([
                  { v: 'any',      label: 'Any',       cls: 'border-[#1a1d2e]' },
                  { v: 'nude',     label: 'Nude',       cls: 'border-red-500/30 text-red-300 bg-red-500/5' },
                  { v: 'softcore', label: 'Softcore',   cls: 'border-orange-500/30 text-orange-300 bg-orange-500/5' },
                  { v: 'notnude',  label: '🚫 Not Nude', cls: 'border-blue-500/30 text-blue-300 bg-blue-500/5' },
                ] as { v: typeof finderContentType; label: string; cls: string }[]).map(({ v, label, cls }) => (
                  <button
                    key={v}
                    onClick={() => setFinderContentType(v)}
                    className={`px-3 py-1 text-xs rounded-lg border font-medium transition-all ${
                      finderContentType === v
                        ? `${cls} opacity-100 ring-1 ring-current`
                        : 'border-[#1a1d2e] text-gray-500 hover:text-gray-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {finderContentType === 'notnude' && (
                <p className="text-[10px] text-blue-400/70">Subreddits that require nudity will be flagged and scored lower</p>
              )}
            </div>

            {/* Body features */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] text-gray-600">Body features <span className="text-gray-700">(optional — helps find niche subs)</span></label>
              <input
                value={finderBodyFeatures}
                onChange={e => setFinderBodyFeatures(e.target.value)}
                placeholder="e.g. big ass, thick thighs, natural boobs, petite…"
                className="w-full bg-[#0a0c12] border border-[#1a1d2e] rounded-lg px-2.5 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600/50"
              />
            </div>

            {/* Account context */}
            {redditAccounts.length > 0 && (
              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-gray-600">Account context (optional)</label>
                <select value={finderAccount} onChange={e => setFinderAccount(e.target.value)} className={selectCls.replace('rounded-xl', 'rounded-lg').replace('py-2.5', 'py-2')}>
                  <option value="">None</option>
                  {redditAccounts.map(a => <option key={a.id} value={a.id}>u/{a.handle}</option>)}
                </select>
              </div>
            )}
          </div>

          <button
            onClick={runFinder}
            disabled={finderLoading || !finderNiche.trim()}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all"
          >
            {finderLoading
              ? <><RefreshCw size={15} className="animate-spin" />Asking Claude + searching Reddit…</>
              : <><Search size={15} />Find Subreddits</>
            }
          </button>
          {finderStatus && (
            <div className="flex items-center gap-2 px-3 py-2 bg-purple-500/5 border border-purple-500/20 rounded-xl">
              <Loader2 size={12} className="text-purple-400 animate-spin shrink-0" />
              <p className="text-[11px] text-purple-300">{finderStatus}</p>
            </div>
          )}

          {finderError && (
            <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3 text-sm text-red-400">
              <AlertCircle size={14} className="shrink-0" />{finderError}
            </div>
          )}

          {/* Selected subs panel */}
          {selectedSubs.length > 0 && (
            <div className="p-3 bg-[#0f1117] border border-purple-500/20 rounded-xl flex items-start gap-3">
              <div className="flex-1 flex flex-wrap gap-1.5">
                {selectedSubs.map(s => (
                  <span key={s} className="flex items-center gap-1 px-2 py-0.5 bg-purple-500/15 border border-purple-500/30 text-purple-300 rounded-lg text-xs">
                    r/{s}
                    <button onClick={() => toggleSub(s)} className="hover:text-red-400 transition-colors">
                      <X size={9} />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex flex-col gap-1.5 shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={copySelectedList}
                    className="text-xs px-2.5 py-1.5 border border-[#1a1d2e] rounded-lg text-gray-500 hover:text-white transition-all"
                  >
                    Copy
                  </button>
                  <button
                    onClick={sendToCaptions}
                    className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg transition-all font-medium"
                  >
                    <ArrowRight size={11} />Captions
                  </button>
                </div>
                {/* Save to Reddit account */}
                {redditAccounts.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={saveAcct}
                      onChange={e => setSaveAcct(e.target.value)}
                      className="flex-1 bg-[#0a0c12] border border-[#1a1d2e] rounded-lg px-2 py-1.5 text-[11px] text-white appearance-none focus:outline-none focus:border-orange-500/50"
                    >
                      <option value="">Save to account…</option>
                      {redditAccounts.map(a => <option key={a.id} value={a.id}>u/{a.handle}</option>)}
                    </select>
                    <button
                      onClick={saveSubsToAccount}
                      disabled={!saveAcct || savingAcct}
                      className="flex items-center gap-1 text-[11px] px-2.5 py-1.5 bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white rounded-lg transition-all font-semibold"
                    >
                      {savedAcctOk ? <><Check size={10} />Saved!</> : savingAcct ? <>…</> : <><Save size={10} />Save</>}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Results grid */}
          {(finderLoading || finderResults.length > 0) && (
            <div>
              {finderResults.length > 0 && (
                <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                  <p className="text-[10px] text-gray-600">
                    {finderResults.filter(r => showLowScores || r.score === null || r.score >= 4).length} subreddits
                    {finderResults.some(r => r.score !== null && r.score < 4) && (
                      <button
                        onClick={() => setShowLowScores(p => !p)}
                        className="ml-2 text-gray-600 hover:text-gray-400 underline underline-offset-2 transition-colors"
                      >
                        {showLowScores
                          ? `hide poor matches (${finderResults.filter(r => r.score !== null && r.score < 4).length})`
                          : `+${finderResults.filter(r => r.score !== null && r.score < 4).length} poor matches hidden`
                        }
                      </button>
                    )}
                  </p>
                  {finderLoading && finderResults.some(r => r.score === null) && (
                    <span className="flex items-center gap-1 text-[10px] text-purple-400">
                      <Loader2 size={9} className="animate-spin" />scoring…
                    </span>
                  )}
                </div>
              )}
              <div className="max-h-[70vh] overflow-y-auto pr-0.5">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                  {finderLoading
                    ? [...Array(20)].map((_, i) => <SubCardSkeleton key={i} />)
                    : finderResults
                        .filter(r => showLowScores || r.score === null || r.score >= 4)
                        .map(sub => (
                          <SubCard
                            key={sub.subreddit}
                            sub={sub}
                            selected={selectedSubs.includes(sub.subreddit)}
                            onToggle={() => toggleSub(sub.subreddit)}
                          />
                        ))
                  }
                </div>
              </div>
            </div>
          )}

          {!finderLoading && !finderResults.length && !finderError && (
            <div className="text-center py-10 text-gray-600">
              <Search size={28} className="mx-auto mb-2 opacity-30" />
              <p className="text-sm">Claude will generate 30 semantically related subreddits,</p>
              <p className="text-sm">fetch their stats, then rank them for your niche.</p>
            </div>
          )}
        </div>
      )}

      {/* ── CAPTION GENERATOR ────────────────────────────────────────── */}
      {subTab === 'captions' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">

            {/* Account selector */}
            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-gray-500 uppercase tracking-widest font-semibold flex items-center gap-1.5">
                Reddit account
                {loadingAccount && <Loader2 size={10} className="animate-spin text-purple-400" />}
              </label>
              <div className="relative">
                <select
                  value={captionAccount}
                  onChange={async e => {
                    setCaptionAccount(e.target.value)
                    if (e.target.value) await loadAccountSubs(e.target.value)
                  }}
                  className={selectCls}
                >
                  <option value="">Manual entry</option>
                  {redditAccounts.map(a => <option key={a.id} value={a.id}>u/{a.handle}</option>)}
                </select>
              </div>
            </div>

            {/* Caption count */}
            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-gray-500 uppercase tracking-widest font-semibold">Captions per sub</label>
              <div className="flex gap-1 h-[42px]">
                {[1, 2, 3].map(n => (
                  <button
                    key={n}
                    onClick={() => setCaptionCount(n)}
                    className={`flex-1 rounded-xl text-sm font-semibold border transition-all ${
                      captionCount === n
                        ? 'bg-purple-600 border-purple-500 text-white'
                        : 'border-[#1a1d2e] text-gray-500 hover:text-white bg-[#0f1117]'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Subreddit textarea */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-gray-500 uppercase tracking-widest font-semibold">
              Subreddits <span className="normal-case text-gray-600">— one per line or comma-separated</span>
            </label>
            <textarea
              value={captionSubs}
              onChange={e => setCaptionSubs(e.target.value)}
              rows={7}
              placeholder={'onlyfans\nfansly\nAdultContentCreators'}
              className="w-full bg-[#0f1117] border border-[#1a1d2e] rounded-xl px-3 py-2.5 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600/50 resize-none font-mono"
            />
            <p className="text-[11px] text-gray-600">
              {subCount} subreddit{subCount !== 1 ? 's' : ''} · Claude fetches this week&apos;s top posts for each then writes {captionCount} caption{captionCount !== 1 ? 's' : ''} in a single batch call
            </p>
          </div>

          <button
            onClick={() => generateCaptions()}
            disabled={captionLoading || !captionSubs.trim()}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all"
          >
            {captionLoading
              ? <><RefreshCw size={15} className="animate-spin" />Generating for {subCount} subs…</>
              : <><Zap size={15} />Generate All Captions</>
            }
          </button>

          {captionError && (
            <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3 text-sm text-red-400">
              <AlertCircle size={14} className="shrink-0" />{captionError}
            </div>
          )}

          {/* Streaming status */}
          {captionStatus && (
            <div className="flex items-center gap-2 px-3 py-2 bg-purple-500/5 border border-purple-500/20 rounded-xl">
              <Loader2 size={12} className="text-purple-400 animate-spin shrink-0" />
              <p className="text-[11px] text-purple-300">{captionStatus}</p>
            </div>
          )}

          {/* Skeleton — only shown before any results arrive */}
          {captionLoading && captionResults.length === 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[...Array(Math.min(subCount || 4, 6))].map((_, i) => (
                <div key={i} className="border border-[#1a1d2e] bg-[#13151f] rounded-xl p-4 animate-pulse space-y-2.5">
                  <div className="h-3 bg-[#1a1d2e] rounded w-1/3" />
                  <div className="h-3 bg-[#1a1d2e] rounded w-full" />
                  <div className="h-3 bg-[#1a1d2e] rounded w-4/5" />
                </div>
              ))}
            </div>
          )}

          {/* Results — show while loading too (cards appear progressively) */}
          {captionResults.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {captionResults.map(r => (
                <CaptionCard
                  key={r.subreddit}
                  result={r}
                  onRefresh={() => refreshSub(r.subreddit)}
                  refreshing={!!refreshing[r.subreddit]}
                />
              ))}
            </div>
          )}

          {!captionLoading && !captionResults.length && !captionError && (
            <div className="text-center py-10 text-gray-600">
              <Sparkles size={28} className="mx-auto mb-2 opacity-30" />
              <p className="text-sm">Add subreddits above — up to 30 supported, processed in batches</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
