// 家の3D下見。図面データ（plan.js）から建物を組み立て、人の目の高さで歩き回る。
import * as THREE from '../vendor/three.module.min.js';
import * as TEX from './tex.js';
import {
  VERSION, PLAN_ID, T, W, D, FL, CH, DOOR_H,
  walls, slabs, stairs, STAIR, fixtures, furniture, rooms, spots, checks,
} from './plan.js';

// 細かい形（設備・家具）と周辺の建物は、ファイルがあれば読み込む。無くても箱で動く
const optional = (p) => import(p).catch(() => null);
const [wetMod, furnMod, siteMod] = await Promise.all([optional('./detail/wet.js'), optional('./detail/furniture.js'), optional('./site.js')]);
const detailOf = (item) => (wetMod?.builders?.[item.kind] || furnMod?.builders?.[item.kind] || null);
const SITE = siteMod?.site || null;
if (SITE) for (const b of SITE.buildings) { const xs = b.poly.map((p) => p[0]), zs = b.poly.map((p) => p[1]); b.bb = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]; }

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
const store = {
  get(k, d) { try { const v = localStorage.getItem('hw.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) {
    try { localStorage.setItem('hw.' + k, JSON.stringify(v)); }
    catch { if (!storeWarned) { storeWarned = true; setTimeout(() => toast('この端末には保存できません。閉じると消えます', 4000), 0); } }
  },
};

/* ---------- 保存する状態 ---------- */
const settings = Object.assign({
  height: 170, furniture: true, doorsOpen: false,
  hour: 12, season: 'equinox', siding: 'ceramic', around: true, fov: 70, panini: true,
  quality: touch && (navigator.deviceMemory || 4) < 6 ? 'light' : 'high',
}, store.get('settings', {}));
settings.height = clamp(+settings.height || 170, 100, 195);
settings.hour = clamp(+settings.hour || 12, 5, 19);
settings.fov = clamp(+settings.fov || 70, 50, 100);
if (!['summer', 'equinox', 'winter'].includes(settings.season)) settings.season = 'equinox';
if (!['ceramic', 'metal', 'stucco'].includes(settings.siding)) settings.siding = 'ceramic';
const saveSettings = () => store.set('settings', settings);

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
const saveEdits = () => store.set('edits', edits);
const measures = [];
let mode = 'walk';

/* ---------- three.js ---------- */
const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 400);
camera.rotation.order = 'YXZ';

// 空（球の内側）と、その空を映した環境光
const skyTex = TEX.sky();
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 16), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, toneMapped: false }));
scene.add(skyDome);
{
  const pm = new THREE.PMREMGenerator(renderer), s = new THREE.Scene();
  // 映り込みと全体の明るさに使う空。室内が青くならないよう、見える空より白くする
  const envTex = TEX.sky('#eef2f6', '#ffffff', '#efe9df', '#d9d0c2');
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), new THREE.MeshBasicMaterial({ map: envTex, color: 0xa8a8a8, side: THREE.BackSide })));   // 暗めにして、面の向きによる明るさの差を残す
  scene.environment = pm.fromScene(s, 0.04).texture;
  pm.dispose();
}
const hemi = new THREE.HemisphereLight(0xffffff, 0xd8d1c5, 1.2); scene.add(hemi);   // 下からの色は天井の明るさになる
// 影を落とさない弱い光を2方向から当て、壁の向きごとに明るさを変える（白い面どうしの境目が見えるように）
const fillA = new THREE.DirectionalLight(0xfff6ea, 0.8); fillA.position.set(-0.55, 0.5, -0.8);
const fillB = new THREE.DirectionalLight(0xeaf1ff, 0.4); fillB.position.set(0.75, 0.3, 0.45);
scene.add(fillA, fillB);
const sun = new THREE.DirectionalLight(0xfff4e2, 3.0);
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035;
const sc = sun.shadow.camera; sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 160;
scene.add(sun, sun.target);
sun.target.position.set(W / 2, 3, D / 2);

const std = (o) => new THREE.MeshStandardMaterial(o);
const wallTex = TEX.wallpaper();
const SIDING = {
  ceramic: std({ map: TEX.sidingCeramic('#e4e0d7'), roughness: 0.9 }),
  metal: std({ map: TEX.sidingMetal('#3b4046'), roughness: 0.45, metalness: 0.55 }),
  stucco: std({ map: TEX.plain('#e9e4d8', 16, 2, 0.6), roughness: 1 }),
};
const MAT = {
  wall: std({ map: wallTex, roughness: 0.95 }),
  ceil: std({ map: wallTex, roughness: 0.95, color: 0xfcfcfa }),
  wood: std({ map: TEX.flooring('#c8a379'), roughness: 0.5 }),
  tile: std({ map: TEX.tiles('#a09f9a', 0.3), roughness: 0.75 }),
  bath: std({ map: TEX.tiles('#c9d0d4', 0.1, '#aeb6ba'), roughness: 0.6 }),
  ground: std({ map: TEX.plain('#8d8d89', 22, 2, 1.2), roughness: 1 }),
  lot: std({ map: TEX.plain('#b9b6ad', 18, 2, 0.8), roughness: 1 }),
  road: std({ map: TEX.plain('#55585c', 20, 2, 1.5), roughness: 1 }),
  roof: std({ map: TEX.plain('#55595f', 10, 1, 1), roughness: 0.6, metalness: 0.4 }),
  frame: std({ color: 0xf4f4f1, roughness: 0.5 }),
  frameSel: std({ color: 0xff8f00, roughness: 0.5, emissive: 0x663300 }),
  glass: std({ color: 0xbcd9e4, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.14, depthWrite: false, envMapIntensity: 0.6 }),
  door: std({ map: TEX.woodgrain('#c9ae8c'), roughness: 0.6 }),
  doorEnt: std({ map: TEX.woodgrain('#5a4636'), roughness: 0.5 }),
  doorSound: std({ color: 0xe9e7e2, roughness: 0.6 }),
  trim: std({ color: 0xf1efea, roughness: 0.6 }),
  handle: std({ color: 0xd9dcdf, roughness: 0.25, metalness: 0.9 }),
  dark: std({ color: 0x2b2d30, roughness: 0.6 }),
  cab: std({ color: 0xe0dacd, roughness: 0.7 }), white: std({ color: 0xffffff, roughness: 0.4 }), furn: std({ color: 0x8fa3b5, roughness: 0.8 }),
  stair: std({ map: TEX.woodgrain('#b99468'), roughness: 0.55, side: THREE.DoubleSide }),
  rail: std({ map: TEX.woodgrain('#9a7550'), roughness: 0.5 }),
};
const FACADES = ['#d9d4c8', '#c7c2b8', '#e6e3dc', '#b9b1a4', '#a7adb3', '#d6c9b4', '#8f8a84'].map((c) => std({ map: TEX.facade(c), roughness: 0.9 }));
const EDGE = new THREE.LineBasicMaterial({ color: 0x4d5560 });
const paintCache = new Map();
function matFor(color, double) {
  const k = color + (double ? 'd' : '');
  if (!paintCache.has(k)) paintCache.set(k, std({ color: new THREE.Color(color), map: wallTex, roughness: 0.9, side: double ? THREE.DoubleSide : THREE.FrontSide }));
  return paintCache.get(k);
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
const staticGroup = new THREE.Group(), furnGroup = new THREE.Group(), siteGroup = new THREE.Group(), bldgGroup = new THREE.Group();
siteGroup.add(bldgGroup);
let wallGroup = new THREE.Group();
world.add(staticGroup, wallGroup, siteGroup); staticGroup.add(furnGroup);
const ST = { col: [], pick: [], map: [[], [], []] };   // 変わらないもの
let WL = { col: [], pick: [], map: [[], [], []] };     // 壁
let cur = ST, curParent = staticGroup;
let colliders = [], pickables = [], doors = [];
const doorAmt = {};      // 開き具合を作り直しのあとも保つ
let selWin = null;       // 選択中の窓の id
let shadowDirty = true;
// 俯瞰（上から見る）。viewL: 見せる階（0〜2。3 は屋根まで全部）。curLv: いま作っている物の階
let overhead = false, viewL = 3, curLv = 0;
const orbit = { az: 0.6, pol: 0.7, dist: 17 };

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
  if (o.collide !== false) cur.col.push({ x0, x1, y0, y1, z0, z1, g: o.g || 'fix' });
  if (o.edges) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), EDGE));
  return m;
}

function buildSlab(s, i) {
  if (s.top === 'ground') {
    // 地面は当たり判定だけ広く取り、見た目は周辺の作りに任せる
    cur.col.push({ x0: -200, x1: 200, y0: s.y0, y1: s.y1, z0: -200, z1: 200, g: 'fix' });
    return;
  }
  // 床は「その面を床にする階」に属する（上の階の床＝下の階の天井は、下の階を見るときに隠す）
  curLv = s.top === 'roof' ? 3 : s.y1 > FL[2] - 0.01 ? 2 : s.y1 > FL[1] - 0.01 ? 1 : 0;
  const top = MAT[s.top] || MAT.wood;
  const side = s.top === 'tile' ? MAT.tile : siding();
  const k = 0.001;   // 側面を 1mm 引っ込め、壁の面と同じ平面に重ならないようにする
  const m = box(s.x0 + k, s.x1 - k, s.y0, s.y1, s.z0 + k, s.z1 - k, [side, side, top, MAT.ceil, side, side], { ud: { name: s.name, paintKey: 's' + i, faces: true, sidingFaces: s.top === 'tile' ? [] : [0, 1, 4, 5] }, collide: false });
  cur.col.push({ x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1, z0: s.z0, z1: s.z1, g: 'fix' });
  return m;
}
const siding = () => SIDING[settings.siding] || SIDING.ceramic;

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

function buildWall(w, wi) {
  const L = w.L, fl = FL[L];
  curLv = L;
  const base = w.y0 !== undefined ? w.y0 : fl;
  // 上の階に同じ位置の外壁があるときは、すき間なくつなぐ（階段の吹き抜けで外が見えないように）
  const above = L < 2 && w.ext && walls.some((o) => o.L === L + 1 && o.ext && o.dir === w.dir && o.at === w.at && o.a <= w.a && o.b >= w.b);
  const top = L < 2 ? FL[L + 1] - (above ? 0 : 0.01) : fl + CH[L];
  const cuts = cutsOf(wi);
  const secOf = (s) => cuts.filter((c) => c <= s).length;
  const faces = wallFaces(w);
  const P = (s0, s1, y0, y1, mat, o) => (w.dir === 'v'
    ? box(w.at - o.half, w.at + o.half, y0, y1, s0, s1, mat, o)
    : box(s0, s1, y0, y1, w.at - o.half, w.at + o.half, mat, o));
  const piece = (s0, s1, y0, y1) => {
    if (s1 - s0 < 0.002 || y1 - y0 < 0.002) return;
    const sec = secOf((s0 + s1) / 2);
    const mats = [0, 1, 2, 3, 4, 5].map((i) => (faces.inner.includes(i) ? MAT.wall : (w.ext ? siding() : MAT.wall)));
    P(s0, s1, y0, y1, mats, {
      half: E, ud: { name: w.name, wallIdx: wi, isWall: true, wallL: L, paintKey: `w${wi}s${sec}`, faces: true, sidingFaces: w.ext ? [0, 1, 2, 3, 4, 5].filter((i) => !faces.inner.includes(i)) : [] },
    });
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
  };
  const solid = (s0, s1) => {
    if (s1 - s0 < 0.002) return;
    const pts = [s0, ...cuts.filter((c) => c > s0 + 0.01 && c < s1 - 0.01), s1];
    for (let i = 0; i < pts.length - 1; i++) piece(pts[i], pts[i + 1], base, top);
    shape(L, 'wall', w, s0, s1, E);
  };
  let at = w.a - E + 0.001;   // 端の面は 1mm 引っ込める（直交する壁の面と重ならないように）
  for (const op of effOps(wi)) {
    if (op.a < at - 0.002 || op.b <= op.a) continue;   // 重なった開口は建てない
    solid(at, op.a);
    if (op.kind === 'win') buildWindow(w, wi, op, base, top, piece, P);
    else buildDoor(w, wi, op, base, top, piece, P);
    at = op.b;
  }
  solid(at, w.b + E - 0.001);
}

function shape(L, t, w, s0, s1, half) {
  cur.map[L].push(w.dir === 'v'
    ? { t, x0: w.at - half, x1: w.at + half, z0: s0, z1: s1 }
    : { t, x0: s0, x1: s1, z0: w.at - half, z1: w.at + half });
}

function buildWindow(w, wi, op, base, top, piece, P) {
  const fl = FL[w.L];
  const ud = { name: op.name || '窓', wallIdx: wi, opId: op.id, isWin: true };
  const fm = op.id === selWin ? MAT.frameSel : MAT.frame;
  let y = base;
  for (const [s, h] of [...op.panes].sort((p, q) => p[0] - q[0])) {
    const y0 = Math.max(y, fl + s), y1 = Math.min(top, fl + h);
    if (y1 - y0 < 0.05) continue;
    piece(op.a, op.b, y, y0);
    P(op.a, op.b, y0, y1, MAT.glass, { half: 0.008, ud, cast: false, receive: false });
    const f = 0.045, o = { half: E + 0.012, ud, collide: false };
    P(op.a, op.b, y0, y0 + f, fm, o); P(op.a, op.b, y1 - f, y1, fm, o);
    P(op.a, op.a + f, y0, y1, fm, o); P(op.b - f, op.b, y0, y1, fm, o);
    // 幅が 1m 以上の窓は、引違いの召し合わせ（中央の縦桟）を入れる
    if (op.b - op.a >= 1.0 && y1 - y0 > 0.5) { const c = (op.a + op.b) / 2; P(c - 0.025, c + 0.025, y0 + f, y1 - f, fm, { half: 0.025, ud, collide: false }); }
    y = y1;
  }
  piece(op.a, op.b, y, top);
  shape(w.L, 'win', w, op.a, op.b, 0.03);
}

function buildDoor(w, wi, op, base, top, piece, P) {
  const fl = FL[w.L];
  const sill = op.sill || 0, head = op.head || DOOR_H;
  if (sill > 0) piece(op.a, op.b, base, fl + sill);
  piece(op.a, op.b, fl + head, top);
  const y0 = fl + sill, hgt = head - sill - 0.01, width = op.b - op.a;
  const nm = op.name || 'ドア';
  const ent = nm.includes('玄関'), snd = nm.includes('防音'), pet = nm.includes('ペット');
  const lm = ent ? MAT.doorEnt : snd ? MAT.doorSound : MAT.door, th = snd ? 0.05 : 0.036;
  const ud = { name: nm, paintKey: 'd' + op.id };
  // 枠（左右と上）
  const fo = { half: E + 0.01, ud: { name: nm + 'の枠' }, collide: false };
  P(op.a - 0.022, op.a, y0, y0 + hgt + 0.022, MAT.trim, fo); P(op.b, op.b + 0.022, y0, y0 + hgt + 0.022, MAT.trim, fo);
  P(op.a, op.b, y0 + hgt, y0 + hgt + 0.022, MAT.trim, fo);
  const d = { id: op.id, L: w.L, parts: [], cx: w.dir === 'v' ? w.at : (op.a + op.b) / 2, cz: w.dir === 'v' ? (op.a + op.b) / 2 : w.at };
  const phi = (vx, vz) => Math.atan2(-vz, vx);
  const part = (parent, sx, sy, sz, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  /** 扉1枚（幅 lw）。原点は丁番の下端、+x が扉の先 */
  const makeLeaf = (lw) => {
    const geo = new THREE.BoxGeometry(lw, hgt, th); worldUV(geo, 0, 0, 0);
    const m = new THREE.Mesh(geo, lm);
    m.position.set(lw / 2, hgt / 2, 0);
    Object.assign(m.userData, ud, { def: lm });
    m.castShadow = true; m.receiveShadow = true;
    cur.pick.push(m);
    const hy = clamp(1.0 - sill, 0.2, hgt - 0.1) - hgt / 2;
    if (ent) { for (const s of [1, -1]) part(m, 0.03, Math.min(1.2, hgt * 0.6), 0.03, lw / 2 - 0.09, 0, s * (th / 2 + 0.03), MAT.handle); }
    else if (op.type === 'slide') { for (const s of [1, -1]) part(m, 0.03, 0.16, 0.006, -lw / 2 + 0.06, hy, s * (th / 2 + 0.002), MAT.dark); }
    else { for (const s of [1, -1]) { part(m, 0.02, 0.02, 0.05, lw / 2 - 0.06, hy, s * (th / 2 + 0.025), MAT.handle); part(m, 0.12, 0.02, 0.02, lw / 2 - 0.11, hy, s * (th / 2 + 0.05), MAT.handle); } }
    if (pet && lw > 0.5) { for (const s of [1, -1]) part(m, 0.22, 0.26, 0.004, 0, -hgt / 2 + 0.2, s * (th / 2 + 0.002), MAT.dark); }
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
  if (op.type === 'hinge') leaf(op.hinge === 'a' ? op.a : op.b, op.hinge === 'a' ? 1 : -1, width);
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
  // 手すり（東の壁側。位置と高さは仮）
  const a = new THREE.Vector3(W - E - 0.07, s.base + winders * s.r + 0.75, pz - 0.1);
  const b = new THREE.Vector3(W - E - 0.07, s.top + 0.75, s.zEnd + 0.15);
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, a.distanceTo(b), 12), MAT.rail);
  rail.position.copy(a).lerp(b, 0.5);
  rail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  rail.userData.name = '階段の手すり（位置は仮。高さは段の先から 750mm）'; rail.castShadow = true; rail.userData.lv = s.L;
  curParent.add(rail); cur.pick.push(rail);
}

/** 回り段の上にいるとき、その段の高さを返す */
function winderH(s, x, z) {
  const dx = x - STAIR.px, dn = STAIR.pz - z;
  if (dx < 0 || dx > STAIR.S || dn < 0 || dn > STAIR.S) return null;
  const i = Math.min(STAIR.winders - 1, Math.floor(Math.atan2(dx, dn) / (Math.PI / 2 / STAIR.winders)));
  return s.base + (i + 1) * s.r;
}

function buildThing(f, i, isFurn) {
  const y0 = f.base !== undefined ? f.base : FL[f.L];
  const parent = isFurn ? furnGroup : staticGroup;
  const g = isFurn ? 'furn' : 'fix';
  curLv = f.L;
  const make = f.kind && detailOf(f);
  let built = null;
  if (make) { try { built = make({ ...f, y0 }); } catch (e) { console.warn('細かい形を作れなかったので箱で置きます: ' + f.name, e); } }
  if (built) {
    built.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.name = o.userData.name || f.name;
      o.castShadow = !o.material.transparent; o.receiveShadow = true;
      cur.pick.push(o);
    });
    built.userData.lv = f.L;
    parent.add(built);
    cur.col.push({ x0: f.x0, x1: f.x1, y0, y1: y0 + f.h, z0: f.z0, z1: f.z1, g });
  } else {
    const mat = isFurn ? MAT.furn : (MAT[f.color] || MAT.cab);
    box(f.x0, f.x1, y0, y0 + f.h, f.z0, f.z1, mat, { ud: { name: f.name, paintKey: (isFurn ? 'u' : 'f') + i }, edges: true, parent, g });
  }
  cur.map[f.L].push({ t: isFurn ? 'furn' : 'fix', x0: f.x0, x1: f.x1, z0: f.z0, z1: f.z1 });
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
    const wallMat = b.color ? facadeFor(b.color) : FACADES[i % FACADES.length];
    const m = new THREE.Mesh(geo, [MAT.roof, wallMat]);
    m.castShadow = true; m.receiveShadow = true;
    m.userData.name = b.name || `近所の建物（高さ約${Math.round(b.h)}m。形と高さは地図データから）`;
    bldgGroup.add(m); ST.pick.push(m);
  });
}
const facadeCache = new Map();
function facadeFor(color) { if (!facadeCache.has(color)) facadeCache.set(color, std({ map: TEX.facade(color), roughness: 0.9 })); return facadeCache.get(color); }

function applyPaints() {
  const sd = siding();
  for (const m of pickables) {
    const ud = m.userData;
    if (!ud.paintKey) continue;
    const all = paints[ud.paintKey + '|*'];
    if (Array.isArray(ud.def)) {
      m.material = ud.def.map((d, i) => {
        const c = (ud.faces && paints[ud.paintKey + '|' + i]) || all;
        if (c) return matFor(c);
        return ud.sidingFaces && ud.sidingFaces.includes(i) ? sd : d;
      });
    } else m.material = all ? matFor(all, ud.doubleSide) : ud.def;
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
  if (overhead && (was === 3) !== (v === 3)) fitDist();   // 外と室内を行き来したら、見る距離を合わせ直す
}
/** 俯瞰の距離を、建物が画面に入る値にする（縦長の画面では左右が入るまで離す。俯瞰の画角は縦 40°） */
function fitDist() {
  const cw = canvas.clientWidth || window.innerWidth, ch = canvas.clientHeight || window.innerHeight;
  const need = (W * Math.abs(Math.cos(orbit.az)) + D * Math.abs(Math.sin(orbit.az))) * 0.65 / (Math.tan(20 * RAD) * Math.min(1, cw / ch));
  orbit.dist = clamp(Math.max(viewL === 3 ? 30 : 15, need), 4, 90);
}
/** 俯瞰のとき、見せる階より上の物（天井・上の階・屋根・近所の建物）を隠す */
function applyCut() {
  for (const grp of [staticGroup, furnGroup, wallGroup]) for (const o of grp.children) {
    if (o === furnGroup) continue;
    o.visible = !overhead || (o.userData.lv ?? 0) <= viewL;
  }
  bldgGroup.visible = !overhead || viewL === 3;
  cutMarks();
  shadowDirty = true;
}
/** 俯瞰で隠した階にある印（メモのピン・計測）を隠す */
function cutMarks() {
  const top = overhead && viewL < 3 ? (viewL < 2 ? FL[viewL + 1] : FL[2] + CH[2]) - 0.02 : Infinity;
  for (const o of marks.children) o.visible = (o.userData.y ?? o.position.y) <= top;
}

function buildStatic() {
  cur = ST; curParent = staticGroup;
  slabs.forEach(buildSlab);
  stairs.forEach(buildStair);
  fixtures.forEach((f, i) => buildThing(f, i, false));
  furniture.forEach((f, i) => buildThing(f, i, true));
  buildSite();
  furnGroup.visible = settings.furniture;
  siteGroup.visible = settings.around;
}
function buildWalls() {
  world.remove(wallGroup);
  wallGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  wallGroup = new THREE.Group(); world.add(wallGroup);
  WL = { col: [], pick: [], map: [[], [], []] }; doors = [];
  cur = WL; curParent = wallGroup;
  walls.forEach(buildWall);
  merge(); applyPaints();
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
function updateSun() {
  const lat = 35.77 * RAD, dec = { summer: 23.44, equinox: 0, winter: -23.44 }[settings.season] * RAD, H = (settings.hour - 12) * 15 * RAD;
  const alt = Math.max(3 * RAD, Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H)));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat));   // 南から西回り
  const east = -Math.cos(alt) * Math.sin(az), south = Math.cos(alt) * Math.cos(az);
  const th = ((SITE && SITE.northDeg) || 0) * RAD;   // 図面の北が、真北から西へ回っている角度
  const x = Math.cos(th) * east - Math.sin(th) * south, z = Math.sin(th) * east + Math.cos(th) * south;
  sun.position.set(W / 2 + x * 80, 3 + Math.sin(alt) * 80, D / 2 + z * 80);
  const low = clamp((alt / RAD - 3) / 25, 0, 1);
  sun.intensity = 0.6 + 1.8 * low;
  sun.color.setRGB(1, 0.86 + 0.1 * low, 0.68 + 0.24 * low);
  hemi.intensity = 0.8 + 0.4 * low;
  shadowDirty = true;
}
function applyQuality() {
  const hi = settings.quality === 'high';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, hi ? 2 : 1.5));
  renderer.shadowMap.enabled = hi;
  sun.castShadow = hi;
  const size = hi ? (touch ? 2048 : 4096) : 512;
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  shadowDirty = true; resize();
}

/* ---------- 歩行と当たり判定 ---------- */
const player = { x: spots[0].x, z: spots[0].z, feet: 0, yaw: spots[0].yaw, pitch: 0, eyeY: 0 };
const bodyH = () => settings.height / 100;
const eyeH = () => settings.height / 100 - 0.11;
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
function roomAt(x, y, z) {
  const L = levelOf(y - 0.05);
  for (const r of rooms) if (r.L === L && x >= r.x0 - E && x <= r.x1 + E && z >= r.z0 - E && z <= r.z1 + E) return r.name;
  return '外';
}

function syncCamera(snap) {
  const target = player.feet + eyeH();
  if (snap) player.eyeY = target;
  if (overhead) {
    // 建物の中心を見下ろす。az=水平の向き、pol=真上からの傾き、dist=距離
    const ty = viewL === 3 ? 4.5 : FL[viewL] + 1, sp = Math.sin(orbit.pol);
    camera.position.set(W / 2 + orbit.dist * sp * Math.sin(orbit.az), ty + orbit.dist * Math.cos(orbit.pol), D / 2 + orbit.dist * sp * Math.cos(orbit.az));
    camera.lookAt(W / 2, ty, D / 2);
  } else {
    camera.position.set(player.x, player.eyeY, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
  }
  figure.visible = overhead;
  if (overhead) {
    const h = bodyH(), p = figure.position;
    if (p.x !== player.x || p.y !== player.feet || p.z !== player.z || figHead.position.y !== h - 0.12) shadowDirty = true;
    figure.position.set(player.x, player.feet, player.z); figure.rotation.y = player.yaw;
    figBody.scale.y = h - 0.24; figBody.position.y = (h - 0.24) / 2; figHead.position.y = h - 0.12; figNose.position.y = h - 0.12;
  }
  camera.updateMatrixWorld(true);
  skyDome.position.copy(camera.position);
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
  if (e.code === 'Escape') { closeSheets(); return; }
  if (typing() || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code.startsWith('Arrow') && onRange()) return;   // スライダーの調整に矢印キーを使えるようにする
  keys.add(e.code);
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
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
  const s = ['#winBox', '#memoBox', '#paintBox', '#measureBox'].map($).find((b) => !b.hidden);
  stickEl.style.bottom = s ? `calc(${s.offsetHeight + 56}px + env(safe-area-inset-bottom))` : '';
}

// 俯瞰の拡大・縮小（2本指のつまみ、マウスのホイール）
const pts = new Map();
const zoom = (k) => { orbit.dist = clamp(orbit.dist * k, 4, 90); };
const ptsGap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
canvas.addEventListener('pointerdown', (e) => pts.set(e.pointerId, [e.clientX, e.clientY]));
canvas.addEventListener('pointermove', (e) => {
  if (!pts.has(e.pointerId)) return;
  if (e.buttons === 0) { pts.delete(e.pointerId); return; }
  const before = pts.size === 2 ? ptsGap() : 0;
  pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (overhead && before > 10) { zoom(before / Math.max(10, ptsGap())); look.moved = true; }
});
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => pts.delete(e.pointerId), true);
canvas.addEventListener('wheel', (e) => { if (overhead) { zoom(Math.exp(e.deltaY * 0.0012)); e.preventDefault(); } }, { passive: false });

const look = { id: null, x: 0, y: 0, sx: 0, sy: 0, t: 0, moved: false };
canvas.addEventListener('pointerdown', (e) => {
  if (look.id !== null || e.button > 0) return;
  if (document.activeElement && document.activeElement !== document.body && !$('#memoBox').contains(document.activeElement)) document.activeElement.blur();
  look.id = e.pointerId; look.x = look.sx = e.clientX; look.y = look.sy = e.clientY; look.t = performance.now(); look.moved = false;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== look.id) return;
  const dx = e.clientX - look.x, dy = e.clientY - look.y;
  look.x = e.clientX; look.y = e.clientY;
  if (overhead && pts.size > 1) return;   // 2本指のあいだは回さない（位置だけは追う）
  if (Math.hypot(e.clientX - look.sx, e.clientY - look.sy) > 6) look.moved = true;
  if (!look.moved) return;
  const k = 0.0042;
  if (overhead) { orbit.az -= dx * 0.006; orbit.pol = clamp(orbit.pol - dy * 0.005, 0.03, 1.48); return; }
  player.yaw -= dx * k;
  player.pitch = clamp(player.pitch - dy * k, -1.45, 1.45);
});
const endLook = (e) => {
  if (e.pointerId !== look.id) return;
  look.id = null;
  if (e.type === 'pointerup' && !look.moved && performance.now() - look.t < 600) handleTap(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', endLook); canvas.addEventListener('pointercancel', endLook);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

/* ---------- タップした場所を調べる ---------- */
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const hiddenObj = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return true; return false; };
function pick(cx, cy) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  scrToCam(ndc);
  syncCamera();
  world.updateMatrixWorld(true);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(pickables, false);
  return hits.find((h) => !hiddenObj(h.object)) || null;
}
function handleTap(cx, cy) {
  if (mode === 'walk') { if (overhead) overTap(cx, cy); return; }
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
  cutMarks();
}

/* ---------- メモ ---------- */
let pendingMemo = null;
function startMemo(hit) {
  const p = hit.point;
  const keep = $('#memoBox').hidden ? '' : $('#memoText').value;   // 書きかけの文字は残す
  pendingMemo = {
    x: p.x, y: p.y, z: p.z, on: hit.object.userData.name || '', room: roomAt(p.x, p.y, p.z),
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
$('#paintCustom').addEventListener('input', (e) => { paintColor = e.target.value; renderPalette(); });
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
/** 窓が動ける範囲（同じ壁のほかの開口・直交する壁・壁の端のあいだ） */
function gapFor(wi, id, center) {
  const w = walls[wi];
  let lo = w.a + E + 0.03, hi = w.b - E - 0.03;
  // 直交する壁は、その面まで（余白を足すと、図面の脱衣室の窓が範囲の外になる）
  const stops = effOps(wi).filter((o) => o.id !== id).map((o) => [o.a - 0.05, o.b + 0.05]).concat(cutsOf(wi).map((c) => [c - E, c + E]));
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
  const over = effOps(wi).find((o) => o.kind === 'win' && s > o.a - 0.05 && s < o.b + 0.05);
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
function selectWin(id) {
  disarm($('#winDelete'));
  selWin = id; buildWalls();
  const f = findOp(id); if (!f) { $('#winBox').hidden = true; selWin = null; placeStick(); return; }
  const { w, op } = f, len = w.b - w.a;
  $('#winTitle').textContent = `${op.name || '窓'}（${w.name}）`;
  $('#winPosLabel').textContent = w.dir === 'v' ? '北からの位置' : '西からの位置';
  const set = (sel, min, max) => { const r = $(sel); r.min = min; r.max = max; };
  set('#winPos', 0, mm(len)); set('#winWidth', 200, Math.min(3400, mm(len)));
  set('#winSill', 0, mm(CH[w.L]) - 200); set('#winHeight', 200, mm(CH[w.L]));
  $('#winRevert').hidden = !!op.added;
  $('#winBox').hidden = false;
  showWin(); placeStick();
}
/** 窓の実際の値を、スライダーと数字に書き戻す。skip は操作中のスライダー */
function showWin(skip) {
  const f = selWin && findOp(selWin); if (!f) return;
  const { w, op } = f, pane = op.panes[op.panes.length - 1];
  const vals = { winPos: mm((op.a + op.b) / 2 - w.a), winWidth: mm(op.b - op.a), winSill: mm(pane[0]), winHeight: mm(pane[1] - pane[0]) };
  for (const k of Object.keys(vals)) if (k !== skip) $('#' + k).value = vals[k];
  $('#winPosOut').textContent = `${fmt(mm(op.a - w.a))}〜${fmt(mm(op.b - w.a))}`;
  $('#winWidthOut').textContent = fmt(mm(op.b - op.a)) + ' mm';
  $('#winSillOut').textContent = fmt(mm(pane[0])) + ' mm';
  $('#winHeightOut').textContent = `${fmt(mm(pane[1] - pane[0]))} mm`;
}
function applyWinInput(e) {
  const f = selWin && findOp(selWin); if (!f) return;
  const { wi, w, op } = f, p0 = op.panes[op.panes.length - 1];
  const gap = gapFor(wi, op.id, (op.a + op.b) / 2); if (!gap) return;
  // 動かしたスライダーの値だけを読む（ほかの3本は 10mm 刻みに丸められているので使わない）
  const v = { winPos: (op.a + op.b) / 2 - w.a, winWidth: op.b - op.a, winSill: p0[0], winHeight: p0[1] - p0[0] };
  v[e.target.id] = +e.target.value / 1000;
  const width = clamp(v.winWidth, 0.2, gap.hi - gap.lo);
  const c = clamp(w.a + v.winPos, gap.lo + width / 2, gap.hi - width / 2);
  const panes = op.panes.map((p) => [...p]), last = panes.length - 1;
  const minSill = last > 0 ? panes[last - 1][1] + 0.05 : 0;
  const sill = clamp(v.winSill, minSill, CH[w.L] - 0.2);
  const hgt = clamp(v.winHeight, 0.2, CH[w.L] - sill);
  panes[last] = [sill, sill + hgt];
  const rec = { a: c - width / 2, b: c + width / 2, panes };
  if (op.added) Object.assign(edits.added.find((a) => a.id === op.id), rec); else edits.win[op.id] = rec;
  showWin(e.target.id); queueWalls();
}
for (const id of ['#winPos', '#winWidth', '#winSill', '#winHeight']) { $(id).addEventListener('input', applyWinInput); $(id).addEventListener('change', () => { saveEdits(); showWin(); }); }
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
  if (effOps(f.wi).some((p) => p.id !== selWin && p.a < o.b + 0.05 && p.b > o.a - 0.05)) { toast('元の位置にほかの窓があります。先にその窓を動かすか消してください', 3500); return; }
  delete edits.win[selWin]; saveEdits(); selectWin(selWin);
});
$('#winResetAll').addEventListener('click', (e) => twice(e.currentTarget, () => { edits = { plan: PLAN_ID, win: {}, added: [] }; saveEdits(); selWin = null; $('#winBox').hidden = true; buildWalls(); renderWinList(); placeStick(); }));

function winChangeLines() {
  const lines = [], ids = [];   // ids: 消した窓の id（一覧に「図面に戻す」を出す）
  const desc = (w, o) => {
    const from = w.dir === 'v' ? '北端' : '西端';
    const ps = [...o.panes].sort((p, q) => p[0] - q[0]).map((p) => `床から ${fmt(mm(p[0]))}〜${fmt(mm(p[1]))}mm`).join(' と ');
    return `壁の${from}から ${fmt(mm(o.a - w.a))}〜${fmt(mm(o.b - w.a))}mm（幅 ${fmt(mm(o.b - o.a))}mm）、${ps}`;
  };
  walls.forEach((w, wi) => {
    (w.ops || []).forEach((op, oi) => {
      const id = `w${wi}o${oi}`, e = edits.win[id]; if (!e || op.kind !== 'win') return;
      ids.push(e.del ? id : null);
      lines.push(e.del ? `【削除】${op.name}（${w.name}）` : `【変更】${op.name}（${w.name}）：${desc(w, e)}。図面は ${desc(w, op)}`);
    });
    edits.added.filter((a) => a.wall === wi).forEach((a) => { lines.push(`【追加】${w.name}：${desc(w, a)}`); ids.push(null); });
  });
  lines.ids = ids;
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
      if (effOps(+m[1]).some((p) => p.a < o.b + 0.05 && p.b > o.a - 0.05)) { toast('元の位置にほかの窓があります。先にその窓を動かすか消してください', 3500); return; }
      delete edits.win[id]; saveEdits(); buildWalls(); renderWinList();
    } }, '図面に戻す'));
    ul.append(li);
  });
  box.append(ul);
}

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
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('コピーしました'); }
  catch {
    const ta = el('textarea'); ta.value = text; document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* 下で知らせる */ }
    ta.remove();
    toast(ok ? 'コピーしました' : 'コピーできませんでした。「テキストで保存」を使ってください', 3500);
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
const HINTS = { memo: 'メモを付けたい場所をタップ', window: '窓をタップ：動かす／壁をタップ：窓を足す' };
function closeSheets() {
  if (!$('#memoBox').hidden) endMemo();
  if (!$('#winBox').hidden) closeWin();
}
function setMode(m) {
  mode = m;
  closeSheets();
  measureA = null;
  $$('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  $('#measureBox').hidden = m !== 'measure';
  $('#paintBox').hidden = m !== 'paint';
  $('#hint').hidden = !HINTS[m]; $('#hint').textContent = HINTS[m] || '';
  placeStick(); redrawMarks();
}
$$('#modes button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$$('#spots button').forEach((b) => b.addEventListener('click', () => { const s = spots[+b.dataset.spot]; tp(s.x, s.z, s.feet, s.yaw, 0); }));
$('#menuBtn').addEventListener('click', () => { const p = $('#panel'); p.hidden = !p.hidden; if (!p.hidden) renderMemoList(); });
$('#panelClose').addEventListener('click', () => { $('#panel').hidden = true; });
$$('.tabs button[data-tab]').forEach((b) => b.addEventListener('click', () => {
  $$('.tabs button[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
  for (const t of ['memos', 'checks', 'settings']) $('#tab-' + t).hidden = t !== b.dataset.tab;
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
  $('#doorToggle').checked = settings.doorsOpen;
  $('#hourRange').value = settings.hour;
  const hh = Math.floor(settings.hour), mi = Math.round((settings.hour - hh) * 60);
  $('#hourOut').textContent = `${hh}:${String(mi).padStart(2, '0')}`;
  $('#seasonSel').value = settings.season;
  $('#sidingSel').value = settings.siding;
  $('#qualityToggle').checked = settings.quality === 'high';
  $('#fovRange').value = settings.fov; $('#fovOut').textContent = settings.fov + '°';
  $('#panToggle').checked = !!settings.panini;
  $('#aroundToggle').checked = settings.around;
  $('#aroundRow').hidden = !SITE;
}
$('#heightRange').addEventListener('input', (e) => { settings.height = +e.target.value; saveSettings(); showSettings(); });
$('#fovRange').addEventListener('input', (e) => { settings.fov = +e.target.value; saveSettings(); showSettings(); resize(); });
$('#panToggle').addEventListener('change', (e) => { settings.panini = e.target.checked; saveSettings(); resize(); });
$('#furnToggle').addEventListener('change', (e) => {
  settings.furniture = e.target.checked; furnGroup.visible = settings.furniture; saveSettings(); shadowDirty = true;
});
$('#doorToggle').addEventListener('change', (e) => { settings.doorsOpen = e.target.checked; saveSettings(); });
$('#hourRange').addEventListener('input', (e) => { settings.hour = +e.target.value; saveSettings(); showSettings(); updateSun(); });
$('#seasonSel').addEventListener('change', (e) => { settings.season = e.target.value; saveSettings(); updateSun(); });
$('#sidingSel').addEventListener('change', (e) => { settings.siding = e.target.value; saveSettings(); applyPaints(); });
$('#qualityToggle').addEventListener('change', (e) => { settings.quality = e.target.checked ? 'high' : 'light'; saveSettings(); applyQuality(); });
$('#aroundToggle').addEventListener('change', (e) => { settings.around = e.target.checked; siteGroup.visible = settings.around; saveSettings(); shadowDirty = true; });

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
    rect(s);
  }
  g.fillStyle = '#e53935';
  for (const m of memos) if (levelOf(m.y - 0.05) === L) { g.beginPath(); g.arc(X(m.x), Z(m.z), 2.5 * dpr, 0, 7); g.fill(); }
  g.save(); g.translate(X(player.x), Z(player.z)); g.rotate(-player.yaw);
  g.fillStyle = '#1565c0'; g.beginPath(); g.moveTo(0, -7 * dpr); g.lineTo(5 * dpr, 5 * dpr); g.lineTo(0, 2 * dpr); g.lineTo(-5 * dpr, 5 * dpr); g.closePath(); g.fill();
  g.restore();
  g.fillStyle = '#1f2933'; g.font = `bold ${11 * dpr}px system-ui, sans-serif`; g.fillText(`${L + 1}F`, 4 * dpr, 13 * dpr);
}
mapEl.addEventListener('pointerdown', (e) => {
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
const figBody = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 0.8, 1, 16), figMat);
const figHead = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), figMat);
const figNose = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.1), new THREE.MeshBasicMaterial({ color: 0xffffff }));
figNose.position.z = -0.13;   // 顔の向き
figure.add(figBody, figHead, figNose);
for (const m of [figBody, figHead]) m.castShadow = true;

function setOverhead(on) {
  overhead = !!on;
  $('#overBtn').classList.toggle('on', overhead);
  $('#cross').style.display = overhead ? 'none' : '';
  viewL = -1; syncLevel();
  if (overhead) fitDist();
  resize(); syncCamera(true);
  if (overhead) toast('なぞって回す・つまむ（ホイール）で拡大。床をタップすると青い人がそこへ移動します。階のボタンで見る階を変えられます', 5000);
}
$('#overBtn').addEventListener('click', () => setOverhead(!overhead));
/** 俯瞰で床をタップしたら、そこへ移動する */
function overTap(cx, cy) {
  const hit = pick(cx, cy); if (!hit) return;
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
  fragmentShader: `uniform sampler2D tMap; uniform float d, xM, tanM, asp; varying vec2 vP;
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
  if (!pan.on && pan.rt) { pan.rt.dispose(); pan.rt = null; }                  // 使わない間は描く面のメモリを返す
}
canvas.addEventListener('webglcontextlost', () => { pan.ok = false; pan.on = false; });   // メモリ不足などで描画が止まったら、次からは通常の映し方にする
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
function panTarget() {
  renderer.getDrawingBufferSize(panSize);
  // 中央が拡大されるぶん細かく描く。軽い表示のときは等倍
  const ss = settings.quality === 'high' ? Math.min(1.35, pan.tanM / pan.xM) : 1;
  const lim = Math.min(4096, renderer.capabilities.maxTextureSize);
  const k = Math.min(ss, lim / panSize.x, lim / panSize.y, Math.max(1, Math.sqrt(4.2e6 / (panSize.x * panSize.y))));   // 4K などの大きい画面で面が数百MBにならないよう、約420万画素までにする
  const w = Math.max(2, Math.round(panSize.x * k)), h = Math.max(2, Math.round(panSize.y * k));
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

/* ---------- 毎フレーム ---------- */
function resize() {
  const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  // 画角は画面の長い辺で決める（横長の画面で縦を基準にすると左右が100°を超え、見回すと端が魚眼のように伸びる）
  const asp = w / h;
  camera.fov = overhead ? 40 : asp > 1 ? 2 * Math.atan(Math.tan(settings.fov * RAD / 2) / asp) / RAD : settings.fov;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  panUpdate();
}
addEventListener('resize', () => { resize(); placeStick(); });
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { resize(); placeStick(); });

function draw() {
  if (shadowDirty && renderer.shadowMap.enabled) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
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
    const sp = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3.0 : 1.5) * Math.min(1, len) * dt / len;
    const yw = overhead ? orbit.az : player.yaw;   // 俯瞰では、画面の奥を「前」にする
    const sin = Math.sin(yw), cos = Math.cos(yw);
    walk((-sin * f + cos * s) * sp, (-cos * f - sin * s) * sp);
  }
  player.eyeY += (player.feet + eyeH() - player.eyeY) * Math.min(1, dt * 12);
  const L = levelOf(player.feet);
  for (const d of doors) {
    const near = settings.doorsOpen || (d.L === L && Math.hypot(player.x - d.cx, player.z - d.cz) < 1.35);
    const a = d.amt + ((near ? 1 : 0) - d.amt) * Math.min(1, dt * 6);
    if (Math.abs(a - d.amt) > 1e-4) { d.amt = a; doorAmt[d.id] = a; poseDoor(d); shadowDirty = true; }
  }
  syncCamera();
  draw();
  slow += dt;
  if (slow > 0.12) { slow = 0; updateHud(); }
  requestAnimationFrame(frame);
}
function updateHud() {
  const name = roomName();
  $('#room').textContent = name;
  const L = levelOf(player.feet), out = name === '外';
  syncLevel();
  $$('#spots button').forEach((b) => b.classList.toggle('on', +b.dataset.spot === (out ? 0 : L + 1)));
  drawMap();
  const r = canvas.getBoundingClientRect();
  const hit = pick(r.left + r.width / 2, r.top + r.height / 2);
  const info = $('#info');
  if (!overhead && hit && hit.object.userData.name) { info.hidden = false; info.textContent = `${hit.object.userData.name}　まで ${hit.distance.toFixed(2)} m`; } else info.hidden = true;
}

/* ---------- 起動 ---------- */
buildStatic();
buildWalls();
applyQuality();
updateSun();
renderPalette(); renderChecks(); showSettings(); renderMemoList(); redrawMarks();
$('#ver').textContent = `${VERSION}／図面 2026-12-23 版` + (SITE && SITE.credit ? `／${SITE.credit}` : '');
tp(spots[0].x, spots[0].z, spots[0].feet, spots[0].yaw, 0);
setMode('walk');
toast(touch ? '左下の丸で歩く・画面をなぞって見回す' : 'W A S D キーで歩く・ドラッグで見回す', 5000);
requestAnimationFrame(frame);

/* ---------- 検査用の入口（scripts/check.mjs が使う）---------- */
window.__hw = {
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
  state: () => ({
    mode, memos, measures: measures.map((q) => ({ mm: q.mm })), paints,
    winEdits: { ...edits.win, ...Object.fromEntries(edits.added.map((a) => [a.id, a])) },
    furniture: settings.furniture, height: settings.height, settings: { ...settings },
    overhead, viewL, eyeAboveFloor: Math.round((camera.position.y - player.feet) * 1000), fov: camera.fov, pan: pan.on,
    hidden: [staticGroup, wallGroup].reduce((n, g) => n + g.children.filter((o) => !o.visible).length, 0),
    counts: { colliders: colliders.length, pickables: pickables.length, doors: doors.length },
  }),
  setMode, over: setOverhead, orbit,
  set(k, v) { settings[k] = v; saveSettings(); showSettings(); if (k === 'quality') applyQuality(); if (k === 'panini' || k === 'fov') resize(); if (k === 'siding') applyPaints(); if (k === 'around') siteGroup.visible = v; updateSun(); },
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
  render() { syncCamera(true); if (wallsQueued) { wallsQueued = false; buildWalls(); } shadowDirty = true; draw(); },
  groundAt, blocked,
};
