'use client'

/**
 * lib/license.ts
 *
 * License validation with dual persistence:
 *   1. localStorage  — fast, works offline, 24-hour cache
 *   2. Supabase profiles.license_key — survives cache clears / device changes
 *
 * Flow:
 *   - Activate key → validate → store in localStorage + set cookie
 *   - After login  → link key to agency (profiles.license_key + license_keys.agency_id)
 *   - On load      → localStorage first; if empty → fetch from profiles.license_key
 *   - Middleware   → cookie check; if no cookie but user authed → DB fallback to restore it
 */

import { createClient } from '@/lib/supabase'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface LicenseInfo {
  key:          string
  valid:        boolean
  plan:         string
  expires_at:   string | null
  max_users:    number
  max_accounts: number
  max_devices:  number
  agency_id:    string | null
  reason?:      string
  validated_at: number   // ms timestamp of last successful validation
}

export interface ValidateResult {
  valid:        boolean
  plan:         string
  expires_at:   string | null
  max_users:    number
  max_accounts: number
  max_devices:  number
  agency_id:    string | null
  reason?:      string
}

export interface LicenseDevice {
  id:          string
  key:         string
  device_id:   string
  device_name: string | null
  ip_address:  string | null
  first_seen:  string
  last_seen:   string
}

// ─── Constants ────────────────────────────────────────────────────────────────

const STORAGE_KEY    = 'trackify_license'
const DEVICE_KEY     = 'trackify_device_id'
const CACHE_TTL_MS   = 24 * 60 * 60 * 1000   // 24 h
const COOKIE_MAX_AGE = 90000                   // 25 h in seconds

// ─── Device / Machine ID ─────────────────────────────────────────────────────

export function getMachineId(): string {
  if (typeof window === 'undefined') return 'ssr'
  let id = localStorage.getItem(DEVICE_KEY)
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(DEVICE_KEY, id) }
  return id
}

export function getDeviceName(): string {
  if (typeof window === 'undefined') return 'Server'
  const ua  = navigator.userAgent
  const os  = /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : 'Unknown OS'
  const br  = /Edg\//.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : 'Browser'
  return `${br} on ${os}`
}

// ─── Key helpers ──────────────────────────────────────────────────────────────

export function generateLicenseKey(): string {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const s = () => Array.from({ length: 4 }, () => c[Math.floor(Math.random() * c.length)]).join('')
  return `${s()}-${s()}-${s()}-${s()}`
}

export function formatLicenseInput(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const segs  = (clean.match(/.{1,4}/g) || []).slice(0, 4)
  return segs.join('-')
}

export function maskLicenseKey(key: string): string {
  const parts = key.split('-')
  if (parts.length < 2) return key
  return parts.map((p, i) => (i === 0 || i === parts.length - 1) ? p : '****').join('-')
}

// ─── Cookie helper ───────────────────────────────────────────────────────────

function setLicenseCookie() {
  if (typeof document === 'undefined') return
  document.cookie = `trackify_license=1; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Strict`
}

function clearLicenseCookie() {
  if (typeof document === 'undefined') return
  document.cookie = 'trackify_license=; path=/; max-age=0; SameSite=Strict'
}

// ─── localStorage cache ───────────────────────────────────────────────────────

export function getStoredLicense(): LicenseInfo | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as LicenseInfo) : null
  } catch { return null }
}

function saveLicenseLocal(info: LicenseInfo): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(STORAGE_KEY, JSON.stringify(info))
  setLicenseCookie()
}

export function clearLicense(): void {
  if (typeof window === 'undefined') return
  localStorage.removeItem(STORAGE_KEY)
  clearLicenseCookie()
}

// ─── Validation (Supabase RPC) ────────────────────────────────────────────────

export async function validateLicense(key: string): Promise<ValidateResult> {
  const machineId  = getMachineId()
  const deviceName = getDeviceName()
  const supabase   = createClient()
  const cleanKey   = key.trim().toUpperCase()

  console.log('[license] validateLicense → calling RPC', cleanKey)

  const { data, error } = await supabase.rpc('validate_license', {
    p_key:         cleanKey,
    p_machine_id:  machineId,
    p_device_name: deviceName,
  })

  console.log('[license] RPC result →', { data, error })

  if (error) {
    const msg = error.message || 'RPC call failed'
    console.error('[license] RPC error:', msg)
    return {
      valid: false, plan: '', expires_at: null,
      max_users: 0, max_accounts: 0, agency_id: null,
      reason: `Supabase error: ${msg}`,
    }
  }

  if (!data) {
    console.warn('[license] RPC returned null/undefined')
    return {
      valid: false, plan: '', expires_at: null,
      max_users: 0, max_accounts: 0, agency_id: null,
      reason: 'No response from server — try again',
    }
  }

  console.log('[license] RPC valid:', data.valid, '| reason:', data.reason)
  return data as ValidateResult
}

/**
 * Validate a key and persist the result locally (localStorage + cookie).
 * Does NOT link to agency — call linkLicenseToAgency() after login for that.
 */
export async function activateLicense(key: string): Promise<LicenseInfo> {
  console.log('[license] activateLicense →', key)
  const result = await validateLicense(key)
  const info: LicenseInfo = { key, ...result, validated_at: Date.now() }
  if (result.valid) {
    saveLicenseLocal(info)
    // Extra storage keys for compatibility
    if (typeof window !== 'undefined') {
      localStorage.setItem('ofmpro_license_key',  key)
      localStorage.setItem('ofmpro_license_data', JSON.stringify(info))
    }
    console.log('[license] activation saved to localStorage ✓')
  } else {
    console.warn('[license] activation failed:', result.reason)
  }
  return info
}

// ─── Link license to agency (call after login) ────────────────────────────────

/**
 * Links the stored/given license key to the currently-logged-in user's agency.
 * Updates both license_keys.agency_id and profiles.license_key in Supabase.
 * Call this once after login to bind the key server-side.
 */
export async function linkLicenseToAgency(key?: string): Promise<boolean> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false

  const licKey = (key || getStoredLicense()?.key || '').trim().toUpperCase()
  if (!licKey) return false

  const { data, error } = await supabase.rpc('link_license_to_agency', {
    p_key:     licKey,
    p_user_id: user.id,
  })

  if (error || !data?.success) return false

  // Re-validate to get fresh data and restore the cookie
  const fresh = await activateLicense(licKey)
  return fresh.valid
}

// ─── Get current license status ───────────────────────────────────────────────

/**
 * Returns the active license for the current session.
 *
 * Priority:
 *   1. localStorage (if < 24 h old and not forced refresh)
 *   2. Re-validate stored key against Supabase
 *   3. Fallback: read profiles.license_key from Supabase and validate that
 *
 * Works offline (returns stale cache if Supabase is unreachable).
 */
export async function getLicenseStatus(forceRefresh = false): Promise<LicenseInfo | null> {
  const stored = getStoredLicense()

  if (stored) {
    const age = Date.now() - stored.validated_at
    if (!forceRefresh && age < CACHE_TTL_MS) {
      setLicenseCookie()   // Keep cookie alive on each load
      return stored
    }
    try {
      const fresh = await activateLicense(stored.key)
      return fresh
    } catch {
      setLicenseCookie()
      return stored   // Offline — use stale cache
    }
  }

  // localStorage is empty — try to recover from Supabase profile
  try {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      const { data: prof } = await supabase
        .from('profiles').select('license_key').eq('id', user.id).single()
      if (prof?.license_key) {
        const fresh = await activateLicense(prof.license_key)
        return fresh
      }
    }
  } catch { /* offline or not logged in */ }

  return null
}

// ─── Expiry helpers ───────────────────────────────────────────────────────────

// ─── Device management ────────────────────────────────────────────────────────

export async function getRegisteredDevices(key: string): Promise<LicenseDevice[]> {
  const supabase = createClient()
  const { data } = await supabase
    .from('license_devices')
    .select('*')
    .eq('key', key)
    .order('last_seen', { ascending: false })
  return (data as LicenseDevice[]) || []
}

export async function revokeDevice(key: string, deviceId: string): Promise<boolean> {
  const supabase = createClient()
  const { data } = await supabase.rpc('admin_revoke_device', {
    p_key: key, p_device_id: deviceId,
  })
  return !!(data as { success?: boolean })?.success
}

export function daysUntilExpiry(info: LicenseInfo): number | null {
  if (!info.expires_at) return null
  const ms = new Date(info.expires_at).getTime() - Date.now()
  return ms <= 0 ? 0 : Math.ceil(ms / 86400000)
}

export function isTrialLicense(info: LicenseInfo): boolean {
  return info.plan === 'trial'
}
