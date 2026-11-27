// Kanal Bekçisi
// GitHub Actions'ta yaklaşık 10 dakikada bir çalışır; kanallarında bir şey olursa
// ntfy uygulaması üzerinden telefonuna bildirim yollar. Panel kapalıyken de çalışır.
//
// Depo ayarlarında (Settings → Secrets and variables → Actions → New repository secret)
// şu üç gizli değer olmalı:
//   YT_API_KEY  YouTube Data API v3 anahtarı (panelde kullandığınla aynı)
//   NTFY_KONU   ntfy uygulamasında abone olduğun konu adı
//   KANALLAR    izlenecek kanallar, virgülle ayrılmış: @kanal1,@kanal2
//
// Günlük kota: her tur ~6 birim, günde ~144 tur → ~900 birim (10.000 sınırının çok altında).
// Not: Bu depo herkese açık olduğu için iş kayıtları da açıktır; bu betik kayda kanal adı,
// anahtar ya da konu adı yazmaz, sadece sayılar yazar.

import { mkdir, readFile, writeFile } from 'node:fs/promises';

const API = process.env.KOKPIT_API_BASE || 'https://www.googleapis.com/youtube/v3/';
const NTFY = process.env.KOKPIT_NTFY_URL || 'https://ntfy.sh/';
const N_VIDS = 6;
const STATE_DIR = '.kokpit-durum';
const STATE_FILE = `${STATE_DIR}/durum.json`;
const MILESTONES = [100, 250, 500, 1e3, 2500, 5e3, 1e4, 25e3, 5e4, 1e5, 25e4, 5e5, 1e6, 25e5, 5e6, 1e7, 25e6, 5e7, 1e8];

const KEY = (process.env.YT_API_KEY || '').trim();
const TOPIC = (process.env.NTFY_KONU || '').trim();
const INPUTS = (process.env.KANALLAR || '').split(/[\n,;]+/).map(s => s.trim()).filter(Boolean).slice(0, 10);
const MANUAL = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';
const [OWNER, REPO] = (process.env.GITHUB_REPOSITORY || '/').split('/');
const PANEL = OWNER && REPO ? `https://${OWNER.toLowerCase()}.github.io/${REPO}/kanal-kokpiti/` : undefined;

const nf = new Intl.NumberFormat('tr-TR');
const fmt = n => nf.format(n);
const short = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const crossed = (a, b) => { let hit = 0; for (const m of MILESTONES) if (a < m && b >= m) hit = m; return hit; };

const ERR = {
  key: 'YouTube API anahtarı geçersiz. Depo ayarlarındaki YT_API_KEY değerini kontrol et.',
  disabled: 'Google Cloud projesinde YouTube Data API v3 kapalı. Konsoldan etkinleştir.',
  blocked: 'API anahtarı GitHub sunucularından kullanılmaya izin vermiyor. Konsolda anahtarın “Uygulama kısıtlamaları” ayarını “Yok” yap.',
};

class YtError extends Error { constructor(code, msg) { super(msg || code); this.code = code; } }

async function yt(path, params) {
  const q = new URLSearchParams(params);
  q.set('key', KEY);
  let r;
  try { r = await fetch(API + path + '?' + q); } catch { throw new YtError('network'); }
  let j = null;
  try { j = await r.json(); } catch {}
  if (!r.ok || j?.error) {
    const er = j?.error || {};
    const reasons = [...(er.errors || []).map(x => x.reason), ...(er.details || []).map(x => x.reason), er.status].join(' ').toLowerCase();
    const m = String(er.message || '').toLowerCase();
    let code = 'other';
    if (reasons.includes('quota') || reasons.includes('ratelimit') || reasons.includes('dailylimit')) code = 'quota';
    else if (reasons.includes('keyinvalid') || reasons.includes('api_key_invalid') || m.includes('api key not valid')) code = 'key';
    else if (reasons.includes('accessnotconfigured') || reasons.includes('service_disabled') || m.includes('has not been used')) code = 'disabled';
    else if (reasons.includes('blocked') || reasons.includes('referer') || reasons.includes('referrer')) code = 'blocked';
    else if (reasons.includes('notfound') || r.status === 404) code = 'notfound';
    throw new YtError(code, er.message);
  }
  return j || {};
}

async function ntfy(msg) {
  const r = await fetch(NTFY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: TOPIC, ...msg }) });
  if (!r.ok) throw new Error('ntfy ' + r.status);
}

function parseChannel(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  try { s = decodeURIComponent(s); } catch {}
  let m = s.match(/(UC[\w-]{22})/); if (m) return { id: m[1] };
  m = s.match(/\/user\/([^\/?#\s]+)/); if (m) return { username: m[1] };
  m = s.match(/@([^\/?#\s]+)/); if (m) return { handle: '@' + m[1] };
  m = s.match(/\/c\/([^\/?#\s]+)/); if (m) return { handle: '@' + m[1] };
  if (!/[\s\/]/.test(s)) return { handle: '@' + s };
  return null;
}

async function loadState() { try { return JSON.parse(await readFile(STATE_FILE, 'utf8')); } catch { return {}; } }
async function saveState(st) { await mkdir(STATE_DIR, { recursive: true }); await writeFile(STATE_FILE, JSON.stringify(st)); }

function mapComment(it) {
  const top = it.snippet?.topLevelComment || {}, sn = top.snippet || {};
  return { id: top.id || it.id, author: sn.authorDisplayName || 'Biri', text: sn.textOriginal || sn.textDisplay || '' };
}

async function main() {
  if (!KEY || !TOPIC || !INPUTS.length) {
    const missing = [!KEY && 'YT_API_KEY', !TOPIC && 'NTFY_KONU', !INPUTS.length && 'KANALLAR'].filter(Boolean).join(', ');
    console.log(`Ayar eksik: ${missing}. Depo ayarlarında Settings → Secrets and variables → Actions bölümünden ekle.`);
    process.exit(MANUAL ? 1 : 0);
  }

  const state = await loadState();
  state.ids ||= {};
  state.ch ||= {};
  state.noComments ||= {};

  // Kanal adlarını kimliğe çevir (bir kez yapılır, sonra hatırlanır)
  let unresolved = 0;
  for (const input of INPUTS) {
    if (state.ids[input]) continue;
    const p = parseChannel(input);
    if (!p) { unresolved++; continue; }
    if (p.id) { state.ids[input] = p.id; continue; }
    const j = await yt('channels', p.username ? { part: 'id', forUsername: p.username } : { part: 'id', forHandle: p.handle });
    const id = j.items?.[0]?.id;
    if (id) state.ids[input] = id; else unresolved++;
  }
  const ids = [...new Set(INPUTS.map(i => state.ids[i]).filter(Boolean))];
  if (unresolved) console.log(`Bulunamayan kanal sayısı: ${unresolved} (KANALLAR değerini kontrol et).`);
  if (!ids.length) {
    if (MANUAL) await ntfy({ title: 'Kanal Bekçisi', message: 'KANALLAR değerindeki kanalların hiçbiri bulunamadı. @kanaladi biçiminde, virgülle ayırarak yaz.', tags: ['warning'] });
    await saveState(state);
    process.exit(MANUAL ? 1 : 0);
  }

  const cj = await yt('channels', { part: 'snippet,statistics,contentDetails', id: ids.join(',') });
  const chans = cj.items || [];

  const plIds = {};
  for (const c of chans) {
    const up = c.contentDetails?.relatedPlaylists?.uploads;
    if (!up) { plIds[c.id] = []; continue; }
    try {
      const pl = await yt('playlistItems', { part: 'contentDetails', playlistId: up, maxResults: String(N_VIDS) });
      plIds[c.id] = (pl.items || []).map(x => x.contentDetails?.videoId).filter(Boolean);
    } catch (e) { if (e.code === 'notfound') plIds[c.id] = []; else throw e; }
  }

  const allVids = [...new Set(Object.values(plIds).flat())];
  const vmap = {};
  if (allVids.length) {
    const vj = await yt('videos', { part: 'snippet,statistics,liveStreamingDetails', id: allVids.join(',') });
    for (const v of vj.items || []) vmap[v.id] = v;
  }

  const cmap = {};
  for (const c of chans) {
    if (state.noComments[c.id]) continue;
    try {
      const t = await yt('commentThreads', { part: 'snippet', allThreadsRelatedToChannelId: c.id, maxResults: '10', order: 'time', textFormat: 'plainText' });
      cmap[c.id] = (t.items || []).map(mapComment);
    } catch (e) {
      if (['quota', 'key', 'disabled', 'blocked', 'network'].includes(e.code)) throw e;
      state.noComments[c.id] = true;
    }
  }

  let sent = 0, events = 0;
  const summary = [];
  for (const c of chans) {
    const title = c.snippet?.title || 'Kanal';
    const hidden = !!c.statistics?.hiddenSubscriberCount;
    const subs = +c.statistics?.subscriberCount || 0;
    const vids = (plIds[c.id] || []).map(id => vmap[id]).filter(Boolean);
    const comments = cmap[c.id];
    const prev = state.ch[c.id];
    const lines = [], tags = new Set();
    let priority = 3, click = PANEL;

    summary.push(`${title}: ${hidden ? 'abone sayısı gizli' : fmt(subs) + ' abone'}`);

    if (prev) {
      if (!hidden && prev.subs != null && subs !== prev.subs) {
        lines.push(`Abone: ${fmt(prev.subs)} → ${fmt(subs)}`);
        tags.add(subs > prev.subs ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend');
      }
      for (const v of vids) {
        const sn = v.snippet || {};
        const views = +v.statistics?.viewCount || 0;
        const live = sn.liveBroadcastContent || 'none';
        const pv = prev.vids?.[v.id];
        const url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(v.id);
        const isNew = !pv && !(prev.known || []).includes(v.id) && Date.parse(sn.publishedAt) > Date.now() - 48 * 3600e3;
        if (live === 'live' && pv?.live !== 'live') {
          const cv = v.liveStreamingDetails?.concurrentViewers;
          lines.unshift(`CANLI yayın başladı: “${short(sn.title, 80)}”${cv != null ? ` · ${fmt(+cv)} izleyici` : ''}`);
          tags.add('red_circle'); priority = 4; click = url;
        } else if (isNew && live === 'upcoming') {
          lines.push(`Planlı yayın eklendi: “${short(sn.title, 80)}”`); tags.add('calendar');
        } else if (isNew && live === 'none') {
          lines.push(`Yeni video yayında: “${short(sn.title, 80)}”`); tags.add('tv');
          if (priority < 4) click = url;
        }
        if (pv?.live === 'live' && live !== 'live') lines.push(`Canlı yayın bitti: “${short(sn.title, 80)}”`);
        if (pv) {
          const m = crossed(pv.views, views);
          if (m) { lines.push(`“${short(sn.title, 60)}” ${fmt(m)} izlenmeyi geçti`); tags.add('tada'); }
        }
      }
      if (comments && prev.comments) {
        const fresh = comments.filter(x => !prev.comments.includes(x.id));
        fresh.slice(0, 3).forEach(x => lines.push(`Yorum · ${short(x.author, 30)}: ${short(x.text, 120)}`));
        if (fresh.length > 3) lines.push(`+${fresh.length - 3} yorum daha`);
        if (fresh.length) tags.add('speech_balloon');
      }
    }

    state.ch[c.id] = {
      subs: hidden ? null : subs,
      vids: Object.fromEntries(vids.map(v => [v.id, { views: +v.statistics?.viewCount || 0, live: v.snippet?.liveBroadcastContent || 'none' }])),
      known: [...new Set([...(prev?.known || []), ...vids.map(v => v.id)])].slice(-80),
      comments: comments ? [...new Set([...comments.map(x => x.id), ...(prev?.comments || [])])].slice(0, 150) : (prev?.comments || null),
    };

    if (lines.length) {
      events += lines.length;
      await ntfy({ title, message: lines.join('\n'), tags: [...tags].slice(0, 3), priority, click });
      sent++;
    }
  }

  if (MANUAL) {
    await ntfy({
      title: 'Kanal Bekçisi çalışıyor',
      message: `İzlenen kanallar:\n${summary.join('\n')}\n\nYeni video, canlı yayın, yorum, abone değişimi ve izlenme eşiklerinde buraya haber vereceğim.`,
      tags: ['white_check_mark'], click: PANEL,
    });
  }

  state.lastErr = '';
  state.lastRun = Date.now();
  await saveState(state);
  console.log(`Tamam: ${chans.length} kanal kontrol edildi, ${events} olay, ${sent} bildirim gönderildi.`);
}

main().catch(async e => {
  const code = e.code || 'other';
  console.log(`Hata: ${code}${code === 'other' ? ' (' + short(e.message, 160) + ')' : ''}`);
  const st = await loadState();
  if (ERR[code] && (st.lastErr !== code || MANUAL)) {
    try { await ntfy({ title: 'Kanal Bekçisi: sorun var', message: ERR[code], tags: ['warning'] }); } catch {}
  }
  if (ERR[code]) { st.lastErr = code; await saveState(st); }
  process.exit(MANUAL ? 1 : 0);
});
