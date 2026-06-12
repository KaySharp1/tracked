import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { encryptToken } from '@/lib/encrypt'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl
  const code  = searchParams.get('code')
  const state = searchParams.get('state')
  const err   = searchParams.get('error')

  const fail = (reason: string) =>
    NextResponse.redirect(`${origin}/scraper?tab=tiktok&oauth_error=${encodeURIComponent(reason)}`)

  if (err) return fail('Access denied by TikTok.')
  if (!code || !state) return fail('Missing code or state from TikTok.')

  // Decode state
  let account_id: string
  try {
    const s = JSON.parse(Buffer.from(state, 'base64url').toString()) as { account_id: string; ts: number }
    account_id = s.account_id
    if (Date.now() - s.ts > 600_000) return fail('OAuth session expired. Please try again.')
  } catch { return fail('Invalid state parameter.') }

  const cookieStore  = await cookies()
  const codeVerifier = cookieStore.get('tiktok_pkce')?.value
  if (!codeVerifier) return fail('PKCE verifier missing. Please start the connection again.')

  const clientKey    = process.env.TIKTOK_CLIENT_KEY!
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET!
  // Must match connect step — same dynamic origin
  const redirectUri  = `${request.nextUrl.origin}/api/auth/tiktok/callback`

  // Exchange code → access token
  const tokenRes = await fetch('https://open.tiktok.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: clientKey, client_secret: clientSecret,
      code, grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
  })
  if (!tokenRes.ok) return fail(`TikTok token exchange failed (${tokenRes.status}).`)
  const tokenData = await tokenRes.json() as {
    access_token: string; refresh_token?: string
    expires_in?: number; open_id: string; scope: string
  }

  const expiresAt = tokenData.expires_in
    ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString()
    : null

  // Fetch user info
  const fields = 'open_id,union_id,display_name,bio_description,profile_deep_link,is_verified,follower_count,following_count,likes_count,video_count'
  const infoRes = await fetch(`https://open.tiktok.com/v2/user/info/?fields=${fields}`, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  })
  const infoData = infoRes.ok ? (await infoRes.json() as { data: { user: Record<string, unknown> } })?.data?.user : null

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
  )

  await supabase.from('oauth_tokens').upsert({
    account_id,
    platform:       'tiktok',
    access_token:   encryptToken(tokenData.access_token),
    refresh_token:  tokenData.refresh_token ? encryptToken(tokenData.refresh_token) : null,
    expires_at:     expiresAt,
    scopes:         tokenData.scope?.split(',') ?? [],
    raw_user_id:    tokenData.open_id,
    updated_at:     new Date().toISOString(),
  }, { onConflict: 'account_id,platform' })

  if (infoData) {
    await supabase.from('follower_snapshots').insert({
      account_id,
      followers: (infoData.follower_count  as number) || 0,
      following: (infoData.following_count as number) || 0,
      posts:     (infoData.video_count     as number) || 0,
      bio:       (infoData.bio_description as string) || null,
      bio_link:  (infoData.profile_deep_link as string) || null,
    })
    await supabase.from('social_accounts')
      .update({ followers: String(infoData.follower_count || '') })
      .eq('id', account_id)
  }

  // Clear PKCE cookie
  const response = NextResponse.redirect(`${origin}/scraper?tab=tiktok&connected=${account_id}`)
  response.cookies.delete('tiktok_pkce')
  return response
}
