// 電気をつけないときの室内の明るさ。窓から入る空の光・隣家の壁の照り返し・差し込んだ日ざしが、壁や床で何度か跳ね返った後の量を計算する。
// 家を 12.5cm の升目に分けて光の道をたどる。単位はルクス。家具と階段は数えない（目安の精度）
import * as THREE from '../vendor/three.module.min.js';

const S = 0.125, H = S / 2;
const ALB = [0.65, 0.3, 0.75];          // 光を返す割合：壁・床・天井
const GLASS = 0.63, FACADE = 0.4, GROUND = 0.15;   // 窓ガラス（複層・汚れ込み）、隣家の外壁、地面

/* ---------- 表示：室内の面の明るさを、計算した量に置き換える ---------- */
export const dayU = {
  uDay: { value: null }, uDayMix: { value: 0 }, uDayBase: { value: 1.9 }, uDayRef: { value: 700 }, uLampTint: { value: new THREE.Vector3(1, 1, 1) },
  uDayO: { value: new THREE.Vector3() }, uDayS: { value: new THREE.Vector3(1, 1, 1) },
};
export function installDay() {
  THREE.MeshStandardMaterial.prototype.onBeforeCompile = function (sh) {
    Object.assign(sh.uniforms, dayU);
    sh.vertexShader = 'varying vec3 vDayP;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
  vec4 dayP = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    dayP = instanceMatrix * dayP;
  #endif
  vDayP = (modelMatrix * dayP).xyz;`);
    sh.fragmentShader = `varying vec3 vDayP;\nuniform highp sampler3D uDay;\nuniform float uDayMix, uDayBase, uDayRef;\nuniform vec3 uDayO, uDayS, uLampTint;
// 壁の中の升（x が負）を除いて、まわり 8 升をなめらかに混ぜる
vec4 dayAt(vec3 q) {
  ivec3 n = textureSize(uDay, 0); vec3 p = q * vec3(n) - 0.5, b = floor(p), f = p - b;
  vec4 a = vec4(0.0), s = vec4(0.0); float w = 0.0;
  for (int i = 0; i < 8; i++) {
    ivec3 o = ivec3(i & 1, (i >> 1) & 1, i >> 2);
    vec3 g = mix(1.0 - f, f, vec3(o)); float k = g.x * g.y * g.z;
    vec4 t = texelFetch(uDay, clamp(ivec3(b) + o, ivec3(0), n - 1), 0);
    if (t.x < 0.0) s += k * vec4(-t.x, t.yzw); else { a += k * t; w += k; }
  }
  return w > 0.02 ? a / w : a + s;
}\n` + sh.fragmentShader.replace('#include <aomap_fragment>', `
  {
    vec3 dn = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
    vec3 dq = (vDayP + dn * 0.1 - uDayO) / uDayS;
    float dayIn = uDayMix * step(0.0, min(dq.x, min(dq.y, dq.z))) * step(max(dq.x, max(dq.y, dq.z)), 1.0);
    if (dayIn > 0.0) {
      vec4 d = dayAt(dq);
      float lx = max(3.1416 * (d.x + 2.0 * dot(d.yzw, dn)), 0.6 * d.x);
      float f = clamp(pow(lx / uDayRef, 0.45), 0.02, 1.25);   // 目の慣れに合わせて、暗い側を持ち上げて見せる
      reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, BRDF_Lambert(material.diffuseColor) * uDayBase * f * uLampTint, dayIn);
      reflectedLight.indirectSpecular *= mix(1.0, f, dayIn);
    }
    // 向きによる明るさの差（屋外と、電気をつけた室内）
    reflectedLight.directDiffuse += (1.0 - dayIn) * BRDF_Lambert(material.diffuseColor) * (vec3(0.22, 0.203, 0.18) * max(dot(dn, vec3(-0.504, 0.458, -0.733)), 0.0) + vec3(0.081, 0.087, 0.1) * max(dot(dn, vec3(0.811, 0.324, 0.486)), 0.0));
  }
  #include <aomap_fragment>`);
  };
}

/* ---------- 計算 ---------- */
/**
 * geo: { W, D, top（計算する高さ）, out（外から見た屋根の高さ）, E, slabs, walls:[{ dir, at, a, b, y0, y1, ext, sgn, holes:[{ a, b, y0, y1, glass }] }] }
 * out: { buildings, shaded(x,y,z,dx,dz,tan) }
 */
export function createDay(geo, out) {
  const nx = Math.round(geo.W / S) + 1, nz = Math.ceil(geo.D / S) + 1, ny = Math.ceil((geo.top + 0.06) / S), N = nx * ny * nz;
  const at = (i, j, k) => i + nx * (j + ny * k);
  const sol = new Uint8Array(N), tr = new Float32Array(N).fill(1);
  const cx = (i) => i * S, cy = (j) => j * S + H;      // 升目の中心。x・z は壁の中心線に合わせる
  const glass = [], fa = geo.floorAlb || [ALB[1], ALB[1], ALB[1]];   // 床は階ごと（選んだ床材の明るさ）
  const FA = Float32Array.from({ length: ny }, (_, j) => fa[geo.FL ? geo.FL.reduce((n, f, l) => (cy(j) > f - 0.1 ? l : n), 0) : 0]);
  const range = (c, n, lo, hi) => { const r = []; for (let i = 0; i < n; i++) if (c(i) >= lo && c(i) <= hi) r.push(i); if (!r.length) { let b = 0; for (let i = 1; i < n; i++) if (Math.abs(c(i) - (lo + hi) / 2) < Math.abs(c(b) - (lo + hi) / 2)) b = i; r.push(b); } return r; };
  for (const s of geo.slabs) for (const i of range(cx, nx, s.x0, s.x1)) for (const j of range(cy, ny, s.y0, s.y1)) for (const k of range(cx, nz, s.z0, s.z1)) sol[at(i, j, k)] = 1;
  const cell = (w, l, j, s) => (w.dir === 'v' ? at(l, j, s) : at(s, j, l));
  for (const w of geo.walls) {
    w.lay = range(cx, w.dir === 'v' ? nx : nz, w.at - geo.E, w.at + geo.E);
    for (const l of w.lay) for (const s of range(cx, w.dir === 'v' ? nz : nx, w.a - geo.E, w.b + geo.E)) for (const j of range(cy, ny, w.y0, w.y1)) sol[cell(w, l, j, s)] = 1;
  }
  const cover = (c, lo, hi) => Math.max(0, Math.min(c + H, hi) - Math.max(c - H, lo)) / S;
  for (const w of geo.walls) for (const h of w.holes) {
    const ns = w.dir === 'v' ? nz : nx, f = h.glass ? 0.045 : 0;   // 枠のぶんは光を通さない
    for (let s = 0; s < ns; s++) for (let j = 0; j < ny; j++) {
      const c = cover(cx(s), h.a + f, h.b - f) * cover(cy(j), h.y0 + f, h.y1 - f); if (c < 0.02) continue;
      w.lay.forEach((l, q) => { const v = cell(w, l, j, s); sol[v] = 0; tr[v] = h.glass ? (q ? 0.999 : c * GLASS) : 1; });
      if (h.glass && w.ext) glass.push({ w, s, j, t: c * GLASS });
    }
  }
  // 窓を 25cm 角ほどの面にまとめる
  const pm = new Map();
  for (const g of glass) {
    const key = [geo.walls.indexOf(g.w), g.s >> 1, g.j >> 1].join(), p = pm.get(key) || { w: g.w, t: 0, s: 0, y: 0 };
    p.t += g.t; p.s += g.t * cx(g.s); p.y += g.t * cy(g.j); pm.set(key, p);
  }
  const panes = [...pm.values()].map((p) => { const v = p.w.dir === 'v', s = p.s / p.t; return { x: v ? p.w.at : s, z: v ? s : p.w.at, y: p.y / p.t, a: p.t * S * S, nx: v ? p.w.sgn : 0, nz: v ? 0 : p.w.sgn }; });

  /** 光の道を1本たどる。R に結果を入れる。kind: 1=面に当たった 2=窓に当たった 3=外へ出た 0=届いた */
  const R = { kind: 0, prev: 0, axis: 0, x: 0, y: 0, z: 0, t: 0 };
  function trace(px, py, pz, dx, dy, dz, max, thruGlass) {
    let i = Math.round(px / S), j = Math.floor(py / S), k = Math.round(pz / S), t = 0, ax = 0, v = at(i, j, k), prev = v;
    const si = dx > 0 ? 1 : -1, sj = dy > 0 ? 1 : -1, sk = dz > 0 ? 1 : -1;
    const ix = dx ? S / Math.abs(dx) : 1e9, iy = dy ? S / Math.abs(dy) : 1e9, iz = dz ? S / Math.abs(dz) : 1e9;
    let tx = dx ? (cx(i) + si * H - px) / dx : 1e9, ty = dy ? (cy(j) + sj * H - py) / dy : 1e9, tz = dz ? (cx(k) + sk * H - pz) / dz : 1e9;
    for (;;) {
      if (tx < ty && tx < tz) { t = tx; tx += ix; i += si; ax = 0; } else if (ty < tz) { t = ty; ty += iy; j += sj; ax = 1; } else { t = tz; tz += iz; k += sk; ax = 2; }
      if (t >= max) { R.kind = 0; R.prev = v; return; }
      if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) { R.kind = 3; break; }
      prev = v; v = at(i, j, k);
      if (sol[v]) { R.kind = 1; break; }
      if (!thruGlass && tr[v] < 1) { R.kind = 2; break; }
    }
    R.prev = prev; R.axis = ax; R.t = t; R.x = px + dx * t; R.y = py + dy * t; R.z = pz + dz * t;
  }

  // 外の景色。0=空、1=地面、2〜=隣家の壁の一部
  const near = out.buildings.map((b, i) => ({ b, i })).filter(({ b }) => b.bb[0] < 45 && b.bb[1] > -45 && b.bb[2] < 55 && b.bb[3] > -45);
  const fac = [], fkey = new Map();
  function outside(x, y, z, dx, dy, dz) {
    const hl = Math.hypot(dx, dz) || 1e-6, ux = dx / hl, uz = dz / hl, tan = dy / hl;
    let best = 1e9, hit = null;
    for (const { b, i: bi } of near) {
      // 建物を囲む箱に当たらなければ、辺ごとの計算を省く
      const qx = 1 / (ux || 1e-9), qz = 1 / (uz || 1e-9), a0 = (b.bb[0] - x) * qx, a1 = (b.bb[1] - x) * qx, c0 = (b.bb[2] - z) * qz, c1 = (b.bb[3] - z) * qz;
      const t0 = Math.max(Math.min(a0, a1), Math.min(c0, c1)), t1 = Math.min(Math.max(a0, a1), Math.max(c0, c1));
      if (t1 < Math.max(0, t0) || t0 > best || (tan > 0 && y + tan * Math.max(0, t0) > b.h)) continue;
      for (let i = 0, n = b.poly.length; i < n; i++) {
        const [ax, az] = b.poly[i], [bx, bz] = b.poly[(i + 1) % n], ex = bx - ax, ez = bz - az, det = ux * ez - uz * ex; if (Math.abs(det) < 1e-9) continue;
        const t = ((ax - x) * ez - (az - z) * ex) / det, u = ((ax - x) * uz - (az - z) * ux) / det, h = y + t * tan;
        if (t > 0 && t < best && u >= 0 && u <= 1 && h < b.h && h > 0) { best = t; hit = [bi, i, u, h, ex, ez]; }
      }
    }
    if (tan < 0 && -y / tan < best) return 1;
    if (!hit) return 0;
    const [bi, e, u, h, ex, ez] = hit, len = Math.hypot(ex, ez), key = [bi, e, Math.floor(u * len / 0.5), Math.floor(h / 0.5)].join();
    let c = fkey.get(key);
    if (c === undefined) {
      let mx = ez / len, mz = -ex / len; if (mx * ux + mz * uz > 0) { mx = -mx; mz = -mz; }
      const g = Math.max(0.3, best * Math.abs(mx * ux + mz * uz)), d = Math.max(0, geo.out - h);
      c = fac.push({ x: x + ux * best + mx * 0.02, y: h, z: z + uz * best + mz * 0.02, nx: mx, nz: mz, sky: (1 - d / Math.hypot(d, g)) / 2 }) + 1;
      fkey.set(key, c);
    }
    return c;
  }
  /** 外壁の一点から太陽の方を見て、この家に隠れるか */
  const byHouse = (p, s) => {
    let t0 = 0, t1 = 1e9;
    for (const [o, d, lo, hi] of [[p.x, s.x, -geo.E, geo.W + geo.E], [p.z, s.z, -geo.E, geo.D + geo.E], [p.y, s.y, 0, geo.out]]) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return false; continue; }
      const a = (lo - o) / d, b = (hi - o) / d; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    return t1 > t0;
  };

  // 明るさを求める点（25cm × 37.5cm × 25cm おき）
  const pr = [], pid = new Int32Array(N).fill(-1);
  for (let k = 1; k < nz; k += 2) for (let j = 1; j < ny; j += 3) for (let i = 1; i < nx; i += 2) { const v = at(i, j, k); if (!sol[v] && tr[v] === 1) { pid[v] = pr.length; pr.push([cx(i), cy(j), cx(k)]); } }
  const P = pr.length, NR = 72, dirs = [];
  for (let i = 0; i < NR; i++) { const y = 1 - (2 * i + 1) / NR, r = Math.sqrt(1 - y * y), a = i * 2.399963; dirs.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  const rays = new Int32Array(P * NR);        // 当たった升×8＋面の番号。外へ出たら -1-(外の景色)
  const pairs = [], pStart = new Int32Array(P + 1);   // 点から見える窓：景色・向き・重み
  const wi = new Int32Array(N * 8).fill(-1), ww = new Float32Array(N * 8), fill = [];
  let pairF = null, pairI = null;

  function* setup() {
    for (let p = 0; p < P; p++) {
      const [x, y, z] = pr[p]; pStart[p] = pairs.length;
      for (let r = 0; r < NR; r++) {
        const [dx, dy, dz] = dirs[r]; trace(x, y, z, dx, dy, dz, 1e8, false);
        rays[p * NR + r] = R.kind === 1 ? R.prev * 8 + R.axis * 2 + ((R.axis === 0 ? dx : R.axis === 1 ? dy : dz) > 0 ? 1 : 0) : R.kind === 3 ? -1 - outside(R.x, R.y, R.z, dx, dy, dz) : -1e9;
      }
      for (const q of panes) {
        const dx = q.x - x, dy = q.y - y, dz = q.z - z, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2), c = (dx * q.nx + dz * q.nz) / d;
        if (c < 0.03 || Math.abs(dy) > 5) continue;
        trace(x, y, z, dx / d, dy / d, dz / d, d - 0.02, true); if (R.kind) continue;
        pairs.push([outside(q.x + q.nx * geo.E, q.y, q.z + q.nz * geo.E, dx, dy, dz), dx / d, dy / d, dz / d, q.a * c / (d2 + q.a / Math.PI) / (4 * Math.PI)]);
      }
      if (p % 60 === 59) yield;
    }
    pStart[P] = pairs.length;
    pairI = new Int32Array(pairs.map((q) => q[0])); pairF = new Float32Array(pairs.flatMap((q) => q.slice(1))); pairs.length = 0;
    // 升目ごとに、壁を挟まずに見える近くの点から補間する重み
    const see = (x, y, z, q) => { const dx = q[0] - x, dy = q[1] - y, dz = q[2] - z, d = Math.hypot(dx, dy, dz); if (d < 1e-6) return true; trace(x, y, z, dx / d, dy / d, dz / d, d, true); return R.kind === 0; };
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const v = at(i, j, k); if (sol[v]) { fill.push(v); continue; }
        const x = cx(i), y = cy(j), z = cx(k), fi = (i - 1) / 2, fj = (j - 1) / 3, fk = (k - 1) / 2, a = Math.floor(fi), b = Math.floor(fj), c = Math.floor(fk); let n = 0, sum = 0;
        const put = (ia, jb, kc, w) => {
          const I = 1 + ia * 2, J = 1 + jb * 3, K = 1 + kc * 2; if (n >= 8 || w < 1e-4 || I < 0 || J < 0 || K < 0 || I >= nx || J >= ny || K >= nz) return;
          const q = pid[at(I, J, K)]; if (q < 0 || !see(x, y, z, pr[q])) return;
          wi[v * 8 + n] = q; ww[v * 8 + n++] = w; sum += w;
        };
        for (let e = 0; e < 8; e++) { const ea = e & 1, eb = e >> 1 & 1, ec = e >> 2; put(a + ea, b + eb, c + ec, (ea ? fi - a : 1 - fi + a) * (eb ? fj - b : 1 - fj + b) * (ec ? fk - c : 1 - fk + c)); }
        if (!n) for (let e = 0; e < 64; e++) { const A = a - 1 + (e & 3), B = b - 1 + (e >> 2 & 3), C = c - 1 + (e >> 4); put(A, B, C, 1 / (0.1 + (A - fi) ** 2 + (B - fj) ** 2 + (C - fk) ** 2)); }
        if (!n) fill.push(v); else for (let e = 0; e < n; e++) ww[v * 8 + e] /= sum;
      }
      yield;
    }
  }

  const src = new Float32Array(P * 4), M = new Float32Array(P * 4), vox = new Float32Array(N * 4), half = new Uint16Array(N * 4);
  const tex = new THREE.Data3DTexture(half, nx, ny, nz);
  Object.assign(tex, { format: THREE.RGBAFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1 });
  dayU.uDay.value = tex; dayU.uDayO.value.set(-H, 0, -H); dayU.uDayS.value.set(nx * S, ny * S, nz * S);
  let total = 0;
  function toVox() {
    for (let v = 0; v < N; v++) {
      let a = 0, b = 0, c = 0, d = 0;
      for (let e = v * 8, z = e + 8; e < z && wi[e] >= 0; e++) { const q = wi[e] * 4, w = ww[e]; a += w * M[q]; b += w * M[q + 1]; c += w * M[q + 2]; d += w * M[q + 3]; }
      const o = v * 4; vox[o] = a; vox[o + 1] = b; vox[o + 2] = c; vox[o + 3] = d;
    }
  }
  /** 太陽 s:{ alt, x, y, z, lamps }（向きは単位の長さ。lamps はつけている照明）のときの明るさを求める */
  function* solve(s, bounces) {
    const sin = Math.sin(Math.max(0, s.alt)), up = s.alt > 0;
    // 晴れた日の空と太陽の明るさ（照明学会の式。ルクス）。日の入り後の薄明かりは、すぐ消えるものとして扱う
    const sky = up ? 800 + 15500 * Math.sqrt(sin) : 800 * Math.max(0, 1 + s.alt / 0.1), beam = up ? 127500 * Math.exp(-0.21 / Math.max(sin, 0.02)) : 0;
    const L = new Float32Array(fac.length + 2); L[0] = sky / Math.PI; L[1] = GROUND * (sky + 0.3 * beam * sin) / Math.PI;
    fac.forEach((f, i) => {
      let e = sky * (f.sky + 0.03); const c = f.nx * s.x + f.nz * s.z;
      if (beam && c > 0 && !byHouse(f, s)) { const hl = Math.hypot(s.x, s.z); if (!out.shaded(f.x, f.y, f.z, s.x / hl, s.z / hl, s.y / hl)) e += beam * c; }
      L[i + 2] = FACADE * e / (1 - FACADE * FACADE * 0.5) / Math.PI;
    });
    yield;
    src.fill(0);
    for (let p = 0; p < P; p++) {
      const o = p * 4;
      for (let q = pStart[p]; q < pStart[p + 1]; q++) { const w = L[pairI[q]] * pairF[q * 4 + 3]; src[o] += w; src[o + 1] += w * pairF[q * 4]; src[o + 2] += w * pairF[q * 4 + 1]; src[o + 3] += w * pairF[q * 4 + 2]; }
      for (let r = 0; r < NR; r++) { const c = rays[p * NR + r]; if (c < 0 && c > -1e9) { const w = L[-1 - c] / NR, d = dirs[r]; src[o] += w; src[o + 1] += w * d[0]; src[o + 2] += w * d[1]; src[o + 3] += w * d[2]; } }
    }
    yield;
    // 窓から差し込んだ日ざしが当たった場所。そこが新しい光の元になる
    if (beam) {
      const spots = new Map(), hl = Math.hypot(s.x, s.z);
      for (const g of glass) {
        const v = g.w.dir === 'v', n = (v ? s.x : s.z) * g.w.sgn; if (n < 0.01) continue;
        const x = v ? g.w.at : cx(g.s), z = v ? cx(g.s) : g.w.at, y = cy(g.j), o = g.w.sgn * geo.E;
        if (out.shaded(x + (v ? o : 0), y, z + (v ? 0 : o), s.x / hl, s.z / hl, s.y / hl)) continue;
        trace(cx(Math.round(x / S)), y, cx(Math.round(z / S)), -s.x, -s.y, -s.z, 1e8, true); if (R.kind !== 1) continue;
        const face = R.axis === 1 ? 1 : 0, sg = (R.axis === 0 ? s.x : R.axis === 1 ? s.y : s.z) > 0 ? 1 : -1;
        const key = [R.axis, sg, Math.round(R.x / 0.4), Math.round(R.y / 0.4), Math.round(R.z / 0.4)].join(), q = spots.get(key) || { f: 0, x: 0, y: 0, z: 0, ax: R.axis, sg };
        const f = beam * n * g.t * S * S * (face ? FA[Math.min(ny - 1, Math.max(0, Math.round((R.y - H) / S)))] : ALB[0]); q.f += f; q.x += f * R.x; q.y += f * R.y; q.z += f * R.z; spots.set(key, q);
      }
      for (const q of spots.values()) {
        const x = q.x / q.f + (q.ax === 0 ? q.sg * 0.02 : 0), y = q.y / q.f + (q.ax === 1 ? q.sg * 0.02 : 0), z = q.z / q.f + (q.ax === 2 ? q.sg * 0.02 : 0);
        for (let p = 0; p < P; p++) {
          const [a, b, c] = pr[p], dx = x - a, dy = y - b, dz = z - c; if (Math.abs(dy) > 5) continue;
          const d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2), cs = -(q.ax === 0 ? dx : q.ax === 1 ? dy : dz) * q.sg / d; if (cs < 0.02) continue;
          trace(a, b, c, dx / d, dy / d, dz / d, d - 0.03, true); if (R.kind) continue;
          const w = q.f / Math.PI * cs / (d2 + 0.05) / (4 * Math.PI), o = p * 4;
          src[o] += w; src[o + 1] += w * dx / d; src[o + 2] += w * dy / d; src[o + 3] += w * dz / d;
        }
        yield;
      }
    }
    // 照明の器具。強さは距離の2乗で弱まり、向きによって変わる
    let sunSum = 0; for (let p = 0; p < P; p++) sunSum += src[p * 4];
    for (const q of s.lamps || []) {
      let j = Math.floor(q.y / S); const li = Math.max(0, Math.min(nx - 1, Math.round(q.x / S))), lk = Math.max(0, Math.min(nz - 1, Math.round(q.z / S)));
      for (let n = 0; n < 4 && j > 0 && sol[at(li, Math.min(j, ny - 1), lk)]; n++) j--;   // 天井の升に埋まるときは、下の空いた升へ
      const y = Math.min(q.y, (j + 1) * S - 0.005);
      for (let p = 0; p < P; p++) {
        const [a, b, c] = pr[p], dx = q.x - a, dy = y - b, dz = q.z - c; if (Math.abs(dy) > 6) continue;
        const d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) || 1e-6;
        const I = q.lm * ((1 - q.iso) * (q.n + 1) / (2 * Math.PI) * Math.max(0, dy / d) ** q.n + q.iso / (4 * Math.PI)); if (I < 0.01) continue;
        trace(a, b, c, dx / d, dy / d, dz / d, d - 0.03, true); if (R.kind) continue;
        const w = I / (d2 + q.r2) / (4 * Math.PI), o = p * 4;
        src[o] += w; src[o + 1] += w * dx / d; src[o + 2] += w * dy / d; src[o + 3] += w * dz / d;
      }
      yield;
    }
    // 前の時刻の結果から始めると早く落ち着く。ただし光の総量の変化に合わせて縮める（残すと、日の入り後も明るさが残る）
    let sum = 0; for (let p = 0; p < P; p++) sum += src[p * 4];
    const keep = total > 0 ? Math.min(1, sum / total) : 0; total = sum; api.lampShare = sum > 0 ? 1 - sunSum / sum : 0;
    for (let i = 0; i < P * 4; i++) M[i] *= keep;
    for (let b = 0; b <= bounces; b++) {
      toVox(); yield;
      for (let p = 0; p < P; p++) {
        let a0 = 0, a1 = 0, a2 = 0, a3 = 0;
        for (let r = 0, q = p * NR; r < NR; r++, q++) {
          const c = rays[q]; if (c < 0) continue;
          const v = (c >> 3) * 4, ax = c >> 1 & 3, sg = c & 1 ? -1 : 1, m0 = vox[v];   // 面の向きは、進んできた向きの逆
          const e = Math.max(m0 + 2 * sg * vox[v + 1 + ax], 0.2 * m0) * (ax !== 1 ? ALB[0] : sg > 0 ? FA[((c >> 3) / nx | 0) % ny] : ALB[2]), d = dirs[r];
          a0 += e; a1 += e * d[0]; a2 += e * d[1]; a3 += e * d[2];
        }
        const o = p * 4; M[o] = src[o] + a0 / NR; M[o + 1] = src[o + 1] + a1 / NR; M[o + 2] = src[o + 2] + a2 / NR; M[o + 3] = src[o + 3] + a3 / NR;
        if (p % 2500 === 2499) yield;
      }
    }
    toVox(); yield;
    // 壁の中の升は、隣り合う部屋の平均で埋め、壁の印として符号を負にする（表示側は印のない升だけを混ぜるので、明るい部屋の光が隣の暗い部屋ににじまない）
    const step = [1, -1, nx, -nx, nx * ny, -nx * ny];
    for (const v of fill) { let n = 0; const o = v * 4; for (const d of step) { const u = v + d; if (u < 0 || u >= N || wi[u * 8] < 0) continue; n++; for (let e = 0; e < 4; e++) vox[o + e] += vox[u * 4 + e]; } if (n) for (let e = 0; e < 4; e++) vox[o + e] /= n; }
    for (let i = 0; i < N * 4; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.max(-60000, Math.min(60000, vox[i])));
    for (const v of fill) half[v * 4] = THREE.DataUtils.toHalfFloat(-Math.min(60000, Math.abs(vox[v * 4])) - 1e-3);
    tex.needsUpdate = true;
  }

  // 少しずつ進める（画面が止まらないように）
  let job = null, want = null, built = false, timer = 0, last = null;
  const api = {
    ready: false, onDone: null, lampShare: 0,
    set(s, quick) { want = { s, quick }; if (!job && !timer) timer = setTimeout(run, 0); },
    /** 床に水平な面の明るさ（ルクス。直射日光そのものは含まない） */
    lux(x, y, z) { const v = at(Math.round(x / S), Math.floor(y / S), Math.round(z / S)) * 4; return Math.PI * Math.max(vox[v] + 2 * vox[v + 2], 0.2 * vox[v]) || 0; },
    busy: () => !!(job || want), finish() { while (job || want) run(true); }, stat: () => ({ P, pairs: pairI?.length, fac: fac.length, panes: panes.length, N }),
    dispose() { clearTimeout(timer); want = job = null; tex.dispose(); },
  };
  function run(all) {
    timer = 0; const t0 = performance.now();
    for (;;) {
      if (!job) {
        if (!built) job = setup(); else if (want) { last = want; want = null; job = solve(last.s, last.quick ? 1 : 9); } else return;
      }
      if (job.next().done) { job = null; if (!built) built = true; else { api.ready = true; api.onDone?.(); if (!want) return; } }
      if (all !== true && performance.now() - t0 > 10) break;
    }
    timer = setTimeout(run, 4);
  }
  return api;
}
