/** @type {import('next').NextConfig} */

// ELECTRON_BUILD=true enables static export for packaging with electron-builder.
// Normal `npm run dev` and `npm run build` (for web) are unaffected.
const isElectronBuild = process.env.ELECTRON_BUILD === 'true'

const nextConfig = {
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },
  serverExternalPackages: ['https-proxy-agent'],
  ...(isElectronBuild
    ? {
        // Standalone output bundles a full Node.js server into .next/standalone/
        // Electron spawns that server at runtime so all /api/* routes work normally.
        output: 'standalone',
        // next/image optimisation requires a remote server; keep disabled for desktop
        images: { unoptimized: true },
      }
    : {}),
}

export default nextConfig
