import { resolve } from 'node:path'

/**
 * Key for comparing two paths. Windows and macOS treat Rapor.pdf and rapor.pdf as one file;
 * on Linux they are two different files.
 */
export function pathKey(path: string): string {
  const normalized = resolve(path)
  return process.platform === 'linux' ? normalized : normalized.toLowerCase()
}
