/**
 * タイトル画面・設定モーダル（FPS切替＆裏コマンドデバッグ）・時代ワープ＆9エリアマップ画面・RPG村人会話モーダル
 * ゲーム本体の画面から独立したフルスクリーン／モーダルUIを一元管理する。
 */

export type TargetFps = 30 | 60;

/** タイトル画面の「続きから始める」表示用サマリー */
export interface TitleSaveSummary {
  hasSave: boolean;
  eraName: string;
  clearedAreas: number;
  totalAreas?: number;
  currentArea?: number;
  currencyText?: string;
}

/** 設定モーダル表示時の状態 */
export interface SettingsModalState {
  targetFps: TargetFps;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  overviewActive?: boolean;
  inGameplay: boolean;
}

/** 時代ワープ画面：時代カード1件分のビューモデル */
export interface EraWarpCardView {
  eraIndex: number;
  eraId: string;
  name: string;
  subtitle: string;
  icon: string;
  clearedAreas: number;
  totalAreas: number;
  unlocked: boolean;
  isCurrent: boolean;
}

/** 時代ワープ画面：現在時代の3×3エリアセル1件分のビューモデル */
export interface AreaMapRowView {
  areaIndex: number;
  gridCol: -1 | 0 | 1;
  gridRow: -1 | 0 | 1;
  name: string;
  incidentTitle: string;
  resourceIcon: string;
  resourceLabel: string;
  specialtySummary: string;
  status: 'cleared' | 'active' | 'locked';
  unlocked: boolean;
  isPlayerHere?: boolean;
}

/** 時代ワープ＆9エリアマップ画面全体のビューモデル */
export interface EraWarpScreenData {
  currentEraName: string;
  eras: EraWarpCardView[];
  currentEraAreas: AreaMapRowView[];
}

/** RPG村人会話モーダルのビューモデル */
export interface DialogueModalData {
  speakerName: string;
  speakerRole: string;
  speakerIcon: string;
  incidentTitle: string;
  lines: string[];
  missionHint?: string;
  finishButtonLabel?: string;
}

/** 各画面・モーダルからゲーム本体へ通知するコールバック群 */
export interface TitleAndWarpCallbacks {
  onContinueGame: () => void;
  onNewGame: () => void;
  onOpenSettingsFromTitle?: () => void;
  onReturnToTitle: () => void;
  onFpsChange: (fps: TargetFps) => void;
  onToggleSound: () => void;
  onToggleHaptics: () => void;
  onToggleOverview?: () => void;
  onRotateCamera?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onWarpToEra: (eraIndex: number) => void;
  onFastTravelArea: (areaIndex: number) => void;
  onCloseWarpScreen?: () => void;
  onCloseSettings?: () => void;
  onDebugUnlocked?: () => void;
  onDebugUnlockFrontier?: () => void;
  onDebugClearCurrentEra?: () => void;
  onDebugUnlockAllEras?: () => void;
  onDebugSwitchEra?: (eraIndex: number) => void;
  onDebugAddCurrency?: () => void;
  onDebugSpawnVip?: () => void;
  onDebugResetSave?: () => void;
}

const VERSION_TAP_COUNT_REQUIRED = 7;
const SECRET_WINDOW_MS = 4000;
const SHIFT_D_COUNT_REQUIRED = 3;

export class TitleAndWarpScreens {
  private readonly callbacks: TitleAndWarpCallbacks;

  // 1. タイトル画面
  private readonly titleScreen = document.getElementById('title-screen') as HTMLElement | null;
  private readonly titleContinueBtn = document.getElementById('title-continue-btn') as HTMLButtonElement | null;
  private readonly titleContinueMeta = document.getElementById('title-continue-meta') as HTMLElement | null;
  private readonly titleNewBtn = document.getElementById('title-new-btn') as HTMLButtonElement | null;
  private readonly titleNewConfirm = document.getElementById('title-new-confirm') as HTMLElement | null;
  private readonly titleNewConfirmYes = document.getElementById('title-new-confirm-yes') as HTMLButtonElement | null;
  private readonly titleNewConfirmNo = document.getElementById('title-new-confirm-no') as HTMLButtonElement | null;
  private readonly titleSettingsBtn = document.getElementById('title-settings-btn') as HTMLButtonElement | null;
  private readonly titleVersionTrigger = document.getElementById('title-version-trigger') as HTMLButtonElement | null;

  // 2. 設定モーダル（FPS切替＋裏コマンド開発者デバッグ）
  private readonly settingsModal = document.querySelector<HTMLElement>('#settings-modal.rpg-settings-modal');
  private readonly settingsCloseBtn = document.querySelector<HTMLButtonElement>(
    '#settings-modal.rpg-settings-modal #settings-close-btn'
  );
  private readonly fps30Btn = document.getElementById('fps-30-btn') as HTMLButtonElement | null;
  private readonly fps60Btn = document.getElementById('fps-60-btn') as HTMLButtonElement | null;
  private readonly soundBtn = document.getElementById('settings-sound-btn') as HTMLButtonElement | null;
  private readonly hapticsBtn = document.getElementById('settings-haptics-btn') as HTMLButtonElement | null;
  private readonly cameraSection = document.getElementById('settings-camera-section') as HTMLElement | null;
  private readonly overviewBtn = document.getElementById('settings-overview-btn') as HTMLButtonElement | null;
  private readonly rotateCamBtn = document.getElementById('settings-rotate-cam-btn') as HTMLButtonElement | null;
  private readonly zoomInBtn = document.getElementById('settings-zoom-in-btn') as HTMLButtonElement | null;
  private readonly zoomOutBtn = document.getElementById('settings-zoom-out-btn') as HTMLButtonElement | null;
  private readonly returnTitleSection = document.getElementById('settings-title-return-section') as HTMLElement | null;
  private readonly returnTitleBtn = document.getElementById('settings-return-title-btn') as HTMLButtonElement | null;
  private readonly appVersionTrigger = document.getElementById('app-version-trigger') as HTMLButtonElement | null;

  // 裏コマンドで解放されるデバッグパネル
  private readonly secretDebugPanel = document.getElementById('secret-debug-panel') as HTMLElement | null;
  private readonly debugUnlockFrontierBtn = document.getElementById('debug-unlock-frontier-btn') as HTMLButtonElement | null;
  private readonly debugClearEraBtn = document.getElementById('debug-clear-era-btn') as HTMLButtonElement | null;
  private readonly debugUnlockAllErasBtn = document.getElementById('debug-unlock-all-eras-btn') as HTMLButtonElement | null;
  private readonly debugAddCurrencyBtn = document.getElementById('debug-add-currency-btn') as HTMLButtonElement | null;
  private readonly debugSpawnVipBtn = document.getElementById('debug-spawn-vip-btn') as HTMLButtonElement | null;
  private readonly debugResetBtn = document.querySelector<HTMLButtonElement>(
    '#secret-debug-panel #debug-reset-btn'
  );
  private readonly debugEraBtns: (HTMLButtonElement | null)[] = [0, 1, 2, 3].map((i) =>
    document.querySelector<HTMLButtonElement>(`#secret-debug-panel #debug-era-${i}`)
  );

  // 3. 時代ワープ＆9エリア3×3マップ画面
  private readonly warpScreen = document.getElementById('era-warp-screen') as HTMLElement | null;
  private readonly warpCloseBtn = document.getElementById('era-warp-close-btn') as HTMLButtonElement | null;
  private readonly warpEraList = document.getElementById('era-warp-card-list') as HTMLElement | null;
  private readonly warpCurrentEraTitle = document.getElementById('warp-current-era-title') as HTMLElement | null;
  private readonly warpAreaList = document.getElementById('era-area-list') as HTMLElement | null;
  private readonly warpAreaGrid = document.getElementById('era-warp-area-list') as HTMLElement | null;
  private readonly warpActiveIncidentCard = document.getElementById('era-active-incident-card') as HTMLElement | null;

  // 4. RPG村人会話モーダル
  private readonly dialogueModal = document.getElementById('dialogue-modal') as HTMLElement | null;
  private readonly dialogueBox = document.getElementById('dialogue-box') as HTMLElement | null;
  private readonly dialogueAvatar = document.getElementById('dialogue-avatar') as HTMLElement | null;
  private readonly dialogueSpeaker = document.getElementById('dialogue-speaker') as HTMLElement | null;
  private readonly dialogueRole = document.getElementById('dialogue-role') as HTMLElement | null;
  private readonly dialogueIncidentBadge = document.getElementById('dialogue-incident-badge') as HTMLElement | null;
  private readonly dialoguePageIndicator = document.getElementById('dialogue-page-indicator') as HTMLElement | null;
  private readonly dialogueText = document.getElementById('dialogue-text') as HTMLElement | null;
  private readonly dialogueMissionHint = document.getElementById('dialogue-mission-hint') as HTMLElement | null;
  private readonly dialogueNextBtn = document.getElementById('dialogue-next-btn') as HTMLButtonElement | null;

  // 汎用通知トースト（最前面）
  private readonly toastEl = document.getElementById('rpg-toast') as HTMLElement | null;
  private toastTimer: number | null = null;

  // 内部状態
  private hasSaveData = false;
  private debugUnlocked = false;
  private versionTapTimestamps: number[] = [];
  private shiftDTimestamps: number[] = [];

  private settingsState: SettingsModalState = {
    targetFps: 60,
    soundEnabled: true,
    hapticsEnabled: true,
    overviewActive: false,
    inGameplay: false,
  };

  private activeDialogue: DialogueModalData | null = null;
  private dialoguePageIndex = 0;
  private activeDialogueOnFinish: (() => void) | null = null;

  private legacyModalObserver: MutationObserver | null = null;

  constructor(callbacks: TitleAndWarpCallbacks) {
    this.callbacks = callbacks;

    // 常に通常時はデバッグパネルを完全非表示にしておく
    if (this.secretDebugPanel) {
      this.secretDebugPanel.hidden = true;
    }

    // Phase4Modals の旧 #settings-modal が存在・後発追加された場合のID衝突を防ぐ
    this.removeLegacyPhase4SettingsModal();
    this.observeLegacyPhase4SettingsModal();

    this.bindTitleEvents();
    this.bindSettingsEvents();
    this.bindWarpEvents();
    this.bindDialogueEvents();
    this.bindKeyboardShortcuts();
  }

  /** 旧 Phase4Modals が生成した常時デバッグ付き #settings-modal を安全に除去 */
  private removeLegacyPhase4SettingsModal(): boolean {
    const legacy = document.querySelector<HTMLElement>('#settings-modal.phase4-modal-backdrop');
    if (legacy) {
      legacy.remove();
      return true;
    }
    return false;
  }

  private observeLegacyPhase4SettingsModal(): void {
    const root = document.getElementById('game-root') ?? document.body;
    if (!root || typeof MutationObserver === 'undefined') return;
    this.legacyModalObserver = new MutationObserver(() => {
      if (this.removeLegacyPhase4SettingsModal()) {
        this.legacyModalObserver?.disconnect();
        this.legacyModalObserver = null;
      }
    });
    this.legacyModalObserver.observe(root, { childList: true });
  }

  private bindTitleEvents(): void {
    this.titleContinueBtn?.addEventListener('click', () => {
      if (!this.hasSaveData) return;
      if (this.titleNewConfirm) this.titleNewConfirm.hidden = true;
      this.callbacks.onContinueGame();
    });

    this.titleNewBtn?.addEventListener('click', () => {
      if (this.hasSaveData && this.titleNewConfirm) {
        this.titleNewConfirm.hidden = false;
        return;
      }
      this.callbacks.onNewGame();
    });

    this.titleNewConfirmYes?.addEventListener('click', () => {
      if (this.titleNewConfirm) this.titleNewConfirm.hidden = true;
      this.callbacks.onNewGame();
    });

    this.titleNewConfirmNo?.addEventListener('click', () => {
      if (this.titleNewConfirm) this.titleNewConfirm.hidden = true;
    });

    this.titleSettingsBtn?.addEventListener('click', () => {
      if (this.titleNewConfirm) this.titleNewConfirm.hidden = true;
      if (this.callbacks.onOpenSettingsFromTitle) {
        this.callbacks.onOpenSettingsFromTitle();
      } else {
        this.openSettings({ ...this.settingsState, inGameplay: false });
      }
    });

    this.titleVersionTrigger?.addEventListener('click', () => {
      this.registerVersionTap();
    });
  }

  private bindSettingsEvents(): void {
    this.settingsCloseBtn?.addEventListener('click', () => {
      this.closeSettings();
    });

    this.settingsModal?.addEventListener('click', (ev) => {
      if (ev.target === this.settingsModal) {
        this.closeSettings();
      }
    });

    this.fps30Btn?.addEventListener('click', () => {
      this.syncSettingsState({ targetFps: 30 });
      this.callbacks.onFpsChange(30);
    });

    this.fps60Btn?.addEventListener('click', () => {
      this.syncSettingsState({ targetFps: 60 });
      this.callbacks.onFpsChange(60);
    });

    this.soundBtn?.addEventListener('click', () => {
      this.callbacks.onToggleSound();
    });

    this.hapticsBtn?.addEventListener('click', () => {
      this.callbacks.onToggleHaptics();
    });

    this.overviewBtn?.addEventListener('click', () => {
      this.callbacks.onToggleOverview?.();
    });

    this.rotateCamBtn?.addEventListener('click', () => {
      this.callbacks.onRotateCamera?.();
    });

    this.zoomInBtn?.addEventListener('click', () => {
      this.callbacks.onZoomIn?.();
    });

    this.zoomOutBtn?.addEventListener('click', () => {
      this.callbacks.onZoomOut?.();
    });

    this.returnTitleBtn?.addEventListener('click', () => {
      this.closeSettings(false);
      this.callbacks.onReturnToTitle();
    });

    this.appVersionTrigger?.addEventListener('click', () => {
      this.registerVersionTap();
    });

    // 裏コマンド開発者デバッグボタン群
    this.debugUnlockFrontierBtn?.addEventListener('click', () => {
      this.callbacks.onDebugUnlockFrontier?.();
    });

    this.debugClearEraBtn?.addEventListener('click', () => {
      this.callbacks.onDebugClearCurrentEra?.();
    });

    this.debugUnlockAllErasBtn?.addEventListener('click', () => {
      this.callbacks.onDebugUnlockAllEras?.();
    });

    this.debugAddCurrencyBtn?.addEventListener('click', () => {
      this.callbacks.onDebugAddCurrency?.();
    });

    this.debugSpawnVipBtn?.addEventListener('click', () => {
      this.callbacks.onDebugSpawnVip?.();
    });

    this.debugEraBtns.forEach((btn, idx) => {
      btn?.addEventListener('click', () => {
        this.callbacks.onDebugSwitchEra?.(idx);
      });
    });

    this.debugResetBtn?.addEventListener('click', () => {
      this.callbacks.onDebugResetSave?.();
    });
  }

  private bindWarpEvents(): void {
    this.warpCloseBtn?.addEventListener('click', () => {
      this.closeEraWarpScreen(true);
    });

    this.warpEraList?.addEventListener('click', (ev) => {
      const target = ev.target;
      if (!(target instanceof HTMLElement)) return;
      const btn = target.closest<HTMLButtonElement>('button[data-warp-era]');
      if (!btn || btn.disabled) return;
      const eraIndex = Number(btn.dataset.warpEra);
      if (Number.isInteger(eraIndex) && eraIndex >= 0) {
        this.closeEraWarpScreen(false);
        this.callbacks.onWarpToEra(eraIndex);
      }
    });

    const areaGridTarget = this.warpAreaGrid ?? this.warpAreaList;
    areaGridTarget?.addEventListener('click', (ev) => {
      const target = ev.target;
      if (!(target instanceof HTMLElement)) return;
      const btn = target.closest<HTMLButtonElement>('button[data-travel-area]');
      if (!btn || btn.disabled) return;
      const areaIndex = Number(btn.dataset.travelArea);
      if (Number.isInteger(areaIndex) && areaIndex >= 1) {
        this.closeEraWarpScreen(false);
        this.callbacks.onFastTravelArea(areaIndex);
      }
    });
  }

  private bindDialogueEvents(): void {
    this.dialogueNextBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.advanceDialogue();
    });

    this.dialogueBox?.addEventListener('click', () => {
      this.advanceDialogue();
    });
  }

  private bindKeyboardShortcuts(): void {
    window.addEventListener('keydown', (ev) => {
      // Shift+D を3回素早く押すと開発者デバッグモード解放
      if (ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey && ev.key.toLowerCase() === 'd') {
        const now = Date.now();
        this.shiftDTimestamps.push(now);
        this.shiftDTimestamps = this.shiftDTimestamps.filter((t) => now - t <= SECRET_WINDOW_MS);
        if (this.shiftDTimestamps.length >= SHIFT_D_COUNT_REQUIRED) {
          this.shiftDTimestamps = [];
          this.unlockSecretDebugMode();
        }
        return;
      }

      // 会話モーダル表示中は Space / Enter でページ送り
      if (this.isDialogueOpen() && (ev.key === ' ' || ev.key === 'Enter')) {
        ev.preventDefault();
        this.advanceDialogue();
        return;
      }

      // Escape で開いている設定・ワープ画面を閉じる
      if (ev.key === 'Escape') {
        if (this.isSettingsOpen()) {
          this.closeSettings(true);
        } else if (this.isEraWarpScreenOpen()) {
          this.closeEraWarpScreen(true);
        }
      }
    });
  }

  private registerVersionTap(): void {
    if (this.debugUnlocked) {
      this.showToast('🛠️ 開発者デバッグモードは解放済みです');
      return;
    }
    const now = Date.now();
    this.versionTapTimestamps.push(now);
    this.versionTapTimestamps = this.versionTapTimestamps.filter((t) => now - t <= SECRET_WINDOW_MS);
    if (this.versionTapTimestamps.length >= VERSION_TAP_COUNT_REQUIRED) {
      this.versionTapTimestamps = [];
      this.unlockSecretDebugMode();
    }
  }

  /** 裏コマンド成立時に隠しデバッグパネルを解放する */
  public unlockSecretDebugMode(): void {
    if (!this.debugUnlocked) {
      this.debugUnlocked = true;
      if (this.secretDebugPanel) {
        this.secretDebugPanel.hidden = false;
      }
      this.showToast('🛠️ 開発者デバッグモードを解放しました');
      this.callbacks.onDebugUnlocked?.();
    } else if (this.secretDebugPanel) {
      this.secretDebugPanel.hidden = false;
    }

    if (this.isSettingsOpen() && this.secretDebugPanel) {
      this.secretDebugPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  public isDebugUnlocked(): boolean {
    return this.debugUnlocked;
  }

  // ==========================================================================
  // 1. タイトル画面 API
  // ==========================================================================

  public showTitleScreen(summary: TitleSaveSummary | null): void {
    const hasSave = Boolean(summary?.hasSave);
    this.hasSaveData = hasSave;

    if (this.titleNewConfirm) {
      this.titleNewConfirm.hidden = true;
    }

    if (this.titleContinueBtn) {
      this.titleContinueBtn.hidden = !hasSave;
      this.titleContinueBtn.disabled = !hasSave;
    }

    if (hasSave && summary && this.titleContinueMeta) {
      const total = Math.max(1, summary.totalAreas ?? 9);
      const areaNum = Math.max(
        1,
        Math.min(total, summary.currentArea ?? Math.min(total, summary.clearedAreas + 1))
      );
      const progressText =
        summary.clearedAreas >= total
          ? `${summary.eraName} 全${total}エリア制覇`
          : `${summary.eraName} エリア${areaNum}/${total}`;
      this.titleContinueMeta.textContent = summary.currencyText
        ? `${progressText} ・ ${summary.currencyText}`
        : progressText;
    }

    if (this.titleScreen) {
      this.titleScreen.hidden = false;
    }
  }

  public hideTitleScreen(): void {
    if (this.titleNewConfirm) {
      this.titleNewConfirm.hidden = true;
    }
    if (this.titleScreen) {
      this.titleScreen.hidden = true;
    }
  }

  public isTitleScreenVisible(): boolean {
    return Boolean(this.titleScreen && !this.titleScreen.hidden);
  }

  // ==========================================================================
  // 2. 設定モーダル API
  // ==========================================================================

  public openSettings(state: SettingsModalState): void {
    this.syncSettingsState(state);
    if (this.secretDebugPanel) {
      this.secretDebugPanel.hidden = !this.debugUnlocked;
    }
    if (this.settingsModal) {
      this.settingsModal.hidden = false;
    }
  }

  public syncSettingsState(partial: Partial<SettingsModalState>): void {
    this.settingsState = { ...this.settingsState, ...partial };
    const { targetFps, soundEnabled, hapticsEnabled, overviewActive = false, inGameplay } = this.settingsState;

    if (this.fps30Btn && this.fps60Btn) {
      const is30 = targetFps === 30;
      this.fps30Btn.classList.toggle('is-active', is30);
      this.fps30Btn.setAttribute('aria-pressed', String(is30));
      this.fps60Btn.classList.toggle('is-active', !is30);
      this.fps60Btn.setAttribute('aria-pressed', String(!is30));
    }

    if (this.soundBtn) {
      this.soundBtn.classList.toggle('is-on', soundEnabled);
      this.soundBtn.setAttribute('aria-pressed', String(soundEnabled));
      this.soundBtn.textContent = soundEnabled ? '🔊 効果音: ON' : '🔇 効果音: OFF';
    }

    if (this.hapticsBtn) {
      this.hapticsBtn.classList.toggle('is-on', hapticsEnabled);
      this.hapticsBtn.setAttribute('aria-pressed', String(hapticsEnabled));
      this.hapticsBtn.textContent = hapticsEnabled ? '📳 振動: ON' : '📴 振動: OFF';
    }

    if (this.overviewBtn) {
      this.overviewBtn.classList.toggle('is-active', overviewActive);
      this.overviewBtn.setAttribute('aria-pressed', String(overviewActive));
      this.overviewBtn.textContent = overviewActive ? '🎯 追従に戻す' : '🔭 全景切替';
    }

    if (this.cameraSection) {
      this.cameraSection.hidden = !inGameplay;
    }

    if (this.returnTitleSection) {
      this.returnTitleSection.hidden = !inGameplay;
    }
  }

  public closeSettings(notify = true): void {
    if (this.settingsModal && !this.settingsModal.hidden) {
      this.settingsModal.hidden = true;
      if (notify) {
        this.callbacks.onCloseSettings?.();
      }
    }
  }

  public isSettingsOpen(): boolean {
    return Boolean(this.settingsModal && !this.settingsModal.hidden);
  }

  // ==========================================================================
  // 3. 時代ワープ＆9エリアマップ画面 API
  // ==========================================================================

  public openEraWarpScreen(data: EraWarpScreenData): void {
    this.renderEraWarpCards(data.eras);
    if (this.warpCurrentEraTitle) {
      this.warpCurrentEraTitle.textContent = `🧭 ${data.currentEraName} 3×3 冒険マップ`;
    }
    this.renderAreaMapList(data.currentEraAreas);

    if (this.warpScreen) {
      this.warpScreen.hidden = false;
    }
  }

  public closeEraWarpScreen(notify = true): void {
    if (this.warpScreen && !this.warpScreen.hidden) {
      this.warpScreen.hidden = true;
      if (notify) {
        this.callbacks.onCloseWarpScreen?.();
      }
    }
  }

  public isEraWarpScreenOpen(): boolean {
    return Boolean(this.warpScreen && !this.warpScreen.hidden);
  }

  private renderEraWarpCards(eras: EraWarpCardView[]): void {
    if (!this.warpEraList) return;
    const frag = document.createDocumentFragment();

    for (const era of eras) {
      const card = document.createElement('article');
      card.className = 'era-warp-card';
      card.dataset.eraId = era.eraId;
      if (era.isCurrent) card.classList.add('is-current');
      else if (era.unlocked) card.classList.add('is-unlocked');
      else card.classList.add('is-locked');

      const topRow = document.createElement('div');
      topRow.className = 'era-warp-card-top';

      const iconEl = document.createElement('div');
      iconEl.className = 'era-warp-icon';
      iconEl.textContent = era.icon;

      const infoEl = document.createElement('div');
      infoEl.className = 'era-warp-info';

      const nameRow = document.createElement('div');
      nameRow.className = 'era-warp-name-row';

      const nameEl = document.createElement('span');
      nameEl.className = 'era-warp-name';
      nameEl.textContent = era.name;

      const countEl = document.createElement('span');
      countEl.className = 'era-warp-count';
      const safeTotal = Math.max(1, era.totalAreas);
      const safeCleared = Math.max(0, Math.min(safeTotal, era.clearedAreas));
      countEl.textContent = `${safeCleared} / ${safeTotal} エリア解決`;

      nameRow.append(nameEl, countEl);

      const subEl = document.createElement('div');
      subEl.className = 'era-warp-subtitle';
      subEl.textContent = era.subtitle;

      const statusEl = document.createElement('div');
      statusEl.className = 'era-warp-status';
      if (era.isCurrent) {
        statusEl.textContent = '📍 現在の時代';
        statusEl.classList.add('is-current');
      } else if (era.unlocked) {
        statusEl.textContent = '✨ ワープ可能';
        statusEl.classList.add('is-unlocked');
      } else {
        statusEl.textContent = '🔒 前の時代を9エリアクリアで解放';
        statusEl.classList.add('is-locked');
      }

      const barTrack = document.createElement('div');
      barTrack.className = 'era-warp-progress-track';
      const barFill = document.createElement('div');
      barFill.className = 'era-warp-progress-fill';
      barFill.style.width = `${Math.round((safeCleared / safeTotal) * 100)}%`;
      barTrack.appendChild(barFill);

      infoEl.append(nameRow, subEl, barTrack, statusEl);
      topRow.append(iconEl, infoEl);

      const warpBtn = document.createElement('button');
      warpBtn.type = 'button';
      warpBtn.id = `era-warp-btn-${era.eraIndex}`;
      warpBtn.className = 'era-warp-action-btn';
      warpBtn.dataset.warpEra = String(era.eraIndex);

      if (era.isCurrent) {
        warpBtn.textContent = '📍 冒険中の時代';
        warpBtn.disabled = true;
        warpBtn.classList.add('is-current');
      } else if (era.unlocked) {
        warpBtn.textContent = '🚀 この時代へワープ';
        warpBtn.disabled = false;
        warpBtn.classList.add('is-ready');
      } else {
        warpBtn.textContent = '🔒 未解放';
        warpBtn.disabled = true;
      }

      card.append(topRow, warpBtn);
      frag.appendChild(card);
    }

    this.warpEraList.replaceChildren(frag);
  }

  private formatSpecialtyTag(area: AreaMapRowView): string {
    const raw = (area.specialtySummary || area.resourceLabel || '').trim();
    const cleaned = raw.replace(/^「/, '').replace(/」$/, '').trim();
    return cleaned || area.resourceLabel;
  }

  private renderAreaMapList(areas: AreaMapRowView[]): void {
    const gridEl = this.warpAreaGrid ?? this.warpAreaList;
    if (!gridEl) return;

    // 物理3×3配置（上段 row=-1: NW/N/NE、中段 row=0: W/Center/E、下段 row=+1: SW/S/SE）順に並べる
    const ordered = [...areas].sort((a, b) => {
      if (a.gridRow !== b.gridRow) return a.gridRow - b.gridRow;
      if (a.gridCol !== b.gridCol) return a.gridCol - b.gridCol;
      return a.areaIndex - b.areaIndex;
    });

    const frag = document.createDocumentFragment();

    for (const area of ordered) {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.id = `area-travel-btn-${area.areaIndex}`;
      cell.className = `area-grid-cell is-${area.status}`;
      if (area.isPlayerHere) cell.classList.add('is-here');
      if (area.unlocked) cell.classList.add('is-unlocked');
      if (area.areaIndex === 1) cell.classList.add('is-start');

      cell.dataset.travelArea = String(area.areaIndex);
      cell.dataset.gridCol = String(area.gridCol);
      cell.dataset.gridRow = String(area.gridRow);
      cell.style.gridColumn = String(area.gridCol + 2);
      cell.style.gridRow = String(area.gridRow + 2);
      cell.disabled = !area.unlocked;

      const specialtyTag = this.formatSpecialtyTag(area);
      const statusIcon = area.isPlayerHere
        ? '📍'
        : area.status === 'cleared'
          ? '✅'
          : area.status === 'active'
            ? '⚔️'
            : '🔒';
      const statusLabel = area.isPlayerHere
        ? '現在地'
        : area.status === 'cleared'
          ? 'クリア済'
          : area.status === 'active'
            ? '進行中'
            : '未解放';

      cell.setAttribute(
        'aria-label',
        area.unlocked
          ? `エリア${area.areaIndex} ${area.name}（${specialtyTag}・${statusLabel}）へ移動`
          : `エリア${area.areaIndex} ${area.name}（${specialtyTag}・未解放）`
      );

      // 上段：エリア番号バッジ（1..9）＋ 状態アイコン
      const topRow = document.createElement('div');
      topRow.className = 'area-grid-cell-top';

      const numBadge = document.createElement('span');
      numBadge.className = 'area-grid-num';
      numBadge.textContent = String(area.areaIndex);

      const statusEl = document.createElement('span');
      statusEl.className = 'area-grid-status';
      statusEl.textContent = statusIcon;
      statusEl.setAttribute('aria-hidden', 'true');

      topRow.append(numBadge, statusEl);

      // 中央：そのエリア固有の1特産アイコン
      const iconWrap = document.createElement('div');
      iconWrap.className = 'area-grid-icon';
      iconWrap.textContent = area.resourceIcon;
      iconWrap.setAttribute('aria-hidden', 'true');

      // 下段：簡潔なエリア名 ＋ 1行特産タグ
      const nameEl = document.createElement('div');
      nameEl.className = 'area-grid-name';
      nameEl.textContent = area.name;

      const specialtyEl = document.createElement('div');
      specialtyEl.className = 'area-grid-specialty';
      specialtyEl.textContent = specialtyTag;

      cell.append(topRow, iconWrap, nameEl, specialtyEl);
      frag.appendChild(cell);
    }

    gridEl.replaceChildren(frag);
    this.renderActiveIncidentSummary(areas);
  }

  private renderActiveIncidentSummary(areas: AreaMapRowView[]): void {
    if (!this.warpActiveIncidentCard) return;
    if (areas.length === 0) {
      this.warpActiveIncidentCard.hidden = true;
      this.warpActiveIncidentCard.replaceChildren();
      return;
    }

    const activeArea = areas.find((a) => a.status === 'active') ?? null;
    const allCleared = areas.every((a) => a.status === 'cleared');

    const frag = document.createDocumentFragment();
    this.warpActiveIncidentCard.classList.toggle('is-all-cleared', allCleared && !activeArea);

    if (activeArea) {
      const titleEl = document.createElement('div');
      titleEl.className = 'era-active-incident-title';
      titleEl.textContent = `⚔️ 進行中の事件：${activeArea.incidentTitle}`;

      const metaEl = document.createElement('div');
      metaEl.className = 'era-active-incident-meta';
      const specialtyTag = this.formatSpecialtyTag(activeArea);
      metaEl.textContent = `エリア${activeArea.areaIndex}「${activeArea.name}」・${activeArea.resourceIcon} ${specialtyTag}`;

      frag.append(titleEl, metaEl);
    } else if (allCleared) {
      const titleEl = document.createElement('div');
      titleEl.className = 'era-active-incident-title';
      titleEl.textContent = '🏆 全9エリアの事件を制覇！';

      const metaEl = document.createElement('div');
      metaEl.className = 'era-active-incident-meta';
      metaEl.textContent = '下の「時代ワープ」から次の時代へ旅立とう！';

      frag.append(titleEl, metaEl);
    } else {
      const fallbackArea = areas.find((a) => a.isPlayerHere) ?? areas[0];
      if (!fallbackArea) {
        this.warpActiveIncidentCard.hidden = true;
        return;
      }
      const titleEl = document.createElement('div');
      titleEl.className = 'era-active-incident-title';
      titleEl.textContent = `⚔️ 進行中の事件：${fallbackArea.incidentTitle}`;

      const metaEl = document.createElement('div');
      metaEl.className = 'era-active-incident-meta';
      const specialtyTag = this.formatSpecialtyTag(fallbackArea);
      metaEl.textContent = `エリア${fallbackArea.areaIndex}「${fallbackArea.name}」・${fallbackArea.resourceIcon} ${specialtyTag}`;

      frag.append(titleEl, metaEl);
    }

    this.warpActiveIncidentCard.replaceChildren(frag);
    this.warpActiveIncidentCard.hidden = false;
  }

  // ==========================================================================
  // 4. RPG村人会話モーダル API
  // ==========================================================================

  public openDialogue(data: DialogueModalData, onFinish?: () => void): void {
    const safeLines = data.lines.filter((line) => line.trim().length > 0);
    this.activeDialogue = {
      ...data,
      lines: safeLines.length > 0 ? safeLines : ['開拓を進めよう！'],
    };
    this.dialoguePageIndex = 0;
    this.activeDialogueOnFinish = onFinish ?? null;

    if (this.dialogueAvatar) this.dialogueAvatar.textContent = data.speakerIcon || '💬';
    if (this.dialogueSpeaker) this.dialogueSpeaker.textContent = data.speakerName;
    if (this.dialogueRole) this.dialogueRole.textContent = data.speakerRole;
    if (this.dialogueIncidentBadge) {
      this.dialogueIncidentBadge.textContent = data.incidentTitle;
      this.dialogueIncidentBadge.hidden = !data.incidentTitle.trim();
    }

    this.renderDialoguePage();

    if (this.dialogueModal) {
      this.dialogueModal.hidden = false;
    }
  }

  public closeDialogue(invokeFinish = false): void {
    if (!this.dialogueModal || this.dialogueModal.hidden) return;
    this.dialogueModal.hidden = true;
    const finishCb = this.activeDialogueOnFinish;
    this.activeDialogue = null;
    this.activeDialogueOnFinish = null;
    this.dialoguePageIndex = 0;
    if (invokeFinish && finishCb) {
      finishCb();
    }
  }

  public isDialogueOpen(): boolean {
    return Boolean(this.dialogueModal && !this.dialogueModal.hidden);
  }

  private renderDialoguePage(): void {
    if (!this.activeDialogue) return;
    const total = this.activeDialogue.lines.length;
    const idx = Math.max(0, Math.min(total - 1, this.dialoguePageIndex));
    const isLast = idx >= total - 1;

    if (this.dialogueText) {
      this.dialogueText.textContent = this.activeDialogue.lines[idx] ?? '';
    }
    if (this.dialoguePageIndicator) {
      this.dialoguePageIndicator.textContent = `${idx + 1} / ${total}`;
    }
    if (this.dialogueMissionHint) {
      const hint = this.activeDialogue.missionHint?.trim() ?? '';
      if (isLast && hint) {
        this.dialogueMissionHint.textContent = `🎯 ${hint}`;
        this.dialogueMissionHint.hidden = false;
      } else {
        this.dialogueMissionHint.hidden = true;
      }
    }
    if (this.dialogueNextBtn) {
      this.dialogueNextBtn.textContent = isLast
        ? (this.activeDialogue.finishButtonLabel ?? '✓ 了解！')
        : '▼ タップで次へ';
      this.dialogueNextBtn.classList.toggle('is-final', isLast);
    }
  }

  private advanceDialogue(): void {
    if (!this.activeDialogue || !this.isDialogueOpen()) return;
    if (this.dialoguePageIndex < this.activeDialogue.lines.length - 1) {
      this.dialoguePageIndex += 1;
      this.renderDialoguePage();
      return;
    }
    this.closeDialogue(true);
  }

  // ==========================================================================
  // 共通ユーティリティ
  // ==========================================================================

  public isAnyOverlayOpen(): boolean {
    return (
      this.isTitleScreenVisible() ||
      this.isSettingsOpen() ||
      this.isEraWarpScreenOpen() ||
      this.isDialogueOpen()
    );
  }

  public showToast(message: string, durationMs = 2800): void {
    if (!this.toastEl) return;
    const clean = message.trim();
    if (!clean) return;
    this.toastEl.textContent = clean;
    this.toastEl.hidden = false;
    this.toastEl.style.animation = 'none';
    void this.toastEl.offsetHeight;
    this.toastEl.style.animation = '';

    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      if (this.toastEl) {
        this.toastEl.hidden = true;
      }
      this.toastTimer = null;
    }, durationMs);
  }
}
