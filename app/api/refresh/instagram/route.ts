import { NextResponse, type NextRequest } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { encryptToken, decryptToken } from '@/lib/encrypt'

/**
 * GET /api/refresh/instagram?account_id=UUID   — refresh a single account
 * GET /api/refresh/instagram                    — refresh all connected IG accounts
 *
 * Can be called by the user (browser, via button) or by a cron job with
 * the Authorization: Bearer {CRON_SECRET} header.
 */
export async function GET(request: NextRequest) {
  const isCron = request.headers.get('authorization') === `Bearer ${process.env.CRON_SECRET}`
  const singleId = request.nextUrl.searchParams.get('account_id')

  // Must be a cron call with the secret, or a single-account request with a valid account_id
  if (!isCron && !singleId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // Admin client bypasses RLS — needed for cron calls without user session
  const admin = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  // Build query — all IG tokens or just one
  let query = admin.from('oauth_tokens').select('id, account_id, access_token, expires_at').eq('platform', 'instagram')
  if (singleId) query = query.eq('account_id', singleId)

  const { data: tokens, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!tokens?.length) return NextResponse.json({ message: 'No connected Instagram accounts found.' })

  const results: { account_id: string; success: boolean; error?: string }[] = []

  for (const tok of tokens) {
    try {
      const rawToken = decryptToken(tok.access_token)

      // Refresh the long-lived token (Instagram allows refreshing any time it's valid)
      const refreshRes = await fetch(
        `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${rawToken}`
      )

      let newToken = rawToken
      let expiresAt = tok.expires_at

      if (refreshRes.ok) {
        const rd = await refreshRes.json() as { access_token: string; expires_in: number }
        newToken  = rd.access_token
        expiresAt = new Date(Date.now() + rd.expires_in * 1000).toISOString()
      }

      // Fetch fresh stats
      const profileRes = await fetch(
        `https://graph.instagram.com/v21.0/me?fields=id,username,biography,website,followers_count,media_count&access_token=${newToken}`
      )
      const profile = profileRes.ok ? await profileRes.json() as Record<string, unknown> : null

      // Update token
      await admin.from('oauth_tokens').update({
        access_token: encryptToken(newToken),
        expires_at:   expiresAt,
        updated_at:   new Date().toISOString(),
      }).eq('id', tok.id)

      // Save snapshot
      if (profile) {
        await admin.from('follower_snapshots').insert({
          account_id: tok.account_id,
          followers:  (profile.followers_count as number) || 0,
          posts:      (profile.media_count     as number) || 0,
          bio:        (profile.biography       as string) || null,
          bio_link:   (profile.website         as string) || null,
        })
        await admin.from('social_accounts')
          .update({ followers: String(profile.followers_count || '') })
          .eq('id', tok.account_id)
      }

      results.push({ account_id: tok.account_id, success: true })
    } catch (err: unknown) {
      results.push({ account_id: tok.account_id, success: false, error: err instanceof Error ? err.message : 'Unknown error' })
    }
  }

  return NextResponse.json({ refreshed: results.length, results })
}
