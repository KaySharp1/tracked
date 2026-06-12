'use client'

import { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import {
  Shield, Upload, X, Download, Check, AlertTriangle, Clock,
  FileImage, Film, Info, Trash2, RefreshCw, Archive, ChevronDown,
  Eye, History, Zap, ScanSearch, FolderOpen, Crop, Search,
} from 'lucide-react'
import dynamic from 'next/dynamic'

const GifVideoEditor = dynamic(() => import('./GifVideoEditor'), {
  ssr: false,
  loading: () => (
    <div className="h-24 flex items-center justify-center text-gray-600 text-sm">
      Loading editor…
    </div>
  ),
})

const SubredditFinder = dynamic(() => import('./SubredditFinder'), {
  ssr: false,
  loading: () => (
    <div className="h-24 flex items-center justify-center text-gray-600 text-sm">
      Loading…
    </div>
  ),
})

// ─── Types ────────────────────────────────────────────────────────────────────

type Intensity    = 'low' | 'medium' | 'high' | 'maximum'
type FilenameStyle = 'original' | 'random' | 'timestamp' | 'custom'
type MainTab      = 'spoofer' | 'results' | 'about' | 'history' | 'synthid' | 'gifexport' | 'subreddit'

interface SpooferOptions {
  intensity:          Intensity
  copies:             number
  filenameStyle:      FilenameStyle
  customPrefix:       string
  stripMetadata:      boolean
  randomizeTimestamps: boolean
  spoofDevice:        boolean
  convertHeic:        boolean
  spoofVideos:        boolean
  convertToGif:       boolean
  invisibleWatermark: boolean
  cropWatermark:      boolean
}

interface FileItem { id: string; file: File; name: string; size: number; type: string }

interface ProcessedFile {
  id: string; originalName: string; outputName: string
  blob: Blob; changes: string[]; copyIndex: number; platform: string
}

interface FileProgress { status: 'waiting' | 'processing' | 'done' | 'error'; pct: number; message: string }

interface HistorySession {
  id: string; date: string; fileCount: number; outputCount: number
  settings: { intensity: Intensity; copies: number; stripMetadata: boolean; spoofDevice: boolean }
}

// ─── Constants ────────────────────────────────────────────────────────────────

const DEVICES = [
  'Apple iPhone 14',       'Apple iPhone 14 Pro',
  'Apple iPhone 14 Pro Max', 'Apple iPhone 15',
  'Apple iPhone 15 Pro',   'Apple iPhone 15 Pro Max',
  'Apple iPhone 13',       'Apple iPhone 13 Pro',
  'Apple iPhone 12',       'Apple iPhone SE (3rd generation)',
]

const HISTORY_KEY = 'trackify_spoofer_history'
const IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/heic', 'image/heif']
const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/mov']

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function randAlpha(len: number) {
  return Array.from({ length: len }, () => Math.random().toString(36)[2]).join('')
}

function randomDeviceInfo(): { make: string; model: string; device: string } {
  const d = DEVICES[Math.floor(Math.random() * DEVICES.length)]
  const parts = d.split(' ')
  return { make: parts[0], model: parts.slice(1).join(' '), device: d }
}

function randomDateWithinDays(days = 30): Date {
  return new Date(Date.now() - Math.random() * days * 86_400_000)
}

function formatExifDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function makeOutputName(orig: string, style: FilenameStyle, prefix: string, copyIdx: number, copies: number, ext?: string): string {
  const origBase = orig.replace(/\.[^.]+$/, '')
  const origExt  = ext || (orig.split('.').pop() ?? 'jpg')
  const suffix   = copies > 1 ? `_${copyIdx + 1}` : ''
  switch (style) {
    case 'original':  return `${origBase}${suffix}.${origExt}`
    case 'random':    return `${randAlpha(12)}.${origExt}`          // always unique — no suffix needed
    case 'timestamp': return `${Date.now()}${suffix}.${origExt}`
    case 'custom':    return `${prefix || 'file'}${suffix}_${randAlpha(6)}.${origExt}`
  }
}

function arrayBufferToDataURL(buf: ArrayBuffer, mime: string): string {
  const bytes = new Uint8Array(buf)
  let binary  = ''
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i])
  return `data:${mime};base64,${btoa(binary)}`
}

function dataURLToBlob(dataURL: string): Blob {
  const [header, b64] = dataURL.split(',')
  const mime = header.match(/:(.*?);/)?.[1] ?? 'image/jpeg'
  const bytes = atob(b64)
  const arr   = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i)
  return new Blob([arr], { type: mime })
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a   = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
}

async function redrawOnCanvas(dataURL: string, mime = 'image/jpeg', nudge = true): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.width; canvas.height = img.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      if (nudge) {
        // Imperceptible 1-pixel delta to guarantee unique hash
        const x = Math.floor(Math.random() * Math.max(img.width - 1, 1))
        const y = Math.floor(Math.random() * Math.max(img.height - 1, 1))
        const px = ctx.getImageData(x, y, 1, 1)
        px.data[0] = Math.max(0, Math.min(255, px.data[0] + (Math.random() > 0.5 ? 1 : -1)))
        ctx.putImageData(px, x, y)
      }
      resolve(canvas.toDataURL(mime === 'image/png' ? 'image/png' : 'image/jpeg', 0.95))
    }
    img.onerror = reject
    img.src = dataURL
  })
}

// Crops the bottom 8% of an image — removes platform watermarks (OnlyFans, Fansly, etc.)
// 8% is aggressive enough to catch any platform text bar while keeping all meaningful content.
async function cropBottomWatermark(dataURL: string, mime = 'image/jpeg'): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const cropFraction = 0.08 // remove bottom 8%
      const newH = Math.floor(img.height * (1 - cropFraction))
      const canvas = document.createElement('canvas')
      canvas.width  = img.width
      canvas.height = newH
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, img.width, newH, 0, 0, img.width, newH)
      resolve(canvas.toDataURL(mime === 'image/png' ? 'image/png' : 'image/jpeg', 0.95))
    }
    img.onerror = reject
    img.src = dataURL
  })
}

async function addInvisibleWatermark(dataURL: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.width; canvas.height = img.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const id = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const sig = 'Trackify'
      for (let i = 0; i < sig.length; i++) {
        const code = sig.charCodeAt(i)
        for (let bit = 0; bit < 8; bit++) {
          const px = (i * 8 + bit) * 4
          if (px < id.data.length) id.data[px] = (id.data[px] & 0xFE) | ((code >> bit) & 1)
        }
      }
      ctx.putImageData(id, 0, 0)
      resolve(canvas.toDataURL('image/jpeg', 0.95))
    }
    img.onerror = reject
    img.src = dataURL
  })
}

// ─── MP4 metadata atom stripping (no re-encode, content untouched) ───────────

function zeroMetaBoxes(out: DataView, start: number, end: number): boolean {
  let pos = start; let stripped = false
  while (pos + 8 <= end) {
    const size = out.getUint32(pos)
    if (size < 8 || pos + size > end) break
    const t = String.fromCharCode(out.getUint8(pos+4),out.getUint8(pos+5),out.getUint8(pos+6),out.getUint8(pos+7))
    if (t === 'udta' || t === 'meta' || t === 'XMP_') {
      // Replace box type with 'free' (GIF-safe no-op box in MP4)
      out.setUint8(pos+4,0x66);out.setUint8(pos+5,0x72);out.setUint8(pos+6,0x65);out.setUint8(pos+7,0x65)
      for (let i = pos+8; i < pos+size && i < out.byteLength; i++) out.setUint8(i,0)
      stripped = true
    } else if ('moov trak mdia minf stbl edts'.includes(t)) {
      if (zeroMetaBoxes(out, pos+8, pos+size)) stripped = true
    }
    pos += size
  }
  return stripped
}

async function stripMp4Metadata(file: File): Promise<{ blob: Blob; stripped: boolean }> {
  const buf  = await file.arrayBuffer()
  const copy = buf.slice(0)
  const view = new DataView(copy)
  const stripped = zeroMetaBoxes(view, 0, copy.byteLength)
  // Nudge last byte of free space to ensure unique binary hash
  if (copy.byteLength > 16) {
    const n = new DataView(copy, copy.byteLength - 1, 1)
    n.setUint8(0, (n.getUint8(0) + 1) & 0xFF)
  }
  return { blob: new Blob([copy], { type: file.type || 'video/mp4' }), stripped }
}

// ─── Strip XMP APP1 segments from JPEG binary ────────────────────────────────

function stripXmpSegments(src: Uint8Array): { data: Uint8Array; stripped: boolean } {
  if (src.length < 4 || src[0] !== 0xFF || src[1] !== 0xD8) return { data: src, stripped: false }
  const XMP_ID = new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\x00')
  const chunks: Uint8Array[] = [src.slice(0, 2)]
  let pos = 2; let stripped = false
  while (pos + 4 <= src.length) {
    if (src[pos] !== 0xFF) { chunks.push(src.slice(pos)); break }
    const marker = src[pos + 1]
    if (marker === 0xD9) { chunks.push(src.slice(pos)); break }
    if (marker === 0xD8) { pos += 2; continue }
    const segLen = (src[pos + 2] << 8) | src[pos + 3]
    const segEnd = pos + 2 + segLen
    if (marker === 0xE1 && segLen > XMP_ID.length + 2) {
      let isXmp = true
      for (let i = 0; i < XMP_ID.length; i++) {
        if (src[pos + 4 + i] !== XMP_ID[i]) { isXmp = false; break }
      }
      if (isXmp) { stripped = true; pos = segEnd; continue }
    }
    chunks.push(src.slice(pos, Math.min(segEnd, src.length)))
    pos = segEnd
  }
  if (!stripped) return { data: src, stripped: false }
  const total = chunks.reduce((s, c) => s + c.length, 0)
  const out = new Uint8Array(total); let off = 0
  for (const c of chunks) { out.set(c, off); off += c.length }
  return { data: out, stripped: true }
}

// ─── Spoof MP4/MOV container timestamps (mvhd + tkhd atoms) ──────────────────
// Timestamps in these headers reveal the original recording date and are
// NOT inside udta/meta atoms — they live directly under moov/trak.

function spoofMp4ContainerTimestamps(buf: ArrayBuffer): { result: ArrayBuffer; spoofed: boolean } {
  const copy = buf.slice(0)
  const view = new DataView(copy)
  // MP4 epoch starts 1904-01-01; UNIX epoch starts 1970-01-01 (diff = 2082844800 s)
  const MP4_EPOCH_OFFSET = 2082844800
  let spoofed = false

  function randomMp4Ts(): number {
    const nowMp4 = Math.floor(Date.now() / 1000) + MP4_EPOCH_OFFSET
    return nowMp4 - Math.floor(Math.random() * 365 * 86400) - 86400
  }

  function walkBoxes(start: number, end: number) {
    let pos = start
    while (pos + 8 <= end) {
      const size = view.getUint32(pos)
      if (size < 8 || pos + size > end) break
      const t = String.fromCharCode(view.getUint8(pos+4),view.getUint8(pos+5),view.getUint8(pos+6),view.getUint8(pos+7))
      if (t === 'mvhd' || t === 'tkhd') {
        const version = view.getUint8(pos + 8)
        const ts = randomMp4Ts()
        if (version === 0) {
          view.setUint32(pos + 12, ts)   // creation_time
          view.setUint32(pos + 16, ts)   // modification_time
        } else {
          // version 1 uses 64-bit values
          view.setUint32(pos + 12, 0); view.setUint32(pos + 16, ts)   // creation_time hi+lo
          view.setUint32(pos + 20, 0); view.setUint32(pos + 24, ts)   // modification_time hi+lo
        }
        spoofed = true
      } else if ('moov trak mdia minf stbl edts udta'.includes(t)) {
        walkBoxes(pos + 8, pos + size)
      }
      pos += size
    }
  }
  walkBoxes(0, copy.byteLength)
  return { result: copy, spoofed }
}

// ─── Electron-aware download (sets OS file mtime when running as desktop app) ─

declare global {
  interface Window {
    electronAPI?: {
      isElectron?: boolean
      showSaveDialog?: (opts: object) => Promise<{ canceled: boolean; filePath?: string }>
      showOpenDialog?: (opts: object) => Promise<{ canceled: boolean; filePaths: string[] }>
      exportInvoicePdf?: (html: string, savePath: string) => Promise<{ ok: boolean; error?: string }>
      exportInvoiceJpeg?: (html: string, savePath: string) => Promise<{ ok: boolean; error?: string }>
      saveFileWithMtime?: (filePath: string, buffer: ArrayBuffer, mtime: number) => Promise<{ ok: boolean }>
    }
  }
}

async function downloadBlobMaybeElectron(blob: Blob, filename: string, mtime = Date.now(), exportDir?: string): Promise<void> {
  const api = typeof window !== 'undefined' ? window.electronAPI : undefined
  if (api?.isElectron && api.saveFileWithMtime) {
    // If an export folder is set, save directly without dialog
    if (exportDir) {
      const filePath = `${exportDir}/${filename}`
      const buf = await blob.arrayBuffer()
      await api.saveFileWithMtime(filePath, buf, mtime)
      return
    }
    // Otherwise show per-file save dialog
    if (api.showSaveDialog) {
      const ext    = filename.split('.').pop() ?? '*'
      const result = await api.showSaveDialog({ defaultPath: filename, filters: [{ name: 'Files', extensions: [ext] }] })
      if (!result.canceled && result.filePath) {
        const buf = await blob.arrayBuffer()
        await api.saveFileWithMtime(result.filePath, buf, mtime)
        return
      }
    }
  }
  downloadBlob(blob, filename)
}

// ─── GIF encoder (inline, no extra packages) ──────────────────────────────────

function medianCut(px: [number,number,number][], depth: number): [number,number,number][] {
  if (!px.length) return [[0,0,0]]
  if (depth === 0 || px.length === 1) {
    let r=0,g=0,b=0
    for (const [pr,pg,pb] of px) { r+=pr;g+=pg;b+=pb }
    const n=px.length; return [[r/n|0,g/n|0,b/n|0]]
  }
  let mnR=255,mxR=0,mnG=255,mxG=0,mnB=255,mxB=0
  for (const [r,g,b] of px) {
    if(r<mnR)mnR=r;if(r>mxR)mxR=r
    if(g<mnG)mnG=g;if(g>mxG)mxG=g
    if(b<mnB)mnB=b;if(b>mxB)mxB=b
  }
  const rR=mxR-mnR,rG=mxG-mnG,rB=mxB-mnB
  const ch=rR>=rG&&rR>=rB?0:rG>=rB?1:2
  px.sort((a,b)=>a[ch]-b[ch])
  const mid=px.length>>1
  return [...medianCut(px.slice(0,mid),depth-1),...medianCut(px.slice(mid),depth-1)]
}

function buildColorLUT(pal: Uint8Array): Uint8Array {
  // 16^3 = 4096 entry lookup table (4 bits per channel)
  const lut = new Uint8Array(4096)
  for (let qi=0;qi<16;qi++) for (let qg=0;qg<16;qg++) for (let qb=0;qb<16;qb++) {
    const r=qi*17,g=qg*17,b=qb*17
    let best=0,bestD=Infinity
    for (let p=0;p<256;p++) {
      const dr=r-pal[p*3],dg=g-pal[p*3+1],db=b-pal[p*3+2]
      const d=dr*dr+dg*dg+db*db
      if(d<bestD){bestD=d;best=p}
    }
    lut[(qi<<8)|(qg<<4)|qb]=best
  }
  return lut
}

function quantizeFrame(data: Uint8ClampedArray, lut: Uint8Array): number[] {
  const out=new Array(data.length>>2)
  for (let i=0;i<data.length;i+=4) out[i>>2]=lut[((data[i]>>4)<<8)|((data[i+1]>>4)<<4)|(data[i+2]>>4)]
  return out
}

function lzwCompress(indices: number[], minCode: number): number[] {
  const clr=1<<minCode,eof=clr+1
  let codeSize=minCode+1,nextCode=eof+1
  const table=new Map<number,number>()
  const reset=()=>{table.clear();codeSize=minCode+1;nextCode=eof+1}
  const bits:number[]=[];let buf=0,len=0
  const emit=(c:number)=>{buf|=c<<len;len+=codeSize;while(len>=8){bits.push(buf&0xFF);buf>>=8;len-=8}}
  reset();emit(clr)
  let prev=indices[0]
  for (let i=1;i<indices.length;i++){
    const px=indices[i],key=prev*256+px
    if(table.has(key)){prev=table.get(key)!}
    else{
      emit(prev)
      if(nextCode<=4095){table.set(key,nextCode++);if(nextCode>(1<<codeSize)&&codeSize<12)codeSize++}
      else{emit(clr);reset()}
      prev=px
    }
  }
  emit(prev);emit(eof)
  if(len>0)bits.push(buf&0xFF)
  const blocks:number[]=[]
  for(let i=0;i<bits.length;i+=255){const c=bits.slice(i,i+255);blocks.push(c.length,...c)}
  blocks.push(0)
  return blocks
}

function buildGif(frameIndices: number[][], pal: Uint8Array, w: number, h: number, delayCents: number, comment?: string): Blob {
  const bytes:number[]=[]
  const p=(...bs:number[])=>bytes.push(...bs)
  const p16=(n:number)=>p(n&0xFF,(n>>8)&0xFF)
  // Header + screen descriptor
  p(0x47,0x49,0x46,0x38,0x39,0x61)
  p16(w);p16(h)
  p(0xF7,0x00,0x00) // global CT 256 colors, bg=0, aspect=0
  for(let i=0;i<256*3;i++) p(pal[i]||0) // global color table
  // Netscape looping extension
  p(0x21,0xFF,0x0B,78,69,84,83,67,65,80,69,50,46,48,0x03,0x01,0x00,0x00,0x00)
  // Optional GIF Comment Extension — invisible metadata watermark
  if (comment) {
    const cBytes = new TextEncoder().encode(comment)
    p(0x21, 0xFE)
    for (let ci = 0; ci < cBytes.length; ci += 255) {
      const chunk = cBytes.slice(ci, ci + 255)
      bytes.push(chunk.length); for (let bi = 0; bi < chunk.length; bi++) bytes.push(chunk[bi])
    }
    p(0x00)
  }
  for(const idx of frameIndices){
    p(0x21,0xF9,0x04,0x00);p16(delayCents);p(0x00,0x00) // GCE
    p(0x2C);p16(0);p16(0);p16(w);p16(h);p(0x00) // image descriptor
    bytes.push(0x08); const lzwBytes = lzwCompress(idx, 8); for (let bi = 0; bi < lzwBytes.length; bi++) bytes.push(lzwBytes[bi])
  }
  p(0x3B) // trailer
  return new Blob([new Uint8Array(bytes)],{type:'image/gif'})
}

// ─── GIF params ──────────────────────────────────────────────────────────────

interface GifParams {
  fps:           number   // frames per second
  width:         number   // output width px (height auto from aspect)
  dither:        boolean  // Floyd-Steinberg dithering
  maxDuration:   number   // cap in seconds
  watermarkText: string   // empty = no watermark; drawn in bottom-right corner
}

const DEFAULT_GIF_PARAMS: GifParams = { fps: 15, width: 480, dither: true, maxDuration: 30, watermarkText: '' }

interface GifItem {
  id:         string
  file:       File
  videoDur:   number
  videoAR:    [number, number]
  previewUrl: string
  params:     GifParams
  copies:     number      // how many unique copies to export
  outputName: string      // editable base filename (no extension)
  blobs:      Blob[]      // one Blob per exported copy
  running:    boolean
  prog:       { pct: number; msg: string } | null
}

// Floyd-Steinberg dithering quantizer — MUCH better colour reproduction than plain quantize
function quantizeWithDither(
  data: Uint8ClampedArray,
  lut:  Uint8Array,
  pal:  Uint8Array,
  w:    number,
  h:    number,
  dither: boolean,
): number[] {
  if (!dither) {
    // Fast path
    const out = new Array(w * h)
    for (let i = 0; i < data.length; i += 4)
      out[i >> 2] = lut[((data[i] >> 4) << 8) | ((data[i+1] >> 4) << 4) | (data[i+2] >> 4)]
    return out
  }
  // Working buffer (RGB floats, mutable for error diffusion)
  const buf = new Float32Array(w * h * 3)
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    buf[j] = data[i]; buf[j+1] = data[i+1]; buf[j+2] = data[i+2]
  }
  const indices = new Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 3
      const r = Math.max(0, Math.min(255, buf[j]))   | 0
      const g = Math.max(0, Math.min(255, buf[j+1])) | 0
      const b = Math.max(0, Math.min(255, buf[j+2])) | 0
      const pi = lut[((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)]
      indices[y * w + x] = pi
      const er = r - pal[pi*3], eg = g - pal[pi*3+1], eb = b - pal[pi*3+2]
      const add = (nx: number, ny: number, f: number) => {
        if (nx < 0 || nx >= w || ny >= h) return
        const nj = (ny * w + nx) * 3
        buf[nj] += er*f; buf[nj+1] += eg*f; buf[nj+2] += eb*f
      }
      add(x+1, y,   7/16)
      add(x-1, y+1, 3/16)
      add(x,   y+1, 5/16)
      add(x+1, y+1, 1/16)
    }
  }
  return indices
}

function estimateGifSize(fps: number, width: number, duration: number, vidW = 16, vidH = 9): { low: string; typical: string; high: string } {
  const height = Math.round(width * vidH / vidW)
  const frames = Math.ceil(fps * duration)
  const px = width * height * frames
  const fmt = (b: number) => b >= 1024*1024 ? `${(b/1024/1024).toFixed(1)} MB` : `${Math.round(b/1024)} KB`
  return { low: fmt(px * 0.12), typical: fmt(px * 0.35), high: fmt(px * 0.70) }
}

async function videoToGifAdvanced(
  file:       File,
  params:     GifParams,
  onProg:     (pct: number, msg: string) => void,
  copyIndex = 0,   // 0 = original; 1+ = copy (gets unique pixel variation + different delay)
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.muted = true; video.preload = 'metadata'
    const isMov = file.type === 'video/quicktime' || file.name.toLowerCase().endsWith('.mov')
    const playBlob = isMov ? new Blob([file], { type: 'video/mp4' }) : file
    const url = URL.createObjectURL(playBlob)
    video.src = url

    video.onloadedmetadata = async () => {
      try {
        const dur    = Math.min(video.duration, params.maxDuration)
        const srcW   = video.videoWidth  || 640
        const srcH   = video.videoHeight || 360
        const W      = Math.min(params.width, srcW)
        const H      = Math.round(srcH * (W / srcW))
        const maxFrames = Math.ceil(dur * params.fps)
        const step   = dur / maxFrames

        const canvas = document.createElement('canvas')
        canvas.width = W; canvas.height = H
        const ctx = canvas.getContext('2d')!

        // Capture frames
        const rawFrames: ImageData[] = []
        for (let i = 0; i < maxFrames; i++) {
          video.currentTime = i * step
          await new Promise<void>(res => {
            const fn = () => { video.removeEventListener('seeked', fn); res() }
            video.addEventListener('seeked', fn)
          })
          ctx.drawImage(video, 0, 0, W, H)

          // Optional visible watermark
          if (params.watermarkText) {
            const fontSize = Math.max(10, Math.round(W * 0.035))
            ctx.save()
            ctx.font = `bold ${fontSize}px sans-serif`
            ctx.globalAlpha = 0.55
            ctx.fillStyle = '#ffffff'
            ctx.shadowColor = '#000'
            ctx.shadowBlur = 3
            const tw = ctx.measureText(params.watermarkText).width
            ctx.fillText(params.watermarkText, W - tw - 6, H - 6)
            ctx.restore()
          }

          // Per-copy pixel variation: nudge 2 random pixels per frame so each copy
          // has a unique binary hash — prevents platform duplicate detection
          if (copyIndex > 0) {
            for (let v = 0; v < 2; v++) {
              const px = Math.floor(Math.random() * W)
              const py = Math.floor(Math.random() * H)
              const id = ctx.getImageData(px, py, 1, 1)
              const ch = (copyIndex + v) % 3
              id.data[ch] = Math.max(0, Math.min(255, id.data[ch] + (Math.random() > 0.5 ? 1 : -1)))
              ctx.putImageData(id, px, py)
            }
          }

          rawFrames.push(ctx.getImageData(0, 0, W, H))
          onProg(10 + Math.round((i / maxFrames) * 50), `Capturing frame ${i+1} / ${maxFrames}…`)
        }
        URL.revokeObjectURL(url)

        // Build palette from sample of all frames
        onProg(62, 'Building colour palette…')
        const totalPx = rawFrames.reduce((s, f) => s + f.data.length / 4, 0)
        const sampleN = Math.max(1, Math.ceil(totalPx / 60000))
        const samples: [number,number,number][] = []
        for (const f of rawFrames)
          for (let i = 0; i < f.data.length; i += sampleN * 4)
            samples.push([f.data[i], f.data[i+1], f.data[i+2]])

        const palColors = medianCut(samples, 8) // 2^8 = 256 colours
        const pal = new Uint8Array(256 * 3)
        for (let i = 0; i < Math.min(palColors.length, 256); i++) {
          pal[i*3] = palColors[i][0]; pal[i*3+1] = palColors[i][1]; pal[i*3+2] = palColors[i][2]
        }

        onProg(70, 'Building colour LUT…')
        const lut = buildColorLUT(pal)

        onProg(75, 'Quantising frames…')
        const frameIndices = rawFrames.map((f, fi) => {
          onProg(75 + Math.round((fi / rawFrames.length) * 18), `Dithering frame ${fi+1} / ${rawFrames.length}…`)
          return quantizeWithDither(f.data, lut, pal, W, H, params.dither)
        })

        onProg(95, 'Encoding GIF…')
        // Vary delay per copy so frame timing differs (another uniqueness vector)
        const delayCents = Math.round(100 / params.fps) + (copyIndex % 3)
        // Embed a unique comment in each GIF — invisible but changes binary hash
        const comment = `trackify-${Date.now().toString(36)}-c${copyIndex}-${Math.random().toString(36).slice(2, 8)}`
        resolve(buildGif(frameIndices, pal, W, H, delayCents, comment))
      } catch (e) {
        URL.revokeObjectURL(url)
        reject(e)
      }
    }
    video.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Failed to load video in browser')) }
  })
}

// ─── Core processing function ─────────────────────────────────────────────────

async function processOneFile(
  fileItem: FileItem,
  opts: SpooferOptions,
  copyIdx: number,
  onProg: (pct: number, msg: string) => void,
): Promise<{ blob: Blob; changes: string[]; outputName: string; isVideo: boolean }> {
  const changes: string[] = []
  let workFile = fileItem.file
  let mime     = workFile.type || 'image/jpeg'
  let ext      = fileItem.name.split('.').pop()?.toLowerCase() ?? 'jpg'

  // 0. Crop bottom watermark — must run first before EXIF/canvas ops
  //    Removes bottom 8%: covers OnlyFans, Fansly, Twitter, and similar platform overlays
  if (opts.cropWatermark && !['video/mp4', 'video/quicktime', 'video/x-m4v'].includes(mime) && ext !== 'gif') {
    onProg(5, 'Cropping bottom watermark…')
    const rawURL = URL.createObjectURL(workFile)
    const cropped = await cropBottomWatermark(rawURL, mime)
    URL.revokeObjectURL(rawURL)
    const croppedBlob = dataURLToBlob(cropped)
    workFile = new File([croppedBlob], fileItem.name, { type: mime })
    changes.push('Bottom 8% cropped (watermark removed)')
  }

  // 1. HEIC → JPEG
  if ((mime === 'image/heic' || mime === 'image/heif' || ext === 'heic' || ext === 'heif') && opts.convertHeic) {
    onProg(8, 'Converting HEIC → JPEG…')
    const heic2any = (await import('heic2any')).default
    const result   = await heic2any({ blob: workFile, toType: 'image/jpeg', quality: 0.92 })
    const converted = Array.isArray(result) ? result[0] : result
    workFile = new File([converted], fileItem.name.replace(/\.(heic|heif)$/i, '.jpg'), { type: 'image/jpeg' })
    mime = 'image/jpeg'; ext = 'jpg'
    changes.push('Converted HEIC → JPEG')
  }

  // 2. Video files
  const isVideo = VIDEO_TYPES.includes(mime) || ['mp4','mov','m4v'].includes(ext)
  if (isVideo) {
    // GIF conversion takes priority if enabled
    if (opts.convertToGif) {
      onProg(10, 'Converting video → GIF…')
      try {
        const gifBlob = await videoToGifAdvanced(workFile, DEFAULT_GIF_PARAMS, onProg)
        changes.push(`Converted to animated GIF (${DEFAULT_GIF_PARAMS.width}px, ${DEFAULT_GIF_PARAMS.fps}fps, dithered)`)
        const outputName = makeOutputName(fileItem.name, opts.filenameStyle, opts.customPrefix, copyIdx, opts.copies, 'gif')
        return { blob: gifBlob, changes, outputName, isVideo: false }
      } catch (e) {
        changes.push(`GIF conversion failed: ${e instanceof Error ? e.message : 'unknown'} — falling back to video`)
      }
    }
    // Strip MP4 metadata atoms + spoof container timestamps
    if (opts.spoofVideos) {
      onProg(35, 'Stripping MP4 metadata atoms…')
      try {
        const { blob: stripped, stripped: didStrip } = await stripMp4Metadata(workFile)
        workFile = new File([stripped], fileItem.name, { type: workFile.type })
        changes.push(didStrip ? 'MP4 metadata stripped (udta/meta atoms removed, content untouched)' : 'MP4 metadata: no metadata atoms found (file renamed only)')
      } catch { changes.push('Metadata strip failed — original video used') }
      // Spoof mvhd/tkhd container timestamps (not in udta/meta — need separate pass)
      onProg(60, 'Spoofing container timestamps…')
      try {
        const rawBuf = await workFile.arrayBuffer()
        const { result: ts, spoofed } = spoofMp4ContainerTimestamps(rawBuf)
        if (spoofed) {
          workFile = new File([ts], fileItem.name, { type: workFile.type })
          changes.push('Container timestamps randomized (mvhd/tkhd)')
        }
      } catch { /* non-fatal */ }
    }
    onProg(90, 'Finalizing…')
    const outputName = makeOutputName(fileItem.name, opts.filenameStyle, opts.customPrefix, copyIdx, opts.copies, ext)
    return { blob: workFile, changes, outputName, isVideo: true }
  }

  // 3. Read file as data URL (strip XMP for JPEG before parsing)
  onProg(15, 'Reading file…')
  const rawBuf = await workFile.arrayBuffer()
  let processedBuf = rawBuf
  if ((mime === 'image/jpeg' || mime === 'image/jpg') && opts.stripMetadata) {
    const { data: xmpOut, stripped: xmpFound } = stripXmpSegments(new Uint8Array(rawBuf))
    if (xmpFound) {
      processedBuf = xmpOut.buffer.slice(xmpOut.byteOffset, xmpOut.byteOffset + xmpOut.byteLength)
      changes.push('XMP metadata stripped (CreatorTool, DocumentID, etc.)')
    }
  }
  let dataURL  = arrayBufferToDataURL(processedBuf, mime)

  // 4. JPEG EXIF manipulation via piexifjs
  if ((mime === 'image/jpeg' || mime === 'image/jpg') && opts.stripMetadata) {
    onProg(30, 'Processing EXIF…')
    try {
      const piexif = (await import('piexifjs')).default
      let exif: ReturnType<typeof piexif.load>

      try { exif = piexif.load(dataURL) }
      catch {
        // No EXIF or corrupted — remove entirely
        dataURL = piexif.remove(dataURL)
        changes.push('EXIF removed (no existing EXIF found)')
        exif = { '0th': {}, Exif: {}, GPS: {}, Interop: {}, '1st': {}, thumbnail: null }
      }

      // Always clear embedded thumbnail (contains original device EXIF + small copy of image)
      exif['1st'] = {}
      exif.thumbnail = null

      // Strip GPS
      const hadGPS = Object.keys(exif.GPS ?? {}).length > 0
      exif.GPS = {}
      if (hadGPS) changes.push('GPS location stripped')

      // Spoof device
      if (opts.spoofDevice) {
        const dev = randomDeviceInfo()
        exif['0th'][piexif.ImageIFD.Make]  = dev.make
        exif['0th'][piexif.ImageIFD.Model] = dev.model
        // Remove serial numbers
        delete exif['Exif'][piexif.ExifIFD.CameraOwnerName]
        delete exif['Exif'][piexif.ExifIFD.BodySerialNumber]
        delete exif['Exif'][piexif.ExifIFD.LensSerialNumber]
        changes.push(`Device spoofed → ${dev.device}`)
      }

      // Randomize timestamps
      if (opts.randomizeTimestamps) {
        const d    = randomDateWithinDays(30)
        const dStr = formatExifDate(d)
        exif['0th'][piexif.ImageIFD.DateTime]          = dStr
        exif['Exif'][piexif.ExifIFD.DateTimeOriginal]   = dStr
        exif['Exif'][piexif.ExifIFD.DateTimeDigitized]  = dStr
        changes.push(`Timestamp → ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`)
      }

      // Strip software tag
      delete exif['0th'][piexif.ImageIFD.Software]
      delete exif['0th'][piexif.ImageIFD.Artist]
      delete exif['0th'][piexif.ImageIFD.Copyright]
      delete exif['Exif'][piexif.ExifIFD.UserComment]

      const exifBytes = piexif.dump(exif)
      dataURL         = piexif.insert(exifBytes, dataURL)
      if (opts.stripMetadata) changes.push('EXIF stripped/replaced')
    } catch (err) {
      changes.push(`EXIF processing skipped (${err instanceof Error ? err.message : 'unknown error'})`)
    }
  }

  // 5. PNG — redraw on canvas strips all metadata naturally
  if (mime === 'image/png') {
    onProg(40, 'Stripping PNG metadata…')
    dataURL = await redrawOnCanvas(dataURL, 'image/png', false)
    changes.push('PNG metadata stripped via canvas redraw')
  }

  // 6. High/Maximum — redraw to change hash
  if (opts.intensity === 'high' || opts.intensity === 'maximum') {
    onProg(60, 'Altering pixel data (hash change)…')
    dataURL = await redrawOnCanvas(dataURL, mime, true)
    changes.push('Pixel-level alteration applied (unique hash)')
  }

  // 7. Invisible watermark
  if (opts.invisibleWatermark) {
    onProg(75, 'Embedding invisible watermark…')
    dataURL = await addInvisibleWatermark(dataURL)
    changes.push('Invisible LSB watermark embedded')
  }

  onProg(92, 'Finalizing…')
  const blob       = dataURLToBlob(dataURL)
  const outputName = makeOutputName(fileItem.name, opts.filenameStyle, opts.customPrefix, copyIdx, opts.copies, ext)
  return { blob, changes, outputName, isVideo: false }
}

// ─── SynthID / AI Watermark Detection ────────────────────────────────────────

const AI_SOFTWARE_TAGS = [
  'stable diffusion', 'stablediffusion', 'diffusion', 'midjourney', 'dall-e', 'dalle',
  'comfyui', 'automatic1111', 'a1111', 'novelai', 'invokeai', 'dreamstudio',
  'adobe firefly', 'firefly', 'runway', 'leonardo', 'adobe photoshop generative',
  'bing image creator', 'canva ai', 'synthid', 'imagen', 'parti',
]

interface SynthIDSignal {
  name: string
  description: string
  weight: number      // 0-1, how much this contributes to overall score
  triggered: boolean
  detail?: string
}

interface SynthIDResult {
  score: number            // 0-100
  verdict: 'clean' | 'suspicious' | 'likely_watermarked'
  signals: SynthIDSignal[]
  processedAt: string
}

function readExifString(buf: ArrayBuffer): string {
  try {
    const view = new DataView(buf)
    const decoder = new TextDecoder('utf-8', { fatal: false })
    const bytes = new Uint8Array(buf)
    const text = decoder.decode(bytes.slice(0, Math.min(65536, bytes.length)))
    return text.toLowerCase()
  } catch { return '' }
}

async function analyzeSynthID(file: File): Promise<SynthIDResult> {
  const signals: SynthIDSignal[] = []

  // ─ 1. Metadata / EXIF AI software tag ─────────────────────────────────────
  const metadataSignal: SynthIDSignal = {
    name: 'AI Software Signature',
    description: 'Checks file metadata/EXIF for known AI generation tool names.',
    weight: 0.35,
    triggered: false,
  }
  try {
    const buf = await file.arrayBuffer()
    const raw = readExifString(buf)
    const found = AI_SOFTWARE_TAGS.find(tag => raw.includes(tag))
    if (found) {
      metadataSignal.triggered = true
      metadataSignal.detail = `Found tag: "${found}"`
    }
  } catch { /* ignore */ }
  signals.push(metadataSignal)

  // ─ 2. Load image to canvas for pixel analysis ──────────────────────────────
  // Resolve the pixel data out of the Promise so TypeScript can narrow the type
  const canvasResult = await new Promise<Uint8ClampedArray | null>(resolve => {
    const img = new Image()
    const objUrl = URL.createObjectURL(file)
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width  = Math.min(img.width,  512)
      canvas.height = Math.min(img.height, 512)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(objUrl)
      resolve(ctx.getImageData(0, 0, canvas.width, canvas.height).data)
    }
    img.onerror = () => { URL.revokeObjectURL(objUrl); resolve(null) }
    img.src = objUrl
  })
  const pixelData = canvasResult

  if (pixelData) {
    // ─ 3. LSB distribution entropy ─────────────────────────────────────────
    // Normal photos: LSBs are roughly 50/50 due to JPEG noise
    // SynthID / steganographic watermarks: LSBs can show subtle bias or pattern
    const lsbSignal: SynthIDSignal = {
      name: 'LSB Bit Pattern Anomaly',
      description: 'Analyzes least-significant bits of pixel values for steganographic watermark patterns.',
      weight: 0.25,
      triggered: false,
    }
    let lsbOnes = 0; let lsbTotal = 0
    for (let i = 0; i < pixelData.length; i += 4) {
      lsbOnes += (pixelData[i] & 1) + (pixelData[i+1] & 1) + (pixelData[i+2] & 1)
      lsbTotal += 3
    }
    const lsbRatio = lsbOnes / lsbTotal
    // SynthID tends to produce a ratio noticeably shifted from 0.5
    // Very clean 0.5 can also indicate intentional watermarking
    const lsbDeviation = Math.abs(lsbRatio - 0.5)
    if (lsbDeviation < 0.012) {
      lsbSignal.triggered = true
      lsbSignal.detail = `LSBs suspiciously uniform (ratio ${(lsbRatio * 100).toFixed(1)}% ones — near-perfect 50/50 is atypical for natural photos)`
    } else if (lsbDeviation > 0.08) {
      lsbSignal.triggered = true
      lsbSignal.detail = `LSB ratio skewed (${(lsbRatio * 100).toFixed(1)}% ones — strong bias can indicate structured embedding)`
    } else {
      lsbSignal.detail = `LSB ratio ${(lsbRatio * 100).toFixed(1)}% ones — within normal range`
    }
    signals.push(lsbSignal)

    // ─ 4. Pixel value distribution smoothness ──────────────────────────────
    // AI images (and watermarked images) often show very smooth histograms
    // compared to natural photos which have gaps and spikes
    const smoothSignal: SynthIDSignal = {
      name: 'Pixel Distribution Smoothness',
      description: 'AI-generated and watermarked images often have unnaturally smooth pixel value histograms.',
      weight: 0.20,
      triggered: false,
    }
    const hist = new Array(256).fill(0)
    for (let i = 0; i < pixelData.length; i += 4) {
      hist[pixelData[i]]++
      hist[pixelData[i+1]]++
      hist[pixelData[i+2]]++
    }
    // Count how many histogram bins are zero (natural photos have many empty bins due to JPEG)
    const zeroBins = hist.filter(v => v === 0).length
    const emptyRatio = zeroBins / 256
    if (emptyRatio < 0.05) {
      smoothSignal.triggered = true
      smoothSignal.detail = `Only ${zeroBins} empty histogram bins (${(emptyRatio * 100).toFixed(0)}%) — very full histogram suggests AI/watermarked image`
    } else {
      smoothSignal.detail = `${zeroBins} empty histogram bins (${(emptyRatio * 100).toFixed(0)}%) — within natural photo range`
    }
    signals.push(smoothSignal)

    // ─ 5. Color channel correlation ────────────────────────────────────────
    // AI images often show very high RGB channel correlation
    const corrSignal: SynthIDSignal = {
      name: 'Color Channel Correlation',
      description: 'AI-generated images often have unusually high correlation between R, G, B channels.',
      weight: 0.20,
      triggered: false,
    }
    const sampleCount = Math.min(pixelData.length / 4, 2000)
    const step = Math.floor((pixelData.length / 4) / sampleCount)
    let sumR = 0, sumG = 0, sumB = 0
    for (let i = 0; i < sampleCount; i++) {
      const idx = i * step * 4
      sumR += pixelData[idx]; sumG += pixelData[idx+1]; sumB += pixelData[idx+2]
    }
    const meanR = sumR / sampleCount, meanG = sumG / sampleCount, meanB = sumB / sampleCount
    let covRG = 0, varR = 0, varG = 0
    for (let i = 0; i < sampleCount; i++) {
      const idx = i * step * 4
      const dr = pixelData[idx] - meanR, dg = pixelData[idx+1] - meanG
      covRG += dr * dg; varR += dr * dr; varG += dg * dg
    }
    const corrRG = varR > 0 && varG > 0 ? covRG / Math.sqrt(varR * varG) : 0
    if (Math.abs(corrRG) > 0.97) {
      corrSignal.triggered = true
      corrSignal.detail = `R↔G correlation ${corrRG.toFixed(3)} — extremely high, typical of AI-generated or synthetically processed images`
    } else {
      corrSignal.detail = `R↔G correlation ${corrRG.toFixed(3)} — within normal range`
    }
    signals.push(corrSignal)
  }

  // ─ Calculate overall score ──────────────────────────────────────────────────
  const totalWeight = signals.reduce((s, sig) => s + sig.weight, 0)
  const triggeredWeight = signals.filter(s => s.triggered).reduce((s, sig) => s + sig.weight, 0)
  const score = Math.round((triggeredWeight / totalWeight) * 100)

  const verdict: SynthIDResult['verdict'] =
    score >= 60 ? 'likely_watermarked' :
    score >= 30 ? 'suspicious' :
    'clean'

  return { score, verdict, signals, processedAt: new Date().toISOString() }
}

// ─── Component ────────────────────────────────────────────────────────────────

const DEFAULT_OPTS: SpooferOptions = {
  intensity: 'medium', copies: 1, filenameStyle: 'original', customPrefix: '',
  stripMetadata: true, randomizeTimestamps: true, spoofDevice: true,
  convertHeic: true, spoofVideos: true, convertToGif: false, invisibleWatermark: false, cropWatermark: false,
}

export default function SpooferPage() {
  const [tab, setTab]             = useState<MainTab>('spoofer')
  const [files, setFiles]         = useState<FileItem[]>([])
  const [opts, setOpts]           = useState<SpooferOptions>({ ...DEFAULT_OPTS })
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress]   = useState<Record<string, FileProgress>>({})
  const [results, setResults]     = useState<ProcessedFile[]>([])
  const [history, setHistory]     = useState<HistorySession[]>([])
  const [dragging, setDragging]   = useState(false)
  const fileInputRef              = useRef<HTMLInputElement>(null)
  const cancelRef                 = useRef(false)
  const [exportDir, setExportDir] = useState<string | null>(null)
  const [streamSummary, setStreamSummary] = useState<{ saved: number; errors: number; dir: string } | null>(null)

  // GIF export state
  const [gifItems, setGifItems]             = useState<GifItem[]>([])
  const [gifDragging, setGifDragging]       = useState(false)
  const [gifExportingAll, setGifExportingAll] = useState(false)
  const gifInputRef                         = useRef<HTMLInputElement>(null)

  // SynthID detector state
  const [synthFile, setSynthFile]           = useState<File | null>(null)
  const [synthDragging, setSynthDragging]   = useState(false)
  const [synthRunning, setSynthRunning]     = useState(false)
  const [synthResult, setSynthResult]       = useState<SynthIDResult | null>(null)
  const synthInputRef                       = useRef<HTMLInputElement>(null)

  // Load history from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY)
      if (raw) setHistory(JSON.parse(raw) as HistorySession[])
    } catch {}
  }, [])

  const saveHistory = useCallback((session: HistorySession) => {
    setHistory(prev => {
      const next = [session, ...prev].slice(0, 10)
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)) } catch {}
      return next
    })
  }, [])

  const addGifFiles = useCallback((incoming: FileList | File[]) => {
    const accepted = Array.from(incoming).filter(f =>
      f.type === 'video/mp4' || f.type === 'video/quicktime' ||
      /\.(mp4|mov|m4v)$/i.test(f.name)
    )
    accepted.forEach(file => {
      const previewUrl = URL.createObjectURL(file)
      const baseName   = file.name.replace(/\.[^.]+$/, '')
      const vid = document.createElement('video')
      vid.preload = 'metadata'
      vid.onloadedmetadata = () => {
        const dur = isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 10
        const ar: [number, number] = [vid.videoWidth || 16, vid.videoHeight || 9]
        const item: GifItem = {
          id: `${file.name}-${file.size}-${Math.random()}`,
          file, videoDur: dur, videoAR: ar, previewUrl,
          params: { ...DEFAULT_GIF_PARAMS, maxDuration: Math.min(Math.ceil(dur), 60) },
          copies: 1, outputName: baseName, blobs: [],
          running: false, prog: null,
        }
        setGifItems(prev => [...prev, item])
        URL.revokeObjectURL(vid.src)
      }
      vid.onerror = () => {
        const item: GifItem = {
          id: `${file.name}-${file.size}-${Math.random()}`,
          file, videoDur: 0, videoAR: [16, 9], previewUrl,
          params: { ...DEFAULT_GIF_PARAMS },
          copies: 1, outputName: baseName, blobs: [],
          running: false, prog: null,
        }
        setGifItems(prev => [...prev, item])
      }
      vid.src = previewUrl
    })
  }, [])

  const updateGifItem = useCallback((id: string, patch: Partial<GifItem>) => {
    setGifItems(prev => prev.map(it => it.id === id ? { ...it, ...patch } : it))
  }, [])

  const removeGifItem = useCallback((id: string) => {
    setGifItems(prev => {
      const item = prev.find(it => it.id === id)
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl)
      return prev.filter(it => it.id !== id)
    })
  }, [])

  const runGifExportItem = useCallback(async (id: string) => {
    const item = gifItems.find(it => it.id === id)
    if (!item || item.running) return
    updateGifItem(id, { running: true, blobs: [], prog: { pct: 0, msg: 'Starting…' } })
    const blobs: Blob[] = []
    try {
      for (let c = 0; c < item.copies; c++) {
        const label = item.copies > 1 ? ` (copy ${c + 1}/${item.copies})` : ''
        const blob = await videoToGifAdvanced(
          item.file, item.params,
          (pct, msg) => updateGifItem(id, { prog: { pct: Math.round((c / item.copies) * 100 + pct / item.copies), msg: msg + label } }),
          c,
        )
        blobs.push(blob)
      }
      updateGifItem(id, { blobs, running: false, prog: null })
    } catch (err) {
      updateGifItem(id, { running: false, prog: null })
      alert(err instanceof Error ? err.message : 'GIF export failed')
    }
  }, [gifItems, updateGifItem])

  const runSynthID = useCallback(async () => {
    if (!synthFile || synthRunning) return
    setSynthRunning(true)
    setSynthResult(null)
    try {
      const result = await analyzeSynthID(synthFile)
      setSynthResult(result)
    } catch (err) {
      console.error('SynthID analysis failed', err)
    } finally {
      setSynthRunning(false)
    }
  }, [synthFile, synthRunning])

  const opt = <K extends keyof SpooferOptions>(k: K, v: SpooferOptions[K]) =>
    setOpts(prev => ({ ...prev, [k]: v }))

  // File handling
  const addFiles = useCallback((incoming: FileList | File[]) => {
    const arr = Array.from(incoming)
    const items: FileItem[] = arr.map(f => ({
      id: `${f.name}-${f.size}-${Math.random()}`, file: f,
      name: f.name, size: f.size, type: f.type || '',
    }))
    setFiles(prev => {
      const existing = new Set(prev.map(p => `${p.name}-${p.size}`))
      return [...prev, ...items.filter(i => !existing.has(`${i.name}-${i.size}`))]
    })
  }, [])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); setDragging(false)
    const dt = e.dataTransfer
    // Use items API when available — dataTransfer.files can return only 1 file in Electron
    const fileArray: File[] = dt.items && dt.items.length > 0
      ? Array.from(dt.items).filter(i => i.kind === 'file').map(i => i.getAsFile()).filter((f): f is File => f !== null)
      : Array.from(dt.files)
    if (fileArray.length) addFiles(fileArray)
  }, [addFiles])

  const removeFile = (id: string) => setFiles(prev => prev.filter(f => f.id !== id))
  const clearAll   = () => {
    setFiles([]); setProgress({})
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  // Processing
  const handleProcess = async () => {
    if (!files.length || processing) return
    cancelRef.current = false
    setProcessing(true)
    setStreamSummary(null)
    const initProgress: Record<string, FileProgress> = {}
    for (const f of files) initProgress[f.id] = { status: 'waiting', pct: 0, message: 'Waiting…' }
    setProgress(initProgress)

    const api          = typeof window !== 'undefined' ? window.electronAPI : undefined
    const streamMode   = !!(exportDir && api?.saveFileWithMtime)
    const hasCopies    = opts.copies > 1
    const allResults: ProcessedFile[] = []
    let savedCount = 0
    let errorCount = 0

    outer: for (const fileItem of files) {
      if (cancelRef.current) break
      for (let copy = 0; copy < opts.copies; copy++) {
        if (cancelRef.current) break outer
        const key = `${fileItem.id}_${copy}`
        setProgress(p => ({ ...p, [fileItem.id]: { status: 'processing', pct: 5, message: `Copy ${copy + 1}/${opts.copies}…` } }))
        try {
          const { blob, changes, outputName } = await processOneFile(
            fileItem, opts, copy,
            (pct, msg) => setProgress(p => ({ ...p, [fileItem.id]: { status: 'processing', pct, message: msg } })),
          )
          if (cancelRef.current) break outer
          if (streamMode) {
            const subfolder = hasCopies ? `Set_${copy + 1}` : undefined
            const dest      = subfolder ? `${exportDir}/${subfolder}/${outputName}` : `${exportDir}/${outputName}`
            const buf       = await blob.arrayBuffer()
            await api!.saveFileWithMtime!(dest, buf, Date.now())
            savedCount++
          } else {
            allResults.push({ id: key, originalName: fileItem.name, outputName, blob, changes, copyIndex: copy, platform: fileItem.type })
          }
        } catch (err) {
          errorCount++
          setProgress(p => ({ ...p, [fileItem.id]: { status: 'error', pct: 0, message: err instanceof Error ? err.message : 'Processing failed' } }))
        }
      }
      setProgress(p => ({ ...p, [fileItem.id]: { ...p[fileItem.id], status: 'done', pct: 100, message: 'Done' } }))
    }

    const wasCancelled = cancelRef.current
    cancelRef.current  = false
    setProcessing(false)
    if (streamMode) {
      setStreamSummary({ saved: savedCount, errors: errorCount, dir: exportDir! })
      setResults([])
      setTab('results')
    } else if (!wasCancelled || allResults.length > 0) {
      setResults(allResults)
      if (allResults.length > 0) setTab('results')
    }
    saveHistory({
      id: String(Date.now()), date: new Date().toISOString(),
      fileCount: files.length, outputCount: streamMode ? savedCount : allResults.length,
      settings: { intensity: opts.intensity, copies: opts.copies, stripMetadata: opts.stripMetadata, spoofDevice: opts.spoofDevice },
    })
  }

  const pickExportDir = async () => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined
    if (!api?.showOpenDialog) return
    const result = await api.showOpenDialog({ properties: ['openDirectory', 'createDirectory'], title: 'Choose Export Folder' })
    if (!result.canceled && result.filePaths[0]) setExportDir(result.filePaths[0])
  }

  const saveBlobToDir = async (blob: Blob, filename: string, mtime: number, subfolder?: string) => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined
    if (exportDir && api?.saveFileWithMtime) {
      const dest = subfolder ? `${exportDir}/${subfolder}/${filename}` : `${exportDir}/${filename}`
      const buf  = await blob.arrayBuffer()
      await api.saveFileWithMtime(dest, buf, mtime)
      return
    }
    await downloadBlobMaybeElectron(blob, filename, mtime)
  }

  const exportAllGifs = async () => {
    if (!gifItems.length || gifExportingAll) return
    setGifExportingAll(true)
    try {
      for (const item of gifItems) {
        let blobs = item.blobs

        // Export if not yet done
        if (blobs.length === 0 && !item.running) {
          updateGifItem(item.id, { running: true, blobs: [], prog: { pct: 0, msg: 'Starting…' } })
          const newBlobs: Blob[] = []
          try {
            for (let c = 0; c < item.copies; c++) {
              const label = item.copies > 1 ? ` (copy ${c + 1}/${item.copies})` : ''
              const blob = await videoToGifAdvanced(
                item.file, item.params,
                (pct, msg) => updateGifItem(item.id, { prog: { pct: Math.round((c / item.copies) * 100 + pct / item.copies), msg: msg + label } }),
                c,
              )
              newBlobs.push(blob)
            }
            updateGifItem(item.id, { blobs: newBlobs, running: false, prog: null })
            blobs = newBlobs
          } catch {
            updateGifItem(item.id, { running: false, prog: null })
            continue
          }
        }

        // Save/download each blob
        for (let i = 0; i < blobs.length; i++) {
          const filename = blobs.length > 1
            ? `${item.outputName}_copy${i + 1}.gif`
            : `${item.outputName}.gif`
          await saveBlobToDir(blobs[i], filename, Date.now())
        }
      }
    } finally {
      setGifExportingAll(false)
    }
  }

  const downloadAll = async () => {
    if (!results.length) return
    const hasCopies = results.some(r => r.copyIndex > 0)
    if (exportDir) {
      for (const r of results) {
        const subfolder = hasCopies ? `Set_${r.copyIndex + 1}` : undefined
        await saveBlobToDir(r.blob, r.outputName, Date.now(), subfolder)
      }
      return
    }
    const JSZip = (await import('jszip')).default
    const zip   = new JSZip()
    results.forEach(r => {
      const zipPath = hasCopies ? `Set_${r.copyIndex + 1}/${r.outputName}` : r.outputName
      zip.file(zipPath, r.blob)
    })
    const content = await zip.generateAsync({ type: 'blob' })
    await downloadBlobMaybeElectron(content, `trackify_spoofer_${Date.now()}.zip`)
  }

  const totalOutput = files.length * opts.copies
  const isElectron  = typeof window !== 'undefined' && !!window.electronAPI?.isElectron

  // ─── UI ─────────────────────────────────────────────────────────────────────

  const tabClass = (t: MainTab) =>
    `px-5 py-2.5 rounded-lg text-sm font-semibold transition-colors ${tab === t ? 'bg-purple-600 text-white' : 'text-gray-400 hover:text-white'}`

  const ic = 'w-full px-3 py-2.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-xl text-sm text-white focus:outline-none focus:border-purple-600'
  const chk = (v: boolean) => `w-4 h-4 rounded border transition-colors cursor-pointer flex items-center justify-center shrink-0 ${v ? 'bg-purple-600 border-purple-600' : 'border-[#2a2d3e] bg-[#0a0c12]'}`

  return (
    
      <main className="p-4 md:p-6 space-y-5">

        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-700/20 flex items-center justify-center">
              <Shield size={20} className="text-purple-400" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-white">Spoofer</h1>
              <p className="text-gray-500 text-sm mt-0.5">Strip & randomize image metadata — 100% in-browser, files never leave your device</p>
            </div>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 bg-green-500/10 border border-green-500/20 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
            <span className="text-green-400 text-xs font-medium">100% Private</span>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-1 w-fit">
          <button onClick={() => setTab('spoofer')} className={tabClass('spoofer')}><span className="flex items-center gap-2"><Shield size={14} />Spoofer</span></button>
          <button onClick={() => setTab('results')} className={tabClass('results')}>
            <span className="flex items-center gap-2"><Eye size={14} />Results {results.length > 0 && <span className="bg-purple-500 text-white text-xs rounded-full px-1.5 py-0.5 leading-none">{results.length}</span>}</span>
          </button>
          <button onClick={() => setTab('about')}   className={tabClass('about')}><span className="flex items-center gap-2"><Info size={14} />About</span></button>
          <button onClick={() => setTab('history')} className={tabClass('history')}><span className="flex items-center gap-2"><History size={14} />History {history.length > 0 && <span className="bg-[#1a1d2e] text-gray-400 text-xs rounded-full px-1.5 py-0.5 leading-none">{history.length}</span>}</span></button>
          <button onClick={() => setTab('synthid')} className={tabClass('synthid')}><span className="flex items-center gap-2"><ScanSearch size={14} />SynthID</span></button>
          <button onClick={() => setTab('gifexport')} className={tabClass('gifexport')}><span className="flex items-center gap-2"><Film size={14} />GIF Export</span></button>
          <button onClick={() => setTab('subreddit')} className={tabClass('subreddit')}><span className="flex items-center gap-2"><Search size={14} />Subreddit Finder</span></button>
        </div>

        {/* ── Export folder picker (Electron only, on output tabs) ─────── */}
        {isElectron && (tab === 'spoofer' || tab === 'results' || tab === 'gifexport') && (
          <div className="flex items-center gap-3 bg-[#0f1117] border border-[#1a1d2e] rounded-xl px-4 py-3">
            <div className="w-8 h-8 rounded-lg bg-purple-700/20 flex items-center justify-center shrink-0">
              <FolderOpen size={15} className="text-purple-400" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs text-gray-500 leading-none mb-0.5">Export folder</p>
              <p className="text-sm text-white truncate">{exportDir ?? 'Not set — files will be saved one by one'}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {exportDir && (
                <button onClick={() => setExportDir(null)} className="text-xs text-gray-500 hover:text-red-400 transition-colors px-2 py-1 rounded-lg hover:bg-red-500/10">
                  Clear
                </button>
              )}
              <button onClick={pickExportDir} className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-lg transition-colors">
                <FolderOpen size={13} />Choose Folder
              </button>
            </div>
          </div>
        )}

        {/* ── SPOOFER TAB ─────────────────────────────────────────────────── */}
        {tab === 'spoofer' && (
          <div className="grid grid-cols-5 gap-5 items-start">

            {/* Left: Upload + File List */}
            <div className="col-span-3 space-y-4">

              {/* Drop zone */}
              <div
                onDragOver={e => { e.preventDefault(); setDragging(true) }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`relative border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all duration-200 ${
                  dragging
                    ? 'border-purple-400 bg-purple-500/10 shadow-[0_0_30px_rgba(168,85,247,0.2)]'
                    : 'border-[#2a2d3e] bg-[#0f1117] hover:border-purple-600/50 hover:bg-purple-500/5 hover:shadow-[0_0_20px_rgba(168,85,247,0.1)]'
                }`}
              >
                <input ref={fileInputRef} type="file" multiple accept=".jpg,.jpeg,.png,.heic,.gif,.mov,.mp4"
                  onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = '' }} className="hidden" />
                <div className="flex flex-col items-center gap-3">
                  <div className={`w-14 h-14 rounded-2xl flex items-center justify-center transition-colors ${dragging ? 'bg-purple-500/30' : 'bg-purple-700/10'}`}>
                    <Upload size={24} className={dragging ? 'text-purple-300' : 'text-purple-500'} />
                  </div>
                  <div>
                    <p className="text-white font-semibold text-base">{dragging ? 'Drop files here' : 'Drag & drop files here'}</p>
                    <p className="text-gray-500 text-sm mt-1">or click to browse</p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-1.5 mt-1">
                    {['JPG', 'PNG', 'HEIC', 'GIF', 'MOV', 'MP4'].map(t => (
                      <span key={t} className="text-xs px-2 py-0.5 rounded-full bg-[#1a1d2e] text-gray-500 border border-[#2a2d3e]">{t}</span>
                    ))}
                  </div>
                </div>
              </div>

              {/* File list */}
              {files.length > 0 && (
                <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[#1a1d2e] flex items-center justify-between">
                    <span className="text-white font-semibold text-sm">{files.length} file{files.length !== 1 ? 's' : ''} selected</span>
                    <button onClick={clearAll} className="flex items-center gap-1.5 text-gray-500 hover:text-red-400 text-xs transition-colors">
                      <Trash2 size={12} />Clear all
                    </button>
                  </div>
                  <div className="divide-y divide-[#1a1d2e] max-h-64 overflow-y-auto">
                    {files.map(f => {
                      const isImg = IMAGE_TYPES.some(t => f.type.includes(t.split('/')[1]))
                      const isVid = VIDEO_TYPES.includes(f.type) || ['mp4','mov'].includes(f.name.split('.').pop()?.toLowerCase() ?? '')
                      const prog  = progress[f.id]
                      return (
                        <div key={f.id} className="px-5 py-3 flex items-center gap-3">
                          <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isVid ? 'bg-cyan-500/10' : 'bg-purple-500/10'}`}>
                            {isVid ? <Film size={14} className="text-cyan-400" /> : <FileImage size={14} className="text-purple-400" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-white text-sm font-medium truncate">{f.name}</p>
                            <p className="text-gray-500 text-xs">{fmtSize(f.size)} · {f.type || 'unknown'}</p>
                            {prog && prog.status !== 'waiting' && (
                              <div className="mt-1.5">
                                <div className="h-1 bg-[#1a1d2e] rounded-full overflow-hidden">
                                  <div className="h-full rounded-full transition-all duration-300"
                                    style={{
                                      width: `${prog.pct}%`,
                                      background: prog.status === 'error' ? '#ef4444' : prog.status === 'done' ? '#10b981' : 'linear-gradient(90deg,#a855f7,#06b6d4)',
                                    }} />
                                </div>
                                <p className={`text-xs mt-0.5 ${prog.status === 'error' ? 'text-red-400' : prog.status === 'done' ? 'text-green-400' : 'text-gray-500'}`}>
                                  {prog.message}
                                </p>
                              </div>
                            )}
                          </div>
                          {(!prog || prog.status === 'waiting') && (
                            <button onClick={() => removeFile(f.id)} className="p-1 text-gray-600 hover:text-red-400 transition-colors">
                              <X size={14} />
                            </button>
                          )}
                          {prog?.status === 'done'  && <Check size={14} className="text-green-400 shrink-0" />}
                          {prog?.status === 'error' && <AlertTriangle size={14} className="text-red-400 shrink-0" />}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Process / Stop buttons */}
              {files.length > 0 && (
                <div className="flex gap-2">
                  <button onClick={handleProcess} disabled={processing}
                    className="flex-1 py-3.5 rounded-xl font-bold text-white transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                    style={{ background: processing ? '#6d28d9' : 'linear-gradient(135deg, #9333ea, #06b6d4)' }}>
                    {processing
                      ? <><span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />Processing {totalOutput} file{totalOutput !== 1 ? 's' : ''}…</>
                      : <><Zap size={17} />Process {totalOutput} file{totalOutput !== 1 ? 's' : ''}</>}
                  </button>
                  {processing && (
                    <button onClick={() => { cancelRef.current = true }}
                      className="px-5 py-3.5 rounded-xl font-bold text-white bg-red-600 hover:bg-red-700 transition-colors flex items-center gap-2 shrink-0">
                      <X size={17} />Stop
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Right: Options */}
            <div className="col-span-2 space-y-4">

              {/* Intensity + Copies + Filename */}
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#1a1d2e]">
                  <h2 className="font-semibold text-white text-sm">Spoofing Options</h2>
                </div>
                <div className="p-5 space-y-4">

                  <div>
                    <label className="text-xs text-gray-400 mb-1.5 block">Intensity</label>
                    <select value={opts.intensity} onChange={e => opt('intensity', e.target.value as Intensity)} className={ic}>
                      <option value="low">Low — strip metadata only</option>
                      <option value="medium">Medium — strip + randomize timestamps</option>
                      <option value="high">High — strip + timestamps + pixel alteration</option>
                      <option value="maximum">Maximum — everything + unique hash per copy</option>
                    </select>
                    <p className="text-gray-600 text-xs mt-1">
                      {opts.intensity === 'low'     && 'Removes EXIF data. Fast and safe.'}
                      {opts.intensity === 'medium'  && 'Strips metadata + randomizes all dates.'}
                      {opts.intensity === 'high'    && 'All of the above + redraws image to change file hash.'}
                      {opts.intensity === 'maximum' && 'Maximum privacy: each copy gets a completely unique file hash.'}
                    </p>
                  </div>

                  <div>
                    <label className="text-xs text-gray-400 mb-1.5 block">Copies per file <span className="text-gray-600">(1–10)</span></label>
                    <input type="number" min={1} max={10} value={opts.copies}
                      onChange={e => opt('copies', Math.min(10, Math.max(1, parseInt(e.target.value) || 1)))}
                      className={ic} />
                    <p className="text-gray-600 text-xs mt-1">Each copy gets independently randomized metadata.</p>
                  </div>

                  <div>
                    <label className="text-xs text-gray-400 mb-1.5 block">Output Filename</label>
                    <select value={opts.filenameStyle} onChange={e => opt('filenameStyle', e.target.value as FilenameStyle)} className={ic}>
                      <option value="original">Original (keep filename)</option>
                      <option value="random">Random alphanumeric</option>
                      <option value="timestamp">Timestamp</option>
                      <option value="custom">Custom prefix</option>
                    </select>
                    {opts.filenameStyle === 'custom' && (
                      <input value={opts.customPrefix} onChange={e => opt('customPrefix', e.target.value)}
                        placeholder="prefix…" className={`${ic} mt-2`} />
                    )}
                  </div>
                </div>
              </div>

              {/* Checkboxes */}
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#1a1d2e]">
                  <h2 className="font-semibold text-white text-sm">Processing Options</h2>
                </div>
                <div className="p-5 space-y-3">
                  {([
                    ['stripMetadata',      'Strip metadata (EXIF, GPS, camera info)',    true],
                    ['randomizeTimestamps','Randomize timestamps (created, modified)',    true],
                    ['spoofDevice',        'Spoof device info (camera make & model)',     true],
                    ['convertHeic',        'Convert HEIC → JPEG',                        true],
                    ['spoofVideos',        'Process videos (metadata where possible)',    true],
                    ['convertToGif',       'Convert videos to GIF',                      false],
                    ['invisibleWatermark', 'Add invisible watermark (LSB steganography)', false],
                    ['cropWatermark',      'Auto-crop bottom watermark (OnlyFans, Fansly, etc.)', false],
                  ] as [keyof SpooferOptions, string, boolean][]).map(([key, label]) => (
                    <label key={key} className="flex items-start gap-3 cursor-pointer group">
                      <button
                        onClick={() => opt(key, !opts[key] as SpooferOptions[typeof key])}
                        className={chk(opts[key] as boolean)}
                      >
                        {opts[key] && <Check size={11} className="text-white" />}
                      </button>
                      <span className="text-gray-300 text-sm leading-tight group-hover:text-white transition-colors">{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Summary */}
              <div className="bg-purple-600/5 border border-purple-600/20 rounded-xl p-4">
                <p className="text-purple-300 text-xs font-semibold uppercase tracking-wider mb-2">Summary</p>
                <p className="text-gray-400 text-xs leading-relaxed">
                  {files.length} file{files.length !== 1 ? 's' : ''} → <span className="text-white font-semibold">{totalOutput}</span> output{totalOutput !== 1 ? 's' : ''} ·{' '}
                  <span className="capitalize">{opts.intensity}</span> intensity ·{' '}
                  {opts.stripMetadata && 'EXIF stripped · '}
                  {opts.spoofDevice && 'device spoofed · '}
                  {opts.randomizeTimestamps && 'timestamps randomized'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ── RESULTS TAB ─────────────────────────────────────────────────── */}
        {tab === 'results' && (
          <div className="space-y-4">
            {/* Stream-mode summary (shown after large folder exports) */}
            {streamSummary ? (
              <div className="bg-[#0f1117] border border-green-500/20 rounded-xl p-10 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-green-500/10 flex items-center justify-center mx-auto">
                  <Check size={28} className="text-green-400" />
                </div>
                <p className="text-white font-bold text-lg">{streamSummary.saved} file{streamSummary.saved !== 1 ? 's' : ''} saved</p>
                <p className="text-gray-400 text-sm break-all">{streamSummary.dir}</p>
                {streamSummary.errors > 0 && (
                  <p className="text-red-400 text-sm">{streamSummary.errors} file{streamSummary.errors !== 1 ? 's' : ''} failed — check file format or disk space.</p>
                )}
                <button onClick={() => { setStreamSummary(null); setTab('spoofer') }}
                  className="mt-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-xl transition-colors">
                  Process more files
                </button>
              </div>
            ) : results.length === 0 ? (
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-16 text-center">
                <Shield size={28} className="text-gray-700 mx-auto mb-3" />
                <p className="text-gray-500 font-semibold">No results yet</p>
                <p className="text-gray-600 text-sm mt-1">Upload files and click Process to see results here.</p>
              </div>
            ) : (
              <>
                {/* Header + Download All */}
                <div className="flex items-center justify-between">
                  <p className="text-white font-semibold">{results.length} file{results.length !== 1 ? 's' : ''} processed</p>
                  <button onClick={downloadAll}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold transition-colors">
                    <Archive size={15} />{isElectron && exportDir ? 'Export All to Folder' : 'Download All as ZIP'}
                  </button>
                </div>

                {/* Result cards */}
                <div className="space-y-3">
                  {results.map(r => (
                    <div key={r.id} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-2">
                            <span className="text-gray-500 text-xs">{r.originalName}</span>
                            <span className="text-gray-600">→</span>
                            <span className="text-white text-sm font-semibold truncate">{r.outputName}</span>
                            {r.copyIndex > 0 && (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-[#1a1d2e] text-gray-500 border border-[#2a2d3e]">copy {r.copyIndex + 1}</span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {r.changes.map((c, i) => (
                              <span key={i} className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-green-500/10 border border-green-500/20 text-green-300">
                                <Check size={10} />{c}
                              </span>
                            ))}
                          </div>
                          <p className="text-gray-600 text-xs mt-2">{fmtSize(r.blob.size)}</p>
                        </div>
                        <button onClick={() => saveBlobToDir(r.blob, r.outputName, Date.now(), results.some(x => x.copyIndex > 0) ? `Set_${r.copyIndex + 1}` : undefined)}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#1a1d2e] text-gray-400 hover:text-white hover:border-purple-600 text-xs font-medium transition-colors whitespace-nowrap shrink-0">
                          <Download size={13} />Download
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* ── ABOUT TAB ───────────────────────────────────────────────────── */}
        {tab === 'about' && (
          <div className="max-w-2xl space-y-5">
            <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-3 mb-2">
                <div className="w-9 h-9 rounded-xl bg-purple-700/20 flex items-center justify-center"><Shield size={17} className="text-purple-400" /></div>
                <h2 className="font-bold text-white text-lg">What is Spoofer?</h2>
              </div>
              <p className="text-gray-400 text-sm leading-relaxed">
                Spoofer removes and randomizes hidden metadata embedded in your image files. Every photo taken with a smartphone contains EXIF data — including the exact GPS coordinates where the photo was taken, the camera make & model, serial numbers, and precise timestamps.
              </p>
              <p className="text-gray-400 text-sm leading-relaxed">
                When you post content online, this metadata can reveal your location, your device, and your posting patterns. Spoofer strips this data entirely, replaces it with randomized values, and can even alter the pixel data to generate a unique file hash — making it harder to track that the same image was posted across multiple platforms.
              </p>

              <div className="border-t border-[#1a1d2e] pt-4">
                <h3 className="text-white font-semibold mb-3">Intensity Levels</h3>
                <div className="space-y-3">
                  {([
                    ['Low',     'Strips all EXIF metadata. Fast. Good for most use cases.'],
                    ['Medium',  'Strips metadata + replaces timestamps with random dates within the last 30 days.'],
                    ['High',    'All of the above + redraws the image on canvas, changing the file hash completely.'],
                    ['Maximum', 'All of the above + each copy gets independently randomized values ensuring every output file is unique.'],
                  ] as [string, string][]).map(([level, desc]) => (
                    <div key={level} className="flex gap-3">
                      <span className="text-purple-400 font-semibold text-sm w-20 shrink-0">{level}</span>
                      <p className="text-gray-400 text-sm">{desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#1a1d2e] pt-4">
                <h3 className="text-white font-semibold mb-3">Tips for Best Results</h3>
                <ul className="space-y-2">
                  {[
                    'Use High or Maximum intensity for content posted across multiple platforms.',
                    'Set Copies to 3–5 to generate unique versions for different platforms.',
                    'Use Timestamp filenames to make files look independently captured.',
                    'Enable "Spoof device info" to randomize the reported camera — different devices suggests different source material.',
                    'HEIC files (from iPhone) are converted to JPEG automatically, which strips iOS-specific metadata.',
                    'Video spoofing is limited in the browser — download our desktop app for full video metadata re-encoding.',
                  ].map((tip, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-gray-400">
                      <Check size={13} className="text-green-400 shrink-0 mt-0.5" />{tip}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex items-start gap-3 p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-xl">
              <AlertTriangle size={16} className="text-yellow-400 shrink-0 mt-0.5" />
              <p className="text-yellow-300 text-sm">
                <span className="font-semibold">For educational and privacy purposes only.</span> Use this tool to protect your personal privacy and content security. Files are processed entirely in your browser and never uploaded to any server.
              </p>
            </div>
          </div>
        )}

        {/* ── HISTORY TAB ─────────────────────────────────────────────────── */}
        {tab === 'history' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-white font-semibold">Last {history.length} sessions</p>
              {history.length > 0 && (
                <button
                  onClick={() => { setHistory([]); localStorage.removeItem(HISTORY_KEY) }}
                  className="flex items-center gap-1.5 text-gray-500 hover:text-red-400 text-xs transition-colors">
                  <Trash2 size={12} />Clear history
                </button>
              )}
            </div>
            {history.length === 0 ? (
              <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-12 text-center">
                <History size={24} className="text-gray-700 mx-auto mb-3" />
                <p className="text-gray-500 text-sm">No history yet. Process some files to see sessions here.</p>
                <p className="text-gray-600 text-xs mt-1">History is saved locally — never leaves your browser.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {history.map(h => (
                  <div key={h.id} className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl p-5 flex items-center gap-5">
                    <div className="w-10 h-10 rounded-xl bg-purple-700/10 flex items-center justify-center shrink-0">
                      <Shield size={17} className="text-purple-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-white font-semibold text-sm">{h.fileCount} file{h.fileCount !== 1 ? 's' : ''}</span>
                        <span className="text-gray-600">→</span>
                        <span className="text-purple-400 font-semibold text-sm">{h.outputCount} outputs</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full border capitalize ml-1 ${
                          h.settings.intensity === 'maximum' ? 'bg-red-500/10 text-red-400 border-red-500/20' :
                          h.settings.intensity === 'high'    ? 'bg-orange-500/10 text-orange-400 border-orange-500/20' :
                          h.settings.intensity === 'medium'  ? 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20' :
                          'bg-gray-500/10 text-gray-400 border-gray-500/20'
                        }`}>{h.settings.intensity}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {h.settings.copies > 1 && <span className="text-gray-500 text-xs">{h.settings.copies}x copies</span>}
                        {h.settings.stripMetadata && <span className="text-gray-600 text-xs">· EXIF stripped</span>}
                        {h.settings.spoofDevice   && <span className="text-gray-600 text-xs">· device spoofed</span>}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-gray-500 text-xs">{new Date(h.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>
                      <p className="text-gray-600 text-xs">{new Date(h.date).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── GIF EXPORT TAB ──────────────────────────────────────────────── */}
        {tab === 'gifexport' && (
          <div className="space-y-5">

            {/* Drop zone — always visible at top */}
            <div
              onDragOver={e => { e.preventDefault(); setGifDragging(true) }}
              onDragLeave={() => setGifDragging(false)}
              onDrop={e => { e.preventDefault(); setGifDragging(false); addGifFiles(e.dataTransfer.files) }}
              onClick={() => gifInputRef.current?.click()}
              className={`relative border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all duration-200 ${
                gifDragging ? 'border-pink-400 bg-pink-500/10' : 'border-[#2a2d3e] bg-[#0f1117] hover:border-pink-600/40 hover:bg-pink-500/5'
              }`}
            >
              <input ref={gifInputRef} type="file" accept=".mp4,.mov,.m4v" multiple
                onChange={e => { if (e.target.files?.length) addGifFiles(e.target.files); e.target.value = '' }}
                className="hidden" />
              <div className="flex flex-col items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-pink-700/10 flex items-center justify-center">
                  <Film size={22} className="text-pink-500" />
                </div>
                <div>
                  <p className="text-white font-semibold">Drop videos to convert to GIF</p>
                  <p className="text-gray-500 text-sm mt-1">MP4 · MOV · M4V &nbsp;·&nbsp; multiple files supported</p>
                </div>
              </div>
            </div>

            {/* Disclaimer */}
            <div className="flex items-start gap-2.5 p-3 bg-[#0f1117] border border-[#1a1d2e] rounded-xl">
              <Info size={13} className="text-gray-600 shrink-0 mt-0.5" />
              <p className="text-[11px] text-gray-600 leading-relaxed">
                GIF is limited to 256 colours per frame. Floyd-Steinberg dithering significantly improves quality.
                All processing runs 100% in your browser — no files are uploaded anywhere.
                High FPS or long duration will produce large files; check the estimate before exporting.
              </p>
            </div>

            {/* ── GIF & Video Editor ─────────────────────────────────────── */}
            <div className="border border-[#1a1d2e] rounded-2xl overflow-hidden">
              <div className="px-4 py-3 bg-[#0f1117] border-b border-[#1a1d2e] flex items-center gap-2">
                <Crop size={14} className="text-pink-500" />
                <span className="text-sm font-semibold text-white">GIF &amp; Video Editor</span>
                <span className="ml-auto text-[10px] text-gray-600">crop · trim · resize · speed · export</span>
              </div>
              <div className="p-4">
                <GifVideoEditor />
              </div>
            </div>

            {/* Apply-to-all toolbar — only when 2+ items */}
            {gifItems.length >= 2 && (() => {
              const first = gifItems[0]
              return (
                <div className="flex items-center gap-3 px-4 py-2.5 bg-pink-500/5 border border-pink-500/20 rounded-xl">
                  <span className="text-[11px] text-pink-400 font-medium shrink-0">Sync to all:</span>
                  <div className="flex flex-wrap gap-2">
                    {(['fps','width','dither','maxDuration','watermarkText'] as (keyof GifParams)[]).map(key => (
                      <button key={key}
                        onClick={() => setGifItems(prev => prev.map(it => ({ ...it, params: { ...it.params, [key]: first.params[key] } })))}
                        className="text-[10px] px-2.5 py-1 rounded-lg border border-pink-500/30 text-pink-300 hover:bg-pink-500/20 transition-colors capitalize">
                        {key === 'fps' ? `${first.params.fps}fps` : key === 'width' ? `${first.params.width}px` : key === 'dither' ? (first.params.dither ? 'dither on' : 'dither off') : key === 'maxDuration' ? `${first.params.maxDuration}s` : 'watermark'}
                      </button>
                    ))}
                    <button
                      onClick={() => setGifItems(prev => prev.map(it => ({ ...it, copies: first.copies })))}
                      className="text-[10px] px-2.5 py-1 rounded-lg border border-pink-500/30 text-pink-300 hover:bg-pink-500/20 transition-colors">
                      {first.copies}× copies
                    </button>
                    <button
                      onClick={() => setGifItems(prev => prev.map(it => ({ ...it, params: { ...it.params, ...first.params }, copies: first.copies })))}
                      className="text-[10px] px-2.5 py-1 rounded-lg bg-pink-600/30 border border-pink-500/40 text-pink-200 hover:bg-pink-600/50 transition-colors font-semibold">
                      All settings
                    </button>
                  </div>
                </div>
              )
            })()}

            {/* Clear All + Export All toolbar */}
            {gifItems.length > 0 && (
              <div className="flex items-center justify-between gap-3 px-1">
                <span className="text-xs text-gray-500">
                  {gifItems.length} video{gifItems.length !== 1 ? 's' : ''} queued
                  {gifItems.filter(it => it.blobs.length > 0).length > 0 && (
                    <span className="text-green-400 ml-2">· {gifItems.filter(it => it.blobs.length > 0).length} exported</span>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      gifItems.forEach(it => { if (it.previewUrl) URL.revokeObjectURL(it.previewUrl) })
                      setGifItems([])
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-gray-500 hover:text-red-400 border border-[#1a1d2e] hover:border-red-500/30 rounded-lg transition-all"
                  >
                    <Trash2 size={11} />Clear All
                  </button>
                  <button
                    onClick={exportAllGifs}
                    disabled={gifExportingAll || gifItems.every(it => it.running)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-pink-600 hover:bg-pink-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-all"
                  >
                    {gifExportingAll
                      ? <><RefreshCw size={11} className="animate-spin" />Exporting…</>
                      : <><Download size={11} />{exportDir ? 'Export All to Folder' : 'Export All'}</>
                    }
                  </button>
                </div>
              </div>
            )}

            {/* Per-video cards */}
            {gifItems.length > 0 && (
              <div className="space-y-4">
                {gifItems.map(item => {
                  const dur       = item.videoDur > 0 ? Math.min(item.videoDur, item.params.maxDuration) : item.params.maxDuration
                  const est       = estimateGifSize(item.params.fps, item.params.width, dur, item.videoAR[0], item.videoAR[1])
                  const estFrames = Math.ceil(dur * item.params.fps)
                  const outH      = Math.round(item.params.width * item.videoAR[1] / item.videoAR[0])
                  const maxDurSlider = item.videoDur > 0 ? Math.min(Math.ceil(item.videoDur), 60) : 60
                  return (
                    <div key={item.id} className="bg-[#0f1117] border border-[#1a1d2e] rounded-2xl overflow-hidden">

                      {/* ── Landscape: preview left, settings right ── */}
                      <div className="flex flex-col md:flex-row">

                        {/* Left — compact video preview */}
                        <div className="md:w-48 shrink-0 bg-black flex items-center justify-center relative" style={{ minHeight: 130 }}>
                          {item.previewUrl ? (
                            <video
                              src={item.previewUrl}
                              className="w-full object-contain"
                              style={{ maxHeight: 130 }}
                              muted loop playsInline
                              onMouseEnter={e => (e.currentTarget as HTMLVideoElement).play()}
                              onMouseLeave={e => { const v = e.currentTarget as HTMLVideoElement; v.pause(); v.currentTime = 0 }}
                            />
                          ) : (
                            <Film size={28} className="text-gray-700" />
                          )}
                          <button
                            onClick={() => removeGifItem(item.id)}
                            className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/70 hover:bg-red-600 flex items-center justify-center transition-colors">
                            <X size={10} className="text-white" />
                          </button>
                          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 to-transparent px-2 py-1.5">
                            <p className="text-white text-[10px] font-semibold truncate">{item.file.name}</p>
                            <p className="text-gray-400 text-[9px]">{fmtSize(item.file.size)}{item.videoDur > 0 ? ` · ${item.videoDur.toFixed(1)}s` : ''}</p>
                          </div>
                        </div>

                        {/* Right — settings grid */}
                        <div className="flex-1 p-3 border-t md:border-t-0 md:border-l border-[#1a1d2e] space-y-3">

                          {/* Row 1: FPS + Width */}
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[10px] text-gray-500 font-medium">FPS</label>
                                <span className="text-pink-400 text-[10px] font-bold">{item.params.fps}fps</span>
                              </div>
                              <div className="flex gap-1">
                                {[8, 12, 15, 20, 24, 30].map(f => (
                                  <button key={f}
                                    onClick={() => updateGifItem(item.id, { params: { ...item.params, fps: f } })}
                                    className={`flex-1 py-1 rounded text-[10px] font-semibold border transition-all ${
                                      item.params.fps === f ? 'bg-pink-600 border-pink-600 text-white' : 'border-[#2a2d3e] text-gray-500 hover:text-white'
                                    }`}>{f}</button>
                                ))}
                              </div>
                            </div>
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[10px] text-gray-500 font-medium">Width</label>
                                <span className="text-pink-400 text-[10px] font-bold">{item.params.width}×{outH}</span>
                              </div>
                              <div className="flex gap-1">
                                {[320, 480, 640].map(w => (
                                  <button key={w}
                                    onClick={() => updateGifItem(item.id, { params: { ...item.params, width: w } })}
                                    className={`flex-1 py-1 rounded text-[10px] font-semibold border transition-all ${
                                      item.params.width === w ? 'bg-pink-600 border-pink-600 text-white' : 'border-[#2a2d3e] text-gray-500 hover:text-white'
                                    }`}>{w}</button>
                                ))}
                              </div>
                            </div>
                          </div>

                          {/* Row 2: Duration + Dithering */}
                          <div className="grid grid-cols-2 gap-3 items-center">
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[10px] text-gray-500 font-medium">Duration</label>
                                <span className="text-pink-400 text-[10px] font-bold">
                                  {item.params.maxDuration}s
                                  {item.videoDur > item.params.maxDuration && <span className="text-yellow-500/70"> (trim)</span>}
                                </span>
                              </div>
                              <input type="range" min={1} max={maxDurSlider} step={1}
                                value={item.params.maxDuration}
                                onChange={e => updateGifItem(item.id, { params: { ...item.params, maxDuration: Number(e.target.value) } })}
                                className="w-full accent-pink-500" />
                              <div className="flex justify-between text-[9px] text-gray-700 mt-0.5">
                                <span>1s</span><span>{maxDurSlider}s</span>
                              </div>
                            </div>
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] text-gray-500 font-medium">Dithering</span>
                                <button
                                  onClick={() => updateGifItem(item.id, { params: { ...item.params, dither: !item.params.dither } })}
                                  className={`w-8 h-4 rounded-full transition-colors relative ${item.params.dither ? 'bg-pink-600' : 'bg-[#2a2d3e]'}`}>
                                  <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all ${item.params.dither ? 'left-[calc(100%-14px)]' : 'left-0.5'}`} />
                                </button>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] text-gray-500 font-medium">Copies</span>
                                <div className="flex gap-1">
                                  {[1, 2, 3, 4, 5].map(n => (
                                    <button key={n}
                                      onClick={() => updateGifItem(item.id, { copies: n })}
                                      className={`w-6 h-6 rounded text-[10px] font-bold border transition-all ${
                                        item.copies === n ? 'bg-pink-600 border-pink-600 text-white' : 'border-[#2a2d3e] text-gray-500 hover:text-white'
                                      }`}>{n}</button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Row 3: Output filename + watermark */}
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="text-[10px] text-gray-500 font-medium block mb-1">Output filename</label>
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={item.outputName}
                                  onChange={e => updateGifItem(item.id, { outputName: e.target.value || item.file.name.replace(/\.[^.]+$/, '') })}
                                  className="flex-1 px-2 py-1 bg-[#0a0c12] border border-[#2a2d3e] rounded text-[10px] text-white focus:outline-none focus:border-pink-600 min-w-0"
                                />
                                <span className="text-gray-600 text-[10px] shrink-0">.gif</span>
                              </div>
                            </div>
                            <div>
                              <label className="text-[10px] text-gray-500 font-medium block mb-1">Watermark text <span className="text-gray-700">(optional)</span></label>
                              <input
                                type="text"
                                placeholder="e.g. @handle"
                                value={item.params.watermarkText}
                                onChange={e => updateGifItem(item.id, { params: { ...item.params, watermarkText: e.target.value } })}
                                className="w-full px-2 py-1 bg-[#0a0c12] border border-[#2a2d3e] rounded text-[10px] text-white focus:outline-none focus:border-pink-600 placeholder-gray-700"
                              />
                            </div>
                          </div>

                          {item.copies > 1 && (
                            <p className="text-[10px] text-pink-400/70">
                              Each copy gets unique pixel variations + different frame timing so platforms can&apos;t detect them as duplicates.
                            </p>
                          )}
                        </div>
                      </div>

                      {/* ── Bottom: estimate + progress + actions ── */}
                      <div className="border-t border-[#1a1d2e] px-4 py-3 space-y-2.5">

                        {/* Size estimate */}
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-[9px] text-gray-700 uppercase tracking-widest shrink-0">{estFrames} frames</span>
                          {[
                            { label: 'Best', value: est.low, color: 'text-green-400', bg: 'bg-green-500/10' },
                            { label: 'Typical', value: est.typical, color: 'text-yellow-400', bg: 'bg-yellow-500/10' },
                            { label: 'Worst', value: est.high, color: 'text-red-400', bg: 'bg-red-500/10' },
                          ].map(s => (
                            <div key={s.label} className={`${s.bg} rounded px-2 py-1 flex items-center gap-1`}>
                              <span className={`text-[11px] font-bold ${s.color}`}>{s.value}</span>
                              <span className="text-[9px] text-gray-600">{s.label}</span>
                            </div>
                          ))}
                          <div className="flex items-center gap-1 text-[9px] text-orange-400/60 ml-auto">
                            <AlertTriangle size={9} /><span>Reddit ideal &lt;10 MB</span>
                          </div>
                        </div>

                        {/* Progress bar */}
                        {item.prog && (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="text-gray-400 truncate mr-2">{item.prog.msg}</span>
                              <span className="text-pink-400 font-bold shrink-0">{item.prog.pct}%</span>
                            </div>
                            <div className="h-1.5 bg-[#0a0c12] rounded-full overflow-hidden">
                              <div className="h-full bg-pink-500 rounded-full transition-all duration-200" style={{ width: `${item.prog.pct}%` }} />
                            </div>
                          </div>
                        )}

                        {/* Action row */}
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <button
                            onClick={() => runGifExportItem(item.id)}
                            disabled={item.running}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold transition-all">
                            {item.running
                              ? <><RefreshCw size={11} className="animate-spin" />Exporting…</>
                              : <><Film size={11} />{item.blobs.length > 0 ? 'Re-export' : `Export${item.copies > 1 ? ` ${item.copies} GIFs` : ' GIF'}`}</>
                            }
                          </button>

                          {item.blobs.length > 0 && !item.running && item.blobs.map((b, bi) => (
                            <button key={bi}
                              onClick={() => saveBlobToDir(b, `${item.outputName}${item.blobs.length > 1 ? `_${bi + 1}` : ''}.gif`, Date.now())}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-700 hover:bg-green-600 text-white text-xs font-semibold transition-colors">
                              <Download size={11} />
                              {item.blobs.length > 1 ? `#${bi + 1} ` : ''}{fmtSize(b.size)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {gifItems.length === 0 && (
              <div className="text-center py-6 text-gray-600 text-sm">
                Drop a video above to get started.
              </div>
            )}

          </div>
        )}

        {/* ── SUBREDDIT FINDER TAB ────────────────────────────────────────── */}
        {tab === 'subreddit' && (
          <div className="max-w-4xl space-y-5">
            <div className="flex items-start gap-3 p-4 bg-purple-500/10 border border-purple-500/20 rounded-xl">
              <Search size={16} className="text-purple-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-purple-300 text-sm font-semibold">Subreddit Finder</p>
                <p className="text-purple-400/70 text-xs mt-1 leading-relaxed">
                  Search by niche to find relevant subreddits. Checks posting rules, verification requirements, member count, and activity. Claude ranks each subreddit for posting potential.
                </p>
              </div>
            </div>
            <SubredditFinder />
          </div>
        )}

        {/* ── SYNTHID TAB ─────────────────────────────────────────────────── */}
        {tab === 'synthid' && (
          <div className="max-w-2xl space-y-5">

            {/* Info banner */}
            <div className="flex items-start gap-3 p-4 bg-cyan-500/10 border border-cyan-500/20 rounded-xl">
              <ScanSearch size={16} className="text-cyan-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-cyan-300 text-sm font-semibold">SynthID & AI Watermark Detector</p>
                <p className="text-cyan-400/70 text-xs mt-1 leading-relaxed">
                  Analyzes images for signs of AI-generation watermarks (SynthID, steganographic LSB patterns, metadata signatures, and pixel statistics). All processing is 100% in-browser.
                </p>
              </div>
            </div>

            {/* Drop zone */}
            <div
              onDragOver={e => { e.preventDefault(); setSynthDragging(true) }}
              onDragLeave={() => setSynthDragging(false)}
              onDrop={e => {
                e.preventDefault(); setSynthDragging(false)
                const f = e.dataTransfer.files[0]
                if (f && (f.type.startsWith('image/') || f.name.match(/\.(jpg|jpeg|png|gif|webp)$/i))) {
                  setSynthFile(f); setSynthResult(null)
                }
              }}
              onClick={() => synthInputRef.current?.click()}
              className={`relative border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all duration-200 ${
                synthDragging
                  ? 'border-cyan-400 bg-cyan-500/10'
                  : synthFile
                  ? 'border-cyan-600/40 bg-cyan-500/5'
                  : 'border-[#2a2d3e] bg-[#0f1117] hover:border-cyan-600/40 hover:bg-cyan-500/5'
              }`}
            >
              <input
                ref={synthInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.gif,.webp"
                onChange={e => {
                  const f = e.target.files?.[0]
                  if (f) { setSynthFile(f); setSynthResult(null) }
                }}
                className="hidden"
              />
              {synthFile ? (
                <div className="flex flex-col items-center gap-2">
                  <div className="w-12 h-12 rounded-xl bg-cyan-500/20 flex items-center justify-center">
                    <FileImage size={22} className="text-cyan-400" />
                  </div>
                  <p className="text-white font-semibold text-sm">{synthFile.name}</p>
                  <p className="text-gray-500 text-xs">{fmtSize(synthFile.size)} · Click to change</p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-14 h-14 rounded-2xl bg-cyan-700/10 flex items-center justify-center">
                    <ScanSearch size={24} className="text-cyan-500" />
                  </div>
                  <div>
                    <p className="text-white font-semibold">Drop an image to analyze</p>
                    <p className="text-gray-500 text-sm mt-1">JPG, PNG, GIF, WebP supported</p>
                  </div>
                </div>
              )}
            </div>

            {/* Analyze button */}
            <button
              onClick={runSynthID}
              disabled={!synthFile || synthRunning}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all"
            >
              {synthRunning ? (
                <><RefreshCw size={15} className="animate-spin" />Analyzing…</>
              ) : (
                <><ScanSearch size={15} />Analyze for AI Watermarks</>
              )}
            </button>

            {/* Results */}
            {synthResult && (
              <div className="space-y-4">

                {/* Verdict card */}
                <div className={`rounded-xl p-5 border ${
                  synthResult.verdict === 'likely_watermarked' ? 'bg-red-500/10 border-red-500/25' :
                  synthResult.verdict === 'suspicious'         ? 'bg-yellow-500/10 border-yellow-500/25' :
                  'bg-green-500/10 border-green-500/25'
                }`}>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                        synthResult.verdict === 'likely_watermarked' ? 'bg-red-500/20' :
                        synthResult.verdict === 'suspicious'         ? 'bg-yellow-500/20' :
                        'bg-green-500/20'
                      }`}>
                        {synthResult.verdict === 'clean'
                          ? <Check size={18} className="text-green-400" />
                          : <AlertTriangle size={18} className={synthResult.verdict === 'likely_watermarked' ? 'text-red-400' : 'text-yellow-400'} />
                        }
                      </div>
                      <div>
                        <p className={`font-bold text-base ${
                          synthResult.verdict === 'likely_watermarked' ? 'text-red-300' :
                          synthResult.verdict === 'suspicious'         ? 'text-yellow-300' :
                          'text-green-300'
                        }`}>
                          {synthResult.verdict === 'likely_watermarked' ? 'Likely Watermarked / AI-Generated' :
                           synthResult.verdict === 'suspicious'         ? 'Suspicious — Further Review Advised' :
                           'No Watermark Detected'}
                        </p>
                        <p className="text-gray-500 text-xs mt-0.5">{synthFile?.name}</p>
                      </div>
                    </div>
                    {/* Score gauge */}
                    <div className="flex flex-col items-center shrink-0">
                      <span className={`text-3xl font-bold tabular-nums ${
                        synthResult.score >= 60 ? 'text-red-400' :
                        synthResult.score >= 30 ? 'text-yellow-400' :
                        'text-green-400'
                      }`}>{synthResult.score}</span>
                      <span className="text-xs text-gray-500">/ 100</span>
                    </div>
                  </div>

                  {/* Score bar */}
                  <div className="h-2 bg-[#0f1117] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${
                        synthResult.score >= 60 ? 'bg-red-500' :
                        synthResult.score >= 30 ? 'bg-yellow-500' :
                        'bg-green-500'
                      }`}
                      style={{ width: `${synthResult.score}%` }}
                    />
                  </div>
                </div>

                {/* Signal breakdown */}
                <div className="bg-[#0f1117] border border-[#1a1d2e] rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#1a1d2e]">
                    <p className="text-white font-semibold text-sm">Signal Breakdown</p>
                  </div>
                  <div className="divide-y divide-[#1a1d2e]">
                    {synthResult.signals.map((sig, i) => (
                      <div key={i} className="px-4 py-3 flex items-start gap-3">
                        <div className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                          sig.triggered ? 'bg-red-500/20' : 'bg-green-500/10'
                        }`}>
                          {sig.triggered
                            ? <AlertTriangle size={11} className="text-red-400" />
                            : <Check size={11} className="text-green-400" />
                          }
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium text-white">{sig.name}</p>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ${
                              sig.triggered
                                ? 'bg-red-500/10 text-red-400 border-red-500/20'
                                : 'bg-green-500/10 text-green-400 border-green-500/20'
                            }`}>
                              {sig.triggered ? 'triggered' : 'clear'}
                            </span>
                            <span className="text-[10px] text-gray-600 ml-auto">{Math.round(sig.weight * 100)}% weight</span>
                          </div>
                          <p className="text-xs text-gray-500 mt-0.5">{sig.description}</p>
                          {sig.detail && (
                            <p className={`text-xs mt-1 ${sig.triggered ? 'text-red-400/80' : 'text-gray-600'}`}>{sig.detail}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Disclaimer */}
                <div className="flex items-start gap-2.5 p-3 bg-[#0f1117] border border-[#1a1d2e] rounded-xl">
                  <Info size={13} className="text-gray-600 shrink-0 mt-0.5" />
                  <p className="text-xs text-gray-600 leading-relaxed">
                    This is a heuristic analysis. Definitive SynthID verification requires Google&apos;s private model. Use results as a guide, not a guarantee. Natural photos can trigger some signals under unusual conditions.
                  </p>
                </div>

                {/* Re-analyze button */}
                <button
                  onClick={() => { setSynthFile(null); setSynthResult(null) }}
                  className="flex items-center gap-2 text-sm text-gray-500 hover:text-white transition-colors"
                >
                  <X size={13} />Clear and analyze another image
                </button>
              </div>
            )}
          </div>
        )}

      </main>

  )
}
