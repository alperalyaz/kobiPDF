# kobiPDF 0.5.2 - yayın talimatı

Dal: `bekleyen/surum-0.5.2` (0.5.1 dalının üstünde). main'e birleştirme ayrı bir iştir; kullanıcı istemeden yapma.

## Bu sürümde
- Var olan bir yazı düzenlenirken kutu yazıyla birlikte sağa büyür; tablo hücresindeki bir adı uzatınca alt satıra
  kaymaz. Yalnızca sayfanın sağ kenarına gelince satır kırılır.
- Yüklenen imza ve kaşe fotoğraflarının kağıt zemini otomatik saydam olur (gri / gölgeli zemin kalkar, mürekkep rengi
  korunur, boş kenarlar kırpılır). İmza penceresindeki "Zemini temizle" kutusuyla kapatılabilir; seçim hatırlanır ve
  telefondaki "Kaşe yükle"de de geçerlidir. Zaten saydam PNG'lere dokunulmaz.

## Hazırlanan dosyalar (2026-12-09, yerel derleme)
- Microsoft Store: `release/0.5.2/kobiPDF-0.5.2-Store.appx` (Hidroteknik.kobiPDF, 0.5.2.0). `npm run dist:win`
  (önce gerekirse `node node_modules/electron/install.js`).
- Google Play: `release/0.5.2/kobiPDF-0.5.2-android.aab` (versionCode 50200, yükleme anahtarıyla imzalı).
  `android:bundle` betiği Git Bash'te Gradle adımını atlayabiliyor: `android` klasöründe `gradlew.bat bundleRelease`
  doğrudan çalıştırılmalı (JAVA_HOME = JBR 21, KOBIPDF_KEYSTORE_PROPERTIES = anahtar klasöründeki dosya).
- `release/` git'te değil; dosyalar yalnızca bu bilgisayarda.

## Denendi
- Tip denetimi, `npm run check:fonts`.
- Paketlenmiş masaüstü programında: tablo hücresindeki yazı uzatılıp kaydedildi; kaydedilen PDF'te tek satır ve eski
  yerinde.
- Telefon arayüzü (tarayıcıda, 392 px): yazı kutusunun büyümesi; gerçek bir kaşe fotoğrafının iki yoldan
  ("Kaşe yükle" ve imza penceresi) zemini temizlenerek yerleşmesi.
- Gerçek telefonda denenmedi.

## Yükleme
Partner Center: kobiPDF > yeni gönderim > Paketler: 0.5.2 `.appx` (0.5.1 otomatik kalkar) > Mağaza listeleri (tr, en)
"Bu sürümdeki yenilikler" > Sertifikaya gönder. Büyük dosya: 9,5 MB parçalara bölüp geçici file input ile yükle.

Play Console: Kapalı test (Alpha) > Yeni sürüm > AAB > sürüm adı "50200 (0.5.2)" > notlar > Kaydet > Yayınlama
özeti > İncelemeye gönder. Üretim erişimi alındıysa aynı sürüm üretime de çıkarılabilir.

## Yapıldı (2026-12-09)
- Microsoft Store: Submission 4 sertifikaya gönderildi. Paket 0.5.2.0 (X64) doğrulandı, 0.5.1 paketi kaldırıldı;
  tr ve en "Bu sürümdeki yenilikler" aşağıdaki metinlerle güncellendi.
- Google Play: bekletiliyor (kullanıcı kararı: Android tarafında yapılacak başka işler var). AAB hazır ama yüklenmedi.

### Microsoft Store metni (bilgisayar)

tr-TR:

    Düzenlenen yazı uzadıkça kutu sağa doğru büyür, alt satıra kaymaz.
    Yüklenen imza ve kaşe fotoğraflarının kağıt zemini otomatik olarak kaldırılır.

en-US:

    Edited text now grows to the right instead of wrapping onto a new line.
    The paper background of uploaded signature and stamp photos is removed automatically.

### Google Play metni (telefon)

    <tr-TR>
    Düzenlenen yazı uzadıkça kutu sağa doğru büyür, alt satıra kaymaz.
    Yüklenen imza ve kaşe fotoğraflarının kağıt zemini otomatik olarak kaldırılır.
    </tr-TR>
    <en-US>
    Edited text now grows to the right instead of wrapping onto a new line.
    The paper background of uploaded signature and stamp photos is removed automatically.
    </en-US>
