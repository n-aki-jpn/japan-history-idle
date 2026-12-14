import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import type { EraConfig } from '../types/game';

export type WalkableClampFn = (
  prevX: number,
  prevZ: number,
  nextX: number,
  nextZ: number,
  out: THREE.Vector3
) => void;

const ACTIVE_LIFETIME_SEC = 24.0;
const BLINK_WARNING_SEC = 5.0;
const COLLECT_RADIUS_SQ = 1.45 * 1.45;
const SAFE_CANDIDATE_OFFSETS: readonly [number, number][] = [
  [-3.8, 3.2],
  [3.8, 3.2],
  [0.0, 5.2],
  [-4.6, -2.2],
  [4.6, -2.2],
  [0.0, -4.8],
  [-6.2, 0.8],
  [6.2, 0.8],
];

/**
 * フィールド上へ定期的に出現する「黄金のラッキーお宝」システム
 * - 時代別のローポリ黄金デザイン（黄金の土偶壺 / 千両箱 / 金塊トランク / 量子カプセル）
 * - 縦に伸びる光の柱＋回転足元リング付き（事前生成・フレーム中 new ゼロ・時代進化時完全 dispose）
 */
export class GoldenTreasureSystem {
  public readonly group = new THREE.Group();

  private readonly container = new THREE.Group();
  private readonly relicGroup = new THREE.Group();
  private readonly beamMesh: THREE.Mesh;
  private readonly ringMesh: THREE.Mesh;
  private readonly beamMat: THREE.MeshBasicMaterial;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly clampScratch = new THREE.Vector3();

  private active = false;
  private posX = 0;
  private posZ = 0;
  private remainingSec = 0;
  private cooldownSec = 20;
  private candidateCursor = 0;

  constructor(era: EraConfig, palette: ToonMaterialPalette) {
    this.cooldownSec = 18 + Math.random() * 7;

    // 1. 縦に伸びる半透明の光の柱（遠目からも一目で発見できる）
    const beamGeo = this.geo(new THREE.CylinderGeometry(0.32, 0.56, 7.2, 16, 1, true));
    beamGeo.translate(0, 3.6, 0);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: era.id === 'reiwa' ? 0x6ef6ff : 0xffe46b,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beamMesh = new THREE.Mesh(beamGeo, this.beamMat);

    // 2. 足元の回転発光リング
    const ringGeo = this.geo(new THREE.RingGeometry(0.58, 0.86, 28));
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xffd15c,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    this.ringMesh.position.y = 0.06;

    // 3. 時代別 黄金お宝メッシュ
    this.buildEraRelic(era, palette);

    this.container.add(this.beamMesh, this.ringMesh, this.relicGroup);
    this.container.visible = false;
    this.group.add(this.container);
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.ownedGeometries.push(g);
    return g;
  }

  private buildEraRelic(era: EraConfig, palette: ToonMaterialPalette): void {
    const goldMat = palette.toon('treasure_gold', 0xffd43b, 0xffaa00, 0.38);
    const trimMat = palette.toon('treasure_trim', 0xfff3b0, 0xffcc33, 0.28);
    const darkMat = palette.toon('treasure_dark', 0x5c2e0e);

    if (era.id === 'jomon') {
      // 黄金の土偶壺・勾玉オーブ付き
      const jar = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(0.28, 0.38, 0.62, 12)), goldMat);
      jar.position.y = 0.48;
      jar.castShadow = true;
      const rim = new THREE.Mesh(this.geo(new THREE.TorusGeometry(0.28, 0.07, 8, 16)), trimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.8;
      const band = new THREE.Mesh(this.geo(new THREE.TorusGeometry(0.36, 0.045, 8, 16)), trimMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.5;
      this.relicGroup.add(jar, rim, band);
    } else if (era.id === 'edo') {
      // 黄金の千両箱
      const box = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.76, 0.46, 0.54)), goldMat);
      box.position.y = 0.44;
      box.castShadow = true;
      const lid = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.82, 0.14, 0.6)), trimMat);
      lid.position.y = 0.72;
      const seal = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.18, 0.28, 0.58)), darkMat);
      seal.position.y = 0.5;
      this.relicGroup.add(box, lid, seal);
    } else if (era.id === 'meiji') {
      // 黄金インゴット積載トランク
      const trunk = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.8, 0.5, 0.52)), darkMat);
      trunk.position.y = 0.45;
      trunk.castShadow = true;
      for (let i = -1; i <= 1; i++) {
        const bar = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.2, 0.18, 0.42)), goldMat);
        bar.position.set(i * 0.24, 0.74, 0);
        this.relicGroup.add(bar);
      }
      const clasp = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.84, 0.09, 0.56)), trimMat);
      clasp.position.y = 0.48;
      this.relicGroup.add(trunk, clasp);
    } else {
      // 令和：ネオンゴールド量子カプセル
      const core = new THREE.Mesh(this.geo(new THREE.OctahedronGeometry(0.42, 0)), goldMat);
      core.position.y = 0.68;
      core.castShadow = true;
      const orbit = new THREE.Mesh(
        this.geo(new THREE.TorusGeometry(0.56, 0.055, 8, 24)),
        palette.basic('treasure_reiwa_halo', { color: 0x52f2ff })
      );
      orbit.position.y = 0.68;
      orbit.rotation.x = Math.PI / 3;
      this.relicGroup.add(core, orbit);
    }
  }

  /** デバッグメニューや演出用：プレイヤーの視界近くの安全位置へ即座に出現 */
  public forceSpawnNear(
    playerX: number,
    playerZ: number,
    clampFn: WalkableClampFn,
    upgradeTentPos: { x: number; z: number }
  ): void {
    const offsets: readonly [number, number][] = [
      [2.5, 0.6],
      [-2.5, 0.6],
      [0.6, 2.5],
      [0.6, -2.5],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i]!;
      clampFn(playerX, playerZ, playerX + off[0], playerZ + off[1], this.clampScratch);
      const tx = this.clampScratch.x;
      const tz = this.clampScratch.z;
      const tentDistSq = (tx - upgradeTentPos.x) ** 2 + (tz - upgradeTentPos.z) ** 2;
      const pDistSq = (tx - playerX) ** 2 + (tz - playerZ) ** 2;
      if (tentDistSq >= 1.9 * 1.9 && pDistSq >= 1.7 * 1.7) {
        this.activateAt(tx, tz);
        return;
      }
    }
    clampFn(playerX, playerZ, playerX + 2.4, playerZ, this.clampScratch);
    this.activateAt(this.clampScratch.x, this.clampScratch.z);
  }

  public isActive(): boolean {
    return this.active;
  }

  public getActivePosition(): { x: number; z: number } | null {
    if (!this.active) return null;
    return { x: this.posX, z: this.posZ };
  }

  /** 毎フレーム更新（自動スポーン・回転浮遊アニメ・接触回収判定） */
  public update(
    dt: number,
    elapsedSec: number,
    playerX: number,
    playerZ: number,
    clampFn: WalkableClampFn,
    upgradeTentPos: { x: number; z: number }
  ): { collected: boolean; x: number; z: number } {
    if (!this.active) {
      this.cooldownSec -= dt;
      if (this.cooldownSec <= 0) {
        this.spawnAtBestCandidate(playerX, playerZ, clampFn, upgradeTentPos);
      }
      return { collected: false, x: 0, z: 0 };
    }

    this.remainingSec -= dt;
    if (this.remainingSec <= 0) {
      this.deactivate();
      return { collected: false, x: 0, z: 0 };
    }

    // 浮遊・回転・光柱アニメーション（残り5秒で点滅警告）
    this.relicGroup.position.y = Math.sin(elapsedSec * 3.8) * 0.16;
    this.relicGroup.rotation.y = elapsedSec * 1.9;
    const ringScale = 1 + Math.sin(elapsedSec * 5.2) * 0.12;
    this.ringMesh.scale.setScalar(ringScale);
    this.ringMesh.rotation.z = elapsedSec * 1.5;

    const blink =
      this.remainingSec < BLINK_WARNING_SEC
        ? 0.35 + 0.65 * Math.abs(Math.sin(elapsedSec * 11.0))
        : 1.0;
    this.beamMat.opacity = (0.28 + Math.sin(elapsedSec * 4.5) * 0.08) * blink;
    this.ringMat.opacity = 0.82 * blink;
    this.relicGroup.visible = this.remainingSec >= BLINK_WARNING_SEC || Math.sin(elapsedSec * 14.0) > -0.35;

    const dx = playerX - this.posX;
    const dz = playerZ - this.posZ;
    if (dx * dx + dz * dz <= COLLECT_RADIUS_SQ) {
      const cx = this.posX;
      const cz = this.posZ;
      this.deactivate();
      return { collected: true, x: cx, z: cz };
    }

    return { collected: false, x: 0, z: 0 };
  }

  private spawnAtBestCandidate(
    playerX: number,
    playerZ: number,
    clampFn: WalkableClampFn,
    upgradeTentPos: { x: number; z: number }
  ): void {
    const count = SAFE_CANDIDATE_OFFSETS.length;
    for (let i = 0; i < count; i++) {
      const idx = (this.candidateCursor + i) % count;
      const cand = SAFE_CANDIDATE_OFFSETS[idx]!;
      clampFn(0, 0, cand[0], cand[1], this.clampScratch);
      const tx = this.clampScratch.x;
      const tz = this.clampScratch.z;
      const pDistSq = (tx - playerX) ** 2 + (tz - playerZ) ** 2;
      const tDistSq = (tx - upgradeTentPos.x) ** 2 + (tz - upgradeTentPos.z) ** 2;
      if (pDistSq >= 2.5 * 2.5 && tDistSq >= 2.4 * 2.4) {
        this.candidateCursor = (idx + 1) % count;
        this.activateAt(tx, tz);
        return;
      }
    }
    this.candidateCursor = (this.candidateCursor + 1) % count;
    clampFn(0, 0, -3.5, 3.0, this.clampScratch);
    this.activateAt(this.clampScratch.x, this.clampScratch.z);
  }

  private activateAt(x: number, z: number): void {
    this.active = true;
    this.posX = x;
    this.posZ = z;
    this.remainingSec = ACTIVE_LIFETIME_SEC;
    this.container.position.set(x, 0, z);
    this.container.visible = true;
    this.relicGroup.visible = true;
  }

  private deactivate(): void {
    this.active = false;
    this.remainingSec = 0;
    this.cooldownSec = 26 + Math.random() * 14;
    this.container.visible = false;
  }

  /** 時代進化時の完全リソース破棄 */
  public dispose(): void {
    for (let i = 0; i < this.ownedGeometries.length; i++) {
      this.ownedGeometries[i]?.dispose();
    }
    this.ownedGeometries.length = 0;
    this.beamMat.dispose();
    this.ringMat.dispose();
    this.group.clear();
  }
}
