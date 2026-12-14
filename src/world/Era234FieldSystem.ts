import * as THREE from 'three';
import type { AssetManager, HybridSpriteHandle } from '../core/AssetManager';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import type { EraConfig, EraId, ItemId } from '../types/game';
import { MultiItemInstancedPool } from './ItemStackRenderer';
import { ProcessorStation } from './ProcessorStation';
import { TOOL_ACTION_PROFILES, type ToolActionKind } from './ToolAction';

export interface EraResourceNode {
  id: number;
  kind: string;
  itemId: ItemId;
  toolKind: Exclude<ToolActionKind, 'none'>;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  reservedBy: number;
}

export interface EraPlayerActionTarget {
  kind: Exclude<ToolActionKind, 'none'>;
  node: EraResourceNode;
  x: number;
  z: number;
}

interface EraResourceNodeRuntime extends EraResourceNode {
  respawnDuration: number;
  respawnTimer: number;
  dropCount: number;
  value: number;
  rootGroup: THREE.Group;
  visualGroup: THREE.Group;
  hpBarGroup: THREE.Group;
  hpFillMesh: THREE.Mesh;
  hitShakeTimer: number;
  hitTiltX: number;
  hitTiltZ: number;
  flashTimer: number;
  popScale: number;
  animPhase: number;
  bodyMeshes: THREE.Mesh[];
  origMats: THREE.Material[];
  rippleMesh?: THREE.Mesh;
  bobPart?: THREE.Object3D;
  spinPart?: THREE.Object3D;
  hybridSprite: HybridSpriteHandle | null;
}

interface FieldParticle {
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

interface VendorCustomerRuntime {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  x: number;
  z: number;
  orderRemaining: number;
  phase: number;
  hybridSprite: HybridSpriteHandle | null;
}

interface DepartingBuyerRuntime {
  active: boolean;
  group: THREE.Group;
  x: number;
  z: number;
  elapsed: number;
  duration: number;
  hybridSprite: HybridSpriteHandle | null;
}

interface ShipmentDockRuntime {
  itemId: ItemId;
  capacity: number;
  loaded: number;
  departed: boolean;
  cycleTimer: number;
  cycleDuration: number;
  baseImmediateReward: number;
  departureBonusReward: number;
  dockPos: THREE.Vector3;
  vehicleHomeX: number;
  vehicleHomeY: number;
  vehicleHomeZ: number;
  vehicleGroup: THREE.Group;
  vehicleSprite: HybridSpriteHandle | null;
  cargoVisuals: THREE.Object3D[];
  trailMesh: THREE.Mesh | null;
  ringMesh: THREE.Mesh;
  badgeSprite: THREE.Sprite;
  badgeCanvas: HTMLCanvasElement;
  badgeTexture: THREE.CanvasTexture;
  badgePrefix: string;
  departedText: string;
  borderColor: string;
  steamTimer: number;
}

const SPARK_POOL_COUNT = 44;
const CHIP_POOL_COUNT = 52;
const PUFF_POOL_COUNT = 40;

const EDO_QUEUE_COORDS: readonly [number, number][] = [
  [1.2, -0.2],
  [2.0, -0.75],
  [2.8, -1.3],
  [3.6, -1.85],
];

const MEIJI_REIWA_QUEUE_COORDS: readonly [number, number][] = [
  [1.2, -0.2],
  [2.1, -0.8],
  [3.0, -1.4],
];

/**
 * 時代2（江戸）・時代3（明治）・時代4（令和）共通の
 * 「2ライン稼働（稼ぎ加工・販売・大口出荷 ＋ 建築資材加工）＆ 3D資源ノード採集」フィールドシステム。
 * - `era.id === 'jomon'` の場合は完全に無害な空システムとして振る舞う。
 * - ゼロアロケーション設計（InstancedMesh プール＋事前確保スクラッチ）と完全な dispose() を厳守。
 */
export class Era234FieldSystem {
  public readonly group = new THREE.Group();
  public readonly stations: ProcessorStation[] = [];
  public readonly vendorSpotPos: THREE.Vector3 | null = null;
  public readonly vendorAcceptedItems: readonly ItemId[] = [];
  public readonly shipmentDockPos: THREE.Vector3 | null = null;
  public readonly shipmentItemId: ItemId | null = null;

  private readonly eraId: EraId;
  private readonly activeEra: boolean;
  private readonly palette: ToonMaterialPalette;
  private readonly assetManager?: AssetManager;
  private readonly hybridSprites: HybridSpriteHandle[] = [];
  private readonly itemPool: MultiItemInstancedPool | null = null;

  private regrowMult = 1;
  private processSpeedMult = 1;

  private readonly nodes: EraResourceNodeRuntime[] = [];
  private readonly flashMat: THREE.MeshBasicMaterial | null = null;

  // パーティクルプール（火花・破片/水飛沫・蒸気/エネルギー玉）
  private sparkPool: THREE.InstancedMesh | null = null;
  private chipPool: THREE.InstancedMesh | null = null;
  private puffPool: THREE.InstancedMesh | null = null;
  private readonly sparks: FieldParticle[] = [];
  private readonly chips: FieldParticle[] = [];
  private readonly puffs: FieldParticle[] = [];

  // 接客・販売カウンター＆待機客
  private vendorStallSprite: HybridSpriteHandle | null = null;
  private vendorRingMesh: THREE.Mesh | null = null;
  private vendorQueueCoords: readonly [number, number][] = [];
  private readonly vendorCustomers: VendorCustomerRuntime[] = [];
  private departingBuyer: DepartingBuyerRuntime | null = null;
  private bubbleSprite: THREE.Sprite | null = null;
  private bubbleCanvas: HTMLCanvasElement | null = null;
  private bubbleTexture: THREE.CanvasTexture | null = null;
  private bubbleIcon = '🐟';
  private bubbleStrokeColor = '#c86418';
  private lastBubbleOrder = -1;
  private nextOrderSeed = 0;

  // 大口出荷ドック（北前船 / SL貨車 / 新幹線）
  private shipmentDock: ShipmentDockRuntime | null = null;

  private rngState = 1357924681;

  // 自前リソース追跡（dispose 用）
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly instancedMeshes: THREE.InstancedMesh[] = [];

  // 毎フレーム使い回すスクラッチ領域（GCスパイク防止）
  private readonly scratchObj = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly scratchTargetOut: EraPlayerActionTarget = {
    kind: 'pickaxe_mine',
    node: null as unknown as EraResourceNode,
    x: 0,
    z: 0,
  };

  constructor(era: EraConfig, palette: ToonMaterialPalette, assetManager?: AssetManager) {
    this.eraId = era.id;
    this.activeEra = era.id !== 'jomon';
    this.palette = palette;
    this.assetManager = assetManager;

    if (!this.activeEra) {
      return;
    }

    this.flashMat = this.basic('node_flash', { color: 0xffffff });
    this.itemPool = new MultiItemInstancedPool(palette, 96, era.cargoColor, true);
    this.group.add(this.itemPool.group);

    this.buildParticlePools();

    if (era.id === 'edo') {
      this.vendorSpotPos = new THREE.Vector3(-1.6, 0.04, 0.3);
      this.vendorAcceptedItems = ['fish'];
      this.shipmentDockPos = new THREE.Vector3(-7.8, 0.04, 15.0);
      this.shipmentItemId = 'katana';
      this.setupEdoField();
    } else if (era.id === 'meiji') {
      this.vendorSpotPos = new THREE.Vector3(-1.6, 0.04, 0.3);
      this.vendorAcceptedItems = ['raw_silk'];
      this.shipmentDockPos = new THREE.Vector3(-10.4, 0.04, 17.6);
      this.shipmentItemId = 'raw_silk';
      this.setupMeijiField();
    } else {
      this.vendorSpotPos = new THREE.Vector3(-1.6, 0.04, 0.3);
      this.vendorAcceptedItems = ['smart_ev', 'ai_chip'];
      this.shipmentDockPos = new THREE.Vector3(-10.4, 0.04, 20.2);
      this.shipmentItemId = 'smart_ev';
      this.setupReiwaField();
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private toon(
    key: string,
    color: number,
    emissive?: number,
    emissiveIntensity = 0
  ): THREE.MeshToonMaterial {
    return this.palette.toon(`e234_${this.eraId}_${key}`, color, emissive, emissiveIntensity);
  }

  private basic(
    key: string,
    params: THREE.MeshBasicMaterialParameters
  ): THREE.MeshBasicMaterial {
    return this.palette.basic(`e234_${this.eraId}_${key}`, params);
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

  /** 高解像度・約1.45倍拡大＋極太 #071018 縁取り＆ドロップシャドウ付き 3D ピルラベル */
  private createPillLabel(text: string, borderColor: string, width = 320): THREE.Sprite {
    const cw = Math.round(width * 1.45);
    const ch = 112;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    this.ownedMaterials.push(mat);

    this.drawPillCanvas(canvas, text, borderColor);
    tex.needsUpdate = true;

    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 13;
    // フィールドの文字情報を削減し、施設・ゾーンの常時日本語ラベルを非表示にする
    sprite.visible = false;
    return sprite;
  }

  private drawPillCanvas(canvas: HTMLCanvasElement, text: string, borderColor: string): void {
    const c = canvas.getContext('2d');
    if (!c) return;
    const cw = canvas.width;
    const ch = canvas.height;
    c.clearRect(0, 0, cw, ch);
    c.fillStyle = 'rgba(14, 22, 34, 0.95)';
    c.strokeStyle = borderColor;
    c.lineWidth = 7;
    c.beginPath();
    c.roundRect(10, 10, cw - 20, ch - 20, 42);
    c.fill();
    c.stroke();

    let size = 42;
    c.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
    const measured = c.measureText(text).width;
    if (measured > cw - 58) {
      size = Math.max(20, Math.floor((size * (cw - 58)) / measured));
      c.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.miterLimit = 2;
    c.shadowColor = 'rgba(0, 0, 0, 0.72)';
    c.shadowBlur = 7;
    c.shadowOffsetX = 0;
    c.shadowOffsetY = 3;
    c.strokeStyle = '#071018';
    c.lineWidth = 9;
    c.strokeText(text, cw / 2, ch / 2 + 1);
    c.shadowColor = 'transparent';
    c.fillStyle = '#ffffff';
    c.fillText(text, cw / 2, ch / 2 + 1);
  }

  // -------------------------------------------------------------------------
  // パーティクルプール（火花・破片・蒸気/水飛沫）
  // -------------------------------------------------------------------------
  private initParticlePool(
    count: number,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    list: FieldParticle[]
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

  private buildParticlePools(): void {
    const sparkColor = this.eraId === 'reiwa' ? 0x58f4ff : 0xfff078;
    const chipColor =
      this.eraId === 'edo' ? 0xa9b4c2 : this.eraId === 'meiji' ? 0x62a85a : 0xa972ff;
    const puffColor =
      this.eraId === 'edo' ? 0xd9f5ff : this.eraId === 'meiji' ? 0xf6f9fc : 0x68f4ff;

    this.sparkPool = this.initParticlePool(
      SPARK_POOL_COUNT,
      this.trackGeo(new THREE.OctahedronGeometry(0.09, 0)),
      this.basic('pt_spark', { color: sparkColor }),
      this.sparks
    );
    this.chipPool = this.initParticlePool(
      CHIP_POOL_COUNT,
      this.trackGeo(new THREE.BoxGeometry(0.095, 0.065, 0.095)),
      this.basic('pt_chip', { color: chipColor }),
      this.chips
    );
    this.puffPool = this.initParticlePool(
      PUFF_POOL_COUNT,
      this.trackGeo(new THREE.SphereGeometry(0.17, 8, 6)),
      this.basic('pt_puff', { color: puffColor }),
      this.puffs
    );
  }

  private spawnParticles(
    list: FieldParticle[],
    x: number,
    y: number,
    z: number,
    count: number,
    speedMin: number,
    speedMax: number,
    vyMin: number,
    vyMax: number,
    lifeMin: number,
    lifeMax: number
  ): void {
    let spawned = 0;
    for (let i = 0; i < list.length && spawned < count; i++) {
      const p = list[i];
      if (!p || p.active) continue;
      const angle = this.randRange(0, Math.PI * 2);
      const speed = this.randRange(speedMin, speedMax);
      p.active = true;
      p.x = x + this.randRange(-0.14, 0.14);
      p.y = y + this.randRange(0, 0.18);
      p.z = z + this.randRange(-0.14, 0.14);
      p.vx = Math.cos(angle) * speed;
      p.vy = this.randRange(vyMin, vyMax);
      p.vz = Math.sin(angle) * speed;
      p.age = 0;
      p.maxAge = this.randRange(lifeMin, lifeMax);
      p.scale = this.randRange(0.85, 1.35);
      p.rotSpeedX = this.randRange(6, 14);
      p.rotSpeedY = this.randRange(6, 14);
      spawned += 1;
    }
  }

  private updateParticlePool(
    pool: THREE.InstancedMesh | null,
    list: FieldParticle[],
    gravity: number,
    isPuff: boolean,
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
      const sc = isPuff
        ? p.scale * (0.5 + Math.sin(t * Math.PI) * 1.3) * (1 - t * 0.35)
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

  /** ノード共通の 3D 浮かぶ HP バー生成 */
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

    const bgMat = this.basic('hp_bg', { color: 0x14202b });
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
  // 資源ノード構築ヘルパー（全8種）
  // -------------------------------------------------------------------------
  private addResourceNode(
    kind: string,
    itemId: ItemId,
    toolKind: Exclude<ToolActionKind, 'none'>,
    x: number,
    z: number,
    maxHp: number,
    respawnDuration: number
  ): void {
    const id = this.nodes.length;
    const rootGroup = new THREE.Group();
    rootGroup.position.set(x, 0, z);
    const visualGroup = new THREE.Group();
    rootGroup.add(visualGroup);
    const fallbackGroup = new THREE.Group();
    visualGroup.add(fallbackGroup);

    const bodyMeshes: THREE.Mesh[] = [];
    const origMats: THREE.Material[] = [];
    const trackPart = (mesh: THREE.Mesh, flashable = true): THREE.Mesh => {
      fallbackGroup.add(mesh);
      if (flashable) {
        bodyMeshes.push(mesh);
        origMats.push(mesh.material as THREE.Material);
      }
      return mesh;
    };

    let rippleMesh: THREE.Mesh | undefined;
    let bobPart: THREE.Object3D | undefined;
    let spinPart: THREE.Object3D | undefined;
    let hpY = 1.35;
    let hpColor = 0x69f08c;

    if (kind === 'fishing_spot') {
      hpY = 1.25;
      hpColor = 0x4fc3f7;
      // 水面リング＆波紋＋跳ねる魚シルエット＋桟橋の杭
      const poolDiscGeo = this.trackGeo(new THREE.CircleGeometry(0.58, 20));
      poolDiscGeo.rotateX(-Math.PI / 2);
      const poolDisc = new THREE.Mesh(
        poolDiscGeo,
        this.basic('fish_pool', { color: 0x2699d6, transparent: true, opacity: 0.42, depthWrite: false })
      );
      poolDisc.position.y = 0.03;
      fallbackGroup.add(poolDisc);

      const rippleGeo = this.trackGeo(new THREE.RingGeometry(0.32, 0.42, 20));
      rippleGeo.rotateX(-Math.PI / 2);
      rippleMesh = new THREE.Mesh(
        rippleGeo,
        this.basic('fish_ripple', {
          color: 0xd9f6ff,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      rippleMesh.position.y = 0.045;
      fallbackGroup.add(rippleMesh);

      const post = trackPart(
        new THREE.Mesh(
          this.trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 0.52, 7)),
          this.toon('pier_post', 0x6e4726)
        )
      );
      post.position.set(0.42, 0.24, -0.34);
      post.castShadow = true;

      const fishPivot = new THREE.Group();
      fishPivot.position.set(0, 0.22, 0);
      fallbackGroup.add(fishPivot);
      const fishBody = new THREE.Mesh(
        this.trackGeo(new THREE.OctahedronGeometry(0.18, 1)),
        this.toon('fish_node', 0x3b9ee8, 0x104068, 0.2)
      );
      fishBody.scale.set(1.45, 0.55, 0.72);
      fishBody.castShadow = true;
      const fishTail = new THREE.Mesh(
        this.trackGeo(new THREE.ConeGeometry(0.11, 0.18, 4)),
        this.toon('fish_tail', 0x2268a8)
      );
      fishTail.rotation.z = -Math.PI / 2;
      fishTail.position.set(-0.24, 0, 0);
      fishPivot.add(fishBody, fishTail);
      bodyMeshes.push(fishBody, fishTail);
      origMats.push(fishBody.material as THREE.Material, fishTail.material as THREE.Material);
      bobPart = fishPivot;
    } else if (kind === 'iron_ore_vein') {
      hpY = 1.38;
      hpColor = 0xffa74d;
      const rockMat = this.toon('iron_rock', 0x4c5460);
      const darkRockMat = this.toon('iron_rock_dark', 0x363d47);
      const veinMat = this.toon('iron_vein', 0xd67e3e, 0x5c2c0e, 0.25);

      const main = trackPart(new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(0.46, 0)), rockMat));
      main.scale.set(1.18, 0.88, 1.04);
      main.position.set(0, 0.34, 0);
      main.rotation.set(0.2, id * 0.9, 0.15);
      main.castShadow = true;
      main.receiveShadow = true;

      const side = trackPart(new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.32, 0)), darkRockMat));
      side.position.set(0.32, 0.22, 0.18);
      side.rotation.set(0.4, id * 1.3, 0.2);
      side.castShadow = true;

      const nugGeo = this.trackGeo(new THREE.OctahedronGeometry(0.13, 0));
      const offsets: [number, number, number][] = [
        [-0.22, 0.48, 0.18],
        [0.18, 0.52, -0.14],
        [0.08, 0.32, 0.34],
      ];
      for (const [ox, oy, oz] of offsets) {
        const nug = trackPart(new THREE.Mesh(nugGeo, veinMat));
        nug.position.set(ox, oy, oz);
        nug.rotation.set(ox * 3, oz * 4, 0);
      }
    } else if (kind === 'charcoal_pile') {
      hpY = 1.28;
      hpColor = 0xff7043;
      const moundMat = this.toon('charcoal_mound', 0x2a272b);
      const billetMat = this.toon('charcoal_billet', 0x1d1b1f);
      const emberMat = this.toon('charcoal_ember', 0xff6b2b, 0xff4500, 0.75);

      const dome = trackPart(
        new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.24, 0.54, 0.48, 9)), moundMat)
      );
      dome.position.y = 0.24;
      dome.castShadow = true;
      dome.receiveShadow = true;

      const logGeo = this.trackGeo(new THREE.CylinderGeometry(0.065, 0.065, 0.44, 6));
      logGeo.rotateZ(Math.PI / 2);
      for (let k = 0; k < 3; k++) {
        const b = trackPart(new THREE.Mesh(logGeo, billetMat));
        b.position.set(0, 0.48 + (k === 2 ? 0.1 : 0), (k - 1) * 0.12);
        b.rotation.y = (k - 1) * 0.35;
        b.castShadow = true;
      }

      const emberGeo = this.trackGeo(new THREE.SphereGeometry(0.075, 7, 6));
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + 0.5;
        const em = trackPart(new THREE.Mesh(emberGeo, emberMat));
        em.position.set(Math.cos(a) * 0.34, 0.14, Math.sin(a) * 0.34);
      }
    } else if (kind === 'granite_boulder') {
      hpY = 1.42;
      hpColor = 0xd8e2ec;
      const paleMat = this.toon('granite_pale', 0xb6c0ca);
      const midMat = this.toon('granite_mid', 0x8994a0);

      const slab1 = trackPart(new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(0.48, 0)), paleMat));
      slab1.scale.set(1.22, 0.85, 0.96);
      slab1.position.set(-0.04, 0.36, 0);
      slab1.rotation.set(0.15, id * 0.8, 0.1);
      slab1.castShadow = true;
      slab1.receiveShadow = true;

      const slab2 = trackPart(new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.48, 0.34, 0.38)), midMat));
      slab2.position.set(0.26, 0.2, 0.18);
      slab2.rotation.set(0.12, 0.5, -0.18);
      slab2.castShadow = true;
    } else if (kind === 'mulberry_bush') {
      hpY = 1.42;
      hpColor = 0x76eb83;
      const trunkMat = this.toon('mulb_trunk', 0x6b4728);
      const leafMat1 = this.toon('mulb_leaf1', 0x3b9646);
      const leafMat2 = this.toon('mulb_leaf2', 0x57b859);
      const cocoonMat = this.toon('mulb_cocoon', 0xfffaf0, 0xfff3d4, 0.25);

      const stem = trackPart(
        new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.08, 0.12, 0.34, 7)), trunkMat)
      );
      stem.position.y = 0.17;
      stem.castShadow = true;

      const bush1 = trackPart(new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(0.44, 0)), leafMat1));
      bush1.scale.set(1.15, 0.85, 1.15);
      bush1.position.set(0, 0.52, 0);
      bush1.castShadow = true;

      const bush2 = trackPart(new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(0.32, 0)), leafMat2));
      bush2.position.set(0.18, 0.72, -0.1);
      bush2.castShadow = true;

      const cocGeo = this.trackGeo(new THREE.SphereGeometry(0.09, 8, 7));
      cocGeo.scale(1.3, 0.85, 0.85);
      const cPos: [number, number, number][] = [
        [-0.28, 0.62, 0.24],
        [0.24, 0.56, 0.28],
        [0.02, 0.86, 0.18],
        [-0.18, 0.74, -0.22],
      ];
      for (const [cx, cy, cz] of cPos) {
        const coc = trackPart(new THREE.Mesh(cocGeo, cocoonMat));
        coc.position.set(cx, cy, cz);
        coc.rotation.y = cx * 4;
      }
    } else if (kind === 'coal_vein') {
      hpY = 1.38;
      hpColor = 0x90a4ae;
      const coalMat = this.toon('coal_body', 0x1d222b, 0x0e131b, 0.25);
      const sheenMat = this.toon('coal_sheen', 0x3b4657);

      const base = trackPart(new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(0.46, 0)), coalMat));
      base.scale.set(1.2, 0.82, 1.05);
      base.position.set(0, 0.32, 0);
      base.rotation.set(0.25, id * 1.1, 0.1);
      base.castShadow = true;
      base.receiveShadow = true;

      const shardGeo = this.trackGeo(new THREE.OctahedronGeometry(0.22, 0));
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + 0.3;
        const shard = trackPart(new THREE.Mesh(shardGeo, k === 0 ? sheenMat : coalMat));
        shard.scale.set(0.85, 1.35, 0.85);
        shard.position.set(Math.cos(a) * 0.26, 0.44, Math.sin(a) * 0.26);
        shard.rotation.set(0.2, a, 0.25);
        shard.castShadow = true;
      }
    } else if (kind === 'rare_metal_crystal') {
      hpY = 1.56;
      hpColor = 0x52f2ff;
      const pedMat = this.toon('crys_ped', 0x273244);
      const crysCyan = this.toon('crys_cyan', 0x3ce8ff, 0x16b8ff, 0.65);
      const crysViolet = this.toon('crys_violet', 0x9e5cff, 0x7a32ff, 0.6);

      const ped = trackPart(
        new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.44, 0.54, 0.18, 6)), pedMat)
      );
      ped.position.y = 0.09;
      ped.receiveShadow = true;

      const mainSpire = trackPart(
        new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.22, 0.92, 6)), crysCyan)
      );
      mainSpire.position.set(0, 0.62, 0);
      mainSpire.castShadow = true;

      const sideGeo = this.trackGeo(new THREE.ConeGeometry(0.14, 0.64, 5));
      const spOffsets: [number, number, number, number][] = [
        [0.24, 0.42, 0.12, -0.32],
        [-0.24, 0.4, 0.16, 0.34],
        [0.04, 0.44, -0.24, 0.22],
      ];
      for (let k = 0; k < spOffsets.length; k++) {
        const o = spOffsets[k];
        if (!o) continue;
        const s = trackPart(new THREE.Mesh(sideGeo, k % 2 === 0 ? crysViolet : crysCyan));
        s.position.set(o[0], o[1], o[2]);
        s.rotation.z = o[3];
        s.rotation.x = k === 2 ? -0.3 : 0.12;
        s.castShadow = true;
      }
      bobPart = mainSpire;
    } else {
      // energy_generator
      hpY = 1.62;
      hpColor = 0x36ff9f;
      const baseMat = this.toon('en_base', 0x263547);
      const trimMat = this.toon('en_trim', 0xdde7f2);
      const coreMat = this.toon('en_core', 0x2eff9b, 0x18e07c, 0.8);

      const base = trackPart(
        new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.38, 0.48, 0.24, 8)), baseMat)
      );
      base.position.y = 0.12;
      base.castShadow = true;

      const pillar = trackPart(
        new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.56, 8)), trimMat)
      );
      pillar.position.y = 0.48;
      pillar.castShadow = true;

      const corePivot = new THREE.Group();
      corePivot.position.set(0, 0.94, 0);
      fallbackGroup.add(corePivot);

      const core = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.24, 0)), coreMat);
      core.castShadow = true;
      const ring = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(0.32, 0.036, 6, 16)),
        this.toon('en_ring', 0x3ce8ff, 0x22ccff, 0.55)
      );
      ring.rotation.x = Math.PI / 2;
      corePivot.add(core, ring);
      bodyMeshes.push(core, ring);
      origMats.push(core.material as THREE.Material, ring.material as THREE.Material);
      spinPart = corePivot;
    }

    const nodeSprite =
      this.assetManager?.attachHybridSprite({
        parent: rootGroup,
        fallbackObj: visualGroup,
        era: this.eraId,
        id: `node_${kind}`,
        width: kind === 'mulberry_bush' ? 1.65 : 1.42,
        height: kind === 'mulberry_bush' ? 1.65 : 1.42,
        shadowRadius: 0.48,
        category: kind === 'mulberry_bush' ? 'tree' : 'node',
      }) ?? null;
    if (nodeSprite) this.hybridSprites.push(nodeSprite);

    const { hpBarGroup, hpFillMesh } = this.createHpBar(0.84, `hp_${kind}`, hpColor);
    hpBarGroup.position.set(0, hpY, 0);
    rootGroup.add(hpBarGroup);
    this.group.add(rootGroup);

    this.nodes.push({
      id,
      kind,
      itemId,
      toolKind,
      x,
      z,
      hp: maxHp,
      maxHp,
      alive: true,
      reservedBy: -1,
      respawnDuration,
      respawnTimer: 0,
      dropCount: 2,
      value: 1,
      rootGroup,
      visualGroup,
      hpBarGroup,
      hpFillMesh,
      hitShakeTimer: 0,
      hitTiltX: 0,
      hitTiltZ: 0,
      flashTimer: 0,
      popScale: 1,
      animPhase: id * 1.15,
      bodyMeshes,
      origMats,
      rippleMesh,
      bobPart,
      spinPart,
      hybridSprite: nodeSprite,
    });
  }

  // -------------------------------------------------------------------------
  // 時代2（江戸）セットアップ
  // -------------------------------------------------------------------------
  private setupEdoField(): void {
    // 1. 採集ノード
    const fishCoords: readonly [number, number][] = [
      [-15.8, 5.4],
      [-14.0, 7.6],
      [-16.2, 9.8],
      [-13.8, 11.4],
      [-16.0, 12.6],
      [-12.6, 8.8],
    ];
    for (const [x, z] of fishCoords) {
      this.addResourceNode('fishing_spot', 'fish', 'fishing_rod', x, z, 2, 3.0);
    }

    const ironCoords: readonly [number, number][] = [
      [-16.0, -15.5],
      [-13.2, -15.2],
      [-10.4, -14.8],
      [-15.8, -11.5],
      [-12.8, -11.0],
      [-10.2, -10.2],
    ];
    for (const [x, z] of ironCoords) {
      this.addResourceNode('iron_ore_vein', 'iron_ore', 'pickaxe_mine', x, z, 3, 3.5);
    }

    const charcoalCoords: readonly [number, number][] = [
      [-7.4, -15.5],
      [-4.8, -15.2],
      [-7.2, -12.0],
      [-4.6, -11.4],
      [-6.0, -9.2],
    ];
    for (const [x, z] of charcoalCoords) {
      this.addResourceNode('charcoal_pile', 'charcoal', 'pickaxe_mine', x, z, 2, 3.0);
    }

    const stoneCoords: readonly [number, number][] = [
      [9.5, -15.5],
      [12.6, -15.2],
      [15.8, -14.8],
      [9.8, -11.4],
      [13.0, -11.0],
      [16.0, -10.4],
    ];
    for (const [x, z] of stoneCoords) {
      this.addResourceNode('granite_boulder', 'raw_stone', 'pickaxe_mine', x, z, 3, 3.5);
    }

    // 2. 加工ステーション（鍛冶屋・瓦窯）
    const blacksmith = new ProcessorStation(
      {
        id: 'edo_blacksmith',
        name: '鍛冶屋',
        inputItem: 'iron_ore',
        secondaryInputItem: 'charcoal',
        outputItem: 'katana',
        processDuration: 1.0,
        maxInputStack: 14,
        maxOutputStack: 16,
        inputZonePos: new THREE.Vector3(-10.4, 0.04, -3.2),
        secondaryInputZonePos: new THREE.Vector3(-14.0, 0.04, 0.8),
        stationPos: new THREE.Vector3(-10.4, 0, 0.0),
        outputZonePos: new THREE.Vector3(-9.6, 0.04, 3.0),
        inputLabel: '📥 ⛏️ 鉄鉱石',
        secondaryInputLabel: '📥 🔥 木炭',
        outputLabel: '📤 ⚔️ 日本刀',
        visualKind: 'blacksmith',
      },
      this.palette,
      this.eraId,
      this.assetManager
    );
    const kiln = new ProcessorStation(
      {
        id: 'edo_kiln',
        name: '瓦窯',
        inputItem: 'raw_stone',
        outputItem: 'roof_tile',
        processDuration: 0.95,
        maxInputStack: 14,
        maxOutputStack: 24,
        inputZonePos: new THREE.Vector3(13.0, 0.04, -3.0),
        stationPos: new THREE.Vector3(13.0, 0, 0.0),
        outputZonePos: new THREE.Vector3(13.0, 0.04, 3.2),
        inputLabel: '📥 🪨 原石',
        outputLabel: '📤 🏯 瓦ストック',
        visualKind: 'kiln',
        outputCols: 3,
        outputRows: 2,
      },
      this.palette,
      this.eraId,
      this.assetManager
    );
    this.stations.push(blacksmith, kiln);
    this.group.add(blacksmith.group, kiln.group);

    // 3. 寿司屋台（接客販売）
    this.buildEdoSushiStall();

    // 4. 北前船 大口出荷桟橋
    this.buildEdoShipmentDock();
  }

  private buildEdoSushiStall(): void {
    const stall = new THREE.Group();
    stall.position.set(0, 0, 0);
    this.group.add(stall);
    const stallFallback = new THREE.Group();
    stall.add(stallFallback);

    const cedarMat = this.toon('sushi_cedar', 0xd8a86a);
    const darkWood = this.toon('sushi_dark', 0x5b3920);
    const norenMat = this.toon('sushi_noren', 0x204a87);
    const tileRoofMat = this.toon('sushi_roof', 0x3b444f);

    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.48, 0.5, 1.32)), darkWood);
    base.position.set(0, 0.25, 0);
    base.castShadow = true;
    stallFallback.add(base);

    const counter = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.62, 0.08, 1.44)), cedarMat);
    counter.position.set(0, 0.54, 0);
    counter.castShadow = true;
    stallFallback.add(counter);

    // 寿司ネタ台（白飯＋赤いマグロ・サーモン風トッピング）
    const tray = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.05, 0.68)), cedarMat);
    tray.position.set(0.06, 0.6, 0);
    stallFallback.add(tray);
    const riceMat = this.toon('sushi_rice', 0xfaf7ee);
    const tunaMat = this.toon('sushi_tuna', 0xe2473b);
    const sushiGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.05, 0.09));
    for (let i = -2; i <= 2; i++) {
      const r = new THREE.Mesh(sushiGeo, riceMat);
      r.position.set(0.06, 0.65, i * 0.12);
      const t = new THREE.Mesh(sushiGeo, tunaMat);
      t.scale.set(1.06, 0.48, 1.06);
      t.position.set(0.06, 0.685, i * 0.12);
      stallFallback.add(r, t);
    }

    // 柱＋瓦屋根＋藍色の暖簾（のれん）
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.045, 0.05, 1.42, 7));
    for (const pz of [-0.62, 0.62]) {
      const p = new THREE.Mesh(postGeo, darkWood);
      p.position.set(-0.08, 0.71, pz);
      p.castShadow = true;
      stallFallback.add(p);
    }
    const roof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.02, 0.14, 1.62)), tileRoofMat);
    roof.position.set(0, 1.48, 0);
    roof.rotation.z = -0.15;
    roof.castShadow = true;
    stallFallback.add(roof);

    const norenGeo = this.trackGeo(new THREE.BoxGeometry(0.04, 0.34, 0.28));
    for (let i = 0; i < 4; i++) {
      const n = new THREE.Mesh(norenGeo, norenMat);
      n.position.set(0.32, 1.24, -0.48 + i * 0.32);
      stallFallback.add(n);
    }

    const sushiSprite =
      this.assetManager?.attachHybridSprite({
        parent: stall,
        fallbackObj: stallFallback,
        era: this.eraId,
        id: 'edo_sushi',
        width: 2.55,
        height: 2.4,
        shadowRadius: 0.85,
        category: 'building',
      }) ?? null;
    this.vendorStallSprite = sushiSprite;
    if (sushiSprite) this.hybridSprites.push(sushiSprite);

    const sign = this.createPillLabel('🍣 寿司屋台', '#ffe066', 290);
    sign.scale.set(2.2, 0.58, 1);
    sign.position.set(0, 2.45, 0);
    this.group.add(sign);

    this.buildVendorZoneAndQueue(
      '🍣 接客販売',
      '#ffe066',
      0xffe066,
      '🐟',
      '#c86418',
      EDO_QUEUE_COORDS,
      'edo'
    );
  }

  private buildEdoShipmentDock(): void {
    const dockPos = this.shipmentDockPos!;
    const vehicleHomeX = -7.8;
    const vehicleHomeY = -0.28;
    const vehicleHomeZ = 18.8;

    const ship = new THREE.Group();
    ship.position.set(vehicleHomeX, vehicleHomeY, vehicleHomeZ);
    this.group.add(ship);
    const shipFallback = new THREE.Group();
    ship.add(shipFallback);

    const hullMat = this.toon('ship_hull', 0x6f4627);
    const deckMat = this.toon('ship_deck', 0xb6844b);
    const sailMat = this.toon('ship_sail', 0xf9f5eb);
    const flagMat = this.toon('ship_flag', 0xc9352b);

    const hull = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.45, 0.56, 3.3)), hullMat);
    hull.position.y = 0.2;
    hull.castShadow = true;
    const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.3, 0.1, 3.0)), deckMat);
    deck.position.y = 0.5;
    const bow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.76, 1.05, 4)), hullMat);
    bow.rotation.x = Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.position.set(0, 0.24, 2.15);
    const mast = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 2.9, 7)), hullMat);
    mast.position.set(0, 1.85, -0.1);
    const sail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.95, 1.8, 0.08)), sailMat);
    sail.position.set(0, 1.95, 0.02);
    sail.castShadow = true;
    const flag = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.55, 0.28, 0.03)), flagMat);
    flag.position.set(0.32, 3.15, -0.1);
    shipFallback.add(hull, deck, bow, mast, sail, flag);

    const shipSprite =
      this.assetManager?.attachHybridSprite({
        parent: ship,
        fallbackObj: shipFallback,
        era: this.eraId,
        id: 'vehicle_kitamaebune',
        width: 3.6,
        height: 3.4,
        shadowRadius: 1.15,
      }) ?? null;
    if (shipSprite) this.hybridSprites.push(shipSprite);

    // 積載済み刀箱ビジュアル（最大4個）
    const cargoVisuals: THREE.Object3D[] = [];
    const crateGeo = this.trackGeo(new THREE.BoxGeometry(0.48, 0.24, 0.36));
    const crateMat = this.toon('ship_crate', 0xdde6ee, 0x3b4859, 0.2);
    const cargoOffsets: [number, number, number][] = [
      [-0.32, 0.68, 0.72],
      [0.32, 0.68, 0.72],
      [-0.32, 0.68, 1.18],
      [0.32, 0.68, 1.18],
    ];
    for (const [cx, cy, cz] of cargoOffsets) {
      const c = new THREE.Mesh(crateGeo, crateMat);
      c.position.set(cx, cy, cz);
      c.visible = false;
      ship.add(c);
      cargoVisuals.push(c);
    }

    this.initShipmentDockRuntime({
      itemId: 'katana',
      capacity: 4,
      baseImmediateReward: 6,
      departureBonusReward: 48,
      dockPos,
      vehicleHomeX,
      vehicleHomeY,
      vehicleHomeZ,
      vehicleGroup: ship,
      vehicleSprite: shipSprite,
      cargoVisuals,
      trailMesh: null,
      badgePrefix: '⛵ 北前船 ⚔️',
      departedText: '⛵ 北前船 出航中…',
      borderColor: '#ffd54f',
      ringColor: 0xffc83d,
    });
  }

  // -------------------------------------------------------------------------
  // 時代3（明治）セットアップ
  // -------------------------------------------------------------------------
  private setupMeijiField(): void {
    const mulberryCoords: readonly [number, number][] = [
      [-18.5, -18.0],
      [-15.0, -18.2],
      [-11.5, -17.6],
      [-18.2, -14.2],
      [-14.6, -13.8],
      [-11.2, -13.4],
      [-14.8, -10.0],
    ];
    for (const [x, z] of mulberryCoords) {
      this.addResourceNode('mulberry_bush', 'cocoon', 'sickle_harvest', x, z, 2, 3.0);
    }

    const coalCoords: readonly [number, number][] = [
      [-4.2, -18.2],
      [0.0, -18.4],
      [4.2, -18.0],
      [-3.8, -14.5],
      [0.4, -14.8],
      [4.0, -14.2],
    ];
    for (const [x, z] of coalCoords) {
      this.addResourceNode('coal_vein', 'coal', 'pickaxe_mine', x, z, 3, 3.2);
    }

    const ironCoords: readonly [number, number][] = [
      [11.8, -18.0],
      [15.2, -18.2],
      [18.4, -17.6],
      [12.0, -14.0],
      [15.4, -13.6],
      [18.2, -10.4],
    ];
    for (const [x, z] of ironCoords) {
      this.addResourceNode('iron_ore_vein', 'iron_ore', 'pickaxe_mine', x, z, 3, 3.5);
    }

    const silkMill = new ProcessorStation(
      {
        id: 'meiji_silk_mill',
        name: '赤レンガ製糸場',
        inputItem: 'cocoon',
        secondaryInputItem: 'coal',
        outputItem: 'raw_silk',
        processDuration: 1.0,
        maxInputStack: 14,
        maxOutputStack: 16,
        inputZonePos: new THREE.Vector3(-13.0, 0.04, -3.2),
        secondaryInputZonePos: new THREE.Vector3(-16.8, 0.04, 0.8),
        stationPos: new THREE.Vector3(-13.0, 0, 0.0),
        outputZonePos: new THREE.Vector3(-12.2, 0.04, 3.2),
        inputLabel: '📥 🐛 繭',
        secondaryInputLabel: '📥 🪨 石炭',
        outputLabel: '📤 🧵 生糸',
        visualKind: 'silk_factory',
      },
      this.palette,
      this.eraId,
      this.assetManager
    );

    const furnace = new ProcessorStation(
      {
        id: 'meiji_furnace',
        name: '溶鉱炉・レンガ窯',
        inputItem: 'iron_ore',
        secondaryInputItem: 'coal',
        outputItem: 'brick_steel',
        processDuration: 0.95,
        maxInputStack: 14,
        maxOutputStack: 24,
        inputZonePos: new THREE.Vector3(13.0, 0.04, -3.2),
        secondaryInputZonePos: new THREE.Vector3(16.0, 0.04, 0.0),
        stationPos: new THREE.Vector3(13.0, 0, 0.0),
        outputZonePos: new THREE.Vector3(13.0, 0.04, 3.4),
        inputLabel: '📥 ⛏️ 鉄鉱石',
        secondaryInputLabel: '📥 🪨 石炭',
        outputLabel: '📤 🧱 レンガ・鋼鉄',
        visualKind: 'blast_furnace',
        outputCols: 3,
        outputRows: 2,
      },
      this.palette,
      this.eraId,
      this.assetManager
    );

    this.stations.push(silkMill, furnace);
    this.group.add(silkMill.group, furnace.group);

    this.buildMeijiExchangeCounter();
    this.buildMeijiSlDock();
  }

  private buildMeijiExchangeCounter(): void {
    const kiosk = new THREE.Group();
    kiosk.position.set(0, 0, 0);
    this.group.add(kiosk);
    const kioskFallback = new THREE.Group();
    kiosk.add(kioskFallback);

    const brickMat = this.toon('ex_brick', 0xb85242);
    const stoneMat = this.toon('ex_stone', 0xe5dfd2);
    const roofMat = this.toon('ex_roof', 0x354b60);
    const goldMat = this.toon('ex_gold', 0xe5be4a);

    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.68, 0.62, 1.45)), brickMat);
    base.position.set(0, 0.31, 0);
    base.castShadow = true;
    kioskFallback.add(base);

    const ledge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.78, 0.1, 1.56)), stoneMat);
    ledge.position.set(0, 0.64, 0);
    kioskFallback.add(ledge);

    const colGeo = this.trackGeo(new THREE.CylinderGeometry(0.065, 0.07, 1.0, 8));
    for (const cz of [-0.62, 0.62]) {
      const col = new THREE.Mesh(colGeo, stoneMat);
      col.position.set(0, 1.16, cz);
      col.castShadow = true;
      kioskFallback.add(col);
    }

    const pediment = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.88, 0.24, 1.66)), roofMat);
    pediment.position.set(0, 1.72, 0);
    pediment.castShadow = true;
    kioskFallback.add(pediment);

    const emblem = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 12)), goldMat);
    emblem.rotation.z = Math.PI / 2;
    emblem.position.set(0.44, 1.72, 0);
    kioskFallback.add(emblem);

    const bankSprite =
      this.assetManager?.attachHybridSprite({
        parent: kiosk,
        fallbackObj: kioskFallback,
        era: this.eraId,
        id: 'meiji_bank',
        width: 2.6,
        height: 2.45,
        shadowRadius: 0.88,
        category: 'building',
      }) ?? null;
    this.vendorStallSprite = bankSprite;
    if (bankSprite) this.hybridSprites.push(bankSprite);

    const sign = this.createPillLabel('🏛️ 中央取引所', '#ffd54f', 320);
    sign.scale.set(2.35, 0.59, 1);
    sign.position.set(0, 2.55, 0);
    this.group.add(sign);

    this.buildVendorZoneAndQueue(
      '🧵 生糸売却',
      '#ffd54f',
      0xffd54f,
      '🧵',
      '#a84738',
      MEIJI_REIWA_QUEUE_COORDS,
      'meiji'
    );
  }

  private buildMeijiSlDock(): void {
    const dockPos = this.shipmentDockPos!;
    const vehicleHomeX = -10.4;
    const vehicleHomeY = 0.0;
    const vehicleHomeZ = 21.0;

    // プラットフォーム上の線路（ホーム東側へ伸びる）
    const railMat = this.toon('dock_sl_rail', 0x9fa8b4);
    const sleeperMat = this.toon('dock_sl_sleeper', 0x5c3e24);
    const railGeo = this.trackGeo(new THREE.BoxGeometry(28, 0.08, 0.09));
    for (const rz of [-0.42, 0.42]) {
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(vehicleHomeX + 6, 0.04, vehicleHomeZ + rz);
      this.group.add(rail);
    }
    const sleeperGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.05, 1.2));
    for (let sx = -6; sx <= 18; sx += 0.9) {
      const sl = new THREE.Mesh(sleeperGeo, sleeperMat);
      sl.position.set(vehicleHomeX + sx, 0.02, vehicleHomeZ);
      this.group.add(sl);
    }

    const train = new THREE.Group();
    train.position.set(vehicleHomeX, vehicleHomeY, vehicleHomeZ);
    this.group.add(train);
    const trainFallback = new THREE.Group();
    train.add(trainFallback);

    const blackMat = this.toon('dock_sl_black', 0x20242c);
    const brassMat = this.toon('dock_sl_brass', 0xe2b84a);
    const cabMat = this.toon('dock_sl_cab', 0xa83e32);
    const wagonMat = this.toon('dock_sl_wagon', 0x6e472b);

    // 機関車（+X が進行方向）
    const boilerGeo = this.trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 1.9, 12));
    boilerGeo.rotateZ(Math.PI / 2);
    const boiler = new THREE.Mesh(boilerGeo, blackMat);
    boiler.position.set(1.2, 0.72, 0);
    boiler.castShadow = true;

    const bandGeo = this.trackGeo(new THREE.CylinderGeometry(0.44, 0.44, 0.09, 12));
    bandGeo.rotateZ(Math.PI / 2);
    const band = new THREE.Mesh(bandGeo, brassMat);
    band.position.set(1.5, 0.72, 0);

    const chimney = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.13, 0.19, 0.56, 8)), blackMat);
    chimney.position.set(1.85, 1.32, 0);
    chimney.castShadow = true;

    const cab = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.95, 1.05, 0.96)), cabMat);
    cab.position.set(0.05, 0.9, 0);
    cab.castShadow = true;

    // 貨車
    const wagon = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.15, 0.56, 0.98)), wagonMat);
    wagon.position.set(-1.75, 0.54, 0);
    wagon.castShadow = true;

    const wheelGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 10));
    wheelGeo.rotateX(Math.PI / 2);
    const wheelMat = this.toon('dock_sl_wheel', 0xc9352b);
    for (const wx of [1.75, 0.95, 0.1, -1.15, -2.35]) {
      for (const wz of [-0.48, 0.48]) {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(wx, 0.24, wz);
        trainFallback.add(w);
      }
    }

    trainFallback.add(boiler, band, chimney, cab, wagon);

    const slSprite =
      this.assetManager?.attachHybridSprite({
        parent: train,
        fallbackObj: trainFallback,
        era: this.eraId,
        id: 'vehicle_steam_locomotive',
        width: 4.2,
        height: 2.4,
        shadowRadius: 1.0,
      }) ?? null;
    if (slSprite) this.hybridSprites.push(slSprite);

    // 貨車上の生糸クレート（最大4個）
    const cargoVisuals: THREE.Object3D[] = [];
    const silkGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.3, 0.42));
    const silkMat = this.toon('dock_sl_silk', 0xf7ebd2);
    for (let i = 0; i < 4; i++) {
      const box = new THREE.Mesh(silkGeo, silkMat);
      box.position.set(-2.42 + i * 0.45, 0.95, 0);
      box.visible = false;
      train.add(box);
      cargoVisuals.push(box);
    }

    this.initShipmentDockRuntime({
      itemId: 'raw_silk',
      capacity: 4,
      baseImmediateReward: 14,
      departureBonusReward: 120,
      dockPos,
      vehicleHomeX,
      vehicleHomeY,
      vehicleHomeZ,
      vehicleGroup: train,
      vehicleSprite: slSprite,
      cargoVisuals,
      trailMesh: null,
      badgePrefix: '🚂 SL貨車 🧵',
      departedText: '🚂 SL貨車 発車中…',
      borderColor: '#ffca4b',
      ringColor: 0xffba3b,
    });
  }

  // -------------------------------------------------------------------------
  // 時代4（令和）セットアップ
  // -------------------------------------------------------------------------
  private setupReiwaField(): void {
    const rareMetalCoords: readonly [number, number][] = [
      [-20.8, -20.5],
      [-17.0, -20.8],
      [-13.0, -20.0],
      [-20.5, -16.2],
      [-16.6, -15.8],
      [-12.6, -15.4],
      [-16.8, -12.0],
    ];
    for (const [x, z] of rareMetalCoords) {
      this.addResourceNode('rare_metal_crystal', 'rare_metal', 'laser_beam', x, z, 3, 3.0);
    }

    const energyCoords: readonly [number, number][] = [
      [11.5, -20.5],
      [15.5, -20.8],
      [19.5, -20.2],
      [11.8, -16.0],
      [15.8, -15.6],
      [19.6, -12.5],
    ];
    for (const [x, z] of energyCoords) {
      this.addResourceNode('energy_generator', 'energy_cell', 'laser_beam', x, z, 2, 3.0);
    }

    const semicon = new ProcessorStation(
      {
        id: 'reiwa_semicon',
        name: '半導体工場',
        inputItem: 'rare_metal',
        outputItem: 'ai_chip',
        processDuration: 0.9,
        maxInputStack: 14,
        maxOutputStack: 18,
        inputZonePos: new THREE.Vector3(-15.6, 0.04, -5.8),
        stationPos: new THREE.Vector3(-15.6, 0, -2.6),
        outputZonePos: new THREE.Vector3(-15.6, 0.04, 0.6),
        inputLabel: '📥 💎 レアメタル',
        outputLabel: '📤 🖥️ AIチップ',
        visualKind: 'semicon_fab',
      },
      this.palette,
      this.eraId,
      this.assetManager
    );

    const robotLine = new ProcessorStation(
      {
        id: 'reiwa_robot_line',
        name: 'ロボット組立ライン',
        inputItem: 'ai_chip',
        outputItem: 'smart_ev',
        processDuration: 0.95,
        maxInputStack: 14,
        maxOutputStack: 18,
        inputZonePos: new THREE.Vector3(-13.0, 0.04, 7.2),
        stationPos: new THREE.Vector3(-13.0, 0, 10.4),
        outputZonePos: new THREE.Vector3(-10.4, 0.04, 13.4),
        inputLabel: '📥 🖥️ AIチップ',
        outputLabel: '📤 🚗 家電・EV',
        visualKind: 'robot_line',
      },
      this.palette,
      this.eraId,
      this.assetManager
    );

    const hightechFab = new ProcessorStation(
      {
        id: 'reiwa_hightech_fab',
        name: 'ハイテク加工機',
        inputItem: 'rare_metal',
        secondaryInputItem: 'energy_cell',
        outputItem: 'precision_unit',
        processDuration: 0.95,
        maxInputStack: 14,
        maxOutputStack: 24,
        inputZonePos: new THREE.Vector3(15.6, 0.04, -3.2),
        secondaryInputZonePos: new THREE.Vector3(18.6, 0.04, 0.0),
        stationPos: new THREE.Vector3(15.6, 0, 0.0),
        outputZonePos: new THREE.Vector3(15.6, 0.04, 3.4),
        inputLabel: '📥 💎 レアメタル',
        secondaryInputLabel: '📥 🔋 エネルギー',
        outputLabel: '📤 ⚙️ 精密ユニット',
        visualKind: 'hightech_fab',
        outputCols: 3,
        outputRows: 2,
      },
      this.palette,
      this.eraId,
      this.assetManager
    );

    this.stations.push(semicon, robotLine, hightechFab);
    this.group.add(semicon.group, robotLine.group, hightechFab.group);

    this.buildReiwaVendingStreet();
    this.buildReiwaShinkansenDock();
  }

  private buildReiwaVendingStreet(): void {
    const street = new THREE.Group();
    street.position.set(0, 0, 0);
    this.group.add(street);
    const streetFallback = new THREE.Group();
    street.add(streetFallback);

    const bodyGeo = this.trackGeo(new THREE.BoxGeometry(0.56, 1.38, 0.56));
    const screenGeo = this.trackGeo(new THREE.BoxGeometry(0.05, 0.68, 0.42));
    const slotGeo = this.trackGeo(new THREE.BoxGeometry(0.06, 0.18, 0.36));

    const colors = [0x1c7be8, 0xe84855, 0x16b892];
    const glowColors = [0x6cf2ff, 0xffd166, 0x5cffb5];
    const slotMat = this.toon('vm_slot', 0x182230);

    for (let i = 0; i < 3; i++) {
      const zOff = (i - 1) * 0.66;
      const body = new THREE.Mesh(bodyGeo, this.toon(`vm_body_${i}`, colors[i] ?? 0x1c7be8));
      body.position.set(0, 0.69, zOff);
      body.castShadow = true;

      const screen = new THREE.Mesh(
        screenGeo,
        this.basic(`vm_screen_${i}`, { color: glowColors[i] ?? 0x6cf2ff })
      );
      screen.position.set(0.28, 0.9, zOff);

      const slot = new THREE.Mesh(slotGeo, slotMat);
      slot.position.set(0.28, 0.32, zOff);

      streetFallback.add(body, screen, slot);
    }

    const canopy = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.95, 0.08, 2.2)),
      this.toon('vm_canopy', 0xdde8f5, 0x22a8ff, 0.35)
    );
    canopy.position.set(0.05, 1.56, 0);
    streetFallback.add(canopy);

    const vendSprite =
      this.assetManager?.attachHybridSprite({
        parent: street,
        fallbackObj: streetFallback,
        era: this.eraId,
        id: 'reiwa_vending',
        width: 2.65,
        height: 2.4,
        shadowRadius: 0.88,
        category: 'building',
      }) ?? null;
    this.vendorStallSprite = vendSprite;
    if (vendSprite) this.hybridSprites.push(vendSprite);

    const sign = this.createPillLabel('🥤 自販機ストリート', '#48f0ff', 350);
    sign.scale.set(2.5, 0.6, 1);
    sign.position.set(0, 2.55, 0);
    this.group.add(sign);

    this.buildVendorZoneAndQueue(
      '🥤 自販機補充',
      '#48f0ff',
      0x48f0ff,
      '🚗',
      '#1e90ff',
      MEIJI_REIWA_QUEUE_COORDS,
      'reiwa'
    );
  }

  private buildReiwaShinkansenDock(): void {
    const dockPos = this.shipmentDockPos!;
    const vehicleHomeX = -10.4;
    const vehicleHomeY = 0.35;
    const vehicleHomeZ = 23.6;

    // 未来のホーム＆ネオン軌道
    const trackDeck = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(34, 0.24, 1.6)),
      this.toon('sk_dock_deck', 0xc9d4e0)
    );
    trackDeck.position.set(vehicleHomeX + 8, 0.12, vehicleHomeZ);
    trackDeck.receiveShadow = true;
    this.group.add(trackDeck);

    const glowRailGeo = this.trackGeo(new THREE.BoxGeometry(34, 0.05, 0.07));
    const glowRailMat = this.basic('sk_dock_rail', { color: 0x3ce8ff });
    for (const rz of [-0.52, 0.52]) {
      const r = new THREE.Mesh(glowRailGeo, glowRailMat);
      r.position.set(vehicleHomeX + 8, 0.27, vehicleHomeZ + rz);
      this.group.add(r);
    }

    const train = new THREE.Group();
    train.position.set(vehicleHomeX, vehicleHomeY, vehicleHomeZ);
    this.group.add(train);
    const trainFallback = new THREE.Group();
    train.add(trainFallback);

    const whiteMat = this.toon('sk_dock_white', 0xf4f9ff);
    const blueMat = this.toon('sk_dock_blue', 0x1968d8);
    const glassMat = this.basic('sk_dock_glass', { color: 0x3ce8ff });

    const noseCar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.6, 0.78, 0.92)), whiteMat);
    noseCar.position.set(0.8, 0.42, 0);
    noseCar.castShadow = true;
    const stripe1 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.62, 0.14, 0.94)), blueMat);
    stripe1.position.set(0.8, 0.38, 0);
    const noseConeGeo = this.trackGeo(new THREE.ConeGeometry(0.45, 1.3, 12));
    noseConeGeo.rotateZ(-Math.PI / 2);
    const noseCone = new THREE.Mesh(noseConeGeo, whiteMat);
    noseCone.position.set(2.75, 0.36, 0);
    const cockpit = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.55, 0.22, 0.74)), glassMat);
    cockpit.position.set(2.1, 0.62, 0);

    const car2 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.5, 0.78, 0.92)), whiteMat);
    car2.position.set(-1.9, 0.42, 0);
    car2.castShadow = true;
    const stripe2 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.52, 0.14, 0.94)), blueMat);
    stripe2.position.set(-1.9, 0.38, 0);

    // 発車時に光るエネルギーライトトレイル
    const trailMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(4.2, 0.18, 0.62)),
      this.basic('sk_dock_trail', { color: 0x4ef6ff, transparent: true, opacity: 0.78 })
    );
    trailMesh.position.set(-5.3, 0.42, 0);
    trailMesh.visible = false;

    trainFallback.add(noseCar, stripe1, noseCone, cockpit, car2, stripe2);
    train.add(trailMesh);

    const skSprite =
      this.assetManager?.attachHybridSprite({
        parent: train,
        fallbackObj: trainFallback,
        era: this.eraId,
        id: 'vehicle_shinkansen',
        width: 4.8,
        height: 2.1,
        shadowRadius: 1.0,
      }) ?? null;
    if (skSprite) this.hybridSprites.push(skSprite);

    // 積載済み EV/家電ポッド表示（最大4個）
    const cargoVisuals: THREE.Object3D[] = [];
    const podGeo = this.trackGeo(new THREE.BoxGeometry(0.44, 0.22, 0.56));
    const podMat = this.basic('sk_dock_pod', { color: 0x48f0ff });
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(podGeo, podMat);
      p.position.set(-2.7 + i * 0.55, 0.92, 0);
      p.visible = false;
      train.add(p);
      cargoVisuals.push(p);
    }

    this.initShipmentDockRuntime({
      itemId: 'smart_ev',
      capacity: 4,
      baseImmediateReward: 35,
      departureBonusReward: 320,
      dockPos,
      vehicleHomeX,
      vehicleHomeY,
      vehicleHomeZ,
      vehicleGroup: train,
      vehicleSprite: skSprite,
      cargoVisuals,
      trailMesh,
      badgePrefix: '🚅 新幹線出荷 🚗',
      departedText: '🚅 新幹線 高速出荷中…',
      borderColor: '#48f0ff',
      ringColor: 0x3ce8ff,
    });
  }

  // -------------------------------------------------------------------------
  // 共通：接客スポット＆待機客列・大口出荷ドック初期化
  // -------------------------------------------------------------------------
  private buildVendorZoneAndQueue(
    spotLabel: string,
    labelBorder: string,
    ringColor: number,
    bubbleIcon: string,
    bubbleStroke: string,
    queueCoords: readonly [number, number][],
    eraStyle: 'edo' | 'meiji' | 'reiwa'
  ): void {
    const spot = this.vendorSpotPos!;
    this.vendorQueueCoords = queueCoords;
    this.bubbleIcon = bubbleIcon;
    this.bubbleStrokeColor = bubbleStroke;

    const ringGeo = this.trackGeo(new THREE.RingGeometry(0.46, 0.62, 28));
    ringGeo.rotateX(-Math.PI / 2);
    this.vendorRingMesh = new THREE.Mesh(
      ringGeo,
      this.basic('vendor_ring', {
        color: ringColor,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.vendorRingMesh.position.copy(spot);
    this.group.add(this.vendorRingMesh);

    const spotSprite = this.createPillLabel(spotLabel, labelBorder, 300);
    spotSprite.scale.set(2.15, 0.56, 1);
    spotSprite.position.set(spot.x, 1.08, spot.z);
    this.group.add(spotSprite);

    for (let i = 0; i < queueCoords.length; i++) {
      const c = queueCoords[i];
      if (!c) continue;
      const mesh = this.createEraBuyerMesh(eraStyle, i);
      mesh.group.position.set(c[0], 0, c[1]);
      this.group.add(mesh.group);
      this.vendorCustomers.push({
        group: mesh.group,
        bodyPivot: mesh.bodyPivot,
        x: c[0],
        z: c[1],
        orderRemaining: this.nextOrderAmount(),
        phase: i * 1.1,
        hybridSprite: mesh.hybridSprite,
      });
    }

    const dep = this.createEraBuyerMesh(eraStyle, 3);
    dep.group.visible = false;
    dep.hybridSprite?.setVisible(false);
    this.group.add(dep.group);
    this.departingBuyer = {
      active: false,
      group: dep.group,
      x: 1.2,
      z: -0.2,
      elapsed: 0,
      duration: 0.48,
      hybridSprite: dep.hybridSprite,
    };

    this.bubbleCanvas = document.createElement('canvas');
    this.bubbleCanvas.width = 340;
    this.bubbleCanvas.height = 128;
    this.bubbleTexture = new THREE.CanvasTexture(this.bubbleCanvas);
    this.bubbleTexture.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(this.bubbleTexture);

    const bMat = new THREE.SpriteMaterial({
      map: this.bubbleTexture,
      transparent: true,
      depthTest: false,
    });
    this.ownedMaterials.push(bMat);
    this.bubbleSprite = new THREE.Sprite(bMat);
    this.bubbleSprite.scale.set(1.72, 0.65, 1);
    this.bubbleSprite.renderOrder = 14;
    this.bubbleSprite.position.set(1.2, 1.68, -0.2);
    this.group.add(this.bubbleSprite);
    this.refreshBubbleTexture(true);
  }

  private createEraBuyerMesh(
    eraStyle: 'edo' | 'meiji' | 'reiwa',
    variant: number
  ): { group: THREE.Group; bodyPivot: THREE.Group; hybridSprite: HybridSpriteHandle | null } {
    const group = new THREE.Group();
    const bodyPivot = new THREE.Group();
    group.add(bodyPivot);
    const fallbackGroup = new THREE.Group();
    bodyPivot.add(fallbackGroup);

    const shadowGeo = this.trackGeo(new THREE.CircleGeometry(0.28, 14));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadow = new THREE.Mesh(
      shadowGeo,
      this.basic('buyer_shadow', { color: 0x0b1a24, transparent: true, opacity: 0.25, depthWrite: false })
    );
    shadow.position.y = 0.02;
    fallbackGroup.add(shadow);

    const paletteColors =
      eraStyle === 'edo'
        ? [0x355c9c, 0xc75c5c, 0x5c8a58, 0xa86b9c]
        : eraStyle === 'meiji'
          ? [0x2f3b52, 0x4f4338, 0x3b4d44]
          : [0xdde9f8, 0x35a7e8, 0x2bc499];
    const bodyColor = paletteColors[variant % paletteColors.length] ?? 0x355c9c;

    const bodyMat = this.toon(`buyer_body_${variant}`, bodyColor);
    const skinMat = this.toon('buyer_skin', 0xffd7b5);
    const hairMat = this.toon('buyer_hair', 0x26201d);

    const body = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.18, 0.26, 0.48, 10)), bodyMat);
    body.position.y = 0.36;
    body.castShadow = true;
    const head = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.22, 12, 10)), skinMat);
    head.position.y = 0.8;
    head.castShadow = true;
    const hair = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.235, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)),
      hairMat
    );
    hair.position.y = 0.82;
    fallbackGroup.add(body, head, hair);

    if (eraStyle === 'edo') {
      // 着物の帯＋髷（まげ）
      const obi = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.23, 0.24, 0.1, 10)),
        this.toon(`edo_obi_${variant}`, variant % 2 === 0 ? 0xe5b949 : 0xd94b4b)
      );
      obi.position.y = 0.34;
      const topknot = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.075, 8, 7)), hairMat);
      topknot.position.set(0, 1.04, -0.02);
      fallbackGroup.add(obi, topknot);
    } else if (eraStyle === 'meiji') {
      // 山高帽（ボーラーハット）
      const hatMat = this.toon('meiji_hat', 0x22252d);
      const brim = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.29, 0.29, 0.03, 12)), hatMat);
      brim.position.y = 0.96;
      const crown = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.19, 10, 8)), hatMat);
      crown.position.y = 1.03;
      fallbackGroup.add(brim, crown);
    } else {
      // 未来市民のネオンバイザー
      const visor = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.32, 0.08, 0.12)),
        this.basic('reiwa_visor', { color: 0x48f0ff })
      );
      visor.position.set(0, 0.82, 0.17);
      fallbackGroup.add(visor);
    }

    const buyerSprite =
      this.assetManager?.attachHybridSprite({
        parent: group,
        fallbackObj: bodyPivot,
        era: this.eraId,
        id: `customer_${variant % 3}`,
        width: 1.28,
        height: 1.48,
        shadowRadius: 0.36,
        category: 'character',
      }) ?? null;
    if (buyerSprite) this.hybridSprites.push(buyerSprite);

    return { group, bodyPivot, hybridSprite: buyerSprite };
  }

  private nextOrderAmount(): number {
    const val = (this.nextOrderSeed % 2) + 1;
    this.nextOrderSeed += 1;
    return val;
  }

  private refreshBubbleTexture(force = false): void {
    const front = this.vendorCustomers[0];
    if (!front || !this.bubbleCanvas || !this.bubbleTexture || !this.bubbleSprite) return;
    const order = front.orderRemaining;
    if (!force && order === this.lastBubbleOrder) return;
    this.lastBubbleOrder = order;

    const c = this.bubbleCanvas.getContext('2d');
    if (!c) return;
    const w = this.bubbleCanvas.width;
    const h = this.bubbleCanvas.height;
    c.clearRect(0, 0, w, h);

    c.fillStyle = 'rgba(255, 252, 244, 0.98)';
    c.strokeStyle = this.bubbleStrokeColor;
    c.lineWidth = 7;
    c.lineJoin = 'round';
    c.beginPath();
    c.roundRect(10, 8, w - 20, h - 34, 34);
    c.fill();
    c.stroke();

    c.beginPath();
    c.moveTo(w / 2 - 16, h - 28);
    c.lineTo(w / 2, h - 6);
    c.lineTo(w / 2 + 16, h - 28);
    c.closePath();
    c.fill();
    c.stroke();

    const text = `${this.bubbleIcon} × ${order}`;
    c.font = '900 48px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#1b1d24';
    c.fillText(text, w / 2, (h - 20) / 2 + 1);
    this.bubbleTexture.needsUpdate = true;
  }

  private initShipmentDockRuntime(params: {
    itemId: ItemId;
    capacity: number;
    baseImmediateReward: number;
    departureBonusReward: number;
    dockPos: THREE.Vector3;
    vehicleHomeX: number;
    vehicleHomeY: number;
    vehicleHomeZ: number;
    vehicleGroup: THREE.Group;
    vehicleSprite: HybridSpriteHandle | null;
    cargoVisuals: THREE.Object3D[];
    trailMesh: THREE.Mesh | null;
    badgePrefix: string;
    departedText: string;
    borderColor: string;
    ringColor: number;
  }): void {
    const ringGeo = this.trackGeo(new THREE.RingGeometry(0.56, 0.76, 28));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMesh = new THREE.Mesh(
      ringGeo,
      this.basic('ship_dock_ring', {
        color: params.ringColor,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ringMesh.position.copy(params.dockPos);
    this.group.add(ringMesh);

    const discGeo = this.trackGeo(new THREE.CircleGeometry(0.56, 24));
    discGeo.rotateX(-Math.PI / 2);
    const disc = new THREE.Mesh(
      discGeo,
      this.basic('ship_dock_disc', {
        color: params.ringColor,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      })
    );
    disc.position.set(params.dockPos.x, params.dockPos.y - 0.004, params.dockPos.z);
    this.group.add(disc);

    const badgeCanvas = document.createElement('canvas');
    badgeCanvas.width = 520;
    badgeCanvas.height = 114;
    const badgeTexture = new THREE.CanvasTexture(badgeCanvas);
    badgeTexture.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(badgeTexture);
    const badgeMat = new THREE.SpriteMaterial({
      map: badgeTexture,
      transparent: true,
      depthTest: false,
    });
    this.ownedMaterials.push(badgeMat);
    const badgeSprite = new THREE.Sprite(badgeMat);
    badgeSprite.scale.set(2.95, 0.66, 1);
    badgeSprite.renderOrder = 14;
    badgeSprite.position.set(params.dockPos.x, 1.38, params.dockPos.z);
    this.group.add(badgeSprite);

    this.shipmentDock = {
      itemId: params.itemId,
      capacity: params.capacity,
      loaded: 0,
      departed: false,
      cycleTimer: 0,
      cycleDuration: 4.6,
      baseImmediateReward: params.baseImmediateReward,
      departureBonusReward: params.departureBonusReward,
      dockPos: params.dockPos,
      vehicleHomeX: params.vehicleHomeX,
      vehicleHomeY: params.vehicleHomeY,
      vehicleHomeZ: params.vehicleHomeZ,
      vehicleGroup: params.vehicleGroup,
      vehicleSprite: params.vehicleSprite,
      cargoVisuals: params.cargoVisuals,
      trailMesh: params.trailMesh,
      ringMesh,
      badgeSprite,
      badgeCanvas,
      badgeTexture,
      badgePrefix: params.badgePrefix,
      departedText: params.departedText,
      borderColor: params.borderColor,
      steamTimer: 0,
    };

    this.refreshShipmentBadge();
  }

  private refreshShipmentBadge(): void {
    const dock = this.shipmentDock;
    if (!dock) return;
    const text = dock.departed
      ? dock.departedText
      : `${dock.badgePrefix} ${dock.loaded}/${dock.capacity}`;
    this.drawPillCanvas(dock.badgeCanvas, text, dock.borderColor);
    dock.badgeTexture.needsUpdate = true;

    for (let i = 0; i < dock.cargoVisuals.length; i++) {
      const c = dock.cargoVisuals[i];
      if (c) c.visible = i < dock.loaded;
    }
  }

  private restoreNodeMaterials(node: EraResourceNodeRuntime): void {
    for (let i = 0; i < node.bodyMeshes.length; i++) {
      const m = node.bodyMeshes[i];
      const orig = node.origMats[i];
      if (m && orig) m.material = orig;
    }
  }

  // -------------------------------------------------------------------------
  // 公開 API
  // -------------------------------------------------------------------------
  public isActiveEra(): boolean {
    return this.activeEra;
  }

  public setRegrowMult(mult: number): void {
    this.regrowMult = Math.max(0.25, mult);
  }

  public setProcessSpeedMult(mult: number): void {
    this.processSpeedMult = Math.max(0.25, mult);
  }

  public findPlayerActionTarget(px: number, pz: number): EraPlayerActionTarget | null {
    if (!this.activeEra) return null;
    let best: EraResourceNodeRuntime | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!n || !n.alive || n.hp <= 0) continue;
      const reach = TOOL_ACTION_PROFILES[n.toolKind].reachRadius;
      const dist = Math.hypot(n.x - px, n.z - pz);
      if (dist <= reach && dist < bestDist) {
        bestDist = dist;
        best = n;
      }
    }

    if (!best) return null;
    this.scratchTargetOut.kind = best.toolKind;
    this.scratchTargetOut.node = best;
    this.scratchTargetOut.x = best.x;
    this.scratchTargetOut.z = best.z;
    return this.scratchTargetOut;
  }

  /** 疾風ダッシュ発動時に周囲の採集ノードを近い順に最大 maxTargets 件取得 */
  public collectDashNodesInRadius(
    px: number,
    pz: number,
    radius: number,
    maxTargets = 3
  ): EraResourceNode[] {
    if (!this.activeEra) return [];
    const rSq = radius * radius;
    const candidates: { distSq: number; node: EraResourceNodeRuntime }[] = [];

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!n || !n.alive || n.hp <= 0) continue;
      const distSq = (n.x - px) ** 2 + (n.z - pz) ** 2;
      if (distSq <= rSq) {
        candidates.push({ distSq, node: n });
      }
    }

    candidates.sort((a, b) => a.distSq - b.distSq);
    const out: EraResourceNode[] = [];
    for (let i = 0; i < candidates.length && i < maxTargets; i++) {
      const c = candidates[i];
      if (c) out.push(c.node);
    }
    return out;
  }

  public damageNode(
    node: EraResourceNode,
    attackerX: number,
    attackerZ: number,
    damage = 1
  ): {
    hit: boolean;
    harvested: boolean;
    itemId: ItemId;
    x: number;
    z: number;
    dropCount: number;
    value: number;
  } {
    const rt = this.nodes[node.id];
    if (!this.activeEra || !rt || rt !== node || !rt.alive || rt.hp <= 0) {
      return {
        hit: false,
        harvested: false,
        itemId: node.itemId,
        x: node.x,
        z: node.z,
        dropCount: 0,
        value: 0,
      };
    }

    let dx = rt.x - attackerX;
    let dz = rt.z - attackerZ;
    const len = Math.hypot(dx, dz);
    if (len > 0.001) {
      dx /= len;
      dz /= len;
    } else {
      dx = 1;
      dz = 0;
    }

    rt.hp = Math.max(0, rt.hp - damage);
    rt.hitShakeTimer = 0.22;
    rt.hitTiltX = dx;
    rt.hitTiltZ = dz;
    rt.flashTimer = 0.11;
    rt.hybridSprite?.triggerImpact(1.1, (dx - dz) * Math.SQRT1_2);
    if (this.flashMat) {
      for (let i = 0; i < rt.bodyMeshes.length; i++) {
        const m = rt.bodyMeshes[i];
        if (m) m.material = this.flashMat;
      }
    }

    if (rt.toolKind === 'fishing_rod') {
      this.spawnParticles(this.puffs, rt.x, 0.2, rt.z, 6, 0.8, 2.2, 1.8, 3.2, 0.3, 0.48);
    } else if (rt.toolKind === 'laser_beam') {
      this.spawnParticles(this.sparks, rt.x, 0.55, rt.z, 7, 1.8, 3.8, 1.4, 2.8, 0.22, 0.36);
    } else {
      this.spawnParticles(this.sparks, rt.x, 0.45, rt.z, 5, 1.8, 3.5, 1.5, 2.6, 0.22, 0.34);
      this.spawnParticles(this.chips, rt.x, 0.42, rt.z, 6, 1.4, 2.9, 1.8, 3.2, 0.32, 0.48);
    }

    if (rt.hp <= 0) {
      rt.hp = 0;
      rt.alive = false;
      rt.reservedBy = -1;
      rt.respawnTimer = rt.respawnDuration / this.regrowMult;
      rt.flashTimer = 0;
      this.restoreNodeMaterials(rt);
      rt.visualGroup.visible = false;
      rt.hybridSprite?.setVisible(false);
      rt.hpBarGroup.visible = false;
      this.spawnParticles(this.puffs, rt.x, 0.32, rt.z, 8, 0.6, 1.8, 1.2, 2.4, 0.4, 0.62);
      return {
        hit: true,
        harvested: true,
        itemId: rt.itemId,
        x: rt.x,
        z: rt.z,
        dropCount: rt.dropCount,
        value: rt.value,
      };
    }

    rt.hpFillMesh.scale.x = Math.max(0.02, rt.hp / rt.maxHp);
    rt.hpBarGroup.visible = true;
    return {
      hit: true,
      harvested: false,
      itemId: rt.itemId,
      x: rt.x,
      z: rt.z,
      dropCount: 0,
      value: 0,
    };
  }

  public findNearestNodeByItem(
    itemId: ItemId,
    x: number,
    z: number,
    workerId: number
  ): EraResourceNode | null {
    if (!this.activeEra) return null;

    // 既に予約中の同一アイテムノードが生きていれば維持
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n && n.alive && n.hp > 0 && n.itemId === itemId && n.reservedBy === workerId) {
        return n;
      }
    }

    let best: EraResourceNodeRuntime | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!n || !n.alive || n.hp <= 0 || n.itemId !== itemId) continue;
      if (n.reservedBy !== -1 && n.reservedBy !== workerId) continue;
      const dx = n.x - x;
      const dz = n.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = n;
      }
    }

    if (best) {
      best.reservedBy = workerId;
    }
    return best;
  }

  public harvestNodeByWorker(node: EraResourceNode): boolean {
    const rt = this.nodes[node.id];
    if (!this.activeEra || !rt || rt !== node || !rt.alive || rt.hp <= 0) return false;
    rt.hp = 0;
    rt.alive = false;
    rt.reservedBy = -1;
    rt.respawnTimer = rt.respawnDuration / this.regrowMult;
    rt.flashTimer = 0;
    this.restoreNodeMaterials(rt);
    rt.visualGroup.visible = false;
    rt.hybridSprite?.setVisible(false);
    rt.hpBarGroup.visible = false;
    this.spawnParticles(this.puffs, rt.x, 0.3, rt.z, 7, 0.5, 1.5, 1.0, 2.0, 0.38, 0.56);
    return true;
  }

  public serveVendorItem(
    itemId: ItemId
  ): { targetX: number; targetZ: number; baseCurrencyReward: number } | null {
    if (!this.activeEra || !this.vendorSpotPos) return null;
    if (!this.vendorAcceptedItems.includes(itemId)) return null;

    let reward = 6;
    if (this.eraId === 'edo') {
      reward = 6;
    } else if (this.eraId === 'meiji') {
      reward = 18;
    } else if (this.eraId === 'reiwa') {
      reward = itemId === 'smart_ev' ? 52 : 24;
    }

    const front = this.vendorCustomers[0];
    const targetX = front ? front.x : 1.2;
    const targetZ = front ? front.z : -0.2;

    if (front) {
      front.orderRemaining -= 1;
      this.vendorStallSprite?.triggerImpact(0.35);
      if (front.orderRemaining <= 0) {
        if (this.departingBuyer) {
          this.departingBuyer.active = true;
          this.departingBuyer.x = front.x;
          this.departingBuyer.z = front.z;
          this.departingBuyer.elapsed = 0;
          this.departingBuyer.group.position.set(front.x, 0, front.z);
          this.departingBuyer.group.rotation.y = Math.PI * 0.35;
          this.departingBuyer.group.scale.setScalar(1);
          this.departingBuyer.group.visible = true;
          this.departingBuyer.hybridSprite?.setVisible(true);
          this.departingBuyer.hybridSprite?.setScaleMultiplier(1);
        }
        const rotated = this.vendorCustomers.shift();
        if (rotated) {
          const lastCoord = this.vendorQueueCoords[this.vendorQueueCoords.length - 1];
          rotated.x = (lastCoord ? lastCoord[0] : 3.2) + 0.7;
          rotated.z = (lastCoord ? lastCoord[1] : -1.5) - 0.5;
          rotated.orderRemaining = this.nextOrderAmount();
          rotated.group.position.set(rotated.x, 0, rotated.z);
          this.vendorCustomers.push(rotated);
        }
      }
      this.refreshBubbleTexture(true);
    }

    return {
      targetX,
      targetZ,
      baseCurrencyReward: reward,
    };
  }

  public canLoadShipment(): boolean {
    const dock = this.shipmentDock;
    return Boolean(this.activeEra && dock && !dock.departed && dock.loaded < dock.capacity);
  }

  public loadShipmentItem(): {
    vehicleX: number;
    vehicleZ: number;
    baseImmediateReward: number;
    departedNow: boolean;
    departureBonusReward: number;
  } | null {
    const dock = this.shipmentDock;
    if (!this.activeEra || !dock || dock.departed || dock.loaded >= dock.capacity) return null;

    dock.loaded += 1;
    const departedNow = dock.loaded >= dock.capacity;
    if (departedNow) {
      dock.departed = true;
      dock.cycleTimer = 0;
      if (dock.trailMesh) dock.trailMesh.visible = true;
      this.spawnParticles(
        this.puffs,
        dock.vehicleHomeX,
        1.1,
        dock.vehicleHomeZ,
        12,
        1.0,
        2.6,
        1.4,
        2.8,
        0.45,
        0.75
      );
    }
    this.refreshShipmentBadge();

    return {
      vehicleX: dock.vehicleHomeX,
      vehicleZ: dock.vehicleHomeZ,
      baseImmediateReward: dock.baseImmediateReward,
      departedNow,
      departureBonusReward: departedNow ? dock.departureBonusReward : 0,
    };
  }

  public getStationById(id: string): ProcessorStation | null {
    for (let i = 0; i < this.stations.length; i++) {
      const s = this.stations[i];
      if (s && s.config.id === id) return s;
    }
    return null;
  }

  public getShipmentStatus(): {
    loaded: number;
    capacity: number;
    departed: boolean;
    itemId: ItemId | null;
  } | null {
    const dock = this.shipmentDock;
    if (!dock) return null;
    return {
      loaded: dock.loaded,
      capacity: dock.capacity,
      departed: dock.departed,
      itemId: dock.itemId,
    };
  }

  public getZoneCenters(): {
    primaryGather: { x: number; z: number; icon: string; label: string };
    buildGather: { x: number; z: number; icon: string; label: string };
  } {
    if (this.eraId === 'edo') {
      return {
        primaryGather: { x: -14.5, z: 9.0, icon: '🎣', label: '釣り場' },
        buildGather: { x: 12.8, z: -13.0, icon: '🪨', label: '採石場' },
      };
    }
    if (this.eraId === 'meiji') {
      return {
        primaryGather: { x: -15.0, z: -15.0, icon: '🐛', label: '桑畑' },
        buildGather: { x: 15.0, z: -15.0, icon: '⛏️', label: '鉄鉱山' },
      };
    }
    if (this.eraId === 'reiwa') {
      return {
        primaryGather: { x: -16.8, z: -17.0, icon: '💎', label: '鉱床' },
        buildGather: { x: 15.5, z: -17.0, icon: '🔋', label: '発電所' },
      };
    }
    return {
      primaryGather: { x: -11.6, z: -7.5, icon: '🐗', label: '狩場' },
      buildGather: { x: 10.4, z: -9.5, icon: '🌲', label: '森' },
    };
  }

  public getBuildMaterialItemId(): ItemId | null {
    if (this.eraId === 'edo') return 'roof_tile';
    if (this.eraId === 'meiji') return 'brick_steel';
    if (this.eraId === 'reiwa') return 'precision_unit';
    return null;
  }

  public exportStationStates(): Record<
    string,
    { input: number; output: number; secondaryInput?: number }
  > {
    const out: Record<string, { input: number; output: number; secondaryInput?: number }> = {};
    for (let i = 0; i < this.stations.length; i++) {
      const st = this.stations[i];
      if (!st) continue;
      if (st.hasSecondaryInput()) {
        out[st.config.id] = {
          input: st.getInputCount(),
          output: st.getOutputCount(),
          secondaryInput: st.getSecondaryInputCount(),
        };
      } else {
        out[st.config.id] = {
          input: st.getInputCount(),
          output: st.getOutputCount(),
        };
      }
    }
    return out;
  }

  public restoreStationStates(
    states: Record<string, { input: number; output: number; secondaryInput?: number }> | undefined
  ): void {
    if (!states) return;
    for (let i = 0; i < this.stations.length; i++) {
      const st = this.stations[i];
      if (!st) continue;
      const saved = states[st.config.id];
      if (saved) {
        st.restoreCounts(saved.input, saved.output, saved.secondaryInput ?? 0);
      }
    }
  }

  public getActiveNodeStats(): {
    totalNodes: number;
    readyNodes: number;
    damagedNodes: number;
  } {
    let readyNodes = 0;
    let damagedNodes = 0;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!n) continue;
      if (n.alive) {
        readyNodes += 1;
        if (n.hp < n.maxHp) damagedNodes += 1;
      }
    }
    return {
      totalNodes: this.nodes.length,
      readyNodes,
      damagedNodes,
    };
  }

  // -------------------------------------------------------------------------
  // 毎フレーム更新（ゼロ割り当て）
  // -------------------------------------------------------------------------
  public update(dt: number, elapsedSec: number): void {
    if (!this.activeEra) return;

    // 1. 採集ノードの再生・シェイク・アイドルアニメーション
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (!n) continue;

      if (!n.alive) {
        n.respawnTimer -= dt;
        if (n.respawnTimer <= 0) {
          n.alive = true;
          n.hp = n.maxHp;
          n.respawnTimer = 0;
          n.reservedBy = -1;
          n.popScale = 0.08;
          n.hpFillMesh.scale.x = 1;
          n.hpBarGroup.visible = false;
          if (n.hybridSprite) {
            n.hybridSprite.setVisible(true);
            n.hybridSprite.setScaleMultiplier(n.popScale);
          } else {
            n.visualGroup.visible = true;
          }
        } else {
          n.hybridSprite?.setVisible(false);
          continue;
        }
      }

      if (n.flashTimer > 0) {
        n.flashTimer -= dt;
        if (n.flashTimer <= 0) {
          n.flashTimer = 0;
          this.restoreNodeMaterials(n);
        }
      }

      if (n.popScale < 1) {
        n.popScale = Math.min(1, n.popScale + dt * 4.8);
      }
      n.visualGroup.scale.setScalar(n.popScale);
      n.hybridSprite?.setScaleMultiplier(n.popScale);

      const prevHitTimer = n.hitShakeTimer;
      if (n.hitShakeTimer > 0) {
        n.hitShakeTimer = Math.max(0, n.hitShakeTimer - dt);
        const env = n.hitShakeTimer / 0.22;
        const kick = 0.14 * env + Math.sin((1 - env) * Math.PI * 3.5) * 0.14 * env;
        n.visualGroup.rotation.x = n.hitTiltZ * kick;
        n.visualGroup.rotation.z = -n.hitTiltX * kick;
      } else {
        n.visualGroup.rotation.x = 0;
        n.visualGroup.rotation.z = 0;
      }

      if (n.kind === 'mulberry_bush') {
        n.hybridSprite?.updateTreeMotion(
          dt,
          elapsedSec,
          n.animPhase,
          prevHitTimer > 0 ? prevHitTimer / 0.22 : 0
        );
      } else {
        n.hybridSprite?.updateStationPulse(dt, elapsedSec, false);
      }

      if (n.rippleMesh) {
        const pulse = 0.78 + ((elapsedSec * 0.85 + n.animPhase) % 1) * 0.65;
        n.rippleMesh.scale.setScalar(pulse);
      }
      if (n.bobPart) {
        if (n.kind === 'fishing_spot') {
          const orbit = elapsedSec * 2.1 + n.animPhase;
          n.bobPart.position.set(
            Math.cos(orbit) * 0.18,
            0.14 + Math.max(0, Math.sin(orbit * 2.2)) * 0.24,
            Math.sin(orbit) * 0.18
          );
          n.bobPart.rotation.y = -orbit;
        } else {
          n.bobPart.position.y = 0.62 + Math.sin(elapsedSec * 2.6 + n.animPhase) * 0.04;
        }
      }
      if (n.spinPart) {
        n.spinPart.rotation.y = elapsedSec * 1.4 + n.animPhase;
        n.spinPart.position.y = 0.94 + Math.sin(elapsedSec * 3.2 + n.animPhase) * 0.05;
      }
    }

    // 2. パーティクル更新
    this.updateParticlePool(this.sparkPool, this.sparks, -6.5, false, dt);
    this.updateParticlePool(this.chipPool, this.chips, -10.0, false, dt);
    this.updateParticlePool(this.puffPool, this.puffs, 0.45, true, dt);

    // 3. 加工ステーション＆積み上げアイテム一括描画
    if (this.itemPool) {
      this.itemPool.beginFrame();
      for (let i = 0; i < this.stations.length; i++) {
        const st = this.stations[i];
        if (st) {
          st.update(dt, elapsedSec, this.processSpeedMult, this.itemPool);
        }
      }
      this.itemPool.endFrame();
    }

    // 4. 接客スポットリング・販売店リアクション＆待機客アニメーション
    this.vendorStallSprite?.updateStationPulse(dt, elapsedSec, false);
    if (this.vendorRingMesh) {
      const pulse = 1 + Math.sin(elapsedSec * 4.2) * 0.06;
      this.vendorRingMesh.scale.set(pulse, 1, pulse);
    }

    const lerpRate = Math.min(1, dt * 6.5);
    for (let i = 0; i < this.vendorCustomers.length; i++) {
      const c = this.vendorCustomers[i];
      const slot = this.vendorQueueCoords[i];
      if (!c || !slot) continue;

      const dx = slot[0] - c.x;
      const dz = slot[1] - c.z;
      const dist = Math.hypot(dx, dz);
      const stepX = dx * lerpRate;
      const stepZ = dz * lerpRate;
      c.x += stepX;
      c.z += stepZ;
      const moveSpeed = dt > 1e-5 ? Math.hypot(stepX, stepZ) / dt : 0;

      const bounce =
        dist > 0.04
          ? Math.abs(Math.sin(elapsedSec * 12 + c.phase)) * 0.06
          : Math.sin(elapsedSec * 2.6 + c.phase) * 0.016;
      c.group.position.set(c.x, 0, c.z);
      c.bodyPivot.position.y = bounce;

      const prevSlot = i === 0 ? null : this.vendorQueueCoords[i - 1];
      const lookX = (prevSlot ? prevSlot[0] : 0) - c.x;
      const lookZ = (prevSlot ? prevSlot[1] : 0) - c.z;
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

    if (this.departingBuyer && this.departingBuyer.active) {
      const dep = this.departingBuyer;
      dep.elapsed += dt;
      const t = dep.elapsed / dep.duration;
      if (t >= 1) {
        dep.active = false;
        dep.group.visible = false;
        dep.hybridSprite?.setVisible(false);
      } else {
        dep.x += dt * 1.5;
        dep.z += dt * 0.95;
        const hopY = Math.sin(t * Math.PI * 2) * 0.24;
        const depScale = Math.max(0.05, 1 - t * 0.45);
        const depSpriteActive = Boolean(dep.hybridSprite?.isSpriteActive());
        dep.group.position.set(dep.x, depSpriteActive ? 0 : Math.max(0, hopY), dep.z);
        dep.group.scale.setScalar(depSpriteActive ? 1 : depScale);
        dep.hybridSprite?.setFacingDirection((1.5 - 0.95) * Math.SQRT1_2);
        dep.hybridSprite?.setScaleMultiplier(depScale);
        dep.hybridSprite?.updateActorMotion({
          dt,
          elapsedSec,
          speed: 1.75,
          maxSpeed: 2.2,
        });
      }
    }

    const front = this.vendorCustomers[0];
    if (this.bubbleSprite && front) {
      this.bubbleSprite.position.set(
        front.x,
        1.68 + Math.sin(elapsedSec * 4.5) * 0.05,
        front.z
      );
    }

    // 5. 大口出荷ドック＆出発・帰還アニメーション
    this.updateShipmentDock(dt, elapsedSec);
  }

  private updateShipmentDock(dt: number, elapsedSec: number): void {
    const dock = this.shipmentDock;
    if (!dock) return;

    const ringPulse = 1 + Math.sin(elapsedSec * 4.5) * 0.06;
    dock.ringMesh.scale.set(ringPulse, 1, ringPulse);

    if (!dock.departed) {
      const idleBob = this.eraId === 'edo' ? Math.sin(elapsedSec * 2.1) * 0.05 : 0;
      dock.vehicleGroup.position.set(dock.vehicleHomeX, dock.vehicleHomeY + idleBob, dock.vehicleHomeZ);
      dock.vehicleGroup.rotation.set(0, 0, 0);
      dock.vehicleSprite?.updateActorMotion({
        dt,
        elapsedSec,
        speed: 0,
        maxSpeed: 8.0,
      });
      return;
    }

    dock.cycleTimer += dt;
    const t = dock.cycleTimer / dock.cycleDuration;

    if (t >= 1) {
      dock.departed = false;
      dock.loaded = 0;
      dock.cycleTimer = 0;
      if (dock.trailMesh) dock.trailMesh.visible = false;
      dock.vehicleGroup.position.set(dock.vehicleHomeX, dock.vehicleHomeY, dock.vehicleHomeZ);
      dock.vehicleGroup.rotation.set(0, 0, 0);
      this.refreshShipmentBadge();
      return;
    }

    const prevX = dock.vehicleGroup.position.x;
    const prevZ = dock.vehicleGroup.position.z;

    if (this.eraId === 'edo') {
      // 北前船：前半で大海原へ出航(+Z/+X)、後半で帰港
      if (t < 0.55) {
        const u = t / 0.55;
        const ease = u * u;
        dock.vehicleGroup.position.set(
          dock.vehicleHomeX + ease * 10.5,
          dock.vehicleHomeY + Math.sin(elapsedSec * 3) * 0.06,
          dock.vehicleHomeZ + ease * 16.0
        );
        dock.vehicleGroup.rotation.y = 0.52 * Math.min(1, u * 2.2);
      } else {
        const u = (t - 0.55) / 0.45;
        const ease = 1 - Math.pow(1 - u, 2.2);
        dock.vehicleGroup.position.set(
          THREE.MathUtils.lerp(dock.vehicleHomeX - 11.0, dock.vehicleHomeX, ease),
          dock.vehicleHomeY + Math.sin(elapsedSec * 3) * 0.05,
          THREE.MathUtils.lerp(dock.vehicleHomeZ + 14.0, dock.vehicleHomeZ, ease)
        );
        dock.vehicleGroup.rotation.y = THREE.MathUtils.lerp(-0.55, 0, ease);
      }
    } else if (this.eraId === 'meiji') {
      // SL：白煙を吐きつつ東へ発車→西から帰還
      dock.steamTimer += dt;
      if (dock.steamTimer > 0.16 && t < 0.55) {
        dock.steamTimer = 0;
        this.spawnParticles(
          this.puffs,
          dock.vehicleGroup.position.x + 1.85,
          1.55,
          dock.vehicleHomeZ,
          2,
          0.2,
          0.6,
          1.2,
          1.9,
          0.55,
          0.8
        );
      }
      if (t < 0.55) {
        const u = t / 0.55;
        const ease = u * u;
        dock.vehicleGroup.position.set(
          dock.vehicleHomeX + ease * 28.0,
          dock.vehicleHomeY,
          dock.vehicleHomeZ
        );
      } else {
        const u = (t - 0.55) / 0.45;
        const ease = 1 - Math.pow(1 - u, 2.4);
        dock.vehicleGroup.position.set(
          THREE.MathUtils.lerp(dock.vehicleHomeX - 24.0, dock.vehicleHomeX, ease),
          dock.vehicleHomeY,
          dock.vehicleHomeZ
        );
      }
    } else {
      // 新幹線：光跡を引いて超高速発車→西から滑らかに到着
      if (t < 0.48) {
        const u = t / 0.48;
        const ease = u * u * u;
        dock.vehicleGroup.position.set(
          dock.vehicleHomeX + ease * 42.0,
          dock.vehicleHomeY,
          dock.vehicleHomeZ
        );
        if (dock.trailMesh) dock.trailMesh.visible = true;
      } else {
        const u = (t - 0.48) / 0.52;
        const ease = 1 - Math.pow(1 - u, 3.0);
        dock.vehicleGroup.position.set(
          THREE.MathUtils.lerp(dock.vehicleHomeX - 36.0, dock.vehicleHomeX, ease),
          dock.vehicleHomeY,
          dock.vehicleHomeZ
        );
        if (dock.trailMesh) dock.trailMesh.visible = u < 0.72;
      }
    }

    const mvX = dock.vehicleGroup.position.x - prevX;
    const mvZ = dock.vehicleGroup.position.z - prevZ;
    const mvDist = Math.hypot(mvX, mvZ);
    if (mvDist > 0.001) {
      dock.vehicleSprite?.setFacingDirection((mvX - mvZ) * Math.SQRT1_2);
    }
    const vehSpeed = dt > 1e-5 ? Math.min(mvDist / dt, 10.0) : 0;
    dock.vehicleSprite?.updateActorMotion({
      dt,
      elapsedSec,
      speed: vehSpeed * 0.22,
      maxSpeed: 8.0,
    });
  }

  public dispose(): void {
    for (const hs of this.hybridSprites) {
      hs.dispose();
    }
    this.hybridSprites.length = 0;

    for (let i = 0; i < this.stations.length; i++) {
      this.stations[i]?.dispose();
    }
    this.stations.length = 0;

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

    this.group.clear();
  }
}
