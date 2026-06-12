/**
 * offline-store.ts
 *
 * IndexedDB-backed offline cache and action queue.
 * Uses the `idb` library for a Promise-based API.
 * All functions are no-ops on the server (SSR guard).
 */

import { openDB, type IDBPDatabase } from 'idb'

// ─── Schema ───────────────────────────────────────────────────────────────────

const DB_NAME    = 'trackify-offline'
const DB_VERSION = 1

const CACHE_STORES = [
  'social_accounts',
  'profiles',
  'shifts',
  'posts',
  'models',
  'revenue',
] as const

type CacheStore = (typeof CACHE_STORES)[number]

export interface PendingAction {
  id:        string
  table:     string
  operation: 'insert' | 'update' | 'delete'
  payload:   Record<string, unknown>
  timestamp: number
  retries:   number
}

// ─── DB singleton ─────────────────────────────────────────────────────────────

let _db: Promise<IDBPDatabase> | null = null

function getDB(): Promise<IDBPDatabase> | null {
  if (typeof window === 'undefined') return null

  if (!_db) {
    _db = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        // Cache stores — keyed by record id
        for (const name of CACHE_STORES) {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: 'id' })
          }
        }
        // Pending action queue
        if (!db.objectStoreNames.contains('pending_actions')) {
          const store = db.createObjectStore('pending_actions', { keyPath: 'id' })
          store.createIndex('by_timestamp', 'timestamp')
        }
      },
    })
  }
  return _db
}

// ─── Cache: read/write ────────────────────────────────────────────────────────

/** Save one or many records to the local cache for a given table. */
export async function saveOffline<T extends { id: string }>(
  table: CacheStore,
  data: T | T[]
): Promise<void> {
  const db = await getDB()
  if (!db) return
  const items = Array.isArray(data) ? data : [data]
  const tx = db.transaction(table, 'readwrite')
  await Promise.all(items.map((item) => tx.store.put(item)))
  await tx.done
}

/** Read all cached records for a table. */
export async function getOffline<T = Record<string, unknown>>(
  table: CacheStore
): Promise<T[]> {
  const db = await getDB()
  if (!db) return []
  return (await db.getAll(table)) as T[]
}

/** Delete a single record from the cache. */
export async function deleteOffline(table: CacheStore, id: string): Promise<void> {
  const db = await getDB()
  if (!db) return
  await db.delete(table, id)
}

// ─── Action queue ─────────────────────────────────────────────────────────────

/** Queue a create/update/delete to replay against Supabase when back online. */
export async function queueAction(
  table: string,
  operation: PendingAction['operation'],
  payload: Record<string, unknown>
): Promise<void> {
  const db = await getDB()
  if (!db) return
  const action: PendingAction = {
    id:        `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    table,
    operation,
    payload,
    timestamp: Date.now(),
    retries:   0,
  }
  await db.put('pending_actions', action)
}

/** Return all queued actions, ordered oldest first. */
export async function getPendingActions(): Promise<PendingAction[]> {
  const db = await getDB()
  if (!db) return []
  return (await db.getAllFromIndex('pending_actions', 'by_timestamp')) as PendingAction[]
}

/** Remove a successfully synced action from the queue. */
export async function removePendingAction(id: string): Promise<void> {
  const db = await getDB()
  if (!db) return
  await db.delete('pending_actions', id)
}

/** Increment retry counter on a failed action (for back-off logic). */
export async function incrementRetry(action: PendingAction): Promise<void> {
  const db = await getDB()
  if (!db) return
  await db.put('pending_actions', { ...action, retries: action.retries + 1 })
}

/** Clear ALL cached data and the pending queue (e.g. on logout). */
export async function clearCache(): Promise<void> {
  const db = await getDB()
  if (!db) return
  const stores = [...CACHE_STORES, 'pending_actions'] as string[]
  const tx = db.transaction(stores, 'readwrite')
  await Promise.all(stores.map((s) => tx.objectStore(s).clear()))
  await tx.done
}
