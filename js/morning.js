// 朝起きてから出かけるまでの動き。道のりはこの家の形（壁・家具・階段）から求め、
// トイレや洗面台がふさがっていれば待つ。かかる時間はどれも一般的な目安で、実測ではない。
// ここでは計算だけを行い、画面と人の形は app.js が受け持つ。

const HALF = Math.PI / 2;
/** 場所。x,z: 立つ位置、f: その階の床、yaw: 向き（0=北、+90°=西）、sit: 座面の高さ、lie: 寝ている */
export function placesOf(FL) {
  const [a, b, c] = FL;
  return {
    bed1: { x: 0.5, z: 2.45, f: c, yaw: 0, lie: { x: 0.45, y: c + 0.56, z0: 0.3 } },
    bed2: { x: 1.15, z: 2.45, f: c, yaw: 0, lie: { x: 1.15, y: c + 0.56, z0: 0.3 } },
    bedC: { x: 2.1, z: 2.45, f: c, yaw: 0, lie: { x: 2.13, y: c + 0.56, z0: 0.35 } },
    wc3: { x: 2.92, z: 6.95, f: c, yaw: Math.PI }, wc3out: { x: 2.95, z: 6.2, f: c, yaw: Math.PI }, hall3: { x: 2.05, z: 6.2, f: c, yaw: -HALF },
    basin: { x: 0.85, z: 7.0, f: a, yaw: HALF }, basinSide: { x: 0.85, z: 6.4, f: a, yaw: HALF },
    wicl: { x: 2.2, z: 6.7, f: a, yaw: -HALF }, wiclB: { x: 2.7, z: 7.55, f: a, yaw: HALF }, wiclC: { x: 2.2, z: 7.55, f: a, yaw: -HALF },
    cook: { x: 1.05, z: 6.3, f: b, yaw: HALF },
    seat1: { x: 1.27, z: 4.05, f: b, yaw: 0, sit: 0.45 }, seat2: { x: 0.42, z: 2.54, f: b, yaw: Math.PI, sit: 0.45 }, seatC: { x: 1.27, z: 2.54, f: b, yaw: Math.PI, sit: 0.45 },
    shoe1: { x: 0.75, z: 3.55, f: 0.281, yaw: 0 }, shoe2: { x: 1.2, z: 3.95, f: 0.281, yaw: 0.6 }, shoeC: { x: 1.2, z: 3.45, f: 0.281, yaw: 0 },
    out1: { x: 0.75, z: -1.3, f: 0, yaw: 0 }, out2: { x: 1.35, z: -1.1, f: 0, yaw: 0 }, outC: { x: 1.05, z: -1.5, f: 0, yaw: 0 },
  };
}
export const PERSONS = [
  { id: 'a', name: '大人1', kind: 'adult', h: 1.6, speed: 1.0, bed: 'bed1', color: '#1565c0' },
  { id: 'b', name: '大人2', kind: 'adult', h: 1.7, speed: 1.0, bed: 'bed2', color: '#2e7d32' },
  { id: 'c', name: '子ども（3歳）', kind: 'child', h: 0.95, speed: 0.6, bed: 'bedC', color: '#ef6c00' },
];
// 1つずつ「何を・どこで・何分」。res: 1組しか使えない場所、join: 相手がそろうまで始めない、kid: 子どもの速さで歩く、at: 起床からの分
// 朝食が終わるまで1階へは下りない。洗面と着替えは最後に1階で行う。大人1は朝食、大人2と子どもは30分あとに起きる（施主の予定）
// kid: 朝食のあと、子どもの洗面と着替えを見る人（'a' 大人1 | 'b' 大人2）
function planOf(kid) {
  const a = [
    { t: '起きる', p: 'bed1', m: 1, at: 0 }, { t: 'トイレ', p: 'wc3', m: 3, res: '3階トイレ' }, { t: '朝食づくり', p: 'cook', m: 28 },
    { t: '朝食', p: 'seat1', m: 13, join: 'meal' }, { t: '食器の片づけ', p: 'cook', m: 7 },
  ];
  const b = [
    { t: '起きる', p: 'bed2', m: 1, at: 30 }, { t: '子どものトイレの付き添い', p: 'wc3out', m: 4, join: 'potty', kid: true, res: '3階トイレ' },
    { t: 'トイレ', p: 'wc3', m: 3, join: 'bwc', res: '3階トイレ' }, { t: '朝食', p: 'seat2', m: 13, join: 'meal', kid: true },
    { t: '洗面', p: 'basin', m: 8, res: '洗面台' }, { t: '着替え', p: 'wiclB', m: 5 },
  ];
  const c = [
    { t: '起きる', p: 'bedC', m: 1, at: 30 }, { t: 'トイレ', p: 'wc3', m: 4, join: 'potty' }, { t: '大人2を待つ', p: 'hall3', m: 3, join: 'bwc' }, { t: '朝食', p: 'seatC', m: 20, join: 'meal' },
  ];
  if (kid === 'a') {
    a.push({ t: '子どもの洗面', p: 'basin', m: 5, join: 'wash', kid: true, res: '洗面台' }, { t: '洗面', p: 'basin', m: 8, join: 'own', res: '洗面台' }, { t: '子どもの着替え', p: 'wicl', m: 6, join: 'dress', kid: true }, { t: '着替え', p: 'wicl', m: 5 });
    c.push({ t: '洗面', p: 'basinSide', m: 5, join: 'wash' }, { t: '大人1の洗面を待つ', p: 'basinSide', m: 8, join: 'own' }, { t: '着替え', p: 'wiclC', m: 6, join: 'dress' });
  } else {
    a.push({ t: '洗面', p: 'basin', m: 8, kid: true, res: '洗面台' }, { t: '着替え', p: 'wicl', m: 5 });
    b.push({ t: '子どもの着替え', p: 'wiclB', m: 6, join: 'dress' }, { t: '子どもの洗面', p: 'basin', m: 5, join: 'wash', kid: true, res: '洗面台' });
    c.push({ t: '着替え', p: 'wiclC', m: 6, join: 'dress' }, { t: '洗面', p: 'basinSide', m: 5, join: 'wash' });
  }
  for (const [q, n] of [[a, '1'], [b, '2'], [c, 'C']]) q.push({ t: '靴をはく', p: 'shoe' + n, m: 2, join: 'go' }, { t: '出発', p: 'out' + n, m: 0.3 });
  return { a, b, c };
}

/* ---------- 道順 ---------- */
/** ground(x,z,feet): 立てる高さ、free(x,z,feet): 体が入るか */
export function createNav(ground, free, start) {
  const G = 0.1, nodes = [], index = new Map();
  const idOf = (i, k, f) => {
    const key = `${i},${k},${Math.round(f * 5)}`; let n = index.get(key);
    if (n === undefined) { n = nodes.length; index.set(key, n); nodes.push({ i, k, x: i * G, z: k * G, f, e: null, wall: 0 }); }
    return n;
  };
  const go = (x, z, f, nx, nz) => { const g = ground(nx, nz, f); return g === -Infinity || Math.abs(g - f) > 0.33 || !free(nx, nz, g) ? null : g; };
  const inBox = (x, z) => x > -1.2 && x < 4.2 && z > -3.6 && z < 10;
  const edges = (n) => {
    const q = nodes[n]; if (q.e) return q.e; q.e = [];
    for (let di = -1; di <= 1; di++) for (let dk = -1; dk <= 1; dk++) {
      if (!di && !dk) continue; const nx = (q.i + di) * G, nz = (q.k + dk) * G; if (!inBox(nx, nz)) continue;
      const g = go(q.x, q.z, q.f, nx, nz);
      if (g === null) { q.wall++; continue; }
      q.e.push([idOf(q.i + di, q.k + dk, g), Math.hypot(di, dk) * G]);
    }
    return q.e;
  };
  // 出発点から歩いて行ける所を全部調べる
  const s0 = idOf(Math.round(start.x / G), Math.round(start.z / G), start.f); for (let n = s0; n < nodes.length; n++) edges(n);
  const nearest = (p) => { let b = -1, bd = 1.1; nodes.forEach((q, n) => { if (Math.abs(q.f - p.f) > 0.03) return; const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; b = n; } }); return b; };
  const memo = new Map();
  function path(p, q) {
    const a = nearest(p), b = nearest(q); if (a < 0 || b < 0) return null;
    const key = a + '>' + b; if (memo.has(key)) return memo.get(key);
    const D = new Float64Array(nodes.length).fill(Infinity), from = new Int32Array(nodes.length).fill(-1), heap = [[0, a]]; D[a] = 0;
    const push = (v) => { let i = heap.push(v) - 1; while (i) { const u = (i - 1) >> 1; if (heap[u][0] <= heap[i][0]) break; [heap[u], heap[i]] = [heap[i], heap[u]]; i = u; } };
    const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return r; };
    while (heap.length) {
      const [d, n] = pop(); if (n === b) break; if (d > D[n]) continue;
      for (const [m, w] of nodes[n].e) { const c = d + w * (1 + nodes[m].wall * 0.12); if (c < D[m]) { D[m] = c; from[m] = n; push([c, m]); } }
    }
    if (D[b] === Infinity) { memo.set(key, null); return null; }
    const raw = []; for (let n = b; n >= 0; n = from[n]) raw.push([nodes[n].x, nodes[n].z, nodes[n].f]); raw.reverse();
    // 平らな所は、まっすぐ行ける所まで一気に進む
    const sight = (u, v) => { const d = Math.hypot(v[0] - u[0], v[1] - u[1]), k = Math.ceil(d / 0.05); for (let i = 1; i < k; i++) { const x = u[0] + (v[0] - u[0]) * i / k, z = u[1] + (v[1] - u[1]) * i / k, g = ground(x, z, u[2]); if (Math.abs(g - u[2]) > 0.02 || !free(x, z, g)) return false; } return true; };
    const out = [raw[0]];
    for (let i = 0; i < raw.length - 1;) { let j = i + 1; if (Math.abs(raw[j][2] - raw[i][2]) < 0.02) while (j + 1 < raw.length && Math.abs(raw[j + 1][2] - raw[i][2]) < 0.02 && sight(raw[i], raw[j + 1])) j++; out.push(raw[j]); i = j; }
    memo.set(key, out); return out;
  }
  return { path, size: nodes.length };
}
/** 道のりの長さと、上り下りした高さ。at: それぞれの点までの、歩く秒数（階段は平らな所の半分の速さ） */
function measure(pts, speed) {
  let len = 0, rise = 0, t = 0; const at = [0];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]), h = Math.abs(pts[i][2] - pts[i - 1][2]);
    len += d; rise += h; t += Math.max(d, h) / (speed * (h > 0.02 ? 0.5 : 1)); at.push(t);
  }
  return { len, rise, t, at };
}

/* ---------- 一日の始まりを通して計算する ---------- */
/** 結果の時刻は、起床からの秒 */
export function simulate(nav, FL, { kid = 'a' } = {}) {
  const PL = placesOf(FL), plan = planOf(kid), busy = {}, S = {}, kidSpeed = PERSONS[2].speed;
  for (const p of PERSONS) S[p.id] = { p, i: 0, phase: 'next', at: p.bed, free: 0, segs: [], walk: 0, rise: 0, wait: 0, idle: 0, waits: {} };
  const joined = (key) => PERSONS.every((p) => !plan[p.id].some((s) => s.join === key) || (S[p.id].phase === 'ready' && plan[p.id][S[p.id].i].join === key));
  const all = Object.values(S);
  let t = 0;
  for (; t < 4 * 3600; t++) {
    for (const q of all) {
      if (q.phase === 'do' && t >= q.until) { if (q.held) { busy[q.held] = null; q.held = null; } q.i++; q.phase = 'next'; q.free = t; }
      if (q.phase === 'next') {
        const s = plan[q.p.id][q.i]; if (!s) { q.phase = 'end'; q.end = q.end ?? t; continue; }
        if (s.at && t < s.at * 60) continue;
        if (q.i === 0) { q.phase = 'ready'; q.arr = t; continue; }
        const pts = q.at === s.p ? null : nav.path(PL[q.at], PL[s.p]);
        if (q.at !== s.p && !pts) throw new Error(`${q.p.name}：${s.t} の場所まで歩いて行けません`);
        const m = pts ? measure(pts, s.kid ? kidSpeed : q.p.speed) : { len: 0, rise: 0, t: 0 };
        q.segs.push({ type: 'walk', t0: t, t1: t + m.t, pts, at: m.at, from: q.at, to: s.p, label: s.t });
        q.walk += m.len; q.rise += m.rise; q.arr = t + m.t; q.at = s.p; q.phase = 'walk';
      }
      if (q.phase === 'walk' && t >= q.arr) q.phase = 'ready';
    }
    for (const q of all) if (q.phase === 'ready') {
      const s = plan[q.p.id][q.i]; if (s.join && !joined(s.join)) continue;
      const mates = s.join ? all.filter((o) => plan[o.p.id].some((x) => x.join === s.join)) : [q];
      const need = mates.map((o) => plan[o.p.id][o.i].res).filter(Boolean);
      if (need.some((r) => busy[r])) { for (const o of mates) o.block = need[0]; continue; }
      for (const o of mates) {
        const u = plan[o.p.id][o.i], w = t - o.arr;
        if (w > 2) {
          o.segs.push({ type: 'wait', t0: o.arr, t1: t, p: o.at, why: o.block || 'みんなを待つ', res: !!o.block, lie: !!u.lie });
          if (!o.block) o.idle += w;
          if (o.block) { o.wait += w; o.waits[o.block] = (o.waits[o.block] || 0) + w; }
        }
        o.block = null; if (u.res) { busy[u.res] = o.p.id; o.held = u.res; }
        o.segs.push({ type: 'do', t0: t, t1: t + u.m * 60, p: o.at, label: u.t, lie: !!u.lie }); o.until = t + u.m * 60; o.phase = 'do';
      }
    }
    if (all.every((q) => q.phase === 'end')) break;
  }
  // 階段ですれ違う回数（幅が約78cmなので、どちらかが待つことになる）
  let cross = 0;
  const stair = all.map((q) => q.segs.filter((s) => s.type === 'walk' && s.pts).flatMap((s) => {
    const r = []; let c = null;
    s.pts.forEach((p, i) => { if (!i) return; const h = p[2] - s.pts[i - 1][2], fl = Math.min(p[2], s.pts[i - 1][2]) < FL[1] - 0.05 ? 0 : 1; if (Math.abs(h) < 0.02 || Math.min(p[2], s.pts[i - 1][2]) < FL[0] - 0.02) return; const d = Math.sign(h); if (c && c.fl === fl && c.d === d) c.t1 = s.t0 + s.at[i]; else r.push(c = { fl, d, t0: s.t0 + s.at[i - 1], t1: s.t0 + s.at[i] }); });
    return r;
  }));
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) for (const u of stair[i]) for (const v of stair[j]) if (u.fl === v.fl && u.d !== v.d && u.t0 < v.t1 && v.t0 < u.t1) cross++;
  const people = all.map((q, i) => ({ id: q.p.id, name: q.p.name, segs: q.segs, walk: q.walk, stairs: stair[i].length, rise: q.rise, wait: q.wait, idle: q.idle, waits: q.waits, up: q.segs[0].t0 }));
  return { people, end: Math.max(...people.map((p) => p.segs[p.segs.length - 1].t1)), cross, places: PL };
}

/** 時刻 t（起床からの秒）の、人の位置と向きと格好 */
export function poseAt(res, person, t) {
  const PL = res.places, segs = person.segs, def = PERSONS.find((p) => p.id === person.id);
  let s = segs[0];
  if (t < s.t0) return { pose: 'lie', ...lieAt(PL[def.bed], def.h), label: '寝ている', kind: 'sleep' };
  for (const q of segs) { if (q.t0 <= t) s = q; else break; }
  if (s.lie) return { pose: 'lie', ...lieAt(PL[def.bed], def.h), label: s.type === 'wait' ? '寝ている' : s.label, kind: s.type === 'wait' ? 'sleep' : 'do' };
  if (s.type === 'walk' && s.pts && t < s.t1) {
    const u = t - s.t0; let i = 1; while (i < s.at.length - 1 && s.at[i] < u) i++;
    const a = s.pts[i - 1], b = s.pts[i], k = Math.min(1, Math.max(0, (u - s.at[i - 1]) / Math.max(1e-6, s.at[i] - s.at[i - 1])));
    // 少し先を見て歩く（細かい曲がりで首を振らないように）
    let j = i; while (j < s.pts.length - 1 && s.at[j] < u + 0.45) j++;
    const x = a[0] + (b[0] - a[0]) * k, z = a[1] + (b[1] - a[1]) * k, c = s.pts[j];
    const far = Math.hypot(c[0] - x, c[1] - z) > 0.05;
    return { pose: 'walk', x, z, y: a[2] + (b[2] - a[2]) * k, yaw: far ? Math.atan2(x - c[0], z - c[1]) : Math.atan2(a[0] - b[0], a[1] - b[1]), label: `${s.label}へ移動`, kind: 'walk', step: u * def.speed };
  }
  const p = PL[s.type === 'walk' ? s.to : s.p];
  if (s.type === 'wait' && s.res) {   // 使っている人に重ならないよう、手前で待つ
    const w = segs[segs.indexOf(s) - 1];
    if (w?.pts) { const e = w.at[w.at.length - 1]; let i = w.pts.length - 1; while (i > 1 && w.at[i] > e - 1.8) i--; const q = w.pts[i], n = w.pts[Math.min(i + 1, w.pts.length - 1)]; return { pose: 'stand', x: q[0], z: q[1], y: q[2], yaw: n === q ? p.yaw : Math.atan2(q[0] - n[0], q[1] - n[1]), label: `${s.why}が空くのを待つ`, kind: 'wait' }; }
  }
  return { pose: p.sit ? 'sit' : 'stand', x: p.x, z: p.z, y: p.f, sit: p.sit, yaw: p.yaw, label: s.type === 'wait' ? s.why || '待つ' : s.label, kind: s.type === 'wait' ? 'wait' : 'do' };
}
const lieAt = (p, h) => ({ x: p.lie.x, y: p.lie.y, z: p.lie.z0 + h, yaw: Math.PI, bx: p.x, bz: p.z, by: p.f });
