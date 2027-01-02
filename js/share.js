// 窓・色・部屋の設定を、リンク1本で渡すための変換。内容は # の後ろに入るので、サーバーには送られない。
// リンクは誰でも作れるので、読むときは形の合うものだけを通す。
const LOOK = {
  style: 's', siding: 's', roofHigh: 's', roofFix: 'n', loftH: 'n', kitSame: 'b', doorSk: 's', doorShape: 's', doorEach: 'd', entShape: 's', entColor: 's', doorTrim: 'b', floorSk: 's', floor1: 's', floor2: 's', floor3: 's', floorStair: 'b', lights: 'l', lampK: 's', extSk: 's', roofSk: 's', stairSk: 's', railSk: 's', around: 'b', sameNext: 'b', gapW: 'n', gapE: 'n', gapS: 'n', southH: 'n', furniture: 'b', stuff: 'b',
};
const TYPE = { s: (v) => typeof v === 'string' && /^\w{1,16}$/.test(v), n: (v) => typeof v === 'number' && isFinite(v), b: (v) => typeof v === 'boolean',
  d: (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length < 60 && Object.entries(v).every(([k, e]) => /^w\d{1,3}o\d{1,2}$/.test(k) && !!e && Object.keys(e).length === 2 && TYPE.s(e.c) && TYPE.s(e.s)) };   // ドア1枚ずつの色と形
/** 照明の一覧。[形, 階, x, z, 高さ, 向き] だけを通す */
TYPE.l = (v) => v === 'std' || (Array.isArray(v) && v.length <= 80 && v.every((q) => Array.isArray(q) && q.length === 6 && /^[SMDPGRLB]$/.test(q[0]) && [0, 1, 2].includes(q[1]) && q.slice(2).every((n) => typeof n === 'number' && isFinite(n)) && q[2] >= 0 && q[2] <= 4 && q[3] >= 0 && q[3] <= 10 && q[4] >= 0 && q[4] <= 3 && (q[5] === 0 || q[5] === 1)));
const r3 = (v) => Math.round(v * 1000) / 1000;
const num = (v) => typeof v === 'number' && isFinite(v) && Math.abs(v) < 100;
const okPanes = (p) => Array.isArray(p) && p.length > 0 && p.length < 5 && p.every((q) => Array.isArray(q) && q.length === 2 && num(q[0]) && num(q[1]) && q[1] > q[0]);

/** 渡してよい設定（家の見え方）だけを抜き出す。身長や画質など、見る人ごとの設定は渡さない */
export function lookOf(settings) {
  const o = {};
  for (const [k, t] of Object.entries(LOOK)) if (settings && TYPE[t](settings[k])) o[k] = settings[k];
  return o;
}

/** v0.21 までの記録では、LDK 北の上下2枚が1つの窓だった。2枚ぶんに分ける（sp: 分けた後の記録の印） */
export function splitOld(edits, walls) {
  if (edits.sp) return edits;
  walls.forEach((w, wi) => (w.ops || []).forEach((op, oi) => {
    const k = `w${wi}o${oi}`, e = edits.win[k]; if (op.lower === undefined || !e) return;
    const low = `w${wi}o${op.lower}`, q = w.ops[op.lower], near = (x, y) => Math.abs(x - y) < 0.002;
    if (e.del) { edits.win[low] = { del: true }; return; }
    if (e.panes.length < 2) return;
    const [p0, p1] = [e.panes[0], e.panes[e.panes.length - 1]];
    edits.win[k] = { a: e.a, b: e.b, panes: [p1] };
    if (!(near(e.a, q.a) && near(e.b, q.b) && near(p0[0], q.panes[0][0]) && near(p0[1], q.panes[0][1]))) edits.win[low] = { a: e.a, b: e.b, panes: [p0] };
  }));
  edits.sp = 1; return edits;
}

/** { edits, paints, settings } → リンクに入れる文字列 */
export function encode({ plan, edits, paints, settings }) {
  const rec = (e) => (e.del ? { del: true } : { a: r3(e.a), b: r3(e.b), panes: e.panes.map((q) => q.map(r3)) });
  const d = {
    v: 1, sp: 1, plan, look: lookOf(settings), paints,
    win: Object.fromEntries(Object.entries(edits.win).map(([k, e]) => [k, rec(e)])),
    added: edits.added.map((a) => ({ id: a.id, wall: a.wall, ...rec(a) })),
  };
  let s = ''; for (const b of new TextEncoder().encode(JSON.stringify(d))) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** リンクの文字列 → { edits, paints, look }。読めないときは null。walls: 壁の一覧（範囲の確認に使う） */
export function decode(str, plan, walls) {
  try {
    if (str.length > 200000) return null;
    const s = atob(str.replace(/-/g, '+').replace(/_/g, '/')), d = JSON.parse(new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0))));
    if (!d || d.v !== 1 || d.plan !== plan) return null;
    const fits = (w, e) => !!w && num(e.a) && num(e.b) && e.b - e.a >= 0.05 && e.a >= w.a - 0.1 && e.b <= w.b + 0.1 && okPanes(e.panes);
    const win = {}, added = [], paints = {}, ids = new Set();
    for (const [k, e] of Object.entries(d.win || {})) {
      const m = /^w(\d+)o(\d+)$/.exec(k), w = m && walls[+m[1]], op = w && w.ops && w.ops[+m[2]];
      if (!op || op.kind !== 'win' || !e) continue;
      if (e.del === true) win[k] = { del: true }; else if (fits(w, e)) win[k] = { a: e.a, b: e.b, panes: e.panes };
    }
    for (const a of Array.isArray(d.added) ? d.added.slice(0, 100) : []) {
      if (!a || typeof a.id !== 'string' || !/^[\w-]{1,40}$/.test(a.id) || ids.has(a.id) || !Number.isInteger(a.wall) || !fits(walls[a.wall], a)) continue;
      ids.add(a.id); added.push({ id: a.id, wall: a.wall, a: a.a, b: a.b, panes: a.panes, name: '追加した窓' });
    }
    for (const [k, c] of Object.entries(d.paints || {}).slice(0, 2000)) if (/^\w{1,16}\|(\d|\*)$/.test(k) && typeof c === 'string' && /^((wood|steel):)?#[0-9a-f]{6}$/i.test(c)) paints[k] = c;
    return { edits: splitOld({ plan, win, added, ...(d.sp === 1 ? { sp: 1 } : {}) }, walls), paints, look: lookOf(d.look) };
  } catch { return null; }
}
