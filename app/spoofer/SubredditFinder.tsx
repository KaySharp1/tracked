'use client'

import { useState, useEffect } from 'react'
import {
  Search, Users, Activity, CheckCircle, XCircle,
  ChevronDown, ChevronUp, ExternalLink, Sparkles, AlertTriangle,
  BarChart2, Loader2, Plus, Check, Save,
} from 'lucide-react'

interface Rule { shortName: string; description: string }

interface SubResult {
  name: string
  title: string
  description: string
  members: number
  activeUsers: number
  nsfw: boolean
  type: string
  url: string
  rules: Rule[]
  requiresVerification: boolean
  allowsPromo: boolean
  claudeScore: number | null
  claudeReason: string | null
  postingTip: string | null
}

type SortKey = 'members' | 'score' | 'active'

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

function ScoreBadge({ score }: { score: number | null }) {
  if (score === null) return null
  const color = score >= 8 ? 'bg-green-500/20 border-green-500/40 text-green-300'
    : score >= 6 ? 'bg-yellow-500/20 border-yellow-500/40 text-yellow-300'
    : 'bg-red-500/20 border-red-500/40 text-red-300'
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-bold ${color}`}>
      <Sparkles size={9} />{score}/10
    </span>
  )
}

function SubCard({ sub, expanded, onToggle, onSelect, isSelected }: {
  sub: SubResult
  expanded: boolean
  onToggle: () => void
  onSelect?: (name: string) => void
  isSelected?: boolean
}) {
  return (
    <div className={`border rounded-2xl overflow-hidden transition-all ${
      isSelected ? 'border-purple-500/40 bg-purple-500/5'
      : sub.requiresVerification ? 'border-orange-500/30 bg-[#0f1117]'
      : sub.allowsPromo ? 'border-green-500/20 bg-[#0f1117]'
      : 'border-[#1a1d2e] bg-[#0f1117]'
    }`}>

      {/* Card header */}
      <div className="p-4 flex items-start gap-3">
        <button onClick={onToggle} className="flex-1 min-w-0 text-left space-y-1.5">

          {/* Row 1: name + badges */}
          <div className="flex items-center flex-wrap gap-2">
            <span className="text-sm font-bold text-white">r/{sub.name}</span>
            {sub.nsfw && (
              <span className="text-[9px] px-1.5 py-0.5 bg-red-500/20 border border-red-500/30 text-red-400 rounded-md font-bold">NSFW</span>
            )}
            {sub.type === 'restricted' && (
              <span className="text-[9px] px-1.5 py-0.5 bg-orange-500/20 border border-orange-500/30 text-orange-400 rounded-md">Restricted</span>
            )}
            {sub.requiresVerification ? (
              <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 bg-orange-500/15 border border-orange-500/30 text-orange-300 rounded-lg">
                <AlertTriangle size={9} />Verify to post
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 bg-green-500/10 border border-green-500/20 text-green-400 rounded-lg">
                <CheckCircle size={9} />Open
              </span>
            )}
            {sub.allowsPromo ? (
              <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 bg-blue-500/10 border border-blue-500/20 text-blue-400 rounded-lg">
                <CheckCircle size={9} />Promo OK
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 bg-red-500/10 border border-red-500/20 text-red-400 rounded-lg">
                <XCircle size={9} />No promo
              </span>
            )}
            <ScoreBadge score={sub.claudeScore} />
          </div>

          {/* Row 2: stats */}
          <div className="flex items-center gap-4 text-[11px] text-gray-500">
            <span className="flex items-center gap-1"><Users size={10} />{fmt(sub.members)} members</span>
            <span className="flex items-center gap-1"><Activity size={10} />{fmt(sub.activeUsers)} online</span>
          </div>

          {/* Row 3: Claude reason */}
          {sub.claudeReason && (
            <p className="text-[11px] text-gray-400 leading-relaxed">{sub.claudeReason}</p>
          )}
        </button>

        {/* Right: select button + expand arrow */}
        <div className="flex items-center gap-2 shrink-0 pt-0.5">
          {onSelect && (
            <button
              onClick={e => { e.stopPropagation(); onSelect(sub.name) }}
              className={`flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-all ${
                isSelected
                  ? 'bg-purple-600/30 border-purple-500/50 text-purple-200'
                  : 'border-[#1a1d2e] text-gray-500 hover:border-purple-500/40 hover:text-purple-300 hover:bg-purple-500/10'
              }`}
            >
              {isSelected ? <><Check size={10} />Added</> : <><Plus size={10} />Use</>}
            </button>
          )}
          <button onClick={onToggle} className="text-gray-600 hover:text-gray-400 transition-colors">
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {/* Expanded detail */}
      {expanded && (
        <div className="px-4 pb-4 pt-0 space-y-3 border-t border-[#1a1d2e]">

          {sub.description && (
            <p className="text-xs text-gray-500 leading-relaxed pt-3">{sub.description}</p>
          )}

          {sub.postingTip && (
            <div className="flex items-start gap-2 p-2.5 bg-blue-500/10 border border-blue-500/20 rounded-xl">
              <Sparkles size={11} className="text-blue-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-blue-300 leading-relaxed"><span className="font-semibold">Tip:</span> {sub.postingTip}</p>
            </div>
          )}

          {sub.rules.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[10px] text-gray-600 uppercase tracking-wider font-semibold">Rules ({sub.rules.length})</p>
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {sub.rules.map((r, i) => (
                  <div key={i} className="flex items-start gap-2 text-[11px]">
                    <span className="shrink-0 w-4 h-4 rounded-full bg-[#1a1d2e] flex items-center justify-center text-[9px] text-gray-500 mt-0.5">{i + 1}</span>
                    <div>
                      <span className="text-gray-300 font-medium">{r.shortName}</span>
                      {r.description && (
                        <p className="text-gray-600 mt-0.5 leading-relaxed">{r.description.slice(0, 200)}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <a
            href={sub.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[11px] text-purple-400 hover:text-purple-300 transition-colors"
            onClick={e => e.stopPropagation()}
          >
            <ExternalLink size={11} />Open r/{sub.name}
          </a>
        </div>
      )}
    </div>
  )
}

export default function SubredditFinder({
  onSelect,
  selectedNames = [],
}: {
  onSelect?: (name: string) => void
  selectedNames?: string[]
}) {
  const [query, setQuery]           = useState('')
  const [loading, setLoading]       = useState(false)
  const [results, setResults]       = useState<SubResult[]>([])
  const [error, setError]           = useState<string | null>(null)
  const [sortKey, setSortKey]       = useState<SortKey>('members')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [lastQuery, setLastQuery]   = useState('')

  // Save-to-account
  const [redditAccts, setRedditAccts] = useState<{ id: string; handle: string }[]>([])
  const [saveAcct, setSaveAcct]       = useState('')
  const [saving, setSaving]           = useState(false)
  const [savedOk, setSavedOk]         = useState(false)

  useEffect(() => {
    import('@/lib/supabase').then(({ createClient }) => {
      const sb = createClient()
      sb.auth.getUser().then(async ({ data: { user } }) => {
        if (!user) return
        const { data: prof } = await sb.from('profiles').select('agency_id').eq('id', user.id).single()
        if (!prof?.agency_id) return
        const { data } = await sb.from('social_accounts').select('id, handle').eq('agency_id', prof.agency_id).eq('platform', 'reddit').order('handle')
        setRedditAccts((data as { id: string; handle: string }[]) ?? [])
      })
    })
  }, [])

  const norm = (s: string) => s.trim().replace(/^r\//i, '').toLowerCase()

  const saveToAccount = async () => {
    if (!saveAcct || !selectedNames.length) return
    setSaving(true)
    const existing: string[] = await fetch(`/api/accounts/${saveAcct}/subreddits`).then(r => r.json()).then(d => d.subreddits ?? [])
    // Case-insensitive dedup: keep original casing, skip already-present
    const seen = new Set(existing.map(norm))
    const toAdd = selectedNames.filter(s => !seen.has(norm(s)))
    const merged = [...existing, ...toAdd]
    await fetch(`/api/accounts/${saveAcct}/subreddits`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subreddits: merged }),
    })
    setSaving(false)
    setSavedOk(true)
    setTimeout(() => setSavedOk(false), 2500)
  }

  const search = async () => {
    const q = query.trim()
    if (!q || loading) return
    setLoading(true)
    setError(null)
    setResults([])
    setExpandedId(null)
    setLastQuery(q)
    try {
      const res = await fetch(`/api/subreddit-finder?q=${encodeURIComponent(q)}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Request failed')
      setResults(data.subreddits ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  const sorted = [...results].sort((a, b) => {
    if (sortKey === 'score')  return (b.claudeScore ?? 0) - (a.claudeScore ?? 0)
    if (sortKey === 'active') return b.activeUsers - a.activeUsers
    return b.members - a.members
  })

  const canPost  = sorted.filter(s => !s.requiresVerification && s.allowsPromo)
  const needsVer = sorted.filter(s => s.requiresVerification)

  return (
    <div className="space-y-4">

      {/* Search bar */}
      <div className="flex gap-2">
        <div className="flex-1 relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-600 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && search()}
            placeholder="Enter a niche — e.g. fitness, gaming, cooking…"
            className="w-full pl-9 pr-4 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:border-purple-600 focus:outline-none"
          />
        </div>
        <button
          onClick={search}
          disabled={loading || !query.trim()}
          className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-xl transition-all"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
          {loading ? 'Searching…' : 'Find'}
        </button>
      </div>

      {/* Selected subreddits + save-to-account */}
      {onSelect && selectedNames.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] text-gray-500">Selected ({selectedNames.length}):</span>
            {selectedNames.map(n => (
              <span key={n} className="text-[11px] px-2 py-0.5 bg-purple-500/20 border border-purple-500/30 text-purple-300 rounded-lg">
                r/{n}
              </span>
            ))}
          </div>
          {redditAccts.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={saveAcct}
                onChange={e => setSaveAcct(e.target.value)}
                className="flex-1 bg-[#0a0c12] border border-[#1a1d2e] rounded-lg px-2.5 py-1.5 text-xs text-white appearance-none focus:outline-none focus:border-orange-500/50"
              >
                <option value="">Save to Reddit account…</option>
                {redditAccts.map(a => <option key={a.id} value={a.id}>u/{a.handle}</option>)}
              </select>
              <button
                onClick={saveToAccount}
                disabled={!saveAcct || saving}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-all"
              >
                {savedOk ? <><Check size={11} />Saved!</> : saving ? <><Loader2 size={11} className="animate-spin" />Saving…</> : <><Save size={11} />Save list</>}
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">
          <AlertTriangle size={14} />{error}
        </div>
      )}

      {loading && (
        <div className="space-y-2">
          <div className="flex items-center gap-3 p-3 bg-purple-500/5 border border-purple-500/20 rounded-xl">
            <Loader2 size={14} className="text-purple-400 animate-spin" />
            <p className="text-sm text-purple-300">Searching Reddit + fetching rules + asking Claude to rank…</p>
          </div>
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-16 bg-[#0f1117] border border-[#1a1d2e] rounded-2xl animate-pulse" />
          ))}
        </div>
      )}

      {!loading && results.length > 0 && (
        <div className="space-y-3">
          {/* Summary + sort */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-3 text-xs text-gray-500">
              <span>{results.length} results for <span className="text-white font-medium">{lastQuery}</span></span>
              {canPost.length > 0 && <span className="text-green-400">{canPost.length} ready to post</span>}
              {needsVer.length > 0 && <span className="text-orange-400">{needsVer.length} need verification</span>}
            </div>
            <div className="flex items-center gap-1 bg-[#0f1117] border border-[#1a1d2e] rounded-lg p-0.5">
              {([
                { key: 'members', label: 'Members', icon: <Users size={10} /> },
                { key: 'active',  label: 'Active',  icon: <Activity size={10} /> },
                { key: 'score',   label: 'AI Score', icon: <Sparkles size={10} /> },
              ] as { key: SortKey; label: string; icon: React.ReactNode }[]).map(s => (
                <button key={s.key} onClick={() => setSortKey(s.key)}
                  className={`flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-md transition-all ${sortKey === s.key ? 'bg-purple-600 text-white' : 'text-gray-500 hover:text-gray-300'}`}>
                  {s.icon}{s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'Total members', value: fmt(results.reduce((s, r) => s + r.members, 0)), icon: <Users size={11} className="text-purple-400" /> },
              { label: 'Promo allowed', value: `${canPost.length} / ${results.length}`, icon: <BarChart2 size={11} className="text-green-400" /> },
              { label: 'Avg AI score', value: results.some(r => r.claudeScore) ? `${(results.reduce((s, r) => s + (r.claudeScore ?? 0), 0) / results.length).toFixed(1)}/10` : 'N/A', icon: <Sparkles size={11} className="text-yellow-400" /> },
            ].map(stat => (
              <div key={stat.label} className="p-2.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl">
                <div className="flex items-center gap-1 text-[10px] text-gray-500 mb-0.5">{stat.icon}{stat.label}</div>
                <p className="text-sm font-bold text-white">{stat.value}</p>
              </div>
            ))}
          </div>

          {/* Cards */}
          <div className="space-y-2">
            {sorted.map(sub => (
              <SubCard
                key={sub.name}
                sub={sub}
                expanded={expandedId === sub.name}
                onToggle={() => setExpandedId(prev => prev === sub.name ? null : sub.name)}
                onSelect={onSelect}
                isSelected={selectedNames.includes(sub.name)}
              />
            ))}
          </div>
        </div>
      )}

      {!loading && lastQuery && results.length === 0 && !error && (
        <div className="text-center py-8 text-gray-600 text-sm">
          No public subreddits found for <span className="text-gray-400">"{lastQuery}"</span> — try a broader term.
        </div>
      )}

      {!loading && !lastQuery && (
        <div className="text-center py-10 space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-purple-700/10 flex items-center justify-center mx-auto">
            <Search size={20} className="text-purple-500 opacity-60" />
          </div>
          <div>
            <p className="text-white font-medium text-sm">Find subreddits for your niche</p>
            <p className="text-gray-600 text-xs mt-1">Rules · member count · AI scoring · posting tips</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {['fitness', 'gaming', 'photography', 'cooking', 'fashion', 'tech'].map(ex => (
              <button key={ex} onClick={() => setQuery(ex)}
                className="px-3 py-1 text-xs bg-[#0f1117] border border-[#1a1d2e] text-gray-500 hover:text-white hover:border-purple-600/40 rounded-lg transition-all">
                {ex}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
