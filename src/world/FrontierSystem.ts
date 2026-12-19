import * as THREE from 'three';
import type { AssetManager } from '../core/AssetManager';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import {
  FRONTIER_AREA_COUNT,
  FRONTIER_CELL_WORLD_SIZE,
  FRONTIER_SPIRAL_COORDS,
  frontierLocalToWorld,
  getFrontierZoneGridBounds,
  getFrontierZonesForEra,
  getResourceAreaHint,
  type FrontierZoneGridBounds,
} from '../data/frontier';
import { ITEM_DEFS } from '../data/items';
import type {
  EraConfig,
  EraId,
  FrontierAreaIndex,
  FrontierBuffKind,
  FrontierChestDef,
  FrontierGateEdge,
  FrontierGateStyle,
  FrontierGridCoord,
  FrontierNodeDef,
  FrontierNodeKind,
  FrontierProcessorDef,
  FrontierProcessorStyle,
  FrontierSaveState,
  FrontierShrineDef,
  FrontierZoneConfig,
  ItemId,
  MaterialCostItem,
} from '../types/game';
import { MultiItemInstancedPool } from './ItemStackRenderer';
import { ProcessorStation, type ProcessorVisualKind } from './ProcessorStation';

/** 発動中の祠バフ情報 */
export interface FrontierActiveBuffInfo {
  kind: FrontierBuffKind;
  label: string;
  remainingSec: number;
  durationSec: number;
}

/** 関所ミッションの残り条件1項目 */
export interface FrontierRequirementSnapshot {
  itemId: ItemId | 'currency';
  icon: string;
  label: string;
  remaining: number;
  total: number;
  sourceAreaIndex?: FrontierAreaIndex;
  sourceAreaHint?: string;
}

/** 各エリアの進行状態要約（時代ワープ＆3×3オーバーワールドマップ画面用） */
export interface FrontierAreaStatusSnapshot {
  zoneId: string;
  zoneIndex: FrontierAreaIndex;
  gridCol: FrontierGridCoord;
  gridRow: FrontierGridCoord;
  name: string;
  subtitle: string;
  specialtySummary: string;
  incidentTitle: string;
  incidentSummary: string;
  signatureResource: ItemId;
  signatureResourceIcon: string;
  signatureResourceName: string;
  signatureResourceAreaHint: string;
  accessible: boolean;
  cleared: boolean;
  talked: boolean;
  isActive: boolean;
}

/** HUD・ゲームループ連携用のフロンティア現在状態スナップショット */
export interface FrontierStateSnapshot {
  eraId: EraId;
  clearedZones: number;
  totalZones: number;
  activeZoneIndex: FrontierAreaIndex | null;
  activeZone: FrontierZoneConfig | null;
  playerCurrentArea: FrontierAreaIndex;
  /** 後方互換エイリアス（playerCurrentArea と同値） */
  playerCurrentZone: number;
  currentZoneName: string;
  activeMissionHasTalked: boolean;
  isEraCompleted: boolean;
  nearestActiveGateDist: number;
  activeGate: {
    zoneId: string;
    zoneIndex: FrontierAreaIndex;
    zoneName: string;
    subtitle: string;
    incidentTitle: string;
    incidentSummary: string;
    guideName: string;
    guideLine: string;
    objectiveLabel: string;
    requireTalkToVillager: boolean;
    hasTalked: boolean;
    rewardCurrency: number;
    worldX: number;
    worldZ: number;
    remainingCurrency: number;
    totalCurrency: number;
    remainingMaterials: Record<string, number>;
    requirements: FrontierRequirementSnapshot[];
    readyToClear: boolean;
  } | null;
  activeBuff: FrontierActiveBuffInfo | null;
  areas: FrontierAreaStatusSnapshot[];
}

/** 近接村人NPC検索結果 */
export interface FrontierNearbyVillagerHit {
  zone: FrontierZoneConfig;
  worldX: number;
  worldZ: number;
  distance: number;
  alreadyTalked: boolean;
}

/** アクティブミッションの誘導先ワールド座標 */
export interface FrontierMissionTargetPos {
  x: number;
  z: number;
  kind: 'villager' | 'gate';
  label: string;
  zoneId: string;
  zoneIndex: FrontierAreaIndex;
}

/** 採取可能な特産リソースノード検索結果 */
export interface FrontierHarvestableNodeHit {
  nodeId: string;
  zoneId: string;
  itemId: ItemId;
  kind: FrontierNodeKind;
  rewardMultiplier: number;
  worldX: number;
  worldZ: number;
  distance: number;
}

/** 特産リソースノード採取完了時のドロップ結果 */
export interface FrontierHarvestResult {
  nodeId: string;
  itemId: ItemId;
  amount: number;
  worldX: number;
  worldZ: number;
}

type VillagerMarkerMode = 'active_new' | 'talked' | 'chat';

interface VillagerRuntime {
  worldX: number;
  worldZ: number;
  group: THREE.Group;
  armMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  markerSprite: THREE.Sprite;
  markerMat: THREE.SpriteMaterial;
  markerTex: THREE.CanvasTexture;
  markerCanvas: HTMLCanvasElement;
  markerMode: VillagerMarkerMode;
}

interface ChestRuntime {
  def: FrontierChestDef;
  zoneIndex: FrontierAreaIndex;
  worldX: number;
  worldZ: number;
  opened: boolean;
  openProgress: number;
  group: THREE.Group;
  lidPivot: THREE.Group;
  sparkleMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
}

interface ResourceNodeRuntime {
  def: FrontierNodeDef;
  zoneId: string;
  zoneIndex: FrontierAreaIndex;
  homeX: number;
  homeZ: number;
  worldX: number;
  worldZ: number;
  isWanderingBoar: boolean;
  ready: boolean;
  cooldownSec: number;
  maxCooldownSec: number;
  popScale: number;
  hitShakeTimer: number;
  group: THREE.Group;
  visualGroup: THREE.Group;
  auraRingMesh: THREE.Mesh;
  cooldownFillMesh: THREE.Mesh;
  phaseOffset: number;
}

interface ShrineRuntime {
  def: FrontierShrineDef;
  zoneIndex: FrontierAreaIndex;
  worldX: number;
  worldZ: number;
  cooldownSec: number;
  maxCooldownSec: number;
  group: THREE.Group;
  crystalMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  cooldownFillMesh: THREE.Mesh;
}

interface GateRuntime {
  group: THREE.Group;
  leftDoor: THREE.Group;
  rightDoor: THREE.Group;
  doorClosedOffsetX: number;
  doorOpenOffsetX: number;
  sealMesh: THREE.Mesh;
  sealMat: THREE.MeshBasicMaterial;
  pillarMesh: THREE.Mesh;
  pillarMat: THREE.MeshBasicMaterial;
  pillarTimer: number;
  padGroup: THREE.Group;
  padWorldX: number;
  padWorldZ: number;
  padRingMesh: THREE.Mesh;
  padProgressMesh: THREE.Mesh;
  badgeCanvas: HTMLCanvasElement;
  badgeTexture: THREE.CanvasTexture;
  badgeSprite: THREE.Sprite;
  openProgress: number;
  stargateSpinner?: THREE.Object3D;
  secondarySpinner?: THREE.Object3D;
}

interface ShortcutFenceRuntime {
  areaA: FrontierAreaIndex;
  areaB: FrontierAreaIndex;
  doorwayGroup: THREE.Group;
  worldX: number;
  worldZ: number;
  opened: boolean;
}

interface ZoneRuntime {
  config: FrontierZoneConfig;
  bounds: FrontierZoneGridBounds;
  /** このエリアの関所ミッションをクリア済みか（エリア1クリア→エリア2開放 ... エリア9クリア→次時代開放） */
  cleared: boolean;
  /** このエリアの村人NPCと会話済みか */
  talked: boolean;
  /** 地面インスタンスの配列インデックス（エリア1は拠点のため -1、エリア2..9は 0..7） */
  groundInstanceIndex: number;
  brightGroundColor: THREE.Color;
  dimmedGroundColor: THREE.Color;
  brightProgress: number; // 0=暗転（未到達）, 1=鮮やか（到達可能）
  mistMesh: THREE.Mesh | null;
  mistMat: THREE.MeshBasicMaterial | null;
  mistOpacity: number;
  totalCurrencyCost: number;
  remainingCurrency: number;
  inFlightCurrency: number;
  requiredMaterials: MaterialCostItem[];
  remainingMaterials: Record<string, number>;
  inFlightMaterials: Record<string, number>;
  villager: VillagerRuntime;
  gate: GateRuntime;
  chests: ChestRuntime[];
  nodes: ResourceNodeRuntime[];
  shrine: ShrineRuntime;
  processorStation: ProcessorStation | null;
  landmarkSpinner?: THREE.Object3D;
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
  scale: number;
}

const NODE_RESPAWN_COOLDOWN_SEC = 7.0;
const DEFAULT_VILLAGER_RADIUS = 2.6;
const DEFAULT_CHEST_RADIUS = 2.15;
const DEFAULT_SHRINE_RADIUS = 2.0;
const GATE_PAD_INWARD_OFFSET = 2.15;
const BURST_POOL_SIZE = 56;
const CELL_HALF_WORLD = FRONTIER_CELL_WORLD_SIZE * 0.5; // 11.7m
const WALKABLE_SEAM_EPS = 0.08;

/** 3×3内部共有境界の12本（6本の東西境界 + 6本の南北境界） */
interface InternalBorderDef {
  areaA: FrontierAreaIndex;
  areaB: FrontierAreaIndex;
  worldX: number;
  worldZ: number;
  /** 境界線が伸びる向き: 'ns'=南北に伸びる(rotY=PI/2), 'ew'=東西に伸びる(rotY=0) */
  rotY: number;
  hasGate: boolean;
}

/** FrontierProcessorStyle → ProcessorStation の3D外観種別変換 */
function mapProcessorStyle(style: FrontierProcessorStyle): ProcessorVisualKind {
  switch (style) {
    case 'campfire':
      return 'campfire';
    case 'sawmill':
      return 'sawmill';
    case 'forge':
      return 'blacksmith';
    case 'kiln':
      return 'kiln';
    case 'mill':
      return 'silk_factory';
    case 'furnace':
      return 'blast_furnace';
    case 'semicon':
      return 'semicon_fab';
    case 'robot':
      return 'robot_line';
  }
}

/** ゲート辺の向きから「現エリア内側」へ向かうオフセットベクトルを返す */
function getGateInwardOffset(gateEdge: FrontierGateEdge): { dx: number; dz: number } {
  switch (gateEdge) {
    case 'east':
      return { dx: -GATE_PAD_INWARD_OFFSET, dz: 0 };
    case 'west':
      return { dx: GATE_PAD_INWARD_OFFSET, dz: 0 };
    case 'north':
      return { dx: 0, dz: GATE_PAD_INWARD_OFFSET };
    case 'south':
      return { dx: 0, dz: -GATE_PAD_INWARD_OFFSET };
    case 'altar':
      return { dx: 0, dz: 2.3 };
  }
}

/**
 * 3×3グリッド・9エリア単一特化オーバーワールド開拓システム
 * - 中央エリア1(0,0)から反時計回りの渦巻き順に全9エリア（各9×9タイル＝23.4m×23.4m、全体±35.1m）を開拓
 * - エリア2..9の地面・十字街道・中央広場・四隅灯籠・内部境界柵を InstancedMesh で一括バッチ描画（60fps維持）
 * - 隣接する解放済みエリア同士の共有境界柵は自動で開放され、ショートカットとしてシームレスに往来可能
 * - 加工エリアには実稼働する 3D ProcessorStation と MultiItemInstancedPool を内蔵
 * - 毎フレームの new 割り当てを排除（ゼロGC）、時代進化時は dispose() で全GPUリソースを100%破棄
 */
export class FrontierSystem {
  public readonly rootGroup = new THREE.Group();
  public readonly era: EraConfig;

  private readonly palette: ToonMaterialPalette;
  private readonly assetManager?: AssetManager;
  private readonly itemPool: MultiItemInstancedPool;
  private readonly zones: ZoneRuntime[] = [];
  private readonly zoneById = new Map<string, ZoneRuntime>();
  private readonly nodeById = new Map<string, ResourceNodeRuntime>();
  private readonly shortcutFences: ShortcutFenceRuntime[] = [];
  private readonly activeProcessorsScratch: ProcessorStation[] = [];
  private processSpeedMult = 1;

  private readonly geoCache = new Map<string, THREE.BufferGeometry>();
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly ownedInstancedMeshes: THREE.InstancedMesh[] = [];

  /** エリア2..9の地面スラブ一括 InstancedMesh（エリア到達時に instanceColor を滑らかに明転） */
  private groundInstMesh: THREE.InstancedMesh | null = null;

  private readonly burstMesh: THREE.InstancedMesh;
  private readonly burstPool: BurstParticle[] = [];
  private burstDirty = false;
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly lastPlayerPos = new THREE.Vector3(0, 0, 0);
  private hasPlayerPos = false;

  /** 発動中の祠RPGバフ（速度 / 採取 / 収益） */
  private activeBuff: FrontierActiveBuffInfo | null = null;

  /** 他時代の進行・解放済み時代一覧を消さずにセーブへマージするための保持データ */
  private preservedSaveState: FrontierSaveState = {};

  constructor(era: EraConfig, palette: ToonMaterialPalette, assetManager?: AssetManager) {
    this.era = era;
    this.palette = palette;
    this.assetManager = assetManager;

    // 加工ステーションの入出力スタック描画用アイテムプール（全エリア共有・ゼロGC）
    this.itemPool = new MultiItemInstancedPool(palette, 64, era.cargoColor, true);
    this.rootGroup.add(this.itemPool.group);

    // 1. 時代固有の全9エリアを構築（エリア1=中央拠点(0,0)、エリア2..9=周囲8マス）
    const zoneConfigs = getFrontierZonesForEra(era.id);
    for (let i = 0; i < zoneConfigs.length; i++) {
      const cfg = zoneConfigs[i];
      if (!cfg) continue;
      const bounds = getFrontierZoneGridBounds(era, cfg.zoneIndex);
      const groundIdx = cfg.zoneIndex === 1 ? -1 : cfg.zoneIndex - 2;
      const runtime = this.buildZone(cfg, bounds, groundIdx);
      this.zones.push(runtime);
      this.zoneById.set(cfg.id, runtime);
    }

    // 2. エリア2..9の地面スラブ・十字路・中央広場・四隅灯籠を InstancedMesh 一括生成
    this.buildBatched3x3TerrainAndDecor();

    // 3. 3×3内部の12共有境界柵（ゲート両脇の固定柵＋両側解放で開くショートカット扉柵）を構築
    this.buildInternalBorderFences();

    // 4. 解放・宝箱・採取・祠用のゼロGCバーストパーティクルプール
    const burstGeo = this.cachedGeo('fr_burst_oct', () => new THREE.OctahedronGeometry(0.16, 0));
    const burstMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffe46b, transparent: true, opacity: 0.96 })
    );
    this.burstMesh = new THREE.InstancedMesh(burstGeo, burstMat, BURST_POOL_SIZE);
    this.burstMesh.frustumCulled = false;
    this.burstMesh.renderOrder = 8;
    for (let i = 0; i < BURST_POOL_SIZE; i++) {
      this.burstPool.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.8, scale: 1 });
      this.burstMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.burstMesh.instanceMatrix.needsUpdate = true;
    this.rootGroup.add(this.burstMesh);
    this.ownedInstancedMeshes.push(this.burstMesh);

    this.refreshActiveGateStates();
  }

  private cachedGeo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
    const hit = this.geoCache.get(key);
    if (hit) return hit as T;
    const geo = make();
    this.geoCache.set(key, geo);
    this.ownedGeometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.ownedMaterials.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.ownedTextures.push(tex);
    return tex;
  }

  /** 1つのエリア（村人NPC・3D関所ゲート・加工機・ランドマーク・宝箱・採取ノード・バフ祠・封印ミスト）を構築 */
  private buildZone(
    config: FrontierZoneConfig,
    bounds: FrontierZoneGridBounds,
    groundInstanceIndex: number
  ): ZoneRuntime {
    const isBaseCamp = config.zoneIndex === 1;
    const isAltarArea = config.zoneIndex === FRONTIER_AREA_COUNT;
    const cellSize = FRONTIER_CELL_WORLD_SIZE;

    const brightGroundColor = new THREE.Color(config.groundColor);
    const dimmedGroundColor = brightGroundColor
      .clone()
      .multiplyScalar(0.68)
      .lerp(new THREE.Color(0x52647a), 0.28);

    // 1. エリア2..9用の未到達ソフトフォグ・ミスト（エリア解放で滑らかに消滅）
    let mistMesh: THREE.Mesh | null = null;
    let mistMat: THREE.MeshBasicMaterial | null = null;
    if (!isBaseCamp) {
      const mistGeo = this.cachedGeo('fr_zone_mist_3x3', () => {
        const g = new THREE.PlaneGeometry(cellSize * 0.985, cellSize * 0.985);
        g.rotateX(-Math.PI / 2);
        return g;
      });
      mistMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: this.era.id === 'reiwa' ? 0x6ce8ff : 0xdceeff,
          transparent: true,
          opacity: 0.26,
          depthWrite: false,
        })
      );
      mistMesh = new THREE.Mesh(mistGeo, mistMat);
      mistMesh.position.set(bounds.centerWorldX, 0.58, bounds.centerWorldZ);
      mistMesh.renderOrder = 3;
      this.rootGroup.add(mistMesh);
    }

    // 2. 村人NPC（会話アイコン 💬 / ! / ✓ 付き）
    const villagerPos = frontierLocalToWorld(bounds, config.villager.localX, config.villager.localZ);
    const villager = this.buildVillagerNpc(config, villagerPos.x, villagerPos.z);

    // 3. 3Dモニュメンタル関所ゲート（共有境界上に回転配置；エリア9は大祭壇）
    const gate = this.buildGate(config, bounds);

    // 4. 歴史イベント固有のランドマーク（エリア2..8の空き隅へ配置；エリア9は大祭壇が主役）
    let landmarkSpinner: THREE.Object3D | undefined;
    if (!isBaseCamp && !isAltarArea) {
      const hasProc = Boolean(config.processor);
      const lmLocalX = hasProc ? -8.8 : 4.2;
      const lmLocalZ = hasProc ? 8.8 : -8.2;
      const lmPos = frontierLocalToWorld(bounds, lmLocalX, lmLocalZ);
      landmarkSpinner = this.buildIncidentLandmark(config, lmPos.x, lmPos.z);
    }

    // 5. RPG宝箱
    const chests: ChestRuntime[] = [];
    for (const cDef of config.chests) {
      const pos = frontierLocalToWorld(bounds, cDef.localX, cDef.localZ);
      chests.push(this.buildChest(cDef, config.zoneIndex, pos.x, pos.z));
    }

    // 6. 単一特産リソース採取ノード
    const nodes: ResourceNodeRuntime[] = [];
    for (let i = 0; i < config.nodes.length; i++) {
      const nDef = config.nodes[i];
      if (!nDef) continue;
      const pos = frontierLocalToWorld(bounds, nDef.localX, nDef.localZ);
      const node = this.buildResourceNode(nDef, config.id, config.zoneIndex, pos.x, pos.z, i * 1.7 + config.zoneIndex);
      nodes.push(node);
      this.nodeById.set(nDef.id, node);
    }

    // 7. バフ祠・キャンプ
    const shrinePos = frontierLocalToWorld(bounds, config.shrine.localX, config.shrine.localZ);
    const shrine = this.buildShrine(config.shrine, config.zoneIndex, shrinePos.x, shrinePos.z);

    // 8. 加工特化エリア内の実稼働 3D ProcessorStation（焚き火・製材所・鍛冶屋・窯・製糸場・高炉・半導体・ロボ）
    let processorStation: ProcessorStation | null = null;
    if (config.processor) {
      processorStation = this.buildAreaProcessor(config.processor, bounds);
      processorStation.group.visible = isBaseCamp;
      this.rootGroup.add(processorStation.group);
    }

    // 9. 必要通貨・資材コスト初期化
    const requiredMaterials: MaterialCostItem[] = (config.mission.materials ?? []).map((m) => ({
      itemId: m.itemId,
      amount: m.amount,
      sourceAreaIndex: m.sourceAreaIndex,
    }));
    const remainingMaterials: Record<string, number> = {};
    const inFlightMaterials: Record<string, number> = {};
    for (const mat of requiredMaterials) {
      remainingMaterials[mat.itemId] = mat.amount;
      inFlightMaterials[mat.itemId] = 0;
    }

    const runtime: ZoneRuntime = {
      config,
      bounds,
      cleared: false,
      talked: false,
      groundInstanceIndex,
      brightGroundColor,
      dimmedGroundColor,
      brightProgress: isBaseCamp ? 1 : 0,
      mistMesh,
      mistMat,
      mistOpacity: isBaseCamp ? 0 : 0.26,
      totalCurrencyCost: config.mission.currencyCost,
      remainingCurrency: config.mission.currencyCost,
      inFlightCurrency: 0,
      requiredMaterials,
      remainingMaterials,
      inFlightMaterials,
      villager,
      gate,
      chests,
      nodes,
      shrine,
      processorStation,
      landmarkSpinner,
    };

    this.redrawGateBadge(runtime);
    return runtime;
  }

  /** エリア固有の加工ステーション（ProcessorStation）をワールド座標へ構築 */
  private buildAreaProcessor(def: FrontierProcessorDef, bounds: FrontierZoneGridBounds): ProcessorStation {
    const center = frontierLocalToWorld(bounds, def.localX, def.localZ);
    const inDef = ITEM_DEFS[def.inputItemId];
    const outDef = ITEM_DEFS[def.outputItemId];
    const visualKind = mapProcessorStyle(def.style);

    return new ProcessorStation(
      {
        id: def.id,
        name: def.label,
        inputItem: def.inputItemId,
        outputItem: def.outputItemId,
        processDuration: Math.max(0.45, def.processSeconds),
        maxInputStack: 14,
        maxOutputStack: 18,
        inputZonePos: new THREE.Vector3(center.x - 1.9, 0.04, center.z - 0.55),
        stationPos: new THREE.Vector3(center.x, 0, center.z),
        outputZonePos: new THREE.Vector3(center.x + 1.9, 0.04, center.z + 0.55),
        inputLabel: `📥 ${inDef.icon} 投入`,
        outputLabel: `📤 ${outDef.icon} 受取`,
        visualKind,
        outputCols: visualKind === 'sawmill' ? 3 : 2,
        outputRows: 2,
      },
      this.palette,
      this.era.id,
      this.assetManager
    );
  }

  /**
   * エリア2..9（周囲8マス・各23.4m×23.4m）の地面スラブ・十字街道・中央広場・四隅灯籠を
   * すべて InstancedMesh に一括バッチ化（60fps維持・ゼロGC）
   */
  private buildBatched3x3TerrainAndDecor(): void {
    const frontierZones = this.zones.filter((z) => z.config.zoneIndex >= 2);
    if (frontierZones.length === 0) return;

    const id = this.era.id;
    const cellSize = FRONTIER_CELL_WORLD_SIZE;
    const count = frontierZones.length;

    // 1. 地面スラブ（上面 y = +0.015、本土エプロン +0.005 とエリア1 +0.02 の間にシームレス接地）
    const groundGeo = this.cachedGeo('fr_3x3_ground', () => new THREE.BoxGeometry(cellSize - 0.04, 0.03, cellSize - 0.04));
    const groundMat = this.trackMat(this.palette.toon(`fr_ground_inst_${id}`, 0xffffff).clone());
    const groundInst = new THREE.InstancedMesh(groundGeo, groundMat, count);
    groundInst.receiveShadow = true;

    // 2. 十字街道（南北ライン＋東西ライン：隣接セルの道とピタリと接続）
    const roadNsGeo = this.cachedGeo('fr_3x3_road_ns', () => new THREE.BoxGeometry(3.2, 0.02, cellSize - 0.04));
    const roadEwGeo = this.cachedGeo('fr_3x3_road_ew', () => new THREE.BoxGeometry(cellSize - 0.04, 0.02, 3.2));
    const roadMat = this.trackMat(this.palette.toon(`fr_road_inst_${id}`, 0xffffff).clone());
    const roadNsInst = new THREE.InstancedMesh(roadNsGeo, roadMat, count);
    const roadEwInst = new THREE.InstancedMesh(roadEwGeo, roadMat, count);
    roadNsInst.receiveShadow = true;
    roadEwInst.receiveShadow = true;

    // 3. 中央交差点のスクエア広場
    const plazaGeo = this.cachedGeo('fr_3x3_plaza', () => new THREE.BoxGeometry(4.6, 0.022, 4.6));
    const plazaMat = this.palette.toon(
      `fr_3x3_plaza_${id}`,
      id === 'jomon' ? 0xebd09a : id === 'edo' ? 0xe5dac0 : id === 'meiji' ? 0xd9c7a6 : 0xeef6ff
    );
    const plazaInst = new THREE.InstancedMesh(plazaGeo, plazaMat, count);
    plazaInst.receiveShadow = true;

    // 4. 各セル四隅の時代別コーナー灯籠・マーカー（各4基 × 8エリア = 32基）
    const poleGeo = this.cachedGeo('fr_lantern_pole', () => new THREE.CylinderGeometry(0.07, 0.1, 1.55, 6));
    const headGeo = this.cachedGeo('fr_lantern_head', () =>
      id === 'reiwa' ? new THREE.OctahedronGeometry(0.22, 0) : new THREE.BoxGeometry(0.32, 0.34, 0.32)
    );
    const poleMat = this.palette.toon(
      `fr_pole_${id}`,
      id === 'jomon' ? 0x6e4220 : id === 'edo' ? 0x8e96a0 : id === 'meiji' ? 0x2a323e : 0xeef6ff
    );
    const headMat = this.palette.basic(`fr_lamp_${id}`, {
      color: id === 'jomon' ? 0xffa640 : id === 'edo' ? 0xffe280 : id === 'meiji' ? 0xfff0a4 : 0x4ef2ff,
    });
    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, count * 4);
    const headInst = new THREE.InstancedMesh(headGeo, headMat, count * 4);

    let cornerIdx = 0;
    const cornerOffset = CELL_HALF_WORLD - 1.65;

    for (let i = 0; i < count; i++) {
      const zone = frontierZones[i]!;
      const b = zone.bounds;

      // 地面スラブ（中心 y = 0 → 上面 +0.015）
      this.dummy.position.set(b.centerWorldX, 0.0, b.centerWorldZ);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      groundInst.setMatrixAt(i, this.dummy.matrix);
      groundInst.setColorAt(i, zone.dimmedGroundColor);

      // 十字街道
      this.tmpColor.setHex(zone.config.roadColor);
      this.dummy.position.set(b.centerWorldX, 0.014, b.centerWorldZ);
      this.dummy.updateMatrix();
      roadNsInst.setMatrixAt(i, this.dummy.matrix);
      roadNsInst.setColorAt(i, this.tmpColor);
      roadEwInst.setMatrixAt(i, this.dummy.matrix);
      roadEwInst.setColorAt(i, this.tmpColor);

      // 中央広場
      this.dummy.position.set(b.centerWorldX, 0.016, b.centerWorldZ);
      this.dummy.updateMatrix();
      plazaInst.setMatrixAt(i, this.dummy.matrix);

      // 四隅のコーナー灯籠
      for (const sx of [-cornerOffset, cornerOffset]) {
        for (const sz of [-cornerOffset, cornerOffset]) {
          const lx = b.centerWorldX + sx;
          const lz = b.centerWorldZ + sz;
          this.dummy.position.set(lx, 0.78, lz);
          this.dummy.rotation.set(0, 0, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          poleInst.setMatrixAt(cornerIdx, this.dummy.matrix);

          this.dummy.position.set(lx, 1.72, lz);
          this.dummy.rotation.set(0, Math.PI * 0.25, 0);
          this.dummy.updateMatrix();
          headInst.setMatrixAt(cornerIdx, this.dummy.matrix);
          cornerIdx++;
        }
      }
    }

    groundInst.instanceMatrix.needsUpdate = true;
    if (groundInst.instanceColor) groundInst.instanceColor.needsUpdate = true;
    roadNsInst.instanceMatrix.needsUpdate = true;
    if (roadNsInst.instanceColor) roadNsInst.instanceColor.needsUpdate = true;
    roadEwInst.instanceMatrix.needsUpdate = true;
    if (roadEwInst.instanceColor) roadEwInst.instanceColor.needsUpdate = true;
    plazaInst.instanceMatrix.needsUpdate = true;
    poleInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;

    this.groundInstMesh = groundInst;
    this.rootGroup.add(groundInst, roadNsInst, roadEwInst, plazaInst, poleInst, headInst);
    this.ownedInstancedMeshes.push(groundInst, roadNsInst, roadEwInst, plazaInst, poleInst, headInst);
  }

  /**
   * 3×3内部の12共有境界に沿って時代別の低い境界柵を配置。
   * - 関所ゲートがある8境界：ゲート両脇の翼柵を固定配置（ゲート扉が開いて通過可能になる）
   * - 関所がない4ショートカット境界（1↔4, 1↔6, 1↔8, 2↔9）：両側エリアが解放された瞬間に中央の扉柵を自動で非表示＆開放！
   */
  private buildInternalBorderFences(): void {
    const id = this.era.id;
    const coordToArea = new Map<string, FrontierAreaIndex>();
    for (let k = 1; k <= FRONTIER_AREA_COUNT; k++) {
      const idx = k as FrontierAreaIndex;
      const c = FRONTIER_SPIRAL_COORDS[idx];
      coordToArea.set(`${c.col},${c.row}`, idx);
    }

    // 関所ゲートが置かれている共有境界ペア集合
    const gatedPairs = new Set<string>();
    const pairKey = (a: number, b: number): string => (a < b ? `${a}_${b}` : `${b}_${a}`);
    for (let k = 1; k <= 8; k++) {
      gatedPairs.add(pairKey(k, k + 1));
    }

    const borders: InternalBorderDef[] = [];
    const coords: readonly FrontierGridCoord[] = [-1, 0, 1];

    // 東西に隣接する6境界（境界線は南北に伸びる → rotY = Math.PI / 2）
    for (const row of coords) {
      for (const col of [-1, 0] as const) {
        const a = coordToArea.get(`${col},${row}`);
        const b = coordToArea.get(`${col + 1},${row}`);
        if (!a || !b) continue;
        borders.push({
          areaA: a,
          areaB: b,
          worldX: (col + 0.5) * FRONTIER_CELL_WORLD_SIZE,
          worldZ: row * FRONTIER_CELL_WORLD_SIZE,
          rotY: Math.PI / 2,
          hasGate: gatedPairs.has(pairKey(a, b)),
        });
      }
    }

    // 南北に隣接する6境界（境界線は東西に伸びる → rotY = 0）
    for (const col of coords) {
      for (const row of [-1, 0] as const) {
        const a = coordToArea.get(`${col},${row}`);
        const b = coordToArea.get(`${col},${row + 1}`);
        if (!a || !b) continue;
        borders.push({
          areaA: a,
          areaB: b,
          worldX: col * FRONTIER_CELL_WORLD_SIZE,
          worldZ: (row + 0.5) * FRONTIER_CELL_WORLD_SIZE,
          rotY: 0,
          hasGate: gatedPairs.has(pairKey(a, b)),
        });
      }
    }

    const fenceColor =
      id === 'jomon' ? 0x8b5a2e : id === 'edo' ? 0x5c4636 : id === 'meiji' ? 0xa64e3e : 0x3b5c7c;
    const postColor =
      id === 'jomon' ? 0x613a18 : id === 'edo' ? 0x343d4a : id === 'meiji' ? 0x2c3440 : 0xeef6ff;
    const accentColor =
      id === 'jomon' ? 0xdcb472 : id === 'edo' ? 0xe8dcc2 : id === 'meiji' ? 0xf2ebe0 : 0x4ef2ff;

    const railMat = this.palette.toon(`fr_bf_rail_${id}`, fenceColor);
    const postMat = this.palette.toon(`fr_bf_post_${id}`, postColor);
    const trimMat =
      id === 'reiwa'
        ? this.palette.basic('fr_bf_trim_reiwa', { color: accentColor })
        : this.palette.toon(`fr_bf_trim_${id}`, accentColor);

    // 翼柵（各境界の左右、長さ 8.3m：±2.85m〜±11.15m）を InstancedMesh 一括描画
    const wingLen = 8.3;
    const wingCenterOffset = 2.85 + wingLen * 0.5; // 7.0m
    const wingGeo = this.cachedGeo('fr_bf_wing_rail', () => new THREE.BoxGeometry(wingLen, 0.54, 0.24));
    const wingTopGeo = this.cachedGeo('fr_bf_wing_top', () => new THREE.BoxGeometry(wingLen + 0.1, 0.12, 0.3));
    const postGeo = this.cachedGeo('fr_bf_post', () => new THREE.BoxGeometry(0.32, 0.84, 0.32));

    const wingCount = borders.length * 2;
    const wingInst = new THREE.InstancedMesh(wingGeo, railMat, wingCount);
    const wingTopInst = new THREE.InstancedMesh(wingTopGeo, trimMat, wingCount);
    const postInst = new THREE.InstancedMesh(postGeo, postMat, borders.length * 6);
    wingInst.castShadow = true;
    wingInst.receiveShadow = true;

    let wIdx = 0;
    let pIdx = 0;

    // ショートカット境界の中央扉柵（幅 5.4m）ジオメトリ
    const doorRailGeo = this.cachedGeo('fr_bf_door_rail', () => new THREE.BoxGeometry(5.2, 0.56, 0.26));
    const doorTrimGeo = this.cachedGeo('fr_bf_door_trim', () => new THREE.BoxGeometry(5.3, 0.14, 0.32));

    for (const b of borders) {
      const cosR = Math.cos(b.rotY);
      const sinR = Math.sin(b.rotY);

      for (const side of [-1, 1]) {
        const localOff = side * wingCenterOffset;
        const wx = b.worldX + cosR * localOff;
        const wz = b.worldZ - sinR * localOff;

        this.dummy.position.set(wx, 0.3, wz);
        this.dummy.rotation.set(0, b.rotY, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        wingInst.setMatrixAt(wIdx, this.dummy.matrix);

        this.dummy.position.set(wx, 0.62, wz);
        this.dummy.updateMatrix();
        wingTopInst.setMatrixAt(wIdx, this.dummy.matrix);
        wIdx++;

        // 各翼柵に3本の支柱
        for (const pOff of [side * 2.9, side * 7.0, side * 11.1]) {
          const px = b.worldX + cosR * pOff;
          const pz = b.worldZ - sinR * pOff;
          this.dummy.position.set(px, 0.42, pz);
          this.dummy.rotation.set(0, b.rotY, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          postInst.setMatrixAt(pIdx++, this.dummy.matrix);
        }
      }

      // 関所がない共有境界には、両側解放時に自動で開く中央ショートカット扉柵を設置
      if (!b.hasGate) {
        const doorwayGroup = new THREE.Group();
        doorwayGroup.position.set(b.worldX, 0, b.worldZ);
        doorwayGroup.rotation.y = b.rotY;

        const bar = new THREE.Mesh(doorRailGeo, railMat);
        bar.position.y = 0.32;
        bar.castShadow = true;
        const cap = new THREE.Mesh(doorTrimGeo, trimMat);
        cap.position.y = 0.64;
        doorwayGroup.add(bar, cap);
        this.rootGroup.add(doorwayGroup);

        this.shortcutFences.push({
          areaA: b.areaA,
          areaB: b.areaB,
          doorwayGroup,
          worldX: b.worldX,
          worldZ: b.worldZ,
          opened: false,
        });
      }
    }

    wingInst.instanceMatrix.needsUpdate = true;
    wingTopInst.instanceMatrix.needsUpdate = true;
    postInst.instanceMatrix.needsUpdate = true;
    this.rootGroup.add(wingInst, wingTopInst, postInst);
    this.ownedInstancedMeshes.push(wingInst, wingTopInst, postInst);
  }

  /** 各エリアの3D村人NPCと頭上「💬 / ! / ✓」マーカー＆足元会話リングを構築 */
  private buildVillagerNpc(config: FrontierZoneConfig, wx: number, wz: number): VillagerRuntime {
    const grp = new THREE.Group();
    grp.position.set(wx, 0, wz);
    grp.rotation.y = config.villager.localX > 0 ? -0.55 : 0.55;

    const id = this.era.id;

    // 足元ドロップシャドウ
    const shadowGeo = this.cachedGeo('fr_npc_shadow', () => {
      const g = new THREE.CircleGeometry(0.48, 16);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const shadowMat = this.palette.basic('fr_npc_shadow_mat', {
      color: 0x162432,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.04;
    grp.add(shadow);

    // 話しかけ範囲を示す足元リング
    const ringGeo = this.cachedGeo('fr_npc_talk_ring', () => {
      const g = new THREE.RingGeometry(0.72, 0.94, 24);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffdf58,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.y = 0.045;
    grp.add(ringMesh);

    const tunicMat = this.palette.toon(`fr_vil_robe_${config.id}`, config.villager.robeColor);
    const accentMat = this.palette.toon(`fr_vil_acc_${config.id}`, config.villager.accentColor);
    const skinMat = this.palette.toon('fr_npc_skin', 0xffdec2);
    const hairMat = this.palette.toon('fr_npc_hair', id === 'reiwa' ? 0x38e8ff : 0x2b2320);

    const body = new THREE.Mesh(
      this.cachedGeo('fr_npc_body', () => new THREE.CylinderGeometry(0.24, 0.36, 0.8, 10)),
      tunicMat
    );
    body.position.y = 0.44;
    body.castShadow = true;

    const sash = new THREE.Mesh(
      this.cachedGeo('fr_npc_sash', () => new THREE.CylinderGeometry(0.29, 0.31, 0.16, 10)),
      accentMat
    );
    sash.position.y = 0.56;

    const head = new THREE.Mesh(
      this.cachedGeo('fr_npc_head', () => new THREE.SphereGeometry(0.3, 12, 10)),
      skinMat
    );
    head.position.y = 1.06;
    head.castShadow = true;

    const hat = new THREE.Mesh(
      this.cachedGeo('fr_npc_hat', () => new THREE.ConeGeometry(0.36, 0.3, 10)),
      id === 'jomon' ? accentMat : hairMat
    );
    hat.position.y = 1.35;
    hat.castShadow = true;

    const armMesh = new THREE.Mesh(
      this.cachedGeo('fr_npc_arm', () => new THREE.CapsuleGeometry(0.08, 0.32, 4, 6)),
      tunicMat
    );
    armMesh.position.set(0.35, 0.72, 0.08);
    armMesh.rotation.z = -0.5;
    armMesh.castShadow = true;

    const leftArm = new THREE.Mesh(
      this.cachedGeo('fr_npc_arm', () => new THREE.CapsuleGeometry(0.08, 0.32, 4, 6)),
      tunicMat
    );
    leftArm.position.set(-0.33, 0.56, 0);
    leftArm.rotation.z = 0.25;

    grp.add(body, sash, head, hat, armMesh, leftArm);

    // 頭上RPGマーカー（! / 💬 / ✓）
    const markerCanvas = document.createElement('canvas');
    markerCanvas.width = 128;
    markerCanvas.height = 128;
    const markerTex = this.trackTex(new THREE.CanvasTexture(markerCanvas));
    markerTex.colorSpace = THREE.SRGBColorSpace;
    const markerMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: markerTex,
        transparent: true,
        depthTest: false,
      })
    );
    const markerSprite = new THREE.Sprite(markerMat);
    markerSprite.position.set(0, 2.15, 0);
    markerSprite.scale.set(1.02, 1.02, 1);
    markerSprite.renderOrder = 16;
    grp.add(markerSprite);

    this.drawVillagerMarker(markerCanvas, markerTex, 'chat');
    this.rootGroup.add(grp);

    return {
      worldX: wx,
      worldZ: wz,
      group: grp,
      armMesh,
      ringMesh,
      ringMat,
      markerSprite,
      markerMat,
      markerTex,
      markerCanvas,
      markerMode: 'chat',
    };
  }

  private drawVillagerMarker(
    canvas: HTMLCanvasElement,
    tex: THREE.CanvasTexture,
    mode: VillagerMarkerMode
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 128, 128);

    const bgColor = mode === 'active_new' ? '#ffcf38' : mode === 'talked' ? '#22c55e' : '#f8fafc';
    const textColor = mode === 'active_new' ? '#5e2404' : mode === 'talked' ? '#ffffff' : '#1e3a5f';
    const symbol = mode === 'active_new' ? '!' : mode === 'talked' ? '✓' : '💬';

    ctx.save();
    ctx.shadowColor = 'rgba(18, 14, 6, 0.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.arc(64, 62, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(64, 62, 46, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font =
      mode === 'chat'
        ? '900 50px "Segoe UI Emoji", "Hiragino Kaku Gothic ProN", sans-serif'
        : '900 66px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textColor;
    ctx.fillText(symbol, 64, 65);
    tex.needsUpdate = true;
  }

  /** エリアごとの歴史イベントを象徴する3Dランドマーク・モニュメントを構築（エリア2..8） */
  private buildIncidentLandmark(config: FrontierZoneConfig, wx: number, wz: number): THREE.Object3D | undefined {
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    const id = this.era.id;
    const variant = config.zoneIndex % 4;
    const priMat = this.palette.toon(
      `fr_lm_p_${id}_${variant}`,
      id === 'jomon' ? 0x7b5838 : id === 'edo' ? 0x8f9aa4 : id === 'meiji' ? 0xb85240 : 0xf0f7ff
    );
    const secMat = this.palette.toon(`fr_lm_s_${config.id}`, config.accentColor);
    const glowMat = this.palette.basic(`fr_lm_g_${config.id}`, {
      color: id === 'reiwa' ? 0x4ef2ff : 0xffe478,
    });

    const base = new THREE.Mesh(
      this.cachedGeo('fr_lm_base', () => new THREE.CylinderGeometry(0.75, 0.92, 0.34, 8)),
      this.palette.toon(`fr_lm_stone_${id}`, id === 'reiwa' ? 0x263a52 : 0x7e8792)
    );
    base.position.y = 0.17;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    let spinner: THREE.Object3D | undefined;

    if (id === 'jomon') {
      if (variant === 0) {
        const stone = new THREE.Mesh(
          this.cachedGeo('fr_lm_j_mono', () => new THREE.CylinderGeometry(0.28, 0.48, 2.25, 6)),
          priMat
        );
        stone.position.y = 1.38;
        stone.castShadow = true;
        const crest = new THREE.Mesh(
          this.cachedGeo('fr_lm_j_ring', () => new THREE.TorusGeometry(0.32, 0.08, 8, 16)),
          secMat
        );
        crest.position.y = 2.65;
        spinner = crest;
        g.add(stone, crest);
      } else if (variant === 1) {
        const pot = new THREE.Mesh(
          this.cachedGeo('fr_lm_j_pot', () => new THREE.CylinderGeometry(0.56, 0.32, 1.35, 10)),
          this.palette.toon('fr_lm_j_clay', 0xb86238)
        );
        pot.position.y = 0.98;
        pot.castShadow = true;
        const rim = new THREE.Mesh(
          this.cachedGeo('fr_lm_j_rim', () => new THREE.TorusGeometry(0.54, 0.09, 8, 16)),
          secMat
        );
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 1.65;
        g.add(pot, rim);
      } else if (variant === 2) {
        const pole = new THREE.Mesh(
          this.cachedGeo('fr_lm_j_pole', () => new THREE.CylinderGeometry(0.24, 0.3, 2.35, 8)),
          priMat
        );
        pole.position.y = 1.45;
        pole.castShadow = true;
        const wing = new THREE.Mesh(
          this.cachedGeo('fr_lm_j_wing', () => new THREE.BoxGeometry(1.55, 0.24, 0.24)),
          secMat
        );
        wing.position.y = 2.15;
        g.add(pole, wing);
      } else {
        const pillar = new THREE.Mesh(
          this.cachedGeo('fr_lm_j_pil', () => new THREE.BoxGeometry(0.58, 1.6, 0.58)),
          priMat
        );
        pillar.position.y = 1.08;
        pillar.castShadow = true;
        const orb = new THREE.Mesh(
          this.cachedGeo('fr_lm_j_orb', () => new THREE.OctahedronGeometry(0.36, 0)),
          glowMat
        );
        orb.position.y = 2.3;
        spinner = orb;
        g.add(pillar, orb);
      }
    } else if (id === 'edo') {
      if (variant === 0 || variant === 2) {
        const board = new THREE.Mesh(
          this.cachedGeo('fr_lm_e_board', () => new THREE.BoxGeometry(1.38, 1.05, 0.22)),
          this.palette.toon('fr_lm_e_wood', 0x7c4e28)
        );
        board.position.y = 1.45;
        board.castShadow = true;
        const roof = new THREE.Mesh(
          this.cachedGeo('fr_lm_e_roof', () => new THREE.ConeGeometry(1.05, 0.55, 4)),
          this.palette.toon('fr_lm_e_tile', 0x303946)
        );
        roof.rotation.y = Math.PI / 4;
        roof.position.y = 2.22;
        g.add(board, roof);
      } else {
        const shaft = new THREE.Mesh(
          this.cachedGeo('fr_lm_e_shaft', () => new THREE.CylinderGeometry(0.18, 0.26, 1.6, 8)),
          priMat
        );
        shaft.position.y = 1.05;
        shaft.castShadow = true;
        const lantern = new THREE.Mesh(
          this.cachedGeo('fr_lm_e_lamp', () => new THREE.BoxGeometry(0.52, 0.5, 0.52)),
          glowMat
        );
        lantern.position.y = 2.02;
        const cap = new THREE.Mesh(
          this.cachedGeo('fr_lm_e_cap', () => new THREE.ConeGeometry(0.62, 0.42, 4)),
          secMat
        );
        cap.rotation.y = Math.PI / 4;
        cap.position.y = 2.48;
        g.add(shaft, lantern, cap);
      }
    } else if (id === 'meiji') {
      if (variant === 0 || variant === 2) {
        const tower = new THREE.Mesh(
          this.cachedGeo('fr_lm_m_tower', () => new THREE.BoxGeometry(0.86, 2.25, 0.86)),
          priMat
        );
        tower.position.y = 1.42;
        tower.castShadow = true;
        const dial = new THREE.Mesh(
          this.cachedGeo('fr_lm_m_dial', () => new THREE.CylinderGeometry(0.32, 0.32, 0.92, 12)),
          glowMat
        );
        dial.rotation.x = Math.PI / 2;
        dial.position.y = 2.05;
        const spire = new THREE.Mesh(
          this.cachedGeo('fr_lm_m_spire', () => new THREE.ConeGeometry(0.66, 0.72, 4)),
          this.palette.toon('fr_lm_m_copper', 0x3b8f82)
        );
        spire.rotation.y = Math.PI / 4;
        spire.position.y = 2.86;
        g.add(tower, dial, spire);
      } else {
        const col = new THREE.Mesh(
          this.cachedGeo('fr_lm_m_col', () => new THREE.CylinderGeometry(0.24, 0.34, 1.5, 8)),
          this.palette.toon('fr_lm_m_iron', 0x364150)
        );
        col.position.y = 1.02;
        col.castShadow = true;
        const gear = new THREE.Mesh(
          this.cachedGeo('fr_lm_m_gear', () => new THREE.TorusGeometry(0.56, 0.12, 8, 14)),
          secMat
        );
        gear.position.y = 2.18;
        spinner = gear;
        g.add(col, gear);
      }
    } else {
      const pylon = new THREE.Mesh(
        this.cachedGeo('fr_lm_r_pylon', () => new THREE.CylinderGeometry(0.22, 0.36, 1.9, 8)),
        priMat
      );
      pylon.position.y = 1.24;
      pylon.castShadow = true;
      const ring = new THREE.Mesh(
        this.cachedGeo('fr_lm_r_ring', () => new THREE.TorusGeometry(0.62, 0.07, 8, 22)),
        glowMat
      );
      ring.position.y = 2.42;
      spinner = ring;
      g.add(pylon, ring);
    }

    this.rootGroup.add(g);
    return spinner;
  }

  /**
   * 時代・エリアごとの3Dモニュメンタル関所ゲートを構築
   * - (bounds.gateWorldX, 0, bounds.gateWorldZ) に配置し、bounds.gateRotY（南北=0 / 東西=PI/2）で正確に回転
   * - 投資パッドは現エリア内側（getGateInwardOffset）へ独立配置し、どの方向からでも直感的に納品可能
   */
  private buildGate(config: FrontierZoneConfig, bounds: FrontierZoneGridBounds): GateRuntime {
    const g = new THREE.Group();
    g.position.set(bounds.gateWorldX, 0, bounds.gateWorldZ);
    g.rotation.y = bounds.gateRotY;

    const style = config.gateStyle;
    const isGrand = config.zoneIndex === FRONTIER_AREA_COUNT;
    const isMid = config.zoneIndex >= 5 && !isGrand;
    const pillarH = isGrand ? 5.4 : isMid ? 4.4 : 3.85;
    const gateHalfW = isGrand ? 2.85 : 2.45;
    const styleInfo = this.getGatePaletteColors(style, config.accentColor);

    const primaryMat = this.palette.toon(`fr_g_pri_${style}`, styleInfo.primary);
    const secondaryMat = this.palette.toon(`fr_g_sec_${style}`, styleInfo.secondary);
    const accentMat =
      this.era.id === 'reiwa' || isGrand
        ? this.palette.basic(`fr_g_acc_glow_${style}_${isGrand ? 'g' : 'n'}`, {
            color: isGrand ? 0xffe46b : styleInfo.accent,
          })
        : this.palette.toon(`fr_g_acc_${style}`, styleInfo.accent);
    const doorMat = this.palette.toon(`fr_g_door_${style}`, styleInfo.door);

    // 1. 左右の重厚な門柱＆基壇
    const baseGeo = this.cachedGeo('fr_gate_base', () => new THREE.BoxGeometry(1.15, 0.65, 1.15));
    const colGeo = this.cachedGeo(
      `fr_gate_col_${pillarH.toFixed(1)}`,
      () =>
        this.era.id === 'meiji' || this.era.id === 'reiwa'
          ? new THREE.BoxGeometry(0.76, pillarH, 0.76)
          : new THREE.CylinderGeometry(0.32, 0.44, pillarH, 8)
    );
    for (const sx of [-gateHalfW, gateHalfW]) {
      const base = new THREE.Mesh(baseGeo, secondaryMat);
      base.position.set(sx, 0.32, 0);
      base.castShadow = true;
      base.receiveShadow = true;
      const col = new THREE.Mesh(colGeo, primaryMat);
      col.position.set(sx, pillarH * 0.5 + 0.25, 0);
      col.castShadow = true;
      g.add(base, col);

      const capGeo = this.cachedGeo('fr_gate_cap', () => new THREE.OctahedronGeometry(0.36, 0));
      const cap = new THREE.Mesh(capGeo, accentMat);
      cap.position.set(sx, pillarH + 0.62, 0);
      g.add(cap);
    }

    // 2. ゲート上部の時代別アーチ・屋根・エリア9時代ワープリング
    let stargateSpinner: THREE.Object3D | undefined;
    let secondarySpinner: THREE.Object3D | undefined;
    const beamGeo = this.cachedGeo(
      `fr_gate_beam_${gateHalfW.toFixed(1)}`,
      () => new THREE.BoxGeometry(gateHalfW * 2 + 1.8, 0.54, 0.84)
    );
    const mainBeam = new THREE.Mesh(beamGeo, primaryMat);
    mainBeam.position.set(0, pillarH + 0.12, 0);
    mainBeam.castShadow = true;
    g.add(mainBeam);

    if (style.startsWith('jomon')) {
      const upperBeam = new THREE.Mesh(
        this.cachedGeo(`fr_jomon_top_${gateHalfW.toFixed(1)}`, () => new THREE.BoxGeometry(gateHalfW * 2 + 2.4, 0.32, 0.66)),
        secondaryMat
      );
      upperBeam.position.set(0, pillarH + 0.56, 0);
      g.add(upperBeam);
    } else if (style.startsWith('edo')) {
      const roof = new THREE.Mesh(
        this.cachedGeo(`fr_edo_roof_${gateHalfW.toFixed(1)}`, () => new THREE.ConeGeometry(gateHalfW + 1.8, 1.38, 4)),
        secondaryMat
      );
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.2, 1, 0.48);
      roof.position.set(0, pillarH + 0.96, 0);
      roof.castShadow = true;
      g.add(roof);
      if (isGrand) {
        const shachiGeo = this.cachedGeo('fr_edo_shachi', () => new THREE.ConeGeometry(0.24, 0.78, 6));
        for (const sx of [-1.5, 1.5]) {
          const sh = new THREE.Mesh(shachiGeo, accentMat);
          sh.position.set(sx, pillarH + 1.76, 0);
          sh.rotation.z = sx < 0 ? 0.22 : -0.22;
          g.add(sh);
        }
      }
    } else if (style.startsWith('meiji')) {
      const keystone = new THREE.Mesh(
        this.cachedGeo('fr_meiji_key', () => new THREE.BoxGeometry(1.25, 0.92, 0.96)),
        secondaryMat
      );
      keystone.position.set(0, pillarH + 0.28, 0);
      g.add(keystone);
      if (isGrand) {
        const dome = new THREE.Mesh(
          this.cachedGeo('fr_meiji_dome', () => new THREE.SphereGeometry(1.42, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55)),
          this.palette.toon('fr_meiji_copper', 0x3b8f82)
        );
        dome.position.set(0, pillarH + 0.55, 0);
        g.add(dome);
      }
    } else {
      const neonBar = new THREE.Mesh(
        this.cachedGeo(`fr_reiwa_bar_${gateHalfW.toFixed(1)}`, () => new THREE.BoxGeometry(gateHalfW * 2 + 1.2, 0.16, 0.92)),
        accentMat
      );
      neonBar.position.set(0, pillarH - 0.12, 0);
      g.add(neonBar);
      if (!isGrand) {
        const holoRing = new THREE.Mesh(
          this.cachedGeo('fr_reiwa_ring_mid', () => new THREE.TorusGeometry(0.85, 0.1, 10, 24)),
          accentMat
        );
        holoRing.position.set(0, pillarH + 1.05, 0);
        g.add(holoRing);
        stargateSpinner = holoRing;
      }
    }

    // エリア9限定：全時代共通の壮大な「時代ワープ祭壇」二重回転リング
    if (isGrand) {
      const outerWarpRing = new THREE.Mesh(
        this.cachedGeo('fr_grand_warp_outer', () => new THREE.TorusGeometry(1.65, 0.14, 10, 28)),
        accentMat
      );
      outerWarpRing.position.set(0, pillarH + 1.85, 0);
      const innerWarpRing = new THREE.Mesh(
        this.cachedGeo('fr_grand_warp_inner', () => new THREE.TorusGeometry(1.12, 0.09, 8, 24)),
        this.palette.basic('fr_grand_warp_cyan', { color: 0x52f4ff })
      );
      innerWarpRing.position.set(0, pillarH + 1.85, 0);
      g.add(outerWarpRing, innerWarpRing);
      stargateSpinner = outerWarpRing;
      secondarySpinner = innerWarpRing;
    }

    // 3. 左右の開閉扉パネル（解放時に外へスライド開放）
    const doorW = gateHalfW - 0.38;
    const doorH = pillarH - 0.45;
    const doorGeo = this.cachedGeo(`fr_door_${doorW.toFixed(1)}_${doorH.toFixed(1)}`, () => new THREE.BoxGeometry(doorW, doorH, 0.24));
    const bandGeo = this.cachedGeo(`fr_door_band_${doorW.toFixed(1)}`, () => new THREE.BoxGeometry(doorW * 0.92, 0.18, 0.3));
    const leftDoor = new THREE.Group();
    const rightDoor = new THREE.Group();
    const closedOffset = doorW * 0.5 + 0.04;
    const openOffset = gateHalfW + doorW * 0.45;
    leftDoor.position.set(-closedOffset, doorH * 0.5 + 0.05, 0);
    rightDoor.position.set(closedOffset, doorH * 0.5 + 0.05, 0);

    for (const dGrp of [leftDoor, rightDoor]) {
      const panel = new THREE.Mesh(doorGeo, doorMat);
      panel.castShadow = true;
      const bandTop = new THREE.Mesh(bandGeo, accentMat);
      bandTop.position.y = doorH * 0.24;
      const bandBot = new THREE.Mesh(bandGeo, accentMat);
      bandBot.position.y = -doorH * 0.22;
      dGrp.add(panel, bandTop, bandBot);
    }
    g.add(leftDoor, rightDoor);

    // 4. 封印エネルギーバリア（未解放時のみ発光表示）
    const sealGeo = this.cachedGeo(`fr_seal_${gateHalfW.toFixed(1)}_${doorH.toFixed(1)}`, () => new THREE.PlaneGeometry(gateHalfW * 1.9, doorH));
    const sealMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: isGrand ? 0xffdf5a : config.accentColor,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const sealMesh = new THREE.Mesh(sealGeo, sealMat);
    sealMesh.position.set(0, doorH * 0.5 + 0.05, 0);
    sealMesh.renderOrder = 5;
    g.add(sealMesh);

    // 5. 関所解放時の祝福ライトピラー
    const pillarGeo = this.cachedGeo('fr_unlock_pillar', () => new THREE.CylinderGeometry(1.15, 1.9, 17, 16, 1, true));
    const pillarMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: isGrand ? 0x56f4ff : 0xfff08a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const pillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
    pillarMesh.position.set(0, 8.5, 0);
    pillarMesh.visible = false;
    pillarMesh.renderOrder = 7;
    g.add(pillarMesh);

    // 6. 関所手前（現エリア内側）の納品・投資パッド
    const inward = getGateInwardOffset(bounds.gateEdge);
    const padWorldX = bounds.gateWorldX + inward.dx;
    const padWorldZ = bounds.gateWorldZ + inward.dz;
    const padGroup = new THREE.Group();
    padGroup.position.set(padWorldX, 0.045, padWorldZ);
    const padRingGeo = this.cachedGeo('fr_gate_pad_ring', () => {
      const rg = new THREE.RingGeometry(1.18, 1.48, 28);
      rg.rotateX(-Math.PI / 2);
      return rg;
    });
    const padRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: isGrand ? 0x52f4ff : 0xffe478,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const padRingMesh = new THREE.Mesh(padRingGeo, padRingMat);
    const padFillGeo = this.cachedGeo('fr_gate_pad_fill', () => {
      const cg = new THREE.CircleGeometry(1.15, 24);
      cg.rotateX(-Math.PI / 2);
      return cg;
    });
    const padFillMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x52ff98,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      })
    );
    const padProgressMesh = new THREE.Mesh(padFillGeo, padFillMat);
    padProgressMesh.position.y = 0.01;
    padProgressMesh.scale.set(0.01, 1, 0.01);
    padGroup.add(padRingMesh, padProgressMesh);
    this.rootGroup.add(padGroup);

    // 7. 関所頭上の高コントラストCanvasバッジ
    const badgeCanvas = document.createElement('canvas');
    badgeCanvas.width = 640;
    badgeCanvas.height = 256;
    const badgeTexture = this.trackTex(new THREE.CanvasTexture(badgeCanvas));
    badgeTexture.colorSpace = THREE.SRGBColorSpace;
    const badgeMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: badgeTexture,
        transparent: true,
        depthTest: false,
      })
    );
    const badgeSprite = new THREE.Sprite(badgeMat);
    badgeSprite.position.set(0, pillarH + (isGrand ? 3.5 : 2.35), 0);
    badgeSprite.scale.set(4.5, 1.8, 1);
    badgeSprite.renderOrder = 14;
    g.add(badgeSprite);

    this.rootGroup.add(g);

    return {
      group: g,
      leftDoor,
      rightDoor,
      doorClosedOffsetX: closedOffset,
      doorOpenOffsetX: openOffset,
      sealMesh,
      sealMat,
      pillarMesh,
      pillarMat,
      pillarTimer: 0,
      padGroup,
      padWorldX,
      padWorldZ,
      padRingMesh,
      padProgressMesh,
      badgeCanvas,
      badgeTexture,
      badgeSprite,
      openProgress: 0,
      stargateSpinner,
      secondarySpinner,
    };
  }

  /** 時代別の3D宝箱（開閉フタ＋キラキラダイヤ＋発光リング）を構築 */
  private buildChest(def: FrontierChestDef, zoneIndex: FrontierAreaIndex, wx: number, wz: number): ChestRuntime {
    const id = this.era.id;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    const bodyColor =
      id === 'jomon' ? 0x9c5e2c : id === 'edo' ? 0x26262e : id === 'meiji' ? 0x5c4234 : 0xeef6ff;
    const trimColor = id === 'reiwa' ? 0x38eeff : 0xffcf40;

    const bodyMat = this.palette.toon(`fr_chest_body_${id}`, bodyColor);
    const trimMat =
      id === 'reiwa'
        ? this.palette.basic('fr_chest_trim_reiwa', { color: trimColor })
        : this.palette.toon(`fr_chest_trim_${id}`, trimColor, 0xffaa00, 0.25);

    const ringGeo = this.cachedGeo('fr_chest_ring', () => {
      const rg = new THREE.RingGeometry(0.68, 0.92, 24);
      rg.rotateX(-Math.PI / 2);
      return rg;
    });
    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: id === 'reiwa' ? 0x42f0ff : 0xffe066,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.y = 0.04;
    g.add(ringMesh);

    const baseMesh = new THREE.Mesh(
      this.cachedGeo('fr_chest_base', () => new THREE.BoxGeometry(1.12, 0.56, 0.78)),
      bodyMat
    );
    baseMesh.position.y = 0.3;
    baseMesh.castShadow = true;
    const claspMesh = new THREE.Mesh(
      this.cachedGeo('fr_chest_clasp', () => new THREE.BoxGeometry(0.22, 0.24, 0.84)),
      trimMat
    );
    claspMesh.position.y = 0.5;
    g.add(baseMesh, claspMesh);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.58, -0.39);
    const lidMesh = new THREE.Mesh(
      this.cachedGeo('fr_chest_lid', () => new THREE.BoxGeometry(1.16, 0.28, 0.82)),
      bodyMat
    );
    lidMesh.position.set(0, 0.14, 0.39);
    lidMesh.castShadow = true;
    const lidBand = new THREE.Mesh(
      this.cachedGeo('fr_chest_band', () => new THREE.BoxGeometry(1.2, 0.1, 0.86)),
      trimMat
    );
    lidBand.position.set(0, 0.26, 0.39);
    lidPivot.add(lidMesh, lidBand);
    g.add(lidPivot);

    const sparkleMesh = new THREE.Mesh(
      this.cachedGeo('fr_chest_sparkle', () => new THREE.OctahedronGeometry(0.24, 0)),
      this.palette.basic(`fr_chest_sp_${id}`, { color: id === 'reiwa' ? 0x62f4ff : 0xfff07a })
    );
    sparkleMesh.position.set(0, 1.48, 0);
    g.add(sparkleMesh);

    this.rootGroup.add(g);

    return {
      def,
      zoneIndex,
      worldX: wx,
      worldZ: wz,
      opened: false,
      openProgress: 0,
      group: g,
      lidPivot,
      sparkleMesh,
      ringMesh,
    };
  }

  /** 単一特産リソース採取ノード（イノシシ・大杉・鮮魚・桑繭・太陽光セル・歴史特産品を専用ローポリ造形で構築） */
  private buildResourceNode(
    def: FrontierNodeDef,
    zoneId: string,
    zoneIndex: FrontierAreaIndex,
    wx: number,
    wz: number,
    phaseOffset: number
  ): ResourceNodeRuntime {
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    const itemDef = ITEM_DEFS[def.itemId];
    const auraColor = itemDef.primaryColor;

    // 地面の発光オーラリング＆リスポーン進捗円
    const ringGeo = this.cachedGeo('fr_node_ring', () => {
      const rg = new THREE.RingGeometry(0.84, 1.06, 22);
      rg.rotateX(-Math.PI / 2);
      return rg;
    });
    const auraMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: auraColor,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const auraRingMesh = new THREE.Mesh(ringGeo, auraMat);
    auraRingMesh.position.y = 0.04;
    g.add(auraRingMesh);

    const cdGeo = this.cachedGeo('fr_node_cd', () => {
      const cg = new THREE.CircleGeometry(0.8, 18);
      cg.rotateX(-Math.PI / 2);
      return cg;
    });
    const cdMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    const cooldownFillMesh = new THREE.Mesh(cdGeo, cdMat);
    cooldownFillMesh.position.y = 0.036;
    cooldownFillMesh.visible = false;
    g.add(cooldownFillMesh);

    const visualGroup = new THREE.Group();
    const priMat = this.palette.toon(`fr_node_p_${def.itemId}`, itemDef.primaryColor, itemDef.primaryColor, 0.16);
    const secMat = this.palette.toon(`fr_node_s_${def.itemId}`, itemDef.secondaryColor);
    const goldMat = this.palette.toon('fr_node_gold', 0xffd84a, 0xffaa00, 0.28);

    const isWanderingBoar = def.itemId === 'raw_meat' || def.kind === 'wild_hunt';

    if (isWanderingBoar) {
      // 生き生きと動き回る3Dイノシシ（胴体・頭・鼻先・白い牙・4本の足・たてがみ）
      const furMat = this.palette.toon('fr_n_boar_fur', 0x8b4d26);
      const darkFurMat = this.palette.toon('fr_n_boar_dark', 0x5c3015);
      const snoutMat = this.palette.toon('fr_n_boar_snout', 0xe29b82);
      const tuskMat = this.palette.toon('fr_n_boar_tusk', 0xfff8e6);

      const body = new THREE.Mesh(
        this.cachedGeo('fr_n_boar_b', () => new THREE.BoxGeometry(1.18, 0.68, 0.72)),
        furMat
      );
      body.position.y = 0.62;
      body.castShadow = true;

      const mane = new THREE.Mesh(
        this.cachedGeo('fr_n_boar_mane', () => new THREE.BoxGeometry(0.86, 0.18, 0.26)),
        darkFurMat
      );
      mane.position.set(0.08, 0.98, 0);

      const head = new THREE.Mesh(
        this.cachedGeo('fr_n_boar_h', () => new THREE.BoxGeometry(0.48, 0.46, 0.54)),
        darkFurMat
      );
      head.position.set(0.7, 0.64, 0);
      head.castShadow = true;

      const snout = new THREE.Mesh(
        this.cachedGeo('fr_n_boar_sn', () => new THREE.BoxGeometry(0.22, 0.24, 0.34)),
        snoutMat
      );
      snout.position.set(0.98, 0.58, 0);

      const tuskGeo = this.cachedGeo('fr_n_boar_tk', () => new THREE.ConeGeometry(0.055, 0.24, 5));
      for (const tz of [-0.16, 0.16]) {
        const tusk = new THREE.Mesh(tuskGeo, tuskMat);
        tusk.position.set(0.96, 0.64, tz);
        tusk.rotation.z = -0.45;
        visualGroup.add(tusk);
      }

      const legGeo = this.cachedGeo('fr_n_boar_leg', () => new THREE.BoxGeometry(0.16, 0.36, 0.16));
      for (const [lx, lz] of [
        [-0.36, -0.22],
        [-0.36, 0.22],
        [0.36, -0.22],
        [0.36, 0.22],
      ] as readonly [number, number][]) {
        const leg = new THREE.Mesh(legGeo, darkFurMat);
        leg.position.set(lx, 0.18, lz);
        visualGroup.add(leg);
      }

      visualGroup.add(body, mane, head, snout);
    } else if (def.itemId === 'log' || def.kind === 'ancient_tree') {
      // 背の高い3D大杉（3段の豊かな深緑の樹冠＋太い幹）
      const trunk = new THREE.Mesh(
        this.cachedGeo('fr_n_cedar_tr', () => new THREE.CylinderGeometry(0.24, 0.38, 1.55, 8)),
        this.palette.toon('fr_n_tree_bark', 0x6b3e1d)
      );
      trunk.position.y = 0.78;
      trunk.castShadow = true;
      const leafDark = this.palette.toon('fr_n_cedar_d', 0x2e8c3a);
      const leafMid = this.palette.toon('fr_n_cedar_m', 0x3eb848);
      const leafTop = this.palette.toon('fr_n_cedar_t', 0x5ed45c);

      const c1 = new THREE.Mesh(this.cachedGeo('fr_n_cedar_c1', () => new THREE.ConeGeometry(1.18, 1.45, 8)), leafDark);
      c1.position.y = 1.85;
      c1.castShadow = true;
      const c2 = new THREE.Mesh(this.cachedGeo('fr_n_cedar_c2', () => new THREE.ConeGeometry(0.9, 1.35, 8)), leafMid);
      c2.position.y = 2.68;
      c2.castShadow = true;
      const c3 = new THREE.Mesh(this.cachedGeo('fr_n_cedar_c3', () => new THREE.ConeGeometry(0.58, 1.1, 8)), leafTop);
      c3.position.y = 3.4;
      visualGroup.add(trunk, c1, c2, c3);
    } else if (def.itemId === 'fish') {
      // 江戸・縄文の鮮魚釣り堀ノード（青い水盤＋跳ねる魚）
      const pond = new THREE.Mesh(
        this.cachedGeo('fr_n_fish_pond', () => new THREE.CylinderGeometry(0.86, 0.94, 0.18, 14)),
        this.palette.basic('fr_n_fish_water', { color: 0x38bdf8, transparent: true, opacity: 0.84 })
      );
      pond.position.y = 0.1;
      const fishBody = new THREE.Mesh(
        this.cachedGeo('fr_n_fish_body', () => new THREE.SphereGeometry(0.32, 10, 8)),
        priMat
      );
      fishBody.scale.set(1.55, 0.78, 0.56);
      fishBody.position.set(0, 0.78, 0);
      fishBody.rotation.z = 0.25;
      fishBody.castShadow = true;
      const tail = new THREE.Mesh(
        this.cachedGeo('fr_n_fish_tail', () => new THREE.ConeGeometry(0.24, 0.34, 4)),
        secMat
      );
      tail.position.set(-0.5, 0.68, 0);
      tail.rotation.z = -Math.PI * 0.45;
      visualGroup.add(pond, fishBody, tail);
    } else if (def.itemId === 'cocoon') {
      // 明治の桑畑＆白銀の繭ノード
      const bush = new THREE.Mesh(
        this.cachedGeo('fr_n_coc_bush', () => new THREE.DodecahedronGeometry(0.68, 0)),
        this.palette.toon('fr_n_coc_leaf', 0x4fb848)
      );
      bush.position.y = 0.48;
      bush.scale.set(1.18, 0.72, 1.18);
      bush.castShadow = true;
      const cocGeo = this.cachedGeo('fr_n_coc_pod', () => new THREE.CapsuleGeometry(0.16, 0.24, 4, 8));
      const cocMat = this.palette.toon('fr_n_coc_white', 0xfff8e6, 0xffe8a3, 0.22);
      for (const [cx, cy, cz] of [[-0.28, 0.94, 0.16], [0.28, 0.9, -0.14], [0, 1.12, 0]] as const) {
        const pod = new THREE.Mesh(cocGeo, cocMat);
        pod.position.set(cx, cy, cz);
        pod.rotation.z = cx * 0.9;
        visualGroup.add(pod);
      }
      visualGroup.add(bush);
    } else if (def.itemId === 'energy_cell') {
      // 令和のクリーン太陽光エネルギーセルノード
      const base = new THREE.Mesh(
        this.cachedGeo('fr_n_en_base', () => new THREE.CylinderGeometry(0.56, 0.68, 0.32, 8)),
        this.palette.toon('fr_n_en_alloy', 0x263a52)
      );
      base.position.y = 0.16;
      const core = new THREE.Mesh(
        this.cachedGeo('fr_n_en_core', () => new THREE.CylinderGeometry(0.32, 0.32, 1.05, 10)),
        this.palette.basic('fr_n_en_glow', { color: itemDef.primaryColor })
      );
      core.position.y = 0.85;
      const halo = new THREE.Mesh(
        this.cachedGeo('fr_n_en_halo', () => new THREE.TorusGeometry(0.54, 0.06, 8, 18)),
        this.palette.basic('fr_n_en_ring', { color: 0x54f4ff })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.88;
      visualGroup.add(base, core, halo);
    } else if (def.itemId === 'clay_pot') {
      const mound = new THREE.Mesh(
        this.cachedGeo('fr_n_clay_mound', () => new THREE.CylinderGeometry(0.66, 0.86, 0.42, 9)),
        secMat
      );
      mound.position.y = 0.21;
      const vessel = new THREE.Mesh(
        this.cachedGeo('fr_n_clay_pot', () => new THREE.CylinderGeometry(0.42, 0.26, 0.88, 9)),
        priMat
      );
      vessel.position.y = 0.82;
      vessel.castShadow = true;
      const rim = new THREE.Mesh(
        this.cachedGeo('fr_n_clay_rim', () => new THREE.TorusGeometry(0.41, 0.07, 6, 14)),
        goldMat
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 1.24;
      visualGroup.add(mound, vessel, rim);
    } else if (def.itemId === 'obsidian') {
      const baseRock = new THREE.Mesh(
        this.cachedGeo('fr_n_obs_base', () => new THREE.DodecahedronGeometry(0.7, 0)),
        this.palette.toon('fr_n_obs_rock', 0x2c2838)
      );
      baseRock.position.y = 0.46;
      baseRock.scale.set(1.15, 0.72, 1.05);
      const shardGeo = this.cachedGeo('fr_n_obs_shard', () => new THREE.ConeGeometry(0.26, 1.38, 5));
      const shardMat = this.palette.toon('fr_n_obs_shard_m', itemDef.primaryColor, 0x9b5de5, 0.22);
      const s1 = new THREE.Mesh(shardGeo, shardMat);
      s1.position.set(0, 1.05, 0);
      s1.castShadow = true;
      const s2 = new THREE.Mesh(shardGeo, secMat);
      s2.scale.setScalar(0.72);
      s2.position.set(-0.38, 0.78, 0.18);
      s2.rotation.z = 0.34;
      const s3 = new THREE.Mesh(shardGeo, shardMat);
      s3.scale.setScalar(0.68);
      s3.position.set(0.36, 0.72, -0.15);
      s3.rotation.z = -0.32;
      visualGroup.add(baseRock, s1, s2, s3);
    } else if (def.itemId === 'jade_magatama') {
      const ped = new THREE.Mesh(
        this.cachedGeo('fr_n_jade_ped', () => new THREE.CylinderGeometry(0.55, 0.72, 0.48, 8)),
        this.palette.toon('fr_n_jade_stone', 0x7c868e)
      );
      ped.position.y = 0.24;
      const jadeRing = new THREE.Mesh(
        this.cachedGeo('fr_n_jade_ring', () => new THREE.TorusGeometry(0.42, 0.16, 8, 16, Math.PI * 1.55)),
        this.palette.basic('fr_n_jade_glow', { color: itemDef.primaryColor })
      );
      jadeRing.position.y = 1.06;
      visualGroup.add(ped, jadeRing);
    } else if (def.itemId === 'tea_leaf') {
      const bushGeo = this.cachedGeo('fr_n_tea_bush', () => new THREE.SphereGeometry(0.58, 10, 8));
      const b1 = new THREE.Mesh(bushGeo, priMat);
      b1.position.set(-0.3, 0.44, 0.12);
      b1.scale.set(1.1, 0.78, 1.0);
      b1.castShadow = true;
      const b2 = new THREE.Mesh(bushGeo, secMat);
      b2.position.set(0.32, 0.4, -0.1);
      b2.scale.set(0.95, 0.74, 0.95);
      const bud = new THREE.Mesh(
        this.cachedGeo('fr_n_tea_bud', () => new THREE.OctahedronGeometry(0.22, 0)),
        goldMat
      );
      bud.position.set(0, 1.06, 0);
      visualGroup.add(b1, b2, bud);
    } else if (def.itemId === 'ukiyoe_scroll') {
      const stand = new THREE.Mesh(
        this.cachedGeo('fr_n_uki_stand', () => new THREE.BoxGeometry(0.95, 0.62, 0.62)),
        this.palette.toon('fr_n_uki_wood', 0x6e4220)
      );
      stand.position.y = 0.34;
      stand.castShadow = true;
      const scrollGeo = this.cachedGeo('fr_n_uki_roll', () => new THREE.CylinderGeometry(0.14, 0.14, 0.96, 8));
      scrollGeo.rotateZ(Math.PI / 2);
      const r1 = new THREE.Mesh(scrollGeo, priMat);
      r1.position.set(0, 0.82, 0.14);
      const r2 = new THREE.Mesh(scrollGeo, secMat);
      r2.position.set(0, 0.82, -0.14);
      const r3 = new THREE.Mesh(scrollGeo, goldMat);
      r3.position.set(0, 1.06, 0);
      visualGroup.add(stand, r1, r2, r3);
    } else if (def.itemId === 'steam_gear') {
      const base = new THREE.Mesh(
        this.cachedGeo('fr_n_gear_base', () => new THREE.BoxGeometry(0.96, 0.42, 0.96)),
        this.palette.toon('fr_n_gear_iron', 0x3b4452)
      );
      base.position.y = 0.21;
      const wheel = new THREE.Mesh(
        this.cachedGeo('fr_n_gear_wheel', () => new THREE.TorusGeometry(0.46, 0.13, 8, 12)),
        priMat
      );
      wheel.position.y = 0.98;
      wheel.castShadow = true;
      const hub = new THREE.Mesh(
        this.cachedGeo('fr_n_gear_hub', () => new THREE.CylinderGeometry(0.18, 0.18, 0.28, 8)),
        secMat
      );
      hub.rotation.x = Math.PI / 2;
      hub.position.y = 0.98;
      visualGroup.add(base, wheel, hub);
    } else if (def.itemId === 'gas_lamp') {
      const post = new THREE.Mesh(
        this.cachedGeo('fr_n_gas_post', () => new THREE.CylinderGeometry(0.12, 0.24, 1.05, 8)),
        this.palette.toon('fr_n_gas_iron', 0x2a3442)
      );
      post.position.y = 0.52;
      post.castShadow = true;
      const globe = new THREE.Mesh(
        this.cachedGeo('fr_n_gas_globe', () => new THREE.SphereGeometry(0.38, 10, 8)),
        this.palette.basic('fr_n_gas_glow', { color: itemDef.primaryColor })
      );
      globe.position.y = 1.32;
      const cap = new THREE.Mesh(
        this.cachedGeo('fr_n_gas_cap', () => new THREE.ConeGeometry(0.34, 0.28, 8)),
        secMat
      );
      cap.position.y = 1.72;
      visualGroup.add(post, globe, cap);
    } else if (def.itemId === 'solar_crystal') {
      const ped = new THREE.Mesh(
        this.cachedGeo('fr_n_sol_ped', () => new THREE.CylinderGeometry(0.42, 0.58, 0.4, 6)),
        this.palette.toon('fr_n_sol_base', 0x2a3c56)
      );
      ped.position.y = 0.2;
      const panel = new THREE.Mesh(
        this.cachedGeo('fr_n_sol_panel', () => new THREE.BoxGeometry(1.12, 0.12, 0.88)),
        this.palette.basic('fr_n_sol_glow', { color: itemDef.primaryColor })
      );
      panel.position.y = 0.92;
      panel.rotation.x = 0.35;
      const prism = new THREE.Mesh(
        this.cachedGeo('fr_n_sol_prism', () => new THREE.OctahedronGeometry(0.32, 0)),
        goldMat
      );
      prism.position.y = 1.48;
      visualGroup.add(ped, panel, prism);
    } else if (def.itemId === 'quantum_core') {
      const ring = new THREE.Mesh(
        this.cachedGeo('fr_n_q_ring', () => new THREE.TorusGeometry(0.56, 0.08, 8, 20)),
        this.palette.basic('fr_n_q_ring_m', { color: itemDef.secondaryColor })
      );
      ring.position.y = 1.05;
      const core = new THREE.Mesh(
        this.cachedGeo('fr_n_q_core', () => new THREE.OctahedronGeometry(0.36, 0)),
        this.palette.basic('fr_n_q_core_m', { color: itemDef.primaryColor })
      );
      core.position.y = 1.05;
      visualGroup.add(ring, core);
    } else if (def.kind === 'rich_ore') {
      const rock = new THREE.Mesh(
        this.cachedGeo('fr_n_ore_rock', () => new THREE.DodecahedronGeometry(0.78, 0)),
        this.palette.toon('fr_n_ore_base', 0x4b5563)
      );
      rock.position.y = 0.56;
      rock.scale.set(1.18, 0.85, 1.05);
      rock.castShadow = true;
      const veinGeo = this.cachedGeo('fr_n_ore_vein', () => new THREE.OctahedronGeometry(0.28, 0));
      for (const [vx, vy, vz] of [[-0.45, 0.92, 0.22], [0.42, 0.86, -0.18], [0, 1.16, 0]] as const) {
        const v = new THREE.Mesh(veinGeo, priMat);
        v.position.set(vx, vy, vz);
        visualGroup.add(v);
      }
      visualGroup.add(rock);
    } else if (def.kind === 'crystal_vein') {
      const mainSpire = new THREE.Mesh(
        this.cachedGeo('fr_n_cry_main', () => new THREE.ConeGeometry(0.46, 1.95, 6)),
        this.palette.basic(`fr_n_cry_glow_${def.itemId}`, { color: itemDef.primaryColor })
      );
      mainSpire.position.y = 0.98;
      const sideA = new THREE.Mesh(
        this.cachedGeo('fr_n_cry_side', () => new THREE.ConeGeometry(0.28, 1.25, 6)),
        secMat
      );
      sideA.position.set(-0.48, 0.58, 0.24);
      sideA.rotation.z = 0.28;
      const sideB = new THREE.Mesh(
        this.cachedGeo('fr_n_cry_side', () => new THREE.ConeGeometry(0.28, 1.25, 6)),
        priMat
      );
      sideB.position.set(0.46, 0.55, -0.2);
      sideB.rotation.z = -0.26;
      visualGroup.add(mainSpire, sideA, sideB);
    } else {
      const crate = new THREE.Mesh(
        this.cachedGeo('fr_n_crate', () => new THREE.BoxGeometry(1.06, 0.92, 1.06)),
        priMat
      );
      crate.position.y = 0.48;
      crate.castShadow = true;
      const strap = new THREE.Mesh(
        this.cachedGeo('fr_n_strap', () => new THREE.BoxGeometry(1.12, 0.16, 1.12)),
        goldMat
      );
      strap.position.y = 0.54;
      const gem = new THREE.Mesh(
        this.cachedGeo('fr_n_gem', () => new THREE.OctahedronGeometry(0.24, 0)),
        secMat
      );
      gem.position.y = 1.28;
      visualGroup.add(crate, strap, gem);
    }

    g.add(visualGroup);
    this.rootGroup.add(g);

    return {
      def,
      zoneId,
      zoneIndex,
      homeX: wx,
      homeZ: wz,
      worldX: wx,
      worldZ: wz,
      isWanderingBoar,
      ready: true,
      cooldownSec: 0,
      maxCooldownSec: NODE_RESPAWN_COOLDOWN_SEC,
      popScale: 1,
      hitShakeTimer: 0,
      group: g,
      visualGroup,
      auraRingMesh,
      cooldownFillMesh,
      phaseOffset,
    };
  }

  /** バフ祠・キャンプ（発光サークル＋時代別3Dモニュメント＋浮遊クリスタル）を構築 */
  private buildShrine(def: FrontierShrineDef, zoneIndex: FrontierAreaIndex, wx: number, wz: number): ShrineRuntime {
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    const buffColor =
      def.buffKind === 'speed' ? 0x38f2ff : def.buffKind === 'gather' ? 0xffc438 : 0x52ff8a;

    const ringGeo = this.cachedGeo('fr_shrine_ring', () => {
      const rg = new THREE.RingGeometry(1.15, 1.44, 24);
      rg.rotateX(-Math.PI / 2);
      return rg;
    });
    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: buffColor,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.y = 0.045;
    g.add(ringMesh);

    const cdGeo = this.cachedGeo('fr_shrine_cd', () => {
      const cg = new THREE.CircleGeometry(1.1, 20);
      cg.rotateX(-Math.PI / 2);
      return cg;
    });
    const cdMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: buffColor,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      })
    );
    const cooldownFillMesh = new THREE.Mesh(cdGeo, cdMat);
    cooldownFillMesh.position.y = 0.04;
    g.add(cooldownFillMesh);

    const id = this.era.id;
    const baseMat = this.palette.toon(
      `fr_sh_base_${id}`,
      id === 'jomon' ? 0x7b6d5e : id === 'edo' ? 0xd6342c : id === 'meiji' ? 0xb85240 : 0xf2f8ff
    );
    const pedestal = new THREE.Mesh(
      this.cachedGeo('fr_sh_ped', () => new THREE.CylinderGeometry(0.68, 0.84, 0.36, 10)),
      this.palette.toon(`fr_sh_ped_${id}`, id === 'reiwa' ? 0x263a52 : 0x9aa4ae)
    );
    pedestal.position.y = 0.18;
    pedestal.castShadow = true;
    g.add(pedestal);

    if (id === 'edo') {
      const pGeo = this.cachedGeo('fr_sh_torii_p', () => new THREE.CylinderGeometry(0.08, 0.1, 1.5, 8));
      for (const sx of [-0.46, 0.46]) {
        const p = new THREE.Mesh(pGeo, baseMat);
        p.position.set(sx, 1.05, 0);
        g.add(p);
      }
      const beam = new THREE.Mesh(
        this.cachedGeo('fr_sh_torii_b', () => new THREE.BoxGeometry(1.42, 0.16, 0.2)),
        baseMat
      );
      beam.position.y = 1.82;
      g.add(beam);
    } else {
      const pillar = new THREE.Mesh(
        this.cachedGeo('fr_sh_pillar', () => new THREE.CylinderGeometry(0.24, 0.34, 1.32, 8)),
        baseMat
      );
      pillar.position.y = 0.96;
      pillar.castShadow = true;
      g.add(pillar);
    }

    const crystalMesh = new THREE.Mesh(
      this.cachedGeo('fr_sh_crystal', () => new THREE.OctahedronGeometry(0.36, 0)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: buffColor }))
    );
    crystalMesh.position.y = 2.25;
    g.add(crystalMesh);

    this.rootGroup.add(g);

    return {
      def,
      zoneIndex,
      worldX: wx,
      worldZ: wz,
      cooldownSec: 0,
      maxCooldownSec: def.durationSec + 8,
      group: g,
      crystalMesh,
      ringMesh,
      cooldownFillMesh,
    };
  }

  private getGatePaletteColors(
    style: FrontierGateStyle,
    accentColor: number
  ): { primary: number; secondary: number; accent: number; door: number } {
    switch (style) {
      case 'jomon_torii':
        return { primary: 0x7c4a24, secondary: 0xc89d58, accent: accentColor, door: 0x996534 };
      case 'jomon_megalith':
        return { primary: 0x4b5563, secondary: 0x2c3440, accent: accentColor, door: 0x647080 };
      case 'jomon_sanctuary':
        return { primary: 0xa05a28, secondary: 0xe6c888, accent: accentColor, door: 0xc28238 };
      case 'edo_kido':
        return { primary: 0x5c3a22, secondary: 0x333c4a, accent: accentColor, door: 0x8a5b32 };
      case 'edo_sekisho':
        return { primary: 0x452d1c, secondary: 0x2d3848, accent: accentColor, door: 0x6e4a2b };
      case 'edo_otemon':
        return { primary: 0xf6f1e6, secondary: 0x2b3644, accent: accentColor, door: 0x4c3020 };
      case 'meiji_brick_arch':
        return { primary: 0xb84e3e, secondary: 0xf2ebe0, accent: accentColor, door: 0x3b4452 };
      case 'meiji_iron_gate':
        return { primary: 0x3a4858, secondary: 0x7a8898, accent: accentColor, door: 0x2a3340 };
      case 'meiji_dome_gate':
        return { primary: 0xc25442, secondary: 0xf6efe2, accent: accentColor, door: 0x463830 };
      case 'reiwa_holo_gate':
        return { primary: 0xf0f7ff, secondary: 0x2a3e5a, accent: accentColor, door: 0x4b6a8c };
      case 'reiwa_laser_gate':
        return { primary: 0x2a3c56, secondary: 0xe8f2fc, accent: accentColor, door: 0x3b4d70 };
      case 'reiwa_stargate':
        return { primary: 0xf5fbff, secondary: 0x1e324c, accent: accentColor, door: 0x32627a };
    }
  }

  /** 関所頭上のCanvasバッジ（エリア名＋会話誘導または必要通貨・資材の残量）を描画 */
  private redrawGateBadge(zone: ZoneRuntime): void {
    const canvas = zone.gate.badgeCanvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const isGrand = zone.config.zoneIndex === FRONTIER_AREA_COUNT;

    if (zone.cleared) {
      const cardX = 68;
      const cardY = 124;
      const cardW = w - 136;
      const cardH = 88;
      ctx.save();
      ctx.shadowColor = 'rgba(18, 28, 42, 0.38)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      const grad = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
      grad.addColorStop(0, isGrand ? '#e0f2fe' : '#ecfdf5');
      grad.addColorStop(1, isGrand ? '#bae6fd' : '#bbf7d0');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 28);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = isGrand ? '#0284c7' : '#16a34a';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 28);
      ctx.stroke();

      ctx.font = '900 36px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isGrand ? '#0c4a6e' : '#14532d';
      const doneTitle = isGrand
        ? '🚀 時代ワープ祭壇・解放済み'
        : `✨ エリア${zone.config.zoneIndex} クリア！`;
      ctx.fillText(doneTitle, w * 0.5, cardY + cardH * 0.5 + 2);
      zone.gate.badgeTexture.needsUpdate = true;
      return;
    }

    const needsTalkFirst = zone.config.mission.requireTalkToVillager && !zone.talked;
    const cardX = 20;
    const cardY = 18;
    const cardW = w - 40;
    const cardH = 206;

    ctx.save();
    ctx.shadowColor = 'rgba(20, 14, 6, 0.42)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 6;
    const bgGrad = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
    bgGrad.addColorStop(0, needsTalkFirst ? '#f8fafc' : '#fffdf5');
    bgGrad.addColorStop(1, needsTalkFirst ? '#e2e8f0' : '#ffefc8');
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 34);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = needsTalkFirst ? '#64748b' : isGrand ? '#0284c7' : '#c27018';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 34);
    ctx.stroke();

    ctx.font = '900 35px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = needsTalkFirst ? '#1e293b' : '#4a2106';
    const headerText = needsTalkFirst
      ? `💬 まず ${zone.config.villager.name} と話そう`
      : isGrand
        ? `🌟 エリア9 最終祭壇：${zone.config.name}`
        : `🔒 エリア${zone.config.zoneIndex}：${zone.config.name}`;
    ctx.fillText(headerText, w * 0.5, cardY + 54, cardW - 44);

    const parts: Array<{ text: string; paid: boolean; isCurrency: boolean }> = [];
    if (zone.totalCurrencyCost > 0) {
      const currencyPaid = zone.remainingCurrency <= 0;
      parts.push({
        text: currencyPaid
          ? `${this.era.currencyIcon}✓`
          : `${this.era.currencyIcon}${zone.remainingCurrency}`,
        paid: currencyPaid,
        isCurrency: true,
      });
    }
    for (const mat of zone.requiredMaterials) {
      const def = ITEM_DEFS[mat.itemId];
      const rem = zone.remainingMaterials[mat.itemId] ?? 0;
      parts.push({
        text: rem <= 0 ? `${def.icon}✓` : `${def.icon}${rem}`,
        paid: rem <= 0,
        isCurrency: false,
      });
    }

    if (parts.length > 0) {
      const padX = cardX + 24;
      const gap = 14;
      const pillW = (cardW - 48 - gap * (parts.length - 1)) / parts.length;
      const pillY = cardY + 96;
      const pillH = 88;

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]!;
        const px = padX + i * (pillW + gap);
        const cx = px + pillW * 0.5;
        const cy = pillY + pillH * 0.5 + 2;

        ctx.fillStyle = part.paid
          ? '#dcfce7'
          : needsTalkFirst
            ? '#f1f5f9'
            : part.isCurrency
              ? '#ffe590'
              : '#ffece0';
        ctx.strokeStyle = part.paid
          ? '#22c55e'
          : needsTalkFirst
            ? '#94a3b8'
            : part.isCurrency
              ? '#c27814'
              : '#c85a24';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.roundRect(px, pillY, pillW, pillH, 22);
        ctx.fill();
        ctx.stroke();

        let fontSize = parts.length <= 2 ? 44 : parts.length === 3 ? 38 : 32;
        ctx.font = `900 ${fontSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
        const measured = ctx.measureText(part.text).width;
        if (measured > pillW - 18) {
          fontSize = Math.max(20, Math.floor((fontSize * (pillW - 18)) / measured));
          ctx.font = `900 ${fontSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
        }
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 7;
        ctx.strokeText(part.text, cx, cy);
        ctx.fillStyle = part.paid ? '#15803d' : needsTalkFirst ? '#475569' : part.isCurrency ? '#7c3604' : '#8c220a';
        ctx.fillText(part.text, cx, cy);
      }
    }

    zone.gate.badgeTexture.needsUpdate = true;
  }

  /** 指定エリアがプレイヤー到達可能か（エリア1は常時可、エリアk>=2はエリアk-1クリア後に開放） */
  private isZoneAccessibleInternal(zone: ZoneRuntime): boolean {
    if (zone.config.zoneIndex === 1) return true;
    const prev = this.zones[zone.config.zoneIndex - 2];
    return prev ? prev.cleared : false;
  }

  /** アクティブな関所・納品パッド・村人マーカー・加工機表示・ショートカット境界柵を同期 */
  private refreshActiveGateStates(suppressShortcutBurst = false): void {
    const activeZone = this.getActiveUnclearedZone();
    this.activeProcessorsScratch.length = 0;

    for (const zone of this.zones) {
      const isActive = activeZone?.config.id === zone.config.id;
      const accessible = this.isZoneAccessibleInternal(zone);
      const canDeliver = isActive && (!zone.config.mission.requireTalkToVillager || zone.talked);

      zone.gate.padGroup.visible = canDeliver;
      zone.gate.badgeSprite.visible = accessible || zone.cleared;

      // 加工ステーションはエリア解放と同時に出現・稼働
      if (zone.processorStation) {
        zone.processorStation.group.visible = accessible;
        if (accessible) {
          this.activeProcessorsScratch.push(zone.processorStation);
        }
      }

      // 村人マーカー更新
      const nextMode: VillagerMarkerMode = zone.talked
        ? 'talked'
        : isActive
          ? 'active_new'
          : 'chat';
      if (zone.villager.markerMode !== nextMode) {
        zone.villager.markerMode = nextMode;
        this.drawVillagerMarker(zone.villager.markerCanvas, zone.villager.markerTex, nextMode);
      }
      zone.villager.markerSprite.visible = accessible;
      zone.villager.ringMesh.visible = accessible;
      zone.villager.ringMat.color.setHex(
        nextMode === 'active_new' ? 0xffdf58 : nextMode === 'talked' ? 0x4ade80 : 0x93c5fd
      );

      this.updateGateProgressMesh(zone);
    }

    // 両側のエリアが解放された共有境界のショートカット扉柵を自動開放
    for (let i = 0; i < this.shortcutFences.length; i++) {
      const sf = this.shortcutFences[i]!;
      const shouldOpen = this.isAreaAccessible(sf.areaA) && this.isAreaAccessible(sf.areaB);
      if (shouldOpen && !sf.opened) {
        sf.opened = true;
        sf.doorwayGroup.visible = false;
        if (!suppressShortcutBurst) {
          this.spawnBurst(sf.worldX, 0.9, sf.worldZ, 10);
        }
      } else if (!shouldOpen && sf.opened) {
        sf.opened = false;
        sf.doorwayGroup.visible = true;
      }
    }
  }

  private updateGateProgressMesh(zone: ZoneRuntime): void {
    let total = zone.totalCurrencyCost;
    let remaining = zone.remainingCurrency;
    for (const mat of zone.requiredMaterials) {
      total += mat.amount;
      remaining += zone.remainingMaterials[mat.itemId] ?? 0;
    }
    const ratio = 1 - remaining / Math.max(1, total);
    const s = ratio > 0 ? Math.max(0.08, ratio) : 0.01;
    zone.gate.padProgressMesh.scale.set(s, 1, s);
  }

  private getActiveUnclearedZone(): ZoneRuntime | null {
    for (const zone of this.zones) {
      if (!zone.cleared) return zone;
    }
    return null;
  }

  private isZoneActiveForInvestment(zone: ZoneRuntime): boolean {
    if (zone.cleared) return false;
    const active = this.getActiveUnclearedZone();
    if (!active || active.config.id !== zone.config.id) return false;
    if (zone.config.mission.requireTalkToVillager && !zone.talked) return false;
    return true;
  }

  private isGateFullyPaid(zone: ZoneRuntime): boolean {
    if (zone.remainingCurrency > 0) return false;
    for (const mat of zone.requiredMaterials) {
      if ((zone.remainingMaterials[mat.itemId] ?? 0) > 0) return false;
    }
    return true;
  }

  /** エリアの関所ミッションをクリアし、開門・祝福演出・次エリアの霧晴れを発動 */
  private clearZone(zone: ZoneRuntime, immediate: boolean): void {
    if (zone.cleared) return;
    zone.cleared = true;
    zone.talked = true;
    zone.remainingCurrency = 0;
    zone.inFlightCurrency = 0;
    for (const mat of zone.requiredMaterials) {
      zone.remainingMaterials[mat.itemId] = 0;
      zone.inFlightMaterials[mat.itemId] = 0;
    }

    const nextZone = this.zones[zone.config.zoneIndex]; // zoneIndex は 1-based のため [zoneIndex] がエリア k+1

    if (immediate) {
      zone.gate.openProgress = 1;
      zone.gate.leftDoor.position.x = -zone.gate.doorOpenOffsetX;
      zone.gate.rightDoor.position.x = zone.gate.doorOpenOffsetX;
      zone.gate.sealMesh.visible = false;

      if (nextZone) {
        nextZone.brightProgress = 1;
        nextZone.mistOpacity = 0;
        if (nextZone.mistMesh) nextZone.mistMesh.visible = false;
        if (this.groundInstMesh && nextZone.groundInstanceIndex >= 0) {
          this.groundInstMesh.setColorAt(nextZone.groundInstanceIndex, nextZone.brightGroundColor);
          if (this.groundInstMesh.instanceColor) {
            this.groundInstMesh.instanceColor.needsUpdate = true;
          }
        }
      }
    } else {
      zone.gate.pillarTimer = zone.config.zoneIndex === FRONTIER_AREA_COUNT ? 2.1 : 1.45;
      zone.gate.pillarMesh.visible = true;
      zone.gate.pillarMat.opacity = 0.78;
      this.spawnBurst(
        zone.bounds.gateWorldX,
        1.5,
        zone.bounds.gateWorldZ,
        zone.config.zoneIndex === FRONTIER_AREA_COUNT ? 38 : 26
      );
    }

    this.redrawGateBadge(zone);
    this.refreshActiveGateStates(immediate);
  }

  /** ゼロGCパーティクルプールから祝福バーストを発生 */
  private spawnBurst(wx: number, wy: number, wz: number, count: number): void {
    let spawned = 0;
    for (let i = 0; i < this.burstPool.length && spawned < count; i++) {
      const p = this.burstPool[i]!;
      if (p.life > 0) continue;
      const angle = (spawned / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 1.8 + Math.random() * 3.2;
      p.x = wx;
      p.y = wy;
      p.z = wz;
      p.vx = Math.cos(angle) * speed;
      p.vy = 3.5 + Math.random() * 2.9;
      p.vz = Math.sin(angle) * speed;
      p.maxLife = 0.55 + Math.random() * 0.35;
      p.life = p.maxLife;
      p.scale = 0.85 + Math.random() * 0.68;
      spawned++;
    }
    if (spawned > 0) {
      this.burstDirty = true;
    }
  }

  // =========================================================================
  // 公開API（IslandWorld / main.ts / HudController / EraWarpScreen 統合用）
  // =========================================================================

  /**
   * 3×3グリッド上の到達可能エリア（1..min(9, clearedZones+1)）内の歩行可能判定。
   * 隣接する解放済みセル同士は境界（±11.7m）で隙間なくシームレスに往来可能（ショートカット対応）。
   */
  public isPointWalkable(wx: number, wz: number): boolean {
    for (let i = 0; i < this.zones.length; i++) {
      const zone = this.zones[i];
      if (!zone) continue;
      if (!this.isZoneAccessibleInternal(zone)) break;

      const b = zone.bounds;
      if (
        wx >= b.minWorldX - WALKABLE_SEAM_EPS &&
        wx <= b.maxWorldX + WALKABLE_SEAM_EPS &&
        wz >= b.minWorldZ - WALKABLE_SEAM_EPS &&
        wz <= b.maxWorldZ + WALKABLE_SEAM_EPS
      ) {
        return true;
      }
    }
    return false;
  }

  /** ファストトラベル用の安全なエリアスポーン座標（エリア1..9）を返す */
  public getAreaSpawnWorldPos(areaIndex: number): { x: number; z: number } {
    const clamped = Math.max(1, Math.min(this.zones.length, Math.round(areaIndex)));
    if (clamped <= 1) {
      return { x: 0, z: 2.4 };
    }
    const zone = this.zones[clamped - 1];
    if (!zone) return { x: 0, z: 2.4 };
    return {
      x: zone.bounds.centerWorldX,
      z: zone.bounds.centerWorldZ,
    };
  }

  /** 指定エリア（1..9）が到達可能か */
  public isAreaAccessible(areaIndex: number): boolean {
    const zone = this.zones[Math.round(areaIndex) - 1];
    if (!zone) return false;
    return this.isZoneAccessibleInternal(zone);
  }

  /** プレイヤー座標が属する3×3セルのエリア番号（1..9）を返す */
  public getPlayerZoneIndex(px: number, pz: number): FrontierAreaIndex {
    let bestArea: FrontierAreaIndex = 1;
    let bestDistSq = Infinity;
    for (let i = 0; i < this.zones.length; i++) {
      const zone = this.zones[i];
      if (!zone) continue;
      const b = zone.bounds;
      if (px >= b.minWorldX && px <= b.maxWorldX && pz >= b.minWorldZ && pz <= b.maxWorldZ) {
        return zone.config.zoneIndex;
      }
      const dx = px - b.centerWorldX;
      const dz = pz - b.centerWorldZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestArea = zone.config.zoneIndex;
      }
    }
    return bestArea;
  }

  /** 到達可能エリア内で稼働中の ProcessorStation 一覧を返す（ゼロGC） */
  public getActiveProcessors(): ProcessorStation[] {
    return this.activeProcessorsScratch;
  }

  /** エリア内加工ステーションの加工速度倍率を更新（政策・スタッフバフ連携用） */
  public setProcessSpeedMult(mult: number): void {
    this.processSpeedMult = Math.max(0.2, mult);
  }

  /** セーブ保存用：全エリア加工ステーションの入出力スタック数を出力 */
  public exportProcessorStates(): Record<string, { input: number; output: number; secondaryInput?: number }> {
    const out: Record<string, { input: number; output: number; secondaryInput?: number }> = {};
    for (const zone of this.zones) {
      const st = zone.processorStation;
      if (!st) continue;
      out[st.config.id] = {
        input: st.getInputCount(),
        output: st.getOutputCount(),
      };
    }
    return out;
  }

  /** セーブ復元用：全エリア加工ステーションの入出力スタック数を復元 */
  public restoreProcessorStates(
    states?: Record<string, { input: number; output: number; secondaryInput?: number }>
  ): void {
    if (!states) return;
    for (const zone of this.zones) {
      const st = zone.processorStation;
      if (!st) continue;
      const saved = states[st.config.id];
      if (saved) {
        st.restoreCounts(saved.input, saved.output, saved.secondaryInput ?? 0);
      }
    }
  }

  /** 指定半径内で最も近い到達可能エリアの村人NPCを検索 */
  public findNearbyVillager(
    px: number,
    pz: number,
    radius = DEFAULT_VILLAGER_RADIUS
  ): FrontierNearbyVillagerHit | null {
    let best: FrontierNearbyVillagerHit | null = null;
    let bestDistSq = radius * radius;

    for (const zone of this.zones) {
      if (!this.isZoneAccessibleInternal(zone)) continue;
      const dx = zone.villager.worldX - px;
      const dz = zone.villager.worldZ - pz;
      const dSq = dx * dx + dz * dz;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = {
          zone: zone.config,
          worldX: zone.villager.worldX,
          worldZ: zone.villager.worldZ,
          distance: Math.sqrt(dSq),
          alreadyTalked: zone.talked,
        };
      }
    }
    return best;
  }

  /** 指定エリアの村人と会話済みにする（新規会話なら true を返し、マーカー・関所納品状態を更新） */
  public markVillagerTalked(zoneId: string): boolean {
    const zone = this.zoneById.get(zoneId);
    if (!zone || zone.talked) return false;
    zone.talked = true;
    this.spawnBurst(zone.villager.worldX, 1.5, zone.villager.worldZ, 12);
    this.redrawGateBadge(zone);
    this.refreshActiveGateStates();

    if (this.isZoneActiveForInvestment(zone) && this.isGateFullyPaid(zone)) {
      this.clearZone(zone, false);
    }
    return true;
  }

  /** 指定エリアの村人と会話済みか */
  public hasTalkedToVillager(zoneId: string): boolean {
    return this.zoneById.get(zoneId)?.talked ?? false;
  }

  /** 現在のアクティブミッション誘導先（未会話なら村人、会話済みなら関所投資パッド）のワールド座標を返す */
  public getActiveMissionTargetWorldPos(): FrontierMissionTargetPos | null {
    const active = this.getActiveUnclearedZone();
    if (!active) return null;

    if (active.config.mission.requireTalkToVillager && !active.talked) {
      return {
        x: active.villager.worldX,
        z: active.villager.worldZ,
        kind: 'villager',
        label: active.config.villager.name,
        zoneId: active.config.id,
        zoneIndex: active.config.zoneIndex,
      };
    }

    return {
      x: active.gate.padWorldX,
      z: active.gate.padWorldZ,
      kind: 'gate',
      label: active.config.name,
      zoneId: active.config.id,
      zoneIndex: active.config.zoneIndex,
    };
  }

  /** 次にクリアすべきアクティブ関所のワールド座標（投資パッド位置）と設定を返す */
  public getActiveGateWorldPos(): { x: number; z: number; zone: FrontierZoneConfig } | null {
    const active = this.getActiveUnclearedZone();
    if (!active) return null;
    return {
      x: active.gate.padWorldX,
      z: active.gate.padWorldZ,
      zone: active.config,
    };
  }

  /** 現在のフロンティア進行・全9エリア状況（3×3座標付き）・アクティブ関所・バフ状態スナップショットを返す */
  public getStateSnapshot(playerPos?: THREE.Vector3): FrontierStateSnapshot {
    const px = playerPos ? playerPos.x : this.hasPlayerPos ? this.lastPlayerPos.x : 0;
    const pz = playerPos ? playerPos.z : this.hasPlayerPos ? this.lastPlayerPos.z : 0;

    let clearedZones = 0;
    for (const z of this.zones) {
      if (z.cleared) clearedZones++;
    }

    const active = this.getActiveUnclearedZone();
    const playerCurrentArea = this.getPlayerZoneIndex(px, pz);
    const currentZoneObj = this.zones[playerCurrentArea - 1];
    const currentZoneName = currentZoneObj ? currentZoneObj.config.name : '拠点エリア';

    let nearestActiveGateDist = Infinity;
    let activeGate: FrontierStateSnapshot['activeGate'] = null;

    if (active) {
      const gx = active.gate.padWorldX;
      const gz = active.gate.padWorldZ;
      nearestActiveGateDist = Math.hypot(px - gx, pz - gz);

      const requirements: FrontierRequirementSnapshot[] = [];
      if (active.totalCurrencyCost > 0) {
        requirements.push({
          itemId: 'currency',
          icon: this.era.currencyIcon,
          label: this.era.currencyName,
          remaining: active.remainingCurrency,
          total: active.totalCurrencyCost,
        });
      }
      const remainingMaterials: Record<string, number> = {};
      for (const mat of active.requiredMaterials) {
        const def = ITEM_DEFS[mat.itemId];
        const rem = active.remainingMaterials[mat.itemId] ?? 0;
        remainingMaterials[mat.itemId] = rem;
        requirements.push({
          itemId: mat.itemId,
          icon: def.icon,
          label: def.name,
          remaining: rem,
          total: mat.amount,
          sourceAreaIndex: mat.sourceAreaIndex,
          sourceAreaHint: mat.sourceAreaIndex
            ? `エリア${mat.sourceAreaIndex}`
            : getResourceAreaHint(this.era.id, mat.itemId),
        });
      }

      activeGate = {
        zoneId: active.config.id,
        zoneIndex: active.config.zoneIndex,
        zoneName: active.config.name,
        subtitle: active.config.subtitle,
        incidentTitle: active.config.incidentTitle,
        incidentSummary: active.config.incidentSummary,
        guideName: active.config.villager.name,
        guideLine: active.config.villager.introLines[0],
        objectiveLabel: active.config.mission.objectiveLabel,
        requireTalkToVillager: active.config.mission.requireTalkToVillager,
        hasTalked: active.talked,
        rewardCurrency: active.config.rewardCurrency,
        worldX: gx,
        worldZ: gz,
        remainingCurrency: active.remainingCurrency,
        totalCurrency: active.totalCurrencyCost,
        remainingMaterials,
        requirements,
        readyToClear:
          (!active.config.mission.requireTalkToVillager || active.talked) &&
          this.isGateFullyPaid(active),
      };
    }

    const areas: FrontierAreaStatusSnapshot[] = this.zones.map((z) => {
      const sigDef = ITEM_DEFS[z.config.signatureResource];
      return {
        zoneId: z.config.id,
        zoneIndex: z.config.zoneIndex,
        gridCol: z.config.gridCol,
        gridRow: z.config.gridRow,
        name: z.config.name,
        subtitle: z.config.subtitle,
        specialtySummary: z.config.specialtySummary,
        incidentTitle: z.config.incidentTitle,
        incidentSummary: z.config.incidentSummary,
        signatureResource: z.config.signatureResource,
        signatureResourceIcon: sigDef.icon,
        signatureResourceName: sigDef.name,
        signatureResourceAreaHint: z.config.signatureResourceAreaHint,
        accessible: this.isZoneAccessibleInternal(z),
        cleared: z.cleared,
        talked: z.talked,
        isActive: active?.config.id === z.config.id,
      };
    });

    return {
      eraId: this.era.id,
      clearedZones,
      totalZones: this.zones.length,
      activeZoneIndex: active ? active.config.zoneIndex : null,
      activeZone: active ? active.config : null,
      playerCurrentArea,
      playerCurrentZone: playerCurrentArea,
      currentZoneName,
      activeMissionHasTalked: active ? active.talked : true,
      isEraCompleted: clearedZones >= this.zones.length,
      nearestActiveGateDist,
      activeGate,
      activeBuff: this.activeBuff ? { ...this.activeBuff } : null,
      areas,
    };
  }

  /** zoneId から設定を取得 */
  public getZoneConfig(zoneId: string): FrontierZoneConfig | null {
    return this.zoneById.get(zoneId)?.config ?? null;
  }

  /** 現時代の全9エリア設定を取得 */
  public getAllZoneConfigs(): readonly FrontierZoneConfig[] {
    return this.zones.map((z) => z.config);
  }

  /** 関所への通貨追加予約可能残高（残額 − 飛行中；村人会話必須かつ未会話時は 0） */
  public canReserveGateCurrency(zoneId: string): number {
    const zone = this.zoneById.get(zoneId);
    if (!zone || !this.isZoneActiveForInvestment(zone)) return 0;
    return Math.max(0, zone.remainingCurrency - zone.inFlightCurrency);
  }

  /** 放物線飛行中の通貨を事前予約して二重投資を防ぐ */
  public reserveGateCurrency(zoneId: string, amount: number): void {
    const zone = this.zoneById.get(zoneId);
    if (!zone || !this.isZoneActiveForInvestment(zone) || amount <= 0) return;
    const avail = this.canReserveGateCurrency(zoneId);
    zone.inFlightCurrency += Math.min(avail, amount);
  }

  /** 関所の通貨残高を減算し、全条件達成なら関所を解放して true を返す */
  public investGateCurrency(zoneId: string, amount: number): boolean {
    const zone = this.zoneById.get(zoneId);
    if (!zone || !this.isZoneActiveForInvestment(zone)) return false;
    const safeAmount = Math.max(0, amount);
    zone.inFlightCurrency = Math.max(0, zone.inFlightCurrency - safeAmount);
    zone.remainingCurrency = Math.max(0, zone.remainingCurrency - safeAmount);
    this.updateGateProgressMesh(zone);
    this.redrawGateBadge(zone);

    if (this.isGateFullyPaid(zone)) {
      this.clearZone(zone, false);
      return true;
    }
    return false;
  }

  /** 関所への資材追加予約可能残数（残数 − 飛行中；村人会話必須かつ未会話時は 0） */
  public canReserveGateMaterial(zoneId: string, itemId: ItemId): number {
    const zone = this.zoneById.get(zoneId);
    if (!zone || !this.isZoneActiveForInvestment(zone)) return 0;
    const rem = zone.remainingMaterials[itemId] ?? 0;
    const inflight = zone.inFlightMaterials[itemId] ?? 0;
    return Math.max(0, rem - inflight);
  }

  /** 放物線飛行中の資材を事前予約して二重消費を防ぐ */
  public reserveGateMaterial(zoneId: string, itemId: ItemId, amount: number): void {
    const zone = this.zoneById.get(zoneId);
    if (!zone || !this.isZoneActiveForInvestment(zone) || amount <= 0) return;
    const avail = this.canReserveGateMaterial(zoneId, itemId);
    zone.inFlightMaterials[itemId] = (zone.inFlightMaterials[itemId] ?? 0) + Math.min(avail, amount);
  }

  /** 関所の資材残数を減算し、全条件達成なら関所を解放して true を返す */
  public investGateMaterial(zoneId: string, itemId: ItemId, amount: number): boolean {
    const zone = this.zoneById.get(zoneId);
    if (!zone || !this.isZoneActiveForInvestment(zone)) return false;
    const safeAmount = Math.max(0, amount);
    zone.inFlightMaterials[itemId] = Math.max(0, (zone.inFlightMaterials[itemId] ?? 0) - safeAmount);
    zone.remainingMaterials[itemId] = Math.max(0, (zone.remainingMaterials[itemId] ?? 0) - safeAmount);
    this.updateGateProgressMesh(zone);
    this.redrawGateBadge(zone);

    if (this.isGateFullyPaid(zone)) {
      this.clearZone(zone, false);
      return true;
    }
    return false;
  }

  /** シークレットデバッグ用：次の未クリアエリアを即座に解決・開門する */
  public forceUnlockNextGate(): FrontierZoneConfig | null {
    const active = this.getActiveUnclearedZone();
    if (!active) return null;
    this.clearZone(active, false);
    return active.config;
  }

  /** シークレットデバッグ用：現時代の全9エリアを一括クリアする */
  public forceClearAllZones(): void {
    for (const zone of this.zones) {
      if (!zone.cleared) {
        this.clearZone(zone, true);
      }
    }
    const last = this.zones[this.zones.length - 1];
    if (last) {
      this.spawnBurst(last.bounds.gateWorldX, 1.8, last.bounds.gateWorldZ, 36);
    }
  }

  /** 到達可能エリア内の近い未開封宝箱を自動で開けて報酬情報を返す */
  public tryOpenNearbyChest(
    px: number,
    pz: number,
    radius = DEFAULT_CHEST_RADIUS
  ): { chest: FrontierChestDef; worldX: number; worldZ: number } | null {
    const rSq = radius * radius;
    for (const zone of this.zones) {
      if (!this.isZoneAccessibleInternal(zone)) continue;
      for (const chest of zone.chests) {
        if (chest.opened) continue;
        const dx = chest.worldX - px;
        const dz = chest.worldZ - pz;
        if (dx * dx + dz * dz <= rSq) {
          chest.opened = true;
          chest.sparkleMesh.visible = false;
          chest.ringMesh.visible = false;
          this.spawnBurst(chest.worldX, 0.9, chest.worldZ, 18);
          return {
            chest: chest.def,
            worldX: chest.worldX,
            worldZ: chest.worldZ,
          };
        }
      }
    }
    return null;
  }

  /** 指定半径内で最も近い採取可能な特産ノードを検索（解放済みエリアのみ対象） */
  public findNearestHarvestableNode(
    px: number,
    pz: number,
    radius: number
  ): FrontierHarvestableNodeHit | null {
    let best: FrontierHarvestableNodeHit | null = null;
    let bestDistSq = radius * radius;

    for (const zone of this.zones) {
      if (!this.isZoneAccessibleInternal(zone)) continue;
      for (const node of zone.nodes) {
        if (!node.ready) continue;
        const dx = node.worldX - px;
        const dz = node.worldZ - pz;
        const dSq = dx * dx + dz * dz;
        if (dSq <= bestDistSq) {
          bestDistSq = dSq;
          best = {
            nodeId: node.def.id,
            zoneId: node.zoneId,
            itemId: node.def.itemId,
            kind: node.def.kind,
            rewardMultiplier: node.def.rewardMultiplier,
            worldX: node.worldX,
            worldZ: node.worldZ,
            distance: Math.sqrt(dSq),
          };
        }
      }
    }
    return best;
  }

  /** 指定ノードを採取し、ドロップ資材・個数・ワールド座標を返す（解放済みエリアのみ許可） */
  public harvestNode(nodeId: string): FrontierHarvestResult | null {
    const node = this.nodeById.get(nodeId);
    if (!node || !node.ready) return null;
    if (!this.isAreaAccessible(node.zoneIndex)) return null;

    node.ready = false;
    node.cooldownSec = node.maxCooldownSec;
    node.popScale = 0.01;
    node.hitShakeTimer = 0.25;
    node.visualGroup.scale.setScalar(0.01);
    node.cooldownFillMesh.visible = true;
    this.spawnBurst(node.worldX, 0.85, node.worldZ, 12);

    return {
      nodeId: node.def.id,
      itemId: node.def.itemId,
      amount: Math.max(1, Math.round(node.def.rewardMultiplier)),
      worldX: node.worldX,
      worldZ: node.worldZ,
    };
  }

  /** 到達可能エリア内のバフ祠を踏んだ際にバフを起動して定義を返す */
  public tryActivateNearbyShrine(
    px: number,
    pz: number,
    radius = DEFAULT_SHRINE_RADIUS
  ): FrontierShrineDef | null {
    const rSq = radius * radius;
    for (const zone of this.zones) {
      if (!this.isZoneAccessibleInternal(zone)) continue;
      const shrine = zone.shrine;
      if (shrine.cooldownSec > 0) continue;
      const dx = shrine.worldX - px;
      const dz = shrine.worldZ - pz;
      if (dx * dx + dz * dz <= rSq) {
        shrine.cooldownSec = shrine.maxCooldownSec;
        this.activeBuff = {
          kind: shrine.def.buffKind,
          label: shrine.def.label,
          remainingSec: shrine.def.durationSec,
          durationSec: shrine.def.durationSec,
        };
        this.spawnBurst(shrine.worldX, 1.3, shrine.worldZ, 16);
        return shrine.def;
      }
    }
    return null;
  }

  /** 3×3グリッド全体のワールド境界（±35.1m・カメラ俯瞰＆デバッグ用） */
  public getFrontierBounds(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const halfTotal = FRONTIER_CELL_WORLD_SIZE * 1.5;
    return {
      minX: -halfTotal,
      maxX: halfTotal,
      minZ: -halfTotal,
      maxZ: halfTotal,
    };
  }

  /** セーブ保存用にフロンティア状態を出力（他時代の進行・会話済み村人・解放済み時代も保持してマージ） */
  public exportSaveState(prevState?: FrontierSaveState): FrontierSaveState {
    const base = prevState ?? this.preservedSaveState;
    const clearedZonesByEra: Partial<Record<EraId, number>> = {
      ...(base.clearedZonesByEra ?? {}),
    };
    const talkedSet = new Set<string>(base.talkedVillagerZoneIds ?? []);
    const gateRemainingCurrency: Record<string, number> = {
      ...(base.gateRemainingCurrency ?? {}),
    };
    const gateRemainingMaterials: Record<string, Record<string, number>> = {};
    if (base.gateRemainingMaterials) {
      for (const [k, v] of Object.entries(base.gateRemainingMaterials)) {
        gateRemainingMaterials[k] = { ...v };
      }
    }
    const openedSet = new Set<string>(base.openedChestIds ?? []);

    let clearedCount = 0;
    for (const zone of this.zones) {
      const zId = zone.config.id;
      if (zone.talked) {
        talkedSet.add(zId);
      } else {
        talkedSet.delete(zId);
      }

      if (zone.cleared) {
        clearedCount++;
        delete gateRemainingCurrency[zId];
        delete gateRemainingMaterials[zId];
      } else {
        if (zone.remainingCurrency < zone.totalCurrencyCost) {
          gateRemainingCurrency[zId] = zone.remainingCurrency;
        } else {
          delete gateRemainingCurrency[zId];
        }
        let hasMatPartial = false;
        const mats: Record<string, number> = {};
        for (const mat of zone.requiredMaterials) {
          const rem = zone.remainingMaterials[mat.itemId] ?? mat.amount;
          mats[mat.itemId] = rem;
          if (rem < mat.amount) hasMatPartial = true;
        }
        if (hasMatPartial) {
          gateRemainingMaterials[zId] = mats;
        } else {
          delete gateRemainingMaterials[zId];
        }
      }

      for (const chest of zone.chests) {
        if (chest.opened) openedSet.add(chest.def.id);
      }
    }

    clearedZonesByEra[this.era.id] = clearedCount;

    const result: FrontierSaveState = {
      clearedZonesByEra,
      talkedVillagerZoneIds: Array.from(talkedSet),
      gateRemainingCurrency,
      gateRemainingMaterials,
      openedChestIds: Array.from(openedSet),
      unlockedEraIndices: base.unlockedEraIndices ? [...base.unlockedEraIndices] : undefined,
    };
    this.preservedSaveState = result;
    return result;
  }

  /** セーブデータから関所の解放状態・会話済み村人・残りコスト・開封済み宝箱を即座に復元 */
  public restoreSaveState(state?: FrontierSaveState): void {
    this.preservedSaveState = state
      ? {
          clearedZonesByEra: state.clearedZonesByEra ? { ...state.clearedZonesByEra } : {},
          talkedVillagerZoneIds: state.talkedVillagerZoneIds ? [...state.talkedVillagerZoneIds] : [],
          gateRemainingCurrency: state.gateRemainingCurrency ? { ...state.gateRemainingCurrency } : {},
          gateRemainingMaterials: state.gateRemainingMaterials
            ? Object.fromEntries(
                Object.entries(state.gateRemainingMaterials).map(([k, v]) => [k, { ...v }])
              )
            : {},
          openedChestIds: state.openedChestIds ? [...state.openedChestIds] : [],
          unlockedEraIndices: state.unlockedEraIndices ? [...state.unlockedEraIndices] : undefined,
        }
      : {};

    const clearedCount = Math.max(
      0,
      Math.min(this.zones.length, Math.floor(state?.clearedZonesByEra?.[this.era.id] ?? 0))
    );
    const talkedSet = new Set<string>(state?.talkedVillagerZoneIds ?? []);
    const openedChestSet = new Set<string>(state?.openedChestIds ?? []);

    for (const zone of this.zones) {
      const zId = zone.config.id;
      if (zone.config.zoneIndex <= clearedCount) {
        zone.talked = true;
        this.clearZone(zone, true);
      } else {
        zone.talked = talkedSet.has(zId);
        zone.inFlightCurrency = 0;
        const savedCurr = state?.gateRemainingCurrency?.[zId];
        if (typeof savedCurr === 'number' && Number.isFinite(savedCurr)) {
          zone.remainingCurrency = Math.max(0, Math.min(zone.totalCurrencyCost, Math.round(savedCurr)));
        }
        const savedMats = state?.gateRemainingMaterials?.[zId];
        for (const mat of zone.requiredMaterials) {
          zone.inFlightMaterials[mat.itemId] = 0;
          const savedRem = savedMats?.[mat.itemId];
          if (typeof savedRem === 'number' && Number.isFinite(savedRem)) {
            zone.remainingMaterials[mat.itemId] = Math.max(0, Math.min(mat.amount, Math.round(savedRem)));
          }
        }
        if (this.isGateFullyPaid(zone) && (zone.totalCurrencyCost > 0 || zone.requiredMaterials.length > 0)) {
          zone.remainingCurrency = Math.min(1, zone.totalCurrencyCost);
        }

        if (this.isZoneAccessibleInternal(zone) && zone.groundInstanceIndex >= 0) {
          zone.brightProgress = 1;
          zone.mistOpacity = 0;
          if (zone.mistMesh) zone.mistMesh.visible = false;
          if (this.groundInstMesh) {
            this.groundInstMesh.setColorAt(zone.groundInstanceIndex, zone.brightGroundColor);
            if (this.groundInstMesh.instanceColor) {
              this.groundInstMesh.instanceColor.needsUpdate = true;
            }
          }
        }

        this.redrawGateBadge(zone);
      }

      for (const chest of zone.chests) {
        if (openedChestSet.has(chest.def.id)) {
          chest.opened = true;
          chest.openProgress = 1;
          chest.lidPivot.rotation.x = -Math.PI * 0.62;
          chest.sparkleMesh.visible = false;
          chest.ringMesh.visible = false;
        }
      }
    }

    this.refreshActiveGateStates(true);
  }

  /** 毎フレームの演出・アニメーション・加工ステーション・リスポーン・バフタイマー更新（ゼロGC） */
  public update(dt: number, elapsedSec: number, playerPos?: THREE.Vector3): void {
    if (playerPos) {
      this.lastPlayerPos.copy(playerPos);
      this.hasPlayerPos = true;
    }

    // 1. 発動中の祠バフの残り時間更新
    if (this.activeBuff) {
      this.activeBuff.remainingSec = Math.max(0, this.activeBuff.remainingSec - dt);
      if (this.activeBuff.remainingSec <= 0) {
        this.activeBuff = null;
      }
    }

    // 2. 到達済みエリア内 ProcessorStation 群の更新＆入出力スタック描画登録
    this.itemPool.beginFrame();
    for (let pi = 0; pi < this.activeProcessorsScratch.length; pi++) {
      const station = this.activeProcessorsScratch[pi];
      if (station) {
        station.update(dt, elapsedSec, this.processSpeedMult, this.itemPool);
      }
    }
    this.itemPool.endFrame();

    let groundColorDirty = false;

    // 3. 全9エリアのゲート・封印・光柱・地面明転・ミスト・村人・ランドマーク・宝箱・採取ノード・祠の更新
    for (let zi = 0; zi < this.zones.length; zi++) {
      const zone = this.zones[zi]!;
      const gate = zone.gate;
      const accessible = this.isZoneAccessibleInternal(zone);

      if (gate.stargateSpinner) {
        gate.stargateSpinner.rotation.z += dt * 0.9;
      }
      if (gate.secondarySpinner) {
        gate.secondarySpinner.rotation.z -= dt * 1.4;
      }
      if (zone.landmarkSpinner) {
        zone.landmarkSpinner.rotation.y += dt * 1.1;
      }

      // 到達可能になったエリアの地面明転＆封印ミスト消滅
      if (accessible && zone.groundInstanceIndex >= 0) {
        if (zone.brightProgress < 1) {
          zone.brightProgress = Math.min(1, zone.brightProgress + dt * 1.35);
          const ease = 1 - Math.pow(1 - zone.brightProgress, 3);
          this.tmpColor.lerpColors(zone.dimmedGroundColor, zone.brightGroundColor, ease);
          if (this.groundInstMesh) {
            this.groundInstMesh.setColorAt(zone.groundInstanceIndex, this.tmpColor);
            groundColorDirty = true;
          }
        }
        if (zone.mistMesh && zone.mistMesh.visible && zone.mistMat) {
          zone.mistOpacity = Math.max(0, zone.mistOpacity - dt * 0.48);
          zone.mistMat.opacity = zone.mistOpacity;
          if (zone.mistOpacity <= 0.01) {
            zone.mistMesh.visible = false;
          }
        }
      }

      // ゲート扉開閉＆封印消滅
      if (zone.cleared) {
        if (gate.openProgress < 1) {
          gate.openProgress = Math.min(1, gate.openProgress + dt * 1.45);
          const ease = 1 - Math.pow(1 - gate.openProgress, 3);
          const offset = THREE.MathUtils.lerp(gate.doorClosedOffsetX, gate.doorOpenOffsetX, ease);
          gate.leftDoor.position.x = -offset;
          gate.rightDoor.position.x = offset;

          gate.sealMat.opacity = Math.max(0, (1 - gate.openProgress * 1.6) * 0.34);
          if (gate.sealMat.opacity <= 0.01) {
            gate.sealMesh.visible = false;
          }
        }
      } else {
        gate.sealMat.opacity = 0.24 + Math.sin(elapsedSec * 3.4 + zi) * 0.09;
        if (gate.padGroup.visible) {
          const pulse = 1 + Math.sin(elapsedSec * 4.5) * 0.07;
          gate.padRingMesh.scale.set(pulse, pulse, 1);
        }
      }

      // 解放時の光柱フェード
      if (gate.pillarTimer > 0) {
        gate.pillarTimer = Math.max(0, gate.pillarTimer - dt);
        const maxT = zone.config.zoneIndex === FRONTIER_AREA_COUNT ? 2.1 : 1.45;
        const ratio = gate.pillarTimer / maxT;
        gate.pillarMat.opacity = ratio * 0.72;
        const rScale = 1 + (1 - ratio) * 0.65;
        gate.pillarMesh.scale.set(rScale, 1, rScale);
        if (gate.pillarTimer <= 0) {
          gate.pillarMesh.visible = false;
        }
      }

      // 村人NPCの待機ボブ・手振り・マーカー脈動
      const vil = zone.villager;
      vil.group.position.y = Math.abs(Math.sin(elapsedSec * 3.1 + zi)) * 0.05;
      vil.armMesh.rotation.z = -0.45 + Math.sin(elapsedSec * 5.0 + zi) * 0.26;
      if (vil.markerSprite.visible) {
        const isActiveNew = vil.markerMode === 'active_new';
        vil.markerSprite.position.y = 2.15 + Math.sin(elapsedSec * (isActiveNew ? 5.2 : 3.4) + zi) * 0.13;
        const mScale = isActiveNew ? 1.08 + Math.sin(elapsedSec * 6.0) * 0.12 : 0.92;
        vil.markerSprite.scale.set(mScale, mScale, 1);
      }
      if (vil.ringMesh.visible) {
        const vPulse = 1 + Math.sin(elapsedSec * 3.6 + zi) * 0.06;
        vil.ringMesh.scale.set(vPulse, vPulse, 1);
      }

      // 宝箱アニメ
      for (let ci = 0; ci < zone.chests.length; ci++) {
        const chest = zone.chests[ci]!;
        if (chest.opened) {
          if (chest.openProgress < 1) {
            chest.openProgress = Math.min(1, chest.openProgress + dt * 3.6);
            const ease = 1 - Math.pow(1 - chest.openProgress, 3);
            chest.lidPivot.rotation.x = -Math.PI * 0.62 * ease;
          }
        } else {
          chest.sparkleMesh.position.y = 1.45 + Math.sin(elapsedSec * 3.6 + ci * 1.7 + zi) * 0.14;
          chest.sparkleMesh.rotation.y += dt * 2.2;
          const rPulse = 1 + Math.sin(elapsedSec * 3.8 + ci) * 0.08;
          chest.ringMesh.scale.set(rPulse, rPulse, 1);
        }
      }

      // 単一特産リソース採取ノードの呼吸・イノシシ徘徊・リスポーン更新
      for (let ni = 0; ni < zone.nodes.length; ni++) {
        const node = zone.nodes[ni]!;
        if (!node.ready) {
          node.cooldownSec = Math.max(0, node.cooldownSec - dt);
          const progress = 1 - node.cooldownSec / node.maxCooldownSec;
          const fillScale = Math.max(0.05, progress);
          node.cooldownFillMesh.scale.set(fillScale, 1, fillScale);
          if (node.cooldownSec <= 0) {
            node.ready = true;
            node.popScale = 0.05;
            node.cooldownFillMesh.visible = false;
            node.worldX = node.homeX;
            node.worldZ = node.homeZ;
            node.group.position.set(node.homeX, 0, node.homeZ);
          }
        } else {
          if (node.popScale < 1) {
            node.popScale = Math.min(1, node.popScale + dt * 3.8);
          }
          if (node.isWanderingBoar) {
            // イノシシが狩場内を元気にトコトコ徘徊＆上下跳ね
            const t = elapsedSec * 1.15 + node.phaseOffset;
            const ox = Math.cos(t) * 1.05;
            const oz = Math.sin(t * 1.35) * 0.85;
            const vx = -Math.sin(t) * 1.05;
            const vz = Math.cos(t * 1.35) * 0.85 * 1.35;
            node.worldX = node.homeX + ox;
            node.worldZ = node.homeZ + oz;
            node.group.position.set(node.worldX, 0, node.worldZ);
            node.visualGroup.rotation.y = Math.atan2(-vz, vx);
            node.visualGroup.position.y = Math.abs(Math.sin(elapsedSec * 7.5 + node.phaseOffset)) * 0.14;
            node.visualGroup.scale.setScalar(node.popScale);
          } else {
            const bob = 1 + Math.sin(elapsedSec * 2.8 + node.phaseOffset) * 0.04;
            node.visualGroup.scale.set(node.popScale * bob, node.popScale * bob, node.popScale * bob);
            if (
              node.def.kind === 'crystal_vein' ||
              node.def.kind === 'relic_crate' ||
              node.def.itemId === 'jade_magatama' ||
              node.def.itemId === 'steam_gear' ||
              node.def.itemId === 'quantum_core' ||
              node.def.itemId === 'fish' ||
              node.def.itemId === 'energy_cell'
            ) {
              node.visualGroup.rotation.y += dt * 0.72;
            } else if (node.def.itemId === 'log' || node.def.kind === 'ancient_tree') {
              node.visualGroup.rotation.z = Math.sin(elapsedSec * 1.8 + node.phaseOffset) * 0.035;
            }
          }
          const rPulse = 1 + Math.sin(elapsedSec * 3.2 + node.phaseOffset) * 0.06;
          node.auraRingMesh.scale.set(rPulse, rPulse, 1);
        }
      }

      // バフ祠のクリスタル回転・クールダウンゲージ更新
      const shrine = zone.shrine;
      if (shrine.cooldownSec > 0) {
        shrine.cooldownSec = Math.max(0, shrine.cooldownSec - dt);
        const readyRatio = 1 - shrine.cooldownSec / shrine.maxCooldownSec;
        const sc = Math.max(0.06, readyRatio);
        shrine.cooldownFillMesh.scale.set(sc, 1, sc);
        shrine.crystalMesh.scale.setScalar(0.55);
        shrine.crystalMesh.position.y = 2.0;
        shrine.crystalMesh.rotation.y += dt * 0.8;
      } else {
        shrine.cooldownFillMesh.scale.set(1, 1, 1);
        shrine.crystalMesh.scale.setScalar(1);
        shrine.crystalMesh.position.y = 2.25 + Math.sin(elapsedSec * 3.2 + zi) * 0.14;
        shrine.crystalMesh.rotation.y += dt * 2.0;
        const sPulse = 1 + Math.sin(elapsedSec * 4.0 + zi) * 0.07;
        shrine.ringMesh.scale.set(sPulse, sPulse, 1);
      }
    }

    if (groundColorDirty && this.groundInstMesh?.instanceColor) {
      this.groundInstMesh.instanceColor.needsUpdate = true;
    }

    // 4. バーストパーティクル更新（ゼロGC・必要時のみGPU転送）
    if (this.burstDirty) {
      let anyParticleActive = false;
      for (let i = 0; i < this.burstPool.length; i++) {
        const p = this.burstPool[i]!;
        if (p.life <= 0) {
          this.burstMesh.setMatrixAt(i, this.hiddenMatrix);
          continue;
        }
        anyParticleActive = true;
        p.life = Math.max(0, p.life - dt);
        p.vy -= 9.5 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const s = (p.life / p.maxLife) * p.scale;
        this.dummy.position.set(p.x, Math.max(0.05, p.y), p.z);
        this.dummy.rotation.set(p.life * 7, i, p.life * 4);
        this.dummy.scale.setScalar(Math.max(0.001, s));
        this.dummy.updateMatrix();
        this.burstMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.burstMesh.instanceMatrix.needsUpdate = true;
      this.burstDirty = anyParticleActive;
    }
  }

  /** 時代進化時・破棄時に全GPUリソース（加工ステーション＆アイテムプール含む）を100%解放する */
  public dispose(): void {
    for (const zone of this.zones) {
      zone.processorStation?.dispose();
      zone.processorStation = null;
    }
    this.activeProcessorsScratch.length = 0;
    this.itemPool.dispose();

    for (const im of this.ownedInstancedMeshes) {
      im.dispose();
    }
    this.ownedInstancedMeshes.length = 0;
    this.groundInstMesh = null;

    for (const g of this.ownedGeometries) {
      g.dispose();
    }
    this.ownedGeometries.length = 0;
    this.geoCache.clear();

    for (const m of this.ownedMaterials) {
      m.dispose();
    }
    this.ownedMaterials.length = 0;

    for (const t of this.ownedTextures) {
      t.dispose();
    }
    this.ownedTextures.length = 0;

    this.zones.length = 0;
    this.zoneById.clear();
    this.nodeById.clear();
    this.shortcutFences.length = 0;
    this.burstPool.length = 0;
    this.activeBuff = null;
    this.rootGroup.clear();
  }
}
