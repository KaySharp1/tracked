import { type NextRequest } from 'next/server'

// Allowed CDN hosts — only proxy known social media CDN domains
const ALLOWED_HOSTS = [
  'cdninstagram.com',
  'fbcdn.net',
  'scontent',        // Instagram CDN subdomains
  'instagram.com',
  'tiktokcdn.com',
  'tiktok.com',
  'p16-sign',        // TikTok cover images
  'p19-sign',
  'p77-sign',
  'pbs.twimg.com',
  'abs.twimg.com',
  'video.twimg.com',
]

const REFERERS: Record<string, string> = {
  'cdninstagram.com': 'https://www.instagram.com/',
  'fbcdn.net':        'https://www.instagram.com/',
  'instagram.com':    'https://www.instagram.com/',
  'tiktokcdn.com':    'https://www.tiktok.com/',
  'tiktok.com':       'https://www.tiktok.com/',
  'twimg.com':        'https://twitter.com/',
}

function getAllowedReferer(host: string): string {
  for (const [key, val] of Object.entries(REFERERS)) {
    if (host.includes(key)) return val
  }
  return 'https://www.instagram.com/'
}

function isAllowed(host: string): boolean {
  return ALLOWED_HOSTS.some(h => host.includes(h))
}

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get('url')
  if (!raw) return new Response('url required', { status: 400 })

  let target: URL
  try {
    target = new URL(raw)
  } catch {
    return new Response('invalid url', { status: 400 })
  }

  if (!isAllowed(target.hostname)) {
    return new Response('host not allowed', { status: 403 })
  }

  try {
    const res = await fetch(target.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer':  getAllowedReferer(target.hostname),
        'Accept':   'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'Sec-Fetch-Dest':  'image',
        'Sec-Fetch-Mode':  'no-cors',
        'Sec-Fetch-Site':  'cross-site',
      },
      signal: AbortSignal.timeout(10000),
    })

    if (!res.ok) return new Response('upstream error', { status: 502 })

    const contentType = res.headers.get('content-type') || 'image/jpeg'
    const buf = await res.arrayBuffer()

    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type':  contentType,
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=3600',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch {
    return new Response('fetch failed', { status: 502 })
  }
}
