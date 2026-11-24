import './style.css';
import * as THREE from 'three';
import { IsoCameraController } from './core/IsoCamera';
import { JuiceSystem } from './core/JuiceSystem';
import { ToonMaterialPalette } from './core/ToonMaterials';
import { ALL_ERAS, TILE_SIZE } from './data/eras';
import { PlayerController } from './entities/Player';
import { VirtualJoystick } from './input/VirtualJoystick';
import { HudController, type UpgradeRowData } from './ui/HudController';
import { EvolutionDramaModal, type DramaStep } from './ui/EvolutionDramaModal';
import type { EraConfig } from './types/game';
import {
  AutomationSystem,
  facilityLevelMult,
  managerEffectiveMult,
  type ManagerBadge,
} from './world/AutomationSystem';
import { CurrencySystem } from './world/CurrencySystem';
import { IslandWorld, type ExpansionPadRuntime } from './world/IslandWorld';
import { WallBottleneckSystem } from './world/WallBottleneckSystem';

interface GameDebugBridge {
  getSnapshot: () => {
    eraId: string;
    eraIndex: number;
    eraName: string;
    currency: number;
    carryCount: number;
    maxCarry: number;
    towerCount: number;
    unlockedPlotCount: number;
    totalPlots: number;
    eraProgress: number;
    cameraZoom: number;
    activeWorkerCount: number;
    activeDroneCount: number;
    activeVehicleCount: number;
    activeManagers: ManagerBadge[];
    aiAutoAvailable: boolean;
    aiAutoEnabled: boolean;
    wallActive: boolean;
    wallBottleneckId: string;
    wallEfficiencyMult: number;
    wallBannerVisible: boolean;
    dramaStep: DramaStep;
    dramaTaps: number;
    memoryGeometries: number;
    memoryTextures: number;
    visiblePads: { id: string; name: string; worldX: number; worldZ: number; remainingCost: number }[];
  };
  addCurrency: (amount: number) => void;
  switchEra: (eraIndex: number) => void;
  unlockPlot: (plotId?: string) => string | null;
  triggerWallNow: () => void;
}

declare global {
  interface Window {
    __GAME_DEBUG__?: GameDebugBridge;
  }
}

const MAX_PLAYER_UPGRADE_LEVEL = 8;

class JapanHistoryAutomationGame {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();

  private readonly isoCamera: IsoCameraController;
  private readonly juice = new JuiceSystem();
  private readonly hud: HudController;
  private readonly dramaModal = new EvolutionDramaModal();
  private readonly joystick: VirtualJoystick;

  private currentEraIndex = 0;
  private palette: ToonMaterialPalette;
  private player: PlayerController;
  private world: IslandWorld;
  private currencySystem: CurrencySystem;
  private automation: AutomationSystem;
  private wallSystem: WallBottleneckSystem;

  private currency = 0;
  private carryLevel = 1;
  private speedLevel = 1;
  private aiAutoEnabled = false;
  private wallTriggeredInCurrentEra = false;

  private deliverCooldown = 0;
  private magnetCooldown = 0;
  private investCooldown = 0;
  private aiCollectCooldown = 0;
  private aiSpendCooldown = 0;

  private lastFrameTime = performance.now();
  private elapsedSec = 0;

  // ゼロGC用一時オブジェクト
  private readonly tempVecA = new THREE.Vector3();
  private readonly managerBadgesScratch: ManagerBadge[] = [];
  private readonly upgradeRowsScratch: UpgradeRowData[] = [];
  private readonly checkWallBlocked = (x: number, z: number): boolean =>
    this.wallSystem.isBlockingWorkerAt(x, z);

  constructor() {
    const canvasEl = document.getElementById('game-canvas');
    if (!(canvasEl instanceof HTMLCanvasElement)) {
      throw new Error('#game-canvas が見つかりません');
    }
    this.canvas = canvasEl;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const hemiLight = new THREE.HemisphereLight(0xfffbe8, 0x3b8ea5, 0.95);
    this.scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff4d6, 1.35);
    sunLight.position.set(12, 22, 10);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 55;
    const shadowBound = 16;
    sunLight.shadow.camera.left = -shadowBound;
    sunLight.shadow.camera.right = shadowBound;
    sunLight.shadow.camera.top = shadowBound;
    sunLight.shadow.camera.bottom = -shadowBound;
    sunLight.shadow.bias = -0.0008;
    this.scene.add(sunLight);

    this.isoCamera = new IsoCameraController(window.innerWidth / Math.max(1, window.innerHeight));
    this.isoCamera.resize(window.innerWidth, window.innerHeight);

    this.hud = new HudController({
      onOpenUpgrade: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.joystick.reset();
        const key = this.buildUpgradeRows(this.upgradeRowsScratch);
        this.hud.openUpgradeModal(this.upgradeRowsScratch, key, this.currency);
      },
      onCloseUpgrade: () => {
        this.joystick.reset();
      },
      onPurchaseUpgrade: (id) => {
        this.handlePurchaseUpgrade(id);
      },
      onToggleAiAuto: () => {
        this.juice.unlockAudio();
        this.juice.haptic('medium');
        this.aiAutoEnabled = !this.aiAutoEnabled;
        this.hud.showTriviaToast(
          this.aiAutoEnabled
            ? '🤖 AI自動経営モード ON！自動で資金回収＆設備投資を行います'
            : '🤖 AI自動経営モードを OFF にしました'
        );
      },
      onEvolveEra: () => {
        this.juice.unlockAudio();
        if (this.dramaModal.isOpen()) return;
        const currentEra = this.getCurrentEra();
        const nextIdx = this.currentEraIndex + 1;
        const nextEra = ALL_ERAS[nextIdx];
        if (!nextEra) return;

        this.joystick.reset();
        this.hud.closeUpgradeModal();

        this.dramaModal.startDrama(currentEra, nextEra, {
          onTap: (tap, req) => {
            this.isoCamera.triggerShake(0.18, 0.16);
            this.juice.playEvolutionTap(tap, req);
            this.wallSystem.triggerWavePulse(tap, req);
          },
          onSwapEra: () => {
            this.dramaModal.hideWallBanner();
            this.switchEra(nextIdx, true);
            this.juice.playEraEvolutionComplete();
          },
          onComplete: () => {
            this.joystick.reset();
          },
        });
      },
      onQuestTap: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.hud.showTriviaToast(this.computeQuestMessage());
      },
    });

    const touchLayer = document.getElementById('touch-layer')!;
    const joyContainer = document.getElementById('joystick-container')!;
    const joyKnob = document.getElementById('joystick-knob')!;
    this.joystick = new VirtualJoystick({
      touchLayer,
      containerEl: joyContainer,
      knobEl: joyKnob,
      onFirstInteract: () => this.juice.unlockAudio(),
      onPinchZoom: (scaleFactor) => this.isoCamera.applyUserZoomDelta(scaleFactor),
    });

    // 初期時代のワールド構築
    const era = this.getCurrentEra();
    this.palette = new ToonMaterialPalette();
    this.scene.background = new THREE.Color(era.skyColor);

    this.player = new PlayerController(this.palette, era);
    this.player.setUpgradeLevels(this.carryLevel, this.speedLevel);
    this.world = new IslandWorld(era, this.palette);
    this.currencySystem = new CurrencySystem(this.palette, era, TILE_SIZE * 1, TILE_SIZE * 1);
    this.automation = new AutomationSystem(era, this.palette, this.world, this.currencySystem);
    this.wallSystem = new WallBottleneckSystem(era, this.palette);

    this.scene.add(
      this.player.group,
      this.player.cargoInstancedMesh,
      this.world.rootGroup,
      this.currencySystem.group,
      this.automation.group,
      this.wallSystem.group
    );
    this.hud.applyEraTheme(era);

    window.addEventListener('resize', this.handleResize);
    this.syncCameraTerritoryZoom();
    this.exposeDebugBridge();

    requestAnimationFrame(this.loop);
  }

  private getCurrentEra(): EraConfig {
    return ALL_ERAS[this.currentEraIndex] ?? ALL_ERAS[0]!;
  }

  /**
   * 時代進化：旧時代のメッシュ・マテリアル・テクスチャを100% dispose() して
   * 新時代の建物・地形・通貨・衣装へ完全刷新する（旧新を混ぜない）
   */
  public switchEra(nextIndex: number, fromDrama = false): void {
    const targetEra = ALL_ERAS[nextIndex];
    if (!targetEra) return;

    this.hud.closeUpgradeModal();
    this.dramaModal.hideWallBanner();
    this.joystick.reset();

    // 旧時代シーンオブジェクトの取り外しと完全破棄
    this.scene.remove(
      this.player.group,
      this.player.cargoInstancedMesh,
      this.world.rootGroup,
      this.currencySystem.group,
      this.automation.group,
      this.wallSystem.group
    );
    this.wallSystem.dispose();
    this.automation.dispose();
    this.world.dispose();
    this.currencySystem.dispose();
    this.player.dispose();
    this.palette.dispose();

    // 新時代構築
    this.currentEraIndex = nextIndex;
    this.currency = 0;
    this.aiAutoEnabled = false;
    this.wallTriggeredInCurrentEra = false;

    this.palette = new ToonMaterialPalette();
    this.scene.background = new THREE.Color(targetEra.skyColor);

    this.player = new PlayerController(this.palette, targetEra);
    this.player.setUpgradeLevels(this.carryLevel, this.speedLevel);
    this.world = new IslandWorld(targetEra, this.palette);
    this.currencySystem = new CurrencySystem(this.palette, targetEra, TILE_SIZE * 1, TILE_SIZE * 1);
    this.automation = new AutomationSystem(targetEra, this.palette, this.world, this.currencySystem);
    this.wallSystem = new WallBottleneckSystem(targetEra, this.palette);

    this.scene.add(
      this.player.group,
      this.player.cargoInstancedMesh,
      this.world.rootGroup,
      this.currencySystem.group,
      this.automation.group,
      this.wallSystem.group
    );

    this.hud.applyEraTheme(targetEra);
    this.hud.playEraFlash();
    if (!fromDrama) {
      this.juice.playPlotUnlock();
    }
    this.isoCamera.triggerShake(0.24, 0.3);
    this.syncCameraTerritoryZoom();
    this.hud.showTriviaToast(`✨ ${targetEra.name}へ突入！街並み・衣装・自動化が一新されました！`);
  }

  /** 歴史の壁（ボトルネック）を発生させ、警告バナー・効果音・カメラ振動を起動 */
  private triggerWallEvent(): void {
    if (this.wallTriggeredInCurrentEra) return;
    const era = this.getCurrentEra();
    this.wallTriggeredInCurrentEra = true;
    this.wallSystem.activateWall();
    this.dramaModal.showWallBanner(era);
    this.juice.playWallWarning();
    this.isoCamera.triggerShake(0.26, 0.35);
  }

  private readonly handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.isoCamera.resize(w, h);
  };

  private readonly loop = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsedSec += dt;

    this.updateGameplay(dt);
    this.renderer.render(this.scene, this.isoCamera.camera);

    requestAnimationFrame(this.loop);
  };

  private updateGameplay(dt: number): void {
    const era = this.getCurrentEra();

    // 1. ジョイスティック入力（モーダル・時代進化ドラマ表示中は移動を止める）
    const input =
      this.hud.isUpgradeModalOpen() || this.dramaModal.isOpen()
        ? { worldX: 0, worldZ: 0, magnitude: 0, active: false }
        : this.joystick.getVector();

    this.player.update(
      dt,
      input.worldX,
      input.worldZ,
      input.magnitude,
      this.world.clampWalkablePosition
    );

    const px = this.player.position.x;
    const pz = this.player.position.z;

    // 2. 収穫場での自動収穫（未予約またはプレイヤー優先で刈り取り）
    if (!this.player.isFull()) {
      for (let i = 0; i < this.world.crops.length; i++) {
        const crop = this.world.crops[i];
        if (!crop || crop.growth < 0.99) continue;

        const distSq = (px - crop.worldX) ** 2 + (pz - crop.worldZ) ** 2;
        if (distSq <= 0.88 * 0.88) {
          if (this.player.isFull()) break;

          crop.growth = 0;
          crop.reservedBy = -1;
          const cropVal = crop.currencyValue;
          this.player.pushCargo(cropVal);
          this.player.triggerHarvestSwing();
          this.juice.playHarvest();

          this.player.getStackTopWorldPosition(this.tempVecA);
          this.currencySystem.spawnFlyingItem({
            kind: 'sheaf',
            startX: crop.worldX,
            startY: 0.32,
            startZ: crop.worldZ,
            endX: this.tempVecA.x,
            endY: this.tempVecA.y,
            endZ: this.tempVecA.z,
            trackPlayer: true,
            targetOffsetY: 0.65 + this.player.getCarryCount() * 0.12,
            arcHeight: 0.95,
            duration: 0.19,
          });
        }
      }
    }

    // 3. 納品ハブでの連続納品（偉人バフを乗算して通貨タワーへ積載）
    this.deliverCooldown = Math.max(0, this.deliverCooldown - dt);
    const delivDx = px - this.world.deliveryZonePos.x;
    const delivDz = pz - this.world.deliveryZonePos.z;
    if (delivDx * delivDx + delivDz * delivDz <= 1.08 * 1.08 && this.deliverCooldown <= 0) {
      const val = this.player.popCargo();
      if (val !== null) {
        this.deliverCooldown = 0.072;
        this.juice.playDeliver();
        this.player.getStackTopWorldPosition(this.tempVecA);

        const gPos = this.world.granaryTargetPos;
        this.currencySystem.spawnFlyingItem({
          kind: 'sheaf',
          startX: this.tempVecA.x,
          startY: this.tempVecA.y + 0.12,
          startZ: this.tempVecA.z,
          endX: gPos.x,
          endY: gPos.y,
          endZ: gPos.z,
          arcHeight: 1.15,
          duration: 0.22,
          onComplete: () => {
            this.world.triggerGranaryBounce();
            const bales = this.automation.computeDeliveryBales(val);
            if (bales > 0) this.currencySystem.addTowerBales(bales);
          },
        });
      }
    }

    // 4. 立体通貨タワーからのマグネット連続回収（残量に応じてバッチ吸収）
    this.magnetCooldown = Math.max(0, this.magnetCooldown - dt);
    const towerPos = this.currencySystem.getTowerPosition();
    const towerDistSq = (px - towerPos.x) ** 2 + (pz - towerPos.z) ** 2;
    if (
      towerDistSq <= 1.65 * 1.65 &&
      this.currencySystem.getTowerCount() > 0 &&
      this.magnetCooldown <= 0
    ) {
      const remaining = this.currencySystem.getTowerCount();
      this.magnetCooldown = remaining > 20 ? 0.028 : 0.048;
      const batch = Math.max(1, Math.ceil(remaining / 16));
      const popped = this.currencySystem.popTowerBales(batch, this.tempVecA);
      if (popped > 0) {
        this.currencySystem.spawnFlyingItem({
          kind: 'bale',
          startX: this.tempVecA.x,
          startY: this.tempVecA.y,
          startZ: this.tempVecA.z,
          endX: px,
          endY: 0.72,
          endZ: pz,
          trackPlayer: true,
          targetOffsetY: 0.68,
          arcHeight: 0.9,
          duration: 0.21,
          onComplete: () => {
            this.currency += popped;
            this.juice.playCurrencyCollect();
          },
        });
      }
    }

    // 5. 白い点線拡張パッド上での放物線資金投入 → 残額0でバウンス出現＆自動ズームアウト
    this.investCooldown = Math.max(0, this.investCooldown - dt);
    if (this.currency > 0 && this.investCooldown <= 0) {
      for (let i = 0; i < this.world.pads.length; i++) {
        const pad = this.world.pads[i];
        if (!pad || !pad.visible || pad.unlocked || pad.remainingCost <= 0) continue;

        if (
          Math.abs(px - pad.worldX) <= TILE_SIZE * 0.46 &&
          Math.abs(pz - pad.worldZ) <= TILE_SIZE * 0.46
        ) {
          const chunk = Math.max(1, Math.ceil(pad.remainingCost / 16));
          const spend = Math.min(chunk, this.currency, pad.remainingCost);
          this.currency -= spend;
          this.investCooldown = 0.064;

          const progressRatio =
            1 - (pad.remainingCost - spend) / Math.max(1, pad.config.unlockCost);
          this.juice.playPadInvest(progressRatio);

          this.currencySystem.spawnFlyingItem({
            kind: 'bale',
            startX: px,
            startY: 0.78,
            startZ: pz,
            endX: pad.worldX,
            endY: -0.26,
            endZ: pad.worldZ,
            arcHeight: 1.45,
            duration: 0.23,
            onComplete: () => {
              this.applyPadInvestment(pad, spend);
            },
          });
          break;
        }
      }
    }

    // 6. 歴史の壁判定＆自動化システム＆令和 AI自動経営モード
    const { unlockedCount } = this.world.getTerritoryMetrics();
    const eraProgressRatio = era.plots.length > 0 ? unlockedCount / era.plots.length : 1;
    if (
      !this.wallTriggeredInCurrentEra &&
      this.currentEraIndex < ALL_ERAS.length - 1 &&
      eraProgressRatio >= era.wallEvent.triggerProgressRatio
    ) {
      this.triggerWallEvent();
    }

    this.automation.setWallState(this.wallSystem.getEfficiencyMultiplier(), this.checkWallBlocked);
    this.automation.update(dt, this.elapsedSec);
    if (this.aiAutoEnabled && this.automation.isAiAvailable()) {
      this.runAiAutoManagement(dt);
    }

    // 7. ワールド・ボトルネック・通貨・カメラ・HUD 更新
    this.world.update(dt, this.elapsedSec);
    this.wallSystem.update(dt, this.elapsedSec);
    this.currencySystem.update(dt, this.player.position, this.elapsedSec);
    this.isoCamera.update(dt, this.player.position);

    const key = this.buildUpgradeRows(this.upgradeRowsScratch);
    if (this.hud.isUpgradeModalOpen()) {
      this.hud.syncUpgradeModal(this.upgradeRowsScratch, key, this.currency);
    }

    let affordable = 0;
    for (let i = 0; i < this.upgradeRowsScratch.length; i++) {
      const row = this.upgradeRowsScratch[i];
      if (row && row.level < row.maxLevel && this.currency >= row.cost) {
        affordable += 1;
      }
    }

    this.automation.collectManagerBadges(this.managerBadgesScratch);
    const nextEra = ALL_ERAS[this.currentEraIndex + 1];

    this.hud.updateStats({
      eraIndex: this.currentEraIndex,
      currency: this.currency,
      carryCount: this.player.getCarryCount(),
      maxCarry: this.player.getMaxCapacity(),
      unlockedCount,
      totalPlots: era.plots.length,
      questMessage: this.computeQuestMessage(),
      affordableUpgrades: affordable,
      managerBadges: this.managerBadgesScratch,
      aiAvailable: this.automation.isAiAvailable(),
      aiEnabled: this.aiAutoEnabled,
      nextEraName: nextEra ? nextEra.name : null,
      evolveDecisionTitle: nextEra ? era.wallEvent.decisionTitle : null,
    });
  }

  /** パッドへ資金を反映し、解放された際の演出・AIコア自動起動を実行 */
  private applyPadInvestment(pad: ExpansionPadRuntime, spend: number): void {
    const unlockedNow = this.world.investIntoPad(pad, spend);
    if (!unlockedNow) return;

    this.juice.playPlotUnlock();
    this.isoCamera.triggerShake(0.2, 0.26);
    this.syncCameraTerritoryZoom();
    this.hud.showTriviaToast(pad.config.triviaToast);

    if (pad.config.enablesAiAutoMode && !this.aiAutoEnabled) {
      this.aiAutoEnabled = true;
      this.hud.showTriviaToast('🤖 AIコア起動！全自動経営モードが ON になりました！');
    }
  }

  /** 令和・未来「AIコア（全自動経営モード）」：遠隔回収＆最適投資を自動実行 */
  private runAiAutoManagement(dt: number): void {
    this.aiCollectCooldown -= dt;
    if (this.aiCollectCooldown <= 0 && this.currencySystem.getTowerCount() > 0) {
      this.aiCollectCooldown = 0.22;
      const batch = Math.max(1, Math.ceil(this.currencySystem.getTowerCount() / 6));
      const popped = this.currencySystem.popTowerBales(batch, this.tempVecA);
      if (popped > 0) {
        this.currencySystem.spawnFlyingItem({
          kind: 'bale',
          startX: this.tempVecA.x,
          startY: this.tempVecA.y,
          startZ: this.tempVecA.z,
          endX: this.player.position.x,
          endY: 0.72,
          endZ: this.player.position.z,
          trackPlayer: true,
          arcHeight: 1.5,
          duration: 0.28,
          onComplete: () => {
            this.currency += popped;
          },
        });
      }
    }

    this.aiSpendCooldown -= dt;
    if (this.aiSpendCooldown <= 0 && this.currency > 0) {
      this.aiSpendCooldown = 0.45;

      // 1) 最安の解放可能拡張パッドへ自動投資
      let cheapestPad: ExpansionPadRuntime | null = null;
      for (const pad of this.world.pads) {
        if (!pad.visible || pad.unlocked || pad.remainingCost <= 0) continue;
        if (!cheapestPad || pad.remainingCost < cheapestPad.remainingCost) {
          cheapestPad = pad;
        }
      }
      if (cheapestPad) {
        const spend = Math.min(
          this.currency,
          cheapestPad.remainingCost,
          Math.max(1, Math.ceil(cheapestPad.remainingCost / 4))
        );
        if (spend > 0) {
          this.currency -= spend;
          this.currencySystem.spawnFlyingItem({
            kind: 'bale',
            startX: this.player.position.x,
            startY: 0.9,
            startZ: this.player.position.z,
            endX: cheapestPad.worldX,
            endY: -0.25,
            endZ: cheapestPad.worldZ,
            arcHeight: 1.8,
            duration: 0.25,
            onComplete: () => {
              if (cheapestPad) this.applyPadInvestment(cheapestPad, spend);
            },
          });
          return;
        }
      }

      // 2) 最安のアップグレードを自動購入
      this.buildUpgradeRows(this.upgradeRowsScratch);
      let bestRow: UpgradeRowData | null = null;
      for (const row of this.upgradeRowsScratch) {
        if (row.level >= row.maxLevel || this.currency < row.cost) continue;
        if (!bestRow || row.cost < bestRow.cost) bestRow = row;
      }
      if (bestRow) {
        this.handlePurchaseUpgrade(bestRow.id, true);
      }
    }
  }

  // -------------------------------------------------------------------------
  // アップグレード価格・購入ロジック
  // -------------------------------------------------------------------------
  private getPlayerUpgradeCost(kind: 'carry' | 'speed'): number {
    const era = this.getCurrentEra();
    const lv = kind === 'carry' ? this.carryLevel : this.speedLevel;
    const base = kind === 'carry' ? 8 : 10;
    const factor = kind === 'carry' ? 1.65 : 1.7;
    return Math.round(base * era.costScale * Math.pow(factor, lv - 1));
  }

  private getPlotUpgradeCost(pad: ExpansionPadRuntime): number {
    const base = pad.config.upgradeBaseCost ?? Math.max(5, Math.round(pad.config.unlockCost * 0.75));
    return Math.round(base * Math.pow(1.6, pad.level - 1));
  }

  private buildUpgradeRows(out: UpgradeRowData[]): string {
    out.length = 0;
    const era = this.getCurrentEra();
    let key = `${era.id}|c${this.carryLevel}|s${this.speedLevel}`;

    out.push({
      id: 'player_carry',
      section: 'player',
      icon: '🎒',
      title: '背中の運搬容量',
      effectText: `最大積載 ${10 + (this.carryLevel - 1) * 4} → ${10 + this.carryLevel * 4}`,
      level: this.carryLevel,
      maxLevel: MAX_PLAYER_UPGRADE_LEVEL,
      cost: this.getPlayerUpgradeCost('carry'),
    });

    out.push({
      id: 'player_speed',
      section: 'player',
      icon: '👟',
      title: '移動スピード',
      effectText: `移動速度 +${(this.speedLevel - 1) * 14}% → +${this.speedLevel * 14}%`,
      level: this.speedLevel,
      maxLevel: MAX_PLAYER_UPGRADE_LEVEL,
      cost: this.getPlayerUpgradeCost('speed'),
    });

    for (const pad of this.world.pads) {
      if (!pad.unlocked) continue;
      key += `|${pad.config.id}:${pad.level}`;

      let icon = '🌾';
      let effect = '生産量アップ';
      if (pad.config.type === 'worker_hut') {
        const curW = (pad.config.initialWorkers ?? 1) + (pad.level - 1);
        icon = pad.config.workerRole === 'drone' ? '🚁' : '🏃';
        effect = pad.config.workerRole === 'drone'
          ? `稼働ドローン ${curW}機 → ${curW + 1}機`
          : `稼働人数 ${curW}人 → ${curW + 1}人`;
      } else if (pad.config.type === 'manager' && pad.config.manager) {
        const curM = managerEffectiveMult(pad.config.manager.multiplier, pad.level);
        const nxtM = managerEffectiveMult(pad.config.manager.multiplier, pad.level + 1);
        icon = '👑';
        effect = `${pad.config.manager.roleLabel} ×${curM.toFixed(1)} → ×${nxtM.toFixed(1)}`;
      } else if (pad.config.type === 'generator') {
        icon = era.resourceIcon;
        effect = `収穫価値 ×${(1 + 0.4 * (pad.level - 1)).toFixed(1)} → ×${(1 + 0.4 * pad.level).toFixed(1)}`;
      } else {
        icon = pad.config.type === 'transport' ? '🚂' : '⚙️';
        const curR = this.automation.getFacilityRate(pad);
        const nxtR = curR * (facilityLevelMult(pad.level + 1) / facilityLevelMult(pad.level));
        effect = `自動収益 ${curR.toFixed(1)}/秒 → ${nxtR.toFixed(1)}/秒`;
      }

      out.push({
        id: `plot:${pad.config.id}`,
        section: 'facility',
        icon,
        title: pad.config.name,
        effectText: effect,
        level: pad.level,
        maxLevel: pad.config.maxLevel,
        cost: this.getPlotUpgradeCost(pad),
      });
    }

    return key;
  }

  private handlePurchaseUpgrade(upgradeId: string, silent = false): void {
    if (upgradeId === 'player_carry') {
      if (this.carryLevel >= MAX_PLAYER_UPGRADE_LEVEL) return;
      const cost = this.getPlayerUpgradeCost('carry');
      if (this.currency < cost) return;
      this.currency -= cost;
      this.carryLevel += 1;
      this.player.setUpgradeLevels(this.carryLevel, this.speedLevel);
    } else if (upgradeId === 'player_speed') {
      if (this.speedLevel >= MAX_PLAYER_UPGRADE_LEVEL) return;
      const cost = this.getPlayerUpgradeCost('speed');
      if (this.currency < cost) return;
      this.currency -= cost;
      this.speedLevel += 1;
      this.player.setUpgradeLevels(this.carryLevel, this.speedLevel);
    } else if (upgradeId.startsWith('plot:')) {
      const plotId = upgradeId.slice(5);
      const pad = this.world.pads.find((p) => p.config.id === plotId);
      if (!pad || !pad.unlocked || pad.level >= pad.config.maxLevel) return;
      const cost = this.getPlotUpgradeCost(pad);
      if (this.currency < cost) return;
      this.currency -= cost;
      this.world.upgradePlotLevel(pad);
    } else {
      return;
    }

    if (!silent) {
      this.juice.playPlotUnlock();
    }
    if (this.hud.isUpgradeModalOpen()) {
      const key = this.buildUpgradeRows(this.upgradeRowsScratch);
      this.hud.syncUpgradeModal(this.upgradeRowsScratch, key, this.currency, true);
    }
  }

  private syncCameraTerritoryZoom(): void {
    const era = this.getCurrentEra();
    const { unlockedCount, maxGridDist } = this.world.getTerritoryMetrics();
    this.isoCamera.updateTerritoryScale(era.cameraBaseZoom, unlockedCount, maxGridDist);
  }

  private computeQuestMessage(): string {
    const era = this.getCurrentEra();
    const { unlockedCount } = this.world.getTerritoryMetrics();
    const ratio = era.plots.length > 0 ? unlockedCount / era.plots.length : 1;
    const nextEra = ALL_ERAS[this.currentEraIndex + 1];

    if (unlockedCount >= era.plots.length) {
      return nextEra ? `${nextEra.name}へ進化しよう！` : '令和・未来の完全自動化を達成！';
    }
    if (ratio >= 0.7 && nextEra) {
      return `進化ボタンで${nextEra.name}へ進めます！`;
    }
    if (this.currency >= 5) {
      return '白い点線パッドで領地や仲間を解放しよう！';
    }
    if (this.currencySystem.getTowerCount() > 0 && this.player.getCarryCount() === 0) {
      return `${era.currencyName}タワーに近づいて回収しよう！`;
    }
    if (this.player.getCarryCount() >= 4) {
      return `${era.deliveryHubLabel}へ運んで納品しよう！`;
    }
    return `${era.resourceName}を集めてハブへ運ぼう！`;
  }

  private exposeDebugBridge(): void {
    window.__GAME_DEBUG__ = {
      getSnapshot: () => {
        const era = this.getCurrentEra();
        const { unlockedCount } = this.world.getTerritoryMetrics();
        this.automation.collectManagerBadges(this.managerBadgesScratch);
        return {
          eraId: era.id,
          eraIndex: this.currentEraIndex,
          eraName: era.name,
          currency: this.currency,
          carryCount: this.player.getCarryCount(),
          maxCarry: this.player.getMaxCapacity(),
          towerCount: this.currencySystem.getTowerCount(),
          unlockedPlotCount: unlockedCount,
          totalPlots: era.plots.length,
          eraProgress: era.plots.length > 0 ? Number((unlockedCount / era.plots.length).toFixed(2)) : 1,
          cameraZoom: Number(this.isoCamera.getCurrentZoom().toFixed(4)),
          activeWorkerCount: this.automation.getWorkerCount(),
          activeDroneCount: this.automation.getDroneCount(),
          activeVehicleCount: this.automation.getVisibleVehicleCount(),
          activeManagers: [...this.managerBadgesScratch],
          aiAutoAvailable: this.automation.isAiAvailable(),
          aiAutoEnabled: this.aiAutoEnabled,
          wallActive: this.wallSystem.isWallActive(),
          wallBottleneckId: era.wallEvent.visualBottleneckId,
          wallEfficiencyMult: this.wallSystem.getEfficiencyMultiplier(),
          wallBannerVisible: this.dramaModal.isWallBannerVisible(),
          dramaStep: this.dramaModal.getCurrentStep(),
          dramaTaps: this.dramaModal.getCurrentTaps(),
          memoryGeometries: this.renderer.info.memory.geometries,
          memoryTextures: this.renderer.info.memory.textures,
          visiblePads: this.world.pads
            .filter((p) => p.visible)
            .map((p) => ({
              id: p.config.id,
              name: p.config.name,
              worldX: Number(p.worldX.toFixed(2)),
              worldZ: Number(p.worldZ.toFixed(2)),
              remainingCost: p.remainingCost,
            })),
        };
      },
      addCurrency: (amount: number) => {
        this.currency = Math.max(0, this.currency + amount);
      },
      switchEra: (eraIndex: number) => {
        this.switchEra(eraIndex);
      },
      unlockPlot: (plotId?: string) => {
        const target = plotId
          ? this.world.pads.find((p) => p.config.id === plotId && !p.unlocked)
          : this.world.pads.find((p) => p.visible && !p.unlocked);
        if (!target) return null;
        this.applyPadInvestment(target, target.remainingCost);
        return target.config.id;
      },
      triggerWallNow: () => {
        this.triggerWallEvent();
      },
    };
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new JapanHistoryAutomationGame();
});
