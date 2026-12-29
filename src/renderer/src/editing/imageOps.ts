import { openDialog } from '../components/dialogs/dialogStore'
import { cleanPicture, readCleanPaper } from './paperRemoval'
import { reportFailure } from '../services/fileService'
import { useAppStore } from '../store/useAppStore'
import { useEditStore } from '../store/useEditStore'
import { commitDraft, uprightRotation } from './draft'
import { clientToPage } from './geometry'
import { addObject } from './history'
import { newId, type ImageObject, type Point } from './types'

const store = useAppStore.getState

export interface PagePoint {
  pageIndex: number
  point: Point
}

/** CSS pixels to PDF points. */
const PX_TO_PT = 0.75

function toDataUrl(bytes: Uint8Array, format: 'png' | 'jpg'): Promise<string> {
  const blob = new Blob([bytes.slice()], { type: format === 'png' ? 'image/png' : 'image/jpeg' })
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function loadPicture(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = src
  await img.decode()
  return img
}

async function naturalSize(src: string): Promise<{ width: number; height: number }> {
  const img = await loadPicture(src)
  return { width: img.naturalWidth, height: img.naturalHeight }
}

/**
 * The page and the page point at the middle of what the viewer shows, so a new image lands where the
 * user is looking (a tall page's own center may be off screen). Null when no page is laid out.
 */
export function visibleCenter(): PagePoint | null {
  const doc = store().document
  const viewer = document.querySelector<HTMLElement>('[data-viewer]')
  if (!doc || !viewer) return null
  const view = viewer.getBoundingClientRect()
  const cx = view.left + view.width / 2
  const cy = view.top + view.height / 2
  let best: { el: HTMLElement; distance: number } | null = null
  for (const el of viewer.querySelectorAll<HTMLElement>('[data-page]')) {
    const r = el.getBoundingClientRect()
    const distance = Math.max(0, r.top - cy, cy - r.bottom)
    if (!best || distance < best.distance) best = { el, distance }
  }
  if (!best) return null
  const pageIndex = Number(best.el.dataset.page) - 1
  const page = doc.pageSizes[pageIndex]
  if (!page) return null
  const r = best.el.getBoundingClientRect()
  const x = Math.min(Math.max(cx, r.left), r.right)
  const y = Math.min(Math.max(cy, r.top), r.bottom)
  return { pageIndex, point: clientToPage(x, y, r, page, store().zoom) }
}

/** Places an image in the middle of the visible area (else the current page), fitting `maxWidth` points. */
function placeImage(
  image: Pick<ImageObject, 'bytes' | 'src' | 'format' | 'signature'>,
  size: { width: number; height: number },
  maxWidth: number,
  target = visibleCenter()
): void {
  const doc = store().document
  if (!doc) return
  const pageIndex = target?.pageIndex ?? store().currentPage - 1
  const page = doc.pageSizes[pageIndex]
  const rotation = uprightRotation(pageIndex)
  const sideways = rotation % 180 !== 0
  const limitW = Math.min(maxWidth, (sideways ? page.baseHeight : page.baseWidth) * 0.8)
  const limitH = (sideways ? page.baseWidth : page.baseHeight) * 0.8
  const scale = Math.min(1, limitW / size.width, limitH / size.height)
  const width = size.width * scale
  const height = size.height * scale
  const center = target?.point ?? { x: page.baseWidth / 2, y: page.baseHeight / 2 }
  const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), Math.max(0, max))
  const id = newId()
  addObject({
    id,
    kind: 'image',
    pageIndex,
    x: clamp(center.x - width / 2, page.baseWidth - width),
    y: clamp(center.y - height / 2, page.baseHeight - height),
    width,
    height,
    rotation,
    ...image
  })
  if (__ANDROID__) {
    // The phone has no object tool: select it right away so it can be moved and resized.
    store().setActiveTool('select')
    useEditStore.getState().select(id)
  } else if (store().activeTool !== 'select' && store().activeTool !== 'editObject') {
    store().setActiveTool('editObject')
  }
}

export async function insertImage(signature = false, at?: PagePoint): Promise<void> {
  commitDraft()
  if (!store().document) return
  const result = await window.api.openImage()
  if (!result.ok) return reportFailure(result)
  try {
    const { format } = result.value
    const data = format === 'jpg' ? await uprightJpeg(result.value.data) : result.value.data
    const src = await toDataUrl(data, format)
    // A photographed signature or stamp loses its paper, so only the ink lands on the page (paperRemoval.ts).
    const cleaned = signature && readCleanPaper() ? cleanPicture(await loadPicture(src)) : null
    const picture = cleaned ?? { bytes: data, src, format, ...(await naturalSize(src)) }
    placeImage(
      { bytes: picture.bytes, src: picture.src, format: picture.format, signature },
      { width: picture.width * PX_TO_PT, height: picture.height * PX_TO_PT },
      signature ? 180 : 400,
      at
    )
  } catch (err) {
    console.error(err)
    store().showNotice({ kind: 'error', key: 'errors.UNSUPPORTED_IMAGE' })
  }
}

/** Page and point under a place on screen, or null outside the pages. */
export function pageAt(at: { clientX: number; clientY: number }): PagePoint | null {
  const el = document.elementFromPoint(at.clientX, at.clientY)?.closest<HTMLElement>('[data-viewer] [data-page]')
  const pageIndex = Number(el?.dataset.page) - 1
  const page = store().document?.pageSizes[pageIndex]
  if (!el || !page) return null
  return { pageIndex, point: clientToPage(at.clientX, at.clientY, el.getBoundingClientRect(), page, store().zoom) }
}

/** Other picture types (WebP, BMP, ...) are redrawn as PNG, which a PDF can hold. */
function toPng(src: string): Promise<Uint8Array> {
  return redraw(src, 'image/png')
}

async function redraw(src: string, type: string, quality?: number): Promise<Uint8Array> {
  const img = await loadPicture(src)
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  canvas.getContext('2d')?.drawImage(img, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
  if (!blob) throw new Error('The picture could not be converted')
  return new Uint8Array(await blob.arrayBuffer())
}

/** EXIF orientation of a JPEG; 1 is upright. */
function jpegOrientation(data: Uint8Array): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  try {
    for (let at = 2; view.getUint8(at) === 0xff && view.getUint8(at + 1) !== 0xda; at += 2 + view.getUint16(at + 2)) {
      if (view.getUint8(at + 1) !== 0xe1 || view.getUint32(at + 4) !== 0x45786966) continue
      const tiff = at + 10
      const little = view.getUint16(tiff) === 0x4949
      const directory = tiff + view.getUint32(tiff + 4, little)
      for (let i = 0; i < view.getUint16(directory, little); i++) {
        const entry = directory + 2 + i * 12
        if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little)
      }
      return 1
    }
  } catch {
    // Damaged header: take the picture as it is.
  }
  return 1
}

/** Phone photos are often stored lying down with a note to turn them, which a PDF does not know: turn them for real. */
async function uprightJpeg(data: Uint8Array): Promise<Uint8Array> {
  const orientation = jpegOrientation(data)
  if (orientation < 2 || orientation > 8) return data
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'image/jpeg' }))
  try {
    return await redraw(url, 'image/jpeg', 0.93)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Puts a dropped or pasted picture on the page, at the given place or in the middle of the view. */
export async function insertImageFile(file: Blob, at?: { clientX: number; clientY: number } | PagePoint): Promise<void> {
  commitDraft()
  if (!store().document) return
  const target = (at && ('point' in at ? at : pageAt(at))) || undefined
  const url = URL.createObjectURL(file)
  try {
    // By content: a file's type comes from its extension, and a PNG called .jpg could not be saved.
    const data = new Uint8Array(await file.arrayBuffer())
    const starts = (...head: number[]): boolean => head.every((byte, i) => data[i] === byte)
    const known = starts(0x89, 0x50, 0x4e, 0x47) ? 'png' : starts(0xff, 0xd8, 0xff) ? 'jpg' : null
    const bytes = known === 'png' ? data : known ? await uprightJpeg(data) : await toPng(url)
    const format = known ?? 'png'
    const src = await toDataUrl(bytes, format)
    const size = await naturalSize(src)
    placeImage({ bytes, src, format }, { width: size.width * PX_TO_PT, height: size.height * PX_TO_PT }, 400, target)
  } catch (err) {
    console.error(err)
    store().showNotice({ kind: 'error', key: 'errors.UNSUPPORTED_IMAGE' })
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function drawSignature(): Promise<void> {
  commitDraft()
  if (!store().document) return
  const signature = await openDialog({ type: 'signature' })
  if (!signature) return
  placeImage(
    { bytes: signature.bytes, src: signature.src, format: signature.format, signature: true },
    { width: signature.width * PX_TO_PT, height: signature.height * PX_TO_PT },
    180
  )
}
