import { TILE_SIZE } from './eras';
import type {
  EraConfig,
  EraId,
  FrontierAreaIndex,
  FrontierBuffKind,
  FrontierChestDef,
  FrontierGateStyle,
  FrontierMissionKind,
  FrontierNodeDef,
  FrontierNodeKind,
  FrontierVillagerConfig,
  FrontierZoneConfig,
  ItemId,
  MaterialCostItem,
} from '../types/game';

/** 1時代あたりのフロンティア総エリア数（エリア1=拠点ビレッジ + エリア2..9=北進フロンティア8区画） */
export const FRONTIER_AREA_COUNT = 9;

/** フロンティア1区画の横幅タイル数（gridX: -4..+4） */
export const FRONTIER_ZONE_WIDTH_TILES = 9;

/** 北進フロンティア1区画（エリア2..9）の奥行きタイル数（7タイル × 8区画 = 56タイル） */
export const FRONTIER_ZONE_DEPTH_TILES = 7;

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
 * 時代ごとのエリア境界（areaIndex: 1..9）のグリッド・ワールド座標を計算する。
 * - エリア1：拠点ビレッジ `[-M..+M]` を使用し、関所ゲート1を `z = -(M + 1.5) * TILE_SIZE` に配置。
 * - エリア2..9：`-(M + 2)` から北へ奥行き7タイルずつ連続配置（エリア9の北端は `-(M + 57)`）。
 *   各エリアの出入口ゲート（関所）はエリア北端 `minGridZ` に配置され、突破すると次エリアが開通する。
 */
export function getFrontierZoneGridBounds(
  era: EraConfig,
  areaIndex: FrontierAreaIndex
): FrontierZoneGridBounds {
  const halfExtent = era.mapHalfExtentTiles;

  if (areaIndex === 1) {
    const gateGridZ = -(halfExtent + 1.5);
    return {
      minGridX: -halfExtent,
      maxGridX: halfExtent,
      minGridZ: -halfExtent,
      maxGridZ: halfExtent,
      gateGridZ,
      centerWorldX: 0,
      gateWorldZ: gateGridZ * TILE_SIZE,
      centerWorldZ: 0,
    };
  }

  const halfWidth = Math.floor(FRONTIER_ZONE_WIDTH_TILES / 2);
  const minGridX = -halfWidth;
  const maxGridX = halfWidth;

  const baseNorthStartZ = -(halfExtent + 2);
  const maxGridZ = baseNorthStartZ - (areaIndex - 2) * FRONTIER_ZONE_DEPTH_TILES;
  const minGridZ = maxGridZ - (FRONTIER_ZONE_DEPTH_TILES - 1);
  const gateGridZ = minGridZ;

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
// 全4時代 × 9エリア（計36エリア）のRPGフロンティア開拓マスタ生成ヘルパー
// ---------------------------------------------------------------------------

interface AreaSeed {
  eraId: EraId;
  areaIndex: FrontierAreaIndex;
  /** エリア1用の拠点半幅タイル数（M） */
  baseCampHalfExtent?: number;
  name: string;
  subtitle: string;
  incidentTitle: string;
  incidentSummary: string;
  signatureResource: ItemId;
  nodeKind: FrontierNodeKind;
  nodeCount?: 3 | 4;
  rewardMultiplier?: number;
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

/**
 * エリア2..9（幅23.4m × 奥行18.2m、中央道 |x|<=2.4m、北端ゲート localZ=-7.8m）内で
 * 村人・採取ノード・宝箱・祠を互いに3.5m以上離して自動配置する。
 * エリア1は拠点ビレッジ北側広場へ村人・祠のみ安全配置（既存施設との干渉防止）。
 */
function buildFrontierZone(seed: AreaSeed): FrontierZoneConfig {
  const { eraId, areaIndex } = seed;
  const zoneId = `${eraId}_zone_${areaIndex}`;
  const isBaseCamp = areaIndex === 1;
  const mirrorSign = areaIndex % 2 === 0 ? 1 : -1;

  const villagerLocalX = isBaseCamp ? -2.2 : mirrorSign * 2.6;
  const villagerLocalZ = isBaseCamp
    ? -((seed.baseCampHalfExtent ?? 6) - 1.5) * TILE_SIZE
    : 5.0;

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

  const nodes: FrontierNodeDef[] = [];
  if (!isBaseCamp) {
    const nodeCoords: readonly [number, number][] = [
      [mirrorSign * 6.8, 1.6],
      [mirrorSign * 6.4, -3.8],
      [-mirrorSign * 5.8, 0.6],
      [mirrorSign * 4.0, -1.2],
    ];
    const count = seed.nodeCount ?? 4;
    const mult = seed.rewardMultiplier ?? Math.min(4, 1 + Math.floor(areaIndex / 3));
    for (let i = 0; i < count; i++) {
      const pair = nodeCoords[i];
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

  const chests: FrontierChestDef[] = isBaseCamp
    ? []
    : [
        {
          id: `${eraId}_a${areaIndex}_chest_1`,
          localX: -mirrorSign * 7.6,
          localZ: 4.8,
          rewardCurrency: seed.chestRewardCurrency,
          rewardMaterial: {
            itemId: seed.signatureResource,
            amount: seed.chestRewardAmount,
            sourceAreaIndex: areaIndex,
          },
          label: seed.chestLabel,
        },
      ];

  const shrine = {
    id: `${eraId}_a${areaIndex}_shrine`,
    localX: isBaseCamp ? 2.6 : -mirrorSign * 7.2,
    localZ: isBaseCamp ? villagerLocalZ : -4.4,
    buffKind: seed.shrineBuffKind,
    durationSec: seed.shrineDurationSec,
    label: seed.shrineLabel,
  };

  const signatureResourceAreaHint = isBaseCamp
    ? 'エリア1（拠点）で採取'
    : `エリア${areaIndex}で採取`;

  return {
    id: zoneId,
    eraId,
    zoneIndex: areaIndex,
    name: seed.name,
    subtitle: seed.subtitle,
    incidentTitle: seed.incidentTitle,
    incidentSummary: seed.incidentSummary,
    signatureResource: seed.signatureResource,
    signatureResourceAreaHint,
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
// 時代1：縄文・弥生時代（9エリア）
// ---------------------------------------------------------------------------
const JOMON_FRONTIER_ZONES: readonly FrontierZoneConfig[] = [
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 1,
    baseCampHalfExtent: 6,
    name: 'はじまりの貝塚村',
    subtitle: '狩猟と焚き火の出発拠点',
    incidentTitle: '「冬の食料危機」',
    incidentSummary: '厳しい冬を前に集落の食料が不足！焼き肉とお米を北門へ届けよう。',
    signatureResource: 'cooked_meat',
    nodeKind: 'relic_crate',
    gateStyle: 'jomon_torii',
    missionKind: 'deliver',
    currencyCost: 8,
    materials: [{ itemId: 'cooked_meat', amount: 1, sourceAreaIndex: 1 }],
    objectiveLabel: 'お米8俵と焼き肉1個を北の関所へ届けよう',
    rewardCurrency: 15,
    groundColor: 0x76d148,
    roadColor: 0xe6c88e,
    accentColor: 0xe8a838,
    villager: {
      name: '村長タケル',
      role: '貝塚村の長老',
      icon: '🧔',
      robeColor: 0x9c6b43,
      accentColor: 0xe8a838,
      introLines: [
        'おお、よく来てくれた！冬を前に村の食料が底をつきかけておる。',
        '焚き火で焼いた「焼き肉」1個とお米8俵を北の関所へ届けてくれ！',
      ],
      reminderLine: '焼き肉1個とお米8俵を北の関所へ運べば、大杉の原生林へ進めるぞ！',
      solvedLines: [
        '見事じゃ！これで村の冬越しは安心だ。',
        '北の大杉の原生林が開かれたぞ！さあ、新たな開拓へ出発じゃ！',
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
    baseCampHalfExtent: 6,
    name: '大杉の原生林',
    subtitle: '巨木がそびえる伐採の杜',
    incidentTitle: '「竪穴住居の大修繕」',
    incidentSummary: '嵐で傷んだ住居を直すため、立派な丸太を伐り出そう！',
    signatureResource: 'log',
    nodeKind: 'ancient_tree',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'jomon_torii',
    missionKind: 'gather_and_deliver',
    currencyCost: 14,
    materials: [{ itemId: 'log', amount: 3, sourceAreaIndex: 2 }],
    objectiveLabel: 'お米14俵・丸太3本を関所へ届けよう',
    rewardCurrency: 24,
    groundColor: 0x67c246,
    roadColor: 0xdfc084,
    accentColor: 0x8bc34a,
    villager: {
      name: '木こりゲンジ',
      role: '森の丸太切り',
      icon: '🪓',
      robeColor: 0x5c7a3b,
      accentColor: 0xd9a05b,
      introLines: [
        '嵐で竪穴住居の柱が折れちまってな、丈夫な丸太が足りねえんだ！',
        'この原生林で「丸太」を3本伐って、お米14俵と一緒に北門へ頼むぜ！',
      ],
      reminderLine: '原生林の巨木から丸太3本を採取して、北の関所へ運んでくれ！',
      solvedLines: [
        'おおっ、見事な杉丸太だ！これで立派な住居が建つぜ！',
        '北の赤土窯場への道も開いた。土器づくりの手伝いに行ってやってくれ！',
      ],
    },
    chestLabel: '木こりの道具箱',
    chestRewardCurrency: 18,
    chestRewardAmount: 2,
    shrineLabel: '疾風の杉柱',
    shrineBuffKind: 'speed',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 3,
    name: '赤土の縄文窯場',
    subtitle: '縄目模様の土器が生まれる丘',
    incidentTitle: '「縄文土器づくり革命」',
    incidentSummary: '煮炊きできる土器を焼き上げ、村の食文化を一変させよう！',
    signatureResource: 'clay_pot',
    nodeKind: 'relic_crate',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'jomon_torii',
    missionKind: 'gather_and_deliver',
    currencyCost: 22,
    materials: [
      { itemId: 'clay_pot', amount: 3, sourceAreaIndex: 3 },
      { itemId: 'log', amount: 2, sourceAreaIndex: 2 },
    ],
    objectiveLabel: 'お米22俵・縄文粘土3個・丸太2本(エリア2)を届けよう',
    rewardCurrency: 36,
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
        '木の実や貝を煮炊きできる「縄文土器」を焼きたいの！',
        'ここの「縄文粘土」3個と、窯を燃やすための「丸太」2本（エリア2）が必要よ！',
      ],
      reminderLine: '縄文粘土3個とエリア2の丸太2本、お米22俵を北の関所へ届けてね！',
      solvedLines: [
        'やったわ！丈夫な縄文土器が焼き上がった！',
        'これで食料を長く保存できるわね。北の狩猟高地へ進んで！',
      ],
    },
    chestLabel: '陶工の赤土壺',
    chestRewardCurrency: 26,
    chestRewardAmount: 2,
    shrineLabel: '炎の窯祠',
    shrineBuffKind: 'gather',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 4,
    name: '獣道の狩猟高地',
    subtitle: '大猪が駆ける草原の尾根',
    incidentTitle: '「大猪の群れ襲来」',
    incidentSummary: '畑を荒らす大猪の群れを追い払い、保存用の肉を確保せよ！',
    signatureResource: 'raw_meat',
    nodeKind: 'wild_hunt',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'jomon_megalith',
    missionKind: 'gather_and_deliver',
    currencyCost: 32,
    materials: [
      { itemId: 'raw_meat', amount: 4, sourceAreaIndex: 4 },
      { itemId: 'clay_pot', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: 'お米32俵・生肉4個・縄文粘土2個(エリア3)を届けよう',
    rewardCurrency: 50,
    groundColor: 0x6cb84c,
    roadColor: 0xd4ba84,
    accentColor: 0xd94b3b,
    villager: {
      name: '斥候カエデ',
      role: '高地の狩人',
      icon: '🏹',
      robeColor: 0x8f3a2e,
      accentColor: 0xf0c975,
      introLines: [
        '大変だ！大猪の群れが高地に押し寄せて、道が塞がれている！',
        'ここで「生肉」4個を狩り、保存用の「縄文粘土」2個（エリア3）と関所へ運んでくれ！',
      ],
      reminderLine: '生肉4個とエリア3の縄文粘土2個を北門へ納めれば突破できるぞ！',
      solvedLines: [
        'お見事！大猪の群れを退けて、ごちそうまで山盛りだ！',
        'この先の黒曜石の峡谷では、鋭い石器が手に入るらしいぞ！',
      ],
    },
    chestLabel: '狩人の獲物籠',
    chestRewardCurrency: 38,
    chestRewardAmount: 3,
    shrineLabel: '豊猟のトーテム',
    shrineBuffKind: 'income',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 5,
    name: '黒曜石の峡谷',
    subtitle: '漆黒の火山ガラスが眠る岩場',
    incidentTitle: '「鋭き石器づくり」',
    incidentSummary: '切れ味抜群の黒曜石の矢じりで、狩猟と開拓を飛躍させよう！',
    signatureResource: 'obsidian',
    nodeKind: 'rich_ore',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'jomon_megalith',
    missionKind: 'gather_and_deliver',
    currencyCost: 45,
    materials: [
      { itemId: 'obsidian', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'log', amount: 3, sourceAreaIndex: 2 },
    ],
    objectiveLabel: 'お米45俵・黒曜石3個・丸太3本(エリア2)を届けよう',
    rewardCurrency: 68,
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
        'この峡谷の「黒曜石」は、どんな木も獲物も切り裂く最強の石器になるぞ！',
        '矢柄に使う「丸太」3本（エリア2）と「黒曜石」3個を巨石門へ運んでくれ！',
      ],
      reminderLine: '黒曜石3個とエリア2の丸太3本、お米45俵を巨石門へ届けよう！',
      solvedLines: [
        'キレ味抜群の黒曜石の矢じりが完成したぞ！',
        '三内丸山の巨木広場へ道が通じた。大建築の時代が始まるな！',
      ],
    },
    chestLabel: '黒曜石の秘蔵箱',
    chestRewardCurrency: 52,
    chestRewardAmount: 2,
    shrineLabel: '剛腕の巨石碑',
    shrineBuffKind: 'gather',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 6,
    name: '三内丸山の巨木広場',
    subtitle: '六本柱の大型集落遺跡',
    incidentTitle: '「六本柱の大型やぐら」',
    incidentSummary: '集落を見渡す巨大な木造やぐらを建て、クニの象徴にしよう！',
    signatureResource: 'lumber',
    nodeKind: 'ancient_tree',
    nodeCount: 3,
    rewardMultiplier: 3,
    gateStyle: 'jomon_megalith',
    missionKind: 'gather_and_deliver',
    currencyCost: 60,
    materials: [
      { itemId: 'lumber', amount: 4, sourceAreaIndex: 6 },
      { itemId: 'obsidian', amount: 3, sourceAreaIndex: 5 },
    ],
    objectiveLabel: 'お米60俵・木材4個・黒曜石3個(エリア5)を届けよう',
    rewardCurrency: 90,
    groundColor: 0x74b856,
    roadColor: 0xd9c292,
    accentColor: 0xd99b38,
    villager: {
      name: '棟梁クマソ',
      role: '巨木建築の大工長',
      icon: '🔨',
      robeColor: 0x7a512e,
      accentColor: 0xf2c94c,
      introLines: [
        'クニの目印となる巨大な六本柱のやぐらを建てる大事業だ！',
        'ここの「木材」4個と、加工用の「黒曜石」3個（エリア5）を関所へ頼むぞ！',
      ],
      reminderLine: '木材4個とエリア5の黒曜石3個を北の巨石門へ納めてくれ！',
      solvedLines: [
        'どでかい六本柱やぐらがそびえ立った！遠くのクニからも見えるぞ！',
        '次は翡翠が輝く清流渓谷だ。交易の宝を探しに行こう！',
      ],
    },
    chestLabel: '棟梁の建築箱',
    chestRewardCurrency: 68,
    chestRewardAmount: 3,
    shrineLabel: '疾風のやぐら柱',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 7,
    name: '翡翠の清流渓谷',
    subtitle: '碧き玉がきらめく神秘の川辺',
    incidentTitle: '「海を越える翡翠交易」',
    incidentSummary: '輝く翡翠の勾玉を磨き、遠いクニとの交易路を開こう！',
    signatureResource: 'jade_magatama',
    nodeKind: 'crystal_vein',
    nodeCount: 4,
    rewardMultiplier: 3,
    gateStyle: 'jomon_sanctuary',
    missionKind: 'gather_and_deliver',
    currencyCost: 78,
    materials: [
      { itemId: 'jade_magatama', amount: 3, sourceAreaIndex: 7 },
      { itemId: 'obsidian', amount: 2, sourceAreaIndex: 5 },
      { itemId: 'clay_pot', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: 'お米78俵・翡翠3(ここ)・黒曜石2(エリア5)・粘土2(エリア3)',
    rewardCurrency: 115,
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
        'この清流で採れる「翡翠の勾玉」は、遠いクニでも尊ばれる宝玉よ。',
        '翡翠3個に加え、研削用の黒曜石2個（エリア5）と納め壺の粘土2個（エリア3）を集めて！',
      ],
      reminderLine: '翡翠3個・黒曜石2個(エリア5)・縄文粘土2個(エリア3)を関所へ！',
      solvedLines: [
        'まばゆい翡翠の勾玉が揃ったわ！これで海を越える交易網が結ばれる！',
        '北に広がる黄金色の弥生水田へ進みましょう！',
      ],
    },
    chestLabel: '翡翠の玉手箱',
    chestRewardCurrency: 85,
    chestRewardAmount: 2,
    shrineLabel: '清流の翡翠祠',
    shrineBuffKind: 'income',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 8,
    name: '稲穂みのる弥生水田',
    subtitle: '環濠に守られた豊かな実りの里',
    incidentTitle: '「環濠集落の豊穣祭」',
    incidentSummary: '水田の実りとごちそうで、クニ中の民を結ぶ大祭を開こう！',
    signatureResource: 'cooked_meat',
    nodeKind: 'relic_crate',
    nodeCount: 3,
    rewardMultiplier: 3,
    gateStyle: 'jomon_sanctuary',
    missionKind: 'gather_and_deliver',
    currencyCost: 100,
    materials: [
      { itemId: 'cooked_meat', amount: 3, sourceAreaIndex: 8 },
      { itemId: 'lumber', amount: 3, sourceAreaIndex: 6 },
      { itemId: 'jade_magatama', amount: 2, sourceAreaIndex: 7 },
    ],
    objectiveLabel: 'お米100俵・焼き肉3(ここ)・木材3(エリア6)・翡翠2(エリア7)',
    rewardCurrency: 150,
    groundColor: 0x9cd152,
    roadColor: 0xead89c,
    accentColor: 0xf5b82e,
    villager: {
      name: '稲作師ミヅホ',
      role: '環濠集落の守り人',
      icon: '🌾',
      robeColor: 0xb88b2e,
      accentColor: 0xfff0b3,
      introLines: [
        '稲作が広がり、いよいよクニを一つに結ぶ豊穣祭を開く時が来たよ！',
        'ここの焼き肉3個、祭壇用の木材3個（エリア6）、祈りの翡翠2個（エリア7）を届けてくれ！',
      ],
      reminderLine: '焼き肉3個・木材3個(エリア6)・翡翠2個(エリア7)を北の聖域門へ！',
      solvedLines: [
        '大豊作の歓声が響き渡った！クニじゅうの心が一つになったぞ！',
        'いよいよ最後は「邪馬台・卑弥呼の聖域」だ！',
      ],
    },
    chestLabel: '豊穣の米蔵箱',
    chestRewardCurrency: 110,
    chestRewardAmount: 3,
    shrineLabel: '稲穂の豊穣社',
    shrineBuffKind: 'gather',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'jomon',
    areaIndex: 9,
    name: '邪馬台・卑弥呼の聖域',
    subtitle: 'クニを統べる祈りの高台',
    incidentTitle: '「女王・卑弥呼のクニ統一」',
    incidentSummary: '翡翠・黒曜石・縄文粘土を奉納し、戦国・江戸の時代へワープしよう！',
    signatureResource: 'jade_magatama',
    nodeKind: 'crystal_vein',
    nodeCount: 4,
    rewardMultiplier: 4,
    gateStyle: 'jomon_sanctuary',
    missionKind: 'gather_and_deliver',
    currencyCost: 130,
    materials: [
      { itemId: 'jade_magatama', amount: 4, sourceAreaIndex: 9 },
      { itemId: 'obsidian', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'clay_pot', amount: 3, sourceAreaIndex: 3 },
    ],
    objectiveLabel: 'お米130俵・翡翠4(ここ)・黒曜石3(エリア5)・粘土3(エリア3)',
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
        '女王・卑弥呼の聖域へようこそ。いよいよ時代を動かす儀式の時です。',
        'この地の翡翠の勾玉4個、エリア5の黒曜石3個、エリア3の縄文粘土3個を祭壇へ奉納してください。',
      ],
      reminderLine: '翡翠4個・黒曜石3個(エリア5)・縄文粘土3個(エリア3)を最奥の聖域門へ！',
      solvedLines: [
        '太陽の恵みが満ち、邪馬台のクニが一つに結ばれました！',
        '新たな時代「戦国・江戸時代」へのワープが解放されました！🗺️マップから旅立ちましょう！',
      ],
    },
    chestLabel: '卑弥呼の銅鏡函',
    chestRewardCurrency: 160,
    chestRewardAmount: 3,
    shrineLabel: '太陽神の大祭壇',
    shrineBuffKind: 'income',
    shrineDurationSec: 40,
  }),
];

// ---------------------------------------------------------------------------
// 時代2：戦国・江戸時代（9エリア）
// ---------------------------------------------------------------------------
const EDO_FRONTIER_ZONES: readonly FrontierZoneConfig[] = [
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 1,
    baseCampHalfExtent: 7,
    name: '日本橋・城下町本陣',
    subtitle: '五街道の起点となる活気の町',
    incidentTitle: '「江戸前の朝市開き」',
    incidentSummary: '城下町の活気を呼び込むため、新鮮な魚と小判を北木戸へ届けよう！',
    signatureResource: 'fish',
    nodeKind: 'relic_crate',
    gateStyle: 'edo_kido',
    missionKind: 'deliver',
    currencyCost: 20,
    materials: [{ itemId: 'fish', amount: 2, sourceAreaIndex: 1 }],
    objectiveLabel: '小判20両と鮮魚2匹を北木戸へ届けよう',
    rewardCurrency: 35,
    groundColor: 0x72c84c,
    roadColor: 0xd8d0be,
    accentColor: 0xd9483b,
    villager: {
      name: '番頭源助',
      role: '日本橋の魚問屋',
      icon: '🏮',
      robeColor: 0x2c4875,
      accentColor: 0xf2c230,
      introLines: [
        'いらっしゃい！日本橋の朝市を開くのに、威勢のいい鮮魚が足りねえんでさ！',
        '釣り桟橋で獲った「鮮魚」2匹と小判20両を北の木戸へ届けてくだせぇ！',
      ],
      reminderLine: '鮮魚2匹と小判20両を北の木戸へ運べば、宇治の茶畑街道へ出られるぜ！',
      solvedLines: [
        '粋だねえ！江戸前の朝市が大繁盛だ！',
        '北の東海道が開通したぞ！まずは宇治の茶畑街道へ行ってみな！',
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
    name: '宇治の茶畑街道',
    subtitle: '新緑の茶園が広がる宿場道',
    incidentTitle: '「将軍家御用達の茶壺道中」',
    incidentSummary: '香り高い宇治茶葉を摘み、東海道の茶屋を賑わせよう！',
    signatureResource: 'tea_leaf',
    nodeKind: 'ancient_tree',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'edo_kido',
    missionKind: 'gather_and_deliver',
    currencyCost: 35,
    materials: [{ itemId: 'tea_leaf', amount: 3, sourceAreaIndex: 2 }],
    objectiveLabel: '小判35両・宇治茶葉3束を木戸へ届けよう',
    rewardCurrency: 58,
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
        '将軍家へ献上する茶壺道中が控えておるが、新茶の摘み手が足りんのじゃ。',
        'この茶畑で「宇治茶葉」を3束摘み、小判35両と北の木戸へ納めてくれ！',
      ],
      reminderLine: '宇治茶葉3束と小判35両を北の木戸へ運んでおくれ！',
      solvedLines: [
        'うむ、香り豊かな極上の宇治茶じゃ！旅人も大喜びだ！',
        '次の石切りの城壁谷では、江戸を火事から守る石と瓦が待っておるぞ。',
      ],
    },
    chestLabel: '茶屋の御用茶箱',
    chestRewardCurrency: 45,
    chestRewardAmount: 2,
    shrineLabel: '韋駄天の茶屋祠',
    shrineBuffKind: 'speed',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 3,
    name: '石切りの城壁谷',
    subtitle: '堅固な花崗岩を切り出す渓谷',
    incidentTitle: '「火事から守る瓦屋根大改修」',
    incidentSummary: '江戸の大火を防ぐため、頑丈な原石を切り出し職人を労おう！',
    signatureResource: 'raw_stone',
    nodeKind: 'rich_ore',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'edo_kido',
    missionKind: 'gather_and_deliver',
    currencyCost: 55,
    materials: [
      { itemId: 'raw_stone', amount: 4, sourceAreaIndex: 3 },
      { itemId: 'tea_leaf', amount: 2, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '小判55両・原石4個・宇治茶葉2束(エリア2)を届けよう',
    rewardCurrency: 88,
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
        '火事と喧嘩は江戸の華…なんて言ってられねぇ！城下を燃えにくい石と瓦で守るんだ！',
        'ここの「原石」4個と、職人たちの一服に「宇治茶葉」2束（エリア2）を頼むぜ！',
      ],
      reminderLine: '原石4個とエリア2の宇治茶葉2束、小判55両を北の木戸へ！',
      solvedLines: [
        'てやんでぃ、立派な石材が揃った！これで火除けの土蔵がどんどん建つぜ！',
        '北のたたら製鉄の山里への道が開いたぞ！',
      ],
    },
    chestLabel: '石工の道具長持',
    chestRewardCurrency: 66,
    chestRewardAmount: 3,
    shrineLabel: '火除けの石灯籠',
    shrineBuffKind: 'gather',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 4,
    name: 'たたら製鉄の山里',
    subtitle: '炉の炎が赤く燃える鉄の郷',
    incidentTitle: '「良質な砂鉄と鋼の確保」',
    incidentSummary: '天下一の鋼を打つため、たたらの炉へ鉄鉱石と炉石を運ぼう！',
    signatureResource: 'iron_ore',
    nodeKind: 'rich_ore',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'edo_sekisho',
    missionKind: 'gather_and_deliver',
    currencyCost: 80,
    materials: [
      { itemId: 'iron_ore', amount: 4, sourceAreaIndex: 4 },
      { itemId: 'raw_stone', amount: 3, sourceAreaIndex: 3 },
    ],
    objectiveLabel: '小判80両・鉄鉱石4個・原石3個(エリア3)を届けよう',
    rewardCurrency: 125,
    groundColor: 0x6ba656,
    roadColor: 0xbeb5a4,
    accentColor: 0xc26e3a,
    villager: {
      name: '炭焼き権蔵',
      role: 'たたら製鉄の親方',
      icon: '🔥',
      robeColor: 0x5c3424,
      accentColor: 0xff7b36,
      introLines: [
        'たたらの炉を三日三晩燃やし続けて、極上の玉鋼（たまはがね）を生み出すぞ！',
        'この山の「鉄鉱石」4個と、炉を築く「原石」3個（エリア3）を関所へ運んでくれ！',
      ],
      reminderLine: '鉄鉱石4個とエリア3の原石3個、小判80両を北の関所へ！',
      solvedLines: [
        'うおお、赤々と輝く極上の鋼が吹けたぞ！',
        '次は華やかな両国・浮世絵版元通りだ！江戸文化の真髄を見てきな！',
      ],
    },
    chestLabel: 'たたらの鉄塊箱',
    chestRewardCurrency: 92,
    chestRewardAmount: 3,
    shrineLabel: 'たたら鍛冶の祠',
    shrineBuffKind: 'income',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 5,
    name: '両国・浮世絵版元通り',
    subtitle: '錦絵と芝居が賑わう文化街',
    incidentTitle: '「大江戸ベストセラー出版」',
    incidentSummary: '庶民に大人気の浮世絵を刷るため、見事な版木と茶会のお茶を集めよう！',
    signatureResource: 'ukiyoe_scroll',
    nodeKind: 'relic_crate',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'edo_sekisho',
    missionKind: 'gather_and_deliver',
    currencyCost: 110,
    materials: [
      { itemId: 'ukiyoe_scroll', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'tea_leaf', amount: 3, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '小判110両・浮世絵版木3枚・宇治茶葉3束(エリア2)',
    rewardCurrency: 170,
    groundColor: 0x82bf60,
    roadColor: 0xe2d8c3,
    accentColor: 0x2b6cb0,
    villager: {
      name: '版元蔦屋',
      role: '浮世絵の仕掛人',
      icon: '🎨',
      robeColor: 0x2a4f8a,
      accentColor: 0xf2dec0,
      introLines: [
        'ようこそ両国へ！今度の新作浮世絵を江戸じゅうで大ヒットさせたいんでさ！',
        'ここの「浮世絵版木」3枚と、絵師をもてなす「宇治茶葉」3束（エリア2）を揃えておくれ！',
      ],
      reminderLine: '浮世絵版木3枚とエリア2の宇治茶葉3束を北の関所へ！',
      solvedLines: [
        'べらぼうに素晴らしい摺り上がりだ！江戸じゅうが浮世絵に夢中だぜ！',
        'さあ、いよいよ天下の険「箱根の大関所」へ挑む時だ！',
      ],
    },
    chestLabel: '版元の錦絵箪笥',
    chestRewardCurrency: 125,
    chestRewardAmount: 2,
    shrineLabel: '粋人の弁天祠',
    shrineBuffKind: 'speed',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 6,
    name: '箱根の大関所',
    subtitle: '天下の険を貫く厳重なる関門',
    incidentTitle: '「箱根関所の通行手形」',
    incidentSummary: '厳重な関所を突破するため、城瓦・鉄鉱石・浮世絵手形を納めよ！',
    signatureResource: 'roof_tile',
    nodeKind: 'relic_crate',
    nodeCount: 3,
    rewardMultiplier: 3,
    gateStyle: 'edo_sekisho',
    missionKind: 'gather_and_deliver',
    currencyCost: 145,
    materials: [
      { itemId: 'roof_tile', amount: 4, sourceAreaIndex: 6 },
      { itemId: 'iron_ore', amount: 3, sourceAreaIndex: 4 },
      { itemId: 'ukiyoe_scroll', amount: 2, sourceAreaIndex: 5 },
    ],
    objectiveLabel: '小判145両・瓦4(ここ)・鉄鉱石3(エリア4)・版木2(エリア5)',
    rewardCurrency: 220,
    groundColor: 0x62a654,
    roadColor: 0xc2b9a8,
    accentColor: 0x3b5998,
    villager: {
      name: '関所奉行忠勝',
      role: '箱根関所の守護',
      icon: '⛩️',
      robeColor: 0x263859,
      accentColor: 0xd9a441,
      introLines: [
        'これより先は天下の険・箱根の大関所。通行には相応の備えと手形が必要だ！',
        'ここの石材・瓦4個、エリア4の鉄鉱石3個、エリア5の浮世絵版木2枚を納めよ！',
      ],
      reminderLine: '石材瓦4個・鉄鉱石3個(エリア4)・浮世絵版木2枚(エリア5)を関所へ！',
      solvedLines: [
        '見事な手際なり！通行手形を認め、箱根の大関所を開門いたす！',
        'この先は名刀鍛冶が腕を振るう「鍛冶町・名刀の里」じゃ！',
      ],
    },
    chestLabel: '関所の御用箱',
    chestRewardCurrency: 165,
    chestRewardAmount: 3,
    shrineLabel: '箱根権現の祠',
    shrineBuffKind: 'gather',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 7,
    name: '鍛冶町・名刀の里',
    subtitle: '鎚音が響く日本刀鍛造の聖地',
    incidentTitle: '「天下泰平の名刀鍛造」',
    incidentSummary: 'たたら鉄を鍛え上げ、魂のこもった日本刀を仕上げよう！',
    signatureResource: 'katana',
    nodeKind: 'relic_crate',
    nodeCount: 3,
    rewardMultiplier: 3,
    gateStyle: 'edo_otemon',
    missionKind: 'gather_and_deliver',
    currencyCost: 185,
    materials: [
      { itemId: 'katana', amount: 3, sourceAreaIndex: 7 },
      { itemId: 'iron_ore', amount: 4, sourceAreaIndex: 4 },
      { itemId: 'roof_tile', amount: 2, sourceAreaIndex: 6 },
    ],
    objectiveLabel: '小判185両・日本刀3(ここ)・鉄鉱石4(エリア4)・瓦2(エリア6)',
    rewardCurrency: 280,
    groundColor: 0x73b358,
    roadColor: 0xd1c7b4,
    accentColor: 0xc92c2c,
    villager: {
      name: '刀匠正宗',
      role: '伝説の刀鍛冶',
      icon: '⚔️',
      robeColor: 0x7a1f24,
      accentColor: 0xe6d6b8,
      introLines: [
        '天下泰平を守る名刀を打つには、澄んだ心と極上の鋼が要る！',
        'この里の日本刀3振、エリア4の鉄鉱石4個、鍛冶蔵用の瓦2個（エリア6）を揃えてくれ！',
      ],
      reminderLine: '日本刀3振・鉄鉱石4個(エリア4)・瓦2個(エリア6)を北門へ！',
      solvedLines: [
        'おお、月光のごとき刃文！後世に語り継がれる名刀が打てたぞ！',
        '次は北前船が集う「大湊」じゃ。全国交易の波に乗れ！',
      ],
    },
    chestLabel: '刀匠の錦刀箱',
    chestRewardCurrency: 210,
    chestRewardAmount: 2,
    shrineLabel: '名刀奉納の社',
    shrineBuffKind: 'income',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 8,
    name: '北前船の大湊',
    subtitle: '帆船が全国の名産を運ぶ交易港',
    incidentTitle: '「日本海・千石船の大交易」',
    incidentSummary: '木炭・宇治茶・浮世絵を積み込み、日本全国へ大商いに出航だ！',
    signatureResource: 'charcoal',
    nodeKind: 'rich_ore',
    nodeCount: 4,
    rewardMultiplier: 3,
    gateStyle: 'edo_otemon',
    missionKind: 'gather_and_deliver',
    currencyCost: 230,
    materials: [
      { itemId: 'charcoal', amount: 4, sourceAreaIndex: 8 },
      { itemId: 'tea_leaf', amount: 3, sourceAreaIndex: 2 },
      { itemId: 'ukiyoe_scroll', amount: 3, sourceAreaIndex: 5 },
    ],
    objectiveLabel: '小判230両・木炭4(ここ)・茶葉3(エリア2)・版木3(エリア5)',
    rewardCurrency: 350,
    groundColor: 0x6ec470,
    roadColor: 0xddd4c2,
    accentColor: 0x1e88e5,
    villager: {
      name: '廻船問屋嘉兵衛',
      role: '北前船の船頭',
      icon: '⛵',
      robeColor: 0x1f5673,
      accentColor: 0xf5c430,
      introLines: [
        '追い風が吹いてるぜ！北前船に全国の名産品を満載して出航するんだ！',
        'ここの木炭4束、エリア2の宇治茶葉3束、エリア5の浮世絵版木3枚を積み込んでくれ！',
      ],
      reminderLine: '木炭4束・宇治茶葉3束(エリア2)・浮世絵版木3枚(エリア5)を大手門へ！',
      solvedLines: [
        '千石船が大商いを成し遂げたぜ！港が小判でキラキラだ！',
        'いよいよ最後は「江戸城・天守の大手門」だ！天下の頂点へ挑め！',
      ],
    },
    chestLabel: '北前船の宝積荷',
    chestRewardCurrency: 260,
    chestRewardAmount: 3,
    shrineLabel: '大漁満帆の社',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'edo',
    areaIndex: 9,
    name: '江戸城・天守の大手門',
    subtitle: '黄金の鯱が輝く天下の中枢',
    incidentTitle: '「大政奉還と開国の夜明け」',
    incidentSummary: '名刀・浮世絵・宇治茶の粋を献上し、明治・大正時代へワープしよう！',
    signatureResource: 'katana',
    nodeKind: 'relic_crate',
    nodeCount: 4,
    rewardMultiplier: 4,
    gateStyle: 'edo_otemon',
    missionKind: 'gather_and_deliver',
    currencyCost: 290,
    materials: [
      { itemId: 'katana', amount: 3, sourceAreaIndex: 9 },
      { itemId: 'ukiyoe_scroll', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'tea_leaf', amount: 3, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '小判290両・日本刀3(ここ)・版木3(エリア5)・茶葉3(エリア2)',
    rewardCurrency: 480,
    groundColor: 0x7ec95e,
    roadColor: 0xeae1ce,
    accentColor: 0xf5c430,
    villager: {
      name: '城代家老正信',
      role: '江戸城の重臣',
      icon: '🏯',
      robeColor: 0x3b2c59,
      accentColor: 0xf5c430,
      introLines: [
        'ついに江戸城の大手門へ辿り着いたか。日本の誇りを世界へ示す時が来た！',
        'ここの日本刀3振、エリア5の浮世絵版木3枚、エリア2の宇治茶葉3束を天守門へ献上せよ！',
      ],
      reminderLine: '日本刀3振・浮世絵版木3枚(エリア5)・宇治茶葉3束(エリア2)を大手門へ！',
      solvedLines: [
        '大手門が開城した！江戸260年の文化と技が新たな時代を照らす！',
        '「明治・大正時代」へのワープが解放されたぞ！🗺️マップから文明開化へ旅立て！',
      ],
    },
    chestLabel: '徳川埋蔵金箱',
    chestRewardCurrency: 340,
    chestRewardAmount: 3,
    shrineLabel: '黄金鯱の大社',
    shrineBuffKind: 'income',
    shrineDurationSec: 40,
  }),
];

// ---------------------------------------------------------------------------
// 時代3：明治・大正時代（9エリア）
// ---------------------------------------------------------------------------
const MEIJI_FRONTIER_ZONES: readonly FrontierZoneConfig[] = [
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 1,
    baseCampHalfExtent: 8,
    name: '新橋・文明開化広場',
    subtitle: '洋風建築と近代産業の玄関口',
    incidentTitle: '「殖産興業の第一歩」',
    incidentSummary: '世界へ誇る生糸産業を興すため、まずは繭と円を赤レンガ門へ届けよう！',
    signatureResource: 'cocoon',
    nodeKind: 'ancient_tree',
    gateStyle: 'meiji_brick_arch',
    missionKind: 'deliver',
    currencyCost: 50,
    materials: [{ itemId: 'cocoon', amount: 2, sourceAreaIndex: 1 }],
    objectiveLabel: '50円と繭2個を北のレンガ門へ搬入しよう',
    rewardCurrency: 90,
    groundColor: 0xcbb898,
    roadColor: 0xd9c5a2,
    accentColor: 0xc94a38,
    villager: {
      name: '技師辰野',
      role: '近代建築の父',
      icon: '🎩',
      robeColor: 0x2d3a4f,
      accentColor: 0xc94a38,
      introLines: [
        '文明開化の鐘が鳴りました！近代日本の発展は殖産興業から始まります。',
        '拠点の桑畑で採れた「繭」2個と50円を北の赤レンガ門へ搬入してください！',
      ],
      reminderLine: '繭2個と50円を北のレンガ門へ運べば、筑豊の大炭鉱へ進めます！',
      solvedLines: [
        '素晴らしい！赤レンガ門が開通しました！',
        '次は近代産業の心臓部、筑豊の大炭鉱へ向かいましょう！',
      ],
    },
    chestLabel: '横浜商館の木箱',
    chestRewardCurrency: 70,
    chestRewardAmount: 2,
    shrineLabel: '文明開化の噴水',
    shrineBuffKind: 'speed',
    shrineDurationSec: 25,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 2,
    name: '九州・筑豊の大炭鉱',
    subtitle: '黒いダイヤが近代化を動かす鉱脈',
    incidentTitle: '「蒸気機関の燃料危機」',
    incidentSummary: '工場と汽車を止めないよう、良質な石炭を急ぎ掘り出せ！',
    signatureResource: 'coal',
    nodeKind: 'rich_ore',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'meiji_brick_arch',
    missionKind: 'gather_and_deliver',
    currencyCost: 90,
    materials: [{ itemId: 'coal', amount: 3, sourceAreaIndex: 2 }],
    objectiveLabel: '90円・石炭3個を北のレンガ門へ届けよう',
    rewardCurrency: 150,
    groundColor: 0xbba88c,
    roadColor: 0xcfc0a6,
    accentColor: 0x3b4452,
    villager: {
      name: '炭鉱技師黒田',
      role: '筑豊炭鉱の鉱山長',
      icon: '⛏️',
      robeColor: 0x3a404a,
      accentColor: 0xe6a632,
      introLines: [
        '蒸気機関車も製糸場も、石炭がなきゃ動かねぇ！燃料が逼迫してるんだ！',
        'この炭鉱で「石炭」を3個掘って、90円と一緒に北のレンガ門へ運んでくれ！',
      ],
      reminderLine: '石炭3個と90円を北のレンガ門へ届けてくれ！',
      solvedLines: [
        'よっしゃ！良質な石炭が山ほど確保できたぜ！',
        '次は銀座のガス灯煉瓦街だ。石炭ガスで夜空を照らそうぜ！',
      ],
    },
    chestLabel: '炭鉱特級の積荷箱',
    chestRewardCurrency: 115,
    chestRewardAmount: 2,
    shrineLabel: '蒸気ボイラー碑',
    shrineBuffKind: 'speed',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 3,
    name: '銀座・ガス灯の煉瓦街',
    subtitle: '暖かな光が並ぶ近代目抜き通り',
    incidentTitle: '「不夜城・銀座ガス灯点灯」',
    incidentSummary: '夜空を照らすガス灯硝子と石炭で、文明開化の大通りを輝かせよう！',
    signatureResource: 'gas_lamp',
    nodeKind: 'crystal_vein',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'meiji_brick_arch',
    missionKind: 'gather_and_deliver',
    currencyCost: 140,
    materials: [
      { itemId: 'gas_lamp', amount: 3, sourceAreaIndex: 3 },
      { itemId: 'coal', amount: 3, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '140円・ガス灯硝子3個・石炭3個(エリア2)を届けよう',
    rewardCurrency: 230,
    groundColor: 0xd4be9c,
    roadColor: 0xe3d1b0,
    accentColor: 0xffd24d,
    villager: {
      name: '硝子職人洋子',
      role: '銀座の灯り師',
      icon: '🏮',
      robeColor: 0x8c3548,
      accentColor: 0xffe066,
      introLines: [
        '夜の銀座を昼のように明るくする、夢のガス灯点灯式がもうすぐよ！',
        'ここの「ガス灯硝子」3個と、ガスを生む「石炭」3個（エリア2）を運んでちょうだい！',
      ],
      reminderLine: 'ガス灯硝子3個とエリア2の石炭3個、140円を北門へ！',
      solvedLines: [
        'わあ、銀座じゅうに優しいガス灯の光が灯ったわ！',
        '次は横浜の蒸気機械工廠よ。日本のモノづくりを進化させましょう！',
      ],
    },
    chestLabel: '銀座商会の洋箱',
    chestRewardCurrency: 170,
    chestRewardAmount: 2,
    shrineLabel: 'ガス灯の時計塔',
    shrineBuffKind: 'gather',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 4,
    name: '横浜・蒸気機械工廠',
    subtitle: '真鍮の歯車が回る近代機械工場',
    incidentTitle: '「国産蒸気機関の試運転」',
    incidentSummary: '精密な蒸気歯車を組み上げ、日本初の機械工場を動かそう！',
    signatureResource: 'steam_gear',
    nodeKind: 'relic_crate',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'meiji_iron_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 200,
    materials: [
      { itemId: 'steam_gear', amount: 3, sourceAreaIndex: 4 },
      { itemId: 'coal', amount: 3, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '200円・蒸気歯車3個・石炭3個(エリア2)を届けよう',
    rewardCurrency: 320,
    groundColor: 0xbfaa8f,
    roadColor: 0xcfc0aa,
    accentColor: 0xc9963b,
    villager: {
      name: '機関士井上',
      role: '横浜工廠の技師長',
      icon: '🚂',
      robeColor: 0x3b4d63,
      accentColor: 0xc9963b,
      introLines: [
        '外国頼みはもう終わりだ！国産初の蒸気機関をここで完成させるぞ！',
        'ここの「蒸気歯車」3個と、試運転用の「石炭」3個（エリア2）を鉄橋門へ頼む！',
      ],
      reminderLine: '蒸気歯車3個とエリア2の石炭3個、200円を北の鉄橋門へ！',
      solvedLines: [
        'シュッシュッポッポ！見事に国産蒸気機関が動き出したぞ！',
        '次は富岡の桑の郷だ。蒸気動力を製糸工場へ届けよう！',
      ],
    },
    chestLabel: '工廠技師の工具箱',
    chestRewardCurrency: 240,
    chestRewardAmount: 2,
    shrineLabel: '蒸気動力の記念碑',
    shrineBuffKind: 'income',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 5,
    name: '富岡・製糸の桑の郷',
    subtitle: '世界を驚かせた純白生糸の殿堂',
    incidentTitle: '「世界品質の生糸輸出」',
    incidentSummary: '高品質生糸を仕上げ、日本の外貨獲得の柱を築こう！',
    signatureResource: 'raw_silk',
    nodeKind: 'ancient_tree',
    nodeCount: 3,
    rewardMultiplier: 3,
    gateStyle: 'meiji_iron_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 270,
    materials: [
      { itemId: 'raw_silk', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'steam_gear', amount: 2, sourceAreaIndex: 4 },
      { itemId: 'gas_lamp', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: '270円・生糸3(ここ)・歯車2(エリア4)・ガス灯2(エリア3)',
    rewardCurrency: 430,
    groundColor: 0xc8bf96,
    roadColor: 0xdfd3b4,
    accentColor: 0xc93b3b,
    villager: {
      name: '工女指導員フミ',
      role: '富岡製糸場のリーダー',
      icon: '🧵',
      robeColor: 0xa63c4b,
      accentColor: 0xf7ebd2,
      introLines: [
        '富岡の生糸はヨーロッパでも大人気！さらに品質を高めましょう！',
        'ここの高品質生糸3束、エリア4の蒸気歯車2個、夜業を照らすエリア3のガス灯2個を届けて！',
      ],
      reminderLine: '高品質生糸3束・蒸気歯車2個(エリア4)・ガス灯2個(エリア3)を北門へ！',
      solvedLines: [
        'まるで真珠のような艶！世界一の生糸が海を渡ります！',
        '次は重工業の要、八幡・赤レンガ製鉄区へ進みましょう！',
      ],
    },
    chestLabel: '生糸輸出のトランク',
    chestRewardCurrency: 310,
    chestRewardAmount: 2,
    shrineLabel: '繰糸機の誇り碑',
    shrineBuffKind: 'speed',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 6,
    name: '八幡・赤レンガ製鉄区',
    subtitle: '高炉の炎が鉄鋼を生む重工業地帯',
    incidentTitle: '「鉄鋼国産化の挑戦」',
    incidentSummary: '鉄道と近代建築を支える赤レンガ・鋼鉄を量産せよ！',
    signatureResource: 'brick_steel',
    nodeKind: 'rich_ore',
    nodeCount: 4,
    rewardMultiplier: 3,
    gateStyle: 'meiji_iron_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 350,
    materials: [
      { itemId: 'brick_steel', amount: 4, sourceAreaIndex: 6 },
      { itemId: 'coal', amount: 3, sourceAreaIndex: 2 },
      { itemId: 'steam_gear', amount: 2, sourceAreaIndex: 4 },
    ],
    objectiveLabel: '350円・鋼鉄4(ここ)・石炭3(エリア2)・歯車2(エリア4)',
    rewardCurrency: 560,
    groundColor: 0xb59c84,
    roadColor: 0xc7b59e,
    accentColor: 0xb84635,
    villager: {
      name: '製鉄所長大島',
      role: '官営製鉄の開拓者',
      icon: '🏭',
      robeColor: 0x5e3028,
      accentColor: 0x9aa8b8,
      introLines: [
        '鉄道も橋も船も、すべては鉄から始まる！官営高炉をフル稼働させるぞ！',
        'ここの赤レンガ・鋼鉄4個、エリア2の石炭3個、エリア4の蒸気歯車2個を搬入してくれ！',
      ],
      reminderLine: '赤レンガ鋼鉄4個・石炭3個(エリア2)・蒸気歯車2個(エリア4)を鉄橋門へ！',
      solvedLines: [
        '高炉から真っ赤な鉄が流れ出た！国産鋼鉄の時代が到来だ！',
        '北の鹿鳴館・大時計の洋館街で、国際交流の夜を迎えよう！',
      ],
    },
    chestLabel: '鉄鋼技師の金庫',
    chestRewardCurrency: 400,
    chestRewardAmount: 3,
    shrineLabel: '大高炉の記念塔',
    shrineBuffKind: 'gather',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 7,
    name: '鹿鳴館・大時計の洋館街',
    subtitle: '音楽と光が舞う社交の華',
    incidentTitle: '「鹿鳴館の大舞踏会」',
    incidentSummary: 'ガス灯と生糸のドレスで彩る国際親善の夜を成功させよう！',
    signatureResource: 'gas_lamp',
    nodeKind: 'crystal_vein',
    nodeCount: 4,
    rewardMultiplier: 3,
    gateStyle: 'meiji_dome_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 440,
    materials: [
      { itemId: 'gas_lamp', amount: 4, sourceAreaIndex: 7 },
      { itemId: 'raw_silk', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'brick_steel', amount: 2, sourceAreaIndex: 6 },
    ],
    objectiveLabel: '440円・ガス灯4(ここ)・生糸3(エリア5)・鋼鉄2(エリア6)',
    rewardCurrency: 700,
    groundColor: 0xd9c7a8,
    roadColor: 0xebe0c8,
    accentColor: 0xe8b538,
    villager: {
      name: '外交官陸奥',
      role: '国際親善の要',
      icon: '🎻',
      robeColor: 0x262d42,
      accentColor: 0xf2d06b,
      introLines: [
        '諸外国の賓客を招き、近代日本の文化を示す大舞踏会を開きます！',
        'ここのガス灯硝子4個、エリア5の高品質生糸3束、エリア6の赤レンガ鋼鉄2個を整えてください！',
      ],
      reminderLine: 'ガス灯4個・高品質生糸3束(エリア5)・赤レンガ鋼鉄2個(エリア6)を北門へ！',
      solvedLines: [
        'ワルツが響き、賓客たちから称賛の拍手が湧き起こりました！',
        '次は日本列島を鉄路で結ぶ「陸蒸気・大鉄橋ターミナル」です！',
      ],
    },
    chestLabel: '鹿鳴館のシャンデリア箱',
    chestRewardCurrency: 510,
    chestRewardAmount: 3,
    shrineLabel: '大時計塔の噴水',
    shrineBuffKind: 'income',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 8,
    name: '陸蒸気・大鉄橋ターミナル',
    subtitle: '汽笛が響く全国鉄道網の拠点',
    incidentTitle: '「東海道本線・全線開通」',
    incidentSummary: '日本を貫く大鉄橋を完成させ、蒸気機関車を走らせよう！',
    signatureResource: 'steam_gear',
    nodeKind: 'relic_crate',
    nodeCount: 4,
    rewardMultiplier: 3,
    gateStyle: 'meiji_dome_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 540,
    materials: [
      { itemId: 'steam_gear', amount: 4, sourceAreaIndex: 8 },
      { itemId: 'brick_steel', amount: 4, sourceAreaIndex: 6 },
      { itemId: 'coal', amount: 3, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '540円・歯車4(ここ)・鋼鉄4(エリア6)・石炭3(エリア2)',
    rewardCurrency: 860,
    groundColor: 0xc2b098,
    roadColor: 0xd6c8b2,
    accentColor: 0x3a648c,
    villager: {
      name: '鉄道局長勝',
      role: '大鉄橋の建設責任者',
      icon: '🚆',
      robeColor: 0x2a3f5a,
      accentColor: 0xd9a441,
      introLines: [
        'いよいよ東海道本線・全線開通のラストスパートだ！',
        'ここの蒸気歯車4個、エリア6の赤レンガ鋼鉄4個、エリア2の石炭3個を大鉄橋門へ運べ！',
      ],
      reminderLine: '蒸気歯車4個・赤レンガ鋼鉄4個(エリア6)・石炭3個(エリア2)を北門へ！',
      solvedLines: [
        'ボーッ！高らかな汽笛とともに東海道本線が全線開通したぞ！',
        'いよいよ最後は「帝都・大博覧会ドーム」だ！近代日本の集大成を見せよう！',
      ],
    },
    chestLabel: '鉄道局の記念金庫',
    chestRewardCurrency: 620,
    chestRewardAmount: 3,
    shrineLabel: '陸蒸気の動輪碑',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'meiji',
    areaIndex: 9,
    name: '帝都・大博覧会ドーム',
    subtitle: '日本の近代技術が集う祝祭の殿堂',
    incidentTitle: '「内国勧業博覧会の大開幕」',
    incidentSummary: '鋼鉄・蒸気歯車・ガス灯を結集し、昭和・令和・未来へワープしよう！',
    signatureResource: 'brick_steel',
    nodeKind: 'relic_crate',
    nodeCount: 4,
    rewardMultiplier: 4,
    gateStyle: 'meiji_dome_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 680,
    materials: [
      { itemId: 'brick_steel', amount: 4, sourceAreaIndex: 9 },
      { itemId: 'steam_gear', amount: 3, sourceAreaIndex: 4 },
      { itemId: 'gas_lamp', amount: 3, sourceAreaIndex: 3 },
    ],
    objectiveLabel: '680円・鋼鉄4(ここ)・歯車3(エリア4)・ガス灯3(エリア3)',
    rewardCurrency: 1150,
    groundColor: 0xdbc8a8,
    roadColor: 0xeee0be,
    accentColor: 0xe8b538,
    villager: {
      name: '博覧会総裁栄一',
      role: '日本資本主義の父',
      icon: '🏛️',
      robeColor: 0x2b3550,
      accentColor: 0xe8b538,
      introLines: [
        'よくぞここまで築き上げました！帝都・大博覧会の開幕を飾りましょう！',
        'ここの赤レンガ鋼鉄4個、エリア4の蒸気歯車3個、エリア3のガス灯3個をドーム門へ！',
      ],
      reminderLine: '赤レンガ鋼鉄4個・蒸気歯車3個(エリア4)・ガス灯3個(エリア3)を最奥門へ！',
      solvedLines: [
        '大博覧会が開幕し、日本の技術が世界へ羽ばたきました！',
        '「昭和・令和・未来」へのワープが解放されました！🗺️マップから未来都市へ！',
      ],
    },
    chestLabel: '万博記念の金貨箱',
    chestRewardCurrency: 780,
    chestRewardAmount: 3,
    shrineLabel: '文明開化の大記念塔',
    shrineBuffKind: 'income',
    shrineDurationSec: 40,
  }),
];

// ---------------------------------------------------------------------------
// 時代4：昭和・令和・未来（9エリア）
// ---------------------------------------------------------------------------
const REIWA_FRONTIER_ZONES: readonly FrontierZoneConfig[] = [
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 1,
    baseCampHalfExtent: 9,
    name: 'ネオ東京・スマート中央駅',
    subtitle: '光と自律ロボが交差する未来中枢',
    incidentTitle: '「次世代都市の起動テスト」',
    incidentSummary: '未来都市のインフラを立ち上げるため、レアメタルをホロゲートへ転送しよう！',
    signatureResource: 'rare_metal',
    nodeKind: 'crystal_vein',
    gateStyle: 'reiwa_holo_gate',
    missionKind: 'deliver',
    currencyCost: 140,
    materials: [{ itemId: 'rare_metal', amount: 2, sourceAreaIndex: 1 }],
    objectiveLabel: '140Mとレアメタル2個を北ホロゲートへ転送しよう',
    rewardCurrency: 250,
    groundColor: 0xd8e8f6,
    roadColor: 0xc2d5e8,
    accentColor: 0x24d6ff,
    villager: {
      name: 'ナビAIミライ',
      role: 'スマート都市案内AI',
      icon: '🤖',
      robeColor: 0x1d4d73,
      accentColor: 0x38e8ff,
      introLines: [
        'ネオ東京へようこそ！次世代スマート都市の起動テストを開始します！',
        '拠点で採掘した「レアメタル」2個と140Mを北のホロゲートへ転送してください！',
      ],
      reminderLine: 'レアメタル2個と140Mを北のホロゲートへ運べば、ソーラー区画が開きます！',
      solvedLines: [
        'スマート都市インフラ、オールグリーンで起動完了です！',
        '北のソーラー・メガファームへ進み、太陽結晶を収穫しましょう！',
      ],
    },
    chestLabel: 'サイバー補給ポッド',
    chestRewardCurrency: 180,
    chestRewardAmount: 2,
    shrineLabel: 'ハイパーループ・ブースター',
    shrineBuffKind: 'speed',
    shrineDurationSec: 25,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 2,
    name: 'ソーラー・メガファーム',
    subtitle: '無限の太陽光を集める黄金の丘',
    incidentTitle: '「脱炭素クリーン発電計画」',
    incidentSummary: '都市の電力を100%再生可能にする太陽結晶を収穫しよう！',
    signatureResource: 'solar_crystal',
    nodeKind: 'crystal_vein',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'reiwa_holo_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 240,
    materials: [{ itemId: 'solar_crystal', amount: 3, sourceAreaIndex: 2 }],
    objectiveLabel: '240M・太陽結晶3個を北ホロゲートへ転送しよう',
    rewardCurrency: 400,
    groundColor: 0xd6eaf8,
    roadColor: 0xc4dbf0,
    accentColor: 0xffb830,
    villager: {
      name: '環境技師アオイ',
      role: '再生可能エネルギー研究者',
      icon: '☀️',
      robeColor: 0x2b6cb0,
      accentColor: 0xffb830,
      introLines: [
        'クリーンな未来をつくるため、高効率の「太陽結晶」パネルを展開中だよ！',
        'この区画で「太陽結晶」3個を採取して、240Mと一緒に北のホロゲートへ届けて！',
      ],
      reminderLine: '太陽結晶3個と240Mを北のホロゲートへ転送してね！',
      solvedLines: [
        'すごい！発電効率が200%を突破したよ！',
        '次はクリーン・エネルギー港で大容量バッテリー網を構築しよう！',
      ],
    },
    chestLabel: 'ソーラー蓄電カプセル',
    chestRewardCurrency: 310,
    chestRewardAmount: 2,
    shrineLabel: '太陽集光ブースター',
    shrineBuffKind: 'speed',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 3,
    name: 'クリーン・エネルギー港',
    subtitle: '次世代バッテリーが並ぶ送電ハブ',
    incidentTitle: '「大容量バッテリー網の整備」',
    incidentSummary: '太陽の恵みを蓄えるエネルギーセルと太陽結晶をグリッドへ接続しよう！',
    signatureResource: 'energy_cell',
    nodeKind: 'crystal_vein',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'reiwa_holo_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 360,
    materials: [
      { itemId: 'energy_cell', amount: 3, sourceAreaIndex: 3 },
      { itemId: 'solar_crystal', amount: 3, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '360M・エネルギーセル3個・太陽結晶3個(エリア2)',
    rewardCurrency: 600,
    groundColor: 0xcce8f0,
    roadColor: 0xb8d7e4,
    accentColor: 0x2eff9b,
    villager: {
      name: '電力管制官レン',
      role: 'スマートグリッド管理者',
      icon: '🔋',
      robeColor: 0x1e5c4e,
      accentColor: 0x2eff9b,
      introLines: [
        '夜間でも安定して電力を供給する超大容量バッテリー網を完成させよう！',
        'ここの「エネルギーセル」3個と、充電用の「太陽結晶」3個（エリア2）をゲートへ頼む！',
      ],
      reminderLine: 'エネルギーセル3個とエリア2の太陽結晶3個、360Mを北ゲートへ！',
      solvedLines: [
        'スマートグリッド完全同期！停電ゼロの未来都市が実現したぞ！',
        '次は秋葉原・半導体クリーン区だ。国産AIチップの開発に挑もう！',
      ],
    },
    chestLabel: 'クリーン電源ポッド',
    chestRewardCurrency: 460,
    chestRewardAmount: 2,
    shrineLabel: '高速充電タワー',
    shrineBuffKind: 'gather',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 4,
    name: '秋葉原・半導体クリーン区',
    subtitle: 'ナノ精度のチップが輝く頭脳街',
    incidentTitle: '「国産次世代AIチップ開発」',
    incidentSummary: '世界を驚かせる超高速AIチップをクリーンルームで量産せよ！',
    signatureResource: 'ai_chip',
    nodeKind: 'relic_crate',
    nodeCount: 4,
    rewardMultiplier: 2,
    gateStyle: 'reiwa_laser_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 520,
    materials: [
      { itemId: 'ai_chip', amount: 3, sourceAreaIndex: 4 },
      { itemId: 'energy_cell', amount: 2, sourceAreaIndex: 3 },
      { itemId: 'solar_crystal', amount: 2, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '520M・AIチップ3(ここ)・セル2(エリア3)・太陽結晶2(エリア2)',
    rewardCurrency: 850,
    groundColor: 0xd0e4f6,
    roadColor: 0xbcd4eb,
    accentColor: 0x16a370,
    villager: {
      name: 'チップ設計士ケンジ',
      role: '半導体アーキテクト',
      icon: '🖥️',
      robeColor: 0x234766,
      accentColor: 0xffcf48,
      introLines: [
        '1ナノメートル世代の次世代AIチップ、いよいよ量産ライン稼働だ！',
        'ここのAIチップ3個、エリア3のエネルギーセル2個、エリア2の太陽結晶2個をレーザー門へ！',
      ],
      reminderLine: 'AIチップ3個・セル2個(エリア3)・太陽結晶2個(エリア2)を北門へ！',
      solvedLines: [
        'ベンチマーク世界新記録！次世代AIチップが日本の頭脳になるぞ！',
        '次はロボティクス精密工房で、自律ロボット社会を実現しよう！',
      ],
    },
    chestLabel: 'クリーンルーム金庫',
    chestRewardCurrency: 640,
    chestRewardAmount: 2,
    shrineLabel: 'オーバークロック碑',
    shrineBuffKind: 'income',
    shrineDurationSec: 30,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 5,
    name: 'ロボティクス精密工房',
    subtitle: '自律アームが息を合わせて働く工場',
    incidentTitle: '「自律ロボット社会の実証」',
    incidentSummary: '暮らしを支える精密ユニットを組み立て、全自動化を極めよう！',
    signatureResource: 'precision_unit',
    nodeKind: 'relic_crate',
    nodeCount: 4,
    rewardMultiplier: 3,
    gateStyle: 'reiwa_laser_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 700,
    materials: [
      { itemId: 'precision_unit', amount: 4, sourceAreaIndex: 5 },
      { itemId: 'ai_chip', amount: 2, sourceAreaIndex: 4 },
      { itemId: 'energy_cell', amount: 2, sourceAreaIndex: 3 },
    ],
    objectiveLabel: '700M・精密4(ここ)・AIチップ2(エリア4)・セル2(エリア3)',
    rewardCurrency: 1120,
    groundColor: 0xcbdff2,
    roadColor: 0xb6cde3,
    accentColor: 0x29d4ff,
    villager: {
      name: 'ロボ技師サクラ',
      role: '自律ロボット開発者',
      icon: '🦾',
      robeColor: 0x4b3f72,
      accentColor: 0x29d4ff,
      introLines: [
        '人と優しく共生する自律ロボットの実証実験をスタートするよ！',
        'ここの精密ユニット4個、エリア4のAIチップ2個、エリア3のエネルギーセル2個を届けて！',
      ],
      reminderLine: '精密ユニット4個・AIチップ2個(エリア4)・セル2個(エリア3)を北門へ！',
      solvedLines: [
        '全ロボットが完璧に協調稼働したよ！暮らしがぐっと快適になるね！',
        '次はリニア＆EVモビリティ回廊へ進もう！',
      ],
    },
    chestLabel: 'ロボティクス資材箱',
    chestRewardCurrency: 850,
    chestRewardAmount: 3,
    shrineLabel: 'サーボ同期タワー',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 6,
    name: 'リニア＆EVモビリティ回廊',
    subtitle: '時速500kmが駆けるゼロエミッション街道',
    incidentTitle: '「超高速ゼロエミッション物流」',
    incidentSummary: 'スマートEVとリニア網で日本列島を1時間で結ぼう！',
    signatureResource: 'smart_ev',
    nodeKind: 'relic_crate',
    nodeCount: 3,
    rewardMultiplier: 3,
    gateStyle: 'reiwa_laser_gate',
    missionKind: 'gather_and_deliver',
    currencyCost: 920,
    materials: [
      { itemId: 'smart_ev', amount: 3, sourceAreaIndex: 6 },
      { itemId: 'precision_unit', amount: 3, sourceAreaIndex: 5 },
      { itemId: 'solar_crystal', amount: 3, sourceAreaIndex: 2 },
    ],
    objectiveLabel: '920M・EV3(ここ)・精密3(エリア5)・太陽結晶3(エリア2)',
    rewardCurrency: 1450,
    groundColor: 0xd4e8f8,
    roadColor: 0xbfd8ee,
    accentColor: 0x00c2ff,
    villager: {
      name: '物流ディレクター翼',
      role: '未来交通の設計者',
      icon: '🚄',
      robeColor: 0x1d5b7a,
      accentColor: 0x7ff6ff,
      introLines: [
        'リニア中央新幹線と自動運転EVを連結し、超高速クリーン物流を開くぞ！',
        'ここの家電・EV3台、エリア5の精密ユニット3個、エリア2の太陽結晶3個をゲートへ！',
      ],
      reminderLine: '家電EV3台・精密ユニット3個(エリア5)・太陽結晶3個(エリア2)を北門へ！',
      solvedLines: [
        '時速500kmのリニア網が全線開通！日本列島が一瞬で繋がったぞ！',
        '次は未知の計算力を秘めた「つくば量子コンピューティング丘」だ！',
      ],
    },
    chestLabel: 'リニア特急コンテナ',
    chestRewardCurrency: 1100,
    chestRewardAmount: 2,
    shrineLabel: '磁気浮上ブースター',
    shrineBuffKind: 'gather',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 7,
    name: 'つくば量子コンピューティング丘',
    subtitle: '量子ビットが瞬く最先端研究都市',
    incidentTitle: '「量子コンピュータ完全稼働」',
    incidentSummary: '未知の計算力を解放する量子コアを安定させ、未来を予測しよう！',
    signatureResource: 'quantum_core',
    nodeKind: 'crystal_vein',
    nodeCount: 4,
    rewardMultiplier: 3,
    gateStyle: 'reiwa_stargate',
    missionKind: 'gather_and_deliver',
    currencyCost: 1180,
    materials: [
      { itemId: 'quantum_core', amount: 3, sourceAreaIndex: 7 },
      { itemId: 'ai_chip', amount: 3, sourceAreaIndex: 4 },
      { itemId: 'precision_unit', amount: 3, sourceAreaIndex: 5 },
    ],
    objectiveLabel: '1180M・量子コア3(ここ)・AIチップ3(エリア4)・精密3(エリア5)',
    rewardCurrency: 1850,
    groundColor: 0xd0dbf6,
    roadColor: 0xbcc9eb,
    accentColor: 0x9b5cff,
    villager: {
      name: '量子物理学者ヒカル',
      role: 'つくば量子ラボ所長',
      icon: '🔮',
      robeColor: 0x452b7a,
      accentColor: 0x32ffd2,
      introLines: [
        '気候変動も医療も解き明かす、国産量子コンピュータの起動間近です！',
        'ここの量子コア3個、エリア4のAIチップ3個、エリア5の精密ユニット3個を届けてください！',
      ],
      reminderLine: '量子コア3個・AIチップ3個(エリア4)・精密ユニット3個(エリア5)を北門へ！',
      solvedLines: [
        '量子もつれ完全安定！1万年かかる計算を1秒で解く頭脳が誕生しました！',
        '次は成層圏へ伸びる「軌道エレベーター基地」へ進みましょう！',
      ],
    },
    chestLabel: '量子バッテリー金庫',
    chestRewardCurrency: 1380,
    chestRewardAmount: 2,
    shrineLabel: '量子オーバークロック塔',
    shrineBuffKind: 'income',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 8,
    name: '軌道エレベーター基地',
    subtitle: '宇宙へ昇る成層圏スカイポート',
    incidentTitle: '「成層圏スカイポート建設」',
    incidentSummary: '宇宙と地上を繋ぐ軌道エレベーターの最終リフトテストを成功させよう！',
    signatureResource: 'solar_crystal',
    nodeKind: 'crystal_vein',
    nodeCount: 4,
    rewardMultiplier: 4,
    gateStyle: 'reiwa_stargate',
    missionKind: 'gather_and_deliver',
    currencyCost: 1480,
    materials: [
      { itemId: 'solar_crystal', amount: 4, sourceAreaIndex: 8 },
      { itemId: 'quantum_core', amount: 3, sourceAreaIndex: 7 },
      { itemId: 'smart_ev', amount: 2, sourceAreaIndex: 6 },
    ],
    objectiveLabel: '1480M・太陽結晶4(ここ)・量子3(エリア7)・EV2(エリア6)',
    rewardCurrency: 2300,
    groundColor: 0xc9e2f8,
    roadColor: 0xb6d2ee,
    accentColor: 0x5c7cff,
    villager: {
      name: '軌道管制官アキラ',
      role: '宇宙港チーフ',
      icon: '🛰️',
      robeColor: 0x203864,
      accentColor: 0x62f2ff,
      introLines: [
        '成層圏へ伸びる軌道エレベーター、いよいよ最終リフトテストだ！',
        'ここの太陽結晶4個、エリア7の量子コア3個、エリア6の家電・EV2台を転送してくれ！',
      ],
      reminderLine: '太陽結晶4個・量子コア3個(エリア7)・家電EV2台(エリア6)を北門へ！',
      solvedLines: [
        '軌道エレベーター、静止軌道へ到達！人類の新たな玄関口が完成した！',
        'いよいよ最終エリア「シンギュラリティ・未来中枢」へ！',
      ],
    },
    chestLabel: '軌道コンテナポッド',
    chestRewardCurrency: 1700,
    chestRewardAmount: 3,
    shrineLabel: '成層圏アクセラレータ',
    shrineBuffKind: 'speed',
    shrineDurationSec: 35,
  }),
  buildFrontierZone({
    eraId: 'reiwa',
    areaIndex: 9,
    name: 'シンギュラリティ・未来中枢',
    subtitle: '人とAIが共創する星間ゲートウェイ',
    incidentTitle: '「日本史の叡智・星間ネットワーク完成」',
    incidentSummary: '量子コア・太陽結晶・AIチップを接続し、歴史と未来の完全調和を成し遂げよう！',
    signatureResource: 'quantum_core',
    nodeKind: 'crystal_vein',
    nodeCount: 4,
    rewardMultiplier: 4,
    gateStyle: 'reiwa_stargate',
    missionKind: 'gather_and_deliver',
    currencyCost: 1850,
    materials: [
      { itemId: 'quantum_core', amount: 4, sourceAreaIndex: 9 },
      { itemId: 'solar_crystal', amount: 4, sourceAreaIndex: 2 },
      { itemId: 'ai_chip', amount: 3, sourceAreaIndex: 4 },
    ],
    objectiveLabel: '1850M・量子4(ここ)・太陽結晶4(エリア2)・AIチップ3(エリア4)',
    rewardCurrency: 3200,
    groundColor: 0xe2f2ff,
    roadColor: 0xd0e6fa,
    accentColor: 0x32ffb8,
    villager: {
      name: '統括AIソラ',
      role: '未来中枢の守り手',
      icon: '✨',
      robeColor: 0x2a3b6e,
      accentColor: 0x32ffb8,
      introLines: [
        '縄文から令和・未来まで、すべての歴史を歩んでこられましたね。',
        'ここの量子コア4個、エリア2の太陽結晶4個、エリア4のAIチップ3個で星間ゲートを起動しましょう！',
      ],
      reminderLine: '量子コア4個・太陽結晶4個(エリア2)・AIチップ3個(エリア4)を最奥ゲートへ！',
      solvedLines: [
        'シンギュラリティ到達！日本史のすべての叡智が未来の星々へ繋がりました！',
        '全4時代・36エリア完全制覇おめでとうございます！🗺️マップからどの時代へも自由に旅できます！',
      ],
    },
    chestLabel: 'シンギュラリティ結晶箱',
    chestRewardCurrency: 2400,
    chestRewardAmount: 3,
    shrineLabel: 'シンギュラリティ・コア',
    shrineBuffKind: 'income',
    shrineDurationSec: 45,
  }),
];

/** 全4時代のフロンティア区画テーブル（時代ごとに9エリア、計36エリア） */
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
 * 指定時代において、あるアイテムを採取できるエリア番号一覧（1..9、昇順）を返す。
 * ミッションのバックトラック案内や自動ナビに利用する。
 */
export function getResourceSourceAreas(eraId: EraId, itemId: ItemId): FrontierAreaIndex[] {
  const zones = FRONTIER_ZONES_BY_ERA[eraId];
  const found: FrontierAreaIndex[] = [];
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i];
    if (!zone) continue;
    const matchesSignature = zone.signatureResource === itemId;
    const matchesNode = zone.nodes.some((n) => n.itemId === itemId);
    if (matchesSignature || matchesNode) {
      found.push(zone.zoneIndex);
    }
  }
  return found;
}

/**
 * ミニマルHUD向けの簡潔な採取エリアヒント文字列を返す（例: 「エリア2」「エリア3・7」「エリア1」）。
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
