'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import {
  Shield, Key, RefreshCw, ArrowRight, Copy, Check,
  AlertTriangle, Clock, Users, LayoutGrid, Zap, Monitor, Trash2,
} from 'lucide-react'
import {
  getLicenseStatus, clearLicense, daysUntilExpiry, maskLicenseKey,
  getRegisteredDevices, revokeDevice, getMachineId,
  type LicenseInfo, type LicenseDevice,
} from '@/lib/license'
import { getLicenseUsage, type LicenseUsage } from '@/lib/limits'

const planColors: Record<string, { badge: string; ring: string }> = {
  trial:      { badge: 'text-yellow-400  bg-yellow-500/10  border-yellow-500/20',  ring: 'border-yellow-500/30'  },
  starter:    { badge: 'text-blue-400    bg-blue-500/10    border-blue-500/20',    ring: 'border-blue-500/30'    },
  pro:        { badge: 'text-purple-400  bg-purple-500/10  border-purple-500/20',  ring: 'border-purple-500/30'  },
  enterprise: { badge: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20', ring: 'border-emerald-500/30' },
}

function UsageBar({ label, current, max, icon: Icon }: {
  label: string; current: number; max: number; icon: React.ElementType
}) {
  const unlimited = max === -1
  const pct = unlimited ? 0 : Math.min(100, (current / max) * 100)
  const color = pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-yellow-500' : 'bg-purple-500'
  return (
    <div className="bg-[#0a0c12] border border-[#1a1d2e] rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2 text-gray-400">
          <Icon size={14} />
          <span className="text-sm">{label}</span>
        </div>
        <span className="text-sm font-semibold text-white">
          {unlimited ? <span className="text-emerald-400">Unlimited</span> : `${current} / ${max}`}
        </span>
      </div>
      {!unlimited && (
        <div className="h-1.5 bg-[#1a1d2e] rounded-full overflow-hidden">
          <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  )
}

export default function LicensePage() {
  const router = useRouter()
  const [license, setLicense] = useState<LicenseInfo | null>(null)
  const [usage,   setUsage]   = useState<LicenseUsage | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [devices, setDevices] = useState<LicenseDevice[]>([])
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const currentDeviceId = typeof window !== 'undefined' ? getMachineId() : ''

  const load = useCallback(async (force = false) => {
    const lic = await getLicenseStatus(force)
    setLicense(lic)
    if (lic?.valid) {
      const u = await getLicenseUsage()
      setUsage(u)
      const devs = await getRegisteredDevices(lic.key)
      setDevices(devs)
    }
    setLoading(false)
    setRefreshing(false)
  }, [])

  useEffect(() => { load() }, [load])

  const handleRefresh = () => { setRefreshing(true); load(true) }

  const handleChangeKey = () => {
    clearLicense()
    router.push('/activate')
  }

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(true); setTimeout(() => setCopied(false), 2000)
  }

  if (loading) {
    return (
      
      <main className="flex items-center justify-center">
          <div className="w-6 h-6 border-2 border-purple-600 border-t-transparent rounded-full animate-spin" />
        </main>
    
    )
  }

  const days = license ? daysUntilExpiry(license) : null
  const colors = license ? (planColors[license.plan] || planColors.trial) : planColors.trial
  const expiryLabel = days === null ? 'Never expires'
    : days === 0  ? 'Expired'
    : days === 1  ? '1 day left'
    : `${days} days left`

  return (
    
      <main className="p-8 max-w-2xl">

        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold text-white">License</h1>
            <p className="text-gray-500 text-sm mt-0.5">Manage your Trackify license</p>
          </div>
          <button onClick={handleRefresh} disabled={refreshing}
            className="flex items-center gap-2 px-4 py-2 bg-[#0f1117] border border-[#1a1d2e] text-gray-400 hover:text-white rounded-xl text-sm transition-colors disabled:opacity-40">
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {license?.valid ? (
          <div className="space-y-4">
            {/* Status card */}
            <div className={`bg-[#0f1117] border rounded-2xl p-6 ${colors.ring}`}>
              <div className="flex items-start justify-between mb-5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-green-500/10 flex items-center justify-center">
                    <Check size={18} className="text-green-400" />
                  </div>
                  <div>
                    <p className="text-white font-semibold">License Active</p>
                    <p className="text-gray-500 text-xs mt-0.5">Validated successfully</p>
                  </div>
                </div>
                {/* Plan badge */}
                <span className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold capitalize ${colors.badge}`}>
                  <Shield size={11} />
                  {license.plan} Plan
                </span>
              </div>

              {/* Key row */}
              <div className="flex items-center gap-2 px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl mb-4">
                <Key size={13} className="text-gray-500 shrink-0" />
                <span className="flex-1 font-mono text-xs text-gray-400 tracking-widest">
                  {maskLicenseKey(license.key)}
                </span>
                <button onClick={() => handleCopy(license.key)}
                  className="text-gray-600 hover:text-gray-300 transition-colors shrink-0">
                  {copied ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
                </button>
              </div>

              {/* Expiry + agency */}
              <div className="grid grid-cols-2 gap-3">
                <div className="flex items-center gap-2 text-sm">
                  <Clock size={13} className={days !== null && days <= 7 ? 'text-yellow-400' : 'text-gray-500'} />
                  <span className={days !== null && days <= 7 ? 'text-yellow-400' : 'text-gray-400'}>
                    {expiryLabel}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-sm justify-end">
                  <Zap size={13} className="text-purple-400" />
                  <span className="text-gray-400 capitalize">{license.plan}</span>
                </div>
              </div>
            </div>

            {/* Usage */}
            {usage && (
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-widest text-gray-600 px-1">Usage</p>
                <UsageBar
                  label="Accounts"
                  current={usage.accounts.current}
                  max={license.max_accounts}
                  icon={LayoutGrid}
                />
                <UsageBar
                  label="Team Members"
                  current={usage.users.current}
                  max={license.max_users}
                  icon={Users}
                />
              </div>
            )}

            {/* Registered Devices */}
            {devices.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <p className="text-xs font-semibold uppercase tracking-widest text-gray-600">Registered Devices</p>
                  <span className="text-gray-600 text-xs">{devices.length} / {license.max_devices ?? '?'}</span>
                </div>
                <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden divide-y divide-[#1a1d2e]">
                  {devices.map(d => {
                    const isThis = d.device_id === currentDeviceId
                    const lastSeen = new Date(d.last_seen)
                    const ageMs = Date.now() - lastSeen.getTime()
                    const ageLabel = ageMs < 3600000 ? 'Active recently'
                      : ageMs < 86400000 ? `${Math.floor(ageMs / 3600000)}h ago`
                      : `${Math.floor(ageMs / 86400000)}d ago`
                    return (
                      <div key={d.id} className="flex items-center gap-3 px-4 py-3">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isThis ? 'bg-purple-500/10' : 'bg-white/5'}`}>
                          <Monitor size={14} className={isThis ? 'text-purple-400' : 'text-gray-500'} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-white text-sm font-medium truncate">{d.device_name || 'Unknown device'}</p>
                            {isThis && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-purple-500/20 text-purple-400 border border-purple-500/20 shrink-0">This device</span>}
                          </div>
                          <p className="text-gray-600 text-xs">{ageLabel} · First seen {new Date(d.first_seen).toLocaleDateString()}</p>
                        </div>
                        {!isThis && (
                          <button
                            onClick={async () => {
                              setRevokingId(d.id)
                              await revokeDevice(license.key, d.device_id)
                              setDevices(prev => prev.filter(x => x.id !== d.id))
                              setRevokingId(null)
                            }}
                            disabled={revokingId === d.id}
                            className="p-1.5 rounded-lg text-gray-600 hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-40">
                            {revokingId === d.id
                              ? <span className="w-3.5 h-3.5 border border-red-400/30 border-t-red-400 rounded-full animate-spin inline-block" />
                              : <Trash2 size={14} />}
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
                <p className="text-gray-700 text-xs px-1">Remove a device to free up a slot for a new one.</p>
              </div>
            )}

            {/* Expiry warning */}
            {days !== null && days <= 7 && days > 0 && (
              <div className="flex items-center gap-2.5 px-4 py-3 bg-yellow-500/10 border border-yellow-500/20 rounded-xl">
                <AlertTriangle size={14} className="text-yellow-400 shrink-0" />
                <p className="text-yellow-400 text-sm">
                  Your license expires in {days === 1 ? '1 day' : `${days} days`}.{' '}
                  <button onClick={() => router.push('/upgrade')} className="underline">Renew now</button>
                </p>
              </div>
            )}
            {days === 0 && (
              <div className="flex items-center gap-2.5 px-4 py-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                <AlertTriangle size={14} className="text-red-400 shrink-0" />
                <p className="text-red-400 text-sm">
                  Your license has expired.{' '}
                  <button onClick={() => router.push('/upgrade')} className="underline">Renew now</button>
                </p>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-3 pt-2">
              <button onClick={() => router.push('/upgrade')}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors">
                <ArrowRight size={15} /> Upgrade Plan
              </button>
              <button onClick={handleChangeKey}
                className="flex-1 py-2.5 text-gray-500 hover:text-gray-300 text-sm transition-colors border border-[#1a1d2e] rounded-xl hover:border-[#2a2d3e]">
                Change Key
              </button>
            </div>
          </div>
        ) : (
          /* No valid license */
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-8 text-center">
            <div className="w-14 h-14 rounded-2xl bg-red-500/10 flex items-center justify-center mx-auto mb-4">
              <Key size={24} className="text-red-400" />
            </div>
            <h2 className="text-white font-bold text-lg mb-1">No Active License</h2>
            <p className="text-gray-400 text-sm mb-6">Activate a license key to access Trackify.</p>
            <button onClick={() => router.push('/activate')}
              className="flex items-center justify-center gap-2 px-6 py-3 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors mx-auto">
              <Zap size={15} /> Activate License
            </button>
          </div>
        )}
      </main>
    
  )
}
