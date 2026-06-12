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

  const baseUrl = process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : 'http://localhost:3000'

  let twData: {
    recentTweets?: Array<{ text?: string; likes?: number; retweets?: number; views?: number; isRetweet?: boolean }>
    topHashtags?: Array<{ tag: string; count: number }>
    avgLikes?: number
    avgRetweets?: number
    avgViews?: number
    engagementRate?: number
    followers?: number
    blocked?: boolean
  } = {}

  try {
    const twRes = await fetch(`${baseUrl}/api/scrape/twitter?username=${encodeURIComponent(username)}&limit=20`, {
      signal: AbortSignal.timeout(50000),
    })
    if (twRes.ok) twData = await twRes.json()
  } catch { /* fall through */ }

  if (twData.blocked || !twData.recentTweets?.length) {
    return NextResponse.json({ error: 'Could not fetch Twitter data. Account may be private or rate-limited.' }, { status: 422 })
  }

  const ownTweets = (twData.recentTweets ?? []).filter(t => !t.isRetweet)

  const topTweets = [...ownTweets]
    .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))
    .slice(0, 10)
    .map((t, i) => `${i + 1}. Likes: ${t.likes ?? 0} | RTs: ${t.retweets ?? 0} | Views: ${t.views ?? 0}\n   Tweet: ${(t.text ?? '').slice(0, 200)}`)
    .join('\n')

  const topTags = (twData.topHashtags ?? []).slice(0, 10).map(h => `#${h.tag}`).join(', ')

  const prompt = `You are a Twitter/X content strategist for a ${niche} ${platform} creator.

Twitter data for @${username}:
- Followers: ${twData.followers ?? 'unknown'}
- Avg likes per tweet: ${twData.avgLikes ?? 0}
- Avg retweets: ${twData.avgRetweets ?? 0}
- Avg views: ${twData.avgViews ?? 0}
- Engagement rate: ${twData.engagementRate ?? 0}%
- Top hashtags they use: ${topTags || 'none'}

Their top performing tweets:
${topTweets}

Based on what performs well for this creator and a ${tone} tone, generate 5 tweets for promoting ${platform}. Each should:
- Be under 280 characters
- Match a ${tone} tone
- Have a strong hook or curiosity gap
- Reference ${platform} with a CTA

Also generate a hashtag pack of 15 relevant Twitter hashtags for their niche.

Respond in this exact JSON format (no markdown, no extra text):
{
  "captions": [
    { "caption": "...", "charCount": 0 },
    { "caption": "...", "charCount": 0 },
    { "caption": "...", "charCount": 0 },
    { "caption": "...", "charCount": 0 },
    { "caption": "...", "charCount": 0 }
  ],
  "hashtags": ["tag1", "tag2", "tag3", "tag4", "tag5", "tag6", "tag7", "tag8", "tag9", "tag10", "tag11", "tag12", "tag13", "tag14", "tag15"]
}`

  try {
    const raw = await callClaude(prompt)
    const clean = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    const json = JSON.parse(clean)
    // Fill in actual char counts
    const captions = (json.captions ?? []).map((c: { caption: string; charCount: number }) => ({
      ...c,
      charCount: (c.caption ?? '').length,
    }))
    return NextResponse.json({
      ok: true,
      captions,
      hashtags: json.hashtags ?? [],
      stats: {
        followers: twData.followers ?? 0,
        avgLikes: twData.avgLikes ?? 0,
        avgRetweets: twData.avgRetweets ?? 0,
        avgViews: twData.avgViews ?? 0,
        engagementRate: twData.engagementRate ?? 0,
      },
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Claude failed' }, { status: 500 })
  }
}
