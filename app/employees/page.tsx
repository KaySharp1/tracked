'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { UserPlus, Users, X } from 'lucide-react'

type Role = 'owner' | 'manager' | 'chatter'

interface Employee {
  id: string
  full_name: string | null
  email: string | null
  role: Role
  online: boolean
  last_seen: string | null
  created_at: string
}

interface AccountCount { assigned_to: string }

const roleMap: Record<Role, { label: string; cls: string }> = {
  owner:   { label: 'Owner',   cls: 'bg-purple-500/15 text-purple-400 border border-purple-500/20' },
  manager: { label: 'Manager', cls: 'bg-blue-500/15 text-blue-400 border border-blue-500/20' },
  chatter: { label: 'Chatter', cls: 'bg-green-500/15 text-green-400 border border-green-500/20' },
}

const avatarColors = [
  'bg-purple-700/30 text-purple-400',
  'bg-blue-700/30 text-blue-400',
  'bg-green-700/30 text-green-400',
  'bg-orange-700/30 text-orange-400',
  'bg-pink-700/30 text-pink-400',
  'bg-cyan-700/30 text-cyan-400',
]

function initials(name: string | null) {
  if (!name) return '?'
  return name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
}

export default function EmployeesPage() {
  const router = useRouter()
  const [loading, setLoading]       = useState(true)
  const [employees, setEmployees]   = useState<Employee[]>([])
  const [accountCounts, setAccountCounts] = useState<Record<string, number>>({})
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail]   = useState('')
  const [inviteRole, setInviteRole]     = useState<Role>('chatter')
  const [inviteStatus, setInviteStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [inviteMsg, setInviteMsg]   = useState('')

  useEffect(() => {
    const supabase = createClient()
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }

      const { data: profile } = await supabase
        .from('profiles').select('agency_id').eq('id', user.id).single()
      if (!profile?.agency_id) { setLoading(false); return }

      const aid = profile.agency_id

      const [{ data: emps }, { data: assignments }] = await Promise.all([
        supabase.from('profiles').select('*').eq('agency_id', aid).order('created_at'),
        supabase.from('social_accounts').select('assigned_to').eq('agency_id', aid).not('assigned_to', 'is', null),
      ])

      const counts: Record<string, number> = {}
      for (const a of (assignments as AccountCount[]) || []) {
        if (a.assigned_to) counts[a.assigned_to] = (counts[a.assigned_to] || 0) + 1
      }

      setEmployees((emps as Employee[]) || [])
      setAccountCounts(counts)
      setLoading(false)
    }
    load()
  }, [router])

  const onlineCount = employees.filter((e) => e.online).length

  const handleInvite = async () => {
    if (!inviteEmail.trim()) return
    setInviteStatus('sending')
    try {
      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Invite failed')
      setInviteStatus('sent')
      setInviteMsg(`Invite sent to ${inviteEmail}`)
      setTimeout(() => { setInviteOpen(false); setInviteStatus('idle'); setInviteEmail('') }, 2000)
    } catch (err: unknown) {
      setInviteStatus('error')
      setInviteMsg(err instanceof Error ? err.message : 'Failed to send invite')
    }
  }

  return (
    <>
      <main className="p-4 md:p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl md:text-xl md:text-2xl font-bold text-white">Employees</h1>
            <p className="text-gray-500 text-sm mt-0.5">{employees.length} team members · {onlineCount} online</p>
          </div>
          <button onClick={() => setInviteOpen(true)} className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-xl transition-colors">
            <UserPlus size={16} /> Invite Member
          </button>
        </div>

        {/* Role Summary */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(['owner','manager','chatter'] as Role[]).map((role) => {
            const count = employees.filter((e) => e.role === role).length
            const { label, cls } = roleMap[role]
            return (
              <div key={role} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-4 flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-[#1a1d2e] flex items-center justify-center">
                  <Users size={18} className="text-gray-400" />
                </div>
                <div>
                  <p className="text-xl md:text-2xl font-bold text-white">{count}</p>
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${cls}`}>{label}{count !== 1 ? 's' : ''}</span>
                </div>
              </div>
            )
          })}
        </div>

        {/* Employee Grid */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[1,2,3].map((i) => (
              <div key={i} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-white/5 animate-pulse" />
                  <div className="space-y-2 flex-1">
                    <div className="h-4 w-28 bg-white/5 rounded animate-pulse" />
                    <div className="h-3 w-20 bg-white/5 rounded animate-pulse" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : employees.length === 0 ? (
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-12 text-center">
            <p className="text-gray-600">No team members yet. Invite someone to get started.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {employees.map((emp, i) => (
              <div key={emp.id} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5 hover:border-purple-600/30 transition-colors">
                <div className="flex items-start gap-3 mb-4">
                  <div className="relative shrink-0">
                    <div className={`w-12 h-12 rounded-full flex items-center justify-center text-sm font-bold ${avatarColors[i % avatarColors.length]}`}>
                      {initials(emp.full_name)}
                    </div>
                    <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#0f1117] ${emp.online ? 'bg-green-400' : 'bg-gray-600'}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-white font-semibold truncate">{emp.full_name || 'Unnamed'}</p>
                    <p className="text-gray-500 text-xs truncate mt-0.5">{emp.email || '—'}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 mb-3">
                  <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${roleMap[emp.role]?.cls || roleMap.chatter.cls}`}>
                    {roleMap[emp.role]?.label || emp.role}
                  </span>
                  <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${emp.online ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 'bg-gray-500/10 text-gray-500 border border-gray-700/20'}`}>
                    {emp.online ? 'Online' : (emp.last_seen ? new Date(emp.last_seen).toLocaleDateString() : 'Offline')}
                  </span>
                </div>

                <div className="pt-3 border-t border-[#1a1d2e] flex items-center justify-between">
                  <span className="text-gray-600 text-xs">
                    Joined {new Date(emp.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
                  </span>
                  <span className="text-gray-500 text-xs">
                    {accountCounts[emp.id] || 0} account{(accountCounts[emp.id] || 0) !== 1 ? 's' : ''}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Invite Modal */}
      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setInviteOpen(false)} />
          <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-2xl w-full max-w-sm p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold text-white">Invite Team Member</h2>
              <button onClick={() => setInviteOpen(false)} className="p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-white/5 transition-colors"><X size={18} /></button>
            </div>
            {inviteStatus === 'sent' ? (
              <div className="py-6 text-center">
                <p className="text-green-400 font-semibold">{inviteMsg}</p>
                <p className="text-gray-500 text-sm mt-1">They&apos;ll receive a sign-up link via email.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="text-xs text-gray-400 mb-1.5 block">Email Address <span className="text-red-400">*</span></label>
                  <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="team@example.com"
                    className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600" />
                </div>
                <div>
                  <label className="text-xs text-gray-400 mb-1.5 block">Role <span className="text-red-400">*</span></label>
                  <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)}
                    className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600">
                    <option value="chatter">Chatter</option>
                    <option value="manager">Manager</option>
                    <option value="owner">Owner</option>
                  </select>
                </div>
                {inviteStatus === 'error' && <p className="text-red-400 text-sm">{inviteMsg}</p>}
                <div className="flex gap-3 pt-1">
                  <button onClick={() => setInviteOpen(false)} className="flex-1 py-3 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white text-sm font-medium transition-colors">Cancel</button>
                  <button onClick={handleInvite} disabled={inviteStatus === 'sending'}
                    className="flex-1 py-3 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors">
                    {inviteStatus === 'sending' ? 'Sending…' : 'Send Invite'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}