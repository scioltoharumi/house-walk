// 永大産業「スキスム」室内ドアの色柄（2026年12月に公式サイトで確認）。https://www.eidai.com/product/door/
// 色は公式の見本画像の平均色。木目や質感は、画像を使わずこちらで作った近似。
// [記号, 名前, 種類, 色]  種類: wood 木目 / matte マット / solid 単色 / gloss 鏡面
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
/** 記号 → { series, code, name, kind, color }。無い記号なら null */
export function skism(code) {
  for (const [series, list] of Object.entries(SKISM)) { const q = list.find(([c]) => c === code); if (q) return { series, code, name: q[1], kind: q[2], color: q[3] }; }
  return null;
}
