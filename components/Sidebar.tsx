'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  LayoutDashboard, Users, UserCircle, Clock, Bookmark,
  Settings, LogOut, Zap, Search, Shield, Star,
  Sparkles, Trophy, Key, ShieldCheck, Receipt, X,
} from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { clearLicense } from '@/lib/license'
import { clearCache } from '@/lib/offline-store'
import { useState, useEffect } from 'react'

const BASE_NAV_GROUPS = [
  {
    label: 'Main',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ],
  },
  {
    label: 'Accounts',
    items: [
      { href: '/accounts', label: 'Accounts', icon: Users },
      { href: '/models',   label: 'Models',   icon: Star },
    ],
  },
  {
    label: 'Team',
    items: [
      { href: '/employees',   label: 'Employees',   icon: UserCircle },
      { href: '/shifts',      label: 'Shifts',       icon: Clock },
      { href: '/leaderboard', label: 'Leaderboard',  icon: Trophy },
    ],
  },
  {
    label: 'Analytics',
    items: [
      { href: '/vault',      label: 'Content Vault', icon: Bookmark },
      { href: '/ai-studio',  label: 'AI Studio',    icon: Sparkles },
      { href: '/scraper',    label: 'Account Intel', icon: Search },
    ],
  },
  {
    label: 'Tools',
    items: [
      { href: '/spoofer', label: 'Spoofer',  icon: Shield   },
      { href: '/invoice', label: 'Invoices', icon: Receipt  },
    ],
  },
  {
    label: 'Admin',
    items: [
      { href: '/settings', label: 'Settings', icon: Settings },
      { href: '/license',  label: 'License',  icon: Key },
    ],
  },
]

export default function Sidebar({
  mobileOpen = false,
  onMobileClose,
}: {
  mobileOpen?: boolean
  onMobileClose?: () => void
} = {}) {
  const pathname = usePathname()
  const router   = useRouter()
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      supabase.from('profiles').select('role').eq('id', user.id).single()
        .then(({ data, error }) => {
          console.log('[Sidebar] role:', data?.role, '| error:', error?.message)
          if (data?.role === 'super_admin') setIsSuperAdmin(true)
        })
    })
  }, [])

  const navGroups = isSuperAdmin
    ? [
        ...BASE_NAV_GROUPS,
        { label: 'Super Admin', items: [{ href: '/admin', label: 'Admin Panel', icon: ShieldCheck }] },
      ]
    : BASE_NAV_GROUPS

  const handleSignOut = async () => {
    const supabase = createClient()
    clearLicense()
    try { await clearCache() } catch { /* ignore if IndexedDB unavailable */ }
    // Clear all remaining localStorage keys
    if (typeof window !== 'undefined') {
      const keep: string[] = []
      for (let i = 0; i < localStorage.length; i++) {
        keep.push(localStorage.key(i)!)
      }
      keep.forEach(k => localStorage.removeItem(k))
    }
    await supabase.auth.signOut()
    router.push('/login')
  }

  return (
    <aside className={`w-60 h-screen bg-[#0f1117] border-r border-[#1a1d2e] flex flex-col fixed left-0 top-0 z-50 transition-transform duration-200 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`}>
      {/* Logo */}
      <div className="p-5 border-b border-[#1a1d2e] shrink-0 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-purple-700 flex items-center justify-center shrink-0">
            <Zap size={14} className="text-white fill-white" />
          </div>
          <span className="text-lg font-bold text-white tracking-tight">
            Trackify
          </span>
        </div>
        {/* Close button — mobile only */}
        {onMobileClose && (
          <button onClick={onMobileClose} className="md:hidden w-7 h-7 flex items-center justify-center rounded-lg text-gray-500 hover:text-white hover:bg-white/5 transition-colors">
            <X size={15} />
          </button>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 py-3 overflow-y-auto">
        {navGroups.map((group, gi) => (
          <div key={group.label} className={gi > 0 ? 'mt-1' : ''}>
            <p className="px-5 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-gray-700">
              {group.label}
            </p>
            <div className="px-3 space-y-0.5">
              {group.items.map(({ href, label, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(href + '/')
                return (
                  <Link key={href} href={href}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                      active
                        ? 'bg-purple-600/15 text-purple-400 border border-purple-600/20'
                        : 'text-gray-400 hover:text-white hover:bg-white/5'
                    }`}>
                    <Icon size={17} />
                    {label}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Sign out */}
      <div className="p-3 border-t border-[#1a1d2e] shrink-0">
        <button onClick={handleSignOut}
          className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-gray-500 hover:text-red-400 hover:bg-red-500/5 transition-all w-full">
          <LogOut size={17} />
          Sign Out
        </button>
      </div>
    </aside>
  )
}
