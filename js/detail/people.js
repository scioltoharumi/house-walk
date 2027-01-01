// 大きさの目安に置く人物（大人・3歳くらいの子ども）を作るモジュール。
// 建築模型の人形くらいの簡略さにし、顔は描かない（向きが分かるよう鼻だけ付ける）。
//
// 座標: 原点 = 両足の間の床。+y = 上。-z = 正面（顔の向き）。+x = 本人の右手側。
// 下の表の数値はすべて「身長に対する割合」。大人と子どもは体つきが違うので表を分けてある。
// 断面の表は下から上へ [y, 中心x, 中心z, 横半径, 奥行半径]。
import { THREE, mesh, mat } from './kit.js?v=0.21.1';

const SKIN = mat(0xe3b898, { rough: 0.75 });
const SOCK = mat(0xe4e1da, { rough: 0.95 });

// ---- 形を作る小道具 --------------------------------------------------------

/** 表の行 k と k+1 の間を滑らかに補間する（Catmull-Rom） */
function between(rows, k, t) {
  const p0 = rows[Math.max(k - 1, 0)], p1 = rows[k], p2 = rows[k + 1], p3 = rows[Math.min(k + 2, rows.length - 1)];
  return p1.map((b, i) => {
    const a = p0[i], c = p2[i], d = p3[i];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  });
}

/** 頂点の輪（下から上へ、各 seg 点）を面でつなぐ。両端は1点に閉じる */
function skin(rings, seg, bottom, top) {
  const pos = rings.flat(2), idx = [], n = rings.length;
  const ib = n * seg, it = ib + 1;
  pos.push(...bottom, ...top);
  for (let j = 0; j < seg; j++) {
    const k = (j + 1) % seg;
    for (let i = 0; i < n - 1; i++) {
      const a = i * seg + j, b = i * seg + k, c = a + seg, d = b + seg;
      idx.push(a, c, b, c, d, b);
    }
    idx.push(ib, j, k, it, (n - 1) * seg + k, (n - 1) * seg + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * 断面の表から、なめらかな筒（胴・腕・脚・頭など）を作る。
 * s: 身長（m）。o.seg: 周の分割、o.div: 行間の分割、o.p: 断面の角ばり（2=楕円）、
 * o.lo / o.hi: 下端・上端の丸みの高さ（横半径に対する割合。0 に近いほど平ら）
 */
function loft(s, rows, { seg = 18, div = 3, p = 2, lo = 0.8, hi = 0.8 } = {}) {
  const list = [];
  const cap = (r, dir, f) => (f < 0.2 ? [0.8] : [0.4, 0.8]).map((u) => {       // 端の丸み
    const c = Math.sqrt(1 - u * u);
    return [r[0] + dir * f * r[3] * u, r[1], r[2], r[3] * c, r[4] * c];
  });
  const first = rows[0], last = rows[rows.length - 1];
  list.push(...cap(first, -1, lo).reverse());
  for (let k = 0; k < rows.length - 1; k++) for (let i = 0; i < div; i++) list.push(between(rows, k, i / div));
  list.push(last, ...cap(last, 1, hi));
  const e = 2 / p, pw = (v) => Math.sign(v) * Math.abs(v) ** e;
  const rings = list.map(([y, x, z, rx, rz]) => Array.from({ length: seg }, (_, j) => {
    const t = (j / seg) * Math.PI * 2;
    return [(x + rx * pw(Math.cos(t))) * s, y * s, (z + rz * pw(Math.sin(t))) * s];
  }));
  return skin(rings, seg,
    [first[1] * s, (first[0] - lo * first[3]) * s, first[2] * s],
    [last[1] * s, (last[0] + hi * last[3]) * s, last[2] * s]);
}

/**
 * 髪。頭を覆う殻で、すその高さを向きごとに変える（正面=前髪、横と後ろ=長め）。
 * h: { top, y（一番ふくらむ高さ）, rx, rz, z, front, side, back, a0, a1（顔の開き角・度）, taper（すその絞り） }
 */
function hairGeo(s, h, seg = 40, div = 10) {
  const { smoothstep, lerp, degToRad } = THREE.MathUtils;
  const at = (y, t, k = 1) => {
    // 一番ふくらむ所より上は半球、下はゆるくすぼめる
    const v = y > h.y ? Math.sqrt(Math.max(0, 1 - ((y - h.y) / (h.top - h.y)) ** 2)) : 1 - h.taper * ((h.y - y) / (h.y - h.back)) ** 2;
    return [h.rx * v * k * Math.cos(t) * s, y * s, (h.z + h.rz * v * k * Math.sin(t)) * s];
  };
  const rings = Array.from({ length: div + 2 }, () => []);
  for (let j = 0; j < seg; j++) {
    const t = (j / seg) * Math.PI * 2;
    const off = Math.abs(((t - Math.PI * 1.5 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);   // 正面(-z)からの角度
    const side = lerp(h.side, h.back, smoothstep(off, Math.PI * 0.5, Math.PI * 0.8));
    const hem = lerp(h.front, side, smoothstep(off, degToRad(h.a0), degToRad(h.a1)));
    rings[0].push(at(hem + 0.004, t, 0.8));                       // すその裏側（頭の中へ折り込む）
    for (let i = 0; i <= div; i++) {
      const u = Math.sin((i / div) * Math.PI / 2 * 0.94);         // 頭頂ほど細かく刻む
      rings[i + 1].push(at(lerp(hem, h.top, u), t));
    }
  }
  return skin(rings, seg, [0, (h.front - 0.01) * s, h.z * s], [0, h.top * s, h.z * s]);
}

// ---- 体つきの表（身長に対する割合） ----------------------------------------
// 腕と脚は本人の右側（+x）だけ書き、反対側は左右反転して作る。

const ADULT = {
  height: 1.60,
  top: mat(0x8397a8, { rough: 0.95 }), bottom: mat(0x3b414b, { rough: 0.95 }), hairMat: mat(0x2e2420, { rough: 0.7 }),
  torso: [
    [0.492, 0, 0.002, 0.102, 0.072], [0.540, 0, 0.003, 0.101, 0.072], [0.620, 0, 0, 0.086, 0.059],
    [0.710, 0, -0.003, 0.094, 0.063], [0.765, 0, 0, 0.101, 0.059], [0.795, 0, 0.003, 0.094, 0.051],
    [0.818, 0, 0.005, 0.072, 0.042], [0.834, 0, 0.005, 0.047, 0.037], [0.848, 0, 0.004, 0.036, 0.035],
  ],
  neck: [[0.80, 0, 0.006, 0.031, 0.031], [0.845, 0, 0.004, 0.029, 0.030], [0.90, 0, 0.002, 0.030, 0.032]],
  sleeve: [
    [0.500, 0.134, -0.014, 0.0185, 0.0195], [0.560, 0.129, -0.008, 0.0210, 0.0225], [0.620, 0.123, 0.000, 0.0225, 0.0240],
    [0.690, 0.114, 0.003, 0.0255, 0.0290], [0.745, 0.103, 0.002, 0.0265, 0.0330], [0.775, 0.090, 0.002, 0.0260, 0.0300],
    [0.796, 0.074, 0.003, 0.0180, 0.0220],
  ],
  hand: [
    [0.386, 0.135, -0.024, 0.0075, 0.0130], [0.410, 0.137, -0.023, 0.0100, 0.0200], [0.440, 0.137, -0.020, 0.0125, 0.0240],
    [0.470, 0.136, -0.016, 0.0120, 0.0190], [0.510, 0.133, -0.013, 0.0120, 0.0140],
  ],
  thumb: [[0.424, 0.131, -0.046, 0.0055, 0.0060], [0.445, 0.131, -0.041, 0.0070, 0.0075], [0.470, 0.133, -0.026, 0.0070, 0.0080]],
  leg: [
    [0.034, 0.054, 0.010, 0.0310, 0.0370], [0.110, 0.053, 0.010, 0.0325, 0.0370], [0.200, 0.051, 0.008, 0.0370, 0.0410],
    [0.280, 0.049, 0.000, 0.0380, 0.0420], [0.390, 0.048, 0.000, 0.0450, 0.0510], [0.470, 0.046, 0.002, 0.0480, 0.0560],
    [0.505, 0.045, 0.002, 0.0450, 0.0520], [0.540, 0.042, 0.002, 0.0380, 0.0440],
  ],
  foot: [
    [0.0025, 0.057, -0.028, 0.0260, 0.0700], [0.014, 0.057, -0.028, 0.0290, 0.0720], [0.026, 0.056, -0.020, 0.0260, 0.0580],
    [0.035, 0.055, 0.005, 0.0230, 0.0310], [0.070, 0.054, 0.010, 0.0210, 0.0250],
  ],
  head: [
    [0.864, 0, -0.023, 0.0090, 0.0110], [0.868, 0, -0.019, 0.0190, 0.0230], [0.880, 0, -0.012, 0.0300, 0.0370],
    [0.904, 0, -0.006, 0.0400, 0.0485], [0.935, 0, 0.000, 0.0450, 0.0555], [0.960, 0, 0.003, 0.0430, 0.0540],
  ],
  nose: [[0.910, 0, -0.056, 0.0055, 0.0065], [0.922, 0, -0.054, 0.0040, 0.0050]],
  hair: { top: 1, y: 0.940, rx: 0.053, rz: 0.062, z: 0.006, front: 0.955, side: 0.890, back: 0.870, a0: 38, a1: 66, taper: 0.22 },
};

const CHILD = {
  height: 0.95,
  top: mat(0xdd9a4c, { rough: 0.95 }), bottom: mat(0x5d7183, { rough: 0.95 }), hairMat: mat(0x33261f, { rough: 0.7 }),
  torso: [
    [0.420, 0, 0.004, 0.111, 0.085], [0.490, 0, -0.003, 0.112, 0.089], [0.560, 0, -0.006, 0.105, 0.086],
    [0.640, 0, -0.002, 0.097, 0.075], [0.695, 0, 0.002, 0.097, 0.067], [0.728, 0, 0.004, 0.090, 0.059],
    [0.754, 0, 0.005, 0.070, 0.050], [0.772, 0, 0.005, 0.050, 0.044], [0.788, 0, 0.004, 0.041, 0.041],
  ],
  neck: [[0.74, 0, 0.006, 0.036, 0.036], [0.79, 0, 0.004, 0.034, 0.035], [0.85, 0, 0.002, 0.036, 0.038]],
  sleeve: [
    [0.525, 0.142, -0.014, 0.0230, 0.0240], [0.580, 0.136, -0.006, 0.0255, 0.0270], [0.635, 0.124, 0.000, 0.0280, 0.0300],
    [0.680, 0.108, 0.002, 0.0300, 0.0340], [0.710, 0.089, 0.003, 0.0280, 0.0320], [0.731, 0.071, 0.004, 0.0190, 0.0240],
  ],
  hand: [
    [0.429, 0.146, -0.024, 0.0110, 0.0160], [0.455, 0.147, -0.022, 0.0155, 0.0240], [0.485, 0.146, -0.019, 0.0165, 0.0235],
    [0.510, 0.144, -0.016, 0.0155, 0.0180], [0.540, 0.141, -0.013, 0.0160, 0.0170],
  ],
  thumb: [[0.468, 0.140, -0.049, 0.0070, 0.0075], [0.485, 0.141, -0.043, 0.0085, 0.0090], [0.505, 0.143, -0.028, 0.0085, 0.0095]],
  leg: [   // ひざ丈のズボン
    [0.225, 0.056, 0.000, 0.0500, 0.0560], [0.310, 0.055, 0.000, 0.0520, 0.0600], [0.390, 0.052, 0.002, 0.0530, 0.0660],
    [0.430, 0.050, 0.002, 0.0490, 0.0620], [0.470, 0.046, 0.002, 0.0400, 0.0500],
  ],
  shin: [
    [0.080, 0.058, 0.010, 0.0270, 0.0300], [0.150, 0.057, 0.010, 0.0345, 0.0385], [0.215, 0.056, 0.003, 0.0350, 0.0390],
    [0.270, 0.056, 0.000, 0.0380, 0.0420],
  ],
  foot: [
    [0.0025, 0.061, -0.024, 0.0310, 0.0720], [0.018, 0.061, -0.023, 0.0355, 0.0770], [0.040, 0.060, -0.012, 0.0330, 0.0630],
    [0.062, 0.059, 0.007, 0.0300, 0.0400], [0.100, 0.058, 0.010, 0.0315, 0.0345], [0.122, 0.057, 0.010, 0.0350, 0.0385],
  ],
  head: [
    [0.802, 0, -0.024, 0.0180, 0.0200], [0.809, 0, -0.019, 0.0370, 0.0420], [0.828, 0, -0.012, 0.0550, 0.0620],
    [0.862, 0, -0.005, 0.0700, 0.0785], [0.905, 0, 0.000, 0.0750, 0.0850], [0.940, 0, 0.003, 0.0680, 0.0800],
  ],
  nose: [[0.862, 0, -0.084, 0.0080, 0.0070], [0.872, 0, -0.083, 0.0065, 0.0060]],
  ear: [[0.852, 0.070, 0.008, 0.0070, 0.0090], [0.864, 0.074, 0.010, 0.0100, 0.0140], [0.878, 0.076, 0.011, 0.0100, 0.0140]],
  hair: { top: 1, y: 0.910, rx: 0.083, rz: 0.093, z: 0.005, front: 0.908, side: 0.888, back: 0.838, a0: 48, a1: 72, taper: 0.20 },
};

// ---- 組み立て --------------------------------------------------------------

/**
 * 人物を1人作る。kind: 'adult' | 'child'、height: 身長（m）、name: 指したときに出る名前。
 * 高さはちょうど height（髪の一番上）、足の裏が y=0。
 */
/** 曲げた脚の形。太ももを前へ、ひざから下を真下へ向ける（座った姿勢用） */
function bent(geo, hip, knee) {
  const g = geo.clone(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i); if (y >= hip) continue;
    if (y >= knee) p.setXYZ(i, p.getX(i), hip + z, -(hip - y)); else p.setXYZ(i, p.getX(i), hip - (knee - y), -(hip - knee) + z);
  }
  g.computeVertexNormals(); return g;
}

export function buildPerson({ kind = 'adult', height, name, color } = {}) {
  const shirt = color ? mat(color, { rough: 0.95 }) : null, limbs = [];
  const P = kind === 'child' ? CHILD : ADULT;
  const s = height ?? P.height;
  const g = new THREE.Group();
  g.userData.name = name || (kind === 'child' ? '子ども' : '大人');

  const add = (geo, material) => {
    const m = mesh(g, geo, material, 0, 0, 0, g.userData.name);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  /** 左右1つずつ */
  const pair = (rows, material, o, limb) => {
    if (!rows) return;
    for (const k of [1, -1]) { const m = add(loft(s, rows.map(([y, x, z, rx, rz]) => [y, x * k, z, rx, rz]), o), material); if (limb) limbs.push({ m, k, limb, stand: m.geometry }); }
  };

  add(loft(s, P.torso, { seg: 28, div: 2, p: 2.35, lo: 0.06, hi: 0.05 }), shirt || P.top);
  add(loft(s, P.neck, { seg: 14, div: 1 }), SKIN);
  add(loft(s, P.head, { seg: 24, div: 2, lo: 0.1, hi: 0.6 }), SKIN);
  add(loft(s, P.nose, { seg: 10, div: 1 }), SKIN);
  add(hairGeo(s, P.hair), P.hairMat);
  pair(P.ear, SKIN, { seg: 10, div: 1 });
  pair(P.sleeve, shirt || P.top, { seg: 14, div: 2, lo: 0.12, hi: 0.15 }, 'arm');
  pair(P.hand, SKIN, { seg: 12, div: 2 }, 'arm');
  pair(P.thumb, SKIN, { seg: 8, div: 1 }, 'arm');
  pair(P.leg, P.bottom, { seg: 18, div: 2, lo: 0.08, hi: 0.1 }, 'leg');
  pair(P.shin, SKIN, { seg: 14, div: 2, lo: 0.1, hi: 0.1 }, 'leg');
  pair(P.foot, SOCK, { seg: 18, div: 2, p: 2.2, lo: 0.0025 / P.foot[0][3], hi: 0.1 }, 'leg');
  const hip = (kind === 'child' ? 0.44 : 0.5) * s, knee = (kind === 'child' ? 0.225 : 0.275) * s, shoulder = (kind === 'child' ? 0.70 : 0.77) * s;
  let sat = false;
  /** 格好を変える。pose: 'stand' | 'walk' | 'sit' | 'lie'、step: 歩いた長さ（m）。座ったときの腰の高さは userData.hip */
  g.userData.hip = hip;
  g.userData.pose = (pose, step = 0) => {
    if ((pose === 'sit') !== sat) { sat = pose === 'sit'; for (const l of limbs) if (l.limb === 'leg') l.m.geometry = sat ? (l.sit ||= bent(l.stand, hip, knee)) : l.stand; }
    const a = pose === 'walk' ? Math.sin(step / (s * 0.4) * Math.PI) * 0.42 : 0;
    for (const l of limbs) {
      const c = l.limb === 'leg' ? hip : shoulder, r = l.limb === 'leg' ? a * l.k : pose === 'sit' ? 0.7 : -a * l.k * 0.8;
      l.m.rotation.x = r; l.m.position.set(0, c - c * Math.cos(r), -c * Math.sin(r));
    }
  };
  return g;
}
