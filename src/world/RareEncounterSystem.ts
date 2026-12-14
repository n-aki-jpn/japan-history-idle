import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { TILE_SIZE } from '../data/eras';
import type { EraConfig } from '../types/game';
import type { WalkableClampFn } from './GoldenTreasureSystem';

export interface RareUpdateResult {
  collectedTrailCoins: number;
  hit: boolean;
  defeated: boolean;
  x: number;
  z: number;
  remainingHp: number;
  label: string;
  justSpawned: boolean;
}

export interface RareDashHitResult {
  hit: boolean;
  defeated: boolean;
  x: number;
  z: number;
  remainingHp: number;
  label: string;
}

export interface RareActiveInfo {
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  label: string;
  icon: string;
}

const MAX_HP = 3;
const ACTIVE_LIFETIME_SEC = 34.0;
const BLINK_WARNING_SEC = 5.0;
const PASSIVE_HIT_RADIUS_SQ = 1.65 * 1.65;
const TRAIL_COIN_POOL_SIZE = 12;
const TRAIL_COIN_LIFETIME = 14.0;
const TRAIL_DROP_INTERVAL = 0.7;

const CANDIDATE_DIR_TABLE: readonly [number, number][] = [
  [-0.75, 0.55],
  [0.75, 0.55],
  [-0.7, -0.55],
  [0.7, -0.55],
  [0.0, 0.85],
  [0.0, -0.82],
];

/**
 * 全4時代対応「伝説の珍獣・レアキャラ」追跡＆撃破システム
 * - 縄文: 黄金の親分イノシシ / 江戸: ねずみ小僧 / 明治: 暴走からくり郵便車 / 令和: 暴走ゴールドAIドローン
 * - 逃げ回りながら足元へ回収可能なゴールドミニコインを連続ドロップし、追いつく・ダッシュ体当たりでHPを削って大爆発報酬！
 * - 事前生成リソース＆固定長コインプールにより毎フレームの GC スパイクをゼロに維持し、dispose() で完全破棄する。
 */
export class RareEncounterSystem {
  public readonly group = new THREE.Group();

  private readonly era: EraConfig;
  private readonly entityRoot = new THREE.Group();
  private readonly visualGroup = new THREE.Group();
  private readonly beamMesh: THREE.Mesh;
  private readonly ringMesh: THREE.Mesh;
  private readonly beamMat: THREE.MeshBasicMaterial;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly flashMat: THREE.MeshBasicMaterial;

  private readonly hpBarGroup = new THREE.Group();
  private readonly hpPips: THREE.Mesh[] = [];

  private readonly flashMeshes: THREE.Mesh[] = [];
  private readonly flashOrigMats: THREE.Material[] = [];
  private readonly animParts: THREE.Object3D[] = [];
  private readonly spinParts: THREE.Object3D[] = [];

  // 逃げ道に残すミニコインプール（12個 InstancedMesh・ゼロGC）
  private readonly coinMesh: THREE.InstancedMesh;
  private readonly coinActive = new Uint8Array(TRAIL_COIN_POOL_SIZE);
  private readonly coinAge = new Float32Array(TRAIL_COIN_POOL_SIZE);
  private readonly coinX = new Float32Array(TRAIL_COIN_POOL_SIZE);
  private readonly coinZ = new Float32Array(TRAIL_COIN_POOL_SIZE);
  private readonly coinPhase = new Float32Array(TRAIL_COIN_POOL_SIZE);
  private coinCursor = 0;
  private prevAnyCoins = false;

  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly dummyObj = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly clampScratch = new THREE.Vector3();

  private readonly label: string;
  private readonly icon: string;
  private readonly maxSafeRadius: number;

  private active = false;
  private hp = MAX_HP;
  private posX = 0;
  private posZ = 0;
  private velX = 1;
  private velZ = 0;
  private angle = 0;
  private remainingSec = 0;
  private cooldownSec = 36;
  private wanderAngle = 0;
  private wanderTurnTimer = 0;
  private dropCoinTimer = 0;
  private hitInvulnTimer = 0;
  private flashTimer = 0;
  private hopTimer = 0;
  private knockVx = 0;
  private knockVz = 0;
  private candidateCursor = 0;

  private readonly updateResultScratch: RareUpdateResult = {
    collectedTrailCoins: 0,
    hit: false,
    defeated: false,
    x: 0,
    z: 0,
    remainingHp: MAX_HP,
    label: '',
    justSpawned: false,
  };

  private readonly dashHitScratch: RareDashHitResult = {
    hit: false,
    defeated: false,
    x: 0,
    z: 0,
    remainingHp: MAX_HP,
    label: '',
  };

  constructor(era: EraConfig, palette: ToonMaterialPalette) {
    this.era = era;
    this.maxSafeRadius = Math.max(4.5, era.mapHalfExtentTiles * TILE_SIZE * 0.72);
    this.cooldownSec = 36;

    if (era.id === 'jomon') {
      this.label = '黄金の親分イノシシ';
      this.icon = '🐗';
    } else if (era.id === 'edo') {
      this.label = 'ねずみ小僧';
      this.icon = '🥷';
    } else if (era.id === 'meiji') {
      this.label = '暴走からくり郵便車';
      this.icon = '📮';
    } else {
      this.label = '暴走ゴールドAIドローン';
      this.icon = '🛸';
    }

    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    // 1. 視認性を高める細身ゴールド／シアン光の柱＋足元追従リング
    const beamGeo = this.geo(new THREE.CylinderGeometry(0.18, 0.42, 4.6, 12, 1, true));
    beamGeo.translate(0, 2.3, 0);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: era.id === 'reiwa' ? 0x5cf2ff : 0xffdf5e,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beamMesh = new THREE.Mesh(beamGeo, this.beamMat);

    const ringGeo = this.geo(new THREE.RingGeometry(0.62, 0.92, 28));
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: era.id === 'reiwa' ? 0xff7be5 : 0xffcf48,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    this.ringMesh.position.y = 0.06;

    // 2. 頭上の3段階HPピップバー
    const hpBgMat = palette.basic('rare_hp_bg', { color: 0x161d29, transparent: true, opacity: 0.88 });
    const hpBg = new THREE.Mesh(this.geo(new THREE.BoxGeometry(1.16, 0.2, 0.08)), hpBgMat);
    this.hpBarGroup.add(hpBg);

    const pipGeo = this.geo(new THREE.BoxGeometry(0.3, 0.12, 0.1));
    const pipMat = palette.basic('rare_hp_pip', { color: 0xffd43b });
    for (let i = 0; i < MAX_HP; i++) {
      const pip = new THREE.Mesh(pipGeo, pipMat);
      pip.position.set((i - 1) * 0.35, 0, 0.02);
      this.hpBarGroup.add(pip);
      this.hpPips.push(pip);
    }
    this.hpBarGroup.position.y = 1.72;

    // 3. 時代別の3Dレアボス造形
    this.buildEraRareMesh(era, palette);

    this.entityRoot.add(this.beamMesh, this.ringMesh, this.visualGroup, this.hpBarGroup);
    this.entityRoot.visible = false;
    this.group.add(this.entityRoot);

    // 4. ドロップコインプール（12 InstancedMesh）
    const coinGeo = this.geo(new THREE.CylinderGeometry(0.23, 0.23, 0.09, 12));
    coinGeo.rotateX(Math.PI / 2);
    const coinMat = palette.toon('rare_trail_coin', 0xffe04a, 0xffaa00, 0.35);
    this.coinMesh = new THREE.InstancedMesh(coinGeo, coinMat, TRAIL_COIN_POOL_SIZE);
    this.coinMesh.frustumCulled = false;
    for (let i = 0; i < TRAIL_COIN_POOL_SIZE; i++) {
      this.coinMesh.setMatrixAt(i, this.hiddenMatrix);
      this.coinPhase[i] = i * 0.7;
    }
    this.coinMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.coinMesh);
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.ownedGeos.push(g);
    return g;
  }

  private addPart(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    castShadow = true
  ): THREE.Mesh {
    const m = new THREE.Mesh(this.geo(geometry), material);
    m.position.set(x, y, z);
    m.castShadow = castShadow;
    this.visualGroup.add(m);
    this.flashMeshes.push(m);
    this.flashOrigMats.push(material);
    return m;
  }

  private buildEraRareMesh(era: EraConfig, palette: ToonMaterialPalette): void {
    const goldMat = palette.toon('rare_gold', 0xffd43b, 0xffa800, 0.4);
    const brightGoldMat = palette.toon('rare_gold_hi', 0xfff08a, 0xffcc33, 0.3);
    const crimsonMat = palette.toon('rare_crimson', 0xef4444);
    const darkMat = palette.toon('rare_dark', 0x262d3d);
    const ivoryMat = palette.toon('rare_ivory', 0xfff8e6);

    if (era.id === 'jomon') {
      // 黄金の親分イノシシ
      const torso = this.addPart(new THREE.CapsuleGeometry(0.42, 0.56, 6, 12), goldMat, 0, 0.54, 0);
      torso.rotation.x = Math.PI / 2;

      this.addPart(new THREE.CylinderGeometry(0.2, 0.24, 0.18, 10), brightGoldMat, 0, 0.48, 0.54).rotation.x =
        Math.PI / 2;
      // 大きな黄金牙
      for (const side of [-1, 1]) {
        const tusk = this.addPart(new THREE.ConeGeometry(0.06, 0.28, 7), ivoryMat, side * 0.17, 0.46, 0.56);
        tusk.rotation.x = 0.65;
        tusk.rotation.z = -side * 0.35;
      }
      // 親分の赤ハチマキ＋王冠装飾
      const headband = this.addPart(new THREE.TorusGeometry(0.28, 0.055, 6, 14), crimsonMat, 0, 0.84, 0.14);
      headband.rotation.x = Math.PI / 2;
      this.addPart(new THREE.ConeGeometry(0.14, 0.24, 5), brightGoldMat, 0, 1.02, 0.16);

      // 4本脚（疾走アニメ用）
      const legGeo = new THREE.CylinderGeometry(0.085, 0.07, 0.28, 8);
      const legCoords: readonly [number, number][] = [
        [-0.22, 0.24],
        [0.22, 0.24],
        [-0.22, -0.24],
        [0.22, -0.24],
      ];
      for (const [lx, lz] of legCoords) {
        const leg = this.addPart(legGeo, darkMat, lx, 0.14, lz, false);
        this.animParts.push(leg);
      }
    } else if (era.id === 'edo') {
      // ねずみ小僧（義賊＋巨大な黄金風呂敷包み）
      const indigoMat = palette.toon('rare_edo_indigo', 0x24345c);
      this.addPart(new THREE.CapsuleGeometry(0.24, 0.36, 5, 10), indigoMat, 0, 0.48, 0);
      this.addPart(new THREE.SphereGeometry(0.22, 10, 10), indigoMat, 0, 0.88, 0.02);
      // スカーフ・鉢巻
      const scarf = this.addPart(new THREE.BoxGeometry(0.46, 0.11, 0.38), crimsonMat, 0, 0.71, 0.04);
      scarf.rotation.y = 0.2;
      // 背中の巨大な黄金千両風呂敷！
      this.addPart(new THREE.SphereGeometry(0.36, 12, 10), goldMat, 0, 0.68, -0.32);
      this.addPart(new THREE.ConeGeometry(0.16, 0.22, 8), brightGoldMat, 0, 1.03, -0.34);

      const legGeo = new THREE.CapsuleGeometry(0.075, 0.16, 4, 8);
      this.animParts.push(
        this.addPart(legGeo, darkMat, -0.11, 0.16, 0, false),
        this.addPart(legGeo, darkMat, 0.11, 0.16, 0, false)
      );
    } else if (era.id === 'meiji') {
      // 暴走からくり郵便車（真鍮ゴールド＋ヘッドライト＋煙突）
      const body = this.addPart(new THREE.BoxGeometry(0.74, 0.52, 0.96), goldMat, 0, 0.5, 0);
      void body;
      this.addPart(new THREE.BoxGeometry(0.78, 0.12, 1.0), crimsonMat, 0, 0.8, 0);
      this.addPart(new THREE.CylinderGeometry(0.1, 0.12, 0.36, 10), darkMat, 0, 1.0, -0.2);
      // 輝くヘッドライト
      const lampMat = palette.basic('rare_meiji_lamp', { color: 0xfff59d });
      this.addPart(new THREE.SphereGeometry(0.13, 10, 8), lampMat, 0, 0.56, 0.5, false);

      const wheelGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.1, 12);
      wheelGeo.rotateZ(Math.PI / 2);
      const wheelCoords: readonly [number, number][] = [
        [-0.4, 0.32],
        [0.4, 0.32],
        [-0.4, -0.32],
        [0.4, -0.32],
      ];
      for (const [wx, wz] of wheelCoords) {
        const w = this.addPart(wheelGeo, darkMat, wx, 0.18, wz, false);
        this.spinParts.push(w);
      }
    } else {
      // 令和：暴走ゴールドAIドローン（円盤＋シアンホロコア＋回転リング）
      this.addPart(new THREE.CylinderGeometry(0.56, 0.44, 0.24, 14), goldMat, 0, 0.82, 0);
      const domeMat = palette.basic('rare_reiwa_dome', { color: 0x5cf2ff });
      this.addPart(new THREE.SphereGeometry(0.28, 12, 10), domeMat, 0, 0.96, 0, false);

      const haloGeo = new THREE.TorusGeometry(0.68, 0.055, 8, 22);
      const halo = this.addPart(haloGeo, brightGoldMat, 0, 0.82, 0, false);
      halo.rotation.x = Math.PI / 2.3;
      this.spinParts.push(halo);

      // アンダーバー・スラスター3基
      const thrusterMat = palette.basic('rare_reiwa_thruster', { color: 0xff6ee7 });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        this.addPart(
          new THREE.ConeGeometry(0.1, 0.2, 8),
          thrusterMat,
          Math.cos(a) * 0.34,
          0.62,
          Math.sin(a) * 0.34,
          false
        );
      }
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public getActiveInfo(): RareActiveInfo | null {
    if (!this.active) return null;
    return {
      x: this.posX,
      z: this.posZ,
      hp: this.hp,
      maxHp: MAX_HP,
      label: this.label,
      icon: this.icon,
    };
  }

  /** デバッグメニューや演出用：プレイヤーの視界近くへ即座に出現 */
  public forceSpawnNear(
    px: number,
    pz: number,
    clampFn: WalkableClampFn,
    upgradeTentPos: { x: number; z: number }
  ): void {
    const offsets: readonly [number, number][] = [
      [3.2, 0.8],
      [-3.2, 0.8],
      [0.8, 3.2],
      [0.8, -3.2],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i]!;
      clampFn(px, pz, px + off[0], pz + off[1], this.clampScratch);
      const tx = this.clampScratch.x;
      const tz = this.clampScratch.z;
      const tentDistSq = (tx - upgradeTentPos.x) ** 2 + (tz - upgradeTentPos.z) ** 2;
      const pDistSq = (tx - px) ** 2 + (tz - pz) ** 2;
      if (tentDistSq >= 2.0 * 2.0 && pDistSq >= 2.0 * 2.0) {
        this.activateAt(tx, tz, px, pz);
        return;
      }
    }
    clampFn(px, pz, px + 3.0, pz, this.clampScratch);
    this.activateAt(this.clampScratch.x, this.clampScratch.z, px, pz);
  }

  /** 毎フレーム更新：スポーン・逃走AI・コインドロップ・接触回収＆近接体当たり判定 */
  public update(
    dt: number,
    elapsedSec: number,
    px: number,
    pz: number,
    clampFn: WalkableClampFn,
    upgradeTentPos: { x: number; z: number },
    magnetRadius: number
  ): RareUpdateResult {
    const out = this.updateResultScratch;
    out.collectedTrailCoins = 0;
    out.hit = false;
    out.defeated = false;
    out.x = this.posX;
    out.z = this.posZ;
    out.remainingHp = this.hp;
    out.label = this.label;
    out.justSpawned = false;

    // 1. アクティブなドロップコインの回転・寿命・マグネット回収を常に更新
    const coinCollectRadius = Math.max(1.75, magnetRadius * 0.95);
    const coinCollectRadiusSq = coinCollectRadius * coinCollectRadius;
    let anyCoins = false;

    for (let i = 0; i < TRAIL_COIN_POOL_SIZE; i++) {
      if (this.coinActive[i] === 0) {
        if (this.prevAnyCoins) {
          this.coinMesh.setMatrixAt(i, this.hiddenMatrix);
        }
        continue;
      }
      const nextAge = (this.coinAge[i] ?? 0) + dt;
      if (nextAge >= TRAIL_COIN_LIFETIME) {
        this.coinActive[i] = 0;
        this.coinMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      const cx = this.coinX[i] ?? 0;
      const cz = this.coinZ[i] ?? 0;
      if ((cx - px) * (cx - px) + (cz - pz) * (cz - pz) <= coinCollectRadiusSq) {
        this.coinActive[i] = 0;
        this.coinMesh.setMatrixAt(i, this.hiddenMatrix);
        out.collectedTrailCoins += 1;
        continue;
      }

      anyCoins = true;
      this.coinAge[i] = nextAge;
      const phase = this.coinPhase[i] ?? 0;
      const fade =
        nextAge > TRAIL_COIN_LIFETIME - 2.0 ? Math.max(0.1, (TRAIL_COIN_LIFETIME - nextAge) * 0.5) : 1.0;
      const pop = nextAge < 0.2 ? nextAge / 0.2 : 1.0;
      const bobY = 0.26 + Math.sin(elapsedSec * 5.0 + phase) * 0.08;
      this.dummyObj.position.set(cx, bobY, cz);
      this.dummyObj.rotation.set(0, elapsedSec * 4.2 + phase, 0);
      this.dummyObj.scale.setScalar(fade * pop);
      this.dummyObj.updateMatrix();
      this.coinMesh.setMatrixAt(i, this.dummyObj.matrix);
    }

    if (anyCoins || this.prevAnyCoins || out.collectedTrailCoins > 0) {
      this.coinMesh.instanceMatrix.needsUpdate = true;
    }
    this.prevAnyCoins = anyCoins;

    // 2. 非アクティブ時はスポーンタイマーのみ進行
    if (!this.active) {
      this.cooldownSec -= dt;
      if (this.cooldownSec <= 0) {
        this.spawnAtCandidate(px, pz, clampFn, upgradeTentPos);
        out.justSpawned = true;
        out.x = this.posX;
        out.z = this.posZ;
        out.remainingHp = this.hp;
      }
      return out;
    }

    // 3. アクティブ本体タイマー＆逃走ステアリング
    this.remainingSec -= dt;
    if (this.remainingSec <= 0) {
      this.deactivate(false);
      return out;
    }

    this.hitInvulnTimer = Math.max(0, this.hitInvulnTimer - dt);
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      if (this.flashTimer <= 0) {
        this.restoreFlashMaterials();
      }
    }
    this.hopTimer = Math.max(0, this.hopTimer - dt);

    // 逃走方向計算（プレイヤーが近いときは逆方向へ、遠いときは島内を軽快に周回）
    const toPlayerX = px - this.posX;
    const toPlayerZ = pz - this.posZ;
    const playerDist = Math.hypot(toPlayerX, toPlayerZ);

    let desiredDirX = Math.cos(this.wanderAngle);
    let desiredDirZ = Math.sin(this.wanderAngle);
    let moveSpeed = 2.6;

    if (playerDist < 6.8 && playerDist > 0.05) {
      desiredDirX = -toPlayerX / playerDist;
      desiredDirZ = -toPlayerZ / playerDist;
      moveSpeed = 3.6; // プレイヤーより少し遅いため追走やダッシュで確実に仕留められる
    } else {
      this.wanderTurnTimer -= dt;
      if (this.wanderTurnTimer <= 0) {
        this.wanderTurnTimer = 1.4 + Math.random() * 1.6;
        this.wanderAngle += (Math.random() - 0.5) * 2.1;
      }
    }

    // 外周付近なら中心側へ優しく押し戻す
    const centerDist = Math.hypot(this.posX, this.posZ);
    if (centerDist > this.maxSafeRadius && centerDist > 0.1) {
      const pullX = -this.posX / centerDist;
      const pullZ = -this.posZ / centerDist;
      desiredDirX = desiredDirX * 0.45 + pullX * 0.55;
      desiredDirZ = desiredDirZ * 0.45 + pullZ * 0.55;
    }

    const dirLen = Math.hypot(desiredDirX, desiredDirZ) || 1;
    desiredDirX /= dirLen;
    desiredDirZ /= dirLen;

    const targetVx = desiredDirX * moveSpeed;
    const targetVz = desiredDirZ * moveSpeed;
    const steerLerp = 1 - Math.exp(-6.5 * dt);
    this.velX = THREE.MathUtils.lerp(this.velX, targetVx, steerLerp) + this.knockVx;
    this.velZ = THREE.MathUtils.lerp(this.velZ, targetVz, steerLerp) + this.knockVz;
    const knockDamp = Math.exp(-9 * dt);
    this.knockVx *= knockDamp;
    this.knockVz *= knockDamp;

    clampFn(this.posX, this.posZ, this.posX + this.velX * dt, this.posZ + this.velZ * dt, this.clampScratch);
    this.posX = this.clampScratch.x;
    this.posZ = this.clampScratch.z;

    if (Math.hypot(this.velX, this.velZ) > 0.15) {
      const targetAngle = Math.atan2(this.velX, this.velZ);
      let diff = targetAngle - this.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.angle += diff * (1 - Math.exp(-10 * dt));
    }

    // ドロップコイン生成
    this.dropCoinTimer -= dt;
    if (this.dropCoinTimer <= 0) {
      this.dropCoinTimer = TRAIL_DROP_INTERVAL;
      this.spawnTrailCoin(this.posX, this.posZ);
    }

    // 本体位置＆コミカルモーション反映
    this.entityRoot.position.set(this.posX, 0, this.posZ);
    const hopOffset = this.hopTimer > 0 ? Math.sin((this.hopTimer / 0.24) * Math.PI) * 0.42 : 0;
    const idleBob =
      this.era.id === 'reiwa'
        ? Math.sin(elapsedSec * 4.5) * 0.14
        : Math.abs(Math.sin(elapsedSec * 11.0)) * 0.12;
    this.visualGroup.position.y = idleBob + hopOffset;
    this.visualGroup.rotation.y = this.angle;

    for (let i = 0; i < this.animParts.length; i++) {
      const leg = this.animParts[i];
      if (leg) {
        leg.rotation.x = Math.sin(elapsedSec * 14 + i * Math.PI * 0.5) * 0.65;
      }
    }
    for (let i = 0; i < this.spinParts.length; i++) {
      const part = this.spinParts[i];
      if (part) {
        part.rotation.z += dt * (this.era.id === 'reiwa' ? 4.0 : 8.5);
      }
    }

    const blink =
      this.remainingSec < BLINK_WARNING_SEC
        ? 0.35 + 0.65 * Math.abs(Math.sin(elapsedSec * 11.0))
        : 1.0;
    this.beamMat.opacity = (0.24 + Math.sin(elapsedSec * 4.2) * 0.06) * blink;
    this.ringMat.opacity = 0.82 * blink;
    this.ringMesh.scale.setScalar(1 + Math.sin(elapsedSec * 5.2) * 0.1);
    this.ringMesh.rotation.z = elapsedSec * 1.8;
    this.visualGroup.visible =
      this.remainingSec >= BLINK_WARNING_SEC || Math.sin(elapsedSec * 14.0) > -0.35;

    // 4. プレイヤー通常接触チェック
    const dx = px - this.posX;
    const dz = pz - this.posZ;
    if (this.hitInvulnTimer <= 0 && dx * dx + dz * dz <= PASSIVE_HIT_RADIUS_SQ) {
      const hitRes = this.applyHit(px, pz);
      out.hit = hitRes.hit;
      out.defeated = hitRes.defeated;
      out.x = hitRes.x;
      out.z = hitRes.z;
      out.remainingHp = hitRes.remainingHp;
    } else {
      out.x = this.posX;
      out.z = this.posZ;
      out.remainingHp = this.hp;
    }

    return out;
  }

  /** ダッシュ発動時の体当たり判定（連続ヒットしやすいよう猶予を短縮） */
  public tryDashHit(px: number, pz: number, radius: number): RareDashHitResult {
    const out = this.dashHitScratch;
    out.hit = false;
    out.defeated = false;
    out.x = this.posX;
    out.z = this.posZ;
    out.remainingHp = this.hp;
    out.label = this.label;

    if (!this.active || this.hitInvulnTimer > 0.25) {
      return out;
    }
    const dx = px - this.posX;
    const dz = pz - this.posZ;
    if (dx * dx + dz * dz > radius * radius) {
      return out;
    }

    const hitRes = this.applyHit(px, pz);
    out.hit = hitRes.hit;
    out.defeated = hitRes.defeated;
    out.x = hitRes.x;
    out.z = hitRes.z;
    out.remainingHp = hitRes.remainingHp;
    return out;
  }

  /** ダッシュ衝撃波での周囲ドロップコイン一括回収 */
  public vacuumAllTrailCoins(px: number, pz: number, radius: number): number {
    const radiusSq = radius * radius;
    let collected = 0;
    let dirty = false;
    for (let i = 0; i < TRAIL_COIN_POOL_SIZE; i++) {
      if (this.coinActive[i] === 0) continue;
      const cx = this.coinX[i] ?? 0;
      const cz = this.coinZ[i] ?? 0;
      if ((cx - px) * (cx - px) + (cz - pz) * (cz - pz) <= radiusSq) {
        this.coinActive[i] = 0;
        this.coinMesh.setMatrixAt(i, this.hiddenMatrix);
        collected += 1;
        dirty = true;
      }
    }
    if (dirty) {
      this.coinMesh.instanceMatrix.needsUpdate = true;
    }
    return collected;
  }

  private applyHit(attackerX: number, attackerZ: number): {
    hit: boolean;
    defeated: boolean;
    x: number;
    z: number;
    remainingHp: number;
  } {
    const hitX = this.posX;
    const hitZ = this.posZ;
    this.hp = Math.max(0, this.hp - 1);
    this.syncHpPips();
    this.hitInvulnTimer = 0.55;
    this.hopTimer = 0.24;
    this.flashTimer = 0.14;
    for (let i = 0; i < this.flashMeshes.length; i++) {
      const m = this.flashMeshes[i];
      if (m) m.material = this.flashMat;
    }

    // ヒット方向に弾き飛ばし＋ミニコインを3個散らす
    let kx = hitX - attackerX;
    let kz = hitZ - attackerZ;
    const len = Math.hypot(kx, kz);
    if (len > 0.01) {
      kx /= len;
      kz /= len;
    } else {
      kx = Math.sin(this.angle);
      kz = Math.cos(this.angle);
    }
    this.knockVx = kx * 5.5;
    this.knockVz = kz * 5.5;
    this.wanderAngle = Math.atan2(kz, kx);

    for (let c = 0; c < 3; c++) {
      const ca = (c / 3) * Math.PI * 2 + Math.random() * 0.4;
      this.spawnTrailCoin(hitX + Math.cos(ca) * 0.75, hitZ + Math.sin(ca) * 0.75);
    }

    if (this.hp <= 0) {
      this.deactivate(true);
      return { hit: true, defeated: true, x: hitX, z: hitZ, remainingHp: 0 };
    }

    return { hit: true, defeated: false, x: hitX, z: hitZ, remainingHp: this.hp };
  }

  private spawnTrailCoin(x: number, z: number): void {
    const idx = this.coinCursor;
    this.coinCursor = (this.coinCursor + 1) % TRAIL_COIN_POOL_SIZE;
    this.coinActive[idx] = 1;
    this.coinAge[idx] = 0;
    this.coinX[idx] = x;
    this.coinZ[idx] = z;
    this.coinPhase[idx] = Math.random() * Math.PI * 2;
  }

  private syncHpPips(): void {
    for (let i = 0; i < this.hpPips.length; i++) {
      const pip = this.hpPips[i];
      if (pip) pip.visible = i < this.hp;
    }
  }

  private restoreFlashMaterials(): void {
    for (let i = 0; i < this.flashMeshes.length; i++) {
      const m = this.flashMeshes[i];
      const orig = this.flashOrigMats[i];
      if (m && orig) m.material = orig;
    }
  }

  private spawnAtCandidate(
    px: number,
    pz: number,
    clampFn: WalkableClampFn,
    upgradeTentPos: { x: number; z: number }
  ): void {
    const count = CANDIDATE_DIR_TABLE.length;
    const dist = Math.min(this.maxSafeRadius * 0.85, 6.2);
    for (let i = 0; i < count; i++) {
      const idx = (this.candidateCursor + i) % count;
      const dir = CANDIDATE_DIR_TABLE[idx]!;
      clampFn(0, 0, dir[0] * dist, dir[1] * dist, this.clampScratch);
      const tx = this.clampScratch.x;
      const tz = this.clampScratch.z;
      const pDistSq = (tx - px) ** 2 + (tz - pz) ** 2;
      const tDistSq = (tx - upgradeTentPos.x) ** 2 + (tz - upgradeTentPos.z) ** 2;
      if (pDistSq >= 3.0 * 3.0 && tDistSq >= 2.2 * 2.2) {
        this.candidateCursor = (idx + 1) % count;
        this.activateAt(tx, tz, px, pz);
        return;
      }
    }
    this.candidateCursor = (this.candidateCursor + 1) % count;
    clampFn(0, 0, 4.0, -3.5, this.clampScratch);
    this.activateAt(this.clampScratch.x, this.clampScratch.z, px, pz);
  }

  private activateAt(x: number, z: number, px: number, pz: number): void {
    this.active = true;
    this.hp = MAX_HP;
    this.syncHpPips();
    this.posX = x;
    this.posZ = z;
    this.remainingSec = ACTIVE_LIFETIME_SEC;
    this.hitInvulnTimer = 0;
    this.flashTimer = 0;
    this.hopTimer = 0;
    this.knockVx = 0;
    this.knockVz = 0;
    this.dropCoinTimer = 0.25;
    this.restoreFlashMaterials();

    const awayX = x - px;
    const awayZ = z - pz;
    this.wanderAngle = Math.atan2(awayZ, awayX);
    this.velX = Math.cos(this.wanderAngle) * 2.2;
    this.velZ = Math.sin(this.wanderAngle) * 2.2;
    this.angle = Math.atan2(this.velX, this.velZ);

    this.entityRoot.position.set(x, 0, z);
    this.entityRoot.visible = true;
    this.visualGroup.visible = true;
  }

  private deactivate(defeated: boolean): void {
    this.active = false;
    this.remainingSec = 0;
    this.flashTimer = 0;
    this.restoreFlashMaterials();
    this.cooldownSec = (defeated ? 58 : 48) + Math.random() * 24;
    this.entityRoot.visible = false;
  }

  /** 時代進化時の完全リソース破棄 */
  public dispose(): void {
    this.restoreFlashMaterials();
    for (let i = 0; i < this.ownedGeos.length; i++) {
      this.ownedGeos[i]?.dispose();
    }
    this.ownedGeos.length = 0;
    this.beamMat.dispose();
    this.ringMat.dispose();
    this.flashMat.dispose();
    this.coinMesh.dispose();
    this.group.clear();
  }
}
