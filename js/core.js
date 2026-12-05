(() => {
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const DIRS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
const dirName = d => d == null ? '—' : DIRS[Math.round(((d % 360) + 360) % 360 / 45) % 8];
const angDiff = (a, b) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };
const toast = msg => { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); };

/* ================= IndexedDB ================= */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('egi-dashboard', 1);
      r.onupgradeneeded = () => { const d = r.result; for (const s of ['kv', 'spots', 'egis', 'sessions', 'catches']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: s === 'kv' ? 'k' : 'id' }); };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) { return new Promise((res, rej) => { const t = this.db.transaction(store, mode); const s = t.objectStore(store); const out = fn(s); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); },
  all(store) { return this.tx(store, 'readonly', s => s.getAll()); },
  put(store, v) { return this.tx(store, 'readwrite', s => s.put(v)); },
  del(store, id) { return this.tx(store, 'readwrite', s => s.delete(id)); },
  clear(store) { return this.tx(store, 'readwrite', s => s.clear()); },
  async get(k) { const r = await this.tx('kv', 'readonly', s => s.get(k)); return r ? r.v : undefined; },
  set(k, v) { return this.put('kv', { k, v }); }
};

/* ================= State ================= */
const S = { spots: [], egis: [], sessions: [], catches: [], fc: null, view: 'tonight', sel: null, opts: {} };

async function load() {
  await DB.open();
  S.spots = await DB.all('spots');
  S.egis = await DB.all('egis');
  if (!(await DB.get('seeded'))) {
    for (const s of EGI_DEFAULTS.spots) await DB.put('spots', { ...s, enabled: true });
    for (const e of EGI_DEFAULTS.egis) await DB.put('egis', e);
    await DB.set('seeded', 1);
    S.spots = await DB.all('spots'); S.egis = await DB.all('egis');
  }
  // 資料版本升級：修正預設釣場座標、加入野場與自動攻略區；使用者自己調整過的攻略區保留
  const ver = (await DB.get('dataVer')) || 1;
  if (ver < EGI_DEFAULTS.version) {
    for (const d of EGI_DEFAULTS.spots) {
      const o = S.spots.find(s => s.id === d.id);
      if (!o) { await DB.put('spots', { ...d, enabled: true }); continue; }
      const keepPlan = o.plan && o.plan.confirmed;
      Object.assign(o, { name: d.name, area: d.area, type: d.type, wild: d.wild, note: d.note, cwa: d.cwa || o.cwa });
      if (!keepPlan) Object.assign(o, { lat: d.lat, lon: d.lon, facing: d.facing, plan: d.plan });
      await DB.put('spots', o);
    }
    await DB.set('dataVer', EGI_DEFAULTS.version);
    S.spots = await DB.all('spots');
  }
  const ord = EGI_DEFAULTS.spots.map(s => s.id);
  S.spots.sort((a, b) => (ord.indexOf(a.id) + 1 || 999) - (ord.indexOf(b.id) + 1 || 999));
  S.sessions = await DB.all('sessions');
  S.catches = await DB.all('catches');
  S.opts = Object.assign({ date: ymd(new Date()), start: 17, hours: 10, area: '全部', cwaKey: '' }, await DB.get('opts') || {});
  if (S.opts.date < ymd(new Date())) S.opts.date = ymd(new Date());
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
}
const saveOpts = () => DB.set('opts', S.opts);

/* ================= Data fetch ================= */
const addDays = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return ymd(d); };
async function fetchJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }

async function fetchForecast(force) {
  const date = S.opts.date, key = 'fc:' + date;
  const cached = await DB.get(key);
  if (!force && cached && Date.now() - cached.at < 3 * 3600e3 && cached.n === sig()) { S.fc = cached; return 'cache'; }
  const spots = S.spots.filter(s => s.enabled);
  const lat = spots.map(s => s.lat).join(','), lon = spots.map(s => s.lon).join(',');
  const range = `&timezone=Asia%2FTaipei&start_date=${date}&end_date=${addDays(date, 1)}`;
  try {
    const [w, m] = await Promise.all([
      fetchJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m,precipitation_probability,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover&wind_speed_unit=ms${range}`),
      fetchJSON(`https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lon}&hourly=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_period,swell_wave_direction,wind_wave_height,sea_surface_temperature,sea_level_height_msl${range}`)
    ]);
    const W = Array.isArray(w) ? w : [w], M = Array.isArray(m) ? m : [m];
    const by = {};
    spots.forEach((s, i) => { by[s.id] = { w: W[i].hourly, m: M[i].hourly }; });
    let cwa = null;
    if (S.opts.cwaKey) { try { cwa = await fetchCwaTide(date); } catch (e) { cwa = { error: String(e.message || e) }; } }
    S.fc = { at: Date.now(), date, by, cwa, n: sig() };
    await DB.set(key, S.fc);
    return 'net';
  } catch (e) {
    if (cached) { S.fc = cached; return 'stale'; }
    throw e;
  }
}

// 氣象署 F-A0021-001（一個月潮汐預報）。回傳 { 地點名稱: [ {t, type:'H'|'L', h} ] }。
async function fetchCwaTide(date) {
  const url = `https://opendata.cwa.gov.tw/api/v1/rest/datastore/F-A0021-001?Authorization=${encodeURIComponent(S.opts.cwaKey)}&format=JSON&timeFrom=${date}T00:00:00&timeTo=${addDays(date, 2)}T00:00:00`;
  let j;
  try { j = await fetchJSON(url); } catch (e) { throw new Error('無法連線氣象署（可能被瀏覽器跨網域限制或金鑰錯誤）'); }
  const out = {};
  const walk = (o, loc) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(x => walk(x, loc)); return; }
    const name = o.LocationName || (o.Location && o.Location.LocationName) || loc;
    if (o.DateTime && o.Tide) {
      const type = /滿|High/i.test(o.Tide) ? 'H' : 'L';
      let h = null; const th = o.TideHeights || {};
      for (const k of ['AboveLocalMSL', 'AboveTWVD', 'AboveChartDatum']) if (th[k] != null) { h = +th[k]; break; }
      (out[name] = out[name] || []).push({ t: new Date(o.DateTime).getTime(), type, h });
      return;
    }
    for (const k in o) walk(o[k], name);
  };
  walk(j, '');
  if (!Object.keys(out).length) throw new Error('氣象署回傳格式無法解析');
  return out;
}

/* ================= Derived conditions ================= */
function hoursOf(fcSpot) { return fcSpot.w.time.map(t => new Date(t).getTime()); }
function winStart() { return new Date(`${S.opts.start < 12 ? addDays(S.opts.date, 1) : S.opts.date}T${pad(S.opts.start)}:00`).getTime(); }
const sig = () => S.spots.filter(s => s.enabled).map(s => s.id + s.lat + s.lon).join('|');
function windowIdx(fcSpot) {
  const st = winStart(), en = st + S.opts.hours * 3600e3;
  return hoursOf(fcSpot).map((t, i) => [t, i]).filter(([t]) => t >= st && t <= en).map(([, i]) => i);
}
function tideExtremes(spot) {
  const fc = S.fc.by[spot.id]; if (!fc) return { src: 'none', ex: [] };
  if (S.fc.cwa && !S.fc.cwa.error && spot.cwa) {
    const name = Object.keys(S.fc.cwa).find(n => n.includes(spot.cwa));
    if (name) return { src: 'cwa', name, ex: S.fc.cwa[name].sort((a, b) => a.t - b.t) };
  }
  const sl = fc.m.sea_level_height_msl || [], ts = hoursOf(fc), ex = [];
  for (let i = 1; i < sl.length - 1; i++) {
    if (sl[i] == null || sl[i - 1] == null || sl[i + 1] == null) continue;
    if (sl[i] >= sl[i - 1] && sl[i] > sl[i + 1]) ex.push({ t: ts[i], type: 'H', h: Math.round(sl[i] * 100) });
    if (sl[i] <= sl[i - 1] && sl[i] < sl[i + 1]) ex.push({ t: ts[i], type: 'L', h: Math.round(sl[i] * 100) });
  }
  return { src: 'model', ex };
}
function tideAt(ex, t) {
  for (let i = 0; i < ex.length - 1; i++) {
    const a = ex[i], b = ex[i + 1];
    if (t >= a.t && t <= b.t) {
      const f = (t - a.t) / (b.t - a.t);
      const h = a.h != null && b.h != null ? a.h + (b.h - a.h) * (1 - Math.cos(Math.PI * f)) / 2 : null;
      const rising = b.type === 'H';
      const nearA = (t - a.t) < 40 * 60e3, nearB = (b.t - t) < 40 * 60e3;
      let phase = nearA || nearB ? (nearA ? (a.type === 'H' ? '滿潮平潮' : '乾潮平潮') : (b.type === 'H' ? '滿潮平潮' : '乾潮平潮')) : (rising ? '漲潮' : '退潮') + (f < .34 ? '初段' : f < .67 ? '中段' : '後段');
      return { h, phase, range: a.h != null && b.h != null ? Math.abs(b.h - a.h) : null };
    }
  }
  return { h: null, phase: '—', range: null };
}
function moonInfo(spot, t) {
  const d = new Date(t), il = SunCalc.getMoonIllumination(d), pos = SunCalc.getMoonPosition(d, spot.lat, spot.lon);
  return { illum: il.fraction, up: pos.altitude > 0 };
}
function summarize(spot) {
  const fc = S.fc && S.fc.by[spot.id]; if (!fc) return null;
  const idx = windowIdx(fc); if (!idx.length) return null;
  const g = (o, k) => idx.map(i => o[k] ? o[k][i] : null).filter(v => v != null);
  const max = a => a.length ? Math.max(...a) : null, avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const hs = max(g(fc.m, 'wave_height')), tp = max(g(fc.m, 'wave_period')), wdir = avg(g(fc.m, 'wave_direction'));
  const swT = max(g(fc.m, 'swell_wave_period'));
  const ws = avg(g(fc.w, 'wind_speed_10m')), gust = max(g(fc.w, 'wind_gusts_10m')), wd = avg(g(fc.w, 'wind_direction_10m'));
  const exposure = wdir == null ? 1 : Math.max(0, Math.cos(angDiff(wdir, spot.facing) * Math.PI / 180));
  const effHs = hs == null ? null : hs * (0.25 + 0.75 * exposure) * (spot.type === '漁港' ? 0.85 : 1);
  const onshore = wd == null ? 0 : Math.max(0, Math.cos(angDiff(wd, spot.facing) * Math.PI / 180));
  const tide = tideExtremes(spot);
  const ts = idx.map(i => hoursOf(fc)[i]);
  const tl = ts.map(t => tideAt(tide.ex, t).h).filter(v => v != null);
  const tideRange = tl.length ? Math.max(...tl) - Math.min(...tl) : null;
  const moons = ts.map(t => moonInfo(spot, t));
  const moonLight = avg(moons.map(m => m.up ? m.illum : 0));
  return { hs, tp: Math.max(tp || 0, swT || 0), wdir, ws, gust, wd, exposure, effHs, onshore, tide, tideRange, moonLight, illum: moons[0].illum,
    sst: avg(g(fc.m, 'sea_surface_temperature')), pop: max(g(fc.w, 'precipitation_probability')), temp: [Math.min(...g(fc.w, 'temperature_2m')), Math.max(...g(fc.w, 'temperature_2m'))] };
}

/* ================= Scoring（規則版 v1 + 個人修正） ================= */
function personal(spotId) {
  const ss = S.sessions.filter(s => s.spotId === spotId && s.end);
  const hrs = ss.reduce((a, s) => a + (s.end - s.start) / 3600e3, 0);
  const n = S.catches.filter(c => ss.some(s => s.id === c.sessionId) && /軟絲|花枝|透抽|小管/.test(c.species)).length;
  return { sessions: ss.length, hrs, n, cpue: hrs >= 1 ? n / hrs : null };
}
function allCpue() {
  const ss = S.sessions.filter(s => s.end), hrs = ss.reduce((a, s) => a + (s.end - s.start) / 3600e3, 0);
  return hrs >= 1 ? S.catches.length / hrs : null;
}
function score(spot) {
  const c = summarize(spot); if (!c) return null;
  const reasons = [];
  let gate = false;
  if (c.effHs != null && c.effHs > spot.maxHs) { gate = true; reasons.push(`近岸浪推估 ${c.effHs.toFixed(1)} m 超過上限 ${spot.maxHs} m`); }
  if (c.gust != null && c.gust > spot.maxGust) { gate = true; reasons.push(`陣風 ${c.gust.toFixed(0)} m/s 超過上限 ${spot.maxGust} m/s`); }
  if (c.tp >= 10 && c.exposure > 0.5 && c.hs > 0.8) { gate = true; reasons.push(`長週期湧浪 ${c.tp.toFixed(0)} 秒正對釣場`); }
  const r = Math.max(c.effHs / spot.maxHs || 0, c.gust / spot.maxGust || 0);
  const safety = Math.max(0, Math.round(30 * (1 - 0.75 * Math.min(1, r))));
  const sea = Math.round(25 * (1 - 0.5 * Math.min(1, (c.ws * (0.4 + 0.6 * c.onshore)) / 8) - 0.5 * Math.min(1, (c.effHs || 0) / 1.5)));
  const month = +S.opts.date.slice(5, 7);
  const season = [0, .5, .5, .7, .9, 1, 1, .9, .9, 1, .9, .7, .55][month];
  const flow = c.tideRange == null ? .5 : Math.min(1, c.tideRange / 120);
  const dark = 1 - Math.min(1, c.moonLight || 0) * .6;
  const sst = c.sst == null ? .7 : c.sst >= 22 ? 1 : c.sst >= 19 ? .7 : .4;
  let pot = 25 * (0.35 * season + 0.25 * flow + 0.2 * dark + 0.2 * sst);
  const p = personal(spot.id), base = allCpue();
  if (p.cpue != null && base) { const k = 5, ratio = p.cpue / base; const adj = (p.sessions * Math.min(2, ratio) + k * 1) / (p.sessions + k); pot = Math.min(25, pot * adj); }
  const ops = Math.round(15 * (1 - 0.6 * Math.min(1, (c.gust || 0) / 12) - (spot.type === '磯場' ? 0.1 : 0)));
  const traffic = spot.access || 3;
  const total = gate ? 0 : safety + sea + Math.round(pot) + ops + traffic;
  return { c, gate, reasons, parts: [safety, sea, Math.round(pot), ops, traffic], total, p };
}
const PARTS = [['安全', 30], ['海況', 25], ['中魚', 25], ['操作', 15], ['交通', 5]];

/* ================= Export / Import ================= */
async function exportData(kind) {
  const stamp = ymd(new Date());
  let file;
  if (kind === 'json') {
    const data = { app: 'egi-dashboard', v: 1, at: new Date().toISOString(), spots: S.spots, egis: S.egis, sessions: S.sessions, catches: S.catches };
    file = new File([JSON.stringify(data, null, 1)], `木蝦紀錄備份-${stamp}.json`, { type: 'application/json' });
  } else {
    const head = ['日期', '時間', '釣場', '魚種', '重量g', '木蝦', '顏色', '跳法', '水層', '攻略區', '潮汐', '浪m', '風ms', '月光%'];
    const rows = S.catches.map(c => { const s = S.sessions.find(x => x.id === c.sessionId) || {}, sp = S.spots.find(x => x.id === s.spotId) || {}, e = S.egis.find(x => x.id === c.egiId) || {}, d = new Date(c.t);
      return [ymd(d), hm(d), sp.name, c.species, c.weight, e.size ? e.size + '號' + e.type : '', c.color, c.tech, c.layer, c.zone, c.tide, s.snap?.hs, s.snap?.ws, s.snap?.moon]; });
    const csv = '﻿' + [head, ...rows].map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    file = new File([csv], `木蝦釣獲-${stamp}.csv`, { type: 'text/csv' });
  }
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: file.name }); await DB.set('lastBackup', Date.now()); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
  await DB.set('lastBackup', Date.now());
}
async function importData(f) {
  const d = JSON.parse(await f.text());
  if (d.app !== 'egi-dashboard') throw new Error('不是本系統的備份檔');
  for (const st of ['spots', 'egis', 'sessions', 'catches']) { await DB.clear(st); for (const x of d[st] || []) await DB.put(st, x); }
  S.spots = d.spots || []; S.egis = d.egis || []; S.sessions = d.sessions || []; S.catches = d.catches || [];
}


window.Core = { winStart, sig, $, esc, pad, ymd, hm, uid, dirName, toast, DB, S, load, saveOpts, addDays, fetchForecast, hoursOf, windowIdx, tideExtremes, tideAt, moonInfo, summarize, personal, score, PARTS, exportData, importData };
})();
