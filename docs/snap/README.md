# kobiPDF - Snap Store paketi

Dal: `bekleyen/snap-paketi` (`bekleyen/surum-0.5.4` üstünde). Kullanıcı açıkça "deploy" demeden mağazaya yükleme,
kanala yayınlama ve main'e birleştirme yapma. `kobipdf` ad kaydını silme (Unregister).

- Mağaza hesabı: Ubuntu One, görünen ad Hidroteknik
- Ad: `kobipdf`, Global mağazada 30.12.2026'da kaydedildi. Görünürlük Private, ad elle inceleniyor (hedef 30 gün).
  Bu sürede yükleme yapılabilir, Public yapılamaz.

## Derleme
`Snap package` iş akışı (`.github/workflows/snap.yml`) `bekleyen/snap*` dallarına push'ta çalışır; paketi derler,
Ubuntu 24.04'te dener ve mağazanın ön denetiminden (`review-tools`) geçirir. Mağaza girişi içermez, hiçbir şey yüklemez.
Paket `kobipdf-snap` adlı artifact'tadır; ekran görüntüleri ve test sonuçları `try-snap` içindedir.

Ubuntu üzerinde elle:

```bash
npm ci && node node_modules/electron/install.js
npm run dist:linux    # programı release/linux/linux-unpacked içine derler
snapcraft pack        # onu snap'e çevirir
sudo snap install --dangerous kobipdf_*.snap
sudo snap connect kobipdf:cups cups:cups   # yalnız elle kurulumda; mağazadan kurulunca kendiliğinden bağlanır
```

## İzinler ve nedenleri

| İzin | Neden gerekli |
| --- | --- |
| `desktop`, `desktop-legacy` | Pencere, bildirim, tema ve sistemin dosya açma / kaydetme penceresi |
| `wayland`, `x11` | Pencerenin ekrana çizilmesi (yeni ve eski Linux oturumları) |
| `opengl` | Ekran kartıyla çizim |
| `gsettings` | Sistemin yazı tipi, tema gibi görünüm ayarlarını okumak |
| `home` | Çift tıklanan PDF'i ve son dosyalar listesini açmak, üzerine kaydetmek. Gizli klasörler hariç |
| `browser-support` | Electron'un (Chromium) paylaşılan belleği. `allow-sandbox: false`, yani mağazadan özel onay istemez |
| `cups` | Yazdırma. Yazıcı ayarlarını değiştiremez |

İlk dört satır ve `gsettings`, snapcraft'ın `gnome` eklentisinden gelir. Bilerek istenmeyenler: `network` (program internet kullanmıyor),
`removable-media` (USB'deki dosya Aç penceresinden seçilir), `cups-control` (yazıcı yönetimi).

### Bilinen bedel: `--no-sandbox`
Chromium'un kendi iç koruması snap içinde ancak `allow-sandbox: true` ile çalışır; mağaza bunu yalnız seçilmiş
yayıncılara verir. Program bu yüzden `--no-sandbox` ile başlar. Snap'in koruması açık kalır ve ağ izni yoktur, ama kötü
niyetli bir PDF bir güvenlik açığından yararlanırsa `home` izniyle ev klasöründeki görünür dosyalara erişebilir. Electron'u
güncel tutmak bu yüzden önemli.

## Linux için kodda değişenler
- Wayland'da pencere hiç görünmüyordu (`ready-to-show` gelmiyor); sayfa yüklenince de gösteriliyor.
- `Rapor.pdf` ile `rapor.pdf` Linux'ta ayrı dosya sayılıyor.
- Uzantısız ad yazılırsa `.pdf` ekleniyor.
- Dosya pencereleri snap'in gizli klasöründe değil, son dosyanın klasöründe açılıyor.
- Birden fazla yazıcı varsa ve hangisinin varsayılan olduğu bilinmiyorsa kullanıcı seçmeden yazdırılmıyor.
- Snap'in ulaşamadığı klasörler için açıklayıcı hata mesajı var.

## Yükleme (yalnız "deploy" denince)
1. Giriş: kullanıcı `scripts/snap/store-login.py`'yi kendi terminalinde çalıştırır (`pip install craft-store` olan bir
   Python ile). 7 gün geçerli, yalnız `kobipdf` / `edge` yetkili anahtar doğrudan GitHub Secrets'a gider; repoya, koda ya
   da sohbete yazılmaz.
2. `edge`'e yükleme: `snap/edge-release.txt` dosyasına başarılı "Snap package" çalışmasının numarasını (`run:`) ve
   paketin özetini (`sha256:`) yazıp dala gönder. `Snap to edge` iş akışı tam o paketi yalnız `edge`'e yükler.
3. Mağaza sayfası: metinler `listing-tr.md` / `listing-en.md`, ikon `snap/gui/icon.png` (512x512), görüntüler `screenshots/`.
4. AGPL gereği yüklenen sürümün commit'ini etiketle (ör. `snap-v0.5.4`) ve etiketi herkese açık tut.
5. Ad onaylanınca görünürlük Public, deneme sonrası `stable`.

## Mağaza görselleri
`store-pictures/`: ortam OpenAI ile üretildi, monitördeki ekran gerçek kobiPDF görüntüsüdür.
1. `scripts/snap/store-scenes.py` sahneleri üretir (OpenAI anahtarını sorar, kaydetmez; ücretlidir).
2. `scripts/snap/store-compose.py` `screenshots/` içindeki gerçek ekranları ve başlıkları yerleştirir (Pillow, numpy).
