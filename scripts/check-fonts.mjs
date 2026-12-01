// Checks that every bundled font survives saving. pdf-lib's subsetter (embedFont { subset: true })
// corrupts some fonts: the saved text keeps only a few letters (PrimeTestLab report 11557, Arimo).
// For each face, a Turkish sample line is saved twice, subset and whole, both are rendered with MuPDF
// and the pixels compared. A face may be subset only if both renders match.
//
//   npm run check:fonts                       bundled fonts (fails on a problem)
//   npm run check:fonts -- C:\Windows\Fonts   also lists the result for installed Windows fonts
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import * as mupdf from 'mupdf'

// MuPDF warns about every broken glyph it meets; the pixel comparison below already reports them.
mupdf.setLog(() => {})

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const nm = join(root, 'node_modules')
const SAMPLE = 'Approved by Jordan Hale - Teklif No: TE2026-2246 İŞĞÜÖÇ ışğüöç 1.216,11'

// Must match `subset: false` in src/renderer/src/editing/fonts.ts (TWINS).
const WHOLE_FACE = new Set(['Carlito'])

const ttfIn = (dir) => readdirSync(dir).filter((f) => /\.ttf$/i.test(f)).map((f) => join(dir, f))
const bundled = [
  ...ttfIn(join(nm, 'dejavu-fonts-ttf/ttf')).filter((f) => /DejaVu(Sans|Serif|SansMono)(-Bold|-Oblique|-BoldOblique|-Italic|-BoldItalic)?\.ttf$/.test(f)),
  ...ttfIn(join(root, 'src/renderer/src/assets/fonts/liberation')),
  ...ttfIn(join(root, 'src/renderer/src/assets/fonts/carlito')),
  ...['400Regular/Gelasio_400Regular', '700Bold/Gelasio_700Bold', '400Regular_Italic/Gelasio_400Regular_Italic', '700Bold_Italic/Gelasio_700Bold_Italic'].map(
    (f) => join(nm, '@expo-google-fonts/gelasio', `${f}.ttf`)
  )
]
const extra = process.argv.slice(2).flatMap((p) => (statSync(p).isDirectory() ? ttfIn(p) : [p]))

async function render(fontBytes, subset) {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const font = await doc.embedFont(fontBytes, { subset })
  doc.addPage([760, 40]).drawText(SAMPLE, { x: 8, y: 14, size: 16, font })
  const pdf = mupdf.Document.openDocument(await doc.save(), 'application/pdf')
  const pixels = pdf.loadPage(0).toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceGray, false).getPixels()
  pdf.destroy()
  return pixels
}

function differs(a, b) {
  if (a.length !== b.length) return a.length
  let n = 0
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 32) n++
  return n
}

let failed = 0
for (const [group, files] of [['Bundled', bundled], ['Extra', extra]]) {
  if (files.length === 0) continue
  console.log(`\n${group} fonts`)
  for (const file of files) {
    const name = basename(file)
    const whole = [...WHOLE_FACE].some((w) => name.startsWith(w))
    let line
    try {
      const bytes = readFileSync(file)
      const full = await render(bytes, false)
      const sub = await render(bytes, true)
      const diff = differs(full, sub)
      const subsetOk = diff === 0
      line = `${subsetOk ? 'subset OK    ' : `SUBSET BROKEN (${diff} px)`}  ${name}${whole ? '  [embedded whole]' : ''}`
      if (group === 'Bundled' && !subsetOk && !whole) failed++
    } catch (err) {
      line = `CANNOT EMBED  ${name}: ${err.message}`
      if (group === 'Bundled') failed++
    }
    console.log('  ' + line)
  }
}
if (failed) {
  console.error(`\n${failed} bundled face(s) would save broken text. Embed them whole (subset: false in fonts.ts and WHOLE_FACE here) or replace the files.`)
  process.exit(1)
}
console.log('\nAll bundled fonts save correctly.')
