/** Text matching for the search panel. Pure functions; positions are UTF-16 offsets in the searched text. */

export interface MatchOptions {
  matchCase: boolean
  wholeWord: boolean
  /** Tells ş from s, ı from i, â from a. Off: "sifre" also finds "şifre". */
  exactLetters: boolean
}

export interface Folded {
  text: string
  /** Offset in the original text where each folded character starts, plus the end of its source. */
  start: number[]
  end: number[]
}

const MARK = /\p{M}/u
const WORD = /[\p{L}\p{N}_]/u
const SOFT_HYPHEN = '\u00ad'

function foldCluster(cluster: string, options: MatchOptions): string {
  // Typographic forms (ﬁ, full-width letters, …) become their plain letters; loose marks are joined first.
  let text = cluster.normalize('NFKC')
  text = text.replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2014\u2212]/g, '-')
  if (!options.exactLetters) {
    text = text.normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i')
  }
  if (!options.matchCase) {
    // I, İ, ı and i are one letter here: neither Turkish nor English lower-casing suits mixed documents.
    text = text.replace(/[Iİı]/g, 'i').toLowerCase()
  }
  return text
}

/** Simplifies text for comparison and remembers where every character came from. */
export function fold(source: string, options: MatchOptions): Folded {
  const start: number[] = []
  const end: number[] = []
  let text = ''
  let i = 0
  while (i < source.length) {
    let next = i + ((source.codePointAt(i) ?? 0) > 0xffff ? 2 : 1)
    if (source[i] === SOFT_HYPHEN) {
      // An invisible hyphen, possibly followed by the line break it caused.
      while (next < source.length && source[next] === '\n') next += 1
      i = next
      continue
    }
    if (/\s/.test(source[i])) {
      while (next < source.length && /\s/.test(source[next])) next += 1
      text += ' '
      start.push(i)
      end.push(next)
      i = next
      continue
    }
    while (next < source.length && MARK.test(source[next])) next += 1
    const folded = foldCluster(source.slice(i, next), options)
    for (let k = 0; k < folded.length; k++) {
      start.push(i)
      end.push(next)
    }
    text += folded
    i = next
  }
  return { text, start, end }
}

export interface Span {
  from: number
  to: number
}

/** Every place `needle` (already folded) occurs, left to right, without overlaps. */
export function findSpans(haystack: Folded, needle: string, wholeWord: boolean): Span[] {
  const spans: Span[] = []
  if (needle === '') return spans
  let at = haystack.text.indexOf(needle)
  while (at !== -1) {
    const last = at + needle.length
    const before = haystack.text[at - 1]
    const after = haystack.text[last]
    const isWord =
      !(before && WORD.test(before) && WORD.test(needle[0])) &&
      !(after && WORD.test(after) && WORD.test(needle[needle.length - 1]))
    if (!wholeWord || isWord) {
      spans.push({ from: haystack.start[at], to: haystack.end[last - 1] })
      at = haystack.text.indexOf(needle, last)
    } else {
      at = haystack.text.indexOf(needle, at + 1)
    }
  }
  return spans
}

/** phrase: the words as typed; all: pages holding every word; any: at least one of the words. */
export type SearchMode = 'phrase' | 'all' | 'any'

export function makeNeedles(query: string, mode: SearchMode, options: MatchOptions): string[] {
  const phrase = fold(query, options).text.trim()
  if (phrase === '') return []
  return mode === 'phrase' ? [phrase] : [...new Set(phrase.split(' '))]
}

/** Matches of any needle; overlapping ones keep the longest that starts first. */
export function matchAll(haystack: Folded, needles: string[], wholeWord: boolean): Span[] {
  if (needles.length === 1) return findSpans(haystack, needles[0], wholeWord)
  const spans = needles
    .flatMap((needle) => findSpans(haystack, needle, wholeWord))
    .sort((a, b) => a.from - b.from || b.to - a.to)
  const result: Span[] = []
  for (const span of spans) {
    if (result.length === 0 || span.from >= result[result.length - 1].to) result.push(span)
  }
  return result
}

const CONTEXT = 36

/** The words around a match, for the result list. */
/** As shown in the result list: line breaks and hyphenation left out. */
export const flatten = (part: string): string => part.replace(/\u00ad\n?/g, '').replace(/\s+/g, ' ')

export function excerpt(text: string, span: Span): { before: string; match: string; after: string } {
  let from = Math.max(0, span.from - CONTEXT)
  // Start at a word, not in the middle of one.
  if (from > 0) {
    const space = text.slice(from, span.from).search(/\s/)
    if (space >= 0) from += space + 1
  }
  const to = Math.min(text.length, span.to + CONTEXT * 2)
  return {
    before: (from > 0 ? '…' : '') + flatten(text.slice(from, span.from)),
    match: flatten(text.slice(span.from, span.to)),
    after: flatten(text.slice(span.to, to)) + (to < text.length ? '…' : '')
  }
}
