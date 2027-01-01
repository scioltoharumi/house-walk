// 照明の器具。形・明るさ・光の広がり方と、図面に合わせた仮の配置。
// 明るさ（ルーメン）は、メーカーを決める前の一般的な目安。器具1台は [形, 階, x, z, 高さ, 向き] で表す
import * as THREE from '../vendor/three.module.min.js';

// at: 'c' 天井・'p' 天井から吊る・'w' 壁  n: 光の集まり方（大きいほど狭い）  iso: まわり全部へ広がるぶんの割合  h: 床からの高さ（吊る・壁）
export const LAMPS = {
  S: { name: 'シーリングライト', note: '直径50cm。1台で部屋全体を照らす', lm: 3800, at: 'c', n: 1, iso: 0.2, r: 0.25, drop: 0.1 },
  M: { name: '小型シーリング', note: '直径20cm。トイレ・ホール・収納向け', lm: 1000, at: 'c', n: 1, iso: 0.25, r: 0.1, drop: 0.08 },
  D: { name: 'ダウンライト', note: '天井に埋め込む。器具が目立たない', lm: 600, at: 'c', n: 2, iso: 0, r: 0.05, drop: 0.02 },
  P: { name: 'ペンダント（かさ）', note: '吊り下げて、真下を照らす', lm: 800, at: 'p', n: 1.5, iso: 0.08, r: 0.16, h: 1.45 },
  G: { name: 'ペンダント（丸いガラス）', note: '吊り下げて、まわり全体を照らす', lm: 800, at: 'p', n: 1, iso: 1, r: 0.12, h: 1.5 },
  R: { name: 'ダクトレール', note: '長さ1.5mのレールにスポット3台。向きを変えられる', lm: 1500, at: 'c', n: 4, iso: 0, r: 0.05, drop: 0.16, len: 1.5 },
  L: { name: 'ライン照明', note: '長さ1.2mの棒状。手元を影になりにくく照らす', lm: 2500, at: 'c', n: 1, iso: 0.1, r: 0.05, drop: 0.05, len: 1.2 },
  B: { name: '壁付け（ブラケット）', note: 'いちばん近い壁に付く。階段・枕元向け', lm: 500, at: 'w', n: 1, iso: 1, r: 0.07, h: 1.9 },
};
/** 光の色。目が慣れるぶん、実際の色温度より差を弱めて見せる */
export const TINTS = { warm: { name: '電球色', k: 2700, c: [1.12, 0.97, 0.74] }, mid: { name: '温白色', k: 3500, c: [1.07, 1, 0.88] }, day: { name: '昼白色', k: 5000, c: [1.01, 1.01, 1] } };

// 仮の配置。図面に照明の指定は無いので、部屋の用途と家具の位置から置いた
export const LIGHTS0 = [
  ['D', 0, 0.9, 1.5, 0, 0], ['D', 0, 2.5, 1.5, 0, 0], ['D', 0, 0.8, 3.7, 0, 0], ['D', 0, 1.9, 3.7, 0, 0], ['D', 0, 1.3, 5.05, 0, 0], ['B', 0, 3.31, 4.4, 2.2, 0],
  ['D', 0, 1.05, 6.25, 0, 0], ['D', 0, 1.05, 7.1, 0, 0], ['M', 0, 0.95, 8.7, 0, 0], ['M', 0, 2.45, 6.9, 0, 0], ['M', 0, 2.1, 8.95, 0, 0],
  ['S', 1, 1.65, 1.35, 0, 0], ['P', 1, 0.6, 3.3, 1.45, 0], ['P', 1, 1.15, 3.3, 1.45, 0], ['L', 1, 1.1, 6.4, 0, 0], ['D', 1, 1.95, 4.9, 0, 0], ['D', 1, 2.0, 7.1, 0, 0],
  ['D', 1, 2.9, 5.98, 0, 0], ['M', 1, 2.9, 7.1, 0, 0], ['S', 1, 1.7, 8.8, 0, 0], ['B', 1, 3.31, 4.7, 2.2, 0],
  ['S', 2, 1.7, 1.5, 0, 0], ['D', 2, 1.7, 3.9, 0, 0], ['D', 2, 0.75, 3.75, 0, 0], ['M', 2, 1.3, 5.3, 0, 0], ['M', 2, 1.33, 7.2, 0, 0],
  ['D', 2, 2.0, 5.75, 0, 0], ['D', 2, 2.9, 6.2, 0, 0], ['M', 2, 2.9, 7.3, 0, 0], ['D', 2, 2.0, 7.35, 0, 0], ['S', 2, 1.7, 8.95, 0, 0],
];

export const glow = new THREE.MeshStandardMaterial({ color: 0xf6f3ec, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.4 });
const white = new THREE.MeshStandardMaterial({ color: 0xf1f0ec, roughness: 0.55, side: THREE.DoubleSide });
const black = new THREE.MeshStandardMaterial({ color: 0x26282b, roughness: 0.5, metalness: 0.3 });

/** 部品 [材料, 形, x, y, z, 傾き] の一覧。原点は器具の付け根（天井・壁の面）。壁付けは +z が部屋側 */
const SPOT = [-0.55, 0, 0.55];
function parts(t, cord) {
  const cyl = (a, b, h, open) => new THREE.CylinderGeometry(a, b, h, 28, 1, !!open), box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
  if (t === 'S') return [[white, cyl(0.25, 0.25, 0.03), 0, -0.015, 0], [glow, cyl(0.245, 0.21, 0.07), 0, -0.065, 0]];
  if (t === 'M') return [[white, cyl(0.1, 0.1, 0.02), 0, -0.01, 0], [glow, cyl(0.098, 0.085, 0.06), 0, -0.05, 0]];
  if (t === 'D') return [[white, cyl(0.062, 0.058, 0.008), 0, -0.004, 0], [glow, cyl(0.045, 0.045, 0.004), 0, -0.0095, 0]];
  if (t === 'P') return [[black, cyl(0.04, 0.04, 0.025), 0, -0.012, 0], [black, cyl(0.004, 0.004, cord - 0.16), 0, -(cord - 0.16) / 2, 0], [white, cyl(0.035, 0.16, 0.16, true), 0, -cord + 0.08, 0], [glow, new THREE.SphereGeometry(0.05, 20, 14), 0, -cord + 0.06, 0]];
  if (t === 'G') return [[black, cyl(0.04, 0.04, 0.025), 0, -0.012, 0], [black, cyl(0.004, 0.004, cord - 0.24), 0, -(cord - 0.24) / 2, 0], [black, cyl(0.025, 0.035, 0.04), 0, -cord + 0.25, 0], [glow, new THREE.SphereGeometry(0.12, 28, 20), 0, -cord + 0.12, 0]];
  if (t === 'L') return [[white, box(0.07, 0.03, 1.2), 0, -0.015, 0], [glow, box(0.06, 0.025, 1.19), 0, -0.042, 0]];
  if (t === 'R') return [[black, box(0.035, 0.02, 1.5), 0, -0.01, 0], ...SPOT.flatMap((z) => [[black, cyl(0.008, 0.008, 0.05), 0, -0.045, z], [black, cyl(0.03, 0.036, 0.1), 0, -0.11, z], [glow, cyl(0.03, 0.03, 0.004), 0, -0.162, z]])];
  return [[white, box(0.09, 0.09, 0.02), 0, 0, 0.01], [white, box(0.02, 0.02, 0.05), 0, 0, 0.04], [glow, cyl(0.055, 0.055, 0.16), 0, 0, 0.1]];
}

/** 置いた器具 { t, y（付け根の高さ）, x, z, cord, ry } の一覧を、材料ごとに1つの形へまとめる */
export function lampMeshes(list) {
  const by = new Map(), m4 = new THREE.Matrix4();
  for (const l of list) for (const [mat, geo, x, y, z] of parts(l.t, l.cord)) {
    const g = geo.toNonIndexed(); geo.dispose();
    g.translate(x, y, z).applyMatrix4(m4.makeRotationY(l.ry).setPosition(l.x, l.y, l.z));
    if (!by.has(mat)) by.set(mat, []); by.get(mat).push(g);
  }
  return [...by].map(([mat, gs]) => {
    const out = new THREE.BufferGeometry();
    for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2]]) {
      const a = new Float32Array(gs.reduce((s, g) => s + g.attributes[k].array.length, 0)); let o = 0;
      for (const g of gs) { a.set(g.attributes[k].array, o); o += g.attributes[k].array.length; }
      out.setAttribute(k, new THREE.BufferAttribute(a, n));
    }
    gs.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(out, mat); mesh.castShadow = false; mesh.receiveShadow = false; return mesh;
  });
}

/** 計算に渡す光の元 { x, y, z, lm, n, iso, r2 } */
export function lampSources(list) {
  return list.flatMap((l) => {
    const q = LAMPS[l.t], s = { n: q.n, iso: q.iso, r2: q.at === 'c' ? 0.3 : q.r * q.r + 0.01 };   // r2: ごく近くで強くなりすぎないための値（天井の器具のまわりに、升目のむらが出るのを防ぐ）
    const y = l.y - (q.at === 'p' ? l.cord - 0.05 : q.at === 'c' ? q.drop : 0), dx = Math.sin(l.ry), dz = Math.cos(l.ry);
    if (q.len) return [-1, 0, 1].map((i) => ({ ...s, lm: q.lm / 3, y, x: l.x + dx * i * q.len * 0.36, z: l.z + dz * i * q.len * 0.36 }));
    return [{ ...s, lm: q.lm, y, x: l.x + (q.at === 'w' ? dx * 0.12 : 0), z: l.z + (q.at === 'w' ? dz * 0.12 : 0) }];
  });
}

/** 選ぶボタンの絵（横から見た形） */
export const lampIcon = (t) => ({
  S: '<path d="M4 4h32"/><path class="g" d="M7 5h26l-3 6H10z"/>', M: '<path d="M4 4h32"/><path class="g" d="M14 5h12l-1.5 6h-9z"/>', D: '<path d="M4 7h11M25 7h11M15 7V3h10v4"/><path class="g" d="M16 8h8l4 10H12z"/>',
  P: '<path d="M4 2h32M20 2v9M18 11h4l7 8H11z"/><circle class="g" cx="20" cy="19" r="2.5"/>', G: '<path d="M4 2h32M20 2v7"/><circle class="g" cx="20" cy="15" r="6"/>',
  R: '<path d="M4 3h32M6 5h28M10 5v3M20 5v3M30 5v3"/><path class="g" d="M8 8h4v6H8zM18 8h4v6h-4zM28 8h4v6h-4z"/>', L: '<path d="M4 3h32"/><path class="g" d="M7 5h26v4H7z"/>', B: '<path d="M10 1v20M10 11h7"/><path class="g" d="M17 4h6v14h-6z"/>',
})[t];
