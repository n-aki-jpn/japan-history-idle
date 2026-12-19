import './style.css';
import * as THREE from 'three';
import { AddictionSystem, type GameplayActionKind, type MicroMissionKind } from './core/AddictionSystem';
import { AssetManager } from './core/AssetManager';
import { IsoCameraController } from './core/IsoCamera';
import { JuiceSystem } from './core/JuiceSystem';
import { SaveSystem, type ExtendedSaveData } from './core/SaveSystem';
import { ToonMaterialPalette } from './core/ToonMaterials';
import { ALL_ERAS, TILE_SIZE } from './data/eras';
import { FRONTIER_AREA_COUNT, getResourceAreaHint } from './data/frontier';
import { ITEM_DEFS } from './data/items';
import {
  ALL_POLICY_CARDS,
  type AggregatedPolicyBuffs,
  type PolicyCardDef,
  computePolicyBuffs,
  getPolicyCardById,
  rollPolicyChoices,
} from './data/policies';
import { CAUSAL_TIMELINES, pickQuizForEra } from './data/quizzes';
import {
  type CoreUpgradeId,
  MAX_CORE_UPGRADE_LEVEL,
  getEraCoreUpgradeCap,
  getGatherPowerDamage,
  getGatherSwingSpeedMult,
  getLevelUpVfxSpec,
  getPlayerCarryCapacity,
  getPlayerSpeedBonusPct,
  getStaffCarryCapacity,
  getStaffSpeedMult,
  getUpgradeCost,
} from './data/upgrades';
import { PlayerController } from './entities/Player';
import { VipVisitor } from './entities/VipVisitor';
import { VirtualJoystick } from './input/VirtualJoystick';
import {
  HudController,
  type FrontierHudState,
  type FrontierMissionBannerState,
  type MinimalObjectiveRequirement,
  type UpgradeRowData,
} from './ui/HudController';
import {
  type ActiveIndicatorSnapshot,
  type GuideTarget,
  OffscreenIndicatorController,
} from './ui/OffscreenIndicator';
import { EvolutionDramaModal, type DramaStep } from './ui/EvolutionDramaModal';
import { Phase4UiController } from './ui/Phase4Modals';
import {
  TitleAndWarpScreens,
  type AreaMapRowView,
  type EraWarpCardView,
  type TitleSaveSummary,
} from './ui/TitleAndWarpScreens';
import type {
  EraConfig,
  EraId,
  FrontierChestDef,
  FrontierNodeKind,
  FrontierSaveState,
  FrontierZoneConfig,
  ItemId,
  TargetFps,
} from './types/game';
import {
  AutomationSystem,
  facilityLevelMult,
  managerEffectiveMult,
  type ManagerBadge,
  type WorkerBreakdown,
} from './world/AutomationSystem';
import { CurrencySystem } from './world/CurrencySystem';
import { Era234FieldSystem, type EraPlayerActionTarget, type EraResourceNode } from './world/Era234FieldSystem';
import {
  FrontierSystem,
  type FrontierHarvestableNodeHit,
  type FrontierNearbyVillagerHit,
  type FrontierStateSnapshot,
} from './world/FrontierSystem';
import { GoldenTreasureSystem } from './world/GoldenTreasureSystem';
import { IslandWorld, type ExpansionPadRuntime } from './world/IslandWorld';
import { JomonWildernessSystem, type PlayerActionTarget } from './world/JomonWildernessSystem';
import { LevelUpEffectSystem } from './world/LevelUpEffectSystem';
import type { ProcessorStation } from './world/ProcessorStation';
import { RareEncounterSystem } from './world/RareEncounterSystem';
import type { ToolActionKind } from './world/ToolAction';
import { WallBottleneckSystem } from './world/WallBottleneckSystem';
import { WeatherEventSystem } from './world/WeatherEventSystem';

type ScreenMode = 'title' | 'playing' | 'warp' | 'dialogue';

const ERA_SHORT_NAMES: Record<EraId, string> = {
  jomon: '縄文',
  edo: '江戸',
  meiji: '明治',
  reiwa: '令和',
};

const ERA_WARP_ICONS: Record<EraId, string> = {
  jomon: '🏺',
  edo: '🏯',
  meiji: '🚂',
  reiwa: '🚀',
};

const ERA_WARP_SUBTITLES: Record<EraId, string> = {
  jomon: '狩猟・土器・翡翠をめぐる原始開拓の旅',
  edo: '東海道・宿場町・城下町をつなぐ大冒険',
  meiji: '蒸気機関・赤レンガ・文明開化のフロンティア',
  reiwa: '太陽結晶・AI・量子未来都市の最前線',
};

interface GameDebugBridge {
  getSnapshot: () => {
    screenMode: ScreenMode;
    targetFps: TargetFps;
    debugUnlocked: boolean;
    unlockedEraIndices: number[];
    eraId: string;
    eraIndex: number;
    eraName: string;
    currency: number;
    carryCount: number;
    maxCarry: number;
    carriedItems: ItemId[];
    towerCount: number;
    unlockedPlotCount: number;
    totalPlots: number;
    eraProgress: number;
    cameraZoom: number;
    activeWorkerCount: number;
    workerBreakdown: WorkerBreakdown;
    activeDroneCount: number;
    activeVehicleCount: number;
    activeManagers: ManagerBadge[];
    processors: {
      campfire: { input: number; output: number; processing: boolean } | null;
      sawmill: { input: number; output: number; processing: boolean } | null;
    };
    jomonStats: {
      aliveBoars: number;
      matureTrees: number;
      waitingCustomerOrder: number;
      servedCount: number;
    };
    playerPos: { x: number; z: number };
    playerToolAction: ToolActionKind;
    workerToolActions: {
      axeChopping: number;
      spearHunting: number;
      pickaxeMining: number;
      fishing: number;
      sickleHarvesting: number;
      laserBeaming: number;
    };
    coreUpgradeCap: number;
    eraStations: {
      id: string;
      input: number;
      secondaryInput: number;
      output: number;
      processing: boolean;
    }[];
    shipmentDock: {
      loaded: number;
      capacity: number;
      departed: boolean;
      itemId: ItemId | null;
    } | null;
    era234Nodes: {
      totalNodes: number;
      readyNodes: number;
      damagedNodes: number;
    };
    damagedBoars: number;
    damagedTrees: number;
    fallingTrees: number;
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
    loadedSpriteCount: number;
    feverRemainingSec: number;
    feverMultiplier: number;
    vipActive: boolean;
    playElapsedSec: number;
    vipCooldownRemaining: number;
    vipPos: { x: number; z: number };
    campfireZones: {
      input: { x: number; z: number };
      station: { x: number; z: number };
      output: { x: number; z: number };
    } | null;
    sawmillZones: {
      input: { x: number; z: number };
      station: { x: number; z: number };
      output: { x: number; z: number };
    } | null;
    vendorSpotPos: { x: number; z: number };
    currencyTowerPos: { x: number; z: number };
    unlockedTriviaCount: number;
    highestEraIndex: number;
    soundEnabled: boolean;
    hapticsEnabled: boolean;
    anyPhase4ModalOpen: boolean;
    upgradeLevels: {
      speed: number;
      carry: number;
      gatherPower: number;
      staffAbility: number;
    };
    playerMoveSpeed: number;
    gatherPowerDamage: number;
    staffCarryMax: number;
    staffSpeedMult: number;
    worldScale: number;
    islandBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
    upgradeTentPos: { x: number; z: number };
    offscreenIndicators: ActiveIndicatorSnapshot[];
    upgradeModalOpen: boolean;
    dashReady: boolean;
    dashCooldownSec: number;
    rareActive: boolean;
    rareName: string;
    rareHp: number;
    rarePos: { x: number; z: number } | null;
    activeWeather: string;
    weatherRemainingSec: number;
    selectedPolicies: string[];
    pendingPolicyPicks: number;
    visiblePads: {
      id: string;
      name: string;
      worldX: number;
      worldZ: number;
      remainingCost: number;
      remainingMaterials: Record<string, number>;
    }[];
    frontier: {
      clearedZones: number;
      totalZones: number;
      activeZoneIndex: number | null;
      playerCurrentZone: number;
      playerCurrentArea: number;
      currentZoneName: string;
      activeMissionHasTalked: boolean;
      isEraCompleted: boolean;
      activeGatePos: { x: number; z: number } | null;
      activeBuff: string | null;
    };
  };
  addCurrency: (amount: number) => void;
  switchEra: (eraIndex: number) => void;
  unlockPlot: (plotId?: string) => string | null;
  unlockNextFrontierGate: () => string | null;
  clearCurrentEra: () => void;
  unlockAllEras: () => void;
  openWarpScreen: () => void;
  openActiveVillagerDialogue: () => boolean;
  triggerWallNow: () => void;
  spawnVipNow: () => void;
  triggerDash: () => boolean;
  spawnRareNow: () => void;
  openPolicyModalNow: () => void;
  triggerWeatherNow: () => string;
  simulateOffline: (seconds: number) => void;
  resetSave: () => void;
  teleportPlayer: (x: number, z: number) => void;
  purchaseUpgrade: (id: string) => void;
  testHybridSpriteSwap: (id: string, dataUrl: string) => boolean;
}

declare global {
  interface Window {
    __GAME_DEBUG__?: GameDebugBridge;
  }
}

/** VIP初回出現までの最低経過秒数（基本ループを覚えてから登場させる） */
const VIP_FIRST_MIN_ELAPSED_SEC = 90;
/** VIP再出現クールダウン最小秒数 */
const VIP_COOLDOWN_MIN_SEC = 120;
/** VIP再出現クールダウン最大秒数 */
const VIP_COOLDOWN_MAX_SEC = 180;

const BUILD_MATERIAL_ITEMS = new Set<ItemId>([
  'lumber',
  'roof_tile',
  'brick_steel',
  'precision_unit',
]);
const RAW_SALVAGE_ITEMS = new Set<ItemId>([
  'raw_meat',
  'log',
  'raw_stone',
  'iron_ore',
  'charcoal',
  'cocoon',
  'coal',
  'rare_metal',
  'energy_cell',
  'crop',
]);

class JapanHistoryAutomationGame {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly sunLight: THREE.DirectionalLight;
  private readonly sunLightBaseColor = new THREE.Color(0xfff8e6);

  private readonly isoCamera: IsoCameraController;
  private readonly juice = new JuiceSystem();
  private readonly saveSystem = new SaveSystem();
  private readonly hud: HudController;
  private readonly offscreenIndicators: OffscreenIndicatorController;
  private readonly dramaModal = new EvolutionDramaModal();
  private readonly phase4Ui: Phase4UiController;
  private readonly screens: TitleAndWarpScreens;
  private readonly joystick: VirtualJoystick;
  private readonly addiction = new AddictionSystem();

  private screenMode: ScreenMode = 'title';
  private targetFps: TargetFps = 60;
  private unlockedEraIndices = new Set<number>([0]);
  private pendingOfflineReward: { elapsedSec: number; rewardAmount: number } | null = null;
  private nearbyVillager: FrontierNearbyVillagerHit | null = null;
  private villagerAutoOpenCooldownByZone = new Map<string, number>();
  private gateTalkHintCooldown = 0;

  private currentEraIndex = 0;
  private highestEraIndex = 0;
  private palette: ToonMaterialPalette;
  private assetManager: AssetManager;
  private readonly runtimeTestAssets: { era: EraId; id: string; url: string }[] = [];
  private player: PlayerController;
  private levelUpFx: LevelUpEffectSystem;
  private vipVisitor: VipVisitor;
  private treasureSystem: GoldenTreasureSystem;
  private rareEncounter: RareEncounterSystem;
  private weatherSystem: WeatherEventSystem;
  private world: IslandWorld;
  private frontierSystem: FrontierSystem;
  private jomonSystem: JomonWildernessSystem;
  private era234System: Era234FieldSystem;
  private currencySystem: CurrencySystem;
  private automation: AutomationSystem;
  private wallSystem: WallBottleneckSystem;

  private currency = 0;
  private carryLevel = 1;
  private speedLevel = 1;
  private gatherPowerLevel = 1;
  private staffAbilityLevel = 1;
  private wasOnUpgradeTentPad = false;
  private aiAutoEnabled = false;
  private wallTriggeredInCurrentEra = false;
  private unlockedTriviaIds = new Set<string>();
  private selectedPolicyIds = new Set<string>();
  private pendingPolicyPicks = 0;
  private rareDefeatedCount = 0;
  private frontierSaveState: FrontierSaveState = {};
  private policyBuffs: AggregatedPolicyBuffs = computePolicyBuffs(this.selectedPolicyIds);
  private feverRemainingSec = 0;
  private playElapsedSec = 0;
  private vipCooldownRemaining = 0;
  private lastQuizId: string | null = null;
  private autoSaveTimer = 5;
  private suppressSave = false;

  private magnetCooldown = 0;
  private investCooldown = 0;
  private materialInvestCooldown = 0;
  private frontierGateCurrencyCooldown = 0;
  private frontierGateMaterialCooldown = 0;
  private frontierMissionFocusTimer = 0;
  private stationInteractCooldown = 0;
  private jomonSellCooldown = 0;
  private shipmentLoadCooldown = 0;
  private aiCollectCooldown = 0;
  private aiSpendCooldown = 0;
  private recycleBoxCooldown = 0;
  private upgradeStreakCount = 0;
  private lastUpgradePurchaseTime = 0;

  private lastFrameTime = performance.now();
  private elapsedSec = 0;

  // ゼロGC用一時オブジェクト
  private readonly tempVecA = new THREE.Vector3();
  private readonly tempVecB = new THREE.Vector3();
  private readonly stationInFlightInput = new Map<string, number>();
  private readonly stationInFlightSecondary = new Map<string, number>();
  private readonly managerBadgesScratch: ManagerBadge[] = [];
  private readonly upgradeRowsScratch: UpgradeRowData[] = [];
  private readonly minimalReqsScratch: MinimalObjectiveRequirement[] = [];
  private readonly guideTargetPool: [GuideTarget, GuideTarget] = [
    { id: '', worldX: 0, worldZ: 0, icon: '', label: '', accentColor: '#ffd15c' },
    { id: '', worldX: 0, worldZ: 0, icon: '', label: '', accentColor: '#ffd15c' },
  ];
  private readonly guideTargetsScratch: GuideTarget[] = [];
  private readonly frontierHudScratch: FrontierHudState = {
    currentZoneIndex: 0,
    clearedZones: 0,
    currentZoneName: '拠点エリア',
    nextGateLabel: null,
    activeBuffText: null,
  };
  private readonly frontierMissionBannerScratch: FrontierMissionBannerState = {
    visible: false,
    zoneName: '',
    guideName: '',
    guideLine: '',
    requirements: [],
    rewardText: '',
    readyToClear: false,
  };
  private readonly checkWallBlocked = (x: number, z: number): boolean =>
    this.wallSystem.isBlockingWorkerAt(x, z);
  private readonly checkFrontierWalkable = (wx: number, wz: number): boolean =>
    this.frontierSystem.isPointWalkable(wx, wz);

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

    const hemiLight = new THREE.HemisphereLight(0xfffef5, 0x62cbf0, 1.12);
    this.scene.add(hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff8e6, 1.38);
    this.sunLight.position.set(18, 30, 14);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 110;
    const shadowBound = 36;
    this.sunLight.shadow.camera.left = -shadowBound;
    this.sunLight.shadow.camera.right = shadowBound;
    this.sunLight.shadow.camera.top = shadowBound;
    this.sunLight.shadow.camera.bottom = -shadowBound;
    this.sunLight.shadow.bias = -0.0008;
    this.scene.add(this.sunLight, this.sunLight.target);

    // 立体ポリゴンの側面陰影を引き立てる反対側リムライト（影なし・軽量）
    const rimLight = new THREE.DirectionalLight(0xa8e0ff, 0.52);
    rimLight.position.set(-16, 13, -18);
    this.scene.add(rimLight);

    this.isoCamera = new IsoCameraController(window.innerWidth / Math.max(1, window.innerHeight));
    this.isoCamera.resize(window.innerWidth, window.innerHeight);

    this.offscreenIndicators = new OffscreenIndicatorController();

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
        this.suppressSave = false;
        this.saveGameState();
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
        this.joystick.reset();
        this.phase4Ui.openEncyclopedia(
          ALL_ERAS,
          CAUSAL_TIMELINES,
          this.highestEraIndex,
          this.unlockedTriviaIds,
          this.computeQuestMessage(),
          this.getSelectedPolicyCards()
        );
      },
      onDashTap: () => {
        this.triggerPlayerDash();
      },
      onRecycleCarry: () => {
        this.recycleAllCarriedCargo();
      },
      onToggleOverview: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        const active = this.isoCamera.toggleOverviewMode();
        this.hud.setOverviewActive(active);
      },
      onRotateCamera: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.isoCamera.rotate90();
      },
      onZoomIn: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.isoCamera.applyUserZoomDelta(1.18);
        this.hud.setOverviewActive(false);
      },
      onZoomOut: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.isoCamera.applyUserZoomDelta(0.84);
        this.hud.setOverviewActive(false);
      },
      onFrontierRouteTap: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.frontierMissionFocusTimer = 7.0;
        const gatePos = this.frontierSystem.getActiveGateWorldPos();
        if (!gatePos) {
          this.hud.showTriviaToast('🏆 この時代の全フロンティア区画を開拓済みです！');
        }
      },
      onDebugUnlockFrontier: () => {
        this.juice.unlockAudio();
        this.debugUnlockNextFrontierGate(true);
      },
      onOpenWarpScreen: () => {
        this.openEraWarpScreen();
      },
      onOpenSettings: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.openSettingsModal(true);
      },
      onTalkVillager: () => {
        this.handleTalkVillagerTap();
      },
    });

    this.phase4Ui = new Phase4UiController({
      onOpenEncyclopediaRequest: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.joystick.reset();
        this.phase4Ui.openEncyclopedia(
          ALL_ERAS,
          CAUSAL_TIMELINES,
          this.highestEraIndex,
          this.unlockedTriviaIds,
          this.computeQuestMessage(),
          this.getSelectedPolicyCards()
        );
      },
      onOpenQuizRequest: () => {
        this.juice.unlockAudio();
        this.openVipQuiz();
      },
      onOpenPolicyChoiceRequest: () => {
        this.juice.unlockAudio();
        this.openPolicyChoiceModal(false);
      },
      onOpenSettingsRequest: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.openSettingsModal(this.screenMode === 'playing');
      },
      onToggleSound: () => {
        this.juice.unlockAudio();
        this.juice.setSoundEnabled(!this.juice.isSoundEnabled());
        this.juice.haptic('light');
        this.phase4Ui.syncSettingsToggles(
          this.juice.isSoundEnabled(),
          this.juice.isHapticsEnabled()
        );
        this.suppressSave = false;
        this.saveGameState();
      },
      onToggleHaptics: () => {
        this.juice.unlockAudio();
        this.juice.setHapticsEnabled(!this.juice.isHapticsEnabled());
        this.juice.haptic('light');
        this.phase4Ui.syncSettingsToggles(
          this.juice.isSoundEnabled(),
          this.juice.isHapticsEnabled()
        );
        this.suppressSave = false;
        this.saveGameState();
      },
      onDebugBoostCurrency: () => {
        this.juice.unlockAudio();
        const era = this.getCurrentEra();
        const boost = Math.round(1000 * era.costScale);
        this.currency += boost;
        this.juice.playCurrencyCollect();
        this.suppressSave = false;
        this.saveGameState();
        this.hud.showTriviaToast(
          `💰 資金ブースト +${era.currencyIcon} ${boost.toLocaleString('ja-JP')} ${era.currencyUnit}`
        );
      },
      onDebugTriggerWall: () => {
        this.juice.unlockAudio();
        this.phase4Ui.closeAllModals();
        this.joystick.reset();
        this.triggerWallEvent();
        this.suppressSave = false;
        this.saveGameState();
      },
      onDebugSpawnVip: () => {
        this.juice.unlockAudio();
        this.vipVisitor.spawn();
        this.juice.playVipAppear();
        this.phase4Ui.updateLiveBanners(this.vipVisitor.isActive(), this.feverRemainingSec);
        this.hud.showTriviaToast('👑 VIPが交換所の脇に出現しました！タップでクイズに挑戦！');
      },
      onDebugStartFever: () => {
        this.juice.unlockAudio();
        this.feverRemainingSec = 30;
        this.automation.setFeverMultiplier(3.0);
        this.phase4Ui.updateLiveBanners(this.vipVisitor.isActive(), this.feverRemainingSec);
        this.juice.playQuizCorrect();
        this.hud.showTriviaToast('🔥 3倍フィーバー（30秒）を発動しました！');
      },
      onDebugTriggerRush: () => {
        this.juice.unlockAudio();
        this.phase4Ui.closeAllModals();
        this.joystick.reset();
        this.addiction.forceTriggerRush();
        this.juice.playRushFeverStart();
        this.isoCamera.triggerShake(0.22, 0.3);
        this.levelUpFx.trigger(
          this.player.position.x,
          this.player.position.z,
          '⚡ 歴史ラッシュ ×2!',
          0xffd15c,
          '#fff4a3'
        );
        this.hud.showTriviaToast('⚡ 18コンボ＆歴史ラッシュ（12秒・全会心）が発動しました！');
      },
      onDebugSpawnTreasure: () => {
        this.juice.unlockAudio();
        this.phase4Ui.closeAllModals();
        this.joystick.reset();
        this.treasureSystem.forceSpawnNear(
          this.player.position.x,
          this.player.position.z,
          this.world.clampWalkablePosition,
          this.world.upgradeTentPos
        );
        this.juice.playVipAppear();
        this.hud.showTriviaToast('🎁 黄金のお宝が近くに出現しました！歩いて回収しよう！');
      },
      onDebugSpawnRare: () => {
        this.juice.unlockAudio();
        this.phase4Ui.closeAllModals();
        this.joystick.reset();
        this.rareEncounter.forceSpawnNear(
          this.player.position.x,
          this.player.position.z,
          this.world.clampWalkablePosition,
          this.world.upgradeTentPos
        );
        const info = this.rareEncounter.getActiveInfo();
        this.juice.playRareAppear();
        this.hud.showTriviaToast(
          info
            ? `${info.icon} ${info.label}が出現！ダッシュ体当たりで追いかけよう！`
            : '🐗 レア珍獣が出現しました！'
        );
      },
      onDebugOpenPolicy: () => {
        this.juice.unlockAudio();
        this.openPolicyChoiceModal(true);
      },
      onDebugTriggerWeather: () => {
        this.juice.unlockAudio();
        this.phase4Ui.closeAllModals();
        this.joystick.reset();
        const toast = this.weatherSystem.forceTriggerNext();
        this.juice.playWeatherShift();
        this.hud.showTriviaToast(toast);
      },
      onDebugTestOffline: () => {
        this.juice.unlockAudio();
        this.simulateOffline(3600);
      },
      onDebugSwitchEra: (eraIndex) => {
        this.juice.unlockAudio();
        this.phase4Ui.closeAllModals();
        this.highestEraIndex = Math.max(this.highestEraIndex, eraIndex);
        this.switchEra(eraIndex);
      },
      onDebugResetSave: () => {
        this.juice.unlockAudio();
        this.resetSave();
      },
      onModalClosed: () => {
        this.joystick.reset();
      },
    });

    this.screens = new TitleAndWarpScreens({
      onContinueGame: () => {
        this.juice.unlockAudio();
        this.juice.haptic('medium');
        this.enterPlayingMode();
        this.flushPendingOfflineReward();
      },
      onNewGame: () => {
        this.juice.unlockAudio();
        this.juice.haptic('medium');
        this.pendingOfflineReward = null;
        this.resetSave(false);
        this.enterPlayingMode();
        this.suppressSave = false;
        this.saveGameState();
      },
      onOpenSettingsFromTitle: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.openSettingsModal(false);
      },
      onReturnToTitle: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.returnToTitleScreen();
      },
      onFpsChange: (fps) => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.targetFps = fps;
        this.persistAppSettings();
        this.screens.syncSettingsState({ targetFps: this.targetFps });
        this.screens.showToast(fps === 30 ? '🔋 30 FPS（省電力モード）に変更しました' : '⚡ 60 FPS（標準モード）に変更しました');
      },
      onToggleSound: () => {
        this.juice.unlockAudio();
        this.juice.setSoundEnabled(!this.juice.isSoundEnabled());
        this.juice.haptic('light');
        this.persistAppSettings();
        this.syncAllSettingsUi();
      },
      onToggleHaptics: () => {
        this.juice.unlockAudio();
        this.juice.setHapticsEnabled(!this.juice.isHapticsEnabled());
        this.juice.haptic('light');
        this.persistAppSettings();
        this.syncAllSettingsUi();
      },
      onToggleOverview: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        const active = this.isoCamera.toggleOverviewMode();
        this.hud.setOverviewActive(active);
        this.screens.syncSettingsState({ overviewActive: active });
      },
      onRotateCamera: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.isoCamera.rotate90();
      },
      onZoomIn: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.isoCamera.applyUserZoomDelta(1.18);
        this.hud.setOverviewActive(false);
        this.screens.syncSettingsState({ overviewActive: false });
      },
      onZoomOut: () => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.isoCamera.applyUserZoomDelta(0.84);
        this.hud.setOverviewActive(false);
        this.screens.syncSettingsState({ overviewActive: false });
      },
      onWarpToEra: (eraIndex) => {
        this.juice.unlockAudio();
        this.juice.haptic('medium');
        this.handleWarpToEra(eraIndex);
      },
      onFastTravelArea: (areaIndex) => {
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.handleFastTravelArea(areaIndex);
      },
      onCloseWarpScreen: () => {
        this.enterPlayingMode();
      },
      onCloseSettings: () => {
        this.joystick.reset();
      },
      onDebugUnlocked: () => {
        this.juice.unlockAudio();
        this.juice.haptic('medium');
      },
      onDebugUnlockFrontier: () => {
        this.juice.unlockAudio();
        this.screens.closeSettings(false);
        if (this.screenMode !== 'playing') {
          this.enterPlayingMode();
        }
        this.debugUnlockNextFrontierGate(false);
      },
      onDebugClearCurrentEra: () => {
        this.juice.unlockAudio();
        this.screens.closeSettings(false);
        this.debugClearCurrentEraAllAreas();
      },
      onDebugUnlockAllEras: () => {
        this.juice.unlockAudio();
        this.debugUnlockAllEras();
      },
      onDebugSwitchEra: (eraIndex) => {
        this.juice.unlockAudio();
        this.screens.closeSettings(false);
        this.unlockedEraIndices.add(eraIndex);
        this.highestEraIndex = Math.max(this.highestEraIndex, eraIndex);
        this.switchEra(eraIndex);
        if (this.screenMode !== 'playing') {
          this.enterPlayingMode();
        }
      },
      onDebugAddCurrency: () => {
        this.juice.unlockAudio();
        const era = this.getCurrentEra();
        const boost = Math.round(1000 * era.costScale);
        this.currency += boost;
        this.juice.playCurrencyCollect();
        this.suppressSave = false;
        this.saveGameState();
        this.screens.showToast(
          `💰 資金 +${era.currencyIcon} ${boost.toLocaleString('ja-JP')} ${era.currencyUnit}`
        );
      },
      onDebugSpawnVip: () => {
        this.juice.unlockAudio();
        this.screens.closeSettings(false);
        this.vipVisitor.spawn();
        this.juice.playVipAppear();
        this.phase4Ui.updateLiveBanners(
          this.vipVisitor.isActive(),
          this.feverRemainingSec,
          this.pendingPolicyPicks
        );
        this.screens.showToast('👑 VIPが出現しました！');
      },
      onDebugResetSave: () => {
        this.juice.unlockAudio();
        this.screens.closeSettings(false);
        this.resetSave(true);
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
      onPinchZoom: (scaleFactor) => {
        if (this.screenMode !== 'playing' || this.isAnyOverlayBlocking()) return;
        this.isoCamera.applyUserZoomDelta(scaleFactor);
      },
      onTap: (clientX, clientY) => {
        if (this.screenMode !== 'playing' || this.isAnyOverlayBlocking()) return;
        if (
          this.vipVisitor.isActive() &&
          this.vipVisitor.hitTestScreen(
            clientX,
            clientY,
            this.isoCamera.camera,
            window.innerWidth,
            window.innerHeight
          )
        ) {
          this.juice.unlockAudio();
          this.juice.haptic('light');
          this.openVipQuiz();
        }
      },
    });

    // アプリ設定（FPS・サウンド・振動）を独立ストレージから最優先ロード
    const appSettings = this.saveSystem.loadSettings();
    const hasStandaloneSettings = (() => {
      try {
        return localStorage.getItem('japan_history_settings_v1') !== null;
      } catch {
        return false;
      }
    })();
    this.targetFps = appSettings.targetFps;
    this.juice.setSoundEnabled(appSettings.soundEnabled);
    this.juice.setHapticsEnabled(appSettings.hapticsEnabled);

    // セーブデータ読み込み
    const saved = this.saveSystem.load();
    if (saved) {
      this.currentEraIndex = Math.max(0, Math.min(ALL_ERAS.length - 1, saved.currentEraIndex));
      this.highestEraIndex = Math.max(
        this.currentEraIndex,
        Math.min(ALL_ERAS.length - 1, saved.highestEraIndex)
      );
      this.currency = saved.currency;
      this.carryLevel = Math.max(1, Math.min(MAX_CORE_UPGRADE_LEVEL, saved.playerCarryCapacityLevel));
      this.speedLevel = Math.max(1, Math.min(MAX_CORE_UPGRADE_LEVEL, saved.playerMoveSpeedLevel));
      this.gatherPowerLevel = Math.max(1, Math.min(MAX_CORE_UPGRADE_LEVEL, saved.playerGatherPowerLevel));
      this.staffAbilityLevel = Math.max(1, Math.min(MAX_CORE_UPGRADE_LEVEL, saved.staffAbilityLevel));
      this.aiAutoEnabled = saved.aiAutoUpgradeEnabled;
      this.unlockedTriviaIds = new Set(saved.unlockedTriviaIds);
      if (!hasStandaloneSettings) {
        this.targetFps = saved.targetFps;
        this.juice.setSoundEnabled(saved.soundEnabled);
        this.juice.setHapticsEnabled(saved.hapticsEnabled);
      }
      this.wallTriggeredInCurrentEra =
        saved.wallTriggeredInCurrentEra && this.currentEraIndex < ALL_ERAS.length - 1;
      this.addiction.restoreMissionState(saved.microMissionIndex, saved.microMissionStreak);
      if (saved.selectedPolicyIds) {
        for (const pid of saved.selectedPolicyIds) {
          if (getPolicyCardById(pid)) {
            this.selectedPolicyIds.add(pid);
          }
        }
      }
      if (typeof saved.pendingPolicyPicks === 'number') {
        this.pendingPolicyPicks = Math.max(0, saved.pendingPolicyPicks);
      }
      if (typeof saved.rareDefeatedCount === 'number') {
        this.rareDefeatedCount = Math.max(0, saved.rareDefeatedCount);
      }
      if (saved.frontier) {
        this.frontierSaveState = saved.frontier;
      }
      this.restoreUnlockedErasFromSave();
    }

    // 初期時代（またはセーブ復元先時代）のワールド構築
    const era = this.getCurrentEra();
    this.palette = new ToonMaterialPalette();
    this.assetManager = new AssetManager();
    this.scene.background = new THREE.Color(era.skyColor);
    this.scene.fog = new THREE.FogExp2(era.skyColor, 0.0012);

    this.player = new PlayerController(this.palette, era, this.assetManager);
    this.player.setUpgradeLevels(this.carryLevel, this.speedLevel, this.gatherPowerLevel);
    this.levelUpFx = new LevelUpEffectSystem();
    const initialVipCoords = this.getVipSpawnCoords(era);
    this.vipVisitor = new VipVisitor(
      this.palette,
      initialVipCoords.x,
      initialVipCoords.z,
      era.id,
      this.assetManager
    );
    this.world = new IslandWorld(era, this.palette, this.assetManager);
    this.frontierSystem = new FrontierSystem(era, this.palette);
    this.world.setExtraWalkableCheck(this.checkFrontierWalkable);
    this.jomonSystem = new JomonWildernessSystem(era, this.palette, this.assetManager);
    this.era234System = new Era234FieldSystem(era, this.palette, this.assetManager);
    const towerCoords = this.getCurrencyTowerCoords(era);
    this.currencySystem = new CurrencySystem(
      this.palette,
      era,
      towerCoords.x,
      towerCoords.z,
      this.assetManager
    );
    this.automation = new AutomationSystem(
      era,
      this.palette,
      this.world,
      this.currencySystem,
      this.jomonSystem,
      this.era234System,
      this.assetManager
    );
    this.automation.setStaffUpgradeLevel(this.staffAbilityLevel);
    this.wallSystem = new WallBottleneckSystem(era, this.palette);
    this.treasureSystem = new GoldenTreasureSystem(era, this.palette);
    this.rareEncounter = new RareEncounterSystem(era, this.palette);
    this.weatherSystem = new WeatherEventSystem(era);
    this.recomputePolicyBuffs();

    if (saved) {
      this.world.restoreSavedState(
        new Set(saved.unlockedPlotIds),
        saved.plotRemainingCosts,
        saved.plotLevels,
        saved.plotRemainingMaterials
      );
      this.jomonSystem.syncUnlockedPlots(this.world.pads);
      this.jomonSystem.restoreStationStates(saved.stationStates);
      this.era234System.restoreStationStates(saved.stationStates);
      if (saved.playerCarriedItems && saved.playerCarriedItems.length > 0) {
        this.player.restoreCargoItems(saved.playerCarriedItems, era.starterCropValue);
      }
      if (this.wallTriggeredInCurrentEra && this.currentEraIndex < ALL_ERAS.length - 1) {
        this.wallSystem.activateWall();
        this.dramaModal.showWallBanner(era);
      }
      this.frontierSystem.restoreSaveState(this.frontierSaveState);
      this.automation.computeBuffs();
    }

    const initialSpawn = this.getEraSpawnCoords(era);
    this.player.setPosition(initialSpawn.x, initialSpawn.z);
    this.isoCamera.snapTo(initialSpawn.x, initialSpawn.z);

    this.scene.add(
      this.player.group,
      this.player.cargoGroup,
      this.player.dustGroup,
      this.levelUpFx.group,
      this.vipVisitor.group,
      this.world.rootGroup,
      this.frontierSystem.rootGroup,
      this.jomonSystem.group,
      this.era234System.group,
      this.currencySystem.group,
      this.automation.group,
      this.wallSystem.group,
      this.treasureSystem.group,
      this.rareEncounter.group,
      this.weatherSystem.group
    );
    this.hud.applyEraTheme(era);
    this.phase4Ui.syncSettingsToggles(
      this.juice.isSoundEnabled(),
      this.juice.isHapticsEnabled()
    );

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleActionKeyDown);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('pagehide', this.handlePageHide);
    this.syncCameraTerritoryZoom();
    this.exposeDebugBridge();

    if (saved) {
      this.pendingOfflineReward = this.saveSystem.computeOfflineReward(
        saved,
        Date.now(),
        this.automation.getEstimatedAutoIncomePerSec(),
        era.costScale
      );
    }

    // タイトル画面起動（3Dワールドは背景で穏やかにアイドリング）
    this.screenMode = 'title';
    this.hud.setHudVisible(false);
    this.offscreenIndicators.hideAll();
    this.syncAllSettingsUi();
    this.syncFrontierHud(era, true);
    this.screens.showTitleScreen(this.buildTitleSaveSummary());

    requestAnimationFrame(this.loop);
  }

  private getCurrentEra(): EraConfig {
    return ALL_ERAS[this.currentEraIndex] ?? ALL_ERAS[0]!;
  }

  private getCurrencyTowerCoords(era: EraConfig): { x: number; z: number } {
    const padTile = era.starterTiles.find((t) => t.kind === 'currency_pad');
    const gx = padTile ? padTile.gridX : 1;
    const gy = padTile ? padTile.gridY : 1;
    return { x: gx * TILE_SIZE, z: gy * TILE_SIZE };
  }

  private getEraSpawnCoords(era: EraConfig): { x: number; z: number } {
    return era.id === 'jomon' ? { x: 0.0, z: 2.4 } : { x: 0.0, z: 2.6 };
  }

  /** 動線を邪魔しない脇ポジションへVIPを配置する座標を返す */
  private getVipSpawnCoords(era: EraConfig): { x: number; z: number } {
    if (era.id === 'jomon') return { x: -2.6, z: -5.2 };
    if (era.id === 'edo') return { x: -2.6, z: -7.8 };
    return { x: -5.2, z: -7.8 };
  }

  /** VIP初回出現条件：初回の施設解放または基本強化のいずれかを達成しているか */
  private hasCompletedFirstMilestone(): boolean {
    return (
      this.world.getTerritoryMetrics().unlockedCount > 0 ||
      this.speedLevel > 1 ||
      this.carryLevel > 1 ||
      this.gatherPowerLevel > 1 ||
      this.staffAbilityLevel > 1
    );
  }

  /** VIP 2回目以降の再出現クールダウン（120〜180秒）を抽選 */
  private rollVipCooldownSec(): number {
    return VIP_COOLDOWN_MIN_SEC + Math.random() * (VIP_COOLDOWN_MAX_SEC - VIP_COOLDOWN_MIN_SEC);
  }

  /**
   * 時代進化：旧時代のメッシュ・マテリアル・テクスチャを100% dispose() して
   * 新時代の建物・地形・通貨・衣装へ完全刷新する（旧新を混ぜない）
   */
  public switchEra(nextIndex: number, fromDrama = false, skipSave = false): void {
    const targetEra = ALL_ERAS[nextIndex];
    if (!targetEra) return;

    this.hud.closeUpgradeModal();
    this.hud.updateFrontierMissionBanner(null);
    this.hud.updateTalkButton({ visible: false });
    this.hud.hideEraClearPrompt();
    this.screens.closeDialogue(false);
    this.dramaModal.hideWallBanner();
    this.joystick.reset();

    // 時代移動前に現時代のフロンティア進行を保持（リセット時は skipSave=true かつ事前クリア済み）
    if (!skipSave) {
      this.frontierSaveState = this.frontierSystem.exportSaveState(this.frontierSaveState);
      this.frontierSaveState.unlockedEraIndices = Array.from(this.unlockedEraIndices).sort((a, b) => a - b);
    }

    // 旧時代シーンオブジェクトの取り外しと完全破棄
    this.scene.remove(
      this.player.group,
      this.player.cargoGroup,
      this.player.dustGroup,
      this.levelUpFx.group,
      this.vipVisitor.group,
      this.world.rootGroup,
      this.frontierSystem.rootGroup,
      this.jomonSystem.group,
      this.era234System.group,
      this.currencySystem.group,
      this.automation.group,
      this.wallSystem.group,
      this.treasureSystem.group,
      this.rareEncounter.group,
      this.weatherSystem.group
    );
    this.weatherSystem.dispose();
    this.rareEncounter.dispose();
    this.treasureSystem.dispose();
    this.wallSystem.dispose();
    this.automation.dispose();
    this.era234System.dispose();
    this.jomonSystem.dispose();
    this.frontierSystem.dispose();
    this.world.dispose();
    this.currencySystem.dispose();
    this.vipVisitor.dispose();
    this.levelUpFx.dispose();
    this.player.dispose();
    this.assetManager.dispose();
    this.palette.dispose();
    this.addiction.onEraChanged(targetEra);

    // 新時代構築（キャラ＆スタッフのコア強化レベルは時代を超えて永続引継）
    this.currentEraIndex = nextIndex;
    this.highestEraIndex = Math.max(this.highestEraIndex, nextIndex);
    this.unlockedEraIndices.add(nextIndex);
    this.currency = 0;
    this.wasOnUpgradeTentPad = false;
    this.aiAutoEnabled = false;
    this.wallTriggeredInCurrentEra = false;
    this.vipCooldownRemaining = this.rollVipCooldownSec();
    this.stationInteractCooldown = 0;
    this.jomonSellCooldown = 0;
    this.shipmentLoadCooldown = 0;
    this.materialInvestCooldown = 0;
    this.frontierGateCurrencyCooldown = 0;
    this.frontierGateMaterialCooldown = 0;
    this.frontierMissionFocusTimer = 0;
    this.gateTalkHintCooldown = 0;
    this.nearbyVillager = null;
    this.villagerAutoOpenCooldownByZone.clear();
    this.recycleBoxCooldown = 0;
    this.stationInFlightInput.clear();
    this.stationInFlightSecondary.clear();

    this.palette = new ToonMaterialPalette();
    this.assetManager = new AssetManager();
    for (const entry of this.runtimeTestAssets) {
      this.assetManager.registerRuntimeAsset(entry.era, entry.id, entry.url);
    }
    this.scene.background = new THREE.Color(targetEra.skyColor);
    this.scene.fog = new THREE.FogExp2(targetEra.skyColor, 0.0012);
    this.sunLight.color.copy(this.sunLightBaseColor);
    this.sunLight.intensity = 1.38;

    this.player = new PlayerController(this.palette, targetEra, this.assetManager);
    this.player.setUpgradeLevels(this.carryLevel, this.speedLevel, this.gatherPowerLevel);
    const spawnCoords = this.getEraSpawnCoords(targetEra);
    this.player.setPosition(spawnCoords.x, spawnCoords.z);
    this.isoCamera.snapTo(spawnCoords.x, spawnCoords.z);
    this.levelUpFx = new LevelUpEffectSystem();
    const vipCoords = this.getVipSpawnCoords(targetEra);
    this.vipVisitor = new VipVisitor(
      this.palette,
      vipCoords.x,
      vipCoords.z,
      targetEra.id,
      this.assetManager
    );
    this.world = new IslandWorld(targetEra, this.palette, this.assetManager);
    this.frontierSystem = new FrontierSystem(targetEra, this.palette);
    this.world.setExtraWalkableCheck(this.checkFrontierWalkable);
    this.frontierSystem.restoreSaveState(this.frontierSaveState);
    this.jomonSystem = new JomonWildernessSystem(targetEra, this.palette, this.assetManager);
    this.era234System = new Era234FieldSystem(targetEra, this.palette, this.assetManager);
    const towerCoords = this.getCurrencyTowerCoords(targetEra);
    this.currencySystem = new CurrencySystem(
      this.palette,
      targetEra,
      towerCoords.x,
      towerCoords.z,
      this.assetManager
    );
    this.automation = new AutomationSystem(
      targetEra,
      this.palette,
      this.world,
      this.currencySystem,
      this.jomonSystem,
      this.era234System,
      this.assetManager
    );
    this.automation.setStaffUpgradeLevel(this.staffAbilityLevel);
    this.wallSystem = new WallBottleneckSystem(targetEra, this.palette);
    this.treasureSystem = new GoldenTreasureSystem(targetEra, this.palette);
    this.rareEncounter = new RareEncounterSystem(targetEra, this.palette);
    this.weatherSystem = new WeatherEventSystem(targetEra);
    this.recomputePolicyBuffs();

    this.scene.add(
      this.player.group,
      this.player.cargoGroup,
      this.player.dustGroup,
      this.levelUpFx.group,
      this.vipVisitor.group,
      this.world.rootGroup,
      this.frontierSystem.rootGroup,
      this.jomonSystem.group,
      this.era234System.group,
      this.currencySystem.group,
      this.automation.group,
      this.wallSystem.group,
      this.treasureSystem.group,
      this.rareEncounter.group,
      this.weatherSystem.group
    );

    this.hud.applyEraTheme(targetEra);
    this.hud.playEraFlash();
    this.phase4Ui.syncCurrentEra(this.currentEraIndex);
    this.isoCamera.setOverviewMode(false);
    this.hud.setOverviewActive(false);
    if (!fromDrama) {
      this.juice.playPlotUnlock();
    }
    this.isoCamera.triggerShake(0.24, 0.3);
    this.syncCameraTerritoryZoom();
    this.syncFrontierHud(targetEra, this.screenMode !== 'playing');
    if (this.screenMode === 'playing') {
      this.hud.showTriviaToast(`✨ ${targetEra.name}へ突入！街並み・衣装・冒険エリアが一新されました！`);
    }

    if (!skipSave) {
      this.suppressSave = false;
      this.saveGameState();
    }
  }

  // -------------------------------------------------------------------------
  // 画面モード遷移（タイトル / ゲーム中 / 時代ワープ / 村人会話 / 設定）
  // -------------------------------------------------------------------------
  private isAnyOverlayBlocking(): boolean {
    return (
      this.hud.isUpgradeModalOpen() ||
      this.dramaModal.isOpen() ||
      this.phase4Ui.isAnyModalOpen() ||
      this.screens.isAnyOverlayOpen()
    );
  }

  private restoreUnlockedErasFromSave(): void {
    this.unlockedEraIndices.clear();
    this.unlockedEraIndices.add(0);
    this.unlockedEraIndices.add(this.currentEraIndex);
    if (this.frontierSaveState.unlockedEraIndices) {
      for (const idx of this.frontierSaveState.unlockedEraIndices) {
        if (idx >= 0 && idx < ALL_ERAS.length) {
          this.unlockedEraIndices.add(idx);
        }
      }
    }
    const clearedByEra = this.frontierSaveState.clearedZonesByEra;
    if (clearedByEra) {
      for (let i = 0; i < ALL_ERAS.length - 1; i++) {
        const eraDef = ALL_ERAS[i];
        if (eraDef && (clearedByEra[eraDef.id] ?? 0) >= FRONTIER_AREA_COUNT) {
          this.unlockedEraIndices.add(i + 1);
        }
      }
    }
  }

  private persistAppSettings(): void {
    this.saveSystem.saveSettings({
      targetFps: this.targetFps,
      soundEnabled: this.juice.isSoundEnabled(),
      hapticsEnabled: this.juice.isHapticsEnabled(),
    });
    if (this.saveSystem.hasSavedGame() && !this.suppressSave) {
      this.saveGameState();
    }
  }

  private syncAllSettingsUi(): void {
    this.screens.syncSettingsState({
      targetFps: this.targetFps,
      soundEnabled: this.juice.isSoundEnabled(),
      hapticsEnabled: this.juice.isHapticsEnabled(),
      overviewActive: this.isoCamera.isOverviewMode(),
    });
    this.phase4Ui.syncSettingsToggles(
      this.juice.isSoundEnabled(),
      this.juice.isHapticsEnabled()
    );
  }

  private buildTitleSaveSummary(): TitleSaveSummary {
    const summary = this.saveSystem.getSaveSummary();
    if (!summary) {
      return {
        hasSave: false,
        eraName: ALL_ERAS[0]!.name,
        clearedAreas: 0,
        totalAreas: FRONTIER_AREA_COUNT,
      };
    }
    const eraDef = ALL_ERAS[summary.eraIndex] ?? ALL_ERAS[0]!;
    return {
      hasSave: true,
      eraName: eraDef.name,
      clearedAreas: summary.clearedAreas,
      totalAreas: FRONTIER_AREA_COUNT,
      currentArea: Math.min(FRONTIER_AREA_COUNT, summary.clearedAreas + 1),
      currencyText: `${eraDef.currencyIcon} ${summary.currency.toLocaleString('ja-JP')}${eraDef.currencyUnit}`,
    };
  }

  private enterPlayingMode(): void {
    this.screens.hideTitleScreen();
    this.screens.closeEraWarpScreen(false);
    this.screens.closeSettings(false);
    this.screens.closeDialogue(false);
    this.joystick.reset();
    this.screenMode = 'playing';
    this.hud.setHudVisible(true);
    this.isoCamera.snapTo(this.player.position.x, this.player.position.z);
    this.syncCameraTerritoryZoom();
    this.syncFrontierHud(this.getCurrentEra(), false);
  }

  private flushPendingOfflineReward(): void {
    if (!this.pendingOfflineReward) return;
    const offline = this.pendingOfflineReward;
    this.pendingOfflineReward = null;
    const era = this.getCurrentEra();
    this.joystick.reset();
    this.phase4Ui.openOfflineModal(offline.elapsedSec, offline.rewardAmount, era, () => {
      this.currency += offline.rewardAmount;
      this.juice.playOfflineClaim();
      this.suppressSave = false;
      this.saveGameState();
      this.hud.showTriviaToast(
        `🎁 放置収益 +${era.currencyIcon} ${offline.rewardAmount.toLocaleString('ja-JP')} ${era.currencyUnit} を受け取りました！`
      );
    });
  }

  private returnToTitleScreen(): void {
    if (!this.suppressSave) {
      this.saveGameState();
    }
    this.hud.closeUpgradeModal();
    this.phase4Ui.closeAllModals();
    this.screens.closeEraWarpScreen(false);
    this.screens.closeDialogue(false);
    this.screens.closeSettings(false);
    this.dramaModal.hideWallBanner();
    this.joystick.reset();
    this.offscreenIndicators.hideAll();
    this.hud.setHudVisible(false);
    this.screenMode = 'title';
    this.screens.showTitleScreen(this.buildTitleSaveSummary());
  }

  private openSettingsModal(inGameplay: boolean): void {
    this.joystick.reset();
    this.screens.openSettings({
      targetFps: this.targetFps,
      soundEnabled: this.juice.isSoundEnabled(),
      hapticsEnabled: this.juice.isHapticsEnabled(),
      overviewActive: this.isoCamera.isOverviewMode(),
      inGameplay,
    });
  }

  private openEraWarpScreen(): void {
    this.juice.unlockAudio();
    this.juice.haptic('light');
    this.joystick.reset();
    this.hud.closeUpgradeModal();
    this.phase4Ui.closeAllModals();
    this.screens.closeSettings(false);
    this.screens.closeDialogue(false);
    this.offscreenIndicators.hideAll();
    this.hud.setHudVisible(false);
    this.screenMode = 'warp';

    this.frontierSaveState = this.frontierSystem.exportSaveState(this.frontierSaveState);
    this.frontierSaveState.unlockedEraIndices = Array.from(this.unlockedEraIndices).sort((a, b) => a - b);

    const era = this.getCurrentEra();
    const snap = this.frontierSystem.getStateSnapshot(this.player.position);
    const clearedByEra = this.frontierSaveState.clearedZonesByEra ?? {};

    const eras: EraWarpCardView[] = ALL_ERAS.map((eraDef, idx) => ({
      eraIndex: idx,
      eraId: eraDef.id,
      name: eraDef.name,
      subtitle: ERA_WARP_SUBTITLES[eraDef.id],
      icon: ERA_WARP_ICONS[eraDef.id],
      clearedAreas:
        idx === this.currentEraIndex
          ? snap.clearedZones
          : Math.min(FRONTIER_AREA_COUNT, clearedByEra[eraDef.id] ?? 0),
      totalAreas: FRONTIER_AREA_COUNT,
      unlocked: this.unlockedEraIndices.has(idx),
      isCurrent: idx === this.currentEraIndex,
    }));

    const currentEraAreas: AreaMapRowView[] = snap.areas.map((a) => ({
      areaIndex: a.zoneIndex,
      name: a.name,
      incidentTitle: a.incidentTitle,
      resourceIcon: a.signatureResourceIcon,
      resourceLabel: a.signatureResourceName,
      status: a.cleared ? 'cleared' : a.isActive ? 'active' : 'locked',
      unlocked: a.accessible,
      isPlayerHere: a.zoneIndex === snap.playerCurrentArea,
    }));

    this.screens.openEraWarpScreen({
      currentEraName: era.name,
      eras,
      currentEraAreas,
    });
  }

  private handleWarpToEra(eraIndex: number): void {
    const targetEra = ALL_ERAS[eraIndex];
    if (!targetEra || !this.unlockedEraIndices.has(eraIndex)) return;
    if (eraIndex !== this.currentEraIndex) {
      this.switchEra(eraIndex, false, false);
    }
    this.enterPlayingMode();
    this.hud.showTriviaToast(`🚀 ${targetEra.name}へワープしました！`);
  }

  private handleFastTravelArea(areaIndex: number): void {
    if (!this.frontierSystem.isAreaAccessible(areaIndex)) return;
    const spawn = this.frontierSystem.getAreaSpawnWorldPos(areaIndex);
    this.player.setPosition(spawn.x, spawn.z);
    this.isoCamera.setOverviewMode(false);
    this.isoCamera.snapTo(spawn.x, spawn.z);
    this.enterPlayingMode();
    this.juice.playPlotUnlock();
    const zoneCfg = this.frontierSystem.getAllZoneConfigs().find((z) => z.zoneIndex === areaIndex);
    if (zoneCfg) {
      this.hud.showTriviaToast(`🧭 エリア${areaIndex}「${zoneCfg.name}」へ移動しました！`);
    }
  }

  private formatZoneMissionHint(zone: FrontierZoneConfig): string {
    const era = this.getCurrentEra();
    const parts: string[] = [];
    if (zone.mission.currencyCost > 0) {
      parts.push(`${era.currencyIcon}${zone.mission.currencyCost.toLocaleString('ja-JP')}${era.currencyUnit}`);
    }
    if (zone.mission.materials) {
      for (const req of zone.mission.materials) {
        const def = ITEM_DEFS[req.itemId];
        const hint = req.sourceAreaIndex
          ? `(エリア${req.sourceAreaIndex})`
          : `(${getResourceAreaHint(era.id, req.itemId)})`;
        parts.push(`${def.icon}${def.name}×${req.amount}${hint}`);
      }
    }
    if (parts.length === 0) {
      return `エリア${zone.zoneIndex}の関所へ向かおう`;
    }
    return `エリア${zone.zoneIndex}の関所へ：${parts.join('・')}`;
  }

  private openVillagerDialogue(zone: FrontierZoneConfig): void {
    if (this.screens.isDialogueOpen()) return;
    const snap = this.frontierSystem.getStateSnapshot(this.player.position);
    const areaStatus = snap.areas.find((a) => a.zoneId === zone.id);
    const alreadyTalked = this.frontierSystem.hasTalkedToVillager(zone.id);

    let lines: string[];
    let missionHint: string | undefined;
    let finishButtonLabel: string;

    if (areaStatus?.cleared) {
      lines = [...zone.villager.solvedLines];
      missionHint = '✅ このエリアの出来事は解決済みです';
      finishButtonLabel = '✓ 閉じる';
    } else if (alreadyTalked) {
      lines = [zone.villager.reminderLine];
      missionHint = this.formatZoneMissionHint(zone);
      finishButtonLabel = '✓ わかった！';
    } else {
      lines = [...zone.villager.introLines];
      missionHint = this.formatZoneMissionHint(zone);
      finishButtonLabel = '✓ 任せて！';
    }

    this.joystick.reset();
    this.offscreenIndicators.hideAll();
    this.screenMode = 'dialogue';
    this.juice.unlockAudio();
    this.juice.haptic('light');

    this.screens.openDialogue(
      {
        speakerName: zone.villager.name,
        speakerRole: zone.villager.role,
        speakerIcon: zone.villager.icon,
        incidentTitle: zone.incidentTitle,
        lines,
        missionHint,
        finishButtonLabel,
      },
      () => {
        this.villagerAutoOpenCooldownByZone.set(zone.id, this.elapsedSec + 4.0);
        const newlyTalked = this.frontierSystem.markVillagerTalked(zone.id);
        if (this.screenMode === 'dialogue') {
          this.screenMode = 'playing';
        }
        this.joystick.reset();
        if (newlyTalked) {
          this.juice.playPlotUnlock();
          this.suppressSave = false;
          this.saveGameState();
        }
        this.syncFrontierHud(this.getCurrentEra(), false);
      }
    );
  }

  private handleTalkVillagerTap(): void {
    if (this.screenMode !== 'playing' || this.isAnyOverlayBlocking()) return;
    if (this.nearbyVillager) {
      this.openVillagerDialogue(this.nearbyVillager.zone);
    }
  }

  private debugClearCurrentEraAllAreas(): void {
    const era = this.getCurrentEra();
    this.frontierSystem.forceClearAllZones();
    const nextIdx = this.currentEraIndex + 1;
    const nextEra = ALL_ERAS[nextIdx] ?? null;
    if (nextEra) {
      this.unlockedEraIndices.add(nextIdx);
      this.highestEraIndex = Math.max(this.highestEraIndex, nextIdx);
    }
    this.juice.playJackpot();
    this.juice.haptic('heavy');
    this.isoCamera.triggerShake(0.24, 0.32);
    this.syncCameraTerritoryZoom();
    this.suppressSave = false;
    this.saveGameState();
    this.syncFrontierHud(era, this.screenMode !== 'playing');

    if (nextEra) {
      this.hud.showEraClearPrompt(nextEra.name);
      this.hud.showFrontierDiscoveryBanner(
        `🏆 ${era.name} 9エリア全制覇！`,
        `🗺️ 時代ワープ画面から「${nextEra.name}」へ進めます！`
      );
      this.screens.showToast(`🏆 ${era.name}の全9エリアをクリア！「${nextEra.name}」解放！`);
    } else {
      this.hud.showEraClearPrompt(null);
      this.screens.showToast(`🏆 ${era.name}の全9エリアをクリアしました！`);
    }
  }

  private debugUnlockAllEras(): void {
    for (let i = 0; i < ALL_ERAS.length; i++) {
      this.unlockedEraIndices.add(i);
    }
    this.highestEraIndex = ALL_ERAS.length - 1;
    this.hud.setEraWarpPulse(true);
    this.suppressSave = false;
    this.saveGameState();
    this.screens.showToast('🚀 全4時代の時代ワープを解放しました！');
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
    this.suppressSave = false;
    this.saveGameState();
  }

  private readonly handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.isoCamera.resize(w, h);
  };

  private readonly handleActionKeyDown = (ev: KeyboardEvent): void => {
    if (ev.repeat) return;
    if (ev.code !== 'Space' && ev.code !== 'ShiftLeft' && ev.code !== 'ShiftRight') return;
    if (this.screenMode !== 'playing' || this.isAnyOverlayBlocking()) return;
    if (ev.code === 'Space') {
      ev.preventDefault();
    }
    this.triggerPlayerDash();
  };

  private readonly handleVisibilityChange = (): void => {
    if (
      document.visibilityState === 'hidden' &&
      !this.suppressSave &&
      (this.screenMode !== 'title' || this.saveSystem.hasSavedGame())
    ) {
      this.saveGameState();
    }
  };

  private readonly handlePageHide = (): void => {
    if (!this.suppressSave && (this.screenMode !== 'title' || this.saveSystem.hasSavedGame())) {
      this.saveGameState();
    }
  };

  private readonly loop = (now: number): void => {
    requestAnimationFrame(this.loop);

    const elapsedMs = now - this.lastFrameTime;
    if (this.targetFps === 30 && elapsedMs < 1000 / 31) {
      return;
    }

    const dt = Math.min(0.06, Math.max(0.001, elapsedMs / 1000));
    this.lastFrameTime = now;
    this.elapsedSec += dt;

    if (this.screenMode === 'playing') {
      this.updateGameplay(dt);
    } else {
      this.updateIdleBackground(dt);
    }
    this.renderer.render(this.scene, this.isoCamera.camera);
  };

  /** タイトル画面・ワープ画面・会話モーダル中の背景3Dアイドリング（ゲーム進行は一時停止） */
  private updateIdleBackground(dt: number): void {
    this.offscreenIndicators.hideAll();
    this.world.update(dt * 0.45, this.elapsedSec, this.player.position);
    this.frontierSystem.update(0, this.elapsedSec, this.player.position);
    this.levelUpFx.update(dt, this.player.position);

    if (this.screenMode === 'title') {
      const era = this.getCurrentEra();
      const orbitRadius = Math.hypot(110, 110);
      const orbitAngle = Math.PI * 0.25 + Math.sin(this.elapsedSec * 0.18) * 0.36;
      const lookX = 0;
      const lookZ = -2.2;
      this.isoCamera.camera.position.set(
        lookX + Math.sin(orbitAngle) * orbitRadius,
        89.375,
        lookZ + Math.cos(orbitAngle) * orbitRadius
      );
      this.isoCamera.camera.lookAt(lookX, 0, lookZ);
      const titleZoom = era.cameraBaseZoom * 0.88;
      if (Math.abs(this.isoCamera.camera.zoom - titleZoom) > 0.002) {
        this.isoCamera.camera.zoom = THREE.MathUtils.lerp(this.isoCamera.camera.zoom, titleZoom, Math.min(1, dt * 4));
        this.isoCamera.camera.updateProjectionMatrix();
      }
    }
  }

  private updateGameplay(dt: number): void {
    const era = this.getCurrentEra();
    const anyModalOpen = this.isAnyOverlayBlocking();

    const weatherEvent = this.weatherSystem.update(
      anyModalOpen ? 0 : dt,
      this.elapsedSec,
      this.player.position.x,
      this.player.position.z,
      this.scene,
      this.sunLight
    );
    if (weatherEvent.startedNow && weatherEvent.label) {
      this.juice.playWeatherShift();
      this.hud.showTriviaToast(weatherEvent.label);
    }
    const weatherBuffs = this.weatherSystem.getActiveBuffs();
    const activeFrontierBuff = this.frontierSystem.getStateSnapshot(this.player.position).activeBuff;
    const frontierSpeedMult = activeFrontierBuff?.kind === 'speed' ? 1.35 : 1.0;
    const frontierGatherSwingMult = activeFrontierBuff?.kind === 'gather' ? 1.45 : 1.0;
    const frontierGatherPowerMult = activeFrontierBuff?.kind === 'gather' ? 1.75 : 1.0;
    const frontierIncomeMult = activeFrontierBuff?.kind === 'income' ? 1.6 : 1.0;

    this.addiction.setExternalModifiers({
      rushDurationBonusSec: this.policyBuffs.rushDurationBonusSec,
      comboTimerBonusSec: this.policyBuffs.comboTimerBonusSec,
      rushChargeMult: this.policyBuffs.rushChargeMult,
      rushIncomeBonus: this.policyBuffs.rushIncomeBonus,
      critChanceBonus: this.policyBuffs.critChanceBonus,
      superCritMult: this.policyBuffs.superCritMult,
      weatherRushChargeMult: weatherBuffs.rushChargeMult,
      weatherCritBonus: weatherBuffs.critBonus,
    });
    this.addiction.update(dt);
    this.player.setExternalBoosts(
      this.addiction.getPlayerSpeedMultiplier() *
        this.policyBuffs.playerSpeedMult *
        weatherBuffs.playerSpeedMult *
        frontierSpeedMult,
      this.addiction.getSwingSpeedMultiplier() *
        weatherBuffs.swingSpeedMult *
        frontierGatherSwingMult,
      this.addiction.getAuraIntensity(),
      this.addiction.isRushActive()
    );

    // 1. ジョイスティック入力（モーダル・時代進化ドラマ表示中は移動を止める・3Dカメラ回転に追従）
    const camAz = this.isoCamera.getCurrentAzimuth();
    const input = anyModalOpen
      ? { worldX: 0, worldZ: 0, magnitude: 0, active: false }
      : this.joystick.getVector(camAz);

    let actionTarget: PlayerActionTarget | null = null;
    let era234Target: EraPlayerActionTarget | null = null;
    let frontierNodeTarget: FrontierHarvestableNodeHit | null = null;
    let frontierNodeToolKind: ToolActionKind | null = null;
    if (!anyModalOpen && !this.player.isFull()) {
      if (era.id === 'jomon') {
        actionTarget = this.jomonSystem.findPlayerActionTarget(
          this.player.position.x,
          this.player.position.z
        );
      } else {
        era234Target = this.era234System.findPlayerActionTarget(
          this.player.position.x,
          this.player.position.z
        );
      }
      if (!actionTarget && !era234Target) {
        frontierNodeTarget = this.frontierSystem.findNearestHarvestableNode(
          this.player.position.x,
          this.player.position.z,
          2.25
        );
        if (frontierNodeTarget) {
          frontierNodeToolKind = this.getToolKindForFrontierNode(frontierNodeTarget.kind, era);
        }
      }
    }
    if (actionTarget) {
      this.player.setToolActionTarget(actionTarget.kind, actionTarget.x, actionTarget.z);
    } else if (era234Target) {
      this.player.setToolActionTarget(era234Target.kind, era234Target.x, era234Target.z);
    } else if (frontierNodeTarget && frontierNodeToolKind) {
      this.player.setToolActionTarget(
        frontierNodeToolKind,
        frontierNodeTarget.worldX,
        frontierNodeTarget.worldZ
      );
    } else {
      this.player.clearToolActionTarget();
    }

    this.player.update(
      dt,
      input.worldX,
      input.worldZ,
      input.magnitude,
      this.world.clampWalkablePosition,
      camAz
    );
    if (input.magnitude > 0.12 && this.isoCamera.isOverviewMode()) {
      this.isoCamera.setOverviewMode(false);
      this.hud.setOverviewActive(false);
    }

    const px = this.player.position.x;
    const pz = this.player.position.z;
    this.sunLight.position.set(px + 18, 30, pz + 14);
    this.sunLight.target.position.set(px, 0, pz);
    const hitKind = this.player.consumeToolHit();
    const gatherDmg =
      getGatherPowerDamage(this.gatherPowerLevel) *
      this.policyBuffs.gatherPowerMult *
      frontierGatherPowerMult;
    const combinedRegrowMult = this.world.regrowMult * weatherBuffs.regrowMult;

    // 2.0 フロンティア高価値採取ノードへのToolActionヒット処理
    if (hitKind && frontierNodeTarget && frontierNodeToolKind && hitKind === frontierNodeToolKind) {
      this.awardFrontierNodeHarvest(
        frontierNodeTarget,
        hitKind,
        px,
        pz,
        era,
        false,
        activeFrontierBuff?.kind === 'gather'
      );
    }

    // 2. 収穫・狩猟・伐採・加工・納品/販売ループ（時代1: 縄文2ライン / 時代2〜4: 収穫→納品ハブ）
    if (era.id === 'jomon') {
      this.jomonSystem.setRegrowMult(combinedRegrowMult);
      this.jomonSystem.setProcessSpeedMult(this.automation.buffs.automationSpeedMult);

      // 2a. イノシシ狩猟＆伐採（ToolAction 複数ヒット制・採取パワー反映）
      if (hitKind && actionTarget && hitKind === actionTarget.kind) {
        this.awardJomonTargetResult(actionTarget, px, pz, gatherDmg, era, false);
      }

      // 2b. 加工ステーション（焚き火調理場・製材場）の投入＆受取
      this.stationInteractCooldown = Math.max(0, this.stationInteractCooldown - dt);
      if (this.jomonSystem.campfireStation) {
        this.handleStationInteraction(this.jomonSystem.campfireStation, px, pz);
      }
      if (this.jomonSystem.sawmillStation) {
        this.handleStationInteraction(this.jomonSystem.sawmillStation, px, pz);
      }

      // 2c. 交換所での焼き肉販売 → 顧客へ飛翔 → お米タワー積載
      this.jomonSellCooldown = Math.max(0, this.jomonSellCooldown - dt);
      const sellDx = px - this.jomonSystem.vendorSpotPos.x;
      const sellDz = pz - this.jomonSystem.vendorSpotPos.z;
      if (
        sellDx * sellDx + sellDz * sellDz <= 1.08 * 1.08 &&
        this.jomonSellCooldown <= 0 &&
        this.player.hasCargoItem('cooked_meat')
      ) {
        const served = this.jomonSystem.serveOneCookedMeat();
        if (served) {
          this.jomonSellCooldown = 0.16;
          this.player.popCargoByItem('cooked_meat');
          this.juice.playDeliver();
          this.registerGameplayAction('sell', px, pz, 'sell', 1);
          this.player.getStackTopWorldPosition(this.tempVecA);

          this.currencySystem.spawnFlyingItem({
            kind: 'sheaf',
            itemId: 'cooked_meat',
            startX: this.tempVecA.x,
            startY: this.tempVecA.y + 0.1,
            startZ: this.tempVecA.z,
            endX: served.customerX,
            endY: 0.85,
            endZ: served.customerZ,
            arcHeight: 0.8,
            duration: 0.22,
            onComplete: () => {
              const bales = this.automation.computeDeliveryBales(served.baseCurrencyReward);
              if (bales > 0) {
                const tp = this.currencySystem.getTowerPosition();
                this.currencySystem.spawnFlyingItem({
                  kind: 'bale',
                  startX: served.customerX,
                  startY: 0.9,
                  startZ: served.customerZ,
                  endX: tp.x,
                  endY: this.currencySystem.getTowerTopY(),
                  endZ: tp.z,
                  arcHeight: 1.4,
                  duration: 0.34,
                  onComplete: () => {
                    this.currencySystem.addTowerBales(bales);
                    this.suppressSave = false;
                    this.saveGameState();
                  },
                });
              }
            },
          });
        }
      }
    } else {
      // 時代2〜4: 2ライン経済＋ToolAction採取・2素材合成・販売・大口出荷ループ
      this.era234System.setRegrowMult(combinedRegrowMult);
      this.era234System.setProcessSpeedMult(this.automation.buffs.automationSpeedMult);

      // 2a. 採掘・釣り・刈取・レーザー採取（複数ヒット制・採取パワー反映）
      if (hitKind && era234Target && hitKind === era234Target.kind) {
        this.awardEra234NodeHit(era234Target.node, hitKind, px, pz, gatherDmg, era, false);
      }

      // 2b. 加工ステーション（1素材・2素材合成＆受取）
      this.stationInteractCooldown = Math.max(0, this.stationInteractCooldown - dt);
      for (let i = 0; i < this.era234System.stations.length; i++) {
        const st = this.era234System.stations[i];
        if (st) this.handleStationInteraction(st, px, pz);
      }

      // 2c. 屋台・中央取引所・自販機ストリートでの販売 → 通貨タワー積載
      this.jomonSellCooldown = Math.max(0, this.jomonSellCooldown - dt);
      const vendorPos = this.era234System.vendorSpotPos;
      if (vendorPos && this.jomonSellCooldown <= 0) {
        const sellDx = px - vendorPos.x;
        const sellDz = pz - vendorPos.z;
        if (sellDx * sellDx + sellDz * sellDz <= 1.18 * 1.18) {
          const accepted = this.era234System.vendorAcceptedItems;
          let matchedItem: ItemId | null = null;
          for (let i = 0; i < accepted.length; i++) {
            const cand = accepted[i];
            if (cand && this.player.hasCargoItem(cand)) {
              matchedItem = cand;
              break;
            }
          }
          if (matchedItem) {
            const served = this.era234System.serveVendorItem(matchedItem);
            if (served) {
              this.jomonSellCooldown = 0.15;
              this.player.popCargoByItem(matchedItem);
              this.juice.playDeliver();
              this.registerGameplayAction('sell', px, pz, 'sell', 1);
              this.player.getStackTopWorldPosition(this.tempVecA);

              this.currencySystem.spawnFlyingItem({
                kind: 'sheaf',
                itemId: matchedItem,
                startX: this.tempVecA.x,
                startY: this.tempVecA.y + 0.1,
                startZ: this.tempVecA.z,
                endX: served.targetX,
                endY: 0.85,
                endZ: served.targetZ,
                arcHeight: 0.82,
                duration: 0.22,
                onComplete: () => {
                  const bales = this.automation.computeDeliveryBales(served.baseCurrencyReward);
                  if (bales > 0) {
                    const tp = this.currencySystem.getTowerPosition();
                    this.currencySystem.spawnFlyingItem({
                      kind: 'bale',
                      startX: served.targetX,
                      startY: 0.9,
                      startZ: served.targetZ,
                      endX: tp.x,
                      endY: this.currencySystem.getTowerTopY(),
                      endZ: tp.z,
                      arcHeight: 1.4,
                      duration: 0.34,
                      onComplete: () => {
                        this.currencySystem.addTowerBales(bales);
                        this.suppressSave = false;
                        this.saveGameState();
                      },
                    });
                  }
                },
              });
            }
          }
        }
      }

      // 2d. 大口出荷ドック（北前船・SL貨車・新幹線ターミナル）への積込＆満タン出発ボーナス
      this.shipmentLoadCooldown = Math.max(0, this.shipmentLoadCooldown - dt);
      const dockPos = this.era234System.shipmentDockPos;
      const shipItem = this.era234System.shipmentItemId;
      if (
        dockPos &&
        shipItem &&
        this.shipmentLoadCooldown <= 0 &&
        this.era234System.canLoadShipment() &&
        this.player.hasCargoItem(shipItem)
      ) {
        const dDx = px - dockPos.x;
        const dDz = pz - dockPos.z;
        if (dDx * dDx + dDz * dDz <= 1.35 * 1.35) {
          const loaded = this.era234System.loadShipmentItem();
          if (loaded) {
            this.shipmentLoadCooldown = 0.15;
            this.player.popCargoByItem(shipItem);
            this.juice.playDeliver();
            this.registerGameplayAction('sell', px, pz, 'sell', loaded.departedNow ? 2 : 1);
            this.player.getStackTopWorldPosition(this.tempVecA);
            const eraIdAtLoad = era.id;

            this.currencySystem.spawnFlyingItem({
              kind: 'sheaf',
              itemId: shipItem,
              startX: this.tempVecA.x,
              startY: this.tempVecA.y + 0.12,
              startZ: this.tempVecA.z,
              endX: loaded.vehicleX,
              endY: 0.9,
              endZ: loaded.vehicleZ,
              arcHeight: 1.05,
              duration: 0.24,
              onComplete: () => {
                const tp = this.currencySystem.getTowerPosition();
                const immBales = this.automation.computeDeliveryBales(loaded.baseImmediateReward);
                if (immBales > 0) {
                  this.currencySystem.spawnFlyingItem({
                    kind: 'bale',
                    startX: loaded.vehicleX,
                    startY: 0.95,
                    startZ: loaded.vehicleZ,
                    endX: tp.x,
                    endY: this.currencySystem.getTowerTopY(),
                    endZ: tp.z,
                    arcHeight: 1.45,
                    duration: 0.34,
                    onComplete: () => {
                      this.currencySystem.addTowerBales(immBales);
                      this.suppressSave = false;
                      this.saveGameState();
                    },
                  });
                }

                if (loaded.departedNow) {
                  this.juice.playShipmentDepart();
                  this.isoCamera.triggerShake(0.18, 0.28);
                  const toast =
                    eraIdAtLoad === 'edo'
                      ? '⛵ 北前船が満タンで出航！大口ボーナス獲得！'
                      : eraIdAtLoad === 'meiji'
                        ? '🚂 蒸気機関車が汽笛を鳴らして発車！輸出ボーナス獲得！'
                        : '🚅 新幹線が高速出荷！ビッグボーナス獲得！';
                  this.hud.showTriviaToast(toast);

                  const bonusBales = this.automation.computeDeliveryBales(loaded.departureBonusReward);
                  if (bonusBales > 0) {
                    this.currencySystem.spawnFlyingItem({
                      kind: 'bale',
                      startX: loaded.vehicleX,
                      startY: 1.15,
                      startZ: loaded.vehicleZ,
                      endX: tp.x,
                      endY: this.currencySystem.getTowerTopY() + 0.2,
                      endZ: tp.z,
                      arcHeight: 2.0,
                      duration: 0.42,
                      onComplete: () => {
                        this.currencySystem.addTowerBales(bonusBales);
                        this.suppressSave = false;
                        this.saveGameState();
                      },
                    });
                  }
                }
              },
            });
          }
        }
      }
    }

    // 4. 立体通貨タワーからのマグネット連続回収（残量に応じて高速バッチ吸収）
    this.magnetCooldown = Math.max(0, this.magnetCooldown - dt);
    const towerPos = this.currencySystem.getTowerPosition();
    const towerDistSq = (px - towerPos.x) ** 2 + (pz - towerPos.z) ** 2;
    const magnetRadius =
      2.15 * this.addiction.getMagnetRadiusMultiplier() * this.policyBuffs.dashRadiusMult;
    if (
      towerDistSq <= magnetRadius * magnetRadius &&
      this.currencySystem.getTowerCount() > 0 &&
      this.magnetCooldown <= 0
    ) {
      const remaining = this.currencySystem.getTowerCount();
      this.magnetCooldown = remaining > 20 ? 0.022 : 0.038;
      const batch = Math.max(1, Math.ceil(remaining / 14));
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
          arcHeight: 0.85,
          duration: 0.17,
          onComplete: () => {
            this.currency += popped;
            this.juice.playCurrencyCollect();
            this.registerGameplayAction('collect', this.player.position.x, this.player.position.z, 'earn', popped);
          },
        });
      }
    }

    // 5. ハイブリッド拡張パッド上での並列投入（通貨チャネル＋資材チャネルが同一フレームで同時進行）
    this.investCooldown = Math.max(0, this.investCooldown - dt);
    this.materialInvestCooldown = Math.max(0, this.materialInvestCooldown - dt);
    if (this.investCooldown <= 0 || this.materialInvestCooldown <= 0) {
      for (let i = 0; i < this.world.pads.length; i++) {
        const pad = this.world.pads[i];
        if (!pad || !pad.visible || pad.unlocked) continue;

        if (
          Math.abs(px - pad.worldX) > TILE_SIZE * 0.46 ||
          Math.abs(pz - pad.worldZ) > TILE_SIZE * 0.46
        ) {
          continue;
        }

        // 通貨チャネル
        if (this.investCooldown <= 0) {
          const availCurr = this.world.canReservePadCurrency(pad);
          if (this.currency > 0 && availCurr > 0) {
            const chunk = Math.max(1, Math.ceil(pad.totalCurrencyCost / 16));
            const spend = Math.min(chunk, this.currency, availCurr);
            this.currency -= spend;
            this.world.reservePadCurrency(pad, spend);
            this.investCooldown = 0.064;

            const progressRatio =
              1 - Math.max(0, availCurr - spend) / Math.max(1, pad.totalCurrencyCost);
            this.juice.playPadInvest(progressRatio);

            this.currencySystem.spawnFlyingItem({
              kind: 'bale',
              startX: px,
              startY: 0.78,
              startZ: pz,
              endX: pad.worldX - 0.16,
              endY: -0.24,
              endZ: pad.worldZ,
              arcHeight: 1.45,
              duration: 0.23,
              onComplete: () => {
                this.applyPadCurrencyInvestment(pad, spend);
              },
            });
          }
        }

        // 資材チャネル（独立クールダウン 0.09s）
        if (this.materialInvestCooldown <= 0 && pad.requiredMaterials.length > 0) {
          for (let m = 0; m < pad.requiredMaterials.length; m++) {
            const req = pad.requiredMaterials[m];
            if (!req) continue;
            if (this.world.canReservePadMaterial(pad, req.itemId) <= 0) continue;
            const entry = this.player.popCargoByItem(req.itemId);
            if (!entry) continue;

            this.materialInvestCooldown = 0.09;
            this.world.reservePadMaterial(pad, req.itemId, 1);
            this.juice.playPadInvest(0.65);
            this.player.getStackTopWorldPosition(this.tempVecA);

            this.currencySystem.spawnFlyingItem({
              kind: 'sheaf',
              itemId: req.itemId,
              startX: this.tempVecA.x,
              startY: this.tempVecA.y + 0.1,
              startZ: this.tempVecA.z,
              endX: pad.worldX + 0.16,
              endY: -0.24,
              endZ: pad.worldZ,
              arcHeight: 1.35,
              duration: 0.23,
              onComplete: () => {
                this.applyPadMaterialInvestment(pad, req.itemId, 1);
              },
            });
            break;
          }
        }
        break;
      }
    }

    // 5b. RPGフロンティア村人会話・関所への自動投資・宝箱開封・バフ祠起動
    this.frontierGateCurrencyCooldown = Math.max(0, this.frontierGateCurrencyCooldown - dt);
    this.frontierGateMaterialCooldown = Math.max(0, this.frontierGateMaterialCooldown - dt);
    this.frontierMissionFocusTimer = Math.max(0, this.frontierMissionFocusTimer - dt);
    this.gateTalkHintCooldown = Math.max(0, this.gateTalkHintCooldown - dt);
    if (!anyModalOpen) {
      // 村人NPC接近検知＆「💬 話す」ボタン表示（アクティブ未会話村人は自動で会話モーダル起動）
      const nearbyVillager = this.frontierSystem.findNearbyVillager(px, pz, 2.5);
      this.nearbyVillager = nearbyVillager;
      if (nearbyVillager) {
        this.hud.updateTalkButton({
          visible: true,
          villagerName: nearbyVillager.zone.villager.name,
          icon: nearbyVillager.zone.villager.icon,
          alreadyTalked: nearbyVillager.alreadyTalked,
        });
        const snapForTalk = this.frontierSystem.getStateSnapshot(this.player.position);
        if (
          snapForTalk.activeZone &&
          nearbyVillager.zone.id === snapForTalk.activeZone.id &&
          !nearbyVillager.alreadyTalked
        ) {
          const cooldownUntil = this.villagerAutoOpenCooldownByZone.get(nearbyVillager.zone.id) ?? -999;
          if (this.elapsedSec >= cooldownUntil) {
            this.openVillagerDialogue(nearbyVillager.zone);
            return;
          }
        }
      } else {
        this.hud.updateTalkButton({ visible: false });
      }

      const activeGatePos = this.frontierSystem.getActiveGateWorldPos();
      if (activeGatePos) {
        const gDx = px - activeGatePos.x;
        const gDz = pz - activeGatePos.z;
        if (gDx * gDx + gDz * gDz <= 3.2 * 3.2) {
          const gateZone = activeGatePos.zone;
          const gateZoneId = gateZone.id;
          const gateTargetZ = activeGatePos.z - 0.65;
          const needsVillagerTalk =
            gateZone.mission.requireTalkToVillager &&
            !this.frontierSystem.hasTalkedToVillager(gateZoneId);

          if (needsVillagerTalk) {
            if (this.gateTalkHintCooldown <= 0) {
              this.gateTalkHintCooldown = 4.0;
              this.hud.showTriviaToast(
                `💬 まず「${gateZone.villager.name}」に話しかけて出来事を聞こう！`
              );
            }
          } else {
            // 通貨チャネル
            if (this.frontierGateCurrencyCooldown <= 0) {
              const availCurr = this.frontierSystem.canReserveGateCurrency(gateZoneId);
              if (this.currency > 0 && availCurr > 0) {
                const totalCost = Math.max(1, gateZone.mission.currencyCost);
                const chunk = Math.max(1, Math.ceil(totalCost / 14));
                const spend = Math.min(chunk, this.currency, availCurr);
                this.currency -= spend;
                this.frontierSystem.reserveGateCurrency(gateZoneId, spend);
                this.frontierGateCurrencyCooldown = 0.064;

                const progressRatio = 1 - Math.max(0, availCurr - spend) / totalCost;
                this.juice.playPadInvest(progressRatio);

                this.currencySystem.spawnFlyingItem({
                  kind: 'bale',
                  startX: px,
                  startY: 0.78,
                  startZ: pz,
                  endX: activeGatePos.x - 0.18,
                  endY: 0.52,
                  endZ: gateTargetZ,
                  arcHeight: 1.5,
                  duration: 0.23,
                  onComplete: () => {
                    const unlockedNow = this.frontierSystem.investGateCurrency(gateZoneId, spend);
                    this.handleFrontierGateInvestOutcome(gateZone, unlockedNow);
                  },
                });
              }
            }

            // 資材チャネル
            if (
              this.frontierGateMaterialCooldown <= 0 &&
              gateZone.mission.materials &&
              gateZone.mission.materials.length > 0
            ) {
              for (let m = 0; m < gateZone.mission.materials.length; m++) {
                const req = gateZone.mission.materials[m];
                if (!req) continue;
                if (this.frontierSystem.canReserveGateMaterial(gateZoneId, req.itemId) <= 0) continue;
                const entry = this.player.popCargoByItem(req.itemId);
                if (!entry) continue;

                this.frontierGateMaterialCooldown = 0.09;
                this.frontierSystem.reserveGateMaterial(gateZoneId, req.itemId, 1);
                this.juice.playPadInvest(0.68);
                this.player.getStackTopWorldPosition(this.tempVecA);

                this.currencySystem.spawnFlyingItem({
                  kind: 'sheaf',
                  itemId: req.itemId,
                  startX: this.tempVecA.x,
                  startY: this.tempVecA.y + 0.1,
                  startZ: this.tempVecA.z,
                  endX: activeGatePos.x + 0.18,
                  endY: 0.62,
                  endZ: gateTargetZ,
                  arcHeight: 1.4,
                  duration: 0.23,
                  onComplete: () => {
                    const unlockedNow = this.frontierSystem.investGateMaterial(gateZoneId, req.itemId, 1);
                    this.handleFrontierGateInvestOutcome(gateZone, unlockedNow);
                  },
                });
                break;
              }
            }
          }
        }
      }

      // 解放済み区画の宝箱開封（接近で自動オープン）
      const openedChest = this.frontierSystem.tryOpenNearbyChest(px, pz, 2.15);
      if (openedChest) {
        this.openFrontierChestReward(
          openedChest.chest,
          openedChest.worldX,
          openedChest.worldZ,
          px,
          pz,
          era
        );
      }

      // 解放済み区画のバフ祠起動
      const activatedShrine = this.frontierSystem.tryActivateNearbyShrine(px, pz);
      if (activatedShrine) {
        const buffColor =
          activatedShrine.buffKind === 'speed'
            ? 0x38f2ff
            : activatedShrine.buffKind === 'gather'
              ? 0xffc438
              : 0x52ff8a;
        const buffDesc =
          activatedShrine.buffKind === 'speed'
            ? '移動速度UP'
            : activatedShrine.buffKind === 'gather'
              ? '採取効率＆ドロップUP'
              : '全自動収益UP';
        this.juice.playPolicyPick();
        this.isoCamera.triggerShake(0.14, 0.2);
        this.levelUpFx.trigger(px, pz, `⛩️ ${activatedShrine.label}!`, buffColor, '#fff4a3');
        this.hud.showTriviaToast(
          `⛩️ ${activatedShrine.label}発動！（${activatedShrine.durationSec}秒間・${buffDesc}）`
        );
        this.registerGameplayAction('upgrade', px, pz);
      }
    }

    // 6. 歴史の壁判定＆VIP・フィーバー＆自動化システム＆令和 AI自動経営モード
    const { unlockedCount } = this.world.getTerritoryMetrics();
    const eraProgressRatio = era.plots.length > 0 ? unlockedCount / era.plots.length : 1;
    if (
      !this.wallTriggeredInCurrentEra &&
      this.currentEraIndex < ALL_ERAS.length - 1 &&
      eraProgressRatio >= era.wallEvent.triggerProgressRatio
    ) {
      this.triggerWallEvent();
    }

    this.playElapsedSec += dt;

    if (this.feverRemainingSec > 0) {
      this.feverRemainingSec = Math.max(0, this.feverRemainingSec - dt);
    }
    const baseFeverMult = this.feverRemainingSec > 0 ? 3.0 : 1.0;
    const totalIncomeMult =
      baseFeverMult *
      this.addiction.getComboMultiplier() *
      this.addiction.getRushIncomeMultiplier() *
      this.policyBuffs.incomeMult *
      weatherBuffs.incomeMult *
      frontierIncomeMult;
    this.automation.setFeverMultiplier(totalIncomeMult);

    // VIP出現制御：初回は90秒経過＋初回マイルストーン達成後、2回目以降は120〜180秒間隔
    // 接近自動起動は行わず、VIP本体/吹き出しタップまたはHUD通知ボタンからのみクイズを開く
    if (!this.vipVisitor.isActive() && !anyModalOpen) {
      if (this.vipCooldownRemaining > 0) {
        this.vipCooldownRemaining = Math.max(0, this.vipCooldownRemaining - dt);
      }
      if (
        this.playElapsedSec >= VIP_FIRST_MIN_ELAPSED_SEC &&
        this.hasCompletedFirstMilestone() &&
        this.vipCooldownRemaining <= 0
      ) {
        this.vipVisitor.spawn();
        this.juice.playVipAppear();
      }
    }
    this.vipVisitor.update(dt, this.elapsedSec);
    this.phase4Ui.updateLiveBanners(
      this.vipVisitor.isActive(),
      this.feverRemainingSec,
      this.pendingPolicyPicks
    );

    this.automation.setWallState(this.wallSystem.getEfficiencyMultiplier(), this.checkWallBlocked);
    this.automation.update(dt, this.elapsedSec);
    if (this.aiAutoEnabled && this.automation.isAiAvailable()) {
      this.runAiAutoManagement(dt);
    }

    this.autoSaveTimer -= dt;
    if (this.autoSaveTimer <= 0) {
      this.autoSaveTimer = 5;
      if (!this.suppressSave) {
        this.saveGameState();
      }
    }

    // 7. ワールド・フロンティア・縄文・時代2〜4・ボトルネック・通貨・お宝・リサイクル箱・祝福演出・カメラ・HUD 更新
    this.world.setRecycleHighlight(this.player.isFull());
    this.world.update(dt, this.elapsedSec, this.player.position);
    this.frontierSystem.update(anyModalOpen ? 0 : dt, this.elapsedSec, this.player.position);
    this.jomonSystem.update(dt, this.elapsedSec);
    this.era234System.update(dt, this.elapsedSec);
    this.wallSystem.update(dt, this.elapsedSec);
    this.currencySystem.update(dt, this.player.position, this.elapsedSec);
    this.recycleBoxCooldown = Math.max(0, this.recycleBoxCooldown - dt);
    if (!anyModalOpen && this.player.getCarryCount() > 0 && this.recycleBoxCooldown <= 0) {
      const boxPos = this.world.recycleBoxPos;
      const boxDx = px - boxPos.x;
      const boxDz = pz - boxPos.z;
      if (boxDx * boxDx + boxDz * boxDz <= 1.05 * 1.05) {
        this.player.getStackTopWorldPosition(this.tempVecA);
        const popped = this.player.popCargoEntry();
        if (popped) {
          this.recycleBoxCooldown = 0.09;
          const salvage = this.computeSalvageValueForItem(popped.itemId, era);
          const isLastItem = this.player.getCarryCount() === 0;
          this.juice.playDeliver();
          this.currencySystem.spawnFlyingItem({
            kind: 'sheaf',
            itemId: popped.itemId,
            startX: this.tempVecA.x,
            startY: this.tempVecA.y + 0.08,
            startZ: this.tempVecA.z,
            endX: boxPos.x,
            endY: 0.72,
            endZ: boxPos.z,
            arcHeight: 0.9,
            duration: 0.18,
            onComplete: () => {
              this.currency += salvage;
              this.juice.playCurrencyCollect();
              this.addiction.recordMissionProgress(
                'earn',
                salvage,
                era,
                this.world.getTerritoryMetrics().unlockedCount
              );
              if (isLastItem) {
                this.levelUpFx.spawnPopText(boxPos.x, boxPos.z, '♻️ 換金完了!', '#80ffbf', {
                  followPlayer: false,
                  scaleMult: 0.88,
                });
              }
              this.suppressSave = false;
              this.saveGameState();
            },
          });
        }
      }
    }
    if (!anyModalOpen) {
      const treasureRes = this.treasureSystem.update(
        dt,
        this.elapsedSec,
        px,
        pz,
        this.world.clampWalkablePosition,
        this.world.upgradeTentPos
      );
      if (treasureRes.collected) {
        this.collectGoldenTreasure(treasureRes.x, treasureRes.z, px, pz);
      }

      const rareRes = this.rareEncounter.update(
        dt,
        this.elapsedSec,
        px,
        pz,
        this.world.clampWalkablePosition,
        this.world.upgradeTentPos,
        magnetRadius
      );
      if (rareRes.justSpawned) {
        const info = this.rareEncounter.getActiveInfo();
        this.juice.playRareAppear();
        if (info) {
          this.hud.showTriviaToast(`${info.icon} ${info.label}が出現！ダッシュで追いかけろ！`);
        }
      }
      if (rareRes.collectedTrailCoins > 0) {
        const coinVal = Math.max(3, Math.round(6 * era.costScale * this.policyBuffs.incomeMult));
        const gain = rareRes.collectedTrailCoins * coinVal;
        this.currency += gain;
        this.juice.playCurrencyCollect();
        this.registerGameplayAction('collect', px, pz, 'earn', gain);
      }
      if (rareRes.hit) {
        this.handleRareEncounterOutcome(
          rareRes.hit,
          rareRes.defeated,
          rareRes.x,
          rareRes.z,
          rareRes.remainingHp,
          rareRes.label,
          px,
          pz
        );
      }
    }
    this.levelUpFx.update(dt, this.player.position);
    this.isoCamera.setDashZoomActive(this.player.isDashing());
    this.isoCamera.update(dt, this.player.position);

    // 強化テント パッド踏破トリガー（手前の発光リング中心基準・誤起動防止のヒステリシス付き）
    if (!anyModalOpen) {
      const tentDx = px - this.world.upgradeTentPos.x;
      const tentDz = pz - (this.world.upgradeTentPos.z + 0.54);
      const tentDistSq = tentDx * tentDx + tentDz * tentDz;
      if (tentDistSq <= 0.90 * 0.90 && !this.wasOnUpgradeTentPad) {
        this.wasOnUpgradeTentPad = true;
        this.juice.unlockAudio();
        this.juice.haptic('light');
        this.joystick.reset();
        const openKey = this.buildUpgradeRows(this.upgradeRowsScratch);
        this.hud.openUpgradeModal(this.upgradeRowsScratch, openKey, this.currency);
      } else if (tentDistSq >= 1.35 * 1.35) {
        this.wasOnUpgradeTentPad = false;
      }
    }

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
    this.world.setUpgradeTentAffordable(affordable > 0);

    // 画面外方向ガイドインジケーター（モーダル・進化ドラマ・別画面表示中は非表示）
    const hideGuidesNow = this.screenMode !== 'playing' || this.isAnyOverlayBlocking();
    if (hideGuidesNow) {
      this.offscreenIndicators.hideAll();
    } else {
      this.updateOffscreenGuides(era, px, pz);
    }

    this.automation.collectManagerBadges(this.managerBadgesScratch);
    const nextEra = ALL_ERAS[this.currentEraIndex + 1];
    const topCarriedItem = this.player.getTopCargoItem();
    const carryIconOverride = topCarriedItem ? ITEM_DEFS[topCarriedItem].icon : undefined;

    this.hud.updateStats({
      eraIndex: this.currentEraIndex,
      currency: this.currency,
      incomePerSec: this.automation.getEstimatedAutoIncomePerSec(),
      carryCount: this.player.getCarryCount(),
      maxCarry: this.player.getMaxCapacity(),
      carrySalvageEstimate: this.player.getCarryCount() > 0 ? this.computeCarriedSalvageTotal(era) : 0,
      carryIconOverride,
      unlockedCount,
      totalPlots: era.plots.length,
      questMessage: this.computeQuestMessage(),
      affordableUpgrades: affordable,
      managerBadges: this.managerBadgesScratch,
      aiAvailable: this.automation.isAiAvailable(),
      aiEnabled: this.aiAutoEnabled,
      nextEraName: nextEra ? nextEra.name : null,
      evolveDecisionTitle: nextEra ? era.wallEvent.decisionTitle : null,
      microMission: this.addiction.getMicroMissionSnapshot(era, unlockedCount),
      comboRush: this.addiction.getComboRushSnapshot(),
      dashState: this.player.getDashHudState(),
      weather: this.weatherSystem.getHudSnapshot(),
    });
    this.syncFrontierHud(era, anyModalOpen);
    this.hud.tick(dt);
  }

  /** 加工ステーション（入力ゾーン投入・出力ゾーン受取）とのプレイヤー相互作用 */
  private handleStationInteraction(station: ProcessorStation, px: number, pz: number): void {
    if (this.stationInteractCooldown > 0) return;

    const inPos = station.config.inputZonePos;
    const inDx = px - inPos.x;
    const inDz = pz - inPos.z;
    const inFlight = this.stationInFlightInput.get(station.config.id) ?? 0;

    if (
      inDx * inDx + inDz * inDz <= 1.05 * 1.05 &&
      station.canAcceptInput() &&
      station.getInputCount() + inFlight < station.config.maxInputStack
    ) {
      const entry = this.player.popCargoByItem(station.config.inputItem);
      if (entry) {
        this.stationInteractCooldown = 0.06;
        const stationId = station.config.id;
        this.stationInFlightInput.set(stationId, inFlight + 1);
        this.juice.playDeliver();
        this.registerGameplayAction('process_in', px, pz, 'process', 1);
        this.player.getStackTopWorldPosition(this.tempVecA);
        station.getTopInputWorldPos(this.tempVecB);

        this.currencySystem.spawnFlyingItem({
          kind: 'sheaf',
          itemId: entry.itemId,
          startX: this.tempVecA.x,
          startY: this.tempVecA.y + 0.1,
          startZ: this.tempVecA.z,
          endX: this.tempVecB.x,
          endY: this.tempVecB.y + 0.08,
          endZ: this.tempVecB.z,
          arcHeight: 0.85,
          duration: 0.19,
          onComplete: () => {
            const curFlight = this.stationInFlightInput.get(stationId) ?? 1;
            this.stationInFlightInput.set(stationId, Math.max(0, curFlight - 1));
            station.addInput(1);
            this.suppressSave = false;
            this.saveGameState();
          },
        });
        return;
      }
    }

    // 第2入力ゾーン（2素材合成ステーション用）
    if (
      station.hasSecondaryInput() &&
      station.config.secondaryInputItem &&
      station.config.secondaryInputZonePos
    ) {
      const secPos = station.config.secondaryInputZonePos;
      const secDx = px - secPos.x;
      const secDz = pz - secPos.z;
      const inFlightSec = this.stationInFlightSecondary.get(station.config.id) ?? 0;

      if (
        secDx * secDx + secDz * secDz <= 1.08 * 1.08 &&
        station.canAcceptSecondaryInput() &&
        station.getSecondaryInputCount() + inFlightSec < station.config.maxInputStack
      ) {
        const entry = this.player.popCargoByItem(station.config.secondaryInputItem);
        if (entry) {
          this.stationInteractCooldown = 0.06;
          const stationId = station.config.id;
          this.stationInFlightSecondary.set(stationId, inFlightSec + 1);
          this.juice.playDeliver();
          this.registerGameplayAction('process_in', px, pz, 'process', 1);
          this.player.getStackTopWorldPosition(this.tempVecA);
          station.getTopSecondaryInputWorldPos(this.tempVecB);

          this.currencySystem.spawnFlyingItem({
            kind: 'sheaf',
            itemId: entry.itemId,
            startX: this.tempVecA.x,
            startY: this.tempVecA.y + 0.1,
            startZ: this.tempVecA.z,
            endX: this.tempVecB.x,
            endY: this.tempVecB.y + 0.08,
            endZ: this.tempVecB.z,
            arcHeight: 0.85,
            duration: 0.19,
            onComplete: () => {
              const curFlight = this.stationInFlightSecondary.get(stationId) ?? 1;
              this.stationInFlightSecondary.set(stationId, Math.max(0, curFlight - 1));
              station.addSecondaryInput(1);
              this.suppressSave = false;
              this.saveGameState();
            },
          });
          return;
        }
      }
    }

    const outPos = station.config.outputZonePos;
    const outDx = px - outPos.x;
    const outDz = pz - outPos.z;
    if (outDx * outDx + outDz * outDz <= 0.95 * 0.95 && station.hasOutput()) {
      const outItem = station.config.outputItem;
      const isBuildMat = BUILD_MATERIAL_ITEMS.has(outItem);
      const surplusBuildMat =
        isBuildMat && this.player.countCargoByItem(outItem) >= this.getRemainingVisibleMaterialDemand(outItem);

      if (surplusBuildMat) {
        if (station.popOutput()) {
          this.stationInteractCooldown = 0.14;
          const era = this.getCurrentEra();
          const salvage = this.computeSalvageValueForItem(outItem, era);
          this.currency += salvage;
          this.juice.playCurrencyCollect();
          this.addiction.recordMissionProgress(
            'earn',
            salvage,
            era,
            this.world.getTerritoryMetrics().unlockedCount
          );
          station.getTopOutputWorldPos(this.tempVecB);
          this.currencySystem.spawnFlyingItem({
            kind: 'bale',
            startX: this.tempVecB.x,
            startY: this.tempVecB.y + 0.1,
            startZ: this.tempVecB.z,
            endX: px,
            endY: 0.72,
            endZ: pz,
            trackPlayer: true,
            targetOffsetY: 0.68,
            arcHeight: 0.9,
            duration: 0.19,
          });
          this.levelUpFx.spawnPopText(
            outPos.x,
            outPos.z,
            `♻️ 余剰換金 +${salvage.toLocaleString('ja-JP')}${era.currencyUnit}`,
            '#80ffbf',
            { followPlayer: false, scaleMult: 0.85 }
          );
          this.suppressSave = false;
          this.saveGameState();
        }
      } else if (!this.player.isFull()) {
        if (station.popOutput()) {
          this.stationInteractCooldown = 0.06;
          this.juice.playHarvest();
          this.registerGameplayAction('process_out', px, pz, 'process', 1);
          station.getTopOutputWorldPos(this.tempVecB);
          this.player.pushCargo(4, outItem);
          this.player.getStackTopWorldPosition(this.tempVecA);

          this.currencySystem.spawnFlyingItem({
            kind: 'sheaf',
            itemId: outItem,
            startX: this.tempVecB.x,
            startY: this.tempVecB.y,
            startZ: this.tempVecB.z,
            endX: this.tempVecA.x,
            endY: this.tempVecA.y,
            endZ: this.tempVecA.z,
            trackPlayer: true,
            targetOffsetY: 0.65 + this.player.getCarryCount() * 0.14,
            arcHeight: 0.85,
            duration: 0.19,
          });
        }
      }
    }
  }

  /** パッドへ通貨投入を反映 */
  private applyPadCurrencyInvestment(pad: ExpansionPadRuntime, spend: number, fromAi = false): void {
    const unlockedNow = this.world.investIntoPad(pad, spend);
    this.handlePadInvestOutcome(pad, unlockedNow, fromAi);
  }

  /** パッドへ資材投入を反映 */
  private applyPadMaterialInvestment(pad: ExpansionPadRuntime, itemId: ItemId, amount: number, fromAi = false): void {
    const unlockedNow = this.world.investMaterialIntoPad(pad, itemId, amount);
    this.handlePadInvestOutcome(pad, unlockedNow, fromAi);
  }

  /** パッド投入後のセーブ保存および解放演出・縄文リソース同期 */
  private handlePadInvestOutcome(pad: ExpansionPadRuntime, unlockedNow: boolean, fromAi = false): void {
    if (!fromAi) {
      this.registerGameplayAction(
        unlockedNow ? 'unlock' : 'invest',
        this.player.position.x,
        this.player.position.z,
        'invest',
        1
      );
    }
    if (unlockedNow) {
      this.jomonSystem.syncUnlockedPlots(this.world.pads);
      this.unlockedTriviaIds.add(pad.config.id);
      this.juice.playPlotUnlock();
      this.isoCamera.triggerShake(0.2, 0.26);
      this.syncCameraTerritoryZoom();
      this.hud.showTriviaToast(pad.config.triviaToast);

      if (pad.config.enablesAiAutoMode && !this.aiAutoEnabled) {
        this.aiAutoEnabled = true;
        this.hud.showTriviaToast('🤖 AIコア起動！全自動経営モードが ON になりました！');
      }

      const unlockedTotal = this.world.getTerritoryMetrics().unlockedCount;
      if (unlockedTotal === 1 || unlockedTotal === 3 || unlockedTotal === 5 || unlockedTotal === 8) {
        this.grantPolicyPick();
      }
    }

    this.suppressSave = false;
    this.saveGameState();
  }

  private getSelectedPolicyCards(): PolicyCardDef[] {
    const out: PolicyCardDef[] = [];
    this.selectedPolicyIds.forEach((id) => {
      const card = getPolicyCardById(id);
      if (card) out.push(card);
    });
    return out;
  }

  private recomputePolicyBuffs(): void {
    this.policyBuffs = computePolicyBuffs(this.selectedPolicyIds);
    this.player.setPolicyCarryBonus(this.policyBuffs.extraPlayerCarry);
    this.automation.setPolicyBonuses({
      staffSpeedMult: this.policyBuffs.staffSpeedMult,
      extraStaffCarry: this.policyBuffs.extraStaffCarry,
      automationSpeedMult: this.policyBuffs.processSpeedMult,
    });
    this.automation.computeBuffs();
  }

  private grantPolicyPick(toastText?: string): void {
    if (this.selectedPolicyIds.size + this.pendingPolicyPicks >= ALL_POLICY_CARDS.length) {
      return;
    }
    this.pendingPolicyPicks += 1;
    this.juice.playVipAppear();
    if (toastText) {
      this.hud.showTriviaToast(toastText);
    }
    this.phase4Ui.updateLiveBanners(
      this.vipVisitor.isActive(),
      this.feverRemainingSec,
      this.pendingPolicyPicks
    );
  }

  private openPolicyChoiceModal(fromDebug = false): void {
    if (this.hud.isUpgradeModalOpen() || this.dramaModal.isOpen()) return;
    if (!fromDebug && this.pendingPolicyPicks <= 0) return;

    const era = this.getCurrentEra();
    let choices = rollPolicyChoices(era.id, this.selectedPolicyIds, 3);
    if (choices.length === 0) {
      choices = ALL_POLICY_CARDS.slice(0, 3);
    }

    this.joystick.reset();
    this.phase4Ui.openPolicyModal(choices, era, (card) => {
      this.selectedPolicyIds.add(card.id);
      if (this.pendingPolicyPicks > 0) {
        this.pendingPolicyPicks -= 1;
      }
      this.recomputePolicyBuffs();
      this.juice.playPolicyPick();
      this.isoCamera.triggerShake(0.16, 0.22);
      this.levelUpFx.trigger(
        this.player.position.x,
        this.player.position.z,
        `${card.icon} ${card.title}!`,
        0xc084fc,
        '#ffe8a3'
      );
      this.hud.showTriviaToast(`💡 歴史のひらめき【${card.title}】習得！（${card.effectSummary}）`);
      this.phase4Ui.updateLiveBanners(
        this.vipVisitor.isActive(),
        this.feverRemainingSec,
        this.pendingPolicyPicks
      );
      this.suppressSave = false;
      this.saveGameState();
    });
  }

  /** 疾風ダッシュ＆一括収集衝撃波を発動 */
  private triggerPlayerDash(): boolean {
    if (this.screenMode !== 'playing' || this.isAnyOverlayBlocking()) return false;

    const era = this.getCurrentEra();
    const camAz = this.isoCamera.getCurrentAzimuth();
    const input = this.joystick.getVector(camAz);
    const rushCdFactor = this.addiction.isRushActive() ? 0.55 : 1.0;
    const cooldownSec = 4.5 * this.policyBuffs.dashCooldownMult * rushCdFactor;

    const activated = this.player.triggerDash(
      input.worldX,
      input.worldZ,
      cooldownSec,
      this.policyBuffs.dashRadiusMult
    );
    if (!activated) return false;

    this.juice.unlockAudio();
    this.juice.playDashBurst();
    this.isoCamera.triggerShake(0.11, 0.14);

    const px = this.player.position.x;
    const pz = this.player.position.z;
    const radiusMult = this.policyBuffs.dashRadiusMult;
    const gatherDmg = getGatherPowerDamage(this.gatherPowerLevel) * this.policyBuffs.gatherPowerMult;

    this.registerGameplayAction('dash', px, pz);

    // 1. 周囲の採取対象へ一斉衝撃波ヒット（最大3体）
    const aoeRadius = 2.8 * radiusMult;
    if (era.id === 'jomon') {
      const targets = this.jomonSystem.collectDashTargetsInRadius(px, pz, aoeRadius, 3);
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (t) this.awardJomonTargetResult(t, px, pz, gatherDmg, era, true);
      }
    } else {
      const nodes = this.era234System.collectDashNodesInRadius(px, pz, aoeRadius, 3);
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n) this.awardEra234NodeHit(n, n.toolKind, px, pz, gatherDmg, era, true);
      }
    }
    const dashFrontierNode = this.frontierSystem.findNearestHarvestableNode(px, pz, aoeRadius);
    if (dashFrontierNode) {
      const fTool = this.getToolKindForFrontierNode(dashFrontierNode.kind, era);
      const isGatherBuff = this.frontierSystem.getStateSnapshot(this.player.position).activeBuff?.kind === 'gather';
      this.awardFrontierNodeHarvest(dashFrontierNode, fTool, px, pz, era, true, isGatherBuff);
    }

    // 2. レア珍獣・レアキャラへの体当たり判定
    const rareHit = this.rareEncounter.tryDashHit(px, pz, 3.0 * radiusMult);
    if (rareHit.hit) {
      this.handleRareEncounterOutcome(
        rareHit.hit,
        rareHit.defeated,
        rareHit.x,
        rareHit.z,
        rareHit.remainingHp,
        rareHit.label,
        px,
        pz
      );
    }

    // 3. 広域マグネット吸引（周囲の落下ミニコイン＋通貨タワー1バッチ吸収）
    const vacuumRadius = 5.5 * radiusMult;
    const vacuumCoins = this.rareEncounter.vacuumAllTrailCoins(px, pz, vacuumRadius);
    if (vacuumCoins > 0) {
      const coinVal = Math.max(3, Math.round(6 * era.costScale * this.policyBuffs.incomeMult));
      const gain = vacuumCoins * coinVal;
      this.currency += gain;
      this.juice.playCurrencyCollect();
      this.registerGameplayAction('collect', px, pz, 'earn', gain);
    }

    const towerPos = this.currencySystem.getTowerPosition();
    if (
      this.currencySystem.getTowerCount() > 0 &&
      (px - towerPos.x) ** 2 + (pz - towerPos.z) ** 2 <= vacuumRadius * vacuumRadius
    ) {
      const remaining = this.currencySystem.getTowerCount();
      const batch = Math.max(1, Math.ceil(remaining / 8));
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
          arcHeight: 1.0,
          duration: 0.18,
          onComplete: () => {
            this.currency += popped;
            this.juice.playCurrencyCollect();
            this.registerGameplayAction('collect', this.player.position.x, this.player.position.z, 'earn', popped);
          },
        });
      }
    }

    return true;
  }

  private awardJomonTargetResult(
    actionTarget: PlayerActionTarget,
    px: number,
    pz: number,
    gatherDmg: number,
    era: EraConfig,
    isDashAoE: boolean
  ): void {
    if (actionTarget.kind === 'axe_chop') {
      const res = this.jomonSystem.damageTree(actionTarget.tree, px, pz, gatherDmg);
      if (res.hit) {
        this.juice.playAxeChopHit();
      }
      if (res.felled) {
        this.juice.playTreeFall();
        this.isoCamera.triggerShake(0.08, 0.12);
        this.deliverGatherDrops('log', res.dropCount, 1, res.x, res.z, 0.45, era, px, pz, isDashAoE);
      }
    } else {
      const res = this.jomonSystem.damageBoar(actionTarget.boar, px, pz, gatherDmg);
      if (res.hit) {
        this.juice.playSpearHit();
      }
      if (res.defeated) {
        this.juice.playBoarDefeat();
        this.isoCamera.triggerShake(0.09, 0.12);
        this.deliverGatherDrops(
          'raw_meat',
          res.dropCount,
          res.value,
          res.x,
          res.z,
          0.35,
          era,
          px,
          pz,
          isDashAoE
        );
      }
    }
  }

  private awardEra234NodeHit(
    node: EraResourceNode,
    hitKind: ToolActionKind,
    px: number,
    pz: number,
    gatherDmg: number,
    era: EraConfig,
    isDashAoE: boolean
  ): void {
    const res = this.era234System.damageNode(node, px, pz, gatherDmg);
    if (res.hit) {
      if (hitKind === 'pickaxe_mine') {
        this.juice.playPickaxeHit();
      } else if (hitKind === 'laser_beam') {
        this.juice.playLaserZap();
      } else {
        this.juice.playHarvest();
      }
    }
    if (res.harvested) {
      if (hitKind === 'pickaxe_mine') {
        this.juice.playRockBreak();
        this.isoCamera.triggerShake(0.08, 0.11);
      } else if (hitKind === 'fishing_rod') {
        this.juice.playFishCatch();
      } else if (hitKind === 'laser_beam') {
        this.juice.playCurrencyCollect();
      } else {
        this.juice.playHarvest();
      }
      this.deliverGatherDrops(
        res.itemId,
        res.dropCount,
        res.value,
        res.x,
        res.z,
        0.42,
        era,
        px,
        pz,
        isDashAoE
      );
    }
  }

  private deliverGatherDrops(
    itemId: ItemId,
    baseDropCount: number,
    unitValue: number,
    originX: number,
    originZ: number,
    originY: number,
    era: EraConfig,
    px: number,
    pz: number,
    isDashAoE: boolean
  ): void {
    const totalDrops = this.rollCritDrops(baseDropCount, originX, originZ);
    for (let d = 0; d < totalDrops; d++) {
      if (!this.player.isFull()) {
        this.player.pushCargo(unitValue, itemId);
        this.player.getStackTopWorldPosition(this.tempVecA);
        const offX = (d - (totalDrops - 1) * 0.5) * 0.24;
        const offZ = (d % 2 === 0 ? 1 : -1) * 0.16;
        this.currencySystem.spawnFlyingItem({
          kind: 'sheaf',
          itemId,
          startX: originX + offX,
          startY: originY,
          startZ: originZ + offZ,
          endX: this.tempVecA.x,
          endY: this.tempVecA.y,
          endZ: this.tempVecA.z,
          trackPlayer: true,
          targetOffsetY: 0.65 + this.player.getCarryCount() * 0.14,
          arcHeight: 0.96 + d * 0.12,
          duration: 0.19 + d * 0.03,
        });
      } else if (d >= baseDropCount || isDashAoE) {
        this.grantOverflowCritBonus(era, unitValue);
      }
    }
    this.registerGameplayAction('gather', px, pz, 'gather', 1);
  }

  private handleRareEncounterOutcome(
    hit: boolean,
    defeated: boolean,
    rx: number,
    rz: number,
    remainingHp: number,
    label: string,
    px: number,
    pz: number
  ): void {
    if (!hit) return;
    this.juice.playRareHit(remainingHp);
    if (!defeated) {
      this.isoCamera.triggerShake(0.11, 0.14);
      this.levelUpFx.spawnPopText(rx, rz, `💥 ${label} 残${remainingHp}!`, '#ffe066', {
        followPlayer: false,
        scaleMult: 0.92,
      });
      return;
    }

    const era = this.getCurrentEra();
    const { unlockedCount } = this.world.getTerritoryMetrics();
    const reward = Math.max(
      40,
      Math.round(72 * era.costScale * (1 + unlockedCount * 0.4) * this.policyBuffs.incomeMult)
    );
    this.currency += reward;
    this.rareDefeatedCount += 1;
    this.juice.playJackpot();
    this.isoCamera.triggerShake(0.24, 0.34);
    this.levelUpFx.trigger(
      px,
      pz,
      `🏆 ${label}撃破 +${reward.toLocaleString('ja-JP')}!`,
      0xffd43b,
      '#fff4a3'
    );
    this.spawnCurrencyFountain(rx, rz, px, pz, 12);
    this.registerGameplayAction('rare_defeat', px, pz, 'earn', reward);
    this.grantPolicyPick(`💡 ${label}撃破！歴史のひらめきを獲得！`);
    this.suppressSave = false;
    this.saveGameState();
  }

  private spawnCurrencyFountain(
    startX: number,
    startZ: number,
    endX: number,
    endZ: number,
    count: number
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      this.currencySystem.spawnFlyingItem({
        kind: 'bale',
        startX: startX + Math.cos(angle) * 0.48,
        startY: 0.62,
        startZ: startZ + Math.sin(angle) * 0.48,
        endX,
        endY: 0.75,
        endZ,
        trackPlayer: true,
        targetOffsetY: 0.7,
        arcHeight: 1.45 + (i % 3) * 0.22,
        duration: 0.22 + i * 0.025,
      });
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
    if (this.aiSpendCooldown <= 0) {
      this.aiSpendCooldown = 0.45;

      // 1) 令和のハイテク加工機に精密ユニット在庫があれば、必要とする表示中パッドへ自動投入
      const hightechFab = this.era234System.getStationById('reiwa_hightech_fab');
      if (hightechFab && hightechFab.hasOutput()) {
        for (let i = 0; i < this.world.pads.length; i++) {
          const pad = this.world.pads[i];
          if (!pad || !pad.visible || pad.unlocked) continue;
          if (this.world.canReservePadMaterial(pad, 'precision_unit') <= 0) continue;
          if (hightechFab.popOutput()) {
            this.world.reservePadMaterial(pad, 'precision_unit', 1);
            hightechFab.getTopOutputWorldPos(this.tempVecB);
            this.currencySystem.spawnFlyingItem({
              kind: 'sheaf',
              itemId: 'precision_unit',
              startX: this.tempVecB.x,
              startY: this.tempVecB.y + 0.1,
              startZ: this.tempVecB.z,
              endX: pad.worldX + 0.16,
              endY: -0.24,
              endZ: pad.worldZ,
              arcHeight: 1.7,
              duration: 0.28,
              onComplete: () => {
                this.applyPadMaterialInvestment(pad, 'precision_unit', 1, true);
              },
            });
            break;
          }
        }
      }

      if (this.currency <= 0) return;

      // 2) 最安の解放可能拡張パッドへ通貨を自動投資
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
              if (cheapestPad) this.applyPadCurrencyInvestment(cheapestPad, spend, true);
            },
          });
          return;
        }
      }

      // 3) 最安のアップグレードを自動購入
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
  // 画面外方向ガイドインジケーター構築（ゼロGC）
  // -------------------------------------------------------------------------
  private isPadAffordable(_era: EraConfig, pad: ExpansionPadRuntime): boolean {
    if (this.currency < pad.remainingCost) return false;
    for (let m = 0; m < pad.requiredMaterials.length; m++) {
      const req = pad.requiredMaterials[m];
      if (!req) continue;
      const rem = pad.remainingMaterials[req.itemId] ?? 0;
      if (rem > 0 && this.player.countCargoByItem(req.itemId) < rem) {
        return false;
      }
    }
    return true;
  }

  private setGuideSlot(
    slotIndex: 0 | 1,
    id: string,
    worldX: number,
    worldZ: number,
    icon: string,
    label: string,
    accentColor: string
  ): GuideTarget {
    const t = this.guideTargetPool[slotIndex];
    t.id = id;
    t.worldX = worldX;
    t.worldZ = worldZ;
    t.icon = icon;
    t.label = label;
    t.accentColor = accentColor;
    return t;
  }

  private updateOffscreenGuides(era: EraConfig, px: number, pz: number): void {
    this.guideTargetsScratch.length = 0;

    // RPG 9エリア冒険モードの最優先ガイド：
    // 1) 未会話のアクティブ村人 → 2) 必要資材の採取エリア or アクティブ関所
    const missionTarget = this.frontierSystem.getActiveMissionTargetWorldPos();
    const frontierSnap = this.frontierSystem.getStateSnapshot(this.player.position);
    if (missionTarget) {
      if (missionTarget.kind === 'villager') {
        const villagerGuide = this.setGuideSlot(
          0,
          `guide_villager:${missionTarget.zoneId}`,
          missionTarget.x,
          missionTarget.z,
          '💬',
          missionTarget.label,
          '#ffe066'
        );
        this.guideTargetsScratch.push(villagerGuide);
        this.offscreenIndicators.update(
          this.guideTargetsScratch,
          this.isoCamera.camera,
          this.player.position,
          window.innerWidth,
          window.innerHeight
        );
        return;
      }

      if (missionTarget.kind === 'gate' && frontierSnap.activeGate) {
        const ag = frontierSnap.activeGate;
        let carriesNeededMaterial = false;
        let missingCrossAreaReq: {
          areaIndex: number;
          icon: string;
          label: string;
        } | null = null;

        for (let i = 0; i < ag.requirements.length; i++) {
          const req = ag.requirements[i];
          if (!req || req.itemId === 'currency' || req.remaining <= 0) continue;
          if (this.player.countCargoByItem(req.itemId) > 0) {
            carriesNeededMaterial = true;
          } else if (
            !missingCrossAreaReq &&
            req.sourceAreaIndex !== undefined &&
            req.sourceAreaIndex !== frontierSnap.playerCurrentArea &&
            this.frontierSystem.isAreaAccessible(req.sourceAreaIndex)
          ) {
            missingCrossAreaReq = {
              areaIndex: req.sourceAreaIndex,
              icon: req.icon,
              label: req.label,
            };
          }
        }

        const readyToDeliver =
          ag.readyToClear ||
          this.canPlayerAffordGate(ag) ||
          carriesNeededMaterial ||
          (ag.remainingCurrency > 0 && this.currency >= ag.remainingCurrency);

        if (!readyToDeliver && missingCrossAreaReq) {
          const areaPos = this.frontierSystem.getAreaSpawnWorldPos(missingCrossAreaReq.areaIndex);
          const matGuide = this.setGuideSlot(
            0,
            `guide_res_area:${missingCrossAreaReq.areaIndex}`,
            areaPos.x,
            areaPos.z,
            missingCrossAreaReq.icon,
            `${missingCrossAreaReq.label}(エリア${missingCrossAreaReq.areaIndex})`,
            '#7dd3fc'
          );
          const gateGuide = this.setGuideSlot(
            1,
            `guide_frontier:${missionTarget.zoneId}`,
            missionTarget.x,
            missionTarget.z,
            '⚔️',
            `エリア${missionTarget.zoneIndex}関所`,
            '#ffcf5c'
          );
          this.guideTargetsScratch.push(matGuide, gateGuide);
        } else {
          const gateGuide = this.setGuideSlot(
            0,
            `guide_frontier:${missionTarget.zoneId}`,
            missionTarget.x,
            missionTarget.z,
            readyToDeliver ? '✅' : '⚔️',
            readyToDeliver ? '関所へ納品' : `エリア${missionTarget.zoneIndex}関所`,
            readyToDeliver ? '#6ee787' : '#ffcf5c'
          );
          this.guideTargetsScratch.push(gateGuide);
        }

        this.offscreenIndicators.update(
          this.guideTargetsScratch,
          this.isoCamera.camera,
          this.player.position,
          window.innerWidth,
          window.innerHeight
        );
        return;
      }
    }

    const treasurePos = this.treasureSystem.getActivePosition();
    let nearestVisiblePad: ExpansionPadRuntime | null = null;
    let nearestVisibleDistSq = Infinity;
    let nearestAffordablePad: ExpansionPadRuntime | null = null;
    let nearestAffordableDistSq = Infinity;
    let nearestLumberPad: ExpansionPadRuntime | null = null;
    let nearestLumberDistSq = Infinity;
    let nearestBuildMatPad: ExpansionPadRuntime | null = null;
    let nearestBuildMatDistSq = Infinity;
    const buildMatId = this.era234System.getBuildMaterialItemId();

    for (let i = 0; i < this.world.pads.length; i++) {
      const pad = this.world.pads[i];
      if (!pad || !pad.visible || pad.unlocked) continue;
      const dx = pad.worldX - px;
      const dz = pad.worldZ - pz;
      const distSq = dx * dx + dz * dz;

      if (distSq < nearestVisibleDistSq) {
        nearestVisibleDistSq = distSq;
        nearestVisiblePad = pad;
      }
      if (this.isPadAffordable(era, pad) && distSq < nearestAffordableDistSq) {
        nearestAffordableDistSq = distSq;
        nearestAffordablePad = pad;
      }
      if ((pad.remainingMaterials.lumber ?? 0) > 0 && distSq < nearestLumberDistSq) {
        nearestLumberDistSq = distSq;
        nearestLumberPad = pad;
      }
      if (buildMatId && (pad.remainingMaterials[buildMatId] ?? 0) > 0 && distSq < nearestBuildMatDistSq) {
        nearestBuildMatDistSq = distSq;
        nearestBuildMatPad = pad;
      }
    }

    let primary: GuideTarget | null = null;
    const isJomon = era.id === 'jomon';
    const campfire = this.jomonSystem.campfireStation;
    const sawmill = this.jomonSystem.sawmillStation;
    const rareInfo = this.rareEncounter.getActiveInfo();
    const activeFrontierGate = this.frontierSystem.getActiveGateWorldPos();

    if (activeFrontierGate && this.frontierMissionFocusTimer > 0) {
      primary = this.setGuideSlot(
        0,
        `guide_frontier:${activeFrontierGate.zone.id}`,
        activeFrontierGate.x,
        activeFrontierGate.z,
        '⚔️',
        activeFrontierGate.zone.name,
        '#ffcf5c'
      );
    } else if (rareInfo) {
      primary = this.setGuideSlot(
        0,
        'guide_rare',
        rareInfo.x,
        rareInfo.z,
        rareInfo.icon,
        rareInfo.label,
        '#ffd43b'
      );
    } else if (treasurePos) {
      primary = this.setGuideSlot(
        0,
        'guide_treasure',
        treasurePos.x,
        treasurePos.z,
        '🎁',
        '黄金お宝',
        '#ffd43b'
      );
    } else if (isJomon) {
      if (this.player.hasCargoItem('cooked_meat')) {
        primary = this.setGuideSlot(
          0,
          'guide_vendor',
          this.jomonSystem.vendorSpotPos.x,
          this.jomonSystem.vendorSpotPos.z,
          '🍖',
          '交換所',
          '#ff9f43'
        );
      } else if (this.player.hasCargoItem('raw_meat') && campfire?.canAcceptInput()) {
        primary = this.setGuideSlot(
          0,
          'guide_campfire_in',
          campfire.config.inputZonePos.x,
          campfire.config.inputZonePos.z,
          '🔥',
          '焚き火',
          '#ff6b4a'
        );
      } else if (this.player.hasCargoItem('log') && sawmill?.canAcceptInput()) {
        primary = this.setGuideSlot(
          0,
          'guide_sawmill_in',
          sawmill.config.inputZonePos.x,
          sawmill.config.inputZonePos.z,
          '🪵',
          '製材台',
          '#d9a862'
        );
      } else if (this.player.hasCargoItem('lumber') && nearestLumberPad) {
        primary = this.setGuideSlot(
          0,
          `pad:${nearestLumberPad.config.id}`,
          nearestLumberPad.worldX,
          nearestLumberPad.worldZ,
          '🏗️',
          nearestLumberPad.config.name,
          '#ffd15c'
        );
      } else if (this.player.isFull()) {
        primary = this.setGuideSlot(
          0,
          'guide_recycle',
          this.world.recycleBoxPos.x,
          this.world.recycleBoxPos.z,
          '♻️',
          'リサイクル箱',
          '#52f09a'
        );
      } else if (this.currencySystem.getTowerCount() > 0 && this.player.getCarryCount() === 0) {
        const tp = this.currencySystem.getTowerPosition();
        primary = this.setGuideSlot(
          0,
          'guide_currency',
          tp.x,
          tp.z,
          era.currencyIcon,
          '通貨回収',
          '#ffd15c'
        );
      } else if (nearestAffordablePad) {
        primary = this.setGuideSlot(
          0,
          `pad:${nearestAffordablePad.config.id}`,
          nearestAffordablePad.worldX,
          nearestAffordablePad.worldZ,
          '🔓',
          nearestAffordablePad.config.name,
          '#6ee787'
        );
      } else if (campfire?.hasOutput()) {
        primary = this.setGuideSlot(
          0,
          'guide_campfire_out',
          campfire.config.outputZonePos.x,
          campfire.config.outputZonePos.z,
          '🍖',
          '焚き火受取',
          '#ff9f43'
        );
      } else if (sawmill?.hasOutput()) {
        primary = this.setGuideSlot(
          0,
          'guide_sawmill_out',
          sawmill.config.outputZonePos.x,
          sawmill.config.outputZonePos.z,
          '🧱',
          '木材受取',
          '#e0b060'
        );
      } else if (nearestLumberPad) {
        const fc = this.jomonSystem.getForestZoneCenter();
        primary = this.setGuideSlot(0, 'guide_forest', fc.x, fc.z, '🌲', '伐採の森', '#6ab04c');
      } else {
        const hc = this.jomonSystem.getHuntingZoneCenter();
        primary = this.setGuideSlot(0, 'guide_hunting', hc.x, hc.z, '🐗', '狩猟草原', '#ff7b47');
      }
    } else {
      // 時代2〜4（江戸・明治・令和）：2ライン＋大口出荷オフスクリーンガイド
      const shipItem = this.era234System.shipmentItemId;
      const dockPos = this.era234System.shipmentDockPos;
      const vendorPos = this.era234System.vendorSpotPos;

      if (buildMatId && this.player.hasCargoItem(buildMatId) && nearestBuildMatPad) {
        primary = this.setGuideSlot(
          0,
          `pad:${nearestBuildMatPad.config.id}`,
          nearestBuildMatPad.worldX,
          nearestBuildMatPad.worldZ,
          '🏗️',
          nearestBuildMatPad.config.name,
          '#ffd15c'
        );
      } else if (
        shipItem &&
        dockPos &&
        this.era234System.canLoadShipment() &&
        this.player.hasCargoItem(shipItem)
      ) {
        const shipIcon = era.id === 'edo' ? '⛵' : era.id === 'meiji' ? '🚂' : '🚅';
        const shipLabel = era.id === 'edo' ? '北前船積込' : era.id === 'meiji' ? 'SL貨車積込' : '新幹線出荷';
        primary = this.setGuideSlot(0, 'guide_shipment', dockPos.x, dockPos.z, shipIcon, shipLabel, '#5ce1ff');
      } else if (
        era.id === 'reiwa' &&
        this.player.hasCargoItem('ai_chip') &&
        this.era234System.getStationById('reiwa_robot_line')?.canAcceptInput()
      ) {
        const robotSt = this.era234System.getStationById('reiwa_robot_line')!;
        primary = this.setGuideSlot(
          0,
          'guide_robot_in',
          robotSt.config.inputZonePos.x,
          robotSt.config.inputZonePos.z,
          '🤖',
          'ロボ組立',
          '#5ce1ff'
        );
      } else if (vendorPos) {
        // 販売可能アイテムを所持していれば屋台・取引所・自販機へ誘導
        const accepted = this.era234System.vendorAcceptedItems;
        for (let i = 0; i < accepted.length; i++) {
          const item = accepted[i];
          if (item && this.player.hasCargoItem(item)) {
            const vIcon = era.id === 'edo' ? '🍣' : era.id === 'meiji' ? '🏛️' : '🥤';
            const vLabel = era.id === 'edo' ? '寿司屋台' : era.id === 'meiji' ? '中央取引所' : '自販機通り';
            primary = this.setGuideSlot(0, 'guide_vendor', vendorPos.x, vendorPos.z, vIcon, vLabel, '#ff9f43');
            break;
          }
        }
      }

      // 所持中の原材料に対応する加工ステーション入力ゾーンへ誘導
      if (!primary) {
        const stations = this.era234System.stations;
        for (let i = 0; i < stations.length; i++) {
          const st = stations[i];
          if (!st) continue;
          if (this.player.hasCargoItem(st.config.inputItem) && st.canAcceptInput()) {
            primary = this.setGuideSlot(
              0,
              `guide_st_in:${st.config.id}`,
              st.config.inputZonePos.x,
              st.config.inputZonePos.z,
              ITEM_DEFS[st.config.inputItem].icon,
              st.config.name,
              '#4fc3f7'
            );
            break;
          }
          if (
            st.hasSecondaryInput() &&
            st.config.secondaryInputItem &&
            st.config.secondaryInputZonePos &&
            this.player.hasCargoItem(st.config.secondaryInputItem) &&
            st.canAcceptSecondaryInput()
          ) {
            primary = this.setGuideSlot(
              0,
              `guide_st_sec:${st.config.id}`,
              st.config.secondaryInputZonePos.x,
              st.config.secondaryInputZonePos.z,
              ITEM_DEFS[st.config.secondaryInputItem].icon,
              st.config.name,
              '#ffab40'
            );
            break;
          }
        }
      }

      if (!primary && this.currencySystem.getTowerCount() > 0 && this.player.getCarryCount() === 0) {
        const tp = this.currencySystem.getTowerPosition();
        primary = this.setGuideSlot(0, 'guide_currency', tp.x, tp.z, era.currencyIcon, '通貨回収', '#ffd15c');
      } else if (!primary && nearestAffordablePad) {
        primary = this.setGuideSlot(
          0,
          `pad:${nearestAffordablePad.config.id}`,
          nearestAffordablePad.worldX,
          nearestAffordablePad.worldZ,
          '🔓',
          nearestAffordablePad.config.name,
          '#6ee787'
        );
      } else if (!primary) {
        // 加工済み完成品が溜まっていれば受取ゾーンへ誘導
        const stations = this.era234System.stations;
        for (let i = 0; i < stations.length; i++) {
          const st = stations[i];
          if (st && st.hasOutput()) {
            primary = this.setGuideSlot(
              0,
              `guide_st_out:${st.config.id}`,
              st.config.outputZonePos.x,
              st.config.outputZonePos.z,
              ITEM_DEFS[st.config.outputItem].icon,
              `${ITEM_DEFS[st.config.outputItem].name}受取`,
              '#69f08c'
            );
            break;
          }
        }
      }

      if (!primary) {
        if (this.player.isFull()) {
          primary = this.setGuideSlot(
            0,
            'guide_recycle',
            this.world.recycleBoxPos.x,
            this.world.recycleBoxPos.z,
            '♻️',
            'リサイクル箱',
            '#52f09a'
          );
        } else {
          const zones = this.era234System.getZoneCenters();
          if (nearestBuildMatPad && this.currency >= nearestBuildMatPad.remainingCost) {
            primary = this.setGuideSlot(
              0,
              'guide_build_gather',
              zones.buildGather.x,
              zones.buildGather.z,
              zones.buildGather.icon,
              zones.buildGather.label,
              '#6ee787'
            );
          } else {
            primary = this.setGuideSlot(
              0,
              'guide_primary_gather',
              zones.primaryGather.x,
              zones.primaryGather.z,
              zones.primaryGather.icon,
              zones.primaryGather.label,
              '#7dd3fc'
            );
          }
        }
      }
    }

    if (primary) {
      this.guideTargetsScratch.push(primary);
    }

    const secondaryPad = nearestAffordablePad ?? nearestVisiblePad;
    if (!secondaryPad && activeFrontierGate && !this.player.isFull()) {
      // 拠点の全拡張パッドを解放済みなら北の未解放関所を主ターゲットに誘導
      if (!primary || (primary.id !== 'guide_rare' && primary.id !== 'guide_treasure' && primary.id !== 'guide_currency')) {
        primary = this.setGuideSlot(
          0,
          `guide_frontier:${activeFrontierGate.zone.id}`,
          activeFrontierGate.x,
          activeFrontierGate.z,
          '⚔️',
          activeFrontierGate.zone.name,
          '#ffcf5c'
        );
        this.guideTargetsScratch.length = 0;
        this.guideTargetsScratch.push(primary);
      }
    } else if (secondaryPad) {
      const secId = `pad:${secondaryPad.config.id}`;
      if (!primary || primary.id !== secId) {
        const isAff = secondaryPad === nearestAffordablePad;
        const sec = this.setGuideSlot(
          1,
          secId,
          secondaryPad.worldX,
          secondaryPad.worldZ,
          isAff ? '🔓' : '🔒',
          secondaryPad.config.name,
          isAff ? '#6ee787' : '#9be7ff'
        );
        this.guideTargetsScratch.push(sec);
      }
    } else if (activeFrontierGate) {
      const gateId = `guide_frontier:${activeFrontierGate.zone.id}`;
      if (!primary || primary.id !== gateId) {
        const sec = this.setGuideSlot(
          1,
          gateId,
          activeFrontierGate.x,
          activeFrontierGate.z,
          '⚔️',
          activeFrontierGate.zone.name,
          '#ffcf5c'
        );
        this.guideTargetsScratch.push(sec);
      }
    }

    this.offscreenIndicators.update(
      this.guideTargetsScratch,
      this.isoCamera.camera,
      this.player.position,
      window.innerWidth,
      window.innerHeight
    );
  }

  // -------------------------------------------------------------------------
  // アップグレード価格・購入ロジック
  // -------------------------------------------------------------------------
  private getCoreUpgradeCost(id: CoreUpgradeId, currentLevel: number): number {
    const era = this.getCurrentEra();
    return Math.round(getUpgradeCost(id, currentLevel) * era.costScale);
  }

  private getPlotUpgradeCost(pad: ExpansionPadRuntime): number {
    const base = pad.config.upgradeBaseCost ?? Math.max(5, Math.round(pad.config.unlockCost * 0.75));
    return Math.round(base * Math.pow(1.6, pad.level - 1));
  }

  private buildUpgradeRows(out: UpgradeRowData[]): string {
    out.length = 0;
    const era = this.getCurrentEra();
    const eraCap = getEraCoreUpgradeCap(this.currentEraIndex);
    let key = `${era.id}|cap${eraCap}|s${this.speedLevel}|c${this.carryLevel}|g${this.gatherPowerLevel}|st${this.staffAbilityLevel}`;

    out.push({
      id: 'player_speed',
      section: 'player',
      icon: '🏃',
      title: '移動スピード',
      effectText: `速度 +${getPlayerSpeedBonusPct(this.speedLevel)}% → +${getPlayerSpeedBonusPct(this.speedLevel + 1)}%`,
      level: this.speedLevel,
      maxLevel: eraCap,
      cost: this.getCoreUpgradeCost('player_speed', this.speedLevel),
    });

    out.push({
      id: 'player_carry',
      section: 'player',
      icon: '🎒',
      title: '持てる数（積載量）',
      effectText: `最大積載 ${getPlayerCarryCapacity(this.carryLevel)}個 → ${getPlayerCarryCapacity(this.carryLevel + 1)}個`,
      level: this.carryLevel,
      maxLevel: eraCap,
      cost: this.getCoreUpgradeCost('player_carry', this.carryLevel),
    });

    out.push({
      id: 'player_gather_power',
      section: 'player',
      icon: '🪓',
      title: '採取パワー（道具強化）',
      effectText: `威力 ${getGatherPowerDamage(this.gatherPowerLevel).toFixed(1)}・速度 +${Math.round((getGatherSwingSpeedMult(this.gatherPowerLevel) - 1) * 100)}% → 威力 ${getGatherPowerDamage(this.gatherPowerLevel + 1).toFixed(1)}`,
      level: this.gatherPowerLevel,
      maxLevel: eraCap,
      cost: this.getCoreUpgradeCost('player_gather_power', this.gatherPowerLevel),
    });

    out.push({
      id: 'staff_ability',
      section: 'player',
      icon: '👥',
      title: 'バイト能力強化',
      effectText: `速度 ×${getStaffSpeedMult(this.staffAbilityLevel).toFixed(2)}・積載 ${getStaffCarryCapacity(this.staffAbilityLevel)} → 速度 ×${getStaffSpeedMult(this.staffAbilityLevel + 1).toFixed(2)}・積載 ${getStaffCarryCapacity(this.staffAbilityLevel + 1)}`,
      level: this.staffAbilityLevel,
      maxLevel: eraCap,
      cost: this.getCoreUpgradeCost('staff_ability', this.staffAbilityLevel),
    });

    for (const pad of this.world.pads) {
      if (!pad.unlocked) continue;
      key += `|${pad.config.id}:${pad.level}`;

      let icon = '🌾';
      let effect = '生産量アップ';
      if (pad.config.type === 'worker_hut') {
        const curW = (pad.config.initialWorkers ?? 1) + (pad.level - 1);
        const role = pad.config.workerRole;
        if (role === 'drone') {
          icon = '🚁';
          effect = `稼働ドローン ${curW}機 → ${curW + 1}機`;
        } else if (role === 'hunter') {
          icon = '🏹';
          effect = `狩人 ${curW}人 → ${curW + 1}人`;
        } else if (role === 'lumberjack') {
          icon = '🪓';
          effect = `木こり ${curW}人 → ${curW + 1}人`;
        } else if (role === 'vendor') {
          icon = '🍖';
          effect = `販売員 ${curW}人 → ${curW + 1}人`;
        } else if (role === 'edo_fisher') {
          icon = '🎣';
          effect = `漁師 ${curW}人 → ${curW + 1}人`;
        } else if (role === 'edo_miner') {
          icon = '⛏️';
          effect = `鉄山坑夫 ${curW}人 → ${curW + 1}人`;
        } else if (role === 'edo_mason') {
          icon = '🧱';
          effect = `石工・瓦職人 ${curW}人 → ${curW + 1}人`;
        } else if (role === 'hikyaku') {
          icon = '🏃';
          effect = `飛脚 ${curW}人 → ${curW + 1}人`;
        } else if (role === 'meiji_harvester') {
          icon = '🌿';
          effect = `養蚕・採炭工 ${curW}人 → ${curW + 1}人`;
        } else if (role === 'meiji_miner') {
          icon = '⛏️';
          effect = `鉱山・高炉工 ${curW}人 → ${curW + 1}人`;
        } else if (role === 'engineer') {
          icon = '🔧';
          effect = `鉄道技師 ${curW}人 → ${curW + 1}人`;
        } else if (role === 'reiwa_harvester') {
          icon = '⚡';
          effect = `レーザー採掘ロボ ${curW}体 → ${curW + 1}体`;
        } else if (role === 'reiwa_fabricator') {
          icon = '🤖';
          effect = `精密加工ロボ ${curW}体 → ${curW + 1}体`;
        } else {
          icon = '🏃';
          effect = `稼働人数 ${curW}人 → ${curW + 1}人`;
        }
      } else if (pad.config.type === 'manager' && pad.config.manager) {
        const curM = managerEffectiveMult(pad.config.manager.multiplier, pad.level);
        const nxtM = managerEffectiveMult(pad.config.manager.multiplier, pad.level + 1);
        icon = '👑';
        effect = `${pad.config.manager.roleLabel} ×${curM.toFixed(1)} → ×${nxtM.toFixed(1)}`;
      } else if (pad.config.type === 'generator') {
        if (pad.config.jomonSubKind === 'boar_ground') {
          icon = '🐗';
          effect = `イノシシ猟場の効率 ×${(1 + 0.4 * (pad.level - 1)).toFixed(1)} → ×${(1 + 0.4 * pad.level).toFixed(1)}`;
        } else if (pad.config.jomonSubKind === 'cedar_forest') {
          icon = '🌲';
          effect = `巨木杉林の生産効率 ×${(1 + 0.4 * (pad.level - 1)).toFixed(1)} → ×${(1 + 0.4 * pad.level).toFixed(1)}`;
        } else {
          icon = era.resourceIcon;
          effect = `収穫価値 ×${(1 + 0.4 * (pad.level - 1)).toFixed(1)} → ×${(1 + 0.4 * pad.level).toFixed(1)}`;
        }
      } else {
        icon =
          pad.config.type === 'transport'
            ? era.id === 'jomon'
              ? '🛶'
              : era.id === 'edo'
                ? '⛵'
                : era.id === 'meiji'
                  ? '🚂'
                  : '🚅'
            : '⚙️';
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
    const eraCap = getEraCoreUpgradeCap(this.currentEraIndex);
    let purchasedCoreId: CoreUpgradeId | null = null;
    let purchasedCoreNewLv = 1;

    if (upgradeId === 'player_speed') {
      if (this.speedLevel >= eraCap) return;
      const cost = this.getCoreUpgradeCost('player_speed', this.speedLevel);
      if (this.currency < cost) return;
      this.currency -= cost;
      this.speedLevel += 1;
      this.player.setUpgradeLevels(this.carryLevel, this.speedLevel, this.gatherPowerLevel);
      purchasedCoreId = 'player_speed';
      purchasedCoreNewLv = this.speedLevel;
    } else if (upgradeId === 'player_carry') {
      if (this.carryLevel >= eraCap) return;
      const cost = this.getCoreUpgradeCost('player_carry', this.carryLevel);
      if (this.currency < cost) return;
      this.currency -= cost;
      this.carryLevel += 1;
      this.player.setUpgradeLevels(this.carryLevel, this.speedLevel, this.gatherPowerLevel);
      purchasedCoreId = 'player_carry';
      purchasedCoreNewLv = this.carryLevel;
    } else if (upgradeId === 'player_gather_power') {
      if (this.gatherPowerLevel >= eraCap) return;
      const cost = this.getCoreUpgradeCost('player_gather_power', this.gatherPowerLevel);
      if (this.currency < cost) return;
      this.currency -= cost;
      this.gatherPowerLevel += 1;
      this.player.setUpgradeLevels(this.carryLevel, this.speedLevel, this.gatherPowerLevel);
      purchasedCoreId = 'player_gather_power';
      purchasedCoreNewLv = this.gatherPowerLevel;
    } else if (upgradeId === 'staff_ability') {
      if (this.staffAbilityLevel >= eraCap) return;
      const cost = this.getCoreUpgradeCost('staff_ability', this.staffAbilityLevel);
      if (this.currency < cost) return;
      this.currency -= cost;
      this.staffAbilityLevel += 1;
      this.automation.setStaffUpgradeLevel(this.staffAbilityLevel);
      purchasedCoreId = 'staff_ability';
      purchasedCoreNewLv = this.staffAbilityLevel;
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
      const nowMs = performance.now();
      if (nowMs - this.lastUpgradePurchaseTime <= 2200) {
        this.upgradeStreakCount = Math.min(10, this.upgradeStreakCount + 1);
      } else {
        this.upgradeStreakCount = 0;
      }
      this.lastUpgradePurchaseTime = nowMs;

      if (purchasedCoreId) {
        this.juice.playLevelUp(this.upgradeStreakCount);
        const vfx = getLevelUpVfxSpec(purchasedCoreId, purchasedCoreNewLv);
        this.levelUpFx.trigger(
          this.player.position.x,
          this.player.position.z,
          vfx.text,
          vfx.colorHex,
          vfx.textColor
        );
      } else {
        this.juice.playPlotUnlock();
      }
      this.registerGameplayAction(
        'upgrade',
        this.player.position.x,
        this.player.position.z,
        'upgrade',
        1
      );
    }
    if (this.hud.isUpgradeModalOpen()) {
      const key = this.buildUpgradeRows(this.upgradeRowsScratch);
      this.hud.syncUpgradeModal(this.upgradeRowsScratch, key, this.currency, true);
    }
    this.suppressSave = false;
    this.saveGameState();
  }

  /** 会心ドロップ倍率判定（通常22%で×2・5%で×3、歴史ラッシュ中は100%会心！） */
  private rollCritDrops(baseDrops: number, worldX: number, worldZ: number): number {
    const safeBase = Math.max(1, baseDrops);
    const { critChance, superCritChance } = this.addiction.getCritRates();
    const r = Math.random();
    if (r < superCritChance) {
      this.juice.playCritDrop(true);
      this.isoCamera.triggerShake(0.14, 0.16);
      this.levelUpFx.spawnPopText(worldX, worldZ, '🌟 超大漁 ×3!', '#ffe066', {
        followPlayer: false,
        scaleMult: 0.96,
      });
      return safeBase * 3;
    }
    if (r < critChance) {
      this.juice.playCritDrop(false);
      this.levelUpFx.spawnPopText(worldX, worldZ, '💥 会心 ×2!', '#ffdf70', {
        followPlayer: false,
        scaleMult: 0.88,
      });
      return safeBase * 2;
    }
    return safeBase;
  }

  /** 背中が満タン時に溢れた会心ドロップを通貨ボーナスへ即変換 */
  private grantOverflowCritBonus(era: EraConfig, baseUnitValue: number): void {
    const bonus = Math.max(
      1,
      Math.round(
        baseUnitValue * this.addiction.getComboMultiplier() * this.addiction.getRushIncomeMultiplier()
      )
    );
    this.currency += bonus;
    this.addiction.recordMissionProgress(
      'earn',
      bonus,
      era,
      this.world.getTerritoryMetrics().unlockedCount
    );
  }

  /** コンボ・ラッシュゲージ・連続プチミッションを一元更新し、演出を発火 */
  private registerGameplayAction(
    actionKind: GameplayActionKind,
    px: number,
    pz: number,
    missionKind?: MicroMissionKind,
    missionDelta = 1
  ): void {
    const era = this.getCurrentEra();
    const { unlockedCount } = this.world.getTerritoryMetrics();
    const res = this.addiction.registerAction(actionKind, missionDelta);

    if (res.rushTriggered) {
      this.juice.playRushFeverStart();
      this.isoCamera.triggerShake(0.22, 0.3);
      this.levelUpFx.trigger(px, pz, '⚡ 歴史ラッシュ ×2!', 0xffd15c, '#fff4a3');
    } else if (res.tierUp && res.tierLabel) {
      this.juice.playComboTier(res.comboTier);
      this.levelUpFx.spawnPopText(
        px,
        pz,
        `🔥 ${res.comboCount} COMBO ×${res.comboMult.toFixed(1)}!`,
        '#7ef4ff',
        { followPlayer: true, scaleMult: 0.9 }
      );
    }

    if (missionKind) {
      const mRes = this.addiction.recordMissionProgress(missionKind, missionDelta, era, unlockedCount);
      if (mRes.cleared) {
        this.onMicroMissionCleared(mRes.reward, px, pz, era);
      }
    }
    if (res.comboCount > 0) {
      const comboRes = this.addiction.recordMissionProgress('combo', 1, era, unlockedCount);
      if (comboRes.cleared) {
        this.onMicroMissionCleared(comboRes.reward, px, pz, era);
      }
    }
  }

  private onMicroMissionCleared(reward: number, px: number, pz: number, era: EraConfig): void {
    this.juice.playMissionComplete();
    this.currency += reward;
    const rushFromMission = this.addiction.addRushCharge(25);
    this.levelUpFx.spawnPopText(
      px,
      pz,
      `🎉 達成 +${reward.toLocaleString('ja-JP')}${era.currencyUnit}!`,
      '#ffe270',
      { followPlayer: true, scaleMult: 0.94 }
    );
    const fxCount = 6;
    for (let i = 0; i < fxCount; i++) {
      const angle = (i / fxCount) * Math.PI * 2;
      this.currencySystem.spawnFlyingItem({
        kind: 'bale',
        startX: px + Math.cos(angle) * 1.15,
        startY: 1.05,
        startZ: pz + Math.sin(angle) * 1.15,
        endX: px,
        endY: 0.72,
        endZ: pz,
        trackPlayer: true,
        targetOffsetY: 0.68,
        arcHeight: 1.05,
        duration: 0.24 + i * 0.02,
      });
    }
    if (rushFromMission) {
      this.juice.playRushFeverStart();
      this.isoCamera.triggerShake(0.22, 0.3);
      this.levelUpFx.trigger(px, pz, '⚡ 歴史ラッシュ ×2!', 0xffd15c, '#fff4a3');
    }
    this.suppressSave = false;
    this.saveGameState();
  }

  /** 黄金のラッキーお宝回収時のジャックポット＆スピードブースト＆ラッシュ大量充填 */
  private collectGoldenTreasure(tx: number, tz: number, px: number, pz: number): void {
    const era = this.getCurrentEra();
    const { unlockedCount } = this.world.getTerritoryMetrics();
    const reward = Math.max(25, Math.round(40 * era.costScale * (1 + unlockedCount * 0.35)));
    this.currency += reward;
    this.addiction.grantLuckySpeedBoost(6.0);
    this.juice.playJackpot();
    this.isoCamera.triggerShake(0.2, 0.28);
    this.levelUpFx.trigger(
      px,
      pz,
      `🎁 大当たり +${reward.toLocaleString('ja-JP')}!`,
      0xffd43b,
      '#fff4a3'
    );

    const fountainCount = 10;
    for (let i = 0; i < fountainCount; i++) {
      const angle = (i / fountainCount) * Math.PI * 2;
      this.currencySystem.spawnFlyingItem({
        kind: 'bale',
        startX: tx + Math.cos(angle) * 0.45,
        startY: 0.6,
        startZ: tz + Math.sin(angle) * 0.45,
        endX: px,
        endY: 0.75,
        endZ: pz,
        trackPlayer: true,
        targetOffsetY: 0.7,
        arcHeight: 1.45 + (i % 3) * 0.22,
        duration: 0.22 + i * 0.025,
      });
    }

    this.registerGameplayAction('treasure', px, pz, 'treasure', 1);
    this.addiction.recordMissionProgress('earn', reward, era, unlockedCount);
    this.hud.showTriviaToast(
      `🎁 黄金のお宝発見！+${era.currencyIcon} ${reward.toLocaleString('ja-JP')}${era.currencyUnit} ＆ 6秒間スピードUP！`
    );
    this.suppressSave = false;
    this.saveGameState();
  }

  /** 不要アイテム・余剰資材の換金単価（通常販売より控えめで詰み解消＋損しないバランス） */
  private computeSalvageValueForItem(itemId: ItemId, era: EraConfig): number {
    const unit = RAW_SALVAGE_ITEMS.has(itemId) ? 1 : 2;
    return Math.max(unit, Math.round(unit * era.costScale));
  }

  private computeCarriedSalvageTotal(era: EraConfig): number {
    return this.player.sumCarriedValues((itemId) => this.computeSalvageValueForItem(itemId, era));
  }

  // -------------------------------------------------------------------------
  // RPGフロンティア開拓（関所投資・採取ノード・宝箱・HUD同期・デバッグ）
  // -------------------------------------------------------------------------
  private getToolKindForFrontierNode(kind: FrontierNodeKind, era: EraConfig): ToolActionKind {
    switch (kind) {
      case 'wild_hunt':
        return 'spear_hunt';
      case 'ancient_tree':
        return 'axe_chop';
      case 'rich_ore':
        return 'pickaxe_mine';
      case 'crystal_vein':
        return 'laser_beam';
      case 'relic_crate':
        return era.id === 'jomon' ? 'axe_chop' : era.id === 'reiwa' ? 'laser_beam' : 'pickaxe_mine';
    }
  }

  private awardFrontierNodeHarvest(
    hit: FrontierHarvestableNodeHit,
    hitKind: ToolActionKind,
    px: number,
    pz: number,
    era: EraConfig,
    isDashAoE: boolean,
    gatherBuffActive: boolean
  ): void {
    const res = this.frontierSystem.harvestNode(hit.nodeId);
    if (!res) return;

    if (hitKind === 'axe_chop') {
      this.juice.playAxeChopHit();
      this.juice.playTreeFall();
      this.isoCamera.triggerShake(0.09, 0.12);
    } else if (hitKind === 'spear_hunt') {
      this.juice.playSpearHit();
      this.juice.playBoarDefeat();
      this.isoCamera.triggerShake(0.09, 0.12);
    } else if (hitKind === 'pickaxe_mine') {
      this.juice.playPickaxeHit();
      this.juice.playRockBreak();
      this.isoCamera.triggerShake(0.09, 0.12);
    } else if (hitKind === 'laser_beam') {
      this.juice.playLaserZap();
      this.juice.playCurrencyCollect();
    } else {
      this.juice.playHarvest();
    }

    const dropCount = res.amount + (gatherBuffActive ? 1 : 0);
    const unitValue = Math.max(1, Math.round(era.starterCropValue * hit.rewardMultiplier));
    this.deliverGatherDrops(
      res.itemId,
      dropCount,
      unitValue,
      res.worldX,
      res.worldZ,
      0.55,
      era,
      px,
      pz,
      isDashAoE
    );
  }

  private handleFrontierGateInvestOutcome(zone: FrontierZoneConfig, unlockedNow: boolean): void {
    this.registerGameplayAction(
      unlockedNow ? 'unlock' : 'invest',
      this.player.position.x,
      this.player.position.z,
      'invest',
      1
    );
    if (unlockedNow) {
      this.onFrontierZoneUnlocked(zone);
      return;
    }
    this.suppressSave = false;
    this.saveGameState();
  }

  private onFrontierZoneUnlocked(zone: FrontierZoneConfig): void {
    const era = this.getCurrentEra();
    const px = this.player.position.x;
    const pz = this.player.position.z;
    const reward = Math.max(0, zone.rewardCurrency);

    if (reward > 0) {
      this.currency += reward;
      this.addiction.recordMissionProgress(
        'earn',
        reward,
        era,
        this.world.getTerritoryMetrics().unlockedCount
      );
    }

    this.frontierMissionFocusTimer = 0;
    this.juice.playJackpot();
    this.juice.haptic('heavy');
    this.isoCamera.triggerShake(0.28, 0.36);
    this.syncCameraTerritoryZoom();

    this.levelUpFx.trigger(
      px,
      pz,
      `⚔️ ${zone.name} 解放!`,
      zone.accentColor,
      '#fff4a3'
    );
    this.spawnCurrencyFountain(px, pz - 1.2, px, pz, 10);

    const snapAfterUnlock = this.frontierSystem.getStateSnapshot(this.player.position);
    if (snapAfterUnlock.isEraCompleted) {
      const nextEraIdx = this.currentEraIndex + 1;
      const nextEra = ALL_ERAS[nextEraIdx] ?? null;
      if (nextEra) {
        this.unlockedEraIndices.add(nextEraIdx);
        this.highestEraIndex = Math.max(this.highestEraIndex, nextEraIdx);
        this.hud.showEraClearPrompt(nextEra.name);
        this.hud.setEraWarpPulse(true);
        this.hud.showFrontierDiscoveryBanner(
          `🏆 ${era.name} 9エリア全制覇！`,
          `🗺️ 時代ワープ画面から「${nextEra.name}」へ進めます！`
        );
      } else {
        this.hud.showEraClearPrompt(null);
        this.hud.showFrontierDiscoveryBanner(
          `🏆 ${era.name} 9エリア全制覇！`,
          '🎉 全時代の開拓冒険コンプリートおめでとうございます！'
        );
      }
    } else {
      const discoverySubtitle =
        reward > 0
          ? `${zone.incidentTitle}解決｜報酬 ${era.currencyIcon}+${reward.toLocaleString('ja-JP')}${era.currencyUnit}`
          : `${zone.incidentTitle}解決 — ${zone.clearLine}`;
      this.hud.showFrontierDiscoveryBanner(
        `⚔️ エリア${zone.zoneIndex}クリア！ ${zone.name}`,
        discoverySubtitle
      );
    }

    this.suppressSave = false;
    this.saveGameState();
    this.syncFrontierHud(era, this.screenMode !== 'playing');
  }

  private openFrontierChestReward(
    chest: FrontierChestDef,
    wx: number,
    wz: number,
    px: number,
    pz: number,
    era: EraConfig
  ): void {
    const rewardCurr = Math.max(0, chest.rewardCurrency);
    let totalCurr = rewardCurr;
    let packedMatCount = 0;

    if (chest.rewardMaterial) {
      const matId = chest.rewardMaterial.itemId;
      const matAmt = Math.max(1, chest.rewardMaterial.amount);
      for (let i = 0; i < matAmt; i++) {
        if (!this.player.isFull()) {
          this.player.pushCargo(era.starterCropValue, matId);
          packedMatCount += 1;
          this.player.getStackTopWorldPosition(this.tempVecA);
          this.currencySystem.spawnFlyingItem({
            kind: 'sheaf',
            itemId: matId,
            startX: wx,
            startY: 0.72,
            startZ: wz,
            endX: this.tempVecA.x,
            endY: this.tempVecA.y,
            endZ: this.tempVecA.z,
            trackPlayer: true,
            targetOffsetY: 0.65 + this.player.getCarryCount() * 0.14,
            arcHeight: 1.25 + i * 0.14,
            duration: 0.22 + i * 0.04,
          });
        } else {
          totalCurr += this.computeSalvageValueForItem(matId, era);
        }
      }
    }

    this.currency += totalCurr;
    this.juice.playJackpot();
    this.isoCamera.triggerShake(0.18, 0.24);
    this.spawnCurrencyFountain(wx, wz, px, pz, 10);
    this.levelUpFx.trigger(
      px,
      pz,
      `🎁 ${chest.label} +${totalCurr.toLocaleString('ja-JP')}!`,
      0xffd43b,
      '#fff4a3'
    );

    const matSummary =
      chest.rewardMaterial && packedMatCount > 0
        ? ` ＆ ${ITEM_DEFS[chest.rewardMaterial.itemId].icon}${ITEM_DEFS[chest.rewardMaterial.itemId].name}×${packedMatCount}`
        : '';
    this.hud.showTriviaToast(
      `🎁 【${chest.label}】開封！+${era.currencyIcon} ${totalCurr.toLocaleString('ja-JP')}${era.currencyUnit}${matSummary}`
    );

    const { unlockedCount } = this.world.getTerritoryMetrics();
    this.registerGameplayAction('treasure', px, pz, 'treasure', 1);
    this.addiction.recordMissionProgress('earn', totalCurr, era, unlockedCount);
    this.suppressSave = false;
    this.saveGameState();
  }

  private canPlayerAffordGate(activeGate: NonNullable<FrontierStateSnapshot['activeGate']>): boolean {
    if (this.currency < activeGate.remainingCurrency) return false;
    for (const [itemId, rem] of Object.entries(activeGate.remainingMaterials)) {
      if (rem > 0 && this.player.countCargoByItem(itemId as ItemId) < rem) {
        return false;
      }
    }
    return true;
  }

  private syncFrontierHud(era: EraConfig, anyModalOpen: boolean): void {
    const snap = this.frontierSystem.getStateSnapshot(this.player.position);
    const eraShortName = ERA_SHORT_NAMES[era.id];
    const nextEraIdx = this.currentEraIndex + 1;
    const nextEra = ALL_ERAS[nextEraIdx] ?? null;
    const nextEraUnlocked = nextEra !== null && this.unlockedEraIndices.has(nextEraIdx);

    // 上部ミニマル目標バー（唯一の明確なエリアクリア指示）を更新
    if (snap.isEraCompleted) {
      this.hud.updateMinimalObjective({
        eraShortName,
        areaIndex: snap.playerCurrentArea,
        totalAreas: snap.totalZones,
        areaName: snap.currentZoneName,
        objectiveText: nextEra
          ? `🚀 9エリア制覇！🗺️から「${nextEra.name}」へワープしよう！`
          : '🏆 全時代の9エリア冒険を完全制覇！',
        requirements: [],
        progressRatio: 1,
        readyToClear: true,
        warpUnlockedPulse: nextEraUnlocked,
      });
      if (nextEra) {
        this.hud.showEraClearPrompt(nextEra.name);
      } else {
        this.hud.hideEraClearPrompt();
      }
    } else if (snap.activeGate) {
      const ag = snap.activeGate;
      const villagerName = snap.activeZone?.villager.name ?? ag.guideName;
      this.hud.hideEraClearPrompt();

      if (ag.requireTalkToVillager && !ag.hasTalked) {
        this.hud.updateMinimalObjective({
          eraShortName,
          areaIndex: snap.playerCurrentArea,
          totalAreas: snap.totalZones,
          areaName: snap.currentZoneName,
          objectiveText: `💬 ${villagerName}に話しかけよう（${ag.incidentTitle}）`,
          requirements: [],
          progressRatio: 0,
          readyToClear: false,
          warpUnlockedPulse: nextEraUnlocked,
        });
      } else {
        this.minimalReqsScratch.length = 0;
        let progressSum = 0;
        let progressCount = 0;

        for (let i = 0; i < ag.requirements.length; i++) {
          const req = ag.requirements[i];
          if (!req) continue;
          const total = Math.max(1, req.total);
          const delivered = Math.max(0, total - req.remaining);

          if (req.itemId === 'currency') {
            const done = req.remaining <= 0;
            const effectiveCurrent = done
              ? total
              : Math.min(total, delivered + Math.floor(this.currency));
            this.minimalReqsScratch.push({
              icon: req.icon,
              label: req.label,
              remaining: req.remaining,
              current: effectiveCurrent,
              total,
              done,
            });
            progressSum += Math.min(1, effectiveCurrent / total);
            progressCount += 1;
          } else {
            const done = req.remaining <= 0;
            const carried = this.player.countCargoByItem(req.itemId);
            const effectiveCurrent = done ? total : Math.min(total, delivered + carried);
            const areaHint = req.sourceAreaHint || getResourceAreaHint(era.id, req.itemId);
            this.minimalReqsScratch.push({
              icon: req.icon,
              label: req.label,
              remaining: req.remaining,
              current: effectiveCurrent,
              total,
              areaHint,
              done,
            });
            progressSum += Math.min(1, effectiveCurrent / total);
            progressCount += 1;
          }
        }

        const readyToClear = ag.readyToClear || this.canPlayerAffordGate(ag);
        const progressRatio = progressCount > 0 ? Math.min(1, progressSum / progressCount) : 1;
        const objectiveText = readyToClear
          ? `⚔️ 準備OK！エリア${ag.zoneIndex}の関所へ届けてクリアしよう`
          : `📦 エリア${ag.zoneIndex}の関所へ届けよう（${ag.incidentTitle}）`;

        this.hud.updateMinimalObjective({
          eraShortName,
          areaIndex: snap.playerCurrentArea,
          totalAreas: snap.totalZones,
          areaName: snap.currentZoneName,
          objectiveText,
          requirements: this.minimalReqsScratch,
          progressRatio,
          readyToClear,
          warpUnlockedPulse: nextEraUnlocked,
        });
      }
    }

    let activeBuffText: string | null = null;
    if (snap.activeBuff && snap.activeBuff.remainingSec > 0) {
      const b = snap.activeBuff;
      const icon = b.kind === 'speed' ? '⚡' : b.kind === 'gather' ? '⛏️' : '💰';
      const shortName = b.kind === 'speed' ? '疾風' : b.kind === 'gather' ? '採取UP' : '収益UP';
      activeBuffText = `${icon}${shortName} ${Math.ceil(b.remainingSec)}s`;
    }

    this.frontierHudScratch.currentZoneIndex = snap.playerCurrentZone;
    this.frontierHudScratch.clearedZones = snap.clearedZones;
    this.frontierHudScratch.currentZoneName = snap.currentZoneName;
    this.frontierHudScratch.nextGateLabel = snap.activeGate ? snap.activeGate.zoneName : null;
    this.frontierHudScratch.activeBuffText = activeBuffText;
    this.hud.updateFrontierRoute(this.frontierHudScratch);

    const ag = snap.activeGate;
    const showBanner =
      !anyModalOpen &&
      ag !== null &&
      (snap.nearestActiveGateDist <= 7.5 || this.frontierMissionFocusTimer > 0);

    if (showBanner && ag) {
      this.frontierMissionBannerScratch.visible = true;
      this.frontierMissionBannerScratch.zoneName = ag.zoneName;
      this.frontierMissionBannerScratch.guideName = ag.guideName;
      this.frontierMissionBannerScratch.guideLine = ag.guideLine;
      this.frontierMissionBannerScratch.requirements = ag.requirements;
      this.frontierMissionBannerScratch.rewardText = `${era.currencyIcon}+${ag.rewardCurrency.toLocaleString('ja-JP')}${era.currencyUnit}`;
      this.frontierMissionBannerScratch.readyToClear =
        ag.readyToClear || this.canPlayerAffordGate(ag);
      this.hud.updateFrontierMissionBanner(this.frontierMissionBannerScratch);
    } else {
      this.hud.updateFrontierMissionBanner(null);
    }
  }

  private debugUnlockNextFrontierGate(closeSettings = false): string | null {
    if (closeSettings) {
      this.phase4Ui.closeAllModals();
      this.joystick.reset();
    }
    const unlockedZone = this.frontierSystem.forceUnlockNextGate();
    if (!unlockedZone) {
      this.hud.showTriviaToast('🏆 この時代の全フロンティア関所はすべて解放済みです！');
      return null;
    }
    this.onFrontierZoneUnlocked(unlockedZone);
    return unlockedZone.id;
  }

  /** 表示中かつ未解放の全拡張パッド＋アクティブ関所における指定建築資材の総残数を取得 */
  private getRemainingVisibleMaterialDemand(itemId: ItemId): number {
    let needed = 0;
    for (let i = 0; i < this.world.pads.length; i++) {
      const pad = this.world.pads[i];
      if (!pad || !pad.visible || pad.unlocked) continue;
      needed += pad.remainingMaterials[itemId] ?? 0;
    }
    const activeGate = this.frontierSystem.getStateSnapshot(this.player.position).activeGate;
    if (activeGate) {
      needed += activeGate.remainingMaterials[itemId] ?? 0;
    }
    return needed;
  }

  /** 上部HUD「背中」ピルからのワンタップ換金整理（全アイテムを安全に処分して少額換金） */
  private recycleAllCarriedCargo(): void {
    const count = this.player.getCarryCount();
    if (count <= 0) return;

    this.juice.unlockAudio();
    const era = this.getCurrentEra();
    const totalSalvage = this.computeCarriedSalvageTotal(era);
    const px = this.player.position.x;
    const pz = this.player.position.z;
    const { unlockedCount } = this.world.getTerritoryMetrics();

    this.player.clearCargo();
    this.currency += totalSalvage;
    this.juice.playCurrencyCollect();
    this.addiction.recordMissionProgress('earn', totalSalvage, era, unlockedCount);
    this.levelUpFx.spawnPopText(
      px,
      pz,
      `♻️ 整理 +${totalSalvage.toLocaleString('ja-JP')}${era.currencyUnit}`,
      '#80ffbf',
      { followPlayer: true, scaleMult: 0.9 }
    );

    const fxCount = Math.min(6, count);
    for (let i = 0; i < fxCount; i++) {
      const angle = (i / fxCount) * Math.PI * 2;
      this.currencySystem.spawnFlyingItem({
        kind: 'bale',
        startX: px,
        startY: 0.9,
        startZ: pz,
        endX: px + Math.cos(angle) * 0.9,
        endY: 0.15,
        endZ: pz + Math.sin(angle) * 0.9,
        arcHeight: 0.75,
        duration: 0.22 + i * 0.02,
      });
    }

    this.hud.showTriviaToast(
      `♻️ 背中の荷物（${count}個）を整理して +${era.currencyIcon} ${totalSalvage.toLocaleString('ja-JP')}${era.currencyUnit} に換金しました！`
    );
    this.suppressSave = false;
    this.saveGameState();
  }

  private syncCameraTerritoryZoom(): void {
    const era = this.getCurrentEra();
    const { unlockedCount, maxGridDist } = this.world.getTerritoryMetrics();
    const frontierCleared = this.frontierSystem.getStateSnapshot(this.player.position).clearedZones;
    const baseGridDist =
      era.id === 'jomon' ? 4.4 : era.id === 'edo' ? 5.2 : era.id === 'meiji' ? 6.0 : 6.8;
    this.isoCamera.updateTerritoryScale(era.cameraBaseZoom, unlockedCount, maxGridDist, baseGridDist);
    this.isoCamera.setOverviewZoomForEra(era.mapHalfExtentTiles + 1.4 + frontierCleared * 1.6);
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

    if (era.id === 'jomon') {
      if (this.player.hasCargoItem('lumber') && this.currency >= 8) {
        return '白点線 BuildPad（お米＋木材）で施設を解放しよう！';
      }
      if (this.currencySystem.getTowerCount() > 0 && this.player.getCarryCount() === 0) {
        return '交換所の南（手前）のお米タワーに近づいて回収しよう！';
      }
      if (this.player.hasCargoItem('cooked_meat')) {
        return '中央 🍖 交換所（接客販売）で焼き肉を売ろう！';
      }
      if (this.player.hasCargoItem('raw_meat')) {
        return '西側の 🔥 焚き火（🥩 生肉投入）で焼こう！';
      }
      if (this.player.hasCargoItem('log')) {
        return '東側の製材台（🪵 丸太投入）で木材を作ろう！';
      }
      if (this.jomonSystem.campfireStation?.hasOutput()) {
        return '西側の 🔥 焚き火から焼き肉（🍖）を受け取ろう！';
      }
      if (this.jomonSystem.sawmillStation?.hasOutput()) {
        return '東側の製材・木材ストックから木材（🧱）を受け取ろう！';
      }
      if (this.currency >= 8) {
        return '東側の森で 🪵 伐採→東の製材台で木材を集めよう！';
      }
      return '西側の草原で 🥩 狩猟→西の 🔥 焚き火→中央 🍖 交換所でお米を集めよう！';
    }

    if (era.id === 'edo') {
      if (this.player.hasCargoItem('roof_tile') && this.currency >= 10) {
        return '白点線 BuildPad（小判＋🏯瓦）で江戸の施設を解放しよう！';
      }
      if (this.currencySystem.getTowerCount() > 0 && this.player.getCarryCount() === 0) {
        return '南の小判タワーに近づいて小判を回収しよう！';
      }
      if (this.player.hasCargoItem('katana')) {
        return '南西の ⛵ 北前船ドックへ日本刀（⚔️）を積み込んで大口出荷！';
      }
      if (this.player.hasCargoItem('fish')) {
        return '中央 🍣 寿司屋台で鮮魚（🐟）を売って小判を稼ごう！';
      }
      if (this.player.hasCargoItem('iron_ore') || this.player.hasCargoItem('charcoal')) {
        return '西側の鍛冶屋へ ⛏️鉄鉱石＋🔥木炭 を投入して日本刀を鍛えよう！';
      }
      if (this.player.hasCargoItem('raw_stone')) {
        return '東側の瓦窯へ 🪨原石 を投入して 🏯瓦 を焼こう！';
      }
      if (this.era234System.getStationById('edo_blacksmith')?.hasOutput()) {
        return '鍛冶屋から ⚔️日本刀 を受け取って北前船へ積もう！';
      }
      if (this.era234System.getStationById('edo_kiln')?.hasOutput()) {
        return '東の瓦窯から 🏯瓦 を受け取って施設を拡張しよう！';
      }
      if (this.currency >= 18) {
        return '北東の石切場で 🪨原石→東の瓦窯で 🏯瓦 を作って拡張しよう！';
      }
      return '西の桟橋で 🎣釣り→🍣寿司屋台／北西で鉄鉱石＋木炭→鍛冶屋→⛵北前船！';
    }

    if (era.id === 'meiji') {
      if (this.player.hasCargoItem('brick_steel') && this.currency >= 20) {
        return '白点線 BuildPad（円札＋🧱レンガ・鋼鉄）で明治の施設を解放しよう！';
      }
      if (this.currencySystem.getTowerCount() > 0 && this.player.getCarryCount() === 0) {
        return '南の円札タワーに近づいて資金を回収しよう！';
      }
      if (this.player.hasCargoItem('raw_silk')) {
        return '南西 🚂 SL貨車へ生糸を積込（満タン輸出ボーナス）または 🏛️取引所で売却！';
      }
      if (this.player.hasCargoItem('cocoon')) {
        return '西の富岡製糸場へ 🐛繭（＋🪨石炭）を投入して 🧵生糸 を紡ごう！';
      }
      if (this.player.hasCargoItem('iron_ore')) {
        return '東の溶鉱炉へ ⛏️鉄鉱石（＋🪨石炭）を投入して 🧱レンガ・鋼鉄 を作ろう！';
      }
      if (this.player.hasCargoItem('coal')) {
        return '🪨石炭を西の製糸場（生糸）または東の溶鉱炉（建材）へ投入しよう！';
      }
      if (this.era234System.getStationById('meiji_silk_mill')?.hasOutput()) {
        return '富岡製糸場から 🧵生糸 を受け取って 🚂SL貨車へ運ぼう！';
      }
      if (this.era234System.getStationById('meiji_furnace')?.hasOutput()) {
        return '東の溶鉱炉から 🧱レンガ・鋼鉄 を受け取って施設を拡張しよう！';
      }
      if (this.currency >= 40) {
        return '北東の鉄鉱床＋北の炭鉱→東の溶鉱炉で 🧱レンガ・鋼鉄 を作ろう！';
      }
      return '北西の桑畑で 🐛繭＋北の炭鉱で 🪨石炭→製糸場→🚂SL輸出で稼ごう！';
    }

    if (era.id === 'reiwa') {
      if (this.player.hasCargoItem('precision_unit') && this.currency >= 40) {
        return '白点線 BuildPad（デジタル通貨＋⚙️精密ユニット）で未来都市を拡張しよう！';
      }
      if (this.currencySystem.getTowerCount() > 0 && this.player.getCarryCount() === 0) {
        return '南のデジタル通貨タワーから資金を回収しよう！';
      }
      if (this.player.hasCargoItem('smart_ev')) {
        return '南西 🚅 新幹線ターミナルで高速出荷、または中央 🥤 自販機通りで販売！';
      }
      if (this.player.hasCargoItem('ai_chip')) {
        return '南西のロボット組立ラインへ 🖥️AIチップ投入（中央自販機で即売りもOK）！';
      }
      if (this.player.hasCargoItem('energy_cell')) {
        return '東のハイテク加工機へ 🔋エネルギー（＋💎レアメタル）を投入しよう！';
      }
      if (this.player.hasCargoItem('rare_metal')) {
        return '西の半導体ファブ（稼ぐ）か東のハイテク加工機（拡張）へ 💎投入！';
      }
      if (this.era234System.getStationById('reiwa_robot_line')?.hasOutput()) {
        return 'ロボット組立ラインから 🚗家電・EV を受け取って 🚅新幹線出荷！';
      }
      if (this.era234System.getStationById('reiwa_semicon')?.hasOutput()) {
        return '半導体ファブから 🖥️AIチップ を受け取ってロボット組立へ運ぼう！';
      }
      if (this.era234System.getStationById('reiwa_hightech_fab')?.hasOutput()) {
        return '東のハイテク加工機から ⚙️精密ユニット を受け取って拡張しよう！';
      }
      return '北西で 💎レアメタル→半導体→ロボ組立→🚅新幹線／北東の 🔋エネルギーで拡張！';
    }

    return `${era.resourceName}を集めてハブへ運ぼう！`;
  }

  private openVipQuiz(): void {
    if (
      this.phase4Ui.isAnyModalOpen() ||
      this.dramaModal.isOpen() ||
      this.hud.isUpgradeModalOpen()
    ) {
      return;
    }

    const era = this.getCurrentEra();
    this.vipVisitor.dismiss();
    this.vipCooldownRemaining = this.rollVipCooldownSec();
    this.joystick.reset();

    const quiz = pickQuizForEra(era.id, this.lastQuizId);
    this.lastQuizId = quiz.id;
    const tipAmount = Math.max(5, Math.round(12 * era.costScale));

    this.phase4Ui.openQuizModal(quiz, era, tipAmount, (correct) => {
      if (correct) {
        this.feverRemainingSec = 30;
        this.juice.playQuizCorrect();
      } else {
        this.currency += tipAmount;
        this.juice.playQuizTip();
      }
      this.suppressSave = false;
      this.saveGameState();
    });
  }

  private simulateOffline(seconds: number): void {
    const era = this.getCurrentEra();
    const safeSec = Math.max(30, Math.floor(seconds));
    const syntheticSave: ExtendedSaveData = {
      currentEraIndex: this.currentEraIndex,
      highestEraIndex: this.highestEraIndex,
      currency: this.currency,
      unlockedPlotIds: [],
      plotRemainingCosts: {},
      plotLevels: {},
      playerCarryCapacityLevel: this.carryLevel,
      playerMoveSpeedLevel: this.speedLevel,
      playerGatherPowerLevel: this.gatherPowerLevel,
      staffAbilityLevel: this.staffAbilityLevel,
      wallTriggeredInCurrentEra: this.wallTriggeredInCurrentEra,
      unlockedTriviaIds: Array.from(this.unlockedTriviaIds),
      aiAutoUpgradeEnabled: this.aiAutoEnabled,
      targetFps: this.targetFps,
      soundEnabled: this.juice.isSoundEnabled(),
      hapticsEnabled: this.juice.isHapticsEnabled(),
      lastSavedTimestamp: Date.now() - safeSec * 1000,
    };

    const reward = this.saveSystem.computeOfflineReward(
      syntheticSave,
      Date.now(),
      this.automation.getEstimatedAutoIncomePerSec(),
      era.costScale
    );
    if (!reward) return;

    this.joystick.reset();
    this.phase4Ui.openOfflineModal(reward.elapsedSec, reward.rewardAmount, era, () => {
      this.currency += reward.rewardAmount;
      this.juice.playOfflineClaim();
      this.suppressSave = false;
      this.saveGameState();
      this.hud.showTriviaToast(
        `🎁 放置収益 +${era.currencyIcon} ${reward.rewardAmount.toLocaleString('ja-JP')} ${era.currencyUnit} を受け取りました！`
      );
    });
  }

  private resetSave(showToast = true): void {
    this.phase4Ui.closeAllModals();
    this.hud.closeUpgradeModal();
    this.screens.closeDialogue(false);
    this.screens.closeEraWarpScreen(false);
    this.dramaModal.hideWallBanner();
    this.suppressSave = true;
    this.saveSystem.clear();

    this.highestEraIndex = 0;
    this.unlockedEraIndices = new Set<number>([0]);
    this.pendingOfflineReward = null;
    this.carryLevel = 1;
    this.speedLevel = 1;
    this.gatherPowerLevel = 1;
    this.staffAbilityLevel = 1;
    this.wasOnUpgradeTentPad = false;
    this.unlockedTriviaIds.clear();
    this.feverRemainingSec = 0;
    this.lastQuizId = null;
    this.autoSaveTimer = 5;
    this.upgradeStreakCount = 0;
    this.lastUpgradePurchaseTime = 0;
    this.selectedPolicyIds.clear();
    this.pendingPolicyPicks = 0;
    this.rareDefeatedCount = 0;
    this.frontierSaveState = { unlockedEraIndices: [0] };
    this.nearbyVillager = null;
    this.villagerAutoOpenCooldownByZone.clear();
    this.gateTalkHintCooldown = 0;
    this.addiction.restoreMissionState(0, 0);

    this.isoCamera.resetAzimuth();
    this.player.resetDash();
    this.switchEra(0, false, true);
    this.playElapsedSec = 0;
    this.vipCooldownRemaining = 0;
    this.automation.setFeverMultiplier(1.0);
    this.phase4Ui.updateLiveBanners(false, 0, 0);
    this.hud.setEraWarpPulse(false);
    this.hud.hideEraClearPrompt();
    if (showToast) {
      this.screens.showToast('🗑️ セーブデータを初期化しました！縄文・弥生時代からスタートします');
    }
  }

  private saveGameState(): void {
    const padStates = this.world.exportPadStates();
    const stationStates = {
      ...this.jomonSystem.exportStationStates(),
      ...this.era234System.exportStationStates(),
    };
    const playerCarriedItems = this.player.getCarriedItemsSnapshot();
    const missionSave = this.addiction.getMissionSaveState();
    this.frontierSaveState = this.frontierSystem.exportSaveState(this.frontierSaveState);
    this.frontierSaveState.unlockedEraIndices = Array.from(this.unlockedEraIndices).sort((a, b) => a - b);

    this.saveSystem.save({
      currentEraIndex: this.currentEraIndex,
      highestEraIndex: this.highestEraIndex,
      currency: this.currency,
      unlockedPlotIds: padStates.unlockedPlotIds,
      plotRemainingCosts: padStates.plotRemainingCosts,
      plotRemainingMaterials: padStates.plotRemainingMaterials,
      plotLevels: padStates.plotLevels,
      stationStates,
      playerCarriedItems,
      playerCarryCapacityLevel: this.carryLevel,
      playerMoveSpeedLevel: this.speedLevel,
      playerGatherPowerLevel: this.gatherPowerLevel,
      staffAbilityLevel: this.staffAbilityLevel,
      microMissionIndex: missionSave.microMissionIndex,
      microMissionStreak: missionSave.microMissionStreak,
      selectedPolicyIds: Array.from(this.selectedPolicyIds),
      pendingPolicyPicks: this.pendingPolicyPicks,
      rareDefeatedCount: this.rareDefeatedCount,
      wallTriggeredInCurrentEra: this.wallTriggeredInCurrentEra,
      unlockedTriviaIds: Array.from(this.unlockedTriviaIds),
      aiAutoUpgradeEnabled: this.aiAutoEnabled,
      targetFps: this.targetFps,
      soundEnabled: this.juice.isSoundEnabled(),
      hapticsEnabled: this.juice.isHapticsEnabled(),
      frontier: this.frontierSaveState,
      lastSavedTimestamp: Date.now(),
    });
  }

  private exposeDebugBridge(): void {
    window.__GAME_DEBUG__ = {
      getSnapshot: () => {
        const era = this.getCurrentEra();
        const { unlockedCount } = this.world.getTerritoryMetrics();
        this.automation.collectManagerBadges(this.managerBadgesScratch);
        const campfire = this.jomonSystem.campfireStation;
        const sawmill = this.jomonSystem.sawmillStation;
        const towerPos = this.currencySystem.getTowerPosition();
        return {
          screenMode: this.screenMode,
          targetFps: this.targetFps,
          debugUnlocked: this.screens.isDebugUnlocked(),
          unlockedEraIndices: Array.from(this.unlockedEraIndices).sort((a, b) => a - b),
          eraId: era.id,
          eraIndex: this.currentEraIndex,
          eraName: era.name,
          currency: this.currency,
          carryCount: this.player.getCarryCount(),
          maxCarry: this.player.getMaxCapacity(),
          carriedItems: this.player.getCarriedItemsSnapshot(),
          towerCount: this.currencySystem.getTowerCount(),
          unlockedPlotCount: unlockedCount,
          totalPlots: era.plots.length,
          eraProgress: era.plots.length > 0 ? Number((unlockedCount / era.plots.length).toFixed(2)) : 1,
          cameraZoom: Number(this.isoCamera.getCurrentZoom().toFixed(4)),
          activeWorkerCount: this.automation.getWorkerCount(),
          workerBreakdown: this.automation.getWorkerBreakdown(),
          activeDroneCount: this.automation.getDroneCount(),
          activeVehicleCount: this.automation.getVisibleVehicleCount(),
          activeManagers: [...this.managerBadgesScratch],
          processors: {
            campfire: campfire
              ? {
                  input: campfire.getInputCount(),
                  output: campfire.getOutputCount(),
                  processing: campfire.isProcessing(),
                }
              : null,
            sawmill: sawmill
              ? {
                  input: sawmill.getInputCount(),
                  output: sawmill.getOutputCount(),
                  processing: sawmill.isProcessing(),
                }
              : null,
          },
          jomonStats: {
            aliveBoars: this.jomonSystem.getAliveBoarCount(),
            matureTrees: this.jomonSystem.getMatureTreeCount(),
            waitingCustomerOrder: this.jomonSystem.getWaitingCustomerOrder(),
            servedCount: this.jomonSystem.getServedCount(),
          },
          playerPos: {
            x: Number(this.player.position.x.toFixed(2)),
            z: Number(this.player.position.z.toFixed(2)),
          },
          playerToolAction: this.player.getActiveToolAction(),
          workerToolActions: this.automation.getActiveWorkerToolCounts(),
          coreUpgradeCap: getEraCoreUpgradeCap(this.currentEraIndex),
          eraStations: this.era234System.stations.map((st) => ({
            id: st.config.id,
            input: st.getInputCount(),
            secondaryInput: st.getSecondaryInputCount(),
            output: st.getOutputCount(),
            processing: st.isProcessing(),
          })),
          shipmentDock: this.era234System.getShipmentStatus(),
          era234Nodes: this.era234System.getActiveNodeStats(),
          damagedBoars: this.jomonSystem.getDamagedBoarCount(),
          damagedTrees: this.jomonSystem.getDamagedTreeCount(),
          fallingTrees: this.jomonSystem.getFallingTreeCount(),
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
          loadedSpriteCount: this.assetManager.getLoadedCount(),
          feverRemainingSec: Number(this.feverRemainingSec.toFixed(2)),
          feverMultiplier: this.feverRemainingSec > 0 ? 3.0 : 1.0,
          vipActive: this.vipVisitor.isActive(),
          playElapsedSec: Number(this.playElapsedSec.toFixed(2)),
          vipCooldownRemaining: Number(this.vipCooldownRemaining.toFixed(2)),
          vipPos: this.vipVisitor.getPosition(),
          campfireZones: campfire
            ? {
                input: {
                  x: Number(campfire.config.inputZonePos.x.toFixed(2)),
                  z: Number(campfire.config.inputZonePos.z.toFixed(2)),
                },
                station: {
                  x: Number(campfire.config.stationPos.x.toFixed(2)),
                  z: Number(campfire.config.stationPos.z.toFixed(2)),
                },
                output: {
                  x: Number(campfire.config.outputZonePos.x.toFixed(2)),
                  z: Number(campfire.config.outputZonePos.z.toFixed(2)),
                },
              }
            : null,
          sawmillZones: sawmill
            ? {
                input: {
                  x: Number(sawmill.config.inputZonePos.x.toFixed(2)),
                  z: Number(sawmill.config.inputZonePos.z.toFixed(2)),
                },
                station: {
                  x: Number(sawmill.config.stationPos.x.toFixed(2)),
                  z: Number(sawmill.config.stationPos.z.toFixed(2)),
                },
                output: {
                  x: Number(sawmill.config.outputZonePos.x.toFixed(2)),
                  z: Number(sawmill.config.outputZonePos.z.toFixed(2)),
                },
              }
            : null,
          vendorSpotPos: (() => {
            const vp =
              era.id === 'jomon'
                ? this.jomonSystem.vendorSpotPos
                : this.era234System.vendorSpotPos;
            return {
              x: Number((vp ? vp.x : 0).toFixed(2)),
              z: Number((vp ? vp.z : 0).toFixed(2)),
            };
          })(),
          currencyTowerPos: {
            x: Number(towerPos.x.toFixed(2)),
            z: Number(towerPos.z.toFixed(2)),
          },
          unlockedTriviaCount: this.unlockedTriviaIds.size,
          highestEraIndex: this.highestEraIndex,
          soundEnabled: this.juice.isSoundEnabled(),
          hapticsEnabled: this.juice.isHapticsEnabled(),
          anyPhase4ModalOpen: this.phase4Ui.isAnyModalOpen(),
          upgradeLevels: {
            speed: this.speedLevel,
            carry: this.carryLevel,
            gatherPower: this.gatherPowerLevel,
            staffAbility: this.staffAbilityLevel,
          },
          playerMoveSpeed: Number(this.player.getMoveSpeed().toFixed(2)),
          gatherPowerDamage: getGatherPowerDamage(this.gatherPowerLevel),
          staffCarryMax: this.automation.getStaffStats().carryMax,
          staffSpeedMult: Number(this.automation.getStaffStats().speedMult.toFixed(2)),
          worldScale: era.worldScale,
          islandBounds: this.world.getIslandBounds(),
          upgradeTentPos: {
            x: Number(this.world.upgradeTentPos.x.toFixed(2)),
            z: Number(this.world.upgradeTentPos.z.toFixed(2)),
          },
          offscreenIndicators: this.offscreenIndicators.getActiveSnapshot(),
          upgradeModalOpen: this.hud.isUpgradeModalOpen(),
          dashReady: this.player.getDashHudState().ready,
          dashCooldownSec: Number(this.player.getDashHudState().cooldownRemaining.toFixed(2)),
          rareActive: this.rareEncounter.isActive(),
          rareName: this.rareEncounter.getActiveInfo()?.label ?? '',
          rareHp: this.rareEncounter.getActiveInfo()?.hp ?? 0,
          rarePos: (() => {
            const ri = this.rareEncounter.getActiveInfo();
            return ri ? { x: Number(ri.x.toFixed(2)), z: Number(ri.z.toFixed(2)) } : null;
          })(),
          activeWeather: this.weatherSystem.getHudSnapshot().kind,
          weatherRemainingSec: this.weatherSystem.getHudSnapshot().remainingSec,
          selectedPolicies: Array.from(this.selectedPolicyIds),
          pendingPolicyPicks: this.pendingPolicyPicks,
          visiblePads: this.world.pads
            .filter((p) => p.visible)
            .map((p) => ({
              id: p.config.id,
              name: p.config.name,
              worldX: Number(p.worldX.toFixed(2)),
              worldZ: Number(p.worldZ.toFixed(2)),
              remainingCost: p.remainingCost,
              remainingMaterials: { ...p.remainingMaterials },
            })),
          frontier: (() => {
            const fs = this.frontierSystem.getStateSnapshot(this.player.position);
            return {
              clearedZones: fs.clearedZones,
              totalZones: fs.totalZones,
              activeZoneIndex: fs.activeZoneIndex,
              playerCurrentZone: fs.playerCurrentZone,
              playerCurrentArea: fs.playerCurrentArea,
              currentZoneName: fs.currentZoneName,
              activeMissionHasTalked: fs.activeMissionHasTalked,
              isEraCompleted: fs.isEraCompleted,
              activeGatePos: fs.activeGate
                ? {
                    x: Number(fs.activeGate.worldX.toFixed(2)),
                    z: Number(fs.activeGate.worldZ.toFixed(2)),
                  }
                : null,
              activeBuff: fs.activeBuff
                ? `${fs.activeBuff.kind}:${Math.ceil(fs.activeBuff.remainingSec)}s`
                : null,
            };
          })(),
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
        const unlockedNow = this.world.forceUnlockPad(target);
        this.handlePadInvestOutcome(target, unlockedNow);
        return target.config.id;
      },
      unlockNextFrontierGate: () => {
        return this.debugUnlockNextFrontierGate(false);
      },
      clearCurrentEra: () => {
        this.debugClearCurrentEraAllAreas();
      },
      unlockAllEras: () => {
        this.debugUnlockAllEras();
      },
      openWarpScreen: () => {
        this.openEraWarpScreen();
      },
      openActiveVillagerDialogue: () => {
        const snap = this.frontierSystem.getStateSnapshot(this.player.position);
        if (!snap.activeZone) return false;
        this.openVillagerDialogue(snap.activeZone);
        return true;
      },
      triggerWallNow: () => {
        this.triggerWallEvent();
      },
      spawnVipNow: () => {
        this.vipVisitor.spawn();
        this.juice.playVipAppear();
        this.phase4Ui.updateLiveBanners(
          this.vipVisitor.isActive(),
          this.feverRemainingSec,
          this.pendingPolicyPicks
        );
      },
      triggerDash: () => {
        return this.triggerPlayerDash();
      },
      spawnRareNow: () => {
        this.rareEncounter.forceSpawnNear(
          this.player.position.x,
          this.player.position.z,
          this.world.clampWalkablePosition,
          this.world.upgradeTentPos
        );
        this.juice.playRareAppear();
      },
      openPolicyModalNow: () => {
        this.openPolicyChoiceModal(true);
      },
      triggerWeatherNow: () => {
        const toast = this.weatherSystem.forceTriggerNext();
        this.juice.playWeatherShift();
        this.hud.showTriviaToast(toast);
        return toast;
      },
      simulateOffline: (seconds: number) => {
        this.simulateOffline(seconds);
      },
      resetSave: () => {
        this.resetSave();
      },
      teleportPlayer: (x: number, z: number) => {
        this.player.setPosition(x, z);
        this.isoCamera.snapTo(x, z);
      },
      purchaseUpgrade: (id: string) => {
        this.handlePurchaseUpgrade(id);
      },
      testHybridSpriteSwap: (id: string, dataUrl: string) => {
        return this.testHybridSpriteSwap(id, dataUrl);
      },
    };
  }

  /**
   * 検証・動的差し替え用：指定IDへランタイムPNG(dataUrl)を登録し、
   * 現在の進行状態を保持したままワールドのハイブリッドスプライトを再アタッチする。
   */
  private testHybridSpriteSwap(id: string, dataUrl: string): boolean {
    const era = this.getCurrentEra();
    const existingIdx = this.runtimeTestAssets.findIndex((a) => a.era === era.id && a.id === id);
    if (existingIdx >= 0) {
      this.runtimeTestAssets[existingIdx] = { era: era.id, id, url: dataUrl };
    } else {
      this.runtimeTestAssets.push({ era: era.id, id, url: dataUrl });
    }

    const padStates = this.world.exportPadStates();
    const frontierState = this.frontierSystem.exportSaveState(this.frontierSaveState);
    const stationStates = {
      ...this.jomonSystem.exportStationStates(),
      ...this.era234System.exportStationStates(),
    };
    const carriedItems = this.player.getCarriedItemsSnapshot();
    const px = this.player.position.x;
    const pz = this.player.position.z;
    const towerBales = this.currencySystem.getTowerCount();
    const vipWasActive = this.vipVisitor.isActive();

    this.scene.remove(
      this.player.group,
      this.player.cargoGroup,
      this.player.dustGroup,
      this.levelUpFx.group,
      this.vipVisitor.group,
      this.world.rootGroup,
      this.frontierSystem.rootGroup,
      this.jomonSystem.group,
      this.era234System.group,
      this.currencySystem.group,
      this.automation.group,
      this.wallSystem.group,
      this.treasureSystem.group,
      this.rareEncounter.group,
      this.weatherSystem.group
    );
    this.weatherSystem.dispose();
    this.rareEncounter.dispose();
    this.treasureSystem.dispose();
    this.wallSystem.dispose();
    this.automation.dispose();
    this.era234System.dispose();
    this.jomonSystem.dispose();
    this.frontierSystem.dispose();
    this.world.dispose();
    this.currencySystem.dispose();
    this.vipVisitor.dispose();
    this.levelUpFx.dispose();
    this.player.dispose();
    this.assetManager.dispose();
    this.palette.dispose();

    this.palette = new ToonMaterialPalette();
    this.assetManager = new AssetManager();
    for (const entry of this.runtimeTestAssets) {
      this.assetManager.registerRuntimeAsset(entry.era, entry.id, entry.url);
    }

    this.player = new PlayerController(this.palette, era, this.assetManager);
    this.player.setUpgradeLevels(this.carryLevel, this.speedLevel, this.gatherPowerLevel);
    this.player.setPosition(px, pz);
    if (carriedItems.length > 0) {
      this.player.restoreCargoItems(carriedItems, era.starterCropValue);
    }
    this.levelUpFx = new LevelUpEffectSystem();
    const vipCoords = this.getVipSpawnCoords(era);
    this.vipVisitor = new VipVisitor(
      this.palette,
      vipCoords.x,
      vipCoords.z,
      era.id,
      this.assetManager
    );
    if (vipWasActive) {
      this.vipVisitor.spawn();
    }
    this.world = new IslandWorld(era, this.palette, this.assetManager);
    this.frontierSystem = new FrontierSystem(era, this.palette);
    this.world.setExtraWalkableCheck(this.checkFrontierWalkable);
    this.frontierSystem.restoreSaveState(frontierState);
    this.jomonSystem = new JomonWildernessSystem(era, this.palette, this.assetManager);
    this.era234System = new Era234FieldSystem(era, this.palette, this.assetManager);
    const towerCoords = this.getCurrencyTowerCoords(era);
    this.currencySystem = new CurrencySystem(
      this.palette,
      era,
      towerCoords.x,
      towerCoords.z,
      this.assetManager
    );
    if (towerBales > 0) {
      this.currencySystem.addTowerBales(towerBales);
    }
    this.automation = new AutomationSystem(
      era,
      this.palette,
      this.world,
      this.currencySystem,
      this.jomonSystem,
      this.era234System,
      this.assetManager
    );
    this.automation.setStaffUpgradeLevel(this.staffAbilityLevel);
    if (this.feverRemainingSec > 0) {
      this.automation.setFeverMultiplier(3.0);
    }
    this.wallSystem = new WallBottleneckSystem(era, this.palette);
    this.treasureSystem = new GoldenTreasureSystem(era, this.palette);
    this.rareEncounter = new RareEncounterSystem(era, this.palette);
    this.weatherSystem = new WeatherEventSystem(era);
    this.sunLight.color.copy(this.sunLightBaseColor);
    this.sunLight.intensity = 1.38;

    this.world.restoreSavedState(
      new Set(padStates.unlockedPlotIds),
      padStates.plotRemainingCosts,
      padStates.plotLevels,
      padStates.plotRemainingMaterials
    );
    this.jomonSystem.syncUnlockedPlots(this.world.pads);
    this.jomonSystem.restoreStationStates(stationStates);
    this.era234System.restoreStationStates(stationStates);
    if (this.wallTriggeredInCurrentEra && this.currentEraIndex < ALL_ERAS.length - 1) {
      this.wallSystem.activateWall();
    }
    this.recomputePolicyBuffs();

    this.scene.add(
      this.player.group,
      this.player.cargoGroup,
      this.player.dustGroup,
      this.levelUpFx.group,
      this.vipVisitor.group,
      this.world.rootGroup,
      this.frontierSystem.rootGroup,
      this.jomonSystem.group,
      this.era234System.group,
      this.currencySystem.group,
      this.automation.group,
      this.wallSystem.group,
      this.treasureSystem.group,
      this.rareEncounter.group,
      this.weatherSystem.group
    );

    return this.assetManager.hasAsset(era.id, id);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new JapanHistoryAutomationGame();
});
