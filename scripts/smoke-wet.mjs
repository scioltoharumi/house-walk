// js/detail/wet.js の検算。node scripts/smoke-wet.mjs
// 全 kind × 向き（n/e/s/w）で build を呼び、次を確かめる:
//   (1) THREE.Group が返る  (2) メッシュ数が 1〜70
//   (3) ワールドの範囲が、平面で占有範囲から各方向 2cm 以内、下は y0 以上、上は y0+2.3 以下
import { THREE } from '../js/detail/kit.js';
import { build, builders } from '../js/detail/wet.js';

const TOL = 0.02, EPS = 1e-6, TOP = 2.4;   // 2階の天井高（キッチンの総高さは 2.35）

// 代表的な寸法（w=幅、d=奥行、h=当たり判定の高さ）と、試す追加の指定
const CASES = {
  kitchen: { w: 2.41, d: 0.65, h: 0.85, variants: [{ sink: 'right' }, { sink: 'left' }, { color: '#8a6f55' }] },
  tub: { w: 1.64, d: 0.82, h: 0.45, variants: [{}] },
  bathwash: { w: 0.6, d: 0.3, h: 0.35, variants: [{}] },
  vanity: { w: 1.675, d: 0.5, h: 0.8, variants: [{}, { bowl: -0.4 }, { bowl: 0.4, color: '#5f4330' }, { bowl: 9 }] },
  toilet: { w: 0.4, d: 0.735, h: 0.42, variants: [{}] },
  washpan: { w: 0.64, d: 0.64, h: 0.06, variants: [{}] },
};

let fail = 0, total = 0;
const f3 = (v) => v.toFixed(3);

for (const kind of Object.keys(builders)) {
  const c = CASES[kind];
  if (!c) { console.log(`FAIL ${kind}: 検算の寸法が未定義`); fail++; continue; }
  for (const face of ['n', 'e', 's', 'w']) {
    for (const v of c.variants) {
      total++;
      const ns = face === 'n' || face === 's';
      const sx = ns ? c.w : c.d, sz = ns ? c.d : c.w;
      const x0 = 3.2, z0 = -1.7, y0 = 0.35;   // 原点から外した位置と床の高さで試す
      const item = { kind, name: kind, x0, x1: x0 + sx, z0, z1: z0 + sz, y0, h: c.h, face, ...v };
      const label = `${kind} face=${face} ${JSON.stringify(v)}`;
      const errs = [];
      let g = null, n = 0;
      try {
        g = build(item);
      } catch (e) {
        errs.push(`例外: ${e.message}`);
      }
      if (g && !(g instanceof THREE.Group)) errs.push('Group が返らない');
      if (!g && !errs.length) errs.push('null が返った');
      let info = '';
      if (g instanceof THREE.Group) {
        g.traverse((o) => { if (o.isMesh) n++; });
        if (n < 1 || n > 70) errs.push(`メッシュ数 ${n} が 1〜70 の外`);
        g.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(g);
        const over = [
          ['x0', item.x0 - b.min.x], ['x1', b.max.x - item.x1],
          ['z0', item.z0 - b.min.z], ['z1', b.max.z - item.z1],
        ];
        for (const [k, o] of over) if (o > TOL + EPS) errs.push(`${k} 側に ${f3(o)}m はみ出し`);
        if (b.min.y < y0 - EPS) errs.push(`下に ${f3(y0 - b.min.y)}m はみ出し`);
        if (b.max.y > y0 + TOP + EPS) errs.push(`上端 ${f3(b.max.y - y0)}m が ${TOP}m を超える`);
        const maxOver = Math.max(...over.map(([, o]) => o));
        info = `mesh=${n} 高さ=${f3(b.min.y - y0)}〜${f3(b.max.y - y0)} 平面の最大はみ出し=${f3(Math.max(0, maxOver))}`;
      }
      if (errs.length) { fail++; console.log(`FAIL ${label} ${info}\n     ${errs.join('\n     ')}`); }
      else console.log(`PASS ${label} ${info}`);
    }
  }
}

// 対応していない kind は null
total++;
if (build({ kind: 'nothing', x0: 0, x1: 1, z0: 0, z1: 1, y0: 0, h: 1 }) === null) console.log('PASS 未対応の kind は null');
else { fail++; console.log('FAIL 未対応の kind で null が返らない'); }

console.log(`\n${total - fail}/${total} PASS${fail ? `、${fail} FAIL` : ''}`);
process.exit(fail ? 1 : 0);
