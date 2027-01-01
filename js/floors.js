// 床材。IKUTA 銘木フロアーラスティック・ビンテージフロアーラスティック、朝日ウッドテック ライブナチュラル。2026年12月に公式サイトで確認。
// https://ikuta.co.jp/products/premium/preciouswoodfloorrustic/ ／ https://ikuta.co.jp/products/premium/vintagefloorrustic/
// https://www.woodtec.co.jp/products/lineup/flooring/livenatural/ （MSX・MSX-L、MRX、オリジナル ピュアハード塗装）
// 柄物は https://ikuta.co.jp/products/premium/parquet/ ／ herringbone/ ／ preciouswoodfloorrusticherringbone/ 。割り付けは公式の寸法図どおり
// 色は公式の見本画像の平均色。木目・節・濃淡は、樹種の特徴に合わせて計算で描いた近似（画像は使っていない）。
// 柄物のほかは 303×1,818mm の床材で、1梱 6枚（3.3㎡）。フレンチヘリンボーンは 1梱 2.75㎡（area）。2P は幅約150mmが2列、3P は幅約100mmが3列。

// 樹種の表情。v: 板ごとの濃淡、k: 木目の濃さ、kn: 節、sap: 白太（端の白い部分）、sb: 白太の明るさ、dk: 黒い筋
const T = {
  teak: { v: 0.26, k: 1.1, kn: 0.04, dk: 0.2 }, acacia: { v: 0.4, k: 1.5, kn: 0.1, sap: 0.14, sb: 0.45, dk: 0.25 }, walnut: { v: 0.2, k: 1.3, kn: 0.05, sap: 0.07, sb: 0.5 }, cherry: { v: 0.1, k: 0.6, kn: 0.05, sap: 0.02 },
  oak: { v: 0.12, k: 1.1, kn: 0.08, sap: 0.03 }, maple: { v: 0.08, k: 0.3, kn: 0.02 }, kaede: { v: 0.16, k: 0.45, kn: 0.05, dk: 0.4 }, syca: { v: 0.07, k: 0.3, kn: 0.01 }, birch: { v: 0.13, k: 0.35, kn: 0.03 }, ash: { v: 0.05, k: 0.7, kn: 0 }, sapelli: { v: 0.24, k: 0.6, kn: 0 },
};
const plus = (t, a) => { const o = { ...T[t] }; for (const k in a) o[k] = +((k === 'rough' || k === 'hand' ? 0 : o[k] || 0) + a[k]).toFixed(3); return o; };
// [記号, 名前, 表情, 2P: [品番, 1梱の価格, 色], 3P: 同じ]  価格は税別の定価
export const FLOORS = [
  { id: 'R', maker: 'IKUTA', name: '銘木フロアーラスティック', short: '銘木ラスティック', kind: '突き板・ツヤなし', add: { rough: 0.12 }, list: [
    ['teak', 'チーク', 'teak', ['AW-TR2P', 37000, '#a97145'], ['AW-TR3', 34000, '#9f6943']], ['acacia', 'アカシア', 'acacia', ['AW-AR2P', 35000, '#8c623e'], ['AW-AR3', 32000, '#916742']],
    ['walnut', 'ウォールナット', 'walnut', ['AW-WR2P', 35000, '#8d6753'], ['AW-WR3', 32000, '#7e5d4e']], ['cherry', 'ブラックチェリー', 'cherry', ['AW-CR2P', 35000, '#c89f78'], ['AW-CR3', 32000, '#c1936b']],
    ['oak', 'ナラ樫', 'oak', ['AW-NKR2P', 35000, '#cdad85'], ['AW-NKR3', 32000, '#cea474'], { kn: 0.2 }], ['kaede', 'イタヤカエデ', 'kaede', ['AW-IKR2P', 35000, '#bb9576'], ['AW-IKR3', 32000, '#c69c7c']],
    ['maple', 'ハードメープル', 'maple', ['AW-MR2P', 33000, '#e3d0b7'], ['AW-MR3', 30000, '#d9bfa4']],
  ] },
  { id: 'V', maker: 'IKUTA', name: 'ビンテージフロアーラスティック', short: 'ビンテージラスティック', kind: '2mm 挽き板・荒削り仕上げ・ツヤなし', add: { rough: 0.16, hand: 1, kn: 0.1 }, list: [
    ['teak', 'チーク', 'teak', ['AW-TR2162', 82000, '#734936']], ['walnut', 'ウォールナット', 'walnut', ['AW-WR2162', 76000, '#835e4e']], ['cherry', 'ブラックチェリー', 'cherry', ['AW-CR2162', 74000, '#c89872']],
    ['kaede', 'カエデ', 'kaede', ['AW-KER2162', 72000, '#d7b699']], ['oak', 'ナラ', 'oak', ['AW-NKR2162', 65000, '#d2aa7d']],
  ] },
  // pat: 'hb' 45度の山形、'pq' 枠とひし形の組み模様。板の幅の選択は無い
  { id: 'Q', maker: 'IKUTA', name: 'ビンテージフロアーラスティック パーケット', short: 'ビンテージ パーケット', kind: '挽き板・ツヤなし・60cm角の組み模様', pat: 'pq', add: { rough: 0.16, hand: 1 }, list: [
    ['teak', 'チーク', 'teak', ['AW-PQ-TR', 90000, '#905c3d']], ['walnut', 'ウォールナット', 'walnut', ['AW-PQ-WR', 85000, '#66402e'], null, { sap: -0.07 }], ['oak', 'ナラ', 'oak', ['AW-PQ-NKR', 80000, '#c39770']],
  ] },
  { id: 'H', maker: 'IKUTA', name: 'ビンテージフロアーラスティック フレンチヘリンボーン', short: 'ビンテージ フレンチヘリンボーン', kind: '2mm 挽き板・ツヤなし・幅30cmの山形', pat: 'hb', area: 2.75, add: { rough: 0.16, hand: 1 }, list: [
    ['teak', 'チーク', 'teak', ['AW-FHR-2T', 87500, '#9c6f51']], ['walnut', 'ウォールナット', 'walnut', ['AW-FHR-2W', 79200, '#977464']], ['oak', 'ナラ', 'oak', ['AW-FHR-2N', 70800, '#cfaa79'], null, { kn: 0.2 }],
  ] },
  { id: 'G', maker: 'IKUTA', name: '銘木フロアーラスティック フレンチヘリンボーン', short: '銘木 フレンチヘリンボーン', kind: '突き板・ツヤなし・幅30cmの山形', pat: 'hb', area: 2.75, add: { rough: 0.12 }, list: [
    ['acacia', 'アカシア', 'acacia', ['AW-MFR-AF', 45000, '#714f3a']], ['walnut', 'ウォールナット', 'walnut', ['AW-MFR-W', 45000, '#503d31'], null, { sap: -0.07 }], ['oak', 'ナラ', 'oak', ['AW-MFR-N', 45000, '#b79069']],
  ] },
  { id: 'M', maker: '朝日ウッドテック', name: 'ライブナチュラル MSX・MSX-L', short: 'ライブナチュラル MSX', kind: '突き板・マット', add: { rough: 0.08 }, list: [
    ['cherry', 'ブラックチェリー', 'cherry', ['MSX20048S', 42600, '#bf8557'], ['MSX30048S', 40600, '#be8554']], ['syca', 'シカモア', 'syca', ['MSX20047S', 42600, '#dcc6a3'], ['MSX30047S', 40600, '#dec7a5']],
    ['maple', 'ハードメイプル', 'maple', ['MSX20017S', 42600, '#ddb687'], ['MSX30017S', 40600, '#dbb486']], ['walnut', 'ブラックウォルナット', 'walnut', ['MSX2002WS', 42600, '#805a43'], ['MSX3002WS', 40600, '#886148']],
    ['birch', 'バーチ', 'birch', ['MSX20049S', 42600, '#cfaa80'], ['MSX30049S', 40600, '#c4976e']], ['oak', 'オーク', 'oak', ['MSX20005H', 42600, '#c19669'], ['MSX30005H', 40600, '#c3986a']],
    ['acacia', 'アカシア', 'acacia', null, ['MSX30067GS', 40600, '#a37145']], ['dmaple', 'ドライメイプル', 'maple', ['MSX2L0217S', 44100, '#ead5bd'], ['MSX3L0217S', 42100, '#e9d5bd']],
    ['dwalnut', 'ドライウォルナット', 'walnut', ['MSX2L0102S', 44100, '#8d7565'], ['MSX3L0102S', 42100, '#876e5e']], ['doak', 'ドライオーク', 'oak', ['MSX2L0305H', 44100, '#bda586'], ['MSX3L0305H', 42100, '#bca282']],
    ['white', 'シュガーホワイト', 'ash', ['MSX2L0451ES', 44100, '#e1d7c6'], ['MSX3L0451ES', 42100, '#e2d8c6']], ['lgray', 'ライトグレー', 'oak', ['MSX2L0505H', 44100, '#b4a696'], ['MSX3L0505H', 42100, '#b2a696'], { v: -0.07, k: -0.4, sap: -0.03, kn: -0.06 }],
    ['mgray', 'ミッドグレー', 'oak', ['MSX2L0605H', 44100, '#a19586'], ['MSX3L0605H', 42100, '#a59c8f'], { v: -0.07, k: -0.4, sap: -0.03, kn: -0.06 }],
  ] },
  { id: 'K', maker: '朝日ウッドテック', name: 'ライブナチュラル MRX', short: 'ライブナチュラル MRX', kind: '突き板・マット（節や白太が多い）', add: { rough: 0.08, kn: 0.16, sap: 0.08 }, list: [
    ['cherry', 'ブラックチェリー', 'cherry', ['HXK20048RIS', 39600, '#bc8456'], ['HXK30048RIS', 37600, '#bb8153']], ['maple', 'ハードメイプル', 'maple', ['HXK20017RIS', 39600, '#d8b184'], ['HXK30017RIS', 37600, '#d8ac7c'], { sap: -0.08 }],
    ['walnut', 'ブラックウォルナット', 'walnut', ['HXK2002WRNS', 39600, '#7e5a44'], ['HXK3002WRNS', 37600, '#805c45']], ['oak', 'オーク', 'oak', ['HXK20005RIH', 39600, '#be9467'], ['HXK30005RIH', 37600, '#c19667']],
  ] },
  { id: 'P', maker: '朝日ウッドテック', name: 'ライブナチュラル オリジナル（ピュアハード塗装）', short: 'ライブナチュラル オリジナル', kind: '突き板・傷に強い塗装', add: { rough: -0.04 }, list: [
    ['cherry', 'ブラックチェリー', 'cherry', ['HTP20048M', 43100, '#c99563'], ['HTP30048M', 41100, '#c2945b']], ['maple', 'ハードメイプル', 'maple', ['HTP20017M', 43100, '#d8ac7b'], ['HTP30017M', 41100, '#e0bc89']],
    ['walnut', 'ブラックウォルナット', 'walnut', ['HTP20002NM', 43100, '#4d2d1a'], ['HTP30002NM', 41100, '#63493c'], { sap: -0.07 }], ['oak', 'オーク', 'oak', ['HTP20005M', 43100, '#c39a65'], ['HTP30005M', 41100, '#c0985f'], { sap: -0.03 }],
    ['sapelli', 'サペリ', 'sapelli', null, ['HTP30053NM', 43100, '#904328']],
  ] },
];
/** 記号（例 R_oak_2）→ 床材。無ければ null。その幅が無い樹種は、ある方の幅にする */
export function floorOf(key) {
  const [s, k, n] = String(key).split('_'), S = FLOORS.find((q) => q.id === s), q = S && S.list.find((e) => e[0] === k); if (!q) return null;
  const p = q[n === '2' ? 3 : 4] ? (n === '2' ? 2 : 3) : q[3] ? 2 : 3, [code, price, color] = q[p + 1];
  return { key: `${s}_${k}_${p}`, series: S, id: k, name: q[1], p, both: !!(q[3] && q[4]), code, price, m2: Math.round(price / (S.area || 3.3) / 10) * 10, color, look: { p, ...(S.pat ? { pat: S.pat } : {}), ...plus(q[2], S.add), ...(q[5] ? Object.fromEntries(Object.entries(q[5]).map(([a, b]) => [a, Math.max(0, +(plus(q[2], S.add)[a] + b).toFixed(3))])) : {}) } };
}
/** 光を返す割合（床の色から。0.75 は家具や影のぶん） */
export function floorAlb(hex) {
  const c = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.75 * (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]);
}
