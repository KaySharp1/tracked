/**
 * Reddit App-Only OAuth (client credentials flow)
 * Docs: https://github.com/reddit-archive/reddit/wiki/OAuth2#application-only-oauth
 *
 * Setup (takes 2 min):
 * 1. Go to https://www.reddit.com/prefs/apps
 * 2. Click "create another app" → choose "script"
 * 3. Name: Trackify, redirect URI: http://localhost
 * 4. Copy the client_id (under the app name) and secret
 * 5. Add to .env.local:
 *    REDDIT_CLIENT_ID=your_id
 *    REDDIT_CLIENT_SECRET=your_secret
 */

const UA = 'Trackify/1.0 by TrackifyApp'

interface Token { access_token: string; expires_at: number }

// Module-level cache — tokens last 24h, reuse across requests
let _cached: Token | null = null
let _inflight: Promise<Token | null> | null = null

export async function getRedditToken(): Promise<string | null> {
  const id     = process.env.REDDIT_CLIENT_ID?.trim()
  const secret = process.env.REDDIT_CLIENT_SECRET?.trim()
  if (!id || !secret) return null // fall back to public API

  // Return cached token if still valid (with 60s buffer)
  if (_cached && Date.now() < _cached.expires_at - 60_000) return _cached.access_token

  // Deduplicate concurrent requests
  if (_inflight) return (await _inflight)?.access_token ?? null

  _inflight = (async (): Promise<Token | null> => {
    try {
      const creds = Buffer.from(`${id}:${secret}`).toString('base64')
      const res   = await fetch('https://www.reddit.com/api/v1/access_token', {
        method:  'POST',
        headers: {
          Authorization: `Basic ${creds}`,
          'User-Agent':  UA,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
        signal: AbortSignal.timeout(10000),
      })
      if (!res.ok) return null
      const d = await res.json()
      if (!d.access_token) return null
      const tok: Token = {
        access_token: d.access_token,
        expires_at:   Date.now() + (d.expires_in ?? 86400) * 1000,
      }
      _cached  = tok
      _inflight = null
      return tok
    } catch {
      _inflight = null
      return null
    }
  })()

  return (await _inflight)?.access_token ?? null
}

/**
 * Make an authenticated Reddit API request.
 * Automatically uses OAuth if credentials are configured, otherwise falls back
 * to the public JSON API (which may 403 in some environments).
 */
export async function redditFetch(path: string, opts?: RequestInit): Promise<Response> {
  const token = await getRedditToken()

  if (token) {
    // OAuth path: use oauth.reddit.com, strip .json suffix if present
    const cleanPath = path.replace(/\.json(\?|$)/, '$1').replace(/^https?:\/\/(?:www\.)?reddit\.com/, '')
    const url = `https://oauth.reddit.com${cleanPath}`
    return fetch(url, {
      ...opts,
      headers: {
        ...opts?.headers,
        Authorization: `Bearer ${token}`,
        'User-Agent':  UA,
        Accept:        'application/json',
      },
      signal: opts?.signal ?? AbortSignal.timeout(15000),
    })
  }

  // Fallback: public JSON API with full Chrome-like headers
  // These extra headers make Node.js requests look like real browser traffic,
  // which fixes 403s Reddit issues to Electron/server environments.
  const url = path.startsWith('http') ? path : `https://www.reddit.com${path}`
  // Ensure .json extension for public API
  const jsonUrl = (() => {
    const [base, qs] = url.split('?')
    const b = base.endsWith('.json') ? base : `${base}.json`
    return qs ? `${b}?${qs}` : b
  })()

  return fetch(jsonUrl, {
    ...opts,
    headers: {
      ...opts?.headers,
      'User-Agent':      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept':          'application/json, text/plain, */*',
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      'Sec-Fetch-Dest':  'empty',
      'Sec-Fetch-Mode':  'cors',
      'Sec-Fetch-Site':  'same-origin',
      'sec-ch-ua':       '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      'Cache-Control':   'no-cache',
      'Pragma':          'no-cache',
    },
    signal: opts?.signal ?? AbortSignal.timeout(15000),
  })
}
