// Sample documents for trying the Linux package: a two-page Turkish quotation and a short note.
//   node scripts/snap/make-test-pdfs.mjs <folder>
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'

const out = resolve(process.argv[2] ?? '.')
const ttf = (name) => readFile(resolve('node_modules/dejavu-fonts-ttf/ttf', name))
const navy = rgb(0.12, 0.16, 0.27)
const grey = rgb(0.4, 0.42, 0.48)
const white = rgb(1, 1, 1)

async function create() {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const plain = await doc.embedFont(await ttf('DejaVuSans.ttf'), { subset: true })
  const bold = await doc.embedFont(await ttf('DejaVuSans-Bold.ttf'), { subset: true })
  return { doc, plain, bold }
}

function sheet({ doc, plain, bold }, heading) {
  const page = doc.addPage([595, 842])
  const text = (s, x, y, size = 9, font = plain, color = navy) => page.drawText(s, { x, y, size, font, color })
  const right = (s, x, y, size = 9, font = plain) => text(s, x - font.widthOfTextAtSize(s, size), y, size, font)
  page.drawRectangle({ x: 0, y: 762, width: 595, height: 80, color: navy })
  text('ÖRNEK MAKİNA', 50, 800, 18, bold, white)
  text('Hidrolik sistemler ve yedek parça', 50, 782, 9, plain, white)
  text(heading, 545 - bold.widthOfTextAtSize(heading, 13), 797, 13, bold, white)
  return { page, text, right }
}

const quote = await create()
{
  const { page, text, right } = sheet(quote, 'FİYAT TEKLİFİ')
  const facts = [['Teklif no', 'TKL-2026-0142'], ['Tarih', '30.12.2026'], ['Geçerlilik', '30 gün'], ['Müşteri', 'Mavi Deniz Gıda A.Ş.'], ['İlgili', 'Satın Alma Birimi']]
  facts.forEach(([k, v], i) => { text(k, 50, 725 - i * 18, 9, quote.bold); text(v, 150, 725 - i * 18) })
  text('Sayın yetkili,', 50, 615, 10)
  text('Talebiniz üzerine hazırladığımız hidrolik ünite teklifimiz aşağıda bilginize sunulmuştur.', 50, 597, 8.5, quote.plain, grey)
  text('Fiyatlara KDV dahil değildir. Teslim süresi sipariş onayından itibaren 3 haftadır.', 50, 582, 8.5, quote.plain, grey)
  page.drawRectangle({ x: 50, y: 535, width: 495, height: 24, color: rgb(0.91, 0.92, 0.95) })
  text('#', 55, 543, 9, quote.bold); text('Açıklama', 85, 543, 9, quote.bold); text('Adet', 365, 543, 9, quote.bold)
  right('Birim fiyat (TL)', 540, 543, 9, quote.bold)
  const rows = [['Hidrolik silindir Ø80 x 400', '2', '7.450,00'], ['Hidrolik pompa 25 cc', '1', '12.900,00'], ['Yön kontrol valfi 4/3', '3', '3.275,00'], ['Basınç şalteri 0–250 bar', '2', '1.840,00'], ['Hortum seti (montajlı)', '6', '920,00'], ['Yağ tankı 60 L', '1', '6.300,00'], ['Montaj ve devreye alma', '1', '9.500,00']]
  rows.forEach(([name, count, price], i) => {
    const y = 515 - i * 26
    text(String(i + 1), 55, y); text(name, 85, y); text(count, 365, y); right(price, 540, y)
    page.drawLine({ start: { x: 50, y: y - 9 }, end: { x: 545, y: y - 9 }, thickness: 0.5, color: rgb(0.85, 0.86, 0.9) })
  })
  // 2*7450 + 12900 + 3*3275 + 2*1840 + 6*920 + 6300 + 9500
  text('Ara toplam', 365, 318, 10); right('62.625,00', 540, 318, 10)
  text('KDV %20', 365, 298, 10); right('12.525,00', 540, 298, 10)
  text('GENEL TOPLAM', 365, 278, 10, quote.bold); right('75.150,00 TL', 540, 278, 10, quote.bold)
  text('Saygılarımızla,', 50, 165)
  page.drawLine({ start: { x: 50, y: 120 }, end: { x: 200, y: 120 }, thickness: 0.8, color: navy })
  text('Satış Müdürü', 50, 105, 9, quote.bold)
  right('Sayfa 1 / 2', 545, 40, 8)
}
{
  const { text, right } = sheet(quote, 'TEKNİK ŞARTLAR')
  const terms = [['1. Çalışma basıncı', 'Ünite en çok 210 bar basınçta çalışacak şekilde tasarlanmıştır.'], ['2. Hidrolik yağ', 'ISO VG 46 sınıfı mineral yağ kullanılmalıdır.'], ['3. Garanti', 'Ürünler teslim tarihinden itibaren 24 ay garantilidir.'], ['4. Ödeme', 'Siparişte %40, teslimde %60.']]
  terms.forEach(([k, v], i) => { text(k, 50, 715 - i * 48, 10, quote.bold); text(v, 50, 698 - i * 48) })
  right('Sayfa 2 / 2', 545, 40, 8)
}

const note = await create()
sheet(note, 'İRSALİYE NOTU').text('Öğütücü şanzımanı değiştirildi. ğüşıöç ĞÜŞİÖÇ', 50, 700, 11)

await mkdir(out, { recursive: true })
await writeFile(join(out, 'Fiyat Teklifi - Şubat Ğüİıöç.pdf'), await quote.doc.save())
await writeFile(join(out, 'İrsaliye Notu.pdf'), await note.doc.save())
