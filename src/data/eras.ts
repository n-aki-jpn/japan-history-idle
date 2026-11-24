import type { EraConfig, PlotConfig, StarterTileDef } from '../types/game';

// 1グリッドタイルのワールド寸法（隙間なく連結しつつ段差を見せるサイズ）
export const TILE_SIZE = 2.6;

// 全時代共通の初期 3×3 浮島レイアウト（gridX: -1..1, gridY: -1..1）。
// 各マスの 3D アセットは時代ごとに完全に別物へ差し替えられる。
const STARTER_TILES: StarterTileDef[] = [
  { gridX: 0, gridY: 0, kind: 'plaza', label: '広場' },
  { gridX: -1, gridY: 0, kind: 'starter_paddy', label: '収穫場A' },
  { gridX: -1, gridY: -1, kind: 'starter_paddy', label: '収穫場B' },
  { gridX: 1, gridY: 0, kind: 'granary', label: '納品ハブ' },
  { gridX: 1, gridY: 1, kind: 'currency_pad', label: '通貨置き場' },
  { gridX: 0, gridY: -1, kind: 'sakura', label: 'シンボル' },
  { gridX: 0, gridY: 1, kind: 'waterfall', label: '水景' },
  { gridX: -1, gridY: 1, kind: 'campfire', label: '灯り' },
  { gridX: 1, gridY: -1, kind: 'grove', label: '緑地' },
];

// ---------------------------------------------------------------------------
// 時代1：縄文・弥生時代（人海戦術＝村人を雇う）
// ---------------------------------------------------------------------------
const JOMON_PLOTS: PlotConfig[] = [
  {
    id: 'jomon_plot_west_paddy', gridX: -2, gridY: 0, unlockCost: 5, prerequisitePlotIds: [],
    type: 'generator', name: '開墾水田・西', maxLevel: 5, baseIncomePerSec: 2,
    cropCount: 6, cropValue: 2, regrowSeconds: 2.1,
    triviaToast: '弥生時代に水田稲作が広まり、安定した食料生産で集落が一気に大きくなりました！',
  },
  {
    id: 'jomon_plot_north_canal', gridX: 0, gridY: -2, unlockCost: 8, prerequisitePlotIds: [],
    type: 'automation_machine', name: '灌漑水路と湧水池', maxLevel: 4, baseIncomePerSec: 3,
    machineKind: 'irrigation_canal', cropCount: 4, cropValue: 2, regrowSeconds: 1.8,
    triviaToast: '木の杭と水路（灌漑）で水を引く技術により、乾いた土地も豊かな水田へ変わりました！',
  },
  {
    id: 'jomon_plot_ne_hut', gridX: 1, gridY: -2, unlockCost: 10, prerequisitePlotIds: [],
    type: 'worker_hut', name: '村人バイト小屋', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'villager', initialWorkers: 2,
    triviaToast: '竪穴住居に暮らす人々が協力して田畑を耕し、人海戦術で食料を増やしました！',
  },
  {
    id: 'jomon_plot_east_storehouse', gridX: 2, gridY: 0, unlockCost: 12, prerequisitePlotIds: [],
    type: 'landmark', name: '大型高床倉庫', maxLevel: 5, baseIncomePerSec: 4,
    triviaToast: '高床倉庫は風通しを良くして湿気を防ぎ、「ねずみ返し」で大切な米を守りました！',
  },
  {
    id: 'jomon_plot_sw_orchard', gridX: -2, gridY: 1, unlockCost: 16, prerequisitePlotIds: ['jomon_plot_west_paddy'],
    type: 'generator', name: '栗と木の実の森', maxLevel: 5, baseIncomePerSec: 5,
    cropCount: 6, cropValue: 3, regrowSeconds: 2.0,
    triviaToast: '縄文の人々は三内丸山遺跡のように栗の木を計画的に育て、森の恵みを蓄えていました！',
  },
  {
    id: 'jomon_plot_nw_terrace', gridX: -2, gridY: -1, unlockCost: 22, prerequisitePlotIds: ['jomon_plot_west_paddy'],
    type: 'generator', name: '黄金の段々水田', maxLevel: 5, baseIncomePerSec: 6,
    cropCount: 6, cropValue: 3, regrowSeconds: 1.7,
    triviaToast: '石包丁から鉄製の農具へ進化したことで、一度にたくさんの稲穂を収穫できるようになりました！',
  },
  {
    id: 'jomon_plot_se_harbor', gridX: 2, gridY: 1, unlockCost: 36, prerequisitePlotIds: ['jomon_plot_east_storehouse'],
    type: 'transport', name: '丸木舟の入り江', maxLevel: 4, baseIncomePerSec: 8,
    transportKind: 'canoe',
    triviaToast: '1本の巨木をくり抜いた丸木舟で、黒曜石やヒスイ・お米が遠い地域とも交易されました！',
  },
  {
    id: 'jomon_plot_himiko_altar', gridX: -1, gridY: -2, unlockCost: 48,
    prerequisitePlotIds: ['jomon_plot_north_canal', 'jomon_plot_ne_hut'],
    type: 'manager', name: '卑弥呼の祈祷祭壇', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '卑弥呼', roleLabel: '祈祷バフ', buffKind: 'harvest_and_growth', multiplier: 2.0,
      robeColor: 0xf4f0e6, accentColor: 0xe0b040, figureStyle: 'miko',
    },
    triviaToast: '邪馬台国の女王・卑弥呼が数々のクニをまとめ、祈りで豊作と秩序をもたらしました！',
  },
];

export const JOMON_ERA_CONFIG: EraConfig = {
  id: 'jomon', index: 0, name: '縄文・弥生時代', shortName: '縄文・弥生',
  currencyName: 'お米', currencyUnit: '俵', currencyIcon: '🌾',
  resourceName: '稲穂', resourceIcon: '🌿', themeColor: '#6ab04c',
  cameraBaseZoom: 1.0, gridRadius: 3, assetSetId: 'era_jomon_yayoi',
  plots: JOMON_PLOTS,
  wallEvent: {
    triggerProgressRatio: 0.7, warningTitle: '関所渋滞が発生！', visualBottleneckId: 'jomon_sekisho_jam',
    causeText: 'お米が増えすぎて重く、クニごとの関所で物々交換が詰まってしまった！',
    decisionTitle: '楽市楽座＆天下統一！', requiredTaps: 5,
    resultSummaryText: '関所を撤廃し軽い貨幣（小判）と自由市場を整えたことで、戦国・江戸の商業経済が花開いた！',
  },
  skyColor: 0x36a8d4, oceanColor: 0x29a9d6, groundColor: 0x6ab04c, paddySurfaceColor: 0x76b947,
  roadColor: 0xc9a36b, cliffSoilColor: 0x9c6b43,
  currencyShape: 'rice_bale', currencyColor: 0xeec45e, cargoColor: 0xf3c64f, ambientFxColor: 0xffb7d5,
  deliveryHubLabel: '📦 納品所', starterTiles: STARTER_TILES,
  starterBales: 3, starterCropValue: 1, costScale: 1,
};

// ---------------------------------------------------------------------------
// 時代2：戦国・江戸時代（自然動力・からくり・飛脚リレー）
// ---------------------------------------------------------------------------
const EDO_PLOTS: PlotConfig[] = [
  {
    id: 'edo_plot_market', gridX: -2, gridY: 0, unlockCost: 12, prerequisitePlotIds: [],
    type: 'generator', name: '楽市の市場', maxLevel: 5, baseIncomePerSec: 6,
    cropCount: 6, cropValue: 5, regrowSeconds: 2.0,
    triviaToast: '楽市楽座で関所や座が廃止され、誰でも自由に商売できる市場が活気づきました！',
  },
  {
    id: 'edo_plot_hikyaku', gridX: 0, gridY: -2, unlockCost: 20, prerequisitePlotIds: [],
    type: 'worker_hut', name: '飛脚リレー詰所', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'hikyaku', initialWorkers: 2,
    triviaToast: '飛脚は江戸と大坂を数日で結ぶ、リレー方式の高速配達サービスでした！',
  },
  {
    id: 'edo_plot_waterwheel', gridX: 2, gridY: 0, unlockCost: 35, prerequisitePlotIds: [],
    type: 'automation_machine', name: '水車＆からくり工房', maxLevel: 5, baseIncomePerSec: 14,
    machineKind: 'waterwheel_karakuri',
    triviaToast: '水車は川の流れで歯車を回し、からくりの工房で人手なしに部品を加工しました！',
  },
  {
    id: 'edo_plot_indigo', gridX: -2, gridY: 1, unlockCost: 50, prerequisitePlotIds: ['edo_plot_market'],
    type: 'generator', name: '藍染・呉服の大店', maxLevel: 5, baseIncomePerSec: 8,
    cropCount: 6, cropValue: 6, regrowSeconds: 1.9,
    triviaToast: '藍染の木綿は丈夫で庶民に大人気。呉服の大店は江戸の流行を作りました！',
  },
  {
    id: 'edo_plot_port', gridX: 2, gridY: 1, unlockCost: 70, prerequisitePlotIds: ['edo_plot_waterwheel'],
    type: 'transport', name: '北前船の港', maxLevel: 4, baseIncomePerSec: 22,
    transportKind: 'kitamaebune',
    triviaToast: '北前船は日本海と大坂を結び、昆布や米を運んで大きな利益を生む商船でした！',
  },
  {
    id: 'edo_plot_nobunaga', gridX: -1, gridY: -2, unlockCost: 90, prerequisitePlotIds: ['edo_plot_hikyaku'],
    type: 'manager', name: '織田信長の本陣', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '織田信長', roleLabel: '市場上限突破', buffKind: 'delivery_value', multiplier: 1.8,
      robeColor: 0x7a1f24, accentColor: 0x1c1c22, figureStyle: 'samurai',
    },
    triviaToast: '織田信長は関所を撤廃し楽市楽座を進めて、商人が自由に動ける世をめざしました！',
  },
  {
    id: 'edo_plot_tea', gridX: -2, gridY: -1, unlockCost: 110, prerequisitePlotIds: ['edo_plot_market'],
    type: 'generator', name: '宇治の茶畑屋敷', maxLevel: 5, baseIncomePerSec: 10,
    cropCount: 6, cropValue: 7, regrowSeconds: 1.8,
    triviaToast: '宇治茶は室町時代から続く名産地。茶の湯の文化とともに全国へ広まりました！',
  },
  {
    id: 'edo_plot_gennai', gridX: 1, gridY: -2, unlockCost: 140, prerequisitePlotIds: ['edo_plot_hikyaku'],
    type: 'manager', name: '平賀源内の発明所', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '平賀源内', roleLabel: 'からくり効率ブースト', buffKind: 'automation_speed', multiplier: 2.0,
      robeColor: 0x3f7f6a, accentColor: 0xd9a441, figureStyle: 'inventor',
    },
    triviaToast: '平賀源内はエレキテルや寒暖計を作った江戸の発明家。からくりの知恵を高めました！',
  },
  {
    id: 'edo_plot_tenshu', gridX: 2, gridY: -1, unlockCost: 220, prerequisitePlotIds: ['edo_plot_waterwheel'],
    type: 'landmark', name: '黄金鯱の天守閣', maxLevel: 5, baseIncomePerSec: 28,
    triviaToast: '天守閣は城下町の象徴。金の鯱は権力と火除けの願いを込めた飾りでした！',
  },
];

export const EDO_ERA_CONFIG: EraConfig = {
  id: 'edo', index: 1, name: '戦国・江戸時代', shortName: '戦国・江戸',
  currencyName: '小判', currencyUnit: '両', currencyIcon: '🪙',
  resourceName: '反物・木箱', resourceIcon: '📦', themeColor: '#d4a21c',
  cameraBaseZoom: 0.85, gridRadius: 4, assetSetId: 'era_edo',
  plots: EDO_PLOTS,
  wallEvent: {
    triggerProgressRatio: 0.7, warningTitle: '黒船来航！', visualBottleneckId: 'edo_black_ship',
    causeText: '鎖国と人力・水力中心の生産では、西洋の蒸気動力に太刀打ちできない！',
    decisionTitle: '黒船来航＆文明開化！', requiredTaps: 5,
    resultSummaryText: '開国と殖産興業で、蒸気動力による近代化が始まった！',
  },
  skyColor: 0x4eb3d8, oceanColor: 0x2687b5, groundColor: 0x6ea856, paddySurfaceColor: 0xb9b19c,
  roadColor: 0xb5afa4, cliffSoilColor: 0x8a6a4a,
  currencyShape: 'koban', currencyColor: 0xf2c230, cargoColor: 0x2e4a8a, ambientFxColor: 0xffc8dc,
  deliveryHubLabel: '📦 白壁の蔵', starterTiles: STARTER_TILES,
  starterBales: 10, starterCropValue: 4, costScale: 3,
};

// ---------------------------------------------------------------------------
// 時代3：明治・大正時代（蒸気動力と鉄道）
// ---------------------------------------------------------------------------
const MEIJI_PLOTS: PlotConfig[] = [
  {
    id: 'meiji_plot_silk', gridX: -2, gridY: 0, unlockCost: 30, prerequisitePlotIds: [],
    type: 'automation_machine', name: '富岡製糸場', maxLevel: 5, baseIncomePerSec: 40,
    machineKind: 'silk_mill', cropCount: 4, cropValue: 14, regrowSeconds: 1.8,
    triviaToast: '富岡製糸場は1872年に開業した官営工場。蒸気機関で生糸を大量生産しました！',
  },
  {
    id: 'meiji_plot_dorm', gridX: 0, gridY: -2, unlockCost: 50, prerequisitePlotIds: [],
    type: 'worker_hut', name: '技師・工員の宿舎', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'engineer', initialWorkers: 2,
    triviaToast: '全国から集まった工女・工員のための寮が整備され、近代的な工場労働が始まりました！',
  },
  {
    id: 'meiji_plot_sl', gridX: 2, gridY: 0, unlockCost: 90, prerequisitePlotIds: [],
    type: 'transport', name: '蒸気機関車（SL）駅舎', maxLevel: 5, baseIncomePerSec: 70,
    transportKind: 'steam_locomotive',
    triviaToast: '1872年に新橋〜横浜間で日本初の鉄道が開業。蒸気機関車が物流を一変させました！',
  },
  {
    id: 'meiji_plot_spinning', gridX: -2, gridY: 1, unlockCost: 130, prerequisitePlotIds: ['meiji_plot_silk'],
    type: 'generator', name: '近代紡績レンガ工場', maxLevel: 5, baseIncomePerSec: 25,
    cropCount: 6, cropValue: 16, regrowSeconds: 1.9,
    triviaToast: '紡績工場の機械化で綿糸の国産化が進み、日本は世界有数の輸出国になりました！',
  },
  {
    id: 'meiji_plot_shibusawa', gridX: -1, gridY: -2, unlockCost: 180, prerequisitePlotIds: ['meiji_plot_dorm'],
    type: 'manager', name: '第一国立銀行', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '渋沢栄一', roleLabel: '全施設収益の乗算', buffKind: 'all_income', multiplier: 2.0,
      robeColor: 0x2b3550, accentColor: 0xc9a227, figureStyle: 'tophat',
    },
    triviaToast: '渋沢栄一は第一国立銀行や数百の企業をつくり、「日本資本主義の父」と呼ばれます！',
  },
  {
    id: 'meiji_plot_press', gridX: -2, gridY: -1, unlockCost: 250, prerequisitePlotIds: ['meiji_plot_silk'],
    type: 'generator', name: '活版印刷・新聞社', maxLevel: 5, baseIncomePerSec: 30,
    cropCount: 6, cropValue: 20, regrowSeconds: 1.8,
    triviaToast: '活版印刷と新聞が広まり、文明開化の情報が全国へ素早く伝わりました！',
  },
  {
    id: 'meiji_plot_toyoda', gridX: 1, gridY: -2, unlockCost: 330, prerequisitePlotIds: ['meiji_plot_dorm'],
    type: 'manager', name: '豊田佐吉の自動織機館', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '豊田佐吉', roleLabel: '工場の停止を自動防止', buffKind: 'automation_speed', multiplier: 2.0,
      robeColor: 0x4a5a3a, accentColor: 0xe8e0c8, figureStyle: 'loom',
    },
    triviaToast: '豊田佐吉は糸が切れると自動で止まる自動織機を発明。トヨタ自動車の源流です！',
  },
  {
    id: 'meiji_plot_iron', gridX: 2, gridY: 1, unlockCost: 450, prerequisitePlotIds: ['meiji_plot_sl'],
    type: 'automation_machine', name: '近代製鉄高炉', maxLevel: 5, baseIncomePerSec: 90,
    machineKind: 'silk_mill',
    triviaToast: '官営八幡製鉄所（1901年）が操業し、鉄鋼の国産化で重工業が飛躍しました！',
  },
  {
    id: 'meiji_plot_exchange', gridX: 2, gridY: -1, unlockCost: 620, prerequisitePlotIds: ['meiji_plot_sl'],
    type: 'landmark', name: '赤レンガ中央取引所', maxLevel: 5, baseIncomePerSec: 110,
    triviaToast: '東京株式取引所の設立で株式会社が広まり、大きな資金が集まるようになりました！',
  },
];

export const MEIJI_ERA_CONFIG: EraConfig = {
  id: 'meiji', index: 2, name: '明治・大正時代', shortName: '明治・大正',
  currencyName: '円', currencyUnit: '円', currencyIcon: '💴',
  resourceName: '生糸クレート', resourceIcon: '🧵', themeColor: '#c0392b',
  cameraBaseZoom: 0.72, gridRadius: 4, assetSetId: 'era_meiji',
  plots: MEIJI_PLOTS,
  wallEvent: {
    triggerProgressRatio: 0.7, warningTitle: '黒煙と過労！', visualBottleneckId: 'meiji_smog_overwork',
    causeText: '手作業の検品と石炭では、もう生産が追いつかない！',
    decisionTitle: '高度経済成長＆DX革命！', requiredTaps: 5,
    resultSummaryText: '電気・電子制御・ロボットによる完全自動化の時代へ進んだ！',
  },
  skyColor: 0x6fb4d0, oceanColor: 0x2f7f9f, groundColor: 0x7a8278, paddySurfaceColor: 0xa0584a,
  roadColor: 0x8f7a6e, cliffSoilColor: 0x6d5448,
  currencyShape: 'yen_bundle', currencyColor: 0x58c26d, cargoColor: 0xf2ead3, ambientFxColor: 0xffd36a,
  deliveryHubLabel: '🏛️ 銀行', starterTiles: STARTER_TILES,
  starterBales: 25, starterCropValue: 12, costScale: 10,
};

// ---------------------------------------------------------------------------
// 時代4：昭和・令和・未来（完全自律オートメーション）
// ---------------------------------------------------------------------------
const REIWA_PLOTS: PlotConfig[] = [
  {
    id: 'reiwa_plot_vending', gridX: -2, gridY: 0, unlockCost: 80, prerequisitePlotIds: [],
    type: 'automation_machine', name: '自動販売機ストリート', maxLevel: 5, baseIncomePerSec: 110,
    machineKind: 'vending_street',
    triviaToast: '日本の自動販売機は世界有数の普及率。24時間無人でチャリンと稼ぎます！',
  },
  {
    id: 'reiwa_plot_conveyor', gridX: 0, gridY: -2, unlockCost: 120, prerequisitePlotIds: [],
    type: 'automation_machine', name: 'ベルトコンベア＆ロボ工場', maxLevel: 5, baseIncomePerSec: 160,
    machineKind: 'conveyor_robot',
    triviaToast: 'ロボットアームとベルトコンベアの無人工場が、昼夜を問わず製品を作り続けます！',
  },
  {
    id: 'reiwa_plot_drone', gridX: 2, gridY: 0, unlockCost: 180, prerequisitePlotIds: [],
    type: 'worker_hut', name: '自律配達ドローン基地', maxLevel: 5, baseIncomePerSec: 0,
    workerRole: 'drone', initialWorkers: 3,
    triviaToast: '配達ドローンが空を飛び、人の手を借りずに荷物をハブへ直接届けます！',
  },
  {
    id: 'reiwa_plot_shinkansen', gridX: -2, gridY: -1, unlockCost: 260, prerequisitePlotIds: ['reiwa_plot_conveyor', 'reiwa_plot_vending'],
    type: 'transport', name: '高架新幹線ターミナル', maxLevel: 5, baseIncomePerSec: 240,
    transportKind: 'shinkansen',
    triviaToast: '1964年開業の東海道新幹線。高架の専用線路で高速・大量輸送を実現しました！',
  },
  {
    id: 'reiwa_plot_semicon', gridX: -2, gridY: 1, unlockCost: 350, prerequisitePlotIds: ['reiwa_plot_vending'],
    type: 'generator', name: '半導体クリーンラボ', maxLevel: 5, baseIncomePerSec: 60,
    cropCount: 6, cropValue: 36, regrowSeconds: 1.8,
    triviaToast: '半導体は電気で情報を処理する小さな頭脳。あらゆる機械の自動化を支えます！',
  },
  {
    id: 'reiwa_plot_matsushita', gridX: -1, gridY: -2, unlockCost: 480, prerequisitePlotIds: ['reiwa_plot_conveyor'],
    type: 'manager', name: '松下幸之助の家電館', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '松下幸之助', roleLabel: '購買力アップ', buffKind: 'delivery_value', multiplier: 2.0,
      robeColor: 0x2d3a4a, accentColor: 0x6fe3ff, figureStyle: 'tech',
    },
    triviaToast: '松下幸之助は「水道哲学」で、良い電化製品を水のように安く届けようとしました！',
  },
  {
    id: 'reiwa_plot_quantum', gridX: 2, gridY: 1, unlockCost: 650, prerequisitePlotIds: ['reiwa_plot_drone'],
    type: 'generator', name: '量子データファーム', maxLevel: 5, baseIncomePerSec: 80,
    cropCount: 6, cropValue: 50, regrowSeconds: 1.7,
    triviaToast: '膨大なデータを集めて分析することが、AI時代の新しい資源になっています！',
  },
  {
    id: 'reiwa_plot_honda', gridX: 1, gridY: -2, unlockCost: 880, prerequisitePlotIds: ['reiwa_plot_conveyor'],
    type: 'manager', name: '本田宗一郎のモビリティ研', maxLevel: 3, baseIncomePerSec: 0,
    manager: {
      personName: '本田宗一郎', roleLabel: '機械・乗り物の速度限界突破', buffKind: 'vehicle_and_machine_speed', multiplier: 2.0,
      robeColor: 0xd9d9de, accentColor: 0xe53935, figureStyle: 'mobility',
    },
    triviaToast: '本田宗一郎はバイクから自動車まで、技術と挑戦で世界のモビリティを変えました！',
  },
  {
    id: 'reiwa_plot_fusion', gridX: 2, gridY: -1, unlockCost: 1100, prerequisitePlotIds: ['reiwa_plot_drone'],
    type: 'landmark', name: '次世代フュージョン塔', maxLevel: 5, baseIncomePerSec: 260,
    triviaToast: '核融合は太陽と同じ原理でエネルギーを生み出す、未来の発電技術として研究が進んでいます！',
  },
  {
    id: 'reiwa_plot_aicore', gridX: -2, gridY: 2, unlockCost: 1500,
    prerequisitePlotIds: ['reiwa_plot_fusion', 'reiwa_plot_honda', 'reiwa_plot_semicon'],
    type: 'landmark', name: 'AIコア超高層ビル', maxLevel: 5, baseIncomePerSec: 320,
    enablesAiAutoMode: true,
    triviaToast: 'AIが需要を予測して自動で経営判断をする未来。すべてがオートメーションで動きます！',
  },
];

export const REIWA_ERA_CONFIG: EraConfig = {
  id: 'reiwa', index: 3, name: '昭和・令和・未来', shortName: '令和・未来',
  currencyName: '電子マネー', currencyUnit: 'M', currencyIcon: '💎',
  resourceName: 'データキューブ', resourceIcon: '🧊', themeColor: '#2ad4ff',
  cameraBaseZoom: 0.62, gridRadius: 5, assetSetId: 'era_reiwa',
  plots: REIWA_PLOTS,
  wallEvent: {
    triggerProgressRatio: 1.0, warningTitle: '未来への分岐点', visualBottleneckId: 'reiwa_future_gate',
    causeText: '完全自動化の先に、人とAIの新しい役割が問われている。',
    decisionTitle: '未来を選べ！', requiredTaps: 5,
    resultSummaryText: '歴史の積み重ねが、これからの社会をつくっていく。',
  },
  skyColor: 0x2f6fa8, oceanColor: 0x1b6a96, groundColor: 0x3b4859, paddySurfaceColor: 0x253445,
  roadColor: 0x232d3b, cliffSoilColor: 0x2b3442,
  currencyShape: 'cyber_cube', currencyColor: 0x3be8ff, cargoColor: 0x38e8ff, ambientFxColor: 0x7ff3ff,
  deliveryHubLabel: '🌐 スマートハブ', starterTiles: STARTER_TILES,
  starterBales: 60, starterCropValue: 30, costScale: 30,
};

export const ALL_ERAS: EraConfig[] = [
  JOMON_ERA_CONFIG,
  EDO_ERA_CONFIG,
  MEIJI_ERA_CONFIG,
  REIWA_ERA_CONFIG,
];
