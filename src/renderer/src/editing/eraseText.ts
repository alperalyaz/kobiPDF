import type { PageSize } from '../store/useAppStore'
import type { Rect } from './types'

export interface TextErase {
  pageIndex: number
  /** Page-frame rect (top-left origin, y down) of the original text run. */
  rect: Rect
  /** The run ran up or down the page, so its line thickness is the rect's width. */
  vertical?: boolean
  /** The rect ends exactly at the glyph edges instead of 1 pt outside them. */
  exact?: boolean
  /** The rect holds letters of one size on one line, so a thin strip through their middle takes them all. */
  uniform?: boolean
  /** Text is written here again, so links on it stay. */
  rewritten?: boolean
}

export interface EraseResult {
  bytes: Uint8Array
  /**
   * Erases of text that was never visible: a scan with recognized text underneath or on top. The
   * picture still shows the old words there, so these places must be painted over.
   */
  scanned: Set<TextErase>
}

// Constants from MuPDF's pdf_redact_options.
const IMAGE_NONE = 0
const LINE_ART_NONE = 0
const TEXT_REMOVE = 0

type Mupdf = typeof import('mupdf')
type PDFObject = import('mupdf').PDFObject

const isRedaction = (annotation: PDFObject): boolean => annotation.get('Subtype').toString() === '/Redact'
const isAside = (annotation: PDFObject): boolean =>
  annotation.get('Subtype').toString() === '/Link' || isRedaction(annotation)

function takeAside(doc: import('mupdf').PDFDocument, page: PDFObject): PDFObject[] {
  const annotations = page.get('Annots')
  if (!annotations.isArray()) return []
  const all = Array.from({ length: annotations.length }, (_, i) => annotations.get(i))
  const aside = all.filter(isAside)
  if (aside.length === 0) return []
  const rest = doc.newArray()
  for (const annotation of all) if (!isAside(annotation)) rest.push(annotation)
  page.put('Annots', rest)
  return aside
}

/** They go back, except links on text that was deleted for good. */
function putBack(
  doc: import('mupdf').PDFDocument,
  page: PDFObject,
  aside: PDFObject[],
  emptied: [number, number, number, number][]
): void {
  if (aside.length === 0) return
  let annotations = page.get('Annots')
  if (!annotations.isArray()) {
    annotations = doc.newArray()
    page.put('Annots', annotations)
  }
  for (const link of aside) {
    const rect = link.get('Rect')
    const at = (i: number): number => (rect.isArray() ? rect.get(i).asNumber() : NaN)
    const x = (at(0) + at(2)) / 2
    const y = (at(1) + at(3)) / 2
    if (isRedaction(link) || !emptied.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3])) annotations.push(link)
  }
}

/** Where text stands that nobody can see: drawn invisibly, or before a picture that lies on top of it. */
function unseenText(mupdf: Mupdf, page: import('mupdf').PDFPage): [number, number][] {
  const unseen: [number, number][] = []
  let below: [number, number][] = []
  const [px0, py0, px1, py1] = page.getBounds()
  const pageArea = (px1 - px0) * (py1 - py0)
  const collect = (into: [number, number][], text: import('mupdf').Text, ctm: import('mupdf').Matrix): void => {
    text.walk({
      showGlyph(_font, trm) {
        const m = mupdf.Matrix.concat(trm, ctm)
        into.push([m[4], m[5]])
      }
    })
  }
  const device = new mupdf.Device({
    ignoreText: (text, ctm) => collect(unseen, text, ctm),
    fillText: (text, ctm) => collect(below, text, ctm),
    fillImage(image, ctm, alpha) {
      if (alpha < 1) return
      const [x0, y0, x1, y1] = mupdf.Rect.transform([0, 0, 1, 1], ctm)
      // A see-through picture is a stamp or signature over readable text, unless it fills the page.
      if (image.getMask() && (x1 - x0) * (y1 - y0) < pageArea * 0.6) return
      const hidden = ([x, y]: [number, number]): boolean => x >= x0 && x <= x1 && y >= y0 && y <= y1
      unseen.push(...below.filter(hidden))
      below = below.filter((p) => !hidden(p))
    }
  })
  try {
    page.run(device, mupdf.Matrix.identity)
    device.close()
  } finally {
    device.destroy()
  }
  return unseen
}

/**
 * Really deletes the original glyphs under each rect (MuPDF redaction), so
 * replaced text cannot be found by search or copy. Images and lines are kept.
 * Returns null when MuPDF cannot process the file; the caller then falls back
 * to painting over the old text.
 */
export async function eraseText(
  bytes: Uint8Array,
  erases: TextErase[],
  pageSizes: PageSize[]
): Promise<EraseResult | null> {
  const scanned = new Set<TextErase>()
  if (erases.length === 0) return { bytes, scanned }
  let doc: import('mupdf').PDFDocument | undefined
  try {
    // Loaded on first use: the WebAssembly module is large.
    const mupdf = await import('mupdf')
    doc = mupdf.Document.openDocument(bytes, 'application/pdf') as import('mupdf').PDFDocument
    const byPage = new Map<number, TextErase[]>()
    for (const e of erases) byPage.set(e.pageIndex, [...(byPage.get(e.pageIndex) ?? []), e])

    for (const [pageIndex, pageErases] of byPage) {
      const info = pageSizes[pageIndex]
      if (!info) continue
      // Applying redactions also deletes every link they touch, and carries out redactions somebody else
      // only marked. Both are put aside meanwhile.
      const pageObject = doc.findPage(pageIndex)
      const aside = takeAside(doc, pageObject)
      const page = doc.loadPage(pageIndex)
      const toPage = page.getTransform()
      const [vx0, , , vy1] = info.viewBox
      // Back to the unrotated page frame, where the erase rects are.
      const back = mupdf.Matrix.invert(toPage)
      const unseen = unseenText(mupdf, page).map(([x, y]) => ({
        x: x * back[0] + y * back[2] + back[4] - vx0,
        y: vy1 - (x * back[1] + y * back[3] + back[5])
      }))
      const emptied: [number, number, number, number][] = []
      for (const erase of pageErases) {
        const { rect: r, vertical, exact, uniform, rewritten } = erase
        const across = uniform ? 0.4 : 0.2
        // Trim across the line (top and bottom, or both sides for vertical text)
        // so tightly spaced neighbour lines stay intact.
        // Along the line, take the margin back: any glyph the rect touches is deleted,
        // which would eat a letter of the run right next to this one.
        const along = exact ? 0.05 : 1.1
        const insetX = vertical ? r.width * across : Math.min(along, r.width * 0.4)
        const insetY = vertical ? Math.min(along, r.height * 0.4) : r.height * across
        const user: [number, number, number, number] = [
          vx0 + r.x + insetX,
          vy1 - (r.y + r.height - insetY),
          vx0 + r.x + r.width - insetX,
          vy1 - (r.y + insetY)
        ]
        const annot = page.createAnnotation('Redact')
        annot.setRect(mupdf.Rect.transform(user, toPage))
        if (unseen.some((p) => p.x >= r.x - 1 && p.x <= r.x + r.width + 1 && p.y >= r.y - 1 && p.y <= r.y + r.height + 1)) {
          scanned.add(erase)
        }
        if (!rewritten) emptied.push(user)
      }
      page.applyRedactions(false, IMAGE_NONE, LINE_ART_NONE, TEXT_REMOVE)
      putBack(doc, pageObject, aside, emptied)
    }
    return { bytes: doc.saveToBuffer('compress').asUint8Array().slice(), scanned }
  } catch (err) {
    console.error('Text erase failed, falling back to cover boxes', err)
    return null
  } finally {
    doc?.destroy()
  }
}
