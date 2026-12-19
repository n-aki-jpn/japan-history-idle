import * as THREE from 'three';
import type { AssetManager, HybridSpriteHandle } from '../core/AssetManager';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { TILE_SIZE } from '../data/eras';
import { ITEM_DEFS } from '../data/items';
import {
  getStaffCarryCapacity,
  getStaffSpeedMult,
  MAX_STAFF_VISUAL_CARRY,
} from '../data/upgrades';
import type { EraConfig, ItemId, TransportKind, WorkerRole } from '../types/game';
import type { CurrencySystem } from './CurrencySystem';
import type { Era234FieldSystem, EraResourceNode } from './Era234FieldSystem';
import type { CropInstance, ExpansionPadRuntime, IslandWorld } from './IslandWorld';
import { MultiItemInstancedPool } from './ItemStackRenderer';
import type { BoarUnit, ForestTreeUnit, JomonWildernessSystem } from './JomonWildernessSystem';
import type { ProcessorStation } from './ProcessorStation';
import {
  createSlashEffectRig,
  createToolRig,
  ToolActionController,
  type SlashEffectRig,
  type ToolActionKind,
  type ToolPoseOutput,
  type ToolRig,
} from './ToolAction';

/** 施設レベルによる収益倍率 */
export function facilityLevelMult(level: number): number {
  return 1 + 0.45 * (level - 1);
}

/** 偉人バフの実効倍率（レベルが上がるほど効果が伸びる） */
export function managerEffectiveMult(baseMultiplier: number, level: number): number {
  return 1 + (baseMultiplier - 1) * (1 + 0.3 * (level - 1));
}

export interface ActiveBuffs {
  harvestRegrowMult: number;
  deliveryValueMult: number;
  automationSpeedMult: number;
  globalIncomeMult: number;
  vehicleSpeedMult: number;
}

export interface ManagerBadge {
  name: string;
  mult: number;
  label: string;
}

export interface WorkerBreakdown {
  hunter: number;
  lumberjack: number;
  vendor: number;
  villager: number;
  edo_fisher: number;
  edo_miner: number;
  edo_mason: number;
  hikyaku: number;
  meiji_harvester: number;
  meiji_miner: number;
  engineer: number;
  reiwa_harvester: number;
  reiwa_fabricator: number;
  drone: number;
}

const ALL_GROUND_ROLES: readonly Exclude<WorkerRole, 'drone'>[] = [
  'hunter',
  'lumberjack',
  'vendor',
  'villager',
  'edo_fisher',
  'edo_miner',
  'edo_mason',
  'hikyaku',
  'meiji_harvester',
  'meiji_miner',
  'engineer',
  'reiwa_harvester',
  'reiwa_fabricator',
];

interface WorkerAgent {
  id: number;
  role: WorkerRole;
  group: THREE.Group;
  bodyPivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  toolRig: ToolRig;
  toolAction: ToolActionController;
  spriteToolPivot: THREE.Group;
  spriteToolRig: ToolRig;
  slashEffect: SlashEffectRig;
  x: number;
  z: number;
  angle: number;
  state: 0 | 1; // 0=収穫・狩猟・伐採・仕入れに向かう, 1=納品・投入・販売に向かう
  target: CropInstance | null;
  boarTarget: BoarUnit | null;
  treeTarget: ForestTreeUnit | null;
  eraNodeTarget: EraResourceNode | null;
  carry: number;
  carryValue: number;
  carryItemId: ItemId;
  actionCooldown: number;
  phase: number;
  dustTimer: number;
  hybridSprite: HybridSpriteHandle | null;
}

interface WorkerDustParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  scale: number;
}

interface DroneAgent {
  id: number;
  group: THREE.Group;
  rotors: THREE.Mesh[];
  cube: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  state: 0 | 1 | 2; // 0=探索, 1=降下して回収, 2=ハブへ納品
  target: CropInstance | null;
  sourceStationId: string | null;
  carryItemId: ItemId;
  value: number;
  phase: number;
  hybridSprite: HybridSpriteHandle | null;
}

interface Vehicle {
  kind: TransportKind;
  padIndex: number;
  group: THREE.Group;
  clock: number;
  acc: number;
  tickTimer: number;
  flag: boolean;
  angle: number;
  extra: THREE.Object3D[];
  hybridSprite: HybridSpriteHandle | null;
}

const MAX_WORKERS = 24;
const MAX_ROLE_WORKERS = 12;
const MAX_DRONES = 8;
const PUFF_COUNT = 20;
const WORKER_DUST_COUNT = 24;

/**
 * 自動化システム：
 * 人海戦術のNPC（村人・飛脚・技師）→ 完全自律ドローン、自動生産施設、偉人マネージャーのバフ、
 * 時代別の輸送機関（丸木舟・北前船・SL・新幹線）を一括管理する。
 * すべて固定長プール＋InstancedMesh で毎フレームの new を避ける。
 */
export class AutomationSystem {
  public readonly group = new THREE.Group();
  public readonly buffs: ActiveBuffs = {
    harvestRegrowMult: 1,
    deliveryValueMult: 1,
    automationSpeedMult: 1,
    globalIncomeMult: 1,
    vehicleSpeedMult: 1,
  };

  private readonly era: EraConfig;
  private readonly palette: ToonMaterialPalette;
  private readonly world: IslandWorld;
  private readonly currency: CurrencySystem;
  private jomonWilderness: JomonWildernessSystem | null;
  private era234Field: Era234FieldSystem | null;
  private readonly assetManager?: AssetManager;
  private readonly hybridSprites: HybridSpriteHandle[] = [];

  private deliveryRemainder = 0;
  private workerCount = 0;
  private droneCount = 0;
  private readonly workerBaseSpeed: number;
  private staffAbilityLevel = 1;
  private staffSpeedMult = 1;
  private staffCarryMax = 3;
  private policyStaffSpeedMult = 1;
  private policyExtraStaffCarry = 0;
  private policyAutomationSpeedMult = 1;
  private wallEfficiencyMult = 1.0;
  private feverMult = 1.0;
  private isWallBlocked: ((x: number, z: number) => boolean) | null = null;

  private readonly workers: WorkerAgent[] = [];
  private readonly drones: DroneAgent[] = [];
  private readonly workerCargoPool: MultiItemInstancedPool;
  private readonly workerDustMesh: THREE.InstancedMesh;
  private readonly workerDust: WorkerDustParticle[] = [];
  private dustSeed = 1337;
  private readonly vehicles: Vehicle[] = [];
  private readonly roleCounts: WorkerBreakdown = {
    hunter: 0,
    lumberjack: 0,
    vendor: 0,
    villager: 0,
    edo_fisher: 0,
    edo_miner: 0,
    edo_mason: 0,
    hikyaku: 0,
    meiji_harvester: 0,
    meiji_miner: 0,
    engineer: 0,
    reiwa_harvester: 0,
    reiwa_fabricator: 0,
    drone: 0,
  };
  private readonly roleMaxSlots: Record<WorkerRole, number> = {
    hunter: 0,
    lumberjack: 0,
    vendor: 0,
    villager: 0,
    edo_fisher: 0,
    edo_miner: 0,
    edo_mason: 0,
    hikyaku: 0,
    meiji_harvester: 0,
    meiji_miner: 0,
    engineer: 0,
    reiwa_harvester: 0,
    reiwa_fabricator: 0,
    drone: 0,
  };
  private readonly roleSeenScratch: Record<WorkerRole, number> = {
    hunter: 0,
    lumberjack: 0,
    vendor: 0,
    villager: 0,
    edo_fisher: 0,
    edo_miner: 0,
    edo_mason: 0,
    hikyaku: 0,
    meiji_harvester: 0,
    meiji_miner: 0,
    engineer: 0,
    reiwa_harvester: 0,
    reiwa_fabricator: 0,
    drone: 0,
  };

  private readonly facilityAcc: Float64Array;
  private readonly facilityTimer: Float64Array;

  // SL 用（線路・蒸気）＆新幹線高架（マップサイズに応じて動的算出）
  private readonly railR: number;
  private readonly shinkansenViaductZ: number;
  private readonly shinkansenSpan: number;
  private sleeperMesh: THREE.InstancedMesh | null = null;
  private railMesh: THREE.InstancedMesh | null = null;
  private steamMesh: THREE.InstancedMesh | null = null;
  private readonly puffLife = new Float32Array(PUFF_COUNT);
  private readonly puffPos = new Float32Array(PUFF_COUNT * 3);
  private puffTimer = 0;
  private puffCursor = 0;

  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpPosB = new THREE.Vector3();
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpDirA = new THREE.Vector2();
  private readonly tmpDirB = new THREE.Vector2();

  constructor(
    era: EraConfig,
    palette: ToonMaterialPalette,
    world: IslandWorld,
    currency: CurrencySystem,
    jomonWilderness: JomonWildernessSystem | null = null,
    era234Field: Era234FieldSystem | null = null,
    assetManager?: AssetManager
  ) {
    this.era = era;
    this.palette = palette;
    this.world = world;
    this.currency = currency;
    this.jomonWilderness = jomonWilderness;
    this.era234Field = era234Field;
    this.assetManager = assetManager;
    this.facilityAcc = new Float64Array(world.pads.length);
    this.facilityTimer = new Float64Array(world.pads.length);

    this.railR = (this.era.mapHalfExtentTiles + 2.6) * TILE_SIZE;
    this.shinkansenViaductZ = -(this.era.mapHalfExtentTiles + 1.8) * TILE_SIZE;
    this.shinkansenSpan = Math.max(60, (this.era.mapHalfExtentTiles + 5) * TILE_SIZE * 2);

    // NPC プール（全時代で worker_hut 定義に基づくロール別プールを構築）
    const groundRole = this.findRole(false);
    this.workerBaseSpeed =
      groundRole === 'hikyaku' ? 5.2 : groundRole === 'engineer' ? 4.2 : 3.1;

    if (era.id === 'jomon') {
      const rolesOrder: WorkerRole[] = ['hunter', 'lumberjack', 'vendor'];
      let nextId = 0;
      for (const p of this.era.plots) {
        if (p.type === 'worker_hut' && p.workerRole && p.workerRole !== 'drone') {
          this.roleMaxSlots[p.workerRole] += (p.initialWorkers ?? 1) + (p.maxLevel - 1);
        }
      }
      for (const role of rolesOrder) {
        const cap = Math.min(MAX_WORKERS, this.roleMaxSlots[role]);
        this.roleMaxSlots[role] = cap;
        const defaultItem: ItemId =
          role === 'hunter' ? 'raw_meat' : role === 'lumberjack' ? 'log' : 'cooked_meat';
        for (let i = 0; i < cap; i++) {
          const rig = this.buildWorkerMesh(role);
          rig.group.visible = false;
          this.group.add(rig.group);
          this.workers.push({
            id: nextId,
            role,
            group: rig.group,
            bodyPivot: rig.bodyPivot,
            leftArm: rig.leftArm,
            rightArm: rig.rightArm,
            leftLeg: rig.leftLeg,
            rightLeg: rig.rightLeg,
            toolRig: rig.toolRig,
            toolAction: new ToolActionController(),
            spriteToolPivot: rig.spriteToolPivot,
            spriteToolRig: rig.spriteToolRig,
            slashEffect: rig.slashEffect,
            x: 0,
            z: 0.4,
            angle: 0,
            state: 0,
            target: null,
            boarTarget: null,
            treeTarget: null,
            eraNodeTarget: null,
            carry: 0,
            carryValue: 0,
            carryItemId: defaultItem,
            actionCooldown: 0,
            phase: nextId * 0.9,
            dustTimer: (nextId % 4) * 0.05,
            hybridSprite: rig.hybridSprite,
          });
          nextId += 1;
        }
      }
    } else {
      let nextId = 0;
      for (const p of this.era.plots) {
        if (p.type === 'worker_hut' && p.workerRole && p.workerRole !== 'drone') {
          this.roleMaxSlots[p.workerRole] += (p.initialWorkers ?? 1) + (p.maxLevel - 1);
        }
      }
      for (const role of ALL_GROUND_ROLES) {
        const rawCap = this.roleMaxSlots[role];
        if (rawCap <= 0) continue;
        const cap = Math.min(MAX_ROLE_WORKERS, rawCap);
        this.roleMaxSlots[role] = cap;
        const defaultItem = this.defaultItemForRole(role);
        for (let i = 0; i < cap; i++) {
          const rig = this.buildWorkerMesh(role);
          rig.group.visible = false;
          this.group.add(rig.group);
          this.workers.push({
            id: nextId,
            role,
            group: rig.group,
            bodyPivot: rig.bodyPivot,
            leftArm: rig.leftArm,
            rightArm: rig.rightArm,
            leftLeg: rig.leftLeg,
            rightLeg: rig.rightLeg,
            toolRig: rig.toolRig,
            toolAction: new ToolActionController(),
            spriteToolPivot: rig.spriteToolPivot,
            spriteToolRig: rig.spriteToolRig,
            slashEffect: rig.slashEffect,
            x: 0,
            z: 0.4,
            angle: 0,
            state: 0,
            target: null,
            boarTarget: null,
            treeTarget: null,
            eraNodeTarget: null,
            carry: 0,
            carryValue: 0,
            carryItemId: defaultItem,
            actionCooldown: 0,
            phase: nextId * 0.9,
            dustTimer: (nextId % 4) * 0.05,
            hybridSprite: rig.hybridSprite,
          });
          nextId += 1;
        }
      }
    }

    const poolPerItem = Math.max(MAX_WORKERS, this.workers.length) * MAX_STAFF_VISUAL_CARRY;
    this.workerCargoPool = new MultiItemInstancedPool(palette, poolPerItem, era.cargoColor, true);
    this.group.add(this.workerCargoPool.group);

    // 移動中ワーカー足元の白い土煙パフ InstancedMesh プール（ゼロ割り当て）
    const dustGeo = this.track(new THREE.SphereGeometry(0.095, 7, 5));
    const dustMat = palette.basic('worker_foot_dust', {
      color: 0xf7fafc,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.workerDustMesh = new THREE.InstancedMesh(dustGeo, dustMat, WORKER_DUST_COUNT);
    this.workerDustMesh.frustumCulled = false;
    this.workerDustMesh.renderOrder = 4;
    for (let i = 0; i < WORKER_DUST_COUNT; i++) {
      this.workerDust.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.36,
        scale: 1,
      });
      this.workerDustMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.workerDustMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.workerDustMesh);

    // ドローンプール
    if (this.findRole(true)) {
      for (let i = 0; i < MAX_DRONES; i++) {
        const d = this.buildDrone(i);
        d.group.visible = false;
        this.group.add(d.group);
        this.drones.push(d);
      }
    }

    this.buildVehicles();
  }

  private track<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private findRole(drone: boolean): WorkerRole | null {
    for (const p of this.era.plots) {
      if (p.type === 'worker_hut' && p.workerRole) {
        if (drone === (p.workerRole === 'drone')) return p.workerRole;
      }
    }
    return null;
  }

  private defaultItemForRole(role: WorkerRole): ItemId {
    switch (role) {
      case 'hunter': return 'raw_meat';
      case 'lumberjack': return 'log';
      case 'vendor': return 'cooked_meat';
      case 'edo_fisher': return 'fish';
      case 'edo_miner': return 'iron_ore';
      case 'edo_mason': return 'raw_stone';
      case 'hikyaku': return 'katana';
      case 'meiji_harvester': return 'cocoon';
      case 'meiji_miner': return 'iron_ore';
      case 'engineer': return 'raw_silk';
      case 'reiwa_harvester': return 'rare_metal';
      case 'reiwa_fabricator': return 'rare_metal';
      case 'drone': return 'smart_ev';
      default: return 'crop';
    }
  }

  private defaultToolForRole(role: WorkerRole): ToolActionKind {
    switch (role) {
      case 'hunter': return 'spear_hunt';
      case 'lumberjack': return 'axe_chop';
      case 'edo_fisher': return 'fishing_rod';
      case 'edo_miner':
      case 'edo_mason':
      case 'meiji_miner':
        return 'pickaxe_mine';
      case 'meiji_harvester':
        return 'sickle_harvest';
      case 'reiwa_harvester':
      case 'reiwa_fabricator':
        return 'laser_beam';
      default:
        return 'none';
    }
  }

  // -------------------------------------------------------------------------
  // 見た目の生成
  // -------------------------------------------------------------------------
  private buildWorkerMesh(role: WorkerRole): {
    group: THREE.Group;
    bodyPivot: THREE.Group;
    leftArm: THREE.Group;
    rightArm: THREE.Group;
    leftLeg: THREE.Group;
    rightLeg: THREE.Group;
    toolRig: ToolRig;
    spriteToolPivot: THREE.Group;
    spriteToolRig: ToolRig;
    slashEffect: SlashEffectRig;
    hybridSprite: HybridSpriteHandle | null;
  } {
    const g = new THREE.Group();
    const bodyPivot = new THREE.Group();
    g.add(bodyPivot);

    const pal = this.palette;
    const bodyColor =
      role === 'hunter'
        ? 0x8c522b
        : role === 'lumberjack'
          ? 0x4b7f47
          : role === 'vendor'
            ? 0xe08d3c
            : role === 'villager'
              ? 0xd8b384
              : role === 'edo_fisher'
                ? 0x267496
                : role === 'edo_miner'
                  ? 0x5c4636
                  : role === 'edo_mason'
                    ? 0x556c84
                    : role === 'hikyaku'
                      ? 0x2e5aa8
                      : role === 'meiji_harvester'
                        ? 0x913b54
                        : role === 'meiji_miner'
                          ? 0x3f4754
                          : role === 'reiwa_harvester'
                            ? 0xdbe9f7
                            : role === 'reiwa_fabricator'
                              ? 0x2d4a62
                              : 0x2f3f66;
    const bodyMat = pal.toon(`npc_body_${role}`, bodyColor);
    const skinMat = pal.toon('npc_skin', 0xffd7b5);

    const body = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.19, 0.27, 0.5, 10)),
      bodyMat
    );
    body.position.y = 0.4;
    body.castShadow = true;
    const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.25, 12, 10)), skinMat);
    head.position.y = 0.86;
    head.castShadow = true;
    const hair = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.265, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)),
      pal.toon('npc_hair', 0x2f241f)
    );
    hair.position.y = 0.88;
    bodyPivot.add(body, head, hair);

    const legGeo = this.track(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 6));
    const legColor =
      role === 'villager'
        ? 0xffd7b5
        : role === 'hunter' || role === 'lumberjack' || role === 'vendor'
          ? 0x5c3a21
          : role === 'reiwa_harvester' || role === 'reiwa_fabricator'
            ? 0x203247
            : 0x333a4a;
    const legMat = pal.toon(`npc_leg_${role}`, legColor);
    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.1, 0.2, 0);
    const l1 = new THREE.Mesh(legGeo, legMat);
    l1.position.y = -0.1;
    leftLeg.add(l1);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.1, 0.2, 0);
    const l2 = new THREE.Mesh(legGeo, legMat);
    l2.position.y = -0.1;
    rightLeg.add(l2);
    bodyPivot.add(leftLeg, rightLeg);

    const armGeo = this.track(new THREE.CapsuleGeometry(0.058, 0.14, 4, 8));
    const armMat =
      role === 'hikyaku' ||
      role === 'engineer' ||
      role === 'edo_fisher' ||
      role === 'edo_miner' ||
      role === 'edo_mason' ||
      role === 'meiji_harvester' ||
      role === 'meiji_miner' ||
      role === 'reiwa_harvester' ||
      role === 'reiwa_fabricator'
        ? bodyMat
        : skinMat;
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.24, 0.56, 0);
    const laMesh = new THREE.Mesh(armGeo, armMat);
    laMesh.position.y = -0.11;
    laMesh.castShadow = true;
    leftArm.add(laMesh);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.24, 0.56, 0);
    const raMesh = new THREE.Mesh(armGeo, armMat);
    raMesh.position.y = -0.11;
    raMesh.castShadow = true;
    rightArm.add(raMesh);

    const toolRig = createToolRig(pal, (geo) => this.track(geo));
    toolRig.setVisibleTool(this.defaultToolForRole(role));
    rightArm.add(toolRig.root);
    bodyPivot.add(leftArm, rightArm);

    if (role === 'hunter') {
      const belt = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.23, 0.24, 0.07, 10)),
        pal.toon('npc_hunter_belt', 0x4e2d18)
      );
      belt.position.y = 0.34;
      bodyPivot.add(belt);
    } else if (role === 'lumberjack') {
      const belt = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.23, 0.24, 0.07, 10)),
        pal.toon('npc_lumber_belt', 0x5c381c)
      );
      belt.position.y = 0.34;
      bodyPivot.add(belt);
    } else if (role === 'vendor') {
      // 暖かい山吹色の前掛け＋鉢巻
      const apron = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.32, 0.36, 0.08)),
        pal.toon('npc_vendor_apron', 0xf7ebd2)
      );
      apron.position.set(0, 0.36, 0.21);
      const band = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(0.25, 0.032, 6, 14)),
        pal.toon('npc_band', 0xd9534f)
      );
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.95;
      bodyPivot.add(apron, band);
    } else if (role === 'edo_fisher') {
      // 編笠（すげがさ）
      const kasa = new THREE.Mesh(
        this.track(new THREE.ConeGeometry(0.42, 0.2, 12)),
        pal.toon('npc_kasa', 0xd8b76a)
      );
      kasa.position.y = 1.08;
      bodyPivot.add(kasa);
    } else if (role === 'edo_miner' || role === 'edo_mason') {
      const band = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(0.255, 0.032, 6, 14)),
        pal.toon(`npc_band_${role}`, role === 'edo_miner' ? 0xf5f0e2 : 0xe0b868)
      );
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.95;
      bodyPivot.add(band);
    } else if (role === 'hikyaku') {
      const band = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.25, 0.03, 6, 14)), pal.toon('npc_band', 0xd9534f));
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.95;
      const pole = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.9, 0.04, 0.04)), pal.toon('npc_pole', 0x7a4f2c));
      pole.position.set(0, 0.7, 0);
      pole.rotation.y = Math.PI / 2;
      bodyPivot.add(band, pole);
    } else if (role === 'meiji_harvester') {
      // 明治女工の白い割烹着前掛け＋手ぬぐい
      const apron = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.34, 0.38, 0.08)),
        pal.toon('npc_meiji_apron', 0xf8f6f0)
      );
      apron.position.set(0, 0.36, 0.21);
      const kerchief = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(0.255, 0.032, 6, 14)),
        pal.toon('npc_meiji_kerchief', 0xf4f4f6)
      );
      kerchief.rotation.x = Math.PI / 2;
      kerchief.position.y = 0.95;
      bodyPivot.add(apron, kerchief);
    } else if (role === 'engineer' || role === 'meiji_miner') {
      const capColor = role === 'meiji_miner' ? 0x2c323d : 0x1b2336;
      const cap = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.26, 0.27, 0.1, 10)), pal.toon(`npc_cap_${role}`, capColor));
      cap.position.y = 1.04;
      const brim = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.34, 0.03, 0.16)), pal.toon(`npc_cap_${role}`, capColor));
      brim.position.set(0, 0.99, 0.24);
      bodyPivot.add(cap, brim);
    } else if (role === 'reiwa_harvester' || role === 'reiwa_fabricator') {
      // 令和ハイテク作業員：発光バイザー＋バックパックコア
      const visorColor = role === 'reiwa_harvester' ? 0x3ce8ff : 0x38ff9c;
      const visor = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.34, 0.09, 0.12)),
        pal.basic(`npc_visor_${role}`, { color: visorColor })
      );
      visor.position.set(0, 0.87, 0.18);
      const pack = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.26, 0.28, 0.12)),
        pal.toon(`npc_pack_${role}`, 0x243448, visorColor, 0.35)
      );
      pack.position.set(0, 0.45, -0.22);
      bodyPivot.add(visor, pack);
    }

    // 2Dスプライト有効時に前面でツールスイング＆斬撃VFXを描画する独立リグ（bodyPivotの外側）
    const spriteToolPivot = new THREE.Group();
    spriteToolPivot.visible = false;
    spriteToolPivot.scale.setScalar(1.25);
    const spriteToolRig = createToolRig(pal, (geo) => this.track(geo));
    spriteToolRig.setVisibleTool('none');
    spriteToolPivot.add(spriteToolRig.root);
    const slashEffect = createSlashEffectRig();
    g.add(spriteToolPivot, slashEffect.root);

    const hybridSprite =
      this.assetManager?.attachHybridSprite({
        parent: g,
        fallbackObj: bodyPivot,
        era: this.era.id,
        id: `worker_${role}`,
        width: 1.35,
        height: 1.55,
        shadowRadius: 0.38,
        category: 'character',
      }) ?? null;
    if (hybridSprite) this.hybridSprites.push(hybridSprite);

    return {
      group: g,
      bodyPivot,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      toolRig,
      spriteToolPivot,
      spriteToolRig,
      slashEffect,
      hybridSprite,
    };
  }

  private buildDrone(id: number): DroneAgent {
    const g = new THREE.Group();
    const fallbackGroup = new THREE.Group();
    g.add(fallbackGroup);
    const pal = this.palette;
    const body = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.42, 0.12, 0.42)), pal.toon('drone_body', 0xf4f8ff));
    body.castShadow = true;
    const armGeo = this.track(new THREE.BoxGeometry(0.9, 0.04, 0.05));
    const arm1 = new THREE.Mesh(armGeo, pal.toon('drone_arm', 0x2b3a55));
    arm1.rotation.y = Math.PI / 4;
    const arm2 = new THREE.Mesh(armGeo, pal.toon('drone_arm', 0x2b3a55));
    arm2.rotation.y = -Math.PI / 4;
    const eye = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.06, 8, 8)), pal.basic('drone_eye', { color: 0x38e8ff }));
    eye.position.set(0, 0, 0.22);
    fallbackGroup.add(body, arm1, arm2, eye);

    const rotors: THREE.Mesh[] = [];
    const rotorGeo = this.track(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 10));
    const rotorMat = pal.basic('drone_rotor', { color: 0x38e8ff, transparent: true, opacity: 0.55 });
    const r = 0.32;
    for (const [rx, rz] of [[r, r], [-r, r], [r, -r], [-r, -r]] as [number, number][]) {
      const m = new THREE.Mesh(rotorGeo, rotorMat);
      m.position.set(rx, 0.07, rz);
      fallbackGroup.add(m);
      rotors.push(m);
    }
    const cube = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.22, 0.22, 0.22)),
      pal.toon('drone_cube', 0x38e8ff, 0x38e8ff, 0.8)
    );
    cube.position.y = -0.22;
    cube.visible = false;
    g.add(cube);

    const hybridSprite =
      this.assetManager?.attachHybridSprite({
        parent: g,
        fallbackObj: fallbackGroup,
        era: this.era.id,
        id: 'worker_drone',
        width: 1.35,
        height: 1.15,
        shadowRadius: 0,
        yOffset: -0.22,
      }) ?? null;
    if (hybridSprite) this.hybridSprites.push(hybridSprite);

    return {
      id: 100 + id,
      group: g,
      rotors,
      cube,
      x: 0,
      y: 2.2,
      z: 0,
      state: 0,
      target: null,
      sourceStationId: null,
      carryItemId: 'smart_ev',
      value: 0,
      phase: id * 0.8,
      hybridSprite,
    };
  }

  private buildVehicles(): void {
    const pal = this.palette;
    for (let pi = 0; pi < this.world.pads.length; pi++) {
      const pad = this.world.pads[pi];
      if (!pad) continue;
      const kind = pad.config.transportKind;
      if (!kind) continue;

      const g = new THREE.Group();
      g.visible = false;
      const vehicleFallback = new THREE.Group();
      g.add(vehicleFallback);
      const extra: THREE.Object3D[] = [];
      let vehSpriteW = 2.6;
      let vehSpriteH = 2.0;

      if (kind === 'canoe') {
        vehSpriteW = 1.9;
        vehSpriteH = 1.4;
        const hullGeo = this.track(new THREE.CapsuleGeometry(0.22, 1.1, 4, 10));
        hullGeo.rotateX(Math.PI / 2);
        const hull = new THREE.Mesh(hullGeo, pal.toon('veh_canoe', 0x7c4e29));
        hull.castShadow = true;
        const man = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.1, 0.14, 0.4, 8)), pal.toon('veh_paddler', 0xd8b384));
        man.position.set(0, 0.3, -0.1);
        const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.12, 8, 8)), pal.toon('npc_skin', 0xffd7b5));
        head.position.set(0, 0.62, -0.1);
        const cargo = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.3, 0.2, 0.3)), pal.toon('flying_cargo', this.era.cargoColor));
        cargo.position.set(0, 0.2, 0.35);
        vehicleFallback.add(hull, man, head, cargo);
      } else if (kind === 'kitamaebune') {
        vehSpriteW = 3.2;
        vehSpriteH = 3.0;
        const hull = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.95, 0.42, 2.7)), pal.toon('veh_ship_hull', 0x6b4426));
        hull.position.y = 0.1;
        hull.castShadow = true;
        const bow = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.5, 0.7, 4)), pal.toon('veh_ship_hull', 0x6b4426));
        bow.rotation.x = Math.PI / 2;
        bow.rotation.y = Math.PI / 4;
        bow.position.set(0, 0.1, 1.65);
        const mast = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.05, 0.06, 2.4, 6)), pal.toon('veh_mast', 0x4a3320));
        mast.position.y = 1.4;
        const sail = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.6, 1.5, 0.05)), pal.toon('veh_sail', 0xf4f1e8));
        sail.position.set(0, 1.5, 0.05);
        const flag = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.4, 0.22, 0.02)), pal.toon('veh_flag', 0xc0392b));
        flag.position.set(0.25, 2.55, 0);
        vehicleFallback.add(hull, bow, mast, sail, flag);
      } else if (kind === 'steam_locomotive') {
        vehSpriteW = 3.0;
        vehSpriteH = 2.2;
        this.buildRailway();
        const engine = new THREE.Group();
        const black = pal.toon('sl_black', 0x22252b);
        const boilerGeo = this.track(new THREE.CylinderGeometry(0.3, 0.3, 1.3, 12));
        boilerGeo.rotateX(Math.PI / 2);
        const boiler = new THREE.Mesh(boilerGeo, black);
        boiler.position.set(0, 0.55, 0.2);
        boiler.castShadow = true;
        const chimney = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.1, 0.15, 0.4, 8)), black);
        chimney.position.set(0, 1.0, 0.65);
        const cab = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.68, 0.8, 0.6)), pal.toon('sl_cab', 0xa84a3a));
        cab.position.set(0, 0.7, -0.55);
        const wheelGeo = this.track(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 10));
        wheelGeo.rotateZ(Math.PI / 2);
        const wheelMat = pal.toon('sl_wheel', 0xc0392b);
        for (const wz of [-0.5, 0.0, 0.55]) {
          for (const wx of [-0.35, 0.35]) {
            const w = new THREE.Mesh(wheelGeo, wheelMat);
            w.position.set(wx, 0.2, wz);
            engine.add(w);
          }
        }
        engine.add(boiler, chimney, cab);
        vehicleFallback.add(engine);
        // 炭水車＋貨車2両
        const carGeo = this.track(new THREE.BoxGeometry(0.7, 0.5, 1.3));
        const carColors = [0x2b2e33, 0x6b4a2a, 0x7a3b2e];
        for (let c = 0; c < 3; c++) {
          const car = new THREE.Mesh(carGeo, pal.toon(`sl_car_${c}`, carColors[c] ?? 0x333333));
          car.position.y = 0.4;
          car.castShadow = true;
          const holder = new THREE.Group();
          holder.add(car);
          this.group.add(holder);
          holder.visible = false;
          extra.push(holder);
        }
      } else {
        vehSpriteW = 4.6;
        vehSpriteH = 2.0;
        // 新幹線：高架線路＋3両編成（X+ が進行方向、島の北縁に沿って動的配置）
        const vz = this.shinkansenViaductZ;
        const span = this.shinkansenSpan;
        const halfSpan = span * 0.5;
        const deck = new THREE.Mesh(this.track(new THREE.BoxGeometry(span, 0.3, 1.8)), pal.toon('via_deck', 0xdde5ee));
        deck.position.set(0, 2.4, vz);
        deck.castShadow = true;
        deck.receiveShadow = true;
        this.group.add(deck);
        const pillarGeo = this.track(new THREE.CylinderGeometry(0.28, 0.34, 2.9, 8));
        const pillarMat = pal.toon('via_pillar', 0xc8d2de);
        const pillars: THREE.Mesh[] = [];
        const stepX = span / 10;
        for (let px = -halfSpan + stepX * 0.5; px <= halfSpan - stepX * 0.4; px += stepX) {
          const p = new THREE.Mesh(pillarGeo, pillarMat);
          p.position.set(px, 1.0, vz);
          p.castShadow = true;
          this.group.add(p);
          pillars.push(p);
        }
        const railMat = pal.basic('via_rail', { color: 0x4ceeff });
        const railGeo = this.track(new THREE.BoxGeometry(span, 0.05, 0.05));
        for (const rz of [-0.55, 0.55]) {
          const r = new THREE.Mesh(railGeo, railMat);
          r.position.set(0, 2.58, vz + rz);
          this.group.add(r);
          extra.push(r);
        }
        extra.push(deck, ...pillars);

        const carGeo = this.track(new THREE.BoxGeometry(2.6, 0.7, 0.8));
        const stripeGeo = this.track(new THREE.BoxGeometry(2.62, 0.12, 0.82));
        const noseGeo = this.track(new THREE.ConeGeometry(0.4, 1.0, 12));
        noseGeo.rotateZ(-Math.PI / 2);
        for (let c = 0; c < 3; c++) {
          const car = new THREE.Mesh(carGeo, pal.toon('sk_white', 0xf4f8ff));
          car.position.set(-c * 2.75, 0, 0);
          car.castShadow = true;
          const stripe = new THREE.Mesh(stripeGeo, pal.toon('sk_stripe', 0x1e66d0));
          stripe.position.set(-c * 2.75, 0, 0);
          vehicleFallback.add(car, stripe);
          if (c === 0) {
            const nose = new THREE.Mesh(noseGeo, pal.toon('sk_white', 0xf4f8ff));
            nose.position.set(1.8, -0.02, 0);
            vehicleFallback.add(nose);
          }
        }
      }

      const hybridSprite =
        this.assetManager?.attachHybridSprite({
          parent: g,
          fallbackObj: vehicleFallback,
          era: this.era.id,
          id: `vehicle_${kind}`,
          width: vehSpriteW,
          height: vehSpriteH,
          shadowRadius: kind === 'shinkansen' ? 0 : 0.9,
        }) ?? null;
      if (hybridSprite) this.hybridSprites.push(hybridSprite);

      this.group.add(g);
      this.vehicles.push({
        kind, padIndex: pi, group: g, clock: pi * 1.3, acc: 0, tickTimer: 0, flag: false, angle: 0, extra, hybridSprite,
      });
      // 静的な付随物は解放まで非表示
      for (const o of extra) o.visible = false;
    }
  }

  private buildRailway(): void {
    if (this.sleeperMesh) return;
    const R = this.railR;
    const L = 8 * R;
    const n = Math.floor(L / 0.6);
    const sleeperGeo = this.track(new THREE.BoxGeometry(1.2, 0.08, 0.2));
    const railGeo = this.track(new THREE.BoxGeometry(0.08, 0.1, 0.66));
    this.sleeperMesh = new THREE.InstancedMesh(sleeperGeo, this.palette.toon('sl_sleeper', 0x6b4a2a), n);
    this.railMesh = new THREE.InstancedMesh(railGeo, this.palette.toon('sl_rail', 0xb8bcc4), n * 2);
    this.sleeperMesh.frustumCulled = false;
    this.railMesh.frustumCulled = false;
    this.sleeperMesh.receiveShadow = true;
    const pos = new THREE.Vector3();
    const dir = new THREE.Vector2();
    for (let i = 0; i < n; i++) {
      const s = (i / n) * L;
      const ry = this.railPoint(s, pos, dir);
      this.dummy.position.set(pos.x, 0.04, pos.z);
      this.dummy.rotation.set(0, ry, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.sleeperMesh.setMatrixAt(i, this.dummy.matrix);
      for (let k = 0; k < 2; k++) {
        const off = k === 0 ? 0.36 : -0.36;
        this.dummy.position.set(pos.x + dir.y * off, 0.09, pos.z - dir.x * off);
        this.dummy.updateMatrix();
        this.railMesh.setMatrixAt(i * 2 + k, this.dummy.matrix);
      }
    }
    this.sleeperMesh.instanceMatrix.needsUpdate = true;
    this.railMesh.instanceMatrix.needsUpdate = true;
    this.sleeperMesh.visible = false;
    this.railMesh.visible = false;
    this.group.add(this.sleeperMesh, this.railMesh);

    // 蒸気のもくもく
    const puffGeo = this.track(new THREE.SphereGeometry(0.22, 8, 6));
    this.steamMesh = new THREE.InstancedMesh(
      puffGeo,
      this.palette.basic('sl_steam', { color: 0xffffff, transparent: true, opacity: 0.85 }),
      PUFF_COUNT
    );
    this.steamMesh.frustumCulled = false;
    for (let i = 0; i < PUFF_COUNT; i++) this.steamMesh.setMatrixAt(i, this.hiddenMatrix);
    this.steamMesh.visible = false;
    this.group.add(this.steamMesh);
  }

  /** 線路ループ上の位置・向き（進行方向の Y 回転角）を返す */
  private railPoint(s: number, outPos: THREE.Vector3, outDir: THREE.Vector2): number {
    const R = this.railR;
    const L = 8 * R;
    const t = ((s % L) + L) % L;
    if (t < 2 * R) {
      outPos.set(-R + t, 0, -R);
      outDir.set(1, 0);
    } else if (t < 4 * R) {
      outPos.set(R, 0, -R + (t - 2 * R));
      outDir.set(0, 1);
    } else if (t < 6 * R) {
      outPos.set(R - (t - 4 * R), 0, R);
      outDir.set(-1, 0);
    } else {
      outPos.set(-R, 0, R - (t - 6 * R));
      outDir.set(0, -1);
    }
    return Math.atan2(outDir.x, outDir.y);
  }

  // -------------------------------------------------------------------------
  // バフ・数値計算
  // -------------------------------------------------------------------------
  /** 解放済み偉人からバフを再計算する（ゼロアロケーション） */
  public computeBuffs(): void {
    const b = this.buffs;
    b.harvestRegrowMult = 1;
    b.deliveryValueMult = 1;
    b.automationSpeedMult = 1;
    b.globalIncomeMult = 1;
    b.vehicleSpeedMult = 1;
    for (const pad of this.world.pads) {
      const m = pad.config.manager;
      if (!pad.unlocked || !m) continue;
      const eff = managerEffectiveMult(m.multiplier, pad.level);
      switch (m.buffKind) {
        case 'harvest_and_growth': b.harvestRegrowMult *= eff; break;
        case 'delivery_value': b.deliveryValueMult *= eff; break;
        case 'automation_speed': b.automationSpeedMult *= eff; break;
        case 'all_income': b.globalIncomeMult *= eff; break;
        case 'vehicle_and_machine_speed': b.vehicleSpeedMult *= eff; break;
      }
    }
    this.world.regrowMult = b.harvestRegrowMult;
    b.automationSpeedMult *= this.policyAutomationSpeedMult;

    this.workerCount = 0;
    this.droneCount = 0;
    for (let i = 0; i < ALL_GROUND_ROLES.length; i++) {
      const r = ALL_GROUND_ROLES[i];
      if (r) this.roleCounts[r] = 0;
    }
    this.roleCounts.drone = 0;

    for (const pad of this.world.pads) {
      if (!pad.unlocked || pad.config.type !== 'worker_hut' || !pad.config.workerRole) continue;
      const n = (pad.config.initialWorkers ?? 1) + (pad.level - 1);
      const role = pad.config.workerRole;
      if (role === 'drone') {
        this.droneCount += n;
      } else {
        const cap = this.roleMaxSlots[role] || MAX_ROLE_WORKERS;
        const prev = this.roleCounts[role];
        const next = Math.min(cap, prev + n);
        this.roleCounts[role] = next;
      }
    }
    this.droneCount = Math.min(MAX_DRONES, this.droneCount);
    this.roleCounts.drone = this.droneCount;
    let totalGround = 0;
    for (let i = 0; i < ALL_GROUND_ROLES.length; i++) {
      const r = ALL_GROUND_ROLES[i];
      if (r) totalGround += this.roleCounts[r];
    }
    this.workerCount = Math.min(MAX_WORKERS, totalGround);
  }

  public setJomonWilderness(jomonWilderness: JomonWildernessSystem | null): void {
    this.jomonWilderness = jomonWilderness;
  }

  public setEra234Field(era234Field: Era234FieldSystem | null): void {
    this.era234Field = era234Field;
  }

  /** スタッフ強化レベルを反映（全NPC・ドローンの移動/作業速度・運搬容量をスケーリング） */
  public setStaffUpgradeLevel(level: number): void {
    this.staffAbilityLevel = Math.max(1, Math.floor(level));
    this.staffSpeedMult = getStaffSpeedMult(this.staffAbilityLevel) * this.policyStaffSpeedMult;
    this.staffCarryMax = Math.min(36, getStaffCarryCapacity(this.staffAbilityLevel) + this.policyExtraStaffCarry);
  }

  /** 歴史のひらめきカードによるスタッフ速度・運搬数・施設自動化速度ボーナスを反映 */
  public setPolicyBonuses(opts: {
    staffSpeedMult: number;
    extraStaffCarry: number;
    automationSpeedMult: number;
  }): void {
    this.policyStaffSpeedMult = Math.max(0.5, opts.staffSpeedMult);
    this.policyExtraStaffCarry = Math.max(0, Math.floor(opts.extraStaffCarry));
    this.policyAutomationSpeedMult = Math.max(0.5, opts.automationSpeedMult);
    this.staffSpeedMult = getStaffSpeedMult(this.staffAbilityLevel) * this.policyStaffSpeedMult;
    this.staffCarryMax = Math.min(36, getStaffCarryCapacity(this.staffAbilityLevel) + this.policyExtraStaffCarry);
  }

  /** 現在のスタッフ実効ステータス（速度倍率・運搬容量）を返す */
  public getStaffStats(): { speedMult: number; carryMax: number } {
    return {
      speedMult: this.staffSpeedMult,
      carryMax: this.staffCarryMax,
    };
  }

  public getWorkerBreakdown(): WorkerBreakdown {
    return {
      hunter: this.roleCounts.hunter,
      lumberjack: this.roleCounts.lumberjack,
      vendor: this.roleCounts.vendor,
      villager: this.roleCounts.villager,
      edo_fisher: this.roleCounts.edo_fisher,
      edo_miner: this.roleCounts.edo_miner,
      edo_mason: this.roleCounts.edo_mason,
      hikyaku: this.roleCounts.hikyaku,
      meiji_harvester: this.roleCounts.meiji_harvester,
      meiji_miner: this.roleCounts.meiji_miner,
      engineer: this.roleCounts.engineer,
      reiwa_harvester: this.roleCounts.reiwa_harvester,
      reiwa_fabricator: this.roleCounts.reiwa_fabricator,
      drone: this.roleCounts.drone,
    };
  }

  /** 解放済み偉人の一覧を out に詰める（HUD表示用・低頻度呼び出し） */
  public collectManagerBadges(out: ManagerBadge[]): void {
    out.length = 0;
    for (const pad of this.world.pads) {
      const m = pad.config.manager;
      if (!pad.unlocked || !m) continue;
      out.push({ name: m.personName, mult: managerEffectiveMult(m.multiplier, pad.level), label: m.roleLabel });
    }
  }

  /** 納品価値（偉人バフ・フィーバー倍率込み）を整数の通貨数へ換算。端数は持ち越す */
  public computeDeliveryBales(rawValue: number): number {
    const v =
      rawValue * this.buffs.deliveryValueMult * this.buffs.globalIncomeMult * this.feverMult +
      this.deliveryRemainder;
    const whole = Math.floor(v);
    this.deliveryRemainder = v - whole;
    return whole;
  }

  /** フィーバー倍率を設定する（通常 1.0 / クイズ正解フィーバー時 3.0） */
  public setFeverMultiplier(mult: number): void {
    this.feverMult = Math.max(0.1, mult);
  }

  public getWorkerCount(): number {
    return this.workerCount;
  }

  public getDroneCount(): number {
    return this.droneCount;
  }

  public getVisibleVehicleCount(): number {
    let n = 0;
    for (const v of this.vehicles) if (v.group.visible) n += 1;
    return n;
  }

  public getActiveWorkerToolCounts(): {
    axeChopping: number;
    spearHunting: number;
    pickaxeMining: number;
    fishing: number;
    sickleHarvesting: number;
    laserBeaming: number;
  } {
    let axeChopping = 0;
    let spearHunting = 0;
    let pickaxeMining = 0;
    let fishing = 0;
    let sickleHarvesting = 0;
    let laserBeaming = 0;
    for (const w of this.workers) {
      if (!w.group.visible) continue;
      const kind = w.toolAction.getActiveKind();
      if (kind === 'axe_chop') axeChopping += 1;
      else if (kind === 'spear_hunt') spearHunting += 1;
      else if (kind === 'pickaxe_mine') pickaxeMining += 1;
      else if (kind === 'fishing_rod') fishing += 1;
      else if (kind === 'sickle_harvest') sickleHarvesting += 1;
      else if (kind === 'laser_beam') laserBeaming += 1;
    }
    return {
      axeChopping,
      spearHunting,
      pickaxeMining,
      fishing,
      sickleHarvesting,
      laserBeaming,
    };
  }

  public isAiAvailable(): boolean {
    for (const pad of this.world.pads) {
      if (pad.unlocked && pad.config.enablesAiAutoMode) return true;
    }
    return false;
  }

  /** 歴史の壁による効率倍率と通行ブロック判定を設定する */
  public setWallState(
    efficiencyMult: number,
    isBlockedFn: ((x: number, z: number) => boolean) | null
  ): void {
    this.wallEfficiencyMult = efficiencyMult;
    this.isWallBlocked = isBlockedFn;
  }

  /** 施設の自動収益（通貨/秒）を返す（UI表示用） */
  public getFacilityRate(pad: ExpansionPadRuntime): number {
    const t = pad.config.type;
    if (t !== 'automation_machine' && t !== 'landmark' && t !== 'transport') return 0;
    const speed = t === 'transport' ? this.buffs.vehicleSpeedMult : this.buffs.automationSpeedMult * this.buffs.vehicleSpeedMult;
    return (
      pad.config.baseIncomePerSec *
      0.1 *
      facilityLevelMult(pad.level) *
      speed *
      this.buffs.globalIncomeMult *
      this.wallEfficiencyMult *
      this.feverMult
    );
  }

  /** 解放済みの全自動化設備・輸送機関・NPC・ドローンによる推定自動収益（通貨/秒）を返す */
  public getEstimatedAutoIncomePerSec(): number {
    this.computeBuffs();

    let total = 0;
    for (const pad of this.world.pads) {
      if (!pad.unlocked) continue;
      total += this.getFacilityRate(pad);
    }

    if (this.era.id === 'jomon') {
      const deliveryMult =
        this.buffs.deliveryValueMult *
        this.buffs.globalIncomeMult *
        this.wallEfficiencyMult *
        this.feverMult;
      const speedMult = (1 + (this.buffs.automationSpeedMult - 1) * 0.6) * this.staffSpeedMult;
      const carryBonus = 1 + (this.staffCarryMax / 3 - 1) * 0.35;
      const meatVal = 4;
      total += this.roleCounts.hunter * 0.45 * meatVal * deliveryMult * speedMult * carryBonus;
      total += this.roleCounts.vendor * 0.65 * meatVal * deliveryMult * speedMult * carryBonus;
      total += this.roleCounts.lumberjack * 0.35 * 2 * deliveryMult * speedMult * carryBonus;
      return total;
    }

    if (this.era234Field?.isActiveEra()) {
      const deliveryMult =
        this.buffs.deliveryValueMult *
        this.buffs.globalIncomeMult *
        this.wallEfficiencyMult *
        this.feverMult;
      const speedMult = (1 + (this.buffs.automationSpeedMult - 1) * 0.6) * this.staffSpeedMult;
      const carryBonus = 1 + (this.staffCarryMax / 3 - 1) * 0.35;

      // 江戸
      total += this.roleCounts.edo_fisher * 0.55 * 6 * deliveryMult * speedMult * carryBonus;
      total += this.roleCounts.edo_miner * 0.4 * 9 * deliveryMult * speedMult * carryBonus;
      total += this.roleCounts.edo_mason * 0.35 * 4 * deliveryMult * speedMult * carryBonus;
      total += this.roleCounts.hikyaku * 0.65 * 16 * deliveryMult * speedMult * carryBonus;
      // 明治
      total += this.roleCounts.meiji_harvester * 0.45 * 22 * deliveryMult * speedMult * carryBonus;
      total += this.roleCounts.meiji_miner * 0.38 * 10 * deliveryMult * speedMult * carryBonus;
      total += this.roleCounts.engineer * 0.6 * 40 * deliveryMult * speedMult * carryBonus;
      // 令和
      total += this.roleCounts.reiwa_harvester * 0.5 * 36 * deliveryMult * speedMult * carryBonus;
      total += this.roleCounts.reiwa_fabricator * 0.4 * 18 * deliveryMult * speedMult * carryBonus;
      total +=
        this.droneCount *
        0.75 *
        95 *
        deliveryMult *
        speedMult *
        this.buffs.vehicleSpeedMult *
        carryBonus;
      return total;
    }

    if (this.workerCount > 0 || this.droneCount > 0) {
      let cropSum = 0;
      const crops = this.world.crops;
      for (let i = 0; i < crops.length; i++) {
        const c = crops[i];
        if (c) cropSum += c.currencyValue;
      }
      const avgCropVal = crops.length > 0 ? cropSum / crops.length : this.era.starterCropValue;
      const deliveryMult =
        this.buffs.deliveryValueMult *
        this.buffs.globalIncomeMult *
        this.wallEfficiencyMult *
        this.feverMult;

      if (this.workerCount > 0) {
        const workerSpeed =
          this.workerBaseSpeed * (1 + (this.buffs.automationSpeedMult - 1) * 0.6) * this.staffSpeedMult;
        const workerTripsPerSec = workerSpeed / 9.0;
        total += this.workerCount * workerTripsPerSec * this.staffCarryMax * avgCropVal * deliveryMult;
      }

      if (this.droneCount > 0) {
        const droneSpeed =
          4.4 *
          (1 + (this.buffs.automationSpeedMult - 1) * 0.6) *
          this.buffs.vehicleSpeedMult *
          this.staffSpeedMult;
        const droneTripsPerSec = droneSpeed / 10.0;
        const droneCarryFactor = 2 * (this.staffCarryMax / 3);
        total += this.droneCount * droneTripsPerSec * droneCarryFactor * avgCropVal * deliveryMult;
      }
    }

    return total;
  }

  // -------------------------------------------------------------------------
  // 納品・投入
  // -------------------------------------------------------------------------
  private deliverToHub(x: number, y: number, z: number, rawValue: number): void {
    const gp = this.world.granaryTargetPos;
    this.currency.spawnFlyingItem({
      kind: 'sheaf',
      startX: x, startY: y, startZ: z,
      endX: gp.x, endY: gp.y, endZ: gp.z,
      arcHeight: 1.0,
      duration: 0.25,
      onComplete: () => {
        this.world.triggerGranaryBounce();
        const n = this.computeDeliveryBales(rawValue);
        if (n > 0) this.currency.addTowerBales(n);
      },
    });
  }

  private launchToTower(x: number, y: number, z: number, amount: number): void {
    if (amount <= 0) return;
    const tp = this.currency.getTowerPosition();
    this.currency.spawnFlyingItem({
      kind: 'bale',
      startX: x, startY: y, startZ: z,
      endX: tp.x, endY: this.currency.getTowerTopY(), endZ: tp.z,
      arcHeight: 2.4,
      duration: 0.6,
      onComplete: () => this.currency.addTowerBales(amount),
    });
  }

  private findNearestCrop(x: number, z: number, id: number): CropInstance | null {
    let best: CropInstance | null = null;
    let bestD = Infinity;
    for (let i = 0; i < this.world.crops.length; i++) {
      const c = this.world.crops[i];
      if (!c || c.growth < 0.99 || c.reservedBy >= 0) continue;
      const d = (c.worldX - x) ** 2 + (c.worldZ - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) best.reservedBy = id;
    return best;
  }

  // -------------------------------------------------------------------------
  // 毎フレーム更新
  // -------------------------------------------------------------------------
  public update(dt: number, elapsed: number): void {
    this.computeBuffs();
    this.updateWorkers(dt, elapsed);
    this.updateDrones(dt, elapsed);
    this.updateFacilities(dt);
    this.updateVehicles(dt, elapsed);
  }

  private updateWorkers(dt: number, elapsed: number): void {
    const hub = this.world.deliveryZonePos;
    const baseSpeed =
      this.workerBaseSpeed * (1 + (this.buffs.automationSpeedMult - 1) * 0.6) * this.staffSpeedMult;

    for (let i = 0; i < ALL_GROUND_ROLES.length; i++) {
      const r = ALL_GROUND_ROLES[i];
      if (r) this.roleSeenScratch[r] = 0;
    }
    this.roleSeenScratch.drone = 0;

    this.workerCargoPool.beginFrame();

    for (let i = 0; i < this.workers.length; i++) {
      const w = this.workers[i];
      if (!w) continue;
      const seen = this.roleSeenScratch[w.role];
      const active = seen < this.roleCounts[w.role];
      if (active) {
        this.roleSeenScratch[w.role] = seen + 1;
      }

      if (!active) {
        if (w.group.visible) {
          w.group.visible = false;
          if (w.target && w.target.reservedBy === w.id) w.target.reservedBy = -1;
          if (w.boarTarget && w.boarTarget.reservedBy === w.id) w.boarTarget.reservedBy = -1;
          if (w.treeTarget && w.treeTarget.reservedBy === w.id) w.treeTarget.reservedBy = -1;
          if (w.eraNodeTarget && w.eraNodeTarget.reservedBy === w.id) w.eraNodeTarget.reservedBy = -1;
          w.target = null;
          w.boarTarget = null;
          w.treeTarget = null;
          w.eraNodeTarget = null;
          w.carry = 0;
          w.carryValue = 0;
          w.actionCooldown = 0;
          w.toolAction.clearTarget();
          w.toolRig.setThrustOffset(0);
          w.spriteToolPivot.visible = false;
          w.spriteToolRig.setThrustOffset(0);
        }
        continue;
      }

      if (!w.group.visible) {
        w.group.visible = true;
        w.state = 0;
        w.carry = 0;
        w.carryValue = 0;
        w.actionCooldown = 0;
        w.eraNodeTarget = null;
        w.toolAction.clearTarget();
        w.toolRig.setThrustOffset(0);
        w.spriteToolPivot.visible = false;
        w.spriteToolRig.setThrustOffset(0);
        this.initWorkerSpawnPos(w, hub);
      }

      w.actionCooldown = Math.max(0, w.actionCooldown - dt);
      const prevWX = w.x;
      const prevWZ = w.z;

      let moving = false;
      let jammed = false;
      let pose: ToolPoseOutput;
      if (w.role === 'hunter') {
        const res = this.updateHunterWorker(w, dt);
        moving = res.moving;
        pose = res.pose;
      } else if (w.role === 'lumberjack') {
        const res = this.updateLumberjackWorker(w, dt);
        moving = res.moving;
        pose = res.pose;
      } else if (w.role === 'vendor') {
        const res = this.updateVendorWorker(w, dt);
        moving = res.moving;
        jammed = res.jammed;
        w.toolAction.clearTarget();
        pose = w.toolAction.update(dt, w.x, w.z);
      } else if (this.era234Field?.isActiveEra()) {
        const res = this.updateEra234Worker(w, dt);
        moving = res.moving;
        jammed = res.jammed;
        pose = res.pose;
      } else {
        const res = this.updateStandardWorker(w, hub, baseSpeed, dt);
        moving = res.moving;
        jammed = res.jammed;
        w.toolAction.clearTarget();
        pose = w.toolAction.update(dt, w.x, w.z);
      }

      const visibleTool: ToolActionKind =
        pose.visibleTool !== 'none' ? pose.visibleTool : this.defaultToolForRole(w.role);
      w.toolRig.setVisibleTool(visibleTool);
      w.toolRig.setThrustOffset(pose.toolOffsetZ);

      if (pose.active && pose.desiredFacingAngle !== null) {
        let diff = pose.desiredFacingAngle - w.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        w.angle += diff * Math.min(1, dt * 16);
      }

      const workerMoveSpeed = dt > 1e-5 ? Math.hypot(w.x - prevWX, w.z - prevWZ) / dt : 0;
      const lungeAngle = pose.desiredFacingAngle ?? w.angle;
      const lungeDirScreenX = (Math.sin(lungeAngle) - Math.cos(lungeAngle)) * Math.SQRT1_2;

      w.hybridSprite?.updateActorMotion({
        dt,
        elapsedSec: elapsed,
        speed: workerMoveSpeed,
        maxSpeed: Math.max(baseSpeed, 3.1),
        lungePhase: pose.active ? w.toolAction.getPhase() : -1,
        lungeDirScreenX,
      });

      const spriteActive = Boolean(w.hybridSprite?.isSpriteActive());
      w.phase += dt * (jammed ? 18 : moving ? 10 : 2);
      const bob = pose.active
        ? 0
        : jammed
          ? Math.abs(Math.sin(w.phase)) * 0.11
          : moving
            ? Math.abs(Math.sin(w.phase)) * 0.07
            : 0;
      w.group.position.set(w.x, spriteActive ? 0 : bob, w.z);
      w.group.rotation.y = w.angle;

      // 2Dスプライト有効時：カメラ前面へ3Dツール＆斬撃VFXを重ねて採集手応えを演出
      if (spriteActive && pose.visibleTool !== 'none') {
        w.spriteToolPivot.visible = true;
        const cosA = Math.cos(w.angle);
        const sinA = Math.sin(w.angle);
        w.spriteToolPivot.position.set(
          0.24 * cosA - 0.24 * sinA,
          0.56,
          0.24 * sinA + 0.24 * cosA
        );
        w.spriteToolPivot.rotation.set(pose.rightArmRotX, 0, pose.rightArmRotZ);
        w.spriteToolRig.setVisibleTool(pose.visibleTool);
        w.spriteToolRig.setThrustOffset(pose.toolOffsetZ);
      } else {
        w.spriteToolPivot.visible = false;
      }

      if (pose.hitTriggered && spriteActive) {
        w.slashEffect.trigger(0);
        w.hybridSprite?.triggerImpact(0.65, lungeDirScreenX);
      }
      w.slashEffect.update(dt);

      // 移動中ワーカーの足元から白い土煙パフを発生
      if (workerMoveSpeed > 0.45) {
        w.dustTimer -= dt;
        if (w.dustTimer <= 0) {
          w.dustTimer = 0.22;
          this.spawnWorkerDust(w.x, w.z, w.angle);
        }
      } else {
        w.dustTimer = 0.06;
      }

      const relax = 1 - Math.exp(-12 * dt);
      if (pose.active) {
        w.leftLeg.rotation.x = THREE.MathUtils.lerp(w.leftLeg.rotation.x, 0, relax);
        w.rightLeg.rotation.x = THREE.MathUtils.lerp(w.rightLeg.rotation.x, 0, relax);
        w.leftArm.rotation.x = THREE.MathUtils.lerp(w.leftArm.rotation.x, 0.25, relax);
        w.rightArm.rotation.x = pose.rightArmRotX;
        w.rightArm.rotation.z = pose.rightArmRotZ;
        w.bodyPivot.rotation.x = THREE.MathUtils.lerp(w.bodyPivot.rotation.x, pose.bodyLeanX, 1 - Math.exp(-20 * dt));
        w.bodyPivot.rotation.y = pose.torsoTwistY;
        w.bodyPivot.rotation.z = THREE.MathUtils.lerp(w.bodyPivot.rotation.z, 0, relax);
      } else if (moving || jammed) {
        const swing = Math.sin(w.phase) * (jammed ? 0.78 : 0.65);
        w.leftLeg.rotation.x = swing;
        w.rightLeg.rotation.x = -swing;
        w.leftArm.rotation.x = -swing * 0.8;
        w.rightArm.rotation.x = w.role === 'hunter' ? -1.75 + swing * 0.22 : swing * 0.75;
        w.rightArm.rotation.z = THREE.MathUtils.lerp(w.rightArm.rotation.z, 0, relax);
        w.bodyPivot.rotation.x = THREE.MathUtils.lerp(w.bodyPivot.rotation.x, 0, relax);
        w.bodyPivot.rotation.y = THREE.MathUtils.lerp(w.bodyPivot.rotation.y, 0, relax);
        w.bodyPivot.rotation.z = Math.sin(w.phase) * 0.06;
      } else {
        w.leftLeg.rotation.x = THREE.MathUtils.lerp(w.leftLeg.rotation.x, 0, relax);
        w.rightLeg.rotation.x = THREE.MathUtils.lerp(w.rightLeg.rotation.x, 0, relax);
        w.leftArm.rotation.x = THREE.MathUtils.lerp(w.leftArm.rotation.x, 0, relax);
        const idleRightArmX = w.role === 'hunter' ? -1.75 : 0;
        w.rightArm.rotation.x = THREE.MathUtils.lerp(w.rightArm.rotation.x, idleRightArmX, relax);
        w.rightArm.rotation.z = THREE.MathUtils.lerp(w.rightArm.rotation.z, 0, relax);
        w.bodyPivot.rotation.x = THREE.MathUtils.lerp(w.bodyPivot.rotation.x, 0, relax);
        w.bodyPivot.rotation.y = THREE.MathUtils.lerp(w.bodyPivot.rotation.y, 0, relax);
        w.bodyPivot.rotation.z = THREE.MathUtils.lerp(w.bodyPivot.rotation.z, 0, relax);
      }

      // 背中の荷物（アイテム種別別 3D メッシュ、見た目は上限 MAX_STAFF_VISUAL_CARRY で打ち止め）
      const itemH = ITEM_DEFS[w.carryItemId].stackHeight;
      const visualCarry = Math.min(w.carry, MAX_STAFF_VISUAL_CARRY);
      for (let k = 0; k < visualCarry; k++) {
        this.dummy.position.set(
          w.x - Math.sin(w.angle) * 0.24,
          0.55 + k * itemH + bob,
          w.z - Math.cos(w.angle) * 0.24
        );
        this.dummy.rotation.set(0, w.angle, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.workerCargoPool.pushInstance(w.carryItemId, this.dummy.matrix);
      }
    }

    this.workerCargoPool.endFrame();
    this.updateWorkerDust(dt);
  }

  private nextDustRand(): number {
    this.dustSeed = (this.dustSeed * 1664525 + 1013904223) >>> 0;
    return this.dustSeed / 4294967296;
  }

  /** 移動中のワーカー背後に小さな白い足元土煙パフを1粒発生（ゼロ割り当て） */
  private spawnWorkerDust(x: number, z: number, angle: number): void {
    for (let i = 0; i < WORKER_DUST_COUNT; i++) {
      const p = this.workerDust[i];
      if (!p || p.active) continue;
      p.active = true;
      p.x = x - Math.sin(angle) * 0.22 + (this.nextDustRand() - 0.5) * 0.14;
      p.y = 0.08;
      p.z = z - Math.cos(angle) * 0.22 + (this.nextDustRand() - 0.5) * 0.14;
      p.vx = -Math.sin(angle) * 0.25 + (this.nextDustRand() - 0.5) * 0.22;
      p.vy = 0.34 + this.nextDustRand() * 0.24;
      p.vz = -Math.cos(angle) * 0.25 + (this.nextDustRand() - 0.5) * 0.22;
      p.age = 0;
      p.maxAge = 0.28 + this.nextDustRand() * 0.14;
      p.scale = 0.55 + this.nextDustRand() * 0.32;
      return;
    }
  }

  /** ワーカー足元土煙プールの毎フレーム更新（ゼロ割り当て） */
  private updateWorkerDust(dt: number): void {
    let dirty = false;
    for (let i = 0; i < WORKER_DUST_COUNT; i++) {
      const p = this.workerDust[i];
      if (!p || !p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.workerDustMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.age / p.maxAge;
      const sc = p.scale * (0.45 + Math.sin(t * Math.PI) * 1.15) * (1 - t * 0.35);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(Math.max(0.01, sc));
      this.dummy.updateMatrix();
      this.workerDustMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (dirty) {
      this.workerDustMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateStandardWorker(
    w: WorkerAgent,
    hub: THREE.Vector3,
    speed: number,
    dt: number
  ): { moving: boolean; jammed: boolean } {
    w.carryItemId = 'crop';
    let moving = false;
    let jammed = false;

    if (w.state === 0) {
      if (!w.target || w.target.growth < 0.99 || w.target.reservedBy !== w.id) {
        if (w.target && w.target.reservedBy === w.id) w.target.reservedBy = -1;
        w.target = this.findNearestCrop(w.x, w.z, w.id);
      }
      if (w.target) {
        const rem = this.moveToward(w, w.target.worldX, w.target.worldZ, speed, dt);
        moving = true;
        if (rem < 0.3) {
          w.target.growth = 0;
          w.target.reservedBy = -1;
          w.carryValue += w.target.currencyValue;
          w.carry += 1;
          w.target = null;
          if (w.carry >= this.staffCarryMax) w.state = 1;
        }
      } else if (w.carry > 0) {
        w.state = 1;
      }
    } else {
      const dx = hub.x - w.x;
      const dz = hub.z - w.z;
      const d = Math.hypot(dx, dz);
      const step = d > 1e-4 ? Math.min(d, speed * dt) : 0;
      const nextX = d > 1e-4 ? w.x + (dx / d) * step : w.x;
      const nextZ = d > 1e-4 ? w.z + (dz / d) * step : w.z;

      if (this.isWallBlocked?.(nextX, nextZ)) {
        jammed = true;
        const queueRow = Math.floor(w.id / 4);
        const queueCol = (w.id % 4) - 1.5;
        const waitX = 0.46 - queueRow * 0.34;
        const waitZ = 0.22 + queueCol * 0.34;
        this.moveToward(w, waitX, waitZ, speed * 0.85, dt);
        const lookAngle = Math.atan2(hub.x - w.x, hub.z - w.z);
        let diff = lookAngle - w.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        w.angle += diff * Math.min(1, dt * 10);
      } else {
        const rem = this.moveToward(w, hub.x, hub.z, speed, dt);
        moving = true;
        if (rem < 0.5) {
          this.deliverToHub(w.x, 0.9, w.z, w.carryValue);
          w.carry = 0;
          w.carryValue = 0;
          w.state = 0;
        }
      }
    }
    return { moving, jammed };
  }

  private updateHunterWorker(w: WorkerAgent, dt: number): { moving: boolean; pose: ToolPoseOutput } {
    const jomon = this.jomonWilderness;
    const campfire = jomon?.campfireStation;
    if (!jomon || !campfire) {
      w.toolAction.clearTarget();
      return { moving: false, pose: w.toolAction.update(dt, w.x, w.z) };
    }

    w.carryItemId = 'raw_meat';
    const speed = 3.4 * (1 + (this.buffs.automationSpeedMult - 1) * 0.6) * this.staffSpeedMult;
    w.toolAction.setSpeedMultiplier(this.staffSpeedMult);
    let moving = false;

    if (w.state === 0) {
      if (
        !w.boarTarget ||
        !w.boarTarget.unlocked ||
        !w.boarTarget.alive ||
        w.boarTarget.hp <= 0 ||
        w.boarTarget.reservedBy !== w.id
      ) {
        if (w.boarTarget && w.boarTarget.reservedBy === w.id) {
          w.boarTarget.reservedBy = -1;
        }
        w.boarTarget = jomon.findNearestBoar(w.x, w.z, w.id);
      }

      if (w.boarTarget) {
        const dist = Math.hypot(w.boarTarget.x - w.x, w.boarTarget.z - w.z);
        if (dist > 1.32) {
          this.moveToward(w, w.boarTarget.x, w.boarTarget.z, speed, dt);
          moving = true;
          w.toolAction.clearTarget();
        } else {
          w.toolAction.setTarget('spear_hunt', w.boarTarget.x, w.boarTarget.z);
        }
      } else {
        w.toolAction.clearTarget();
        if (w.carry > 0) {
          w.state = 1;
        }
      }
    } else {
      w.toolAction.clearTarget();
      const inPos = campfire.config.inputZonePos;
      const rem = this.moveToward(w, inPos.x, inPos.z, speed, dt);
      if (rem >= 0.45) {
        moving = true;
      } else {
        if (w.carry > 0 && w.actionCooldown <= 0 && campfire.canAcceptInput()) {
          w.carry -= 1;
          w.actionCooldown = 0.18;
          campfire.getTopInputWorldPos(this.tmpTargetPos);
          this.currency.spawnFlyingItem({
            kind: 'sheaf',
            itemId: 'raw_meat',
            startX: w.x - Math.sin(w.angle) * 0.24,
            startY: 0.7 + w.carry * ITEM_DEFS.raw_meat.stackHeight,
            startZ: w.z - Math.cos(w.angle) * 0.24,
            endX: this.tmpTargetPos.x,
            endY: this.tmpTargetPos.y + 0.08,
            endZ: this.tmpTargetPos.z,
            arcHeight: 0.75,
            duration: 0.2,
            onComplete: () => {
              campfire.addInput(1);
            },
          });
        }
        if (w.carry <= 0) {
          w.state = 0;
        }
      }
    }

    const pose = w.toolAction.update(dt, w.x, w.z);
    if (pose.hitTriggered && w.boarTarget && w.state === 0) {
      const boar = w.boarTarget;
      const res = jomon.damageBoar(boar, w.x, w.z);
      if (res.defeated) {
        const prevCarry = w.carry;
        const take = Math.min(res.dropCount, Math.max(0, this.staffCarryMax - w.carry));
        w.carry += take;
        for (let k = 0; k < take; k++) {
          const stackIdx = prevCarry + k;
          const offX = (k - (take - 1) * 0.5) * 0.22;
          const offZ = (k % 2 === 0 ? 1 : -1) * 0.14;
          this.currency.spawnFlyingItem({
            kind: 'sheaf',
            itemId: 'raw_meat',
            startX: res.x + offX,
            startY: 0.35,
            startZ: res.z + offZ,
            endX: w.x - Math.sin(w.angle) * 0.24,
            endY: 0.55 + stackIdx * ITEM_DEFS.raw_meat.stackHeight,
            endZ: w.z - Math.cos(w.angle) * 0.24,
            arcHeight: 0.9,
            duration: 0.2,
          });
        }
        w.boarTarget = null;
        w.toolAction.clearTarget();
        if (w.carry >= this.staffCarryMax) {
          w.state = 1;
        }
      }
    }

    return { moving, pose };
  }

  private updateLumberjackWorker(w: WorkerAgent, dt: number): { moving: boolean; pose: ToolPoseOutput } {
    const jomon = this.jomonWilderness;
    const sawmill = jomon?.sawmillStation;
    if (!jomon || !sawmill) {
      w.toolAction.clearTarget();
      return { moving: false, pose: w.toolAction.update(dt, w.x, w.z) };
    }

    w.carryItemId = 'log';
    const speed = 3.2 * (1 + (this.buffs.automationSpeedMult - 1) * 0.6) * this.staffSpeedMult;
    w.toolAction.setSpeedMultiplier(this.staffSpeedMult);
    let moving = false;

    if (w.state === 0) {
      if (
        !w.treeTarget ||
        !w.treeTarget.unlocked ||
        w.treeTarget.growth < 1 ||
        w.treeTarget.fallingTimer > 0 ||
        w.treeTarget.hp <= 0 ||
        w.treeTarget.reservedBy !== w.id
      ) {
        if (w.treeTarget && w.treeTarget.reservedBy === w.id) {
          w.treeTarget.reservedBy = -1;
        }
        w.treeTarget = jomon.findNearestTree(w.x, w.z, w.id);
      }

      if (w.treeTarget) {
        const dist = Math.hypot(w.treeTarget.x - w.x, w.treeTarget.z - w.z);
        if (dist > 1.25) {
          this.moveToward(w, w.treeTarget.x, w.treeTarget.z, speed, dt);
          moving = true;
          w.toolAction.clearTarget();
        } else {
          w.toolAction.setTarget('axe_chop', w.treeTarget.x, w.treeTarget.z);
        }
      } else {
        w.toolAction.clearTarget();
        if (w.carry > 0) {
          w.state = 1;
        }
      }
    } else {
      w.toolAction.clearTarget();
      const inPos = sawmill.config.inputZonePos;
      const rem = this.moveToward(w, inPos.x, inPos.z, speed, dt);
      if (rem >= 0.45) {
        moving = true;
      } else {
        if (w.carry > 0 && w.actionCooldown <= 0 && sawmill.canAcceptInput()) {
          w.carry -= 1;
          w.actionCooldown = 0.18;
          sawmill.getTopInputWorldPos(this.tmpTargetPos);
          this.currency.spawnFlyingItem({
            kind: 'sheaf',
            itemId: 'log',
            startX: w.x - Math.sin(w.angle) * 0.24,
            startY: 0.7 + w.carry * ITEM_DEFS.log.stackHeight,
            startZ: w.z - Math.cos(w.angle) * 0.24,
            endX: this.tmpTargetPos.x,
            endY: this.tmpTargetPos.y + 0.08,
            endZ: this.tmpTargetPos.z,
            arcHeight: 0.75,
            duration: 0.2,
            onComplete: () => {
              sawmill.addInput(1);
            },
          });
        }
        if (w.carry <= 0) {
          w.state = 0;
        }
      }
    }

    const pose = w.toolAction.update(dt, w.x, w.z);
    if (pose.hitTriggered && w.treeTarget && w.state === 0) {
      const tree = w.treeTarget;
      const res = jomon.damageTree(tree, w.x, w.z);
      if (res.felled) {
        const prevCarry = w.carry;
        const take = Math.min(res.dropCount, Math.max(0, this.staffCarryMax - w.carry));
        w.carry += take;
        for (let k = 0; k < take; k++) {
          const stackIdx = prevCarry + k;
          const offX = (k - (take - 1) * 0.5) * 0.22;
          const offZ = (k % 2 === 0 ? 1 : -1) * 0.14;
          this.currency.spawnFlyingItem({
            kind: 'sheaf',
            itemId: 'log',
            startX: res.x + offX,
            startY: 0.45,
            startZ: res.z + offZ,
            endX: w.x - Math.sin(w.angle) * 0.24,
            endY: 0.55 + stackIdx * ITEM_DEFS.log.stackHeight,
            endZ: w.z - Math.cos(w.angle) * 0.24,
            arcHeight: 0.95,
            duration: 0.21,
          });
        }
        w.treeTarget = null;
        w.toolAction.clearTarget();
        if (w.carry >= this.staffCarryMax) {
          w.state = 1;
        }
      }
    }

    return { moving, pose };
  }

  private updateVendorWorker(w: WorkerAgent, dt: number): { moving: boolean; jammed: boolean } {
    const jomon = this.jomonWilderness;
    const campfire = jomon?.campfireStation;
    if (!jomon || !campfire) return { moving: false, jammed: false };

    w.carryItemId = 'cooked_meat';
    const speed = 3.5 * (1 + (this.buffs.automationSpeedMult - 1) * 0.6) * this.staffSpeedMult;
    let moving = false;
    let jammed = false;

    if (w.state === 0) {
      const outPos = campfire.config.outputZonePos;
      const rem = this.moveToward(w, outPos.x, outPos.z, speed, dt);
      if (rem >= 0.55) {
        moving = true;
      } else {
        if (w.carry < this.staffCarryMax && w.actionCooldown <= 0 && campfire.hasOutput()) {
          if (campfire.popOutput()) {
            w.carry += 1;
            w.actionCooldown = 0.14;
            campfire.getTopOutputWorldPos(this.tmpTargetPos);
            this.currency.spawnFlyingItem({
              kind: 'sheaf',
              itemId: 'cooked_meat',
              startX: this.tmpTargetPos.x,
              startY: this.tmpTargetPos.y,
              startZ: this.tmpTargetPos.z,
              endX: w.x,
              endY: 0.72,
              endZ: w.z,
              arcHeight: 0.55,
              duration: 0.14,
            });
          }
        }
        if (
          w.carry >= this.staffCarryMax ||
          (w.carry > 0 && !campfire.hasOutput() && !campfire.isProcessing() && campfire.getInputCount() === 0)
        ) {
          w.state = 1;
        }
      }
    } else {
      const spot = jomon.vendorSpotPos;
      const dx = spot.x - w.x;
      const dz = spot.z - w.z;
      const d = Math.hypot(dx, dz);
      const step = d > 1e-4 ? Math.min(d, speed * dt) : 0;
      const nextX = d > 1e-4 ? w.x + (dx / d) * step : w.x;
      const nextZ = d > 1e-4 ? w.z + (dz / d) * step : w.z;

      if (this.isWallBlocked?.(nextX, nextZ)) {
        // 関所ゲート前で立ち往生し、z方向に並んで渋滞する
        jammed = true;
        const queueRow = Math.floor(w.id / 4);
        const queueCol = (w.id % 4) - 1.5;
        const waitX = spot.x - 0.52 - queueRow * 0.34;
        const waitZ = spot.z + queueCol * 0.34;
        this.moveToward(w, waitX, waitZ, speed * 0.85, dt);
        const lookAngle = Math.atan2(spot.x - w.x, spot.z - w.z);
        let diff = lookAngle - w.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        w.angle += diff * Math.min(1, dt * 10);
      } else {
        const rem = this.moveToward(w, spot.x, spot.z, speed, dt);
        if (rem >= 0.55) {
          moving = true;
        } else {
          if (w.carry > 0 && w.actionCooldown <= 0) {
            const res = jomon.serveOneCookedMeat();
            if (res) {
              w.carry -= 1;
              w.actionCooldown = 0.35;
              this.currency.spawnFlyingItem({
                kind: 'sheaf',
                itemId: 'cooked_meat',
                startX: w.x,
                startY: 0.82,
                startZ: w.z,
                endX: res.customerX,
                endY: 0.85,
                endZ: res.customerZ,
                arcHeight: 0.72,
                duration: 0.22,
                onComplete: () => {
                  const bales = this.computeDeliveryBales(res.baseCurrencyReward);
                  if (bales > 0) {
                    this.launchToTower(res.customerX, 0.9, res.customerZ, bales);
                  }
                },
              });
            }
          }
          if (w.carry <= 0) {
            w.state = 0;
          }
        }
      }
    }

    return { moving, jammed };
  }

  // -------------------------------------------------------------------------
  // 時代2（江戸）・時代3（明治）・時代4（令和）ワーカーAI群
  // -------------------------------------------------------------------------
  private initWorkerSpawnPos(w: WorkerAgent, hub: THREE.Vector3): void {
    w.carryItemId = this.defaultItemForRole(w.role);
    switch (w.role) {
      case 'hunter':
        w.x = -10.2;
        w.z = 0;
        break;
      case 'lumberjack':
        w.x = 10.2;
        w.z = -2.6;
        break;
      case 'vendor':
        w.x = -3.2;
        w.z = 1.8;
        break;
      case 'edo_fisher':
        w.x = -13.5;
        w.z = 7.2;
        break;
      case 'edo_miner':
        w.x = -11.0;
        w.z = -6.0;
        break;
      case 'edo_mason':
        w.x = 12.8;
        w.z = -6.0;
        break;
      case 'hikyaku':
        w.x = -8.4;
        w.z = 5.4;
        break;
      case 'meiji_harvester':
        w.x = -13.2;
        w.z = -6.4;
        break;
      case 'meiji_miner':
        w.x = 13.0;
        w.z = -6.4;
        break;
      case 'engineer':
        w.x = -10.8;
        w.z = 6.2;
        break;
      case 'reiwa_harvester':
        w.x = -15.2;
        w.z = -9.0;
        break;
      case 'reiwa_fabricator':
        w.x = 15.2;
        w.z = -7.2;
        break;
      default:
        w.x = hub.x - 0.8;
        w.z = hub.z + 0.4;
        break;
    }
  }

  private updateEra234Worker(
    w: WorkerAgent,
    dt: number
  ): { moving: boolean; jammed: boolean; pose: ToolPoseOutput } {
    const field = this.era234Field;
    if (!field || !field.isActiveEra()) {
      w.toolAction.clearTarget();
      return { moving: false, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
    }

    const mult = (1 + (this.buffs.automationSpeedMult - 1) * 0.6) * this.staffSpeedMult;
    w.toolAction.setSpeedMultiplier(this.staffSpeedMult);

    switch (w.role) {
      case 'edo_fisher':
        return this.updateGatherAndVendorWorker(w, field, 'fish', 'fishing_rod', 3.6 * mult, dt);
      case 'edo_miner':
        return this.updateDualFeedWorker(
          w,
          field,
          'edo_blacksmith',
          'iron_ore',
          'pickaxe_mine',
          'charcoal',
          'pickaxe_mine',
          3.6 * mult,
          dt
        );
      case 'edo_mason':
        return this.updateSingleFeedWorker(w, field, 'edo_kiln', 'raw_stone', 'pickaxe_mine', 3.5 * mult, dt);
      case 'hikyaku':
        return this.updateHikyakuWorker(w, field, 5.2 * mult, dt);
      case 'meiji_harvester':
        return this.updateDualFeedWorker(
          w,
          field,
          'meiji_silk_mill',
          'cocoon',
          'sickle_harvest',
          'coal',
          'pickaxe_mine',
          3.8 * mult,
          dt
        );
      case 'meiji_miner':
        return this.updateDualFeedWorker(
          w,
          field,
          'meiji_furnace',
          'iron_ore',
          'pickaxe_mine',
          'coal',
          'pickaxe_mine',
          3.8 * mult,
          dt
        );
      case 'engineer':
        return this.updateEngineerWorker(w, field, 4.4 * mult, dt);
      case 'reiwa_harvester':
        return this.updateReiwaHarvesterWorker(w, field, 4.5 * mult, dt);
      case 'reiwa_fabricator':
        return this.updateDualFeedWorker(
          w,
          field,
          'reiwa_hightech_fab',
          'rare_metal',
          'laser_beam',
          'energy_cell',
          'laser_beam',
          4.4 * mult,
          dt
        );
      default:
        w.toolAction.clearTarget();
        return { moving: false, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
    }
  }

  /** 指定アイテムを採集ノードから採取する共通ステップ（ゼロ割り当て） */
  private gatherEraNodeStep(
    w: WorkerAgent,
    field: Era234FieldSystem,
    itemId: ItemId,
    toolKind: Exclude<ToolActionKind, 'none'>,
    speed: number,
    dt: number
  ): { moving: boolean; pose: ToolPoseOutput } {
    w.carryItemId = itemId;
    let moving = false;

    if (
      !w.eraNodeTarget ||
      !w.eraNodeTarget.alive ||
      w.eraNodeTarget.hp <= 0 ||
      w.eraNodeTarget.itemId !== itemId ||
      w.eraNodeTarget.reservedBy !== w.id
    ) {
      if (w.eraNodeTarget && w.eraNodeTarget.reservedBy === w.id) {
        w.eraNodeTarget.reservedBy = -1;
      }
      w.eraNodeTarget = field.findNearestNodeByItem(itemId, w.x, w.z, w.id);
    }

    if (w.eraNodeTarget) {
      const dist = Math.hypot(w.eraNodeTarget.x - w.x, w.eraNodeTarget.z - w.z);
      const reach =
        toolKind === 'fishing_rod' ? 1.95 : toolKind === 'laser_beam' ? 2.15 : 1.35;
      if (dist > reach) {
        this.moveToward(w, w.eraNodeTarget.x, w.eraNodeTarget.z, speed, dt);
        moving = true;
        w.toolAction.clearTarget();
      } else {
        w.toolAction.setTarget(toolKind, w.eraNodeTarget.x, w.eraNodeTarget.z);
        if (toolKind === 'laser_beam') {
          const beamLen = Math.max(0.45, dist - 0.35);
          w.toolRig.setBeamLength(beamLen);
          w.spriteToolRig.setBeamLength(beamLen);
        }
      }
    } else {
      w.toolAction.clearTarget();
      if (w.carry > 0) w.state = 1;
    }

    const pose = w.toolAction.update(dt, w.x, w.z);
    if (pose.hitTriggered && w.eraNodeTarget && w.state === 0) {
      const node = w.eraNodeTarget;
      const res = field.damageNode(node, w.x, w.z, 1);
      if (res.harvested) {
        const prevCarry = w.carry;
        const take = Math.min(res.dropCount, Math.max(0, this.staffCarryMax - w.carry));
        w.carry += take;
        for (let k = 0; k < take; k++) {
          const stackIdx = prevCarry + k;
          const offX = (k - (take - 1) * 0.5) * 0.22;
          const offZ = (k % 2 === 0 ? 1 : -1) * 0.14;
          this.currency.spawnFlyingItem({
            kind: 'sheaf',
            itemId,
            startX: res.x + offX,
            startY: 0.42,
            startZ: res.z + offZ,
            endX: w.x - Math.sin(w.angle) * 0.24,
            endY: 0.55 + stackIdx * ITEM_DEFS[itemId].stackHeight,
            endZ: w.z - Math.cos(w.angle) * 0.24,
            arcHeight: 0.9,
            duration: 0.2,
          });
        }
        w.eraNodeTarget = null;
        w.toolAction.clearTarget();
        if (w.carry >= this.staffCarryMax) {
          w.state = 1;
        }
      }
    }

    return { moving, pose };
  }

  /** ステーションの入力ゾーン（主入力または副入力）へ運搬投入 */
  private deliverToStationInput(
    w: WorkerAgent,
    station: ProcessorStation,
    useSecondary: boolean,
    itemId: ItemId,
    speed: number,
    dt: number
  ): boolean {
    const pos =
      useSecondary && station.config.secondaryInputZonePos
        ? station.config.secondaryInputZonePos
        : station.config.inputZonePos;
    const rem = this.moveToward(w, pos.x, pos.z, speed, dt);
    if (rem >= 0.52) return true;

    const canAccept = useSecondary ? station.canAcceptSecondaryInput() : station.canAcceptInput();
    if (w.carry > 0 && w.actionCooldown <= 0 && canAccept) {
      w.carry -= 1;
      w.actionCooldown = 0.16;
      if (useSecondary) {
        station.getTopSecondaryInputWorldPos(this.tmpTargetPos);
      } else {
        station.getTopInputWorldPos(this.tmpTargetPos);
      }
      this.currency.spawnFlyingItem({
        kind: 'sheaf',
        itemId,
        startX: w.x - Math.sin(w.angle) * 0.24,
        startY: 0.7 + w.carry * ITEM_DEFS[itemId].stackHeight,
        startZ: w.z - Math.cos(w.angle) * 0.24,
        endX: this.tmpTargetPos.x,
        endY: this.tmpTargetPos.y + 0.08,
        endZ: this.tmpTargetPos.z,
        arcHeight: 0.75,
        duration: 0.2,
        onComplete: () => {
          if (useSecondary) station.addSecondaryInput(1);
          else station.addInput(1);
        },
      });
    }
    if (w.carry <= 0) {
      w.state = 0;
    }
    return false;
  }

  /** ステーションの出力ゾーンからアイテムを受け取る */
  private pickupFromStationOutput(
    w: WorkerAgent,
    station: ProcessorStation,
    itemId: ItemId,
    speed: number,
    dt: number
  ): boolean {
    w.carryItemId = itemId;
    const outPos = station.config.outputZonePos;
    const rem = this.moveToward(w, outPos.x, outPos.z, speed, dt);
    if (rem >= 0.58) return true;

    if (w.carry < this.staffCarryMax && w.actionCooldown <= 0 && station.hasOutput()) {
      if (station.popOutput()) {
        w.carry += 1;
        w.actionCooldown = 0.14;
        station.getTopOutputWorldPos(this.tmpTargetPos);
        this.currency.spawnFlyingItem({
          kind: 'sheaf',
          itemId,
          startX: this.tmpTargetPos.x,
          startY: this.tmpTargetPos.y,
          startZ: this.tmpTargetPos.z,
          endX: w.x,
          endY: 0.72,
          endZ: w.z,
          arcHeight: 0.55,
          duration: 0.14,
        });
      }
    }
    if (
      w.carry >= this.staffCarryMax ||
      (w.carry > 0 && !station.hasOutput() && !station.isProcessing() && station.getInputCount() === 0)
    ) {
      w.state = 1;
    }
    return false;
  }

  /** 販売スポットへ納品（壁ブロック時は手前で渋滞） */
  private deliverToVendorOrJam(
    w: WorkerAgent,
    field: Era234FieldSystem,
    itemId: ItemId,
    speed: number,
    dt: number
  ): { moving: boolean; jammed: boolean } {
    const spot = field.vendorSpotPos;
    if (!spot) {
      w.state = 0;
      return { moving: false, jammed: false };
    }
    const dx = spot.x - w.x;
    const dz = spot.z - w.z;
    const d = Math.hypot(dx, dz);
    const step = d > 1e-4 ? Math.min(d, speed * dt) : 0;
    const nextX = d > 1e-4 ? w.x + (dx / d) * step : w.x;
    const nextZ = d > 1e-4 ? w.z + (dz / d) * step : w.z;

    if (this.isWallBlocked?.(nextX, nextZ)) {
      const queueRow = Math.floor(w.id / 4);
      const queueCol = (w.id % 4) - 1.5;
      this.moveToward(w, spot.x - 0.52 - queueRow * 0.34, spot.z + queueCol * 0.34, speed * 0.85, dt);
      return { moving: false, jammed: true };
    }

    const rem = this.moveToward(w, spot.x, spot.z, speed, dt);
    if (rem >= 0.58) return { moving: true, jammed: false };

    if (w.carry > 0 && w.actionCooldown <= 0) {
      const served = field.serveVendorItem(itemId);
      if (served) {
        w.carry -= 1;
        w.actionCooldown = 0.28;
        this.currency.spawnFlyingItem({
          kind: 'sheaf',
          itemId,
          startX: w.x,
          startY: 0.82,
          startZ: w.z,
          endX: served.targetX,
          endY: 0.85,
          endZ: served.targetZ,
          arcHeight: 0.72,
          duration: 0.22,
          onComplete: () => {
            const bales = this.computeDeliveryBales(served.baseCurrencyReward);
            if (bales > 0) this.launchToTower(served.targetX, 0.9, served.targetZ, bales);
          },
        });
      }
    }
    if (w.carry <= 0) w.state = 0;
    return { moving: false, jammed: false };
  }

  /** 大口出荷ドックへ積み込み（壁ブロック時は手前で渋滞） */
  private deliverToShipmentOrJam(
    w: WorkerAgent,
    field: Era234FieldSystem,
    itemId: ItemId,
    speed: number,
    dt: number
  ): { moving: boolean; jammed: boolean } {
    const dockPos = field.shipmentDockPos;
    if (!dockPos) {
      w.state = 0;
      return { moving: false, jammed: false };
    }
    const dx = dockPos.x - w.x;
    const dz = dockPos.z - w.z;
    const d = Math.hypot(dx, dz);
    const step = d > 1e-4 ? Math.min(d, speed * dt) : 0;
    const nextX = d > 1e-4 ? w.x + (dx / d) * step : w.x;
    const nextZ = d > 1e-4 ? w.z + (dz / d) * step : w.z;

    if (this.isWallBlocked?.(nextX, nextZ)) {
      return { moving: false, jammed: true };
    }

    const rem = this.moveToward(w, dockPos.x, dockPos.z, speed, dt);
    if (rem >= 0.72) return { moving: true, jammed: false };

    if (w.carry > 0 && w.actionCooldown <= 0 && field.canLoadShipment()) {
      const loaded = field.loadShipmentItem();
      if (loaded) {
        w.carry -= 1;
        w.actionCooldown = 0.24;
        this.currency.spawnFlyingItem({
          kind: 'sheaf',
          itemId,
          startX: w.x,
          startY: 0.85,
          startZ: w.z,
          endX: loaded.vehicleX,
          endY: 0.9,
          endZ: loaded.vehicleZ,
          arcHeight: 0.9,
          duration: 0.24,
          onComplete: () => {
            const imm = this.computeDeliveryBales(loaded.baseImmediateReward);
            if (imm > 0) this.launchToTower(loaded.vehicleX, 1.0, loaded.vehicleZ, imm);
            if (loaded.departedNow && loaded.departureBonusReward > 0) {
              const bonus = this.computeDeliveryBales(loaded.departureBonusReward);
              if (bonus > 0) this.launchToTower(loaded.vehicleX, 1.4, loaded.vehicleZ, bonus);
            }
          },
        });
      }
    }
    if (w.carry <= 0) w.state = 0;
    return { moving: false, jammed: false };
  }

  private updateGatherAndVendorWorker(
    w: WorkerAgent,
    field: Era234FieldSystem,
    itemId: ItemId,
    toolKind: Exclude<ToolActionKind, 'none'>,
    speed: number,
    dt: number
  ): { moving: boolean; jammed: boolean; pose: ToolPoseOutput } {
    if (w.state === 0) {
      const res = this.gatherEraNodeStep(w, field, itemId, toolKind, speed, dt);
      return { moving: res.moving, jammed: false, pose: res.pose };
    }
    w.toolAction.clearTarget();
    const res = this.deliverToVendorOrJam(w, field, itemId, speed, dt);
    return { moving: res.moving, jammed: res.jammed, pose: w.toolAction.update(dt, w.x, w.z) };
  }

  private updateSingleFeedWorker(
    w: WorkerAgent,
    field: Era234FieldSystem,
    stationId: string,
    itemId: ItemId,
    toolKind: Exclude<ToolActionKind, 'none'>,
    speed: number,
    dt: number
  ): { moving: boolean; jammed: boolean; pose: ToolPoseOutput } {
    const station = field.getStationById(stationId);
    if (!station) {
      w.toolAction.clearTarget();
      return { moving: false, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
    }
    if (w.state === 0) {
      const res = this.gatherEraNodeStep(w, field, itemId, toolKind, speed, dt);
      return { moving: res.moving, jammed: false, pose: res.pose };
    }
    w.toolAction.clearTarget();
    const moving = this.deliverToStationInput(w, station, false, itemId, speed, dt);
    return { moving, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
  }

  private updateDualFeedWorker(
    w: WorkerAgent,
    field: Era234FieldSystem,
    stationId: string,
    primaryItem: ItemId,
    primaryTool: Exclude<ToolActionKind, 'none'>,
    secondaryItem: ItemId,
    secondaryTool: Exclude<ToolActionKind, 'none'>,
    speed: number,
    dt: number
  ): { moving: boolean; jammed: boolean; pose: ToolPoseOutput } {
    const station = field.getStationById(stationId);
    if (!station) {
      w.toolAction.clearTarget();
      return { moving: false, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
    }
    if (w.state === 0) {
      if (w.carry === 0) {
        const wantPrimary = station.getInputCount() <= station.getSecondaryInputCount();
        const nextItem = wantPrimary ? primaryItem : secondaryItem;
        if (w.carryItemId !== nextItem) {
          if (w.eraNodeTarget && w.eraNodeTarget.reservedBy === w.id) {
            w.eraNodeTarget.reservedBy = -1;
          }
          w.eraNodeTarget = null;
          w.carryItemId = nextItem;
        }
      }
      const isPrimary = w.carryItemId === primaryItem;
      const res = this.gatherEraNodeStep(
        w,
        field,
        isPrimary ? primaryItem : secondaryItem,
        isPrimary ? primaryTool : secondaryTool,
        speed,
        dt
      );
      return { moving: res.moving, jammed: false, pose: res.pose };
    }

    w.toolAction.clearTarget();
    const useSecondary = w.carryItemId === secondaryItem;
    const moving = this.deliverToStationInput(w, station, useSecondary, w.carryItemId, speed, dt);
    return { moving, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
  }

  private updateHikyakuWorker(
    w: WorkerAgent,
    field: Era234FieldSystem,
    speed: number,
    dt: number
  ): { moving: boolean; jammed: boolean; pose: ToolPoseOutput } {
    const blacksmith = field.getStationById('edo_blacksmith');
    if (w.state === 0) {
      if (
        blacksmith &&
        (blacksmith.hasOutput() ||
          blacksmith.isProcessing() ||
          (w.carry > 0 && w.carryItemId === 'katana'))
      ) {
        w.toolAction.clearTarget();
        const moving = this.pickupFromStationOutput(w, blacksmith, 'katana', speed, dt);
        return { moving, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
      }
      // 鍛冶屋に刀が無い間は鮮魚を寿司屋台へ届ける
      const res = this.gatherEraNodeStep(w, field, 'fish', 'fishing_rod', speed * 0.85, dt);
      return { moving: res.moving, jammed: false, pose: res.pose };
    }

    w.toolAction.clearTarget();
    const res =
      w.carryItemId === 'katana'
        ? this.deliverToShipmentOrJam(w, field, 'katana', speed, dt)
        : this.deliverToVendorOrJam(w, field, 'fish', speed, dt);
    return { moving: res.moving, jammed: res.jammed, pose: w.toolAction.update(dt, w.x, w.z) };
  }

  private updateEngineerWorker(
    w: WorkerAgent,
    field: Era234FieldSystem,
    speed: number,
    dt: number
  ): { moving: boolean; jammed: boolean; pose: ToolPoseOutput } {
    const silkMill = field.getStationById('meiji_silk_mill');
    w.toolAction.clearTarget();
    if (!silkMill) {
      return { moving: false, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
    }
    if (w.state === 0) {
      const moving = this.pickupFromStationOutput(w, silkMill, 'raw_silk', speed, dt);
      return { moving, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
    }
    // SLがホームに居ればSL積込、発車中なら中央取引所へ売却
    const res = field.canLoadShipment()
      ? this.deliverToShipmentOrJam(w, field, 'raw_silk', speed, dt)
      : this.deliverToVendorOrJam(w, field, 'raw_silk', speed, dt);
    return { moving: res.moving, jammed: res.jammed, pose: w.toolAction.update(dt, w.x, w.z) };
  }

  private updateReiwaHarvesterWorker(
    w: WorkerAgent,
    field: Era234FieldSystem,
    speed: number,
    dt: number
  ): { moving: boolean; jammed: boolean; pose: ToolPoseOutput } {
    const semicon = field.getStationById('reiwa_semicon');
    const robotLine = field.getStationById('reiwa_robot_line');
    if (!semicon || !robotLine) {
      w.toolAction.clearTarget();
      return { moving: false, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
    }

    if (w.state === 0) {
      if (w.carry === 0) {
        const shouldMoveChip =
          semicon.hasOutput() &&
          robotLine.canAcceptInput() &&
          (robotLine.getInputCount() <= 4 || semicon.getOutputCount() >= 2);
        const nextItem: ItemId = shouldMoveChip ? 'ai_chip' : 'rare_metal';
        if (w.carryItemId !== nextItem) {
          if (w.eraNodeTarget && w.eraNodeTarget.reservedBy === w.id) {
            w.eraNodeTarget.reservedBy = -1;
          }
          w.eraNodeTarget = null;
          w.carryItemId = nextItem;
        }
      }

      if (w.carryItemId === 'ai_chip') {
        w.toolAction.clearTarget();
        const moving = this.pickupFromStationOutput(w, semicon, 'ai_chip', speed, dt);
        return { moving, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
      }

      const res = this.gatherEraNodeStep(w, field, 'rare_metal', 'laser_beam', speed, dt);
      return { moving: res.moving, jammed: false, pose: res.pose };
    }

    w.toolAction.clearTarget();
    const targetStation = w.carryItemId === 'ai_chip' ? robotLine : semicon;
    const moving = this.deliverToStationInput(w, targetStation, false, w.carryItemId, speed, dt);
    return { moving, jammed: false, pose: w.toolAction.update(dt, w.x, w.z) };
  }

  private moveToward(w: WorkerAgent, tx: number, tz: number, speed: number, dt: number): number {
    const dx = tx - w.x;
    const dz = tz - w.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-4) {
      const step = Math.min(d, speed * dt);
      w.x += (dx / d) * step;
      w.z += (dz / d) * step;
      const target = Math.atan2(dx, dz);
      let diff = target - w.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      w.angle += diff * Math.min(1, dt * 12);
      w.hybridSprite?.setFacingDirection((dx - dz) * Math.SQRT1_2);
    }
    return Math.hypot(tx - w.x, tz - w.z);
  }

  private updateDrones(dt: number, elapsed: number): void {
    const hub = this.world.granaryTargetPos;
    const speed =
      4.4 *
      (1 + (this.buffs.automationSpeedMult - 1) * 0.6) *
      this.buffs.vehicleSpeedMult *
      this.staffSpeedMult;
    const droneCarryFactor = 2 * (this.staffCarryMax / 3);
    const field = this.era234Field;
    const isReiwaField = Boolean(this.era.id === 'reiwa' && field && field.isActiveEra());

    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      if (!d) continue;
      const active = i < this.droneCount;
      if (!active) {
        if (d.group.visible) {
          d.group.visible = false;
          if (d.target) d.target.reservedBy = -1;
          d.target = null;
          d.sourceStationId = null;
          d.state = 0;
        }
        continue;
      }
      if (!d.group.visible) {
        d.group.visible = true;
        d.x = isReiwaField ? 0 : hub.x;
        d.z = isReiwaField ? 0 : hub.z;
        d.y = 2.2;
        d.state = 0;
        d.sourceStationId = null;
        d.cube.visible = false;
      }

      let targetX = isReiwaField ? 0 : hub.x;
      let targetZ = isReiwaField ? 0 : hub.z;
      let targetY = 2.2;

      if (isReiwaField && field) {
        const robotLine = field.getStationById('reiwa_robot_line');
        const semicon = field.getStationById('reiwa_semicon');

        if (d.state === 0) {
          let srcStation: ProcessorStation | null = null;
          if (robotLine && robotLine.hasOutput()) {
            srcStation = robotLine;
            d.sourceStationId = 'reiwa_robot_line';
            d.carryItemId = 'smart_ev';
          } else if (semicon && semicon.hasOutput()) {
            srcStation = semicon;
            d.sourceStationId = 'reiwa_semicon';
            d.carryItemId = 'ai_chip';
          } else {
            d.sourceStationId = null;
          }

          if (srcStation) {
            targetX = srcStation.config.outputZonePos.x;
            targetZ = srcStation.config.outputZonePos.z;
            if (Math.hypot(targetX - d.x, targetZ - d.z) < 0.45) {
              d.state = 1;
            }
          } else {
            targetX = Math.cos(elapsed * 0.95 + d.phase) * 2.4;
            targetZ = Math.sin(elapsed * 0.95 + d.phase) * 2.4;
          }
        } else if (d.state === 1) {
          const srcStation = d.sourceStationId ? field.getStationById(d.sourceStationId) : null;
          if (!srcStation || !srcStation.hasOutput()) {
            d.state = 0;
          } else {
            targetX = srcStation.config.outputZonePos.x;
            targetZ = srcStation.config.outputZonePos.z;
            targetY = 0.92;
            if (d.y < 1.15) {
              if (srcStation.popOutput()) {
                d.cube.visible = true;
                d.state = 2;
              } else {
                d.state = 0;
              }
            }
          }
        } else {
          // 納品先：smart_ev かつ新幹線積込可能なら新幹線ドック、それ以外は自販機ストリート
          const useShipment = Boolean(
            d.carryItemId === 'smart_ev' && field.canLoadShipment() && field.shipmentDockPos
          );
          const dest = useShipment ? field.shipmentDockPos! : field.vendorSpotPos;
          if (dest) {
            targetX = dest.x;
            targetZ = dest.z;
            if (Math.hypot(dest.x - d.x, dest.z - d.z) < 0.55) {
              if (useShipment) {
                const loaded = field.loadShipmentItem();
                if (loaded) {
                  this.currency.spawnFlyingItem({
                    kind: 'sheaf',
                    itemId: 'smart_ev',
                    startX: d.x,
                    startY: d.y,
                    startZ: d.z,
                    endX: loaded.vehicleX,
                    endY: 0.95,
                    endZ: loaded.vehicleZ,
                    arcHeight: 0.85,
                    duration: 0.24,
                    onComplete: () => {
                      const imm = this.computeDeliveryBales(loaded.baseImmediateReward);
                      if (imm > 0) this.launchToTower(loaded.vehicleX, 1.0, loaded.vehicleZ, imm);
                      if (loaded.departedNow && loaded.departureBonusReward > 0) {
                        const bonus = this.computeDeliveryBales(loaded.departureBonusReward);
                        if (bonus > 0) this.launchToTower(loaded.vehicleX, 1.4, loaded.vehicleZ, bonus);
                      }
                    },
                  });
                }
              } else {
                const served = field.serveVendorItem(d.carryItemId);
                if (served) {
                  this.currency.spawnFlyingItem({
                    kind: 'sheaf',
                    itemId: d.carryItemId,
                    startX: d.x,
                    startY: d.y,
                    startZ: d.z,
                    endX: served.targetX,
                    endY: 0.85,
                    endZ: served.targetZ,
                    arcHeight: 0.7,
                    duration: 0.22,
                    onComplete: () => {
                      const bales = this.computeDeliveryBales(served.baseCurrencyReward);
                      if (bales > 0) this.launchToTower(served.targetX, 0.9, served.targetZ, bales);
                    },
                  });
                }
              }
              d.cube.visible = false;
              d.sourceStationId = null;
              d.state = 0;
            }
          } else {
            d.cube.visible = false;
            d.state = 0;
          }
        }
      } else if (d.state === 0) {
        if (!d.target || d.target.growth < 0.99 || d.target.reservedBy !== d.id) {
          if (d.target && d.target.reservedBy === d.id) d.target.reservedBy = -1;
          d.target = this.findNearestCrop(d.x, d.z, d.id);
        }
        if (d.target) {
          targetX = d.target.worldX;
          targetZ = d.target.worldZ;
          if (Math.hypot(targetX - d.x, targetZ - d.z) < 0.3) d.state = 1;
        } else {
          // 待機：ハブ上空を旋回
          targetX = hub.x + Math.cos(elapsed * 0.9 + d.phase) * 1.6;
          targetZ = hub.z + Math.sin(elapsed * 0.9 + d.phase) * 1.6;
        }
      } else if (d.state === 1) {
        if (!d.target) {
          d.state = 0;
        } else {
          targetX = d.target.worldX;
          targetZ = d.target.worldZ;
          targetY = 0.9;
          if (d.y < 1.05) {
            d.target.growth = 0;
            d.target.reservedBy = -1;
            d.value = d.target.currencyValue * droneCarryFactor; // ドローンはスタッフ強化に応じてまとめ運び倍増
            d.target = null;
            d.cube.visible = true;
            d.state = 2;
          }
        }
      } else {
        targetX = hub.x;
        targetZ = hub.z;
        if (Math.hypot(hub.x - d.x, hub.z - d.z) < 0.35) {
          this.deliverToHub(d.x, d.y, d.z, d.value);
          d.value = 0;
          d.cube.visible = false;
          d.state = 0;
        }
      }

      const dx = targetX - d.x;
      const dz = targetZ - d.z;
      const dist = Math.hypot(dx, dz);
      let droneStep = 0;
      if (dist > 1e-4) {
        droneStep = Math.min(dist, speed * dt);
        d.x += (dx / dist) * droneStep;
        d.z += (dz / dist) * droneStep;
        d.group.rotation.y = Math.atan2(dx, dz);
        d.hybridSprite?.setFacingDirection((dx - dz) * Math.SQRT1_2);
      }
      const droneSpeed = dt > 1e-5 ? droneStep / dt : 0;
      d.hybridSprite?.updateActorMotion({
        dt,
        elapsedSec: elapsed,
        speed: droneSpeed * 0.2,
        maxSpeed: speed,
      });
      d.y += (targetY - d.y) * Math.min(1, dt * 3.2);
      d.group.position.set(d.x, d.y + Math.sin(elapsed * 6 + d.phase) * 0.04, d.z);
      d.group.rotation.z = Math.sin(elapsed * 3 + d.phase) * 0.06;
      for (const r of d.rotors) r.rotation.y += dt * 50;
    }
  }

  private updateFacilities(dt: number): void {
    const b = this.buffs;
    for (let i = 0; i < this.world.pads.length; i++) {
      const pad = this.world.pads[i];
      if (!pad || !pad.unlocked) continue;
      const t = pad.config.type;
      if (t !== 'automation_machine' && t !== 'landmark') continue;

      const rate = pad.config.baseIncomePerSec * 0.1 * facilityLevelMult(pad.level) *
        b.automationSpeedMult * b.vehicleSpeedMult * b.globalIncomeMult * this.wallEfficiencyMult * this.feverMult;
      this.facilityAcc[i] = (this.facilityAcc[i] ?? 0) + rate * dt;
      this.facilityTimer[i] = (this.facilityTimer[i] ?? 0) + dt * this.wallEfficiencyMult;
      if ((this.facilityTimer[i] ?? 0) >= 1.8 && (this.facilityAcc[i] ?? 0) >= 1) {
        const n = Math.floor(this.facilityAcc[i] ?? 0);
        this.facilityAcc[i] = (this.facilityAcc[i] ?? 0) - n;
        this.facilityTimer[i] = 0;
        this.launchToTower(pad.worldX, 1.0, pad.worldZ, n);
      }
    }
  }

  private updateVehicles(dt: number, elapsed: number): void {
    const b = this.buffs;
    for (const v of this.vehicles) {
      const pad = this.world.pads[v.padIndex];
      if (!pad) continue;
      const on = pad.unlocked;
      if (v.group.visible !== on) {
        v.group.visible = on;
        for (const o of v.extra) o.visible = on;
        if (v.kind === 'steam_locomotive') {
          if (this.sleeperMesh) this.sleeperMesh.visible = on;
          if (this.railMesh) this.railMesh.visible = on;
          if (this.steamMesh) this.steamMesh.visible = on;
        }
      }
      if (!on) continue;

      const rate =
        pad.config.baseIncomePerSec *
        0.1 *
        facilityLevelMult(pad.level) *
        b.vehicleSpeedMult *
        b.globalIncomeMult *
        this.wallEfficiencyMult *
        this.feverMult;
      v.acc += rate * dt;
      const sp = b.vehicleSpeedMult * this.wallEfficiencyMult;

      const prevVX = v.group.position.x;
      const prevVZ = v.group.position.z;

      if (v.kind === 'canoe') {
        v.clock += dt * 0.32 * sp;
        const halfExtent = this.era.mapHalfExtentTiles ?? 4;
        const R = this.era.id === 'jomon' ? Math.max(12.2, (halfExtent + 2.6) * TILE_SIZE) : 9.6;
        const theta = Math.PI * 0.5 + Math.sin(v.clock) * (Math.PI * 0.34);
        const dTheta = Math.cos(v.clock) * (Math.PI * 0.34);
        const x = Math.cos(theta) * R;
        const z = Math.sin(theta) * R;
        v.group.position.set(x, -0.3 + Math.sin(elapsed * 2.2) * 0.04, z);
        v.group.rotation.y = Math.atan2(-Math.sin(theta) * dTheta, Math.cos(theta) * dTheta);
        v.tickTimer += dt * sp;
        if (v.tickTimer >= 6 && v.acc >= 1) {
          v.tickTimer = 0;
          const n = Math.floor(v.acc);
          v.acc -= n;
          this.launchToTower(x, 0.6, z, n);
        }
      } else if (v.kind === 'kitamaebune') {
        const cycle = 13 / sp;
        v.clock += dt;
        const phase = (v.clock % cycle) / cycle;
        const farX = pad.worldX + 16;
        const farZ = pad.worldZ + 3.2;
        const dockX = pad.worldX + 3.6;
        const dockZ = pad.worldZ + 1.3;
        let u: number;
        let heading: number;
        if (phase < 0.45) {
          u = phase / 0.45;
          heading = -1;
          v.flag = false;
        } else if (phase < 0.58) {
          u = 1;
          heading = -1;
          if (!v.flag) {
            v.flag = true;
            // 入港：小判の雨を降らせる
            const total = Math.max(0, Math.floor(v.acc));
            v.acc -= total;
            const parts = 3;
            for (let k = 0; k < parts; k++) {
              this.launchToTower(dockX, 1.2 + k * 0.3, dockZ, Math.floor(total / parts) + (k === 0 ? total % parts : 0));
            }
          }
        } else {
          u = 1 - (phase - 0.58) / 0.42;
          heading = 1;
        }
        const e = u * u * (3 - 2 * u);
        v.group.position.set(
          THREE.MathUtils.lerp(farX, dockX, e),
          -0.28 + Math.sin(elapsed * 1.8) * 0.05,
          THREE.MathUtils.lerp(farZ, dockZ, e)
        );
        const targetAngle = Math.atan2(heading * (dockX - farX), heading * (dockZ - farZ));
        let diff = targetAngle - v.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        v.angle += diff * Math.min(1, dt * 3);
        v.group.rotation.y = v.angle;
      } else if (v.kind === 'steam_locomotive') {
        const R = this.railR;
        const L = 8 * R;
        const prevS = v.clock;
        v.clock += dt * 4.2 * sp;
        if (Math.floor(v.clock / L) !== Math.floor(prevS / L) && v.acc >= 1) {
          const n = Math.floor(v.acc);
          v.acc -= n;
          this.railPoint(v.clock, this.tmpA, this.tmpDirB);
          this.launchToTower(this.tmpA.x, 1.2, this.tmpA.z, n);
        }
        const dir = this.tmpDirA;
        const ry = this.railPoint(v.clock, this.tmpA, dir);
        v.group.position.set(this.tmpA.x, 0.10, this.tmpA.z);
        v.group.rotation.y = ry;
        // 後続車両
        for (let c = 0; c < v.extra.length; c++) {
          const holder = v.extra[c];
          if (!holder) continue;
          const cp = this.tmpPosB;
          const cry = this.railPoint(v.clock - 1.55 - c * 1.5, cp, this.tmpDirB);
          holder.position.set(cp.x, 0.10, cp.z);
          holder.rotation.y = cry;
        }
        // 蒸気
        this.puffTimer += dt;
        if (this.puffTimer > 0.14) {
          this.puffTimer = 0;
          const k = this.puffCursor;
          this.puffCursor = (this.puffCursor + 1) % PUFF_COUNT;
          this.puffLife[k] = 1;
          this.puffPos[k * 3] = this.tmpA.x + dir.x * 0.65;
          this.puffPos[k * 3 + 1] = 1.35;
          this.puffPos[k * 3 + 2] = this.tmpA.z + dir.y * 0.65;
        }
        if (this.steamMesh) {
          for (let k = 0; k < PUFF_COUNT; k++) {
            const life = this.puffLife[k] ?? 0;
            if (life <= 0) {
              this.steamMesh.setMatrixAt(k, this.hiddenMatrix);
              continue;
            }
            this.puffLife[k] = Math.max(0, life - dt * 0.9);
            this.puffPos[k * 3 + 1] = (this.puffPos[k * 3 + 1] ?? 0) + dt * 0.9;
            this.dummy.position.set(this.puffPos[k * 3] ?? 0, this.puffPos[k * 3 + 1] ?? 0, this.puffPos[k * 3 + 2] ?? 0);
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.scale.setScalar(0.4 + (1 - life) * 1.1);
            this.dummy.updateMatrix();
            this.steamMesh.setMatrixAt(k, this.dummy.matrix);
          }
          this.steamMesh.instanceMatrix.needsUpdate = true;
        }
      } else {
        // 新幹線：高架を高速通過（北縁高架位置を動的参照）
        const vz = this.shinkansenViaductZ;
        const span = this.shinkansenSpan;
        const halfSpan = span * 0.5;
        const cycle = 5.2 / sp;
        const speed = 19 * sp;
        v.clock += dt;
        const t = v.clock % cycle;
        const travel = (span + 4) / speed;
        if (t < 0.05) v.flag = false;
        if (t < travel) {
          const headX = -(halfSpan + 2) + t * speed;
          v.group.visible = true;
          v.group.position.set(headX, 2.95, vz);
          if (!v.flag && headX > 0) {
            v.flag = true;
            if (v.acc >= 1) {
              const n = Math.floor(v.acc);
              v.acc -= n;
              this.launchToTower(headX, 3.0, vz, n);
            }
          }
        } else {
          v.group.position.set(-(halfSpan + 30), 2.95, vz);
        }
      }

      const vdx = v.group.position.x - prevVX;
      const vdz = v.group.position.z - prevVZ;
      const vDist = Math.hypot(vdx, vdz);
      if (vDist > 0.001) {
        v.hybridSprite?.setFacingDirection((vdx - vdz) * Math.SQRT1_2);
      }
      const vSpeed = dt > 1e-5 ? Math.min(vDist / dt, 10.0) : 0;
      v.hybridSprite?.updateActorMotion({
        dt,
        elapsedSec: elapsed,
        speed: Math.min(vSpeed * 0.18, 1.2),
        maxSpeed: 6.0,
      });
    }
  }

  /** 旧時代のアセットを完全破棄 */
  public dispose(): void {
    for (const w of this.workers) {
      w.slashEffect.dispose();
    }
    for (const hs of this.hybridSprites) hs.dispose();
    this.hybridSprites.length = 0;
    for (const g of this.geos) g.dispose();
    this.geos.length = 0;
    this.workerCargoPool.dispose();
    this.workerDustMesh.dispose();
    this.sleeperMesh?.dispose();
    this.railMesh?.dispose();
    this.steamMesh?.dispose();
    this.group.clear();
  }
}
