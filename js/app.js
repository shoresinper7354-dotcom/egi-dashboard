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
  if (!force && cached && Date.now() - cached.at < 3 * 3600e3 && cached.n === S.spots.length) { S.fc = cached; return 'cache'; }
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
    S.fc = { at: Date.now(), date, by, cwa, n: S.spots.length };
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
function windowIdx(fcSpot) {
  const st = new Date(`${S.opts.date}T${pad(S.opts.start)}:00`).getTime(), en = st + S.opts.hours * 3600e3;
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

/* ================= Rendering ================= */
const views = ['tonight', 'sea', 'log', 'lib', 'set'];
function show(v) {
  S.view = views.includes(v) ? v : 'tonight';
  document.querySelectorAll('.view').forEach(e => e.classList.toggle('on', e.id === 'v-' + S.view));
  document.querySelectorAll('nav.tab a').forEach(a => a.classList.toggle('on', a.dataset.k === S.view));
  render(); window.scrollTo(0, 0);
}
function render() { ({ tonight: rTonight, sea: rSea, log: rLog, lib: rLib, set: rSet })[S.view](); }

function rTonight() {
  const areas = ['全部', ...new Set(S.spots.map(s => s.area))];
  $('area').innerHTML = areas.map(a => `<option ${a === S.opts.area ? 'selected' : ''}>${esc(a)}</option>`).join('');
  $('date').value = S.opts.date; $('start').value = S.opts.start; $('hours').value = S.opts.hours;
  if (!S.fc) { $('rank').innerHTML = `<div class="card small">尚未取得預報。按「更新」抓取資料。</div>`; $('hero').innerHTML = ''; return; }
  $('fcInfo').textContent = `預報擷取 ${new Date(S.fc.at).toLocaleString('zh-TW', { hour12: false })}${S.fc.cwa ? (S.fc.cwa.error ? '（氣象署潮汐失敗：' + S.fc.cwa.error + '）' : '（潮汐：氣象署）') : '（潮汐：模式推估，建議在設定填氣象署金鑰）'}`;
  const list = S.spots.filter(s => s.enabled && (S.opts.area === '全部' || s.area === S.opts.area)).map(s => ({ s, r: score(s) })).filter(x => x.r).sort((a, b) => b.r.total - a.r.total);
  const ok = list.filter(x => !x.r.gate);
  if (!ok.length) {
    $('hero').innerHTML = `<div class="status bad"><div class="dot">✕</div><div><b>建議取消</b><span class="small">所有釣場都未通過安全門檻。</span></div></div>`;
  } else {
    const b = ok[0], c = b.r.c;
    const level = b.r.total >= 70 ? ['可以出釣', 'ok', '✓'] : b.r.total >= 55 ? ['謹慎出釣', 'warn', '!'] : ['不建議', 'bad', '✕'];
    $('hero').innerHTML = `<div class="status ${level[1]}"><div class="dot">${level[2]}</div><div><b>${level[0]}</b><span class="small">首選 ${esc(b.s.name)}・${b.r.total} 分</span></div></div>
    <div class="card"><div class="lbl">首選釣場</div><div class="big">${esc(b.s.name)}</div>
    <div class="kv"><span>近岸浪（推估）</span><b>${c.effHs?.toFixed(1) ?? '—'} m</b><span>風</span><b>${dirName(c.wd)} ${c.ws?.toFixed(1)} m/s・陣風 ${c.gust?.toFixed(0)}</b><span>潮差（時段內）</span><b>${c.tideRange != null ? Math.round(c.tideRange) + ' cm' : '—'}</b><span>月光</span><b>${Math.round(c.illum * 100)}%${c.moonLight < .05 ? '・幾乎無月' : ''}</b></div>
    <div class="row2"><a class="btn" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.s.lat + ',' + b.s.lon)}">導航</a><button class="btn g" data-sea="${b.s.id}">看海況</button></div></div>`;
  }
  $('rank').innerHTML = list.map(({ s, r }, i) => `<details class="card rk ${r.gate ? 'gated' : ''}"><summary><span class="no">${r.gate ? '✕' : i + 1}</span><span class="nm">${esc(s.name)}<small>${esc(s.area)}・${esc(s.type)}${r.p.sessions ? `・你的紀錄 ${r.p.sessions} 場` : ''}</small></span><b class="sc">${r.gate ? '淘汰' : r.total}</b></summary>
  <div>${r.gate ? `<p class="bad-t">${r.reasons.map(esc).join('；')}</p>` : ''}${PARTS.map(([n, m], k) => `<div class="mrow"><span>${n}</span><div class="meter"><i style="width:${r.parts[k] / m * 100}%"></i></div><span>${r.parts[k]}/${m}</span></div>`).join('')}
  <p class="small">外海浪 ${r.c.hs?.toFixed(1)} m 來自${dirName(r.c.wdir)}・週期 ${r.c.tp?.toFixed(0)} 秒・對釣場曝露 ${Math.round(r.c.exposure * 100)}%。${esc(s.note)}</p>
  <div class="row2"><a class="btn" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.lat + ',' + s.lon)}">導航</a><button class="btn g" data-sea="${s.id}">看海況</button></div></div></details>`).join('');
}

function svgLine(el, ts, series, opts = {}) {
  const W = el.clientWidth, H = el.clientHeight; if (!W) return;
  const p = { l: 30, r: 8, t: 14, b: 20 };
  const all = series.flatMap(s => s.v.filter(v => v != null));
  let lo = opts.min ?? Math.min(...all), hi = opts.max ?? Math.max(...all); if (hi === lo) hi = lo + 1;
  const x = i => p.l + i / (ts.length - 1) * (W - p.l - p.r), y = v => p.t + (hi - v) / (hi - lo) * (H - p.t - p.b);
  let o = '';
  if (opts.band) { const [a, b] = opts.band; o += `<rect x="${x(a)}" y="${p.t}" width="${Math.max(0, x(b) - x(a))}" height="${H - p.t - p.b}" fill="var(--egi)" opacity=".1"/>`; }
  for (let k = 0; k <= 2; k++) { const v = lo + (hi - lo) * k / 2; o += `<line x1="${p.l}" x2="${W - p.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${p.l - 4}" y="${y(v) + 4}" font-size="10" fill="var(--mute)" text-anchor="end">${(+v.toFixed(1))}</text>`; }
  ts.forEach((t, i) => { if (i % 6 === 0) o += `<text x="${x(i)}" y="${H - 5}" font-size="10" fill="var(--mute)" text-anchor="middle">${pad(new Date(t).getHours())}</text>`; });
  for (const s of series) { let d = ''; s.v.forEach((v, i) => { if (v == null) return; d += (d ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1); }); o += `<path d="${d}" fill="none" stroke="${s.c}" stroke-width="${s.w || 2}" stroke-linecap="round"/>`; }
  el.innerHTML = o;
}
function rSea() {
  const spots = S.spots.filter(s => s.enabled);
  if (!S.sel || !spots.some(s => s.id === S.sel)) S.sel = spots[0]?.id;
  $('seaSpot').innerHTML = spots.map(s => `<option value="${s.id}" ${s.id === S.sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  if (!S.fc || !S.fc.by[S.sel]) { $('seaBody').innerHTML = `<div class="card small">尚未取得預報。</div>`; return; }
  const spot = S.spots.find(s => s.id === S.sel), fc = S.fc.by[S.sel], ts = hoursOf(fc), c = summarize(spot), tide = tideExtremes(spot);
  const idx = windowIdx(fc), band = idx.length ? [idx[0], idx[idx.length - 1]] : null;
  const exs = tide.ex.filter(e => e.t >= ts[0] && e.t <= ts[ts.length - 1]);
  $('seaBody').innerHTML = `
  <div class="card"><div class="lbl">潮汐 ${tide.src === 'cwa' ? '・氣象署 ' + esc(tide.name) : '・模式推估（僅供參考）'}</div><div class="fig"><svg id="gTide"></svg></div>
  <div class="chips">${exs.map(e => `<span class="${e.type === 'H' ? 'h' : ''}">${e.type === 'H' ? '滿' : '乾'} ${new Date(e.t).getDate()}日 ${hm(new Date(e.t))}${e.h != null ? `（${e.h}）` : ''}</span>`).join('')}</div></div>
  <div class="card"><div class="lbl">風（m/s）・<span style="color:var(--sea)">平均</span>／<span style="color:var(--egi)">陣風</span></div><div class="fig"><svg id="gWind"></svg></div></div>
  <div class="card"><div class="lbl">外海浪高（m）・<span style="color:var(--sea)">總浪</span>／<span style="color:var(--mute)">湧浪</span></div><div class="fig"><svg id="gWave"></svg></div>
  <p class="small">時段內：浪向 ${dirName(c?.wdir)}・週期最大 ${c?.tp?.toFixed(0) ?? '—'} 秒・對釣場曝露 ${c ? Math.round(c.exposure * 100) : '—'}%・近岸推估 ${c?.effHs?.toFixed(1) ?? '—'} m</p></div>
  <div class="card kv"><span>氣溫</span><b>${c ? Math.round(c.temp[0]) + '–' + Math.round(c.temp[1]) + ' °C' : '—'}</b><span>降雨機率</span><b>${c?.pop ?? '—'}%</b><span>水溫（模式）</span><b>${c?.sst?.toFixed(1) ?? '—'} °C</b><span>月亮照度</span><b>${c ? Math.round(c.illum * 100) + '%' : '—'}</b><span>月出／月落</span><b>${(() => { const mt = SunCalc.getMoonTimes(new Date(S.opts.date + 'T12:00'), spot.lat, spot.lon); return (mt.rise ? hm(mt.rise) : '—') + '／' + (mt.set ? hm(mt.set) : '—'); })()}</b><span>日落</span><b>${hm(SunCalc.getTimes(new Date(S.opts.date + 'T12:00'), spot.lat, spot.lon).sunset)}</b></div>
  <p class="small">浪與水溫來自外海模式網格，近岸實際狀況以現場為準。</p>`;
  const draw = () => {
    svgLine($('gTide'), ts, [{ v: ts.map(t => tideAt(tide.ex, t).h), c: 'var(--sea)', w: 3 }], { band });
    svgLine($('gWind'), ts, [{ v: fc.w.wind_gusts_10m, c: 'var(--egi)' }, { v: fc.w.wind_speed_10m, c: 'var(--sea)', w: 3 }], { min: 0, band });
    svgLine($('gWave'), ts, [{ v: fc.m.swell_wave_height, c: 'var(--mute)' }, { v: fc.m.wave_height, c: 'var(--sea)', w: 3 }], { min: 0, band });
  };
  requestAnimationFrame(draw);
}

/* ---------- 紀錄 ---------- */
const SPECIES = ['軟絲', '花枝', '透抽', '小管', '章魚', '其他'];
const TECH = ['高活性', '低活性', '拖底', '慢沉', '其他'];
const LAYER = ['表層', '中層', '底層'];
const active = () => S.sessions.find(s => !s.end);
function snapshot(spot, t) {
  const fc = S.fc && S.fc.by[spot.id]; const out = { at: t };
  if (fc) {
    const ts = hoursOf(fc); let i = ts.findIndex(x => x > t) - 1; if (i < 0) i = 0;
    Object.assign(out, { ws: fc.w.wind_speed_10m[i], wd: fc.w.wind_direction_10m[i], gust: fc.w.wind_gusts_10m[i], hs: fc.m.wave_height[i], wdir: fc.m.wave_direction[i], tp: fc.m.wave_period[i], sst: fc.m.sea_surface_temperature[i] });
    const tide = tideExtremes(spot), ti = tideAt(tide.ex, t); out.tide = ti.phase; out.tideH = ti.h; out.tideSrc = tide.src;
  }
  const m = moonInfo(spot, t); out.moon = Math.round(m.illum * 100); out.moonUp = m.up;
  return out;
}
function rLog() {
  const a = active();
  const spots = S.spots.filter(s => s.enabled);
  if (!a) {
    $('logTop').innerHTML = `<div class="card"><div class="lbl">開始出釣</div><select id="newSpot" class="inp">${spots.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
    <button class="btn big-btn" id="startBtn">開始計時並記錄海況</button><p class="small">沒釣到也要開始與結束，空軍紀錄是學習的關鍵。</p></div>`;
  } else {
    const spot = S.spots.find(s => s.id === a.spotId) || { name: '?' };
    const cs = S.catches.filter(c => c.sessionId === a.id);
    const last = cs[cs.length - 1] || {};
    const st = S.form || (S.form = { species: '軟絲', tech: last.tech || '高活性', layer: last.layer || '底層', egiId: last.egiId || S.egis[0]?.id, color: last.color || '', zone: last.zone || '' });
    $('logTop').innerHTML = `<div class="status ok"><div class="dot">●</div><div><b>出釣中</b><span class="small">${esc(spot.name)}・${hm(new Date(a.start))} 開始・已中 ${cs.length} 隻</span></div></div>
    <div class="card"><div class="lbl">中魚了！</div>
    <div class="pick" data-f="species">${SPECIES.map(x => `<button class="${st.species === x ? 'on' : ''}">${x}</button>`).join('')}</div>
    <label class="lbl2">重量（g）<input id="wt" class="inp" type="number" inputmode="numeric" placeholder="例：650"></label>
    <label class="lbl2">木蝦<select id="egiSel" class="inp">${S.egis.map(e => `<option value="${e.id}" ${e.id === st.egiId ? 'selected' : ''}>${esc(e.size)} 號 ${esc(e.type)}・${esc(e.name)}</option>`).join('')}</select></label>
    <label class="lbl2">顏色／底布<input id="color" class="inp" value="${esc(st.color)}" placeholder="例：橘表布・紅底" list="colorList"></label>
    <datalist id="colorList">${[...new Set(S.catches.map(c => c.color).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <div class="lbl2">跳法</div><div class="pick" data-f="tech">${TECH.map(x => `<button class="${st.tech === x ? 'on' : ''}">${x}</button>`).join('')}</div>
    <div class="lbl2">水層</div><div class="pick" data-f="layer">${LAYER.map(x => `<button class="${st.layer === x ? 'on' : ''}">${x}</button>`).join('')}</div>
    <div class="lbl2">攻略區</div><div class="pick" data-f="zone">${['A', 'B', 'C', '其他'].map(x => `<button class="${st.zone === x ? 'on' : ''}">${x}</button>`).join('')}</div>
    <button class="btn big-btn egi-btn" id="catchBtn">記錄這一隻</button></div>
    <div class="card"><label class="lbl2">現場水色<div class="pick" data-f="clarity">${['清澈', '微濁', '混濁'].map(x => `<button class="${a.clarity === x ? 'on' : ''}">${x}</button>`).join('')}</div></label>
    <label class="lbl2">備註<textarea id="note" class="inp" rows="2" placeholder="例：B 區有餌魚、19:10 後流變快">${esc(a.note || '')}</textarea></label>
    <button class="btn r" id="endBtn">結束出釣</button></div>`;
  }
  const hist = S.sessions.filter(s => s.end).sort((x, y) => y.start - x.start);
  $('logList').innerHTML = hist.length ? hist.map(s => {
    const sp = S.spots.find(x => x.id === s.spotId), cs = S.catches.filter(c => c.sessionId === s.id);
    const h = ((s.end - s.start) / 3600e3).toFixed(1), d = new Date(s.start);
    return `<details class="card"><summary><span class="nm">${d.getMonth() + 1}/${d.getDate()} ${esc(sp?.name || '已刪除釣場')}<small>${h} 小時・${esc(s.snap?.tide || '')}・月 ${s.snap?.moon ?? '—'}%</small></span><b class="sc ${cs.length ? '' : 'zero'}">${cs.length}</b></summary><div>
    ${cs.length ? `<table>${cs.map(c => { const e = S.egis.find(x => x.id === c.egiId); return `<tr><td class="t">${hm(new Date(c.t))}</td><td>${esc(c.species)}${c.weight ? ' ' + c.weight + ' g' : ''}</td><td>${esc(e ? e.size + '號' + e.type : '')} ${esc(c.color)}</td><td>${esc(c.tech)}・${esc(c.layer)}・${esc(c.tide || '')}</td></tr>`; }).join('')}</table>` : '<p class="small">空軍</p>'}
    <p class="small">開始時海況：浪 ${s.snap?.hs ?? '—'} m（${dirName(s.snap?.wdir)}）・風 ${s.snap?.ws ?? '—'} m/s ${dirName(s.snap?.wd)}・水色 ${esc(s.clarity || '未記')}${s.note ? '・' + esc(s.note) : ''}</p>
    <button class="btn g" data-delsess="${s.id}">刪除這筆</button></div></details>`;
  }).join('') : `<div class="card small">還沒有紀錄。</div>`;
  // 統計
  const ended = S.sessions.filter(s => s.end), hrs = ended.reduce((x, s) => x + (s.end - s.start) / 3600e3, 0);
  const grp = (key) => { const m = {}; S.catches.forEach(c => { const k = key(c); if (!k) return; m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 6); };
  const stat = (t, arr) => arr.length ? `<div class="lbl2">${t}</div>${arr.map(([k, v]) => `<div class="mrow"><span>${esc(k)}</span><div class="meter"><i style="width:${v / arr[0][1] * 100}%"></i></div><span>${v}</span></div>`).join('')}` : '';
  $('stats').innerHTML = `<div class="kv"><span>出釣</span><b>${ended.length} 場・${hrs.toFixed(1)} 小時</b><span>釣獲</span><b>${S.catches.length} 隻</b><span>每小時</span><b>${hrs >= 1 ? (S.catches.length / hrs).toFixed(2) : '累積 1 小時後顯示'}</b><span>空軍率</span><b>${ended.length ? Math.round(ended.filter(s => !S.catches.some(c => c.sessionId === s.id)).length / ended.length * 100) + '%' : '—'}</b></div>
  ${stat('潮汐階段', grp(c => c.tide))}${stat('顏色', grp(c => c.color))}${stat('跳法', grp(c => c.tech))}
  <p class="small">樣本少時僅供參考；累積約 10 場後，「今晚」的中魚分數會開始用你的紀錄修正。</p>`;
}

/* ---------- 資料庫 ---------- */
function rLib() {
  $('spotList').innerHTML = S.spots.map(s => `<details class="card"><summary><span class="nm">${esc(s.name)}<small>${esc(s.area)}・朝${dirName(s.facing)}・${esc(s.type)}</small></span><span class="sw ${s.enabled ? 'on' : ''}" data-tog="${s.id}"></span></summary><div>
  <div class="grid2">${[['name', '名稱', 'text'], ['area', '區域', 'text'], ['lat', '緯度', 'number'], ['lon', '經度', 'number'], ['facing', '朝向（度）', 'number'], ['type', '類型（磯場／漁港／沙灘）', 'text'], ['maxHs', '浪高上限 m', 'number'], ['maxGust', '陣風上限 m/s', 'number'], ['access', '交通 1–5', 'number'], ['cwa', '氣象署潮汐地點關鍵字', 'text']].map(([k, l, t]) => `<label class="lbl2">${l}<input class="inp" data-spot="${s.id}" data-k="${k}" type="${t}" step="any" value="${esc(s[k])}"></label>`).join('')}</div>
  <label class="lbl2">備註<input class="inp" data-spot="${s.id}" data-k="note" value="${esc(s.note)}"></label>
  <div class="row2"><a class="btn g" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.lat + ',' + s.lon)}">地圖確認位置</a><button class="btn r" data-delspot="${s.id}">刪除</button></div></div></details>`).join('');
  $('egiList').innerHTML = S.egis.map(e => `<details class="card"><summary><span class="nm">${esc(e.size)} 號 ${esc(e.type)}<small>${esc(e.name)}・${e.weight} g・${e.sink} 秒/公尺・${e.verified ? '已核對' : '待核對'}</small></span><b class="sc">${S.catches.filter(c => c.egiId === e.id).length}</b></summary><div>
  <div class="grid2">${[['name', '型號', 'text'], ['size', '號數', 'text'], ['weight', '重量 g', 'number'], ['sink', '沉速 秒/公尺', 'number'], ['type', '沉降類型', 'text'], ['colors', '顏色備註', 'text']].map(([k, l, t]) => `<label class="lbl2">${l}<input class="inp" data-egi="${e.id}" data-k="${k}" type="${t}" step="any" value="${esc(e[k])}"></label>`).join('')}</div>
  <label class="check"><input type="checkbox" data-egi="${e.id}" data-k="verified" ${e.verified ? 'checked' : ''}> 規格已依包裝核對</label>
  <button class="btn r" data-delegi="${e.id}">刪除</button></div></details>`).join('');
}
function rSet() {
  $('cwaKey').value = S.opts.cwaKey || '';
  $('dataInfo').textContent = `${S.spots.length} 個釣場・${S.egis.length} 支木蝦・${S.sessions.length} 次出釣・${S.catches.length} 筆釣獲`;
}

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

/* ================= Events ================= */
async function refresh(force) {
  $('refresh').disabled = true; $('refresh').textContent = '更新中…';
  try { const r = await fetchForecast(force); toast(r === 'net' ? '已更新最新預報' : r === 'stale' ? '離線：顯示上次的預報' : '使用 3 小時內的預報'); }
  catch (e) { toast('更新失敗：' + e.message); }
  $('refresh').disabled = false; $('refresh').textContent = '更新'; render();
}
function bind() {
  addEventListener('hashchange', () => show(location.hash.slice(1)));
  $('refresh').onclick = () => refresh(true);
  for (const id of ['date', 'start', 'hours', 'area']) $(id).onchange = e => { const v = e.target.value; S.opts[id] = id === 'start' || id === 'hours' ? +v : v; saveOpts(); if (id === 'date') refresh(false); else render(); };
  $('seaSpot').onchange = e => { S.sel = e.target.value; rSea(); };
  document.body.addEventListener('click', async e => {
    const t = e.target.closest('button,[data-tog]'); if (!t) return;
    if (t.dataset.sea) { S.sel = t.dataset.sea; location.hash = 'sea'; return; }
    if (t.parentElement && t.parentElement.classList.contains('pick')) {
      const f = t.parentElement.dataset.f, v = t.textContent;
      if (f === 'clarity') { const a = active(); a.clarity = v; await DB.put('sessions', a); } else { S.form[f] = v; }
      t.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === t)); return;
    }
    if (t.id === 'startBtn') {
      const spot = S.spots.find(s => s.id === $('newSpot').value), now = Date.now();
      if (!S.fc || S.fc.date !== ymd(new Date())) { const keep = S.opts.date; S.opts.date = ymd(new Date()); try { await fetchForecast(false); } catch (err) { } S.opts.date = keep; }
      const ss = { id: uid(), spotId: spot.id, start: now, end: null, snap: snapshot(spot, now) };
      await DB.put('sessions', ss); S.sessions.push(ss); S.form = null; toast('開始記錄，祝爆桶！'); rLog(); return;
    }
    if (t.id === 'catchBtn') {
      const a = active(), spot = S.spots.find(s => s.id === a.spotId), now = Date.now(), f = S.form;
      const c = { id: uid(), sessionId: a.id, t: now, species: f.species, weight: +$('wt').value || null, egiId: $('egiSel').value, color: $('color').value.trim(), tech: f.tech, layer: f.layer, zone: f.zone, tide: spot ? snapshot(spot, now).tide : '' };
      await DB.put('catches', c); S.catches.push(c); S.form = { ...f, egiId: c.egiId, color: c.color, species: '軟絲' };
      toast(`已記錄 ${c.species}${c.weight ? ' ' + c.weight + ' g' : ''}`); rLog(); return;
    }
    if (t.id === 'endBtn') {
      const a = active(); a.end = Date.now(); a.note = $('note').value; await DB.put('sessions', a); S.form = null;
      const n = (await DB.get('lastBackup')) || 0; toast(Date.now() - n > 7 * 864e5 ? '已結束。超過一週未備份，請到設定備份' : '已結束並儲存'); rLog(); return;
    }
    if (t.dataset.delsess && t.dataset.confirm === '1') { const id = t.dataset.delsess; await DB.del('sessions', id); for (const c of S.catches.filter(c => c.sessionId === id)) await DB.del('catches', c.id); S.sessions = S.sessions.filter(s => s.id !== id); S.catches = S.catches.filter(c => c.sessionId !== id); rLog(); return; }
    if (t.dataset.delspot && t.dataset.confirm === '1') { await DB.del('spots', t.dataset.delspot); S.spots = S.spots.filter(s => s.id !== t.dataset.delspot); rLib(); return; }
    if (t.dataset.delegi && t.dataset.confirm === '1') { await DB.del('egis', t.dataset.delegi); S.egis = S.egis.filter(s => s.id !== t.dataset.delegi); rLib(); return; }
    if (t.dataset.delsess || t.dataset.delspot || t.dataset.delegi) { t.dataset.confirm = '1'; t.textContent = '再按一次確認刪除'; return; }
    if (t.dataset.tog) { e.preventDefault(); const s = S.spots.find(x => x.id === t.dataset.tog); s.enabled = !s.enabled; await DB.put('spots', s); t.classList.toggle('on', s.enabled); return; }
    if (t.id === 'addSpot') { const s = { id: uid(), name: '新釣場', area: '自訂', lat: 25.15, lon: 121.75, facing: 0, type: '漁港', maxHs: 1.0, maxGust: 12, access: 3, cwa: '', note: '', enabled: true }; await DB.put('spots', s); S.spots.push(s); rLib(); return; }
    if (t.id === 'addEgi') { const x = { id: uid(), name: '新木蝦', size: '3.5', weight: 20, sink: 3, type: '標準型', colors: '', verified: false }; await DB.put('egis', x); S.egis.push(x); rLib(); return; }
    if (t.id === 'saveKey') { S.opts.cwaKey = $('cwaKey').value.trim(); await saveOpts(); toast('金鑰已存在本機'); refresh(true); return; }
    if (t.id === 'expJson') return exportData('json');
    if (t.id === 'expCsv') return exportData('csv');
  });
  document.body.addEventListener('change', async e => {
    const el = e.target;
    if (el.dataset.spot || el.dataset.egi) {
      const store = el.dataset.spot ? 'spots' : 'egis', arr = S[store], o = arr.find(x => x.id === (el.dataset.spot || el.dataset.egi));
      o[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value;
      await DB.put(store, o); toast('已儲存');
    }
    if (el.id === 'note') { const a = active(); if (a) { a.note = el.value; DB.put('sessions', a); } }
    if (el.id === 'impFile' && el.files[0]) { try { await importData(el.files[0]); toast('已匯入備份'); render(); } catch (err) { toast('匯入失敗：' + err.message); } el.value = ''; }
  });
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.view === 'sea') rSea(); }, 200); });
}

/* ================= Boot ================= */
(async () => {
  try { await load(); } catch (e) { $('boot').textContent = '這個瀏覽器無法使用本機資料庫（請勿使用私密瀏覽模式）。'; return; }
  $('boot').remove();
  bind();
  const cached = await DB.get('fc:' + S.opts.date); if (cached) S.fc = cached;
  show(location.hash.slice(1) || 'tonight');
  if (navigator.onLine) refresh(false);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
})();
})();
