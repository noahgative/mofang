// 把 src/solver.js 内联进 src/page.html，生成可直接双击打开的 index.html
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'src/page.html'), 'utf8');
const solver = fs.readFileSync(path.join(root, 'src/solver.js'), 'utf8');
if (!page.includes('/*SOLVER*/')) throw new Error('src/page.html 缺少 /*SOLVER*/ 占位符');
if (solver.includes('</script')) throw new Error('src/solver.js 不能包含 </script');
const html = page.replace('/*SOLVER*/', () => solver);
const out = path.join(root, 'index.html');
if (process.argv.includes('--check')) {
  if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== html) { console.error('index.html 不是最新的，请运行 npm run build'); process.exit(1); }
} else { fs.writeFileSync(out, html); console.log('已生成 index.html'); }
