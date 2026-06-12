import { NextResponse, type NextRequest } from 'next/server'

export const maxDuration = 60
export const runtime = 'nodejs'

async function callClaude(prompt: string): Promise<string> {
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
      max_tokens: 750,
      messages: [{ role: 'user', content: prompt }],
    }),
  })
  if (!res.ok) throw new Error(`Anthropic error ${res.status}`)
  const data = await res.json()
  return data.content?.[0]?.text ?? ''
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const username = sp.get('username')
  const niche = sp.get('niche') || 'adult content creator'
  const tone = sp.get('tone') || 'flirty'
  const platform = sp.get('platform') || 'OnlyFans'

  if (!username) return NextResponse.json({ error: 'username required' }, { status: 400 })

  const anthropicKey = process.env.ANTHROPIC_API_KEY
  if (!anthropicKey) return NextResponse.json({ error: 'ANTHROPIC_API_KEY not configured' }, { status: 500 })

  const baseUrl = process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : 'http://localhost:3000'

  let tkData: {
    videos?: Array<{
      desc?: string
      diggCount?: number
      playCount?: number
      shareCount?: number
      commentCount?: number
      musicMeta?: { musicName?: string; musicAuthor?: string }
    }>
    topHashtags?: Array<{ tag: string; count: number }>
    avgViews?: number
    avgLikes?: number
    engagementRate?: number
    followers?: number
    blocked?: boolean
  } = {}

  try {
    const tkRes = await fetch(`${baseUrl}/api/scrape/tiktok?username=${encodeURIComponent(username)}&limit=20`, {
      signal: AbortSignal.timeout(50000),
    })
    if (tkRes.ok) tkData = await tkRes.json()
  } catch { /* fall through */ }

  if (tkData.blocked || !tkData.videos?.length) {
    return NextResponse.json({ error: 'Could not fetch TikTok data. Account may be private or rate-limited.' }, { status: 422 })
  }

  // Extract music from top videos
  const musicSet: Record<string, number> = {}
  for (const v of tkData.videos ?? []) {
    const name = v.musicMeta?.musicName
    const author = v.musicMeta?.musicAuthor
    if (name) {
      const key = author ? `${name} – ${author}` : name
      musicSet[key] = (musicSet[key] || 0) + 1
    }
  }
  const topMusic = Object.entries(musicSet)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([track]) => track)

  const topVideos = (tkData.videos ?? [])
    .slice(0, 10)
    .map((v, i) => `${i + 1}. Views: ${v.playCount ?? 0} | Likes: ${v.diggCount ?? 0} | Caption: ${(v.desc ?? '').slice(0, 80)}`)
    .join('\n')

  const topTags = (tkData.topHashtags ?? []).slice(0, 10).map(h => `#${h.tag}`).join(', ')
  const musicContext = topMusic.length ? `Top trending sounds used:\n${topMusic.map((m, i) => `${i + 1}. ${m}`).join('\n')}` : ''

  const prompt = `You are a TikTok content strategist for a ${niche} ${platform} creator.

TikTok data for @${username}:
- Followers: ${tkData.followers ?? 'unknown'}
- Avg views per video: ${tkData.avgViews ?? 0}
- Avg likes per video: ${tkData.avgLikes ?? 0}
- Engagement rate: ${tkData.engagementRate ?? 0}%
- Top hashtags they use: ${topTags || 'none'}

${musicContext}

Their top performing video captions:
${topVideos}

Based on what performs well for this creator and a ${tone} tone, generate 5 TikTok captions for cross-promoting ${platform}. Each should:
- Be short and punchy (1-2 sentences max)
- Match a ${tone} tone
- Include a hook in the first few words
- Reference ${platform} naturally

Also generate a hashtag pack of 20 TikTok hashtags optimized for their niche and reach.

Also recommend 3 audio/sound strategies based on what they already use successfully.

Respond in this exact JSON format (no markdown, no extra text):
{
  "captions": [
    { "caption": "...", "hook": "the opening hook" },
    { "caption": "...", "hook": "..." },
    { "caption": "...", "hook": "..." },
    { "caption": "...", "hook": "..." },
    { "caption": "...", "hook": "..." }
  ],
  "hashtags": ["tag1", "tag2", "tag3", "tag4", "tag5", "tag6", "tag7", "tag8", "tag9", "tag10", "tag11", "tag12", "tag13", "tag14", "tag15", "tag16", "tag17", "tag18", "tag19", "tag20"],
  "audioRecommendations": [
    { "strategy": "...", "reason": "..." },
    { "strategy": "...", "reason": "..." },
    { "strategy": "...", "reason": "..." }
  ]
}`

  try {
    const raw = await callClaude(prompt)
    const clean = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    const json = JSON.parse(clean)
    return NextResponse.json({
      ok: true,
      captions: json.captions ?? [],
      hashtags: json.hashtags ?? [],
      audioRecommendations: json.audioRecommendations ?? [],
      topMusic,
      stats: {
        followers: tkData.followers ?? 0,
        avgViews: tkData.avgViews ?? 0,
        avgLikes: tkData.avgLikes ?? 0,
        engagementRate: tkData.engagementRate ?? 0,
      },
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Claude failed' }, { status: 500 })
  }
}
