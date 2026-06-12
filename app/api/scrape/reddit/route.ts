import { NextResponse, type NextRequest } from 'next/server'
import { redditFetch } from '@/lib/reddit-auth'

export const maxDuration = 60
export const runtime = 'nodejs'

function decodeHtml(text: string): string {
  return (text || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
}

const REDDIT_OWN = /^https?:\/\/(www\.)?(i\.redd\.it|preview\.redd\.it|styles\.redditmedia\.com|external-preview\.redd\.it|v\.redd\.it|reddit\.com|redditmedia\.com|redditstatic\.com|redd\.it|thumbs\.redditmedia\.com)/i

function labelFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '')
    const KNOWN: Record<string, string> = {
      'onlyfans.com': 'OnlyFans', 'fansly.com': 'Fansly', 'linktr.ee': 'Linktree',
      'beacons.ai': 'Beacons', 'getmysocials.com': 'GetMySocials', 'allmylinks.com': 'AllMyLinks',
      'bio.link': 'Bio.link', 'stan.store': 'Stan Store', 'msha.ke': 'Milkshake',
      'snipfeed.co': 'Snipfeed', 'tap.bio': 'Tap.bio', 'koji.to': 'Koji',
      'direct.me': 'Direct.me', 'fanvue.com': 'Fanvue', 'manyvids.com': 'ManyVids',
      'instagram.com': 'Instagram', 'tiktok.com': 'TikTok', 'twitter.com': 'Twitter',
      'x.com': 'Twitter/X', 'youtube.com': 'YouTube', 'discord.gg': 'Discord',
      'discord.com': 'Discord', 'patreon.com': 'Patreon', 'throne.com': 'Throne',
    }
    return KNOWN[host] || host.split('.')[0].charAt(0).toUpperCase() + host.split('.')[0].slice(1)
  } catch { return 'Link' }
}

function extractBioLinks(text: string): { url: string; label: string }[] {
  const decoded  = decodeHtml(text)
  const urlRegex = /(https?:\/\/[^\s\)"'\]\\]+)/g
  const matches  = decoded.match(urlRegex) || []
  const unique   = [...new Set(matches.filter(url => !REDDIT_OWN.test(url)))]
  return unique.map(url => ({ url, label: labelFromUrl(url) }))
}

function formatAge(createdUtc: number): string {
  const ageDays = Math.floor((Date.now() / 1000 - createdUtc) / 86400)
  const years   = Math.floor(ageDays / 365)
  const months  = Math.floor((ageDays % 365) / 30)
  const days    = ageDays % 30
  if (years > 0) return `${years}y ${months}m`
  if (months > 0) return `${months}m ${days}d`
  return `${ageDays}d`
}

type PostRow = {
  id: string; title: string; subreddit: string
  score: number; upvoteRatio: number; created: number
  url: string; numComments: number
}

function parsePost(c: { data: Record<string, unknown> }): PostRow {
  return {
    id:          c.data.id as string,
    title:       decodeHtml(c.data.title as string),
    subreddit:   c.data.subreddit as string,
    score:       c.data.score as number,
    upvoteRatio: c.data.upvote_ratio as number,
    created:     c.data.created_utc as number,
    url:         `https://reddit.com${c.data.permalink as string}`,
    numComments: c.data.num_comments as number,
  }
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

async function rFetch(path: string, retries = 3): Promise<Response | null> {
  for (let attempt = 0; attempt < retries; attempt++) {
    const res = await redditFetch(path)
    if (res.status === 429) { await sleep(2000 * (attempt + 1)); continue }
    return res
  }
  return null
}

export async function GET(request: NextRequest) {
  const username = request.nextUrl.searchParams.get('username')
  if (!username) return NextResponse.json({ error: 'username is required' }, { status: 400 })

  const rangeDays = Math.max(1, parseInt(request.nextUrl.searchParams.get('range') || '90', 10))
  const cutoffTs  = Date.now() / 1000 - rangeDays * 86400

  try {
    const aboutRes = await redditFetch(`/user/${encodeURIComponent(username)}/about`)

    if (aboutRes.status === 404) {
      return NextResponse.json(
        { error: 'Account not found — may be shadowbanned or does not exist.', isShadowbanned: true },
        { status: 404 }
      )
    }
    if (!aboutRes.ok) {
      return NextResponse.json(
        { error: `Reddit returned ${aboutRes.status}. Add REDDIT_CLIENT_ID + REDDIT_CLIENT_SECRET to .env.local to fix 403 errors.` },
        { status: 502 }
      )
    }

    const aboutJson = await aboutRes.json()
    const u = aboutJson.data

    if (u.is_suspended) {
      return NextResponse.json({
        username, isSuspended: true, isShadowbanned: false,
        karma: { total: 0, post: 0, comment: 0 },
        accountAge: 'Suspended', accountCreated: u.created_utc || 0,
        bio: '', bioLinks: [], icon: '', posts: [],
        total_posts_fetched: 0, pages_fetched: 0, oldest_post_date: null, high_volume: false,
      })
    }

    const POST_LIMIT = 1000
    const allPosts: PostRow[] = []
    let after: string | null = null
    let pages = 0
    let reachedCutoff = false

    while (allPosts.length < POST_LIMIT && !reachedCutoff) {
      let pageUrl = `/user/${encodeURIComponent(username)}/submitted?limit=100&sort=new&raw_json=1`
      if (after) pageUrl += `&after=${encodeURIComponent(after)}`

      const res = await rFetch(pageUrl)
      if (!res || !res.ok) break

      pages++
      const json = await res.json()
      const children: { data: Record<string, unknown> }[] = json.data?.children ?? []
      if (children.length === 0) break

      for (const child of children) {
        const post = parsePost(child)
        allPosts.push(post)
        if (post.created < cutoffTs) { reachedCutoff = true; break }
      }

      after = json.data?.after as string | null
      if (!after || children.length < 100) break
      await sleep(500)
    }

    // Fallback: Reddit search API
    if (allPosts.length === 0) {
      try {
        const searchRes = await redditFetch(
          `/search?q=author%3A${encodeURIComponent(username)}&sort=new&limit=100&t=year&raw_json=1`
        )
        if (searchRes.ok) {
          const sj = await searchRes.json()
          const children: { data: Record<string, unknown> }[] = sj.data?.children ?? []
          for (const child of children) allPosts.push(parsePost(child))
        }
      } catch { /* ignore */ }
    }

    if (!allPosts.length) {
      return NextResponse.json(
        { error: 'Account not found or no public posts.', isShadowbanned: true },
        { status: 404 }
      )
    }

    const highVolume     = allPosts.length >= 900
    const oldestPost     = allPosts[allPosts.length - 1]
    const oldestPostDate = oldestPost ? new Date(oldestPost.created * 1000).toISOString().slice(0, 10) : null

    const pubDesc    = decodeHtml((u.subreddit?.public_description as string) || '')
    const longDesc   = decodeHtml((u.subreddit?.description as string) || '')
    const submitLabel = decodeHtml((u.subreddit?.submit_link_label as string) || '')
    const bioLinks   = extractBioLinks(`${pubDesc} ${longDesc} ${submitLabel}`)

    const icon =
      (u.icon_img as string)?.replace(/\?.*$/, '') ||
      (u.subreddit?.icon_img as string)?.replace(/\?.*$/, '') ||
      (u.subreddit?.header_img as string)?.replace(/\?.*$/, '') ||
      ''

    return NextResponse.json({
      username,
      isSuspended:    false,
      isShadowbanned: false,
      karma: {
        total:   (u.total_karma   as number) || 0,
        post:    (u.link_karma    as number) || 0,
        comment: (u.comment_karma as number) || 0,
      },
      accountCreated:      u.created_utc as number,
      accountAge:          formatAge(u.created_utc as number),
      bio:                 pubDesc,
      bioLinks,
      icon,
      posts:               allPosts,
      total_posts_fetched: allPosts.length,
      pages_fetched:       pages,
      oldest_post_date:    oldestPostDate,
      high_volume:         highVolume,
    })
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to reach Reddit. Try again.' },
      { status: 500 }
    )
  }
}
