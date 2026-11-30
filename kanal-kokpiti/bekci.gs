/**
 * KANAL BEKÇİSİ (Google Apps Script)
 * Kanallarına birkaç dakikada bir bakar. Yeni video, canlı yayın, yorum, abone değişimi
 * ve izlenme eşiklerinde ntfy uygulamasıyla telefonuna bildirim yollar.
 * Kanal Kokpiti paneli kapalıyken de çalışır.
 *
 * KURULUM
 * 1. Aşağıdaki AYARLAR bölümünü doldur ve kaydet (Ctrl+S).
 * 2. Üstteki fonksiyon listesinden "kur"u seç, Çalıştır'a bas.
 * 3. İzin penceresinde hesabını seç → "Gelişmiş" → "... (güvenli değil) sayfasına git" → "İzin ver".
 *    Bu senin kendi betiğin; Google sadece "doğrulanmamış uygulama" diye uyarıyor.
 * 4. Telefonuna "Kanal Bekçisi çalışıyor" bildirimi gelir. Bitti.
 *
 * Durdurmak için "durdur"u çalıştır. Kanalları değiştirirsen "kur"u yeniden çalıştır.
 */

const AYARLAR = {
  YT_API_KEY: 'BURAYA_API_ANAHTARINI_YAPISTIR',
  NTFY_KONU: 'BURAYA_NTFY_KONU_ADINI_YAZ',
  KANALLAR: ['@birincikanal', '@ikincikanal'],
  KAC_DAKIKADA_BIR: 5, // 1, 5, 10, 15 ya da 30
  PANEL: 'https://burak1119.github.io/mac-simulatoru/kanal-kokpiti/'
};

/* ---------------- çalıştırılacak fonksiyonlar ---------------- */

function kur() {
  dogrula_();
  durdur();
  sifirla();
  const dk = [1, 5, 10, 15, 30].indexOf(AYARLAR.KAC_DAKIKADA_BIR) >= 0 ? AYARLAR.KAC_DAKIKADA_BIR : 5;
  ScriptApp.newTrigger('kontrolEt').timeBased().everyMinutes(dk).create();
  calis_(true);
  Logger.log('Kuruldu: kanallar ' + dk + ' dakikada bir kontrol edilecek.');
}

function durdur() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'kontrolEt') ScriptApp.deleteTrigger(t);
  });
}

function kontrolEt() { calis_(false); }

function sifirla() { PropertiesService.getScriptProperties().deleteAllProperties(); }

/* ---------------- iç işler ---------------- */

const N_VIDS = 6;
const ESIKLER = [100, 250, 500, 1e3, 2500, 5e3, 1e4, 25e3, 5e4, 1e5, 25e4, 5e5, 1e6, 25e5, 5e6, 1e7, 25e6, 5e7, 1e8];
const HATA = {
  key: 'YouTube API anahtarı geçersiz. Betikteki YT_API_KEY değerini kontrol et.',
  disabled: 'Google Cloud projesinde YouTube Data API v3 kapalı. Konsoldan etkinleştir.',
  blocked: 'API anahtarı bu betikten kullanılmaya izin vermiyor. Konsolda anahtarın "Uygulama kısıtlamaları" ayarını "Yok" yap.',
  kanalyok: 'KANALLAR listesindeki kanalların hiçbiri bulunamadı. @kanaladi biçiminde yazdığından emin ol.'
};

function anahtar_() { return String(AYARLAR.YT_API_KEY || '').replace(/[\s'"]+/g, ''); }
function konu_() { return String(AYARLAR.NTFY_KONU || '').replace(/[\s'"]+/g, ''); }

function dogrula_() {
  const eksik = [];
  if (!anahtar_() || anahtar_().indexOf('BURAYA') === 0) eksik.push('YT_API_KEY');
  if (!konu_() || konu_().indexOf('BURAYA') === 0) eksik.push('NTFY_KONU');
  if (!AYARLAR.KANALLAR || !AYARLAR.KANALLAR.length) eksik.push('KANALLAR');
  if (eksik.length) throw new Error('AYARLAR bölümünde eksik var: ' + eksik.join(', '));
}

function calis_(test) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    kontrol_(test);
  } catch (e) {
    const kod = e.kod || 'other';
    Logger.log('Hata: ' + kod + ' ' + e.message);
    if (kod === 'key') {
      const k = anahtar_();
      Logger.log('Kullanılan anahtar: ' + k.slice(0, 6) + '…' + k.slice(-4) + ' (' + k.length + ' karakter; doğru anahtar 39 karakter olur)');
    }
    const meta = oku_('meta') || {};
    if (HATA[kod] && (meta.lastErr !== kod || test)) {
      try { ntfy_({ title: 'Kanal Bekçisi: sorun var', message: HATA[kod], tags: ['warning'] }); } catch (x) {}
    }
    if (HATA[kod]) { meta.lastErr = kod; yaz_('meta', meta); }
    if (test) throw new Error(HATA[kod] || e.message);
  } finally {
    lock.releaseLock();
  }
}

function kontrol_(test) {
  dogrula_();
  kuyruguGonder_();
  const ids = oku_('ids') || {};
  const meta = oku_('meta') || {};
  meta.noComments = meta.noComments || {};
  const girdiler = AYARLAR.KANALLAR.map(function (s) { return String(s).trim(); }).filter(Boolean).slice(0, 10);

  // Kanal adlarını kimliğe çevir (bir kez yapılır, sonra hatırlanır)
  let bulunamayan = 0;
  girdiler.forEach(function (input) {
    if (ids[input]) return;
    const p = kanalCoz_(input);
    if (!p) { bulunamayan++; return; }
    if (p.id) { ids[input] = p.id; return; }
    const j = yt_('channels', p.username ? { part: 'id', forUsername: p.username } : { part: 'id', forHandle: p.handle });
    const id = j.items && j.items[0] && j.items[0].id;
    if (id) ids[input] = id; else bulunamayan++;
  });
  yaz_('ids', ids);
  const kanalIds = tekil_(girdiler.map(function (i) { return ids[i]; }).filter(Boolean));
  if (!kanalIds.length) { const err = new Error('kanal yok'); err.kod = 'kanalyok'; throw err; }

  const cj = yt_('channels', { part: 'snippet,statistics,contentDetails', id: kanalIds.join(',') });
  const kanallar = cj.items || [];

  const plIds = {};
  kanallar.forEach(function (c) {
    const up = c.contentDetails && c.contentDetails.relatedPlaylists && c.contentDetails.relatedPlaylists.uploads;
    if (!up) { plIds[c.id] = []; return; }
    try {
      const pl = yt_('playlistItems', { part: 'contentDetails', playlistId: up, maxResults: String(N_VIDS) });
      plIds[c.id] = (pl.items || []).map(function (x) { return x.contentDetails && x.contentDetails.videoId; }).filter(Boolean);
    } catch (e) { if (e.kod === 'notfound') plIds[c.id] = []; else throw e; }
  });

  let tumVideolar = [];
  Object.keys(plIds).forEach(function (k) { tumVideolar = tumVideolar.concat(plIds[k]); });
  tumVideolar = tekil_(tumVideolar);
  const vmap = {};
  if (tumVideolar.length) {
    const vj = yt_('videos', { part: 'snippet,statistics,liveStreamingDetails', id: tumVideolar.join(',') });
    (vj.items || []).forEach(function (v) { vmap[v.id] = v; });
  }

  const cmap = {};
  kanallar.forEach(function (c) {
    if (meta.noComments[c.id]) return;
    try {
      const t = yt_('commentThreads', { part: 'snippet', allThreadsRelatedToChannelId: c.id, maxResults: '10', order: 'time', textFormat: 'plainText' });
      cmap[c.id] = (t.items || []).map(yorum_);
    } catch (e) {
      if (['quota', 'key', 'disabled', 'blocked', 'network'].indexOf(e.kod) >= 0) throw e;
      meta.noComments[c.id] = true;
    }
  });

  const ozet = [];
  let olay = 0;
  kanallar.forEach(function (c) {
    const ad = (c.snippet && c.snippet.title) || 'Kanal';
    const st = c.statistics || {};
    const gizli = !!st.hiddenSubscriberCount;
    const abone = +st.subscriberCount || 0;
    const vids = (plIds[c.id] || []).map(function (id) { return vmap[id]; }).filter(Boolean);
    const yorumlar = cmap[c.id];
    const once = oku_('ch_' + c.id);
    const satirlar = [], etiketler = [];
    let oncelik = 3, tikla = AYARLAR.PANEL;

    ozet.push(ad + ': ' + (gizli ? 'abone sayısı gizli' : sayi_(abone) + ' abone'));

    if (once) {
      if (!gizli && once.subs != null && abone !== once.subs) {
        satirlar.push('Abone: ' + sayi_(once.subs) + ' → ' + sayi_(abone));
        etiketler.push(abone > once.subs ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend');
      }
      vids.forEach(function (v) {
        const sn = v.snippet || {};
        const izlenme = +((v.statistics || {}).viewCount) || 0;
        const canli = sn.liveBroadcastContent || 'none';
        const pv = once.vids ? once.vids[v.id] : null;
        const url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(v.id);
        const yeni = !pv && (once.known || []).indexOf(v.id) < 0 && Date.parse(sn.publishedAt) > Date.now() - 48 * 3600e3;
        if (canli === 'live' && (!pv || pv.live !== 'live')) {
          const izleyici = v.liveStreamingDetails && v.liveStreamingDetails.concurrentViewers;
          satirlar.unshift('CANLI yayın başladı: “' + kisa_(sn.title, 80) + '”' + (izleyici != null ? ' · ' + sayi_(+izleyici) + ' izleyici' : ''));
          etiketler.unshift('red_circle'); oncelik = 4; tikla = url;
        } else if (yeni && canli === 'upcoming') {
          satirlar.push('Planlı yayın eklendi: “' + kisa_(sn.title, 80) + '”'); etiketler.push('calendar');
        } else if (yeni && canli === 'none') {
          satirlar.push('Yeni video yayında: “' + kisa_(sn.title, 80) + '”'); etiketler.push('tv');
          if (oncelik < 4) tikla = url;
        }
        if (pv && pv.live === 'live' && canli !== 'live') satirlar.push('Canlı yayın bitti: “' + kisa_(sn.title, 80) + '”');
        if (pv) {
          const m = esik_(pv.views, izlenme);
          if (m) { satirlar.push('“' + kisa_(sn.title, 60) + '” ' + sayi_(m) + ' izlenmeyi geçti'); etiketler.push('tada'); }
        }
      });
      if (yorumlar && once.comments) {
        const taze = yorumlar.filter(function (x) { return once.comments.indexOf(x.id) < 0; });
        taze.slice(0, 3).forEach(function (x) { satirlar.push('Yorum · ' + kisa_(x.author, 30) + ': ' + kisa_(x.text, 120)); });
        if (taze.length > 3) satirlar.push('+' + (taze.length - 3) + ' yorum daha');
        if (taze.length) etiketler.push('speech_balloon');
      }
    }

    const vidDurum = {};
    vids.forEach(function (v) { vidDurum[v.id] = { views: +((v.statistics || {}).viewCount) || 0, live: (v.snippet && v.snippet.liveBroadcastContent) || 'none' }; });
    yaz_('ch_' + c.id, {
      subs: gizli ? null : abone,
      vids: vidDurum,
      known: tekil_(((once && once.known) || []).concat(vids.map(function (v) { return v.id; }))).slice(-40),
      comments: yorumlar ? tekil_(yorumlar.map(function (x) { return x.id; }).concat((once && once.comments) || [])).slice(0, 50) : ((once && once.comments) || null)
    });

    if (satirlar.length) {
      olay += satirlar.length;
      ntfy_({ title: ad, message: satirlar.join('\n'), tags: tekil_(etiketler).slice(0, 3), priority: oncelik, click: tikla });
    }
  });

  if (test) {
    ntfy_({
      title: 'Kanal Bekçisi çalışıyor',
      message: 'İzlenen kanallar:\n' + ozet.join('\n') +
        (bulunamayan ? '\n\nDikkat: ' + bulunamayan + ' kanal bulunamadı, KANALLAR listesini kontrol et.' : '') +
        '\n\nYeni video, canlı yayın, yorum, abone değişimi ve izlenme eşiklerinde buraya haber vereceğim.',
      tags: ['white_check_mark'], click: AYARLAR.PANEL
    });
  }

  meta.lastErr = '';
  meta.lastRun = Date.now();
  yaz_('meta', meta);
  Logger.log('Tamam: ' + kanallar.length + ' kanal, ' + olay + ' olay' + (bulunamayan ? ', bulunamayan: ' + bulunamayan : ''));
}

/* ---------------- yardımcılar ---------------- */

function yt_(path, params) {
  const q = Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); });
  q.push('key=' + encodeURIComponent(anahtar_()));
  let r;
  try {
    r = UrlFetchApp.fetch('https://www.googleapis.com/youtube/v3/' + path + '?' + q.join('&'), { muteHttpExceptions: true });
  } catch (e) { const err = new Error('ağ hatası'); err.kod = 'network'; throw err; }
  const durum = r.getResponseCode();
  let j = null;
  try { j = JSON.parse(r.getContentText()); } catch (e) {}
  if (durum >= 400 || (j && j.error)) {
    const er = (j && j.error) || {};
    const sebep = [].concat((er.errors || []).map(function (x) { return x.reason; }), (er.details || []).map(function (x) { return x.reason; }), [er.status]).join(' ').toLowerCase();
    const mesaj = String(er.message || '').toLowerCase();
    let kod = 'other';
    if (sebep.indexOf('quota') >= 0 || sebep.indexOf('ratelimit') >= 0 || sebep.indexOf('dailylimit') >= 0) kod = 'quota';
    else if (sebep.indexOf('keyinvalid') >= 0 || sebep.indexOf('api_key_invalid') >= 0 || mesaj.indexOf('api key not valid') >= 0) kod = 'key';
    else if (sebep.indexOf('accessnotconfigured') >= 0 || sebep.indexOf('service_disabled') >= 0 || mesaj.indexOf('has not been used') >= 0) kod = 'disabled';
    else if (sebep.indexOf('blocked') >= 0 || sebep.indexOf('referer') >= 0 || sebep.indexOf('referrer') >= 0) kod = 'blocked';
    else if (sebep.indexOf('notfound') >= 0 || durum === 404) kod = 'notfound';
    const err = new Error(er.message || kod);
    err.kod = kod;
    throw err;
  }
  return j || {};
}

// ntfy meşgulse (429) birkaç kez bekleyip tekrar dener; yine olmazsa bildirimi
// kaybetmez, kuyruğa koyup bir sonraki turda gönderir.
function ntfyGonder_(mesaj) {
  const govde = JSON.stringify(Object.assign({}, mesaj, { topic: konu_() }));
  const beklemeler = [0, 2000, 5000];
  for (let i = 0; i < beklemeler.length; i++) {
    if (beklemeler[i]) Utilities.sleep(beklemeler[i]);
    let kod = -1;
    try { kod = UrlFetchApp.fetch('https://ntfy.sh/', { method: 'post', contentType: 'application/json', payload: govde, muteHttpExceptions: true }).getResponseCode(); } catch (e) {}
    if (kod >= 200 && kod < 300) return true;
    if (kod !== -1 && kod !== 429 && kod < 500) { Logger.log('ntfy hatası: ' + kod); return false; }
  }
  return false;
}
function ntfy_(mesaj) {
  if (ntfyGonder_(mesaj)) return true;
  const kuyruk = oku_('kuyruk') || [];
  kuyruk.push(mesaj);
  yaz_('kuyruk', kuyruk.slice(-15));
  Logger.log('ntfy şu an meşgul; bildirim kuyruğa alındı, sonraki turda gönderilecek.');
  return false;
}
function kuyruguGonder_() {
  const kuyruk = oku_('kuyruk');
  if (!kuyruk || !kuyruk.length) return;
  const kalan = [];
  kuyruk.forEach(function (m) { if (kalan.length || !ntfyGonder_(m)) kalan.push(m); });
  if (kalan.length) yaz_('kuyruk', kalan); else PropertiesService.getScriptProperties().deleteProperty('kuyruk');
  Logger.log('Bekleyen bildirimler: ' + (kuyruk.length - kalan.length) + ' gönderildi, ' + kalan.length + ' kaldı.');
}

function kanalCoz_(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  try { s = decodeURIComponent(s); } catch (e) {}
  let m = s.match(/(UC[\w-]{22})/); if (m) return { id: m[1] };
  m = s.match(/\/user\/([^\/?#\s]+)/); if (m) return { username: m[1] };
  m = s.match(/@([^\/?#\s]+)/); if (m) return { handle: '@' + m[1] };
  m = s.match(/\/c\/([^\/?#\s]+)/); if (m) return { handle: '@' + m[1] };
  if (!/[\s\/]/.test(s)) return { handle: '@' + s };
  return null;
}

function yorum_(it) {
  const top = (it.snippet && it.snippet.topLevelComment) || {};
  const sn = top.snippet || {};
  return { id: top.id || it.id, author: sn.authorDisplayName || 'Biri', text: sn.textOriginal || sn.textDisplay || '' };
}

function oku_(k) {
  const v = PropertiesService.getScriptProperties().getProperty(k);
  if (!v) return null;
  try { return JSON.parse(v); } catch (e) { return null; }
}
function yaz_(k, v) { PropertiesService.getScriptProperties().setProperty(k, JSON.stringify(v)); }
function tekil_(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
function sayi_(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
function kisa_(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
function esik_(a, b) { let hit = 0; ESIKLER.forEach(function (m) { if (a < m && b >= m) hit = m; }); return hit; }
