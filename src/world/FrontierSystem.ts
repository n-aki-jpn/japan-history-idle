import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { TILE_SIZE } from '../data/eras';
import {
  FRONTIER_AREA_COUNT,
  FRONTIER_ZONE_DEPTH_TILES,
  FRONTIER_ZONE_WIDTH_TILES,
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
  FrontierGateStyle,
  FrontierNodeDef,
  FrontierNodeKind,
  FrontierSaveState,
  FrontierShrineDef,
  FrontierZoneConfig,
  ItemId,
  MaterialCostItem,
} from '../types/game';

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

/** 各エリアの進行状態要約（時代ワープ＆9エリアマップ画面用） */
export interface FrontierAreaStatusSnapshot {
  zoneId: string;
  zoneIndex: FrontierAreaIndex;
  name: string;
  subtitle: string;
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

/** 採取可能な高価値フロンティアノード検索結果 */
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

/** フロンティアノード採取完了時のドロップ結果 */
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
  worldX: number;
  worldZ: number;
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
  padRingMesh: THREE.Mesh;
  padProgressMesh: THREE.Mesh;
  badgeCanvas: HTMLCanvasElement;
  badgeTexture: THREE.CanvasTexture;
  badgeSprite: THREE.Sprite;
  openProgress: number;
  stargateSpinner?: THREE.Object3D;
  secondarySpinner?: THREE.Object3D;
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

const NODE_RESPAWN_COOLDOWN_SEC = 7.5;
const DEFAULT_VILLAGER_RADIUS = 2.6;
const DEFAULT_CHEST_RADIUS = 2.15;
const DEFAULT_SHRINE_RADIUS = 2.0;
const GATE_PAD_LOCAL_Z = 1.85;
const BURST_POOL_SIZE = 56;

/**
 * 9エリア制・北進RPGフロンティア開拓システム
 * - エリア1（拠点ビレッジの村人＋北門）＋エリア2〜9（北進フロンティア8区画＋最奥・時代ワープ祭壇）を管理
 * - 全8北進区画の地面・街道・縁石・境界帯・敷石・灯籠を InstancedMesh 一括バッチ描画し、モバイル60fpsを維持
 * - 毎フレームの new 割り当てを排除（ゼロGC）、時代進化時は dispose() で全GPUリソースを100%破棄
 */
export class FrontierSystem {
  public readonly rootGroup = new THREE.Group();
  public readonly era: EraConfig;

  private readonly palette: ToonMaterialPalette;
  private readonly zones: ZoneRuntime[] = [];
  private readonly zoneById = new Map<string, ZoneRuntime>();
  private readonly nodeById = new Map<string, ResourceNodeRuntime>();

  private readonly geoCache = new Map<string, THREE.BufferGeometry>();
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly ownedInstancedMeshes: THREE.InstancedMesh[] = [];

  /** エリア2..9の地面スラブ一括 InstancedMesh（エリア到達時に instanceColor を滑らかに明転） */
  private groundInstMesh: THREE.InstancedMesh | null = null;

  private readonly approachSouthZ: number;
  private readonly gate1WorldZ: number;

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

  constructor(era: EraConfig, palette: ToonMaterialPalette) {
    this.era = era;
    this.palette = palette;

    const M = era.mapHalfExtentTiles;
    this.approachSouthZ = -(M + 0.5) * TILE_SIZE;
    const area1Bounds = getFrontierZoneGridBounds(era, 1);
    this.gate1WorldZ = area1Bounds.gateWorldZ;

    // 1. 拠点北端から第1関所へ直結するアプローチ街道（常に歩行可能）
    this.buildApproachRoad();

    // 2. 時代固有の全9エリアを構築（エリア1=拠点ビレッジ、エリア2..9=北進フロンティア8区画）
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

    // 3. エリア2..9の地面・中央街道・縁石・境界リボン・敷石・沿道灯籠をすべて InstancedMesh 一括生成
    this.buildBatchedFrontierTerrainAndDecor();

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

  /** 拠点北端から第1関所へ続く連絡街道（ゲーム開始直後からそのまま北へ歩ける） */
  private buildApproachRoad(): void {
    const southEdgeZ = this.approachSouthZ + 0.45;
    const northEdgeZ = this.gate1WorldZ - 0.35;
    const len = Math.max(2.2, southEdgeZ - northEdgeZ);
    const centerZ = (southEdgeZ + northEdgeZ) * 0.5;

    const roadMat = this.palette.toon(`fr_approach_road_${this.era.id}`, this.era.roadColor);
    const curbColor = this.era.id === 'reiwa' ? 0x4ceeff : 0xf4e4be;
    const curbMat =
      this.era.id === 'reiwa'
        ? this.palette.basic('fr_approach_curb_reiwa', { color: curbColor })
        : this.palette.toon(`fr_approach_curb_${this.era.id}`, curbColor);

    const roadGeo = this.cachedGeo('fr_approach_slab', () => new THREE.BoxGeometry(3.8, 0.02, len));
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.position.set(0, 0.017, centerZ);
    roadMesh.receiveShadow = true;
    this.rootGroup.add(roadMesh);

    const curbGeo = this.cachedGeo('fr_approach_curb', () => new THREE.BoxGeometry(0.22, 0.04, len));
    for (const sx of [-1.95, 1.95]) {
      const curb = new THREE.Mesh(curbGeo, curbMat);
      curb.position.set(sx, 0.022, centerZ);
      this.rootGroup.add(curb);
    }

    // 街道上に北進誘導の矢印ステップを薄く配置
    const stepGeo = this.cachedGeo('fr_approach_step', () => new THREE.BoxGeometry(1.4, 0.014, 0.34));
    const stepMat = this.palette.basic(`fr_approach_step_${this.era.id}`, {
      color: this.era.id === 'reiwa' ? 0x56f4ff : 0xfff0b8,
      transparent: true,
      opacity: 0.62,
    });
    const stepCount = Math.max(2, Math.floor(len / 1.15));
    const stepInst = new THREE.InstancedMesh(stepGeo, stepMat, stepCount);
    for (let i = 0; i < stepCount; i++) {
      const z = THREE.MathUtils.lerp(southEdgeZ - 0.55, this.gate1WorldZ + 0.95, i / Math.max(1, stepCount - 1));
      this.dummy.position.set(0, 0.029, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      stepInst.setMatrixAt(i, this.dummy.matrix);
    }
    stepInst.instanceMatrix.needsUpdate = true;
    this.rootGroup.add(stepInst);
    this.ownedInstancedMeshes.push(stepInst);
  }

  /** 1つのエリア（村人NPC・3D関所ゲート・ランドマーク・宝箱・採取ノード・バフ祠・封印ミスト）を構築 */
  private buildZone(
    config: FrontierZoneConfig,
    bounds: FrontierZoneGridBounds,
    groundInstanceIndex: number
  ): ZoneRuntime {
    const isBaseCamp = config.zoneIndex === 1;
    const zoneW = FRONTIER_ZONE_WIDTH_TILES * TILE_SIZE;
    const zoneD = FRONTIER_ZONE_DEPTH_TILES * TILE_SIZE;

    const brightGroundColor = new THREE.Color(config.groundColor);
    const dimmedGroundColor = brightGroundColor
      .clone()
      .multiplyScalar(0.68)
      .lerp(new THREE.Color(0x52647a), 0.25);

    // 1. エリア2..9用の未到達封印ミスト（エリア解放で滑らかに消滅）
    let mistMesh: THREE.Mesh | null = null;
    let mistMat: THREE.MeshBasicMaterial | null = null;
    if (!isBaseCamp) {
      const mistGeo = this.cachedGeo('fr_zone_mist', () => {
        const g = new THREE.PlaneGeometry(zoneW * 0.98, zoneD * 0.94);
        g.rotateX(-Math.PI / 2);
        return g;
      });
      mistMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: this.era.id === 'reiwa' ? 0x6ce8ff : 0xd8ecff,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
        })
      );
      mistMesh = new THREE.Mesh(mistGeo, mistMat);
      mistMesh.position.set(bounds.centerWorldX, 0.62, bounds.centerWorldZ - 0.35);
      mistMesh.renderOrder = 3;
      this.rootGroup.add(mistMesh);
    }

    // 2. 村人NPC（会話アイコン 💬 / ! / ✓ 付き）
    const villagerPos = frontierLocalToWorld(bounds, config.villager.localX, config.villager.localZ);
    const villager = this.buildVillagerNpc(config, villagerPos.x, villagerPos.z);

    // 3. 3Dモニュメンタル関所ゲート（エリア9北端は壮大な時代ワープ祭壇）
    const gate = this.buildGate(config, bounds);

    // 4. 歴史イベント固有のランドマーク／モニュメント（エリア2..9の南側広場脇）
    let landmarkSpinner: THREE.Object3D | undefined;
    if (!isBaseCamp) {
      const mirrorSign = config.zoneIndex % 2 === 0 ? 1 : -1;
      const lmPos = frontierLocalToWorld(bounds, -mirrorSign * 3.8, 4.8);
      landmarkSpinner = this.buildIncidentLandmark(config, lmPos.x, lmPos.z);
    }

    // 5. RPG宝箱
    const chests: ChestRuntime[] = [];
    for (const cDef of config.chests) {
      const pos = frontierLocalToWorld(bounds, cDef.localX, cDef.localZ);
      chests.push(this.buildChest(cDef, config.zoneIndex, pos.x, pos.z));
    }

    // 6. 単一特産リソース採取ノード（エリア2..9に各3〜4基）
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

    // 8. 必要通貨・資材コスト初期化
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
      mistOpacity: isBaseCamp ? 0 : 0.28,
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
      landmarkSpinner,
    };

    this.redrawGateBadge(runtime);
    return runtime;
  }

  /**
   * エリア2..9の地面スラブ・中央街道・縁石・外周リボン・アクセント敷石・沿道灯籠を
   * すべて InstancedMesh にバッチ化（計7ドローコールで8区画全体を描画）
   */
  private buildBatchedFrontierTerrainAndDecor(): void {
    const frontierZones = this.zones.filter((z) => z.config.zoneIndex >= 2);
    if (frontierZones.length === 0) return;

    const id = this.era.id;
    const zoneW = FRONTIER_ZONE_WIDTH_TILES * TILE_SIZE;
    const zoneD = FRONTIER_ZONE_DEPTH_TILES * TILE_SIZE;
    const count = frontierZones.length;

    // 1. 地面スラブ（白色Toonマテリアル＋instanceColorで区画別パステル色＆到達明転を制御）
    const groundGeo = this.cachedGeo('fr_zone_ground', () => new THREE.BoxGeometry(zoneW, 0.032, zoneD));
    const groundMat = this.trackMat(
      this.palette.toon(`fr_ground_inst_${id}`, 0xffffff).clone()
    );
    const groundInst = new THREE.InstancedMesh(groundGeo, groundMat, count);
    groundInst.receiveShadow = true;

    // 2. 中央RPG街道
    const roadGeo = this.cachedGeo('fr_zone_road', () => new THREE.BoxGeometry(3.6, 0.022, zoneD));
    const roadMat = this.trackMat(
      this.palette.toon(`fr_road_inst_${id}`, 0xffffff).clone()
    );
    const roadInst = new THREE.InstancedMesh(roadGeo, roadMat, count);
    roadInst.receiveShadow = true;

    // 3. 中央街道の左右縁石
    const trimGeo = this.cachedGeo('fr_zone_road_trim', () => new THREE.BoxGeometry(0.2, 0.034, zoneD));
    const trimMat =
      id === 'reiwa'
        ? this.palette.basic('fr_trim_inst_reiwa', { color: 0x4ceeff })
        : this.palette.toon(`fr_trim_inst_${id}`, 0xf3e4c4);
    const trimInst = new THREE.InstancedMesh(trimGeo, trimMat, count * 2);

    // 4. 区画左右外周の境界リボン（instanceColorで区画アクセント色）
    const edgeGeo = this.cachedGeo('fr_zone_edge', () => new THREE.BoxGeometry(0.32, 0.05, zoneD));
    const edgeMat = this.trackMat(
      this.palette.toon(`fr_edge_inst_${id}`, 0xffffff).clone()
    );
    const edgeInst = new THREE.InstancedMesh(edgeGeo, edgeMat, count * 2);

    const tilePositions: { x: number; z: number }[] = [];
    const postPositions: { x: number; z: number }[] = [];

    for (let i = 0; i < count; i++) {
      const zone = frontierZones[i]!;
      const b = zone.bounds;

      // 地面
      this.dummy.position.set(b.centerWorldX, 0.016, b.centerWorldZ);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      groundInst.setMatrixAt(i, this.dummy.matrix);
      groundInst.setColorAt(i, zone.dimmedGroundColor);

      // 街道
      this.dummy.position.set(b.centerWorldX, 0.024, b.centerWorldZ);
      this.dummy.updateMatrix();
      roadInst.setMatrixAt(i, this.dummy.matrix);
      this.tmpColor.setHex(zone.config.roadColor);
      roadInst.setColorAt(i, this.tmpColor);

      // 縁石（左右）
      this.dummy.position.set(b.centerWorldX - 1.85, 0.027, b.centerWorldZ);
      this.dummy.updateMatrix();
      trimInst.setMatrixAt(i * 2, this.dummy.matrix);
      this.dummy.position.set(b.centerWorldX + 1.85, 0.027, b.centerWorldZ);
      this.dummy.updateMatrix();
      trimInst.setMatrixAt(i * 2 + 1, this.dummy.matrix);

      // 境界リボン（左右）
      this.tmpColor.setHex(zone.config.accentColor);
      this.dummy.position.set(b.centerWorldX - zoneW * 0.5 + 0.16, 0.03, b.centerWorldZ);
      this.dummy.updateMatrix();
      edgeInst.setMatrixAt(i * 2, this.dummy.matrix);
      edgeInst.setColorAt(i * 2, this.tmpColor);
      this.dummy.position.set(b.centerWorldX + zoneW * 0.5 - 0.16, 0.03, b.centerWorldZ);
      this.dummy.updateMatrix();
      edgeInst.setMatrixAt(i * 2 + 1, this.dummy.matrix);
      edgeInst.setColorAt(i * 2 + 1, this.tmpColor);

      // 区画内のアクセント敷石＆沿道灯籠
      for (let gz = b.minGridZ + 1; gz <= b.maxGridZ - 1; gz += 2) {
        const wz = gz * TILE_SIZE;
        tilePositions.push({ x: -3 * TILE_SIZE, z: wz });
        tilePositions.push({ x: 3 * TILE_SIZE, z: wz });
        postPositions.push({ x: -2.25, z: wz });
        postPositions.push({ x: 2.25, z: wz });
      }
    }

    groundInst.instanceMatrix.needsUpdate = true;
    if (groundInst.instanceColor) groundInst.instanceColor.needsUpdate = true;
    roadInst.instanceMatrix.needsUpdate = true;
    if (roadInst.instanceColor) roadInst.instanceColor.needsUpdate = true;
    trimInst.instanceMatrix.needsUpdate = true;
    edgeInst.instanceMatrix.needsUpdate = true;
    if (edgeInst.instanceColor) edgeInst.instanceColor.needsUpdate = true;

    this.groundInstMesh = groundInst;
    this.rootGroup.add(groundInst, roadInst, trimInst, edgeInst);
    this.ownedInstancedMeshes.push(groundInst, roadInst, trimInst, edgeInst);

    // 5. アクセント敷石バッチ
    if (tilePositions.length > 0) {
      const patchGeo = this.cachedGeo('fr_tile_patch', () => new THREE.BoxGeometry(2.05, 0.012, 2.05));
      const patchMat = this.palette.basic(`fr_tile_patch_${id}`, {
        color: id === 'reiwa' ? 0xffffff : 0xfff8dc,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const patchInst = new THREE.InstancedMesh(patchGeo, patchMat, tilePositions.length);
      for (let i = 0; i < tilePositions.length; i++) {
        const p = tilePositions[i]!;
        this.dummy.position.set(p.x, 0.036, p.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        patchInst.setMatrixAt(i, this.dummy.matrix);
      }
      patchInst.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(patchInst);
      this.ownedInstancedMeshes.push(patchInst);
    }

    // 6. 時代別の沿道灯籠・街灯・ホロマーカーバッチ
    if (postPositions.length > 0) {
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
      const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, postPositions.length);
      const headInst = new THREE.InstancedMesh(headGeo, headMat, postPositions.length);

      for (let i = 0; i < postPositions.length; i++) {
        const p = postPositions[i]!;
        this.dummy.position.set(p.x, 0.78, p.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        poleInst.setMatrixAt(i, this.dummy.matrix);

        this.dummy.position.set(p.x, 1.72, p.z);
        this.dummy.rotation.set(0, Math.PI * 0.25, 0);
        this.dummy.updateMatrix();
        headInst.setMatrixAt(i, this.dummy.matrix);
      }
      poleInst.instanceMatrix.needsUpdate = true;
      headInst.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(poleInst, headInst);
      this.ownedInstancedMeshes.push(poleInst, headInst);
    }
  }

  /** 各エリアの3D村人NPCと頭上「💬 / ! / ✓」マーカー＆足元会話リングを構築 */
  private buildVillagerNpc(config: FrontierZoneConfig, wx: number, wz: number): VillagerRuntime {
    const grp = new THREE.Group();
    grp.position.set(wx, 0, wz);
    // 中央街道側を向かせる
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

    // 帯・マフラーアクセント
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

  /** エリアごとの歴史イベントを象徴する3Dランドマーク・モニュメントを構築（エリア2..9） */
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

    // 共通の台座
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
        // 縄文立石＆勾玉クレスト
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
        // 火焔型縄文土器モニュメント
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
        // 祭祀トーテム柱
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
        // 太陽の石輪モニュメント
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
        // 街道の一里塚・高札モニュメント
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
        // 朱塗り大灯籠・旗指物モニュメント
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
        // 赤レンガ時計・記念塔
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
        // 蒸気歯車モニュメント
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
      // 令和：ホログラムデータ柱＆回転量子リング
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

  /** 時代・エリアごとの3Dモニュメンタル関所ゲート（エリア9は壮大な時代ワープ祭壇）を構築 */
  private buildGate(config: FrontierZoneConfig, bounds: FrontierZoneGridBounds): GateRuntime {
    const g = new THREE.Group();
    g.position.set(bounds.centerWorldX, 0, bounds.gateWorldZ);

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
    sealMesh.position.set(0, doorH * 0.5 + 0.05, 0.18);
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

    // 6. 関所手前の納品・投資パッド（z = +1.85m）
    const padGroup = new THREE.Group();
    padGroup.position.set(0, 0.045, GATE_PAD_LOCAL_Z);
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
    g.add(padGroup);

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
    badgeSprite.position.set(0, pillarH + (isGrand ? 3.5 : 2.35), 0.2);
    badgeSprite.scale.set(4.5, 1.8, 1);
    badgeSprite.renderOrder = 14;
    g.add(badgeSprite);

    // 8. 左右のゲート脇を固めるバリケード柵（エリア2..9の境界幅にフィット）
    const fenceW = (FRONTIER_ZONE_WIDTH_TILES * TILE_SIZE) * 0.5 - gateHalfW - 0.55;
    if (fenceW > 0.6) {
      const fenceGeo = this.cachedGeo(`fr_fence_${fenceW.toFixed(1)}`, () => new THREE.BoxGeometry(fenceW, 0.72, 0.34));
      for (const side of [-1, 1]) {
        const fence = new THREE.Mesh(fenceGeo, secondaryMat);
        fence.position.set(side * (gateHalfW + 0.55 + fenceW * 0.5), 0.36, 0);
        fence.castShadow = true;
        g.add(fence);
      }
    }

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

  /** 単一特産リソース採取ノード（新9種特産品＋従来資源を明瞭なローポリ形状で識別表示）を構築 */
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

    // 9種の歴史特産アイテムは一目でわかる専用ローポリ造形で構築
    if (def.itemId === 'clay_pot') {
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
    } else if (def.kind === 'wild_hunt') {
      const body = new THREE.Mesh(
        this.cachedGeo('fr_n_boar_b', () => new THREE.BoxGeometry(1.18, 0.72, 0.72)),
        this.palette.toon('fr_n_boar_fur', 0x9c5a2c, 0xffa838, 0.14)
      );
      body.position.y = 0.56;
      body.castShadow = true;
      const head = new THREE.Mesh(
        this.cachedGeo('fr_n_boar_h', () => new THREE.BoxGeometry(0.48, 0.46, 0.54)),
        this.palette.toon('fr_n_boar_head', 0x7c441e)
      );
      head.position.set(0.68, 0.58, 0);
      const crest = new THREE.Mesh(
        this.cachedGeo('fr_n_boar_crest', () => new THREE.OctahedronGeometry(0.24, 0)),
        goldMat
      );
      crest.position.set(0, 1.24, 0);
      visualGroup.add(body, head, crest);
    } else if (def.kind === 'ancient_tree') {
      const trunk = new THREE.Mesh(
        this.cachedGeo('fr_n_tree_tr', () => new THREE.CylinderGeometry(0.24, 0.36, 1.35, 8)),
        this.palette.toon('fr_n_tree_bark', 0x6e4220)
      );
      trunk.position.y = 0.68;
      trunk.castShadow = true;
      const crown1 = new THREE.Mesh(
        this.cachedGeo('fr_n_tree_c1', () => new THREE.ConeGeometry(1.02, 1.45, 8)),
        this.palette.toon('fr_n_tree_leaf', 0x3eb848, 0x86ff68, 0.15)
      );
      crown1.position.y = 1.65;
      crown1.castShadow = true;
      const crown2 = new THREE.Mesh(
        this.cachedGeo('fr_n_tree_c2', () => new THREE.ConeGeometry(0.72, 1.15, 8)),
        goldMat
      );
      crown2.position.y = 2.38;
      visualGroup.add(trunk, crown1, crown2);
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
      worldX: wx,
      worldZ: wz,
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

    // 上段：関所タイトル（会話前は村人への案内）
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

    // 下段：通貨＆資材の残量ピル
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

  /** アクティブな関所・納品パッド・村人マーカーの表示状態を同期 */
  private refreshActiveGateStates(): void {
    const activeZone = this.getActiveUnclearedZone();
    for (const zone of this.zones) {
      const isActive = activeZone?.config.id === zone.config.id;
      const accessible = this.isZoneAccessibleInternal(zone);
      const canDeliver = isActive && (!zone.config.mission.requireTalkToVillager || zone.talked);

      zone.gate.padGroup.visible = canDeliver;
      zone.gate.badgeSprite.visible = accessible || zone.cleared;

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

    const nextZone = this.zones[zone.config.zoneIndex]; // zoneIndex is 1-based, so [zoneIndex] is area k+1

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
        zone.bounds.centerWorldX,
        1.5,
        zone.bounds.gateWorldZ,
        zone.config.zoneIndex === FRONTIER_AREA_COUNT ? 38 : 26
      );
    }

    this.redrawGateBadge(zone);
    this.refreshActiveGateStates();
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

  /** 北進連絡街道および到達可能なフロンティア区画（エリア2..min(9, clearedZones+1)）内の歩行可能判定 */
  public isPointWalkable(wx: number, wz: number): boolean {
    const area1 = this.zones[0];
    const area1Cleared = area1 ? area1.cleared : false;

    // 1. 拠点北端〜第1関所手前までの北進アプローチ街道（常に歩行可能；エリア1クリア後はそのままエリア2へシームレス通過）
    const approachNorthLimit = area1Cleared ? this.gate1WorldZ - 1.6 : this.gate1WorldZ + 0.95;
    if (Math.abs(wx) <= 2.45 && wz <= this.approachSouthZ + 0.55 && wz >= approachNorthLimit) {
      return true;
    }

    // 2. 到達可能な北進フロンティア区画（エリア2..9）
    for (let i = 1; i < this.zones.length; i++) {
      const zone = this.zones[i];
      if (!zone) continue;
      if (!this.isZoneAccessibleInternal(zone)) break;

      const b = zone.bounds;
      const minX = (b.minGridX - 0.48) * TILE_SIZE;
      const maxX = (b.maxGridX + 0.48) * TILE_SIZE;
      const southZ = (b.maxGridZ + 0.55) * TILE_SIZE;
      const northZ = zone.cleared
        ? (b.minGridZ - 0.55) * TILE_SIZE
        : b.gateWorldZ + 0.95;

      if (wx >= minX && wx <= maxX && wz <= southZ && wz >= northZ) {
        return true;
      }
    }

    return false;
  }

  /** ファストトラベル用の安全なエリアスポーン座標（エリア1..9）を返す */
  public getAreaSpawnWorldPos(areaIndex: number): { x: number; z: number } {
    const clamped = Math.max(1, Math.min(this.zones.length, Math.round(areaIndex)));
    if (clamped <= 1) {
      return { x: 0, z: 0 };
    }
    const zone = this.zones[clamped - 1];
    if (!zone) return { x: 0, z: 0 };
    return {
      x: zone.bounds.centerWorldX,
      z: (zone.bounds.maxGridZ - 0.65) * TILE_SIZE,
    };
  }

  /** 指定エリア（1..9）が到達可能か */
  public isAreaAccessible(areaIndex: number): boolean {
    const zone = this.zones[Math.round(areaIndex) - 1];
    if (!zone) return false;
    return this.isZoneAccessibleInternal(zone);
  }

  /** プレイヤー座標が属するエリア番号（1..9）を返す（エリア2..9以外はエリア1=拠点） */
  public getPlayerZoneIndex(px: number, pz: number): FrontierAreaIndex {
    const halfW = (FRONTIER_ZONE_WIDTH_TILES * TILE_SIZE) * 0.5 + 1.0;
    for (let i = 1; i < this.zones.length; i++) {
      const zone = this.zones[i];
      if (!zone) continue;
      const b = zone.bounds;
      const southZ = (b.maxGridZ + 0.5) * TILE_SIZE;
      const northZ = (b.minGridZ - 0.5) * TILE_SIZE;
      if (Math.abs(px - b.centerWorldX) <= halfW && pz <= southZ && pz >= northZ) {
        return zone.config.zoneIndex;
      }
    }
    return 1;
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

    // コスト0の会話専用ステップだった場合はそのまま達成判定
    if (this.isZoneActiveForInvestment(zone) && this.isGateFullyPaid(zone)) {
      this.clearZone(zone, false);
    }
    return true;
  }

  /** 指定エリアの村人と会話済みか */
  public hasTalkedToVillager(zoneId: string): boolean {
    return this.zoneById.get(zoneId)?.talked ?? false;
  }

  /** 現在のアクティブミッション誘導先（未会話なら村人、会話済みなら関所）のワールド座標を返す */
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
      x: active.bounds.centerWorldX,
      z: active.bounds.gateWorldZ + GATE_PAD_LOCAL_Z,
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
      x: active.bounds.centerWorldX,
      z: active.bounds.gateWorldZ + GATE_PAD_LOCAL_Z,
      zone: active.config,
    };
  }

  /** 現在のフロンティア進行・全9エリア状況・アクティブ関所・バフ状態スナップショットを返す */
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
      const gx = active.bounds.centerWorldX;
      const gz = active.bounds.gateWorldZ + GATE_PAD_LOCAL_Z;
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
        name: z.config.name,
        subtitle: z.config.subtitle,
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
      this.spawnBurst(last.bounds.centerWorldX, 1.8, last.bounds.gateWorldZ, 36);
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

  /** 指定半径内で最も近い採取可能なフロンティア特産ノードを検索 */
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

  /** 指定ノードを採取し、ドロップ資材・個数・ワールド座標を返す */
  public harvestNode(nodeId: string): FrontierHarvestResult | null {
    const node = this.nodeById.get(nodeId);
    if (!node || !node.ready) return null;
    const zone = this.zoneById.get(node.zoneId);
    if (!zone || !this.isZoneAccessibleInternal(zone)) return null;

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

  /** フロンティア全体のワールド境界（カメラ俯瞰・デバッグ用） */
  public getFrontierBounds(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const area2 = this.zones[1]?.bounds ?? this.zones[0]!.bounds;
    const last = this.zones[this.zones.length - 1]!.bounds;
    return {
      minX: (area2.minGridX - 0.5) * TILE_SIZE,
      maxX: (area2.maxGridX + 0.5) * TILE_SIZE,
      minZ: (last.minGridZ - 0.5) * TILE_SIZE,
      maxZ: this.approachSouthZ,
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
        // 万が一コスト0のまま未クリア扱いになっていた場合は整合性を保つ
        if (this.isGateFullyPaid(zone) && (zone.totalCurrencyCost > 0 || zone.requiredMaterials.length > 0)) {
          zone.remainingCurrency = Math.min(1, zone.totalCurrencyCost);
        }

        // 到達可能エリア（例：エリア1クリア後のエリア2）は即座に明るくして霧を消す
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

    this.refreshActiveGateStates();
  }

  /** 毎フレームの演出・アニメーション・リスポーン・バフタイマー更新（ゼロGC） */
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

    let groundColorDirty = false;

    // 2. 全9エリアのゲート・封印・光柱・地面明転・ミスト・村人・ランドマーク・宝箱・採取ノード・祠の更新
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

      // 単一特産リソース採取ノードの呼吸・リスポーン更新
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
          }
        } else {
          if (node.popScale < 1) {
            node.popScale = Math.min(1, node.popScale + dt * 3.8);
          }
          const bob = 1 + Math.sin(elapsedSec * 2.8 + node.phaseOffset) * 0.04;
          node.visualGroup.scale.set(node.popScale * bob, node.popScale * bob, node.popScale * bob);
          if (
            node.def.kind === 'crystal_vein' ||
            node.def.kind === 'relic_crate' ||
            node.def.itemId === 'jade_magatama' ||
            node.def.itemId === 'steam_gear' ||
            node.def.itemId === 'quantum_core'
          ) {
            node.visualGroup.rotation.y += dt * 0.65;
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

    // 3. バーストパーティクル更新（ゼロGC・必要時のみGPU転送）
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

  /** 時代進化時・破棄時に全GPUリソースを100%解放する */
  public dispose(): void {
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
    this.burstPool.length = 0;
    this.activeBuff = null;
    this.rootGroup.clear();
  }
}
