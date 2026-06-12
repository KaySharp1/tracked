'use client'

import { usePathname } from 'next/navigation'
import AppShell from '@/components/AppShell'

const PUBLIC_PATHS = ['/login', '/register', '/forgot-password', '/terms', '/privacy']

export default function ConditionalAppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const isPublic = PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(p + '/'))
  if (isPublic) return <>{children}</>
  return <AppShell>{children}</AppShell>
}
