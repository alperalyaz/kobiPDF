import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { commitDraft, deleteDraft } from '../../editing/draft'
import { clientDeltaToPage } from '../../editing/geometry'
import { measureText } from '../../editing/fonts'
import { textLikeHeight } from '../../editing/layout'
import { trackPointer } from '../../editing/pointer'
import { COMMENT_PADDING, coverAreas } from '../../editing/types'
import { useAppStore } from '../../store/useAppStore'
import { useEditStore, type TextDraft } from '../../store/useEditStore'
import { boxStyle, textCss } from './ObjectViews'

/** Width of the move border around the text box; finger-sized on the phone. */
const GRIP = __ANDROID__ ? 18 : 8

export function DraftEditor({
  draft,
  zoom,
  pageRotation
}: {
  draft: TextDraft
  zoom: number
  pageRotation: number
}): JSX.Element {
  const { t } = useTranslation()
  const ref = useRef<HTMLTextAreaElement>(null)
  const padding = draft.kind === 'comment' ? COMMENT_PADDING : 0
  const height = textLikeHeight(draft.kind, draft.text, draft.style, draft.width)

  // Text taken from the page fits its box exactly, so typing a longer word would wrap it onto a new line.
  // Instead the box grows to the right with the text (never past the page edge), as in a word processor.
  useEffect(() => {
    if (draft.originalText === undefined || draft.rotation !== 0) return
    const longest = Math.max(...draft.text.split('\n').map((line) => measureText(line, draft.style)))
    const pageWidth = useAppStore.getState().document?.pageSizes[draft.pageIndex]?.width ?? Infinity
    const wanted = Math.min(longest + draft.style.size * 0.5, Math.max(draft.width, pageWidth - draft.x))
    if (wanted > draft.width + 0.5) useEditStore.getState().updateDraft({ width: wanted })
  }, [draft.text, draft.style, draft.width, draft.x, draft.pageIndex, draft.rotation, draft.originalText])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [draft.token])

  const untouched = (): boolean => {
    const obj = useEditStore.getState().objects.find((o) => o.id === draft.id)
    return draft.text === (draft.originalText ?? (obj && 'text' in obj ? obj.text : undefined))
  }

  const onGripPointerDown = (event: ReactPointerEvent): void => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()
    const origin = { x: draft.x, y: draft.y }
    const field = ref.current
    const caret = field ? { start: field.selectionStart, end: field.selectionEnd } : null
    trackPointer(event, {
      onMove: (dx, dy) => {
        const delta = clientDeltaToPage(dx, dy, pageRotation, zoom)
        useEditStore.getState().updateDraft({ x: origin.x + delta.x, y: origin.y + delta.y })
      },
      onUp: () => {
        const node = ref.current
        if (!node) return
        node.focus({ preventScroll: true })
        if (caret) node.setSelectionRange(caret.start, caret.end)
      },
      // A second finger (pinch) cancels the move: put the box back.
      onCancel: () => useEditStore.getState().updateDraft(origin)
    })
  }

  const grip = (style: CSSProperties): JSX.Element => (
    <div
      data-draft
      title={t('properties.move')}
      onPointerDown={onGripPointerDown}
      style={{ position: 'absolute', cursor: 'move', touchAction: 'none', ...style }}
    />
  )

  return (
    <>
      {draft.cover &&
        coverAreas(draft.cover).map((area, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: area.x * zoom,
              top: area.y * zoom,
              width: area.width * zoom,
              height: area.height * zoom,
              background: draft.cover?.color
            }}
          />
        ))}
      <div
        data-draft
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          ...boxStyle({ ...draft, height }, zoom),
          background: draft.kind === 'comment' ? draft.fill : undefined,
          border: draft.kind === 'comment' ? `${zoom}px solid ${draft.border}` : undefined,
          outline: '1.5px dashed var(--color-brand)',
          outlineOffset: 2,
          padding: draft.kind === 'comment' ? (padding - 1) * zoom : 0,
          zIndex: 30
        }}
      >
        {grip({ left: -GRIP, right: -GRIP, top: -GRIP, height: GRIP })}
        {grip({ left: -GRIP, right: -GRIP, bottom: -GRIP, height: GRIP })}
        {grip({ top: 0, bottom: 0, left: -GRIP, width: GRIP })}
        {grip({ top: 0, bottom: 0, right: -GRIP, width: GRIP })}
        <textarea
          ref={ref}
          value={draft.text}
          spellCheck={false}
          onChange={(e) => useEditStore.getState().updateDraft({ text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
              e.preventDefault()
              e.stopPropagation()
              commitDraft()
              return
            }
            // The box opens with the caret at the end, where Delete has nothing to remove:
            // pressing it right after the click deletes the whole text.
            const field = e.currentTarget
            const atEnd = field.selectionStart === field.value.length
            if (e.key === 'Delete' && !e.repeat && atEnd && draft.text !== '' && untouched()) {
              e.preventDefault()
              e.stopPropagation()
              deleteDraft()
            }
          }}
          className="relative z-[1] block size-full resize-none overflow-hidden border-0 bg-transparent p-0 outline-none"
          style={{
            ...textCss(draft.style, zoom),
            whiteSpace: 'pre-wrap',
            overflowWrap: 'break-word',
            caretColor: draft.style.color
          }}
        />
      </div>
    </>
  )
}
