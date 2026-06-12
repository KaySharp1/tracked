import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

/**
 * GET /api/oauth/status?account_id=UUID&platform=instagram
 * GET /api/oauth/status?platform=instagram   ← all accounts for this agency
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const accountId = searchParams.get('account_id')
  const platform  = searchParams.get('platform')

  if (!platform) return NextResponse.json({ error: 'platform param required' }, { status: 400 })

  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
  )

  let query = supabase
    .from('oauth_tokens')
    .select('account_id, platform, expires_at, updated_at, scopes')
    .eq('platform', platform)

  if (accountId) query = query.eq('account_id', accountId)

  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  if (accountId) {
    // Single account — return flat object
    const tok = data?.[0] ?? null
    return NextResponse.json({
      connected: !!tok,
      expiresAt: tok?.expires_at ?? null,
      updatedAt: tok?.updated_at ?? null,
      scopes:    tok?.scopes    ?? null,
    })
  }

  // All accounts — return map keyed by account_id
  const map: Record<string, { connected: boolean; expiresAt: string | null; updatedAt: string | null; scopes: string[] | null }> = {}
  for (const tok of data ?? []) {
    map[tok.account_id] = {
      connected: true,
      expiresAt: tok.expires_at ?? null,
      updatedAt: tok.updated_at ?? null,
      scopes:    tok.scopes     ?? null,
    }
  }
  return NextResponse.json({ tokens: map })
}
