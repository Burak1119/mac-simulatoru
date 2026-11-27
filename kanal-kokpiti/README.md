# Kanal Kokpiti

İki YouTube kanalını tek ekranda yan yana izleyen panel ve panel kapalıyken bile telefona bildirim yollayan arka plan bekçisi.

- **Panel:** https://burak1119.github.io/mac-simulatoru/kanal-kokpiti/
- **Bekçi:** `.github/workflows/kanal-bekcisi.yml` + `kanal-kokpiti/bekci.mjs`

## 1. YouTube API anahtarı (bir kez)

1. https://console.cloud.google.com/projectcreate adresinden yeni bir proje oluştur.
2. https://console.cloud.google.com/apis/library/youtube.googleapis.com sayfasında **Etkinleştir**'e bas.
3. **API'ler ve Hizmetler → Kimlik bilgileri → Kimlik bilgisi oluştur → API anahtarı**.
4. Anahtarı düzenle: **API kısıtlamaları** → yalnızca *YouTube Data API v3*. **Uygulama kısıtlamaları** → *Yok* (bekçi GitHub sunucularından çalıştığı için web sitesi kısıtlaması koyma).

Kart bilgisi gerekmez. Günlük ücretsiz kota 10.000 birim; bekçi günde ~900, panel açıkken dakikada ~5 birim harcar.

## 2. Panel

Paneli aç → **Ayarlar** → anahtarı ve iki kanalı (@kanaladi ya da link) gir. Anahtar sadece o tarayıcıda saklanır.
Telefonda: Safari/Chrome menüsünden **Ana Ekrana Ekle** dersen uygulama gibi açılır.

## 3. Bekçi (telefona bildirim)

1. Telefona **ntfy** uygulamasını kur (App Store / Google Play, ücretsiz) → **+** → kendi konu adını yaz → abone ol.
2. Bu depoda **Settings → Secrets and variables → Actions → New repository secret** ile üç gizli değer ekle:
   - `YT_API_KEY`: API anahtarı
   - `NTFY_KONU`: ntfy'de abone olduğun konu adı (tahmin edilemeyecek bir ad seç; konuyu bilen herkes bildirimleri görebilir)
   - `KANALLAR`: `@kanal1,@kanal2`
3. **Actions → Kanal Bekçisi → Run workflow** ile bir kez elle çalıştır. Telefona "Kanal Bekçisi çalışıyor" bildirimi gelir.

Sonra her ~10 dakikada bir kendiliğinden çalışır (GitHub bazen 5–15 dk geciktirebilir). Haber verdiği şeyler: yeni video, canlı yayın başlangıcı/bitişi, planlı yayın, yeni yorum, abone değişimi, videoların izlenme eşikleri (1.000, 10.000 …).

Not: GitHub, 60 gün boyunca hiç commit olmayan herkese açık depolarda zamanlanmış görevleri durdurur ve e-posta atar; e-postadaki bağlantıdan tek tıkla yeniden açılır.
