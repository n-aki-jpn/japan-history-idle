import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { JOMON_STARTER_TILES, TILE_SIZE } from '../data/eras';
import type { EraConfig, PlotConfig, StarterTileKind } from '../types/game';

export interface CropInstance {
  worldX: number;
  worldZ: number;
  growth: number; // 0..1（1で収穫可能）
  regrowSpeed: number;
  currencyValue: number;
  stalkGroup: THREE.Group;
  phaseOffset: number;
}

export interface ExpansionPadRuntime {
  config: PlotConfig;
  worldX: number;
  worldZ: number;
  remainingCost: number;
  unlocked: boolean;
  visible: boolean;
  padGroup: THREE.Group;
  dashRingGroup: THREE.Group;
  progressFillMesh: THREE.Mesh;
  badgeCanvas: HTMLCanvasElement;
  badgeTexture: THREE.CanvasTexture;
  badgeSprite: THREE.Sprite;
  unlockedTileGroup: THREE.Group | null;
  bounceProgress: number; // 0..1（ボコンッ！とせり上がる演出）
  splashRingMesh: THREE.Mesh | null;
}

interface AmbientParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

/**
 * 縄文・弥生時代の浮島ワールド管理
 * - 初期 3×3 浮島（水田・高床倉庫・米俵置き場・桜・滝・焚き火）
 * - 外周水面上の「白く光る点線拡張パッド＋鍵＆必要コスト吹き出し」
 * - 残額0で地面タイルと施設が「ボコンッ！」とせり上がるバウンス演出
 * - 時代刷新時に 100% 完全破棄できる dispose() 機構
 */
export class IslandWorld {
  public readonly rootGroup = new THREE.Group();

  private readonly era: EraConfig;
  private readonly palette: ToonMaterialPalette;

  // 歩行可能グリッド座標（"x,y" 形式）
  private readonly unlockedGridKeys = new Set<string>();
  public readonly crops: CropInstance[] = [];
  public readonly pads: ExpansionPadRuntime[] = [];

  // 納品ゾーン・高床倉庫の位置とバウンス
  public readonly deliveryZonePos = new THREE.Vector3(TILE_SIZE * 0.82, 0.05, 0.22);
  public readonly granaryTargetPos = new THREE.Vector3(TILE_SIZE * 1.12, 0.85, -0.22);
  private granaryBuildingGroup: THREE.Group | null = null;
  private granaryBounceTimer = 0;
  private deliveryRingMesh: THREE.Mesh | null = null;

  // 桜の花びら＆滝しぶき＆解放祝福パーティクル（InstancedMesh）
  private readonly sakuraPetalsMesh: THREE.InstancedMesh;
  private readonly waterfallDropsMesh: THREE.InstancedMesh;
  private readonly burstParticlesMesh: THREE.InstancedMesh;
  private readonly burstPool: AmbientParticle[] = [];

  private readonly waterWaveRings: THREE.Mesh[] = [];
  private campfireFlameMesh: THREE.Mesh | null = null;

  private readonly dummy = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  constructor(era: EraConfig, palette: ToonMaterialPalette) {
    this.era = era;
    this.palette = palette;

    this.buildOceanEnvironment();
    this.buildStarterIsland();
    this.buildExpansionPads();

    // 1. 桜の花びら InstancedMesh (24枚)
    const petalGeo = new THREE.PlaneGeometry(0.13, 0.09);
    this.ownedGeometries.push(petalGeo);
    const petalMat = palette.basic('sakura_petal', {
      color: 0xffb7d5,
      side: THREE.DoubleSide,
    });
    this.sakuraPetalsMesh = new THREE.InstancedMesh(petalGeo, petalMat, 24);
    this.sakuraPetalsMesh.frustumCulled = false;
    this.rootGroup.add(this.sakuraPetalsMesh);

    // 2. 滝の水しぶき InstancedMesh (22粒)
    const dropGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    this.ownedGeometries.push(dropGeo);
    const dropMat = palette.basic('waterfall_foam', {
      color: 0xe8fbff,
      transparent: true,
      opacity: 0.88,
    });
    this.waterfallDropsMesh = new THREE.InstancedMesh(dropGeo, dropMat, 22);
    this.waterfallDropsMesh.frustumCulled = false;
    this.rootGroup.add(this.waterfallDropsMesh);

    // 3. 領地解放時の祝福パーティクル InstancedMesh (36粒)
    const burstGeo = new THREE.OctahedronGeometry(0.13, 0);
    this.ownedGeometries.push(burstGeo);
    const burstMat = palette.basic('unlock_burst', { color: 0xffe066 });
    this.burstParticlesMesh = new THREE.InstancedMesh(burstGeo, burstMat, 36);
    this.burstParticlesMesh.frustumCulled = false;
    for (let i = 0; i < 36; i++) {
      this.burstPool.push({
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.7,
      });
      this.burstParticlesMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.burstParticlesMesh.instanceMatrix.needsUpdate = true;
    this.rootGroup.add(this.burstParticlesMesh);

    this.refreshPadVisibility();
  }

  /** 海面と波紋リングの構築 */
  private buildOceanEnvironment(): void {
    const seaGeo = new THREE.PlaneGeometry(90, 90);
    seaGeo.rotateX(-Math.PI / 2);
    this.ownedGeometries.push(seaGeo);
    const seaMat = this.palette.toon('ocean_surface', 0x29a9d6, 0x0b4f6c, 0.18);
    const seaMesh = new THREE.Mesh(seaGeo, seaMat);
    seaMesh.position.y = -0.44;
    seaMesh.receiveShadow = true;
    this.rootGroup.add(seaMesh);

    // 浮島周囲の白いさざ波リング
    const foamMat = this.palette.basic('ocean_foam_ring', {
      color: 0xbef3ff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    for (let i = 0; i < 2; i++) {
      const ringGeo = new THREE.RingGeometry(4.3 + i * 1.1, 4.46 + i * 1.1, 40);
      ringGeo.rotateX(-Math.PI / 2);
      this.ownedGeometries.push(ringGeo);
      const ring = new THREE.Mesh(ringGeo, foamMat);
      ring.position.y = -0.42;
      this.waterWaveRings.push(ring);
      this.rootGroup.add(ring);
    }
  }

  /** 初期 3×3 浮島の生成 */
  private buildStarterIsland(): void {
    for (const tile of JOMON_STARTER_TILES) {
      this.unlockedGridKeys.add(`${tile.gridX},${tile.gridY}`);
      const wx = tile.gridX * TILE_SIZE;
      const wz = tile.gridY * TILE_SIZE;

      const tileGroup = this.createIslandBaseBlock(tile.kind === 'starter_paddy' ? 'paddy' : 'grass');
      tileGroup.position.set(wx, 0, wz);
      this.populateStarterTileProps(tileGroup, tile.kind, wx, wz);
      this.rootGroup.add(tileGroup);
    }
  }

  /** 浮島1マス分の立体崖＋芝生ブロックを作成 */
  private createIslandBaseBlock(surfaceStyle: 'grass' | 'paddy' | 'stone'): THREE.Group {
    const g = new THREE.Group();

    // 下層の岩盤・赤土の崖
    const lowerCliffGeo = new THREE.BoxGeometry(TILE_SIZE * 0.94, 0.55, TILE_SIZE * 0.94);
    const midSoilGeo = new THREE.BoxGeometry(TILE_SIZE * 0.98, 0.42, TILE_SIZE * 0.98);
    const topGeo = new THREE.BoxGeometry(TILE_SIZE * 1.002, 0.14, TILE_SIZE * 1.002);
    this.ownedGeometries.push(lowerCliffGeo, midSoilGeo, topGeo);

    const rockMat = this.palette.toon('cliff_rock', 0x6f655c);
    const soilMat = this.palette.toon('cliff_soil', 0x9c6b43);
    const topColor =
      surfaceStyle === 'paddy'
        ? 0x76b947
        : surfaceStyle === 'stone'
          ? 0xc8bfa8
          : 0x6ab04c;
    const topMat = this.palette.toon(`tile_top_${surfaceStyle}`, topColor);

    const lowerMesh = new THREE.Mesh(lowerCliffGeo, rockMat);
    lowerMesh.position.y = -0.66;
    const midMesh = new THREE.Mesh(midSoilGeo, soilMat);
    midMesh.position.y = -0.24;
    midMesh.castShadow = true;
    midMesh.receiveShadow = true;

    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.position.y = -0.05;
    topMesh.receiveShadow = true;

    g.add(lowerMesh, midMesh, topMesh);
    return g;
  }

  /** 初期3×3の各マスに縄文・弥生らしい造形物を配置 */
  private populateStarterTileProps(
    tileGroup: THREE.Group,
    kind: StarterTileKind,
    worldX: number,
    worldZ: number
  ): void {
    const dirtMat = this.palette.toon('dirt_road', 0xc9a36b);

    if (kind === 'plaza') {
      // 中央十字の土の道と小さな道標石
      const roadH = new THREE.BoxGeometry(TILE_SIZE, 0.03, 0.88);
      const roadV = new THREE.BoxGeometry(0.88, 0.03, TILE_SIZE);
      this.ownedGeometries.push(roadH, roadV);
      const meshH = new THREE.Mesh(roadH, dirtMat);
      meshH.position.y = 0.02;
      meshH.receiveShadow = true;
      const meshV = new THREE.Mesh(roadV, dirtMat);
      meshV.position.y = 0.021;
      meshV.receiveShadow = true;
      tileGroup.add(meshH, meshV);
    } else if (kind === 'starter_paddy') {
      this.buildPaddyField(tileGroup, worldX, worldZ, 6, 1, 2.3);
    } else if (kind === 'granary') {
      // 広場からの小道
      const pathGeo = new THREE.BoxGeometry(1.2, 0.03, 0.9);
      this.ownedGeometries.push(pathGeo);
      const pathMesh = new THREE.Mesh(pathGeo, dirtMat);
      pathMesh.position.set(-0.7, 0.02, 0.15);
      tileGroup.add(pathMesh);

      // 高床倉庫本体
      const granary = this.createRaisedGranaryMesh(1.0);
      granary.position.set(0.32, 0, -0.24);
      this.granaryBuildingGroup = granary;
      tileGroup.add(granary);

      // 光る納品ゾーンリング
      const ringGeo = new THREE.RingGeometry(0.46, 0.62, 28);
      ringGeo.rotateX(-Math.PI / 2);
      this.ownedGeometries.push(ringGeo);
      const ringMat = this.palette.basic('delivery_ring', {
        color: 0xfff07c,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(
        this.deliveryZonePos.x - worldX,
        0.035,
        this.deliveryZonePos.z - worldZ
      );
      this.deliveryRingMesh = ring;
      tileGroup.add(ring);

      // 「納品」ミニ看板スプライト
      const sign = this.createSimpleLabelSprite('📦 納品所', '#ffe066');
      sign.scale.set(1.35, 0.46, 1);
      sign.position.set(
        this.deliveryZonePos.x - worldX,
        0.58,
        this.deliveryZonePos.z - worldZ
      );
      tileGroup.add(sign);
    } else if (kind === 'currency_pad') {
      // 米俵ストック用の藁むしろ＆木杭
      const matGeo = new THREE.BoxGeometry(1.85, 0.05, 1.55);
      this.ownedGeometries.push(matGeo);
      const strawMat = this.palette.toon('straw_mat', 0xd9b468);
      const strawMesh = new THREE.Mesh(matGeo, strawMat);
      strawMesh.position.y = 0.025;
      strawMesh.receiveShadow = true;
      tileGroup.add(strawMesh);

      const postGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.34, 8);
      this.ownedGeometries.push(postGeo);
      const woodMat = this.palette.toon('wood_post', 0x7b4f2c);
      const corners: [number, number][] = [
        [-0.88, -0.72],
        [0.88, -0.72],
        [-0.88, 0.72],
        [0.88, 0.72],
      ];
      for (const [cx, cz] of corners) {
        const p = new THREE.Mesh(postGeo, woodMat);
        p.position.set(cx, 0.17, cz);
        p.castShadow = true;
        tileGroup.add(p);
      }
    } else if (kind === 'sakura') {
      // 桜の聖木（幹＋ピンクの花冠クラスター）
      const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 1.05, 9);
      this.ownedGeometries.push(trunkGeo);
      const trunkMat = this.palette.toon('sakura_trunk', 0x6b4433);
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.set(0, 0.5, -0.1);
      trunk.rotation.z = 0.08;
      trunk.castShadow = true;
      tileGroup.add(trunk);

      const blossomMat = this.palette.toon('sakura_blossom', 0xff9ec4, 0x5c1632, 0.12);
      const puffs: [number, number, number, number][] = [
        [0, 1.32, -0.1, 0.62],
        [-0.45, 1.14, 0.08, 0.46],
        [0.46, 1.18, -0.05, 0.48],
        [0.08, 1.12, 0.34, 0.42],
      ];
      for (const [px, py, pz, r] of puffs) {
        const bGeo = new THREE.DodecahedronGeometry(r, 1);
        this.ownedGeometries.push(bGeo);
        const puff = new THREE.Mesh(bGeo, blossomMat);
        puff.position.set(px, py, pz);
        puff.castShadow = true;
        tileGroup.add(puff);
      }
    } else if (kind === 'waterfall') {
      // 清流と南端の滝（+Z 崖面から海へ落下）
      const streamGeo = new THREE.BoxGeometry(0.76, 0.04, TILE_SIZE * 0.72);
      const fallGeo = new THREE.BoxGeometry(0.74, 0.66, 0.1);
      this.ownedGeometries.push(streamGeo, fallGeo);
      const waterMat = this.palette.basic('stream_water', {
        color: 0x6fe3ff,
        transparent: true,
        opacity: 0.9,
      });
      const stream = new THREE.Mesh(streamGeo, waterMat);
      stream.position.set(0, 0.025, 0.32);
      const fall = new THREE.Mesh(fallGeo, waterMat);
      fall.position.set(0, -0.26, TILE_SIZE * 0.5);
      tileGroup.add(stream, fall);

      // 滝脇の苔岩
      const rockGeo = new THREE.DodecahedronGeometry(0.28, 0);
      this.ownedGeometries.push(rockGeo);
      const rockMat = this.palette.toon('moss_rock', 0x798478);
      const r1 = new THREE.Mesh(rockGeo, rockMat);
      r1.position.set(-0.55, 0.16, 0.68);
      const r2 = new THREE.Mesh(rockGeo, rockMat);
      r2.position.set(0.55, 0.14, 0.72);
      tileGroup.add(r1, r2);
    } else if (kind === 'campfire') {
      // 縄文土器と焚き火
      const ringRockGeo = new THREE.DodecahedronGeometry(0.12, 0);
      this.ownedGeometries.push(ringRockGeo);
      const stoneMat = this.palette.toon('fire_stone', 0x7c7872);
      for (let i = 0; i < 7; i++) {
        const ang = (i / 7) * Math.PI * 2;
        const st = new THREE.Mesh(ringRockGeo, stoneMat);
        st.position.set(Math.cos(ang) * 0.34, 0.08, Math.sin(ang) * 0.34);
        tileGroup.add(st);
      }

      const flameGeo = new THREE.ConeGeometry(0.22, 0.52, 7);
      this.ownedGeometries.push(flameGeo);
      const flameMat = this.palette.basic('campfire_flame', { color: 0xff7b29 });
      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(0, 0.28, 0);
      this.campfireFlameMesh = flame;
      tileGroup.add(flame);

      // 縄文土器風の赤褐色ポット
      const potGeo = new THREE.CylinderGeometry(0.2, 0.11, 0.38, 10);
      this.ownedGeometries.push(potGeo);
      const potMat = this.palette.toon('jomon_pot', 0xb65d3a);
      const pot = new THREE.Mesh(potGeo, potMat);
      pot.position.set(-0.62, 0.19, -0.45);
      pot.castShadow = true;
      tileGroup.add(pot);
    } else if (kind === 'grove') {
      // 丸い低木と赤い木の実
      const bushGeo = new THREE.DodecahedronGeometry(0.38, 1);
      const berryGeo = new THREE.SphereGeometry(0.065, 8, 8);
      this.ownedGeometries.push(bushGeo, berryGeo);
      const bushMat = this.palette.toon('grove_bush', 0x439946);
      const berryMat = this.palette.toon('grove_berry', 0xe84855);

      const positions: [number, number][] = [
        [-0.45, -0.4],
        [0.45, -0.35],
      ];
      for (const [bx, bz] of positions) {
        const bush = new THREE.Mesh(bushGeo, bushMat);
        bush.position.set(bx, 0.28, bz);
        bush.castShadow = true;
        tileGroup.add(bush);

        const berry = new THREE.Mesh(berryGeo, berryMat);
        berry.position.set(bx + 0.18, 0.45, bz + 0.22);
        tileGroup.add(berry);
      }
    }
  }

  /** 水田と黄金に実る稲穂スポットを生成して登録 */
  private buildPaddyField(
    parentGroup: THREE.Group,
    tileWorldX: number,
    tileWorldZ: number,
    cropCount: number,
    cropValue: number,
    regrowSeconds: number
  ): void {
    // 水田の水面
    const waterGeo = new THREE.BoxGeometry(TILE_SIZE * 0.84, 0.03, TILE_SIZE * 0.84);
    this.ownedGeometries.push(waterGeo);
    const paddyWaterMat = this.palette.basic('paddy_water', {
      color: 0x62c8e8,
      transparent: true,
      opacity: 0.72,
    });
    const waterMesh = new THREE.Mesh(waterGeo, paddyWaterMat);
    waterMesh.position.y = 0.02;
    parentGroup.add(waterMesh);

    const stalkGeo = new THREE.ConeGeometry(0.11, 0.56, 6);
    const earGeo = new THREE.SphereGeometry(0.1, 7, 7);
    this.ownedGeometries.push(stalkGeo, earGeo);
    const stalkMat = this.palette.toon('rice_stalk_gold', 0xeec643, 0x4d3800, 0.1);
    const leafMat = this.palette.toon('rice_leaf_green', 0x68b836);

    const cols = cropCount >= 6 ? 3 : 2;
    const rows = Math.ceil(cropCount / cols);

    for (let i = 0; i < cropCount; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const localX = (c - (cols - 1) * 0.5) * 0.68;
      const localZ = (r - (rows - 1) * 0.5) * 0.74;

      const clump = new THREE.Group();
      clump.position.set(localX, 0.03, localZ);

      const leafBase = new THREE.Mesh(stalkGeo, leafMat);
      leafBase.position.y = 0.22;
      leafBase.scale.set(1.1, 0.75, 1.1);
      clump.add(leafBase);

      // 3本の黄金の稲穂
      for (let s = -1; s <= 1; s++) {
        const stalk = new THREE.Mesh(stalkGeo, stalkMat);
        stalk.position.set(s * 0.08, 0.28, (s % 2) * 0.05);
        stalk.rotation.z = s * 0.18;
        stalk.castShadow = true;

        const ear = new THREE.Mesh(earGeo, stalkMat);
        ear.position.set(s * 0.13, 0.52, 0.04);
        ear.scale.set(1.2, 0.85, 0.85);
        clump.add(stalk, ear);
      }

      parentGroup.add(clump);

      this.crops.push({
        worldX: tileWorldX + localX,
        worldZ: tileWorldZ + localZ,
        growth: 1.0,
        regrowSpeed: 1 / Math.max(0.5, regrowSeconds),
        currencyValue: cropValue,
        stalkGroup: clump,
        phaseOffset: (tileWorldX * 1.7 + tileWorldZ * 2.3 + i) * 0.8,
      });
    }
  }

  /** 高床倉庫の3Dローポリモデル（柱・ねずみ返し・高床・茅葺き屋根・梯子） */
  private createRaisedGranaryMesh(scale = 1.0): THREE.Group {
    const g = new THREE.Group();
    const woodMat = this.palette.toon('granary_wood', 0x8d5b34);
    const thatchMat = this.palette.toon('granary_thatch', 0xd6ae63);
    const darkWoodMat = this.palette.toon('granary_dark_wood', 0x5c381c);

    // 4本の高床柱＋ねずみ返し円盤
    const pillarGeo = new THREE.CylinderGeometry(0.075, 0.085, 0.62, 8);
    const guardGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.04, 10);
    this.ownedGeometries.push(pillarGeo, guardGeo);

    const offsets: [number, number][] = [
      [-0.48, -0.36],
      [0.48, -0.36],
      [-0.48, 0.36],
      [0.48, 0.36],
    ];
    for (const [px, pz] of offsets) {
      const pil = new THREE.Mesh(pillarGeo, darkWoodMat);
      pil.position.set(px, 0.31, pz);
      pil.castShadow = true;
      const guard = new THREE.Mesh(guardGeo, woodMat);
      guard.position.set(px, 0.54, pz);
      g.add(pil, guard);
    }

    // 倉の床と壁
    const bodyGeo = new THREE.BoxGeometry(1.22, 0.56, 0.96);
    this.ownedGeometries.push(bodyGeo);
    const body = new THREE.Mesh(bodyGeo, woodMat);
    body.position.y = 0.86;
    body.castShadow = true;
    g.add(body);

    // 大きな茅葺き切妻風屋根（四角錐プリズム）
    const roofGeo = new THREE.ConeGeometry(1.08, 0.78, 4);
    roofGeo.rotateY(Math.PI * 0.25);
    this.ownedGeometries.push(roofGeo);
    const roof = new THREE.Mesh(roofGeo, thatchMat);
    roof.position.y = 1.48;
    roof.scale.set(1.18, 1.0, 0.95);
    roof.castShadow = true;
    g.add(roof);

    // 棟飾り（鰹木風丸太）
    const ridgeGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.15, 8);
    ridgeGeo.rotateZ(Math.PI * 0.5);
    this.ownedGeometries.push(ridgeGeo);
    const ridge = new THREE.Mesh(ridgeGeo, darkWoodMat);
    ridge.position.y = 1.82;
    g.add(ridge);

    // 登り梯子
    const ladderGeo = new THREE.BoxGeometry(0.24, 0.72, 0.05);
    this.ownedGeometries.push(ladderGeo);
    const ladder = new THREE.Mesh(ladderGeo, thatchMat);
    ladder.position.set(-0.2, 0.34, 0.56);
    ladder.rotation.x = -0.38;
    g.add(ladder);

    g.scale.setScalar(scale);
    return g;
  }

  /** 外周水面上の「白く光る点線拡張パッド＋鍵＆必要コスト吹き出し」を構築 */
  private buildExpansionPads(): void {
    const dashGeo = new THREE.BoxGeometry(0.36, 0.06, 0.09);
    const fillGeo = new THREE.PlaneGeometry(TILE_SIZE * 0.82, TILE_SIZE * 0.82);
    fillGeo.rotateX(-Math.PI / 2);
    this.ownedGeometries.push(dashGeo, fillGeo);

    const whiteDashMat = this.palette.basic('pad_white_dash', {
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
    });

    for (const plot of this.era.plots) {
      const wx = plot.gridX * TILE_SIZE;
      const wz = plot.gridY * TILE_SIZE;

      const padGroup = new THREE.Group();
      padGroup.position.set(wx, -0.36, wz);

      // 半透明のベース水面パネル
      const baseMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      this.ownedMaterials.push(baseMat);
      const basePlane = new THREE.Mesh(fillGeo, baseMat);
      basePlane.position.y = 0.01;
      padGroup.add(basePlane);

      // 資金投入率に応じて黄金に満ちていくプログレス面
      const progMat = new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      });
      this.ownedMaterials.push(progMat);
      const progressFillMesh = new THREE.Mesh(fillGeo, progMat);
      progressFillMesh.position.y = 0.02;
      progressFillMesh.scale.set(0.001, 1, 0.001);
      padGroup.add(progressFillMesh);

      // 白く光る点線の四角枠（各辺4本×4辺＝16セグメント）
      const dashRingGroup = new THREE.Group();
      const half = TILE_SIZE * 0.43;
      for (let i = 0; i < 4; i++) {
        const offset = -half + (i + 0.5) * ((half * 2) / 4);

        const topDash = new THREE.Mesh(dashGeo, whiteDashMat);
        topDash.position.set(offset, 0.04, -half);

        const botDash = new THREE.Mesh(dashGeo, whiteDashMat);
        botDash.position.set(offset, 0.04, half);

        const leftDash = new THREE.Mesh(dashGeo, whiteDashMat);
        leftDash.rotation.y = Math.PI / 2;
        leftDash.position.set(-half, 0.04, offset);

        const rightDash = new THREE.Mesh(dashGeo, whiteDashMat);
        rightDash.rotation.y = Math.PI / 2;
        rightDash.position.set(half, 0.04, offset);

        dashRingGroup.add(topDash, botDash, leftDash, rightDash);
      }
      padGroup.add(dashRingGroup);

      // 鍵＆施設名＆残りコスト吹き出しスプライト
      const badgeCanvas = document.createElement('canvas');
      badgeCanvas.width = 320;
      badgeCanvas.height = 136;
      const badgeTexture = new THREE.CanvasTexture(badgeCanvas);
      badgeTexture.colorSpace = THREE.SRGBColorSpace;
      this.ownedTextures.push(badgeTexture);

      const spriteMat = new THREE.SpriteMaterial({
        map: badgeTexture,
        transparent: true,
        depthTest: false,
      });
      this.ownedMaterials.push(spriteMat);

      const badgeSprite = new THREE.Sprite(spriteMat);
      badgeSprite.scale.set(2.15, 0.92, 1);
      badgeSprite.position.set(0, 0.85, 0);
      badgeSprite.renderOrder = 12;
      padGroup.add(badgeSprite);

      const runtime: ExpansionPadRuntime = {
        config: plot,
        worldX: wx,
        worldZ: wz,
        remainingCost: plot.unlockCost,
        unlocked: false,
        visible: false,
        padGroup,
        dashRingGroup,
        progressFillMesh,
        badgeCanvas,
        badgeTexture,
        badgeSprite,
        unlockedTileGroup: null,
        bounceProgress: 0,
        splashRingMesh: null,
      };

      this.redrawPadBadge(runtime);
      padGroup.visible = false;
      this.rootGroup.add(padGroup);
      this.pads.push(runtime);
    }
  }

  /** 前提条件を満たした未解放パッドを水面上に出現させる */
  public refreshPadVisibility(): void {
    const unlockedIds = new Set(
      this.pads.filter((p) => p.unlocked).map((p) => p.config.id)
    );

    for (const pad of this.pads) {
      if (pad.unlocked) {
        pad.visible = false;
        pad.padGroup.visible = false;
        continue;
      }
      const ready = pad.config.prerequisitePlotIds.every((reqId) => unlockedIds.has(reqId));
      pad.visible = ready;
      pad.padGroup.visible = ready;
    }
  }

  /** パッドの残りコストを1以上減算し、0になったら領地をバウンス解放する */
  public investIntoPad(pad: ExpansionPadRuntime, amount: number): boolean {
    if (pad.unlocked || pad.remainingCost <= 0) return false;

    pad.remainingCost = Math.max(0, pad.remainingCost - amount);
    const ratio = 1 - pad.remainingCost / Math.max(1, pad.config.unlockCost);
    const s = Math.max(0.05, ratio);
    pad.progressFillMesh.scale.set(s, 1, s);
    this.redrawPadBadge(pad);

    if (pad.remainingCost === 0) {
      this.unlockPlotWithBounce(pad);
      return true;
    }
    return false;
  }

  /** 残額0到達：新タイルと施設が海から「ボコンッ！」とせり上がる演出を開始 */
  private unlockPlotWithBounce(pad: ExpansionPadRuntime): void {
    pad.unlocked = true;
    pad.visible = false;
    pad.padGroup.visible = false;

    this.unlockedGridKeys.add(`${pad.config.gridX},${pad.config.gridY}`);

    const surface = pad.config.type === 'generator' ? 'paddy' : 'grass';
    const tileGroup = this.createIslandBaseBlock(surface);
    tileGroup.position.set(pad.worldX, -1.65, pad.worldZ);
    tileGroup.scale.setScalar(0.01);

    this.populateUnlockedPlotFacility(tileGroup, pad.config, pad.worldX, pad.worldZ);

    // 施設名ミニ看板
    const label = this.createSimpleLabelSprite(`✨ ${pad.config.name}`, '#a8ff78');
    label.scale.set(1.85, 0.5, 1);
    label.position.set(0, 1.95, 0);
    tileGroup.add(label);

    this.rootGroup.add(tileGroup);
    pad.unlockedTileGroup = tileGroup;
    pad.bounceProgress = 0.001;

    // 水面の白い波紋スプラッシュリング
    const splashGeo = new THREE.RingGeometry(0.6, 0.92, 28);
    splashGeo.rotateX(-Math.PI / 2);
    this.ownedGeometries.push(splashGeo);
    const splashMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.ownedMaterials.push(splashMat);
    const splashMesh = new THREE.Mesh(splashGeo, splashMat);
    splashMesh.position.set(pad.worldX, -0.39, pad.worldZ);
    this.rootGroup.add(splashMesh);
    pad.splashRingMesh = splashMesh;

    this.spawnUnlockBurst(pad.worldX, 0.5, pad.worldZ);
    this.refreshPadVisibility();
  }

  /** 解放されたプロット種別ごとの3D施設モデルと収穫スポットを配置 */
  private populateUnlockedPlotFacility(
    tileGroup: THREE.Group,
    config: PlotConfig,
    wx: number,
    wz: number
  ): void {
    if (config.cropCount && config.cropCount > 0) {
      this.buildPaddyField(
        tileGroup,
        wx,
        wz,
        config.cropCount,
        config.cropValue ?? 2,
        config.regrowSeconds ?? 2.0
      );
    }

    if (config.type === 'landmark') {
      const bigGranary = this.createRaisedGranaryMesh(1.18);
      bigGranary.position.set(0, 0, 0);
      tileGroup.add(bigGranary);
    } else if (config.type === 'worker_hut') {
      // 竪穴住居（地面に葺き下ろした円錐茅葺き屋根）
      const roofGeo = new THREE.ConeGeometry(0.88, 0.95, 8);
      this.ownedGeometries.push(roofGeo);
      const thatchMat = this.palette.toon('pit_dwelling_roof', 0xcda35b);
      const hut = new THREE.Mesh(roofGeo, thatchMat);
      hut.position.set(0, 0.46, -0.45);
      hut.castShadow = true;
      tileGroup.add(hut);
    } else if (config.type === 'automation_machine') {
      // 木製水路樋（とい）
      const canalGeo = new THREE.BoxGeometry(TILE_SIZE * 0.9, 0.18, 0.34);
      this.ownedGeometries.push(canalGeo);
      const woodMat = this.palette.toon('canal_wood', 0x8a5a36);
      const canal = new THREE.Mesh(canalGeo, woodMat);
      canal.position.set(0, 0.14, -0.78);
      tileGroup.add(canal);
    } else if (config.type === 'transport') {
      // 木の桟橋と丸木舟
      const boatGeo = new THREE.CapsuleGeometry(0.22, 0.95, 4, 10);
      boatGeo.rotateZ(Math.PI / 2);
      this.ownedGeometries.push(boatGeo);
      const boatMat = this.palette.toon('dugout_canoe', 0x7c4e29);
      const boat = new THREE.Mesh(boatGeo, boatMat);
      boat.position.set(0.35, -0.26, 0.95);
      boat.castShadow = true;
      tileGroup.add(boat);
    } else if (config.type === 'manager') {
      // 卑弥呼の木の鳥居・祈祷祭壇
      const pilGeo = new THREE.CylinderGeometry(0.08, 0.09, 1.35, 8);
      const beamGeo = new THREE.BoxGeometry(1.38, 0.12, 0.14);
      this.ownedGeometries.push(pilGeo, beamGeo);
      const vermilionMat = this.palette.toon('himiko_altar', 0xd6453d);
      const pL = new THREE.Mesh(pilGeo, vermilionMat);
      pL.position.set(-0.46, 0.66, -0.55);
      const pR = new THREE.Mesh(pilGeo, vermilionMat);
      pR.position.set(0.46, 0.66, -0.55);
      const beam = new THREE.Mesh(beamGeo, vermilionMat);
      beam.position.set(0, 1.28, -0.55);
      tileGroup.add(pL, pR, beam);
    }
  }

  private spawnUnlockBurst(wx: number, wy: number, wz: number): void {
    for (let i = 0; i < this.burstPool.length; i++) {
      const p = this.burstPool[i];
      if (!p) continue;
      const angle = (i / this.burstPool.length) * Math.PI * 2 + Math.random() * 0.3;
      const speed = 1.8 + Math.random() * 2.6;
      p.x = wx;
      p.y = wy;
      p.z = wz;
      p.vx = Math.cos(angle) * speed;
      p.vy = 3.2 + Math.random() * 2.5;
      p.vz = Math.sin(angle) * speed;
      p.maxLife = 0.55 + Math.random() * 0.3;
      p.life = p.maxLife;
    }
  }

  private redrawPadBadge(pad: ExpansionPadRuntime): void {
    const ctx = pad.badgeCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 320, 136);

    // 吹き出し背景
    ctx.fillStyle = 'rgba(16, 28, 38, 0.9)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(10, 8, 300, 114, 24);
    ctx.fill();
    ctx.stroke();

    // 施設名
    ctx.fillStyle = '#d8f3ff';
    ctx.font = '800 24px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`🔒 ${pad.config.name}`, 160, 42);

    // 必要コスト
    ctx.fillStyle = '#ffd15c';
    ctx.font = '900 34px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
    ctx.fillText(`🌾 ${pad.remainingCost} 俵`, 160, 88);

    pad.badgeTexture.needsUpdate = true;
  }

  private createSimpleLabelSprite(text: string, borderColor: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 280;
    canvas.height = 76;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = 'rgba(20, 30, 36, 0.84)';
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(8, 8, 264, 60, 28);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 28px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 140, 39);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.ownedTextures.push(tex);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
    });
    this.ownedMaterials.push(mat);
    const sp = new THREE.Sprite(mat);
    sp.renderOrder = 11;
    return sp;
  }

  /** 高床倉庫の納品バウンスをトリガー */
  public triggerGranaryBounce(): void {
    this.granaryBounceTimer = 0.22;
  }

  /** 解放済みプロット数と最大グリッド距離を取得（カメラ自動ズームアウト用） */
  public getTerritoryMetrics(): { unlockedCount: number; maxGridDist: number } {
    let unlockedCount = 0;
    let maxDist = 1.41; // 初期3×3の角距離 √(1^2 + 1^2)
    for (const pad of this.pads) {
      if (pad.unlocked) {
        unlockedCount += 1;
        const d = Math.hypot(pad.config.gridX, pad.config.gridY);
        if (d > maxDist) maxDist = d;
      }
    }
    return { unlockedCount, maxGridDist: maxDist };
  }

  /** プレイヤーが歩ける範囲（解放済みタイル＋表示中の白点線パッド）へのスムーズなスライド衝突判定 */
  public clampWalkablePosition = (
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    out: THREE.Vector3
  ): void => {
    if (this.isPointWalkable(nextX, nextZ)) {
      out.set(nextX, 0, nextZ);
      return;
    }
    if (this.isPointWalkable(nextX, prevZ)) {
      out.set(nextX, 0, prevZ);
      return;
    }
    if (this.isPointWalkable(prevX, nextZ)) {
      out.set(prevX, 0, nextZ);
      return;
    }
    out.set(prevX, 0, prevZ);
  };

  private isPointWalkable(wx: number, wz: number): boolean {
    const gx = Math.round(wx / TILE_SIZE);
    const gz = Math.round(wz / TILE_SIZE);
    if (this.unlockedGridKeys.has(`${gx},${gz}`)) {
      return true;
    }
    for (const pad of this.pads) {
      if (
        pad.visible &&
        Math.abs(wx - pad.worldX) <= TILE_SIZE * 0.49 &&
        Math.abs(wz - pad.worldZ) <= TILE_SIZE * 0.49
      ) {
        return true;
      }
    }
    return false;
  }

  /** 毎フレームのワールド演出更新 */
  public update(dt: number, elapsedSec: number): void {
    // 1. 稲穂の生育＆風揺れ
    for (let i = 0; i < this.crops.length; i++) {
      const crop = this.crops[i];
      if (!crop) continue;
      if (crop.growth < 1) {
        crop.growth = Math.min(1, crop.growth + crop.regrowSpeed * dt);
      }
      const gScale = 0.2 + crop.growth * 0.8;
      crop.stalkGroup.scale.set(gScale, gScale, gScale);
      crop.stalkGroup.rotation.z = Math.sin(elapsedSec * 2.6 + crop.phaseOffset) * 0.08 * crop.growth;
    }

    // 2. 納品ゾーン＆倉庫バウンス
    if (this.deliveryRingMesh) {
      const pulse = 1 + Math.sin(elapsedSec * 4.2) * 0.07;
      this.deliveryRingMesh.scale.set(pulse, pulse, 1);
    }
    if (this.granaryBuildingGroup) {
      if (this.granaryBounceTimer > 0) {
        this.granaryBounceTimer = Math.max(0, this.granaryBounceTimer - dt);
        const s = 1 + Math.sin((this.granaryBounceTimer / 0.22) * Math.PI) * 0.14;
        this.granaryBuildingGroup.scale.set(s, 2 - s * 0.85, s);
      } else {
        this.granaryBuildingGroup.scale.set(1, 1, 1);
      }
    }

    // 3. 白い点線拡張パッドの脈動＆解放タイルのスプリングバウンス出現
    for (let i = 0; i < this.pads.length; i++) {
      const pad = this.pads[i];
      if (!pad) continue;

      if (pad.visible) {
        const pulse = 1 + Math.sin(elapsedSec * 4.0 + i) * 0.035;
        pad.dashRingGroup.scale.set(pulse, 1, pulse);
        pad.badgeSprite.position.y = 0.85 + Math.sin(elapsedSec * 3.2 + i) * 0.07;
      }

      if (pad.unlockedTileGroup && pad.bounceProgress > 0 && pad.bounceProgress < 1) {
        pad.bounceProgress = Math.min(1, pad.bounceProgress + dt * 2.15);
        const t = pad.bounceProgress;
        // easeOutBack（「ボコンッ！」と少し飛び出て着地する弾性イージング）
        const c1 = 2.1;
        const c3 = c1 + 1;
        const overshoot = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);

        pad.unlockedTileGroup.position.y = THREE.MathUtils.lerp(-1.65, 0, Math.min(1.12, overshoot));
        const sc = Math.max(0.01, overshoot);
        pad.unlockedTileGroup.scale.set(sc, sc, sc);

        if (pad.splashRingMesh) {
          const ringScale = 1 + t * 2.2;
          pad.splashRingMesh.scale.set(ringScale, ringScale, 1);
          const mat = pad.splashRingMesh.material as THREE.MeshBasicMaterial;
          mat.opacity = (1 - t) * 0.85;
          if (t >= 1) {
            pad.splashRingMesh.visible = false;
          }
        }
      }
    }

    // 4. 海のさざ波と焚き火の揺らぎ
    for (let i = 0; i < this.waterWaveRings.length; i++) {
      const ring = this.waterWaveRings[i];
      if (!ring) continue;
      const s = 1 + Math.sin(elapsedSec * 1.4 + i * 2.1) * 0.03;
      ring.scale.set(s, s, 1);
    }
    if (this.campfireFlameMesh) {
      const flicker = 0.88 + Math.sin(elapsedSec * 17) * 0.14;
      this.campfireFlameMesh.scale.set(1, flicker, 1);
    }

    // 5. 桜吹雪 InstancedMesh（(0, -1) 桜の木周辺）
    const sakuraCenterZ = -TILE_SIZE;
    for (let i = 0; i < 24; i++) {
      const cycle = (elapsedSec * 0.42 + i * 0.19) % 1;
      const angle = i * 2.4 + elapsedSec * 0.8;
      const radius = 0.25 + cycle * 1.35;
      this.dummy.position.set(
        Math.cos(angle) * radius,
        1.65 - cycle * 1.6,
        sakuraCenterZ + Math.sin(angle) * radius
      );
      this.dummy.rotation.set(elapsedSec * 2 + i, elapsedSec * 1.5, i);
      this.dummy.scale.setScalar(1 - cycle * 0.35);
      this.dummy.updateMatrix();
      this.sakuraPetalsMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.sakuraPetalsMesh.instanceMatrix.needsUpdate = true;

    // 6. 滝しぶき InstancedMesh（(0, 1) 南端）
    const fallZ = TILE_SIZE * 1.52;
    for (let i = 0; i < 22; i++) {
      const cycle = (elapsedSec * 1.65 + i * 0.13) % 1;
      const spreadX = ((i % 5) - 2) * 0.15;
      this.dummy.position.set(
        spreadX,
        0.02 - cycle * 0.48,
        fallZ + cycle * 0.16
      );
      this.dummy.rotation.set(cycle * 3, i, 0);
      const s = cycle > 0.75 ? 1.35 : 0.85;
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      this.waterfallDropsMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.waterfallDropsMesh.instanceMatrix.needsUpdate = true;

    // 7. 領地解放バーストパーティクル
    for (let i = 0; i < this.burstPool.length; i++) {
      const p = this.burstPool[i];
      if (!p || p.life <= 0) {
        this.burstParticlesMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      p.life = Math.max(0, p.life - dt);
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const lifeRatio = p.life / p.maxLife;
      this.dummy.position.set(p.x, Math.max(-0.3, p.y), p.z);
      this.dummy.rotation.set(p.life * 6, i, 0);
      this.dummy.scale.setScalar(lifeRatio * 1.25);
      this.dummy.updateMatrix();
      this.burstParticlesMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.burstParticlesMesh.instanceMatrix.needsUpdate = true;
  }

  /** 前時代のアセットを100%破棄してメモリリークをゼロにする */
  public dispose(): void {
    for (const geo of this.ownedGeometries) {
      geo.dispose();
    }
    this.ownedGeometries.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;

    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;

    this.rootGroup.clear();
  }
}

