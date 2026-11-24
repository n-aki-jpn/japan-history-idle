import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { TILE_SIZE } from '../data/eras';
import type { EraConfig, TransportKind, WorkerRole } from '../types/game';
import type { CurrencySystem } from './CurrencySystem';
import type { CropInstance, ExpansionPadRuntime, IslandWorld } from './IslandWorld';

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

interface WorkerAgent {
  id: number;
  group: THREE.Group;
  x: number;
  z: number;
  angle: number;
  state: 0 | 1; // 0=収穫に向かう, 1=納品に向かう
  target: CropInstance | null;
  carry: number;
  carryValue: number;
  phase: number;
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
  value: number;
  phase: number;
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
}

const MAX_WORKERS = 16;
const MAX_DRONES = 8;
const WORKER_CARRY_MAX = 3;
const PUFF_COUNT = 20;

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

  private deliveryRemainder = 0;
  private workerCount = 0;
  private droneCount = 0;
  private readonly workerBaseSpeed: number;
  private wallEfficiencyMult = 1.0;
  private feverMult = 1.0;
  private isWallBlocked: ((x: number, z: number) => boolean) | null = null;

  private readonly workers: WorkerAgent[] = [];
  private readonly drones: DroneAgent[] = [];
  private readonly workerCargoMesh: THREE.InstancedMesh;
  private readonly vehicles: Vehicle[] = [];

  private readonly facilityAcc: Float64Array;
  private readonly facilityTimer: Float64Array;

  // SL 用（線路・蒸気）
  private readonly railR = TILE_SIZE * 3.1;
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
  private readonly tmpDirA = new THREE.Vector2();
  private readonly tmpDirB = new THREE.Vector2();

  constructor(era: EraConfig, palette: ToonMaterialPalette, world: IslandWorld, currency: CurrencySystem) {
    this.era = era;
    this.palette = palette;
    this.world = world;
    this.currency = currency;
    this.facilityAcc = new Float64Array(world.pads.length);
    this.facilityTimer = new Float64Array(world.pads.length);

    // NPC プール（時代の雇用ロールに合わせた見た目と移動速度）
    const groundRole = this.findRole(false);
    this.workerBaseSpeed =
      groundRole === 'hikyaku' ? 5.2 : groundRole === 'engineer' ? 4.2 : 3.1;
    const workerCargoGeo = this.track(new THREE.BoxGeometry(0.3, 0.12, 0.2));
    const workerCargoMat = palette.toon('worker_cargo', era.cargoColor, 0x222222, 0.1);
    this.workerCargoMesh = new THREE.InstancedMesh(workerCargoGeo, workerCargoMat, MAX_WORKERS * WORKER_CARRY_MAX);
    this.workerCargoMesh.frustumCulled = false;
    this.workerCargoMesh.castShadow = true;
    for (let i = 0; i < MAX_WORKERS * WORKER_CARRY_MAX; i++) this.workerCargoMesh.setMatrixAt(i, this.hiddenMatrix);
    this.group.add(this.workerCargoMesh);

    if (groundRole) {
      for (let i = 0; i < MAX_WORKERS; i++) {
        const g = this.buildWorkerMesh(groundRole);
        g.visible = false;
        this.group.add(g);
        this.workers.push({
          id: i, group: g, x: 0, z: 0.4, angle: 0, state: 0, target: null,
          carry: 0, carryValue: 0, phase: i * 0.9,
        });
      }
    }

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

  // -------------------------------------------------------------------------
  // 見た目の生成
  // -------------------------------------------------------------------------
  private buildWorkerMesh(role: WorkerRole): THREE.Group {
    const g = new THREE.Group();
    const pal = this.palette;
    const bodyColor = role === 'villager' ? 0xd8b384 : role === 'hikyaku' ? 0x2e5aa8 : 0x2f3f66;
    const body = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.19, 0.27, 0.5, 10)),
      pal.toon(`npc_body_${role}`, bodyColor)
    );
    body.position.y = 0.4;
    body.castShadow = true;
    const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.25, 12, 10)), pal.toon('npc_skin', 0xffd7b5));
    head.position.y = 0.86;
    head.castShadow = true;
    const hair = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.265, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)),
      pal.toon('npc_hair', 0x2f241f)
    );
    hair.position.y = 0.88;
    g.add(body, head, hair);

    const legGeo = this.track(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 6));
    const legMat = pal.toon('npc_leg', role === 'villager' ? 0xffd7b5 : 0x333a4a);
    const l1 = new THREE.Mesh(legGeo, legMat);
    l1.position.set(-0.1, 0.1, 0);
    const l2 = new THREE.Mesh(legGeo, legMat);
    l2.position.set(0.1, 0.1, 0);
    g.add(l1, l2);

    if (role === 'hikyaku') {
      const band = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.25, 0.03, 6, 14)), pal.toon('npc_band', 0xd9534f));
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.95;
      const pole = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.9, 0.04, 0.04)), pal.toon('npc_pole', 0x7a4f2c));
      pole.position.set(0, 0.7, 0);
      pole.rotation.y = Math.PI / 2;
      g.add(band, pole);
    } else if (role === 'engineer') {
      const cap = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.26, 0.27, 0.1, 10)), pal.toon('npc_cap', 0x1b2336));
      cap.position.y = 1.04;
      const brim = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.34, 0.03, 0.16)), pal.toon('npc_cap', 0x1b2336));
      brim.position.set(0, 0.99, 0.24);
      g.add(cap, brim);
    }
    return g;
  }

  private buildDrone(id: number): DroneAgent {
    const g = new THREE.Group();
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
    g.add(body, arm1, arm2, eye);

    const rotors: THREE.Mesh[] = [];
    const rotorGeo = this.track(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 10));
    const rotorMat = pal.basic('drone_rotor', { color: 0x38e8ff, transparent: true, opacity: 0.55 });
    const r = 0.32;
    for (const [rx, rz] of [[r, r], [-r, r], [r, -r], [-r, -r]] as [number, number][]) {
      const m = new THREE.Mesh(rotorGeo, rotorMat);
      m.position.set(rx, 0.07, rz);
      g.add(m);
      rotors.push(m);
    }
    const cube = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.22, 0.22, 0.22)),
      pal.toon('drone_cube', 0x38e8ff, 0x38e8ff, 0.8)
    );
    cube.position.y = -0.22;
    cube.visible = false;
    g.add(cube);

    return { id: 100 + id, group: g, rotors, cube, x: 0, y: 2.2, z: 0, state: 0, target: null, value: 0, phase: id * 0.8 };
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
      const extra: THREE.Object3D[] = [];

      if (kind === 'canoe') {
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
        g.add(hull, man, head, cargo);
      } else if (kind === 'kitamaebune') {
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
        g.add(hull, bow, mast, sail, flag);
      } else if (kind === 'steam_locomotive') {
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
        g.add(engine);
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
        // 新幹線：高架線路＋3両編成（X+ が進行方向）
        const deck = new THREE.Mesh(this.track(new THREE.BoxGeometry(60, 0.3, 1.8)), pal.toon('via_deck', 0xbfc3c9));
        deck.position.set(0, 2.4, -TILE_SIZE * 3.6);
        deck.castShadow = true;
        deck.receiveShadow = true;
        this.group.add(deck);
        const pillarGeo = this.track(new THREE.CylinderGeometry(0.28, 0.34, 2.9, 8));
        const pillarMat = pal.toon('via_pillar', 0xa9adb3);
        const pillars: THREE.Mesh[] = [];
        for (let px = -27; px <= 27; px += 6.75) {
          const p = new THREE.Mesh(pillarGeo, pillarMat);
          p.position.set(px, 1.0, -TILE_SIZE * 3.6);
          p.castShadow = true;
          this.group.add(p);
          pillars.push(p);
        }
        const railMat = pal.basic('via_rail', { color: 0x38e8ff });
        const railGeo = this.track(new THREE.BoxGeometry(60, 0.05, 0.05));
        for (const rz of [-0.55, 0.55]) {
          const r = new THREE.Mesh(railGeo, railMat);
          r.position.set(0, 2.58, -TILE_SIZE * 3.6 + rz);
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
          g.add(car, stripe);
          if (c === 0) {
            const nose = new THREE.Mesh(noseGeo, pal.toon('sk_white', 0xf4f8ff));
            nose.position.set(1.8, -0.02, 0);
            g.add(nose);
          }
        }
      }

      this.group.add(g);
      this.vehicles.push({
        kind, padIndex: pi, group: g, clock: pi * 1.3, acc: 0, tickTimer: 0, flag: false, angle: 0, extra,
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
      this.dummy.position.set(pos.x, -0.12, pos.z);
      this.dummy.rotation.set(0, ry, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.sleeperMesh.setMatrixAt(i, this.dummy.matrix);
      for (let k = 0; k < 2; k++) {
        const off = k === 0 ? 0.36 : -0.36;
        this.dummy.position.set(pos.x + dir.y * off, -0.04, pos.z - dir.x * off);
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

    this.workerCount = 0;
    this.droneCount = 0;
    for (const pad of this.world.pads) {
      if (!pad.unlocked || pad.config.type !== 'worker_hut') continue;
      const n = (pad.config.initialWorkers ?? 1) + (pad.level - 1);
      if (pad.config.workerRole === 'drone') this.droneCount += n;
      else this.workerCount += n;
    }
    this.workerCount = Math.min(MAX_WORKERS, this.workerCount);
    this.droneCount = Math.min(MAX_DRONES, this.droneCount);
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
        const workerSpeed = this.workerBaseSpeed * (1 + (this.buffs.automationSpeedMult - 1) * 0.6);
        const workerTripsPerSec = workerSpeed / 9.0;
        total += this.workerCount * workerTripsPerSec * WORKER_CARRY_MAX * avgCropVal * deliveryMult;
      }

      if (this.droneCount > 0) {
        const droneSpeed =
          4.4 * (1 + (this.buffs.automationSpeedMult - 1) * 0.6) * this.buffs.vehicleSpeedMult;
        const droneTripsPerSec = droneSpeed / 10.0;
        total += this.droneCount * droneTripsPerSec * 2 * avgCropVal * deliveryMult;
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
    const speed = this.workerBaseSpeed * (1 + (this.buffs.automationSpeedMult - 1) * 0.6);
    let any = false;

    for (let i = 0; i < this.workers.length; i++) {
      const w = this.workers[i];
      if (!w) continue;
      const active = i < this.workerCount;
      if (!active) {
        if (w.group.visible) {
          w.group.visible = false;
          if (w.target) w.target.reservedBy = -1;
          w.target = null;
          w.carry = 0;
          w.carryValue = 0;
        }
        continue;
      }
      any = true;
      if (!w.group.visible) {
        w.group.visible = true;
        w.x = hub.x - 0.8;
        w.z = hub.z + 0.4;
        w.state = 0;
      }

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
            if (w.carry >= WORKER_CARRY_MAX) w.state = 1;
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
          // 関所ゲート前で立ち往生し、複数人がz方向に並んで渋滞する
          jammed = true;
          const queueRow = Math.floor(w.id / 4);
          const queueCol = (w.id % 4) - 1.5;
          const waitX = 0.46 - queueRow * 0.34;
          const waitZ = 0.22 + queueCol * 0.34;
          this.moveToward(w, waitX, waitZ, speed * 0.85, dt);
          // ゲート・納品所側を向いて足踏み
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

      w.phase += dt * (jammed ? 18 : moving ? 10 : 2);
      const bob = jammed
        ? Math.abs(Math.sin(w.phase)) * 0.11
        : moving
          ? Math.abs(Math.sin(w.phase)) * 0.07
          : 0;
      w.group.position.set(w.x, bob, w.z);
      w.group.rotation.y = w.angle;

      // 背中の荷物
      for (let k = 0; k < WORKER_CARRY_MAX; k++) {
        const idx = i * WORKER_CARRY_MAX + k;
        if (k < w.carry) {
          this.dummy.position.set(
            w.x - Math.sin(w.angle) * 0.24,
            0.55 + k * 0.13 + bob,
            w.z - Math.cos(w.angle) * 0.24
          );
          this.dummy.rotation.set(0, w.angle, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          this.workerCargoMesh.setMatrixAt(idx, this.dummy.matrix);
        } else {
          this.workerCargoMesh.setMatrixAt(idx, this.hiddenMatrix);
        }
      }
    }
    if (any || this.workerCargoMesh.visible) {
      this.workerCargoMesh.instanceMatrix.needsUpdate = true;
    }
    void elapsed;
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
    }
    return Math.hypot(tx - w.x, tz - w.z);
  }

  private updateDrones(dt: number, elapsed: number): void {
    const hub = this.world.granaryTargetPos;
    const speed = 4.4 * (1 + (this.buffs.automationSpeedMult - 1) * 0.6) * this.buffs.vehicleSpeedMult;
    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      if (!d) continue;
      const active = i < this.droneCount;
      if (!active) {
        if (d.group.visible) {
          d.group.visible = false;
          if (d.target) d.target.reservedBy = -1;
          d.target = null;
          d.state = 0;
        }
        continue;
      }
      if (!d.group.visible) {
        d.group.visible = true;
        d.x = hub.x;
        d.z = hub.z;
        d.y = 2.2;
        d.state = 0;
      }

      let targetX = hub.x;
      let targetZ = hub.z;
      let targetY = 2.2;
      if (d.state === 0) {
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
            d.value = d.target.currencyValue * 2; // ドローンは高価値でまとめ運び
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
      if (dist > 1e-4) {
        const step = Math.min(dist, speed * dt);
        d.x += (dx / dist) * step;
        d.z += (dz / dist) * step;
        d.group.rotation.y = Math.atan2(dx, dz);
      }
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

      if (v.kind === 'canoe') {
        v.clock += dt * 0.28 * sp;
        const R = 9.6;
        const x = Math.cos(v.clock) * R;
        const z = Math.sin(v.clock) * R;
        v.group.position.set(x, -0.3 + Math.sin(elapsed * 2.2) * 0.04, z);
        v.group.rotation.y = Math.atan2(-Math.sin(v.clock), Math.cos(v.clock));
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
        v.group.position.set(this.tmpA.x, -0.04, this.tmpA.z);
        v.group.rotation.y = ry;
        // 後続車両
        for (let c = 0; c < v.extra.length; c++) {
          const holder = v.extra[c];
          if (!holder) continue;
          const cp = this.tmpPosB;
          const cry = this.railPoint(v.clock - 1.55 - c * 1.5, cp, this.tmpDirB);
          holder.position.set(cp.x, -0.04, cp.z);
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
        // 新幹線：高架を高速通過
        const cycle = 5.2 / sp;
        const speed = 17 * sp;
        v.clock += dt;
        const t = v.clock % cycle;
        const travel = 62 / speed;
        if (t < 0.05) v.flag = false;
        if (t < travel) {
          const headX = -31 + t * speed;
          v.group.visible = true;
          v.group.position.set(headX, 2.95, -TILE_SIZE * 3.6);
          if (!v.flag && headX > 0) {
            v.flag = true;
            if (v.acc >= 1) {
              const n = Math.floor(v.acc);
              v.acc -= n;
              this.launchToTower(headX, 3.0, -TILE_SIZE * 3.6, n);
            }
          }
        } else {
          v.group.position.set(-60, 2.95, -TILE_SIZE * 3.6);
        }
      }
    }
  }

  /** 旧時代のアセットを完全破棄 */
  public dispose(): void {
    for (const g of this.geos) g.dispose();
    this.geos.length = 0;
    this.workerCargoMesh.dispose();
    this.sleeperMesh?.dispose();
    this.railMesh?.dispose();
    this.steamMesh?.dispose();
    this.group.clear();
  }
}
