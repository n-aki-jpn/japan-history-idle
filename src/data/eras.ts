import type { EraConfig, PlotConfig, StarterTileDef } from '../types/game';

// 1グリッドタイルのワールド寸法（隙間なく連結しつつ段差を見せるサイズ）
export const TILE_SIZE = 2.6;

/**
 * 正方形グリッド（-halfExtent..halfExtent）の重複ゼロ・完全網羅タイル一覧を生成するヘルパー。
 * 各座標は1度だけ評価されるため、重複座標や欠損マスを構造的に防げる。
 */
function buildGridTiles(
  halfExtent: number,
  resolver: (gridX: number, gridY: number) => { kind: StarterTileDef['kind']; label: string }
): StarterTileDef[] {
  const tiles: StarterTileDef[] = [];
  for (let gridY = -halfExtent; gridY <= halfExtent; gridY++) {
    for (let gridX = -halfExtent; gridX <= halfExtent; gridX++) {
      const { kind, label } = resolver(gridX, gridY);
      tiles.push({ gridX, gridY, kind, label });
    }
  }
  return tiles;
}

// ---------------------------------------------------------------------------
// 時代1：縄文・弥生時代（広々13×13ゾーニング：狩猟草原・焚き火・交換所・強化テント・伐採の森・製材＆広い土の道）
// ---------------------------------------------------------------------------
const JOMON_STARTER_TILES: StarterTileDef[] = [
  // --- row gridY = -6 ---
  { gridX: -6, gridY: -6, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -5, gridY: -6, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -4, gridY: -6, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -3, gridY: -6, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -2, gridY: -6, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -1, gridY: -6, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: 0, gridY: -6, kind: 'dirt_road', label: '北街道' },
  { gridX: 1, gridY: -6, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 2, gridY: -6, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 3, gridY: -6, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 4, gridY: -6, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 5, gridY: -6, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 6, gridY: -6, kind: 'logging_grove', label: '伐採の森' },
  // --- row gridY = -5 ---
  { gridX: -6, gridY: -5, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -5, gridY: -5, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -4, gridY: -5, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -3, gridY: -5, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -2, gridY: -5, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -1, gridY: -5, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: 0, gridY: -5, kind: 'dirt_road', label: '北街道' },
  { gridX: 1, gridY: -5, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 2, gridY: -5, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 3, gridY: -5, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 4, gridY: -5, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 5, gridY: -5, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 6, gridY: -5, kind: 'logging_grove', label: '伐採の森' },
  // --- row gridY = -4 ---
  { gridX: -6, gridY: -4, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -5, gridY: -4, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -4, gridY: -4, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -3, gridY: -4, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -2, gridY: -4, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -1, gridY: -4, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: 0, gridY: -4, kind: 'dirt_road', label: '北街道' },
  { gridX: 1, gridY: -4, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 2, gridY: -4, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 3, gridY: -4, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 4, gridY: -4, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 5, gridY: -4, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 6, gridY: -4, kind: 'logging_grove', label: '伐採の森' },
  // --- row gridY = -3 ---
  { gridX: -6, gridY: -3, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -5, gridY: -3, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -4, gridY: -3, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -3, gridY: -3, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -2, gridY: -3, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -1, gridY: -3, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: 0, gridY: -3, kind: 'dirt_road', label: '北街道' },
  { gridX: 1, gridY: -3, kind: 'plaza', label: '北東広場' },
  { gridX: 2, gridY: -3, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 3, gridY: -3, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 4, gridY: -3, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 5, gridY: -3, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 6, gridY: -3, kind: 'logging_grove', label: '伐採の森' },
  // --- row gridY = -2 ---
  { gridX: -6, gridY: -2, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -5, gridY: -2, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -4, gridY: -2, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -3, gridY: -2, kind: 'plaza', label: '北西広場' },
  { gridX: -2, gridY: -2, kind: 'sakura', label: '御神木桜' },
  { gridX: -1, gridY: -2, kind: 'plaza', label: '桜見広場' },
  { gridX: 0, gridY: -2, kind: 'dirt_road', label: '北街道' },
  { gridX: 1, gridY: -2, kind: 'plaza', label: '北東広場' },
  { gridX: 2, gridY: -2, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 3, gridY: -2, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 4, gridY: -2, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 5, gridY: -2, kind: 'logging_grove', label: '伐採の森' },
  { gridX: 6, gridY: -2, kind: 'logging_grove', label: '伐採の森' },
  // --- row gridY = -1 ---
  { gridX: -6, gridY: -1, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -5, gridY: -1, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -4, gridY: -1, kind: 'dirt_road', label: '焚き火搬入路' },
  { gridX: -3, gridY: -1, kind: 'dirt_road', label: '焚き火北路' },
  { gridX: -2, gridY: -1, kind: 'dirt_road', label: '東西大通り北' },
  { gridX: -1, gridY: -1, kind: 'dirt_road', label: '東西大通り北' },
  { gridX: 0, gridY: -1, kind: 'dirt_road', label: '中央大通り' },
  { gridX: 1, gridY: -1, kind: 'dirt_road', label: '東西大通り北' },
  { gridX: 2, gridY: -1, kind: 'dirt_road', label: '東西大通り北' },
  { gridX: 3, gridY: -1, kind: 'dirt_road', label: '東西大通り北' },
  { gridX: 4, gridY: -1, kind: 'dirt_road', label: '製材搬入路' },
  { gridX: 5, gridY: -1, kind: 'dirt_road', label: '東街道' },
  { gridX: 6, gridY: -1, kind: 'dirt_road', label: '東街道' },
  // --- row gridY = 0 ---
  { gridX: -6, gridY: 0, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -5, gridY: 0, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -4, gridY: 0, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -3, gridY: 0, kind: 'campfire_processor', label: '焚き火調理場' },
  { gridX: -2, gridY: 0, kind: 'dirt_road', label: '東西大通り南' },
  { gridX: -1, gridY: 0, kind: 'dirt_road', label: '東西大通り南' },
  { gridX: 0, gridY: 0, kind: 'trading_post', label: '交換所' },
  { gridX: 1, gridY: 0, kind: 'dirt_road', label: '東西大通り南' },
  { gridX: 2, gridY: 0, kind: 'dirt_road', label: '東西大通り南' },
  { gridX: 3, gridY: 0, kind: 'dirt_road', label: '東西大通り南' },
  { gridX: 4, gridY: 0, kind: 'sawmill_processor', label: '製材台' },
  { gridX: 5, gridY: 0, kind: 'plaza', label: '東広場' },
  { gridX: 6, gridY: 0, kind: 'plaza', label: '東外縁広場' },
  // --- row gridY = 1 ---
  { gridX: -6, gridY: 1, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -5, gridY: 1, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -4, gridY: 1, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -3, gridY: 1, kind: 'dirt_road', label: '焼き肉受取路' },
  { gridX: -2, gridY: 1, kind: 'plaza', label: '西広場' },
  { gridX: -1, gridY: 1, kind: 'plaza', label: '中央西広場' },
  { gridX: 0, gridY: 1, kind: 'dirt_road', label: '中央南通り' },
  { gridX: 1, gridY: 1, kind: 'plaza', label: '中央東広場' },
  { gridX: 2, gridY: 1, kind: 'plaza', label: '東広場' },
  { gridX: 3, gridY: 1, kind: 'plaza', label: '製材前広場' },
  { gridX: 4, gridY: 1, kind: 'sawmill_processor', label: '木材ストック場' },
  { gridX: 5, gridY: 1, kind: 'plaza', label: '東広場' },
  { gridX: 6, gridY: 1, kind: 'plaza', label: '東外縁広場' },
  // --- row gridY = 2 ---
  { gridX: -6, gridY: 2, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -5, gridY: 2, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -4, gridY: 2, kind: 'hunting_ground', label: '狩猟草原' },
  { gridX: -3, gridY: 2, kind: 'plaza', label: '南西広場' },
  { gridX: -2, gridY: 2, kind: 'plaza', label: '南西広場' },
  { gridX: -1, gridY: 2, kind: 'plaza', label: '南広場' },
  { gridX: 0, gridY: 2, kind: 'currency_pad', label: '通貨置き場' },
  { gridX: 1, gridY: 2, kind: 'dirt_road', label: '強化テント連絡路' },
  { gridX: 2, gridY: 2, kind: 'dirt_road', label: '強化テント連絡路' },
  { gridX: 3, gridY: 2, kind: 'plaza', label: '南東広場' },
  { gridX: 4, gridY: 2, kind: 'plaza', label: '南東広場' },
  { gridX: 5, gridY: 2, kind: 'plaza', label: '南東広場' },
  { gridX: 6, gridY: 2, kind: 'plaza', label: '南東外縁広場' },
  // --- row gridY = 3 ---
  { gridX: -6, gridY: 3, kind: 'grove', label: '西の木陰' },
  { gridX: -5, gridY: 3, kind: 'grove', label: '西の木陰' },
  { gridX: -4, gridY: 3, kind: 'plaza', label: '南西広場' },
  { gridX: -3, gridY: 3, kind: 'plaza', label: '南西広場' },
  { gridX: -2, gridY: 3, kind: 'plaza', label: '南西広場' },
  { gridX: -1, gridY: 3, kind: 'plaza', label: '南広場' },
  { gridX: 0, gridY: 3, kind: 'dirt_road', label: '南街道' },
  { gridX: 1, gridY: 3, kind: 'plaza', label: '南東広場' },
  { gridX: 2, gridY: 3, kind: 'upgrade_tent', label: '強化テント' },
  { gridX: 3, gridY: 3, kind: 'dirt_road', label: '交易港連絡路' },
  { gridX: 4, gridY: 3, kind: 'dirt_road', label: '交易港連絡路' },
  { gridX: 5, gridY: 3, kind: 'dirt_road', label: '交易港連絡路' },
  { gridX: 6, gridY: 3, kind: 'dirt_road', label: '交易港連絡路' },
  // --- row gridY = 4 ---
  { gridX: -6, gridY: 4, kind: 'dirt_road', label: '南西倉庫路' },
  { gridX: -5, gridY: 4, kind: 'dirt_road', label: '南西倉庫路' },
  { gridX: -4, gridY: 4, kind: 'dirt_road', label: '南西倉庫路' },
  { gridX: -3, gridY: 4, kind: 'dirt_road', label: '南西倉庫路' },
  { gridX: -2, gridY: 4, kind: 'dirt_road', label: '南西倉庫路' },
  { gridX: -1, gridY: 4, kind: 'dirt_road', label: '南西倉庫路' },
  { gridX: 0, gridY: 4, kind: 'dirt_road', label: '南街道' },
  { gridX: 1, gridY: 4, kind: 'plaza', label: '南広場' },
  { gridX: 2, gridY: 4, kind: 'plaza', label: '強化テント南広場' },
  { gridX: 3, gridY: 4, kind: 'plaza', label: '南東広場' },
  { gridX: 4, gridY: 4, kind: 'plaza', label: '南東広場' },
  { gridX: 5, gridY: 4, kind: 'grove', label: '南東の木陰' },
  { gridX: 6, gridY: 4, kind: 'grove', label: '南東の木陰' },
  // --- row gridY = 5 ---
  { gridX: -6, gridY: 5, kind: 'grove', label: '南西の緑地' },
  { gridX: -5, gridY: 5, kind: 'grove', label: '南西の緑地' },
  { gridX: -4, gridY: 5, kind: 'plaza', label: '南西広場' },
  { gridX: -3, gridY: 5, kind: 'plaza', label: '南西広場' },
  { gridX: -2, gridY: 5, kind: 'plaza', label: '南広場' },
  { gridX: -1, gridY: 5, kind: 'plaza', label: '南広場' },
  { gridX: 0, gridY: 5, kind: 'dirt_road', label: '南街道' },
  { gridX: 1, gridY: 5, kind: 'plaza', label: '南広場' },
  { gridX: 2, gridY: 5, kind: 'plaza', label: '南東広場' },
  { gridX: 3, gridY: 5, kind: 'plaza', label: '南東広場' },
  { gridX: 4, gridY: 5, kind: 'grove', label: '南東の緑地' },
  { gridX: 5, gridY: 5, kind: 'grove', label: '南東の緑地' },
  { gridX: 6, gridY: 5, kind: 'grove', label: '南東端の緑地' },
  // --- row gridY = 6 ---
  { gridX: -6, gridY: 6, kind: 'grove', label: '南西端の緑地' },
  { gridX: -5, gridY: 6, kind: 'grove', label: '南西端の緑地' },
  { gridX: -4, gridY: 6, kind: 'grove', label: '南端の木陰' },
  { gridX: -3, gridY: 6, kind: 'grove', label: '南端の木陰' },
  { gridX: -2, gridY: 6, kind: 'grove', label: '滝辺の木陰' },
  { gridX: -1, gridY: 6, kind: 'waterfall', label: '渓流の滝' },
  { gridX: 0, gridY: 6, kind: 'dirt_road', label: '南街道' },
  { gridX: 1, gridY: 6, kind: 'grove', label: '南端の木陰' },
  { gridX: 2, gridY: 6, kind: 'grove', label: '南端の木陰' },
  { gridX: 3, gridY: 6, kind: 'grove', label: '南東の木陰' },
  { gridX: 4, gridY: 6, kind: 'grove', label: '南東の木陰' },
  { gridX: 5, gridY: 6, kind: 'grove', label: '南東端の緑地' },
  { gridX: 6, gridY: 6, kind: 'grove', label: '南東端の緑地' },
];

const JOMON_PLOTS: PlotConfig[] = [
  {
    id: 'jomon_plot_hunter_hut', gridX: -7, gridY: 0, unlockCost: 8,
    cost: { currency: 8, materials: [{ itemId: 'lumber', amount: 3 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '狩人バイト小屋', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'hunter', initialWorkers: 1,
    triviaToast: '縄文人は弓矢や黒曜石の矢じりでイノシシやシカを狩り、獲物を焚き火で調理して分け合いました！',
  },
  {
    id: 'jomon_plot_lumberjack_hut', gridX: 7, gridY: -1, unlockCost: 10,
    cost: { currency: 10, materials: [{ itemId: 'lumber', amount: 3 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '木こりバイト小屋', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'lumberjack', initialWorkers: 1,
    triviaToast: '磨製石斧（ませいせきふ）の登場で太い木を伐採できるようになり、住居や倉庫づくりが大きく進みました！',
  },
  {
    id: 'jomon_plot_vendor_hut', gridX: 0, gridY: 7, unlockCost: 12,
    cost: { currency: 12, materials: [{ itemId: 'lumber', amount: 4 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '販売員の小屋', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'vendor', initialWorkers: 1,
    triviaToast: '集落の交換所では焼き肉や木製品と食べ物・お米を物々交換し、交易の輪が広がっていきました！',
  },
  {
    id: 'jomon_plot_extra_hunting', gridX: -7, gridY: -4, unlockCost: 18,
    cost: { currency: 18, materials: [{ itemId: 'lumber', amount: 5 }] },
    prerequisitePlotIds: ['jomon_plot_hunter_hut'],
    type: 'generator', jomonSubKind: 'boar_ground', name: '奥山のイノシシ猟場', maxLevel: 5, baseIncomePerSec: 3,
    triviaToast: '落とし穴（陥穽）や猟犬の知恵を活かした共同狩猟で、奥山のイノシシを安定して確保できました！',
  },
  {
    id: 'jomon_plot_extra_forest', gridX: 7, gridY: -5, unlockCost: 20,
    cost: { currency: 20, materials: [{ itemId: 'lumber', amount: 5 }] },
    prerequisitePlotIds: ['jomon_plot_lumberjack_hut'],
    type: 'generator', jomonSubKind: 'cedar_forest', name: '巨木杉の伐採林', maxLevel: 5, baseIncomePerSec: 3,
    triviaToast: '三内丸山遺跡のように巨木を計画的に育てて柱材に加工し、大型建築や丸木舟に活かしました！',
  },
  {
    id: 'jomon_plot_east_storehouse', gridX: -7, gridY: 4, unlockCost: 28,
    cost: { currency: 28, materials: [{ itemId: 'lumber', amount: 6 }] },
    prerequisitePlotIds: ['jomon_plot_hunter_hut'],
    type: 'landmark', name: '大型高床倉庫', maxLevel: 5, baseIncomePerSec: 5,
    triviaToast: '高床倉庫は風通しを良くして湿気を防ぎ、「ねずみ返し」で大切な食料や穀物を守りました！',
  },
  {
    id: 'jomon_plot_se_harbor', gridX: 7, gridY: 3, unlockCost: 36,
    cost: { currency: 36, materials: [{ itemId: 'lumber', amount: 8 }] },
    prerequisitePlotIds: ['jomon_plot_vendor_hut'],
    type: 'transport', name: '丸木舟の交易港', maxLevel: 4, baseIncomePerSec: 8,
    transportKind: 'canoe',
    triviaToast: '1本の巨木をくり抜いた丸木舟で、黒曜石やヒスイ・食料が海や川を越えて遠いクニとも交易されました！',
  },
  {
    id: 'jomon_plot_himiko_altar', gridX: 0, gridY: -7, unlockCost: 48,
    cost: { currency: 48, materials: [{ itemId: 'lumber', amount: 10 }] },
    prerequisitePlotIds: ['jomon_plot_lumberjack_hut', 'jomon_plot_hunter_hut'],
    type: 'manager', name: '卑弥呼の祈祷祭壇', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '卑弥呼', roleLabel: '狩猟・再生＆加工バフ', buffKind: 'harvest_and_growth', multiplier: 2.0,
      robeColor: 0xf4f0e6, accentColor: 0xe0b040, figureStyle: 'miko',
    },
    triviaToast: '邪馬台国の女王・卑弥呼が数々のクニをまとめ、祈りと秩序で狩猟・加工・交易の恵みをもたらしました！',
  },
];

export const JOMON_ERA_CONFIG: EraConfig = {
  id: 'jomon', index: 0, name: '縄文・弥生時代', shortName: '縄文・弥生',
  currencyName: 'お米', currencyUnit: '俵', currencyIcon: '🌾',
  resourceName: '生肉・木材', resourceIcon: '🥩', themeColor: '#6ab04c',
  cameraBaseZoom: 0.96, gridRadius: 8, worldScale: 1.0, mapHalfExtentTiles: 6, assetSetId: 'era_jomon_yayoi',
  plots: JOMON_PLOTS,
  wallEvent: {
    triggerProgressRatio: 0.7, warningTitle: '関所渋滞が発生！', visualBottleneckId: 'jomon_sekisho_jam',
    causeText: 'お米が増えすぎて重く、クニごとの関所で物々交換が詰まってしまった！',
    decisionTitle: '楽市楽座＆天下統一！', requiredTaps: 5,
    resultSummaryText: '関所を撤廃し軽い貨幣（小判）と自由市場を整えたことで、戦国・江戸の商業経済が花開いた！',
  },
  skyColor: 0x24b4f2, oceanColor: 0x1caef0, groundColor: 0x76d148, paddySurfaceColor: 0x7ad64e,
  roadColor: 0xe6c88e, cliffSoilColor: 0x9c6137,
  currencyShape: 'rice_bale', currencyColor: 0xeec45e, cargoColor: 0xf3c64f, ambientFxColor: 0xffb7d5,
  deliveryHubLabel: '🍖 交換所', starterTiles: JOMON_STARTER_TILES,
  starterBales: 6, starterCropValue: 1, costScale: 1,
};

// ---------------------------------------------------------------------------
// 時代2：戦国・江戸時代（15×15城下町ゾーニング：釣り桟橋・鉄鉱山・採石場・鍛冶屋・瓦窯・寿司屋台・北前船港）
// ---------------------------------------------------------------------------
const EDO_STARTER_TILES: StarterTileDef[] = buildGridTiles(7, (gx, gy) => {
  // 1. 主要ランドマーク・加工施設・ハブ（最優先配置）
  if (gx === 0 && gy === 0) return { kind: 'edo_sushi', label: '寿司屋台' };
  if (gx === 0 && gy === 2) return { kind: 'currency_pad', label: '小判タワー' };
  if (gx === 3 && gy === 4) return { kind: 'upgrade_tent', label: '強化道場' };
  if (gx === -2 && gy === -3) return { kind: 'sakura', label: '松＆石灯籠' };
  if (gx === -1 && gy === -3) return { kind: 'plaza', label: 'VIP待機場所' };
  if (gx === -3 && gy === 6) return { kind: 'edo_pier', label: '北前船積み込み港' };
  if (gx === -4 && gy === 0) return { kind: 'edo_forge', label: '鍛冶屋' };
  if (gx === 5 && (gy === 0 || gy === 1)) return { kind: 'edo_kiln', label: '瓦窯' };
  if ((gx === 0 || gx === -1) && gy === 7) return { kind: 'waterfall', label: '城下堀' };

  // 2. 採取エリア（釣り桟橋・鉄鉱山＆炭焼き場・採石場）
  if (gx >= -7 && gx <= -5 && gy >= 2 && gy <= 5) {
    return { kind: 'edo_pier', label: '釣り桟橋' };
  }
  if (gx >= -7 && gx <= -2 && gy >= -7 && gy <= -3) {
    return { kind: 'edo_mine', label: '鉄鉱山＆炭焼き場' };
  }
  if (gx >= 3 && gx <= 7 && gy >= -7 && gy <= -3) {
    return { kind: 'edo_quarry', label: '採石場' };
  }

  // 3. 各ゾーンを広く結ぶ2マス幅の石畳街道（edo_road）
  if ((gx === 0 || gx === 1) && gy >= -7 && gy <= 6) {
    return { kind: 'edo_road', label: '中央大通り' };
  }
  if (gx === 1 && gy === 7) {
    return { kind: 'edo_road', label: '南城下門通り' };
  }
  if ((gy === -1 || gy === 0) && gx >= -7 && gx <= 7) {
    return { kind: 'edo_road', label: '東西大通り' };
  }
  if ((gx === -4 || gx === -3) && gy >= 1 && gy <= 6) {
    return { kind: 'edo_road', label: '鍛冶・北前船街道' };
  }
  if ((gx === 4 || gx === 5) && gy >= -2 && gy <= 3) {
    return { kind: 'edo_road', label: '採石・瓦窯通り' };
  }
  if ((gy === 3 || gy === 4) && gx >= -4 && gx <= 7) {
    return { kind: 'edo_road', label: '南城下大通り' };
  }

  // 4. 外周の竹林（grove）
  if (gy >= 6 && (gx <= -5 || gx >= 2)) {
    return { kind: 'grove', label: '城下竹林' };
  }
  if (gx <= -6 && gy === 1) {
    return { kind: 'grove', label: '西の竹林' };
  }
  if (gx >= 6 && gy >= 5) {
    return { kind: 'grove', label: '南東の竹林' };
  }

  // 5. 中央・各区画を結ぶ開放的な城下広場
  return { kind: 'plaza', label: '城下広場' };
});

const EDO_PLOTS: PlotConfig[] = [
  {
    id: 'edo_plot_fisher_hut', gridX: -8, gridY: 3, unlockCost: 14,
    cost: { currency: 14, materials: [{ itemId: 'roof_tile', amount: 3 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '漁師の番屋', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'edo_fisher', initialWorkers: 1,
    triviaToast: '江戸前の海は豊かな漁場。獲れたての鮮魚が屋台に運ばれ、握り寿司の文化を生みました！',
  },
  {
    id: 'edo_plot_quarry_hut', gridX: 8, gridY: -2, unlockCost: 16,
    cost: { currency: 16, materials: [{ itemId: 'roof_tile', amount: 3 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '石工・瓦職人の小屋', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'edo_mason', initialWorkers: 1,
    triviaToast: '火事の多かった江戸では、瓦ぶき屋根と土蔵づくりが城下町を守る大切な技術でした！',
  },
  {
    id: 'edo_plot_hikyaku', gridX: 0, gridY: 8, unlockCost: 22,
    cost: { currency: 22, materials: [{ itemId: 'roof_tile', amount: 4 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '飛脚リレー詰所', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'hikyaku', initialWorkers: 2,
    triviaToast: '飛脚は江戸と大坂を数日で結ぶ、リレー方式の高速配達サービスでした！',
  },
  {
    id: 'edo_plot_smith_hut', gridX: -8, gridY: -2, unlockCost: 32,
    cost: { currency: 32, materials: [{ itemId: 'roof_tile', amount: 5 }] },
    prerequisitePlotIds: ['edo_plot_fisher_hut'],
    type: 'worker_hut', name: '鍛冶職人の長屋', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'edo_miner', initialWorkers: 1,
    triviaToast: 'たたら製鉄で鉄と木炭を鍛え上げ、優れた日本刀や農具が全国へ行き渡りました！',
  },
  {
    id: 'edo_plot_waterwheel', gridX: 8, gridY: 3, unlockCost: 46,
    cost: { currency: 46, materials: [{ itemId: 'roof_tile', amount: 6 }] },
    prerequisitePlotIds: ['edo_plot_quarry_hut'],
    type: 'automation_machine', name: '水車＆からくり工房', maxLevel: 5, baseIncomePerSec: 16,
    machineKind: 'waterwheel_karakuri',
    triviaToast: '水車は川の流れで歯車を回し、からくりの工房で人手なしに部品を加工しました！',
  },
  {
    id: 'edo_plot_nobunaga', gridX: -4, gridY: -8, unlockCost: 68,
    cost: { currency: 68, materials: [{ itemId: 'roof_tile', amount: 7 }] },
    prerequisitePlotIds: ['edo_plot_smith_hut'],
    type: 'manager', name: '織田信長の本陣', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '織田信長', roleLabel: '市場上限突破', buffKind: 'delivery_value', multiplier: 1.8,
      robeColor: 0x7a1f24, accentColor: 0x1c1c22, figureStyle: 'samurai',
    },
    triviaToast: '織田信長は関所を撤廃し楽市楽座を進めて、商人が自由に動ける世をめざしました！',
  },
  {
    id: 'edo_plot_gennai', gridX: 4, gridY: -8, unlockCost: 90,
    cost: { currency: 90, materials: [{ itemId: 'roof_tile', amount: 8 }] },
    prerequisitePlotIds: ['edo_plot_quarry_hut'],
    type: 'manager', name: '平賀源内の発明所', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '平賀源内', roleLabel: 'からくり効率ブースト', buffKind: 'automation_speed', multiplier: 2.0,
      robeColor: 0x3f7f6a, accentColor: 0xd9a441, figureStyle: 'inventor',
    },
    triviaToast: '平賀源内はエレキテルや寒暖計を作った江戸の発明家。からくりの知恵を高めました！',
  },
  {
    id: 'edo_plot_port', gridX: -4, gridY: 8, unlockCost: 120,
    cost: { currency: 120, materials: [{ itemId: 'roof_tile', amount: 9 }] },
    prerequisitePlotIds: ['edo_plot_hikyaku'],
    type: 'transport', name: '北前船の大交易港', maxLevel: 4, baseIncomePerSec: 26,
    transportKind: 'kitamaebune',
    triviaToast: '北前船は日本海と大坂を結び、名産品や日本刀を運んで大きな利益を生む商船でした！',
  },
  {
    id: 'edo_plot_tenshu', gridX: 5, gridY: 8, unlockCost: 180,
    cost: { currency: 180, materials: [{ itemId: 'roof_tile', amount: 12 }] },
    prerequisitePlotIds: ['edo_plot_waterwheel', 'edo_plot_port'],
    type: 'landmark', name: '黄金鯱の天守閣', maxLevel: 5, baseIncomePerSec: 34,
    triviaToast: '天守閣は城下町の象徴。金の鯱は権力と火除けの願いを込めた飾りでした！',
  },
];

export const EDO_ERA_CONFIG: EraConfig = {
  id: 'edo', index: 1, name: '戦国・江戸時代', shortName: '戦国・江戸',
  currencyName: '小判', currencyUnit: '両', currencyIcon: '🪙',
  resourceName: '鮮魚・鉄鉱石・原石', resourceIcon: '🐟', themeColor: '#d4a21c',
  cameraBaseZoom: 0.90, gridRadius: 9, worldScale: 1.25, mapHalfExtentTiles: 7, assetSetId: 'era_edo',
  plots: EDO_PLOTS,
  wallEvent: {
    triggerProgressRatio: 0.7, warningTitle: '黒船来航！', visualBottleneckId: 'edo_black_ship',
    causeText: '鎖国と人力・水力中心の生産では、西洋の蒸気動力に太刀打ちできない！',
    decisionTitle: '黒船来航＆文明開化！', requiredTaps: 5,
    resultSummaryText: '開国と殖産興業で、蒸気動力による近代化が始まった！',
  },
  skyColor: 0x28b6f0, oceanColor: 0x1da8e8, groundColor: 0x72c84c, paddySurfaceColor: 0xd9cbb0,
  roadColor: 0xd8d0be, cliffSoilColor: 0x8d633d,
  currencyShape: 'koban', currencyColor: 0xf2c230, cargoColor: 0x2e4a8a, ambientFxColor: 0xffc8dc,
  deliveryHubLabel: '🍣 寿司屋台', starterTiles: EDO_STARTER_TILES,
  starterBales: 12, starterCropValue: 4, costScale: 3,
};

// ---------------------------------------------------------------------------
// 時代3：明治・大正時代（17×17近代工業都市：桑畑・炭鉱・鉄鉱山・赤レンガ製糸場・溶鉱炉・中央取引所・SL駅）
// ---------------------------------------------------------------------------
const MEIJI_STARTER_TILES: StarterTileDef[] = buildGridTiles(8, (gx, gy) => {
  // 1. 主要ランドマーク・工場・取引所
  if (gx === 0 && gy === 0) return { kind: 'meiji_bank', label: '中央取引所' };
  if (gx === 0 && gy === 2) return { kind: 'currency_pad', label: '札束タワー' };
  if (gx === 3 && gy === 5) return { kind: 'upgrade_tent', label: '技師アカデミー' };
  if (gx === -3 && gy === -3) return { kind: 'sakura', label: '時計塔' };
  if (gx === -2 && gy === -3) return { kind: 'plaza', label: 'VIP待機場所' };
  if (gx === -5 && gy === 0) return { kind: 'meiji_mill', label: '赤レンガ製糸場' };
  if (gx === 5 && (gy === 0 || gy === 1)) return { kind: 'meiji_furnace', label: '溶鉱炉・レンガ窯' };
  if (gx === -4 && gy === 7) return { kind: 'meiji_station', label: 'SL駅ホーム' };
  if ((gx === 0 || gx === -1) && gy === 8) return { kind: 'waterfall', label: '運河' };

  // 2. 採取エリア（桑畑・炭鉱・鉄鉱山）
  if (gx >= -8 && gx <= -3 && gy >= -8 && gy <= -3) {
    return { kind: 'meiji_mulberry', label: '桑畑' };
  }
  if (gx >= -2 && gx <= 2 && gy >= -8 && gy <= -5) {
    return { kind: 'meiji_coal', label: '炭鉱' };
  }
  if (gx >= 4 && gx <= 8 && gy >= -8 && gy <= -3) {
    return { kind: 'meiji_iron', label: '鉄鉱山' };
  }

  // 3. 広いレンガ・石畳大通り（meiji_road）
  if ((gx === 0 || gx === 1) && gy >= -4 && gy <= 7) {
    return { kind: 'meiji_road', label: '中央煉瓦通り' };
  }
  if (gx === 1 && gy === 8) {
    return { kind: 'meiji_road', label: '南駅連絡路' };
  }
  if (gx === 3 && gy >= -8 && gy <= -2) {
    return { kind: 'meiji_road', label: '鉱山搬出路' };
  }
  if ((gy === -1 || gy === 0) && gx >= -8 && gx <= 8) {
    return { kind: 'meiji_road', label: '東西工業大通り' };
  }
  if ((gx === -5 || gx === -4) && gy >= 1 && gy <= 7) {
    return { kind: 'meiji_road', label: '製糸・SL駅通り' };
  }
  if ((gx === 5 || gx === 6) && gy >= -2 && gy <= 4) {
    return { kind: 'meiji_road', label: '溶鉱炉連絡路' };
  }
  if ((gy === 4 || gy === 5) && gx >= -8 && gx <= 8) {
    return { kind: 'meiji_road', label: '南大通り' };
  }

  // 4. 外周の緑地（grove）
  if (gy >= 7 && (gx <= -6 || gx >= 3)) {
    return { kind: 'grove', label: '街路樹公園' };
  }
  if (gx <= -7 && gy >= 1 && gy <= 3) {
    return { kind: 'grove', label: '西の植え込み' };
  }
  if (gx >= 7 && gy >= 1 && gy <= 3) {
    return { kind: 'grove', label: '東の植え込み' };
  }

  // 5. 煉瓦広場
  return { kind: 'plaza', label: '煉瓦広場' };
});

const MEIJI_PLOTS: PlotConfig[] = [
  {
    id: 'meiji_plot_silk_workers', gridX: -9, gridY: -1, unlockCost: 36,
    cost: { currency: 36, materials: [{ itemId: 'brick_steel', amount: 3 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '製糸工女の宿舎', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'meiji_harvester', initialWorkers: 1,
    triviaToast: '富岡製糸場には全国から工女が集まり、近代的な製糸技術が日本中へ広まりました！',
  },
  {
    id: 'meiji_plot_furnace_crew', gridX: 9, gridY: -1, unlockCost: 42,
    cost: { currency: 42, materials: [{ itemId: 'brick_steel', amount: 3 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '製鉄・レンガ工員宿舎', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'meiji_miner', initialWorkers: 1,
    triviaToast: '石炭と鉄鉱石を高炉で溶かし、近代建築を支える赤レンガと鋼鉄が量産されました！',
  },
  {
    id: 'meiji_plot_dorm', gridX: 0, gridY: 9, unlockCost: 60,
    cost: { currency: 60, materials: [{ itemId: 'brick_steel', amount: 4 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '技師・鉄道員宿舎', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'engineer', initialWorkers: 2,
    triviaToast: '全国から集まった技師・鉄道員のための宿舎が整備され、近代物流網が整いました！',
  },
  {
    id: 'meiji_plot_sl', gridX: -5, gridY: 9, unlockCost: 95,
    cost: { currency: 95, materials: [{ itemId: 'brick_steel', amount: 5 }] },
    prerequisitePlotIds: ['meiji_plot_dorm'],
    type: 'transport', name: '蒸気機関車（SL）駅舎', maxLevel: 5, baseIncomePerSec: 75,
    transportKind: 'steam_locomotive',
    triviaToast: '1872年に新橋〜横浜間で日本初の鉄道が開業。蒸気機関車が物流を一変させました！',
  },
  {
    id: 'meiji_plot_spinning', gridX: -9, gridY: 4, unlockCost: 135,
    cost: { currency: 135, materials: [{ itemId: 'brick_steel', amount: 6 }] },
    prerequisitePlotIds: ['meiji_plot_silk_workers'],
    type: 'automation_machine', name: '近代紡績レンガ工場', maxLevel: 5, baseIncomePerSec: 45,
    machineKind: 'silk_mill',
    triviaToast: '紡績工場の機械化で生糸・綿糸の国産化が進み、日本は世界有数の輸出国になりました！',
  },
  {
    id: 'meiji_plot_shibusawa', gridX: -5, gridY: -9, unlockCost: 190,
    cost: { currency: 190, materials: [{ itemId: 'brick_steel', amount: 7 }] },
    prerequisitePlotIds: ['meiji_plot_silk_workers'],
    type: 'manager', name: '第一国立銀行', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '渋沢栄一', roleLabel: '全施設収益の乗算', buffKind: 'all_income', multiplier: 2.0,
      robeColor: 0x2b3550, accentColor: 0xc9a227, figureStyle: 'tophat',
    },
    triviaToast: '渋沢栄一は第一国立銀行や数百の企業をつくり、「日本資本主義の父」と呼ばれます！',
  },
  {
    id: 'meiji_plot_toyoda', gridX: 5, gridY: -9, unlockCost: 260,
    cost: { currency: 260, materials: [{ itemId: 'brick_steel', amount: 8 }] },
    prerequisitePlotIds: ['meiji_plot_furnace_crew'],
    type: 'manager', name: '豊田佐吉の自動織機館', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '豊田佐吉', roleLabel: '工場の停止を自動防止', buffKind: 'automation_speed', multiplier: 2.0,
      robeColor: 0x4a5a3a, accentColor: 0xe8e0c8, figureStyle: 'loom',
    },
    triviaToast: '豊田佐吉は糸が切れると自動で止まる自動織機を発明。トヨタ自動車の源流です！',
  },
  {
    id: 'meiji_plot_iron', gridX: 9, gridY: 4, unlockCost: 360,
    cost: { currency: 360, materials: [{ itemId: 'brick_steel', amount: 10 }] },
    prerequisitePlotIds: ['meiji_plot_furnace_crew'],
    type: 'automation_machine', name: '官営八幡製鉄高炉', maxLevel: 5, baseIncomePerSec: 95,
    machineKind: 'silk_mill',
    triviaToast: '官営八幡製鉄所（1901年）が操業し、鉄鋼の国産化で重工業が飛躍しました！',
  },
  {
    id: 'meiji_plot_exchange', gridX: 5, gridY: 9, unlockCost: 520,
    cost: { currency: 520, materials: [{ itemId: 'brick_steel', amount: 12 }] },
    prerequisitePlotIds: ['meiji_plot_sl', 'meiji_plot_iron'],
    type: 'landmark', name: '赤レンガ中央取引所', maxLevel: 5, baseIncomePerSec: 125,
    triviaToast: '東京株式取引所の設立で株式会社が広まり、大きな資金が集まるようになりました！',
  },
];

export const MEIJI_ERA_CONFIG: EraConfig = {
  id: 'meiji', index: 2, name: '明治・大正時代', shortName: '明治・大正',
  currencyName: '円', currencyUnit: '円', currencyIcon: '💴',
  resourceName: '繭・石炭・鉄鉱石', resourceIcon: '🐛', themeColor: '#c0392b',
  cameraBaseZoom: 0.86, gridRadius: 10, worldScale: 1.50, mapHalfExtentTiles: 8, assetSetId: 'era_meiji',
  plots: MEIJI_PLOTS,
  wallEvent: {
    triggerProgressRatio: 0.7, warningTitle: '黒煙と過労！', visualBottleneckId: 'meiji_smog_overwork',
    causeText: '手作業の検品と石炭では、もう生産が追いつかない！',
    decisionTitle: '高度経済成長＆DX革命！', requiredTaps: 5,
    resultSummaryText: '電気・電子制御・ロボットによる完全自動化の時代へ進んだ！',
  },
  skyColor: 0x2ebaf2, oceanColor: 0x20aceb, groundColor: 0xcbb898, paddySurfaceColor: 0xc26e52,
  roadColor: 0xd9c5a2, cliffSoilColor: 0x8f5b3f,
  currencyShape: 'yen_bundle', currencyColor: 0x58c26d, cargoColor: 0xf2ead3, ambientFxColor: 0xffd36a,
  deliveryHubLabel: '🏛️ 中央取引所', starterTiles: MEIJI_STARTER_TILES,
  starterBales: 30, starterCropValue: 12, costScale: 10,
};

// ---------------------------------------------------------------------------
// 時代4：昭和・令和・未来（19×19スマート未来都市：レアメタル・発電ユニット・半導体・ロボ組立・ハイテク加工機・自販機・新幹線）
// ---------------------------------------------------------------------------
const REIWA_STARTER_TILES: StarterTileDef[] = buildGridTiles(9, (gx, gy) => {
  // 1. 主要ランドマーク・ハイテク工場・自販機ハブ
  if (gx === 0 && gy === 0) return { kind: 'reiwa_vending', label: '自動販売機ストリート' };
  if (gx === 0 && gy === 2) return { kind: 'currency_pad', label: 'サイバー通貨タワー' };
  if (gx === 4 && gy === 5) return { kind: 'upgrade_tent', label: 'テックラボ' };
  if (gx === -3 && gy === -3) return { kind: 'sakura', label: 'ホログラム桜' };
  if (gx === -2 && gy === -3) return { kind: 'plaza', label: 'VIP待機場所' };
  if (gx === -6 && gy === -1) return { kind: 'reiwa_semicon', label: '半導体工場' };
  if (gx === -5 && gy === 4) return { kind: 'reiwa_robot', label: 'ロボット組立ライン' };
  if (gx === 6 && (gy === 0 || gy === 1)) return { kind: 'reiwa_fab', label: 'ハイテク加工機' };
  if (gx === -4 && gy === 8) return { kind: 'reiwa_station', label: '高架新幹線ターミナル' };
  if ((gx === 0 || gx === -1) && gy === 9) return { kind: 'waterfall', label: 'LED運河' };

  // 2. 採取エリア（レアメタル鉱床・クリーン発電ユニット群）
  if (gx >= -9 && gx <= -3 && gy >= -9 && gy <= -4) {
    return { kind: 'reiwa_metal', label: 'レアメタル鉱床' };
  }
  if (gx >= 3 && gx <= 9 && gy >= -9 && gy <= -4) {
    return { kind: 'reiwa_energy', label: '発電ユニット群' };
  }

  // 3. 広いLEDスマート大通り（reiwa_road）
  if ((gx === 0 || gx === 1) && gy >= -9 && gy <= 8) {
    return { kind: 'reiwa_road', label: '中央スマート大通り' };
  }
  if (gx === 1 && gy === 9) {
    return { kind: 'reiwa_road', label: '南スマートゲート' };
  }
  if ((gy === -1 || gy === 0) && gx >= -9 && gx <= 9) {
    return { kind: 'reiwa_road', label: '東西サイバー大通り' };
  }
  if ((gx === -6 || gx === -5) && gy >= -3 && gy <= 8) {
    return { kind: 'reiwa_road', label: '半導体・ロボ搬送路' };
  }
  if ((gx === 6 || gx === 7) && gy >= -3 && gy <= 5) {
    return { kind: 'reiwa_road', label: 'ハイテク加工連絡路' };
  }
  if ((gy === 4 || gy === 5) && gx >= -9 && gx <= 9) {
    return { kind: 'reiwa_road', label: '南テクノ大通り' };
  }

  // 4. 外周の未来ポッド緑地（grove）
  if (gy >= 8 && (gx <= -7 || gx >= 3)) {
    return { kind: 'grove', label: '未来ポッド公園' };
  }
  if (gx <= -8 && gy >= 1 && gy <= 3) {
    return { kind: 'grove', label: '西の未来ポッド' };
  }
  if (gx >= 8 && gy >= 1 && gy <= 3) {
    return { kind: 'grove', label: '東の未来ポッド' };
  }

  // 5. スマートプラザ
  return { kind: 'plaza', label: 'スマートプラザ' };
});

const REIWA_PLOTS: PlotConfig[] = [
  {
    id: 'reiwa_plot_drone', gridX: -10, gridY: 0, unlockCost: 85,
    cost: { currency: 85, materials: [{ itemId: 'precision_unit', amount: 3 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '自律配達ドローン基地', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'drone', initialWorkers: 3,
    triviaToast: '配達ドローンが空を飛び、人の手を借りずに製品をハブへ直接届けます！',
  },
  {
    id: 'reiwa_plot_tech_bots', gridX: 10, gridY: -1, unlockCost: 110,
    cost: { currency: 110, materials: [{ itemId: 'precision_unit', amount: 3 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '自律資材ロボ基地', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'reiwa_fabricator', initialWorkers: 1,
    triviaToast: '自律ロボットがレアメタルとエネルギーを加工機へ運び、精密ユニットを量産します！',
  },
  {
    id: 'reiwa_plot_chip_bots', gridX: -10, gridY: -5, unlockCost: 145,
    cost: { currency: 145, materials: [{ itemId: 'precision_unit', amount: 4 }] },
    prerequisitePlotIds: [],
    type: 'worker_hut', name: '半導体搬送ロボ基地', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'reiwa_harvester', initialWorkers: 1,
    triviaToast: 'クリーンルーム内で搬送ロボが休まず動き、最先端AIチップの供給を支えます！',
  },
  {
    id: 'reiwa_plot_vending', gridX: 0, gridY: 10, unlockCost: 195,
    cost: { currency: 195, materials: [{ itemId: 'precision_unit', amount: 5 }] },
    prerequisitePlotIds: ['reiwa_plot_drone'],
    type: 'automation_machine', name: '自動販売機ストリート拡張', maxLevel: 5, baseIncomePerSec: 120,
    machineKind: 'vending_street',
    triviaToast: '日本の自動販売機は世界有数の普及率。24時間無人でチャリンと稼ぎます！',
  },
  {
    id: 'reiwa_plot_conveyor', gridX: -10, gridY: 5, unlockCost: 260,
    cost: { currency: 260, materials: [{ itemId: 'precision_unit', amount: 6 }] },
    prerequisitePlotIds: ['reiwa_plot_drone'],
    type: 'automation_machine', name: 'ベルトコンベア＆ロボ工場', maxLevel: 5, baseIncomePerSec: 170,
    machineKind: 'conveyor_robot',
    triviaToast: 'ロボットアームとベルトコンベアの無人工場が、昼夜を問わず製品を作り続けます！',
  },
  {
    id: 'reiwa_plot_shinkansen', gridX: -5, gridY: 10, unlockCost: 340,
    cost: { currency: 340, materials: [{ itemId: 'precision_unit', amount: 7 }] },
    prerequisitePlotIds: ['reiwa_plot_vending'],
    type: 'transport', name: '高架新幹線ターミナル', maxLevel: 5, baseIncomePerSec: 250,
    transportKind: 'shinkansen',
    triviaToast: '1964年開業の東海道新幹線。高架の専用線路で高速・大量輸送を実現しました！',
  },
  {
    id: 'reiwa_plot_matsushita', gridX: -5, gridY: -10, unlockCost: 460,
    cost: { currency: 460, materials: [{ itemId: 'precision_unit', amount: 8 }] },
    prerequisitePlotIds: ['reiwa_plot_chip_bots'],
    type: 'manager', name: '松下幸之助の家電館', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '松下幸之助', roleLabel: '購買力アップ', buffKind: 'delivery_value', multiplier: 2.0,
      robeColor: 0x2d3a4a, accentColor: 0x6fe3ff, figureStyle: 'tech',
    },
    triviaToast: '松下幸之助は「水道哲学」で、良い電化製品を水のように安く届けようとしました！',
  },
  {
    id: 'reiwa_plot_honda', gridX: 5, gridY: -10, unlockCost: 620,
    cost: { currency: 620, materials: [{ itemId: 'precision_unit', amount: 9 }] },
    prerequisitePlotIds: ['reiwa_plot_tech_bots'],
    type: 'manager', name: '本田宗一郎のモビリティ研', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '本田宗一郎', roleLabel: '機械・乗り物の速度限界突破', buffKind: 'vehicle_and_machine_speed', multiplier: 2.0,
      robeColor: 0xd9d9de, accentColor: 0xe53935, figureStyle: 'mobility',
    },
    triviaToast: '本田宗一郎はバイクから自動車まで、技術と挑戦で世界のモビリティを変えました！',
  },
  {
    id: 'reiwa_plot_fusion', gridX: 10, gridY: 5, unlockCost: 880,
    cost: { currency: 880, materials: [{ itemId: 'precision_unit', amount: 11 }] },
    prerequisitePlotIds: ['reiwa_plot_tech_bots'],
    type: 'landmark', name: '次世代フュージョン塔', maxLevel: 5, baseIncomePerSec: 280,
    triviaToast: '核融合は太陽と同じ原理でエネルギーを生み出す、未来の発電技術として研究が進んでいます！',
  },
  {
    id: 'reiwa_plot_aicore', gridX: 5, gridY: 10, unlockCost: 1200,
    cost: { currency: 1200, materials: [{ itemId: 'precision_unit', amount: 14 }] },
    prerequisitePlotIds: ['reiwa_plot_fusion', 'reiwa_plot_shinkansen'],
    type: 'landmark', name: 'AIコア超高層ビル', maxLevel: 5, baseIncomePerSec: 360,
    enablesAiAutoMode: true,
    triviaToast: 'AIが需要を予測して自動で経営判断をする未来。すべてがオートメーションで動きます！',
  },
];

export const REIWA_ERA_CONFIG: EraConfig = {
  id: 'reiwa', index: 3, name: '昭和・令和・未来', shortName: '令和・未来',
  currencyName: '電子マネー', currencyUnit: 'M', currencyIcon: '💎',
  resourceName: 'レアメタル・エネルギー', resourceIcon: '💎', themeColor: '#2ad4ff',
  cameraBaseZoom: 0.82, gridRadius: 11, worldScale: 1.80, mapHalfExtentTiles: 9, assetSetId: 'era_reiwa',
  plots: REIWA_PLOTS,
  wallEvent: {
    triggerProgressRatio: 1.0, warningTitle: '未来への分岐点', visualBottleneckId: 'reiwa_future_gate',
    causeText: '完全自動化の先に、人とAIの新しい役割が問われている。',
    decisionTitle: '未来を選べ！', requiredTaps: 5,
    resultSummaryText: '歴史の積み重ねが、これからの社会をつくっていく。',
  },
  skyColor: 0x3ac6f8, oceanColor: 0x22b8f2, groundColor: 0x78cf58, paddySurfaceColor: 0xdce8f4,
  roadColor: 0xc9d7e6, cliffSoilColor: 0x7b90a6,
  currencyShape: 'cyber_cube', currencyColor: 0x3be8ff, cargoColor: 0x38e8ff, ambientFxColor: 0x7ff3ff,
  deliveryHubLabel: '🥤 自販機ストリート', starterTiles: REIWA_STARTER_TILES,
  starterBales: 60, starterCropValue: 30, costScale: 30,
};

export const ALL_ERAS: EraConfig[] = [
  JOMON_ERA_CONFIG,
  EDO_ERA_CONFIG,
  MEIJI_ERA_CONFIG,
  REIWA_ERA_CONFIG,
];
