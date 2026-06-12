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
    NextResponse.redirect(`${origin}/scraper?tab=instagram&oauth_error=${encodeURIComponent(reason)}`)

  if (err) return fail('Access denied by Instagram.')
  if (!code || !state) return fail('Missing code or state from Instagram.')

  // Decode state
  let account_id: string
  try {
    const s = JSON.parse(Buffer.from(state, 'base64url').toString()) as { account_id: string; ts: number }
    account_id = s.account_id
    // Reject state older than 10 minutes (basic CSRF guard)
    if (Date.now() - s.ts > 600_000) return fail('OAuth session expired. Please try again.')
  } catch { return fail('Invalid state parameter.') }

  const appId       = process.env.INSTAGRAM_APP_ID!
  const appSecret   = process.env.INSTAGRAM_APP_SECRET!
  // Must match what was sent in the connect step — same dynamic origin
  const redirectUri = `${request.nextUrl.origin}/api/auth/instagram/callback`

  // 1. Exchange code → short-lived token
  const shortRes = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: appId, client_secret: appSecret, grant_type: 'authorization_code', redirect_uri: redirectUri, code }),
  })
  if (!shortRes.ok) return fail(`Token exchange failed (${shortRes.status}).`)
  const shortData = await shortRes.json() as { access_token: string; user_id: number }

  // 2. Exchange short-lived → long-lived (60-day) token
  let accessToken = shortData.access_token
  let expiresAt: string | null = null
  const longRes = await fetch(
    `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${appSecret}&access_token=${shortData.access_token}`
  )
  if (longRes.ok) {
    const longData = await longRes.json() as { access_token: string; expires_in: number }
    accessToken = longData.access_token
    expiresAt   = new Date(Date.now() + longData.expires_in * 1000).toISOString()
  }

  // 3. Fetch profile data from Graph API
  const profileRes = await fetch(
    `https://graph.instagram.com/v21.0/me?fields=id,username,name,biography,website,followers_count,media_count&access_token=${accessToken}`
  )
  const profile = profileRes.ok ? await profileRes.json() as Record<string, unknown> : null

  // 4. Persist token (upsert on account_id + platform)
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
  )

  await supabase.from('oauth_tokens').upsert({
    account_id,
    platform:      'instagram',
    access_token:  encryptToken(accessToken),
    expires_at:    expiresAt,
    scopes:        ['instagram_business_basic'],
    raw_user_id:   String(shortData.user_id),
    updated_at:    new Date().toISOString(),
  }, { onConflict: 'account_id,platform' })

  // 5. Save initial snapshot
  if (profile) {
    await supabase.from('follower_snapshots').insert({
      account_id,
      followers: (profile.followers_count as number) || 0,
      posts:     (profile.media_count    as number) || 0,
      bio:       (profile.biography      as string) || null,
      bio_link:  (profile.website        as string) || null,
    })
    // Update social_accounts.followers with fresh data
    await supabase.from('social_accounts')
      .update({ followers: String(profile.followers_count || ''), status: 'active' })
      .eq('id', account_id)
  }

  return NextResponse.redirect(`${origin}/scraper?tab=instagram&connected=${account_id}`)
}
