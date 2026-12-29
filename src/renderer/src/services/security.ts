import { openDialog } from '../components/dialogs/dialogStore'
import { isDialogOpen } from '../components/dialogs/dialogStore'
import { withKobiMetadata } from '../editing/pdfMetadata'
import { useAppStore } from '../store/useAppStore'

/**
 * How an encrypted file was protected. The document itself is kept decrypted in memory, because
 * neither pdf-lib nor the page operations can work on encrypted bytes; saving encrypts it again.
 */
export interface Security {
  /** Opens the file; empty when it opens without a password. Null: only the owner password is known. */
  userPassword: string | null
  /** Null when the file was opened without it. */
  ownerPassword: string | null
  /** The /P number of the file: what its owner allows people without the owner password to do. */
  permissions: number
  /** The file as it was read, still encrypted. */
  original: Uint8Array
}

/** Bits of /P (PDF 32000-1, table 22). */
const PRINT = 1 << 2
const MODIFY = 1 << 3
const COPY = 1 << 4
const ANNOTATE = 1 << 5
const FORM = 1 << 8
const ASSEMBLE = 1 << 10
const EDITING = [MODIFY, COPY, ANNOTATE, FORM, ASSEMBLE]

const OWNER_AUTHENTICATED = 4

const allows = (security: Security | null, bit: number): boolean =>
  !security || security.ownerPassword !== null || (security.permissions & bit) !== 0

export const mayPrint = (security: Security | null): boolean => allows(security, PRINT)
export const mayCopy = (security: Security | null): boolean => allows(security, COPY)
/** False for a file whose owner limited what can be done with it: kobiPDF then only shows it. */
export const mayEdit = (security: Security | null): boolean => EDITING.every((bit) => allows(security, bit))

export class PasswordCancelled extends Error {}

/** The user closed the password window; nothing to report. */
export const isPasswordCancel = (err: unknown): boolean => err instanceof PasswordCancelled

function mentionsEncryption(bytes: Uint8Array): boolean {
  const word = [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74] // /Encrypt
  let at = bytes.lastIndexOf(word[0])
  while (at >= 0) {
    if (word.every((code, i) => bytes[at + i] === code)) return true
    if (at === 0) return false
    at = bytes.lastIndexOf(word[0], at - 1)
  }
  return false
}

/** Asks for a password with nothing else on screen: no loading overlay above it, no other dialog lost. */
async function askPassword(name: string, kind: 'open' | 'owner', wrong: boolean): Promise<string | null> {
  const { loading, setLoading } = useAppStore.getState()
  if (loading) setLoading(false)
  try {
    while (isDialogOpen()) await new Promise((resolve) => window.setTimeout(resolve, 200))
    return await openDialog({ type: 'password', name, kind, wrong })
  } finally {
    if (loading) setLoading(true)
  }
}

/**
 * Decrypts a file, asking for its password when it needs one. Files without encryption pass through.
 * Throws PasswordCancelled when the user gives up.
 */
export async function unlockFile(name: string, bytes: Uint8Array): Promise<{ bytes: Uint8Array; security: Security | null }> {
  if (!mentionsEncryption(bytes)) return { bytes, security: null }
  const mupdf = await import('mupdf')
  let doc: import('mupdf').PDFDocument
  try {
    doc = mupdf.Document.openDocument(bytes, 'application/pdf') as import('mupdf').PDFDocument
  } catch (err) {
    // Damaged, or locked with a certificate: loading it reports the right error.
    console.error(err)
    return { bytes, security: null }
  }
  try {
    const encryption = doc.getTrailer().get('Encrypt')
    if (encryption.isNull()) return { bytes, security: null }
    const permissions = encryption.get('P').asNumber()
    const needed = doc.needsPassword()
    let password = ''
    let access = doc.authenticatePassword('')
    let wrong = false
    while (needed && access === 0) {
      const answer = await askPassword(name, 'open', wrong)
      if (answer === null) throw new PasswordCancelled()
      password = answer
      access = doc.authenticatePassword(password)
      wrong = true
    }
    const owner = (access & OWNER_AUTHENTICATED) !== 0
    const onlyOwner = needed && access === OWNER_AUTHENTICATED
    return {
      bytes: doc.saveToBuffer('encrypt=none').asUint8Array().slice(),
      security: {
        userPassword: onlyOwner ? null : password,
        ownerPassword: owner ? password : null,
        permissions,
        original: bytes
      }
    }
  } finally {
    doc.destroy()
  }
}

/** Asks for the owner password of a restricted document. True once editing is allowed. */
export async function unlockEditing(): Promise<boolean> {
  const { document: doc, activeDocumentId } = useAppStore.getState()
  const security = doc?.security
  if (!doc || !security || (mayEdit(security) && mayPrint(security))) return true
  const mupdf = await import('mupdf')
  let wrong = false
  for (;;) {
    const password = await askPassword(doc.name, 'owner', wrong)
    if (password === null) return false
    const locked = mupdf.Document.openDocument(security.original, 'application/pdf')
    const access = locked.authenticatePassword(password)
    locked.destroy()
    if ((access & OWNER_AUTHENTICATED) !== 0) {
      const state = useAppStore.getState()
      if (state.activeDocumentId !== activeDocumentId) return false
      state.updateDocument({ security: { ...security, ownerPassword: password } })
      state.showNotice({ kind: 'success', key: 'messages.unlocked' })
      return true
    }
    wrong = true
  }
}

/** For places that must not change a restricted document. Explains why nothing happened. */
export function refuseRestricted(): boolean {
  if (mayEdit(useAppStore.getState().document?.security ?? null)) return false
  useAppStore.getState().showNotice({ kind: 'info', key: 'errors.RESTRICTED' })
  return true
}

/**
 * The bytes to write to disk: kobiPDF in the document info, then the file's own protection again.
 * Every PDF kobiPDF writes goes through here. Fails rather than returning an unprotected file.
 */
export async function finishFile(bytes: Uint8Array, security: Security | null): Promise<Uint8Array> {
  const plain = await withKobiMetadata(bytes)
  if (!security) return plain
  // Opened with a password that allows everything: that password keeps doing so.
  // Except where printing is not allowed: then nobody knows the password that lifts the limits.
  const owner = security.ownerPassword ?? (mayPrint(security) ? (security.userPassword ?? '') : crypto.randomUUID())
  const user = security.userPassword ?? owner
  const mupdf = await import('mupdf')
  const doc = mupdf.Document.openDocument(plain, 'application/pdf') as import('mupdf').PDFDocument
  let locked: Uint8Array
  try {
    locked = doc
      .saveToBuffer({
        encrypt: 'aes-256',
        'user-password': user,
        'owner-password': owner,
        permissions: security.permissions
      })
      .asUint8Array()
      .slice()
  } finally {
    doc.destroy()
  }
  const check = mupdf.Document.openDocument(locked, 'application/pdf') as import('mupdf').PDFDocument
  try {
    const encrypted = !check.getTrailer().get('Encrypt').isNull()
    if (!encrypted || check.needsPassword() !== (user !== '') || check.authenticatePassword(user) === 0) {
      throw new Error('The saved file would not be protected like the original')
    }
  } finally {
    check.destroy()
  }
  return locked
}

const told = new WeakSet<Uint8Array>()

/**
 * A file opened with only its owner password gets that password for opening as well, since the other
 * one cannot be read from the file. Asked once per document.
 */
export async function confirmPasswordChange(security: Security | null): Promise<boolean> {
  if (!security || security.userPassword !== null || told.has(security.original)) return true
  const ok = await openDialog({
    type: 'confirm',
    titleKey: 'dialogs.ownerOnly.title',
    messageKey: 'dialogs.ownerOnly.message',
    confirmKey: 'tools.save'
  })
  if (ok) told.add(security.original)
  return ok
}
