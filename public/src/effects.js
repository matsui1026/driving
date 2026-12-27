// 12の描画技術。値は 0〜1 で、切り替え時は滑らかに変化させる。各シェーダーが FX.xxx を直接参照する。
export const EFFECTS = [
  { id: 'noise', key: '1', name: 'Procedural noise', jp: 'プロシージャルノイズ', sub: '白い紙が、雪になる', where: '雪面・轍・岩・樹氷のむら' },
  { id: 'normal', key: '2', name: 'Normal maps', jp: '法線マップ', sub: '轍に、深さが生まれる', where: '雪面・轍・車体の細かな凹凸' },
  { id: 'rough', key: '3', name: 'Roughness', jp: 'ラフネス', sub: '凍った轍だけが、光る', where: '新雪／圧雪／氷／塗装の反射差' },
  { id: 'ao', key: '4', name: 'Ambient occlusion', jp: 'アンビエントオクルージョン', sub: '車が、地面に座る', where: '車体下・雪壁の根元・岩の接地部' },
  { id: 'sky', key: '5', name: 'HDRI sky', jp: 'HDRIスカイ', sub: '夕暮れが、流れ込む', where: '空・環境光・映り込み' },
  { id: 'shadow', key: '6', name: 'Soft shadows', jp: 'ソフトシャドウ', sub: '森の影が、道を横切る', where: '木・岩・車の影' },
  { id: 'reflect', key: '7', name: 'Planar reflection', jp: '平面反射', sub: '湖が、山を映す', where: '湖の氷' },
  { id: 'sss', key: '8', name: 'Subsurface scattering', jp: 'サブサーフェス・スキャタリング', sub: '雪の縁が、光を透かす', where: '雪壁の縁・逆光の雪面' },
  { id: 'particles', key: '9', name: 'Particles', jp: 'パーティクル', sub: '速さが、雪煙になる', where: '降雪・雪煙・雪の塊' },
  { id: 'vol', key: '0', name: 'Volumetric light', jp: 'ボリュメトリックライト', sub: '木々の間から、光が差す', where: '光の筋・谷の霞' },
  { id: 'blur', key: '-', name: 'Motion blur', jp: 'モーションブラー', sub: '景色が、後ろへ溶ける', where: '背景のみ（自車は除外）' },
  { id: 'grade', key: '^', name: 'Color grade', jp: 'カラーグレーディング', sub: 'ゲームが、映画になる', where: '全画面の色調・滲み' },
];
export const FX = Object.fromEntries(EFFECTS.map((e) => [e.id, { value: 1 }]));
export const want = Object.fromEntries(EFFECTS.map((e) => [e.id, true]));
export const PRESETS = {
  low: { label: 'Low', on: ['noise', 'sky', 'shadow', 'particles', 'grade'], px: 0.8, msaa: 0, shadow: 1024, tree: 0.6, snow: 250 },
  medium: { label: 'Medium', on: ['noise', 'normal', 'rough', 'ao', 'sky', 'shadow', 'sss', 'particles', 'grade'], px: 1.25, msaa: 4, shadow: 1536, tree: 0.8, snow: 700 },
  high: { label: 'High', on: EFFECTS.map((e) => e.id), px: 1.75, msaa: 4, shadow: 2048, tree: 1, snow: 1300 },
};
export const setEffects = (ids) => { for (const e of EFFECTS) want[e.id] = ids.includes(e.id); };
export const snapEffects = () => { for (const e of EFFECTS) FX[e.id].value = want[e.id] ? 1 : 0; };
export function tickEffects(dt) { for (const e of EFFECTS) { const u = FX[e.id], t = want[e.id] ? 1 : 0; u.value = t > u.value ? Math.min(t, u.value + dt * 1.6) : Math.max(t, u.value - dt * 1.6); } }
export const countOn = () => EFFECTS.filter((e) => want[e.id]).length;
