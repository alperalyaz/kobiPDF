# kobiPDF 0.5.1 - yayın talimatı (yerel oturum için)

Dal: `bekleyen/surum-0.5.1`. Bulut oturumunda hazırlandı ve denendi (tip denetimi, masaüstü ve Android derlemesi,
`npm run check:fonts`, programda "yeni yazı ekle, kaydet, aç" denemesi). Kullanıcı ayrıca kontrol yapmayacak;
dosyaları mağazalara yükleyecek. Kullanıcıya iş yükleme: yapabildiğin her adımı sen yap.

## Bu sürümde
- Telefonda Metin sekmesiyle eklenen yazının kaydedince bozulması düzeltildi (PrimeTestLab raporu 11557).
  Sebep: pdf-lib, Google Fonts'tan alınan Arimo / Tinos / Cousine / Carlito dosyalarını gömerken harfleri bozuyordu.
  Yerlerine Liberation Sans / Serif / Mono geldi, Carlito tamamen gömülüyor. `npm run check:fonts` bunu denetler.
- İlk açılışta telefonun / bilgisayarın dili (Türkçe, değilse İngilizce).
- Kaydedince yeşil "kaydedildi" mesajı; telefonda ekranın üstünde.
- Kayıtlı imza ve kaşelere ad verilebilir; silme düğmeleri başlıktan ayrıldı.
- Mac'te ya da bazı uygulamalarda oluşturulan Türkçe dosya adları sekmede ve başlıkta kutucuksuz görünür.

## 1. Microsoft Store paketi (MSIX) - yalnız Windows'ta derlenir

    git fetch origin bekleyen/surum-0.5.1
    git checkout bekleyen/surum-0.5.1
    npm ci
    node node_modules\electron\install.js
    npm run dist:win

`npm ci` Electron'un kendi programını silebilir; ikinci satır onu geri indirir ("Electron uninstall" hatası bundandır).
Çıktı: `release\0.5.1\kobiPDF-0.5.1-Store.appx` (Store paketi). Aynı klasördeki `kobiPDF-Setup-0.5.1.exe`
Store'a gitmez.

Yüklemeden önce bir kez dene (2 dakika): kurulum dosyasıyla aç, bir PDF'e "Metin Ekle" ile yazı ekle, kaydet,
yeniden aç; yazı tam görünmeli. İstersen `npm run check:fonts -- C:\Windows\Fonts` ile gerçek Windows yazı
tiplerinin de doğru gömüldüğünü gör; "SUBSET BROKEN" çıkan olursa kullanıcıya söyle (o yazı tipi `fonts.ts`
içinde tam gömülmeye alınmalı).

Partner Center: kobiPDF > Yeni gönderim (Start update) > Paketler: `.appx` dosyasını yükle, eski 0.5.0 paketini
kaldır > Mağaza listeleri > Türkçe ve İngilizce "Bu sürümdeki yenilikler" alanına aşağıdaki metni yaz >
Gönder (Submit to the Store). Tarayıcıya erişimin varsa bunu sen yap; yoksa kullanıcıya dosyanın tam yolunu ve
bu sırayı tek mesajda ver.

## 2. Google Play paketi (AAB)
GitHub Actions "Android bundle" iş akışı bu dal için imzalı AAB üretti (bulut oturumu başlattı). Dosya kullanıcıya
ayrıca verildi; yoksa GitHub > Actions > Android bundle > en son `bekleyen/surum-0.5.1` çalışması >
`kobiPDF-android-aab` ekinden indir. versionCode 50100 (0.5.1).

Play Console: kobiPDF > Test ve yayınlama > Kapalı test (PrimeTestLab grubunun olduğu kanal) > Yeni sürüm oluştur >
`app-release.aab` yükle > Sürüm notları (aşağıda, tr-TR ve en-US) > Kaydet > İncele > Yayınla.
Kapalı test süresi (25 Kasım - 9 Aralık) devam ettiği için yeni sürüm aynı kanala gider; üretime geçiş sonra.

## Mağaza "yenilikler" metni

tr-TR:

    Telefonda eklenen yazının kaydedince bozulması düzeltildi.
    Uygulama artık telefonun diliyle açılır.
    Kaydedince "kaydedildi" mesajı görünür.
    Kayıtlı imza ve kaşelere ad verebilirsiniz.
    Türkçe karakterli dosya adları düzgün görünür.

en-US:

    Fixed text added on the phone being lost when saving.
    The app now starts in your phone's language.
    A "saved" message appears after saving.
    You can name your saved signatures and stamps.
    File names with Turkish letters display correctly.

## 3. Yükleme bittikten sonra
`bekleyen/surum-0.5.1` dalını `main`'e birleştirmek ayrı bir iştir; kullanıcı "deploy" demeden yapma.
