'use client'

import { useState } from 'react'
import { Menu, X, Zap } from 'lucide-react'
import Sidebar from '@/components/Sidebar'

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false)

  return (
    <div className="flex bg-[#0a0c12] min-h-screen">
      {/* ── Mobile overlay ─────────────────────────────────────────────── */}
      {drawerOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 md:hidden"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      {/* ── Sidebar (drawer on mobile, fixed on desktop) ───────────────── */}
      <Sidebar mobileOpen={drawerOpen} onMobileClose={() => setDrawerOpen(false)} />

      {/* ── Mobile top bar ─────────────────────────────────────────────── */}
      <div className="fixed top-0 left-0 right-0 h-14 bg-[#0f1117] border-b border-[#1a1d2e] flex items-center px-4 md:hidden z-30">
        <button
          onClick={() => setDrawerOpen(true)}
          className="w-10 h-10 flex items-center justify-center rounded-xl text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
        >
          <Menu size={20} />
        </button>
        <div className="flex items-center gap-2 absolute left-1/2 -translate-x-1/2">
          <div className="w-6 h-6 rounded-md bg-purple-700 flex items-center justify-center">
            <Zap size={11} className="text-white fill-white" />
          </div>
          <span className="text-sm font-bold text-white tracking-tight">Trackify</span>
        </div>
      </div>

      {/* ── Page content ───────────────────────────────────────────────── */}
      <div className="flex-1 md:ml-60 pt-14 md:pt-0 min-w-0">
        {children}
      </div>
    </div>
  )
}
