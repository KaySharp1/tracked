'use client'

import { useEffect, useState, useCallback, useMemo } from 'react'
import { createClient } from '@/lib/supabase'
import {
  Plus, Search, X, Bookmark, ExternalLink, Star, Grid, List,
  Trash2, Copy, Check, ChevronDown, Filter, Download, Tag,
  Play, Image as ImageIcon, AlertTriangle, FolderOpen, Info,
} from 'lucide-react'

// ─── Image proxy helper ───────────────────────────────────────────────────────

const PROXY_HOSTS = ['cdninstagram', 'fbcdn.net', 'instagram.com', 'tiktokcdn', 'tiktok.com', 'p16-sign', 'p19-sign', 'p77-sign', 'twimg.com']
function proxyImg(url?: string | null): string {
  if (!url) return ''
  try {
    const host = new URL(url).hostname
    if (PROXY_HOSTS.some(h => host.includes(h))) return `/api/proxy-image?url=${encodeURIComponent(url)}`
  } catch {}
  return url
}

// ─── Types ────────────────────────────────────────────────────────────────────

type Platform = 'instagram' | 'tiktok' | 'reddit' | 'twitter' | 'youtube' | 'threads' | 'other'
type Category = 'Inspiration' | 'Top Performer' | 'Repost' | 'Reference' | 'Archive'

interface VaultItem {
  id: string
  platform: Platform
  content_url: string
  thumbnail_url: string | null
  title: string | null
  description: string | null
  notes: string | null
  tags: string[] | null
  category: Category | null
  performance_rating: number | null
  view_count: number | null
  like_count: number | null
  created_at: string
  model_id: string | null
  account_id: string | null
  model: { id: string; name: string } | null
  account: { id: string; handle: string } | null
}

interface Model   { id: string; name: string }
interface Account {
  id: string; handle: string; platform: string
  content_folder_url: string | null
  content_folder_type: string | null
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PLATFORMS: Platform[] = ['instagram','tiktok','reddit','twitter','youtube','threads','other']
const CATEGORIES: Category[] = ['Inspiration','Top Performer','Repost','Reference','Archive']

const PLATFORM_COLORS: Record<Platform, string> = {
  instagram: 'text-pink-400   bg-pink-500/10   border-pink-500/20',
  tiktok:    'text-cyan-400   bg-cyan-500/10   border-cyan-500/20',
  reddit:    'text-orange-400 bg-orange-500/10 border-orange-500/20',
  twitter:   'text-sky-400    bg-sky-500/10    border-sky-500/20',
  youtube:   'text-red-400    bg-red-500/10    border-red-500/20',
  threads:   'text-gray-300   bg-gray-500/10   border-gray-500/20',
  other:     'text-gray-400   bg-gray-500/10   border-gray-500/20',
}

const CATEGORY_COLORS: Record<Category, string> = {
  Inspiration:    'text-purple-400  bg-purple-500/10  border-purple-500/20',
  'Top Performer':'text-yellow-400  bg-yellow-500/10  border-yellow-500/20',
  Repost:         'text-blue-400    bg-blue-500/10    border-blue-500/20',
  Reference:      'text-green-400   bg-green-500/10   border-green-500/20',
  Archive:        'text-gray-400    bg-gray-500/10    border-gray-500/20',
}

const emptyForm = {
  content_url: '', thumbnail_url: '', title: '', description: '', notes: '',
  tags: '', category: '' as Category | '', platform: 'instagram' as Platform,
  performance_rating: 0, view_count: '', like_count: '',
  model_id: '', account_id: '',
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(n: number | null) {
  if (!n) return '—'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}

function detectPlatform(url: string): Platform {
  if (!url) return 'other'
  if (/instagram\.com/i.test(url))        return 'instagram'
  if (/tiktok\.com/i.test(url))           return 'tiktok'
  if (/reddit\.com/i.test(url))           return 'reddit'
  if (/twitter\.com|x\.com/i.test(url))   return 'twitter'
  if (/youtube\.com|youtu\.be/i.test(url))return 'youtube'
  if (/threads\.net/i.test(url))          return 'threads'
  return 'other'
}

// ─── Download helper ──────────────────────────────────────────────────────────

const CDN_HOSTS = ['cdninstagram', 'fbcdn.net', 'tiktokcdn', 'p16-sign', 'p19-sign', 'p77-sign', 'twimg.com', 'v.redd.it']

function isCdnUrl(url: string): boolean {
  try { return CDN_HOSTS.some(h => new URL(url).hostname.includes(h)) } catch { return false }
}

function DownloadButton({ contentUrl, title }: { contentUrl: string; title: string | null }) {
  const [loading, setLoading] = useState(false)

  async function handleDownload() {
    if (!contentUrl) return
    if (isCdnUrl(contentUrl)) {
      const filename = (title || 'content').replace(/[^a-zA-Z0-9_\- ]/g, '_').slice(0, 60)
      const a = document.createElement('a')
      a.href = `/api/proxy-video?url=${encodeURIComponent(contentUrl)}&filename=${encodeURIComponent(filename)}`
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    } else {
      // For post URLs, open a new tab — browser will handle download if it can
      window.open(contentUrl, '_blank', 'noopener,noreferrer')
    }
    setLoading(false)
  }

  return (
    <button onClick={() => { setLoading(true); void handleDownload() }}
      disabled={loading}
      className="flex items-center gap-2 px-4 py-2 border border-[#1a1d2e] text-gray-400 hover:text-white rounded-xl text-sm transition-colors disabled:opacity-50">
      <Download size={14} />{loading ? 'Opening…' : 'Download'}
    </button>
  )
}

function StarRating({ value, onChange }: { value: number; onChange?: (v: number) => void }) {
  const [hover, setHover] = useState(0)
  return (
    <div className="flex gap-0.5">
      {[1,2,3,4,5].map(n => (
        <button key={n} type="button"
          onClick={() => onChange?.(n === value ? 0 : n)}
          onMouseEnter={() => onChange && setHover(n)}
          onMouseLeave={() => onChange && setHover(0)}
          className={`transition-colors ${onChange ? 'cursor-pointer' : 'cursor-default'} ${n <= (hover || value) ? 'text-yellow-400' : 'text-gray-700'}`}>
          <Star size={14} className={n <= (hover || value) ? 'fill-yellow-400' : ''} />
        </button>
      ))}
    </div>
  )
}

// ─── Thumbnail fetcher ────────────────────────────────────────────────────────

async function fetchOgImage(url: string): Promise<{ title: string; image: string }> {
  try {
    const res = await fetch(`/api/og?url=${encodeURIComponent(url)}`)
    if (!res.ok) return { title: '', image: '' }
    const json = await res.json() as { title?: string; image?: string }
    return { title: json.title || '', image: json.image || '' }
  } catch { return { title: '', image: '' } }
}

// ─── Card ─────────────────────────────────────────────────────────────────────

function VaultCard({ item, selected, onSelect, onClick, onDelete }: {
  item: VaultItem; selected: boolean
  onSelect: () => void; onClick: () => void; onDelete: () => void
}) {
  const pc = PLATFORM_COLORS[item.platform]
  const cc = item.category ? CATEGORY_COLORS[item.category] : null

  return (
    <div className={`group relative bg-[#0f1117] border rounded-xl overflow-hidden cursor-pointer transition-all hover:border-purple-600/30 ${selected ? 'border-purple-600/60' : 'border-[#1a1d2e]'}`}>
      {/* Checkbox */}
      <button onClick={e => { e.stopPropagation(); onSelect() }}
        className={`absolute top-2 left-2 z-10 w-5 h-5 rounded border flex items-center justify-center transition-all ${selected ? 'bg-purple-600 border-purple-600' : 'border-[#2a2d3e] bg-black/40 opacity-0 group-hover:opacity-100'}`}>
        {selected && <Check size={11} className="text-white" />}
      </button>

      {/* Thumbnail */}
      <div className="aspect-video bg-[#0a0c12] relative overflow-hidden" onClick={onClick}>
        {item.thumbnail_url
          ? <img src={proxyImg(item.thumbnail_url)} alt={item.title || ''} className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity" />
          : (
            <div className="w-full h-full flex items-center justify-center">
              {item.platform === 'youtube' ? <Play size={28} className="text-gray-700" /> : <ImageIcon size={28} className="text-gray-700" />}
            </div>
          )
        }
        {/* Platform badge */}
        <span className={`absolute bottom-2 left-2 px-2 py-0.5 rounded-lg border text-xs font-medium capitalize ${pc}`}>
          {item.platform}
        </span>
      </div>

      {/* Content */}
      <div className="p-3" onClick={onClick}>
        <p className="text-white text-sm font-medium line-clamp-2 mb-1.5 leading-snug min-h-[2.5rem]">
          {item.title || <span className="text-gray-600 italic">No title</span>}
        </p>

        <div className="flex items-center justify-between mb-2">
          <StarRating value={item.performance_rating || 0} />
          <div className="flex items-center gap-2 text-gray-600 text-xs">
            {item.view_count ? <span>{fmt(item.view_count)} views</span> : null}
          </div>
        </div>

        {item.category && (
          <span className={`inline-flex text-xs px-2 py-0.5 rounded-lg border font-medium ${cc}`}>
            {item.category}
          </span>
        )}

        {item.tags && item.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {item.tags.slice(0, 3).map(t => (
              <span key={t} className="text-xs text-gray-600 bg-[#1a1d2e] px-1.5 py-0.5 rounded">#{t}</span>
            ))}
            {item.tags.length > 3 && <span className="text-xs text-gray-700">+{item.tags.length - 3}</span>}
          </div>
        )}
      </div>

      {/* Actions on hover */}
      <div className="absolute top-2 right-2 z-10 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <button onClick={e => {
          e.stopPropagation()
          const filename = (item.title || 'content').replace(/[^a-zA-Z0-9_\- ]/g, '_').slice(0, 60)
          if (isCdnUrl(item.content_url)) {
            const a = document.createElement('a')
            a.href = `/api/proxy-video?url=${encodeURIComponent(item.content_url)}&filename=${encodeURIComponent(filename)}`
            a.download = filename
            document.body.appendChild(a); a.click(); document.body.removeChild(a)
          } else {
            window.open(item.content_url, '_blank', 'noopener,noreferrer')
          }
        }}
          className="p-1 rounded-lg bg-black/60 text-gray-300 hover:text-white hover:bg-black/80 transition-colors"
          title="Download">
          <Download size={12} />
        </button>
        <button onClick={e => { e.stopPropagation(); onDelete() }}
          className="p-1 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors"
          title="Delete">
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  )
}

// ─── Detail Modal ─────────────────────────────────────────────────────────────

function DetailModal({ item, onClose, onDelete }: { item: VaultItem; onClose: () => void; onDelete: () => void }) {
  const pc = PLATFORM_COLORS[item.platform]
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(item.content_url)
    setCopied(true); setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden">
        {/* Thumbnail */}
        {item.thumbnail_url && (
          <div className="w-full aspect-video bg-[#0a0c12]">
            <img src={proxyImg(item.thumbnail_url)} alt={item.title || ''} className="w-full h-full object-cover" />
          </div>
        )}
        <div className="p-6">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex-1 min-w-0">
              <h2 className="text-white font-bold text-lg leading-snug mb-1">{item.title || 'Untitled'}</h2>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`px-2 py-0.5 rounded-lg border text-xs font-medium capitalize ${pc}`}>{item.platform}</span>
                {item.category && <span className={`px-2 py-0.5 rounded-lg border text-xs font-medium ${CATEGORY_COLORS[item.category]}`}>{item.category}</span>}
                <StarRating value={item.performance_rating || 0} />
              </div>
            </div>
            <button onClick={onClose} className="text-gray-500 hover:text-gray-300 transition-colors shrink-0"><X size={18} /></button>
          </div>

          {(item.view_count || item.like_count) && (
            <div className="flex gap-4 mb-4 text-sm">
              {item.view_count ? <span className="text-gray-400">{fmt(item.view_count)} <span className="text-gray-600">views</span></span> : null}
              {item.like_count ? <span className="text-gray-400">{fmt(item.like_count)} <span className="text-gray-600">likes</span></span> : null}
            </div>
          )}

          {item.description && <p className="text-gray-400 text-sm mb-3 leading-relaxed">{item.description}</p>}
          {item.notes && (
            <div className="bg-[#0a0c12] border border-[#1a1d2e] rounded-xl p-3 mb-3">
              <p className="text-xs text-gray-500 mb-1 font-semibold uppercase tracking-wider">Notes</p>
              <p className="text-gray-300 text-sm">{item.notes}</p>
            </div>
          )}
          {item.tags && item.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-4">
              {item.tags.map(t => <span key={t} className="text-xs text-gray-400 bg-[#1a1d2e] border border-[#2a2d3e] px-2 py-0.5 rounded-lg">#{t}</span>)}
            </div>
          )}

          <div className="flex items-center gap-2 mt-4 flex-wrap">
            <a href={item.content_url} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors">
              <ExternalLink size={14} />Open Original
            </a>
            <button onClick={copy}
              className="flex items-center gap-2 px-4 py-2 border border-[#1a1d2e] text-gray-400 hover:text-white rounded-xl text-sm transition-colors">
              {copied ? <><Check size={14} className="text-green-400" />Copied!</> : <><Copy size={14} />Copy URL</>}
            </button>
            <DownloadButton contentUrl={item.content_url} title={item.title} />
            <button onClick={onDelete}
              className="ml-auto flex items-center gap-2 px-4 py-2 bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 rounded-xl text-sm transition-colors">
              <Trash2 size={14} />Delete
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function VaultPage() {
  const [agencyId, setAgencyId]   = useState<string | null>(null)
  const [myId, setMyId]           = useState<string | null>(null)
  const [items, setItems]         = useState<VaultItem[]>([])
  const [models, setModels]       = useState<Model[]>([])
  const [accounts, setAccounts]   = useState<Account[]>([])
  const [loading, setLoading]     = useState(true)
  const [viewMode, setViewMode]   = useState<'grid' | 'list'>('grid')
  const [search, setSearch]       = useState('')
  const [filterPlatform, setFilterPlatform] = useState('all')
  const [filterModel, setFilterModel]       = useState('all')
  const [filterCategory, setFilterCategory] = useState('all')
  const [filterRating, setFilterRating]     = useState('all')
  const [sortBy, setSortBy]                 = useState<'date' | 'rating' | 'views'>('date')
  const [selected, setSelected]   = useState<Set<string>>(new Set())
  const [detailItem, setDetailItem] = useState<VaultItem | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm]           = useState({ ...emptyForm })
  const [saving, setSaving]       = useState(false)
  const [formError, setFormError] = useState('')
  const [fetchingOg, setFetchingOg] = useState(false)
  const [exportMsg, setExportMsg] = useState('')

  // Load data
  const load = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    setMyId(user.id)
    const { data: prof } = await supabase.from('profiles').select('agency_id').eq('id', user.id).single()
    if (!prof?.agency_id) { setLoading(false); return }
    setAgencyId(prof.agency_id)

    const [vaultRes, modelsRes, accountsRes] = await Promise.all([
      supabase.from('content_vault')
        .select('*, model:model_id(id,name), account:account_id(id,handle)')
        .eq('agency_id', prof.agency_id)
        .order('created_at', { ascending: false }),
      supabase.from('models').select('id, name').eq('agency_id', prof.agency_id).order('name'),
      supabase.from('social_accounts').select('id, handle, platform, content_folder_url, content_folder_type').eq('agency_id', prof.agency_id).order('handle'),
    ])
    setItems((vaultRes.data || []) as VaultItem[])
    setModels((modelsRes.data || []) as Model[])
    setAccounts((accountsRes.data || []) as Account[])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  // URL changed → auto-detect platform + fetch OG
  const handleUrlChange = async (url: string) => {
    setForm(f => ({ ...f, content_url: url }))
    if (!url.startsWith('http')) return
    const detected = detectPlatform(url)
    setForm(f => ({ ...f, platform: detected }))
    setFetchingOg(true)
    const og = await fetchOgImage(url)
    setFetchingOg(false)
    setForm(f => ({
      ...f,
      title: f.title || og.title,
      thumbnail_url: f.thumbnail_url || og.image,
    }))
  }

  const handleSave = async () => {
    if (!form.content_url.trim()) { setFormError('URL is required.'); return }
    if (!agencyId || !myId) { setFormError('Session expired — please refresh the page.'); setSaving(false); return }
    setSaving(true); setFormError('')
    const supabase = createClient()
    const tags = form.tags ? form.tags.split(',').map(t => t.trim()).filter(Boolean) : []
    const { error } = await supabase.from('content_vault').insert({
      agency_id:          agencyId,
      model_id:           form.model_id || null,
      account_id:         form.account_id || null,
      platform:           form.platform,
      content_url:        form.content_url.trim(),
      thumbnail_url:      form.thumbnail_url || null,
      title:              form.title || null,
      description:        form.description || null,
      notes:              form.notes || null,
      tags:               tags.length > 0 ? tags : null,
      category:           form.category || null,
      performance_rating: form.performance_rating || null,
      view_count:         form.view_count ? parseInt(form.view_count.replace(/\D/g,'')) || null : null,
      like_count:         form.like_count ? parseInt(form.like_count.replace(/\D/g,'')) || null : null,
      saved_by:           myId,
    })
    if (error) { setFormError(error.message); setSaving(false); return }
    setSaving(false)
    setModalOpen(false)
    setForm({ ...emptyForm })
    load()
  }

  const handleDelete = async (id: string) => {
    const supabase = createClient()
    await supabase.from('content_vault').delete().eq('id', id)
    setItems(prev => prev.filter(i => i.id !== id))
    if (detailItem?.id === id) setDetailItem(null)
  }

  const handleBulkDelete = async () => {
    const supabase = createClient()
    await supabase.from('content_vault').delete().in('id', [...selected])
    setItems(prev => prev.filter(i => !selected.has(i.id)))
    setSelected(new Set())
  }

  const toggleSelect = (id: string) => {
    setSelected(prev => {
      const n = new Set(prev)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  }

  const exportCsv = () => {
    const cols = ['id','platform','title','content_url','category','performance_rating','view_count','like_count','tags','notes','created_at']
    const rows = filtered.map(i => cols.map(c => {
      const v = i[c as keyof VaultItem]
      if (Array.isArray(v)) return `"${v.join(', ')}"`
      return `"${String(v ?? '').replace(/"/g, '""')}"`
    }).join(','))
    const csv = [cols.join(','), ...rows].join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    a.download = `content_vault_${new Date().toISOString().slice(0,10)}.csv`
    a.click()
    setExportMsg('Exported!'); setTimeout(() => setExportMsg(''), 2000)
  }

  // Filter + sort
  const filtered = useMemo(() => {
    let out = items
    if (filterPlatform !== 'all') out = out.filter(i => i.platform === filterPlatform)
    if (filterModel    !== 'all') out = out.filter(i => i.model_id === filterModel)
    if (filterCategory !== 'all') out = out.filter(i => i.category === filterCategory)
    if (filterRating   !== 'all') out = out.filter(i => (i.performance_rating || 0) >= parseInt(filterRating))
    if (search) {
      const q = search.toLowerCase()
      out = out.filter(i =>
        (i.title || '').toLowerCase().includes(q) ||
        (i.notes || '').toLowerCase().includes(q) ||
        (i.description || '').toLowerCase().includes(q) ||
        (i.tags || []).some(t => t.toLowerCase().includes(q))
      )
    }
    return [...out].sort((a, b) => {
      if (sortBy === 'rating') return (b.performance_rating || 0) - (a.performance_rating || 0)
      if (sortBy === 'views')  return (b.view_count || 0) - (a.view_count || 0)
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    })
  }, [items, filterPlatform, filterModel, filterCategory, filterRating, search, sortBy])

  const ic = 'w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600'
  const sel = `${ic} appearance-none`

  return (
    <>
      <main className="p-6">

        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 flex items-center justify-center">
              <Bookmark size={18} className="text-purple-400" />
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-bold text-white">Content Vault</h1>
              <p className="text-gray-500 text-sm mt-0.5">Save and organize great content from any platform</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {selected.size > 0 && (
              <button onClick={handleBulkDelete}
                className="flex items-center gap-2 px-3 py-2 bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 rounded-xl text-sm transition-colors">
                <Trash2 size={13} />Delete {selected.size}
              </button>
            )}
            <button onClick={exportCsv}
              className="flex items-center gap-2 px-3 py-2 bg-[#0f1117] border border-[#1a1d2e] text-gray-400 hover:text-white rounded-xl text-sm transition-colors">
              <Download size={13} />{exportMsg || 'Export CSV'}
            </button>
            <div className="flex border border-[#1a1d2e] rounded-xl overflow-hidden">
              {(['grid','list'] as const).map(m => (
                <button key={m} onClick={() => setViewMode(m)}
                  className={`p-2 transition-colors ${viewMode === m ? 'bg-purple-600 text-white' : 'bg-[#0f1117] text-gray-500 hover:text-gray-300'}`}>
                  {m === 'grid' ? <Grid size={14} /> : <List size={14} />}
                </button>
              ))}
            </div>
            <button onClick={() => setModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors">
              <Plus size={15} />Add Content
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap gap-3 mb-5">
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search…"
              className="pl-8 pr-4 py-2 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600 w-52" />
          </div>
          {[
            { label: 'Platform', value: filterPlatform, set: setFilterPlatform, options: [['all','All Platforms'], ...PLATFORMS.map(p => [p, p.charAt(0).toUpperCase()+p.slice(1)] as [string,string])] },
            { label: 'Category', value: filterCategory, set: setFilterCategory, options: [['all','All Categories'], ...CATEGORIES.map(c => [c,c] as [string,string])] },
            { label: 'Rating',   value: filterRating,   set: setFilterRating,   options: [['all','Any Rating'], ['3','3+ stars'], ['4','4+ stars'], ['5','5 stars']] },
          ].map(f => (
            <div key={f.label} className="relative">
              <select value={f.value} onChange={e => f.set(e.target.value)}
                className="pl-3 pr-8 py-2 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600 appearance-none">
                {f.options.map(([v,l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <ChevronDown size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
            </div>
          ))}
          <div className="relative">
            <select value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)}
              className="pl-3 pr-8 py-2 bg-[#0f1117] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600 appearance-none">
              <option value="date">Sort: Date</option>
              <option value="rating">Sort: Rating</option>
              <option value="views">Sort: Views</option>
            </select>
            <ChevronDown size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
          </div>
          <span className="ml-auto self-center text-gray-600 text-sm">{filtered.length} items</span>
        </div>

        {/* Account Folders */}
        {accounts.some(a => a.content_folder_url) ? (
          <div className="mb-5">
            <div className="flex items-center gap-2 mb-3">
              <FolderOpen size={14} className="text-yellow-400" />
              <h2 className="text-white font-semibold text-sm">Account Folders</h2>
              <span className="text-gray-600 text-xs">{accounts.filter(a => a.content_folder_url).length} linked</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
              {accounts.filter(a => a.content_folder_url).map(a => (
                <div key={a.id} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-3 flex items-center gap-3">
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border capitalize shrink-0 ${PLATFORM_COLORS[a.platform as keyof typeof PLATFORM_COLORS] || 'text-gray-400 bg-gray-500/10 border-gray-500/20'}`}>
                    {a.platform}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-white text-xs font-medium truncate">{a.handle}</p>
                    {a.content_folder_type && <p className="text-gray-600 text-[10px] truncate">{a.content_folder_type}</p>}
                  </div>
                  <a href={a.content_folder_url!} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-yellow-500/10 border border-yellow-500/20 text-yellow-400 hover:bg-yellow-500/20 text-xs font-medium transition-colors shrink-0">
                    <FolderOpen size={11} />Open
                  </a>
                </div>
              ))}
            </div>
          </div>
        ) : !loading && (
          <div className="mb-5 flex items-start gap-3 px-4 py-3 bg-[#0f1117] border border-[#1a1d2e] rounded-xl">
            <Info size={14} className="text-gray-600 mt-0.5 shrink-0" />
            <p className="text-gray-600 text-xs leading-relaxed">
              <span className="text-gray-400 font-medium">No content folders linked yet.</span>{' '}
              Add folder links in the <a href="/accounts" className="text-purple-400 hover:text-purple-300">Accounts page</a> to quickly access content here.
            </p>
          </div>
        )}

        {/* Workflow tooltip */}
        <div className="mb-5 flex items-start gap-3 px-4 py-3 bg-purple-500/5 border border-purple-500/15 rounded-xl">
          <Info size={13} className="text-purple-400 mt-0.5 shrink-0" />
          <p className="text-gray-500 text-xs leading-relaxed">
            Connect your content folders (Google Drive, Dropbox etc) to each account in the Accounts page.
            Then use those folders to find and save your best performing content here in the Content Vault.
          </p>
        </div>

        {/* Grid / List */}
        {loading ? (
          <div className={`grid gap-4 ${viewMode === 'grid' ? 'grid-cols-4' : 'grid-cols-1'}`}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className={`bg-[#0f1117] border border-[#1a1d2e] rounded-xl animate-pulse ${viewMode === 'grid' ? 'aspect-[3/4]' : 'h-20'}`} />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="w-16 h-16 rounded-2xl bg-purple-500/10 flex items-center justify-center mb-4">
              <Bookmark size={28} className="text-purple-400" />
            </div>
            <h2 className="text-white font-semibold text-lg mb-2">
              {items.length === 0 ? 'Your Content Vault is empty' : 'No results'}
            </h2>
            <p className="text-gray-500 text-sm mb-6">
              {items.length === 0 ? 'Save content from any platform to track inspiration and top performers.' : 'Try adjusting your filters.'}
            </p>
            {items.length === 0 && (
              <button onClick={() => setModalOpen(true)}
                className="flex items-center gap-2 px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl text-sm transition-colors">
                <Plus size={15} />Add Your First Content
              </button>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
            {filtered.map(item => (
              <VaultCard key={item.id} item={item}
                selected={selected.has(item.id)}
                onSelect={() => toggleSelect(item.id)}
                onClick={() => setDetailItem(item)}
                onDelete={() => handleDelete(item.id)}
              />
            ))}
          </div>
        ) : (
          /* List view */
          <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="border-b border-[#1a1d2e]">
                {['','Thumbnail','Title','Platform','Category','Rating','Views','Date',''].map((h,i) => (
                  <th key={i} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">{h}</th>
                ))}
              </tr></thead>
              <tbody className="divide-y divide-[#1a1d2e]">
                {filtered.map(item => (
                  <tr key={item.id} className="hover:bg-white/[0.02] cursor-pointer transition-colors" onClick={() => setDetailItem(item)}>
                    <td className="px-3 py-2.5">
                      <input type="checkbox" checked={selected.has(item.id)}
                        onChange={e => { e.stopPropagation(); toggleSelect(item.id) }}
                        className="rounded accent-purple-600" onClick={e => e.stopPropagation()} />
                    </td>
                    <td className="px-3 py-2.5">
                      {item.thumbnail_url
                        ? <img src={proxyImg(item.thumbnail_url)} alt="" className="w-14 h-10 object-cover rounded-lg bg-[#0a0c12]" />
                        : <div className="w-14 h-10 rounded-lg bg-[#0a0c12] flex items-center justify-center"><ImageIcon size={14} className="text-gray-700" /></div>
                      }
                    </td>
                    <td className="px-3 py-2.5 text-white max-w-[220px] truncate">{item.title || <span className="text-gray-600 italic">No title</span>}</td>
                    <td className="px-3 py-2.5">
                      <span className={`px-2 py-0.5 rounded-lg border text-xs capitalize ${PLATFORM_COLORS[item.platform]}`}>{item.platform}</span>
                    </td>
                    <td className="px-3 py-2.5 text-gray-400 text-xs">{item.category || '—'}</td>
                    <td className="px-3 py-2.5"><StarRating value={item.performance_rating || 0} /></td>
                    <td className="px-3 py-2.5 text-gray-400 text-xs">{fmt(item.view_count)}</td>
                    <td className="px-3 py-2.5 text-gray-500 text-xs">{new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</td>
                    <td className="px-3 py-2.5">
                      <button onClick={e => { e.stopPropagation(); handleDelete(item.id) }}
                        className="p-1.5 rounded-lg text-gray-600 hover:text-red-400 hover:bg-red-500/10 transition-colors">
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        )}
      </main>

      {/* Add Content Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setModalOpen(false)} />
          <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-2xl w-full max-w-lg shadow-2xl overflow-y-auto max-h-[90vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1a1d2e]">
              <h2 className="text-white font-bold text-lg">Add Content</h2>
              <button onClick={() => setModalOpen(false)} className="text-gray-500 hover:text-gray-300"><X size={18} /></button>
            </div>
            <div className="p-6 space-y-4">
              {/* URL */}
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block">Content URL *</label>
                <div className="relative">
                  <input value={form.content_url}
                    onChange={e => handleUrlChange(e.target.value)}
                    placeholder="https://www.instagram.com/p/…"
                    className={ic} />
                  {fetchingOg && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2">
                      <span className="w-4 h-4 border-2 border-purple-600 border-t-transparent rounded-full animate-spin block" />
                    </span>
                  )}
                </div>
              </div>

              {/* Thumbnail preview */}
              {form.thumbnail_url && (
                <div className="relative w-full aspect-video bg-[#0a0c12] rounded-xl overflow-hidden">
                  <img src={proxyImg(form.thumbnail_url)} alt="" className="w-full h-full object-cover" />
                  <button onClick={() => setForm(f => ({ ...f, thumbnail_url: '' }))}
                    className="absolute top-2 right-2 bg-black/50 rounded-lg p-1 text-white hover:bg-black/70">
                    <X size={12} />
                  </button>
                </div>
              )}

              {/* Platform + Category */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Platform</label>
                  <div className="relative">
                    <select value={form.platform} onChange={e => setForm(f => ({ ...f, platform: e.target.value as Platform }))} className={sel}>
                      {PLATFORMS.map(p => <option key={p} value={p}>{p.charAt(0).toUpperCase()+p.slice(1)}</option>)}
                    </select>
                    <ChevronDown size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Category</label>
                  <div className="relative">
                    <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value as Category | '' }))} className={sel}>
                      <option value="">None</option>
                      {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <ChevronDown size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
                  </div>
                </div>
              </div>

              {/* Title */}
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block">Title</label>
                <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Auto-filled from URL…" className={ic} />
              </div>

              {/* Model + Account */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Model</label>
                  <div className="relative">
                    <select value={form.model_id} onChange={e => setForm(f => ({ ...f, model_id: e.target.value }))} className={sel}>
                      <option value="">None</option>
                      {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                    <ChevronDown size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Account</label>
                  <div className="relative">
                    <select value={form.account_id} onChange={e => setForm(f => ({ ...f, account_id: e.target.value }))} className={sel}>
                      <option value="">None</option>
                      {accounts.map(a => <option key={a.id} value={a.id}>{a.handle} ({a.platform})</option>)}
                    </select>
                    <ChevronDown size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
                  </div>
                </div>
              </div>

              {/* Content folder shortcut */}
              {form.account_id && (() => {
                const selAcc = accounts.find(a => a.id === form.account_id)
                if (!selAcc?.content_folder_url) return null
                return (
                  <a href={selAcc.content_folder_url} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-2 px-3 py-2 bg-yellow-500/10 border border-yellow-500/20 rounded-xl text-yellow-400 text-sm hover:bg-yellow-500/15 transition-colors">
                    <FolderOpen size={14} />
                    Open {selAcc.handle} Content Folder
                    {selAcc.content_folder_type && <span className="text-yellow-600 text-xs ml-1">({selAcc.content_folder_type})</span>}
                    <ExternalLink size={11} className="ml-auto opacity-60" />
                  </a>
                )
              })()}

              {/* Stats */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">View Count</label>
                  <input value={form.view_count} onChange={e => setForm(f => ({ ...f, view_count: e.target.value }))} placeholder="e.g. 1200000" className={ic} />
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Like Count</label>
                  <input value={form.like_count} onChange={e => setForm(f => ({ ...f, like_count: e.target.value }))} placeholder="e.g. 84000" className={ic} />
                </div>
              </div>

              {/* Rating */}
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block">Performance Rating</label>
                <StarRating value={form.performance_rating}
                  onChange={v => setForm(f => ({ ...f, performance_rating: v }))} />
              </div>

              {/* Tags */}
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block flex items-center gap-1"><Tag size={11} />Tags (comma separated)</label>
                <input value={form.tags} onChange={e => setForm(f => ({ ...f, tags: e.target.value }))} placeholder="viral, trending, collab" className={ic} />
              </div>

              {/* Notes */}
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block">Notes</label>
                <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={3}
                  placeholder="Why you saved this, ideas to replicate…"
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600 resize-none" />
              </div>

              {formError && (
                <div className="flex items-center gap-2 text-red-400 text-sm">
                  <AlertTriangle size={13} />{formError}
                </div>
              )}

              <div className="flex gap-3 pt-1">
                <button onClick={() => setModalOpen(false)}
                  className="flex-1 py-2.5 border border-[#1a1d2e] text-gray-500 hover:text-gray-300 rounded-xl text-sm transition-colors">
                  Cancel
                </button>
                <button onClick={handleSave} disabled={saving}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white font-semibold rounded-xl text-sm transition-colors">
                  {saving ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Saving…</> : <><Bookmark size={14} />Save to Vault</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailItem && (
        <DetailModal item={detailItem} onClose={() => setDetailItem(null)} onDelete={() => handleDelete(detailItem.id)} />
      )}
    </>
  )
}