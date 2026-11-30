# Kanal Kokpiti

İki YouTube kanalını tek ekranda yan yana izleyen panel ve panel kapalıyken bile telefona bildirim yollayan arka plan bekçisi.

- **Panel:** https://burak1119.github.io/mac-simulatoru/kanal-kokpiti/
- **Bekçi:** `kanal-kokpiti/bekci.gs` (Google Apps Script'te çalışır)

## 1. YouTube API anahtarı (bir kez)

1. https://console.cloud.google.com/projectcreate adresinden yeni bir proje oluştur.
2. https://console.cloud.google.com/apis/library/youtube.googleapis.com sayfasında **Etkinleştir**'e bas.
3. **API'ler ve Hizmetler → Kimlik bilgileri → Kimlik bilgisi oluştur → API anahtarı**.
4. Anahtarı düzenle: **API kısıtlamaları** → yalnızca *YouTube Data API v3*. **Uygulama kısıtlamaları** → *Yok* (bekçi Google sunucularından çalıştığı için web sitesi kısıtlaması koyma).

Kart bilgisi gerekmez. Günlük ücretsiz kota 10.000 birim; bekçi 5 dakikada bir çalışırsa günde ~1.700, panel açıkken dakikada ~5 birim harcar.

## 2. Panel

Paneli aç → **Ayarlar** → anahtarı ve iki kanalı (@kanaladi ya da link) gir. Anahtar sadece o tarayıcıda saklanır.
Telefonda: Safari/Chrome menüsünden **Ana Ekrana Ekle** dersen uygulama gibi açılır.

## 3. Bekçi (telefona bildirim)

İlk sürüm GitHub Actions'ta çalışıyordu ama GitHub bu depoda 10 dakikalık zamanlamayı 5–9 saate kadar geciktirdi.
Bu yüzden bekçi Google Apps Script'e taşındı; orada 5 dakikada bir şaşmadan çalışır ve ücretsizdir.

1. Telefona **ntfy** uygulamasını kur (App Store / Google Play, ücretsiz) → **+** → kendi konu adını yaz → abone ol.
   Tahmin edilemeyecek bir ad seç; konuyu bilen herkes bildirimleri görebilir.
2. https://script.google.com → **Yeni proje**. İçindeki kodu sil, `bekci.gs` dosyasının tamamını yapıştır.
3. En üstteki `AYARLAR` bölümünü doldur (API anahtarı, ntfy konu adı, kanallar) ve kaydet.
4. Fonksiyon listesinden **kur**'u seç → **Çalıştır**. İzin penceresinde: hesabını seç → **Gelişmiş** → **(güvenli değil) sayfasına git** → **İzin ver**.
5. Telefona "Kanal Bekçisi çalışıyor" bildirimi gelir.

Haber verdiği şeyler: yeni video, canlı yayın başlangıcı/bitişi, planlı yayın, yeni yorum, abone değişimi, videoların izlenme eşikleri (1.000, 10.000 …).
Durdurmak için **durdur**'u çalıştır; kanalları değiştirdikten sonra **kur**'u yeniden çalıştır.
