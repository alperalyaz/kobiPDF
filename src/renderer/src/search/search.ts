import { objectBox } from '../editing/layout'
import { boundsOfPoints, rotateVector } from '../editing/geometry'
import { changeObjects } from '../editing/history'
import { mergeLineRects } from '../editing/pageTools'
import { measureText } from '../editing/fonts'
import { isCovered, isErasure, newId, type Cover, type EditObject, type MarkupObject, type Rect, type TextObject } from '../editing/types'
import { mayCopy } from '../services/security'
import { lineStart } from './replaceText'
import { switchDocument } from '../services/documentTabs'
import { useAppStore, type OpenDocument } from '../store/useAppStore'
import { useEditStore } from '../store/useEditStore'
import { excerpt, fold, makeNeedles, matchAll, type Span } from './match'
import { forgetClosedTabs, openPageReader, type PageText } from './pageText'
import { useSearchStore, type HitSource, type SearchHit, type SearchOptions } from './useSearchStore'

const MAX_HITS = 5000
/** Longest stretch of work before the window gets to react. */
const SLICE_MS = 14
const PUBLISH_MS = 150

const app = useAppStore.getState
const search = useSearchStore.getState
const patch = useSearchStore.setState

interface Target {
  tabId: string
  document: OpenDocument
  objects: EditObject[]
}

function targets(allTabs: boolean): Target[] {
  const state = app()
  const { document, activeDocumentId } = state
  if (!document || !activeDocumentId) return []
  const active = { tabId: activeDocumentId, document, objects: useEditStore.getState().objects }
  if (!allTabs) return [active]
  const others = state.documentOrder
    .filter((id) => id !== activeDocumentId)
    .flatMap((id) => {
      const session = state.parked.find((item) => item.id === id)
      return session ? [{ tabId: id, document: session.document, objects: session.edit.objects }] : []
    })
  return [active, ...others]
}

/** Text to look through, and how to turn a match into places on the page. */
interface Source {
  text: string
  rects: (span: Span) => Rect[]
  kind: SearchHit['kind']
  /** What a match belongs to, and its range in the text of that. */
  origin: (span: Span) => { source: HitSource } & Span
}

function pageSource(page: PageText, covers: Cover[]): Source {
  // Replaced or deleted page text stays in the file until it is saved; the user no longer sees it.
  const shown: number[] = []
  let text = ''
  for (let i = 0; i < page.text.length; i++) {
    const [x, y, width, height] = page.boxes.subarray(i * 4, i * 4 + 4)
    const hidden = page.text[i] !== '\n' && covers.some((c) => isCovered(c, { x, y, width, height }))
    if (hidden) continue
    text += page.text[i]
    shown.push(i)
  }
  return {
    text,
    kind: 'page',
    origin: (span) => ({ source: 'page', from: shown[span.from], to: shown[span.to - 1] + 1 }),
    rects: (span) => {
      const rects: Rect[] = []
      for (let k = span.from; k < span.to; k++) {
        const at = shown[k] * 4
        const width = page.boxes[at + 2]
        const height = page.boxes[at + 3]
        if (width > 0 && height > 0) rects.push({ x: page.boxes[at], y: page.boxes[at + 1], width, height })
      }
      return mergeLineRects(rects)
    }
  }
}

function objectBounds(obj: EditObject): Rect {
  const box = objectBox(obj)
  if (!box.rotation) return { x: box.x, y: box.y, width: box.width, height: box.height }
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  return boundsOfPoints(
    [-1, 1].flatMap((sx) =>
      [-1, 1].map((sy) => {
        const v = rotateVector({ x: (sx * box.width) / 2, y: (sy * box.height) / 2 }, box.rotation)
        return { x: cx + v.x, y: cy + v.y }
      })
    )
  )
}

/** The objects of one rewritten line, read as one text so that a phrase can run across them. */
function lineSource(parts: TextObject[]): Source {
  const start = (o: TextObject): number => lineStart(o)
  const sorted = [...parts].sort((p, q) => start(p) - start(q))
  let text = ''
  const starts: number[] = []
  sorted.forEach((o, i) => {
    const before = sorted[i - 1]
    if (before && start(o) - start(before) - measureText(before.text, before.style) > o.style.size * 0.12) text += ' '
    starts.push(text.length)
    text += o.text
  })
  const partAt = (at: number): number => starts.findLastIndex((from) => from <= at)
  return {
    text,
    kind: 'page',
    origin: (span) => {
      const i = partAt(span.from)
      return i === partAt(span.to - 1)
        ? { source: { objectId: sorted[i].id }, from: span.from - starts[i], to: span.to - starts[i] }
        : { source: 'pieces', ...span }
    },
    rects: (span) => sorted.slice(partAt(span.from), partAt(span.to - 1) + 1).map(objectBounds)
  }
}

function sourcesOf(page: PageText, objects: EditObject[], options: SearchOptions): Source[] {
  const covers = objects.flatMap((o) => (o.kind === 'text' && o.cover ? [o.cover] : []))
  const sources = [pageSource(page, covers)]
  const lines = new Map<string, TextObject[]>()
  for (const obj of objects) {
    if (obj.kind !== 'text' && obj.kind !== 'comment' && obj.kind !== 'note') continue
    if (isErasure(obj) || obj.text.trim() === '' || (obj.kind === 'note' && !options.notes)) continue
    if (obj.kind === 'text' && obj.line) {
      lines.set(obj.line.id, [...(lines.get(obj.line.id) ?? []), obj])
      continue
    }
    const rect = objectBounds(obj)
    const source = { objectId: obj.id }
    sources.push({ text: obj.text, kind: obj.kind === 'note' ? 'note' : 'page', origin: (span) => ({ source, ...span }), rects: () => [rect] })
  }
  for (const parts of lines.values()) sources.push(lineSource(parts))
  for (const note of page.notes) {
    if (!options.notes && !note.visible) continue
    sources.push({ text: note.text, kind: 'note', origin: (span) => ({ source: 'file-note', ...span }), rects: () => [note.rect] })
  }
  return sources
}

let run = 0
let hitId = 0

const pause = (): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, 0))

/** First hit at or after the page on screen, so typing never throws the reader back to page 1. */
function nearestHit(hits: SearchHit[]): number {
  const { activeDocumentId, currentPage } = app()
  const ahead = hits.findIndex((h) => h.tabId === activeDocumentId && h.pageIndex >= currentPage - 1)
  return ahead >= 0 ? ahead : hits.length > 0 ? 0 : -1
}

/**
 * `jump`: show the first hit, as after typing. Otherwise only the list and the marks are refreshed.
 * Returns every match, or null when a newer search took over.
 */
export async function runSearch(jump: boolean, maximum = MAX_HITS): Promise<SearchHit[] | null> {
  run += 1
  const token = run
  const { query, options } = search()
  const needles = makeNeedles(query, options.mode, options)
  const list = targets(options.allTabs)
  forgetClosedTabs(app().documentOrder)
  if (needles.length === 0 || list.length === 0) {
    patch({ hits: [], current: -1, status: 'idle', capped: false, noText: false })
    return []
  }

  const previous = search().hits[search().current]
  const total = list.reduce((sum, t) => sum + t.document.pageSizes.length, 0)
  const hits: SearchHit[] = []
  let done = 0
  let anyText = false
  let jumped = false
  let sliceStart = performance.now()
  let published = performance.now()
  const publish = (status: 'searching' | 'done'): void => {
    let current = -1
    if (previous) {
      // Keep the picked result when the search runs again after an edit.
      current = hits.findIndex(
        (h) =>
          h.tabId === previous.tabId &&
          h.pageIndex === previous.pageIndex &&
          h.match === previous.match &&
          h.rects[0]?.x === previous.rects[0]?.x &&
          h.rects[0]?.y === previous.rects[0]?.y
      )
    }
    if (current < 0 || jump) {
      const near = nearestHit(hits)
      const { activeDocumentId, currentPage } = app()
      const certain =
        status === 'done' ||
        (near >= 0 && hits[near].tabId === activeDocumentId && hits[near].pageIndex >= currentPage - 1)
      current = jumped ? search().current : certain ? near : -1
    }
    patch({
      hits: [...hits],
      current,
      status,
      progress: { done, total },
      capped: hits.length >= maximum,
      noText: status === 'done' && !anyText
    })
    // Other tabs are opened only when a result there is clicked.
    if (jump && !jumped && current >= 0 && hits[current].tabId === app().activeDocumentId) {
      jumped = true
      void reveal(hits[current])
    }
  }

  search_: for (const target of list) {
    const { document, tabId } = target
    const reader = await openPageReader(tabId, document.bytes, document.pageSizes)
    try {
      for (let pageIndex = 0; pageIndex < document.pageSizes.length; pageIndex++) {
        if (performance.now() - sliceStart > SLICE_MS) {
          await pause()
          sliceStart = performance.now()
        }
        if (token !== run) return null
        const page = reader.read(pageIndex)
        if (page.text.trim() !== '') anyText = true
        const sources = sourcesOf(page, target.objects.filter((o) => o.pageIndex === pageIndex), options)
        const folded = sources.map((source) => fold(source.text, options))
        const wanted =
          options.mode !== 'all' ||
          needles.every((needle) => folded.some((text) => matchAll(text, [needle], options.wholeWord).length > 0))
        if (wanted) {
          const before = hits.length
          sources.forEach((source, i) => {
            for (const span of matchAll(folded[i], needles, options.wholeWord)) {
              const rects = source.rects(span)
              if (rects.length === 0 || hits.length >= maximum) continue
              hitId += 1
              hits.push({
                id: hitId,
                tabId,
                bytes: document.bytes,
                pageIndex,
                rects,
                kind: source.kind,
                ...source.origin(span),
                ...excerpt(source.text, span)
              })
            }
          })
          // Text the user changed goes back to its place among the rest of the page.
          if (sources.length > 1) {
            const line = (h: SearchHit): number => Math.round((h.rects[0].y + h.rects[0].height / 2) / 4)
            hits.push(...hits.splice(before).sort((p, q) => line(p) - line(q) || p.rects[0].x - q.rects[0].x))
          }
        }
        done += 1
        if (hits.length >= maximum) break search_
        if (performance.now() - published > PUBLISH_MS) {
          publish('searching')
          published = performance.now()
        }
      }
    } finally {
      reader.close()
    }
  }
  if (token !== run) return null
  publish('done')
  return hits
}

async function reveal(hit: SearchHit): Promise<void> {
  if (app().activeDocumentId !== hit.tabId) await switchDocument(hit.tabId)
  if (app().activeDocumentId !== hit.tabId || app().document?.bytes !== hit.bytes) return
  app().goToPage(hit.pageIndex + 1, hit.rects[0])
}

export function showHit(index: number): void {
  const hit = search().hits[index]
  if (!hit) return
  patch({ current: index })
  void reveal(hit)
}

/** Next (1) or previous (-1) result, wrapping around at the ends. */
export function stepHit(direction: 1 | -1): void {
  const { hits, current } = search()
  if (hits.length === 0) return
  const from = current < 0 ? (direction === 1 ? -1 : 0) : current
  showHit((from + direction + hits.length) % hits.length)
}

export const isSearchOpen = (): boolean => app().sidebarOpen && app().sidebarPanel === 'search'

/** Opens the panel with the selected text, if any, already filled in. */
export function openSearch(text?: string, replacing = search().replacing): void {
  const selection = window.getSelection()
  const inPage = selection?.anchorNode?.parentElement?.closest('[data-viewer]')
  const mayUse = mayCopy(app().document?.security ?? null)
  const picked = (text ?? (inPage && mayUse ? selection?.toString() : '') ?? '').replace(/\s+/g, ' ').trim()
  app().setSidebarPanel('search')
  if (picked !== '' && picked.length <= 200) patch({ query: picked })
  patch({ focusNonce: search().focusNonce + 1, replacing })
}

export function closeSearch(): void {
  run += 1
  patch({ hits: [], current: -1, status: 'idle' })
  app().setSidebarPanel('thumbnails')
}

/** Turns the results in the document on screen into highlights, as one undo step. Returns how many. */
export function highlightHits(): number {
  const { hits } = search()
  const { activeDocumentId, document } = app()
  const { color, opacity } = useEditStore.getState().settings.markup.highlight
  const created: MarkupObject[] = hits
    .filter((h) => h.kind === 'page' && h.tabId === activeDocumentId && h.bytes === document?.bytes)
    .map((h) => ({ id: newId(), kind: 'markup', type: 'highlight', pageIndex: h.pageIndex, rects: h.rects, color, opacity }))
  if (created.length > 0) changeObjects((objects) => [...objects, ...created])
  return created.length
}
