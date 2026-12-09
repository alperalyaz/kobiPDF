import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cleanPicture, readCleanPaper, writeCleanPaper } from '../../editing/paperRemoval'
import { reportFailure } from '../../services/fileService'
import { DialogButton, Modal } from './Modal'
import { closeDialog, type SignatureResult } from './dialogStore'

const CANVAS_WIDTH = 520
const CANVAS_HEIGHT = 200
const PIXEL_RATIO = 2
const COLORS = ['#111827', '#1d4ed8', '#d71920']
/** Older single-signature key; migrated into the saved list on first open. */
const LEGACY_KEY = 'kobipdf.lastSignature'
const SAVED_KEY = 'kobipdf.savedSignatures'
const MAX_SAVED = 12

/** `name`: optional label the user gives it, e.g. "Şirket kaşesi". */
type SavedSignature = Pick<SignatureResult, 'src' | 'format' | 'width' | 'height'> & { name?: string }

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

/** Crops the canvas to its drawn pixels plus a small margin; null when empty. */
function trimCanvas(source: HTMLCanvasElement): HTMLCanvasElement | null {
  const ctx = source.getContext('2d')
  if (!ctx) return null
  const { width, height } = source
  const data = ctx.getImageData(0, 0, width, height).data
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return null
  const margin = 4 * PIXEL_RATIO
  minX = Math.max(0, minX - margin)
  minY = Math.max(0, minY - margin)
  maxX = Math.min(width - 1, maxX + margin)
  maxY = Math.min(height - 1, maxY + margin)
  const out = document.createElement('canvas')
  out.width = maxX - minX + 1
  out.height = maxY - minY + 1
  out.getContext('2d')?.drawImage(source, minX, minY, out.width, out.height, 0, 0, out.width, out.height)
  return out
}

function toResult(canvas: HTMLCanvasElement): SignatureResult {
  const src = canvas.toDataURL('image/png')
  return {
    src,
    bytes: dataUrlToBytes(src),
    format: 'png',
    width: canvas.width / PIXEL_RATIO,
    height: canvas.height / PIXEL_RATIO
  }
}

interface RawUpload {
  img: HTMLImageElement
  src: string
  bytes: Uint8Array
  format: 'png' | 'jpg'
}

/** The picture to place: with clean on, its paper removed (see paperRemoval.ts); otherwise the file as is. */
function uploadResult(raw: RawUpload, clean: boolean): SignatureResult {
  const cleaned = clean ? cleanPicture(raw.img) : null
  return (
    cleaned ?? {
      src: raw.src,
      bytes: raw.bytes,
      format: raw.format,
      width: raw.img.naturalWidth,
      height: raw.img.naturalHeight
    }
  )
}

function readSaved(): SavedSignature[] {
  try {
    const raw = localStorage.getItem(SAVED_KEY)
    if (raw) return JSON.parse(raw) as SavedSignature[]
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy?.startsWith('{')) return [JSON.parse(legacy) as SavedSignature]
  } catch {
    // Unreadable storage: start with an empty list.
  }
  return []
}

/** Writes the list, dropping the oldest entries if browser storage is full. */
function writeSaved(list: SavedSignature[]): SavedSignature[] {
  let kept = list.slice(0, MAX_SAVED)
  while (kept.length > 0) {
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(kept))
      localStorage.removeItem(LEGACY_KEY)
      return kept
    } catch {
      kept = kept.slice(0, -1)
    }
  }
  return kept
}

/** Newest first; placing a saved one again moves it to the front and keeps its name. */
function remember(result: SignatureResult): void {
  const list = readSaved()
  const name = list.find((s) => s.src === result.src)?.name
  const entry: SavedSignature = { src: result.src, format: result.format, width: result.width, height: result.height, name }
  writeSaved([entry, ...list.filter((s) => s.src !== entry.src)])
}

function bytesToDataUrl(bytes: Uint8Array, format: 'png' | 'jpg'): Promise<string> {
  const blob = new Blob([bytes.slice()], { type: format === 'png' ? 'image/png' : 'image/jpeg' })
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export function SignatureDialog(): JSX.Element {
  const { t } = useTranslation()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const lastPoint = useRef<{ x: number; y: number } | null>(null)
  /** Original file, used when the canvas was not drawn on after the upload. */
  const uploaded = useRef<SignatureResult | null>(null)
  const rawUpload = useRef<RawUpload | null>(null)
  const [cleanPaper, setCleanPaper] = useState(readCleanPaper)
  const [hasUpload, setHasUpload] = useState(false)
  const drawnOver = useRef(false)
  const [color, setColor] = useState(COLORS[0])
  const [width, setWidth] = useState(2.5)
  const [empty, setEmpty] = useState(true)
  const [saved, setSaved] = useState(readSaved)

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    ctx?.setTransform(PIXEL_RATIO, 0, 0, PIXEL_RATIO, 0, 0)
  }, [])

  const pointFor = (event: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) / rect.width) * CANVAS_WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * CANVAS_HEIGHT
    }
  }

  const drawTo = (point: { x: number; y: number }): void => {
    const ctx = canvasRef.current?.getContext('2d')
    const from = lastPoint.current
    if (!ctx || !from) return
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    if (from.x === point.x && from.y === point.y) {
      ctx.arc(point.x, point.y, width / 2, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.moveTo(from.x, from.y)
      ctx.lineTo(point.x, point.y)
      ctx.stroke()
    }
    lastPoint.current = point
    drawnOver.current = true
    setEmpty(false)
  }

  const clear = (): void => {
    const ctx = canvasRef.current?.getContext('2d')
    ctx?.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
    uploaded.current = null
    rawUpload.current = null
    drawnOver.current = false
    setHasUpload(false)
    setEmpty(true)
  }

  /** Puts the uploaded picture on the canvas, cleaned or not. */
  const showUpload = (raw: RawUpload, clean: boolean): void => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const result = uploadResult(raw, clean)
    void loadImage(result.src).then((preview) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(PIXEL_RATIO, 0, 0, PIXEL_RATIO, 0, 0)
      const scale = Math.min(CANVAS_WIDTH / preview.naturalWidth, CANVAS_HEIGHT / preview.naturalHeight)
      const w = preview.naturalWidth * scale
      const h = preview.naturalHeight * scale
      ctx.drawImage(preview, (CANVAS_WIDTH - w) / 2, (CANVAS_HEIGHT - h) / 2, w, h)
    })
    uploaded.current = result
    drawnOver.current = false
    setHasUpload(true)
    setEmpty(false)
  }

  const toggleClean = (clean: boolean): void => {
    setCleanPaper(clean)
    writeCleanPaper(clean)
    if (rawUpload.current && !drawnOver.current) showUpload(rawUpload.current, clean)
  }

  const upload = async (): Promise<void> => {
    const result = await window.api.openImage()
    if (!result.ok) {
      reportFailure(result)
      return
    }
    try {
      const { data, format } = result.value
      const src = await bytesToDataUrl(data, format)
      const img = await loadImage(src)
      rawUpload.current = { img, src, bytes: data, format }
      showUpload(rawUpload.current, cleanPaper)
    } catch (err) {
      console.error(err)
      uploaded.current = null
      rawUpload.current = null
      setHasUpload(false)
      setEmpty(true)
    }
  }

  const accept = (): void => {
    const original = uploaded.current
    const result =
      original && !drawnOver.current
        ? original
        : (() => {
            const canvas = canvasRef.current
            const trimmed = canvas && trimCanvas(canvas)
            return trimmed ? toResult(trimmed) : null
          })()
    if (!result) return
    remember(result)
    closeDialog(result)
  }

  const applySaved = (entry: SavedSignature): void => {
    const result = { ...entry, bytes: dataUrlToBytes(entry.src) }
    remember(result)
    closeDialog(result)
  }

  const renameSaved = (entry: SavedSignature, name: string): void => {
    setSaved((list) => list.map((s) => (s.src === entry.src ? { ...s, name: name.slice(0, 30) || undefined } : s)))
  }

  const removeSaved = (entry: SavedSignature): void => {
    setSaved(writeSaved(saved.filter((s) => s.src !== entry.src)))
  }

  return (
    <Modal
      title={t('dialogs.signature.title')}
      width={CANVAS_WIDTH + 34}
      onCancel={() => closeDialog(null)}
      footer={
        <>
          <span className="flex-1" />
          <DialogButton onClick={() => closeDialog(null)}>{t('common.cancel')}</DialogButton>
          <DialogButton variant="primary" disabled={empty} onClick={accept}>
            {t('dialogs.signature.place')}
          </DialogButton>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        {saved.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-ink-muted">{t('dialogs.signature.saved')}</span>
            {/* Top padding keeps the round remove buttons clear of the heading. */}
            <div className={`flex flex-wrap gap-3 ${__ANDROID__ ? 'pt-3.5' : 'pt-2'}`}>
              {saved.map((entry) => (
                <div key={entry.src.slice(-48)} className="group relative flex w-24 flex-col gap-1">
                  <button
                    type="button"
                    title={entry.name || t('dialogs.signature.place')}
                    onClick={() => applySaved(entry)}
                    className="flex h-14 w-24 items-center justify-center rounded border border-chrome-border bg-white p-1 hover:border-brand"
                  >
                    <img src={entry.src} alt="" className="max-h-full max-w-full object-contain" draggable={false} />
                  </button>
                  <button
                    type="button"
                    aria-label={t('dialogs.signature.remove')}
                    title={t('dialogs.signature.remove')}
                    onClick={() => removeSaved(entry)}
                    // No hover on a phone: the remove button is always shown there, and bigger.
                    className={`absolute items-center justify-center rounded-full bg-ink leading-none text-white ${__ANDROID__ ? '-right-2.5 -top-2.5 flex size-7 text-[15px]' : '-right-1.5 -top-1.5 hidden size-5 text-[11px] group-hover:flex'}`}
                  >
                    ×
                  </button>
                  <input
                    value={entry.name ?? ''}
                    placeholder={t('dialogs.signature.namePlaceholder')}
                    aria-label={t('dialogs.signature.namePlaceholder')}
                    maxLength={30}
                    onChange={(e) => renameSaved(entry, e.target.value)}
                    onBlur={() => setSaved((list) => writeSaved(list))}
                    className={`w-24 rounded border border-chrome-border bg-white px-1 py-0.5 text-center outline-none focus:border-brand ${__ANDROID__ ? 'text-[13px]' : 'text-[11px]'}`}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                onClick={() => setColor(c)}
                className={`size-5 rounded-full border-2 ${color === c ? 'border-ink' : 'border-white'}`}
                style={{ background: c, boxShadow: '0 0 0 1px #d9dadf' }}
              />
            ))}
          </div>
          <label className="flex items-center gap-2 text-ink-muted">
            {t('properties.width')}
            <input
              type="range"
              min={1}
              max={6}
              step={0.5}
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
              className="accent-brand"
            />
          </label>
          <span className="flex-1" />
          <button type="button" onClick={() => void upload()} className="rounded px-2 py-1 text-brand hover:bg-brand-soft">
            {t('dialogs.signature.upload')}
          </button>
          <button type="button" onClick={clear} className="rounded px-2 py-1 text-brand hover:bg-brand-soft">
            {t('dialogs.signature.clear')}
          </button>
        </div>
        <div className="relative overflow-hidden rounded border border-dashed border-chrome-border bg-[linear-gradient(45deg,#f3f4f6_25%,transparent_25%),linear-gradient(-45deg,#f3f4f6_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f3f4f6_75%),linear-gradient(-45deg,transparent_75%,#f3f4f6_75%)] bg-[length:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0] bg-white">
          <div className="pointer-events-none absolute inset-x-0 bottom-10 h-px bg-chrome-border" />
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH * PIXEL_RATIO}
          height={CANVAS_HEIGHT * PIXEL_RATIO}
          // Fills the dialog on a narrow screen; pointFor() maps by proportion, so drawing stays exact.
          style={{ width: '100%', maxWidth: CANVAS_WIDTH, aspectRatio: `${CANVAS_WIDTH} / ${CANVAS_HEIGHT}`, touchAction: 'none' }}
          className="relative block cursor-crosshair bg-transparent"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            const p = pointFor(e)
            lastPoint.current = p
            drawTo(p)
          }}
          onPointerMove={(e) => {
            if (lastPoint.current) drawTo(pointFor(e))
          }}
          onPointerUp={() => {
            lastPoint.current = null
          }}
          onPointerCancel={() => {
            lastPoint.current = null
          }}
        />
        </div>
        {hasUpload && (
          <label className="flex items-center gap-2 text-ink">
            <input
              type="checkbox"
              checked={cleanPaper}
              onChange={(e) => toggleClean(e.target.checked)}
              className={`accent-brand ${__ANDROID__ ? 'size-5' : ''}`}
            />
            <span>
              {t('dialogs.signature.cleanPaper')}
              <span className="block text-ink-muted">{t('dialogs.signature.cleanPaperDetail')}</span>
            </span>
          </label>
        )}
        <span className="text-ink-muted">{t(__ANDROID__ ? 'dialogs.signature.hintTouch' : 'dialogs.signature.hint')}</span>
      </div>
    </Modal>
  )
}
