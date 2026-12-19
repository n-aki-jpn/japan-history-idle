import type { EraConfig, StarterTileDef, StarterTileKind } from '../types/game';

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

/**
 * 全4時代共通の「エリア1（中央 0,0）9×9箱庭レイアウト」を生成する。
 * - 西〜北西に「単一リソース採取区画（8タイル）」のみを配置（他リソース・加工機は一切混在させない）
 * - (1, 0) 納品ハブ（PropBuilders.ts の granary 経由で全時代専用3D建物＋deliveryZonePosを自動構築）
 * - (1, 2) 通貨タワー、(-2, 2) 強化テント、(-1, -2) シンボル樹木・塔
 * - gx === 0 / gy === 0 に東西南北の隣接3×3セルへ直結する十字街道を配置
 */
function buildSingleResourceArea1Tiles(params: {
  harvestKind: StarterTileKind;
  harvestLabel: string;
  hubLabel: string;
  currencyPadLabel: string;
  upgradeTentLabel: string;
  landmarkLabel: string;
  roadKind: StarterTileKind;
  roadLabel: string;
  plazaLabel: string;
  groveLabel: string;
}): StarterTileDef[] {
  return buildGridTiles(4, (gx, gy) => {
    // 1. 主要ランドマーク・納品ハブ・通貨タワー・強化施設
    if (gx === 1 && gy === 0) return { kind: 'granary', label: params.hubLabel };
    if (gx === 1 && gy === 2) return { kind: 'currency_pad', label: params.currencyPadLabel };
    if (gx === -2 && gy === 2) return { kind: 'upgrade_tent', label: params.upgradeTentLabel };
    if (gx === -1 && gy === -2) return { kind: 'sakura', label: params.landmarkLabel };

    // 2. 西〜北西の単一リソース専用採取ゾーン（8タイル）
    const isHarvestZone =
      (gx >= -4 && gx <= -2 && gy >= -3 && gy <= -2) ||
      (gx >= -4 && gx <= -3 && gy === -1);
    if (isHarvestZone) {
      return { kind: params.harvestKind, label: params.harvestLabel };
    }

    // 3. 3×3隣接エリア（東西南北）へ繋がる十字メイン街道
    if (gx === 0 || gy === 0) {
      return { kind: params.roadKind, label: params.roadLabel };
    }

    // 4. 四隅の小さな緑地アクセント
    if (Math.abs(gx) === 4 && Math.abs(gy) === 4) {
      return { kind: 'grove', label: params.groveLabel };
    }

    // 5. 広々とした中央広場
    return { kind: 'plaza', label: params.plazaLabel };
  });
}

// ---------------------------------------------------------------------------
// 時代1：縄文・弥生時代（エリア1: 9×9「はじまりの稲穂村」— お米のみ採取！）
// ---------------------------------------------------------------------------
const JOMON_STARTER_TILES: StarterTileDef[] = buildSingleResourceArea1Tiles({
  harvestKind: 'starter_paddy',
  harvestLabel: '黄金の水田',
  hubLabel: '高床倉庫・納品所',
  currencyPadLabel: 'お米タワー',
  upgradeTentLabel: '強化テント',
  landmarkLabel: '御神木桜',
  roadKind: 'dirt_road',
  roadLabel: '村の十字街道',
  plazaLabel: '稲穂の広場',
  groveLabel: '村の雑木林',
});

export const JOMON_ERA_CONFIG: EraConfig = {
  id: 'jomon',
  index: 0,
  name: '縄文・弥生時代',
  shortName: '縄文・弥生',
  currencyName: 'お米',
  currencyUnit: '俵',
  currencyIcon: '🌾',
  resourceName: 'お米',
  resourceIcon: '🌾',
  themeColor: '#6ab04c',
  cameraBaseZoom: 0.9,
  gridRadius: 4,
  worldScale: 1.0,
  mapHalfExtentTiles: 4,
  assetSetId: 'era_jomon_yayoi',
  plots: [],
  wallEvent: {
    triggerProgressRatio: 0.7,
    warningTitle: '関所渋滞が発生！',
    visualBottleneckId: 'jomon_sekisho_jam',
    causeText: 'お米が増えすぎて重く、クニごとの関所で物々交換が詰まってしまった！',
    decisionTitle: '楽市楽座＆天下統一！',
    requiredTaps: 5,
    resultSummaryText:
      '関所を撤廃し軽い貨幣（小判）と自由市場を整えたことで、戦国・江戸の商業経済が花開いた！',
  },
  skyColor: 0x24b4f2,
  oceanColor: 0x1caef0,
  groundColor: 0x76d148,
  paddySurfaceColor: 0x7ad64e,
  roadColor: 0xe6c88e,
  cliffSoilColor: 0x9c6137,
  currencyShape: 'rice_bale',
  currencyColor: 0xeec45e,
  cargoColor: 0xf3c64f,
  ambientFxColor: 0xffb7d5,
  deliveryHubLabel: '🌾 高床倉庫',
  starterTiles: JOMON_STARTER_TILES,
  starterBales: 6,
  starterCropValue: 1,
  costScale: 1,
};

// ---------------------------------------------------------------------------
// 時代2：戦国・江戸時代（エリア1: 9×9「釣り堀と寿司屋台」— 鮮魚のみ採取！）
// ---------------------------------------------------------------------------
const EDO_STARTER_TILES: StarterTileDef[] = buildSingleResourceArea1Tiles({
  harvestKind: 'edo_pier',
  harvestLabel: '江戸前の釣り堀',
  hubLabel: '寿司屋台・納品所',
  currencyPadLabel: '小判タワー',
  upgradeTentLabel: '強化道場',
  landmarkLabel: '松＆石灯籠',
  roadKind: 'edo_road',
  roadLabel: '城下の十字街道',
  plazaLabel: '城下広場',
  groveLabel: '城下竹林',
});

export const EDO_ERA_CONFIG: EraConfig = {
  id: 'edo',
  index: 1,
  name: '戦国・江戸時代',
  shortName: '戦国・江戸',
  currencyName: '小判',
  currencyUnit: '両',
  currencyIcon: '🪙',
  resourceName: '鮮魚',
  resourceIcon: '🐟',
  themeColor: '#d4a21c',
  cameraBaseZoom: 0.86,
  gridRadius: 4,
  worldScale: 1.0,
  mapHalfExtentTiles: 4,
  assetSetId: 'era_edo',
  plots: [],
  wallEvent: {
    triggerProgressRatio: 0.7,
    warningTitle: '黒船来航！',
    visualBottleneckId: 'edo_black_ship',
    causeText: '鎖国と人力・水力中心の生産では、西洋の蒸気動力に太刀打ちできない！',
    decisionTitle: '黒船来航＆文明開化！',
    requiredTaps: 5,
    resultSummaryText: '開国と殖産興業で、蒸気動力による近代化が始まった！',
  },
  skyColor: 0x28b6f0,
  oceanColor: 0x1da8e8,
  groundColor: 0x72c84c,
  paddySurfaceColor: 0xd9cbb0,
  roadColor: 0xd8d0be,
  cliffSoilColor: 0x8d633d,
  currencyShape: 'koban',
  currencyColor: 0xf2c230,
  cargoColor: 0x2e4a8a,
  ambientFxColor: 0xffc8dc,
  deliveryHubLabel: '🍣 寿司屋台',
  starterTiles: EDO_STARTER_TILES,
  starterBales: 12,
  starterCropValue: 4,
  costScale: 3,
};

// ---------------------------------------------------------------------------
// 時代3：明治・大正時代（エリア1: 9×9「はじまりの桑畑」— 繭のみ収穫！）
// ---------------------------------------------------------------------------
const MEIJI_STARTER_TILES: StarterTileDef[] = buildSingleResourceArea1Tiles({
  harvestKind: 'meiji_mulberry',
  harvestLabel: 'はじまりの桑畑',
  hubLabel: '中央取引所',
  currencyPadLabel: '札束タワー',
  upgradeTentLabel: '技師強化所',
  landmarkLabel: '文明開化の時計塔',
  roadKind: 'meiji_road',
  roadLabel: '煉瓦の十字通り',
  plazaLabel: '煉瓦広場',
  groveLabel: '街路樹公園',
});

export const MEIJI_ERA_CONFIG: EraConfig = {
  id: 'meiji',
  index: 2,
  name: '明治・大正時代',
  shortName: '明治・大正',
  currencyName: '円',
  currencyUnit: '円',
  currencyIcon: '💴',
  resourceName: '繭',
  resourceIcon: '🐛',
  themeColor: '#c0392b',
  cameraBaseZoom: 0.84,
  gridRadius: 4,
  worldScale: 1.0,
  mapHalfExtentTiles: 4,
  assetSetId: 'era_meiji',
  plots: [],
  wallEvent: {
    triggerProgressRatio: 0.7,
    warningTitle: '黒煙と過労！',
    visualBottleneckId: 'meiji_smog_overwork',
    causeText: '手作業の検品と石炭では、もう生産が追いつかない！',
    decisionTitle: '高度経済成長＆DX革命！',
    requiredTaps: 5,
    resultSummaryText: '電気・電子制御・ロボットによる完全自動化の時代へ進んだ！',
  },
  skyColor: 0x2ebaf2,
  oceanColor: 0x20aceb,
  groundColor: 0xcbb898,
  paddySurfaceColor: 0xc26e52,
  roadColor: 0xd9c5a2,
  cliffSoilColor: 0x8f5b3f,
  currencyShape: 'yen_bundle',
  currencyColor: 0x58c26d,
  cargoColor: 0xf2ead3,
  ambientFxColor: 0xffd36a,
  deliveryHubLabel: '🏛️ 中央取引所',
  starterTiles: MEIJI_STARTER_TILES,
  starterBales: 30,
  starterCropValue: 12,
  costScale: 10,
};

// ---------------------------------------------------------------------------
// 時代4：昭和・令和・未来（エリア1: 9×9「クリーン太陽光草原」— エネルギーセルのみ！）
// ---------------------------------------------------------------------------
const REIWA_STARTER_TILES: StarterTileDef[] = buildSingleResourceArea1Tiles({
  harvestKind: 'reiwa_energy',
  harvestLabel: 'クリーン太陽光草原',
  hubLabel: 'スマートハブ',
  currencyPadLabel: '電子マネータワー',
  upgradeTentLabel: 'テック強化ラボ',
  landmarkLabel: 'ホログラム桜',
  roadKind: 'reiwa_road',
  roadLabel: 'LED十字大通り',
  plazaLabel: 'スマートプラザ',
  groveLabel: '未来ポッド緑地',
});

export const REIWA_ERA_CONFIG: EraConfig = {
  id: 'reiwa',
  index: 3,
  name: '昭和・令和・未来',
  shortName: '令和・未来',
  currencyName: '電子マネー',
  currencyUnit: 'M',
  currencyIcon: '💎',
  resourceName: 'エネルギーセル',
  resourceIcon: '🔋',
  themeColor: '#2ad4ff',
  cameraBaseZoom: 0.82,
  gridRadius: 4,
  worldScale: 1.0,
  mapHalfExtentTiles: 4,
  assetSetId: 'era_reiwa',
  plots: [],
  wallEvent: {
    triggerProgressRatio: 1.0,
    warningTitle: '未来への分岐点',
    visualBottleneckId: 'reiwa_future_gate',
    causeText: '完全自動化の先に、人とAIの新しい役割が問われている。',
    decisionTitle: '未来を選べ！',
    requiredTaps: 5,
    resultSummaryText: '歴史の積み重ねが、これからの社会をつくっていく。',
  },
  skyColor: 0x3ac6f8,
  oceanColor: 0x22b8f2,
  groundColor: 0x78cf58,
  paddySurfaceColor: 0xdce8f4,
  roadColor: 0xc9d7e6,
  cliffSoilColor: 0x7b90a6,
  currencyShape: 'cyber_cube',
  currencyColor: 0x3be8ff,
  cargoColor: 0x38e8ff,
  ambientFxColor: 0x7ff3ff,
  deliveryHubLabel: '⚡ スマートハブ',
  starterTiles: REIWA_STARTER_TILES,
  starterBales: 60,
  starterCropValue: 30,
  costScale: 30,
};

export const ALL_ERAS: EraConfig[] = [
  JOMON_ERA_CONFIG,
  EDO_ERA_CONFIG,
  MEIJI_ERA_CONFIG,
  REIWA_ERA_CONFIG,
];
