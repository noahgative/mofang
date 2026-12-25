// 把 src/solver.js 和 src/vision.js 内联进 src/page.html，生成可直接双击打开的 index.html
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'src/page.html'), 'utf8');
for (const [mark, file] of [['/*SOLVER*/', 'src/solver.js'], ['/*VISION*/', 'src/vision.js']]) {
  const code = fs.readFileSync(path.join(root, file), 'utf8');
  if (!html.includes(mark)) throw new Error(`src/page.html 缺少 ${mark} 占位符`);
  if (code.includes('</script')) throw new Error(`${file} 不能包含 </script`);
  html = html.replace(mark, () => code);
}
const out = path.join(root, 'index.html');
if (process.argv.includes('--check')) {
  if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== html) { console.error('index.html 不是最新的，请运行 npm run build'); process.exit(1); }
} else { fs.writeFileSync(out, html); console.log('已生成 index.html'); }
