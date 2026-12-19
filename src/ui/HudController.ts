import type { EraConfig } from '../types/game';
import type { ManagerBadge } from '../world/AutomationSystem';
import {
  ICON_DASH_SVG,
  ICON_FOLLOW_SVG,
  ICON_MINUS_SVG,
  ICON_OVERVIEW_SVG,
  ICON_PLUS_SVG,
  ICON_QUEST_SVG,
  ICON_ROTATE_3D_SVG,
  ICON_UPGRADE_SVG,
  getCarryBagSvg,
  getEraCurrencySvg,
} from './GameIcons';

export interface UpgradeRowData {
  id: string;
  section: 'player' | 'facility';
  icon: string;
  title: string;
  effectText: string;
  level: number;
  maxLevel: number;
  cost: number;
}

/** RPG開拓ルートストリップ＆祠バフ表示のビューモデル */
export interface FrontierHudState {
  currentZoneIndex: number;
  clearedZones: number;
  currentZoneName: string;
  nextGateLabel: string | null;
  activeBuffText: string | null;
}

/** RPG関所ミッションの必要資源・通貨1件分 */
export interface FrontierMissionRequirementView {
  icon: string;
  label: string;
  remaining: number;
  total: number;
}

/** RPG関所ミッションバナーのビューモデル */
export interface FrontierMissionBannerState {
  visible: boolean;
  zoneName: string;
  guideName: string;
  guideLine: string;
  requirements: FrontierMissionRequirementView[];
  rewardText: string;
  readyToClear: boolean;
}

type UpgradeFilter = 'all' | 'player' | 'facility';

function formatZoneDisplayName(name: string, currentZoneIndex: number): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return currentZoneIndex <= 0 ? '⚔️ 拠点エリア' : `🗺️ 開拓エリア ${currentZoneIndex}`;
  }
  if (/^[\p{Extended_Pictographic}]/u.test(trimmed)) {
    return trimmed;
  }
  return currentZoneIndex <= 0 ? `⚔️ ${trimmed}` : `🗺️ ${trimmed}`;
}

function formatCompactQuestText(msg: string): string {
  const clean = msg.replace(/\s+/g, ' ').trim();
  if (clean.length <= 18) return clean;
  return `${clean.slice(0, 17)}…`;
}

function formatIncomeRate(rate: number): string {
  if (rate >= 1000) return `+${(rate / 1000).toFixed(1)}K/s`;
  if (rate >= 10) return `+${Math.round(rate)}/s`;
  return `+${rate.toFixed(1)}/s`;
}

/**
 * 9:16 縦画面セーフエリア対応 HUD ＋ アップグレードモーダル管理
 * - 値が変化した項目のみDOM更新し、60fpsのレイアウト負担を抑える
 * - アップグレード一覧は構造変化時のみ行を生成し、通貨変動時はボタン状態のみ更新する
 */
export class HudController {
  private readonly currencyPill = document.getElementById('currency-pill')!;
  private readonly currencyIcon = document.getElementById('currency-icon')!;
  private readonly currencyLabel = document.getElementById('currency-label')!;
  private readonly currencyRate = document.getElementById('currency-rate') as HTMLElement | null;
  private readonly currencyValue = document.getElementById('currency-value')!;
  private readonly currencyUnit = document.getElementById('currency-unit')!;

  private readonly carryPill = document.getElementById('carry-pill') as HTMLButtonElement;
  private readonly carryIcon = document.getElementById('carry-icon')!;
  private readonly carryValue = document.getElementById('carry-value')!;
  private readonly carryMaxBadge = document.getElementById('carry-max-badge')!;
  private readonly carryMiniFill = document.getElementById('carry-mini-fill') as HTMLElement | null;
  private readonly carryRecycleBar = document.getElementById('carry-recycle-bar') as HTMLElement | null;
  private readonly carryRecycleSummary = document.getElementById('carry-recycle-summary') as HTMLElement | null;
  private readonly carryRecycleConfirm = document.getElementById('carry-recycle-confirm') as HTMLButtonElement | null;
  private readonly carryRecycleCancel = document.getElementById('carry-recycle-cancel') as HTMLButtonElement | null;

  private readonly eraLevel = document.getElementById('era-level')!;
  private readonly eraName = document.getElementById('era-name')!;
  private readonly eraProgressFill = document.getElementById('era-progress-fill')!;
  private readonly eraProgressText = document.getElementById('era-progress-text')!;

  private readonly buffBadgesEl = document.getElementById('buff-badges')!;
  private readonly frontierShrineBuff = document.getElementById('frontier-shrine-buff') as HTMLElement | null;
  private readonly weatherChip = document.getElementById('weather-chip') as HTMLElement | null;
  private readonly aiAutoBtn = document.getElementById('ai-auto-btn') as HTMLButtonElement;
  private readonly evolveEraBtn = document.getElementById('evolve-era-btn') as HTMLButtonElement;
  private readonly eraFlashEl = document.getElementById('era-flash')!;
  private readonly rushVignetteEl = document.getElementById('rush-vignette') as HTMLElement | null;

  private readonly frontierRouteStrip = document.getElementById('frontier-route-strip') as HTMLButtonElement | null;
  private readonly frontierZoneLabel = document.getElementById('frontier-zone-label') as HTMLElement | null;
  private readonly frontierStepNodes = Array.from(
    document.querySelectorAll<HTMLElement>('#frontier-route-strip .frontier-step-node[data-zone]')
  );
  private readonly frontierStepLines = Array.from(
    document.querySelectorAll<HTMLElement>('#frontier-route-strip .frontier-step-line[data-line]')
  );

  private readonly frontierMissionBanner = document.getElementById('frontier-mission-banner') as HTMLElement | null;
  private readonly frontierMissionGuide = document.getElementById('frontier-mission-guide') as HTMLElement | null;
  private readonly frontierMissionZone = document.getElementById('frontier-mission-zone') as HTMLElement | null;
  private readonly frontierMissionClose = document.getElementById('frontier-mission-close') as HTMLButtonElement | null;
  private readonly frontierMissionLine = document.getElementById('frontier-mission-line') as HTMLElement | null;
  private readonly frontierMissionReqs = document.getElementById('frontier-mission-reqs') as HTMLElement | null;
  private readonly frontierMissionReward = document.getElementById('frontier-mission-reward') as HTMLElement | null;

  private readonly frontierDiscoveryBanner = document.getElementById('frontier-discovery-banner') as HTMLElement | null;
  private readonly frontierDiscoveryTitle = document.getElementById('frontier-discovery-title') as HTMLElement | null;
  private readonly frontierDiscoverySubtitle = document.getElementById('frontier-discovery-subtitle') as HTMLElement | null;

  private readonly questMiniRow = document.getElementById('quest-mini-row') as HTMLElement | null;
  private readonly questMiniChip = document.getElementById('quest-mini-chip') as HTMLButtonElement | null;
  private readonly questMiniFill = document.getElementById('quest-mini-fill') as HTMLElement | null;
  private readonly questMiniHide = document.getElementById('quest-mini-hide') as HTMLButtonElement | null;
  private readonly questMiniText = document.getElementById('quest-mini-text') as HTMLElement | null;
  private readonly questMiniReward = document.getElementById('quest-mini-reward') as HTMLElement | null;

  private readonly comboRushHud = document.getElementById('combo-rush-hud') as HTMLElement | null;
  private readonly comboCountText = document.getElementById('combo-count-text') as HTMLElement | null;
  private readonly comboTierBadge = document.getElementById('combo-tier-badge') as HTMLElement | null;
  private readonly rushStatusText = document.getElementById('rush-status-text') as HTMLElement | null;
  private readonly comboRushFill = document.getElementById('combo-rush-fill') as HTMLElement | null;

  private readonly upgradeButton = document.getElementById('upgrade-button') as HTMLButtonElement;
  private readonly upgradeFabIcon = document.getElementById('upgrade-fab-icon') as HTMLElement | null;
  private readonly upgradeHint = document.getElementById('upgrade-hint')!;
  private readonly upgradeDot = document.getElementById('upgrade-dot')!;
  private readonly dashButton = document.getElementById('dash-button') as HTMLButtonElement | null;
  private readonly dashFabIcon = document.getElementById('dash-fab-icon') as HTMLElement | null;
  private readonly dashCdOverlay = document.getElementById('dash-cd-overlay') as HTMLElement | null;
  private readonly dashCdText = document.getElementById('dash-cd-text') as HTMLElement | null;
  private readonly dashLabel = document.getElementById('dash-label') as HTMLElement | null;
  private readonly questButton = document.getElementById('quest-button') as HTMLButtonElement;
  private readonly questFabIcon = document.getElementById('quest-fab-icon') as HTMLElement | null;
  private readonly questText = document.getElementById('quest-text')!;

  private readonly triviaToast = document.getElementById('trivia-toast')!;
  private readonly triviaToastText = document.getElementById('trivia-toast-text')!;
  private readonly triviaCloseBtn = document.getElementById('trivia-close-btn') as HTMLButtonElement | null;

  private readonly upgradeModal = document.getElementById('upgrade-modal') as HTMLDialogElement;
  private readonly upgradeClose = document.getElementById('upgrade-close') as HTMLButtonElement;
  private readonly upgradeCurrencyEl = document.getElementById('upgrade-currency')!;
  private readonly upgradeListEl = document.getElementById('upgrade-list')!;
  private readonly overviewBtn = document.getElementById('overview-btn') as HTMLButtonElement | null;
  private readonly rotateCamBtn = document.getElementById('rotate-cam-btn') as HTMLButtonElement | null;
  private readonly zoomInBtn = document.getElementById('zoom-in-btn') as HTMLButtonElement | null;
  private readonly zoomOutBtn = document.getElementById('zoom-out-btn') as HTMLButtonElement | null;
  private readonly upgradeFilterTabs = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.upgrade-tab-btn[data-filter]')
  );

  private lastCurrency = -1;
  private targetCurrency = 0;
  private displayedCurrency = 0;
  private lastRenderedCurrency = -1;
  private lastIncomeText = '';
  private lastCarry = -1;
  private lastMaxCarry = -1;
  private carryRecycleOpen = false;
  private lastRecycleBarText = '';
  private lastRecycleBtnText = '';
  private lastUnlockedCount = -1;
  private lastEraIndex = -1;
  private lastQuest = '';
  private lastMissionText = '';
  private lastMissionReward = '';
  private lastMissionPct = -1;
  private lastMissionCleared = false;
  private lastComboRushVisible = false;
  private lastComboCount = -1;
  private lastComboLine = '';
  private lastTierLine = '';
  private lastRushLine = '';
  private lastRushPct = -1;
  private lastRushActive = false;
  private comboPopTimer: number | null = null;
  private lastBuffKey = '';
  private lastWeatherKey = '';
  private lastDashReady: boolean | null = null;
  private lastDashActive: boolean | null = null;
  private lastDashDeg = -1;
  private lastDashText = '';
  private lastAiVisible: boolean | null = null;
  private lastAiOn: boolean | null = null;
  private lastEvolveText = '';
  private lastAffordableCount = -1;
  private lastStructureKey = '';
  private activeUpgradeFilter: UpgradeFilter = 'all';
  private latestRows: UpgradeRowData[] = [];
  private currentEraId: EraConfig['id'] = 'jomon';
  private hasCustomCarryItem = false;

  private currencyPopTimer: number | null = null;
  private carryPopTimer: number | null = null;
  private triviaHideTimer: number | null = null;
  private frontierDiscoveryTimer: number | null = null;
  private readonly triviaQueue: string[] = [];
  private activeTriviaText: string | null = null;

  private lastFrontierRouteKey = '';
  private lastFrontierBuffText = '';
  private lastMissionBannerVisible = false;
  private lastMissionBannerKey = '';
  private lastMissionReqsKey = '';
  private activeMissionZoneName = '';
  private dismissedMissionZone = '';
  private debugFrontierObserver: MutationObserver | null = null;

  private readonly rowButtons = new Map<string, { btn: HTMLButtonElement; cost: number; maxed: boolean }>();

  private currentCurrencyUnit = '俵';
  private currentCurrencyIcon = '🌾';
  private defaultResourceIcon = '🌾';
  private lastCarryIcon = '';

  private readonly onPurchaseUpgrade: (id: string) => void;
  /** RPG開拓ルートストリップタップ時のコールバック */
  public onFrontierRouteTap?: () => void;
  /** 設定デバッグ「⚔️ 次の関所を解放」ボタン押下時のコールバック */
  public onDebugUnlockFrontier?: () => void;

  constructor(callbacks: {
    onOpenUpgrade: () => void;
    onCloseUpgrade: () => void;
    onPurchaseUpgrade: (id: string) => void;
    onToggleAiAuto: () => void;
    onEvolveEra: () => void;
    onQuestTap: () => void;
    onDashTap?: () => void;
    onRecycleCarry?: () => void;
    onToggleOverview?: () => void;
    onRotateCamera?: () => void;
    onZoomIn?: () => void;
    onZoomOut?: () => void;
    onFrontierRouteTap?: () => void;
    onDebugUnlockFrontier?: () => void;
  }) {
    this.onPurchaseUpgrade = callbacks.onPurchaseUpgrade;
    this.onFrontierRouteTap = callbacks.onFrontierRouteTap;
    this.onDebugUnlockFrontier = callbacks.onDebugUnlockFrontier;

    // カスタムSVGゲームアイコンを設定
    if (this.upgradeFabIcon) this.upgradeFabIcon.innerHTML = ICON_UPGRADE_SVG;
    if (this.questFabIcon) this.questFabIcon.innerHTML = ICON_QUEST_SVG;
    if (this.dashFabIcon) this.dashFabIcon.innerHTML = ICON_DASH_SVG;
    if (this.zoomInBtn) this.zoomInBtn.innerHTML = ICON_PLUS_SVG;
    if (this.zoomOutBtn) this.zoomOutBtn.innerHTML = ICON_MINUS_SVG;
    if (this.overviewBtn) this.overviewBtn.innerHTML = ICON_OVERVIEW_SVG;
    if (this.rotateCamBtn) this.rotateCamBtn.innerHTML = ICON_ROTATE_3D_SVG;

    this.upgradeButton.addEventListener('click', () => {
      callbacks.onOpenUpgrade();
    });
    this.upgradeClose.addEventListener('click', () => {
      this.closeUpgradeModal();
    });

    // native <dialog closedby="any"> のフォールバック（未対応ブラウザでのみポインター座標判定でライトディスミス）
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (ev: PointerEvent): boolean => {
        const rect = this.upgradeModal.getBoundingClientRect();
        return ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom;
      };
      this.upgradeModal.addEventListener('pointerdown', (ev) => {
        pressedOutside = isOutside(ev);
      });
      this.upgradeModal.addEventListener('pointerup', (ev) => {
        if (pressedOutside && isOutside(ev)) {
          this.closeUpgradeModal();
        }
        pressedOutside = false;
      });
    }

    this.upgradeModal.addEventListener('close', () => {
      this.upgradeModal.returnValue = '';
      callbacks.onCloseUpgrade();
    });

    for (const tabBtn of this.upgradeFilterTabs) {
      tabBtn.addEventListener('click', () => {
        const nextFilter = (tabBtn.dataset.filter as UpgradeFilter | undefined) ?? 'all';
        if (nextFilter === this.activeUpgradeFilter) return;
        this.activeUpgradeFilter = nextFilter;
        for (const btn of this.upgradeFilterTabs) {
          const active = btn.dataset.filter === nextFilter;
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-selected', String(active));
        }
        if (this.latestRows.length > 0) {
          this.rebuildUpgradeRows(this.latestRows);
          for (const entry of this.rowButtons.values()) {
            entry.btn.disabled = entry.maxed || this.lastCurrency < entry.cost;
          }
        }
      });
    }

    this.upgradeListEl.addEventListener('click', (ev) => {
      const target = ev.target;
      if (!(target instanceof HTMLElement)) return;
      const btn = target.closest<HTMLButtonElement>('button[data-upgrade-id]');
      if (!btn || btn.disabled) return;
      const id = btn.dataset.upgradeId;
      if (id) {
        this.onPurchaseUpgrade(id);
      }
    });

    this.aiAutoBtn.addEventListener('click', () => {
      callbacks.onToggleAiAuto();
    });
    this.evolveEraBtn.addEventListener('click', () => {
      callbacks.onEvolveEra();
    });
    this.questButton.addEventListener('click', () => {
      callbacks.onQuestTap();
    });
    this.dashButton?.addEventListener('click', () => {
      callbacks.onDashTap?.();
    });
    this.questMiniChip?.addEventListener('click', () => {
      callbacks.onQuestTap();
    });
    this.questMiniHide?.addEventListener('click', () => {
      if (this.questMiniRow) {
        this.questMiniRow.hidden = true;
      }
    });
    this.triviaCloseBtn?.addEventListener('click', () => {
      this.dismissActiveTriviaToast();
    });
    this.carryPill.addEventListener('click', () => {
      if (this.lastCarry <= 0) {
        this.setCarryRecycleOpen(false);
        return;
      }
      this.setCarryRecycleOpen(!this.carryRecycleOpen);
    });
    this.carryRecycleConfirm?.addEventListener('click', () => {
      this.setCarryRecycleOpen(false);
      callbacks.onRecycleCarry?.();
    });
    this.carryRecycleCancel?.addEventListener('click', () => {
      this.setCarryRecycleOpen(false);
    });
    this.overviewBtn?.addEventListener('click', () => {
      callbacks.onToggleOverview?.();
    });
    this.rotateCamBtn?.addEventListener('click', () => {
      callbacks.onRotateCamera?.();
    });
    this.zoomInBtn?.addEventListener('click', () => {
      callbacks.onZoomIn?.();
    });
    this.zoomOutBtn?.addEventListener('click', () => {
      callbacks.onZoomOut?.();
    });
    this.frontierRouteStrip?.addEventListener('click', () => {
      this.dismissedMissionZone = '';
      this.onFrontierRouteTap?.();
    });
    this.frontierMissionClose?.addEventListener('click', () => {
      this.dismissedMissionZone = this.activeMissionZoneName;
      this.lastMissionBannerVisible = false;
      this.lastMissionBannerKey = '';
      if (this.frontierMissionBanner) {
        this.frontierMissionBanner.hidden = true;
      }
    });

    // 設定＆デバッグモーダル（動的生成）に「⚔️ 次の関所を解放」ボタンを組み込む
    this.initDebugFrontierButtonMount();
  }

  private initDebugFrontierButtonMount(): void {
    if (this.tryMountDebugFrontierButton()) return;
    queueMicrotask(() => {
      this.tryMountDebugFrontierButton();
    });
    const root = document.getElementById('game-root') ?? document.body;
    if (!root || typeof MutationObserver === 'undefined') return;
    this.debugFrontierObserver = new MutationObserver(() => {
      if (this.tryMountDebugFrontierButton()) {
        this.debugFrontierObserver?.disconnect();
        this.debugFrontierObserver = null;
      }
    });
    this.debugFrontierObserver.observe(root, { childList: true });
  }

  private tryMountDebugFrontierButton(): boolean {
    const existing = document.getElementById('debug-unlock-frontier-btn');
    if (existing) return true;
    const grid = document.querySelector<HTMLElement>('#settings-modal .debug-btn-grid');
    if (!grid) return false;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'debug-unlock-frontier-btn';
    btn.className = 'debug-btn debug-btn--wide frontier-debug-btn';
    btn.textContent = '⚔️ 次の関所を解放';
    btn.addEventListener('click', () => {
      this.onDebugUnlockFrontier?.();
    });
    grid.appendChild(btn);
    return true;
  }

  public setOverviewActive(active: boolean): void {
    if (!this.overviewBtn) return;
    this.overviewBtn.classList.toggle('is-active', active);
    this.overviewBtn.setAttribute('aria-pressed', String(active));
    this.overviewBtn.innerHTML = active ? ICON_FOLLOW_SVG : ICON_OVERVIEW_SVG;
    this.overviewBtn.setAttribute('aria-label', active ? 'プレイヤー視点に戻る' : '島全体を見渡す');
  }

  private setCarryRecycleOpen(open: boolean): void {
    this.carryRecycleOpen = open;
    this.carryPill.setAttribute('aria-expanded', String(open));
    if (this.carryRecycleBar) {
      this.carryRecycleBar.hidden = !open;
    }
  }

  public applyEraTheme(era: EraConfig): void {
    document.getElementById('game-root')?.setAttribute('data-era', era.id);

    this.currentEraId = era.id;
    this.currentCurrencyIcon = era.currencyIcon;
    this.currentCurrencyUnit = era.currencyUnit;
    this.defaultResourceIcon = era.resourceIcon;
    this.lastCarryIcon = era.resourceIcon;
    this.hasCustomCarryItem = false;

    this.currencyIcon.innerHTML = getEraCurrencySvg(era.id);
    this.currencyLabel.textContent = era.currencyName;
    this.currencyUnit.textContent = era.currencyUnit;
    this.carryIcon.innerHTML = getCarryBagSvg(era.id);
    this.eraName.textContent = era.shortName;
    if (this.dashLabel) {
      this.dashLabel.textContent =
        era.id === 'edo'
          ? '瞬歩'
          : era.id === 'meiji'
            ? '蒸気'
            : era.id === 'reiwa'
              ? 'ワープ'
              : '疾風';
    }

    // 時代変更時に進捗表示を強制再同期
    this.setCarryRecycleOpen(false);
    this.targetCurrency = 0;
    this.displayedCurrency = 0;
    this.lastRenderedCurrency = -1;
    this.lastUnlockedCount = -1;
    this.lastEraIndex = era.index;
    this.lastStructureKey = '';
    if (this.questMiniRow) {
      this.questMiniRow.hidden = false;
    }

    // 時代切替時に関所バナー・解放アナウンスをリセット
    this.dismissedMissionZone = '';
    this.activeMissionZoneName = '';
    this.lastMissionBannerVisible = false;
    this.lastMissionBannerKey = '';
    this.lastMissionReqsKey = '';
    if (this.frontierMissionBanner) {
      this.frontierMissionBanner.hidden = true;
    }
    if (this.frontierDiscoveryTimer !== null) {
      window.clearTimeout(this.frontierDiscoveryTimer);
      this.frontierDiscoveryTimer = null;
    }
    if (this.frontierDiscoveryBanner) {
      this.frontierDiscoveryBanner.hidden = true;
    }

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', `#${era.skyColor.toString(16).padStart(6, '0')}`);
    }
  }

  public playEraFlash(): void {
    this.eraFlashEl.classList.remove('play');
    void this.eraFlashEl.offsetHeight;
    this.eraFlashEl.classList.add('play');
  }

  public isUpgradeModalOpen(): boolean {
    return this.upgradeModal.open;
  }

  public openUpgradeModal(rows: UpgradeRowData[], structureKey: string, currency: number): void {
    this.syncUpgradeModal(rows, structureKey, currency, true);
    if (!this.upgradeModal.open) {
      this.upgradeModal.showModal();
    }
  }

  public closeUpgradeModal(): void {
    if (this.upgradeModal.open) {
      this.upgradeModal.close();
    }
  }

  /** モーダル表示中の通貨・強化状態同期（構造不変時はボタン状態だけ更新） */
  public syncUpgradeModal(rows: UpgradeRowData[], structureKey: string, currency: number, force = false): void {
    if (!force && !this.upgradeModal.open) return;

    this.latestRows = rows;
    this.upgradeCurrencyEl.textContent = `所持：${this.currentCurrencyIcon} ${currency.toLocaleString('ja-JP')} ${this.currentCurrencyUnit}`;

    if (force || structureKey !== this.lastStructureKey) {
      this.lastStructureKey = structureKey;
      this.rebuildUpgradeRows(rows);
    }

    for (const entry of this.rowButtons.values()) {
      entry.btn.disabled = entry.maxed || currency < entry.cost;
    }
  }

  private rebuildUpgradeRows(rows: UpgradeRowData[]): void {
    this.rowButtons.clear();
    const frag = document.createDocumentFragment();

    let currentSection: 'player' | 'facility' | null = null;
    for (const row of rows) {
      if (this.activeUpgradeFilter !== 'all' && row.section !== this.activeUpgradeFilter) {
        continue;
      }
      if (row.section !== currentSection) {
        currentSection = row.section;
        const secTitle = document.createElement('div');
        secTitle.className = 'upgrade-section-title';
        secTitle.textContent =
          currentSection === 'player'
            ? '⬆️ キャラ＆スタッフ強化（時代を超えて引継）'
            : '🏭 解放済みの施設・自動化強化';
        frag.appendChild(secTitle);
      }

      const rowEl = document.createElement('div');
      rowEl.className = 'upgrade-row';

      const iconEl = document.createElement('div');
      iconEl.className = 'upgrade-row-icon';
      iconEl.textContent = row.icon;

      const infoEl = document.createElement('div');
      infoEl.className = 'upgrade-row-info';
      const titleEl = document.createElement('div');
      titleEl.className = 'upgrade-row-title';
      titleEl.textContent = `${row.title} Lv.${row.level}/${row.maxLevel}`;
      const effectEl = document.createElement('div');
      effectEl.className = 'upgrade-row-effect';
      effectEl.textContent = row.effectText;

      const lvlTrack = document.createElement('div');
      lvlTrack.className = 'upgrade-lvl-track';
      const lvlFill = document.createElement('div');
      lvlFill.className = 'upgrade-lvl-fill';
      const pct = row.maxLevel > 0 ? Math.min(100, Math.round((row.level / row.maxLevel) * 100)) : 0;
      lvlFill.style.width = `${pct}%`;
      lvlTrack.appendChild(lvlFill);

      infoEl.append(titleEl, effectEl, lvlTrack);

      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.className = 'upgrade-buy';
      buyBtn.dataset.upgradeId = row.id;

      const maxed = row.level >= row.maxLevel;
      if (maxed) {
        buyBtn.classList.add('is-max');
        buyBtn.textContent = 'MAX';
        buyBtn.disabled = true;
      } else {
        buyBtn.textContent = `${this.currentCurrencyIcon} ${row.cost.toLocaleString('ja-JP')}${this.currentCurrencyUnit}\n強化`;
      }

      this.rowButtons.set(row.id, { btn: buyBtn, cost: row.cost, maxed });
      rowEl.append(iconEl, infoEl, buyBtn);
      frag.appendChild(rowEl);
    }

    if (frag.childNodes.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'upgrade-empty-note';
      empty.textContent = '該当カテゴリの施設をフィールドで解放すると強化できます！';
      frag.appendChild(empty);
    }

    this.upgradeListEl.replaceChildren(frag);
  }

  public updateStats(params: {
    eraIndex: number;
    currency: number;
    incomePerSec?: number;
    carryCount: number;
    maxCarry: number;
    carrySalvageEstimate?: number;
    carryIconOverride?: string;
    unlockedCount: number;
    totalPlots: number;
    questMessage: string;
    affordableUpgrades: number;
    managerBadges: ManagerBadge[];
    aiAvailable: boolean;
    aiEnabled: boolean;
    nextEraName: string | null;
    evolveDecisionTitle?: string | null;
    microMission?: {
      text: string;
      progressRatio: number;
      rewardText: string;
      streak: number;
      justCleared: boolean;
    };
    comboRush?: {
      visible: boolean;
      comboCount: number;
      comboMult: number;
      tierLabel: string;
      rushCharge: number;
      rushActive: boolean;
      rushRemainingSec: number;
    };
    dashState?: {
      ready: boolean;
      active: boolean;
      cooldownRemaining: number;
      cooldownTotal: number;
    };
    weather?: {
      active: boolean;
      kind: string;
      badgeText: string;
      remainingSec: number;
    };
  }): void {
    const {
      eraIndex,
      currency,
      incomePerSec = 0,
      carryCount,
      maxCarry,
      carrySalvageEstimate = 0,
      carryIconOverride,
      unlockedCount,
      totalPlots,
      questMessage,
      affordableUpgrades,
      managerBadges,
      aiAvailable,
      aiEnabled,
      nextEraName,
      evolveDecisionTitle,
      microMission,
      comboRush,
      dashState,
      weather,
    } = params;

    const wantCustomCarry = Boolean(carryIconOverride);
    const nextCarryIcon = carryIconOverride ?? this.defaultResourceIcon;
    if (wantCustomCarry !== this.hasCustomCarryItem || (wantCustomCarry && nextCarryIcon !== this.lastCarryIcon)) {
      this.hasCustomCarryItem = wantCustomCarry;
      this.lastCarryIcon = nextCarryIcon;
      if (wantCustomCarry) {
        this.carryIcon.textContent = nextCarryIcon;
      } else {
        this.carryIcon.innerHTML = getCarryBagSvg(this.currentEraId);
      }
    }

    if (currency !== this.lastCurrency) {
      const increased = this.lastCurrency >= 0 && currency > this.lastCurrency;
      this.lastCurrency = currency;
      this.targetCurrency = currency;
      if (this.lastRenderedCurrency < 0) {
        this.displayedCurrency = currency;
        this.lastRenderedCurrency = currency;
        this.currencyValue.textContent = currency.toLocaleString('ja-JP');
      }
      if (increased) this.triggerPillPop(this.currencyPill, 'currency');
    }

    if (this.currencyRate) {
      const nextRateText = incomePerSec >= 0.1 ? formatIncomeRate(incomePerSec) : '';
      if (nextRateText !== this.lastIncomeText) {
        this.lastIncomeText = nextRateText;
        if (nextRateText) {
          this.currencyRate.textContent = nextRateText;
          this.currencyRate.hidden = false;
        } else {
          this.currencyRate.hidden = true;
        }
      }
    }

    if (carryCount !== this.lastCarry || maxCarry !== this.lastMaxCarry) {
      const increased = this.lastCarry >= 0 && carryCount > this.lastCarry;
      this.lastCarry = carryCount;
      this.lastMaxCarry = maxCarry;
      this.carryValue.textContent = `${carryCount}/${maxCarry}`;

      if (this.carryMiniFill) {
        const carryPct = maxCarry > 0 ? Math.min(100, Math.round((carryCount / maxCarry) * 100)) : 0;
        this.carryMiniFill.style.width = `${carryPct}%`;
      }

      const isFull = carryCount >= maxCarry;
      this.carryMaxBadge.hidden = !isFull;
      this.carryPill.classList.toggle('is-full', isFull);
      if (increased) this.triggerPillPop(this.carryPill, 'carry');
    }

    if (this.carryRecycleOpen) {
      if (carryCount <= 0) {
        this.setCarryRecycleOpen(false);
      } else {
        const sumText = `🎒 ${carryCount}個を整理`;
        if (sumText !== this.lastRecycleBarText && this.carryRecycleSummary) {
          this.lastRecycleBarText = sumText;
          this.carryRecycleSummary.textContent = sumText;
        }
        const btnText = `♻️ +${carrySalvageEstimate.toLocaleString('ja-JP')}${this.currentCurrencyUnit}で空にする`;
        if (btnText !== this.lastRecycleBtnText && this.carryRecycleConfirm) {
          this.lastRecycleBtnText = btnText;
          this.carryRecycleConfirm.textContent = btnText;
        }
      }
    }

    const ratio = totalPlots > 0 ? Math.min(1, unlockedCount / totalPlots) : 0;
    if (unlockedCount !== this.lastUnlockedCount || eraIndex !== this.lastEraIndex) {
      this.lastUnlockedCount = unlockedCount;
      this.lastEraIndex = eraIndex;
      const pct = Math.round(ratio * 100);
      this.eraLevel.textContent = `LV.${1 + unlockedCount}`;
      this.eraProgressFill.style.width = `${pct}%`;
      this.eraProgressText.textContent = `${pct}%`;
    }

    if (questMessage !== this.lastQuest) {
      this.lastQuest = questMessage;
      this.questText.textContent = questMessage;
      if (!microMission && this.questMiniText) {
        this.questMiniText.textContent = formatCompactQuestText(questMessage);
      }
    }

    // 連続プチミッションチップ更新
    if (microMission && this.questMiniText) {
      if (microMission.text !== this.lastMissionText) {
        this.lastMissionText = microMission.text;
        this.questMiniText.textContent = microMission.text;
      }
      const pct = Math.max(0, Math.min(100, Math.round(microMission.progressRatio * 100)));
      if (pct !== this.lastMissionPct && this.questMiniFill) {
        this.lastMissionPct = pct;
        this.questMiniFill.style.width = `${pct}%`;
      }
      if (microMission.rewardText !== this.lastMissionReward && this.questMiniReward) {
        this.lastMissionReward = microMission.rewardText;
        if (microMission.rewardText) {
          this.questMiniReward.textContent = microMission.rewardText;
          this.questMiniReward.hidden = false;
        } else {
          this.questMiniReward.hidden = true;
        }
      }
      if (microMission.justCleared !== this.lastMissionCleared && this.questMiniRow) {
        this.lastMissionCleared = microMission.justCleared;
        this.questMiniRow.classList.toggle('is-cleared', microMission.justCleared);
      }
    }

    // コンボ＆歴史ラッシュピル＋外周ビネット更新
    if (comboRush && this.comboRushHud) {
      if (comboRush.visible !== this.lastComboRushVisible) {
        this.lastComboRushVisible = comboRush.visible;
        this.comboRushHud.hidden = !comboRush.visible;
      }
      if (comboRush.rushActive !== this.lastRushActive) {
        this.lastRushActive = comboRush.rushActive;
        this.comboRushHud.classList.toggle('is-rush', comboRush.rushActive);
        this.rushVignetteEl?.classList.toggle('is-active', comboRush.rushActive);
      }
      if (comboRush.visible) {
        const comboLine = `🔥 ${comboRush.comboCount} COMBO`;
        if (comboLine !== this.lastComboLine && this.comboCountText) {
          this.lastComboLine = comboLine;
          this.comboCountText.textContent = comboLine;
        }
        const totalIncomeMult = comboRush.comboMult * (comboRush.rushActive ? 2 : 1);
        const multText = `×${totalIncomeMult.toFixed(1)}`;
        const tierLine = comboRush.tierLabel ? `${comboRush.tierLabel} ${multText}` : multText;
        if (tierLine !== this.lastTierLine && this.comboTierBadge) {
          this.lastTierLine = tierLine;
          this.comboTierBadge.textContent = tierLine;
        }
        const rushLine = comboRush.rushActive
          ? `⚡ ラッシュ ${Math.ceil(comboRush.rushRemainingSec)}s`
          : `RUSH ${Math.round(comboRush.rushCharge)}%`;
        if (rushLine !== this.lastRushLine && this.rushStatusText) {
          this.lastRushLine = rushLine;
          this.rushStatusText.textContent = rushLine;
        }
        const rushPct = Math.max(0, Math.min(100, Math.round(comboRush.rushCharge)));
        if (rushPct !== this.lastRushPct && this.comboRushFill) {
          this.lastRushPct = rushPct;
          this.comboRushFill.style.width = `${rushPct}%`;
        }
        if (comboRush.comboCount > this.lastComboCount && this.lastComboCount >= 0) {
          this.triggerComboPop();
        }
        this.lastComboCount = comboRush.comboCount;
      } else {
        this.lastComboCount = 0;
      }
    }

    if (affordableUpgrades !== this.lastAffordableCount) {
      this.lastAffordableCount = affordableUpgrades;
      const hasAffordable = affordableUpgrades > 0;
      this.upgradeDot.hidden = !hasAffordable;
      this.upgradeDot.textContent = String(affordableUpgrades);
      this.upgradeButton.classList.toggle('has-affordable', hasAffordable);
      this.upgradeHint.textContent = hasAffordable ? `強化 (${affordableUpgrades})` : '強化';
    }

    // 偉人バフチップ
    let buffKey = '';
    for (let i = 0; i < managerBadges.length; i++) {
      const b = managerBadges[i];
      if (b) buffKey += `${b.name}:${b.mult.toFixed(1)}|`;
    }
    if (buffKey !== this.lastBuffKey) {
      this.lastBuffKey = buffKey;
      const frag = document.createDocumentFragment();
      for (const b of managerBadges) {
        const chip = document.createElement('span');
        chip.className = 'buff-chip';
        chip.textContent = `👑 ${b.name} ×${b.mult.toFixed(1)}`;
        frag.appendChild(chip);
      }
      this.buffBadgesEl.replaceChildren(frag);
    }

    // 天候バフチップ更新
    if (this.weatherChip) {
      const nextWeatherKey =
        weather && weather.active ? `${weather.kind}:${weather.badgeText}:${weather.remainingSec}` : '';
      if (nextWeatherKey !== this.lastWeatherKey) {
        this.lastWeatherKey = nextWeatherKey;
        if (weather && weather.active) {
          this.weatherChip.textContent = `${weather.badgeText} (${weather.remainingSec}s)`;
          this.weatherChip.setAttribute('data-weather', weather.kind);
          this.weatherChip.hidden = false;
        } else {
          this.weatherChip.hidden = true;
          this.weatherChip.removeAttribute('data-weather');
        }
      }
    }

    // 疾風ダッシュボタン＆クールダウン表示更新
    if (dashState && this.dashButton) {
      if (dashState.ready !== this.lastDashReady) {
        this.lastDashReady = dashState.ready;
        this.dashButton.classList.toggle('is-ready', dashState.ready);
        this.dashButton.classList.toggle('is-cooling', !dashState.ready);
        this.dashButton.disabled = !dashState.ready;
      }
      if (dashState.active !== this.lastDashActive) {
        this.lastDashActive = dashState.active;
        this.dashButton.classList.toggle('is-dashing', dashState.active);
      }
      const total = Math.max(0.1, dashState.cooldownTotal);
      const deg = dashState.ready ? 0 : Math.min(360, Math.round((dashState.cooldownRemaining / total) * 360));
      if (deg !== this.lastDashDeg && this.dashCdOverlay) {
        this.lastDashDeg = deg;
        this.dashCdOverlay.style.setProperty('--dash-cd-deg', `${deg}deg`);
      }
      const cdText = dashState.ready ? '' : `${dashState.cooldownRemaining.toFixed(1)}s`;
      if (cdText !== this.lastDashText && this.dashCdText) {
        this.lastDashText = cdText;
        if (cdText) {
          this.dashCdText.textContent = cdText;
          this.dashCdText.hidden = false;
        } else {
          this.dashCdText.hidden = true;
        }
      }
    }

    // AI自動経営トグル
    if (aiAvailable !== this.lastAiVisible || aiEnabled !== this.lastAiOn) {
      this.lastAiVisible = aiAvailable;
      this.lastAiOn = aiEnabled;
      this.aiAutoBtn.hidden = !aiAvailable;
      this.aiAutoBtn.classList.toggle('is-on', aiEnabled);
      this.aiAutoBtn.textContent = aiEnabled ? '🤖 AI自動経営: ON' : '🤖 AI自動経営: OFF';
    }

    // 時代進化ボタン（開拓率70%以上で出現）
    let evolveText = '';
    if (ratio >= 0.7 && nextEraName) {
      evolveText = evolveDecisionTitle
        ? `⚡ 時代進化！【${evolveDecisionTitle}】`
        : `⚡ ${nextEraName}へ進む！`;
    }
    if (evolveText !== this.lastEvolveText) {
      this.lastEvolveText = evolveText;
      if (evolveText) {
        this.evolveEraBtn.hidden = false;
        this.evolveEraBtn.textContent = evolveText;
      } else {
        this.evolveEraBtn.hidden = true;
      }
    }
  }

  /**
   * RPG開拓ルート進捗ストリップ＆祠バフピルを差分更新（60fpsゼロ無駄更新）
   */
  public updateFrontierRoute(state: FrontierHudState): void {
    const clampedCurrent = Math.max(0, Math.min(3, Math.floor(state.currentZoneIndex)));
    const clampedCleared = Math.max(0, Math.min(3, Math.floor(state.clearedZones)));
    const routeKey = `${clampedCurrent}|${clampedCleared}|${state.currentZoneName}|${state.nextGateLabel ?? ''}`;

    if (routeKey !== this.lastFrontierRouteKey) {
      this.lastFrontierRouteKey = routeKey;

      if (this.frontierZoneLabel) {
        this.frontierZoneLabel.textContent = formatZoneDisplayName(state.currentZoneName, clampedCurrent);
      }

      if (this.frontierRouteStrip) {
        const nextHint = state.nextGateLabel
          ? `次の関所：${state.nextGateLabel}（タップで誘導）`
          : 'すべての関所を解放済み！';
        this.frontierRouteStrip.title = nextHint;
        this.frontierRouteStrip.setAttribute('aria-label', `${state.currentZoneName}・${nextHint}`);
        this.frontierRouteStrip.classList.toggle('is-all-cleared', clampedCleared >= 3);
      }

      for (const node of this.frontierStepNodes) {
        const idx = Number(node.dataset.zone ?? '0');
        const isCurrent = idx === clampedCurrent;
        const isCleared = idx === 0 || idx <= clampedCleared;
        const isNext = !isCleared && idx === clampedCleared + 1;
        node.classList.toggle('is-current', isCurrent);
        node.classList.toggle('is-cleared', isCleared);
        node.classList.toggle('is-next', isNext);
        node.classList.toggle('is-locked', !isCleared && !isNext);
      }

      for (const line of this.frontierStepLines) {
        const targetZone = Number(line.dataset.line ?? '1');
        line.classList.toggle('is-lit', targetZone <= clampedCleared);
      }
    }

    if (this.frontierShrineBuff) {
      const nextBuff = state.activeBuffText?.trim() ?? '';
      if (nextBuff !== this.lastFrontierBuffText) {
        this.lastFrontierBuffText = nextBuff;
        if (nextBuff) {
          this.frontierShrineBuff.textContent = nextBuff;
          this.frontierShrineBuff.hidden = false;
        } else {
          this.frontierShrineBuff.hidden = true;
        }
      }
    }
  }

  /**
   * RPG関所ミッションバナー（接近時またはルートタップ時）を差分更新
   */
  public updateFrontierMissionBanner(banner: FrontierMissionBannerState | null): void {
    if (!this.frontierMissionBanner) return;

    if (!banner || !banner.visible) {
      this.dismissedMissionZone = '';
      this.activeMissionZoneName = '';
      if (this.lastMissionBannerVisible) {
        this.lastMissionBannerVisible = false;
        this.lastMissionBannerKey = '';
        this.frontierMissionBanner.hidden = true;
      }
      return;
    }

    if (banner.zoneName !== this.activeMissionZoneName) {
      this.activeMissionZoneName = banner.zoneName;
      if (this.dismissedMissionZone && this.dismissedMissionZone !== banner.zoneName) {
        this.dismissedMissionZone = '';
      }
    }

    if (this.dismissedMissionZone === banner.zoneName) {
      if (this.lastMissionBannerVisible) {
        this.lastMissionBannerVisible = false;
        this.frontierMissionBanner.hidden = true;
      }
      return;
    }

    let reqKey = '';
    for (let i = 0; i < banner.requirements.length; i++) {
      const req = banner.requirements[i];
      if (!req) continue;
      reqKey += `${req.icon}:${req.label}:${req.remaining}:${req.total}|`;
    }

    const fullKey = `${banner.zoneName}|${banner.guideName}|${banner.guideLine}|${banner.rewardText}|${banner.readyToClear ? 1 : 0}|${reqKey}`;

    if (fullKey !== this.lastMissionBannerKey || !this.lastMissionBannerVisible) {
      this.lastMissionBannerKey = fullKey;

      if (this.frontierMissionGuide) {
        this.frontierMissionGuide.textContent = banner.guideName;
      }
      if (this.frontierMissionZone) {
        this.frontierMissionZone.textContent = banner.zoneName;
      }
      if (this.frontierMissionLine) {
        const cleanLine = banner.guideLine.trim();
        this.frontierMissionLine.textContent = cleanLine.startsWith('「') ? cleanLine : `「${cleanLine}」`;
      }
      if (this.frontierMissionReward) {
        const cleanReward = banner.rewardText.trim();
        if (cleanReward) {
          this.frontierMissionReward.textContent = cleanReward.startsWith('🎁')
            ? cleanReward
            : `🎁 ${cleanReward}`;
          this.frontierMissionReward.hidden = false;
        } else {
          this.frontierMissionReward.hidden = true;
        }
      }

      this.frontierMissionBanner.classList.toggle('is-ready', banner.readyToClear);

      if (this.frontierMissionReqs && reqKey !== this.lastMissionReqsKey) {
        this.lastMissionReqsKey = reqKey;
        const frag = document.createDocumentFragment();
        for (const req of banner.requirements) {
          const pill = document.createElement('span');
          const done = req.remaining <= 0;
          pill.className = done ? 'frontier-req-pill is-done' : 'frontier-req-pill';
          pill.textContent = done
            ? `✓ ${req.icon}${req.label}`
            : `${req.icon} ${req.label} 残${req.remaining.toLocaleString('ja-JP')}`;
          frag.appendChild(pill);
        }
        this.frontierMissionReqs.replaceChildren(frag);
      }

      if (!this.lastMissionBannerVisible) {
        this.lastMissionBannerVisible = true;
        this.frontierMissionBanner.hidden = false;
        this.frontierMissionBanner.style.animation = 'none';
        void this.frontierMissionBanner.offsetHeight;
        this.frontierMissionBanner.style.animation = '';
      }
    }
  }

  /**
   * RPG新エリア解放・到達アナウンスバナーを2.8秒間表示（操作非ブロック）
   */
  public showFrontierDiscoveryBanner(title: string, subtitle: string): void {
    if (!this.frontierDiscoveryBanner) return;
    const cleanTitle = title.trim();
    const cleanSubtitle = subtitle.trim();
    if (!cleanTitle) return;

    if (this.frontierDiscoveryTitle) {
      this.frontierDiscoveryTitle.textContent = cleanTitle;
    }
    if (this.frontierDiscoverySubtitle) {
      this.frontierDiscoverySubtitle.textContent = cleanSubtitle;
      this.frontierDiscoverySubtitle.hidden = !cleanSubtitle;
    }

    this.frontierDiscoveryBanner.hidden = false;
    this.frontierDiscoveryBanner.style.animation = 'none';
    void this.frontierDiscoveryBanner.offsetHeight;
    this.frontierDiscoveryBanner.style.animation = '';

    if (this.frontierDiscoveryTimer !== null) {
      window.clearTimeout(this.frontierDiscoveryTimer);
    }
    this.frontierDiscoveryTimer = window.setTimeout(() => {
      if (this.frontierDiscoveryBanner) {
        this.frontierDiscoveryBanner.hidden = true;
      }
      this.frontierDiscoveryTimer = null;
    }, 2800);
  }

  /** 解放時の豆知識トーストを排他キューで1件ずつ4秒間表示（操作は一切ブロックしない） */
  public showTriviaToast(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (this.activeTriviaText === trimmed || this.triviaQueue.includes(trimmed)) {
      return;
    }
    if (this.activeTriviaText !== null) {
      // キューが溜まりすぎないよう最大2件まで保持
      if (this.triviaQueue.length >= 2) {
        this.triviaQueue.shift();
      }
      this.triviaQueue.push(trimmed);
      return;
    }
    this.presentTriviaToast(trimmed);
  }

  private presentTriviaToast(text: string): void {
    this.activeTriviaText = text;
    this.triviaToastText.textContent = text;
    this.triviaToast.hidden = false;
    this.triviaToast.style.animation = 'none';
    void this.triviaToast.offsetHeight;
    this.triviaToast.style.animation = '';

    if (this.triviaHideTimer !== null) {
      window.clearTimeout(this.triviaHideTimer);
    }
    this.triviaHideTimer = window.setTimeout(() => {
      if (document.activeElement === this.triviaCloseBtn) {
        this.triviaHideTimer = window.setTimeout(() => this.dismissActiveTriviaToast(), 2000);
        return;
      }
      this.dismissActiveTriviaToast();
    }, 4000);
  }

  private dismissActiveTriviaToast(): void {
    if (this.triviaHideTimer !== null) {
      window.clearTimeout(this.triviaHideTimer);
      this.triviaHideTimer = null;
    }
    this.triviaToast.hidden = true;
    this.activeTriviaText = null;
    const next = this.triviaQueue.shift();
    if (next) {
      this.presentTriviaToast(next);
    }
  }

  /** ローリング・オドメーター風に通貨カウンターを滑らかに更新（ゼロ無駄更新） */
  public tick(dt: number): void {
    const diff = this.targetCurrency - this.displayedCurrency;
    if (Math.abs(diff) < 0.4) {
      this.displayedCurrency = this.targetCurrency;
    } else {
      const rate = 1 - Math.exp(-18 * dt);
      this.displayedCurrency += diff * rate;
    }
    const rounded = Math.round(this.displayedCurrency);
    if (rounded !== this.lastRenderedCurrency) {
      this.lastRenderedCurrency = rounded;
      this.currencyValue.textContent = rounded.toLocaleString('ja-JP');
    }
  }

  private triggerComboPop(): void {
    if (!this.comboRushHud) return;
    this.comboRushHud.classList.add('pop');
    if (this.comboPopTimer !== null) window.clearTimeout(this.comboPopTimer);
    this.comboPopTimer = window.setTimeout(() => {
      this.comboRushHud?.classList.remove('pop');
      this.comboPopTimer = null;
    }, 110);
  }

  private triggerPillPop(el: HTMLElement, kind: 'currency' | 'carry'): void {
    el.classList.add('pop');
    if (kind === 'currency') {
      if (this.currencyPopTimer !== null) window.clearTimeout(this.currencyPopTimer);
      this.currencyPopTimer = window.setTimeout(() => {
        el.classList.remove('pop');
        this.currencyPopTimer = null;
      }, 140);
    } else {
      if (this.carryPopTimer !== null) window.clearTimeout(this.carryPopTimer);
      this.carryPopTimer = window.setTimeout(() => {
        el.classList.remove('pop');
        this.carryPopTimer = null;
      }, 140);
    }
  }
}
