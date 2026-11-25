import '../evolution.css';
import type { EraConfig } from '../types/game';

/** 時代転換ドラマの進行ステップ */
export type DramaStep = 'closed' | 'cause' | 'tapping' | 'summary';

/** 時代転換ドラマから呼び出し元へ通知するコールバック群 */
export interface DramaCallbacks {
  onTap: (currentTap: number, requiredTaps: number) => void;
  onSwapEra: () => void;
  onComplete: () => void;
}

/**
 * 歴史の壁 警告バナー ＋ 3ステップ時代転換ドラマモーダル
 * - Step 1 (cause): 歴史の壁（限界）が起きた理由を提示
 * - Step 2 (tapping): 斜め黄金ウェーブが画面を塗り替える連打進化カットイン
 * - Step 3 (summary): 限界→決断→新時代の3段因果まとめを表示して新時代へ移行
 */
export class EvolutionDramaModal {
  private readonly wallBanner: HTMLDivElement;
  private readonly wallTitleEl: HTMLDivElement;
  private readonly wallSubEl: HTMLDivElement;

  private readonly overlay: HTMLDivElement;
  private readonly waveStage: HTMLDivElement;
  private readonly oldCornerBadge: HTMLDivElement;
  private readonly newCornerBadge: HTMLDivElement;
  private readonly newEraLayer: HTMLDivElement;
  private readonly goldenWaveEl: HTMLDivElement;
  private readonly finalFlashEl: HTMLDivElement;

  private readonly causeSection: HTMLElement;
  private readonly causeTitleEl: HTMLHeadingElement;
  private readonly causeEraChipEl: HTMLDivElement;
  private readonly causeTextEl: HTMLParagraphElement;
  private readonly nextToTapBtn: HTMLButtonElement;

  private readonly tappingSection: HTMLElement;
  private readonly tapCardEl: HTMLDivElement;
  private readonly tapTitleEl: HTMLHeadingElement;
  private readonly tapTitlePrefixEl: HTMLSpanElement;
  private readonly tapTitleDecisionEl: HTMLSpanElement;
  private readonly tapEraArrowEl: HTMLDivElement;
  private readonly tapEraOldEl: HTMLSpanElement;
  private readonly tapEraNewEl: HTMLSpanElement;
  private readonly tapCauseLineEl: HTMLParagraphElement;
  private readonly tapProgressFillEl: HTMLDivElement;
  private readonly tapBtn: HTMLButtonElement;
  private readonly tapBtnCountEl: HTMLSpanElement;

  private readonly summarySection: HTMLElement;
  private readonly summaryEraArrowEl: HTMLDivElement;
  private readonly summaryLimitEl: HTMLDivElement;
  private readonly summaryDecisionEl: HTMLDivElement;
  private readonly summaryResultEl: HTMLDivElement;
  private readonly finishBtn: HTMLButtonElement;

  private step: DramaStep = 'closed';
  private currentTaps = 0;
  private requiredTaps = 5;
  private isFinalizing = false;
  private callbacks: DramaCallbacks | null = null;
  private summaryTimerId: number | null = null;
  private shakeTimerId: number | null = null;

  constructor() {
    // 1. #wall-warning-banner を生成し、#hud 内の #hud-subtop 直後に挿入
    this.wallBanner = document.createElement('div');
    this.wallBanner.id = 'wall-warning-banner';
    this.wallBanner.className = 'wall-warning-banner';
    this.wallBanner.setAttribute('role', 'alert');
    this.wallBanner.hidden = true;

    this.wallTitleEl = document.createElement('div');
    this.wallTitleEl.className = 'wall-warning-title';

    this.wallSubEl = document.createElement('div');
    this.wallSubEl.className = 'wall-warning-sub';
    this.wallSubEl.textContent = '歴史の壁が発生し効率低下中！下の進化ボタンで突破しよう';

    this.wallBanner.append(this.wallTitleEl, this.wallSubEl);

    const hudSubtop = document.getElementById('hud-subtop');
    const hudEl = document.getElementById('hud');
    if (hudSubtop) {
      hudSubtop.insertAdjacentElement('afterend', this.wallBanner);
    } else if (hudEl) {
      hudEl.appendChild(this.wallBanner);
    }

    // 2. #evolution-drama-overlay を生成し、#game-root へ追加
    this.overlay = document.createElement('div');
    this.overlay.id = 'evolution-drama-overlay';
    this.overlay.className = 'evolution-drama-overlay';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-label', '時代進化ドラマ');
    this.overlay.dataset.step = 'closed';
    this.overlay.hidden = true;

    // Step 2 用の背面ウェーブステージ
    this.waveStage = document.createElement('div');
    this.waveStage.className = 'drama-wave-stage';
    this.waveStage.hidden = true;

    const oldEraLayer = document.createElement('div');
    oldEraLayer.className = 'drama-era-layer drama-era-layer--old';

    this.newEraLayer = document.createElement('div');
    this.newEraLayer.className = 'drama-era-layer drama-era-layer--new';

    this.goldenWaveEl = document.createElement('div');
    this.goldenWaveEl.id = 'drama-golden-wave';
    this.goldenWaveEl.className = 'drama-golden-wave';

    this.oldCornerBadge = document.createElement('div');
    this.oldCornerBadge.className = 'drama-corner-badge drama-corner-badge--old';

    this.newCornerBadge = document.createElement('div');
    this.newCornerBadge.className = 'drama-corner-badge drama-corner-badge--new';

    this.waveStage.append(
      oldEraLayer,
      this.newEraLayer,
      this.goldenWaveEl,
      this.oldCornerBadge,
      this.newCornerBadge,
    );

    // Step 1: 原因説明カード
    this.causeSection = document.createElement('section');
    this.causeSection.className = 'drama-step drama-step--cause';
    this.causeSection.hidden = true;

    const causeCard = document.createElement('div');
    causeCard.className = 'drama-card';

    const causeEyebrow = document.createElement('span');
    causeEyebrow.className = 'drama-eyebrow drama-eyebrow--alert';
    causeEyebrow.textContent = '🚨 歴史の壁（システム限界）';

    this.causeTitleEl = document.createElement('h2');
    this.causeTitleEl.className = 'drama-title';

    this.causeEraChipEl = document.createElement('div');
    this.causeEraChipEl.className = 'drama-era-chip';

    this.causeTextEl = document.createElement('p');
    this.causeTextEl.className = 'drama-cause-box';

    this.nextToTapBtn = document.createElement('button');
    this.nextToTapBtn.type = 'button';
    this.nextToTapBtn.id = 'drama-next-to-tap-btn';
    this.nextToTapBtn.className = 'drama-primary-btn';
    this.nextToTapBtn.textContent = '🔥 歴史の決断へ進む！';

    causeCard.append(
      causeEyebrow,
      this.causeTitleEl,
      this.causeEraChipEl,
      this.causeTextEl,
      this.nextToTapBtn,
    );
    this.causeSection.appendChild(causeCard);

    // Step 2: 連打カットイン
    this.tappingSection = document.createElement('section');
    this.tappingSection.className = 'drama-step drama-step--tapping';
    this.tappingSection.hidden = true;

    this.tapCardEl = document.createElement('div');
    this.tapCardEl.className = 'drama-card drama-tap-card';

    const tapEyebrow = document.createElement('span');
    tapEyebrow.className = 'drama-eyebrow drama-eyebrow--decision';
    tapEyebrow.textContent = '⚡ 歴史の決断';

    this.tapTitleEl = document.createElement('h2');
    this.tapTitleEl.className = 'drama-tap-title';
    this.tapTitlePrefixEl = document.createElement('span');
    this.tapTitlePrefixEl.className = 'drama-tap-title-line drama-tap-title-prefix';
    this.tapTitlePrefixEl.textContent = '時代進化！';
    this.tapTitleDecisionEl = document.createElement('span');
    this.tapTitleDecisionEl.className = 'drama-tap-title-line drama-tap-title-decision';
    this.tapTitleEl.append(this.tapTitlePrefixEl, this.tapTitleDecisionEl);

    this.tapEraArrowEl = document.createElement('div');
    this.tapEraArrowEl.className = 'drama-era-transition';
    this.tapEraOldEl = document.createElement('span');
    this.tapEraOldEl.className = 'drama-era-transition-name';
    const tapEraArrowIcon = document.createElement('span');
    tapEraArrowIcon.className = 'drama-era-transition-arrow';
    tapEraArrowIcon.textContent = '➔';
    this.tapEraNewEl = document.createElement('span');
    this.tapEraNewEl.className = 'drama-era-transition-name';
    this.tapEraArrowEl.append(this.tapEraOldEl, tapEraArrowIcon, this.tapEraNewEl);

    this.tapCauseLineEl = document.createElement('p');
    this.tapCauseLineEl.className = 'drama-one-line-cause';

    const progressTrack = document.createElement('div');
    progressTrack.className = 'drama-tap-progress-track';
    this.tapProgressFillEl = document.createElement('div');
    this.tapProgressFillEl.className = 'drama-tap-progress-fill';
    progressTrack.appendChild(this.tapProgressFillEl);

    this.tapBtn = document.createElement('button');
    this.tapBtn.type = 'button';
    this.tapBtn.id = 'drama-tap-btn';
    this.tapBtn.className = 'drama-tap-btn';

    const tapBtnMain = document.createElement('span');
    tapBtnMain.className = 'drama-tap-btn-main';
    tapBtnMain.textContent = '連打で進化！';

    const tapBtnSub = document.createElement('span');
    tapBtnSub.className = 'drama-tap-btn-sub';
    tapBtnSub.textContent = '(TAP TO EVOLVE!)';

    this.tapBtnCountEl = document.createElement('span');
    this.tapBtnCountEl.className = 'drama-tap-btn-count';
    this.tapBtnCountEl.textContent = '0 / 5';

    this.tapBtn.append(tapBtnMain, tapBtnSub, this.tapBtnCountEl);

    this.tapCardEl.append(
      tapEyebrow,
      this.tapTitleEl,
      this.tapEraArrowEl,
      this.tapCauseLineEl,
      progressTrack,
      this.tapBtn,
    );
    this.tappingSection.appendChild(this.tapCardEl);

    // Step 3: 3段因果まとめカード
    this.summarySection = document.createElement('section');
    this.summarySection.className = 'drama-step drama-step--summary';
    this.summarySection.hidden = true;

    const summaryCard = document.createElement('div');
    summaryCard.className = 'drama-card drama-summary-card';

    const summaryHeader = document.createElement('div');
    summaryHeader.className = 'drama-summary-header';

    const summaryEyebrow = document.createElement('span');
    summaryEyebrow.className = 'drama-eyebrow drama-eyebrow--summary';
    summaryEyebrow.textContent = '✨ 新時代へ完全刷新！';

    this.summaryEraArrowEl = document.createElement('div');
    this.summaryEraArrowEl.className = 'drama-summary-era';

    summaryHeader.append(summaryEyebrow, this.summaryEraArrowEl);

    const causalList = document.createElement('div');
    causalList.className = 'drama-causal-list';

    this.summaryLimitEl = document.createElement('div');
    this.summaryLimitEl.className = 'drama-causal-item drama-causal-item--limit';

    this.summaryDecisionEl = document.createElement('div');
    this.summaryDecisionEl.className = 'drama-causal-item drama-causal-item--decision';

    this.summaryResultEl = document.createElement('div');
    this.summaryResultEl.className = 'drama-causal-item drama-causal-item--result';

    causalList.append(this.summaryLimitEl, this.summaryDecisionEl, this.summaryResultEl);

    this.finishBtn = document.createElement('button');
    this.finishBtn.type = 'button';
    this.finishBtn.id = 'drama-finish-btn';
    this.finishBtn.className = 'drama-primary-btn';

    summaryCard.append(summaryHeader, causalList, this.finishBtn);
    this.summarySection.appendChild(summaryCard);

    // 最終フラッシュレイヤー
    this.finalFlashEl = document.createElement('div');
    this.finalFlashEl.className = 'drama-final-flash';
    this.finalFlashEl.setAttribute('aria-hidden', 'true');

    this.overlay.append(
      this.waveStage,
      this.causeSection,
      this.tappingSection,
      this.summarySection,
      this.finalFlashEl,
    );

    const gameRoot = document.getElementById('game-root') ?? document.body;
    gameRoot.appendChild(this.overlay);

    // ボタンイベント登録
    this.nextToTapBtn.addEventListener('click', () => {
      if (this.step !== 'cause') return;
      this.enterStep('tapping');
    });

    this.tapBtn.addEventListener('click', () => {
      this.handleTap();
    });

    this.finishBtn.addEventListener('click', () => {
      if (this.step !== 'summary') return;
      const doneCallback = this.callbacks?.onComplete;
      this.closeOverlay();
      doneCallback?.();
    });
  }

  /** 歴史の壁 警告バナーを表示 */
  public showWallBanner(era: EraConfig): void {
    this.wallTitleEl.textContent = `⚠️ ${era.wallEvent.warningTitle}`;
    this.wallSubEl.textContent = '歴史の壁が発生し効率低下中！下の進化ボタンで突破しよう';
    this.wallBanner.hidden = false;
  }

  /** 歴史の壁 警告バナーを非表示 */
  public hideWallBanner(): void {
    this.wallBanner.hidden = true;
  }

  /** 警告バナーが表示中かどうか */
  public isWallBannerVisible(): boolean {
    return !this.wallBanner.hidden;
  }

  /** ドラマモーダルが開いているかどうか */
  public isOpen(): boolean {
    return this.step !== 'closed';
  }

  /** 現在のドラマステップを取得 */
  public getCurrentStep(): DramaStep {
    return this.step;
  }

  /** 現在の連打数を取得 */
  public getCurrentTaps(): number {
    return this.currentTaps;
  }

  /** 3ステップ時代転換ドラマを開始する */
  public startDrama(currentEra: EraConfig, nextEra: EraConfig, callbacks: DramaCallbacks): void {
    this.clearTimers();
    this.callbacks = callbacks;
    this.currentTaps = 0;
    this.requiredTaps = Math.max(1, currentEra.wallEvent.requiredTaps);
    this.isFinalizing = false;

    // Step 1: 原因説明
    this.causeTitleEl.textContent = currentEra.wallEvent.warningTitle;
    this.causeEraChipEl.textContent = `${currentEra.currencyIcon} ${currentEra.name}`;
    this.causeTextEl.textContent = currentEra.wallEvent.causeText;

    // Step 2: 連打カットイン
    this.oldCornerBadge.textContent = `${currentEra.currencyIcon} ${currentEra.name}`;
    this.newCornerBadge.textContent = `${nextEra.currencyIcon} ${nextEra.name}`;
    this.tapTitlePrefixEl.textContent = '時代進化！';
    this.tapTitleDecisionEl.textContent = currentEra.wallEvent.decisionTitle;
    this.tapEraOldEl.textContent = currentEra.shortName;
    this.tapEraNewEl.textContent = nextEra.shortName;
    this.tapCauseLineEl.textContent = currentEra.wallEvent.causeText;
    this.tapBtn.disabled = false;
    this.updateTapVisuals();

    // Step 3: 3段因果まとめ
    this.summaryEraArrowEl.textContent = `${currentEra.shortName} ➔ ${nextEra.shortName}`;
    this.summaryLimitEl.textContent = `🛑 限界：${currentEra.wallEvent.warningTitle}`;
    this.summaryDecisionEl.textContent = `⚡ 決断：${currentEra.wallEvent.decisionTitle}`;
    this.summaryResultEl.textContent = `🌟 新時代：${currentEra.wallEvent.resultSummaryText}`;
    this.finishBtn.textContent = `🚀 ${nextEra.name}をスタート！`;

    this.finalFlashEl.classList.remove('is-flashing');
    this.overlay.hidden = false;
    this.enterStep('cause');
  }

  private enterStep(nextStep: DramaStep): void {
    this.step = nextStep;
    this.overlay.dataset.step = nextStep;

    this.causeSection.hidden = nextStep !== 'cause';
    this.tappingSection.hidden = nextStep !== 'tapping';
    this.summarySection.hidden = nextStep !== 'summary';
    this.waveStage.hidden = nextStep !== 'tapping';

    if (nextStep === 'tapping') {
      this.updateTapVisuals();
    }
  }

  private handleTap(): void {
    if (this.step !== 'tapping' || this.isFinalizing) return;

    this.currentTaps = Math.min(this.requiredTaps, this.currentTaps + 1);
    this.updateTapVisuals();
    this.triggerCardShake();

    this.callbacks?.onTap(this.currentTaps, this.requiredTaps);

    if (this.currentTaps >= this.requiredTaps) {
      this.isFinalizing = true;
      this.tapBtn.disabled = true;
      this.playFinalFlash();
      this.callbacks?.onSwapEra();

      this.summaryTimerId = window.setTimeout(() => {
        this.summaryTimerId = null;
        if (this.step === 'tapping') {
          this.enterStep('summary');
        }
      }, 260);
    }
  }

  private updateTapVisuals(): void {
    const progress = Math.min(1, Math.max(0, this.currentTaps / this.requiredTaps));
    const pct = Math.round(progress * 100);

    this.tapBtnCountEl.textContent = `${this.currentTaps} / ${this.requiredTaps}`;
    this.tapBtn.setAttribute('aria-label', `連打で進化！（${this.currentTaps}/${this.requiredTaps}）`);
    this.tapProgressFillEl.style.width = `${pct}%`;

    // 左上から右下へ斜めに展開する5頂点ポリゴン（0%〜100%を滑らかに補間）
    const s = 2 * progress;
    const xEnd = Math.min(s, 1) * 100;
    const tail = Math.max(s - 1, 0) * 100;
    this.newEraLayer.style.clipPath = `polygon(0% 0%, ${xEnd.toFixed(1)}% 0%, ${xEnd.toFixed(1)}% ${tail.toFixed(1)}%, ${tail.toFixed(1)}% ${xEnd.toFixed(1)}%, 0% ${xEnd.toFixed(1)}%)`;

    // 斜めエネルギーウェーブを画面アスペクト比に沿った角度で移動
    const w = this.overlay.clientWidth || window.innerWidth || 390;
    const h = this.overlay.clientHeight || window.innerHeight || 844;
    const angleDeg = -(Math.atan2(h, w) * 180) / Math.PI;
    const posPct = (progress * 100).toFixed(1);
    this.goldenWaveEl.style.left = `${posPct}%`;
    this.goldenWaveEl.style.top = `${posPct}%`;
    this.goldenWaveEl.style.transform = `translate(-50%, -50%) rotate(${angleDeg.toFixed(1)}deg)`;
    this.goldenWaveEl.style.opacity = progress <= 0 ? '0.78' : '0.98';

    // 旧時代バッジは徐々に薄くなり、新時代バッジは際立つ
    this.oldCornerBadge.style.opacity = String(Math.max(0.32, 1 - progress * 0.68));
    this.newCornerBadge.style.opacity = String(0.65 + progress * 0.35);
  }

  private triggerCardShake(): void {
    this.tapCardEl.classList.remove('is-shaking');
    void this.tapCardEl.offsetHeight;
    this.tapCardEl.classList.add('is-shaking');

    if (this.shakeTimerId !== null) {
      window.clearTimeout(this.shakeTimerId);
    }
    this.shakeTimerId = window.setTimeout(() => {
      this.tapCardEl.classList.remove('is-shaking');
      this.shakeTimerId = null;
    }, 160);
  }

  private playFinalFlash(): void {
    this.finalFlashEl.classList.remove('is-flashing');
    void this.finalFlashEl.offsetHeight;
    this.finalFlashEl.classList.add('is-flashing');
  }

  private closeOverlay(): void {
    this.clearTimers();
    this.step = 'closed';
    this.isFinalizing = false;
    this.overlay.dataset.step = 'closed';
    this.overlay.hidden = true;
    this.waveStage.hidden = true;
    this.causeSection.hidden = true;
    this.tappingSection.hidden = true;
    this.summarySection.hidden = true;
    this.finalFlashEl.classList.remove('is-flashing');
    this.callbacks = null;
  }

  private clearTimers(): void {
    if (this.summaryTimerId !== null) {
      window.clearTimeout(this.summaryTimerId);
      this.summaryTimerId = null;
    }
    if (this.shakeTimerId !== null) {
      window.clearTimeout(this.shakeTimerId);
      this.shakeTimerId = null;
    }
  }
}
