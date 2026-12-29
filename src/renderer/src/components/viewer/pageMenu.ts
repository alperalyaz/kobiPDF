import {
  ClipboardPaste,
  Copy,
  CopyPlus,
  FileOutput,
  Highlighter,
  ImagePlus,
  RotateCcw,
  RotateCw,
  Scissors,
  Search,
  StickyNote,
  Strikethrough,
  TextCursorInput,
  TextSelect,
  Trash,
  Type,
  Underline
} from 'lucide-react'
import { isActionEnabled, runAction, type ActionId } from '../../actions/actions'
import { duplicateObject, isTypingTarget, pasteAt } from '../../editing/clipboard'
import { startNewDraft, startObjectDraft } from '../../editing/draft'
import { addObject, deleteObject } from '../../editing/history'
import { insertImage, pageAt } from '../../editing/imageOps'
import { deleteSelectedText, editPageText, hasSelectedText, markupFromSelection } from '../../editing/pageTools'
import { isErasure, newId, NOTE_SIZE, type EditObject, type MarkupType } from '../../editing/types'
import { openSearch } from '../../search/search'
import { mayEdit, unlockEditing } from '../../services/security'
import { useAppStore } from '../../store/useAppStore'
import { useEditStore } from '../../store/useEditStore'
import { openContextMenu, type MenuItem } from '../common/ContextMenu'

const command = (name: 'cut' | 'copy' | 'paste' | 'selectAll'): void => void window.api.editCommand?.(name)

/** Runs an edit, asking for the owner password first when the document is locked. */
function editing(run: () => void): () => void {
  return () => {
    if (mayEdit(useAppStore.getState().document?.security ?? null)) return run()
    // The password box takes the selection over; the action may need it.
    const selection = window.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null
    void unlockEditing().then((ok) => {
      if (!ok) return
      if (range && range.startContainer.isConnected) {
        selection?.removeAllRanges()
        selection?.addRange(range)
      }
      run()
    })
  }
}

/** Cut, copy and paste for text boxes anywhere in the window. */
export function openTextFieldMenu(event: MouseEvent): void {
  if (!isTypingTarget(event.target) || (event.target as HTMLElement).tagName === 'SELECT') return
  event.preventDefault()
  const field = event.target as HTMLInputElement
  // Checkboxes and sliders have no text to copy.
  if (field.tagName === 'INPUT' && !['text', 'number', 'search', 'password'].includes(field.type)) return
  const selected = field.type === 'number' || field.selectionStart !== field.selectionEnd
  const copyable = selected && field.type !== 'password'
  openContextMenu(event, [
    { labelKey: 'menu.cut', icon: Scissors, shortcut: 'Ctrl+X', disabled: !copyable, run: () => command('cut') },
    { labelKey: 'menu.copy', icon: Copy, shortcut: 'Ctrl+C', disabled: !copyable, run: () => command('copy') },
    { labelKey: 'menu.paste', icon: ClipboardPaste, shortcut: 'Ctrl+V', run: () => command('paste') },
    'separator',
    { labelKey: 'menu.selectAll', icon: TextSelect, shortcut: 'Ctrl+A', run: () => command('selectAll') }
  ])
}

function markSelection(type: MarkupType): () => void {
  return editing(() => void markupFromSelection(type))
}

function selectionItems(): MenuItem[] {
  return [
    { labelKey: 'menu.copy', icon: Copy, shortcut: 'Ctrl+C', run: () => command('copy') },
    { labelKey: 'menu.searchText', icon: Search, shortcut: 'Ctrl+F', run: () => openSearch() },
    'separator',
    { labelKey: 'tools.highlight', icon: Highlighter, run: markSelection('highlight') },
    { labelKey: 'tools.underline', icon: Underline, run: markSelection('underline') },
    { labelKey: 'tools.strikeout', icon: Strikethrough, run: markSelection('strikeout') },
    'separator',
    { labelKey: 'menu.deleteText', icon: Trash, shortcut: 'Delete', danger: true, run: editing(() => void deleteSelectedText()) }
  ]
}

function objectItems(object: EditObject): MenuItem[] {
  const items: MenuItem[] = []
  if (object.kind === 'text' || object.kind === 'comment') {
    items.push({ labelKey: 'menu.edit', icon: TextCursorInput, run: () => startObjectDraft(object) }, 'separator')
  } else if (object.kind === 'note') {
    items.push({ labelKey: 'menu.edit', icon: TextCursorInput, run: () => useEditStore.getState().setOpenNote(object.id) }, 'separator')
  }
  items.push(
    { labelKey: 'menu.copy', icon: Copy, shortcut: 'Ctrl+C', run: () => command('copy') },
    { labelKey: 'menu.duplicate', icon: CopyPlus, run: () => duplicateObject(object) },
    'separator',
    { labelKey: 'menu.delete', icon: Trash, shortcut: 'Delete', danger: true, run: () => deleteObject(object.id) }
  )
  return items
}

function selectSpan(span: HTMLElement): void {
  const range = document.createRange()
  range.selectNodeContents(span)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

function insideSelection(event: { clientX: number; clientY: number }): boolean {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || !hasSelectedText()) return false
  return [...selection.getRangeAt(0).getClientRects()].some(
    (r) => event.clientX >= r.left - 2 && event.clientX <= r.right + 2 && event.clientY >= r.top - 2 && event.clientY <= r.bottom + 2
  )
}

/** Right click in the viewer: the menu fits what is under the pointer. */
export function openPageMenu(event: { clientX: number; clientY: number; target: EventTarget; preventDefault: () => void }): void {
  const target = event.target as HTMLElement
  if (isTypingTarget(target)) return
  event.preventDefault()
  const place = pageAt(event)
  if (!place) return
  if (target.closest('[data-note-popup], [data-draft]')) return

  const id = target.closest<HTMLElement>('[data-object-id]')?.dataset.objectId
  const object = id ? useEditStore.getState().objects.find((o) => o.id === id) : undefined
  if (object && !isErasure(object)) {
    window.getSelection()?.removeAllRanges()
    useEditStore.getState().select(object.id)
    openContextMenu(event, objectItems(object))
    return
  }

  if (insideSelection(event)) {
    openContextMenu(event, selectionItems())
    return
  }

  const paste: MenuItem = {
    labelKey: 'menu.paste',
    icon: ClipboardPaste,
    shortcut: 'Ctrl+V',
    run: () => pasteAt(place)
  }
  const span = target.tagName === 'SPAN' && target.closest('.textLayer') ? target : null
  if (span && span.textContent?.trim()) {
    selectSpan(span)
    openContextMenu(event, [
      {
        labelKey: 'menu.editText',
        icon: TextCursorInput,
        run: editing(() => {
          window.getSelection()?.removeAllRanges()
          editPageText(span, place.pageIndex)
        })
      },
      'separator',
      ...selectionItems(),
      'separator',
      paste
    ])
    return
  }

  window.getSelection()?.removeAllRanges()
  useEditStore.getState().select(null)
  const { color } = useEditStore.getState().settings.note
  openContextMenu(event, [
    paste,
    'separator',
    { labelKey: 'menu.addText', icon: Type, run: editing(() => startNewDraft('text', place.pageIndex, place.point)) },
    {
      labelKey: 'menu.addNote',
      icon: StickyNote,
      run: editing(() => {
        const note = newId()
        const { x, y } = place.point
        addObject({ id: note, kind: 'note', pageIndex: place.pageIndex, x: x - NOTE_SIZE / 2, y: y - NOTE_SIZE / 2, text: '', color })
        useEditStore.getState().setOpenNote(note)
      })
    },
    { labelKey: 'tools.insertImage', icon: ImagePlus, run: editing(() => void insertImage(false, place)) }
  ])
}

/** Right click on a thumbnail; works on all selected pages when it is one of them. */
export function openThumbnailMenu(event: { clientX: number; clientY: number; preventDefault: () => void }, page: number): void {
  event.preventDefault()
  const { selectedPages, selectPage, goToPage } = useAppStore.getState()
  if (!selectedPages.includes(page)) {
    selectPage(page, 'single')
    goToPage(page)
  }
  const item = (id: ActionId, icon: typeof Trash, labelKey: string, danger = false): MenuItem => ({
    labelKey,
    icon,
    danger,
    disabled: !isActionEnabled(id, useAppStore.getState()),
    run: () => runAction(id)
  })
  openContextMenu(event, [
    item('rotateLeft', RotateCcw, 'tools.rotateLeft'),
    item('rotateRight', RotateCw, 'tools.rotateRight'),
    'separator',
    item('extractPages', FileOutput, 'tools.extractPages'),
    item('deletePage', Trash, 'tools.deletePage', true)
  ])
}
