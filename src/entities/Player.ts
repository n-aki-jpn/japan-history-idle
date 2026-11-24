import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import type { EraConfig } from '../types/game';

/**
 * プレイヤーちびキャラ（時代別衣装：貫頭衣 / 着物＋ちょんまげ / 洋装＋帽子 / テックウェア）と
 * 移動加速度に応じて遅れてしなる背中の荷物スタック（InstancedMesh）。
 * 時代進化時は新しいインスタンスを生成し、旧インスタンスを dispose() する。
 */
export class PlayerController {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3(0, 0, 0);

  private readonly bodyPivot = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();

  public readonly cargoInstancedMesh: THREE.InstancedMesh;
  private readonly maxVisualStack = 40;

  private maxCapacity = 10;
  private moveSpeed = 5.4;
  private readonly carriedValues: number[] = [];

  private walkCycle = 0;
  private facingAngle = Math.PI * 0.25;
  private harvestSwingTimer = 0;

  private velX = 0;
  private velZ = 0;
  private swayX = 0;
  private swayZ = 0;
  private swayVelX = 0;
  private swayVelZ = 0;

  private readonly dummyObj = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];

  constructor(palette: ToonMaterialPalette, era: EraConfig) {
    this.buildChibiCharacter(palette, era);

    const cargoGeometry = new THREE.BoxGeometry(0.42, 0.14, 0.26);
    this.ownedGeometries.push(cargoGeometry);
    const cargoMat = palette.toon('player_cargo', era.cargoColor, 0x222222, 0.12);
    this.cargoInstancedMesh = new THREE.InstancedMesh(cargoGeometry, cargoMat, this.maxVisualStack);
    this.cargoInstancedMesh.castShadow = true;
    this.cargoInstancedMesh.frustumCulled = false;
    for (let i = 0; i < this.maxVisualStack; i++) this.cargoInstancedMesh.setMatrixAt(i, this.hiddenMatrix);
    this.cargoInstancedMesh.instanceMatrix.needsUpdate = true;
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.ownedGeometries.push(g);
    return g;
  }

  private buildChibiCharacter(palette: ToonMaterialPalette, era: EraConfig): void {
    const id = era.id;
    const skinMat = palette.toon('player_skin', 0xffd7b5);
    const hairMat = palette.toon('player_hair', 0x2f241f);
    const eyeMat = palette.basic('player_eye', { color: 0x1e1815 });
    const shadowMat = palette.basic('player_shadow', { color: 0x0b2218, transparent: true, opacity: 0.3, depthWrite: false });

    const torsoColor = id === 'jomon' ? 0xd8b384 : id === 'edo' ? 0x2e4a8a : id === 'meiji' ? 0x24324f : 0xf4f8ff;
    const beltColor = id === 'jomon' ? 0x7b4a2b : id === 'edo' ? 0xf0f0f0 : id === 'meiji' ? 0x1b2336 : 0x38e8ff;
    const legColor = id === 'jomon' ? 0xffd7b5 : id === 'edo' ? 0xe8e4da : id === 'meiji' ? 0x1c2433 : 0x2b3a55;
    const tunicMat = palette.toon('player_torso', torsoColor);
    const beltMat = id === 'reiwa' ? palette.basic('player_belt', { color: beltColor }) : palette.toon('player_belt', beltColor);
    const legMat = palette.toon('player_leg', legColor);
    const basketMat = palette.toon('player_basket', id === 'reiwa' ? 0x2b3a55 : 0x7b4a2b);

    const shadowGeo = this.geo(new THREE.CircleGeometry(0.42, 20));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.02;
    this.group.add(shadowMesh);
    this.group.add(this.bodyPivot);

    const add = (geometry: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, cast = true): THREE.Mesh => {
      const m = new THREE.Mesh(this.geo(geometry), mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      this.bodyPivot.add(m);
      return m;
    };

    add(new THREE.CylinderGeometry(0.24, 0.32, 0.48, 12), tunicMat, 0, 0.44, 0);
    add(new THREE.CylinderGeometry(0.29, 0.3, 0.09, 12), beltMat, 0, 0.36, 0, false);
    add(new THREE.BoxGeometry(0.32, 0.22, 0.2), basketMat, 0, 0.5, -0.24);
    add(new THREE.SphereGeometry(0.31, 16, 14), skinMat, 0, 0.92, 0);

    // 目（Z+ が正面）。令和はバイザーで隠す
    if (id !== 'reiwa') {
      add(new THREE.SphereGeometry(0.042, 8, 8), eyeMat, -0.11, 0.9, 0.28, false);
      add(new THREE.SphereGeometry(0.042, 8, 8), eyeMat, 0.11, 0.9, 0.28, false);
    }

    // 髪・帽子（時代別）
    const hairCap = add(
      new THREE.SphereGeometry(0.325, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      id === 'reiwa' ? palette.toon('player_helmet', 0xf4f8ff) : hairMat,
      0, 0.94, 0
    );
    hairCap.rotation.x = -0.14;

    if (id === 'jomon') {
      add(new THREE.SphereGeometry(0.11, 10, 10), hairMat, -0.31, 0.88, 0.02);
      add(new THREE.SphereGeometry(0.11, 10, 10), hairMat, 0.31, 0.88, 0.02);
      const band = add(new THREE.TorusGeometry(0.305, 0.035, 8, 20), palette.toon('player_headband', 0xd9534f), 0, 0.99, 0, false);
      band.rotation.x = Math.PI / 2;
    } else if (id === 'edo') {
      const knot = add(new THREE.CylinderGeometry(0.05, 0.06, 0.28, 8), hairMat, 0, 1.28, 0.05);
      knot.rotation.x = 0.7;
      add(new THREE.SphereGeometry(0.08, 8, 8), hairMat, 0, 1.2, 0, false);
    } else if (id === 'meiji') {
      add(new THREE.CylinderGeometry(0.33, 0.34, 0.12, 14), palette.toon('player_cap', 0x1b2336), 0, 1.16, 0);
      add(new THREE.BoxGeometry(0.46, 0.04, 0.2), palette.toon('player_cap', 0x1b2336), 0, 1.1, 0.3, false);
      add(new THREE.BoxGeometry(0.08, 0.2, 0.03), palette.toon('player_tie', 0xc0392b), 0, 0.5, 0.31, false);
    } else {
      add(new THREE.BoxGeometry(0.5, 0.11, 0.06), palette.basic('player_visor', { color: 0x38e8ff }), 0, 0.92, 0.29, false);
    }

    // 両腕・両脚
    const limbGeo = this.geo(new THREE.CapsuleGeometry(0.075, 0.16, 4, 8));
    const armMat = id === 'jomon' ? skinMat : tunicMat;
    const mkLimb = (holder: THREE.Group, mat: THREE.Material, px: number, py: number, off: number): void => {
      const mesh = new THREE.Mesh(limbGeo, mat);
      mesh.position.y = off;
      mesh.castShadow = true;
      holder.position.set(px, py, 0);
      holder.add(mesh);
      this.bodyPivot.add(holder);
    };
    mkLimb(this.leftArm, armMat, -0.31, 0.62, -0.11);
    mkLimb(this.rightArm, armMat, 0.31, 0.62, -0.11);
    mkLimb(this.leftLeg, legMat, -0.12, 0.22, -0.1);
    mkLimb(this.rightLeg, legMat, 0.12, 0.22, -0.1);
  }

  /** 強化レベルを反映（背中容量・移動速度） */
  public setUpgradeLevels(carryLevel: number, speedLevel: number): void {
    this.maxCapacity = Math.min(this.maxVisualStack, 10 + (carryLevel - 1) * 4);
    this.moveSpeed = 5.4 * (1 + (speedLevel - 1) * 0.14);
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

  public clearCargo(): void {
    this.carriedValues.length = 0;
  }

  public getStackTopWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const idx = this.carriedValues.length;
    const backX = -Math.sin(this.facingAngle) * 0.26;
    const backZ = -Math.cos(this.facingAngle) * 0.26;
    return out.set(this.position.x + backX, this.position.y + 0.62 + idx * 0.145, this.position.z + backZ);
  }

  public pushCargo(currencyValue: number): boolean {
    if (this.carriedValues.length >= this.maxCapacity) return false;
    this.carriedValues.push(currencyValue);
    return true;
  }

  public popCargo(): number | null {
    const val = this.carriedValues.pop();
    return val !== undefined ? val : null;
  }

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
    const targetVx = moveWorldX * this.moveSpeed;
    const targetVz = moveWorldZ * this.moveSpeed;

    const accelX = (targetVx - this.velX) / Math.max(0.008, dt);
    const accelZ = (targetVz - this.velZ) / Math.max(0.008, dt);

    const velLerp = 1 - Math.exp(-16 * dt);
    this.velX = THREE.MathUtils.lerp(this.velX, targetVx, velLerp);
    this.velZ = THREE.MathUtils.lerp(this.velZ, targetVz, velLerp);

    const prevX = this.position.x;
    const prevZ = this.position.z;
    clampPosition(prevX, prevZ, prevX + this.velX * dt, prevZ + this.velZ * dt, this.position);
    this.group.position.copy(this.position);

    const actualSpeed = Math.hypot(this.velX, this.velZ);
    const relax = 1 - Math.exp(-12 * dt);
    if (moveMagnitude > 0.05 && actualSpeed > 0.15) {
      const targetAngle = Math.atan2(this.velX, this.velZ);
      let diff = targetAngle - this.facingAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.facingAngle += diff * (1 - Math.exp(-14 * dt));

      this.walkCycle += dt * (8 + moveMagnitude * 7);
      this.bodyPivot.position.y = Math.abs(Math.sin(this.walkCycle)) * 0.09;
      this.bodyPivot.rotation.z = Math.sin(this.walkCycle) * 0.06;

      const swing = Math.sin(this.walkCycle) * 0.65;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.8;
      this.rightArm.rotation.x = swing * 0.8;
    } else {
      this.bodyPivot.position.y = THREE.MathUtils.lerp(this.bodyPivot.position.y, 0, relax);
      this.bodyPivot.rotation.z = THREE.MathUtils.lerp(this.bodyPivot.rotation.z, 0, relax);
      this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0, relax);
      this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, 0, relax);
      this.leftArm.rotation.x = THREE.MathUtils.lerp(this.leftArm.rotation.x, 0, relax);
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, 0, relax);
    }

    if (this.harvestSwingTimer > 0) {
      this.harvestSwingTimer = Math.max(0, this.harvestSwingTimer - dt);
      this.rightArm.rotation.x = -Math.sin((this.harvestSwingTimer / 0.22) * Math.PI) * 1.45;
    }
    this.bodyPivot.rotation.y = this.facingAngle;

    // 二次アニメーション（バネ減衰系）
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
      const heightFactor = Math.pow((i + 1) / 6, 1.32);
      const bendX = this.swayX * heightFactor;
      const bendZ = this.swayZ * heightFactor;

      this.dummyObj.position.set(
        this.position.x + backOffsetX + bendX,
        this.position.y + 0.62 + bodyBounceY + i * 0.145,
        this.position.z + backOffsetZ + bendZ
      );
      this.dummyObj.rotation.set(bendZ * 0.55, this.facingAngle + (i % 2 === 0 ? 0.05 : -0.05), -bendX * 0.55);
      this.dummyObj.scale.set(1, 1, 1);
      this.dummyObj.updateMatrix();
      this.cargoInstancedMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    this.cargoInstancedMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const geo of this.ownedGeometries) geo.dispose();
    this.ownedGeometries.length = 0;
    this.cargoInstancedMesh.dispose();
  }
}
