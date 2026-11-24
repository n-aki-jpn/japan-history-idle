import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { TILE_SIZE } from '../data/eras';
import type { EraConfig, PlotConfig } from '../types/game';
import {
  buildPlotFacility,
  buildStarterProps,
  createCropClump,
  createCropFloor,
  createLabel,
  type LabelHandle,
  type PropContext,
} from './PropBuilders';

export interface CropInstance {
  worldX: number;
  worldZ: number;
  growth: number; // 0..1（1で収穫可能）
  regrowSpeed: number;
  baseRegrow: number;
  currencyValue: number;
  baseValue: number;
  stalkGroup: THREE.Group;
  phaseOffset: number;
  ownerPadId: string | null; // 所属プロット（初期収穫場は null）
  reservedBy: number;        // NPC / ドローンの予約ID（-1 で未予約）
}

export interface ExpansionPadRuntime {
  config: PlotConfig;
  worldX: number;
  worldZ: number;
  remainingCost: number;
  unlocked: boolean;
  visible: boolean;
  level: number;
  padGroup: THREE.Group;
  dashRingGroup: THREE.Group;
  progressFillMesh: THREE.Mesh;
  badgeCanvas: HTMLCanvasElement;
  badgeTexture: THREE.CanvasTexture;
  badgeSprite: THREE.Sprite;
  unlockedTileGroup: THREE.Group | null;
  unlockedLabel: LabelHandle | null;
  bounceProgress: number; // 0..1（ボコンッ！とせり上がる演出）
  splashRingMesh: THREE.Mesh | null;
}

interface BurstParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

type SurfaceStyle = 'ground' | 'paddy' | 'stone';

/**
 * 時代別の浮島ワールド管理
 * - 初期 3×3 浮島（時代ごとに100%別の3Dアセット）
 * - 外周水面上の「白く光る点線拡張パッド＋鍵＆必要コスト吹き出し」
 * - 残額0で地面タイルと施設が「ボコンッ！」とせり上がるバウンス演出
 * - 時代刷新時に 100% 完全破棄できる dispose() 機構
 */
export class IslandWorld {
  public readonly rootGroup = new THREE.Group();
  public readonly era: EraConfig;

  private readonly palette: ToonMaterialPalette;
  private readonly ctx: PropContext;

  private readonly unlockedGridKeys = new Set<string>();
  public readonly crops: CropInstance[] = [];
  public readonly pads: ExpansionPadRuntime[] = [];

  /** 偉人バフ（再生速度倍率）。AutomationSystem から毎フレーム更新される */
  public regrowMult = 1;

  public readonly deliveryZonePos = new THREE.Vector3(TILE_SIZE * 0.82, 0.05, 0.22);
  public readonly granaryTargetPos = new THREE.Vector3(TILE_SIZE * 1.12, 0.85, -0.22);
  private hubGroup: THREE.Group | null = null;
  private granaryBounceTimer = 0;
  private deliveryRingMesh: THREE.Mesh | null = null;
  private flameMesh: THREE.Mesh | null = null;
  private readonly flameBaseScale = new THREE.Vector3(1, 1, 1);

  private readonly ambientFxMesh: THREE.InstancedMesh;
  private readonly waterfallDropsMesh: THREE.InstancedMesh;
  private readonly burstParticlesMesh: THREE.InstancedMesh;
  private readonly burstPool: BurstParticle[] = [];
  private readonly waterWaveRings: THREE.Mesh[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(era: EraConfig, palette: ToonMaterialPalette) {
    this.era = era;
    this.palette = palette;
    this.ctx = {
      palette,
      era,
      geoCache: new Map(),
      geometries: [],
      materials: [],
      textures: [],
      spinners: [],
      swingers: [],
    };

    this.buildOceanEnvironment();
    this.buildStarterIsland();
    this.buildExpansionPads();

    // 環境パーティクル（桜吹雪／火の粉／データ粒）
    const petalGeo = this.cachedGeo('petal', () => new THREE.PlaneGeometry(0.13, 0.09));
    const petalMat = palette.basic('ambient_fx', { color: era.ambientFxColor, side: THREE.DoubleSide });
    this.ambientFxMesh = new THREE.InstancedMesh(petalGeo, petalMat, 24);
    this.ambientFxMesh.frustumCulled = false;
    this.rootGroup.add(this.ambientFxMesh);

    // 滝しぶき
    const dropGeo = this.cachedGeo('drop', () => new THREE.BoxGeometry(0.14, 0.14, 0.14));
    const dropMat = palette.basic('waterfall_foam', { color: 0xe8fbff, transparent: true, opacity: 0.88 });
    this.waterfallDropsMesh = new THREE.InstancedMesh(dropGeo, dropMat, 22);
    this.waterfallDropsMesh.frustumCulled = false;
    this.rootGroup.add(this.waterfallDropsMesh);

    // 領地解放時の祝福パーティクル
    const burstGeo = this.cachedGeo('burst', () => new THREE.OctahedronGeometry(0.13, 0));
    const burstMat = palette.basic('unlock_burst', { color: 0xffe066 });
    this.burstParticlesMesh = new THREE.InstancedMesh(burstGeo, burstMat, 36);
    this.burstParticlesMesh.frustumCulled = false;
    for (let i = 0; i < 36; i++) {
      this.burstPool.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.7 });
      this.burstParticlesMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.burstParticlesMesh.instanceMatrix.needsUpdate = true;
    this.rootGroup.add(this.burstParticlesMesh);

    this.refreshPadVisibility();
  }

  private cachedGeo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
    const hit = this.ctx.geoCache.get(key);
    if (hit) return hit as T;
    const g = make();
    this.ctx.geometries.push(g);
    this.ctx.geoCache.set(key, g);
    return g;
  }

  /** 海面と波紋リングの構築 */
  private buildOceanEnvironment(): void {
    const seaGeo = this.cachedGeo('sea', () => {
      const g = new THREE.PlaneGeometry(120, 120);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const seaMat = this.palette.toon('ocean_surface', this.era.oceanColor, 0x0b4f6c, 0.18);
    const seaMesh = new THREE.Mesh(seaGeo, seaMat);
    seaMesh.position.y = -0.44;
    seaMesh.receiveShadow = true;
    this.rootGroup.add(seaMesh);

    const foamMat = this.palette.basic('ocean_foam_ring', {
      color: 0xbef3ff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    for (let i = 0; i < 2; i++) {
      const ringGeo = this.cachedGeo(`foam_${i}`, () => {
        const g = new THREE.RingGeometry(4.3 + i * 1.1, 4.46 + i * 1.1, 40);
        g.rotateX(-Math.PI / 2);
        return g;
      });
      const ring = new THREE.Mesh(ringGeo, foamMat);
      ring.position.y = -0.42;
      this.waterWaveRings.push(ring);
      this.rootGroup.add(ring);
    }
  }

  /** 初期 3×3 浮島の生成（時代別アセット） */
  private buildStarterIsland(): void {
    for (const tile of this.era.starterTiles) {
      this.unlockedGridKeys.add(`${tile.gridX},${tile.gridY}`);
      const wx = tile.gridX * TILE_SIZE;
      const wz = tile.gridY * TILE_SIZE;

      const style: SurfaceStyle = tile.kind === 'starter_paddy' ? 'paddy' : 'ground';
      const tileGroup = this.createIslandBaseBlock(style);
      tileGroup.position.set(wx, 0, wz);

      if (tile.kind === 'starter_paddy') {
        this.buildCropField(tileGroup, wx, wz, 6, this.era.starterCropValue, 2.3, null);
      } else {
        const res = buildStarterProps(this.ctx, tileGroup, tile.kind);
        if (res.hub) {
          this.hubGroup = res.hub;
          this.addDeliveryZone(tileGroup, wx, wz);
        }
        if (res.flame) {
          this.flameMesh = res.flame;
          this.flameBaseScale.copy(res.flame.scale);
        }
      }
      this.rootGroup.add(tileGroup);
    }
  }

  /** 納品ゾーンの光るリングと看板 */
  private addDeliveryZone(tileGroup: THREE.Group, wx: number, wz: number): void {
    const ringGeo = this.cachedGeo('delivery_ring', () => {
      const g = new THREE.RingGeometry(0.46, 0.62, 28);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const ringMat = this.palette.basic('delivery_ring', {
      color: 0xfff07c,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(this.deliveryZonePos.x - wx, 0.035, this.deliveryZonePos.z - wz);
    this.deliveryRingMesh = ring;
    tileGroup.add(ring);

    const sign = createLabel(this.ctx, this.era.deliveryHubLabel, '#ffe066', 300);
    sign.sprite.scale.set(1.45, 0.4, 1);
    sign.sprite.position.set(this.deliveryZonePos.x - wx, 0.58, this.deliveryZonePos.z - wz);
    tileGroup.add(sign.sprite);
  }

  /** 浮島1マス分の立体崖＋地面ブロックを作成（時代色で刷新） */
  private createIslandBaseBlock(style: SurfaceStyle): THREE.Group {
    const g = new THREE.Group();
    const lowerGeo = this.cachedGeo('cliff_low', () => new THREE.BoxGeometry(TILE_SIZE * 0.94, 0.55, TILE_SIZE * 0.94));
    const midGeo = this.cachedGeo('cliff_mid', () => new THREE.BoxGeometry(TILE_SIZE * 0.98, 0.42, TILE_SIZE * 0.98));
    const topGeo = this.cachedGeo('tile_top', () => new THREE.BoxGeometry(TILE_SIZE * 1.002, 0.14, TILE_SIZE * 1.002));

    const era = this.era;
    const topColor =
      style === 'paddy' ? era.paddySurfaceColor : style === 'stone' ? era.roadColor : era.groundColor;
    const rockColor = era.id === 'reiwa' ? 0x3b4150 : era.id === 'meiji' ? 0x5a504a : 0x6f655c;

    const lower = new THREE.Mesh(lowerGeo, this.palette.toon('cliff_rock', rockColor));
    lower.position.y = -0.66;
    const mid = new THREE.Mesh(midGeo, this.palette.toon('cliff_soil', era.cliffSoilColor));
    mid.position.y = -0.24;
    mid.castShadow = true;
    mid.receiveShadow = true;
    const top = new THREE.Mesh(topGeo, this.palette.toon(`tile_top_${style}`, topColor));
    top.position.y = -0.05;
    top.receiveShadow = true;
    g.add(lower, mid, top);
    return g;
  }

  /** 収穫スポット（水田／商店／工房／ラボ）を生成して登録 */
  private buildCropField(
    parent: THREE.Group,
    tileWorldX: number,
    tileWorldZ: number,
    cropCount: number,
    cropValue: number,
    regrowSeconds: number,
    ownerPadId: string | null
  ): void {
    createCropFloor(this.ctx, parent);

    const cols = cropCount >= 6 ? 3 : 2;
    const rows = Math.ceil(cropCount / cols);
    const baseRegrow = 1 / Math.max(0.5, regrowSeconds);

    for (let i = 0; i < cropCount; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const localX = (c - (cols - 1) * 0.5) * 0.68;
      const localZ = (r - (rows - 1) * 0.5) * 0.74;

      const clump = createCropClump(this.ctx);
      clump.position.set(localX, 0.03, localZ);
      parent.add(clump);

      this.crops.push({
        worldX: tileWorldX + localX,
        worldZ: tileWorldZ + localZ,
        growth: 1.0,
        regrowSpeed: baseRegrow,
        baseRegrow,
        currencyValue: cropValue,
        baseValue: cropValue,
        stalkGroup: clump,
        phaseOffset: (tileWorldX * 1.7 + tileWorldZ * 2.3 + i) * 0.8,
        ownerPadId,
        reservedBy: -1,
      });
    }
  }

  /** 外周水面上の「白く光る点線拡張パッド＋鍵＆必要コスト吹き出し」を構築 */
  private buildExpansionPads(): void {
    const dashGeo = this.cachedGeo('pad_dash', () => new THREE.BoxGeometry(0.36, 0.06, 0.09));
    const fillGeo = this.cachedGeo('pad_fill', () => {
      const g = new THREE.PlaneGeometry(TILE_SIZE * 0.82, TILE_SIZE * 0.82);
      g.rotateX(-Math.PI / 2);
      return g;
    });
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

      const baseMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false });
      this.ctx.materials.push(baseMat);
      const basePlane = new THREE.Mesh(fillGeo, baseMat);
      basePlane.position.y = 0.01;
      padGroup.add(basePlane);

      const progMat = new THREE.MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.58, depthWrite: false });
      this.ctx.materials.push(progMat);
      const progressFillMesh = new THREE.Mesh(fillGeo, progMat);
      progressFillMesh.position.y = 0.02;
      progressFillMesh.scale.set(0.001, 1, 0.001);
      padGroup.add(progressFillMesh);

      const dashRingGroup = new THREE.Group();
      const half = TILE_SIZE * 0.43;
      for (let i = 0; i < 4; i++) {
        const offset = -half + (i + 0.5) * ((half * 2) / 4);
        const top = new THREE.Mesh(dashGeo, whiteDashMat);
        top.position.set(offset, 0.04, -half);
        const bot = new THREE.Mesh(dashGeo, whiteDashMat);
        bot.position.set(offset, 0.04, half);
        const left = new THREE.Mesh(dashGeo, whiteDashMat);
        left.rotation.y = Math.PI / 2;
        left.position.set(-half, 0.04, offset);
        const right = new THREE.Mesh(dashGeo, whiteDashMat);
        right.rotation.y = Math.PI / 2;
        right.position.set(half, 0.04, offset);
        dashRingGroup.add(top, bot, left, right);
      }
      padGroup.add(dashRingGroup);

      const badgeCanvas = document.createElement('canvas');
      badgeCanvas.width = 360;
      badgeCanvas.height = 136;
      const badgeTexture = new THREE.CanvasTexture(badgeCanvas);
      badgeTexture.colorSpace = THREE.SRGBColorSpace;
      this.ctx.textures.push(badgeTexture);
      const spriteMat = new THREE.SpriteMaterial({ map: badgeTexture, transparent: true, depthTest: false });
      this.ctx.materials.push(spriteMat);
      const badgeSprite = new THREE.Sprite(spriteMat);
      badgeSprite.scale.set(2.3, 0.87, 1);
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
        level: 1,
        padGroup,
        dashRingGroup,
        progressFillMesh,
        badgeCanvas,
        badgeTexture,
        badgeSprite,
        unlockedTileGroup: null,
        unlockedLabel: null,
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
    const unlockedIds = new Set(this.pads.filter((p) => p.unlocked).map((p) => p.config.id));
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

  /** パッドの残りコストを減算し、0になったら領地をバウンス解放する */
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
    this.createUnlockedPlotTile(pad, false);
    this.spawnUnlockBurst(pad.worldX, 0.5, pad.worldZ);
    this.refreshPadVisibility();
  }

  /** セーブデータから解放済み領地・残り投入コスト・施設レベルを即座に復元する */
  public restoreSavedState(
    unlockedIds: ReadonlySet<string>,
    remainingCosts: Record<string, number>,
    plotLevels: Record<string, number>
  ): void {
    for (const pad of this.pads) {
      const id = pad.config.id;
      if (unlockedIds.has(id)) {
        const savedLv = plotLevels[id];
        if (typeof savedLv === 'number' && Number.isFinite(savedLv)) {
          pad.level = Math.max(1, Math.min(pad.config.maxLevel, Math.floor(savedLv)));
        } else {
          pad.level = 1;
        }
        if (!pad.unlocked) {
          this.createUnlockedPlotTile(pad, true);
        }
        this.applyPadLevelToCropsAndLabel(pad);
      } else {
        const savedRem = remainingCosts[id];
        if (typeof savedRem === 'number' && Number.isFinite(savedRem)) {
          pad.remainingCost = Math.max(1, Math.min(pad.config.unlockCost, Math.round(savedRem)));
          const ratio = 1 - pad.remainingCost / Math.max(1, pad.config.unlockCost);
          const s = ratio > 0 ? Math.max(0.05, ratio) : 0.001;
          pad.progressFillMesh.scale.set(s, 1, s);
          this.redrawPadBadge(pad);
        }
      }
    }
    this.refreshPadVisibility();
  }

  /** 解放済みタイルの3D構築（immediate=true の場合はバウンス無しで即時配置） */
  private createUnlockedPlotTile(pad: ExpansionPadRuntime, immediate: boolean): void {
    pad.unlocked = true;
    pad.remainingCost = 0;
    pad.visible = false;
    pad.padGroup.visible = false;
    this.unlockedGridKeys.add(`${pad.config.gridX},${pad.config.gridY}`);

    const cfg = pad.config;
    const style: SurfaceStyle =
      cfg.cropCount && cfg.type === 'generator'
        ? 'paddy'
        : cfg.type === 'automation_machine' || cfg.type === 'manager'
          ? 'stone'
          : 'ground';
    const tileGroup = this.createIslandBaseBlock(style);
    if (immediate) {
      tileGroup.position.set(pad.worldX, 0, pad.worldZ);
      tileGroup.scale.setScalar(1);
    } else {
      tileGroup.position.set(pad.worldX, -1.65, pad.worldZ);
      tileGroup.scale.setScalar(0.01);
    }

    if (cfg.cropCount && cfg.cropCount > 0) {
      this.buildCropField(
        tileGroup, pad.worldX, pad.worldZ, cfg.cropCount, cfg.cropValue ?? 2, cfg.regrowSeconds ?? 2.0, cfg.id
      );
    }
    buildPlotFacility(this.ctx, tileGroup, cfg);

    const label = createLabel(this.ctx, `✨ ${cfg.name} Lv.${pad.level}`, '#a8ff78', 460);
    label.sprite.scale.set(2.6, 0.43, 1);
    label.sprite.position.set(0, cfg.type === 'landmark' || cfg.type === 'manager' ? 2.9 : 2.1, 0);
    tileGroup.add(label.sprite);
    pad.unlockedLabel = label;

    this.rootGroup.add(tileGroup);
    pad.unlockedTileGroup = tileGroup;
    pad.bounceProgress = immediate ? 1 : 0.001;

    if (!immediate) {
      const splashGeo = this.cachedGeo('splash', () => {
        const g = new THREE.RingGeometry(0.6, 0.92, 28);
        g.rotateX(-Math.PI / 2);
        return g;
      });
      const splashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
      this.ctx.materials.push(splashMat);
      const splash = new THREE.Mesh(splashGeo, splashMat);
      splash.position.set(pad.worldX, -0.39, pad.worldZ);
      this.rootGroup.add(splash);
      pad.splashRingMesh = splash;
    }
  }

  /** パッドの現在レベルに応じて作物の収穫価値・再生速度と頭上ラベルを同期 */
  private applyPadLevelToCropsAndLabel(pad: ExpansionPadRuntime): void {
    const valueMult = 1 + 0.4 * (pad.level - 1);
    const regrowMult = 1 + 0.15 * (pad.level - 1);
    for (const crop of this.crops) {
      if (crop.ownerPadId === pad.config.id) {
        crop.currencyValue = crop.baseValue * valueMult;
        crop.regrowSpeed = crop.baseRegrow * regrowMult;
      }
    }
    pad.unlockedLabel?.setText(`✨ ${pad.config.name} Lv.${pad.level}`);
  }

  /** 施設を1段階強化し、新レベルを返す（上限・コスト判定は呼び出し側） */
  public upgradePlotLevel(pad: ExpansionPadRuntime): number {
    if (!pad.unlocked || pad.level >= pad.config.maxLevel) return pad.level;
    pad.level += 1;
    this.applyPadLevelToCropsAndLabel(pad);
    this.spawnUnlockBurst(pad.worldX, 0.9, pad.worldZ);
    return pad.level;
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
    const w = pad.badgeCanvas.width;
    ctx.clearRect(0, 0, w, 136);

    ctx.fillStyle = 'rgba(16, 28, 38, 0.9)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(10, 8, w - 20, 114, 24);
    ctx.fill();
    ctx.stroke();

    // 施設名（長い名前は幅に合わせて自動縮小）
    const title = `🔒 ${pad.config.name}`;
    let size = 24;
    ctx.font = `800 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
    const measured = ctx.measureText(title).width;
    if (measured > w - 50) {
      size = Math.max(14, Math.floor((size * (w - 50)) / measured));
      ctx.font = `800 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
    }
    ctx.fillStyle = '#d8f3ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, w / 2, 42);

    ctx.fillStyle = '#ffd15c';
    ctx.font = '900 34px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
    ctx.fillText(`${this.era.currencyIcon} ${pad.remainingCost} ${this.era.currencyUnit}`, w / 2, 88);

    pad.badgeTexture.needsUpdate = true;
  }

  /** 高床倉庫（納品ハブ）の納品バウンスをトリガー */
  public triggerGranaryBounce(): void {
    this.granaryBounceTimer = 0.22;
  }

  /** 解放済みプロット数と最大グリッド距離を取得（カメラ自動ズームアウト用） */
  public getTerritoryMetrics(): { unlockedCount: number; maxGridDist: number } {
    let unlockedCount = 0;
    let maxDist = 1.41;
    for (const pad of this.pads) {
      if (pad.unlocked) {
        unlockedCount += 1;
        const d = Math.hypot(pad.config.gridX, pad.config.gridY);
        if (d > maxDist) maxDist = d;
      }
    }
    return { unlockedCount, maxGridDist: maxDist };
  }

  /** 歩ける範囲（解放済みタイル＋表示中の白点線パッド）へのスライド衝突判定 */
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
    if (this.unlockedGridKeys.has(`${gx},${gz}`)) return true;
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
    // 1. 作物の生育（偉人バフ込み）＆風揺れ
    for (let i = 0; i < this.crops.length; i++) {
      const crop = this.crops[i];
      if (!crop) continue;
      if (crop.growth < 1) {
        crop.growth = Math.min(1, crop.growth + crop.regrowSpeed * this.regrowMult * dt);
      }
      const gScale = 0.2 + crop.growth * 0.8;
      crop.stalkGroup.scale.set(gScale, gScale, gScale);
      crop.stalkGroup.rotation.z = Math.sin(elapsedSec * 2.6 + crop.phaseOffset) * 0.08 * crop.growth;
    }

    // 2. 納品ゾーン＆ハブのバウンス
    if (this.deliveryRingMesh) {
      const pulse = 1 + Math.sin(elapsedSec * 4.2) * 0.07;
      this.deliveryRingMesh.scale.set(pulse, pulse, 1);
    }
    if (this.hubGroup) {
      if (this.granaryBounceTimer > 0) {
        this.granaryBounceTimer = Math.max(0, this.granaryBounceTimer - dt);
        const s = 1 + Math.sin((this.granaryBounceTimer / 0.22) * Math.PI) * 0.14;
        this.hubGroup.scale.set(s, 2 - s * 0.85, s);
      } else {
        this.hubGroup.scale.set(1, 1, 1);
      }
    }

    // 3. 白い点線拡張パッドの脈動＆解放タイルのスプリングバウンス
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
        const c1 = 2.1;
        const c3 = c1 + 1;
        const overshoot = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
        pad.unlockedTileGroup.position.y = THREE.MathUtils.lerp(-1.65, 0, Math.min(1.12, overshoot));
        const sc = Math.max(0.01, overshoot);
        pad.unlockedTileGroup.scale.set(sc, sc, sc);
        if (pad.splashRingMesh) {
          const rs = 1 + t * 2.2;
          pad.splashRingMesh.scale.set(rs, rs, 1);
          (pad.splashRingMesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
          if (t >= 1) pad.splashRingMesh.visible = false;
        }
      }
    }

    // 4. 施設の回転・揺動アニメ（水車・歯車・ロボアーム・リング等）
    for (const sp of this.ctx.spinners) {
      sp.obj.rotation[sp.axis] += sp.speed * dt;
    }
    for (const sw of this.ctx.swingers) {
      const v = sw.base + Math.sin(elapsedSec * sw.freq * Math.PI * 2 + sw.phase) * sw.amp;
      if (sw.mode === 'rot') sw.obj.rotation[sw.axis] = v;
      else sw.obj.position[sw.axis] = v;
    }

    // 5. 海のさざ波と灯りの揺らぎ
    for (let i = 0; i < this.waterWaveRings.length; i++) {
      const ring = this.waterWaveRings[i];
      if (!ring) continue;
      const s = 1 + Math.sin(elapsedSec * 1.4 + i * 2.1) * 0.03;
      ring.scale.set(s, s, 1);
    }
    if (this.flameMesh) {
      const flicker = 0.88 + Math.sin(elapsedSec * 17) * 0.14;
      this.flameMesh.scale.set(
        this.flameBaseScale.x,
        this.flameBaseScale.y * flicker,
        this.flameBaseScale.z
      );
    }

    // 6. 環境パーティクル（シンボルマス (0,-1) 周辺）
    const symbolZ = -TILE_SIZE;
    for (let i = 0; i < 24; i++) {
      const cycle = (elapsedSec * 0.42 + i * 0.19) % 1;
      const angle = i * 2.4 + elapsedSec * 0.8;
      const radius = 0.25 + cycle * 1.35;
      this.dummy.position.set(Math.cos(angle) * radius, 1.65 - cycle * 1.6, symbolZ + Math.sin(angle) * radius);
      this.dummy.rotation.set(elapsedSec * 2 + i, elapsedSec * 1.5, i);
      this.dummy.scale.setScalar(1 - cycle * 0.35);
      this.dummy.updateMatrix();
      this.ambientFxMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.ambientFxMesh.instanceMatrix.needsUpdate = true;

    // 7. 滝しぶき（(0, 1) 南端）
    const fallZ = TILE_SIZE * 1.52;
    for (let i = 0; i < 22; i++) {
      const cycle = (elapsedSec * 1.65 + i * 0.13) % 1;
      const spreadX = ((i % 5) - 2) * 0.15;
      this.dummy.position.set(spreadX, 0.02 - cycle * 0.48, fallZ + cycle * 0.16);
      this.dummy.rotation.set(cycle * 3, i, 0);
      this.dummy.scale.setScalar(cycle > 0.75 ? 1.35 : 0.85);
      this.dummy.updateMatrix();
      this.waterfallDropsMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.waterfallDropsMesh.instanceMatrix.needsUpdate = true;

    // 8. 領地解放バーストパーティクル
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
      this.dummy.position.set(p.x, Math.max(-0.3, p.y), p.z);
      this.dummy.rotation.set(p.life * 6, i, 0);
      this.dummy.scale.setScalar((p.life / p.maxLife) * 1.25);
      this.dummy.updateMatrix();
      this.burstParticlesMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.burstParticlesMesh.instanceMatrix.needsUpdate = true;
  }

  /** 前時代のアセットを100%破棄してメモリリークをゼロにする */
  public dispose(): void {
    for (const g of this.ctx.geometries) g.dispose();
    for (const m of this.ctx.materials) m.dispose();
    for (const t of this.ctx.textures) t.dispose();
    this.ctx.geometries.length = 0;
    this.ctx.materials.length = 0;
    this.ctx.textures.length = 0;
    this.ctx.geoCache.clear();
    this.ctx.spinners.length = 0;
    this.ctx.swingers.length = 0;
    this.ambientFxMesh.dispose();
    this.waterfallDropsMesh.dispose();
    this.burstParticlesMesh.dispose();
    this.rootGroup.clear();
  }
}
