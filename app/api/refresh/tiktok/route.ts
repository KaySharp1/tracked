import { NextResponse, type NextRequest } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { encryptToken, decryptToken } from '@/lib/encrypt'

/**
 * GET /api/refresh/tiktok?account_id=UUID   — refresh a single account
 * GET /api/refresh/tiktok                    — refresh all connected TikTok accounts
 *
 * Cron: pass Authorization: Bearer {CRON_SECRET} header.
 */
export async function GET(request: NextRequest) {
  const isCron = request.headers.get('authorization') === `Bearer ${process.env.CRON_SECRET}`
  const singleId = request.nextUrl.searchParams.get('account_id')

  // Must be a cron call with the secret, or a single-account request with a valid account_id
  if (!isCron && !singleId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const admin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  let query = admin.from('oauth_tokens').select('id, account_id, access_token, refresh_token, expires_at').eq('platform', 'tiktok')
  if (singleId) query = query.eq('account_id', singleId)

  const { data: tokens, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!tokens?.length) return NextResponse.json({ message: 'No connected TikTok accounts found.' })

  const results: { account_id: string; success: boolean; error?: string }[] = []

  for (const tok of tokens) {
    try {
      const rawRefresh = tok.refresh_token ? decryptToken(tok.refresh_token) : null
      let accessToken = decryptToken(tok.access_token)
      let newExpiresAt = tok.expires_at

      // Use refresh_token to get a fresh access_token if available
      if (rawRefresh) {
        const refreshRes = await fetch('https://open.tiktok.com/v2/oauth/token/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_key:    process.env.TIKTOK_CLIENT_KEY!,
            client_secret: process.env.TIKTOK_CLIENT_SECRET!,
            grant_type:    'refresh_token',
            refresh_token: rawRefresh,
          }),
        })
        if (refreshRes.ok) {
          const rd = await refreshRes.json() as { access_token: string; refresh_token?: string; expires_in?: number }
          accessToken  = rd.access_token
          newExpiresAt = rd.expires_in ? new Date(Date.now() + rd.expires_in * 1000).toISOString() : null
          await admin.from('oauth_tokens').update({
            access_token:  encryptToken(accessToken),
            refresh_token: rd.refresh_token ? encryptToken(rd.refresh_token) : tok.refresh_token,
            expires_at:    newExpiresAt,
            updated_at:    new Date().toISOString(),
          }).eq('id', tok.id)
        }
      }

      // Fetch fresh user stats
      const fields = 'open_id,display_name,bio_description,profile_deep_link,is_verified,follower_count,following_count,likes_count,video_count'
      const infoRes = await fetch(`https://open.tiktok.com/v2/user/info/?fields=${fields}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!infoRes.ok) { results.push({ account_id: tok.account_id, success: false, error: `Stats fetch ${infoRes.status}` }); continue }

      const user = (await infoRes.json() as { data: { user: Record<string, unknown> } })?.data?.user
      if (user) {
        await admin.from('follower_snapshots').insert({
          account_id: tok.account_id,
          followers:  (user.follower_count  as number) || 0,
          following:  (user.following_count as number) || 0,
          posts:      (user.video_count     as number) || 0,
          bio:        (user.bio_description as string) || null,
          bio_link:   (user.profile_deep_link as string) || null,
        })
        await admin.from('social_accounts')
          .update({ followers: String(user.follower_count || '') })
          .eq('id', tok.account_id)
      }

      results.push({ account_id: tok.account_id, success: true })
    } catch (err: unknown) {
      results.push({ account_id: tok.account_id, success: false, error: err instanceof Error ? err.message : 'Unknown' })
    }
  }

  return NextResponse.json({ refreshed: results.length, results })
}
