// 仕上げの描画。いったん別の面に明るさをそのまま（圧縮せず）描き、
//   1) 物の際・隅の暗がり（周囲に遮られて光が届きにくい所。奥行きから求める）
//   2) 明るい所のにじみ（窓の外の空、日なた）
//   3) 画面用の明るさへの圧縮、端の引き伸ばしを抑える映し直し（Panini）
// を重ねて画面に出す。WebGL2 と浮動小数の面が使えない端末では使わない（app.js が従来の描き方に戻す）。
import * as THREE from '../vendor/three.module.min.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// 奥行き → カメラから見た位置
const DEPTH_FN = /* glsl */`
uniform highp sampler2D tDepth; uniform float uNear, uFar; uniform vec2 uTan;   // uTan: 画面の端の tan（横, 縦）
float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).x; return uNear * uFar / (d * (uFar - uNear) - uFar); }   // 負の値（奥ほど小さい）
vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uTan * -z, z); }
`;

// 隅の暗がり。まわりの点が、その面より手前にどれだけ張り出しているかを数える
const AO_FRAG = /* glsl */`
varying vec2 vUv; uniform vec2 uPx; uniform float uRadius, uPower;
${DEPTH_FN}
#define N SAMPLES
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  float z = viewZ(vUv);
  if (z < -uFar * 0.6) { gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0); return; }
  vec3 P = viewPos(vUv, z);
  // 面の向きは、左右・上下のうち奥行きの差が小さい側から取る（物の輪郭で向きが狂わないように）
  float zl = viewZ(vUv - vec2(uPx.x, 0.0)), zr = viewZ(vUv + vec2(uPx.x, 0.0));
  float zd = viewZ(vUv - vec2(0.0, uPx.y)), zu = viewZ(vUv + vec2(0.0, uPx.y));
  vec3 dx = abs(zl - z) < abs(zr - z) ? P - viewPos(vUv - vec2(uPx.x, 0.0), zl) : viewPos(vUv + vec2(uPx.x, 0.0), zr) - P;
  vec3 dy = abs(zd - z) < abs(zu - z) ? P - viewPos(vUv - vec2(0.0, uPx.y), zd) : viewPos(vUv + vec2(0.0, uPx.y), zu) - P;
  vec3 n = normalize(cross(dx, dy));
  float rScr = uRadius / (-z * uTan.y * 2.0);            // 半径（画面の高さに対する割合）
  rScr = min(rScr, 0.18);
  float rw = rScr * (-z) * uTan.y * 2.0, r2 = rw * rw;   // 実際に使う半径（m）
  float a0 = ign(gl_FragCoord.xy) * 6.2831853, sum = 0.0;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + 0.5) / float(N), a = a0 + float(i) * 2.3999632;
    vec2 uv = vUv + vec2(cos(a) * uTan.y / uTan.x, sin(a)) * rScr * sqrt(t);
    vec3 v = viewPos(uv, viewZ(uv)) - P;
    float vv = dot(v, v), vn = dot(v, n) - 0.02 - 0.004 * -z;   // 奥行きの誤差ぶんは数えない（平らな壁に縞が出ないように）
    float f = max(r2 - vv, 0.0) / r2;
    sum += f * f * f * max(vn, 0.0) / (vv + 1e-4) * rw;
  }
  float ao = pow(clamp(1.0 - sum * 2.2 / float(N), 0.0, 1.0), uPower);
  float zn = clamp(-z / uFar, 0.0, 1.0) * 65535.0;        // ぼかすときに輪郭を越えないよう、奥行きも持たせる
  gl_FragColor = vec4(ao, floor(zn / 256.0) / 255.0, mod(zn, 256.0) / 255.0, 1.0);
}`;

// 輪郭を越えないぼかし（縦横に1回ずつ）
const BLUR_FRAG = /* glsl */`
varying vec2 vUv; uniform highp sampler2D tMap; uniform vec2 uDir; uniform float uFar;
float dz(vec4 t) { return (t.y * 255.0 * 256.0 + t.z * 255.0) / 65535.0 * uFar; }
void main() {
  vec4 c = texture2D(tMap, vUv); float z = dz(c), sum = c.x * 0.2, w = 0.2;
  for (int i = 1; i <= 4; i++) {
    for (int s = -1; s <= 1; s += 2) {
      vec4 t = texture2D(tMap, vUv + uDir * float(i * s));
      float k = (0.2 - 0.035 * float(i)) * max(0.0, 1.0 - abs(dz(t) - z) / (0.04 + 0.02 * z));
      sum += t.x * k; w += k;
    }
  }
  gl_FragColor = vec4(sum / w, c.yz, 1.0);
}`;

// にじみ：明るい所だけ取り出して縮める → さらに縮める → 戻しながら足す
const BRIGHT_FRAG = /* glsl */`
varying vec2 vUv; uniform highp sampler2D tMap; uniform vec2 uPx; uniform float uThreshold;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? -1.0 : 1.0, mod(float(i), 2.0) < 0.5 ? -1.0 : 1.0); c += min(texture2D(tMap, vUv + o * uPx).rgb, vec3(24.0)); }
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b)), k = max(l - uThreshold, 0.0);
  gl_FragColor = vec4(c * k / (l + 1e-4) * (k / (k + 0.6)), 1.0);
}`;
const DOWN_FRAG = /* glsl */`
varying vec2 vUv; uniform highp sampler2D tMap; uniform vec2 uPx;
void main() {
  vec3 c = texture2D(tMap, vUv).rgb * 4.0;
  c += texture2D(tMap, vUv + uPx).rgb + texture2D(tMap, vUv - uPx).rgb + texture2D(tMap, vUv + vec2(uPx.x, -uPx.y)).rgb + texture2D(tMap, vUv - vec2(uPx.x, -uPx.y)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}`;
const UP_FRAG = /* glsl */`
varying vec2 vUv; uniform highp sampler2D tMap, tAdd; uniform vec2 uPx;
void main() {
  vec3 c = texture2D(tMap, vUv + vec2(uPx.x * 2.0, 0.0)).rgb + texture2D(tMap, vUv - vec2(uPx.x * 2.0, 0.0)).rgb
         + texture2D(tMap, vUv + vec2(0.0, uPx.y * 2.0)).rgb + texture2D(tMap, vUv - vec2(0.0, uPx.y * 2.0)).rgb;
  c += 2.0 * (texture2D(tMap, vUv + uPx).rgb + texture2D(tMap, vUv - uPx).rgb + texture2D(tMap, vUv + vec2(uPx.x, -uPx.y)).rgb + texture2D(tMap, vUv - vec2(uPx.x, -uPx.y)).rgb);
  gl_FragColor = vec4(c / 12.0 + texture2D(tAdd, vUv).rgb, 1.0);
}`;

// 仕上げ：映し直し → 暗がり → にじみ → 周辺を少し落とす → 画面用に圧縮
const OUT_FRAG = /* glsl */`
varying vec2 vUv; uniform highp sampler2D tColor, tAO, tBloom;
uniform float uPan, d, xM, tanM, asp, uAO, uBloom, uVig, uAOFar; uniform vec2 uAOPx;
${DEPTH_FN}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float dz(vec4 t) { return (t.y * 255.0 * 256.0 + t.z * 255.0) / 65535.0 * uAOFar; }
void main() {
  vec2 uv = vUv;
  if (uPan > 0.5) {
    vec2 p = vUv * 2.0 - 1.0;
    float x = p.x * xM, y = p.y * xM / asp, k = x / (d + 1.0), k2 = k * k;
    float c = (-k2 * d + sqrt(1.0 + k2 * (1.0 - d * d))) / (k2 + 1.0), S = (d + 1.0) / (d + c);
    uv = vec2(k * (d + c) / c, y / (S * c)) / vec2(tanM, tanM / asp) * 0.5 + 0.5;
  }
  vec3 col = texture2D(tColor, uv).rgb;
  #ifdef USE_AO
    // 半分の細かさで作った暗がりを、奥行きの近い点だけ使って元の細かさに戻す
    float z = -viewZ(uv), ao = 0.0, w = 0.0;
    vec2 q = uv / uAOPx - 0.5, f = fract(q), b = (floor(q) + 0.5) * uAOPx;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(mod(float(i), 2.0), float(i / 2));
      vec4 t = texture2D(tAO, b + o * uAOPx);
      float k = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y) * max(0.02, 1.0 - abs(dz(t) - z) / (0.06 + 0.03 * z)) + 1e-4;
      ao += t.x * k; w += k;
    }
    ao = mix(1.0, ao / w, uAO);
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    ao = mix(ao, 1.0, smoothstep(1.5, 5.0, lum) * 0.6);     // 直射の当たる所は暗がりを弱める
    col *= mix(vec3(ao), vec3(1.0), col / (col + 1.0) * (1.0 - ao) * 0.6);   // 明るい色の面は照り返しで少し戻す
  #endif
  #ifdef USE_BLOOM
    col += texture2D(tBloom, uv).rgb * uBloom;
  #endif
  vec2 vq = vUv - 0.5; col *= 1.0 - uVig * dot(vq, vq) * 1.6;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (ign(gl_FragCoord.xy) - 0.5) / 255.0;   // 白い壁のなだらかな明暗に縞が出ないよう、ごく弱い粒を足す
}`;

export function createFx(renderer) {
  const gl = renderer.getContext();
  const ok = renderer.capabilities.isWebGL2 && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad);
  const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sm = (fragmentShader, uniforms, o = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...o });
  const U = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }]));
  const depthU = () => U({ tDepth: null, uNear: 0.05, uFar: 400, uTan: new THREE.Vector2(1, 1) });

  const mAO = (n) => sm(AO_FRAG, { ...depthU(), ...U({ uPx: new THREE.Vector2(), uRadius: 0.45, uPower: 1.3 }) }, { defines: { SAMPLES: n } });
  const aoMats = { hi: mAO(14), lo: mAO(8) };
  const mBlur = sm(BLUR_FRAG, U({ tMap: null, uDir: new THREE.Vector2(), uFar: 400 }));
  const mBright = sm(BRIGHT_FRAG, U({ tMap: null, uPx: new THREE.Vector2(), uThreshold: 1.8 }));
  const mDown = sm(DOWN_FRAG, U({ tMap: null, uPx: new THREE.Vector2() }));
  const mUp = sm(UP_FRAG, U({ tMap: null, tAdd: null, uPx: new THREE.Vector2() }));
  const outU = { ...depthU(), ...U({ tColor: null, tAO: null, tBloom: null, uPan: 0, d: 1, xM: 1, tanM: 1, asp: 1, uAO: 1, uBloom: 0.5, uVig: 0.22, uAOFar: 400, uAOPx: new THREE.Vector2() }) };
  const outMats = {};
  const mOut = (ao, bloom) => (outMats[`${ao}${bloom}`] ||= sm(OUT_FRAG, outU, { toneMapped: true, defines: { ...(ao ? { USE_AO: 1 } : {}), ...(bloom ? { USE_BLOOM: 1 } : {}) } }));

  let rt = null, aoA = null, aoB = null, bloom = [];
  const half = { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false };
  const byte = { depthBuffer: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
  const LEVELS = 5;
  function alloc(w, h, samples) {
    if (rt && rt.width === w && rt.height === h && rt.samples === samples) return;
    dispose();
    const dt = new THREE.DepthTexture(w, h); dt.type = THREE.FloatType;   // 32bit の奥行き（スマホの GPU には、24bit の奥行きを粗くしか読めないものがある）
     dt.minFilter = dt.magFilter = THREE.NearestFilter;
    rt = new THREE.WebGLRenderTarget(w, h, { samples, type: THREE.HalfFloatType, depthTexture: dt, generateMipmaps: false });
    const hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1);
    aoA = new THREE.WebGLRenderTarget(hw, hh, byte); aoB = new THREE.WebGLRenderTarget(hw, hh, byte);
    for (let i = 0, bw = hw, bh = hh; i < LEVELS; i++, bw = Math.max(2, bw >> 1), bh = Math.max(2, bh >> 1)) bloom.push([new THREE.WebGLRenderTarget(bw, bh, half), new THREE.WebGLRenderTarget(bw, bh, half)]);
  }
  function dispose() {
    for (const t of [rt, aoA, aoB, ...bloom.flat()]) if (t) { t.depthTexture?.dispose(); t.dispose(); }
    rt = aoA = aoB = null; bloom = [];
  }
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(qScene, qCam); };

  /**
   * o: { width, height（描く面の画素数）, samples, ao（0=なし 1=軽い 2=細かい）, bloom（強さ。0=なし）, pan: null | { d, xM, tanM } }
   */
  function render(scene, camera, o) {
    alloc(o.width, o.height, o.samples);
    renderer.setRenderTarget(rt); renderer.render(scene, camera);
    const tan = Math.tan(camera.fov * Math.PI / 360);
    const setDepth = (u) => { u.tDepth.value = rt.depthTexture; u.uNear.value = camera.near; u.uFar.value = camera.far; u.uTan.value.set(tan * camera.aspect, tan); };
    if (o.ao) {
      const m = o.ao > 1 ? aoMats.hi : aoMats.lo;
      setDepth(m.uniforms); m.uniforms.uPx.value.set(1 / rt.width, 1 / rt.height);
      pass(m, aoA);
      mBlur.uniforms.uFar.value = camera.far;
      mBlur.uniforms.tMap.value = aoA.texture; mBlur.uniforms.uDir.value.set(1 / aoA.width, 0); pass(mBlur, aoB);
      mBlur.uniforms.tMap.value = aoB.texture; mBlur.uniforms.uDir.value.set(0, 1 / aoA.height); pass(mBlur, aoA);
    }
    if (o.bloom) {
      mBright.uniforms.tMap.value = rt.texture; mBright.uniforms.uPx.value.set(0.5 / rt.width, 0.5 / rt.height); pass(mBright, bloom[0][0]);
      for (let i = 1; i < LEVELS; i++) { const s = bloom[i - 1][0]; mDown.uniforms.tMap.value = s.texture; mDown.uniforms.uPx.value.set(1 / s.width, 1 / s.height); pass(mDown, bloom[i][0]); }
      let src = bloom[LEVELS - 1][0];
      for (let i = LEVELS - 2; i >= 0; i--) { mUp.uniforms.tMap.value = src.texture; mUp.uniforms.tAdd.value = bloom[i][0].texture; mUp.uniforms.uPx.value.set(0.5 / src.width, 0.5 / src.height); pass(mUp, bloom[i][1]); src = bloom[i][1]; }
      outU.tBloom.value = src.texture;
    }
    setDepth(outU);
    outU.tColor.value = rt.texture; outU.tAO.value = aoA.texture; outU.uAOPx.value.set(1 / aoA.width, 1 / aoA.height); outU.uAOFar.value = camera.far;
    outU.uBloom.value = o.bloom || 0; outU.asp.value = camera.aspect;
    outU.uPan.value = o.pan ? 1 : 0;
    if (o.pan) { outU.d.value = o.pan.d; outU.xM.value = o.pan.xM; outU.tanM.value = o.pan.tanM; }
    pass(mOut(!!o.ao, !!o.bloom), null);
  }
  return { ok, render, dispose, uniforms: { out: outU, ao: aoMats, bright: mBright.uniforms } };
}
