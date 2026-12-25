const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../src/solver.js'), 'utf8');
const { makeCube, scramble, solveCube, moveName, outer } = new Function(src + ';return { makeCube, scramble, solveCube, moveName, outer }')();

function lcg(seed) { return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32; } // 固定种子，结果可复现
function mixed(N, rnd) { const c = makeCube(N), s = c.solved(); for (const m of scramble(N, rnd)) c.turn(s, m); return s; }

for (const [N, count] of [[3, 60], [4, 40], [5, 40], [6, 15], [7, 15], [8, 6], [9, 6], [10, 2], [15, 1], [20, 1]]) {
  for (const method of ['fast', 'layer']) test(`${N} 阶随机打乱可还原（${method}，${count} 次）`, () => {
    const rnd = lcg(N * 1000 + method.length), cube = makeCube(N);
    for (let i = 0; i < count; i++) {
      const st = mixed(N, rnd), { moves, stages } = solveCube(N, st, { method, rnd, time: .01 });
      for (const m of moves) cube.turn(st, m); // 从原始状态重放
      assert.ok(cube.isSolved(st));
      assert.equal(stages.reduce((a, s) => a + s.moves.length, 0), moves.length);
    }
  });
}

test('任意单层转动后都能还原', () => {
  for (const N of [3, 4, 5, 6]) {
    const cube = makeCube(N);
    for (let a = 0; a < 3; a++) for (let l = 0; l < N; l++) for (let t = 1; t < 4; t++) {
      const st = cube.turn(cube.solved(), { a, lo: l, hi: l, t });
      for (const m of solveCube(N, st, { time: .01 }).moves) cube.turn(st, m);
      assert.ok(cube.isSolved(st));
    }
  }
});

test('不可能的状态会报错', () => {
  const bad = (N, f, re) => { const s = makeCube(N).solved(); f(s); assert.throws(() => solveCube(N, s, { time: .01 }), re); };
  const swap = (s, a, b) => { [s[a], s[b]] = [s[b], s[a]]; };
  bad(3, s => { [s[8], s[9], s[20]] = [s[9], s[20], s[8]]; }, /拧转/);
  bad(3, s => swap(s, 5, 10), /翻转/);
  bad(5, s => swap(s, 14, 27), /翻转/);
  bad(4, s => { s[5] = 1; }, /每种颜色应有/);
});

test('公式书写', () => {
  for (const n of ['R', "U'", 'F2', 'L', 'D', "B'"]) assert.equal(moveName(outer(n, 5), 5), n);
  assert.equal(moveName({ a: 0, lo: 3, hi: 4, t: 3 }, 5), 'Rw');
  assert.equal(moveName({ a: 0, lo: 3, hi: 3, t: 3 }, 5), '2R');
});
