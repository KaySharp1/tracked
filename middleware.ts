import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // IMPORTANT: do not add any logic between createServerClient and getUser()
  const { data: { user } } = await supabase.auth.getUser()

  const { pathname } = request.nextUrl

  // ── API routes handle auth themselves ────────────────────────────────────────
  if (pathname.startsWith('/api/')) {
    return supabaseResponse
  }

  const isAuthPage     = pathname === '/login' || pathname === '/signup'
  const isActivatePage = pathname === '/activate'

  const PROTECTED = [
    '/dashboard', '/accounts', '/models', '/employees', '/shifts',
    '/vault', '/revenue', '/leaderboard', '/settings', '/scraper', '/spoofer',
    '/license', '/admin',
  ]
  const isProtected = PROTECTED.some(p => pathname === p || pathname.startsWith(p + '/'))

  // ── License cookie ────────────────────────────────────────────────────────────
  const hasLicenseCookie = request.cookies.has('trackify_license')

  // ── No license at all → /activate (skip activate + auth pages themselves) ───
  if (!hasLicenseCookie && !isActivatePage && !isAuthPage) {
    // Authenticated users: check profiles.license_key before bouncing to activate
    if (user) {
      try {
        const { data: prof } = await supabase
          .from('profiles').select('license_key').eq('id', user.id).single()

        if (prof?.license_key) {
          // Restore the cookie so subsequent requests don't hit the DB again
          supabaseResponse.cookies.set('trackify_license', '1', {
            path:     '/',
            maxAge:   90000,
            sameSite: 'strict',
            httpOnly: false,
          })
          // Fall through — let the request proceed
        } else if (isProtected) {
          return NextResponse.redirect(new URL('/activate', request.url))
        }
      } catch {
        if (isProtected) {
          return NextResponse.redirect(new URL('/activate', request.url))
        }
      }
    } else if (isProtected) {
      // Not authenticated and no license cookie → activate first
      return NextResponse.redirect(new URL('/activate', request.url))
    }
  }

  // ── Unauthenticated user hitting a protected route → login ───────────────────
  if (!user && isProtected) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  // ── Authenticated user hitting login/signup → dashboard ──────────────────────
  if (user && isAuthPage) {
    return NextResponse.redirect(new URL('/dashboard', request.url))
  }

  // ── Authenticated user hitting root → dashboard ───────────────────────────────
  if (user && pathname === '/') {
    return NextResponse.redirect(new URL('/dashboard', request.url))
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
