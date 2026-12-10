// electron-builder `appxManifestCreated` hook: registers the Explorer PDF thumbnail provider
// (native/thumbnails, built into build/thumbnails/kobiPDFThumbs.dll) in the Store package manifest.
//
// electron-builder writes the pdf file association itself; this adds a ThumbnailHandler to it and a
// COM surrogate server for the DLL. Anything unexpected in the manifest stops the build instead of
// producing a package without (or with a broken) thumbnail handler.
//
// The DLL needs MSVC (native/thumbnails/build.cmd). To build a package without thumbnails on a
// machine that has no compiler, set KOBIPDF_NO_THUMBNAILS=1; never upload such a package to the Store.

const fs = require('node:fs')
const path = require('node:path')

// Must match CLSID_KobiPdfThumbnail in native/thumbnails/kobiPDFThumbs.cpp. Never change it.
const CLSID = '2530A86F-87EF-48B7-98B5-B0E0D52CB1E1'
// extraResources copies build/thumbnails/kobiPDFThumbs.dll here; the app lives under app\ in the package.
const PACKAGE_PATH = 'app\\resources\\thumbnails\\kobiPDFThumbs.dll'
const DLL = path.join(__dirname, '..', 'build', 'thumbnails', 'kobiPDFThumbs.dll')

const NS_FOUNDATION = 'xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"'
const NAMESPACES = [
  'xmlns:desktop2="http://schemas.microsoft.com/appx/manifest/desktop/windows10/2"',
  'xmlns:com="http://schemas.microsoft.com/appx/manifest/com/windows10"'
]

function replaceOnce(xml, pattern, replacer, what) {
  const matches = xml.match(new RegExp(pattern.source, 'g')) || []
  if (matches.length !== 1) {
    throw new Error(`appx-thumbnails: expected exactly one ${what} in AppxManifest.xml, found ${matches.length}`)
  }
  return xml.replace(pattern, replacer)
}

module.exports = async function appxThumbnails(manifestPath) {
  if (process.env.KOBIPDF_NO_THUMBNAILS === '1') {
    console.warn('appx-thumbnails: KOBIPDF_NO_THUMBNAILS=1, building WITHOUT the PDF thumbnail handler')
    return
  }
  if (!fs.existsSync(DLL)) {
    throw new Error(
      `appx-thumbnails: ${DLL} is missing. Build it with native\\thumbnails\\build.cmd (needs MSVC), ` +
        'or set KOBIPDF_NO_THUMBNAILS=1 for a local package without thumbnails.'
    )
  }

  let xml = fs.readFileSync(manifestPath, 'utf8')

  xml = replaceOnce(xml, new RegExp(NS_FOUNDATION.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')),
    `${NS_FOUNDATION}\n   ${NAMESPACES.join('\n   ')}`, 'foundation namespace')

  xml = replaceOnce(
    xml,
    /(<uap:FileTypeAssociation Name="pdf">[\s\S]*?)(\s*<\/uap:FileTypeAssociation>)/,
    (_, body, end) => `${body}\n              <desktop2:ThumbnailHandler Clsid="{${CLSID}}" />${end}`,
    'pdf file association'
  )

  xml = replaceOnce(
    xml,
    /<\/Extensions>/,
    `
          <com:Extension Category="windows.comServer">
            <com:ComServer>
              <com:SurrogateServer DisplayName="kobiPDF thumbnails">
                <com:Class Id="${CLSID}" Path="${PACKAGE_PATH}" ThreadingModel="STA" />
              </com:SurrogateServer>
            </com:ComServer>
          </com:Extension>
        </Extensions>`,
    'Extensions element'
  )

  fs.writeFileSync(manifestPath, xml)
  console.log('appx-thumbnails: PDF thumbnail handler added to AppxManifest.xml')
}
