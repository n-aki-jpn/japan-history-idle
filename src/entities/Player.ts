import * as THREE from 'three';
import type { AssetManager, HybridSpriteHandle } from '../core/AssetManager';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { ITEM_DEFS } from '../data/items';
import {
  getGatherSwingSpeedMult,
  getPlayerCarryCapacity,
  getPlayerMoveSpeed,
} from '../data/upgrades';
import type { EraConfig, ItemId } from '../types/game';
import { MultiItemInstancedPool } from '../world/ItemStackRenderer';
import {
  createSlashEffectRig,
  createToolRig,
  ToolActionController,
  type SlashEffectRig,
  type ToolActionKind,
  type ToolRig,
} from '../world/ToolAction';

/** プレイヤーが背中に背負う荷物の1スロット */
export interface CarriedCargoEntry {
  itemId: ItemId;
  value: number;
}

/**
 * プレイヤーちびキャラ（時代別衣装：貫頭衣 / 着物＋ちょんまげ / 洋装＋帽子 / テックウェア）と
 * 移動加速度に応じて遅れてしなる背中のアイテム種別別荷物スタック（MultiItemInstancedPool）。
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

  private readonly cargoPool: MultiItemInstancedPool;
  public readonly cargoGroup: THREE.Group;
  public readonly dustGroup = new THREE.Group();
  private readonly maxVisualStack = 72;

  private maxCapacity = 5;
  private currentCarryLevel = 1;
  private extraCarryBonus = 0;
  private moveSpeed = 5.2;
  private currentSpeedLevel = 1;
  private baseGatherPowerLevel = 1;
  private externalSpeedMult = 1.0;
  private externalSwingMult = 1.0;
  private auraIntensity = 0;
  private rushActive = false;
  private readonly auraRingMesh: THREE.Mesh;
  private readonly auraRingMat: THREE.MeshBasicMaterial;
  private readonly dashRingMesh: THREE.Mesh;
  private readonly dashRingMat: THREE.MeshBasicMaterial;
  private dashActiveTimer = 0;
  private dashCooldownTimer = 0;
  private dashCooldownTotal = 4.5;
  private dashDirX = 0;
  private dashDirZ = 1;
  private dashRingAge = -1;
  private dashRingMaxScale = 4.6;
  private readonly dashHudScratch = {
    ready: true,
    active: false,
    cooldownRemaining: 0,
    cooldownTotal: 4.5,
  };
  private readonly carriedItems: CarriedCargoEntry[] = [];

  private static readonly DUST_POOL_SIZE = 36;
  private static readonly SPARKLE_POOL_SIZE = 20;
  private readonly dustMesh: THREE.InstancedMesh;
  private readonly sparkleMesh: THREE.InstancedMesh;
  private readonly dustActive = new Uint8Array(PlayerController.DUST_POOL_SIZE);
  private readonly dustAge = new Float32Array(PlayerController.DUST_POOL_SIZE);
  private readonly dustMaxAge = new Float32Array(PlayerController.DUST_POOL_SIZE);
  private readonly dustPos = new Float32Array(PlayerController.DUST_POOL_SIZE * 3);
  private readonly dustVel = new Float32Array(PlayerController.DUST_POOL_SIZE * 3);
  private readonly dustScale = new Float32Array(PlayerController.DUST_POOL_SIZE);
  private readonly sparkleActive = new Uint8Array(PlayerController.SPARKLE_POOL_SIZE);
  private readonly sparkleAge = new Float32Array(PlayerController.SPARKLE_POOL_SIZE);
  private readonly sparkleMaxAge = new Float32Array(PlayerController.SPARKLE_POOL_SIZE);
  private readonly sparklePos = new Float32Array(PlayerController.SPARKLE_POOL_SIZE * 3);
  private readonly sparkleVel = new Float32Array(PlayerController.SPARKLE_POOL_SIZE * 3);
  private readonly sparkleScale = new Float32Array(PlayerController.SPARKLE_POOL_SIZE);
  private readonly sparkleRot = new Float32Array(PlayerController.SPARKLE_POOL_SIZE);
  private dustCursor = 0;
  private sparkleCursor = 0;
  private dustSpawnAccum = 0;
  private sparkleSpawnAccum = 0;
  private prevDustHadActive = false;
  private prevSparkleHadActive = false;
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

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
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly toolRig: ToolRig;
  private readonly spriteToolPivot = new THREE.Group();
  private readonly spriteToolArmPivot = new THREE.Group();
  private readonly spriteToolRig: ToolRig;
  private readonly slashEffect: SlashEffectRig;
  private readonly toolAction = new ToolActionController();
  private readonly hybridSprite: HybridSpriteHandle | null = null;
  private fallbackShadowMesh: THREE.Mesh | null = null;
  private pendingHitKind: ToolActionKind | null = null;
  private toolTargetDist = 1.5;
  private animElapsed = 0;

  constructor(palette: ToonMaterialPalette, era: EraConfig, assetManager?: AssetManager) {
    this.buildChibiCharacter(palette, era);
    this.hybridSprite =
      assetManager?.attachHybridSprite({
        parent: this.group,
        fallbackObj: this.bodyPivot,
        era: era.id,
        id: 'player',
        width: 1.55,
        height: 1.75,
        shadowRadius: 0.44,
      }) ?? null;
    this.toolRig = createToolRig(palette, (g) => this.geo(g));
    this.rightArm.add(this.toolRig.root);

    // 2Dスプライト表示中も手前に見える専用ツールリグと斬撃VFXを group 直下へ配置
    this.spriteToolRig = createToolRig(palette, (g) => this.geo(g));
    this.spriteToolPivot.position.set(0.26, 0.52, 0.26);
    this.spriteToolPivot.scale.setScalar(1.32);
    this.spriteToolPivot.visible = false;
    this.spriteToolArmPivot.add(this.spriteToolRig.root);
    this.spriteToolPivot.add(this.spriteToolArmPivot);
    this.group.add(this.spriteToolPivot);

    this.slashEffect = createSlashEffectRig();
    this.group.add(this.slashEffect.root);

    // コンボ＆ラッシュ時の足元オーラリング（ゼロGC・軽量加算ブレンディング）
    const auraGeo = this.geo(new THREE.RingGeometry(0.46, 0.7, 28));
    auraGeo.rotateX(-Math.PI / 2);
    this.auraRingMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.auraRingMesh = new THREE.Mesh(auraGeo, this.auraRingMat);
    this.auraRingMesh.position.y = 0.05;
    this.auraRingMesh.visible = false;
    this.group.add(this.auraRingMesh);

    // 疾風ダッシュ発動地点から拡がる衝撃波リング（ワールド座標配置・ゼロGC）
    const dashRingGeo = this.geo(new THREE.RingGeometry(0.55, 0.92, 32));
    dashRingGeo.rotateX(-Math.PI / 2);
    const dashRingColor =
      era.id === 'jomon'
        ? 0xffcf56
        : era.id === 'edo'
          ? 0xff87b8
          : era.id === 'meiji'
            ? 0xfff0b0
            : 0x42f5ff;
    this.dashRingMat = new THREE.MeshBasicMaterial({
      color: dashRingColor,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dashRingMesh = new THREE.Mesh(dashRingGeo, this.dashRingMat);
    this.dashRingMesh.position.y = 0.08;
    this.dashRingMesh.visible = false;
    this.dustGroup.add(this.dashRingMesh);

    this.cargoPool = new MultiItemInstancedPool(palette, this.maxVisualStack, era.cargoColor, true);
    this.cargoGroup = this.cargoPool.group;

    // 移動足元の土埃・スピードきらめきパーティクルプール（ゼロGC）
    const dustGeo = this.geo(new THREE.SphereGeometry(0.11, 7, 5));
    const dustMat = palette.basic('player_dash_dust', {
      color: 0xf4ead5,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, PlayerController.DUST_POOL_SIZE);
    this.dustMesh.frustumCulled = false;
    for (let i = 0; i < PlayerController.DUST_POOL_SIZE; i++) {
      this.dustMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;

    const sparkleGeo = this.geo(new THREE.OctahedronGeometry(0.08, 0));
    const sparkleMat = palette.basic('player_speed_sparkle', {
      color: 0x7ff3ff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.sparkleMesh = new THREE.InstancedMesh(sparkleGeo, sparkleMat, PlayerController.SPARKLE_POOL_SIZE);
    this.sparkleMesh.frustumCulled = false;
    for (let i = 0; i < PlayerController.SPARKLE_POOL_SIZE; i++) {
      this.sparkleMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.sparkleMesh.instanceMatrix.needsUpdate = true;

    this.dustGroup.add(this.dustMesh, this.sparkleMesh);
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
    this.fallbackShadowMesh = shadowMesh;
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

  /** 強化レベルを反映（背中容量・移動速度・採取スイング速度） */
  public setUpgradeLevels(carryLevel: number, speedLevel: number, gatherPowerLevel = 1): void {
    this.currentCarryLevel = Math.max(1, Math.floor(carryLevel));
    this.maxCapacity = Math.min(
      this.maxVisualStack,
      getPlayerCarryCapacity(this.currentCarryLevel) + this.extraCarryBonus
    );
    this.moveSpeed = getPlayerMoveSpeed(speedLevel);
    this.currentSpeedLevel = Math.max(1, Math.floor(speedLevel));
    this.baseGatherPowerLevel = Math.max(1, Math.floor(gatherPowerLevel));
    this.toolAction.setSpeedMultiplier(getGatherSwingSpeedMult(this.baseGatherPowerLevel) * this.externalSwingMult);
  }

  /** 歴史のひらめきカード等による背中運搬容量ボーナスを反映 */
  public setPolicyCarryBonus(bonus: number): void {
    this.extraCarryBonus = Math.max(0, Math.floor(bonus));
    this.maxCapacity = Math.min(
      this.maxVisualStack,
      getPlayerCarryCapacity(this.currentCarryLevel) + this.extraCarryBonus
    );
  }

  /** 疾風ダッシュ＆一括収集衝撃波を起動 */
  public triggerDash(
    inputWorldX: number,
    inputWorldZ: number,
    cooldownSec: number,
    radiusMult = 1
  ): boolean {
    if (this.dashCooldownTimer > 0) return false;
    this.dashActiveTimer = 0.36;
    this.dashCooldownTotal = Math.max(1.2, cooldownSec);
    this.dashCooldownTimer = this.dashCooldownTotal;

    const inLen = Math.hypot(inputWorldX, inputWorldZ);
    if (inLen > 0.12) {
      this.dashDirX = inputWorldX / inLen;
      this.dashDirZ = inputWorldZ / inLen;
    } else {
      this.dashDirX = Math.sin(this.facingAngle);
      this.dashDirZ = Math.cos(this.facingAngle);
    }

    this.dashRingAge = 0;
    this.dashRingMaxScale = 4.4 * Math.max(0.8, radiusMult);
    this.dashRingMesh.position.set(this.position.x, 0.08, this.position.z);
    this.dashRingMesh.scale.setScalar(0.65);
    this.dashRingMat.opacity = 0.85;
    this.dashRingMesh.visible = true;

    const lvl = Math.max(2, this.currentSpeedLevel);
    for (let i = 0; i < 8; i++) {
      this.spawnDustPuff(lvl);
      this.spawnSpeedSparkle(lvl + 2);
    }
    return true;
  }

  public resetDash(): void {
    this.dashActiveTimer = 0;
    this.dashCooldownTimer = 0;
    this.dashRingAge = -1;
    this.dashRingMesh.visible = false;
  }

  public isDashing(): boolean {
    return this.dashActiveTimer > 0;
  }

  public getDashHudState(): {
    ready: boolean;
    active: boolean;
    cooldownRemaining: number;
    cooldownTotal: number;
  } {
    const out = this.dashHudScratch;
    out.ready = this.dashCooldownTimer <= 0;
    out.active = this.dashActiveTimer > 0;
    out.cooldownRemaining = Math.max(0, this.dashCooldownTimer);
    out.cooldownTotal = this.dashCooldownTotal;
    return out;
  }

  /** コンボ＆ラッシュ・ラッキーブーストによる一時倍率と足元オーラを反映 */
  public setExternalBoosts(
    speedMult: number,
    swingMult: number,
    auraIntensity: number,
    rushActive: boolean
  ): void {
    const safeSwing = Math.max(1.0, swingMult);
    if (Math.abs(safeSwing - this.externalSwingMult) > 0.01) {
      this.externalSwingMult = safeSwing;
      this.toolAction.setSpeedMultiplier(getGatherSwingSpeedMult(this.baseGatherPowerLevel) * this.externalSwingMult);
    }
    this.externalSpeedMult = Math.max(1.0, speedMult);
    this.auraIntensity = THREE.MathUtils.clamp(auraIntensity, 0, 1);
    this.rushActive = rushActive;
  }

  public getMoveSpeed(): number {
    return this.moveSpeed;
  }

  public getCarryCount(): number {
    return this.carriedItems.length;
  }

  public getMaxCapacity(): number {
    return this.maxCapacity;
  }

  public isFull(): boolean {
    return this.carriedItems.length >= this.maxCapacity;
  }

  public clearCargo(): void {
    this.carriedItems.length = 0;
    this.updateCargoStackMatrices();
  }

  public getStackTopWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    let totalHeight = 0;
    const count = Math.min(this.carriedItems.length, this.maxVisualStack);
    for (let i = 0; i < count; i++) {
      const entry = this.carriedItems[i];
      if (entry) {
        totalHeight += ITEM_DEFS[entry.itemId].stackHeight;
      }
    }
    const backX = -Math.sin(this.facingAngle) * 0.26;
    const backZ = -Math.cos(this.facingAngle) * 0.26;
    return out.set(this.position.x + backX, this.position.y + 0.62 + totalHeight, this.position.z + backZ);
  }

  public pushCargo(currencyValue: number, itemId: ItemId = 'crop'): boolean {
    if (this.carriedItems.length >= this.maxCapacity) return false;
    this.carriedItems.push({ itemId, value: currencyValue });
    return true;
  }

  public popCargo(): number | null {
    const entry = this.carriedItems.pop();
    return entry !== undefined ? entry.value : null;
  }

  public popCargoEntry(): { itemId: ItemId; value: number } | null {
    const entry = this.carriedItems.pop();
    return entry !== undefined ? entry : null;
  }

  /** スタック上から走査して一致する最上位のアイテムを取り出す */
  public popCargoByItem(itemId: ItemId): { itemId: ItemId; value: number } | null {
    for (let i = this.carriedItems.length - 1; i >= 0; i--) {
      const entry = this.carriedItems[i];
      if (entry && entry.itemId === itemId) {
        this.carriedItems.splice(i, 1);
        return entry;
      }
    }
    return null;
  }

  public countCargoByItem(itemId: ItemId): number {
    let count = 0;
    for (let i = 0; i < this.carriedItems.length; i++) {
      if (this.carriedItems[i]?.itemId === itemId) {
        count++;
      }
    }
    return count;
  }

  /** 背中の荷物をゼロアロケーションで合計評価（換金見積り用） */
  public sumCarriedValues(getUnitVal: (id: ItemId) => number): number {
    let sum = 0;
    for (let i = 0; i < this.carriedItems.length; i++) {
      const entry = this.carriedItems[i];
      if (entry) sum += getUnitVal(entry.itemId);
    }
    return sum;
  }

  public hasCargoItem(itemId: ItemId): boolean {
    for (let i = 0; i < this.carriedItems.length; i++) {
      if (this.carriedItems[i]?.itemId === itemId) {
        return true;
      }
    }
    return false;
  }

  public getTopCargoItem(): ItemId | null {
    if (this.carriedItems.length === 0) return null;
    const top = this.carriedItems[this.carriedItems.length - 1];
    return top ? top.itemId : null;
  }

  public getCarriedItemsSnapshot(): ItemId[] {
    const snapshot: ItemId[] = [];
    for (let i = 0; i < this.carriedItems.length; i++) {
      const entry = this.carriedItems[i];
      if (entry) snapshot.push(entry.itemId);
    }
    return snapshot;
  }

  public restoreCargoItems(items: ItemId[], defaultVal = 1): void {
    this.carriedItems.length = 0;
    for (let i = 0; i < items.length; i++) {
      if (this.carriedItems.length >= this.maxCapacity) break;
      const itemId = items[i];
      if (itemId) {
        this.carriedItems.push({ itemId, value: defaultVal });
      }
    }
    this.updateCargoStackMatrices();
  }

  public triggerHarvestSwing(): void {
    this.harvestSwingTimer = 0.22;
  }

  /** 時代初期化時などにプレイヤー位置と移動慣性をリセット */
  public setPosition(x: number, z: number): void {
    this.position.set(x, 0, z);
    this.group.position.copy(this.position);
    this.velX = 0;
    this.velZ = 0;
    this.dashActiveTimer = 0;
    this.dashRingAge = -1;
    this.dashRingMesh.visible = false;
    this.swayX = 0;
    this.swayZ = 0;
    this.swayVelX = 0;
    this.swayVelZ = 0;
    this.resetDashParticles();
    this.updateCargoStackMatrices();
  }

  /** 近接ツールアクションの対象座標を設定 */
  public setToolActionTarget(kind: ToolActionKind, targetX: number, targetZ: number): void {
    this.toolTargetDist = Math.max(
      0.6,
      Math.min(2.8, Math.hypot(targetX - this.position.x, targetZ - this.position.z))
    );
    this.toolAction.setTarget(kind, targetX, targetZ);
  }

  /** ツールアクション対象を解除 */
  public clearToolActionTarget(): void {
    this.toolAction.clearTarget();
  }

  /** このフレームで発生したツールヒット種別を消費して返す */
  public consumeToolHit(): ToolActionKind | null {
    const kind = this.pendingHitKind;
    this.pendingHitKind = null;
    return kind;
  }

  /** 現在実行中のツールアクション種別を取得 */
  public getActiveToolAction(): ToolActionKind {
    return this.toolAction.getActiveKind();
  }

  /** 毎フレームの移動・歩行モーション・背中スタック慣性しなり更新 */
  public update(
    dt: number,
    moveWorldX: number,
    moveWorldZ: number,
    moveMagnitude: number,
    clampPosition: (prevX: number, prevZ: number, nextX: number, nextZ: number, out: THREE.Vector3) => void,
    cameraAzimuthRad = Math.PI * 0.25
  ): void {
    this.animElapsed += dt;
    this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);
    this.dashActiveTimer = Math.max(0, this.dashActiveTimer - dt);

    // 疾風ダッシュ衝撃波リングの拡大フェード更新
    if (this.dashRingAge >= 0) {
      this.dashRingAge += dt;
      const ringDur = 0.42;
      if (this.dashRingAge >= ringDur) {
        this.dashRingAge = -1;
        this.dashRingMesh.visible = false;
      } else {
        const t = this.dashRingAge / ringDur;
        const easeOut = 1 - Math.pow(1 - t, 2.2);
        this.dashRingMesh.scale.setScalar(0.65 + easeOut * this.dashRingMaxScale);
        this.dashRingMat.opacity = 0.85 * (1 - t);
      }
    }

    const dashingNow = this.dashActiveTimer > 0;
    let steerX = moveWorldX;
    let steerZ = moveWorldZ;
    let effectiveMag = moveMagnitude;
    if (dashingNow) {
      const bx = this.dashDirX * 0.78 + moveWorldX * 0.22;
      const bz = this.dashDirZ * 0.78 + moveWorldZ * 0.22;
      const bLen = Math.hypot(bx, bz) || 1;
      steerX = bx / bLen;
      steerZ = bz / bLen;
      effectiveMag = Math.max(moveMagnitude, 1.0);
    }

    const effectiveMoveSpeed = this.moveSpeed * this.externalSpeedMult * (dashingNow ? 2.35 : 1.0);
    const targetVx = steerX * effectiveMoveSpeed;
    const targetVz = steerZ * effectiveMoveSpeed;

    // コンボ／ラッシュ足元オーラリングの軽量更新
    if (this.auraIntensity > 0.02 || this.rushActive) {
      this.auraRingMesh.visible = true;
      this.auraRingMat.color.setHex(this.rushActive ? 0xffd84d : 0x38e8ff);
      const pulse = 1 + Math.sin(this.animElapsed * (this.rushActive ? 8.5 : 5.0)) * (this.rushActive ? 0.14 : 0.07);
      this.auraRingMesh.scale.setScalar((this.rushActive ? 1.18 : 0.96 + this.auraIntensity * 0.15) * pulse);
      this.auraRingMesh.rotation.y += dt * (this.rushActive ? 3.2 : 1.4);
      this.auraRingMat.opacity = this.rushActive ? 0.68 : 0.2 + this.auraIntensity * 0.34;
    } else if (this.auraRingMesh.visible) {
      this.auraRingMesh.visible = false;
      this.auraRingMat.opacity = 0;
    }

    const accelX = (targetVx - this.velX) / Math.max(0.008, dt);
    const accelZ = (targetVz - this.velZ) / Math.max(0.008, dt);

    const velLerp = 1 - Math.exp(-16 * dt);
    this.velX = THREE.MathUtils.lerp(this.velX, targetVx, velLerp);
    this.velZ = THREE.MathUtils.lerp(this.velZ, targetVz, velLerp);

    const prevX = this.position.x;
    const prevZ = this.position.z;
    clampPosition(prevX, prevZ, prevX + this.velX * dt, prevZ + this.velZ * dt, this.position);
    this.group.position.copy(this.position);

    const pose = this.toolAction.update(dt, this.position.x, this.position.z);
    if (pose.hitTriggered) {
      this.pendingHitKind = pose.visibleTool !== 'none' ? pose.visibleTool : this.toolAction.getActiveKind();
    }
    this.toolRig.setVisibleTool(pose.visibleTool);
    this.toolRig.setThrustOffset(pose.toolOffsetZ);
    if (pose.visibleTool === 'laser_beam') {
      this.toolRig.setBeamLength(this.toolTargetDist);
    }

    const actualSpeed = Math.hypot(this.velX, this.velZ);
    const relax = 1 - Math.exp(-12 * dt);
    if (effectiveMag > 0.05 && actualSpeed > 0.15) {
      if (!(pose.active && pose.desiredFacingAngle !== null && effectiveMag <= 0.35)) {
        const targetAngle = Math.atan2(this.velX, this.velZ);
        let diff = targetAngle - this.facingAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facingAngle += diff * (1 - Math.exp(-14 * dt));
      }

      this.walkCycle += dt * (8 + effectiveMag * 7);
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

    if (pose.active && pose.desiredFacingAngle !== null) {
      const shouldSnapFace = moveMagnitude <= 0.35 || pose.hitTriggered || pose.bodyLeanX > 0.05;
      if (shouldSnapFace) {
        let diff = pose.desiredFacingAngle - this.facingAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const turnRate = moveMagnitude <= 0.35 ? 18 : 10;
        this.facingAngle += diff * (1 - Math.exp(-turnRate * dt));
      }
    }

    if (pose.active) {
      this.rightArm.rotation.x = pose.rightArmRotX;
      this.rightArm.rotation.z = pose.rightArmRotZ;
      this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, pose.bodyLeanX, 1 - Math.exp(-20 * dt));
      this.bodyPivot.rotation.y = this.facingAngle + pose.torsoTwistY;
    } else {
      if (this.harvestSwingTimer > 0) {
        this.harvestSwingTimer = Math.max(0, this.harvestSwingTimer - dt);
        this.rightArm.rotation.x = -Math.sin((this.harvestSwingTimer / 0.22) * Math.PI) * 1.45;
      }
      this.rightArm.rotation.z = THREE.MathUtils.lerp(this.rightArm.rotation.z, 0, relax);
      this.bodyPivot.rotation.x = THREE.MathUtils.lerp(this.bodyPivot.rotation.x, 0, relax);
      this.bodyPivot.rotation.y = this.facingAngle;
    }

    // 2Dハイブリッドスプライトのモーション・向き反転・前面ツール＆斬撃VFX更新（3D視点回転対応）
    const cosAz = Math.cos(cameraAzimuthRad);
    const sinAz = Math.sin(cameraAzimuthRad);
    const lungeAngle = pose.desiredFacingAngle ?? this.facingAngle;
    const lungeDirScreenX = Math.sin(lungeAngle) * cosAz - Math.cos(lungeAngle) * sinAz;
    const spriteActive = this.hybridSprite?.isSpriteActive() ?? false;
    if (this.fallbackShadowMesh !== null) {
      this.fallbackShadowMesh.visible = !spriteActive;
    }

    if (this.hybridSprite !== null) {
      const screenDirX = this.velX * cosAz - this.velZ * sinAz;
      if (!pose.active && actualSpeed > 0.15) {
        this.hybridSprite.setFacingDirection(screenDirX);
      }
      if (spriteActive) {
        this.hybridSprite.updateActorMotion({
          dt,
          elapsedSec: this.animElapsed,
          speed: actualSpeed,
          maxSpeed: this.moveSpeed,
          lungePhase: pose.active ? this.toolAction.getPhase() : -1,
          lungeDirScreenX,
        });
        if (pose.hitTriggered) {
          this.hybridSprite.triggerImpact(0.7, lungeDirScreenX);
        }
      }
    }

    if (spriteActive && pose.visibleTool !== 'none') {
      this.spriteToolPivot.visible = true;
      this.spriteToolPivot.position.set(0.26, 0.52, 0.26);
      this.spriteToolPivot.rotation.y = this.facingAngle + (pose.active ? pose.torsoTwistY : 0);
      this.spriteToolArmPivot.rotation.x = pose.active ? pose.rightArmRotX : -0.45;
      this.spriteToolArmPivot.rotation.z = pose.active ? pose.rightArmRotZ : -0.12;
      this.spriteToolRig.setVisibleTool(pose.visibleTool);
      this.spriteToolRig.setThrustOffset(pose.toolOffsetZ);
      if (pose.visibleTool === 'laser_beam') {
        this.spriteToolRig.setBeamLength(this.toolTargetDist);
      }
    } else {
      this.spriteToolPivot.visible = false;
    }

    if (pose.hitTriggered) {
      this.slashEffect.trigger(this.facingAngle);
    }
    this.slashEffect.update(dt);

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

    // 歩行・ダッシュ時の足元土埃＆移動速度Lv2+でのきらめき放出（Lv1から視認できる閾値）
    if (actualSpeed > 0.55 && effectiveMag > 0.14) {
      const lvl = this.currentSpeedLevel;
      const moveFactor = Math.min(1.8, (0.4 + effectiveMag * 0.9) * (dashingNow ? 1.5 : 1.0));
      const dustRate = (9 + (lvl - 1) * 3.5) * moveFactor;
      this.dustSpawnAccum += dt * dustRate;
      let spawnedDust = 0;
      while (this.dustSpawnAccum >= 1 && spawnedDust < 3) {
        this.dustSpawnAccum -= 1;
        this.spawnDustPuff(lvl);
        spawnedDust++;
      }
      if (this.dustSpawnAccum > 2) this.dustSpawnAccum = 2;

      if (lvl >= 2 || this.rushActive || this.externalSpeedMult > 1.05 || dashingNow) {
        const effLvl =
          dashingNow || this.rushActive || this.externalSpeedMult > 1.05 ? Math.max(2, lvl + 2) : lvl;
        const sparkleRate = (5 + (effLvl - 2) * 3.2) * moveFactor;
        this.sparkleSpawnAccum += dt * sparkleRate;
        const burstCount = effLvl >= 7 ? 3 : effLvl >= 4 ? 2 : 1;
        let spawnedBurst = 0;
        while (this.sparkleSpawnAccum >= 1 && spawnedBurst < 2) {
          this.sparkleSpawnAccum -= 1;
          for (let b = 0; b < burstCount; b++) {
            this.spawnSpeedSparkle(effLvl);
          }
          spawnedBurst++;
        }
        if (this.sparkleSpawnAccum > 2) this.sparkleSpawnAccum = 2;
      }
    } else {
      this.dustSpawnAccum = 0;
      this.sparkleSpawnAccum = 0;
    }

    this.updateDashParticles(dt);
  }

  private resetDashParticles(): void {
    this.dustSpawnAccum = 0;
    this.sparkleSpawnAccum = 0;
    this.dustActive.fill(0);
    this.sparkleActive.fill(0);
    for (let i = 0; i < PlayerController.DUST_POOL_SIZE; i++) {
      this.dustMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    for (let i = 0; i < PlayerController.SPARKLE_POOL_SIZE; i++) {
      this.sparkleMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
    this.sparkleMesh.instanceMatrix.needsUpdate = true;
    this.prevDustHadActive = false;
    this.prevSparkleHadActive = false;
  }

  private spawnDustPuff(speedLevel: number): void {
    const idx = this.dustCursor;
    this.dustCursor = (this.dustCursor + 1) % PlayerController.DUST_POOL_SIZE;

    const backSin = -Math.sin(this.facingAngle);
    const backCos = -Math.cos(this.facingAngle);
    const jitterX = (Math.random() - 0.5) * 0.28;
    const jitterZ = (Math.random() - 0.5) * 0.28;

    this.dustActive[idx] = 1;
    this.dustAge[idx] = 0;
    this.dustMaxAge[idx] = 0.34 + Math.random() * 0.14;
    this.dustPos[idx * 3] = this.position.x + backSin * 0.26 + jitterX;
    this.dustPos[idx * 3 + 1] = 0.08 + Math.random() * 0.06;
    this.dustPos[idx * 3 + 2] = this.position.z + backCos * 0.26 + jitterZ;

    const drift = 0.45 + (speedLevel - 1) * 0.08;
    this.dustVel[idx * 3] = backSin * drift + (Math.random() - 0.5) * 0.45;
    this.dustVel[idx * 3 + 1] = 0.42 + Math.random() * 0.32;
    this.dustVel[idx * 3 + 2] = backCos * drift + (Math.random() - 0.5) * 0.45;

    this.dustScale[idx] = (0.78 + (speedLevel - 1) * 0.13) * (0.85 + Math.random() * 0.3);
  }

  private spawnSpeedSparkle(speedLevel: number): void {
    const idx = this.sparkleCursor;
    this.sparkleCursor = (this.sparkleCursor + 1) % PlayerController.SPARKLE_POOL_SIZE;

    const backSin = -Math.sin(this.facingAngle);
    const backCos = -Math.cos(this.facingAngle);
    this.sparkleActive[idx] = 1;
    this.sparkleAge[idx] = 0;
    this.sparkleMaxAge[idx] = 0.28 + Math.random() * 0.14;
    this.sparklePos[idx * 3] = this.position.x + backSin * 0.22 + (Math.random() - 0.5) * 0.42;
    this.sparklePos[idx * 3 + 1] = 0.14 + Math.random() * 0.48;
    this.sparklePos[idx * 3 + 2] = this.position.z + backCos * 0.22 + (Math.random() - 0.5) * 0.42;

    const trail = 0.7 + (speedLevel - 2) * 0.12;
    this.sparkleVel[idx * 3] = backSin * trail + (Math.random() - 0.5) * 0.8;
    this.sparkleVel[idx * 3 + 1] = 0.75 + Math.random() * 0.65;
    this.sparkleVel[idx * 3 + 2] = backCos * trail + (Math.random() - 0.5) * 0.8;

    this.sparkleScale[idx] = 0.72 + Math.min(0.65, (speedLevel - 2) * 0.08) + Math.random() * 0.25;
    this.sparkleRot[idx] = Math.random() * Math.PI * 2;
  }

  private updateDashParticles(dt: number): void {
    let anyDust = false;
    for (let i = 0; i < PlayerController.DUST_POOL_SIZE; i++) {
      if (this.dustActive[i] === 0) {
        if (this.prevDustHadActive) {
          this.dustMesh.setMatrixAt(i, this.hiddenMatrix);
        }
        continue;
      }
      const age = (this.dustAge[i] ?? 0) + dt;
      const maxAge = this.dustMaxAge[i] ?? 0.4;
      if (age >= maxAge) {
        this.dustActive[i] = 0;
        this.dustMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      anyDust = true;
      this.dustAge[i] = age;
      const baseIdx = i * 3;
      const px = (this.dustPos[baseIdx] ?? 0) + (this.dustVel[baseIdx] ?? 0) * dt;
      const py = (this.dustPos[baseIdx + 1] ?? 0) + (this.dustVel[baseIdx + 1] ?? 0) * dt;
      const pz = (this.dustPos[baseIdx + 2] ?? 0) + (this.dustVel[baseIdx + 2] ?? 0) * dt;
      this.dustPos[baseIdx] = px;
      this.dustPos[baseIdx + 1] = py;
      this.dustPos[baseIdx + 2] = pz;

      const t = age / maxAge;
      const s = (this.dustScale[i] ?? 1) * Math.sin(t * Math.PI) * (1.15 - t * 0.35);
      this.dummyObj.position.set(px, py, pz);
      this.dummyObj.rotation.set(0, t * 2.2, 0);
      this.dummyObj.scale.setScalar(Math.max(0.01, s));
      this.dummyObj.updateMatrix();
      this.dustMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    if (anyDust || this.prevDustHadActive) {
      this.dustMesh.instanceMatrix.needsUpdate = true;
    }
    this.prevDustHadActive = anyDust;

    let anySparkle = false;
    for (let i = 0; i < PlayerController.SPARKLE_POOL_SIZE; i++) {
      if (this.sparkleActive[i] === 0) {
        if (this.prevSparkleHadActive) {
          this.sparkleMesh.setMatrixAt(i, this.hiddenMatrix);
        }
        continue;
      }
      const age = (this.sparkleAge[i] ?? 0) + dt;
      const maxAge = this.sparkleMaxAge[i] ?? 0.34;
      if (age >= maxAge) {
        this.sparkleActive[i] = 0;
        this.sparkleMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      anySparkle = true;
      this.sparkleAge[i] = age;
      const baseIdx = i * 3;
      const px = (this.sparklePos[baseIdx] ?? 0) + (this.sparkleVel[baseIdx] ?? 0) * dt;
      const py = (this.sparklePos[baseIdx + 1] ?? 0) + (this.sparkleVel[baseIdx + 1] ?? 0) * dt;
      const pz = (this.sparklePos[baseIdx + 2] ?? 0) + (this.sparkleVel[baseIdx + 2] ?? 0) * dt;
      this.sparklePos[baseIdx] = px;
      this.sparklePos[baseIdx + 1] = py;
      this.sparklePos[baseIdx + 2] = pz;

      const t = age / maxAge;
      const env = t < 0.25 ? t / 0.25 : (1 - t) / 0.75;
      const s = (this.sparkleScale[i] ?? 1) * Math.max(0.01, env);
      const rot = (this.sparkleRot[i] ?? 0) + age * 9.5;
      this.dummyObj.position.set(px, py, pz);
      this.dummyObj.rotation.set(rot * 0.7, rot, rot * 0.4);
      this.dummyObj.scale.setScalar(s);
      this.dummyObj.updateMatrix();
      this.sparkleMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    if (anySparkle || this.prevSparkleHadActive) {
      this.sparkleMesh.instanceMatrix.needsUpdate = true;
    }
    this.prevSparkleHadActive = anySparkle;
  }

  private updateCargoStackMatrices(): void {
    this.cargoPool.beginFrame();
    const count = Math.min(this.carriedItems.length, this.maxVisualStack);
    const backOffsetX = -Math.sin(this.facingAngle) * 0.26;
    const backOffsetZ = -Math.cos(this.facingAngle) * 0.26;
    const bodyBounceY = this.bodyPivot.position.y;
    let stackY = 0;

    for (let i = 0; i < count; i++) {
      const entry = this.carriedItems[i];
      if (!entry) continue;
      const itemHeight = ITEM_DEFS[entry.itemId].stackHeight;
      const heightFactor = Math.min(2.6, Math.pow((i + 1) / 7, 1.18));
      const bendX = this.swayX * heightFactor;
      const bendZ = this.swayZ * heightFactor;

      this.dummyObj.position.set(
        this.position.x + backOffsetX + bendX,
        this.position.y + 0.62 + bodyBounceY + stackY + itemHeight * 0.5,
        this.position.z + backOffsetZ + bendZ
      );
      this.dummyObj.rotation.set(bendZ * 0.55, this.facingAngle + (i % 2 === 0 ? 0.05 : -0.05), -bendX * 0.55);
      this.dummyObj.scale.set(1, 1, 1);
      this.dummyObj.updateMatrix();
      this.cargoPool.pushInstance(entry.itemId, this.dummyObj.matrix);
      stackY += itemHeight;
    }
    this.cargoPool.endFrame();
  }

  public dispose(): void {
    this.hybridSprite?.dispose();
    this.slashEffect.dispose();
    this.auraRingMat.dispose();
    this.dashRingMat.dispose();
    for (const geo of this.ownedGeometries) geo.dispose();
    this.ownedGeometries.length = 0;
    this.dustMesh.dispose();
    this.sparkleMesh.dispose();
    this.dustGroup.clear();
    this.cargoPool.dispose();
  }
}
