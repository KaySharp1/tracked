import { createClient } from '@supabase/supabase-js'

/**
 * Runs the v2 column migration on startup via a Supabase stored procedure.
 * The procedure (migrate_social_accounts_v2) must exist — run
 * supabase/migrations/002_new_columns.sql in the Supabase SQL editor first.
 *
 * Called from instrumentation.ts → runs once per server start.
 * Safe to run multiple times (all ALTER TABLE are IF NOT EXISTS).
 */
export async function runMigration(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return

  const admin = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { error } = await admin.rpc('migrate_social_accounts_v2')
  if (error) {
    // Function doesn't exist yet — remind the developer to run the SQL file
    if (error.message.includes('does not exist')) {
      console.warn(
        '[Trackify] Migration function not found. ' +
        'Run supabase/migrations/002_new_columns.sql in the Supabase SQL editor.'
      )
    } else {
      console.warn('[Trackify] Migration warning:', error.message)
    }
  } else {
    console.log('[Trackify] Schema migration v2 applied (or already up to date).')
  }
}
