import { commitDraft } from '../editing/draft'
import { measureText, whenFontReady } from '../editing/fonts'
import { rgbToHex, rotateVector, translateObject } from '../editing/geometry'
import { changeObjects } from '../editing/history'
import type { CommentObject, EditObject, Rect, TextObject } from '../editing/types'
import i18n from 'i18next'
import { isBusy, runBusy } from '../services/busy'
import { renderPageToCanvas } from '../services/pdfService'
import { mayEdit, unlockEditing } from '../services/security'
import { useAppStore, type OpenDocument, type PageSize } from '../store/useAppStore'
import { useEditStore } from '../store/useEditStore'
import { flatten } from './match'
import { likeOriginal, lineLevel, lineStart, replaceOnPage, type Replacement } from './replaceText'
import { runSearch, showHit } from './search'
import { useSearchStore, type SearchHit } from './useSearchStore'

const app = useAppStore.getState
const edit = useEditStore.getState

interface Outcome {
  replaced: number
  skipped: number
  squeezed: number
}

/** Color of the paper around a place on the page: the most common one on a ring just outside it. */
async function paperSampler(doc: OpenDocument, pageIndex: number): Promise<(rect: Rect) => string> {
  const size: PageSize = doc.pageSizes[pageIndex]
  const canvas = document.createElement('canvas')
  await renderPageToCanvas(doc.pdf, pageIndex + 1, canvas, 1, 1).promise
  const { width, height } = canvas
  const data = width && height ? canvas.getContext('2d')?.getImageData(0, 0, width, height).data : undefined
  canvas.width = 0
  canvas.height = 0
  return (rect) => {
    if (!data) return '#ffffff'
    const counts = new Map<string, number>()
    const sample = (x: number, y: number): void => {
      const v = rotateVector({ x: x - size.baseWidth / 2, y: y - size.baseHeight / 2 }, size.rotation)
      const px = Math.round(((v.x + size.width / 2) / size.width) * width)
      const py = Math.round(((v.y + size.height / 2) / size.height) * height)
      if (px < 0 || py < 0 || px >= width || py >= height) return
      const at = (py * width + px) * 4
      const key = rgbToHex(data[at], data[at + 1], data[at + 2])
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const pad = 2
    for (let i = 0; i <= 12; i++) {
      const x = rect.x + (rect.width * i) / 12
      const y = rect.y + (rect.height * i) / 12
      sample(x, rect.y - pad)
      sample(x, rect.y + rect.height + pad)
      sample(rect.x - pad, y)
      sample(rect.x + rect.width + pad, y)
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '#ffffff'
  }
}

/** The object with new text. Its start stays where it is, whatever way the box is turned. */
function withText<T extends TextObject | CommentObject>(object: T, text: string): T {
  const needed = (value: string): number =>
    Math.max(...value.split('\n').map((line) => measureText(line, object.style))) + object.style.size * 0.5
  // A box that did not wrap before must not start wrapping because of a longer word.
  const single = object.kind === 'text' && needed(object.text) <= object.width + 1
  const width = single ? Math.max(object.width, needed(text)) : object.width
  const grown = width - object.width
  const angle = (object.rotation * Math.PI) / 180
  return {
    ...object,
    text,
    width,
    x: object.x + ((Math.cos(angle) - 1) * grown) / 2,
    y: object.y + (Math.sin(angle) * grown) / 2
  }
}

/**
 * Replaces inside text the user added or changed before. `objects` holds the present state and is
 * updated. Returns how many matches were replaced.
 */
async function replaceInObject(objects: Map<string, EditObject>, id: string, hits: SearchHit[], wordFor: (original: string) => string): Promise<number> {
  const object = objects.get(id)
  if (!object || !('text' in object)) return 0
  // The list can be older than the text: only what still reads the same is replaced.
  const fresh = hits.filter((hit) => flatten(object.text.slice(hit.from, hit.to)) === hit.match)
  let { text } = object
  for (const hit of [...fresh].sort((a, b) => b.from - a.from)) {
    text = text.slice(0, hit.from) + wordFor(text.slice(hit.from, hit.to)) + text.slice(hit.to)
  }
  if (fresh.length === 0) return 0
  if (object.kind === 'note') {
    objects.set(id, { ...object, text })
    return fresh.length
  }
  await whenFontReady(object.style)
  const changed = withText(object, text)
  if (object.kind !== 'text' || changed.kind !== 'text' || !object.line) {
    objects.set(id, changed)
    return fresh.length
  }
  // Part of a rewritten line: what comes after it moves along, as far as there is room.
  const { line } = object
  const step = measureText(text, object.style) - measureText(object.text, object.style)
  const start = lineStart(object)
  const after = [...objects.values()].filter(
    (o): o is TextObject =>
      o.kind === 'text' &&
      o.id !== id &&
      o.line?.id === line.id &&
      o.rotation === object.rotation &&
      lineStart(o) > start &&
      Math.abs(lineLevel(o) - lineLevel(object)) < object.style.size
  )
  const end = (o: TextObject, content: string): number => lineStart(o) + measureText(content, o.style)
  const reach = Math.max(end(object, text), ...after.map((o) => end(o, o.text) + step))
  if (step > 0 && reach > line.limit + 0.5) return 0
  const move = rotateVector({ x: step, y: 0 }, object.rotation)
  objects.set(id, changed)
  for (const o of after) objects.set(o.id, translateObject(o, move))
  return fresh.length
}

/** Turkish capitals (i → İ) for Turkish documents only; the interface language decides when it is unclear. */
function caseLocale(hits: SearchHit[], replacement: string): string {
  const sample = hits.slice(0, 200).map((h) => h.before + h.match + h.after).join(' ')
  if (/[ğĞıİşŞ]/.test(sample + replacement)) return 'tr'
  return sample.length > 200 || !i18n.language.startsWith('tr') ? 'en' : 'tr'
}

async function replaceHits(hits: SearchHit[], replacement: string, keepCase: boolean): Promise<Outcome | null> {
  const doc = app().document
  const { objects } = edit()
  if (!doc) return null
  const locale = caseLocale(hits, replacement)
  const wordFor = (original: string): string => (keepCase ? likeOriginal(original, replacement, locale) : replacement)
  const outcome: Outcome = { replaced: 0, skipped: 0, squeezed: 0 }
  const added: EditObject[] = []
  const present = new Map(objects.map((o) => [o.id, o]))

  const byObject = new Map<string, SearchHit[]>()
  const byPage = new Map<number, SearchHit[]>()
  for (const hit of hits) {
    if (hit.source === 'page') byPage.set(hit.pageIndex, [...(byPage.get(hit.pageIndex) ?? []), hit])
    else if (typeof hit.source === 'string') outcome.skipped += 1
    else byObject.set(hit.source.objectId, [...(byObject.get(hit.source.objectId) ?? []), hit])
  }
  for (const [id, list] of byObject) {
    const replaced = await replaceInObject(present, id, list, wordFor)
    outcome.replaced += replaced
    outcome.skipped += list.length - replaced
  }

  let cancelled = false
  if (byPage.size > 0) {
    const mupdf = await import('mupdf')
    const file = mupdf.Document.openDocument(doc.bytes, 'application/pdf') as import('mupdf').PDFDocument
    try {
      let done = 0
      for (const [pageIndex, list] of byPage) {
        done += 1
        app().setBusyProgress({ done, total: byPage.size, cancel: () => (cancelled = true) })
        await new Promise((resolve) => window.setTimeout(resolve, 0))
        if (cancelled) return null
        const edits: Replacement[] = list
          .map((h) => ({ from: h.from, to: h.to, text: wordFor(h.match) }))
          .sort((a, b) => a.from - b.from)
        const covers = objects.flatMap((o) => (o.kind === 'text' && o.cover && o.pageIndex === pageIndex ? [o.cover] : []))
        const paper = await paperSampler(doc, pageIndex)
        const page = await replaceOnPage(file, pageIndex, doc.pageSizes[pageIndex], edits, covers, paper)
        added.push(...page.objects)
        outcome.replaced += page.replaced
        outcome.skipped += page.skipped
        outcome.squeezed += page.squeezed
      }
    } finally {
      file.destroy()
    }
  }
  if (app().document?.bytes !== doc.bytes || edit().objects !== objects) return null
  // Nothing left of a text that covers nothing: the object goes too.
  for (const o of present.values()) {
    if (o.kind === 'text' && !o.cover && o.text.trim() === '' && !objects.includes(o)) present.delete(o.id)
  }
  if (added.length > 0 || objects.some((o) => present.get(o.id) !== o)) changeObjects(() => [...present.values(), ...added])
  return outcome
}

async function allowed(): Promise<boolean> {
  return mayEdit(app().document?.security ?? null) || unlockEditing()
}

/** Those in the document on screen. */
function hitsHere(hits: SearchHit[]): SearchHit[] {
  const { activeDocumentId, document } = app()
  return hits.filter((h) => h.tabId === activeDocumentId && h.bytes === document?.bytes)
}

/** Replaces every match in the document on screen, as one undo step. */
export async function replaceAll(replacement: string, keepCase: boolean): Promise<void> {
  if (isBusy() || !(await allowed())) return
  commitDraft()
  try {
    const outcome = await runBusy('search.replacing', async () => {
      // Look again: the list may be older than the last edit, and it stops at a maximum.
      for (;;) {
        const hits = await runSearch(false, Infinity)
        if (hits) return replaceHits(hitsHere(hits), replacement, keepCase)
      }
    })
    if (!outcome) return
    const { replaced, skipped, squeezed } = outcome
    const key =
      replaced === 0 && skipped === 0
        ? 'search.none'
        : skipped > 0
          ? 'search.replacedSkipped'
          : squeezed > 0
            ? 'search.replacedSqueezed'
            : 'search.replaced'
    app().showNotice({
      kind: skipped > 0 || replaced === 0 ? 'info' : 'success',
      key,
      params: { count: String(replaced), skipped: String(skipped), squeezed: String(squeezed) }
    })
  } catch (err) {
    console.error(err)
    app().showNotice({ kind: 'error', key: 'errors.editFailed' })
  }
}

/** Replaces the picked match and moves on to the one after it. */
export async function replaceCurrent(replacement: string, keepCase: boolean): Promise<void> {
  const { hits, current } = useSearchStore.getState()
  const hit = hits[current]
  if (!hit || isBusy()) return
  // The first press only shows a match that is in another document or no longer up to date.
  if (hit.tabId !== app().activeDocumentId || hit.bytes !== app().document?.bytes) return showHit(current)
  if (!(await allowed())) return
  commitDraft()
  const next = hits[current + 1] ?? hits[0]
  try {
    const outcome = await runBusy('search.replacing', async () => {
      const done = await replaceHits([hit], replacement, keepCase)
      while (!(await runSearch(false)));
      return done
    })
    if (!outcome) return
    if (outcome.skipped > 0) app().showNotice({ kind: 'info', key: 'search.cannotReplace' })
  } catch (err) {
    console.error(err)
    app().showNotice({ kind: 'error', key: 'errors.editFailed' })
    return
  }
  const fresh = useSearchStore.getState().hits
  if (!next || fresh.length === 0) return
  // The next match may have moved along its line, so take the closest one to where it was.
  let best = -1
  let bestDistance = Infinity
  fresh.forEach((h, i) => {
    if (h.tabId !== next.tabId || h.pageIndex !== next.pageIndex) return
    const distance = Math.abs(h.rects[0].y - next.rects[0].y) * 10 + Math.abs(h.rects[0].x - next.rects[0].x)
    if (distance < bestDistance) {
      best = i
      bestDistance = distance
    }
  })
  if (best >= 0) showHit(best)
}
