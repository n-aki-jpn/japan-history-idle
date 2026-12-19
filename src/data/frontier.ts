import { TILE_SIZE } from './eras';
import type { EraConfig, EraId, FrontierZoneConfig } from '../types/game';

/** フロンティア1区画の横幅タイル数（gridX: -4..+4） */
export const FRONTIER_ZONE_WIDTH_TILES = 9;

/** フロンティア1区画の奥行きタイル数（北方向へ9タイル） */
export const FRONTIER_ZONE_DEPTH_TILES = 9;

/** フロンティア区画のグリッド境界およびワールド基準座標 */
export interface FrontierZoneGridBounds {
  minGridX: number;
  maxGridX: number;
  minGridZ: number;
  maxGridZ: number;
  gateGridZ: number;
  centerWorldX: number;
  gateWorldZ: number;
  centerWorldZ: number;
}

/**
 * 時代ごとの拠点拡張リング（-(M + 1)）のすぐ北（-(M + 2)）から始まる
 * フロンティア区画（zoneIndex: 1 | 2 | 3）のグリッド・ワールド境界を計算する。
 * 拠点の拡張パッドと一切重ならない設計。
 */
export function getFrontierZoneGridBounds(
  era: EraConfig,
  zoneIndex: 1 | 2 | 3
): FrontierZoneGridBounds {
  const halfWidth = Math.floor(FRONTIER_ZONE_WIDTH_TILES / 2);
  const minGridX = -halfWidth;
  const maxGridX = halfWidth;

  const baseNorthStartZ = -(era.mapHalfExtentTiles + 2);
  const maxGridZ = baseNorthStartZ - (zoneIndex - 1) * FRONTIER_ZONE_DEPTH_TILES;
  const minGridZ = maxGridZ - (FRONTIER_ZONE_DEPTH_TILES - 1);
  const gateGridZ = maxGridZ;

  const centerWorldX = ((minGridX + maxGridX) * 0.5) * TILE_SIZE;
  const gateWorldZ = gateGridZ * TILE_SIZE;
  const centerWorldZ = ((minGridZ + maxGridZ) * 0.5) * TILE_SIZE;

  return {
    minGridX,
    maxGridX,
    minGridZ,
    maxGridZ,
    gateGridZ,
    centerWorldX,
    gateWorldZ,
    centerWorldZ,
  };
}

/**
 * 区画内の相対座標（localX, localZ：ゾーン中心からのワールドメートルオフセット）を
 * ワールド座標へ変換する。
 */
export function frontierLocalToWorld(
  bounds: FrontierZoneGridBounds,
  localX: number,
  localZ: number
): { x: number; z: number } {
  return {
    x: bounds.centerWorldX + localX,
    z: bounds.centerWorldZ + localZ,
  };
}

// ---------------------------------------------------------------------------
// 全4時代 × 3区画（計12区画）のRPGフロンティア開拓マスタ定義
// ※ 各宝箱・採取ノード・祠の localX / localZ はゾーン中心 (centerWorldX, centerWorldZ)
//    からのワールドメートル相対座標（幅±11.7m・奥行±11.7m、南端ゲート +10.4m、中央道 |x|<=2.2m を回避）
// ---------------------------------------------------------------------------

const JOMON_FRONTIER_ZONES: [FrontierZoneConfig, FrontierZoneConfig, FrontierZoneConfig] = [
  {
    id: 'jomon_zone_1',
    eraId: 'jomon',
    zoneIndex: 1,
    name: '深緑の狩人街道',
    subtitle: '狩猟と採取の獣道',
    guideName: '斥候タケル',
    guideLine: '北の獣道を開くには、お米と木材が必要だ！関所へ運んでくれ！',
    clearLine: 'おおっ、道が開いた！奥の宝箱と獲物をどんどん狙おう！',
    gateStyle: 'jomon_torii',
    mission: {
      kind: 'deliver',
      currencyCost: 15,
      materials: [{ itemId: 'lumber', amount: 2 }],
      objectiveLabel: 'お米15俵と木材2個を関所へ届けよう',
    },
    rewardCurrency: 25,
    groundColor: 0x6bc746,
    roadColor: 0xdfc084,
    accentColor: 0xe8a838,
    chests: [
      {
        id: 'jomon_z1_chest_1',
        localX: -6.8,
        localZ: 3.6,
        rewardCurrency: 18,
        rewardMaterial: { itemId: 'lumber', amount: 2 },
        label: '旅人の木箱',
      },
      {
        id: 'jomon_z1_chest_2',
        localX: 6.8,
        localZ: -5.2,
        rewardCurrency: 24,
        rewardMaterial: { itemId: 'cooked_meat', amount: 2 },
        label: '狩人の隠し壺',
      },
    ],
    nodes: [
      {
        id: 'jomon_z1_node_1',
        localX: -6.2,
        localZ: -1.8,
        itemId: 'raw_meat',
        rewardMultiplier: 2,
        kind: 'wild_hunt',
      },
      {
        id: 'jomon_z1_node_2',
        localX: 6.2,
        localZ: 1.8,
        itemId: 'log',
        rewardMultiplier: 2,
        kind: 'ancient_tree',
      },
      {
        id: 'jomon_z1_node_3',
        localX: -5.6,
        localZ: -6.2,
        itemId: 'raw_meat',
        rewardMultiplier: 2,
        kind: 'wild_hunt',
      },
    ],
    shrine: {
      id: 'jomon_z1_shrine',
      localX: 5.4,
      localZ: -1.6,
      buffKind: 'speed',
      durationSec: 30,
      label: '疾風の石碑',
    },
  },
  {
    id: 'jomon_zone_2',
    eraId: 'jomon',
    zoneIndex: 2,
    name: '黒曜石の渓谷',
    subtitle: '鋭き石器と巨木の谷',
    guideName: '石器職人イワオ',
    guideLine: '渓谷の巨石門を動かすには、木材と焼き肉の差し入れが要るぞ！',
    clearLine: '巨石門が開いた！黒曜石の谷には極上の巨木と大物が眠っている！',
    gateStyle: 'jomon_megalith',
    mission: {
      kind: 'gather_and_deliver',
      currencyCost: 42,
      materials: [
        { itemId: 'lumber', amount: 5 },
        { itemId: 'cooked_meat', amount: 3 },
      ],
      objectiveLabel: 'お米42俵・木材5個・焼き肉3個を届けよう',
    },
    rewardCurrency: 70,
    groundColor: 0x599e56,
    roadColor: 0xbda988,
    accentColor: 0x68c6e8,
    chests: [
      {
        id: 'jomon_z2_chest_1',
        localX: 6.8,
        localZ: 3.8,
        rewardCurrency: 45,
        rewardMaterial: { itemId: 'lumber', amount: 4 },
        label: '黒曜石の宝箱',
      },
      {
        id: 'jomon_z2_chest_2',
        localX: -6.8,
        localZ: -5.4,
        rewardCurrency: 55,
        rewardMaterial: { itemId: 'cooked_meat', amount: 4 },
        label: '渓谷の祭器箱',
      },
    ],
    nodes: [
      {
        id: 'jomon_z2_node_1',
        localX: 6.2,
        localZ: -1.6,
        itemId: 'log',
        rewardMultiplier: 3,
        kind: 'ancient_tree',
      },
      {
        id: 'jomon_z2_node_2',
        localX: -6.2,
        localZ: 1.6,
        itemId: 'raw_meat',
        rewardMultiplier: 3,
        kind: 'wild_hunt',
      },
      {
        id: 'jomon_z2_node_3',
        localX: 5.6,
        localZ: -6.2,
        itemId: 'lumber',
        rewardMultiplier: 2,
        kind: 'relic_crate',
      },
    ],
    shrine: {
      id: 'jomon_z2_shrine',
      localX: -5.4,
      localZ: -1.8,
      buffKind: 'gather',
      durationSec: 30,
      label: '豊猟のトーテム',
    },
  },
  {
    id: 'jomon_zone_3',
    eraId: 'jomon',
    zoneIndex: 3,
    name: '邪馬台・卑弥呼の聖域',
    subtitle: 'クニを統べる祈りの高台',
    guideName: '卑弥呼の使者',
    guideLine: '女王の聖域へ至る最後の門です。実りと資材を奉納しましょう。',
    clearLine: '太陽の恵みが満ちました！聖域の宝と祭壇の加護をお受け取りください！',
    gateStyle: 'jomon_sanctuary',
    mission: {
      kind: 'gather_and_deliver',
      currencyCost: 95,
      materials: [
        { itemId: 'lumber', amount: 9 },
        { itemId: 'cooked_meat', amount: 6 },
      ],
      objectiveLabel: 'お米95俵・木材9個・焼き肉6個を奉納しよう',
    },
    rewardCurrency: 160,
    groundColor: 0x82cf6a,
    roadColor: 0xf0dca8,
    accentColor: 0xffcf48,
    chests: [
      {
        id: 'jomon_z3_chest_1',
        localX: -7.0,
        localZ: 3.2,
        rewardCurrency: 90,
        rewardMaterial: { itemId: 'lumber', amount: 6 },
        label: '銅鏡の宝函',
      },
      {
        id: 'jomon_z3_chest_2',
        localX: 7.0,
        localZ: 3.2,
        rewardCurrency: 130,
        rewardMaterial: { itemId: 'cooked_meat', amount: 6 },
        label: '卑弥呼の賜物箱',
      },
    ],
    nodes: [
      {
        id: 'jomon_z3_node_1',
        localX: -6.2,
        localZ: -2.4,
        itemId: 'cooked_meat',
        rewardMultiplier: 3,
        kind: 'relic_crate',
      },
      {
        id: 'jomon_z3_node_2',
        localX: 6.2,
        localZ: -2.4,
        itemId: 'log',
        rewardMultiplier: 4,
        kind: 'ancient_tree',
      },
      {
        id: 'jomon_z3_node_3',
        localX: -5.6,
        localZ: -6.4,
        itemId: 'raw_meat',
        rewardMultiplier: 4,
        kind: 'wild_hunt',
      },
    ],
    shrine: {
      id: 'jomon_z3_shrine',
      localX: 5.4,
      localZ: -6.0,
      buffKind: 'income',
      durationSec: 35,
      label: '太陽神の祭壇',
    },
  },
];

const EDO_FRONTIER_ZONES: [FrontierZoneConfig, FrontierZoneConfig, FrontierZoneConfig] = [
  {
    id: 'edo_zone_1',
    eraId: 'edo',
    zoneIndex: 1,
    name: '東海道・宿場町',
    subtitle: '旅人と名物が交わる街道',
    guideName: '宿場の番頭・源助',
    guideLine: '北の宿場町を開通させるぜ！小判と瓦・鮮魚を木戸へ頼むよ！',
    clearLine: '木戸が開いたぞ！宿場の千両箱と豊かな鉱脈を回りな！',
    gateStyle: 'edo_kido',
    mission: {
      kind: 'deliver',
      currencyCost: 30,
      materials: [
        { itemId: 'roof_tile', amount: 2 },
        { itemId: 'fish', amount: 2 },
      ],
      objectiveLabel: '小判30両・石材瓦2個・鮮魚2匹を木戸へ納めよう',
    },
    rewardCurrency: 55,
    groundColor: 0x78c454,
    roadColor: 0xdad1be,
    accentColor: 0xd9483b,
    chests: [
      {
        id: 'edo_z1_chest_1',
        localX: -6.8,
        localZ: 3.6,
        rewardCurrency: 40,
        rewardMaterial: { itemId: 'roof_tile', amount: 2 },
        label: '宿場の千両箱',
      },
      {
        id: 'edo_z1_chest_2',
        localX: 6.8,
        localZ: -5.2,
        rewardCurrency: 50,
        rewardMaterial: { itemId: 'fish', amount: 3 },
        label: '鮮魚問屋の荷箱',
      },
    ],
    nodes: [
      {
        id: 'edo_z1_node_1',
        localX: -6.2,
        localZ: -1.8,
        itemId: 'iron_ore',
        rewardMultiplier: 2,
        kind: 'rich_ore',
      },
      {
        id: 'edo_z1_node_2',
        localX: 6.2,
        localZ: 1.8,
        itemId: 'fish',
        rewardMultiplier: 2,
        kind: 'relic_crate',
      },
      {
        id: 'edo_z1_node_3',
        localX: -5.6,
        localZ: -6.2,
        itemId: 'iron_ore',
        rewardMultiplier: 2,
        kind: 'rich_ore',
      },
    ],
    shrine: {
      id: 'edo_z1_shrine',
      localX: 5.4,
      localZ: -1.6,
      buffKind: 'speed',
      durationSec: 30,
      label: '韋駄天の道祖神',
    },
  },
  {
    id: 'edo_zone_2',
    eraId: 'edo',
    zoneIndex: 2,
    name: '箱根の大関所',
    subtitle: '天下の険を貫く厳重関所',
    guideName: '関所奉行・忠勝',
    guideLine: 'これより先は箱根の大関所。通行手形として瓦と鉄鉱石を納めよ！',
    clearLine: '見事なり！関所を通過し、たたらの恵みと御用箱を手に入れよ！',
    gateStyle: 'edo_sekisho',
    mission: {
      kind: 'gather_and_deliver',
      currencyCost: 95,
      materials: [
        { itemId: 'roof_tile', amount: 5 },
        { itemId: 'iron_ore', amount: 4 },
      ],
      objectiveLabel: '小判95両・石材瓦5個・鉄鉱石4個を関所へ納めよう',
    },
    rewardCurrency: 160,
    groundColor: 0x63a852,
    roadColor: 0xc4bcac,
    accentColor: 0x2e5fa8,
    chests: [
      {
        id: 'edo_z2_chest_1',
        localX: 6.8,
        localZ: 3.8,
        rewardCurrency: 110,
        rewardMaterial: { itemId: 'roof_tile', amount: 4 },
        label: '関所の御用箱',
      },
      {
        id: 'edo_z2_chest_2',
        localX: -6.8,
        localZ: -5.4,
        rewardCurrency: 130,
        rewardMaterial: { itemId: 'katana', amount: 2 },
        label: '刀鍛冶の秘蔵箱',
      },
    ],
    nodes: [
      {
        id: 'edo_z2_node_1',
        localX: 6.2,
        localZ: -1.6,
        itemId: 'iron_ore',
        rewardMultiplier: 3,
        kind: 'rich_ore',
      },
      {
        id: 'edo_z2_node_2',
        localX: -6.2,
        localZ: 1.6,
        itemId: 'roof_tile',
        rewardMultiplier: 2,
        kind: 'relic_crate',
      },
      {
        id: 'edo_z2_node_3',
        localX: 5.6,
        localZ: -6.2,
        itemId: 'katana',
        rewardMultiplier: 2,
        kind: 'relic_crate',
      },
    ],
    shrine: {
      id: 'edo_z2_shrine',
      localX: -5.4,
      localZ: -1.8,
      buffKind: 'gather',
      durationSec: 30,
      label: 'たたら鍛冶の祠',
    },
  },
  {
    id: 'edo_zone_3',
    eraId: 'edo',
    zoneIndex: 3,
    name: '江戸城・天守の大手門',
    subtitle: '黄金の鯱が輝く天下の中枢',
    guideName: '城代家老・正信',
    guideLine: '天下の大手門を開く時だ！名刀と城瓦を揃え、威光を示せ！',
    clearLine: '大手門が開城した！黄金鯱の加護と天下の財宝が今ここに！',
    gateStyle: 'edo_otemon',
    mission: {
      kind: 'gather_and_deliver',
      currencyCost: 220,
      materials: [
        { itemId: 'roof_tile', amount: 8 },
        { itemId: 'katana', amount: 3 },
      ],
      objectiveLabel: '小判220両・石材瓦8個・日本刀3振を大手門へ献上しよう',
    },
    rewardCurrency: 380,
    groundColor: 0x7ec95e,
    roadColor: 0xe8dfcc,
    accentColor: 0xf5c430,
    chests: [
      {
        id: 'edo_z3_chest_1',
        localX: -7.0,
        localZ: 3.2,
        rewardCurrency: 240,
        rewardMaterial: { itemId: 'roof_tile', amount: 6 },
        label: '徳川埋蔵金箱',
      },
      {
        id: 'edo_z3_chest_2',
        localX: 7.0,
        localZ: 3.2,
        rewardCurrency: 280,
        rewardMaterial: { itemId: 'katana', amount: 3 },
        label: '名刀の錦箱',
      },
    ],
    nodes: [
      {
        id: 'edo_z3_node_1',
        localX: -6.2,
        localZ: -2.4,
        itemId: 'katana',
        rewardMultiplier: 3,
        kind: 'relic_crate',
      },
      {
        id: 'edo_z3_node_2',
        localX: 6.2,
        localZ: -2.4,
        itemId: 'iron_ore',
        rewardMultiplier: 4,
        kind: 'rich_ore',
      },
      {
        id: 'edo_z3_node_3',
        localX: -5.6,
        localZ: -6.4,
        itemId: 'fish',
        rewardMultiplier: 4,
        kind: 'relic_crate',
      },
    ],
    shrine: {
      id: 'edo_z3_shrine',
      localX: 5.4,
      localZ: -6.0,
      buffKind: 'income',
      durationSec: 35,
      label: '黄金鯱の社',
    },
  },
];

const MEIJI_FRONTIER_ZONES: [FrontierZoneConfig, FrontierZoneConfig, FrontierZoneConfig] = [
  {
    id: 'meiji_zone_1',
    eraId: 'meiji',
    zoneIndex: 1,
    name: '文明開化・レンガ街',
    subtitle: 'ガス灯と赤レンガの近代通り',
    guideName: '建築技師・辰野',
    guideLine: '北のレンガ街を開通させましょう！赤レンガ鋼鉄と繭をゲートへ！',
    clearLine: '見事な赤レンガ門が開通しました！近代街区の資材を活用ください！',
    gateStyle: 'meiji_brick_arch',
    mission: {
      kind: 'deliver',
      currencyCost: 85,
      materials: [
        { itemId: 'brick_steel', amount: 2 },
        { itemId: 'cocoon', amount: 2 },
      ],
      objectiveLabel: '85円・赤レンガ鋼鉄2個・繭2個をレンガ門へ搬入しよう',
    },
    rewardCurrency: 150,
    groundColor: 0xcfb997,
    roadColor: 0xdac7a7,
    accentColor: 0xc94a38,
    chests: [
      {
        id: 'meiji_z1_chest_1',
        localX: -6.8,
        localZ: 3.6,
        rewardCurrency: 110,
        rewardMaterial: { itemId: 'brick_steel', amount: 2 },
        label: '横浜商館の木箱',
      },
      {
        id: 'meiji_z1_chest_2',
        localX: 6.8,
        localZ: -5.2,
        rewardCurrency: 130,
        rewardMaterial: { itemId: 'raw_silk', amount: 2 },
        label: '生糸輸出のトランク',
      },
    ],
    nodes: [
      {
        id: 'meiji_z1_node_1',
        localX: -6.2,
        localZ: -1.8,
        itemId: 'cocoon',
        rewardMultiplier: 2,
        kind: 'ancient_tree',
      },
      {
        id: 'meiji_z1_node_2',
        localX: 6.2,
        localZ: 1.8,
        itemId: 'coal',
        rewardMultiplier: 2,
        kind: 'rich_ore',
      },
      {
        id: 'meiji_z1_node_3',
        localX: -5.6,
        localZ: -6.2,
        itemId: 'brick_steel',
        rewardMultiplier: 2,
        kind: 'relic_crate',
      },
    ],
    shrine: {
      id: 'meiji_z1_shrine',
      localX: 5.4,
      localZ: -1.6,
      buffKind: 'speed',
      durationSec: 30,
      label: '蒸気時計の噴水',
    },
  },
  {
    id: 'meiji_zone_2',
    eraId: 'meiji',
    zoneIndex: 2,
    name: '富国・鉄橋工業区',
    subtitle: '蒸気と鋼鉄が響く重工業の要',
    guideName: '鉄道局長・井上',
    guideLine: '鉄橋工業区へ進むには、鋼鉄と良質な石炭の供給が欠かせん！',
    clearLine: '鉄橋ゲートが開いた！重工業の鉱脈と蒸気記念碑で一気に増産だ！',
    gateStyle: 'meiji_iron_gate',
    mission: {
      kind: 'gather_and_deliver',
      currencyCost: 260,
      materials: [
        { itemId: 'brick_steel', amount: 5 },
        { itemId: 'coal', amount: 4 },
      ],
      objectiveLabel: '260円・赤レンガ鋼鉄5個・石炭4個を鉄橋ゲートへ届けよう',
    },
    rewardCurrency: 440,
    groundColor: 0xb8a48c,
    roadColor: 0xc8baa6,
    accentColor: 0x3a648c,
    chests: [
      {
        id: 'meiji_z2_chest_1',
        localX: 6.8,
        localZ: 3.8,
        rewardCurrency: 280,
        rewardMaterial: { itemId: 'brick_steel', amount: 4 },
        label: '鉄鋼技師の金庫',
      },
      {
        id: 'meiji_z2_chest_2',
        localX: -6.8,
        localZ: -5.4,
        rewardCurrency: 320,
        rewardMaterial: { itemId: 'coal', amount: 5 },
        label: '炭鉱特級の積荷',
      },
    ],
    nodes: [
      {
        id: 'meiji_z2_node_1',
        localX: 6.2,
        localZ: -1.6,
        itemId: 'coal',
        rewardMultiplier: 3,
        kind: 'rich_ore',
      },
      {
        id: 'meiji_z2_node_2',
        localX: -6.2,
        localZ: 1.6,
        itemId: 'cocoon',
        rewardMultiplier: 3,
        kind: 'ancient_tree',
      },
      {
        id: 'meiji_z2_node_3',
        localX: 5.6,
        localZ: -6.2,
        itemId: 'raw_silk',
        rewardMultiplier: 2,
        kind: 'relic_crate',
      },
    ],
    shrine: {
      id: 'meiji_z2_shrine',
      localX: -5.4,
      localZ: -1.8,
      buffKind: 'gather',
      durationSec: 30,
      label: '蒸気機関の記念碑',
    },
  },
  {
    id: 'meiji_zone_3',
    eraId: 'meiji',
    zoneIndex: 3,
    name: '帝都・大博覧会ドーム',
    subtitle: '日本の近代技術が集う祝祭の殿堂',
    guideName: '博覧会総裁の秘書',
    guideLine: '大博覧会ドームの開幕間近です！鋼鉄と最高級生糸をご搬入ください！',
    clearLine: '大博覧会が開幕しました！文明開化の輝きが帝都を満たします！',
    gateStyle: 'meiji_dome_gate',
    mission: {
      kind: 'gather_and_deliver',
      currencyCost: 620,
      materials: [
        { itemId: 'brick_steel', amount: 8 },
        { itemId: 'raw_silk', amount: 4 },
      ],
      objectiveLabel: '620円・赤レンガ鋼鉄8個・高品質生糸4個を博覧会へ納めよう',
    },
    rewardCurrency: 1050,
    groundColor: 0xd8c6a6,
    roadColor: 0xebdcb8,
    accentColor: 0xe8b538,
    chests: [
      {
        id: 'meiji_z3_chest_1',
        localX: -7.0,
        localZ: 3.2,
        rewardCurrency: 650,
        rewardMaterial: { itemId: 'brick_steel', amount: 6 },
        label: '万博記念の金貨箱',
      },
      {
        id: 'meiji_z3_chest_2',
        localX: 7.0,
        localZ: 3.2,
        rewardCurrency: 780,
        rewardMaterial: { itemId: 'raw_silk', amount: 5 },
        label: '最高級生糸の献上箱',
      },
    ],
    nodes: [
      {
        id: 'meiji_z3_node_1',
        localX: -6.2,
        localZ: -2.4,
        itemId: 'raw_silk',
        rewardMultiplier: 3,
        kind: 'relic_crate',
      },
      {
        id: 'meiji_z3_node_2',
        localX: 6.2,
        localZ: -2.4,
        itemId: 'coal',
        rewardMultiplier: 4,
        kind: 'rich_ore',
      },
      {
        id: 'meiji_z3_node_3',
        localX: -5.6,
        localZ: -6.4,
        itemId: 'brick_steel',
        rewardMultiplier: 3,
        kind: 'relic_crate',
      },
    ],
    shrine: {
      id: 'meiji_z3_shrine',
      localX: 5.4,
      localZ: -6.0,
      buffKind: 'income',
      durationSec: 35,
      label: '文明開化の大時計塔',
    },
  },
];

const REIWA_FRONTIER_ZONES: [FrontierZoneConfig, FrontierZoneConfig, FrontierZoneConfig] = [
  {
    id: 'reiwa_zone_1',
    eraId: 'reiwa',
    zoneIndex: 1,
    name: 'ネオ東京・サイバー大通り',
    subtitle: '光ファイバーと自律モビリティの回廊',
    guideName: 'ナビAI・ミライ',
    guideLine: '北側サイバー大通りをアンロックします！精密ユニットとレアメタルを転送してください！',
    clearLine: 'ホロゲート解除完了！次世代リソース鉱脈と補給ポッドへアクセス可能です！',
    gateStyle: 'reiwa_holo_gate',
    mission: {
      kind: 'deliver',
      currencyCost: 220,
      materials: [
        { itemId: 'precision_unit', amount: 2 },
        { itemId: 'rare_metal', amount: 2 },
      ],
      objectiveLabel: '220M・精密ユニット2個・レアメタル2個をゲートへ転送しよう',
    },
    rewardCurrency: 400,
    groundColor: 0xd8e8f6,
    roadColor: 0xc2d5e8,
    accentColor: 0x24d6ff,
    chests: [
      {
        id: 'reiwa_z1_chest_1',
        localX: -6.8,
        localZ: 3.6,
        rewardCurrency: 280,
        rewardMaterial: { itemId: 'precision_unit', amount: 2 },
        label: 'サイバー補給ポッド',
      },
      {
        id: 'reiwa_z1_chest_2',
        localX: 6.8,
        localZ: -5.2,
        rewardCurrency: 340,
        rewardMaterial: { itemId: 'rare_metal', amount: 3 },
        label: 'データキャッシュ箱',
      },
    ],
    nodes: [
      {
        id: 'reiwa_z1_node_1',
        localX: -6.2,
        localZ: -1.8,
        itemId: 'rare_metal',
        rewardMultiplier: 2,
        kind: 'crystal_vein',
      },
      {
        id: 'reiwa_z1_node_2',
        localX: 6.2,
        localZ: 1.8,
        itemId: 'energy_cell',
        rewardMultiplier: 2,
        kind: 'crystal_vein',
      },
      {
        id: 'reiwa_z1_node_3',
        localX: -5.6,
        localZ: -6.2,
        itemId: 'precision_unit',
        rewardMultiplier: 2,
        kind: 'relic_crate',
      },
    ],
    shrine: {
      id: 'reiwa_z1_shrine',
      localX: 5.4,
      localZ: -1.6,
      buffKind: 'speed',
      durationSec: 30,
      label: 'ハイパーループ・ブースター',
    },
  },
  {
    id: 'reiwa_zone_2',
    eraId: 'reiwa',
    zoneIndex: 2,
    name: '軌道エレベーター区画',
    subtitle: '成層圏へ伸びる次世代エネルギー拠点',
    guideName: '軌道管制官・アキラ',
    guideLine: 'レーザー隔壁を解除するには、精密ユニットとエネルギーセルの供給が必要だ！',
    clearLine: '軌道エレベーター区画が開放された！超高密度クリスタルを回収しよう！',
    gateStyle: 'reiwa_laser_gate',
    mission: {
      kind: 'gather_and_deliver',
      currencyCost: 680,
      materials: [
        { itemId: 'precision_unit', amount: 5 },
        { itemId: 'energy_cell', amount: 4 },
      ],
      objectiveLabel: '680M・精密ユニット5個・エネルギーセル4個をレーザー門へ供給しよう',
    },
    rewardCurrency: 1150,
    groundColor: 0xc9dff2,
    roadColor: 0xb4c8de,
    accentColor: 0x8c5cff,
    chests: [
      {
        id: 'reiwa_z2_chest_1',
        localX: 6.8,
        localZ: 3.8,
        rewardCurrency: 720,
        rewardMaterial: { itemId: 'precision_unit', amount: 4 },
        label: '軌道コンテナ',
      },
      {
        id: 'reiwa_z2_chest_2',
        localX: -6.8,
        localZ: -5.4,
        rewardCurrency: 850,
        rewardMaterial: { itemId: 'ai_chip', amount: 3 },
        label: '量子バッテリー箱',
      },
    ],
    nodes: [
      {
        id: 'reiwa_z2_node_1',
        localX: 6.2,
        localZ: -1.6,
        itemId: 'rare_metal',
        rewardMultiplier: 3,
        kind: 'crystal_vein',
      },
      {
        id: 'reiwa_z2_node_2',
        localX: -6.2,
        localZ: 1.6,
        itemId: 'energy_cell',
        rewardMultiplier: 3,
        kind: 'crystal_vein',
      },
      {
        id: 'reiwa_z2_node_3',
        localX: 5.6,
        localZ: -6.2,
        itemId: 'ai_chip',
        rewardMultiplier: 2,
        kind: 'relic_crate',
      },
    ],
    shrine: {
      id: 'reiwa_z2_shrine',
      localX: -5.4,
      localZ: -1.8,
      buffKind: 'gather',
      durationSec: 30,
      label: '量子オーバークロック塔',
    },
  },
  {
    id: 'reiwa_zone_3',
    eraId: 'reiwa',
    zoneIndex: 3,
    name: 'シンギュラリティ・未来中枢',
    subtitle: '人とAIが共創する星間ゲートウェイ',
    guideName: '統括AI・ソラ',
    guideLine: '最後のスターゲートを起動します。精密ユニットとAIチップを接続してください。',
    clearLine: 'シンギュラリティ到達！日本史の叡智が未来の星々へ繋がりました！',
    gateStyle: 'reiwa_stargate',
    mission: {
      kind: 'gather_and_deliver',
      currencyCost: 1550,
      materials: [
        { itemId: 'precision_unit', amount: 8 },
        { itemId: 'ai_chip', amount: 4 },
      ],
      objectiveLabel: '1550M・精密ユニット8個・AIチップ4個を未来中枢へ接続しよう',
    },
    rewardCurrency: 2600,
    groundColor: 0xe2f2ff,
    roadColor: 0xd0e6fa,
    accentColor: 0x32ffb8,
    chests: [
      {
        id: 'reiwa_z3_chest_1',
        localX: -7.0,
        localZ: 3.2,
        rewardCurrency: 1650,
        rewardMaterial: { itemId: 'precision_unit', amount: 6 },
        label: '星間データ金庫',
      },
      {
        id: 'reiwa_z3_chest_2',
        localX: 7.0,
        localZ: 3.2,
        rewardCurrency: 2100,
        rewardMaterial: { itemId: 'ai_chip', amount: 5 },
        label: 'シンギュラリティ結晶箱',
      },
    ],
    nodes: [
      {
        id: 'reiwa_z3_node_1',
        localX: -6.2,
        localZ: -2.4,
        itemId: 'ai_chip',
        rewardMultiplier: 3,
        kind: 'relic_crate',
      },
      {
        id: 'reiwa_z3_node_2',
        localX: 6.2,
        localZ: -2.4,
        itemId: 'rare_metal',
        rewardMultiplier: 4,
        kind: 'crystal_vein',
      },
      {
        id: 'reiwa_z3_node_3',
        localX: -5.6,
        localZ: -6.4,
        itemId: 'energy_cell',
        rewardMultiplier: 4,
        kind: 'crystal_vein',
      },
    ],
    shrine: {
      id: 'reiwa_z3_shrine',
      localX: 5.4,
      localZ: -6.0,
      buffKind: 'income',
      durationSec: 35,
      label: 'シンギュラリティ・コア',
    },
  },
];

/** 全4時代のフロンティア区画テーブル（時代ごとに3区画） */
export const FRONTIER_ZONES_BY_ERA: Record<
  EraId,
  [FrontierZoneConfig, FrontierZoneConfig, FrontierZoneConfig]
> = {
  jomon: JOMON_FRONTIER_ZONES,
  edo: EDO_FRONTIER_ZONES,
  meiji: MEIJI_FRONTIER_ZONES,
  reiwa: REIWA_FRONTIER_ZONES,
};

/** 指定時代のフロンティア3区画一覧を取得する */
export function getFrontierZonesForEra(
  eraId: EraId
): readonly [FrontierZoneConfig, FrontierZoneConfig, FrontierZoneConfig] {
  return FRONTIER_ZONES_BY_ERA[eraId];
}
