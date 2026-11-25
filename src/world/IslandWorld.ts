import * as THREE from 'three';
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

/** 縄文13×13マップのゾーン色分けカラー定数 */
const JOMON_SURFACE_COLORS: Record<'meadow' | 'forest' | 'plaza_dirt' | 'yard_dirt', number> = {
  meadow: 0x78c850,
  forest: 0x3f8244,
  plaza_dirt: 0xe0c088,
  yard_dirt: 0xd2ae78,
};

/** 江戸・明治・令和の時代別ゾーン上面カラー定数（旧時代と一切混在させない100%固有パレット） */
const ERA234_SURFACE_COLORS: Record<
  Exclude<SurfaceStyle, 'ground' | 'paddy' | 'stone' | 'meadow' | 'forest' | 'plaza_dirt' | 'yard_dirt'>,
  number
> = {
  // 江戸：石畳・砂利広場・鉄山赤土・スレート採石場・木造桟橋・工房土間
  edo_stone_road: 0xb9b4a8,
  edo_tatami_sand: 0xd9cbb0,
  edo_mine_earth: 0x7c5a44,
  edo_quarry_slate: 0x89929c,
  edo_pier_timber: 0x9c6e42,
  edo_workyard: 0x9a8c7a,
  // 明治：赤レンガ・石畳・桑畑グリーン・炭鉱ダークスレート・工業砂利
  meiji_terracotta_brick: 0xb35c49,
  meiji_cobblestone: 0x948980,
  meiji_mulberry_green: 0x5c9c4e,
  meiji_coal_slate: 0x454b54,
  meiji_industrial_gravel: 0x7e7670,
  // 令和：ダークサイバースレート・ネオン道路・クリスタル鉱床・ソーラー床・クリーンルームプラザ
  reiwa_cyber_slate: 0x2d3b4d,
  reiwa_neon_road: 0x1d293a,
  reiwa_crystal_basin: 0x2a4566,
  reiwa_solar_floor: 0x203a52,
  reiwa_cleanroom_plaza: 0x455a73,
};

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
  public readonly crops: CropInstance[] = [];
  public readonly pads: ExpansionPadRuntime[] = [];

  /** 偉人バフ（再生速度倍率）。AutomationSystem から毎フレーム更新される */
  public regrowMult = 1;

  public readonly deliveryZonePos = new THREE.Vector3(TILE_SIZE * 0.82, 0.05, 0.22);
  public readonly granaryTargetPos = new THREE.Vector3(TILE_SIZE * 1.12, 0.85, -0.22);
  public readonly upgradeTentPos = new THREE.Vector3();
  private hubGroup: THREE.Group | null = null;
  private granaryBounceTimer = 0;
  private deliveryRingMesh: THREE.Mesh | null = null;
  private upgradeRingMesh: THREE.Mesh | null = null;
  private upgradeTentAffordable = false;
  private flameMesh: THREE.Mesh | null = null;
  private readonly flameBaseScale = new THREE.Vector3(1, 1, 1);

  private readonly starterBaseInstancedMeshes: THREE.InstancedMesh[] = [];
  private readonly ambientFxMesh: THREE.InstancedMesh;
  private readonly waterfallDropsMesh: THREE.InstancedMesh;
  private readonly burstParticlesMesh: THREE.InstancedMesh;
  private readonly burstPool: BurstParticle[] = [];
  private readonly waterWaveRings: THREE.Mesh[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  // 滝しぶき・環境パーティクルの基準位置（時代ごとの初期タイル座標から動的取得）
  private readonly hasWaterfallTile: boolean;
  private readonly waterfallOriginX: number;
  private readonly waterfallEdgeZ: number;
  private readonly hasSakuraTile: boolean;
  private readonly ambientOriginX: number;
  private readonly ambientOriginZ: number;

  constructor(era: EraConfig, palette: ToonMaterialPalette) {
    this.era = era;
    this.palette = palette;
    this.ctx = {
      palette,
      era,
      geoCache: new Map(),
      geometries: [],
      materials: [],
      textures: [],
      spinners: [],
      swingers: [],
    };

    const wfTile = era.starterTiles.find((t) => t.kind === 'waterfall');
    this.hasWaterfallTile = Boolean(wfTile);
    this.waterfallOriginX = wfTile ? wfTile.gridX * TILE_SIZE : 0;
    this.waterfallEdgeZ = wfTile ? wfTile.gridY * TILE_SIZE + TILE_SIZE * 0.52 : TILE_SIZE * 1.52;

    const sakuraTile = era.starterTiles.find((t) => t.kind === 'sakura');
    this.hasSakuraTile = Boolean(sakuraTile);
    this.ambientOriginX = sakuraTile ? sakuraTile.gridX * TILE_SIZE : 0;
    this.ambientOriginZ = sakuraTile ? sakuraTile.gridY * TILE_SIZE : -TILE_SIZE;

    this.buildOceanEnvironment();
    this.buildStarterIsland();
    this.buildExpansionPads();

    // 環境パーティクル（桜吹雪／火の粉／データ粒。桜タイルがない時代では非表示）
    const petalGeo = this.cachedGeo('petal', () => new THREE.PlaneGeometry(0.13, 0.09));
    const petalMat = palette.basic('ambient_fx', { color: era.ambientFxColor, side: THREE.DoubleSide });
    this.ambientFxMesh = new THREE.InstancedMesh(petalGeo, petalMat, 24);
    this.ambientFxMesh.frustumCulled = false;
    this.ambientFxMesh.visible = this.hasSakuraTile;
    this.rootGroup.add(this.ambientFxMesh);

    // 滝しぶき
    const dropGeo = this.cachedGeo('drop', () => new THREE.BoxGeometry(0.14, 0.14, 0.14));
    const dropMat = palette.basic('waterfall_foam', { color: 0xe8fbff, transparent: true, opacity: 0.88 });
    this.waterfallDropsMesh = new THREE.InstancedMesh(dropGeo, dropMat, 22);
    this.waterfallDropsMesh.frustumCulled = false;
    this.waterfallDropsMesh.visible = this.hasWaterfallTile;
    this.rootGroup.add(this.waterfallDropsMesh);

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

  /** 海面と波紋リングの構築 */
  private buildOceanEnvironment(): void {
    const seaGeo = this.cachedGeo('sea_260', () => {
      const g = new THREE.PlaneGeometry(260, 260);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const seaMat = this.palette.toon('ocean_surface', this.era.oceanColor, 0x0b4f6c, 0.18);
    const seaMesh = new THREE.Mesh(seaGeo, seaMat);
    seaMesh.position.y = -0.44;
    seaMesh.receiveShadow = true;
    this.rootGroup.add(seaMesh);

    const foamMat = this.palette.basic('ocean_foam_ring', {
      color: 0xbef3ff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const baseRadius = (this.era.mapHalfExtentTiles + 1.8) * TILE_SIZE;
    for (let i = 0; i < 2; i++) {
      const ringGeo = this.cachedGeo(`foam_${this.era.id}_${i}`, () => {
        const g = new THREE.RingGeometry(baseRadius + i * 1.1, baseRadius + 0.16 + i * 1.1, 48);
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
    return this.era.id === 'reiwa' ? 0x3b4150 : this.era.id === 'meiji' ? 0x5a504a : 0x6f655c;
  }

  /** 初期浮島の生成（ベースブロックは SurfaceStyle 単位で InstancedMesh 化しドローコール削減） */
  private buildStarterIsland(): void {
    const tiles = this.era.starterTiles;
    const count = tiles.length;
    const lowerGeo = this.cachedGeo('cliff_low', () => new THREE.BoxGeometry(TILE_SIZE * 0.94, 0.55, TILE_SIZE * 0.94));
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

      this.dummy.position.set(wx, -0.66, wz);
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
    const lowerGeo = this.cachedGeo('cliff_low', () => new THREE.BoxGeometry(TILE_SIZE * 0.94, 0.55, TILE_SIZE * 0.94));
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

    for (const plot of this.era.plots) {
      const wx = plot.gridX * TILE_SIZE;
      const wz = plot.gridY * TILE_SIZE;

      const padGroup = new THREE.Group();
      padGroup.position.set(wx, -0.36, wz);

      const baseMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false });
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
      badgeCanvas.height = 230;
      const badgeTexture = new THREE.CanvasTexture(badgeCanvas);
      badgeTexture.colorSpace = THREE.SRGBColorSpace;
      this.ctx.textures.push(badgeTexture);
      const spriteMat = new THREE.SpriteMaterial({ map: badgeTexture, transparent: true, depthTest: false });
      this.ctx.materials.push(spriteMat);
      const badgeSprite = new THREE.Sprite(spriteMat);
      badgeSprite.scale.set(3.55, 1.52, 1);
      badgeSprite.position.set(0, 1.05, 0);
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

    if (!immediate) {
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

    ctx.fillStyle = 'rgba(14, 22, 36, 0.95)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.roundRect(10, 10, w - 20, h - 20, 32);
    ctx.fill();
    ctx.stroke();

    const drawStrokedText = (
      text: string,
      cx: number,
      cy: number,
      fillColor: string,
      strokeWidth: number
    ): void => {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 3;
      ctx.strokeStyle = '#071018';
      ctx.lineWidth = strokeWidth;
      ctx.strokeText(text, cx, cy);
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = fillColor;
      ctx.fillText(text, cx, cy);
    };

    // 施設名（長い名前は幅に合わせて自動縮小）
    const title = `🔒 ${pad.config.name}`;
    let size = 34;
    ctx.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
    const measured = ctx.measureText(title).width;
    if (measured > w - 60) {
      size = Math.max(20, Math.floor((size * (w - 60)) / measured));
      ctx.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
    }
    drawStrokedText(title, w / 2, 52, '#e2f6ff', 7);

    if (pad.requiredMaterials.length === 0) {
      const costLabel = `${this.era.currencyIcon} ${pad.remainingCost} ${this.era.currencyUnit}`;
      let costSize = 54;
      ctx.font = `900 ${costSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      const costMeasured = ctx.measureText(costLabel).width;
      if (costMeasured > w - 64) {
        costSize = Math.max(28, Math.floor((costSize * (w - 64)) / costMeasured));
        ctx.font = `900 ${costSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      }
      drawStrokedText(costLabel, w / 2, 148, '#ffe066', 10);
      pad.badgeTexture.needsUpdate = true;
      return;
    }

    // ハイブリッド建設パッド：通貨バッジ＋資材バッジを横並びの角丸ピルで表示
    const pillCount = 1 + pad.requiredMaterials.length;
    const marginX = 24;
    const gap = 14;
    const pillW = (w - marginX * 2 - gap * (pillCount - 1)) / pillCount;
    const pillY = 90;
    const pillH = 114;

    const drawPill = (
      index: number,
      topLabel: string,
      bottomLabel: string,
      paid: boolean,
      isCurrency: boolean
    ): void => {
      const px = marginX + index * (pillW + gap);
      const cx = px + pillW / 2;
      ctx.fillStyle = paid
        ? 'rgba(46, 160, 67, 0.38)'
        : isCurrency
          ? 'rgba(255, 209, 92, 0.18)'
          : 'rgba(255, 168, 120, 0.2)';
      ctx.strokeStyle = paid ? '#6ee787' : isCurrency ? '#ffd15c' : '#ffab76';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.roundRect(px, pillY, pillW, pillH, 20);
      ctx.fill();
      ctx.stroke();

      let topSize = 24;
      ctx.font = `800 ${topSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      const topMeasured = ctx.measureText(topLabel).width;
      if (topMeasured > pillW - 22) {
        topSize = Math.max(15, Math.floor((topSize * (pillW - 22)) / topMeasured));
        ctx.font = `800 ${topSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      }
      drawStrokedText(topLabel, cx, pillY + 34, paid ? '#c8ffd4' : '#eef7ff', 6);

      let botSize = 38;
      ctx.font = `900 ${botSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      const botMeasured = ctx.measureText(bottomLabel).width;
      if (botMeasured > pillW - 22) {
        botSize = Math.max(20, Math.floor((botSize * (pillW - 22)) / botMeasured));
        ctx.font = `900 ${botSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      }
      drawStrokedText(
        bottomLabel,
        cx,
        pillY + 80,
        paid ? '#7dff9b' : isCurrency ? '#ffe066' : '#ffd5b8',
        8
      );
    };

    const currencyPaid = pad.remainingCost <= 0;
    drawPill(
      0,
      `${this.era.currencyIcon} ${this.era.currencyName}`,
      currencyPaid ? '✓' : `残り ${pad.remainingCost}`,
      currencyPaid,
      true
    );

    for (let i = 0; i < pad.requiredMaterials.length; i++) {
      const mat = pad.requiredMaterials[i];
      if (!mat) continue;
      const def = ITEM_DEFS[mat.itemId];
      const rem = pad.remainingMaterials[mat.itemId] ?? 0;
      const matPaid = rem <= 0;
      drawPill(
        1 + i,
        `${def.icon} ${def.name}`,
        matPaid ? '✓' : `残り ${rem}`,
        matPaid,
        false
      );
    }

    pad.badgeTexture.needsUpdate = true;
  }

  /** 高床倉庫（納品ハブ）の納品バウンスをトリガー */
  public triggerGranaryBounce(): void {
    this.granaryBounceTimer = 0.22;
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
    return false;
  }

  /** 毎フレームのワールド演出更新 */
  public update(dt: number, elapsedSec: number): void {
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

    // 7. 滝しぶき（waterfall タイルの南端から落下）
    if (this.hasWaterfallTile) {
      for (let i = 0; i < 22; i++) {
        const cycle = (elapsedSec * 1.65 + i * 0.13) % 1;
        const spreadX = ((i % 5) - 2) * 0.15;
        this.dummy.position.set(
          this.waterfallOriginX + spreadX,
          0.02 - cycle * 0.48,
          this.waterfallEdgeZ + cycle * 0.16
        );
        this.dummy.rotation.set(cycle * 3, i, 0);
        this.dummy.scale.setScalar(cycle > 0.75 ? 1.35 : 0.85);
        this.dummy.updateMatrix();
        this.waterfallDropsMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.waterfallDropsMesh.instanceMatrix.needsUpdate = true;
    }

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
    this.ambientFxMesh.dispose();
    this.waterfallDropsMesh.dispose();
    this.burstParticlesMesh.dispose();
    this.rootGroup.clear();
  }
}
