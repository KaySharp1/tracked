import { NextRequest, NextResponse } from 'next/server'
import { redditFetch } from '@/lib/reddit-auth'

export const maxDuration = 60
export const runtime = 'nodejs'

// ─── Claude helper ────────────────────────────────────────────────────────────

async function callClaude(prompt: string, maxTokens = 800): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY
  if (!key) throw new Error('ANTHROPIC_API_KEY not configured')
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: prompt }],
    }),
  })
  if (!res.ok) throw new Error(`Claude ${res.status}`)
  const d = await res.json()
  const text = (d.content?.[0]?.text ?? '').trim()
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
}

// ─── Reddit search ────────────────────────────────────────────────────────────

interface RedditSub {
  name: string
  subscribers: number
  description: string
  over18: boolean
  type: string
}

async function searchRedditForTerm(term: string): Promise<RedditSub[]> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await redditFetch(
        `/subreddits/search?q=${encodeURIComponent(term)}&include_over_18=on&limit=25&sort=relevance`
      )
      if (res.status === 429) { await new Promise(r => setTimeout(r, 1500 * (attempt + 1))); continue }
      if (!res.ok) return []
      const text = await res.text()
      if (text.startsWith('<')) return []
      const d = JSON.parse(text)
      return (d.data?.children ?? [])
        .map((c: { data: Record<string, unknown> }) => ({
          name:        String(c.data.display_name ?? ''),
          subscribers: Number(c.data.subscribers ?? 0),
          description: String(c.data.public_description ?? '').replace(/<[^>]+>/g, '').slice(0, 200),
          over18:      c.data.over18 === true,
          type:        String(c.data.subreddit_type ?? 'public'),
        }))
        .filter((s: RedditSub) => s.name && s.over18 && s.type === 'public')
    } catch { if (attempt < 2) await new Promise(r => setTimeout(r, 800)) }
  }
  return []
}

async function fetchRules(name: string): Promise<{ short_name: string; description: string }[]> {
  try {
    const res = await redditFetch(`/r/${encodeURIComponent(name)}/about/rules`)
    if (!res.ok) return []
    const d = await res.json()
    return (d.rules ?? []).map((r: { short_name?: string; description?: string }) => ({
      short_name:  String(r.short_name ?? ''),
      description: String(r.description ?? '').replace(/<[^>]+>/g, '').slice(0, 250),
    }))
  } catch { return [] }
}

// ─── SSE helpers ──────────────────────────────────────────────────────────────

function makeStream() {
  const encoder = new TextEncoder()
  let ctrl!: ReadableStreamDefaultController<Uint8Array>

  const readable = new ReadableStream<Uint8Array>({ start(c) { ctrl = c } })

  const send = (data: object) => {
    try { ctrl.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`)) } catch { /* closed */ }
  }
  const close = () => { try { ctrl.close() } catch { /* already closed */ } }

  return { readable, send, close }
}

// ─── Route ────────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const body = await req.json()
  const niche: string = body.niche?.trim() ?? ''
  const contentType: string = body.contentType ?? 'any'       // 'nude' | 'softcore' | 'notnude' | 'any'
  const bodyFeatures: string = body.bodyFeatures?.trim() ?? '' // e.g. "big ass, thick thighs, curvy"
  const age: string = body.age?.trim() ?? ''                  // e.g. "28"

  if (!niche) return NextResponse.json({ error: 'niche required' }, { status: 400 })
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'ANTHROPIC_API_KEY not configured' }, { status: 500 })

  // Build full model description for Claude
  const isNotNude = contentType === 'notnude' || contentType === 'clothed'
  const isSoftcore = contentType === 'softcore'
  const modelDesc = [
    niche,
    bodyFeatures && `body: ${bodyFeatures}`,
    age && `age ~${age}`,
    isNotNude ? 'content style: NOT nude, clothed/lingerie/implied only' :
    isSoftcore ? 'content style: softcore, tasteful/non-explicit nudity' : '',
  ].filter(Boolean).join(', ')

  const { readable, send, close } = makeStream()

  ;(async () => {
    try {
      send({ type: 'status', message: `Generating search terms for "${modelDesc}"…` })

      const contentConstraint = isNotNude
        ? `IMPORTANT: The model does NOT post nude photos. Only find subreddits that welcome clothed, lingerie, implied, or softcore content. EXCLUDE subreddits that require full nudity.`
        : isSoftcore
        ? `The model posts softcore/implied nudity — avoid subreddits that require fully explicit content.`
        : ''

      const termsRaw = await callClaude(`You are an expert in Reddit's NSFW adult content ecosystem.
The user is searching for subreddits for a content creator: "${modelDesc}"

Generate 8 SHORT (1-3 word) Reddit search queries to find relevant subreddits.
IMPORTANT: Keep terms short and simple — Reddit search works poorly with long phrases.
Search for BODY TYPES and STYLES, not content restrictions (the system handles filtering separately).
${bodyFeatures ? `Body features to target: ${bodyFeatures}` : ''}
${age ? `Age context (~${age}): include relevant age terms if meaningful (milf, mature, etc.)` : ''}

Examples of GOOD terms (short, searchable):
- "big ass" → ["pawg", "bigasses", "thick", "booty", "butt", "thicc", "bigbooty", "ass"]
- "curvy milf" → ["milf", "curvy", "mature", "thicc", "bbw", "cougar", "pawg", "voluptuous"]
- "lingerie" → ["lingerie", "panties", "thong", "bra", "stockings", "boudoir", "underwear"]
- "gym girl" → ["gymgirl", "fitness", "athletic", "workout", "flex", "gym", "fitgirl"]

BAD terms (too long, won't work): "big ass clothed", "pawg not nude", "thick girls clothed"

Return JSON only: { "terms": ["term1", "term2", "term3", "term4", "term5", "term6", "term7", "term8"] }`, 500)

      // Hardcoded semantic expansions as fallback when Claude refuses adult terms
      const SEED_TERMS: Record<string, string[]> = {
        'boobs':        ['boobs', 'breasts', 'busty', 'big boobs', 'natural boobs', 'topless', 'braless', 'tits'],
        'ass':          ['ass', 'butt', 'booty', 'pawg', 'thick', 'bigbutt', 'belfie', 'buttocks'],
        'big ass':      ['big ass', 'big booty', 'pawg', 'thick ass', 'fat ass', 'big butt', 'huge ass'],
        'pussy':        ['pussy', 'vagina', 'nsfw', 'gone wild', 'wet'],
        'dick':         ['dick', 'cock', 'penis', 'male nudity'],
        'sex':          ['sex', 'nsfw', 'adult', 'xxx', 'erotic'],
        'nude':         ['nude', 'nudity', 'naked', 'naturist', 'nudism', 'nsfw'],
        'not nude':     ['clothed', 'not nude', 'tease', 'implied', 'lingerie', 'boudoir', 'covered'],
        'notnude':      ['clothed', 'not nude', 'tease', 'implied', 'lingerie', 'boudoir', 'covered'],
        'softcore':     ['softcore', 'implied nude', 'tasteful', 'boudoir', 'lingerie', 'tease'],
        'lingerie':     ['lingerie', 'thong', 'panties', 'bra', 'stockings', 'underwear', 'sexy'],
        'clothed':      ['clothed', 'dressed', 'jeans', 'yoga pants', 'tight clothes', 'gym clothes'],
        'yoga pants':   ['yoga pants', 'leggings', 'spandex', 'workout', 'gym girl', 'fitness'],
        'fetish':       ['fetish', 'kink', 'bdsm', 'bondage', 'latex', 'leather'],
        'hookup':       ['hookup', 'hook up', 'casual sex', 'one night stand', 'fwb', 'r4r'],
        'hook up':      ['hook up', 'hookup', 'casual sex', 'fwb', 'r4r', 'nsa'],
        'fake tits':    ['fake tits', 'bolt on', 'augmented breasts', 'implants', 'boltedontits'],
        'onlyfans':     ['onlyfans', 'nsfw', 'content creator', 'adult creator'],
        'milf':         ['milf', 'mature women', 'older women', 'cougar', 'hot moms'],
        'bbw':          ['bbw', 'plus size', 'curvy', 'chubby', 'thick women'],
        'asian':        ['asian nsfw', 'asian women', 'asian babes', 'eastasian'],
        'latina':       ['latina', 'hispanic', 'latin women', 'latinx nsfw'],
        'lesbian':      ['lesbian', 'wlw', 'gay women', 'sapphic'],
        'gay':          ['gay', 'gay men', 'lgbtq nsfw', 'gay nsfw'],
        'feet':         ['feet', 'foot fetish', 'toes', 'soles'],
        'amateur':      ['amateur', 'homemade', 'real couple', 'real amateur'],
        'cosplay':      ['cosplay nsfw', 'cosplay sexy', 'anime cosplay', 'cosplay girls'],
        'curvy':        ['curvy', 'hourglass', 'thick', 'bbw', 'plus size', 'voluptuous'],
        'thick':        ['thick', 'pawg', 'curvy', 'thicc', 'big booty', 'chunky'],
        'petite':       ['petite', 'small', 'tiny', 'slim', 'petite girls'],
        'boudoir':      ['boudoir', 'implied nude', 'tasteful', 'softcore', 'artistic nude'],
        'bikini':       ['bikini', 'swimsuit', 'beach', 'swimwear', 'bikini body'],
      }

      const nLower = niche.toLowerCase().trim()
      const terms: string[] = (() => {
        try {
          const parsed = JSON.parse(termsRaw)
          if (Array.isArray(parsed.terms) && parsed.terms.length > 0) return parsed.terms.slice(0, 8)
          throw new Error('empty')
        } catch {
          // Claude refused — use seed table (base terms, no clothed modifiers — scoring handles nude filtering)
          const seed = SEED_TERMS[nLower]
          if (seed) return seed
          return [niche, `${niche} nsfw`, `${niche} 18+`, `${niche} reddit`]
        }
      })()

      send({ type: 'status', message: `Searching Reddit for: ${terms.slice(0, 3).join(', ')}…` })

      // ── Step 2: Search Reddit in small batches to avoid rate-limiting ─────────
      const subMap = new Map<string, RedditSub>()
      const SEARCH_BATCH = 3
      for (let i = 0; i < terms.length; i += SEARCH_BATCH) {
        const batch = terms.slice(i, i + SEARCH_BATCH)
        const settled = await Promise.allSettled(batch.map(t => searchRedditForTerm(t)))
        for (const r of settled) {
          if (r.status !== 'fulfilled') continue
          for (const sub of r.value) {
            const existing = subMap.get(sub.name)
            if (!existing || sub.subscribers > existing.subscribers) subMap.set(sub.name, sub)
          }
        }
        if (i + SEARCH_BATCH < terms.length) await new Promise(res => setTimeout(res, 400))
      }

      // ── Pre-filter: block clearly irrelevant categories ─────────────────────
      // Unless user explicitly asked for them in their niche/features
      const nicheAndFeatures = `${niche} ${bodyFeatures}`.toLowerCase()
      const userWantsAnime    = /anime|hentai|cosplay|drawn|cartoon/i.test(nicheAndFeatures)
      const userWantsAudio    = /audio|asmr/i.test(nicheAndFeatures)
      const userWantsJapanese = /japan|japanese|asian/i.test(nicheAndFeatures)

      // Extract dominant body part from niche+features to filter mismatches
      const wantsAss   = /\bass\b|butt|booty|booty|pawg|thick/i.test(nicheAndFeatures)
      const wantsBoobs = /\btits?\b|boobs?\b|breast|busty|chest/i.test(nicheAndFeatures)
      const wantsFeet  = /\bfeet?\b|foot|toes|soles/i.test(nicheAndFeatures)

      const ALWAYS_EXCLUDE = [
        // wrong content formats for visual creators
        /gonewildaudio/i, /audios?$/i,
        // hentai/anime unless requested
        ...(!userWantsAnime ? [/hentai/i, /\banime\b/i, /\bmanga\b/i, /drawn/i, /cartoon/i] : []),
        // Japan-specific unless requested
        ...(!userWantsJapanese ? [/nsfw_japan/i, /japan(ese)?nsfw/i] : []),
      ]

      // Wrong body-part filter: if user clearly wants ASS, drop tit-only subs
      const BODY_MISMATCH: RegExp[] = [
        ...(wantsAss && !wantsBoobs ? [/tinyTits?/i, /bigtits?/i, /besttits?/i, /tittydrop/i, /titdrop/i, /bigboobs/i, /flatChest/i] : []),
        ...(wantsBoobs && !wantsAss ? [/bigasses/i, /pawg/i, /bigbooty/i, /buttocks/i] : []),
        ...(wantsAss && !wantsFeet ? [/feet$/i, /footjob/i, /solesnsfw/i] : []),
      ]

      const EXCLUDE_PATTERNS = [...ALWAYS_EXCLUDE, ...BODY_MISMATCH]

      const isExcluded = (sub: RedditSub) => {
        const text = `${sub.name} ${sub.description}`.toLowerCase()
        return EXCLUDE_PATTERNS.some(p => p.test(text))
      }

      const deduplicated = Array.from(subMap.values())
        .filter(s => !isExcluded(s))
        .sort((a, b) => b.subscribers - a.subscribers)
        .slice(0, 35)

      // Fallback: if Reddit rate-limited all searches, seed with known good subs
      if (!deduplicated.length) {
        const FALLBACK: Record<string, string[]> = {
          ass:      ['bigasses', 'pawg', 'ass', 'PawgLove', 'BubbleButts', 'thick', 'girlsinyogapants', 'YogaPants', 'HungryButts'],
          boobs:    ['gonewild', 'busty', 'bigboobsgw', 'naturaltitties', 'BigBoobsGW', 'Boobies'],
          milf:     ['milf', 'HotMoms', 'cougar', 'MatureBeauty', 'MILFmaterial'],
          lingerie: ['lingerie', 'pantiesandstuff', 'UnderwearSelfies', 'thong'],
          gym:      ['girlsinyogapants', 'YogaPants', 'ThickFit', 'Leggings'],
        }
        const key = Object.keys(FALLBACK).find(k => nicheAndFeatures.includes(k)) ?? 'ass'
        const fb = (FALLBACK[key] ?? FALLBACK.ass)
        send({ type: 'status', message: `Fetching known ${key} subreddits (search unavailable)…` })
        const settled = await Promise.allSettled(
          fb.map(async name => {
            const r = await redditFetch(`/r/${name}/about`)
            if (!r.ok) return null
            const d = await r.json()
            if (!d?.data || d.data.subreddit_type !== 'public') return null
            return {
              name, subscribers: d.data.subscribers ?? 0,
              description: (d.data.public_description ?? '').replace(/<[^>]+>/g, '').slice(0, 200),
              over18: true, type: 'public',
            } as RedditSub
          })
        )
        settled.forEach(r => { if (r.status === 'fulfilled' && r.value) deduplicated.push(r.value) })
      }

      send({ type: 'status', message: `Found ${deduplicated.length} communities. Fetching rules…` })

      if (!deduplicated.length) {
        send({ type: 'done' })
        close()
        return
      }

      // ── Step 3: Fetch rules + stream each card as it's ready ────────────────
      // Process in small batches so cards appear progressively
      const withRules: Array<RedditSub & { rules: { short_name: string; description: string }[] }> = []

      const BATCH = 6
      for (let i = 0; i < deduplicated.length; i += BATCH) {
        const batch = deduplicated.slice(i, i + BATCH)
        const settled = await Promise.allSettled(
          batch.map(async sub => ({ ...sub, rules: await fetchRules(sub.name) }))
        )
        for (const r of settled) {
          if (r.status !== 'fulfilled') continue
          const sub = r.value
          withRules.push(sub)
          // Stream this card immediately (unscored — score comes at end)
          send({
            type: 'sub',
            data: {
              subreddit:              sub.name,
              subscribers:            sub.subscribers,
              isNSFW:                 sub.over18,
              reason:                 sub.description.slice(0, 120) || 'No description',
              requiresVerification:   null,  // filled in by scoring
              verificationNote:       null,
              allowsOC:               null,
              score:                  null,
            },
          })
        }
      }

      // ── Step 4: Claude scores all surviving subs with rules ──────────────────
      send({ type: 'status', message: `Scoring ${withRules.length} subreddits…` })

      const nudityNote = isNotNude
        ? `\nCRITICAL: The creator does NOT post nude content. Set requiresNudity=true for subs where rules say posts MUST be nude/explicit. Score those lower (2-4). Prefer subs that explicitly allow clothed, lingerie, implied, or softcore.`
        : isSoftcore
        ? `\nNote: Creator posts softcore/non-explicit content. Flag requiresNudity=true for subs that only allow fully explicit content.`
        : ''

      const scoringPrompt = `You are a strict filter for a content creator agency. Score subreddits ONLY for this exact model profile: ${modelDesc}
${nudityNote}

SCORING RULES — be harsh, not charitable:
- Score 1-2: Wrong body part focus (e.g. ass model → tits sub), audio-only, hentai/drawn, repost-only, age mismatch, or completely irrelevant
- Score 3-4: Loosely related, lots of barriers, or audience mismatch
- Score 5-6: Good audience but has issues (verification, no promo, mixed content)
- Score 7-8: Strong match — right body type, allows OC, large audience
- Score 9-10: Perfect match — right body type + large + allows clothed/creator promo

${wantsAss ? 'Model has big ass: subs about breasts/tits only get score 1. Ass-focused subs get a bonus.' : ''}
${wantsBoobs ? 'Model has notable chest: ass-only subs get score 1-2.' : ''}

Check rules carefully: "verification required"? "must be nude/explicit"? "no OF/promo"? These all drop score.

Data:
${withRules.map(s =>
  `r/${s.name} — ${s.subscribers.toLocaleString()} members
Description: ${s.description.slice(0, 130)}
Rules: ${s.rules.slice(0, 4).map(r => `${r.short_name}: ${r.description.slice(0, 130)}`).join(' | ') || 'None listed'}`
).join('\n---\n')}

Return JSON only — sorted by score descending (best first):
{
  "ranked": [
    {
      "subreddit": "name",
      "score": 8,
      "subscribers": 124000,
      "requiresVerification": false,
      "verificationNote": "",
      "requiresNudity": false,
      "allowsOC": true,
      "reason": "one sentence — be specific about why it's good or bad"
    }
  ]
}`

      const scoredRaw = await callClaude(scoringPrompt, 4000)
      const ranked = (() => {
        try {
          // Strip "r/" prefix Claude sometimes adds to subreddit names
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const raw = (JSON.parse(scoredRaw).ranked ?? []).map((r: any) => ({
            ...r,
            subreddit: String(r.subreddit ?? '').replace(/^r\//, ''),
          }))
          // Sort: good subs (score≥5) by score desc, then poor subs by score desc
          return raw.sort((a: any, b: any) => b.score - a.score)
        } catch { return [] }
      })()

      // Stream the scored update so frontend can replace unscored cards
      send({ type: 'scored', ranked, isNotNude })
      send({ type: 'done' })

    } catch (e) {
      send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
      send({ type: 'done' })
    } finally {
      close()
    }
  })()

  return new Response(readable, {
    headers: {
      'Content-Type':    'text/event-stream',
      'Cache-Control':   'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
