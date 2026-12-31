// 水まわり設備（キッチン・浴槽・洗い場・洗面・トイレ・洗濯機パン）の細かい形を作る。
// build(item) が THREE.Group を返す。座標の約束は kit.js の冒頭コメントのとおり
// （原点=占有範囲の中心の床、+z=正面、+x=正面から見て右、背面 -d/2 が壁）。
//
// 平面の寸法は item の占有範囲（w, d）から割り出し、高さと部品の寸法は下の SPEC を使う。
// SPEC は LIXIL の普及グレード（キッチン シエラS、浴室 リデア、洗面 クレヴィ、トイレ アメージュ、洗濯機パン PF-6464）の
// 公開されている寸法をもとにした仮の値（単位は m）。数値だけ直せば形が変わる。
// document / window / canvas は使わない（node で検算するため）。影の設定は呼び出し側で行う。
import { THREE, frame, box, cyl, mesh, mat, M } from './kit.js?v=0.16.0';

export const SPEC = {
  // システムキッチン I型 間口2400（壁付け）
  kitchen: {
    height: 0.85,        // ワークトップ上面の高さ（850）
    topT: 0.04,          // ワークトップの厚み
    kickH: 0.10,         // 台輪（足元のへこみ）の高さ
    kickBack: 0.08,      // 台輪が正面から下がる量
    doorBack: 0.035,     // 扉の裏面が天板の先端から下がる量
    doorT: 0.02,         // 扉（引き出し前板）の厚み
    endGap: 0.005,       // 両端のすき間（占有幅2410 − 間口2400 の半分）
    stoveW: 0.60,        // コンロの幅（600）
    stoveD: 0.51,        // ガラストップの奥行
    stoveFront: 0.06,    // 天板の先端からガラストップまで
    grillH: 0.175,       // コンロ前面（グリル）の高さ
    sinkCabW: 0.90,      // シンク側の収納の幅
    sinkW: 0.76,         // シンクの内寸の幅（760）
    sinkD: 0.453,        // シンクの内寸の奥行（453）
    sinkEnd: 0.12,       // 端からシンクまで
    sinkFront: 0.09,     // 天板の先端からシンクまで
    faucetH: 0.28,       // 水栓の高さ（天板から）
    wallY0: 1.65,        // 吊戸棚の下端（総高さ2350 − 700）
    wallY1: 2.35,        // 吊戸棚の上端（キッチン総高さ2350）
    wallD: 0.375,        // 吊戸棚の奥行（375）
    wallDoorW: 0.45,     // 吊戸棚の扉1枚の目安の幅
    hoodW: 0.90,         // レンジフードの幅（900）
    hoodY0: 1.65,        // レンジフードの下端
    hoodY1: 2.35,        // レンジフードの上端
    hoodD: 0.60,         // レンジフードの奥行（600）
    hoodBodyH: 0.40,     // フード部の高さ（400。その上は幕板 300）
    panelT: 0.005,       // キッチンパネルの厚み
  },
  // 浴槽（1616サイズの浴室用）
  tub: {
    height: 0.45,        // リム上面の高さ（またぎ高さ 450）
    depth: 0.40,         // 内側の深さに見せる量
    rimT: 0.025,         // リムの厚み
    rimEnd: 0.09,        // 長手方向の両端のリム幅
    rimSide: 0.075,      // 壁側・洗い場側のリム幅
    cornerR: 0.10,       // 内側の角の丸み
    kickH: 0.03,         // エプロン下の見切りの高さ
  },
  // 浴室の洗い場（カウンター・水栓・シャワー・鏡）
  bathwash: {
    counterH: 0.30,      // カウンター上面の高さ
    counterT: 0.06,      // カウンターの厚み
    faucetW: 0.26,       // 混合水栓の本体の幅
    faucetY: 0.33,       // 混合水栓の中心の高さ
    barY0: 0.90,         // スライドバーの下端
    barY1: 1.90,         // スライドバーの上端
    barOff: 0.045,       // 壁からスライドバーの中心まで
    headY: 1.50,         // シャワーヘッドの持ち手の下端の高さ
    mirrorW: 0.30,       // 鏡の幅
    mirrorY0: 0.90,      // 鏡の下端
    mirrorH: 0.60,       // 鏡の高さ（300×600）
    mirrorT: 0.005,      // 鏡の厚み
  },
  // 洗面カウンター 間口1600
  vanity: {
    height: 0.80,        // カウンター上面の高さ（800）
    topT: 0.04,          // カウンターの厚み
    kickH: 0.08,         // 台輪の高さ
    kickBack: 0.06,      // 台輪が正面から下がる量
    doorBack: 0.035,     // 扉の裏面がカウンターの先端から下がる量
    doorT: 0.02,         // 扉の厚み
    doorW: 0.42,         // 扉1枚の目安の幅
    bowlW: 0.50,         // ボウルの幅（楕円の長い方）
    bowlD: 0.34,         // ボウルの奥行（楕円の短い方）
    bowlDepth: 0.12,     // ボウルの深さ
    bowlZ: 0.03,         // ボウルの中心を正面側へ寄せる量
    faucetH: 0.16,       // 水栓の高さ（カウンターから）
    mirrorRatio: 0.5,    // 鏡の幅 ÷ カウンターの幅
    mirrorY0: 0.95,      // 鏡の下端
    mirrorY1: 1.90,      // 鏡の上端（全高1900）
    mirrorT: 0.005,      // 鏡の厚み
    lightH: 0.04,        // 鏡の上の照明の高さ
    lightD: 0.06,        // 照明の奥行
  },
  // タンク付きの便器（手洗い付き）
  toilet: {
    bowlW: 0.38,         // 便器の幅
    bowlH: 0.38,         // 便器の上面（便座を載せる面）の高さ
    skirtH: 0.16,        // 下の細い部分の高さ
    skirtW: 0.30,        // 下の細い部分の幅
    seatT: 0.02,         // 便座の厚み
    lidT: 0.02,          // ふたの厚み
    unitD: 0.09,         // 便座の後ろの機能部の奥行
    unitH: 0.06,         // 機能部の高さ
    tankW: 0.38,         // タンクの幅
    tankD: 0.18,         // タンクの奥行
    tankGap: 0.01,       // 壁からタンクまで
    tankTop: 0.94,       // タンクのふたの上面の高さ
    tankLidT: 0.04,      // タンクのふたの厚み
    spoutTop: 1.005,     // 手洗いの吐水口の上端（設備全体の最高点。全高1005）
  },
  // 洗濯機パン 640×640
  washpan: {
    height: 0.055,       // 縁の上端の高さ（640×640×55）
    baseT: 0.02,         // 底の厚み
    rimW: 0.025,         // 縁の幅
    padW: 0.09,          // 四隅の脚受けの一辺
    padH: 0.045,         // 脚受けの上面の高さ
    drainR: 0.045,       // 排水口の半径
  },
};

// kit.js の M に無い色
const C = {
  sinkIn: mat(0x8d9299, { rough: 0.4, metal: 0.8 }),     // シンクの内側（暗いステンレス）
  tubIn: mat(0xe2e6e9, { rough: 0.3 }),                  // 浴槽の底（少し暗い白）
  bowlIn: mat(0xfafafa, { rough: 0.15, side: 2 }),       // 洗面ボウル（内側から見るので両面）
  basin: mat(0xe0e4e7, { rough: 0.2 }),                  // タンク上の手洗いのくぼみ
  light: mat(0xfff8e8, { rough: 0.4, emissive: 0xffeecc }),  // 鏡の上の照明
};

/** 扉の面材の色。item.color が '#rrggbb' ならその色、無ければ白 */
function doorMat(item) {
  return typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color)
    ? mat(item.color.toLowerCase(), { rough: 0.55 }) : M.cab;
}

/** 角の丸い長方形を path に描く */
function roundRect(path, x0, x1, y0, y1, r) {
  const q = Math.PI / 2;
  path.moveTo(x0 + r, y0);
  path.lineTo(x1 - r, y0);
  path.absarc(x1 - r, y0 + r, r, -q, 0, false);
  path.lineTo(x1, y1 - r);
  path.absarc(x1 - r, y1 - r, r, 0, q, false);
  path.lineTo(x0 + r, y1);
  path.absarc(x0 + r, y1 - r, r, q, 2 * q, false);
  path.lineTo(x0, y0 + r);
  path.absarc(x0 + r, y0 + r, r, 2 * q, 3 * q, false);
  return path;
}

/** 平面の形（Shape。x=ローカル x、y=ローカル -z）を y0〜y1 の高さに押し出して g に足す */
function slab(g, shape, y0, y1, material, seg = 8) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: seg });
  const m = mesh(g, geo, material, 0, y0, 0);
  m.rotation.x = -Math.PI / 2;
  return m;
}

// ---------------------------------------------------------------- キッチン
function kitchen(item) {
  const { g, w, d } = frame(item);
  const S = SPEC.kitchen;
  const part = (m, name) => { m.userData.part = name; return m; };   // 色を分けて塗る単位（door: 扉と箱、top: 天板、panel: 壁のパネル）
  const door = doorMat(item);
  const s = item.sink === 'left' ? -1 : 1;      // シンクのある側（+1=正面から見て右）
  const X = (u) => -s * (w / 2 - u);            // u = コンロ側の端からの距離 → ローカル x
  const zB = -d / 2, zF = d / 2;
  const H = S.height, yTop0 = H - S.topT;

  // 列の割り付け（コンロ | 中央 | シンク）
  const e = S.endGap;
  const stoveW = Math.min(S.stoveW, w * 0.3);
  const sinkCabW = Math.min(S.sinkCabW, w * 0.4);
  const u1 = e + stoveW, u2 = w - e - sinkCabW, u3 = w - e;

  // 台輪・箱・天板・バックガード
  box(g, X(e), X(u3), 0, S.kickH, zB, zF - S.kickBack, M.dark);
  const zBody = zF - S.doorBack;
  part(box(g, X(e), X(u3), S.kickH, yTop0, zB, zBody, M.white), 'door');
  box(g, X(e) , X(u3), S.kickH, yTop0, zBody, zBody + 0.002, M.seam);   // 扉のすき間から見える暗い面
  part(box(g, -w / 2, w / 2, yTop0, H, zB, zF, M.counter, 'ワークトップ'), 'top');
  part(box(g, -w / 2, w / 2, H, H + 0.05, zB + S.panelT, zB + S.panelT + 0.012, M.counter), 'top');

  // 引き出しの前板と取っ手（前板どうしのすき間が分割線になる）
  const zD0 = zBody + 0.002, zD1 = zBody + S.doorT;
  const gap = 0.002;
  const front = (ua, ub, ya, yb) => {
    part(box(g, X(ua + gap), X(ub - gap), ya + gap, yb - gap, zD0, zD1, door), 'door');
    box(g, X(ua + 0.03), X(ub - 0.03), yb - 0.035, yb - 0.023, zD1, zD1 + 0.012, M.chrome);
  };
  const yMid = S.kickH + (yTop0 - S.kickH) * 0.5;
  front(u1, u2, S.kickH, yMid); front(u1, u2, yMid, yTop0);     // 中央
  front(u2, u3, S.kickH, yMid); front(u2, u3, yMid, yTop0);     // シンク下
  const yGrill = yTop0 - S.grillH;
  const yStoveMid = S.kickH + (yGrill - S.kickH) * 0.5;
  front(e, u1, S.kickH, yStoveMid); front(e, u1, yStoveMid, yGrill);   // コンロ下

  // コンロ下のグリル（前面の黒いパネル・取っ手・つまみ3つ）
  box(g, X(e + gap), X(u1 - gap), yGrill + gap, yTop0 - gap, zD0, zD1, M.glassBlack, 'グリル');
  const uSc = e + stoveW / 2;
  box(g, X(uSc - stoveW * 0.22), X(uSc + stoveW * 0.22), yGrill + 0.10, yGrill + 0.115, zD1, zD1 + 0.012, M.chrome);
  for (const k of [-1, 0, 1]) {
    cyl(g, X(uSc + k * stoveW * 0.36), yGrill + 0.045, zD1 + 0.005, 0.016, 0.012, M.steel, 'z', undefined, 12);
  }

  // シンク（ステンレスの縁＋暗い内側＋排水口）と水栓
  const sinkW = Math.min(S.sinkW, sinkCabW - 0.1);
  const us1 = u3 - S.sinkEnd, us0 = us1 - sinkW;
  const zs1 = zF - S.sinkFront, zs0 = Math.max(zs1 - S.sinkD, zB + 0.11);
  const usc = (us0 + us1) / 2;
  box(g, X(us0), X(us1), H, H + 0.002, zs0, zs1, M.steel, 'シンク');
  box(g, X(us0 + 0.02), X(us1 - 0.02), H + 0.002, H + 0.004, zs0 + 0.02, zs1 - 0.02, C.sinkIn, 'シンク');
  cyl(g, X(usc + sinkW * 0.25), H + 0.005, zs0 + 0.09, 0.04, 0.003, M.dark, 'y', undefined, 16);
  const zf = zs0 - 0.055, xf = X(usc);
  cyl(g, xf, H + 0.02, zf, 0.026, 0.04, M.chrome, 'y', '水栓', 12);
  cyl(g, xf, H + S.faucetH / 2, zf, 0.012, S.faucetH, M.chrome, 'y', '水栓', 10);
  cyl(g, xf, H + S.faucetH, zf + 0.095, 0.011, 0.21, M.chrome, 'z', '水栓', 10);
  cyl(g, xf, H + S.faucetH - 0.025, zf + 0.19, 0.013, 0.05, M.chrome, 'y', '水栓', 10);
  box(g, xf + 0.03, xf + 0.085, H + 0.05, H + 0.062, zf - 0.01, zf + 0.01, M.chrome, '水栓');

  // コンロ（ガラストップ・五徳3口・奥の排気口）
  const zc1 = zF - S.stoveFront, zc0 = Math.max(zc1 - S.stoveD, zB + 0.03);
  const cd = zc1 - zc0;
  box(g, X(e + 0.005), X(u1 - 0.005), H, H + 0.008, zc0, zc1, M.glassBlack, 'コンロ');
  box(g, X(uSc - stoveW * 0.3), X(uSc + stoveW * 0.3), H + 0.008, H + 0.014, zc0 + 0.015, zc0 + 0.065, M.dark, 'コンロ');
  const burners = [
    [uSc - stoveW * 0.25, zc1 - cd * 0.30, 0.095],
    [uSc + stoveW * 0.25, zc1 - cd * 0.30, 0.095],
    [uSc, zc1 - cd * 0.68, 0.07],
  ];
  for (const [u, z, r] of burners) {
    cyl(g, X(u), H + 0.014, z, r, 0.012, M.dark, 'y', 'コンロ', 16);            // 五徳
    cyl(g, X(u), H + 0.019, z, r * 0.4, 0.022, M.gray, 'y', 'コンロ', 12);      // バーナー
  }

  // キッチンパネル（背面の壁。天板〜吊戸の下端。コンロ側はフードの下端まで）
  part(box(g, -w / 2, w / 2, H, S.wallY0, zB, zB + S.panelT, M.white, 'キッチンパネル'), 'panel');
  part(box(g, X(0), X(u1), S.wallY0, S.hoodY0, zB, zB + S.panelT, M.white, 'キッチンパネル'), 'panel');

  // レンジフード（コンロの真上。薄型の本体＋上の幕板）
  const hoodW = Math.min(S.hoodW, stoveW);
  const uh0 = uSc - hoodW / 2, uh1 = uSc + hoodW / 2;
  const hoodD = Math.min(S.hoodD, d);
  const yh = S.hoodY0 + S.hoodBodyH;
  box(g, X(uh0), X(uh1), S.hoodY0, yh, zB, zB + hoodD, M.steel, 'レンジフード');
  box(g, X(uh0 + 0.04), X(uh1 - 0.04), S.hoodY0 - 0.004, S.hoodY0, zB + 0.06, zB + hoodD - 0.08, M.dark, 'レンジフード');
  box(g, X(uh0 + 0.18), X(uh1 - 0.18), S.hoodY0 + 0.012, yh - 0.012, zB + hoodD, zB + hoodD + 0.003, M.black, 'レンジフード');
  const wallD = Math.min(S.wallD, d);
  box(g, X(uh0), X(uh1), yh, S.hoodY1, zB, zB + wallD, M.steel, 'レンジフード');

  // 吊戸棚（フードの横〜シンク側の端）
  const uw0 = uh1, uw1 = u3;
  const zW = zB + wallD - S.doorT;
  part(box(g, X(uw0), X(uw1), S.wallY0, S.wallY1, zB, zW, M.white, '吊戸棚'), 'door');
  box(g, X(uw0), X(uw1), S.wallY0, S.wallY1, zW, zW + 0.002, M.seam, '吊戸棚');
  const n = Math.max(1, Math.round((uw1 - uw0) / S.wallDoorW));
  const dw = (uw1 - uw0) / n;
  for (let i = 0; i < n; i++) {
    part(box(g, X(uw0 + i * dw + gap), X(uw0 + (i + 1) * dw - gap), S.wallY0 + gap, S.wallY1 - gap, zW + 0.002, zW + S.doorT, door, '吊戸棚'), 'door');
  }
  return g;
}

// ---------------------------------------------------------------- 浴槽
function tub(item) {
  const { g, w, d } = frame(item);
  const S = SPEC.tub;
  const H = S.height;
  const hx = w / 2 - S.rimEnd, hz = d / 2 - S.rimSide;      // 内側の凹みの半分の寸法
  const r = Math.min(S.cornerR, hx * 0.5, hz * 0.5);
  const ring = (ox, oz, inset) => {
    const sh = new THREE.Shape();
    sh.moveTo(-ox, -oz); sh.lineTo(ox, -oz); sh.lineTo(ox, oz); sh.lineTo(-ox, oz); sh.closePath();
    sh.holes.push(roundRect(new THREE.Path(), -hx + inset, hx - inset, -hz + inset, hz - inset, r));
    return sh;
  };
  // 本体（穴のあいた形を押し出す。穴の側面が浴槽の内壁になる）とリム
  slab(g, ring(w / 2 - 0.006, d / 2 - 0.006, 0), 0, H - S.rimT, M.acrylic);
  slab(g, ring(w / 2, d / 2, 0.006), H - S.rimT, H, M.acrylic);
  // 底（少し暗い色。リムから depth だけ下）
  const yFloor = Math.max(0.02, H - S.depth);
  box(g, -hx, hx, 0, yFloor, -hz, hz, C.tubIn);
  cyl(g, hx - 0.16, yFloor + 0.002, 0, 0.03, 0.004, M.chrome, 'y', undefined, 14);          // 排水栓
  cyl(g, hx - 0.16, H + 0.004, hz + S.rimSide * 0.5, 0.018, 0.008, M.chrome, 'y', undefined, 12);   // 排水のボタン
  // エプロン（洗い場側の白い面）と下の見切り
  box(g, -w / 2 + 0.01, w / 2 - 0.01, S.kickH, H - S.rimT - 0.005, d / 2 - 0.006, d / 2 - 0.001, M.white, 'エプロン');
  box(g, -w / 2 + 0.01, w / 2 - 0.01, 0, S.kickH, d / 2 - 0.006, d / 2 - 0.003, M.lightGray);
  return g;
}

// ---------------------------------------------------------------- 浴室の洗い場
function bathwash(item) {
  const { g, w, d } = frame(item);
  const S = SPEC.bathwash;
  const zB = -d / 2;
  // カウンター（壁から張り出す板と、下の支え）
  box(g, -w / 2, w / 2, S.counterH - S.counterT, S.counterH, zB, d / 2, M.white, 'カウンター');
  box(g, -w / 2 + 0.03, w / 2 - 0.03, 0, S.counterH - S.counterT, zB, zB + d * 0.4, M.lightGray);

  // 混合水栓（横長の本体・両端のハンドル・壁への脚・吐水口）
  const fw = Math.min(S.faucetW, w - 0.2), zf = zB + Math.min(0.07, d * 0.3), yf = S.faucetY;
  cyl(g, 0, yf, zf, 0.02, fw, M.chrome, 'x', '水栓', 14);
  for (const k of [-1, 1]) {
    cyl(g, k * (fw / 2 + 0.02), yf, zf, 0.025, 0.04, M.white, 'x', '水栓', 14);
    cyl(g, k * fw * 0.3, yf, (zB + zf) / 2, 0.012, zf - zB, M.chrome, 'z', '水栓', 10);
  }
  cyl(g, 0, yf - 0.005, zf + 0.06, 0.012, 0.12, M.chrome, 'z', '水栓', 10);

  // 壁のスライドバーとシャワーヘッド（正面から見て右）
  const xb = w / 2 - Math.min(0.10, w * 0.17), zb = zB + S.barOff;
  cyl(g, xb, (S.barY0 + S.barY1) / 2, zb, 0.012, S.barY1 - S.barY0, M.chrome, 'y', 'スライドバー', 12);
  for (const y of [S.barY0 + 0.02, S.barY1 - 0.02]) {
    cyl(g, xb, y, (zB + zb) / 2, 0.014, zb - zB, M.chrome, 'z', 'スライドバー', 10);
  }
  box(g, xb - 0.02, xb + 0.02, S.headY - 0.02, S.headY + 0.05, zb - 0.02, zb + 0.035, M.white, 'スライドバー');
  const tilt = 0.45, len = 0.18, zh = zb + 0.03;
  const handle = cyl(g, xb, S.headY + Math.cos(tilt) * len / 2, zh + Math.sin(tilt) * len / 2, 0.013, len, M.white, 'y', 'シャワー', 10);
  handle.rotation.x = tilt;
  const head = cyl(g, xb, S.headY + Math.cos(tilt) * len, zh + Math.sin(tilt) * len + 0.008, 0.045, 0.025, M.chrome, 'y', 'シャワー', 16);
  head.rotation.x = tilt + Math.PI / 2;

  // シャワーのホース（ヘッドの下から垂れて水栓へ）
  const xo = Math.min(xb + 0.05, w / 2 - 0.03);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(xb, S.headY, zh),
    new THREE.Vector3(xo, S.headY - 0.5, zh + 0.01),
    new THREE.Vector3(xo, yf + 0.22, zh + 0.02),
    new THREE.Vector3(xb - 0.04, yf + 0.06, zf + 0.01),
    new THREE.Vector3(fw * 0.3, yf + 0.018, zf),
  ]);
  mesh(g, new THREE.TubeGeometry(curve, 24, 0.007, 6), M.steel, 0, 0, 0, 'シャワー');

  // 鏡（壁。バーと重ならないよう左へ寄せる）
  const mw = Math.min(S.mirrorW, w * 0.6);
  const mx1 = Math.min(mw / 2, xb - 0.06), mx0 = Math.max(mx1 - mw, -w / 2);
  box(g, mx0, mx1, S.mirrorY0, S.mirrorY0 + S.mirrorH, zB, zB + S.mirrorT, M.mirror, '鏡');
  return g;
}

// ---------------------------------------------------------------- 洗面カウンター
function vanity(item) {
  const { g, w, d } = frame(item);
  const S = SPEC.vanity;
  const door = doorMat(item);
  const zB = -d / 2, zF = d / 2;
  const H = S.height, yTop0 = H - S.topT;

  // ボウルの位置（item.bowl = ローカル x。カウンターから出ないように抑える）
  const rx = Math.min(S.bowlW / 2, w / 2 - 0.06), rz = Math.min(S.bowlD / 2, d / 2 - 0.07);
  const lim = w / 2 - rx - 0.05;
  const bx = Math.max(-lim, Math.min(lim, typeof item.bowl === 'number' ? item.bowl : 0));
  const bz = Math.min(S.bowlZ, d / 2 - rz - 0.04);

  // カウンター（楕円の穴をあけて押し出す）
  const top = new THREE.Shape();
  top.moveTo(-w / 2, -zF); top.lineTo(w / 2, -zF); top.lineTo(w / 2, -zB); top.lineTo(-w / 2, -zB); top.closePath();
  const hole = new THREE.Path();
  hole.absellipse(bx, -bz, rx, rz, 0, Math.PI * 2, true, 0);
  top.holes.push(hole);
  slab(g, top, yTop0, H, M.counter, 16).userData.name = 'カウンター';
  box(g, -w / 2, w / 2, H, H + 0.04, zB + S.mirrorT, zB + S.mirrorT + 0.012, M.counter);   // バックガード

  // ボウル（下半分の球を楕円に伸ばした陶器の凹み）と排水口
  const bowl = mesh(g, new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), C.bowlIn, bx, H - 0.004, bz, 'ボウル');
  bowl.scale.set(rx, S.bowlDepth, rz);
  cyl(g, bx, H - 0.004 - S.bowlDepth + 0.004, bz, 0.022, 0.006, M.chrome, 'y', undefined, 12);

  // 水栓（ボウルの奥）
  const zf = bz - rz - 0.04;
  cyl(g, bx, H + 0.015, zf, 0.024, 0.03, M.chrome, 'y', '水栓', 12);
  cyl(g, bx, H + S.faucetH / 2, zf, 0.012, S.faucetH, M.chrome, 'y', '水栓', 10);
  cyl(g, bx, H + S.faucetH - 0.012, zf + 0.06, 0.011, 0.13, M.chrome, 'z', '水栓', 10);
  box(g, bx - 0.008, bx + 0.008, H + S.faucetH, H + S.faucetH + 0.012, zf - 0.02, zf + 0.05, M.chrome, '水栓');

  // 下の収納（側板・奥の暗い箱・台輪。箱の上面はボウルの底より下にする）
  const zBody = zF - S.doorBack;
  const yBody = Math.min(yTop0, H - S.bowlDepth - 0.02);
  box(g, -w / 2, -w / 2 + 0.018, S.kickH, yTop0, zB, zBody, M.white);
  box(g, w / 2 - 0.018, w / 2, S.kickH, yTop0, zB, zBody, M.white);
  box(g, -w / 2 + 0.018, w / 2 - 0.018, S.kickH, yBody, zB, zBody + 0.002, M.dark);
  box(g, -w / 2 + 0.018, w / 2 - 0.018, yBody, yTop0, zBody, zBody + 0.002, M.dark);
  box(g, -w / 2, w / 2, 0, S.kickH, zB, zF - S.kickBack, M.dark);

  // 収納扉と取っ手（2枚1組の観音開き。取っ手は組の中央寄り）
  const n = Math.max(2, Math.round(w / S.doorW));
  const dw = w / n, gap = 0.002;
  const zD0 = zBody + 0.002, zD1 = zBody + S.doorT;
  for (let i = 0; i < n; i++) {
    const xa = -w / 2 + i * dw, xb = xa + dw;
    box(g, xa + gap, xb - gap, S.kickH + gap, yTop0 - gap, zD0, zD1, door, '収納扉');
    const xh = i % 2 === 0 ? xb - 0.035 : xa + 0.035;
    box(g, xh - 0.006, xh + 0.006, yTop0 - 0.16, yTop0 - 0.05, zD1, zD1 + 0.012, M.chrome);
  }

  // 鏡（壁。ボウルの正面に置き、カウンターの幅から出さない）と上の照明
  const mw = w * S.mirrorRatio;
  const mx = Math.max(-w / 2 + mw / 2, Math.min(w / 2 - mw / 2, bx));
  box(g, mx - mw / 2, mx + mw / 2, S.mirrorY0, S.mirrorY1, zB, zB + S.mirrorT, M.mirror, '鏡');
  box(g, mx - mw / 2, mx + mw / 2, S.mirrorY1 + 0.02, S.mirrorY1 + 0.02 + S.lightH, zB, zB + S.lightD, C.light, '照明');
  return g;
}

// ---------------------------------------------------------------- トイレ
function toilet(item) {
  const { g, w, d } = frame(item);
  const S = SPEC.toilet;
  const zB = -d / 2, zF = d / 2;
  const r = Math.min(S.bowlW / 2, w / 2 - 0.01);           // 便器の先の丸みの半径
  const r2 = Math.min(S.skirtW / 2, r);
  const zc = zF - 0.005 - r;                               // 先の丸みの中心
  const zTank1 = zB + S.tankGap + S.tankD;                 // タンクの前面
  const zBody0 = zB + 0.03;

  // 便器本体（下は細く、上は幅広。前は円柱で丸める）
  box(g, -r2, r2, 0, S.skirtH, zBody0 + 0.03, zc - 0.03, M.ceramic, '便器');
  cyl(g, 0, S.skirtH / 2, zc - 0.03, r2, S.skirtH, M.ceramic, 'y', '便器', 24);
  box(g, -r, r, S.skirtH, S.bowlH, zBody0, zc, M.ceramic, '便器');
  cyl(g, 0, (S.skirtH + S.bowlH) / 2, zc, r, S.bowlH - S.skirtH, M.ceramic, 'y', '便器', 24);

  // 便座の後ろの機能部、便座、ふた（閉じた状態）
  const zSeat0 = zTank1 + S.unitD;
  box(g, -r, r, S.bowlH, S.bowlH + S.unitH, zTank1 - 0.01, zSeat0, M.white, '便座');
  const ys = S.bowlH + S.seatT, yl = ys + S.lidT;
  box(g, -r, r, S.bowlH, ys, zSeat0, zc, M.lightGray, '便座');
  cyl(g, 0, (S.bowlH + ys) / 2, zc, r, S.seatT, M.lightGray, 'y', '便座', 24);
  const rl = r - 0.006;
  box(g, -rl, rl, ys, yl, zSeat0, zc, M.white, 'ふた');
  cyl(g, 0, (ys + yl) / 2, zc, rl, S.lidT, M.white, 'y', 'ふた', 24);

  // タンク（背面の壁側）・ふた・手洗いのくぼみ・吐水口・洗浄レバー
  const tw = Math.min(S.tankW / 2, w / 2 - 0.012);
  const yLid0 = S.tankTop - S.tankLidT;
  box(g, -tw + 0.008, tw - 0.008, S.bowlH, yLid0, zB + S.tankGap + 0.005, zTank1 - 0.005, M.ceramic, 'タンク');
  box(g, -tw, tw, yLid0, S.tankTop, zB + S.tankGap, zTank1, M.ceramic, 'タンク');
  const zt = zB + S.tankGap + S.tankD * 0.55;
  const basin = cyl(g, 0, S.tankTop + 0.001, zt, 0.055, 0.002, C.basin, 'y', '手洗い', 20);
  basin.scale.set(Math.min(2.2, (tw - 0.03) / 0.055), 1, 1);
  const zsp = zB + S.tankGap + 0.03, ysp = S.spoutTop - 0.008;
  cyl(g, 0, (S.tankTop + ysp) / 2, zsp, 0.008, ysp - S.tankTop, M.chrome, 'y', '手洗い', 10);
  cyl(g, 0, ysp, zsp + 0.025, 0.008, 0.066, M.chrome, 'z', '手洗い', 10);
  cyl(g, -tw - 0.004, yLid0 - 0.05, zTank1 - 0.05, 0.012, 0.008, M.chrome, 'x', undefined, 10);
  box(g, -tw - 0.008, -tw - 0.004, yLid0 - 0.056, yLid0 - 0.044, zTank1 - 0.05, zTank1 - 0.005, M.chrome);

  // 給水管（床からタンクへ）
  cyl(g, tw - 0.02, S.bowlH / 2, zB + 0.02, 0.008, S.bowlH, M.chrome, 'y', undefined, 8);
  return g;
}

// ---------------------------------------------------------------- 洗濯機パン
function washpan(item) {
  const { g, w, d } = frame(item);
  const S = SPEC.washpan;
  const x1 = w / 2, z1 = d / 2, t = S.rimW;
  box(g, -x1, x1, 0, S.baseT, -z1, z1, M.white, '洗濯機パン');
  // 縁（4辺）
  box(g, -x1, x1, S.baseT, S.height, -z1, -z1 + t, M.white);
  box(g, -x1, x1, S.baseT, S.height, z1 - t, z1, M.white);
  box(g, -x1, -x1 + t, S.baseT, S.height, -z1 + t, z1 - t, M.white);
  box(g, x1 - t, x1, S.baseT, S.height, -z1 + t, z1 - t, M.white);
  // 四隅の脚受け
  const p = Math.min(S.padW, w * 0.2, d * 0.2);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const xa = sx * (x1 - t), za = sz * (z1 - t);
    box(g, xa, xa - sx * p, S.baseT, S.padH, za, za - sz * p, M.white);
  }
  // 排水口（左の辺の中央寄り）
  const xd = -x1 + t + S.drainR + 0.05;
  cyl(g, xd, S.baseT + 0.004, 0, S.drainR, 0.008, M.lightGray, 'y', '排水口', 18);
  cyl(g, xd, S.baseT + 0.009, 0, S.drainR * 0.55, 0.003, M.dark, 'y', '排水口', 14);
  return g;
}

export const builders = { kitchen, tub, bathwash, vanity, toilet, washpan };

/** item.kind に合う設備を作る。対応していない kind は null */
export function build(item) {
  const f = builders[item.kind];
  return f ? f(item) : null;
}
