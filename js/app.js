// 家の3D下見。図面データ（plan.js）から建物を組み立て、人の目の高さで歩き回る。
import * as THREE from '../vendor/three.module.min.js';
import * as TEX from './tex.js?v=0.22.0';
import { createSky, horizonColor } from './sky.js?v=0.22.0';
import { createFx } from './fx.js?v=0.22.0';
import { SKISM, LMOVE, ENTS, skism, lmove, entOf, shapeOf, shapesOf, priceOf, faceParts, thumb } from './doors.js?v=0.22.0';
import { FLOORS, floorOf, floorAlb } from './floors.js?v=0.22.0';
import { SIDINGS, sidingOf, ROOFS, ROOF_TSUBO, ROOF_MIN, roofOf, STAIRSETS, stairOf, RAILS, railOf } from './parts.js?v=0.22.0';
import { LAMPS, TINTS, LIGHTS0, glow, lampMeshes, lampSources, lampIcon } from './lights.js?v=0.22.0';
import { encode, decode, splitOld, lookOf } from './share.js?v=0.22.0';
import { PERSONS, createNav, simulate, poseAt } from './morning.js?v=0.22.0';
import { createDay, dayU, installDay } from './day.js?v=0.22.0';
import {
  VERSION, PLAN_ID, T, W, D, FL, CH, DOOR_H,
  walls, slabs, VAULT, ROOF_RISE, roofUnder, stairs, STAIR, fixtures, furniture, rooms, spots, checks,
} from './plan.js?v=0.22.0';

// 細かい形（設備・家具）と周辺の建物は、ファイルがあれば読み込む。無くても箱で動く
const optional = (p) => import(p).catch(() => null);
const [wetMod, furnMod, siteMod, peopleMod, stuffMod, kitMod] = await Promise.all([optional('./detail/wet.js?v=0.22.0'), optional('./detail/furniture.js?v=0.22.0'), optional('./site.js?v=0.22.0'), optional('./detail/people.js?v=0.22.0'), optional('./detail/stuff.js?v=0.22.0'), optional('./detail/kit.js?v=0.22.0')]);
const detailOf = (item) => (wetMod?.builders?.[item.kind] || furnMod?.builders?.[item.kind] || null);
const SITE = siteMod?.site || null;

const E = T / 2;
const STEP = 0.32;   // またげる段差の上限
const R = 0.18;      // 体の半径
const RAD = Math.PI / 180;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mm = (m) => Math.round(m * 1000);
const fmt = (n) => n.toLocaleString('ja-JP');
const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

let storeWarned = false;
/* 共有されたリンク（#s=…）で開いたとき。窓・色・設定は、この画面だけの置き場所（sessionStorage）で扱い、見る人が自分で保存した内容には触れない */
const LINK = /^#s=([\w-]+)$/.exec(location.hash)?.[1], shared = LINK ? decode(LINK, PLAN_ID, walls) : null;
const OWN = ['settings', 'edits', 'paints.' + PLAN_ID];
const boxOf = (k) => (shared && OWN.includes(k) ? sessionStorage : localStorage);
if (shared) try {
  if (sessionStorage.getItem('hw.link') !== LINK) {
    let mine = {}; try { mine = JSON.parse(localStorage.getItem('hw.settings')) || {}; } catch { /* 無ければ初期値 */ }
    sessionStorage.setItem('hw.settings', JSON.stringify({ gapFix: 2, ...mine, roofFix: 0, ...shared.look }));
    sessionStorage.setItem('hw.edits', JSON.stringify(shared.edits)); sessionStorage.setItem('hw.paints.' + PLAN_ID, JSON.stringify(shared.paints));
    sessionStorage.setItem('hw.link', LINK);
  }
} catch { /* 保存できない端末では、下の get が読めず初期値になる */ }
const store = {
  get(k, d) { try { const v = boxOf(k).getItem('hw.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) {
    try { boxOf(k).setItem('hw.' + k, JSON.stringify(v)); }
    catch { if (!storeWarned) { storeWarned = true; setTimeout(() => toast('この端末には保存できません。閉じると消えます', 4000), 0); } }
  },
};

/* ---------- 保存する状態 ---------- */
const settings = Object.assign({
  height: 170, furniture: true, stuff: true, doorsOpen: false,
  hour: 12, season: 'equinox', siding: 'ceramic', style: 'natural', lookFlip: false, around: true, sameNext: true, gapW: 0.5, gapE: 0.3, gapS: 1, southH: 7.3, lamp: false, roofHigh: 'w', loftH: 1.9, kitSame: true, doorSk: 'std', doorShape: 'FF', doorEach: {}, entShape: 'std', entColor: 'HC', doorTrim: false, floorSk: 'std', floor1: 'same', floor2: 'same', floor3: 'same', floorStair: true, lights: 'std', lampK: 'warm', extSk: 'std', roofSk: 'std', stairSk: 'std', railSk: 'std', up1: 7, kidBy: 'a', fov: 70, panini: true, cut: true, third: false, people: true, adultH: 160,
  quality: touch && (navigator.deviceMemory || 4) < 6 ? 'light' : 'high',
}, store.get('settings', {}));
settings.height = clamp(+settings.height || 170, 100, 195);
if (!settings.doorEach || typeof settings.doorEach !== 'object') settings.doorEach = {};
for (const [k, e] of Object.entries(settings.doorEach)) if (!e || typeof e.c !== 'string' || typeof e.s !== 'string') delete settings.doorEach[k];
// 前の版の初期値のまま保存された端末を、いまの想定に合わせる（1回だけ）。北は道路なので、隣家は置かない
if (settings.gapFix !== 2) {
  if (+settings.gapN && !settings.gapS) settings.gapS = 1;
  if (settings.gapW === 1) settings.gapW = 0.5;
  if (settings.gapE === 0.6) settings.gapE = 0.3;
  delete settings.gapN; settings.gapFix = 2; store.set('settings', settings);
}
for (const k of ['gapW', 'gapE', 'gapS']) settings[k] = clamp(+settings[k] || 0, 0, 10);
if (SITE) {
  // 北の道路は幅 6m（地図データでは約 5.2m）。向こう側の道路の端と建物を、そのぶん北へ動かす
  SITE.roads[0].poly = SITE.roads[0].poly.map(([x, z]) => [x, z < -5 && Math.abs(x) < 30 ? -6.55 : z]);
  for (const b of SITE.buildings) if (b.poly.every((p) => p[1] < 0)) b.poly = b.poly.map(([x, z]) => [x, z - 0.9]);
  if (settings.sameNext) {
    // 隣家を、指定の距離に、この家と同じ高さで置く（仮定）。距離は外壁の面から測る。0 は地図どおり
    const top = FL[2] + CH[2] + 0.25, h = T / 2, B = SITE.buildings;
    const nm = (dir, gap, h2 = top) => `${dir}の隣家（外壁から ${gap}m・高さ ${h2.toFixed(1)}m の想定）`;
    const put = (dir, gap, x0, x1, z0, z1, s, h2 = top) => B.push({ h: h2, s, poly: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], name: nm(dir, gap, h2) });
    if (settings.gapW) {
      // 西隣は地図に建物があるので、輪郭のまま東西に動かして、いちばん近い所を指定の距離にする
      const mx = (b) => Math.max(...b.poly.map((p) => p[0]));
      const west = B.filter((b) => mx(b) <= 0 && b.poly.some((p) => p[1] < D / 2) && b.poly.some((p) => p[1] > D / 2)).sort((a, b) => mx(b) - mx(a))[0];
      if (west) { const d = -h - settings.gapW - mx(west); const m = mx(west); west.poly = west.poly.map(([x, z]) => [(x > m - 0.5 ? m : x) + d, z]); west.h = top; west.name = nm('西', settings.gapW); }
      else put('西', settings.gapW, -h - settings.gapW - 7, -h - settings.gapW, 0.4, D + 0.4, 2);
    }
    if (settings.gapE) { const x0 = W + h + settings.gapE; put('東', settings.gapE, x0, Math.max(x0 + 2, 7.6), 0.4, D + 0.4, 3); }
    if (settings.gapS) { const z0 = D + h + settings.gapS; put('南', settings.gapS, -0.9, W + 3, z0, Math.max(z0 + 2, 14.8), 4, settings.southH === 7.3 ? 7.3 : top); }
  }
  for (const b of SITE.buildings) { const xs = b.poly.map((p) => p[0]), zs = b.poly.map((p) => p[1]); b.bb = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]; }
}
settings.loftH = clamp(+settings.loftH || 1.9, 0.8, 2.3);
if (!['s', 'n', 'e', 'w'].includes(settings.roofHigh)) settings.roofHigh = 'w';
// 屋根は西が高く東が低い片流れに決まった。前の版の仮（南が高い）で保存された端末と、古い共有リンクを直す（1回だけ）
if (settings.roofFix !== 1) { settings.roofHigh = 'w'; settings.roofFix = 1; store.set('settings', settings); }
const roofY = roofUnder(settings.roofHigh);   // 屋根の裏の高さ
settings.hour = clamp(+settings.hour || 12, 4, 19.5);
settings.up1 = clamp(+settings.up1 || 7, 5, 9); if (!['a', 'b'].includes(settings.kidBy)) settings.kidBy = 'a';
settings.fov = clamp(+settings.fov || 70, 50, 100);
settings.adultH = clamp(+settings.adultH || 160, 140, 190);
if (!['summer', 'equinox', 'winter'].includes(settings.season)) settings.season = 'equinox';
if (!['ceramic', 'metal', 'stucco'].includes(settings.siding)) settings.siding = 'ceramic';
let hourHold = null;   // 照明の画面で夜にしているあいだの、元の時刻
const saveSettings = () => store.set('settings', hourHold === null ? settings : { ...settings, hour: hourHold });
if (!lookOf({ lights: settings.lights }).lights) settings.lights = 'std';
if (!TINTS[settings.lampK]) settings.lampK = 'warm';

let memos = store.get('memos', []);
memos = Array.isArray(memos) ? memos.filter((m) => m && typeof m.text === 'string' && isFinite(m.x + m.y + m.z + m.px + m.pz + m.pfeet)) : [];
// 色は図面の版ごとに持つ（図面の壁の並びが変わると、番号がずれて別の壁に色が付くため）
let paints = store.get('paints.' + PLAN_ID, null) || store.get('paints', {});
if (!paints || typeof paints !== 'object' || Array.isArray(paints)) paints = {};
const savePaints = () => store.set('paints.' + PLAN_ID, paints);
let edits = store.get('edits', null);
if (!edits || edits.plan !== PLAN_ID || !edits.win || typeof edits.win !== 'object' || !Array.isArray(edits.added)) edits = { plan: PLAN_ID, win: {}, added: [] };
const okPanes = (p) => Array.isArray(p) && p.length > 0 && p.every((q) => Array.isArray(q) && isFinite(q[0] + q[1]));
edits.added = edits.added.filter((a) => a && walls[a.wall] && isFinite(a.a + a.b) && okPanes(a.panes));
for (const k of Object.keys(edits.win)) { const e = edits.win[k]; if (!e || !(e.del || (isFinite(e.a + e.b) && okPanes(e.panes)))) delete edits.win[k]; }
splitOld(edits, walls);
const saveEdits = () => store.set('edits', edits);
const measures = [];
let mode = 'walk';

/* ---------- three.js ---------- */
const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 400);
camera.rotation.order = 'YXZ';
const fx = createFx(renderer);   // 隅の暗がり・にじみ・明るさの圧縮（js/fx.js）

// 明るさは実際の比に近づける：直射は空の明かりの数倍、室内は外より暗い。
// そのままでは外が白く飛ぶか室内が暗く沈むので、目が慣れるのと同じように、いる場所で全体の明るさ（露出）を変える
const LIGHT = { sun: 6, sky: 1.7, env: 1.5, hemi: 0.9, indoor: 0.85, expIn: 0.85, expOut: 0.36, expOver: 0.29 };
let sunLow = 1;   // 太陽の高さ（0=朝夕、1=日が高い）
let exposure = LIGHT.expOut;

// 空（球の内側）。同じ空を小さく描いて、映り込みと全体の明るさ（環境光）にも使う
const sky = createSky(300); scene.add(sky.mesh); sky.uniforms.uGain.value = LIGHT.sky;
const sunDir = new THREE.Vector3(0, 1, 0);
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene(), envSky = createSky(50);
envSky.uniforms.uEnv.value = 1; envSky.uniforms.uGain.value = LIGHT.env; envScene.add(envSky.mesh);
installDay();   // 室内の面を「電気をつけない明るさ」で描けるようにする
let envRT = null, envTimer = 0;
function bakeEnv() {
  envTimer = 0; dirty = true;
  envSky.uniforms.uSun.value.copy(sunDir);
  const rt = pmrem.fromScene(envScene, 0.03);
  scene.environment = rt.texture;
  if (envRT) envRT.dispose();
  envRT = rt;
}
scene.fog = new THREE.FogExp2(0xdfe9f5, 0.0065);   // 遠くほど空の色に溶ける（距離の手がかり）
// 空と地面からの照り返し（下からの色は、天井や軒の裏の明るさになる）
const hemi = new THREE.HemisphereLight(0xf1f3fa, 0xd9cdbb, LIGHT.hemi); scene.add(hemi);
// 影を落とさない弱い光を2方向から当て、壁の向きごとに明るさを変える（白い面どうしの境目が見えるように）
const fillA = new THREE.DirectionalLight(0xfff6ea, 0); fillA.position.set(-0.55, 0.5, -0.8);
const fillB = new THREE.DirectionalLight(0xeaf1ff, 0); fillB.position.set(0.75, 0.3, 0.45);
scene.add(fillA, fillB);
const sun = new THREE.DirectionalLight(0xfff4e2, LIGHT.sun);
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.03;
const sc = sun.shadow.camera; sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 160;
scene.add(sun, sun.target);
sun.target.position.set(W / 2, 3, D / 2);

// 質感の画像は、PC のきれいな表示だけ等倍。スマホと軽い表示は半分の細かさ（メモリを4分の1にする）
TEX.configure?.({ scale: settings.quality === 'high' && !touch ? 1 : 0.5, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
const std = (o) => new THREE.MeshStandardMaterial(o);
/** 質感の一式（色・凹凸・つや）を材料の指定に直す */
const tx = (v, extra) => ({ ...(v && v.isTexture ? { map: v } : v), ...extra });
// 屋外の面の材料。これ以外（室内の面）は、空からの明かりを弱く受ける（applyIndoor）
const OUTSIDE = new Set();
const out = (m) => { OUTSIDE.add(m); return m; };
const wallSet = tx(TEX.wallpaper());
const SIDING = {
  ceramic: out(std(tx(TEX.sidingCeramic('#e4e0d7')))),
  metal: out(std(tx(TEX.sidingMetal('#4b5159')))),
  stucco: out(std(tx(TEX.stucco ? TEX.stucco('#e9e4d8') : TEX.plain('#e9e4d8', 16, 2, 0.6)))),
  kmew: out(std({})),   // 選んだ KMEW の外壁材。中身は applyParts が入れる
};
const MAT = {
  wall: std({ ...wallSet }),
  ceil: std({ ...wallSet, color: 0xfcfcfa }),
  wood: std(tx(TEX.flooring('#c8a379'))),
  fl0: std({}), fl1: std({}), fl2: std({}),   // 各階の床。中身は applyFloor が入れる
  tile: std(tx(TEX.tiles('#a09f9a', 0.3))),
  bath: std(tx(TEX.tiles('#c9d0d4', 0.1, '#aeb6ba'))),
  ground: out(std(tx(TEX.concrete ? TEX.concrete('#9c9b96') : TEX.plain('#8d8d89', 22, 2, 1.2)))),
  lot: out(std(tx(TEX.concrete ? TEX.concrete('#b9b6ad') : TEX.plain('#b9b6ad', 18, 2, 0.8)))),
  road: out(std(tx(TEX.asphalt ? TEX.asphalt('#55585c') : TEX.plain('#55585c', 20, 2, 1.5)))),
  roof: out(std(tx(TEX.roofing ? TEX.roofing('#55595f') : TEX.plain('#55595f', 10, 1, 1)))),
  roofEdge: out(std({ color: 0x55595f, roughness: 0.55, metalness: 0.2 })),   // 屋根の端の板金
  roofFlat: out(std(tx(TEX.concrete ? TEX.concrete('#a3a29d') : TEX.plain('#a3a29d', 10, 1, 1)))),   // 近所の建物の屋上（形は平らな箱なので、陸屋根の色にする）
  frame: std({ color: 0xf4f4f1, roughness: 0.5 }),
  frameSel: std({ color: 0xff8f00, roughness: 0.5, emissive: 0x663300 }),
  glass: out(std({ color: 0x1c2428, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.38, depthWrite: false, envMapIntensity: 1.0 })),
  door: std(tx(TEX.woodgrain('#c9ae8c'))),
  doorEnt: out(std(tx(TEX.woodgrain('#5a4636')))),
  doorSound: std({ color: 0xe9e7e2, roughness: 0.6 }),
  dGroove: std({ color: 0x000000, roughness: 0.9, transparent: true, opacity: 0.45, depthWrite: false }), dBlack: std({ color: 0x1b1c1e, roughness: 0.45 }), dWhite: std({ color: 0xf6f2e8, roughness: 0.5 }),
  dGlass: std({ color: 0xdfe9ee, roughness: 0.22 }),   // ドアのガラス（くもり）
  doorBath: std({ color: 0xf1f3f4, roughness: 0.4 }),   // 浴室のドアはユニットバスの部材（白い樹脂）
  trim: std({ color: 0xf1efea, roughness: 0.6 }),
  doorTrim: std({ color: 0xf1efea, roughness: 0.6, side: THREE.DoubleSide, shadowSide: THREE.FrontSide }),   // 両面を描く：角のごく細い隙間から、後ろの壁の白が透けないように
  handle: std({ color: 0xd9dcdf, roughness: 0.25, metalness: 0.9 }),
  dark: std({ color: 0x2b2d30, roughness: 0.6 }),
  cap: out(std({ color: 0x3b434c, roughness: 0.9 })),   // 俯瞰で切った壁の切り口
  cab: std({ color: 0xe0dacd, roughness: 0.7 }), white: std({ color: 0xffffff, roughness: 0.4 }), furn: std({ color: 0x8fa3b5, roughness: 0.8 }),
  stair: std({ ...tx(TEX.woodgrain('#b99468')), side: THREE.DoubleSide }),
  rail: std(tx(TEX.woodgrain('#9a7550'))),
};
// ---- デザインの型（外壁と内装をまとめて変える）----
// siding: [外壁の種類, 色]。wall・ceil は壁紙の色み。wood は家具の木（明・中・濃）
const STYLES = [
  { id: 'natural', label: 'ナチュラル', note: '白い外壁・明るいオークの床', siding: ['ceramic', '#e4e0d7'], roof: '#55595f', ent: '#5a4636', wall: '#ffffff', ceil: '#fcfcfa', floor: '#c8a379', door: '#c9ae8c', stair: '#b99468', rail: '#9a7550', trim: '#f1efea', frame: '#f4f4f1', cab: '#f2efe9', wood: ['#c9a779', '#a67c52', '#5f4330'], fabric: '#8c9299', tile: '#a09f9a' },
  { id: 'nordic', label: '北欧ホワイト', note: '白い塗り壁・白木の床・白い建具', siding: ['stucco', '#f1efe9'], roof: '#70757b', ent: '#b78f62', wall: '#ffffff', ceil: '#ffffff', floor: '#dcc8a6', door: '#f0eee8', stair: '#dcc6a2', rail: '#cdb48c', trim: '#f6f5f1', frame: '#f6f6f3', cab: '#f7f6f2', wood: ['#dcc49c', '#c4a577', '#8a6a4a'], fabric: '#aab4b8', tile: '#c2c1bb' },
  { id: 'mono', label: 'モダン・モノトーン', note: '黒い金属の外壁・グレーの床・黒い建具', siding: ['metal', '#33373c'], roof: '#2e3135', ent: '#25272a', wall: '#f7f7f6', ceil: '#fbfbfa', floor: '#a59c90', door: '#45464a', stair: '#6e665d', rail: '#2f3033', trim: '#e9e9e7', frame: '#2b2d30', cab: '#dcdcda', wood: ['#8f8377', '#5d544c', '#2f2c2a'], fabric: '#55595f', tile: '#6f7073' },
  { id: 'wa', label: '和モダン', note: '生成りの塗り壁・濃い木の床と建具', siding: ['stucco', '#dcd3c1'], roof: '#3a3d40', ent: '#5b3f2b', wall: '#f6f0e3', ceil: '#f4eee2', floor: '#9c7250', door: '#8a6342', stair: '#8f6846', rail: '#6b4a32', trim: '#8a6342', frame: '#4a3a2e', cab: '#d9ccb4', wood: ['#a67c52', '#7d5a3c', '#4a3324'], fabric: '#7d8068', tile: '#8b8a84' },
  { id: 'vintage', label: 'ヴィンテージ', note: '紺の金属の外壁・ウォルナットの床・濃い造作', siding: ['metal', '#2f3b4a'], roof: '#33373c', ent: '#6b4a32', wall: '#f3f0ea', ceil: '#f8f6f1', floor: '#7d5a3f', door: '#5f4330', stair: '#6f4f38', rail: '#2f3033', trim: '#e6e1d8', frame: '#33363a', cab: '#4d5258', wood: ['#8a6444', '#5f4330', '#3a2a20'], fabric: '#6f5a48', tile: '#77736c' },
  { id: 'greige', label: 'グレージュ', note: 'グレージュの外壁・くすんだ木の床・落ち着いた造作', siding: ['ceramic', '#b9b1a4'], roof: '#4d4f52', ent: '#4a4038', wall: '#f1ede6', ceil: '#f8f6f2', floor: '#bda88c', door: '#d3c4ab', stair: '#b39d80', rail: '#8f7a60', trim: '#ebe6dd', frame: '#e9e6df', cab: '#cfc7ba', wood: ['#bfa888', '#9a8468', '#5f5245'], fabric: '#a39a8c', tile: '#a8a49b' },
];
const styleNow = { ...STYLES[0], wood: [...STYLES[0].wood], siding: [...STYLES[0].siding] };   // いま材料に入っている色
const sidingC = { ceramic: '#e4e0d7', metal: '#4b5159', stucco: '#e9e4d8' };   // 外壁の種類ごとの、いまの色
const SIDING_TEX = { ceramic: TEX.sidingCeramic, metal: TEX.sidingMetal, stucco: TEX.stucco || ((c) => TEX.plain(c, 16, 2, 0.6)) };
/** 材料の質感を、色を変えて作り直す（材料そのものは同じなので、使っている面はそのまま変わる） */
function retex(m, set) {
  const old = [m.map, m.normalMap, m.roughnessMap, m.metalnessMap];
  Object.assign(m, tx(set)); m.needsUpdate = true;
  for (const t of old) if (t && ![m.map, m.normalMap, m.roughnessMap, m.metalnessMap].includes(t)) t.dispose();
}
/** 色を選んでいないドアの材料を、デザインの型の色にする */
let doorNow = STYLES[0].door;
function applyDoor() {
  const st = STYLES.find((q) => q.id === settings.style) || STYLES[0];
  if (doorNow !== st.door) { retex(MAT.door, TEX.woodgrain(st.door)); doorNow = st.door; }
  MAT.doorTrim.color.set(st.trim);
}
const doorMats = new Map();
/** 選んだ色（skism・lmove の戻り値）の材料。frame: 枠に使う（両面を描く） */
function doorMat(q, frame) {
  const k = q.series + q.code + (frame ? 'f' : '');
  if (!doorMats.has(k)) {
    const m = q.kind === 'wood' ? std(tx(TEX.woodgrain(q.color))) : q.kind === 'matte' ? std(tx(TEX.plain(q.color, 8, 2, 0.6)))
      : std({ color: new THREE.Color(q.color), roughness: { gloss: 0.12, metal: 0.38, solid: 0.5 }[q.kind], metalness: q.kind === 'metal' ? 0.6 : 0 });
    if (frame) { m.side = THREE.DoubleSide; m.shadowSide = THREE.FrontSide; }
    if (q.series === 'L') out(m); else m.envMapIntensity = LIGHT.indoor;
    doorMats.set(k, m);
  }
  return doorMats.get(k);
}
/** そのドアの色と形。1枚ずつの指定が無ければ、全部のドアの指定に従う。その色に無い形は、飾りなしにする */
function doorPick(id) {
  const e = settings.doorEach[id], q = skism(e ? e.c : settings.doorSk), s = e ? e.s : settings.doorShape;
  return { q, shape: shapeOf(shapesOf(q?.code).includes(s) ? s : 'FF'), own: !!e };
}
function entPick() { const e = entOf(settings.entShape); return e && { e, q: lmove(e.colors.includes(settings.entColor) ? settings.entColor : e.colors[0]) }; }
/** その階の床材。選んでいなければ null（デザインの型の床） */
const floorPick = (L) => { const k = settings['floor' + (L + 1)]; return floorOf(k === 'same' ? settings.floorSk : k); };
let stairNow = STYLES[0].stair;
/** 選んだ床材を、各階の床と階段に入れる */
function applyFloor() {
  const keep = new Set([MAT.wood.map]);
  for (const L of [0, 1, 2]) {
    const q = floorPick(L), m = MAT['fl' + L], key = q ? q.key : 'std';
    if (q ? m.userData.key !== key : m.map !== MAT.wood.map) Object.assign(m, q ? tx(TEX.flooring(q.color, q.look)) : { map: MAT.wood.map, normalMap: MAT.wood.normalMap, normalScale: MAT.wood.normalScale, roughnessMap: MAT.wood.roughnessMap, roughness: MAT.wood.roughness });
    m.userData.key = key; m.needsUpdate = true; keep.add(m.map);
  }
  TEX.dropFlooring(keep);
  // 階段：選んだ商品 → 2階の床の色 → デザインの型、の順に決める
  const p = stairOf(settings.stairSk), q = settings.floorStair && floorPick(1), c = p ? p.color : q ? q.color : styleOf().stair, key = c + (p?.stone ? ' stone' : '');
  if (stairNow !== key) { retex(MAT.stair, p?.stone ? TEX.concrete(c) : TEX.woodgrain(c)); stairNow = key; }
}
const styleOf = () => STYLES.find((e) => e.id === settings.style) || STYLES[0];
let roofNow = 'std' + STYLES[0].roof, railNow = 'std' + STYLES[0].rail;
/** 選んだ外壁材・屋根材・手すりを入れる。選んでいなければ、デザインの型の色 */
function applyParts() {
  const w = sidingOf(settings.extSk), r = roofOf(settings.roofSk), h = railOf(settings.railSk), st = styleOf(), rk = (r ? r.code : 'std') + (r || { color: st.roof }).color, hk = (h ? h.code : 'std') + (h || { color: st.rail }).color, K = SIDING.kmew;
  if (w && K.userData.key !== w.code) { Object.assign(K, tx(TEX.sidingKmew(w.color, w.prod.pat))); K.userData.key = w.code; K.needsUpdate = true; TEX.dropFlooring(new Set([K.map]), 'kmew'); }
  if (roofNow !== rk) { retex(MAT.roof, { metalnessMap: null, metalness: 0, ...(r ? TEX.slate(r.color) : TEX.roofing(st.roof)) }); MAT.roofEdge.color.set(r ? r.color : st.roof); roofNow = rk; }
  if (railNow !== hk) { retex(MAT.rail, h?.solid ? TEX.plain(h.color, 4, 1, 0.6) : TEX.woodgrain(h ? h.color : st.rail)); railNow = hk; }
}
/** デザインの型を当てる。変わった所だけ作り直す */
function applyStyle(id) {
  const st = STYLES.find((q) => q.id === id) || STYLES[0], now = styleNow, K = kitMod?.M;
  const tex = (key, m, make) => { if (now[key] !== st[key]) { retex(m, make(st[key])); now[key] = st[key]; } };
  const tint = (key, m) => { if (m && now[key] !== st[key]) { m.color.set(st[key]); now[key] = st[key]; } };
  tex('floor', MAT.wood, TEX.flooring); tex('ent', MAT.doorEnt, TEX.woodgrain);
  tex('tile', MAT.tile, (c) => TEX.tiles(c, 0.3));
  tint('wall', MAT.wall); tint('ceil', MAT.ceil); tint('trim', MAT.trim); tint('frame', MAT.frame); tint('cab', MAT.cab);
  if (K) { K.cab.color.set(st.cab); K.fabricGray.color.set(st.fabric); [K.wood, K.woodMid, K.woodDark].forEach((m, i) => m.color.set(st.wood[i])); }
  const [kind, c] = st.siding;
  if (sidingC[kind] !== c) { retex(SIDING[kind], SIDING_TEX[kind](c)); sidingC[kind] = c; }
  settings.siding = kind; settings.style = st.id; applyDoor(); applyFloor(); applyParts();
}
const FACADES = ['#d9d4c8', '#c7c2b8', '#e6e3dc', '#b9b1a4', '#a7adb3', '#d6c9b4', '#8f8a84'].map((c) => out(std(tx(TEX.facade(c)))));
const paintCache = new Map();
/** 塗った色の材料。outside: 外壁の面（空からの明かりをそのまま受ける） */
function matFor(color, double, outside) {
  const k = color + (double ? 'd' : '') + (outside ? 'o' : '');
  if (!paintCache.has(k)) {
    const m = std({ ...wallSet, color: new THREE.Color(color), side: double ? THREE.DoubleSide : THREE.FrontSide });
    if (outside) out(m); else m.envMapIntensity = LIGHT.indoor;
    paintCache.set(k, m);
  }
  return paintCache.get(k);
}
/** 扉・天板など、なめらかな面の材料。'wood:#rrggbb' は木目、'steel:#rrggbb' はステンレス */
function matPart(v) {
  const k = 'part ' + v;
  if (!paintCache.has(k)) {
    const [kind, c] = v.includes(':') ? v.split(':') : ['', v];
    const m = kind === 'wood' ? std(tx(TEX.woodgrain(c))) : std({ color: new THREE.Color(c), roughness: kind === 'steel' ? 0.35 : 0.5, metalness: kind === 'steel' ? 0.85 : 0 });
    m.envMapIntensity = LIGHT.indoor; paintCache.set(k, m);
  }
  return paintCache.get(k);
}
/** 室内の面は、空からの明かりを弱く受ける（窓から入るぶんだけ、のつもりの近似） */
function applyIndoor(root) {
  root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.isMeshStandardMaterial && !OUTSIDE.has(m)) m.envMapIntensity = LIGHT.indoor; });
}

/** 面に、実寸（メートル）で質感を貼るための座標を付ける */
function worldUV(geo, ox, oy, oz) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + ox, y = p.getY(i) + oy, z = p.getZ(i) + oz;
    if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, z, x);
    else if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, z, y);
    else uv.setXY(i, x, y);
  }
}

/* ---------- 建物の組み立て ---------- */
// 変わらないもの（床・階段・設備・家具・周辺）は1回だけ作り、窓を変えたときは壁だけ作り直す
const world = new THREE.Group(); scene.add(world);
let lightOpen = false;   // 照明の画面を開いているか
let lightL = 1, lampSel = -1, lampList = [];
const lampGroup = new THREE.Group(); world.add(lampGroup);
const lampRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1565c0, toneMapped: false }));
lampRing.visible = false; world.add(lampRing);
const stuffGroup = new THREE.Group();   // 暮らしの持ち物（靴・服・おもちゃなど。家具と一緒に出す）
const staticGroup = new THREE.Group(), furnGroup = new THREE.Group(), siteGroup = new THREE.Group(), bldgGroup = new THREE.Group();
siteGroup.add(bldgGroup);
let wallGroup = new THREE.Group();
world.add(staticGroup, wallGroup, siteGroup); staticGroup.add(furnGroup); world.add(stuffGroup);
const ST = { col: [], pick: [], map: [[], [], []] };   // 変わらないもの
let WL = { col: [], pick: [], map: [[], [], []] };     // 壁
let cur = ST, curParent = staticGroup;
let colliders = [], pickables = [], doors = [];
const doorAmt = {};      // 開き具合を作り直しのあとも保つ
let selWin = null;       // 選択中の窓の id
let shadowDirty = true;
// 俯瞰（上から見る）。viewL: 見せる階（0〜2。3 は屋根まで全部）。curLv: いま作っている物の階
let overhead = false, viewL = 3, curLv = 0;
const orbit = { az: 0.6, pol: 0.7, dist: 17, tx: W / 2, tz: D / 2, ty: 1 };   // tx,tz,ty: 見ている点
let orbitGoal = null;    // ボタンで動かすときの行き先（なめらかに寄せる）
const CUT_H = 1.2;       // 俯瞰で壁を切る高さ（床から）
let wallsCut = -1;       // いまの壁が、どの階で切って建ててあるか（-1: 切っていない）
const cutLevel = () => (overhead && !sunOpen && settings.cut && viewL < 3 && mode !== 'window' ? viewL : -1);
let dirty = true;        // 描き直しが要る
const invalidate = () => { dirty = true; };

function box(x0, x1, y0, y1, z0, z1, mat, o = {}) {
  const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  worldUV(geo, cx, cy, cz);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(cx, cy, cz);
  Object.assign(m.userData, o.ud || {});
  m.userData.def = mat;
  m.userData.lv = curLv;
  m.castShadow = o.cast !== false; m.receiveShadow = o.receive !== false;
  (o.parent || curParent).add(m);
  if (o.pick !== false) cur.pick.push(m);
  if (o.collide !== false) cur.col.push({ x0, x1, y0, y1: o.colY1 ?? y1, z0, z1, g: o.g || 'fix' });
  return m;
}

/** 直方体の上（と下）の面を、屋根の勾配に合わせて傾ける。lift: 屋根の裏からの高さ */
function slant(m, top, bottom) {
  const p = m.geometry.attributes.position, o = m.position;
  for (let i = 0; i < p.count; i++) { const d = p.getY(i) > 0 ? top : bottom; if (d != null) p.setY(i, roofY(p.getX(i) + o.x, p.getZ(i) + o.z) + d - o.y); }
  m.geometry.computeVertexNormals(); m.geometry.boundingBox = m.geometry.boundingSphere = null;
  if (m.geometry.attributes.uv) worldUV(m.geometry, o.x, o.y, o.z);
  return m;
}
function buildRoof(s, i) {
  curLv = 3;
  const R1 = MAT.roof, R2 = MAT.roofEdge, over = 0.05;   // 軒の出（仮）
  const m = slant(box(s.x0 - over, s.x1 + over, s.y0, s.y1, s.z0 - over, s.z1 + over, [R2, R2, R1, MAT.ceil, R2, R2], { ud: { name: s.name, paintKey: 's' + i, faces: true, sidingFaces: [] }, collide: false }), s.y1 - s.y0, 0);
  // 屋根の筋（はぜ）は水の流れる向きに沿わせ、スレートは低い側から高い側へ段を重ねる（縦の座標が、上るほど大きくなるようにする）
  const uv = m.geometry.attributes.uv, sn = 'sn'.includes(settings.roofHigh), up = 'nw'.includes(settings.roofHigh) ? -1 : 1;
  for (let k = 8; k < 12; k++) { const a = uv.getX(k), b = uv.getY(k); if (sn) uv.setXY(k, b, a * up); else uv.setXY(k, a, b * up); }
}
function buildSlab(s, i) {
  if (s.top === 'roof') { buildRoof(s, i); return; }
  if (s.top === 'ground') {
    // 地面は当たり判定だけ広く取り、見た目は周辺の作りに任せる
    cur.col.push({ x0: -200, x1: 200, y0: s.y0, y1: s.y1, z0: -200, z1: 200, g: 'fix' });
    return;
  }
  // 床は「その面を床にする階」に属する（上の階の床＝下の階の天井は、下の階を見るときに隠す）
  curLv = s.top === 'attic' ? 3 : s.y1 > FL[2] - 0.01 ? 2 : s.y1 > FL[1] - 0.01 ? 1 : 0;
  const top = s.top === 'wood' ? MAT['fl' + curLv] : MAT[s.top] || MAT.wood;
  const side = s.top === 'tile' ? MAT.tile : siding();
  const k = 0.001;   // 側面を 1mm 引っ込め、壁の面と同じ平面に重ならないようにする
  // 同じ高さの床が隣にある辺は、引っ込めない（引っ込めると、継ぎ目に下の色が線になって見える）
  const next = (ax, v) => (slabs.some((q) => q !== s && q.top === s.top && q.y1 === s.y1 && (ax === 'x' ? (q.x0 === v || q.x1 === v) && q.z0 < s.z1 && q.z1 > s.z0 : (q.z0 === v || q.z1 === v) && q.x0 < s.x1 && q.x1 > s.x0)) ? 0 : k);
  const m = box(s.x0 + next('x', s.x0), s.x1 - next('x', s.x1), s.y0, s.y1, s.z0 + next('z', s.z0), s.z1 - next('z', s.z1), [side, side, top, MAT.ceil, side, side], { ud: { name: s.name, paintKey: s.key || 's' + i, faces: true, sidingFaces: s.top === 'tile' ? [] : [0, 1, 4, 5] }, collide: false });
  cur.col.push({ x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1, z0: s.z0, z1: s.z1, g: 'fix' });
  return m;
}
const siding = () => (sidingOf(settings.extSk) ? SIDING.kmew : SIDING[settings.siding] || SIDING.ceramic);

/** 図面の開口に、端末に保存した窓の変更を重ねたもの */
function effOps(wi) {
  const w = walls[wi], out = [];
  (w.ops || []).forEach((op, oi) => {
    const id = `w${wi}o${oi}`;
    if (op.kind === 'win') {
      const e = edits.win[id];
      if (e && e.del) return;
      out.push({ ...op, ...(e ? { a: e.a, b: e.b, panes: e.panes } : {}), id, edited: !!e });
    } else out.push({ ...op, id });
  });
  edits.added.filter((a) => a.wall === wi).forEach((a) => out.push({ kind: 'win', a: a.a, b: a.b, panes: a.panes, name: a.name, id: a.id, added: true }));
  return out.sort((p, q) => p.a - q.a);
}

/** 直交する壁がぶつかる位置。ここで壁を区切り、部屋ごとに色を塗れるようにする */
function cutsOf(wi) {
  const w = walls[wi], cs = [];
  walls.forEach((o, oi) => {
    if (oi === wi || o.L !== w.L || o.dir === w.dir) return;
    if ((o.y0 === 0) !== (w.y0 === 0)) return;   // 駐輪スペースの壁（地盤面から立つ）は別扱い
    if (o.at > w.a + 0.05 && o.at < w.b - 0.05 && w.at >= o.a - E - 0.01 && w.at <= o.b + E + 0.01) cs.push(o.at);
  });
  return [...new Set(cs)].sort((a, b) => a - b);
}

/** 外壁の、室内側の面の番号と外側の面の番号 */
function wallFaces(w) {
  const pos = w.dir === 'v' ? 0 : 4, neg = pos + 1;
  if (!w.ext) return { inner: [pos, neg], outer: [] };
  if (w.y0 === 0) return { inner: [], outer: [pos, neg] };
  const innerPos = w.dir === 'v' ? w.at < W / 2 : w.at < D / 2;
  return innerPos ? { inner: [pos], outer: [neg] } : { inner: [neg], outer: [pos] };
}

/** 勾配天井の部屋を囲む壁か（s: 壁に沿った位置） */
const byVault = (w, s) => (w.dir === 'v' ? w.at >= VAULT.x0 - 0.01 && w.at <= VAULT.x1 + 0.01 && s > VAULT.z0 - E && s < VAULT.z1 + E
  : (w.at === VAULT.z0 || w.at === VAULT.z1) && s < VAULT.x1 + E);
function buildWall(w, wi) {
  const L = w.L, fl = FL[L];
  curLv = L;
  const base = w.y0 !== undefined ? w.y0 : fl;
  // 上の階に同じ位置の外壁があるときは、すき間なくつなぐ（階段の吹き抜けで外が見えないように）
  const above = L < 2 && w.ext && walls.some((o) => o.L === L + 1 && o.ext && o.dir === w.dir && o.at === w.at && o.a <= w.a && o.b >= w.b);
  const top = L < 2 ? FL[L + 1] + (above ? 0.001 : -0.01) : fl + CH[L];
  const cuts = cutsOf(wi);
  const secOf = (s) => cuts.filter((c) => c <= s).length;
  const faces = wallFaces(w);
  // 俯瞰で室内が見えるよう、見ている階の壁は低く切って建てる（当たり判定は元の高さのまま）
  const vTop = wallsCut === L ? fl + CUT_H : Infinity;
  const P = (s0, s1, y0, y1, mat, o) => {
    const yv = Math.min(y1, vTop), v = w.dir === 'v';
    const [x0, x1, z0, z1] = v ? [w.at - o.half, w.at + o.half, s0, s1] : [s0, s1, w.at - o.half, w.at + o.half];
    if (yv - y0 < 0.002) { if (o.collide !== false) cur.col.push({ x0, x1, y0, y1, z0, z1, g: 'fix' }); return null; }
    return box(x0, x1, y0, yv, z0, z1, mat, yv < y1 ? { ...o, colY1: y1 } : o);
  };
  const piece = (s0, s1, y0, y1, hidden) => {   // hidden: 直交する壁の中に埋まる部分（室内側の面は描かない）
    if (s1 - s0 < 0.002 || y1 - y0 < 0.002) return;
    const sec = secOf((s0 + s1) / 2);
    const mats = [0, 1, 2, 3, 4, 5].map((i) => (i === 2 && y1 > vTop ? MAT.cap : faces.inner.includes(i) ? MAT.wall : (w.ext ? siding() : MAT.wall)));
    const part = P(s0, s1, y0, y1, mats, {
      half: E, ud: { name: w.name, wallIdx: wi, isWall: true, wallL: L, paintKey: `w${wi}s${sec}`, faces: true, sidingFaces: w.ext ? [0, 1, 2, 3, 4, 5].filter((i) => !faces.inner.includes(i)) : [] },
    });
    // 3階の外壁と、勾配天井の部屋を囲む壁は、屋根の裏まで立ち上げる
    if (part && y1 === top && y1 <= vTop && L === 2 && (w.ext || byVault(w, (s0 + s1) / 2))) { slant(part, 0, null); cur.col[cur.col.length - 1].y1 += 1.2; }
    // 外壁の部品どうしの継ぎ目の面は描かない（重なっていて見えないのに、室内の角から外壁の色が透ける）。どこにも当たらない端だけ残す
    if (part && w.ext) { const v = w.dir === 'v', cut = [...(s0 > w.a - E + 0.002 ? [v ? 5 : 1] : []), ...(s1 < w.b + E - 0.002 ? [v ? 4 : 0] : [])]; part.geometry.groups = part.geometry.groups.filter((q) => !cut.includes(q.materialIndex)); }
    if (hidden) { if (part) part.geometry.groups = part.geometry.groups.filter((q) => !faces.inner.includes(q.materialIndex)); return part; }
    // 巾木（床から立つ部分の、室内側だけ）
    const b0 = Math.max(s0, w.baseFrom ?? -Infinity);   // baseFrom: 土間に面する部分には巾木を付けない
    if (y0 <= fl + 0.002 && y1 > fl + 0.1 && w.y0 !== 0 && s1 - b0 > 0.01) {
      for (const f of faces.inner) {
        const sgn = f % 2 === 0 ? 1 : -1, c = w.at + sgn * (E + 0.004);
        const o = { collide: false, pick: false, cast: false };
        if (w.dir === 'v') box(c - 0.004, c + 0.004, fl, fl + 0.06, b0, s1, MAT.trim, o);
        else box(b0, s1, fl, fl + 0.06, c - 0.004, c + 0.004, MAT.trim, o);
      }
    }
    return part;
  };
  /** door0・door1: 端がドアの枠に隠れるか。隠れる端の面は描かない（真横に近い向きで見ると、濃い色の枠の上に壁の白が点々と出るため） */
  const solid = (s0, s1, door0, door1) => {
    if (s1 - s0 < 0.002) return;
    const pts = [s0, ...cuts.filter((c) => c > s0 + 0.01 && c < s1 - 0.01), s1];
    // 隣の区画とは 1mm 重ねる（ぴったり突き合わせると、計算の誤差で継ぎ目から向こうが点々と透ける）
    for (let i = 0; i < pts.length - 1; i++) {
      const part = piece(pts[i] - (i > 0 ? 0.001 : 0), pts[i + 1], base, top), v = w.dir === 'v', off = [];
      if (door0 && i === 0) off.push(v ? 5 : 1);
      if (door1 && i === pts.length - 2) off.push(v ? 4 : 0);
      if (part && off.length) part.geometry.groups = part.geometry.groups.filter((q) => !off.includes(q.materialIndex));
    }
    shape(L, 'wall', w, s0, s1, E);
  };
  // 端の納まり。直交する壁に突き当たる端は、その壁の厚みの真ん中で止める（向こうの面の近くまで伸ばすと、真横に近い角度で室内の白が点線になって透ける）。
  // 角では、東西に長い壁（h）が角まで通り、埋まる部分だけ別の部品にする。どこにも当たらない端は、壁の厚みぶん伸ばす
  const tail = (s) => {
    const o = walls.filter((q) => q.L === L && q.dir !== w.dir && Math.abs(q.at - s) < 0.01 && q.a < w.at + 0.01 && q.b > w.at - 0.01 && (q.y0 ?? fl) <= base + 0.001 && !effOps(walls.indexOf(q)).some((p) => p.a < w.at + E && p.b > w.at - E));
    if (o.some((q) => w.dir === 'v' || (q.a < w.at - 0.01 && q.b > w.at + 0.01))) return 0;
    return o.length ? 1 : 2;
  };
  const t0 = tail(w.a), t1 = tail(w.b), far = E - 0.001, HID = E - 0.02;
  if (t0 === 1 && w.ext) piece(w.a - far, w.a + HID, base, top, true);
  if (t1 === 1 && w.ext) piece(w.b - HID, w.b + far, base, top, true);
  let byDoor = false, at = w.a - (t0 && !(t0 === 1 && w.ext) ? far : 0);   // 端の面は 1mm 引っ込める（直交する壁の面と重ならないように）
  const ops = effOps(wi);
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    if (op.a < at - 0.002 || op.b <= op.a) continue;   // 重なった開口は建てない
    const hid = op.kind === 'door' ? 0.012 : 0;   // ドアの脇の壁は、端を枠の中に引っ込める
    solid(at, op.a - hid, byDoor, op.kind === 'door');
    if (op.kind === 'win') {   // 上下に並ぶ窓は、まとめて壁を組む
      const set = [op]; at = op.b;
      while (ops[i + 1]?.kind === 'win' && ops[i + 1].a < at + 0.01) { set.push(ops[++i]); at = Math.max(at, ops[i].b); }
      buildWindows(w, wi, set, base, top, piece, P); byDoor = false; continue;
    }
    else buildDoor(w, wi, op, base, top, piece, P, vTop);
    at = op.b + hid; byDoor = op.kind === 'door';
  }
  solid(at, w.b + (t1 && !(t1 === 1 && w.ext) ? far : 0), byDoor);
}

function shape(L, t, w, s0, s1, half) {
  cur.map[L].push(w.dir === 'v'
    ? { t, x0: w.at - half, x1: w.at + half, z0: s0, z1: s1 }
    : { t, x0: s0, x1: s1, z0: w.at - half, z1: w.at + half });
}

function buildWindows(w, wi, set, base, top, piece, P) {
  const fl = FL[w.L], span = (q) => [Math.max(base, fl + q[0]), Math.min(top, fl + q[1])], ok = ([y0, y1]) => y1 - y0 >= 0.05;
  // 壁：窓の左右の端で縦に区切り、区切りごとに窓の無い高さだけを建てる（上下の窓で幅や位置が違ってもよい）
  const xs = [...new Set(set.flatMap((o) => [o.a, o.b]))].sort((p, q) => p - q);
  for (let i = 0; i < xs.length - 1; i++) {
    const c = (xs[i] + xs[i + 1]) / 2; let y = base;
    for (const [y0, y1] of set.filter((o) => o.a < c && o.b > c).flatMap((o) => o.panes.map(span)).filter(ok).sort((p, q) => p[0] - q[0])) { piece(xs[i] - 0.001, xs[i + 1] + 0.001, y, y0); y = Math.max(y, y1); }
    piece(xs[i] - 0.001, xs[i + 1] + 0.001, y, top);
  }
  for (const op of set) {
    const ud = { name: op.name || '窓', wallIdx: wi, opId: op.id, isWin: true }, fm = op.id === selWin ? MAT.frameSel : MAT.frame;
    for (const [y0, y1] of op.panes.map(span).filter(ok)) {
      P(op.a, op.b, y0, y1, MAT.glass, { half: 0.008, ud, cast: false, receive: false });
      const f = 0.045, o = { half: E + 0.012, ud, collide: false };
      P(op.a, op.b, y0, y0 + f, fm, o); P(op.a, op.b, y1 - f, y1, fm, o);
      P(op.a, op.a + f, y0, y1, fm, o); P(op.b - f, op.b, y0, y1, fm, o);
      // 幅が 1m 以上の窓は、引違いの召し合わせ（中央の縦桟）を入れる
      if (!op.fix && op.b - op.a >= 1.0 && y1 - y0 > 0.5) { const c = (op.a + op.b) / 2; P(c - 0.025, c + 0.025, y0 + f, y1 - f, fm, { half: 0.025, ud, collide: false }); }
    }
    shape(w.L, 'win', w, op.a, op.b, 0.03);
  }
}

function buildDoor(w, wi, op, base, top, piece, P, vTop) {
  const fl = FL[w.L];
  const sill = op.sill || 0, head = op.head || DOOR_H;
  if (sill > 0) piece(op.a - 0.013, op.b + 0.013, base, fl + sill);
  piece(op.a - 0.013, op.b + 0.013, fl + head, top);
  const y0 = fl + sill, hgt = Math.min(head - sill - 0.01, vTop - fl - sill), width = op.b - op.a;
  const nm = op.name || 'ドア';
  const ent = nm.includes('玄関'), snd = nm.includes('防音'), pet = nm.includes('ペット');
  const room = !ent && !snd && !nm.includes('浴室'), pk = room && doorPick(op.id), ep = ent && entPick(), look = pk ? pk.shape : ep ? ep.e : null;
  const lm = ep ? doorMat(ep.q) : pk && pk.q ? doorMat(pk.q) : ent ? MAT.doorEnt : snd ? MAT.doorSound : room ? MAT.door : MAT.doorBath, th = snd ? 0.05 : 0.036;
  const ud = { name: nm, paintKey: 'd' + op.id };
  // 枠（左右と上）
  const fo = { half: E + 0.01, ud: { name: nm + 'の枠' }, collide: false };
  const fm = ep ? doorMat(ep.e.frame ? lmove(ep.e.frame) : ep.q, true) : room ? (pk.q && settings.doorTrim ? doorMat(pk.q, true) : MAT.doorTrim) : MAT.trim;
  P(op.a - 0.022, op.a, y0, y0 + hgt + 0.022, fm, fo); P(op.b, op.b + 0.022, y0, y0 + hgt + 0.022, fm, fo);
  P(op.a, op.b, y0 + hgt, y0 + hgt + 0.022, fm, fo);
  const d = { id: op.id, L: w.L, parts: [], cx: w.dir === 'v' ? w.at : (op.a + op.b) / 2, cz: w.dir === 'v' ? (op.a + op.b) / 2 : w.at };
  const phi = (vx, vz) => Math.atan2(-vz, vx);
  const part = (parent, sx, sy, sz, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); parent.add(m); return m; };
  /** 扉1枚（幅 lw）。原点は丁番の下端、+x が扉の先 */
  const makeLeaf = (lw) => {
    const geo = new THREE.BoxGeometry(lw, hgt, th); worldUV(geo, 0, 0, 0);
    if (look?.across) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i)); }   // 木目が横向きの形
    const m = new THREE.Mesh(geo, lm);
    m.position.set(lw / 2, hgt / 2, 0);
    Object.assign(m.userData, ud, { def: lm });
    m.castShadow = true; m.receiveShadow = true;
    cur.pick.push(m);
    if (look?.parts.length) for (const [key, g] of faceParts(look.parts, lw, hgt, th)) {
      const c = new THREE.Mesh(g, key === 'door' ? lm : MAT[{ groove: 'dGroove', black: 'dBlack', glass: 'dGlass', steel: 'handle', white: 'dWhite' }[key]]);
      c.userData.follow = key === 'door'; c.receiveShadow = true; m.add(c);
    }
    const hy = clamp(1.0 - sill, 0.2, hgt - 0.1) - hgt / 2;
    if (ent) { for (const s of [1, -1]) part(m, 0.03, ep ? 0.56 : Math.min(1.2, hgt * 0.6), 0.03, lw / 2 - (ep ? 0.05 : 0.09), 0, s * (th / 2 + 0.03), ep && ep.e.code !== 'L18' ? MAT.dBlack : MAT.handle); }
    else if (op.type === 'slide') { for (const s of [1, -1]) part(m, 0.03, 0.16, 0.006, lw / 2 - 0.05, hy, s * (th / 2 + 0.004), MAT.dark); }
    else { for (const s of [1, -1]) { part(m, 0.02, 0.02, 0.05, lw / 2 - 0.06, hy, s * (th / 2 + 0.025), MAT.handle); part(m, 0.12, 0.02, 0.02, lw / 2 - 0.11, hy, s * (th / 2 + 0.05), MAT.handle); } }
    if (pet && lw > 0.5) { for (const s of [1, -1]) part(m, 0.22, 0.26, 0.004, 0, -hgt / 2 + 0.2, s * (th / 2 + 0.009), MAT.dark); }
    return m;
  };
  const leaf = (hingeAt, closedDir, lw) => {
    const g = new THREE.Group();
    g.position.set(w.dir === 'v' ? w.at : hingeAt, y0, w.dir === 'v' ? hingeAt : w.at);
    g.add(makeLeaf(lw)); g.userData.lv = w.L; curParent.add(g);
    const pc = w.dir === 'v' ? phi(0, closedDir) : phi(closedDir, 0);
    const po = w.dir === 'v' ? phi(op.dir, 0) : phi(0, op.dir);
    let dp = po - pc; while (dp > Math.PI) dp -= 2 * Math.PI; while (dp < -Math.PI) dp += 2 * Math.PI;
    d.parts.push({ g, pc, dp });
  };
  if (hgt < 0.1) { /* 切った高さより上にある扉は作らない */ }
  else if (op.type === 'hinge') leaf(op.hinge === 'a' ? op.a : op.b, op.hinge === 'a' ? 1 : -1, width);
  else if (op.type === 'double') { leaf(op.a, 1, width / 2); leaf(op.b, -1, width / 2); }
  else if (op.type === 'slide') {
    const off = (op.side || 1) * (E + 0.03), dir = op.dir || 1;
    const g = new THREE.Group();
    // 引戸は、引く向きが扉の「元」側になるよう置く（取っ手は閉じる側の端）
    g.position.set(w.dir === 'v' ? w.at + off : (dir > 0 ? op.b : op.a), y0, w.dir === 'v' ? (dir > 0 ? op.b : op.a) : w.at + off);
    g.rotation.y = w.dir === 'v' ? phi(0, -dir) : phi(-dir, 0);
    g.add(makeLeaf(width)); g.userData.lv = w.L; curParent.add(g);
    d.parts.push({ g, axis: w.dir === 'v' ? 'z' : 'x', home: g.position[w.dir === 'v' ? 'z' : 'x'], travel: dir * (width - 0.03) });
  }
  doors.push(d);
  shape(w.L, 'door', w, op.a, op.b, 0.015);
}

function prism(tri, y0, y1, mat, ud) {
  const [A, B, C] = tri, v = [], uv = [];
  const p = (q, y, side) => { v.push(q[0], y, q[1]); uv.push(side ? q[0] + q[1] : q[1], side ? y : q[0]); };
  p(A, y1); p(C, y1); p(B, y1);
  p(A, y0); p(B, y0); p(C, y0);
  for (const [s, e] of [[A, B], [B, C], [C, A]]) { p(s, y0, 1); p(s, y1, 1); p(e, y1, 1); p(s, y0, 1); p(e, y1, 1); p(e, y0, 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  Object.assign(m.userData, ud, { def: mat, doubleSide: true, lv: curLv });
  m.castShadow = true; m.receiveShadow = true;
  curParent.add(m); cur.pick.push(m);
  return m;
}

function buildStair(s, si) {
  const { px, pz, S, winders } = STAIR;
  curLv = s.L;
  s.r = (s.top - s.base) / (s.n + winders + 1);
  s.td = (s.zEnd - pz) / s.n;
  const ud = { name: s.name, paintKey: 'st' + si };
  const edge = (th) => (th <= Math.PI / 4 + 1e-9 ? [px + S * Math.tan(th), pz - S] : [px + S, pz - S * Math.tan(Math.PI / 2 - th)]);
  const da = Math.PI / 2 / winders;
  for (let i = 0; i < winders; i++) {
    const h = s.base + (i + 1) * s.r;
    prism([[px, pz], edge(i * da), edge((i + 1) * da)], h - s.r, h, MAT.stair, ud);
  }
  for (let j = 0; j < s.n; j++) {
    const h = s.base + (winders + 1 + j) * s.r, z0 = pz + j * s.td;
    box(STAIR.x0, STAIR.x1, h - s.r, h, z0, z0 + s.td, MAT.stair, { ud, g: 'stair' });
    cur.map[s.L].push({ t: 'stair', x0: STAIR.x0, x1: STAIR.x1, z0, z1: z0 + s.td });
  }
  cur.map[s.L].push({ t: 'stair', x0: px, x1: px + S, z0: pz - S, z1: pz });
  // 手すり（東の壁側。位置と高さは仮）。太さと壁とのすき間は、永大 マルボ21 の値（直径35mm・すき間37mm）
  const rx = W - E - 0.0545, a = new THREE.Vector3(rx, s.base + winders * s.r + 0.75, pz - 0.1), b = new THREE.Vector3(rx, s.top + 0.75, s.zEnd + 0.15), Y1 = new THREE.Vector3(0, 1, 0);
  const rod = (p, q, r, mat) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, p.distanceTo(q), 16), mat); m.position.copy(p).lerp(q, 0.5); m.quaternion.setFromUnitVectors(Y1, q.clone().sub(p).normalize()); m.castShadow = true; m.userData.lv = s.L; curParent.add(m); return m; };
  const rail = rod(a, b, 0.0175, MAT.rail); cur.pick.push(rail);
  Object.assign(rail.userData, { name: '階段の手すり（永大 マルボ21 の太さ φ35。位置は仮。高さは段の先から 750mm）', rail: true });
  for (const q of [a, b]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.0175, 16, 10), MAT.rail); e.position.copy(q); e.userData.lv = s.L; curParent.add(e); rod(q, q.clone().setX(W - E), 0.0175, MAT.rail); }   // 端は壁へ曲げる（袖が引っかからない納まり）
  const nb = Math.max(2, Math.ceil(a.distanceTo(b) / 0.9));
  for (let i = 0; i < nb; i++) { const q = a.clone().lerp(b, (i + 0.5) / nb), w = q.clone().add(new THREE.Vector3(W - E - rx, -0.05, 0)); rod(q.clone().add(new THREE.Vector3(0, -0.016, 0)), w, 0.006, MAT.handle); rod(w.clone().add(new THREE.Vector3(-0.006, 0, 0)), w, 0.021, MAT.handle); }
}

/** 回り段の上にいるとき、その段の高さを返す */
function winderH(s, x, z) {
  const dx = x - STAIR.px, dn = STAIR.pz - z;
  if (dx < 0 || dx > STAIR.S || dn < 0 || dn > STAIR.S) return null;
  const i = Math.min(STAIR.winders - 1, Math.floor(Math.atan2(dx, dn) / (Math.PI / 2 / STAIR.winders)));
  return s.base + (i + 1) * s.r;
}

function buildThing(f, i, isFurn) {
  if (f.kind === 'loft') f = { ...f, h: settings.loftH };
  const y0 = f.base !== undefined ? f.base : FL[f.L];
  const parent = isFurn ? furnGroup : staticGroup;
  const g = isFurn ? 'furn' : 'fix';
  curLv = f.L;
  const make = f.kind && detailOf(f);
  let built = null;
  if (make) { try { built = make({ ...f, y0 }); } catch (e) { console.warn('細かい形を作れなかったので箱で置きます: ' + f.name, e); } }
  if (built) {
    built.updateMatrixWorld(true);
    const area = new Map(), sz = new THREE.Vector3();
    built.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.name = o.userData.name || f.name;
      o.userData.def = o.material;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      o.geometry.boundingBox.getSize(sz).multiply(sz.clone().setFromMatrixScale(o.matrixWorld));
      const big = Math.max(sz.x, sz.y, sz.z), a = sz.x * sz.y + sz.y * sz.z + sz.z * sz.x;
      // 取っ手・水栓などの小さい部品は影を落とさない（影の描画が軽くなる。見た目の差はほぼ無い）
      o.castShadow = !o.material.transparent && big > 0.12; o.receiveShadow = true;
      if (!Array.isArray(o.material) && !o.material.transparent && o.material.metalness < 0.5) area.set(o.material, (area.get(o.material) || 0) + a);
      cur.pick.push(o);
    });
    // いちばん広い面の材料（本体の色）だけ、色を塗れるようにする
    const main = [...area.entries()].sort((p, q) => q[1] - p[1])[0]?.[0];
    if (main) built.traverse((o) => { if (o.isMesh && o.material === main) o.userData.paintKey = (isFurn ? 'u' : 'f') + i; });
    // 部位の印がある物（キッチン・食器棚）は、扉・天板・パネルを別々に塗れるようにする。扉は元の番号のまま
    let parts = false; built.traverse((o) => { parts ||= !!o.userData.part; });
    if (parts) built.traverse((o) => {
      if (!o.isMesh) return; const p = o.userData.part;
      if (!p) { delete o.userData.paintKey; return; }
      o.userData.paintKey = (isFurn ? 'u' : 'f') + i + { door: '', top: 't', panel: 'p' }[p]; o.userData.smooth = true;
      o.updateMatrix(); const q = o.position; worldUV(o.geometry, q.x, q.y, q.z);
    });
    built.userData.lv = f.L;
    parent.add(built);
    if (f.kind === 'loft') {
      // 下をくぐれるように、床板・柱・はしごを分けて当たりを取る
      const z1 = f.z0 + 0.1, top = y0 + f.h, c = (x0, x1, z0, z2, a, b) => cur.col.push({ x0, x1, z0, z1: z2, y0: a, y1: b, g, loft: true });
      c(f.x0, f.x1, z1, f.z1, top - 0.12, top + 0.15);
      for (const x of [f.x0, f.x1 - 0.07]) for (const z of [z1, f.z1 - 0.07]) c(x, x + 0.07, z, z + 0.07, y0, top);
      c(f.x1 - 0.49, f.x1 - 0.09, f.z0, z1, y0, top); built.userData.loft = true;
    } else if (f.shape === 'oval') {
      // 楕円は細い短冊に分けて当たりを取る（四角い角の空いている所は通れる）
      const n = 12, cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2, rx = (f.x1 - f.x0) / 2, rz = (f.z1 - f.z0) / 2;
      for (let k = 0; k < n; k++) {
        const a = -1 + 2 * k / n, b = a + 2 / n, m = a < 0 && b > 0 ? 0 : Math.min(Math.abs(a), Math.abs(b)), hz = rz * Math.sqrt(1 - m * m);
        cur.col.push({ x0: cx + a * rx, x1: cx + b * rx, y0, y1: y0 + f.h, z0: cz - hz, z1: cz + hz, g });
      }
    } else cur.col.push({ x0: f.x0, x1: f.x1, y0, y1: y0 + f.h, z0: f.z0, z1: f.z1, g });
  } else {
    const mat = isFurn ? MAT.furn : (MAT[f.color] || MAT.cab);
    box(f.x0, f.x1, y0, y0 + f.h, f.z0, f.z1, mat, { ud: { name: f.name, paintKey: (isFurn ? 'u' : 'f') + i }, edges: true, parent, g });
  }
  cur.map[f.L].push({ t: isFurn ? 'furn' : 'fix', loft: f.kind === 'loft', oval: f.shape === 'oval', x0: f.x0, x1: f.x1, z0: f.z0, z1: f.z1 });
}

/* ---------- 周辺（地面・道路・近所の建物）---------- */
function inPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function flat(poly, y, mat, name) {
  const sh = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ShapeGeometry(sh); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i));
  const m = new THREE.Mesh(geo, mat); m.position.y = y; m.receiveShadow = true; m.userData.name = name;
  return m;
}
function buildSite() {
  const big = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), MAT.ground);
  big.rotation.x = -Math.PI / 2; big.position.set(W / 2, -0.002, D / 2); big.receiveShadow = true; big.userData.name = '地面';
  { const uv = big.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 400, uv.getY(i) * 400); }
  world.add(big); ST.pick.push(big);
  if (!SITE) return;
  if (SITE.lot) { const m = flat(SITE.lot, 0.004, MAT.lot, '敷地'); world.add(m); ST.pick.push(m); }
  for (const r of SITE.roads || []) { const m = flat(r.poly, 0.002, MAT.road, r.name || '道路'); siteGroup.add(m); ST.pick.push(m); }
  (SITE.buildings || []).forEach((b, i) => {
    const sh = new THREE.Shape(b.poly.map(([x, z]) => new THREE.Vector2(x, -z)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: b.h, bevelEnabled: false }); geo.rotateX(-Math.PI / 2);
    {
      // 押し出した形の側面は、そのままだと模様が上下逆で、角をまたいで窓が続く。高さを縦に、辺に沿った距離を横にして、
      // 1辺に窓の区画（1.8m）がちょうど整数個入るようにする
      const pos = geo.attributes.position, uv = geo.attributes.uv, side = geo.groups.find((q) => q.materialIndex === 1);
      const n = b.poly.length, near = (x, z, c) => Math.abs(x - c[0]) < 1e-3 && Math.abs(z - c[1]) < 1e-3;
      if (side) for (let t = side.start; t < side.start + side.count; t += 3) {
        const ix = (j) => (geo.index ? geo.index.getX(t + j) : t + j), v = [0, 1, 2].map(ix);
        for (let k = 0; k < n; k++) {
          const A = b.poly[k], B = b.poly[(k + 1) % n];
          if (!v.every((q) => near(pos.getX(q), pos.getZ(q), A) || near(pos.getX(q), pos.getZ(q), B))) continue;
          const len = Math.hypot(B[0] - A[0], B[1] - A[1]), span = Math.max(1, Math.round(len / 1.8)) * 1.8;
          for (const q of v) uv.setXY(q, near(pos.getX(q), pos.getZ(q), A) ? 0 : span, pos.getY(q));
          break;
        }
      }
      uv.needsUpdate = true;
    }
    const wallMat = b.color ? facadeFor(b.color) : FACADES[i % FACADES.length];
    const m = new THREE.Mesh(geo, [MAT.roofFlat, wallMat]);
    m.castShadow = true; m.receiveShadow = true;
    m.userData.name = b.name || `近所の建物（高さ約${Math.round(b.h)}m。形と高さは地図データから）`;
    bldgGroup.add(m); ST.pick.push(m);
  });
}
const facadeCache = new Map();
function facadeFor(color) { if (!facadeCache.has(color)) facadeCache.set(color, out(std(tx(TEX.facade(color))))); return facadeCache.get(color); }

function applyPaints() {
  const sd = siding();
  for (const m of pickables) {
    const ud = m.userData;
    if (!ud.paintKey) continue;
    const all = paints[ud.paintKey + '|*'];
    if (Array.isArray(ud.def)) {
      m.material = ud.def.map((d, i) => {
        if (d === MAT.cap) return d;   // 俯瞰で切った壁の切り口は塗らない
        const c = (ud.faces && paints[ud.paintKey + '|' + i]) || all;
        if (c) return matFor(c, false, !!(ud.sidingFaces && ud.sidingFaces.includes(i)));
        return ud.sidingFaces && ud.sidingFaces.includes(i) ? sd : d;
      });
    } else { m.material = all ? (ud.smooth ? matPart(all) : matFor(all, ud.doubleSide)) : ud.def; for (const c of m.children) if (c.userData.follow) c.material = m.material; }
  }
  shadowDirty = true;
}

function merge() {
  colliders = ST.col.concat(WL.col);
  pickables = ST.pick.concat(WL.pick);
}
const mapShapes = (L) => ST.map[L].concat(WL.map[L]);
/** いる場所に合わせて、俯瞰で見せる階を決める（外にいるときは屋根まで全部） */
function syncLevel() {
  const v = roomName() === '外' ? 3 : levelOf(player.feet);
  if (v === viewL) return;
  const was = viewL; viewL = v; applyCut();
  if (overhead && (was === 3) !== (v === 3)) fitView(was >= 0);   // 外と室内を行き来したら、全体が入るように合わせ直す
}
/** 俯瞰を、建物の全体が画面に入る位置と距離にする（縦長の画面では左右が入るまで離す。俯瞰の画角は縦 40°） */
function fitView(smooth) {
  const cw = canvas.clientWidth || window.innerWidth, ch = canvas.clientHeight || window.innerHeight, asp = cw / ch;
  const az = orbitGoal ? orbitGoal.az : orbit.az, pol = orbitGoal ? orbitGoal.pol : orbit.pol;
  // 画面に映る建物の横幅と縦幅（縦は傾きで縮み、建物の高さのぶん伸びる）から、両方が入る距離を出す
  const hx = W * Math.abs(Math.cos(az)) + D * Math.abs(Math.sin(az));
  const hy = (W * Math.abs(Math.sin(az)) + D * Math.abs(Math.cos(az))) * Math.cos(pol) + (viewL === 3 ? 9.5 : 3) * Math.sin(pol);
  const need = Math.max(hx / asp, hy) * 0.68 / Math.tan(20 * RAD);
  const g = { az, pol, tx: W / 2, tz: D / 2, dist: clamp(Math.max(viewL === 3 ? 22 : 6, need), 2.5, 90) };
  if (smooth) orbitGoal = g; else { orbitGoal = null; Object.assign(orbit, g); }
  invalidate();
}
const orbitTy = () => (viewL === 3 ? 4.5 : FL[Math.max(0, viewL)] + 1);
function clampOrbit() {
  const m = viewL === 3 ? 22 : 2;
  orbit.tx = clamp(orbit.tx, -m, W + m); orbit.tz = clamp(orbit.tz, -m, D + m);
  orbit.dist = clamp(orbit.dist, 2.5, 90); orbit.pol = clamp(orbit.pol, 0.03, 1.35);
}
/** 俯瞰のカメラを置く。az=水平の向き、pol=真上からの傾き、dist=距離、(tx,ty,tz)=見ている点 */
function placeOrbit() {
  const sp = Math.sin(orbit.pol);
  camera.position.set(orbit.tx + orbit.dist * sp * Math.sin(orbit.az), orbit.ty + orbit.dist * Math.cos(orbit.pol), orbit.tz + orbit.dist * sp * Math.cos(orbit.az));
  camera.lookAt(orbit.tx, orbit.ty, orbit.tz);
  camera.updateMatrixWorld(true);
}
/** 画面上の点が指している、見ている高さの水平面上の位置（空を指しているときは null） */
function groundPt(cx, cy) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const o = ray.ray.origin, d = ray.ray.direction;
  if (d.y > -0.04) return null;
  const t = (orbit.ty - o.y) / d.y;
  return t > 0 && t < orbit.dist * 4 ? { x: o.x + d.x * t, z: o.z + d.z * t } : null;   // 地平線の近くは1画素が何メートルにもなるので使わない
}
/** 俯瞰の操作を1回ぶん行う。画面上の点 (x0,y0) にあった床の点が、操作のあと (x1,y1) に来るように、見ている点をずらす */
function orbitMove(x0, y0, x1, y1, change) {
  orbitGoal = null;
  placeOrbit();
  const a = groundPt(x0, y0);
  if (change) { change(); clampOrbit(); placeOrbit(); }
  const b = a && groundPt(x1, y1);
  if (b) { orbit.tx += a.x - b.x; orbit.tz += a.z - b.z; }
  else if (x0 !== x1 || y0 !== y1) {
    // 空や地平線の近くをつかんだときは、画面上の動きを見ている点の高さでの距離に直して動かす
    const k = 2 * orbit.dist * Math.tan(20 * RAD) / (canvas.clientHeight || 1), dx = (x1 - x0) * k, dy = (y1 - y0) * k / Math.max(0.35, Math.cos(orbit.pol));
    const sin = Math.sin(orbit.az), cos = Math.cos(orbit.az);
    orbit.tx += -cos * dx - sin * dy; orbit.tz += sin * dx - cos * dy;
  }
  clampOrbit(); placeOrbit(); invalidate();
}
/** 俯瞰のとき、見せる階より上の物（天井・上の階・屋根・近所の建物）を隠す */
function applyCut() {
  if (cutLevel() !== wallsCut) { buildWalls(); return; }   // 壁を切る階が変わったら建て直す（その中でもう一度ここへ来る）
  for (const grp of [staticGroup, furnGroup, wallGroup, stuffGroup]) for (const o of grp.children) {
    if (o === furnGroup) continue;
    o.visible = !overhead || (o.userData.lv ?? 0) <= viewL;
  }
  bldgGroup.visible = !overhead || viewL === 3;
  showLamps();
  showPeople();
  cutMarks();
  shadowDirty = true;
}
/** 俯瞰で隠した階にある印（メモのピン・計測）を隠す */
function cutMarks() {
  invalidate();
  const top = overhead && viewL < 3 ? (viewL < 2 ? FL[viewL + 1] : FL[2] + CH[2]) - 0.02 : Infinity;
  for (const o of marks.children) o.visible = (o.userData.y ?? o.position.y) <= top;
}

/** 持ち物を出す・隠す（最初に出すときに作る。家具の上に置く物があるので、家具を隠している間は出さない） */
function showStuff() {
  const on = !!stuffMod && settings.stuff && settings.furniture;
  if (on && !stuffGroup.children.length) {
    try { for (const g of stuffMod.buildStuff({ FL })) stuffGroup.add(g); applyIndoor(stuffGroup); }
    catch (e) { console.warn('持ち物を作れませんでした', e); }
    for (const o of stuffGroup.children) o.visible = !overhead || (o.userData.lv ?? 0) <= viewL;
  }
  stuffGroup.visible = on; shadowDirty = true; invalidate();
}
function buildStatic() {
  cur = ST; curParent = staticGroup;
  slabs.forEach(buildSlab);
  // 天井と壁の境目から日ざしが漏れないように、床・屋根の中に影だけを落とす板を入れる
  for (const s of slabs) if (s.y0 > 1) {
    const h = s.y1 - s.y0 - 0.06, m = new THREE.Mesh(new THREE.BoxGeometry(s.x1 - s.x0 - 0.02, h, s.z1 - s.z0 - 0.02), CAST);
    m.position.set((s.x0 + s.x1) / 2, s.y0 + h / 2, (s.z0 + s.z1) / 2); m.castShadow = true;
    if (s.top === 'roof') slant(m, h, 0);
    m.userData.lv = s.top === 'roof' || s.top === 'attic' ? 3 : s.y1 > FL[2] - 0.01 ? 2 : 1; staticGroup.add(m);
  }
  stairs.forEach(buildStair);
  fixtures.forEach((f, i) => buildThing(f, i, false));
  furniture.forEach((f, i) => buildThing(f, i, true));
  buildSite();
  furnGroup.visible = settings.furniture;
  showStuff();
  siteGroup.visible = settings.around;
}
const CAST = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: THREE.FrontSide });   // 影だけを落とす
/** 壁の交点の中に、影だけの芯を入れる（日ざしが壁の厚みの中を通り抜けて、部屋の角に細い筋で出るのを防ぐ） */
function cornerCores() {
  for (let L = 0; L < 3; L++) {
    const at = [], hgt = L < 2 ? FL[L + 1] - FL[L] : CH[L];
    for (const v of walls) if (v.L === L && v.dir === 'v' && v.y0 !== 0) for (const h of walls) {
      if (h.L !== L || h.dir !== 'h' || h.y0 === 0 || v.at < h.a - 0.01 || v.at > h.b + 0.01 || h.at < v.a - 0.01 || h.at > v.b + 0.01) continue;
      const in2 = (p, a, b) => [Math.max(p - E - 0.06, a - E), Math.min(p + E + 0.06, b + E)];
      const [z0, z1] = in2(h.at, v.a, v.b), [x0, x1] = in2(v.at, h.a, h.b), t = E - 0.004;
      at.push([v.at - t, v.at + t, z0, z1], [x0, x1, h.at - t, h.at + t]);
    }
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), CAST, at.length), M4 = new THREE.Matrix4();
    at.forEach(([x0, x1, z0, z1], i) => m.setMatrixAt(i, M4.makeScale(x1 - x0, hgt, z1 - z0).setPosition((x0 + x1) / 2, FL[L] + hgt / 2, (z0 + z1) / 2)));
    m.castShadow = true; m.userData.lv = L; wallGroup.add(m);
  }
}
function buildWalls() {
  resetDay();
  world.remove(wallGroup);
  wallGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  wallGroup = new THREE.Group(); world.add(wallGroup);
  WL = { col: [], pick: [], map: [[], [], []] }; doors = [];
  cur = WL; curParent = wallGroup;
  wallsCut = cutLevel();
  walls.forEach(buildWall);
  if (wallsCut < 0) cornerCores();
  merge(); applyPaints(); applyIndoor(wallGroup);
  for (const d of doors) { d.amt = doorAmt[d.id] || 0; poseDoor(d); }
  applyCut();
}
let wallsQueued = false;
/** 壁の作り直しを、1フレームに1回にまとめる */
function queueWalls() { if (wallsQueued) return; wallsQueued = true; requestAnimationFrame(() => { wallsQueued = false; buildWalls(); }); }

function poseDoor(d) {
  for (const p of d.parts) {
    if (p.axis) p.g.position[p.axis] = p.home + p.travel * d.amt;
    else p.g.rotation.y = p.pc + p.dp * d.amt;
  }
}

/* ---------- 太陽 ---------- */
let sunPlay = false, sunOpen = false;   // 日当たりの画面：一日を再生中か、開いているか
// 時刻は時計の時刻（日本標準時）。太陽の南中は経度と季節で正午からずれるので、そのぶんを直す
const LAT = 35.77 * RAD, LON = 139.7;   // 建設地の緯度と、東京のおよその経度
const SEASON = { summer: { name: '夏至', dec: 23.44, eot: -1.8 }, equinox: { name: '春分・秋分', dec: 0, eot: 0 }, winter: { name: '冬至', dec: -23.44, eot: 1.8 } };
/** 太陽の高さ alt・方位 bearing（真北から時計回り。度）・図面の座標での向き x,y,z */
function sunAt(season, hour) {
  const q = SEASON[season], dec = q.dec * RAD, H = (hour - 12 + ((LON - 135) * 4 + q.eot) / 60) * 15 * RAD;
  const alt = Math.asin(Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(LAT) - Math.tan(dec) * Math.cos(LAT));   // 南から西回り
  const th = ((SITE && SITE.northDeg) || 0) * RAD;   // 図面の北が、真北から西へ回っている角度
  const dir = (al) => { const e = -Math.cos(al) * Math.sin(az), s = Math.cos(al) * Math.cos(az); return { x: Math.cos(th) * e - Math.sin(th) * s, y: Math.sin(al), z: Math.sin(th) * e + Math.cos(th) * s }; };
  return { alt, bearing: (az / RAD + 540) % 360, dir };
}
/** 日の出と日の入り（時） */
function sunTimes(season) {
  let rise = 0, set = 24;
  for (let h = 3; h < 12; h += 1 / 60) if (sunAt(season, h).alt > -0.833 * RAD) { rise = h; break; }
  for (let h = 21; h > 12; h -= 1 / 60) if (sunAt(season, h).alt > -0.833 * RAD) { set = h; break; }
  return { rise, set };
}
/* 電気をつけないときの明るさ（day.js）。窓・ドア・隣家が変わったら作り直す */
let day = null, dayKey = '', dayTimer = 0;
// 色を見比べるとき（階段・手すり）と朝の動きでは、器具によらず一様に明るくする。朝の動きは、暗い所で自動でつける
const flatOn = () => (morn ? morn.lamp : partOpen && (partTab === 'stair' || partTab === 'rail'));
const lampSim = () => !morn && (settings.lamp || lightOpen);   // 置いた器具の光で計算するか
const lampOn = () => flatOn() || lampSim();
const dayOn = () => !flatOn() && !!day?.ready;
function dayGeo() {
  // 3階の天井から上は、勾配天井の部屋の中だけを空けて、残りを詰まった物として扱う
  const c3 = FL[2] + CH[2], V = VAULT, top = Math.max(...[V.x0, V.x1].flatMap((x) => [V.z0, V.z1].map((z) => roofY(x, z)))) + 0.13;
  const lid = (x0, x1, z0, z1, y0 = c3) => ({ x0, x1, z0, z1, y0, y1: top + 1 }), attic = [lid(-E, W + E, -E, V.z0 + E), lid(-E, W + E, V.z1 - E, D + E), lid(V.x1 - E, W + E, V.z0, V.z1), lid(-E, E, V.z0, V.z1)];
  for (let x = 0.125; x < V.x1 - E; x += 0.125) for (let z = 4.75; z < V.z1 - E; z += 0.125) attic.push(lid(x - 0.06, x + 0.06, z - 0.06, z + 0.06, roofY(x, z)));
  return { W, D, E, FL, floorAlb: [0, 1, 2].map((L) => { const q = floorPick(L); return q ? floorAlb(q.color) : 0.3; }), top, out: roofY(W / 2, D / 2) + 0.25, slabs: slabs.filter((s) => !['ground', 'roof', 'attic'].includes(s.top)).concat(attic), walls: walls.map((w, wi) => {
    const fl = FL[w.L];
    const holes = effOps(wi).flatMap((op) => (op.kind === 'win' ? op.panes.map(([lo, hi]) => ({ a: op.a, b: op.b, y0: fl + lo, y1: fl + hi, glass: true }))
      : settings.doorsOpen && !(op.name || '').includes('玄関') ? [{ a: op.a, b: op.b, y0: fl + (op.sill || 0), y1: fl + (op.head || DOOR_H), glass: false }] : []));
    return { dir: w.dir, at: w.at, a: w.a, b: w.b, y0: w.y0 ?? fl, y1: w.L < 2 ? FL[w.L + 1] : fl + CH[w.L], ext: !!w.ext && w.y0 !== 0, sgn: w.at < 0.01 ? -1 : 1, holes };
  }) };
}
/** 形が変わったかもしれないとき。続けて呼ばれても、落ち着いてから1回だけ作り直す */
function resetDay() { clearTimeout(dayTimer); dayTimer = setTimeout(makeDay, day ? 500 : 50); }
function makeDay() {
  clearTimeout(dayTimer);
  const key = JSON.stringify([edits, settings.doorsOpen, settings.around, [0, 1, 2].map((L) => floorPick(L)?.color)]);
  if (key === dayKey) return;
  dayKey = key; if (day) day.dispose();
  const use = SITE && settings.around;
  day = createDay(dayGeo(), { buildings: use ? SITE.buildings : [], shaded: use ? shaded : () => false });
  day.onDone = () => {
    const k = day.lampShare, c = TINTS[settings.lampK].c;
    dayU.uLampTint.value.set(...c.map((v) => 1 + (v - 1) * k)); dayU.uDayRef.value = 700 - 480 * k;   // 電気の光だけのときは、目が暗さに慣れる
    showLightLux(); mornLamp(); showLamp(); showLux(); invalidate(); };
  askDay();
}
function askDay() { if (!day) return; const s = sunAt(settings.season, settings.hour); day.set({ alt: s.alt, ...s.dir(s.alt), lamps: lampSim() ? [...lampSources(lampList), MIRROR] : [] }, sunPlay || !!morn?.play); }
let lampWas = false;
function showLamp() {
  if (lampWas !== lampSim()) { lampWas = lampSim(); askDay(); }
  glow.emissive.setRGB(...TINTS[settings.lampK].c.map((v) => Math.min(1, v))); glow.emissiveIntensity = lampOn() ? 2.6 : 0;
  dayU.uDayMix.value = dayOn() ? 1 : 0;
  world.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.emissive && m.emissive.getHex() === 0xffeecc) m.emissiveIntensity = lampOn() ? 1 : 0; });
  $('#lampBtn').textContent = settings.lamp ? '電気：つけている' : '電気：消している'; $('#lampBtn').setAttribute('aria-pressed', !!settings.lamp);
  invalidate();
}
const LUX = [[10, '真っ暗に近い'], [50, '電気が要る暗さ'], [150, '薄暗い。歩くのには困らない'], [300, 'くつろぐには足りる'], [700, '家事や読書もおおむねできる'], [Infinity, '十分に明るい']];
const roundLux = (v) => (v < 10 ? Math.round(v) : v < 100 ? Math.round(v / 5) * 5 : v < 1000 ? Math.round(v / 10) * 10 : Math.round(v / 100) * 100);
const luxHere = () => (day?.ready && roomName() !== '外' ? day.lux(player.x, player.feet + 0.8, player.z) : null);
function showLux() {
  if (lightOpen) { showLightLux(); drawMe(); }
  if (!sunOpen) return;
  const v = luxHere();
  $('#sunLux').textContent = roomName() === '外' ? '' : v === null ? '明るさを計算しています…' : `ここの明るさ（${lampSim() ? '電気あり' : '電気なし'}）：約 ${fmt(roundLux(v))} ルクス・${LUX.find(([m]) => v < m)[1]}`;
  $('#sunMiniText').textContent = `${SEASON[settings.season].name} ${hhmm(settings.hour)}` + (v === null ? '' : `・${fmt(roundLux(v))} lx`);
}
function updateSun() {
  askDay();
  const now = sunAt(settings.season, settings.hour), up = clamp(now.alt / RAD / 2, 0, 1);   // up: 日の出前・日の入り後は 0
  const alt = Math.max(0.6 * RAD, now.alt), { x, z } = now.dir(alt);
  sunDir.set(x, Math.sin(alt), z).normalize();
  sun.position.set(W / 2 + x * 80, 3 + Math.sin(alt) * 80, D / 2 + z * 80);
  const low = sunLow = clamp((alt / RAD - 3) / 25, 0, 1);   // 0=朝夕、1=日が高い
  sun.intensity = LIGHT.sun * (0.2 + 0.8 * low) * up;
  sun.color.setRGB(1, 0.80 + 0.16 * low, 0.56 + 0.36 * low);
  hemi.intensity = LIGHT.hemi * (0.45 + 0.55 * low) * (0.5 + 0.5 * up);
  sky.uniforms.uSun.value.copy(sunDir);
  horizonColor(sunDir.y, scene.fog.color);
  invalidate();
  // 環境光の作り直しは少し重いので、スライダーを動かしている間はまとめる
  if (!scene.environment) bakeEnv(); else if (!envTimer) envTimer = setTimeout(bakeEnv, sunPlay ? 900 : 120);
  shadowDirty = true; showSun();
}
let useFx = false, fxFailed = false, fxChecked = false, fxLevel = 0;   // fxLevel: 重いときに仕上げを省いた段階
function applyQuality() {
  const hi = settings.quality === 'high';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, hi ? 2 : 1.5));
  // 影は軽い表示でも出す（日なたと日かげの差を実際に近い強さにしたので、影が無いと室内まで日が当たって見える）。軽い表示では粗くする
  renderer.shadowMap.enabled = true;
  sun.castShadow = true;
  const size = hi ? (touch ? 2048 : 4096) : 1024;
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  if (!hi) fxLevel = 0;   // いったんオフにしてオンに戻すと、もう一度きれいな表示を試す
  useFx = hi && fx.ok && !fxFailed && fxLevel < 2;
  if (!useFx) fx.dispose();
  shadowDirty = true; resize();
}

/* ---------- 歩行と当たり判定 ---------- */
const player = { x: spots[0].x, z: spots[0].z, feet: 0, yaw: spots[0].yaw, pitch: 0, eyeY: 0 };
const bodyH = () => settings.height / 100;
let eyeOver = null;   // 朝の動きで、ほかの人の目の高さになっているとき
const eyeH = () => eyeOver ?? settings.height / 100 - 0.11;
const active = (c) => c.g !== 'furn' || settings.furniture;

/** その場所で立てる一番高い面（いまの足元から段差 STEP 以内）の高さ */
function groundAt(x, z, feet) {
  let best = -Infinity;
  for (const c of colliders) {
    if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1 && c.y1 <= feet + STEP && c.y1 > best && active(c)) best = c.y1;
  }
  for (const s of stairs) {
    const h = winderH(s, x, z);
    if (h !== null && h <= feet + STEP && h > best) best = h;
  }
  return best;
}

/** 足元が feet のとき、(x,z) に体が入らないなら true */
function blocked(x, z, feet, noFurn) {
  const lo = feet + STEP + 0.001, hi = feet + bodyH();
  for (const c of colliders) {
    if (c.y1 <= lo || c.y0 >= hi || !active(c) || (noFurn && c.g === 'furn')) continue;
    // 階段の段は、回り段と同じく中心の1点で調べる（体の半径で調べると、回り段の内側で先の段に引っ掛かる）
    if (c.g === 'stair') { if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) return true; continue; }
    const dx = x - clamp(x, c.x0, c.x1), dz = z - clamp(z, c.z0, c.z1);
    if (dx * dx + dz * dz < R * R) return true;
  }
  for (const s of stairs) {
    const h = winderH(s, x, z);
    if (h !== null && h > lo && h - s.r < hi) return true;
  }
  if (SITE && settings.around && feet < 1) for (const b of SITE.buildings) if (x > b.bb[0] && x < b.bb[1] && z > b.bb[2] && z < b.bb[3] && inPoly(x, z, b.poly)) return true;
  return false;
}

function tryStep(nx, nz) {
  const g = groundAt(nx, nz, player.feet);
  if (g === -Infinity || g < player.feet - 0.6) return false;   // 0.6m を超える段差は下りない
  if (blocked(nx, nz, g)) {
    // 家具の中に立っているとき（家具を表示に戻した直後など）だけ、家具を無視して外へ歩ける。壁は通さない
    const inFurn = blocked(player.x, player.z, player.feet) && !blocked(player.x, player.z, player.feet, true);
    if (!inFurn || blocked(nx, nz, g, true)) return false;
  }
  player.x = nx; player.z = nz; player.feet = g;
  return true;
}
/** 壁に当たったら、壁に沿って滑る */
function moveBy(dx, dz) {
  if (tryStep(player.x + dx, player.z + dz)) return true;
  // 1歩より狭い「通れない帯」は、少し先まで試してまたぐ（壁の厚みは 0.06m より十分に大きいので抜けない）
  const d = Math.hypot(dx, dz);
  if (d > 1e-6 && d < 0.06 && tryStep(player.x + (dx / d) * 0.06, player.z + (dz / d) * 0.06)) return true;
  let moved = false;
  if (Math.abs(dx) > 1e-6 && tryStep(player.x + dx, player.z)) moved = true;
  if (Math.abs(dz) > 1e-6 && tryStep(player.x, player.z + dz)) moved = true;
  return moved;
}
function walk(dx, dz) {
  const d = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(d / 0.04));
  for (let i = 0; i < n; i++) moveBy(dx / n, dz / n);
}

function levelOf(feet) { return feet < FL[1] - 1.3 ? 0 : feet < FL[2] - 1.4 ? 1 : 2; }
function roomName() {
  const L = levelOf(player.feet);
  for (const r of rooms) if (r.L === L && player.x >= r.x0 && player.x <= r.x1 && player.z >= r.z0 && player.z <= r.z1) return r.name;
  return '外';
}
/** 面の上の点（足元ではない）が、どの階にあるか */
const levelAtY = (y) => (y < FL[1] - 0.02 ? 0 : y < FL[2] - 0.02 ? 1 : 2);
function roomAt(x, y, z) {
  const L = levelAtY(y), rs = rooms.filter((r) => r.L === L);
  const r = rs.find((q) => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1) || rs.find((q) => x >= q.x0 - E && x <= q.x1 + E && z >= q.z0 - E && z <= q.z1 + E);
  return r ? r.name : '外';
}
/** いる場所に合う明るさ（露出）。室内は外より暗いので、中にいるときは上げる */
// 朝夕は光そのものが弱いので、そのぶんも上げる（目が慣れるのと同じ）
const expTarget = () => (overhead ? (viewL < 3 && (sunOpen || dayOn()) ? 0.75 : LIGHT.expOver) : roomName() === '外' ? LIGHT.expOut : LIGHT.expIn) * (dayOn() && (overhead ? viewL < 3 : roomName() !== '外') ? 1 : 1 + 0.8 * (1 - sunLow));

const BACK = 1.7;   // 後ろから見るときの、頭からカメラまでの距離
let backD = BACK;
/** (x,y,z) から (dx,dy,dz) の向きへ、何にも当たらずに下がれる距離（最大 max） */
function backRoom(x, y, z, dx, dy, dz, max) {
  let best = max + 0.2;
  const ax = (o, d, lo, hi, t) => {   // 1方向ぶんの出入り（t = [入る, 出る] を狭める）
    if (Math.abs(d) < 1e-6) return o > lo && o < hi;
    let a = (lo - o) / d, b = (hi - o) / d; if (a > b) [a, b] = [b, a];
    if (a > t[0]) t[0] = a; if (b < t[1]) t[1] = b; return t[0] <= t[1];
  };
  for (const c of colliders) {
    if (!active(c)) continue;
    const t = [0, best];
    if (ax(x, dx, c.x0, c.x1, t) && ax(y, dy, c.y0, c.y1, t) && ax(z, dz, c.z0, c.z1, t) && t[0] < best) best = t[0];
  }
  return clamp(best - 0.2, 0.05, max);
}
function syncCamera(snap) {
  const target = player.feet + eyeH();
  if (snap) { player.eyeY = target; exposure = expTarget(); invalidate(); }
  if (overhead) {
    const ty = orbitTy();
    orbit.ty = snap || Math.abs(ty - orbit.ty) < 0.01 ? ty : orbit.ty + (ty - orbit.ty) * 0.2;
    placeOrbit();
  } else if (settings.third) {
    // 後ろから：頭の少し上を軸にして、見ている向きの逆へ下がる。壁や家具に当たるなら、その手前まで寄る
    const cp = Math.cos(player.pitch), bx = Math.sin(player.yaw) * cp, by = -Math.sin(player.pitch), bz = Math.cos(player.yaw) * cp;
    const py = player.eyeY + 0.24, want = backRoom(player.x, py, player.z, bx, by, bz, BACK);
    backD = snap || want < backD ? want : backD + (want - backD) * 0.15;
    if (Math.abs(want - backD) > 0.002) invalidate(); else backD = want;
    camera.position.set(player.x + bx * backD, py + by * backD, player.z + bz * backD);
    camera.rotation.set(player.pitch, player.yaw, 0);
  } else {
    camera.position.set(player.x, player.eyeY, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
  }
  const showFig = !morn?.follow && (overhead || (settings.third && backD > 0.8));   // 近すぎるときは、頭で前が見えなくなるので隠す
  if (figure.visible !== showFig) { figure.visible = showFig; shadowDirty = true; }
  if (showFig) {
    const h = bodyH(), p = figure.position;
    if (p.x !== player.x || p.y !== player.feet || p.z !== player.z || figure.rotation.y !== player.yaw || figure.userData.h !== h) shadowDirty = true;
    figure.position.set(player.x, player.feet, player.z); figure.rotation.y = player.yaw; figure.userData.h = h;
    if (figShape) figShape.scale.setScalar(h / 1.7);
    else { figBody.scale.y = h - 0.24; figBody.position.y = (h - 0.24) / 2; figHead.position.y = h - 0.12; figNose.position.y = h - 0.12; }
  }
  camera.updateMatrixWorld(true);
  sky.mesh.position.copy(camera.position);
}
function tp(x, z, feet, yaw, pitch) {
  player.x = x; player.z = z; player.feet = feet;
  if (yaw !== undefined) player.yaw = yaw;
  if (pitch !== undefined) player.pitch = pitch;
  syncLevel();
  syncCamera(true);
}

/* ---------- 入力 ---------- */
const keys = new Set();
const typing = () => { const a = document.activeElement; return !!a && /^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName) && !['range', 'checkbox', 'color'].includes(a.type); };
const onRange = () => document.activeElement?.type === 'range' || document.activeElement?.tagName === 'SELECT';
addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;   // かな漢字変換の途中のキーは触らない
  if (e.code === 'Escape') { if (!$('#panel').hidden) $('#panel').hidden = true; else closeSheets(); return; }
  if (typing() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code.startsWith('Arrow') && onRange()) return;   // スライダーの調整に矢印キーを使えるようにする
  keys.add(e.code);
  if (e.code === 'KeyV' && !e.repeat) setThird(!(settings.third && !overhead));
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const stickEl = $('#stick'), knob = $('#knob');
const stick = { id: null, x: 0, y: 0 };
if (touch) stickEl.hidden = false;
stickEl.addEventListener('pointerdown', (e) => { if (stick.id !== null) return; stick.id = e.pointerId; stickEl.setPointerCapture(e.pointerId); moveStick(e); e.preventDefault(); });
stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === stick.id) moveStick(e); });
const endStick = (e) => { if (e.pointerId !== stick.id) return; stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; };
stickEl.addEventListener('pointerup', endStick); stickEl.addEventListener('pointercancel', endStick);
function moveStick(e) {
  const r = stickEl.getBoundingClientRect(), max = r.width / 2 - 18;
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const d = Math.hypot(dx, dy); if (d > max) { dx *= max / d; dy *= max / d; }
  stick.x = dx / max; stick.y = dy / max;
  knob.style.transform = `translate(${dx}px,${dy}px)`;
}
/** 開いているシートの上に、歩くための丸を置く（シートに隠れて歩けなくならないように） */
function placeStick() {
  const s = ['#winBox', '#memoBox', '#paintBox', '#measureBox', '#sunBox', '#mornBox', '#loftBox', '#kitBox', '#doorBox', '#floorBox', '#partBox', '#lightBox', '#shareBox'].map($).find((b) => !b.hidden);
  document.body.classList.toggle('sheet-open', !!s);
  // 横持ちのスマホでは箱が右に出るので、丸は動かさない。縦持ちでは下の切り替えボタンのぶんも上げる
  const land = matchMedia('(orientation: landscape) and (max-height: 500px)').matches, phone = matchMedia('(max-width: 520px)').matches;
  const up = s && !land ? `calc(${Math.min(s.offsetHeight + (phone ? 72 : 56), Math.max(60, window.innerHeight - 190))}px + env(safe-area-inset-bottom))` : '';
  stickEl.style.bottom = up; $('#overCtl').style.bottom = up;
}

// 画面をなぞる操作。歩くとき：見回す。俯瞰：1本指（左ドラッグ）で動かす、2本指でつまんで拡大・ひねって回す、
// 右ドラッグか Shift+ドラッグで回す・傾ける、ホイールでカーソルの位置へ拡大
const pts = new Map();
const look = { id: null, sx: 0, sy: 0, t: 0, moved: false, rot: false, btn: 0, two: null };
const twoOf = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x) }; };
canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 1 || (e.button === 2 && !overhead) || pts.size >= 2) return;
  if (document.activeElement && document.activeElement !== document.body && !$('#memoBox').contains(document.activeElement)) document.activeElement.blur();
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { canvas.setPointerCapture(e.pointerId); } catch { /* 取れなくても動く */ }
  if (pts.size === 1) Object.assign(look, { id: e.pointerId, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: false, rot: e.button === 2 || e.shiftKey, btn: e.button, two: null });
  else if (overhead) { look.moved = true; look.two = twoOf(); }
  orbitGoal = null;
});
canvas.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId);
  if (!p) return;
  if (e.pointerType === 'mouse' && e.buttons === 0) { dropPt(e); return; }   // 画面の外でボタンを離したとき
  const px = p.x, py = p.y, dx = e.clientX - px, dy = e.clientY - py;
  p.x = e.clientX; p.y = e.clientY;
  if (pts.size >= 2 && overhead) {
    if (!look.two) return;
    const was = look.two, now = twoOf();
    let da = now.ang - was.ang; if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
    orbitMove(was.x, was.y, now.x, now.y, () => { if (was.gap > 10 && now.gap > 10) orbit.dist *= was.gap / now.gap; orbit.az += da; });
    look.two = now;
    return;
  }
  if (e.pointerId !== look.id) return;
  if (!look.moved && Math.hypot(e.clientX - look.sx, e.clientY - look.sy) > 6) look.moved = true;
  if (!look.moved) return;
  if (!overhead) {
    const k = 0.0042;
    // 画面をつかんで動かす向き（スマホのスクロールと同じ。右へなぞると景色が右へ動く）。設定で逆にできる
    const sg = settings.lookFlip ? -1 : 1;
    player.yaw += dx * k * sg;
    player.pitch = clamp(player.pitch + dy * k * sg, -1.45, 1.45);
  } else if (look.rot) {
    orbit.az -= dx * 0.006; orbit.pol -= dy * 0.005; clampOrbit(); invalidate();
  } else orbitMove(px, py, e.clientX, e.clientY);
});
function dropPt(e) {
  if (!pts.delete(e.pointerId)) return;
  const two = look.two; look.two = null;
  if (pts.size === 1 && (two || e.pointerId === look.id)) { look.id = pts.keys().next().value; look.moved = true; return; }   // 残った指で続ける（タップにはしない）
  if (e.pointerId !== look.id) return;
  look.id = null;
  if (e.type === 'pointerup' && look.btn === 0 && !look.moved && performance.now() - look.t < 600) handleTap(e.clientX, e.clientY);
}
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, dropPt);
addEventListener('pointerup', (e) => { if (pts.has(e.pointerId)) dropPt(e); }, true);
canvas.addEventListener('wheel', (e) => {
  if (!overhead) return;
  e.preventDefault();
  const k = Math.exp(clamp(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -240, 240) * (e.ctrlKey ? 0.008 : 0.0015));
  orbitMove(e.clientX, e.clientY, e.clientX, e.clientY, () => { orbit.dist *= k; });
}, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
// タップのあとにブラウザが送る「マウスの代わりのクリック」を止める（開いたばかりの入力欄から文字入力が外れたり、下のボタンが押されたりするのを防ぐ）
canvas.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });

/* ---------- タップした場所を調べる ---------- */
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const hiddenObj = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return true; return false; };
function pick(cx, cy) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  scrToCam(ndc);
  syncCamera();
  world.updateMatrixWorld();
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(pickables, false);
  return hits.find((h) => !hiddenObj(h.object)) || null;
}
function handleTap(cx, cy) {
  if (mode === 'walk') { if (lightOpen && tapLamp(cx, cy)) return; if (overhead) overTap(cx, cy); else if (doorCOpen) { const k = pick(cx, cy)?.object.userData.paintKey; if (/^dw/.test(k)) selDoor(k.slice(1)); } return; }
  if (mode === 'memo' && !$('#memoBox').hidden && $('#memoText').value.trim()) { toast('書きかけのメモがあります。保存するか、やめるを押してください', 3000); return; }
  const hit = pick(cx, cy);
  if (!hit) { toast('そこには何もありません'); return; }
  if (mode === 'memo') startMemo(hit);
  else if (mode === 'measure') addMeasurePoint(hit);
  else if (mode === 'paint') paintHit(hit);
  else if (mode === 'window') windowTap(hit);
}

/* ---------- 印（メモのピン・計測の線）---------- */
const marks = new THREE.Group(); scene.add(marks);
const pinMat = new THREE.MeshBasicMaterial({ color: 0xe53935, toneMapped: false });
const pinGeo = new THREE.SphereGeometry(0.045, 16, 12);
const dotMat = new THREE.MeshBasicMaterial({ color: 0x1565c0, depthTest: false, toneMapped: false });
const dotGeo = new THREE.SphereGeometry(0.025, 12, 8);
const lineMat = new THREE.LineBasicMaterial({ color: 0x1565c0, depthTest: false, toneMapped: false });
function textSprite(text) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 80;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(21,101,192,.95)'; g.fillRect(0, 0, 320, 80);
  g.fillStyle = '#fff'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 160, 42);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, toneMapped: false }));
  sp.scale.set(0.44, 0.11, 1); sp.renderOrder = 10;
  return sp;
}
let markGain = 1;
/** 仕上げの描画では印（ピン・計測の線・数字）にも明るさの圧縮がかかるので、そのぶん色を持ち上げる */
function tintMarks(k) {
  if (Math.abs(k - markGain) < 0.02) return;
  markGain = k;
  pinMat.color.setHex(0xe53935).multiplyScalar(k); dotMat.color.setHex(0x1565c0).multiplyScalar(k); lineMat.color.setHex(0x1565c0).multiplyScalar(k);
  for (const o of marks.children) if (o.isSprite) o.material.color.setScalar(k);
}
function redrawMarks() {
  for (const o of [...marks.children]) {
    marks.remove(o);
    if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); }
    if (o.isLine) o.geometry.dispose();
  }
  for (const m of memos) { const s = new THREE.Mesh(pinGeo, pinMat); s.position.set(m.x, m.y, m.z); marks.add(s); }
  const dot = (p) => { const s = new THREE.Mesh(dotGeo, dotMat); s.position.copy(p); s.renderOrder = 9; marks.add(s); };
  for (const q of measures) {
    dot(q.a); dot(q.b);
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([q.a, q.b]), lineMat); l.renderOrder = 9; l.userData.y = Math.max(q.a.y, q.b.y); marks.add(l);
    const sp = textSprite(fmt(q.mm) + ' mm'); sp.position.copy(q.a).lerp(q.b, 0.5); marks.add(sp);
  }
  if (measureA) dot(measureA);
  for (const o of marks.children) if (o.isSprite) o.material.color.setScalar(markGain);
  cutMarks(); invalidate();
}

/* ---------- メモ ---------- */
let pendingMemo = null;
function startMemo(hit) {
  const p = hit.point;
  const keep = $('#memoText').value;   // 書きかけの文字は残す（保存・やめるで消える）
  pendingMemo = {
    x: p.x, y: p.y, z: p.z, on: hit.object.userData.name || '', room: roomAt(p.x - ray.ray.direction.x * 0.1, p.y - ray.ray.direction.y * 0.1, p.z - ray.ray.direction.z * 0.1),
    px: player.x, pz: player.z, pfeet: player.feet, pyaw: player.yaw, ppitch: player.pitch,
  };
  $('#memoWhere').textContent = `メモ：${pendingMemo.room}${pendingMemo.on ? '／' + pendingMemo.on : ''}`;
  $('#memoText').value = keep;
  $('#memoBox').hidden = false;
  placeStick();
  $('#memoText').focus();
}
function endMemo() { pendingMemo = null; $('#memoBox').hidden = true; $('#memoText').blur(); placeStick(); }
$('#memoSave').addEventListener('click', () => {
  const text = $('#memoText').value.trim();
  if (!pendingMemo) return;
  if (!text) { toast('メモの内容を書いてください'); return; }
  memos.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, t: new Date().toISOString(), ...pendingMemo });
  store.set('memos', memos);
  $('#memoText').value = ''; endMemo();
  redrawMarks(); renderMemoList(); toast('メモを保存しました');
});
$('#memoCancel').addEventListener('click', () => { $('#memoText').value = ''; endMemo(); });

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); }
  for (const k of kids) e.append(k);
  return e;
}
function renderMemoList() {
  const box = $('#memoList'); box.textContent = '';
  if (!memos.length) { box.append(el('p', { class: 'note' }, 'まだメモはありません。「メモ」を選んで、気になる場所をタップしてください。')); }
  memos.forEach((m, i) => {
    box.append(el('div', { class: 'memo' },
      el('div', { class: 'where' }, `${i + 1}. ${m.room}${m.on ? '／' + m.on : ''}`),
      el('div', { class: 'text' }, m.text),
      el('div', { class: 'btns' },
        el('button', { class: 'btn', onclick: () => { tp(m.px, m.pz, m.pfeet, m.pyaw, m.ppitch); $('#panel').hidden = true; } }, 'この場所へ行く'),
        el('button', { class: 'btn warn', onclick: (e) => twice(e.currentTarget, () => { memos = memos.filter((q) => q.id !== m.id); store.set('memos', memos); redrawMarks(); renderMemoList(); }) }, '消す'))));
  });
  renderWinList();
}
/** 取り消せない操作は、同じボタンを2回押して実行する */
function twice(btn, fn) {
  if (btn.dataset.armed) { disarm(btn); fn(); return; }
  btn.dataset.armed = '1'; btn.dataset.label = btn.textContent; btn.textContent = 'もう一度押すと実行';
  setTimeout(() => disarm(btn), 3000);
}
function disarm(btn) { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = btn.dataset.label; } }

/* ---------- 計測 ---------- */
let measureA = null;
function addMeasurePoint(hit) {
  if (!measureA) { measureA = hit.point.clone(); $('#measureText').textContent = '2点目をタップしてください'; redrawMarks(); return; }
  const a = measureA, b = hit.point.clone(); measureA = null;
  const q = { a, b, mm: mm(a.distanceTo(b)) };
  measures.push(q);
  const horiz = mm(Math.hypot(b.x - a.x, b.z - a.z)), vert = mm(Math.abs(b.y - a.y));
  $('#measureText').textContent = `${fmt(q.mm)} mm（水平 ${fmt(horiz)}・高さの差 ${fmt(vert)}）`;
  redrawMarks();
}
$('#measureClear').addEventListener('click', () => { measures.length = 0; measureA = null; $('#measureText').textContent = '測りたい2点を順にタップしてください'; redrawMarks(); });

/* ---------- 色 ---------- */
const PALETTE = ['#f3f0ea', '#ffffff', '#e8e2d5', '#d9cfc0', '#b7c4bc', '#9fb3c2', '#7d8fa3', '#5f6b76', '#3d4247', '#c9b79c', '#c8a67c', '#9a6f4a', '#6b4a32', '#d8b4a0', '#a9b89a', '#e5d58f'];
let paintColor = PALETTE[5];
function renderPalette() {
  const p = $('#palette'); p.textContent = '';
  for (const c of PALETTE) p.append(el('button', { 'data-color': c, style: `background:${c}`, 'aria-label': c, class: c === paintColor ? 'on' : '', onclick: () => { paintColor = c; renderPalette(); } }));
  $('#paintErase').classList.toggle('pri', paintColor === null);
}
for (const t of ['input', 'click']) $('#paintCustom').addEventListener(t, (e) => { paintColor = e.target.value; renderPalette(); });
$('#paintErase').addEventListener('click', () => { paintColor = null; renderPalette(); });
function paintHit(hit) {
  const ud = hit.object.userData;
  if (!ud.paintKey) { toast(ud.isWin ? '窓には色を塗れません' : 'ここには色を塗れません'); return; }
  const key = ud.paintKey + '|' + (ud.faces ? hit.face.materialIndex : '*');
  if (paintColor === null) { delete paints[key]; delete paints[ud.paintKey + '|*']; } else paints[key] = paintColor;
  savePaints(); applyPaints();
}
$('#paintFloorAll').addEventListener('click', () => {
  if (paintColor === null) { toast('先に色を選んでください'); return; }
  const L = levelOf(player.feet);
  for (const m of pickables) {
    const ud = m.userData;
    if (!ud.isWall || ud.wallL !== L) continue;
    for (const i of wallFaces(walls[ud.wallIdx]).inner) paints[ud.paintKey + '|' + i] = paintColor;
  }
  savePaints(); applyPaints(); toast(`${L + 1}階の室内の壁を塗りました`);
});
$('#paintReset').addEventListener('click', (e) => twice(e.currentTarget, () => { paints = {}; savePaints(); applyPaints(); }));

/* ---------- 窓 ---------- */
const findOp = (id) => { for (let wi = 0; wi < walls.length; wi++) { const op = effOps(wi).find((o) => o.id === id); if (op) return { wi, w: walls[wi], op }; } return null; };
/** 2つの開口が、上下に重なるか（窓どうしは 50mm 空ける。ドアは床から天井まで空ける） */
const yHit = (p, q) => p.kind === 'door' || (p.panes[0][0] < q[1] + 0.0499 && p.panes[p.panes.length - 1][1] > q[0] - 0.0499);
const clash = (wi, id, o) => effOps(wi).some((p) => p.id !== id && p.a < o.b + 0.05 && p.b > o.a - 0.05 && yHit(p, [o.panes[0][0], o.panes[o.panes.length - 1][1]]));
/** 窓が上下に動ける範囲（同じ位置の上や下にある窓まで） */
function spanFor(wi, id, o) {
  const p = o.panes[0], c = (p[0] + p[1]) / 2; let lo = 0, hi = CH[walls[wi].L];
  for (const q of effOps(wi)) if (q.id !== id && q.kind === 'win' && q.a < o.b + 0.05 && q.b > o.a - 0.05) for (const [y0, y1] of q.panes) { if ((y0 + y1) / 2 < c) lo = Math.max(lo, y1 + 0.05); else hi = Math.min(hi, y0 - 0.05); }
  return { lo, hi };
}
/** 窓が動ける範囲（同じ壁のほかの開口・直交する壁・壁の端のあいだ） */
function gapFor(wi, id, center, pane) {
  const w = walls[wi];
  let lo = w.a + E + 0.03, hi = w.b - E - 0.03;
  // 直交する壁は、その面まで（余白を足すと、図面の脱衣室の窓が範囲の外になる）
  const stops = effOps(wi).filter((o) => o.id !== id && (!pane || yHit(o, pane))).map((o) => [o.a - 0.05, o.b + 0.05]).concat(cutsOf(wi).map((c) => [c - E, c + E]));
  for (const [a, b] of stops) {
    if (center > a && center < b) return null;
    if (b <= center) lo = Math.max(lo, b); else hi = Math.min(hi, a);
  }
  return { lo, hi };
}
function windowTap(hit) {
  const ud = hit.object.userData;
  if (ud.isWin) { selectWin(ud.opId); return; }
  if (!ud.isWall) { toast('窓をタップすると動かせます。壁をタップすると窓を足せます'); return; }
  const wi = ud.wallIdx, w = walls[wi];
  if (w.y0 === 0 || w.y0 > FL[w.L]) { toast('この壁には窓を足せません'); return; }
  const s = w.dir === 'v' ? hit.point.z : hit.point.x;
  // 窓の上下の壁をタップしたときは、その窓を選ぶ
  const y = hit.point.y - FL[w.L], away = (o) => Math.min(...o.panes.map(([p, q]) => Math.max(p - y, y - q)));   // 上下に2枚あるときは近いほう
  const over = effOps(wi).filter((o) => o.kind === 'win' && s > o.a - 0.05 && s < o.b + 0.05).sort((p, q) => away(p) - away(q))[0];
  if (over) { selectWin(over.id); return; }
  const gap = gapFor(wi, null, s);
  if (!gap || gap.hi - gap.lo < 0.25) { toast('ここには窓を足す幅がありません'); return; }
  const width = Math.min(0.6, gap.hi - gap.lo);
  const c = clamp(s, gap.lo + width / 2, gap.hi - width / 2);
  const hgt = 0.9, sill = Math.round(clamp(hit.point.y - FL[w.L] - hgt / 2, 0, CH[w.L] - hgt) * 100) / 100;
  const id = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  edits.added.push({ id, wall: wi, a: c - width / 2, b: c + width / 2, panes: [[sill, sill + hgt]], name: '追加した窓' });
  saveEdits(); selectWin(id);
}
/** 同じ位置の上か下にある、次の窓 */
const stacked = ({ wi, op }) => { const s = effOps(wi).filter((q) => q.kind === 'win' && q.a < op.b && q.b > op.a).sort((p, q) => q.panes[0][0] - p.panes[0][0]); return s.length > 1 ? s[(s.findIndex((q) => q.id === op.id) + 1) % s.length] : null; };
$('#winOther').addEventListener('click', () => { const f = selWin && findOp(selWin), o = f && stacked(f); if (o) { saveEdits(); selectWin(o.id); } });
function selectWin(id) {
  disarm($('#winDelete'));
  selWin = id; buildWalls();
  const f = findOp(id); if (!f) { $('#winBox').hidden = true; selWin = null; placeStick(); return; }
  const { w, op } = f, len = w.b - w.a;
  $('#winTitle').textContent = `${op.name || '窓'}（${w.name}）`;
  $('#winPosLabel').textContent = w.dir === 'v' ? '北から' : '西から';
  const set = (sel, min, max) => { const r = $(sel); r.min = min; r.max = max; };
  set('#winPos', 0, mm(len)); set('#winWidth', 200, Math.min(3400, mm(len)));
  set('#winSill', 0, mm(CH[w.L]) - 200); set('#winHeight', 200, mm(CH[w.L]));
  $('#winRevert').hidden = !!op.added;
  const o = stacked(f); $('#winOther').hidden = !o; if (o) $('#winOther').textContent = o.panes[0][0] < op.panes[0][0] ? '下の窓へ' : '上の窓へ';
  $('#winBox').hidden = false;
  showWin(); placeStick();
}
/** 窓の実際の値を、スライダーと数字に書き戻す。skip は操作中のスライダー */
function showWin(skip) {
  const f = selWin && findOp(selWin); if (!f) return;
  const { w, op } = f, pane = op.panes[op.panes.length - 1];
  const vals = { winPos: mm((op.a + op.b) / 2 - w.a), winWidth: mm(op.b - op.a), winSill: mm(pane[0]), winHeight: mm(pane[1] - pane[0]) };
  for (const k of Object.keys(vals)) if (k !== skip) $('#' + k).value = vals[k];
  $('#winPosOut').textContent = fmt(mm(op.a - w.a)) + ' mm';   // 窓の手前の端まで
  $('#winWidthOut').textContent = fmt(mm(op.b - op.a)) + ' mm';
  $('#winSillOut').textContent = fmt(mm(pane[0])) + ' mm';
  $('#winHeightOut').textContent = `${fmt(mm(pane[1] - pane[0]))} mm`;
}
function applyWinInput(e) {
  const f = selWin && findOp(selWin); if (!f) return;
  const { wi, w, op } = f, p0 = op.panes[op.panes.length - 1];
  const gap = gapFor(wi, op.id, (op.a + op.b) / 2, p0); if (!gap) return;
  // 動かしたスライダーの値だけを読む（ほかの3本は 10mm 刻みに丸められているので使わない）
  const v = { winPos: (op.a + op.b) / 2 - w.a, winWidth: op.b - op.a, winSill: p0[0], winHeight: p0[1] - p0[0] };
  v[e.target.id] = +e.target.value / 1000;
  const width = clamp(v.winWidth, 0.2, gap.hi - gap.lo);
  const c = clamp(w.a + v.winPos, gap.lo + width / 2, gap.hi - width / 2);
  const yr = spanFor(wi, op.id, op);
  const sill = clamp(v.winSill, yr.lo, Math.max(yr.lo, yr.hi - 0.2));
  const hgt = clamp(v.winHeight, 0.2, Math.max(0.2, yr.hi - sill));
  const rec = { a: c - width / 2, b: c + width / 2, panes: [[sill, sill + hgt]] };
  if (op.added) Object.assign(edits.added.find((a) => a.id === op.id), rec); else edits.win[op.id] = rec;
  showWin(e.target.id); queueWalls();
}
for (const id of ['#winPos', '#winWidth', '#winSill', '#winHeight']) { $(id).addEventListener('input', applyWinInput); $(id).addEventListener('change', () => { saveEdits(); showWin(); }); }
$$('#winProps button').forEach((b) => b.addEventListener('click', () => {
  $$('#winProps button').forEach((x) => x.classList.toggle('on', x === b));
  $$('#winBox .row').forEach((r) => { r.hidden = r.dataset.row !== b.dataset.prop; });
  placeStick();
}));
$$('#winBox .step').forEach((b) => b.addEventListener('click', () => {
  const r = b.parentElement.querySelector('input');
  if (+b.dataset.d < 0) r.stepDown(); else r.stepUp();
  r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true }));
}));
function closeWin() { disarm($('#winDelete')); $('#winBox').hidden = true; saveEdits(); if (selWin) { selWin = null; buildWalls(); } renderWinList(); placeStick(); }
$('#winClose').addEventListener('click', closeWin);
$('#winDelete').addEventListener('click', (e) => twice(e.currentTarget, () => {
  const f = selWin && findOp(selWin); if (!f) return;
  if (f.op.added) edits.added = edits.added.filter((a) => a.id !== selWin); else edits.win[selWin] = { del: true };
  closeWin();
}));
$('#winRevert').addEventListener('click', () => {
  const f = selWin && findOp(selWin); if (!f || f.op.added) return;
  const o = f.w.ops[+selWin.slice(selWin.indexOf('o') + 1)];
  if (clash(f.wi, selWin, o)) { toast('元の位置にほかの窓があります。先にその窓を動かすか消してください', 3500); return; }
  delete edits.win[selWin]; saveEdits(); selectWin(selWin);
});
$('#winResetAll').addEventListener('click', (e) => twice(e.currentTarget, () => { edits = { plan: PLAN_ID, win: {}, added: [], sp: 1 }; saveEdits(); selWin = null; $('#winBox').hidden = true; buildWalls(); renderWinList(); placeStick(); }));

function winChangeLines() {
  const lines = [], ids = [], at = [];   // ids: 消した窓の id（一覧に「図面に戻す」を出す）。at: 壁と位置（見に行くとき使う）
  const desc = (w, o) => {
    const from = w.dir === 'v' ? '北端' : '西端';
    const ps = [...o.panes].sort((p, q) => p[0] - q[0]).map((p) => `床から ${fmt(mm(p[0]))}〜${fmt(mm(p[1]))}mm`).join(' と ');
    return `壁の${from}から ${fmt(mm(o.a - w.a))}〜${fmt(mm(o.b - w.a))}mm（幅 ${fmt(mm(o.b - o.a))}mm）、${ps}`;
  };
  walls.forEach((w, wi) => {
    (w.ops || []).forEach((op, oi) => {
      const id = `w${wi}o${oi}`, e = edits.win[id]; if (!e || op.kind !== 'win') return;
      ids.push(e.del ? id : null); at.push([w, e.del ? op : e]);
      lines.push(e.del ? `【削除】${op.name}（${w.name}）` : `【変更】${op.name}（${w.name}）：${desc(w, e)}。図面は ${desc(w, op)}`);
    });
    edits.added.filter((a) => a.wall === wi).forEach((a) => { lines.push(`【追加】${w.name}：${desc(w, a)}`); ids.push(null); at.push([w, a]); });
  });
  lines.ids = ids; lines.at = at;
  return lines;
}
function renderWinList() {
  const box = $('#winList'); box.textContent = '';
  const lines = winChangeLines();
  if (!lines.length) { box.textContent = '窓は図面のままです。'; return; }
  const ul = el('ul');
  lines.forEach((l, i) => {
    const li = el('li', {}, l), id = lines.ids[i];
    if (id) li.append(' ', el('button', { class: 'btn', onclick: () => {
      const m = /^w(\d+)o(\d+)$/.exec(id), o = walls[+m[1]].ops[+m[2]];
      if (clash(+m[1], id, o)) { toast('元の位置にほかの窓があります。先にその窓を動かすか消してください', 3500); return; }
      delete edits.win[id]; saveEdits(); buildWalls(); renderWinList();
    } }, '図面に戻す'));
    ul.append(li);
  });
  box.append(ul);
}

/* ---------- 共有 ---------- */
const shareUrl = () => location.origin + location.pathname + '#s=' + encode({ plan: PLAN_ID, edits, paints, settings });
async function shareLink() {
  if (!$('#winBox').hidden) saveEdits();
  const url = shareUrl();
  if (touch && navigator.share) { try { await navigator.share({ title: '家の3D下見', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copyText(url, 'リンクをコピーしました。送った相手の画面で、いまの窓と色が見えます');
}
for (const id of ['#winShare', '#shareBtn']) $(id).addEventListener('click', shareLink);
/** 変わった窓の正面へ行く */
function goWin([w, o]) {
  const c = (o.a + o.b) / 2, v = w.dir === 'v', fl = FL[w.L], sgn = w.at < (v ? W : D) / 2 ? 1 : -1;
  for (const s of w.ext ? [sgn] : [sgn, -sgn]) {
    let best = null;
    for (let d = 0.4; d < 2.4; d += 0.1) { const x = v ? w.at + s * d : c, z = v ? c : w.at + s * d; if (blocked(x, z, fl) || !(Math.abs(groundAt(x, z, fl) - fl) < 0.05)) { if (best) break; } else best = [x, z]; }
    if (!best) continue;
    if (overhead) setOverhead(false);
    const y = (o.panes[0][0] + o.panes[o.panes.length - 1][1]) / 2, far = Math.abs((v ? best[0] : best[1]) - w.at);
    tp(best[0], best[1], groundAt(best[0], best[1], fl), v ? (s > 0 ? Math.PI / 2 : -Math.PI / 2) : (s > 0 ? 0 : Math.PI), Math.atan2(y - eyeH(), far) * 0.6);
    return;
  }
  toast('この前には立てません。「上から」で見てください');
}
function showShared() {
  const lines = winChangeLines(), n = Object.keys(paints).length, box = $('#shareList'); box.textContent = '';
  lines.forEach((l, i) => box.append(el('button', { class: 'shareItem', onclick: () => goWin(lines.at[i]) }, l)));
  $('#shareSum').textContent = `窓の変更 ${lines.length} か所${lines.length ? '（押すと、その窓の前へ）' : ''}・塗った色 ${n} か所`;
}
function openShared(on) { if (on) { setMode('walk'); openDoorC(false); openFloor(false); openPart(false); openLight(false); showShared(); } $('#shareBox').hidden = !on; $('#sharedBtn').classList.toggle('on', on); $('#sharedBtn').setAttribute('aria-pressed', on); placeStick(); }
function leaveShared() { try { sessionStorage.removeItem('hw.link'); } catch { /* 消せなくても、リンクを外せば元に戻る */ } history.replaceState(null, '', location.pathname + location.search); location.reload(); }
$('#sharedBtn').addEventListener('click', () => openShared($('#shareBox').hidden));
$('#shareClose').addEventListener('click', () => openShared(false));
$('#shareLeave').addEventListener('click', leaveShared);
$('#shareKeep').addEventListener('click', (e) => {
  const go = () => {
    try {
      let mine = {}; try { mine = JSON.parse(localStorage.getItem('hw.settings')) || {}; } catch { /* 無ければ初期値 */ }
      localStorage.setItem('hw.settings', JSON.stringify({ gapFix: 2, ...mine, ...lookOf(settings) }));
      localStorage.setItem('hw.edits', JSON.stringify(edits)); localStorage.setItem('hw.paints.' + PLAN_ID, JSON.stringify(paints));
    } catch { toast('この端末には保存できません', 3000); return; }
    leaveShared();
  };
  // 自分の変更があるときは上書きになるので、もう一度押してもらう
  let own = false; try { const q = JSON.parse(localStorage.getItem('hw.edits') || 'null'), c = JSON.parse(localStorage.getItem('hw.paints.' + PLAN_ID) || '{}'); own = !!q && (q.added.length + Object.keys(q.win).length > 0) || Object.keys(c).length > 0; } catch { /* 読めない保存は無いのと同じ */ }
  if (!own) { go(); return; }
  if (!e.currentTarget.dataset.armed) toast('この端末の窓と色は、共有された内容で上書きされます', 3000);
  twice(e.currentTarget, go);
});
addEventListener('hashchange', () => { if (location.hash.startsWith('#s=')) location.reload(); });

/* ---------- 書き出し ---------- */
function exportText() {
  const d = new Date(), pad = (n) => String(n).padStart(2, '0');
  const out = [`家の3D下見メモ（${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}）`, '', '■ メモ'];
  if (!memos.length) out.push('（なし）');
  memos.forEach((m, i) => out.push(`${i + 1}. [${m.room}${m.on ? '／' + m.on : ''}] ${m.text}`));
  out.push('', '■ 窓の変更');
  const wl = winChangeLines(); out.push(...(wl.length ? wl : ['（なし）']));
  return out.join('\n');
}
function checksText() {
  return checks.map((c) => `■ ${c.title}\n` + c.items.map((s, i) => `${i + 1}. ${s}`).join('\n')).join('\n\n');
}
async function copyText(text, done = 'コピーしました') {
  try { await navigator.clipboard.writeText(text); toast(done, 3500); }
  catch {
    const ta = el('textarea'); ta.value = text; document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* 下で知らせる */ }
    ta.remove();
    toast(ok ? done : 'コピーできませんでした。「テキストで保存」を使ってください', 3500);
  }
}
$('#exportCopy').addEventListener('click', () => copyText(exportText()));
$('#checksCopy').addEventListener('click', () => copyText(checksText()));
$('#exportDownload').addEventListener('click', () => {
  const a = el('a', { href: URL.createObjectURL(new Blob([exportText() + '\n\n' + checksText()], { type: 'text/plain;charset=utf-8' })), download: 'house-memo.txt' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#memoDeleteAll').addEventListener('click', (e) => twice(e.currentTarget, () => { memos = []; store.set('memos', memos); redrawMarks(); renderMemoList(); }));

/* ---------- 画面の部品 ---------- */
let toastTimer = 0;
function toast(text, ms = 2200) {
  const t = $('#toast'); t.textContent = text; t.classList.remove('off');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('off'), ms);
}
const HINTS = { memo: 'メモしたい場所をタップ', window: '窓をタップで調整、壁をタップで追加' };
function closeSheets() {
  if (!$('#memoBox').hidden) endMemo();
  if (!$('#winBox').hidden) closeWin();
}
function setMode(m) {
  if (m !== 'walk' && !$('#shareBox').hidden) openShared(false);
  if (m !== 'walk') { openSun(false); openMorn(false); openLoft(false); openKit(false); openDoorC(false); openFloor(false); openPart(false); openLight(false); }
  mode = m;
  closeSheets();
  measureA = null; if (!measures.length) $('#measureText').textContent = '測りたい2点を順にタップしてください';
  $$('#modes button').forEach((b) => { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-pressed', b.dataset.mode === m); });
  $('#measureBox').hidden = m !== 'measure';
  $('#paintBox').hidden = m !== 'paint';
  $('#hint').hidden = !HINTS[m]; $('#hint').textContent = HINTS[m] || '';
  placeStick(); redrawMarks();
  if (overhead) { applyCut(); showOverCtl(); }   // 窓を直すあいだは、壁を切らずに見せる
}
$$('#modes button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$$('#spots button').forEach((b) => b.addEventListener('click', () => { const s = spots[+b.dataset.spot]; mornFree(); tp(s.x, s.z, s.feet, s.yaw, 0); }));
$('#menuBtn').addEventListener('click', () => { const p = $('#panel'); p.hidden = !p.hidden; if (!p.hidden) renderMemoList(); });
$('#panelClose').addEventListener('click', () => { $('#panel').hidden = true; });
$$('.tabs button[data-tab]').forEach((b) => b.addEventListener('click', () => {
  $$('.tabs button[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
  for (const t of ['memos', 'checks', 'settings', 'help']) $('#tab-' + t).hidden = t !== b.dataset.tab;
}));
function renderChecks() {
  const box = $('#checkList'); box.textContent = '';
  for (const c of checks) { box.append(el('h4', {}, c.title)); const ul = el('ul'); c.items.forEach((s) => ul.append(el('li', {}, s))); box.append(ul); }
}
function showSettings() {
  $('#heightRange').value = settings.height;
  $('#heightOut').textContent = settings.height + ' cm';
  $('#eyeNote').textContent = `目の高さは床から ${Math.round(eyeH() * 100)} cm。頭がつかえる場所（階段の下など）は通れません。`;
  $('#furnToggle').checked = settings.furniture;
  $('#lookToggle').checked = !!settings.lookFlip;
  $('#stuffToggle').checked = settings.stuff; $('#stuffToggle').disabled = !settings.furniture || !stuffMod;
  $('#doorToggle').checked = settings.doorsOpen;
  $('#hourRange').value = settings.hour;
  $('#hourOut').textContent = hhmm(settings.hour);
  $('#seasonSel').value = settings.season;
  $('#sidingSel').value = settings.siding;
  if (!$('#styleList').children.length) renderStyles();
  $('#qualityToggle').checked = settings.quality === 'high';
  $('#fovRange').value = settings.fov; $('#fovOut').textContent = settings.fov + '°';
  $('#panToggle').checked = !!settings.panini;
  $('#aroundToggle').checked = settings.around;
  $('#nextToggle').checked = !!settings.sameNext; $('#nextRow').hidden = $('#gapRow').hidden = !SITE;
  for (const s of $$('#gapRow select')) { s.disabled = !settings.sameNext || (s.dataset.gap === 'southH' && !settings.gapS); s.value = String(settings[s.dataset.gap]); }
  $('#peopleToggle').checked = !!settings.people;
  $('#adultRange').value = settings.adultH; $('#adultOut').textContent = settings.adultH + ' cm';
  $('#peopleBox').hidden = !peopleMod?.buildPerson;
  $('#aroundRow').hidden = !SITE;
}
$('#heightRange').addEventListener('input', (e) => { settings.height = +e.target.value; saveSettings(); showSettings(); invalidate(); });
$('#peopleToggle').addEventListener('change', (e) => { settings.people = e.target.checked; saveSettings(); showPeople(); });
$('#adultRange').addEventListener('input', (e) => { settings.adultH = +e.target.value; saveSettings(); showSettings(); });
$('#adultRange').addEventListener('change', buildPeople);
$('#putAdult').addEventListener('click', () => { $('#panel').hidden = true; putPerson('adult'); });
$('#putChild').addEventListener('click', () => { $('#panel').hidden = true; putPerson('child'); });
$('#fovRange').addEventListener('input', (e) => { settings.fov = +e.target.value; saveSettings(); showSettings(); resize(); });
$('#panToggle').addEventListener('change', (e) => { settings.panini = e.target.checked; saveSettings(); resize(); });
$('#lookToggle').addEventListener('change', (e) => { settings.lookFlip = e.target.checked; saveSettings(); });
$('#stuffToggle').addEventListener('change', (e) => { settings.stuff = e.target.checked; saveSettings(); showStuff(); });
$('#furnToggle').addEventListener('change', (e) => {
  settings.furniture = e.target.checked; furnGroup.visible = settings.furniture; saveSettings(); shadowDirty = true; showStuff(); showSettings();
});
$('#doorToggle').addEventListener('change', (e) => { settings.doorsOpen = e.target.checked; resetDay(); saveSettings(); });
$('#hourRange').addEventListener('input', (e) => setHour(+e.target.value));
$('#seasonSel').addEventListener('change', (e) => setSeason(e.target.value));

/* ---------- 日当たりの画面 ---------- */
const hhmm = (h) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
function setHour(h, keep) { settings.hour = clamp(Math.round(h * 60) / 60, 4, 19.5); if (!keep) { sunPlay = false; saveSettings(); } showSettings(); updateSun(); }
function setSeason(v) { settings.season = v; saveSettings(); showSettings(); updateSun(); }
/** 水平に (dx,dz) へ進み、1m ごとに tan だけ上がる光の道が、近所の建物に当たるか */
function shaded(x, y, z, dx, dz, tan) {
  for (const b of SITE.buildings) {
    if (b.h <= y) continue;
    for (let i = 0, n = b.poly.length; i < n; i++) {
      const [ax, az] = b.poly[i], [bx, bz] = b.poly[(i + 1) % n], ex = bx - ax, ez = bz - az, det = dx * ez - dz * ex;
      if (Math.abs(det) < 1e-9) continue;
      const t = ((ax - x) * ez - (az - z) * ex) / det, u = ((ax - x) * dz - (az - z) * dx) / det;
      if (t > 0 && u >= 0 && u <= 1 && y + t * tan < b.h) return true;
    }
  }
  return false;
}
/** 部屋の窓ごとに、ガラスの1割以上に直射日光が当たる時間帯。壁の厚みと近所の建物の陰を計算に入れる */
function litTimes(room, season) {
  const out = [], step = 5 / 60, use = SITE && settings.around;
  walls.forEach((w, wi) => {
    if (!w.ext || w.y0 === 0) return;
    const sgn = w.at < 0.01 ? -1 : 1, v = w.dir === 'v';   // sgn: 外の向き
    for (const op of effOps(wi)) {
      if (op.kind !== 'win') continue;
      const mid = (op.a + op.b) / 2, inn = w.at - sgn * (E + 0.15), fl = FL[w.L];
      if (roomAt(v ? inn : mid, fl + 1, v ? mid : inn) !== room) continue;
      const pts = [];
      for (const [lo, hi] of op.panes) for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) pts.push([op.a + (op.b - op.a) * (i + 0.5) / 5, fl + lo + (hi - lo) * (j + 0.5) / 4, fl + lo, fl + hi]);
      const spans = [];
      for (let h = 4; h <= 19.5; h += step) {
        const s = sunAt(season, h); if (s.alt <= 0) continue;
        const d = s.dir(s.alt), n = (v ? d.x : d.z) * sgn; if (n <= 1e-3) continue;   // 裏側
        const hl = Math.hypot(d.x, d.z), tan = d.y / hl; let lit = 0;
        for (const [p, y, lo, hi] of pts) {
          const q = E / n, po = p + (v ? d.z : d.x) * q, yo = y + d.y * q;   // 外壁の面での位置。窓の穴を通るか
          if (po < op.a || po > op.b || yo < lo || yo > hi) continue;
          const o = w.at + sgn * E;
          if (!use || !shaded(v ? o : po, yo, v ? po : o, d.x / hl, d.z / hl, tan)) lit++;
        }
        if (lit < pts.length * 0.1) continue;
        const l = spans[spans.length - 1];
        if (l && h - l[1] < step * 1.5) l[1] = h; else spans.push([h, h]);
      }
      out.push({ name: op.name || '窓', spans: spans.map(([a, b]) => [a, b + step]) });
    }
  });
  return out;
}
const DIRS = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
let sunKey = '', sunMini = false;   // sunMini: 部屋がよく見えるように、細い帯に縮めている
function setMini(on) { sunMini = on; showSun(); placeStick(); }
function showSun() {
  if (!sunOpen) return;
  $('#sunBox').classList.toggle('mini', sunMini); showLux();
  const s = sunAt(settings.season, settings.hour), t = sunTimes(settings.season), deg = Math.round(s.alt / RAD);
  $('#sunRange').value = settings.hour; $('#sunOut').textContent = hhmm(settings.hour);
  $$('#sunSeason button').forEach((b) => { const on = b.dataset.season === settings.season; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  for (const b of ['#sunPlay', '#sunMiniPlay'].map($)) { b.textContent = sunPlay ? '⏸' : '▶'; b.setAttribute('aria-label', sunPlay ? '止める' : '一日の動きを再生'); }
  $('#sunNow').textContent = (s.alt > 0 ? `太陽は${DIRS[Math.round(s.bearing / 45) % 8]}・高さ ${deg}°` : '太陽は沈んでいる') + `（日の出 ${hhmm(t.rise)}・日の入り ${hhmm(t.set)}）`;
  const room = roomName(), key = [room, settings.season, settings.around, JSON.stringify(edits)].join('|');
  if (key === sunKey) return;
  sunKey = key;
  const box = $('#sunLit'); box.textContent = '';
  if (room === '外') box.textContent = '部屋に入ると、その部屋の窓に日が当たる時間が出ます';
  else {
    const list = litTimes(room, settings.season);
    if (!list.length) box.textContent = `${room}：外に面した窓がありません`;
    for (const w of list) box.append(el('div', {}, `${w.name}：`, el('b', {}, w.spans.length ? w.spans.map(([a, b]) => `${hhmm(a)}〜${hhmm(b)}`).join('、') : '直射なし')));
  }
  placeStick();
}
function openSun(on) {
  if (on === sunOpen) return;
  if (on) { openMorn(false); openLoft(false); openKit(false); openDoorC(false); openFloor(false); openPart(false); openLight(false); if (mode !== 'walk') setMode('walk'); $('#panel').hidden = true; } else if (sunPlay) { sunPlay = false; saveSettings(); }
  sunOpen = on; sunMini = false; sunKey = '';
  $('#sunBox').hidden = !on; $('#sunBtn').classList.toggle('on', on); $('#sunBtn').setAttribute('aria-pressed', on);
  if (overhead) applyCut();   // 開いている間は壁を切らない（切ると、本当は壁で止まる光まで入る）
  updateSun(); placeStick(); invalidate();
}
$('#sunBtn').addEventListener('click', () => openSun(!sunOpen));
$('#sunClose').addEventListener('click', () => openSun(false));
$('#sunOpenBtn').addEventListener('click', () => openSun(true));
$('#sunRange').addEventListener('input', (e) => setHour(+e.target.value));
$('#sunMinus').addEventListener('click', () => setHour(settings.hour - 1 / 6));
$('#sunPlus').addEventListener('click', () => setHour(settings.hour + 1 / 6));
$$('#sunSeason button').forEach((b) => b.addEventListener('click', () => setSeason(b.dataset.season)));
$('#sunMin').addEventListener('click', () => setMini(true));
$('#sunMore').addEventListener('click', () => setMini(false));
$('#lampBtn').addEventListener('click', () => { settings.lamp = !settings.lamp; saveSettings(); showLamp(); });
for (const b of ['#sunPlay', '#sunMiniPlay'].map($)) b.addEventListener('click', () => {
  if (sunPlay) { sunPlay = false; saveSettings(); showSun(); return; }
  const t = sunTimes(settings.season);
  if (settings.hour < t.rise - 0.01 || settings.hour > t.set - 0.2) setHour(t.rise);
  sunPlay = true; setMini(true);   // 再生中は部屋が見えるように縮める
});
/** 再生中：1秒でおよそ1時間進める。日の入りで止まる */
let playT = 0;
function stepSun(dt) {
  if (!sunPlay || (playT += dt) < 0.1) return;
  const h = settings.hour + playT * 0.9, end = sunTimes(settings.season).set; playT = 0;
  if (h >= end) { setHour(end); return; }   // 縮めたまま止まる
  setHour(h, true);
}
/** デザインの型を選ぶボタン */
function renderStyles() {
  const box = $('#styleList'); box.textContent = '';
  for (const st of STYLES) {
    const b = el('button', { class: 'style' + (settings.style === st.id ? ' on' : ''), 'data-style': st.id, 'aria-pressed': settings.style === st.id, onclick: () => pickStyle(st.id) });
    const sw = el('span', { class: 'sw' });
    for (const c of [st.siding[1], st.wall, st.floor, st.door, st.cab]) sw.append(el('i', { style: `background:${c}` }));
    b.append(sw, el('b', {}, st.label), el('small', {}, st.note));
    box.append(b);
  }
}
function pickStyle(id) {
  applyStyle(id); saveSettings(); applyPaints(); renderStyles(); showSettings(); shadowDirty = true; invalidate();
  const n = Object.keys(paints).length;
  toast(n ? `デザインを変えました。個別に塗った ${n} か所の色は残しています` : 'デザインを変えました', 2500);
}
$('#sidingSel').addEventListener('change', (e) => { settings.siding = e.target.value; if (settings.extSk !== 'std') { settings.extSk = 'std'; toast('選んでいた KMEW の外壁を外しました', 2500); } saveSettings(); applyPaints(); });
$('#qualityToggle').addEventListener('change', (e) => { settings.quality = e.target.checked ? 'high' : 'light'; saveSettings(); applyQuality(); });
// 建物を建て直すので、保存してから読み込み直す
for (const s of $$('#gapRow select')) s.addEventListener('change', () => { settings[s.dataset.gap] = +s.value; saveSettings(); location.reload(); });
$('#roofHigh').value = settings.roofHigh;
$('#roofHigh').addEventListener('change', (e) => { settings.roofHigh = e.target.value; saveSettings(); location.reload(); });
$('#nextToggle').addEventListener('change', (e) => { settings.sameNext = e.target.checked; saveSettings(); location.reload(); });
$('#aroundToggle').addEventListener('change', (e) => { settings.around = e.target.checked; resetDay(); siteGroup.visible = settings.around; saveSettings(); shadowDirty = true; });

/* ---------- 小さい間取り図 ---------- */
const mapEl = $('#map'), mctx = mapEl.getContext('2d');
const MAP = { x0: -0.8, z0: -1.0, w: 5.0, h: 11.8 };
function drawMap() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), cw = mapEl.clientWidth, ch = mapEl.clientHeight;
  const pw = Math.round(cw * dpr), ph = Math.round(ch * dpr);
  if (mapEl.width !== pw || mapEl.height !== ph) { mapEl.width = pw; mapEl.height = ph; }
  const k = pw / MAP.w, X = (x) => (x - MAP.x0) * k, Z = (z) => (z - MAP.z0) * k;
  const g = mctx; g.clearRect(0, 0, pw, ph);
  const L = levelOf(player.feet);
  const rect = (s) => g.fillRect(X(s.x0), Z(s.z0), Math.max(1, (s.x1 - s.x0) * k), Math.max(1, (s.z1 - s.z0) * k));
  g.fillStyle = '#f4f1ea'; g.fillRect(X(0), Z(L === 0 ? 3.025 : 0), W * k, (L === 0 ? D - 3.025 : D) * k);
  for (const s of mapShapes(L)) {
    if (s.t === 'furn' && !settings.furniture) continue;
    if (s.t === 'stair') { g.strokeStyle = '#a9a39a'; g.lineWidth = 1; g.strokeRect(X(s.x0), Z(s.z0), (s.x1 - s.x0) * k, (s.z1 - s.z0) * k); continue; }
    if (s.t === 'door') continue;
    g.fillStyle = s.t === 'wall' ? '#39424c' : s.t === 'win' ? '#35a0dd' : s.t === 'fix' ? '#c9c3b6' : '#a9bccb';
    if (s.oval) { g.beginPath(); g.ellipse(X((s.x0 + s.x1) / 2), Z((s.z0 + s.z1) / 2), (s.x1 - s.x0) / 2 * k, (s.z1 - s.z0) / 2 * k, 0, 0, 7); g.fill(); } else rect(s);
  }
  g.fillStyle = '#e53935';
  for (const m of memos) if (levelAtY(m.y) === L) { g.beginPath(); g.arc(X(m.x), Z(m.z), 2.5 * dpr, 0, 7); g.fill(); }
  g.save(); g.translate(X(player.x), Z(player.z)); g.rotate(-player.yaw);
  g.fillStyle = '#1565c0'; g.beginPath(); g.moveTo(0, -7 * dpr); g.lineTo(5 * dpr, 5 * dpr); g.lineTo(0, 2 * dpr); g.lineTo(-5 * dpr, 5 * dpr); g.closePath(); g.fill();
  g.restore();
  g.fillStyle = '#1f2933'; g.font = `bold ${11 * dpr}px system-ui, sans-serif`; g.fillText(`${L + 1}F`, 4 * dpr, 13 * dpr);
}
let mapDown = null;
mapEl.addEventListener('pointerdown', (e) => { mapDown = { id: e.pointerId, x: e.clientX, y: e.clientY }; e.preventDefault(); });
mapEl.addEventListener('pointercancel', () => { mapDown = null; });
mapEl.addEventListener('pointerup', (e) => {
  const d = mapDown; mapDown = null;
  if (!d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return;
  const r = mapEl.getBoundingClientRect();
  const x = MAP.x0 + ((e.clientX - r.left) / r.width) * MAP.w, z = MAP.z0 + ((e.clientY - r.top) / r.height) * MAP.h;
  const L = levelOf(player.feet);
  const inside = x > 0 && x < W && z > (L === 0 ? 3.025 : 0) && z < D;
  const from = inside ? FL[L] + 0.05 : (L === 0 ? 0.3 : null);
  const no = () => toast('その場所には立てません');
  if (from === null) { no(); return; }
  // 階段は、表示中の階から上がる段を移動先にする（下の階の段や階段の下へ移らないように）
  let gnd = -Infinity;
  const s = inside ? stairs.find((q) => q.L === L) : null;
  if (s) {
    const wh = winderH(s, x, z);
    if (wh !== null) gnd = wh;
    else if (x >= STAIR.x0 && x <= STAIR.x1 && z >= STAIR.pz && z < s.zEnd) gnd = s.base + (STAIR.winders + 1 + Math.min(s.n - 1, Math.floor((z - STAIR.pz) / s.td))) * s.r;
  }
  if (gnd === -Infinity) {
    gnd = groundAt(x, z, from);
    if (inside && L > 0 && gnd !== -Infinity && levelOf(gnd) !== L) gnd = -Infinity;
  }
  if (gnd === -Infinity || blocked(x, z, gnd)) { no(); return; }
  tp(x, z, gnd);
  e.preventDefault();
});

/* ---------- 俯瞰 ---------- */
// 俯瞰のときに出す人の形（身長の設定どおりの高さ。太さは当たり判定の体の幅）
const figure = new THREE.Group(); figure.visible = false; scene.add(figure);
const figMat = new THREE.MeshStandardMaterial({ color: 0x1565c0, roughness: 0.6 });
const figNose = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.1), new THREE.MeshBasicMaterial({ color: 0xffffff }));
figNose.position.z = -0.13;   // 顔の向き
let figBody = null, figHead = null, figShape = null;
try { figShape = peopleMod?.buildPerson?.({ kind: 'adult', height: 1.7, name: '' }) || null; } catch { figShape = null; }
if (figShape) {
  // 人の形を青一色にして使う（置いてある大人・子どもと見分けられるように）
  figShape.traverse((o) => { if (o.isMesh) { o.material = figMat; o.castShadow = true; } });
  figure.add(figShape);
} else {
  figBody = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 0.8, 1, 16), figMat);
  figHead = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), figMat);
  figure.add(figBody, figHead, figNose);
  for (const m of [figBody, figHead]) m.castShadow = true;
}

function setOverhead(on) {
  overhead = !!on;
  const b = $('#overBtn');
  b.classList.toggle('on', overhead); b.setAttribute('aria-pressed', overhead);
  b.textContent = overhead ? '中へ' : '上から';
  b.setAttribute('aria-label', overhead ? 'この場所に立つ' : '上から見る');
  document.body.classList.toggle('over', overhead);
  $('#overCtl').hidden = !overhead;
  viewL = -1; syncLevel();
  if (overhead) {
    // 最初だけ、細長い建物が画面に大きく入る向きにする（縦長の画面では奥行きを縦に、横長では横に）
    if (!orbit.set) { orbit.set = true; orbit.az = (canvas.clientWidth || 1) < (canvas.clientHeight || 1) ? 0.3 : 1.15; }
    fitView(false);
  }
  resize(); syncCamera(true); showOverCtl(); showThird();
  if (overhead) toast(touch ? '指1本で動かす、2本で拡大・回す。床をタップで人が移動' : 'ドラッグで動かす、右ドラッグで回す、ホイールで拡大', 3500);
}
$('#overBtn').addEventListener('click', () => setOverhead(!overhead));
/** 後ろから見る（自分の後ろ姿ごしに見る）の入り切り */
function setThird(on) {
  settings.third = !!on; saveSettings();
  if (on && overhead) setOverhead(false);
  showThird(); syncCamera(true);
  if (on) toast('自分の後ろから見ています。もう一度押すと目線に戻ります', 2500);
}
function showThird() {
  const b = $('#backBtn'), on = settings.third && !overhead;
  b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
  b.setAttribute('aria-label', on ? '自分の目線で見る' : '自分の後ろから見る');
}
$('#backBtn').addEventListener('click', () => setThird(!(settings.third && !overhead)));
showThird();
function showOverCtl() {
  $('#ovTilt').textContent = (orbitGoal ? orbitGoal.pol : orbit.pol) > 0.3 ? '真上' : '斜め';
  $('#ovCut').textContent = settings.cut ? '壁を高く' : '壁を低く';
  $('#ovCut').disabled = viewL === 3 || mode === 'window' || sunOpen;
}
const goalNow = () => orbitGoal || { az: orbit.az, pol: orbit.pol, dist: orbit.dist, tx: orbit.tx, tz: orbit.tz };
$('#ovL').addEventListener('click', () => { orbitGoal = { ...goalNow(), az: goalNow().az - Math.PI / 4 }; });
$('#ovR').addEventListener('click', () => { orbitGoal = { ...goalNow(), az: goalNow().az + Math.PI / 4 }; });
$('#ovTilt').addEventListener('click', () => { orbitGoal = { ...goalNow(), pol: goalNow().pol > 0.3 ? 0.03 : 0.7 }; showOverCtl(); });
$('#ovFit').addEventListener('click', () => fitView(true));
$('#ovCut').addEventListener('click', () => { settings.cut = !settings.cut; saveSettings(); applyCut(); showOverCtl(); });
/** ボタンで決めた行き先へ、俯瞰のカメラをなめらかに寄せる */
function stepOrbit(dt) {
  if (!orbitGoal) return;
  const k = Math.min(1, dt * 9); let far = 0;
  for (const f of ['az', 'pol', 'dist', 'tx', 'tz']) { const d = orbitGoal[f] - orbit[f]; orbit[f] += d * k; far = Math.max(far, Math.abs(d) * (1 - k)); }
  if (far < 0.002) { Object.assign(orbit, orbitGoal); orbitGoal = null; }
  clampOrbit();
}

/* ---------- 人（大きさの目安）---------- */
const peopleGroup = new THREE.Group(); world.add(peopleGroup);
const PEOPLE = [
  { id: 'adult', kind: 'adult', h: () => settings.adultH / 100, label: () => `大人（身長${settings.adultH}cm）`, seed: [-0.6, -3.4] },
  { id: 'child', kind: 'child', h: () => 0.95, label: () => '3歳の子ども（身長95cm）', seed: [-0.1, -3.1] },
];
let peoplePos = store.get('people.' + PLAN_ID, null);
if (!peoplePos || typeof peoplePos !== 'object') peoplePos = {};
/** (x0,z0) から (x1,z1) へ、壁や段差に遮られずに歩いて行けるなら、着いた先の足元の高さを返す（行けなければ null。家具は無視） */
function reach(x0, z0, feet, x1, z1) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(d / 0.08));
  let f = feet;
  for (let i = 1; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n, g = groundAt(x, z, f);
    if (g === -Infinity || Math.abs(g - f) > STEP || blocked(x, z, g, true)) return null;
    f = g;
  }
  return f;
}
/** (x,z) のまわり（rMin 以上離れた所）で、そこから歩いて行けて立てる場所を探す。avoid: 重ねたくない相手の位置 */
function freeNear(x, z, feet, rMin = 0, avoid = null) {
  for (let r = rMin; r <= 1.8; r += 0.15) for (let a = 0; a < 8; a++) {
    const px = x + r * Math.cos(a * Math.PI / 4), pz = z + r * Math.sin(a * Math.PI / 4);
    const g = r === 0 ? groundAt(px, pz, feet + 0.05) : reach(x, z, feet, px, pz);
    if (g !== null && Math.abs(g - feet) < 0.02 && !blocked(px, pz, g) && !(avoid && Math.hypot(px - avoid.x, pz - avoid.z) < 0.45)) return { x: px, z: pz, feet: g };
    if (r === 0) break;
  }
  return null;
}
function buildPeople() {
  for (const g of [...peopleGroup.children]) { peopleGroup.remove(g); g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
  ST.pick = ST.pick.filter((o) => !o.userData.person);
  if (peopleMod?.buildPerson) for (const q of PEOPLE) {
    let pos = peoplePos[q.id];
    if (!pos || !isFinite(pos.x + pos.z + pos.feet + pos.yaw)) {
      // 最初は2階の LDK に、階のボタンで移ったときの視点のほうを向けて立たせる
      const sp = spots[2] || spots[1], other = peoplePos[q.id === 'adult' ? 'child' : 'adult'], f = freeNear(sp.x + q.seed[0], sp.z + q.seed[1], sp.feet, 0, other);
      if (!f) continue;
      pos = peoplePos[q.id] = { ...f, yaw: Math.atan2(f.x - sp.x, f.z - sp.z) };
    }
    let g;
    try { g = peopleMod.buildPerson({ kind: q.kind, height: q.h(), name: q.label() }); } catch (e) { console.warn('人の形を作れませんでした', e); continue; }
    g.position.set(pos.x, pos.feet, pos.z); g.rotation.y = pos.yaw; g.userData.feet = pos.feet;
    g.traverse((o) => { if (o.isMesh) { o.userData.person = true; o.userData.name = q.label(); ST.pick.push(o); } });
    applyIndoor(g);
    peopleGroup.add(g);
  }
  merge(); showPeople();
}
function showPeople() {
  for (const g of peopleGroup.children) g.visible = !morn && !!settings.people && (!overhead || viewL === 3 || levelOf(g.userData.feet) <= viewL);
  shadowDirty = true;
}
/** 人を、いま立っている場所の目の前（こちら向き）に移す。壁の向こうや、もう1人と同じ場所には置かない */
function putPerson(id) {
  const fx_ = -Math.sin(player.yaw), fz_ = -Math.cos(player.yaw), side = id === 'child' ? 0.28 : -0.28;   // 大人は左、子どもは右に少しずらす
  const other = peoplePos[id === 'adult' ? 'child' : 'adult'];
  let f = null;
  for (const d of [1.1, 0.9, 0.7]) {
    const x = player.x + fx_ * d + Math.cos(player.yaw) * side, z = player.z + fz_ * d - Math.sin(player.yaw) * side, g = reach(player.x, player.z, player.feet, x, z);
    if (g !== null && !blocked(x, z, g) && !(other && Math.hypot(x - other.x, z - other.z) < 0.45)) { f = { x, z, feet: g }; break; }
  }
  f = f || freeNear(player.x, player.z, player.feet, 0.6, other);
  if (!f) { toast('近くに立たせる場所がありません。少し広い所で試してください', 3000); return false; }
  peoplePos[id] = { ...f, yaw: Math.atan2(f.x - player.x, f.z - player.z) };
  store.set('people.' + PLAN_ID, peoplePos);
  if (!settings.people) { settings.people = true; saveSettings(); showSettings(); }
  buildPeople();
  return true;
}
/* ---------- キッチンの色 ---------- */
const KIT = 'f' + fixtures.findIndex((f) => f.kind === 'kitchen'), KIT_SIDE = 'f' + fixtures.findIndex((f) => f.name.startsWith('キッチン横')), KIT_CUP = 'u' + furniture.findIndex((f) => f.kind === 'cupboard');
const KIT_COLORS = {
  door: ['扉', [['#f6f5f1', '白'], ['#cfc7ba', 'グレージュ'], ['#9a9d9f', 'グレー'], ['#2f3134', '黒'], ['#3c4a5e', '紺'], ['#8a9a85', 'くすんだ緑'], ['wood:#d0ae7e', '明るい木目'], ['wood:#a67c52', '中間の木目'], ['wood:#5f4330', '濃い木目']]],
  top: ['天板', [['#f1eee8', '白'], ['#d8cdb9', 'ベージュ'], ['#a7a7a3', 'グレー'], ['#2e2f31', '黒'], ['steel:#c9ccd0', 'ステンレス']]],
  panel: ['壁', [['#f7f7f5', '白'], ['#d5d7d7', '薄いグレー'], ['#cfc7ba', 'グレージュ'], ['#5a5e62', '濃いグレー'], ['#2f3134', '黒']]],
};
const KIT_KEY = { door: KIT + '|*', top: KIT + 't|*', panel: KIT + 'p|*' };
let kitOpen = false;
/** 食器棚を、キッチンの扉と天板に合わせる（外したときは標準へ戻す） */
function matchCup() {
  for (const [k, from] of [[KIT_CUP + '|*', KIT_KEY.door], [KIT_CUP + 't|*', KIT_KEY.top]]) { if (settings.kitSame && paints[from]) paints[k] = paints[from]; else delete paints[k]; }
}
function setKit(part, v) {
  if (v) paints[KIT_KEY[part]] = v; else delete paints[KIT_KEY[part]];
  if (part === 'door') { if (v) paints[KIT_SIDE + '|*'] = v.replace(/^.*:/, ''); else delete paints[KIT_SIDE + '|*']; }
  if (settings.kitSame) matchCup();
  savePaints(); applyPaints(); showKit(); invalidate();
}
function showKit() {
  const box = $('#kitRows'); box.textContent = '';
  for (const [part, [label, list]] of Object.entries(KIT_COLORS)) {
    const now = paints[KIT_KEY[part]] || '', name = list.find(([v]) => v === now)?.[1] || (now ? 'ほかの色' : '標準'), row = el('div', { class: 'kitSw' });
    for (const [v, n] of [['', '標準'], ...list]) {
      const c = v.replace(/^.*:/, '');
      row.append(el('button', { 'data-part': part, 'data-v': v, 'aria-label': `${label}：${n}`, 'aria-pressed': v === now, class: v === now ? 'on' : '', onclick: () => setKit(part, v),
        style: !v ? '' : v.startsWith('wood') ? `background:repeating-linear-gradient(90deg,${c} 0 5px,color-mix(in srgb,${c} 82%,#000) 5px 7px)` : v.startsWith('steel') ? 'background:linear-gradient(135deg,#f1f3f5,#a9aeb4 50%,#e4e7ea)' : `background:${c}` }, v ? '' : '標準'));
    }
    box.append(el('div', { class: 'kitRow' }, el('span', {}, el('b', {}, label), el('small', {}, name)), row));
  }
  $('#kitSame').checked = settings.kitSame;
}
function openKit(on) {
  if (on === kitOpen) return;
  if (on) { openSun(false); openMorn(false); openLoft(false); openDoorC(false); openFloor(false); openPart(false); openLight(false); if (mode !== 'walk') setMode('walk'); $('#panel').hidden = true; showKit(); }
  kitOpen = on; $('#kitBox').hidden = !on; $('#kitBtn').classList.toggle('on', on); $('#kitBtn').setAttribute('aria-pressed', on); placeStick();
}
/* ---------- ドアの色と形（室内: 永大産業 スキスム、玄関: LIXIL エルムーブ2 防火戸） ---------- */
const DOORS = walls.flatMap((w, wi) => (w.ops || []).map((op, oi) => ({ w, op, id: `w${wi}o${oi}`, name: op.name }))).filter((d) => d.op.kind === 'door' && !/防音|浴室/.test(d.name));
const ENT = DOORS.find((d) => d.name.includes('玄関')), ROOMS = DOORS.filter((d) => d !== ENT);
let doorSel = 'all', doorTab = 'c';   // 選んでいるドア（all: 室内ドア全部）と、色・形のどちらを見せるか
const yen = (n) => (n ? n.toLocaleString('ja-JP') + '円' : '');
function swatch([code, name, kind, c], on, act) {
  const dark = c && new THREE.Color(c).getHSL({}).l < 0.3;
  return el('button', { 'data-sk': code, 'aria-label': name, 'aria-pressed': on, class: on ? 'on' : '', onclick: act,
    style: !c ? '' : `color:${dark ? '#fff' : '#333'};background:` + (kind === 'wood' ? `repeating-linear-gradient(90deg,${c} 0 6px,color-mix(in srgb,${c} 88%,#5a4030) 6px 8px)` : kind === 'gloss' || kind === 'metal' ? `linear-gradient(135deg,${c} 55%,#fff 60%,${c} 72%)` : c) }, c ? code : '標準');
}
function shapeBtn(sh, color, on, right, act) { const b = el('button', { 'data-shape': sh.code, 'aria-label': sh.name || sh.code, 'aria-pressed': on, class: on ? 'on' : '', onclick: act }); b.innerHTML = thumb(sh, color, right); b.append(el('span', {}, sh.code)); return b; }
function showDoorC() {
  const box = $('#doorRows'), sel = $('#doorSel'), isEnt = doorSel === ENT.id, st = STYLES.find((q) => q.id === settings.style) || STYLES[0]; box.textContent = ''; sel.textContent = '';
  sel.append(el('option', { value: 'all' }, `室内ドア全部（${ROOMS.length}枚）`), ...ROOMS.map((d) => el('option', { value: d.id }, d.name + (settings.doorEach[d.id] ? '（個別）' : ''))), el('option', { value: ENT.id }, '玄関ドア（エルムーブ2 防火戸）')); sel.value = doorSel;
  for (const b of $$('#doorTabs button')) { b.classList.toggle('on', b.dataset.dt === doorTab); b.setAttribute('aria-pressed', b.dataset.dt === doorTab); }
  const line = (label, sub, kids, cls = '') => box.append(el('div', { class: 'kitRow' }, el('span', {}, el('b', {}, label), el('small', {}, sub)), el('div', { class: 'kitSw ' + cls }, ...kids)));
  if (isEnt) {
    const p = entPick(), rows = p ? LMOVE.filter(([c]) => p.e.colors.includes(c)) : [];
    $('#doorName').textContent = p ? `${p.e.code}型 ${p.e.name}・${p.q.name}（${p.q.code}）` : '標準（商品を選んでいない状態）';
    if (doorTab === 's') line('形', `${ENTS.length}種`, [shapeBtn({ code: '標準', parts: [] }, st.ent, !p, true, () => setEnt('std')), ...ENTS.map((e) => shapeBtn(e, lmove(e.colors.includes(settings.entColor) ? settings.entColor : e.colors[0]).color, p?.e === e, true, () => setEnt(e.code)))], 'shapes');
    else if (p) line('色', `${rows.length}色`, rows.map((q) => swatch(q, q[0] === p.q.code, () => setEnt(p.e.code, q[0])))); else box.append(el('p', { class: 'note' }, '先に「形」を選んでください。形によって選べる色が変わります。'));
  } else {
    const p = doorSel === 'all' ? { q: skism(settings.doorSk), shape: shapeOf(settings.doorShape) || shapeOf('FF') } : doorPick(doorSel), code = p.q ? p.q.code : 'std', y = yen(priceOf(p.shape.code, code));
    $('#doorName').textContent = `${p.q ? `${p.q.name}柄（${p.q.code}・スキスム${p.q.series}）` : '標準の色'}・${p.shape.code}型${y ? `　定価 ${y}〜` : ''}`;
    if (doorTab === 'c') for (const [series, list] of Object.entries(SKISM)) line('スキスム' + series, `${list.length}色`, [...(series === 'S' ? [['std', '標準']] : []), ...list].map((q) => swatch(q, q[0] === code, () => setDoorC(q[0], p.shape.code))));
    else { const L = shapesOf(p.q?.code); line('形', `${L.length}種`, L.map((k) => shapeBtn(shapeOf(k), p.q ? p.q.color : st.door, k === p.shape.code, false, () => setDoorC(code, k))), 'shapes'); }
  }
  $('#doorTrim').checked = settings.doorTrim; $('#doorTrimRow').hidden = isEnt; $('#doorSame').hidden = !settings.doorEach[doorSel];
}
function refreshDoors() {
  const at = $$('#doorRows .kitSw').map((r) => r.scrollLeft);
  saveSettings(); buildWalls(); showDoorC(); shadowDirty = true; invalidate();
  $$('#doorRows .kitSw').forEach((r, i) => { r.scrollLeft = at[i] || 0; });
}
const unpaint = (id) => { if (paints['d' + id + '|*']) { delete paints['d' + id + '|*']; savePaints(); } };
function setDoorC(c, s) {
  const ok = shapesOf(c === 'std' ? undefined : c).includes(s), one = doorSel !== 'all';
  if (!ok) { toast(`この色には ${s}型が無いので、飾りのない FF型にしました`, 3000); s = 'FF'; }
  if (one) { settings.doorEach[doorSel] = { c, s }; unpaint(doorSel); } else { settings.doorSk = c; settings.doorShape = s; }
  refreshDoors();
  if (one || !ok) return;
  const n = ROOMS.filter((d) => settings.doorEach[d.id]).length, k = ROOMS.filter((d) => paints['d' + d.id + '|*']).length;
  if (n + k) toast(`個別に決めたドア ${n + k} 枚は、そのままです`, 3000);
}
function setEnt(s, c) {
  const e = entOf(s); settings.entShape = s; if (c) settings.entColor = c;
  if (e && !e.colors.includes(settings.entColor)) { settings.entColor = e.colors[0]; toast(`${s}型に無い色だったので、${lmove(e.colors[0]).name}にしました`, 3000); }
  unpaint(ENT.id); refreshDoors();
}
/** ドアを選ぶ。go: その前へ行く */
function selDoor(id, go) {
  const d = DOORS.find((q) => q.id === id);
  if (id !== 'all' && !d) { toast('このドアは別の商品なので、ここでは選べません', 2500); return; }
  doorSel = id; showDoorC(); $('#doorRows .on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); placeStick();
  if (!go || !d) return;
  if (d === ENT) { tp((d.op.a + d.op.b) / 2, d.w.at - 1.75, groundAt((d.op.a + d.op.b) / 2, d.w.at - 1.75, 0), Math.PI, -0.12); updateHud(); } else { goWin([d.w, { ...d.op, panes: [[0.5, 1.7]] }]); updateHud(); }
}
/* ---------- 床材（IKUTA・朝日ウッドテック） ---------- */
const WOODS = slabs.map((s, i) => ({ ...s, key: s.key || 's' + i })).filter((s) => s.top === 'wood').map((s) => ({ key: s.key, L: s.y1 > FL[2] - 0.01 ? 2 : s.y1 > FL[1] - 0.01 ? 1 : 0, m2: (Math.min(s.x1, W) - Math.max(s.x0, 0)) * (Math.min(s.z1, D) - Math.max(s.z0, 0)) }));
let floorOpen = false, floorSel = 'all', floorP = 3;   // 選んでいる階（all か 1〜3）と、列の数
function showFloor() {
  const sel = $('#floorSel'), box = $('#floorRows'), all = floorSel === 'all', own = !all && settings['floor' + floorSel] !== 'same'; sel.textContent = ''; box.textContent = '';
  sel.append(el('option', { value: 'all' }, '全部の階'), ...[1, 2, 3].map((n) => el('option', { value: n }, `${n}階${settings['floor' + n] !== 'same' ? '（個別）' : ''}`))); sel.value = floorSel;
  const q = all ? floorOf(settings.floorSk) : floorPick(floorSel - 1), m2 = WOODS.filter((s) => all || s.L === floorSel - 1).reduce((a, s) => a + s.m2, 0), n = Math.ceil(m2 / (q?.series.area || 3.305));
  if (q && !q.series.pat) floorP = q.p;
  $('#floorName').textContent = q ? `${q.series.maker} ${q.series.name}　${q.name}${q.series.pat ? '' : ` ${q.p}P`}（${q.code}）` : '標準（デザインの型の床）';
  $('#floorCost').textContent = q ? `${q.series.kind}。定価 ${yen(q.price)}/梱（約${yen(q.m2)}/㎡）。${all ? '3階ぶん' : floorSel + '階'} 約${Math.round(m2)}㎡ → ${n}梱 約${Math.round(n * q.price / 10000)}万円（税・端材・工事費は別）` : '';
  for (const b of $$('#floorP button')) { const on = !q?.series.pat && +b.dataset.fp === floorP; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.disabled = !!q && !q.both && !on; }
  const chip = (key, name, c, on, pat) => el('button', { 'data-fl': key, 'aria-label': name, 'aria-pressed': on, class: on ? 'on' : '', onclick: () => setFloor(key),
    style: !c ? '' : `color:${new THREE.Color(c).getHSL({}).l < 0.3 ? '#fff' : '#222'};background:repeating-linear-gradient(${pat === 'hb' ? 45 : 0}deg,${c} 0 11px,color-mix(in srgb,${c} 80%,#3a2a20) 11px 12px)${pat === 'pq' ? `,${c}` : ''}` }, el('span', {}, name));
  for (const S of FLOORS) {
    const list = S.list.map((e) => floorOf(`${S.id}_${e[0]}_${floorP}`));
    box.append(el('div', { class: 'floorHead' }, S.maker + ' ' + S.name), el('div', { class: 'kitSw floors' }, ...(S === FLOORS[0] ? [chip('std', '標準', '', !q)] : []), ...list.map((e) => chip(e.key, e.name + (!S.pat && e.p !== floorP ? `（${e.p}Pのみ）` : ''), e.color, q?.key === e.key, S.pat))));
  }
  $('#floorStair').checked = settings.floorStair && settings.stairSk === 'std'; $('#floorSame').hidden = !own;
}
function refreshFloor() {
  const at = $$('#floorRows .kitSw').map((r) => r.scrollLeft), top = $('#floorRows').scrollTop;
  saveSettings(); applyFloor(); showFloor(); resetDay(); shadowDirty = true; invalidate();
  $$('#floorRows .kitSw').forEach((r, i) => { r.scrollLeft = at[i] || 0; }); $('#floorRows').scrollTop = top;
}
function setFloor(key) {
  if (floorSel === 'all') settings.floorSk = key; else settings['floor' + floorSel] = key;
  refreshFloor();
  const n = WOODS.filter((s) => (floorSel === 'all' || s.L === floorSel - 1) && (paints[s.key + '|2'] || paints[s.key + '|*'])).length, m = floorSel === 'all' ? [1, 2, 3].filter((k) => settings['floor' + k] !== 'same') : [];
  if (n) toast(`「色」で塗った床 ${n} か所は、その色のままです`, 3000); else if (m.length) toast(`個別に決めた ${m.join('・')}階は、そのままです`, 3000);
}
function openFloor(on) {
  if (on === floorOpen) return;
  if (on) { openSun(false); openMorn(false); openLoft(false); openKit(false); openDoorC(false); openPart(false); openLight(false); if (mode !== 'walk') setMode('walk'); $('#panel').hidden = true; $('#shareBox').hidden = true; showFloor(); }
  floorOpen = on; $('#floorBox').hidden = !on; placeStick();
  if (on) showPicked();
}
/** 選んでいる床材が見える所まで、一覧を動かす */
function showPicked() {
  for (const b of $$('#floorRows .on')) { $('#floorRows').scrollTop = b.parentNode.offsetTop - 30; b.parentNode.scrollLeft = b.offsetLeft - b.parentNode.offsetLeft - 60; }
}
const FLOOR_AT = [[0.75, 4.85, -Math.PI / 2], [1.45, 6.6, 0.1], [2.02, 6.9, 0]];
function lookFloor(L) { if (overhead) setOverhead(false); const [x, z, yaw] = FLOOR_AT[L]; tp(x, z, FL[L], yaw, innerWidth < 700 ? -0.95 : -0.62);   /* スマホは下半分が画面で隠れるので、より下を向く */ updateHud(); }
$('#floorClose').addEventListener('click', () => openFloor(false));
$('#floorSel').addEventListener('change', (e) => { floorSel = e.target.value === 'all' ? 'all' : +e.target.value; showFloor(); placeStick(); showPicked(); if (floorSel !== 'all') lookFloor(floorSel - 1); });
for (const b of $$('#floorP button')) b.addEventListener('click', () => { floorP = +b.dataset.fp; const q = floorSel === 'all' ? floorOf(settings.floorSk) : floorPick(floorSel - 1); if (q) setFloor(`${q.series.id}_${q.id}_${floorP}`); else showFloor(); });
$('#floorStair').addEventListener('change', (e) => { settings.floorStair = e.target.checked; if (e.target.checked && settings.stairSk !== 'std') { settings.stairSk = 'std'; toast('選んでいた階段の色を外して、2階の床に合わせました', 2500); } refreshFloor(); });
$('#floorSame').addEventListener('click', () => { settings['floor' + floorSel] = 'same'; refreshFloor(); });
$('#floorHere').addEventListener('click', () => { const L = levelOf(player.feet); openFloor(true); if (player.feet < 0.3) lookFloor(L); });
$('#floorGo').addEventListener('click', () => { floorSel = 'all'; lookFloor(1); openFloor(true); });
/* ---------- 外壁・屋根（KMEW）、階段・手すり（永大産業） ---------- */
const PART_KEY = { ext: 'extSk', roof: 'roofSk', stair: 'stairSk', rail: 'railSk' };
let partOpen = false, partTab = 'ext';
/** 外壁の面積（窓を除く。㎡） */
const extArea = () => walls.reduce((n, w, wi) => {
  if (!w.ext) return n;
  const h = (w.L < 2 ? FL[w.L + 1] - (w.y0 ?? FL[w.L]) : CH[2] + ROOF_RISE / 2), both = w.y0 === 0 ? 2 : 1;   // ポーチの壁は両面とも外壁
  return n + both * ((w.b - w.a) * h - effOps(wi).reduce((a, o) => a + (o.b - o.a) * (o.kind === 'win' ? o.panes.reduce((q, p) => q + p[1] - p[0], 0) : (o.head || DOOR_H) - (o.sill || 0)), 0));
}, 0);
/** 屋根の勾配（寸）と、流れの長さ（m） */
const roofSlope = () => { const run = 'sn'.includes(settings.roofHigh) ? D + T : W + T; return { sun: 10 * ROOF_RISE / run, len: Math.hypot(run + 0.1, ROOF_RISE), area: (W + T + 0.1) * (D + T + 0.1) * Math.hypot(run, ROOF_RISE) / run }; };
const man = (v) => `約${Math.round(v / 10000)}万円`;
function showPart() {
  const box = $('#partRows'), k = PART_KEY[partTab], now = settings[k], st = styleOf(); box.textContent = '';
  for (const b of $$('#partTabs button')) { const on = b.dataset.pt === partTab; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  const chip = (key, name, c, mark) => el('button', { 'data-part2': key, 'aria-label': name, 'aria-pressed': key === now, class: key === now ? 'on' : '', onclick: () => setPart(key), style: c ? `background:${c};color:${new THREE.Color(c).getHSL({}).l < 0.42 ? '#fff' : '#222'}` : '' }, el('span', {}, (mark ? '★' : '') + name));
  const row = (head, kids) => box.append(...(head ? [el('div', { class: 'floorHead' }, head)] : []), el('div', { class: 'kitSw floors' }, ...kids));
  let name = '標準（デザインの型の色）', cost = '', warn = '';
  if (partTab === 'ext') {
    const q = sidingOf(now), m2 = extArea();
    if (q) { name = `KMEW ${q.prod.name}　${q.name}（${q.code}）`; cost = `${q.prod.kind}。${q.set}・定価 ${yen(q.price)}/枚（${yen(q.m2)}/㎡）。外壁 約${Math.round(m2)}㎡ → 材料だけで${man(m2 * q.m2)}（税・端材・役物・工事費は別）`; } else name = '標準（設定の「外壁」の種類）';
    SIDINGS.forEach((p, i) => p.sets.forEach(([set, , , list], j) => row(`${p.name}　${set.replace('エクセレージ・', '')}`, [...(i + j ? [] : [chip('std', '標準', '')]), ...list.map((e) => chip(e[0], e[1].replace(/^(QF|QW|MW)/, ''), e[2]))])));
  } else if (partTab === 'roof') {
    const q = roofOf(now), r = roofSlope();
    if (q) { name = `KMEW コロニアルクァッド　${q.name}（${q.code}）`; cost = `平らなスレート屋根。定価 ${yen(ROOF_TSUBO)}/坪。屋根 約${Math.round(r.area)}㎡ → 材料だけで${man(r.area / 3.306 * ROOF_TSUBO)}（税・下葺き・役物・工事費は別）`; } else name = '標準（金属の立平葺き）';
    warn = `いまの想定は ${r.sun.toFixed(1)}寸勾配（高低差 ${ROOF_RISE}m・${{ s: '南', n: '北', e: '東', w: '西' }[settings.roofHigh]}が高い）。コロニアルクァッドは ${ROOF_MIN}寸以上が条件なので、${r.sun < ROOF_MIN ? 'この勾配では葺けません。東か西を高くする（約3.1寸）か、金属の立平葺きにします。' : '勾配の条件は満たしています。'}`;
    box.append(el('p', { class: 'note' + (r.sun < ROOF_MIN ? ' bad' : ''), id: 'roofWarn' }, warn));
    row('カラーベスト コロニアルクァッド', [chip('std', '標準', ''), ...ROOFS.map((e) => chip(...e))]);
  } else if (partTab === 'stair') {
    const q = stairOf(now);
    if (q) { name = `永大 ${q.prod.name}　${q.name}（${q.code}）`; cost = `${q.prod.kind}。${q.prod.set ? `標準セット（3段廻り付き・1階ぶん）の定価 ${man(q.prod.set)} × 2か所。この家は廻り4段なので、金額は変わります（税・工事費は別）` : '標準セットの価格はカタログに載っていません'}`; }
    else if (settings.floorStair && floorPick(1)) name = '2階の床の色に合わせている';
    STAIRSETS.forEach((p, i) => row(p.name, [...(i ? [] : [chip('std', '標準', '')]), ...p.list.map((e) => chip(`${p.id}_${e[0]}`, e[1].replace(/（.*/, ''), e[2]))]));
  } else {
    const q = railOf(now), s = stairOf(settings.stairSk);
    if (q) name = `永大 マルボ21　${q.name}`;
    cost = `直径35mmの丸い手すり。壁とのすき間 37mm。4m で定価 約1.5〜1.6万円（金具・税・工事費は別）${s ? '。★は、選んだ階段の色にカタログが勧める色' : ''}`;
    row('マルボ21（KSBM）', [chip('std', '標準', ''), ...RAILS.map((e) => chip(e[0], e[1].replace(/（.*/, ''), e[2], s?.rec.includes(e[0])))]);
  }
  $('#partName').textContent = name; $('#partCost').textContent = cost + (!settings.lamp && (partTab === 'stair' || partTab === 'rail') ? '。色が分かるように、電気をつけて表示しています' : '');
}
function setPart(key) {
  const at = $$('#partRows .kitSw').map((r) => r.scrollLeft), top = $('#partRows').scrollTop;
  settings[PART_KEY[partTab]] = key; saveSettings(); applyParts(); applyFloor(); if (partTab === 'ext') applyPaints();
  showPart(); shadowDirty = true; invalidate();
  $$('#partRows .kitSw').forEach((r, i) => { r.scrollLeft = at[i] || 0; }); $('#partRows').scrollTop = top;
  const n = partTab === 'ext' ? pickables.filter((m) => (m.userData.sidingFaces || []).some((i) => paints[m.userData.paintKey + '|' + i] || paints[m.userData.paintKey + '|*'])).length : partTab === 'stair' ? ['st0|*', 'st1|*'].filter((k) => paints[k]).length : 0;
  if (n) toast('「色」で塗った所は、その色のままです', 3000);
}
function openPart(on, tab) {
  if (tab) partTab = tab;
  if (on === partOpen && !tab) return;
  if (on) { openSun(false); openMorn(false); openLoft(false); openKit(false); openDoorC(false); openFloor(false); openLight(false); if (mode !== 'walk') setMode('walk'); $('#panel').hidden = true; $('#shareBox').hidden = true; showPart(); }
  partOpen = on; $('#partBox').hidden = !on; placeStick(); showLamp();
  if (on) { lookPart(); $('#partRows').scrollTop = 0; for (const b of $$('#partRows .on')) { $('#partRows').scrollTop = b.parentNode.offsetTop - 30; b.parentNode.scrollLeft = b.offsetLeft - b.parentNode.offsetLeft - 60; } }
}
/** 選んでいる物が見える所へ動く */
function lookPart() {
  const low = innerWidth < 700;
  if (partTab === 'roof') { tp(1.7, -4.6, groundAt(1.7, -4.6, 0), Math.PI, 0); if (!overhead) setOverhead(true); Object.assign(orbit, { az: low ? 0.3 : 1.15, pol: 0.62 }); syncCamera(true); }
  else {
    if (overhead) setOverhead(false);
    const [x, z, y, yaw, pitch] = partTab === 'ext' ? [1.0, -5.2, 0, Math.PI + 0.12, low ? 0.12 : 0.3] : partTab === 'stair' ? [1.85, 3.3, FL[0], -2.15, low ? -0.75 : -0.6] : [2.75, 5.85, FL[1], -0.2, low ? -1.2 : -1.05];
    tp(x, z, partTab === 'ext' ? groundAt(x, z, 0) : y, yaw, pitch);
  }
  updateHud();
}
$('#partClose').addEventListener('click', () => openPart(false));
for (const b of $$('#partTabs button')) b.addEventListener('click', () => openPart(true, b.dataset.pt));
for (const [id, t] of [['#extGo', 'ext'], ['#roofGo', 'roof'], ['#stairGo', 'stair'], ['#railGo', 'rail'], ['#partHere', 'ext']]) $(id).addEventListener('click', () => openPart(true, t));

/* ---------- 照明 ---------- */
const MIRROR = { x: 0.3, y: FL[0] + 1.93, z: 6.3, lm: 500, n: 1, iso: 1, r2: 0.05 };   // 洗面の鏡の上の照明（洗面台に付いている物）
const lampData = () => (settings.lights === 'std' ? LIGHTS0 : settings.lights);
/** その場所の天井の高さ。納戸は屋根の裏、階段の上は吹き抜けの先 */
function ceilAt(L, x, z) {
  if (L === VAULT.L && x < VAULT.x1 && z > VAULT.z0 && z < VAULT.z1) return roofY(x, z);
  const y = slabs.filter((s) => s.y0 > FL[L] + 1.5 && x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1).map((s) => s.y0);
  return y.length ? Math.min(...y) : FL[L] + CH[L];
}
/** 器具を、いちばん近い壁の面に付ける。見つからなければ null */
function onWall(L, x, z) {
  let best = null;
  for (const w of walls) {
    if (w.L !== L || w.y0 !== undefined) continue;
    const v = w.dir === 'v', s = v ? z : x, o = v ? x : z; if (s < w.a + 0.1 || s > w.b - 0.1) continue;
    if (w.ops?.some((q) => s > q.a - 0.06 && s < q.b + 0.06 && q.kind !== 'win')) continue;
    const g = o >= w.at ? 1 : -1; if (w.ext && ((w.at < 0.01 && g < 0) || (w.at > 1 && g > 0))) continue;
    const d = Math.abs(o - w.at); if (!best || d < best.d) best = { d, x: v ? w.at + g * E : x, z: v ? z : w.at + g * E, ry: v ? g * Math.PI / 2 : g > 0 ? 0 : Math.PI };
  }
  return best;
}
function buildLamps() {
  for (const o of [...lampGroup.children]) { lampGroup.remove(o); o.geometry.dispose(); }
  lampList = lampData().map(([t, L, x, z, h, r]) => {
    const q = LAMPS[t], b = q.at === 'w' ? onWall(L, x, z) || { x, z, ry: 0 } : { x, z, ry: r ? Math.PI / 2 : 0 }, top = ceilAt(L, x, z);
    const y = q.at === 'w' ? Math.min(FL[L] + (h || q.h), top - 0.15) : top, cord = q.at === 'p' ? clamp(top - FL[L] - (h || q.h), 0.3, 3) : 0;
    return { t, L, x: b.x, z: b.z, y, cord, ry: b.ry };
  });
  for (let L = 0; L < 3; L++) for (const m of lampMeshes(lampList.filter((l) => l.L === L))) { m.userData.lv = L; lampGroup.add(m); }
  applyIndoor(lampGroup); showLamps(); invalidate();
}
function showLamps() {
  // 俯瞰では天井を外すので、照明の画面を開いているときだけ、浮いた器具を見せる
  for (const m of lampGroup.children) m.visible = !overhead || (lightOpen && m.userData.lv === viewL);
  const l = lampList[lampSel]; lampRing.visible = !!l && lightOpen && (!overhead || l.L === viewL);
  if (l) { const q = LAMPS[l.t]; lampRing.scale.setScalar(Math.max(0.1, q.r + 0.05)); lampRing.position.set(l.x, l.y - (q.at === 'p' ? l.cord : q.at === 'w' ? 0.1 : 0.012), l.z); }
}
const lampRoom = (L, x, z) => rooms.find((r) => r.L === L && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
/** 選んだ器具が見える所へ動いて、そちらを向く */
function lookLamp() {
  const l = lampList[lampSel]; if (!l || overhead) return;
  const r = lampRoom(l.L, l.x, l.z), f = l.L === 0 && l.z < 3.02 ? 0.08 : FL[l.L];
  if (r && (levelOf(player.feet) !== l.L || roomName() !== r.name || Math.hypot(player.x - l.x, player.z - l.z) < 0.7)) {
    let best = null; const st = /^階段/.test(r.name);   // 階段の照明は、下の段に立って見上げる
    for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) {
      const x = r.x0 + 0.3 + (r.x1 - r.x0 - 0.6) * i / 5, z = r.z0 + 0.3 + (r.z1 - r.z0 - 0.6) * k / 5, g = groundAt(x, z, st ? l.y - 1.6 : f + 0.05), d = Math.hypot(x - l.x, z - l.z);
      if (!(st ? g > f - 2.7 : Math.abs(g - f) <= 0.25) || blocked(x, z, g) || lampRoom(l.L, x, z) !== r) continue;
      const s = -Math.abs(d - 1.9); if (!best || s > best.s) best = { s, x, z, g };
    }
    if (best) tp(best.x, best.z, best.g);
  }
  const dx = l.x - player.x, dz = l.z - player.z, y = l.y - l.cord;
  player.yaw = Math.atan2(-dx, -dz); player.pitch = clamp(Math.atan2(y - player.feet - 1.55, Math.hypot(dx, dz)) - (innerWidth < 700 ? 0.42 : 0.3), -1, 0.9); invalidate();
}
function setLights(list, done = true) {
  settings.lights = list.map((q) => q.map((v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)));
  buildLamps(); showLight(); if (done) { saveSettings(); askDay(); }
}
function selLamp(i, look) { lampSel = i; if (lampList[i]) lightL = lampList[i].L; showLight(); showLamps(); if (look) { lookLamp(); showLightLux(); drawMe(); } invalidate(); }
/** 画面の器具を直接押して選ぶ */
function tapLamp(cx, cy) {
  const r = canvas.getBoundingClientRect(); let best = -1, bd = 34;
  for (const [i, l] of lampList.entries()) {
    if (overhead ? l.L !== viewL : roomAt(l.x, FL[l.L] + 1, l.z) !== roomName() || l.L !== levelOf(player.feet)) continue;
    const p = new THREE.Vector3(l.x, l.y - (l.cord ? l.cord - 0.1 : 0), l.z).project(camera); if (p.z > 1) continue;
    const d = Math.hypot((p.x + 1) / 2 * r.width + r.left - cx, (1 - p.y) / 2 * r.height + r.top - cy); if (d < bd) { bd = d; best = i; }
  }
  if (best < 0) return false;
  selLamp(best); return true;
}
const SVGN = 'http://www.w3.org/2000/svg';
const sv = (tag, at) => { const e = document.createElementNS(SVGN, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); return e; };
/** 図の中の、自分の矢印 */
function drawMe() {
  const t = $('#lightMe'); if (!t) return;
  t.style.display = levelOf(player.feet) === lightL ? '' : 'none'; t.setAttribute('transform', `translate(${player.z} ${W - player.x}) rotate(${-player.yaw / RAD - 90})`);
}
/** 横に倒した間取り（左が北、上が東）。器具の点を指で動かす */
function drawLightMap() {
  const s = $('#lightMap'); s.textContent = '';
  const rect = (q, fill) => s.append(sv('rect', { x: q.z0, y: W - q.x1, width: Math.max(0.02, q.z1 - q.z0), height: Math.max(0.02, q.x1 - q.x0), fill }));
  rect({ x0: 0, x1: W, z0: 0, z1: D }, '#f4f1ea');
  for (const q of mapShapes(lightL)) if (q.t !== 'door' && (q.t !== 'furn' || settings.furniture)) rect(q, { wall: '#39434f', win: '#7cc4e8', stair: '#ddd8cd' }[q.t] || '#dfe4e8');
  s.append(sv('path', { id: 'lightMe', d: 'M0 -.2L.14 .16L0 .08L-.14 .16z', fill: '#1565c0', opacity: 0.55 })); drawMe();
  lampList.forEach((l, i) => {
    if (l.L !== lightL) return; const q = LAMPS[l.t], on = i === lampSel;
    const g = sv('g', { 'data-lamp': i, transform: `translate(${l.z} ${W - l.x})` });
    if (q.len) g.append(sv('rect', Math.abs(Math.sin(l.ry)) > 0.5 ? { x: -0.05, y: -q.len / 2, width: 0.1, height: q.len, fill: '#f5a623' } : { x: -q.len / 2, y: -0.05, width: q.len, height: 0.1, fill: '#f5a623' }));
    g.append(sv('circle', { r: on ? 0.2 : 0.15, fill: on ? '#1565c0' : '#f5a623', stroke: '#fff', 'stroke-width': 0.05 })); s.append(g);
  });
}
function showLightLux() {
  if (!lightOpen) return;
  const v = luxHere(); $('#lightLux').textContent = v === null ? '' : `いま居る所：約 ${fmt(roundLux(v))} ルクス・${LUX.find(([m]) => v < m)[1]}`;
}
function showLight() {
  if (!lightOpen) return;
  for (const b of $$('#lightTabs button')) b.classList.toggle('on', +b.dataset.ll === lightL);
  drawLightMap(); showLightLux();
  const l = lampList[lampSel], q = l && LAMPS[l.t], d = l && lampData()[lampSel], r = l && lampRoom(l.L, l.x, l.z);
  $('#lightName').textContent = !l ? '黄色い点が照明。押して選び、そのまま動かせます' : `${q.name}（約${fmt(q.lm)}lm）　` + (r ? `西の壁から ${Math.round((l.x - r.x0 - E) * 100)}cm・北の壁から ${Math.round((l.z - r.z0 - E) * 100)}cm` : '') + `。${q.note}`;
  for (const b of $$('#lightTypes button')) { b.classList.toggle('on', l?.t === b.dataset.lt); b.setAttribute('aria-pressed', l?.t === b.dataset.lt); if (l?.t === b.dataset.lt) { const p = b.parentNode, x = b.offsetLeft - p.offsetLeft; if (x < p.scrollLeft || x + 82 > p.scrollLeft + p.clientWidth) p.scrollLeft = x - 60; } }
  $('#lightTypes').classList.toggle('off', !l); $('#lightDel').disabled = !l; $('#lightTurn').hidden = !q?.len;
  const hi = q && (q.at === 'p' || q.at === 'w'); $('#lightHRow').hidden = !hi;
  if (hi) { const h = d[4] || q.h; $('#lightH').value = h; $('#lightHOut').textContent = `床から ${Math.round(h * 100)}cm`; }
  for (const b of $$('[data-lk]')) b.classList.toggle('on', b.dataset.lk === settings.lampK);
  $('#lightNight').textContent = hourHold !== null && settings.hour === 21 ? '昼で見る' : '夜で見る';
  $('#lightReset').hidden = settings.lights === 'std';
}
function lightNight(on) { settings.hour = on ? 21 : hourHold; updateSun(); showLight(); }
function openLight(on) {
  if (on === lightOpen) return;
  if (on) {
    openSun(false); openMorn(false); openLoft(false); openKit(false); openDoorC(false); openFloor(false); openPart(false); if (mode !== 'walk') setMode('walk'); $('#panel').hidden = true; $('#shareBox').hidden = true;
    if (roomName() === '外') { const p = spots.find((s) => s.label === '2F'); tp(p.x, p.z, p.feet, p.yaw, 0.1); }
    lightL = levelOf(player.feet); lampSel = -1;
  }
  lightOpen = on; $('#lightBox').hidden = !on; showLamps();
  if (on) { hourHold = settings.hour; lightNight(true); } else { settings.hour = hourHold; hourHold = null; settings.lamp = true; saveSettings(); updateSun(); toast('電気をつけた表示にしています。「日当たり」の「電気」で消せます', 3500); }
  showLamp(); placeStick(); if (on) showLight();
}
$('#lightTypes').append(...Object.entries(LAMPS).map(([t, q]) => { const b = el('button', { 'data-lt': t, 'aria-label': q.name, onclick: () => { if (!lampData()[lampSel]) return; setLights(lampData().map((e, i) => (i === lampSel ? [t, e[1], lampList[i].x + (LAMPS[e[0]].at === 'w' && q.at !== 'w' ? Math.sin(lampList[i].ry) * 0.4 : 0), lampList[i].z + (LAMPS[e[0]].at === 'w' && q.at !== 'w' ? Math.cos(lampList[i].ry) * 0.4 : 0), q.h || 0, e[5]] : e))); lookLamp(); } }); b.innerHTML = `<svg viewBox="0 0 40 22">${lampIcon(t)}</svg>`; b.append(el('span', {}, q.name.replace('（ブラケット）', ''))); return b; }));
$('#lightTints').append(...Object.entries(TINTS).map(([k, q]) => el('button', { class: 'btn', 'data-lk': k, onclick: () => { settings.lampK = k; saveSettings(); showLamp(); askDay(); showLight(); } }, q.name)));
for (const b of $$('#lightTabs button')) b.addEventListener('click', () => { lightL = +b.dataset.ll; lampSel = -1; if (levelOf(player.feet) !== lightL || roomName() === '外') { const p = spots.find((s) => s.label === `${lightL + 1}F`); tp(p.x, p.z, p.feet, p.yaw, 0.1); } showLight(); showLamps(); invalidate(); });
$('#lightClose').addEventListener('click', () => openLight(false));
for (const id of ['#lightGo', '#lightHere', '#lightSun']) $(id).addEventListener('click', () => openLight(true));
$('#lightNight').addEventListener('click', () => lightNight(settings.hour !== 21));
$('#lightAdd').addEventListener('click', () => {
  if (lampData().length >= 80) { toast('照明は80台までです'); return; }
  const here = levelOf(player.feet) === lightL && roomName() !== '外', x = here ? player.x : W / 2, z = here ? player.z : D / 2;
  const t = lampList[lampSel]?.t || 'D', q = LAMPS[t]; lampSel = lampData().length;
  setLights([...lampData(), [t, lightL, clamp(x, 0.2, W - 0.2), clamp(z, 0.2, D - 0.2), q.h || 0, 0]]); showLamps(); toast(here ? 'いま居る所の上に付けました。図の青い点を動かせます' : '図の青い点を動かせます', 3000);
});
$('#lightDel').addEventListener('click', () => { const i = lampSel; if (!lampData()[i]) return; lampSel = -1; setLights(lampData().filter((_, k) => k !== i)); showLamps(); });
$('#lightTurn').addEventListener('click', () => setLights(lampData().map((e, i) => (i === lampSel ? [...e.slice(0, 5), 1 - e[5]] : e))));
$('#lightReset').addEventListener('click', () => { if (!confirm('照明を、最初の配置に戻しますか？')) return; settings.lights = 'std'; lampSel = -1; buildLamps(); saveSettings(); askDay(); showLight(); });
{ const h = $('#lightH'), put = (done) => { if (lampData()[lampSel]) setLights(lampData().map((e, i) => (i === lampSel ? [...e.slice(0, 4), +h.value, e[5]] : e)), done); }; h.addEventListener('input', () => put(false)); h.addEventListener('change', () => put(true)); }
{
  const m = $('#lightMap'); let drag = null;
  const pos = (e) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.getScreenCTM().inverse()); return { z: p.x, x: W - p.y }; };
  const move = (x, z, done) => setLights(lampData().map((q, i) => (i === lampSel ? [q[0], q[1], clamp(Math.round(x * 20) / 20, 0.1, W - 0.1), clamp(Math.round(z * 20) / 20, 0.1, D - 0.1), q[4], q[5]] : q)), done);
  m.addEventListener('pointerdown', (e) => {
    e.preventDefault(); const p = pos(e); let best = -1, bd = 0.55;
    lampList.forEach((l, i) => { const d = Math.hypot(l.x - p.x, l.z - p.z) - (i === lampSel ? 0.1 : 0); if (l.L === lightL && d < bd) { bd = d; best = i; } });
    if (best < 0) { const g = groundAt(p.x, p.z, FL[lightL] + 0.05); if (p.x > 0.1 && p.x < W - 0.1 && p.z > 0.1 && p.z < D - 0.1 && g > FL[lightL] - 0.4) { tp(p.x, p.z, g); showLight(); } return; }
    if (best !== lampSel) selLamp(best, true);
    drag = { id: e.pointerId, dx: lampList[best].x - p.x, dz: lampList[best].z - p.z, moved: false, sx: e.clientX, sy: e.clientY }; try { m.setPointerCapture(e.pointerId); } catch { /* 取れなくても動く */ }
  });
  m.addEventListener('pointermove', (e) => { if (!drag || e.pointerId !== drag.id) return; if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return; drag.moved = true; const p = pos(e); move(p.x + drag.dx, p.z + drag.dz, false); });
  const end = (e) => { if (!drag || e.pointerId !== drag.id) return; const mv = drag.moved; drag = null; if (mv) { saveSettings(); askDay(); lookLamp(); } };
  m.addEventListener('pointerup', end); m.addEventListener('pointercancel', end);
  m.addEventListener('keydown', (e) => { const l = lampList[lampSel], d = { ArrowLeft: [0, -0.05], ArrowRight: [0, 0.05], ArrowUp: [0.05, 0], ArrowDown: [-0.05, 0] }[e.key]; if (!l || !d) return; e.preventDefault(); e.stopPropagation(); move(l.x + d[0], l.z + d[1], true); });
}
buildLamps();
let doorCOpen = false;
function openDoorC(on) {
  if (on === doorCOpen) return;
  if (on) { openSun(false); openMorn(false); openLoft(false); openKit(false); openFloor(false); openPart(false); openLight(false); if (mode !== 'walk') setMode('walk'); $('#panel').hidden = true; $('#shareBox').hidden = true; showDoorC(); }
  doorCOpen = on; $('#doorBox').hidden = !on; placeStick();
}
$('#doorClose').addEventListener('click', () => openDoorC(false));
$('#doorSel').addEventListener('change', (e) => selDoor(e.target.value, true));
for (const b of $$('#doorTabs button')) b.addEventListener('click', () => { doorTab = b.dataset.dt; showDoorC(); $('#doorRows .on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); placeStick(); });
$('#doorSame').addEventListener('click', () => { delete settings.doorEach[doorSel]; refreshDoors(); });
$('#doorTrim').addEventListener('change', (e) => { settings.doorTrim = e.target.checked; refreshDoors(); });
$('#doorHere').addEventListener('click', () => openDoorC(true));
$('#entGo').addEventListener('click', () => { if (overhead) setOverhead(false); doorTab = 's'; openDoorC(true); selDoor(ENT.id, true); });
$('#doorGo').addEventListener('click', () => { doorSel = 'all'; if (overhead) setOverhead(false); $('#panel').hidden = true; tp(2.02, 6.45, FL[2], 0, -0.1); updateHud(); openDoorC(true); });
$('#kitBtn').addEventListener('click', () => openKit(!kitOpen));
$('#kitClose').addEventListener('click', () => openKit(false));
$('#kitSame').addEventListener('change', (e) => { settings.kitSame = e.target.checked; saveSettings(); matchCup(); savePaints(); applyPaints(); invalidate(); });
$('#kitGo').addEventListener('click', () => { if (overhead) setOverhead(false); $('#panel').hidden = true; tp(1.62, 7.5, FL[1], 0.68, -0.38); updateHud(); openKit(true); });

/* ---------- 納戸のロフトベッド ---------- */
const loftI = furniture.findIndex((f) => f.kind === 'loft'), LOFT = furniture[loftI];
let loftOpen = false, loftUp = false;   // 高さの画面を開いているか、上に乗っているか
const inVault = () => levelOf(player.feet) === VAULT.L && player.x >= VAULT.x0 && player.x <= VAULT.x1 && player.z >= VAULT.z0 && player.z <= VAULT.z1;
/** ベッドだけ作り直す */
function rebuildLoft() {
  const old = furnGroup.children.find((o) => o.userData.loft);
  if (old) { const ms = new Set(); old.traverse((o) => { if (o.isMesh) { ms.add(o); o.geometry.dispose(); } }); furnGroup.remove(old); ST.pick = ST.pick.filter((o) => !ms.has(o)); }
  ST.col = ST.col.filter((c) => !c.loft); ST.map[2] = ST.map[2].filter((c) => !c.loft);
  cur = ST; buildThing(LOFT, loftI, true);
  merge(); applyPaints(); applyIndoor(furnGroup); applyCut();
}
/** ベッドの上と下の空き（m）。上はマットレスから天井まで（ベッドの四隅の、いちばん低い所と高い所） */
function loftRoom(h = settings.loftH) {
  const c = [LOFT.x0, LOFT.x1].flatMap((x) => [LOFT.z0 + 0.1, LOFT.z1].map((z) => roofY(x, z) - FL[2])), m = h + 0.15;
  return { under: h - 0.12, lo: Math.min(...c) - m, hi: Math.max(...c) - m, sit: settings.height / 100 * 0.53 + 0.05 };
}
function showLoft() {
  const q = loftRoom(), t = settings.height, cm = (v) => Math.round(v * 100);
  $('#loftRange').value = settings.loftH; $('#loftOut').textContent = `${cm(settings.loftH)}cm`;
  const up = q.lo >= q.sit ? `身長${t}cmの人が起き上がれる` : q.hi >= q.sit ? '起き上がれるのは天井の高い側だけ' : '起き上がると頭がつかえる';
  const dn = q.under * 100 >= t + 3 ? `身長${t}cmの人が立てる` : q.under >= 1.25 ? 'かがんで入る（座って使える）' : q.under >= 0.9 ? '床に座れる' : '収納向き';
  $('#loftText').replaceChildren(el('div', {}, el('b', {}, `上の空き ${cm(q.lo)}〜${cm(q.hi)}cm`), `：${up}`), el('div', {}, el('b', {}, `下の空き ${cm(q.under)}cm`), `：${dn}`));
  $('#loftUp').textContent = loftUp ? '下りる' : '上に座って見る';
}
function openLoft(on) {
  if (on === loftOpen) return;
  if (on) { openSun(false); openMorn(false); openDoorC(false); openFloor(false); openPart(false); openLight(false); if (mode !== 'walk') setMode('walk'); $('#panel').hidden = true; if (!settings.furniture) { settings.furniture = true; furnGroup.visible = true; saveSettings(); showStuff(); showSettings(); } }
  else loftDown();
  loftOpen = on; $('#loftBox').hidden = !on; $('#loftBtn').classList.toggle('on', on); $('#loftBtn').setAttribute('aria-pressed', on);
  if (on) showLoft(); placeStick();
}
const loftSeat = () => ({ x: (LOFT.x0 + LOFT.x1) / 2, z: LOFT.z1 - 0.55, y: FL[2] + settings.loftH + 0.15 });
function loftDown() {
  if (!loftUp) return;
  loftUp = false; eyeOver = null; tp(1.3, 4.95, FL[2], Math.PI - 0.3, 0.1); if (loftOpen) showLoft();
}
$('#loftBtn').addEventListener('click', () => openLoft(!loftOpen));
$('#loftClose').addEventListener('click', () => openLoft(false));
$('#loftRange').addEventListener('input', (e) => {
  settings.loftH = +e.target.value; saveSettings(); rebuildLoft();
  if (loftUp) player.feet = loftSeat().y;
  showLoft(); shadowDirty = true; invalidate();
});
$('#loftUp').addEventListener('click', () => {
  if (loftUp) { loftDown(); return; }
  if (overhead) setOverhead(false);
  const s = loftSeat(); loftUp = true; eyeOver = settings.height / 100 * 0.46; tp(s.x, s.z, s.y, 0, 0); showLoft();
});
$('#loftGo').addEventListener('click', () => {
  if (overhead) setOverhead(false);
  $('#panel').hidden = true; tp(1.3, 4.95, FL[2], Math.PI - 0.3, 0.1); updateHud(); openLoft(true);
});

/* ---------- 朝の動き（起きてから出かけるまで）---------- */
let morn = null;   // 見ている間だけ中身がある
const mornGroup = new THREE.Group(); world.add(mornGroup);
const figs = {};
const mornPlace = (q) => roomAt(q.x, q.y + 0.5, q.z).replace(/（.*/, '');
function mornFigs() {
  if (figs.a || !peopleMod?.buildPerson) return;
  for (const p of PERSONS) {
    const g = peopleMod.buildPerson({ kind: p.kind, height: p.h, name: p.name, color: p.color }), r = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.3, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.9 }));
    ring.position.y = 0.015; g.rotation.order = 'YXZ'; r.add(g, ring); applyIndoor(g); mornGroup.add(r); figs[p.id] = { r, g, ring };
  }
}
/** 道順と時刻を計算し直す */
function mornCalc() {
  const res = {};
  for (const kid of ['a', 'b']) res[kid] = simulate(morn.nav, FL, { kid });
  morn.all = res; morn.res = res[settings.kidBy];
  morn.t = clamp(morn.t, 0, morn.res.end);
}
const mornClock = (t) => hhmm(settings.up1 + t / 3600);
function openMorn(on) {
  if (on === !!morn) return;
  if (on) {
    openSun(false); openLoft(false); openKit(false); openDoorC(false); openFloor(false); openPart(false); openLight(false); if (mode !== 'walk') setMode('walk'); $('#panel').hidden = true;
    const st = { x: 2.6, z: -2.6, f: 0 };
    try {
      const m = { t: 0, play: false, mini: false, follow: 'a', lamp: false, hour: settings.hour, third: settings.third, sunT: -1, wall: 0 };
      morn = m; m.nav = createNav(groundAt, (x, z, f) => !blocked(x, z, f), st); mornCalc(); mornFigs();
    } catch (e) { morn = null; console.warn('朝の動きを計算できません', e); toast('家具や窓の配置のため、通り道が見つかりません', 4000); return; }
    if (!overhead) setOverhead(true);
  } else {
    settings.hour = morn.hour; settings.third = morn.third; morn = null; eyeOver = null; saveSettings(); showThird(); updateSun(); showLamp();
  }
  mornGroup.visible = !!morn; $('#mornBox').hidden = !morn; $('#mornBtn').classList.toggle('on', !!morn); $('#mornBtn').setAttribute('aria-pressed', !!morn);
  showPeople(); if (morn) { drawBars(); placeMorn(true); showMorn(); }
  placeStick(); shadowDirty = true; invalidate();
}
/** 自分で歩き始めたら、人を追うのをやめる */
function mornFree() { if (!morn?.follow) return; morn.follow = null; eyeOver = null; showMorn(); toast('自由に歩けます。名前を押すと、また追いかけます', 2500); }
const mornNear = (d) => !!morn && morn.pos && Object.values(morn.pos).some((q) => q.pose !== 'lie' && levelOf(q.y) === d.L && Math.hypot(q.x - d.cx, q.z - d.cz) < 0.95);
function mornLamp() {
  if (!morn || !day?.ready) return;
  const q = morn.pos?.[morn.follow || 'a']; if (!q) return;
  const out = roomAt(q.x, q.y + 0.5, q.z) === '外', v = day.lux(clamp(q.bx ?? q.x, 0.2, W - 0.2), (q.by ?? q.y) + 0.8, clamp(q.bz ?? q.z, 0.2, D - 0.2));
  const all = q.kind === 'sleep' && morn.t < 1;
  morn.lux = out ? null : v; const lamp = !all && !out && v < (morn.lamp ? 70 : 50);
  if (lamp !== morn.lamp) { morn.lamp = lamp; showLamp(); }
}
/** 時刻に合わせて、人・太陽・視点を置く */
function placeMorn(snap) {
  const m = morn; m.pos = {};
  for (const p of m.res.people) {
    const q = m.pos[p.id] = poseAt(m.res, p, m.t), f = figs[p.id]; if (!f) continue;
    const lie = q.pose === 'lie', mine = m.follow === p.id && !overhead && !settings.third && !lie;
    f.r.position.set(q.x, q.y, q.z); f.g.rotation.set(lie ? Math.PI / 2 : 0, q.yaw, 0); f.g.position.y = q.sit ? q.sit + 0.05 - f.g.userData.hip : q.pose === 'walk' ? 0.012 * Math.abs(Math.sin(q.step * 5)) : 0;
    f.g.userData.pose(q.pose, q.step); f.ring.visible = !lie && !mine; f.ring.scale.setScalar(m.follow === p.id ? 1.25 : 0.9);
    f.r.visible = !mine && (!overhead || viewL === 3 || levelOf(q.y) <= viewL);
  }
  const q = m.follow && m.pos[m.follow];
  if (q) {
    const h = PERSONS.find((p) => p.id === m.follow).h;
    player.x = q.bx ?? q.x; player.z = q.bz ?? q.z; player.feet = q.by ?? q.y;
    eyeOver = q.sit ? 0.45 + h * 0.5 : h * 0.93;
    if (q.kind === 'walk' || snap || m.yawFor !== q.label) { const d = Math.atan2(Math.sin(q.yaw - player.yaw), Math.cos(q.yaw - player.yaw)); player.yaw += snap ? d : d * 0.18; if (Math.abs(d) < 0.03 || snap) m.yawFor = q.label; }
    if (snap) syncCamera(true);
  }
  const hour = settings.up1 + m.t / 3600;
  if (Math.abs(hour - m.sunT) > (m.play ? 0.05 : 0.002)) { m.sunT = hour; settings.hour = clamp(hour, 4, 19.5); updateSun(); }
  mornLamp();
  if (snap || ++m.wall % 3 === 0) shadowDirty = true;
  invalidate();
}
function stepMorn(dt) {
  if (!morn) return;
  const m = morn;
  if (m.play) {
    // だれかが歩いているときはゆっくり、みんなが同じ所にいる間は早送り
    const w = Object.entries(m.pos).filter(([, q]) => q.kind === 'walk').map(([id]) => id);
    const rate = !w.length ? 150 : overhead || !m.follow ? 7 : w.includes(m.follow) ? 2.5 : 15;
    let to = m.t + dt * rate;
    // 早送りで、次に歩き出す瞬間を飛び越さない
    if (!w.length) for (const p of m.res.people) for (const s of p.segs) if (s.type === 'walk' && s.pts && s.t0 > m.t && s.t0 < to) to = s.t0;
    m.t = Math.min(to, m.res.end);
    if (m.t >= m.res.end) { m.play = false; m.mini = false; placeMorn(); showMorn(); placeStick(); return; }
  }
  if (m.play || (m.follow && m.yawFor !== m.pos[m.follow].label)) placeMorn();
  if (m.play && (m.ui = (m.ui || 0) + dt) > 0.15) { m.ui = 0; showMorn(true); }
}
const note = (t) => { const d = el('div', {}, t); d.className = 'note'; return d; };
function drawBars() {
  const box = $('#mornBars'), end = morn.res.end; box.textContent = '';
  for (const p of morn.res.people) {
    const bar = Object.assign(el('div'), { className: 'bar3' });
    for (const s of p.segs) {
      const i = document.createElement('i'), w = s.type === 'wait' && s.lie;
      i.className = s.type === 'wait' ? (s.res ? 'w' : w ? 's' : 'm') : s.type;
      i.style.left = `${s.t0 / end * 100}%`; i.style.width = `max(1px, ${(s.t1 - s.t0) / end * 100}%)`; if (s.type === 'do') i.style.background = PERSONS.find((q) => q.id === p.id).color;
      bar.append(i);
    }
    box.append(el('b', {}, p.name.replace(/（.*/, '')), bar);
  }
  const min = (s) => Math.round(s / 60), R = morn.res, o = morn.all[settings.kidBy === 'a' ? 'b' : 'a'], T = $('#mornSum'); T.textContent = '';
  for (const p of R.people) T.append(el('div', {}, el('b', {}, p.name), `：歩く ${Math.round(p.walk)}m・階段 ${p.stairs}回・手が空く ${min(p.idle)}分・順番待ち ${min(p.wait)}分` + (p.wait > 30 ? `（${Object.keys(p.waits).join('・')}）` : '')));
  const sum = (r, k) => r.people.reduce((a, p) => a + p[k], 0), sg = (v, u) => (v === 0 ? '同じ' : `${v > 0 ? '+' : '−'}${Math.abs(v)}${u}`);
  T.append(el('div', {}, `出発 ${mornClock(R.end)}（起床から ${min(R.end)}分）・階段のすれ違い ${R.cross}回`));
  T.append(note(`朝食後の子どもの支度を${settings.kidBy === 'a' ? '大人2' : '大人1'}がすると：出発 ${mornClock(o.end)}（${sg(min(o.end) - min(R.end), '分')}）・階段 ${sg(sum(o, 'stairs') - sum(R, 'stairs'), '回')}・歩く長さ ${sg(Math.round(sum(o, 'walk') - sum(R, 'walk')), 'm')}`));
}
function showMorn(quick) {
  if (!morn) return;
  const m = morn, c = mornClock(m.t), f = m.pos[m.follow || 'a'];
  $('#mornBox').classList.toggle('mini', m.mini);
  $('#mornTime').textContent = c; $('#mornRange').max = m.res.end; $('#mornRange').value = m.t;
  $('#mornMiniText').textContent = `${c} ${m.follow ? f.label : '自由に見る'}`;
  $('#mornLine').style.left = `${m.t / m.res.end * 100}%`;
  if (quick && m.mini) return;
  for (const b of ['#mornPlay', '#mornMiniPlay'].map($)) { b.textContent = m.play ? '⏸' : '▶'; b.setAttribute('aria-label', m.play ? '止める' : '再生'); }
  $$('#mornWho button').forEach((b) => { const on = b.dataset.who === m.follow; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const box = $('#mornNow'); box.textContent = '';
  for (const p of m.res.people) { const q = m.pos[p.id]; box.append(el('div', {}, el('b', {}, p.name.replace(/（.*/, '')), `：${q.label}（${mornPlace(q)}）`)); }
  const v = m.lux; box.append(note(v == null ? '' : `追っている人の場所：電気なしで約 ${fmt(roundLux(v))} ルクス${m.lamp ? '。暗いので電気をつけて表示' : ''}`));
  $('#mornWake').value = String(settings.up1); $('#mornSeason').value = settings.season; $('#mornKid').value = settings.kidBy;
}
function mornSeek(t) { morn.t = clamp(t, 0, morn.res.end); placeMorn(true); showMorn(); }
$('#mornBtn').addEventListener('click', () => openMorn(!morn));
$('#mornClose').addEventListener('click', () => openMorn(false));
for (const b of ['#mornPlay', '#mornMiniPlay'].map($)) b.addEventListener('click', () => {
  const m = morn; if (!m.play && m.t >= m.res.end) m.t = 0;
  m.play = !m.play; if (m.play) m.mini = true;
  placeMorn(); showMorn(); placeStick();
});
$('#mornMoreBox').addEventListener('toggle', placeStick);
$('#mornMin').addEventListener('click', () => { morn.mini = true; showMorn(); placeStick(); });
$('#mornMore').addEventListener('click', () => { morn.mini = false; showMorn(); placeStick(); });
$('#mornRange').addEventListener('input', (e) => { morn.play = false; mornSeek(+e.target.value); });
$('#mornBars').addEventListener('click', (e) => { const r = $('#mornTrack').getBoundingClientRect(); morn.play = false; mornSeek((e.clientX - r.left) / r.width * morn.res.end); });
$$('#mornWho button').forEach((b) => b.addEventListener('click', () => { morn.follow = b.dataset.who; placeMorn(true); showMorn(); }));
for (const [id, k, f] of [['#mornWake', 'up1', Number], ['#mornSeason', 'season', String], ['#mornKid', 'kidBy', String]]) $(id).addEventListener('change', (e) => {
  settings[k] = f(e.target.value); const h = settings.hour; settings.hour = morn.hour; saveSettings(); settings.hour = h;
  mornCalc(); morn.sunT = -1; drawBars(); placeMorn(true); showMorn(); showSettings();
});

/** 俯瞰で床をタップしたら、そこへ移動する */
function overTap(cx, cy) {
  const hit = pick(cx, cy); if (!hit) return;
  if (hit.object.userData.person) return;
  const { x, z } = hit.point, base = viewL === 3 ? 0 : FL[viewL];
  // 階段をタップしたときは、タップした段の高さから足元を探す（床の高さから探すと、段の下の床や下の階の段へ移る）
  const onStair = /^st\d+$/.test(hit.object.userData.paintKey || '');
  let g = groundAt(x, z, (onStair ? hit.point.y : base) + 0.05);
  if (!onStair && g !== -Infinity && viewL < 3 && viewL > 0 && levelOf(g) !== viewL) g = -Infinity;
  if (g === -Infinity || blocked(x, z, g)) { toast('その場所には立てません'); return; }
  tp(x, z, g);
}

/* ---------- 端の引き伸ばしを抑える映し方 ----------
   平らな画面に広い角度をそのまま映すと、同じ物でも画面の端では横に 1/cos² 倍（左右50°で約2.4倍）に伸びる。
   いったん別の面に描き、横方向だけ円筒に沿って映し直す（Panini 投影）。縦の線はまっすぐのまま、端の伸びが約1.2倍に収まる。
   描く範囲（camera の画角）は変えない。画面の中央が少し大きくなり、上下が少し切れる。 */
const pan = { on: false, d: 1, tanM: 1, xM: 1, rt: null, ok: renderer.capabilities.isWebGL2, scene: new THREE.Scene(), cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
pan.mat = new THREE.ShaderMaterial({
  uniforms: { tMap: { value: null }, d: { value: 1 }, xM: { value: 1 }, tanM: { value: 1 }, asp: { value: 1 } },
  vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform highp sampler2D tMap; uniform float d, xM, tanM, asp; varying vec2 vP;
    void main(){
      float x = vP.x * xM, y = vP.y * xM / asp;
      float k = x / (d + 1.0), k2 = k * k;
      float c = (-k2 * d + sqrt(1.0 + k2 * (1.0 - d * d))) / (k2 + 1.0);
      float S = (d + 1.0) / (d + c);
      vec2 r = vec2(k * (d + c) / c, y / (S * c));
      gl_FragColor = vec4(texture2D(tMap, r / vec2(tanM, tanM / asp) * 0.5 + 0.5).rgb, 1.0);
    }`,
  depthTest: false, depthWrite: false, toneMapped: false,
});
pan.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pan.mat));
function panUpdate() {
  const tanM = Math.tan(camera.fov * RAD / 2) * camera.aspect, phi = Math.atan(tanM);
  pan.tanM = tanM; pan.xM = (pan.d + 1) * Math.sin(phi) / (pan.d + Math.cos(phi));
  pan.on = !!settings.panini && pan.ok && !overhead && tanM / pan.xM > 1.05;   // 縦持ちなど左右の角度が小さいとき（およそ50°以下）は差が出ないので使わない
  if ((!pan.on || useFx) && pan.rt) { pan.rt.dispose(); pan.rt = null; }                  // 使わない間は描く面のメモリを返す
}
// メモリ不足などで描画が止まったら、軽い描き方に切り替える。戻ったときは、失われた環境光と影を作り直す
let lostOnce = false;
canvas.addEventListener('webglcontextlost', () => { pan.ok = false; pan.on = false; fxFailed = true; useFx = false; });
canvas.addEventListener('webglcontextrestored', () => {
  if (!lostOnce) { lostOnce = true; pan.ok = renderer.capabilities.isWebGL2; }
  envRT = null; scene.environment = null; bakeEnv();
  shadowDirty = true; resize();
});
// 画面上の位置（-1〜1）→ カメラの位置（-1〜1）。タップした場所を調べるときに使う
function scrToCam(v) {
  if (!pan.on) return v;
  const a = camera.aspect, d = pan.d, x = v.x * pan.xM, y = v.y * pan.xM / a, k = x / (d + 1), k2 = k * k;
  const c = (-k2 * d + Math.sqrt(1 + k2 * (1 - d * d))) / (k2 + 1), S = (d + 1) / (d + c);
  v.x = k * (d + c) / c / pan.tanM; v.y = y / (S * c) / (pan.tanM / a);
  return v;
}
// カメラの位置 → 画面上の位置
function camToScr(v) {
  if (!pan.on) return v;
  const a = camera.aspect, d = pan.d, rx = v.x * pan.tanM, ry = v.y * pan.tanM / a;
  const c = 1 / Math.sqrt(1 + rx * rx), S = (d + 1) / (d + c);
  v.x = S * rx * c / pan.xM; v.y = S * ry * c * a / pan.xM;
  return v;
}
const panSize = new THREE.Vector2();
/** 別の面に描くときの画素数。端の伸びを抑える表示では中央が拡大されるぶん細かく描く（軽い表示のときは等倍） */
function rtSize() {
  renderer.getDrawingBufferSize(panSize);
  const ss = pan.on && settings.quality === 'high' ? Math.min(1.35, pan.tanM / pan.xM) : 1;
  const lim = Math.min(4096, renderer.capabilities.maxTextureSize);
  const cap = touch ? 3.0e6 : 4.2e6;   // 4K などの大きい画面で面が数百MBにならないよう、画素数に上限を置く
  const k = Math.min(ss, lim / panSize.x, lim / panSize.y, Math.max(0.6, Math.sqrt(cap / (panSize.x * panSize.y))));
  return [Math.max(2, Math.round(panSize.x * k)), Math.max(2, Math.round(panSize.y * k))];
}
function panTarget() {
  const [w, h] = rtSize();
  if (!pan.rt) {
    pan.rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, depthBuffer: true });
    pan.rt.isXRRenderTarget = true;                       // この面にも画面と同じ明るさ・色の変換をかけて描く（three.js は画面と XR の面だけに変換をかける）
    pan.rt.texture.colorSpace = THREE.SRGBColorSpace;
    pan.rt.texture.internalFormat = 'RGBA8';              // 指定しないと表示用の面だけ SRGB8_ALPHA8 になり、形式の違いでマルチサンプルの転写が失敗して真っ黒になる
    pan.rt.texture.generateMipmaps = false;
    pan.mat.uniforms.tMap.value = pan.rt.texture;
  } else if (pan.rt.width !== w || pan.rt.height !== h) pan.rt.setSize(w, h);
  const u = pan.mat.uniforms;
  u.d.value = pan.d; u.xM.value = pan.xM; u.tanM.value = pan.tanM; u.asp.value = camera.aspect;
}
/** 描いた画面が真っ黒なら true（仕上げの描画が端末で動かなかったときの見張り。最初の1回だけ調べる） */
function blackFrame() {
  const gl = renderer.getContext(), px = new Uint8Array(4), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  for (const [u, v] of [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.3, 0.75], [0.7, 0.8], [0.5, 0.92]]) {
    gl.readPixels(Math.floor(w * u), Math.floor(h * v), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (px[0] + px[1] + px[2] > 6) return false;
  }
  return true;
}

/* ---------- 毎フレーム ---------- */
function resize() {
  const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  // 画角は画面の長い辺で決める（横長の画面で縦を基準にすると左右が100°を超え、見回すと端が魚眼のように伸びる）
  const asp = w / h;
  camera.fov = overhead ? 40 : asp > 1 ? 2 * Math.atan(Math.tan(settings.fov * RAD / 2) / asp) / RAD : settings.fov;
  camera.near = overhead ? 0.3 : 0.05;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  panUpdate(); invalidate();
}
addEventListener('resize', () => { resize(); placeStick(); });
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { resize(); placeStick(); });

const castCam = new THREE.PerspectiveCamera(1, 1, 0.01, 0.02), castRT = new THREE.WebGLRenderTarget(1, 1);
/** 日当たりを俯瞰で見るとき：見えないように外した天井・上の階・屋根・近所の建物も、影だけは落とす */
function castHidden() {
  const back = [];
  for (const grp of [staticGroup, furnGroup, wallGroup, stuffGroup]) for (const o of grp.children) if (!o.visible && o !== furnGroup) { back.push(o); o.visible = true; }
  if (!bldgGroup.visible) { back.push(bldgGroup); bldgGroup.visible = true; }
  castCam.position.set(0, 500, 0); castCam.rotation.set(Math.PI / 2, 0, 0); castCam.updateMatrixWorld(true);   // 何も映らない向き。影の絵だけ作らせる
  renderer.shadowMap.needsUpdate = true;
  renderer.setRenderTarget(castRT); renderer.render(scene, castCam); renderer.setRenderTarget(null);
  for (const o of back) o.visible = false;
}
function draw() {
  if (shadowDirty) { shadowDirty = false; if (sunOpen && overhead && viewL < 3) castHidden(); else renderer.shadowMap.needsUpdate = true; }
  renderer.toneMappingExposure = exposure;
  tintMarks(useFx ? clamp(0.62 / exposure, 1, 3) : 1);
  if (useFx) {
    try {
      const [w, h] = rtSize();
      fx.render(scene, camera, { width: w, height: h, samples: fxLevel > 0 || w * h > 4e6 ? 2 : 4, ao: fxLevel > 0 ? 0 : touch ? 1 : 2, bloom: 0.3, pan: pan.on ? pan : null });
      if (!fxChecked) { fxChecked = true; if (blackFrame()) throw new Error('画面が黒い'); }
      return;
    } catch (err) {
      useFx = false; fxFailed = true; fx.dispose(); renderer.setRenderTarget(null); panUpdate();
      console.warn('仕上げの描画を使えないので、軽い描き方にします', err);
    }
  }
  if (pan.on) {
    try {
      panTarget();
      renderer.setRenderTarget(pan.rt); renderer.render(scene, camera);
      renderer.setRenderTarget(null); renderer.render(pan.scene, pan.cam);
      return;
    } catch (err) { pan.ok = false; pan.on = false; renderer.setRenderTarget(null); console.warn('端の伸びを抑える表示を使えません', err); }
  }
  renderer.render(scene, camera);
}
const lastPos = new THREE.Vector3(), lastQuat = new THREE.Quaternion();
// 続けて描いているときの速さを見て、遅い端末では仕上げを段階的に省く（1: 隅の暗がりを省く → 2: 仕上げをやめる）
const speed = { t: 0, n: 0, sum: 0 };
function watchSpeed(now) {
  const gap = now - speed.t; speed.t = now;
  if (!useFx || navigator.webdriver || gap > 250) { speed.n = 0; speed.sum = 0; return; }   // 止まっていた後の1枚は数えない。自動の検査では省かない
  speed.sum += gap;
  if (++speed.n < 45) return;
  const avg = speed.sum / speed.n; speed.n = 0; speed.sum = 0;
  if (avg < 50) return;
  if (fxLevel === 0) { fxLevel = 1; invalidate(); return; }
  fxLevel = 2; useFx = false; fx.dispose(); panUpdate(); invalidate();
  toast('動きが重いので、軽い描き方に切り替えました', 3000);
}
let idle = 0, doorTick = 0;
let last = performance.now(), slow = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  let f = 0, s = 0, turn = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
  if (keys.has('KeyD')) s += 1;
  if (keys.has('KeyA')) s -= 1;
  if (keys.has('ArrowLeft')) turn += 1;
  if (keys.has('ArrowRight')) turn -= 1;
  f -= stick.y; s += stick.x;
  player.yaw += turn * dt * 1.9;
  const len = Math.hypot(f, s);
  if (len > 0.05) {
    mornFree();
    const sp = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3.0 : 1.5) * Math.min(1, len) * dt / len;
    const yw = overhead ? orbit.az : player.yaw;   // 俯瞰では、画面の奥を「前」にする
    const sin = Math.sin(yw), cos = Math.cos(yw);
    walk((-sin * f + cos * s) * sp, (-cos * f - sin * s) * sp);
  }
  stepMorn(dt);
  player.eyeY += (player.feet + eyeH() - player.eyeY) * Math.min(1, dt * 12);
  const L = levelOf(player.feet);
  for (const d of doors) {
    const near = !(doorCOpen && (doorSel === 'all' || doorSel === d.id)) && (settings.doorsOpen || mornNear(d) || d.L === L && Math.hypot(player.x - d.cx, player.z - d.cz) < 1.35);   // ドアの色と形を選んでいる間は、見えるように閉めておく
    const to = near ? 1 : 0;
    if (d.amt === to) continue;
    let a = d.amt + (to - d.amt) * Math.min(1, dt * 6);
    if (Math.abs(to - a) < 0.01) a = to;
    d.amt = a; doorAmt[d.id] = a; poseDoor(d); invalidate();
    // 影の描き直しは重いので、動いている間は数フレームに1回、止まったときに必ず1回
    if (a === to || (settings.quality === 'high' && ++doorTick % 3 === 0)) shadowDirty = true;
  }
  stepOrbit(dt); stepSun(dt);
  const ex = expTarget();
  if (Math.abs(ex - exposure) > 0.002) { exposure += (ex - exposure) * Math.min(1, dt * 3); invalidate(); }
  syncCamera();
  // 何も変わっていないときは描かない（置いたままのスマホの電池と発熱を抑える）。取りこぼしに備えて 0.5 秒に1回は描く
  idle += dt;
  if (dirty || shadowDirty || idle > 0.5 || camera.position.distanceToSquared(lastPos) > 1e-10 || 1 - Math.abs(camera.quaternion.dot(lastQuat)) > 1e-10) {
    dirty = false; idle = 0; lastPos.copy(camera.position); lastQuat.copy(camera.quaternion);
    draw();
    watchSpeed(now);
  }
  slow += dt;
  if (slow > 0.12) { slow = 0; updateHud(); }
  requestAnimationFrame(frame);
}
function updateHud() {
  const name = roomName();
  $('#room').textContent = name;
  const ik = name.startsWith('LDK'); $('#kitBtn').hidden = !ik; if (!ik && kitOpen) openKit(false);
  const iv = inVault(); $('#loftBtn').hidden = !iv; if (!iv && loftOpen) openLoft(false);
  if (loftUp && player.feet < loftSeat().y - 0.3) { loftUp = false; eyeOver = null; if (loftOpen) showLoft(); }
  const L = levelOf(player.feet), outside = name === '外';
  syncLevel();
  $$('#spots button').forEach((b) => { const on = +b.dataset.spot === (outside ? 0 : L + 1); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  if (overhead) showOverCtl();
  if (sunOpen && !sunKey.startsWith(name + '|')) showSun(); else if (sunOpen || lightOpen) showLux();
  drawMap();
  const r = canvas.getBoundingClientRect();
  const quiet = overhead || !$('#panel').hidden || !$('#hint').hidden || ['#winBox', '#memoBox', '#paintBox', '#measureBox', '#sunBox', '#mornBox', '#loftBox', '#kitBox', '#doorBox', '#floorBox', '#partBox', '#lightBox', '#shareBox'].some((q) => !$(q).hidden);
  const hit = quiet ? null : pick(r.left + r.width / 2, r.top + r.height / 2);
  const info = $('#info');
  if (hit && hit.object.userData.name) { info.hidden = false; info.textContent = `${hit.object.userData.name}　まで ${hit.distance.toFixed(2)} m`; } else info.hidden = true;
}

/* ---------- 起動 ---------- */
buildStatic();
buildWalls();
buildPeople();
applyIndoor(staticGroup); applyIndoor(wallGroup);
// 前に選んだデザインの型に戻す（外壁の種類は、あとから個別に変えた設定を優先する）
applyDoor(); applyFloor(); applyParts();
if (settings.style !== 'natural') { const sd = settings.siding; applyStyle(settings.style); settings.siding = sd; applyPaints(); }
applyQuality();
updateSun();
renderPalette(); renderChecks(); showSettings(); renderMemoList(); redrawMarks();
// 新しい版が公開されていたら知らせる（ブラウザが古いファイルを持ち続けることがあるため）
let verAsked = 0;
async function checkVersion() {
  if (Date.now() - verAsked < 60000 || document.querySelector('#newVer')) return;
  verAsked = Date.now();
  try {
    const t = await (await fetch(new URL('./plan.js?v=0.22.0', import.meta.url).pathname + '?t=' + Date.now(), { cache: 'no-store' })).text();
    const v = /VERSION = '([^']+)'/.exec(t)?.[1];
    if (!v || v === VERSION) return;
    const b = document.createElement('button');
    b.id = 'newVer'; b.className = 'chip'; b.textContent = '新しい版があります。タップして更新';
    b.style.cssText = 'position:fixed;left:50%;top:calc(60px + env(safe-area-inset-top, 0px));transform:translateX(-50%);z-index:50;border:0;height:44px;padding:0 16px;font-weight:600;background:#1565c0;color:#fff';
    b.addEventListener('click', () => { const u = new URL(location.href); u.searchParams.set('v', v.split(' ')[0]); location.replace(u); });
    document.body.appendChild(b);
  } catch { /* つながらないときは何もしない */ }
}
checkVersion();
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
$('#ver').textContent = `${VERSION}／図面 2026-12-23 版` + (SITE && SITE.credit ? `／${SITE.credit}` : '');
// 「外」の立ち位置。設定で北に隣家を置くと道路側に立てないので、空いている所へ移す
if (blocked(spots[0].x, spots[0].z, 0)) Object.assign(spots[0], [{ x: 1.7, z: 13.8, yaw: 0 }, { x: -0.6, z: -0.6, yaw: -Math.PI / 2 }].find((q) => !blocked(q.x, q.z, 0)) || {});
tp(spots[0].x, spots[0].z, spots[0].feet, spots[0].yaw, 0);
setMode('walk');
function showIntro() {
  const ul = $('#introList'); ul.textContent = '';
  const lines = touch ? ['左下の丸を倒すと歩けます', '画面をなぞると見回せます'] : ['W A S D キーか矢印キーで歩けます', 'ドラッグで見回せます'];
  for (const t of [...lines, '右上の間取り図をタップすると、そこへ移動します', '「上から」で、天井を外して見下ろせます']) ul.append(el('li', {}, t));
  $('#intro').hidden = false; $('#introOk').focus();
}
$('#introOk').addEventListener('click', () => { $('#intro').hidden = true; store.set('intro', 1); });
$('#introAgain').addEventListener('click', () => { $('#panel').hidden = true; showIntro(); });
// 自動の検査（ブラウザを機械で動かすとき）では案内を出さない
if (!store.get('intro', 0) && !navigator.webdriver) showIntro();
$('#sharedBtn').hidden = !shared; if (shared) openShared(true); else if (LINK || location.hash.startsWith('#s=')) toast('このリンクは読めませんでした。もう一度送ってもらってください', 5000);
else toast(touch ? '左下の丸で歩く・画面をなぞって見回す' : 'W A S D キーで歩く・ドラッグで見回す', 4000);
requestAnimationFrame(frame);

/* ---------- 検査用の入口（scripts/check.mjs が使う）---------- */
window.__hw = {
  day: () => { if (dayTimer) makeDay(); day.finish(); return day.stat(); }, luxAt: (x, y, z) => day.lux(x, y, z), dayU,
  ready: true,
  player,
  tp: (x, z, feet, yaw = 0, pitch = 0) => tp(x, z, feet, yaw, pitch),
  walkTo(x, z) {
    for (let i = 0; i < 4000; i++) {
      const dx = x - player.x, dz = z - player.z, d = Math.hypot(dx, dz);
      if (d < 0.02) break;
      const st = Math.min(0.04, d), bx = player.x, bz = player.z;
      moveBy((dx / d) * st, (dz / d) * st);
      if (Math.hypot(player.x - bx, player.z - bz) < 0.004) break;
    }
    syncCamera(true);
    return { x: player.x, z: player.z, feet: player.feet, reached: Math.hypot(x - player.x, z - player.z) < 0.05 };
  },
  room: roomName,
  get northWin() { const wi = walls.findIndex((w) => w.ops?.some((o) => o.lower !== undefined)), oi = walls[wi].ops.findIndex((o) => o.lower !== undefined); return [`w${wi}o${oi}`, `w${wi}o${walls[wi].ops[oi].lower}`]; },
  state: () => ({
    mode, memos, measures: measures.map((q) => ({ mm: q.mm })), paints,
    winEdits: { ...edits.win, ...Object.fromEntries(edits.added.map((a) => [a.id, a])) },
    furniture: settings.furniture, stuff: stuffGroup.visible, stuffMeshes: stuffGroup.children.reduce((n, g) => n + g.children.length, 0), height: settings.height, settings: { ...settings },
    overhead, viewL, wallsCut, orbit: { ...orbit }, exposure, eyeAboveFloor: Math.round((camera.position.y - player.feet) * 1000), fov: camera.fov, pan: pan.on,
    hidden: [staticGroup, wallGroup].reduce((n, g) => n + g.children.filter((o) => !o.visible).length, 0),
    counts: { colliders: colliders.length, pickables: pickables.length, doors: doors.length },
  }),
  ceil: (x, z, f) => { const r = new THREE.Raycaster(new THREE.Vector3(x, f + 2.1, z), new THREE.Vector3(0, 1, 0)); const h = r.intersectObjects(pickables, false)[0]; return h ? h.distance + 2.1 : null; },
  loft: () => ({ ...loftRoom(), h: settings.loftH, up: loftUp, open: loftOpen }),
  floors: () => [0, 1, 2].map((L) => { const q = floorPick(L), m = MAT['fl' + L]; return { key: q ? q.key : 'std', used: staticGroup.children.some((o) => [].concat(o.material).includes(m) || o.children.some((c) => [].concat(c.material).includes(m))), map: m.map?.uuid }; }), stairC: () => stairNow, floorTex: () => TEX.flooringCount(),
  lights: () => ({ list: lampList.map((l) => ({ ...l })), open: lightOpen, sel: lampSel, share: day?.lampShare, saved: settings.lights }), lightBox: (on) => openLight(on),
  parts: () => ({ ext: siding() === SIDING.kmew ? SIDING.kmew.userData.key : 'std', extUsed: wallGroup.children.filter((o) => [].concat(o.material).includes(SIDING.kmew)).length, tex: TEX.flooringCount('kmew'), roof: roofNow, stair: stairNow, rail: railNow, area: extArea(), slope: roofSlope() }), part: openPart,
  doorPick: (id) => { const p = doorPick(id); return { c: p.q?.code || 'std', s: p.shape.code, own: p.own }; }, ent: () => { const p = entPick(); return p && { s: p.e.code, c: p.q.code }; }, doorIds: () => ({ rooms: ROOMS.map((d) => d.id), ent: ENT.id }),
  doorSeen: (id) => { const o = pickables.find((m) => m.userData.paintKey === 'd' + id); return { parts: o.children.length, map: !!o.material.map, color: o.material.color.getHexString(), amt: doorAmt[id] || 0 }; },
  shareUrl, setMode, hits: (x, z, f) => blocked(x, z, f), sun: openSun, morn: openMorn, mornAt: (t) => { mornSeek(t); return morn.pos; }, mornRes: () => morn && { ...morn.res, all: Object.fromEntries(Object.entries(morn.all).map(([k, r]) => [k, { end: r.end, cross: r.cross, people: r.people.map(({ segs, ...p }) => p) }])), t: morn.t, play: morn.play, follow: morn.follow, lamp: morn.lamp },
  sunAt: (s, h) => { const q = sunAt(s, h); return { alt: q.alt / RAD, bearing: q.bearing, ...sunTimes(s) }; }, lit: litTimes, neighbours: () => (SITE ? SITE.buildings.filter((b) => /想定/.test(b.name || '')).map((b) => ({ name: b.name, bb: b.bb, h: b.h })) : []),
  over: setOverhead, orbit, style: pickStyle, styles: STYLES.map((q) => q.id),
  set(k, v) { settings[k] = v; saveSettings(); showSettings(); if (k === 'third') { showThird(); syncCamera(true); } if (k === 'stuff' || k === 'furniture') { furnGroup.visible = settings.furniture; showStuff(); } if (k === 'quality') applyQuality(); if (k === 'panini' || k === 'fov') resize(); if (k === 'siding') applyPaints(); if (k === 'around') siteGroup.visible = v; if (k === 'cut') applyCut(); if (k === 'people' || k === 'adultH') buildPeople(); updateSun(); },
  tapWorld(x, y, z) {
    syncCamera(true);
    const v = new THREE.Vector3(x, y, z).project(camera);
    if (v.z < -1 || v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return false;
    camToScr(v);
    if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return false;
    const r = canvas.getBoundingClientRect();
    handleTap(r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height);
    return true;
  },
  render() { syncCamera(true); if (wallsQueued) { wallsQueued = false; buildWalls(); } if (envTimer) { clearTimeout(envTimer); bakeEnv(); } shadowDirty = true; draw(); },
  fx: () => ({ useFx, fxFailed, fxLevel, pan: pan.on }), people: () => peoplePos, putPerson, light: LIGHT, fxu: fx.uniforms,
  groundAt, blocked,
};
