import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient }             from '@supabase/ssr'
import { cookies }                         from 'next/headers'

export const runtime = 'nodejs'

// ─── Supabase admin client (service role — bypasses RLS) ─────────────────────

function adminClient() {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { cookies: { getAll: () => [], setAll: () => {} } }
  )
}

async function getCallerRole(): Promise<string | null> {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: () => {},
      },
    }
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  return data?.role ?? null
}

// ─── GET /api/admin/licenses — list all keys + agencies + stats ──────────────

export async function GET(request: NextRequest) {
  const role = await getCallerRole()
  if (role !== 'super_admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const sb = adminClient()
  const section = request.nextUrl.searchParams.get('section')

  if (section === 'agencies') {
    const { data, error } = await sb
      .from('agencies')
      .select('id, name, slug, created_at, profiles:profiles(count)')
      .order('created_at', { ascending: false })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    // Attach license info per agency
    const { data: licKeys } = await sb
      .from('license_keys')
      .select('agency_id, key, plan, status, expires_at, max_users, max_accounts, max_devices')
      .not('agency_id', 'is', null)
    const licByAgency: Record<string, typeof licKeys> = {}
    for (const l of licKeys || []) {
      if (!l.agency_id) continue
      if (!licByAgency[l.agency_id]) licByAgency[l.agency_id] = []
      licByAgency[l.agency_id]!.push(l)
    }
    const agencies = (data || []).map(a => ({
      ...a,
      member_count: (a.profiles as unknown as { count: number }[])?.[0]?.count ?? 0,
      licenses: licByAgency[a.id] || [],
    }))
    return NextResponse.json({ agencies })
  }

  const { data, error } = await sb
    .from('license_keys')
    .select('*, agency:agency_id(name)')
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Device counts per key
  const { data: deviceCounts } = await sb
    .from('license_devices')
    .select('key')
  const devCountMap: Record<string, number> = {}
  for (const d of deviceCounts || []) {
    devCountMap[d.key] = (devCountMap[d.key] || 0) + 1
  }
  const keysWithDevices = (data || []).map(k => ({ ...k, device_count: devCountMap[k.key] || 0 }))

  return NextResponse.json({ keys: keysWithDevices })
}

// ─── POST /api/admin/licenses — generate a new key ───────────────────────────

export async function POST(request: NextRequest) {
  const role = await getCallerRole()
  if (role !== 'super_admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json() as {
    plan: string; max_users: number; max_accounts: number; max_devices?: number
    expires_at?: string | null; notes?: string
  }

  const { data, error } = await adminClient().rpc('admin_generate_license', {
    p_plan:         body.plan,
    p_max_users:    body.max_users,
    p_max_accounts: body.max_accounts,
    p_max_devices:  body.max_devices ?? null,
    p_expires_at:   body.expires_at ?? null,
    p_notes:        body.notes ?? null,
  })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ key: data })
}

// ─── PATCH /api/admin/licenses — update key (revoke / extend / clear machine) ─

export async function PATCH(request: NextRequest) {
  const role = await getCallerRole()
  if (role !== 'super_admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json() as {
    id: string
    action: 'revoke' | 'reactivate' | 'extend' | 'clear_machine'
    expires_at?: string
  }

  const sb = adminClient()

  if (body.action === 'revoke') {
    const { error } = await sb.from('license_keys').update({ status: 'revoked' }).eq('id', body.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  } else if (body.action === 'reactivate') {
    const { error } = await sb.from('license_keys').update({ status: 'active' }).eq('id', body.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  } else if (body.action === 'extend' && body.expires_at) {
    const { error } = await sb.from('license_keys')
      .update({ expires_at: body.expires_at, status: 'active' }).eq('id', body.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  } else if (body.action === 'clear_machine') {
    const { error } = await sb.from('license_keys')
      .update({ machine_id: null, activated_at: null }).eq('id', body.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
