import { isDialogOpen } from '../components/dialogs/dialogStore'
import { mayCopy, mayEdit, unlockEditing } from '../services/security'
import { useAppStore } from '../store/useAppStore'
import { useEditStore } from '../store/useEditStore'
import { boxAt, commitDraft, uprightRotation } from './draft'
import { measureText } from './fonts'
import { translateObject } from './geometry'
import { addObject } from './history'
import { insertImageFile, visibleCenter, type PagePoint } from './imageOps'
import { objectBox } from './layout'
import { isErasure, newId, type EditObject } from './types'

/** Marks clipboard content as a kobiPDF object. Anything copied elsewhere replaces it, mark included. */
const OBJECT_TYPE = 'application/x-kobipdf-object'
const PASTE_SHIFT = 12

const app = useAppStore.getState
const edit = useEditStore.getState

/** `upright`: the rotation that looks upright on the page it was copied from. */
let copied: { key: string; object: EditObject; upright: number } | null = null
/** Where the next paste goes, when it was picked from the menu. */
let pasteTarget: PagePoint | null = null

export function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
}

/**
 * A copy that can go anywhere. Text that replaced page text must lose its erase area: on another
 * page it would delete whatever happens to be there.
 */
function cloneAt(object: EditObject, pageIndex: number, shift: { x: number; y: number }): EditObject {
  const size = app().document?.pageSizes[pageIndex]
  let copy: EditObject = { ...translateObject(object, shift), id: newId(), pageIndex }
  if (copy.kind === 'text') copy = { ...copy, cover: undefined, line: undefined }
  if (!size) return copy
  // Keep at least a corner of it on the page.
  const box = objectBox(copy)
  const inside = (at: number, length: number, limit: number): number =>
    Math.min(Math.max(at, 0), Math.max(0, limit - Math.min(length, 40))) - at
  return translateObject(copy, {
    x: inside(box.x, box.width, size.baseWidth),
    y: inside(box.y, box.height, size.baseHeight)
  })
}

export function duplicateObject(object: EditObject): void {
  if (!isErasure(object)) addObject(cloneAt(object, object.pageIndex, { x: PASTE_SHIFT, y: PASTE_SHIFT }))
}

function pasteObject(source: NonNullable<typeof copied>, target: PagePoint | null): void {
  const pageIndex = target?.pageIndex ?? app().currentPage - 1
  const upright = uprightRotation(pageIndex)
  let { object } = source
  // Pages of one file can be turned differently; the copy stands the way the original did.
  if ('rotation' in object) object = { ...object, rotation: (object.rotation - source.upright + upright + 360) % 360 }
  const box = objectBox(object)
  const shift = target
    ? { x: target.point.x - box.x - box.width / 2, y: target.point.y - box.y - box.height / 2 }
    : { x: PASTE_SHIFT, y: PASTE_SHIFT }
  const copy = cloneAt(object, pageIndex, shift)
  addObject(copy)
  // The next paste goes beside this one.
  copied = { key: source.key, object: copy, upright }
}

function pasteText(text: string, target: PagePoint | null): void {
  const place = target ?? visibleCenter()
  const size = app().document?.pageSizes[place?.pageIndex ?? -1]
  if (!place || !size) return
  const { pageIndex, point } = place
  const style = { ...edit().settings.text }
  const rotation = uprightRotation(pageIndex)
  const across = rotation % 180 === 0 ? size.baseWidth : size.baseHeight
  const clean = text.replace(/\r\n?|[\v\f\u0085\u2028\u2029]/g, '\n').replace(/\t/g, '    ').replace(/\s+$/, '')
  const longest = clean.split('\n').reduce((max, line) => Math.max(max, measureText(line, style)), 0)
  const width = Math.min(Math.max(40, longest + style.size), across * 0.7)
  const height = objectBox({ id: '', kind: 'text', pageIndex, x: 0, y: 0, width, rotation: 0, text: clean, style }).height
  const pos = target ? boxAt(point, width, height, rotation) : { x: point.x - width / 2, y: point.y - height / 2 }
  addObject(cloneAt({ id: '', kind: 'text', pageIndex, ...pos, width, rotation, text: clean, style }, pageIndex, { x: 0, y: 0 }))
  app().setActiveTool('select')
}

/** Keeps page text of a document whose owner does not allow copying off the clipboard. */
export function guardCopy(event: ClipboardEvent): void {
  if (isTypingTarget(event.target)) return
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || mayCopy(app().document?.security ?? null)) return
  if (!selection.anchorNode?.parentElement?.closest('[data-viewer]')) return
  event.preventDefault()
  app().showNotice({ kind: 'info', key: 'errors.COPY_RESTRICTED' })
}

function onCopy(event: ClipboardEvent): void {
  if (isTypingTarget(event.target) || !event.clipboardData) return
  const selection = window.getSelection()
  if (selection && !selection.isCollapsed) return guardCopy(event)
  const object = edit().objects.find((o) => o.id === edit().selectedId)
  if (!object || isErasure(object)) return
  event.preventDefault()
  copied = { key: newId(), object, upright: uprightRotation(object.pageIndex) }
  event.clipboardData.setData(OBJECT_TYPE, copied.key)
  if ('text' in object) event.clipboardData.setData('text/plain', object.text)
}

function onPaste(event: ClipboardEvent): void {
  const target = pasteTarget
  pasteTarget = null
  const data = event.clipboardData
  const { document: doc, busy, loading } = app()
  if (!data || isTypingTarget(event.target) || isDialogOpen() || !doc || busy !== null || loading) return
  event.preventDefault()
  const key = data.getData(OBJECT_TYPE)
  const text = data.getData('text/plain')
  const picture = [...data.files].find((file) => file.type.startsWith('image/'))
  const paste = (): void => {
    commitDraft()
    if (copied && key === copied.key) pasteObject(copied, target)
    // Word and Excel put a picture of the text next to it; the text is what people mean.
    else if (text.trim() !== '') pasteText(text, target)
    else if (picture) void insertImageFile(picture, target ?? undefined)
    else app().showNotice({ kind: 'info', key: 'messages.nothingToPaste' })
  }
  if (mayEdit(doc.security)) paste()
  else void unlockEditing().then((ok) => ok && paste())
}

/** Copy and paste of objects, text and pictures outside text fields. Returns the clean-up. */
export function listenToClipboard(): () => void {
  window.addEventListener('copy', onCopy)
  window.addEventListener('paste', onPaste)
  return () => {
    window.removeEventListener('copy', onCopy)
    window.removeEventListener('paste', onPaste)
  }
}

export function pasteAt(target: PagePoint | null): void {
  pasteTarget = target
  void window.api.editCommand?.('paste')
}
