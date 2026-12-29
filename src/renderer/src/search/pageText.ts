import type { Rect } from '../editing/types'
import type { PageSize } from '../store/useAppStore'

/** Text of one page with the box of every character, in the unrotated page frame. */
export interface PageText {
  text: string
  /** x, y, width, height for each UTF-16 unit of `text`; line breaks have an empty box. */
  boxes: Float32Array
  /** Comments, text boxes and form fields stored in the file. `visible`: readable on the page itself. */
  notes: { text: string; rect: Rect; visible: boolean }[]
}

type MupdfDocument = import('mupdf').PDFDocument

const EMPTY: PageText = { text: '', boxes: new Float32Array(0), notes: [] }

interface Entry {
  bytes: Uint8Array
  pages: (PageText | undefined)[]
}

/** One entry per open tab, for its current bytes only: undo steps must not keep old text alive. */
const cache = new Map<string, Entry>()

export function forgetClosedTabs(open: string[]): void {
  for (const id of cache.keys()) if (!open.includes(id)) cache.delete(id)
}

export interface PageReader {
  read: (pageIndex: number) => PageText
  close: () => void
}

/**
 * Reads page text on demand. Each reader has its own MuPDF document: the one shared by Edit Text is
 * closed whenever another file is asked for. Always call `close`.
 */
export async function openPageReader(tabId: string, bytes: Uint8Array, sizes: PageSize[]): Promise<PageReader> {
  const mupdf = await import('mupdf')
  let entry = cache.get(tabId)
  if (entry?.bytes !== bytes) {
    entry = { bytes, pages: [] }
    cache.set(tabId, entry)
  }
  const { pages } = entry
  let doc: MupdfDocument | null = null
  return {
    read: (pageIndex) => {
      const known = pages[pageIndex]
      if (known) return known
      let result = EMPTY
      try {
        doc ??= mupdf.Document.openDocument(bytes, 'application/pdf') as MupdfDocument
        result = readPage(doc, pageIndex, sizes[pageIndex])
      } catch (err) {
        console.error(`Page ${pageIndex + 1} could not be read for searching`, err)
      }
      pages[pageIndex] = result
      return result
    },
    close: () => {
      doc?.destroy()
      doc = null
    }
  }
}

function readPage(doc: MupdfDocument, pageIndex: number, size: PageSize): PageText {
  const page = doc.loadPage(pageIndex)
  try {
    const [a, b, c, d, e, f] = page.getTransform()
    const det = a * d - b * c
    const toFrame = (x: number, y: number): [number, number] => [
      (d * (x - e) - c * (y - f)) / det - size.viewBox[0],
      size.viewBox[3] - (a * (y - f) - b * (x - e)) / det
    ]
    const boxOf = (points: [number, number][]): Rect => {
      const xs = points.map((p) => p[0])
      const ys = points.map((p) => p[1])
      const x = Math.min(...xs)
      const y = Math.min(...ys)
      return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
    }

    let text = ''
    const boxes: number[] = []
    const structured = page.toStructuredText('preserve-whitespace')
    try {
      structured.walk({
        onChar(char, _origin, _font, _size, quad) {
          const box = boxOf([
            toFrame(quad[0], quad[1]),
            toFrame(quad[2], quad[3]),
            toFrame(quad[4], quad[5]),
            toFrame(quad[6], quad[7])
          ])
          text += char
          for (let i = 0; i < char.length; i++) boxes.push(box.x, box.y, box.width, box.height)
        },
        endLine() {
          text += '\n'
          boxes.push(0, 0, 0, 0)
        }
      })
    } finally {
      structured.destroy()
    }

    const notes: PageText['notes'] = []
    for (const annotation of page.getAnnotations()) {
      const contents = annotation.getContents()
      if (!contents?.trim()) continue
      const [x0, y0, x1, y1] = annotation.getBounds()
      // A text box stands on the page for everyone to read; other comments only open on a click.
      const visible = annotation.getType() === 'FreeText'
      notes.push({ text: contents, rect: boxOf([toFrame(x0, y0), toFrame(x1, y1)]), visible })
    }
    for (const field of page.getWidgets()) {
      const value = field.isText() || field.isChoice() ? field.getValue() : ''
      if (!value.trim()) continue
      const [x0, y0, x1, y1] = field.getBounds()
      notes.push({ text: value, rect: boxOf([toFrame(x0, y0), toFrame(x1, y1)]), visible: true })
    }
    return { text, boxes: new Float32Array(boxes), notes }
  } finally {
    page.destroy()
  }
}
