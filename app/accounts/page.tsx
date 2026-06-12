'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import {
  Plus, Search, Edit3, Trash2, TrendingUp, TrendingDown,
  X, Brain, ExternalLink, Download, CheckSquare, Square,
  MessageSquare, Send, DollarSign, Link2, AlertTriangle,
  Heart, Star, Folder, FolderOpen, Shield, List, RefreshCw,
} from 'lucide-react'
import { checkAccountLimit } from '@/lib/limits'

type Platform   = 'instagram' | 'tiktok' | 'reddit' | 'twitter' | 'threads' | 'youtube' | 'snapchat' | 'onlyfans' | 'fansly'
type Status     = 'active' | 'shadowbanned' | 'suspended' | 'inactive'
type FolderType = 'Google Drive' | 'Dropbox' | 'OneDrive' | 'Other' | ''

interface Account {
  id: string
  platform: Platform
  handle: string
  status: Status
  followers: string
  growth_24h: string
  growth_7d: string
  posts_24h: number
  assigned_to: string | null
  assigned_profile: { id: string; full_name: string | null } | null
  model_id: string | null
  model: { id: string; name: string; photo_url: string | null } | null
  onlyfans_url: string | null
  fansly_url: string | null
  linktree_url: string | null
  bio_link_url: string | null
  subscribers_count: number | null
  monthly_revenue: number | null
  proxy_label: string | null
  proxy_address: string | null
  content_folder_url: string | null
  content_folder_type: string | null
  created_at: string
  subreddits: string[] | null
}

interface AccountNote {
  id: string
  created_at: string
  note: string
  author: { full_name: string | null } | null
}

interface Employee    { id: string; full_name: string | null }
interface ModelOption { id: string; name: string; photo_url: string | null }

const platformMap: Record<Platform, { label: string; cls: string }> = {
  instagram: { label: 'Instagram', cls: 'bg-pink-500/10 text-pink-400 border border-pink-500/20' },
  tiktok:    { label: 'TikTok',    cls: 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20' },
  reddit:    { label: 'Reddit',    cls: 'bg-orange-500/10 text-orange-400 border border-orange-500/20' },
  twitter:   { label: 'Twitter/X', cls: 'bg-sky-500/20 text-sky-400 border border-sky-500/20' },
  threads:   { label: 'Threads',   cls: 'bg-gray-500/20 text-gray-300 border border-gray-500/20' },
  youtube:   { label: 'YouTube',   cls: 'bg-red-500/20 text-red-400 border border-red-500/20' },
  snapchat:  { label: 'Snapchat',  cls: 'bg-yellow-400/20 text-yellow-400 border border-yellow-400/20' },
  onlyfans:  { label: 'OnlyFans',  cls: 'bg-blue-500/20 text-blue-400 border border-blue-500/20' },
  fansly:    { label: 'Fansly',    cls: 'bg-purple-500/20 text-purple-400 border border-purple-500/20' },
}
const statusMap: Record<Status, string> = {
  active:       'bg-green-500/10 text-green-400 border border-green-500/20',
  shadowbanned: 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20',
  suspended:    'bg-red-500/10 text-red-400 border border-red-500/20',
  inactive:     'bg-gray-500/10 text-gray-400 border border-gray-500/20',
}
const FOLDER_TYPES: FolderType[] = ['', 'Google Drive', 'Dropbox', 'OneDrive', 'Other']

const emptyForm = {
  platform: 'instagram' as Platform, handle: '', status: 'active' as Status,
  followers: '', growth_24h: '0', growth_7d: '0', posts_24h: 0, assigned_to: '',
  model_id: '',
  onlyfans_url: '', fansly_url: '', linktree_url: '', bio_link_url: '',
  subscribers_count: '', monthly_revenue: '',
  content_folder_type: '' as FolderType, content_folder_url: '',
  proxy_label: '', proxy_address: '',
}

function fmt(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}

function GrowthCell({ value }: { value: string }) {
  const pos = value.startsWith('+'), neg = value.startsWith('-')
  return (
    <span className={`flex items-center justify-end gap-1 font-medium text-sm ${pos ? 'text-green-400' : neg ? 'text-red-400' : 'text-gray-500'}`}>
      {pos && <TrendingUp size={12} />}{neg && <TrendingDown size={12} />}
      {value === '0' ? <span className="text-gray-600">—</span> : value}
    </span>
  )
}

function initials(name: string | null | undefined) {
  if (!name) return '?'
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
}

export default function AccountsPage() {
  const router = useRouter()
  const [loading, setLoading]       = useState(true)
  const [agencyId, setAgencyId]     = useState<string | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [accounts, setAccounts]     = useState<Account[]>([])
  const [employees, setEmployees]   = useState<Employee[]>([])
  const [models, setModels]         = useState<ModelOption[]>([])
  const [search, setSearch]         = useState('')
  const [filterStatus, setFilterStatus]     = useState('all')
  const [filterPlatform, setFilterPlatform] = useState('all')
  const [filterModel, setFilterModel]       = useState('all')
  const [modalOpen, setModalOpen]   = useState(false)
  const [editingId, setEditingId]   = useState<string | null>(null)
  const [form, setForm]             = useState({ ...emptyForm })
  const [saving, setSaving]         = useState(false)
  const [formError, setFormError]   = useState('')
  const [modalTab, setModalTab]     = useState<'basic' | 'links' | 'notes'>('basic')

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkStatus, setBulkStatus]   = useState<Status | ''>('')
  const [bulkModel, setBulkModel]     = useState('')
  const [bulkSaving, setBulkSaving]   = useState(false)

  // Notes
  const [notes, setNotes]           = useState<AccountNote[]>([])
  const [notesLoading, setNotesLoading] = useState(false)
  const [newNote, setNewNote]       = useState('')
  const [addingNote, setAddingNote] = useState(false)

  // Limit modal
  const [limitModal, setLimitModal] = useState<{ current: number; max: number; plan: string } | null>(null)

  // Quick link
  const [quickLinkRow, setQuickLinkRow]     = useState<string | null>(null)
  const [quickLinkField, setQuickLinkField] = useState<'linktree_url' | 'bio_link_url' | 'onlyfans_url' | 'fansly_url'>('linktree_url')
  const [quickLinkValue, setQuickLinkValue] = useState('')
  const [quickLinkSaving, setQuickLinkSaving] = useState(false)

  // Detail panel
  const [detailAccount, setDetailAccount] = useState<Account | null>(null)
  const [detailNotes, setDetailNotes]     = useState<AccountNote[]>([])
  const [detailNotesLoading, setDetailNotesLoading] = useState(false)

  // Subreddit list editor (inside detail panel)
  const [subList, setSubList]         = useState<string[]>([])
  const [subInput, setSubInput]       = useState('')
  const [subSaving, setSubSaving]     = useState(false)
  const [subImporting, setSubImporting] = useState(false)

  useEffect(() => {
    const supabase = createClient()
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }
      setCurrentUserId(user.id)
      const { data: profile } = await supabase.from('profiles').select('agency_id').eq('id', user.id).single()
      if (!profile?.agency_id) { setLoading(false); return }
      const aid = profile.agency_id
      setAgencyId(aid)
      const [{ data: accs }, { data: emps }, { data: mods }] = await Promise.all([
        supabase.from('social_accounts')
          .select('*, assigned_profile:assigned_to(id, full_name), model:model_id(id, name, photo_url)')
          .eq('agency_id', aid).order('created_at', { ascending: false }),
        supabase.from('profiles').select('id, full_name').eq('agency_id', aid).order('full_name'),
        supabase.from('models').select('id, name, photo_url').eq('agency_id', aid).eq('status', 'active').order('name'),
      ])
      setAccounts((accs as unknown as Account[]) || [])
      setEmployees((emps as Employee[]) || [])
      setModels((mods as ModelOption[]) || [])
      setLoading(false)
    }
    load()
  }, [router])

  const filtered = accounts.filter(a => {
    const q = search.toLowerCase()
    return (a.handle.toLowerCase().includes(q) || (a.assigned_profile?.full_name || '').toLowerCase().includes(q) || (a.model?.name || '').toLowerCase().includes(q)) &&
      (filterStatus === 'all' || a.status === filterStatus) &&
      (filterPlatform === 'all' || a.platform === filterPlatform) &&
      (filterModel === 'all' || a.model_id === filterModel || (filterModel === 'none' && !a.model_id))
  })

  const allFilteredSelected = filtered.length > 0 && filtered.every(a => selectedIds.has(a.id))
  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(prev => { const s = new Set(prev); filtered.forEach(a => s.delete(a.id)); return s })
    } else {
      setSelectedIds(prev => { const s = new Set(prev); filtered.forEach(a => s.add(a.id)); return s })
    }
  }
  const toggleSelect = (id: string) => {
    setSelectedIds(prev => { const s = new Set(prev); s.has(id) ? s.delete(id) : s.add(id); return s })
  }
  const clearSelection = () => setSelectedIds(new Set())

  const handleBulkStatus = async () => {
    if (!bulkStatus || selectedIds.size === 0) return
    setBulkSaving(true)
    const supabase = createClient()
    await supabase.from('social_accounts').update({ status: bulkStatus }).in('id', [...selectedIds])
    setAccounts(prev => prev.map(a => selectedIds.has(a.id) ? { ...a, status: bulkStatus as Status } : a))
    setBulkStatus(''); clearSelection(); setBulkSaving(false)
  }

  const handleBulkModel = async () => {
    if (selectedIds.size === 0) return
    setBulkSaving(true)
    const supabase = createClient()
    const model_id = bulkModel || null
    await supabase.from('social_accounts').update({ model_id }).in('id', [...selectedIds])
    const matchedModel = models.find(m => m.id === bulkModel) || null
    setAccounts(prev => prev.map(a => selectedIds.has(a.id)
      ? { ...a, model_id, model: matchedModel ? { id: matchedModel.id, name: matchedModel.name, photo_url: matchedModel.photo_url } : null }
      : a
    ))
    setBulkModel(''); clearSelection(); setBulkSaving(false)
  }

  const exportCSV = (rows: Account[]) => {
    const headers = ['Platform','Handle','Model','Status','Followers','OnlyFans URL','Fansly URL','Linktree URL','Bio Link','Content Folder Type','Content Folder URL','Proxy Label','Proxy Address','Assigned To']
    const data = rows.map(a => [
      a.platform, a.handle, a.model?.name || '', a.status, a.followers,
      a.onlyfans_url || '', a.fansly_url || '', a.linktree_url || '', a.bio_link_url || '',
      a.content_folder_type || '', a.content_folder_url || '',
      a.proxy_label || '', a.proxy_address || '',
      a.assigned_profile?.full_name || '',
    ])
    const csv = [headers, ...data].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'accounts.csv'; a.click()
    URL.revokeObjectURL(url)
  }

  const loadNotes = useCallback(async (accountId: string) => {
    setNotesLoading(true)
    const supabase = createClient()
    const { data } = await supabase.from('account_notes')
      .select('id, created_at, note, author:author_id(full_name)')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
    setNotes((data as unknown as AccountNote[]) || [])
    setNotesLoading(false)
  }, [])

  const loadDetailNotes = useCallback(async (accountId: string) => {
    setDetailNotesLoading(true)
    const supabase = createClient()
    const { data } = await supabase.from('account_notes')
      .select('id, created_at, note, author:author_id(full_name)')
      .eq('account_id', accountId).order('created_at', { ascending: false }).limit(5)
    setDetailNotes((data as unknown as AccountNote[]) || [])
    setDetailNotesLoading(false)
  }, [])

  const openDetail = (acc: Account) => {
    setDetailAccount(acc)
    setSubInput('')
    loadDetailNotes(acc.id)
    // Fetch fresh from API so list is always up-to-date (not stale local state)
    if (acc.platform === 'reddit') {
      fetch(`/api/accounts/${acc.id}/subreddits`)
        .then(r => r.json())
        .then(d => setSubList(d.subreddits ?? []))
        .catch(() => setSubList(acc.subreddits ?? []))
    } else {
      setSubList([])
    }
  }

  // Normalise a subreddit name: lowercase, strip r/ prefix, trim
  const normSub = (s: string) => s.trim().replace(/^r\//i, '').toLowerCase().trim()

  const saveSubreddits = async (list: string[]) => {
    if (!detailAccount) return
    setSubSaving(true)
    // Deduplicate before saving
    const seen = new Set<string>()
    const clean = list.filter(s => s && !seen.has(s) && seen.add(s))
    await fetch(`/api/accounts/${detailAccount.id}/subreddits`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subreddits: clean }),
    })
    setAccounts(prev => prev.map(a => a.id === detailAccount.id ? { ...a, subreddits: clean } : a))
    setSubSaving(false)
  }

  const addSubreddits = () => {
    // Supports comma or newline-separated input: "pawg, ass, thick"
    const vals = subInput.split(/[,\n]+/).map(normSub).filter(Boolean)
    if (!vals.length) { setSubInput(''); return }
    const seen = new Set(subList.map(normSub))
    const newOnes = vals.filter(v => !seen.has(v))
    if (!newOnes.length) { setSubInput(''); return }
    const next = [...subList, ...newOnes]
    setSubList(next)
    setSubInput('')
    saveSubreddits(next)
  }

  const removeSubreddit = (name: string) => {
    const next = subList.filter(s => normSub(s) !== normSub(name))
    setSubList(next)
    saveSubreddits(next)
  }

  const importSubredditsFromPosts = async () => {
    if (!detailAccount || detailAccount.platform !== 'reddit') return
    setSubImporting(true)
    try {
      const res = await fetch(`/api/scrape/reddit?username=${encodeURIComponent(detailAccount.handle)}&range=90`)
      const d = await res.json()
      if (d.posts?.length) {
        const seen = new Set<string>(subList.map(normSub))
        const imported: string[] = []
        ;(d.posts as { subreddit: string }[]).forEach(p => {
          const n = normSub(p.subreddit)
          if (n && !seen.has(n)) { seen.add(n); imported.push(p.subreddit) }
        })
        if (imported.length) {
          const next = [...subList, ...imported]
          setSubList(next)
          saveSubreddits(next)
        }
      }
    } catch { /* ignore */ } finally {
      setSubImporting(false)
    }
  }

  const handleAddNote = async () => {
    if (!newNote.trim() || !editingId || !currentUserId) return
    setAddingNote(true)
    const supabase = createClient()
    const { data } = await supabase.from('account_notes')
      .insert({ account_id: editingId, author_id: currentUserId, note: newNote.trim() })
      .select('id, created_at, note, author:author_id(full_name)').single()
    if (data) setNotes(prev => [data as unknown as AccountNote, ...prev])
    setNewNote('')
    setAddingNote(false)
  }

  const handleDeleteNote = async (noteId: string) => {
    const supabase = createClient()
    await supabase.from('account_notes').delete().eq('id', noteId)
    setNotes(prev => prev.filter(n => n.id !== noteId))
  }

  const openAdd = async () => {
    const limit = await checkAccountLimit()
    if (!limit.allowed) {
      setLimitModal({ current: limit.current, max: limit.max, plan: limit.plan })
      return
    }
    setEditingId(null); setForm({ ...emptyForm }); setFormError(''); setModalTab('basic'); setModalOpen(true)
    setNotes([])
  }

  const openEdit = (acc: Account) => {
    setEditingId(acc.id)
    setForm({
      platform: acc.platform, handle: acc.handle, status: acc.status,
      followers: acc.followers, growth_24h: acc.growth_24h, growth_7d: acc.growth_7d,
      posts_24h: acc.posts_24h, assigned_to: acc.assigned_to || '',
      model_id: acc.model_id || '',
      onlyfans_url: acc.onlyfans_url || '',
      fansly_url: acc.fansly_url || '',
      linktree_url: acc.linktree_url || '',
      bio_link_url: acc.bio_link_url || '',
      subscribers_count: acc.subscribers_count != null ? String(acc.subscribers_count) : '',
      monthly_revenue: acc.monthly_revenue != null ? String(acc.monthly_revenue) : '',
      content_folder_type: (acc.content_folder_type as FolderType) || '',
      content_folder_url: acc.content_folder_url || '',
      proxy_label: acc.proxy_label || '',
      proxy_address: acc.proxy_address || '',
    })
    setNotes([]); setNewNote('')
    setFormError(''); setModalTab('basic'); setModalOpen(true)
    loadNotes(acc.id)
  }

  const p = (n: string) => parseInt(n.replace(/[^0-9]/g, '')) || 0

  const handleSave = async () => {
    if (!form.handle.trim()) { setFormError('Handle is required.'); return }
    if (!agencyId) return
    setSaving(true); setFormError('')
    const supabase = createClient()
    const payload = {
      platform: form.platform, handle: form.handle, status: form.status,
      followers: form.followers, growth_24h: form.growth_24h, growth_7d: form.growth_7d,
      posts_24h: form.posts_24h, assigned_to: form.assigned_to || null,
      model_id: form.model_id || null,
      agency_id: agencyId,
      onlyfans_url:         form.onlyfans_url   || null,
      fansly_url:           form.fansly_url      || null,
      linktree_url:         form.linktree_url    || null,
      bio_link_url:         form.bio_link_url    || null,
      subscribers_count:    form.subscribers_count ? p(form.subscribers_count) : null,
      monthly_revenue:      form.monthly_revenue ? parseFloat(form.monthly_revenue) || null : null,
      content_folder_type:  form.content_folder_type  || null,
      content_folder_url:   form.content_folder_url   || null,
      proxy_label:          form.proxy_label   || null,
      proxy_address:        form.proxy_address || null,
    }

    if (editingId) {
      const { error } = await supabase.from('social_accounts').update(payload).eq('id', editingId)
      if (error) { setFormError(error.message); setSaving(false); return }
      setAccounts(prev => prev.map(a => a.id === editingId
        ? { ...a, ...payload, assigned_profile: employees.find(e => e.id === form.assigned_to) ? { id: form.assigned_to, full_name: employees.find(e => e.id === form.assigned_to)?.full_name || null } : null }
        : a
      ))
    } else {
      const { data, error } = await supabase.from('social_accounts').insert(payload).select('*, assigned_profile:assigned_to(id, full_name)').single()
      if (error) { setFormError(error.message); setSaving(false); return }
      setAccounts(prev => [data as Account, ...prev])
    }
    setSaving(false); setModalOpen(false)
  }

  const handleDelete = async (id: string) => {
    const supabase = createClient()
    await supabase.from('social_accounts').delete().eq('id', id)
    setAccounts(prev => prev.filter(a => a.id !== id))
  }

  const handleQuickLinkSave = async () => {
    if (!quickLinkRow || !quickLinkValue.trim()) return
    setQuickLinkSaving(true)
    const supabase = createClient()
    await supabase.from('social_accounts').update({ [quickLinkField]: quickLinkValue.trim() }).eq('id', quickLinkRow)
    setAccounts(prev => prev.map(a => a.id === quickLinkRow ? { ...a, [quickLinkField]: quickLinkValue.trim() } : a))
    setQuickLinkRow(null); setQuickLinkValue(''); setQuickLinkSaving(false)
  }

  const ic  = 'w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600'
  const selectedList = filtered.filter(a => selectedIds.has(a.id))

  return (
    <>
      <main className="p-4 md:p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl md:text-xl md:text-2xl font-bold text-white">Accounts</h1>
            <p className="text-gray-500 text-sm mt-0.5">{accounts.length} social accounts managed</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => exportCSV(filtered)}
              className="flex items-center gap-2 px-3 py-2.5 border border-[#1a1d2e] text-gray-400 hover:text-white text-sm font-medium rounded-xl transition-colors">
              <Download size={14} /> Export CSV
            </button>
            <button onClick={openAdd} className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-xl transition-colors">
              <Plus size={16} /> Add Account
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-3">
          <div className="relative flex-1 max-w-xs">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search handle or employee..."
              className="w-full pl-9 pr-4 py-2.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600 transition-colors" />
          </div>
          <select value={filterPlatform} onChange={e => setFilterPlatform(e.target.value)}
            className="px-3 py-2.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-sm text-gray-300 focus:outline-none focus:border-purple-600">
            <option value="all">All Platforms</option>
            {(['instagram','tiktok','reddit','twitter','threads','youtube','snapchat','onlyfans','fansly'] as Platform[]).map(p => (
              <option key={p} value={p}>{platformMap[p].label}</option>
            ))}
          </select>
          <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
            className="px-3 py-2.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-sm text-gray-300 focus:outline-none focus:border-purple-600">
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="shadowbanned">Shadowbanned</option>
            <option value="suspended">Suspended</option>
            <option value="inactive">Inactive</option>
          </select>
          <select value={filterModel} onChange={e => setFilterModel(e.target.value)}
            className="px-3 py-2.5 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-sm text-gray-300 focus:outline-none focus:border-purple-600">
            <option value="all">All Models</option>
            <option value="none">No Model</option>
            {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <span className="text-gray-600 text-sm ml-auto">{filtered.length} results</span>
        </div>

        {/* Bulk action bar */}
        {selectedIds.size > 0 && (
          <div className="flex items-center gap-3 px-4 py-3 bg-purple-600/10 border border-purple-600/30 rounded-xl">
            <span className="text-purple-300 text-sm font-semibold shrink-0">{selectedIds.size} selected</span>
            <div className="flex items-center gap-2 flex-1 flex-wrap">
              <div className="flex items-center gap-1.5">
                <select value={bulkStatus} onChange={e => setBulkStatus(e.target.value as Status | '')}
                  className="px-2.5 py-1.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-lg text-xs text-gray-300 focus:outline-none focus:border-purple-600">
                  <option value="">Set status…</option>
                  <option value="active">Active</option>
                  <option value="shadowbanned">Shadowbanned</option>
                  <option value="suspended">Suspended</option>
                  <option value="inactive">Inactive</option>
                </select>
                <button onClick={handleBulkStatus} disabled={!bulkStatus || bulkSaving}
                  className="px-2.5 py-1.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors">Apply</button>
              </div>
              <div className="w-px h-5 bg-[#2a2d3e]" />
              <div className="flex items-center gap-1.5">
                <select value={bulkModel} onChange={e => setBulkModel(e.target.value)}
                  className="px-2.5 py-1.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-lg text-xs text-gray-300 focus:outline-none focus:border-purple-600">
                  <option value="">Assign to model…</option>
                  <option value="">No model</option>
                  {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <button onClick={handleBulkModel} disabled={bulkSaving}
                  className="px-2.5 py-1.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors">Apply</button>
              </div>
              <div className="w-px h-5 bg-[#2a2d3e]" />
              <button onClick={() => exportCSV(selectedList)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 border border-[#2a2d3e] text-gray-400 hover:text-white text-xs font-medium rounded-lg transition-colors">
                <Download size={12} /> Export selected
              </button>
            </div>
            <button onClick={clearSelection} className="text-gray-500 hover:text-white transition-colors shrink-0"><X size={16} /></button>
          </div>
        )}

        {/* Table */}
        <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1a1d2e]">
                  <th className="px-4 py-3.5 w-8">
                    <button onClick={toggleSelectAll} className="text-gray-500 hover:text-white transition-colors">
                      {allFilteredSelected ? <CheckSquare size={15} className="text-purple-400" /> : <Square size={15} />}
                    </button>
                  </th>
                  {['Platform','Handle','Model','Status','Followers','OF','Fansly','Content','Proxy','Assigned',''].map((h, i) => (
                    <th key={i} className={`text-gray-500 font-medium text-xs uppercase tracking-wide px-4 py-3.5 whitespace-nowrap ${i >= 5 && i <= 8 ? 'text-center' : 'text-left'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [1,2,3,4,5].map(i => (
                    <tr key={i} className="border-b border-[#1a1d2e]">
                      {Array.from({ length: 12 }).map((_, j) => (
                        <td key={j} className="px-4 py-4"><div className="h-4 bg-white/5 rounded animate-pulse" /></td>
                      ))}
                    </tr>
                  ))
                ) : filtered.length === 0 ? (
                  <tr><td colSpan={12} className="px-5 py-12 text-center text-gray-600">
                    {search ? 'No accounts match your search.' : 'No accounts yet. Add your first one!'}
                  </td></tr>
                ) : filtered.map(acc => (
                  <tr key={acc.id}
                    className={`border-b border-[#1a1d2e] last:border-0 hover:bg-white/[0.02] transition-colors group cursor-pointer ${selectedIds.has(acc.id) ? 'bg-purple-600/5' : ''}`}
                    onClick={() => openDetail(acc)}
                  >
                    {/* Checkbox */}
                    <td className="px-4 py-3.5" onClick={e => e.stopPropagation()}>
                      <button onClick={() => toggleSelect(acc.id)} className="text-gray-500 hover:text-purple-400 transition-colors">
                        {selectedIds.has(acc.id) ? <CheckSquare size={15} className="text-purple-400" /> : <Square size={15} />}
                      </button>
                    </td>

                    {/* Platform */}
                    <td className="px-4 py-3.5">
                      <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${platformMap[acc.platform]?.cls}`}>
                        {platformMap[acc.platform]?.label}
                      </span>
                    </td>

                    {/* Handle */}
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="text-white font-semibold">{acc.handle}</span>
                        {acc.platform === 'reddit' && (acc.subreddits ?? []).length > 0 && (
                          <span
                            className="flex items-center gap-1 px-1.5 py-0.5 bg-orange-500/15 border border-orange-500/30 text-orange-400 rounded text-[9px] font-bold"
                            title={(acc.subreddits ?? []).slice(0, 8).map(s => `r/${s}`).join(', ')}
                          >
                            <List size={8} />{(acc.subreddits ?? []).length}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Model */}
                    <td className="px-4 py-3.5">
                      {acc.model ? (
                        <a href={`/models/${acc.model.id}`} onClick={e => e.stopPropagation()}
                          className="flex items-center gap-1.5 text-purple-400 hover:text-purple-300 text-xs font-medium transition-colors">
                          {acc.model.photo_url
                            ? <img src={acc.model.photo_url} alt={acc.model.name} className="w-4 h-4 rounded-full object-cover" />
                            : <span className="w-4 h-4 rounded-full bg-purple-700/30 text-purple-400 flex items-center justify-center text-[9px] font-bold">{acc.model.name[0]}</span>
                          }
                          {acc.model.name}
                        </a>
                      ) : <span className="text-gray-600">—</span>}
                    </td>

                    {/* Status */}
                    <td className="px-4 py-3.5">
                      <span className={`text-xs font-medium px-2.5 py-1 rounded-full capitalize ${statusMap[acc.status]}`}>{acc.status}</span>
                    </td>

                    {/* Followers */}
                    <td className="px-4 py-3.5 text-gray-300 font-medium">
                      {(acc.platform === 'onlyfans' || acc.platform === 'fansly') ? (
                        acc.subscribers_count != null
                          ? <span className="text-green-400">{fmt(acc.subscribers_count)} subs</span>
                          : <span className="text-gray-600 text-xs">—</span>
                      ) : (
                        <span>{acc.followers || '—'}</span>
                      )}
                    </td>

                    {/* OF */}
                    <td className="px-4 py-3.5 text-center" onClick={e => { if (acc.onlyfans_url) e.stopPropagation() }}>
                      {acc.onlyfans_url ? (
                        <a href={acc.onlyfans_url} target="_blank" rel="noopener noreferrer" title={acc.onlyfans_url}>
                          <Heart size={14} className="text-green-400 hover:text-green-300 transition-colors mx-auto" fill="currentColor" />
                        </a>
                      ) : <span className="text-gray-700 text-xs">—</span>}
                    </td>

                    {/* Fansly */}
                    <td className="px-4 py-3.5 text-center" onClick={e => { if (acc.fansly_url) e.stopPropagation() }}>
                      {acc.fansly_url ? (
                        <a href={acc.fansly_url} target="_blank" rel="noopener noreferrer" title={acc.fansly_url}>
                          <Star size={14} className="text-purple-400 hover:text-purple-300 transition-colors mx-auto" fill="currentColor" />
                        </a>
                      ) : <span className="text-gray-700 text-xs">—</span>}
                    </td>

                    {/* Content Folder */}
                    <td className="px-4 py-3.5 text-center" onClick={e => { if (acc.content_folder_url) e.stopPropagation() }}>
                      {acc.content_folder_url ? (
                        <a href={acc.content_folder_url} target="_blank" rel="noopener noreferrer"
                          title={`${acc.content_folder_type || 'Folder'}: ${acc.content_folder_url}`}>
                          <Folder size={14} className="text-yellow-400 hover:text-yellow-300 transition-colors mx-auto" />
                        </a>
                      ) : <span className="text-gray-700 text-xs">—</span>}
                    </td>

                    {/* Proxy */}
                    <td className="px-4 py-3.5">
                      {acc.proxy_label ? (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-[#1a1d2e] text-gray-400 border border-[#2a2d3e]" title={acc.proxy_address || ''}>
                          <Shield size={9} className="inline mr-1 opacity-60" />
                          {acc.proxy_label}
                        </span>
                      ) : <span className="text-gray-700 text-xs">—</span>}
                    </td>

                    {/* Assigned */}
                    <td className="px-4 py-3.5">
                      {acc.assigned_profile ? (
                        <div className="flex items-center gap-1.5">
                          <div className="w-6 h-6 rounded-full bg-purple-700/20 text-purple-400 flex items-center justify-center text-[10px] font-bold shrink-0">
                            {initials(acc.assigned_profile.full_name)}
                          </div>
                          <span className="text-gray-400 text-xs truncate max-w-[80px]">{acc.assigned_profile.full_name}</span>
                        </div>
                      ) : <span className="text-gray-700 text-xs">—</span>}
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3.5" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        {(acc.platform === 'reddit' || acc.platform === 'instagram' || acc.platform === 'tiktok') && (
                          <button onClick={() => router.push(`/scraper?account=${acc.id}`)} title="Account Intelligence"
                            className="p-1.5 rounded-lg text-gray-500 hover:text-purple-400 hover:bg-purple-500/10 transition-colors">
                            <Brain size={14} />
                          </button>
                        )}
                        {acc.platform === 'reddit' && (
                          <button
                            onClick={() => openDetail(acc)}
                            title={`Subreddits (${(acc.subreddits ?? []).length})`}
                            className="p-1.5 rounded-lg text-gray-500 hover:text-orange-400 hover:bg-orange-500/10 transition-colors relative"
                          >
                            <List size={14} />
                            {(acc.subreddits ?? []).length > 0 && (
                              <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 bg-orange-500 text-white text-[8px] font-bold rounded-full flex items-center justify-center">
                                {(acc.subreddits ?? []).length}
                              </span>
                            )}
                          </button>
                        )}
                        <button onClick={() => { setQuickLinkRow(acc.id); setQuickLinkValue(''); setQuickLinkField('linktree_url') }}
                          title="Quick add link" className="p-1.5 rounded-lg text-gray-500 hover:text-green-400 hover:bg-green-500/10 transition-colors">
                          <Link2 size={14} />
                        </button>
                        <button onClick={() => { openEdit(acc); setTimeout(() => setModalTab('notes'), 50) }}
                          title="Notes" className="p-1.5 rounded-lg text-gray-500 hover:text-blue-400 hover:bg-blue-500/10 transition-colors">
                          <MessageSquare size={14} />
                        </button>
                        <button onClick={() => openEdit(acc)} className="p-1.5 rounded-lg text-gray-500 hover:text-purple-400 hover:bg-purple-500/10 transition-colors">
                          <Edit3 size={14} />
                        </button>
                        <button onClick={() => handleDelete(acc.id)} className="p-1.5 rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </div>
      </main>

      {/* ── Detail Slide-Out Panel ─────────────────────────────────────────── */}
      {detailAccount && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDetailAccount(null)} />
          <div className="absolute right-0 top-0 h-full w-96 bg-[#0f1117] border-l border-[#1a1d2e] shadow-2xl flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#1a1d2e] shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className={`text-xs font-medium px-2.5 py-0.5 rounded-full shrink-0 ${platformMap[detailAccount.platform]?.cls}`}>
                  {platformMap[detailAccount.platform]?.label}
                </span>
                <h2 className="text-white font-bold text-base truncate">{detailAccount.handle}</h2>
              </div>
              <button onClick={() => setDetailAccount(null)} className="text-gray-500 hover:text-white transition-colors shrink-0 ml-2">
                <X size={18} />
              </button>
            </div>

            {/* Scrollable body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Status + followers */}
              <div className="flex items-center gap-3 flex-wrap">
                <span className={`text-xs font-medium px-2.5 py-1 rounded-full capitalize ${statusMap[detailAccount.status]}`}>
                  {detailAccount.status}
                </span>
                {detailAccount.followers && (
                  <span className="text-gray-300 text-sm">{detailAccount.followers} followers</span>
                )}
                {detailAccount.subscribers_count != null && (
                  <span className="text-green-400 text-sm">{fmt(detailAccount.subscribers_count)} subs</span>
                )}
              </div>

              {/* Model */}
              {detailAccount.model && (
                <div className="flex items-center gap-2">
                  <span className="text-gray-600 text-xs w-16 shrink-0">Model</span>
                  <a href={`/models/${detailAccount.model.id}`}
                    className="flex items-center gap-1.5 text-purple-400 hover:text-purple-300 text-sm font-medium transition-colors">
                    {detailAccount.model.photo_url
                      ? <img src={detailAccount.model.photo_url} alt={detailAccount.model.name} className="w-5 h-5 rounded-full object-cover" />
                      : <span className="w-5 h-5 rounded-full bg-purple-700/30 text-purple-400 flex items-center justify-center text-[9px] font-bold">{detailAccount.model.name[0]}</span>
                    }
                    {detailAccount.model.name}
                    <ExternalLink size={11} />
                  </a>
                </div>
              )}

              {/* Assigned */}
              {detailAccount.assigned_profile && (
                <div className="flex items-center gap-2">
                  <span className="text-gray-600 text-xs w-16 shrink-0">Assigned</span>
                  <div className="flex items-center gap-1.5">
                    <div className="w-6 h-6 rounded-full bg-purple-700/20 text-purple-400 flex items-center justify-center text-xs font-bold">
                      {initials(detailAccount.assigned_profile.full_name)}
                    </div>
                    <span className="text-gray-300 text-sm">{detailAccount.assigned_profile.full_name}</span>
                  </div>
                </div>
              )}

              {/* Links */}
              <div className="space-y-2">
                <p className="text-gray-600 text-[10px] font-semibold uppercase tracking-widest">Links</p>
                {detailAccount.onlyfans_url && (
                  <a href={detailAccount.onlyfans_url} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-2 px-3 py-2 bg-green-500/10 border border-green-500/20 rounded-xl text-green-400 text-sm hover:bg-green-500/15 transition-colors">
                    <Heart size={13} fill="currentColor" />OnlyFans<ExternalLink size={11} className="ml-auto opacity-60" />
                  </a>
                )}
                {detailAccount.fansly_url && (
                  <a href={detailAccount.fansly_url} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-2 px-3 py-2 bg-purple-500/10 border border-purple-500/20 rounded-xl text-purple-400 text-sm hover:bg-purple-500/15 transition-colors">
                    <Star size={13} fill="currentColor" />Fansly<ExternalLink size={11} className="ml-auto opacity-60" />
                  </a>
                )}
                {detailAccount.linktree_url && (
                  <a href={detailAccount.linktree_url} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-2 px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-gray-300 text-sm hover:border-gray-600 transition-colors">
                    <Link2 size={13} />Linktree<ExternalLink size={11} className="ml-auto opacity-60" />
                  </a>
                )}
                {detailAccount.bio_link_url && (
                  <a href={detailAccount.bio_link_url} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-2 px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-gray-300 text-sm hover:border-gray-600 transition-colors">
                    <Link2 size={13} />Bio Link<ExternalLink size={11} className="ml-auto opacity-60" />
                  </a>
                )}
                {!detailAccount.onlyfans_url && !detailAccount.fansly_url && !detailAccount.linktree_url && !detailAccount.bio_link_url && (
                  <p className="text-gray-700 text-xs">No links added</p>
                )}
              </div>

              {/* Content Folder */}
              {detailAccount.content_folder_url && (
                <div className="space-y-2">
                  <p className="text-gray-600 text-[10px] font-semibold uppercase tracking-widest">Content Folder</p>
                  <a href={detailAccount.content_folder_url} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-2 px-3 py-2 bg-yellow-500/10 border border-yellow-500/20 rounded-xl text-yellow-400 text-sm hover:bg-yellow-500/15 transition-colors">
                    <FolderOpen size={13} />
                    {detailAccount.content_folder_type || 'Open Folder'}
                    <ExternalLink size={11} className="ml-auto opacity-60" />
                  </a>
                </div>
              )}

              {/* Proxy */}
              {detailAccount.proxy_label && (
                <div className="space-y-2">
                  <p className="text-gray-600 text-[10px] font-semibold uppercase tracking-widest">Proxy</p>
                  <div className="px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl">
                    <div className="flex items-center gap-2">
                      <Shield size={12} className="text-gray-500 shrink-0" />
                      <span className="text-gray-300 text-sm font-medium">{detailAccount.proxy_label}</span>
                    </div>
                    {detailAccount.proxy_address && (
                      <p className="text-gray-600 text-xs mt-1 font-mono pl-5">{detailAccount.proxy_address}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Subreddits — Reddit accounts only */}
              {detailAccount.platform === 'reddit' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-gray-600 text-[10px] font-semibold uppercase tracking-widest flex items-center gap-1.5">
                      Subreddits
                      {subSaving && <span className="text-orange-400 normal-case font-normal">saving…</span>}
                    </p>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-gray-700">{subList.length} saved</span>
                      <button
                        onClick={importSubredditsFromPosts}
                        disabled={subImporting}
                        title="Import subreddits from this account's post history"
                        className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 border border-[#1a1d2e] text-gray-500 hover:text-orange-400 hover:border-orange-500/30 rounded transition-all disabled:opacity-40"
                      >
                        <RefreshCw size={9} className={subImporting ? 'animate-spin' : ''} />
                        {subImporting ? 'importing…' : 'import from posts'}
                      </button>
                    </div>
                  </div>

                  {/* Existing subs */}
                  {subList.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                      {subList.map(s => (
                        <span key={s} className="flex items-center gap-1 px-2 py-0.5 bg-orange-500/10 border border-orange-500/20 text-orange-400 rounded-lg text-xs">
                          r/{s}
                          <button onClick={() => removeSubreddit(s)} className="hover:text-red-400 transition-colors ml-0.5">
                            <X size={9} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Multi-add input: comma or newline separated */}
                  <div className="flex gap-2">
                    <input
                      value={subInput}
                      onChange={e => setSubInput(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && addSubreddits()}
                      placeholder="Add one or many: pawg, ass, thick"
                      className="flex-1 px-2.5 py-1.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-lg text-xs text-white placeholder-gray-600 focus:border-orange-500/50 focus:outline-none"
                    />
                    <button
                      onClick={addSubreddits}
                      disabled={!subInput.trim()}
                      className="px-2.5 py-1.5 bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white rounded-lg text-xs font-semibold transition-colors"
                    >
                      Add
                    </button>
                  </div>
                  <p className="text-[10px] text-gray-700">Separate multiple with commas: <span className="text-gray-600">pawg, ass, thick</span></p>
                </div>
              )}

              {/* Notes */}
              <div className="space-y-2">
                <p className="text-gray-600 text-[10px] font-semibold uppercase tracking-widest">Recent Notes</p>
                {detailNotesLoading ? (
                  <div className="h-12 bg-white/5 rounded-xl animate-pulse" />
                ) : detailNotes.length === 0 ? (
                  <p className="text-gray-700 text-xs">No notes yet</p>
                ) : detailNotes.slice(0, 3).map(note => (
                  <div key={note.id} className="p-3 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl">
                    <p className="text-gray-300 text-xs leading-relaxed">{note.note}</p>
                    <p className="text-gray-600 text-[10px] mt-1.5">
                      {note.author?.full_name} · {new Date(note.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </p>
                  </div>
                ))}
              </div>

              {/* Created */}
              <p className="text-gray-700 text-xs">
                Added {new Date(detailAccount.created_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
              </p>
            </div>

            {/* Quick actions */}
            <div className="p-4 border-t border-[#1a1d2e] shrink-0 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => { openEdit(detailAccount); setDetailAccount(null) }}
                  className="flex items-center justify-center gap-2 px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-sm font-medium transition-colors">
                  <Edit3 size={14} />Edit
                </button>
                {(detailAccount.platform === 'reddit' || detailAccount.platform === 'instagram' || detailAccount.platform === 'tiktok') && (
                  <button onClick={() => { router.push(`/scraper?account=${detailAccount.id}`); setDetailAccount(null) }}
                    className="flex items-center justify-center gap-2 px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] text-gray-400 hover:text-white rounded-xl text-sm transition-colors">
                    <Brain size={14} />Intelligence
                  </button>
                )}
                {detailAccount.content_folder_url && (
                  <a href={detailAccount.content_folder_url} target="_blank" rel="noopener noreferrer"
                    className="flex items-center justify-center gap-2 px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] text-gray-400 hover:text-yellow-400 rounded-xl text-sm transition-colors">
                    <FolderOpen size={14} />Open Folder
                  </a>
                )}
                <button onClick={() => { openEdit(detailAccount); setDetailAccount(null); setTimeout(() => setModalTab('notes'), 50) }}
                  className="flex items-center justify-center gap-2 px-3 py-2 bg-[#0a0c12] border border-[#1a1d2e] text-gray-400 hover:text-blue-400 rounded-xl text-sm transition-colors">
                  <MessageSquare size={14} />Notes
                </button>
              </div>
              <button onClick={() => { handleDelete(detailAccount.id); setDetailAccount(null) }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 rounded-xl text-sm transition-colors">
                <Trash2 size={14} />Delete Account
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Quick Link Mini-Modal ──────────────────────────────────────────── */}
      {quickLinkRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setQuickLinkRow(null)} />
          <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-xl w-80 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Link2 size={15} className="text-green-400" />
                <h3 className="text-sm font-bold text-white">Quick Add Link</h3>
              </div>
              <button onClick={() => setQuickLinkRow(null)} className="text-gray-500 hover:text-white transition-colors"><X size={15} /></button>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1.5 block">Link Type</label>
              <select value={quickLinkField} onChange={e => setQuickLinkField(e.target.value as typeof quickLinkField)} className={ic}>
                <option value="linktree_url">Linktree URL</option>
                <option value="bio_link_url">Bio Link (Beacons, etc.)</option>
                <option value="onlyfans_url">OnlyFans URL</option>
                <option value="fansly_url">Fansly URL</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1.5 block">URL</label>
              <input value={quickLinkValue} onChange={e => setQuickLinkValue(e.target.value)}
                placeholder="https://..." className={ic}
                onKeyDown={e => { if (e.key === 'Enter') handleQuickLinkSave() }} autoFocus />
            </div>
            <div className="flex gap-2 pt-1">
              <button onClick={() => setQuickLinkRow(null)}
                className="flex-1 py-2 rounded-lg border border-[#1a1d2e] text-gray-400 hover:text-white text-sm transition-colors">Cancel</button>
              <button onClick={handleQuickLinkSave} disabled={quickLinkSaving || !quickLinkValue.trim()}
                className="flex-1 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white text-sm font-semibold transition-colors">
                {quickLinkSaving ? 'Saving…' : 'Save Link'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Account Limit Modal ────────────────────────────────────────────── */}
      {limitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setLimitModal(null)} />
          <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-2xl w-full max-w-sm p-6 shadow-2xl text-center">
            <div className="w-12 h-12 rounded-2xl bg-yellow-500/10 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle size={22} className="text-yellow-400" />
            </div>
            <h3 className="text-white font-bold text-lg mb-1">Account Limit Reached</h3>
            <p className="text-gray-400 text-sm mb-2">
              You&apos;ve used <span className="text-white font-semibold">{limitModal.current}</span> of{' '}
              <span className="text-white font-semibold">
                {limitModal.max === -1 || limitModal.max >= 999 ? 'Unlimited' : limitModal.max}
              </span> accounts on the <span className="capitalize text-purple-400">{limitModal.plan}</span> plan.
            </p>
            <p className="text-gray-500 text-xs mb-5">Upgrade your plan to add more accounts.</p>
            <div className="flex gap-2">
              <button onClick={() => setLimitModal(null)}
                className="flex-1 py-2.5 border border-[#1a1d2e] text-gray-500 hover:text-gray-300 rounded-xl text-sm transition-colors">Cancel</button>
              <button onClick={() => { setLimitModal(null); router.push('/upgrade') }}
                className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors">Upgrade Plan</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Add / Edit Modal ───────────────────────────────────────────────── */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setModalOpen(false)} />
          <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-2xl w-full max-w-xl shadow-2xl flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1a1d2e] shrink-0">
              <h2 className="text-lg font-bold text-white">{editingId ? 'Edit Account' : 'Add Account'}</h2>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-white/5 transition-colors"><X size={18} /></button>
            </div>

            {/* Tabs */}
            <div className="flex gap-1 px-6 py-3 border-b border-[#1a1d2e] shrink-0">
              {([['basic','Basic'], ['links','Links & Proxy'], ['notes','Notes']] as const).map(([t, label]) => (
                <button key={t} onClick={() => setModalTab(t)}
                  disabled={t === 'notes' && !editingId}
                  className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${modalTab === t ? 'bg-purple-600 text-white' : 'text-gray-400 hover:text-white'}`}>
                  {label}
                </button>
              ))}
            </div>

            {/* Content */}
            <div className="overflow-y-auto flex-1 p-6 space-y-4">

              {/* ── Basic tab ── */}
              {modalTab === 'basic' && (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs text-gray-400 mb-1.5 block">Platform <span className="text-red-400">*</span></label>
                      <select value={form.platform} onChange={e => setForm(f => ({ ...f, platform: e.target.value as Platform }))} className={ic}>
                        {(['instagram','tiktok','reddit','twitter','threads','youtube','snapchat','onlyfans','fansly'] as Platform[]).map(p => (
                          <option key={p} value={p}>{platformMap[p].label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-gray-400 mb-1.5 block">Status <span className="text-red-400">*</span></label>
                      <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as Status }))} className={ic}>
                        <option value="active">Active</option>
                        <option value="shadowbanned">Shadowbanned</option>
                        <option value="suspended">Suspended</option>
                        <option value="inactive">Inactive</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-gray-400 mb-1.5 block">Handle / Username <span className="text-red-400">*</span></label>
                    <input value={form.handle} onChange={e => setForm(f => ({ ...f, handle: e.target.value }))}
                      placeholder="@username or u/username" className={ic} />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs text-gray-400 mb-1.5 block">Followers <span className="text-gray-600 text-[10px]">optional</span></label>
                      <input value={form.followers} onChange={e => setForm(f => ({ ...f, followers: e.target.value }))}
                        placeholder="e.g. 124.2K" className={ic} />
                    </div>
                    <div>
                      <label className="text-xs text-gray-400 mb-1.5 block">Assign to Employee <span className="text-gray-600 text-[10px]">optional</span></label>
                      <select value={form.assigned_to} onChange={e => setForm(f => ({ ...f, assigned_to: e.target.value }))} className={ic}>
                        <option value="">Unassigned</option>
                        {employees.map(e => <option key={e.id} value={e.id}>{e.full_name || e.id}</option>)}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-gray-400 mb-1.5 block">Assign to Model <span className="text-gray-600 text-[10px]">optional</span></label>
                    <select value={form.model_id} onChange={e => setForm(f => ({ ...f, model_id: e.target.value }))} className={ic}>
                      <option value="">No Model</option>
                      {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  </div>

                  {(form.platform === 'onlyfans' || form.platform === 'fansly') && (
                    <div className="grid grid-cols-2 gap-4 p-3 bg-green-500/5 border border-green-500/20 rounded-xl">
                      <div>
                        <div className="flex items-center gap-1 mb-1.5">
                          <DollarSign size={11} className="text-green-400" />
                          <label className="text-xs text-gray-400">Subscribers Count</label>
                        </div>
                        <input value={form.subscribers_count} onChange={e => setForm(f => ({ ...f, subscribers_count: e.target.value }))}
                          placeholder="e.g. 1200" className={ic} />
                      </div>
                      <div>
                        <div className="flex items-center gap-1 mb-1.5">
                          <DollarSign size={11} className="text-green-400" />
                          <label className="text-xs text-gray-400">Monthly Revenue ($)</label>
                        </div>
                        <input value={form.monthly_revenue} onChange={e => setForm(f => ({ ...f, monthly_revenue: e.target.value }))}
                          placeholder="e.g. 4500" className={ic} />
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* ── Links & Proxy tab ── */}
              {modalTab === 'links' && (
                <>
                  <div>
                    <label className="text-xs text-gray-400 mb-1.5 block">OnlyFans URL <span className="text-gray-600 text-[10px]">optional</span></label>
                    <input value={form.onlyfans_url} onChange={e => setForm(f => ({ ...f, onlyfans_url: e.target.value }))}
                      placeholder="https://onlyfans.com/..." className={ic} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 mb-1.5 block">Fansly URL <span className="text-gray-600 text-[10px]">optional</span></label>
                    <input value={form.fansly_url} onChange={e => setForm(f => ({ ...f, fansly_url: e.target.value }))}
                      placeholder="https://fansly.com/..." className={ic} />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs text-gray-400 mb-1.5 block">Linktree URL <span className="text-gray-600 text-[10px]">optional</span></label>
                      <input value={form.linktree_url} onChange={e => setForm(f => ({ ...f, linktree_url: e.target.value }))}
                        placeholder="https://linktr.ee/..." className={ic} />
                    </div>
                    <div>
                      <label className="text-xs text-gray-400 mb-1.5 block">Bio Link <span className="text-gray-600 text-[10px]">optional</span></label>
                      <input value={form.bio_link_url} onChange={e => setForm(f => ({ ...f, bio_link_url: e.target.value }))}
                        placeholder="https://beacons.ai/..." className={ic} />
                    </div>
                  </div>

                  {/* Content Folder */}
                  <div className="pt-2 border-t border-[#1a1d2e]">
                    <p className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-3 flex items-center gap-1.5">
                      <Folder size={11} />Content Folder
                    </p>
                    <div className="grid grid-cols-2 gap-4 mb-3">
                      <div>
                        <label className="text-xs text-gray-400 mb-1.5 block">Folder Type <span className="text-gray-600 text-[10px]">optional</span></label>
                        <select value={form.content_folder_type} onChange={e => setForm(f => ({ ...f, content_folder_type: e.target.value as FolderType }))} className={ic}>
                          {FOLDER_TYPES.map(t => <option key={t} value={t}>{t || '— select —'}</option>)}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="text-xs text-gray-400 mb-1.5 block">Content Folder URL <span className="text-gray-600 text-[10px]">optional</span></label>
                      <input value={form.content_folder_url} onChange={e => setForm(f => ({ ...f, content_folder_url: e.target.value }))}
                        placeholder="Paste shared folder link here" className={ic} />
                    </div>
                    <p className="text-gray-700 text-xs mt-2">Link a shared folder containing content for this account.</p>
                  </div>

                  {/* Proxy */}
                  <div className="pt-2 border-t border-[#1a1d2e]">
                    <p className="text-gray-500 text-xs font-semibold uppercase tracking-wider mb-3 flex items-center gap-1.5">
                      <Shield size={11} />Proxy
                    </p>
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs text-gray-400 mb-1.5 block">Proxy Label <span className="text-gray-600 text-[10px]">optional</span></label>
                        <input value={form.proxy_label} onChange={e => setForm(f => ({ ...f, proxy_label: e.target.value }))}
                          placeholder="e.g. US Proxy 1, Residential 1" className={ic} />
                      </div>
                      <div>
                        <label className="text-xs text-gray-400 mb-1.5 block">Proxy Address <span className="text-gray-600 text-[10px]">optional</span></label>
                        <input value={form.proxy_address} onChange={e => setForm(f => ({ ...f, proxy_address: e.target.value }))}
                          placeholder="e.g. 192.168.1.1:8080 or socks5://user:pass@host:port" className={ic} />
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* ── Notes tab ── */}
              {modalTab === 'notes' && (
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <textarea value={newNote} onChange={e => setNewNote(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && e.metaKey) handleAddNote() }}
                      placeholder="Add a note… (⌘Enter to submit)" rows={2}
                      className="flex-1 px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600 resize-none" />
                    <button onClick={handleAddNote} disabled={addingNote || !newNote.trim()}
                      className="px-3 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white rounded-xl transition-colors shrink-0">
                      <Send size={15} />
                    </button>
                  </div>
                  {notesLoading ? (
                    <div className="space-y-3">{[1,2].map(i => <div key={i} className="h-14 bg-white/5 rounded-xl animate-pulse" />)}</div>
                  ) : notes.length === 0 ? (
                    <div className="text-center py-8">
                      <MessageSquare size={28} className="text-gray-700 mx-auto mb-2" />
                      <p className="text-gray-600 text-sm">No notes yet. Add one above.</p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {notes.map(note => (
                        <div key={note.id} className="group flex items-start gap-3 p-3 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl">
                          <div className="w-7 h-7 rounded-full bg-purple-700/20 text-purple-400 flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                            {(note.author?.full_name || '?')[0].toUpperCase()}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <span className="text-white text-xs font-semibold">{note.author?.full_name || 'Unknown'}</span>
                              <span className="text-gray-600 text-xs">
                                {new Date(note.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <p className="text-gray-300 text-sm whitespace-pre-wrap">{note.note}</p>
                          </div>
                          <button onClick={() => handleDeleteNote(note.id)}
                            className="opacity-0 group-hover:opacity-100 text-gray-600 hover:text-red-400 transition-all shrink-0 mt-0.5">
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {formError && <p className="text-red-400 text-sm">{formError}</p>}
            </div>

            {/* Footer */}
            {modalTab !== 'notes' && (
              <div className="flex gap-3 px-6 py-4 border-t border-[#1a1d2e] shrink-0">
                <button onClick={() => setModalOpen(false)} className="flex-1 py-3 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white text-sm font-medium transition-colors">Cancel</button>
                <button onClick={handleSave} disabled={saving} className="flex-1 py-3 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors">
                  {saving ? 'Saving…' : editingId ? 'Save Changes' : 'Add Account'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}