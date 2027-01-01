// 質感の画像をその場で計算して作る（画像ファイルを持たない）。
// どの素材も「色・凹凸（法線）・つや（粗さ／金属）」の3枚ひと組で返し、
// そのまま new THREE.MeshStandardMaterial({...}) に渡せる。
// 1枚が何メートルぶんかは repeat に入っていて、面には実寸で貼る（app.js の worldUV）。
// 模様はすべて上下左右がつながり、毎回同じ結果になる（乱数の種を固定）。
import * as THREE from '../vendor/three.module.min.js';

// ───────────────────────── 全体の設定 ─────────────────────────
let SCALE = 1, ANISO = 8;
/** 最初に一度呼ぶ。scale 0.5 で全部の画像の画素数が縦横半分になる（非力なスマホ向け） */
export function configure({ scale = 1, anisotropy = 8 } = {}) { SCALE = scale; ANISO = anisotropy; }
/** 画素数（設定の倍率を掛け、4の倍数に丸める） */
const dim = (n) => Math.max(16, Math.round(n * SCALE / 4) * 4);

// ───────────────────────── 乱数とノイズ ─────────────────────────
/** 再現できる乱数（毎回同じ模様になる） */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { x = sat((x - a) / (b - a)); return x * x * (3 - 2 * x); };

/** 端がつながる勾配ノイズを out に足す。fx×fy は画像1枚に入る格子の数 */
function perlinAdd(out, W, H, fx, fy, seed, amp) {
  const r = rng(seed * 7919 + fx * 131 + fy), n = fx * fy;
  const GX = new Float32Array(n), GY = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = r() * 6.2831853; GX[i] = Math.cos(a); GY[i] = Math.sin(a); }
  const X0 = new Int32Array(W), X1 = new Int32Array(W), TX = new Float32Array(W), WX = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const g = (x + 0.5) / W * fx, i = Math.floor(g), t = g - i;
    X0[x] = i % fx; X1[x] = (i + 1) % fx; TX[x] = t; WX[x] = t * t * t * (t * (t * 6 - 15) + 10);
  }
  for (let y = 0; y < H; y++) {
    const g = (y + 0.5) / H * fy, iy = Math.floor(g), ty = g - iy, ty1 = ty - 1, wy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
    const r0 = (iy % fy) * fx, r1 = ((iy + 1) % fy) * fx, row = y * W;
    for (let x = 0; x < W; x++) {
      const tx = TX[x], tx1 = tx - 1, wx = WX[x], a0 = r0 + X0[x], b0 = r0 + X1[x], c0 = r1 + X0[x], d0 = r1 + X1[x];
      const a = GX[a0] * tx + GY[a0] * ty, b = GX[b0] * tx1 + GY[b0] * ty;
      const c = GX[c0] * tx + GY[c0] * ty1, d = GX[d0] * tx1 + GY[d0] * ty1;
      const ab = a + (b - a) * wx, cd = c + (d - c) * wx;
      out[row + x] += amp * (ab + (cd - ab) * wy);
    }
  }
}

/** 端がつながる値ノイズを out に足す（勾配ノイズより速い。数画素の細かい波に使う） */
function valueAdd(out, W, H, fx, fy, seed, amp) {
  const r = rng(seed * 6151 + fx * 131 + fy), n = fx * fy, G = new Float32Array(n);
  for (let i = 0; i < n; i++) G[i] = r() * 2 - 1;
  const X0 = new Int32Array(W), X1 = new Int32Array(W), WX = new Float32Array(W);
  for (let x = 0; x < W; x++) { const g = (x + 0.5) / W * fx, i = Math.floor(g), t = g - i; X0[x] = i % fx; X1[x] = (i + 1) % fx; WX[x] = t * t * (3 - 2 * t); }
  for (let y = 0; y < H; y++) {
    const g = (y + 0.5) / H * fy, iy = Math.floor(g), ty = g - iy, wy = ty * ty * (3 - 2 * ty);
    const r0 = (iy % fy) * fx, r1 = ((iy + 1) % fy) * fx, row = y * W;
    for (let x = 0; x < W; x++) {
      const a = G[r0 + X0[x]], c = G[r1 + X0[x]], wx = WX[x];
      const ab = a + (G[r0 + X1[x]] - a) * wx, cd = c + (G[r1 + X1[x]] - c) * wx;
      out[row + x] += amp * (ab + (cd - ab) * wy);
    }
  }
}

// 同じノイズは使い回す（色違いの外壁などで計算し直さない）。一連の生成が終わったら捨てる
const noiseCache = new Map(); let noiseTimer = 0;
/** 細かさを倍々にしながら重ねたノイズ（−1〜1 くらい）。返した配列は書き換えないこと */
function fbm(W, H, fx, fy, oct, gain, seed) {
  const key = [W, H, fx, fy, oct, gain, seed].join();
  let out = noiseCache.get(key);
  if (out) return out;
  out = new Float32Array(W * H);
  const can4 = W % 4 === 0 && H % 4 === 0, w4 = W >> 2, h4 = H >> 2;
  let lo = null, amp = 1, sum = 0;
  for (let o = 0; o < oct; o++) {
    const ax = fx << o, ay = fy << o;
    if (ax * 2 > W || ay * 2 > H) break;                 // 2画素より細かい波は作らない
    if (can4 && W / ax >= 16 && H / ay >= 16) {          // 大きなうねりは 1/4 の解像度で作って速くする
      lo = lo || new Float32Array(w4 * h4); perlinAdd(lo, w4, h4, ax, ay, seed + o * 17, amp);
    } else if (W / ax < 7 || H / ay < 7) valueAdd(out, W, H, ax, ay, seed + o * 17, amp * 0.5);   // 細かい波は速いほうで
    else perlinAdd(out, W, H, ax, ay, seed + o * 17, amp);
    sum += amp; amp *= gain;
  }
  const k = 2.2 / (sum || 1);
  if (lo) {                                              // 1/4 で作ったぶんを引き伸ばして足す
    const ra = new Float32Array(w4 + 1);
    for (let y = 0; y < H; y++) {
      const y0 = (y >> 2) * w4, y1 = (((y >> 2) + 1) % h4) * w4, wy = (y & 3) / 4;
      for (let x = 0; x < w4; x++) ra[x] = lo[y0 + x] + (lo[y1 + x] - lo[y0 + x]) * wy;
      ra[w4] = ra[0];
      for (let x = 0, i = y * W; x < w4; x++, i += 4) {
        const a = ra[x], d = (ra[x + 1] - a) * 0.25;
        out[i] = (out[i] + a) * k; out[i + 1] = (out[i + 1] + a + d) * k; out[i + 2] = (out[i + 2] + a + d + d) * k; out[i + 3] = (out[i + 3] + a + 3 * d) * k;
      }
    }
  } else for (let i = 0; i < out.length; i++) out[i] *= k;
  noiseCache.set(key, out);
  if (!noiseTimer) noiseTimer = setTimeout(() => { noiseCache.clear(); noiseTimer = 0; }, 0);
  return out;
}

/** src を wx, wy のぶんだけずらして読み直す（模様をゆがめて自然にする）。amp は画素数 */
function warp(src, W, H, wx, wy, amp) {
  const out = new Float32Array(W * H);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    let sx = x + wx[i] * amp, sy = y + wy[i] * amp;
    const x0 = Math.floor(sx), y0 = Math.floor(sy); sx -= x0; sy -= y0;
    const xa = ((x0 % W) + W) % W, xb = (xa + 1) % W, ya = (((y0 % H) + H) % H) * W, yb = (ya + W) % (W * H);
    const a = src[ya + xa] + (src[ya + xb] - src[ya + xa]) * sx, b = src[yb + xa] + (src[yb + xb] - src[yb + xa]) * sx;
    out[i] = a + (b - a) * sy;
  }
  return out;
}

// ───────────────────────── 素材の下ごしらえ ─────────────────────────
/** 計算用の層。h=高さ(mm) t=明るさの倍率 r=粗さ m=金属 hue=赤み(+)／青み(−) masks=別の色を塗る場所 */
function layer(W, H, su, sv) {
  const n = W * H;
  return { W, H, su, sv, pu: su * 1000 / W, pv: sv * 1000 / H, gain: 2, h: new Float32Array(n), t: new Float32Array(n).fill(1), r: new Float32Array(n), m: null, hue: null, masks: [] };
}
/** 明るさの平均を 1 にそろえる（遠目の色が base と同じになる） */
function normTone(S) {
  let s = 0; const t = S.t, n = t.length;
  for (let i = 0; i < n; i++) s += t[i];
  s = n / s; for (let i = 0; i < n; i++) t[i] *= s;
}
/** 楕円のしみ・石を1つ置く（端をまたいでも反対側へつながる）。fn(画素番号, 中心0→ふち1) */
function blob(S, cx, cy, rx, ry, ang, fn) {
  const { W, H } = S, R = Math.max(rx, ry), cs = Math.cos(ang), sn = Math.sin(ang);
  for (let y = Math.floor(cy - R); y <= cy + R; y++) {
    const dy = y + 0.5 - cy, row = (((y % H) + H) % H) * W;
    for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const dx = x + 0.5 - cx, a = (dx * cs + dy * sn) / rx, b = (dy * cs - dx * sn) / ry, q = a * a + b * b;
      if (q < 1) fn(row + ((x % W) + W) % W, q);
    }
  }
}
/** 断面（1方向だけの凹凸）を n 画素ぶん作る。画素の中を8点で平均して、線のぎざぎざを消す */
function profile(n, pm, fn) {
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < 8; k++) s += fn((i + (k + 0.5) / 8) * pm); o[i] = s / 8; }
  return o;
}

function dataTex(data, S, srgb) {
  const t = new THREE.DataTexture(data, S.W, S.H, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / S.su, 1 / S.sv);
  t.anisotropy = ANISO;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}
/** 高さから法線の画像を作る（+Y が上の OpenGL 式）。弱い凹凸も 8bit に収まるよう gain 倍して入れ、材料側で 1/gain に戻す */
function bakeNormal(S) {
  const { W, H, h } = S, d = new Uint8Array(W * H * 4), kx = S.gain / (2 * S.pu), ky = S.gain / (2 * S.pv);
  let seed = 12345;
  for (let y = 0, j = 0; y < H; y++) {
    const row = y * W, ym = (y ? y - 1 : H - 1) * W, yp = (y + 1 < H ? y + 1 : 0) * W;
    for (let x = 0; x < W; x++, j += 4) {
      const sx = (h[row + (x + 1 < W ? x + 1 : 0)] - h[row + (x ? x - 1 : W - 1)]) * kx, sy = (h[yp + x] - h[ym + x]) * ky;
      const il = 127.5 / Math.sqrt(sx * sx + sy * sy + 1);
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;          // 段差が見えないよう、ごくわずかに散らす
      const di = (seed >>> 16) / 65536, dj = (seed & 0xffff) / 65536;
      d[j] = 127.5 - sx * il + di; d[j + 1] = 127.5 - sy * il + dj; d[j + 2] = 127.5 + il + 0.5; d[j + 3] = 255;
    }
  }
  return dataTex(d, S, false);
}
/** 粗さ（G）と金属（B）を1枚にまとめる */
function bakeORM(S) {
  const { r, m } = S, n = r.length, d = new Uint8Array(n * 4).fill(255);
  if (m) for (let i = 0, j = 1; i < n; i++, j += 4) { d[j] = sat(r[i]) * 255; d[j + 1] = sat(m[i]) * 255; }
  else for (let i = 0, j = 1; i < n; i++, j += 4) { d[j] = sat(r[i]) * 255; d[j + 1] = 0; }
  return dataTex(d, S, false);
}
const _c = new THREE.Color(), _o = { r: 0, g: 0, b: 0 };
/** 色を sRGB の 0〜255 で取り出す。k は明るさの倍率 */
function rgb(col, k = 1) { _c.set(col).getRGB(_o, THREE.SRGBColorSpace); return [_o.r * 255 * k, _o.g * 255 * k, _o.b * 255 * k]; }
const mixRgb = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** 色の画像を作る。base に明るさのむらを掛け、masks の場所は cols の色に置き換える */
function paint(S, base, cols) {
  const { t, hue, masks } = S, n = t.length, d = new Uint8Array(n * 4), nm = masks.length;
  const TOP = 243, b0 = base[0], b1 = base[1], b2 = base[2];        // 真っ白にはしない（現実の面はそこまで光を返さない）
  if (nm) {
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      let r = b0, g = b1, b = b2; const k = t[i];
      for (let q = 0; q < nm; q++) { const m = masks[q][i]; if (m > 0) { const c = cols[q]; r += (c[0] - r) * m; g += (c[1] - g) * m; b += (c[2] - b) * m; } }
      r *= k; g *= k; b *= k;
      d[j] = Math.min(TOP, r); d[j + 1] = Math.min(TOP, g); d[j + 2] = Math.min(TOP, b); d[j + 3] = 255;
    }
  } else if (hue) {
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const k = t[i], w = hue[i], r = b0 * k * (1 + w), g = b1 * k, b = b2 * k * (1 - w);
      d[j] = Math.min(TOP, r); d[j + 1] = Math.min(TOP, g); d[j + 2] = Math.min(TOP, b); d[j + 3] = 255;
    }
  } else {
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const k = t[i], r = b0 * k, g = b1 * k, b = b2 * k;
      d[j] = Math.min(TOP, r); d[j + 1] = Math.min(TOP, g); d[j + 2] = Math.min(TOP, b); d[j + 3] = 255;
    }
  }
  return dataTex(d, S, true);
}

// 一度作ったものは覚えておく（同じ引数なら同じ画像を返す）
const built = new Map();
/**
 * 素材ひと組を返す。凹凸とつやは「形」ごとに1回だけ作り、色違いは色の画像だけ足す。
 * keep を付けた形は、色違いをすぐ作れるよう下ごしらえを残しておく
 */
function material(name, shapeKey, gen, base, cols = [], keep = false) {
  const sk = `${name}|${shapeKey}|${SCALE}|${ANISO}`;
  let e = built.get(sk), S = null;
  if (!e) {
    S = gen();
    e = { normal: bakeNormal(S), orm: bakeORM(S), gain: S.gain, metal: !!S.m, S: null, maps: new Map() };
    S.h = S.r = S.m = null;
    if (keep) e.S = S;
    built.set(sk, e);
  }
  const ck = base.join() + '|' + cols.map((c) => c.join()).join('|');
  let map = e.maps.get(ck);
  if (!map) { map = paint(S || e.S || gen(), base, cols); e.maps.set(ck, map); }
  const out = { map, normalMap: e.normal, normalScale: new THREE.Vector2(1 / e.gain, 1 / e.gain), roughnessMap: e.orm, roughness: 1 };
  if (e.metal) { out.metalnessMap = e.orm; out.metalness = 1; }
  return out;
}

export const flooringCount = (name = 'flooring') => [...built.keys()].filter((k) => k.startsWith(name + '|')).length;
/** 使わなくなった床の画像を手放す（1種類で数十MBあるため）。keep: いま使っている画像 */
export function dropFlooring(keep, name = 'flooring') {
  for (const [sk, e] of built) {
    if (!sk.startsWith(name + '|')) continue;
    for (const [ck, m] of e.maps) if (!keep.has(m)) { m.dispose(); e.maps.delete(ck); }
    if (!e.maps.size) { e.normal.dispose(); e.orm.dispose(); built.delete(sk); }
  }
}

// ───────────────────────── 室内 ─────────────────────────
/** 壁紙（白い織物調のビニルクロス）。色は材料側で掛ける。天井にも使う */
export function wallpaper() {
  return material('wallpaper', '', () => {
    const W = dim(512), S = layer(W, W, 0.64, 0.64), { h, t, r } = S;
    // 横糸と縦糸。長さも太さも不ぞろいにして、離れて見ても縞にならないようにする
    const c3 = Math.round(W / 3.2), c40 = Math.round(W / 44);
    const wa = fbm(W, W, c40, c3, 1, 0.5, 111), wb = fbm(W, W, c3, c40, 1, 0.5, 112);
    const fine = fbm(W, W, W >> 2, W >> 2, 1, 0.5, 113), low = fbm(W, W, 5, 5, 3, 0.5, 114);
    for (let i = 0; i < h.length; i++) {
      const a = wa[i], b = wb[i], top = a > b ? a : b;              // 上に出ている糸のほう
      h[i] = 0.075 * top + 0.03 * fine[i];
      t[i] = 1 + 0.012 * top + 0.006 * fine[i] + 0.004 * low[i];
      r[i] = 0.86 - 0.04 * top;
    }
    S.gain = 6;
    return S;
  }, rgb('#efeeeb'));
}

/** 木目の濃淡。rr は年輪の番号（小数つき）。0=春の明るい材、1=夏の濃い筋 */
const lateWood = (rr) => { const f = rr - Math.floor(rr); return f < 0.78 ? f * f * 1.6437 : (1 - f) * 4.5455; };

/** 柄物の床（フレンチヘリンボーン・パーケット）。公式の寸法図の割り付けで、木片ごとに木目の向きを変える */
function patterned(base, look) {
  const { pat, v: vary, k: K, kn: KN, sap: SAP = 0, sb: SB = 0.14, dk: DK = 0, rough: RO = 0, hand: HAND = 0 } = look;
  return material('flooring', JSON.stringify(look), () => {
    const W = dim(2048), H = dim(1024), S = layer(W, H, 3.636, 1.818), { h, t, r, pu, pv } = S, rnd = rng(41), hue = S.hue = new Float32Array(W * H);
    const fig = fbm(W, H, 4, 64, 2, 0.5, 231), fib = fbm(W, H, 110, Math.round(H / 2.5), 1, 0.5, 232), iu = 1 / pu, iv = 1 / pv, Q = Math.SQRT1_2;
    const pieces = new Map(), wd = Math.max(1.6, 1.1 * pv);      // wd: 面取りの幅(mm)
    const piece = (id, len, w) => {
      let B = pieces.get(id); if (B) return B;
      const cath = rnd() < 0.3;
      B = { c0: cath ? w * (0.2 + 0.6 * rnd()) : (rnd() < 0.5 ? w + 130 + 300 * rnd() : -130 - 300 * rnd()), D: cath ? 12 + 25 * rnd() : 0, tp: cath ? 0.04 + 0.08 * rnd() : 0, dn: 0.11 + 0.06 * rnd(), wb: 0.12 + 0.2 * rnd(),
        bt: 1 + (rnd() - 0.5) * (vary + 0.08) * 1.3, ct: (0.09 + 0.06 * rnd()) * K, bh: (rnd() - 0.5) * 0.05, ox: (rnd() * W) | 0, oy: (rnd() * H) | 0, run: (rnd() - 0.5) * 0.05,
        kR: rnd() < KN ? 1 / (4 + 5 * rnd()) ** 2 : 0, ka: len * (0.15 + 0.7 * rnd()), kc: w * (0.25 + 0.5 * rnd()), sw: rnd() < SAP * 1.5 ? w * (0.12 + 0.3 * rnd()) : 0, dw: rnd() < DK ? 1.5 + 3 * rnd() : 0, dv: w * (0.2 + 0.6 * rnd()) };
      pieces.set(id, B); return B;
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5) * pu, v = (y + 0.5) * pv; let a, c, d, B;       // a: 木片の長手、c: 幅方向、d: 木片の端までの距離
      if (pat === 'hb') {
        const k = Math.min(5, (v / 303) | 0), vv = v - k * 303, s = u + (k & 1 ? vv : 303 - vv), i = Math.floor(s / 151.5), e = s - i * 151.5;
        a = (k & 1 ? vv : 303 - vv) / Q; c = e * Q; d = Math.min(c, 107.13 - c, vv, 303 - vv);
        B = piece(k * 100 + i % 24, 428, 107);
      } else {
        const mu = (u / 606) | 0, mv = (v / 606) | 0, x0 = u - mu * 606, y0 = v - mv * 606, R = x0 > 303, Y = y0 > 303, p = R ? 606 - x0 : x0, q = Y ? 606 - y0 : y0, m = p + q, id = (mu * 10 + mv) * 20 + (R ? 1 : 0) + (Y ? 2 : 0);
        const mid = Math.min(303 - p, 303 - q);
        if (m > 398) { const up = Y ? 0 : 1, lo = q < 222; a = x0; c = lo ? q - 95 : q - 222; d = Math.min((m - 398) * Q, 303 - q, Math.abs(q - 222)); B = piece((mu * 10 + mv) * 20 + 8 + up * 2 + (lo ? 1 : 0), 606, 90); }   // 中央
        else if (m > 303) { a = (p - q + 303) * Q; c = (m - 303) * Q; d = Math.min(c, (398 - m) * Q, mid); B = piece(id + 4, 428, 67); }   // ひし形の帯
        else if (q < 52 && q <= p) { a = x0; c = q; d = Math.min(q, 52 - q, (p - q) * Q, (303 - m) * Q); B = piece(id + 12, 303, 52); }   // 横の枠
        else if (p < 52) { a = y0; c = p; d = Math.min(p, 52 - p, (q - p) * Q, (303 - m) * Q); B = piece(id + 16, 303, 52); }   // 縦の枠
        else { a = (p - q + 303) * Q; c = (303 - m) * Q; d = Math.min(p - 52, q - 52, c); B = piece(id + 400000, 280, 140); }   // 角の三角
      }
      const i = y * W + x, j = (((c * iv + B.oy) | 0) % H) * W + ((a * iu + B.ox) | 0) % W, f = fig[j], fb = fib[j], cc = c - B.c0 - B.run * a - 5 * f, D = B.D + B.tp * a;
      let rr = Math.sqrt(cc * cc + D * D) * B.dn + f * B.wb, core = 0;
      if (B.kR) { const kx = (a - B.ka) * 0.4, ky = c - B.kc, z = (kx * kx + ky * ky) * B.kR; if (z < 9) { const e = Math.exp(-z); rr += 2.4 * e; core = e * e * e; } }
      const late = lateWood(rr), gn = d < wd ? 1 - Math.max(0, d) / wd : 0, pore = fb < 0 ? -fb : 0;
      t[i] = B.bt * (1 - B.ct * late - 0.07 * pore + 0.02 * fb + 0.04 * f) * (1 - 0.42 * core) * (1 - 0.13 * gn);   // 継ぎ目は、公式の見本に合わせてごく薄く
      h[i] = 0.035 * late - 0.05 * pore - gn * wd * 0.12 + (HAND ? 0.3 * f : 0);
      r[i] = 0.41 - 0.05 * late + 0.1 * pore + 0.035 * f + 0.1 * gn + 0.12 * core + RO; hue[i] = B.bh + 0.02 * late;
      if (B.sw) { const e = sat((B.sw + 12 * f - c) * 0.35); t[i] *= 1 + SB * e; hue[i] -= 0.03 * e; }
      if (B.dw) { const e = 1 - Math.abs(c - B.dv + 14 * f) / B.dw; if (e > 0) t[i] *= 1 - 0.45 * Math.min(1, e * 1.6); }
    }
    S.gain = 3; normTone(S); return S;
  }, rgb(base));
}

/** フローリング（幅約101mm の板3列で1枚 303×1818mm。継ぎ目をずらして貼る）。base は板の色 */
/** look: 床材の表情（floors.js）。p: 列の数（2 か 3）、v: 板ごとの濃淡、k: 木目の濃さ、kn: 節、sap: 白太、dk: 黒い筋、rough: つやの無さ、hand: 荒削り */
export function flooring(base = '#c9a57a', look = null) {
  if (look?.pat) return patterned(base, look);
  const { p: PC = 3, v: vary = 0.11, k: K = 1, kn: KN = 0.13, sap: SAP = 0, sb: SB = 0.14, dk: DK = 0, rough: RO = 0, hand: HAND = 0 } = look || {};
  return material('flooring', look ? JSON.stringify(look) : '', () => {
    const W = dim(2048), H = dim(1024), S = layer(W, H, 3.636, 1.818), { h, t, r, pu, pv } = S, rnd = rng(23);
    const hue = S.hue = new Float32Array(W * H);
    const fig = fbm(W, H, 4, 64, 2, 0.5, 231);                     // 木目のゆらぎ（板の長手に長い）
    const fib = fbm(W, H, 110, Math.round(H / 2.5), 1, 0.5, 232);    // 導管の細い筋
    const NS = 6 * PC, sw = 303 / PC, rn2 = rng(29), L = 3636, SL = 0.5;                    // 板の列数、幅(mm)、1枚の長さ(mm)、面取りの傾き
    const wS = Math.max(2.2, 1.4 * pv), wSh = Math.max(3.0, 1.9 * pv);   // 面取りの幅：板どうし／1枚どうし
    const OFF = [0, 909, 303, 1364, 606, 1212];                     // 段ごとの継ぎ目のずらし(mm)
    const cg = new Float32Array(W), cD = new Float32Array(W), cO = new Float32Array(W), ckx = new Float32Array(W);
    for (let s = 0; s < NS; s++) {
      // この列の継ぎ目を決める。1=板1枚(1818mm)の端、0=化粧の継ぎ目
      const off = OFF[(s / PC) | 0], pos = [], typ = [], boards = [];
      for (let k = 0; k < 2; k++) {
        const st = off + k * 1818; pos.push(st); typ.push(1);
        if (rnd() < 0.55) { pos.push(st + 1818 * (0.36 + 0.28 * rnd())); typ.push(0); }
        else { pos.push(st + 1818 * (0.24 + 0.12 * rnd())); typ.push(0); pos.push(st + 1818 * (0.6 + 0.16 * rnd())); typ.push(0); }
      }
      for (let b = 0; b < pos.length; b++) {
        const last = b + 1 === pos.length, p0 = pos[b], p1 = last ? pos[0] + L : pos[b + 1], len = p1 - p0;
        const w0 = typ[b] ? wSh : wS, w1 = typ[last ? 0 : b + 1] ? wSh : wS;
        // 板ごとの木取り。3割弱が板目（山形の木目）、残りは柾目寄りのまっすぐな木目
        const cath = rnd() < 0.24, sgn = rnd() < 0.5 ? -1 : 1;
        const B = {
          c0: cath ? 15 + 70 * rnd() : sgn > 0 ? 230 + 300 * rnd() : -130 - 300 * rnd(),   // 年輪の芯の位置（板の幅方向, mm）
          dn: (cath ? 0.1 : 0.12) + 0.06 * rnd(), wb: 0.12 + 0.2 * rnd(),                  // 年輪の細かさ、ゆらぎ
          bt: 1 + (rnd() - 0.5) * vary, ct: ((cath ? 0.08 : 0.09) + (cath ? 0.04 : 0.07) * rnd()) * K, bh: (rnd() - 0.5) * 0.05,   // 板の明るさ、木目の濃さ、色味
          tilt: (rnd() - 0.5) * 0.007, ox: (rnd() * W) | 0, oy: (rnd() * H) | 0, kv: 0, kR: 0, xa: Math.ceil(p0 / pu - 0.5), xb: 0,
        };
        const d0 = cath ? 10 + 30 * rnd() : 0, tp = cath ? 0.05 + 0.1 * rnd() : 0, flip = rnd() < 0.5;   // 芯までの距離が長手で変わる → 山形
        const run = (rnd() - 0.5) * 0.04, sA = 3 + 7 * rnd(), sK = (1 + 2 * rnd()) / 1000 * 6.28, ph = rnd() * 6.28;   // 木目の流れ・ゆるい蛇行
        const knot = rnd() < KN, ku = len * (0.2 + 0.6 * rnd());
        B.kv = sw * (0.25 + 0.5 * rnd()); B.kR = knot ? 1 / ((5 + 5 * rnd()) ** 2) : 0;
        // 白太は板の片側の端、黒い筋は板の途中を長手に走る
        B.sw = rn2() < SAP ? sw * (0.12 + 0.3 * rn2()) : 0; B.sd = rn2() < 0.5; B.dw = rn2() < DK ? 1.5 + 4 * rn2() : 0; B.dv = sw * (0.2 + 0.6 * rn2());
        let xi = B.xa;
        for (; (xi + 0.5) * pu < p1; xi++) {
          const x = ((xi % W) + W) % W, a = (xi + 0.5) * pu - p0;
          let g = 0; if (a < w0) g = (w0 - a) * SL; if (len - a < w1) g = Math.max(g, (w1 - len + a) * SL);
          cg[x] = g; cD[x] = d0 + tp * (flip ? len - a : a); cO[x] = run * a + sA * Math.sin(sK * a + ph); ckx[x] = (a - ku) * 0.4;
        }
        B.xb = xi; boards.push(B);
      }
      const wl = s % PC === 0 ? wSh : wS, wh = (s + 1) % PC === 0 ? wSh : wS, gi = 1 / (wSh * SL);
      for (let y = Math.round(s * H / NS), y1 = Math.round((s + 1) * H / NS); y < y1; y++) {
        const dlo = (y + 0.5) * pv - s * sw, dhi = sw - dlo, row = y * W;
        let gy = 0; if (dlo < wl) gy = (wl - dlo) * SL; if (dhi < wh) gy = Math.max(gy, (wh - dhi) * SL);
        for (const B of boards) {
          const { dn, wb, bt, ct, bh, kR, sw: sp, dw } = B, edge = B.sd ? dlo : sw - dlo, dv = dlo - B.dv, cc = dlo - B.c0, ky = dlo - B.kv, tl = B.tilt * (dlo - sw / 2), jr = ((y + B.oy) % H) * W;
          let x = ((B.xa % W) + W) % W, jx = (x + B.ox) % W;
          for (let n = B.xb - B.xa; n > 0; n--) {
            const i = row + x, j = jr + jx, f = fig[j], fb = fib[j], c = cc - cO[x], D = cD[x];
            let rr = Math.sqrt(c * c + D * D) * dn + f * wb, core = 0;
            if (kR > 0) {                                           // 節：年輪が節をよけて流れ、芯が濃くなる
              const kx = ckx[x], q = (kx * kx + ky * ky) * kR;
              if (q < 9) { const e = Math.exp(-q); rr += 2.4 * e; core = e * e * e; }
            }
            rr -= Math.floor(rr);
            const late = rr < 0.78 ? rr * rr * 1.6437 : (1 - rr) * 4.5455;     // lateWood と同じ式（速さのため直書き）
            const g = cg[x] > gy ? cg[x] : gy, gn = g * gi, pore = fb < 0 ? -fb : 0;
            t[i] = bt * (1 - ct * late - 0.07 * pore + 0.02 * fb + 0.04 * f) * (1 - 0.42 * core) * (1 - 0.38 * gn);
            h[i] = 0.035 * late - 0.05 * pore + tl - g;
            r[i] = 0.41 - 0.05 * late + 0.1 * pore + 0.035 * f + 0.3 * gn + 0.12 * core;
            hue[i] = bh + 0.02 * late;
            if (sp) { const e = sat((sp + 14 * f + cO[x] * 0.5 - edge) * 0.35); t[i] *= 1 + SB * e; hue[i] -= 0.03 * e; }
            if (dw) { const e = 1 - Math.abs(dv + cO[x] + 16 * f) / (dw * (1 + 1.2 * f)); if (e > 0) t[i] *= 1 - 0.5 * Math.min(1, e * 1.6); }
            if (HAND) h[i] += 0.35 * f; r[i] += RO;
            if (++x === W) x = 0; if (++jx === W) jx = 0;
          }
        }
      }
    }
    S.gain = 3;
    normTone(S);
    return S;
  }, rgb(base));
}

/** 木目（ドア・造作の突板）。縦方向（v）に木目が流れる。幅 200mm の突板を3枚はいだ板 */
export function woodgrain(base = '#b89468') {
  return material('woodgrain', '', () => {
    const W = dim(384), H = dim(1536), S = layer(W, H, 0.6, 2.4), { h, t, r, pu, pv } = S, rnd = rng(67);
    const hue = S.hue = new Float32Array(W * H);
    const fig = fbm(W, H, 16, 3, 2, 0.5, 671), fib = fbm(W, H, Math.round(W / 2.5), 56, 1, 0.5, 672);
    const NL = 3, lw = 200, P = () => new Float32Array(NL);
    const c0 = P(), dn = P(), wb = P(), bt = P(), ct = P(), bh = P(), d0 = P(), sA = P(), sK = P(), ph = P(), D = P();
    const ox = new Int32Array(NL), oy = new Int32Array(NL);
    for (let l = 0; l < NL; l++) {
      c0[l] = l === 1 ? 60 + 80 * rnd() : -260 + 180 * rnd();       // 真ん中の1枚だけ山形の板目、両脇は柾目
      d0[l] = l === 1 ? 70 : 40 + 80 * rnd(); sA[l] = l === 1 ? 45 : 14; sK[l] = (1 + ((rnd() * 2) | 0)) * 6.2831853 / 2400; ph[l] = rnd() * 6.28;
      dn[l] = 0.085 + 0.035 * rnd(); wb[l] = 0.15 + 0.2 * rnd(); bt[l] = 1 + (rnd() - 0.5) * 0.07; ct[l] = 0.1 + 0.07 * rnd(); bh[l] = (rnd() - 0.5) * 0.03;
      ox[l] = (rnd() * W) | 0; oy[l] = (rnd() * H) | 0;
    }
    const cl = new Uint8Array(W), cc = new Float32Array(W), cj = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) * pu, l = Math.min(NL - 1, (u / lw) | 0), e = u - l * lw;
      cl[x] = l; cc[x] = e; cj[x] = sat(1 - Math.min(e, lw - e) / Math.max(1.2, pu));   // はぎ目のごく細い線
    }
    for (let y = 0; y < H; y++) {
      const a = (y + 0.5) * pv;
      for (let l = 0; l < NL; l++) D[l] = d0[l] + sA[l] * Math.sin(sK[l] * a + ph[l]);
      for (let x = 0, i = y * W; x < W; x++, i++) {
        const l = cl[x], j = ((y + oy[l]) % H) * W + (x + ox[l]) % W, n = fig[j], fb = fib[j], c = cc[x] - c0[l];
        const late = lateWood(Math.sqrt(c * c + D[l] * D[l]) * dn[l] + n * wb[l]), pore = fb < 0 ? -fb : 0;
        t[i] = bt[l] * (1 - ct[l] * late - 0.07 * pore + 0.02 * fb + 0.04 * n) * (1 - 0.1 * cj[x]);
        h[i] = 0.03 * late - 0.05 * pore - 0.05 * cj[x];
        r[i] = 0.46 - 0.05 * late + 0.1 * pore + 0.03 * n;
        hue[i] = bh[l] + 0.02 * late;
      }
    }
    S.gain = 4;
    normTone(S);
    return S;
  }, rgb(base), [], true);
}

/** タイル。tile は1枚の大きさ（m）。4枚×4枚ぶんを作る。目地は一段へこむ */
export function tiles(base = '#9d9c97', tile = 0.3, grout = '#6f6e6a') {
  return material('tiles', tile, () => {
    const W = dim(512), n = 4, S = layer(W, W, tile * n, tile * n), { h, t, r, pu } = S, rnd = rng(37);
    const cell = W / n, tm = tile * 1000, mask = new Float32Array(W * W); S.masks = [mask];
    const gh = Math.max(tile >= 0.2 ? 2.0 : 1.3, 1.3 * pu), bev = Math.max(tile >= 0.2 ? 2.5 : 1.6, 1.6 * pu), rad = bev * 1.2;
    const mot = fbm(W, W, 6, 6, 5, 0.6, 371), fine = fbm(W, W, W >> 2, W >> 2, 1, 0.5, 372);
    // 目地のふちからの距離（mm）。列ごとに先に求めておく
    const dd = new Float32Array(W);
    for (let x = 0; x < W; x++) { const l = ((x + 0.5) % cell) * pu; dd[x] = Math.min(l, tm - l) - gh; }
    const tt = [], tr = [], tx = [], ty = [], to = [];
    for (let k = 0; k < n * n; k++) { tt.push(1 + (rnd() - 0.5) * 0.05); tr.push((rnd() - 0.5) * 0.08); tx.push((rnd() - 0.5) * 0.006); ty.push((rnd() - 0.5) * 0.006); to.push(((rnd() * W) | 0) + ((rnd() * W) | 0) * W); }
    for (let y = 0, i = 0; y < W; y++) {
      const dy = dd[y], ky = (y / cell) | 0, ly = (y % cell - cell / 2) * pu;
      for (let x = 0; x < W; x++, i++) {
        const dx = dd[x], k = ky * n + ((x / cell) | 0);
        let d = dx < dy ? dx : dy;
        if (dx < rad && dy < rad && dx > 0 && dy > 0) d = rad - Math.hypot(rad - dx, rad - dy);   // 角を丸める
        const m = sat(0.5 - d / pu), j = (i + to[k]) % (W * W), mo = mot[j], fi = fine[i];
        const e = d < bev ? 1 - sat(d / bev) : 0;                   // ふちの丸み
        const face = -0.9 * e * e + tx[k] * (x % cell - cell / 2) * pu + ty[k] * ly + 0.02 * mo;
        mask[i] = m;
        h[i] = face + (-1.1 + 0.2 * fi - face) * m;
        t[i] = (tt[k] * (1 + 0.035 * mo + 0.012 * fi)) * (1 - m) + (1 + 0.1 * fi) * m - 0.06 * e * (1 - m);
        r[i] = (0.4 + tr[k] + 0.07 * mo) * (1 - m) + 0.93 * m;
      }
    }
    S.gain = 2;
    return S;
  }, rgb(base), [rgb(grout)], true);
}

/** むらだけの面（何にでも使える予備）。amount は明るさの振れ幅（0〜255）、grain は粒の大きさ、size は1枚の大きさ(m) */
export function plain(base, amount = 14, grain = 1, size = 1) {
  return material('plain', [amount, grain, size].join(), () => {
    const W = dim(512), S = layer(W, W, size, size), { h, t, r } = S;
    const f = Math.max(2, Math.round(W / (10 * Math.max(0.5, grain))));
    const low = fbm(W, W, 4, 4, 4, 0.55, 411 + amount), fine = fbm(W, W, f, f, 2, 0.6, 412 + grain);
    const k = amount / 255;
    for (let i = 0; i < h.length; i++) {
      t[i] = 1 + k * (0.55 * low[i] + 0.45 * fine[i]);
      h[i] = 0.25 * grain * fine[i] + 0.3 * low[i];
      r[i] = 0.88 + 0.05 * fine[i];
    }
    S.gain = 3;
    return S;
  }, rgb(base));
}

// ───────────────────────── 外壁・屋根 ─────────────────────────
/** 塗り壁（こて仕上げの外壁）。山をこてで押さえた平らな面と、残ったくぼみ */
export function stucco(base = '#e9e4d8') {
  return material('stucco', '', () => {
    const W = dim(1024), S = layer(W, W, 2.4, 2.4), { h, t, r } = S;
    const b = fbm(W, W, 22, 22, 4, 0.58, 813);
    const fine = fbm(W, W, W >> 2, W >> 2, 1, 0.5, 9), low = fbm(W, W, 5, 5, 3, 0.5, 812);
    for (let i = 0; i < h.length; i++) {
      const v = b[i], flat = v > 0.1 ? 0.1 + (v - 0.1) * 0.18 : v;   // 山のてっぺんは押さえられて平ら
      const pit = v < 0 ? -v : 0;
      h[i] = 1.5 * flat + 0.1 * fine[i];
      t[i] = 1 - 0.07 * pit + 0.012 * fine[i] + 0.015 * low[i];
      r[i] = 0.9 + 0.06 * pit - (v > 0.1 ? 0.05 : 0);
    }
    S.gain = 2;
    normTone(S);
    return S;
  }, rgb(base));
}

/** 窯業系サイディング（横張り。働き幅 455mm、縦の継ぎ目＝シーリングが 3030mm ごと）。石目調の細かい凹凸 */
export function sidingCeramic(base = '#e6e2da') {
  const b = rgb(base);
  return material('sidingCeramic', '', () => {
    const W = dim(1024), H = dim(512), S = layer(W, H, 3.03, 0.91), { h, t, r, pu, pv } = S, rnd = rng(53);
    const seal = new Float32Array(W * H); S.masks = [seal];
    const emb = fbm(W, H, 60, 18, 4, 0.6, 531), fine = fbm(W, H, W >> 2, H >> 2, 1, 0.5, 532), low = fbm(W, H, 4, 2, 3, 0.5, 533);
    // 横の合いじゃくり目地：幅 10mm ほどのへこみ。上の板の下端は面取り、下の板の上端はほぼ直角
    const gw = Math.max(9, 4 * pv), ch = Math.max(3, 1.4 * pv);
    const gp = profile(H, pv, (p) => { const q = p % 455; if (q < gw) return q < ch ? -(q / ch) : -1; if (q < gw + ch * 2) return -(1 - (q - gw) / (ch * 2)); return 0; });
    // 縦のシーリング：幅 10mm、少しへこむ
    const sh = Math.max(5, 1.5 * pu);
    const sp = profile(W, pu, (p) => (Math.min(p, 3030 - p) < sh ? 1 : 0));
    const bt = [1 + (rnd() - 0.5) * 0.02, 1 + (rnd() - 0.5) * 0.02];
    for (let y = 0, i = 0; y < H; y++) {
      const g = -gp[y], tb = bt[Math.min(1, ((y + 0.5) * pv / 455) | 0)];
      for (let x = 0; x < W; x++, i++) {
        const s = sp[x], v = emb[i], flat = v > 0.15 ? 0.15 + (v - 0.15) * 0.25 : v, pit = v < 0 ? -v : 0;
        const face = (0.9 * flat + 0.08 * fine[i]) * (1 - g) - 4.0 * g;
        seal[i] = s;
        h[i] = face * (1 - s) + (-1.8 - 2.2 * g) * s;
        t[i] = (tb * (1 - 0.06 * pit + 0.012 * fine[i] + 0.012 * low[i])) * (1 - s) * (1 - 0.3 * g) + s * (1 - 0.3 * g);
        r[i] = (0.84 + 0.08 * pit) * (1 - s) + 0.6 * s;
      }
    }
    S.gain = 1.5;
    return S;
  }, b, [mixRgb(b, [150, 150, 146], 0.3)], true);
}

/** 金属サイディング（ガルバリウム・縦張り。働き幅 約380mm、細いリブ入り） */
export function sidingMetal(base = '#3c4148') {
  return material('sidingMetal', '', () => {
    const W = dim(256), H = dim(256), S = layer(W, H, 0.38, 1), { h, t, r, pu } = S;
    const m = S.m = new Float32Array(W * H);
    const jw = Math.max(6, 2.2 * pu), ch = Math.max(2.5, 1.5 * pu), rw = Math.max(5, 2.6 * pu);
    // 断面：両端がはぜの目地（深い溝）、途中に細い山形のリブ3本
    const hp = profile(W, pu, (p) => {
      const d = Math.min(p, 380 - p);
      let z = d < jw ? -5 : d < jw + ch ? -5 * (1 - (d - jw) / ch) : 0;
      for (const c of [95, 190, 285]) { const e = Math.abs(p - c); if (e < rw) z += 1.5 * (1 - e / rw); }
      return z;
    });
    const mot = fbm(W, H, 12, 3, 3, 0.55, 591), low = fbm(W, H, 2, 2, 2, 0.5, 592);
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const z = hp[x], g = z < 0 ? -z / 5 : 0;
      h[i] = z + 0.03 * low[i];
      t[i] = (1 + 0.02 * mot[i]) * (1 - 0.35 * g);
      r[i] = 0.4 + 0.05 * mot[i] + 0.2 * g;
      m[i] = 0.25;
    }
    S.gain = 1.5;
    return S;
  }, rgb(base));
}

/** 屋根（ガルバリウムの立平葺き）。はぜ（立ち上がり）が約 0.4m おき。axis='u' なら u 方向に並び、筋は v に沿って流れる */
export function roofing(base = '#55595f', axis = 'u') {
  const sw = axis === 'v';
  return material('roofing', axis, () => {
    const W = dim(512), S = layer(W, W, 1.6, 1.6), { h, t, r, pu } = S;
    const m = S.m = new Float32Array(W * W);
    const top = Math.max(5, 1.3 * pu), foot = top + Math.max(4, 1.3 * pu);
    const hp = profile(W, pu, (p) => { const e = Math.abs((p % 400) - 200); return 6 * sat((foot - e) / (foot - top)); });
    const tp = profile(W, pu, (p) => { const e = Math.abs((p % 400) - 200); return e > foot && e < foot + 14 ? 1 - (e - foot) / 14 : 0; });
    const st = fbm(W, W, sw ? 4 : 40, sw ? 40 : 4, 3, 0.55, 971), low = fbm(W, W, 3, 3, 3, 0.5, 972);
    for (let y = 0, i = 0; y < W; y++) for (let x = 0; x < W; x++, i++) {
      const a = sw ? y : x, z = hp[a];
      h[i] = z + 0.35 * low[i];                                     // 板のわずかな波打ち
      t[i] = (1 + 0.025 * st[i] + 0.015 * low[i]) * (1 - 0.14 * tp[a]);
      r[i] = 0.44 + 0.05 * st[i] + 0.03 * low[i];
      m[i] = 0.45;
    }
    S.gain = 2;
    return S;
  }, rgb(base));
}

/**
 * KMEW の外壁材（15mm・455×3,030mm の板）。pat: stable=小割りタイル、orden=縦の細い石、bastia=大小の石、wood=板張り、cement=平らなセメント、plaster=リシン調。
 * 寸法は公式の見本から読み取った目安。1枚の画像は 3.03×0.91m（板2段ぶん）
 */
export function sidingKmew(base, pat) {
  return material('kmew', pat, () => {
    const flat = pat === 'cement' || pat === 'plaster', W = dim(2048), H = dim(flat ? 768 : 640), S = layer(W, H, 3.03, 0.91), { h, t, r, pu, pv } = S, rnd = rng(610 + pat.length * 7 + pat.charCodeAt(0));
    const fine = fbm(W, H, W >> 2, H >> 2, 1, 0.5, 601), low = fbm(W, H, 5, 2, 3, 0.5, 602);
    const put = (i, z, tone, ro) => { h[i] = z; t[i] = tone; r[i] = ro; };
    /** 1段ぶん（y0〜y1 mm）を、縦の目地 xs（mm）で割った石で埋める。g: 目地の半幅、dep: 目地の深さ、face(i, 石の番号): [高さ, 明るさ] */
    let id = 0;
    const row = (y0, y1, xs, g, dep, vary, face) => {
      const n = xs.length, tone = xs.map(() => 1 + (rnd() - 0.5) * vary), up = xs.map(() => (rnd() - 0.5) * dep * 0.35), idc = id; id += n;
      const kOf = new Int16Array(W), dx = new Float32Array(W);
      for (let x = 0; x < W; x++) {
        const p = (x + 0.5) * pu; let k = n - 1; while (k >= 0 && xs[k] > p) k--; if (k < 0) k = n - 1;
        const a = xs[k], b = k + 1 < n ? xs[k + 1] : xs[0] + 3030, q = p < a ? p + 3030 : p; kOf[x] = k; dx[x] = Math.min(q - a, b - q);
      }
      for (let y = Math.max(0, Math.floor(y0 / pv)); y < Math.min(H, Math.ceil(y1 / pv)); y++) {
        const p = (y + 0.5) * pv; if (p < y0 || p >= y1) continue;
        const dy = Math.min(p - y0, y1 - p);
        for (let x = 0, i = y * W; x < W; x++, i++) {
          const k = kOf[x], d = Math.min(n > 1 ? dx[x] : 1e9, dy), m = sat(0.5 - (d - g) / Math.max(pu, pv, 1.2)), bev = sat((d - g) / 4), f = face(i, idc + k);
          put(i, (f[0] + up[k] - (1 - bev) * (1 - bev) * 0.8) * (1 - m) - dep * m, tone[k] * f[1] * (0.93 + 0.07 * bev) * (1 - m) + 0.6 * m, 0.86 + 0.08 * m);
        }
      }
    };
    const span = (lo, hi, off) => { const xs = []; let x = off; for (;;) { const w = lo + (hi - lo) * rnd(); if (x + w > 3030 + off - lo * 0.6) break; xs.push(x); x += w; } xs.push(x); return xs.map((v) => v % 3030).sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > lo * 0.5); };
    if (pat === 'stable') {
      const pit = fbm(W, H, 150, 60, 2, 0.6, 611), rh = 455 / 15, xs = Array.from({ length: 20 }, (_, i) => i * 151.5 + 75);
      for (let k = 0; k < 30; k++) row(k * rh, (k + 1) * rh, xs, 2.4, 3.2, 0.1, (i) => { const v = pit[i], q = v < -0.45 ? -0.45 - v : 0; return [0.5 * v - 2.2 * q, 1 - 0.55 * q + 0.03 * fine[i]]; });
    } else if (pat === 'orden') {
      const rock = fbm(W, H, 46, 16, 4, 0.62, 621), rh = 455 / 4;
      for (let k = 0; k < 8; k++) row(k * rh, (k + 1) * rh, span(15, 34, 30 * rnd()), 1.5, 3.4, 0.14, (i) => { const v = rock[i]; return [1.5 * v, 1 + 0.07 * v + 0.04 * fine[i]]; });
    } else if (pat === 'bastia') {
      const pit = fbm(W, H, 110, 34, 3, 0.62, 631), sh = fbm(W, H, 26, 8, 3, 0.5, 632);
      const f = (i) => { const v = pit[i], q = v < -0.4 ? -0.4 - v : 0; return [0.5 * v - 3 * q, 1 - 0.9 * q + 0.05 * sh[i] + 0.03 * fine[i]]; };
      for (const y0 of [0, 227.5, 455, 682.5]) { row(y0, y0 + 166.9, span(190, 310, 200 * rnd()), 1.4, 2.6, 0.08, f); row(y0 + 166.9, y0 + 197.2, span(150, 260, 150 * rnd()), 1.4, 2.6, 0.16, f); row(y0 + 197.2, y0 + 227.5, span(150, 260, 150 * rnd()), 1.4, 2.6, 0.16, f); }
    } else if (pat === 'wood') {
      const fig = fbm(W, H, 5, 40, 2, 0.5, 641), fib = fbm(W, H, 90, Math.round(H / 2.5), 1, 0.5, 642), rh = 455 / 4, at = [];
      const face = (i, k) => {
        const q = at[k] || (at[k] = [rnd() * 400, 0.05 + 0.04 * rnd(), (rnd() * W) | 0]), y = (i / W) | 0, x = i - y * W, j = y * W + (x + q[2]) % W, c = (y * pv) % rh - rh * 0.5 + 0.12 * (q[0] - 200);
        const la = lateWood(Math.sqrt(c * c + 900 + 60 * Math.sin((x + q[2]) / W * 6.2831853 * 3) * 12) * (q[1] + 0.06) + fig[j] * 0.55), p = fib[j] < -0.2 ? -0.2 - fib[j] : 0;
        return [-0.9 * la - 0.7 * p, 1 - 0.2 * la - 0.22 * p + 0.05 * fig[j]];
      };
      for (let k = 0; k < 8; k++) { const o = rnd() * 1515; row(k * rh, (k + 1) * rh, [o, o + 1515 + (rnd() - 0.5) * 300].map((v) => v % 3030).sort((a, b) => a - b), 1.6, 3.4, 0.1, face); }
    } else {
      const pl = pat === 'plaster', gr = pl ? fbm(W, H, 330, 104, 2, 0.6, 651) : fbm(W, H, 70, 22, 4, 0.55, 652), cl = fbm(W, H, 9, 4, 4, 0.55, 653);
      for (let i = 0; i < h.length; i++) { const v = gr[i]; if (pl) put(i, 1.3 * v + 0.2 * cl[i], 1 + 0.05 * v + 0.015 * cl[i], 0.92); else put(i, 0.12 * v + 0.2 * cl[i], 1 + 0.02 * v + 0.03 * cl[i] + 0.01 * fine[i], 0.86); }
      if (!pl) for (let k = 0; k < 170; k++) { const a = Math.max(0.8, (1.5 + 4 * rnd() * rnd()) / pu); blob(S, rnd() * W, rnd() * H, a * (1 + rnd()), Math.max(0.8, a * pu / pv * 0.7), (rnd() - 0.5) * 0.5, (i, q) => { h[i] -= 1.6 * (1 - q); t[i] *= 0.62 + 0.38 * q; }); }
      // 板どうしの継ぎ目：横は 455mm ごと、縦は 3,030mm ごと（段で半分ずらす）
      for (let y = 0, i = 0; y < H; y++) { const p = (y + 0.5) * pv, dy = Math.min(p % 455, 455 - p % 455), o = p < 455 ? 0 : 1515; for (let x = 0; x < W; x++, i++) { const u = Math.abs((x + 0.5) * pu - o), d = Math.min(dy, u, 3030 - u), m = sat(0.5 - (d - 1.8) / Math.max(pu, pv, 1.2)); if (m > 0) { h[i] = h[i] * (1 - m) - 2.6 * m; t[i] *= 1 - 0.38 * m; } } }
    }
    for (let i = 0; i < h.length; i++) t[i] *= 1 + 0.012 * low[i];
    S.gain = 1.5;
    normTone(S);
    return S;
  }, rgb(base));
}

/** 屋根のスレート（コロニアルクァッド。見える大きさ 910×182mm、段ごとに半分ずらす）。v は軒から棟へ上る向き */
export function slate(base) {
  return material('slate', '', () => {
    const W = dim(1024), S = layer(W, W, 1.82, 1.456), { h, t, r, pu, pv } = S, rnd = rng(701);
    const gr = fbm(W, W, 170, 26, 3, 0.55, 702), low = fbm(W, W, 4, 4, 3, 0.5, 703), fine = fbm(W, W, W >> 2, W >> 2, 1, 0.5, 704);
    const tn = Array.from({ length: 16 }, () => 1 + (rnd() - 0.5) * 0.09), dz = Array.from({ length: 16 }, () => (rnd() - 0.5) * 7), tl = Array.from({ length: 16 }, () => (rnd() - 0.5) * 6);
    for (let y = 0, i = 0; y < W; y++) for (let x = 0; x < W; x++, i++) {
      const p = (y + 0.5) * pv, u = (x + 0.5) * pu; let c = Math.floor(p / 182), k = 0, e = 0;
      // 下の端の線は、板ごとに少しだけ上下・傾きがある
      const cell = (c) => { const q = (u + (c & 1 ? 455 : 0)) % 1820; k = (c & 7) * 2 + (q >= 910 ? 1 : 0); e = q % 910; return dz[k] + tl[k] * (e / 910 - 0.5); };
      let o = cell(c), v = p - c * 182 - o; if (v < 0) { c = (c + 7) & 7; o = cell(c); v = p - (Math.floor(p / 182) - 1) * 182 - o; }
      const gap = sat(1.6 - Math.min(e, 910 - e) / Math.max(pu, 1.2)), sh = sat(1 - v / Math.max(5, 2 * pv));
      h[i] = 5.2 * (1 - v / 190) + 0.45 * gr[i] - 2.5 * gap - 3 * sh;
      t[i] = tn[k] * (1 + 0.06 * gr[i] + 0.02 * low[i] + 0.03 * fine[i]) * (1 - 0.35 * gap) * (1 - 0.5 * sh);
      r[i] = 0.72 + 0.06 * gr[i];
    }
    S.gain = 1;
    normTone(S);
    return S;
  }, rgb(base));
}

// ───────────────────────── 地面 ─────────────────────────
/** アスファルト舗装。黒い下地に明るい砕石の粒、広いむら */
export function asphalt(base = '#55585c') {
  return material('asphalt', '', () => {
    const W = dim(1024), S = layer(W, W, 4, 4), { h, t, r, pu } = S, rnd = rng(131);
    const low = fbm(W, W, 3, 3, 5, 0.55, 7), fine = fbm(W, W, W >> 2, W >> 2, 1, 0.5, 9), mid = fbm(W, W, 48, 48, 2, 0.5, 8);
    for (let i = 0; i < h.length; i++) {
      h[i] = -0.7 + 0.35 * fine[i] + 0.25 * mid[i];
      t[i] = 0.78 + 0.06 * fine[i] + 0.03 * low[i] + 0.03 * mid[i];
      r[i] = 0.93 - 0.04 * low[i];
    }
    // 砕石：転圧で頭が平らにそろっている
    for (let k = 0; k < 85000; k++) {
      const u = rnd(), rm = 2 + 5.5 * u * u * u, rx = Math.max(0.85, rm / pu), ry = rx * (0.6 + 0.4 * rnd());
      const cx = rnd() * W, cy = rnd() * W, lw = low[((cy | 0) % W) * W + ((cx | 0) % W)];
      const br = rnd(), tone = (0.86 + 0.22 * br + (br > 0.93 ? 0.35 : 0)) * (1 + 0.03 * lw), top = 0.1 * rnd();
      blob(S, cx, cy, rx, ry, rnd() * 3.14, (i, q) => { const z = top - 0.25 * q * q; if (z > h[i]) { h[i] = z; t[i] = tone; r[i] = 0.8; } });
    }
    S.gain = 2;
    normTone(S);
    return S;
  }, rgb(base));
}

/** 土間コンクリート（金ごて押さえ）。雲のようなしみ、こての跡、ごく小さな気泡の穴 */
export function concrete(base = '#b9b6ad') {
  return material('concrete', '', () => {
    const W = dim(1024), S = layer(W, W, 4, 4), { h, t, r, pu } = S, rnd = rng(151);
    const wx = fbm(W, W, 5, 5, 3, 0.5, 811), wy = fbm(W, W, 5, 5, 3, 0.5, 812);
    const cloud = warp(fbm(W, W, 6, 6, 5, 0.62, 1513), W, W, wx, wy, W * 0.035);
    const fine = fbm(W, W, W >> 2, W >> 2, 1, 0.5, 9), sweep = fbm(W, W, 10, 48, 2, 0.5, 1515);
    for (let i = 0; i < h.length; i++) {
      const c = cloud[i], sw = sweep[(i + (wx[i] * 30 | 0) * W + W * W) % (W * W)];   // こての跡はゆるく曲がる
      h[i] = 0.5 * wy[i] + 0.1 * sw + 0.06 * fine[i];
      t[i] = 1 + 0.045 * c + 0.02 * sw + 0.012 * fine[i] - 0.03 * smooth(0.5, 1.1, c);
      r[i] = 0.68 + 0.1 * c + 0.04 * fine[i];
    }
    for (let k = 0; k < 900; k++) {                                 // 気泡の穴
      const rp = Math.max(0.9, (1.5 + 3 * rnd() * rnd()) / pu);
      blob(S, rnd() * W, rnd() * W, rp, rp * (0.7 + 0.3 * rnd()), rnd() * 3.14, (i, q) => { h[i] -= 0.8 * (1 - q); t[i] *= 0.8 + 0.2 * q; r[i] = 0.9; });
    }
    S.gain = 4;
    normTone(S);
    return S;
  }, rgb(base));
}

/** 砂利まじりの締まった地面（敷地の外まわり）。土の下地に大小の石 */
export function gravel(base = '#8d8d89') {
  return material('gravel', '', () => {
    const W = dim(1024), S = layer(W, W, 4, 4), { h, t, r, pu } = S, rnd = rng(97);
    const hue = S.hue = new Float32Array(W * W);
    const low = fbm(W, W, 3, 3, 5, 0.55, 7), fine = fbm(W, W, W >> 2, W >> 2, 1, 0.5, 9), mid = fbm(W, W, 48, 48, 2, 0.5, 8);
    for (let i = 0; i < h.length; i++) {
      h[i] = 0.6 * fine[i] + 0.8 * mid[i];
      t[i] = 0.8 + 0.07 * fine[i] + 0.05 * mid[i] + 0.03 * low[i];
      r[i] = 0.96; hue[i] = 0.035;
    }
    for (let k = 0; k < 52000; k++) {
      const u = rnd(), rm = 4.5 + 15 * u * u * u, rx = Math.max(0.9, rm / pu), ry = rx * (0.55 + 0.45 * rnd());
      const cx = rnd() * W, cy = rnd() * W, lw = low[((cy | 0) % W) * W + ((cx | 0) % W)];
      if (rm > 8 && rnd() < 0.5 - 0.6 * mid[((cy | 0) % W) * W + ((cx | 0) % W)]) continue;   // 大きい石は場所によってまばら
      const top = rm * (0.12 + 0.16 * rnd()), tone = (0.84 + 0.34 * rnd()) * (1 + 0.03 * lw), hu = (rnd() - 0.4) * 0.07, ro = 0.82 + 0.14 * rnd();
      blob(S, cx, cy, rx, ry, rnd() * 3.14, (i, q) => {
        const z = top * Math.pow(1 - q, 0.6) - 0.3;
        if (z > h[i]) { h[i] = z; t[i] = tone * (0.86 + 0.14 * (1 - q)); r[i] = ro; hue[i] = hu; }
      });
    }
    S.gain = 1;
    normTone(S);
    return S;
  }, rgb(base));
}

// ───────────────────────── 近所の建物 ─────────────────────────
/**
 * 近所の建物の外壁。1枚 = 幅 3.6m × 高さ 2.9m（1階ぶん）に引き違い窓が2つ。
 * ガラスはつやつや（粗さ 0.08）で空を映す。カーテンの有無と壁の仕上げは色ごとに3通り
 */
export function facade(base, win = '#3b4a57') {
  const key = String(base); let hs = 0;
  for (let i = 0; i < key.length; i++) hs = (hs * 31 + key.charCodeAt(i)) >>> 0;
  const variant = hs % 3, b = rgb(base), wc = rgb(win);
  return material('facade', variant, () => {
    const W = dim(512), S = layer(W, W, 3.6, 2.9), { h, t, r, pu, pv } = S, n = W * W;
    const m = S.m = new Float32Array(n), mF = new Float32Array(n), mG = new Float32Array(n), mC = new Float32Array(n);
    S.masks = [mF, mG, mC];
    const px = (pu + pv) / 2;
    const emb = fbm(W, W, 48, 40, 3, 0.6, 791), low = fbm(W, W, 3, 3, 3, 0.5, 792), streak = fbm(W, W, 72, 2, 2, 0.6, 793);
    const boards = variant === 1;                                   // 1 は横張りサイディング、ほかは塗り壁
    const bp = profile(W, pv, (p) => { const q = p % (2900 / 6); return q < Math.max(12, 2.2 * pv) ? 1 : 0; });
    const CUR = [[1, 0, 0, 1], [0, 1, 0, 0], [0, 0, 1, 1]][variant];  // カーテンを閉めている窓（左右2枚×2窓）
    const cv = 1470, ay = 550, ax = 530, fw = 48, mw = 22;          // 窓の中心高さ、半分の高さ・幅、枠・召し合わせの幅(mm)
    for (let y = 0, i = 0; y < W; y++) {
      const v = (y + 0.5) * pv, g = boards ? bp[y] : 0;
      for (let x = 0; x < W; x++, i++) {
        const u = (x + 0.5) * pu, k = u < 1800 ? 0 : 1, cu = k ? 2700 : 900, du = u - cu, dv = v - cv, adu = Math.abs(du);
        const dOut = Math.max(adu - ax, Math.abs(dv) - ay);          // 窓枠の外形までの距離（中は負）
        const inside = sat(0.5 - dOut / px);
        const glass = sat(0.5 - (dOut + fw) / px) * sat((adu - mw) / px + 0.5);
        // 窓台（下枠の水切り）
        const sill = sat(0.5 - Math.max(adu - ax - 35, Math.abs(dv + ay + 22) - 22) / px) * (1 - inside);
        const frame = Math.max(inside - glass, sill);
        // 窓の下の雨だれ汚れ
        const below = -dv - ay - 44, dirt = below > 0 && adu < ax + 90 ? Math.exp(-below / 380) * sat(below / 30) * sat(0.15 + 0.9 * streak[i]) * (0.35 + 0.65 * sat((adu - ax + 140) / 140)) * sat((ax + 90 - adu) / 80) : 0;
        const e = emb[i], wallH = boards ? (0.5 * e) * (1 - g) - 5 * g : 1.6 * (e > 0.1 ? 0.1 + (e - 0.1) * 0.2 : e);
        const wall = 1 - inside - sill > 0 ? 1 - inside - sill : 0;
        const pane = k * 2 + (du > 0 ? 1 : 0), cur = CUR[pane] * glass;
        mF[i] = frame; mG[i] = glass - cur; mC[i] = cur;
        h[i] = wallH * wall + 7 * frame + sill * 4 - 7 * glass + glass * (du * (pane % 2 ? 0.004 : -0.003) + dv * (pane - 1.5) * 0.002);
        t[i] = wall * (1 + 0.02 * e + 0.015 * low[i] - 0.16 * dirt - (boards ? 0.22 * g : 0)) + frame + (glass - cur)
          + cur * (1 + 0.07 * Math.sin(u / 62 * 6.2831853 + 2 * low[i]));   // カーテンのひだ
        r[i] = wall * (0.88 + 0.06 * dirt) + frame * 0.42 + glass * 0.08;
        m[i] = frame * 0.55 + (glass - cur) * 0.8;
      }
    }
    S.gain = 1;
    return S;
  }, b, [[196, 198, 198], mixRgb(wc, [205, 222, 235], 0.45), [176, 172, 160]], true);
}

// ───────────────────────── 空（予備） ─────────────────────────
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
/** 空（上が濃い青、地平線が白っぽい）。球の内側に貼る */
export function sky(top = '#5d9fe0', horizon = '#dcecf7', low = '#cfd6d8', ground = '#8d9590') {
  const [c, g] = canvas(16, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top); grad.addColorStop(0.5, horizon); grad.addColorStop(0.52, low); grad.addColorStop(1, ground);
  g.fillStyle = grad; g.fillRect(0, 0, 16, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
