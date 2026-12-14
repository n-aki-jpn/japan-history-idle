import * as THREE from 'three';
import type { AssetManager, HybridSpriteHandle } from '../core/AssetManager';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import type { CurrencyShapeKind, EraConfig, ItemId } from '../types/game';
import { MultiItemInstancedPool } from './ItemStackRenderer';

interface FlyingSlot {
  active: boolean;
  kind: 'sheaf' | 'bale';
  itemId?: ItemId;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  trackPlayer: boolean;
  targetOffsetY: number;
  arcHeight: number;
  elapsed: number;
  duration: number;
  rotSeed: number;
  onComplete: (() => void) | null;
}

interface ShapeSpec {
  layerHeight: number;
  rotateAlt: boolean;
  make: () => THREE.BufferGeometry;
}

/** 時代別の通貨形状（俵 / 小判 / 札束 / サイバーキューブ） */
function shapeSpec(kind: CurrencyShapeKind): ShapeSpec {
  switch (kind) {
    case 'koban':
      return {
        layerHeight: 0.13,
        rotateAlt: false,
        make: () => {
          const g = new THREE.CylinderGeometry(0.2, 0.2, 0.08, 16);
          g.scale(1.25, 1, 0.85);
          return g;
        },
      };
    case 'yen_bundle':
      return { layerHeight: 0.15, rotateAlt: true, make: () => new THREE.BoxGeometry(0.44, 0.12, 0.24) };
    case 'cyber_cube':
      return { layerHeight: 0.27, rotateAlt: false, make: () => new THREE.BoxGeometry(0.28, 0.24, 0.28) };
    case 'rice_bale':
    default:
      return {
        layerHeight: 0.27,
        rotateAlt: true,
        make: () => {
          const g = new THREE.CylinderGeometry(0.18, 0.18, 0.4, 12);
          g.rotateZ(Math.PI / 2);
          return g;
        },
      };
  }
}

/**
 * 立体通貨タワー（3×3×N 井桁積み InstancedMesh）＆
 * 収穫・納品・マグネット回収・拡張パッド放物線投入の飛翔オブジェクトプール。
 * 通貨の形・色は EraConfig によって時代ごとに100%入れ替わる。
 */
export class CurrencySystem {
  public readonly group = new THREE.Group();

  private readonly era: EraConfig;
  private readonly spec: ShapeSpec;
  private readonly towerCenter = new THREE.Vector3();
  private readonly towerMesh: THREE.InstancedMesh;
  private readonly maxTowerInstances = 144; // 3×3×16段
  private towerCount = 0;
  private readonly balePopTimers = new Float32Array(144);

  private readonly towerBadgeSprite: THREE.Sprite;
  private readonly towerBadgeCanvas: HTMLCanvasElement;
  private readonly towerBadgeTexture: THREE.CanvasTexture;
  private lastBadgeCount = -1;

  private readonly poolSize = 96;
  private readonly slots: FlyingSlot[] = [];
  private readonly flyingSheafMesh: THREE.InstancedMesh;
  private readonly flyingBaleMesh: THREE.InstancedMesh;
  private readonly flyingItemPool: MultiItemInstancedPool;

  private readonly dummy = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly hybridSprite: HybridSpriteHandle | null = null;
  private spriteScaleSmooth = 0.86;

  constructor(
    palette: ToonMaterialPalette,
    era: EraConfig,
    towerWorldX: number,
    towerWorldZ: number,
    assetManager?: AssetManager
  ) {
    this.era = era;
    this.spec = shapeSpec(era.currencyShape);
    this.towerCenter.set(towerWorldX, 0.16, towerWorldZ);

    const baleGeo = this.spec.make();
    this.ownedGeometries.push(baleGeo);
    const emissive = era.currencyShape === 'cyber_cube' ? era.currencyColor : 0x5c3d00;
    const emissiveI = era.currencyShape === 'cyber_cube' ? 0.6 : 0.14;
    const baleMat = palette.toon('currency_material', era.currencyColor, emissive, emissiveI);

    this.towerMesh = new THREE.InstancedMesh(baleGeo, baleMat, this.maxTowerInstances);
    this.towerMesh.castShadow = true;
    this.towerMesh.receiveShadow = true;
    this.towerMesh.frustumCulled = false;
    for (let i = 0; i < this.maxTowerInstances; i++) this.towerMesh.setMatrixAt(i, this.hiddenMatrix);
    this.towerMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.towerMesh);

    this.towerBadgeCanvas = document.createElement('canvas');
    this.towerBadgeCanvas.width = 420;
    this.towerBadgeCanvas.height = 124;
    this.towerBadgeTexture = new THREE.CanvasTexture(this.towerBadgeCanvas);
    this.towerBadgeTexture.colorSpace = THREE.SRGBColorSpace;
    const spriteMat = new THREE.SpriteMaterial({ map: this.towerBadgeTexture, transparent: true, depthTest: false });
    this.ownedMaterials.push(spriteMat);
    this.towerBadgeSprite = new THREE.Sprite(spriteMat);
    this.towerBadgeSprite.scale.set(2.7, 0.8, 1);
    this.towerBadgeSprite.renderOrder = 15;
    this.group.add(this.towerBadgeSprite);

    // 飛翔用メッシュ（収穫物＝時代別の荷物色 / 通貨）
    const sheafGeo = new THREE.BoxGeometry(0.38, 0.14, 0.24);
    this.ownedGeometries.push(sheafGeo);
    const sheafMat = palette.toon('flying_cargo', era.cargoColor, 0x222222, 0.1);

    this.flyingSheafMesh = new THREE.InstancedMesh(sheafGeo, sheafMat, this.poolSize);
    this.flyingSheafMesh.castShadow = true;
    this.flyingSheafMesh.frustumCulled = false;
    this.flyingBaleMesh = new THREE.InstancedMesh(baleGeo, baleMat, this.poolSize);
    this.flyingBaleMesh.castShadow = true;
    this.flyingBaleMesh.frustumCulled = false;

    for (let i = 0; i < this.poolSize; i++) {
      this.slots.push({
        active: false, kind: 'bale',
        startX: 0, startY: 0, startZ: 0, endX: 0, endY: 0, endZ: 0,
        trackPlayer: false, targetOffsetY: 0.65, arcHeight: 1.2, elapsed: 0, duration: 0.25,
        rotSeed: i * 1.1, onComplete: null,
      });
      this.flyingSheafMesh.setMatrixAt(i, this.hiddenMatrix);
      this.flyingBaleMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.flyingSheafMesh.instanceMatrix.needsUpdate = true;
    this.flyingBaleMesh.instanceMatrix.needsUpdate = true;
    this.flyingItemPool = new MultiItemInstancedPool(palette, this.poolSize, era.cargoColor, true);
    this.group.add(this.flyingSheafMesh, this.flyingBaleMesh, this.flyingItemPool.group);

    this.addTowerBales(era.starterBales);

    if (assetManager?.hasAsset(era.id, 'currency_stack')) {
      this.hybridSprite = assetManager.attachHybridSprite({
        parent: this.group,
        fallbackObj: this.towerMesh,
        era: era.id,
        id: 'currency_stack',
        width: 2.45,
        height: 2.1,
        shadowRadius: 0.98,
      });
      if (this.hybridSprite !== null) {
        this.hybridSprite.group.position.set(this.towerCenter.x, 0, this.towerCenter.z);
        this.spriteScaleSmooth = 0.86 + Math.min(1, this.towerCount / 36) * 0.30;
        this.hybridSprite.setScaleMultiplier(this.spriteScaleSmooth);
        this.hybridSprite.setVisible(this.towerCount > 0);
      }
    }
  }

  public getTowerPosition(): THREE.Vector3 {
    return this.towerCenter;
  }

  public getTowerCount(): number {
    return this.towerCount;
  }

  /** 通貨タワーの現在の頂上高さ（飛翔の着地点用） */
  public getTowerTopY(): number {
    const layers = Math.floor((Math.min(this.towerCount, this.maxTowerInstances) - 1) / 9) + 1;
    return this.towerCenter.y + Math.max(1, layers) * this.spec.layerHeight + 0.1;
  }

  /** 通貨タワーに通貨を追加（バウンス出現） */
  public addTowerBales(amount: number): void {
    if (amount <= 0) return;
    const prev = this.towerCount;
    this.towerCount += amount;
    const from = Math.min(prev, this.maxTowerInstances);
    const to = Math.min(this.towerCount, this.maxTowerInstances);
    for (let i = from; i < to; i++) this.balePopTimers[i] = 0.001;
    this.hybridSprite?.triggerImpact(0.55);
  }

  /** タワー最上段から最大 n 個まとめて取り出す（マグネット回収用）。実際に取り出した数を返す */
  public popTowerBales(n: number, outPos: THREE.Vector3): number {
    const take = Math.min(n, this.towerCount);
    if (take <= 0) return 0;
    const topIndex = Math.min(this.towerCount - 1, this.maxTowerInstances - 1);
    const layer = Math.floor(topIndex / 9);
    const inLayer = topIndex % 9;
    outPos.set(
      this.towerCenter.x + ((inLayer % 3) - 1) * 0.48,
      this.towerCenter.y + layer * this.spec.layerHeight,
      this.towerCenter.z + (Math.floor(inLayer / 3) - 1) * 0.36
    );
    this.towerCount -= take;
    this.hybridSprite?.triggerImpact(0.55);
    return take;
  }

  /** 放物線飛翔アイテムをプールから1つ発射 */
  public spawnFlyingItem(params: {
    kind: 'sheaf' | 'bale';
    itemId?: ItemId;
    startX: number; startY: number; startZ: number;
    endX: number; endY: number; endZ: number;
    trackPlayer?: boolean;
    targetOffsetY?: number;
    arcHeight?: number;
    duration?: number;
    onComplete?: () => void;
  }): void {
    let chosen: FlyingSlot | undefined;
    for (let i = 0; i < this.poolSize; i++) {
      const slot = this.slots[i];
      if (slot && !slot.active) {
        chosen = slot;
        break;
      }
    }
    // プール満杯時は即座に完了コールバックを呼んで数値欠損を防ぐ
    if (!chosen) {
      params.onComplete?.();
      return;
    }
    chosen.active = true;
    chosen.kind = params.kind;
    chosen.itemId = params.itemId;
    chosen.startX = params.startX;
    chosen.startY = params.startY;
    chosen.startZ = params.startZ;
    chosen.endX = params.endX;
    chosen.endY = params.endY;
    chosen.endZ = params.endZ;
    chosen.trackPlayer = params.trackPlayer ?? false;
    chosen.targetOffsetY = params.targetOffsetY ?? 0.68;
    chosen.arcHeight = params.arcHeight ?? 1.25;
    chosen.elapsed = 0;
    chosen.duration = Math.max(0.08, params.duration ?? 0.24);
    chosen.onComplete = params.onComplete ?? null;
  }

  /** 毎フレーム更新 */
  public update(dt: number, playerPos: THREE.Vector3, elapsedSec: number): void {
    // 1. 立体通貨タワー行列更新
    const visibleTower = Math.min(this.towerCount, this.maxTowerInstances);
    const lh = this.spec.layerHeight;
    for (let i = 0; i < this.maxTowerInstances; i++) {
      if (i >= visibleTower) {
        this.towerMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      const layer = Math.floor(i / 9);
      const inLayer = i % 9;
      const row = Math.floor(inLayer / 3) - 1;
      const col = (inLayer % 3) - 1;

      let popScale = 1;
      const timer = this.balePopTimers[i] ?? 0;
      if (timer > 0 && timer < 1) {
        const nextT = Math.min(1, timer + dt * 5.2);
        this.balePopTimers[i] = nextT;
        const c1 = 1.70158;
        const c3 = c1 + 1;
        popScale = 1 + c3 * Math.pow(nextT - 1, 3) + c1 * Math.pow(nextT - 1, 2);
      }

      this.dummy.position.set(
        this.towerCenter.x + col * 0.48,
        this.towerCenter.y + layer * lh,
        this.towerCenter.z + row * 0.36
      );
      const yaw = this.spec.rotateAlt ? (layer % 2 === 1 ? Math.PI * 0.5 : 0) : (i % 3) * 0.15;
      this.dummy.rotation.set(0, yaw, 0);
      this.dummy.scale.setScalar(popScale);
      this.dummy.updateMatrix();
      this.towerMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.towerMesh.instanceMatrix.needsUpdate = true;

    if (this.towerCount !== this.lastBadgeCount) {
      this.lastBadgeCount = this.towerCount;
      this.redrawTowerBadge(this.towerCount);
    }
    this.towerBadgeSprite.visible = this.towerCount > 0;
    if (this.hybridSprite !== null) {
      const targetScale = 0.86 + Math.min(1, this.towerCount / 36) * 0.30;
      this.spriteScaleSmooth = THREE.MathUtils.lerp(
        this.spriteScaleSmooth,
        targetScale,
        1 - Math.exp(-10 * dt)
      );
      this.hybridSprite.setScaleMultiplier(this.spriteScaleSmooth);
      this.hybridSprite.updateStationPulse(dt, elapsedSec, false);
      this.hybridSprite.setVisible(this.towerCount > 0);
    }
    if (this.towerCount > 0) {
      const topLayer = Math.floor((visibleTower - 1) / 9) + 1;
      this.towerBadgeSprite.position.set(
        this.towerCenter.x,
        this.towerCenter.y + topLayer * lh + 0.68 + Math.sin(elapsedSec * 3.5) * 0.06,
        this.towerCenter.z
      );
    }

    // 2. 飛翔アイテム更新
    this.flyingItemPool.beginFrame();
    for (let i = 0; i < this.poolSize; i++) {
      const slot = this.slots[i];
      if (!slot || !slot.active) {
        this.flyingSheafMesh.setMatrixAt(i, this.hiddenMatrix);
        this.flyingBaleMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      slot.elapsed += dt;
      const t = Math.min(1, slot.elapsed / slot.duration);

      if (t >= 1) {
        slot.active = false;
        slot.itemId = undefined;
        this.flyingSheafMesh.setMatrixAt(i, this.hiddenMatrix);
        this.flyingBaleMesh.setMatrixAt(i, this.hiddenMatrix);
        const cb = slot.onComplete;
        slot.onComplete = null;
        cb?.();
        continue;
      }

      const targetX = slot.trackPlayer ? playerPos.x : slot.endX;
      const targetY = slot.trackPlayer ? playerPos.y + slot.targetOffsetY : slot.endY;
      const targetZ = slot.trackPlayer ? playerPos.z : slot.endZ;

      const x = THREE.MathUtils.lerp(slot.startX, targetX, t);
      const z = THREE.MathUtils.lerp(slot.startZ, targetZ, t);
      const y = THREE.MathUtils.lerp(slot.startY, targetY, t) + 4 * t * (1 - t) * slot.arcHeight;

      const scale = t > 0.88 ? THREE.MathUtils.lerp(1.08, 0.72, (t - 0.88) / 0.12) : 1.04;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(t * 3.2 + slot.rotSeed, t * 4.5, 0);
      this.dummy.scale.setScalar(scale);
      this.dummy.updateMatrix();

      if (slot.itemId !== undefined) {
        this.flyingItemPool.pushInstance(slot.itemId, this.dummy.matrix);
        this.flyingSheafMesh.setMatrixAt(i, this.hiddenMatrix);
        this.flyingBaleMesh.setMatrixAt(i, this.hiddenMatrix);
      } else if (slot.kind === 'sheaf') {
        this.flyingSheafMesh.setMatrixAt(i, this.dummy.matrix);
        this.flyingBaleMesh.setMatrixAt(i, this.hiddenMatrix);
      } else {
        this.flyingBaleMesh.setMatrixAt(i, this.dummy.matrix);
        this.flyingSheafMesh.setMatrixAt(i, this.hiddenMatrix);
      }
    }
    this.flyingSheafMesh.instanceMatrix.needsUpdate = true;
    this.flyingBaleMesh.instanceMatrix.needsUpdate = true;
    this.flyingItemPool.endFrame();
  }

  private redrawTowerBadge(count: number): void {
    const ctx = this.towerBadgeCanvas.getContext('2d');
    if (!ctx) return;
    const w = this.towerBadgeCanvas.width;
    const h = this.towerBadgeCanvas.height;
    ctx.clearRect(0, 0, w, h);
    if (count > 0) {
      ctx.fillStyle = 'rgba(14, 24, 34, 0.95)';
      ctx.strokeStyle = '#ffd15c';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.roundRect(14, 12, w - 28, h - 24, 48);
      ctx.fill();
      ctx.stroke();

      const text = `${this.era.currencyIcon} ${count.toLocaleString('ja-JP')} ${this.era.currencyUnit}`;
      let size = 48;
      ctx.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      const measured = ctx.measureText(text).width;
      if (measured > w - 60) {
        size = Math.max(24, Math.floor((size * (w - 60)) / measured));
        ctx.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
      ctx.shadowBlur = 7;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 3;
      ctx.strokeStyle = '#071018';
      ctx.lineWidth = 9;
      ctx.strokeText(text, w / 2, h / 2 + 1);
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#ffe066';
      ctx.fillText(text, w / 2, h / 2 + 1);
    }
    this.towerBadgeTexture.needsUpdate = true;
  }

  public dispose(): void {
    this.hybridSprite?.dispose();
    for (const geo of this.ownedGeometries) geo.dispose();
    this.ownedGeometries.length = 0;
    for (const mat of this.ownedMaterials) mat.dispose();
    this.ownedMaterials.length = 0;
    this.towerBadgeTexture.dispose();
    this.towerMesh.dispose();
    this.flyingSheafMesh.dispose();
    this.flyingBaleMesh.dispose();
    this.flyingItemPool.dispose();
  }
}
