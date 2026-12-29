import { PDFDocument } from 'pdf-lib'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { OpenedFile, Result } from '../../../shared/ipc'
import { isDialogOpen, openDialog } from '../components/dialogs/dialogStore'
import { commitDraft } from '../editing/draft'
import { exportEdits } from '../editing/exportEdits'
import { isDirty, markSaved } from '../editing/history'
import { useAppStore } from '../store/useAppStore'
import { useEditStore } from '../store/useEditStore'
import i18n from '../locales/i18n'
import { closeTab, discardParked, findOpenDocument, openInTab, switchDocument, type UnlockedFile } from './documentTabs'
import { isBusy, runBusy } from './busy'
import { loadPdf, PdfLoadError } from './pdfService'
import { confirmPasswordChange, finishFile, isPasswordCancel, mayEdit, mayPrint, unlockFile } from './security'
import { mountPrintRoot, PAPER_SCALE, PREVIEW_SCALE, renderPrintPages, type RenderedPages } from './printService'

const store = useAppStore.getState
const edit = useEditStore.getState

export function reportFailure(result: Extract<Result<unknown>, { ok: false }>): void {
  if (result.code === 'CANCELLED') return
  if (result.message) console.error(result.code, result.message)
  store().showNotice({ kind: 'error', key: `errors.${result.code}` })
}

/** Shows a notice for errors thrown while modifying a document with pdf-lib. */
export function reportEditError(err: unknown): void {
  console.error(err)
  const encrypted = err instanceof Error && /encrypt/i.test(`${err.name} ${err.message}`)
  store().showNotice({ kind: 'error', key: encrypted ? 'errors.ENCRYPTED' : 'errors.editFailed' })
}

/** Commits the open text box and returns the bytes with all edits written into the PDF. */
export async function exportCurrent(): Promise<Uint8Array | null> {
  commitDraft()
  const doc = store().document
  if (!doc) return null
  return exportEdits(doc.bytes, edit().objects, doc.pageSizes)
}

/** Shows a document in its own tab and starts a fresh edit history. */
export async function showDocument(
  file: UnlockedFile,
  options: { unsaved?: boolean } = {}
): Promise<void> {
  const { pdf, pageSizes } = await loadPdf(file.data)
  await openInTab(file, { pdf, pageSizes }, options.unsaved ? null : file.data)
}

let opening: Promise<unknown> = Promise.resolve()

/** One file at a time: several may arrive together, and each may ask for a password. */
function loadOpenedFile(result: Result<OpenedFile>): Promise<void> {
  const next = opening.then(() => loadNow(result))
  opening = next.catch(() => undefined)
  return next
}

async function loadNow(result: Result<OpenedFile>): Promise<void> {
  if (!result.ok) {
    reportFailure(result)
    return
  }
  // A file opened from Explorer waits for an open question or a running save, and never covers it.
  while (isDialogOpen() || isBusy()) await new Promise((resolve) => window.setTimeout(resolve, 200))
  const { setLoading, showNotice } = store()
  setLoading(true)
  try {
    const { path, name, data } = result.value
    // Already open: go to its tab instead of asking for the password again.
    const open = findOpenDocument(path)
    if (open) {
      await switchDocument(open)
    } else {
      const unlocked = await unlockFile(name, data)
      await showDocument({ path, name, data: unlocked.bytes, security: unlocked.security })
    }
    showNotice(null)
  } catch (err) {
    if (isPasswordCancel(err)) return
    console.error(err)
    const code = err instanceof PdfLoadError ? err.code : 'UNKNOWN'
    showNotice({ kind: 'error', key: `errors.${code}` })
  } finally {
    setLoading(false)
  }
}

/** Asks what to do with unsaved changes. Resolves true when it is fine to continue. */
export async function confirmUnsaved(): Promise<boolean> {
  commitDraft()
  const doc = store().document
  if (!doc || !isDirty(store(), edit())) return true
  const choice = await openDialog({ type: 'unsaved', name: doc.name })
  if (choice === 'cancel') return false
  if (choice === 'discard') return true
  return save()
}

export async function openFromDialog(): Promise<void> {
  await loadOpenedFile(await window.api.openFile())
}

export async function openRecent(path: string): Promise<void> {
  if (window.api.openRecent) await loadOpenedFile(await window.api.openRecent(path))
}

/** PDFs dropped onto the window, each in its own tab. */
export async function openDropped(files: File[]): Promise<void> {
  for (const file of files) {
    const result = await window.api.openDroppedFile?.(file)
    if (result) await loadOpenedFile(result)
  }
}

/**
 * Phone: one document at a time (memory, and no tab strip). Settles the open document's unsaved
 * changes first, then replaces it with the picked file. Cancelling the picker keeps the old one.
 */
export async function openReplacing(): Promise<void> {
  if (isBusy()) return
  const previous = store().activeDocumentId
  if (previous && !(await confirmUnsaved())) return
  await openFromDialog()
  const current = store().activeDocumentId
  if (previous && current !== previous) await discardParked(previous)
}

let untitledCount = 0

/** Asks for a page size and opens a new document with one blank page in its own tab. */
export async function newDocument(): Promise<void> {
  const size = await openDialog({ type: 'newDocument' })
  if (!size) return
  const pdf = await PDFDocument.create()
  pdf.addPage([size.width, size.height])
  untitledCount += 1
  const base = i18n.t('common.untitled')
  const name = untitledCount === 1 ? `${base}.pdf` : `${base} ${untitledCount}.pdf`
  store().setLoading(true)
  try {
    await showDocument({ path: null, name, data: await pdf.save(), security: null }, { unsaved: true })
  } finally {
    store().setLoading(false)
  }
}

export async function openFromPath(path: string): Promise<void> {
  // Android: "path" only signals that another app handed over a PDF; it waits in the incoming queue.
  if (__ANDROID__) return openIncoming()
  await loadOpenedFile(await window.api.readFile(path))
}

let incomingChain: Promise<void> = Promise.resolve()

/**
 * Android: opens the newest PDF from another app. Runs one at a time; a file that arrives during a save
 * waits for it. The file is copied and checked first, so the "save changes?" question is only asked
 * for a file that will really open; then it replaces the open document (one document on a phone).
 */
function openIncoming(): Promise<void> {
  incomingChain = incomingChain.then(openIncomingNow).catch((err) => console.error(err))
  return incomingChain
}

async function openIncomingNow(): Promise<void> {
  const api = window.api
  if (!api.takeIncomingFile || !api.readIncomingFile) return
  while (isBusy()) await new Promise((resolve) => window.setTimeout(resolve, 300))
  const item = await api.takeIncomingFile()
  if (!item) return
  const read = api.readIncomingFile
  const result = await runBusy('common.loading', () => read(item.id, item.name))
  if (!result.ok) {
    reportFailure(result)
    return
  }
  const previous = store().activeDocumentId
  if (previous && !(await confirmUnsaved())) return
  await loadOpenedFile(result)
  const current = store().activeDocumentId
  if (previous && current !== previous) await discardParked(previous)
}

async function exportOrReport(): Promise<Uint8Array | null> {
  try {
    return await exportCurrent()
  } catch (err) {
    reportEditError(err)
    return null
  }
}

const SAVING = 'common.saving'

/** The bytes to write: all edits applied and kobiPDF in the document info. Slow for large files. */
async function prepareBytes(): Promise<Uint8Array | null> {
  const security = store().document?.security ?? null
  // A document that may not be changed is copied exactly as it was.
  if (security && !mayEdit(security)) return security.original
  const bytes = await exportOrReport()
  if (!bytes) return null
  try {
    return await finishFile(bytes, security)
  } catch (err) {
    console.error(err)
    store().showNotice({ kind: 'error', key: security ? 'errors.protectFailed' : 'errors.editFailed' })
    return null
  }
}

/**
 * Remembers the document on screen. A dialog does not stop a file from being opened from Explorer, so
 * after one, check that the work still goes to the same document; tells the user when it does not.
 * `content`: its pages must not have changed either.
 */
export function holdDocument(content = false): () => boolean {
  const { activeDocumentId, document } = store()
  return () => {
    const now = store()
    if (now.activeDocumentId === activeDocumentId && (!content || now.document?.bytes === document?.bytes)) return true
    now.showNotice({ kind: 'error', key: 'errors.documentChanged' })
    return false
  }
}

async function writeAs(name: string, bytes: Uint8Array, sameDocument: () => boolean): Promise<boolean> {
  const result = await window.api.saveFileAs(bytes, name)
  if (!result.ok) {
    reportFailure(result)
    return false
  }
  if (!sameDocument()) return false
  store().updateDocument({ path: result.value.path, name: result.value.name })
  markSaved()
  store().showNotice({ kind: 'success', key: 'messages.saved', params: { name: result.value.location ?? result.value.name } })
  return true
}

export async function saveAs(): Promise<boolean> {
  if (isBusy()) return false
  const doc = store().document
  const sameDocument = holdDocument()
  if (!doc || !(await confirmPasswordChange(doc.security)) || !sameDocument()) return false
  // Android has no save dialog, so writing belongs to the long work. On the desktop the dialog
  // must not sit behind the busy overlay.
  if (__ANDROID__) {
    return runBusy(SAVING, async () => {
      const bytes = await prepareBytes()
      return bytes && sameDocument() ? writeAs(doc.name, bytes, sameDocument) : false
    })
  }
  const bytes = await runBusy(SAVING, prepareBytes)
  return bytes && sameDocument() ? writeAs(doc.name, bytes, sameDocument) : false
}

export async function save(): Promise<boolean> {
  if (isBusy()) return false
  const doc = store().document
  if (!doc) return false
  if (!doc.path) return saveAs()
  const sameDocument = holdDocument()
  if (!(await confirmPasswordChange(doc.security)) || !sameDocument()) return false
  const path = doc.path
  return runBusy(SAVING, async () => {
    const bytes = await prepareBytes()
    if (!bytes || !sameDocument()) return false
    const { activeDocumentId } = store()
    const result = await window.api.saveFile(path, bytes)
    if (!result.ok) {
      reportFailure(result)
      return false
    }
    // Another tab may have come to the front while the file was being written.
    if (store().activeDocumentId !== activeDocumentId) return false
    markSaved()
    store().showNotice({ kind: 'success', key: 'messages.saved', params: { name: result.value.location ?? result.value.name } })
    return true
  })
}

/** Android: saves (a copy, the first time) and opens the share sheet for that file. */
export async function share(): Promise<void> {
  if (isBusy() || !window.api.shareFile || !(await save())) return
  // The busy overlay is gone by now, so it does not sit over the share sheet.
  const path = store().document?.path
  if (path) await window.api.shareFile(path)
}

export async function print(): Promise<void> {
  const doc = store().document
  if (isBusy() || !doc) return
  if (!mayPrint(doc.security)) return store().showNotice({ kind: 'info', key: 'errors.PRINT_RESTRICTED' })
  const bytes = await exportOrReport()
  if (!bytes) return
  // Its own copy: the document on screen may be closed or replaced while pages are being drawn.
  let printDoc: PDFDocumentProxy | null = null
  let preview: RenderedPages | null = null
  let sheets: RenderedPages | null = null
  let unmount: (() => void) | null = null
  let cancelled = false
  const options = (total: number): Parameters<typeof renderPrintPages>[3] => ({
    onPage: (i) => store().setBusyProgress({ done: i + 1, total, cancel: () => (cancelled = true) }),
    cancelled: () => cancelled
  })
  try {
    const ready = await runBusy('common.loading', async () => {
      const pdf = (await loadPdf(bytes)).pdf
      printDoc = pdf
      const all = Array.from({ length: pdf.numPages }, (_, i) => i + 1)
      preview = await renderPrintPages(pdf, all, PREVIEW_SCALE, options(all.length))
      store().setBusyProgress(null)
      return { pdf, pages: preview?.pages ?? [], printers: await window.api.getPrinters().catch(() => []) }
    })
    if (cancelled || !preview) return
    const choice = await openDialog({
      type: 'print',
      pageCount: ready.pages.length,
      currentPage: Math.min(store().currentPage, ready.pages.length),
      previews: ready.pages,
      printers: ready.printers
    })
    if (!choice) return
    const result = await runBusy('common.printing', async () => {
      sheets = await renderPrintPages(ready.pdf, choice.pages, PAPER_SCALE, options(choice.pages.length))
      if (!sheets) return null
      unmount = await mountPrintRoot(sheets.pages)
      store().setBusyProgress(null)
      if (cancelled) return null
      return window.api.print({ deviceName: choice.deviceName, copies: choice.copies })
    })
    if (result && !result.ok) reportFailure(result)
  } catch (err) {
    console.error(err)
    store().showNotice({ kind: 'error', key: 'errors.printFailed' })
  } finally {
    ;(unmount as (() => void) | null)?.()
    ;(sheets as RenderedPages | null)?.revoke()
    ;(preview as RenderedPages | null)?.revoke()
    void (printDoc as PDFDocumentProxy | null)?.loadingTask.destroy()
  }
}

export async function closeDocument(id?: string): Promise<void> {
  await closeTab(id)
}

export { confirmEveryUnsaved, anyDocumentDirty } from './documentTabs'
