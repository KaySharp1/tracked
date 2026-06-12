'use client'

import { useState, useRef, useCallback, useEffect } from 'react'
import {
  Upload, Crop, Scissors, Maximize2, Gauge, Film, ImagePlay,
  Download, RefreshCw, Lock, Unlock, ChevronDown, ChevronRight, X,
} from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────

interface CropRect { x: number; y: number; w: number; h: number }

interface EditorState {
  file:         File | null
  previewUrl:   string | null
  videoDur:     number
  srcW:         number
  srcH:         number
  crop:         CropRect
  trim:         { inPoint: number; outPoint: number }
  resizeW:      number
  resizeH:      number
  aspectLocked: boolean
  speed:        number
  fps:          number
  outputName:   string
  format:       'gif' | 'mp4'
}

interface Progress { pct: number; msg: string }

type Section = 'crop' | 'trim' | 'resize' | 'speed' | null
type CropMode = 'draw' | 'move'

interface AspectPreset { label: string; w: number; h: number }

// ─── Constants ────────────────────────────────────────────────────────────────

const ASPECT_PRESETS: AspectPreset[] = [
  { label: '9:16', w: 9,  h: 16 },
  { label: '1:1',  w: 1,  h: 1  },
  { label: '4:5',  w: 4,  h: 5  },
  { label: '16:9', w: 16, h: 9  },
]

const INITIAL_STATE: EditorState = {
  file: null, previewUrl: null, videoDur: 0,
  srcW: 1920, srcH: 1080,
  crop: { x: 0, y: 0, w: 1, h: 1 },
  trim: { inPoint: 0, outPoint: 0 },
  resizeW: 480, resizeH: 270,
  aspectLocked: true,
  speed: 1,
  fps: 15,
  outputName: 'edited',
  format: 'gif',
}

// ─── ffmpeg singleton ─────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _ffmpeg: any = null
let _ffmpegLoading: Promise<unknown> | null = null

async function getFFmpeg(onLog?: (m: string) => void) {
  if (_ffmpeg) return _ffmpeg
  if (_ffmpegLoading) return _ffmpegLoading

  _ffmpegLoading = (async () => {
    const { FFmpeg }    = await import('@ffmpeg/ffmpeg')
    const { toBlobURL } = await import('@ffmpeg/util')
    const ff = new FFmpeg()
    if (onLog) ff.on('log', ({ message }: { message: string }) => onLog(message))

    // Load from /public/ffmpeg — local files, no CDN, works in Electron
    const base = window.location.origin + '/ffmpeg'
    await ff.load({
      coreURL: await toBlobURL(`${base}/ffmpeg-core.js`,   'text/javascript'),
      wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
    })
    _ffmpeg = ff
    return ff
  })()

  return _ffmpegLoading
}

// ─── Filter builder ───────────────────────────────────────────────────────────

function buildFFmpegArgs(state: EditorState, inputExt: string): string[] {
  const { srcW, srcH, crop, trim, resizeW, resizeH, speed, fps, format } = state
  const cX = Math.round(crop.x * srcW) & ~1
  const cY = Math.round(crop.y * srcH) & ~1
  const cW = Math.max(2, Math.round(crop.w * srcW) & ~1)
  const cH = Math.max(2, Math.round(crop.h * srcH) & ~1)
  const rW = Math.max(2, resizeW & ~1)
  const rH = Math.max(2, resizeH & ~1)
  const dur = trim.outPoint - trim.inPoint

  const cropF  = `crop=${cW}:${cH}:${cX}:${cY}`
  const scaleF = `scale=${rW}:${rH}:flags=lanczos`
  const spdF   = `setpts=${(1 / speed).toFixed(4)}*PTS`

  const seekArgs: string[] = dur > 0.01
    ? ['-ss', trim.inPoint.toFixed(3), '-t', dur.toFixed(3)]
    : []

  const inputFile = `input${inputExt}`

  if (format === 'gif') {
    const vf = [
      cropF, scaleF, spdF, `fps=${fps}`,
      `split[s0][s1];[s0]palettegen=max_colors=256:stats_mode=diff[p];[s1][p]paletteuse=dither=sierra2_4a`,
    ].join(',')
    return [...seekArgs, '-i', inputFile, '-vf', vf, '-loop', '0', 'output.gif']
  } else {
    const vf = [cropF, scaleF, spdF].join(',')
    const atempo = speed <= 2
      ? `atempo=${speed.toFixed(2)}`
      : `atempo=2.0,atempo=${(speed / 2).toFixed(2)}`
    const isGifSrc = inputExt === '.gif'
    const audioArgs: string[] = isGifSrc
      ? ['-an']
      : ['-af', atempo, '-c:a', 'aac', '-b:a', '128k']
    return [
      ...seekArgs, '-i', inputFile,
      '-vf', vf,
      '-c:v', 'libx264', '-preset', 'fast', '-crf', '23',
      ...audioArgs,
      '-movflags', 'faststart',
      'output.mp4',
    ]
  }
}

// ─── Canvas draw helper ───────────────────────────────────────────────────────

function drawCropOverlay(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  crop: CropRect,
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width: cW, height: cH } = canvas
  ctx.clearRect(0, 0, cW, cH)

  // Draw video frame
  ctx.drawImage(video, 0, 0, cW, cH)

  // Dim outside
  ctx.fillStyle = 'rgba(0,0,0,0.55)'
  ctx.fillRect(0, 0, cW, cH)

  // Show crop window
  const rx = crop.x * cW
  const ry = crop.y * cH
  const rw = crop.w * cW
  const rh = crop.h * cH
  ctx.clearRect(rx, ry, rw, rh)
  ctx.drawImage(video, rx, ry, rw, rh, rx, ry, rw, rh)

  // Border
  ctx.strokeStyle = '#ec4899'
  ctx.lineWidth = 2
  ctx.setLineDash([6, 3])
  ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2)

  // Corner handles
  ctx.fillStyle = '#ec4899'
  ctx.setLineDash([])
  const hs = 8
  ;[[rx, ry], [rx + rw - hs, ry], [rx, ry + rh - hs], [rx + rw - hs, ry + rh - hs]].forEach(([hx, hy]) => {
    ctx.fillRect(hx, hy, hs, hs)
  })
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function GifVideoEditor({
  onExported,
}: {
  onExported?: (blob: Blob, filename: string) => void
}) {
  const [state, setState]       = useState<EditorState>(INITIAL_STATE)
  const [section, setSection]   = useState<Section>(null)
  const [cropMode, setCropMode] = useState<CropMode>('draw')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [exporting, setExporting] = useState(false)
  const [resultBlob, setResultBlob] = useState<Blob | null>(null)
  const [resultUrl, setResultUrl]   = useState<string | null>(null)
  const [draggingOver, setDraggingOver] = useState(false)
  const [ffmpegReady, setFfmpegReady] = useState(false)

  const videoRef     = useRef<HTMLVideoElement>(null)
  const canvasRef    = useRef<HTMLCanvasElement>(null)
  const inputRef     = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const rafRef       = useRef<number>(0)
  const dragRef      = useRef<{
    startX: number; startY: number
    origCrop: CropRect
    mode: CropMode
  } | null>(null)

  const patch = useCallback(<K extends keyof EditorState>(k: K, v: EditorState[K]) =>
    setState(prev => ({ ...prev, [k]: v })), [])

  // ── Canvas sync with container size ──────────────────────────────────────

  useEffect(() => {
    const container = containerRef.current
    const canvas    = canvasRef.current
    if (!container || !canvas) return
    const ro = new ResizeObserver(() => {
      const { width, height } = container.getBoundingClientRect()
      canvas.width  = Math.round(width)
      canvas.height = Math.round(height)
      if (videoRef.current) {
        drawCropOverlay(canvas, videoRef.current, state.crop)
      }
    })
    ro.observe(container)
    return () => ro.disconnect()
  }, [state.crop])

  // ── Redraw on crop change ─────────────────────────────────────────────────

  useEffect(() => {
    const canvas = canvasRef.current
    const video  = videoRef.current
    if (!canvas || !video || !state.previewUrl) return
    drawCropOverlay(canvas, video, state.crop)
  }, [state.crop, state.previewUrl])

  // ── Crop canvas mouse events ──────────────────────────────────────────────
  // cropModeRef lets the mousemove handler always see the current mode
  // without re-registering listeners (which would break mid-drag)
  const cropModeRef = useRef(cropMode)
  useEffect(() => { cropModeRef.current = cropMode }, [cropMode])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !state.previewUrl) return

    const toNorm = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect()
      return {
        x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
        y: Math.max(0, Math.min(1, (e.clientY - r.top)  / r.height)),
      }
    }

    const onDown = (e: MouseEvent) => {
      const { x, y } = toNorm(e)
      const mode = cropModeRef.current
      // Snapshot crop at drag-start so move handler has a stable origin
      dragRef.current = {
        startX: x, startY: y,
        origCrop: { ...state.crop },
        mode,
      }
      if (mode === 'draw') {
        setState(prev => ({ ...prev, crop: { x, y, w: 0.01, h: 0.01 } }))
      }
    }

    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return
      const { x, y } = toNorm(e)
      const { startX, startY, origCrop, mode } = dragRef.current

      cancelAnimationFrame(rafRef.current)
      rafRef.current = requestAnimationFrame(() => {
        if (mode === 'draw') {
          const nx = Math.min(startX, x)
          const ny = Math.min(startY, y)
          const nw = Math.max(0.01, Math.abs(x - startX))
          const nh = Math.max(0.01, Math.abs(y - startY))
          setState(prev => ({ ...prev, crop: {
            x: Math.max(0, Math.min(1 - nw, nx)),
            y: Math.max(0, Math.min(1 - nh, ny)),
            w: Math.min(nw, 1),
            h: Math.min(nh, 1),
          }}))
        } else {
          // Move: translate from the snapshotted origCrop, not current crop
          const dx = x - startX
          const dy = y - startY
          setState(prev => ({ ...prev, crop: {
            ...prev.crop,
            x: Math.max(0, Math.min(1 - origCrop.w, origCrop.x + dx)),
            y: Math.max(0, Math.min(1 - origCrop.h, origCrop.y + dy)),
          }}))
        }
      })
    }

    const onUp = () => { dragRef.current = null }

    canvas.addEventListener('mousedown', onDown)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup',   onUp)
    return () => {
      canvas.removeEventListener('mousedown', onDown)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup',   onUp)
    }
    // Only re-bind when file changes — NOT on every crop change (that caused glitch)
  }, [state.previewUrl]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── File load ─────────────────────────────────────────────────────────────

  const loadFile = useCallback((file: File) => {
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl)
    if (resultUrl) URL.revokeObjectURL(resultUrl)
    setResultBlob(null)
    setResultUrl(null)
    setProgress(null)

    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.src = url
    video.onloadedmetadata = () => {
      const dur = video.duration
      const w   = video.videoWidth  || 640
      const h   = video.videoHeight || 360
      setState({
        ...INITIAL_STATE,
        file,
        previewUrl: url,
        videoDur: dur,
        srcW: w,
        srcH: h,
        resizeW: Math.min(w, 480),
        resizeH: Math.round(Math.min(w, 480) * (h / w)),
        trim: { inPoint: 0, outPoint: dur },
        outputName: file.name.replace(/\.[^.]+$/, ''),
      })
    }
  }, [state.previewUrl, resultUrl])

  const handleFiles = useCallback((files: FileList | null) => {
    if (!files?.length) return
    const f = files[0]
    const ok = /\.(gif|mp4|webm|mov)$/i.test(f.name)
    if (ok) loadFile(f)
  }, [loadFile])

  // ── Export ────────────────────────────────────────────────────────────────

  const handleExport = async () => {
    if (!state.file) return
    setExporting(true)
    setResultBlob(null)
    if (resultUrl) URL.revokeObjectURL(resultUrl)
    setResultUrl(null)
    setProgress({ pct: 0, msg: 'Loading ffmpeg…' })

    try {
      const ff = await getFFmpeg((msg: string) => {
        const m = msg.match(/frame=\s*(\d+)/)
        if (m) {
          const f = parseInt(m[1])
          const totalFrames = Math.max(1, Math.ceil(
            ((state.trim.outPoint - state.trim.inPoint) || state.videoDur) * state.fps / state.speed
          ))
          setProgress({
            pct: Math.min(93, Math.round((f / totalFrames) * 88) + 5),
            msg: `Encoding frame ${f}…`,
          })
        }
      })
      setFfmpegReady(true)
      setProgress({ pct: 5, msg: 'Loading file into ffmpeg…' })

      const { fetchFile } = await import('@ffmpeg/util')
      const ext = (state.file.name.match(/\.[^.]+$/) ?? ['.mp4'])[0].toLowerCase()
      const inputName = `input${ext}`
      const outputName = state.format === 'gif' ? 'output.gif' : 'output.mp4'

      await ff.writeFile(inputName, await fetchFile(state.file))
      setProgress({ pct: 15, msg: 'Building filter graph…' })

      const args = buildFFmpegArgs(state, ext)
      // Replace placeholder 'input' with actual inputName
      const finalArgs = args.map(a => a === `input${ext}` ? inputName : a)

      setProgress({ pct: 20, msg: 'Running ffmpeg…' })
      await ff.exec(finalArgs)

      setProgress({ pct: 96, msg: 'Reading output…' })
      const data = await ff.readFile(outputName)
      await ff.deleteFile(inputName).catch(() => {})
      await ff.deleteFile(outputName).catch(() => {})

      const mime = state.format === 'gif' ? 'image/gif' : 'video/mp4'
      const blob = new Blob([data], { type: mime })
      const blobUrl = URL.createObjectURL(blob)
      setResultBlob(blob)
      setResultUrl(blobUrl)
      setProgress({ pct: 100, msg: 'Done!' })
    } catch (err) {
      console.error(err)
      setProgress({ pct: 0, msg: `Error: ${err instanceof Error ? err.message : String(err)}` })
    } finally {
      setExporting(false)
    }
  }

  const handleDownload = () => {
    if (!resultBlob || !resultUrl) return
    const filename = `${state.outputName}.${state.format}`
    if (onExported) {
      onExported(resultBlob, filename)
    } else {
      const a = document.createElement('a')
      a.href = resultUrl
      a.download = filename
      a.click()
    }
  }

  // ── Resize helpers ────────────────────────────────────────────────────────

  const setWidth = (w: number) => {
    const clamped = Math.max(8, Math.min(3840, w))
    setState(prev => ({
      ...prev,
      resizeW: clamped,
      resizeH: prev.aspectLocked
        ? Math.max(2, Math.round(clamped * (prev.srcH / prev.srcW)) & ~1)
        : prev.resizeH,
    }))
  }

  const setHeight = (h: number) => {
    const clamped = Math.max(8, Math.min(2160, h))
    setState(prev => ({
      ...prev,
      resizeH: clamped,
      resizeW: prev.aspectLocked
        ? Math.max(2, Math.round(clamped * (prev.srcW / prev.srcH)) & ~1)
        : prev.resizeW,
    }))
  }

  const applyPreset = (preset: AspectPreset) => {
    const ratio = preset.w / preset.h
    let w = state.srcW, h = state.srcH
    if (w / h > ratio) { w = Math.round(h * ratio) } else { h = Math.round(w / ratio) }
    w = Math.min(w, 480) & ~1
    h = Math.round(w / ratio) & ~1
    setState(prev => ({ ...prev, resizeW: w, resizeH: h, aspectLocked: false }))
  }

  // ── Accordion toggle ──────────────────────────────────────────────────────

  const toggle = (s: Section) => setSection(prev => prev === s ? null : s)

  // ── Helpers ───────────────────────────────────────────────────────────────

  const fmt = (s: number) => `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`
  const cropPx = {
    w: Math.max(2, Math.round(state.crop.w * state.srcW) & ~1),
    h: Math.max(2, Math.round(state.crop.h * state.srcH) & ~1),
  }

  // ── JSX ───────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-3">

      {/* Upload zone */}
      {!state.file ? (
        <div
          onDragOver={e => { e.preventDefault(); setDraggingOver(true) }}
          onDragLeave={() => setDraggingOver(false)}
          onDrop={e => { e.preventDefault(); setDraggingOver(false); handleFiles(e.dataTransfer.files) }}
          onClick={() => inputRef.current?.click()}
          className={`flex flex-col items-center justify-center gap-3 py-10 rounded-xl border-2 border-dashed cursor-pointer transition-all
            ${draggingOver
              ? 'border-pink-500 bg-pink-500/10'
              : 'border-[#1a1d2e] hover:border-pink-500/50 hover:bg-pink-500/5'}`}
        >
          <Upload size={24} className="text-pink-500 opacity-70" />
          <div className="text-center">
            <p className="text-sm text-white font-medium">Drop a file here or click to browse</p>
            <p className="text-xs text-gray-600 mt-1">.gif · .mp4 · .webm · .mov</p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".gif,.mp4,.webm,.mov"
            className="hidden"
            onChange={e => handleFiles(e.target.files)}
          />
        </div>
      ) : (
        <div className="space-y-3">

          {/* File header */}
          <div className="flex items-center gap-2 px-3 py-2 bg-[#0f1117] border border-[#1a1d2e] rounded-xl">
            <Film size={13} className="text-pink-400 shrink-0" />
            <span className="text-xs text-gray-300 truncate flex-1">{state.file.name}</span>
            <span className="text-[10px] text-gray-600">
              {state.srcW}×{state.srcH} · {state.videoDur > 0 ? `${state.videoDur.toFixed(1)}s` : 'GIF'}
            </span>
            <button
              onClick={() => {
                if (state.previewUrl) URL.revokeObjectURL(state.previewUrl)
                if (resultUrl) URL.revokeObjectURL(resultUrl)
                setState(INITIAL_STATE)
                setResultBlob(null); setResultUrl(null); setProgress(null)
              }}
              className="text-gray-600 hover:text-gray-400 transition-colors ml-1"
            >
              <X size={13} />
            </button>
          </div>

          {/* Two-column layout */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">

            {/* Preview panel */}
            <div className="space-y-2">
              <div
                ref={containerRef}
                className="relative rounded-xl overflow-hidden bg-black border border-[#1a1d2e]"
                style={{ minHeight: 180 }}
              >
                {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                <video
                  ref={videoRef}
                  src={state.previewUrl ?? undefined}
                  className="w-full block"
                  controls
                  style={{ display: section === 'crop' ? 'none' : 'block' }}
                />
                <canvas
                  ref={canvasRef}
                  className={`w-full cursor-crosshair ${section === 'crop' ? 'block' : 'hidden'}`}
                  style={{ aspectRatio: `${state.srcW}/${state.srcH}` }}
                />
                {section === 'crop' && (
                  <div
                    className="absolute top-2 left-2 text-[10px] text-pink-300 bg-black/60 px-2 py-1 rounded-lg"
                    style={{ pointerEvents: 'none' }}
                  >
                    {cropPx.w} × {cropPx.h} px
                  </div>
                )}
              </div>

              {/* Crop mode toggle */}
              {section === 'crop' && (
                <div className="flex gap-2">
                  {(['draw', 'move'] as CropMode[]).map(m => (
                    <button
                      key={m}
                      onClick={() => setCropMode(m)}
                      className={`flex-1 py-1.5 text-xs rounded-lg border transition-all capitalize
                        ${cropMode === m
                          ? 'bg-pink-500/20 border-pink-500/50 text-pink-300'
                          : 'border-[#1a1d2e] text-gray-500 hover:text-gray-300'}`}
                    >
                      {m === 'draw' ? 'Draw crop' : 'Move crop'}
                    </button>
                  ))}
                  <button
                    onClick={() => setState(prev => ({ ...prev, crop: { x: 0, y: 0, w: 1, h: 1 } }))}
                    className="px-3 py-1.5 text-xs rounded-lg border border-[#1a1d2e] text-gray-500 hover:text-gray-300 transition-all"
                    title="Reset crop"
                  >
                    <RefreshCw size={11} />
                  </button>
                </div>
              )}
            </div>

            {/* Controls panel */}
            <div className="space-y-2">

              {/* ── Crop ──────────────────────────────────────────────── */}
              <AccordionSection
                icon={<Crop size={12} />}
                label="Crop"
                open={section === 'crop'}
                onToggle={() => toggle('crop')}
                badge={state.crop.w < 0.999 ? `${cropPx.w}×${cropPx.h}` : undefined}
              >
                <p className="text-[11px] text-gray-500">
                  {cropMode === 'draw'
                    ? 'Click and drag on the preview to define a crop region.'
                    : 'Click and drag on the preview to reposition the crop.'}
                </p>
              </AccordionSection>

              {/* ── Trim ──────────────────────────────────────────────── */}
              <AccordionSection
                icon={<Scissors size={12} />}
                label="Trim"
                open={section === 'trim'}
                onToggle={() => toggle('trim')}
                badge={state.videoDur > 0 && state.trim.outPoint > 0
                  ? `${(state.trim.outPoint - state.trim.inPoint).toFixed(1)}s`
                  : undefined}
              >
                <div className="space-y-3">
                  <div className="flex justify-between text-[10px] text-gray-500">
                    <span>In: {fmt(state.trim.inPoint)}</span>
                    <span className="text-pink-400">{(state.trim.outPoint - state.trim.inPoint).toFixed(1)}s selected</span>
                    <span>Out: {fmt(state.trim.outPoint)}</span>
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] text-gray-600">In point</label>
                    <input
                      type="range"
                      min={0} max={state.videoDur} step={0.1}
                      value={state.trim.inPoint}
                      onChange={e => {
                        const v = parseFloat(e.target.value)
                        setState(prev => ({ ...prev, trim: { ...prev.trim, inPoint: Math.min(v, prev.trim.outPoint - 0.1) } }))
                        if (videoRef.current) videoRef.current.currentTime = parseFloat(e.target.value)
                      }}
                      className="w-full accent-pink-500"
                    />
                    <label className="text-[10px] text-gray-600">Out point</label>
                    <input
                      type="range"
                      min={0} max={state.videoDur} step={0.1}
                      value={state.trim.outPoint}
                      onChange={e => {
                        const v = parseFloat(e.target.value)
                        setState(prev => ({ ...prev, trim: { ...prev.trim, outPoint: Math.max(v, prev.trim.inPoint + 0.1) } }))
                        if (videoRef.current) videoRef.current.currentTime = parseFloat(e.target.value)
                      }}
                      className="w-full accent-pink-500"
                    />
                  </div>
                </div>
              </AccordionSection>

              {/* ── Resize ────────────────────────────────────────────── */}
              <AccordionSection
                icon={<Maximize2 size={12} />}
                label="Resize"
                open={section === 'resize'}
                onToggle={() => toggle('resize')}
                badge={`${state.resizeW}×${state.resizeH}`}
              >
                <div className="space-y-3">
                  <div className="flex gap-2 items-end">
                    <div className="flex-1">
                      <label className="text-[10px] text-gray-600 mb-1 block">Width</label>
                      <input
                        type="number" min={8} max={3840} step={2}
                        value={state.resizeW}
                        onChange={e => setWidth(parseInt(e.target.value) || 8)}
                        className="w-full px-2.5 py-1.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-lg text-xs text-white focus:border-pink-500 outline-none"
                      />
                    </div>
                    <button
                      onClick={() => patch('aspectLocked', !state.aspectLocked)}
                      className="pb-1.5 text-gray-500 hover:text-pink-400 transition-colors"
                      title={state.aspectLocked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                    >
                      {state.aspectLocked ? <Lock size={13} /> : <Unlock size={13} />}
                    </button>
                    <div className="flex-1">
                      <label className="text-[10px] text-gray-600 mb-1 block">Height</label>
                      <input
                        type="number" min={8} max={2160} step={2}
                        value={state.resizeH}
                        onChange={e => setHeight(parseInt(e.target.value) || 8)}
                        className="w-full px-2.5 py-1.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-lg text-xs text-white focus:border-pink-500 outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {ASPECT_PRESETS.map(p => (
                      <button
                        key={p.label}
                        onClick={() => applyPreset(p)}
                        className="px-2.5 py-1 text-[10px] rounded-lg border border-[#1a1d2e] text-gray-500 hover:text-pink-300 hover:border-pink-500/40 transition-all"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </AccordionSection>

              {/* ── Speed ─────────────────────────────────────────────── */}
              <AccordionSection
                icon={<Gauge size={12} />}
                label="Speed"
                open={section === 'speed'}
                onToggle={() => toggle('speed')}
                badge={state.speed !== 1 ? `${state.speed}x` : undefined}
              >
                <div className="space-y-2">
                  <div className="flex justify-between text-[10px] text-gray-500">
                    <span>0.5x</span>
                    <span className="text-pink-300 font-medium">{state.speed}x</span>
                    <span>3x</span>
                  </div>
                  <input
                    type="range"
                    min={0.5} max={3} step={0.25}
                    value={state.speed}
                    onChange={e => patch('speed', parseFloat(e.target.value))}
                    className="w-full accent-pink-500"
                  />
                  <div className="flex justify-between text-[9px] text-gray-700">
                    {[0.5, 1, 1.5, 2, 2.5, 3].map(s => (
                      <span key={s}>{s}</span>
                    ))}
                  </div>
                </div>
              </AccordionSection>

              {/* ── Export controls ────────────────────────────────────── */}
              <div className="border border-[#1a1d2e] rounded-xl p-3 space-y-3 bg-[#0f1117]">

                {/* Format */}
                <div className="flex gap-2">
                  {(['gif', 'mp4'] as const).map(f => (
                    <button
                      key={f}
                      onClick={() => patch('format', f)}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs rounded-lg border transition-all uppercase font-medium tracking-wide
                        ${state.format === f
                          ? 'bg-pink-500/20 border-pink-500/50 text-pink-300'
                          : 'border-[#1a1d2e] text-gray-500 hover:text-gray-300'}`}
                    >
                      {f === 'gif' ? <ImagePlay size={11} /> : <Film size={11} />}
                      {f.toUpperCase()}
                    </button>
                  ))}
                </div>

                {/* FPS (GIF only) */}
                {state.format === 'gif' && (
                  <div>
                    <label className="text-[10px] text-gray-600 mb-1.5 block">Frame rate</label>
                    <div className="flex gap-1.5 flex-wrap">
                      {[8, 12, 15, 20, 24].map(f => (
                        <button
                          key={f}
                          onClick={() => patch('fps', f)}
                          className={`px-2.5 py-1 text-[10px] rounded-lg border transition-all
                            ${state.fps === f
                              ? 'bg-pink-500/20 border-pink-500/50 text-pink-300'
                              : 'border-[#1a1d2e] text-gray-500 hover:text-gray-300'}`}
                        >
                          {f} fps
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Filename */}
                <div>
                  <label className="text-[10px] text-gray-600 mb-1 block">Output filename</label>
                  <div className="flex items-center gap-0">
                    <input
                      type="text"
                      value={state.outputName}
                      onChange={e => patch('outputName', e.target.value)}
                      className="flex-1 px-2.5 py-1.5 bg-[#0a0c12] border border-r-0 border-[#1a1d2e] rounded-l-lg text-xs text-white focus:border-pink-500 outline-none"
                    />
                    <span className="px-2.5 py-1.5 bg-[#0a0c12] border border-[#1a1d2e] rounded-r-lg text-xs text-gray-600">
                      .{state.format}
                    </span>
                  </div>
                </div>

                {/* Progress bar */}
                {progress && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-gray-600">
                      <span>{progress.msg}</span>
                      <span>{progress.pct}%</span>
                    </div>
                    <div className="h-1.5 bg-[#1a1d2e] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${progress.pct === 100 ? 'bg-green-500' : 'bg-pink-500'}`}
                        style={{ width: `${progress.pct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Buttons */}
                <div className="flex gap-2">
                  <button
                    onClick={handleExport}
                    disabled={exporting || !state.file}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-40 disabled:cursor-not-allowed text-white transition-all"
                  >
                    {exporting ? (
                      <><RefreshCw size={11} className="animate-spin" /> Processing…</>
                    ) : (
                      <><Film size={11} /> Export {state.format.toUpperCase()}</>
                    )}
                  </button>

                  {resultBlob && (
                    <button
                      onClick={handleDownload}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-green-600 hover:bg-green-500 text-white transition-all"
                    >
                      <Download size={11} /> Download
                    </button>
                  )}
                </div>

                {!ffmpegReady && !exporting && (
                  <p className="text-[10px] text-gray-700 text-center">
                    First export downloads ffmpeg.wasm (~30 MB) — cached after that
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Accordion section ────────────────────────────────────────────────────────

function AccordionSection({
  icon, label, open, onToggle, badge, children,
}: {
  icon: React.ReactNode
  label: string
  open: boolean
  onToggle: () => void
  badge?: string
  children: React.ReactNode
}) {
  return (
    <div className="border border-[#1a1d2e] rounded-xl overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-2 px-3 py-2.5 bg-[#0f1117] hover:bg-white/5 transition-colors text-left"
      >
        <span className="text-pink-500">{icon}</span>
        <span className="text-xs font-medium text-gray-300">{label}</span>
        {badge && (
          <span className="ml-auto text-[10px] text-gray-600 mr-1">{badge}</span>
        )}
        {open
          ? <ChevronDown size={11} className="text-gray-600 shrink-0" />
          : <ChevronRight size={11} className="text-gray-600 shrink-0" />
        }
      </button>
      {open && (
        <div className="px-3 pb-3 pt-2 bg-[#0a0c12] border-t border-[#1a1d2e]">
          {children}
        </div>
      )}
    </div>
  )
}
