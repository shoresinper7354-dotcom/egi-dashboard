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
    if (!best || sc > best.sc) best = { sc, qx, qy, arc, center, open, bw };
  }
  if (!best) return null;
  const { qx, qy, arc, center } = best;
  let [sx, sy] = dir(center), spx = qx - sx * 6 / mpp, spy = qy - sy * 6 / mpp;
  if (m[Math.round(spy) * W + Math.round(spx)]) { spx = qx; spy = qy; }
  const zones = [];
  for (const [k, off, dd0] of [['A', 0, 65], ['B', .32, 55], ['C', -.32, 55]]) {
    let got = null;
    for (const dd of [dd0, dd0 - 10, dd0 - 20, dd0 + 15, 40, 30]) {
      for (const j of [0, 6, -6, 12, -12, 20, -20]) {
        const b = center + off * arc + j, [ux, uy] = dir(b), tx = qx + ux * dd / mpp, ty = qy + uy * dd / mpp;
        if (!isw(tx, ty, 8)) continue; let ok = true; for (let mm = 10; mm < dd; mm += 5) if (!isw(qx + ux * mm / mpp, qy + uy * mm / mpp)) { ok = false; break; }
        if (ok) { got = [tx, ty]; break; }
      }
      if (got) break;
    }
    if (got) { const [la, lo] = toLL(x0 + got[0] / 256, y0 + got[1] / 256); zones.push({ k, lat: +la.toFixed(6), lon: +lo.toFixed(6) }); }
  }
  const [sla, slo] = toLL(x0 + spx / 256, y0 + spy / 256);
  return { auto: true, confirmed: false, facing: Math.round(center) % 360, arc, stand: { lat: +sla.toFixed(6), lon: +slo.toFixed(6) }, zones, danger: [] };
}
window.Geo = { autoPlan };
})();
