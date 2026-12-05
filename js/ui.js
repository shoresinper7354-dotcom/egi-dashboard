(() => {
'use strict';
const Geo = window.Geo;
const { winStart, sig, $, esc, pad, ymd, hm, uid, dirName, DB, S, load, saveOpts, addDays, fetchForecast, hoursOf, windowIdx, tideExtremes, tideAt, moonInfo, summarize, score, exportData, importData } = window.Core;
const MAC = ['mint', 'sky', 'lav', 'peach', 'lemon', 'pink'];
const gmap = s => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.lat + ',' + s.lon);
const SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const grade = v => v >= 75 ? 'mint' : v >= 60 ? 'lemon' : v >= 45 ? 'peach' : 'pink';
const gradeTxt = v => v >= 75 ? '很適合' : v >= 60 ? '可以去' : v >= 45 ? '普通' : '不建議';
const rel = (wd, facing) => { if (wd == null) return ''; const d = Math.abs(((wd - facing) % 360 + 540) % 360 - 180); return d < 50 ? '向岸風' : d > 130 ? '離岸風' : '側風'; };

/* ---------- icons ---------- */
const I = {
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  wave: '<path d="M2 12c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3M2 18c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  tide: '<path d="M12 3v14M7 12l5 5 5-5M3 21h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  moon: '<path d="M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z" fill="currentColor"/>',
  temp: '<path d="M10 14V5a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0z" fill="none" stroke="currentColor" stroke-width="2"/>',
  rain: '<path d="M7 15a5 5 0 1 1 9.6-2H17a3.5 3.5 0 0 1 0 7H7a3.5 3.5 0 0 1 0-7z" fill="currentColor" opacity=".35"/><path d="M8 21l1-2M12 21l1-2M16 21l1-2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  pin: '<path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" fill="currentColor"/><circle cx="12" cy="10" r="2.6" fill="#fffdf9"/>',
  nav: '<path d="M3 11l18-8-8 18-2-8z" fill="currentColor"/>',
  back: '<path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
};
const ic = (n, s = 20) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">${I[n]}</svg>`;
const arrow = (deg, s = 18, col = 'currentColor') => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" style="transform:rotate(${deg}deg)"><path d="M12 3l6 14-6-3-6 3z" fill="${col}"/></svg>`;

/* ---------- toast / sheet / page ---------- */
function toast(msg, act, fn) {
  $('toastMsg').textContent = msg; $('toastAct').textContent = act || '';
  $('toastAct').onclick = () => { $('toast').classList.remove('on'); fn && fn(); };
  $('toast').classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.remove('on'), act ? 5000 : 2400);
}
function openSheet(html, onBind) { $('sheetBody').innerHTML = html; $('sheet').classList.add('on'); $('sheetBg').classList.add('on'); $('sheet').scrollTop = 0; onBind && onBind($('sheetBody')); }
function closeSheet() { $('sheet').classList.remove('on'); $('sheetBg').classList.remove('on'); }
$('sheetBg').onclick = closeSheet;

/* ---------- time windows ---------- */
const DAYS = [['今天', 0], ['明天', 1], ['後天', 2]];
const TIMES = [['傍晚', 16, 4], ['前半夜', 18, 6], ['整晚', 17, 10], ['後半夜', 0, 6], ['清晨', 4, 4]];
function dayOffset() { const d0 = new Date(ymd(new Date()) + 'T12:00'), d1 = new Date(S.opts.date + 'T12:00'); return Math.round((d1 - d0) / 864e5); }
function curTime() { return TIMES.find(t => t[1] === S.opts.start && t[2] === S.opts.hours) || TIMES[2]; }

/* ---------- per-hour activity index ---------- */
function hourly(spot) {
  const fc = S.fc && S.fc.by[spot.id]; if (!fc) return [];
  const ts = hoursOf(fc), idx = windowIdx(fc), tide = tideExtremes(spot);
  const sun = SunCalc.getTimes(new Date(S.opts.date + 'T12:00'), spot.lat, spot.lon), sun2 = SunCalc.getTimes(new Date(addDays(S.opts.date, 1) + 'T12:00'), spot.lat, spot.lon);
  const rate = t => { const a = tideAt(tide.ex, t - 1800e3).h, b = tideAt(tide.ex, t + 1800e3).h; return a == null || b == null ? null : b - a; };
  const rates = ts.map(rate).filter(v => v != null).map(Math.abs), rmax = Math.max(1, ...rates);
  return idx.map(i => {
    const t = ts[i], m = moonInfo(spot, t), light = m.up ? m.illum : 0;
    const twi = [sun.sunset, sun2.sunrise, sun.sunrise].some(x => x && Math.abs(t - x.getTime()) < 75 * 60e3);
    const r = rate(t), move = r == null ? .5 : Math.abs(r) / rmax;
    const ws = fc.w.wind_speed_10m[i] || 0, wd = fc.w.wind_direction_10m[i], hs = fc.m.wave_height[i] || 0, wdir = fc.m.wave_direction[i];
    const on = wd == null ? 0 : Math.max(0, Math.cos(Math.abs(((wd - spot.facing) % 360 + 540) % 360 - 180) * Math.PI / 180));
    const ex = wdir == null ? 1 : Math.max(0, Math.cos(Math.abs(((wdir - spot.facing) % 360 + 540) % 360 - 180) * Math.PI / 180));
    const eff = hs * (0.25 + 0.75 * ex) * (spot.type === '漁港' ? .85 : 1);
    const windP = Math.min(1, ws * (0.4 + 0.6 * on) / 8), waveP = Math.min(1, eff / spot.maxHs);
    let v = 100 * (0.25 * (1 - 0.6 * light) + (twi ? .1 : 0) + 0.3 * move + 0.175 * (1 - windP) + 0.175 * (1 - waveP));
    if (eff > spot.maxHs || (fc.w.wind_gusts_10m[i] || 0) > spot.maxGust) v = 0;
    return { t, v: Math.round(Math.min(100, v)), ws, wd, hs: eff, rising: r != null && r > 0, twi };
  });
}
function golden(hs) {
  let best = null, cur = null;
  hs.forEach((h, i) => { if (h.v >= 65) { cur = cur ? { ...cur, e: i } : { s: i, e: i }; if (!best || (cur.e - cur.s) > (best.e - best.s) || ((cur.e - cur.s) === (best.e - best.s) && hs[cur.s].v > hs[best.s].v)) best = { ...cur }; } else cur = null; });
  if (!best && hs.length) { const m = hs.reduce((a, b, i) => b.v > hs[a].v ? i : a, 0); best = { s: m, e: m }; }
  return best;
}

/* ---------- hero scene ---------- */
function moonPath(cx, cy, r, illum, waxing) {
  const k = 1 - 2 * illum, sweep = waxing ? 1 : 0;
  return `M${cx},${cy - r} A${r},${r} 0 1,${sweep} ${cx},${cy + r} A${Math.abs(k) * r},${r} 0 1,${k > 0 ? sweep : 1 - sweep} ${cx},${cy - r}Z`;
}
function heroSvg(illum, waxing, night) {
  const stars = night ? Array.from({ length: 22 }, (_, i) => `<circle cx="${(i * 73) % 390}" cy="${(i * 37) % 120 + 8}" r="${i % 3 ? 1.2 : 1.8}" fill="#fff" opacity="${.5 + (i % 4) / 8}"/>`).join('') : '';
  return `<svg viewBox="0 0 390 230" preserveAspectRatio="xMidYMid slice" class="scene" aria-hidden="true">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${night ? '#120a3a' : '#1d4fb8'}"/><stop offset=".6" stop-color="${night ? '#3b1f7a' : '#5b8de8'}"/><stop offset="1" stop-color="${night ? '#8a3a8c' : '#f59e6b'}"/></linearGradient></defs>
  <rect width="390" height="230" fill="url(#sky)"/>${stars}
  <circle cx="236" cy="44" r="25" fill="#fff" opacity=".18"/>
  <circle cx="236" cy="44" r="17" fill="#6f679f" opacity="${night ? .45 : .15}"/>
  <path d="${moonPath(236, 44, 17, Math.max(.02, illum), waxing)}" fill="#fff8e6"/>
  <path d="M0 150 Q40 138 80 150 T160 150 T240 150 T320 150 T400 150 V230 H0Z" fill="#1e3f9e" opacity=".9"/>
  <path d="M0 168 Q45 156 90 168 T180 168 T270 168 T360 168 T450 168 V230 H0Z" fill="#132a6e"/>
  <path d="M0 190 Q50 178 100 190 T200 190 T300 190 T400 190 V230 H0Z" fill="#0b1433"/></svg>`;
}
function ring(v, size = 92) {
  const r = size / 2 - 8, c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="ring"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="rgba(8,14,40,.72)" stroke="rgba(255,255,255,.14)" stroke-width="9"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--${grade(v)}D)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${c * v / 100} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/><text x="50%" y="52%" text-anchor="middle" dominant-baseline="middle" font-size="${size * .3}" font-weight="900" fill="#fff">${v}</text></svg>`;
}
function thumb(s, z = 16) {
  const n = 2 ** z, xf = (s.lon + 180) / 360 * n, lr = s.lat * Math.PI / 180, yf = (1 - Math.log(Math.tan(lr) + 1 / Math.cos(lr)) / Math.PI) / 2 * n;
  const x = Math.floor(xf), y = Math.floor(yf), px = (xf - x) * 256, py = (yf - y) * 256;
  return `background-image:url(https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x});background-position:calc(50% - ${(px - 128).toFixed(0)}px) calc(50% - ${(py - 128).toFixed(0)}px)`;
}

/* ---------- 今天 ---------- */
function ranked() { return S.spots.filter(s => s.enabled).map(s => ({ s, r: score(s) })).filter(x => x.r).sort((a, b) => b.r.total - a.r.total); }
function rToday() {
  const off = dayOffset(), ct = curTime();
  $('dayChips').innerHTML = DAYS.map(([n, o]) => `<button class="chip ${o === off ? 'on' : ''}" data-day="${o}">${n}</button>`).join('') + '<span class="sep"></span>' + TIMES.map(t => `<button class="chip ${t === ct ? 'on' : ''}" data-time="${t[0]}">${t[0]}</button>`).join('');
  const list = S.fc ? ranked() : [], ok = list.filter(x => !x.r.gate), bad = list.filter(x => x.r.gate);
  const b = ok[0], st = winStart(), night = S.opts.start >= 16 || S.opts.start < 5;
  const anySpot = b ? b.s : S.spots[0];
  const il = SunCalc.getMoonIllumination(new Date(st + 3 * 3600e3));
  const dLabel = new Date(st).toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric', weekday: 'short' });
  $('hero').innerHTML = `${heroSvg(il.fraction, il.phase < .5, night)}
  <div class="heroTxt"><div class="eyebrow">${esc(dLabel)}・${esc(ct[0])}</div>
  <div class="verdict${!S.fc && S.fcErr ? ' sm' : ''}">${!S.fc ? (S.fcErr ? '抓不到預報' : '更新中…') : b ? gradeTxt(b.r.total) : '今天休息'}</div>
  <div class="heroSub">${b ? '首選 ' + esc(b.s.name) : S.fc ? '所有釣場都沒通過安全門檻' : ''}</div></div>
  ${b ? `<div class="heroRing">${ring(b.r.total)}<span>出釣指數</span></div>` : ''}`;
  if (!S.fc) { $('todayBody').innerHTML = S.fcErr ? `<div class="card soft">天氣預報服務暫時沒有回應（可能是網路或服務忙碌）。稍後按右上角 ↻ 再試一次；地圖與釣場攻略仍可使用。</div>` : ''; return; }
  if (!b) { $('todayBody').innerHTML = badList(bad); return; }
  const c = b.r.c, hs = hourly(b.s), g = golden(hs);
  const tide = tideExtremes(b.s), exs = tide.ex.filter(e => e.t >= st - 2 * 3600e3 && e.t <= st + (S.opts.hours + 2) * 3600e3);
  const mt = SunCalc.getMoonTimes(new Date(st), b.s.lat, b.s.lon), mt2 = SunCalc.getMoonTimes(new Date(st + 864e5), b.s.lat, b.s.lon);
  const nowTide = tideAt(tide.ex, Math.max(Date.now(), st));
  $('todayBody').innerHTML = `
  <button class="best" data-page="${b.s.id}"><div class="bThumb" style="${thumb(b.s)}"><span class="pinDot">${ic('pin', 22)}</span></div>
    <div class="bInfo"><div class="tag ${grade(b.r.total)}">最佳去處</div><div class="bName">${esc(b.s.name)}</div><div class="bWhy">${esc(reason(b))}</div><div class="bGo">查看釣場地圖與攻略區 ›</div></div></button>
  ${g ? `<div class="gold"><div><div class="eyebrow dark">黃金時段</div><div class="gTime">${hm(new Date(hs[g.s].t))} – ${hm(new Date(hs[g.e].t + 3600e3))}</div></div><div class="gWhy">${esc(goldWhy(hs, g))}</div></div>` : ''}
  <div class="panel"><div class="pHead">${ic('wave', 18)} 每小時出釣指數</div><div class="hours">${hs.map((h, i) => `<div class="hr ${g && i >= g.s && i <= g.e ? 'g' : ''}"><span class="hT">${pad(new Date(h.t).getHours())}</span><div class="hBar"><i class="${grade(h.v)}" style="height:${Math.max(6, h.v)}%"></i></div><b>${h.v}</b>${arrow((h.wd ?? 0) + 180, 16, '#8f9bc7')}<span class="hS">${h.ws < 3 ? h.ws.toFixed(1) : h.ws.toFixed(0)}<small>m/s</small></span><span class="hS">${h.hs.toFixed(1)}<small>m</small></span><span class="hTide">${h.rising ? '漲' : '退'}</span></div>`).join('')}</div></div>
  <div class="widgets">
    <div class="w"><div class="wH">${ic('wind', 16)} 風</div><div class="compass"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="2"/>${[0, 90, 180, 270].map((d, k) => `<text x="${50 + 36 * Math.sin(d * Math.PI / 180)}" y="${50 - 36 * Math.cos(d * Math.PI / 180) + 4}" font-size="10" text-anchor="middle" fill="#8b807b" font-weight="700">${'北東南西'[k]}</text>`).join('')}<g transform="rotate(${(c.wd ?? 0) + 180} 50 50)"><path d="M50 22 l10 20 h-6 v30 h-8 v-30 h-6z" fill="#ffd75e"/></g><circle cx="50" cy="50" r="5" fill="#0b1433" stroke="#ffd75e" stroke-width="2"/></svg></div><div class="wBig sm" style="text-align:center">${c.ws.toFixed(1)}<small>m/s</small></div><div class="wF">${dirName(c.wd)}風・陣風 ${c.gust.toFixed(0)}・<b>${rel(c.wd, b.s.facing)}</b></div></div>
    <div class="w"><div class="wH">${ic('wave', 16)} 浪</div><div class="wBig">${c.effHs.toFixed(1)}<small>m</small></div><div class="gauge"><i style="width:${Math.min(100, c.effHs / b.s.maxHs * 100)}%;background:var(--${c.effHs / b.s.maxHs > .8 ? 'pinkD' : c.effHs / b.s.maxHs > .5 ? 'lemonD' : 'mintD'})"></i></div><div class="wF">近岸推估・上限 ${b.s.maxHs} m<br>外海 ${c.hs.toFixed(1)} m ${arrow((c.wdir ?? 0) + 180, 13, '#8f9bc7')} ${dirName(c.wdir)}・${c.tp.toFixed(0)} 秒</div></div>
    <div class="w wide"><div class="wH">${ic('tide', 16)} 潮汐・${tide.src === 'cwa' ? '氣象署' : '模式推估'}<span class="pill">${esc(nowTide.phase)}</span></div><div class="tideFig"><svg id="tideSvg"></svg></div><div class="exRow">${exs.map(e => `<span class="${e.type === 'H' ? 'hi' : 'lo'}">${e.type === 'H' ? '滿潮' : '乾潮'}<b>${hm(new Date(e.t))}</b></span>`).join('')}</div></div>
    <div class="w"><div class="wH">${ic('moon', 16)} 月光</div><svg viewBox="0 0 60 60" width="58" height="58" class="moonD"><circle cx="30" cy="30" r="24" fill="#3b2f7a" opacity=".8"/><path d="${moonPath(30, 30, 24, Math.max(.02, il.fraction), il.phase < .5)}" fill="#f8e8a8"/></svg><div class="wBig sm">${Math.round(il.fraction * 100)}<small>%</small></div><div class="wF">月出 ${mt.rise ? hm(mt.rise) : (mt2.rise ? hm(mt2.rise) + '（隔日）' : '—')}・月落 ${mt.set ? hm(mt.set) : '—'}</div></div>
    <div class="w"><div class="wH">${ic('temp', 16)} 水溫・天氣</div><div class="wBig">${c.sst != null ? c.sst.toFixed(1) : '—'}<small>°C</small></div><div class="wF">氣溫 ${Math.round(c.temp[0])}–${Math.round(c.temp[1])} °C<br>${ic('rain', 13)} 降雨 ${c.pop ?? '—'}%</div></div>
  </div>
  ${rankBlock(list)}
  <p class="foot">預報更新於 ${new Date(S.fc.at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false })}・浪與水溫為外海模式值・指數為相對比較，不是中魚機率。出門前請再查氣象署特報。</p>`;
  requestAnimationFrame(() => drawTide($('tideSvg'), b.s));
}
const AREAS = ['全部', '🥬菜園', '北海岸', '基隆', '東北角', '宜蘭北'];
function rankBlock(list) {
  const a = S.opts.area && AREAS.includes(S.opts.area) ? S.opts.area : '全部';
  const L2 = list.filter(x => a === '全部' || (a === '🥬菜園' ? x.s.secret : x.s.area === a));
  return `<div class="secH"><h2>全部釣場排行</h2><a href="#map">看地圖 ›</a></div>
  <div class="chips">${AREAS.map(x => `<button class="chip ${x === a ? 'on' : ''}" data-area="${x}">${x}</button>`).join('')}</div>
  <div class="list rank">${L2.map((x, i) => `<button class="li" data-page="${x.s.id}"><span class="num ${x.r.gate ? 'pink' : grade(x.r.total)}">${x.r.gate ? '✕' : x.r.total}</span><span class="nm">${x.s.secret ? '🥬 ' : ''}${esc(x.s.name)}${x.s.wild ? '<em class="wTag">野場</em>' : ''}<small>${esc(x.r.gate ? x.r.reasons[0] || '' : reason(x))}</small></span><i>›</i></button>`).join('') || `<div class="li soft">${a === '🥬菜園' ? '還沒有私藏菜園：打開任一釣場按「標為私藏菜園」，或在地圖新增時勾選' : '這區沒有啟用的釣場'}</div>`}</div>`;
}
const badList = bad => bad.length ? `<div class="secH"><h2>今天不建議</h2></div><div class="list">${bad.map(x => `<button class="li" data-page="${x.s.id}"><span class="num pink">✕</span><span class="nm">${esc(x.s.name)}<small>${esc(x.r.reasons[0] || '')}</small></span><i>›</i></button>`).join('')}</div>` : '';
function goldWhy(hs, g) {
  const seg = hs.slice(g.s, g.e + 1), out = [];
  if (seg.some(h => h.twi)) out.push('天色轉換');
  out.push(seg.filter(h => h.rising).length > seg.length / 2 ? '漲潮水流' : '退潮水流');
  if (seg.every(h => h.ws < 4)) out.push('風弱');
  return out.join('・');
}
function reason({ s, r }) {
  const c = r.c, out = [];
  if (c.exposure < .35) out.push('避開浪向'); else if (c.effHs > s.maxHs * .7) out.push('浪偏大');
  if (c.ws < 3) out.push('風弱'); else out.push(rel(c.wd, s.facing));
  if (c.moonLight < .05) out.push('無月光');
  if (c.tideRange != null && c.tideRange > 80) out.push('潮水動得多');
  return out.join('・') || s.area;
}
function drawTide(svg, spot) {
  if (!svg) return; const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const tide = tideExtremes(spot), st = winStart(), a = st - 2 * 3600e3, b = st + (S.opts.hours + 2) * 3600e3;
  const pts = []; for (let t = a; t <= b; t += 600e3) { const v = tideAt(tide.ex, t).h; if (v != null) pts.push([t, v]); }
  if (pts.length < 2) { svg.innerHTML = ''; return; }
  const lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
  const x = t => (t - a) / (b - a) * W, y = v => 10 + (hi - v) / (hi - lo || 1) * (H - 20);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ',' + y(p[1]).toFixed(1)).join('');
  let o = `<defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fd0ff" stop-opacity=".55"/><stop offset="1" stop-color="#3fd0ff" stop-opacity=".02"/></linearGradient></defs>`;
  o += `<rect x="${x(st)}" y="0" width="${x(st + S.opts.hours * 3600e3) - x(st)}" height="${H}" rx="10" fill="#ffb800" opacity=".14"/>`;
  o += `<path d="${d}L${W},${H}L0,${H}Z" fill="url(#tg)"/><path d="${d}" fill="none" stroke="#3fd0ff" stroke-width="2.6" stroke-linecap="round"/>`;
  for (const e of tide.ex.filter(e => e.t > a && e.t < b && e.h != null)) o += `<circle cx="${x(e.t)}" cy="${y(e.h)}" r="4" fill="#0b1433" stroke="#3fd0ff" stroke-width="2.4"/>`;
  const now = Date.now(); if (now > a && now < b) { const v = tideAt(tide.ex, now).h; o += `<line x1="${x(now)}" x2="${x(now)}" y1="0" y2="${H}" stroke="#ff4f7b" stroke-width="1.5" stroke-dasharray="3 3"/>${v != null ? `<circle cx="${x(now)}" cy="${y(v)}" r="5" fill="#ff4f7b"/>` : ''}`; }
  svg.innerHTML = o;
}

/* ---------- 地圖分頁 ---------- */
let bigMap, bigLayer, bigSat = true, mapPins;
function tileLayer(sat) { return L.tileLayer(sat ? SAT : OSM, { maxZoom: 19, maxNativeZoom: sat ? 18 : 19, attribution: sat ? 'Esri World Imagery' : '© OpenStreetMap' }); }
function pinIcon(v, gate, sec) { return L.divIcon({ className: '', html: `<div class="mPin ${gate ? 'pink' : grade(v)}"><span>${gate ? '✕' : v}</span>${sec ? '<em>🥬</em>' : ''}</div>`, iconSize: [40, 40], iconAnchor: [20, 20] }); }
function rMap() {
  if (!bigMap) {
    bigMap = L.map('bigMap', { zoomControl: false, attributionControl: true }).setView([25.12, 121.72], 10);
    bigLayer = tileLayer(bigSat).addTo(bigMap); mapPins = L.layerGroup().addTo(bigMap);
    bigMap.on('contextmenu', e => addHere(e.latlng));
    bigMap.on('click', e => { if (addMode) { addMode = false; $('mapAdd').classList.remove('on'); addHere(e.latlng); } });
  }
  setTimeout(() => bigMap.invalidateSize(), 50);
  mapPins.clearLayers();
  const list = S.fc ? ranked() : S.spots.filter(s => s.enabled).map(s => ({ s, r: null }));
  for (const s of S.spots.filter(s => !s.enabled)) L.marker([s.lat, s.lon], { icon: L.divIcon({ className: '', html: '<div class="mDot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }) }).on('click', () => mapCard(s, null)).addTo(mapPins);
  for (const { s, r } of list) {
    const m = L.marker([s.lat, s.lon], { icon: pinIcon(r ? r.total : 0, r && r.gate, s.secret) }).addTo(mapPins);
    m.on('click', () => mapCard(s, r));
  }
  if (list[0] && !$('mapCard').classList.contains('on')) mapCard(list[0].s, list[0].r);
}
let addMode = false;
function addHere(ll) {
  openSheet(`<div class="sh">在這裡新增釣點？</div><p class="soft" style="margin-top:0">${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}。新增後會讀衛星影像，自動找岸邊站位與水面上的攻略區。</p>
  <input class="inp" id="newName" placeholder="名稱，例：外木山 左側礁岬" maxlength="30">
  <div class="grid3" data-f="ntype"><button class="opt on" data-v="磯場">野場礁岸</button><button class="opt" data-v="漁港">漁港堤防</button><button class="opt" data-v="沙灘">沙灘</button></div>
  <label class="chkRow"><input type="checkbox" id="newSecret" checked> 🥬 標為私藏菜園（只存在你的手機）</label>
  <button class="btn" id="newOk" data-lat="${ll.lat}" data-lon="${ll.lng}">新增並自動規劃</button><button class="btn ghost" data-close>取消</button>`);
  F.ntype = '磯場';
}
function nearestArea(lat, lon) { let b = null; for (const s of EGI_DEFAULTS.spots) { const d = (s.lat - lat) ** 2 + (s.lon - lon) ** 2; if (!b || d < b.d) b = { d, a: s.area, cwa: s.cwa }; } return b || { a: '自訂', cwa: '' }; }
async function createSpot(lat, lon, name, type, extra = {}) {
  const na = nearestArea(lat, lon);
  const s = { id: uid(), name: name || '我的野點', area: na.a, lat, lon, facing: 0, type: type === '漁港' ? '漁港' : '磯場', wild: type !== '漁港', maxHs: type === '漁港' ? 1.1 : 0.8, maxGust: type === '漁港' ? 12 : 10, access: 3, cwa: na.cwa, note: '', enabled: true, ...extra };
  await DB.put('spots', s); S.spots.push(s); return s;
}
function mapCard(s, r) {
  const c = r && r.c;
  $('mapCard').innerHTML = `<div class="mcImg" style="${thumb(s)}"></div><div class="mcInfo"><div class="mcName">${esc(s.name)}</div><div class="mcSub">${r ? (r.gate ? '今天不建議' : `${r.total} 分・${gradeTxt(r.total)}`) : esc(s.area)}${c ? `・${arrow((c.wd ?? 0) + 180, 12)} ${dirName(c.wd)}風 ${c.ws.toFixed(0)} m/s` : ''}</div>
  ${s.enabled ? `<div class="row2 tight"><button class="btn sm" data-page="${s.id}">攻略</button><a class="btn sm light" href="${gmap(s)}">導航</a></div>` : `<div class="row2 tight"><button class="btn sm mint" data-enable="${s.id}">加入我的釣場</button><a class="btn sm light" href="${gmap(s)}">導航</a></div>`}</div>`;
  $('mapCard').classList.add('on');
}

/* ---------- 釣場攻略頁 ---------- */
const mOff = (lat, lon, deg, m) => [lat + m * Math.cos(deg * Math.PI / 180) / 111320, lon + m * Math.sin(deg * Math.PI / 180) / (111320 * Math.cos(lat * Math.PI / 180))];
function plan(s) { return s.plan || { confirmed: false, pending: true, stand: { lat: s.lat, lon: s.lon }, zones: [], danger: [] }; }
async function autoFor(s, r) {
  const st = s.plan && s.plan.stand ? s.plan.stand : { lat: s.lat, lon: s.lon };
  const pl = await Geo.autoPlan(st.lat, st.lon, { r: r || 250, type: s.type });
  if (!pl) return false;
  s.plan = { auto: true, confirmed: false, stand: pl.stand, zones: pl.zones, danger: (s.plan && s.plan.danger) || [] };
  s.facing = pl.facing; s.lat = pl.stand.lat; s.lon = pl.stand.lon;
  await DB.put('spots', s); return true;
}
function stripList() { const r = S.fc ? ranked() : S.spots.filter(s => s.enabled).map(s => ({ s, r: null })); return r; }
/* ---------- 攻略引擎：依地形、水深推估、風、潮、月光、季節，產生每一區的打法 ---------- */
const ZT = {
  '港口水道': { ic: '⚓', why: '潮水進出港口的必經水道，餌魚會被水流帶著走，軟絲常在水道邊緣埋伏。', move: 'flow', act: '往水道上游側斜拋，讓木蝦順著水流「被帶進」水道；抽 2 下後停 5 秒，停頓時最容易抱。' },
  '礁間水道': { ic: '🪨', why: '礁石之間流速較快，會把餌魚集中帶過來，是礁岸的高效率點。', move: 'flow', act: '順流放線，短抽 1–2 下就停；線一鬆或被拉走立刻揚竿。' },
  '深淺交界': { ic: '📉', why: '淺灘突然變深的斜坡，軟絲在深側等淺灘被水流沖出來的小魚。', move: 'flow', act: '拋過交界到深側，沉到底後沿斜坡往淺處抽；越過交界那一刻長停 6–8 秒。' },
  '礁沙交界': { ic: '🌿', why: '礁石區是藏身處、沙地是覓食區，軟絲會沿著交界線巡游。', move: 'any', act: '貼著交界平行拉，2 下抽＋4 秒停；礁區掛底率高，沉到差不多就開始抽，別真的觸底。' },
  '深水區': { ic: '🌊', why: '水色最深的區域。月光亮、平潮或浪大時，軟絲會退到深處。', move: 'slack', act: '用沉得快的木蝦數到底，大抽 3 下後長停 8–10 秒，慢慢把整個水層掃過一次。' },
  '開闊水面': { ic: '🎯', why: '站位前方的開闊水面，沒有明顯地形特徵時的搜索區。', move: 'any', act: '扇形 5 個方向各拋 2 投，找出會被拉線或有餌魚的方向再集中。' }
};
const DEPTH = { '淺': ['約 1–3 m', '淺場型', '數 4–7 秒'], '中': ['約 3–6 m', '標準型', '數 10–15 秒'], '深': ['約 6 m 以上', '深場型', '數 15–25 秒'] };
function egiFor(kind, windy) {
  const order = { '淺場型': ['淺場型', '標準型'], '標準型': [windy ? '深場型' : '標準型', '標準型'], '深場型': ['深場型', '標準型'] }[kind];
  for (const t of order) { const e = S.egis.find(x => x.type === t && x.size === '3.5') || S.egis.find(x => x.type === t); if (e) return `${e.size} 號 ${e.type}`; }
  return '3.5 號 ' + kind;
}
function colorTip(spot, c, t) {
  const m = moonInfo(spot, t), light = m.up ? m.illum : 0, sun = SunCalc.getTimes(new Date(t), spot.lat, spot.lon), twi = [sun.sunset, sun.sunrise].some(x => x && Math.abs(t - x.getTime()) < 75 * 60e3);
  let tip = twi ? '橘布金底（天色轉換時最顯眼）' : light > .5 ? '金底或銀底、自然色（月光亮，用反光）' : light > .15 ? '粉布金底、紅底（中等月光）' : '紅底、紫布、夜光（暗夜，用剪影與夜光）';
  const mine = S.catches.filter(x => { const se = S.sessions.find(y => y.id === x.sessionId); return se && se.spotId === spot.id && x.color; });
  if (mine.length >= 2) { const cnt = {}; mine.forEach(x => cnt[x.color] = (cnt[x.color] || 0) + 1); const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]; tip += `；你在這裡用「${top[0]}」中過 ${top[1]} 隻`; }
  return tip;
}
function tactics(s, c, hs, g) {
  const pl = plan(s), now = Date.now(), st = winStart(), t0 = (now > st && now < st + S.opts.hours * 3600e3) ? now : (g && hs[g.s] ? hs[g.s].t : st + 3600e3);
  const windy = c && c.ws >= 6, h0 = hs.find(h => Math.abs(h.t - t0) < 3600e3) || hs[0];
  const tide = tideExtremes(s), rate = t => { const a = tideAt(tide.ex, t - 1800e3).h, b = tideAt(tide.ex, t + 1800e3).h; return a == null || b == null ? 0 : Math.abs(b - a); };
  const rmax = Math.max(.01, ...hs.map(h => rate(h.t))), moving = rate(t0) / rmax > .45;
  const mine = S.catches.filter(x => { const se = S.sessions.find(y => y.id === x.sessionId); return se && se.spotId === s.id; });
  const zs = pl.zones.map(z => {
    const T = ZT[z.t] || ZT['開闊水面'], D = DEPTH[z.depth || '中'];
    let fit = T.move === 'flow' ? (moving ? 3 : 1) : T.move === 'slack' ? (moving ? 1 : 3) : 2;
    if (c && c.moonLight > .5 && z.depth === '深') fit += 1; if (windy && z.depth === '淺') fit -= 1;
    const hits = mine.filter(x => x.zone === z.k).length; fit += Math.min(2, hits * .5);
    const ok = hs.map(h => T.move === 'flow' ? rate(h.t) / rmax > .45 : T.move === 'slack' ? rate(h.t) / rmax < .35 : h.v >= 60);
    let bs = -1, bl = 0; for (let i = 0, run = 0; i < ok.length; i++) { run = ok[i] ? run + 1 : 0; if (run > bl) { bl = run; bs = i - run + 1; } }
    const win = bl ? `${hm(new Date(hs[bs].t))}–${hm(new Date(hs[bs + bl - 1].t + 3600e3))}` : '整個時段';
    return { z, T, D, fit, hits, win, egi: egiFor(D[1], windy) };
  });
  const main = zs.slice().sort((a, b) => b.fit - a.fit)[0];
  const notes = [];
  if (c) {
    if (windy) notes.push(`風 ${c.ws.toFixed(0)} m/s：換重一級、竿尖壓低貼水面，拋向上風側 15° 讓線不被吹成大弧`);
    else if (c.ws < 2) notes.push('幾乎無風：用淺場型慢沉，停頓拉長到 8 秒，軟絲會跟比較久');
    if (c.effHs > s.maxHs * .7) notes.push('浪偏大：只打港內或背浪側，站位離堤邊 2 m 以上');
    if (c.sst != null) notes.push(c.sst >= 22 ? `水溫 ${c.sst.toFixed(1)}°C：活性好，可用連抽快速搜索` : `水溫 ${c.sst.toFixed(1)}°C 偏低：動作放慢、停頓拉長`);
  }
  const mo = +S.opts.date.slice(5, 7);
  notes.push(mo >= 3 && mo <= 6 ? '春季產卵期：大隻靠岸、偏好淺場與藻場，3.5 號為主，抱了先等 2 秒再揚竿' : mo >= 9 && mo <= 11 ? '秋季新子季：數量多但小隻，2.5–3.0 號、快抽，練手感最佳時期' : '冬季低溫期：軟絲退到深處，以深水區與港內燈下為主，3.5 號深場型慢攻');
  const flow = [];
  if (g && hs[g.s]) {
    const gs = hs[g.s].t, ge = hs[g.e].t + 3600e3;
    flow.push([gs - 1800e3, '到場', '先看浪與退路、確認危險點；' + (zs.length ? '第一投打 ' + (zs.find(x => x.z.t === '深水區') || zs[zs.length - 1]).z.k + ' 區，數秒確認水深' : '先試拋確認水深')]);
    flow.push([gs, '黃金時段開始', `主攻 ${main ? main.z.k + ' 區（' + main.z.t + '）' : '前方'}，${main ? main.egi : ''}`]);
    for (const e of tide.ex.filter(e => e.t > gs && e.t < ge)) { const fz = zs.find(x => x.T.move === 'slack') || zs.find(x => x.T.move === 'any'); flow.push([e.t, e.type === 'H' ? '滿潮平潮' : '乾潮平潮', `水流停，換到 ${fz ? fz.z.k + ' 區' : '深處'} 慢攻、換顏色`]); const mz = zs.find(x => x.T.move === 'flow'); if (mz) flow.push([e.t + 3600e3, e.type === 'H' ? '開始退潮' : '開始漲潮', `水重新流動，回 ${mz.z.k} 區（${mz.z.t}）`]); }
    flow.push([ge, '黃金時段結束', '活性下降，可以收竿或改深水區長停']);
    flow.sort((a, b) => a[0] - b[0]);
  }
  return { zs, main, notes, flow, color: colorTip(s, c, t0), moving, h0, mine };
}
let pMap, pLayers, pEdit = null, pSpot = null;
function openPage(id) {
  const s = S.spots.find(x => x.id === id); if (!s) return;
  pSpot = s; pEdit = null;
  const r = S.fc ? score(s) : null, c = r && r.c, hs = r ? hourly(s) : [], g = golden(hs), pl = plan(s);
  const parts = [['安全', 30, 'mint'], ['海況', 25, 'sky'], ['中魚', 25, 'pink'], ['操作', 15, 'peach'], ['交通', 5, 'lav']];
  const sl = stripList(), si = sl.findIndex(x => x.s.id === s.id), prev = sl[(si - 1 + sl.length) % sl.length], next = sl[(si + 1) % sl.length];
  $('page').innerHTML = `<div class="pMapWrap"><div id="pMap"></div>
    <button class="fab back" data-closepage aria-label="返回">${ic('back', 22)}</button>
    ${sl.length > 1 && si >= 0 ? `<button class="fab pPrev" data-page="${prev.s.id}" aria-label="上一個釣場">‹</button><button class="fab pNext" data-page="${next.s.id}" aria-label="下一個釣場">›</button>` : ''}
    <button class="fab layer" id="pLayerBtn" aria-label="切換圖層">${ic('layers', 20)}</button>
    ${c ? `<div class="hud"><div>${arrow((c.wd ?? 0) + 180, 26, '#2f6f9c')}<span>${dirName(c.wd)}風<br><b>${c.ws < 3 ? c.ws.toFixed(1) : c.ws.toFixed(0)} m/s</b></span></div><div>${arrow((c.wdir ?? 0) + 180, 26, '#2f8a68')}<span>${dirName(c.wdir)}浪<br><b>${c.effHs.toFixed(1)} m</b></span></div></div>` : ''}
    <div class="mapTag ${pl.confirmed ? 'ok' : ''}" id="mapTag">${pl.confirmed ? '已依現場調整' : pl.pending ? '讀衛星影像，自動規劃中…' : '衛星判讀・到現場可微調'}</div>
  </div>
  <div class="strip" id="strip">${sl.map(x => `<button class="sChip ${x.s.id === s.id ? 'on' : ''}" data-page="${x.s.id}"><i class="${x.r ? (x.r.gate ? 'pink' : grade(x.r.total)) : 'sky'}">${x.r ? (x.r.gate ? '✕' : x.r.total) : '·'}</i>${esc(x.s.name)}</button>`).join('')}</div>
  <div class="pBody">
    <div class="pTitle"><div><div class="eyebrow dark">${esc(s.area)}・${s.wild ? '野場' : esc(s.type)}・面向${dirName(s.facing)}</div><h1>${s.secret ? '<span class="veg">🥬</span>' : ''}${esc(s.name)}</h1><button class="secretBtn ${s.secret ? 'on' : ''}" data-secret="${s.id}">${s.secret ? '🥬 私藏菜園' : '＋ 標為私藏菜園'}</button></div>${r && !r.gate ? ring(r.total, 76) : ''}</div>
    ${r && r.gate ? `<div class="warn">今天不建議：${r.reasons.map(esc).join('；')}</div>` : ''}
    <div class="editBar" id="editBar"><button class="btn sm light" id="editPlan">${ic('edit', 16)} 調整站位與攻略區</button></div>
    ${tacticsHTML(s, c, hs, g)}
    ${g ? `<div class="gold"><div><div class="eyebrow dark">這裡的黃金時段</div><div class="gTime">${hm(new Date(hs[g.s].t))} – ${hm(new Date(hs[g.e].t + 3600e3))}</div></div><div class="gWhy">${esc(goldWhy(hs, g))}</div></div>` : ''}
    ${hs.length ? `<div class="panel"><div class="pHead">每小時出釣指數</div><div class="hours">${hs.map((h, i) => `<div class="hr ${g && i >= g.s && i <= g.e ? 'g' : ''}"><span class="hT">${pad(new Date(h.t).getHours())}</span><div class="hBar"><i class="${grade(h.v)}" style="height:${Math.max(6, h.v)}%"></i></div><b>${h.v}</b>${arrow((h.wd ?? 0) + 180, 16, '#8f9bc7')}<span class="hS">${h.hs.toFixed(1)}<small>m</small></span><span class="hTide">${h.rising ? '漲' : '退'}</span></div>`).join('')}</div></div>` : ''}
    ${r ? `<div class="panel"><div class="pHead">分數組成</div>${parts.map(([n, m, col], i) => `<div class="bar"><span>${n}</span><div><i style="width:${r.parts[i] / m * 100}%;background:var(--${col}D)"></i></div><span>${r.parts[i]}/${m}</span></div>`).join('')}</div>` : ''}
    ${s.note ? `<div class="panel soft">${esc(s.note)}</div>` : ''}
    <div class="row2"><a class="btn" href="${gmap(s)}">${ic('nav', 18)} 導航</a><button class="btn pink" data-startat="${s.id}">在這裡開始釣</button></div>
  </div>`;
  $('page').classList.add('on'); document.body.classList.add('noscroll'); $('page').scrollTop = 0;
  setTimeout(() => { drawPlanMap(s, c); const on = $('strip').querySelector('.on'); if (on) $('strip').scrollLeft = on.offsetLeft - 18; }, 60);
  if (pl.pending) autoFor(s).then(ok => { if (pSpot !== s) return; if (ok) openPage(s.id); else { $('mapTag').textContent = '找不到岸線，請手動放站位與攻略區'; } }).catch(() => { if (pSpot === s) $('mapTag').textContent = '衛星影像讀取失敗，請手動放置'; });
}
function tacticsHTML(s, c, hs, g) {
  const pl = plan(s); if (!pl.zones.length) return `<div class="panel soft">${pl.pending ? '正在讀衛星影像找攻略區…' : '還沒有攻略區，按上方「調整站位與攻略區」手動放置。'}</div>`;
  const T = tactics(s, c, hs, g), ZC = { A: 'zA', B: 'zB', C: 'zC' };
  return `${T.main ? `<div class="nowCard"><div class="nowTag">${T.moving ? '潮水正在動' : '潮水較緩'}・現在主攻</div><div class="nowMain"><span class="zk ${ZC[T.main.z.k]}">${T.main.z.k}</span><div><b>${T.main.T.ic} ${esc(T.main.z.t)}</b><span>${T.main.D[0]}・${esc(T.main.egi)}・${T.main.D[2]}</span></div></div><div class="nowColor">🎨 ${esc(T.color)}</div></div>` : ''}
  <div class="secH"><h2>攻略區</h2><span class="soft" style="font-size:12px">水深為衛星水色推估</span></div>
  ${T.zs.map(x => `<details class="zCard ${x === T.main ? 'main' : ''}" ${x === T.main ? 'open' : ''}><summary><span class="zk ${ZC[x.z.k]}">${x.z.k}</span><div class="zH"><b>${x.T.ic} ${esc(x.z.t)}${x.hits ? `<em class="hitTag">你中過 ${x.hits} 隻</em>` : ''}</b><span>${x.z.dist ? '約 ' + x.z.dist + ' m・' : ''}${x.z.brg != null ? dirName(x.z.brg) + '方・' : ''}${x.D[0]}</span></div><i>›</i></summary>
    <div class="zBody"><p>${x.T.why}</p><div class="zGrid"><div><small>木蝦</small><b>${esc(x.egi)}</b></div><div><small>沉底</small><b>${x.D[2]}</b></div><div><small>最佳時間</small><b>${x.win}</b></div></div><p class="zAct">🎣 ${x.T.act}</p></div></details>`).join('')}
  ${T.flow.length ? `<h2>今晚攻略流程</h2><div class="flow">${T.flow.map(f => `<div class="fl"><b>${hm(new Date(f[0]))}</b><div><span>${f[1]}</span><small>${esc(f[2])}</small></div></div>`).join('')}</div>` : ''}
  ${T.notes.length ? `<h2>現場要點</h2><div class="panel tips">${T.notes.map(n => `<p>💡 ${esc(n)}</p>`).join('')}</div>` : ''}
  ${T.mine.length ? `<div class="panel"><div class="pHead">你在這裡的戰績</div><b style="font-size:22px">${T.mine.length} 隻</b>・最大 ${Math.max(...T.mine.map(x => x.weight || 0))} g</div>` : ''}
  <div class="legend"><span><i class="lg st"></i>站位</span><span><i class="lg za"></i>攻略區</span><span><i class="lg dg"></i>危險</span></div>`;
}
function drawPlanMap(s, c) {
  if (pMap) { pMap.remove(); pMap = null; }
  const st0 = plan(s).stand; pMap = L.map('pMap', { zoomControl: false }).setView([st0.lat, st0.lon], 17);
  let sat = true, layer = tileLayer(true).addTo(pMap);
  $('pLayerBtn').onclick = () => { pMap.removeLayer(layer); sat = !sat; layer = tileLayer(sat).addTo(pMap); };
  pLayers = L.layerGroup().addTo(pMap);
  renderPlan(s, c);
  pMap.on('click', async e => {
    if (!pEdit) return;
    const pl = JSON.parse(JSON.stringify(plan(s))), p = { lat: e.latlng.lat, lon: e.latlng.lng };
    if (pEdit === 'stand') pl.stand = p; else if (pEdit === 'danger') pl.danger.push(p); else { const z = pl.zones.find(z => z.k === pEdit); Object.assign(z, p); }
    pl.confirmed = true; s.plan = pl; await DB.put('spots', s); renderPlan(s, c); toast('已更新位置');
  });
}
function renderPlan(s, c) {
  pLayers.clearLayers(); const pl = plan(s);
  if (pl.zones.length) { const fan = [[pl.stand.lat, pl.stand.lon]], bs = pl.zones.map(z => brg(pl.stand, z)), c0 = bs[0], spread = Math.max(30, ...bs.map(b => Math.abs(((b - c0) % 360 + 540) % 360 - 180))) + 12; for (let d = -spread; d <= spread; d += spread / 6) fan.push(mOff(pl.stand.lat, pl.stand.lon, c0 + d, 95)); L.polygon(fan, { color: '#fffdf9', weight: 1, fillColor: '#fffdf9', fillOpacity: .16, dashArray: '4 4' }).addTo(pLayers); }
  const col = { A: '#ff4f7b', B: '#2f9bff', C: '#9b6bff' };
  pl.zones.forEach(z => {
    L.circle([z.lat, z.lon], { radius: 18, color: col[z.k], weight: 3, fillColor: col[z.k], fillOpacity: .45 }).addTo(pLayers);
    L.marker([z.lat, z.lon], { icon: L.divIcon({ className: '', html: `<div class="zLab" style="background:${col[z.k]}">${z.k}<small>${esc(z.t || '')}</small></div>`, iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(pLayers);
    L.polyline([[pl.stand.lat, pl.stand.lon], [z.lat, z.lon]], { color: '#fffdf9', weight: 2, opacity: .8, dashArray: '2 6' }).addTo(pLayers);
  });
  pl.danger.forEach((d, i) => L.marker([d.lat, d.lon], { icon: L.divIcon({ className: '', html: '<div class="dLab">!</div>', iconSize: [28, 28], iconAnchor: [14, 14] }) }).on('click', async () => { if (pEdit !== 'danger') return; pl.danger.splice(i, 1); s.plan = pl; await DB.put('spots', s); renderPlan(s, c); }).addTo(pLayers));
  L.marker([pl.stand.lat, pl.stand.lon], { icon: L.divIcon({ className: '', html: '<div class="stLab">站</div>', iconSize: [34, 34], iconAnchor: [17, 17] }) }).addTo(pLayers);
  if (c && c.wdir != null) {
    const from = mOff(pl.stand.lat, pl.stand.lon, c.wdir, 150), to = mOff(pl.stand.lat, pl.stand.lon, c.wdir, 60);
    L.polyline([from, to], { color: '#c4e8d8', weight: 5, opacity: .95 }).addTo(pLayers);
    L.marker(to, { icon: L.divIcon({ className: '', html: `<div style="transform:rotate(${c.wdir + 180}deg)">${arrow(0, 26, '#c4e8d8')}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }) }).addTo(pLayers);
  }
}
const brg = (a, b) => { const y = (b.lon - a.lon) * Math.cos(a.lat * Math.PI / 180), x = b.lat - a.lat; return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360; };
function editPlanUI() {
  const keys = [['stand', '站位'], ['A', 'A 區'], ['B', 'B 區'], ['C', 'C 區'], ['danger', '危險點']];
  $('editBar').innerHTML = `<div class="eyebrow dark" style="margin-bottom:6px">先選要放的項目，再點地圖上的位置（再點一次危險點可刪除）</div><div class="chips wrap">${keys.map(([k, n]) => `<button class="chip ${pEdit === k ? 'on' : ''}" data-pedit="${k}">${n}</button>`).join('')}<button class="chip" data-pdone>完成</button><button class="chip" data-preset>從站位重新自動判斷</button></div>`;
}
function closePage() { $('page').classList.remove('on'); document.body.classList.remove('noscroll'); pEdit = null; if (S.view === 'today') rToday(); if (S.view === 'map') rMap(); }
/* ---------- 記錄 ---------- */
const SPECIES = [['軟絲', 'pink'], ['花枝', 'peach'], ['透抽', 'sky'], ['小管', 'lav'], ['章魚', 'lemon'], ['其他', 'mint']];
const WEIGHTS = [['300 g 以下', 200], ['300–500 g', 400], ['500–800 g', 650], ['800 g–1 kg', 900], ['1–1.5 kg', 1250], ['1.5 kg 以上', 1700]];
const COLORS = ['橘', '粉紅', '紅底', '金底', '夜光', '自然色'];
const TECH = ['連抽', '慢抽', '拖底', '長停'], LAYER = ['表層', '中層', '底層'];
const active = () => S.sessions.find(s => !s.end);
/* ---------- 遊戲化：稀有度、經驗值、等級、成就 ---------- */
const RAR = [['N', 0, 20, '小隻也算數', 'sky'], ['R', 300, 40, '不錯的尺寸', 'mint'], ['SR', 700, 80, '大物！', 'lav'], ['SSR', 1200, 150, '傳說級巨無霸', 'lemon']];
const rarity = c => { let r = RAR[0]; for (const x of RAR) if ((c.weight || 0) >= x[1]) r = x; return r; };
const catchXP = c => Math.round(rarity(c)[2] * (c.species === '軟絲' ? 1 : .6));
const TITLES = ['見習釣手', '木蝦學徒', '夜釣常客', '堤防職人', '礁岸行者', '軟絲獵人', '潮汐解讀者', '木蝦達人', '東北角傳說', '軟絲之王'];
const LV = [0, 60, 160, 320, 540, 840, 1240, 1760, 2420, 3240, 4300];
function xpTotal() { const ended = S.sessions.filter(x => x.end); return ended.length * 10 + ended.filter(x => !S.catches.some(c => c.sessionId === x.id)).length * 5 + S.catches.reduce((a, c) => a + catchXP(c), 0) + earned().length * 30; }
function level(xp) { let l = 0; while (l < LV.length - 1 && xp >= LV[l + 1]) l++; const a = LV[l], b = LV[l + 1] || a + 1500; return { lv: l + 1, title: TITLES[Math.min(l, TITLES.length - 1)], cur: xp - a, need: b - a, xp }; }
const sessOf = c => S.sessions.find(y => y.id === c.sessionId), spotOf = c => { const x = sessOf(c); return x && S.spots.find(y => y.id === x.spotId); };
const perSess = () => S.sessions.map(x => S.catches.filter(c => c.sessionId === x.id));
const ACH = [
  ['aori', '軟絲收集家', '🦑', '累積軟絲', () => S.catches.filter(c => c.species === '軟絲').length, [1, 10, 50], '隻'],
  ['big', '巨物獵人', '🏆', '單隻最大重量', () => S.catches.reduce((m, c) => Math.max(m, c.weight || 0), 0), [700, 1200, 1800], 'g'],
  ['night', '一晚爆桶', '🪣', '單場最多', () => Math.max(0, ...perSess().map(a => a.length)), [3, 5, 10], '隻'],
  ['go', '出擊老手', '🚀', '出釣次數', () => S.sessions.filter(x => x.end).length, [3, 15, 50], '場'],
  ['scout', '踩點達人', '🗺️', '去過的釣場', () => new Set(S.sessions.map(x => x.spotId)).size, [3, 8, 15], '個'],
  ['veg', '菜園農夫', '🥬', '在私藏菜園中魚', () => S.catches.filter(c => (spotOf(c) || {}).secret).length, [1, 5, 20], '隻'],
  ['wild', '野場開拓者', '⛰️', '在野場中魚', () => S.catches.filter(c => (spotOf(c) || {}).wild).length, [1, 5, 20], '隻'],
  ['zone', '攻略命中', '🎯', '在攻略區中魚', () => S.catches.filter(c => c.zone && c.zone !== '其他').length, [1, 10, 30], '隻'],
  ['gold', '黃金時段', '⏰', '黃金時段內中魚', () => S.catches.filter(c => c.gold).length, [1, 10, 30], '隻'],
  ['owl', '夜貓子', '🦉', '凌晨 0–4 點中魚', () => S.catches.filter(c => new Date(c.t).getHours() < 4).length, [1, 5, 15], '隻'],
  ['color', '色彩學家', '🎨', '中過魚的顏色數', () => new Set(S.catches.map(c => c.color).filter(Boolean)).size, [2, 4, 6], '色'],
  ['dex', '圖鑑收藏', '📖', '釣過的魚種', () => new Set(S.catches.map(c => c.species)).size, [2, 4, 6], '種'],
  ['area', '全區制霸', '👑', '有釣獲的區域', () => new Set(S.catches.map(c => (spotOf(c) || {}).area).filter(Boolean)).size, [2, 3, 4], '區'],
  ['back', '不放棄', '💪', '空軍後下一場就中', () => { const e = S.sessions.filter(x => x.end).sort((a, b) => a.start - b.start); return e.filter((x, i) => i && !S.catches.some(c => c.sessionId === e[i - 1].id) && S.catches.some(c => c.sessionId === x.id)).length; }, [1, 3, 5], '次'],
  ['season', '四季釣人', '🍂', '有釣獲的月份', () => new Set(S.catches.map(c => new Date(c.t).getMonth())).size, [2, 4, 8], '個月']
];
const MEDAL = ['', '🥉', '🥈', '🥇'], TIERN = ['', '銅', '銀', '金'];
const achTier = a => { const v = a[4](); return { v, t: a[5].filter(x => v >= x).length }; };
const earned = () => ACH.flatMap(a => { const { t } = achTier(a); return Array.from({ length: t }, (_, i) => a[0] + ':' + (i + 1)); });
function achGrid(list) {
  return `<div class="achs">${list.map(a => { const { v, t } = achTier(a), nx = a[5][t], pv = t ? a[5][t - 1] : 0; return `<div class="ach t${t}"><div class="achI">${a[2]}<em>${MEDAL[t]}</em></div><div class="achB"><b>${a[1]}${t ? `<small>${TIERN[t]}</small>` : ''}</b><span>${a[3]}</span>${nx != null ? `<div class="achP"><i style="width:${Math.min(100, (v - pv) / (nx - pv) * 100)}%"></i></div><span class="achN">${Math.min(v, nx)} / ${nx} ${a[6]}・下一階 ${TIERN[t + 1]}</span>` : `<span class="achN max">已滿階 ✦ ${v} ${a[6]}</span>`}</div></div>`; }).join('')}</div>`;
}
const nearAch = n => ACH.map(a => { const { v, t } = achTier(a), nx = a[5][t], pv = t ? a[5][t - 1] : 0; return { a, p: nx == null ? -1 : (v - pv) / (nx - pv) }; }).filter(x => x.p >= 0).sort((x, y) => y.p - x.p).slice(0, n).map(x => x.a);
function lvCard(compact) {
  const L0 = level(xpTotal());
  return `<div class="lvCard${compact ? ' sm' : ''}"><div class="lvBadge">Lv.${L0.lv}</div><div class="lvInfo"><b>${L0.title}</b><div class="xpBar"><i style="width:${Math.min(100, L0.cur / L0.need * 100)}%"></i></div><span>${L0.cur} / ${L0.need} XP・總經驗 ${L0.xp}</span></div></div>`;
}
const SQUID = col => `<svg viewBox="0 0 120 150" width="132" height="165" aria-hidden="true"><ellipse cx="60" cy="62" rx="44" ry="54" fill="${col}" opacity=".55"/><path d="M60 8c22 0 34 26 34 54s-12 46-34 46-34-18-34-46S38 8 60 8z" fill="#fffdf9"/><path d="M60 8c22 0 34 26 34 54s-12 46-34 46-34-18-34-46S38 8 60 8z" fill="${col}" opacity=".9"/><circle cx="48" cy="80" r="6" fill="#3b3432"/><circle cx="72" cy="80" r="6" fill="#3b3432"/><circle cx="50" cy="78" r="2" fill="#fff"/><circle cx="74" cy="78" r="2" fill="#fff"/><path d="M53 92q7 6 14 0" stroke="#3b3432" stroke-width="3" fill="none" stroke-linecap="round"/>${[36, 46, 56, 66, 76, 86].map((x, i) => `<path d="M${x} 104q${i % 2 ? 6 : -6} 18 0 34" stroke="${col}" stroke-width="7" fill="none" stroke-linecap="round"/>`).join('')}</svg>`;
function reveal(c, beforeXP, beforeBadges) {
  const r = rarity(c), L1 = level(beforeXP), L2 = level(xpTotal()), gain = L2.xp - beforeXP;
  const nb = earned().filter(k => !beforeBadges.includes(k)).map(k => { const [id, t] = k.split(':'), a = ACH.find(x => x[0] === id); return [a, +t]; });
  const el = document.createElement('div'); el.className = 'reveal r' + r[0];
  el.innerHTML = `<div class="rays"></div>${Array.from({ length: 26 }, (_, i) => `<i class="conf" style="left:${(i * 37) % 100}%;animation-delay:${(i % 7) * .08}s;background:var(--${MAC[i % 6]}D)"></i>`).join('')}
  <div class="rvIn"><div class="rvRar">${r[0]}</div>${SQUID(`var(--${r[4]}D)`)}<div class="rvT">${esc(c.species)}${c.weight ? `・${c.weight >= 1000 ? (c.weight / 1000).toFixed(2) + ' kg' : c.weight + ' g'}` : ''}</div><div class="rvS">${r[3]}</div>
  <div class="rvXP">+${gain} XP</div>${L2.lv > L1.lv ? `<div class="rvLv">升級！Lv.${L2.lv} ${L2.title}</div>` : ''}
  ${nb.map(([a, t]) => `<div class="rvBadge t${t}">${MEDAL[t]} ${a[2]} 成就「${a[1]}」${TIERN[t]}階達成！</div>`).join('')}
  <div class="rvTap">點一下繼續</div></div>`;
  document.body.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
  if (navigator.vibrate) navigator.vibrate(r[0] === 'N' ? 60 : [80, 60, 160]);
  el.onclick = () => { el.classList.remove('on'); setTimeout(() => el.remove(), 250); };
}
function quests(sess) {
  const cs = S.catches.filter(c => c.sessionId === sess.id), hrs = (Date.now() - sess.start) / 3600e3;
  return [['中第一隻', cs.length >= 1], ['中三隻', cs.length >= 3], ['釣到 700 g 以上', cs.some(c => (c.weight || 0) >= 700)], ['堅持 2 小時', hrs >= 2]];
}
let tick;
function snapshot(spot, t) {
  const fc = S.fc && S.fc.by[spot.id], out = { at: t };
  if (fc) {
    const ts = hoursOf(fc); let i = ts.findIndex(x => x > t) - 1; if (i < 0) i = 0;
    Object.assign(out, { ws: fc.w.wind_speed_10m[i], wd: fc.w.wind_direction_10m[i], gust: fc.w.wind_gusts_10m[i], hs: fc.m.wave_height[i], wdir: fc.m.wave_direction[i], tp: fc.m.wave_period[i], sst: fc.m.sea_surface_temperature[i] });
    const tide = tideExtremes(spot), ti = tideAt(tide.ex, t); out.tide = ti.phase; out.tideH = ti.h; out.tideSrc = tide.src;
  }
  const m = moonInfo(spot, t); out.moon = Math.round(m.illum * 100); out.moonUp = m.up;
  return out;
}
function rLog() {
  clearInterval(tick);
  const a = active();
  if (!a) {
    const eb = earned().length;
    $('logBody').innerHTML = `<h1 class="gameH">出擊</h1>${lvCard()}<button class="hit startBig" id="startBtn"><span>開始出擊<small>計時・記錄海況・累積經驗</small></span></button>
    <p class="foot" style="text-align:center">空軍也有 15 XP，空軍紀錄一樣會讓推薦變準。</p>
    <div class="secH"><h2>成就 <small class="soft">${eb} / ${ACH.length * 3} 階</small></h2></div>${achGrid(ACH.slice().sort((x, y) => achTier(y).t - achTier(x).t))}`;
    return;
  }
  const spot = S.spots.find(s => s.id === a.spotId) || { name: '?' };
  const cs = S.catches.filter(c => c.sessionId === a.id).sort((x, y) => y.t - x.t);
  $('logBody').innerHTML = `<div class="top"><div><div class="hello">釣魚中</div><h1 style="font-size:26px">${esc(spot.name)}</h1></div><button class="round" id="endBtn" aria-label="結束" style="font-size:15px;width:auto;padding:0 16px;border-radius:99px">結束</button></div>
  <div class="timer"><div class="t" id="clock">0:00</div><div class="s">已中 ${cs.length} 隻・本場 +${10 + cs.reduce((x, c) => x + catchXP(c), 0)} XP・${esc(snapshot(spot, Date.now()).tide || '')}</div></div>
  <button class="hit" id="hitBtn"><span>中了！<small>點一下開獎</small></span></button>
  <div class="quests">${quests(a).map(([n, d]) => `<span class="${d ? 'done' : ''}">${d ? '✓' : '○'} ${n}</span>`).join('')}</div>
  <div class="secH"><h2>快解鎖的成就</h2></div>${achGrid(nearAch(3))}
  ${cs.length ? `<div class="card">${cs.map((c, i) => { const sp = SPECIES.find(x => x[0] === c.species); return `<div class="catchRow" data-catch="${c.id}"><span class="num rar${rarity(c)[0]}">${rarity(c)[0]}</span><div style="flex:1"><b>${esc(c.species)}${c.wLabel ? '・' + esc(c.wLabel) : c.weight ? '・' + c.weight + ' g' : ''}</b><span>${hm(new Date(c.t))}・${esc(egiName(c.egiId))} ${esc(c.color || '')}</span></div><span style="color:var(--mute)">›</span></div>`; }).join('')}</div>` : ''}
  <button class="btn light" id="waterBtn">水色：${esc(a.clarity || '點選')}</button>`;
  const upd = () => { const m = Math.floor((Date.now() - a.start) / 60000); const el = $('clock'); if (el) el.textContent = `${Math.floor(m / 60)}:${pad(m % 60)}`; };
  upd(); tick = setInterval(upd, 15000);
}
const egiName = id => { const e = S.egis.find(x => x.id === id); return e ? `${e.size} ${e.type.replace('型', '')}` : ''; };
function startSheet() {
  const ranked = S.spots.filter(s => s.enabled).map(s => ({ s, r: S.fc ? score(s) : null })).sort((a, b) => (b.r?.total || 0) - (a.r?.total || 0));
  openSheet(`<div class="sh">在哪裡釣？</div><button class="btn mint" id="nearBtn">用目前位置找最近的釣場</button>
  <div class="list" style="margin-top:12px">${ranked.map(({ s }, i) => `<button class="li" data-start="${s.id}"><span class="dotc ${MAC[i % MAC.length]}"></span><span class="nm">${esc(s.name)}<small>${esc(s.area)}</small></span><i>›</i></button>`).join('')}</div>
  <button class="btn ghost" data-close>取消</button>`);
}
async function startAt(id) {
  const spot = S.spots.find(s => s.id === id), now = Date.now();
  if (!S.fc || S.fc.date !== ymd(new Date())) { const keep = S.opts.date; S.opts.date = ymd(new Date()); try { await fetchForecast(false); } catch (e) { } S.opts.date = keep; }
  const ss = { id: uid(), spotId: id, start: now, end: null, snap: snapshot(spot, now) };
  await DB.put('sessions', ss); S.sessions.push(ss); closeSheet(); toast('開始計時，祝爆桶！'); rLog();
}
let F = {};
function catchSheet() {
  const last = [...S.catches].sort((a, b) => b.t - a.t)[0] || {};
  F = { zone: '', species: '軟絲', w: null, egiId: last.egiId || S.egis[0]?.id, color: last.color || '', tech: last.tech || '連抽', layer: last.layer || '底層' };
  const recentColors = [...new Set([...S.catches.map(c => c.color).filter(Boolean).reverse(), ...COLORS])].slice(0, 9);
  openSheet(`<div class="sh">記錄這一隻</div>
  <div class="step">1 ・ 什麼魚？</div><div class="grid3" data-f="species">${SPECIES.map(([n, col]) => `<button class="opt ${col}" data-v="${n}">${n}</button>`).join('')}</div>
  <div class="step">2 ・ 大概多重？（決定稀有度）</div><div class="grid3" data-f="w">${WEIGHTS.map(([n], i) => `<button class="opt" data-v="${i}">${n}</button>`).join('')}</div>
  <input class="inp" id="wExact" type="number" inputmode="numeric" placeholder="或輸入精確重量（g），可不填">
  ${(() => { const a = active(), sp = a && S.spots.find(x => x.id === a.spotId), zs = sp && sp.plan ? sp.plan.zones : []; return zs.length ? `<div class="step">在哪一區中的？（攻略會依你的戰績調整）</div><div class="grid4" data-f="zone">${zs.map(z => `<button class="opt z${z.k}" data-v="${z.k}">${z.k}<small>${esc(z.t || '')}</small></button>`).join('')}<button class="opt" data-v="其他">其他</button></div>` : ''; })()}
  <div class="step">3 ・ 用哪支木蝦？</div><div class="grid3" data-f="egiId">${S.egis.map(e => `<button class="opt" data-v="${e.id}">${esc(e.size)} 號<small>${esc(e.type)}</small></button>`).join('')}</div>
  <div class="step">4 ・ 顏色</div><div class="grid3" data-f="color">${recentColors.map(c => `<button class="opt" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
  <input class="inp" id="colorNew" placeholder="其他顏色，例：橘表布・紅底">
  <details style="margin-top:14px"><summary class="step" style="cursor:pointer">更多細節（選填）›</summary>
  <div class="step">跳法</div><div class="grid2" data-f="tech">${TECH.map(t => `<button class="opt" data-v="${t}">${t}</button>`).join('')}</div>
  <div class="step">水層</div><div class="grid3" data-f="layer">${LAYER.map(t => `<button class="opt" data-v="${t}">${t}</button>`).join('')}</div></details>
  <button class="btn" id="saveCatch" style="margin-top:18px;min-height:60px;font-size:19px">開獎！</button><button class="btn ghost" data-close>取消</button>`, body => {
    body.querySelectorAll('[data-f]').forEach(g => { const f = g.dataset.f; g.querySelectorAll('.opt').forEach(b => { if (String(F[f]) === b.dataset.v) b.classList.add('on'); }); });
  });
}
function goldAt(spot, t) { try { if (!S.fc || S.fc.date !== ymd(new Date(winStart()))) return null; const h = hourly(spot).find(h => t >= h.t && t < h.t + 3600e3); return h ? h.v >= 65 : null; } catch (e) { return null; } }
async function saveCatch() {
  const a = active(), spot = S.spots.find(s => s.id === a.spotId), now = Date.now();
  const exact = +$('wExact').value || null, wi = F.w != null ? WEIGHTS[+F.w] : null;
  const color = $('colorNew').value.trim() || F.color;
  const c = { id: uid(), sessionId: a.id, t: now, species: F.species, weight: exact || (wi ? wi[1] : null), wLabel: exact ? '' : (wi ? wi[0] : ''), egiId: F.egiId, color, tech: F.tech, layer: F.layer, tide: spot ? snapshot(spot, now).tide : '', zone: F.zone || '', gold: spot ? goldAt(spot, now) : null };
  const bx = xpTotal(), bb = earned();
  await DB.put('catches', c); S.catches.push(c); closeSheet(); rLog(); reveal(c, bx, bb);
  setTimeout(() => toast(`已記錄 ${c.species}`, '復原', async () => { await DB.del('catches', c.id); S.catches = S.catches.filter(x => x.id !== c.id); rLog(); toast('已刪除'); }), 300);
}
function catchEdit(id) {
  const c = S.catches.find(x => x.id === id);
  openSheet(`<div class="sh">${esc(c.species)}</div><div class="kv card"><span>時間</span><b>${hm(new Date(c.t))}</b><span>重量</span><b>${c.wLabel || (c.weight ? c.weight + ' g' : '—')}</b><span>木蝦</span><b>${esc(egiName(c.egiId))} ${esc(c.color)}</b><span>跳法</span><b>${esc(c.tech)}・${esc(c.layer)}</b><span>潮汐</span><b>${esc(c.tide)}</b></div>
  <button class="btn pink" data-delcatch="${c.id}">刪除這筆</button><button class="btn ghost" data-close>關閉</button>`);
}
function waterSheet() {
  openSheet(`<div class="sh">現場水色</div><div class="grid3">${[['清澈', 'sky'], ['微濁', 'lemon'], ['混濁', 'peach']].map(([n, c]) => `<button class="opt ${c}" data-water="${n}">${n}</button>`).join('')}</div><button class="btn ghost" data-close>取消</button>`);
}
function endSheet() {
  const a = active(), n = S.catches.filter(c => c.sessionId === a.id).length;
  openSheet(`<div class="sh">結束這次出釣？</div><div class="foot" style="margin-top:0">共 ${n} 隻，${((Date.now() - a.start) / 3600e3).toFixed(1)} 小時</div>
  <textarea class="inp" id="endNote" rows="3" placeholder="備註（選填）：例如 B 區有餌魚、20:00 後流變快">${esc(a.note || '')}</textarea>
  <button class="btn" id="endOk">結束並儲存</button><button class="btn ghost" data-close>繼續釣</button>`);
}

/* ---------- 我的 ---------- */
function rMe() {
  const ended = S.sessions.filter(s => s.end), hrs = ended.reduce((x, s) => x + (s.end - s.start) / 3600e3, 0);
  const zero = ended.filter(s => !S.catches.some(c => c.sessionId === s.id)).length;
  const best = S.catches.reduce((m, c) => Math.max(m, c.weight || 0), 0);
  const eb = earned(), spc = SPECIES.map(([n, col]) => { const cs = S.catches.filter(c => c.species === n); return { n, col, k: cs.length, best: cs.reduce((m, c) => Math.max(m, c.weight || 0), 0) }; });
  $('meStats').innerHTML = `${lvCard()}<h2>成就 <small class="soft">${eb.length}/${ACH.length * 3} 階</small></h2>${achGrid(ACH)}
  <h2>圖鑑</h2><div class="dex">${spc.map(x => `<div class="dx ${x.k ? x.col : 'none'}"><b>${x.k ? esc(x.n) : '？？？'}</b><span>${x.k ? `${x.k} 隻・最大 ${x.best ? (x.best >= 1000 ? (x.best / 1000).toFixed(1) + ' kg' : x.best + ' g') : '—'}` : '尚未遇見'}</span></div>`).join('')}</div>
  <h2>統計</h2><div class="stats"><div class="stat mint"><b>${ended.length}</b><span>出釣次數</span></div><div class="stat pink"><b>${S.catches.length}</b><span>總釣獲</span></div><div class="stat lemon"><b>${best ? (best >= 1000 ? (best / 1000).toFixed(1) + ' kg' : best + ' g') : '—'}</b><span>最大一隻</span></div><div class="stat sky"><b>${ended.length ? Math.round(zero / ended.length * 100) + '%' : '—'}</b><span>空軍率</span></div></div>`;
  const grp = key => { const m = {}; S.catches.forEach(c => { const k = key(c); if (k) m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 4); };
  const block = (t, arr, col) => arr.length ? `<div class="step">${t}</div>${arr.map(([k, v]) => `<div class="bar"><span>${esc(k)}</span><div><i style="width:${v / arr[0][1] * 100}%;background:var(--${col})"></i></div><span>${v}</span></div>`).join('')}` : '';
  $('meInsight').innerHTML = S.catches.length >= 3 ? `<h2>什麼最有效</h2><div class="card">${block('潮汐', grp(c => c.tide), 'mintD')}${block('顏色', grp(c => c.color), 'pinkD')}${block('跳法', grp(c => c.tech), 'skyD')}<p class="foot">樣本少時僅供參考。累積約 10 場後，「今天」的分數會用你的紀錄修正。</p></div>` : `<div class="card soft">記錄 3 隻以上，這裡會告訴你什麼潮汐、顏色、跳法最有效。</div>`;
  const hist = ended.sort((x, y) => y.start - x.start);
  $('meHist').innerHTML = hist.length ? `<div class="list">${hist.slice(0, 30).map((s, i) => { const sp = S.spots.find(x => x.id === s.spotId), n = S.catches.filter(c => c.sessionId === s.id).length, d = new Date(s.start); return `<button class="li" data-sess="${s.id}"><span class="num ${n ? MAC[i % MAC.length] : 'lemon'}">${n}</span><span class="nm">${esc(sp?.name || '已刪除的釣場')}<small>${d.getMonth() + 1}/${d.getDate()}・${((s.end - s.start) / 3600e3).toFixed(1)} 小時・${esc(s.snap?.tide || '')}</small></span><i>›</i></button>`; }).join('')}</div>` : `<div class="card soft">還沒有紀錄。到「記錄」按開始。</div>`;
}
function sessSheet(id) {
  const s = S.sessions.find(x => x.id === id), sp = S.spots.find(x => x.id === s.spotId), cs = S.catches.filter(c => c.sessionId === id).sort((a, b) => a.t - b.t), d = new Date(s.start);
  openSheet(`<div class="sh">${esc(sp?.name || '')}</div><div class="foot" style="margin-top:0">${d.getMonth() + 1}/${d.getDate()} ${hm(d)}–${hm(new Date(s.end))}</div>
  <div class="card">${cs.length ? cs.map(c => `<div class="catchRow"><span class="num ${(SPECIES.find(x => x[0] === c.species) || [0, 'mint'])[1]}">${hm(new Date(c.t)).slice(0, 2)}</span><div><b>${esc(c.species)}${c.wLabel ? '・' + esc(c.wLabel) : c.weight ? '・' + c.weight + ' g' : ''}</b><span>${hm(new Date(c.t))}・${esc(egiName(c.egiId))} ${esc(c.color || '')}・${esc(c.tide || '')}</span></div></div>`).join('') : '<span class="soft">空軍</span>'}</div>
  <div class="card kv"><span>浪</span><b>${s.snap?.hs ?? '—'} m ${dirName(s.snap?.wdir)}</b><span>風</span><b>${s.snap?.ws ?? '—'} m/s ${dirName(s.snap?.wd)}</b><span>月光</span><b>${s.snap?.moon ?? '—'}%</b><span>水色</span><b>${esc(s.clarity || '未記')}</b></div>
  ${s.note ? `<div class="card soft">${esc(s.note)}</div>` : ''}
  <button class="btn pink" data-delsess="${s.id}">刪除這次紀錄</button><button class="btn ghost" data-close>關閉</button>`);
}
function spotsSheet() {
  openSheet(`<div class="sh">釣場管理</div><div class="foot" style="margin-top:0">關掉的釣場不會出現在排名。點名稱可修改座標與安全門檻。</div>
  <div class="list">${S.spots.map(s => `<div class="li"><span class="nm" data-editspot="${s.id}" style="cursor:pointer">${esc(s.name)}<small>${esc(s.area)}・面向${dirName(s.facing)}・${esc(s.type)}</small></span><button class="sw ${s.enabled ? 'on' : ''}" data-tog="${s.id}" aria-label="啟用"></button></div>`).join('')}</div>
  <a class="btn light" href="#map" data-close>到地圖上點選新增野點</a>
  <label class="btn light">匯入釣點地圖（KML / GPX / GeoJSON）<input id="impSpots" type="file" accept=".kml,.gpx,.json,.geojson,application/vnd.google-earth.kml+xml,application/gpx+xml,application/json" hidden></label>
  <p class="foot">可匯入你從 Google 我的地圖（例如軟絲地圖）下載的 KML：在電腦版開地圖 → ⋮ → 下載 KML。匯入的點先以灰點顯示在地圖，點「加入我的釣場」才會評分。</p>
  <button class="btn ghost" data-close>完成</button>`);
}
const SPOT_F = [['name', '名稱', 'text'], ['area', '區域', 'text'], ['lat', '緯度', 'number'], ['lon', '經度', 'number'], ['facing', '面向海的方向（0 北、90 東、180 南、270 西）', 'number'], ['type', '類型（磯場／漁港／沙灘）', 'text'], ['maxHs', '可接受浪高（m）', 'number'], ['maxGust', '可接受陣風（m/s）', 'number'], ['access', '交通便利 1–5', 'number'], ['cwa', '氣象署潮汐地點關鍵字（例：瑞芳）', 'text'], ['note', '備註', 'text']];
const EGI_F = [['name', '型號', 'text'], ['size', '號數', 'text'], ['type', '沉降類型（標準型／淺場型／深場型）', 'text'], ['weight', '重量（g）', 'number'], ['sink', '沉速（秒/公尺）', 'number']];
function editSheet(store, id) {
  const o = S[store].find(x => x.id === id), fields = store === 'spots' ? SPOT_F : EGI_F;
  openSheet(`<div class="sh">${esc(o.name)}</div>${fields.map(([k, l, t]) => `<label class="f">${l}<input class="inp" data-ed="${store}" data-id="${id}" data-k="${k}" type="${t}" step="any" ${t === 'number' ? 'inputmode="decimal"' : ''} value="${esc(o[k])}"></label>`).join('')}
  ${store === 'egis' ? `<label class="f" style="display:flex;gap:10px;align-items:center"><input type="checkbox" data-ed="egis" data-id="${id}" data-k="verified" ${o.verified ? 'checked' : ''} style="width:24px;height:24px">規格已依包裝核對</label>` : `<a class="btn light" href="${gmap(o)}">在地圖上確認位置</a>`}
  <button class="btn" data-back="${store}">完成</button><button class="btn ghost" data-del="${store}" data-id="${id}">刪除</button>`);
}
function egisSheet() {
  openSheet(`<div class="sh">木蝦管理</div><div class="list">${S.egis.map((e, i) => `<button class="li" data-editegi="${e.id}"><span class="dotc ${MAC[i % MAC.length]}"></span><span class="nm">${esc(e.size)} 號 ${esc(e.type)}<small>${esc(e.name)}・${e.weight} g・${e.sink} 秒/m・${e.verified ? '已核對' : '待核對'}・中 ${S.catches.filter(c => c.egiId === e.id).length} 隻</small></span><i>›</i></button>`).join('')}</div>
  <button class="btn light" id="addEgi">新增木蝦</button><button class="btn ghost" data-close>完成</button>`);
}
function keySheet() {
  openSheet(`<div class="sh">氣象署潮汐金鑰</div><p class="soft">填入後，潮汐改用氣象署官方預報。金鑰只存在這支手機。</p>
  <input class="inp" id="cwaKey" type="password" autocomplete="off" placeholder="CWA-XXXXXXXX" value="${esc(S.opts.cwaKey || '')}">
  <button class="btn" id="saveKey">儲存並更新</button><a class="btn light" href="https://opendata.cwa.gov.tw/">申請金鑰（免費）</a><button class="btn ghost" data-close>關閉</button>`);
}
async function backupSheet() {
  const last = await DB.get('lastBackup');
  openSheet(`<div class="sh">備份與還原</div><p class="soft">上次備份：${last ? new Date(last).toLocaleDateString('zh-TW') : '從未備份'}。建議每週一次，存到「檔案」或 iCloud。</p>
  <button class="btn" id="expJson">完整備份</button><button class="btn light" id="expCsv">匯出釣獲表（Excel 可開）</button>
  <label class="btn light">從備份還原<input id="impFile" type="file" accept="application/json,.json" hidden></label><button class="btn ghost" data-close>關閉</button>`);
}

/* ---------- 路由與事件 ---------- */
const VIEWS = ['today', 'map', 'log', 'me'];
function show(v) {
  v = VIEWS.includes(v) ? v : 'today'; S.view = v;
  document.querySelectorAll('.view').forEach(e => e.classList.toggle('on', e.id === 'v-' + v));
  document.querySelectorAll('nav.tab a').forEach(a => a.classList.toggle('on', a.dataset.k === v));
  document.body.classList.toggle('mapMode', v === 'map');
  closeSheet(); ({ today: rToday, map: rMap, log: rLog, me: rMe })[v](); if (v !== 'map') window.scrollTo(0, 0);
  if ((v === 'today' || v === 'map') && S.fc && S.fc.n !== sig() && navigator.onLine) refresh(false);
}
const cur = () => (location.hash.slice(1) || 'today');
async function refresh(force) {
  $('refresh').classList.add('spin');
  try { const r = await fetchForecast(force); S.fcErr = false; if (r === 'stale') toast('目前抓不到新預報，顯示上次的資料'); else if (force) toast('已更新'); }
  catch (e) { S.fcErr = true; toast('更新失敗，請稍後再試'); }
  $('refresh').classList.remove('spin'); if (S.view === 'today') rToday(); if (S.view === 'map') rMap();
}
document.body.addEventListener('click', async e => {
  const t = e.target.closest('button,[data-editspot],[data-catch],a'); if (!t) return;
  const d = t.dataset;
  if (t.id === 'refresh') return refresh(true);
  if (d.day != null) { S.opts.date = addDays(ymd(new Date()), +d.day); saveOpts(); rToday(); return refresh(false); }
  if (d.time) { const tt = TIMES.find(x => x[0] === d.time); S.opts.start = tt[1]; S.opts.hours = tt[2]; saveOpts(); rToday(); return refresh(false); }
  if (d.page) return openPage(d.page);
  if (d.secret) { const s = S.spots.find(x => x.id === d.secret); s.secret = !s.secret; await DB.put('spots', s); toast(s.secret ? '🥬 已標為私藏菜園' : '已取消菜園標記'); return openPage(s.id); }
  if (d.area) { S.opts.area = d.area; saveOpts(); const y = scrollY; rToday(); scrollTo(0, y); return; }
  if (d.enable) { const s = S.spots.find(x => x.id === d.enable); s.enabled = true; await DB.put('spots', s); toast('已加入，正在更新預報'); await refresh(true); return mapCard(s, S.fc ? score(s) : null); }
  if (t.id === 'mapAdd') { addMode = !addMode; t.classList.toggle('on', addMode); toast(addMode ? '點地圖上的岸邊位置（長按地圖也可以新增）' : '已取消'); return; }
  if (t.id === 'newOk') { const s = await createSpot(+d.lat, +d.lon, $('newName').value.trim(), F.ntype, { secret: $('newSecret').checked }); closeSheet(); toast('已新增，正在讀衛星影像規劃…'); await refresh(true); return openPage(s.id); }
  if (d.closepage != null) return closePage();
  if (t.id === 'editPlan') { pEdit = 'A'; return editPlanUI(); }
  if (d.pedit) { pEdit = d.pedit; return editPlanUI(); }
  if (d.pdone != null) { pEdit = null; $('editBar').innerHTML = `<button class="btn sm light" id="editPlan">${ic('edit', 16)} 調整站位與攻略區</button>`; return; }
  if (d.preset != null) { toast('讀衛星影像中…'); try { const ok = await autoFor(pSpot, 150); toast(ok ? '已重新規劃' : '附近找不到岸線，請手動放置'); } catch (e) { toast('衛星影像讀取失敗'); } return openPage(pSpot.id); }
  if (d.startat) { closePage(); location.hash = 'log'; return startAt(d.startat); }
  if (t.id === 'mapLayer') { bigMap.removeLayer(bigLayer); bigSat = !bigSat; bigLayer = tileLayer(bigSat).addTo(bigMap); return; }
  if (t.id === 'mapLocate') { if (!navigator.geolocation) return; navigator.geolocation.getCurrentPosition(p => { bigMap.setView([p.coords.latitude, p.coords.longitude], 15); L.circleMarker([p.coords.latitude, p.coords.longitude], { radius: 8, color: '#fff', weight: 3, fillColor: '#2f6f9c', fillOpacity: 1 }).addTo(bigMap); }, () => toast('無法取得位置')); return; }
  if (d.close != null) return closeSheet();
  if (t.id === 'startBtn') return startSheet();
  if (d.start) return startAt(d.start);
  if (t.id === 'nearBtn') {
    if (!navigator.geolocation) return toast('這支手機無法取得位置');
    t.textContent = '定位中…';
    navigator.geolocation.getCurrentPosition(p => { const { latitude: la, longitude: lo } = p.coords; const near = S.spots.filter(s => s.enabled).map(s => ({ s, d: (s.lat - la) ** 2 + ((s.lon - lo) * Math.cos(la * Math.PI / 180)) ** 2 })).sort((a, b) => a.d - b.d)[0]; if (near) startAt(near.s.id); }, () => { t.textContent = '無法定位，請從清單選擇'; }, { timeout: 8000 });
    return;
  }
  if (t.id === 'hitBtn') return catchSheet();
  if (t.classList.contains('opt') && t.parentElement.dataset.f) { const f = t.parentElement.dataset.f; F[f] = t.dataset.v; t.parentElement.querySelectorAll('.opt').forEach(b => b.classList.toggle('on', b === t)); if (f === 'color') $('colorNew').value = ''; return; }
  if (t.id === 'saveCatch') return saveCatch();
  if (d.catch) return catchEdit(d.catch);
  if (d.delcatch) { const c = S.catches.find(x => x.id === d.delcatch); await DB.del('catches', c.id); S.catches = S.catches.filter(x => x.id !== c.id); closeSheet(); rLog(); toast('已刪除', '復原', async () => { await DB.put('catches', c); S.catches.push(c); rLog(); }); return; }
  if (t.id === 'waterBtn') return waterSheet();
  if (d.water) { const a = active(); a.clarity = d.water; await DB.put('sessions', a); closeSheet(); rLog(); return; }
  if (t.id === 'endBtn') return endSheet();
  if (t.id === 'endOk') { const a = active(); a.end = Date.now(); a.note = $('endNote').value.trim(); await DB.put('sessions', a); closeSheet(); rLog(); const lb = (await DB.get('lastBackup')) || 0; toast(Date.now() - lb > 7 * 864e5 ? '已儲存。記得到「我的」備份' : '已儲存，辛苦了！'); return; }
  if (d.sess) return sessSheet(d.sess);
  if (d.delsess) { if (t.textContent !== '確定刪除？再按一次') { t.textContent = '確定刪除？再按一次'; return; } await DB.del('sessions', d.delsess); for (const c of S.catches.filter(c => c.sessionId === d.delsess)) await DB.del('catches', c.id); S.sessions = S.sessions.filter(s => s.id !== d.delsess); S.catches = S.catches.filter(c => c.sessionId !== d.delsess); closeSheet(); rMe(); toast('已刪除'); return; }
  if (d.open) return ({ spots: spotsSheet, egis: egisSheet, key: keySheet, backup: backupSheet })[d.open]();
  if (d.tog) { const s = S.spots.find(x => x.id === d.tog); s.enabled = !s.enabled; await DB.put('spots', s); t.classList.toggle('on', s.enabled); return; }
  if (d.editspot) return editSheet('spots', d.editspot);
  if (d.editegi) return editSheet('egis', d.editegi);
  if (d.back) return d.back === 'spots' ? spotsSheet() : egisSheet();
  if (d.del) { if (t.textContent !== '確定刪除？再按一次') { t.textContent = '確定刪除？再按一次'; return; } await DB.del(d.del, d.id); S[d.del] = S[d.del].filter(x => x.id !== d.id); return d.del === 'spots' ? spotsSheet() : egisSheet(); }
  if (t.id === 'addSpot') { const s = { id: uid(), name: '新釣場', area: '自訂', lat: 25.15, lon: 121.75, facing: 0, type: '漁港', maxHs: 1.0, maxGust: 12, access: 3, cwa: '', note: '', enabled: true }; await DB.put('spots', s); S.spots.push(s); return editSheet('spots', s.id); }
  if (t.id === 'addEgi') { const x = { id: uid(), name: '新木蝦', size: '3.5', weight: 20, sink: 3, type: '標準型', colors: '', verified: false }; await DB.put('egis', x); S.egis.push(x); return editSheet('egis', x.id); }
  if (t.id === 'saveKey') { S.opts.cwaKey = $('cwaKey').value.trim(); await saveOpts(); closeSheet(); toast('已儲存'); return refresh(true); }
  if (t.id === 'expJson') return exportData('json');
  if (t.id === 'expCsv') return exportData('csv');
});
document.body.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.ed) { const o = S[el.dataset.ed].find(x => x.id === el.dataset.id); o[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value; await DB.put(el.dataset.ed, o); toast('已儲存'); }
  if (el.id === 'impSpots' && el.files[0]) {
    try {
      const txt = await el.files[0].text(), pts = parseSpots(txt);
      let n = 0;
      for (const p of pts) { if (S.spots.some(s => Math.abs(s.lat - p.lat) < 2e-4 && Math.abs(s.lon - p.lon) < 2e-4)) continue; await createSpot(p.lat, p.lon, p.name, /港/.test(p.name) ? '漁港' : '磯場', { enabled: false, note: p.desc || '', src: 'import' }); n++; }
      closeSheet(); toast(`匯入 ${n} 個釣點（灰點），到地圖點選加入`); location.hash = 'map'; if (S.view === 'map') rMap();
    } catch (err) { toast('匯入失敗：' + err.message); }
    el.value = '';
  }
  if (el.id === 'impFile' && el.files[0]) { try { await importData(el.files[0]); closeSheet(); toast('已還原備份'); rMe(); } catch (err) { toast('還原失敗：' + err.message); } el.value = ''; }
});
function parseSpots(txt) {
  const out = [], t = txt.trim();
  if (t.startsWith('{')) { const j = JSON.parse(t); for (const f of j.features || []) if (f.geometry && f.geometry.type === 'Point') out.push({ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], name: (f.properties && (f.properties.name || f.properties.Name)) || '匯入釣點' }); return out; }
  const x = new DOMParser().parseFromString(t, 'application/xml');
  if (x.querySelector('parsererror')) throw new Error('檔案格式看不懂');
  x.querySelectorAll('Placemark').forEach(p => { const c = p.querySelector('Point coordinates'); if (!c) return; const [lo, la] = c.textContent.trim().split(/[,\s]+/).map(Number); const nm = p.querySelector('name'), ds = p.querySelector('description'); if (isFinite(la) && isFinite(lo)) out.push({ lat: la, lon: lo, name: (nm ? nm.textContent.trim() : '匯入釣點').slice(0, 30), desc: ds ? ds.textContent.replace(/<[^>]+>/g, ' ').trim().slice(0, 200) : '' }); });
  x.querySelectorAll('wpt').forEach(w => { const nm = w.querySelector('name'); out.push({ lat: +w.getAttribute('lat'), lon: +w.getAttribute('lon'), name: nm ? nm.textContent.trim().slice(0, 30) : '匯入釣點' }); });
  if (!out.length) throw new Error('裡面沒有點位');
  return out.filter(p => p.lat > 21 && p.lat < 26.5 && p.lon > 118 && p.lon < 123);
}
addEventListener('hashchange', () => show(cur()));
addEventListener('resize', () => { if (S.view === 'today' && S.fc) { const b = ranked().find(x => !x.r.gate); if (b) drawTide($('tideSvg'), b.s); } });

(async () => {
  try { await load(); } catch (e) { $('boot').textContent = '無法使用本機資料庫（請不要用私密瀏覽）。'; return; }
  $('boot').remove();
  if (S.opts.start == null || !TIMES.some(t => t[1] === S.opts.start && t[2] === S.opts.hours)) { S.opts.start = 17; S.opts.hours = 10; }
  const cached = await DB.get('fc:' + S.opts.date); if (cached) S.fc = cached;
  show(active() ? 'log' : cur());
  if (navigator.onLine && !(S.fc && S.fc.n !== sig())) refresh(false);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
})();
})();
