'use strict'

const { app, BrowserWindow, shell, Menu, Tray, Notification, ipcMain, dialog } = require('electron')
const path   = require('path')
const fs     = require('fs')
const net    = require('net')
const { spawn } = require('child_process')

const isDev = process.env.NODE_ENV === 'development'

// Log file for debugging packaged app issues
const logFile = path.join(app.getPath('userData'), 'trackify.log')
function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.join(' ')}\n`
  try { fs.appendFileSync(logFile, line) } catch {}
  console.log(...args)
}

// ─── Next.js standalone server (production only) ──────────────────────────────

let nextServerProcess = null
let appPort = 3000   // overwritten in production

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
    srv.on('error', reject)
  })
}

function waitForPort(port, timeout = 20000) {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const tryConnect = () => {
      const sock = net.createConnection({ host: '127.0.0.1', port })
      sock.once('connect', () => { sock.destroy(); resolve() })
      sock.once('error', () => {
        sock.destroy()
        if (Date.now() - start > timeout) return reject(new Error('Server timeout'))
        setTimeout(tryConnect, 200)
      })
    }
    tryConnect()
  })
}

// Try to bind to TRACKIFY_PORT (or 3737), falling back to any free port.
// A fixed port means OAuth redirect URIs (registered with Instagram/TikTok) stay stable.
async function resolvePort() {
  const preferred = parseInt(process.env.TRACKIFY_PORT || '3737', 10)
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.once('error', async () => {
      // Preferred port is in use — grab a random one
      const free = await getFreePort()
      resolve(free)
    })
    srv.listen(preferred, '127.0.0.1', () => {
      srv.close(() => resolve(preferred))
    })
  })
}

async function startNextServer() {
  if (isDev) return   // dev server already running on :3000

  appPort = await resolvePort()
  log('[server] resolved port:', appPort)

  // When packaged, standalone files are unpacked from the asar archive
  const standaloneDir = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', '.next', 'standalone')
    : path.join(__dirname, '..', '.next', 'standalone')

  const serverScript = path.join(standaloneDir, 'server.js')
  log('[server] standaloneDir:', standaloneDir)
  log('[server] serverScript exists:', fs.existsSync(serverScript))

  // Load a .env file from resources (if present) so secrets are available to the server
  const envFilePath = app.isPackaged
    ? path.join(process.resourcesPath, '.env')
    : path.join(__dirname, '..', '.env.local')

  const extraEnv = {}
  try {
    const envContent = fs.readFileSync(envFilePath, 'utf8')
    for (const line of envContent.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
      if (m && !m[1].startsWith('#')) extraEnv[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  } catch { /* .env file is optional */ }

  nextServerProcess = spawn(process.execPath, [serverScript], {
    cwd:   standaloneDir,
    env: {
      ...process.env,
      ...extraEnv,
      ELECTRON_RUN_AS_NODE:    '1',  // run as plain Node.js, not a new Electron app instance
      NODE_PATH:               path.join(standaloneDir, 'node_modules'),
      PORT:                    String(appPort),
      HOSTNAME:                '127.0.0.1',
      NODE_ENV:                'production',
      // Make OAuth redirect URIs point to this local server automatically
      INSTAGRAM_REDIRECT_URI:  extraEnv.INSTAGRAM_REDIRECT_URI || `http://127.0.0.1:${appPort}/api/auth/instagram/callback`,
      TIKTOK_REDIRECT_URI:     extraEnv.TIKTOK_REDIRECT_URI    || `http://127.0.0.1:${appPort}/api/auth/tiktok/callback`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  nextServerProcess.stdout.on('data', d => log('[server]', d.toString().trim()))
  nextServerProcess.stderr.on('data', d => log('[server:err]', d.toString().trim()))
  nextServerProcess.on('error', err => log('[server] spawn error:', err.message))
  nextServerProcess.on('exit', (code) => log('[server] exited with code:', code))

  await waitForPort(appPort)
  log(`[server] ready on http://127.0.0.1:${appPort}`)
}

// ─── Simple persistent store (no external deps) ───────────────────────────────

const storePath = () => path.join(app.getPath('userData'), 'window-state.json')

function readStore() {
  try { return JSON.parse(fs.readFileSync(storePath(), 'utf8')) } catch { return {} }
}

function writeStore(data) {
  try { fs.writeFileSync(storePath(), JSON.stringify(data, null, 2)) } catch {}
}

// ─── Window state ─────────────────────────────────────────────────────────────

let mainWindow  = null
let tray        = null
let splashWindow = null

function createSplashWindow() {
  splashWindow = new BrowserWindow({
    width: 400,
    height: 260,
    frame: false,
    transparent: false,
    alwaysOnTop: true,
    resizable: false,
    backgroundColor: '#0a0c12',
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  })
  splashWindow.loadFile(path.join(__dirname, 'splash.html'))
  splashWindow.setMenuBarVisibility(false)
}

function createWindow() {
  const saved   = readStore()
  const bounds  = saved.windowBounds || {}

  mainWindow = new BrowserWindow({
    width:     bounds.width    || 1280,
    height:    bounds.height   || 800,
    x:         bounds.x,
    y:         bounds.y,
    minWidth:  1024,
    minHeight: 600,
    title:     'Trackify',
    backgroundColor: '#0a0c12',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false,
    },
  })

  mainWindow.setMenuBarVisibility(false)

  // Load app — in production, Next.js standalone server runs on appPort
  const startUrl = `http://127.0.0.1:${appPort}`
  mainWindow.loadURL(startUrl)

  if (isDev) {
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  }

  // External links → system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isLocal = url.startsWith('http://localhost') || url.startsWith('http://127.0.0.1') || url.startsWith('file://')
    if (!isLocal) {
      event.preventDefault()
      shell.openExternal(url)
    }
  })

  // Show once ready — close splash first
  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close()
      splashWindow = null
    }
    mainWindow.show()
    mainWindow.focus()
    if (saved.isMaximized) mainWindow.maximize()
  })

  // Persist window bounds
  const saveBounds = () => {
    if (mainWindow.isMaximized() || mainWindow.isMinimized()) return
    const state = readStore()
    state.windowBounds = mainWindow.getBounds()
    state.isMaximized  = false
    writeStore(state)
  }
  const saveMaximized = () => {
    const state = readStore()
    state.isMaximized = mainWindow.isMaximized()
    writeStore(state)
  }

  mainWindow.on('resize',   saveBounds)
  mainWindow.on('move',     saveBounds)
  mainWindow.on('maximize', saveMaximized)
  mainWindow.on('unmaximize', saveMaximized)
  mainWindow.on('closed',   () => { mainWindow = null })
}

// ─── System Tray ──────────────────────────────────────────────────────────────

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png')
  if (!fs.existsSync(iconPath)) return   // Skip tray if no icon provided yet

  try {
    tray = new Tray(iconPath)
    tray.setToolTip('Trackify')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Show Trackify', click: () => { mainWindow?.show(); mainWindow?.focus() } },
      { label: 'Hide',          click: () => mainWindow?.hide() },
      { type: 'separator' },
      { label: 'Quit Trackify', role: 'quit' },
    ]))
    tray.on('double-click', () => { mainWindow?.show(); mainWindow?.focus() })
  } catch (err) {
    console.warn('Tray creation failed:', err.message)
  }
}

// ─── IPC handlers ─────────────────────────────────────────────────────────────

// Send a native desktop notification from the renderer
ipcMain.on('notify', (_event, { title, body }) => {
  if (Notification.isSupported()) {
    new Notification({ title, body }).show()
  }
})

// Return app version to renderer
ipcMain.handle('get-version', () => app.getVersion())

// Show a native save-file dialog and return the chosen path
ipcMain.handle('show-save-dialog', async (_event, opts) => {
  const result = await dialog.showSaveDialog(mainWindow, opts || {})
  return result
})

// Show a native folder-picker dialog
ipcMain.handle('show-open-dialog', async (_event, opts) => {
  const result = await dialog.showOpenDialog(mainWindow, opts || {})
  return result
})

// Export invoice as PDF using a hidden BrowserWindow + printToPDF
ipcMain.handle('export-invoice-pdf', async (_event, { html, savePath }) => {
  return new Promise((resolve) => {
    const tmpFile = path.join(app.getPath('temp'), `invoice_${Date.now()}.html`)
    fs.writeFileSync(tmpFile, html, 'utf8')
    const win = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } })
    win.loadFile(tmpFile)
    win.webContents.once('did-finish-load', async () => {
      try {
        const pdfData = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true })
        fs.writeFileSync(savePath, pdfData)
        resolve({ ok: true })
      } catch (err) {
        log('[export-invoice-pdf] error:', err.message)
        resolve({ ok: false, error: err.message })
      } finally {
        win.close()
        try { fs.unlinkSync(tmpFile) } catch {}
      }
    })
  })
})

// Export invoice as JPEG using a hidden BrowserWindow + capturePage
ipcMain.handle('export-invoice-jpeg', async (_event, { html, savePath }) => {
  return new Promise((resolve) => {
    const tmpFile = path.join(app.getPath('temp'), `invoice_${Date.now()}.html`)
    fs.writeFileSync(tmpFile, html, 'utf8')
    const win = new BrowserWindow({ show: false, width: 960, height: 1400, webPreferences: { nodeIntegration: false, contextIsolation: true } })
    win.loadFile(tmpFile)
    win.webContents.once('did-finish-load', async () => {
      try {
        await new Promise(r => setTimeout(r, 600))  // wait for fonts
        const img = await win.webContents.capturePage()
        const jpegBuf = img.toJPEG(92)
        fs.writeFileSync(savePath, jpegBuf)
        resolve({ ok: true })
      } catch (err) {
        log('[export-invoice-jpeg] error:', err.message)
        resolve({ ok: false, error: err.message })
      } finally {
        win.close()
        try { fs.unlinkSync(tmpFile) } catch {}
      }
    })
  })
})

// Write a file to disk and set its OS modification timestamp
// This lets the spoofer set the file's mtime to the spoofed date
ipcMain.handle('save-file-with-mtime', async (_event, { filePath, buffer, mtime }) => {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, Buffer.from(buffer))
    const d = new Date(mtime)
    fs.utimesSync(filePath, d, d)
    return { ok: true }
  } catch (err) {
    log('[save-file-with-mtime] error:', err.message)
    return { ok: false, error: err.message }
  }
})

// ─── App lifecycle ────────────────────────────────────────────────────────────

// Single instance lock — prevent multiple windows opening
if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}
app.on('second-instance', () => {
  if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus() }
})

app.whenReady().then(async () => {
  log('[app] ready, isDev:', isDev, 'isPackaged:', app.isPackaged)
  if (!isDev) createSplashWindow()
  try {
    await startNextServer()
  } catch (err) {
    log('[app] server failed to start:', err.message)
    dialog.showErrorBox('Trackify — Server Error',
      `Failed to start the local server.\n\n${err.message}\n\nLog: ${logFile}`)
  }
  createWindow()
  createTray()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (nextServerProcess) {
    nextServerProcess.kill()
    nextServerProcess = null
  }
  if (process.platform !== 'darwin') app.quit()
})
