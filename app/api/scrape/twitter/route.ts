import { NextResponse, type NextRequest } from 'next/server'

export const maxDuration = 60
export const runtime = 'nodejs'

// apidojo/tweet-scraper response shapes
interface ApifyTweetAuthor {
  userName?: string
  name?: string
  description?: string
  url?: string
  location?: string
  followers?: number
  following?: number
  statusesCount?: number
  tweetCount?: number
  likeCount?: number
  isVerified?: boolean
  isBlueVerified?: boolean
  profileImageUrl?: string
  createdAt?: string
}

interface ApifyTweetItem {
  id?: string
  url?: string
  text?: string
  fullText?: string
  createdAt?: string
  retweetCount?: number
  replyCount?: number
  likeCount?: number
  quoteCount?: number
  viewCount?: number
  bookmarkCount?: number
  lang?: string
  isRetweet?: boolean
  isReply?: boolean
  isQuote?: boolean
  author?: ApifyTweetAuthor
  // some actors flatten author fields
  userName?: string
  name?: string
  description?: string
  followers?: number
  following?: number
  profileImageUrl?: string
  entities?: {
    hashtags?: Array<{ text?: string; tag?: string }>
  }
}

function pos(v: unknown): number {
  if (typeof v === 'number') return Math.max(0, v)
  if (typeof v === 'string') return Math.max(0, parseInt(v.replace(/[^0-9]/g, '')) || 0)
  return 0
}

export async function GET(request: NextRequest) {
  const username = request.nextUrl.searchParams.get('username')?.replace(/^@/, '').trim()
  if (!username) return NextResponse.json({ error: 'username param required' }, { status: 400 })

  const limitParam = request.nextUrl.searchParams.get('limit')
  const tweetLimit = Math.min(Math.max(parseInt(limitParam || '30') || 30, 10), 200)

  const token = process.env.APIFY_API_TOKEN
  if (!token) return NextResponse.json({ blocked: true, error: 'Apify not configured.', recentTweets: [] })

  try {
    // apidojo/tweet-scraper expects startUrls + maxItems
    const apifyRes = await fetch(
      `https://api.apify.com/v2/acts/apidojo~tweet-scraper/run-sync-get-dataset-items?token=${token}&timeout=55&memory=256`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startUrls: [{ url: `https://twitter.com/${username}` }],
          maxItems:   tweetLimit,
          addUserInfo: true,
        }),
        signal: AbortSignal.timeout(58000),
      }
    )

    if (!apifyRes.ok) {
      return NextResponse.json({ blocked: true, error: `Apify error ${apifyRes.status}`, recentTweets: [] })
    }

    const items = await apifyRes.json() as ApifyTweetItem[]
    if (!items?.length) {
      return NextResponse.json({ blocked: true, error: 'No tweets returned — account may be private or not found.', recentTweets: [] })
    }

    // Extract profile from first item's author or flat fields
    const first = items[0]
    const author = first.author || {}
    const profile = {
      userName:    author.userName    || first.userName    || username,
      name:        author.name        || first.name        || username,
      description: author.description || first.description || '',
      url:         author.url         || '',
      followers:   pos(author.followers  ?? first.followers),
      following:   pos(author.following  ?? first.following),
      tweets:      pos(author.tweetCount ?? author.statusesCount),
      isVerified:  Boolean(author.isVerified || author.isBlueVerified),
      avatar:      (author.profileImageUrl || first.profileImageUrl || '').replace('_normal', '_400x400'),
      createdAt:   author.createdAt || '',
    }

    // Map tweets — filter retweets for engagement calc, keep all for display
    const allTweets = items.map(t => ({
      id:        t.id       || '',
      text:      t.text || t.fullText || '',
      url:       t.url      || `https://x.com/${username}/status/${t.id || ''}`,
      createdAt: t.createdAt || '',
      timestamp: t.createdAt ? Math.floor(new Date(t.createdAt).getTime() / 1000) : 0,
      likes:     pos(t.likeCount),
      retweets:  pos(t.retweetCount),
      replies:   pos(t.replyCount),
      quotes:    pos(t.quoteCount),
      views:     pos(t.viewCount),
      bookmarks: pos(t.bookmarkCount),
      lang:      t.lang    || '',
      isRetweet: Boolean(t.isRetweet),
      isReply:   Boolean(t.isReply),
      isQuote:   Boolean(t.isQuote),
      hashtags:  (t.entities?.hashtags || [])
        .map(h => (h.text || h.tag || '').toLowerCase())
        .filter(Boolean),
    })).filter(t => t.id && t.text)

    const ownTweets = allTweets.filter(t => !t.isRetweet)

    // Top hashtags from own tweets
    const tagCounts: Record<string, number> = {}
    for (const t of ownTweets) {
      for (const tag of t.hashtags) {
        if (tag) tagCounts[tag] = (tagCounts[tag] || 0) + 1
      }
      // Also extract from text
      const textTags = t.text.match(/#([\w]+)/g) || []
      for (const tag of textTags) {
        const k = tag.slice(1).toLowerCase()
        if (k) tagCounts[k] = (tagCounts[k] || 0) + 1
      }
    }
    const topHashtags = Object.entries(tagCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([tag, count]) => ({ tag, count }))

    // Engagement stats (own tweets only)
    const followers = profile.followers
    const avgLikes    = ownTweets.length ? Math.round(ownTweets.reduce((s, t) => s + t.likes,    0) / ownTweets.length) : 0
    const avgRetweets = ownTweets.length ? Math.round(ownTweets.reduce((s, t) => s + t.retweets, 0) / ownTweets.length) : 0
    const avgViews    = ownTweets.length ? Math.round(ownTweets.reduce((s, t) => s + t.views,    0) / ownTweets.length) : 0
    const engagementRate = followers > 0
      ? parseFloat(((avgLikes + avgRetweets) / followers * 100).toFixed(2))
      : 0

    const topTweets = [...ownTweets].sort((a, b) => b.likes - a.likes).slice(0, 10)

    return NextResponse.json({
      blocked:    false,
      username:   profile.userName,
      name:       profile.name,
      bio:        profile.description,
      bioLink:    profile.url,
      followers:  profile.followers,
      following:  profile.following,
      tweets:     profile.tweets || allTweets.length,
      verified:   profile.isVerified,
      avatar:     profile.avatar,
      accountCreated: profile.createdAt || null,
      recentTweets:   allTweets,
      topTweets,
      topHashtags,
      avgLikes,
      avgRetweets,
      avgViews,
      engagementRate,
      source: 'apify',
    })
  } catch (err: unknown) {
    return NextResponse.json({
      blocked: true,
      error: err instanceof Error ? err.message : 'Failed to scrape via Apify.',
      recentTweets: [],
    })
  }
}
