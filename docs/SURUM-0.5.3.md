# kobiPDF 0.5.3 - yayın talimatı

Dal: `bekleyen/surum-0.5.3` (0.5.2 ve `bekleyen/gezgin-onizleme` üstünde). main'e birleştirme ayrı bir iştir;
kullanıcı istemeden yapma. Yalnızca Microsoft Store; Android bu sürümde gönderilmiyor (kullanıcı kararı).

## Bu sürümde
- kobiPDF varsayılan PDF programıyken Windows Gezgini PDF'lerin ilk sayfasını küçük resim olarak gösterir
  (ayrıntı: `docs/GEZGIN-ONIZLEME.md`). Store paketi artık en az Windows 10 1809 istiyor.

## Paket
- Store paketi GitHub Actions'ta derlenir (`Windows Store package` iş akışı, `bekleyen/surum-*` dalına push'ta).
  Önizleme DLL'ini MSVC ile o iş akışı derler; bu bilgisayarda derleyici yok. Artifact: `kobiPDF-windows-store`.

## Yükleme
Partner Center: kobiPDF > Start update > Packages: 0.5.3 `.appx` (0.5.2 kaldırılır) > Store listings (tr, en)
"What's new in this version" > Submit for certification. Büyük dosya: 9,5 MB parçalara bölüp geçici file input ile yükle.

### Microsoft Store metni

tr-TR:

    kobiPDF varsayılan PDF programınızsa, Dosya Gezgini'nde PDF dosyalarının ilk sayfası küçük resim olarak görünür.

en-US:

    When kobiPDF is your default PDF app, File Explorer shows the first page of PDF files as thumbnails.
