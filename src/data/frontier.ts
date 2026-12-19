import { TILE_SIZE } from './eras';
import type {
  EraConfig,
  EraId,
  FrontierAreaIndex,
  FrontierBuffKind,
  FrontierChestDef,
  FrontierGateEdge,
  FrontierGateStyle,
  FrontierGridCoord,
  FrontierMissionKind,
  FrontierNodeDef,
  FrontierNodeKind,
  FrontierProcessorDef,
  FrontierProcessorStyle,
  FrontierVillagerConfig,
  FrontierZoneConfig,
  ItemId,
  MaterialCostItem,
} from '../types/game';

/** 1時代あたりのフロンティア総エリア数（縦横3マスずつ = 9エリア） */
export const FRONTIER_AREA_COUNT = 9;

/** 3×3オーバーワールドの1辺エリア数 */
export const FRONTIER_GRID_SIZE = 3;

/** 1エリアあたりの縦横タイル数（9×9タイル） */
export const FRONTIER_CELL_TILES = 9;

/** 1エリアあたりのワールド寸法（9 * 2.6m = 23.4m） */
export const FRONTIER_CELL_WORLD_SIZE = FRONTIER_CELL_TILES * TILE_SIZE;

/** 後方互換用定数（横幅・奥行きとも9タイル） */
export const FRONTIER_ZONE_WIDTH_TILES = FRONTIER_CELL_TILES;
export const FRONTIER_ZONE_DEPTH_TILES = FRONTIER_CELL_TILES;

/**
 * 3×3オーバーワールドの渦巻き隣接レイアウト（中央エリア1から反時計回りに解放）：
 *   NW:5(-1,-1) ← N:4(0,-1) ← NE:3(+1,-1)
 *       ↓                       ↑
 *    W:6(-1,0)   C:1(0,0)  →  E:2(+1,0)
 *       ↓
 *   SW:7(-1,+1) → S:8(0,+1) → SE:9(+1,+1)[祭壇]
 */
export const FRONTIER_SPIRAL_COORDS: Record<
  FrontierAreaIndex,
  { col: FrontierGridCoord; row: FrontierGridCoord; gateEdge: FrontierGateEdge }
> = {
  1: { col: 0, row: 0, gateEdge: 'east' },
  2: { col: 1, row: 0, gateEdge: 'north' },
  3: { col: 1, row: -1, gateEdge: 'west' },
  4: { col: 0, row: -1, gateEdge: 'west' },
  5: { col: -1, row: -1, gateEdge: 'south' },
  6: { col: -1, row: 0, gateEdge: 'south' },
  7: { col: -1, row: 1, gateEdge: 'east' },
  8: { col: 0, row: 1, gateEdge: 'east' },
  9: { col: 1, row: 1, gateEdge: 'altar' },
};

/** 3×3フロンティア区画のグリッド境界およびワールド基準座標 */
export interface FrontierZoneGridBounds {
  gridCol: FrontierGridCoord;
  gridRow: FrontierGridCoord;
  gateEdge: FrontierGateEdge;
  minGridX: number;
  maxGridX: number;
  minGridZ: number;
  maxGridZ: number;
  /** 後方互換用：ゲートのグリッドZ座標 */
  gateGridZ: number;
  minWorldX: number;
  maxWorldX: number;
  minWorldZ: number;
  maxWorldZ: number;
  centerWorldX: number;
  centerWorldZ: number;
  gateWorldX: number;
  gateWorldZ: number;
  /** ゲート3DモデルのY回転角（南北辺・祭壇は 0、東西辺は Math.PI / 2） */
  gateRotY: number;
}

/**
 * 3×3グリッドにおけるエリア境界（areaIndex: 1..9）のグリッド・ワールド座標を計算する。
 * - 各セルは 9×9 タイル（23.4m × 23.4m、半幅 11.7m）で隙間なく隣接配置。
 * - 関所ゲート1..8は隣接セルとの共有境界（±11.7m）上に配置。
 * - エリア9の 'altar'（時代ワープ大祭壇）はエリア9内部の北側正面（localZ = -5.6m）へ配置。
 */
export function getFrontierZoneGridBounds(
  _era: EraConfig,
  areaIndex: FrontierAreaIndex
): FrontierZoneGridBounds {
  const coord = FRONTIER_SPIRAL_COORDS[areaIndex];
  const halfTiles = Math.floor(FRONTIER_CELL_TILES / 2);
  const centerGridX = coord.col * FRONTIER_CELL_TILES;
  const centerGridZ = coord.row * FRONTIER_CELL_TILES;

  const minGridX = centerGridX - halfTiles;
  const maxGridX = centerGridX + halfTiles;
  const minGridZ = centerGridZ - halfTiles;
  const maxGridZ = centerGridZ + halfTiles;

  const centerWorldX = coord.col * FRONTIER_CELL_WORLD_SIZE;
  const centerWorldZ = coord.row * FRONTIER_CELL_WORLD_SIZE;
  const halfWorld = FRONTIER_CELL_WORLD_SIZE * 0.5;

  const minWorldX = centerWorldX - halfWorld;
  const maxWorldX = centerWorldX + halfWorld;
  const minWorldZ = centerWorldZ - halfWorld;
  const maxWorldZ = centerWorldZ + halfWorld;

  let gateWorldX = centerWorldX;
  let gateWorldZ = centerWorldZ;
  let gateRotY = 0;

  switch (coord.gateEdge) {
    case 'east':
      gateWorldX = maxWorldX;
      gateWorldZ = centerWorldZ;
      gateRotY = Math.PI / 2;
      break;
    case 'west':
      gateWorldX = minWorldX;
      gateWorldZ = centerWorldZ;
      gateRotY = Math.PI / 2;
      break;
    case 'north':
      gateWorldX = centerWorldX;
      gateWorldZ = minWorldZ;
      gateRotY = 0;
      break;
    case 'south':
      gateWorldX = centerWorldX;
      gateWorldZ = maxWorldZ;
      gateRotY = 0;
      break;
    case 'altar':
      gateWorldX = centerWorldX;
      gateWorldZ = centerWorldZ - 5.6;
      gateRotY = 0;
      break;
  }

  return {
    gridCol: coord.col,
    gridRow: coord.row,
    gateEdge: coord.gateEdge,
    minGridX,
    maxGridX,
    minGridZ,
    maxGridZ,
    gateGridZ: gateWorldZ / TILE_SIZE,
    minWorldX,
    maxWorldX,
    minWorldZ,
    maxWorldZ,
    centerWorldX,
    centerWorldZ,
    gateWorldX,
    gateWorldZ,
    gateRotY,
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
// 全4時代 × 3×3グリッド9エリア（計36エリア）の単一特化マスタ生成ヘルパー
// ---------------------------------------------------------------------------

interface ProcessorSeed {
  label: string;
  inputItemId: ItemId;
  outputItemId: ItemId;
  processSeconds: number;
  style: FrontierProcessorStyle;
}

interface AreaSeed {
  eraId: EraId;
  areaIndex: FrontierAreaIndex;
  name: string;
  subtitle: string;
  specialtySummary: string;
  incidentTitle: string;
  incidentSummary: string;
  signatureResource: ItemId;
  nodeKind: FrontierNodeKind;
  /** エリア1にも FrontierSystem 採取ノードを配置する場合 true（江戸・明治・令和） */
  spawnNodesInArea1?: boolean;
  rewardMultiplier?: number;
  processor?: ProcessorSeed;
  gateStyle: FrontierGateStyle;
  missionKind: FrontierMissionKind;
  currencyCost: number;
  materials: MaterialCostItem[];
  objectiveLabel: string;
  rewardCurrency: number;
  groundColor: number;
  roadColor: number;
  accentColor: number;
  villager: {
    name: string;
    role: string;
    icon: string;
    robeColor: number;
    accentColor: number;
    introLines: [string, string] | [string, string, string];
    reminderLine: string;
    solvedLines: [string, string];
  };
  chestLabel: string;
  chestRewardCurrency: number;
  chestRewardAmount: number;
  shrineLabel: string;
  shrineBuffKind: FrontierBuffKind;
  shrineDurationSec: number;
}

/** エリア1（西〜北西の採取タイル上）の4採取ノード相対座標 */
const AREA1_HARVEST_NODE_COORDS: readonly [number, number][] = [
  [-9.0, -6.2],
  [-6.0, -6.2],
  [-9.0, -3.2],
  [-6.0, -3.2],
];

/** 加工ステーション併設エリア（2..8）の北西採取クラスター4座標 */
const PROCESSOR_AREA_NODE_COORDS: readonly [number, number][] = [
  [-7.8, -7.2],
  [-4.2, -7.2],
  [-7.8, -3.6],
  [-4.2, -3.6],
];

/** 採取特化エリア（2..8）の対角4座標（十字路・境界ゲートから完全退避） */
const GATHER_AREA_NODE_COORDS: readonly [number, number][] = [
  [-7.6, -6.8],
  [-4.4, -4.2],
  [4.8, 4.4],
  [7.8, 7.0],
];

/** エリア9（大祭壇エリア）の左右対称4採取ノード座標（北中央の大祭壇から退避） */
const ALTAR_AREA_NODE_COORDS: readonly [number, number][] = [
  [-7.6, -6.0],
  [-7.6, 5.0],
  [7.6, -6.0],
  [7.6, 5.0],
];

/**
 * 9×9（23.4m × 23.4m）の各セル内で、道路・関所・加工機・村人・採取ノード・宝箱・祠が
 * 一切重ならないよう安全に配置して FrontierZoneConfig を生成する。
 */
function buildFrontierZone(seed: AreaSeed): FrontierZoneConfig {
  const { eraId, areaIndex } = seed;
  const zoneId = `${eraId}_zone_${areaIndex}`;
  const coord = FRONTIER_SPIRAL_COORDS[areaIndex];
  const isBaseCamp = areaIndex === 1;
  const isAltarArea = areaIndex === 9;
  const hasProcessor = Boolean(seed.processor);

  // 1. 村人NPCの安全配置
  let villagerLocalX = -3.8;
  let villagerLocalZ = 3.8;
  if (isBaseCamp) {
    villagerLocalX = 6.4;
    villagerLocalZ = -3.2;
  } else if (hasProcessor) {
    villagerLocalX = 4.4;
    villagerLocalZ = -4.2;
  } else if (isAltarArea) {
    villagerLocalX = -3.8;
    villagerLocalZ = 3.4;
  }

  const villager: FrontierVillagerConfig = {
    id: `${eraId}_a${areaIndex}_villager`,
    name: seed.villager.name,
    role: seed.villager.role,
    icon: seed.villager.icon,
    robeColor: seed.villager.robeColor,
    accentColor: seed.villager.accentColor,
    localX: villagerLocalX,
    localZ: villagerLocalZ,
    introLines: seed.villager.introLines,
    reminderLine: seed.villager.reminderLine,
    solvedLines: seed.villager.solvedLines,
  };

  // 2. 単一リソース採取ノード（縄文エリア1のみ IslandWorld 黄金水田を使用）
  const nodes: FrontierNodeDef[] = [];
  const shouldSpawnNodes = !isBaseCamp || Boolean(seed.spawnNodesInArea1);
  if (shouldSpawnNodes) {
    const coords = isBaseCamp
      ? AREA1_HARVEST_NODE_COORDS
      : isAltarArea
        ? ALTAR_AREA_NODE_COORDS
        : hasProcessor
          ? PROCESSOR_AREA_NODE_COORDS
          : GATHER_AREA_NODE_COORDS;
    const mult = seed.rewardMultiplier ?? Math.min(4, 1 + Math.floor(areaIndex / 3));
    for (let i = 0; i < coords.length; i++) {
      const pair = coords[i];
      if (!pair) continue;
      nodes.push({
        id: `${eraId}_a${areaIndex}_node_${i + 1}`,
        localX: pair[0],
        localZ: pair[1],
        itemId: seed.signatureResource,
        rewardMultiplier: mult,
        kind: seed.nodeKind,
      });
    }
  }

  // 3. エリア専用加工ステーション（該当エリアのみ南東区画 (5.4, 4.8) に配置）
  const processor: FrontierProcessorDef | undefined = seed.processor
    ? {
        id: `${eraId}_a${areaIndex}_${seed.processor.style}`,
        label: seed.processor.label,
        inputItemId: seed.processor.inputItemId,
        outputItemId: seed.processor.outputItemId,
        processSeconds: seed.processor.processSeconds,
        style: seed.processor.style,
        localX: 5.4,
        localZ: 4.8,
      }
    : undefined;

  // 4. 宝箱（エリア2..9のみ配置）
  const chests: FrontierChestDef[] = isBaseCamp
    ? []
    : [
        {
          id: `${eraId}_a${areaIndex}_chest_1`,
          localX: isAltarArea ? 3.8 : hasProcessor ? -6.8 : 7.4,
          localZ: isAltarArea ? 7.2 : hasProcessor ? 6.4 : -6.6,
          rewardCurrency: seed.chestRewardCurrency,
          rewardMaterial: {
            itemId: seed.processor ? seed.processor.outputItemId : seed.signatureResource,
            amount: seed.chestRewardAmount,
            sourceAreaIndex: areaIndex,
          },
          label: seed.chestLabel,
        },
      ];

  // 5. バフ祠
  const shrine = {
    id: `${eraId}_a${areaIndex}_shrine`,
    localX: isBaseCamp ? 6.4 : isAltarArea ? -4.0 : hasProcessor ? 8.2 : -7.8,
    localZ: isBaseCamp ? 4.8 : isAltarArea ? 7.8 : hasProcessor ? -7.6 : 7.4,
    buffKind: seed.shrineBuffKind,
    durationSec: seed.shrineDurationSec,
    label: seed.shrineLabel,
  };

  const signatureResourceAreaHint = isBaseCamp
    ? 'エリア1（拠点）で採取'
    : hasProcessor
      ? `エリア${areaIndex}で採取・加工`
      : `エリア${areaIndex}で採取`;

  return {
    id: zoneId,
    eraId,
    zoneIndex: areaIndex,
    gridCol: coord.col,
    gridRow: coord.row,
    gateEdge: coord.gateEdge,
    name: seed.name,
    subtitle: seed.subtitle,
    specialtySummary: seed.specialtySummary,
    incidentTitle: seed.incidentTitle,
    incidentSummary: seed.incidentSummary,
    signatureResource: seed.signatureResource,
    signatureResourceAreaHint,
    processor,
    villager,
    guideName: villager.name,
    guideLine: villager.introLines[0],
    clearLine: villager.solvedLines[0],
    gateStyle: seed.gateStyle,
    mission: {
      kind: seed.missionKind,
      requireTalkToVillager: true,
      currencyCost: seed.currencyCost,
      materials: seed.materials,
      objectiveLabel: seed.objectiveLabel,
    },
    rewardCurrency: seed.rewardCurrency,
    groundColor: seed.groundColor,
    roadColor: seed.roadColor,
    accentColor: seed.accentColor,
    chests,
    nodes,
    shrine,
  };
}

// ---------------------------------------------------------------------------
// 時代1：縄文・弥生時代（3×3 = 9エリア・各エリア単一特化）
// ---------------------------------------------------------------------------
const JOMON_FRONTIER_ZONES: readonly FrontierZoneConfig[] = [
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 1,
    name: 'はじまりの稲穂村',
    subtitle: 'お米だけを育てる出発の箱庭',
    specialtySummary: 'お米のみ採取',
    incidentTitle: '「村の食いぶちを確保せよ」',
    incidentSummary: 'まずは黄金の水田で稲を刈り、高床倉庫へ納品してお米を12俵集めよう！',
    signatureResource: 'crop',
    nodeKind: 'relic_crate',
    gateStyle: 'jomon_torii',
    missionKind: 'deliver',
    currencyCost: 12,
    materials: [],
    objectiveLabel: '稲を刈ってお米12俵を集め東の関所へ！',
    rewardCurrency: 15,
    groundColor: 0x76d148,
    roadColor: 0xe6c88e,
    accentColor: 0xe8a838,
    villager: {
      name: '村長タケル',
      role: '稲穂村の長老',
      icon: '🧔',
      robeColor: 0x9c6b43,
      accentColor: 0xe8a838,
      introLines: [
        'よく来てくれた！まずは村の食いぶちを確保せねばならん。',
        '西の黄金水田で稲を刈り、高床倉庫へ納品してお米12俵を東の関所へ届けてくれ！',
      ],
      reminderLine: '水田で稲を刈ってお米を12俵貯めたら、東の関所へ運んでくれ！',
      solvedLines: [
        '見事じゃ！これでお米の備えはバッチリだ。',
        '東の「イノシシの狩場と焚き火」が開いたぞ！狩りと焼き肉に挑戦じゃ！',
      ],
    },
    chestLabel: '村長の備蓄箱',
    chestRewardCurrency: 12,
    chestRewardAmount: 1,
    shrineLabel: '旅立ちの石碑',
    shrineBuffKind: 'speed',
    shrineDurationSec: 25,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 2,
    name: 'イノシシの狩場と焚き火',
    subtitle: '狩猟と焼き肉だけに特化した草原',
    specialtySummary: 'イノシシ狩り＆焼き肉',
    incidentTitle: '「冬の飢えを救う肉料理」',
    incidentSummary: 'イノシシを狩って生肉を焚き火で焼き、焼き肉×2とお米15俵を北の関所へ！',
    signatureResource: 'raw_meat',
    nodeKind: 'wild_hunt',
    rewardMultiplier: 2,
    processor: {
      label: '焚き火調理場',
      inputItemId: 'raw_meat',
      outputItemId: 'cooked_meat',
      processSeconds: 2.2,
      style: 'campfire',
    },
    gateStyle: 'jomon_torii',
    missionKind: 'gather_and_deliver',
    currencyCost: 15,
    materials: [{ itemId: 'cooked_meat', amount: 2, sourceAreaIndex: 2 }],
    objectiveLabel: '焼き肉×2・お米15俵を北の関所へ届けよう',
    rewardCurrency: 26,
    groundColor: 0x73c44b,
    roadColor: 0xe0c086,
    accentColor: 0xe6683c,
    villager: {
      name: '猟師ゴロウ',
      role: '草原のイノシシ猟師',
      icon: '🏹',
      robeColor: 0x8f3a2e,
      accentColor: 0xf0c975,
      introLines: [
        'ここはイノシシ狩りと焚き火だけの特設狩場だ！',
        'イノシシから生肉を獲って焚き火で焼き、「焼き肉」2個とお米15俵を北の関所へ頼むぜ！',
      ],
      reminderLine: '生肉を焚き火に入れて「焼き肉」2個を作り、北の関所へ運んでくれ！',
      solvedLines: [
        'ジュワッと香ばしい最高の焼き肉だ！これで冬も乗り切れるぜ！',
        '北の「大杉の伐採林と製材場」が開いた！次は木材づくりだな！',
      ],
    },
    chestLabel: '猟師の燻製籠',
    chestRewardCurrency: 18,
    chestRewardAmount: 1,
    shrineLabel: '豊猟の焚き火碑',
    shrineBuffKind: 'gather',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 3,
    name: '大杉の伐採林と製材場',
    subtitle: '巨木伐採と製材だけに特化した杜',
    specialtySummary: '伐採＆木材加工',
    incidentTitle: '「竪穴住居の修繕」',
    incidentSummary: '大杉を伐採して製材場で木材へ加工し、エリア2の焼き肉と一緒に西の関所へ！',
    signatureResource: 'log',
    nodeKind: 'ancient_tree',
    rewardMultiplier: 2,
    processor: {
      label: '大杉の製材場',
      inputItemId: 'log',
      outputItemId: 'lumber',
      processSeconds: 2.4,
      style: 'sawmill',
    },
    gateStyle: 'jomon_torii',
    missionKind: 'gather_and_deliver',
    currencyCost: 22,
    materials: [
      { itemId: 'lumber', amount: 2, sourceAreaIndex: 3 },
      { itemId: 'cooked_meat', amount: 1, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '木材×2・焼き肉×1(エリア2)・お米22俵を西の関所へ',
    rewardCurrency: 38,
    groundColor: 0x5fb846,
    roadColor: 0xd8b87e,
    accentColor: 0x8bc34a,
    villager: {
      name: '大工モモ',
      role: '竪穴住居の宮大工',
      icon: '🪓',
      robeColor: 0x5c7a3b,
      accentColor: 0xf2d194,
      introLines: [
        '嵐で竪穴住居の柱が傷んじゃったの！ここでは丸太を伐って「木材」に製材できるよ！',
        '木材×2と、大工みんなの腹ごしらえにエリア2の焼き肉×1を西の関所へ運んで！',
      ],
      reminderLine: '丸太を製材して木材×2と、エリア2の焼き肉×1を西の関所へ届けてね！',
      solvedLines: [
        'まっすぐ丈夫な杉木材が揃ったわ！竪穴住居がピカピカになったよ！',
        '西の「赤土の川岸」への道が開いたわ！粘土採掘へ行ってみよう！',
      ],
    },
    chestLabel: '大工の道具箱',
    chestRewardCurrency: 26,
    chestRewardAmount: 1,
    shrineLabel: '疾風の杉柱',
    shrineBuffKind: 'speed',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 4,
    name: '赤土の川岸',
    subtitle: '縄文粘土だけが採れる陶芸の岸辺',
    specialtySummary: '縄文粘土のみ採取',
    incidentTitle: '「縄文土器づくり革命」',
    incidentSummary: '煮炊きできる縄文土器を焼くため、赤土粘土とエリア3の木材を西の関所へ！',
    signatureResource: 'clay_pot',
    nodeKind: 'relic_crate',
    rewardMultiplier: 2,
    gateStyle: 'jomon_megalith',
    missionKind: 'gather_and_deliver',
    currencyCost: 32,
    materials: [
      { itemId: 'clay_pot', amount: 3, sourceAreaIndex: 4 },
      { itemId: 'lumber', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: '縄文粘土×3・木材×2(エリア3)・お米32俵を西の関所へ',
    rewardCurrency: 52,
    groundColor: 0x84b84d,
    roadColor: 0xd8b27c,
    accentColor: 0xc97b4b,
    villager: {
      name: '土器師ハナ',
      role: '縄文の陶工',
      icon: '🏺',
      robeColor: 0xb85e3a,
      accentColor: 0xf2d194,
      introLines: [
        'この川岸では極上の「縄文粘土」だけが採れるのよ！',
        '縄文粘土×3と、窯を焚くための木材×2（エリア3）を西の関所へ届けて！',
      ],
      reminderLine: '縄文粘土×3とエリア3の木材×2、お米32俵を西の関所へ運んでね！',
      solvedLines: [
        '立派な縄文土器が焼き上がったわ！これで木の実も魚も煮炊きできる！',
        '西の「黒曜石の渓谷」へ通じたわよ！',
      ],
    },
    chestLabel: '陶工の赤土壺',
    chestRewardCurrency: 36,
    chestRewardAmount: 2,
    shrineLabel: '炎の窯祠',
    shrineBuffKind: 'gather',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 5,
    name: '黒曜石の渓谷',
    subtitle: '鋭い黒曜石だけが眠る岩場',
    specialtySummary: '黒曜石のみ採掘',
    incidentTitle: '「最強の石槍づくり」',
    incidentSummary: '切れ味抜群の黒曜石を切り出し、エリア2の焼き肉と南の関所へ届けよう！',
    signatureResource: 'obsidian',
    nodeKind: 'rich_ore',
    rewardMultiplier: 2,
    gateStyle: 'jomon_megalith',
    missionKind: 'gather_and_deliver',
    currencyCost: 44,
    materials: [
      { itemId: 'obsidian', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'cooked_meat', amount: 2, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '黒曜石×3・焼き肉×2(エリア2)・お米44俵を南の関所へ',
    rewardCurrency: 70,
    groundColor: 0x5c9658,
    roadColor: 0xbfb092,
    accentColor: 0x5b74a8,
    villager: {
      name: '石器職人イワオ',
      role: '黒曜石の匠',
      icon: '⛏️',
      robeColor: 0x454e5e,
      accentColor: 0x7cb0e8,
      introLines: [
        'この渓谷で採れる漆黒の「黒曜石」は、最強の石槍になるぞ！',
        '黒曜石×3と、鍛える職人のスタミナ源に焼き肉×2（エリア2）を南の関所へ頼む！',
      ],
      reminderLine: '黒曜石×3とエリア2の焼き肉×2、お米44俵を南の関所へ届けよう！',
      solvedLines: [
        'キレ味抜群の黒曜石の石槍が完成したぞ！',
        '南の「翡翠の清流」が開通した。神秘の勾玉を探しに行こう！',
      ],
    },
    chestLabel: '黒曜石の秘蔵箱',
    chestRewardCurrency: 50,
    chestRewardAmount: 2,
    shrineLabel: '剛腕の巨石碑',
    shrineBuffKind: 'income',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 6,
    name: '翡翠の清流',
    subtitle: '碧き翡翠の勾玉だけが輝く川辺',
    specialtySummary: '翡翠の勾玉のみ採取',
    incidentTitle: '「部族間の和睦」',
    incidentSummary: '宝玉・翡翠の勾玉とエリア4の縄文粘土を納め、部族同士の絆を結ぼう！',
    signatureResource: 'jade_magatama',
    nodeKind: 'crystal_vein',
    rewardMultiplier: 3,
    gateStyle: 'jomon_megalith',
    missionKind: 'gather_and_deliver',
    currencyCost: 58,
    materials: [
      { itemId: 'jade_magatama', amount: 3, sourceAreaIndex: 6 },
      { itemId: 'clay_pot', amount: 2, sourceAreaIndex: 4 },
    ],
    objectiveLabel: '翡翠×3・縄文粘土×2(エリア4)・お米58俵を南の関所へ',
    rewardCurrency: 92,
    groundColor: 0x5ec286,
    roadColor: 0xdbe6c8,
    accentColor: 0x2ecc71,
    villager: {
      name: '玉造りヒスイ',
      role: '翡翠の勾玉職人',
      icon: '💎',
      robeColor: 0x227858,
      accentColor: 0x8ef5c2,
      introLines: [
        '澄んだ清流から採れる「翡翠の勾玉」は、部族の和睦を結ぶ尊い宝玉よ。',
        '翡翠×3と、宝玉を納める壺用の縄文粘土×2（エリア4）を南の関所へ届けて！',
      ],
      reminderLine: '翡翠×3とエリア4の縄文粘土×2を南の関所へ納めよう！',
      solvedLines: [
        'まばゆい勾玉が部族の心を一つにしたわ！',
        '南の「貝塚の交易浜」へ進めるようになったよ！',
      ],
    },
    chestLabel: '翡翠の玉手箱',
    chestRewardCurrency: 68,
    chestRewardAmount: 2,
    shrineLabel: '清流の翡翠祠',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 7,
    name: '貝塚の交易浜',
    subtitle: '海の幸・鮮魚だけが揚がる浜辺',
    specialtySummary: '鮮魚のみ漁獲',
    incidentTitle: '「海辺の物々交換」',
    incidentSummary: '獲れたての鮮魚と丸木舟用の木材（エリア3）を東の関所へ届けよう！',
    signatureResource: 'fish',
    nodeKind: 'relic_crate',
    rewardMultiplier: 3,
    gateStyle: 'jomon_sanctuary',
    missionKind: 'gather_and_deliver',
    currencyCost: 76,
    materials: [
      { itemId: 'fish', amount: 3, sourceAreaIndex: 7 },
      { itemId: 'lumber', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: '鮮魚×3・木材×2(エリア3)・お米76俵を東の関所へ',
    rewardCurrency: 118,
    groundColor: 0x76c98a,
    roadColor: 0xead8a8,
    accentColor: 0x3b8fd4,
    villager: {
      name: '浜の漁師シロウ',
      role: '丸木舟の漁師',
      icon: '🐟',
      robeColor: 0x2a668a,
      accentColor: 0x9be2ff,
      introLines: [
        'ここは海の幸「鮮魚」だけが揚がる豊かな交易浜だ！',
        '鮮魚×3と、交易用の丸木舟を直す木材×2（エリア3）を東の関所へ運んでくれ！',
      ],
      reminderLine: '鮮魚×3とエリア3の木材×2、お米76俵を東の関所へ運ぼう！',
      solvedLines: [
        '大漁だあ！海の物々交換が大盛り上がりになったぜ！',
        '東の「クニの会議丘」への道が開いたぞ！',
      ],
    },
    chestLabel: '浜辺の貝殻箱',
    chestRewardCurrency: 86,
    chestRewardAmount: 2,
    shrineLabel: '潮風の恵み祠',
    shrineBuffKind: 'gather',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 8,
    name: 'クニの会議丘',
    subtitle: '祭祀用の霊石だけが採れる見晴らし丘',
    specialtySummary: '霊石のみ採掘',
    incidentTitle: '「クニ統一の大祭」',
    incidentSummary: '霊石・黒曜石（エリア5）・焼き肉（エリア2）を揃えてクニ統一の大祭を開こう！',
    signatureResource: 'raw_stone',
    nodeKind: 'rich_ore',
    rewardMultiplier: 3,
    gateStyle: 'jomon_sanctuary',
    missionKind: 'gather_and_deliver',
    currencyCost: 98,
    materials: [
      { itemId: 'raw_stone', amount: 3, sourceAreaIndex: 8 },
      { itemId: 'obsidian', amount: 2, sourceAreaIndex: 5 },
      { itemId: 'cooked_meat', amount: 2, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '霊石×3・黒曜石×2(エリア5)・焼き肉×2(エリア2)を東の関所へ',
    rewardCurrency: 150,
    groundColor: 0x98cc58,
    roadColor: 0xead89c,
    accentColor: 0xf5b82e,
    villager: {
      name: '族長ミヅホ',
      role: 'クニ会議の司会役',
      icon: '🪨',
      robeColor: 0xb88b2e,
      accentColor: 0xfff0b3,
      introLines: [
        'いよいよクニを一つにまとめる大祭をこの会議丘で開くぞ！',
        'ここの霊石×3、エリア5の黒曜石×2、エリア2の焼き肉×2を東の関所へ集めてくれ！',
      ],
      reminderLine: '霊石×3・黒曜石×2(エリア5)・焼き肉×2(エリア2)を東の関所へ！',
      solvedLines: [
        'クニじゅうの民が手を結んだ！いよいよ最後は「邪馬台・卑弥呼の聖域」じゃ！',
        '東の聖域へ進み、新時代への扉を開いてくれ！',
      ],
    },
    chestLabel: '族長の祭祀箱',
    chestRewardCurrency: 112,
    chestRewardAmount: 2,
    shrineLabel: '統一の石柱社',
    shrineBuffKind: 'income',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 9,
    name: '邪馬台・卑弥呼の聖域',
    subtitle: '翡翠と時代ワープ大祭壇が眠る聖地',
    specialtySummary: '翡翠＆時代ワープ祭壇',
    incidentTitle: '「卑弥呼の託宣・新時代への扉」',
    incidentSummary: '翡翠×3・黒曜石×2(エリア5)・木材×2(エリア3)を大祭壇へ捧げ、江戸時代を解放！',
    signatureResource: 'jade_magatama',
    nodeKind: 'crystal_vein',
    rewardMultiplier: 4,
    gateStyle: 'jomon_sanctuary',
    missionKind: 'gather_and_deliver',
    currencyCost: 125,
    materials: [
      { itemId: 'jade_magatama', amount: 3, sourceAreaIndex: 9 },
      { itemId: 'obsidian', amount: 2, sourceAreaIndex: 5 },
      { itemId: 'lumber', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: '翡翠×3・黒曜石×2(エリア5)・木材×2(エリア3)を大祭壇へ！',
    rewardCurrency: 220,
    groundColor: 0x86d46c,
    roadColor: 0xf2e0ad,
    accentColor: 0xffcf48,
    villager: {
      name: '卑弥呼の使者',
      role: '邪馬台国の巫女',
      icon: '👑',
      robeColor: 0xf0eadc,
      accentColor: 0xe6b830,
      introLines: [
        '女王・卑弥呼の聖域へようこそ。ここで時代を超える大祭壇が目を覚まします。',
        'ここの翡翠×3、エリア5の黒曜石×2、エリア3の木材×2を北の大祭壇へ奉納してください！',
      ],
      reminderLine: '翡翠×3・黒曜石×2(エリア5)・木材×2(エリア3)を聖域の大祭壇へ！',
      solvedLines: [
        '卑弥呼の託宣が響き、新時代への扉が開かれました！',
        '「戦国・江戸時代」が解放されました！🗺️マップから次の時代へ旅立ちましょう！',
      ],
    },
    chestLabel: '卑弥呼の銅鏡函',
    chestRewardCurrency: 160,
    chestRewardAmount: 2,
    shrineLabel: '太陽神の大祭壇祠',
    shrineBuffKind: 'income',
    shrineDurationSec: 40,
  }),
];

// ---------------------------------------------------------------------------
// 時代2：戦国・江戸時代（3×3 = 9エリア・各エリア単一特化）
// ---------------------------------------------------------------------------
const EDO_FRONTIER_ZONES: readonly FrontierZoneConfig[] = [
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 1,
    name: '釣り堀と寿司屋台',
    subtitle: '江戸前の鮮魚だけが揚がる出発拠点',
    specialtySummary: '鮮魚のみ釣り上げ',
    incidentTitle: '「江戸前の朝市開き」',
    incidentSummary: '釣り堀で鮮魚を獲り、寿司屋台で小判を稼いで東の木戸へ届けよう！',
    signatureResource: 'fish',
    nodeKind: 'relic_crate',
    spawnNodesInArea1: true,
    rewardMultiplier: 1,
    gateStyle: 'edo_kido',
    missionKind: 'gather_and_deliver',
    currencyCost: 20,
    materials: [{ itemId: 'fish', amount: 2, sourceAreaIndex: 1 }],
    objectiveLabel: '鮮魚×2・小判20両を東の木戸へ届けよう',
    rewardCurrency: 36,
    groundColor: 0x72c84c,
    roadColor: 0xd8d0be,
    accentColor: 0xd9483b,
    villager: {
      name: '番頭源助',
      role: '日本橋の寿司大将',
      icon: '🍣',
      robeColor: 0x2c4875,
      accentColor: 0xf2c230,
      introLines: [
        'へいらっしゃい！江戸の最初は、西の釣り堀で揚がる「鮮魚」一本勝負でさ！',
        '鮮魚×2と、屋台で稼いだ小判20両を東の木戸へ届けてくだせぇ！',
      ],
      reminderLine: '西の釣り堀で鮮魚×2を獲って、小判20両と東の木戸へ運ぼう！',
      solvedLines: [
        '粋だねえ！江戸前の朝市が大繁盛だ！',
        '東の「炭焼きの里」が開通したぜ！木炭づくりへ行ってみな！',
      ],
    },
    chestLabel: '問屋の千両箱',
    chestRewardCurrency: 28,
    chestRewardAmount: 2,
    shrineLabel: '日本橋の道祖神',
    shrineBuffKind: 'speed',
    shrineDurationSec: 25,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 2,
    name: '炭焼きの里',
    subtitle: '強い火力を生む木炭だけの里',
    specialtySummary: '木炭のみ採取',
    incidentTitle: '「城下町の燃料確保」',
    incidentSummary: '鍛冶場や瓦窯に欠かせない木炭×3を集めて北の木戸へ届けよう！',
    signatureResource: 'charcoal',
    nodeKind: 'ancient_tree',
    rewardMultiplier: 2,
    gateStyle: 'edo_kido',
    missionKind: 'gather_and_deliver',
    currencyCost: 34,
    materials: [{ itemId: 'charcoal', amount: 3, sourceAreaIndex: 2 }],
    objectiveLabel: '木炭×3・小判34両を北の木戸へ届けよう',
    rewardCurrency: 56,
    groundColor: 0x6ba654,
    roadColor: 0xcfc7b4,
    accentColor: 0xff6b2b,
    villager: {
      name: '炭焼き喜平',
      role: '備長炭の名人',
      icon: '🔥',
      robeColor: 0x3b3532,
      accentColor: 0xff7f3f,
      introLines: [
        'この里は良質な「木炭」だけを焼いておるぞ！',
        '木炭×3と小判34両を北の木戸へ届ければ、たたら鉄山への道が開く！',
      ],
      reminderLine: '木炭×3と小判34両を北の木戸へ運んでくれ！',
      solvedLines: [
        'カンカンとよく鳴る極上の木炭だ！',
        '北の「たたら鉄山と刀鍛冶」が開いたぞ！名刀づくりに挑戦じゃ！',
      ],
    },
    chestLabel: '炭焼き窯の蓄え箱',
    chestRewardCurrency: 42,
    chestRewardAmount: 2,
    shrineLabel: '火伏せの稲荷祠',
    shrineBuffKind: 'gather',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 3,
    name: 'たたら鉄山と刀鍛冶',
    subtitle: '鉄鉱石採掘と日本刀鍛造の専用区画',
    specialtySummary: '鉄鉱石＆日本刀鍛造',
    incidentTitle: '「名刀鍛造の挑戦」',
    incidentSummary: '鉄鉱石を刀鍛冶の炉で日本刀へ鍛え、エリア2の木炭と西の木戸へ！',
    signatureResource: 'iron_ore',
    nodeKind: 'rich_ore',
    rewardMultiplier: 2,
    processor: {
      label: '刀鍛冶の炉',
      inputItemId: 'iron_ore',
      outputItemId: 'katana',
      processSeconds: 2.6,
      style: 'forge',
    },
    gateStyle: 'edo_kido',
    missionKind: 'gather_and_deliver',
    currencyCost: 52,
    materials: [
      { itemId: 'katana', amount: 2, sourceAreaIndex: 3 },
      { itemId: 'charcoal', amount: 2, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '日本刀×2・木炭×2(エリア2)・小判52両を西の木戸へ',
    rewardCurrency: 84,
    groundColor: 0x6f8f5c,
    roadColor: 0xc5bdb0,
    accentColor: 0xc92c2c,
    villager: {
      name: '刀匠正宗',
      role: 'たたらの刀鍛冶',
      icon: '⚔️',
      robeColor: 0x5c2626,
      accentColor: 0xe6e6f0,
      introLines: [
        'ここは「鉄鉱石」を掘り、炉で「日本刀」を鍛える専門区画だ！',
        '鍛え上げた日本刀×2と、炉にくべる木炭×2（エリア2）を西の木戸へ運んでくれ！',
      ],
      reminderLine: '鉄鉱石を炉で日本刀×2に鍛え、エリア2の木炭×2と西の木戸へ！',
      solvedLines: [
        '曇りなき刃紋！天下無双の名刀が仕上がったぞ！',
        '西の「石切場と瓦窯」が開いた。火事に強い瓦を焼きに行こう！',
      ],
    },
    chestLabel: '刀匠の玉鋼箱',
    chestRewardCurrency: 64,
    chestRewardAmount: 1,
    shrineLabel: 'ふいごの鍛冶祠',
    shrineBuffKind: 'income',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 4,
    name: '石切場と瓦窯',
    subtitle: '原石切り出しと瓦焼きだけの工房',
    specialtySummary: '原石＆瓦焼き加工',
    incidentTitle: '「江戸の大火を防ぐ瓦屋根」',
    incidentSummary: '原石を瓦窯で石材・瓦へ焼き上げ、エリア2の木炭と西の関所へ届けよう！',
    signatureResource: 'raw_stone',
    nodeKind: 'rich_ore',
    rewardMultiplier: 2,
    processor: {
      label: '江戸の瓦窯',
      inputItemId: 'raw_stone',
      outputItemId: 'roof_tile',
      processSeconds: 2.5,
      style: 'kiln',
    },
    gateStyle: 'edo_sekisho',
    missionKind: 'gather_and_deliver',
    currencyCost: 74,
    materials: [
      { itemId: 'roof_tile', amount: 2, sourceAreaIndex: 4 },
      { itemId: 'charcoal', amount: 2, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '石材・瓦×2・木炭×2(エリア2)・小判74両を西の関所へ',
    rewardCurrency: 118,
    groundColor: 0x7db364,
    roadColor: 0xc9c2b4,
    accentColor: 0x6f7d8c,
    villager: {
      name: '瓦職人辰五郎',
      role: '江戸の火消し頭',
      icon: '🏯',
      robeColor: 0x2f3c4f,
      accentColor: 0xe05a3a,
      introLines: [
        '火事と喧嘩は江戸の華…なんて言ってられねえ！瓦屋根で町を守るぜ！',
        'ここの原石を瓦窯で「石材・瓦」×2に焼き、エリア2の木炭×2と西の関所へ頼む！',
      ],
      reminderLine: '原石を瓦窯で石材・瓦×2に加工し、エリア2の木炭×2と西の関所へ！',
      solvedLines: [
        '見事な本瓦だ！これで城下町の屋根は安心だな！',
        '西の「宇治茶街道」が開通したぜ！',
      ],
    },
    chestLabel: '石工の御影石箱',
    chestRewardCurrency: 88,
    chestRewardAmount: 1,
    shrineLabel: '石切りの守り社',
    shrineBuffKind: 'speed',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 5,
    name: '宇治茶街道',
    subtitle: '香り高い宇治茶葉だけの宿場道',
    specialtySummary: '宇治茶葉のみ摘み取り',
    incidentTitle: '「将軍家御用達の茶壺道中」',
    incidentSummary: '新緑の宇治茶葉×3と茶屋修繕の瓦×2（エリア4）を南の関所へ届けよう！',
    signatureResource: 'tea_leaf',
    nodeKind: 'ancient_tree',
    rewardMultiplier: 2,
    gateStyle: 'edo_sekisho',
    missionKind: 'gather_and_deliver',
    currencyCost: 98,
    materials: [
      { itemId: 'tea_leaf', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'roof_tile', amount: 2, sourceAreaIndex: 4 },
    ],
    objectiveLabel: '宇治茶葉×3・石材瓦×2(エリア4)・小判98両を南の関所へ',
    rewardCurrency: 152,
    groundColor: 0x6ec24c,
    roadColor: 0xdad1be,
    accentColor: 0x4ea832,
    villager: {
      name: '茶師宗達',
      role: '宇治茶の名人',
      icon: '🍵',
      robeColor: 0x3b6e38,
      accentColor: 0xe6d69c,
      introLines: [
        'この街道は極上の「宇治茶葉」だけが実る茶園の道じゃ。',
        '宇治茶葉×3と、茶屋の屋根を葺く瓦×2（エリア4）を南の関所へ運んでくれ！',
      ],
      reminderLine: '宇治茶葉×3とエリア4の石材・瓦×2を南の関所へ届けよう！',
      solvedLines: [
        '芳醇な一番茶が揃ったぞ！旅人の疲れも吹き飛ぶわい！',
        '南の「浮世絵版画通り」が開かれたぞ！',
      ],
    },
    chestLabel: '茶屋の御用茶箱',
    chestRewardCurrency: 118,
    chestRewardAmount: 2,
    shrineLabel: '韋駄天の茶屋祠',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 6,
    name: '浮世絵版画通り',
    subtitle: '錦絵の版木だけが並ぶ文化通り',
    specialtySummary: '浮世絵版木のみ採取',
    incidentTitle: '「大江戸ベストセラー出版」',
    incidentSummary: '浮世絵版木×3と茶屋のもてなし用・宇治茶葉×2（エリア5）を南の関所へ！',
    signatureResource: 'ukiyoe_scroll',
    nodeKind: 'relic_crate',
    rewardMultiplier: 3,
    gateStyle: 'edo_sekisho',
    missionKind: 'gather_and_deliver',
    currencyCost: 130,
    materials: [
      { itemId: 'ukiyoe_scroll', amount: 3, sourceAreaIndex: 6 },
      { itemId: 'tea_leaf', amount: 2, sourceAreaIndex: 5 },
    ],
    objectiveLabel: '浮世絵版木×3・宇治茶葉×2(エリア5)・小判130両を南の関所へ',
    rewardCurrency: 196,
    groundColor: 0x86c46c,
    roadColor: 0xe3d6bd,
    accentColor: 0x2b6cb0,
    villager: {
      name: '版元蔦重',
      role: '江戸の浮世絵出版人',
      icon: '📜',
      robeColor: 0x2b4d78,
      accentColor: 0xf4c842,
      introLines: [
        '江戸っ子が夢中になる「浮世絵版木」だけを彫り上げる文化通りだ！',
        '版木×3と、絵師たちへ振る舞う宇治茶葉×2（エリア5）を南の関所へ頼むぜ！',
      ],
      reminderLine: '浮世絵版木×3とエリア5の宇治茶葉×2を南の関所へ運ぼう！',
      solvedLines: [
        '大当たりだ！錦絵が飛ぶように売れて江戸中が大盛り上がりだぜ！',
        '南の「東海道・宿場町」が開通した！',
      ],
    },
    chestLabel: '版元の錦絵箱',
    chestRewardCurrency: 152,
    chestRewardAmount: 2,
    shrineLabel: '弁天の文化祠',
    shrineBuffKind: 'gather',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 7,
    name: '東海道・宿場町',
    subtitle: '旅人をもてなす鮮魚だけの宿場',
    specialtySummary: '宿場の鮮魚のみ採取',
    incidentTitle: '「参勤交代の大名行列」',
    incidentSummary: '大名行列の御膳に鮮魚×3、護衛の日本刀×2（エリア3）を東の関所へ！',
    signatureResource: 'fish',
    nodeKind: 'relic_crate',
    rewardMultiplier: 3,
    gateStyle: 'edo_otemon',
    missionKind: 'gather_and_deliver',
    currencyCost: 168,
    materials: [
      { itemId: 'fish', amount: 3, sourceAreaIndex: 7 },
      { itemId: 'katana', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: '鮮魚×3・日本刀×2(エリア3)・小判168両を東の関所へ',
    rewardCurrency: 248,
    groundColor: 0x7bc264,
    roadColor: 0xdfd3bc,
    accentColor: 0xe67e22,
    villager: {
      name: '本陣のおかみ',
      role: '東海道宿場の女将',
      icon: '🏮',
      robeColor: 0x9c3b4a,
      accentColor: 0xf7d88b,
      introLines: [
        '大名行列が宿場町へ到着しますよ！ごちそうの鮮魚が山ほど要ります！',
        'ここの鮮魚×3と、護衛用の日本刀×2（エリア3）を東の関所へ届けておくれ！',
      ],
      reminderLine: '鮮魚×3とエリア3の日本刀×2を東の関所へ届けよう！',
      solvedLines: [
        'お見事なおもてなし！行列も無事に旅立ちましたよ！',
        '東の「箱根の大関所」へ進めます！',
      ],
    },
    chestLabel: '本陣の旅籠箱',
    chestRewardCurrency: 190,
    chestRewardAmount: 2,
    shrineLabel: '旅路の恵比寿祠',
    shrineBuffKind: 'income',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 8,
    name: '箱根の大関所',
    subtitle: '天下の険の鉄鉱石だけが採れる関',
    specialtySummary: '箱根の鉄鉱石のみ採掘',
    incidentTitle: '「天下の険・関所改め」',
    incidentSummary: '箱根の鉄鉱石×3・瓦×2(エリア4)・浮世絵×2(エリア6)を東の大関所へ！',
    signatureResource: 'iron_ore',
    nodeKind: 'rich_ore',
    rewardMultiplier: 3,
    gateStyle: 'edo_otemon',
    missionKind: 'gather_and_deliver',
    currencyCost: 215,
    materials: [
      { itemId: 'iron_ore', amount: 3, sourceAreaIndex: 8 },
      { itemId: 'roof_tile', amount: 2, sourceAreaIndex: 4 },
      { itemId: 'ukiyoe_scroll', amount: 2, sourceAreaIndex: 6 },
    ],
    objectiveLabel: '鉄鉱石×3・瓦×2(エリア4)・浮世絵×2(エリア6)を東の関所へ',
    rewardCurrency: 315,
    groundColor: 0x6ba664,
    roadColor: 0xc9c2b2,
    accentColor: 0xd4a21c,
    villager: {
      name: '関所奉行・新左衛門',
      role: '箱根関所の番頭',
      icon: '⛩️',
      robeColor: 0x35425c,
      accentColor: 0xf2c230,
      introLines: [
        'ここを越えればいよいよ江戸城大手門！通行手形と物資を改めるぞ！',
        'ここの鉄鉱石×3、エリア4の瓦×2、エリア6の浮世絵×2を東の関所へ納めよ！',
      ],
      reminderLine: '鉄鉱石×3・瓦×2(エリア4)・浮世絵×2(エリア6)を東の関所へ！',
      solvedLines: [
        '見事な手形と献上品だ！箱根の大関所、これより開門いたす！',
        '東の「江戸城・天守大手門」へ進むがよい！',
      ],
    },
    chestLabel: '奉行所の金庫箱',
    chestRewardCurrency: 245,
    chestRewardAmount: 2,
    shrineLabel: '箱根権現の社',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 9,
    name: '江戸城・天守大手門',
    subtitle: '名刀と黒船開国の時代ワープ大祭壇',
    specialtySummary: '名刀＆開国ワープ祭壇',
    incidentTitle: '「黒船来航＆開国・文明開化」',
    incidentSummary: '日本刀×3・瓦×2(エリア4)・浮世絵×2(エリア6)を大祭壇へ捧げ、明治時代を解放！',
    signatureResource: 'katana',
    nodeKind: 'crystal_vein',
    rewardMultiplier: 4,
    gateStyle: 'edo_otemon',
    missionKind: 'gather_and_deliver',
    currencyCost: 270,
    materials: [
      { itemId: 'katana', amount: 3, sourceAreaIndex: 9 },
      { itemId: 'roof_tile', amount: 2, sourceAreaIndex: 4 },
      { itemId: 'ukiyoe_scroll', amount: 2, sourceAreaIndex: 6 },
    ],
    objectiveLabel: '日本刀×3・瓦×2(エリア4)・浮世絵×2(エリア6)を大祭壇へ！',
    rewardCurrency: 450,
    groundColor: 0x8cc962,
    roadColor: 0xebe0c6,
    accentColor: 0xf5c52b,
    villager: {
      name: '海舟の使者',
      role: '開国を導く幕臣',
      icon: '⛵',
      robeColor: 0x1d2b44,
      accentColor: 0xf5c52b,
      introLines: [
        '黒船が浦賀沖へ現れた！今こそ鎖国を解き、近代国家へ舵を切る時だ！',
        'ここの日本刀×3、エリア4の瓦×2、エリア6の浮世絵×2を天守大祭壇へ奉納してくれ！',
      ],
      reminderLine: '日本刀×3・瓦×2(エリア4)・浮世絵×2(エリア6)を天守の大祭壇へ！',
      solvedLines: [
        '黒船来航を乗り越え、日本の開国と文明開化が幕を開けた！',
        '新たな時代「明治・大正時代」が解放！🗺️マップから旅立とう！',
      ],
    },
    chestLabel: '天守の黄金千両箱',
    chestRewardCurrency: 320,
    chestRewardAmount: 2,
    shrineLabel: '黄金鯱の大社',
    shrineBuffKind: 'income',
    shrineDurationSec: 40,
  }),
];

// ---------------------------------------------------------------------------
// 時代3：明治・大正時代（3×3 = 9エリア・各エリア単一特化）
// ---------------------------------------------------------------------------
const MEIJI_FRONTIER_ZONES: readonly FrontierZoneConfig[] = [
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 1,
    name: 'はじまりの桑畑',
    subtitle: '繭だけを育てる殖産興業の出発点',
    specialtySummary: '繭のみ収穫',
    incidentTitle: '「近代日本の輸出第一歩」',
    incidentSummary: '西の桑畑で繭を収穫し、中央取引所で資金を集めて東の煉瓦門へ届けよう！',
    signatureResource: 'cocoon',
    nodeKind: 'ancient_tree',
    spawnNodesInArea1: true,
    rewardMultiplier: 1,
    gateStyle: 'meiji_brick_arch',
    missionKind: 'gather_and_deliver',
    currencyCost: 45,
    materials: [{ itemId: 'cocoon', amount: 2, sourceAreaIndex: 1 }],
    objectiveLabel: '繭×2・45円を東の煉瓦門へ届けよう',
    rewardCurrency: 72,
    groundColor: 0xcbb898,
    roadColor: 0xd9c5a2,
    accentColor: 0xc0392b,
    villager: {
      name: '技師・健太郎',
      role: '養蚕指導員',
      icon: '🎩',
      robeColor: 0x2b3550,
      accentColor: 0xe6b830,
      introLines: [
        '文明開化へようこそ！明治の出発点は、西の桑畑で採れる「繭」一本です！',
        '繭×2と、取引所で貯めた45円を東の煉瓦門へ届けてください！',
      ],
      reminderLine: '西の桑畑で繭×2を収穫し、45円と東の煉瓦門へ届けましょう！',
      solvedLines: [
        '見事な白繭です！これで近代製糸業が動き出します！',
        '東の「赤レンガ製糸場」が開かれました！繭を生糸へ加工しましょう！',
      ],
    },
    chestLabel: '養蚕組合の箱',
    chestRewardCurrency: 58,
    chestRewardAmount: 2,
    shrineLabel: '開化の時計碑',
    shrineBuffKind: 'speed',
    shrineDurationSec: 25,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 2,
    name: '赤レンガ製糸場',
    subtitle: '養蚕と自動繰糸だけに特化した工場',
    specialtySummary: '養蚕＆生糸製糸',
    incidentTitle: '「富岡モデルの生糸量産」',
    incidentSummary: '繭を赤レンガ製糸機で高品質生糸へ加工し、北の煉瓦門へ届けよう！',
    signatureResource: 'cocoon',
    nodeKind: 'ancient_tree',
    rewardMultiplier: 2,
    processor: {
      label: '赤レンガ製糸機',
      inputItemId: 'cocoon',
      outputItemId: 'raw_silk',
      processSeconds: 2.4,
      style: 'mill',
    },
    gateStyle: 'meiji_brick_arch',
    missionKind: 'gather_and_deliver',
    currencyCost: 75,
    materials: [{ itemId: 'raw_silk', amount: 2, sourceAreaIndex: 2 }],
    objectiveLabel: '高品質生糸×2・75円を北の煉瓦門へ届けよう',
    rewardCurrency: 120,
    groundColor: 0xc8a488,
    roadColor: 0xd9c2a4,
    accentColor: 0xc93b3b,
    villager: {
      name: '工女長・サヨ',
      role: '赤レンガ製糸場の監督',
      icon: '🧵',
      robeColor: 0xa63a3a,
      accentColor: 0xf7ebd2,
      introLines: [
        'ここでは「繭」を採り、製糸機で「高品質生糸」に紡ぐことだけに集中します！',
        '高品質生糸×2と75円を北の煉瓦門へ運んでください！',
      ],
      reminderLine: '繭を製糸機に入れて高品質生糸×2を作り、北の煉瓦門へ！',
      solvedLines: [
        'つややかな世界水準の生糸が完成しました！外貨がどんどん入ります！',
        '北の「筑豊炭鉱」が開通しました！次はエネルギーの石炭です！',
      ],
    },
    chestLabel: '製糸場の生糸箱',
    chestRewardCurrency: 92,
    chestRewardAmount: 1,
    shrineLabel: '蒸気動力の記念碑',
    shrineBuffKind: 'gather',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 3,
    name: '筑豊炭鉱',
    subtitle: '黒いダイヤ・石炭だけの採掘坑',
    specialtySummary: '石炭のみ採掘',
    incidentTitle: '「蒸気時代を動かす黒いダイヤ」',
    incidentSummary: '蒸気機関を動かす石炭×3と、輸出用の生糸×1（エリア2）を西の煉瓦門へ！',
    signatureResource: 'coal',
    nodeKind: 'rich_ore',
    rewardMultiplier: 2,
    gateStyle: 'meiji_brick_arch',
    missionKind: 'gather_and_deliver',
    currencyCost: 115,
    materials: [
      { itemId: 'coal', amount: 3, sourceAreaIndex: 3 },
      { itemId: 'raw_silk', amount: 1, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '石炭×3・生糸×1(エリア2)・115円を西の煉瓦門へ',
    rewardCurrency: 180,
    groundColor: 0xa89f94,
    roadColor: 0xc4b8a6,
    accentColor: 0x3b4858,
    villager: {
      name: '坑夫頭・鉄蔵',
      role: '筑豊炭鉱の現場長',
      icon: '⛏️',
      robeColor: 0x363d47,
      accentColor: 0xf0a830,
      introLines: [
        '工場も蒸気機関車も、この「石炭」がなきゃ動かねえ！',
        '石炭×3と、資金交換用の生糸×1（エリア2）を西の煉瓦門へ頼むぜ！',
      ],
      reminderLine: '石炭×3とエリア2の高品質生糸×1を西の煉瓦門へ運ぼう！',
      solvedLines: [
        '上等な石炭が山ほど揚がったぜ！ボイラー全開だ！',
        '西の「八幡鉄鉱山と溶鉱炉」が開通した！鋼鉄づくりへ進もう！',
      ],
    },
    chestLabel: '炭鉱のトロッコ箱',
    chestRewardCurrency: 138,
    chestRewardAmount: 2,
    shrineLabel: '安全灯の祠',
    shrineBuffKind: 'income',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 4,
    name: '八幡鉄鉱山と溶鉱炉',
    subtitle: '鉄鉱石採掘と高炉製鉄の専門区画',
    specialtySummary: '鉄鉱石＆鋼鉄製錬',
    incidentTitle: '「国産鋼鉄と赤レンガ革命」',
    incidentSummary: '鉄鉱石を高炉で赤レンガ・鋼鉄へ製錬し、エリア3の石炭と西の鉄門へ！',
    signatureResource: 'iron_ore',
    nodeKind: 'rich_ore',
    rewardMultiplier: 2,
    processor: {
      label: '八幡の高炉',
      inputItemId: 'iron_ore',
      outputItemId: 'brick_steel',
      processSeconds: 2.6,
      style: 'furnace',
    },
    gateStyle: 'meiji_iron_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 165,
    materials: [
      { itemId: 'brick_steel', amount: 2, sourceAreaIndex: 4 },
      { itemId: 'coal', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: '赤レンガ鋼鉄×2・石炭×2(エリア3)・165円を西の鉄門へ',
    rewardCurrency: 255,
    groundColor: 0xb68d78,
    roadColor: 0xcab8a4,
    accentColor: 0xb84635,
    villager: {
      name: '高炉技師・大輔',
      role: '官営製鉄所の主任',
      icon: '🏭',
      robeColor: 0x6b2f26,
      accentColor: 0xffb347,
      introLines: [
        'ここでは鉄鉱石を掘り、高炉で「赤レンガ・鋼鉄」を製錬するぞ！',
        '赤レンガ・鋼鉄×2と、燃料の石炭×2（エリア3）を西の鉄門へ届けてくれ！',
      ],
      reminderLine: '鉄鉱石を高炉で赤レンガ鋼鉄×2にし、エリア3の石炭×2と西の鉄門へ！',
      solvedLines: [
        '赤々と燃える高炉から国産鋼鉄が誕生した！日本の重工業が飛躍するぞ！',
        '西の「陸蒸気・機関車工場」へ道が開いた！',
      ],
    },
    chestLabel: '高炉の鋼鉄コンテナ',
    chestRewardCurrency: 195,
    chestRewardAmount: 1,
    shrineLabel: '製鉄の炎碑',
    shrineBuffKind: 'speed',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 5,
    name: '陸蒸気・機関車工場',
    subtitle: '精密な蒸気歯車だけを造る鉄道工廠',
    specialtySummary: '蒸気歯車のみ製作',
    incidentTitle: '「新橋〜横浜・鉄道開業」',
    incidentSummary: '蒸気歯車×3と線路用の鋼鉄×2（エリア4）を南の鉄門へ届けよう！',
    signatureResource: 'steam_gear',
    nodeKind: 'relic_crate',
    rewardMultiplier: 3,
    gateStyle: 'meiji_iron_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 230,
    materials: [
      { itemId: 'steam_gear', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'brick_steel', amount: 2, sourceAreaIndex: 4 },
    ],
    objectiveLabel: '蒸気歯車×3・鋼鉄×2(エリア4)・230円を南の鉄門へ',
    rewardCurrency: 345,
    groundColor: 0xb8aa94,
    roadColor: 0xd0c4ae,
    accentColor: 0xc9963b,
    villager: {
      name: '機関士・宗一郎',
      role: '陸蒸気の初代機関士',
      icon: '🚂',
      robeColor: 0x2a3648,
      accentColor: 0xe6b830,
      introLines: [
        'シュッシュッポッポ！ここは鉄道用の「蒸気歯車」だけを削り出す工廠だ！',
        '蒸気歯車×3と、レール用の赤レンガ鋼鉄×2（エリア4）を南の鉄門へ運んでくれ！',
      ],
      reminderLine: '蒸気歯車×3とエリア4の鋼鉄×2を南の鉄門へ届けよう！',
      solvedLines: [
        '汽笛一声！日本初の鉄道が開業し、人と荷物が一気に駆け抜けるぞ！',
        '南の「文明開化ガス灯通り」が開通した！',
      ],
    },
    chestLabel: '鉄道局の歯車箱',
    chestRewardCurrency: 270,
    chestRewardAmount: 2,
    shrineLabel: '汽笛の時計祠',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 6,
    name: '文明開化ガス灯通り',
    subtitle: '夜を照らすガス灯硝子だけのハイカラ街',
    specialtySummary: 'ガス灯硝子のみ採取',
    incidentTitle: '「不夜城・ガス灯点灯式」',
    incidentSummary: 'ガス灯硝子×3とガス生成用の石炭×2（エリア3）を南の鉄門へ届けよう！',
    signatureResource: 'gas_lamp',
    nodeKind: 'crystal_vein',
    rewardMultiplier: 3,
    gateStyle: 'meiji_iron_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 310,
    materials: [
      { itemId: 'gas_lamp', amount: 3, sourceAreaIndex: 6 },
      { itemId: 'coal', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: 'ガス灯硝子×3・石炭×2(エリア3)・310円を南の鉄門へ',
    rewardCurrency: 460,
    groundColor: 0xc9b99c,
    roadColor: 0xe0d4bc,
    accentColor: 0xffe066,
    villager: {
      name: '点灯夫・ハル',
      role: 'ハイカラ通りの明かり番',
      icon: '🏮',
      robeColor: 0x3b4d61,
      accentColor: 0xffe066,
      introLines: [
        '夜道を金色に照らす「ガス灯硝子」だけを吹く通りですよ！',
        'ガス灯硝子×3と、石炭ガス用の石炭×2（エリア3）を南の鉄門へお願いします！',
      ],
      reminderLine: 'ガス灯硝子×3とエリア3の石炭×2を南の鉄門へ運ぼう！',
      solvedLines: [
        'わあ、通りじゅうに優しいガス灯が一斉に灯りました！',
        '南の「銀座レンガ街」へ進めますよ！',
      ],
    },
    chestLabel: '硝子職人のランプ箱',
    chestRewardCurrency: 360,
    chestRewardAmount: 2,
    shrineLabel: '文明開化のガス灯碑',
    shrineBuffKind: 'gather',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 7,
    name: '銀座レンガ街',
    subtitle: '西洋建築の赤レンガ鋼鉄だけの街区',
    specialtySummary: '赤レンガ鋼鉄のみ採取',
    incidentTitle: '「銀座モダン大街区建設」',
    incidentSummary: '赤レンガ鋼鉄×3と街灯用のガス灯硝子×2（エリア6）を東のドーム門へ！',
    signatureResource: 'brick_steel',
    nodeKind: 'rich_ore',
    rewardMultiplier: 3,
    gateStyle: 'meiji_dome_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 410,
    materials: [
      { itemId: 'brick_steel', amount: 3, sourceAreaIndex: 7 },
      { itemId: 'gas_lamp', amount: 2, sourceAreaIndex: 6 },
    ],
    objectiveLabel: '赤レンガ鋼鉄×3・ガス灯×2(エリア6)・410円を東の門へ',
    rewardCurrency: 610,
    groundColor: 0xc98b74,
    roadColor: 0xe0ccb4,
    accentColor: 0xb84635,
    villager: {
      name: '建築家・辰野',
      role: '近代西洋建築の設計士',
      icon: '🏛️',
      robeColor: 0x4b3832,
      accentColor: 0xf0d8a8,
      introLines: [
        '燃えない近代都市の象徴、銀座レンガ街を完成させよう！',
        'ここの赤レンガ鋼鉄×3と、エリア6のガス灯硝子×2を東の門へ運んでくれ！',
      ],
      reminderLine: '赤レンガ鋼鉄×3とエリア6のガス灯硝子×2を東の門へ！',
      solvedLines: [
        '見事なアーチと赤レンガの並木道が完成した！',
        '東の「鹿鳴館の丘」が開かれたぞ！',
      ],
    },
    chestLabel: '銀座商会の金庫箱',
    chestRewardCurrency: 470,
    chestRewardAmount: 2,
    shrineLabel: '煉瓦アーチの記念碑',
    shrineBuffKind: 'income',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 8,
    name: '鹿鳴館の丘',
    subtitle: '最高級生糸ドレスが舞う外交の丘',
    specialtySummary: '高級生糸のみ採取',
    incidentTitle: '「国際交流の大晩餐会」',
    incidentSummary: '高級生糸×3・蒸気歯車×2(エリア5)・ガス灯×2(エリア6)を東の門へ！',
    signatureResource: 'raw_silk',
    nodeKind: 'relic_crate',
    rewardMultiplier: 3,
    gateStyle: 'meiji_dome_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 530,
    materials: [
      { itemId: 'raw_silk', amount: 3, sourceAreaIndex: 8 },
      { itemId: 'steam_gear', amount: 2, sourceAreaIndex: 5 },
      { itemId: 'gas_lamp', amount: 2, sourceAreaIndex: 6 },
    ],
    objectiveLabel: '生糸×3・蒸気歯車×2(エリア5)・ガス灯×2(エリア6)を東の門へ',
    rewardCurrency: 790,
    groundColor: 0xd4c29e,
    roadColor: 0xebe0c6,
    accentColor: 0xd99b38,
    villager: {
      name: '外交官・梅子',
      role: '鹿鳴館の華',
      icon: '🎻',
      robeColor: 0x7d3054,
      accentColor: 0xf7e6c4,
      introLines: [
        '世界各国の賓客を招く大晩餐会が鹿鳴館の丘で開かれます！',
        'ここの高級生糸×3、エリア5の蒸気歯車×2、エリア6のガス灯×2を東の門へ！',
      ],
      reminderLine: '生糸×3・蒸気歯車×2(エリア5)・ガス灯×2(エリア6)を東の門へ！',
      solvedLines: [
        '華麗な舞踏会が大成功！日本は世界と肩を並べる国へ歩み出しました！',
        'いよいよ東の「帝都・大博覧会ドーム」へ進みましょう！',
      ],
    },
    chestLabel: '鹿鳴館の宝飾箱',
    chestRewardCurrency: 620,
    chestRewardAmount: 2,
    shrineLabel: '外交のシャンデリア碑',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 9,
    name: '帝都・大博覧会ドーム',
    subtitle: '蒸気歯車と令和未来へのワープ大祭壇',
    specialtySummary: '蒸気歯車＆未来ワープ祭壇',
    incidentTitle: '「内国勧業博覧会＆DXの夜明け」',
    incidentSummary: '蒸気歯車×3・鋼鉄×2(エリア4)・生糸×2(エリア2)を大祭壇へ捧げ、令和時代を解放！',
    signatureResource: 'steam_gear',
    nodeKind: 'crystal_vein',
    rewardMultiplier: 4,
    gateStyle: 'meiji_dome_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 680,
    materials: [
      { itemId: 'steam_gear', amount: 3, sourceAreaIndex: 9 },
      { itemId: 'brick_steel', amount: 2, sourceAreaIndex: 4 },
      { itemId: 'raw_silk', amount: 2, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '蒸気歯車×3・鋼鉄×2(エリア4)・生糸×2(エリア2)を大祭壇へ！',
    rewardCurrency: 1100,
    groundColor: 0xdcc89a,
    roadColor: 0xf0e4c8,
    accentColor: 0xf5b82e,
    villager: {
      name: '博覧会総裁・栄一',
      role: '近代産業の指導者',
      icon: '🏆',
      robeColor: 0x222c44,
      accentColor: 0xe6b830,
      introLines: [
        '近代日本の叡智が集う大博覧会ドームへようこそ！いよいよ電気とDXの時代が迫っておる。',
        'ここの蒸気歯車×3、エリア4の鋼鉄×2、エリア2の生糸×2を大祭壇へ奉納してくれたまえ！',
      ],
      reminderLine: '蒸気歯車×3・鋼鉄×2(エリア4)・生糸×2(エリア2)をドームの大祭壇へ！',
      solvedLines: [
        '大博覧会が大盛況のうちに幕を開け、電気と自動化の未来へ道が繋がった！',
        '「昭和・令和・未来」が解放されました！🗺️マップから旅立ちましょう！',
      ],
    },
    chestLabel: '博覧会の金メダル箱',
    chestRewardCurrency: 820,
    chestRewardAmount: 2,
    shrineLabel: '大博覧会記念塔',
    shrineBuffKind: 'income',
    shrineDurationSec: 40,
  }),
];

// ---------------------------------------------------------------------------
// 時代4：昭和・令和・未来（3×3 = 9エリア・各エリア単一特化）
// ---------------------------------------------------------------------------
const REIWA_FRONTIER_ZONES: readonly FrontierZoneConfig[] = [
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 1,
    name: 'クリーン太陽光草原',
    subtitle: 'エネルギーセルだけを生む未来拠点',
    specialtySummary: 'エネルギーのみ発電',
    incidentTitle: '「スマートシティ電力起動」',
    incidentSummary: '西の太陽光草原でエネルギーセルを集め、スマートハブで電子マネーを稼ごう！',
    signatureResource: 'energy_cell',
    nodeKind: 'crystal_vein',
    spawnNodesInArea1: true,
    rewardMultiplier: 1,
    gateStyle: 'reiwa_holo_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 110,
    materials: [{ itemId: 'energy_cell', amount: 2, sourceAreaIndex: 1 }],
    objectiveLabel: 'エネルギーセル×2・110Mを東のホロ門へ！',
    rewardCurrency: 180,
    groundColor: 0x78cf58,
    roadColor: 0xc9d7e6,
    accentColor: 0x2ad4ff,
    villager: {
      name: '電力チーフ・ミライ',
      role: 'クリーン電力エンジニア',
      icon: '🔋',
      robeColor: 0x1d4b6e,
      accentColor: 0x2eff9b,
      introLines: [
        '令和・未来シティへようこそ！まずは西の太陽光草原で「エネルギーセル」だけを集めましょう！',
        'エネルギーセル×2と電子マネー110Mを東のホロゲートへ転送してください！',
      ],
      reminderLine: '西の太陽光草原でエネルギーセル×2を集め、110Mと東のゲートへ！',
      solvedLines: [
        'クリーン電力網がオンラインになりました！',
        '東の「レアメタル鉱床」がアンロックされました！次世代資源を採掘しましょう！',
      ],
    },
    chestLabel: 'スマート電力ポッド',
    chestRewardCurrency: 140,
    chestRewardAmount: 2,
    shrineLabel: 'ソーラー加速ビーコン',
    shrineBuffKind: 'speed',
    shrineDurationSec: 25,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 2,
    name: 'レアメタル鉱床',
    subtitle: '希少金属レアメタルだけの採掘区画',
    specialtySummary: 'レアメタルのみ採掘',
    incidentTitle: '「ハイテク資源の安定確保」',
    incidentSummary: '半導体に不可欠なレアメタル×3を採掘し、北のホロゲートへ転送しよう！',
    signatureResource: 'rare_metal',
    nodeKind: 'rich_ore',
    rewardMultiplier: 2,
    gateStyle: 'reiwa_holo_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 180,
    materials: [{ itemId: 'rare_metal', amount: 3, sourceAreaIndex: 2 }],
    objectiveLabel: 'レアメタル×3・180Mを北のホロ門へ転送しよう',
    rewardCurrency: 290,
    groundColor: 0x9ab8d8,
    roadColor: 0xc2d6ec,
    accentColor: 0x3ee8ff,
    villager: {
      name: '地質AI・ケイ',
      role: 'レアメタル探査ドローン長',
      icon: '💎',
      robeColor: 0x3a2e6e,
      accentColor: 0x3ee8ff,
      introLines: [
        'ここは最先端チップの原料「レアメタル」だけを採掘する専用鉱床です！',
        'レアメタル×3と180Mを北のホロゲートへ転送してください！',
      ],
      reminderLine: 'レアメタル×3と180Mを北のホロゲートへ運ぼう！',
      solvedLines: [
        '高純度レアメタルを確保完了！これで半導体製造が始められます！',
        '北の「半導体クリーンルーム」が解放されました！',
      ],
    },
    chestLabel: 'レアメタル試掘箱',
    chestRewardCurrency: 220,
    chestRewardAmount: 2,
    shrineLabel: '磁場ブースター',
    shrineBuffKind: 'gather',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 3,
    name: '半導体クリーンルーム',
    subtitle: 'レアメタル採掘＆AIチップ製造の特区',
    specialtySummary: 'レアメタル＆AIチップ製造',
    incidentTitle: '「次世代AIチップ国産化」',
    incidentSummary: 'レアメタルを半導体装置でAIチップへ加工し、エリア1の電力と西の門へ！',
    signatureResource: 'rare_metal',
    nodeKind: 'rich_ore',
    rewardMultiplier: 2,
    processor: {
      label: '半導体クリーンルーム',
      inputItemId: 'rare_metal',
      outputItemId: 'ai_chip',
      processSeconds: 2.4,
      style: 'semicon',
    },
    gateStyle: 'reiwa_holo_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 270,
    materials: [
      { itemId: 'ai_chip', amount: 2, sourceAreaIndex: 3 },
      { itemId: 'energy_cell', amount: 2, sourceAreaIndex: 1 },
    ],
    objectiveLabel: 'AIチップ×2・エネルギー×2(エリア1)・270Mを西の門へ',
    rewardCurrency: 430,
    groundColor: 0xc2d8ee,
    roadColor: 0xd8e8f8,
    accentColor: 0x16a370,
    villager: {
      name: '半導体技師・ユイ',
      role: 'ナノリソグラフィ主任',
      icon: '🖥️',
      robeColor: 0x185c52,
      accentColor: 0x4dffb8,
      introLines: [
        'ここはレアメタルから「AIチップ」を焼き上げる専用クリーンルームです！',
        'AIチップ×2と、装置稼働用のエネルギーセル×2（エリア1）を西のゲートへ！',
      ],
      reminderLine: 'レアメタルをAIチップ×2に加工し、エリア1のエネルギー×2と西の門へ！',
      solvedLines: [
        'ナノ精度の国産AIチップが完成！知能ロボットの頭脳が揃いました！',
        '西の「ロボット組立工場」が解放されました！',
      ],
    },
    chestLabel: 'クリーンルーム保管箱',
    chestRewardCurrency: 330,
    chestRewardAmount: 1,
    shrineLabel: 'ナノ量子ビーコン',
    shrineBuffKind: 'income',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 4,
    name: 'ロボット組立工場',
    subtitle: 'AIチップ実装とスマートEV組立ライン',
    specialtySummary: 'AIチップ＆スマートEV組立',
    incidentTitle: '「自律モビリティEV量産」',
    incidentSummary: 'AIチップをロボットラインでスマートEVへ組み立て、エリア2のレアメタルと西のレーザー門へ！',
    signatureResource: 'ai_chip',
    nodeKind: 'relic_crate',
    rewardMultiplier: 2,
    processor: {
      label: 'ロボット組立ライン',
      inputItemId: 'ai_chip',
      outputItemId: 'smart_ev',
      processSeconds: 2.6,
      style: 'robot',
    },
    gateStyle: 'reiwa_laser_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 390,
    materials: [
      { itemId: 'smart_ev', amount: 2, sourceAreaIndex: 4 },
      { itemId: 'rare_metal', amount: 2, sourceAreaIndex: 2 },
    ],
    objectiveLabel: 'スマートEV×2・レアメタル×2(エリア2)・390Mを西の門へ',
    rewardCurrency: 620,
    groundColor: 0xb8d4ee,
    roadColor: 0xcce2f5,
    accentColor: 0x2cd8ff,
    villager: {
      name: 'ロボ工場長・タクミ',
      role: '自動組立チーフ',
      icon: '🚗',
      robeColor: 0x244266,
      accentColor: 0x38e8ff,
      introLines: [
        'ここはロボットアームで「スマートEV」だけを組み立てる自動化工場だ！',
        'AIチップからスマートEV×2を組み立て、エリア2のレアメタル×2と西の門へ！',
      ],
      reminderLine: 'AIチップをロボットラインでスマートEV×2にし、エリア2のレアメタル×2と西へ！',
      solvedLines: [
        '自動運転スマートEVがロールアウト！街の移動が一気にスマートになるぞ！',
        '西の「精密ファブ区画」がアンロックされた！',
      ],
    },
    chestLabel: 'EVプロトタイプ箱',
    chestRewardCurrency: 470,
    chestRewardAmount: 1,
    shrineLabel: '高速サーボ塔',
    shrineBuffKind: 'speed',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 5,
    name: '精密ファブ区画',
    subtitle: '超精密ユニットだけの無人工房',
    specialtySummary: '精密ユニットのみ生産',
    incidentTitle: '「超精密ロボティクス革新」',
    incidentSummary: '精密ユニット×3とテスト車両スマートEV×2（エリア4）を南のレーザー門へ！',
    signatureResource: 'precision_unit',
    nodeKind: 'relic_crate',
    rewardMultiplier: 3,
    gateStyle: 'reiwa_laser_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 540,
    materials: [
      { itemId: 'precision_unit', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'smart_ev', amount: 2, sourceAreaIndex: 4 },
    ],
    objectiveLabel: '精密ユニット×3・スマートEV×2(エリア4)・540Mを南の門へ',
    rewardCurrency: 850,
    groundColor: 0xc4d8eb,
    roadColor: 0xd6e6f4,
    accentColor: 0x29d4ff,
    villager: {
      name: '精密技師・レン',
      role: 'マイクロ加工マイスター',
      icon: '⚙️',
      robeColor: 0x2c4a64,
      accentColor: 0x7ff3ff,
      introLines: [
        'ミクロン単位の「精密ユニット」だけを無人で削り出すファブ区画だ！',
        '精密ユニット×3と、エリア4のスマートEV×2を南のレーザー門へ届けてくれ！',
      ],
      reminderLine: '精密ユニット×3とエリア4のスマートEV×2を南の門へ転送しよう！',
      solvedLines: [
        '誤差ゼロの精密ユニットが完成！宇宙レベルの品質だぜ！',
        '南の「太陽結晶ドーム」が開通した！',
      ],
    },
    chestLabel: '精密モジュール箱',
    chestRewardCurrency: 640,
    chestRewardAmount: 2,
    shrineLabel: '高精度レーザー祠',
    shrineBuffKind: 'gather',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 6,
    name: '太陽結晶ドーム',
    subtitle: '光エネルギーを凝縮した太陽結晶だけの温室',
    specialtySummary: '太陽結晶のみ精製',
    incidentTitle: '「無限クリーンエネルギー結晶化」',
    incidentSummary: '太陽結晶×3と集光レンズ用の精密ユニット×2（エリア5）を南のレーザー門へ！',
    signatureResource: 'solar_crystal',
    nodeKind: 'crystal_vein',
    rewardMultiplier: 3,
    gateStyle: 'reiwa_laser_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 740,
    materials: [
      { itemId: 'solar_crystal', amount: 3, sourceAreaIndex: 6 },
      { itemId: 'precision_unit', amount: 2, sourceAreaIndex: 5 },
    ],
    objectiveLabel: '太陽結晶×3・精密ユニット×2(エリア5)・740Mを南の門へ',
    rewardCurrency: 1150,
    groundColor: 0xc8e4d8,
    roadColor: 0xdcf2e8,
    accentColor: 0xffb830,
    villager: {
      name: '光エネルギー博士・ヒカリ',
      role: '太陽光結晶研究者',
      icon: '☀️',
      robeColor: 0x9c6e18,
      accentColor: 0xfff099,
      introLines: [
        'このガラスドームでは太陽光を固めた「太陽結晶」だけを精製しています！',
        '太陽結晶×3と、集光機用の精密ユニット×2（エリア5）を南のゲートへお願いします！',
      ],
      reminderLine: '太陽結晶×3とエリア5の精密ユニット×2を南のゲートへ！',
      solvedLines: [
        'まばゆい太陽結晶がエネルギー網を満たしました！',
        '南の「ドローン物流ハブ」が解放されましたよ！',
      ],
    },
    chestLabel: '太陽結晶カプセル',
    chestRewardCurrency: 880,
    chestRewardAmount: 2,
    shrineLabel: 'サンライト・タワー',
    shrineBuffKind: 'income',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 7,
    name: 'ドローン物流ハブ',
    subtitle: '空飛ぶ物流用のエネルギーセルだけの基地',
    specialtySummary: '物流エネルギーのみ供給',
    incidentTitle: '「全国3分・空の自律配送網」',
    incidentSummary: 'エネルギーセル×3と管制用AIチップ×2（エリア3）を東のスターゲートへ！',
    signatureResource: 'energy_cell',
    nodeKind: 'crystal_vein',
    rewardMultiplier: 3,
    gateStyle: 'reiwa_stargate',
    missionKind: 'gather_and_deliver',
    currencyCost: 980,
    materials: [
      { itemId: 'energy_cell', amount: 3, sourceAreaIndex: 7 },
      { itemId: 'ai_chip', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: 'エネルギー×3・AIチップ×2(エリア3)・980Mを東の門へ',
    rewardCurrency: 1520,
    groundColor: 0xb4dcf2,
    roadColor: 0xcce8f8,
    accentColor: 0x2eff9b,
    villager: {
      name: '空域管制官・カイト',
      role: 'ドローン航路チーフ',
      icon: '🚁',
      robeColor: 0x1a485e,
      accentColor: 0x2eff9b,
      introLines: [
        'ここは全国を飛び回るドローンへ「エネルギーセル」だけを供給するハブだ！',
        'エネルギーセル×3と、航路制御のAIチップ×2（エリア3）を東の門へ運んでくれ！',
      ],
      reminderLine: 'エネルギーセル×3とエリア3のAIチップ×2を東の門へ！',
      solvedLines: [
        '空の自律配送ネットワークが完全稼働！待ち時間ゼロの未来だ！',
        '東の「軌道エレベーター量子ラボ」へ進もう！',
      ],
    },
    chestLabel: 'ドローン急速充電箱',
    chestRewardCurrency: 1160,
    chestRewardAmount: 2,
    shrineLabel: 'ハイパースピード柱',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 8,
    name: '軌道エレベーター量子ラボ',
    subtitle: '宇宙へ繋ぐ量子コアだけの先端研究所',
    specialtySummary: '量子コアのみ生成',
    incidentTitle: '「成層圏リフト・量子接続」',
    incidentSummary: '量子コア×3・太陽結晶×2(エリア6)・スマートEV×2(エリア4)を東のスターゲートへ！',
    signatureResource: 'quantum_core',
    nodeKind: 'crystal_vein',
    rewardMultiplier: 4,
    gateStyle: 'reiwa_stargate',
    missionKind: 'gather_and_deliver',
    currencyCost: 1320,
    materials: [
      { itemId: 'quantum_core', amount: 3, sourceAreaIndex: 8 },
      { itemId: 'solar_crystal', amount: 2, sourceAreaIndex: 6 },
      { itemId: 'smart_ev', amount: 2, sourceAreaIndex: 4 },
    ],
    objectiveLabel: '量子コア×3・太陽結晶×2(エリア6)・EV×2(エリア4)を東の門へ',
    rewardCurrency: 2100,
    groundColor: 0xc9e2f8,
    roadColor: 0xb6d2ee,
    accentColor: 0x9b5cff,
    villager: {
      name: '軌道管制官・アキラ',
      role: '宇宙港チーフ',
      icon: '🛰️',
      robeColor: 0x203864,
      accentColor: 0x62f2ff,
      introLines: [
        '成層圏へ伸びる軌道エレベーター、ここで生成する「量子コア」が鍵だ！',
        '量子コア×3、エリア6の太陽結晶×2、エリア4のスマートEV×2を東の門へ転送してくれ！',
      ],
      reminderLine: '量子コア×3・太陽結晶×2(エリア6)・スマートEV×2(エリア4)を東の門へ！',
      solvedLines: [
        '軌道エレベーターが静止軌道へ到達！いよいよ最終エリアへ！',
        '東の「シンギュラリティ未来中枢」が解放されたぞ！',
      ],
    },
    chestLabel: '軌道コンテナポッド',
    chestRewardCurrency: 1580,
    chestRewardAmount: 2,
    shrineLabel: '成層圏アクセラレータ',
    shrineBuffKind: 'gather',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 9,
    name: 'シンギュラリティ未来中枢',
    subtitle: '量子コアと星間ワープ大祭壇の終着点',
    specialtySummary: '量子コア＆星間ワープ祭壇',
    incidentTitle: '「日本史の叡智・全時代完全制覇」',
    incidentSummary: '量子コア×3・太陽結晶×2(エリア6)・精密ユニット×2(エリア5)を大祭壇へ捧げよう！',
    signatureResource: 'quantum_core',
    nodeKind: 'crystal_vein',
    rewardMultiplier: 4,
    gateStyle: 'reiwa_stargate',
    missionKind: 'gather_and_deliver',
    currencyCost: 1750,
    materials: [
      { itemId: 'quantum_core', amount: 3, sourceAreaIndex: 9 },
      { itemId: 'solar_crystal', amount: 2, sourceAreaIndex: 6 },
      { itemId: 'precision_unit', amount: 2, sourceAreaIndex: 5 },
    ],
    objectiveLabel: '量子コア×3・太陽結晶×2(エリア6)・精密×2(エリア5)を大祭壇へ！',
    rewardCurrency: 3200,
    groundColor: 0xe2f2ff,
    roadColor: 0xd0e6fa,
    accentColor: 0x32ffb8,
    villager: {
      name: '統括AI・ソラ',
      role: '未来中枢の守り手',
      icon: '✨',
      robeColor: 0x2a3b6e,
      accentColor: 0x32ffb8,
      introLines: [
        '縄文の稲穂から令和・未来まで、すべての歴史を歩んでこられましたね。',
        'ここの量子コア×3、エリア6の太陽結晶×2、エリア5の精密ユニット×2を大祭壇へ接続しましょう！',
      ],
      reminderLine: '量子コア×3・太陽結晶×2(エリア6)・精密ユニット×2(エリア5)を大祭壇へ！',
      solvedLines: [
        'シンギュラリティ到達！日本史のすべての叡智が未来の星々へ繋がりました！',
        '全4時代・36エリア完全制覇おめでとうございます！🗺️マップからどの時代へも旅できます！',
      ],
    },
    chestLabel: 'シンギュラリティ結晶箱',
    chestRewardCurrency: 2400,
    chestRewardAmount: 2,
    shrineLabel: 'シンギュラリティ・コア',
    shrineBuffKind: 'income',
    shrineDurationSec: 45,
  }),
];

/** 全4時代のフロンティア区画テーブル（時代ごとに3×3=9エリア、計36エリア） */
export const FRONTIER_ZONES_BY_ERA: Record<EraId, readonly FrontierZoneConfig[]> = {
  jomon: JOMON_FRONTIER_ZONES,
  edo: EDO_FRONTIER_ZONES,
  meiji: MEIJI_FRONTIER_ZONES,
  reiwa: REIWA_FRONTIER_ZONES,
};

/** 指定時代のフロンティア9エリア一覧を取得する */
export function getFrontierZonesForEra(eraId: EraId): readonly FrontierZoneConfig[] {
  return FRONTIER_ZONES_BY_ERA[eraId];
}

/**
 * 指定時代において、あるアイテムを入手できるエリア番号一覧（1..9、昇順）を返す。
 * 直接採取できるエリア（signatureResource / nodes）と、
 * エリア内加工ステーションで生産できるエリア（processor.outputItemId）の両方を含める。
 */
export function getResourceSourceAreas(eraId: EraId, itemId: ItemId): FrontierAreaIndex[] {
  const zones = FRONTIER_ZONES_BY_ERA[eraId];
  const found: FrontierAreaIndex[] = [];
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i];
    if (!zone) continue;
    const matchesSignature = zone.signatureResource === itemId;
    const matchesNode = zone.nodes.some((n) => n.itemId === itemId);
    const matchesProcessorOutput = zone.processor?.outputItemId === itemId;
    if (matchesSignature || matchesNode || matchesProcessorOutput) {
      found.push(zone.zoneIndex);
    }
  }
  return found;
}

/**
 * ミニマルHUD向けの簡潔な採取・加工エリアヒント文字列を返す（例: 「エリア2」「エリア3・9」「エリア1」）。
 */
export function getResourceAreaHint(eraId: EraId, itemId: ItemId): string {
  const areas = getResourceSourceAreas(eraId, itemId);
  if (areas.length === 0) {
    return '拠点';
  }
  if (areas.length === 1) {
    return `エリア${areas[0]}`;
  }
  return `エリア${areas.join('・')}`;
}
