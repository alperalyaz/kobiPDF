import type { PDFDocumentProxy } from 'pdfjs-dist'
import { renderPageToCanvas } from './pdfService'

const PRINT_SCALE = 2

export interface PrintPageImage {
  /** 1-based page number in the document. */
  page: number
  src: string
}

/**
 * Rasterizes every page for the in-app preview and for the print stylesheet.
 * The caller must call `revoke` when the images are no longer shown.
 */
export async function renderPrintPages(
  pdf: PDFDocumentProxy
): Promise<{ pages: PrintPageImage[]; revoke: () => void }> {
  const pages: PrintPageImage[] = []
  const canvas = document.createElement('canvas')
  for (let i = 1; i <= pdf.numPages; i++) {
    await renderPageToCanvas(pdf, i, canvas, PRINT_SCALE).promise
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
    if (!blob) continue
    pages.push({ page: i, src: URL.createObjectURL(blob) })
  }
  return {
    pages,
    revoke: () => pages.forEach((page) => URL.revokeObjectURL(page.src))
  }
}

/**
 * Puts the chosen pages into `#print-root` so the print stylesheet sends only those.
 * Resolves once every image is decoded, so no page can be printed before its picture is ready.
 */
export async function mountPrintRoot(pages: PrintPageImage[]): Promise<() => void> {
  document.getElementById('print-root')?.remove()
  const root = document.createElement('div')
  root.id = 'print-root'
  const images = pages.map((page) => {
    const sheet = document.createElement('div')
    sheet.className = 'print-page'
    const img = document.createElement('img')
    img.src = page.src
    img.alt = ''
    sheet.appendChild(img)
    root.appendChild(sheet)
    return img
  })
  document.body.appendChild(root)
  try {
    await Promise.all(images.map((img) => img.decode()))
  } catch (err) {
    root.remove()
    throw err
  }
  return () => root.remove()
}
