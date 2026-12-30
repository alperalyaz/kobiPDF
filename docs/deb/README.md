# kobiPDF - Ubuntu .deb paketi

Snap mağazası onayı beklenirken `hidroteknik.si` üzerinden doğrudan indirilen paket. Dal: `bekleyen/ubuntu-deb`.

- Yerelde derleme: `npm run dist:deb` → `release/deb/kobipdf_X.Y.Z_amd64.deb` (ayarlar `electron-builder.deb.yml`).
- `Ubuntu deb` iş akışı her push'ta paketi derler, Ubuntu 24.04'e kurar ve dener. Yayınlamaz.
- **Yayın (yalnız kullanıcı "deploy" derse):** `ubuntu-vX.Y.Z` etiketi itilir. Aynı iş akışı denenen paketi GitHub
  Release'e `kobiPDF-Ubuntu.deb` adıyla koyar. Sitedeki düğme sabit adrese gider:
  `https://github.com/alperalyaz/kobiPDF/releases/latest/download/kobiPDF-Ubuntu.deb`
- Bu dosya her yeni "latest" Release'te bulunmalı, yoksa sitedeki düğme 404 verir.
- Program internete bağlanmadığı için paket kendini güncellemez; yeni sürüm siteden indirilip üstüne kurulur.
