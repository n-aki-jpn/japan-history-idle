import * as THREE from 'three';

interface SparkleState {
  active: boolean;
  age: number;
  maxAge: number;
  angle: number;
  angVel: number;
  radius: number;
  radialSpeed: number;
  y: number;
  vy: number;
  scale: number;
  spin: number;
}

interface FloatingTextSlot {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  active: boolean;
  age: number;
  maxAge: number;
  baseYOffset: number;
  followPlayer: boolean;
  worldX: number;
  worldZ: number;
  scaleMult: number;
}

const PILLAR_DURATION = 0.95;
const TEXT_DURATION = 1.15;
const SPARKLE_COUNT = 36;
const TEXT_POOL_SIZE = 4;

/**
 * キャラ＆スタッフのレベルアップ時にプレイヤー周辺へ出現する3D祝福演出システム：
 * - プレイヤーに追従する半透明光の柱＋高輝度コア＋拡大衝撃波リング（0.95秒）
 * - 周囲を螺旋状に舞い上がる36個の InstancedMesh 八面体スター
 * - 頭上へポップアップする4スロットの CanvasTexture テキストプール（高速連打時は段積み）
 * すべて事前確保済みリソースで毎フレームの GC スパイクをゼロに抑える。
 */
export class LevelUpEffectSystem {
  public readonly group = new THREE.Group();

  private readonly outerPillarMesh: THREE.Mesh;
  private readonly innerPillarMesh: THREE.Mesh;
  private readonly shockwaveMesh: THREE.Mesh;
  private readonly outerPillarMat: THREE.MeshBasicMaterial;
  private readonly innerPillarMat: THREE.MeshBasicMaterial;
  private readonly shockwaveMat: THREE.MeshBasicMaterial;

  private readonly sparkleMesh: THREE.InstancedMesh;
  private readonly sparkleMat: THREE.MeshBasicMaterial;
  private readonly sparkles: SparkleState[] = [];

  private readonly textSlots: FloatingTextSlot[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly scratchObj = new THREE.Object3D();
  private readonly scratchColor = new THREE.Color();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  private pillarActive = false;
  private pillarAge = 0;
  private prevSparklesActive = false;

  constructor() {
    // 1. 光の柱（外側オーラ＋内側高輝度コア＋地面の衝撃波リング）
    const outerGeo = new THREE.CylinderGeometry(0.62, 0.88, 6.2, 18, 1, true);
    outerGeo.translate(0, 3.1, 0);
    this.geometries.push(outerGeo);
    this.outerPillarMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.outerPillarMesh = new THREE.Mesh(outerGeo, this.outerPillarMat);
    this.outerPillarMesh.visible = false;

    const innerGeo = new THREE.CylinderGeometry(0.24, 0.36, 6.4, 14, 1, true);
    innerGeo.translate(0, 3.2, 0);
    this.geometries.push(innerGeo);
    this.innerPillarMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.innerPillarMesh = new THREE.Mesh(innerGeo, this.innerPillarMat);
    this.innerPillarMesh.visible = false;

    const ringGeo = new THREE.RingGeometry(0.45, 0.72, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.geometries.push(ringGeo);
    this.shockwaveMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.shockwaveMesh = new THREE.Mesh(ringGeo, this.shockwaveMat);
    this.shockwaveMesh.visible = false;

    this.group.add(this.outerPillarMesh, this.innerPillarMesh, this.shockwaveMesh);

    // 2. 螺旋上昇スター（36 InstancedMesh）
    const sparkleGeo = new THREE.OctahedronGeometry(0.11, 0);
    this.geometries.push(sparkleGeo);
    this.sparkleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.sparkleMesh = new THREE.InstancedMesh(sparkleGeo, this.sparkleMat, SPARKLE_COUNT);
    this.sparkleMesh.frustumCulled = false;

    this.scratchColor.setHex(0xffffff);
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      this.sparkleMesh.setMatrixAt(i, this.hiddenMatrix);
      this.sparkleMesh.setColorAt(i, this.scratchColor);
      this.sparkles.push({
        active: false,
        age: 0,
        maxAge: 0.85,
        angle: 0,
        angVel: 4,
        radius: 0.7,
        radialSpeed: 0.3,
        y: 0.2,
        vy: 3,
        scale: 1,
        spin: 6,
      });
    }
    this.sparkleMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkleMesh.instanceColor) {
      this.sparkleMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.sparkleMesh);

    // 3. 頭上フローティングテキストプール（4スロット事前生成）
    for (let i = 0; i < TEXT_POOL_SIZE; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('LevelUpEffectSystem: 2D canvas context unavailable');
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;

      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 20;
      sprite.scale.set(3.2, 0.8, 1);
      this.group.add(sprite);

      this.textSlots.push({
        sprite,
        material,
        canvas,
        ctx,
        texture,
        active: false,
        age: 0,
        maxAge: TEXT_DURATION,
        baseYOffset: 0,
        followPlayer: true,
        worldX: 0,
        worldZ: 0,
        scaleMult: 1,
      });
    }
  }

  /** レベルアップ演出を発火（プレイヤー座標・見出し・テーマ色を指定） */
  public trigger(x: number, z: number, text: string, colorHex: number, textColor: string): void {
    // 1. 光の柱・衝撃波リングを再起動
    this.pillarActive = true;
    this.pillarAge = 0;
    this.outerPillarMat.color.setHex(colorHex);
    this.shockwaveMat.color.setHex(colorHex);
    this.outerPillarMesh.position.set(x, 0, z);
    this.innerPillarMesh.position.set(x, 0, z);
    this.shockwaveMesh.position.set(x, 0.06, z);
    this.outerPillarMesh.visible = true;
    this.innerPillarMesh.visible = true;
    this.shockwaveMesh.visible = true;

    // 2. 36個の螺旋スターを一斉放出
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      const s = this.sparkles[i];
      if (!s) continue;
      s.active = true;
      s.age = -((i % 6) * 0.032);
      s.maxAge = 0.72 + (i % 5) * 0.055;
      s.angle = (i / SPARKLE_COUNT) * Math.PI * 4 + (i % 3) * 0.4;
      s.angVel = 4.2 + (i % 4) * 0.85;
      s.radius = 0.42 + (i % 6) * 0.14;
      s.radialSpeed = 0.35 + (i % 3) * 0.18;
      s.y = 0.15 + (i % 4) * 0.18;
      s.vy = 2.5 + (i % 5) * 0.52;
      s.scale = 0.75 + (i % 4) * 0.18;
      s.spin = 5.5 + (i % 5) * 1.3;

      if (i % 3 === 0) {
        this.scratchColor.setHex(0xffffff);
      } else {
        this.scratchColor.setHex(colorHex);
      }
      this.sparkleMesh.setColorAt(i, this.scratchColor);
    }
    if (this.sparkleMesh.instanceColor) {
      this.sparkleMesh.instanceColor.needsUpdate = true;
    }

    // 3. 頭上ポップテキストを発火
    this.spawnPopText(x, z, text, textColor, { followPlayer: true, scaleMult: 1.0, duration: TEXT_DURATION });
  }

  /** 光の柱を伴わない軽量ポップテキストを発火（会心・コンボ・お宝・達成演出用・同時最大4件） */
  public spawnPopText(
    x: number,
    z: number,
    text: string,
    textColor: string,
    options?: { followPlayer?: boolean; scaleMult?: number; duration?: number }
  ): void {
    let chosen: FloatingTextSlot | null = null;
    let oldestActive: FloatingTextSlot | null = null;
    for (let i = 0; i < this.textSlots.length; i++) {
      const slot = this.textSlots[i];
      if (!slot) continue;
      if (slot.active) {
        slot.baseYOffset = Math.min(1.85, slot.baseYOffset + 0.56);
        if (!oldestActive || slot.age > oldestActive.age) {
          oldestActive = slot;
        }
      } else if (!chosen) {
        chosen = slot;
      }
    }
    const targetSlot = chosen ?? oldestActive;
    if (!targetSlot) return;

    this.renderTextSlot(targetSlot, text, textColor);
    targetSlot.active = true;
    targetSlot.age = 0;
    targetSlot.maxAge = options?.duration ?? 0.95;
    targetSlot.baseYOffset = 0;
    targetSlot.followPlayer = options?.followPlayer ?? false;
    targetSlot.worldX = x;
    targetSlot.worldZ = z;
    targetSlot.scaleMult = options?.scaleMult ?? 0.92;
    targetSlot.sprite.position.set(x, 2.0, z);
    targetSlot.sprite.visible = true;
    targetSlot.material.opacity = 1;
  }

  private renderTextSlot(slot: FloatingTextSlot, text: string, textColor: string): void {
    const { ctx, canvas } = slot;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 54px "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    // 濃い影と太い縁取りで明るい背景でもくっきり読めるようにする
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#0d1520';
    ctx.strokeText(text, canvas.width * 0.5, canvas.height * 0.52);

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = textColor;
    ctx.fillText(text, canvas.width * 0.5, canvas.height * 0.52);

    slot.texture.needsUpdate = true;
  }

  /** 毎フレーム更新（光の柱・螺旋スター・頭上テキストをプレイヤー座標に追従させる） */
  public update(dt: number, playerPos: THREE.Vector3): void {
    // 1. 光の柱・衝撃波リング
    if (this.pillarActive) {
      this.pillarAge += dt;
      if (this.pillarAge >= PILLAR_DURATION) {
        this.pillarActive = false;
        this.outerPillarMesh.visible = false;
        this.innerPillarMesh.visible = false;
        this.shockwaveMesh.visible = false;
      } else {
        const p = this.pillarAge / PILLAR_DURATION;
        const fadeOut = 1 - p;
        const pop = p < 0.12 ? p / 0.12 : 1;

        const outerRadiusScale = 0.85 + p * 0.35;
        this.outerPillarMesh.position.set(playerPos.x, 0, playerPos.z);
        this.outerPillarMesh.scale.set(outerRadiusScale, 0.5 + 0.5 * pop, outerRadiusScale);
        this.outerPillarMat.opacity = 0.42 * pop * fadeOut * fadeOut;

        const innerRadiusScale = 0.9 * (1 - p * 0.35);
        this.innerPillarMesh.position.set(playerPos.x, 0, playerPos.z);
        this.innerPillarMesh.scale.set(innerRadiusScale, 0.6 + 0.4 * pop, innerRadiusScale);
        this.innerPillarMat.opacity = 0.68 * pop * Math.pow(fadeOut, 1.4);

        const ringEase = 1 - Math.pow(1 - p, 2);
        const ringScale = 0.55 + ringEase * 3.1;
        this.shockwaveMesh.position.set(playerPos.x, 0.06, playerPos.z);
        this.shockwaveMesh.scale.setScalar(ringScale);
        this.shockwaveMat.opacity = 0.88 * Math.pow(fadeOut, 1.3);
      }
    }

    // 2. 螺旋スター（InstancedMesh）
    let anySparkle = false;
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      const s = this.sparkles[i];
      if (!s || !s.active) {
        if (this.prevSparklesActive) {
          this.sparkleMesh.setMatrixAt(i, this.hiddenMatrix);
        }
        continue;
      }

      s.age += dt;
      if (s.age < 0) {
        anySparkle = true;
        this.sparkleMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      if (s.age >= s.maxAge) {
        s.active = false;
        this.sparkleMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }

      anySparkle = true;
      const t = s.age / s.maxAge;
      const angle = s.angle + s.angVel * s.age;
      const radius = s.radius + s.radialSpeed * s.age;
      const px = playerPos.x + Math.cos(angle) * radius;
      const py = s.y + s.vy * s.age;
      const pz = playerPos.z + Math.sin(angle) * radius;

      const env = t < 0.18 ? t / 0.18 : (1 - t) / 0.82;
      const size = s.scale * Math.max(0.01, env);
      this.scratchObj.position.set(px, py, pz);
      this.scratchObj.rotation.set(s.age * s.spin, s.age * s.spin * 1.3, 0);
      this.scratchObj.scale.setScalar(size);
      this.scratchObj.updateMatrix();
      this.sparkleMesh.setMatrixAt(i, this.scratchObj.matrix);
    }
    if (anySparkle || this.prevSparklesActive) {
      this.sparkleMesh.instanceMatrix.needsUpdate = true;
    }
    this.prevSparklesActive = anySparkle;

    // 3. 頭上フローティングテキスト（4スロット）
    for (let i = 0; i < this.textSlots.length; i++) {
      const slot = this.textSlots[i];
      if (!slot || !slot.active) continue;

      slot.age += dt;
      if (slot.age >= slot.maxAge) {
        slot.active = false;
        slot.sprite.visible = false;
        continue;
      }

      const t = slot.age / slot.maxAge;
      // 0.18秒で弾むようにポップインし、後半0.30秒で滑らかにフェードアウト
      const popScale =
        t < 0.16
          ? 0.45 + (t / 0.16) * 0.73
          : t < 0.28
            ? 1.18 - ((t - 0.16) / 0.12) * 0.18
            : 1.0;
      const riseEase = 1 - Math.pow(1 - t, 2.1);
      const y = 2.0 + riseEase * 1.6 + slot.baseYOffset;

      const fade = t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
      const sx = slot.followPlayer ? playerPos.x : slot.worldX;
      const sz = slot.followPlayer ? playerPos.z : slot.worldZ;
      slot.sprite.position.set(sx, y, sz);
      slot.sprite.scale.set(3.2 * popScale * slot.scaleMult, 0.8 * popScale * slot.scaleMult, 1);
      slot.material.opacity = fade;
    }
  }

  /** 全ジオメトリ・マテリアル・テクスチャ・InstancedMesh を破棄 */
  public dispose(): void {
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i]?.dispose();
    }
    this.geometries.length = 0;

    this.outerPillarMat.dispose();
    this.innerPillarMat.dispose();
    this.shockwaveMat.dispose();
    this.sparkleMat.dispose();
    this.sparkleMesh.dispose();

    for (let i = 0; i < this.textSlots.length; i++) {
      const slot = this.textSlots[i];
      if (!slot) continue;
      slot.texture.dispose();
      slot.material.dispose();
    }
    this.textSlots.length = 0;
    this.group.clear();
  }
}
