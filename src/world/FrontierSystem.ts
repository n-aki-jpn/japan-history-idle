import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { TILE_SIZE } from '../data/eras';
import {
  FRONTIER_ZONE_DEPTH_TILES,
  FRONTIER_ZONE_WIDTH_TILES,
  frontierLocalToWorld,
  getFrontierZoneGridBounds,
  getFrontierZonesForEra,
  type FrontierZoneGridBounds,
} from '../data/frontier';
import { ITEM_DEFS } from '../data/items';
import type {
  EraConfig,
  EraId,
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
}

/** HUD・ゲームループ連携用のフロンティア現在状態スナップショット */
export interface FrontierStateSnapshot {
  eraId: EraId;
  clearedZones: number;
  totalZones: number;
  activeZoneIndex: number | null;
  playerCurrentZone: number;
  currentZoneName: string;
  nearestActiveGateDist: number;
  activeGate: {
    zoneId: string;
    zoneIndex: 1 | 2 | 3;
    zoneName: string;
    subtitle: string;
    guideName: string;
    guideLine: string;
    objectiveLabel: string;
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

interface ChestRuntime {
  def: FrontierChestDef;
  zoneIndex: 1 | 2 | 3;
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
  zoneIndex: 1 | 2 | 3;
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
  zoneIndex: 1 | 2 | 3;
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
  guideGroup: THREE.Group;
  guideArmMesh: THREE.Mesh;
  guideMarkerSprite: THREE.Sprite;
  guideMarkerMat: THREE.SpriteMaterial;
  guideMarkerTex: THREE.CanvasTexture;
  guideMarkerCanvas: HTMLCanvasElement;
  openProgress: number;
  stargateSpinner?: THREE.Object3D;
}

interface ZoneRuntime {
  config: FrontierZoneConfig;
  bounds: FrontierZoneGridBounds;
  unlocked: boolean;
  totalCurrencyCost: number;
  remainingCurrency: number;
  inFlightCurrency: number;
  requiredMaterials: MaterialCostItem[];
  remainingMaterials: Record<string, number>;
  inFlightMaterials: Record<string, number>;
  groundMat: THREE.MeshToonMaterial;
  brightGroundColor: THREE.Color;
  dimmedGroundColor: THREE.Color;
  mistMesh: THREE.Mesh;
  mistMat: THREE.MeshBasicMaterial;
  mistOpacity: number;
  gate: GateRuntime;
  chests: ChestRuntime[];
  nodes: ResourceNodeRuntime[];
  shrine: ShrineRuntime;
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

const NODE_RESPAWN_COOLDOWN_SEC = 8.0;
const DEFAULT_CHEST_RADIUS = 2.15;
const DEFAULT_SHRINE_RADIUS = 2.0;
const BURST_POOL_SIZE = 48;

/**
 * 北進RPGフロンティア開拓システム
 * - 拠点の北側から3段階のRPGフロンティア区画へ進む街道・3D関所ゲート・ガイドNPC・宝箱・高価値採取ノード・バフ祠を管理
 * - 60fps維持のため反復タイル・沿道灯籠・パーティクルを InstancedMesh 化し、毎フレーム new を行わない
 * - 時代進化時は dispose() で全ジオメトリ・マテリアル・テクスチャを100%解放する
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

  private readonly approachSouthZ: number;
  private readonly gate1WorldZ: number;

  private readonly burstMesh: THREE.InstancedMesh;
  private readonly burstPool: BurstParticle[] = [];
  private burstDirty = false;
  private readonly dummy = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly lastPlayerPos = new THREE.Vector3(0, 0, 0);
  private hasPlayerPos = false;

  /** 発動中の祠RPGバフ（速度 / 採取 / 収益） */
  private activeBuff: FrontierActiveBuffInfo | null = null;

  /** 他時代の進行を消さずにセーブへマージするための保持データ */
  private preservedSaveState: FrontierSaveState = {};

  constructor(era: EraConfig, palette: ToonMaterialPalette) {
    this.era = era;
    this.palette = palette;

    const M = era.mapHalfExtentTiles;
    this.approachSouthZ = -(M + 0.5) * TILE_SIZE;
    const zone1Bounds = getFrontierZoneGridBounds(era, 1);
    this.gate1WorldZ = zone1Bounds.gateWorldZ;

    // 1. 拠点北端から第1関所へ直結するアプローチ街道
    this.buildApproachRoad();

    // 2. 時代固有の3つのフロンティア区画を構築
    const zoneConfigs = getFrontierZonesForEra(era.id);
    for (let i = 0; i < zoneConfigs.length; i++) {
      const cfg = zoneConfigs[i]!;
      const bounds = getFrontierZoneGridBounds(era, cfg.zoneIndex);
      const runtime = this.buildZone(cfg, bounds);
      this.zones.push(runtime);
      this.zoneById.set(cfg.id, runtime);
    }

    // 3. 全3区画の装飾タイル・沿道灯籠／旗を InstancedMesh で一括バッチ生成（ドローコール最小化）
    this.buildBatchedZoneDecorations();

    // 4. 解放・宝箱・採取・祠用のゼロGCバーストパーティクルプール
    const burstGeo = this.cachedGeo('fr_burst_oct', () => new THREE.OctahedronGeometry(0.15, 0));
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
    const southEdgeZ = this.approachSouthZ + 0.35;
    const northEdgeZ = this.gate1WorldZ - 0.5;
    const len = Math.max(2.0, southEdgeZ - northEdgeZ);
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
    const stepGeo = this.cachedGeo('fr_approach_step', () => new THREE.BoxGeometry(1.4, 0.014, 0.36));
    const stepMat = this.palette.basic(`fr_approach_step_${this.era.id}`, {
      color: this.era.id === 'reiwa' ? 0x56f4ff : 0xfff0b8,
      transparent: true,
      opacity: 0.62,
    });
    const stepCount = Math.max(2, Math.floor(len / 1.5));
    const stepInst = new THREE.InstancedMesh(stepGeo, stepMat, stepCount);
    for (let i = 0; i < stepCount; i++) {
      const z = THREE.MathUtils.lerp(southEdgeZ - 0.7, this.gate1WorldZ + 1.5, i / Math.max(1, stepCount - 1));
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

  /** 1つのフロンティア区画（地面・中央道・封印霧・3D関所ゲート・ガイドNPC・宝箱・採取ノード・祠）を構築 */
  private buildZone(config: FrontierZoneConfig, bounds: FrontierZoneGridBounds): ZoneRuntime {
    const zoneW = FRONTIER_ZONE_WIDTH_TILES * TILE_SIZE;
    const zoneD = FRONTIER_ZONE_DEPTH_TILES * TILE_SIZE;

    // 1. 区画地面スラブ（パレットの3階調パステルToonグラデーションを継承し、解放前は暗く・解放後は鮮やかに変化）
    const brightGroundColor = new THREE.Color(config.groundColor);
    const dimmedGroundColor = brightGroundColor.clone().multiplyScalar(0.68).lerp(new THREE.Color(0x52647a), 0.25);
    const groundMat = this.trackMat(
      this.palette.toon(`fr_ground_base_${config.id}`, config.groundColor).clone()
    );
    groundMat.color.copy(dimmedGroundColor);
    const groundGeo = this.cachedGeo('fr_zone_ground', () => new THREE.BoxGeometry(zoneW, 0.032, zoneD));
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.set(bounds.centerWorldX, 0.016, bounds.centerWorldZ);
    groundMesh.receiveShadow = true;
    this.rootGroup.add(groundMesh);

    // 2. 区画中央を貫くRPG街道と縁石
    const roadGeo = this.cachedGeo('fr_zone_road', () => new THREE.BoxGeometry(3.6, 0.022, zoneD));
    const roadMat = this.palette.toon(`fr_road_${config.id}`, config.roadColor);
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.position.set(bounds.centerWorldX, 0.024, bounds.centerWorldZ);
    roadMesh.receiveShadow = true;
    this.rootGroup.add(roadMesh);

    const trimGeo = this.cachedGeo('fr_zone_road_trim', () => new THREE.BoxGeometry(0.2, 0.034, zoneD));
    const trimMat =
      this.era.id === 'reiwa'
        ? this.palette.basic(`fr_trim_r_${config.id}`, { color: config.accentColor })
        : this.palette.toon(`fr_trim_${config.id}`, 0xf3e4c4);
    for (const sx of [-1.85, 1.85]) {
      const trim = new THREE.Mesh(trimGeo, trimMat);
      trim.position.set(bounds.centerWorldX + sx, 0.027, bounds.centerWorldZ);
      this.rootGroup.add(trim);
    }

    // 区画の左右外周をさりげなく縁取る境界リボン
    const edgeGeo = this.cachedGeo('fr_zone_edge', () => new THREE.BoxGeometry(0.32, 0.05, zoneD));
    const edgeMat = this.palette.toon(`fr_edge_${config.id}`, config.accentColor);
    for (const sx of [-zoneW * 0.5 + 0.16, zoneW * 0.5 - 0.16]) {
      const edge = new THREE.Mesh(edgeGeo, edgeMat);
      edge.position.set(bounds.centerWorldX + sx, 0.03, bounds.centerWorldZ);
      this.rootGroup.add(edge);
    }

    // 3. 未解放エリアを包む神秘的な封印ミスト（解放で滑らかに消滅）
    const mistGeo = this.cachedGeo('fr_zone_mist', () => {
      const g = new THREE.PlaneGeometry(zoneW * 0.98, zoneD * 0.94);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const mistMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: this.era.id === 'reiwa' ? 0x6ce8ff : 0xd8ecff,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    const mistMesh = new THREE.Mesh(mistGeo, mistMat);
    mistMesh.position.set(bounds.centerWorldX, 0.62, bounds.centerWorldZ - 0.6);
    mistMesh.renderOrder = 3;
    this.rootGroup.add(mistMesh);

    // 4. 3Dモニュメンタル関所ゲート＋ガイドNPC
    const gate = this.buildGateAndGuide(config, bounds);

    // 5. RPG宝箱（2基）
    const chests: ChestRuntime[] = [];
    for (const cDef of config.chests) {
      const pos = frontierLocalToWorld(bounds, cDef.localX, cDef.localZ);
      chests.push(this.buildChest(cDef, config.zoneIndex, pos.x, pos.z));
    }

    // 6. 高価値フロンティア採取ノード（3基）
    const nodes: ResourceNodeRuntime[] = [];
    for (let i = 0; i < config.nodes.length; i++) {
      const nDef = config.nodes[i]!;
      const pos = frontierLocalToWorld(bounds, nDef.localX, nDef.localZ);
      const node = this.buildResourceNode(nDef, config.id, config.zoneIndex, pos.x, pos.z, i * 1.9);
      nodes.push(node);
      this.nodeById.set(nDef.id, node);
    }

    // 7. バフ祠・キャンプ（1基）
    const shrinePos = frontierLocalToWorld(bounds, config.shrine.localX, config.shrine.localZ);
    const shrine = this.buildShrine(config.shrine, config.zoneIndex, shrinePos.x, shrinePos.z);

    // 8. 必要通貨・資材コスト初期化
    const requiredMaterials: MaterialCostItem[] = (config.mission.materials ?? []).map((m) => ({
      itemId: m.itemId,
      amount: m.amount,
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
      unlocked: false,
      totalCurrencyCost: config.mission.currencyCost,
      remainingCurrency: config.mission.currencyCost,
      inFlightCurrency: 0,
      requiredMaterials,
      remainingMaterials,
      inFlightMaterials,
      groundMat,
      brightGroundColor,
      dimmedGroundColor,
      mistMesh,
      mistMat,
      mistOpacity: 0.28,
      gate,
      chests,
      nodes,
      shrine,
    };

    this.redrawGateBadge(runtime);
    return runtime;
  }

  /** 全3区画の装飾敷石＆沿道灯籠・旗を InstancedMesh で一括生成 */
  private buildBatchedZoneDecorations(): void {
    const id = this.era.id;

    // 1. 区画内のアクセント敷石パターン（左右広場に控えめに配置）
    const tilePositions: { x: number; z: number }[] = [];
    const postPositions: { x: number; z: number; accent: number }[] = [];

    for (const zone of this.zones) {
      const b = zone.bounds;
      for (let gz = b.minGridZ + 1; gz <= b.maxGridZ - 1; gz += 2) {
        const wz = gz * TILE_SIZE;
        for (const gx of [-3, 3]) {
          tilePositions.push({ x: gx * TILE_SIZE, z: wz });
        }
        // 中央道両脇の灯籠／旗ポスト
        postPositions.push({ x: -2.25, z: wz, accent: zone.config.accentColor });
        postPositions.push({ x: 2.25, z: wz, accent: zone.config.accentColor });
      }
    }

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

  /** 時代・区画ごとの3Dモニュメンタル関所ゲート、開閉扉、封印バリア、ガイドNPCを構築 */
  private buildGateAndGuide(config: FrontierZoneConfig, bounds: FrontierZoneGridBounds): GateRuntime {
    const g = new THREE.Group();
    g.position.set(bounds.centerWorldX, 0, bounds.gateWorldZ);

    const style = config.gateStyle;
    const isGrand = config.zoneIndex === 3;
    const isMid = config.zoneIndex === 2;
    const pillarH = isGrand ? 4.9 : isMid ? 4.3 : 3.8;
    const gateHalfW = 2.45;
    const styleInfo = this.getGatePaletteColors(style, config.accentColor);

    const primaryMat = this.palette.toon(`fr_g_pri_${style}`, styleInfo.primary);
    const secondaryMat = this.palette.toon(`fr_g_sec_${style}`, styleInfo.secondary);
    const accentMat =
      this.era.id === 'reiwa'
        ? this.palette.basic(`fr_g_acc_r_${style}`, { color: styleInfo.accent })
        : this.palette.toon(`fr_g_acc_${style}`, styleInfo.accent);
    const doorMat = this.palette.toon(`fr_g_door_${style}`, styleInfo.door);

    // 1. 左右の重厚な門柱＆基壇
    const baseGeo = this.cachedGeo('fr_gate_base', () => new THREE.BoxGeometry(1.15, 0.65, 1.15));
    const colGeo = this.cachedGeo(
      `fr_gate_col_${pillarH}`,
      () =>
        this.era.id === 'meiji' || this.era.id === 'reiwa'
          ? new THREE.BoxGeometry(0.74, pillarH, 0.74)
          : new THREE.CylinderGeometry(0.32, 0.42, pillarH, 8)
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

      // 柱頭飾り（縄文炎・江戸擬宝珠・明治ガス灯・令和クリスタル）
      const capGeo = this.cachedGeo('fr_gate_cap', () => new THREE.OctahedronGeometry(0.34, 0));
      const cap = new THREE.Mesh(capGeo, accentMat);
      cap.position.set(sx, pillarH + 0.62, 0);
      g.add(cap);
    }

    // 2. ゲート上部の時代別アーチ・屋根・スターゲートリング
    let stargateSpinner: THREE.Object3D | undefined;
    const beamGeo = this.cachedGeo('fr_gate_beam', () => new THREE.BoxGeometry(gateHalfW * 2 + 1.8, 0.52, 0.82));
    const mainBeam = new THREE.Mesh(beamGeo, primaryMat);
    mainBeam.position.set(0, pillarH + 0.12, 0);
    mainBeam.castShadow = true;
    g.add(mainBeam);

    if (style.startsWith('jomon')) {
      // 縄文：大梁＋しめ縄風縄飾り＋最奥は太陽の黄金輪
      const upperBeam = new THREE.Mesh(
        this.cachedGeo('fr_jomon_top', () => new THREE.BoxGeometry(gateHalfW * 2 + 2.4, 0.32, 0.66)),
        secondaryMat
      );
      upperBeam.position.set(0, pillarH + 0.55, 0);
      g.add(upperBeam);
      if (isGrand) {
        const sunRing = new THREE.Mesh(
          this.cachedGeo('fr_jomon_sun', () => new THREE.TorusGeometry(0.88, 0.14, 8, 20)),
          accentMat
        );
        sunRing.position.set(0, pillarH + 1.45, 0);
        g.add(sunRing);
        stargateSpinner = sunRing;
      }
    } else if (style.startsWith('edo')) {
      // 江戸：瓦屋根＋大棟＋最奥は金の鯱鉾
      const roof = new THREE.Mesh(
        this.cachedGeo('fr_edo_roof', () => new THREE.ConeGeometry(gateHalfW + 1.8, 1.35, 4)),
        secondaryMat
      );
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.2, 1, 0.48);
      roof.position.set(0, pillarH + 0.96, 0);
      roof.castShadow = true;
      g.add(roof);
      if (isGrand) {
        const shachiGeo = this.cachedGeo('fr_edo_shachi', () => new THREE.ConeGeometry(0.22, 0.72, 6));
        for (const sx of [-1.4, 1.4]) {
          const sh = new THREE.Mesh(shachiGeo, accentMat);
          sh.position.set(sx, pillarH + 1.72, 0);
          sh.rotation.z = sx < 0 ? 0.22 : -0.22;
          g.add(sh);
        }
      }
    } else if (style.startsWith('meiji')) {
      // 明治：白石キーストーン・鉄骨トラス・銅板ドーム
      const keystone = new THREE.Mesh(
        this.cachedGeo('fr_meiji_key', () => new THREE.BoxGeometry(1.2, 0.9, 0.96)),
        secondaryMat
      );
      keystone.position.set(0, pillarH + 0.28, 0);
      g.add(keystone);
      if (isGrand) {
        const dome = new THREE.Mesh(
          this.cachedGeo('fr_meiji_dome', () => new THREE.SphereGeometry(1.35, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55)),
          this.palette.toon('fr_meiji_copper', 0x3b8f82)
        );
        dome.position.set(0, pillarH + 0.55, 0);
        g.add(dome);
      }
    } else {
      // 令和：ホログラムゲート／レーザーゲート／回転スターゲート
      const neonBar = new THREE.Mesh(
        this.cachedGeo('fr_reiwa_bar', () => new THREE.BoxGeometry(gateHalfW * 2 + 1.2, 0.16, 0.92)),
        accentMat
      );
      neonBar.position.set(0, pillarH - 0.12, 0);
      g.add(neonBar);
      const ringRadius = isGrand ? 1.42 : 0.85;
      const holoRing = new THREE.Mesh(
        this.cachedGeo(`fr_reiwa_ring_${ringRadius}`, () => new THREE.TorusGeometry(ringRadius, 0.11, 10, 26)),
        accentMat
      );
      holoRing.position.set(0, pillarH + (isGrand ? 1.55 : 1.05), 0);
      g.add(holoRing);
      stargateSpinner = holoRing;
    }

    // 3. 左右の開閉扉パネル（解放時に外へスライド開放）
    const doorW = gateHalfW - 0.38;
    const doorH = pillarH - 0.45;
    const doorGeo = this.cachedGeo(`fr_door_${doorH.toFixed(1)}`, () => new THREE.BoxGeometry(doorW, doorH, 0.24));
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
    const sealGeo = this.cachedGeo(`fr_seal_${doorH.toFixed(1)}`, () => new THREE.PlaneGeometry(gateHalfW * 1.9, doorH));
    const sealMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: config.accentColor,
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

    // 5. 関所解放時の祝福ライトピラー（上空へ突き抜ける光の柱）
    const pillarGeo = this.cachedGeo('fr_unlock_pillar', () => new THREE.CylinderGeometry(1.1, 1.85, 16, 16, 1, true));
    const pillarMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfff08a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const pillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
    pillarMesh.position.set(0, 8, 0);
    pillarMesh.visible = false;
    pillarMesh.renderOrder = 7;
    g.add(pillarMesh);

    // 6. 関所手前の納品・投資パッド（z = +1.85m）
    const padGroup = new THREE.Group();
    padGroup.position.set(0, 0.045, 1.85);
    const padRingGeo = this.cachedGeo('fr_gate_pad_ring', () => {
      const rg = new THREE.RingGeometry(1.18, 1.48, 28);
      rg.rotateX(-Math.PI / 2);
      return rg;
    });
    const padRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe478,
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
    badgeSprite.position.set(0, pillarH + 2.35, 0.2);
    badgeSprite.scale.set(4.5, 1.8, 1);
    badgeSprite.renderOrder = 14;
    g.add(badgeSprite);

    // 8. 関所の脇に立つRPGガイドNPC（! クエストマーカー付き）
    const guide = this.buildGuideNpc(config);
    guide.group.position.set(-2.55, 0, 1.75);
    guide.group.rotation.y = 0.45;
    g.add(guide.group);

    // 9. 左右のゲート脇を固めるバリケード柵（未解放エリアへ脇から抜けられない視覚的演出）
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
      guideGroup: guide.group,
      guideArmMesh: guide.armMesh,
      guideMarkerSprite: guide.markerSprite,
      guideMarkerMat: guide.markerMat,
      guideMarkerTex: guide.markerTex,
      guideMarkerCanvas: guide.markerCanvas,
      openProgress: 0,
      stargateSpinner,
    };
  }

  /** 関所脇に立つ3DちびRPGガイドNPCと頭上「!」マーカーを生成 */
  private buildGuideNpc(config: FrontierZoneConfig): {
    group: THREE.Group;
    armMesh: THREE.Mesh;
    markerSprite: THREE.Sprite;
    markerMat: THREE.SpriteMaterial;
    markerTex: THREE.CanvasTexture;
    markerCanvas: HTMLCanvasElement;
  } {
    const grp = new THREE.Group();
    const id = this.era.id;

    // 足元ドロップシャドウ
    const shadowGeo = this.cachedGeo('fr_npc_shadow', () => {
      const g = new THREE.CircleGeometry(0.46, 16);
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

    const tunicColor =
      id === 'jomon' ? 0xd88842 : id === 'edo' ? 0x2c5ea8 : id === 'meiji' ? 0x3b4860 : 0x22c8f2;
    const tunicMat = this.palette.toon(`fr_npc_tunic_${id}_${config.zoneIndex}`, tunicColor);
    const skinMat = this.palette.toon('fr_npc_skin', 0xffdec2);
    const hairMat = this.palette.toon('fr_npc_hair', id === 'reiwa' ? 0x38e8ff : 0x2b2320);
    const trimMat = this.palette.toon(`fr_npc_trim_${config.id}`, config.accentColor);

    const body = new THREE.Mesh(
      this.cachedGeo('fr_npc_body', () => new THREE.CylinderGeometry(0.24, 0.34, 0.78, 10)),
      tunicMat
    );
    body.position.y = 0.44;
    body.castShadow = true;

    const head = new THREE.Mesh(
      this.cachedGeo('fr_npc_head', () => new THREE.SphereGeometry(0.29, 12, 10)),
      skinMat
    );
    head.position.y = 1.04;
    head.castShadow = true;

    const hat = new THREE.Mesh(
      this.cachedGeo('fr_npc_hat', () => new THREE.ConeGeometry(0.35, 0.28, 10)),
      id === 'jomon' ? trimMat : hairMat
    );
    hat.position.y = 1.32;
    hat.castShadow = true;

    const armMesh = new THREE.Mesh(
      this.cachedGeo('fr_npc_arm', () => new THREE.CapsuleGeometry(0.08, 0.32, 4, 6)),
      tunicMat
    );
    armMesh.position.set(0.34, 0.72, 0.08);
    armMesh.rotation.z = -0.5;
    armMesh.castShadow = true;

    const leftArm = new THREE.Mesh(
      this.cachedGeo('fr_npc_arm', () => new THREE.CapsuleGeometry(0.08, 0.32, 4, 6)),
      tunicMat
    );
    leftArm.position.set(-0.32, 0.56, 0);
    leftArm.rotation.z = 0.25;

    grp.add(body, head, hat, armMesh, leftArm);

    // RPGクエストマーカー（! / ✓）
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
    markerSprite.position.set(0, 2.08, 0);
    markerSprite.scale.set(0.95, 0.95, 1);
    markerSprite.renderOrder = 15;
    grp.add(markerSprite);

    this.drawGuideMarker(markerCanvas, markerTex, '!');

    return { group: grp, armMesh, markerSprite, markerMat, markerTex, markerCanvas };
  }

  private drawGuideMarker(canvas: HTMLCanvasElement, tex: THREE.CanvasTexture, symbol: '!' | '✓'): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 128, 128);
    const isCheck = symbol === '✓';
    ctx.save();
    ctx.shadowColor = 'rgba(20, 14, 4, 0.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = isCheck ? '#22c55e' : '#ffcf38';
    ctx.beginPath();
    ctx.arc(64, 64, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(64, 64, 46, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = '900 66px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isCheck ? '#ffffff' : '#5e2404';
    ctx.fillText(symbol, 64, 67);
    tex.needsUpdate = true;
  }

  /** 時代別の3D宝箱（開閉フタ＋キラキラダイヤ＋発光リング）を構築 */
  private buildChest(def: FrontierChestDef, zoneIndex: 1 | 2 | 3, wx: number, wz: number): ChestRuntime {
    const id = this.era.id;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    const bodyColor =
      id === 'jomon' ? 0x9c5e2c : id === 'edo' ? 0x26262e : id === 'meiji' ? 0x5c4234 : 0xeef6ff;
    const trimColor =
      id === 'reiwa' ? 0x38eeff : 0xffcf40;

    const bodyMat = this.palette.toon(`fr_chest_body_${id}`, bodyColor);
    const trimMat =
      id === 'reiwa'
        ? this.palette.basic('fr_chest_trim_reiwa', { color: trimColor })
        : this.palette.toon(`fr_chest_trim_${id}`, trimColor, 0xffaa00, 0.25);

    // 地面のゴールド発光リング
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

    // 宝箱本体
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

    // ヒンジ付きフタ（背面縁を軸に開く）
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

    // 頭上のキラキラ黄金ダイヤ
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

  /** 高価値フロンティア採取ノードを構築 */
  private buildResourceNode(
    def: FrontierNodeDef,
    zoneId: string,
    zoneIndex: 1 | 2 | 3,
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
      const rg = new THREE.RingGeometry(0.86, 1.08, 24);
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
      const cg = new THREE.CircleGeometry(0.82, 20);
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
    const priMat = this.palette.toon(`fr_node_p_${def.id}`, itemDef.primaryColor, itemDef.primaryColor, 0.16);
    const secMat = this.palette.toon(`fr_node_s_${def.id}`, itemDef.secondaryColor);
    const goldMat = this.palette.toon('fr_node_gold', 0xffd84a, 0xffaa00, 0.28);

    if (def.kind === 'wild_hunt') {
      // 黄金の大物イノシシ・獲物像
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
      // 輝く大巨木・黄金桑樹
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
      // 豊富な鉱石・石炭の巨大鉱脈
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
      // 未来の高純度クリスタル結晶群
      const mainSpire = new THREE.Mesh(
        this.cachedGeo('fr_n_cry_main', () => new THREE.ConeGeometry(0.46, 1.95, 6)),
        this.palette.basic(`fr_n_cry_glow_${def.id}`, { color: itemDef.primaryColor })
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
      // 時代別の高価値遺物・特級資材クレート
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
  private buildShrine(def: FrontierShrineDef, zoneIndex: 1 | 2 | 3, wx: number, wz: number): ShrineRuntime {
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    const buffColor =
      def.buffKind === 'speed' ? 0x38f2ff : def.buffKind === 'gather' ? 0xffc438 : 0x52ff8a;

    // 地面の発光バフサークル＆クールダウン円
    const ringGeo = this.cachedGeo('fr_shrine_ring', () => {
      const rg = new THREE.RingGeometry(1.18, 1.48, 28);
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
      const cg = new THREE.CircleGeometry(1.12, 24);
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

    // 時代別の祠モニュメント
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
      // 朱塗りのミニ鳥居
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
      // トーテム柱／時計噴水塔／ホログラムコア柱
      const pillar = new THREE.Mesh(
        this.cachedGeo('fr_sh_pillar', () => new THREE.CylinderGeometry(0.24, 0.34, 1.32, 8)),
        baseMat
      );
      pillar.position.y = 0.96;
      pillar.castShadow = true;
      g.add(pillar);
    }

    // 浮遊するバフクリスタル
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

  /** 関所頭上のCanvasバッジ（エリア名＋必要通貨・資材の残量）を描画 */
  private redrawGateBadge(zone: ZoneRuntime): void {
    const canvas = zone.gate.badgeCanvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (zone.unlocked) {
      // 解放済み：スリムなエリア看板プレート
      const cardX = 88;
      const cardY = 128;
      const cardW = w - 176;
      const cardH = 84;
      ctx.save();
      ctx.shadowColor = 'rgba(18, 28, 42, 0.38)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      const grad = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
      grad.addColorStop(0, '#ecfdf5');
      grad.addColorStop(1, '#bbf7d0');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 28);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 28);
      ctx.stroke();

      ctx.font = '900 38px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#14532d';
      ctx.fillText(`✨ ${zone.config.name}`, w * 0.5, cardY + cardH * 0.5 + 2);
      zone.gate.badgeTexture.needsUpdate = true;
      return;
    }

    // 未解放：RPG関所カード（エリア名＋必要通貨・資材ピル）
    const cardX = 20;
    const cardY = 18;
    const cardW = w - 40;
    const cardH = 206;

    ctx.save();
    ctx.shadowColor = 'rgba(20, 14, 6, 0.42)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 6;
    const bgGrad = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
    bgGrad.addColorStop(0, '#fffdf5');
    bgGrad.addColorStop(1, '#ffefc8');
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 34);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#c27018';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 34);
    ctx.stroke();

    // 上段：🔒 関所タイトル
    ctx.font = '900 38px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#4a2106';
    ctx.fillText(`🔒 ${zone.config.name}`, w * 0.5, cardY + 54);

    // 下段：通貨＆資材の残量ピル
    const parts: Array<{ text: string; paid: boolean; isCurrency: boolean }> = [];
    const currencyPaid = zone.remainingCurrency <= 0;
    parts.push({
      text: currencyPaid
        ? `${this.era.currencyIcon}✓`
        : `${this.era.currencyIcon}${zone.remainingCurrency}`,
      paid: currencyPaid,
      isCurrency: true,
    });
    for (const mat of zone.requiredMaterials) {
      const def = ITEM_DEFS[mat.itemId];
      const rem = zone.remainingMaterials[mat.itemId] ?? 0;
      parts.push({
        text: rem <= 0 ? `${def.icon}✓` : `${def.icon}${rem}`,
        paid: rem <= 0,
        isCurrency: false,
      });
    }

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

      ctx.fillStyle = part.paid ? '#dcfce7' : part.isCurrency ? '#ffe590' : '#ffece0';
      ctx.strokeStyle = part.paid ? '#22c55e' : part.isCurrency ? '#c27814' : '#c85a24';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.roundRect(px, pillY, pillW, pillH, 22);
      ctx.fill();
      ctx.stroke();

      let fontSize = parts.length <= 2 ? 44 : 38;
      ctx.font = `900 ${fontSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      const measured = ctx.measureText(part.text).width;
      if (measured > pillW - 18) {
        fontSize = Math.max(22, Math.floor((fontSize * (pillW - 18)) / measured));
        ctx.font = `900 ${fontSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      ctx.strokeText(part.text, cx, cy);
      ctx.fillStyle = part.paid ? '#15803d' : part.isCurrency ? '#7c3604' : '#8c220a';
      ctx.fillText(part.text, cx, cy);
    }

    zone.gate.badgeTexture.needsUpdate = true;
  }

  /** アクティブな関所（次に解放すべき関所）の表示・投資パッド・ガイドマーカーを同期 */
  private refreshActiveGateStates(): void {
    const activeZone = this.getActiveLockedZone();
    for (const zone of this.zones) {
      const isActive = activeZone?.config.id === zone.config.id;
      zone.gate.padGroup.visible = isActive;
      zone.gate.guideMarkerSprite.visible = isActive || zone.unlocked;
      this.drawGuideMarker(
        zone.gate.guideMarkerCanvas,
        zone.gate.guideMarkerTex,
        zone.unlocked ? '✓' : '!'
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

  private getActiveLockedZone(): ZoneRuntime | null {
    for (const zone of this.zones) {
      if (!zone.unlocked) return zone;
    }
    return null;
  }

  private isZoneActiveForInvestment(zone: ZoneRuntime): boolean {
    if (zone.unlocked) return false;
    const active = this.getActiveLockedZone();
    return active?.config.id === zone.config.id;
  }

  private isGateFullyPaid(zone: ZoneRuntime): boolean {
    if (zone.remainingCurrency > 0) return false;
    for (const mat of zone.requiredMaterials) {
      if ((zone.remainingMaterials[mat.itemId] ?? 0) > 0) return false;
    }
    return true;
  }

  /** 関所を解放し、開閉演出・封印消滅・光柱・バーストを発動する */
  private unlockZone(zone: ZoneRuntime, immediate: boolean): void {
    if (zone.unlocked) return;
    zone.unlocked = true;
    zone.remainingCurrency = 0;
    zone.inFlightCurrency = 0;
    for (const mat of zone.requiredMaterials) {
      zone.remainingMaterials[mat.itemId] = 0;
      zone.inFlightMaterials[mat.itemId] = 0;
    }

    if (immediate) {
      zone.gate.openProgress = 1;
      zone.gate.leftDoor.position.x = -zone.gate.doorOpenOffsetX;
      zone.gate.rightDoor.position.x = zone.gate.doorOpenOffsetX;
      zone.gate.sealMesh.visible = false;
      zone.mistOpacity = 0;
      zone.mistMesh.visible = false;
      zone.groundMat.color.copy(zone.brightGroundColor);
    } else {
      zone.gate.pillarTimer = 1.45;
      zone.gate.pillarMesh.visible = true;
      zone.gate.pillarMat.opacity = 0.72;
      this.spawnBurst(zone.bounds.centerWorldX, 1.4, zone.bounds.gateWorldZ, 26);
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
      const speed = 1.8 + Math.random() * 3.1;
      p.x = wx;
      p.y = wy;
      p.z = wz;
      p.vx = Math.cos(angle) * speed;
      p.vy = 3.4 + Math.random() * 2.8;
      p.vz = Math.sin(angle) * speed;
      p.maxLife = 0.55 + Math.random() * 0.35;
      p.life = p.maxLife;
      p.scale = 0.85 + Math.random() * 0.65;
      spawned++;
    }
    if (spawned > 0) {
      this.burstDirty = true;
    }
  }

  // =========================================================================
  // 公開API（IslandWorld / main.ts / HudController 統合用）
  // =========================================================================

  /** 連絡街道および解放済みフロンティア区画内の歩行可能判定 */
  public isPointWalkable(wx: number, wz: number): boolean {
    // 1. 拠点北端〜第1関所手前までの北進アプローチ街道（常に歩行可能）
    if (
      Math.abs(wx) <= 2.2 &&
      wz <= this.approachSouthZ + 0.5 &&
      wz >= this.gate1WorldZ + 1.05
    ) {
      return true;
    }

    // 2. 解放済みフロンティア区画（区画間シームレス接続＆未解放関所手前で停止）
    for (let i = 0; i < this.zones.length; i++) {
      const zone = this.zones[i]!;
      if (!zone.unlocked) break;

      const b = zone.bounds;
      const minX = (b.minGridX - 0.48) * TILE_SIZE;
      const maxX = (b.maxGridX + 0.48) * TILE_SIZE;
      const southZ = (b.maxGridZ + 0.55) * TILE_SIZE;
      const nextZone = this.zones[i + 1];
      const northZ =
        nextZone && !nextZone.unlocked
          ? nextZone.bounds.gateWorldZ + 1.05
          : (b.minGridZ - 0.52) * TILE_SIZE;

      if (wx >= minX && wx <= maxX && wz <= southZ && wz >= northZ) {
        return true;
      }
    }

    return false;
  }

  /** プレイヤー座標が属する区画番号を返す（0 = 拠点、1..3 = フロンティア区画） */
  public getPlayerZoneIndex(px: number, pz: number): number {
    for (const zone of this.zones) {
      const b = zone.bounds;
      const southZ = (b.maxGridZ + 0.5) * TILE_SIZE;
      const northZ = (b.minGridZ - 0.5) * TILE_SIZE;
      const halfW = (FRONTIER_ZONE_WIDTH_TILES * TILE_SIZE) * 0.5 + 1.0;
      if (Math.abs(px - b.centerWorldX) <= halfW && pz <= southZ && pz >= northZ) {
        return zone.config.zoneIndex;
      }
    }
    return 0;
  }

  /** 現在のフロンティア進行・アクティブ関所・バフ状態スナップショットを返す */
  public getStateSnapshot(playerPos?: THREE.Vector3): FrontierStateSnapshot {
    const px = playerPos ? playerPos.x : this.hasPlayerPos ? this.lastPlayerPos.x : 0;
    const pz = playerPos ? playerPos.z : this.hasPlayerPos ? this.lastPlayerPos.z : 0;

    let clearedZones = 0;
    for (const z of this.zones) {
      if (z.unlocked) clearedZones++;
    }

    const active = this.getActiveLockedZone();
    const playerCurrentZone = this.getPlayerZoneIndex(px, pz);
    const currentZoneObj = playerCurrentZone > 0 ? this.zones[playerCurrentZone - 1] : undefined;
    const currentZoneName = currentZoneObj ? currentZoneObj.config.name : '拠点エリア';

    let nearestActiveGateDist = Infinity;
    let activeGate: FrontierStateSnapshot['activeGate'] = null;

    if (active) {
      const gx = active.bounds.centerWorldX;
      const gz = active.bounds.gateWorldZ + 1.2;
      nearestActiveGateDist = Math.hypot(px - gx, pz - gz);

      const requirements: FrontierRequirementSnapshot[] = [
        {
          itemId: 'currency',
          icon: this.era.currencyIcon,
          label: this.era.currencyName,
          remaining: active.remainingCurrency,
          total: active.totalCurrencyCost,
        },
      ];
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
        });
      }

      activeGate = {
        zoneId: active.config.id,
        zoneIndex: active.config.zoneIndex,
        zoneName: active.config.name,
        subtitle: active.config.subtitle,
        guideName: active.config.guideName,
        guideLine: active.config.guideLine,
        objectiveLabel: active.config.mission.objectiveLabel,
        rewardCurrency: active.config.rewardCurrency,
        worldX: gx,
        worldZ: gz,
        remainingCurrency: active.remainingCurrency,
        totalCurrency: active.totalCurrencyCost,
        remainingMaterials,
        requirements,
        readyToClear: this.isGateFullyPaid(active),
      };
    }

    return {
      eraId: this.era.id,
      clearedZones,
      totalZones: this.zones.length,
      activeZoneIndex: active ? active.config.zoneIndex : null,
      playerCurrentZone,
      currentZoneName,
      nearestActiveGateDist,
      activeGate,
      activeBuff: this.activeBuff ? { ...this.activeBuff } : null,
    };
  }

  /** 次に解放すべきアクティブ関所のワールド座標（投資パッド手前）と設定を返す（全解放時は null） */
  public getActiveGateWorldPos(): { x: number; z: number; zone: FrontierZoneConfig } | null {
    const active = this.getActiveLockedZone();
    if (!active) return null;
    return {
      x: active.bounds.centerWorldX,
      z: active.bounds.gateWorldZ + 1.2,
      zone: active.config,
    };
  }

  /** zoneId から設定を取得 */
  public getZoneConfig(zoneId: string): FrontierZoneConfig | null {
    return this.zoneById.get(zoneId)?.config ?? null;
  }

  /** 関所への通貨追加予約可能残高（残額 − 飛行中） */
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
      this.unlockZone(zone, false);
      return true;
    }
    return false;
  }

  /** 関所への資材追加予約可能残数（残数 − 飛行中） */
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
      this.unlockZone(zone, false);
      return true;
    }
    return false;
  }

  /** デバッグ用：次の未解放関所を即座に開門する */
  public forceUnlockNextGate(): FrontierZoneConfig | null {
    const active = this.getActiveLockedZone();
    if (!active) return null;
    this.unlockZone(active, false);
    return active.config;
  }

  /** 解放済み区画内の近い未開封宝箱を自動で開けて報酬情報を返す */
  public tryOpenNearbyChest(
    px: number,
    pz: number,
    radius = DEFAULT_CHEST_RADIUS
  ): { chest: FrontierChestDef; worldX: number; worldZ: number } | null {
    const rSq = radius * radius;
    for (const zone of this.zones) {
      if (!zone.unlocked) continue;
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

  /** 指定半径内で最も近い採取可能なフロンティア高価値ノードを検索 */
  public findNearestHarvestableNode(
    px: number,
    pz: number,
    radius: number
  ): FrontierHarvestableNodeHit | null {
    let best: FrontierHarvestableNodeHit | null = null;
    let bestDistSq = radius * radius;

    for (const zone of this.zones) {
      if (!zone.unlocked) continue;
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
    if (!zone || !zone.unlocked) return null;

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

  /** 解放済み区画内のバフ祠を踏んだ際にバフを起動して定義を返す */
  public tryActivateNearbyShrine(
    px: number,
    pz: number,
    radius = DEFAULT_SHRINE_RADIUS
  ): FrontierShrineDef | null {
    const rSq = radius * radius;
    for (const zone of this.zones) {
      if (!zone.unlocked) continue;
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
    const first = this.zones[0]!.bounds;
    const last = this.zones[this.zones.length - 1]!.bounds;
    return {
      minX: (first.minGridX - 0.5) * TILE_SIZE,
      maxX: (first.maxGridX + 0.5) * TILE_SIZE,
      minZ: (last.minGridZ - 0.5) * TILE_SIZE,
      maxZ: this.approachSouthZ,
    };
  }

  /** セーブ保存用にフロンティア状態を出力（他時代の進行も保持してマージ） */
  public exportSaveState(prevState?: FrontierSaveState): FrontierSaveState {
    const base = prevState ?? this.preservedSaveState;
    const clearedZonesByEra: Partial<Record<EraId, number>> = {
      ...(base.clearedZonesByEra ?? {}),
    };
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
      if (zone.unlocked) {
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
      gateRemainingCurrency,
      gateRemainingMaterials,
      openedChestIds: Array.from(openedSet),
    };
    this.preservedSaveState = result;
    return result;
  }

  /** セーブデータから関所の解放状態・残りコスト・開封済み宝箱を即座に復元 */
  public restoreSaveState(state?: FrontierSaveState): void {
    this.preservedSaveState = state
      ? {
          clearedZonesByEra: state.clearedZonesByEra ? { ...state.clearedZonesByEra } : {},
          gateRemainingCurrency: state.gateRemainingCurrency ? { ...state.gateRemainingCurrency } : {},
          gateRemainingMaterials: state.gateRemainingMaterials
            ? Object.fromEntries(
                Object.entries(state.gateRemainingMaterials).map(([k, v]) => [k, { ...v }])
              )
            : {},
          openedChestIds: state.openedChestIds ? [...state.openedChestIds] : [],
        }
      : {};

    const clearedCount = Math.max(
      0,
      Math.min(this.zones.length, Math.floor(state?.clearedZonesByEra?.[this.era.id] ?? 0))
    );
    const openedChestSet = new Set<string>(state?.openedChestIds ?? []);

    for (const zone of this.zones) {
      const zId = zone.config.id;
      if (zone.config.zoneIndex <= clearedCount) {
        this.unlockZone(zone, true);
      } else {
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
        // 万が一コスト0のまま未解放扱いになっていた場合は1残して整合性を保つ
        if (this.isGateFullyPaid(zone)) {
          zone.remainingCurrency = Math.min(1, zone.totalCurrencyCost);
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

    // 2. 各区画のゲート・封印・光柱・ミスト・ガイドNPC・宝箱・採取ノード・祠の更新
    for (let zi = 0; zi < this.zones.length; zi++) {
      const zone = this.zones[zi]!;
      const gate = zone.gate;

      if (gate.stargateSpinner) {
        gate.stargateSpinner.rotation.z += dt * 0.9;
      }

      // ゲート扉開閉＆封印消滅＆地面明度＆ミストフェード
      if (zone.unlocked) {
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
          zone.groundMat.color.lerpColors(zone.dimmedGroundColor, zone.brightGroundColor, ease);
        }

        if (zone.mistMesh.visible) {
          zone.mistOpacity = Math.max(0, zone.mistOpacity - dt * 0.45);
          zone.mistMat.opacity = zone.mistOpacity;
          if (zone.mistOpacity <= 0.01) {
            zone.mistMesh.visible = false;
          }
        }
      } else {
        // 未解放ゲートの封印バリア＆投資リング脈動
        gate.sealMat.opacity = 0.24 + Math.sin(elapsedSec * 3.4 + zi) * 0.09;
        if (gate.padGroup.visible) {
          const pulse = 1 + Math.sin(elapsedSec * 4.5) * 0.07;
          gate.padRingMesh.scale.set(pulse, pulse, 1);
        }
      }

      // 解放時の光柱フェード
      if (gate.pillarTimer > 0) {
        gate.pillarTimer = Math.max(0, gate.pillarTimer - dt);
        const ratio = gate.pillarTimer / 1.45;
        gate.pillarMat.opacity = ratio * 0.7;
        const rScale = 1 + (1 - ratio) * 0.6;
        gate.pillarMesh.scale.set(rScale, 1, rScale);
        if (gate.pillarTimer <= 0) {
          gate.pillarMesh.visible = false;
        }
      }

      // ガイドNPCの待機ボブ＆手振り＆頭上クエストマーカー
      gate.guideGroup.position.y = Math.abs(Math.sin(elapsedSec * 3.1 + zi)) * 0.05;
      gate.guideArmMesh.rotation.z = -0.45 + Math.sin(elapsedSec * 5.2 + zi) * 0.28;
      if (gate.guideMarkerSprite.visible) {
        gate.guideMarkerSprite.position.y = 2.08 + Math.sin(elapsedSec * 4.2 + zi) * 0.12;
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

      // 高価値採取ノードの呼吸・リスポーン更新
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
          if (node.def.kind === 'crystal_vein' || node.def.kind === 'relic_crate') {
            node.visualGroup.rotation.y += dt * 0.55;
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
