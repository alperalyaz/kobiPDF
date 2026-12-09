/**
 * Makes the paper of a photographed or scanned signature / stamp transparent, so only the ink lands on the page.
 *
 * A phone photo's paper is never white: it is grey, tinted and lit unevenly. So the paper colour is measured
 * locally (a bright percentile per tile, smoothed and interpolated), every pixel is divided by it (that turns
 * the paper white and evens out shadows), and how far a pixel is from white decides its opacity. The colour of
 * a half-transparent pixel is "un-mixed" from white, so blue ink stays blue instead of turning pale.
 */

export interface RgbaImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

/** Below this darkness (0-1, after evening out the paper) a pixel is paper; above FULL it is solid ink. */
const PAPER = 0.1
const FULL = 0.42
/** Share of a tile that may be ink before its paper estimate suffers. */
const PAPER_PERCENTILE = 0.9

/** True when the image already has real transparency (a prepared PNG): it is then left alone. */
export function hasTransparency(image: RgbaImage): boolean {
  const { data } = image
  let clear = 0
  const total = data.length / 4
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) clear++
  return clear > total * 0.01
}

function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b
}

/** Paper colour per tile: the pixel at the bright percentile of each tile, as [r, g, b]. */
function paperTiles(image: RgbaImage, tile: number): { cols: number; rows: number; rgb: Float32Array } {
  const { width, height, data } = image
  const cols = Math.max(1, Math.ceil(width / tile))
  const rows = Math.max(1, Math.ceil(height / tile))
  const rgb = new Float32Array(cols * rows * 3)
  const lumas: number[] = []
  const indices: number[] = []
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      lumas.length = 0
      indices.length = 0
      const x1 = Math.min(width, (tx + 1) * tile)
      const y1 = Math.min(height, (ty + 1) * tile)
      // Every other pixel is plenty for a percentile.
      for (let y = ty * tile; y < y1; y += 2) {
        for (let x = tx * tile; x < x1; x += 2) {
          const i = (y * width + x) * 4
          lumas.push(luma(data[i], data[i + 1], data[i + 2]))
          indices.push(i)
        }
      }
      const order = lumas.map((_, k) => k).sort((a, b) => lumas[a] - lumas[b])
      // Average a few pixels around the percentile so one speck of noise does not decide the tile.
      const at = Math.floor((order.length - 1) * PAPER_PERCENTILE)
      const from = Math.max(0, at - 2)
      const to = Math.min(order.length - 1, at + 2)
      let r = 0
      let g = 0
      let b = 0
      for (let k = from; k <= to; k++) {
        const i = indices[order[k]]
        r += data[i]
        g += data[i + 1]
        b += data[i + 2]
      }
      const n = to - from + 1
      const o = (ty * cols + tx) * 3
      rgb[o] = r / n
      rgb[o + 1] = g / n
      rgb[o + 2] = b / n
    }
  }
  // A tile covered mostly by ink looks dark; let its brighter neighbours speak for it, then smooth.
  const lifted = new Float32Array(rgb)
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const o = (ty * cols + tx) * 3
      let best = o
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = tx + dx
          const ny = ty + dy
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
          const p = (ny * cols + nx) * 3
          if (luma(rgb[p], rgb[p + 1], rgb[p + 2]) > luma(rgb[best], rgb[best + 1], rgb[best + 2])) best = p
        }
      }
      const self = luma(rgb[o], rgb[o + 1], rgb[o + 2])
      const bright = luma(rgb[best], rgb[best + 1], rgb[best + 2])
      // Only a tile clearly darker than its neighbourhood is replaced; gentle lighting changes are kept.
      if (self < bright * 0.85) for (let c = 0; c < 3; c++) lifted[o + c] = rgb[best + c]
    }
  }
  const smooth = new Float32Array(lifted.length)
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      let n = 0
      const sum = [0, 0, 0]
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = tx + dx
          const ny = ty + dy
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
          const p = (ny * cols + nx) * 3
          for (let c = 0; c < 3; c++) sum[c] += lifted[p + c]
          n++
        }
      }
      const o = (ty * cols + tx) * 3
      for (let c = 0; c < 3; c++) smooth[o + c] = sum[c] / n
    }
  }
  return { cols, rows, rgb: smooth }
}

/** Returns a new image whose paper is transparent; the input is not changed. */
export function removePaper(image: RgbaImage): RgbaImage {
  const { width, height, data } = image
  const tile = Math.max(16, Math.round(Math.min(width, height) / 8))
  const { cols, rows, rgb } = paperTiles(image, tile)
  const out = new Uint8ClampedArray(data.length)
  const paper = [0, 0, 0]
  for (let y = 0; y < height; y++) {
    // Bilinear between tile centres.
    const fy = Math.min(rows - 1, Math.max(0, (y + 0.5) / tile - 0.5))
    const y0 = Math.floor(fy)
    const y1 = Math.min(rows - 1, y0 + 1)
    const wy = fy - y0
    for (let x = 0; x < width; x++) {
      const fx = Math.min(cols - 1, Math.max(0, (x + 0.5) / tile - 0.5))
      const x0 = Math.floor(fx)
      const x1 = Math.min(cols - 1, x0 + 1)
      const wx = fx - x0
      for (let c = 0; c < 3; c++) {
        const a = rgb[(y0 * cols + x0) * 3 + c] * (1 - wx) + rgb[(y0 * cols + x1) * 3 + c] * wx
        const b = rgb[(y1 * cols + x0) * 3 + c] * (1 - wx) + rgb[(y1 * cols + x1) * 3 + c] * wx
        paper[c] = Math.max(1, a * (1 - wy) + b * wy)
      }
      const i = (y * width + x) * 4
      // The pixel as if the paper were pure white.
      const r = Math.min(1, data[i] / paper[0])
      const g = Math.min(1, data[i + 1] / paper[1])
      const b = Math.min(1, data[i + 2] / paper[2])
      const darkness = 1 - Math.min(r, g, b) * 0.5 - luma(r, g, b) * 0.5
      const t = Math.min(1, Math.max(0, (darkness - PAPER) / (FULL - PAPER)))
      const alpha = t * t * (3 - 2 * t)
      if (alpha <= 0) continue
      // Un-mix from white: colour = (seen - (1 - alpha) * white) / alpha.
      out[i] = Math.round(Math.max(0, (r - (1 - alpha)) / alpha) * 255)
      out[i + 1] = Math.round(Math.max(0, (g - (1 - alpha)) / alpha) * 255)
      out[i + 2] = Math.round(Math.max(0, (b - (1 - alpha)) / alpha) * 255)
      out[i + 3] = Math.round(alpha * (data[i + 3] / 255) * 255)
    }
  }
  return { width, height, data: out }
}

// ---------- browser side: pictures the user uploads as a signature or stamp ----------

/** Remembers whether uploaded signatures and stamps get their paper removed (on unless turned off). */
const CLEAN_KEY = 'kobipdf.cleanPaper'
/** Uploaded photos are cut down to this many pixels on the long side: plenty for print, small in the PDF. */
const MAX_SIDE = 1600

export function readCleanPaper(): boolean {
  try {
    return localStorage.getItem(CLEAN_KEY) !== '0'
  } catch {
    return true
  }
}

export function writeCleanPaper(clean: boolean): void {
  try {
    localStorage.setItem(CLEAN_KEY, clean ? '1' : '0')
  } catch {
    // Not remembered; the choice still applies now.
  }
}

export interface CleanedPicture {
  src: string
  bytes: Uint8Array
  format: 'png'
  /** Size in the original picture's pixels, so it lands on the page as big as the original would. */
  width: number
  height: number
}

function dataUrlBytes(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/**
 * The picture with its paper made transparent and its empty edges cut off, as a PNG; null when there is
 * nothing to do (a PNG that already has transparency) or nothing is left (a blank picture).
 */
export function cleanPicture(img: HTMLImageElement): CleanedPicture | null {
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  if (hasTransparency(pixels)) return null
  const cleaned = removePaper(pixels)
  // Bounds of what is left, plus a small margin.
  const { width, height, data } = cleaned
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 24) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return null
  const margin = Math.round(Math.max(width, height) * 0.01) + 2
  minX = Math.max(0, minX - margin)
  minY = Math.max(0, minY - margin)
  maxX = Math.min(width - 1, maxX + margin)
  maxY = Math.min(height - 1, maxY + margin)
  pixels.data.set(data)
  ctx.putImageData(pixels, 0, 0)
  const out = document.createElement('canvas')
  out.width = maxX - minX + 1
  out.height = maxY - minY + 1
  out.getContext('2d')?.drawImage(canvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height)
  const src = out.toDataURL('image/png')
  return { src, bytes: dataUrlBytes(src), format: 'png', width: out.width / scale, height: out.height / scale }
}
