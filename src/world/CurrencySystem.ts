import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';

interface FlyingSlot {
  active: boolean;
  kind: 'sheaf' | 'bale';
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

/**
 * 立体通貨タワー（3×3×N 俵積み InstancedMesh）＆
 * 収穫・納品・マグネット回収・拡張パッド放物線投入の飛翔オブジェクトプール
 */
export class CurrencySystem {
  public readonly group = new THREE.Group();

  private readonly towerCenter = new THREE.Vector3();
  private readonly towerMesh: THREE.InstancedMesh;
  private readonly maxTowerInstances = 144; // 3×3×16段
  private towerCount = 0;
  private readonly balePopTimers = new Float32Array(144);

  // タワー上部の所持枚数ラベルスプライト
  private readonly towerBadgeSprite: THREE.Sprite;
  private readonly towerBadgeCanvas: HTMLCanvasElement;
  private readonly towerBadgeTexture: THREE.CanvasTexture;
  private lastBadgeCount = -1;

  // 飛翔演出プール（GCゼロの固定配列＋InstancedMesh 2種）
  private readonly poolSize = 64;
  private readonly slots: FlyingSlot[] = [];
  private readonly flyingSheafMesh: THREE.InstancedMesh;
  private readonly flyingBaleMesh: THREE.InstancedMesh;

  private readonly dummy = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  constructor(palette: ToonMaterialPalette, towerWorldX: number, towerWorldZ: number) {
    this.towerCenter.set(towerWorldX, 0.16, towerWorldZ);

    // 米俵ジオメトリ（横向き円柱で丸みある俵を表現）
    const baleGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.4, 12);
    baleGeo.rotateZ(Math.PI / 2);
    this.ownedGeometries.push(baleGeo);

    const baleMat = palette.toon('currency_rice_bale', 0xeec45e, 0x5c3d00, 0.14);
    this.towerMesh = new THREE.InstancedMesh(baleGeo, baleMat, this.maxTowerInstances);
    this.towerMesh.castShadow = true;
    this.towerMesh.receiveShadow = true;
    this.towerMesh.frustumCulled = false;

    for (let i = 0; i < this.maxTowerInstances; i++) {
      this.towerMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.towerMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.towerMesh);

    // タワー頭上ラベル
    this.towerBadgeCanvas = document.createElement('canvas');
    this.towerBadgeCanvas.width = 256;
    this.towerBadgeCanvas.height = 88;
    this.towerBadgeTexture = new THREE.CanvasTexture(this.towerBadgeCanvas);
    this.towerBadgeTexture.colorSpace = THREE.SRGBColorSpace;
    const spriteMat = new THREE.SpriteMaterial({
      map: this.towerBadgeTexture,
      transparent: true,
      depthTest: false,
    });
    this.ownedMaterials.push(spriteMat);
    this.towerBadgeSprite = new THREE.Sprite(spriteMat);
    this.towerBadgeSprite.scale.set(1.65, 0.56, 1);
    this.towerBadgeSprite.renderOrder = 15;
    this.group.add(this.towerBadgeSprite);

    // 飛翔用メッシュ（稲穂束＆米俵）
    const sheafGeo = new THREE.BoxGeometry(0.38, 0.14, 0.24);
    this.ownedGeometries.push(sheafGeo);
    const sheafMat = palette.toon('flying_sheaf', 0xf5cc55, 0x4a3500, 0.12);

    this.flyingSheafMesh = new THREE.InstancedMesh(sheafGeo, sheafMat, this.poolSize);
    this.flyingSheafMesh.castShadow = true;
    this.flyingSheafMesh.frustumCulled = false;

    this.flyingBaleMesh = new THREE.InstancedMesh(baleGeo, baleMat, this.poolSize);
    this.flyingBaleMesh.castShadow = true;
    this.flyingBaleMesh.frustumCulled = false;

    for (let i = 0; i < this.poolSize; i++) {
      this.slots.push({
        active: false,
        kind: 'bale',
        startX: 0,
        startY: 0,
        startZ: 0,
        endX: 0,
        endY: 0,
        endZ: 0,
        trackPlayer: false,
        targetOffsetY: 0.65,
        arcHeight: 1.2,
        elapsed: 0,
        duration: 0.25,
        rotSeed: i * 1.1,
        onComplete: null,
      });
      this.flyingSheafMesh.setMatrixAt(i, this.hiddenMatrix);
      this.flyingBaleMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.flyingSheafMesh.instanceMatrix.needsUpdate = true;
    this.flyingBaleMesh.instanceMatrix.needsUpdate = true;

    this.group.add(this.flyingSheafMesh, this.flyingBaleMesh);

    // 初期状態で3俵積んでおき、起動直後から立体通貨タワーが見える＆回収できるようにする
    this.addTowerBales(3);
  }

  public getTowerPosition(): THREE.Vector3 {
    return this.towerCenter;
  }

  public getTowerCount(): number {
    return this.towerCount;
  }

  /** 指定インデックスの俵のワールド座標を計算（3×3の井桁積み） */
  public computeBalePosition(index: number, out: THREE.Vector3): THREE.Vector3 {
    const clamped = Math.min(index, this.maxTowerInstances - 1);
    const layer = Math.floor(clamped / 9);
    const inLayer = clamped % 9;
    const row = Math.floor(inLayer / 3) - 1;
    const col = (inLayer % 3) - 1;

    const dx = col * 0.48;
    const dz = row * 0.36;
    const dy = layer * 0.27;

    return out.set(
      this.towerCenter.x + dx,
      this.towerCenter.y + dy,
      this.towerCenter.z + dz
    );
  }

  /** 通貨タワーに米俵を追加 */
  public addTowerBales(amount: number): void {
    const prev = this.towerCount;
    this.towerCount += amount;
    const newVis = Math.min(this.towerCount, this.maxTowerInstances);
    for (let i = Math.min(prev, this.maxTowerInstances); i < newVis; i++) {
      this.balePopTimers[i] = 0.001; // バウンス出現開始
    }
  }

  /** 通貨タワー最上段から1俵取り出す（マグネット回収用） */
  public popOneTowerBale(outPos: THREE.Vector3): boolean {
    if (this.towerCount <= 0) return false;
    const topIndex = this.towerCount - 1;
    this.computeBalePosition(topIndex, outPos);
    this.towerCount -= 1;
    return true;
  }

  /** 放物線飛翔アイテムをプールから1つ発射 */
  public spawnFlyingItem(params: {
    kind: 'sheaf' | 'bale';
    startX: number;
    startY: number;
    startZ: number;
    endX: number;
    endY: number;
    endZ: number;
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
        // スプリングオーバーシュート
        const c1 = 1.70158;
        const c3 = c1 + 1;
        popScale = 1 + c3 * Math.pow(nextT - 1, 3) + c1 * Math.pow(nextT - 1, 2);
      }

      this.dummy.position.set(
        this.towerCenter.x + col * 0.48,
        this.towerCenter.y + layer * 0.27,
        this.towerCenter.z + row * 0.36
      );
      // 段ごとに向きを交互に変えて本物の俵積みに見せる
      this.dummy.rotation.set(0, layer % 2 === 1 ? Math.PI * 0.5 : 0, 0);
      this.dummy.scale.setScalar(popScale);
      this.dummy.updateMatrix();
      this.towerMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.towerMesh.instanceMatrix.needsUpdate = true;

    // タワーバッジ更新
    if (this.towerCount !== this.lastBadgeCount) {
      this.lastBadgeCount = this.towerCount;
      this.redrawTowerBadge(this.towerCount);
    }
    this.towerBadgeSprite.visible = this.towerCount > 0;
    if (this.towerCount > 0) {
      const topLayer = Math.floor((Math.min(this.towerCount, this.maxTowerInstances) - 1) / 9) + 1;
      this.towerBadgeSprite.position.set(
        this.towerCenter.x,
        this.towerCenter.y + topLayer * 0.27 + 0.55 + Math.sin(elapsedSec * 3.5) * 0.06,
        this.towerCenter.z
      );
    }

    // 2. 飛翔アイテム更新
    for (let i = 0; i < this.poolSize; i++) {
      const slot = this.slots[i];
      if (!slot || !slot.active) {
        this.flyingSheafMesh.setMatrixAt(i, this.hiddenMatrix);
        this.flyingBaleMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }

      slot.elapsed += dt;
      const t = Math.min(1, slot.elapsed / slot.duration);

      const targetX = slot.trackPlayer ? playerPos.x : slot.endX;
      const targetY = slot.trackPlayer ? playerPos.y + slot.targetOffsetY : slot.endY;
      const targetZ = slot.trackPlayer ? playerPos.z : slot.endZ;

      // 滑らかな放物線補間
      const x = THREE.MathUtils.lerp(slot.startX, targetX, t);
      const z = THREE.MathUtils.lerp(slot.startZ, targetZ, t);
      const baseY = THREE.MathUtils.lerp(slot.startY, targetY, t);
      const parabola = 4 * t * (1 - t) * slot.arcHeight;
      const y = baseY + parabola;

      const scale = t > 0.88 ? THREE.MathUtils.lerp(1.08, 0.72, (t - 0.88) / 0.12) : 1.04;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(t * 3.2 + slot.rotSeed, t * 4.5, 0);
      this.dummy.scale.setScalar(scale);
      this.dummy.updateMatrix();

      if (slot.kind === 'sheaf') {
        this.flyingSheafMesh.setMatrixAt(i, this.dummy.matrix);
        this.flyingBaleMesh.setMatrixAt(i, this.hiddenMatrix);
      } else {
        this.flyingBaleMesh.setMatrixAt(i, this.dummy.matrix);
        this.flyingSheafMesh.setMatrixAt(i, this.hiddenMatrix);
      }

      if (t >= 1) {
        slot.active = false;
        this.flyingSheafMesh.setMatrixAt(i, this.hiddenMatrix);
        this.flyingBaleMesh.setMatrixAt(i, this.hiddenMatrix);
        const cb = slot.onComplete;
        slot.onComplete = null;
        cb?.();
      }
    }

    this.flyingSheafMesh.instanceMatrix.needsUpdate = true;
    this.flyingBaleMesh.instanceMatrix.needsUpdate = true;
  }

  private redrawTowerBadge(count: number): void {
    const ctx = this.towerBadgeCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 256, 88);
    if (count <= 0) {
      this.towerBadgeTexture.needsUpdate = true;
      return;
    }

    ctx.fillStyle = 'rgba(22, 34, 24, 0.88)';
    ctx.strokeStyle = '#ffd15c';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(14, 10, 228, 68, 34);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffd15c';
    ctx.font = '900 34px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`🌾 ${count} 俵`, 128, 45);

    this.towerBadgeTexture.needsUpdate = true;
  }

  public dispose(): void {
    for (const geo of this.ownedGeometries) {
      geo.dispose();
    }
    this.ownedGeometries.length = 0;
    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;
    this.towerBadgeTexture.dispose();
  }
}

