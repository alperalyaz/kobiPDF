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

const isLink = (annotation: PDFObject): boolean => annotation.get('Subtype').toString() === '/Link'

function takeLinks(doc: import('mupdf').PDFDocument, page: PDFObject): PDFObject[] {
  const annotations = page.get('Annots')
  if (!annotations.isArray()) return []
  const all = Array.from({ length: annotations.length }, (_, i) => annotations.get(i))
  const links = all.filter(isLink)
  if (links.length === 0) return []
  const rest = doc.newArray()
  for (const annotation of all) if (!isLink(annotation)) rest.push(annotation)
  page.put('Annots', rest)
  return links
}

/** Links go back, except those on text that was deleted for good. */
function putLinksBack(
  doc: import('mupdf').PDFDocument,
  page: PDFObject,
  links: PDFObject[],
  emptied: [number, number, number, number][]
): void {
  if (links.length === 0) return
  let annotations = page.get('Annots')
  if (!annotations.isArray()) {
    annotations = doc.newArray()
    page.put('Annots', annotations)
  }
  for (const link of links) {
    const rect = link.get('Rect')
    const at = (i: number): number => (rect.isArray() ? rect.get(i).asNumber() : NaN)
    const x = (at(0) + at(2)) / 2
    const y = (at(1) + at(3)) / 2
    if (!emptied.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3])) annotations.push(link)
  }
}

/** Where text stands that nobody can see: drawn invisibly, or before a picture that lies on top of it. */
function unseenText(mupdf: Mupdf, page: import('mupdf').PDFPage): [number, number][] {
  const unseen: [number, number][] = []
  let below: [number, number][] = []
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
    fillImage(_image, ctm, alpha) {
      if (alpha < 1) return
      const [x0, y0, x1, y1] = mupdf.Rect.transform([0, 0, 1, 1], ctm)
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
      // Applying redactions also deletes every link they touch, so links are put aside meanwhile.
      const pageObject = doc.findPage(pageIndex)
      const links = takeLinks(doc, pageObject)
      const page = doc.loadPage(pageIndex)
      const toPage = page.getTransform()
      const unseen = unseenText(mupdf, page)
      const [vx0, , , vy1] = info.viewBox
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
        const area = mupdf.Rect.transform(user, toPage)
        annot.setRect(area)
        if (unseen.some(([x, y]) => x >= area[0] - 1 && x <= area[2] + 1 && y >= area[1] - 1 && y <= area[3] + r.height * 0.5)) {
          scanned.add(erase)
        }
        if (!rewritten) emptied.push(user)
      }
      page.applyRedactions(false, IMAGE_NONE, LINE_ART_NONE, TEXT_REMOVE)
      putLinksBack(doc, pageObject, links, emptied)
    }
    return { bytes: doc.saveToBuffer('compress').asUint8Array().slice(), scanned }
  } catch (err) {
    console.error('Text erase failed, falling back to cover boxes', err)
    return null
  } finally {
    doc?.destroy()
  }
}
