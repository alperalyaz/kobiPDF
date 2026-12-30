export const IpcChannels = {
  fileOpen: 'file:open',
  fileOpenMany: 'file:open-many',
  fileReadPath: 'file:read-path',
  fileSave: 'file:save',
  fileSaveAs: 'file:save-as',
  fileOpenExternal: 'file:open-external',
  fileOpenDropped: 'file:open-dropped',
  recentList: 'recent:list',
  recentOpen: 'recent:open',
  recentForget: 'recent:forget',
  editCommand: 'edit:command',
  imageOpen: 'image:open',
  dirPick: 'dir:pick',
  fileWriteInDir: 'file:write-in-dir',
  appPrint: 'app:print',
  appGetPrinters: 'app:get-printers',
  appGetPendingFile: 'app:get-pending-file',
  appSetDirty: 'app:set-dirty',
  appCloseRequested: 'app:close-requested',
  appConfirmClose: 'app:confirm-close',
  appDefaultPdfStatus: 'app:default-pdf-status',
  appOpenDefaultApps: 'app:open-default-apps',
  fontsList: 'fonts:list',
  fontsRead: 'fonts:read'
} as const

/** Document fonts read from the OS font folder. The installer does not ship these files. */
export const SYSTEM_FONT_IDS = [
  'arial',
  'times',
  'calibri',
  'georgia',
  'verdana',
  'courier',
  'trebuchet',
  'segoe',
  'consolas',
  'palatino',
  'candara',
  'constantia',
  'corbel',
  'tahoma'
] as const

export type SystemFontId = (typeof SYSTEM_FONT_IDS)[number]

export type FileErrorCode =
  | 'CANCELLED'
  | 'EACCES'
  | 'ENOENT'
  /** Snap: the file is in a folder the package may only reach through the file dialog. */
  | 'SANDBOX'
  | 'CORRUPT'
  | 'NOT_ALLOWED'
  | 'UNSUPPORTED_IMAGE'
  | 'NO_PRINTER'
  | 'NOT_PDF'
  | 'UNKNOWN'

export type Result<T> = { ok: true; value: T } | { ok: false; code: FileErrorCode; message?: string }

export interface OpenedFile {
  /** null on Android: a picked file has no lasting path, so Save writes a copy instead. */
  path: string | null
  name: string
  data: Uint8Array
}

export interface OpenedImage {
  name: string
  data: Uint8Array
  format: 'png' | 'jpg'
}

export interface SavedFile {
  path: string
  name: string
  /** Where the user can find the file, when the name alone does not say it (Android). */
  location?: string
}

/** A PDF opened or saved before; `path` is only a key for openRecent. */
export interface RecentFile {
  path: string
  name: string
  folder: string
}

export const EDIT_COMMANDS = ['cut', 'copy', 'paste', 'selectAll'] as const
export type EditCommand = (typeof EDIT_COMMANDS)[number]

export type AppLanguage = 'tr' | 'en'

/** 'unsupported': not Windows, or a development build that Windows does not know about. */
export type DefaultPdfStatus = 'default' | 'notDefault' | 'unsupported'

export interface PrinterInfo {
  name: string
  displayName: string
  /** The Windows default printer. */
  isDefault?: boolean
}

export interface PrintRequest {
  deviceName?: string
  copies: number
}

export interface PdfHandler {
  state: 'default' | 'other' | 'none'
  label?: string
  packageName?: string
}

export interface KobiPdfApi {
  platform: string
  openFile: () => Promise<Result<OpenedFile>>
  openFiles: () => Promise<Result<OpenedFile[]>>
  readFile: (path: string) => Promise<Result<OpenedFile>>
  saveFile: (path: string, data: Uint8Array) => Promise<Result<SavedFile>>
  saveFileAs: (data: Uint8Array, suggestedName?: string) => Promise<Result<SavedFile>>
  openImage: () => Promise<Result<OpenedImage>>
  pickDirectory: () => Promise<Result<string>>
  writeInDirectory: (dir: string, fileName: string, data: Uint8Array) => Promise<Result<SavedFile>>
  getPrinters: () => Promise<PrinterInfo[]>
  print: (request: PrintRequest) => Promise<Result<void>>
  listSystemFonts: () => Promise<SystemFontId[]>
  readSystemFont: (id: SystemFontId, variant: number) => Promise<Uint8Array | null>
  getPendingFile: () => Promise<string | null>
  getDefaultPdfStatus: () => Promise<DefaultPdfStatus>
  openDefaultAppsSettings: () => Promise<void>
  setDirty: (dirty: boolean) => void
  confirmClose: () => void
  onCloseRequested: (callback: () => void) => () => void
  onOpenExternalFile: (callback: (path: string) => void) => () => void
  /** Desktop: reads a PDF dropped onto the window. Its path is worked out from the File itself. */
  openDroppedFile?: (file: File) => Promise<Result<OpenedFile>>
  recentFiles?: () => Promise<RecentFile[]>
  openRecent?: (path: string) => Promise<Result<OpenedFile>>
  /** Takes one file off the recent list, or all of them. */
  forgetRecent?: (path?: string) => Promise<void>
  /** Desktop: Cut, Copy, ... on whatever has the focus, as if the shortcut was pressed. */
  editCommand?: (command: EditCommand) => Promise<void>
  /** Opens the system share sheet for a saved file. Android only. */
  shareFile?: (path: string) => Promise<void>
  /** Android: which app opens PDFs now ("none" = the system asks every time). */
  pdfHandler?: () => Promise<PdfHandler>
  /** Android: opens a small PDF so the system's "Open with" sheet appears (pick kobiPDF + Always). */
  choosePdfHandler?: () => Promise<void>
  /** Android: opens the settings page of the given app, where its "Open by default" can be cleared. */
  openAppSettings?: (packageName: string) => Promise<void>
  /** Android: called when the app comes back to the front, or kobiPDF was picked in the "Open with" sheet. */
  onPdfHandlerChange?: (cb: (chosen: boolean) => void) => () => void
  /**
   * Android: the newest PDF another app handed over ("Open with", "Share"), taken off the queue; null when
   * none waits. onOpenExternalFile only signals that one arrived.
   */
  takeIncomingFile?: () => Promise<{ id: string; name: string } | null>
  /** Android: reads a file from takeIncomingFile (copied and checked to be a PDF natively), then forgets it. */
  readIncomingFile?: (id: string, name: string) => Promise<Result<OpenedFile>>
}
