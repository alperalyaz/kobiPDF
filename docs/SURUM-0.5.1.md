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

## 1. Microsoft Store paketi (MSIX / APPX)
GitHub Actions "Windows Store package" iş akışı (`.github/workflows/windows-store.yml`, Windows makinesinde) paketi
üretti ve kullanıcıya verildi: `kobiPDF-0.5.1-Store.appx` (kimlik Hidroteknik.kobiPDF, sürüm 0.5.1.0). Aynı
çalışmada `npm run check:fonts` gerçek Windows'ta geçti. Dosya kullanıcıda yoksa: GitHub > Actions > Windows Store
package > `bekleyen/surum-0.5.1` için son başarılı çalışma > `kobiPDF-windows-store` eki.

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

## Yapıldı (2026-12-01, yerel oturum)
- MSIX yerelde derlendi (`npm run dist:win`; önce `node node_modules/electron/install.js`): `release/0.5.1/kobiPDF-0.5.1-Store.appx`,
  kimlik Hidroteknik.kobiPDF 0.5.1.0. `npm run check:fonts` geçti; paketlenmiş program bir PDF'i açıp doğru gösterdi.
- Partner Center: Submission 3'e 0.5.1 paketi yüklendi (0.5.0 otomatik kaldırıldı), Türkçe ve İngilizce "yenilikler"
  yazıldı, sertifikaya gönderildi ("Update in certification"). Store metni Windows'a uyarlandı
  ("bilgisayarın diliyle", "bazı yazı tiplerinde").
- Play: kapalı test (Alpha) kanalına 50100 (0.5.1) sürümü, tr-TR/en-US notlarıyla oluşturuldu ve incelemeye gönderildi.
  Tek uyarı: deobfuscation dosyası yok (R8 kapalı, 0.5.0'da da aynı).
