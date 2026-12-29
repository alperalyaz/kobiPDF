import type { PDFDocumentProxy } from 'pdfjs-dist'
import { renderPageToCanvas } from './pdfService'

/** The preview is only looked at; paper needs 300 dots per inch (a PDF point is 1/72 inch). */
export const PREVIEW_SCALE = 1.5
export const PAPER_SCALE = 300 / 72

export interface PrintPageImage {
  /** 1-based page number in the document. */
  page: number
  src: string
}

export interface RenderedPages {
  pages: PrintPageImage[]
  /** Frees the images; call it when they are no longer shown. */
  revoke: () => void
}

/**
 * Rasterizes the given pages one after another. Returns null when `cancelled` turns true.
 * A page that cannot be drawn throws: a print job must never silently miss a page.
 */
export async function renderPrintPages(
  pdf: PDFDocumentProxy,
  numbers: number[],
  scale: number,
  options: { onPage?: (done: number) => void; cancelled?: () => boolean } = {}
): Promise<RenderedPages | null> {
  const pages: PrintPageImage[] = []
  const revoke = (): void => pages.forEach((page) => URL.revokeObjectURL(page.src))
  const canvas = document.createElement('canvas')
  try {
    for (const [i, page] of numbers.entries()) {
      if (options.cancelled?.()) {
        revoke()
        return null
      }
      options.onPage?.(i)
      await renderPageToCanvas(pdf, page, canvas, scale, 1).promise
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
      // Without this pdf.js keeps the pictures of every page until the end: gigabytes for a long scan.
      ;(await pdf.getPage(page)).cleanup()
      if (!blob) throw new Error(`Page ${page} could not be drawn for printing`)
      pages.push({ page, src: URL.createObjectURL(blob) })
    }
    // Also when Cancel was pressed during the last page.
    if (options.cancelled?.()) {
      revoke()
      return null
    }
  } catch (err) {
    revoke()
    throw err
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
  return { pages, revoke }
}

/**
 * Puts the chosen pages into `#print-root` so the print stylesheet sends only those.
 * Resolves once every image has loaded, so no page can be printed before its picture is ready.
 * (Not `decode()`: that would hold every 300 dpi page in memory at the same time.)
 */
export async function mountPrintRoot(pages: PrintPageImage[]): Promise<() => void> {
  document.getElementById('print-root')?.remove()
  const root = document.createElement('div')
  root.id = 'print-root'
  const loads = pages.map((page) => {
    const sheet = document.createElement('div')
    sheet.className = 'print-page'
    const img = document.createElement('img')
    img.alt = ''
    const loaded = new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error(`Page ${page.page} could not be loaded for printing`))
    })
    img.src = page.src
    sheet.appendChild(img)
    root.appendChild(sheet)
    return loaded
  })
  document.body.appendChild(root)
  try {
    await Promise.all(loads)
  } catch (err) {
    root.remove()
    throw err
  }
  return () => root.remove()
}
