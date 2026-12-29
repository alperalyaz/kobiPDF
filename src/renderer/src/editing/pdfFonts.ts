import type { PageSize } from '../store/useAppStore'

export interface RunFont {
  /** As stored in the file, e.g. "ABCDEF+Arial,Bold". */
  name: string
  bold: boolean
  italic: boolean
}

type MupdfDocument = import('mupdf').PDFDocument

/** Opens (or reuses) the file for reading. The document stays cached until other bytes are asked for. */
async function openCached(bytes: Uint8Array): Promise<MupdfDocument> {
  const mupdf = await import('mupdf')
  if (cached?.bytes !== bytes) {
    cached?.doc.destroy()
    cached = { bytes, doc: mupdf.Document.openDocument(bytes, 'application/pdf') as MupdfDocument }
  }
  return cached.doc
}

let cached: { bytes: Uint8Array; doc: MupdfDocument } | null = null

/**
 * Finds the font of the text run that starts at (x, baseline) in the page
 * frame. pdf.js no longer reports real font names, so MuPDF reads them.
 */
export async function fontAt(
  bytes: Uint8Array,
  pageIndex: number,
  info: PageSize,
  x: number,
  baseline: number
): Promise<RunFont | null> {
  try {
    const page = (await openCached(bytes)).loadPage(pageIndex)
    const [a, b, c, d, e, f] = page.getTransform()
    const ux = info.viewBox[0] + x
    const uy = info.viewBox[3] - baseline
    const px = a * ux + c * uy + e
    const py = b * ux + d * uy + f
    let best: import('mupdf').Font | null = null
    let bestDistance = Infinity
    page.toStructuredText('preserve-whitespace').walk({
      onChar(_c, origin, font) {
        const distance = Math.hypot(origin[0] - px, origin[1] - py)
        if (distance < bestDistance) {
          bestDistance = distance
          best = font
        }
      }
    })
    const font = best as import('mupdf').Font | null
    if (!font || bestDistance > 3) return null
    return { name: font.getName(), bold: font.isBold(), italic: font.isItalic() }
  } catch (err) {
    console.error('Could not read the font of the edited text', err)
    return null
  }
}

/** A horizontal text run as pdf.js reports it, in the page frame. */
export interface PageRun {
  text: string
  x: number
  baseline: number
  width: number
}

/**
 * Exact left and right edge of characters [from, to) of a run. The on-screen text layer is drawn
 * with a stand-in font, so its letter positions are not reliable inside a run.
 * Null when the characters cannot be matched one to one.
 */
export async function runSlice(
  bytes: Uint8Array,
  pageIndex: number,
  info: PageSize,
  run: PageRun,
  from: number,
  to: number
): Promise<{ left: number; right: number } | null> {
  try {
    const page = (await openCached(bytes)).loadPage(pageIndex)
    const [a, b, c, d, e, f] = page.getTransform()
    const det = a * d - b * c
    const toFrame = (px: number, py: number): { x: number; y: number } => ({
      x: (d * (px - e) - c * (py - f)) / det - info.viewBox[0],
      y: info.viewBox[3] - (a * (py - f) - b * (px - e)) / det
    })
    const glyphs: { char: string; left: number; right: number }[] = []
    page.toStructuredText('preserve-whitespace').walk({
      onChar(char, origin, _font, _size, quad) {
        if (char.trim() === '') return
        const o = toFrame(origin[0], origin[1])
        if (Math.abs(o.y - run.baseline) > 0.5 || o.x < run.x - 0.5 || o.x > run.x + run.width + 0.5) return
        const xs = [toFrame(quad[0], quad[1]).x, toFrame(quad[2], quad[3]).x, toFrame(quad[4], quad[5]).x, toFrame(quad[6], quad[7]).x]
        glyphs.push({ char, left: Math.min(...xs), right: Math.max(...xs) })
      }
    })
    glyphs.sort((p, q) => p.left - q.left)
    const visible = [...run.text].filter((char) => char.trim() !== '')
    if (visible.length !== glyphs.length || visible.some((char, i) => char !== glyphs[i].char)) return null
    const count = (text: string): number => [...text].filter((char) => char.trim() !== '').length
    const first = count(run.text.slice(0, from))
    const last = first + count(run.text.slice(from, to)) - 1
    if (last < first) return null
    return { left: glyphs[first].left, right: glyphs[last].right }
  } catch (err) {
    console.error('Could not measure the selected text', err)
    return null
  }
}
