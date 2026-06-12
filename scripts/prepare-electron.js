/**
 * Run after `next build` (with ELECTRON_BUILD=true) to copy the static assets
 * that Next.js standalone does not place automatically.
 *
 * Usage:  node scripts/prepare-electron.js
 */

'use strict'

const fs   = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')

function copyDir(src, dest) {
  if (!fs.existsSync(src)) {
    console.warn(`[prepare-electron] SKIP (not found): ${src}`)
    return
  }
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isDirectory()) copyDir(s, d)
    else fs.copyFileSync(s, d)
  }
}

// 1. .next/static  →  .next/standalone/.next/static
copyDir(
  path.join(root, '.next', 'static'),
  path.join(root, '.next', 'standalone', '.next', 'static'),
)

// 2. public  →  .next/standalone/public
copyDir(
  path.join(root, 'public'),
  path.join(root, '.next', 'standalone', 'public'),
)

console.log('[prepare-electron] Done — standalone is ready for packaging.')
