import './style.css';
import * as THREE from 'three';
import { IsoCameraController } from './core/IsoCamera';
import { JuiceSystem } from './core/JuiceSystem';
import { ToonMaterialPalette } from './core/ToonMaterials';
import { JOMON_ERA_CONFIG, TILE_SIZE } from './data/eras';
import { PlayerController } from './entities/Player';
import { VirtualJoystick } from './input/VirtualJoystick';
import { HudController } from './ui/HudController';
import { CurrencySystem } from './world/CurrencySystem';
import { IslandWorld } from './world/IslandWorld';

interface GameDebugBridge {
  getSnapshot: () => {
    currency: number;
    carryCount: number;
    maxCarry: number;
    towerCount: number;
    unlockedPlotCount: number;
    totalPlots: number;
    cameraZoom: number;
    playerX: number;
    playerZ: number;
    visiblePads: { id: string; name: string; worldX: number; worldZ: number; remainingCost: number }[];
  };
}

declare global {
  interface Window {
    __GAME_DEBUG__?: GameDebugBridge;
  }
}

class JapanHistoryAutomationGame {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();

  private readonly palette = new ToonMaterialPalette();
  private readonly isoCamera: IsoCameraController;
  private readonly juice = new JuiceSystem();
  private readonly hud = new HudController();
  private readonly joystick: VirtualJoystick;

  private readonly player: PlayerController;
  private readonly world: IslandWorld;
  private readonly currencySystem: CurrencySystem;

  private currency = 0;
  private deliverCooldown = 0;
  private magnetCooldown = 0;
  private investCooldown = 0;
  private passiveIncomeAccumulator = 0;

  private lastFrameTime = performance.now();
  private elapsedSec = 0;

  // ゼロGC用一時ベクトル
  private readonly tempVecA = new THREE.Vector3();

  constructor() {
    const canvasEl = document.getElementById('game-canvas');
    if (!(canvasEl instanceof HTMLCanvasElement)) {
      throw new Error('#game-canvas が見つかりません');
    }
    this.canvas = canvasEl;

    // モバイル60fps最優先のWebGLRenderer構成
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

    // 明るく爽やかな青空・海背景色
    this.scene.background = new THREE.Color(0x36a8d4);

    // 太陽光＆空の環境光
    const hemiLight = new THREE.HemisphereLight(0xfffbe8, 0x3b8ea5, 0.95);
    this.scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff4d6, 1.35);
    sunLight.position.set(12, 22, 10);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 55;
    const shadowBound = 14;
    sunLight.shadow.camera.left = -shadowBound;
    sunLight.shadow.camera.right = shadowBound;
    sunLight.shadow.camera.top = shadowBound;
    sunLight.shadow.camera.bottom = -shadowBound;
    sunLight.shadow.bias = -0.0008;
    this.scene.add(sunLight);

    this.isoCamera = new IsoCameraController(window.innerWidth / Math.max(1, window.innerHeight));
    this.isoCamera.resize(window.innerWidth, window.innerHeight);

    // プレイヤー・縄文浮島・通貨タワーの初期化
    this.player = new PlayerController(this.palette);
    this.scene.add(this.player.group);
    this.scene.add(this.player.cargoInstancedMesh);

    this.world = new IslandWorld(JOMON_ERA_CONFIG, this.palette);
    this.scene.add(this.world.rootGroup);

    // 通貨タワーは (1, 1) タイル上に配置
    this.currencySystem = new CurrencySystem(this.palette, TILE_SIZE * 1, TILE_SIZE * 1);
    this.scene.add(this.currencySystem.group);

    this.hud.applyEraTheme(JOMON_ERA_CONFIG);

    // 仮想ジョイスティック＆ピンチズーム初期化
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

    // 右下Questボタンタップ時に次の目標ヒントをトースト表示
    const questBtn = document.getElementById('quest-button');
    questBtn?.addEventListener('click', () => {
      this.juice.unlockAudio();
      this.juice.haptic('light');
      this.hud.showTriviaToast(this.computeQuestMessage());
    });

    window.addEventListener('resize', this.handleResize);
    this.syncCameraTerritoryZoom();
    this.exposeDebugBridge();

    requestAnimationFrame(this.loop);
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
    // 1. ジョイスティック入力とプレイヤー移動＋背中スタック慣性計算
    const input = this.joystick.getVector();
    this.player.update(
      dt,
      input.worldX,
      input.worldZ,
      input.magnitude,
      this.world.clampWalkablePosition
    );

    const px = this.player.position.x;
    const pz = this.player.position.z;

    // 2. 水田・果樹での自動収穫判定（熟した作物に近づくと背中に飛び乗る）
    if (!this.player.isFull()) {
      for (let i = 0; i < this.world.crops.length; i++) {
        const crop = this.world.crops[i];
        if (!crop || crop.growth < 0.99) continue;

        const distSq = (px - crop.worldX) ** 2 + (pz - crop.worldZ) ** 2;
        if (distSq <= 0.88 * 0.88) {
          if (this.player.isFull()) break;

          crop.growth = 0;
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

    // 3. 高床倉庫（納品ゾーン）での連続納品 → 立体通貨タワーに米俵が積み上がる
    this.deliverCooldown = Math.max(0, this.deliverCooldown - dt);
    const delivDx = px - this.world.deliveryZonePos.x;
    const delivDz = pz - this.world.deliveryZonePos.z;
    if (delivDx * delivDx + delivDz * delivDz <= 1.08 * 1.08 && this.deliverCooldown <= 0) {
      const val = this.player.popCargo();
      if (val !== null) {
        this.deliverCooldown = 0.075;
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
            this.currencySystem.addTowerBales(val);
          },
        });
      }
    }

    // 4. 立体通貨タワーからのマグネット連続回収（近づくと上から吸い込まれる＋ピッチ上昇SE）
    this.magnetCooldown = Math.max(0, this.magnetCooldown - dt);
    const towerPos = this.currencySystem.getTowerPosition();
    const towerDistSq = (px - towerPos.x) ** 2 + (pz - towerPos.z) ** 2;
    if (
      towerDistSq <= 1.62 * 1.62 &&
      this.currencySystem.getTowerCount() > 0 &&
      this.magnetCooldown <= 0
    ) {
      // タワー残量が多いときは高速連射で一気に吸い込む
      const remaining = this.currencySystem.getTowerCount();
      this.magnetCooldown = remaining > 18 ? 0.025 : 0.048;

      if (this.currencySystem.popOneTowerBale(this.tempVecA)) {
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
            this.currency += 1;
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
          // 高額パッドでもテンポ良く吸い込まれるようチャンク量を自動調整
          const chunk = pad.remainingCost > 25 && this.currency >= 2 ? 2 : 1;
          const spend = Math.min(chunk, this.currency, pad.remainingCost);
          this.currency -= spend;
          this.investCooldown = 0.068;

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
              const unlockedNow = this.world.investIntoPad(pad, spend);
              if (unlockedNow) {
                this.juice.playPlotUnlock();
                this.isoCamera.triggerShake(0.2, 0.26);
                this.syncCameraTerritoryZoom();
                this.hud.showTriviaToast(pad.config.triviaToast);
              }
            },
          });
          break;
        }
      }
    }

    // 6. 解放済み大型施設からの穏やかな自動備蓄ボーナス（通貨タワーへ少しずつ米俵が積まれる）
    let bonusPerSec = 0;
    for (const pad of this.world.pads) {
      if (pad.unlocked && (pad.config.type === 'landmark' || pad.config.type === 'transport')) {
        bonusPerSec += 0.45;
      }
    }
    if (bonusPerSec > 0) {
      this.passiveIncomeAccumulator += bonusPerSec * dt;
      if (this.passiveIncomeAccumulator >= 1) {
        const whole = Math.floor(this.passiveIncomeAccumulator);
        this.passiveIncomeAccumulator -= whole;
        this.currencySystem.addTowerBales(whole);
      }
    }

    // 7. 各サブシステム更新
    this.world.update(dt, this.elapsedSec);
    this.currencySystem.update(dt, this.player.position, this.elapsedSec);
    this.isoCamera.update(dt, this.player.position);

    const { unlockedCount } = this.world.getTerritoryMetrics();
    this.hud.updateStats({
      currency: this.currency,
      carryCount: this.player.getCarryCount(),
      maxCarry: this.player.getMaxCapacity(),
      unlockedCount,
      totalPlots: JOMON_ERA_CONFIG.plots.length,
      questMessage: this.computeQuestMessage(),
    });
  }

  private syncCameraTerritoryZoom(): void {
    const { unlockedCount, maxGridDist } = this.world.getTerritoryMetrics();
    this.isoCamera.updateTerritoryScale(
      JOMON_ERA_CONFIG.cameraBaseZoom,
      unlockedCount,
      maxGridDist
    );
  }

  private computeQuestMessage(): string {
    const { unlockedCount } = this.world.getTerritoryMetrics();
    if (unlockedCount >= JOMON_ERA_CONFIG.plots.length) {
      return '縄文・弥生の全領地を開拓完了！';
    }
    if (this.currency >= 5) {
      return '白い点線の拡張パッドを踏んで領地を広げよう！';
    }
    if (this.currencySystem.getTowerCount() > 0 && this.player.getCarryCount() === 0) {
      return '倉庫横の米俵タワーに近づいてお米を回収しよう！';
    }
    if (this.player.getCarryCount() >= 4) {
      return '右の高床倉庫（納品所）へ稲穂を運ぼう！';
    }
    return '左の水田で稲穂を刈り取って集めよう！';
  }

  private exposeDebugBridge(): void {
    window.__GAME_DEBUG__ = {
      getSnapshot: () => {
        const { unlockedCount } = this.world.getTerritoryMetrics();
        return {
          currency: this.currency,
          carryCount: this.player.getCarryCount(),
          maxCarry: this.player.getMaxCapacity(),
          towerCount: this.currencySystem.getTowerCount(),
          unlockedPlotCount: unlockedCount,
          totalPlots: JOMON_ERA_CONFIG.plots.length,
          cameraZoom: Number(this.isoCamera.getCurrentZoom().toFixed(4)),
          playerX: Number(this.player.position.x.toFixed(2)),
          playerZ: Number(this.player.position.z.toFixed(2)),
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
    };
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new JapanHistoryAutomationGame();
});

