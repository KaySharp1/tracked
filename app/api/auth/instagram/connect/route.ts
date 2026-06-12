import { NextResponse, type NextRequest } from 'next/server'

/**
 * GET /api/auth/instagram/connect?account_id=UUID
 *
 * Starts the Instagram OAuth flow (Instagram API with Instagram Login).
 * Requires a Meta App with "Instagram" product + instagram_business_basic scope.
 * See .env.local for setup instructions.
 */
export async function GET(request: NextRequest) {
  const account_id = request.nextUrl.searchParams.get('account_id')
  if (!account_id) {
    return NextResponse.json({ error: 'account_id query param is required' }, { status: 400 })
  }

  const appId = process.env.INSTAGRAM_APP_ID?.trim()

  if (!appId) {
    return NextResponse.json({
      error: 'Instagram OAuth not configured. Add INSTAGRAM_APP_ID to .env.local',
    }, { status: 500 })
  }

  // Derive redirect URI from the live request origin so both
  // localhost:3000 (dev) and localhost:3737 (Electron) work without config changes.
  const redirectUri = `${new URL(request.url).origin}/api/auth/instagram/callback`

  // Encode account_id + timestamp in state — decoded in the callback
  const state = Buffer.from(JSON.stringify({ account_id, ts: Date.now() })).toString('base64url')

  const params = new URLSearchParams({
    enable_fb_login:     '0',
    force_authentication:'1',
    client_id:           appId,
    redirect_uri:        redirectUri,
    response_type:       'code',
    scope:               'instagram_business_basic',
    state,
  })

  return NextResponse.redirect(`https://www.instagram.com/oauth/authorize?${params}`)
}
