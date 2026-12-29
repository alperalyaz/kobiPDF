/**
 * Edit objects live in the unrotated page frame: origin at the top-left of the
 * page's view box, x to the right, y downwards, in PDF points. Page rotation is
 * applied only when displaying (CSS) and is irrelevant for export.
 */

export interface Point {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

import type { SystemFontId } from '../../../shared/ipc'

export type FontFamily = 'sans' | 'serif' | 'mono' | SystemFontId
export type TextAlign = 'left' | 'center' | 'right'
export type MarkupType = 'highlight' | 'underline' | 'strikeout'

export interface TextStyle {
  font: FontFamily
  size: number
  color: string
  bold: boolean
  italic: boolean
  align: TextAlign
}

interface ObjectBase {
  id: string
  pageIndex: number
}

/** Box objects rotate around their center; `rotation` is clockwise degrees in the page frame. */
interface BoxBase extends ObjectBase {
  x: number
  y: number
  width: number
  rotation: number
}

export interface TextObject extends BoxBase {
  kind: 'text'
  text: string
  style: TextStyle
  /** Area painted over before drawing, used when replacing or deleting existing page text. */
  cover?: Cover
  line?: LinePart
}

export interface Cover extends Rect {
  color: string
  /** The original run ran up or down the page (rotated 90° or 270°). */
  vertical?: boolean
  /** The rect ends exactly at the glyph edges (part of a run); otherwise it has a 1 pt margin. */
  exact?: boolean
  /** The parts that really hold the old text, when a line mixes sizes: the whole rect would reach its neighbours. */
  areas?: Rect[]
}

export const coverAreas = (cover: Cover): Rect[] => cover.areas ?? [cover]

/** True when the middle of `rect` lies under the cover, i.e. the page text there is gone for the user. */
export function isCovered(cover: Cover, rect: Rect): boolean {
  const x = rect.x + rect.width / 2
  const y = rect.y + rect.height / 2
  return coverAreas(cover).some((a) => x >= a.x && x <= a.x + a.width && y >= a.y && y <= a.y + a.height)
}

/** Objects that together make up one rewritten line of page text. */
export interface LinePart {
  id: string
  /** How far the line may reach, measured along its writing direction. */
  limit: number
}

/** Page text that was deleted: only its erase area is left, there is nothing to see or select. */
export function isErasure(obj: EditObject): obj is TextObject & { cover: Cover } {
  return obj.kind === 'text' && obj.cover !== undefined && obj.text.trim() === ''
}

export interface CommentObject extends BoxBase {
  kind: 'comment'
  text: string
  style: TextStyle
  fill: string
  border: string
}

export interface ImageObject extends BoxBase {
  kind: 'image'
  height: number
  /** data: URL for display. */
  src: string
  bytes: Uint8Array
  format: 'png' | 'jpg'
  signature?: boolean
}

export interface MarkupObject extends ObjectBase {
  kind: 'markup'
  type: MarkupType
  rects: Rect[]
  color: string
  opacity: number
  /** Point size of an underline or strikeout. Older marks omit it and keep the previous size. */
  strokeWidth?: number
}

export interface InkObject extends ObjectBase {
  kind: 'ink'
  points: Point[]
  color: string
  width: number
  opacity: number
  /** Wide, see-through stroke drawn like a highlighter rather than a pen. */
  marker?: boolean
}

export interface NoteObject extends ObjectBase {
  kind: 'note'
  x: number
  y: number
  text: string
  color: string
}

export type EditObject =
  | TextObject
  | CommentObject
  | ImageObject
  | MarkupObject
  | InkObject
  | NoteObject

export type TextLikeObject = TextObject | CommentObject

export const LINE_HEIGHT = 1.2
export const COMMENT_PADDING = 6
export const NOTE_SIZE = 22

let idCounter = 0
export function newId(): string {
  idCounter += 1
  return `o${Date.now().toString(36)}${idCounter}`
}
