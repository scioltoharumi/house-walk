// 設備・家具を細かく作るための共通部品。
// 各モジュール（wet.js, furniture.js）は build(item) で THREE.Group を返す。
//
// item: { kind, name, x0, x1, z0, z1, y0, h, face, L, ...任意 }
//   x0〜x1, z0〜z1: 平面の占有範囲（m。X=東、Z=南）。y0: 置く床の高さ。h: 当たり判定の高さ
//   face: 正面が向く方角 'n'（北=-Z）'e'（東=+X）'s'（南=+Z）'w'（西=-X）
//
// frame(item) が返す g の中は「ローカル座標」で作る:
//   原点 = 占有範囲の中心の床。+y = 上。+z = 正面（部屋側）。+x = 正面から見て右。
//   幅 w は x 方向（-w/2〜+w/2）、奥行 d は z 方向（-d/2 が背面=壁側、+d/2 が正面）。
import * as THREE from '../../vendor/three.module.min.js';

export { THREE };

const cache = new Map();
/** 色と質感から材料を作る（同じ指定は使い回す）。o: { rough, metal, opacity, emissive, side } */
export function mat(color, o = {}) {
  const key = [color, o.rough ?? 0.7, o.metal ?? 0, o.opacity ?? 1, o.emissive ?? 0, o.side ?? 0].join('|');
  if (!cache.has(key)) {
    cache.set(key, new THREE.MeshStandardMaterial({
      color, roughness: o.rough ?? 0.7, metalness: o.metal ?? 0,
      transparent: (o.opacity ?? 1) < 1, opacity: o.opacity ?? 1, depthWrite: (o.opacity ?? 1) >= 1,
      emissive: o.emissive ?? 0x000000, side: o.side === 2 ? THREE.DoubleSide : THREE.FrontSide,
    }));
  }
  return cache.get(key);
}

/** よく使う材料 */
export const M = {
  white: mat(0xf5f5f3, { rough: 0.55 }),          // 白い化粧板・樹脂
  cab: mat(0xf2efe9, { rough: 0.56 }),            // 造作・収納の扉（デザインの切り替えで色が変わる）
  ceramic: mat(0xfafafa, { rough: 0.15 }),        // 陶器
  acrylic: mat(0xf7f7f5, { rough: 0.25 }),        // 浴槽など
  steel: mat(0xc9ccd0, { rough: 0.35, metal: 0.85 }),  // ステンレス
  chrome: mat(0xe6e8ea, { rough: 0.12, metal: 1 }),    // 水栓・取っ手
  black: mat(0x1e1f21, { rough: 0.6 }),
  dark: mat(0x3a3d42, { rough: 0.6 }),
  seam: mat(0x9a9da1, { rough: 0.8 }),   // 扉と本体のすき間（濃くすると、遠目に黒い点線に見える）
  gray: mat(0x9aa0a6, { rough: 0.7 }),
  lightGray: mat(0xd9dcdf, { rough: 0.7 }),
  wood: mat(0xc9a779, { rough: 0.65 }),           // 明るい木目色
  woodMid: mat(0xa67c52, { rough: 0.65 }),
  woodDark: mat(0x5f4330, { rough: 0.6 }),
  counter: mat(0xeeeae2, { rough: 0.4 }),         // 人工大理石
  fabricGray: mat(0x8c9299, { rough: 0.95 }),
  fabricBeige: mat(0xcfc4b2, { rough: 0.95 }),
  linen: mat(0xf2efe8, { rough: 0.95 }),          // 布団・枕
  mirror: mat(0xdfe6ea, { rough: 0.04, metal: 1 }),
  glass: mat(0xbfe0ee, { rough: 0.05, opacity: 0.3 }),
  rubber: mat(0x222222, { rough: 0.9 }),
  glassBlack: mat(0x15171a, { rough: 0.08, metal: 0.3 }),  // IH・ガラストップ
};

const ROT = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };

/** item の占有範囲に合わせた Group を作る。戻り値 { g, w, d, h } */
export function frame(item) {
  const g = new THREE.Group();
  const face = item.face || 's';
  g.position.set((item.x0 + item.x1) / 2, item.y0, (item.z0 + item.z1) / 2);
  g.rotation.y = ROT[face];
  const ns = face === 'n' || face === 's';
  const w = ns ? item.x1 - item.x0 : item.z1 - item.z0;
  const d = ns ? item.z1 - item.z0 : item.x1 - item.x0;
  g.userData.name = item.name || '';
  return { g, w, d, h: item.h };
}

/** 直方体（ローカル座標の範囲で指定）。name を省くと親の名前が使われる */
export function box(g, x0, x1, y0, y1, z0, z1, material, name) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), material);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  if (name) m.userData.name = name;
  g.add(m);
  return m;
}

/** 円柱。(x,y,z) は中心。axis は軸の向き 'x' 'y' 'z' */
export function cyl(g, x, y, z, r, len, material, axis = 'y', name, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), material);
  m.position.set(x, y, z);
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  if (name) m.userData.name = name;
  g.add(m);
  return m;
}

/** 任意の形（ジオメトリを渡す）。(x,y,z) は位置 */
export function mesh(g, geometry, material, x = 0, y = 0, z = 0, name) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  if (name) m.userData.name = name;
  g.add(m);
  return m;
}
