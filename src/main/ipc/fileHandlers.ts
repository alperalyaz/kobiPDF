import { access, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'

/**
 * File name for display. Names made on a Mac or by some apps store letters
 * such as İ, Ş, Ö as a base letter plus a separate mark ("I" + dot), which the
 * interface font draws as a box. NFC joins them back into single letters.
 * Only the shown name changes; the path on disk is kept as it is.
 */
function displayName(path: string): string {
  return basename(path).normalize('NFC')
}
import { BrowserWindow, dialog, ipcMain } from 'electron'
import { defaultPrinterName } from '../defaultPrinter'
import { pathKey } from '../pathKey'
import { forgetFile, isRecent, recentPaths, rememberFile } from '../recentFiles'
import {
  EDIT_COMMANDS,
  IpcChannels,
  type EditCommand,
  type RecentFile,
  type FileErrorCode,
  type OpenedFile,
  type OpenedImage,
  type Result,
  type PrintRequest,
  type PrinterInfo,
  type SavedFile
} from '../../shared/ipc'

/**
 * The renderer may only read/write paths the user explicitly chose (dialog,
 * command line, OS "open with"), never arbitrary paths it supplies itself.
 */
const approvedPaths = new Set<string>()
const approvedDirs = new Set<string>()

export function approvePath(path: string): string {
  const normalized = resolve(path)
  approvedPaths.add(pathKey(normalized))
  return normalized
}

function approveDirectory(dir: string): string {
  const normalized = resolve(dir)
  approvedDirs.add(pathKey(normalized))
  return normalized
}

function isApproved(path: string): boolean {
  return approvedPaths.has(pathKey(path))
}

function toErrorCode(err: unknown): FileErrorCode {
  const code = (err as NodeJS.ErrnoException | undefined)?.code
  switch (code) {
    case 'EACCES':
    case 'EPERM':
    case 'EBUSY':
      return 'EACCES'
    case 'ENOENT':
      return 'ENOENT'
    default:
      return 'UNKNOWN'
  }
}

function fail<T>(code: FileErrorCode, err?: unknown): Result<T> {
  return { ok: false, code, message: err instanceof Error ? err.message : undefined }
}

function looksLikePdf(data: Uint8Array): boolean {
  // The %PDF- header may be preceded by junk bytes; the spec tolerates up to 1024.
  const head = Buffer.from(data.subarray(0, 1024)).toString('latin1')
  return head.includes('%PDF-')
}

async function readPdf(path: string): Promise<Result<OpenedFile>> {
  try {
    const data = new Uint8Array(await readFile(path))
    if (!looksLikePdf(data)) return fail('CORRUPT')
    return { ok: true, value: { path, name: displayName(path), data } }
  } catch (err) {
    return fail(toErrorCode(err), err)
  }
}

/** Opens a PDF for the user, who will find it under recent files next time. */
async function openPdf(path: string): Promise<Result<OpenedFile>> {
  const result = await readPdf(path)
  if (result.ok) rememberFile(path)
  else if ((result.code === 'ENOENT' || result.code === 'EACCES') && outsideSnap(path)) return { ...result, code: 'SANDBOX' }
  return result
}

/**
 * Whether a snap has no direct access to this path: only the visible files of the home folder are open to
 * it, plus whatever is picked in the desktop's own file dialog (/run/user/.../doc).
 */
function outsideSnap(path: string): boolean {
  const home = process.env['SNAP_REAL_HOME']
  if (process.platform !== 'linux' || !process.env['SNAP'] || !home) return false
  return !path.startsWith('/run/user/') && (!path.startsWith(`${home}/`) || path.startsWith(`${home}/.`))
}

async function writePdf(path: string, data: Uint8Array): Promise<Result<SavedFile>> {
  try {
    await writeFile(path, data)
    return { ok: true, value: { path, name: displayName(path) } }
  } catch (err) {
    return fail(toErrorCode(err), err)
  }
}

function imageFormat(data: Uint8Array): 'png' | 'jpg' | null {
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'png'
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg'
  return null
}

async function showOpen(
  sender: Electron.WebContents,
  options: Electron.OpenDialogOptions
): Promise<string[]> {
  const win = BrowserWindow.fromWebContents(sender)
  const withFolder = { defaultPath: dialogFolder() ?? undefined, ...options }
  const { canceled, filePaths } = win
    ? await dialog.showOpenDialog(win, withFolder)
    : await dialog.showOpenDialog(withFolder)
  return canceled ? [] : filePaths
}

/**
 * Folder a file dialog starts in, or null to leave it to the system. Inside a snap the system's answer is
 * the snap's own hidden folder, where users would not find their files again.
 */
function dialogFolder(): string | null {
  const home = process.env['SNAP_REAL_HOME']
  if (process.platform !== 'linux' || !process.env['SNAP'] || !home) return null
  const recent = recentPaths().find((path) => path.startsWith(`${home}/`) && !path.startsWith(`${home}/snap/`))
  return recent ? dirname(recent) : home
}

/**
 * Path picked in the save dialog, or null. Linux dialogs do not add ".pdf" to a typed name, and a file
 * without it would not open again. The name is completed when that is safe; otherwise the dialog comes
 * back with the full name, because the user has to confirm replacing a file, and the desktop portal
 * (/run/user/.../doc) only lets the app write the exact name that was picked.
 */
async function showSave(sender: Electron.WebContents, suggestedName: string): Promise<string | null> {
  const win = BrowserWindow.fromWebContents(sender)
  const folder = dialogFolder()
  let defaultPath = folder ? join(folder, basename(suggestedName)) : suggestedName
  for (;;) {
    const options: Electron.SaveDialogOptions = { defaultPath, filters: PDF_FILTER }
    const { canceled, filePath } = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
    if (canceled || !filePath) return null
    if (process.platform !== 'linux' || /\.pdf$/i.test(filePath)) return filePath
    const completed = `${filePath}.pdf`
    const viaPortal = /^\/run\/(user|flatpak)\//.test(filePath)
    if (!viaPortal && !(await exists(completed))) return completed
    defaultPath = viaPortal ? basename(completed) : completed
  }
}

function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  )
}

const PDF_FILTER = [{ name: 'PDF', extensions: ['pdf'] }]

export function registerFileHandlers(): void {
  ipcMain.handle(IpcChannels.fileOpen, async (event): Promise<Result<OpenedFile>> => {
    const [path] = await showOpen(event.sender, { properties: ['openFile'], filters: PDF_FILTER })
    if (!path) return fail('CANCELLED')
    return openPdf(approvePath(path))
  })

  ipcMain.handle(IpcChannels.fileOpenDropped, async (_event, path: unknown): Promise<Result<OpenedFile>> => {
    // Empty when the dropped item is not a file on disk (an e-mail attachment, for example).
    if (typeof path !== 'string' || path === '') return fail('NOT_ALLOWED')
    if (!path.toLowerCase().endsWith('.pdf')) return fail('NOT_PDF')
    return openPdf(approvePath(path))
  })

  ipcMain.handle(IpcChannels.recentList, (): RecentFile[] =>
    recentPaths().map((path) => ({ path, name: displayName(path), folder: dirname(path).normalize('NFC') }))
  )

  ipcMain.handle(IpcChannels.recentOpen, async (_event, path: unknown): Promise<Result<OpenedFile>> => {
    if (typeof path !== 'string' || !isRecent(path)) return fail('NOT_ALLOWED')
    const result = await openPdf(approvePath(path))
    if (!result.ok && result.code === 'ENOENT') forgetFile(path)
    return result
  })

  ipcMain.handle(IpcChannels.recentForget, (_event, path: unknown): void => {
    forgetFile(typeof path === 'string' ? path : undefined)
  })

  ipcMain.handle(IpcChannels.editCommand, (event, command: unknown): void => {
    if (EDIT_COMMANDS.includes(command as EditCommand)) event.sender[command as EditCommand]()
  })

  ipcMain.handle(IpcChannels.fileOpenMany, async (event): Promise<Result<OpenedFile[]>> => {
    const paths = await showOpen(event.sender, {
      properties: ['openFile', 'multiSelections'],
      filters: PDF_FILTER
    })
    if (paths.length === 0) return fail('CANCELLED')
    const files: OpenedFile[] = []
    for (const path of paths) {
      const result = await readPdf(approvePath(path))
      if (!result.ok) return { ...result, message: displayName(path) }
      files.push(result.value)
    }
    return { ok: true, value: files }
  })

  ipcMain.handle(IpcChannels.imageOpen, async (event): Promise<Result<OpenedImage>> => {
    const [path] = await showOpen(event.sender, {
      properties: ['openFile'],
      filters: [{ name: 'PNG / JPG', extensions: ['png', 'jpg', 'jpeg'] }]
    })
    if (!path) return fail('CANCELLED')
    try {
      const data = new Uint8Array(await readFile(path))
      const format = imageFormat(data)
      if (!format) return fail('UNSUPPORTED_IMAGE')
      return { ok: true, value: { name: displayName(path), data, format } }
    } catch (err) {
      return fail(toErrorCode(err), err)
    }
  })

  ipcMain.handle(IpcChannels.dirPick, async (event): Promise<Result<string>> => {
    const [dir] = await showOpen(event.sender, { properties: ['openDirectory', 'createDirectory'] })
    if (!dir) return fail('CANCELLED')
    return { ok: true, value: approveDirectory(dir) }
  })

  ipcMain.handle(
    IpcChannels.fileWriteInDir,
    async (_event, dir: unknown, fileName: unknown, data: unknown): Promise<Result<SavedFile>> => {
      if (typeof dir !== 'string' || !approvedDirs.has(pathKey(dir))) {
        return fail('NOT_ALLOWED')
      }
      // Only a plain file name inside the chosen folder; no path components.
      if (
        typeof fileName !== 'string' ||
        fileName !== basename(fileName) ||
        !/^[^<>:"/\\|?*]+\.pdf$/i.test(fileName)
      ) {
        return fail('NOT_ALLOWED')
      }
      if (!(data instanceof Uint8Array)) return fail('UNKNOWN')
      return writePdf(approvePath(join(dir, fileName)), data)
    }
  )

  ipcMain.handle(IpcChannels.fileReadPath, async (_event, path: unknown) => {
    if (typeof path !== 'string' || !isApproved(path)) return fail<OpenedFile>('NOT_ALLOWED')
    return openPdf(resolve(path))
  })

  ipcMain.handle(IpcChannels.fileSave, async (_event, path: unknown, data: unknown) => {
    if (typeof path !== 'string' || !isApproved(path)) return fail<SavedFile>('NOT_ALLOWED')
    if (!(data instanceof Uint8Array)) return fail<SavedFile>('UNKNOWN')
    return writePdf(resolve(path), data)
  })

  ipcMain.handle(
    IpcChannels.fileSaveAs,
    async (event, data: unknown, suggestedName: unknown): Promise<Result<SavedFile>> => {
      if (!(data instanceof Uint8Array)) return fail('UNKNOWN')
      const filePath = await showSave(event.sender, typeof suggestedName === 'string' ? suggestedName : 'document.pdf')
      if (!filePath) return fail('CANCELLED')
      const result = await writePdf(approvePath(filePath), data)
      if (result.ok) rememberFile(result.value.path)
      return result
    }
  )

  ipcMain.handle(IpcChannels.appGetPrinters, async (event): Promise<PrinterInfo[]> => {
    const printers = await event.sender.getPrintersAsync()
    const standard = await defaultPrinterName()
    return printers.map((printer) => ({
      name: printer.name,
      displayName: printer.displayName || printer.name,
      isDefault: printer.name === standard
    }))
  })

  ipcMain.handle(IpcChannels.appPrint, async (event, request: unknown): Promise<Result<void>> => {
    const copies = Math.min(99, Math.max(1, Math.round(Number((request as PrintRequest | null)?.copies) || 1)))
    const requested = (request as PrintRequest | null)?.deviceName
    const printers = await event.sender.getPrintersAsync()
    const deviceName = typeof requested === 'string' && requested !== '' ? requested : undefined
    // Never send the pages to another printer than the one picked.
    if (deviceName && !printers.some((printer) => printer.name === deviceName)) return fail('NO_PRINTER')
    return new Promise((done) => {
      // silent skips the Windows dialog, which cannot show a preview for Electron apps.
      event.sender.print(
        {
          silent: true,
          printBackground: true,
          deviceName,
          copies,
          margins: { marginType: 'none' },
          usePrinterDefaultPageSize: true
        },
        (success, reason) => {
          if (success || reason === 'cancelled' || reason === 'canceled') {
            done(success ? { ok: true, value: undefined } : fail('CANCELLED'))
          } else {
            done(fail('UNKNOWN', new Error(reason)))
          }
        }
      )
    })
  })
}
