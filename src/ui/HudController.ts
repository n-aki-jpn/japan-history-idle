import type { EraConfig } from '../types/game';
import type { ManagerBadge } from '../world/AutomationSystem';
import { ICON_DASH_SVG, ICON_UPGRADE_SVG } from './GameIcons';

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

/** RPG開拓ルートストリップ互換ビューモデル（ミニマルHUDへも安全にマッピング可能） */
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
  areaHint?: string;
}

/** RPG関所ミッションバナー互換ビューモデル */
export interface FrontierMissionBannerState {
  visible: boolean;
  zoneName: string;
  guideName: string;
  guideLine: string;
  requirements: FrontierMissionRequirementView[];
  rewardText: string;
  readyToClear: boolean;
}

/** ミニマルHUD：クリア条件の必要アイテム／通貨ピル1件分 */
export interface MinimalObjectiveRequirement {
  icon: string;
  label: string;
  remaining: number;
  total?: number;
  current?: number;
  areaHint?: string;
  done?: boolean;
}

/** ミニマルHUD：上部単一バーのクリア目標ビューモデル */
export interface MinimalObjectiveState {
  eraShortName: string;
  areaIndex: number;
  totalAreas?: number;
  areaName: string;
  objectiveText: string;
  requirements?: MinimalObjectiveRequirement[];
  progressRatio: number;
  readyToClear?: boolean;
  warpUnlockedPulse?: boolean;
}

/** コンテキスト「話す」ボタンの表示状態 */
export interface TalkButtonState {
  visible: boolean;
  villagerName?: string;
  icon?: string;
  alreadyTalked?: boolean;
}

type UpgradeFilter = 'all' | 'player' | 'facility';

/**
 * 超ミニマル 9:16 縦画面セーフエリア対応 HUD ＋ アップグレードモーダル管理
 * - ゲーム画面は「何をすればエリアクリアか」だけに絞り、85%以上の3D視界を確保する
 * - 値が変化した項目のみDOM更新し、60fpsのレイアウト負担を抑える
 */
export class HudController {
  private readonly hudRoot = document.getElementById('hud') as HTMLElement | null;
  private readonly minimalBar = document.getElementById('minimal-hud-bar') as HTMLElement | null;
  private readonly minimalAreaTag = document.getElementById('minimal-area-tag') as HTMLElement | null;
  private readonly minimalObjectiveText = document.getElementById('minimal-objective-text') as HTMLElement | null;
  private readonly minimalObjectiveReqs = document.getElementById('minimal-objective-reqs') as HTMLElement | null;
  private readonly minimalProgressFill = document.getElementById('minimal-objective-progress-fill') as HTMLElement | null;

  private readonly openWarpBtn = document.getElementById('open-warp-screen-btn') as HTMLButtonElement | null;
  private readonly settingsBtn = document.getElementById('settings-btn') as HTMLButtonElement | null;

  private readonly currencyPill = document.getElementById('currency-pill') as HTMLElement | null;
  private readonly currencyIconText = document.getElementById('currency-icon-text') as HTMLElement | null;
  private readonly currencyValue = document.getElementById('currency-value') as HTMLElement | null;

  private readonly carryPill = document.getElementById('carry-pill') as HTMLButtonElement | null;
  private readonly carryIconText = document.getElementById('carry-icon-text') as HTMLElement | null;
  private readonly carryValue = document.getElementById('carry-value') as HTMLElement | null;
  private readonly carryRecycleBar = document.getElementById('carry-recycle-bar') as HTMLElement | null;
  private readonly carryRecycleSummary = document.getElementById('carry-recycle-summary') as HTMLElement | null;
  private readonly carryRecycleConfirm = document.getElementById('carry-recycle-confirm') as HTMLButtonElement | null;
  private readonly carryRecycleCancel = document.getElementById('carry-recycle-cancel') as HTMLButtonElement | null;

  private readonly eraClearWarpBanner = document.getElementById('era-clear-warp-banner') as HTMLButtonElement | null;
  private readonly eraClearWarpText = document.getElementById('era-clear-warp-text') as HTMLElement | null;

  private readonly eraFlashEl = document.getElementById('era-flash') as HTMLElement | null;
  private readonly rushVignetteEl = document.getElementById('rush-vignette') as HTMLElement | null;

  private readonly frontierDiscoveryBanner = document.getElementById('frontier-discovery-banner') as HTMLElement | null;
  private readonly frontierDiscoveryTitle = document.getElementById('frontier-discovery-title') as HTMLElement | null;
  private readonly frontierDiscoverySubtitle = document.getElementById('frontier-discovery-subtitle') as HTMLElement | null;

  private readonly talkVillagerBtn = document.getElementById('talk-villager-btn') as HTMLButtonElement | null;
  private readonly talkVillagerIcon = document.getElementById('talk-villager-icon') as HTMLElement | null;
  private readonly talkVillagerLabel = document.getElementById('talk-villager-label') as HTMLElement | null;

  private readonly upgradeButton = document.getElementById('upgrade-button') as HTMLButtonElement | null;
  private readonly upgradeFabIcon = document.getElementById('upgrade-fab-icon') as HTMLElement | null;
  private readonly upgradeHint = document.getElementById('upgrade-hint') as HTMLElement | null;
  private readonly upgradeDot = document.getElementById('upgrade-dot') as HTMLElement | null;

  private readonly dashButton = document.getElementById('dash-button') as HTMLButtonElement | null;
  private readonly dashFabIcon = document.getElementById('dash-fab-icon') as HTMLElement | null;
  private readonly dashCdOverlay = document.getElementById('dash-cd-overlay') as HTMLElement | null;
  private readonly dashCdText = document.getElementById('dash-cd-text') as HTMLElement | null;
  private readonly dashLabel = document.getElementById('dash-label') as HTMLElement | null;

  private readonly triviaToast = document.getElementById('trivia-toast') as HTMLElement | null;
  private readonly triviaToastText = document.getElementById('trivia-toast-text') as HTMLElement | null;
  private readonly triviaCloseBtn = document.getElementById('trivia-close-btn') as HTMLButtonElement | null;

  private readonly upgradeModal = document.getElementById('upgrade-modal') as HTMLDialogElement | null;
  private readonly upgradeClose = document.getElementById('upgrade-close') as HTMLButtonElement | null;
  private readonly upgradeCurrencyEl = document.getElementById('upgrade-currency') as HTMLElement | null;
  private readonly upgradeListEl = document.getElementById('upgrade-list') as HTMLElement | null;
  private readonly upgradeFilterTabs = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.upgrade-tab-btn[data-filter]')
  );

  // 差分更新キャッシュ
  private lastCurrency = -1;
  private targetCurrency = 0;
  private displayedCurrency = 0;
  private lastRenderedCurrency = -1;
  private lastCarry = -1;
  private lastMaxCarry = -1;
  private carryRecycleOpen = false;
  private lastRecycleBarText = '';
  private lastRecycleBtnText = '';
  private lastRushActive = false;
  private lastDashReady: boolean | null = null;
  private lastDashActive: boolean | null = null;
  private lastDashDeg = -1;
  private lastDashText = '';
  private lastAffordableCount = -1;
  private lastStructureKey = '';
  private activeUpgradeFilter: UpgradeFilter = 'all';
  private latestRows: UpgradeRowData[] = [];
  private lastMinimalObjKey = '';
  private lastMinimalReqsKey = '';
  private lastTalkKey = '';
  private lastWarpPulse = false;

  private currencyPopTimer: number | null = null;
  private carryPopTimer: number | null = null;
  private triviaHideTimer: number | null = null;
  private frontierDiscoveryTimer: number | null = null;
  private readonly triviaQueue: string[] = [];
  private activeTriviaText: string | null = null;

  private readonly rowButtons = new Map<string, { btn: HTMLButtonElement; cost: number; maxed: boolean }>();

  private currentCurrencyUnit = '俵';
  private currentCurrencyIcon = '🌾';
  private lastCarryIcon = '🎒';

  private readonly onPurchaseUpgrade: (id: string) => void;
  /** 互換プロパティ（旧コードからの参照を壊さないために保持） */
  public onFrontierRouteTap?: () => void;
  public onDebugUnlockFrontier?: () => void;

  constructor(callbacks: {
    onOpenUpgrade: () => void;
    onCloseUpgrade: () => void;
    onPurchaseUpgrade: (id: string) => void;
    onToggleAiAuto?: () => void;
    onEvolveEra?: () => void;
    onQuestTap?: () => void;
    onDashTap?: () => void;
    onRecycleCarry?: () => void;
    onToggleOverview?: () => void;
    onRotateCamera?: () => void;
    onZoomIn?: () => void;
    onZoomOut?: () => void;
    onFrontierRouteTap?: () => void;
    onDebugUnlockFrontier?: () => void;
    onOpenWarpScreen?: () => void;
    onOpenSettings?: () => void;
    onTalkVillager?: () => void;
  }) {
    this.onPurchaseUpgrade = callbacks.onPurchaseUpgrade;
    this.onFrontierRouteTap = callbacks.onFrontierRouteTap;
    this.onDebugUnlockFrontier = callbacks.onDebugUnlockFrontier;

    // カスタムSVGゲームアイコンを設定
    if (this.upgradeFabIcon) this.upgradeFabIcon.innerHTML = ICON_UPGRADE_SVG;
    if (this.dashFabIcon) this.dashFabIcon.innerHTML = ICON_DASH_SVG;

    this.openWarpBtn?.addEventListener('click', () => {
      callbacks.onOpenWarpScreen?.();
    });

    this.eraClearWarpBanner?.addEventListener('click', () => {
      callbacks.onOpenWarpScreen?.();
    });

    this.settingsBtn?.addEventListener('click', () => {
      callbacks.onOpenSettings?.();
    });

    this.talkVillagerBtn?.addEventListener('click', () => {
      callbacks.onTalkVillager?.();
    });

    this.upgradeButton?.addEventListener('click', () => {
      callbacks.onOpenUpgrade();
    });

    this.upgradeClose?.addEventListener('click', () => {
      this.closeUpgradeModal();
    });

    // native <dialog closedby="any"> のフォールバック
    if (this.upgradeModal && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (ev: PointerEvent): boolean => {
        const rect = this.upgradeModal!.getBoundingClientRect();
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

    this.upgradeModal?.addEventListener('close', () => {
      if (this.upgradeModal) this.upgradeModal.returnValue = '';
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

    this.upgradeListEl?.addEventListener('click', (ev) => {
      const target = ev.target;
      if (!(target instanceof HTMLElement)) return;
      const btn = target.closest<HTMLButtonElement>('button[data-upgrade-id]');
      if (!btn || btn.disabled) return;
      const id = btn.dataset.upgradeId;
      if (id) {
        this.onPurchaseUpgrade(id);
      }
    });

    this.dashButton?.addEventListener('click', () => {
      callbacks.onDashTap?.();
    });

    this.triviaCloseBtn?.addEventListener('click', () => {
      this.dismissActiveTriviaToast();
    });

    this.carryPill?.addEventListener('click', () => {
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
  }

  /** ゲーム中HUD全体の表示／非表示（タイトル画面・ワープ画面では非表示にして視界を完全に清潔化） */
  public setHudVisible(visible: boolean): void {
    if (this.hudRoot) {
      this.hudRoot.hidden = !visible;
    }
    if (!visible) {
      this.setCarryRecycleOpen(false);
    }
  }

  /** 上部ミニマル目標バーを差分更新（60fpsゼロ無駄更新） */
  public updateMinimalObjective(state: MinimalObjectiveState): void {
    const totalAreas = Math.max(1, state.totalAreas ?? 9);
    const areaNum = Math.max(1, Math.min(totalAreas, Math.floor(state.areaIndex)));
    const pct = Math.max(0, Math.min(100, Math.round(state.progressRatio * 100)));
    const reqs = state.requirements ?? [];

    let reqsKey = '';
    for (let i = 0; i < reqs.length; i++) {
      const r = reqs[i];
      if (!r) continue;
      reqsKey += `${r.icon}|${r.label}|${r.remaining}|${r.current ?? ''}|${r.total ?? ''}|${r.areaHint ?? ''}|${r.done ? 1 : 0};`;
    }

    const fullKey = `${state.eraShortName}|${areaNum}/${totalAreas}|${state.areaName}|${state.objectiveText}|${pct}|${state.readyToClear ? 1 : 0}|${reqsKey}`;

    if (fullKey !== this.lastMinimalObjKey) {
      this.lastMinimalObjKey = fullKey;

      if (this.minimalAreaTag) {
        const cleanArea = state.areaName.trim();
        this.minimalAreaTag.textContent = cleanArea
          ? `${state.eraShortName} ${areaNum}/${totalAreas}：${cleanArea}`
          : `${state.eraShortName} エリア${areaNum}/${totalAreas}`;
      }

      if (this.minimalObjectiveText) {
        this.minimalObjectiveText.textContent = state.objectiveText;
      }

      if (this.minimalBar) {
        this.minimalBar.classList.toggle('is-ready', Boolean(state.readyToClear));
      }

      if (this.minimalProgressFill) {
        this.minimalProgressFill.style.width = `${pct}%`;
      }

      if (this.minimalObjectiveReqs && reqsKey !== this.lastMinimalReqsKey) {
        this.lastMinimalReqsKey = reqsKey;
        if (reqs.length === 0) {
          this.minimalObjectiveReqs.hidden = true;
          this.minimalObjectiveReqs.replaceChildren();
        } else {
          const frag = document.createDocumentFragment();
          for (const req of reqs) {
            const pill = document.createElement('span');
            const isDone = Boolean(req.done) || req.remaining <= 0;
            pill.className = isDone ? 'minimal-req-pill is-done' : 'minimal-req-pill';
            if (isDone) {
              pill.textContent = `✓ ${req.icon}${req.label}`;
            } else if (typeof req.current === 'number' && typeof req.total === 'number' && req.total > 0) {
              const hint = req.areaHint ? `(${req.areaHint})` : '';
              pill.textContent = `${req.icon}${req.label} ${req.current}/${req.total}${hint}`;
            } else {
              const hint = req.areaHint ? `(${req.areaHint})` : '';
              pill.textContent = `${req.icon}${req.label} あと${req.remaining.toLocaleString('ja-JP')}${hint}`;
            }
            frag.appendChild(pill);
          }
          this.minimalObjectiveReqs.replaceChildren(frag);
          this.minimalObjectiveReqs.hidden = false;
        }
      }
    }

    if (typeof state.warpUnlockedPulse === 'boolean') {
      this.setEraWarpPulse(state.warpUnlockedPulse);
    }
  }

  /** 村人接近時のみ表示する「💬 話す」ボタンを更新 */
  public updateTalkButton(state: TalkButtonState): void {
    if (!this.talkVillagerBtn) return;
    const key = `${state.visible ? 1 : 0}|${state.villagerName ?? ''}|${state.icon ?? ''}|${state.alreadyTalked ? 1 : 0}`;
    if (key === this.lastTalkKey) return;
    this.lastTalkKey = key;

    this.talkVillagerBtn.hidden = !state.visible;
    if (state.visible) {
      if (this.talkVillagerIcon) {
        this.talkVillagerIcon.textContent = state.icon || '💬';
      }
      if (this.talkVillagerLabel) {
        this.talkVillagerLabel.textContent = state.villagerName
          ? `${state.villagerName}と話す`
          : '話す';
      }
      this.talkVillagerBtn.classList.toggle('is-unread', !state.alreadyTalked);
    }
  }

  /** 新時代ワープ解放時に 🗺️ ボタンをゴールド点滅させる */
  public setEraWarpPulse(active: boolean): void {
    if (active === this.lastWarpPulse) return;
    this.lastWarpPulse = active;
    this.openWarpBtn?.classList.toggle('is-warp-ready', active);
  }

  /** 9エリア制覇時のワープ案内バナーを表示 */
  public showEraClearPrompt(nextEraName: string | null): void {
    if (!this.eraClearWarpBanner) return;
    if (this.eraClearWarpText) {
      this.eraClearWarpText.textContent = nextEraName
        ? `✨ 9エリア制覇！「${nextEraName}」へワープしよう`
        : '✨ 9エリア制覇！時代ワープ画面へ';
    }
    this.eraClearWarpBanner.hidden = false;
    this.setEraWarpPulse(true);
  }

  public hideEraClearPrompt(): void {
    if (this.eraClearWarpBanner) {
      this.eraClearWarpBanner.hidden = true;
    }
  }

  /** 互換メソッド（カメラボタンは設定モーダルへ集約済み） */
  public setOverviewActive(_active: boolean): void {
    // 設定モーダル側で同期
  }

  private setCarryRecycleOpen(open: boolean): void {
    this.carryRecycleOpen = open;
    this.carryPill?.setAttribute('aria-expanded', String(open));
    if (this.carryRecycleBar) {
      this.carryRecycleBar.hidden = !open;
    }
  }

  public applyEraTheme(era: EraConfig): void {
    document.getElementById('game-root')?.setAttribute('data-era', era.id);

    this.currentCurrencyIcon = era.currencyIcon;
    this.currentCurrencyUnit = era.currencyUnit;
    this.lastCarryIcon = '🎒';

    if (this.currencyIconText) {
      this.currencyIconText.textContent = era.currencyIcon;
    }
    if (this.carryIconText) {
      this.carryIconText.textContent = '🎒';
    }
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

    this.setCarryRecycleOpen(false);
    this.hideEraClearPrompt();
    this.targetCurrency = 0;
    this.displayedCurrency = 0;
    this.lastRenderedCurrency = -1;
    this.lastStructureKey = '';
    this.lastMinimalObjKey = '';
    this.lastMinimalReqsKey = '';
    this.lastTalkKey = '';

    if (this.talkVillagerBtn) {
      this.talkVillagerBtn.hidden = true;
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
    if (!this.eraFlashEl) return;
    this.eraFlashEl.classList.remove('play');
    void this.eraFlashEl.offsetHeight;
    this.eraFlashEl.classList.add('play');
  }

  public isUpgradeModalOpen(): boolean {
    return Boolean(this.upgradeModal?.open);
  }

  public openUpgradeModal(rows: UpgradeRowData[], structureKey: string, currency: number): void {
    this.syncUpgradeModal(rows, structureKey, currency, true);
    if (this.upgradeModal && !this.upgradeModal.open) {
      this.upgradeModal.showModal();
    }
  }

  public closeUpgradeModal(): void {
    if (this.upgradeModal?.open) {
      this.upgradeModal.close();
    }
  }

  /** モーダル表示中の通貨・強化状態同期（構造不変時はボタン状態だけ更新） */
  public syncUpgradeModal(rows: UpgradeRowData[], structureKey: string, currency: number, force = false): void {
    if (!force && !this.upgradeModal?.open) return;

    this.latestRows = rows;
    if (this.upgradeCurrencyEl) {
      this.upgradeCurrencyEl.textContent = `所持：${this.currentCurrencyIcon} ${currency.toLocaleString('ja-JP')} ${this.currentCurrencyUnit}`;
    }

    if (force || structureKey !== this.lastStructureKey) {
      this.lastStructureKey = structureKey;
      this.rebuildUpgradeRows(rows);
    }

    for (const entry of this.rowButtons.values()) {
      entry.btn.disabled = entry.maxed || currency < entry.cost;
    }
  }

  private rebuildUpgradeRows(rows: UpgradeRowData[]): void {
    if (!this.upgradeListEl) return;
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
      currency,
      carryCount,
      maxCarry,
      carrySalvageEstimate = 0,
      carryIconOverride,
      affordableUpgrades,
      comboRush,
      dashState,
    } = params;

    const nextCarryIcon = carryIconOverride && carryCount > 0 ? carryIconOverride : '🎒';
    if (nextCarryIcon !== this.lastCarryIcon && this.carryIconText) {
      this.lastCarryIcon = nextCarryIcon;
      this.carryIconText.textContent = nextCarryIcon;
    }

    if (currency !== this.lastCurrency) {
      const increased = this.lastCurrency >= 0 && currency > this.lastCurrency;
      this.lastCurrency = currency;
      this.targetCurrency = currency;
      if (this.lastRenderedCurrency < 0 && this.currencyValue) {
        this.displayedCurrency = currency;
        this.lastRenderedCurrency = currency;
        this.currencyValue.textContent = currency.toLocaleString('ja-JP');
      }
      if (increased && this.currencyPill) this.triggerPillPop(this.currencyPill, 'currency');
    }

    if (carryCount !== this.lastCarry || maxCarry !== this.lastMaxCarry) {
      const increased = this.lastCarry >= 0 && carryCount > this.lastCarry;
      this.lastCarry = carryCount;
      this.lastMaxCarry = maxCarry;
      if (this.carryValue) {
        this.carryValue.textContent = `${carryCount}/${maxCarry}`;
      }
      const isFull = carryCount >= maxCarry && maxCarry > 0;
      this.carryPill?.classList.toggle('is-full', isFull);
      if (increased && this.carryPill) this.triggerPillPop(this.carryPill, 'carry');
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

    if (comboRush && comboRush.rushActive !== this.lastRushActive) {
      this.lastRushActive = comboRush.rushActive;
      this.rushVignetteEl?.classList.toggle('is-active', comboRush.rushActive);
    }

    if (affordableUpgrades !== this.lastAffordableCount) {
      this.lastAffordableCount = affordableUpgrades;
      const hasAffordable = affordableUpgrades > 0;
      if (this.upgradeDot) {
        this.upgradeDot.hidden = !hasAffordable;
        this.upgradeDot.textContent = String(affordableUpgrades);
      }
      this.upgradeButton?.classList.toggle('has-affordable', hasAffordable);
      if (this.upgradeHint) {
        this.upgradeHint.textContent = hasAffordable ? `強化 (${affordableUpgrades})` : '強化';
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
  }

  /** 互換メソッド（ミニマルHUDでは updateMinimalObjective を使用） */
  public updateFrontierRoute(_state: FrontierHudState): void {
    // 旧ルートストリップは画面簡潔化のため廃止
  }

  /** 互換メソッド（ミニマルHUDでは updateMinimalObjective を使用） */
  public updateFrontierMissionBanner(_banner: FrontierMissionBannerState | null): void {
    // 旧関所バナーは上部ミニマル目標バーへ統合
  }

  /** エリアクリア・新エリア解放アナウンスバナーを2.5秒間表示（操作非ブロック） */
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
    }, 2500);
  }

  /** 解放時の豆知識トーストを排他キューで1件ずつ表示（操作非ブロック） */
  public showTriviaToast(text: string): void {
    if (!this.triviaToast || !this.triviaToastText) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    if (this.activeTriviaText === trimmed || this.triviaQueue.includes(trimmed)) {
      return;
    }
    if (this.activeTriviaText !== null) {
      if (this.triviaQueue.length >= 2) {
        this.triviaQueue.shift();
      }
      this.triviaQueue.push(trimmed);
      return;
    }
    this.presentTriviaToast(trimmed);
  }

  private presentTriviaToast(text: string): void {
    if (!this.triviaToast || !this.triviaToastText) return;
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
    }, 3600);
  }

  private dismissActiveTriviaToast(): void {
    if (this.triviaHideTimer !== null) {
      window.clearTimeout(this.triviaHideTimer);
      this.triviaHideTimer = null;
    }
    if (this.triviaToast) {
      this.triviaToast.hidden = true;
    }
    this.activeTriviaText = null;
    const next = this.triviaQueue.shift();
    if (next) {
      this.presentTriviaToast(next);
    }
  }

  /** 通貨カウンターを滑らかに更新（ゼロ無駄更新） */
  public tick(dt: number): void {
    const diff = this.targetCurrency - this.displayedCurrency;
    if (Math.abs(diff) < 0.4) {
      this.displayedCurrency = this.targetCurrency;
    } else {
      const rate = 1 - Math.exp(-18 * dt);
      this.displayedCurrency += diff * rate;
    }
    const rounded = Math.round(this.displayedCurrency);
    if (rounded !== this.lastRenderedCurrency && this.currencyValue) {
      this.lastRenderedCurrency = rounded;
      this.currencyValue.textContent = rounded.toLocaleString('ja-JP');
    }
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
