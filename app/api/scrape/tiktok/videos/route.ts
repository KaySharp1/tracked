import { NextResponse, type NextRequest } from 'next/server'

export const maxDuration = 60

export interface TikTokVideo {
  id:           string
  description:  string
  playCount:    number
  likeCount:    number
  commentCount: number
  shareCount:   number
  createTime:   number   // unix timestamp
  cover:        string   // thumbnail URL
  url:          string
  videoUrl?:    string   // direct CDN video URL for download (may be absent)
}

function parseCount(v: unknown): number {
  if (typeof v === 'number') return v
  if (typeof v === 'string') return parseInt(v.replace(/[^0-9]/g, '')) || 0
  return 0
}

export async function GET(request: NextRequest) {
  const username = request.nextUrl.searchParams.get('username')
  if (!username) return NextResponse.json({ error: 'username required' }, { status: 400 })

  const clean = username.replace(/^@/, '').trim()
  const token = process.env.APIFY_API_TOKEN
  if (!token) return NextResponse.json({ blocked: true, error: 'Apify not configured.', videos: [] })

  try {
    const apifyRes = await fetch(
      `https://api.apify.com/v2/acts/clockworks~tiktok-scraper/run-sync-get-dataset-items?token=${token}&timeout=55&memory=256`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profiles: [`https://www.tiktok.com/@${clean}`],
          resultsPerPage: 50,
          scrapeType: 'user',
        }),
        signal: AbortSignal.timeout(58000),
      }
    )

    if (!apifyRes.ok) {
      return NextResponse.json({ blocked: true, error: `Apify error ${apifyRes.status}`, videos: [] })
    }

    const items = await apifyRes.json() as Record<string, unknown>[]
    if (!items?.length) {
      return NextResponse.json({ blocked: true, error: 'No videos found.', videos: [] })
    }

    const videos: TikTokVideo[] = items
      .map(item => ({
        id:           String(item.id || ''),
        description:  String(item.text || item.desc || ''),
        playCount:    parseCount(item.playCount),
        likeCount:    parseCount(item.diggCount),
        commentCount: parseCount(item.commentCount),
        shareCount:   parseCount(item.shareCount),
        createTime:   Number(item.createTime || 0),
        cover:        String((item.covers as string[] | undefined)?.[0] || item.imageUrl || ''),
        url:          String(item.webVideoUrl || `https://www.tiktok.com/@${clean}/video/${item.id || ''}`),
        videoUrl:     String(item.videoUrl || item.downloadAddr || (item.videoMeta as Record<string,unknown>)?.downloadAddr || '') || undefined,
      }))
      .filter(v => v.id)
      .sort((a, b) => b.playCount - a.playCount)

    const totalViews = videos.reduce((s, v) => s + v.playCount, 0)
    const avgViews   = videos.length > 0 ? Math.round(totalViews / videos.length) : 0

    return NextResponse.json({
      blocked: false,
      username: clean,
      videos,
      totalViews,
      avgViews,
      videoCount: videos.length,
    })
  } catch (err: unknown) {
    return NextResponse.json({
      blocked: true,
      error: err instanceof Error ? err.message : 'Failed to fetch videos via Apify.',
      videos: [],
    })
  }
}
