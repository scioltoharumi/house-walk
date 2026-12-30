// 暮らしの持ち物（大人2人＋3歳の子ども1人の、よくある持ち物の目安）。
// 図面には無い。置き場所・数・大きさは一般的な家庭を想定した仮のもので、設定で表示を切り替える。
// 当たり判定は付けない（歩くと突き抜ける）。物を置いたときの「見た目の狭さ」を確かめるためのもの。
//
// 描く数を抑えるため、同じ階・同じ材料の形は1つにまとめる。
import { THREE, mat, M } from './kit.js?v=0.13.0';

const col = (hex, rough = 0.85, metal = 0) => mat(hex, { rough, metal });

/** 階ごとの Group の配列を返す（userData.lv = 階）。p: { FL } */
export function buildStuff({ FL }) {
  const buckets = new Map();   // 階|材料 → { L, m, pos[], nor[] }
  let cur = new THREE.Matrix4(), curL = 0, seed = 20261229;
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pickOf = (a) => a[Math.floor(rnd() * a.length)];
  const tmp = new THREE.Matrix4(), e = new THREE.Euler();

  /** これから作る形の置き場所を決める。(x,z) は平面の位置、y は床からの高さ、rot は向き（0 = 手前が南） */
  const T = (L, x, z, y = 0, rot = 0) => { curL = L; cur = new THREE.Matrix4().makeRotationY(rot).setPosition(x, FL[L] + y, z); };
  const push = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    tmp.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(e.set(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)).premultiply(cur);
    const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(tmp);
    const key = curL + '|' + m.uuid;
    if (!buckets.has(key)) buckets.set(key, { L: curL, m, pos: [], nor: [] });
    const b = buckets.get(key);
    b.pos.push(g.attributes.position.array); b.nor.push(g.attributes.normal.array);
  };
  const bx = (x0, x1, y0, y1, z0, z1, m, rx = 0, ry = 0, rz = 0) => push(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, rx, ry, rz);
  /** 円柱（r = 下の半径、r2 = 上の半径）。axis: 軸の向き */
  const cy = (x, y, z, r, len, m, axis = 'y', r2 = r, seg = 12) => push(new THREE.CylinderGeometry(r2, r, len, seg), m, x, y, z, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? Math.PI / 2 : 0);
  const sp = (x, y, z, r, m, sx = 1, sy = 1, sz = 1) => push(new THREE.SphereGeometry(r, 12, 8), m, x, y, z, 0, 0, 0, sx, sy, sz);

  // ---- 色 ----
  const C = {
    card: col(0xb8946a), tape: col(0xd9c9a8), clear: mat(0xdfe6ea, { rough: 0.3, opacity: 0.55 }), lid: col(0xf1f1ee, 0.6),
    navy: col(0x2f3b52), denim: col(0x4a6384), white: col(0xf3f1ec), cream: col(0xe9dfc9), beige: col(0xcdbb9d), gray: col(0x8f9499), char: col(0x3d4045),
    black: col(0x1f2022), brown: col(0x6b4a32), camel: col(0xb5895a), olive: col(0x6c7350), red: col(0xc2463c), pink: col(0xe7a7b0), yellow: col(0xf0c544),
    orange: col(0xe8893a), green: col(0x5d9b6a), mint: col(0xa8d5c2), sky: col(0x7fb6dc), blue: col(0x3f6fb5), purple: col(0x8d79b8), leaf: col(0x4c7a45),
    terracotta: col(0xb86f4d), steel: M.steel, chrome: M.chrome, wood: M.wood, woodMid: M.woodMid, plastic: col(0xf4f4f2, 0.45), darkPl: col(0x2a2c30, 0.5),
    paper: col(0xfafaf7, 0.9), screen: mat(0x101418, { rough: 0.15 }), rubber: M.rubber, soil: col(0x4a3a2c),
  };
  const ADULT = [C.navy, C.white, C.gray, C.char, C.beige, C.denim, C.olive, C.black, C.camel, C.cream, C.sky];
  const KID = [C.yellow, C.red, C.sky, C.pink, C.mint, C.orange, C.green, C.white, C.purple];
  const TOY = [C.red, C.yellow, C.blue, C.green, C.orange];
  const BOOK = [C.red, C.navy, C.cream, C.green, C.orange, C.white, C.purple, C.sky, C.brown];

  // ---- 部品（T で置き場所を決めてから呼ぶ。座標はその場所からの相対）----
  /** 靴1足。len: 長さ。爪先が +z */
  const shoes = (x, z, len, m, sole = C.white, hi = 0.085) => {
    for (const s of [-1, 1]) {
      const c = x + s * len * 0.22, w = len * 0.17;
      bx(c - w, c + w, 0, 0.02, z - len / 2, z + len / 2, sole);
      bx(c - w * 0.95, c + w * 0.95, 0.02, hi, z - len / 2, z + len * 0.12, m);
      bx(c - w * 0.95, c + w * 0.95, 0.02, Math.min(hi, 0.05), z + len * 0.12, z + len / 2 - 0.006, m);
    }
  };
  const bottle = (x, y, z, r, h, m, cap = C.white) => { cy(x, y + h * 0.4, z, r, h * 0.8, m); cy(x, y + h * 0.9, z, r * 0.45, h * 0.2, cap); };
  /** 立てて並べた本。x0〜x1 に並べる。背が +z を向く */
  const books = (x0, x1, y, z, depth = 0.17, hMin = 0.18, hMax = 0.26) => {
    for (let x = x0; x < x1 - 0.012;) { const t = Math.min(x1 - x, 0.014 + rnd() * 0.03), h = hMin + rnd() * (hMax - hMin); bx(x, x + t - 0.002, y, y + h, z - depth, z, pickOf(BOOK)); x += t; }
  };
  /** 平積みの本 */
  const pile = (x, y, z, n, w = 0.21, d = 0.28) => { for (let i = 0; i < n; i++) { const o = (rnd() - 0.5) * 0.02; bx(x - w / 2 + o, x + w / 2 + o, y + i * 0.022, y + i * 0.022 + 0.02, z - d / 2, z + d / 2, pickOf(BOOK)); } };
  /** パイプに掛けた服。パイプは x 方向。x: 位置、y: パイプの高さ、w: 肩幅、len: 丈 */
  const hang = (x, y, z, w, len, m, t = 0.035) => {
    cy(x, y + 0.02, z, 0.004, 0.06, C.chrome);
    bx(x - t / 2, x + t / 2, y - 0.07, y - 0.03, z - w * 0.32, z + w * 0.32, m);
    bx(x - t / 2, x + t / 2, y - len, y - 0.07, z - w / 2, z + w / 2, m);
  };
  /** 服をずらっと掛ける。x0〜x1 に、色の組 set から */
  const rail = (x0, x1, y, z, set, w, lenMin, lenMax, pitch = 0.07) => {
    cy((x0 + x1) / 2, y, z, 0.014, x1 - x0, C.chrome, 'x');
    for (let x = x0 + 0.06; x < x1 - 0.05; x += pitch * (0.8 + rnd() * 0.5)) hang(x, y, z, w * (0.9 + rnd() * 0.15), lenMin + rnd() * (lenMax - lenMin), pickOf(set), 0.025 + rnd() * 0.03);
  };
  /** たたんだ布の山（タオル・服） */
  const folded = (x, y, z, n, w, d, set, t = 0.035) => { for (let i = 0; i < n; i++) bx(x - w / 2, x + w / 2, y + i * t, y + (i + 1) * t - 0.003, z - d / 2, z + d / 2, pickOf(set)); };
  /** ふた付きの収納ケース */
  const caseBox = (x0, x1, y, h, z0, z1, body = C.clear, lid = C.lid) => { bx(x0, x1, y, y + h - 0.02, z0, z1, body); bx(x0 - 0.008, x1 + 0.008, y + h - 0.02, y + h, z0 - 0.008, z1 + 0.008, lid); };
  const carton = (x0, x1, y, h, z0, z1) => { bx(x0, x1, y, y + h, z0, z1, C.card); bx((x0 + x1) / 2 - 0.025, (x0 + x1) / 2 + 0.025, y + h, y + h + 0.001, z0, z1, C.tape); };
  /** ぬいぐるみ（くま） */
  const plush = (x, y, z, s = 1, m = C.camel) => {
    sp(x, y + 0.09 * s, z, 0.09 * s, m, 1, 1.05, 0.9); sp(x, y + 0.22 * s, z, 0.07 * s, m);
    for (const k of [-1, 1]) { sp(x + k * 0.055 * s, y + 0.28 * s, z, 0.025 * s, m); sp(x + k * 0.09 * s, y + 0.11 * s, z + 0.02 * s, 0.03 * s, m, 1, 1.4, 1); sp(x + k * 0.05 * s, y + 0.03 * s, z + 0.07 * s, 0.035 * s, m); }
    sp(x, y + 0.21 * s, z + 0.06 * s, 0.025 * s, C.cream);
  };
  /** 積み木 */
  const blocks = (x, y, z, n, r = 0.22) => { for (let i = 0; i < n; i++) { const a = rnd() * 6.28, d = rnd() * r, s = 0.035 + rnd() * 0.02; push(new THREE.BoxGeometry(s, s, s), pickOf(TOY), x + Math.cos(a) * d, y + s / 2, z + Math.sin(a) * d, 0, rnd() * 3, 0); } };
  const toyCar = (x, y, z, m, s = 1, ry = 0) => {
    const k = new THREE.Matrix4().copy(cur); cur = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z).premultiply(k);
    bx(-0.05 * s, 0.05 * s, 0.025 * s, 0.07 * s, -0.1 * s, 0.1 * s, m); bx(-0.045 * s, 0.045 * s, 0.07 * s, 0.11 * s, -0.05 * s, 0.04 * s, m);
    for (const a of [-1, 1]) for (const b of [-1, 1]) cy(a * 0.055 * s, 0.025 * s, b * 0.065 * s, 0.025 * s, 0.02 * s, C.rubber, 'x');
    cur = k;
  };
  const cushion = (x, y, z, m, r = 0.22) => sp(x, y, z, r, m, 1, 0.38, 1);
  const mug = (x, y, z, m = C.white) => { cy(x, y + 0.045, z, 0.038, 0.09, m); };
  const tissue = (x, y, z, m = C.sky) => { bx(x - 0.115, x + 0.115, y, y + 0.06, z - 0.058, z + 0.058, m); bx(x - 0.03, x + 0.03, y + 0.06, y + 0.085, z - 0.005, z + 0.005, C.paper); };
  const laptop = (x, y, z) => { bx(x - 0.16, x + 0.16, y, y + 0.015, z - 0.11, z + 0.11, C.gray); bx(x - 0.16, x + 0.16, y + 0.012, y + 0.22, z - 0.118, z - 0.11, C.gray, -0.25); bx(x - 0.15, x + 0.15, y + 0.025, y + 0.21, z - 0.109, z - 0.107, C.screen, -0.25); };
  const bin = (x, y, z, w, d, h, m = C.plastic) => { bx(x - w / 2, x + w / 2, y, y + h - 0.03, z - d / 2, z + d / 2, m); bx(x - w / 2 - 0.006, x + w / 2 + 0.006, y + h - 0.03, y + h, z - d / 2 - 0.006, z + d / 2 + 0.006, C.gray); };
  const umbrella = (x, y, z, m, len = 0.8, rz = 0) => { push(new THREE.CylinderGeometry(0.035, 0.012, len * 0.72, 10), m, x, y + len * 0.4, z, 0, 0, rz); cy(x, y + len * 0.86, z, 0.008, len * 0.26, C.char); };
  const frameArt = (x0, x1, y0, y1, z, m = C.wood, inner = C.paper) => { bx(x0, x1, y0, y1, z - 0.012, z, m); bx(x0 + 0.025, x1 - 0.025, y0 + 0.025, y1 - 0.025, z, z + 0.002, inner); };
  const plant = (x, y, z, s = 1) => {
    cy(x, y + 0.11 * s, z, 0.1 * s, 0.22 * s, C.terracotta, 'y', 0.13 * s); cy(x, y + 0.215 * s, z, 0.12 * s, 0.01, C.soil);
    for (let i = 0; i < 7; i++) { const a = i * 0.9, r = 0.09 * s; sp(x + Math.cos(a) * r, y + (0.38 + (i % 3) * 0.13) * s, z + Math.sin(a) * r, 0.11 * s, C.leaf, 1, 1.5, 0.5); }
  };
  const rug = (x0, x1, z0, z1, m, y = 0.004) => bx(x0, x1, y, y + 0.008, z0, z1, m);
  const stool = (x, y, z, w, d, h, m = C.plastic) => { bx(x - w / 2, x + w / 2, y + h - 0.03, y + h, z - d / 2, z + d / 2, m); for (const a of [-1, 1]) bx(x + a * (w / 2 - 0.03) - 0.02, x + a * (w / 2 - 0.03) + 0.02, y, y + h - 0.03, z - d / 2 + 0.02, z + d / 2 - 0.02, m); };
  const tpPack = (x, y, z) => { for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 2; k++) cy(x + i * 0.115, y + 0.057 + k * 0.115, z + j * 0.115, 0.055, 0.112, C.paper); };
  const brush = (x, y, z) => { cy(x, y + 0.06, z, 0.055, 0.12, C.plastic); cy(x, y + 0.25, z, 0.008, 0.3, C.plastic); };

  // =================================================================== 1階
  const DOMA = 0.281 - FL[0], PORCH = 0.08 - FL[0];
  // ポーチ：ベビーカー、鉢植え
  T(0, 0.52, 1.55, PORCH, 0);
  for (const a of [-1, 1]) { for (const b of [-0.3, 0.33]) cy(a * 0.24, 0.085, b, 0.085, 0.04, C.rubber, 'x', 0.085, 16); push(new THREE.CylinderGeometry(0.012, 0.012, 1.18, 8), C.char, a * 0.22, 0.56, -0.02, -0.62); }
  cy(0, 1.03, -0.37, 0.014, 0.46, C.char, 'x'); bx(-0.19, 0.19, 0.38, 0.44, -0.1, 0.27, C.navy); bx(-0.19, 0.19, 0.42, 0.86, -0.18, -0.12, C.navy, -0.3);
  sp(0, 0.9, -0.12, 0.23, C.navy, 0.95, 0.75, 0.9); bx(-0.17, 0.17, 0.14, 0.17, -0.2, 0.2, C.char);
  T(0, 1.63, 2.82, 0.26 - FL[0]); plant(0, 0, 0, 1.1);
  // 駐輪スペース：子どものヘルメット、空気入れ
  T(0, 3.2, 2.6, -FL[0]); cy(0, 0.3, 0, 0.022, 0.6, C.red); bx(-0.1, 0.1, 0, 0.015, -0.03, 0.03, C.char); cy(0, 0.6, 0, 0.008, 0.2, C.char, 'x');
  T(0, 1.85, 2.85, -FL[0]); sp(0, 0.1, 0, 0.13, C.yellow, 0.85, 0.75, 1);
  // 玄関の土間：靴、長靴、傘立て
  T(0, 0, 0, DOMA);
  T(0, 1.2, 4.1, DOMA, 0); shoes(0, 0, 0.27, C.black, C.char); T(0, 0.92, 4.12, DOMA, 0.08); shoes(0, 0, 0.25, C.white, C.white, 0.075);
  T(0, 0.66, 4.14, DOMA, -0.1); shoes(0, 0, 0.16, C.red, C.white, 0.07); T(0, 1.32, 3.72, DOMA, 1.3); shoes(0, 0, 0.24, C.camel, C.brown, 0.07);
  T(0, 0.62, 3.75, DOMA, 0.4); shoes(0, 0, 0.165, C.yellow, C.yellow, 0.17);   // 子どもの長靴
  T(0, 1.42, 4.16, DOMA, -1.5); shoes(0, 0, 0.26, C.navy, C.white, 0.08);
  T(0, 0.2, 3.2, DOMA); cy(0, 0.21, 0, 0.11, 0.42, C.char, 'y', 0.12, 16); umbrella(-0.03, 0.03, 0.02, C.navy, 0.85, 0.06); umbrella(0.04, 0.03, -0.03, C.sky, 0.82, -0.08); umbrella(0, 0.03, 0.05, C.yellow, 0.55, 0.12);
  // ホール：玄関マット、スリッパ、壁のコート掛け、通園かばん、届いた段ボール
  T(0, 0, 0); rug(1.62, 2.3, 3.2, 3.85, C.beige);
  T(0, 1.75, 4.5, 0, 1.57); shoes(0, 0, 0.26, C.gray, C.beige, 0.06); T(0, 2.0, 4.5, 0, 1.57); shoes(0, 0, 0.24, C.cream, C.beige, 0.06);
  T(0, 2.0, 3.1, 0, 0); bx(-0.42, 0.42, 1.55, 1.63, -0.005, 0.02, C.wood);
  [[-0.32, C.navy, 0.95, 0.46], [-0.1, C.camel, 0.85, 0.44], [0.12, C.yellow, 0.5, 0.3], [0.33, C.olive, 0.7, 0.42]].forEach(([x, m, len, w], i) => { bx(x - w / 2, x + w / 2, 1.55 - len, 1.55, 0.02 + (i % 2) * 0.05, 0.08 + (i % 2) * 0.05, m); bx(x - w / 2 - 0.05, x - w / 2 + 0.04, 1.55 - len * 0.7, 1.52, 0.025 + (i % 2) * 0.05, 0.075 + (i % 2) * 0.05, m); bx(x + w / 2 - 0.04, x + w / 2 + 0.05, 1.55 - len * 0.7, 1.52, 0.025 + (i % 2) * 0.05, 0.075 + (i % 2) * 0.05, m); });
  bx(0.2, 0.44, 0.75, 1.02, 0.09, 0.19, C.sky); bx(0.25, 0.39, 1.02, 1.06, 0.1, 0.18, C.sky);   // 通園かばん
  T(0, 0, 0); carton(2.02, 2.4, 0, 0.3, 5.3, 5.68); carton(2.06, 2.36, 0.3, 0.22, 5.36, 5.66); carton(1.62, 1.98, 0, 0.24, 5.42, 5.68);
  // 洗面室：歯ブラシ、せっけん、ドライヤー、タオル、踏み台、体重計
  T(0, 0, 0);
  mug(0.16, 0.8, 6.0, C.sky); mug(0.16, 0.8, 6.1, C.pink); mug(0.16, 0.8, 6.2, C.yellow);
  for (const [z, m] of [[5.99, C.blue], [6.01, C.green], [6.09, C.red], [6.2, C.orange]]) cy(0.16, 0.9, z, 0.005, 0.16, m);
  bottle(0.17, 0.8, 6.42, 0.035, 0.18, C.white, C.gray); bottle(0.17, 0.8, 6.52, 0.03, 0.15, C.mint);
  folded(0.3, 0.8, 7.2, 5, 0.34, 0.24, [C.white, C.cream, C.sky, C.gray]); folded(0.3, 0.8, 6.9, 3, 0.3, 0.2, [C.white, C.pink, C.mint]);
  bx(0.14, 0.22, 0.8, 0.88, 6.68, 6.9, C.char); cy(0.18, 0.84, 6.63, 0.03, 0.1, C.char, 'z');   // ドライヤー
  tissue(0.2, 0.8, 5.92, C.cream);
  stool(0.74, 0, 6.3, 0.3, 0.38, 0.22, C.mint);
  bx(0.62, 0.92, 0, 0.025, 7.2, 7.5, C.plastic); bx(0.72, 0.82, 0.025, 0.028, 7.22, 7.28, C.screen);
  bx(1.515, 1.535, 1.0, 1.55, 7.0, 7.4, C.white); cy(1.52, 1.56, 7.2, 0.008, 0.46, C.chrome, 'z');   // 壁のタオル掛け
  // 脱衣室：洗濯かご、洗剤、タオル、部屋干し
  bin(0.34, 0.85, 8.05, 0.42, 0.34, 0.3, C.cream); folded(0.34, 1.0, 8.05, 3, 0.34, 0.26, KID, 0.05);
  bottle(0.18, 0.85, 8.75, 0.05, 0.28, C.blue, C.white); bottle(0.18, 0.85, 8.88, 0.045, 0.25, C.pink, C.white); bottle(0.2, 0.85, 9.02, 0.04, 0.2, C.white, C.green);
  folded(0.33, 0.85, 9.45, 6, 0.36, 0.28, [C.white, C.cream, C.sky, C.gray, C.beige]); folded(0.33, 0.85, 8.45, 4, 0.34, 0.26, [C.white, C.sky, C.cream]);
  bx(1.16, 1.5, 0.004, 0.02, 8.18, 8.84, C.sky);   // バスマット
  T(0, 0.42, 7.75, 0, -Math.PI / 2); rail(0.1, 1.15, 1.95, 0, ADULT.concat(KID), 0.4, 0.4, 0.7, 0.13);
  // WICL：服、収納ケース、スーツケース、かばん、帽子
  T(0, 3.03, 5.85, 0, -Math.PI / 2);   // 東の壁沿い（パイプは南北）
  rail(0.02, 2.08, 1.72, 0, ADULT, 0.46, 0.65, 1.1, 0.062);
  bx(0, 2.1, 1.84, 1.86, -0.22, 0.24, C.wood);
  caseBox(0.05, 0.45, 1.86, 0.25, -0.2, 0.2, C.clear); caseBox(0.5, 0.9, 1.86, 0.25, -0.2, 0.2, C.clear); sp(1.2, 1.93, 0, 0.14, C.camel, 1, 0.5, 1); sp(1.55, 1.92, 0, 0.13, C.navy, 1, 0.5, 1); bx(1.75, 2.05, 1.86, 2.1, -0.18, 0.18, C.card);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) caseBox(0.04 + i * 0.46, 0.46 + i * 0.46, j * 0.24, 0.23, -0.24, 0.26, C.clear, C.lid);
  for (const [x, m] of [[1.52, C.black], [1.68, C.brown], [1.84, C.white], [1.99, C.navy]]) { T(0, 3.05, 5.85 + x, 0, -Math.PI / 2); shoes(0, 0, 0.26, m, C.char, 0.09); }
  T(0, 1.72, 7.72, 0, 0);   // 南の壁沿い（子どもの服は低いパイプ）
  rail(0, 1.0, 1.72, 0, ADULT, 0.46, 0.5, 0.75, 0.075); rail(0, 1.0, 0.95, 0, KID, 0.3, 0.3, 0.45, 0.06);
  T(0, 0, 0); bx(2.0, 2.44, 0.03, 0.68, 5.86, 6.12, C.navy); cy(2.22, 0.74, 5.99, 0.008, 0.2, C.gray, 'x'); for (const x of [2.06, 2.38]) cy(x, 0.03, 5.99, 0.03, 0.03, C.rubber, 'z');   // スーツケース
  sp(1.86, 0.16, 5.98, 0.17, C.olive, 0.9, 0.95, 0.6); bx(1.72, 2.0, 0, 0.3, 7.25, 7.6, C.card);
  // 浴室：シャンプー、いす、おけ、おもちゃ
  bottle(1.74, 0, 9.44, 0.04, 0.22, C.white, C.gray); bottle(1.85, 0, 9.44, 0.04, 0.22, C.cream, C.gray); bottle(1.96, 0, 9.44, 0.038, 0.2, C.sky, C.white); bottle(2.07, 0, 9.45, 0.03, 0.15, C.yellow, C.red);
  stool(2.0, 0, 9.0, 0.3, 0.3, 0.25, C.plastic); cy(2.3, 0.06, 9.25, 0.1, 0.12, C.plastic, 'y', 0.125, 16);
  sp(2.56, 0.48, 8.22, 0.035, C.yellow); sp(2.575, 0.515, 8.235, 0.022, C.yellow); sp(2.66, 0.48, 8.2, 0.03, C.red); bin(2.56, 0.45, 9.66, 0.1, 0.16, 0.08, C.sky);

  // =================================================================== 2階
  T(1, 0, 0);
  // LDK 北側：ラグ、絵本の棚、おもちゃ箱、散らかったおもちゃ
  rug(0.75, 2.3, 0.5, 2.25, C.cream);
  bx(0.1, 1.0, 0, 0.02, 0.08, 0.38, C.wood); bx(0.1, 1.0, 0.36, 0.38, 0.08, 0.38, C.wood); bx(0.1, 1.0, 0.72, 0.74, 0.08, 0.38, C.wood);
  for (const x of [0.1, 0.54, 0.98]) bx(x, x + 0.02, 0, 0.74, 0.08, 0.38, C.wood);
  T(1, 0.12, 0.36, 0.38); books(0, 0.4, 0, 0, 0.2, 0.2, 0.3); T(1, 0.56, 0.36, 0.38); books(0, 0.3, 0, 0, 0.2, 0.2, 0.3);
  T(1, 0, 0);
  bin(0.33, 0.02, 0.24, 0.36, 0.26, 0.3, C.sky); bin(0.76, 0.02, 0.24, 0.36, 0.26, 0.3, C.yellow); plush(0.72, 0.74, 0.22, 1, C.camel); pile(0.3, 0.74, 0.23, 4);
  bin(1.25, 0, 0.32, 0.42, 0.34, 0.32, C.mint); plush(1.2, 0.3, 0.3, 0.8, C.pink); sp(1.36, 0.36, 0.34, 0.07, C.red);
  blocks(1.25, 0.012, 1.25, 16, 0.3); toyCar(1.7, 0.012, 0.95, C.red, 1, 0.7); toyCar(1.05, 0.012, 1.75, C.blue, 1.2, -1.1); toyCar(1.95, 0.012, 1.6, C.yellow, 0.9, 2.2);
  pile(1.75, 0.012, 1.95, 2, 0.24, 0.24); bx(0.95, 1.2, 0.012, 0.018, 0.8, 1.1, pickOf(BOOK), 0, 0.5); sp(2.05, 0.11, 0.75, 0.1, C.sky);
  // ソファ：クッション、ひざ掛け、ぬいぐるみ
  cushion(2.98, 0.56, 0.98, C.mint, 0.2); cushion(3.0, 0.56, 1.78, C.yellow, 0.2); plush(2.78, 0.44, 1.42, 1.1, C.cream);
  bx(2.45, 2.95, 0.43, 0.47, 1.6, 1.95, C.gray);
  // 壁：時計、カレンダー、子どもの絵
  T(1, 0.55, 0.07, 0, 0); cy(0, 1.85, 0.015, 0.15, 0.03, C.white, 'z', 0.15, 24); cy(0, 1.85, 0.032, 0.012, 0.004, C.black, 'z'); bx(-0.004, 0.004, 1.85, 1.95, 0.03, 0.034, C.black); bx(0, 0.07, 1.846, 1.854, 0.03, 0.034, C.black);
  T(1, 2.395, 4.2, 0, -Math.PI / 2);   // 階段の西の壁（LDK 側）
  frameArt(-0.5, -0.1, 1.25, 1.8, 0, C.white, C.paper); bx(-0.47, -0.13, 1.68, 1.77, 0.002, 0.004, C.red);
  for (const [x, y, m] of [[0.15, 1.3, C.yellow], [0.5, 1.38, C.sky], [0.86, 1.27, C.pink]]) { bx(x, x + 0.297, y, y + 0.21, 0, 0.003, C.paper); bx(x + 0.05, x + 0.24, y + 0.05, y + 0.16, 0.003, 0.004, m); }
  // ダイニングテーブル：食器、ティッシュ、絵本、クレヨン、ノートパソコン
  T(1, 0, 0, 0.72);
  tissue(0.3, 0, 3.3); mug(0.5, 0, 2.98, C.white); mug(1.1, 0, 3.02, C.navy); mug(0.42, 0, 3.6, C.yellow); cy(0.42, 0.09, 3.6, 0.04, 0.012, C.red);
  laptop(1.2, 0, 3.48); pile(0.85, 0, 3.55, 2, 0.22, 0.22); bx(0.62, 0.92, 0, 0.004, 3.0, 3.21, C.paper, 0, 0.2);
  for (let i = 0; i < 8; i++) cy(0.66 + i * 0.013, 0.006, 3.3 + (i % 3) * 0.004, 0.005, 0.09, pickOf([C.red, C.blue, C.green, C.yellow, C.orange, C.purple, C.pink, C.brown]), 'z');
  cy(1.38, 0.04, 3.19, 0.11, 0.08, C.wood, 'y', 0.14, 16); sp(1.35, 0.09, 3.18, 0.04, C.orange); sp(1.42, 0.09, 3.22, 0.04, C.orange); sp(1.38, 0.1, 3.15, 0.038, C.red);
  // 冷蔵庫の扉：お知らせ、マグネット
  T(1, 0.795, 4.8, 0, Math.PI / 2);
  bx(-0.2, 0.01, 1.2, 1.5, 0, 0.003, C.paper); bx(0.05, 0.23, 1.3, 1.55, 0, 0.003, C.cream); bx(-0.12, 0.0, 1.05, 1.17, 0, 0.004, C.yellow);
  for (const [x, y, m] of [[-0.1, 1.49, C.red], [0.14, 1.54, C.blue], [0.2, 1.1, C.green], [-0.06, 1.16, C.orange]]) cy(x, y, 0.006, 0.014, 0.008, m, 'z');
  // キッチン：水切りかご、まな板、調味料、鍋、フライパン、マット
  T(1, 0, 0, 0.85);
  bx(0.16, 0.5, 0, 0.012, 6.36, 6.76, C.steel); for (let i = 0; i < 5; i++) cy(0.33, 0.1, 6.42 + i * 0.045, 0.09, 0.008, C.white, 'z', 0.09, 16);
  mug(0.22, 0.012, 6.7, C.white); mug(0.44, 0.012, 6.7, C.sky); bx(0.12, 0.15, 0, 0.3, 6.82, 7.04, C.wood);
  bottle(0.14, 0, 5.42, 0.03, 0.17, C.green, C.white); bx(0.2, 0.28, 0, 0.03, 5.39, 5.45, C.yellow);
  for (const [z, m, h] of [[7.62, C.yellow, 0.24], [7.69, C.brown, 0.2]]) bottle(0.13, 0, z, 0.03, h, m, C.red);
  cy(0.42, 0.035, 7.2, 0.12, 0.045, C.darkPl, 'y', 0.13, 20); bx(0.52, 0.72, 0.03, 0.045, 7.19, 7.21, C.darkPl);
  cy(0.3, 0.07, 7.48, 0.09, 0.13, C.steel, 'y', 0.09, 20); cy(0.3, 0.14, 7.48, 0.092, 0.01, C.steel, 'y', 0.092, 20); sp(0.3, 0.155, 7.48, 0.015, C.black);
  T(1, 0, 0); rug(0.76, 1.2, 5.5, 7.6, C.gray);
  bx(0.725, 0.74, 0.5, 0.8, 6.0, 6.25, C.sky);   // 取っ手に掛けたタオル
  // 食器棚：電子レンジ、ケトル（作業スペースを空けるため端に寄せる）、炊飯器は左下の引き出し棚
  T(1, 2.17, 0, 0.9);
  bx(-0.2, 0.2, 0, 0.3, 7.2, 7.68, C.white); bx(-0.205, -0.2, 0.03, 0.27, 7.23, 7.55, C.screen); bx(-0.205, -0.2, 0.05, 0.25, 7.58, 7.65, C.gray);
  cy(0.1, 0.1, 6.66, 0.07, 0.2, C.steel, 'y', 0.055, 16); bx(0.09, 0.11, 0.06, 0.18, 6.73, 6.77, C.black);
  T(1, 2.17, 0, 0.44); bx(-0.16, 0.12, 0, 0.2, 6.61, 6.87, C.white); sp(-0.02, 0.2, 6.74, 0.13, C.white, 1, 0.35, 1); bx(-0.165, -0.16, 0.1, 0.17, 6.69, 6.79, C.screen);
  cy(0, 0.1, 7.55, 0.07, 0.2, C.steel, 'y', 0.055, 16); bx(-0.01, 0.01, 0.06, 0.18, 7.62, 7.66, C.black);
  T(1, 0, 0); bin(2.19, 0, 6.2, 0.36, 0.26, 0.56, C.plastic); bin(2.19, 0, 6.42, 0.36, 0.16, 0.56, C.gray);   // ごみ箱
  // 洋室4.2帖：あそび場と物干し
  const MATS = [C.mint, C.cream, C.sky, C.cream, C.pink, C.yellow];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) bx(0.5 + i * 0.3, 0.8 + i * 0.3, 0.004, 0.016, 8.35 + j * 0.3, 8.65 + j * 0.3, MATS[(i * 2 + j * 3) % MATS.length]);
  for (let k = 0; k < 3; k++) { bx(0.08, 0.42, k * 0.3, k * 0.3 + 0.02, 8.1, 9.3, C.wood); }
  bx(0.08, 0.42, 0.9, 0.92, 8.1, 9.3, C.wood); for (const z of [8.1, 8.5, 8.9, 9.28]) bx(0.08, 0.42, 0, 0.92, z, z + 0.02, C.wood);
  for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) if ((k + j) % 4 !== 3) bin(0.26, k * 0.3 + 0.02, 8.31 + j * 0.39, 0.3, 0.34, 0.24, pickOf([C.sky, C.yellow, C.mint, C.pink, C.cream]));
  plush(0.25, 0.92, 8.3, 1.2, C.brown); plush(0.25, 0.92, 8.7, 0.9, C.cream); toyCar(0.26, 0.92, 9.1, C.green, 1.4, 0.3);
  blocks(1.3, 0.016, 9.0, 22, 0.35); toyCar(1.8, 0.016, 8.6, C.orange, 1.3, 1.9); sp(0.9, 0.13, 9.35, 0.11, C.red); pile(1.6, 0.016, 9.3, 3, 0.24, 0.24);
  // 乗って遊ぶ車
  T(1, 1.0, 8.55, 0.016, 0.6); bx(-0.13, 0.13, 0.1, 0.24, -0.26, 0.26, C.red); bx(-0.1, 0.1, 0.24, 0.3, -0.2, 0.06, C.char); cy(0, 0.36, 0.17, 0.01, 0.26, C.char); cy(0, 0.48, 0.17, 0.012, 0.26, C.char, 'x');
  for (const a of [-1, 1]) for (const b of [-1, 1]) cy(a * 0.14, 0.07, b * 0.17, 0.07, 0.04, C.rubber, 'x', 0.07, 14);
  // 折りたたみの物干し
  T(1, 2.85, 9.1, 0, 0);
  for (const a of [-1, 1]) { push(new THREE.CylinderGeometry(0.01, 0.01, 1.25, 8), C.steel, -0.25, 0.6, a * 0.55, 0, 0, 0.35); push(new THREE.CylinderGeometry(0.01, 0.01, 1.25, 8), C.steel, 0.25, 0.6, a * 0.55, 0, 0, -0.35); }
  for (const [x, y] of [[-0.42, 1.18], [-0.15, 1.2], [0.15, 1.2], [0.42, 1.18], [-0.3, 0.75], [0.3, 0.75]]) { cy(x, y, 0, 0.008, 1.12, C.steel, 'z'); for (let z = -0.48; z < 0.5; z += 0.19 + rnd() * 0.08) if (rnd() < 0.8) { const len = 0.25 + rnd() * 0.3; bx(x - 0.012, x + 0.012, y - len, y, z - 0.08, z + 0.08, pickOf(ADULT.concat(KID))); } }
  // 2階トイレ：紙の買い置き、ブラシ、踏み台、ごみ箱
  T(1, 0, 0); tpPack(3.14, 0, 7.5); brush(2.56, 0, 7.68); stool(2.92, 0, 6.82, 0.3, 0.22, 0.18, C.sky); bin(2.56, 0, 7.42, 0.14, 0.14, 0.22, C.plastic);

  // =================================================================== 3階
  T(2, 0, 0);
  // 寝室：ぬいぐるみ、たたんだ服、本、たんす、加湿器
  plush(2.2, 0.47, 0.75, 1.2, C.camel); folded(2.3, 0.47, 1.9, 2, 0.3, 0.24, KID, 0.03); pile(0.5, 0.47, 1.9, 2); folded(1.3, 0.47, 1.95, 2, 0.36, 0.28, ADULT, 0.035);
  bx(2.9, 3.3, 0, 0.86, 2.3, 2.95, C.wood); for (let k = 0; k < 4; k++) { bx(2.893, 2.9, 0.04 + k * 0.205, 0.225 + k * 0.205, 2.32, 2.93, C.woodMid); cy(2.888, 0.135 + k * 0.205, 2.625, 0.008, 0.14, C.chrome, 'z'); }
  frameArt(3.0, 3.2, 0.86, 1.02, 2.5, C.woodMid, C.cream); bottle(3.1, 0.86, 2.8, 0.03, 0.15, C.white, C.gray); tissue(3.1, 0.86, 2.65, C.pink);
  cy(1.74, 0.16, 2.55, 0.1, 0.32, C.plastic, 'y', 0.09, 16); rug(0.5, 1.6, 2.3, 2.8, C.beige);
  // DEN：プリンター、裁縫道具、ペン、かばん（パソコンとミシンは家具として置く）
  T(2, 0, 0, 0.72);
  bx(0.1, 0.5, 0, 0.16, 2.98, 3.36, C.white); bx(0.14, 0.46, 0.16, 0.17, 3.05, 3.3, C.paper); mug(1.37, 0, 3.12, C.navy);
  bx(0.2, 0.5, 0, 0.004, 3.8, 4.0, C.sky); for (const [z, m] of [[4.52, C.red], [4.56, C.yellow], [4.6, C.green]]) cy(0.12, 0.025, z, 0.014, 0.05, m); cy(0.62, 0.05, 3.03, 0.035, 0.1, C.char); for (const [dx, m] of [[0, C.red], [0.012, C.blue], [-0.01, C.black]]) cy(0.62 + dx, 0.13, 3.03 + dx, 0.004, 0.14, m);
  T(2, 0.07, 3.1, 1.35, Math.PI / 2); bx(0, 1.4, 0, 0.02, 0, 0.2, C.wood); T(2, 0.27, 3.1, 1.37, Math.PI / 2); books(0, 0.85, 0, 0, 0.17); T(2, 0, 0, 1.37); caseBox(0.08, 0.26, 0, 0.16, 4.05, 4.45, C.cream, C.cream);
  T(2, 0, 0); bx(1.02, 1.34, 0, 0.4, 2.98, 3.14, C.navy); bx(1.06, 1.3, 0.4, 0.44, 3.03, 3.09, C.navy);
  // 納戸：机の上、ベッド、季節の物の箱
  T(2, 0, 0, 0.72); T(2, 0.3, 4.83, 0.72, 0); books(-0.2, 0.2, 0, 0.17, 0.16);
  T(2, 0, 0, 0.72); sp(0.3, 0.16, 5.6, 0.1, C.sky); cy(0.3, 0.03, 5.6, 0.06, 0.06, C.wood); cy(0.4, 0.05, 5.3, 0.035, 0.1, C.yellow); bx(0.15, 0.45, 0, 0.004, 5.0, 5.22, C.paper);
  // ロフトベッドの下：衣装ケース、段ボール、扇風機の箱（低くしても当たらない高さまで）
  T(2, 0, 0); for (let r = 0; r < 2; r++) for (let k = 0; k < 2; k++) caseBox(0.16 + r * 0.42, 0.55 + r * 0.42, k * 0.24, 0.23, 7.35, 7.86, C.clear, C.lid);
  carton(0.16, 0.56, 0, 0.4, 6.85, 7.25); plush(0.36, 0.4, 7.05, 1.0, C.cream); bx(0.12, 0.3, 0, 0.6, 6.45, 6.8, C.card);   // 扇風機の箱
  // 3階 収納（床が 1m 高い）：季節の物
  T(2, 0, 0, 1.0); carton(2.56, 3.0, 0, 0.35, 3.1, 3.5); carton(2.6, 2.98, 0.35, 0.3, 3.12, 3.46); carton(3.02, 3.32, 0, 0.5, 3.1, 3.42); bx(2.56, 3.3, 0, 0.3, 3.52, 3.9, C.cream); bx(2.6, 3.26, 0.3, 0.55, 3.54, 3.88, C.sky); bx(3.02, 3.3, 0.5, 0.95, 3.12, 3.3, C.green);
  // 3階ホール：絵
  T(2, 1.625, 6.2, 0, Math.PI / 2); frameArt(-0.2, 0.2, 1.3, 1.6, 0, C.woodMid, C.mint);
  // 3階トイレ
  T(2, 0, 0); tpPack(3.14, 0, 7.72); brush(2.56, 0, 7.9); bin(2.56, 0, 7.65, 0.14, 0.14, 0.22, C.plastic);
  // 防音室：ピアノのいす、楽譜、メトロノーム、楽譜の棚、ギター、譜面台、子どもの楽器
  bx(0.58, 1.18, 0.42, 0.5, 8.62, 8.92, C.black); for (const x of [0.62, 1.14]) for (const z of [8.66, 8.88]) bx(x - 0.02, x + 0.02, 0, 0.42, z - 0.02, z + 0.02, C.black);
  bx(0.66, 0.96, 0.98, 1.27, 9.085, 9.095, C.paper, -0.2); bx(0.97, 1.27, 0.98, 1.27, 9.085, 9.095, C.paper, -0.2);
  push(new THREE.CylinderGeometry(0.02, 0.07, 0.2, 4), C.woodMid, 0.3, 1.35, 9.4); pile(1.35, 1.25, 9.4, 3, 0.23, 0.3);
  bx(2.95, 3.3, 0, 1.2, 9.0, 9.76, C.wood); for (let k = 0; k < 3; k++) { bx(2.94, 2.95, 0.03 + k * 0.39, 0.05 + k * 0.39, 9.02, 9.74, C.woodMid); }
  for (let k = 0; k < 3; k++) { T(2, 2.945, 9.04, 0.05 + k * 0.39, -Math.PI / 2); books(0, 0.6, 0, 0, 0.02, 0.24, 0.32); }
  T(2, 2.5, 9.66, 0, 0);   // ギター
  push(new THREE.CylinderGeometry(0.19, 0.19, 0.09, 20), C.camel, 0, 0.3, 0.035, Math.PI / 2 - 0.12); push(new THREE.CylinderGeometry(0.145, 0.145, 0.09, 20), C.camel, 0, 0.53, 0.008, Math.PI / 2 - 0.12); bx(-0.03, 0.03, 0.6, 1.1, -0.085, -0.055, C.brown, -0.12); bx(-0.045, 0.045, 1.1, 1.24, -0.11, -0.09, C.brown, -0.12); cy(0, 0.42, 0.07, 0.045, 0.005, C.black, 'z');
  bx(-0.2, 0.2, 0, 0.03, -0.1, 0.25, C.char); bx(-0.02, 0.02, 0.03, 0.35, 0.02, 0.05, C.char);
  T(2, 1.95, 8.75, 0, -0.4);   // 譜面台
  cy(0, 0.55, 0, 0.01, 1.1, C.char); bx(-0.24, 0.24, 1.05, 1.38, -0.01, 0.0, C.char, -0.3); bx(-0.2, 0.2, 1.08, 1.36, 0.0, 0.004, C.paper, -0.3);
  for (const a of [0, 2.1, 4.2]) push(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 6), C.char, Math.cos(a) * 0.15, 0.1, Math.sin(a) * 0.15, Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
  T(2, 0, 0); cy(2.2, 0.035, 8.5, 0.11, 0.05, C.wood, 'y', 0.11, 16); cy(2.2, 0.062, 8.5, 0.105, 0.004, C.paper, 'y', 0.105, 16);   // タンバリン
  bx(1.5, 1.95, 0, 0.05, 8.25, 8.4, C.yellow); for (let i = 0; i < 8; i++) bx(1.52 + i * 0.053, 1.565 + i * 0.053, 0.05, 0.062, 8.26, 8.39, TOY[i % TOY.length]);   // おもちゃの鉄琴
  rug(0.4, 2.4, 8.5, 9.05, C.gray);

  // ---- まとめる ----
  const groups = [0, 1, 2].map((L) => { const g = new THREE.Group(); g.userData.lv = L; g.userData.name = '持ち物（目安）'; return g; });
  for (const b of buckets.values()) {
    const n = b.pos.reduce((s, a) => s + a.length, 0), pos = new Float32Array(n), nor = new Float32Array(n);
    let o = 0; for (let i = 0; i < b.pos.length; i++) { pos.set(b.pos[i], o); nor.set(b.nor[i], o); o += b.pos[i].length; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    const m = new THREE.Mesh(geo, b.m); m.castShadow = !b.m.transparent; m.receiveShadow = true; m.userData.name = '持ち物（目安）';
    groups[b.L].add(m);
  }
  return groups;
}
