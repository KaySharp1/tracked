'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { Plus, Edit3, Trash2, X, Star, ExternalLink, Users, DollarSign } from 'lucide-react'

interface TalentAgency {
  id: string
  name: string
}

interface Model {
  id: string
  name: string
  photo_url: string | null
  onlyfans_url: string | null
  fansly_url: string | null
  split_percentage: number
  agency_percentage: number
  status: 'active' | 'inactive' | 'paused'
  notes: string | null
  created_at: string
  talent_agency_id: string | null
  talent_agency?: TalentAgency | null
  // aggregated
  account_count?: number
  total_followers?: number
  revenue_this_month?: number
}

const statusMap = {
  active:   'bg-green-500/10 text-green-400 border border-green-500/20',
  inactive: 'bg-gray-500/10 text-gray-400 border border-gray-500/20',
  paused:   'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20',
}

const emptyForm = {
  name: '', photo_url: '', onlyfans_url: '', fansly_url: '',
  split_percentage: '70', agency_percentage: '30',
  status: 'active' as 'active' | 'inactive' | 'paused',
  notes: '',
  talent_agency_id: '',
}

function initials(name: string) {
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || '?'
}

function fmt(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}

export default function ModelsPage() {
  const router = useRouter()
  const [loading, setLoading]   = useState(true)
  const [agencyId, setAgencyId] = useState<string | null>(null)
  const [models, setModels]     = useState<Model[]>([])
  const [talentAgencies, setTalentAgencies] = useState<TalentAgency[]>([])
  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm]           = useState({ ...emptyForm })
  const [saving, setSaving]       = useState(false)
  const [formError, setFormError] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)
  const [newAgencyName, setNewAgencyName] = useState('')
  const [addingAgency, setAddingAgency] = useState(false)

  const load = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { router.push('/login'); return }

    const { data: profile } = await supabase.from('profiles').select('agency_id').eq('id', user.id).single()
    if (!profile?.agency_id) { setLoading(false); return }
    const aid = profile.agency_id
    setAgencyId(aid)

    const now   = new Date()
    const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()

    const [{ data: mods }, { data: accs }, { data: rev }, { data: tas }] = await Promise.all([
      supabase.from('models').select('*, talent_agency:talent_agency_id(id, name)').eq('agency_id', aid).order('created_at', { ascending: false }),
      supabase.from('social_accounts').select('model_id, followers').eq('agency_id', aid).not('model_id', 'is', null),
      supabase.from('revenue').select('model_id, agency_cut').eq('agency_id', aid).gte('created_at', start),
      supabase.from('talent_agencies').select('id, name').eq('agency_id', aid).order('name'),
    ])
    setTalentAgencies((tas as TalentAgency[]) || [])

    // Aggregate per model
    const accMap: Record<string, { count: number; followers: number }> = {}
    for (const a of accs || []) {
      if (!a.model_id) continue
      if (!accMap[a.model_id]) accMap[a.model_id] = { count: 0, followers: 0 }
      accMap[a.model_id].count++
      const f = parseInt(String(a.followers).replace(/[^0-9]/g, '')) || 0
      accMap[a.model_id].followers += f
    }
    const revMap: Record<string, number> = {}
    for (const r of rev || []) {
      if (!r.model_id) continue
      revMap[r.model_id] = (revMap[r.model_id] || 0) + (r.agency_cut || 0)
    }

    setModels((mods || []).map(m => ({
      ...m,
      account_count: accMap[m.id]?.count || 0,
      total_followers: accMap[m.id]?.followers || 0,
      revenue_this_month: revMap[m.id] || 0,
    })))
    setLoading(false)
  }, [router])

  useEffect(() => { load() }, [load])

  const openAdd = () => {
    setEditingId(null); setForm({ ...emptyForm }); setFormError(''); setModalOpen(true)
  }
  const openEdit = (m: Model) => {
    setEditingId(m.id)
    setForm({
      name: m.name, photo_url: m.photo_url || '', onlyfans_url: m.onlyfans_url || '',
      fansly_url: m.fansly_url || '', split_percentage: String(m.split_percentage),
      agency_percentage: String(m.agency_percentage), status: m.status, notes: m.notes || '',
      talent_agency_id: m.talent_agency_id || '',
    })
    setFormError(''); setModalOpen(true)
  }

  const handleSave = async () => {
    if (!form.name.trim()) { setFormError('Name is required.'); return }
    if (!agencyId) return
    setSaving(true); setFormError('')
    const supabase = createClient()
    const payload = {
      name: form.name.trim(),
      photo_url: form.photo_url || null,
      onlyfans_url: form.onlyfans_url || null,
      fansly_url: form.fansly_url || null,
      split_percentage: parseFloat(form.split_percentage) || 70,
      agency_percentage: parseFloat(form.agency_percentage) || 30,
      status: form.status,
      notes: form.notes || null,
      agency_id: agencyId,
      talent_agency_id: form.talent_agency_id || null,
    }
    if (editingId) {
      const { error } = await supabase.from('models').update(payload).eq('id', editingId)
      if (error) { setFormError(error.message); setSaving(false); return }
    } else {
      const { error } = await supabase.from('models').insert(payload)
      if (error) { setFormError(error.message); setSaving(false); return }
    }
    setSaving(false); setModalOpen(false)
    await load()
  }

  const handleDelete = async (id: string) => {
    const supabase = createClient()
    await supabase.from('models').delete().eq('id', id)
    setModels(prev => prev.filter(m => m.id !== id))
    setDeleteConfirm(null)
  }

  const handleAddAgency = async () => {
    if (!newAgencyName.trim() || !agencyId) return
    setAddingAgency(true)
    const supabase = createClient()
    const { data } = await supabase.from('talent_agencies').insert({ name: newAgencyName.trim(), agency_id: agencyId }).select('id, name').single()
    if (data) setTalentAgencies(prev => [...prev, data as TalentAgency].sort((a, b) => a.name.localeCompare(b.name)))
    setNewAgencyName('')
    setAddingAgency(false)
  }

  const handleDeleteAgency = async (id: string) => {
    const supabase = createClient()
    await supabase.from('talent_agencies').delete().eq('id', id)
    setTalentAgencies(prev => prev.filter(ta => ta.id !== id))
    setModels(prev => prev.map(m => m.talent_agency_id === id ? { ...m, talent_agency_id: null, talent_agency: null } : m))
  }

  const ic = 'w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600'

  return (
    <>
      <main className="p-4 md:p-6 space-y-5">

        {/* Header */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-xl md:text-xl md:text-2xl font-bold text-white">Models</h1>
            <p className="text-gray-500 text-sm mt-0.5">{models.length} model{models.length !== 1 ? 's' : ''} managed</p>
          </div>
          <button onClick={openAdd}
            className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-xl transition-colors">
            <Plus size={16} /> Add Model
          </button>
        </div>

        {/* Talent Agencies */}
        <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-3">Talent Agencies</p>
          <div className="flex flex-wrap items-center gap-2">
            {talentAgencies.map(ta => (
              <div key={ta.id} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-medium">
                {ta.name}
                <button onClick={() => handleDeleteAgency(ta.id)}
                  className="text-indigo-500 hover:text-red-400 transition-colors ml-0.5">
                  <X size={11} />
                </button>
              </div>
            ))}
            {talentAgencies.length === 0 && (
              <span className="text-gray-600 text-xs">No agencies yet — add one to group models.</span>
            )}
            <div className="flex items-center gap-2 ml-auto">
              <input
                value={newAgencyName}
                onChange={e => setNewAgencyName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAddAgency()}
                placeholder="Agency name…"
                className="px-3 py-1.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-xs text-white placeholder-gray-600 focus:outline-none focus:border-indigo-600 w-40"
              />
              <button onClick={handleAddAgency} disabled={addingAgency || !newAgencyName.trim()}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold rounded-xl transition-colors">
                <Plus size={12} /> Add Agency
              </button>
            </div>
          </div>
        </div>

        {/* Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {[1,2,3,4].map(i => (
              <div key={i} className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-5 animate-pulse">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-14 h-14 rounded-full bg-white/5" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-white/5 rounded w-3/4" />
                    <div className="h-3 bg-white/5 rounded w-1/2" />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="h-3 bg-white/5 rounded" />
                  <div className="h-3 bg-white/5 rounded w-2/3" />
                </div>
              </div>
            ))}
          </div>
        ) : models.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="w-16 h-16 rounded-2xl bg-purple-500/10 flex items-center justify-center mb-4">
              <Star size={28} className="text-purple-400" />
            </div>
            <p className="text-white font-semibold text-lg">No models yet</p>
            <p className="text-gray-500 text-sm mt-1 mb-5">Add your first model to start tracking revenue and accounts</p>
            <button onClick={openAdd}
              className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-xl transition-colors">
              <Plus size={16} /> Add Model
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {models.map(m => (
              <div key={m.id}
                onClick={() => router.push(`/models/${m.id}`)}
                className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl p-5 hover:border-purple-600/40 hover:bg-[#111320] transition-all cursor-pointer group relative">

                {/* Action buttons */}
                <div className="absolute top-3 right-3 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10"
                  onClick={e => e.stopPropagation()}>
                  <button onClick={() => openEdit(m)}
                    className="p-1.5 rounded-lg text-gray-500 hover:text-purple-400 hover:bg-purple-500/10 transition-colors">
                    <Edit3 size={13} />
                  </button>
                  <button onClick={() => setDeleteConfirm(m.id)}
                    className="p-1.5 rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors">
                    <Trash2 size={13} />
                  </button>
                </div>

                {/* Avatar + name */}
                <div className="flex items-center gap-3 mb-4">
                  {m.photo_url ? (
                    <img src={m.photo_url} alt={m.name}
                      className="w-14 h-14 rounded-full object-cover border-2 border-[#1a1d2e]" />
                  ) : (
                    <div className="w-14 h-14 rounded-full bg-purple-700/20 text-purple-400 flex items-center justify-center text-lg font-bold shrink-0">
                      {initials(m.name)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-white font-bold truncate">{m.name}</p>
                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${statusMap[m.status]}`}>
                        {m.status}
                      </span>
                      {m.talent_agency && (
                        <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 truncate max-w-[120px]">
                          {m.talent_agency.name}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Stats */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-500 flex items-center gap-1.5"><Users size={12} /> Accounts</span>
                    <span className="text-white font-semibold">{m.account_count}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-500">Followers</span>
                    <span className="text-white font-semibold">{m.total_followers ? fmt(m.total_followers) : '—'}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-500 flex items-center gap-1.5"><DollarSign size={12} /> Agency this month</span>
                    <span className="text-green-400 font-semibold">
                      {m.revenue_this_month ? `$${m.revenue_this_month.toFixed(0)}` : '—'}
                    </span>
                  </div>
                </div>

                {/* Split badge */}
                <div className="mt-4 pt-3 border-t border-[#1a1d2e] flex items-center justify-between">
                  <span className="text-gray-600 text-xs">Revenue split</span>
                  <span className="text-xs font-semibold text-purple-400">
                    {m.split_percentage}% model · {m.agency_percentage}% agency
                  </span>
                </div>

                {/* Links */}
                {(m.onlyfans_url || m.fansly_url) && (
                  <div className="mt-3 flex items-center gap-2" onClick={e => e.stopPropagation()}>
                    {m.onlyfans_url && (
                      <a href={m.onlyfans_url} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 transition-colors">
                        <ExternalLink size={10} /> OF
                      </a>
                    )}
                    {m.fansly_url && (
                      <a href={m.fansly_url} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-1 text-xs text-purple-400 hover:text-purple-300 transition-colors">
                        <ExternalLink size={10} /> Fansly
                      </a>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setModalOpen(false)} />
          <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-2xl w-full max-w-lg shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1a1d2e] shrink-0">
              <h2 className="text-lg font-bold text-white">{editingId ? 'Edit Model' : 'Add Model'}</h2>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-white/5"><X size={18} /></button>
            </div>
            <div className="overflow-y-auto flex-1 p-6 space-y-4">
              <div>
                <label className="text-xs text-gray-400 mb-1.5 block">Model Name *</label>
                <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Sophie Rose" className={ic} />
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1.5 block">Photo URL <span className="text-gray-600 text-[10px]">optional</span></label>
                <input value={form.photo_url} onChange={e => setForm(f => ({ ...f, photo_url: e.target.value }))}
                  placeholder="https://..." className={ic} />
                {form.photo_url && (
                  <img src={form.photo_url} alt="preview"
                    className="mt-2 w-14 h-14 rounded-full object-cover border border-[#1a1d2e]"
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
                )}
              </div>
              <div className="grid grid-cols-2 gap-4">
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
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-400 mb-1.5 block">Model gets (%) <span className="text-red-400">*</span></label>
                  <input type="number" min="0" max="100" value={form.split_percentage}
                    onChange={e => {
                      const v = e.target.value
                      setForm(f => ({ ...f, split_percentage: v, agency_percentage: String(100 - (parseFloat(v) || 0)) }))
                    }}
                    className={ic} />
                </div>
                <div>
                  <label className="text-xs text-gray-400 mb-1.5 block">Agency gets (%) <span className="text-red-400">*</span></label>
                  <input type="number" min="0" max="100" value={form.agency_percentage}
                    onChange={e => {
                      const v = e.target.value
                      setForm(f => ({ ...f, agency_percentage: v, split_percentage: String(100 - (parseFloat(v) || 0)) }))
                    }}
                    className={ic} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-400 mb-1.5 block">Status <span className="text-red-400">*</span></label>
                  <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as 'active' | 'inactive' | 'paused' }))} className={ic}>
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-400 mb-1.5 block">Talent Agency <span className="text-gray-600">(optional)</span></label>
                  <select value={form.talent_agency_id} onChange={e => setForm(f => ({ ...f, talent_agency_id: e.target.value }))} className={ic}>
                    <option value="">None</option>
                    {talentAgencies.map(ta => (
                      <option key={ta.id} value={ta.id}>{ta.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1.5 block">Notes <span className="text-gray-600 text-[10px]">optional</span></label>
                <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  rows={3} placeholder="Internal notes about this model..."
                  className="w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white placeholder-gray-600 focus:outline-none focus:border-purple-600 resize-none" />
              </div>
              {formError && <p className="text-red-400 text-sm">{formError}</p>}
            </div>
            <div className="flex gap-3 px-6 py-4 border-t border-[#1a1d2e] shrink-0">
              <button onClick={() => setModalOpen(false)}
                className="flex-1 py-3 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white text-sm font-medium transition-colors">Cancel</button>
              <button onClick={handleSave} disabled={saving}
                className="flex-1 py-3 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors">
                {saving ? 'Saving…' : editingId ? 'Save Changes' : 'Add Model'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirm */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setDeleteConfirm(null)} />
          <div className="relative bg-[#0f1117] border border-[#1a1d2e] rounded-2xl w-full max-w-sm p-6 shadow-2xl">
            <h3 className="text-white font-bold text-lg mb-2">Delete Model?</h3>
            <p className="text-gray-400 text-sm mb-5">
              This will remove the model and unlink all associated accounts. Revenue records are kept.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setDeleteConfirm(null)}
                className="flex-1 py-3 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white text-sm font-medium transition-colors">Cancel</button>
              <button onClick={() => handleDelete(deleteConfirm)}
                className="flex-1 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold transition-colors">Delete</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}