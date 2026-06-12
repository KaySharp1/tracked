import { NextResponse, type NextRequest } from 'next/server'

export async function GET(request: NextRequest) {
  const url = request.nextUrl.searchParams.get('url')
  if (!url) return NextResponse.json({ error: 'url required' }, { status: 400 })

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Trackify/1.0)',
        'Accept': 'text/html',
      },
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 3600 },
    })
    if (!res.ok) return NextResponse.json({ title: '', image: '' })

    const html = await res.text()

    const getTag = (property: string) => {
      const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i'))
        || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`, 'i'))
      return m?.[1] || ''
    }

    const title = getTag('og:title') || getTag('twitter:title')
      || (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '').trim().slice(0, 120)

    const image = getTag('og:image') || getTag('twitter:image')

    return NextResponse.json({ title, image })
  } catch {
    return NextResponse.json({ title: '', image: '' })
  }
}
