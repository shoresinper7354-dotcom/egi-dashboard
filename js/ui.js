(() => {
'use strict';
const { winStart, sig, $, esc, pad, ymd, hm, uid, dirName, DB, S, load, saveOpts, addDays, fetchForecast, hoursOf, windowIdx, tideExtremes, tideAt, moonInfo, summarize, score, exportData, importData } = window.Core;
const MAC = ['mint', 'sky', 'lav', 'peach', 'lemon', 'pink'];
const gmap = s => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.lat + ',' + s.lon);

/* ---------- toast（可復原） ---------- */
function toast(msg, act, fn) {
  $('toastMsg').textContent = msg; $('toastAct').textContent = act || '';
  $('toastAct').onclick = () => { $('toast').classList.remove('on'); fn && fn(); };
  $('toast').classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.remove('on'), act ? 5000 : 2400);
}

/* ---------- 底部選單 ---------- */
function openSheet(html, onBind) { $('sheetBody').innerHTML = html; $('sheet').classList.add('on'); $('sheetBg').classList.add('on'); $('sheet').scrollTop = 0; onBind && onBind($('sheetBody')); }
function closeSheet() { $('sheet').classList.remove('on'); $('sheetBg').classList.remove('on'); }
$('sheetBg').onclick = closeSheet;

/* ---------- 時段選擇 ---------- */
const DAYS = [['今天', 0], ['明天', 1], ['後天', 2]];
const TIMES = [['傍晚', 16, 4], ['前半夜', 18, 6], ['整晚', 17, 10], ['後半夜', 0, 6], ['清晨', 4, 4]];
function dayOffset() { const d0 = new Date(ymd(new Date()) + 'T12:00'), d1 = new Date(S.opts.date + 'T12:00'); return Math.round((d1 - d0) / 864e5); }
function curTime() { return TIMES.find(t => t[1] === S.opts.start && t[2] === S.opts.hours) || TIMES[2]; }

/* ---------- 今天 ---------- */
function rToday() {
  const h = new Date().getHours();
  $('hello').textContent = (h < 11 ? '早安' : h < 17 ? '午安' : '晚安') + '・' + new Date().toLocaleDateString('zh-TW', { month: 'long', day: 'numeric', weekday: 'short' });
  const off = dayOffset();
  $('dayChips').innerHTML = DAYS.map(([n, o]) => `<button class="chip ${o === off ? 'on' : ''}" data-day="${o}">${n}</button>`).join('');
  const ct = curTime();
  $('timeChips').innerHTML = TIMES.map(t => `<button class="chip ${t === ct ? 'on' : ''}" data-time="${t[0]}">${t[0]}</button>`).join('');
  if (!S.fc) { $('answer').innerHTML = `<div class="card soft">還沒有預報資料，按右上角 ↻ 更新。</div>`; $('others').innerHTML = ''; return; }
  const src = S.fc.cwa && !S.fc.cwa.error ? '潮汐：氣象署' : '潮汐：模式推估';
  $('fcInfo').textContent = `預報更新於 ${new Date(S.fc.at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false })}・${src}${S.fc.cwa && S.fc.cwa.error ? '（氣象署失敗：' + S.fc.cwa.error + '）' : ''}`;
  const list = S.spots.filter(s => s.enabled).map(s => ({ s, r: score(s) })).filter(x => x.r).sort((a, b) => b.r.total - a.r.total);
  const ok = list.filter(x => !x.r.gate), bad = list.filter(x => x.r.gate);
  if (!ok.length) {
    $('answer').innerHTML = `<div class="ans no"><span class="badge">✕ 建議不要去</span><div class="where">今天休息</div><div class="why">所有釣場都沒通過安全門檻。</div></div>`;
  } else {
    const b = ok[0], c = b.r.c, cls = b.r.total >= 70 ? 'go' : b.r.total >= 55 ? 'wait' : 'no';
    const lab = { go: '✓ 可以出釣', wait: '! 謹慎出釣', no: '✕ 不太建議' }[cls];
    $('answer').innerHTML = `<div class="ans ${cls}"><span class="badge">${lab}・${b.r.total} 分</span>
      <div class="where">${esc(b.s.name)}</div><div class="why">${esc(reason(b))}</div>
      <div class="tiles">
        <div class="tile"><span>浪（近岸推估）</span><b>${c.effHs != null ? c.effHs.toFixed(1) + ' m' : '—'}</b></div>
        <div class="tile"><span>風</span><b>${dirName(c.wd)} ${c.ws != null ? (c.ws < 3 ? c.ws.toFixed(1) : c.ws.toFixed(0)) : '—'} m/s</b></div>
        <div class="tile"><span>潮汐</span><b>${esc(tideLine(b.s))}</b></div>
        <div class="tile"><span>月光</span><b>${Math.round(c.illum * 100)}%${c.moonLight < .05 ? ' 暗' : ''}</b></div>
      </div>
      <div class="fig"><svg id="miniTide" aria-label="潮汐曲線"></svg></div>
      <div class="row2"><a class="btn" href="${gmap(b.s)}">導航</a><button class="btn light" data-spot="${b.s.id}">詳細</button></div></div>`;
    requestAnimationFrame(() => drawTide($('miniTide'), b.s));
  }
  const rest = ok.slice(1);
  $('others').innerHTML = (rest.length ? `<h2>其他選擇</h2><div class="list">${rest.slice(0, 4).map((x, i) => li(x, i)).join('')}${rest.length > 4 ? `<div id="moreList" hidden>${rest.slice(4).map((x, i) => li(x, i + 4)).join('')}</div><button class="more" data-more="moreList">再看 ${rest.length - 4} 個</button>` : ''}</div>` : '')
    + (bad.length ? `<h2>今天不建議（${bad.length}）</h2><div class="list">${bad.map(x => `<button class="li" data-spot="${x.s.id}"><span class="num pink">✕</span><span class="nm">${esc(x.s.name)}<small>${esc(x.r.reasons[0] || '')}</small></span><i>›</i></button>`).join('')}</div>` : '');
}
const li = ({ s, r }, i) => `<button class="li" data-spot="${s.id}"><span class="num ${MAC[i % MAC.length]}">${r.total}</span><span class="nm">${esc(s.name)}<small>${esc(reason({ s, r }))}</small></span><i>›</i></button>`;
function reason({ s, r }) {
  const c = r.c, out = [];
  if (c.exposure < .35) out.push('避開浪向'); else if (c.effHs > s.maxHs * .7) out.push('浪偏大');
  if (c.ws < 3) out.push('風弱'); else if (c.onshore > .6) out.push('迎風');
  if (c.moonLight < .05) out.push('無月光');
  if (c.tideRange != null && c.tideRange > 80) out.push('潮水動得多');
  return out.join('・') || s.area;
}
function tideLine(spot) {
  const tide = tideExtremes(spot), st = winStart(), en = st + S.opts.hours * 3600e3;
  const e = tide.ex.filter(x => x.t >= st - 3600e3 && x.t <= en).slice(0, 2);
  return e.length ? e.map(x => (x.type === 'H' ? '滿 ' : '乾 ') + hm(new Date(x.t))).join('・') : '—';
}
function drawTide(svg, spot) {
  if (!svg) return; const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const fc = S.fc.by[spot.id], ts = hoursOf(fc), tide = tideExtremes(spot);
  const st = winStart(), a = st - 2 * 3600e3, b = st + (S.opts.hours + 2) * 3600e3;
  const pts = []; for (let t = a; t <= b; t += 600e3) { const v = tideAt(tide.ex, t).h; if (v != null) pts.push([t, v]); }
  if (pts.length < 2) { svg.innerHTML = ''; return; }
  const lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1])) || lo + 1;
  const x = t => 10 + (t - a) / (b - a) * (W - 20), y = v => 26 + (hi - v) / (hi - lo || 1) * (H - 42);
  let d = pts.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ',' + y(p[1]).toFixed(1)).join('');
  let o = `<rect x="${x(st)}" y="6" width="${x(st + S.opts.hours * 3600e3) - x(st)}" height="${H - 12}" rx="10" fill="#fffdf9" opacity=".9"/>`;
  o += `<path d="${d}" fill="none" stroke="#3b3432" stroke-width="3" stroke-linecap="round"/>`;
  for (const e of tide.ex.filter(e => e.t > a && e.t < b && e.h != null)) {
    const ex = Math.min(Math.max(x(e.t), 30), W - 30);
    o += `<circle cx="${x(e.t)}" cy="${y(e.h)}" r="4.5" fill="#3b3432"/><text x="${ex}" y="${e.type === 'H' ? y(e.h) - 9 : Math.min(H - 4, y(e.h) + 18)}" font-size="12" font-weight="800" fill="#3b3432" text-anchor="middle">${e.type === 'H' ? '滿' : '乾'} ${hm(new Date(e.t))}</text>`;
  }
  const now = Date.now(); if (now > a && now < b) o += `<line x1="${x(now)}" x2="${x(now)}" y1="6" y2="${H - 6}" stroke="#c2566c" stroke-width="2" stroke-dasharray="3 3"/>`;
  svg.innerHTML = o;
}
function spotSheet(id) {
  const s = S.spots.find(x => x.id === id), r = score(s); if (!r) return;
  const c = r.c, parts = [['安全', 30, 'mint'], ['海況', 25, 'sky'], ['中魚', 25, 'pink'], ['操作', 15, 'peach'], ['交通', 5, 'lav']];
  openSheet(`<div class="sh">${esc(s.name)}</div><div class="foot" style="margin-top:0">${esc(s.area)}・${esc(s.type)}・面向${dirName(s.facing)}</div>
  ${r.gate ? `<div class="warn">今天不建議：${r.reasons.map(esc).join('；')}</div>` : ''}
  <div class="card">${parts.map(([n, m, col], i) => `<div class="bar"><span>${n}</span><div><i class="${col}" style="width:${r.parts[i] / m * 100}%;background:var(--${col}D)"></i></div><span>${r.parts[i]}</span></div>`).join('')}</div>
  <div class="card"><div class="fig" style="background:var(--sky)"><svg id="sheetTide"></svg></div>
  <div class="kv" style="margin-top:12px"><span>外海浪</span><b>${c.hs?.toFixed(1) ?? '—'} m・${dirName(c.wdir)}・${c.tp?.toFixed(0) ?? '—'} 秒</b><span>近岸推估</span><b>${c.effHs?.toFixed(1) ?? '—'} m（上限 ${s.maxHs}）</b><span>陣風</span><b>${c.gust?.toFixed(0) ?? '—'} m/s（上限 ${s.maxGust}）</b><span>氣溫</span><b>${Math.round(c.temp[0])}–${Math.round(c.temp[1])} °C</b><span>降雨機率</span><b>${c.pop ?? '—'}%</b><span>水溫（模式）</span><b>${c.sst?.toFixed(1) ?? '—'} °C</b></div></div>
  ${s.note ? `<div class="card soft">${esc(s.note)}</div>` : ''}
  ${r.p.sessions ? `<div class="card"><b>你的紀錄</b><div class="soft">${r.p.sessions} 場・${r.p.n} 隻・${r.p.hrs.toFixed(1)} 小時</div></div>` : ''}
  <a class="btn" href="${gmap(s)}">導航</a><button class="btn ghost" data-close>關閉</button>`, () => requestAnimationFrame(() => drawTide($('sheetTide'), s)));
}

/* ---------- 記錄 ---------- */
const SPECIES = [['軟絲', 'pink'], ['花枝', 'peach'], ['透抽', 'sky'], ['小管', 'lav'], ['章魚', 'lemon'], ['其他', 'mint']];
const WEIGHTS = [['300 g 以下', 200], ['300–500 g', 400], ['500–800 g', 650], ['800 g–1 kg', 900], ['1–1.5 kg', 1250], ['1.5 kg 以上', 1700]];
const COLORS = ['橘', '粉紅', '紅底', '金底', '夜光', '自然色'];
const TECH = ['連抽', '慢抽', '拖底', '長停'], LAYER = ['表層', '中層', '底層'];
const active = () => S.sessions.find(s => !s.end);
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
    $('logBody').innerHTML = `<h1>記錄</h1><button class="hit startBig" id="startBtn"><span>開始<small>按下開始計時</small></span></button>
    <p class="foot" style="text-align:center">沒釣到也要記，空軍紀錄一樣有用。</p>`;
    return;
  }
  const spot = S.spots.find(s => s.id === a.spotId) || { name: '?' };
  const cs = S.catches.filter(c => c.sessionId === a.id).sort((x, y) => y.t - x.t);
  $('logBody').innerHTML = `<div class="top"><div><div class="hello">釣魚中</div><h1 style="font-size:26px">${esc(spot.name)}</h1></div><button class="round" id="endBtn" aria-label="結束" style="font-size:15px;width:auto;padding:0 16px;border-radius:99px">結束</button></div>
  <div class="timer"><div class="t" id="clock">0:00</div><div class="s">已中 ${cs.length} 隻・${esc(snapshot(spot, Date.now()).tide || '')}</div></div>
  <button class="hit" id="hitBtn"><span>中了！<small>點一下記錄</small></span></button>
  ${cs.length ? `<div class="card">${cs.map((c, i) => { const sp = SPECIES.find(x => x[0] === c.species); return `<div class="catchRow" data-catch="${c.id}"><span class="num ${sp ? sp[1] : 'mint'}">${cs.length - i}</span><div style="flex:1"><b>${esc(c.species)}${c.wLabel ? '・' + esc(c.wLabel) : c.weight ? '・' + c.weight + ' g' : ''}</b><span>${hm(new Date(c.t))}・${esc(egiName(c.egiId))} ${esc(c.color || '')}</span></div><span style="color:var(--mute)">›</span></div>`; }).join('')}</div>` : ''}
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
  F = { species: '軟絲', w: null, egiId: last.egiId || S.egis[0]?.id, color: last.color || '', tech: last.tech || '連抽', layer: last.layer || '底層' };
  const recentColors = [...new Set([...S.catches.map(c => c.color).filter(Boolean).reverse(), ...COLORS])].slice(0, 9);
  openSheet(`<div class="sh">記錄這一隻</div>
  <div class="step">1 ・ 什麼魚？</div><div class="grid3" data-f="species">${SPECIES.map(([n, col]) => `<button class="opt ${col}" data-v="${n}">${n}</button>`).join('')}</div>
  <div class="step">2 ・ 大概多重？</div><div class="grid3" data-f="w">${WEIGHTS.map(([n], i) => `<button class="opt" data-v="${i}">${n}</button>`).join('')}</div>
  <input class="inp" id="wExact" type="number" inputmode="numeric" placeholder="或輸入精確重量（g），可不填">
  <div class="step">3 ・ 用哪支木蝦？</div><div class="grid3" data-f="egiId">${S.egis.map(e => `<button class="opt" data-v="${e.id}">${esc(e.size)} 號<small>${esc(e.type)}</small></button>`).join('')}</div>
  <div class="step">4 ・ 顏色</div><div class="grid3" data-f="color">${recentColors.map(c => `<button class="opt" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
  <input class="inp" id="colorNew" placeholder="其他顏色，例：橘表布・紅底">
  <details style="margin-top:14px"><summary class="step" style="cursor:pointer">更多細節（選填）›</summary>
  <div class="step">跳法</div><div class="grid2" data-f="tech">${TECH.map(t => `<button class="opt" data-v="${t}">${t}</button>`).join('')}</div>
  <div class="step">水層</div><div class="grid3" data-f="layer">${LAYER.map(t => `<button class="opt" data-v="${t}">${t}</button>`).join('')}</div></details>
  <button class="btn" id="saveCatch" style="margin-top:18px;min-height:60px;font-size:19px">儲存</button><button class="btn ghost" data-close>取消</button>`, body => {
    body.querySelectorAll('[data-f]').forEach(g => { const f = g.dataset.f; g.querySelectorAll('.opt').forEach(b => { if (String(F[f]) === b.dataset.v) b.classList.add('on'); }); });
  });
}
async function saveCatch() {
  const a = active(), spot = S.spots.find(s => s.id === a.spotId), now = Date.now();
  const exact = +$('wExact').value || null, wi = F.w != null ? WEIGHTS[+F.w] : null;
  const color = $('colorNew').value.trim() || F.color;
  const c = { id: uid(), sessionId: a.id, t: now, species: F.species, weight: exact || (wi ? wi[1] : null), wLabel: exact ? '' : (wi ? wi[0] : ''), egiId: F.egiId, color, tech: F.tech, layer: F.layer, tide: spot ? snapshot(spot, now).tide : '' };
  await DB.put('catches', c); S.catches.push(c); closeSheet(); rLog();
  toast(`已記錄 ${c.species}`, '復原', async () => { await DB.del('catches', c.id); S.catches = S.catches.filter(x => x.id !== c.id); rLog(); toast('已刪除'); });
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
  $('meStats').innerHTML = `<div class="stats"><div class="stat mint"><b>${ended.length}</b><span>出釣次數</span></div><div class="stat pink"><b>${S.catches.length}</b><span>總釣獲</span></div><div class="stat lemon"><b>${best ? (best >= 1000 ? (best / 1000).toFixed(1) + ' kg' : best + ' g') : '—'}</b><span>最大一隻</span></div><div class="stat sky"><b>${ended.length ? Math.round(zero / ended.length * 100) + '%' : '—'}</b><span>空軍率</span></div></div>`;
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
  <button class="btn light" id="addSpot">新增釣場</button><button class="btn ghost" data-close>完成</button>`);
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
const VIEWS = ['today', 'log', 'me'];
function show(v) {
  v = VIEWS.includes(v) ? v : 'today';
  document.querySelectorAll('.view').forEach(e => e.classList.toggle('on', e.id === 'v-' + v));
  document.querySelectorAll('nav.tab a').forEach(a => a.classList.toggle('on', a.dataset.k === v));
  closeSheet(); ({ today: rToday, log: rLog, me: rMe })[v](); window.scrollTo(0, 0);
  if (v === 'today' && S.fc && S.fc.n !== sig() && navigator.onLine) refresh(false);
}
const cur = () => (location.hash.slice(1) || 'today');
async function refresh(force) {
  $('refresh').classList.add('spin');
  try { const r = await fetchForecast(force); if (r === 'stale') toast('目前離線，顯示上次的預報'); else if (force) toast('已更新'); }
  catch (e) { toast('更新失敗，請檢查網路'); }
  $('refresh').classList.remove('spin'); if (cur() === 'today') rToday();
}
document.body.addEventListener('click', async e => {
  const t = e.target.closest('button,[data-editspot],[data-catch],a'); if (!t) return;
  const d = t.dataset;
  if (t.id === 'refresh') return refresh(true);
  if (d.day != null) { S.opts.date = addDays(ymd(new Date()), +d.day); saveOpts(); rToday(); return refresh(false); }
  if (d.time) { const tt = TIMES.find(x => x[0] === d.time); S.opts.start = tt[1]; S.opts.hours = tt[2]; saveOpts(); rToday(); return refresh(false); }
  if (d.more) { $(d.more).hidden = false; t.remove(); return; }
  if (d.spot) return spotSheet(d.spot);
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
  if (el.id === 'impFile' && el.files[0]) { try { await importData(el.files[0]); closeSheet(); toast('已還原備份'); rMe(); } catch (err) { toast('還原失敗：' + err.message); } el.value = ''; }
});
addEventListener('hashchange', () => show(cur()));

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
