import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import type { EraConfig } from '../types/game';

/** 効率低下ペナルティが発生するボトルネックID一覧 */
const PENALIZED_BOTTLENECK_IDS = new Set<string>([
  'jomon_sekisho_jam',
  'edo_black_ship',
  'meiji_smog_overwork',
]);

interface BobbingBubble {
  sprite: THREE.Sprite;
  baseY: number;
  phase: number;
}

interface SmokePuff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  baseScale: number;
  originX: number;
  originY: number;
  originZ: number;
}

interface WaveParticle {
  angle: number;
  speed: number;
  vy: number;
  baseY: number;
  scale: number;
}

/**
 * 時代終盤（進捗70%）に発生する「歴史の壁（物理ボトルネック）」と
 * 「歴史の決断」連打時の黄金衝撃波エフェクトを管理する3Dシステム。
 *
 * - すべての粒子・群集（溢れる米俵、黒船の黒煙、明治のスモッグ雲、光の粒子）は
 *   THREE.InstancedMesh ＋ 事前確保プールで描画し、毎フレームの new 割り当てをゼロに保つ。
 * - dispose() で自前生成した Geometry / 非キャッシュ Material / CanvasTexture を 100% 解放する。
 */
export class WallBottleneckSystem {
  public readonly group = new THREE.Group();

  private readonly palette: ToonMaterialPalette;
  private readonly bottleneckId: string;

  /** ボトルネック本体を格納するサブグループ（activateWall() まで非表示） */
  private readonly bottleneckGroup = new THREE.Group();
  /** 黄金の衝撃波＆上昇光粒子のサブグループ */
  private readonly waveGroup = new THREE.Group();

  private wallActive = false;
  private popProgress = 0;

  // --- 自前生成リソース追跡（100% リーク防止用） ---
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly instancedMeshes: THREE.InstancedMesh[] = [];

  // --- 共通演出：上下に揺れる3D吹き出しスプライト ---
  private readonly bobbingBubbles: BobbingBubble[] = [];

  // --- 時代1：関所渋滞用 ---
  private readonly hangingLanterns: THREE.Group[] = [];

  // --- 時代2：黒船来航用 ---
  private shipGroup: THREE.Group | null = null;
  private shipGlideProgress = 0;
  private readonly shipPaddleWheels: THREE.Group[] = [];
  private shipSmokeMesh: THREE.InstancedMesh | null = null;
  private readonly shipSmokePool: SmokePuff[] = [];

  // --- 時代3：明治スモッグ＆過労パンク用 ---
  private meijiSmogMesh: THREE.InstancedMesh | null = null;
  private readonly meijiSmogPool: SmokePuff[] = [];
  private beaconDomeMesh: THREE.Mesh | null = null;
  private beaconHaloMesh: THREE.Mesh | null = null;
  private beaconRingMesh: THREE.Mesh | null = null;
  private beaconRingMat: THREE.MeshBasicMaterial | null = null;
  private beaconHaloMat: THREE.MeshBasicMaterial | null = null;

  // --- 連打決断時の黄金衝撃波＆光粒子 ---
  private waveOuterRing: THREE.Mesh;
  private waveInnerRing: THREE.Mesh;
  private waveOuterMat: THREE.MeshBasicMaterial;
  private waveInnerMat: THREE.MeshBasicMaterial;
  private waveParticlesMesh: THREE.InstancedMesh;
  private waveParticlesMat: THREE.MeshBasicMaterial;
  private readonly waveParticles: WaveParticle[] = [];
  private waveActive = false;
  private waveElapsed = 0;
  private waveDuration = 0.72;
  private waveMaxRadius = 10;
  private waveRatio = 1;

  // --- 毎フレーム使い回すスクラッチ領域（GCスパイク防止） ---
  private readonly scratchObj = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(era: EraConfig, palette: ToonMaterialPalette) {
    this.palette = palette;
    this.bottleneckId = era.wallEvent.visualBottleneckId;

    this.bottleneckGroup.visible = false;
    this.waveGroup.visible = false;
    this.group.add(this.bottleneckGroup);
    this.group.add(this.waveGroup);

    // 時代別の物理ボトルネックを構築
    if (this.bottleneckId === 'jomon_sekisho_jam') {
      this.buildJomonSekishoJam();
    } else if (this.bottleneckId === 'edo_black_ship') {
      this.buildEdoBlackShip();
    } else if (this.bottleneckId === 'meiji_smog_overwork') {
      this.buildMeijiSmogOverwork();
    }

    // 黄金衝撃波＆上昇光粒子（全時代共通）
    const outerGeo = this.trackGeo(new THREE.RingGeometry(0.78, 1.0, 48));
    outerGeo.rotateX(-Math.PI / 2);
    this.waveOuterMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.waveOuterRing = new THREE.Mesh(outerGeo, this.waveOuterMat);
    this.waveOuterRing.position.y = 0.14;
    this.waveGroup.add(this.waveOuterRing);

    const innerGeo = this.trackGeo(new THREE.RingGeometry(0.56, 0.76, 48));
    innerGeo.rotateX(-Math.PI / 2);
    this.waveInnerMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfff8b8,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.waveInnerRing = new THREE.Mesh(innerGeo, this.waveInnerMat);
    this.waveInnerRing.position.y = 0.16;
    this.waveGroup.add(this.waveInnerRing);

    const sparkGeo = this.trackGeo(new THREE.OctahedronGeometry(0.16, 0));
    this.waveParticlesMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe478,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      })
    );
    const sparkCount = 40;
    this.waveParticlesMesh = this.trackInstanced(
      new THREE.InstancedMesh(sparkGeo, this.waveParticlesMat, sparkCount)
    );
    this.waveParticlesMesh.frustumCulled = false;
    for (let i = 0; i < sparkCount; i++) {
      this.waveParticles.push({
        angle: (i / sparkCount) * Math.PI * 2 + (i % 3) * 0.17,
        speed: 0.75 + (i % 5) * 0.14,
        vy: 2.2 + (i % 4) * 0.75,
        baseY: 0.18 + (i % 3) * 0.12,
        scale: 0.8 + (i % 4) * 0.25,
      });
      this.waveParticlesMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.waveParticlesMesh.instanceMatrix.needsUpdate = true;
    this.waveGroup.add(this.waveParticlesMesh);
  }

  /** 物理ボトルネックをフィールドに出現させる（スプリングバウンス付き） */
  public activateWall(): void {
    if (this.wallActive) return;
    this.wallActive = true;
    this.popProgress = 0.001;
    this.bottleneckGroup.visible = true;

    if (this.bottleneckId === 'edo_black_ship' && this.shipGroup) {
      this.shipGlideProgress = 0;
      this.shipGroup.position.set(-12.0, -0.22, -25.5);
      this.shipGroup.scale.setScalar(0.15);
    } else {
      this.bottleneckGroup.scale.setScalar(0.01);
    }
  }

  /** 歴史の壁が現在発生中かどうか */
  public isWallActive(): boolean {
    return this.wallActive;
  }

  /** ボトルネック発生中の収穫・生産効率倍率を返す */
  public getEfficiencyMultiplier(): number {
    if (this.wallActive && PENALIZED_BOTTLENECK_IDS.has(this.bottleneckId)) {
      return 0.45;
    }
    return 1.0;
  }

  /** 関所ゲートによるNPC・ワーカーの通行ブロック判定（交換所(0,0)〜通貨置き場(0,2)の中央南通り z=2.6） */
  public isBlockingWorkerAt(worldX: number, worldZ: number): boolean {
    return (
      this.wallActive &&
      this.bottleneckId === 'jomon_sekisho_jam' &&
      Math.abs(worldX) < 1.15 &&
      worldZ > 2.12 &&
      worldZ < 3.08
    );
  }

  /** 時代決断イベントのタップに応じて黄金の衝撃波＆光粒子を放つ */
  public triggerWavePulse(tapStep: number, requiredTaps: number): void {
    const safeRequired = Math.max(1, requiredTaps);
    const ratio = THREE.MathUtils.clamp(tapStep / safeRequired, 0.15, 1.0);
    this.waveRatio = ratio;
    this.waveMaxRadius = 3.8 + ratio * 12.2;
    this.waveDuration = 0.62 + ratio * 0.24;
    this.waveElapsed = 0;
    this.waveActive = true;
    this.waveGroup.visible = true;

    this.waveOuterRing.scale.setScalar(0.4);
    this.waveInnerRing.scale.setScalar(0.25);
    this.waveOuterMat.opacity = 0.95;
    this.waveInnerMat.opacity = 1.0;
    this.waveParticlesMat.opacity = 0.95;
  }

  /** 毎フレームのアニメーション更新（新規オブジェクト割り当てゼロ） */
  public update(dt: number, elapsedSec: number): void {
    // 1. ボトルネック出現時のスプリングバウンス
    if (this.wallActive) {
      if (this.popProgress > 0 && this.popProgress < 1) {
        this.popProgress = Math.min(1, this.popProgress + dt * 2.2);
        const t = this.popProgress;
        const c1 = 2.05;
        const c3 = c1 + 1;
        const overshoot = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
        const sc = Math.max(0.01, overshoot);

        if (this.bottleneckId === 'edo_black_ship' && this.shipGroup) {
          this.shipGroup.scale.setScalar(sc);
        } else {
          this.bottleneckGroup.scale.setScalar(sc);
        }
      }

      // 時代別の継続アニメーション
      if (this.bottleneckId === 'jomon_sekisho_jam') {
        this.updateJomonLanterns(elapsedSec);
      } else if (this.bottleneckId === 'edo_black_ship') {
        this.updateEdoBlackShip(dt, elapsedSec);
      } else if (this.bottleneckId === 'meiji_smog_overwork') {
        this.updateMeijiSmog(dt, elapsedSec);
      }

      // 吹き出しスプライトの上下ボビング
      for (let i = 0; i < this.bobbingBubbles.length; i++) {
        const b = this.bobbingBubbles[i];
        if (!b) continue;
        b.sprite.position.y = b.baseY + Math.sin(elapsedSec * 3.1 + b.phase) * 0.11;
      }
    }

    // 2. 黄金衝撃波＆光粒子アニメーション
    if (this.waveActive) {
      this.waveElapsed += dt;
      const p = Math.min(1, this.waveElapsed / this.waveDuration);
      const easeOut = 1 - Math.pow(1 - p, 2.4);

      const outerR = THREE.MathUtils.lerp(0.6, this.waveMaxRadius, easeOut);
      const innerR = THREE.MathUtils.lerp(0.3, this.waveMaxRadius * 0.78, easeOut);
      this.waveOuterRing.scale.set(outerR, 1, outerR);
      this.waveInnerRing.scale.set(innerR, 1, innerR);

      const fade = 1 - p;
      this.waveOuterMat.opacity = fade * 0.92;
      this.waveInnerMat.opacity = fade * 0.96;
      this.waveParticlesMat.opacity = fade;

      const liftHeight = 1.8 + this.waveRatio * 2.8;
      for (let i = 0; i < this.waveParticles.length; i++) {
        const pt = this.waveParticles[i];
        if (!pt) continue;
        const radius = outerR * pt.speed * 0.95;
        const px = Math.cos(pt.angle + p * 0.7) * radius;
        const pz = Math.sin(pt.angle + p * 0.7) * radius;
        const py = pt.baseY + p * pt.vy * (liftHeight * 0.45);
        const s = pt.scale * (0.45 + this.waveRatio * 0.85) * (1 - p * 0.75);

        this.scratchObj.position.set(px, py, pz);
        this.scratchObj.rotation.set(elapsedSec * 4 + i, elapsedSec * 3, i);
        this.scratchObj.scale.setScalar(Math.max(0.01, s));
        this.scratchObj.updateMatrix();
        this.waveParticlesMesh.setMatrixAt(i, this.scratchObj.matrix);
      }
      this.waveParticlesMesh.instanceMatrix.needsUpdate = true;

      if (p >= 1) {
        this.waveActive = false;
        this.waveGroup.visible = false;
      }
    }
  }

  /** すべてのジオメトリ・非キャッシュマテリアル・CanvasTexture・InstancedMesh を完全解放 */
  public dispose(): void {
    for (let i = 0; i < this.instancedMeshes.length; i++) {
      this.instancedMeshes[i]?.dispose();
    }
    this.instancedMeshes.length = 0;

    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i]?.dispose();
    }
    this.geometries.length = 0;

    for (let i = 0; i < this.ownedMaterials.length; i++) {
      this.ownedMaterials[i]?.dispose();
    }
    this.ownedMaterials.length = 0;

    for (let i = 0; i < this.textures.length; i++) {
      this.textures[i]?.dispose();
    }
    this.textures.length = 0;

    this.bobbingBubbles.length = 0;
    this.hangingLanterns.length = 0;
    this.shipPaddleWheels.length = 0;
    this.shipSmokePool.length = 0;
    this.meijiSmogPool.length = 0;
    this.waveParticles.length = 0;
    this.shipGroup = null;
    this.shipSmokeMesh = null;
    this.meijiSmogMesh = null;
    this.beaconDomeMesh = null;
    this.beaconHaloMesh = null;
    this.beaconRingMesh = null;
    this.beaconRingMat = null;
    this.beaconHaloMat = null;

    this.bottleneckGroup.clear();
    this.waveGroup.clear();
    this.group.clear();
  }

  // =========================================================================
  // 時代1：関所渋滞（溢れる米俵 ＋ 関所ゲート ＋ 提灯）
  // =========================================================================
  private buildJomonSekishoJam(): void {
    const woodMat = this.palette.toon('wall_sekisho_wood', 0x6b4423);
    const darkWoodMat = this.palette.toon('wall_sekisho_darkwood', 0x452b15);
    const barRedMat = this.palette.toon('wall_sekisho_bar_red', 0xc9382b);
    const barCreamMat = this.palette.toon('wall_sekisho_bar_cream', 0xf4ead2);
    const lanternGlowMat = this.palette.toon('wall_sekisho_lantern', 0xff3b2f, 0xff2211, 0.9);
    const lanternCapMat = this.palette.toon('wall_sekisho_lantern_cap', 0x222026);
    const ropeMat = this.palette.toon('wall_sekisho_rope', 0xa67c37);

    // 1. 通貨置き場 (0, 5.2) と関所 (0, 2.6) の脇の広場 (1.95, 0, 3.65) に溢れ散乱した米俵（InstancedMesh）
    const baleGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.44, 10));
    baleGeo.rotateZ(Math.PI / 2);
    const baleMat = this.palette.toon('wall_overflow_bale', 0xeec45e);
    const baleOffsets: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [0.0, 0.18, 0.55, 0.2, 0.05],
      [-0.42, 0.18, 0.48, -0.6, 0.1],
      [0.45, 0.18, 0.42, 0.8, -0.05],
      [-0.78, 0.18, 0.15, 0.4, 0.12],
      [0.72, 0.18, 0.05, -0.5, -0.1],
      [-0.55, 0.18, -0.45, 1.1, 0.08],
      [0.52, 0.18, -0.52, -0.9, 0.04],
      [-0.18, 0.18, 0.88, 0.15, -0.14],
      [0.24, 0.18, 0.85, -0.35, 0.16],
      [-0.95, 0.18, 0.58, 0.95, 0.0],
      [0.85, 0.18, 0.62, -0.75, 0.08],
      [0.02, 0.46, 0.52, -0.4, 0.22],
      [-0.36, 0.46, 0.36, 0.7, -0.18],
      [0.36, 0.46, 0.32, 0.1, 0.25],
      [-0.58, 0.46, -0.12, 1.3, -0.12],
      [0.56, 0.46, -0.18, -1.1, 0.15],
      [-0.12, 0.46, -0.48, 0.5, 0.08],
      [0.08, 0.74, 0.4, 0.9, -0.25],
      [-0.25, 0.74, 0.15, -0.3, 0.3],
      [0.28, 0.74, 0.08, 0.45, -0.2],
      [-0.02, 1.0, 0.24, 1.2, 0.35],
      [-0.74, 0.18, 0.88, 0.25, 0.08],
    ];
    const baleMesh = this.trackInstanced(
      new THREE.InstancedMesh(baleGeo, baleMat, baleOffsets.length)
    );
    baleMesh.castShadow = true;
    const granaryCenterX = 1.95;
    const granaryCenterZ = 3.65;
    for (let i = 0; i < baleOffsets.length; i++) {
      const b = baleOffsets[i];
      if (!b) continue;
      this.scratchObj.position.set(granaryCenterX + b[0], b[1], granaryCenterZ + b[2]);
      this.scratchObj.rotation.set(b[4], b[3], b[4] * 0.6);
      this.scratchObj.scale.setScalar(1.0);
      this.scratchObj.updateMatrix();
      baleMesh.setMatrixAt(i, this.scratchObj.matrix);
    }
    baleMesh.instanceMatrix.needsUpdate = true;
    this.bottleneckGroup.add(baleMesh);

    // 2. 交換所 (0,0) と通貨置き場 (0,5.2) を結ぶ中央南通り (0, 0, 2.6) を塞ぐ木製・関所ゲート
    const gateGroup = new THREE.Group();
    gateGroup.position.set(0.0, 0, 2.6);
    gateGroup.rotation.y = -Math.PI / 2;

    const postGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 1.65, 0.18));
    const baseStoneGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.22, 0.32));
    const postZPositions = [-0.92, 0.92];
    for (let i = 0; i < postZPositions.length; i++) {
      const pz = postZPositions[i];
      if (pz === undefined) continue;
      const base = new THREE.Mesh(baseStoneGeo, darkWoodMat);
      base.position.set(0, 0.11, pz);
      base.castShadow = true;
      gateGroup.add(base);

      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(0, 0.82, pz);
      post.castShadow = true;
      gateGroup.add(post);
    }

    // 冠木（上部の横梁）と小屋根
    const lintelGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.18, 2.38));
    const lintel = new THREE.Mesh(lintelGeo, darkWoodMat);
    lintel.position.set(0, 1.62, 0);
    lintel.castShadow = true;
    gateGroup.add(lintel);

    const roofGeo = this.trackGeo(new THREE.BoxGeometry(0.48, 0.1, 2.48));
    const roof = new THREE.Mesh(roofGeo, woodMat);
    roof.position.set(0, 1.74, 0);
    roof.castShadow = true;
    gateGroup.add(roof);

    // 関所看板プレート
    const plaqueGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.28, 0.62));
    const plaque = new THREE.Mesh(plaqueGeo, ropeMat);
    plaque.position.set(0, 1.46, 0);
    gateGroup.add(plaque);

    // 交差した木製バリケードバー（X字＋横貫）
    const crossBarGeo = this.trackGeo(new THREE.BoxGeometry(0.1, 0.12, 2.02));
    const crossA = new THREE.Mesh(crossBarGeo, barRedMat);
    crossA.position.set(0, 0.72, 0);
    crossA.rotation.x = 0.44;
    crossA.castShadow = true;
    gateGroup.add(crossA);

    const crossB = new THREE.Mesh(crossBarGeo, barCreamMat);
    crossB.position.set(0, 0.72, 0);
    crossB.rotation.x = -0.44;
    crossB.castShadow = true;
    gateGroup.add(crossB);

    const midBarGeo = this.trackGeo(new THREE.BoxGeometry(0.12, 0.14, 1.88));
    const midBar = new THREE.Mesh(midBarGeo, woodMat);
    midBar.position.set(0, 0.72, 0);
    midBar.castShadow = true;
    gateGroup.add(midBar);

    // 赤く光る提灯（左右2灯、揺れるアニメ付き）
    const lanternBodyGeo = this.trackGeo(new THREE.SphereGeometry(0.16, 12, 10));
    lanternBodyGeo.scale(1, 1.35, 1);
    const lanternCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 10));
    const lanternCordGeo = this.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 6));

    const lanternZOffsets = [-1.05, 1.05];
    for (let i = 0; i < lanternZOffsets.length; i++) {
      const lz = lanternZOffsets[i];
      if (lz === undefined) continue;
      const lanternPivot = new THREE.Group();
      lanternPivot.position.set(0.14, 1.56, lz);

      const cord = new THREE.Mesh(lanternCordGeo, darkWoodMat);
      cord.position.y = -0.12;
      const topCap = new THREE.Mesh(lanternCapGeo, lanternCapMat);
      topCap.position.y = -0.24;
      const body = new THREE.Mesh(lanternBodyGeo, lanternGlowMat);
      body.position.y = -0.42;
      const botCap = new THREE.Mesh(lanternCapGeo, lanternCapMat);
      botCap.position.y = -0.6;

      lanternPivot.add(cord, topCap, body, botCap);
      gateGroup.add(lanternPivot);
      this.hangingLanterns.push(lanternPivot);
    }

    this.bottleneckGroup.add(gateGroup);

    // 3. 上下に揺れる3D吹き出しスプライト
    this.addSpeechBubble('🚧 関所で通れない！', '#ff5252', 0.0, 2.55, 2.6, 0.0, 3.5, 1.02);
    this.addSpeechBubble('💦 米が重すぎる！', '#ff9800', 1.95, 2.15, 3.65, 1.7, 3.3, 0.98);
  }

  private updateJomonLanterns(elapsedSec: number): void {
    for (let i = 0; i < this.hangingLanterns.length; i++) {
      const l = this.hangingLanterns[i];
      if (!l) continue;
      l.rotation.z = Math.sin(elapsedSec * 3.1 + i * 1.4) * 0.12;
      l.rotation.x = Math.cos(elapsedSec * 2.4 + i) * 0.07;
    }
  }

  // =========================================================================
  // 時代2：黒船来航（北の海から滑走してくる巨大蒸気黒船）
  // =========================================================================
  private buildEdoBlackShip(): void {
    const hullBlackMat = this.palette.toon('wall_blackship_hull', 0x161920);
    const deckMat = this.palette.toon('wall_blackship_deck', 0x3a2a1e);
    const redTrimMat = this.palette.toon('wall_blackship_red', 0xc2272d);
    const goldTrimMat = this.palette.toon('wall_blackship_gold', 0xf2c230, 0x705100, 0.18);
    const mastMat = this.palette.toon('wall_blackship_mast', 0x2c241f);
    const sailMat = this.palette.toon('wall_blackship_sail', 0xd6d2c8);
    const ironMat = this.palette.toon('wall_blackship_iron', 0x2b303a);
    const wakeMat = this.palette.basic('wall_blackship_wake', {
      color: 0xd6f6ff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });

    const ship = new THREE.Group();
    ship.position.set(-12.0, -0.22, -25.5);
    // 15×15江戸浮島の北西沖に劇的に横付けし、両吹き出しが映える配置
    ship.rotation.y = -0.22;
    this.shipGroup = ship;

    // 主船体（漆黒ハル）
    const hullGeo = this.trackGeo(new THREE.BoxGeometry(5.2, 1.05, 1.85));
    const hull = new THREE.Mesh(hullGeo, hullBlackMat);
    hull.position.set(0, 0.42, 0);
    hull.castShadow = true;
    ship.add(hull);

    // 尖った船首（バウウェッジ）＋船首斜檣（バウスプリット）
    const bowGeo = this.trackGeo(new THREE.ConeGeometry(0.95, 1.65, 4));
    bowGeo.rotateY(Math.PI / 4);
    bowGeo.rotateZ(-Math.PI / 2);
    bowGeo.scale(1, 0.62, 0.92);
    const bow = new THREE.Mesh(bowGeo, hullBlackMat);
    bow.position.set(3.25, 0.44, 0);
    bow.castShadow = true;
    ship.add(bow);

    const bowspritGeo = this.trackGeo(new THREE.CylinderGeometry(0.04, 0.08, 1.6, 8));
    bowspritGeo.rotateZ(-Math.PI / 2 + 0.25);
    const bowsprit = new THREE.Mesh(bowspritGeo, mastMat);
    bowsprit.position.set(4.15, 1.02, 0);
    ship.add(bowsprit);

    // 船尾楼（クォーターデッキ）
    const sternGeo = this.trackGeo(new THREE.BoxGeometry(1.45, 0.48, 1.72));
    const stern = new THREE.Mesh(sternGeo, hullBlackMat);
    stern.position.set(-1.95, 1.08, 0);
    stern.castShadow = true;
    ship.add(stern);

    // 甲板
    const deckGeo = this.trackGeo(new THREE.BoxGeometry(4.95, 0.12, 1.66));
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.set(0.05, 0.96, 0);
    ship.add(deck);

    // 赤・金のトリムライン＆砲門列
    const redBandGeo = this.trackGeo(new THREE.BoxGeometry(5.26, 0.16, 1.92));
    const redBand = new THREE.Mesh(redBandGeo, redTrimMat);
    redBand.position.set(0, 0.72, 0);
    ship.add(redBand);

    const goldBandGeo = this.trackGeo(new THREE.BoxGeometry(5.28, 0.08, 1.94));
    const goldBand = new THREE.Mesh(goldBandGeo, goldTrimMat);
    goldBand.position.set(0, 0.92, 0);
    ship.add(goldBand);

    // 両舷の砲門アクセント
    const portGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.14, 1.96));
    for (let i = -2; i <= 2; i++) {
      if (i === 0) continue;
      const port = new THREE.Mesh(portGeo, goldTrimMat);
      port.position.set(i * 0.86, 0.52, 0);
      ship.add(port);
    }

    // 回転する左右の外輪（パドルホイール）
    const wheelRingGeo = this.trackGeo(new THREE.TorusGeometry(0.68, 0.07, 8, 18));
    const bladeGeo = this.trackGeo(new THREE.BoxGeometry(0.1, 1.38, 0.28));
    const hubGeo = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.34, 12));
    hubGeo.rotateX(Math.PI / 2);
    const wheelHouseGeo = this.trackGeo(new THREE.CylinderGeometry(0.86, 0.86, 0.4, 14, 1, false, 0, Math.PI));
    wheelHouseGeo.rotateZ(Math.PI / 2);
    wheelHouseGeo.rotateY(Math.PI / 2);

    const wheelSides = [-1.06, 1.06];
    for (let s = 0; s < wheelSides.length; s++) {
      const sz = wheelSides[s];
      if (sz === undefined) continue;

      const wheelHouse = new THREE.Mesh(wheelHouseGeo, hullBlackMat);
      wheelHouse.position.set(0.05, 0.72, sz * 0.94);
      ship.add(wheelHouse);

      const wheelGroup = new THREE.Group();
      wheelGroup.position.set(0.05, 0.52, sz);

      const ring = new THREE.Mesh(wheelRingGeo, redTrimMat);
      wheelGroup.add(ring);

      const hub = new THREE.Mesh(hubGeo, goldTrimMat);
      wheelGroup.add(hub);

      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(bladeGeo, deckMat);
        blade.rotation.z = (b * Math.PI) / 4;
        wheelGroup.add(blade);
      }

      ship.add(wheelGroup);
      this.shipPaddleWheels.push(wheelGroup);
    }

    // 3本の高いマスト（フォア・メイン・ミズン）
    const mastSpecs: ReadonlyArray<readonly [number, number]> = [
      [1.65, 3.1],
      [0.15, 3.75],
      [-1.55, 2.85],
    ];
    for (let i = 0; i < mastSpecs.length; i++) {
      const spec = mastSpecs[i];
      if (!spec) continue;
      const [mx, mh] = spec;
      const mastGeo = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.1, mh, 8));
      const mast = new THREE.Mesh(mastGeo, mastMat);
      mast.position.set(mx, 0.95 + mh * 0.5, 0);
      mast.castShadow = true;
      ship.add(mast);

      // 横桁（ヤード）＋巻かれた帆
      const yardHeights = [0.48, 0.78];
      for (let yIdx = 0; yIdx < yardHeights.length; yIdx++) {
        const yh = yardHeights[yIdx];
        if (yh === undefined) continue;
        const span = 1.45 - yIdx * 0.35;
        const yardGeo = this.trackGeo(new THREE.CylinderGeometry(0.035, 0.035, span, 6));
        yardGeo.rotateX(Math.PI / 2);
        const yard = new THREE.Mesh(yardGeo, mastMat);
        yard.position.set(mx, 0.95 + mh * yh, 0);
        ship.add(yard);

        const sailGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, span * 0.86, 8));
        sailGeo.rotateX(Math.PI / 2);
        const sail = new THREE.Mesh(sailGeo, sailMat);
        sail.position.set(mx + 0.08, 0.95 + mh * yh - 0.1, 0);
        ship.add(sail);
      }

      // マスト頂上の赤い旗
      const flagGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.2, 0.03));
      const flag = new THREE.Mesh(flagGeo, redTrimMat);
      flag.position.set(mx - 0.22, 0.95 + mh - 0.12, 0);
      ship.add(flag);
    }

    // 太い蒸気煙突（中央後方寄り x = -0.68）
    const funnelGeo = this.trackGeo(new THREE.CylinderGeometry(0.27, 0.31, 2.35, 12));
    const funnel = new THREE.Mesh(funnelGeo, ironMat);
    funnel.position.set(-0.68, 2.1, 0);
    funnel.castShadow = true;
    ship.add(funnel);

    const funnelRingGeo = this.trackGeo(new THREE.CylinderGeometry(0.295, 0.295, 0.24, 12));
    const funnelRing = new THREE.Mesh(funnelRingGeo, redTrimMat);
    funnelRing.position.set(-0.68, 2.92, 0);
    ship.add(funnelRing);

    // 艦底の白い航跡リング
    const wakeGeo = this.trackGeo(new THREE.RingGeometry(2.65, 3.05, 32));
    wakeGeo.rotateX(-Math.PI / 2);
    wakeGeo.scale(1.1, 1, 0.45);
    const wake = new THREE.Mesh(wakeGeo, wakeMat);
    wake.position.set(0, -0.18, 0);
    ship.add(wake);

    // 黒船と連動して揺れる吹き出しスプライト（船体グループに同梱、15×15島沖から視認しやすいサイズ）
    this.addSpeechBubbleTo(ship, '🚢 黒船来航！', '#ff4d4d', -0.4, 5.45, 0.0, 0.0, 3.9, 1.12);
    this.addSpeechBubbleTo(
      ship,
      '💦 人力と帆船じゃ太刀打ちできない！',
      '#ff9800',
      0.1,
      4.25,
      0.2,
      1.6,
      4.9,
      1.08
    );

    this.bottleneckGroup.add(ship);

    // 煙突から吹き上がる黒煙パーティクル（InstancedMesh 24個）
    const smokeGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.32, 1));
    const smokeMat = this.palette.toon('wall_blackship_smoke', 0x262830);
    const puffCount = 24;
    this.shipSmokeMesh = this.trackInstanced(
      new THREE.InstancedMesh(smokeGeo, smokeMat, puffCount)
    );
    this.shipSmokeMesh.frustumCulled = false;

    for (let i = 0; i < puffCount; i++) {
      const age = (i / puffCount) * 2.4;
      this.shipSmokePool.push({
        x: -0.68,
        y: 3.35 + age * 1.4,
        z: 0,
        vx: -0.55 - (i % 4) * 0.16,
        vy: 1.35 + (i % 3) * 0.25,
        vz: -0.25 + ((i % 5) - 2) * 0.12,
        age,
        maxAge: 2.4,
        baseScale: 0.72 + (i % 4) * 0.18,
        originX: -0.68,
        originY: 3.32,
        originZ: 0,
      });
      this.shipSmokeMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.shipSmokeMesh.instanceMatrix.needsUpdate = true;
    // 船体の子に配置すると船の航行に合わせて煙も自然についてくる
    ship.add(this.shipSmokeMesh);
  }

  private updateEdoBlackShip(dt: number, elapsedSec: number): void {
    const ship = this.shipGroup;
    if (!ship) return;

    // (-12, -0.22, -25.5) から (-7.5, -0.22, -22.5) へ滑らかに接近し、不気味に上下揺動する
    if (this.shipGlideProgress < 1) {
      this.shipGlideProgress = Math.min(1, this.shipGlideProgress + dt * 0.68);
    }
    const ease = 1 - Math.pow(1 - this.shipGlideProgress, 2.5);
    ship.position.x = THREE.MathUtils.lerp(-12.0, -7.5, ease);
    ship.position.z = THREE.MathUtils.lerp(-25.5, -22.5, ease);
    ship.position.y = -0.22 + Math.sin(elapsedSec * 2.1) * 0.11;
    ship.rotation.z = Math.sin(elapsedSec * 1.6) * 0.035;
    ship.rotation.x = Math.cos(elapsedSec * 1.9) * 0.025;

    // 両舷の外輪を回転
    for (let i = 0; i < this.shipPaddleWheels.length; i++) {
      const w = this.shipPaddleWheels[i];
      if (!w) continue;
      w.rotation.z -= dt * 3.4;
    }

    // 黒煙 InstancedMesh 更新（24パフ）
    if (this.shipSmokeMesh) {
      for (let i = 0; i < this.shipSmokePool.length; i++) {
        const p = this.shipSmokePool[i];
        if (!p) continue;
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.age -= p.maxAge;
          p.x = p.originX + ((i % 3) - 1) * 0.08;
          p.y = p.originY;
          p.z = p.originZ + (((i + 1) % 3) - 1) * 0.08;
        }
        const t = p.age / p.maxAge;
        const px = p.originX + p.vx * p.age;
        const py = p.originY + p.vy * p.age;
        const pz = p.originZ + p.vz * p.age + Math.sin(elapsedSec * 2.2 + i) * 0.14;
        const sc = p.baseScale * (0.55 + t * 1.65) * (t > 0.82 ? (1 - t) / 0.18 : 1);

        this.scratchObj.position.set(px, py, pz);
        this.scratchObj.rotation.set(p.age * 1.2 + i, p.age * 0.9, i);
        this.scratchObj.scale.setScalar(Math.max(0.01, sc));
        this.scratchObj.updateMatrix();
        this.shipSmokeMesh.setMatrixAt(i, this.scratchObj.matrix);
      }
      this.shipSmokeMesh.instanceMatrix.needsUpdate = true;
    }
  }

  // =========================================================================
  // 時代3：明治スモッグ＆過労パンク（32個の黒煙スモッグ ＋ 未検品木箱山 ＋ 警告灯）
  // =========================================================================
  private buildMeijiSmogOverwork(): void {
    // 1. 工場・中央エリア上空に立ち込める黒煙スモッグ雲（InstancedMesh 32球）
    const smogGeo = this.trackGeo(new THREE.IcosahedronGeometry(0.46, 1));
    const smogMat = this.palette.toon('wall_meiji_smog', 0x2a2c35);
    const smogCount = 32;
    this.meijiSmogMesh = this.trackInstanced(
      new THREE.InstancedMesh(smogGeo, smogMat, smogCount)
    );
    this.meijiSmogMesh.frustumCulled = false;

    const plumeCenters: ReadonlyArray<readonly [number, number, number]> = [
      [-6.2, 1.35, -1.4],
      [-2.8, 1.25, 2.2],
      [2.8, 1.35, -1.8],
      [6.2, 1.3, 1.6],
    ];
    for (let i = 0; i < smogCount; i++) {
      const c = plumeCenters[i % plumeCenters.length] ?? [-1.5, 1.2, 0];
      const ox = c[0] + (((i * 7) % 5) - 2) * 0.38;
      const oy = c[1];
      const oz = c[2] + (((i * 11) % 5) - 2) * 0.38;
      const maxAge = 2.6 + (i % 4) * 0.45;
      this.meijiSmogPool.push({
        x: ox,
        y: oy,
        z: oz,
        vx: (((i % 5) - 2) * 0.14),
        vy: 1.05 + (i % 3) * 0.22,
        vz: (((i % 3) - 1) * 0.15),
        age: (i / smogCount) * maxAge,
        maxAge,
        baseScale: 0.8 + (i % 5) * 0.2,
        originX: ox,
        originY: oy,
        originZ: oz,
      });
      this.meijiSmogMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.meijiSmogMesh.instanceMatrix.needsUpdate = true;
    this.bottleneckGroup.add(this.meijiSmogMesh);

    // 2. (1.2, 0, 0.2) 付近に積み上がった未検品クレート（木箱）の山（InstancedMesh）
    const crateGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.4, 0.46));
    const crateMat = this.palette.toon('wall_meiji_crate', 0xb8864b);
    const crateOffsets: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [0.0, 0.2, 0.0, 0.18, 0.0],
      [-0.48, 0.2, 0.18, -0.35, 0.05],
      [0.46, 0.2, -0.15, 0.52, -0.06],
      [-0.22, 0.2, -0.45, 0.82, 0.04],
      [0.26, 0.2, 0.46, -0.22, 0.08],
      [0.68, 0.2, 0.32, 0.4, -0.12],
      [-0.72, 0.2, -0.24, -0.68, 0.07],
      [-0.12, 0.6, 0.08, 0.44, -0.14],
      [0.34, 0.6, 0.04, -0.58, 0.16],
      [0.08, 0.6, -0.32, 0.28, 0.1],
      [-0.38, 0.58, 0.28, -0.18, -0.22],
      [0.12, 0.98, -0.06, 0.72, 0.2],
      [-0.14, 0.98, 0.14, -0.42, -0.24],
      [0.02, 1.32, 0.04, 0.3, 0.28],
    ];
    const crateMesh = this.trackInstanced(
      new THREE.InstancedMesh(crateGeo, crateMat, crateOffsets.length)
    );
    crateMesh.castShadow = true;
    const baseCrateX = 1.45;
    const baseCrateZ = 2.6;
    for (let i = 0; i < crateOffsets.length; i++) {
      const cr = crateOffsets[i];
      if (!cr) continue;
      this.scratchObj.position.set(baseCrateX + cr[0], cr[1], baseCrateZ + cr[2]);
      this.scratchObj.rotation.set(cr[4], cr[3], cr[4] * 0.7);
      this.scratchObj.scale.setScalar(1.0);
      this.scratchObj.updateMatrix();
      crateMesh.setMatrixAt(i, this.scratchObj.matrix);
    }
    crateMesh.instanceMatrix.needsUpdate = true;
    this.bottleneckGroup.add(crateMesh);

    // 17×17明治中央工業広場 (0, 0, 2.6) に赤い注意テープ支柱＋脈動する警告ビーコン
    const poleMat = this.palette.toon('wall_meiji_beacon_pole', 0x333742);
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.09, 1.75, 8));
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(0, 0.875, 2.6);
    pole.castShadow = true;
    this.bottleneckGroup.add(pole);

    const beaconCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.18, 0.1, 12));
    const beaconCap = new THREE.Mesh(beaconCapGeo, poleMat);
    beaconCap.position.set(0, 1.76, 2.6);
    this.bottleneckGroup.add(beaconCap);

    const domeGeo = this.trackGeo(new THREE.SphereGeometry(0.18, 12, 10));
    const domeMat = this.palette.toon('wall_meiji_beacon_red', 0xff2b2b, 0xff1111, 1.0);
    this.beaconDomeMesh = new THREE.Mesh(domeGeo, domeMat);
    this.beaconDomeMesh.position.set(0, 1.9, 2.6);
    this.bottleneckGroup.add(this.beaconDomeMesh);

    const haloGeo = this.trackGeo(new THREE.SphereGeometry(0.32, 12, 10));
    this.beaconHaloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff3b30,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    this.beaconHaloMesh = new THREE.Mesh(haloGeo, this.beaconHaloMat);
    this.beaconHaloMesh.position.set(0, 1.9, 2.6);
    this.bottleneckGroup.add(this.beaconHaloMesh);

    const warnRingGeo = this.trackGeo(new THREE.RingGeometry(0.55, 0.72, 32));
    warnRingGeo.rotateX(-Math.PI / 2);
    this.beaconRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff3b30,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.beaconRingMesh = new THREE.Mesh(warnRingGeo, this.beaconRingMat);
    this.beaconRingMesh.position.set(0, 0.04, 2.6);
    this.bottleneckGroup.add(this.beaconRingMesh);

    // 3. 上下に揺れる3D吹き出しスプライト（17×17中央工業広場を囲む見やすい配置）
    this.addSpeechBubble('🏭 手作業と石炭じゃ限界だ！', '#ff7043', -2.8, 3.85, 0.8, 0.0, 4.5, 1.02);
    this.addSpeechBubble('💦 過労パンク寸前！', '#ff3b30', 0.45, 3.05, 2.6, 1.8, 3.6, 0.96);
  }

  private updateMeijiSmog(dt: number, elapsedSec: number): void {
    // 32個の黒煙スモッグ球を更新
    if (this.meijiSmogMesh) {
      for (let i = 0; i < this.meijiSmogPool.length; i++) {
        const p = this.meijiSmogPool[i];
        if (!p) continue;
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.age -= p.maxAge;
        }
        const t = p.age / p.maxAge;
        const px = p.originX + p.vx * p.age + Math.sin(elapsedSec * 1.4 + i) * 0.22;
        const py = p.originY + p.vy * p.age;
        const pz = p.originZ + p.vz * p.age + Math.cos(elapsedSec * 1.2 + i) * 0.22;
        const fadeOut = t > 0.78 ? (1 - t) / 0.22 : 1;
        const fadeIn = t < 0.14 ? t / 0.14 : 1;
        const sc = p.baseScale * (0.65 + t * 1.45) * fadeOut * fadeIn;

        this.scratchObj.position.set(px, py, pz);
        this.scratchObj.rotation.set(elapsedSec * 0.7 + i, elapsedSec * 0.5, i);
        this.scratchObj.scale.setScalar(Math.max(0.01, sc));
        this.scratchObj.updateMatrix();
        this.meijiSmogMesh.setMatrixAt(i, this.scratchObj.matrix);
      }
      this.meijiSmogMesh.instanceMatrix.needsUpdate = true;
    }

    // 脈動する赤色警告ビーコン
    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 8.5);
    if (this.beaconDomeMesh) {
      const s = 0.95 + pulse * 0.24;
      this.beaconDomeMesh.scale.setScalar(s);
    }
    if (this.beaconHaloMesh && this.beaconHaloMat) {
      const hs = 0.9 + pulse * 0.95;
      this.beaconHaloMesh.scale.setScalar(hs);
      this.beaconHaloMat.opacity = 0.18 + pulse * 0.42;
    }
    if (this.beaconRingMesh && this.beaconRingMat) {
      const ringCycle = (elapsedSec * 1.4) % 1;
      const rs = 0.8 + ringCycle * 1.6;
      this.beaconRingMesh.scale.set(rs, 1, rs);
      this.beaconRingMat.opacity = (1 - ringCycle) * 0.75;
    }
  }

  // =========================================================================
  // 共通ヘルパー（3D吹き出しスプライト生成 & リソース追跡）
  // =========================================================================
  private addSpeechBubble(
    text: string,
    borderColor: string,
    x: number,
    y: number,
    z: number,
    phase: number,
    worldW: number,
    worldH: number
  ): void {
    this.addSpeechBubbleTo(this.bottleneckGroup, text, borderColor, x, y, z, phase, worldW, worldH);
  }

  private addSpeechBubbleTo(
    parent: THREE.Object3D,
    text: string,
    borderColor: string,
    x: number,
    y: number,
    z: number,
    phase: number,
    worldW: number,
    worldH: number
  ): void {
    const canvas = document.createElement('canvas');
    canvas.width = 560;
    canvas.height = 148;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // 吹き出し本体（丸角矩形＋下向き尻尾を継ぎ目なく描画）
      ctx.fillStyle = 'rgba(255, 252, 242, 0.96)';
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 11;
      ctx.lineJoin = 'round';

      ctx.beginPath();
      ctx.roundRect(14, 10, w - 28, h - 38, 28);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(w / 2 - 18, h - 30);
      ctx.lineTo(w / 2, h - 6);
      ctx.lineTo(w / 2 + 18, h - 30);
      ctx.closePath();
      ctx.stroke();

      ctx.beginPath();
      ctx.roundRect(14, 10, w - 28, h - 38, 28);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(w / 2 - 18, h - 31);
      ctx.lineTo(w / 2, h - 6);
      ctx.lineTo(w / 2 + 18, h - 31);
      ctx.closePath();
      ctx.fill();

      // テキストサイズを幅に合わせて自動調整
      let fontSize = 34;
      ctx.font = `900 ${fontSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      const measured = ctx.measureText(text).width;
      if (measured > w - 68) {
        fontSize = Math.max(20, Math.floor((fontSize * (w - 68)) / measured));
        ctx.font = `900 ${fontSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      }

      ctx.fillStyle = '#1f232b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, (h - 20) / 2);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(texture);

    const spriteMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      })
    );
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(worldW, worldH, 1);
    sprite.position.set(x, y, z);
    sprite.renderOrder = 20;
    parent.add(sprite);

    this.bobbingBubbles.push({ sprite, baseY: y, phase });
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.ownedMaterials.push(mat);
    return mat;
  }

  private trackInstanced(mesh: THREE.InstancedMesh): THREE.InstancedMesh {
    this.instancedMeshes.push(mesh);
    return mesh;
  }
}
