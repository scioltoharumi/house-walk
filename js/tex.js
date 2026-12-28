// 質感の画像をその場で描いて作る（画像ファイルを持たない）。
// どの画像も「1枚が何メートルぶんか」を size に持ち、面には実寸で貼る（app.js の worldUV）。
import * as THREE from '../vendor/three.module.min.js';

/** 再現できる乱数（毎回同じ模様になる） */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, sizeX, sizeY, color = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / sizeX, 1 / sizeY);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** 細かい粒のむら。amount は明るさの振れ幅（0〜255） */
function speckle(g, w, h, r, amount, step = 1) {
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const n = (r() - 0.5) * amount;
    for (let yy = y; yy < Math.min(h, y + step); yy++) for (let xx = x; xx < Math.min(w, x + step); xx++) {
      const i = (yy * w + xx) * 4; d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
  }
  g.putImageData(img, 0, 0);
}
const shade = (hex, k) => { const c = new THREE.Color(hex); c.offsetHSL(0, 0, k); return '#' + c.getHexString(); };

/** 壁紙（白い織物調のビニルクロス）。色は材料側で掛ける */
export function wallpaper() {
  const [c, g] = canvas(256, 256), r = rng(11);
  g.fillStyle = '#f7f6f3'; g.fillRect(0, 0, 256, 256);
  speckle(g, 256, 256, r, 7, 2);   // 細い線の柄は、離れて見ると縞に見えるので入れない
  speckle(g, 256, 256, r, 4);
  return tex(c, 0.4, 0.4);
}

/** フローリング（幅約101mm の板が3列で1枚 303×1818 の板に見える貼り方）。base は板の色 */
export function flooring(base = '#c9a57a') {
  const W = 1024, H = 512, [c, g] = canvas(W, H), r = rng(23);
  const rows = 9, rh = H / rows;           // 縦 0.909m に9列
  for (let i = 0; i < rows; i++) {
    let x = -r() * W * 0.5;
    while (x < W) {
      const len = W * (0.25 + r() * 0.35);
      g.fillStyle = shade(base, (r() - 0.5) * 0.09);
      g.fillRect(x, i * rh, len, rh);
      g.globalAlpha = 0.10;
      for (let k = 0; k < 14; k++) { g.fillStyle = r() > 0.5 ? '#5a3d22' : '#fff3df'; g.fillRect(x, i * rh + r() * rh, len, 1); }
      g.globalAlpha = 1;
      g.fillStyle = 'rgba(60,40,20,.35)'; g.fillRect(x + len - 1, i * rh, 1.5, rh);
      x += len;
    }
    g.fillStyle = i % 3 === 0 ? 'rgba(50,32,16,.45)' : 'rgba(60,40,20,.18)'; g.fillRect(0, i * rh, W, 1.5);
  }
  speckle(g, W, H, r, 6);
  return tex(c, 1.818, 0.909);
}

/** タイル。tile は1枚の大きさ（m）。4枚×4枚ぶんを描く */
export function tiles(base = '#9d9c97', tile = 0.3, grout = '#6f6e6a') {
  const N = 512, [c, g] = canvas(N, N), r = rng(37), n = 4, s = N / n;
  g.fillStyle = grout; g.fillRect(0, 0, N, N);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { g.fillStyle = shade(base, (r() - 0.5) * 0.05); g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4); }
  speckle(g, N, N, r, 12);
  return tex(c, tile * n, tile * n);
}

/** むらだけの面（塗り壁・アスファルト・コンクリート・屋根）。grain は粒の大きさ */
export function plain(base, amount = 14, grain = 1, size = 1) {
  const N = 256, [c, g] = canvas(N, N), r = rng(41 + amount + grain);
  g.fillStyle = base; g.fillRect(0, 0, N, N);
  speckle(g, N, N, r, amount, grain);
  if (grain > 1) speckle(g, N, N, r, amount * 0.6, 1);
  return tex(c, size, size);
}

/** 窯業系サイディング（横張り。働き幅 455mm、縦の継ぎ目 3030mm ごと） */
export function sidingCeramic(base = '#e6e2da') {
  const W = 1024, H = 512, [c, g] = canvas(W, H), r = rng(53);   // 3.03m × 0.91m
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  // 石目調の細かい凹凸
  for (let i = 0; i < 900; i++) { g.fillStyle = r() > 0.5 ? 'rgba(0,0,0,.035)' : 'rgba(255,255,255,.05)'; g.fillRect(r() * W, r() * H, 6 + r() * 40, 2 + r() * 5); }
  for (let k = 0; k < 2; k++) {
    const y = k * H / 2;
    g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, y, W, 3);
    g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(0, y + 3, W, 2);
  }
  g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, 0, 3, H);
  speckle(g, W, H, r, 8);
  return tex(c, 3.03, 0.91);
}

/** 金属サイディング（ガルバリウム・縦張り。働き幅 約380mm、細い筋入り） */
export function sidingMetal(base = '#3c4148') {
  const W = 256, H = 64, [c, g] = canvas(W, H);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 4; i++) {
    const x = (i + 0.5) * W / 4;
    const grad = g.createLinearGradient(x - 10, 0, x + 10, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(0.4, 'rgba(255,255,255,.13)'); grad.addColorStop(0.6, 'rgba(0,0,0,.16)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(x - 10, 0, 20, H);
  }
  g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(0, 0, 3, H);
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(3, 0, 2, H);
  return tex(c, 0.38, 1);
}

/** 木目（ドア・造作）。縦方向に木目が流れる */
export function woodgrain(base = '#b89468') {
  const W = 256, H = 512, [c, g] = canvas(W, H), r = rng(67);
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.09;
  for (let i = 0; i < 140; i++) { g.fillStyle = r() > 0.55 ? '#3f2a16' : '#fff0d8'; g.fillRect(r() * W, 0, 1 + r() * 1.5, H); }
  g.globalAlpha = 1;
  speckle(g, W, H, r, 6);
  return tex(c, 0.6, 2.4);
}

/** 近所の建物の外壁。階ごとに窓が並ぶ。1枚 = 幅 3.6m × 高さ 2.9m（1階ぶん） */
export function facade(base, win = '#3b4a57') {
  const W = 256, H = 256, [c, g] = canvas(W, H), r = rng(79 + base.length + base.charCodeAt(2));
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  speckle(g, W, H, r, 10, 2);
  g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(0, H - 4, W, 4);
  for (const x of [40, 150]) {
    g.fillStyle = '#e9e9e6'; g.fillRect(x - 4, 76, 78, 98);
    g.fillStyle = win; g.fillRect(x, 80, 70, 90);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x, 80, 34, 90);
    g.fillStyle = '#e9e9e6'; g.fillRect(x + 34, 80, 2, 90);
  }
  return tex(c, 3.6, 2.9);
}

/** 空（上が濃い青、地平線が白っぽい）。球の内側に貼る */
export function sky(top = '#5d9fe0', horizon = '#dcecf7', low = '#cfd6d8', ground = '#8d9590') {
  const [c, g] = canvas(16, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top); grad.addColorStop(0.5, horizon); grad.addColorStop(0.52, low); grad.addColorStop(1, ground);
  g.fillStyle = grad; g.fillRect(0, 0, 16, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
