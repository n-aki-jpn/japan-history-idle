import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';

/**
 * プレイヤーちびキャラ（縄文・弥生：貫頭衣＋みずら髪型）と
 * 移動加速度に応じて遅れてしなる背中の荷物スタック（InstancedMesh）
 */
export class PlayerController {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3(0, 0, 0);

  private readonly bodyPivot = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();

  // 背中に積む稲穂束 InstancedMesh（ワールド空間ではなくシーン直下に置いても良いが、
  // プレイヤー回転に左右されない慣性表現のためシーン直下 InstancedMesh で高速計算する）
  public readonly cargoInstancedMesh: THREE.InstancedMesh;
  private readonly cargoGeometry: THREE.BufferGeometry;
  private readonly maxVisualStack = 24;

  private maxCapacity = 10;
  private readonly carriedValues: number[] = [];

  // 歩行＆収穫アニメーション状態
  private walkCycle = 0;
  private facingAngle = Math.PI * 0.25;
  private harvestSwingTimer = 0;

  // 二次アニメーション（慣性しなり）用の速度・バネ状態
  private velX = 0;
  private velZ = 0;
  private swayX = 0;
  private swayZ = 0;
  private swayVelX = 0;
  private swayVelZ = 0;

  // 行列計算用の再利用一時オブジェクト（GCゼロ）
  private readonly dummyObj = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];

  constructor(palette: ToonMaterialPalette) {
    this.buildChibiCharacter(palette);

    // 稲穂束ジオメトリ（黄金の束＋縄バンドを1メッシュ風の可愛いカプセルボックスで表現）
    this.cargoGeometry = new THREE.BoxGeometry(0.42, 0.14, 0.26);
    this.ownedGeometries.push(this.cargoGeometry);

    const sheafMat = palette.toon('cargo_rice_sheaf', 0xf3c64f, 0x4a3400, 0.12);
    this.cargoInstancedMesh = new THREE.InstancedMesh(
      this.cargoGeometry,
      sheafMat,
      this.maxVisualStack
    );
    this.cargoInstancedMesh.castShadow = true;
    this.cargoInstancedMesh.frustumCulled = false;

    for (let i = 0; i < this.maxVisualStack; i++) {
      this.cargoInstancedMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.cargoInstancedMesh.instanceMatrix.needsUpdate = true;
  }

  private buildChibiCharacter(palette: ToonMaterialPalette): void {
    const skinMat = palette.toon('player_skin', 0xffd7b5);
    const tunicMat = palette.toon('player_jomon_tunic', 0xd8b384);
    const ropeBeltMat = palette.toon('player_jomon_belt', 0x7b4a2b);
    const headbandMat = palette.toon('player_headband', 0xd9534f);
    const hairMat = palette.toon('player_hair', 0x2f241f);
    const eyeMat = palette.basic('player_eye', { color: 0x1e1815 });
    const shadowMat = palette.basic('player_shadow', {
      color: 0x0b2218,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });

    // 柔らかい接地丸影
    const shadowGeo = new THREE.CircleGeometry(0.42, 20);
    shadowGeo.rotateX(-Math.PI / 2);
    this.ownedGeometries.push(shadowGeo);
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.02;
    this.group.add(shadowMesh);

    this.group.add(this.bodyPivot);

    // 貫頭衣（台形ぎみの丸みあるチュニック胴体）
    const torsoGeo = new THREE.CylinderGeometry(0.24, 0.32, 0.48, 12);
    this.ownedGeometries.push(torsoGeo);
    const torso = new THREE.Mesh(torsoGeo, tunicMat);
    torso.position.y = 0.44;
    torso.castShadow = true;
    this.bodyPivot.add(torso);

    // 縄目の腰帯
    const beltGeo = new THREE.CylinderGeometry(0.29, 0.3, 0.09, 12);
    this.ownedGeometries.push(beltGeo);
    const belt = new THREE.Mesh(beltGeo, ropeBeltMat);
    belt.position.y = 0.36;
    this.bodyPivot.add(belt);

    // 背負い籠（背中の荷物の土台）
    const basketGeo = new THREE.BoxGeometry(0.32, 0.22, 0.2);
    this.ownedGeometries.push(basketGeo);
    const basket = new THREE.Mesh(basketGeo, ropeBeltMat);
    basket.position.set(0, 0.5, -0.24);
    basket.castShadow = true;
    this.bodyPivot.add(basket);

    // 大きなデフォルメ頭部
    const headGeo = new THREE.SphereGeometry(0.31, 16, 14);
    this.ownedGeometries.push(headGeo);
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 0.92;
    head.castShadow = true;
    this.bodyPivot.add(head);

    // 髪キャップ＋古代の「みずら（耳横の結び髪）」
    const hairCapGeo = new THREE.SphereGeometry(0.325, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58);
    this.ownedGeometries.push(hairCapGeo);
    const hairCap = new THREE.Mesh(hairCapGeo, hairMat);
    hairCap.position.y = 0.94;
    hairCap.rotation.x = -0.14;
    this.bodyPivot.add(hairCap);

    const mizuraGeo = new THREE.SphereGeometry(0.11, 10, 10);
    this.ownedGeometries.push(mizuraGeo);
    const leftBun = new THREE.Mesh(mizuraGeo, hairMat);
    leftBun.position.set(-0.31, 0.88, 0.02);
    const rightBun = new THREE.Mesh(mizuraGeo, hairMat);
    rightBun.position.set(0.31, 0.88, 0.02);
    this.bodyPivot.add(leftBun, rightBun);

    // 赤い鉢巻
    const bandGeo = new THREE.TorusGeometry(0.305, 0.035, 8, 20);
    bandGeo.rotateX(Math.PI / 2);
    this.ownedGeometries.push(bandGeo);
    const headband = new THREE.Mesh(bandGeo, headbandMat);
    headband.position.y = 0.99;
    this.bodyPivot.add(headband);

    // つぶらな目（Z+ が正面）
    const eyeGeo = new THREE.SphereGeometry(0.042, 8, 8);
    this.ownedGeometries.push(eyeGeo);
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.11, 0.9, 0.28);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.11, 0.9, 0.28);
    this.bodyPivot.add(leftEye, rightEye);

    // 両腕・両脚
    const limbGeo = new THREE.CapsuleGeometry(0.075, 0.16, 4, 8);
    this.ownedGeometries.push(limbGeo);

    const lArmMesh = new THREE.Mesh(limbGeo, skinMat);
    lArmMesh.position.y = -0.11;
    lArmMesh.castShadow = true;
    this.leftArm.position.set(-0.31, 0.62, 0);
    this.leftArm.add(lArmMesh);

    const rArmMesh = new THREE.Mesh(limbGeo, skinMat);
    rArmMesh.position.y = -0.11;
    rArmMesh.castShadow = true;
    this.rightArm.position.set(0.31, 0.62, 0);
    this.rightArm.add(rArmMesh);

    const lLegMesh = new THREE.Mesh(limbGeo, skinMat);
    lLegMesh.position.y = -0.1;
    this.leftLeg.position.set(-0.12, 0.22, 0);
    this.leftLeg.add(lLegMesh);

    const rLegMesh = new THREE.Mesh(limbGeo, skinMat);
    rLegMesh.position.y = -0.1;
    this.rightLeg.position.set(0.12, 0.22, 0);
    this.rightLeg.add(rLegMesh);

    this.bodyPivot.add(this.leftArm, this.rightArm, this.leftLeg, this.rightLeg);
  }

  public getCarryCount(): number {
    return this.carriedValues.length;
  }

  public getMaxCapacity(): number {
    return this.maxCapacity;
  }

  public isFull(): boolean {
    return this.carriedValues.length >= this.maxCapacity;
  }

  /** 背中の次段のワールド着地座標を取得（収穫飛翔ターゲット用） */
  public getStackTopWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const idx = this.carriedValues.length;
    const backX = -Math.sin(this.facingAngle) * 0.26;
    const backZ = -Math.cos(this.facingAngle) * 0.26;
    return out.set(
      this.position.x + backX,
      this.position.y + 0.62 + idx * 0.145,
      this.position.z + backZ
    );
  }

  /** 収穫した資源1束を背中に追加 */
  public pushCargo(currencyValue: number): boolean {
    if (this.carriedValues.length >= this.maxCapacity) return false;
    this.carriedValues.push(currencyValue);
    return true;
  }

  /** 背中の最上段から資源1束を取り出して納品へ回す */
  public popCargo(): number | null {
    const val = this.carriedValues.pop();
    return val !== undefined ? val : null;
  }

  /** 収穫モーションを再生 */
  public triggerHarvestSwing(): void {
    this.harvestSwingTimer = 0.22;
  }

  /** 毎フレームの移動・歩行モーション・背中スタック慣性しなり更新 */
  public update(
    dt: number,
    moveWorldX: number,
    moveWorldZ: number,
    moveMagnitude: number,
    clampPosition: (prevX: number, prevZ: number, nextX: number, nextZ: number, out: THREE.Vector3) => void
  ): void {
    const moveSpeed = 5.4;
    const targetVx = moveWorldX * moveSpeed;
    const targetVz = moveWorldZ * moveSpeed;

    // 加速度（速度変化）から背中の荷物の慣性しなり力を駆動
    const accelX = (targetVx - this.velX) / Math.max(0.008, dt);
    const accelZ = (targetVz - this.velZ) / Math.max(0.008, dt);

    const velLerp = 1 - Math.exp(-16 * dt);
    this.velX = THREE.MathUtils.lerp(this.velX, targetVx, velLerp);
    this.velZ = THREE.MathUtils.lerp(this.velZ, targetVz, velLerp);

    const prevX = this.position.x;
    const prevZ = this.position.z;
    const rawNextX = prevX + this.velX * dt;
    const rawNextZ = prevZ + this.velZ * dt;

    clampPosition(prevX, prevZ, rawNextX, rawNextZ, this.position);
    this.group.position.copy(this.position);

    // 向きと歩行アニメーション
    const actualSpeed = Math.hypot(this.velX, this.velZ);
    if (moveMagnitude > 0.05 && actualSpeed > 0.15) {
      const targetAngle = Math.atan2(this.velX, this.velZ);
      let diff = targetAngle - this.facingAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.facingAngle += diff * (1 - Math.exp(-14 * dt));

      this.walkCycle += dt * (8 + moveMagnitude * 7);
      const bob = Math.abs(Math.sin(this.walkCycle)) * 0.09;
      this.bodyPivot.position.y = bob;
      this.bodyPivot.rotation.z = Math.sin(this.walkCycle) * 0.06;

      const swing = Math.sin(this.walkCycle) * 0.65;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.8;
      this.rightArm.rotation.x = swing * 0.8;
    } else {
      this.bodyPivot.position.y = THREE.MathUtils.lerp(this.bodyPivot.position.y, 0, 1 - Math.exp(-12 * dt));
      this.bodyPivot.rotation.z = THREE.MathUtils.lerp(this.bodyPivot.rotation.z, 0, 1 - Math.exp(-12 * dt));
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0, 1 - Math.exp(-12 * dt));
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, 0, 1 - Math.exp(-12 * dt));
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, 0, 1 - Math.exp(-12 * dt));
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, 0, 1 - Math.exp(-12 * dt));
    }

    if (this.harvestSwingTimer > 0) {
      this.harvestSwingTimer = Math.max(0, this.harvestSwingTimer - dt);
      const p = this.harvestSwingTimer / 0.22;
      this.rightArm.rotation.x = -Math.sin(p * Math.PI) * 1.45;
    }

    this.bodyPivot.rotation.y = this.facingAngle;

    // 二次アニメーション（バネ減衰系）：急発進・急旋回・急停止で背中の束がグニャッとしなる
    const stiffness = 62;
    const damping = 9.2;
    const forceX = THREE.MathUtils.clamp(-accelX * 0.022 - this.velX * 0.035, -1.6, 1.6);
    const forceZ = THREE.MathUtils.clamp(-accelZ * 0.022 - this.velZ * 0.035, -1.6, 1.6);

    this.swayVelX += (forceX * 14 - stiffness * this.swayX - damping * this.swayVelX) * dt;
    this.swayVelZ += (forceZ * 14 - stiffness * this.swayZ - damping * this.swayVelZ) * dt;
    this.swayX = THREE.MathUtils.clamp(this.swayX + this.swayVelX * dt, -0.55, 0.55);
    this.swayZ = THREE.MathUtils.clamp(this.swayZ + this.swayVelZ * dt, -0.55, 0.55);

    this.updateCargoStackMatrices();
  }

  private updateCargoStackMatrices(): void {
    const count = Math.min(this.carriedValues.length, this.maxVisualStack);
    const backOffsetX = -Math.sin(this.facingAngle) * 0.26;
    const backOffsetZ = -Math.cos(this.facingAngle) * 0.26;
    const bodyBounceY = this.bodyPivot.position.y;

    for (let i = 0; i < this.maxVisualStack; i++) {
      if (i >= count) {
        this.cargoInstancedMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }

      // 上段ほど二次関数的に大きく遅れてしなる
      const heightFactor = Math.pow((i + 1) / 6, 1.32);
      const bendX = this.swayX * heightFactor;
      const bendZ = this.swayZ * heightFactor;

      this.dummyObj.position.set(
        this.position.x + backOffsetX + bendX,
        this.position.y + 0.62 + bodyBounceY + i * 0.145,
        this.position.z + backOffsetZ + bendZ
      );
      this.dummyObj.rotation.set(
        bendZ * 0.55,
        this.facingAngle + (i % 2 === 0 ? 0.05 : -0.05),
        -bendX * 0.55
      );
      this.dummyObj.scale.set(1, 1, 1);
      this.dummyObj.updateMatrix();
      this.cargoInstancedMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    this.cargoInstancedMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const geo of this.ownedGeometries) {
      geo.dispose();
    }
    this.ownedGeometries.length = 0;
  }
}
