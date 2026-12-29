// 產生線上試用版到 dist/：dashboard 的畫面 + 在瀏覽器裡跑的步步。
import { build } from 'esbuild';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url), at = p => new URL(p, root);
const edit = async (p, pairs) => { let s = await readFile(at(p), 'utf8'); for (const [a, b] of pairs) { if (!s.includes(a)) throw new Error(`${p} 找不到：${a}`); s = s.replace(a, b); } await writeFile(at(p), s); };
await rm(at('dist'), { recursive: true, force: true });
await cp(at('dashboard'), at('dist'), { recursive: true });
await cp(at('node_modules/sql.js/dist/sql-wasm-browser.wasm'), at('dist/sql-wasm.wasm'));
const { fileURLToPath } = await import('node:url');
await build({ entryPoints: [fileURLToPath(at('web/main.ts'))], outfile: fileURLToPath(at('dist/web.js')), bundle: true, minify: true, format: 'iife', target: 'es2022', logLevel: 'warning',
  plugins: [{ name: 'node-in-browser', setup(b) {
    b.onResolve({ filter: /^node:sqlite$/ }, () => ({ path: fileURLToPath(at('web/sqlite.ts')) }));
    b.onResolve({ filter: /^node:crypto$/ }, () => ({ path: 'crypto', namespace: 'stub' }));
    b.onResolve({ filter: /^(node:.*|fs|path|crypto)$/ }, () => ({ path: 'empty', namespace: 'stub' }));   // 讀檔、開程式：線上版用不到
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: a.path === 'crypto' ? 'exports.randomUUID = () => crypto.randomUUID()' : 'module.exports = {}', loader: 'js' }));
  } }] });
await edit('dist/index.html', [['<script type="module" src="app.js">', '<script src="web.js"></script>\n<script type="module" src="app.js">']]);
await edit('dist/sw.js', [["'app.js',", "'app.js', 'web.js', 'sql-wasm.wasm',"], ["'bubu-", "'bubu-web-"]]);
await edit('dist/manifest.webmanifest', [['"id": "/",', '"id": "/bubu/",']]);
await writeFile(at('dist/.nojekyll'), '');
console.log('好了：dist/');
