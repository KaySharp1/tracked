import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

function makeClient() {
  const cookieStore = cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
  )
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = makeClient()
  const { data, error } = await supabase
    .from('social_accounts')
    .select('subreddits')
    .eq('id', params.id)
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ subreddits: data?.subreddits ?? [] })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = makeClient()
  const { subreddits } = await req.json() as { subreddits: string[] }
  const cleaned = Array.from(new Set(subreddits.map(s => s.trim()).filter(Boolean)))
  const { error } = await supabase
    .from('social_accounts')
    .update({ subreddits: cleaned })
    .eq('id', params.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ subreddits: cleaned })
}
