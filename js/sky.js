// 空。太陽の向きに合わせて色が変わり、雲と太陽の円盤を描く（画像ファイルを持たない）。
// 明るさは実際の比に近い値（1 を超える）で出し、あとで画面用に圧縮する（app.js / fx.js）。
import * as THREE from '../vendor/three.module.min.js';

const FRAG = /* glsl */`
uniform vec3 uSun;       // 太陽の向き（単位ベクトル）
uniform float uTime;     // 雲を流す時刻（秒）
uniform float uEnv;      // 1: 映り込み用（太陽の円盤を描かない）
uniform float uGain;
varying vec3 vDir;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; } return s; }

void main() {
  vec3 d = normalize(vDir);
  float sunH = clamp(uSun.y, 0.0, 1.0);            // 太陽の高さ（0=地平線）
  float day = smoothstep(0.0, 0.35, sunH);         // 0=朝夕、1=昼
  float h = max(d.y, 0.0);
  float mu = max(dot(d, uSun), 0.0);

  // 空の色：天頂は濃い青、地平線は白っぽい。朝夕は太陽の側の地平線が橙になる
  vec3 zenith = mix(vec3(0.10, 0.16, 0.34), vec3(0.16, 0.36, 0.86), day);
  vec3 horizon = mix(vec3(0.72, 0.50, 0.36), vec3(0.74, 0.86, 1.00), day);
  vec3 warm = vec3(1.25, 0.62, 0.26);
  float hz = pow(1.0 - h, 5.0);
  vec3 col = mix(zenith, horizon, hz);
  col = mix(col, warm, (1.0 - day) * hz * (0.25 + 0.75 * pow(mu, 3.0)));
  col *= mix(0.55, 1.0, day);
  // 太陽のまわりのにじみ
  col += vec3(1.0, 0.86, 0.66) * (pow(mu, 12.0) * 0.22 + pow(mu, 180.0) * 0.9) * mix(0.8, 1.0, day);

  // 雲（高さ一定の面に描く。地平線に近いほど薄くする）
  if (d.y > 0.015) {
    vec2 p = d.xz / (d.y + 0.12) * 1.15 + vec2(uTime * 0.004, uTime * 0.0015);
    float n = fbm(p + 0.6 * vec2(fbm(p * 1.7 + 3.1), fbm(p * 1.7 - 7.3)));
    float cover = smoothstep(0.50, 0.78, n);
    float thick = smoothstep(0.55, 0.95, n);
    vec3 lit = mix(vec3(1.15, 0.80, 0.62), vec3(1.45), day) * mix(0.6, 1.0, day);
    vec3 shade = mix(vec3(0.42, 0.40, 0.48), vec3(0.62, 0.68, 0.78), day) * mix(0.6, 1.0, day);
    vec3 cc = mix(lit, shade, thick * 0.75) + vec3(1.0, 0.85, 0.7) * pow(mu, 6.0) * 0.5 * (1.0 - thick);
    col = mix(col, cc, cover * smoothstep(0.015, 0.22, d.y) * 0.92);
  }
  // 太陽の円盤
  if (uEnv < 0.5) col += vec3(1.0, 0.93, 0.80) * smoothstep(0.99985, 0.99995, dot(d, uSun)) * 40.0;

  // 地平線より下（遠くのかすみ → 地面の色）
  vec3 ground = mix(vec3(0.24, 0.20, 0.17), vec3(0.46, 0.44, 0.41), day) * mix(0.5, 1.0, day);
  if (d.y < 0.0) col = mix(mix(horizon, zenith, 0.0) * mix(0.55, 1.0, day), ground, smoothstep(0.0, -0.12, d.y));

  // 映り込み・環境光に使うときは、青みを半分にする（日なたの地面や壁からの照り返しが混ざるぶん。室内が青くならない）
  if (uEnv > 0.5) col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 0.2);
  gl_FragColor = vec4(col * uGain, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createSky(radius = 300) {
  const uniforms = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 }, uEnv: { value: 0 }, uGain: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: FRAG,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return { mesh, uniforms };
}

/** 地平線の色（遠くのかすみの色に使う）。空の式と同じ計算 */
export function horizonColor(sunY, out = new THREE.Color()) {
  const day = THREE.MathUtils.smoothstep(Math.max(0, sunY), 0, 0.35), k = 0.55 + 0.45 * day;
  return out.setRGB((0.72 + 0.02 * day) * k, (0.50 + 0.36 * day) * k, (0.36 + 0.64 * day) * k);
}
