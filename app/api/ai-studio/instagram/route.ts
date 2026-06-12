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
      max_tokens: 650,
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

  // Fetch IG profile data using existing scraper route
  const baseUrl = process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : 'http://localhost:3000'

  let igData: {
    recentPosts?: Array<{ caption?: string; likes?: number; comments?: number; hashtags?: string[] }>
    topHashtags?: Array<{ tag: string; count: number }>
    avgLikes?: number
    avgComments?: number
    engagementRate?: number
    followers?: number
    blocked?: boolean
  } = {}

  try {
    const igRes = await fetch(`${baseUrl}/api/scrape/instagram?username=${encodeURIComponent(username)}&limit=20`, {
      signal: AbortSignal.timeout(50000),
    })
    if (igRes.ok) igData = await igRes.json()
  } catch { /* fall through */ }

  if (igData.blocked || !igData.recentPosts?.length) {
    return NextResponse.json({ error: 'Could not fetch Instagram data. Account may be private or rate-limited.' }, { status: 422 })
  }

  // Build context for Claude
  const topCaptions = igData.recentPosts
    .slice(0, 10)
    .map((p, i) => `${i + 1}. Likes: ${p.likes ?? 0} | Caption: ${(p.caption ?? '').slice(0, 80)}`)
    .join('\n')

  const topTags = (igData.topHashtags ?? []).slice(0, 10).map(h => `#${h.tag}`).join(', ')

  const prompt = `You are a social media caption writer for a ${niche} ${platform} creator.

Here is Instagram data for @${username}:
- Followers: ${igData.followers ?? 'unknown'}
- Avg likes per post: ${igData.avgLikes ?? 0}
- Avg comments per post: ${igData.avgComments ?? 0}
- Engagement rate: ${igData.engagementRate ?? 0}%
- Top hashtags they use: ${topTags || 'none'}

Their top performing captions:
${topCaptions}

Based on what performs well for this creator and a ${tone} tone, generate 5 new captions for ${platform}. Each should:
- Be 1-3 sentences
- Match a ${tone} tone
- Be inspired by their best-performing content style
- End with a CTA

Also generate a hashtag pack of 20 relevant Instagram hashtags optimized for their niche.

Respond in this exact JSON format (no markdown, no extra text):
{
  "captions": [
    { "caption": "...", "inspiration": "brief note on what inspired it" },
    { "caption": "...", "inspiration": "..." },
    { "caption": "...", "inspiration": "..." },
    { "caption": "...", "inspiration": "..." },
    { "caption": "...", "inspiration": "..." }
  ],
  "hashtags": ["tag1", "tag2", "tag3", "tag4", "tag5", "tag6", "tag7", "tag8", "tag9", "tag10", "tag11", "tag12", "tag13", "tag14", "tag15", "tag16", "tag17", "tag18", "tag19", "tag20"]
}`

  try {
    const raw = await callClaude(prompt)
    const clean = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    const json = JSON.parse(clean)
    return NextResponse.json({
      ok: true,
      captions: json.captions ?? [],
      hashtags: json.hashtags ?? [],
      stats: {
        followers: igData.followers ?? 0,
        avgLikes: igData.avgLikes ?? 0,
        avgComments: igData.avgComments ?? 0,
        engagementRate: igData.engagementRate ?? 0,
        topHashtags: igData.topHashtags ?? [],
      },
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Claude failed' }, { status: 500 })
  }
}
