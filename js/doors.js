// 室内ドア（永大産業 スキスム）と玄関ドア（LIXIL エルムーブ2 防火戸）の、色と形。2026年12月に公式サイトで確認。
// https://www.eidai.com/product/door/ ／ https://www.lixil.co.jp/lineup/entrance/lmove/variation/main/
// 色は公式の見本画像の平均色。形は写真を見て、線・ガラス・モールの組み合わせで描いた近似（画像は使っていない）。
import * as THREE from '../vendor/three.module.min.js';

// ---- 色 ---------------------------------------------------------------
// [記号, 名前, 種類, 色]  種類: wood 木目 / matte マット / solid 単色 / gloss 鏡面 / metal 金属
export const SKISM = {
  S: [
    ['WH', 'ハーモニックホワイト', 'wood', '#f8f2e9'], ['GU', 'ライトグレージュ', 'wood', '#e1d3c2'], ['PP', 'パールペール', 'wood', '#efd6b2'], ['LN', 'ネイキッドライト', 'wood', '#ddba8f'],
    ['GM', 'グレースミディアム', 'wood', '#a3784e'], ['CB', 'ショコラブラウン', 'wood', '#735942'], ['DB', 'ディープブラック', 'wood', '#3c2d25'], ['PH', '単色ホワイト', 'solid', '#f9f6f1'],
  ],
  T: [
    ['NH', 'ノーブルホワイト', 'matte', '#f6f2ef'], ['NU', 'ノーブルベージュ', 'matte', '#e0d3c4'], ['NR', 'ノーブルグレー', 'matte', '#d5cdca'], ['MN', 'マットネイビー', 'matte', '#1a2428'], ['MB', 'マットブラック', 'matte', '#2d322e'],
    ['RP', 'ラスティックピュア', 'wood', '#f8f5f0'], ['RA', 'ラスティックブルー', 'wood', '#a9c4cc'], ['RU', 'ラスティックライト', 'wood', '#a8896d'], ['RB', 'ラスティックブラウン', 'wood', '#604a3c'],
    ['FG', 'フェミニングレージュ', 'wood', '#ac927f'], ['CG', 'カームグレージュ', 'wood', '#6f5e50'],
    ['FA', 'フォレスタペール', 'wood', '#e6c6a3'], ['FU', 'フォレスタライト', 'wood', '#d6af89'], ['FM', 'フォレスタミディアム', 'wood', '#a77a5b'], ['FD', 'フォレスタダーク', 'wood', '#422b25'],
    ['GH', 'グロスホワイト', 'gloss', '#f0f1ec'], ['GK', 'グロスブラック', 'gloss', '#141415'],   // 見本は映り込みの入った画像なので、地の色を読んだ
  ],
};
export const LMOVE = [
  ['HD', 'オーク', 'wood', '#bc9c7a'], ['HB', 'チェスナット', 'wood', '#876c5b'], ['HC', 'チーク', 'wood', '#754e2e'], ['BG', 'ディープエルム', 'wood', '#4f4d48'], ['EA', 'エクリュアイボリー', 'wood', '#e9ddca'],
  ['EM', 'ナギヒノキ', 'wood', '#c6a87a'], ['CF', 'チェリーウッド', 'wood', '#987446'], ['CB', 'クリエモカ', 'wood', '#765631'], ['CE', 'ラスティックオーク', 'wood', '#5d513e'], ['BB', 'クリエダーク', 'wood', '#43201c'],
  ['FD', 'パールブルー', 'metal', '#3f4d7d'], ['AA', 'マットブラック', 'solid', '#26262a'], ['FA', 'ポリッシュシルバー', 'metal', '#d2d3d4'],
];
const pack = (q, series) => ({ series, code: q[0], name: q[1], kind: q[2], color: q[3] });
/** 記号 → 色。無い記号なら null */
export function skism(code) { for (const [s, list] of Object.entries(SKISM)) { const q = list.find(([c]) => c === code); if (q) return pack(q, s); } return null; }
export function lmove(code) { const q = LMOVE.find(([c]) => c === code); return q ? pack(q, 'L') : null; }

// ---- 形 ---------------------------------------------------------------
// 横は取っ手の側が 0、丁番（引き込む）側が 1。縦は下が 0、上が 1。
// v/h: 細い溝, r: 四角い溝, g: ガラス, b: 黒いパネル, s: 銀のパネル, m: 扉と同じ材料の出っ張り, f: 四角い額縁のモール, c: 白い額縁, i: 黒い格子, o: 丸ガラス, p: 曲線のガラス
const V = (u, a = 0, b = 1) => ['v', u, a, b], Hz = (v, a = 0, b = 1) => ['h', v, a, b], R = (...q) => ['r', ...q], G = (...q) => ['g', ...q], F = (...q) => ['f', ...q], B = (...q) => ['b', ...q], M = (...q) => ['m', ...q], I = (...q) => ['i', ...q];
const low = F(0.16, 0.84, 0.08, 0.41), N = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const curve = (f) => { const a = [], b = []; for (let i = 0; i <= 40; i++) { const [x0, x1] = f(i / 40); a.push([x0, i / 40]); b.push([x1, i / 40]); } return [a, b]; };
/** 渦巻き（ロートアイアン）。中心・大きさ・向き */
const curl = (x, y, r, dir, up) => ['w', N(26, (i) => { const t = i / 25 * 8.2, q = r * (1 - i / 25 * 0.82); return [x + dir * q * Math.cos(t), y + up * q * Math.sin(t) * 0.42]; })];
const iron = (u0, u1, v0, v1) => { const c = (u0 + u1) / 2, h = (v1 - v0), r = (u1 - u0) * 0.2, o = [I(c - 0.006, c + 0.006, v0, v1)]; for (const y of [v0 + h * 0.14, v0 + h * 0.38, v0 + h * 0.62, v0 + h * 0.86]) for (const d of [1, -1]) o.push(curl(c + d * r * 1.12, y, r, -d, y > v0 + h / 2 ? 1 : -1)); return o; };
const grid = (u0, u1, v0, v1, kind = 'i', w = 0.012) => { const c = (u0 + u1) / 2, m = (v0 + v1) / 2; return [[kind, c - w, c + w, v0, v1], [kind, u0, u1, m - w * 0.45, m + w * 0.45]]; };
const row3 = [Hz(0.335), Hz(0.67)], rail = (a) => [V(a), Hz(0.08, a, 1), Hz(0.94, a, 1)];
// 印 H: 木目が横向き。値: [価格S, 価格T（mode1・2・4）, 価格T鏡面, 横木目, 形]  価格は片開きセットの定価（円・税と工事費は別）
const D = {
  FF: [67800, 81000, 113900, 0, []], YF: [67800, 0, 0, 1, []], TK: [81000, 87600, 0, 0, [R(0.17, 0.83, 0.09, 0.93)]], FK: [81000, 0, 0, 0, [R(0.2, 0.27, 0.05, 0.96)]],
  '1M': [87600, 94300, 0, 0, [V(0.21), V(0.24)]], '1Z': [87600, 0, 0, 1, row3], '5N': [87600, 0, 0, 1, rail(0.24)],
  AA: [87600, 0, 0, 0, [G(0.82, 0.9, 0.915, 0.945), G(0.74, 0.82, 0.88, 0.912), G(0.82, 0.9, 0.845, 0.877)]], YA: [87600, 0, 0, 1, [G(0.82, 0.9, 0.915, 0.945), G(0.74, 0.82, 0.88, 0.912), G(0.82, 0.9, 0.845, 0.877)]],
  WK: [94200, 0, 0, 0, [V(0.17), V(0.84), Hz(0.07, 0.17, 0.84), Hz(0.94, 0.17, 0.84)]], TS: [94200, 0, 0, 0, [G(0.42, 0.58, 0.08, 0.94)]], YS: [94200, 0, 0, 1, [G(0.42, 0.58, 0.08, 0.94)]], FS: [94200, 0, 0, 0, [G(0.2, 0.27, 0.04, 0.96)]],
  MP: [94200, 0, 0, 1, [V(0.4), V(0.58), Hz(0.09, 0, 0.58), Hz(0.94, 0.4, 1)]], BF: [94200, 0, 0, 1, [B(0, 1, 0.42, 0.52)]], BP: [94200, 0, 0, 1, [B(0, 0.24, 0, 1), I(0.24, 1, 0.077, 0.083), I(0.24, 1, 0.937, 0.943)]],
  GR: [100700, 0, 0, 0, [G(0.22, 0.26, 0.08, 0.94), R(0.21, 0.27, 0.075, 0.945)]], GY: [100700, 0, 0, 1, [G(0.17, 0.84, 0.9, 0.915), G(0.17, 0.84, 0.1, 0.115)]],
  TD: [100700, 0, 0, 0, [G(0.2, 0.45, 0.11, 0.92), G(0.56, 0.81, 0.11, 0.92)]], YD: [100700, 0, 0, 1, [G(0.2, 0.45, 0.11, 0.92), G(0.56, 0.81, 0.11, 0.92)]],
  '2M': [120400, 127000, 0, 0, [G(0.21, 0.28, 0.08, 0.94)]], '2Z': [120400, 0, 0, 1, [...row3, G(0.45, 0.53, 0.08, 0.94)]], '6N': [120400, 0, 0, 1, [...rail(0.24), G(0.24, 0.4, 0.08, 0.94)]],
  '6M': [120400, 0, 0, 0, N(5, (i) => G(0.44, 0.58, 0.09 + i * 0.195, 0.145 + i * 0.195))], '8M': [120400, 0, 0, 0, [G(0.16, 0.84, 0.08, 0.94)]], '9M': [120400, 0, 0, 0, [G(0.16, 0.84, 0.5, 0.94)]],
  MS: [120400, 0, 0, 1, [V(0.42), Hz(0.08, 0, 0.58), Hz(0.94, 0.42, 1), G(0.42, 0.58, 0.08, 0.94)]], LP: [120400, 0, 0, 0, [R(0.17, 0.84, 0.4, 0.94), R(0.17, 0.84, 0.08, 0.33)]],
  BS: [127000, 0, 0, 1, [B(0, 0.24, 0, 1), G(0.25, 0.39, 0.08, 0.94), I(0.39, 0.41, 0.08, 0.94), I(0.24, 1, 0.077, 0.083), I(0.24, 1, 0.937, 0.943)]],
  FW: [133500, 0, 0, 0, N(5, (i) => ['o', 0.5, 0.11 + i * 0.195, 0.09])], SV: [133500, 140100, 173100, 0, [G(0.45, 0.56, 0, 1)]], SE: [133500, 140100, 173100, 0, [G(0.17, 0.27, 0, 1)]], SC: [133500, 0, 0, 0, [['s', 0.495, 0.505, 0, 1]]],
  LS: [133500, 0, 0, 0, [G(0.16, 0.83, 0.4, 0.94), R(0.17, 0.84, 0.08, 0.33)]], SD: [146600, 153400, 186100, 0, [G(0.36, 0.64, 0, 1)]],
  WM: [146600, 0, 0, 0, [G(0.16, 0.44, 0.05, 0.95), G(0.57, 0.85, 0.05, 0.95), ...[[0.16, 0.44], [0.57, 0.85]].flatMap(([a, b]) => [['s', a, b, 0, 0.05], ['s', a, b, 0.95, 1]])]],
  KT: [153200, 159700, 0, 0, [G(0.36, 0.64, 0, 1), ...N(5, (k) => ['l', N(61, (i) => [0.4 + k * 0.05 + 0.018 * Math.sin(i / 60 * 50 + k * Math.PI), i / 60])])]],
  JD: [166300, 173100, 0, 0, N(5, (i) => G(0.37 + i * 0.055, 0.405 + i * 0.055, 0, 1))],
  KC: [185800, 192600, 0, 0, [['p', ...curve((t) => { const c = 0.5 - 0.12 * Math.cos(t * 2 * Math.PI); return [Math.min(0.5, c), Math.max(0.5, c)]; })]]],
  HC: [185800, 192600, 0, 0, [['p', ...curve((t) => { const w = 0.015 + 0.11 * (2 * t - 1) ** 2; return [0.5 - w, 0.5 + w]; })]]], RC: [185800, 192600, 0, 0, [['p', ...curve((t) => [0.22, 0.235 + 0.13 * (2 * t - 1) ** 2])]]],
  PN: [167300, 0, 0, 0, [G(0.08, 0.92, 0.06, 0.96), ...[0.28, 0.51, 0.735].map((v) => ['s', 0.08, 0.92, v - 0.006, v + 0.006])]],
  ZR: [0, 94300, 0, 0, [F(0.15, 0.85, 0.12, 0.92)]], ZA: [0, 94300, 0, 0, N(6, (i) => V((i + 1) / 7))], ZD: [0, 94300, 0, 0, [low, F(0.16, 0.84, 0.47, 0.94)]],
  ZL: [0, 120500, 0, 0, [...N(6, (i) => V((i + 1) / 7)), G(0.23, 0.77, 0.68, 0.88), ['c', 0.21, 0.79, 0.672, 0.888], ...grid(0.23, 0.77, 0.68, 0.88, 'e')]],
  ZC: [0, 120500, 0, 0, [G(0.17, 0.83, 0.48, 0.94), low]], ZE: [0, 120500, 0, 0, [G(0.17, 0.83, 0.7, 0.94), F(0.16, 0.84, 0.08, 0.64)]],
  FR: [0, 140100, 0, 0, [G(0.17, 0.83, 0.49, 0.94), ...iron(0.17, 0.83, 0.49, 0.94), low]],
  ZH: [0, 140100, 0, 0, [G(0.17, 0.83, 0.49, 0.94), ...[0.27, 0.71].map((u) => ['e', u, u + 0.02, 0.49, 0.94]), ['e', 0.17, 0.83, 0.885, 0.893], low]],
  ZK: [0, 140100, 0, 0, [F(0.19, 0.42, 0.86, 0.94), F(0.58, 0.81, 0.86, 0.94)]], ZJ: [0, 153400, 0, 0, [G(0.19, 0.42, 0.86, 0.94), G(0.58, 0.81, 0.86, 0.94)]],
  GP: [0, 120500, 0, 0, [['c', 0.15, 0.85, 0.5, 0.93], ['c', 0.15, 0.85, 0.09, 0.43]]], GS: [0, 140100, 0, 0, [G(0.17, 0.83, 0.5, 0.93), ['c', 0.15, 0.85, 0.49, 0.94], ['c', 0.15, 0.85, 0.09, 0.43]]],
  DM: [0, 140100, 0, 0, [['d', 0.45, 0.55, 0, 1]]],
  BT: [0, 153400, 0, 0, [['p', ...curve((t) => { const v = Math.max(0, (t - 0.82) / 0.18), k = 0.33 * Math.sqrt(Math.max(0, 1 - v * v * 0.98)); return [0.5 - k, 0.5 + k]; }), 0.49, 0.94], R(0.17, 0.83, 0.08, 0.42)]],
  BR: [0, 159700, 0, 0, [['p', ...curve((t) => { const v = Math.max(0, (Math.abs(t - 0.5) - 0.41) / 0.09), k = 0.33 * (0.6 + 0.4 * Math.sqrt(Math.max(0, 1 - v * v))); return [0.5 - k, 0.5 + k]; }), 0.07, 0.94]]],
};
for (const k of ['ZK', 'ZJ']) for (const [a, b] of [[0.48, 0.79], [0.1, 0.43]]) D[k][4].push(F(0.19, 0.42, a, b), F(0.58, 0.81, a, b));
const M1 = 'FF TK ZR ZA ZD ZL ZC ZE FR ZH ZK ZJ'.split(' '), M2 = 'FF 1M GP 2M GS DM SV SE SD BT BR KT JD KC HC RC'.split(' '), SA = Object.keys(D).filter((k) => D[k][0]);
/** その色で選べる形の記号（公式サイトの、色ごとの一覧どおり） */
export function shapesOf(code) {
  const q = skism(code); if (!q || q.series === 'S') return code === 'PH' ? SA.filter((k) => !/^Y/.test(k)) : SA;
  if (/^R/.test(code)) return M1; if (/^[NM]/.test(code)) return [...new Set([...M1, ...M2])];
  return /^F[GU]$|^CG$/.test(code) && code !== 'FU' ? M2 : q.kind === 'gloss' ? ['FF', 'SV', 'SE', 'SD'] : 'FF SV SD KT KC HC RC'.split(' ');
}
export function priceOf(shape, code) { const d = D[shape], q = skism(code); return !d || !q ? 0 : d[q.series === 'S' ? 0 : q.kind === 'gloss' ? 2 : 1]; }

// 玄関（公式で「防火戸あり」の 21 種。防火戸は一本引きだけ）。写真は取っ手が右なので、横は 1 から引いて書く
const X = (list) => list.map(([k, a, b, ...r]) => (k === 'v' ? [k, 1 - a, b, ...r] : k === 'h' ? [k, a, 1 - r[0], 1 - b] : [k, 1 - b, 1 - a, ...r]));
const slit = (a, b) => G(a, b, 0.09, 0.91), at = (...u) => u.map((x) => V(x)), all = 'HD HB HC BG EA EM CF CB CE BB', main = 'HD HB BG EM CB BB AA FA', ore = 'HD HB HC EA CF CB CE BB';
const L = {
  L15: ['木目枠・飾りなし', all, []], L16: ['アルミ枠・飾りなし', all + ' FD AA FA', [], 'AA'], L11: ['立体スリット', main, X([...at(0.18, 0.52, 0.68, 0.85), B(0.31, 0.39, 0, 1), slit(0.325, 0.38), M(0.39, 0.52, 0, 1)])],
  L12: ['立体格子', main, X([B(0.27, 0.63, 0, 1), slit(0.29, 0.325), slit(0.425, 0.465), slit(0.565, 0.6), M(0.33, 0.42, 0, 1), M(0.47, 0.56, 0, 1), M(0.18, 0.28, 0, 1), M(0.61, 0.73, 0, 1), ...at(0.85)])],
  L13: ['幅広モール', main, X([slit(0.455, 0.55), M(0.24, 0.45, 0, 1), M(0.555, 0.77, 0, 1)])], L14: ['2列スリット', main, X([slit(0.36, 0.43), slit(0.57, 0.64), M(0.29, 0.355, 0, 1), M(0.45, 0.55, 0, 1), M(0.645, 0.73, 0, 1)])],
  L25: ['板貼り・横', all + ' AA FA', X([V(0.07), V(0.83), ...N(12, (i) => Hz(0.08 + i * 0.0745, 0.07, 0.83))])], L27: ['板貼り・縦', all, X(at(0.14, 0.285, 0.43, 0.57, 0.71, 0.85))],
  L22: ['極細スリット', 'HD HB HC BG EM CF CB CE BB AA FA', X([...at(0.26, 0.74), slit(0.485, 0.515)])], L23: ['縦リブとスリット', all + ' AA FA', X([slit(0.17, 0.225), ...N(9, (i) => M(0.25 + i * 0.078, 0.3 + i * 0.078, 0, 1)), M(0.04, 0.08, 0, 1), M(0.11, 0.15, 0, 1)])],
  L19: ['スリット', 'BG EM CF CB CE BB FD AA FA', X([...at(0.37, 0.61), slit(0.4, 0.59)]), 'AA'], L30: ['木組みとスリット', ore, X([...at(0.12, 0.27, 0.7, 0.85), M(0.28, 0.4, 0, 1), M(0.55, 0.68, 0, 1), slit(0.42, 0.535)])],
  L17: ['黒と木のコンビ', 'HD HB HC BG CF CB CE BB', X([B(0.82, 1, 0, 1), B(0.262, 0.305, 0, 1), slit(0.267, 0.3), ...at(0.52, 0.66)]), 'AA'], L18: ['銀のライン', 'CB BB FD AA FA', X([['s', 0.13, 0.28, 0, 1], slit(0.17, 0.24), ...[0.09, 0.495, 0.905].map((v) => ['s', 0, 1, v - 0.003, v + 0.003])]), 'FA', 1],
  L24: ['縦板と5本スリット', all + ' AA FA', X([0.265, 0.385, 0.5, 0.625, 0.74].flatMap((u) => [V(u), G(u - 0.009, u + 0.009, 0.09, 0.91)]))], L29: ['太格子と3本スリット', all, X([0.205, 0.41, 0.62].flatMap((u) => [V(u), G(u - 0.011, u + 0.011, 0.09, 0.91)]))],
  L28: ['和の細格子', all, X([G(0.33, 0.8, 0.09, 0.91), ...N(8, (i) => M(0.305 + i * 0.063, 0.355 + i * 0.063, 0, 1)), M(0.33, 0.8, 0.415, 0.425)])],
  L61: ['採光と鋳物', ore, X([...at(0.26, 0.42, 0.59, 0.75), G(0.27, 0.75, 0.545, 0.87), F(0.25, 0.77, 0.535, 0.88)]).concat(iron(0.25, 0.73, 0.545, 0.87))],
  L62: ['小窓と鋳物', ore, X([...at(0.13, 0.3, 0.47, 0.64, 0.8), G(0.36, 0.62, 0.75, 0.86), I(0.35, 0.37, 0.745, 0.865), I(0.61, 0.63, 0.745, 0.865), I(0.35, 0.63, 0.745, 0.752), I(0.35, 0.63, 0.858, 0.865)]).concat(...[0, 1, 2].flatMap((i) => [[['w', [[0.38 + i * 0.087, 0.75], [0.64, 0.86 - i * 0.037]]]], [['w', [[0.64 - i * 0.087, 0.75], [0.38, 0.86 - i * 0.037]]]]]))],
  L64: ['格子窓', ore, X([...at(0.26, 0.42, 0.59, 0.75), G(0.25, 0.76, 0.615, 0.885), I(0.225, 0.785, 0.6, 0.618), I(0.225, 0.785, 0.882, 0.9), I(0.225, 0.262, 0.6, 0.9), I(0.748, 0.785, 0.6, 0.9), ...grid(0.25, 0.76, 0.615, 0.885, 'i', 0.008)])],
  L63: ['大採光と鋳物', ore, X([G(0.25, 0.76, 0.295, 0.905), F(0.21, 0.8, 0.28, 0.92), F(0.21, 0.8, 0.08, 0.22)]).concat(iron(0.24, 0.75, 0.6, 0.905), iron(0.24, 0.75, 0.295, 0.6))],
};
export const ENTS = Object.entries(L).map(([code, [name, colors, parts, frame, across]]) => ({ code, name, colors: colors.split(' '), parts, frame, across: !!across }));
export const entOf = (code) => ENTS.find((q) => q.code === code) || null;
/** 形の記号 → { parts, across } */
export const shapeOf = (code) => (D[code] ? { code, parts: D[code][4], across: !!D[code][3] } : null);

// ---- 立体 -------------------------------------------------------------
const LINE = 0.004, PROUD = { d: 0.0008, v: 0.001, h: 0.001, r: 0.001, b: 0.0016, g: 0.0024, o: 0.0024, p: 0.0024, l: 0.003, s: 0.003, e: 0.005, w: 0.006, i: 0.0065, f: 0.007, c: 0.007, m: 0.009 };
const MATKEY = { v: 'groove', h: 'groove', r: 'groove', d: 'groove', l: 'groove', b: 'black', i: 'black', w: 'black', g: 'glass', o: 'glass', p: 'glass', s: 'steel', c: 'white', e: 'white', m: 'door', f: 'door' };
/** 扉の飾りを、材料ごとに1つの形にまとめる（両面ぶん）。lw・hgt: 扉の幅と高さ、th: 厚み。原点は扉の中心、+x が取っ手の側 */
export function faceParts(parts, lw, hgt, th) {
  const out = {}, X0 = (u) => lw / 2 - u * lw, Y0 = (v) => v * hgt - hgt / 2;
  const quad = (o, a, b, c, d, n) => { const k = o.p.length / 3; for (const q of [a, b, c, d]) { o.p.push(...q); o.n.push(...n); o.uv.push(q[0], q[1]); } o.i.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  const plate = (o, x0, x1, y0, y1, up, side) => {
    if (x0 > x1) [x0, x1] = [x1, x0];
    for (const s of [1, -1]) {
      const z = s * (th / 2 + up), zb = s * (th / 2 - 0.001), f = (pts, n) => quad(o, ...(s > 0 ? pts : [...pts].reverse()), n);
      f([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, s]);
      if (!side) continue;
      f([[x0, y0, zb], [x0, y0, z], [x0, y1, z], [x0, y1, zb]], [-1, 0, 0]); f([[x1, y0, z], [x1, y0, zb], [x1, y1, zb], [x1, y1, z]], [1, 0, 0]);
      f([[x0, y1, z], [x1, y1, z], [x1, y1, zb], [x0, y1, zb]], [0, 1, 0]); f([[x0, y0, zb], [x1, y0, zb], [x1, y0, z], [x0, y0, z]], [0, -1, 0]);
    }
  };
  /** 帯。a と b の対応する点の間を埋める */
  const band = (o, a, b, up) => { for (const s of [1, -1]) { const z = s * (th / 2 + up); for (let i = 0; i < a.length - 1; i++) { const q = [[...a[i], z], [...b[i], z], [...b[i + 1], z], [...a[i + 1], z]], flip = ((b[i][0] - a[i][0]) * (b[i + 1][1] - a[i][1]) - (b[i][1] - a[i][1]) * (b[i + 1][0] - a[i][0])) * s < 0; quad(o, ...(flip ? q.reverse() : q), [0, 0, s]); } } };
  const stroke = (o, pts, w, up) => { const P = pts.map(([u, v]) => [X0(u), Y0(v)]), l = [], r = []; P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / d * w, ny = (b[0] - a[0]) / d * w; l.push([p[0] + nx, p[1] + ny]); r.push([p[0] - nx, p[1] - ny]); }); band(o, l, r, up); };
  for (const [k, ...q] of parts) {
    const o = out[MATKEY[k]] ||= { p: [], n: [], uv: [], i: [] }, up = PROUD[k], t = LINE / 2;
    if (k === 'v') plate(o, X0(q[0]) - t, X0(q[0]) + t, Y0(q[1]), Y0(q[2]), up);
    else if (k === 'h') plate(o, X0(q[1]), X0(q[2]), Y0(q[0]) - t, Y0(q[0]) + t, up);
    else if (k === 'r' || k === 'f' || k === 'c') {
      const w = k === 'r' ? 0.003 : k === 'c' ? 0.016 : 0.02, [a, b] = [X0(q[1]), X0(q[0])], [c, d] = [Y0(q[2]), Y0(q[3])], side = k !== 'r';
      plate(o, a, a + w, c, d, up, side); plate(o, b - w, b, c, d, up, side); plate(o, a + w, b - w, c, c + w, up, side); plate(o, a + w, b - w, d - w, d, up, side);
    } else if (k === 'o') { const a = [], b = []; for (let i = 0; i <= 24; i++) { const y = Math.cos(i / 24 * Math.PI) * -1, h = Math.sqrt(1 - y * y), r = q[2] * lw; a.push([X0(q[0]) - h * r, Y0(q[1]) + y * r]); b.push([X0(q[0]) + h * r, Y0(q[1]) + y * r]); } band(o, a, b, up); }
    else if (k === 'p') { const [a, b, v0 = 0, v1 = 1] = q, f = (l) => l.map(([u, v]) => [X0(u), Y0(v0 + v * (v1 - v0))]); band(o, f(a), f(b), up); }
    else if (k === 'w') stroke(o, q[0], 0.004, up); else if (k === 'l') stroke(o, q[0], 0.0015, up);
    else plate(o, X0(q[0]), X0(q[1]), Y0(q[2]), Y0(q[3]), up, 'msib'.includes(k) || k === 'e');
    // 扉と同じ色の出っ張りは埋もれるので、きわに影の線を入れる
    if (k === 'm' || k === 'f') {
      const gr = out.groove ||= { p: [], n: [], uv: [], i: [] }, [a, b] = [X0(q[1]), X0(q[0])], [c, d] = [Y0(q[2]), Y0(q[3])], e = 0.005;
      plate(gr, a - e, a, c, d, 0.001); plate(gr, b, b + e, c, d, 0.001);
      if (k === 'f') { plate(gr, a - e, b + e, c - e, c, 0.001); plate(gr, a - e, b + e, d, d + e, 0.001); plate(gr, a + 0.02, a + 0.02 + e, c + 0.02, d - 0.02, 0.001); plate(gr, b - 0.02 - e, b - 0.02, c + 0.02, d - 0.02, 0.001); plate(gr, a + 0.02, b - 0.02, d - 0.02 - e, d - 0.02, 0.001); plate(gr, a + 0.02, b - 0.02, c + 0.02, c + 0.02 + e, 0.001); }
    }
  }
  return Object.entries(out).map(([key, o]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2)); g.setIndex(o.i); return [key, g]; });
}
/** 選ぶ画面に出す小さい絵（SVG）。取っ手は left なら左 */
export function thumb(shape, color, right) {
  const W = 40, H = 92, x = (u) => (right ? W - u * W : u * W), y = (v) => H - v * H, C = { groove: 'rgba(0,0,0,.45)', black: '#1d1e20', glass: '#d3e2ea', steel: '#b4b9bd', white: '#fbf8f0', door: 'rgba(0,0,0,.14)' };
  let s = `<rect width="${W}" height="${H}" fill="${color}"/>`;
  const rect = (a, b, c, d, f, st) => { const x0 = Math.min(x(a), x(b)), w = Math.abs(x(a) - x(b)); s += `<rect x="${x0.toFixed(1)}" y="${y(d).toFixed(1)}" width="${Math.max(0.8, w).toFixed(1)}" height="${Math.max(0.8, y(c) - y(d)).toFixed(1)}" fill="${f}"${st ? ` stroke="${st}" stroke-width="${st === C.white ? 2 : 0.9}"` : ''}/>`; };
  const pts = (l, v0 = 0, v1 = 1) => l.map(([u, v]) => `${x(u).toFixed(1)},${y(v0 + v * (v1 - v0)).toFixed(1)}`).join(' ');
  for (const [k, ...q] of shape.parts) {
    const c = C[MATKEY[k]];
    if (k === 'v') rect(q[0], q[0] + 0.012, q[1], q[2], c); else if (k === 'h') rect(q[1], q[2], q[0], q[0] + 0.006, c);
    else if (k === 'r' || k === 'f' || k === 'c') rect(...q, 'none', k === 'c' ? c : C.groove);
    else if (k === 'o') s += `<circle cx="${x(q[0])}" cy="${y(q[1])}" r="${q[2] * W}" fill="${c}"/>`;
    else if (k === 'p') s += `<polygon points="${pts(q[0], q[2], q[3])} ${pts([...q[1]].reverse(), q[2], q[3])}" fill="${c}"/>`;
    else if (k === 'w' || k === 'l') s += `<polyline points="${pts(q[0])}" fill="none" stroke="${c}" stroke-width=".7"/>`;
    else rect(...q, c, k === 'g' ? 'rgba(0,0,0,.25)' : '');
  }
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${s}<rect x="${x(0.1) - 1.2}" y="${H * 0.5}" width="2.4" height="${right ? 16 : 5}" fill="#6d7276"/></svg>`;
}
