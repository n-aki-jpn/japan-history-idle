import * as THREE from 'three';
import type { AssetManager } from '../core/AssetManager';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { TILE_SIZE } from '../data/eras';
import { ITEM_DEFS } from '../data/items';
import type { EraConfig, ItemId, MaterialCostItem, PlotConfig, StarterTileKind } from '../types/game';
import {
  buildPlotFacility,
  buildStarterProps,
  createCropClump,
  createCropFloor,
  createLabel,
  type LabelHandle,
  type PropContext,
} from './PropBuilders';

export interface CropInstance {
  worldX: number;
  worldZ: number;
  growth: number; // 0..1（1で収穫可能）
  regrowSpeed: number;
  baseRegrow: number;
  currencyValue: number;
  baseValue: number;
  stalkGroup: THREE.Group;
  phaseOffset: number;
  ownerPadId: string | null; // 所属プロット（初期収穫場は null）
  reservedBy: number;        // NPC / ドローンの予約ID（-1 で未予約）
}

export interface ExpansionPadRuntime {
  config: PlotConfig;
  worldX: number;
  worldZ: number;
  totalCurrencyCost: number;
  remainingCost: number;
  inFlightCost: number;
  requiredMaterials: MaterialCostItem[];
  remainingMaterials: Record<string, number>;
  inFlightMaterials: Record<string, number>;
  unlocked: boolean;
  visible: boolean;
  level: number;
  padGroup: THREE.Group;
  dashRingGroup: THREE.Group;
  progressFillMesh: THREE.Mesh;
  badgeCanvas: HTMLCanvasElement;
  badgeTexture: THREE.CanvasTexture;
  badgeSprite: THREE.Sprite;
  compactLockMode: boolean;
  unlockedTileGroup: THREE.Group | null;
  unlockedLabel: LabelHandle | null;
  bounceProgress: number; // 0..1（ボコンッ！とせり上がる演出）
  splashRingMesh: THREE.Mesh | null;
}

interface BurstParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

type SurfaceStyle =
  | 'ground'
  | 'paddy'
  | 'stone'
  | 'meadow'
  | 'forest'
  | 'plaza_dirt'
  | 'yard_dirt'
  | 'edo_stone_road'
  | 'edo_tatami_sand'
  | 'edo_mine_earth'
  | 'edo_quarry_slate'
  | 'edo_pier_timber'
  | 'edo_workyard'
  | 'meiji_terracotta_brick'
  | 'meiji_cobblestone'
  | 'meiji_mulberry_green'
  | 'meiji_coal_slate'
  | 'meiji_industrial_gravel'
  | 'reiwa_cyber_slate'
  | 'reiwa_neon_road'
  | 'reiwa_crystal_basin'
  | 'reiwa_solar_floor'
  | 'reiwa_cleanroom_plaza';

/** 縄文13×13マップのゾーン色分けカラー定数（明るく温かい日差しパレット） */
const JOMON_SURFACE_COLORS: Record<'meadow' | 'forest' | 'plaza_dirt' | 'yard_dirt', number> = {
  meadow: 0x7ad64e,
  forest: 0x4da64c,
  plaza_dirt: 0xebd09a,
  yard_dirt: 0xdfbc82,
};

/** 江戸・明治・令和の時代別ゾーン上面カラー定数（参考画風4枚に合わせた明るく鮮やかなパレット） */
const ERA234_SURFACE_COLORS: Record<
  Exclude<SurfaceStyle, 'ground' | 'paddy' | 'stone' | 'meadow' | 'forest' | 'plaza_dirt' | 'yard_dirt'>,
  number
> = {
  // 江戸：明るい石畳・砂利広場・鉄山赤土・スレート採石場・木造桟橋・工房土間
  edo_stone_road: 0xd8d0be,
  edo_tatami_sand: 0xe8dbbe,
  edo_mine_earth: 0x9c7554,
  edo_quarry_slate: 0xa0aab4,
  edo_pier_timber: 0xb88652,
  edo_workyard: 0xbba890,
  // 明治（03_meiji_era_main_style.jpg 基準）：温かなサンド＆赤レンガ・石畳・桑畑グリーン
  meiji_terracotta_brick: 0xc66e54,
  meiji_cobblestone: 0xd9c5a2,
  meiji_mulberry_green: 0x74c658,
  meiji_coal_slate: 0x6b7480,
  meiji_industrial_gravel: 0xc5b296,
  // 令和（04_reiwa_future_era.jpg 基準）：明るい白銀プラザ・爽やかシアン光彩・クリーンな未来都市
  reiwa_cyber_slate: 0xe6eff8,
  reiwa_neon_road: 0xc9d7e6,
  reiwa_crystal_basin: 0x8ad8f8,
  reiwa_solar_floor: 0x88dca4,
  reiwa_cleanroom_plaza: 0xf2f7fd,
};

interface CloudClusterDef {
  baseX: number;
  baseY: number;
  baseZ: number;
  driftSpeed: number;
  driftRange: number;
  phase: number;
  scale: number;
}

interface OrbitingCraft {
  group: THREE.Group;
  orbitRadius: number;
  speed: number;
  phase: number;
  baseY: number;
  arcCenter?: number;
  arcSpan?: number;
}

const CLOUD_PUFF_OFFSETS: readonly [number, number, number, number][] = [
  [0, 0.08, 0, 1.0],
  [-0.78, -0.05, 0.14, 0.72],
  [0.82, -0.04, -0.1, 0.76],
  [-0.32, 0.22, -0.35, 0.68],
  [0.36, 0.18, 0.34, 0.64],
];
const CLOUD_CLUSTER_COUNT = 34;
const BIRD_COUNT = 18;

/**
 * 時代別の浮島ワールド管理
 * - 初期 3×3 浮島（時代ごとに100%別の3Dアセット）
 * - 外周水面上の「白く光る点線拡張パッド＋鍵＆必要コスト吹き出し」
 * - 残額0で地面タイルと施設が「ボコンッ！」とせり上がるバウンス演出
 * - 時代刷新時に 100% 完全破棄できる dispose() 機構
 */
export class IslandWorld {
  public readonly rootGroup = new THREE.Group();
  public readonly era: EraConfig;

  private readonly palette: ToonMaterialPalette;
  private readonly ctx: PropContext;

  private readonly unlockedGridKeys = new Set<string>();
  private extraWalkableCheck: ((wx: number, wz: number) => boolean) | null = null;
  public readonly crops: CropInstance[] = [];
  public readonly pads: ExpansionPadRuntime[] = [];

  /** 偉人バフ（再生速度倍率）。AutomationSystem から毎フレーム更新される */
  public regrowMult = 1;

  public readonly deliveryZonePos = new THREE.Vector3(TILE_SIZE * 0.82, 0.05, 0.22);
  public readonly granaryTargetPos = new THREE.Vector3(TILE_SIZE * 1.12, 0.85, -0.22);
  public readonly upgradeTentPos = new THREE.Vector3();
  public readonly recycleBoxPos = new THREE.Vector3(-2 * TILE_SIZE, 0, 3 * TILE_SIZE);
  private hubGroup: THREE.Group | null = null;
  private granaryBounceTimer = 0;
  private deliveryRingMesh: THREE.Mesh | null = null;
  private upgradeRingMesh: THREE.Mesh | null = null;
  private upgradeTentAffordable = false;
  private recycleRingMesh: THREE.Mesh | null = null;
  private recycleBadgeSprite: THREE.Sprite | null = null;
  private recycleBadgeMat: THREE.SpriteMaterial | null = null;
  private recycleHighlight = false;
  private flameMesh: THREE.Mesh | null = null;
  private readonly flameBaseScale = new THREE.Vector3(1, 1, 1);

  private readonly starterBaseInstancedMeshes: THREE.InstancedMesh[] = [];
  private readonly ambientFxMesh: THREE.InstancedMesh;
  private readonly waterfallDropsMesh: THREE.InstancedMesh;
  private readonly waterfallFoamMesh: THREE.InstancedMesh;
  private readonly waterfallRippleMesh: THREE.InstancedMesh;
  private readonly cloudMesh: THREE.InstancedMesh;
  private readonly clouds: CloudClusterDef[] = [];
  private readonly burstParticlesMesh: THREE.InstancedMesh;
  private readonly burstPool: BurstParticle[] = [];
  private readonly waterWaveRings: THREE.Mesh[] = [];
  private readonly orbitingCrafts: OrbitingCraft[] = [];
  private birdFlockMesh: THREE.InstancedMesh | null = null;
  private distantBeaconMeshes: THREE.Mesh[] = [];
  private readonly extraInstancedMeshes: THREE.InstancedMesh[] = [];
  private readonly streetFlameMeshes: { mesh: THREE.Mesh; phase: number; baseY: number }[] = [];
  private volumetricFxMesh: THREE.InstancedMesh | null = null;
  private readonly volumetricSeeds: {
    x: number;
    y: number;
    z: number;
    rx: number;
    rz: number;
    phase: number;
    scale: number;
  }[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  // 滝しぶき・環境パーティクルの基準位置（複数滝タイルに完全対応）
  private readonly waterfallOrigins: { x: number; edgeZ: number }[] = [];
  private readonly hasWaterfallTile: boolean;
  private readonly waterfallDropCount: number;
  private readonly waterfallFoamCount: number;
  private readonly hasSakuraTile: boolean;
  private readonly ambientOriginX: number;
  private readonly ambientOriginZ: number;

  constructor(era: EraConfig, palette: ToonMaterialPalette, assetManager?: AssetManager) {
    this.era = era;
    this.palette = palette;
    this.ctx = {
      palette,
      era,
      assetManager,
      hybridSprites: [],
      animatedTrees: [],
      geoCache: new Map(),
      geometries: [],
      materials: [],
      textures: [],
      spinners: [],
      swingers: [],
    };

    for (const tile of era.starterTiles) {
      if (tile.kind === 'waterfall') {
        this.waterfallOrigins.push({
          x: tile.gridX * TILE_SIZE,
          edgeZ: tile.gridY * TILE_SIZE + TILE_SIZE * 0.52,
        });
      }
    }
    this.hasWaterfallTile = this.waterfallOrigins.length > 0;
    const wfCount = Math.max(1, this.waterfallOrigins.length);
    this.waterfallDropCount = wfCount * 18;
    this.waterfallFoamCount = wfCount * 9;

    const sakuraTile = era.starterTiles.find((t) => t.kind === 'sakura');
    this.hasSakuraTile = Boolean(sakuraTile);
    this.ambientOriginX = sakuraTile ? sakuraTile.gridX * TILE_SIZE : 0;
    this.ambientOriginZ = sakuraTile ? sakuraTile.gridY * TILE_SIZE : -TILE_SIZE;

    this.buildOceanEnvironment();
    this.buildStarterIsland();
    this.buildRecycleBox();
    this.buildIslandRimAndCliffTrim();
    this.buildExpansionPads();
    this.buildSurroundingMainland();
    this.buildDistantScenery();
    this.build3DStreetArchitecture();
    this.buildEraMegaMonuments();
    this.buildFloatingIslandUnderbelly();
    this.buildVolumetricSpaceParticles();

    // 外周のふわふわ白い雲（InstancedMesh 1ドローコール、画面外縁を明るく彩る）
    const cloudGeo = this.cachedGeo('cloud_puff', () => new THREE.SphereGeometry(1, 10, 8));
    const cloudMat = palette.toon('fluffy_cloud', 0xffffff, 0xe8f6ff, 0.42);
    this.cloudMesh = new THREE.InstancedMesh(
      cloudGeo,
      cloudMat,
      CLOUD_CLUSTER_COUNT * CLOUD_PUFF_OFFSETS.length
    );
    this.cloudMesh.frustumCulled = false;
    this.initCloudClusters();
    this.rootGroup.add(this.cloudMesh);

    // 環境パーティクル（桜吹雪／火の粉／データ粒。桜タイルがない時代では非表示）
    const petalGeo = this.cachedGeo('petal', () => new THREE.PlaneGeometry(0.13, 0.09));
    const petalMat = palette.basic('ambient_fx', { color: era.ambientFxColor, side: THREE.DoubleSide });
    this.ambientFxMesh = new THREE.InstancedMesh(petalGeo, petalMat, 24);
    this.ambientFxMesh.frustumCulled = false;
    this.ambientFxMesh.visible = this.hasSakuraTile;
    this.rootGroup.add(this.ambientFxMesh);

    // 滝しぶき（全滝タイル対応）
    const dropGeo = this.cachedGeo('drop', () => new THREE.BoxGeometry(0.14, 0.14, 0.14));
    const dropMat = palette.basic('waterfall_foam', { color: 0xf0fcff, transparent: true, opacity: 0.92 });
    this.waterfallDropsMesh = new THREE.InstancedMesh(dropGeo, dropMat, this.waterfallDropCount);
    this.waterfallDropsMesh.frustumCulled = false;
    this.waterfallDropsMesh.visible = this.hasWaterfallTile;
    this.rootGroup.add(this.waterfallDropsMesh);

    // 滝壺の白泡パフ（y = -0.39）
    const wfFoamGeo = this.cachedGeo('wf_foam_puff', () => new THREE.SphereGeometry(0.19, 8, 6));
    const wfFoamMat = palette.basic('wf_splash_puff', { color: 0xffffff, transparent: true, opacity: 0.92 });
    this.waterfallFoamMesh = new THREE.InstancedMesh(wfFoamGeo, wfFoamMat, this.waterfallFoamCount);
    this.waterfallFoamMesh.frustumCulled = false;
    this.waterfallFoamMesh.visible = this.hasWaterfallTile;
    this.rootGroup.add(this.waterfallFoamMesh);

    // 滝壺の波紋リング（y = -0.41）
    const wfRippleGeo = this.cachedGeo('wf_ripple_ring', () => {
      const g = new THREE.RingGeometry(0.55, 0.72, 24);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const wfRippleMat = palette.basic('wf_ripple', {
      color: 0xffffff,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.waterfallRippleMesh = new THREE.InstancedMesh(wfRippleGeo, wfRippleMat, wfCount * 2);
    this.waterfallRippleMesh.frustumCulled = false;
    this.waterfallRippleMesh.visible = this.hasWaterfallTile;
    this.rootGroup.add(this.waterfallRippleMesh);

    // 領地解放時の祝福パーティクル
    const burstGeo = this.cachedGeo('burst', () => new THREE.OctahedronGeometry(0.13, 0));
    const burstMat = palette.basic('unlock_burst', { color: 0xffe066 });
    this.burstParticlesMesh = new THREE.InstancedMesh(burstGeo, burstMat, 36);
    this.burstParticlesMesh.frustumCulled = false;
    for (let i = 0; i < 36; i++) {
      this.burstPool.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.7 });
      this.burstParticlesMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.burstParticlesMesh.instanceMatrix.needsUpdate = true;
    this.rootGroup.add(this.burstParticlesMesh);

    this.refreshPadVisibility();
  }

  private cachedGeo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
    const hit = this.ctx.geoCache.get(key);
    if (hit) return hit as T;
    const g = make();
    this.ctx.geometries.push(g);
    this.ctx.geoCache.set(key, g);
    return g;
  }

  /** 広大な海面と五重波紋リングの構築 */
  private buildOceanEnvironment(): void {
    const seaGeo = this.cachedGeo('sea_1200', () => {
      const g = new THREE.PlaneGeometry(1200, 1200);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const seaMat = this.palette.toon('ocean_surface', this.era.oceanColor, 0x1692d4, 0.24);
    const seaMesh = new THREE.Mesh(seaGeo, seaMat);
    seaMesh.position.y = -0.44;
    seaMesh.receiveShadow = true;
    this.rootGroup.add(seaMesh);

    const foamMat = this.palette.basic('ocean_foam_ring', {
      color: 0xdcf8ff,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    const baseRadius = (this.era.mapHalfExtentTiles + 2.0) * TILE_SIZE;
    for (let i = 0; i < 5; i++) {
      const rIn = baseRadius + i * 2.8;
      const thickness = i >= 3 ? 0.24 : 0.18;
      const ringGeo = this.cachedGeo(`foam_${this.era.id}_${i}`, () => {
        // rotateX(-PI/2) 後、theta ∈ [PI, 2*PI] が南側(+Z)の開放港湾になる
        const g = new THREE.RingGeometry(rIn, rIn + thickness, 48, 1, Math.PI * 1.04, Math.PI * 0.92);
        g.rotateX(-Math.PI / 2);
        return g;
      });
      const ring = new THREE.Mesh(ringGeo, foamMat);
      ring.position.y = -0.42;
      this.waterWaveRings.push(ring);
      this.rootGroup.add(ring);
    }
  }

  /** 初期タイルのサーフェス色種別を判定（全4時代で100%固有のゾーン色分け） */
  private getStarterSurfaceStyle(kind: StarterTileKind): SurfaceStyle {
    if (this.era.id === 'jomon') {
      switch (kind) {
        case 'hunting_ground':
          return 'meadow';
        case 'logging_grove':
          return 'forest';
        case 'plaza':
        case 'trading_post':
        case 'currency_pad':
        case 'dirt_road':
        case 'upgrade_tent':
          return 'plaza_dirt';
        case 'campfire_processor':
        case 'sawmill_processor':
          return 'yard_dirt';
        default:
          return 'ground';
      }
    }
    if (this.era.id === 'edo') {
      switch (kind) {
        case 'edo_road':
          return 'edo_stone_road';
        case 'edo_pier':
          return 'edo_pier_timber';
        case 'edo_mine':
          return 'edo_mine_earth';
        case 'edo_quarry':
          return 'edo_quarry_slate';
        case 'edo_forge':
        case 'edo_kiln':
          return 'edo_workyard';
        case 'edo_sushi':
        case 'plaza':
        case 'currency_pad':
        case 'upgrade_tent':
          return 'edo_tatami_sand';
        default:
          return 'ground';
      }
    }
    if (this.era.id === 'meiji') {
      switch (kind) {
        case 'meiji_mulberry':
          return 'meiji_mulberry_green';
        case 'meiji_coal':
          return 'meiji_coal_slate';
        case 'meiji_iron':
        case 'meiji_furnace':
        case 'meiji_station':
          return 'meiji_industrial_gravel';
        case 'meiji_mill':
        case 'meiji_bank':
        case 'upgrade_tent':
          return 'meiji_terracotta_brick';
        case 'meiji_road':
        case 'plaza':
        case 'currency_pad':
          return 'meiji_cobblestone';
        default:
          return 'ground';
      }
    }
    if (this.era.id === 'reiwa') {
      switch (kind) {
        case 'reiwa_metal':
          return 'reiwa_crystal_basin';
        case 'reiwa_energy':
          return 'reiwa_solar_floor';
        case 'reiwa_road':
          return 'reiwa_neon_road';
        case 'reiwa_semicon':
        case 'reiwa_vending':
        case 'reiwa_fab':
        case 'upgrade_tent':
          return 'reiwa_cleanroom_plaza';
        case 'grove':
          return 'ground';
        case 'reiwa_robot':
        case 'reiwa_station':
        case 'plaza':
        case 'currency_pad':
          return 'reiwa_cyber_slate';
        default:
          return 'reiwa_cyber_slate';
      }
    }
    return kind === 'starter_paddy' ? 'paddy' : 'ground';
  }

  /** SurfaceStyle に対応する上面カラーを返す */
  private getTopColorForStyle(style: SurfaceStyle): number {
    switch (style) {
      case 'meadow':
        return JOMON_SURFACE_COLORS.meadow;
      case 'forest':
        return JOMON_SURFACE_COLORS.forest;
      case 'plaza_dirt':
        return JOMON_SURFACE_COLORS.plaza_dirt;
      case 'yard_dirt':
        return JOMON_SURFACE_COLORS.yard_dirt;
      case 'paddy':
        return this.era.paddySurfaceColor;
      case 'stone':
        return this.era.roadColor;
      case 'ground':
        return this.era.groundColor;
      default:
        return ERA234_SURFACE_COLORS[style];
    }
  }

  /** 時代に応じた岩盤カラーを返す */
  private getRockColor(): number {
    if (this.era.id === 'reiwa') return 0x8ea4ba;
    if (this.era.id === 'meiji') return 0x7a5743;
    if (this.era.id === 'edo') return 0x7d6e61;
    return 0x7e5a3b;
  }

  /** 初期浮島の生成（ベースブロックは SurfaceStyle 単位で InstancedMesh 化しドローコール削減） */
  private buildStarterIsland(): void {
    const tiles = this.era.starterTiles;
    const count = tiles.length;
    const lowerGeo = this.cachedGeo('cliff_low_deep', () => new THREE.BoxGeometry(TILE_SIZE * 0.94, 1.45, TILE_SIZE * 0.94));
    const midGeo = this.cachedGeo('cliff_mid', () => new THREE.BoxGeometry(TILE_SIZE * 0.98, 0.42, TILE_SIZE * 0.98));
    const topGeo = this.cachedGeo('tile_top', () => new THREE.BoxGeometry(TILE_SIZE * 1.002, 0.14, TILE_SIZE * 1.002));

    const lowerInst = new THREE.InstancedMesh(lowerGeo, this.palette.toon('cliff_rock', this.getRockColor()), count);
    const midInst = new THREE.InstancedMesh(midGeo, this.palette.toon('cliff_soil', this.era.cliffSoilColor), count);
    midInst.castShadow = true;
    midInst.receiveShadow = true;

    const styleBuckets = new Map<SurfaceStyle, { wx: number; wz: number }[]>();
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(1, 1, 1);

    let hasUpgradeTentTile = false;

    for (let i = 0; i < count; i++) {
      const tile = tiles[i];
      if (!tile) continue;
      this.unlockedGridKeys.add(`${tile.gridX},${tile.gridY}`);
      const wx = tile.gridX * TILE_SIZE;
      const wz = tile.gridY * TILE_SIZE;

      this.dummy.position.set(wx, -1.12, wz);
      this.dummy.updateMatrix();
      lowerInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(wx, -0.24, wz);
      this.dummy.updateMatrix();
      midInst.setMatrixAt(i, this.dummy.matrix);

      const style = this.getStarterSurfaceStyle(tile.kind);
      let bucket = styleBuckets.get(style);
      if (!bucket) {
        bucket = [];
        styleBuckets.set(style, bucket);
      }
      bucket.push({ wx, wz });

      const tileGroup = new THREE.Group();
      tileGroup.position.set(wx, 0, wz);

      if (tile.kind === 'starter_paddy') {
        this.buildCropField(tileGroup, wx, wz, 6, this.era.starterCropValue, 2.3, null);
      } else {
        const res = buildStarterProps(this.ctx, tileGroup, tile.kind);
        if (res.hub) {
          this.hubGroup = res.hub;
          this.addDeliveryZone(tileGroup, wx, wz);
        }
        if (res.flame) {
          this.flameMesh = res.flame;
          this.flameBaseScale.copy(res.flame.scale);
        }
        if (res.upgradeRing) {
          hasUpgradeTentTile = true;
          this.upgradeRingMesh = res.upgradeRing;
          this.upgradeTentPos.set(wx, 0, wz);
        }
      }
      this.rootGroup.add(tileGroup);
    }

    lowerInst.instanceMatrix.needsUpdate = true;
    lowerInst.computeBoundingSphere();
    midInst.instanceMatrix.needsUpdate = true;
    midInst.computeBoundingSphere();
    this.rootGroup.add(lowerInst, midInst);
    this.starterBaseInstancedMeshes.push(lowerInst, midInst);

    for (const [style, positions] of styleBuckets) {
      const topColor = this.getTopColorForStyle(style);
      const topInst = new THREE.InstancedMesh(
        topGeo,
        this.palette.toon(`tile_top_${style}`, topColor),
        positions.length
      );
      topInst.receiveShadow = true;
      for (let i = 0; i < positions.length; i++) {
        const pos = positions[i];
        if (!pos) continue;
        this.dummy.position.set(pos.wx, -0.05, pos.wz);
        this.dummy.updateMatrix();
        topInst.setMatrixAt(i, this.dummy.matrix);
      }
      topInst.instanceMatrix.needsUpdate = true;
      topInst.computeBoundingSphere();
      this.rootGroup.add(topInst);
      this.starterBaseInstancedMeshes.push(topInst);
    }

    // 江戸〜令和など専用強化テントタイルを持たない時代は、中央(0,0)広場南西寄りに離して配置
    if (!hasUpgradeTentTile) {
      const compactTent = new THREE.Group();
      compactTent.position.set(-1.15, 0, 1.15);
      compactTent.scale.setScalar(0.68);
      const res = buildStarterProps(this.ctx, compactTent, 'upgrade_tent');
      this.upgradeTentPos.set(-1.15, 0, 1.15);
      this.upgradeRingMesh = res.upgradeRing ?? null;
      this.rootGroup.add(compactTent);
    }
  }

  /**
   * 背中満タンによる詰みを防ぐ「♻️ 資材リサイクル箱」を全時代の南西広場へ配置
   * （乗るだけで背中の余剰アイテムを少額換金して空にできる）
   */
  private buildRecycleBox(): void {
    const rx = -2 * TILE_SIZE;
    const rz = 3 * TILE_SIZE;
    this.recycleBoxPos.set(rx, 0, rz);

    const g = new THREE.Group();
    g.position.set(rx, 0, rz);

    // 地面のエメラルド発光リング
    const ringGeo = this.cachedGeo('recycle_ring_geo', () => {
      const geo = new THREE.RingGeometry(0.68, 0.92, 24);
      geo.rotateX(-Math.PI / 2);
      return geo;
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ctx.materials.push(ringMat);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.04;
    this.recycleRingMesh = ring;
    g.add(ring);

    const basePad = new THREE.Mesh(
      this.cachedGeo('recycle_pad_geo', () => new THREE.CylinderGeometry(0.62, 0.68, 0.08, 18)),
      this.palette.toon('recycle_pad', 0x264b3b)
    );
    basePad.position.y = 0.04;
    basePad.receiveShadow = true;
    g.add(basePad);

    const id = this.era.id;
    const woodMat = this.palette.toon('recycle_wood', 0x8b5a2b);
    const trimMat = this.palette.toon(
      'recycle_trim',
      id === 'edo' ? 0xc0392b : id === 'meiji' ? 0x1e8449 : id === 'reiwa' ? 0x34d399 : 0xc48f50
    );

    if (id === 'jomon') {
      // 木製かご・丸枠回収桶
      const tub = new THREE.Mesh(
        this.cachedGeo('recycle_jomon_tub', () => new THREE.CylinderGeometry(0.5, 0.4, 0.56, 12)),
        woodMat
      );
      tub.position.y = 0.36;
      tub.castShadow = true;
      const rim = new THREE.Mesh(
        this.cachedGeo('recycle_jomon_rim', () => new THREE.TorusGeometry(0.49, 0.06, 8, 16)),
        trimMat
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.62;
      g.add(tub, rim);
    } else if (id === 'edo') {
      // 町内のリサイクル木箱＋朱漆縁
      const box = new THREE.Mesh(
        this.cachedGeo('recycle_edo_box', () => new THREE.BoxGeometry(0.92, 0.58, 0.78)),
        woodMat
      );
      box.position.y = 0.37;
      box.castShadow = true;
      const frame = new THREE.Mesh(
        this.cachedGeo('recycle_edo_frame', () => new THREE.BoxGeometry(0.98, 0.12, 0.84)),
        trimMat
      );
      frame.position.y = 0.66;
      g.add(box, frame);
    } else if (id === 'meiji') {
      // 緑の洋風リサイクルポスト箱
      const body = new THREE.Mesh(
        this.cachedGeo('recycle_meiji_box', () => new THREE.BoxGeometry(0.84, 0.82, 0.72)),
        trimMat
      );
      body.position.y = 0.49;
      body.castShadow = true;
      const cap = new THREE.Mesh(
        this.cachedGeo('recycle_meiji_cap', () => new THREE.CylinderGeometry(0.44, 0.46, 0.18, 12)),
        this.palette.toon('recycle_iron', 0x374151)
      );
      cap.position.y = 0.94;
      g.add(body, cap);
    } else {
      // 令和：エメラルド発光スマート回収ポッド
      const pod = new THREE.Mesh(
        this.cachedGeo('recycle_reiwa_pod', () => new THREE.CylinderGeometry(0.46, 0.54, 0.86, 14)),
        this.palette.toon('recycle_white', 0xf4faff)
      );
      pod.position.y = 0.5;
      pod.castShadow = true;
      const band = new THREE.Mesh(
        this.cachedGeo('recycle_reiwa_band', () => new THREE.TorusGeometry(0.5, 0.05, 8, 18)),
        this.palette.basic('recycle_reiwa_glow', { color: 0x34d399 })
      );
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.84;
      g.add(pod, band);
    }

    // 頭上 ♻️ 小型アイコンバッジ（通常時・近接時／満タン時のみ表示）
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = 'rgba(14, 34, 28, 0.92)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(64, 64, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 58px "Segoe UI Emoji", "Hiragino Kaku Gothic ProN", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#52f09a';
      ctx.fillText('♻', 64, 67);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.ctx.textures.push(tex);
    const badgeMat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      depthTest: false,
    });
    this.ctx.materials.push(badgeMat);
    const badge = new THREE.Sprite(badgeMat);
    badge.position.set(0, 1.55, 0);
    badge.scale.set(0.95, 0.95, 1);
    badge.renderOrder = 16;
    badge.visible = false;
    this.recycleBadgeMat = badgeMat;
    this.recycleBadgeSprite = badge;
    g.add(badge);

    this.rootGroup.add(g);
  }

  /**
   * 初期浮島の外周エッジを自動検出し、時代別の縁取りリップ＆崖面ディテールを
   * すべて InstancedMesh にバッチ化して配置（60fps維持＆100% dispose対応）
   */
  private buildIslandRimAndCliffTrim(): void {
    interface RimEdge {
      x: number;
      z: number;
      rotY: number;
      idx: number;
    }
    const edges: RimEdge[] = [];
    const offset = TILE_SIZE * 0.506;
    const dirs: readonly [number, number, number][] = [
      [0, 1, 0],             // South（南側の海岸線のみに崖リップ・護岸を配置し、西・北・東は本土と陸続きにする）
    ];

    for (const tile of this.era.starterTiles) {
      const wx = tile.gridX * TILE_SIZE;
      const wz = tile.gridY * TILE_SIZE;
      for (const [dx, dz, rotY] of dirs) {
        if (tile.kind === 'waterfall' && dz === 1) continue;
        if (this.unlockedGridKeys.has(`${tile.gridX + dx},${tile.gridY + dz}`)) continue;
        edges.push({
          x: wx + dx * offset,
          z: wz + dz * offset,
          rotY,
          idx: edges.length,
        });
      }
    }
    if (edges.length === 0) return;

    const id = this.era.id;
    const edgeLen = TILE_SIZE * 1.035;

    // 1. 上縁のせり出しリップ（芝縁／石縁／白銀パラペット）
    const lipColor =
      id === 'jomon'
        ? 0x82dc52
        : id === 'edo'
          ? 0x78d250
          : id === 'meiji'
            ? 0xe6dcc8
            : 0xeef5fc;
    const lipH = id === 'reiwa' ? 0.14 : 0.11;
    const lipY = id === 'reiwa' ? 0.055 : 0.025;
    const lipGeo = this.cachedGeo(`rim_lip_${id}`, () => new THREE.BoxGeometry(edgeLen, lipH, 0.18));
    const lipInst = new THREE.InstancedMesh(lipGeo, this.palette.toon(`rim_lip_${id}`, lipColor), edges.length);
    lipInst.receiveShadow = true;

    for (let i = 0; i < edges.length; i++) {
      const e = edges[i]!;
      this.dummy.position.set(e.x, lipY, e.z);
      this.dummy.rotation.set(0, e.rotY, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      lipInst.setMatrixAt(i, this.dummy.matrix);
    }
    lipInst.instanceMatrix.needsUpdate = true;
    lipInst.computeBoundingSphere();
    this.rootGroup.add(lipInst);
    this.starterBaseInstancedMeshes.push(lipInst);

    // 2. 崖側面の時代固有トリム
    if (id === 'jomon') {
      // 縄文：木の根・太縄バンド（0xc49552）
      const bandGeo = this.cachedGeo('rim_jomon_rope', () => new THREE.BoxGeometry(edgeLen * 0.96, 0.09, 0.12));
      const bandInst = new THREE.InstancedMesh(bandGeo, this.palette.toon('rim_jomon_rope', 0xc49552), edges.length);
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i]!;
        this.dummy.position.set(e.x, -0.22 + (i % 2 === 0 ? 0.03 : -0.02), e.z);
        this.dummy.rotation.set(0, e.rotY, i % 2 === 0 ? 0.05 : -0.05);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        bandInst.setMatrixAt(i, this.dummy.matrix);
      }
      bandInst.instanceMatrix.needsUpdate = true;
      bandInst.computeBoundingSphere();
      this.rootGroup.add(bandInst);
      this.starterBaseInstancedMeshes.push(bandInst);
    } else if (id === 'edo') {
      // 江戸：段差のある城郭石垣（ishigaki 0x9ea3a8 / 0x7c8288）
      const stoneGeo = this.cachedGeo('rim_edo_stone', () => new THREE.BoxGeometry(TILE_SIZE * 0.47, 0.17, 0.13));
      const upperStoneInst = new THREE.InstancedMesh(
        stoneGeo,
        this.palette.toon('rim_edo_ishigaki_light', 0x9ea3a8),
        edges.length * 2
      );
      const lowerStoneInst = new THREE.InstancedMesh(
        stoneGeo,
        this.palette.toon('rim_edo_ishigaki_dark', 0x7c8288),
        edges.length * 2
      );
      let uIdx = 0;
      let lIdx = 0;
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i]!;
        const tx = Math.cos(e.rotY);
        const tz = -Math.sin(e.rotY);
        for (const s of [-0.25, 0.25]) {
          this.dummy.position.set(e.x + tx * TILE_SIZE * s, -0.16, e.z + tz * TILE_SIZE * s);
          this.dummy.rotation.set(0, e.rotY, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          upperStoneInst.setMatrixAt(uIdx++, this.dummy.matrix);

          this.dummy.position.set(
            e.x + tx * TILE_SIZE * (s + 0.06),
            -0.34,
            e.z + tz * TILE_SIZE * (s + 0.06)
          );
          this.dummy.updateMatrix();
          lowerStoneInst.setMatrixAt(lIdx++, this.dummy.matrix);
        }
      }
      upperStoneInst.instanceMatrix.needsUpdate = true;
      upperStoneInst.computeBoundingSphere();
      lowerStoneInst.instanceMatrix.needsUpdate = true;
      lowerStoneInst.computeBoundingSphere();
      this.rootGroup.add(upperStoneInst, lowerStoneInst);
      this.starterBaseInstancedMeshes.push(upperStoneInst, lowerStoneInst);
    } else if (id === 'meiji') {
      // 明治：赤レンガ護岸トリム（0xb85e46）
      const brickGeo = this.cachedGeo('rim_meiji_brick', () => new THREE.BoxGeometry(edgeLen, 0.22, 0.13));
      const brickInst = new THREE.InstancedMesh(brickGeo, this.palette.toon('rim_meiji_brick', 0xb85e46), edges.length);
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i]!;
        this.dummy.position.set(e.x, -0.22, e.z);
        this.dummy.rotation.set(0, e.rotY, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        brickInst.setMatrixAt(i, this.dummy.matrix);
      }
      brickInst.instanceMatrix.needsUpdate = true;
      brickInst.computeBoundingSphere();
      this.rootGroup.add(brickInst);
      this.starterBaseInstancedMeshes.push(brickInst);
    } else {
      // 令和：パステルシアンの発光ライン（0x4ceeff）
      const glowGeo = this.cachedGeo('rim_reiwa_glow', () => new THREE.BoxGeometry(edgeLen, 0.065, 0.12));
      const glowInst = new THREE.InstancedMesh(
        glowGeo,
        this.palette.basic('rim_reiwa_glow', { color: 0x4ceeff }),
        edges.length
      );
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i]!;
        this.dummy.position.set(e.x, -0.1, e.z);
        this.dummy.rotation.set(0, e.rotY, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        glowInst.setMatrixAt(i, this.dummy.matrix);
      }
      glowInst.instanceMatrix.needsUpdate = true;
      glowInst.computeBoundingSphere();
      this.rootGroup.add(glowInst);
      this.starterBaseInstancedMeshes.push(glowInst);
    }
  }

  /** 外周海上に浮かぶ2層・34個のふわふわ雲海クラスタを初期化（近接本土・ジョイスティックに被らない高度と距離） */
  private initCloudClusters(): void {
    const nearR = (this.era.mapHalfExtentTiles + 7.5) * TILE_SIZE;
    const farR = (this.era.mapHalfExtentTiles + 14.5) * TILE_SIZE;
    for (let i = 0; i < CLOUD_CLUSTER_COUNT; i++) {
      const angle = (i / CLOUD_CLUSTER_COUNT) * Math.PI * 2 + (i % 2 === 0 ? 0.14 : -0.09);
      const isOuter = i % 2 === 1;
      const r = (isOuter ? farR : nearR) + ((i * 29) % 10) * 0.9;
      this.clouds.push({
        baseX: Math.cos(angle) * r,
        baseY: isOuter ? 10.2 + ((i * 23) % 10) * 0.36 : 7.2 + ((i * 19) % 10) * 0.25,
        baseZ: Math.sin(angle) * r,
        driftSpeed: 0.14 + (i % 4) * 0.045,
        driftRange: 2.2 + (i % 3) * 0.95,
        phase: i * 1.37,
        scale: isOuter ? 3.8 + (i % 4) * 0.55 : 2.5 + (i % 4) * 0.32,
      });
    }
    this.updateClouds(0);
  }

  /**
   * 連続する日本本土大陸（西・北・東がプレイ可能エリアと段差なく陸続き）を構築
   * - 南側（z > +(M + 0.52) * TILE_SIZE）のみを開放港湾として海へ開く
   * - 拡張パッド・幹線道路・メガモニュメント・明治SL・令和新幹線高架との干渉ゼロを厳守
   */
  private buildSurroundingMainland(): void {
    const id = this.era.id;
    const M = this.era.mapHalfExtentTiles;
    const coastZ = (M + 0.52) * TILE_SIZE;
    const shoreR = (M + 3.2) * TILE_SIZE;

    const hash01 = (seed: number): number => {
      const v = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
      return v - Math.floor(v);
    };

    const startAng = -Math.PI * 1.06;
    const endAng = Math.PI * 0.04;

    const rockColor = this.getRockColor();
    const flatLandColor =
      id === 'jomon'
        ? 0x72c64b
        : id === 'edo'
          ? 0x78c452
          : id === 'meiji'
            ? 0x8ac266
            : 0xdce8f4;
    const hillColor =
      id === 'jomon'
        ? 0x4ca33c
        : id === 'edo'
          ? 0x529944
          : id === 'meiji'
            ? 0x5a8e4c
            : 0x7898b8;
    const mountainColor =
      id === 'jomon'
        ? 0x3b7c46
        : id === 'edo'
          ? 0x36645a
          : id === 'meiji'
            ? 0x4b626c
            : 0x3c587c;

    const discGeo = this.cachedGeo('ml_disc', () => new THREE.CylinderGeometry(1, 1.08, 1, 12));
    const ridgeGeo = this.cachedGeo('ml_ridge', () => new THREE.CylinderGeometry(0.32, 1.0, 1, 10));
    const peakGeo = this.cachedGeo('ml_peak', () => new THREE.ConeGeometry(1, 1, 8));

    const cliffMat = this.palette.toon(`ml_cliff_${id}`, rockColor);
    const flatLandMat = this.palette.toon(`ml_flat_land_${id}`, flatLandColor);
    const hillMat = this.palette.toon(`ml_hill_${id}`, hillColor);
    const mountainMat = this.palette.toon(`ml_mountain_${id}`, mountainColor);

    // 1a. プレイ可能ステージと段差なく直結する広大な連続本土平地エプロン（上面 y = +0.005、タイル上面 y = +0.02 とシームレス）
    // エリア2〜9（北進フロンティア渓谷）とその奥の連山・富士山までシームレスに支える奥行 420
    const apronDepth = 420;
    const apronGeo = this.cachedGeo('ml_apron_flat', () => new THREE.BoxGeometry(520, 0.56, apronDepth));
    const apronMesh = new THREE.Mesh(apronGeo, flatLandMat);
    apronMesh.position.set(0, -0.275, coastZ - apronDepth * 0.5);
    apronMesh.receiveShadow = true;
    this.rootGroup.add(apronMesh);

    // 南海岸の岩盤アンダーベース（海面 y = -0.44 へ自然に落とす）
    const coastBankGeo = this.cachedGeo('ml_coast_bank', () => new THREE.BoxGeometry(520, 0.55, 2.2));
    const coastBankMesh = new THREE.Mesh(coastBankGeo, cliffMat);
    coastBankMesh.position.set(0, -0.52, coastZ - 0.8);
    this.rootGroup.add(coastBankMesh);

    // 1b. 主島の左右外側から南側港湾へ緩やかに張り出す有機的な湾岸岬（ペンインスラ）
    const capeSlots: readonly { x: number; z: number; rx: number; rz: number; rot: number }[] = [
      // 西側（南西岬：やや長めに張り出して美しい入江を作る）
      { x: -(M + 4.4) * TILE_SIZE, z: coastZ + 4.5, rx: 10.5, rz: 9.0, rot: 0.2 },
      { x: -(M + 6.8) * TILE_SIZE, z: coastZ + 11.5, rx: 12.5, rz: 10.5, rot: -0.15 },
      { x: -(M + 10.2) * TILE_SIZE, z: coastZ + 17.5, rx: 14.0, rz: 10.0, rot: 0.35 },
      // 東側（南東岬：カメラ手前なので背を低くコンパクトにして視界を遮らない）
      { x: (M + 4.6) * TILE_SIZE, z: coastZ + 3.2, rx: 10.2, rz: 7.8, rot: -0.25 },
      { x: (M + 7.6) * TILE_SIZE, z: coastZ + 8.5, rx: 11.5, rz: 8.2, rot: 0.18 },
    ];
    const capeCliffInst = new THREE.InstancedMesh(discGeo, cliffMat, capeSlots.length);
    const capeTopInst = new THREE.InstancedMesh(discGeo, flatLandMat, capeSlots.length);
    for (let i = 0; i < capeSlots.length; i++) {
      const cs = capeSlots[i]!;
      this.dummy.position.set(cs.x, -0.54, cs.z);
      this.dummy.rotation.set(0, cs.rot, 0);
      this.dummy.scale.set(cs.rx * 1.04, 0.9, cs.rz * 1.04);
      this.dummy.updateMatrix();
      capeCliffInst.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(cs.x, -0.275, cs.z);
      this.dummy.scale.set(cs.rx, 0.56, cs.rz);
      this.dummy.updateMatrix();
      capeTopInst.setMatrixAt(i, this.dummy.matrix);
    }
    capeCliffInst.instanceMatrix.needsUpdate = true;
    capeTopInst.instanceMatrix.needsUpdate = true;
    capeTopInst.receiveShadow = true;
    this.rootGroup.add(capeCliffInst, capeTopInst);
    this.extraInstancedMeshes.push(capeCliffInst, capeTopInst);

    // 1c. 中景丘陵＆奥地台地（20個＋渓谷両翼10個・地平線へなだらかにせり上がる緑の段丘。北部フロンティア渓谷は左右から挟み込む）
    const frontierSouthZ = -(M + 1.4) * TILE_SIZE;
    const frontierNorthZ = -(M + 62) * TILE_SIZE;
    const baseMidSlots = 20;
    const valleyHillSlots = 10;
    const midSlots = baseMidSlots + valleyHillSlots;
    const midInst = new THREE.InstancedMesh(discGeo, hillMat, midSlots);
    for (let i = 0; i < baseMidSlots; i++) {
      const t = i / (baseMidSlots - 1);
      const ang = THREE.MathUtils.lerp(startAng - 0.04, endAng + 0.04, t);
      const rDisk = 24 + hash01(i * 7.3 + 11) * 9;
      const dist = shoreR + 28 + rDisk * 0.72 + hash01(i * 2.9 + 5) * 14;
      const h = 2.8 + hash01(i * 6.1 + 3) * 4.8;
      let hx = Math.cos(ang) * dist;
      const hz = Math.sin(ang) * dist;
      const rx = rDisk * 1.2;
      const rz = rDisk * 0.95;
      // 北部RPGフロンティア渓谷（x ∈ [-17.5, +17.5], z ∈ [frontierNorthZ, frontierSouthZ]）へ被る丘は左右へ退避して渓谷壁を形成
      if (hz + rz * 0.88 > frontierNorthZ - 4 && hz - rz * 0.88 < frontierSouthZ && Math.abs(hx) < 17.8 + rx * 0.92) {
        const side = hx < 0 ? -1 : 1;
        hx = side * (18.8 + rx * 0.95 + (i % 3) * 3.5);
      }
      this.dummy.position.set(hx, h * 0.5 - 0.5, hz);
      this.dummy.rotation.set(0, ang + 0.5, 0);
      this.dummy.scale.set(rx, h, rz);
      this.dummy.updateMatrix();
      midInst.setMatrixAt(i, this.dummy.matrix);
    }
    // 渓谷両翼の連なる中景丘陵（エリア2〜9の左右背後に奥行きを演出）
    for (let j = 0; j < valleyHillSlots; j++) {
      const side = j % 2 === 0 ? -1 : 1;
      const row = Math.floor(j / 2);
      const t = (row + 0.5) / (valleyHillSlots / 2);
      const rDisk = 15 + hash01(j * 9.1 + 71) * 7;
      const rx = rDisk * 1.05;
      const rz = rDisk * 1.15;
      const h = 3.2 + hash01(j * 5.7 + 43) * 4.6;
      const hx = side * (32 + rx * 0.85 + hash01(j * 3.3 + 19) * 6);
      const hz = THREE.MathUtils.lerp(frontierSouthZ - 14, frontierNorthZ + 6, t);
      this.dummy.position.set(hx, h * 0.5 - 0.5, hz);
      this.dummy.rotation.set(0, j * 0.7, 0);
      this.dummy.scale.set(rx, h, rz);
      this.dummy.updateMatrix();
      midInst.setMatrixAt(baseMidSlots + j, this.dummy.matrix);
    }
    midInst.instanceMatrix.needsUpdate = true;
    this.rootGroup.add(midInst);
    this.extraInstancedMeshes.push(midInst);

    // 1d. 遠景大山地・日本アルプス風連山（46峰・富士山の裾野と繋がり地平線まで続く）
    const ridgeCount = 22;
    const peakCount = 24;
    const ridgeInst = new THREE.InstancedMesh(ridgeGeo, hillMat, ridgeCount);
    const peakInst = new THREE.InstancedMesh(peakGeo, mountainMat, peakCount);
    for (let i = 0; i < ridgeCount; i++) {
      const t = i / (ridgeCount - 1);
      const ang = THREE.MathUtils.lerp(startAng - 0.06, endAng + 0.06, t);
      const dist = shoreR + 62 + hash01(i * 8.7 + 19) * 52;
      const rx = 20 + hash01(i * 3.7 + 21) * 18;
      const h = 8 + hash01(i * 5.1 + 23) * 12;
      const mx = Math.cos(ang) * dist;
      let mz = Math.sin(ang) * dist;
      if (Math.abs(mx) < 18.5 + rx * 0.85 && mz + rx * 0.85 > frontierNorthZ - 4) {
        mz = frontierNorthZ - 6 - rx * 0.92 - (i % 3) * 4;
      }
      this.dummy.position.set(mx, h * 0.45 - 0.4, mz);
      this.dummy.rotation.set(0, ang + i * 0.3, 0);
      this.dummy.scale.set(rx, h, rx * 0.8);
      this.dummy.updateMatrix();
      ridgeInst.setMatrixAt(i, this.dummy.matrix);
    }
    for (let i = 0; i < peakCount; i++) {
      const t = i / (peakCount - 1);
      const ang = THREE.MathUtils.lerp(startAng - 0.05, endAng + 0.05, t);
      const dist = shoreR + 82 + hash01(i * 9.3 + 31) * 85;
      const rx = 22 + hash01(i * 4.3 + 37) * 20;
      const h = 14 + hash01(i * 6.7 + 41) * 20;
      const mx = Math.cos(ang) * dist;
      let mz = Math.sin(ang) * dist;
      if (Math.abs(mx) < 18.5 + rx * 0.85 && mz + rx * 0.85 > frontierNorthZ - 4) {
        mz = frontierNorthZ - 10 - rx * 0.95 - (i % 4) * 5;
      }
      this.dummy.position.set(mx, h * 0.45 - 0.4, mz);
      this.dummy.rotation.set(0, ang * 1.3 + i, 0);
      this.dummy.scale.set(rx, h, rx * 0.85);
      this.dummy.updateMatrix();
      peakInst.setMatrixAt(i, this.dummy.matrix);
    }
    ridgeInst.instanceMatrix.needsUpdate = true;
    peakInst.instanceMatrix.needsUpdate = true;
    this.rootGroup.add(ridgeInst, peakInst);
    this.extraInstancedMeshes.push(ridgeInst, peakInst);

    // 2. 主島から地上レベルで途切れず地平線へ直結する幹線道路（西・北・東）＋沿道街灯／木
    this.buildMainlandBridgesAndRoads(M, shoreR);

    // 3. 時代別の近接〜遠景外周文明＆大自然（InstancedMesh一括描画）
    this.buildMainlandCivilization(M, shoreR, startAng, endAng, hash01);
  }

  /** 主島外周から地上レベルで地平線へ直結する時代別の幹線道路（西・北・東）と沿道プロップ */
  private buildMainlandBridgesAndRoads(M: number, _shoreR: number): void {
    const id = this.era.id;
    const roadStart = (M + 0.45) * TILE_SIZE;
    const outerRoadLen = 220;
    const roadZ = roadStart + outerRoadLen * 0.5;

    const roadMat = this.palette.toon(
      `ml_outer_road_${id}`,
      id === 'jomon' ? 0xd2ab76 : id === 'edo' ? 0xd8d0be : id === 'meiji' ? 0xaba08e : 0x3b5372
    );
    const trimMat =
      id === 'reiwa'
        ? this.palette.basic('ml_road_glow', { color: 0x4ceeff })
        : this.palette.toon(`ml_road_trim_${id}`, id === 'meiji' ? 0x525a64 : 0xe4d8be);
    const postMat = this.palette.toon(
      `ml_road_post_${id}`,
      id === 'jomon' ? 0x764c26 : id === 'edo' ? 0x9aa4ae : id === 'meiji' ? 0x2a323c : 0xeef6ff
    );
    const lampMat = this.palette.basic(
      `ml_road_lamp_${id}`,
      { color: id === 'jomon' ? 0xff9b38 : id === 'edo' ? 0xffdc78 : id === 'meiji' ? 0xffe992 : 0x52f2ff }
    );

    const outerRoadGeo = this.cachedGeo('ml_outer_road', () => new THREE.BoxGeometry(2.8, 0.014, outerRoadLen));
    const outerTrimGeo = this.cachedGeo('ml_outer_trim', () => new THREE.BoxGeometry(0.18, 0.018, outerRoadLen));
    const postGeo = this.cachedGeo('ml_road_post', () => new THREE.CylinderGeometry(0.08, 0.12, 1.5, 6));
    const lampGeo = this.cachedGeo('ml_road_lamp', () => new THREE.SphereGeometry(0.18, 8, 6));

    const axes: readonly number[] = [
      -Math.PI * 0.5, // 北
      Math.PI,        // 西
      0,              // 東
    ];

    const markerStart = (M + 2.2) * TILE_SIZE;
    for (const angle of axes) {
      const grp = new THREE.Group();
      grp.rotation.y = Math.PI * 0.5 - angle;

      // 地上直結の幹線道路（y = 0.012：連続本土 0.005 より上、拡張パッド点線 0.025 や解放タイル 0.02 より下）
      const road = new THREE.Mesh(outerRoadGeo, roadMat);
      road.position.set(0, 0.012, roadZ);
      road.receiveShadow = true;
      grp.add(road);

      for (const sx of [-1.42, 1.42]) {
        const trim = new THREE.Mesh(outerTrimGeo, trimMat);
        trim.position.set(sx, 0.014, roadZ);
        grp.add(trim);
      }

      // 沿道にかがり火／石灯籠／ガス灯／ネオン街灯を点々と配置し、奥行き感を強調
      // ※北軸はフロンティア渓谷回廊内に専用門・灯籠を配置するため、渓谷区間（pz <= (M+62.5)*TILE_SIZE）はスキップ
      const isNorthAxis = Math.abs(angle + Math.PI * 0.5) < 0.01;
      for (let d = 0; d < 7; d++) {
        const pz = markerStart + d * 8.5;
        if (isNorthAxis && pz <= (M + 62.5) * TILE_SIZE) continue;
        if (id === 'meiji' && Math.abs(pz - (M + 2.6) * TILE_SIZE) < 1.8) continue;
        for (const sx of [-2.15, 2.15]) {
          const post = new THREE.Mesh(postGeo, postMat);
          post.position.set(sx, 0.75, pz);
          const lamp = new THREE.Mesh(lampGeo, lampMat);
          lamp.position.set(sx, 1.62, pz);
          grp.add(post, lamp);
        }
      }

      this.rootGroup.add(grp);
    }
  }

  /** 時代別の外周本土の自然（原生林・松並木）と街並み（竪穴住居・城下町・赤レンガ街・ネオ東京高層ビル群） */
  private buildMainlandCivilization(
    M: number,
    shoreR: number,
    startAng: number,
    endAng: number,
    hash01: (seed: number) => number
  ): void {
    const id = this.era.id;
    const nearStartDist = (M + 1.85) * TILE_SIZE;
    const padHalf = (M + 1.65) * TILE_SIZE;
    const coastZ = (M + 0.15) * TILE_SIZE;
    const slRailR = (M + 2.6) * TILE_SIZE;
    const shinkansenZ = -(M + 1.8) * TILE_SIZE;

    // プレイ可能領域・拡張パッド・北部フロンティア渓谷・南側港湾・幹線道路・メガモニュメント・鉄道高架との干渉判定
    const frontierSouthZ = -(M + 1.4) * TILE_SIZE;
    const frontierNorthZ = -(M + 62) * TILE_SIZE;
    const megaBx = -(M + 5.8) * TILE_SIZE;
    const megaBz = id === 'reiwa' ? -(M + 3.4) * TILE_SIZE : -(M + 2.2) * TILE_SIZE;
    const neMegaBx = (M + 5.2) * TILE_SIZE;
    const neMegaBz = -(M + 2.2) * TILE_SIZE;

    const isBlockedByCorridor = (x: number, z: number): boolean => {
      if (Math.abs(x) < padHalf && Math.abs(z) < padHalf) return true;
      // 北部RPGフロンティア渓谷回廊（x ∈ [-17.5, +17.5], z ∈ [-(M+62)*TILE_SIZE, -(M+1.4)*TILE_SIZE]）を完全クリア
      if (Math.abs(x) <= 17.5 && z <= frontierSouthZ && z >= frontierNorthZ) return true;
      if (z > coastZ && Math.abs(x) < (M + 2.6) * TILE_SIZE) return true;
      if (x > (M + 1.5) * TILE_SIZE && z > (M + 1.5) * TILE_SIZE) return true;
      if (Math.abs(x) < 2.8 && z < 0) return true;
      if (Math.abs(z) < 2.8) return true;
      if (id === 'reiwa') {
        if (Math.hypot(x - megaBx, z - megaBz) < 7.2) return true;
        if (Math.abs(z - shinkansenZ) < 2.8) return true;
      } else {
        if (Math.hypot(x - megaBx, z - megaBz) < 6.4) return true;
        if (id === 'jomon' && Math.hypot(x - neMegaBx, z - neMegaBz) < 5.0) return true;
        if (id === 'meiji') {
          if (Math.hypot(x - neMegaBx, z - neMegaBz) < 5.2) return true;
          if (Math.abs(Math.max(Math.abs(x), Math.abs(z)) - slRailR) < 2.1) return true;
        }
      }
      return false;
    };

    // 拡張パッド直外から遠景丘陵まで、除外ゾーンを確実に避けつつサンプリング
    const sampleLandPos = (seed: number, rMin: number, rMax: number): { x: number; z: number; ang: number } | null => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const s = seed + attempt * 37.3;
        const ang = THREE.MathUtils.lerp(startAng + 0.03, endAng - 0.03, hash01(s * 1.37 + 3));
        const dist = rMin + hash01(s * 2.91 + 7) * (rMax - rMin);
        const x = Math.cos(ang) * dist;
        const z = Math.sin(ang) * dist;
        if (!isBlockedByCorridor(x, z)) {
          return { x, z, ang };
        }
      }
      return null;
    };

    // 共通の木インスタンシングヘルパー
    const placeForest = (count: number, rMin: number, rMax: number, foliageA: number, foliageB: number, baseScale: number): void => {
      const trunkGeo = this.cachedGeo('ml_tree_trunk', () => new THREE.CylinderGeometry(0.16, 0.24, 1.25, 6));
      const crownGeo = this.cachedGeo('ml_tree_crown', () => new THREE.ConeGeometry(0.95, 2.05, 7));
      const trunkMat = this.palette.toon(`ml_trunk_${id}`, 0x6c4328);
      const leafMatA = this.palette.toon(`ml_leaf_a_${id}`, foliageA);
      const leafMatB = this.palette.toon(`ml_leaf_b_${id}`, foliageB);

      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
      const leavesA = new THREE.InstancedMesh(crownGeo, leafMatA, count);
      const leavesB = new THREE.InstancedMesh(crownGeo, leafMatB, count);
      let tIdx = 0;
      let aIdx = 0;
      let bIdx = 0;

      for (let i = 0; i < count; i++) {
        const p = sampleLandPos(i * 11 + 101, rMin, rMax);
        if (!p) continue;
        const s = baseScale * (0.8 + hash01(i * 4.3 + 55) * 0.65);
        const baseY = p.z < -shoreR - 25 || Math.hypot(p.x, p.z) > shoreR + 28 ? 0.55 : 0.02;

        this.dummy.position.set(p.x, baseY + 0.62 * s, p.z);
        this.dummy.rotation.set(0, hash01(i * 3.3) * Math.PI * 2, 0);
        this.dummy.scale.setScalar(s);
        this.dummy.updateMatrix();
        trunks.setMatrixAt(tIdx++, this.dummy.matrix);

        this.dummy.position.set(p.x, baseY + 1.85 * s, p.z);
        this.dummy.scale.set(s * 1.1, s * 1.2, s * 1.1);
        this.dummy.updateMatrix();
        if (i % 2 === 0) {
          leavesA.setMatrixAt(aIdx++, this.dummy.matrix);
        } else {
          leavesB.setMatrixAt(bIdx++, this.dummy.matrix);
        }
      }
      trunks.count = tIdx;
      leavesA.count = aIdx;
      leavesB.count = bIdx;
      trunks.instanceMatrix.needsUpdate = true;
      leavesA.instanceMatrix.needsUpdate = true;
      leavesB.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(trunks, leavesA, leavesB);
      this.extraInstancedMeshes.push(trunks, leavesA, leavesB);
    };

    if (id === 'jomon') {
      // 縄文：拡張パッドすぐ外から続く果てしない原生林（210本）＋遠景竪穴住居集落（26棟）
      placeForest(210, nearStartDist, shoreR + 62, 0x4bb442, 0x358c38, 1.32);

      const hutCount = 26;
      const baseGeo = this.cachedGeo('ml_jomon_hut_b', () => new THREE.CylinderGeometry(1.15, 1.25, 0.48, 8));
      const roofGeo = this.cachedGeo('ml_jomon_hut_r', () => new THREE.ConeGeometry(1.5, 1.85, 8));
      const baseInst = new THREE.InstancedMesh(baseGeo, this.palette.toon('ml_j_hut_base', 0x8f6642), hutCount);
      const roofInst = new THREE.InstancedMesh(roofGeo, this.palette.toon('ml_j_hut_roof', 0xc79e58), hutCount);
      let idx = 0;
      for (let i = 0; i < hutCount; i++) {
        const p = sampleLandPos(i * 19 + 401, nearStartDist + 1.2, shoreR + 28);
        if (!p) continue;
        const s = 1.0 + hash01(i * 3.1 + 77) * 0.45;
        this.dummy.position.set(p.x, 0.24 * s, p.z);
        this.dummy.rotation.set(0, p.ang, 0);
        this.dummy.scale.setScalar(s);
        this.dummy.updateMatrix();
        baseInst.setMatrixAt(idx, this.dummy.matrix);

        this.dummy.position.set(p.x, 0.24 * s + 1.02 * s, p.z);
        this.dummy.updateMatrix();
        roofInst.setMatrixAt(idx, this.dummy.matrix);
        idx++;
      }
      baseInst.count = idx;
      roofInst.count = idx;
      baseInst.instanceMatrix.needsUpdate = true;
      roofInst.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(baseInst, roofInst);
      this.extraInstancedMeshes.push(baseInst, roofInst);
    } else if (id === 'edo') {
      // 戦国・江戸：松・桜並木（120本）＋陸続きの広大な城下町（120棟）
      placeForest(120, nearStartDist + 6, shoreR + 62, 0x3b8c4c, 0xf7b2cc, 1.28);

      const houseCount = 120;
      const wallGeo = this.cachedGeo('ml_edo_wall', () => new THREE.BoxGeometry(2.1, 1.45, 1.7));
      const roofGeo = this.cachedGeo('ml_edo_roof', () => new THREE.ConeGeometry(1.75, 0.95, 4));
      const wallInst = new THREE.InstancedMesh(wallGeo, this.palette.toon('ml_e_wall', 0xf6f1e6), houseCount);
      const roofInst = new THREE.InstancedMesh(roofGeo, this.palette.toon('ml_e_roof', 0x333c4a), houseCount);
      let idx = 0;
      for (let i = 0; i < houseCount; i++) {
        const p = sampleLandPos(i * 17 + 501, nearStartDist + 0.8, shoreR + 34);
        if (!p) continue;
        const s = 0.92 + hash01(i * 5.3 + 12) * 0.62;
        const rot = p.ang + Math.PI * 0.5;
        this.dummy.position.set(p.x, 0.72 * s, p.z);
        this.dummy.rotation.set(0, rot, 0);
        this.dummy.scale.setScalar(s);
        this.dummy.updateMatrix();
        wallInst.setMatrixAt(idx, this.dummy.matrix);

        this.dummy.position.set(p.x, 1.85 * s, p.z);
        this.dummy.rotation.set(0, rot + Math.PI * 0.25, 0);
        this.dummy.updateMatrix();
        roofInst.setMatrixAt(idx, this.dummy.matrix);
        idx++;
      }
      wallInst.count = idx;
      roofInst.count = idx;
      wallInst.instanceMatrix.needsUpdate = true;
      roofInst.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(wallInst, roofInst);
      this.extraInstancedMeshes.push(wallInst, roofInst);
    } else if (id === 'meiji') {
      // 明治・大正：丘陵公園の並木（85本）＋赤レンガ工場・倉庫・洋館群（105棟）＋煙突（28本）
      placeForest(85, nearStartDist + 8, shoreR + 62, 0x4f944a, 0xd8a84e, 1.32);

      const bldgCount = 105;
      const bodyGeo = this.cachedGeo('ml_meiji_body', () => new THREE.BoxGeometry(2.6, 2.2, 2.0));
      const roofGeo = this.cachedGeo('ml_meiji_roof', () => new THREE.ConeGeometry(2.15, 0.95, 4));
      const bodyInst = new THREE.InstancedMesh(bodyGeo, this.palette.toon('ml_m_brick', 0xb85240), bldgCount);
      const roofInst = new THREE.InstancedMesh(roofGeo, this.palette.toon('ml_m_slate', 0x3b4858), bldgCount);
      let idx = 0;
      for (let i = 0; i < bldgCount; i++) {
        const p = sampleLandPos(i * 23 + 601, nearStartDist + 1.0, shoreR + 38);
        if (!p) continue;
        const sx = 0.95 + hash01(i * 3.9 + 15) * 0.8;
        const sy = 0.85 + hash01(i * 6.1 + 17) * 1.05;
        const sz = 0.9 + hash01(i * 2.7 + 19) * 0.65;
        const rot = p.ang + Math.PI * 0.5;
        this.dummy.position.set(p.x, 1.1 * sy, p.z);
        this.dummy.rotation.set(0, rot, 0);
        this.dummy.scale.set(sx, sy, sz);
        this.dummy.updateMatrix();
        bodyInst.setMatrixAt(idx, this.dummy.matrix);

        this.dummy.position.set(p.x, 2.2 * sy + 0.45, p.z);
        this.dummy.rotation.set(0, rot + Math.PI * 0.25, 0);
        this.dummy.scale.set(sx, 1, sz);
        this.dummy.updateMatrix();
        roofInst.setMatrixAt(idx, this.dummy.matrix);
        idx++;
      }
      bodyInst.count = idx;
      roofInst.count = idx;
      bodyInst.instanceMatrix.needsUpdate = true;
      roofInst.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(bodyInst, roofInst);
      this.extraInstancedMeshes.push(bodyInst, roofInst);

      const stackCount = 28;
      const stackGeo = this.cachedGeo('ml_meiji_stack', () => new THREE.CylinderGeometry(0.28, 0.45, 5.4, 8));
      const stackInst = new THREE.InstancedMesh(stackGeo, this.palette.toon('ml_m_stack', 0x9b4436), stackCount);
      let sIdx = 0;
      for (let i = 0; i < stackCount; i++) {
        const p = sampleLandPos(i * 29 + 701, nearStartDist + 4, shoreR + 36);
        if (!p) continue;
        this.dummy.position.set(p.x + 1.2, 2.7, p.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(1 + hash01(i * 4.1) * 0.45);
        this.dummy.updateMatrix();
        stackInst.setMatrixAt(sIdx++, this.dummy.matrix);
      }
      stackInst.count = sIdx;
      stackInst.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(stackInst);
      this.extraInstancedMeshes.push(stackInst);
    } else {
      // 昭和・令和・未来：湾岸〜地平線を埋め尽くすネオ東京の超高層ビル群（135棟）＋ネオン発光トップ＋湾口ゲートタワー
      const towerCount = 135;
      const towerGeo = this.cachedGeo('ml_reiwa_tower', () => new THREE.BoxGeometry(3.2, 1, 3.2));
      const crownGeo = this.cachedGeo('ml_reiwa_crown', () => new THREE.BoxGeometry(3.32, 0.45, 3.32));
      const towerMat = this.palette.toon('ml_r_glass', 0xd8e8f8, 0x265a92, 0.18);
      const neonMatA = this.palette.basic('ml_r_neon_cyan', { color: 0x42f0ff });
      const neonMatB = this.palette.basic('ml_r_neon_mag', { color: 0xff62dc });

      const towers = new THREE.InstancedMesh(towerGeo, towerMat, towerCount);
      const crownsA = new THREE.InstancedMesh(crownGeo, neonMatA, towerCount);
      const crownsB = new THREE.InstancedMesh(crownGeo, neonMatB, towerCount);
      let tIdx = 0;
      let aIdx = 0;
      let bIdx = 0;

      for (let i = 0; i < towerCount; i++) {
        const p = sampleLandPos(i * 31 + 801, nearStartDist + 1.4, shoreR + 52);
        if (!p) continue;
        const h = 6.5 + hash01(i * 7.1 + 29) * 25.5;
        const w = 0.85 + hash01(i * 3.7 + 43) * 1.15;
        this.dummy.position.set(p.x, h * 0.5, p.z);
        this.dummy.rotation.set(0, p.ang, 0);
        this.dummy.scale.set(w, h, w);
        this.dummy.updateMatrix();
        towers.setMatrixAt(tIdx++, this.dummy.matrix);

        this.dummy.position.set(p.x, h + 0.15, p.z);
        this.dummy.scale.set(w, 1, w);
        this.dummy.updateMatrix();
        if (i % 2 === 0) {
          crownsA.setMatrixAt(aIdx++, this.dummy.matrix);
        } else {
          crownsB.setMatrixAt(bIdx++, this.dummy.matrix);
        }
      }
      towers.count = tIdx;
      crownsA.count = aIdx;
      crownsB.count = bIdx;
      towers.instanceMatrix.needsUpdate = true;
      crownsA.instanceMatrix.needsUpdate = true;
      crownsB.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(towers, crownsA, crownsB);
      this.extraInstancedMeshes.push(towers, crownsA, crownsB);

      // 南東＆南西の湾口岬を彩る光る未来ゲートタワー
      const gateGeo = this.cachedGeo('ml_reiwa_gate', () => new THREE.BoxGeometry(0.9, 14.5, 0.9));
      const gateMat = this.palette.toon('ml_r_gate_white', 0xf4f9ff);
      for (const ang of [Math.PI * 0.04, -Math.PI * 1.06]) {
        const gx = Math.cos(ang) * (shoreR + 6);
        const gz = Math.sin(ang) * (shoreR + 6);
        const pylon = new THREE.Mesh(gateGeo, gateMat);
        pylon.position.set(gx, 7.0, gz);
        const tip = new THREE.Mesh(
          this.cachedGeo('ml_reiwa_gate_tip', () => new THREE.OctahedronGeometry(0.95, 0)),
          neonMatA
        );
        tip.position.set(gx, 15.2, gz);
        this.rootGroup.add(pylon, tip);
      }
    }

    // 北部フロンティア渓谷の左右エッジ（|x| ∈ [18.8, 29.5]）に時代別の並木・城下町・赤レンガ街・超高層ビル群を連ねて渓谷景観を演出
    this.buildNorthernValleyFraming(M, frontierSouthZ, frontierNorthZ, hash01, isBlockedByCorridor);
  }

  /** 北部RPGフロンティア渓谷の左右縁を彩る時代別の沿道フレーム景観（InstancedMesh一括描画） */
  private buildNorthernValleyFraming(
    _M: number,
    frontierSouthZ: number,
    frontierNorthZ: number,
    hash01: (seed: number) => number,
    isBlocked: (x: number, z: number) => boolean
  ): void {
    const id = this.era.id;
    const rows = 36;
    const slots: { x: number; z: number; side: number; seed: number }[] = [];

    for (let i = 0; i < rows; i++) {
      const t = (i + 0.5) / rows;
      const baseZ = THREE.MathUtils.lerp(frontierSouthZ - 2.5, frontierNorthZ + 1.5, t);
      for (const side of [-1, 1]) {
        for (let tier = 0; tier < 2; tier++) {
          const seed = i * 17 + (side > 0 ? 73 : 19) + tier * 131;
          const x = side * (18.4 + tier * 5.8 + hash01(seed * 1.7) * 4.2);
          const z = baseZ + (hash01(seed * 2.3) - 0.5) * 3.2;
          if (!isBlocked(x, z)) {
            slots.push({ x, z, side, seed });
          }
        }
      }
    }
    if (slots.length === 0) return;

    if (id === 'jomon') {
      const trunkGeo = this.cachedGeo('ml_tree_trunk', () => new THREE.CylinderGeometry(0.16, 0.24, 1.25, 6));
      const crownGeo = this.cachedGeo('ml_tree_crown', () => new THREE.ConeGeometry(0.95, 2.05, 7));
      const trunks = new THREE.InstancedMesh(trunkGeo, this.palette.toon('ml_trunk_jomon', 0x6c4328), slots.length);
      const leavesA = new THREE.InstancedMesh(crownGeo, this.palette.toon('ml_leaf_a_jomon', 0x4bb442), slots.length);
      const leavesB = new THREE.InstancedMesh(crownGeo, this.palette.toon('ml_leaf_b_jomon', 0x358c38), slots.length);
      let aIdx = 0;
      let bIdx = 0;
      for (let i = 0; i < slots.length; i++) {
        const sl = slots[i]!;
        const s = 1.25 + hash01(sl.seed * 3.1) * 0.75;
        this.dummy.position.set(sl.x, 0.62 * s, sl.z);
        this.dummy.rotation.set(0, hash01(sl.seed * 4.7) * Math.PI * 2, 0);
        this.dummy.scale.setScalar(s);
        this.dummy.updateMatrix();
        trunks.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(sl.x, 1.88 * s, sl.z);
        this.dummy.scale.set(s * 1.12, s * 1.25, s * 1.12);
        this.dummy.updateMatrix();
        if (i % 2 === 0) leavesA.setMatrixAt(aIdx++, this.dummy.matrix);
        else leavesB.setMatrixAt(bIdx++, this.dummy.matrix);
      }
      leavesA.count = aIdx;
      leavesB.count = bIdx;
      trunks.instanceMatrix.needsUpdate = true;
      leavesA.instanceMatrix.needsUpdate = true;
      leavesB.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(trunks, leavesA, leavesB);
      this.extraInstancedMeshes.push(trunks, leavesA, leavesB);
    } else if (id === 'edo') {
      const wallGeo = this.cachedGeo('ml_edo_wall', () => new THREE.BoxGeometry(2.1, 1.45, 1.7));
      const roofGeo = this.cachedGeo('ml_edo_roof', () => new THREE.ConeGeometry(1.75, 0.95, 4));
      const trunkGeo = this.cachedGeo('ml_tree_trunk', () => new THREE.CylinderGeometry(0.16, 0.24, 1.25, 6));
      const crownGeo = this.cachedGeo('ml_tree_crown', () => new THREE.ConeGeometry(0.95, 2.05, 7));
      const wallInst = new THREE.InstancedMesh(wallGeo, this.palette.toon('ml_e_wall', 0xf6f1e6), slots.length);
      const roofInst = new THREE.InstancedMesh(roofGeo, this.palette.toon('ml_e_roof', 0x333c4a), slots.length);
      const trunks = new THREE.InstancedMesh(trunkGeo, this.palette.toon('ml_trunk_edo', 0x6c4328), slots.length);
      const leaves = new THREE.InstancedMesh(crownGeo, this.palette.toon('ml_leaf_a_edo', 0x3b8c4c), slots.length);
      let hIdx = 0;
      let tIdx = 0;
      for (let i = 0; i < slots.length; i++) {
        const sl = slots[i]!;
        if (i % 3 === 0) {
          const s = 1.2 + hash01(sl.seed * 3.1) * 0.5;
          this.dummy.position.set(sl.x, 0.62 * s, sl.z);
          this.dummy.rotation.set(0, hash01(sl.seed) * Math.PI * 2, 0);
          this.dummy.scale.setScalar(s);
          this.dummy.updateMatrix();
          trunks.setMatrixAt(tIdx, this.dummy.matrix);
          this.dummy.position.set(sl.x, 1.85 * s, sl.z);
          this.dummy.scale.set(s * 1.1, s * 1.2, s * 1.1);
          this.dummy.updateMatrix();
          leaves.setMatrixAt(tIdx++, this.dummy.matrix);
        } else {
          const s = 1.05 + hash01(sl.seed * 2.9) * 0.55;
          const rot = sl.side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
          this.dummy.position.set(sl.x, 0.72 * s, sl.z);
          this.dummy.rotation.set(0, rot, 0);
          this.dummy.scale.setScalar(s);
          this.dummy.updateMatrix();
          wallInst.setMatrixAt(hIdx, this.dummy.matrix);
          this.dummy.position.set(sl.x, 1.85 * s, sl.z);
          this.dummy.rotation.set(0, rot + Math.PI * 0.25, 0);
          this.dummy.updateMatrix();
          roofInst.setMatrixAt(hIdx++, this.dummy.matrix);
        }
      }
      wallInst.count = hIdx;
      roofInst.count = hIdx;
      trunks.count = tIdx;
      leaves.count = tIdx;
      wallInst.instanceMatrix.needsUpdate = true;
      roofInst.instanceMatrix.needsUpdate = true;
      trunks.instanceMatrix.needsUpdate = true;
      leaves.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(wallInst, roofInst, trunks, leaves);
      this.extraInstancedMeshes.push(wallInst, roofInst, trunks, leaves);
    } else if (id === 'meiji') {
      const bodyGeo = this.cachedGeo('ml_meiji_body', () => new THREE.BoxGeometry(2.6, 2.2, 2.0));
      const roofGeo = this.cachedGeo('ml_meiji_roof', () => new THREE.ConeGeometry(2.15, 0.95, 4));
      const bodyInst = new THREE.InstancedMesh(bodyGeo, this.palette.toon('ml_m_brick', 0xb85240), slots.length);
      const roofInst = new THREE.InstancedMesh(roofGeo, this.palette.toon('ml_m_slate', 0x3b4858), slots.length);
      for (let i = 0; i < slots.length; i++) {
        const sl = slots[i]!;
        const sx = 1.0 + hash01(sl.seed * 3.1) * 0.6;
        const sy = 1.0 + hash01(sl.seed * 5.3) * 1.1;
        const sz = 0.95 + hash01(sl.seed * 2.1) * 0.5;
        const rot = sl.side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        this.dummy.position.set(sl.x, 1.1 * sy, sl.z);
        this.dummy.rotation.set(0, rot, 0);
        this.dummy.scale.set(sx, sy, sz);
        this.dummy.updateMatrix();
        bodyInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(sl.x, 2.2 * sy + 0.45, sl.z);
        this.dummy.rotation.set(0, rot + Math.PI * 0.25, 0);
        this.dummy.scale.set(sx, 1, sz);
        this.dummy.updateMatrix();
        roofInst.setMatrixAt(i, this.dummy.matrix);
      }
      bodyInst.instanceMatrix.needsUpdate = true;
      roofInst.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(bodyInst, roofInst);
      this.extraInstancedMeshes.push(bodyInst, roofInst);
    } else {
      const towerGeo = this.cachedGeo('ml_reiwa_tower', () => new THREE.BoxGeometry(3.2, 1, 3.2));
      const crownGeo = this.cachedGeo('ml_reiwa_crown', () => new THREE.BoxGeometry(3.32, 0.45, 3.32));
      const towers = new THREE.InstancedMesh(
        towerGeo,
        this.palette.toon('ml_r_glass', 0xd8e8f8, 0x265a92, 0.18),
        slots.length
      );
      const crownsA = new THREE.InstancedMesh(
        crownGeo,
        this.palette.basic('ml_r_neon_cyan', { color: 0x42f0ff }),
        slots.length
      );
      const crownsB = new THREE.InstancedMesh(
        crownGeo,
        this.palette.basic('ml_r_neon_mag', { color: 0xff62dc }),
        slots.length
      );
      let aIdx = 0;
      let bIdx = 0;
      for (let i = 0; i < slots.length; i++) {
        const sl = slots[i]!;
        const h = 8.0 + hash01(sl.seed * 6.7) * 20.0;
        const w = 0.9 + hash01(sl.seed * 3.3) * 0.9;
        this.dummy.position.set(sl.x, h * 0.5, sl.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(w, h, w);
        this.dummy.updateMatrix();
        towers.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(sl.x, h + 0.15, sl.z);
        this.dummy.scale.set(w, 1, w);
        this.dummy.updateMatrix();
        if (i % 2 === 0) crownsA.setMatrixAt(aIdx++, this.dummy.matrix);
        else crownsB.setMatrixAt(bIdx++, this.dummy.matrix);
      }
      crownsA.count = aIdx;
      crownsB.count = bIdx;
      towers.instanceMatrix.needsUpdate = true;
      crownsA.instanceMatrix.needsUpdate = true;
      crownsB.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(towers, crownsA, crownsB);
      this.extraInstancedMeshes.push(towers, crownsA, crownsB);
    }
  }

  /** 外周海の霊峰富士山・有機的多峰湾岸島・水路と港湾の大型船/蒸気船/飛行船・渡り鳥を構築 */
  private buildDistantScenery(): void {
    const id = this.era.id;
    const M = this.era.mapHalfExtentTiles;

    // 1. 北西地平線にそびえる雪化粧の霊峰・富士山（エリア9の奥に雄大にそびえ立つ配置）
    const fujiX = -(M + 34) * TILE_SIZE;
    const fujiZ = -(M + 64) * TILE_SIZE;
    const fuji = new THREE.Group();
    fuji.position.set(fujiX, -0.45, fujiZ);
    fuji.scale.setScalar(1.48);

    const fujiFootColor =
      id === 'jomon' ? 0x3b8444 : id === 'edo' ? 0x2c4b7a : id === 'meiji' ? 0x4c4c6d : 0x263f78;
    const fujiSlopeColor =
      id === 'jomon' ? 0x52637a : id === 'edo' ? 0x274c8c : id === 'meiji' ? 0x585378 : 0x2f539c;
    const fujiSnowColor = id === 'meiji' ? 0xfff0cc : 0xffffff;

    const fujiFoot = new THREE.Mesh(
      this.cachedGeo('fuji_foot', () => new THREE.CylinderGeometry(10.5, 26.0, 8.5, 18)),
      this.palette.toon(`fuji_foot_${id}`, fujiFootColor)
    );
    fujiFoot.position.y = 4.25;
    const fujiSlope = new THREE.Mesh(
      this.cachedGeo('fuji_slope', () => new THREE.CylinderGeometry(3.2, 11.2, 13.5, 18)),
      this.palette.toon(`fuji_slope_${id}`, fujiSlopeColor)
    );
    fujiSlope.position.y = 14.5;
    const fujiSnow = new THREE.Mesh(
      this.cachedGeo('fuji_snow', () => new THREE.CylinderGeometry(2.6, 5.8, 5.2, 18)),
      this.palette.toon(`fuji_snow_${id}`, fujiSnowColor)
    );
    fujiSnow.position.y = 22.0;
    fuji.add(fujiFoot, fujiSlope, fujiSnow);

    if (id === 'reiwa') {
      const fujiHalo = new THREE.Mesh(
        this.cachedGeo('fuji_reiwa_halo', () => new THREE.TorusGeometry(6.8, 0.24, 10, 36)),
        this.palette.basic('fuji_reiwa_glow', { color: 0x54f0ff })
      );
      fujiHalo.rotation.x = Math.PI / 2.2;
      fujiHalo.position.y = 20.5;
      this.ctx.spinners.push({ obj: fujiHalo, axis: 'z', speed: 0.35 });
      fuji.add(fujiHalo);
    }
    this.rootGroup.add(fuji);

    // 2. 南側ハーバーベイを彩る6つの有機的・多峰湾岸島（四角いBoxGeometryを全廃）
    const bayIslandSlots: Array<{ angle: number; distTiles: number; scale: number; rot: number }> = [
      { angle: Math.PI * 0.24, distTiles: M + 8.5, scale: 3.4, rot: 0.4 },
      { angle: Math.PI * 0.38, distTiles: M + 12.0, scale: 4.5, rot: -0.7 },
      { angle: Math.PI * 0.50, distTiles: M + 9.2, scale: 3.6, rot: 1.1 },
      { angle: Math.PI * 0.63, distTiles: M + 13.4, scale: 4.8, rot: -1.4 },
      { angle: Math.PI * 0.76, distTiles: M + 8.8, scale: 3.3, rot: 0.8 },
      { angle: Math.PI * 0.48, distTiles: M + 17.5, scale: 5.6, rot: 0.2 },
    ];

    const rockGeo = this.cachedGeo('dist_bay_rock', () => new THREE.CylinderGeometry(1.42, 1.88, 1.05, 9));
    const soilGeo = this.cachedGeo('dist_bay_soil', () => new THREE.CylinderGeometry(1.36, 1.54, 0.52, 9));
    const topGeo = this.cachedGeo('dist_bay_top', () => new THREE.CylinderGeometry(1.26, 1.42, 0.24, 9));
    const peakGeo = this.cachedGeo('dist_bay_peak', () => new THREE.ConeGeometry(0.96, 1.85, 7));
    const foamRingGeo = this.cachedGeo('dist_bay_foam', () => {
      const g = new THREE.RingGeometry(1.92, 2.24, 24);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const treeTrunkGeo = this.cachedGeo('dist_tree_trunk', () => new THREE.CylinderGeometry(0.11, 0.15, 0.68, 7));
    const treeCrownGeo = this.cachedGeo('dist_tree_crown', () => new THREE.DodecahedronGeometry(0.48, 0));

    const rockMat = this.palette.toon('dist_rock', this.getRockColor());
    const soilMat = this.palette.toon('dist_soil', this.era.cliffSoilColor);
    const topMat = this.palette.toon('dist_top', id === 'reiwa' ? 0xddebf8 : this.era.groundColor);
    const peakMat = this.palette.toon('dist_peak', id === 'reiwa' ? 0x80a8d4 : id === 'edo' ? 0x4b7454 : 0x5c7c4e);
    const foamMat = this.palette.basic('dist_foam_ring', {
      color: 0xe6fbff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const trunkMat = this.palette.toon('dist_trunk', 0x6b442b);
    const foliageMat = this.palette.toon('dist_foliage', id === 'edo' ? 0x3b8444 : 0x5bbd4a);

    for (let i = 0; i < bayIslandSlots.length; i++) {
      const slot = bayIslandSlots[i]!;
      const rWorld = slot.distTiles * TILE_SIZE;
      const ix = Math.cos(slot.angle) * rWorld;
      const iz = Math.sin(slot.angle) * rWorld;

      const islet = new THREE.Group();
      islet.position.set(ix, -0.08, iz);
      islet.rotation.y = slot.rot;
      islet.scale.set(slot.scale * 1.15, slot.scale, slot.scale * 0.88);

      const lower = new THREE.Mesh(rockGeo, rockMat);
      lower.position.y = -0.68;
      const mid = new THREE.Mesh(soilGeo, soilMat);
      mid.position.y = -0.2;
      const top = new THREE.Mesh(topGeo, topMat);
      top.position.y = 0.05;
      top.receiveShadow = true;
      const foam = new THREE.Mesh(foamRingGeo, foamMat);
      foam.position.y = -0.34;
      const peakA = new THREE.Mesh(peakGeo, peakMat);
      peakA.position.set(-0.28, 0.92, -0.22);
      const peakB = new THREE.Mesh(peakGeo, peakMat);
      peakB.position.set(0.38, 0.68, 0.14);
      peakB.scale.setScalar(0.68);
      islet.add(lower, mid, top, foam, peakA, peakB);

      if (id !== 'reiwa') {
        for (const [tx, tz] of [[-0.65, 0.42], [0.68, 0.34]] as [number, number][]) {
          const trunk = new THREE.Mesh(treeTrunkGeo, trunkMat);
          trunk.position.set(tx, 0.44, tz);
          const crown = new THREE.Mesh(treeCrownGeo, foliageMat);
          crown.position.set(tx, 0.9, tz);
          islet.add(trunk, crown);
        }
      }

      if (id === 'jomon' && i % 2 === 0) {
        const mono = new THREE.Mesh(
          this.cachedGeo('dist_jomon_mono', () => new THREE.CylinderGeometry(0.14, 0.24, 1.35, 6)),
          rockMat
        );
        mono.position.set(0.55, 0.72, -0.52);
        islet.add(mono);
      } else if (id === 'edo' && i % 2 === 0) {
        const toriiMat = this.palette.toon('dist_torii', 0xd6322c);
        const pillarGeo = this.cachedGeo('dist_torii_p', () => new THREE.CylinderGeometry(0.08, 0.09, 1.15, 7));
        const lintelGeo = this.cachedGeo('dist_torii_l', () => new THREE.BoxGeometry(1.22, 0.12, 0.14));
        const pL = new THREE.Mesh(pillarGeo, toriiMat);
        pL.position.set(-0.34, 0.68, 0.7);
        const pR = new THREE.Mesh(pillarGeo, toriiMat);
        pR.position.set(0.34, 0.68, 0.7);
        const l1 = new THREE.Mesh(lintelGeo, toriiMat);
        l1.position.set(0, 1.22, 0.7);
        islet.add(pL, pR, l1);
      } else if (id === 'meiji' && i % 2 === 0) {
        const lhBrick = this.palette.toon('dist_lh_brick', 0xb85040);
        const beaconMat = this.palette.basic('dist_lh_glow', { color: 0xfff08a });
        const body = new THREE.Mesh(
          this.cachedGeo('dist_lh_body', () => new THREE.CylinderGeometry(0.24, 0.38, 1.65, 10)),
          lhBrick
        );
        body.position.set(0.48, 0.9, 0.48);
        const lamp = new THREE.Mesh(
          this.cachedGeo('dist_lh_lamp', () => new THREE.SphereGeometry(0.22, 8, 8)),
          beaconMat
        );
        lamp.position.set(0.48, 1.82, 0.48);
        this.distantBeaconMeshes.push(lamp);
        islet.add(body, lamp);
      } else if (id === 'reiwa') {
        const pylon = new THREE.Mesh(
          this.cachedGeo('dist_reiwa_pylon', () => new THREE.CylinderGeometry(0.16, 0.28, 2.05, 8)),
          this.palette.toon('dist_reiwa_metal', 0xd8e8f8)
        );
        pylon.position.set(0.45, 1.05, 0.45);
        const halo = new THREE.Mesh(
          this.cachedGeo('dist_reiwa_halo', () => new THREE.TorusGeometry(0.52, 0.045, 8, 18)),
          this.palette.basic('dist_reiwa_glow', { color: 0x4ceeff })
        );
        halo.rotation.x = Math.PI / 2;
        halo.position.set(0.45, 1.75, 0.45);
        this.distantBeaconMeshes.push(halo);
        islet.add(pylon, halo);
      }

      this.rootGroup.add(islet);
    }

    // 3. 水路周回船（内周3隻）＋南側ハーバーベイ往復船／令和空中クルーザー（外周3隻）
    const craftRadiusInner = (M + 2.45) * TILE_SIZE;
    const craftRadiusBay = (M + 6.4) * TILE_SIZE;
    const craftCount = 6;
    for (let c = 0; c < craftCount; c++) {
      const g = new THREE.Group();
      const hullColor = id === 'jomon' ? 0x7c4e29 : id === 'edo' ? 0x8b5a2b : id === 'meiji' ? 0x2b303a : 0xf4f8ff;
      const hullMat = this.palette.toon(`dist_hull_${id}`, hullColor);
      const hull = new THREE.Mesh(
        this.cachedGeo('dist_hull_geo', () => new THREE.BoxGeometry(0.74, 0.38, 1.95)),
        hullMat
      );
      g.add(hull);

      if (id === 'edo') {
        const sailMat = this.palette.toon('dist_sail_white', 0xfcfbf4);
        const sail = new THREE.Mesh(
          this.cachedGeo('dist_edo_sail', () => new THREE.BoxGeometry(1.15, 1.38, 0.06)),
          sailMat
        );
        sail.position.set(0, 0.92, 0.15);
        const aftSail = new THREE.Mesh(
          this.cachedGeo('dist_edo_sail2', () => new THREE.BoxGeometry(0.85, 0.95, 0.06)),
          this.palette.toon('dist_sail_red', 0xe05246)
        );
        aftSail.position.set(0, 0.72, -0.58);
        g.add(sail, aftSail);
      } else if (id === 'meiji') {
        const stackMat = this.palette.toon('dist_stack_red', 0xb84032);
        const stack = new THREE.Mesh(
          this.cachedGeo('dist_meiji_stack', () => new THREE.CylinderGeometry(0.12, 0.14, 0.95, 8)),
          stackMat
        );
        stack.position.set(0, 0.64, -0.1);
        const cabin = new THREE.Mesh(
          this.cachedGeo('dist_meiji_cabin', () => new THREE.BoxGeometry(0.56, 0.24, 1.05)),
          this.palette.basic('dist_cabin_glow', { color: 0xffe88c })
        );
        cabin.position.set(0, 0.28, 0.1);
        g.add(stack, cabin);
      } else if (id === 'reiwa') {
        const fin = new THREE.Mesh(
          this.cachedGeo('dist_reiwa_fin', () => new THREE.BoxGeometry(1.55, 0.09, 0.58)),
          this.palette.basic('dist_airship_cyan', { color: 0x4ceeff })
        );
        fin.position.set(0, 0.1, -0.2);
        g.add(fin);
      }

      const isOuterLane = c >= 3;
      const scale = isOuterLane ? 2.15 : 1.75;
      g.scale.setScalar(scale);
      this.rootGroup.add(g);
      const isBayShuttle = id !== 'reiwa';
      this.orbitingCrafts.push({
        group: g,
        orbitRadius: isOuterLane ? craftRadiusBay + (c - 3) * 3.6 : craftRadiusInner + c * 1.15,
        speed: isBayShuttle ? (isOuterLane ? 0.18 : 0.13) : 0.13 * (c % 2 === 0 ? 1 : -0.82),
        phase: (c / craftCount) * Math.PI * 2,
        baseY: id === 'reiwa' ? (isOuterLane ? 10.5 + (c - 3) * 1.5 : 7.2 + c * 1.0) : -0.26,
        arcCenter: isBayShuttle ? Math.PI * 0.5 : undefined,
        arcSpan: isBayShuttle ? (isOuterLane ? Math.PI * 0.24 : Math.PI * 0.34) : undefined,
      });
    }

    // 縄文・江戸の空をゆったり旋回する白い鳥の群れ（InstancedMesh 1ドローコール）
    if (id === 'jomon' || id === 'edo') {
      const birdGeo = this.cachedGeo('dist_bird', () => new THREE.BoxGeometry(0.32, 0.05, 0.14));
      const birdMat = this.palette.basic('dist_bird_white', { color: 0xffffff });
      const birdInst = new THREE.InstancedMesh(birdGeo, birdMat, BIRD_COUNT);
      birdInst.frustumCulled = false;
      this.birdFlockMesh = birdInst;
      this.rootGroup.add(birdInst);
    }
  }

  /** 全4時代の3D立体建築（門・街路灯/かがり火・アーチ橋・角櫓/ホロモニュメント） */
  private build3DStreetArchitecture(): void {
    const id = this.era.id;

    if (id === 'jomon') {
      const logMat = this.palette.toon('arch_jomon_log', 0x7b4c26);
      const ropeMat = this.palette.toon('arch_jomon_rope', 0xe6c88a);
      const stoneMat = this.palette.toon('arch_jomon_stone', this.getRockColor());
      const coalMat = this.palette.toon('arch_jomon_coal', 0x3b2a22);
      const flameMat = this.palette.basic('arch_jomon_flame', { color: 0xff8a24 });

      const pillarGeo = this.cachedGeo('jomon_gate_p', () => new THREE.CylinderGeometry(0.16, 0.22, 3.7, 8));
      const beamGeo = this.cachedGeo('jomon_gate_b', () => new THREE.CylinderGeometry(0.14, 0.14, 3.55, 8));
      beamGeo.rotateZ(Math.PI / 2);
      const beadGeo = this.cachedGeo('jomon_gate_bead', () => new THREE.DodecahedronGeometry(0.18, 0));

      // 北南街道の3D丸太アーチ門（導線を塞がない幅±1.42・梁高さ3.55）
      for (const gz of [-3.4, 4.2]) {
        const g = new THREE.Group();
        g.position.set(0, 0, gz * TILE_SIZE);
        for (const sx of [-1.42, 1.42]) {
          const post = new THREE.Mesh(pillarGeo, logMat);
          post.position.set(sx, 1.85, 0);
          post.castShadow = true;
          g.add(post);
        }
        const beam = new THREE.Mesh(beamGeo, logMat);
        beam.position.set(0, 3.55, 0);
        beam.castShadow = true;
        g.add(beam);
        for (let b = -1; b <= 1; b++) {
          const dec = new THREE.Mesh(beadGeo, ropeMat);
          dec.position.set(b * 0.62, 3.4, 0.08);
          g.add(dec);
        }
        this.rootGroup.add(g);
      }

      // 広場四隅の3Dかがり火スタンド（揺らぐ3D炎付き）
      const standPostGeo = this.cachedGeo('jomon_brazier_post', () => new THREE.CylinderGeometry(0.05, 0.07, 1.05, 6));
      const bowlGeo = this.cachedGeo('jomon_brazier_bowl', () => new THREE.CylinderGeometry(0.28, 0.16, 0.24, 8));
      const flameGeo = this.cachedGeo('jomon_brazier_flame', () => new THREE.ConeGeometry(0.18, 0.45, 7));
      const brazierSpots: readonly [number, number][] = [
        [-3.2, -2.1],
        [1.45, -2.1],
        [-3.2, 2.2],
        [3.1, 2.2],
      ];
      for (let i = 0; i < brazierSpots.length; i++) {
        const [gx, gz] = brazierSpots[i]!;
        const g = new THREE.Group();
        g.position.set(gx * TILE_SIZE, 0, gz * TILE_SIZE);
        const leg = new THREE.Mesh(standPostGeo, logMat);
        leg.position.y = 0.52;
        leg.castShadow = true;
        const bowl = new THREE.Mesh(bowlGeo, coalMat);
        bowl.position.y = 1.08;
        bowl.castShadow = true;
        const flame = new THREE.Mesh(flameGeo, flameMat);
        flame.position.y = 1.34;
        g.add(leg, bowl, flame);
        this.streetFlameMeshes.push({ mesh: flame, phase: i * 1.4, baseY: 1.34 });
        this.rootGroup.add(g);
      }

      // 南端滝上流の3D木橋（(-1, 5.45)）
      const bridge = new THREE.Group();
      bridge.position.set(-1 * TILE_SIZE, 0.05, 5.45 * TILE_SIZE);
      const plankGeo = this.cachedGeo('jomon_bridge_plank', () => new THREE.BoxGeometry(1.75, 0.14, 0.34));
      for (let p = -2; p <= 2; p++) {
        const plank = new THREE.Mesh(plankGeo, logMat);
        plank.position.set(0, 0.18 - Math.abs(p) * 0.04, p * 0.36);
        plank.castShadow = true;
        plank.receiveShadow = true;
        bridge.add(plank);
      }
      const railGeo = this.cachedGeo('jomon_bridge_rail', () => new THREE.BoxGeometry(0.09, 0.46, 0.09));
      for (const rx of [-0.82, 0.82]) {
        for (const rz of [-0.65, 0.65]) {
          const rp = new THREE.Mesh(railGeo, ropeMat);
          rp.position.set(rx, 0.36, rz);
          rp.castShadow = true;
          bridge.add(rp);
        }
      }
      this.rootGroup.add(bridge);

      // 北辺の3D立石ストーンサークル風モニュメント（北街道 x=0 を空けて左右から見守る配置）
      const monoGeo = this.cachedGeo('jomon_monolith', () => new THREE.CylinderGeometry(0.24, 0.45, 2.8, 6));
      const monoXs: readonly number[] = [-2.85, -1.55, 1.55, 2.85];
      for (let m = 0; m < monoXs.length; m++) {
        const monolith = new THREE.Mesh(monoGeo, stoneMat);
        const isInner = m === 1 || m === 2;
        monolith.scale.set(isInner ? 1.18 : 0.96, isInner ? 1.16 : 0.95, isInner ? 1.18 : 0.96);
        monolith.position.set(monoXs[m]! * TILE_SIZE, isInner ? 1.55 : 1.3, -5.65 * TILE_SIZE);
        monolith.rotation.set((m - 1.5) * 0.05, m * 0.8, (1.5 - m) * 0.05);
        monolith.castShadow = true;
        this.rootGroup.add(monolith);
      }
    } else if (id === 'edo') {
      const vermilionMat = this.palette.toon('arch_edo_vermilion', 0xd6342c);
      const darkWoodMat = this.palette.toon('arch_edo_dark', 0x3b261c);
      const plasterMat = this.palette.toon('arch_edo_wall', 0xf6f3ea);
      const roofMat = this.palette.toon('arch_edo_roof', 0x303946);
      const stoneMat = this.palette.toon('arch_edo_stone', 0x9aa4ae);
      const glowMat = this.palette.basic('arch_edo_glow', { color: 0xffd670 });
      const goldMat = this.palette.toon('arch_edo_gold', 0xffcc33);

      // 3D大鳥居（北中央通り・高さ4.3m）＆冠木門（南中央通り・高さ3.8m）
      const colGeo = this.cachedGeo('edo_torii_col', () => new THREE.CylinderGeometry(0.16, 0.22, 4.3, 10));
      const gateColGeo = this.cachedGeo('edo_gate_col', () => new THREE.CylinderGeometry(0.15, 0.2, 3.8, 10));
      const kasagiGeo = this.cachedGeo('edo_torii_kasagi', () => new THREE.BoxGeometry(4.6, 0.28, 0.42));
      const nukiGeo = this.cachedGeo('edo_torii_nuki', () => new THREE.BoxGeometry(3.85, 0.18, 0.26));
      const plaqueGeo = this.cachedGeo('edo_torii_plaque', () => new THREE.BoxGeometry(0.36, 0.5, 0.2));

      const torii = new THREE.Group();
      torii.position.set(0.5 * TILE_SIZE, 0, -3.6 * TILE_SIZE);
      for (const sx of [-1.45, 1.45]) {
        const col = new THREE.Mesh(colGeo, vermilionMat);
        col.position.set(sx, 2.15, 0);
        col.castShadow = true;
        torii.add(col);
      }
      const kasagi = new THREE.Mesh(kasagiGeo, darkWoodMat);
      kasagi.position.set(0, 4.35, 0);
      kasagi.castShadow = true;
      const under = new THREE.Mesh(nukiGeo, vermilionMat);
      under.position.set(0, 4.12, 0);
      const nuki = new THREE.Mesh(nukiGeo, vermilionMat);
      nuki.position.set(0, 3.38, 0);
      const plaque = new THREE.Mesh(plaqueGeo, darkWoodMat);
      plaque.position.set(0, 3.74, 0.08);
      torii.add(kasagi, under, nuki, plaque);
      this.rootGroup.add(torii);

      const gate = new THREE.Group();
      gate.position.set(0.5 * TILE_SIZE, 0, 4.6 * TILE_SIZE);
      for (const sx of [-1.42, 1.42]) {
        const post = new THREE.Mesh(gateColGeo, darkWoodMat);
        post.position.set(sx, 1.9, 0);
        post.castShadow = true;
        gate.add(post);
      }
      const lintel = new THREE.Mesh(kasagiGeo, roofMat);
      lintel.position.set(0, 3.82, 0);
      lintel.castShadow = true;
      const ridge = new THREE.Mesh(nukiGeo, darkWoodMat);
      ridge.position.set(0, 4.04, 0);
      gate.add(lintel, ridge);
      this.rootGroup.add(gate);

      // 3D石灯籠（大通り脇 6基）
      const lBaseGeo = this.cachedGeo('edo_lantern_base', () => new THREE.BoxGeometry(0.46, 0.24, 0.46));
      const lShaftGeo = this.cachedGeo('edo_lantern_shaft', () => new THREE.CylinderGeometry(0.11, 0.14, 0.72, 8));
      const lCoreGeo = this.cachedGeo('edo_lantern_core', () => new THREE.BoxGeometry(0.28, 0.26, 0.28));
      const lRoofGeo = this.cachedGeo('edo_lantern_roof', () => new THREE.ConeGeometry(0.42, 0.28, 4));
      for (const gx of [-1.25, 2.25]) {
        for (const gz of [-2.4, 1.4, 4.6]) {
          const l = new THREE.Group();
          l.position.set(gx * TILE_SIZE, 0, gz * TILE_SIZE);
          const b = new THREE.Mesh(lBaseGeo, stoneMat);
          b.position.y = 0.12;
          const s = new THREE.Mesh(lShaftGeo, stoneMat);
          s.position.y = 0.6;
          s.castShadow = true;
          const c = new THREE.Mesh(lCoreGeo, glowMat);
          c.position.y = 1.08;
          const r = new THREE.Mesh(lRoofGeo, stoneMat);
          r.rotation.y = Math.PI / 4;
          r.position.y = 1.34;
          r.castShadow = true;
          l.add(b, s, c, r);
          this.rootGroup.add(l);
        }
      }

      // 南端城下堀の3D朱塗り太鼓橋
      const bridge = new THREE.Group();
      bridge.position.set(-0.5 * TILE_SIZE, 0.08, 6.5 * TILE_SIZE);
      const deckGeo = this.cachedGeo('edo_bridge_deck', () => new THREE.BoxGeometry(2.2, 0.16, 0.38));
      for (let p = -2; p <= 2; p++) {
        const step = new THREE.Mesh(deckGeo, darkWoodMat);
        step.position.set(0, 0.26 - Math.abs(p) * 0.07, p * 0.36);
        step.castShadow = true;
        bridge.add(step);
      }
      const giboshiGeo = this.cachedGeo('edo_giboshi', () => new THREE.SphereGeometry(0.1, 8, 8));
      const bPostGeo = this.cachedGeo('edo_bpost', () => new THREE.BoxGeometry(0.12, 0.65, 0.12));
      for (const rx of [-1.05, 1.05]) {
        for (const rz of [-0.7, 0.7]) {
          const bp = new THREE.Mesh(bPostGeo, vermilionMat);
          bp.position.set(rx, 0.45, rz);
          bp.castShadow = true;
          const gb = new THREE.Mesh(giboshiGeo, goldMat);
          gb.position.set(rx, 0.82, rz);
          bridge.add(bp, gb);
        }
      }
      this.rootGroup.add(bridge);

      // 島北西・北東外周の3D二層白壁角櫓（高さ約4.8m・2基）
      const yaguraBaseGeo = this.cachedGeo('edo_yagura_b', () => new THREE.BoxGeometry(2.1, 1.25, 2.1));
      const yaguraBody1Geo = this.cachedGeo('edo_yagura_w1', () => new THREE.BoxGeometry(1.65, 1.2, 1.65));
      const yaguraRoof1Geo = this.cachedGeo('edo_yagura_r1', () => new THREE.ConeGeometry(1.62, 0.65, 4));
      const yaguraBody2Geo = this.cachedGeo('edo_yagura_w2', () => new THREE.BoxGeometry(1.18, 0.95, 1.18));
      const yaguraRoof2Geo = this.cachedGeo('edo_yagura_r2', () => new THREE.ConeGeometry(1.25, 0.85, 4));
      const yaguraFinialGeo = this.cachedGeo('edo_yagura_fin', () => new THREE.ConeGeometry(0.14, 0.42, 6));
      for (const sx of [-6.3, 6.3]) {
        const yag = new THREE.Group();
        yag.position.set(sx * TILE_SIZE, 0, -6.3 * TILE_SIZE);
        const yb = new THREE.Mesh(yaguraBaseGeo, stoneMat);
        yb.position.y = 0.62;
        yb.castShadow = true;
        const yw1 = new THREE.Mesh(yaguraBody1Geo, plasterMat);
        yw1.position.y = 1.84;
        yw1.castShadow = true;
        const yr1 = new THREE.Mesh(yaguraRoof1Geo, roofMat);
        yr1.rotation.y = Math.PI / 4;
        yr1.position.y = 2.65;
        yr1.castShadow = true;
        const yw2 = new THREE.Mesh(yaguraBody2Geo, plasterMat);
        yw2.position.y = 3.25;
        yw2.castShadow = true;
        const yr2 = new THREE.Mesh(yaguraRoof2Geo, roofMat);
        yr2.rotation.y = Math.PI / 4;
        yr2.position.y = 4.1;
        yr2.castShadow = true;
        const fin = new THREE.Mesh(yaguraFinialGeo, goldMat);
        fin.position.y = 4.65;
        yag.add(yb, yw1, yr1, yw2, yr2, fin);
        this.rootGroup.add(yag);
      }
    } else if (id === 'meiji') {
      const brickMat = this.palette.toon('arch_meiji_brick', 0xb85040);
      const stoneTrimMat = this.palette.toon('arch_meiji_trim', 0xf2ebe0);
      const ironMat = this.palette.toon('arch_meiji_iron', 0x262e3a);
      const lampMat = this.palette.basic('arch_meiji_lamp', { color: 0xffe992 });

      // 3D赤レンガ凱旋アーチ門（高さ3.8m・2基）
      const pierGeo = this.cachedGeo('meiji_arch_pier', () => new THREE.BoxGeometry(0.54, 3.8, 0.64));
      const crownGeo = this.cachedGeo('meiji_arch_crown', () => new THREE.BoxGeometry(4.1, 0.56, 0.68));
      const keystoneGeo = this.cachedGeo('meiji_arch_key', () => new THREE.BoxGeometry(0.62, 0.72, 0.74));
      for (const gz of [-3.8, 5.2]) {
        const arch = new THREE.Group();
        arch.position.set(0.5 * TILE_SIZE, 0, gz * TILE_SIZE);
        for (const sx of [-1.5, 1.5]) {
          const p = new THREE.Mesh(pierGeo, brickMat);
          p.position.set(sx, 1.9, 0);
          p.castShadow = true;
          arch.add(p);
        }
        const crown = new THREE.Mesh(crownGeo, brickMat);
        crown.position.set(0, 3.85, 0);
        crown.castShadow = true;
        const cap = new THREE.Mesh(keystoneGeo, stoneTrimMat);
        cap.position.set(0, 3.88, 0);
        arch.add(crown, cap);
        this.rootGroup.add(arch);
      }

      // 3D鉄製ガス街灯（大通り沿い 6基）
      const lBaseGeo = this.cachedGeo('meiji_lamp_base', () => new THREE.CylinderGeometry(0.14, 0.2, 0.36, 8));
      const lPoleGeo = this.cachedGeo('meiji_lamp_pole', () => new THREE.CylinderGeometry(0.055, 0.08, 1.9, 8));
      const lOrbGeo = this.cachedGeo('meiji_lamp_orb', () => new THREE.SphereGeometry(0.22, 10, 8));
      for (const gx of [-1.25, 2.25]) {
        for (const gz of [-2.4, 1.4, 5.2]) {
          const g = new THREE.Group();
          g.position.set(gx * TILE_SIZE, 0, gz * TILE_SIZE);
          const lb = new THREE.Mesh(lBaseGeo, ironMat);
          lb.position.y = 0.18;
          const lp = new THREE.Mesh(lPoleGeo, ironMat);
          lp.position.y = 1.2;
          lp.castShadow = true;
          const lo = new THREE.Mesh(lOrbGeo, lampMat);
          lo.position.y = 2.24;
          g.add(lb, lp, lo);
          this.rootGroup.add(g);
        }
      }

      // 南端運河の3D鉄骨トラス運河橋
      const bridge = new THREE.Group();
      bridge.position.set(-0.5 * TILE_SIZE, 0.08, 7.5 * TILE_SIZE);
      const deck = new THREE.Mesh(
        this.cachedGeo('meiji_bridge_deck', () => new THREE.BoxGeometry(2.4, 0.16, 1.85)),
        stoneTrimMat
      );
      deck.position.y = 0.14;
      deck.castShadow = true;
      bridge.add(deck);
      const trussBeamGeo = this.cachedGeo('meiji_truss_top', () => new THREE.BoxGeometry(0.1, 0.12, 1.75));
      const trussPostGeo = this.cachedGeo('meiji_truss_post', () => new THREE.BoxGeometry(0.1, 0.86, 0.1));
      for (const sx of [-1.1, 1.1]) {
        const top = new THREE.Mesh(trussBeamGeo, ironMat);
        top.position.set(sx, 0.96, 0);
        top.castShadow = true;
        bridge.add(top);
        for (const sz of [-0.75, 0, 0.75]) {
          const post = new THREE.Mesh(trussPostGeo, ironMat);
          post.position.set(sx, 0.56, sz);
          post.castShadow = true;
          bridge.add(post);
        }
      }
      this.rootGroup.add(bridge);

      // 島外周の3D赤レンガ煙突タワー（高さ6.2m・鉄帯付き2基）
      const stackGeo = this.cachedGeo('meiji_chimney_body', () => new THREE.CylinderGeometry(0.42, 0.72, 6.2, 12));
      const rimGeo = this.cachedGeo('meiji_chimney_rim', () => new THREE.CylinderGeometry(0.52, 0.48, 0.34, 12));
      const bandGeo = this.cachedGeo('meiji_chimney_band', () => new THREE.CylinderGeometry(0.58, 0.6, 0.16, 12));
      for (const sx of [-7.3, 7.3]) {
        const ch = new THREE.Group();
        ch.position.set(sx * TILE_SIZE, 0, -7.3 * TILE_SIZE);
        const body = new THREE.Mesh(stackGeo, brickMat);
        body.position.y = 3.1;
        body.castShadow = true;
        const band = new THREE.Mesh(bandGeo, ironMat);
        band.position.y = 3.6;
        const rim = new THREE.Mesh(rimGeo, ironMat);
        rim.position.y = 6.25;
        ch.add(body, band, rim);
        this.rootGroup.add(ch);
      }
    } else {
      const whiteMat = this.palette.toon('arch_reiwa_white', 0xf2f8ff);
      const darkAlloyMat = this.palette.toon('arch_reiwa_alloy', 0x263850);
      const cyanGlowMat = this.palette.basic('arch_reiwa_cyan', { color: 0x42ecff });
      const bridgeGlassMat = this.palette.basic('arch_reiwa_glass', {
        color: 0x5aeaff,
        transparent: true,
        opacity: 0.72,
      });

      // 3Dサイバー光アーチゲート（高さ4.1m・中央スマート大通り 2基）
      const colGeo = this.cachedGeo('reiwa_gate_col', () => new THREE.BoxGeometry(0.4, 4.1, 0.4));
      const topGeo = this.cachedGeo('reiwa_gate_top', () => new THREE.BoxGeometry(4.1, 0.32, 0.48));
      const ringGeo = this.cachedGeo('reiwa_gate_ring', () => new THREE.TorusGeometry(0.55, 0.065, 8, 20));
      for (const gz of [-3.8, 5.6]) {
        const gate = new THREE.Group();
        gate.position.set(0.5 * TILE_SIZE, 0, gz * TILE_SIZE);
        for (const sx of [-1.52, 1.52]) {
          const p = new THREE.Mesh(colGeo, whiteMat);
          p.position.set(sx, 2.05, 0);
          p.castShadow = true;
          const strip = new THREE.Mesh(colGeo, cyanGlowMat);
          strip.scale.set(0.35, 0.85, 1.06);
          strip.position.set(sx, 2.05, 0);
          gate.add(p, strip);
        }
        const top = new THREE.Mesh(topGeo, darkAlloyMat);
        top.position.set(0, 4.12, 0);
        top.castShadow = true;
        const neon = new THREE.Mesh(topGeo, cyanGlowMat);
        neon.scale.set(0.92, 0.32, 1.06);
        neon.position.set(0, 4.02, 0);
        const holo = new THREE.Mesh(ringGeo, cyanGlowMat);
        holo.position.set(0, 4.65, 0);
        this.ctx.spinners.push({ obj: holo, axis: 'y', speed: 1.4 });
        gate.add(top, neon, holo);
        this.rootGroup.add(gate);
      }

      // 3Dネオンエネルギー街灯パイロン（6基）
      const pyGeo = this.cachedGeo('reiwa_pylon_col', () => new THREE.CylinderGeometry(0.08, 0.14, 1.8, 8));
      const cryGeo = this.cachedGeo('reiwa_pylon_cry', () => new THREE.OctahedronGeometry(0.2, 0));
      for (const gx of [-1.25, 2.25]) {
        for (const gz of [-2.4, 1.5, 5.6]) {
          const p = new THREE.Group();
          p.position.set(gx * TILE_SIZE, 0, gz * TILE_SIZE);
          const col = new THREE.Mesh(pyGeo, whiteMat);
          col.position.y = 0.9;
          col.castShadow = true;
          const cry = new THREE.Mesh(cryGeo, cyanGlowMat);
          cry.position.y = 2.08;
          this.ctx.spinners.push({ obj: cry, axis: 'y', speed: 1.8 });
          p.add(col, cry);
          this.rootGroup.add(p);
        }
      }

      // 南端LED運河の3D光るガラス・スカイブリッジ
      const sBridge = new THREE.Group();
      sBridge.position.set(-0.5 * TILE_SIZE, 0.1, 8.4 * TILE_SIZE);
      const sDeck = new THREE.Mesh(
        this.cachedGeo('reiwa_bridge_deck', () => new THREE.BoxGeometry(2.5, 0.14, 1.85)),
        whiteMat
      );
      sDeck.position.y = 0.15;
      sDeck.castShadow = true;
      const archGeo = this.cachedGeo('reiwa_bridge_arch', () => new THREE.TorusGeometry(0.95, 0.06, 8, 20, Math.PI));
      for (const sx of [-1.18, 1.18]) {
        const arc = new THREE.Mesh(archGeo, bridgeGlassMat);
        arc.rotation.y = Math.PI / 2;
        arc.position.set(sx, 0.2, 0);
        sBridge.add(arc);
      }
      sBridge.add(sDeck);
      this.rootGroup.add(sBridge);

      // 3D浮遊クリスタル・ホログラム・モニュメント（高さ5.5m級・2基）
      const basePillarGeo = this.cachedGeo('reiwa_holo_base', () => new THREE.CylinderGeometry(0.55, 0.85, 2.6, 8));
      const holoGeo = this.cachedGeo('reiwa_holo_oct', () => new THREE.OctahedronGeometry(0.95, 0));
      const haloGeo = this.cachedGeo('reiwa_holo_halo', () => new THREE.TorusGeometry(1.35, 0.06, 8, 24));
      for (const sx of [-8.2, 8.2]) {
        const hm = new THREE.Group();
        hm.position.set(sx * TILE_SIZE, 0, -8.2 * TILE_SIZE);
        const base = new THREE.Mesh(basePillarGeo, darkAlloyMat);
        base.position.y = 1.3;
        base.castShadow = true;
        const oct = new THREE.Mesh(holoGeo, cyanGlowMat);
        oct.position.y = 4.2;
        const ringA = new THREE.Mesh(haloGeo, whiteMat);
        ringA.position.y = 4.2;
        ringA.rotation.x = Math.PI / 3;
        const ringB = new THREE.Mesh(haloGeo, cyanGlowMat);
        ringB.position.y = 4.2;
        ringB.rotation.z = Math.PI / 3;
        this.ctx.spinners.push(
          { obj: oct, axis: 'y', speed: 1.2 },
          { obj: ringA, axis: 'z', speed: -1.5 },
          { obj: ringB, axis: 'x', speed: 1.3 }
        );
        hm.add(base, oct, ringA, ringB);
        this.rootGroup.add(hm);
      }
    }
  }

  /**
   * 時代別の巨大シンボル・メガモニュメント（高さ 9m〜17m 級）
   * - 北西外周の岩盤バスティオン上に構築し、全拡張パッドや鉄道軌道と絶対に干渉しない
   */
  private buildEraMegaMonuments(): void {
    const id = this.era.id;
    const M = this.era.mapHalfExtentTiles;
    const rockMat = this.palette.toon('mega_rock', this.getRockColor());
    const soilMat = this.palette.toon('mega_soil', this.era.cliffSoilColor);

    if (id === 'jomon') {
      const bx = -(M + 5.8) * TILE_SIZE;
      const bz = -(M + 2.2) * TILE_SIZE;
      const g = new THREE.Group();
      g.position.set(bx, 0, bz);

      const logMat = this.palette.toon('mega_jomon_log', 0x764722);
      const thatchMat = this.palette.toon('mega_jomon_thatch', 0xc89d58);
      const grassMat = this.palette.toon('mega_jomon_grass', 0x62be44);
      const flameMat = this.palette.basic('mega_jomon_flame', { color: 0xff8a24 });

      // 多層段丘の岩盤と土台
      const cliff = new THREE.Mesh(
        this.cachedGeo('mega_jomon_cliff', () => new THREE.BoxGeometry(7.2, 3.2, 7.2)),
        rockMat
      );
      cliff.position.y = -0.8;
      cliff.castShadow = true;
      const mound = new THREE.Mesh(
        this.cachedGeo('mega_jomon_mound', () => new THREE.BoxGeometry(6.4, 2.2, 6.4)),
        grassMat
      );
      mound.position.y = 0.8;
      mound.receiveShadow = true;
      g.add(cliff, mound);

      // 三内丸山・巨大六本柱木造櫓（高さ約10m）
      const pillarGeo = this.cachedGeo('mega_jomon_p', () => new THREE.CylinderGeometry(0.24, 0.34, 7.4, 8));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const p = new THREE.Mesh(pillarGeo, logMat);
        p.position.set(Math.cos(a) * 1.9, 5.2, Math.sin(a) * 1.9);
        p.rotation.z = Math.cos(a) * 0.08;
        p.rotation.x = -Math.sin(a) * 0.08;
        p.castShadow = true;
        g.add(p);
      }
      for (const [py, size] of [
        [3.2, 4.0],
        [5.2, 3.3],
        [7.0, 2.7],
      ] as readonly [number, number][]) {
        const deck = new THREE.Mesh(
          this.cachedGeo(`mega_jomon_deck_${size}`, () => new THREE.BoxGeometry(size, 0.28, size)),
          logMat
        );
        deck.position.y = py;
        deck.castShadow = true;
        g.add(deck);
      }
      const roof = new THREE.Mesh(
        this.cachedGeo('mega_jomon_roof', () => new THREE.ConeGeometry(3.4, 2.8, 4)),
        thatchMat
      );
      roof.rotation.y = Math.PI / 4;
      roof.position.y = 9.4;
      roof.castShadow = true;
      g.add(roof);

      const flameGeo = this.cachedGeo('mega_jomon_fl', () => new THREE.ConeGeometry(0.24, 0.65, 7));
      for (const sx of [-1.45, 1.45]) {
        const fl = new THREE.Mesh(flameGeo, flameMat);
        fl.position.set(sx, 5.65, 1.45);
        g.add(fl);
        this.streetFlameMeshes.push({ mesh: fl, phase: sx, baseY: 5.65 });
      }

      // 傍らにそびえる高さ10.5mの巨大縄文杉
      const cedar = new THREE.Group();
      cedar.position.set(-4.2, 0.5, 3.6);
      const cTrunk = new THREE.Mesh(
        this.cachedGeo('mega_cedar_tr', () => new THREE.CylinderGeometry(0.65, 0.95, 5.5, 9)),
        logMat
      );
      cTrunk.position.y = 2.75;
      cTrunk.castShadow = true;
      cedar.add(cTrunk);
      const foliageMat = this.palette.toon('mega_cedar_leaf', 0x3b8a3e);
      for (const [cy, cr, ch] of [
        [5.2, 2.7, 2.6],
        [6.9, 2.2, 2.4],
        [8.4, 1.65, 2.1],
        [9.7, 1.05, 1.8],
      ] as readonly [number, number, number][]) {
        const tier = new THREE.Mesh(
          this.cachedGeo(`mega_cedar_t_${cr}`, () => new THREE.ConeGeometry(cr, ch, 8)),
          foliageMat
        );
        tier.position.y = cy;
        tier.castShadow = true;
        cedar.add(tier);
      }
      g.add(cedar);
      this.rootGroup.add(g);

      // 北東側にも高台岩山とミニ滝シンボルを配置（フロンティア渓谷の右丘陵へ配置）
      const neRidge = new THREE.Group();
      neRidge.position.set((M + 5.2) * TILE_SIZE, 0, -(M + 2.2) * TILE_SIZE);
      const neCliff = new THREE.Mesh(
        this.cachedGeo('mega_ne_cliff', () => new THREE.CylinderGeometry(2.2, 3.4, 4.6, 7)),
        rockMat
      );
      neCliff.position.y = 1.2;
      neCliff.castShadow = true;
      const neStream = new THREE.Mesh(
        this.cachedGeo('mega_ne_stream', () => new THREE.BoxGeometry(0.9, 3.8, 0.25)),
        this.palette.basic('mega_ne_water', { color: 0x7ae8ff, transparent: true, opacity: 0.85 })
      );
      neStream.position.set(0, 1.1, 2.35);
      neRidge.add(neCliff, neStream);
      this.rootGroup.add(neRidge);
    } else if (id === 'edo') {
      const bx = -(M + 5.8) * TILE_SIZE;
      const bz = -(M + 2.2) * TILE_SIZE;
      const g = new THREE.Group();
      g.position.set(bx, 0, bz);

      const ishigakiMat = this.palette.toon('mega_edo_ishigaki', 0x828991);
      const plasterMat = this.palette.toon('mega_edo_plaster', 0xfaf7ef);
      const darkWoodMat = this.palette.toon('mega_edo_wood', 0x35241c);
      const roofMat = this.palette.toon('mega_edo_roof', 0x2b3644);
      const goldMat = this.palette.toon('mega_edo_gold', 0xffd23f, 0xffaa00, 0.3);
      const bannerMat = this.palette.toon('mega_edo_banner', 0xd6322c);

      //  sweeping sloped stone 石垣 bastion
      const ishigaki = new THREE.Mesh(
        this.cachedGeo('mega_edo_base', () => new THREE.CylinderGeometry(3.6, 5.4, 3.4, 4)),
        ishigakiMat
      );
      ishigaki.rotation.y = Math.PI / 4;
      ishigaki.position.y = 0.9;
      ishigaki.castShadow = true;
      ishigaki.receiveShadow = true;
      g.add(ishigaki);

      // 五層白亜の大天守閣（高さ約13.5m）
      const tiers: readonly [number, number, number, number][] = [
        [3.3, 4.3, 1.75, 5.3],
        [5.2, 3.5, 1.55, 4.4],
        [6.9, 2.75, 1.4, 3.6],
        [8.4, 2.1, 1.25, 2.8],
        [9.8, 1.55, 1.25, 2.25],
      ];
      for (let i = 0; i < tiers.length; i++) {
        const [ty, bw, bh, rw] = tiers[i]!;
        const body = new THREE.Mesh(
          this.cachedGeo(`mega_edo_b_${i}`, () => new THREE.BoxGeometry(bw, bh, bw)),
          plasterMat
        );
        body.position.y = ty;
        body.castShadow = true;
        const trim = new THREE.Mesh(
          this.cachedGeo(`mega_edo_tr_${i}`, () => new THREE.BoxGeometry(bw + 0.14, 0.18, bw + 0.14)),
          darkWoodMat
        );
        trim.position.y = ty + bh * 0.35;
        const eave = new THREE.Mesh(
          this.cachedGeo(`mega_edo_rf_${i}`, () => new THREE.ConeGeometry(rw * 0.78, 0.72, 4)),
          roofMat
        );
        eave.rotation.y = Math.PI / 4;
        eave.position.y = ty + bh * 0.56;
        eave.castShadow = true;
        g.add(body, trim, eave);
      }

      const topRoof = new THREE.Mesh(
        this.cachedGeo('mega_edo_top_rf', () => new THREE.ConeGeometry(1.75, 1.85, 4)),
        roofMat
      );
      topRoof.rotation.y = Math.PI / 4;
      topRoof.position.y = 11.7;
      topRoof.castShadow = true;
      const ridge = new THREE.Mesh(
        this.cachedGeo('mega_edo_ridge', () => new THREE.BoxGeometry(1.3, 0.28, 0.32)),
        roofMat
      );
      ridge.position.y = 12.65;
      g.add(topRoof, ridge);

      // 輝く金の鯱鉾（2基）
      const shachiGeo = this.cachedGeo('mega_edo_shachi', () => new THREE.ConeGeometry(0.2, 0.65, 6));
      for (const sx of [-0.52, 0.52]) {
        const sh = new THREE.Mesh(shachiGeo, goldMat);
        sh.position.set(sx, 13.05, 0);
        sh.rotation.z = sx < 0 ? 0.18 : -0.18;
        g.add(sh);
      }

      // 幟旗（のぼり）2本
      const poleGeo = this.cachedGeo('mega_edo_pole', () => new THREE.CylinderGeometry(0.06, 0.08, 3.2, 6));
      const flagGeo = this.cachedGeo('mega_edo_flag', () => new THREE.BoxGeometry(0.08, 1.5, 0.52));
      for (const [fx, fz] of [
        [-2.75, 2.75],
        [2.75, -2.75],
      ] as readonly [number, number][]) {
        const pole = new THREE.Mesh(poleGeo, darkWoodMat);
        pole.position.set(fx, 4.1, fz);
        const flag = new THREE.Mesh(flagGeo, bannerMat);
        flag.position.set(fx, 4.85, fz + 0.28);
        g.add(pole, flag);
      }
      this.rootGroup.add(g);
    } else if (id === 'meiji') {
      const bx = -(M + 5.8) * TILE_SIZE;
      const bz = -(M + 2.2) * TILE_SIZE;
      const g = new THREE.Group();
      g.position.set(bx, 0, bz);

      const brickMat = this.palette.toon('mega_meiji_brick', 0xb84e3e);
      const trimMat = this.palette.toon('mega_meiji_trim', 0xf4ede0);
      const copperMat = this.palette.toon('mega_meiji_copper', 0x3b8f82);
      const ironMat = this.palette.toon('mega_meiji_iron', 0x262e3a);
      const clockGlowMat = this.palette.basic('mega_meiji_clock', { color: 0xfff2a8 });

      // 広大な花崗岩＆赤レンガ基壇
      const terrace = new THREE.Mesh(
        this.cachedGeo('mega_meiji_terr', () => new THREE.BoxGeometry(7.6, 2.0, 6.2)),
        trimMat
      );
      terrace.position.y = 0.2;
      terrace.receiveShadow = true;
      terrace.castShadow = true;
      g.add(terrace);

      // 赤レンガ本館＋白石帯
      const hall = new THREE.Mesh(
        this.cachedGeo('mega_meiji_hall', () => new THREE.BoxGeometry(6.6, 3.8, 4.2)),
        brickMat
      );
      hall.position.y = 3.1;
      hall.castShadow = true;
      const belt = new THREE.Mesh(
        this.cachedGeo('mega_meiji_belt', () => new THREE.BoxGeometry(6.8, 0.34, 4.4)),
        trimMat
      );
      belt.position.y = 4.2;
      g.add(hall, belt);

      // 左右の銅板葺き八角ドーム
      const cupolaBaseGeo = this.cachedGeo('mega_meiji_cup_b', () => new THREE.CylinderGeometry(1.15, 1.25, 1.4, 8));
      const domeGeo = this.cachedGeo('mega_meiji_dome', () => new THREE.SphereGeometry(1.22, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55));
      for (const sx of [-2.25, 2.25]) {
        const cb = new THREE.Mesh(cupolaBaseGeo, brickMat);
        cb.position.set(sx, 5.7, 0);
        cb.castShadow = true;
        const dm = new THREE.Mesh(domeGeo, copperMat);
        dm.position.set(sx, 6.35, 0);
        dm.castShadow = true;
        g.add(cb, dm);
      }

      // 中央大時計塔（高さ約13.8m）
      const tower = new THREE.Mesh(
        this.cachedGeo('mega_meiji_tower', () => new THREE.BoxGeometry(2.3, 6.2, 2.3)),
        brickMat
      );
      tower.position.y = 7.9;
      tower.castShadow = true;
      const towerRoof = new THREE.Mesh(
        this.cachedGeo('mega_meiji_trf', () => new THREE.ConeGeometry(1.85, 2.5, 4)),
        copperMat
      );
      towerRoof.rotation.y = Math.PI / 4;
      towerRoof.position.y = 12.2;
      towerRoof.castShadow = true;
      const spire = new THREE.Mesh(
        this.cachedGeo('mega_meiji_spire', () => new THREE.CylinderGeometry(0.06, 0.14, 1.6, 6)),
        ironMat
      );
      spire.position.y = 13.8;
      g.add(tower, towerRoof, spire);

      // 4面の発光大時計
      const clockGeo = this.cachedGeo('mega_meiji_clk', () => new THREE.CylinderGeometry(0.62, 0.62, 0.14, 16));
      for (const [cx, cz, rx, rz] of [
        [0, 1.18, Math.PI / 2, 0],
        [0, -1.18, Math.PI / 2, 0],
        [1.18, 0, 0, Math.PI / 2],
        [-1.18, 0, 0, Math.PI / 2],
      ] as readonly [number, number, number, number][]) {
        const clk = new THREE.Mesh(clockGeo, clockGlowMat);
        clk.position.set(cx, 9.5, cz);
        clk.rotation.set(rx, 0, rz);
        g.add(clk);
      }
      this.rootGroup.add(g);

      // 北東産業バスティオンに巨大な双子10m赤レンガ煙突（フロンティア渓谷右丘陵へ配置）
      const neInd = new THREE.Group();
      neInd.position.set((M + 5.2) * TILE_SIZE, 0, -(M + 2.2) * TILE_SIZE);
      const indBase = new THREE.Mesh(
        this.cachedGeo('mega_meiji_ind_b', () => new THREE.BoxGeometry(5.2, 1.8, 4.4)),
        soilMat
      );
      indBase.position.y = 0.1;
      neInd.add(indBase);
      const bigStackGeo = this.cachedGeo('mega_meiji_big_st', () => new THREE.CylinderGeometry(0.55, 0.95, 9.8, 12));
      for (const sx of [-1.2, 1.2]) {
        const st = new THREE.Mesh(bigStackGeo, brickMat);
        st.position.set(sx, 5.4, 0);
        st.castShadow = true;
        neInd.add(st);
      }
      this.rootGroup.add(neInd);
    } else {
      // 令和：新幹線高架の北側・西丘陵（x = -(M + 5.8) * TILE_SIZE）にそびえる 17m ネオ・スカイツリー＆超高層ツインタワー
      const bx = -(M + 5.8) * TILE_SIZE;
      const bz = -(M + 3.4) * TILE_SIZE;
      const g = new THREE.Group();
      g.position.set(bx, 0, bz);

      const whiteMat = this.palette.toon('mega_reiwa_white', 0xf3f9ff);
      const alloyMat = this.palette.toon('mega_reiwa_alloy', 0x263954);
      const glassMat = this.palette.toon('mega_reiwa_glass', 0x7ad4f8, 0x2898d8, 0.25);
      const cyanGlow = this.palette.basic('mega_reiwa_cyan', { color: 0x42f0ff });
      const magentaGlow = this.palette.basic('mega_reiwa_mag', { color: 0xff62e0 });

      const plaza = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_plaza', () => new THREE.BoxGeometry(7.8, 2.0, 7.8)),
        whiteMat
      );
      plaza.position.y = 0.2;
      plaza.receiveShadow = true;
      const plazaGlow = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_plaza_g', () => new THREE.BoxGeometry(8.0, 0.18, 8.0)),
        cyanGlow
      );
      plazaGlow.position.y = 1.15;
      g.add(plaza, plazaGlow);

      // 超高層ネオ・スカイツリー本体（14.5m＋アンテナ17.2m）
      const spireBody = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_spire', () => new THREE.CylinderGeometry(0.45, 2.1, 14.5, 6)),
        whiteMat
      );
      spireBody.position.y = 8.4;
      spireBody.castShadow = true;
      const deck1 = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_d1', () => new THREE.CylinderGeometry(2.15, 2.4, 0.85, 12)),
        glassMat
      );
      deck1.position.y = 7.5;
      const deck2 = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_d2', () => new THREE.CylinderGeometry(1.45, 1.65, 0.72, 12)),
        cyanGlow
      );
      deck2.position.y = 11.2;
      const antenna = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_ant', () => new THREE.CylinderGeometry(0.08, 0.24, 3.2, 8)),
        alloyMat
      );
      antenna.position.y = 16.0;
      const beacon = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_bcn', () => new THREE.SphereGeometry(0.32, 10, 10)),
        magentaGlow
      );
      beacon.position.y = 17.5;
      g.add(spireBody, deck1, deck2, antenna, beacon);

      // 逆回転する2重ホログラム・オービタルリング
      const ringA = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_ring_a', () => new THREE.TorusGeometry(3.1, 0.1, 8, 28)),
        cyanGlow
      );
      ringA.position.y = 9.4;
      ringA.rotation.x = Math.PI / 2.2;
      const ringB = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_ring_b', () => new THREE.TorusGeometry(2.3, 0.08, 8, 24)),
        magentaGlow
      );
      ringB.position.y = 12.6;
      ringB.rotation.x = -Math.PI / 2.4;
      this.ctx.spinners.push({ obj: ringA, axis: 'z', speed: 0.9 }, { obj: ringB, axis: 'z', speed: -1.3 });
      g.add(ringA, ringB);

      // 隣接する超高層ツインタワー（11.5m & 9.5m）
      const tower1 = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_tw1', () => new THREE.BoxGeometry(2.4, 10.6, 2.4)),
        glassMat
      );
      tower1.position.set(-4.6, 6.2, 1.4);
      tower1.castShadow = true;
      const tower2 = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_tw2', () => new THREE.BoxGeometry(2.1, 8.6, 2.1)),
        alloyMat
      );
      tower2.position.set(4.5, 5.2, -1.2);
      tower2.castShadow = true;
      const strip1 = new THREE.Mesh(
        this.cachedGeo('mega_reiwa_st1', () => new THREE.BoxGeometry(2.48, 0.25, 2.48)),
        cyanGlow
      );
      strip1.position.set(-4.6, 10.8, 1.4);
      g.add(tower1, tower2, strip1);

      this.rootGroup.add(g);
    }
  }

  /** 南海岸線の護岸岩塊と港湾内の立体3D岩礁を構築（陸続き化に伴い浮島裏側岩盤・スラスターを撤廃） */
  private buildFloatingIslandUnderbelly(): void {
    const id = this.era.id;
    const M = this.era.mapHalfExtentTiles;
    const coastZ = (M + 0.55) * TILE_SIZE;

    // 1. 南側港湾に突き出す立体3D岩礁（14基）
    const reefGeo = this.cachedGeo('sea_reef_cone', () => new THREE.CylinderGeometry(0.45, 1.35, 2.2, 6));
    const reefMat = this.palette.toon(`sea_reef_${id}`, id === 'reiwa' ? 0x94b8dc : this.getRockColor());
    const reefCount = 14;
    const reefInst = new THREE.InstancedMesh(reefGeo, reefMat, reefCount);
    const rDist = (M + 2.35) * TILE_SIZE;
    for (let i = 0; i < reefCount; i++) {
      const t = i / (reefCount - 1);
      const theta = THREE.MathUtils.lerp(Math.PI * 0.16, Math.PI * 0.84, t) + ((i % 2) - 0.5) * 0.06;
      const dist = rDist + (i % 3) * 2.4;
      this.dummy.position.set(Math.cos(theta) * dist, -0.35, Math.sin(theta) * dist);
      this.dummy.rotation.set(0.06 * ((i % 3) - 1), i * 1.1, 0);
      this.dummy.scale.setScalar(0.95 + (i % 4) * 0.28);
      this.dummy.updateMatrix();
      reefInst.setMatrixAt(i, this.dummy.matrix);
    }
    reefInst.instanceMatrix.needsUpdate = true;
    this.rootGroup.add(reefInst);
    this.extraInstancedMeshes.push(reefInst);

    // 2. 南海岸線（＋左右の岬付け根）に沿った自然な海岸岩棚・護岸岩塊
    const shelfGeo = this.cachedGeo('island_edge_shelf', () => new THREE.CylinderGeometry(0.95, 1.25, 0.72, 7));
    const shelfMat = this.palette.toon(`island_edge_shelf_${id}`, id === 'reiwa' ? 0xc2d8ee : this.getRockColor());
    const shelfCount = 24;
    const shelfInst = new THREE.InstancedMesh(shelfGeo, shelfMat, shelfCount);
    const spanX = (M + 6.5) * TILE_SIZE;
    for (let i = 0; i < shelfCount; i++) {
      const u = (i / (shelfCount - 1)) * 2 - 1;
      const sx = u * spanX;
      const capeOffset = Math.abs(sx) > (M + 2.1) * TILE_SIZE ? (Math.abs(sx) - (M + 2.1) * TILE_SIZE) * 0.12 : 0;
      const jitter = Math.sin(i * 4.7) * 0.55;
      const sz = coastZ + capeOffset + jitter;
      this.dummy.position.set(sx, -0.44, sz);
      this.dummy.rotation.set(0, i * 0.9, 0);
      this.dummy.scale.set(1.45 + (i % 3) * 0.35, 1.0, 1.25 + ((i + 1) % 3) * 0.3);
      this.dummy.updateMatrix();
      shelfInst.setMatrixAt(i, this.dummy.matrix);
    }
    shelfInst.instanceMatrix.needsUpdate = true;
    this.rootGroup.add(shelfInst);
    this.extraInstancedMeshes.push(shelfInst);
  }

  /** 島上空の3D空間を立体的に漂う光粒・ホタル・ホロ粒子（InstancedMesh 1ドローコール） */
  private buildVolumetricSpaceParticles(): void {
    const id = this.era.id;
    const count = 28;
    const geo = this.cachedGeo('vol_space_oct', () => new THREE.OctahedronGeometry(0.11, 0));
    const col =
      id === 'jomon'
        ? 0xfff5a8
        : id === 'edo'
          ? 0xffd1e8
          : id === 'meiji'
            ? 0xffd27a
            : 0x62f2ff;
    const mat = this.palette.basic(`vol_space_mat_${id}`, {
      color: col,
      transparent: true,
      opacity: 0.78,
    });
    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.frustumCulled = false;

    const span = this.era.mapHalfExtentTiles * TILE_SIZE * 0.92;
    for (let i = 0; i < count; i++) {
      const rx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const rz = (Math.sin(i * 78.233) * 43758.5453) % 1;
      const nx = (rx < 0 ? rx + 1 : rx) * 2 - 1;
      const nz = (rz < 0 ? rz + 1 : rz) * 2 - 1;
      this.volumetricSeeds.push({
        x: nx * span,
        y: 1.0 + (i % 7) * 0.52,
        z: nz * span,
        rx: 0.65 + (i % 3) * 0.35,
        rz: 0.55 + (i % 4) * 0.3,
        phase: i * 0.85,
        scale: 0.75 + (i % 4) * 0.22,
      });
    }
    this.volumetricFxMesh = inst;
    this.rootGroup.add(inst);
    this.extraInstancedMeshes.push(inst);
  }

  private updateDistantScenery(elapsedSec: number): void {
    for (let i = 0; i < this.streetFlameMeshes.length; i++) {
      const f = this.streetFlameMeshes[i];
      if (!f) continue;
      const flicker = 0.85 + Math.sin(elapsedSec * 9.5 + f.phase) * 0.2;
      f.mesh.scale.set(0.95 + Math.cos(elapsedSec * 7.2 + f.phase) * 0.1, flicker, 1.0);
      f.mesh.position.y = f.baseY + (flicker - 1) * 0.08;
    }

    if (this.volumetricFxMesh && this.volumetricSeeds.length > 0) {
      for (let i = 0; i < this.volumetricSeeds.length; i++) {
        const s = this.volumetricSeeds[i]!;
        const t = elapsedSec * 0.7 + s.phase;
        this.dummy.position.set(
          s.x + Math.sin(t) * s.rx,
          s.y + Math.sin(t * 1.4) * 0.35,
          s.z + Math.cos(t * 0.85) * s.rz
        );
        this.dummy.rotation.set(t * 1.5, t * 2.1, t * 0.9);
        const pulse = s.scale * (0.7 + Math.abs(Math.sin(t * 1.6)) * 0.45);
        this.dummy.scale.setScalar(pulse);
        this.dummy.updateMatrix();
        this.volumetricFxMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.volumetricFxMesh.instanceMatrix.needsUpdate = true;
    }

    for (let i = 0; i < this.orbitingCrafts.length; i++) {
      const craft = this.orbitingCrafts[i];
      if (!craft) continue;
      let theta: number;
      let dirSign: number;
      if (craft.arcCenter !== undefined && craft.arcSpan !== undefined) {
        const s = Math.sin(craft.phase + elapsedSec * craft.speed);
        const ds = Math.cos(craft.phase + elapsedSec * craft.speed) * craft.speed;
        theta = craft.arcCenter + s * craft.arcSpan;
        dirSign = ds >= 0 ? 1 : -1;
      } else {
        theta = craft.phase + elapsedSec * craft.speed;
        dirSign = craft.speed >= 0 ? 1 : -1;
      }
      const cx = Math.cos(theta) * craft.orbitRadius;
      const cz = Math.sin(theta) * craft.orbitRadius;
      craft.group.position.set(cx, craft.baseY + Math.sin(elapsedSec * 1.4 + craft.phase) * 0.06, cz);
      craft.group.rotation.y = dirSign >= 0 ? -theta : -theta + Math.PI;
    }

    for (let i = 0; i < this.distantBeaconMeshes.length; i++) {
      const m = this.distantBeaconMeshes[i];
      if (!m) continue;
      const pulse = 0.88 + Math.sin(elapsedSec * 3.2 + i * 1.3) * 0.22;
      m.scale.setScalar(pulse);
    }

    if (this.birdFlockMesh) {
      const rBase = (this.era.mapHalfExtentTiles + 2.5) * TILE_SIZE;
      for (let b = 0; b < BIRD_COUNT; b++) {
        const theta = elapsedSec * 0.24 + (b / BIRD_COUNT) * Math.PI * 2;
        const r = rBase + Math.sin(b * 2.1 + elapsedSec * 0.5) * 2.2;
        const y = 4.2 + Math.sin(elapsedSec * 1.8 + b) * 0.45;
        this.dummy.position.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
        this.dummy.rotation.set(0, -theta, Math.sin(elapsedSec * 7.5 + b) * 0.35);
        this.dummy.scale.setScalar(1.0);
        this.dummy.updateMatrix();
        this.birdFlockMesh.setMatrixAt(b, this.dummy.matrix);
      }
      this.birdFlockMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateClouds(elapsedSec: number): void {
    let idx = 0;
    for (let c = 0; c < this.clouds.length; c++) {
      const cl = this.clouds[c]!;
      const driftX = Math.sin(elapsedSec * cl.driftSpeed + cl.phase) * cl.driftRange;
      const driftZ = Math.cos(elapsedSec * cl.driftSpeed * 0.7 + cl.phase) * (cl.driftRange * 0.45);
      const bobY = Math.sin(elapsedSec * 0.8 + cl.phase) * 0.12;
      for (let p = 0; p < CLOUD_PUFF_OFFSETS.length; p++) {
        const off = CLOUD_PUFF_OFFSETS[p]!;
        this.dummy.position.set(
          cl.baseX + driftX + off[0] * cl.scale,
          cl.baseY + bobY + off[1] * cl.scale,
          cl.baseZ + driftZ + off[2] * cl.scale
        );
        this.dummy.rotation.set(0, 0, 0);
        const r = off[3] * cl.scale;
        this.dummy.scale.set(r, r * 0.56, r);
        this.dummy.updateMatrix();
        this.cloudMesh.setMatrixAt(idx++, this.dummy.matrix);
      }
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
  }

  /** 納品ゾーンの光るリングと看板 */
  private addDeliveryZone(tileGroup: THREE.Group, wx: number, wz: number): void {
    const ringGeo = this.cachedGeo('delivery_ring', () => {
      const g = new THREE.RingGeometry(0.46, 0.62, 28);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const ringMat = this.palette.basic('delivery_ring', {
      color: 0xfff07c,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(this.deliveryZonePos.x - wx, 0.035, this.deliveryZonePos.z - wz);
    this.deliveryRingMesh = ring;
    tileGroup.add(ring);

    const sign = createLabel(this.ctx, this.era.deliveryHubLabel, '#ffe066', 300);
    sign.sprite.scale.set(2.1, 0.58, 1);
    sign.sprite.position.set(this.deliveryZonePos.x - wx, 0.78, this.deliveryZonePos.z - wz);
    tileGroup.add(sign.sprite);
  }

  /** 浮島1マス分の立体崖＋地面ブロックを作成（時代色で刷新） */
  private createIslandBaseBlock(style: SurfaceStyle): THREE.Group {
    const g = new THREE.Group();
    const lowerGeo = this.cachedGeo('cliff_low_deep', () => new THREE.BoxGeometry(TILE_SIZE * 0.94, 1.45, TILE_SIZE * 0.94));
    const midGeo = this.cachedGeo('cliff_mid', () => new THREE.BoxGeometry(TILE_SIZE * 0.98, 0.42, TILE_SIZE * 0.98));
    const topGeo = this.cachedGeo('tile_top', () => new THREE.BoxGeometry(TILE_SIZE * 1.002, 0.14, TILE_SIZE * 1.002));

    const era = this.era;
    const topColor = this.getTopColorForStyle(style);
    const rockColor = this.getRockColor();

    const lower = new THREE.Mesh(lowerGeo, this.palette.toon('cliff_rock', rockColor));
    lower.position.y = -0.66;
    const mid = new THREE.Mesh(midGeo, this.palette.toon('cliff_soil', era.cliffSoilColor));
    mid.position.y = -0.24;
    mid.castShadow = true;
    mid.receiveShadow = true;
    const top = new THREE.Mesh(topGeo, this.palette.toon(`tile_top_${style}`, topColor));
    top.position.y = -0.05;
    top.receiveShadow = true;
    g.add(lower, mid, top);
    return g;
  }

  /** 収穫スポット（水田／商店／工房／ラボ）を生成して登録 */
  private buildCropField(
    parent: THREE.Group,
    tileWorldX: number,
    tileWorldZ: number,
    cropCount: number,
    cropValue: number,
    regrowSeconds: number,
    ownerPadId: string | null
  ): void {
    createCropFloor(this.ctx, parent);

    const cols = cropCount >= 6 ? 3 : 2;
    const rows = Math.ceil(cropCount / cols);
    const baseRegrow = 1 / Math.max(0.5, regrowSeconds);

    for (let i = 0; i < cropCount; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const localX = (c - (cols - 1) * 0.5) * 0.68;
      const localZ = (r - (rows - 1) * 0.5) * 0.74;

      const clump = createCropClump(this.ctx);
      clump.position.set(localX, 0.03, localZ);
      parent.add(clump);

      this.crops.push({
        worldX: tileWorldX + localX,
        worldZ: tileWorldZ + localZ,
        growth: 1.0,
        regrowSpeed: baseRegrow,
        baseRegrow,
        currencyValue: cropValue,
        baseValue: cropValue,
        stalkGroup: clump,
        phaseOffset: (tileWorldX * 1.7 + tileWorldZ * 2.3 + i) * 0.8,
        ownerPadId,
        reservedBy: -1,
      });
    }
  }

  /** 外周水面上の「白く光る点線拡張パッド＋鍵＆必要コスト吹き出し」を構築 */
  private buildExpansionPads(): void {
    const dashGeo = this.cachedGeo('pad_dash', () => new THREE.BoxGeometry(0.36, 0.06, 0.09));
    const beaconGeo = this.cachedGeo('pad_corner_beacon', () => new THREE.BoxGeometry(0.06, 0.72, 0.06));
    const fillGeo = this.cachedGeo('pad_fill', () => {
      const g = new THREE.PlaneGeometry(TILE_SIZE * 0.82, TILE_SIZE * 0.82);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const whiteDashMat = this.palette.basic('pad_white_dash', {
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
    });
    const beaconMat = this.palette.basic('pad_corner_beacon_mat', {
      color: this.era.id === 'reiwa' ? 0x62f0ff : 0xffe885,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });

    for (const plot of this.era.plots) {
      const wx = plot.gridX * TILE_SIZE;
      const wz = plot.gridY * TILE_SIZE;
      const isSouthWaterfront = plot.gridY > this.era.mapHalfExtentTiles;

      const padGroup = new THREE.Group();
      padGroup.position.set(wx, isSouthWaterfront ? -0.34 : 0.025, wz);

      const baseMat = new THREE.MeshBasicMaterial({
        color: isSouthWaterfront ? 0xffffff : 0x1a2838,
        transparent: true,
        opacity: isSouthWaterfront ? 0.16 : 0.24,
        depthWrite: false,
      });
      this.ctx.materials.push(baseMat);
      const basePlane = new THREE.Mesh(fillGeo, baseMat);
      basePlane.position.y = 0.01;
      padGroup.add(basePlane);

      const progMat = new THREE.MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.58, depthWrite: false });
      this.ctx.materials.push(progMat);
      const progressFillMesh = new THREE.Mesh(fillGeo, progMat);
      progressFillMesh.position.y = 0.02;
      progressFillMesh.scale.set(0.001, 1, 0.001);
      padGroup.add(progressFillMesh);

      const dashRingGroup = new THREE.Group();
      const half = TILE_SIZE * 0.43;
      for (const [bx, bz] of [[-half, -half], [half, -half], [-half, half], [half, half]] as [number, number][]) {
        const beacon = new THREE.Mesh(beaconGeo, beaconMat);
        beacon.position.set(bx, 0.36, bz);
        dashRingGroup.add(beacon);
      }
      for (let i = 0; i < 4; i++) {
        const offset = -half + (i + 0.5) * ((half * 2) / 4);
        const top = new THREE.Mesh(dashGeo, whiteDashMat);
        top.position.set(offset, 0.04, -half);
        const bot = new THREE.Mesh(dashGeo, whiteDashMat);
        bot.position.set(offset, 0.04, half);
        const left = new THREE.Mesh(dashGeo, whiteDashMat);
        left.rotation.y = Math.PI / 2;
        left.position.set(-half, 0.04, offset);
        const right = new THREE.Mesh(dashGeo, whiteDashMat);
        right.rotation.y = Math.PI / 2;
        right.position.set(half, 0.04, offset);
        dashRingGroup.add(top, bot, left, right);
      }
      padGroup.add(dashRingGroup);

      const badgeCanvas = document.createElement('canvas');
      badgeCanvas.width = 540;
      badgeCanvas.height = 248;
      const badgeTexture = new THREE.CanvasTexture(badgeCanvas);
      badgeTexture.colorSpace = THREE.SRGBColorSpace;
      this.ctx.textures.push(badgeTexture);
      const spriteMat = new THREE.SpriteMaterial({ map: badgeTexture, transparent: true, depthTest: false });
      this.ctx.materials.push(spriteMat);
      const badgeSprite = new THREE.Sprite(spriteMat);
      badgeSprite.scale.set(3.62, 1.66, 1);
      badgeSprite.position.set(0, 1.08, 0);
      badgeSprite.renderOrder = 12;
      padGroup.add(badgeSprite);

      const totalCurrencyCost = plot.cost?.currency ?? plot.unlockCost;
      const requiredMaterials: MaterialCostItem[] = plot.cost?.materials
        ? plot.cost.materials.map((m) => ({ itemId: m.itemId, amount: m.amount }))
        : [];
      const remainingMaterials: Record<string, number> = {};
      const inFlightMaterials: Record<string, number> = {};
      for (const mat of requiredMaterials) {
        remainingMaterials[mat.itemId] = mat.amount;
        inFlightMaterials[mat.itemId] = 0;
      }

      const runtime: ExpansionPadRuntime = {
        config: plot,
        worldX: wx,
        worldZ: wz,
        totalCurrencyCost,
        remainingCost: totalCurrencyCost,
        inFlightCost: 0,
        requiredMaterials,
        remainingMaterials,
        inFlightMaterials,
        unlocked: false,
        visible: false,
        level: 1,
        padGroup,
        dashRingGroup,
        progressFillMesh,
        badgeCanvas,
        badgeTexture,
        badgeSprite,
        compactLockMode: true,
        unlockedTileGroup: null,
        unlockedLabel: null,
        bounceProgress: 0,
        splashRingMesh: null,
      };

      this.redrawPadBadge(runtime);
      padGroup.visible = false;
      this.rootGroup.add(padGroup);
      this.pads.push(runtime);
    }
  }

  /** 前提条件を満たした未解放パッドを水面上に出現させる */
  public refreshPadVisibility(): void {
    const unlockedIds = new Set(this.pads.filter((p) => p.unlocked).map((p) => p.config.id));
    for (const pad of this.pads) {
      if (pad.unlocked) {
        pad.visible = false;
        pad.padGroup.visible = false;
        continue;
      }
      const ready = pad.config.prerequisitePlotIds.every((reqId) => unlockedIds.has(reqId));
      pad.visible = ready;
      pad.padGroup.visible = ready;
    }
  }

  /** パッドの進捗ゲージとCanvasバッジを再描画 */
  private updatePadProgressAndBadge(pad: ExpansionPadRuntime): void {
    let totalUnits = pad.totalCurrencyCost;
    let remainingUnits = pad.remainingCost;
    for (const mat of pad.requiredMaterials) {
      totalUnits += mat.amount;
      remainingUnits += pad.remainingMaterials[mat.itemId] ?? 0;
    }
    const ratio = 1 - remainingUnits / Math.max(1, totalUnits);
    const s = ratio > 0 ? Math.max(0.05, ratio) : 0.001;
    pad.progressFillMesh.scale.set(s, 1, s);
    this.redrawPadBadge(pad);
  }

  /** 通貨の追加予約可能残高（残額 − 飛行中） */
  public canReservePadCurrency(pad: ExpansionPadRuntime): number {
    if (pad.unlocked) return 0;
    return Math.max(0, pad.remainingCost - pad.inFlightCost);
  }

  /** 放物線飛行中の通貨を事前予約し、二重投資を防ぐ */
  public reservePadCurrency(pad: ExpansionPadRuntime, amount: number): void {
    if (pad.unlocked || amount <= 0) return;
    const avail = this.canReservePadCurrency(pad);
    pad.inFlightCost += Math.min(avail, amount);
  }

  /** パッドの残り通貨コストを減算し、全コスト完了時のみ領地をバウンス解放する */
  public investIntoPad(pad: ExpansionPadRuntime, amount: number): boolean {
    if (pad.unlocked) return false;
    const safeAmount = Math.max(0, amount);
    pad.inFlightCost = Math.max(0, pad.inFlightCost - safeAmount);
    pad.remainingCost = Math.max(0, pad.remainingCost - safeAmount);
    this.updatePadProgressAndBadge(pad);

    if (this.isPadFullyPaid(pad)) {
      this.unlockPlotWithBounce(pad);
      return true;
    }
    return false;
  }

  /** 資材の追加予約可能残数（残数 − 飛行中） */
  public canReservePadMaterial(pad: ExpansionPadRuntime, itemId: ItemId): number {
    if (pad.unlocked) return 0;
    const rem = pad.remainingMaterials[itemId] ?? 0;
    const inflight = pad.inFlightMaterials[itemId] ?? 0;
    return Math.max(0, rem - inflight);
  }

  /** 放物線飛行中の資材を事前予約し、二重消費を防ぐ */
  public reservePadMaterial(pad: ExpansionPadRuntime, itemId: ItemId, amount: number): void {
    if (pad.unlocked || amount <= 0) return;
    const avail = this.canReservePadMaterial(pad, itemId);
    pad.inFlightMaterials[itemId] = (pad.inFlightMaterials[itemId] ?? 0) + Math.min(avail, amount);
  }

  /** パッドの資材残数を減算し、通貨＋資材がすべて完了したら領地をバウンス解放する */
  public investMaterialIntoPad(pad: ExpansionPadRuntime, itemId: ItemId, amount: number): boolean {
    if (pad.unlocked) return false;
    const safeAmount = Math.max(0, amount);
    pad.inFlightMaterials[itemId] = Math.max(0, (pad.inFlightMaterials[itemId] ?? 0) - safeAmount);
    pad.remainingMaterials[itemId] = Math.max(0, (pad.remainingMaterials[itemId] ?? 0) - safeAmount);
    this.updatePadProgressAndBadge(pad);

    if (this.isPadFullyPaid(pad)) {
      this.unlockPlotWithBounce(pad);
      return true;
    }
    return false;
  }

  /** 通貨および全必要資材の支払いが完了しているか判定 */
  public isPadFullyPaid(pad: ExpansionPadRuntime): boolean {
    if (pad.remainingCost > 0) return false;
    for (const mat of pad.requiredMaterials) {
      if ((pad.remainingMaterials[mat.itemId] ?? 0) > 0) return false;
    }
    return true;
  }

  /** デバッグ用：残り通貨・資材をすべて0にして即座にバウンス解放する */
  public forceUnlockPad(pad: ExpansionPadRuntime): boolean {
    if (pad.unlocked) return false;
    pad.remainingCost = 0;
    pad.inFlightCost = 0;
    for (const mat of pad.requiredMaterials) {
      pad.remainingMaterials[mat.itemId] = 0;
      pad.inFlightMaterials[mat.itemId] = 0;
    }
    this.updatePadProgressAndBadge(pad);
    this.unlockPlotWithBounce(pad);
    return true;
  }

  /** 飛行中予約分を差し引いた実効残り通貨 */
  public getEffectiveRemainingCurrency(pad: ExpansionPadRuntime): number {
    return this.canReservePadCurrency(pad);
  }

  /** 飛行中予約分を差し引いた実効残り資材マップ */
  public getEffectiveRemainingMaterials(pad: ExpansionPadRuntime): Record<string, number> {
    const out: Record<string, number> = {};
    for (const mat of pad.requiredMaterials) {
      out[mat.itemId] = this.canReservePadMaterial(pad, mat.itemId);
    }
    return out;
  }

  /** セーブ保存用：解放済みID・残り通貨・残り資材・施設レベルをまとめて出力 */
  public exportPadStates(): {
    unlockedPlotIds: string[];
    plotRemainingCosts: Record<string, number>;
    plotRemainingMaterials: Record<string, Record<string, number>>;
    plotLevels: Record<string, number>;
  } {
    const unlockedPlotIds: string[] = [];
    const plotRemainingCosts: Record<string, number> = {};
    const plotRemainingMaterials: Record<string, Record<string, number>> = {};
    const plotLevels: Record<string, number> = {};

    for (const pad of this.pads) {
      const id = pad.config.id;
      if (pad.unlocked) {
        unlockedPlotIds.push(id);
        if (pad.level > 1) {
          plotLevels[id] = pad.level;
        }
      } else {
        if (pad.remainingCost < pad.totalCurrencyCost) {
          plotRemainingCosts[id] = pad.remainingCost;
        }
        if (pad.requiredMaterials.length > 0) {
          let hasPartial = false;
          const mats: Record<string, number> = {};
          for (const mat of pad.requiredMaterials) {
            const rem = pad.remainingMaterials[mat.itemId] ?? mat.amount;
            mats[mat.itemId] = rem;
            if (rem < mat.amount) hasPartial = true;
          }
          if (hasPartial) {
            plotRemainingMaterials[id] = mats;
          }
        }
      }
    }

    return { unlockedPlotIds, plotRemainingCosts, plotRemainingMaterials, plotLevels };
  }

  /** 残額0到達：新タイルと施設が海から「ボコンッ！」とせり上がる演出を開始 */
  private unlockPlotWithBounce(pad: ExpansionPadRuntime): void {
    this.createUnlockedPlotTile(pad, false);
    this.spawnUnlockBurst(pad.worldX, 0.5, pad.worldZ);
    this.refreshPadVisibility();
  }

  /** セーブデータから解放済み領地・残り通貨／資材コスト・施設レベルを即座に復元する */
  public restoreSavedState(
    unlockedIds: ReadonlySet<string>,
    remainingCosts: Record<string, number>,
    plotLevels: Record<string, number>,
    remainingMaterialsByPlot?: Record<string, Record<string, number>>
  ): void {
    for (const pad of this.pads) {
      const id = pad.config.id;
      if (unlockedIds.has(id)) {
        const savedLv = plotLevels[id];
        if (typeof savedLv === 'number' && Number.isFinite(savedLv)) {
          pad.level = Math.max(1, Math.min(pad.config.maxLevel, Math.floor(savedLv)));
        } else {
          pad.level = 1;
        }
        if (!pad.unlocked) {
          this.createUnlockedPlotTile(pad, true);
        }
        this.applyPadLevelToCropsAndLabel(pad);
      } else {
        pad.inFlightCost = 0;
        const savedRem = remainingCosts[id];
        if (typeof savedRem === 'number' && Number.isFinite(savedRem)) {
          const minCost = pad.requiredMaterials.length > 0 ? 0 : 1;
          pad.remainingCost = Math.max(minCost, Math.min(pad.totalCurrencyCost, Math.round(savedRem)));
        }
        const savedMats = remainingMaterialsByPlot?.[id];
        for (const mat of pad.requiredMaterials) {
          pad.inFlightMaterials[mat.itemId] = 0;
          const savedMatRem = savedMats?.[mat.itemId];
          if (typeof savedMatRem === 'number' && Number.isFinite(savedMatRem)) {
            pad.remainingMaterials[mat.itemId] = Math.max(0, Math.min(mat.amount, Math.round(savedMatRem)));
          }
        }
        if (pad.requiredMaterials.length > 0 && this.isPadFullyPaid(pad)) {
          pad.remainingCost = Math.min(1, pad.totalCurrencyCost);
        }
        this.updatePadProgressAndBadge(pad);
      }
    }
    this.refreshPadVisibility();
  }

  /** 解放済みタイルの3D構築（immediate=true の場合はバウンス無しで即時配置） */
  private createUnlockedPlotTile(pad: ExpansionPadRuntime, immediate: boolean): void {
    pad.unlocked = true;
    pad.remainingCost = 0;
    pad.inFlightCost = 0;
    for (const mat of pad.requiredMaterials) {
      pad.remainingMaterials[mat.itemId] = 0;
      pad.inFlightMaterials[mat.itemId] = 0;
    }
    pad.visible = false;
    pad.padGroup.visible = false;
    this.unlockedGridKeys.add(`${pad.config.gridX},${pad.config.gridY}`);

    const cfg = pad.config;
    let style: SurfaceStyle;
    if (cfg.jomonSubKind === 'boar_ground') {
      style = 'meadow';
    } else if (cfg.jomonSubKind === 'cedar_forest') {
      style = 'forest';
    } else if (this.era.id === 'edo') {
      style = cfg.type === 'transport' ? 'edo_pier_timber' : cfg.type === 'manager' || cfg.type === 'landmark' ? 'edo_stone_road' : 'edo_tatami_sand';
    } else if (this.era.id === 'meiji') {
      style = cfg.type === 'automation_machine' || cfg.type === 'landmark' ? 'meiji_terracotta_brick' : 'meiji_cobblestone';
    } else if (this.era.id === 'reiwa') {
      style = cfg.type === 'landmark' || cfg.type === 'manager' ? 'reiwa_cleanroom_plaza' : 'reiwa_cyber_slate';
    } else if (cfg.cropCount && cfg.type === 'generator') {
      style = 'paddy';
    } else if (cfg.type === 'automation_machine' || cfg.type === 'manager') {
      style = 'stone';
    } else {
      style = 'ground';
    }
    const tileGroup = this.createIslandBaseBlock(style);
    if (immediate) {
      tileGroup.position.set(pad.worldX, 0, pad.worldZ);
      tileGroup.scale.setScalar(1);
    } else {
      tileGroup.position.set(pad.worldX, -1.65, pad.worldZ);
      tileGroup.scale.setScalar(0.01);
    }

    if (cfg.cropCount && cfg.cropCount > 0) {
      this.buildCropField(
        tileGroup, pad.worldX, pad.worldZ, cfg.cropCount, cfg.cropValue ?? 2, cfg.regrowSeconds ?? 2.0, cfg.id
      );
    }
    buildPlotFacility(this.ctx, tileGroup, cfg);

    const label = createLabel(this.ctx, `✨ ${cfg.name} Lv.${pad.level}`, '#a8ff78', 460);
    label.sprite.scale.set(3.65, 0.64, 1);
    label.sprite.position.set(0, cfg.type === 'landmark' || cfg.type === 'manager' ? 3.1 : 2.3, 0);
    tileGroup.add(label.sprite);
    pad.unlockedLabel = label;

    this.rootGroup.add(tileGroup);
    pad.unlockedTileGroup = tileGroup;
    pad.bounceProgress = immediate ? 1 : 0.001;

    if (!immediate && pad.config.gridY > this.era.mapHalfExtentTiles) {
      const splashGeo = this.cachedGeo('splash', () => {
        const g = new THREE.RingGeometry(0.6, 0.92, 28);
        g.rotateX(-Math.PI / 2);
        return g;
      });
      const splashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
      this.ctx.materials.push(splashMat);
      const splash = new THREE.Mesh(splashGeo, splashMat);
      splash.position.set(pad.worldX, -0.39, pad.worldZ);
      this.rootGroup.add(splash);
      pad.splashRingMesh = splash;
    }
  }

  /** パッドの現在レベルに応じて作物の収穫価値・再生速度と頭上ラベルを同期 */
  private applyPadLevelToCropsAndLabel(pad: ExpansionPadRuntime): void {
    const valueMult = 1 + 0.4 * (pad.level - 1);
    const regrowMult = 1 + 0.15 * (pad.level - 1);
    for (const crop of this.crops) {
      if (crop.ownerPadId === pad.config.id) {
        crop.currencyValue = crop.baseValue * valueMult;
        crop.regrowSpeed = crop.baseRegrow * regrowMult;
      }
    }
    pad.unlockedLabel?.setText(`✨ ${pad.config.name} Lv.${pad.level}`);
  }

  /** 施設を1段階強化し、新レベルを返す（上限・コスト判定は呼び出し側） */
  public upgradePlotLevel(pad: ExpansionPadRuntime): number {
    if (!pad.unlocked || pad.level >= pad.config.maxLevel) return pad.level;
    pad.level += 1;
    this.applyPadLevelToCropsAndLabel(pad);
    this.spawnUnlockBurst(pad.worldX, 0.9, pad.worldZ);
    return pad.level;
  }

  private spawnUnlockBurst(wx: number, wy: number, wz: number): void {
    for (let i = 0; i < this.burstPool.length; i++) {
      const p = this.burstPool[i];
      if (!p) continue;
      const angle = (i / this.burstPool.length) * Math.PI * 2 + Math.random() * 0.3;
      const speed = 1.8 + Math.random() * 2.6;
      p.x = wx;
      p.y = wy;
      p.z = wz;
      p.vx = Math.cos(angle) * speed;
      p.vy = 3.2 + Math.random() * 2.5;
      p.vz = Math.sin(angle) * speed;
      p.maxLife = 0.55 + Math.random() * 0.3;
      p.life = p.maxLife;
    }
  }

  private redrawPadBadge(pad: ExpansionPadRuntime): void {
    const ctx = pad.badgeCanvas.getContext('2d');
    if (!ctx) return;
    const w = pad.badgeCanvas.width;
    const h = pad.badgeCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // 遠い未解放パッドは小さな鍵アイコンバッジのみ表示して視界の重なりを防ぐ
    if (pad.compactLockMode) {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const r = 74;
      ctx.save();
      ctx.shadowColor = 'rgba(32, 18, 6, 0.34)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      const bgGrad = ctx.createLinearGradient(0, cy - r, 0, cy + r);
      bgGrad.addColorStop(0, '#fffdf6');
      bgGrad.addColorStop(1, '#ffeec8');
      ctx.fillStyle = bgGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = '#b86b24';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = '900 72px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#4a2810';
      ctx.fillText('🔒', cx, cy + 4);

      pad.badgeSprite.scale.set(1.05, 0.48 * (h / (w * 0.48)), 1);
      pad.badgeSprite.position.set(0, 0.85, 0);
      pad.badgeTexture.needsUpdate = true;
      return;
    }

    // 近接時：施設名長文を省き、アイコン＋残り数字だけのコンパクトバッジを展開
    const parts: Array<{ text: string; paid: boolean; isCurrency: boolean }> = [];
    const currencyPaid = pad.remainingCost <= 0;
    parts.push({
      text: currencyPaid ? `${this.era.currencyIcon}✓` : `${this.era.currencyIcon}${pad.remainingCost}`,
      paid: currencyPaid,
      isCurrency: true,
    });
    for (let i = 0; i < pad.requiredMaterials.length; i++) {
      const mat = pad.requiredMaterials[i];
      if (!mat) continue;
      const def = ITEM_DEFS[mat.itemId];
      const rem = pad.remainingMaterials[mat.itemId] ?? 0;
      parts.push({
        text: rem <= 0 ? `${def.icon}✓` : `${def.icon}${rem}`,
        paid: rem <= 0,
        isCurrency: false,
      });
    }

    const cardX = 24;
    const cardY = 46;
    const cardW = w - 48;
    const cardH = 136;
    const cardBottom = cardY + cardH;
    const radius = 38;

    const traceCompactBubble = (): void => {
      ctx.beginPath();
      ctx.moveTo(cardX + radius, cardY);
      ctx.lineTo(cardX + cardW - radius, cardY);
      ctx.quadraticCurveTo(cardX + cardW, cardY, cardX + cardW, cardY + radius);
      ctx.lineTo(cardX + cardW, cardBottom - radius);
      ctx.quadraticCurveTo(cardX + cardW, cardBottom, cardX + cardW - radius, cardBottom);
      ctx.lineTo(w / 2 + 20, cardBottom);
      ctx.lineTo(w / 2, cardBottom + 24);
      ctx.lineTo(w / 2 - 20, cardBottom);
      ctx.lineTo(cardX + radius, cardBottom);
      ctx.quadraticCurveTo(cardX, cardBottom, cardX, cardBottom - radius);
      ctx.lineTo(cardX, cardY + radius);
      ctx.quadraticCurveTo(cardX, cardY, cardX + radius, cardY);
      ctx.closePath();
    };

    ctx.save();
    ctx.shadowColor = 'rgba(32, 18, 6, 0.36)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 5;
    const bgGrad = ctx.createLinearGradient(0, cardY, 0, cardBottom);
    bgGrad.addColorStop(0, '#fffdf6');
    bgGrad.addColorStop(1, '#fff1d2');
    ctx.fillStyle = bgGrad;
    traceCompactBubble();
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#b86b24';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    traceCompactBubble();
    ctx.stroke();

    const padX = cardX + 20;
    const gap = 14;
    const pillW = (cardW - 40 - gap * (parts.length - 1)) / parts.length;
    const pillY = cardY + 18;
    const pillH = cardH - 36;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      const px = padX + i * (pillW + gap);
      const cx = px + pillW / 2;
      const cy = pillY + pillH / 2 + 2;

      ctx.fillStyle = part.paid ? '#dcfce7' : part.isCurrency ? '#ffe89a' : '#ffefe4';
      ctx.strokeStyle = part.paid ? '#2eb85c' : part.isCurrency ? '#c77a14' : '#c85e2a';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.roundRect(px, pillY, pillW, pillH, 24);
      ctx.fill();
      ctx.stroke();

      let fontSize = parts.length === 1 ? 58 : 48;
      ctx.font = `900 ${fontSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      const measured = ctx.measureText(part.text).width;
      if (measured > pillW - 22) {
        fontSize = Math.max(24, Math.floor((fontSize * (pillW - 22)) / measured));
        ctx.font = `900 ${fontSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 8;
      ctx.strokeText(part.text, cx, cy);
      ctx.fillStyle = part.paid ? '#15803d' : part.isCurrency ? '#7c3a04' : '#8c240c';
      ctx.fillText(part.text, cx, cy);
    }

    pad.badgeSprite.scale.set(parts.length === 1 ? 2.15 : 2.65, 1.15, 1);
    pad.badgeSprite.position.set(0, 1.0, 0);
    pad.badgeTexture.needsUpdate = true;
  }

  /** 高床倉庫（納品ハブ）の納品バウンスをトリガー */
  public triggerGranaryBounce(): void {
    this.granaryBounceTimer = 0.22;
  }

  /** プレイヤーが背中満タンのときにリサイクル箱を強調表示 */
  public setRecycleHighlight(playerFull: boolean): void {
    this.recycleHighlight = playerFull;
  }

  /** 強化テントのアップグレード可能状態に応じて発光リングを強調 */
  public setUpgradeTentAffordable(affordable: boolean): void {
    this.upgradeTentAffordable = affordable;
    if (!this.upgradeRingMesh) return;
    const mat = this.upgradeRingMesh.material as THREE.MeshBasicMaterial;
    if (affordable) {
      mat.color.setHex(0x58ff9a);
      mat.opacity = 0.92;
    } else {
      mat.color.setHex(0x38e8ff);
      mat.opacity = 0.55;
    }
  }

  /** 現在の初期島＋解放済み領地全体のワールド境界を取得 */
  public getIslandBounds(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const half = TILE_SIZE * 0.5;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const tile of this.era.starterTiles) {
      const wx = tile.gridX * TILE_SIZE;
      const wz = tile.gridY * TILE_SIZE;
      if (wx - half < minX) minX = wx - half;
      if (wx + half > maxX) maxX = wx + half;
      if (wz - half < minZ) minZ = wz - half;
      if (wz + half > maxZ) maxZ = wz + half;
    }
    for (const pad of this.pads) {
      if (!pad.unlocked) continue;
      if (pad.worldX - half < minX) minX = pad.worldX - half;
      if (pad.worldX + half > maxX) maxX = pad.worldX + half;
      if (pad.worldZ - half < minZ) minZ = pad.worldZ - half;
      if (pad.worldZ + half > maxZ) maxZ = pad.worldZ + half;
    }

    if (!Number.isFinite(minX)) {
      return { minX: -TILE_SIZE, maxX: TILE_SIZE, minZ: -TILE_SIZE, maxZ: TILE_SIZE };
    }
    return { minX, maxX, minZ, maxZ };
  }

  /** 解放済みプロット数と最大グリッド距離を取得（カメラ自動ズームアウト用） */
  public getTerritoryMetrics(): { unlockedCount: number; maxGridDist: number } {
    let unlockedCount = 0;
    let maxDist = this.era.mapHalfExtentTiles;
    for (const pad of this.pads) {
      if (pad.unlocked) {
        unlockedCount += 1;
        const d = Math.hypot(pad.config.gridX, pad.config.gridY);
        if (d > maxDist) maxDist = d;
      }
    }
    return { unlockedCount, maxGridDist: maxDist };
  }

  /** 歩ける範囲（解放済みタイル＋表示中の白点線パッド）へのスライド衝突判定 */
  public clampWalkablePosition = (
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    out: THREE.Vector3
  ): void => {
    if (this.isPointWalkable(nextX, nextZ)) {
      out.set(nextX, 0, nextZ);
      return;
    }
    if (this.isPointWalkable(nextX, prevZ)) {
      out.set(nextX, 0, prevZ);
      return;
    }
    if (this.isPointWalkable(prevX, nextZ)) {
      out.set(prevX, 0, nextZ);
      return;
    }
    out.set(prevX, 0, prevZ);
  };

  /** フロンティア領域などの追加歩行可能判定フックを設定 */
  public setExtraWalkableCheck(fn: ((wx: number, wz: number) => boolean) | null): void {
    this.extraWalkableCheck = fn;
  }

  private isPointWalkable(wx: number, wz: number): boolean {
    const gx = Math.round(wx / TILE_SIZE);
    const gz = Math.round(wz / TILE_SIZE);
    if (this.unlockedGridKeys.has(`${gx},${gz}`)) return true;
    for (const pad of this.pads) {
      if (
        pad.visible &&
        Math.abs(wx - pad.worldX) <= TILE_SIZE * 0.49 &&
        Math.abs(wz - pad.worldZ) <= TILE_SIZE * 0.49
      ) {
        return true;
      }
    }
    if (this.extraWalkableCheck?.(wx, wz)) return true;
    return false;
  }

  /** 毎フレームのワールド演出更新 */
  public update(dt: number, elapsedSec: number, playerPos?: THREE.Vector3): void {
    // 0. 未解放パッドの近接展開判定（遠いパッドは🔒のみ、近づいたらコスト表示を展開）
    if (playerPos) {
      for (let i = 0; i < this.pads.length; i++) {
        const pad = this.pads[i];
        if (!pad || pad.unlocked || !pad.visible) continue;
        const dx = pad.worldX - playerPos.x;
        const dz = pad.worldZ - playerPos.z;
        const wantCompact = dx * dx + dz * dz > 5.5 * 5.5;
        if (wantCompact !== pad.compactLockMode) {
          pad.compactLockMode = wantCompact;
          this.redrawPadBadge(pad);
        }
      }
    }

    // 1. 作物の生育（偉人バフ込み）＆風揺れ
    for (let i = 0; i < this.crops.length; i++) {
      const crop = this.crops[i];
      if (!crop) continue;
      if (crop.growth < 1) {
        crop.growth = Math.min(1, crop.growth + crop.regrowSpeed * this.regrowMult * dt);
      }
      const gScale = 0.2 + crop.growth * 0.8;
      crop.stalkGroup.scale.set(gScale, gScale, gScale);
      crop.stalkGroup.rotation.z = Math.sin(elapsedSec * 2.6 + crop.phaseOffset) * 0.08 * crop.growth;
    }

    // 2. 納品ゾーン・強化テントリング・ハブのバウンス
    if (this.deliveryRingMesh) {
      const pulse = 1 + Math.sin(elapsedSec * 4.2) * 0.07;
      this.deliveryRingMesh.scale.set(pulse, pulse, 1);
    }
    if (this.upgradeRingMesh) {
      if (this.upgradeTentAffordable) {
        const pulse = 1 + Math.sin(elapsedSec * 5.2) * 0.12;
        this.upgradeRingMesh.scale.set(pulse, pulse, 1);
        (this.upgradeRingMesh.material as THREE.MeshBasicMaterial).opacity =
          0.74 + Math.sin(elapsedSec * 5.2) * 0.22;
      } else {
        const pulse = 1 + Math.sin(elapsedSec * 2.4) * 0.03;
        this.upgradeRingMesh.scale.set(pulse, pulse, 1);
      }
    }
    if (this.recycleRingMesh) {
      const freq = this.recycleHighlight ? 6.0 : 2.5;
      const amp = this.recycleHighlight ? 0.12 : 0.04;
      const pulse = 1 + Math.sin(elapsedSec * freq) * amp;
      this.recycleRingMesh.scale.set(pulse, pulse, 1);
      (this.recycleRingMesh.material as THREE.MeshBasicMaterial).opacity = this.recycleHighlight
        ? 0.72 + Math.sin(elapsedSec * freq) * 0.22
        : 0.45 + Math.sin(elapsedSec * freq) * 0.1;
    }
    if (this.recycleBadgeSprite && this.recycleBadgeMat) {
      const nearBox =
        playerPos !== undefined &&
        (playerPos.x - this.recycleBoxPos.x) ** 2 + (playerPos.z - this.recycleBoxPos.z) ** 2 <=
          4.8 * 4.8;
      const show = this.recycleHighlight || nearBox;
      if (show) {
        this.recycleBadgeSprite.visible = true;
        this.recycleBadgeSprite.position.y = 1.55 + Math.sin(elapsedSec * 3.2) * 0.08;
        this.recycleBadgeMat.opacity = Math.min(1, this.recycleBadgeMat.opacity + dt * 5);
      } else if (this.recycleBadgeSprite.visible) {
        this.recycleBadgeMat.opacity = Math.max(0, this.recycleBadgeMat.opacity - dt * 6);
        if (this.recycleBadgeMat.opacity <= 0.01) {
          this.recycleBadgeSprite.visible = false;
        }
      }
    }
    if (this.hubGroup) {
      if (this.granaryBounceTimer > 0) {
        this.granaryBounceTimer = Math.max(0, this.granaryBounceTimer - dt);
        const s = 1 + Math.sin((this.granaryBounceTimer / 0.22) * Math.PI) * 0.14;
        this.hubGroup.scale.set(s, 2 - s * 0.85, s);
      } else {
        this.hubGroup.scale.set(1, 1, 1);
      }
    }

    // 3. 白い点線拡張パッドの脈動＆解放タイルのスプリングバウンス
    for (let i = 0; i < this.pads.length; i++) {
      const pad = this.pads[i];
      if (!pad) continue;
      if (pad.visible) {
        const pulse = 1 + Math.sin(elapsedSec * 4.0 + i) * 0.035;
        pad.dashRingGroup.scale.set(pulse, 1, pulse);
        pad.badgeSprite.position.y = 1.05 + Math.sin(elapsedSec * 3.2 + i) * 0.07;
      }
      if (pad.unlockedTileGroup && pad.bounceProgress > 0 && pad.bounceProgress < 1) {
        pad.bounceProgress = Math.min(1, pad.bounceProgress + dt * 2.15);
        const t = pad.bounceProgress;
        const c1 = 2.1;
        const c3 = c1 + 1;
        const overshoot = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
        pad.unlockedTileGroup.position.y = THREE.MathUtils.lerp(-1.65, 0, Math.min(1.12, overshoot));
        const sc = Math.max(0.01, overshoot);
        pad.unlockedTileGroup.scale.set(sc, sc, sc);
        if (pad.splashRingMesh) {
          const rs = 1 + t * 2.2;
          pad.splashRingMesh.scale.set(rs, rs, 1);
          (pad.splashRingMesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
          if (t >= 1) pad.splashRingMesh.visible = false;
        }
      }
    }

    // 4. 施設の回転・揺動アニメ（水車・歯車・ロボアーム・リング等）
    for (const sp of this.ctx.spinners) {
      sp.obj.rotation[sp.axis] += sp.speed * dt;
    }
    for (const sw of this.ctx.swingers) {
      const v = sw.base + Math.sin(elapsedSec * sw.freq * Math.PI * 2 + sw.phase) * sw.amp;
      if (sw.mode === 'rot') sw.obj.rotation[sw.axis] = v;
      else sw.obj.position[sw.axis] = v;
    }
    for (let i = 0; i < this.ctx.animatedTrees.length; i++) {
      const entry = this.ctx.animatedTrees[i];
      if (entry) {
        entry.handle.updateTreeMotion(dt, elapsedSec, entry.phase);
      }
    }

    // 5. 海のさざ波と灯りの揺らぎ
    for (let i = 0; i < this.waterWaveRings.length; i++) {
      const ring = this.waterWaveRings[i];
      if (!ring) continue;
      const s = 1 + Math.sin(elapsedSec * 1.4 + i * 2.1) * 0.03;
      ring.scale.set(s, s, 1);
    }
    if (this.flameMesh) {
      const flicker = 0.88 + Math.sin(elapsedSec * 17) * 0.14;
      this.flameMesh.scale.set(
        this.flameBaseScale.x,
        this.flameBaseScale.y * flicker,
        this.flameBaseScale.z
      );
    }

    // 6. 環境パーティクル（桜タイルがある場合のみ周辺に表示）
    if (this.hasSakuraTile) {
      for (let i = 0; i < 24; i++) {
        const cycle = (elapsedSec * 0.42 + i * 0.19) % 1;
        const angle = i * 2.4 + elapsedSec * 0.8;
        const radius = 0.25 + cycle * 1.35;
        this.dummy.position.set(
          this.ambientOriginX + Math.cos(angle) * radius,
          1.65 - cycle * 1.6,
          this.ambientOriginZ + Math.sin(angle) * radius
        );
        this.dummy.rotation.set(elapsedSec * 2 + i, elapsedSec * 1.5, i);
        this.dummy.scale.setScalar(1 - cycle * 0.35);
        this.dummy.updateMatrix();
        this.ambientFxMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.ambientFxMesh.instanceMatrix.needsUpdate = true;
    }

    // 7. 滝しぶき＆滝壺の白泡・波紋（全滝タイルの南端から落下）
    if (this.hasWaterfallTile) {
      const origins = this.waterfallOrigins;
      let dIdx = 0;
      let fIdx = 0;
      let rIdx = 0;
      for (let w = 0; w < origins.length; w++) {
        const wf = origins[w]!;
        for (let i = 0; i < 18; i++) {
          const cycle = (elapsedSec * 1.7 + i * 0.13 + w * 0.31) % 1;
          const spreadX = ((i % 5) - 2) * 0.15;
          this.dummy.position.set(
            wf.x + spreadX,
            0.02 - cycle * 0.45,
            wf.edgeZ + cycle * 0.18
          );
          this.dummy.rotation.set(cycle * 3, i, 0);
          this.dummy.scale.setScalar(cycle > 0.75 ? 1.4 : 0.88);
          this.dummy.updateMatrix();
          this.waterfallDropsMesh.setMatrixAt(dIdx++, this.dummy.matrix);
        }
        // 滝壺の白泡パフ（y = -0.39）
        for (let f = 0; f < 9; f++) {
          const angle = (f / 9) * Math.PI + 0.15;
          const pulse = 0.72 + Math.sin(elapsedSec * 5.2 + f * 1.1 + w) * 0.34;
          const rad = 0.24 + (f % 3) * 0.14;
          this.dummy.position.set(
            wf.x + Math.cos(angle) * rad,
            -0.39 + Math.abs(Math.sin(elapsedSec * 4.5 + f)) * 0.08,
            wf.edgeZ + 0.14 + Math.sin(angle) * rad * 0.65
          );
          this.dummy.rotation.set(0, 0, 0);
          this.dummy.scale.set(pulse * 1.1, pulse * 0.72, pulse * 1.1);
          this.dummy.updateMatrix();
          this.waterfallFoamMesh.setMatrixAt(fIdx++, this.dummy.matrix);
        }
        // 滝壺の拡散波紋リング（y = -0.41）
        for (let r = 0; r < 2; r++) {
          const cyc = (elapsedSec * 0.95 + r * 0.5 + w * 0.27) % 1;
          const sc = 0.65 + cyc * 1.35;
          this.dummy.position.set(wf.x, -0.41, wf.edgeZ + 0.2);
          this.dummy.rotation.set(0, 0, 0);
          this.dummy.scale.set(sc, 1, sc);
          this.dummy.updateMatrix();
          this.waterfallRippleMesh.setMatrixAt(rIdx++, this.dummy.matrix);
        }
      }
      this.waterfallDropsMesh.instanceMatrix.needsUpdate = true;
      this.waterfallFoamMesh.instanceMatrix.needsUpdate = true;
      this.waterfallRippleMesh.instanceMatrix.needsUpdate = true;
    }

    // 7.5. 外周のふわふわ白い雲のゆったりドリフト＆遠景船・鳥のアニメーション
    this.updateClouds(elapsedSec);
    this.updateDistantScenery(elapsedSec);

    // 8. 領地解放バーストパーティクル
    for (let i = 0; i < this.burstPool.length; i++) {
      const p = this.burstPool[i];
      if (!p || p.life <= 0) {
        this.burstParticlesMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      p.life = Math.max(0, p.life - dt);
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      this.dummy.position.set(p.x, Math.max(-0.3, p.y), p.z);
      this.dummy.rotation.set(p.life * 6, i, 0);
      this.dummy.scale.setScalar((p.life / p.maxLife) * 1.25);
      this.dummy.updateMatrix();
      this.burstParticlesMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.burstParticlesMesh.instanceMatrix.needsUpdate = true;
  }

  /** 前時代のアセットを100%破棄してメモリリークをゼロにする */
  public dispose(): void {
    for (const hs of this.ctx.hybridSprites) hs.dispose();
    this.ctx.hybridSprites.length = 0;
    this.ctx.animatedTrees.length = 0;
    for (const g of this.ctx.geometries) g.dispose();
    for (const m of this.ctx.materials) m.dispose();
    for (const t of this.ctx.textures) t.dispose();
    this.ctx.geometries.length = 0;
    this.ctx.materials.length = 0;
    this.ctx.textures.length = 0;
    this.ctx.geoCache.clear();
    this.ctx.spinners.length = 0;
    this.ctx.swingers.length = 0;
    for (const im of this.starterBaseInstancedMeshes) {
      im.dispose();
    }
    this.starterBaseInstancedMeshes.length = 0;
    for (const im of this.extraInstancedMeshes) {
      im.dispose();
    }
    this.extraInstancedMeshes.length = 0;
    this.streetFlameMeshes.length = 0;
    this.volumetricSeeds.length = 0;
    this.volumetricFxMesh = null;
    this.ambientFxMesh.dispose();
    this.waterfallDropsMesh.dispose();
    this.waterfallFoamMesh.dispose();
    this.waterfallRippleMesh.dispose();
    this.cloudMesh.dispose();
    this.burstParticlesMesh.dispose();
    if (this.birdFlockMesh) {
      this.birdFlockMesh.dispose();
      this.birdFlockMesh = null;
    }
    this.orbitingCrafts.length = 0;
    this.distantBeaconMeshes.length = 0;
    this.extraWalkableCheck = null;
    this.rootGroup.clear();
  }
}
