// ===== 照片识别：定位格子 → 分色 → 按魔方规则拼合（依赖 solver.js） =====
// 图片统一用 {data: RGBA 数组, width, height}；四边形 quad = [左上, 右上, 右下, 左下]，坐标为像素

// ---------- 几何 ----------
function solveLinear(A, b) { // 高斯消元，A 为 n×n
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    if (Math.abs(M[p][i]) < 1e-12) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const k = M[r][i] / M[i][i]; if (k) for (let c = i; c <= n; c++) M[r][c] -= k * M[i][c]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
function fitHomography(src, dst) { // 最小二乘单应矩阵（h33 = 1），src 先归一化到 ±1 附近
  const n = src.length; if (n < 4) return null;
  const AtA = Array.from({ length: 8 }, () => Array(8).fill(0)), Atb = Array(8).fill(0);
  const cx = dst.reduce((s, p) => s + p[0], 0) / n, cy = dst.reduce((s, p) => s + p[1], 0) / n;
  const k = dst.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / n || 1;
  const add = (row, y) => { for (let i = 0; i < 8; i++) { Atb[i] += row[i] * y; for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]; } };
  src.forEach(([x, y], i) => { const u = (dst[i][0] - cx) / k, v = (dst[i][1] - cy) / k; add([x, y, 1, 0, 0, 0, -u * x, -u * y], u); add([0, 0, 0, x, y, 1, -v * x, -v * y], v); });
  for (let i = 6; i < 8; i++) AtA[i][i] += 1e-6 * n; // 点太少时偏向无透视
  const h = solveLinear(AtA, Atb); if (!h) return null;
  return (x, y) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w * k + cx, (h[3] * x + h[4] * y + h[5]) / w * k + cy]; };
}
const quadMap = q => fitHomography([[-1, -1], [1, -1], [1, 1], [-1, 1]], q);

function shrink(img, max) { // 面积平均缩小
  const { data, width: w, height: h } = img, s = Math.min(1, max / Math.max(w, h));
  const W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s)), out = new Float32Array(W * H * 3);
  const xs = Array.from({ length: W + 1 }, (_, i) => Math.floor(i * w / W)), ys = Array.from({ length: H + 1 }, (_, i) => Math.floor(i * h / H));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = ys[y]; j < Math.max(ys[y] + 1, ys[y + 1]); j++) for (let i = xs[x]; i < Math.max(xs[x] + 1, xs[x + 1]); i++) { const o = (j * w + i) * 4; r += data[o]; g += data[o + 1]; b += data[o + 2]; n++; }
    const o = (y * W + x) * 3; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
  }
  return { px: out, W, H, scale: w / W };
}

// ---------- 找格子 ----------
function findBlobs({ px, W, H }, N) { // 颜色均匀、形状接近平行四边形的小块
  const all = [], minA = Math.max(12, (Math.min(W, H) * .22 / N) ** 2 * .5), maxA = (Math.min(W, H) / N) ** 2 * 1.1;
  // 暗部对比度低：先取平方根拉开暗部，再按画面的亮度范围归一
  const v = new Float32Array(px.length); let hist = [];
  for (let i = 0; i < px.length; i += 97) hist.push(px[i]); hist.sort((a, b) => a - b);
  const top = Math.max(40, hist[Math.floor(hist.length * .98)]);
  for (let i = 0; i < px.length; i++) v[i] = Math.sqrt(Math.min(1.2, px[i] / top)) * 255;
  const lab = new Int32Array(W * H), stack = new Int32Array(W * H);
  for (const tol of [9, 16, 26, 40]) {
    lab.fill(0); let id = 0;
    for (let s = 0; s < W * H; s++) {
      if (lab[s]) continue; id++;
      let sp = 0, A = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; const m = [v[s * 3], v[s * 3 + 1], v[s * 3 + 2]];
      stack[sp++] = s; lab[s] = id;
      while (sp) {
        const p = stack[--sp], x = p % W, y = p / W | 0, o = p * 3; A++;
        mx += x; my += y; xx += x * x; yy += y * y; xy += x * y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        const k = 1 / Math.min(A, 400); m[0] += (v[o] - m[0]) * k; m[1] += (v[o + 1] - m[1]) * k; m[2] += (v[o + 2] - m[2]) * k;
        for (let d = 0; d < 4; d++) {
          const q = d === 0 ? (x ? p - 1 : -1) : d === 1 ? (x < W - 1 ? p + 1 : -1) : d === 2 ? p - W : p + W;
          if (q < 0 || q >= W * H || lab[q]) continue; const r = q * 3;
          if (Math.abs(v[r] - v[o]) + Math.abs(v[r + 1] - v[o + 1]) + Math.abs(v[r + 2] - v[o + 2]) > tol) continue;
          if (Math.abs(v[r] - m[0]) + Math.abs(v[r + 1] - m[1]) + Math.abs(v[r + 2] - m[2]) > tol * 3.2) continue;
          lab[q] = id; stack[sp++] = q;
        }
      }
      if (A < minA || A > maxA || !x0 || !y0 || x1 === W - 1 || y1 === H - 1) continue;
      mx /= A; my /= A; const a = xx / A - mx * mx + 1 / 12, b = yy / A - my * my + 1 / 12, c = xy / A - mx * my, det = a * b - c * c;
      const fill = A / (12 * Math.sqrt(det)), tr = a + b, rt = Math.sqrt(Math.max(0, tr * tr / 4 - det)), asp = (tr / 2 + rt) / (tr / 2 - rt);
      if (fill < .86 || fill > 1.12 || asp > 2.7) continue; // 实心平行四边形的 fill = 1
      all.push({ x: mx + .5, y: my + .5, s: Math.sqrt(A), col: m.slice() });
    }
  }
  const out = []; // 不同容差下的同一格子只留一个（取较大的）
  for (const b of all.sort((p, q) => q.s - p.s)) if (!out.some(o => Math.hypot(o.x - b.x, o.y - b.y) < o.s * .45)) out.push(b);
  return out;
}
function growLattice(B, seed, e1, e2) { // 从种子格子出发，按局部步长向四周扩展
  const at = new Map(), used = new Set([seed]), q = [[0, 0]]; at.set('0,0', { b: seed, e1, e2 });
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i], cur = at.get(x + ',' + y);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = (x + dx) + ',' + (y + dy); if (at.has(key) || Math.abs(x + dx) > 34 || Math.abs(y + dy) > 34) continue;
      const e = dx ? cur.e1 : cur.e2, g = dx || dy, px = B[cur.b].x + e[0] * g, py = B[cur.b].y + e[1] * g, len = Math.hypot(...e);
      let best = -1, bd = len * .28;
      for (let k = 0; k < B.length; k++) { if (used.has(k)) continue; const d = Math.hypot(B[k].x - px, B[k].y - py), r = B[k].s / B[cur.b].s; if (d < bd && r > .6 && r < 1.65) { bd = d; best = k; } }
      if (best < 0) continue;
      const n = [(B[best].x - B[cur.b].x) * g, (B[best].y - B[cur.b].y) * g], mixE = v => [v[0] * .5 + n[0] * .5, v[1] * .5 + n[1] * .5];
      used.add(best); at.set(key, { b: best, e1: dx ? mixE(cur.e1) : cur.e1, e2: dy ? mixE(cur.e2) : cur.e2 }); q.push([x + dx, y + dy]);
    }
  }
  return at;
}
function locateFace(img, N) { // 返回 {quad, ok}：四角、是否可信
  const small = shrink(img, N <= 5 ? 480 : N <= 9 ? 720 : 1100), B = findBlobs(small, N), done = new Set(); let lattices = [];
  for (let i = 0; i < B.length; i++) {
    if (done.has(i)) continue;
    const near = B.map((b, k) => ({ k, dx: b.x - B[i].x, dy: b.y - B[i].y, r: b.s / B[i].s })).map(o => ({ ...o, d: Math.hypot(o.dx, o.dy) })).filter(o => o.k !== i && o.r > .62 && o.r < 1.6 && o.d > B[i].s * .85 && o.d < B[i].s * 1.9).sort((a, b) => a.d - b.d).slice(0, 6);
    let best = null;
    for (const a of near) for (const b of near) {
      const cr = (a.dx * b.dy - a.dy * b.dx) / (a.d * b.d); if (cr < .6 || a.d / b.d > 1.7 || b.d / a.d > 1.7 || Math.abs(a.dx * b.dx + a.dy * b.dy) > .42 * Math.min(a.d, b.d) ** 2) continue; // 排除斜对角方向
      const L = growLattice(B, i, [a.dx, a.dy], [b.dx, b.dy]); L.score = L.size * cr * B[i].s / (a.d + b.d); if (!best || L.score > best.score) best = L;
    }
    if (best && best.size >= 4) { lattices.push(best); if (best.size > 5) for (const v of best.values()) done.add(v.b); }
  }
  lattices.sort((a, b) => b.size - a.size);
  let win = null;
  for (const L of lattices.slice(0, 6)) {
    const pts = [...L].map(([k, v]) => { const [x, y] = k.split(',').map(Number); return { x, y, b: B[v.b] }; });
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (let ox = Math.min(x0, x1 - N + 1); ox <= Math.max(x0, x1 - N + 1); ox++) for (let oy = Math.min(y0, y1 - N + 1); oy <= Math.max(y0, y1 - N + 1); oy++) {
      let P = pts.filter(p => p.x >= ox && p.x < ox + N && p.y >= oy && p.y < oy + N); if (P.length < 4) continue;
      const to = p => [((p.x - ox + .5) / N) * 2 - 1, ((p.y - oy + .5) / N) * 2 - 1]; let f, err = 9;
      for (let it = 0; it < 3; it++) {
        f = fitHomography(P.map(to), P.map(p => [p.b.x, p.b.y])); if (!f) break;
        const cell = P.reduce((s, p) => s + p.b.s, 0) / P.length, e = P.map(p => { const [u, v] = f(...to(p)); return Math.hypot(u - p.b.x, v - p.b.y) / cell; });
        err = Math.sqrt(e.reduce((s, x) => s + x * x, 0) / e.length); const keep = P.filter((_, i) => e[i] < .22); if (keep.length === P.length || keep.length < 4) break; P = keep;
      }
      if (!f) continue;
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(p => f(...p)), out = q.filter(([x, y]) => x < -4 || y < -4 || x > small.W + 4 || y > small.H + 4).length;
      const nr = new Set(P.map(p => p.y)).size, nc = new Set(P.map(p => p.x)).size;
      const area = Math.abs(q.reduce((s, p, i) => s + p[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * p[1], 0)) / 2 / (small.W * small.H);
      const missing = missingCells(small, f, N, P.map(p => (p.y - oy) * N + p.x - ox));
      const seams = seamRatio(small, f, N), score = seams * 1.6 + P.length / (N * N) + missing * .6 - err * 1.5 - out * .3 + Math.min(.3, area) * .5 + (nr + nc) / (2 * N) * .2;
      if (!win || score > win.score) win = { q, score, hits: P.length / (N * N), err, nr, nc, seams };
    }
  }
  const W = img.width, H = img.height;
  if (!win) { const s = Math.min(W, H) * .32; return { quad: [[W / 2 - s, H / 2 - s], [W / 2 + s, H / 2 - s], [W / 2 + s, H / 2 + s], [W / 2 - s, H / 2 + s]], ok: false }; }
  let q = win.q.map(p => p.map(v => v * small.scale)); // 从最靠左上的角开始，顺时针
  const k = q.map((p, i) => [p[0] + p[1], i]).sort((a, b) => a[0] - b[0])[0][1]; q = [0, 1, 2, 3].map(i => q[(i + k) % 4]);
  return { quad: q, ok: win.err < .16 && win.seams > .72 && (win.hits >= .5 && win.nr === N && win.nc === N || win.hits >= .4 && win.seams > .9), seams: win.seams, hits: win.hits, err: win.err, full: win.nr === N && win.nc === N };
}
function seamRatio({ px, W, H }, f, N) { // 格线两侧各取一点，格线处应比两侧都暗（或都亮）
  const at = (u, v) => { const [x, y] = f(u / N * 2 - 1, v / N * 2 - 1).map(Math.floor); if (x < 0 || y < 0 || x >= W || y >= H) return -1; const o = (y * W + x) * 3; return Math.max(px[o], px[o + 1], px[o + 2]) + (px[o] + px[o + 1] + px[o + 2]) / 6 + 6; };
  let good = 0, all = 0;
  for (let i = 0; i <= N; i++) for (let j = 0; j < N; j++) for (const flip of [0, 1]) {
    const g = (a, b) => flip ? at(b, a) : at(a, b); let hit = 0;
    for (const t of [.35, .5, .65]) {
      const sides = [i > 0 ? g(i - .25, j + t) : -1, i < N ? g(i + .25, j + t) : -1].filter(v => v >= 0), L = [-.09, -.045, 0, .045, .09].map(d => g(i + d, j + t)).filter(v => v >= 0);
      if (sides.length && L.length && (Math.min(...L) < Math.min(...sides) * .86 || Math.max(...L) > Math.max(...sides) * 1.16)) hit++;
    }
    all++; if (hit >= 2) good++;
  }
  return good / all;
}
function guessOrder(img, max = 9) { // 看起来是几阶；认不出返回 0。大魔方里也能框出较小的格子，所以兼顾格线清晰度和框的大小
  let best = 0, top = 0;
  for (let k = 3; k <= max; k++) { const l = locateFace(img, k); if (!l.ok || !l.full) continue; const q = l.quad, v = l.seams ** 2 * Math.hypot(q[0][0] - q[2][0], q[0][1] - q[2][1]); if (v > top) { top = v; best = k; } }
  return best;
}
function missingCells({ px, W, H }, f, N, have) { // 没找到小块的位置里，颜色均匀且不黑的比例（按全部格子计）
  const h = new Set(have); let good = 0;
  for (let i = 0; i < N * N; i++) {
    if (h.has(i)) continue; const cx = i % N, cy = i / N | 0, vals = []; let inside = true;
    for (const a of [-.25, 0, .25]) for (const b of [-.25, 0, .25]) { const [x, y] = f((cx + .5 + a) / N * 2 - 1, (cy + .5 + b) / N * 2 - 1).map(Math.floor); if (x < 0 || y < 0 || x >= W || y >= H) { inside = false; continue; } const o = (y * W + x) * 3; vals.push([px[o], px[o + 1], px[o + 2]]); }
    if (!inside) continue;
    const m = [0, 1, 2].map(k => vals.reduce((s, v) => s + v[k], 0) / 9), dev = vals.reduce((s, v) => s + Math.abs(v[0] - m[0]) + Math.abs(v[1] - m[1]) + Math.abs(v[2] - m[2]), 0) / 9, mx = Math.max(...m);
    if (dev < 10 + mx * .18 && mx > 25) good++;
  }
  return good / (N * N);
}

// ---------- 取色 ----------
function sampleFace(img, quad, N) { // 每格取中间区域，去掉高光后取中位数；返回 [r,g,b,可信度]
  const f = quadMap(quad), { data, width: W, height: H } = img, out = [];
  if (!f) return null;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const v = [];
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
      const [x, y] = f((c + .27 + i * .0575) / N * 2 - 1, (r + .27 + j * .0575) / N * 2 - 1).map(Math.round); if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const o = (y * W + x) * 4; v.push([data[o], data[o + 1], data[o + 2]]);
    }
    if (!v.length) { out.push([0, 0, 0, .1]); continue; }
    v.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
    const k = v.slice(Math.floor(v.length * .1), Math.ceil(v.length * .72)); // 反光总是更亮，偏向取暗的一侧
    const col = [0, 1, 2].map(q => k.map(p => p[q]).sort((a, b) => a - b)[k.length >> 1]), lum = i => { const p = v[Math.floor(v.length * i)]; return p[0] + p[1] + p[2]; };
    const spread = (lum(.88) - lum(.12)) / (lum(.5) + 60); // 格内明暗差大，多半是反光或阴影
    out.push([...col, Math.max(.12, Math.min(1, .14 / spread)) * (Math.min(...col) > 250 ? .6 : 1)]);
  }
  return out;
}

// ---------- 分色 ----------
function transport(cost, cap) { // 每个样本分给一类，每类容量固定，总代价最小
  const n = cost.length, K = cap.length, a = cost.map(c => c.indexOf(Math.min(...c))), cnt = Array(K).fill(0); a.forEach(k => cnt[k]++);
  for (; ;) {
    const src = []; for (let k = 0; k < K; k++) if (cnt[k] > cap[k]) src.push(k); if (!src.length) return a;
    const w = Array.from({ length: K }, () => Array(K).fill(Infinity)), who = w.map(r => r.slice());
    for (let i = 0; i < n; i++) for (let k = 0; k < K; k++) if (k !== a[i]) { const d = cost[i][k] - cost[i][a[i]]; if (d < w[a[i]][k]) { w[a[i]][k] = d; who[a[i]][k] = i; } }
    const dist = Array(K).fill(Infinity), pre = Array(K).fill(-1); src.forEach(k => dist[k] = 0);
    for (let it = 0; it < K; it++) for (let u = 0; u < K; u++) for (let v = 0; v < K; v++) if (dist[u] + w[u][v] < dist[v] - 1e-9) { dist[v] = dist[u] + w[u][v]; pre[v] = u; }
    let t = -1; for (let k = 0; k < K; k++) if (cnt[k] < cap[k] && (t < 0 || dist[k] < dist[t])) t = k;
    cnt[t]++; const mv = []; while (pre[t] >= 0 && dist[t] > -Infinity) { mv.push([who[pre[t]][t], t]); t = pre[t]; if (src.includes(t) && dist[t] === 0) break; } cnt[t]--;
    for (const [i, k] of mv) a[i] = k;
  }
}
const TYPICAL = [[205, 208, 212], [175, 28, 38], [20, 140, 75], [212, 205, 45], [232, 105, 30], [20, 72, 165]];
const feature = ([r, g, b]) => { const e = 7, R = Math.log(r + e), G = Math.log(g + e), B = Math.log(b + e); return [(R + G + B) / 3, R - G, (R + G) / 2 - B]; };
function classify(rgb, labels) { // rgb[照片][格] → 代价表 cost[照片][格][颜色]
  const P = rgb.length, n = rgb[0].length, X = [], ph = [], wt = []; rgb.forEach((f, p) => f.forEach(c => { X.push(feature(c)); ph.push(p); wt.push(c[3] ?? 1); }));
  const T = TYPICAL.map(feature), mean3 = L => { let w = 1e-9; const m = [0, 0, 0]; for (const [x, i] of L) { w += wt[i]; for (let k = 0; k < 3; k++) m[k] += x[k] * wt[i]; } return m.map(v => v / w); }; // 按可信度加权
  const g = mean3(X.map((x, i) => [x, i])), tg = [0, 1, 2].map(k => T.reduce((s, t) => s + t[k], 0) / 6); let best = null;
  const starts = labels ? [[0, 0]] : [[0, 0], [.35, 0], [-.35, 0], [0, .4], [0, -.4], [.3, .35], [-.3, -.35], [g[1] - tg[1], g[2] - tg[2]]];
  for (const [d1, d2] of starts) {
    let mu = T.map(t => [t[0] + g[0] - tg[0], t[1] + d1, t[2] + d2]), bias = Array.from({ length: P }, () => [0, 0, 0]), sig = [.45, .3, .35], a = labels, cost;
    if (labels) mu = mu.map((m, c) => { const L = X.map((x, i) => [x, i]).filter(([, i]) => labels[i] === c); return L.length ? mean3(L) : m; });
    for (let it = 0; it < 14; it++) {
      cost = X.map((x, i) => mu.map((m, c) => { let s = 0; for (let k = 0; k < 3; k++) { const d = (x[k] - bias[ph[i]][k] - m[k]) / sig[k]; s += d * d; } return s * wt[i]; }));
      const b = labels && it < 3 ? labels : transport(cost, Array(6).fill(P * n / 6)); const same = a && b.every((v, i) => v === a[i]); a = b;
      if (same && it > 4) break;
      mu = mu.map((m, c) => { const L = X.map((x, i) => a[i] === c ? [x.map((v, k) => v - bias[ph[i]][k]), i] : null).filter(Boolean), q = mean3(L); return m.map((v, k) => (v * .3 + q[k] * L.length) / (L.length + .3)); });
      // 每张照片单独的亮度、色温偏移；单色的面信息少，收缩得更多
      bias = bias.map((_, p) => { const L = [], kinds = new Set(); X.forEach((x, i) => { if (ph[i] === p) { L.push([x.map((v, k) => v - mu[a[i]][k]), i]); kinds.add(a[i]); } }); const q = mean3(L), w = kinds.size / (kinds.size + 2.5); return q.map((v, k) => v * w * (k ? .8 : 1)); });
      const s2 = [0, 0, 0]; let sw = 0; X.forEach((x, i) => { sw += wt[i]; for (let k = 0; k < 3; k++) s2[k] += wt[i] * (x[k] - bias[ph[i]][k] - mu[a[i]][k]) ** 2; });
      sig = s2.map((s, k) => Math.max([.12, .06, .07][k], Math.sqrt(s / sw)));
    }
    // 总分：各样本离所属类的距离，加上类中心偏离典型颜色顺序的惩罚
    let sc = X.length * Math.log(sig[0] * sig[1] * sig[2]), o = [0, 1, 2].map(k => mu.reduce((s, m, c) => s + m[k] - T[c][k], 0) / 6);
    mu.forEach((m, c) => { for (let k = 1; k < 3; k++) sc += X.length / 6 * ((m[k] - T[c][k] - o[k]) / .55) ** 2 * .5; });
    if (!best || sc < best.sc) best = { sc, cost, a, mu, bias, sig };
  }
  return { ...best, cost: rgb.map((_, p) => best.cost.slice(p * n, p * n + n)) };
}

// ---------- 拼合 ----------
function hungarian(C) { // 方阵最小代价匹配，返回 行 → 列
  const n = C.length, u = Array(n + 1).fill(0), v = Array(n + 1).fill(0), p = Array(n + 1).fill(0), way = Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i; let j0 = 0; const mn = Array(n + 1).fill(Infinity), used = Array(n + 1).fill(false);
    do {
      used[j0] = true; const i0 = p[j0]; let d = Infinity, j1 = 0;
      for (let j = 1; j <= n; j++) if (!used[j]) { const c = C[i0 - 1][j - 1] - u[i0] - v[j]; if (c < mn[j]) { mn[j] = c; way[j] = j0; } if (mn[j] < d) { d = mn[j]; j1 = j; } }
      for (let j = 0; j <= n; j++) if (used[j]) { u[p[j]] += d; v[j] -= d; } else mn[j] -= d;
      j0 = j1;
    } while (p[j0]);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const r = []; for (let j = 1; j <= n; j++) r[p[j] - 1] = j - 1; return r;
}
const orbitCache = new Map();
function pieceOrbits(N) { // 各类小块的位置
  if (orbitCache.has(N)) return orbitCache.get(N);
  const cube = makeCube(N), { NN, M } = cube, E = edgeIdx(cube), at = i => { const f = i / 9 | 0, r = (i % 9) / 3 | 0, c = i % 3; return f * NN + (r / 2 * M) * N + c / 2 * M; };
  const corners = cF.map(t => t.map(at)), wings = [], mids = [], centers = [], seen = new Uint8Array(NN);
  for (let d = 1; d < M / 2; d++) wings.push(E.map(p => p[d]));
  if (N % 2) E.forEach((p, i) => { if (i < REV[i]) mids.push(p[M / 2]); });
  for (let r = 1; r < M; r++) for (let c = 1; c < M; c++) { if (seen[r * N + c]) continue; const cell = new Set(); let a = r, b = c; for (let k = 0; k < 4; k++) { seen[a * N + b] = 1; cell.add(a * N + b); const q = b; b = M - a; a = q; } if (cell.size === 4) centers.push([0, 1, 2, 3, 4, 5].flatMap(f => [...cell].map(x => f * NN + x))); }
  const r = { corners, wings, mids, centers }; orbitCache.set(N, r); return r;
}
const TRI = cC.flatMap(k => [[k[0], k[1], k[2]], [k[2], k[0], k[1]], [k[1], k[2], k[0]]]); // 角块 j 的三种朝向
function decode(N, cost) { // cost[贴纸][颜色] → 每个小块恰好出现一次、并且能够转出来的最优配色
  const O = pieceOrbits(N), cube = makeCube(N), { NN } = cube, st = new Uint8Array(6 * NN); let total = 0;
  const put = (cells, cols) => cells.forEach((s, k) => { st[s] = cols[k]; }), price = (cells, cols) => cells.reduce((t, s, k) => t + cost[s][cols[k]], 0);
  // 一类小块：每个位置选一块和一个朝向；look(j,o) 给出颜色，turns 为朝向数
  const solveKind = (cells, look, turns) => {
    const C = cells.map(p => cells.map((_, j) => Array.from({ length: turns }, (_, o) => price(p, look(j, o)))));
    const J = hungarian(C.map(r => r.map(v => Math.min(...v)))), Q = J.map((j, i) => C[i][j].indexOf(Math.min(...C[i][j]))), base = J.reduce((t, j, i) => t + C[i][j][Q[i]], 0);
    return { cells, look, turns, C, J, Q, base, apply() { this.J.forEach((j, i) => put(cells[i], look(j, this.Q[i]))); } };
  };
  // 代价最小的改动：fix[朝向和的变化][奇偶是否改变]
  const fixes = K => {
    const best = Array.from({ length: K.turns }, () => [null, null]), at = (i, j, o) => K.C[i][j][o], n = K.cells.length;
    const offer = (d, p, c, ch) => { const q = ((d % K.turns) + K.turns) % K.turns; if (!best[q][p] || c < best[q][p].c) best[q][p] = { c, ch }; }; offer(0, 0, 0, []);
    for (let i = 0; i < n; i++) {
      const ci = at(i, K.J[i], K.Q[i]);
      for (let o = 0; o < K.turns; o++) offer(o - K.Q[i], 0, at(i, K.J[i], o) - ci, [[i, K.J[i], o]]);
      for (let k = i + 1; k < n; k++) for (let o = 0; o < K.turns; o++) for (let q = 0; q < K.turns; q++) offer(o + q - K.Q[i] - K.Q[k], 1, at(i, K.J[k], o) + at(k, K.J[i], q) - ci - at(k, K.J[k], K.Q[k]), [[i, K.J[k], o], [k, K.J[i], q]]);
    }
    return best;
  };
  const change = (K, ch) => { for (const [i, j, o] of ch) { K.J[i] = j; K.Q[i] = o; } };
  const cor = solveKind(O.corners, (j, o) => TRI[j * 3 + o], 3); cor.apply(); total += cor.base;
  let mid = null, sch = SCHEMES[0];
  if (N % 2) {
    const U = DIR.filter((_, i) => i < REV[i]); mid = solveKind(O.mids, (j, o) => o ? [U[j][1], U[j][0]] : U[j], 2); mid.apply(); total += mid.base;
    const m = f => f * NN + (NN - 1) / 2; let b = Infinity; for (const s of SCHEMES) { const v = s.reduce((t, c, f) => t + cost[m(f)][c], 0); if (v < b) { b = v; sch = s; } } total += b; sch.forEach((c, f) => { st[m(f)] = c; });
  }
  { // 检查并修正：角块朝向和、棱块翻转和、两者的奇偶
    const f = facelets3(cube, st, invert(sch)); if (!mid) { const s = makeCube(3).solved(); eF.flat().forEach(i => f[i] = s[i]); }
    const c = toCubies(f), tw = c.co.reduce((x, y) => x + y) % 3, fl = c.eo.reduce((x, y) => x + y) % 2, odd = mid && permSign(c.cp) !== permSign(c.ep), A = fixes(cor);
    if (!mid) { const p = [A[(3 - tw) % 3][0], A[(3 - tw) % 3][1]].sort((x, y) => x.c - y.c)[0]; change(cor, p.ch); total += p.c; }
    else { const B = fixes(mid); let b = null; for (const x of [0, 1]) for (const y of [0, 1]) if ((x ^ y) === (odd ? 1 : 0)) { const p = A[(3 - tw) % 3][x], q = B[fl][y]; if (!b || p.c + q.c < b.c) b = { c: p.c + q.c, p, q }; } change(cor, b.p.ch); change(mid, b.q.ch); mid.apply(); total += b.c; }
    cor.apply();
  }
  // 同类小块两两互换：若代价很小，说明照片分不清这两处，都标为存疑
  const vague = new Set(), swaps = (cells, C, pick, cols) => { for (let i = 0; i < cells.length; i++) for (let k = i + 1; k < cells.length; k++) if (pick[i] !== pick[k] && C[i][pick[k]] + C[k][pick[i]] - C[i][pick[i]] - C[k][pick[k]] < 14) for (const q of [i, k]) cells[q].forEach((s, z) => { if (cols(pick[i])[z] !== cols(pick[k])[z]) vague.add(s); }); };
  for (const w of O.wings) { const C = w.map(([a, b]) => DIR.map(([x, y]) => cost[a][x] + cost[b][y])), J = hungarian(C); J.forEach((j, i) => { total += C[i][j]; put(w[i], DIR[j]); }); swaps(w, C, J, j => DIR[j]); }
  for (const o of O.centers) { const C = o.map(i => cost[i]), J = transport(C, Array(6).fill(4)); J.forEach((c, i) => { total += C[i][c]; st[o[i]] = c; }); swaps(o.map(s => [s]), C, J, c => [c]); }
  for (const K of mid ? [cor, mid] : [cor]) swaps(K.cells, K.C.map(r => r.map(v => Math.min(...v))), K.J, j => K.turns === 3 ? cC[j] : [j, j]);
  return { st, total, vague };
}
const rotCell = (r, c, k, M) => k === 0 ? [r, c] : k === 1 ? [M - c, r] : k === 2 ? [M - r, M - c] : [c, M - r]; // 照片顺时针转 k 次后，(r,c) 处取自原图哪一格
function arrange(N, cost, keep = 60) { // 推断六张照片各是哪个面、转了几次；照片 0 固定为上面且不转
  const M = N - 1, NN = N * N, O = pieceOrbits(N), CAP = 14, cut = cost.map(f => f.map(c => { const m = Math.min(...c); return c.map(x => Math.min(CAP, x - m)); }));
  const cell = Array.from({ length: 4 }, (_, k) => Int32Array.from({ length: NN }, (_, i) => { const [r, c] = rotCell(i / N | 0, i % N, k, M); return r * N + c; }));
  const get = (code, s) => cut[code >> 2][cell[code & 3][s % NN]]; // code = 照片*4 + 旋转
  const face = s => s / NN | 0, edges = {};
  const ct = O.corners.map(p => ({ p, f: p.map(face), memo: new Float32Array(13824).fill(-1) }));
  for (const w of [...O.wings, O.mids]) for (const [a, b] of w) { const x = face(a), y = face(b), k = Math.min(x, y) * 6 + Math.max(x, y); (edges[k] = edges[k] || { f: [Math.min(x, y), Math.max(x, y)], list: [], memo: new Float32Array(576).fill(-1) }).list.push(x < y ? [a, b] : [b, a]); }
  const et = Object.values(edges);
  const cornerCost = (t, S) => { const a = S[t.f[0]], b = S[t.f[1]], c = S[t.f[2]], k = (a * 24 + b) * 24 + c; if (t.memo[k] < 0) { const A = get(a, t.p[0]), B = get(b, t.p[1]), C = get(c, t.p[2]); let m = Infinity; for (const q of TRI) m = Math.min(m, A[q[0]] + B[q[1]] + C[q[2]]); t.memo[k] = m; } return t.memo[k]; };
  const edgeCost = (t, S) => { const a = S[t.f[0]], b = S[t.f[1]], k = a * 24 + b; if (t.memo[k] < 0) { let s = 0; for (const [p, q] of t.list) { const A = get(a, p), B = get(b, q); let m = Infinity; for (const [x, y] of DIR) m = Math.min(m, A[x] + B[y]); s += m; } t.memo[k] = s; } return t.memo[k]; };
  // 依次放 U F R B L D，每放一面就累加已能确定的角和棱，超过已有候选就剪枝
  const order = [0, 2, 1, 5, 4, 3], step = order.map((_, i) => { const has = order.slice(0, i + 1), now = order[i], ok = t => t.f.includes(now) && t.f.every(f => has.includes(f)); return { c: ct.filter(ok), e: et.filter(ok) }; });
  let top = [], bar = Infinity; const S = Array(6).fill(-1);
  const go = (i, used, sum) => {
    if (sum >= bar) return;
    if (i === 6) {
      if (N % 2) { const m = (NN - 1) / 2; let b = Infinity; for (const s of SCHEMES) b = Math.min(b, s.reduce((t, c, f) => t + cut[S[f] >> 2][m][c], 0)); sum += b; }
      const moved = S.reduce((t, c, f) => t + (c >> 2 !== f) + ((c & 3) !== 0), 0); // 同分时偏向用户摆放的位置和方向
      top.push({ S: S.slice(), sum: sum + moved * .01, raw: sum }); if (top.length > keep * 4) { top.sort((a, b) => a.sum - b.sum); top.length = keep; bar = top[keep - 1].sum; } return;
    }
    const f = order[i];
    for (let p = 0; p < 6; p++) if (!(used >> p & 1)) for (let r = 0; r < 4; r++) {
      if (!i && (p || r)) continue; S[f] = p * 4 + r; let s = sum;
      for (const t of step[i].e) s += edgeCost(t, S); if (s < bar) for (const t of step[i].c) s += cornerCost(t, S);
      go(i + 1, used | 1 << p, s);
    }
    S[f] = -1;
  };
  go(0, 0, 0); top.sort((a, b) => a.sum - b.sum); top.length = Math.min(top.length, keep);
  return top.map(t => ({ ...t, map: Int32Array.from({ length: 6 * NN }, (_, s) => (t.S[face(s)] >> 2) * NN + cell[t.S[face(s)] & 3][s % NN]) })); // 魔方贴纸 → 照片格
}
function wholeTurns(N) { // 24 种整体旋转：out[i][s] = 旋转后 s 处原来的贴纸
  const { total, pos, idxOf, NN } = makeCube(N), M = N - 1;
  return ROTS.map(g => { const r = new Int32Array(total); for (let s = 0; s < total; s++) r[idxOf(rotFace(g, s / NN | 0), rotVec(g, pos[s].map(v => 2 * v - M)).map(v => (v + M) / 2))] = s; return r; });
}
function recognize(N, rgb) { // rgb[6][N*N] = [r,g,b]；返回 {list:[{st, doubt, order}], bad, glare}
  const NN = N * N, turns = wholeTurns(N); let cls = classify(rgb), list = [], last = '';
  for (let round = 0; round < 4; round++) {
    const cap = cls.cost.flat().map(c => { const m = Math.min(...c); return c.map(x => Math.min(30, x - m)); }); list = [];
    let low = Infinity;
    for (const t of arrange(N, cls.cost)) {
      if (t.raw > low + 16) break; low = Math.min(low, t.raw);
      const c = Array.from(t.map, i => cap[i]); list.push({ ...t, ...decode(N, c), cost: c });
    }
    list.sort((a, b) => a.total - b.total || a.sum - b.sum);
    const lab = Array(6 * NN); list[0].map.forEach((p, s) => { lab[p] = list[0].st[s]; }); const key = lab.join('');
    if (key === last || round === 3) break; last = key; cls = classify(rgb, lab); // 用合法的结果重新估计每种颜色，再做一遍
  }
  const best = list[0], uniq = [], src = rgb.flat(), far = cls.cost.flat().map(c => Math.min(...c));
  for (const L of list) {
    if (L.total > best.total + 8) continue;
    let pick = null; // 奇数阶摆成白上绿前；偶数阶没有固定中心，转回最贴近照片顺序的样子
    for (const w of turns) { let v = N % 2 && [0, 1, 2].every(f => L.st[w[f * NN + (NN - 1) / 2]] === f) ? 99 : 0; for (let f = 0; f < 6; f++) { const a = L.map[w[f * NN]], b = L.map[w[f * NN + 1]]; if ((a / NN | 0) === f) v += a === f * NN && b === a + 1 ? 3 : 2; } if (!pick || v > pick.v) pick = { v, w }; }
    const st = Uint8Array.from(pick.w, s => L.st[s]);
    if (uniq.some(u => turns.some(w => w.every((s, i) => st[s] === u.st[i])))) continue;
    const doubt = []; pick.w.forEach((s, i) => { const c = L.cost[s], m = c[L.st[s]], o = Math.min(...c.filter((_, k) => k !== L.st[s])); const w = src[L.map[s]][3] ?? 1; if (o - m < 5 || L.vague.has(s) || w < .45 || far[L.map[s]] > 20) doubt.push(i); });
    uniq.push({ st, doubt, total: L.total, order: [0, 1, 2, 3, 4, 5].map(f => L.map[pick.w[f * NN]] / NN | 0) });
  }
  let forced = 0; best.st.forEach((c, s) => { if (best.cost[s][c] > 9) forced++; });
  const white = rgb.flat().filter(c => Math.min(c[0], c[1], c[2]) > 236).length; // 白色之外还有很多格接近纯白，说明过曝
  return { list: uniq.slice(0, 6), bad: forced > Math.max(3, 6 * NN * .06), forced, glare: white > NN * 1.25 };
}
