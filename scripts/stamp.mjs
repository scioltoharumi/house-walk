// 公開する前に実行する：node scripts/stamp.mjs
// 読み込むファイルの URL に版の番号（?v=…）を付け直す。版が変わると URL が変わるので、
// ブラウザが古いファイルを使い続けることがなくなる（GitHub Pages は 10 分間キャッシュさせる）。
// vendor/ のファイルは中身が変わらないので付けない。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const plan = fs.readFileSync(path.join(root, 'js/plan.js'), 'utf8');
const v = /VERSION = 'v([0-9.]+)/.exec(plan)?.[1];
if (!v) throw new Error('js/plan.js に VERSION がありません');

const files = [];
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
walk(path.join(root, 'js'));
let n = 0;
for (const f of files) {
  const a = fs.readFileSync(f, 'utf8');
  const b = a.replace(/(['"])(\.{1,2}\/[^'"\s]*?\.js)(?:\?v=[^'"]*)?\1/g, (m, q, p) => (p.includes('vendor/') ? `${q}${p}${q}` : `${q}${p}?v=${v}${q}`));
  if (a !== b) { fs.writeFileSync(f, b); n++; }
}
const ix = path.join(root, 'index.html'), h = fs.readFileSync(ix, 'utf8');
const h2 = h.replace(/src="js\/app\.js(?:\?v=[^"]*)?"/, `src="js/app.js?v=${v}"`);
if (h !== h2) { fs.writeFileSync(ix, h2); n++; }
console.log(`版 ${v} を付けました（書き換えたファイル: ${n}）`);
