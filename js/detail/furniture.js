// 家具・家電の細かい形を作るモジュール。
// build(item) が THREE.Group を返す（知らない kind は null）。
// 座標の約束は kit.js の冒頭を参照（原点=占有範囲の中心の床、+z=正面、背面=-d/2）。
// 寸法はすべて w（幅）, d（奥行）, h（高さ）から割り出し、占有範囲の外に出さない。
import { THREE, frame, box, cyl, mesh, mat, M } from './kit.js?v=0.20.1';

// ---- 共通の小道具 ----------------------------------------------------------

/** item.color があればその色の材料、無ければ既定の材料を返す */
function tint(item, fallback, o = { rough: 0.8 }) {
  // plan.js の color には '#rrggbb' のほか、app.js の材料名（'cab' など）も入る。色として読めるものだけ使う
  if (item.color === 'cab') return M.cab;
  return /^#[0-9a-f]{6}$/i.test(item.color || '') ? mat(item.color, o) : fallback;
}

const GAP = 0.006;   // 扉と扉の間の溝の幅
const GV = 0.004;    // 溝の底に見せる暗い板の厚み
const DT = 0.018;    // 扉の厚み
const HP = 0.014;    // 取っ手の出っ張り
const FD = GV + DT + HP;  // 本体の前面から占有範囲の正面までに使う奥行

/**
 * 横に n 枚並んだ扉を作る（暗い下地＋扉＋縦の取っ手）。
 * zb は本体の前面の z。扉は zb+GV〜zb+GV+DT、取っ手はその前に HP だけ出る。
 * hy は取っ手の中心の高さ、hl は取っ手の長さ。
 */
function doorRow(g, xa, xb, ya, yb, zb, n, material, hy, hl) {
  box(g, xa, xb, ya, yb, zb, zb + GV, M.seam);            // 溝の底（分割線に見える）
  const pw = (xb - xa) / n;
  const zf = zb + GV + DT;
  for (let i = 0; i < n; i++) {
    const x0 = xa + i * pw + GAP / 2, x1 = xa + (i + 1) * pw - GAP / 2;
    box(g, x0, x1, ya + GAP / 2, yb - GAP / 2, zb + GV, zf, material);
    // 両開きに見えるよう、偶数枚目は右端、奇数枚目は左端に取っ手を付ける
    const off = Math.min(0.04, pw * 0.15);
    const hx = i % 2 === 0 ? x1 - off : x0 + off;
    box(g, hx - 0.007, hx + 0.007, hy - hl / 2, hy + hl / 2, zf, zf + HP, M.chrome);
  }
}

/** 2点 a, b（[x,y,z]）を結ぶ細い円柱 */
function tube(g, a, b, r, material) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const m = mesh(g, new THREE.CylinderGeometry(r, r, len, 8), material,
    (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

// 無い色だけここで足す
const pianoBlack = mat(0x121315, { rough: 0.25 });
const ivory = mat(0xf4f1e8, { rough: 0.35 });
const brass = mat(0xc8a24a, { rough: 0.35, metal: 0.6 });
const applianceGray = mat(0xdfe2e5, { rough: 0.35, metal: 0.2 });
const bikeBlue = mat(0x4a6b8a, { rough: 0.4, metal: 0.3 });
const duvetBlue = mat(0x9fb0c2, { rough: 0.95 });

// ---- 各家具 ----------------------------------------------------------------

export const builders = {
  /** ベッド。背面(-d/2)が頭側、正面(+d/2)が足元 */
  bed(item) {
    const { g, w, d, h } = frame(item);
    const ht = Math.min(0.04, d * 0.03);          // ヘッドボードの厚み
    const legH = h * 0.18, fh = h * 0.55;         // 脚の高さ、フレーム上面
    const mTop = h - 0.03;                        // マットレス上面
    const zHead = -d / 2 + ht, zFoot = d / 2;
    const duvet = tint(item, duvetBlue, { rough: 0.95 });

    box(g, -w / 2, w / 2, 0, Math.min(0.85, h + 0.4), -d / 2, zHead, M.woodMid);   // ヘッドボード
    box(g, -w / 2, w / 2, legH, fh, zHead, zFoot, M.woodMid);                      // フレーム
    const lt = Math.min(0.06, w * 0.06);
    for (const sx of [-1, 1]) for (const z of [zHead + 0.05, zFoot - 0.05 - lt]) {
      const x = sx * (w / 2 - 0.04 - lt / 2);
      box(g, x - lt / 2, x + lt / 2, 0, legH, z, z + lt, M.woodDark);              // 脚
    }
    const mz0 = zHead + 0.01, mz1 = zFoot - 0.025;
    // 隣のベッドとくっつく側（join）は、マットレスと布団を端まで広げてすき間を作らない
    const L = (v) => -w / 2 + (item.join === -1 ? 0 : v), R = (v) => w / 2 - (item.join === 1 ? 0 : v);
    box(g, L(0.025), R(0.025), fh, mTop, mz0, mz1, M.linen);            // マットレス
    // 掛け布団（足元側 2/3）。マットレスの横と足元に少しかぶせる
    const dz0 = mz1 - (mz1 - mz0) * 2 / 3;
    box(g, L(0.005), R(0.005), fh + 0.05, h, dz0, zFoot - 0.008, duvet);
    box(g, L(0.005), R(0.005), fh + 0.07, h + 0.012, dz0, dz0 + Math.min(0.18, d * 0.09), M.linen); // 折り返し
    // 枕
    const n = w >= 1.4 ? 2 : 1;
    const slot = (w - 0.1) / n;
    const pw = Math.min(0.6, slot - 0.06), pd = Math.min(0.38, d * 0.18);
    for (let i = 0; i < n; i++) {
      const cx = -(w - 0.1) / 2 + slot * (i + 0.5);
      box(g, cx - pw / 2, cx + pw / 2, mTop, mTop + 0.09, mz0 + 0.05, mz0 + 0.05 + pd, M.white);
    }
    return g;
  },

  /** ロフトベッド。h は床板の上面の高さ。正面(+d/2)の端がはしご、背面側が枕。向かって左が部屋側 */
  loft(item) {
    const { g, w, d, h } = frame(item);
    const wood = tint(item, M.wood), hw = w / 2, z0 = -d / 2, z1 = d / 2 - 0.1, p = 0.07, m = h + 0.15, top = m + 0.25;
    // 柱。部屋側は手すりの高さまで、壁側も同じ高さ
    for (const x of [-hw, hw - p]) for (const z of [z0, z1 - p]) box(g, x, x + p, 0, top, z, z + p, wood);
    for (const x of [-hw + 0.01, hw - 0.04]) box(g, x, x + 0.03, h - 0.12, h, z0 + p, z1 - p, wood);   // 長い枠
    for (const z of [z0 + 0.01, z1 - 0.04]) box(g, -hw + p, hw - p, h - 0.12, h, z, z + 0.03, wood);   // 短い枠
    box(g, -hw + 0.04, hw - 0.04, h - 0.025, h, z0 + 0.04, z1 - 0.04, M.woodMid);                      // 床板
    box(g, -hw + 0.05, hw - 0.05, h, m - 0.02, z0 + 0.05, z1 - 0.05, M.linen);                         // マットレス
    box(g, -hw + 0.045, hw - 0.045, h + 0.05, m, z0 + 0.7, z1 - 0.045, duvetBlue);                     // 掛け布団
    box(g, -0.3, 0.3, m - 0.02, m + 0.07, z0 + 0.1, z0 + 0.45, M.white);                               // 枕
    const lx0 = -hw + p + 0.02, lx1 = lx0 + 0.4;                                                       // はしごの幅
    for (const y of [m + 0.08, top - 0.04]) {                                                          // 手すり
      for (const x of [-hw + 0.02, hw - 0.045]) box(g, x, x + 0.025, y, y + 0.04, z0 + p, z1 - p, wood);
      box(g, lx1, hw - p, y, y + 0.04, z1 - 0.045, z1 - 0.02, wood);
    }
    for (const x of [lx0, lx1 - 0.03]) box(g, x, x + 0.03, 0, top, z1, z1 + 0.06, wood);               // はしご
    const n = Math.max(2, Math.round(h / 0.27));
    for (let i = 1; i < n; i++) box(g, lx0, lx1, h * i / n - 0.012, h * i / n + 0.012, z1 + 0.005, z1 + 0.075, wood);
    return g;
  },

  /** ソファ。正面が座る側 */
  sofa(item) {
    const { g, w, d, h } = frame(item);
    const fabric = tint(item, M.fabricGray, { rough: 0.95 });
    const legH = Math.min(0.08, h * 0.11);
    const seatH = Math.min(0.40, h * 0.54);       // 座面の高さ
    const baseTop = seatH - 0.12;
    const aw = Math.min(0.14, w * 0.12);          // ひじ掛けの幅
    const bt = d * 0.2;                           // 背もたれの厚み
    const armTop = Math.min(h - 0.12, seatH + 0.2);

    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      cyl(g, sx * (w / 2 - 0.06), legH / 2, sz * (d / 2 - 0.06), 0.02, legH, M.woodDark);  // 脚
    }
    box(g, -w / 2, w / 2, legH, baseTop, -d / 2, d / 2 - 0.01, fabric);                    // 土台
    box(g, -w / 2 + aw, w / 2 - aw, baseTop, h, -d / 2, -d / 2 + bt, fabric);              // 背もたれ
    for (const sx of [-1, 1]) {
      const xa = sx * w / 2, xb = sx * (w / 2 - aw);
      box(g, xa, xb, baseTop, armTop, -d / 2, d / 2 - 0.01, fabric);                       // ひじ掛け
    }
    // 座クッション2つと背クッション2つ
    const iw = w - aw * 2, cw = iw / 2;
    for (let i = 0; i < 2; i++) {
      const x0 = -iw / 2 + cw * i + 0.008, x1 = -iw / 2 + cw * (i + 1) - 0.008;
      box(g, x0, x1, baseTop, seatH, -d / 2 + bt + 0.01, d / 2, fabric);
      box(g, x0 + 0.01, x1 - 0.01, seatH, h - 0.05, -d / 2 + bt, -d / 2 + bt + d * 0.13, fabric);
    }
    return g;
  },

  /** ダイニングテーブル */
  table(item) {
    const { g, w, d, h } = frame(item);
    const top = tint(item, M.wood, { rough: 0.65 });
    const tt = 0.03, lt = Math.min(0.06, w * 0.08, d * 0.08), ins = 0.04;
    if (item.shape === 'oval') {
      const oval = (rx, rz, y0, y1, m) => mesh(g, new THREE.CylinderGeometry(1, 1, y1 - y0, 64).scale(rx, 1, rz), m, 0, (y0 + y1) / 2, 0);
      oval(w / 2, d / 2, h - tt, h, top);                                                  // 天板
      oval(w / 2 - 0.1, d / 2 - 0.1, h - tt - 0.06, h - tt, M.woodMid);                    // 天板の下の枠
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, sx * w * 0.27, (h - tt) / 2, sz * d * 0.25, lt / 2, h - tt, M.woodMid);   // 脚
      return g;
    }
    box(g, -w / 2, w / 2, h - tt, h, -d / 2, d / 2, top);                                  // 天板
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * (w / 2 - ins - lt / 2), z = sz * (d / 2 - ins - lt / 2);
      box(g, x - lt / 2, x + lt / 2, 0, h - tt, z - lt / 2, z + lt / 2, M.woodMid);        // 脚
    }
    // 天板の下の幕板（脚をつなぐ細い板）
    const ah = Math.min(0.07, h * 0.1), ax = w / 2 - ins - lt, az = d / 2 - ins - lt;
    for (const sz of [-1, 1]) {
      const z = sz * (d / 2 - ins - lt / 2);
      box(g, -ax, ax, h - tt - ah, h - tt, z - 0.01, z + 0.01, M.woodMid);
    }
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 - ins - lt / 2);
      box(g, x - 0.01, x + 0.01, h - tt - ah, h - tt, -az, az, M.woodMid);
    }
    return g;
  },

  /** 椅子。h は座面の高さ。背もたれは背面側で 0.80 まで */
  chair(item) {
    const { g, w, d, h } = frame(item);
    const pad = tint(item, M.fabricBeige, { rough: 0.95 });
    const lt = Math.min(0.035, w * 0.09, d * 0.09);
    const bh = Math.min(0.80, h + 0.35);          // 背もたれの上端
    const ins = 0.01;
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 - ins - lt / 2);
      box(g, x - lt / 2, x + lt / 2, 0, h - 0.05, d / 2 - ins - lt, d / 2 - ins, M.wood);  // 前脚
      box(g, x - lt / 2, x + lt / 2, 0, bh, -d / 2 + ins, -d / 2 + ins + lt, M.wood);      // 後脚（背の柱を兼ねる）
    }
    box(g, -w / 2 + 0.005, w / 2 - 0.005, h - 0.05, h - 0.015, -d / 2 + 0.005, d / 2 - 0.005, M.wood); // 座板
    box(g, -w / 2 + 0.02, w / 2 - 0.02, h - 0.015, h, -d / 2 + ins + lt, d / 2 - 0.015, pad);          // 座面の布
    const bx = w / 2 - ins - lt, bz = -d / 2 + ins + lt * 0.25;
    box(g, -bx, bx, bh - (bh - h) * 0.42, bh, bz, bz + lt * 0.5, M.wood);                  // 背もたれ（上の板）
    box(g, -bx, bx, h + (bh - h) * 0.22, h + (bh - h) * 0.36, bz, bz + lt * 0.5, M.wood);  // 背もたれ（下の桟）
    return g;
  },

  /** 壁付けのカウンター・机。背面が壁。足元は空ける */
  desk(item) {
    const { g, w, d, h } = frame(item);
    const top = tint(item, M.wood, { rough: 0.65 });
    const tt = 0.03, st = 0.03;
    box(g, -w / 2, w / 2, h - tt, h, -d / 2, d / 2, top);                                  // 天板
    const sd = d * 0.62;                                                                   // 側板は壁側だけ
    for (const sx of [-1, 1]) {
      box(g, sx * w / 2, sx * (w / 2 - st), 0, h - tt, -d / 2, -d / 2 + sd, top);          // 側板
    }
    const rh = Math.min(0.14, h * 0.2);
    box(g, -w / 2 + st, w / 2 - st, h - tt - rh, h - tt, -d / 2, -d / 2 + 0.02, top);      // 壁側の幕板
    return g;
  },

  /** 冷蔵庫。上が扉、下が引き出し2段 */
  fridge(item) {
    const { g, w, d, h } = frame(item);
    const body = tint(item, applianceGray, { rough: 0.35, metal: 0.2 });
    const zb = d / 2 - FD;
    const foot = Math.min(0.03, h * 0.02);
    box(g, -w / 2, w / 2, foot, h, -d / 2, zb, body);                                      // 本体
    box(g, -w / 2 + 0.03, w / 2 - 0.03, 0, foot, -d / 2 + 0.03, zb - 0.03, M.dark);        // 足元
    box(g, -w / 2, w / 2, foot, h, zb, zb + GV, M.seam);                                   // 分割線の底
    const zf = zb + GV + DT;
    const ys = [foot, h * 0.24, h * 0.46, h];                                              // 3段の境目
    for (let i = 0; i < 3; i++) {
      box(g, -w / 2 + 0.002, w / 2 - 0.002, ys[i] + GAP / 2, ys[i + 1] - GAP / 2, zb + GV, zf, body);
    }
    // 上の扉は縦長の取っ手、引き出しは上端に横長の取っ手
    const hx = w / 2 - Math.min(0.07, w * 0.1);
    box(g, hx - 0.012, hx + 0.012, ys[2] + h * 0.06, ys[2] + h * 0.34, zf, zf + HP, M.chrome);
    for (let i = 0; i < 2; i++) {
      box(g, -w * 0.3, w * 0.3, ys[i + 1] - 0.05, ys[i + 1] - 0.03, zf, zf + HP, M.chrome);
    }
    return g;
  },

  /** 正面が開いたオープン棚 */
  shelf(item) {
    const { g, w, d, h } = frame(item);
    const wood = tint(item, M.wood, { rough: 0.65 });
    const t = Math.min(0.02, w * 0.04);
    for (const sx of [-1, 1]) box(g, sx * w / 2, sx * (w / 2 - t), 0, h, -d / 2, d / 2, wood);   // 側板
    box(g, -w / 2 + t, w / 2 - t, h - t, h, -d / 2, d / 2, wood);                                // 天板
    box(g, -w / 2 + t, w / 2 - t, 0.04, 0.04 + t, -d / 2, d / 2, wood);                          // 底板
    box(g, -w / 2 + t, w / 2 - t, 0, 0.04, d / 2 - 0.03, d / 2 - 0.02, wood);                    // 巾木
    const y0 = 0.04 + t, span = h - t - y0;
    for (let i = 1; i <= 2; i++) {
      const y = y0 + span * i / 3;
      box(g, -w / 2 + t, w / 2 - t, y - t / 2, y + t / 2, -d / 2 + 0.008, d / 2 - 0.01, wood);   // 棚板
    }
    box(g, -w / 2 + t, w / 2 - t, 0.04, h - t, -d / 2, -d / 2 + 0.008, M.woodMid);               // 背板
    return g;
  },

  /** 食器棚。下の台・中段の作業スペース・上の棚。向かって左の下は、炊飯器を置く引き出し式の棚 */
  cupboard(item) {
    const { g, w, d, h } = frame(item);
    const c = tint(item, M.cab), t = 0.018, cT = 0.9, uB = 1.4, hw = w / 2, zb = d / 2 - FD, zu = d / 2 - 0.06 - FD, nx = -hw + w / 3;
    box(g, -hw + 0.02, hw - 0.02, 0, 0.06, -d / 2, zb - 0.04, M.dark);                      // 足元
    box(g, nx, hw, 0.06, cT - 0.03, -d / 2, zb, c);                                         // 下の台（右 2/3）
    for (const x of [-hw, nx - t]) box(g, x, x + t, 0.06, cT - 0.03, -d / 2, zb, c);        // 左 1/3 は開いた棚
    box(g, -hw + t, nx - t, 0.06, 0.08, -d / 2, zb, c);
    box(g, -hw + t, nx - t, 0.42, 0.44, -d / 2 + 0.01, zb, M.wood);                         // 引き出し式の棚板
    box(g, -hw + t, nx - t, 0.08, cT - 0.03, -d / 2, -d / 2 + 0.01, M.woodMid);
    box(g, -hw, hw, cT - 0.03, cT, -d / 2, d / 2 - 0.005, M.counter);                       // 作業台
    // 下の引き出し 3 段
    box(g, nx, hw, 0.06, cT - 0.03, zb, zb + GV, M.seam);
    for (const [a, b] of [[0.06, 0.4], [0.4, 0.66], [0.66, cT - 0.03]]) {
      box(g, nx + GAP / 2, hw - GAP / 2, a + GAP / 2, b - GAP / 2, zb + GV, zb + GV + DT, c);
      box(g, nx + w / 3 - 0.12, nx + w / 3 + 0.12, b - 0.05, b - 0.037, zb + GV + DT, zb + GV + DT + HP, M.chrome);
    }
    for (const s of [-1, 1]) box(g, s * hw, s * (hw - t), cT, uB, -d / 2, zu, c);           // 中段の側板
    box(g, -hw + t, hw - t, cT, uB, -d / 2, -d / 2 + 0.01, c);                              // 中段の背板
    box(g, -hw, hw, uB, h, -d / 2, zu, c);                                                  // 上の棚
    doorRow(g, -hw, hw, uB, h, zu, 3, c, uB + 0.12, 0.12);
    g.traverse((o) => { if (o.isMesh) o.userData.part = o.material === c ? 'door' : o.material === M.counter ? 'top' : undefined; });   // 色を分けて塗る単位
    return g;
  },

  /** 家庭用ミシン。正面から見て左が針、右がはずみ車 */
  sewing(item) {
    const { g, w, d, h } = frame(item);
    const c = tint(item, M.white, { rough: 0.45 }), hw = w / 2, z = d * 0.36;
    box(g, -hw, hw - 0.02, 0, 0.065, -z, z, c);                                             // 土台
    box(g, hw - 0.13, hw - 0.02, 0.065, h - 0.02, -z, z, c);                                // 右の柱
    box(g, -hw + 0.03, hw - 0.02, h * 0.62, h - 0.02, -z, z, c);                            // 腕
    box(g, -hw + 0.03, -hw + 0.12, h * 0.46, h * 0.62, -z * 0.8, z * 0.8, c);               // 頭
    cyl(g, -hw + 0.075, h * 0.35, 0, 0.004, h * 0.24, M.chrome);                            // 針
    box(g, -hw + 0.055, -hw + 0.095, 0.067, 0.073, -0.012, 0.03, M.chrome);                 // 押さえ
    box(g, -hw + 0.03, -hw + 0.13, 0.065, 0.067, -z * 0.8, z * 0.8, M.steel);               // 針板
    cyl(g, hw - 0.01, h * 0.75, 0, 0.035, 0.02, M.gray, 'x');                               // はずみ車
    box(g, hw - 0.115, hw - 0.04, h * 0.7, h * 0.86, z, z + 0.004, M.dark);                 // 表示
    for (let i = 0; i < 3; i++) cyl(g, -0.06 + i * 0.05, h * 0.78, z + 0.004, 0.012, 0.008, M.gray, 'z');
    cyl(g, 0.02, h, 0, 0.014, 0.05, mat(0xb84a4a));                                         // 糸
    return g;
  },

  /** パソコン（モニター・キーボード・マウス） */
  pc(item) {
    const { g, w, d, h } = frame(item);
    const zm = -d / 2 + 0.1, mw = Math.min(0.56, w) / 2;
    box(g, -mw, mw, 0.11, h, zm - 0.015, zm + 0.015, M.dark);
    box(g, -mw + 0.01, mw - 0.01, 0.12, h - 0.01, zm + 0.015, zm + 0.017, M.glassBlack);
    box(g, -0.02, 0.02, 0, 0.14, zm - 0.035, zm - 0.015, M.dark);
    box(g, -0.11, 0.11, 0, 0.012, zm - 0.08, zm + 0.08, M.dark);
    box(g, -0.2, 0.17, 0, 0.018, d / 2 - 0.16, d / 2 - 0.03, M.dark);
    box(g, 0.21, 0.27, 0, 0.03, d / 2 - 0.15, d / 2 - 0.05, M.dark);
    return g;
  },

  /** アップライトピアノ。正面が鍵盤側 */
  piano(item) {
    const { g, w, d, h } = frame(item);
    const body = tint(item, pianoBlack, { rough: 0.25 });
    const zb = -d / 2 + d * 0.6;                  // 本体の前面（奥行の背面側6割が本体）
    const kTop = Math.min(0.72, h * 0.58);        // 鍵盤の高さ
    const kb = kTop - 0.02;                       // 鍵盤の棚の上面
    const zk = d / 2 - 0.02;                      // 鍵盤の棚の前端
    const ct = Math.min(0.06, w * 0.04);          // 両端の腕木の幅

    box(g, -w / 2, w / 2, 0, h, -d / 2, zb, body);                                         // 本体
    box(g, -w / 2, w / 2, kb - 0.08, kb, zb, zk, body);                                    // 鍵盤の棚
    for (const sx of [-1, 1]) {
      box(g, sx * w / 2, sx * (w / 2 - ct), kb, kTop + 0.05, zb, d / 2, body);             // 腕木
      const x = sx * (w / 2 - ct / 2);
      box(g, x - ct / 2, x + ct / 2, 0, kb - 0.08, zk - ct, zk, body);                     // 前脚
    }
    box(g, -w / 2 + ct, w / 2 - ct, kTop, kTop + 0.05, zb, zb + 0.03, body);               // 鍵盤の奥の板
    // 白鍵は1本の帯、黒鍵は 2本・3本 の並びをくり返す
    const kx = w / 2 - ct - 0.004, kz0 = zb + 0.03;
    box(g, -kx, kx, kb, kTop, kz0, zk - 0.005, ivory);
    const oct = 4, ow = kx * 2 / oct, ww = ow / 7, bw = ww * 0.5;
    for (let o = 0; o < oct; o++) for (const k of [1, 2, 4, 5, 6]) {
      const x = -kx + o * ow + k * ww;
      box(g, x - bw / 2, x + bw / 2, kTop, kTop + 0.012, kz0, kz0 + (zk - kz0) * 0.6, M.black);
    }
    // 譜面台
    const sy = Math.min(h - 0.08, kTop + 0.25);
    box(g, -w * 0.22, w * 0.22, sy, Math.min(h - 0.03, sy + 0.2), zb, zb + 0.015, body);
    box(g, -w * 0.22, w * 0.22, sy - 0.015, sy, zb, zb + 0.04, body);
    // ペダル
    for (const px of [-0.1, 0, 0.1]) {
      box(g, px - 0.02, px + 0.02, 0.03, 0.045, zb, Math.min(zb + 0.09, zk), brass);
    }
    return g;
  },

  /** 自転車。奥行方向が進行方向、正面(+z)が前輪 */
  bike(item) {
    const { g, w, d, h } = frame(item);
    const paint = tint(item, bikeBlue, { rough: 0.4, metal: 0.3 });
    const R = Math.min(0.34, d * 0.2, h * 0.34);  // 車輪の外側の半径
    const tr = Math.min(0.018, R * 0.06);         // タイヤの太さ（半径）
    const zr = -d / 2 + R + 0.01, zf = d / 2 - R - 0.01;
    const L = zf - zr;                            // 車軸の間の長さ
    const ft = 0.014;                             // フレームの管の半径

    // 車輪（トーラスは既定で車軸が z なので、y まわりに90度回して車軸を x にする）
    for (const z of [zr, zf]) {
      const tire = mesh(g, new THREE.TorusGeometry(R - tr, tr, 8, 24), M.rubber, 0, R, z);
      tire.rotation.y = Math.PI / 2;
      cyl(g, 0, R, z, 0.025, 0.08, M.steel, 'x', undefined, 10);                           // ハブ
      const sr = R - tr * 2;
      for (let i = 0; i < 3; i++) {                                                        // スポーク（直径3本）
        const a = Math.PI * i / 3 + 0.3;
        tube(g, [0, R + Math.sin(a) * sr, z + Math.cos(a) * sr], [0, R - Math.sin(a) * sr, z - Math.cos(a) * sr], 0.003, M.steel);
      }
    }
    // フレームの節点 [x, y, z]
    const A = [0, R, zr], F = [0, R, zf];
    const BB = [0, R * 0.85, zr + L * 0.42];                   // ペダルの軸
    const ST = [0, h * 0.74, zr + L * 0.30];                   // サドルの下
    const HB = [0, h * 0.60, zf - L * 0.16];                   // ヘッドの下
    const HT = [0, h * 0.84, zf - L * 0.23];                   // ヘッドの上
    const TT = [0, h * 0.66, zr + L * 0.325];                  // 上の管が立ち管に付く点
    tube(g, BB, ST, ft, paint);                                // 立ち管
    tube(g, TT, [0, h * 0.78, HT[2] + L * 0.015], ft, paint);  // 上の管
    tube(g, BB, HB, ft * 1.2, paint);                          // 下の管
    tube(g, TT, A, ft * 0.7, paint);                           // 後ろ上の管
    tube(g, BB, A, ft * 0.7, paint);                           // 後ろ下の管
    tube(g, HB, HT, ft * 1.2, paint);                          // ヘッド
    tube(g, HB, F, ft, paint);                                 // フォーク
    // ハンドル
    const hy = h - 0.02, hz = HT[2] - L * 0.03;
    tube(g, HT, [0, hy, hz], ft * 0.8, M.steel);
    const bl = Math.min(w - 0.04, 0.46);
    cyl(g, 0, hy, hz, 0.012, bl, M.steel, 'x', undefined, 8);
    for (const sx of [-1, 1]) cyl(g, sx * (bl / 2 - 0.05), hy, hz, 0.017, 0.1, M.rubber, 'x', undefined, 8);  // グリップ
    // サドル
    box(g, -0.065, 0.065, h * 0.74, h * 0.74 + 0.045, ST[2] - 0.14, ST[2] + 0.1, M.black);
    // ペダルまわり
    cyl(g, 0.03, BB[1], BB[2], Math.min(0.09, R * 0.28), 0.008, M.steel, 'x', undefined, 16);  // 歯車
    cyl(g, 0, BB[1], BB[2], 0.012, Math.min(0.2, w * 0.4), M.steel, 'x', undefined, 8);        // 軸
    const px = Math.min(0.13, w * 0.26);
    box(g, px - 0.04, px + 0.04, BB[1] - 0.15, BB[1] - 0.135, BB[2] - 0.035, BB[2] + 0.035, M.black);
    box(g, -px - 0.04, -px + 0.04, BB[1] + 0.135, BB[1] + 0.15, BB[2] - 0.035, BB[2] + 0.035, M.black);
    // 前かご（底と4面）
    const bx = Math.min(0.16, w / 2 - 0.03), by0 = h * 0.62, by1 = h * 0.84;
    const bz0 = HT[2] + L * 0.1, bz1 = Math.min(bz0 + 0.3, d / 2 - 0.02), t = 0.008;
    box(g, -bx, bx, by0, by0 + t, bz0, bz1, M.gray);
    box(g, -bx, bx, by0, by1, bz0, bz0 + t, M.gray);
    box(g, -bx, bx, by0, by1, bz1 - t, bz1, M.gray);
    box(g, -bx, -bx + t, by0, by1, bz0, bz1, M.gray);
    box(g, bx - t, bx, by0, by1, bz0, bz1, M.gray);
    return g;
  },

  /** ドラム式洗濯機。正面に丸いドア */
  washer(item) {
    const { g, w, d, h } = frame(item);
    const body = tint(item, M.white, { rough: 0.55 });
    const zb = d / 2 - 0.02;                      // 本体の前面
    box(g, -w / 2, w / 2, 0.04, h, -d / 2, zb, body);                                      // 本体
    box(g, -w / 2 + 0.02, w / 2 - 0.02, 0, 0.04, -d / 2 + 0.02, zb - 0.02, M.dark);        // 足元
    // 丸いドア（枠と黒いガラス）
    const r = Math.min(w * 0.33, h * 0.24), cy = h * 0.47;
    cyl(g, 0, cy, zb + 0.007, r, 0.014, M.lightGray, 'z', undefined, 28);
    cyl(g, 0, cy, zb + 0.009, r * 0.74, 0.018, M.glassBlack, 'z', undefined, 28);
    box(g, r * 0.8, r * 1.02, cy - 0.05, cy + 0.05, zb + 0.014, zb + 0.02, M.gray);        // ドアの取っ手
    // 操作部
    const py0 = h * 0.84, py1 = h * 0.96;
    box(g, -w / 2 + 0.03, w / 2 - 0.03, py0, py1, zb, zb + 0.006, M.dark);
    cyl(g, w / 2 - 0.03 - (py1 - py0) * 0.75, (py0 + py1) / 2, zb + 0.011, (py1 - py0) * 0.36, 0.014, M.lightGray, 'z', undefined, 16); // ダイヤル
    box(g, -w / 2 + 0.06, -w * 0.05, py0 + 0.025, py1 - 0.025, zb + 0.006, zb + 0.008, M.glassBlack);  // 表示窓
    return g;
  },

  /** 床から天井までの収納。両開きの扉と、下にロボット掃除機の基地の開口 */
  closet(item) {
    const { g, w, d, h } = frame(item);
    const door = tint(item, M.white, { rough: 0.55 });
    const zb = d / 2 - FD;
    const oh = Math.min(0.25, h * 0.15);          // 下の開口の高さ
    const t = 0.02;
    box(g, -w / 2, w / 2, oh, h, -d / 2, zb, M.white);                                     // 本体（開口より上）
    // 開口: 側板は白、内側の面は暗い色にして凹みに見せる
    for (const sx of [-1, 1]) {
      box(g, sx * w / 2, sx * (w / 2 - t), 0, oh, -d / 2, zb + GV + DT, M.white);
      box(g, sx * (w / 2 - t), sx * (w / 2 - t - 0.004), 0, oh, -d / 2, zb, M.black);
    }
    box(g, -w / 2 + t, w / 2 - t, 0, oh, -d / 2, -d / 2 + 0.01, M.black);                  // 奥の面
    box(g, -w / 2 + t, w / 2 - t, oh - 0.006, oh, -d / 2, zb, M.black);                    // 天井の面
    box(g, -w / 2 + t, w / 2 - t, 0, 0.004, -d / 2, zb, M.dark);                           // 床の面
    // 両開きの扉2枚、間の溝、取っ手2つ
    doorRow(g, -w / 2, w / 2, oh, h, zb, 2, door, Math.min(1.05, oh + (h - oh) * 0.4), Math.min(0.18, h * 0.08));
    return g;
  },

  /** 下足収納（トール型）。扉4枚 */
  shoebox(item) {
    const { g, w, d, h } = frame(item);
    const door = tint(item, M.white, { rough: 0.55 });
    const zb = d / 2 - FD;
    const kick = Math.min(0.06, h * 0.03);
    box(g, -w / 2, w / 2, kick, h, -d / 2, zb, M.white);                                   // 本体
    box(g, -w / 2 + 0.01, w / 2 - 0.01, 0, kick, -d / 2, zb - 0.03, M.dark);               // 台輪
    const n = w >= 1.2 ? 4 : w >= 0.6 ? 2 : 1;
    doorRow(g, -w / 2, w / 2, kick, h, zb, n, door, Math.min(1.05, h * 0.45), Math.min(0.18, h * 0.08));
    return g;
  },

  /** 造作カウンター。天板と下の収納扉。奥行が浅いものは箱＋天板 */
  counter(item) {
    const { g, w, d, h } = frame(item);
    const body = tint(item, M.white, { rough: 0.55 });
    const tt = Math.min(0.03, h * 0.1);
    box(g, -w / 2, w / 2, h - tt, h, -d / 2, d / 2, M.wood);                               // 天板
    if (d < 0.3) {                                                                         // 浅いときは単純な箱
      box(g, -w / 2 + 0.005, w / 2 - 0.005, 0, h - tt, -d / 2, d / 2 - Math.min(0.01, d * 0.1), body);
      return g;
    }
    const zb = d / 2 - FD - 0.01;                 // 天板を扉より1cm前に出す
    const kick = Math.min(0.06, h * 0.08);
    box(g, -w / 2, w / 2, kick, h - tt, -d / 2, zb, body);                                 // 本体
    box(g, -w / 2 + 0.01, w / 2 - 0.01, 0, kick, -d / 2, zb - 0.03, M.dark);               // 台輪
    const n = w >= 1.8 ? 4 : w >= 1 ? 3 : w >= 0.6 ? 2 : 1;
    const dTop = h - tt - 0.01;
    doorRow(g, -w / 2, w / 2, kick, dTop, zb, n, body, dTop - Math.min(0.12, h * 0.15), Math.min(0.1, h * 0.12));
    return g;
  },
};

/** item.kind に合う形を作る。対応していない kind は null */
export function build(item) {
  const f = builders[item.kind];
  return f ? f(item) : null;
}
