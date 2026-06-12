import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

/**
 * DELETE /api/oauth/disconnect
 * Body: { account_id: string; platform: string }
 *
 * Removes the stored OAuth token for the given account+platform.
 * RLS ensures you can only disconnect accounts that belong to your agency.
 */
export async function DELETE(request: NextRequest) {
  const body = await request.json() as { account_id?: string; platform?: string }
  const { account_id, platform } = body

  if (!account_id || !platform) {
    return NextResponse.json({ error: 'account_id and platform are required' }, { status: 400 })
  }

  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
  )

  const { error } = await supabase
    .from('oauth_tokens')
    .delete()
    .eq('account_id', account_id)
    .eq('platform', platform)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
