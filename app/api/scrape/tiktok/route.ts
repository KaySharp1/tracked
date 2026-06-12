import { NextResponse, type NextRequest } from 'next/server'

export const maxDuration = 60

interface ApifyTikTokItem {
  id?: string
  text?: string
  desc?: string
  diggCount?: number
  playCount?: number
  commentCount?: number
  shareCount?: number
  createTime?: number
  covers?: string[]
  imageUrl?: string
  webVideoUrl?: string
  hashtags?: { name?: string; title?: string }[]
  authorMeta?: {
    fans?: number
    followerCount?: number
    following?: number
    followingCount?: number
    heart?: number
    heartCount?: number
    video?: number
    videoCount?: number
    nickName?: string
    name?: string
    signature?: string
    bioLink?: string
    verified?: boolean
    avatar?: string
  }
}

function parseCount(v: unknown): number {
  if (typeof v === 'number') return v
  if (typeof v === 'string') {
    const n = parseFloat(v.replace(/[KkMmBb].*/, ''))
    if (v.match(/[Kk]/)) return Math.round(n * 1000)
    if (v.match(/[Mm]/)) return Math.round(n * 1_000_000)
    if (v.match(/[Bb]/)) return Math.round(n * 1_000_000_000)
    return Math.round(n) || 0
  }
  return 0
}

export async function GET(request: NextRequest) {
  const username = request.nextUrl.searchParams.get('username')
  if (!username) return NextResponse.json({ error: 'username required' }, { status: 400 })

  const clean = username.replace(/^@/, '').trim()
  const limitParam = request.nextUrl.searchParams.get('limit')
  const resultsPerPage = Math.min(Math.max(parseInt(limitParam || '50') || 50, 10), 200)
  const token = process.env.APIFY_API_TOKEN
  if (!token) return NextResponse.json({ blocked: true, error: 'Apify not configured.' })

  try {
    const apifyRes = await fetch(
      `https://api.apify.com/v2/acts/clockworks~tiktok-scraper/run-sync-get-dataset-items?token=${token}&timeout=55&memory=256`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profiles: [`https://www.tiktok.com/@${clean}`],
          resultsPerPage,
          scrapeType: 'user',
        }),
        signal: AbortSignal.timeout(58000),
      }
    )

    if (!apifyRes.ok) {
      return NextResponse.json({ blocked: true, error: `Apify error ${apifyRes.status}` })
    }

    const items = await apifyRes.json() as ApifyTikTokItem[]
    if (!items?.length) {
      return NextResponse.json({ blocked: true, error: 'No data returned — account may be private or not found.' })
    }

    // Profile data comes from authorMeta of first item
    const meta = items[0].authorMeta || {}

    // Map videos
    const videos = items.map(item => ({
      id:           item.id || '',
      description:  item.text || item.desc || '',
      playCount:    parseCount(item.playCount),
      likeCount:    parseCount(item.diggCount),
      commentCount: parseCount(item.commentCount),
      shareCount:   parseCount(item.shareCount),
      createTime:   item.createTime || 0,
      cover:        (item.covers && item.covers[0]) || item.imageUrl || '',
      url:          item.webVideoUrl || `https://www.tiktok.com/@${clean}/video/${item.id || ''}`,
    })).filter(v => v.id)

    // Top hashtags — from item.hashtags + extracted from description
    const tagCounts: Record<string, number> = {}
    for (const item of items) {
      const tags: string[] = []
      // From dedicated hashtags array
      if (item.hashtags) {
        for (const h of item.hashtags) {
          const t = (h.name || h.title || '').toLowerCase().replace(/^#/, '')
          if (t) tags.push(t)
        }
      }
      // From description text
      const desc = item.text || item.desc || ''
      const extracted = (desc.match(/#[\w]+/g) || []).map((t: string) => t.slice(1).toLowerCase())
      tags.push(...extracted)

      for (const t of tags) {
        if (t) tagCounts[t] = (tagCounts[t] || 0) + 1
      }
    }
    const topHashtags = Object.entries(tagCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([tag, count]) => ({ tag, count }))

    // Engagement stats
    const followers = parseCount(meta.fans ?? meta.followerCount)
    const avgViews    = videos.length ? Math.round(videos.reduce((s, v) => s + v.playCount,    0) / videos.length) : 0
    const avgLikes    = videos.length ? Math.round(videos.reduce((s, v) => s + v.likeCount,    0) / videos.length) : 0
    const avgComments = videos.length ? Math.round(videos.reduce((s, v) => s + v.commentCount, 0) / videos.length) : 0
    const engagementRate = followers > 0
      ? parseFloat(((avgLikes + avgComments) / followers * 100).toFixed(2))
      : 0

    const nickname = meta.nickName || meta.name || clean
    return NextResponse.json({
      blocked:     false,
      username:    clean,
      nickname,
      fullName:    nickname,
      followers,
      following:   parseCount(meta.following ?? meta.followingCount),
      likes:       parseCount(meta.heart ?? meta.heartCount),
      posts:       parseCount(meta.video ?? meta.videoCount),
      bio:         meta.signature || '',
      bioLink:     meta.bioLink || '',
      isVerified:  Boolean(meta.verified),
      avatar:      meta.avatar || '',
      videos,
      topHashtags,
      avgViews,
      avgLikes,
      avgComments,
      engagementRate,
      source: 'apify',
    })
  } catch (err: unknown) {
    return NextResponse.json({
      blocked: true,
      error: err instanceof Error ? err.message : 'Failed to scrape via Apify.',
    })
  }
}
