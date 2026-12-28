// 家の3D下見。図面データ（plan.js）から建物を組み立て、人の目の高さで歩き回る。
import * as THREE from '../vendor/three.module.min.js';
import {
  VERSION, PLAN_ID, T, W, D, FL, CH, DOOR_H,
  walls, slabs, stairs, STAIR, fixtures, furniture, rooms, spots, checks,
} from './plan.js';

const E = T / 2;
const STEP = 0.32;   // またげる段差の上限
const R = 0.18;      // 体の半径
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mm = (m) => Math.round(m * 1000);
const fmt = (n) => n.toLocaleString('ja-JP');

const store = {
  get(k, d) { try { const v = localStorage.getItem('hw.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('hw.' + k, JSON.stringify(v)); } catch { /* 保存できない端末でも動かす */ } },
};

/* ---------- 保存する状態 ---------- */
const settings = Object.assign({ height: 170, furniture: true, doorsOpen: false }, store.get('settings', {}));
let memos = store.get('memos', []);
let paints = store.get('paints', {});
let edits = store.get('edits', null);
if (!Array.isArray(memos)) memos = [];
if (!paints || typeof paints !== 'object' || Array.isArray(paints)) paints = {};
if (!edits || edits.plan !== PLAN_ID || typeof edits.win !== 'object' || !Array.isArray(edits.added)) edits = { plan: PLAN_ID, win: {}, added: [] };
const measures = [];
let mode = 'walk';

/* ---------- three.js ---------- */
const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfd9ee);
const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 90);
camera.rotation.order = 'YXZ';
scene.add(new THREE.HemisphereLight(0xffffff, 0xe6e1d8, 2.0));
scene.add(new THREE.AmbientLight(0xffffff, 0.35));
const sun = new THREE.DirectionalLight(0xffffff, 1.3); sun.position.set(3, 8, -4); scene.add(sun);
const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.set(-4, 5, 6); scene.add(fill);

const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
const MAT = {
  wall: lam(0xf3f0ea), ceil: lam(0xfbfbf8), wood: lam(0xc8a67c), tile: lam(0x9c9c98), bath: lam(0xdde5ea),
  ground: lam(0x8f9a86), roof: lam(0x6a6e74), frame: lam(0x4a4f55), frameSel: lam(0xff8f00),
  glass: lam(0x9fd0e8, { transparent: true, opacity: 0.28, depthWrite: false }),
  door: lam(0xb08d68), cab: lam(0xe0dacd), white: lam(0xffffff), furn: lam(0x8fa3b5),
  stair: lam(0xb9966c, { side: THREE.DoubleSide }),
};
const EDGE = new THREE.LineBasicMaterial({ color: 0x4d5560 });
const paintCache = new Map();
function matFor(color, double) {
  const k = color + (double ? 'd' : '');
  if (!paintCache.has(k)) paintCache.set(k, lam(new THREE.Color(color), double ? { side: THREE.DoubleSide } : {}));
  return paintCache.get(k);
}

/* ---------- 建物の組み立て ---------- */
let world = null, furnGroup = null;
let colliders = [], mapShapes = [[], [], []], doors = [], pickables = [];
const doorAmt = {};      // 開き具合を作り直しのあとも保つ
let selWin = null;       // 選択中の窓の id

function box(x0, x1, y0, y1, z0, z1, mat, o = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  Object.assign(m.userData, o.ud || {});
  m.userData.def = mat;
  (o.parent || world).add(m);
  if (o.pick !== false) pickables.push(m);
  if (o.collide !== false) colliders.push({ x0, x1, y0, y1, z0, z1, g: o.g || 'fix' });
  if (o.edges) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), EDGE));
  return m;
}

function buildSlab(s, i) {
  const top = MAT[s.top] || MAT.wood;
  const bottom = s.top === 'ground' ? MAT.ground : MAT.ceil;
  const side = s.top === 'ground' ? MAT.ground : (s.top === 'tile' ? MAT.tile : MAT.wall);
  const ud = { name: s.name };
  if (s.top !== 'ground') { ud.paintKey = 's' + i; ud.faces = true; }
  box(s.x0, s.x1, s.y0, s.y1, s.z0, s.z1, [side, side, top, bottom, side, side], { ud });
}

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

function buildWall(w, wi) {
  const L = w.L, fl = FL[L];
  const base = w.y0 !== undefined ? w.y0 : fl;
  const top = L < 2 ? FL[L + 1] - 0.01 : fl + CH[L];
  const cuts = cutsOf(wi);
  const secOf = (s) => cuts.filter((c) => c <= s).length;
  const P = (s0, s1, y0, y1, mat, o) => (w.dir === 'v'
    ? box(w.at - o.half, w.at + o.half, y0, y1, s0, s1, mat, o)
    : box(s0, s1, y0, y1, w.at - o.half, w.at + o.half, mat, o));
  const piece = (s0, s1, y0, y1) => {
    if (s1 - s0 < 0.002 || y1 - y0 < 0.002) return;
    const sec = secOf((s0 + s1) / 2);
    P(s0, s1, y0, y1, [MAT.wall, MAT.wall, MAT.wall, MAT.wall, MAT.wall, MAT.wall], {
      half: E, ud: { name: w.name, wallIdx: wi, isWall: true, wallL: L, paintKey: `w${wi}s${sec}`, faces: true },
    });
  };
  const solid = (s0, s1) => {
    if (s1 - s0 < 0.002) return;
    const pts = [s0, ...cuts.filter((c) => c > s0 + 0.01 && c < s1 - 0.01), s1];
    for (let i = 0; i < pts.length - 1; i++) piece(pts[i], pts[i + 1], base, top);
    shape(L, 'wall', w, s0, s1, E);
  };
  let cur = w.a - E;
  for (const op of effOps(wi)) {
    if (op.a < cur - 0.001 || op.b <= op.a) continue;   // 重なった開口は建てない
    solid(cur, op.a);
    if (op.kind === 'win') buildWindow(w, wi, op, base, top, piece, P);
    else buildDoor(w, wi, op, base, top, piece, P);
    cur = op.b;
  }
  solid(cur, w.b + E);
}

function shape(L, t, w, s0, s1, half) {
  mapShapes[L].push(w.dir === 'v'
    ? { t, x0: w.at - half, x1: w.at + half, z0: s0, z1: s1 }
    : { t, x0: s0, x1: s1, z0: w.at - half, z1: w.at + half });
}

function buildWindow(w, wi, op, base, top, piece, P) {
  const fl = FL[w.L];
  const ud = { name: op.name || '窓', wallIdx: wi, opId: op.id, isWin: true };
  const fm = op.id === selWin ? MAT.frameSel : MAT.frame;
  let cur = base;
  for (const [s, h] of [...op.panes].sort((p, q) => p[0] - q[0])) {
    const y0 = Math.max(cur, fl + s), y1 = Math.min(top, fl + h);
    if (y1 - y0 < 0.05) continue;
    piece(op.a, op.b, cur, y0);
    P(op.a, op.b, y0, y1, MAT.glass, { half: 0.012, ud });
    const f = 0.04, o = { half: 0.035, ud, collide: false };
    P(op.a, op.b, y0, y0 + f, fm, o); P(op.a, op.b, y1 - f, y1, fm, o);
    P(op.a, op.a + f, y0, y1, fm, o); P(op.b - f, op.b, y0, y1, fm, o);
    cur = y1;
  }
  piece(op.a, op.b, cur, top);
  shape(w.L, 'win', w, op.a, op.b, 0.03);
}

function buildDoor(w, wi, op, base, top, piece, P) {
  const fl = FL[w.L];
  const sill = op.sill || 0, head = op.head || DOOR_H;
  if (sill > 0) piece(op.a, op.b, base, fl + sill);
  piece(op.a, op.b, fl + head, top);
  const y0 = fl + sill, hgt = head - sill - 0.01, width = op.b - op.a;
  const ud = { name: op.name || 'ドア', paintKey: 'd' + op.id };
  const d = { id: op.id, L: w.L, parts: [], cx: w.dir === 'v' ? w.at : (op.a + op.b) / 2, cz: w.dir === 'v' ? (op.a + op.b) / 2 : w.at };
  const phi = (vx, vz) => Math.atan2(-vz, vx);
  const leaf = (hingeAt, closedDir, lw) => {
    const g = new THREE.Group();
    g.position.set(w.dir === 'v' ? w.at : hingeAt, y0, w.dir === 'v' ? hingeAt : w.at);
    const m = new THREE.Mesh(new THREE.BoxGeometry(lw, hgt, 0.035), MAT.door);
    m.position.set(lw / 2, hgt / 2, 0);
    Object.assign(m.userData, ud, { def: MAT.door });
    g.add(m); world.add(g); pickables.push(m);
    const pc = w.dir === 'v' ? phi(0, closedDir) : phi(closedDir, 0);
    const po = w.dir === 'v' ? phi(op.dir, 0) : phi(0, op.dir);
    let dp = po - pc; while (dp > Math.PI) dp -= 2 * Math.PI; while (dp < -Math.PI) dp += 2 * Math.PI;
    d.parts.push({ g, pc, dp });
  };
  if (op.type === 'hinge') leaf(op.hinge === 'a' ? op.a : op.b, op.hinge === 'a' ? 1 : -1, width);
  else if (op.type === 'double') { leaf(op.a, 1, width / 2); leaf(op.b, -1, width / 2); }
  else if (op.type === 'slide') {
    const off = (op.side || 1) * (E + 0.025);
    const m = w.dir === 'v'
      ? box(w.at + off - 0.0175, w.at + off + 0.0175, y0, y0 + hgt, op.a, op.b, MAT.door, { ud, collide: false })
      : box(op.a, op.b, y0, y0 + hgt, w.at + off - 0.0175, w.at + off + 0.0175, MAT.door, { ud, collide: false });
    d.parts.push({ m, axis: w.dir === 'v' ? 'z' : 'x', home: (op.a + op.b) / 2, travel: (op.dir || 1) * (width - 0.03) });
  }
  doors.push(d);
  shape(w.L, 'door', w, op.a, op.b, 0.015);
}

function prism(tri, y0, y1, mat, ud) {
  const [A, B, C] = tri, v = [];
  const p = (q, y) => v.push(q[0], y, q[1]);
  p(A, y1); p(C, y1); p(B, y1);
  p(A, y0); p(B, y0); p(C, y0);
  for (const [s, e] of [[A, B], [B, C], [C, A]]) { p(s, y0); p(s, y1); p(e, y1); p(s, y0); p(e, y1); p(e, y0); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  Object.assign(m.userData, ud, { def: mat, doubleSide: true });
  world.add(m); pickables.push(m);
  return m;
}

function buildStair(s, si) {
  const { px, pz, S, winders } = STAIR;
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
    box(STAIR.x0, STAIR.x1, h - s.r, h, z0, z0 + s.td, MAT.stair, { ud });
    mapShapes[s.L].push({ t: 'stair', x0: STAIR.x0, x1: STAIR.x1, z0, z1: z0 + s.td });
  }
  mapShapes[s.L].push({ t: 'stair', x0: px, x1: px + S, z0: pz - S, z1: pz });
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
  const mat = isFurn ? MAT.furn : (MAT[f.color] || MAT.cab);
  box(f.x0, f.x1, y0, y0 + f.h, f.z0, f.z1, mat, {
    ud: { name: f.name, paintKey: (isFurn ? 'u' : 'f') + i }, edges: true,
    parent: isFurn ? furnGroup : world, g: isFurn ? 'furn' : 'fix',
  });
  mapShapes[f.L].push({ t: isFurn ? 'furn' : 'fix', x0: f.x0, x1: f.x1, z0: f.z0, z1: f.z1 });
}

function applyPaints() {
  for (const m of pickables) {
    const ud = m.userData;
    if (!ud.paintKey) continue;
    const all = paints[ud.paintKey + '|*'];
    if (Array.isArray(ud.def)) {
      m.material = ud.def.map((d, i) => {
        const c = (ud.faces && paints[ud.paintKey + '|' + i]) || all;
        return c ? matFor(c) : d;
      });
    } else m.material = all ? matFor(all, ud.doubleSide) : ud.def;
  }
}

function buildAll() {
  if (world) {
    scene.remove(world);
    world.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
  world = new THREE.Group(); scene.add(world);
  furnGroup = new THREE.Group(); furnGroup.visible = settings.furniture; world.add(furnGroup);
  colliders = []; mapShapes = [[], [], []]; doors = []; pickables = [];
  slabs.forEach(buildSlab);
  walls.forEach(buildWall);
  stairs.forEach(buildStair);
  fixtures.forEach((f, i) => buildThing(f, i, false));
  furniture.forEach((f, i) => buildThing(f, i, true));
  applyPaints();
  for (const d of doors) { d.amt = doorAmt[d.id] || 0; poseDoor(d); }
}

function poseDoor(d) {
  for (const p of d.parts) {
    if (p.g) p.g.rotation.y = p.pc + p.dp * d.amt;
    else p.m.position[p.axis] = p.home + p.travel * d.amt;
  }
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
function blocked(x, z, feet) {
  const lo = feet + STEP + 0.001, hi = feet + bodyH();
  for (const c of colliders) {
    if (c.y1 <= lo || c.y0 >= hi || !active(c)) continue;
    const dx = x - clamp(x, c.x0, c.x1), dz = z - clamp(z, c.z0, c.z1);
    if (dx * dx + dz * dz < R * R) return true;
  }
  for (const s of stairs) {
    const h = winderH(s, x, z);
    if (h !== null && h > lo && h - s.r < hi) return true;
  }
  return false;
}

function tryStep(nx, nz) {
  const g = groundAt(nx, nz, player.feet);
  if (g === -Infinity || blocked(nx, nz, g)) return false;
  player.x = nx; player.z = nz; player.feet = g;
  return true;
}
/** 壁に当たったら、壁に沿って滑る */
function moveBy(dx, dz) {
  if (tryStep(player.x + dx, player.z + dz)) return true;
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
  camera.position.set(player.x, player.eyeY, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
  camera.updateMatrixWorld(true);
}
function tp(x, z, feet, yaw, pitch) {
  player.x = x; player.z = z; player.feet = feet;
  if (yaw !== undefined) player.yaw = yaw;
  if (pitch !== undefined) player.pitch = pitch;
  syncCamera(true);
}

/* ---------- 入力 ---------- */
const keys = new Set();
const typing = () => /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement?.tagName || '') && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
addEventListener('keydown', (e) => {
  if (typing()) return;
  keys.add(e.code);
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (e.code === 'Escape') closeSheets();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const stickEl = $('#stick'), knob = $('#knob');
const stick = { id: null, x: 0, y: 0 };
if (touch) stickEl.hidden = false;
stickEl.addEventListener('pointerdown', (e) => { stick.id = e.pointerId; stickEl.setPointerCapture(e.pointerId); moveStick(e); e.preventDefault(); });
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

const look = { id: null, x: 0, y: 0, sx: 0, sy: 0, t: 0, moved: false };
canvas.addEventListener('pointerdown', (e) => {
  if (look.id !== null) return;
  if (document.activeElement && document.activeElement !== document.body && !$('#memoBox').contains(document.activeElement)) document.activeElement.blur();
  look.id = e.pointerId; look.x = look.sx = e.clientX; look.y = look.sy = e.clientY; look.t = performance.now(); look.moved = false;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== look.id) return;
  const dx = e.clientX - look.x, dy = e.clientY - look.y;
  look.x = e.clientX; look.y = e.clientY;
  if (Math.hypot(e.clientX - look.sx, e.clientY - look.sy) > 6) look.moved = true;
  if (!look.moved) return;
  const k = 0.0042;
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
function pick(cx, cy) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  syncCamera();
  world.updateMatrixWorld(true);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(pickables, false);
  return hits.find((h) => !(h.object.parent === furnGroup && !furnGroup.visible)) || null;
}
function handleTap(cx, cy) {
  if (mode === 'walk') return;
  const hit = pick(cx, cy);
  if (!hit) { toast('そこには何もありません'); return; }
  if (mode === 'memo') startMemo(hit);
  else if (mode === 'measure') addMeasurePoint(hit);
  else if (mode === 'paint') paintHit(hit);
  else if (mode === 'window') windowTap(hit);
}

/* ---------- 印（メモのピン・計測の線）---------- */
const marks = new THREE.Group(); scene.add(marks);
const pinMat = new THREE.MeshBasicMaterial({ color: 0xe53935 });
const pinGeo = new THREE.SphereGeometry(0.045, 16, 12);
const dotMat = new THREE.MeshBasicMaterial({ color: 0x1565c0, depthTest: false });
const dotGeo = new THREE.SphereGeometry(0.025, 12, 8);
const lineMat = new THREE.LineBasicMaterial({ color: 0x1565c0, depthTest: false });
function textSprite(text) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 80;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(21,101,192,.95)'; g.fillRect(0, 0, 320, 80);
  g.fillStyle = '#fff'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 160, 42);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  sp.scale.set(0.44, 0.11, 1); sp.renderOrder = 10;
  return sp;
}
function redrawMarks() {
  for (const o of [...marks.children]) { marks.remove(o); if (o.material?.map) o.material.map.dispose(); if (o.isLine) o.geometry.dispose(); }
  for (const m of memos) { const s = new THREE.Mesh(pinGeo, pinMat); s.position.set(m.x, m.y, m.z); marks.add(s); }
  const dot = (p) => { const s = new THREE.Mesh(dotGeo, dotMat); s.position.copy(p); s.renderOrder = 9; marks.add(s); };
  for (const q of measures) {
    dot(q.a); dot(q.b);
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([q.a, q.b]), lineMat); l.renderOrder = 9; marks.add(l);
    const sp = textSprite(fmt(q.mm) + ' mm'); sp.position.copy(q.a).lerp(q.b, 0.5); marks.add(sp);
  }
  if (measureA) dot(measureA);
}

/* ---------- メモ ---------- */
let pendingMemo = null;
function startMemo(hit) {
  const p = hit.point;
  pendingMemo = {
    x: p.x, y: p.y, z: p.z, on: hit.object.userData.name || '', room: roomAt(p.x, p.y, p.z),
    px: player.x, pz: player.z, pfeet: player.feet, pyaw: player.yaw, ppitch: player.pitch,
  };
  $('#memoWhere').textContent = `メモ：${pendingMemo.room}${pendingMemo.on ? '／' + pendingMemo.on : ''}`;
  $('#memoText').value = '';
  $('#memoBox').hidden = false;
  $('#memoText').focus();
}
$('#memoSave').addEventListener('click', () => {
  const text = $('#memoText').value.trim();
  if (!pendingMemo) return;
  if (!text) { toast('メモの内容を書いてください'); return; }
  memos.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, t: new Date().toISOString(), ...pendingMemo });
  store.set('memos', memos);
  pendingMemo = null; $('#memoBox').hidden = true; $('#memoText').blur();
  redrawMarks(); renderMemoList(); toast('メモを保存しました');
});
$('#memoCancel').addEventListener('click', () => { pendingMemo = null; $('#memoBox').hidden = true; $('#memoText').blur(); });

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
  if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = btn.dataset.label; fn(); return; }
  btn.dataset.armed = '1'; btn.dataset.label = btn.textContent; btn.textContent = 'もう一度押すと実行';
  setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = btn.dataset.label; } }, 3000);
}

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
  store.set('paints', paints); applyPaints();
}
$('#paintFloorAll').addEventListener('click', () => {
  if (paintColor === null) { toast('先に色を選んでください'); return; }
  const L = levelOf(player.feet);
  for (const m of pickables) {
    const ud = m.userData;
    if (!ud.isWall || ud.wallL !== L) continue;
    for (const i of (walls[ud.wallIdx].dir === 'v' ? [0, 1] : [4, 5])) paints[ud.paintKey + '|' + i] = paintColor;
  }
  store.set('paints', paints); applyPaints(); toast(`${L + 1}階の壁を塗りました`);
});
$('#paintReset').addEventListener('click', (e) => twice(e.currentTarget, () => { paints = {}; store.set('paints', paints); applyPaints(); }));

/* ---------- 窓 ---------- */
const findOp = (id) => { for (let wi = 0; wi < walls.length; wi++) { const op = effOps(wi).find((o) => o.id === id); if (op) return { wi, w: walls[wi], op }; } return null; };
const saveEdits = () => store.set('edits', edits);
/** 窓が動ける範囲（同じ壁のほかの開口と壁の端のあいだ） */
function gapFor(wi, id, center) {
  const w = walls[wi];
  let lo = w.a + E + 0.03, hi = w.b - E - 0.03;
  for (const o of effOps(wi)) {
    if (o.id === id) continue;
    if (center > o.a - 0.05 && center < o.b + 0.05) return null;
    if (o.b <= center) lo = Math.max(lo, o.b + 0.05); else hi = Math.min(hi, o.a - 0.05);
  }
  return { lo, hi };
}
function windowTap(hit) {
  const ud = hit.object.userData;
  if (ud.isWin) { selectWin(ud.opId); return; }
  if (!ud.isWall) { toast('窓をタップすると動かせます。壁をタップすると窓を足せます'); return; }
  const wi = ud.wallIdx, w = walls[wi];
  if (w.y0 !== undefined) { toast('この壁には窓を足せません'); return; }
  const s = w.dir === 'v' ? hit.point.z : hit.point.x;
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
  selWin = id; buildAll();
  const f = findOp(id); if (!f) { $('#winBox').hidden = true; selWin = null; return; }
  const { w, op } = f, len = w.b - w.a, pane = op.panes[op.panes.length - 1];
  $('#winTitle').textContent = `${op.name || '窓'}（${w.name}）`;
  $('#winPosLabel').textContent = w.dir === 'v' ? '北からの位置' : '西からの位置';
  const set = (sel, min, max, v) => { const r = $(sel); r.min = min; r.max = max; r.value = v; };
  set('#winPos', 0, mm(len), mm((op.a + op.b) / 2 - w.a));
  set('#winWidth', 200, Math.min(3400, mm(len)), mm(op.b - op.a));
  set('#winSill', 0, mm(CH[w.L]) - 200, mm(pane[0]));
  set('#winHeight', 200, mm(CH[w.L]), mm(pane[1] - pane[0]));
  $('#winRevert').hidden = !!op.added;
  $('#winBox').hidden = false;
  showWinOut();
}
function showWinOut() {
  const f = selWin && findOp(selWin); if (!f) return;
  const { w, op } = f, pane = op.panes[op.panes.length - 1];
  $('#winPosOut').textContent = `${fmt(mm(op.a - w.a))}〜${fmt(mm(op.b - w.a))}`;
  $('#winWidthOut').textContent = fmt(mm(op.b - op.a)) + ' mm';
  $('#winSillOut').textContent = fmt(mm(pane[0])) + ' mm';
  $('#winHeightOut').textContent = `${fmt(mm(pane[1] - pane[0]))} mm`;
}
function applyWinInputs() {
  const f = selWin && findOp(selWin); if (!f) return;
  const { wi, w, op } = f;
  const gap = gapFor(wi, op.id, (op.a + op.b) / 2); if (!gap) return;
  const width = clamp(+$('#winWidth').value / 1000, 0.2, gap.hi - gap.lo);
  const c = clamp(w.a + +$('#winPos').value / 1000, gap.lo + width / 2, gap.hi - width / 2);
  const panes = op.panes.map((p) => [...p]), last = panes.length - 1;
  const minSill = last > 0 ? panes[last - 1][1] + 0.05 : 0;
  const sill = clamp(+$('#winSill').value / 1000, minSill, CH[w.L] - 0.2);
  const hgt = clamp(+$('#winHeight').value / 1000, 0.2, CH[w.L] - sill);
  panes[last] = [sill, sill + hgt];
  const rec = { a: c - width / 2, b: c + width / 2, panes };
  if (op.added) Object.assign(edits.added.find((a) => a.id === op.id), rec); else edits.win[op.id] = rec;
  saveEdits(); buildAll(); showWinOut();
}
for (const id of ['#winPos', '#winWidth', '#winSill', '#winHeight']) $(id).addEventListener('input', applyWinInputs);
function closeWin() { $('#winBox').hidden = true; if (selWin) { selWin = null; buildAll(); } renderWinList(); }
$('#winClose').addEventListener('click', closeWin);
$('#winDelete').addEventListener('click', (e) => twice(e.currentTarget, () => {
  const f = selWin && findOp(selWin); if (!f) return;
  if (f.op.added) edits.added = edits.added.filter((a) => a.id !== selWin); else edits.win[selWin] = { del: true };
  saveEdits(); closeWin();
}));
$('#winRevert').addEventListener('click', () => { if (!selWin) return; delete edits.win[selWin]; saveEdits(); selectWin(selWin); });
$('#winResetAll').addEventListener('click', (e) => twice(e.currentTarget, () => { edits = { plan: PLAN_ID, win: {}, added: [] }; saveEdits(); selWin = null; $('#winBox').hidden = true; buildAll(); renderWinList(); }));

function winChangeLines() {
  const lines = [];
  const desc = (w, o) => {
    const from = w.dir === 'v' ? '北端' : '西端';
    const ps = [...o.panes].sort((p, q) => p[0] - q[0]).map((p) => `床から ${fmt(mm(p[0]))}〜${fmt(mm(p[1]))}mm`).join(' と ');
    return `壁の${from}から ${fmt(mm(o.a - w.a))}〜${fmt(mm(o.b - w.a))}mm（幅 ${fmt(mm(o.b - o.a))}mm）、${ps}`;
  };
  walls.forEach((w, wi) => {
    (w.ops || []).forEach((op, oi) => {
      const e = edits.win[`w${wi}o${oi}`]; if (!e || op.kind !== 'win') return;
      lines.push(e.del ? `【削除】${op.name}（${w.name}）` : `【変更】${op.name}（${w.name}）：${desc(w, e)}。図面は ${desc(w, op)}`);
    });
    edits.added.filter((a) => a.wall === wi).forEach((a) => lines.push(`【追加】${w.name}：${desc(w, a)}`));
  });
  return lines;
}
function renderWinList() {
  const box = $('#winList'); box.textContent = '';
  const lines = winChangeLines();
  if (!lines.length) { box.textContent = '窓は図面のままです。'; return; }
  const ul = el('ul'); lines.forEach((l) => ul.append(el('li', {}, l))); box.append(ul);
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
    try { document.execCommand('copy'); toast('コピーしました'); } catch { toast('コピーできませんでした'); }
    ta.remove();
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
const HINTS = {
  memo: 'メモを付けたい場所をタップ',
  measure: '',
  paint: '',
  window: '窓をタップ：動かす／壁をタップ：窓を足す',
};
function closeSheets() {
  $('#memoBox').hidden = true; pendingMemo = null;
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
  $('#stick').style.bottom = (m === 'measure' || m === 'paint') ? 'calc(190px + env(safe-area-inset-bottom))' : '';
  redrawMarks();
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
}
$('#heightRange').addEventListener('input', (e) => { settings.height = +e.target.value; store.set('settings', settings); showSettings(); });
$('#furnToggle').addEventListener('change', (e) => { settings.furniture = e.target.checked; furnGroup.visible = settings.furniture; store.set('settings', settings); });
$('#doorToggle').addEventListener('change', (e) => { settings.doorsOpen = e.target.checked; store.set('settings', settings); });

/* ---------- 小さい間取り図 ---------- */
const mapEl = $('#map'), mctx = mapEl.getContext('2d');
const MAP = { x0: -0.8, z0: -1.0, w: 5.0, h: 11.8 };
function drawMap() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), cw = mapEl.clientWidth, ch = mapEl.clientHeight;
  if (mapEl.width !== cw * dpr) { mapEl.width = cw * dpr; mapEl.height = ch * dpr; }
  const k = (cw * dpr) / MAP.w, X = (x) => (x - MAP.x0) * k, Z = (z) => (z - MAP.z0) * k;
  const g = mctx; g.clearRect(0, 0, mapEl.width, mapEl.height);
  const L = levelOf(player.feet);
  const rect = (s) => g.fillRect(X(s.x0), Z(s.z0), Math.max(1, (s.x1 - s.x0) * k), Math.max(1, (s.z1 - s.z0) * k));
  g.fillStyle = '#f4f1ea'; g.fillRect(X(0), Z(L === 0 ? 3.025 : 0), W * k, (L === 0 ? D - 3.025 : D) * k);
  for (const s of mapShapes[L]) {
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
  if (from === null) { toast('その場所には立てません'); return; }
  const gnd = groundAt(x, z, from);
  if (gnd === -Infinity || blocked(x, z, gnd)) { toast('その場所には立てません'); return; }
  tp(x, z, gnd);
  e.preventDefault();
});

/* ---------- 毎フレーム ---------- */
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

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
    const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
    walk((-sin * f + cos * s) * sp, (-cos * f - sin * s) * sp);
  }
  player.eyeY += (player.feet + eyeH() - player.eyeY) * Math.min(1, dt * 12);
  const L = levelOf(player.feet);
  for (const d of doors) {
    const near = settings.doorsOpen || (d.L === L && Math.hypot(player.x - d.cx, player.z - d.cz) < 1.35);
    const a = d.amt + ((near ? 1 : 0) - d.amt) * Math.min(1, dt * 6);
    if (Math.abs(a - d.amt) > 1e-4) { d.amt = a; doorAmt[d.id] = a; poseDoor(d); }
  }
  syncCamera();
  renderer.render(scene, camera);
  slow += dt;
  if (slow > 0.12) { slow = 0; updateHud(); }
  requestAnimationFrame(frame);
}
function updateHud() {
  $('#room').textContent = roomName();
  const L = levelOf(player.feet), out = roomName() === '外';
  $$('#spots button').forEach((b) => b.classList.toggle('on', +b.dataset.spot === (out ? 0 : L + 1)));
  drawMap();
  const r = canvas.getBoundingClientRect();
  const hit = pick(r.left + r.width / 2, r.top + r.height / 2);
  const info = $('#info');
  if (hit && hit.object.userData.name) { info.hidden = false; info.textContent = `${hit.object.userData.name}　まで ${hit.distance.toFixed(2)} m`; } else info.hidden = true;
}

/* ---------- 起動 ---------- */
buildAll();
resize();
renderPalette(); renderChecks(); showSettings(); renderMemoList(); redrawMarks();
$('#ver').textContent = `${VERSION}／図面 2026-12-23 版`;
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
    furniture: settings.furniture, height: settings.height,
  }),
  setMode,
  tapWorld(x, y, z) {
    syncCamera(true);
    const v = new THREE.Vector3(x, y, z).project(camera);
    if (v.z < -1 || v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return false;
    const r = canvas.getBoundingClientRect();
    handleTap(r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height);
    return true;
  },
  render() { syncCamera(true); renderer.render(scene, camera); },
  groundAt, blocked,
};
