import { canWrite, faceMetrics, lineHeight, measureText, usableFont, whenFontReady } from '../editing/fonts'
import { rgbToHex, rotateVector } from '../editing/geometry'
import { fontFromPdfName } from '../editing/pageTools'
import { isCovered, newId, type Cover, type LinePart, type Rect, type TextObject, type TextStyle } from '../editing/types'
import type { PageSize } from '../store/useAppStore'

/** One character on the page, in the unrotated page frame. */
interface Glyph {
  char: string
  /** Start of the character on its baseline. */
  x: number
  y: number
  box: Rect
  fontName: string
  bold: boolean
  italic: boolean
  serif: boolean
  mono: boolean
  size: number
  color: string
}

interface Line {
  glyphs: Glyph[]
  /** Writing direction as a clockwise angle in the page frame. */
  angle: number
}

/** Characters [from, to) of a page's text (offsets as in PageText.text) and what to put there. */
export interface Replacement {
  from: number
  to: number
  text: string
}

export interface PageReplacements {
  objects: TextObject[]
  replaced: number
  /** Matches left alone: split over two lines, in slanted or right-to-left text, or without room for the new word. */
  skipped: number
  /** Lines that had to be written smaller to stay clear of what follows them. */
  squeezed: number
}

type MupdfDocument = import('mupdf').PDFDocument

/** Reads the lines of a page; offsets match `PageText.text`, where each line ends with one extra unit. */
function readLines(doc: MupdfDocument, pageIndex: number, size: PageSize): { line: Line; start: number; end: number }[] {
  const page = doc.loadPage(pageIndex)
  const structured = page.toStructuredText('preserve-whitespace')
  try {
    const [a, b, c, d, e, f] = page.getTransform()
    const det = a * d - b * c
    const toFrame = (x: number, y: number): [number, number] => [
      (d * (x - e) - c * (y - f)) / det - size.viewBox[0],
      size.viewBox[3] - (a * (y - f) - b * (x - e)) / det
    ]
    const lines: { line: Line; start: number; end: number }[] = []
    const fonts = new Map<number, Pick<Glyph, 'fontName' | 'bold' | 'italic' | 'serif' | 'mono'>>()
    let glyphs: Glyph[] = []
    let angle = 0
    let offset = 0
    let start = 0
    structured.walk({
      beginLine(_box, _mode, direction) {
        const [x0, y0] = toFrame(0, 0)
        const [x1, y1] = toFrame(direction[0], direction[1])
        angle = ((Math.round((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI) % 360) + 360) % 360
        glyphs = []
        start = offset
      },
      onChar(char, origin, font, fontSize, quad, color) {
        const corners = [0, 2, 4, 6].map((i) => toFrame(quad[i], quad[i + 1]))
        const xs = corners.map((p) => p[0])
        const ys = corners.map((p) => p[1])
        const [x, y] = toFrame(origin[0], origin[1])
        const key = font.pointer as unknown as number
        let face = fonts.get(key)
        if (!face) {
          face = {
            fontName: font.getName(),
            bold: font.isBold(),
            italic: font.isItalic(),
            serif: font.isSerif(),
            mono: font.isMono()
          }
          fonts.set(key, face)
        }
        const [red, green, blue] = color.length === 3 ? color : [color[0], color[0], color[0]]
        const left = Math.min(...xs)
        const top = Math.min(...ys)
        glyphs.push({
          char,
          x,
          y,
          box: { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top },
          ...face,
          size: fontSize,
          color: rgbToHex(red * 255, green * 255, blue * 255)
        })
        offset += char.length
      },
      endLine() {
        lines.push({ line: { glyphs, angle }, start, end: offset })
        offset += 1
      }
    })
    return lines
  } finally {
    structured.destroy()
    page.destroy()
  }
}

function styleOf(glyph: Glyph): TextStyle {
  const match = fontFromPdfName(glyph.fontName)
  return {
    font: usableFont(match?.font ?? (glyph.mono ? 'courier' : glyph.serif ? 'times' : 'arial')),
    size: Math.round(glyph.size * 100) / 100,
    color: glyph.color,
    bold: glyph.bold || Boolean(match?.bold),
    italic: glyph.italic || Boolean(match?.italic),
    align: 'left'
  }
}

const sameLook = (p: Glyph, q: Glyph): boolean =>
  p.fontName === q.fontName && p.color === q.color && Math.abs(p.size - q.size) < 0.05 && p.bold === q.bold && p.italic === q.italic

const sameStyle = (p: TextStyle, q: TextStyle): boolean =>
  p.font === q.font && p.bold === q.bold && p.italic === q.italic

/** Distance along the writing direction; every supported angle is a multiple of 90. */
function along(angle: number): (x: number, y: number) => number {
  const v = rotateVector({ x: 1, y: 0 }, angle)
  return (x, y) => x * v.x + y * v.y
}

function unionOf(glyphs: Glyph[]): Rect {
  const x = Math.min(...glyphs.map((g) => g.box.x))
  const y = Math.min(...glyphs.map((g) => g.box.y))
  return {
    x,
    y,
    width: Math.max(...glyphs.map((g) => g.box.x + g.box.width)) - x,
    height: Math.max(...glyphs.map((g) => g.box.y + g.box.height)) - y
  }
}

/** Where the text of an object begins, measured along its writing direction. */
export function lineStart(object: TextObject): number {
  const center = { x: object.x + object.width / 2, y: object.y + lineHeight(object.style) / 2 }
  return along(object.rotation)(center.x, center.y) - object.width / 2
}

/** The place across the writing direction; about the same for all parts of one line. */
export function lineLevel(object: TextObject): number {
  return along((object.rotation + 90) % 360)(object.x + object.width / 2, object.y + lineHeight(object.style) / 2)
}

/** Text drawn with its baseline starting at a point, whatever the direction of the line. */
function textAt(start: { x: number; y: number }, angle: number, text: string, style: TextStyle, pageIndex: number): TextObject {
  const { ascent, descent } = faceMetrics(style.font)
  const height = lineHeight(style)
  const baseline = (height - (ascent + descent) * style.size) / 2 + ascent * style.size
  // Some room to spare: the box must never wrap its one line.
  const width = measureText(text, style) + style.size * 0.5
  const toStart = rotateVector({ x: -width / 2, y: baseline - height / 2 }, angle)
  return {
    id: newId(),
    kind: 'text',
    pageIndex,
    x: start.x - toStart.x - width / 2,
    y: start.y - toStart.y - height / 2,
    width,
    rotation: angle,
    text,
    style
  }
}

/** Smallest size, as a part of the original, a line may be shrunk to. */
const MIN_SQUEEZE = 0.65

/**
 * What to erase of a line from glyph `first` on: one area per stretch of equal size, because one tall
 * area for a line with a large number in it would take the line above along.
 */
function eraseAreas(glyphs: Glyph[], first: number, angle: number, position: (x: number, y: number) => number): Rect[] {
  const areas: Rect[] = []
  let stretch: Glyph[] = []
  const close = (): void => {
    if (stretch.length === 0) return
    const box = unionOf(stretch)
    const spill = stretch[0].size * 0.05
    areas.push(
      angle % 180 === 0
        ? { ...box, y: box.y - spill, height: box.height + spill * 2 }
        : { ...box, x: box.x - spill, width: box.width + spill * 2 }
    )
    stretch = []
  }
  for (const g of glyphs.slice(first)) {
    const last = stretch[stretch.length - 1]
    const across = angle % 180 === 0 ? 'y' : 'x'
    if (last && (Math.abs(last.size - g.size) > 0.05 || Math.abs(last[across] - g[across]) > 0.3)) close()
    stretch.push(g)
  }
  close()
  // Kerning can pull the first letter under the one before it, which is not to be erased.
  const before = glyphs[first - 1]
  if (before && areas.length > 0) {
    const ends = (r: Rect): number[] => [position(r.x, r.y), position(r.x + r.width, r.y + r.height)]
    const letter = ends(glyphs[first].box)
    const overlap = Math.max(...ends(before.box)) - Math.min(...letter)
    const cut = Math.min(overlap + 0.05, Math.abs(letter[1] - letter[0]) - 0.3)
    if (overlap > 0 && cut > 0) {
      const area = areas[0]
      if (angle === 0) area.x += cut
      if (angle === 90) area.y += cut
      if (angle % 180 === 0) area.width -= cut
      else area.height -= cut
    }
  }
  return areas
}

const SYMBOL_FONT = /symbol|dingbat|wingding|webding/i
/** Control and private-use characters, halves of longer ones, and the "unknown" sign. */
const UNREADABLE = /[\p{Cc}\p{Co}\p{Cs}\ufffd]/u

interface Piece {
  text: string
  glyph: Glyph
  /** Room to leave before it, for justified lines whose words are drawn one by one. */
  gap: number
}

/** Words of a kept stretch, when its spaces are wider or narrower than the font's own (justified text). */
function justifiedWords(glyphs: Glyph[], start: (g: Glyph) => number, end: (g: Glyph) => number): Glyph[][] | null {
  const words: Glyph[][] = []
  let open = false
  for (const g of glyphs) {
    if (g.char.trim() === '') open = false
    else if (open) words[words.length - 1].push(g)
    else {
      words.push([g])
      open = true
    }
  }
  if (words.length < 2) return null
  const drawn = words.reduce((sum, w) => sum + measureText(w.map((g) => g.char).join(''), styleOf(w[0])), 0)
  const original = words.reduce((sum, w) => sum + end(w[w.length - 1]) - start(w[0]), 0)
  // Another font than the original: its words would not fit their old places.
  if (Math.abs(drawn - original) > original * 0.02) return null
  const last = words[words.length - 1]
  const whole = end(last[last.length - 1]) - start(words[0][0])
  const text = glyphs.map((g) => g.char).join('').trim()
  return Math.abs(measureText(text, styleOf(words[0][0])) - whole) > glyphs[0].size * 0.15 ? words : null
}

async function replaceInLine(
  glyphs: Glyph[],
  angle: number,
  edits: Replacement[],
  pageIndex: number,
  size: PageSize,
  obstacle: number | null,
  paper: (rect: Rect) => string
): Promise<{ objects: TextObject[]; squeezed: boolean; limit: number } | null> {
  const position = along(angle)
  const first = edits[0].from
  const tail = glyphs.slice(first)
  // A little more across the line: tails such as the one of ş reach below the font's own box.
  const box = unionOf(tail)
  const vertical = angle === 90 || angle === 270
  const spill = glyphs[first].size * 0.05
  const cover: Cover = {
    areas: eraseAreas(glyphs, first, angle, position),
    x: vertical ? box.x - spill : box.x,
    y: vertical ? box.y : box.y - spill,
    width: vertical ? box.width + spill * 2 : box.width,
    height: vertical ? box.height : box.height + spill * 2,
    color: '#ffffff',
    vertical,
    exact: true
  }
  cover.color = paper(cover)

  const pieces: Piece[] = []
  await Promise.all(tail.map(styleOf).filter((s, i, all) => i === 0 || !sameStyle(s, all[i - 1])).map(whenFontReady))
  const startOf = (g: Glyph): number => position(g.x, g.y)
  const endOf = (g: Glyph): number => Math.max(position(g.box.x, g.box.y), position(g.box.x + g.box.width, g.box.y + g.box.height))
  const push = (text: string, glyph: Glyph): void => {
    const last = pieces[pieces.length - 1]
    if (last && sameLook(last.glyph, glyph)) last.text += text
    else pieces.push({ text, glyph, gap: 0 })
  }
  const keep = (from: number, to: number): void => {
    const kept = glyphs.slice(from, to)
    const words = kept.length > 0 && from > 0 ? justifiedWords(kept, startOf, endOf) : null
    if (!words) {
      kept.forEach((g) => push(g.char, g))
      return
    }
    let before = endOf(glyphs[from - 1])
    for (const word of words) {
      const gap = startOf(word[0]) - before
      if (gap > 0.01) pieces.push({ text: '', glyph: word[0], gap })
      word.forEach((g) => push(g.char, g))
      before = endOf(word[word.length - 1])
    }
    // The space in front of the next change.
    if (to < glyphs.length) pieces.push({ text: '', glyph: glyphs[to], gap: startOf(glyphs[to]) - before })
  }
  let at = first
  for (const edit of edits) {
    keep(at, edit.from)
    if (edit.text !== '') push(edit.text, glyphs[edit.from])
    at = edit.to
  }
  keep(at, glyphs.length)

  const styles = pieces.map((piece) => styleOf(piece.glyph))

  // The old letters are deleted from the file, so everything must be writable again: symbol fonts and
  // characters without a letter in our fonts stay as they are.
  if (tail.some((g) => g.char.trim() !== '' && (SYMBOL_FONT.test(g.fontName) || UNREADABLE.test(g.char)))) return null
  for (const [i, piece] of pieces.entries()) if (!(await canWrite(piece.text, styles[i]))) return null

  const origin = glyphs[first]
  const from = position(origin.x, origin.y)
  const last = glyphs[glyphs.length - 1]
  const oldEnd = Math.max(position(last.box.x, last.box.y), position(last.box.x + last.box.width, last.box.y + last.box.height))
  // The page edge counts as an obstacle too, but never tighter than where the line already ended.
  const edges = [position(0, 0), position(size.baseWidth, size.baseHeight)]
  const limit = Math.max(oldEnd, Math.min(obstacle ?? Infinity, Math.max(...edges) - 12))

  const layout = (scale: number, gapScale: number): { objects: TextObject[]; end: number } => {
    const objects: TextObject[] = []
    let cursor = from
    pieces.forEach((piece, i) => {
      const style = scale === 1 ? styles[i] : { ...styles[i], size: Math.round(styles[i].size * scale * 100) / 100 }
      cursor += piece.gap * scale * gapScale
      const width = measureText(piece.text, style)
      if (piece.text.trim() !== '') {
        const step = rotateVector({ x: cursor - from, y: 0 }, angle)
        // Raised or lowered text (m², H₂O) keeps its own baseline.
        const drop = rotateVector({ x: position(piece.glyph.x, piece.glyph.y) - from, y: 0 }, angle)
        const start = {
          x: origin.x + step.x + (piece.glyph.x - origin.x - drop.x),
          y: origin.y + step.y + (piece.glyph.y - origin.y - drop.y)
        }
        objects.push(textAt(start, angle, piece.text.trimEnd(), style, pageIndex))
      }
      cursor += width
    })
    return { objects, end: cursor }
  }

  // A justified line keeps its right edge: the spaces that were stretched take up the difference.
  const gaps = pieces.filter((p) => p.gap > 0)
  const room = gaps.reduce((sum, p) => sum + p.gap, 0)
  const narrowest = gaps.reduce((sum, p) => sum + p.glyph.size * 0.2, 0)
  let result = layout(1, 1)
  if (room > 0) {
    const wanted = (room - (result.end - oldEnd)) / room
    result = layout(1, Math.min(1.5, Math.max(Math.min(1, narrowest / room), wanted)))
  }
  let squeezed = false
  if (result.end > limit + 0.5) {
    const scale = (limit - from) / (result.end - from)
    if (scale < MIN_SQUEEZE) return null
    squeezed = true
    result = layout(scale, room > 0 ? Math.min(1, narrowest / room) : 1)
  }
  if (result.objects.length === 0) {
    // Nothing is left of the line: only the old text goes.
    const empty = textAt(origin, angle, '', styles[0] ?? styleOf(origin), pageIndex)
    return { objects: [{ ...empty, x: cover.x, y: cover.y, rotation: 0, cover }], squeezed, limit }
  }
  result.objects[0] = { ...result.objects[0], cover }
  return { objects: result.objects, squeezed, limit }
}

/**
 * Rewrites parts of a page's text. From the first change to the end of its line the text is written
 * anew, so a longer or shorter word moves the rest along instead of overlapping it or leaving a hole.
 */
/**
 * MuPDF ends a line at every wide space, so a justified line arrives as one "line" per word.
 * Joins those back together; the separator between them counts as a space, so offsets stay the same.
 */
function joinWords(lines: ReturnType<typeof readLines>): ReturnType<typeof readLines> {
  /** Space between a line and the one before it, when both stand on the same baseline. */
  const gaps = lines.map((next, i) => {
    const previous = lines[i - 1]
    const before = previous?.line.glyphs[previous.line.glyphs.length - 1]
    const now = next.line.glyphs[0]
    const { angle } = next.line
    if (!before || !now || previous.line.angle !== angle || angle % 90 !== 0) return null
    const position = along(angle)
    const across = along((angle + 90) % 360)
    if (Math.abs(across(now.x, now.y) - across(before.x, before.y)) > 0.5 || Math.abs(now.size - before.size) > 0.05) return null
    const end = Math.max(position(before.box.x, before.box.y), position(before.box.x + before.box.width, before.box.y + before.box.height))
    const gap = position(now.x, now.y) - end
    return gap > 0 && gap <= now.size * 2.5 ? gap : null
  })
  const joined: ReturnType<typeof readLines> = []
  lines.forEach((next, i) => {
    const gap = gaps[i]
    const now = next.line.glyphs[0]
    // Justified words stand equally far apart; columns of a table do not.
    const even = (other: number | null | undefined): boolean => gap !== null && other != null && Math.abs(other - gap) < 0.3
    if (gap === null || !(gap <= now.size || even(gaps[i - 1]) || even(gaps[i + 1]))) {
      joined.push({ line: { ...next.line, glyphs: [...next.line.glyphs] }, start: next.start, end: next.end })
      return
    }
    const last = joined[joined.length - 1]
    const before = last.line.glyphs[last.line.glyphs.length - 1]
    const back = rotateVector({ x: -gap, y: 0 }, next.line.angle)
    const space: Glyph = { ...before, char: ' ', x: now.x + back.x, y: now.y + back.y }
    space.box =
      next.line.angle % 180 === 0
        ? { ...before.box, x: Math.min(space.x, now.x), width: gap }
        : { ...before.box, y: Math.min(space.y, now.y), height: gap }
    last.line.glyphs.push(space, ...next.line.glyphs)
    last.end = next.end
  })
  return joined
}

export async function replaceOnPage(
  doc: MupdfDocument,
  pageIndex: number,
  size: PageSize,
  edits: Replacement[],
  covers: Cover[],
  paper: (rect: Rect) => string
): Promise<PageReplacements> {
  const lineOf = (limit: number): LinePart => ({ id: newId(), limit })
  const lines = joinWords(readLines(doc, pageIndex, size))
  const result: PageReplacements = { objects: [], replaced: 0, skipped: 0, squeezed: 0 }
  const hidden = (g: Glyph): boolean => covers.some((c) => isCovered(c, g.box))
  const placed = new Set<Replacement>()

  for (const { line, start, end } of lines) {
    const here = edits.filter((e) => e.from >= start && e.to <= end)
    if (here.length === 0) continue
    if (line.angle % 90 !== 0 || line.glyphs.some((g) => /[\u0590-\u08ff]/.test(g.char))) continue
    const position = along(line.angle)

    // A wide gap (table columns, tab stops) ends the part that moves.
    const cuts = [0]
    for (let i = 1; i < line.glyphs.length; i++) {
      const before = line.glyphs[i - 1]
      const now = line.glyphs[i]
      const endBefore = Math.max(position(before.box.x, before.box.y), position(before.box.x + before.box.width, before.box.y + before.box.height))
      const gap = position(now.x, now.y) - endBefore
      if (gap > now.size * 1.2 || gap < -now.size || hidden(now) !== hidden(before)) cuts.push(i)
    }
    cuts.push(line.glyphs.length)

    for (let k = 0; k + 1 < cuts.length; k++) {
      const [from, to] = [cuts[k], cuts[k + 1]]
      const inside = here
        .filter((e) => e.from - start >= from && e.to - start <= to)
        .map((e) => ({ source: e, from: e.from - start - from, to: e.to - start - from, text: e.text }))
      const glyphs = line.glyphs.slice(from, to)
      if (inside.length === 0 || glyphs.some(hidden)) continue

      // The nearest text to the right on the same height, on this line or in another block.
      const box = unionOf(glyphs)
      const across = along((line.angle + 90) % 360)
      const span = [across(box.x, box.y), across(box.x + box.width, box.y + box.height)].sort((p, q) => p - q)
      const own = Math.max(position(box.x, box.y), position(box.x + box.width, box.y + box.height))
      let obstacle: number | null = null
      for (const other of lines) {
        for (const g of other.line.glyphs) {
          if (g.char.trim() === '' || (other.line === line && glyphs.includes(g))) continue
          const near = Math.min(position(g.box.x, g.box.y), position(g.box.x + g.box.width, g.box.y + g.box.height))
          if (near < own - 1 || (obstacle !== null && near >= obstacle)) continue
          const mid = across(g.box.x + g.box.width / 2, g.box.y + g.box.height / 2)
          if (mid > span[0] && mid < span[1]) obstacle = near
        }
      }
      const done = await replaceInLine(
        glyphs,
        line.angle,
        inside,
        pageIndex,
        size,
        obstacle === null ? null : obstacle - glyphs[0].size * 0.3,
        paper
      )
      if (!done) continue
      const part = lineOf(done.limit)
      result.objects.push(...done.objects.map((o) => ({ ...o, line: part })))
      if (done.squeezed) result.squeezed += 1
      inside.forEach((e) => placed.add(e.source))
    }
  }
  result.replaced = placed.size
  result.skipped = edits.length - placed.size
  return result
}

/** Makes the new word follow the old one: FATURA → MAKBUZ, Fatura → Makbuz. `locale` decides between I and İ. */
export function likeOriginal(original: string, replacement: string, locale: string): string {
  const letters = original.replace(/[^\p{L}]/gu, '')
  if (letters === '' || replacement === '') return replacement
  const upper = letters.toLocaleUpperCase(locale)
  if (letters.length > 1 && letters === upper && letters !== letters.toLocaleLowerCase(locale)) {
    return replacement.toLocaleUpperCase(locale)
  }
  // Typed with capitals of its own (iPhone, TÜBİTAK): that is how it is written.
  if (/\p{Lu}/u.test(replacement)) return replacement
  const [first] = letters
  if (first === first.toLocaleUpperCase(locale) && first !== first.toLocaleLowerCase(locale)) {
    return replacement[0].toLocaleUpperCase(locale) + replacement.slice(1)
  }
  return replacement
}
