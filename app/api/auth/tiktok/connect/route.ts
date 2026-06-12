import { NextResponse, type NextRequest } from 'next/server'
import { randomBytes, createHash } from 'crypto'

/**
 * GET /api/auth/tiktok/connect?account_id=UUID
 *
 * Starts the TikTok OAuth v2 flow (Login Kit with PKCE).
 * Requires a TikTok Developer App with Login Kit product.
 * See .env.local for setup instructions.
 */
export async function GET(request: NextRequest) {
  const account_id = request.nextUrl.searchParams.get('account_id')
  if (!account_id) {
    return NextResponse.json({ error: 'account_id query param is required' }, { status: 400 })
  }

  const clientKey = process.env.TIKTOK_CLIENT_KEY?.trim()

  if (!clientKey) {
    return NextResponse.json({
      error: 'TikTok OAuth not configured. Add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET to .env.local',
    }, { status: 500 })
  }

  // Derive redirect URI from live request origin — works on both :3000 and :3737
  const redirectUri = `${new URL(request.url).origin}/api/auth/tiktok/callback`

  // PKCE — TikTok v2 requires S256 code challenge
  const codeVerifier  = randomBytes(40).toString('base64url')
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')
  const state         = Buffer.from(JSON.stringify({ account_id, ts: Date.now() })).toString('base64url')

  const params = new URLSearchParams({
    client_key:             clientKey,
    response_type:          'code',
    scope:                  'user.info.basic,user.info.profile,user.info.stats',
    redirect_uri:           redirectUri,
    state,
    code_challenge:         codeChallenge,
    code_challenge_method:  'S256',
  })

  const response = NextResponse.redirect(`https://www.tiktok.com/v2/auth/authorize/?${params}`)

  // Store code_verifier in a short-lived cookie so the callback can use it
  response.cookies.set('tiktok_pkce', codeVerifier, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge:   600,
    path:     '/',
  })

  return response
}
