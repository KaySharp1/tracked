'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { Plus, Search, X, FileText, DollarSign } from 'lucide-react'

type PostType = 'Feed' | 'PPV' | 'DM' | 'Story' | 'Reel'

interface Post {
  id: string
  platform: string | null
  type: PostType | null
  notes: string | null
  revenue: number
  created_at: string
  account: { handle: string; platform: string } | null
  logged_by_profile: { full_name: string | null } | null
}

interface Account  { id: string; handle: string; platform: string }
interface Employee { id: string; full_name: string | null }

const platformMap: Record<string, { label: string; cls: string }> = {
  instagram: { label: 'Instagram', cls: 'bg-pink-500/10 text-pink-400 border border-pink-500/20' },
  tiktok:    { label: 'TikTok',    cls: 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20' },
  reddit:    { label: 'Reddit',    cls: 'bg-orange-500/10 text-orange-400 border border-orange-500/20' },
  onlyfans:  { label: 'OnlyFans',  cls: 'bg-blue-500/10 text-blue-400 border border-blue-500/20' },
  twitter:   { label: 'Twitter/X', cls: 'bg-sky-500/10 text-sky-400 border border-sky-500/20' },
}

const typeMap: Record<PostType, string> = {
  Feed:  'bg-purple-500/10 text-purple-400 border border-purple-500/20',
  PPV:   'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20',
  DM:    'bg-green-500/10 text-green-400 border border-green-500/20',
  Story: 'bg-gray-500/10 text-gray-400 border border-gray-500/20',
  Reel:  'bg-pink-500/10 text-pink-400 border border-pink-500/20',
}

const emptyForm = { account_id: '', type: 'Feed' as PostType, notes: '', revenue: '', logged_by: '' }

export default function PostsPage() {
  const router = useRouter()
  const [loading, setLoading]     = useState(true)
  const [agencyId, setAgencyId]   = useState<string | null>(null)
  const [myId, setMyId]           = useState<string | null>(null)
  const [posts, setPosts]         = useState<Post[]>([])
  const [accounts, setAccounts]   = useState<Account[]>([])
  const [employees, setEmployees] = useState<Employee[]>([])
  const [search, setSearch]       = useState('')
  const [filterAccount, setFilterAccount] = useState('all')
  const [filterType, setFilterType]       = useState('all')
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm]           = useState({ ...emptyForm })
  const [saving, setSaving]       = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    const supabase = createClient()
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }
      setMyId(user.id)

      const { data: profile } = await supabase
        .from('profiles').select('agency_id').eq('id', user.id).single()
      if (!profile?.agency_id) { setLoading(false); return }

      const aid = profile.agency_id
      setAgencyId(aid)

      const [{ data: ps }, { data: accs }, { data: emps }] = await Promise.all([
        supabase.from('posts')
          .select('*, account:account_id(handle, platform), logged_by_profile:logged_by(full_name)')
          .eq('agency_id', aid)
          .order('created_at', { ascending: false })
          .limit(100),
        supabase.from('social_accounts').select('id, handle, platform').eq('agency_id', aid).order('handle'),
        supabase.from('profiles').select('id, full_name').eq('agency_id', aid).order('full_name'),
      ])

      setPosts((ps as Post[]) || [])
      setAccounts((accs as Account[]) || [])
      setEmployees((emps as Employee[]) || [])
      if (accs?.length) setForm((f) => ({ ...f, account_id: accs[0].id }))
      setForm((f) => ({ ...f, logged_by: user.id }))
      setLoading(false)
    }
    load()
  }, [router])

  const filtered = posts.filter((p) => {
    const q = search.toLowerCase()
    const handle = p.account?.handle || ''
    const logger = p.logged_by_profile?.full_name || ''
    const notes  = p.notes || ''
    return (handle.toLowerCase().includes(q) || logger.toLowerCase().includes(q) || notes.toLowerCase().includes(q)) &&
      (filterAccount === 'all' || handle === filterAccount) &&
      (filterType === 'all' || p.type === filterType)
  })

  const todayPosts   = posts.filter((p) => new Date(p.created_at).toDateString() === new Date().toDateString())
  const todayRevenue = todayPosts.reduce((sum, p) => sum + (p.revenue || 0), 0)

  const handleLog = async () => {
    if (!form.account_id || !agencyId) { setFormError('Please select an account.'); return }
    setSaving(true); setFormError('')
    const supabase = createClient()
    const acc = accounts.find((a) => a.id === form.account_id)
    const payload = {
      agency_id:  agencyId,
      account_id: form.account_id,
      platform:   acc?.platform || null,
      type:       form.type,
      notes:      form.notes || null,
      revenue:    parseFloat(form.revenue) || 0,
      logged_by:  form.logged_by || myId,
    }
    const { data, error } = await supabase
      .from('posts')
      .insert(payload)
      .select('*, account:account_id(handle, platform), logged_by_profile:logged_by(full_name)')
      .single()
    if (error) { setFormError(error.message); setSaving(false); return }
    setPosts((prev) => [data as Post, ...prev])
    setSaving(false); setModalOpen(false)
    setForm({ ...emptyForm, account_id: accounts[0]?.id || '', logged_by: myId || '' })
  }

  return (
    <>
      <main className="p-4 md:p-6 space-y-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-xl md:text-xl md:text-2xl font-bold text-white">Posts</h1>
            <p className="text-gray-500 text-sm mt-0.5">{posts.length} posts logged</p>
          </div>
          <button onClick={() => setModalOpen(true)} className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-xl transition-colors">
            <Plus size={16} /> Log Post
          </button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-4 gap-4">
          {[
            { label: 'Today',          value: todayPosts.length,                          sub: 'posts logged',   color: 'text-white' },
            { label: 'Revenue Today',  value: `$${todayRevenue.toFixed(0)}`,              sub: 'from PPV & DMs', color: 'text-green-400' },
            { label: 'PPV Today',      value: todayPosts.filter((p) => p.type === 'PPV').length, sub: 'paid posts', color: 'text-yellow-400' },
            { label: 'DM Campaigns',   value: todayPosts.filter((p) => p.type === 'DM').length,  sub: 'today',      color: 'text-purple-400' },
          ].map(({ label, value, sub, color }) => (
            <div key={label} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-4">
              <p className="text-gray-500 text-xs uppercase tracking-wide mb-1">{label}</p>
              <p className={`text-2xl font-bold ${color}`}>
                {loading ? <span className="inline-block w-12 h-7 bg-white/5 rounded animate-pulse" /> : value}
              </p>
              <p className="text-gray-600 text-xs mt-0.5">{sub}</p>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="flex items-center gap-3">
          <div className="relative flex-1 max-w-xs">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search posts..."
              className="w-full pl-9 pr-4 py-2.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600" />
          </div>
          <select value={filterAccount} onChange={(e) => setFilterAccount(e.target.value)}
            className="px-3 py-2.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-sm text-gray-300 focus:outline-none focus:border-purple-600">
            <option value="all">All Accounts</option>
            {accounts.map((a) => <option key={a.id} value={a.handle}>{a.handle}</option>)}
          </select>
          <select value={filterType} onChange={(e) => setFilterType(e.target.value)}
            className="px-3 py-2.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-sm text-gray-300 focus:outline-none focus:border-purple-600">
            <option value="all">All Types</option>
            {(['Feed','PPV','DM','Story','Reel'] as PostType[]).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <span className="text-gray-600 text-sm ml-auto">{filtered.length} posts</span>
        </div>

        {/* Table */}
        <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#1a1d2e]">
                {['Account','Platform','Type','Notes','Revenue','Logged By','Time'].map((h) => (
                  <th key={h} className="text-gray-500 font-medium text-xs uppercase tracking-wide px-5 py-3.5 text-left">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1,2,3,4,5].map((i) => (
                  <tr key={i} className="border-b border-[#1a1d2e]">
                    {[1,2,3,4,5,6,7].map((j) => <td key={j} className="px-5 py-4"><div className="h-4 bg-white/5 rounded animate-pulse" /></td>)}
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-12 text-center text-gray-600">No posts found.</td></tr>
              ) : filtered.map((p) => {
                const plat = p.account?.platform || p.platform || ''
                return (
                  <tr key={p.id} className="border-b border-[#1a1d2e] last:border-0 hover:bg-white/[0.02] transition-colors">
                    <td className="px-5 py-4 text-white font-semibold">{p.account?.handle || '—'}</td>
                    <td className="px-5 py-4">
                      {plat && platformMap[plat] ? (
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${platformMap[plat].cls}`}>{platformMap[plat].label}</span>
                      ) : <span className="text-gray-600">—</span>}
                    </td>
                    <td className="px-5 py-4">
                      {p.type && typeMap[p.type] ? (
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${typeMap[p.type]}`}>{p.type}</span>
                      ) : <span className="text-gray-600">—</span>}
                    </td>
                    <td className="px-5 py-4 text-gray-400 max-w-xs truncate">{p.notes || <span className="text-gray-600">—</span>}</td>
                    <td className="px-5 py-4">{p.revenue > 0 ? <span className="text-green-400 font-medium">${p.revenue.toFixed(2)}</span> : <span className="text-gray-600">—</span>}</td>
                    <td className="px-5 py-4 text-gray-400">{p.logged_by_profile?.full_name || '—'}</td>
                    <td className="px-5 py-4">
                      <p className="text-gray-400 text-xs">{new Date(p.created_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</p>
                      <p className="text-gray-600 text-xs">{new Date(p.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</p>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table></div>
        </div>
      </main>

      {/* Log Post Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setModalOpen(false)} />
          <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-2xl w-full max-w-md p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-purple-700/20 flex items-center justify-center"><FileText size={15} className="text-purple-400" /></div>
                <h2 className="text-lg font-bold text-white">Log Post</h2>
              </div>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-white/5"><X size={18} /></button>
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-400 mb-1.5 block">Account</label>
                  <select value={form.account_id} onChange={(e) => setForm((f) => ({ ...f, account_id: e.target.value }))}
                    className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600">
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.handle}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 mb-1.5 block">Post Type</label>
                  <select value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as PostType }))}
                    className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600">
                    {(['Feed','PPV','DM','Story','Reel'] as PostType[]).map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1.5 block">Revenue (optional)</label>
                <div className="relative">
                  <DollarSign size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                  <input value={form.revenue} onChange={(e) => setForm((f) => ({ ...f, revenue: e.target.value }))}
                    placeholder="0.00" type="number" min="0" step="0.01"
                    className="w-full pl-8 pr-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600" />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1.5 block">Notes (optional)</label>
                <input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Brief description..."
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600" />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1.5 block">Logged By</label>
                <select value={form.logged_by} onChange={(e) => setForm((f) => ({ ...f, logged_by: e.target.value }))}
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600">
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name || e.id}</option>)}
                </select>
              </div>
              {formError && <p className="text-red-400 text-sm">{formError}</p>}
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setModalOpen(false)} className="flex-1 py-3 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white text-sm font-medium">Cancel</button>
              <button onClick={handleLog} disabled={saving} className="flex-1 py-3 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-semibold">
                {saving ? 'Saving…' : 'Log Post'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}