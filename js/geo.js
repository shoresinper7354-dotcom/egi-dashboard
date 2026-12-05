// 自動判斷站位與攻略區：讀 Esri 衛星影像，分辨海水與陸地，
// 在岸邊找「前方大片開闊水面」的站位，攻略區只放在確定是水面、離岸 8 m 以上、且拋投線不經過陸地的位置。
(() => {
'use strict';
const SAT = (z, y, x) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
const Z = 17, N = 5;
const txy = (lat, lon) => { const n = 2 ** Z, lr = lat * Math.PI / 180; return [(lon + 180) / 360 * n, (1 - Math.log(Math.tan(lr) + 1 / Math.cos(lr)) / Math.PI) / 2 * n]; };
const toLL = (X, Y) => { const n = 2 ** Z; return [Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / n))) * 180 / Math.PI, X / n * 360 - 180]; };
const img = u => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = u; });

function morph(m, W, H, dilate) {
  const o = new Uint8Array(m.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = dilate ? 0 : 1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy, q = (xx < 0 || yy < 0 || xx >= W || yy >= H) ? m[y * W + x] : m[yy * W + xx];
      if (dilate) v |= q; else v &= q;
    }
    o[y * W + x] = v;
  }
  return o;
}
// 兩次掃描近似歐氏距離（chamfer 3-4），回傳像素距離
function dist(m, W, H, target) {
  const INF = 1e9, d = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) d[i] = m[i] === target ? 0 : INF;
  const a = 1, b = 1.414;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; let v = d[i]; if (x) v = Math.min(v, d[i - 1] + a); if (y) { v = Math.min(v, d[i - W] + a); if (x) v = Math.min(v, d[i - W - 1] + b); if (x < W - 1) v = Math.min(v, d[i - W + 1] + b); } d[i] = v; }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; let v = d[i]; if (x < W - 1) v = Math.min(v, d[i + 1] + a); if (y < H - 1) { v = Math.min(v, d[i + W] + a); if (x < W - 1) v = Math.min(v, d[i + W + 1] + b); if (x) v = Math.min(v, d[i + W - 1] + b); } d[i] = v; }
  return d;
}

async function autoPlan(lat, lon, opts = {}) {
  const r = opts.r || 250, harbor = opts.type === '漁港';
  const [x, y] = txy(lat, lon), x0 = Math.floor(x) - 2, y0 = Math.floor(y) - 2, W = 256 * N, H = 256 * N;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const jobs = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) jobs.push(img(SAT(Z, y0 + j, x0 + i)).then(im => g.drawImage(im, i * 256, j * 256)));
  await Promise.all(jobs);
  const px = g.getImageData(0, 0, W, H).data;
  let m = new Uint8Array(W * H);
  for (let i = 0, k = 0; k < m.length; i += 4, k++) { const R = px[i], G = px[i + 1], B = px[i + 2]; m[k] = ((B > R + 12 && B + 8 >= G && R + G + B < 450) || (B > R + 10 && G > R + 10 && B + 30 >= G && R + G + B < 520)) ? 1 : 0; }
  m = morph(morph(m, W, H, false), W, H, true); m = morph(morph(m, W, H, true), W, H, false);
  // 去掉小水塊（魚塭、陰影）
  const lab = new Int32Array(m.length).fill(-1), keep = new Uint8Array(m.length);
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || lab[s] >= 0) continue; const st = [s], comp = []; lab[s] = s;
    while (st.length) { const c = st.pop(); comp.push(c); const cx = c % W, cy = (c / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = cx + dx, yy = cy + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const q = yy * W + xx; if (m[q] && lab[q] < 0) { lab[q] = s; st.push(q); } } }
    if (comp.length > 1500) for (const c of comp) keep[c] = 1;
  }
  m = keep;
  // 只允許站在跟主陸地（含相連的堤防）連在一起的大塊陸地上，排除外海礁石與浪花
  const lab2 = new Int32Array(m.length).fill(-1), big = new Uint8Array(m.length);
  for (let s = 0; s < m.length; s++) {
    if (m[s] || lab2[s] >= 0) continue; const st = [s], comp = []; lab2[s] = s;
    while (st.length) { const c = st.pop(); comp.push(c); const cx = c % W, cy = (c / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = cx + dx, yy = cy + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const q = yy * W + xx; if (!m[q] && lab2[q] < 0) { lab2[q] = s; st.push(q); } } }
    if (comp.length > 40000) for (const c of comp) big[c] = 1;
  }
  const mpp = 156543.03 * Math.cos(lat * Math.PI / 180) / 2 ** Z;
  const dW = dist(m, W, H, 1), dL = dist(m, W, H, 0);
  const cx = (x - x0) * 256, cy = (y - y0) * 256;
  const isw = (qx, qy, minL = 0) => { qx = Math.round(qx); qy = Math.round(qy); if (qx < 0 || qy < 0 || qx >= W || qy >= H) return false; const i = qy * W + qx; return m[i] === 1 && dL[i] * mpp >= minL; };
  const dir = b => [Math.sin(b * Math.PI / 180), -Math.cos(b * Math.PI / 180)];
  const cand = [];
  const R = r / mpp;
  for (let qy = Math.max(0, Math.floor(cy - R)); qy < Math.min(H, cy + R); qy += 2) for (let qx = Math.max(0, Math.floor(cx - R)); qx < Math.min(W, cx + R); qx += 2) {
    const i = qy * W + qx; if (m[i] || !big[i] || dW[i] * mpp > 5) continue; const d = Math.hypot(qx - cx, qy - cy) * mpp; if (d < r) cand.push([qx, qy, d]);
  }
  if (!cand.length) return null;
  const step = Math.max(1, Math.floor(cand.length / 900));
  let best = null;
  for (let ci = 0; ci < cand.length; ci += step) {
    const [qx, qy, d] = cand[ci], clear = [];
    for (let b = 0; b < 360; b += 4) { const [sx, sy] = dir(b); let ok = true; for (let mm = 10; mm <= 90; mm += 6) if (!isw(qx + sx * mm / mpp, qy + sy * mm / mpp)) { ok = false; break; } clear.push(ok); }
    const n = clear.length; let bs = 0, bl = 0;
    if (clear.every(Boolean)) bl = n; else { const st = clear.indexOf(false); let run = 0, rs = 0; for (let j = 1; j <= n; j++) { const k = (st + j) % n; if (clear[k]) { if (!run) rs = k; run++; if (run > bl) { bl = run; bs = rs; } } else run = 0; } }
    const arc = bl * 4; if (arc < 36) continue;
    const center = (bs * 4 + arc / 2 - 2 + 360) % 360;
    let wc = 0, tot = 0; for (let yy = -185; yy <= 185; yy += 10) for (let xx = -185; xx <= 185; xx += 10) { if (xx * xx + yy * yy > 185 * 185) continue; const ax = Math.round(qx + xx / mpp), ay = Math.round(qy + yy / mpp); if (ax < 0 || ay < 0 || ax >= W || ay >= H) continue; tot++; wc += m[ay * W + ax]; }
    const open = tot ? wc / tot : 0;
    const [bx, by] = dir(center + 180); let bw = 0; for (let mm = 8; mm < 36; mm += 3) if (isw(qx + bx * mm / mpp, qy + by * mm / mpp)) { bw = 1; break; }
    const sc = 0.45 * Math.min(1, arc / 150) + 0.35 * open + (harbor ? 0.2 : 0.05) * bw - 0.3 * d / r;
    if (!best || sc > best.sc) best = { sc, qx, qy, arc, center, open, bw, bs };
  }
  if (!best) return null;
  const { qx, qy, arc, center } = best;
  let [sx, sy] = dir(center), spx = qx - sx * 6 / mpp, spy = qy - sy * 6 / mpp;
  if (m[Math.round(spy) * W + Math.round(spx)]) { spx = qx; spy = qy; }
  // ---- 地形特徵：用水色深淺與紋理推估「深淺交界、礁沙交界、港口水道、深水區」 ----
  const lum = (ax, ay) => { let t = 0, c = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = Math.round(ax) + dx, yy = Math.round(ay) + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H || !m[yy * W + xx]) continue; const i = (yy * W + xx) * 4; t += px[i] + px[i + 1] + px[i + 2]; c++; } return c ? t / c : null; };
  const tex = (ax, ay) => { const v = []; for (let dy = -3; dy <= 3; dy += 1.5) for (let dx = -3; dx <= 3; dx += 1.5) { const l = lum(ax + dx / mpp, ay + dy / mpp); if (l != null) v.push(l); } if (v.length < 5) return 0; const mu = v.reduce((a, b) => a + b) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / v.length); };
  const los = (tx, ty) => { const L = Math.hypot(tx - qx, ty - qy) * mpp; for (let mm = 8; mm < L; mm += 4) { const f = mm / L; if (!isw(qx + (tx - qx) * f, qy + (ty - qy) * f)) return false; } return true; };
  const pts = [], lums = [];
  const a0 = center - arc / 2 + 4, a1 = center + arc / 2 - 4;
  for (let b = a0; b <= a1; b += 4) {
    const [ux, uy] = dir(b), prof = [];
    for (let d = 10; d <= 110; d += 3) { const tx = qx + ux * d / mpp, ty = qy + uy * d / mpp; if (!isw(tx, ty)) break; const l = lum(tx, ty); prof.push({ d, tx, ty, l, tv: tex(tx, ty), edge: dL[Math.round(ty) * W + Math.round(tx)] * mpp }); if (l != null) lums.push(l); }
    for (let i = 0; i + 4 < prof.length; i++) {
      const p0 = prof[i], p1 = prof[i + 4], mid = prof[i + 2];
      if (mid.edge < 6 || mid.d < 30) continue;
      const drop = p0.l - p1.l; if (drop > 28) pts.push({ ...mid, t: '深淺交界', s: drop / 60, b });
      const dt = Math.abs(p0.tv - p1.tv); if (dt > 14 && Math.max(p0.tv, p1.tv) > 20) pts.push({ ...mid, t: '礁沙交界', s: dt / 30, b });
    }
  }
  // 港口水道：兩側都有陸地（45 m 內）的狹窄水道
  for (let dy = -110; dy <= 110; dy += 4) for (let dx = -110; dx <= 110; dx += 4) {
    const d = Math.hypot(dx, dy); if (d < 32 || d > 110) continue;
    const tx = qx + dx / mpp, ty = qy + dy / mpp; if (!isw(tx, ty, 6)) continue;
    let ch = false; for (let b = 0; b < 180 && !ch; b += 15) { const [ux, uy] = dir(b); let l1 = false, l2 = false; for (let mm = 4; mm <= 45; mm += 3) { if (!l1 && !isw(tx + ux * mm / mpp, ty + uy * mm / mpp)) l1 = true; if (!l2 && !isw(tx - ux * mm / mpp, ty - uy * mm / mpp)) l2 = true; } ch = l1 && l2; }
    if (ch && los(tx, ty)) pts.push({ t: '港口水道', s: 1.2 - d / 200, tx, ty, d, b: (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360, l: lum(tx, ty) });
  }
  lums.sort((a, b) => a - b);
  const dark = lums[Math.floor(lums.length * .1)] || 0, bright = lums[Math.floor(lums.length * .9)] || 1;
  // 深水區：主方向 60–90 m 最暗處
  let deep = null; for (let b = a0; b <= a1; b += 4) { const [ux, uy] = dir(b); for (const d of [60, 75, 90]) { const tx = qx + ux * d / mpp, ty = qy + uy * d / mpp; if (!isw(tx, ty, 8) || !los(tx, ty)) continue; const l = lum(tx, ty); if (l != null && (!deep || l < deep.l)) deep = { t: '深水區', s: .5, tx, ty, d, b, l }; } }
  if (deep) pts.push(deep);
  if (!pts.some(p => p.t !== '深水區')) for (const [off, d] of [[0, 65], [.3, 55], [-.3, 55]]) { const b = center + off * arc, [ux, uy] = dir(b), tx = qx + ux * d / mpp, ty = qy + uy * d / mpp; if (isw(tx, ty, 8) && los(tx, ty)) pts.push({ t: '開闊水面', s: .3, tx, ty, d, b, l: lum(tx, ty) }); }
  const pri = { '港口水道': 3, '深淺交界': 2, '礁沙交界': 2, '深水區': 1, '開闊水面': 0 };
  pts.sort((p, q) => (pri[q.t] + Math.min(1.5, q.s)) - (pri[p.t] + Math.min(1.5, p.s)));
  const zones = [], used = {};
  for (const p of pts) {
    if (zones.length >= 3) break;
    if ((used[p.t] || 0) >= (p.t === '開闊水面' ? 3 : 1)) continue;
    if (zones.some(z => Math.hypot(z.tx - p.tx, z.ty - p.ty) * mpp < 32)) continue;
    if (!isw(p.tx, p.ty, 5) || !los(p.tx, p.ty)) continue;
    used[p.t] = (used[p.t] || 0) + 1; zones.push(p);
  }
  const harb = opts.type === '漁港';
  const out = zones.map((p, i) => { const [la, lo] = toLL(x0 + p.tx / 256, y0 + p.ty / 256), rel = p.l == null ? .4 : (p.l - dark) / Math.max(1, bright - dark); return { k: 'ABC'[i], t: p.t === '港口水道' && !harb ? '礁間水道' : p.t, depth: rel > .6 ? '淺' : rel > .25 ? '中' : '深', dist: Math.round(p.d), brg: Math.round((p.b + 360) % 360), lat: +la.toFixed(6), lon: +lo.toFixed(6) }; });
  const [sla, slo] = toLL(x0 + spx / 256, y0 + spy / 256);
  return { auto: true, confirmed: false, facing: Math.round(center) % 360, arc, stand: { lat: +sla.toFixed(6), lon: +slo.toFixed(6) }, zones: out, danger: [] };
}
window.Geo = { autoPlan };
})();
