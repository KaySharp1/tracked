'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { Play, Square, Clock, Calendar, X } from 'lucide-react'

interface Shift {
  id: string
  started_at: string
  ended_at: string | null
  status: 'active' | 'completed'
  employee_id: string | null
  account_id: string | null
  employee: { full_name: string | null } | null
  account: { handle: string | null } | null
}

interface Employee { id: string; full_name: string | null }
interface Account  { id: string; handle: string }

const avatarColors = [
  'bg-purple-700/30 text-purple-400', 'bg-blue-700/30 text-blue-400',
  'bg-green-700/30 text-green-400',   'bg-orange-700/30 text-orange-400',
  'bg-pink-700/30 text-pink-400',     'bg-cyan-700/30 text-cyan-400',
]
const colorCache: Record<string, string> = {}
let colorIdx = 0
function empColor(name: string | null) {
  const key = name || '?'
  if (!colorCache[key]) colorCache[key] = avatarColors[colorIdx++ % avatarColors.length]
  return colorCache[key]
}
function initials(name: string | null) {
  if (!name) return '?'
  return name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
}
function elapsed(iso: string) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}
function duration(start: string, end: string | null) {
  if (!end) return elapsed(start)
  const s = Math.floor((new Date(end).getTime() - new Date(start).getTime()) / 1000)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

export default function ShiftsPage() {
  const router = useRouter()
  const [loading, setLoading]     = useState(true)
  const [agencyId, setAgencyId]   = useState<string | null>(null)
  const [shifts, setShifts]       = useState<Shift[]>([])
  const [employees, setEmployees] = useState<Employee[]>([])
  const [accounts, setAccounts]   = useState<Account[]>([])
  const [startOpen, setStartOpen] = useState(false)
  const [selEmployee, setSelEmployee] = useState('')
  const [selAccount, setSelAccount]   = useState('')
  const [starting, setStarting]   = useState(false)

  useEffect(() => {
    const supabase = createClient()
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }

      const { data: profile } = await supabase
        .from('profiles').select('agency_id').eq('id', user.id).single()
      if (!profile?.agency_id) { setLoading(false); return }

      const aid = profile.agency_id
      setAgencyId(aid)

      const [{ data: sh }, { data: emps }, { data: accs }] = await Promise.all([
        supabase.from('shifts')
          .select('*, employee:employee_id(full_name), account:account_id(handle)')
          .eq('agency_id', aid)
          .order('started_at', { ascending: false })
          .limit(50),
        supabase.from('profiles').select('id, full_name').eq('agency_id', aid).order('full_name'),
        supabase.from('social_accounts').select('id, handle').eq('agency_id', aid).order('handle'),
      ])

      setShifts((sh as Shift[]) || [])
      setEmployees((emps as Employee[]) || [])
      setAccounts((accs as Account[]) || [])
      if (emps?.length) setSelEmployee(emps[0].id)
      if (accs?.length) setSelAccount(accs[0].id)
      setLoading(false)
    }
    load()
  }, [router])

  const activeShifts    = shifts.filter((s) => s.status === 'active')
  const completedShifts = shifts.filter((s) => s.status === 'completed')

  const handleStart = async () => {
    if (!agencyId || !selEmployee || !selAccount) return
    setStarting(true)
    const supabase = createClient()
    const { data, error } = await supabase
      .from('shifts')
      .insert({ agency_id: agencyId, employee_id: selEmployee, account_id: selAccount, status: 'active' })
      .select('*, employee:employee_id(full_name), account:account_id(handle)')
      .single()
    if (!error && data) {
      setShifts((prev) => [data as Shift, ...prev])
    }
    setStarting(false)
    setStartOpen(false)
  }

  const handleEnd = async (id: string) => {
    const supabase = createClient()
    const now = new Date().toISOString()
    await supabase.from('shifts').update({ status: 'completed', ended_at: now }).eq('id', id)
    setShifts((prev) => prev.map((s) => s.id === id ? { ...s, status: 'completed', ended_at: now } : s))
  }

  return (
    <>
      <main className="p-4 md:p-6 space-y-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-xl md:text-xl md:text-2xl font-bold text-white">Shifts</h1>
            <p className="text-gray-500 text-sm mt-0.5">{activeShifts.length} active · {completedShifts.length} completed</p>
          </div>
          <button onClick={() => setStartOpen(true)} className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-xl transition-colors">
            <Play size={15} className="fill-white" /> Start Shift
          </button>
        </div>

        {/* Active Shifts */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
            <h2 className="font-semibold text-white">Active Shifts</h2>
            <span className="text-gray-600 text-sm">({activeShifts.length})</span>
          </div>
          {loading ? (
            <div className="grid grid-cols-2 gap-4">
              {[1,2].map((i) => <div key={i} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5 h-28 animate-pulse" />)}
            </div>
          ) : activeShifts.length === 0 ? (
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-8 text-center text-gray-600">No active shifts right now</div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {activeShifts.map((s) => (
                <div key={s.id} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${empColor(s.employee?.full_name || null)}`}>
                        {initials(s.employee?.full_name || null)}
                      </div>
                      <div>
                        <p className="text-white font-semibold text-sm">{s.employee?.full_name || 'Unknown'}</p>
                        <p className="text-gray-500 text-xs">{s.account?.handle || '—'}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 bg-green-500/10 border border-green-500/20 px-2.5 py-1 rounded-full">
                      <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                      <span className="text-green-400 text-xs font-medium">{elapsed(s.started_at)}</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-[#1a1d2e]">
                    <div className="flex items-center gap-2 text-gray-400 text-sm">
                      <Clock size={14} />
                      <span>Started {new Date(s.started_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <button onClick={() => handleEnd(s.id)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-medium hover:bg-red-500/20 transition-colors">
                      <Square size={12} className="fill-red-400" /> End Shift
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Shift History */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Calendar size={16} className="text-gray-500" />
            <h2 className="font-semibold text-white">Shift History</h2>
          </div>
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1a1d2e]">
                  {['Employee','Account','Date','Started','Ended','Duration'].map((h) => (
                    <th key={h} className="text-gray-500 font-medium text-xs uppercase tracking-wide px-5 py-3.5 text-left">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [1,2,3].map((i) => (
                    <tr key={i} className="border-b border-[#1a1d2e]">
                      {[1,2,3,4,5,6].map((j) => <td key={j} className="px-5 py-4"><div className="h-4 bg-white/5 rounded animate-pulse" /></td>)}
                    </tr>
                  ))
                ) : completedShifts.length === 0 ? (
                  <tr><td colSpan={6} className="px-5 py-10 text-center text-gray-600">No completed shifts yet</td></tr>
                ) : completedShifts.map((s) => (
                  <tr key={s.id} className="border-b border-[#1a1d2e] last:border-0 hover:bg-white/[0.02] transition-colors">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${empColor(s.employee?.full_name || null)}`}>
                          {initials(s.employee?.full_name || null)}
                        </div>
                        <span className="text-white font-medium">{s.employee?.full_name || 'Unknown'}</span>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-gray-400">{s.account?.handle || '—'}</td>
                    <td className="px-5 py-4">
                      <span className="text-xs bg-[#1a1d2e] text-gray-400 px-2 py-1 rounded-md">
                        {new Date(s.started_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-gray-400">
                      {new Date(s.started_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="px-5 py-4 text-gray-400">
                      {s.ended_at ? new Date(s.ended_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </td>
                    <td className="px-5 py-4 text-white font-medium">{duration(s.started_at, s.ended_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </div>
      </main>

      {/* Start Shift Modal */}
      {startOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setStartOpen(false)} />
          <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-2xl w-full max-w-sm p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold text-white">Start New Shift</h2>
              <button onClick={() => setStartOpen(false)} className="p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-white/5"><X size={18} /></button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="text-xs text-gray-400 mb-1.5 block">Employee</label>
                <select value={selEmployee} onChange={(e) => setSelEmployee(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600">
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name || e.id}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1.5 block">Account</label>
                <select value={selAccount} onChange={(e) => setSelAccount(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600">
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.handle}</option>)}
                </select>
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setStartOpen(false)} className="flex-1 py-3 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white text-sm font-medium">Cancel</button>
              <button onClick={handleStart} disabled={starting || !selEmployee || !selAccount}
                className="flex-1 py-3 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2">
                <Play size={14} className="fill-white" /> {starting ? 'Starting…' : 'Start Now'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}