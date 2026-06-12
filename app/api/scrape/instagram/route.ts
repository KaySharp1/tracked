import { NextResponse, type NextRequest } from 'next/server'

export const maxDuration = 60

// ─── Shared post shape (both actors return similar fields) ────────────────────

interface IgPostRaw {
  id?: string
  shortCode?: string
  url?: string
  displayUrl?: string
  images?: string[]
  likesCount?: number
  commentsCount?: number
  type?: string
  timestamp?: string
  caption?: string
  hashtags?: string[]
  videoViewCount?: number
  videoPlayCount?: number
  videoUrl?: string
  // instagram-post-scraper flat fields
  ownerUsername?: string
  ownerFullName?: string
  followersCount?: number
  followsCount?: number
  isVerified?: boolean
  profilePicUrl?: string
}

// apify/instagram-scraper: details mode returns profile objects with latestPosts
interface IgProfileRaw {
  username?: string
  fullName?: string
  biography?: string
  externalUrl?: string
  followersCount?: number
  followsCount?: number
  postsCount?: number
  profilePicUrl?: string
  isPrivate?: boolean
  isVerified?: boolean
  latestPosts?: IgPostRaw[]
}

function mapPost(post: IgPostRaw) {
  return {
    id:         post.id        || '',
    shortcode:  post.shortCode || '',
    url:        post.url       || '',
    thumb:      post.displayUrl || (post.images?.[0]) || '',
    likes:      post.likesCount    || 0,
    comments:   post.commentsCount || 0,
    isVideo:    post.type === 'Video' || post.type === 'Sidecar',
    videoViews: post.videoPlayCount || post.videoViewCount || 0,
    videoUrl:   post.videoUrl || '',
    caption:    post.caption || '',
    timestamp:  post.timestamp ? Math.floor(new Date(post.timestamp).getTime() / 1000) : 0,
    hashtags:   post.hashtags || [],
  }
}

export async function GET(request: NextRequest) {
  const username = request.nextUrl.searchParams.get('username')
  if (!username) return NextResponse.json({ error: 'username required' }, { status: 400 })

  const clean = username.replace(/^@/, '').trim()
  const limitParam = request.nextUrl.searchParams.get('limit')
  const resultsLimit = Math.min(Math.max(parseInt(limitParam || '30') || 30, 10), 200)
  const token = process.env.APIFY_API_TOKEN
  if (!token) return NextResponse.json({ blocked: true, error: 'Apify not configured.' })

  const profileUrl = `https://www.instagram.com/${clean}/`

  // ── Attempt 1: apify/instagram-scraper (profile + latestPosts) ───────────────
  try {
    const res = await fetch(
      `https://api.apify.com/v2/acts/apify~instagram-scraper/run-sync-get-dataset-items?token=${token}&timeout=50&memory=512`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          directUrls: [profileUrl],
          resultsType: 'details',
          resultsLimit,
        }),
        signal: AbortSignal.timeout(52000),
      }
    )

    if (res.ok) {
      const items = await res.json() as IgProfileRaw[]
      const p = items?.[0]
      if (p && (p.followersCount !== undefined || p.latestPosts?.length)) {
        const posts = (p.latestPosts || []).map(mapPost)
        return buildResponse(clean, p, posts)
      }
    }
  } catch { /* fall through */ }

  // ── Attempt 2: apify/instagram-post-scraper (posts with embedded owner info) ──
  try {
    const res = await fetch(
      `https://api.apify.com/v2/acts/apify~instagram-post-scraper/run-sync-get-dataset-items?token=${token}&timeout=50&memory=256`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          usernames: [clean],
          resultsLimit,
        }),
        signal: AbortSignal.timeout(52000),
      }
    )

    if (res.ok) {
      const items = await res.json() as IgPostRaw[]
      if (items?.length) {
        const first = items[0]
        // Build a synthetic profile from the first post's owner fields
        const profile: IgProfileRaw = {
          username:      first.ownerUsername || clean,
          fullName:      first.ownerFullName || '',
          followersCount: first.followersCount,
          followsCount:  first.followsCount,
          profilePicUrl: first.profilePicUrl || '',
          isVerified:    first.isVerified,
          postsCount:    items.length,
        }
        const posts = items.map(mapPost)
        return buildResponse(clean, profile, posts)
      }
    }
  } catch { /* fall through */ }

  return NextResponse.json({ blocked: true, error: 'Could not scrape Instagram — account may be private, or Apify quota exhausted.' })
}

function buildResponse(clean: string, p: IgProfileRaw, posts: ReturnType<typeof mapPost>[]) {
  // Top hashtags
  const tagCounts: Record<string, number> = {}
  for (const post of posts) {
    const tags = [
      ...post.hashtags,
      ...(post.caption.match(/#[\w]+/g) || []).map(t => t.slice(1)),
    ]
    for (const t of tags) {
      const key = t.toLowerCase().replace(/^#/, '')
      if (key) tagCounts[key] = (tagCounts[key] || 0) + 1
    }
  }
  const topHashtags = Object.entries(tagCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag, count]) => ({ tag, count }))

  // Engagement stats
  const avgLikes    = posts.length ? Math.round(posts.reduce((s, p) => s + p.likes,    0) / posts.length) : 0
  const avgComments = posts.length ? Math.round(posts.reduce((s, p) => s + p.comments, 0) / posts.length) : 0
  const followers   = p.followersCount || 0
  const engagementRate = followers > 0
    ? parseFloat(((avgLikes + avgComments) / followers * 100).toFixed(2))
    : 0

  const topPosts = [...posts].sort((a, b) => b.likes - a.likes).slice(0, 3)

  return NextResponse.json({
    blocked:     false,
    username:    p.username    || clean,
    fullName:    p.fullName    || '',
    followers,
    following:   p.followsCount   || 0,
    posts:       p.postsCount     || posts.length,
    bio:         p.biography      || '',
    bioLink:     p.externalUrl    || '',
    isPrivate:   Boolean(p.isPrivate),
    isVerified:  Boolean(p.isVerified),
    avatar:      p.profilePicUrl  || '',
    recentPosts: posts,
    topPosts,
    topHashtags,
    avgLikes,
    avgComments,
    engagementRate,
    source:      'apify',
    authMethod:  'public',
  })
}
