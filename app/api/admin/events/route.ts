import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { SupabaseClient } from '@supabase/supabase-js'

async function getSupabaseAdmin(): Promise<SupabaseClient> {
  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
  ) as unknown as SupabaseClient
}

async function assertSuperAdmin(supabase: SupabaseClient): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  return data?.role === 'super_admin'
}

export async function GET(request: NextRequest) {
  const supabase = await getSupabaseAdmin()
  if (!await assertSuperAdmin(supabase)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const params   = request.nextUrl.searchParams
  const keyFilter  = params.get('key') || ''
  const typeFilter = params.get('type') || ''
  const limit      = Math.min(parseInt(params.get('limit') || '200'), 500)

  let query = supabase
    .from('license_events')
    .select('id, key, agency_id, event_type, details, ip_address, created_at, agency:agencies(name)')
    .order('created_at', { ascending: false })
    .limit(limit)

  if (keyFilter)  query = query.ilike('key', `%${keyFilter}%`)
  if (typeFilter) query = query.eq('event_type', typeFilter)

  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ events: data || [] })
}
