# kobiPDF 0.5.4 - yayın talimatı

Dal: `bekleyen/surum-0.5.4` (0.5.3 üstünde). main'e birleştirme ayrı bir iştir; kullanıcı istemeden yapma.
Yalnızca Microsoft Store; Android bu sürümde gönderilmiyor (kullanıcı kararı).

## Bu sürümde
- Arama paneli (Ctrl+F): sonuç listesi, F3, tam kelime / harf / not seçenekleri, açık tüm belgelerde arama.
- Bul ve değiştir (Ctrl+H): tek tek ya da tümü. Satırın devamı kayar; sığmayan, iki satıra bölünmüş ya da eğik
  yazılar atlanır ve bildirilir.
- Parolalı PDF açma; kayıt aynı parolayla şifreli kalır. Sahibi düzenlemeyi kapattıysa sahip parolası istenir.
- Delete ile yazı silme, sağ tık menüsü, Ctrl+V ile resim ve nesne yapıştırma.
- Son dosyalar ve pencereye sürükleyip bırakma. Küçük resimler kaydedilmemiş değişiklikleri de gösterir.
- Yazdırma: 300 dpi, araya boş sayfa girmez, varsayılan ve son kullanılan yazıcı hatırlanır, iptal edilebilir.
- İstenmedi: atomik kaydetme (kullanıcı "boşver" dedi).

## Paket
Store paketi GitHub Actions'ta derlenir (`Windows Store package` iş akışı, `bekleyen/surum-*` dalına push'ta).
Artifact: `kobiPDF-windows-store`.

## Yükleme
Partner Center: kobiPDF > Start update > Packages: 0.5.4 `.appx` > Store listings (tr, en) "What's new in this
version" > Submit for certification. Büyük dosya: 9,5 MB parçalara bölüp geçici file input ile yükle.

### Microsoft Store metni

tr-TR:

    - Gelişmiş arama (Ctrl+F): sonuç listesi, tam kelime ve büyük-küçük harf seçenekleri, açık tüm belgelerde arama
    - Bul ve değiştir (Ctrl+H): bir kelimeyi belgenin tamamında tek seferde değiştirin
    - Parolalı PDF'leri açın; kaydettiğinizde parola korunur
    - Yazılara tıklayıp Delete ile silin; sağ tık menüsü ve Ctrl+V ile resim yapıştırma
    - Son dosyalar listesi ve dosyayı pencereye sürükleyip bırakma
    - Daha net yazdırma; araya boş sayfa girmez ve son yazıcınız hatırlanır

en-US:

    - Advanced search (Ctrl+F): result list, whole word and match case options, search in all open documents
    - Find and replace (Ctrl+H): change a word everywhere in the document at once
    - Open password-protected PDFs; the password is kept when you save
    - Click text and press Delete to remove it; right-click menu, and paste pictures with Ctrl+V
    - Recent files list, and drag and drop files onto the window
    - Sharper printing with no blank sheets in between; your last printer is remembered
