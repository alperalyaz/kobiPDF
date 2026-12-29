import { create } from 'zustand'
import type { Rect } from '../editing/types'
import type { SearchMode } from './match'

export interface SearchHit {
  id: number
  tabId: string
  /** Bytes the hit was found in; after a page operation its position means nothing. */
  bytes: Uint8Array
  pageIndex: number
  rects: Rect[]
  before: string
  match: string
  after: string
  /** 'note': a comment or sticky note, whose text is not printed on the page. */
  kind: 'page' | 'note'
  /** Where the match is: page text, a comment stored in the file, or an object the user added. */
  source: HitSource
  /** Character range in that text. */
  from: number
  to: number
}

/** `pieces`: spread over several objects of one rewritten line. */
export type HitSource = 'page' | 'file-note' | 'pieces' | { objectId: string }

export interface SearchOptions {
  mode: SearchMode
  matchCase: boolean
  wholeWord: boolean
  exactLetters: boolean
  notes: boolean
  /** Search every open tab instead of the one in front. */
  allTabs: boolean
}

export interface SearchState {
  query: string
  options: SearchOptions
  hits: SearchHit[]
  /** Index into `hits`; -1 when none is picked. */
  current: number
  status: 'idle' | 'searching' | 'done'
  progress: { done: number; total: number }
  /** More matches exist than are listed. */
  capped: boolean
  /** No page searched holds any text: a scanned document. */
  noText: boolean
  /** Raised to put the cursor into the search box. */
  focusNonce: number
  /** The replace row is shown. */
  replacing: boolean
  replacement: string
  /** FATURA becomes MAKBUZ, Fatura becomes Makbuz, whatever way the new word was typed. */
  keepCase: boolean
}

export const defaultSearchOptions: SearchOptions = {
  mode: 'phrase',
  matchCase: false,
  wholeWord: false,
  exactLetters: false,
  notes: true,
  allTabs: false
}

export const useSearchStore = create<SearchState>(() => ({
  query: '',
  options: defaultSearchOptions,
  hits: [],
  current: -1,
  status: 'idle',
  progress: { done: 0, total: 0 },
  capped: false,
  noText: false,
  focusNonce: 0,
  replacing: false,
  replacement: '',
  keepCase: true
}))
