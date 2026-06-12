import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse, type NextRequest } from 'next/server'

async function makeClient() {
  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
  )
}

// GET /api/snapshots?account_id=UUID
export async function GET(request: NextRequest) {
  const account_id = request.nextUrl.searchParams.get('account_id')
  if (!account_id) return NextResponse.json({ error: 'account_id required' }, { status: 400 })

  const supabase = await makeClient()
  const { data, error } = await supabase
    .from('follower_snapshots')
    .select('*')
    .eq('account_id', account_id)
    .order('created_at', { ascending: true })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ snapshots: data })
}

// POST /api/snapshots  { account_id, followers, following, posts, bio, bio_link }
export async function POST(request: NextRequest) {
  const body = await request.json() as {
    account_id: string; followers?: number; following?: number
    posts?: number; bio?: string; bio_link?: string
  }

  if (!body.account_id) return NextResponse.json({ error: 'account_id required' }, { status: 400 })

  const supabase = await makeClient()
  const { data, error } = await supabase
    .from('follower_snapshots')
    .insert({
      account_id: body.account_id,
      followers:  body.followers  || 0,
      following:  body.following  || 0,
      posts:      body.posts      || 0,
      bio:        body.bio        || null,
      bio_link:   body.bio_link   || null,
    })
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ snapshot: data })
}
