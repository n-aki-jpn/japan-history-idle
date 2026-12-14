import * as THREE from 'three';
import type { AssetManager, HybridSpriteHandle } from '../core/AssetManager';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import type { EraConfig, EraId } from '../types/game';
import { MultiItemInstancedPool } from './ItemStackRenderer';
import { ProcessorStation } from './ProcessorStation';

export interface BoarUnit {
  id: number;
  x: number;
  z: number;
  angle: number;
  alive: boolean;
  respawnTimer: number;
  reservedBy: number;
  group: THREE.Group;
  legs: THREE.Mesh[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  targetX: number;
  targetZ: number;
  speed: number;
  trotPhase: number;
  extraPlotId: string | null;
  unlocked: boolean;
  popScale: number;
  hp: number;
  maxHp: number;
  flashTimer: number;
  knockVx: number;
  knockVz: number;
  hopTimer: number;
  bodyMeshes: THREE.Mesh[];
  origMats: THREE.Material[];
  hpBarGroup: THREE.Group;
  hpFillMesh: THREE.Mesh;
  hybridSprite: HybridSpriteHandle | null;
  dustTimer: number;
}

export interface ForestTreeUnit {
  id: number;
  x: number;
  z: number;
  growth: number;
  reservedBy: number;
  stumpGroup: THREE.Group;
  canopyGroup: THREE.Group;
  extraPlotId: string | null;
  unlocked: boolean;
  baseScale: number;
  swayPhase: number;
  hp: number;
  maxHp: number;
  hitShakeTimer: number;
  hitTiltX: number;
  hitTiltZ: number;
  fallingTimer: number;
  fallDuration: number;
  fallDirX: number;
  fallDirZ: number;
  regrowDelayTimer: number;
  popScaleTimer: number;
  hpBarGroup: THREE.Group;
  hpFillMesh: THREE.Mesh;
  hybridSprite: HybridSpriteHandle | null;
}

interface WildParticle {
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
  rotSpeedX: number;
  rotSpeedY: number;
}

export type PlayerActionTarget =
  | { kind: 'spear_hunt'; boar: BoarUnit; x: number; z: number }
  | { kind: 'axe_chop'; tree: ForestTreeUnit; x: number; z: number };

interface CustomerSlotRuntime {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  x: number;
  z: number;
  angle: number;
  orderRemaining: number;
  tunicIndex: number;
  phase: number;
  hybridSprite: HybridSpriteHandle | null;
}

interface DepartingCustomer {
  active: boolean;
  group: THREE.Group;
  bodyPivot: THREE.Group;
  x: number;
  z: number;
  elapsed: number;
  duration: number;
  hybridSprite: HybridSpriteHandle | null;
}

const QUEUE_COORDS: readonly [number, number][] = [
  [1.15, -0.15],
  [1.85, -0.65],
  [2.55, -1.15],
  [3.25, -1.65],
];

const TRADING_STALL_POS_X = 0.0;
const TRADING_STALL_POS_Z = 0.0;
const BOAR_MAX_HP = 3;
const TREE_MAX_HP = 3;
const TREE_FALL_DURATION = 0.42;
const WOOD_CHIP_COUNT = 48;
const HIT_SPARK_COUNT = 36;
const SMOKE_PUFF_COUNT = 36;
const BOAR_DUST_COUNT = 16;

const CUSTOMER_TUNIC_COLORS: readonly number[] = [0xd97b4a, 0x5b8c5a, 0x4f7cac, 0xb56576, 0xc9933b];

/**
 * 縄文・弥生時代専用の「2ライン稼働（狩猟・焚き火調理＆交換所販売 ＋ 伐採・製材・木材拠点建築）」システム。
 * - `era.id === 'jomon'` 以外の時代では安全な空のシステムとして振る舞う。
 * - 動物のイノシシ群・伐採木・焚き火＆製材加工機・交換所カウンター＆客列を一括管理する。
 */
export class JomonWildernessSystem {
  public readonly group = new THREE.Group();
  public readonly campfireStation: ProcessorStation | null = null;
  public readonly sawmillStation: ProcessorStation | null = null;
  public readonly vendorSpotPos = new THREE.Vector3(-1.45, 0.04, 0.25);
  public readonly frontCustomerPos = new THREE.Vector3(1.15, 0.65, -0.15);

  private readonly isJomon: boolean;
  private readonly eraId: EraId;
  private readonly palette: ToonMaterialPalette;
  private readonly assetManager?: AssetManager;
  private readonly hybridSprites: HybridSpriteHandle[] = [];
  private readonly itemPool: MultiItemInstancedPool | null = null;

  private regrowMult = 1;
  private processSpeedMult = 1;
  private playerHuntCooldown = 0;
  private playerChopCooldown = 0;

  private readonly boars: BoarUnit[] = [];
  private readonly trees: ForestTreeUnit[] = [];

  // 共有フラッシュマテリアル（被弾時白フラッシュ用）
  private readonly boarFlashMat: THREE.MeshBasicMaterial | null = null;

  // 木くず・ヒット火花・イノシシ煙・足元土煙の InstancedMesh パーティクルプール（ゼロ割り当て）
  private woodChipPool: THREE.InstancedMesh | null = null;
  private hitSparkPool: THREE.InstancedMesh | null = null;
  private smokePuffPool: THREE.InstancedMesh | null = null;
  private boarDustPool: THREE.InstancedMesh | null = null;
  private readonly woodChips: WildParticle[] = [];
  private readonly hitSparks: WildParticle[] = [];
  private readonly smokePuffs: WildParticle[] = [];
  private readonly boarDust: WildParticle[] = [];

  // 交換所・行列NPC
  private stallSprite: HybridSpriteHandle | null = null;
  private vendorRingMesh: THREE.Mesh | null = null;
  private readonly customerQueue: CustomerSlotRuntime[] = [];
  private departingCustomer: DepartingCustomer | null = null;
  private bubbleSprite: THREE.Sprite | null = null;
  private bubbleCanvas: HTMLCanvasElement | null = null;
  private bubbleTexture: THREE.CanvasTexture | null = null;
  private lastBubbleOrder = -1;
  private nextOrderSeed = 0;
  private servedCount = 0;

  private rngState = 2463534242;

  // --- 自前リソース管理（dispose 用） ---
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly instancedMeshes: THREE.InstancedMesh[] = [];

  // --- 毎フレーム使い回すスクラッチ領域（GCスパイク防止） ---
  private readonly scratchObj = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly scratchBoarTargetOut: {
    kind: 'spear_hunt';
    boar: BoarUnit;
    x: number;
    z: number;
  } = { kind: 'spear_hunt', boar: null as unknown as BoarUnit, x: 0, z: 0 };
  private readonly scratchTreeTargetOut: {
    kind: 'axe_chop';
    tree: ForestTreeUnit;
    x: number;
    z: number;
  } = { kind: 'axe_chop', tree: null as unknown as ForestTreeUnit, x: 0, z: 0 };

  constructor(era: EraConfig, palette: ToonMaterialPalette, assetManager?: AssetManager) {
    this.isJomon = era.id === 'jomon';
    this.eraId = era.id;
    this.palette = palette;
    this.assetManager = assetManager;
    if (!this.isJomon) {
      return;
    }

    this.boarFlashMat = this.basic('boar_flash', { color: 0xffffff });
    this.itemPool = new MultiItemInstancedPool(palette, 64, era.cargoColor, true);
    this.group.add(this.itemPool.group);

    this.campfireStation = new ProcessorStation(
      {
        id: 'jomon_campfire',
        name: '焚き火調理場',
        inputItem: 'raw_meat',
        outputItem: 'cooked_meat',
        processDuration: 1.0,
        maxInputStack: 14,
        maxOutputStack: 16,
        inputZonePos: new THREE.Vector3(-7.2, 0.04, -2.6),
        stationPos: new THREE.Vector3(-7.8, 0, 0.0),
        outputZonePos: new THREE.Vector3(-6.5, 0.04, 2.1),
        inputLabel: '📥 🥩 投入',
        outputLabel: '📤 🍖 受取',
        visualKind: 'campfire',
      },
      palette,
      era.id,
      assetManager
    );
    this.group.add(this.campfireStation.group);

    this.sawmillStation = new ProcessorStation(
      {
        id: 'jomon_sawmill',
        name: '製材・資材場',
        inputItem: 'log',
        outputItem: 'lumber',
        processDuration: 0.95,
        maxInputStack: 14,
        maxOutputStack: 24,
        inputZonePos: new THREE.Vector3(10.4, 0.04, -2.5),
        stationPos: new THREE.Vector3(10.4, 0, 0.2),
        outputZonePos: new THREE.Vector3(10.4, 0.04, 3.1),
        inputLabel: '📥 🪵 投入',
        outputLabel: '📤 🧱 木材ストック',
        visualKind: 'sawmill',
        outputCols: 3,
        outputRows: 2,
      },
      palette,
      era.id,
      assetManager
    );
    this.group.add(this.sawmillStation.group);

    this.buildWildParticlePools();
    this.buildBoars();
    this.buildTrees();
    this.buildTradingPostAndQueue();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private toon(key: string, color: number, emissive?: number, emissiveIntensity = 0): THREE.MeshToonMaterial {
    return this.palette.toon(`jomon_wild_${key}`, color, emissive, emissiveIntensity);
  }

  private basic(key: string, params: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
    return this.palette.basic(`jomon_wild_${key}`, params);
  }

  private nextRand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 4294967296;
  }

  private randRange(min: number, max: number): number {
    return min + (max - min) * this.nextRand();
  }

  private createPillLabel(text: string, borderColor: string, width = 300): THREE.Sprite {
    const cw = Math.round(width * 1.35);
    const ch = 104;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    this.ownedMaterials.push(mat);

    const c = canvas.getContext('2d');
    if (c) {
      c.clearRect(0, 0, cw, ch);
      c.fillStyle = 'rgba(14, 22, 34, 0.94)';
      c.strokeStyle = borderColor;
      c.lineWidth = 6;
      c.beginPath();
      c.roundRect(10, 10, cw - 20, ch - 20, 38);
      c.fill();
      c.stroke();

      let size = 38;
      c.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      const measured = c.measureText(text).width;
      if (measured > cw - 56) {
        size = Math.max(18, Math.floor((size * (cw - 56)) / measured));
        c.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      }
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      c.miterLimit = 2;
      c.shadowColor = 'rgba(0, 0, 0, 0.65)';
      c.shadowBlur = 6;
      c.shadowOffsetX = 0;
      c.shadowOffsetY = 3;
      c.strokeStyle = '#071018';
      c.lineWidth = 8;
      c.strokeText(text, cw / 2, ch / 2 + 1);
      c.shadowColor = 'transparent';
      c.fillStyle = '#ffffff';
      c.fillText(text, cw / 2, ch / 2 + 1);
      tex.needsUpdate = true;
    }

    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 13;
    // フィールドの文字情報を削減し、施設・ゾーンの常時日本語ラベルを非表示にする
    sprite.visible = false;
    return sprite;
  }

  // -------------------------------------------------------------------------
  // 採集アクション演出パーティクルプール（木くず・火花・煙玉）
  // -------------------------------------------------------------------------
  private initParticlePool(
    count: number,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    list: WildParticle[]
  ): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(geo, mat, count);
    im.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      list.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.4,
        scale: 1,
        rotSpeedX: 0,
        rotSpeedY: 0,
      });
      im.setMatrixAt(i, this.hiddenMatrix);
    }
    im.instanceMatrix.needsUpdate = true;
    this.group.add(im);
    this.instancedMeshes.push(im);
    return im;
  }

  private buildWildParticlePools(): void {
    const chipGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.055, 0.08));
    const chipMat = this.basic('pt_wood_chip', { color: 0xd9a862 });
    this.woodChipPool = this.initParticlePool(WOOD_CHIP_COUNT, chipGeo, chipMat, this.woodChips);

    const sparkGeo = this.trackGeo(new THREE.OctahedronGeometry(0.085, 0));
    const sparkMat = this.basic('pt_hit_spark', { color: 0xfff380 });
    this.hitSparkPool = this.initParticlePool(HIT_SPARK_COUNT, sparkGeo, sparkMat, this.hitSparks);

    const smokeGeo = this.trackGeo(new THREE.SphereGeometry(0.18, 8, 6));
    const smokeMat = this.basic('pt_smoke_puff', { color: 0xfafcff });
    this.smokePuffPool = this.initParticlePool(SMOKE_PUFF_COUNT, smokeGeo, smokeMat, this.smokePuffs);

    const dustGeo = this.trackGeo(new THREE.SphereGeometry(0.1, 7, 5));
    const dustMat = this.basic('pt_boar_dust', {
      color: 0xf7fafc,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.boarDustPool = this.initParticlePool(BOAR_DUST_COUNT, dustGeo, dustMat, this.boarDust);
    this.boarDustPool.renderOrder = 4;
  }

  /** 移動中のイノシシ足元に小さな白い土煙パフを1粒発生させる（ゼロ割り当て） */
  private spawnBoarDust(x: number, z: number, angle: number): void {
    for (let i = 0; i < this.boarDust.length; i++) {
      const p = this.boarDust[i];
      if (!p || p.active) continue;
      p.active = true;
      p.x = x - Math.sin(angle) * 0.24 + this.randRange(-0.08, 0.08);
      p.y = 0.08;
      p.z = z - Math.cos(angle) * 0.24 + this.randRange(-0.08, 0.08);
      p.vx = -Math.sin(angle) * 0.28 + this.randRange(-0.14, 0.14);
      p.vy = this.randRange(0.32, 0.58);
      p.vz = -Math.cos(angle) * 0.28 + this.randRange(-0.14, 0.14);
      p.age = 0;
      p.maxAge = this.randRange(0.3, 0.44);
      p.scale = this.randRange(0.55, 0.85);
      p.rotSpeedX = 0;
      p.rotSpeedY = 0;
      return;
    }
  }

  private spawnWoodChips(x: number, y: number, z: number, count: number): void {
    let spawned = 0;
    for (let i = 0; i < this.woodChips.length && spawned < count; i++) {
      const p = this.woodChips[i];
      if (!p || p.active) continue;
      const angle = this.randRange(0, Math.PI * 2);
      const speed = this.randRange(1.4, 3.1);
      p.active = true;
      p.x = x + this.randRange(-0.14, 0.14);
      p.y = y + this.randRange(0, 0.2);
      p.z = z + this.randRange(-0.14, 0.14);
      p.vx = Math.cos(angle) * speed;
      p.vy = this.randRange(2.0, 3.6);
      p.vz = Math.sin(angle) * speed;
      p.age = 0;
      p.maxAge = this.randRange(0.36, 0.54);
      p.scale = this.randRange(0.85, 1.35);
      p.rotSpeedX = this.randRange(6, 12);
      p.rotSpeedY = this.randRange(6, 12);
      spawned += 1;
    }
  }

  private spawnHitSparks(x: number, y: number, z: number, count: number): void {
    let spawned = 0;
    for (let i = 0; i < this.hitSparks.length && spawned < count; i++) {
      const p = this.hitSparks[i];
      if (!p || p.active) continue;
      const angle = this.randRange(0, Math.PI * 2);
      const speed = this.randRange(2.2, 4.0);
      p.active = true;
      p.x = x;
      p.y = y + this.randRange(-0.06, 0.12);
      p.z = z;
      p.vx = Math.cos(angle) * speed;
      p.vy = this.randRange(1.2, 2.5);
      p.vz = Math.sin(angle) * speed;
      p.age = 0;
      p.maxAge = this.randRange(0.24, 0.36);
      p.scale = this.randRange(0.9, 1.35);
      p.rotSpeedX = this.randRange(8, 16);
      p.rotSpeedY = this.randRange(8, 16);
      spawned += 1;
    }
  }

  private spawnSmokePuffs(x: number, y: number, z: number, count: number): void {
    let spawned = 0;
    for (let i = 0; i < this.smokePuffs.length && spawned < count; i++) {
      const p = this.smokePuffs[i];
      if (!p || p.active) continue;
      const angle = this.randRange(0, Math.PI * 2);
      const radial = this.randRange(0.3, 1.15);
      p.active = true;
      p.x = x + Math.cos(angle) * 0.18;
      p.y = y + this.randRange(0, 0.18);
      p.z = z + Math.sin(angle) * 0.18;
      p.vx = Math.cos(angle) * radial;
      p.vy = this.randRange(1.05, 1.95);
      p.vz = Math.sin(angle) * radial;
      p.age = 0;
      p.maxAge = this.randRange(0.48, 0.72);
      p.scale = this.randRange(0.85, 1.35);
      p.rotSpeedX = 0;
      p.rotSpeedY = 0;
      spawned += 1;
    }
  }

  /** イノシシ・伐採木共通の 3D 浮かぶ HP バーを生成 */
  private createHpBar(
    width: number,
    fillColorKey: string,
    fillColor: number
  ): { hpBarGroup: THREE.Group; hpFillMesh: THREE.Mesh } {
    const hpBarGroup = new THREE.Group();
    hpBarGroup.rotation.order = 'YXZ';
    hpBarGroup.rotation.y = Math.PI / 4;
    hpBarGroup.rotation.x = -0.34;
    hpBarGroup.visible = false;

    const bgMat = this.basic('hp_bg', { color: 0x162028 });
    const bgMesh = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(width, 0.11, 0.04)), bgMat);
    hpBarGroup.add(bgMesh);

    const innerW = width - 0.08;
    const fillGeo = this.trackGeo(new THREE.BoxGeometry(innerW, 0.068, 0.052));
    fillGeo.translate(innerW * 0.5, 0, 0);
    const fillMat = this.basic(fillColorKey, { color: fillColor });
    const hpFillMesh = new THREE.Mesh(fillGeo, fillMat);
    hpFillMesh.position.set(-innerW * 0.5, 0, 0.008);
    hpFillMesh.scale.x = 1;
    hpBarGroup.add(hpFillMesh);

    return { hpBarGroup, hpFillMesh };
  }

  // -------------------------------------------------------------------------
  // イノシシ群（初期6頭 + 奥山解放で+3頭）
  // -------------------------------------------------------------------------
  private buildBoars(): void {
    const bodyGeo = this.trackGeo(new THREE.SphereGeometry(0.24, 12, 10));
    const ridgeGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.1, 0.36));
    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.16, 10, 8));
    const snoutGeo = this.trackGeo(new THREE.CylinderGeometry(0.065, 0.085, 0.11, 8));
    snoutGeo.rotateX(Math.PI / 2);
    const tuskGeo = this.trackGeo(new THREE.ConeGeometry(0.024, 0.1, 6));
    const earGeo = this.trackGeo(new THREE.ConeGeometry(0.055, 0.1, 4));
    const eyeGeo = this.trackGeo(new THREE.SphereGeometry(0.022, 6, 6));
    const legGeo = this.trackGeo(new THREE.CylinderGeometry(0.04, 0.032, 0.16, 6));
    legGeo.translate(0, -0.08, 0);
    const tailGeo = this.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 5));
    const shadowGeo = this.trackGeo(new THREE.CircleGeometry(0.32, 16));
    shadowGeo.rotateX(-Math.PI / 2);

    const bodyMat = this.toon('boar_body', 0x7b4e2d);
    const ridgeMat = this.toon('boar_ridge', 0x4b2d18);
    const snoutMat = this.toon('boar_snout', 0x3b2318);
    const noseMat = this.toon('boar_nose', 0xc97b63);
    const tuskMat = this.toon('boar_tusk', 0xf8f3e6);
    const eyeMat = this.basic('boar_eye', { color: 0x161210 });
    const shadowMat = this.basic('boar_shadow', {
      color: 0x0b2218,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });

    const spawnBoar = (
      id: number,
      x: number,
      z: number,
      minX: number,
      maxX: number,
      minZ: number,
      maxZ: number,
      extraPlotId: string | null
    ): void => {
      const g = new THREE.Group();
      const fallbackGroup = new THREE.Group();
      g.add(fallbackGroup);
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.position.y = 0.02;
      fallbackGroup.add(shadow);

      const bodyMeshes: THREE.Mesh[] = [];
      const origMats: THREE.Material[] = [];
      const addPart = (mesh: THREE.Mesh): THREE.Mesh => {
        fallbackGroup.add(mesh);
        bodyMeshes.push(mesh);
        origMats.push(mesh.material as THREE.Material);
        return mesh;
      };

      const body = addPart(new THREE.Mesh(bodyGeo, bodyMat));
      body.scale.set(0.92, 0.85, 1.32);
      body.position.set(0, 0.24, 0);
      body.castShadow = true;

      const ridge = addPart(new THREE.Mesh(ridgeGeo, ridgeMat));
      ridge.position.set(0, 0.42, -0.02);
      ridge.castShadow = true;

      const head = addPart(new THREE.Mesh(headGeo, bodyMat));
      head.position.set(0, 0.27, 0.26);
      head.castShadow = true;

      const snout = addPart(new THREE.Mesh(snoutGeo, snoutMat));
      snout.position.set(0, 0.23, 0.4);

      const nose = addPart(new THREE.Mesh(eyeGeo, noseMat));
      nose.scale.set(1.8, 1.3, 0.8);
      nose.position.set(0, 0.23, 0.46);

      // 白い牙（2本）
      for (const side of [-1, 1]) {
        const tusk = addPart(new THREE.Mesh(tuskGeo, tuskMat));
        tusk.position.set(side * 0.075, 0.25, 0.41);
        tusk.rotation.set(0.45, 0, -side * 0.4);

        const ear = addPart(new THREE.Mesh(earGeo, ridgeMat));
        ear.position.set(side * 0.11, 0.42, 0.21);
        ear.rotation.set(0.2, 0, -side * 0.45);

        const eye = addPart(new THREE.Mesh(eyeGeo, eyeMat));
        eye.position.set(side * 0.095, 0.31, 0.36);
      }

      const tail = addPart(new THREE.Mesh(tailGeo, ridgeMat));
      tail.position.set(0, 0.3, -0.32);
      tail.rotation.x = -0.85;

      const legs: THREE.Mesh[] = [];
      const legOffsets: [number, number][] = [
        [-0.12, 0.16],
        [0.12, 0.16],
        [-0.12, -0.16],
        [0.12, -0.16],
      ];
      for (const [lx, lz] of legOffsets) {
        const leg = addPart(new THREE.Mesh(legGeo, snoutMat));
        leg.position.set(lx, 0.16, lz);
        leg.castShadow = true;
        legs.push(leg);
      }

      const hybridSprite =
        this.assetManager?.attachHybridSprite({
          parent: g,
          fallbackObj: fallbackGroup,
          era: this.eraId,
          id: 'boar',
          width: 1.18,
          height: 1.0,
          shadowRadius: 0.34,
          category: 'animal',
        }) ?? null;
      if (hybridSprite) this.hybridSprites.push(hybridSprite);

      const { hpBarGroup, hpFillMesh } = this.createHpBar(0.74, 'hp_fill_boar', 0xff6b4a);
      hpBarGroup.position.set(0, 0.92, 0);
      g.add(hpBarGroup);

      const unlocked = extraPlotId === null;
      g.position.set(x, 0, z);
      g.visible = unlocked;
      hybridSprite?.setVisible(unlocked);
      this.group.add(g);

      this.boars.push({
        id,
        x,
        z,
        angle: this.randRange(0, Math.PI * 2),
        alive: true,
        respawnTimer: 0,
        reservedBy: -1,
        group: g,
        legs,
        minX,
        maxX,
        minZ,
        maxZ,
        targetX: this.randRange(minX, maxX),
        targetZ: this.randRange(minZ, maxZ),
        speed: 0.78 + (id % 3) * 0.12,
        trotPhase: id * 1.4,
        extraPlotId,
        unlocked,
        popScale: 1,
        hp: BOAR_MAX_HP,
        maxHp: BOAR_MAX_HP,
        flashTimer: 0,
        knockVx: 0,
        knockVz: 0,
        hopTimer: 0,
        bodyMeshes,
        origMats,
        hpBarGroup,
        hpFillMesh,
        hybridSprite,
        dustTimer: (id % 4) * 0.06,
      });
    };

    // 初期11頭: 広大な13×13狩猟草原 [-15.4, -9.8]×[-15.4, -3.5], 西端草原 [-15.4, -10.4]×[-2.8, 3.2]（焚き火(-7.2,-2.6)..(-6.5,2.1)完全回避）, 北草原 [-8.2, -2.2]×[-15.4, -8.2]
    const starterBoars: readonly { x: number; z: number; bounds: [number, number, number, number] }[] = [
      { x: -14.6, z: -14.2, bounds: [-15.4, -9.8, -15.4, -3.5] },
      { x: -12.0, z: -14.5, bounds: [-15.4, -9.8, -15.4, -3.5] },
      { x: -10.3, z: -11.4, bounds: [-15.4, -9.8, -15.4, -3.5] },
      { x: -14.4, z: -9.8, bounds: [-15.4, -9.8, -15.4, -3.5] },
      { x: -11.8, z: -7.8, bounds: [-15.4, -9.8, -15.4, -3.5] },
      { x: -14.0, z: -4.8, bounds: [-15.4, -9.8, -15.4, -3.5] },
      { x: -10.5, z: -4.4, bounds: [-15.4, -9.8, -15.4, -3.5] },
      { x: -14.4, z: -1.2, bounds: [-15.4, -10.4, -2.8, 3.2] },
      { x: -11.6, z: 2.0, bounds: [-15.4, -10.4, -2.8, 3.2] },
      { x: -7.2, z: -13.8, bounds: [-8.2, -2.2, -15.4, -8.2] },
      { x: -3.6, z: -10.4, bounds: [-8.2, -2.2, -15.4, -8.2] },
    ];
    for (let i = 0; i < starterBoars.length; i++) {
      const b = starterBoars[i];
      if (!b) continue;
      spawnBoar(i, b.x, b.z, b.bounds[0], b.bounds[1], b.bounds[2], b.bounds[3], null);
    }

    // 追加4頭: jomon_plot_extra_hunting (-7, -4) = (-18.2, -10.4) 解禁時 wx ∈ [-19.1, -17.3], wz ∈ [-11.3, -9.5]
    const extraPos: readonly [number, number][] = [
      [-18.8, -11.0],
      [-17.6, -10.9],
      [-18.7, -9.8],
      [-17.6, -9.7],
    ];
    for (let i = 0; i < extraPos.length; i++) {
      const pos = extraPos[i];
      if (!pos) continue;
      spawnBoar(11 + i, pos[0], pos[1], -19.1, -17.3, -11.3, -9.5, 'jomon_plot_extra_hunting');
    }
  }

  // -------------------------------------------------------------------------
  // 伐採できる森の木（初期16本 + 巨木杉林解禁で+4本）
  // -------------------------------------------------------------------------
  private buildTrees(): void {
    const stumpGeo = this.trackGeo(new THREE.CylinderGeometry(0.12, 0.17, 0.32, 8));
    const cutTopGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 8));
    const upperTrunkGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 0.42, 8));
    const cone1Geo = this.trackGeo(new THREE.ConeGeometry(0.42, 0.62, 7));
    const cone2Geo = this.trackGeo(new THREE.ConeGeometry(0.33, 0.52, 7));
    const cone3Geo = this.trackGeo(new THREE.ConeGeometry(0.22, 0.42, 7));

    const trunkMat = this.toon('tree_trunk', 0x6e4726);
    const cutTopMat = this.toon('tree_cut_top', 0xd9b578);
    const leafMat1 = this.toon('tree_leaf_1', 0x3b8a3f);
    const leafMat2 = this.toon('tree_leaf_2', 0x4da64c);
    const giantLeafMat = this.toon('tree_leaf_giant', 0x2e6f35);

    const spawnTree = (
      id: number,
      x: number,
      z: number,
      baseScale: number,
      extraPlotId: string | null,
      maxHp: number
    ): void => {
      const unlocked = extraPlotId === null;

      const stumpGroup = new THREE.Group();
      stumpGroup.position.set(x, 0, z);
      stumpGroup.scale.setScalar(baseScale);
      stumpGroup.visible = unlocked;

      const stump = new THREE.Mesh(stumpGeo, trunkMat);
      stump.position.y = 0.16;
      stump.castShadow = true;
      stump.receiveShadow = true;
      stumpGroup.add(stump);

      const cutCap = new THREE.Mesh(cutTopGeo, cutTopMat);
      cutCap.position.y = 0.32;
      stumpGroup.add(cutCap);

      const canopyGroup = new THREE.Group();
      canopyGroup.position.set(x, 0.3 * baseScale, z);
      canopyGroup.scale.setScalar(baseScale);
      canopyGroup.visible = unlocked;

      const canopyFallback = new THREE.Group();
      canopyGroup.add(canopyFallback);

      const upperTrunk = new THREE.Mesh(upperTrunkGeo, trunkMat);
      upperTrunk.position.y = 0.2;
      upperTrunk.castShadow = true;
      canopyFallback.add(upperTrunk);

      const lm = extraPlotId ? giantLeafMat : leafMat1;
      const c1 = new THREE.Mesh(cone1Geo, lm);
      c1.position.y = 0.52;
      c1.castShadow = true;
      const c2 = new THREE.Mesh(cone2Geo, leafMat2);
      c2.position.y = 0.82;
      c2.castShadow = true;
      const c3 = new THREE.Mesh(cone3Geo, lm);
      c3.position.y = 1.08;
      c3.castShadow = true;
      canopyFallback.add(c1, c2, c3);

      // 2D木スプライトは地面 (x, 0, z) の独立アンカーへ直接接続し、伐採時の非表示・再成長・風揺れを綺麗に制御
      const treeSpriteAnchor = new THREE.Group();
      treeSpriteAnchor.position.set(x, 0, z);
      this.group.add(treeSpriteAnchor);

      const treeSprite =
        this.assetManager?.attachHybridSprite({
          parent: treeSpriteAnchor,
          fallbackObj: canopyGroup,
          era: this.eraId,
          id: extraPlotId ? 'giant_tree' : 'tree',
          width: extraPlotId ? 3.35 : 2.75,
          height: extraPlotId ? 3.5 : 2.88,
          shadowRadius: extraPlotId ? 0.92 : 0.78,
          category: 'tree',
        }) ?? null;
      if (treeSprite) {
        treeSprite.setVisible(unlocked);
        treeSprite.setScaleMultiplier(baseScale);
        this.hybridSprites.push(treeSprite);
      }

      const { hpBarGroup, hpFillMesh } = this.createHpBar(0.84, 'hp_fill_tree', 0x69f08c);
      hpBarGroup.position.set(x, 1.85, z);

      this.group.add(stumpGroup, canopyGroup, hpBarGroup);

      this.trees.push({
        id,
        x,
        z,
        growth: 1,
        reservedBy: -1,
        stumpGroup,
        canopyGroup,
        extraPlotId,
        unlocked,
        baseScale,
        swayPhase: id * 1.15,
        hp: maxHp,
        maxHp,
        hitShakeTimer: 0,
        hitTiltX: 0,
        hitTiltZ: 0,
        fallingTimer: 0,
        fallDuration: TREE_FALL_DURATION,
        fallDirX: 1,
        fallDirZ: 0,
        regrowDelayTimer: 0,
        popScaleTimer: 0,
        hpBarGroup,
        hpFillMesh,
        hybridSprite: treeSprite,
      });
    };

    // 初期16本: 広大な13×13伐採の森 x ∈ [4.2, 15.2], z ∈ [-15.2, -4.6] に間隔 >= 2.3m で配置（製材投入(10.4, -2.5)完全回避）
    const starterTrees: readonly [number, number, number][] = [
      [4.4, -14.9, 0.98],
      [8.0, -14.6, 1.04],
      [11.6, -15.0, 1.0],
      [15.0, -14.5, 1.05],
      [4.8, -11.7, 1.02],
      [8.4, -11.3, 0.97],
      [11.9, -11.8, 1.03],
      [15.1, -11.2, 0.99],
      [5.0, -8.3, 0.96],
      [8.2, -8.0, 1.02],
      [11.5, -8.4, 1.04],
      [14.9, -7.9, 0.98],
      [5.3, -5.0, 1.0],
      [8.5, -4.7, 0.97],
      [11.8, -5.1, 1.03],
      [15.0, -4.8, 1.01],
    ];
    for (let i = 0; i < starterTrees.length; i++) {
      const t = starterTrees[i];
      if (!t) continue;
      spawnTree(i, t[0], t[1], t[2], null, TREE_MAX_HP);
    }

    // 追加4本（巨木杉林 maxHp=5）: jomon_plot_extra_forest (7, -5) = (18.2, -13.0) 解禁時
    const extraTrees: readonly [number, number, number][] = [
      [17.3, -13.8, 1.24],
      [19.0, -13.7, 1.28],
      [17.35, -12.2, 1.22],
      [19.0, -12.2, 1.26],
    ];
    for (let i = 0; i < extraTrees.length; i++) {
      const t = extraTrees[i];
      if (!t) continue;
      spawnTree(16 + i, t[0], t[1], t[2], 'jomon_plot_extra_forest', 5);
    }
  }

  // -------------------------------------------------------------------------
  // 交換所カウンター & 客列（4人待ち + 吹き出し注文）
  // -------------------------------------------------------------------------
  private buildTradingPostAndQueue(): void {
    const woodMat = this.toon('tp_wood', 0x8d5b34);
    const darkWood = this.toon('tp_dark', 0x5c381c);
    const thatchMat = this.toon('tp_thatch', 0xd6ae63);
    const clothMat = this.toon('tp_cloth', 0xc84b31);

    // 木製の交換所屋台（中央 (0, 0) 付近：vendorSpotPos (-0.92, 0.12) と frontCustomerPos (0.58, 0.05) の間）
    const stall = new THREE.Group();
    stall.position.set(TRADING_STALL_POS_X, 0, TRADING_STALL_POS_Z);
    this.group.add(stall);

    const stallFallback = new THREE.Group();
    stall.add(stallFallback);

    const counterTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.42, 0.08, 1.18)), woodMat);
    counterTop.position.set(0, 0.5, 0);
    counterTop.castShadow = true;
    counterTop.receiveShadow = true;
    stallFallback.add(counterTop);

    const counterFront = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.46, 1.06)), darkWood);
    counterFront.position.set(0, 0.23, 0);
    counterFront.castShadow = true;
    stallFallback.add(counterFront);

    const banner = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.04, 0.28, 0.92)), clothMat);
    banner.position.set(0.18, 0.34, 0);
    stallFallback.add(banner);

    // 柱と茅葺き庇
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 1.38, 7));
    for (const pz of [-0.52, 0.52]) {
      const post = new THREE.Mesh(postGeo, darkWood);
      post.position.set(-0.08, 0.69, pz);
      post.castShadow = true;
      stallFallback.add(post);
    }

    const roof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.86, 0.14, 1.38)), thatchMat);
    roof.position.set(0, 1.42, 0);
    roof.rotation.z = -0.18;
    roof.castShadow = true;
    stallFallback.add(roof);

    // カウンター上の壺
    const pot = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.11, 0.07, 0.22, 9)),
      this.toon('tp_pot', 0xb65d3a)
    );
    pot.position.set(0, 0.65, -0.34);
    stallFallback.add(pot);

    const stallSprite =
      this.assetManager?.attachHybridSprite({
        parent: stall,
        fallbackObj: stallFallback,
        era: this.eraId,
        id: 'trading_post',
        width: 3.25,
        height: 3.25,
        shadowRadius: 1.08,
        category: 'building',
      }) ?? null;
    this.stallSprite = stallSprite;
    if (stallSprite) this.hybridSprites.push(stallSprite);

    const signSprite = this.createPillLabel('🍖 交換所', '#ffe066', 280);
    signSprite.scale.set(2.06, 0.56, 1);
    signSprite.position.set(TRADING_STALL_POS_X, 2.48, TRADING_STALL_POS_Z);
    this.group.add(signSprite);

    // 接客スポットの黄色いリング＋看板
    const ringGeo = this.trackGeo(new THREE.RingGeometry(0.45, 0.6, 28));
    ringGeo.rotateX(-Math.PI / 2);
    this.vendorRingMesh = new THREE.Mesh(
      ringGeo,
      this.basic('vendor_ring', {
        color: 0xffe066,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.vendorRingMesh.position.copy(this.vendorSpotPos);
    this.group.add(this.vendorRingMesh);

    const vendorLabel = this.createPillLabel('🍖 接客販売', '#ffe066', 290);
    vendorLabel.scale.set(2.04, 0.54, 1);
    vendorLabel.position.set(this.vendorSpotPos.x, 1.05, this.vendorSpotPos.z);
    this.group.add(vendorLabel);

    // 待機客4人＋退場用1人
    for (let i = 0; i < QUEUE_COORDS.length; i++) {
      const coord = QUEUE_COORDS[i];
      if (!coord) continue;
      const tunicIdx = i % CUSTOMER_TUNIC_COLORS.length;
      const { group, bodyPivot, hybridSprite } = this.createCustomerMesh(tunicIdx);
      const lookX = i === 0 ? TRADING_STALL_POS_X - coord[0] : (QUEUE_COORDS[i - 1]?.[0] ?? 1.15) - coord[0];
      const lookZ = i === 0 ? TRADING_STALL_POS_Z - coord[1] : (QUEUE_COORDS[i - 1]?.[1] ?? -0.15) - coord[1];
      const initAngle = Math.atan2(lookX, lookZ);
      group.position.set(coord[0], 0, coord[1]);
      group.rotation.y = initAngle;
      hybridSprite?.setFacingDirection((lookX - lookZ) * Math.SQRT1_2);
      this.group.add(group);

      this.customerQueue.push({
        group,
        bodyPivot,
        x: coord[0],
        z: coord[1],
        angle: initAngle,
        orderRemaining: this.nextOrderAmount(),
        tunicIndex: tunicIdx,
        phase: i * 1.1,
        hybridSprite,
      });
    }

    const depMesh = this.createCustomerMesh(4);
    depMesh.group.visible = false;
    depMesh.hybridSprite?.setVisible(false);
    this.group.add(depMesh.group);
    this.departingCustomer = {
      active: false,
      group: depMesh.group,
      bodyPivot: depMesh.bodyPivot,
      x: 1.15,
      z: -0.15,
      elapsed: 0,
      duration: 0.48,
      hybridSprite: depMesh.hybridSprite,
    };

    // 先頭客の注文吹き出し
    this.bubbleCanvas = document.createElement('canvas');
    this.bubbleCanvas.width = 320;
    this.bubbleCanvas.height = 124;
    this.bubbleTexture = new THREE.CanvasTexture(this.bubbleCanvas);
    this.bubbleTexture.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(this.bubbleTexture);

    const bubbleMat = new THREE.SpriteMaterial({
      map: this.bubbleTexture,
      transparent: true,
      depthTest: false,
    });
    this.ownedMaterials.push(bubbleMat);
    this.bubbleSprite = new THREE.Sprite(bubbleMat);
    this.bubbleSprite.scale.set(1.62, 0.62, 1);
    this.bubbleSprite.renderOrder = 14;
    this.bubbleSprite.position.set(1.15, 1.65, -0.15);
    this.group.add(this.bubbleSprite);

    this.refreshBubbleTexture(true);
  }

  private createCustomerMesh(tunicIndex: number): {
    group: THREE.Group;
    bodyPivot: THREE.Group;
    hybridSprite: HybridSpriteHandle | null;
  } {
    const group = new THREE.Group();
    const bodyPivot = new THREE.Group();
    group.add(bodyPivot);
    const fallbackGroup = new THREE.Group();
    bodyPivot.add(fallbackGroup);

    const shadowGeo = this.trackGeo(new THREE.CircleGeometry(0.28, 14));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadow = new THREE.Mesh(
      shadowGeo,
      this.basic('cust_shadow', { color: 0x0b2218, transparent: true, opacity: 0.25, depthWrite: false })
    );
    shadow.position.y = 0.02;
    fallbackGroup.add(shadow);

    const color = CUSTOMER_TUNIC_COLORS[tunicIndex % CUSTOMER_TUNIC_COLORS.length] ?? 0xd97b4a;
    const tunicMat = this.toon(`cust_tunic_${tunicIndex}`, color);
    const skinMat = this.toon('cust_skin', 0xffd7b5);
    const hairMat = this.toon('cust_hair', 0x2f241f);
    const eyeMat = this.basic('cust_eye', { color: 0x1e1815 });

    const body = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.18, 0.25, 0.46, 10)), tunicMat);
    body.position.y = 0.36;
    body.castShadow = true;
    fallbackGroup.add(body);

    const head = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.23, 12, 10)), skinMat);
    head.position.y = 0.8;
    head.castShadow = true;
    fallbackGroup.add(head);

    const hair = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.245, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56)),
      hairMat
    );
    hair.position.y = 0.82;
    fallbackGroup.add(hair);

    const eyeGeo = this.trackGeo(new THREE.SphereGeometry(0.028, 6, 6));
    for (const ex of [-0.08, 0.08]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(ex, 0.79, 0.21);
      fallbackGroup.add(eye);
    }

    const legGeo = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 6));
    for (const lx of [-0.09, 0.09]) {
      const leg = new THREE.Mesh(legGeo, skinMat);
      leg.position.set(lx, 0.08, 0);
      fallbackGroup.add(leg);
    }

    const custSprite =
      this.assetManager?.attachHybridSprite({
        parent: group,
        fallbackObj: bodyPivot,
        era: this.eraId,
        id: `customer_${tunicIndex % 3}`,
        width: 1.28,
        height: 1.48,
        shadowRadius: 0.36,
        category: 'character',
      }) ?? null;
    if (custSprite) this.hybridSprites.push(custSprite);

    return { group, bodyPivot, hybridSprite: custSprite };
  }

  private nextOrderAmount(): number {
    const val = (this.nextOrderSeed % 2) + 1;
    this.nextOrderSeed += 1;
    return val;
  }

  private refreshBubbleTexture(force = false): void {
    const front = this.customerQueue[0];
    if (!front || !this.bubbleCanvas || !this.bubbleTexture || !this.bubbleSprite) return;
    const order = front.orderRemaining;
    if (!force && order === this.lastBubbleOrder) return;
    this.lastBubbleOrder = order;

    const c = this.bubbleCanvas.getContext('2d');
    if (!c) return;
    const w = this.bubbleCanvas.width;
    const h = this.bubbleCanvas.height;
    c.clearRect(0, 0, w, h);

    c.fillStyle = 'rgba(255, 252, 240, 0.98)';
    c.strokeStyle = '#c86418';
    c.lineWidth = 7;
    c.lineJoin = 'round';

    // 外枠＋下向きしっぽ（継ぎ目なく描画）
    c.beginPath();
    c.roundRect(10, 8, w - 20, h - 34, 34);
    c.stroke();

    c.beginPath();
    c.moveTo(w / 2 - 16, h - 28);
    c.lineTo(w / 2, h - 6);
    c.lineTo(w / 2 + 16, h - 28);
    c.closePath();
    c.stroke();

    c.beginPath();
    c.roundRect(10, 8, w - 20, h - 34, 34);
    c.fill();

    c.beginPath();
    c.moveTo(w / 2 - 16, h - 30);
    c.lineTo(w / 2, h - 6);
    c.lineTo(w / 2 + 16, h - 30);
    c.closePath();
    c.fill();

    const text = `🍖 × ${order}`;
    c.font = '900 48px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.miterLimit = 2;
    c.shadowColor = 'rgba(44, 22, 8, 0.28)';
    c.shadowBlur = 4;
    c.shadowOffsetX = 0;
    c.shadowOffsetY = 2;
    c.strokeStyle = 'rgba(255, 252, 240, 0.92)';
    c.lineWidth = 6;
    c.strokeText(text, w / 2, (h - 20) / 2 + 1);
    c.shadowColor = 'transparent';
    c.fillStyle = '#2c1608';
    c.fillText(text, w / 2, (h - 20) / 2 + 1);
    this.bubbleTexture.needsUpdate = true;
  }

  private restoreBoarMaterials(boar: BoarUnit): void {
    for (let i = 0; i < boar.bodyMeshes.length; i++) {
      const m = boar.bodyMeshes[i];
      const orig = boar.origMats[i];
      if (m && orig) {
        m.material = orig;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 公開 API
  // -------------------------------------------------------------------------
  public syncUnlockedPlots(pads: readonly { config: { id: string }; unlocked: boolean }[]): void {
    if (!this.isJomon) return;

    for (const boar of this.boars) {
      if (!boar.extraPlotId) continue;
      let shouldUnlock = false;
      for (const pad of pads) {
        if (pad.config.id === boar.extraPlotId && pad.unlocked) {
          shouldUnlock = true;
          break;
        }
      }
      if (shouldUnlock && !boar.unlocked) {
        boar.unlocked = true;
        boar.alive = true;
        boar.hp = boar.maxHp;
        boar.respawnTimer = 0;
        boar.flashTimer = 0;
        boar.knockVx = 0;
        boar.knockVz = 0;
        boar.hopTimer = 0;
        boar.popScale = 0.05;
        this.restoreBoarMaterials(boar);
        boar.hpBarGroup.visible = false;
        boar.hpFillMesh.scale.x = 1;
        boar.group.visible = true;
        boar.hybridSprite?.setVisible(true);
        boar.hybridSprite?.setScaleMultiplier(boar.popScale);
      }
    }

    for (const tree of this.trees) {
      if (!tree.extraPlotId) continue;
      let shouldUnlock = false;
      for (const pad of pads) {
        if (pad.config.id === tree.extraPlotId && pad.unlocked) {
          shouldUnlock = true;
          break;
        }
      }
      if (shouldUnlock && !tree.unlocked) {
        tree.unlocked = true;
        tree.growth = 1;
        tree.hp = tree.maxHp;
        tree.hitShakeTimer = 0;
        tree.fallingTimer = 0;
        tree.regrowDelayTimer = 0;
        tree.popScaleTimer = 0.28;
        tree.hpBarGroup.visible = false;
        tree.hpFillMesh.scale.x = 1;
        tree.stumpGroup.visible = !tree.hybridSprite?.isSpriteActive();
        tree.canopyGroup.visible = !tree.hybridSprite?.isSpriteActive();
        tree.canopyGroup.rotation.set(0, 0, 0);
        tree.canopyGroup.scale.setScalar(tree.baseScale);
        tree.hybridSprite?.setVisible(true);
        tree.hybridSprite?.setScaleMultiplier(tree.baseScale);
      }
    }
  }

  public setRegrowMult(mult: number): void {
    this.regrowMult = Math.max(0.25, mult);
  }

  public setProcessSpeedMult(mult: number): void {
    this.processSpeedMult = Math.max(0.25, mult);
  }

  public damageTree(
    tree: ForestTreeUnit,
    attackerX: number,
    attackerZ: number,
    damage = 1
  ): { hit: boolean; felled: boolean; x: number; z: number; dropCount: number; remainingHp: number } {
    if (!this.isJomon || !tree.unlocked || tree.growth < 1 || tree.fallingTimer > 0 || tree.hp <= 0) {
      return { hit: false, felled: false, x: tree.x, z: tree.z, dropCount: 0, remainingHp: tree.hp };
    }

    let dx = tree.x - attackerX;
    let dz = tree.z - attackerZ;
    const len = Math.hypot(dx, dz);
    if (len > 0.001) {
      dx /= len;
      dz /= len;
    } else {
      dx = 1;
      dz = 0;
    }

    tree.hp = Math.max(0, tree.hp - damage);
    tree.hitShakeTimer = 0.24;
    tree.hitTiltX = dx;
    tree.hitTiltZ = dz;
    tree.hybridSprite?.triggerImpact(1.15, (dx - dz) * Math.SQRT1_2);
    this.spawnWoodChips(tree.x, 0.55, tree.z, 8);

    if (tree.hp <= 0) {
      tree.hp = 0;
      tree.reservedBy = -1;
      tree.fallingTimer = tree.fallDuration;
      tree.fallDirX = dx;
      tree.fallDirZ = dz;
      tree.hpBarGroup.visible = false;
      if (tree.hybridSprite?.isSpriteActive()) {
        tree.hybridSprite.setVisible(false);
        tree.stumpGroup.visible = true;
      }
      return { hit: true, felled: true, x: tree.x, z: tree.z, dropCount: 2, remainingHp: 0 };
    }

    tree.hpFillMesh.scale.x = Math.max(0.02, tree.hp / tree.maxHp);
    tree.hpBarGroup.visible = true;
    return { hit: true, felled: false, x: tree.x, z: tree.z, dropCount: 0, remainingHp: tree.hp };
  }

  public damageBoar(
    boar: BoarUnit,
    attackerX: number,
    attackerZ: number,
    damage = 1
  ): {
    hit: boolean;
    defeated: boolean;
    x: number;
    z: number;
    dropCount: number;
    value: number;
    remainingHp: number;
  } {
    if (!this.isJomon || !boar.unlocked || !boar.alive || boar.hp <= 0) {
      return {
        hit: false,
        defeated: false,
        x: boar.x,
        z: boar.z,
        dropCount: 0,
        value: 0,
        remainingHp: boar.hp,
      };
    }

    boar.hp = Math.max(0, boar.hp - damage);
    boar.flashTimer = 0.13;
    if (this.boarFlashMat) {
      for (let i = 0; i < boar.bodyMeshes.length; i++) {
        const m = boar.bodyMeshes[i];
        if (m) m.material = this.boarFlashMat;
      }
    }
    boar.hopTimer = 0.2;

    let dx = boar.x - attackerX;
    let dz = boar.z - attackerZ;
    const len = Math.hypot(dx, dz);
    if (len > 0.001) {
      dx /= len;
      dz /= len;
    } else {
      dx = Math.sin(boar.angle);
      dz = Math.cos(boar.angle);
    }
    boar.knockVx = dx * 4.4;
    boar.knockVz = dz * 4.4;
    boar.hybridSprite?.triggerImpact(1.1, (dx - dz) * Math.SQRT1_2);
    this.spawnHitSparks(boar.x, 0.34, boar.z, 6);

    if (boar.hp <= 0) {
      boar.hp = 0;
      boar.alive = false;
      boar.reservedBy = -1;
      boar.respawnTimer = 3.0 / this.regrowMult;
      boar.flashTimer = 0;
      boar.knockVx = 0;
      boar.knockVz = 0;
      boar.hopTimer = 0;
      this.restoreBoarMaterials(boar);
      boar.group.visible = false;
      boar.hybridSprite?.setVisible(false);
      boar.hpBarGroup.visible = false;
      this.spawnSmokePuffs(boar.x, 0.28, boar.z, 10);
      return {
        hit: true,
        defeated: true,
        x: boar.x,
        z: boar.z,
        dropCount: 2,
        value: 1,
        remainingHp: 0,
      };
    }

    boar.hpFillMesh.scale.x = Math.max(0.02, boar.hp / boar.maxHp);
    boar.hpBarGroup.visible = true;
    return {
      hit: true,
      defeated: false,
      x: boar.x,
      z: boar.z,
      dropCount: 0,
      value: 0,
      remainingHp: boar.hp,
    };
  }

  public findPlayerActionTarget(px: number, pz: number): PlayerActionTarget | null {
    if (!this.isJomon) return null;

    let bestBoar: BoarUnit | null = null;
    let bestBoarDist = 1.65;
    for (const boar of this.boars) {
      if (!boar.unlocked || !boar.alive || boar.hp <= 0) continue;
      const dist = Math.hypot(boar.x - px, boar.z - pz);
      if (dist <= bestBoarDist) {
        bestBoarDist = dist;
        bestBoar = boar;
      }
    }

    let bestTree: ForestTreeUnit | null = null;
    let bestTreeDist = 1.52;
    for (const tree of this.trees) {
      if (!tree.unlocked || tree.growth < 1 || tree.fallingTimer > 0 || tree.hp <= 0) continue;
      const dist = Math.hypot(tree.x - px, tree.z - pz);
      if (dist <= bestTreeDist) {
        bestTreeDist = dist;
        bestTree = tree;
      }
    }

    if (bestBoar && (!bestTree || bestBoarDist <= bestTreeDist)) {
      this.scratchBoarTargetOut.boar = bestBoar;
      this.scratchBoarTargetOut.x = bestBoar.x;
      this.scratchBoarTargetOut.z = bestBoar.z;
      return this.scratchBoarTargetOut;
    }
    if (bestTree) {
      this.scratchTreeTargetOut.tree = bestTree;
      this.scratchTreeTargetOut.x = bestTree.x;
      this.scratchTreeTargetOut.z = bestTree.z;
      return this.scratchTreeTargetOut;
    }
    return null;
  }

  /** 疾風ダッシュ発動時に周囲の対象（イノシシ・大木）を近い順に最大 maxTargets 件取得 */
  public collectDashTargetsInRadius(
    px: number,
    pz: number,
    radius: number,
    maxTargets = 3
  ): PlayerActionTarget[] {
    if (!this.isJomon) return [];
    const rSq = radius * radius;
    const candidates: { distSq: number; target: PlayerActionTarget }[] = [];

    for (const boar of this.boars) {
      if (!boar.unlocked || !boar.alive || boar.hp <= 0) continue;
      const distSq = (boar.x - px) ** 2 + (boar.z - pz) ** 2;
      if (distSq <= rSq) {
        candidates.push({ distSq, target: { kind: 'spear_hunt', boar, x: boar.x, z: boar.z } });
      }
    }

    for (const tree of this.trees) {
      if (!tree.unlocked || tree.growth < 1 || tree.fallingTimer > 0 || tree.hp <= 0) continue;
      const distSq = (tree.x - px) ** 2 + (tree.z - pz) ** 2;
      if (distSq <= rSq) {
        candidates.push({ distSq, target: { kind: 'axe_chop', tree, x: tree.x, z: tree.z } });
      }
    }

    candidates.sort((a, b) => a.distSq - b.distSq);
    const out: PlayerActionTarget[] = [];
    for (let i = 0; i < candidates.length && i < maxTargets; i++) {
      const c = candidates[i];
      if (c) out.push(c.target);
    }
    return out;
  }

  public tryPlayerHunt(px: number, pz: number): { x: number; z: number; value: number } | null {
    if (!this.isJomon || this.playerHuntCooldown > 0) return null;

    let best: BoarUnit | null = null;
    let bestDistSq = 1.65 * 1.65;
    for (const boar of this.boars) {
      if (!boar.unlocked || !boar.alive || boar.hp <= 0) continue;
      const dx = boar.x - px;
      const dz = boar.z - pz;
      const dSq = dx * dx + dz * dz;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = boar;
      }
    }

    if (!best) return null;
    this.playerHuntCooldown = 0.28;
    const res = this.damageBoar(best, px, pz);
    if (!res.defeated) return null;
    return { x: res.x, z: res.z, value: res.value };
  }

  public findNearestBoar(x: number, z: number, workerId: number): BoarUnit | null {
    if (!this.isJomon) return null;

    // すでにこのワーカーが予約中の生存イノシシがいれば維持する
    for (const boar of this.boars) {
      if (boar.unlocked && boar.alive && boar.hp > 0 && boar.reservedBy === workerId) {
        return boar;
      }
    }

    let best: BoarUnit | null = null;
    let bestDistSq = Infinity;
    for (const boar of this.boars) {
      if (!boar.unlocked || !boar.alive || boar.hp <= 0) continue;
      if (boar.reservedBy !== -1 && boar.reservedBy !== workerId) continue;
      const dx = boar.x - x;
      const dz = boar.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = boar;
      }
    }

    if (best) {
      best.reservedBy = workerId;
    }
    return best;
  }

  public huntBoarByWorker(boar: BoarUnit): boolean {
    if (!this.isJomon || !boar.unlocked || !boar.alive || boar.hp <= 0) return false;
    boar.hp = 0;
    boar.alive = false;
    boar.reservedBy = -1;
    boar.respawnTimer = 3.0 / this.regrowMult;
    boar.flashTimer = 0;
    boar.knockVx = 0;
    boar.knockVz = 0;
    boar.hopTimer = 0;
    this.restoreBoarMaterials(boar);
    boar.group.visible = false;
    boar.hybridSprite?.setVisible(false);
    boar.hpBarGroup.visible = false;
    this.spawnSmokePuffs(boar.x, 0.28, boar.z, 10);
    return true;
  }

  public tryPlayerChop(px: number, pz: number): { x: number; z: number } | null {
    if (!this.isJomon || this.playerChopCooldown > 0) return null;

    let best: ForestTreeUnit | null = null;
    let bestDistSq = 1.52 * 1.52;
    for (const tree of this.trees) {
      if (!tree.unlocked || tree.growth < 1 || tree.fallingTimer > 0 || tree.hp <= 0) continue;
      const dx = tree.x - px;
      const dz = tree.z - pz;
      const dSq = dx * dx + dz * dz;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = tree;
      }
    }

    if (!best) return null;
    this.playerChopCooldown = 0.26;
    const res = this.damageTree(best, px, pz);
    if (!res.felled) return null;
    return { x: res.x, z: res.z };
  }

  public findNearestTree(x: number, z: number, workerId: number): ForestTreeUnit | null {
    if (!this.isJomon) return null;

    for (const tree of this.trees) {
      if (
        tree.unlocked &&
        tree.growth >= 1 &&
        tree.fallingTimer <= 0 &&
        tree.hp > 0 &&
        tree.reservedBy === workerId
      ) {
        return tree;
      }
    }

    let best: ForestTreeUnit | null = null;
    let bestDistSq = Infinity;
    for (const tree of this.trees) {
      if (!tree.unlocked || tree.growth < 1 || tree.fallingTimer > 0 || tree.hp <= 0) continue;
      if (tree.reservedBy !== -1 && tree.reservedBy !== workerId) continue;
      const dx = tree.x - x;
      const dz = tree.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = tree;
      }
    }

    if (best) {
      best.reservedBy = workerId;
    }
    return best;
  }

  public chopTreeByWorker(tree: ForestTreeUnit): boolean {
    if (!this.isJomon || !tree.unlocked || tree.growth < 1 || tree.fallingTimer > 0 || tree.hp <= 0) {
      return false;
    }
    tree.hp = 0;
    tree.reservedBy = -1;
    tree.fallingTimer = tree.fallDuration;
    tree.fallDirX = 1;
    tree.fallDirZ = 0;
    tree.hpBarGroup.visible = false;
    if (tree.hybridSprite?.isSpriteActive()) {
      tree.hybridSprite.setVisible(false);
      tree.stumpGroup.visible = true;
    }
    this.spawnWoodChips(tree.x, 0.55, tree.z, 8);
    return true;
  }

  public serveOneCookedMeat(): {
    customerX: number;
    customerZ: number;
    baseCurrencyReward: number;
    orderCompleted: boolean;
  } | null {
    if (!this.isJomon) return null;
    const front = this.customerQueue[0];
    if (!front || front.orderRemaining <= 0) return null;

    const customerX = front.x;
    const customerZ = front.z;
    front.orderRemaining -= 1;
    this.stallSprite?.triggerImpact(0.35);
    const orderCompleted = front.orderRemaining <= 0;

    if (orderCompleted) {
      this.servedCount += 1;
      // 退場用の客スロットに喜びジャンプ演出を引き継ぎ、先頭を即座に繰り上げる
      if (this.departingCustomer) {
        this.departingCustomer.active = true;
        this.departingCustomer.x = front.x;
        this.departingCustomer.z = front.z;
        this.departingCustomer.elapsed = 0;
        this.departingCustomer.group.position.set(front.x, 0, front.z);
        this.departingCustomer.group.rotation.y = Math.PI * 0.35;
        this.departingCustomer.group.scale.setScalar(1);
        this.departingCustomer.group.visible = true;
        this.departingCustomer.hybridSprite?.setVisible(true);
        this.departingCustomer.hybridSprite?.setScaleMultiplier(1);
      }

      // 配列先頭を末尾へ回し、新しい客として列の後ろから歩み寄らせる
      const rotated = this.customerQueue.shift();
      if (rotated) {
        rotated.x = 3.85;
        rotated.z = -2.05;
        rotated.orderRemaining = this.nextOrderAmount();
        rotated.group.position.set(rotated.x, 0, rotated.z);
        this.customerQueue.push(rotated);
      }
    }

    this.refreshBubbleTexture(true);
    return {
      customerX,
      customerZ,
      baseCurrencyReward: 4,
      orderCompleted,
    };
  }

  public exportStationStates(): Record<string, { input: number; output: number }> {
    const out: Record<string, { input: number; output: number }> = {};
    if (this.campfireStation) {
      out[this.campfireStation.config.id] = {
        input: this.campfireStation.getInputCount(),
        output: this.campfireStation.getOutputCount(),
      };
    }
    if (this.sawmillStation) {
      out[this.sawmillStation.config.id] = {
        input: this.sawmillStation.getInputCount(),
        output: this.sawmillStation.getOutputCount(),
      };
    }
    return out;
  }

  public restoreStationStates(states: Record<string, { input: number; output: number }> | undefined): void {
    if (!states) return;
    if (this.campfireStation) {
      const s = states[this.campfireStation.config.id];
      if (s) this.campfireStation.restoreCounts(s.input, s.output);
    }
    if (this.sawmillStation) {
      const s = states[this.sawmillStation.config.id];
      if (s) this.sawmillStation.restoreCounts(s.input, s.output);
    }
  }

  public getAliveBoarCount(): number {
    let count = 0;
    for (const b of this.boars) {
      if (b.unlocked && b.alive) count += 1;
    }
    return count;
  }

  public getMatureTreeCount(): number {
    let count = 0;
    for (const t of this.trees) {
      if (t.unlocked && t.growth >= 1 && t.fallingTimer <= 0) count += 1;
    }
    return count;
  }

  public getDamagedBoarCount(): number {
    let count = 0;
    for (const b of this.boars) {
      if (b.unlocked && b.alive && b.hp < b.maxHp) count += 1;
    }
    return count;
  }

  public getDamagedTreeCount(): number {
    let count = 0;
    for (const t of this.trees) {
      if (t.unlocked && t.growth >= 1 && t.fallingTimer <= 0 && t.hp < t.maxHp) count += 1;
    }
    return count;
  }

  public getFallingTreeCount(): number {
    let count = 0;
    for (const t of this.trees) {
      if (t.unlocked && t.fallingTimer > 0) count += 1;
    }
    return count;
  }

  public getWaitingCustomerOrder(): number {
    const front = this.customerQueue[0];
    return front ? front.orderRemaining : 0;
  }

  public getHuntingZoneCenter(): { x: number; z: number } {
    return { x: -11.6, z: -7.5 };
  }

  public getForestZoneCenter(): { x: number; z: number } {
    return { x: 10.4, z: -9.5 };
  }

  public getServedCount(): number {
    return this.servedCount;
  }

  private updateParticlePool(
    pool: THREE.InstancedMesh | null,
    list: WildParticle[],
    gravity: number,
    isSmoke: boolean,
    dt: number
  ): void {
    if (!pool) return;
    let dirty = false;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p || !p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        pool.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy += gravity * dt;

      const t = p.age / p.maxAge;
      const sc = isSmoke
        ? p.scale * (0.45 + Math.sin(t * Math.PI) * 1.35) * (1 - t * 0.35)
        : p.scale * Math.max(0.02, 1 - t);
      this.scratchObj.position.set(p.x, p.y, p.z);
      this.scratchObj.rotation.set(p.age * p.rotSpeedX, p.age * p.rotSpeedY, 0);
      this.scratchObj.scale.setScalar(Math.max(0.01, sc));
      this.scratchObj.updateMatrix();
      pool.setMatrixAt(i, this.scratchObj.matrix);
    }
    if (dirty) {
      pool.instanceMatrix.needsUpdate = true;
    }
  }

  // -------------------------------------------------------------------------
  // 毎フレーム更新（ゼロ割り当て）
  // -------------------------------------------------------------------------
  public update(dt: number, elapsedSec: number): void {
    if (!this.isJomon) return;

    if (this.playerHuntCooldown > 0) {
      this.playerHuntCooldown = Math.max(0, this.playerHuntCooldown - dt);
    }
    if (this.playerChopCooldown > 0) {
      this.playerChopCooldown = Math.max(0, this.playerChopCooldown - dt);
    }

    // 1. イノシシの徘徊・ノックバック・白フラッシュ・リスポーン
    const knockDamp = Math.exp(-10 * dt);
    for (const boar of this.boars) {
      if (!boar.unlocked) {
        boar.group.visible = false;
        boar.hybridSprite?.setVisible(false);
        continue;
      }

      if (!boar.alive) {
        boar.respawnTimer -= dt;
        if (boar.respawnTimer <= 0) {
          boar.alive = true;
          boar.hp = boar.maxHp;
          boar.respawnTimer = 0;
          boar.reservedBy = -1;
          boar.flashTimer = 0;
          boar.knockVx = 0;
          boar.knockVz = 0;
          boar.hopTimer = 0;
          boar.popScale = 0.05;
          this.restoreBoarMaterials(boar);
          boar.hpBarGroup.visible = false;
          boar.hpFillMesh.scale.x = 1;
          boar.x = this.randRange(boar.minX, boar.maxX);
          boar.z = this.randRange(boar.minZ, boar.maxZ);
          boar.targetX = this.randRange(boar.minX, boar.maxX);
          boar.targetZ = this.randRange(boar.minZ, boar.maxZ);
          boar.group.visible = true;
          boar.hybridSprite?.setVisible(true);
        } else {
          boar.group.visible = false;
          boar.hybridSprite?.setVisible(false);
          continue;
        }
      }

      if (boar.flashTimer > 0) {
        boar.flashTimer -= dt;
        if (boar.flashTimer <= 0) {
          boar.flashTimer = 0;
          this.restoreBoarMaterials(boar);
        }
      }

      const prevBoarX = boar.x;
      const prevBoarZ = boar.z;

      if (Math.abs(boar.knockVx) > 0.01 || Math.abs(boar.knockVz) > 0.01) {
        boar.x = Math.max(boar.minX, Math.min(boar.maxX, boar.x + boar.knockVx * dt));
        boar.z = Math.max(boar.minZ, Math.min(boar.maxZ, boar.z + boar.knockVz * dt));
        boar.knockVx *= knockDamp;
        boar.knockVz *= knockDamp;
      } else {
        boar.knockVx = 0;
        boar.knockVz = 0;
      }

      let hopY = 0;
      if (boar.hopTimer > 0) {
        boar.hopTimer = Math.max(0, boar.hopTimer - dt);
        const hopPhase = 1 - boar.hopTimer / 0.2;
        hopY = Math.sin(hopPhase * Math.PI) * 0.22;
      }

      boar.popScale = Math.min(1, boar.popScale + dt * 5.2);
      const dx = boar.targetX - boar.x;
      const dz = boar.targetZ - boar.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.22) {
        boar.targetX = this.randRange(boar.minX, boar.maxX);
        boar.targetZ = this.randRange(boar.minZ, boar.maxZ);
      } else {
        const step = Math.min(dist, boar.speed * dt);
        boar.x = Math.max(boar.minX, Math.min(boar.maxX, boar.x + (dx / dist) * step));
        boar.z = Math.max(boar.minZ, Math.min(boar.maxZ, boar.z + (dz / dist) * step));

        const targetAngle = Math.atan2(dx, dz);
        let diff = targetAngle - boar.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        boar.angle += diff * Math.min(1, dt * 8);
        boar.hybridSprite?.setFacingDirection((dx - dz) * Math.SQRT1_2);
      }

      const stepDist = Math.hypot(boar.x - prevBoarX, boar.z - prevBoarZ);
      const moveSpeed = dt > 1e-5 ? stepDist / dt : 0;

      // 移動中のイノシシ足元から白い土煙パフを発生
      if (moveSpeed > 0.25) {
        boar.dustTimer -= dt;
        if (boar.dustTimer <= 0) {
          boar.dustTimer = 0.26;
          this.spawnBoarDust(boar.x, boar.z, boar.angle);
        }
      } else {
        boar.dustTimer = 0.08;
      }

      boar.trotPhase += dt * boar.speed * 11;
      const swingA = Math.sin(boar.trotPhase) * 0.45;
      const l0 = boar.legs[0];
      const l1 = boar.legs[1];
      const l2 = boar.legs[2];
      const l3 = boar.legs[3];
      if (l0) l0.rotation.x = swingA;
      if (l1) l1.rotation.x = -swingA;
      if (l2) l2.rotation.x = -swingA;
      if (l3) l3.rotation.x = swingA;

      const boarSpriteActive = Boolean(boar.hybridSprite?.isSpriteActive());
      const bobY = Math.abs(Math.sin(boar.trotPhase)) * 0.032 + hopY;
      boar.group.position.set(boar.x, boarSpriteActive ? 0 : bobY, boar.z);
      boar.group.rotation.y = boar.angle;
      boar.group.scale.setScalar(boarSpriteActive ? 1 : boar.popScale);

      boar.hybridSprite?.setVisible(boar.unlocked && boar.alive);
      boar.hybridSprite?.setScaleMultiplier(boar.popScale);
      boar.hybridSprite?.updateActorMotion({
        dt,
        elapsedSec,
        speed: moveSpeed,
        maxSpeed: boar.speed,
      });

      const showHp = boar.hp < boar.maxHp;
      boar.hpBarGroup.visible = showHp;
      if (showHp) {
        boar.hpBarGroup.rotation.y = Math.PI / 4 - boar.angle;
        boar.hpFillMesh.scale.x = Math.max(0.02, boar.hp / boar.maxHp);
      }
    }

    // 2. 森の木々のヒット揺れ・倒木・再生ディレイ・ポンッと出現・風揺れ
    const treeGrowthRate = this.regrowMult / 1.4;
    for (const tree of this.trees) {
      const spriteActive = Boolean(tree.hybridSprite?.isSpriteActive());

      if (!tree.unlocked) {
        tree.stumpGroup.visible = false;
        tree.canopyGroup.visible = false;
        tree.hpBarGroup.visible = false;
        tree.hybridSprite?.setVisible(false);
        continue;
      }

      if (tree.fallingTimer > 0) {
        tree.fallingTimer = Math.max(0, tree.fallingTimer - dt);
        tree.hpBarGroup.visible = false;
        tree.stumpGroup.visible = true;
        if (spriteActive) {
          tree.hybridSprite?.setVisible(false);
        } else {
          const u = 1 - tree.fallingTimer / tree.fallDuration;
          const tilt = u * u * (85 * (Math.PI / 180));
          tree.canopyGroup.visible = true;
          tree.canopyGroup.scale.setScalar(tree.baseScale);
          tree.canopyGroup.rotation.x = tree.fallDirZ * tilt;
          tree.canopyGroup.rotation.z = -tree.fallDirX * tilt;
        }

        if (tree.fallingTimer <= 0) {
          tree.growth = 0;
          tree.canopyGroup.visible = false;
          tree.canopyGroup.rotation.set(0, 0, 0);
          tree.regrowDelayTimer = 2.6 / this.regrowMult;
          tree.hybridSprite?.setVisible(false);
        }
        continue;
      }

      if (tree.regrowDelayTimer > 0) {
        tree.regrowDelayTimer = Math.max(0, tree.regrowDelayTimer - dt);
        tree.stumpGroup.visible = true;
        tree.canopyGroup.visible = false;
        tree.hpBarGroup.visible = false;
        tree.hybridSprite?.setVisible(false);
        if (tree.regrowDelayTimer <= 0) {
          tree.growth = 0.06;
        }
        continue;
      }

      if (tree.growth < 1) {
        tree.growth = Math.min(1, tree.growth + dt * treeGrowthRate);
        tree.hpBarGroup.visible = false;
        const growthScale = 0.18 + 0.82 * tree.growth;
        const spriteShow = tree.growth > 0.08;
        tree.stumpGroup.visible = !spriteActive || !spriteShow;
        if (spriteActive) {
          tree.hybridSprite?.setVisible(spriteShow);
          tree.hybridSprite?.setScaleMultiplier(tree.baseScale * growthScale);
          tree.hybridSprite?.updateTreeMotion(dt, elapsedSec, tree.swayPhase, 0);
        } else if (tree.growth < 0.05) {
          tree.canopyGroup.visible = false;
        } else {
          tree.canopyGroup.visible = true;
          tree.canopyGroup.scale.setScalar(tree.baseScale * growthScale);
          tree.canopyGroup.rotation.set(0, 0, 0);
        }
        if (tree.growth >= 1) {
          tree.hp = tree.maxHp;
          tree.popScaleTimer = 0.28;
          tree.hpFillMesh.scale.x = 1;
        }
        continue;
      }

      // 成熟状態（2Dスプライト有効時は3D切り株を隠して浮きや重なりを防止）
      tree.stumpGroup.visible = !spriteActive;
      let popMult = 1;
      if (tree.popScaleTimer > 0) {
        tree.popScaleTimer = Math.max(0, tree.popScaleTimer - dt);
        const p = 1 - tree.popScaleTimer / 0.28;
        popMult = 1 + Math.sin(p * Math.PI) * 0.22;
      }

      const prevHitTimer = tree.hitShakeTimer;
      if (tree.hitShakeTimer > 0) {
        tree.hitShakeTimer = Math.max(0, tree.hitShakeTimer - dt);
      }

      if (spriteActive) {
        tree.hybridSprite?.setVisible(true);
        tree.hybridSprite?.setScaleMultiplier(tree.baseScale * popMult);
        tree.hybridSprite?.updateTreeMotion(
          dt,
          elapsedSec,
          tree.swayPhase,
          prevHitTimer > 0 ? prevHitTimer / 0.24 : 0
        );
      } else {
        tree.canopyGroup.visible = true;
        tree.canopyGroup.scale.setScalar(tree.baseScale * popMult);
        if (tree.hitShakeTimer > 0) {
          const env = tree.hitShakeTimer / 0.24;
          const kick = 0.14 * env + Math.sin((1 - env) * Math.PI * 3.5) * 0.16 * env;
          tree.canopyGroup.rotation.x = tree.hitTiltZ * kick;
          tree.canopyGroup.rotation.z = -tree.hitTiltX * kick;
        } else {
          tree.canopyGroup.rotation.x = 0;
          tree.canopyGroup.rotation.z = Math.sin(elapsedSec * 1.8 + tree.swayPhase) * 0.035;
        }
      }

      const showTreeHp = tree.hp < tree.maxHp;
      tree.hpBarGroup.visible = showTreeHp;
      if (showTreeHp) {
        tree.hpFillMesh.scale.x = Math.max(0.02, tree.hp / tree.maxHp);
      }
    }

    // 2.5. 採集アクション＆足元土煙パーティクル更新（ゼロ割り当て）
    this.updateParticlePool(this.woodChipPool, this.woodChips, -10.5, false, dt);
    this.updateParticlePool(this.hitSparkPool, this.hitSparks, -6.0, false, dt);
    this.updateParticlePool(this.smokePuffPool, this.smokePuffs, 0.35, true, dt);
    this.updateParticlePool(this.boarDustPool, this.boarDust, 0.3, true, dt);

    // 3. 加工ステーション＆積み上げアイテム一括描画
    if (this.itemPool) {
      this.itemPool.beginFrame();
      if (this.campfireStation) {
        this.campfireStation.update(dt, elapsedSec, this.processSpeedMult, this.itemPool);
      }
      if (this.sawmillStation) {
        this.sawmillStation.update(dt, elapsedSec, this.processSpeedMult, this.itemPool);
      }
      this.itemPool.endFrame();
    }

    // 4. 交換所リング・屋台リアクション＆行列客のアニメーション
    this.stallSprite?.updateStationPulse(dt, elapsedSec, false);
    if (this.vendorRingMesh) {
      const pulse = 1 + Math.sin(elapsedSec * 4.2) * 0.06;
      this.vendorRingMesh.scale.set(pulse, 1, pulse);
    }

    const lerpRate = Math.min(1, dt * 6.5);
    for (let i = 0; i < this.customerQueue.length; i++) {
      const c = this.customerQueue[i];
      const slot = QUEUE_COORDS[i];
      if (!c || !slot) continue;

      const dx = slot[0] - c.x;
      const dz = slot[1] - c.z;
      const dist = Math.hypot(dx, dz);
      const stepX = dx * lerpRate;
      const stepZ = dz * lerpRate;
      c.x += stepX;
      c.z += stepZ;
      const moveSpeed = dt > 1e-5 ? Math.hypot(stepX, stepZ) / dt : 0;

      const walkBounce =
        dist > 0.04
          ? Math.abs(Math.sin(elapsedSec * 12 + c.phase)) * 0.06
          : Math.sin(elapsedSec * 2.5 + c.phase) * 0.015;
      c.group.position.set(c.x, 0, c.z);
      c.bodyPivot.position.y = walkBounce;

      // 列先頭はカウンター方向 (0.0, 0.0)、後続は前の客の方を見る
      const lookX =
        i === 0 ? TRADING_STALL_POS_X - c.x : (QUEUE_COORDS[i - 1]?.[0] ?? 1.15) - c.x;
      const lookZ =
        i === 0 ? TRADING_STALL_POS_Z - c.z : (QUEUE_COORDS[i - 1]?.[1] ?? -0.15) - c.z;
      if (Math.hypot(lookX, lookZ) > 0.05) {
        c.group.rotation.y = Math.atan2(lookX, lookZ);
        c.hybridSprite?.setFacingDirection((lookX - lookZ) * Math.SQRT1_2);
      }
      c.hybridSprite?.updateActorMotion({
        dt,
        elapsedSec,
        speed: moveSpeed,
        maxSpeed: 2.6,
      });
    }

    // 喜びジャンプで退場する客
    if (this.departingCustomer && this.departingCustomer.active) {
      const dep = this.departingCustomer;
      dep.elapsed += dt;
      const t = dep.elapsed / dep.duration;
      if (t >= 1) {
        dep.active = false;
        dep.group.visible = false;
        dep.hybridSprite?.setVisible(false);
      } else {
        dep.x += dt * 1.45;
        dep.z += dt * 0.95;
        const hopY = Math.sin(t * Math.PI * 2) * 0.24;
        const depScale = Math.max(0.05, 1 - t * 0.45);
        const depSpriteActive = Boolean(dep.hybridSprite?.isSpriteActive());
        dep.group.position.set(dep.x, depSpriteActive ? 0 : Math.max(0, hopY), dep.z);
        dep.group.scale.setScalar(depSpriteActive ? 1 : depScale);
        dep.hybridSprite?.setFacingDirection((1.45 - 0.95) * Math.SQRT1_2);
        dep.hybridSprite?.setScaleMultiplier(depScale);
        dep.hybridSprite?.updateActorMotion({
          dt,
          elapsedSec,
          speed: 1.75,
          maxSpeed: 2.2,
        });
      }
    }

    // 先頭客の吹き出し上下揺れ
    const front = this.customerQueue[0];
    if (this.bubbleSprite && front) {
      this.bubbleSprite.position.set(
        front.x,
        1.65 + Math.sin(elapsedSec * 4.5) * 0.05,
        front.z
      );
    }
  }

  public dispose(): void {
    for (const hs of this.hybridSprites) {
      hs.dispose();
    }
    this.hybridSprites.length = 0;
    if (this.campfireStation) {
      this.campfireStation.dispose();
    }
    if (this.sawmillStation) {
      this.sawmillStation.dispose();
    }
    if (this.itemPool) {
      this.itemPool.dispose();
    }

    for (const im of this.instancedMeshes) {
      im.dispose();
    }
    this.instancedMeshes.length = 0;

    for (const g of this.geometries) {
      g.dispose();
    }
    this.geometries.length = 0;

    for (const m of this.ownedMaterials) {
      m.dispose();
    }
    this.ownedMaterials.length = 0;

    for (const t of this.textures) {
      t.dispose();
    }
    this.textures.length = 0;
  }
}
