'use client'

/**
 * lib/limits.ts
 *
 * Usage-limit helpers — compare current DB counts against the active license.
 */

import { createClient } from '@/lib/supabase'
import { getStoredLicense } from '@/lib/license'

export interface LimitResult {
  allowed:  boolean
  current:  number
  max:      number
  plan:     string
}

export interface LicenseUsage {
  accounts: LimitResult
  users:    LimitResult
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getLicenseMax(field: 'max_accounts' | 'max_users'): { max: number; plan: string } {
  const stored = getStoredLicense()
  if (!stored || !stored.valid) return { max: 0, plan: 'none' }
  return { max: stored[field] ?? 0, plan: stored.plan }
}

// ─── Account limit ────────────────────────────────────────────────────────────

export async function checkAccountLimit(): Promise<LimitResult> {
  const { max, plan } = getLicenseMax('max_accounts')
  const unlimited = max === -1 || max >= 999

  const supabase = createClient()
  const { data: profile } = await supabase
    .from('profiles').select('agency_id').single()
  if (!profile?.agency_id) return { allowed: unlimited, current: 0, max, plan }

  const { count } = await supabase
    .from('social_accounts')
    .select('id', { count: 'exact', head: true })
    .eq('agency_id', profile.agency_id)

  const current = count ?? 0
  return { allowed: unlimited || current < max, current, max, plan }
}

// ─── User limit ───────────────────────────────────────────────────────────────

export async function checkUserLimit(): Promise<LimitResult> {
  const { max, plan } = getLicenseMax('max_users')
  const unlimited = max === -1 || max >= 999

  const supabase = createClient()
  const { data: profile } = await supabase
    .from('profiles').select('agency_id').single()
  if (!profile?.agency_id) return { allowed: unlimited, current: 0, max, plan }

  const { count } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('agency_id', profile.agency_id)

  const current = count ?? 0
  return { allowed: unlimited || current < max, current, max, plan }
}

// ─── Combined usage ───────────────────────────────────────────────────────────

export async function getLicenseUsage(): Promise<LicenseUsage> {
  const [accounts, users] = await Promise.all([checkAccountLimit(), checkUserLimit()])
  return { accounts, users }
}
