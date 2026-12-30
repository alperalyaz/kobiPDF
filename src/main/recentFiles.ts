import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { app } from 'electron'
import { pathKey } from './pathKey'

const MAX_RECENT = 12

let paths: string[] | null = null

const storePath = (): string => join(app.getPath('userData'), 'recent-files.json')
const same = (a: string, b: string): boolean => pathKey(a) === pathKey(b)

/** Paths of recently opened or saved PDFs, newest first. A damaged list counts as empty. */
export function recentPaths(): string[] {
  if (paths) return paths
  try {
    const parsed: unknown = JSON.parse(readFileSync(storePath(), 'utf8'))
    paths = Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string').slice(0, MAX_RECENT) : []
  } catch {
    paths = []
  }
  return paths
}

function store(next: string[]): void {
  paths = next.slice(0, MAX_RECENT)
  try {
    writeFileSync(storePath(), JSON.stringify(paths))
  } catch (err) {
    console.error('Could not save the list of recent files', err)
  }
}

export function rememberFile(path: string): void {
  const normalized = resolve(path)
  store([normalized, ...recentPaths().filter((p) => !same(p, normalized))])
}

/** Takes one file off the list, or empties it. Files themselves are never touched. */
export function forgetFile(path?: string): void {
  store(path === undefined ? [] : recentPaths().filter((p) => !same(p, path)))
}

/** The renderer may only name files that are on the list. */
export function isRecent(path: string): boolean {
  return recentPaths().some((p) => same(p, path))
}
