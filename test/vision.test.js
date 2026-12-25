const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');
const V = new Function(read('solver.js') + read('vision.js') + ';return { makeCube, scramble, solveCube, locateFace, sampleFace, recognize, guessOrder, quadMap, solveLinear, wholeTurns, transport }')();

const lcg = seed => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const PAINT = [[235, 235, 235], [190, 25, 35], [10, 150, 80], [240, 212, 25], [245, 112, 25], [18, 75, 180]];
function mixed(N, rnd) { const c = V.makeCube(N), s = c.solved(); for (const m of V.scramble(N, rnd)) c.turn(s, m); return s; }

// 画一张带透视、背景、偏色、明暗渐变和噪点的「照片」
function photo(N, face, rnd, { glare = 0, cast = [1, 1, 1], light = 1 } = {}) {
  const W = 480, H = 400, data = new Uint8ClampedArray(W * H * 4), a = (rnd() - .5) * .5, half = 125 + rnd() * 25, j = () => (rnd() - .5) * 30, cx = W / 2 + j(), cy = H / 2 + j() * .4;
  const quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [cx + (x * Math.cos(a) - y * Math.sin(a)) * half + j() * .8, cy + (x * Math.sin(a) + y * Math.cos(a)) * half + j() * .8]);
  // 逆映射：把像素换算回魔方面坐标
  const f = V.quadMap(quad), inv = invert3(f), bg = [60 + rnd() * 120, 60 + rnd() * 120, 60 + rnd() * 120], box = Array.from({ length: 12 }, () => [rnd() * W, rnd() * H, 20 + rnd() * 90, 20 + rnd() * 90, [rnd() * 255, rnd() * 255, rnd() * 255]]);
  const spots = Array.from({ length: glare }, () => { const [x, y] = f(rnd() * 1.6 - .8, rnd() * 1.6 - .8); return [x, y, half * .16]; }), gx = rnd() - .5, gy = rnd() - .5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [u, v] = inv(x + .5, y + .5), p = (u + 1) / 2 * N, q = (v + 1) / 2 * N; let c = bg;
    for (const b of box) if (x > b[0] && x < b[0] + b[2] && y > b[1] && y < b[1] + b[3]) c = b[4];
    if (p > -.08 && q > -.08 && p < N + .08 && q < N + .08) { const i = Math.floor(p), k = Math.floor(q), m = Math.min(p - i, 1 - p + i, q - k, 1 - q + k); c = m > .06 && i >= 0 && k >= 0 && i < N && k < N ? PAINT[face[k * N + i]] : [18, 18, 18]; }
    let add = (rnd() - .5) * 10; for (const s of spots) add += 200 * Math.exp(-((x - s[0]) ** 2 + (y - s[1]) ** 2) / (2 * s[2] ** 2));
    const l = light * (1 + .3 * (gx * (x / W - .5) + gy * (y / H - .5))), o = (y * W + x) * 4; for (let k = 0; k < 3; k++) data[o + k] = c[k] * l * cast[k] + add; data[o + 3] = 255;
  }
  return { img: { data, width: W, height: H }, quad };
}
function invert3(f) { // 由四对点反求投影
  const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]], A = [], b = [];
  for (const [x, y] of P) { const [u, v] = f(x, y); A.push([u, v, 1, 0, 0, 0, -x * u, -x * v], [0, 0, 0, u, v, 1, -y * u, -y * v]); b.push(x, y); }
  const h = V.solveLinear(A, b); return (u, v) => { const w = h[6] * u + h[7] * v + 1; return [(h[0] * u + h[1] * v + h[2]) / w, (h[3] * u + h[4] * v + h[5]) / w]; };
}
const turnFace = (f, N, k) => { while (k--) f = Uint8Array.from(f, (_, i) => f[(N - 1 - i % N) * N + (i / N | 0)]); return f; };
function shoot(N, st, rnd, opt) { // 六面照片，顺序和方向打乱
  const order = [0, 1, 2, 3, 4, 5].map(v => [rnd(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]);
  return order.map(f => photo(N, turnFace(st.slice(f * N * N, (f + 1) * N * N), N, rnd() * 4 | 0), rnd, opt));
}
const wrong = (N, got, st) => { let best = null; for (const w of V.wholeTurns(N)) { const bad = []; w.forEach((s, i) => { if (got[i] !== st[s]) bad.push(i); }); if (!best || bad.length < best.length) best = bad; } return best; };

for (const N of [3, 4, 5, 6, 7]) test(`${N} 阶：六张照片顺序和方向打乱后仍能还原出正确状态`, () => {
  const rnd = lcg(N * 77);
  for (const opt of [{}, { cast: [1.15, 1, .8] }, { light: .45 }, { cast: [.85, .95, 1.2], light: .8 }]) {
    const st = mixed(N, rnd), P = shoot(N, st, rnd, opt), L = P.map(p => V.locateFace(p.img, N));
    L.forEach((l, i) => { // 找到的角点应与真实位置接近（起点可以不同）
      const cell = Math.hypot(P[i].quad[0][0] - P[i].quad[1][0], P[i].quad[0][1] - P[i].quad[1][1]) / N, off = Math.min(...[0, 1, 2, 3].map(k => Math.max(...P[i].quad.map((p, j) => Math.hypot(p[0] - l.quad[(j + k) % 4][0], p[1] - l.quad[(j + k) % 4][1])))));
      assert.ok(l.ok && off < cell * .3, `第 ${i + 1} 张定位偏差 ${off.toFixed(1)}px`);
    });
    const r = V.recognize(N, P.map((p, i) => V.sampleFace(p.img, L[i].quad, N))); assert.equal(r.bad, false); assert.deepEqual(wrong(N, r.list[0].st, st), []);
    if (N % 2) assert.deepEqual([0, 1, 2].map(f => r.list[0].st[f * N * N + (N * N - 1) / 2]), [0, 1, 2]); // 白上绿前
    const cube = V.makeCube(N), s = r.list[0].st.slice(); for (const m of V.solveCube(N, s, { time: .01 }).moves) cube.turn(s, m); assert.ok(cube.isSolved(s));
  }
});

test('有反光时，认错的格子都被标为存疑', () => {
  const rnd = lcg(5);
  for (const N of [3, 4, 5]) for (let k = 0; k < 6; k++) {
    const st = mixed(N, rnd), P = shoot(N, st, rnd, { glare: 1 }), r = V.recognize(N, P.map(p => V.sampleFace(p.img, p.quad, N)));
    const bad = wrong(N, r.list[0].st, st); if (r.bad) continue;
    assert.ok(bad.length <= 6 * N, `认错 ${bad.length} 格`); for (const i of bad) assert.ok(r.list[0].doubt.includes(i), `${N} 阶第 ${i} 格认错但没有标出`);
  }
});

test('同一面拍了两次会报告有问题', () => {
  const rnd = lcg(8), N = 4, P = shoot(N, mixed(N, rnd), rnd); P[1] = P[0];
  assert.equal(V.recognize(N, P.map(p => V.sampleFace(p.img, p.quad, N))).bad, true);
});

test('能判断照片里是几阶', () => { const rnd = lcg(3); for (const N of [3, 4, 5, 6, 7]) assert.equal(V.guessOrder(shoot(N, mixed(N, rnd), rnd)[0].img), N); });

test('没有魔方的照片不会报告已找到', () => {
  const rnd = lcg(4), W = 400, H = 300, data = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) { const x = i % W, y = i / W | 0; data[i * 4] = x / 2; data[i * 4 + 1] = y / 2 + rnd() * 20; data[i * 4 + 2] = 120; data[i * 4 + 3] = 255; }
  const l = V.locateFace({ data, width: W, height: H }, 3); assert.equal(l.ok, false); assert.equal(l.quad.length, 4);
});

test('配额分配取到最小总代价', () => {
  const rnd = lcg(6);
  for (let t = 0; t < 40; t++) {
    const cost = Array.from({ length: 6 }, () => [rnd(), rnd(), rnd()]), a = V.transport(cost, [2, 2, 2]), sum = v => v.reduce((s, k, i) => s + cost[i][k], 0); let best = Infinity;
    for (let c = 0; c < 729; c++) { const v = Array.from({ length: 6 }, (_, i) => Math.floor(c / 3 ** i) % 3); if ([0, 1, 2].every(k => v.filter(x => x === k).length === 2)) best = Math.min(best, sum(v)); }
    assert.ok(Math.abs(sum(a) - best) < 1e-9);
  }
});
