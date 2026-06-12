import { NextResponse, type NextRequest } from 'next/server'

export const maxDuration = 60
export const runtime = 'nodejs'

// Only proxy known social media CDN domains
const ALLOWED_HOSTS = [
  'cdninstagram.com', 'fbcdn.net', 'scontent', 'instagram.com',
  'tiktokcdn.com', 'tiktok.com', 'v19-webapp.tiktok.com',
  'v16-webapp.tiktok.com', 'v77.tiktokcdn.com', 'api19-core-c',
  'p16-sign', 'p19-sign', 'p77-sign',
  'twimg.com', 'video.twimg.com',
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
  return 'https://www.tiktok.com/'
}

export async function GET(request: NextRequest) {
  const url      = request.nextUrl.searchParams.get('url')
  const filename = request.nextUrl.searchParams.get('filename') || 'video'

  if (!url) return NextResponse.json({ error: 'url required' }, { status: 400 })

  let host: string
  try {
    host = new URL(url).hostname
  } catch {
    return NextResponse.json({ error: 'Invalid URL' }, { status: 400 })
  }

  const allowed = ALLOWED_HOSTS.some(h => host.includes(h))
  if (!allowed) {
    return NextResponse.json({ error: 'Domain not allowed' }, { status: 403 })
  }

  try {
    const referer = getAllowedReferer(host)
    const upstream = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        'Referer':    referer,
        'Accept':     'video/mp4,video/*,*/*',
      },
      // Don't decompress — stream raw bytes
      // @ts-expect-error - Node.js fetch option
      compress: false,
    })

    if (!upstream.ok) {
      return NextResponse.json({ error: `Upstream ${upstream.status}` }, { status: upstream.status })
    }

    const contentType   = upstream.headers.get('content-type')   || 'video/mp4'
    const contentLength = upstream.headers.get('content-length')

    const safeFilename = filename.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80)
    const ext = contentType.includes('quicktime') ? 'mov' : 'mp4'

    const headers = new Headers({
      'Content-Type':        contentType,
      'Content-Disposition': `attachment; filename="${safeFilename}.${ext}"`,
      'Cache-Control':       'no-store',
    })
    if (contentLength) headers.set('Content-Length', contentLength)

    return new Response(upstream.body, { status: 200, headers })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Proxy failed' },
      { status: 500 }
    )
  }
}
