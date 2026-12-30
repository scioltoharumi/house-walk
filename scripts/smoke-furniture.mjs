// furniture.js の検算。node scripts/smoke-furniture.mjs
// 全 kind × 向き4方向で build を呼び、(1) Group が返る (2) メッシュ数 1〜45
// (3) 形が占有範囲から各方向 2cm 以内（上は h+0.5 まで、下は y0 より下に出ない）を確かめる。
import { THREE } from '../js/detail/kit.js';
import { build, builders } from '../js/detail/furniture.js';

// 代表的な寸法 [kind, 幅w, 奥行d, 高さh, 色]
const CASES = [
  ['bed', 1.52, 2.085, 0.45],
  ['bed', 1.09, 2.085, 0.45],
  ['bed', 1.52, 2.085, 0.45, undefined, { join: 1 }],
  ['bed', 1.1, 2.06, 0.45, '#7a8f6a'],
  ['sofa', 1.2, 0.88, 0.75],
  ['sofa', 1.2, 0.88, 0.75, '#445566'],
  ['table', 1.6, 0.9, 0.72],
  ['table', 1.6, 0.9, 0.72, undefined, { shape: 'oval' }],
  ['chair', 0.4, 0.4, 0.45],
  ['desk', 1.69, 0.48, 0.72],
  ['desk', 1.69, 0.46, 0.72],
  ['fridge', 0.7, 0.7, 1.8],
  ['shelf', 1.19, 0.46, 0.9],
  ['loft', 1.1, 2.16, 0.8],
  ['loft', 1.1, 2.16, 2.3],
  ['cupboard', 1.19, 0.46, 2.0],
  ['sewing', 0.42, 0.2, 0.3],
  ['pc', 0.6, 0.44, 0.45],
  ['piano', 1.56, 0.675, 1.25],
  ['bike', 0.5, 1.7, 1.0],
  ['washer', 0.63, 0.63, 1.0],
  ['washer', 0.72, 0.72, 1.0],
  ['closet', 0.9, 0.585, 2.4],
  ['shoebox', 1.6, 0.4, 2.38],
  ['counter', 2.13, 0.53, 0.85],
  ['counter', 0.65, 0.12, 0.85],
];
const FACES = ['n', 'e', 's', 'w'];
const TOL = 0.02, EPS = 1e-6;
const CX = 3.2, CZ = -5.7, Y0 = 0.4;   // 原点から外した位置と床の高さで試す

let fail = 0, total = 0;
const seen = new Set();
const f3 = (v) => v.toFixed(3);

for (const [kind, w, d, h, color, extra] of CASES) {
  seen.add(kind);
  for (const face of FACES) {
    total++;
    const ns = face === 'n' || face === 's';
    const sx = ns ? w : d, sz = ns ? d : w;      // 向きに応じて平面の占有範囲を入れ替える
    const item = {
      kind, name: `${kind}-test`, face, color,
      x0: CX - sx / 2, x1: CX + sx / 2, z0: CZ - sz / 2, z1: CZ + sz / 2, y0: Y0, h, ...extra,
    };
    const label = `${kind} ${w}x${d}x${h} face=${face}${color ? ' ' + color : ''}`;
    const errs = [];
    let g = null, count = 0, top = NaN;
    try {
      g = build(item);
    } catch (e) {
      errs.push(`例外: ${e.message}`);
    }
    if (g && g.isGroup) {
      g.updateMatrixWorld(true);
      g.traverse((o) => { if (o.isMesh) count++; });
      if (count < 1 || count > 45) errs.push(`メッシュ数 ${count} が 1〜45 の範囲外`);
      if (g.userData.name !== item.name) errs.push('g.userData.name が入っていない');
      const b = new THREE.Box3().setFromObject(g);
      top = b.max.y - Y0;
      if (b.min.x < item.x0 - TOL) errs.push(`x0 側に ${f3(item.x0 - b.min.x)} はみ出し`);
      if (b.max.x > item.x1 + TOL) errs.push(`x1 側に ${f3(b.max.x - item.x1)} はみ出し`);
      if (b.min.z < item.z0 - TOL) errs.push(`z0 側に ${f3(item.z0 - b.min.z)} はみ出し`);
      if (b.max.z > item.z1 + TOL) errs.push(`z1 側に ${f3(b.max.z - item.z1)} はみ出し`);
      if (b.min.y < Y0 - EPS) errs.push(`床より下に ${f3(Y0 - b.min.y)} 出ている`);
      if (b.max.y > Y0 + h + 0.5) errs.push(`上端 ${f3(top)} が h+0.5 を超える`);
      if (![b.min.x, b.max.x, b.min.y, b.max.y, b.min.z, b.max.z].every(Number.isFinite)) errs.push('範囲が数値でない');
    } else if (!errs.length) {
      errs.push('Group が返らない');
    }
    if (errs.length) {
      fail++;
      console.log(`FAIL ${label}: ${errs.join(' / ')}`);
    } else {
      console.log(`PASS ${label}  メッシュ ${count}  上端 ${f3(top)}`);
    }
  }
}

// 検算していない kind が無いこと、知らない kind は null を返すこと
for (const k of Object.keys(builders)) {
  if (!seen.has(k)) { fail++; console.log(`FAIL ${k}: 検算の対象に入っていない`); }
}
if (build({ kind: 'unknown-kind', x0: 0, x1: 1, z0: 0, z1: 1, y0: 0, h: 1 }) !== null) {
  fail++; console.log('FAIL 知らない kind で null が返らない');
}

console.log(`\n${total} 件中 ${total - fail} 件 PASS / ${fail} 件 FAIL`);
process.exit(fail ? 1 : 0);
