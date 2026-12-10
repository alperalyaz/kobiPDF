# Gezgin'de PDF küçük resimleri (Store paketi)

kobiPDF varsayılan PDF programıyken Windows Gezgini PDF'lerin ilk sayfasını küçük resim olarak gösterir.

## Nasıl çalışır
- `native/thumbnails/kobiPDFThumbs.cpp`: COM küçük resim sağlayıcısı (IThumbnailProvider + IInitializeWithStream).
  Dosya baytlarını Gezgin'in iş parçacığında okur, ilk sayfayı ayrı bir MTA iş parçacığında Windows.Data.Pdf ile
  beyaz zemine çizer. Şifreli/bozuk dosya, 200 MB üstü ya da 20 sn'yi aşan çizimde hata döner, Gezgin simgeyi gösterir.
- `scripts/appx-thumbnails.cjs` (electron-builder `appxManifestCreated` kancası): üretilen AppxManifest.xml'de pdf
  ilişkilendirmesine `desktop2:ThumbnailHandler`, uygulamaya `com:SurrogateServer` ekler. DLL yoksa derleme durur.
- CLSID `2530A86F-87EF-48B7-98B5-B0E0D52CB1E1` iki dosyada aynı olmalı, değiştirilmemeli.
- Paket en az Windows 10 1809 ister (`appx.minVersion`).

## Derleme
- DLL MSVC ister; bu bilgisayarda derleyici yok. GitHub Actions derler:
  - `Windows thumbnail handler` iş akışı yalnızca DLL'i derler (artifact: `kobiPDF-thumbnails`; `stub/` altında
    turuncu kare çizen deneme sürümü de vardır).
  - `Windows Store package` iş akışı DLL'i derleyip pakete koyar.
- Yerelde Store paketi: `gh run download <run> -n kobiPDF-thumbnails -D build/thumbnails`, sonra `npm run dist:win`.
  Önizlemesiz yerel paket gerekiyorsa `KOBIPDF_NO_THUMBNAILS=1` (bu paket Store'a yüklenmez).

## Denendi (2026-12-10, Windows 10 22H2)
- Paket kimliği değiştirilmiş gevşek kayıt ("kobiPDF Dev", `Add-AppxPackage -Register`), varsayılan PDF programı
  yapılınca Gezgin'de küçük resimler hemen geldi. Dikey/yatay/döndürülmüş sayfalar doğru, ~25 ms; bozuk dosyada simge.

## Sınırlar
- Yalnızca kobiPDF varsayılan PDF programıyken çalışır.
- NSIS kurulumu (siteden indirilen) bu özelliği almıyor; istenirse ayrı iş.
