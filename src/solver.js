// ===== 魔方模型与求解核心（主线程和 Worker 共用） =====
// 面与颜色编号：0=U 1=R 2=F 3=D 4=L 5=B；坐标 x→右 y→上 z→朝向观察者
// 一步转动 m = {a:轴0/1/2, lo, hi:层号范围(沿轴正向 0..N-1), t:1..3 绕正轴右手方向的 90° 次数}
const FACES = 'URFDLB';
const NORM = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const faceOf = v => v[1] === 1 ? 0 : v[0] === 1 ? 1 : v[2] === 1 ? 2 : v[1] === -1 ? 3 : v[0] === -1 ? 4 : 5;
const rot90 = (v, a) => a === 0 ? [v[0], -v[2], v[1]] : a === 1 ? [v[2], v[1], -v[0]] : [-v[1], v[0], v[2]];

const cubeCache = new Map();
function makeCube(N) {
  if (cubeCache.has(N)) return cubeCache.get(N);
  const M = N - 1, NN = N * N, total = 6 * NN;
  // 贴纸编号 -> 层坐标
  function posOf(s) {
    const f = s / NN | 0, r = (s % NN) / N | 0, c = s % N;
    switch (f) {
      case 0: return [c, M, r];
      case 1: return [M, M - r, M - c];
      case 2: return [c, M - r, M];
      case 3: return [c, 0, M - r];
      case 4: return [0, M - r, c];
      default: return [M - c, M - r, 0];
    }
  }
  function idxOf(f, p) {
    const [x, y, z] = p;
    switch (f) {
      case 0: return z * N + x;
      case 1: return NN + (M - y) * N + (M - z);
      case 2: return 2 * NN + (M - y) * N + x;
      case 3: return 3 * NN + (M - z) * N + x;
      case 4: return 4 * NN + (M - y) * N + z;
      default: return 5 * NN + (M - y) * N + (M - x);
    }
  }
  const pos = Array.from({ length: total }, (_, s) => posOf(s));
  function spin(s, a) { // 贴纸绕 a 轴转 90° 后的编号
    const p = pos[s].map(v => 2 * v - M), q = rot90(p, a).map(v => (v + M) / 2);
    return idxOf(faceOf(rot90(NORM[s / NN | 0], a)), q);
  }
  const spinTab = [0, 1, 2].map(a => Int32Array.from({ length: total }, (_, s) => spin(s, a)));
  const cycles = [0, 1, 2].map(a => {
    const L = Array.from({ length: N }, () => []), seen = new Uint8Array(total);
    for (let s = 0; s < total; s++) {
      if (seen[s]) continue;
      const c = [s]; let q = spinTab[a][s];
      while (q !== s) { c.push(q); q = spinTab[a][q]; }
      c.forEach(k => seen[k] = 1);
      if (c.length === 4) L[pos[s][a]].push(...c);
    }
    return L.map(l => Int32Array.from(l));
  });
  function turn(st, m) {
    const t = m.t & 3; if (!t) return st;
    for (let l = m.lo; l <= m.hi; l++) {
      const c = cycles[m.a][l];
      for (let i = 0; i < c.length; i += 4) {
        const p = c[i], q = c[i + 1], r = c[i + 2], s = c[i + 3];
        const P = st[p], Q = st[q], R = st[r], S = st[s];
        if (t === 1) { st[q] = P; st[r] = Q; st[s] = R; st[p] = S; }
        else if (t === 2) { st[r] = P; st[s] = Q; st[p] = R; st[q] = S; }
        else { st[s] = P; st[p] = Q; st[q] = R; st[r] = S; }
      }
    }
    return st;
  }
  function track(s, m) { // 单个贴纸经过一步之后的位置
    const l = pos[s][m.a];
    if (l < m.lo || l > m.hi) return s;
    for (let i = m.t & 3; i--;) s = spinTab[m.a][s];
    return s;
  }
  const solved = () => Uint8Array.from({ length: total }, (_, s) => s / NN | 0);
  const isSolved = st => { for (let s = 0; s < total; s++) if (st[s] !== st[(s / NN | 0) * NN]) return false; return true; };
  const cube = { N, M, NN, total, pos, idxOf, turn, track, solved, isSolved, spinTab };
  cubeCache.set(N, cube);
  return cube;
}

// ---------- 转动的书写 ----------
const AXF = [[1, 4], [0, 3], [2, 5]]; // 每个轴的 [正向面, 负向面]
function moveName(m, N) {
  const M = N - 1, near = M - m.hi <= m.lo; // 靠近正向面
  const from = near ? N - m.hi : m.lo + 1, to = near ? N - m.lo : m.hi + 1;
  const f = FACES[AXF[m.a][near ? 0 : 1]], t = near ? 4 - m.t : m.t; // 面顺时针 = 绕外法线负转
  const base = from === 1 ? (to === 1 ? f : (to === 2 ? '' : to) + f + 'w') : from === to ? from + f : from + '-' + to + f;
  return base + (t === 1 ? '' : t === 2 ? '2' : "'");
}
function outer(name, N) { // 'R' "U'" 'F2' -> 转动
  const f = FACES.indexOf(name[0]), a = [1, 0, 2, 1, 0, 2][f], plus = f < 3;
  const q = name[1] === '2' ? 2 : name[1] === "'" ? 3 : 1, l = plus ? N - 1 : 0;
  return { a, lo: l, hi: l, t: plus ? 4 - q : q };
}
const alg = (s, N) => s.split(' ').map(x => outer(x, N));
const inv = m => ({ a: m.a, lo: m.lo, hi: m.hi, t: 4 - m.t });

function simplify(ms, N) { // 合并同轴连续转动
  let out = ms, len;
  do {
    len = out.length;
    const res = [];
    for (let i = 0; i < out.length;) {
      const a = out[i].a, v = new Int8Array(N); let j = i;
      for (; j < out.length && out[j].a === a; j++) for (let l = out[j].lo; l <= out[j].hi; l++) v[l] = (v[l] + out[j].t) & 3;
      if (j - i === 1) res.push(out[i]);
      else for (let l = 0; l < N;) {
        let e = l; while (e + 1 < N && v[e + 1] === v[l]) e++;
        if (v[l]) res.push({ a, lo: l, hi: e, t: v[l] });
        l = e + 1;
      }
      i = j;
    }
    out = res;
  } while (out.length < len);
  return out;
}

function scramble(N, rnd = Math.random) {
  const n = N === 3 ? 25 : Math.min(20 * (N - 2), 400), out = []; let last = -1;
  while (out.length < n) {
    const a = rnd() * 3 | 0; if (a === last) continue; last = a;
    const w = rnd() * Math.floor(N / 2) | 0, t = 1 + (rnd() * 3 | 0);
    out.push(rnd() < .5 ? { a, lo: 0, hi: w, t } : { a, lo: N - 1 - w, hi: N - 1, t });
  }
  return out;
}

// ---------- 24 个整体旋转 ----------
const ROTS = (() => {
  const seen = new Map(), start = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], q = [start];
  seen.set(JSON.stringify(start), start);
  while (q.length) {
    const m = q.pop();
    for (let a = 0; a < 3; a++) { const n = m.map(v => rot90(v, a).map(x => x + 0)), k = JSON.stringify(n); if (!seen.has(k)) { seen.set(k, n); q.push(n); } }
  }
  return [...seen.values()]; // m[i] = 第 i 个基向量的像
})();
const rotVec = (g, v) => [0, 1, 2].map(k => v[0] * g[0][k] + v[1] * g[1][k] + v[2] * g[2][k]);
const rotFace = (g, f) => faceOf(rotVec(g, NORM[f]));
function rotMove(g, m, N) {
  const a = g[m.a].findIndex(x => x), s = g[m.a][a];
  return s > 0 ? { a, lo: m.lo, hi: m.hi, t: m.t } : { a, lo: N - 1 - m.hi, hi: N - 1 - m.lo, t: 4 - m.t };
}

// ---------- 有向棱位 (f,g)：24 个；j 沿 f×g 方向 ----------
const DIR = [], DIRI = {};
for (let f = 0; f < 6; f++) for (let g = 0; g < 6; g++) if (g !== f && g % 3 !== f % 3) { DIRI[f * 6 + g] = DIR.length; DIR.push([f, g]); }
const REV = DIR.map(([f, g]) => DIRI[g * 6 + f]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const edgeCache = new Map();
function edgeIdx(cube) { // [p][j] -> [f 面贴纸, g 面贴纸]
  if (edgeCache.has(cube.N)) return edgeCache.get(cube.N);
  const { M, N, idxOf } = cube;
  const r = DIR.map(([f, g]) => {
    const d = cross(NORM[f], NORM[g]);
    return Array.from({ length: N }, (_, j) => {
      const p = [0, 1, 2].map(k => { const v = NORM[f][k] + NORM[g][k]; return v ? (v > 0 ? M : 0) : d[k] > 0 ? j : M - j; });
      return [idxOf(f, p), idxOf(g, p)];
    });
  });
  edgeCache.set(cube.N, r); return r;
}
const outerDirPerm = (() => { // 18 个外层转动对有向棱位的作用
  const out = [];
  for (const f of FACES) for (const s of ['', '2', "'"]) {
    const m = outer(f + s, 3), l = m.lo - 1, perm = DIR.map(([p, q]) => {
      let u = NORM[p], v = NORM[q];
      if (u[m.a] + v[m.a] === l) for (let i = m.t; i--;) { u = rot90(u, m.a); v = rot90(v, m.a); }
      return DIRI[faceOf(u) * 6 + faceOf(v)];
    });
    out.push({ name: f + s, perm });
  }
  return out;
})();

function permSign(p) { let s = 1; const seen = []; for (let i = 0; i < p.length; i++) { if (seen[i]) continue; let l = 0; for (let j = i; !seen[j]; j = p[j]) { seen[j] = 1; l++; } if (l % 2 === 0) s = -s; } return s; }

// ===== 3 阶：方块表示 =====
const cF = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const eF = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const cC = cF.map(t => t.map(x => x / 9 | 0)), eC = eF.map(t => t.map(x => x / 9 | 0));
class SolveError extends Error { }
function toCubies(f) { // 54 贴纸(数值=应在的面) -> {cp,co,ep,eo}
  const cp = [], co = [], ep = [], eo = [];
  for (let i = 0; i < 8; i++) {
    const c = cF[i].map(x => f[x]), o = c.findIndex(x => x === 0 || x === 3);
    const j = o < 0 ? -1 : cC.findIndex(k => k[0] === c[o] && k[1] === c[(o + 1) % 3] && k[2] === c[(o + 2) % 3]);
    if (j < 0) throw new SolveError('有角块的三种颜色组合不存在（或顺时针顺序颠倒），请检查 8 个角的颜色。');
    cp.push(j); co.push(o);
  }
  for (let i = 0; i < 12; i++) {
    const [a, b] = eF[i].map(x => f[x]);
    let j = eC.findIndex(k => k[0] === a && k[1] === b), o = 0;
    if (j < 0) { j = eC.findIndex(k => k[0] === b && k[1] === a); o = 1; }
    if (j < 0) throw new SolveError('有棱块的两种颜色组合不存在（例如同色或对面色相邻），请检查棱块。');
    ep.push(j); eo.push(o);
  }
  return { cp, co, ep, eo };
}
function checkCubies(c) {
  if (new Set(c.cp).size < 8) throw new SolveError('有角块重复出现，请检查 8 个角的颜色。');
  if (new Set(c.ep).size < 12) throw new SolveError('有棱块重复出现，请检查 12 条棱的颜色。');
  if (c.co.reduce((a, b) => a + b) % 3) throw new SolveError('有一个角块被原地拧转了，这个状态无法通过转动得到。');
}
function checkParity(c) {
  if (c.eo.reduce((a, b) => a + b) & 1) throw new SolveError('有一条棱被原地翻转了，这个状态无法通过转动得到。');
  if (permSign(c.cp) !== permSign(c.ep)) throw new SolveError('有两块被互换了位置，这个状态无法通过转动得到。');
}
const mul = (s, m) => ({
  cp: m.cp.map(i => s.cp[i]), co: m.cp.map((k, i) => (s.co[k] + m.co[i]) % 3),
  ep: m.ep.map(i => s.ep[i]), eo: m.ep.map((k, i) => (s.eo[k] + m.eo[i]) & 1),
});
const ID3 = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: Array(12).fill(0) };
const MN = []; for (const f of FACES) for (const s of ['', '2', "'"]) MN.push(f + s);
const MC = (() => { const c = makeCube(3); return MN.map(n => toCubies(c.turn(c.solved(), outer(n, 3)))); })();
const macro = s => s.split(' ').reduce((a, n) => mul(a, MC[MN.indexOf(n)]), ID3);

// ---------- 两阶段算法（Kociemba） ----------
const CNK = Array.from({ length: 13 }, (_, n) => Array.from({ length: 6 }, (_, k) => { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return Math.round(r); }));
function rankPerm(p, n) { let r = 0; for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++; r = r * (n - i) + c; } return r; }
function unrankPerm(r, n) { const d = []; for (let i = 1; i <= n; i++) { d.unshift(r % i); r = r / i | 0; } const a = Array.from({ length: n }, (_, i) => i); return d.map(k => a.splice(k, 1)[0]); }
const getTwist = c => { let r = 0; for (let i = 0; i < 7; i++) r = r * 3 + c.co[i]; return r; };
const getFlip = c => { let r = 0; for (let i = 0; i < 11; i++) r = r * 2 + c.eo[i]; return r; };
const getSlice = ep => { let r = 0, k = 4; for (let i = 11; i >= 0; i--) if (ep[i] >= 8) r += CNK[i][k--]; return r; };
let KT = null;
const P2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2
function kociembaTables() {
  if (KT) return KT;
  const tw = new Uint16Array(2187 * 18), fl = new Uint16Array(2048 * 18), sl = new Uint16Array(495 * 18);
  for (let i = 0; i < 2187; i++) { const co = []; let r = i, s = 0; for (let k = 6; k >= 0; k--) { co[k] = r % 3; s += co[k]; r = r / 3 | 0; } co[7] = (3 - s % 3) % 3; for (let m = 0; m < 18; m++) tw[i * 18 + m] = getTwist({ co: MC[m].cp.map((k, q) => (co[k] + MC[m].co[q]) % 3) }); }
  for (let i = 0; i < 2048; i++) { const eo = []; let r = i, s = 0; for (let k = 10; k >= 0; k--) { eo[k] = r & 1; s += eo[k]; r >>= 1; } eo[11] = s & 1; for (let m = 0; m < 18; m++) fl[i * 18 + m] = getFlip({ eo: MC[m].ep.map((k, q) => (eo[k] + MC[m].eo[q]) & 1) }); }
  for (let mask = 0; mask < 4096; mask++) {
    const e = []; let n = 0; for (let k = 0; k < 12; k++) if (mask >> k & 1) { e[k] = 8; n++; } else e[k] = 0;
    if (n === 4) { const i = getSlice(e); for (let m = 0; m < 18; m++) sl[i * 18 + m] = getSlice(MC[m].ep.map(k => e[k])); }
  }
  const cp = new Uint16Array(40320 * 10), ep = new Uint16Array(40320 * 10), sp = new Uint8Array(240), q = new Uint8Array(8);
  for (let i = 0; i < 40320; i++) {
    const p = unrankPerm(i, 8);
    for (let m = 0; m < 10; m++) {
      const c = MC[P2[m]];
      for (let k = 0; k < 8; k++) q[k] = p[c.cp[k]]; cp[i * 10 + m] = rankPerm(q, 8);
      for (let k = 0; k < 8; k++) q[k] = p[c.ep[k]]; ep[i * 10 + m] = rankPerm(q, 8);
    }
  }
  for (let i = 0; i < 24; i++) { const p = unrankPerm(i, 4); for (let m = 0; m < 10; m++) sp[i * 10 + m] = rankPerm([0, 1, 2, 3].map(k => p[MC[P2[m]].ep[k + 8] - 8]), 4); }
  const prune = (A, na, B, nb, b0, nm) => {
    const d = new Int8Array(na * nb).fill(-1); let q = [b0]; d[b0] = 0;
    for (let dep = 1; q.length; dep++) { const n = []; for (const s of q) { const a = s / nb | 0, b = s % nb; for (let m = 0; m < nm; m++) { const t = A[a * nm + m] * nb + B[b * nm + m]; if (d[t] < 0) { d[t] = dep; n.push(t); } } } q = n; }
    return d;
  };
  const s0 = getSlice(ID3.ep);
  return KT = { tw, fl, sl, cp, ep, sp, s0, pt: prune(tw, 2187, sl, 495, s0, 18), pf: prune(fl, 2048, sl, 495, s0, 18), pc: prune(cp, 40320, sp, 24, 0, 10), pe: prune(ep, 40320, sp, 24, 0, 10) };
}
function kociemba(c, budget = 500, good = 20) {
  const T = kociembaTables(), t0 = Date.now();
  let best = null, max = 31, stop = false; const path = [];
  const okNext = (m, p) => { const f = m / 3 | 0, g = p / 3 | 0; return p < 0 || (f !== g && !(f % 3 === g % 3 && f < g)); };
  function phase2(cc, d1) {
    const cp = rankPerm(cc.cp, 8), ep = rankPerm(cc.ep, 8), sp = rankPerm(cc.ep.slice(8).map(x => x - 8), 4);
    const h = Math.max(T.pc[cp * 24 + sp], T.pe[ep * 24 + sp]), p2 = [];
    const lim = Math.min(max - 1 - d1, 18);
    const dfs = (a, b, s, left, last) => {
      if (!left) return a + b + s === 0;
      for (let i = 0; i < 10; i++) {
        const m = P2[i]; if (!okNext(m, last)) continue;
        const x = T.cp[a * 10 + i], y = T.ep[b * 10 + i], z = T.sp[s * 10 + i];
        if (T.pc[x * 24 + z] >= left || T.pe[y * 24 + z] >= left) continue;
        p2[p2.length] = m; if (dfs(x, y, z, left - 1, m)) return true; p2.length--;
      }
      return false;
    };
    for (let d = h; d <= lim; d++) {
      if (d > 11 && best && Date.now() - t0 > budget) return;
      if (dfs(cp, ep, sp, d, d1 ? path[d1 - 1] : -1)) { best = [path.slice(0, d1), p2.slice()]; max = d1 + d; return; }
    }
  }
  function phase1(t, f, s, left, last, cur) {
    if (stop) return;
    if (!left) {
      if (t || f || s !== T.s0) return;
      phase2(cur, path.length);
      if (max <= good || (best && Date.now() - t0 > budget)) stop = true;
      return;
    }
    for (let m = 0; m < 18; m++) {
      if (!okNext(m, last)) continue;
      const x = T.tw[t * 18 + m], y = T.fl[f * 18 + m], z = T.sl[s * 18 + m];
      if (T.pt[x * 495 + z] >= left || T.pf[y * 495 + z] >= left) continue;
      path.push(m); phase1(x, y, z, left - 1, m, mul(cur, MC[m])); path.pop();
      if (stop) return;
    }
  }
  const t = getTwist(c), f = getFlip(c), s = getSlice(c.ep);
  for (let d = Math.max(T.pt[t * 495 + s], T.pf[f * 495 + s]); d < max && !stop; d++) { phase1(t, f, s, d, -1, c); if (best && Date.now() - t0 > budget) break; }
  return best.map(p => p.map(m => MN[m]));
}

// ---------- 分层法（底十字 → 前两层 → 顶面 → 顶层） ----------
const YROT = { U: 'U', D: 'D', F: 'R', R: 'B', B: 'L', L: 'F' };
const yAlg = (s, k) => { while (k--) s = s.replace(/[A-Z]/g, c => YROT[c]); return s; };
let CROSS = null;
function crossTable() {
  if (CROSS) return CROSS;
  // 四条底棱的 (位置*2+朝向)
  const mv = MC.map(m => { const r = []; m.ep.forEach((k, i) => { for (let o = 0; o < 2; o++) r[k * 2 + o] = i * 2 + ((o + m.eo[i]) & 1); }); return r; });
  const d = new Int8Array(24 ** 4).fill(-1), key = a => ((a[0] * 24 + a[1]) * 24 + a[2]) * 24 + a[3];
  let q = [[8, 10, 12, 14]]; d[key(q[0])] = 0;
  for (let k = 1; q.length; k++) { const n = []; for (const s of q) for (const m of mv) { const t = s.map(x => m[x]), i = key(t); if (d[i] < 0) { d[i] = k; n.push(t); } } q = n; }
  return CROSS = { d, mv, key };
}
function dijkstra(start, key, goal, macros) { // 小状态空间最短路
  const dist = new Map([[key(start), 0]]), from = new Map(), Q = [[start]]; // 按步数分桶
  for (let c = 0; c < Q.length; c++) for (const s of Q[c] || []) {
    const k = key(s); if (dist.get(k) !== c) continue;
    if (goal(s)) { const out = []; for (let x = k; from.has(x);) { const [p, m] = from.get(x); out.unshift(m.s); x = p; } return { moves: out.join(' ').split(' ').filter(Boolean), state: s }; }
    for (const m of macros) {
      const t = mul(s, m.c), kk = key(t), nc = c + m.n;
      if (!dist.has(kk) || dist.get(kk) > nc) { dist.set(kk, nc); from.set(kk, [k, m]); (Q[nc] = Q[nc] || []).push(t); }
    }
  }
  return null;
}
let LB = null;
function lblMacros() {
  if (LB) return LB;
  const mk = s => ({ s, n: s.split(' ').length, c: macro(s) }), U = ['U', 'U2', "U'"].map(mk);
  const around = l => l.flatMap(s => [0, 1, 2, 3].map(k => mk(yAlg(s, k))));
  const slot = [0, 1, 2, 3].map(k => ['U', 'U2', "U'"].flatMap(u => [`R ${u} R'`, `F' ${u} F`]).map(s => mk(yAlg(s, k))));
  return LB = {
    U, slot,
    oll: U.concat(around(["F R U R' U' F'", "F U R U' R' F'", "R U R' U R U2 R'", "R U2 R' U' R U' R'", "R U R' U R U' R' U R U2 R'", "R U2 R2 U' R2 U' R2 U2 R", "R U R' U' R' F R F'", "F R U R' U' R U R' U' F'"])),
    pll: U.concat(around(["R U' R U R U R U' R' U' R2", "R2 U R U R' U' R' U' R' U R'", "R U R' U' R' F R2 U' R' U' R U R' F'", "R' F R' B2 R F' R' B2 R2", "R2 B2 R F R' B2 R F' R", "R U R' F' R U R' U' R' F R2 U' R'"])),
  };
}
function layered(c) {
  const stages = [], { d, mv, key } = crossTable(), L = lblMacros();
  // 底十字
  let e = [4, 5, 6, 7].map(k => { const i = c.ep.indexOf(k); return i * 2 + c.eo[i]; }), ms = [];
  while (d[key(e)] > 0) { const m = mv.findIndex(m => d[key(e.map(x => m[x]))] === d[key(e)] - 1); ms.push(MN[m]); e = e.map(x => mv[m][x]); c = mul(c, MC[m]); }
  stages.push(['cross', ms]); ms = [];
  // 前两层：槽 k 对应角 [DFR,DRB,DBL,DLF]、棱 [FR,BR,BL,FL]
  const sc = [4, 7, 6, 5], se = [8, 11, 10, 9]; let open = [0, 1, 2, 3];
  while (open.length) {
    let best = null; const macros = L.U.concat(open.flatMap(k => L.slot[k]));
    for (const k of open) {
      const ks = s => { const a = s.cp.indexOf(sc[k]), b = s.ep.indexOf(se[k]); return a * 3 + s.co[a] + 24 * (b * 2 + s.eo[b]); };
      const goal = ks(ID3), r = dijkstra(c, ks, s => ks(s) === goal, macros);
      if (!best || r.moves.length < best.moves.length) best = { ...r, k };
    }
    c = best.state; ms.push(...best.moves); open = open.filter(k => k !== best.k);
  }
  stages.push(['f2l', ms]);
  let r = dijkstra(c, s => s.co.slice(0, 4).join('') + s.eo.slice(0, 4).join(''), s => !(s.co.some(x => x) || s.eo.some(x => x)), L.oll);
  stages.push(['oll', r.moves]); c = r.state;
  r = dijkstra(c, s => s.cp.slice(0, 4).join('') + s.ep.slice(0, 4).join(''), s => s.cp.every((x, i) => x === i) && s.ep.every((x, i) => x === i), L.pll);
  stages.push(['pll', r.moves]);
  return stages;
}

// ===== 高阶：降阶法 =====
const now = () => Date.now();
const cenCache = new Map();
function centerGeo(cube) {
  if (cenCache.has(cube.N)) return cenCache.get(cube.N);
  const { N, M, NN, total, pos, idxOf, track } = cube, n = N - 2;
  const gmap = ROTS.map(g => { // 整体旋转对贴纸编号的映射
    const r = new Int32Array(total);
    for (let s = 0; s < total; s++) r[s] = idxOf(rotFace(g, s / NN | 0), rotVec(g, pos[s].map(v => 2 * v - M)).map(v => (v + M) / 2));
    return r;
  });
  const X = (c, t) => ({ a: 0, lo: c, hi: c, t }), Uy = t => ({ a: 1, lo: M, hi: M, t });
  const u = (x, z) => idxOf(0, [x, M, z]);
  const uCell = new Int32Array(n * n); for (let x = 1; x <= n; x++) for (let z = 1; z <= n; z++) uCell[(x - 1) * n + z - 1] = u(x, z);
  const src = [0, 1, 2, 3].map(t => { const r = new Int32Array(n * n); if (t) for (let i = 0; i < n * n; i++) r[i] = track(uCell[i], X((i / n | 0) + 1, 4 - t)); return r; });
  // 三循环换子：[S1, U^k S2 U^-k]
  const comm = [];
  for (let t = 1; t < 4; t++) for (const k of [1, 3]) for (let j = 0; j < 4; j++) {
    const tri = new Int32Array(n * n * 3).fill(-1);
    for (let c = 1; c <= n; c++) for (let c2 = 1; c2 <= n; c2++) if (c !== c2) {
      const seq = [X(c, t), Uy(k), X(c2, t), Uy(4 - k), X(c, 4 - t), Uy(k), X(c2, 4 - t), Uy(4 - k)];
      const go = s => seq.reduce(track, s), pre = s => j ? track(s, Uy(4 - j)) : s;
      const p0 = u(c, k === 1 ? c2 : M - c2), p1 = go(p0), p2 = go(p1), o = ((c - 1) * n + c2 - 1) * 3;
      tri[o] = pre(p0); tri[o + 1] = pre(p1); tri[o + 2] = pre(p2);
    }
    comm.push({ t, k, j, tri });
  }
  const g3 = [ROTS[0], ROTS.find(g => g[0][1] === 1), ROTS.find(g => g[0][2] === 1)].map(g => ROTS.indexOf(g));
  const res = { n, gmap, uCell, src, comm, g3, X, Uy };
  cenCache.set(N, res); return res;
}

function solveCenters(cube, st0, tgt, noise, rnd, limit) {
  // tgt[f] = f 面应有的颜色；贪心地挑「每步收益」最高的宏
  const { N, M, turn } = cube, G = centerGeo(cube), { n, gmap, uCell, src, comm, g3 } = G, NN = cube.NN;
  const st = st0.slice(), out = [], maxW = N > 14 ? 2 : N > 9 ? 3 : n;
  let wrong = 0; for (let f = 0; f < 6; f++) for (let i = 0; i < n * n; i++) { const s = f * NN + ((i / n | 0) + 1) * N + i % n + 1; if (st[s] !== tgt[f]) wrong++; }
  const gain = new Int8Array(n * n), u = new Uint8Array(n * n), sc = new Uint8Array(n * n), W = new Uint8Array(n * n), WR = new Uint8Array(n * n), col = new Int32Array(n);
  const rotI = [0, 1, 2, 3].map(k => { const r = new Int32Array(n * n); for (let x = 0; x < n; x++) for (let z = 0; z < n; z++) { let a = x, b = z; for (let i = 0; i < k; i++) { const p = n - 1 - b; b = a; a = p; } r[x * n + z] = a * n + b; } return r; }); // 旋转 k 后 (x,z) 处来自哪里
  const big = N > 6;
  let tau = big ? n * n / 4 : Infinity, best;
  const jit = () => noise ? 1 + noise * rnd() : 1;
  const consider = (g, cost, make) => { if (g <= 0) return false; const r = g / cost * jit(); if (r > best.r) best = { r, g, make }; if (r >= tau) { apply(make(), g); return true; } return false; };
  const apply = (ms, g) => { for (const m of ms) { turn(st, m); out.push(m); } wrong -= g; };
  while (wrong > 0) {
    if (out.length > limit) return null;
    best = { r: 0 }; let applied = false;
    // 单步半转
    for (const gi of g3) for (let again = true; again;) {
      again = false; const gm = gmap[gi], g = ROTS[gi];
      for (let c = 0; c < n; c++) {
        let v = 0;
        for (let z = 0; z < n; z++) for (const [a, b] of [[uCell[c * n + z], src[2][c * n + z]], [src[1][c * n + z], src[3][c * n + z]]]) {
          const A = gm[a], B = gm[b], fa = tgt[A / NN | 0], fb = tgt[B / NN | 0], x = st[A], y = st[B];
          v += (y === fa) + (x === fb) - (x === fa) - (y === fb);
        }
        col[c] = N % 2 && c === (n - 1) / 2 ? -9999 : v; // 不移动奇数阶的固定中心
      }
      let s = 0, lo = 0, B = 0, bl = 0, bh = 0;
      for (let c = 0; c < n; c++) { if (s <= 0) { s = 0; lo = c; } s += col[c]; if (s > B) { B = s; bl = lo; bh = c; } }
      if (consider(B, 1, () => [rotMove(g, { a: 0, lo: bl + 1, hi: bh + 1, t: 2 }, N)])) { again = applied = true; if (!wrong) return out; }
    }
    for (let gi = 0; gi < 24; gi++) {
      const gm = gmap[gi], g = ROTS[gi], cu = tgt[rotFace(g, 0)];
      // 三步宏：S U^k S'
      for (let t = 1; t < 4; t++) {
        const cs = tgt[rotFace(g, [0, 5, 3, 2][t])];
        for (let j = 0; j < 4; j++) {
          for (let i = 0; i < n * n; i++) { u[i] = st[gm[uCell[rotI[j][i]]]]; sc[i] = st[gm[src[t][i]]]; }
          let done = false;
          for (let lo = 0; lo < n && !done; lo++) {
            W.set(u);
            for (let hi = lo; hi < n && hi - lo < maxW && !done; hi++) {
              for (let z = 0; z < n; z++) W[hi * n + z] = sc[hi * n + z];
              for (let k = 1; k < 4 && !done; k++) {
                const R = rotI[k]; let v = 0;
                for (let x = 0, i = 0; x < n; x++) {
                  if (x < lo || x > hi) for (let z = 0; z < n; z++, i++) v += (W[R[i]] === cu) - (u[i] === cu);
                  else for (let z = 0; z < n; z++, i++) v += (W[R[i]] === cs) - (sc[i] === cs);
                }
                if (v > 0 && consider(v, j ? 4 : 3, () => { const q = (j ? [G.Uy(j)] : []); const S = { a: 0, lo: lo + 1, hi: hi + 1, t }; q.push(S, G.Uy(k), inv(S)); return q.map(m => rotMove(g, m, N)); })) { applied = done = true; if (!wrong) return out; }
              }
            }
          }
        }
      }
      // 换子块
      for (const cm of comm) for (let again = true; again;) {
        again = false; let any = 0; const tri = cm.tri;
        for (let i = 0, o = 0; i < n * n; i++, o += 3) {
          if (tri[o] < 0) { gain[i] = -99; continue; }
          const a = gm[tri[o]], b = gm[tri[o + 1]], c = gm[tri[o + 2]], x = st[a], y = st[b], z = st[c];
          const fa = tgt[a / NN | 0], fb = tgt[b / NN | 0], fc = tgt[c / NN | 0];
          const v = gain[i] = (x === fb) + (y === fc) + (z === fa) - (x === fa) - (y === fb) - (z === fc); if (v > 0) any += v;
        }
        if (!any || (big && any / 8 < tau && any / 7 <= best.r)) continue;
        let B = 0, R = null;
        for (let l = 0; l < n; l++) {
          col.fill(0);
          for (let h = l; h < n; h++) {
            let s = 0, lo = 0;
            for (let c = 0; c < n; c++) { col[c] += gain[h * n + c]; if (s <= 0) { s = 0; lo = c; } s += col[c]; if (s > B) { B = s; R = [l + 1, h + 1, lo + 1, c + 1]; } }
          }
        }
        if (B && consider(B, cm.j ? 8 : 7, () => {
          const S1 = { a: 0, lo: R[0], hi: R[1], t: cm.t }, S2 = { a: 0, lo: R[2], hi: R[3], t: cm.t }, K = G.Uy(cm.k), K1 = G.Uy(4 - cm.k);
          return (cm.j ? [G.Uy(cm.j)] : []).concat([S1, K, S2, K1, inv(S1), K, inv(S2)]).map(m => rotMove(g, m, N));
        })) { applied = true; again = big; if (!wrong) return out; }
      }
    }
    if (applied) continue;
    if (!best.r) throw new SolveError('中心块无法继续，请检查中心颜色。');
    if (big) tau = best.r * (N > 10 ? .8 : .9); else apply(best.make(), best.g);
  }
  return out;
}

// ---------- 棱块配对 ----------
let ES = null;
function edgeSetups() {
  if (ES) return ES;
  const a0 = DIRI[4 * 6 + 2], b0 = DIRI[2 * 6 + 1]; // (L,F) 与 (F,R)
  const q2 = "R U R'".split(' ').map(n => outerDirPerm.find(m => m.name === n).perm), c0 = DIR.findIndex((_, p) => q2.reduce((x, m) => m[x], p) === b0);
  const inverse = outerDirPerm.map(m => { const r = []; m.perm.forEach((q, p) => r[q] = p); return r; });
  const d3 = new Int8Array(13824).fill(-1), v3 = new Int8Array(13824), d2 = new Int8Array(576).fill(-1), v2 = new Int8Array(576);
  let q = [(a0 * 24 + b0) * 24 + c0]; d3[q[0]] = 0;
  const list = [];
  for (let k = 1; q.length; k++) { const n = []; for (const s of q) { list.push(s); const a = s / 576 | 0, b = (s / 24 | 0) % 24, c = s % 24; inverse.forEach((m, i) => { const t = (m[a] * 24 + m[b]) * 24 + m[c]; if (d3[t] < 0) { d3[t] = k; v3[t] = i; n.push(t); } }); } q = n; }
  q = [a0 * 24 + b0]; d2[q[0]] = 0; const pairs = [];
  for (let k = 1; q.length; k++) { const n = []; for (const s of q) { pairs.push(s); const a = s / 24 | 0, b = s % 24; inverse.forEach((m, i) => { const t = m[a] * 24 + m[b]; if (d2[t] < 0) { d2[t] = k; v2[t] = i; n.push(t); } }); } q = n; }
  return ES = { a0, b0, c0, d3, v3, d2, v2, list: Int32Array.from(list), pairs: Int32Array.from(pairs) };
}
function readEdges(cube, st, inv) { // Lab[p*N+j] = 有向颜色编号
  const E = edgeIdx(cube), N = cube.N, L = new Int16Array(24 * N);
  for (let p = 0; p < 24; p++) for (let j = 1; j < N - 1; j++) { const [a, b] = E[p][j], v = DIRI[inv[st[a]] * 6 + inv[st[b]]]; L[p * N + j] = v === undefined ? -1 : v; }
  return L;
}
function pairEdges(cube, st0, inv6, noise, rnd, limit) {
  const { N, M, turn } = cube, S = edgeSetups(), st = st0.slice(), out = [], odd = N % 2, mid = M / 2, J = N / 2 - 1, K = N / 2, WT = 1.5;
  const free = []; for (let j = 1; j < M; j++) if (odd ? j !== mid : j !== J && j !== K) free.push(j);
  const depths = free.filter(j => j < M - j);
  const m8 = new Uint8Array(24 * 24 * N), ref = new Int16Array(24);
  const inA = new Uint8Array(N);
  const runs = () => { let r = 0; for (let j = 1; j < M; j++) if (inA[j] && !inA[j - 1]) r++; return r; };
  for (; ;) {
    const L = readEdges(cube, st, inv6);
    let score = 0; const full = 12 * (free.length + (odd ? 0 : WT));
    for (let p = 0; p < 24; p++) ref[p] = odd ? L[p * N + mid] : L[p * N + J] === L[p * N + K] ? L[p * N + J] : -1;
    for (let p = 0; p < 24; p++) if (ref[p] >= 0) { if (!odd) score += WT / 2; for (const j of free) score += (L[p * N + j] === ref[p]) / 2; }
    if (score >= full - 1e-6) return out;
    if (out.length > limit) return null;
    const ok = (p, j, r) => r >= 0 && L[p * N + j] === r ? 1 : 0;
    const base = new Float64Array(24); for (let p = 0; p < 24; p++) base[p] = ref[p] < 0 ? 0 : (odd ? 0 : WT) + free.reduce((s, j) => s + ok(p, j, ref[p]), 0);
    let best = { r: 0 };
    const keep = (g, cost, type, key) => { const r = g / cost * (noise ? 1 + noise * rnd() : 1); if (g > 1e-6 && r > best.r) best = { r, type, key, A: inA.slice() }; };
    // 三棱轮换：S(A) · R U R' · S(A)'
    for (const s of S.list) {
      const a = s / 576 | 0, b = (s / 24 | 0) % 24, c = s % 24, old = base[a] + base[b] + base[c];
      if (old >= 3 * (free.length + (odd ? 0 : WT))) continue;
      for (let o = 0; o < (odd ? 1 : 3); o++) {
        inA.fill(0); let ra = ref[a], rb = ref[b], rc = ref[c], v = 0;
        if (o) {
          const x = o === 1 ? J : K, y = o === 1 ? K : J; inA[x] = 1;
          const f = (p, q) => L[p * N + x] === L[q * N + y] ? L[p * N + x] : -1;
          ra = f(c, a); rb = f(a, b); rc = f(b, c);
        }
        if (!odd) v = WT * ((ra >= 0) + (rb >= 0) + (rc >= 0));
        for (const j of free) {
          const x = ok(a, j, ra) + ok(b, j, rb) + ok(c, j, rc), y = ok(c, j, ra) + ok(a, j, rb) + ok(b, j, rc);
          const pick = y > x || (y === x && inA[j - 1]); inA[j] = pick; v += pick ? y : x;
        }
        if (v > old) keep(v - old, 3 + 2 * runs() + S.d3[s], 3, s);
      }
    }
    // 两棱互换：S(A) · 翻棱公式 · S(A)'
    for (const s of S.pairs) {
      const a = s / 24 | 0, b = s % 24, ar = REV[a], br = REV[b], old = base[a] + base[b];
      if (old >= 2 * (free.length + (odd ? 0 : WT))) continue;
      const at = (p, j) => L[p * N + j];
      for (let o = 0; o < (odd ? 1 : 3); o++) {
        inA.fill(0); let ra = ref[a], rb = ref[br], v = 0;
        if (o) {
          const x = o === 1 ? J : K, y = o === 1 ? K : J; inA[x] = 1;
          ra = at(br, x) === at(a, y) ? at(a, y) : -1; rb = at(b, x) === at(ar, y) ? at(b, x) : -1;
        }
        if (!odd) v = WT * ((ra >= 0) + (rb >= 0));
        for (const j of depths) {
          const m = M - j;
          const v0 = ok(a, j, ra) + ok(a, m, ra) + ok(br, j, rb) + ok(br, m, rb);
          const v1 = ok(br, j, ra) + ok(a, m, ra) + ok(b, j, rb) + ok(ar, m, rb);
          const v2 = ok(a, j, ra) + ok(br, m, ra) + ok(ar, j, rb) + ok(b, m, rb);
          const v3 = ok(ar, j, ra) + ok(ar, m, ra) + ok(b, j, rb) + ok(b, m, rb);
          const pj = inA[j - 1], pm = inA[m + 1] || 0, prev = pj + 2 * pm, vs = [v0, v1, v2, v3], mx = Math.max(...vs);
          const pick = vs[prev] === mx ? prev : vs.indexOf(mx);
          inA[j] = pick & 1; inA[m] = pick >> 1; v += mx;
        }
        if (v > old) keep(v - old, 7 + 2 * runs() + S.d2[s], 2, s);
      }
    }
    if (!best.r) throw new SolveError('棱块无法继续配对，请检查棱块颜色。');
    const ms = []; let k = best.key;
    if (best.type === 3) while (S.d3[k] > 0) { const m = outerDirPerm[S.v3[k]]; ms.push(outer(m.name, N)); k = (m.perm[k / 576 | 0] * 24 + m.perm[(k / 24 | 0) % 24]) * 24 + m.perm[k % 24]; }
    else while (S.d2[k] > 0) { const m = outerDirPerm[S.v2[k]]; ms.push(outer(m.name, N)); k = m.perm[k / 24 | 0] * 24 + m.perm[k % 24]; }
    const sl = []; for (let j = 1; j < M;) { if (!best.A[j]) { j++; continue; } let e = j; while (best.A[e + 1]) e++; sl.push({ a: 1, lo: j, hi: e, t: 1 }); j = e + 1; }
    ms.push(...sl, ...alg(best.type === 3 ? "R U R'" : "R U R' F R' F' R", N), ...sl.map(inv));
    for (const m of ms) { turn(st, m); out.push(m); }
  }
}

// ---------- 状态检查 ----------
function validate(N, st) {
  const cube = makeCube(N), { M, NN, idxOf } = cube, CN = ['白', '红', '绿', '黄', '橙', '蓝'];
  const cnt = Array(6).fill(0); for (const c of st) cnt[c]++;
  const bad = cnt.findIndex(c => c !== NN);
  if (bad >= 0) throw new SolveError(`每种颜色应有 ${NN} 块，目前 ` + cnt.map((c, i) => c === NN ? '' : `${CN[i]}色 ${c} 块`).filter(Boolean).join('、') + '。');
  if (N % 2) { const c = [0, 1, 2, 3, 4, 5].map(f => st[f * NN + (NN - 1) / 2]); if (new Set(c).size < 6) throw new SolveError('六个面的正中心必须是六种不同的颜色。'); }
  const n2 = Math.floor((N - 1) / 2);
  for (let r = 1; r <= n2; r++) for (let c = 1; c < M; c++) { // 每个中心轨道每色 4 块
    if (r === c && c * 2 === M) continue;
    if (N % 2 && r * 2 === M && c >= r) continue;
    if (c > M - r || c < r) continue;
    const k = Array(6).fill(0);
    for (let f = 0; f < 6; f++) { let a = r, b = c; for (let i = 0; i < 4; i++) { k[st[f * NN + a * N + b]]++; const q = b; b = M - a; a = q; } }
    if (k.some(x => x !== 4)) throw new SolveError(`中心块第 ${r + 1} 行第 ${c + 1} 列这一组（六个面旋转对应的 24 块）里，每种颜色应恰好 4 块，请检查录入。`);
  }
}
const SCHEMES = ROTS.map(g => [0, 1, 2, 3, 4, 5].map(f => rotFace(g, f))); // 标准配色的 24 种朝向：面 -> 颜色
const facelets3 = (cube, st, inv6) => { const { N, NN } = cube, k = [0, N % 2 ? (N - 1) / 2 : 1, N - 1], r = []; for (let f = 0; f < 6; f++) for (const a of k) for (const b of k) r.push(inv6[st[f * NN + a * N + b]]); if (N % 2) for (let f = 0; f < 6; f++) r[f * 9 + 4] = f; return r; };
const invert = t => { const r = []; t.forEach((c, f) => r[c] = f); return r; };

// ===== 总入口 =====
function solveCube(N, st0, opt = {}) {
  const cube = makeCube(N), { NN, M, turn } = cube, rnd = opt.rnd || Math.random, say = opt.progress || (() => { });
  const st = Uint8Array.from(st0), stages = [];
  validate(N, st);
  if (cube.isSolved(st)) return { stages, moves: [] };
  const push = (id, ms) => { ms = simplify(ms, N); if (!ms.length) return; for (const m of ms) turn(st, m); stages.push({ id, moves: ms }); };
  let schemes = N % 2 ? [[0, 1, 2, 3, 4, 5].map(f => st[f * NN + (NN - 1) / 2])] : SCHEMES;
  const std = SCHEMES.some(s => s.every((c, f) => c === schemes[0][f])), T = opt.time || 1;
  { // 角块先行检查（奇数阶可用任意配色；偶数阶按标准配色）
    const i6 = invert(schemes[0]), f3 = facelets3(cube, st, i6);
    try {
      const f = f3.slice(); if (N % 2 === 0) { const s = makeCube(3).solved(); eF.flat().forEach(i => f[i] = s[i]); }
      const c = toCubies(f); checkCubies(c);
      if (N % 2) checkParity(c);
    } catch (e) { if (e instanceof SolveError && !std) e.message += '（当前六面中心的排列也不是标准配色。）'; throw e; }
  }
  if (N > 3) {
    // 0. 奇偶预处理：某一深度的翼棱置换为奇，则先转 1 次该深度的内层
    const i6 = invert(schemes[0]), L = readEdges(cube, st, i6), odd = [];
    for (let d = 1; d < M / 2; d++) {
      const p = Array.from({ length: 24 }, (_, q) => L[q * N + d]);
      if (p.some(x => x < 0)) throw new SolveError(`第 ${d + 1} 层的棱块有不存在的颜色组合（同色或对面色），请检查。`);
      if (new Set(p).size < 24) throw new SolveError(`第 ${d + 1} 层的棱块有重复，请检查棱的颜色。`);
      if (permSign(p) < 0) odd.push(d);
    }
    if (N % 2) { const p = Array.from({ length: 24 }, (_, q) => L[q * N + M / 2]); if (p.some(x => x < 0) || new Set(p).size < 24) throw new SolveError('正中间的棱块有错误或重复，请检查。'); }
    const count = (s, sch) => { let v = 0; for (let f = 0; f < 6; f++) for (let r = 1; r < M; r++) for (let c = 1; c < M; c++) v += s[f * NN + r * N + c] === sch[f]; return v; };
    const pre = [], tmp = st.slice();
    for (let i = 0; i < odd.length;) {
      let e = i; while (odd[e + 1] === odd[e] + 1) e++;
      let best = null;
      for (let a = 0; a < 3; a++) for (const side of [0, 1]) for (const t of [1, 3]) {
        const m = side ? { a, lo: odd[i], hi: odd[e], t } : { a, lo: M - odd[e], hi: M - odd[i], t }, s = turn(tmp.slice(), m), v = Math.max(...schemes.map(q => count(s, q)));
        if (!best || v > best.v) best = { v, m };
      }
      pre.push(best.m); turn(tmp, best.m); i = e + 1;
    }
    push('parity', pre);
    // 1. 中心
    say('center');
    if (N % 2 === 0) schemes = schemes.map(s => [count(st, s), s]).sort((a, b) => b[0] - a[0]).slice(0, 4).map(x => x[1]);
    let best = null, t0 = now();
    for (let i = 0; !i || now() - t0 < 700 * T; i++) {
      const sch = schemes[i % schemes.length], r = solveCenters(cube, st, sch, i < schemes.length ? 0 : .5, rnd, best ? best.len + 8 : 1e9);
      if (!r) continue; const ms = simplify(r, N); if (!best || ms.length < best.len) best = { len: ms.length, ms, sch };
    }
    push('center', best.ms); schemes = [best.sch];
  }
  const inv6 = invert(schemes[0]);
  if (N > 3) {
    // 2. 棱
    say('edge');
    const PLL = (() => { const h = N / 2, r = { a: 0, lo: h, hi: N - 2, t: 2 }, u = { a: 1, lo: h, hi: M, t: 2 }; return [r, outer('U2', N), r, u, r, u]; })();
    let best = null, t0 = now();
    for (let i = 0; !i || now() - t0 < 900 * T; i++) {
      const r = pairEdges(cube, st, inv6, i ? .5 : 0, rnd, best ? best.len + 8 : 1e9); if (!r) continue;
      const ms = simplify(r, N), s = st.slice(); for (const m of ms) turn(s, m);
      const c = toCubies(facelets3(cube, s, inv6)), par = permSign(c.cp) !== permSign(c.ep), len = ms.length + (par ? 6 : 0);
      if (!best || len < best.len) best = { len, ms, par };
    }
    push('edge', best.ms);
    if (best.par) push('pll2', PLL);
  }
  // 3. 三阶
  say('three');
  const c = toCubies(facelets3(cube, st, inv6)); checkCubies(c);
  checkParity(c);
  const res = opt.method === 'layer' ? layered(c) : (([a, b]) => [['phase1', a], ['phase2', b]])(kociemba(c, 500 * T));
  for (const [id, names] of res) push(id, names.map(n => outer(n, N)));
  if (!cube.isSolved(st)) throw new Error('内部校验未通过');
  return { stages, moves: stages.flatMap(s => s.moves) };
}
