'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// Expose safe APIs to the renderer (Next.js app) via window.electronAPI
contextBridge.exposeInMainWorld('electronAPI', {
  // Identity
  isElectron: true,
  platform: process.platform,

  // Native desktop notifications
  // Usage: window.electronAPI.notify('Title', 'Body text')
  notify: (title, body) => {
    ipcRenderer.send('notify', { title, body })
  },

  // App version (exposed from main at runtime)
  getVersion: () => ipcRenderer.invoke('get-version'),

  // File system: show native save dialog
  showSaveDialog: (opts) => ipcRenderer.invoke('show-save-dialog', opts),

  // File system: show native folder picker
  showOpenDialog: (opts) => ipcRenderer.invoke('show-open-dialog', opts),

  // Invoice exports (PDF and JPEG via hidden BrowserWindow)
  exportInvoicePdf:  (html, savePath) => ipcRenderer.invoke('export-invoice-pdf',  { html, savePath }),
  exportInvoiceJpeg: (html, savePath) => ipcRenderer.invoke('export-invoice-jpeg', { html, savePath }),

  // File system: write a file and set its modification timestamp
  // Used by the spoofer to set the OS file mtime to the spoofed date
  saveFileWithMtime: (filePath, buffer, mtime) =>
    ipcRenderer.invoke('save-file-with-mtime', { filePath, buffer, mtime }),
})
