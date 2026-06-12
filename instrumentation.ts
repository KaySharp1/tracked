/**
 * Next.js Instrumentation Hook — runs once per server start (dev + prod).
 * Applies schema migrations automatically so new columns exist before
 * the first request is served.
 */
export async function register() {
  // Only run on the Node.js runtime, not Edge
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { runMigration } = await import('./lib/migrations')
      await runMigration()
    } catch (err) {
      // Never crash the server over a migration warning
      console.warn('[Trackify] Migration skipped:', err instanceof Error ? err.message : err)
    }
  }
}
