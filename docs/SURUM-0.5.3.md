# kobiPDF 0.5.3 - yayın talimatı

Dal: `bekleyen/surum-0.5.3` (0.5.2 ve `bekleyen/gezgin-onizleme` üstünde). main'e birleştirme ayrı bir iştir;
kullanıcı istemeden yapma. Yalnızca Microsoft Store; Android bu sürümde gönderilmiyor (kullanıcı kararı).

## Bu sürümde
- kobiPDF varsayılan PDF programıyken Windows Gezgini PDF'lerin ilk sayfasını küçük resim olarak gösterir
  (ayrıntı: `docs/GEZGIN-ONIZLEME.md`). Store paketi artık en az Windows 10 1809 istiyor.

## Paket
- Store paketi GitHub Actions'ta derlenir (`Windows Store package` iş akışı, `bekleyen/surum-*` dalına push'ta).
  Önizleme DLL'ini MSVC ile o iş akışı derler; bu bilgisayarda derleyici yok. Artifact: `kobiPDF-windows-store`.

## Yapıldı (2026-12-10)
- Store paketi `Windows Store package` iş akışında derlendi (run 48521095383; SHA-256 32CED9FE...9443). Yerelde
  `release/0.5.3/kobiPDF-0.5.3-Store.appx`.
- Kısa deneme: paket "kobiPDF Dev" kimliğiyle gevşek kaydedildi; önizleme bileşeni örnek PDF'leri doğru çizdi,
  bozuk dosyada hata verdi; program açıldı. Deneme kopyası sonra kaldırıldı.
- Partner Center: Submission 5 sertifikaya gönderildi; tr/en "yenilikler" aşağıdaki metinler.
  0.5.2 paketi kendiliğinden kaldırılmadı, çünkü daha düşük Windows sürümü (10.0.14316) istiyor. Partner Center
  1809'dan eski Windows'lara 0.5.2'yi, diğerlerine 0.5.3'ü sunar. Bilerek bırakıldı.

## Yükleme
Partner Center: kobiPDF > Start update > Packages: 0.5.3 `.appx` (0.5.2 kaldırılır) > Store listings (tr, en)
"What's new in this version" > Submit for certification. Büyük dosya: 9,5 MB parçalara bölüp geçici file input ile yükle.

### Microsoft Store metni

tr-TR:

    kobiPDF varsayılan PDF programınızsa, Dosya Gezgini'nde PDF dosyalarının ilk sayfası küçük resim olarak görünür.

en-US:

    When kobiPDF is your default PDF app, File Explorer shows the first page of PDF files as thumbnails.
