import type { EraConfig } from '../types/game';
import type { ManagerBadge } from '../world/AutomationSystem';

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

/**
 * 9:16 縦画面セーフエリア対応 HUD ＋ アップグレードモーダル管理
 * - 値が変化した項目のみDOM更新し、60fpsのレイアウト負担を抑える
 * - アップグレード一覧は構造変化時のみ行を生成し、通貨変動時はボタン状態のみ更新する
 */
export class HudController {
  private readonly currencyPill = document.getElementById('currency-pill')!;
  private readonly currencyIcon = document.getElementById('currency-icon')!;
  private readonly currencyLabel = document.getElementById('currency-label')!;
  private readonly currencyValue = document.getElementById('currency-value')!;
  private readonly currencyUnit = document.getElementById('currency-unit')!;

  private readonly carryPill = document.getElementById('carry-pill')!;
  private readonly carryIcon = document.getElementById('carry-icon')!;
  private readonly carryValue = document.getElementById('carry-value')!;
  private readonly carryMaxBadge = document.getElementById('carry-max-badge')!;

  private readonly eraLevel = document.getElementById('era-level')!;
  private readonly eraName = document.getElementById('era-name')!;
  private readonly eraProgressFill = document.getElementById('era-progress-fill')!;
  private readonly eraProgressText = document.getElementById('era-progress-text')!;

  private readonly buffBadgesEl = document.getElementById('buff-badges')!;
  private readonly aiAutoBtn = document.getElementById('ai-auto-btn') as HTMLButtonElement;
  private readonly evolveEraBtn = document.getElementById('evolve-era-btn') as HTMLButtonElement;
  private readonly eraFlashEl = document.getElementById('era-flash')!;

  private readonly upgradeButton = document.getElementById('upgrade-button') as HTMLButtonElement;
  private readonly upgradeHint = document.getElementById('upgrade-hint')!;
  private readonly upgradeDot = document.getElementById('upgrade-dot')!;
  private readonly questButton = document.getElementById('quest-button') as HTMLButtonElement;
  private readonly questText = document.getElementById('quest-text')!;

  private readonly triviaToast = document.getElementById('trivia-toast')!;
  private readonly triviaToastText = document.getElementById('trivia-toast-text')!;

  private readonly upgradeModal = document.getElementById('upgrade-modal') as HTMLDialogElement;
  private readonly upgradeClose = document.getElementById('upgrade-close') as HTMLButtonElement;
  private readonly upgradeCurrencyEl = document.getElementById('upgrade-currency')!;
  private readonly upgradeListEl = document.getElementById('upgrade-list')!;
  private readonly zoomInBtn = document.getElementById('zoom-in-btn') as HTMLButtonElement | null;
  private readonly zoomOutBtn = document.getElementById('zoom-out-btn') as HTMLButtonElement | null;

  private lastCurrency = -1;
  private lastCarry = -1;
  private lastMaxCarry = -1;
  private lastUnlockedCount = -1;
  private lastEraIndex = -1;
  private lastQuest = '';
  private lastBuffKey = '';
  private lastAiVisible: boolean | null = null;
  private lastAiOn: boolean | null = null;
  private lastEvolveText = '';
  private lastAffordableCount = -1;
  private lastStructureKey = '';

  private currencyPopTimer: number | null = null;
  private carryPopTimer: number | null = null;
  private triviaHideTimer: number | null = null;
  private readonly triviaQueue: string[] = [];
  private activeTriviaText: string | null = null;

  private readonly rowButtons = new Map<string, { btn: HTMLButtonElement; cost: number; maxed: boolean }>();

  private currentCurrencyUnit = '俵';
  private currentCurrencyIcon = '🌾';
  private defaultResourceIcon = '🌾';
  private lastCarryIcon = '';

  private readonly onPurchaseUpgrade: (id: string) => void;

  constructor(callbacks: {
    onOpenUpgrade: () => void;
    onCloseUpgrade: () => void;
    onPurchaseUpgrade: (id: string) => void;
    onToggleAiAuto: () => void;
    onEvolveEra: () => void;
    onQuestTap: () => void;
    onZoomIn?: () => void;
    onZoomOut?: () => void;
  }) {
    this.onPurchaseUpgrade = callbacks.onPurchaseUpgrade;

    this.upgradeButton.addEventListener('click', () => {
      callbacks.onOpenUpgrade();
    });
    this.upgradeClose.addEventListener('click', () => {
      this.closeUpgradeModal();
    });
    this.upgradeModal.addEventListener('click', (ev) => {
      if (ev.target === this.upgradeModal) {
        this.closeUpgradeModal();
      }
    });
    this.upgradeModal.addEventListener('close', () => {
      callbacks.onCloseUpgrade();
    });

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
    this.zoomInBtn?.addEventListener('click', () => {
      callbacks.onZoomIn?.();
    });
    this.zoomOutBtn?.addEventListener('click', () => {
      callbacks.onZoomOut?.();
    });
  }

  public applyEraTheme(era: EraConfig): void {
    document.getElementById('game-root')?.setAttribute('data-era', era.id);

    this.currentCurrencyIcon = era.currencyIcon;
    this.currentCurrencyUnit = era.currencyUnit;
    this.defaultResourceIcon = era.resourceIcon;
    this.lastCarryIcon = era.resourceIcon;

    this.currencyIcon.textContent = era.currencyIcon;
    this.currencyLabel.textContent = era.currencyName;
    this.currencyUnit.textContent = era.currencyUnit;
    this.carryIcon.textContent = era.resourceIcon;
    this.eraName.textContent = era.shortName;

    // 時代変更時に進捗表示を強制再同期
    this.lastUnlockedCount = -1;
    this.lastEraIndex = era.index;
    this.lastStructureKey = '';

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
      const titleEl = document.createElement('div');
      titleEl.className = 'upgrade-row-title';
      titleEl.textContent = `${row.title} Lv.${row.level}/${row.maxLevel}`;
      const effectEl = document.createElement('div');
      effectEl.className = 'upgrade-row-effect';
      effectEl.textContent = row.effectText;
      infoEl.append(titleEl, effectEl);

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

    this.upgradeListEl.replaceChildren(frag);
  }

  public updateStats(params: {
    eraIndex: number;
    currency: number;
    carryCount: number;
    maxCarry: number;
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
  }): void {
    const {
      eraIndex,
      currency,
      carryCount,
      maxCarry,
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
    } = params;

    const nextCarryIcon = carryIconOverride ?? this.defaultResourceIcon;
    if (nextCarryIcon !== this.lastCarryIcon) {
      this.lastCarryIcon = nextCarryIcon;
      this.carryIcon.textContent = nextCarryIcon;
    }

    if (currency !== this.lastCurrency) {
      const increased = this.lastCurrency >= 0 && currency > this.lastCurrency;
      this.lastCurrency = currency;
      this.currencyValue.textContent = currency.toLocaleString('ja-JP');
      if (increased) this.triggerPillPop(this.currencyPill, 'currency');
    }

    if (carryCount !== this.lastCarry || maxCarry !== this.lastMaxCarry) {
      const increased = this.lastCarry >= 0 && carryCount > this.lastCarry;
      this.lastCarry = carryCount;
      this.lastMaxCarry = maxCarry;
      this.carryValue.textContent = `${carryCount}/${maxCarry}`;

      const isFull = carryCount >= maxCarry;
      this.carryMaxBadge.hidden = !isFull;
      this.carryPill.classList.toggle('is-full', isFull);
      if (increased) this.triggerPillPop(this.carryPill, 'carry');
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
    }

    if (affordableUpgrades !== this.lastAffordableCount) {
      this.lastAffordableCount = affordableUpgrades;
      const hasAffordable = affordableUpgrades > 0;
      this.upgradeDot.hidden = !hasAffordable;
      this.upgradeDot.textContent = String(affordableUpgrades);
      this.upgradeButton.classList.toggle('has-affordable', hasAffordable);
      this.upgradeHint.textContent = hasAffordable ? `強化 ${affordableUpgrades}件` : 'LvUP';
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
      this.triviaToast.hidden = true;
      this.triviaHideTimer = null;
      this.activeTriviaText = null;
      const next = this.triviaQueue.shift();
      if (next) {
        this.presentTriviaToast(next);
      }
    }, 4000);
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
