import { NextResponse, type NextRequest } from 'next/server'
import { redditFetch } from '@/lib/reddit-auth'

export const maxDuration = 60
export const runtime = 'nodejs'

async function callClaude(prompt: string, maxTokens = 750): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY
  if (!key) throw new Error('ANTHROPIC_API_KEY not configured')
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: prompt }],
    }),
  })
  if (!res.ok) throw new Error(`Anthropic error ${res.status}`)
  const data = await res.json()
  const text = (data.content?.[0]?.text ?? '').trim()
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
}

// ─── POST — streaming batch caption generation (SSE) ──────────────────────────

async function fetchSubData(sub: string): Promise<{ sub: string; titles: string[]; subscribers: number }> {
  const [postsRes, aboutRes] = await Promise.allSettled([
    redditFetch(`/r/${sub}/top?t=week&limit=10`),
    redditFetch(`/r/${sub}/about`),
  ])
  const titles: string[] = []
  if (postsRes.status === 'fulfilled' && postsRes.value.ok) {
    const d = await postsRes.value.json()
    for (const c of d?.data?.children ?? []) if (c?.data?.title) titles.push(c.data.title)
  }
  let subscribers = 0
  if (aboutRes.status === 'fulfilled' && aboutRes.value.ok) {
    const d = await aboutRes.value.json()
    subscribers = d?.data?.subscribers ?? 0
  }
  return { sub, titles, subscribers }
}

export async function POST(req: NextRequest) {
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'ANTHROPIC_API_KEY not configured' }, { status: 500 })
  const body = await req.json()
  // Allow up to 30 subreddits
  const subList: string[] = (body.subreddits ?? []).map((s: string) => s.trim()).filter(Boolean).slice(0, 30)
  const tone         = body.tone         || 'flirty'
  const platform     = body.platform     || 'OnlyFans'
  const niche        = body.niche        || 'adult content creator'
  const captionCount = Math.min(3, Math.max(1, Number(body.captionCount) || 2))

  if (!subList.length) return NextResponse.json({ error: 'No subreddits provided' }, { status: 400 })

  // Single sub refresh — keep as JSON response for the refresh button
  if (subList.length === 1) {
    try {
      const data = await fetchSubData(subList[0])
      if (!data.titles.length) return NextResponse.json({ results: [] })
      const captionSlots = Array.from({ length: captionCount }, (_, i) => `"caption ${i + 1}"`).join(', ')
      const prompt = `Write ${captionCount} caption(s) for r/${data.sub} (${data.subscribers.toLocaleString()} members) for a ${niche} ${platform} creator.
Top posts: ${data.titles.slice(0, 5).join(' | ')}
Match the community tone. Subtle call-to-action. Not explicit.
Return JSON only: { "results": [{ "subreddit": "${data.sub}", "captions": [${captionSlots}], "topPostTitles": ["t1","t2","t3"] }] }`
      const raw = await callClaude(prompt, 1500)
      const d = JSON.parse(raw)
      const results = (d.results ?? []).map((r: { subreddit: string; captions: string[]; topPostTitles: string[] }) => ({
        ...r, subscribers: data.subscribers,
      }))
      return NextResponse.json({ results })
    } catch { return NextResponse.json({ results: [] }) }
  }

  // Multiple subs — SSE stream in batches of 8
  const encoder = new TextEncoder()
  let ctrl!: ReadableStreamDefaultController<Uint8Array>
  const readable = new ReadableStream<Uint8Array>({ start(c) { ctrl = c } })
  const send = (data: object) => {
    try { ctrl.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`)) } catch { /* closed */ }
  }
  const close = () => { try { ctrl.close() } catch { /* already closed */ } }

  const BATCH = 8
  const totalBatches = Math.ceil(subList.length / BATCH)

  ;(async () => {
    try {
      const captionSlots = Array.from({ length: captionCount }, (_, i) => `"caption ${i + 1}"`).join(', ')

      for (let i = 0; i < subList.length; i += BATCH) {
        const batch = subList.slice(i, i + BATCH)
        const batchNum = Math.floor(i / BATCH) + 1

        send({ type: 'status', message: `Fetching posts for subs ${i + 1}–${Math.min(i + BATCH, subList.length)} of ${subList.length}…` })

        // Fetch all subs in this batch in parallel
        const fetched = await Promise.allSettled(batch.map(fetchSubData))
        const validSubs = fetched
          .filter((r): r is PromiseFulfilledResult<{ sub: string; titles: string[]; subscribers: number }> => r.status === 'fulfilled')
          .map(r => r.value)
          .filter(s => s.titles.length > 0)

        if (!validSubs.length) continue

        send({ type: 'status', message: `Generating captions for batch ${batchNum}/${totalBatches}…` })

        const prompt = `You are a caption writer for a ${niche} ${platform} content creator.
Write ${captionCount} caption(s) per subreddit that feel native to that community's tone.
Engaging, match the vibe, reference trending topics naturally. Not explicit. Subtle call-to-action.

Top posts this week:
${validSubs.map(s => `r/${s.sub} (${s.subscribers.toLocaleString()} members): ${s.titles.slice(0, 5).join(' | ')}`).join('\n')}

Return JSON only:
{
  "results": [
    { "subreddit": "name", "captions": [${captionSlots}], "topPostTitles": ["title 1", "title 2", "title 3"] }
  ]
}`

        try {
          const raw = await callClaude(prompt, 3000)
          const d = JSON.parse(raw)
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const results = (d.results ?? []).map((r: any) => {
            const meta = validSubs.find(s => s.sub === r.subreddit)
            return { ...r, subscribers: meta?.subscribers ?? 0 }
          })
          send({ type: 'batch', results })
        } catch { /* skip this batch if Claude parse fails */ }
      }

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
      'Content-Type':      'text/event-stream',
      'Cache-Control':     'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}

// ─── Fetch subreddit top posts via Reddit public JSON API ─────────────────────

async function fetchSubredditTitles(subList: string[]): Promise<string[]> {
  const titles: string[] = []

  await Promise.allSettled(subList.map(async sub => {
    try {
      const res = await redditFetch(`/r/${sub}/top?t=week&limit=25`)
      if (!res.ok) return
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await res.json() as any
      const posts = data?.data?.children ?? []
      for (const p of posts) {
        const title = p?.data?.title
        if (title) titles.push(String(title))
      }
    } catch { /* ignore per-sub failures */ }
  }))

  return titles
}

// ─── Route ───────────────────────────────────────────────────────────────────

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const subreddits = sp.get('subreddits') || 'onlyfans,fansly,AdultContentCreators'
  const niche    = sp.get('niche')    || 'adult content creator'
  const tone     = sp.get('tone')     || 'flirty'
  const platform = sp.get('platform') || 'OnlyFans'

  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'ANTHROPIC_API_KEY not configured' }, { status: 500 })

  const subList   = subreddits.split(',').map(s => s.trim()).filter(Boolean).slice(0, 5)
  const allTitles = await fetchSubredditTitles(subList)

  if (allTitles.length === 0) {
    return NextResponse.json({ error: 'Could not fetch Reddit posts. Check subreddit names are correct and public.' }, { status: 422 })
  }

  const titlesText = allTitles.slice(0, 30).map((t, i) => `${i + 1}. ${t}`).join('\n')

  const prompt = `You are a social media caption writer for a ${niche} ${platform} creator.

Here are trending Reddit post titles from relevant subreddits this week:
${titlesText}

Based on these trending topics and the ${tone} tone, generate 5 unique captions for ${platform} posts. Each caption should:
- Be 1-3 sentences
- Match a ${tone} tone
- Reference or be inspired by one of the trending topics
- Include a call-to-action at the end

Also generate a hashtag pack of 15 relevant hashtags for ${platform}.

Respond in this exact JSON format (no markdown, no extra text):
{
  "captions": [
    { "caption": "...", "topic": "brief topic it references" },
    { "caption": "...", "topic": "..." },
    { "caption": "...", "topic": "..." },
    { "caption": "...", "topic": "..." },
    { "caption": "...", "topic": "..." }
  ],
  "hashtags": ["tag1", "tag2", "tag3", "tag4", "tag5", "tag6", "tag7", "tag8", "tag9", "tag10", "tag11", "tag12", "tag13", "tag14", "tag15"]
}`

  try {
    const raw   = await callClaude(prompt)
    const clean = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    const json  = JSON.parse(clean)
    return NextResponse.json({
      ok: true,
      captions:       json.captions       ?? [],
      hashtags:       json.hashtags       ?? [],
      trendingTitles: allTitles.slice(0, 10),
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Claude failed' }, { status: 500 })
  }
}
