import type { EraConfig } from '../types/game';

/**
 * 9:16 縦画面セーフエリア対応 HUD コントローラー
 * DOM書き換えは値が変わったフレームのみ実行し、レイアウト負荷を極小化する。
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

  private readonly questText = document.getElementById('quest-text')!;
  private readonly triviaToast = document.getElementById('trivia-toast')!;
  private readonly triviaToastText = document.getElementById('trivia-toast-text')!;

  private lastCurrency = -1;
  private lastCarry = -1;
  private lastMaxCarry = -1;
  private lastUnlockedCount = -1;
  private lastQuest = '';

  private currencyPopTimer: number | null = null;
  private carryPopTimer: number | null = null;
  private triviaHideTimer: number | null = null;

  public applyEraTheme(era: EraConfig): void {
    this.currencyIcon.textContent = era.currencyIcon;
    this.currencyLabel.textContent = era.currencyName;
    this.currencyUnit.textContent = era.currencyUnit;
    this.carryIcon.textContent = era.resourceIcon;
    this.eraName.textContent = era.name.replace('時代', '');
  }

  public updateStats(params: {
    currency: number;
    carryCount: number;
    maxCarry: number;
    unlockedCount: number;
    totalPlots: number;
    questMessage: string;
  }): void {
    const { currency, carryCount, maxCarry, unlockedCount, totalPlots, questMessage } = params;

    if (currency !== this.lastCurrency) {
      const increased = this.lastCurrency >= 0 && currency > this.lastCurrency;
      this.lastCurrency = currency;
      this.currencyValue.textContent = currency.toLocaleString('ja-JP');
      if (increased) {
        this.triggerPillPop(this.currencyPill, 'currency');
      }
    }

    if (carryCount !== this.lastCarry || maxCarry !== this.lastMaxCarry) {
      const increased = this.lastCarry >= 0 && carryCount > this.lastCarry;
      this.lastCarry = carryCount;
      this.lastMaxCarry = maxCarry;
      this.carryValue.textContent = `${carryCount}/${maxCarry}`;

      const isFull = carryCount >= maxCarry;
      this.carryMaxBadge.hidden = !isFull;
      this.carryPill.classList.toggle('is-full', isFull);
      if (increased) {
        this.triggerPillPop(this.carryPill, 'carry');
      }
    }

    if (unlockedCount !== this.lastUnlockedCount) {
      this.lastUnlockedCount = unlockedCount;
      const ratio = totalPlots > 0 ? Math.min(1, unlockedCount / totalPlots) : 0;
      const pct = Math.round(ratio * 100);
      this.eraLevel.textContent = `LV.${1 + unlockedCount}`;
      this.eraProgressFill.style.width = `${pct}%`;
      this.eraProgressText.textContent = `${pct}%`;
    }

    if (questMessage !== this.lastQuest) {
      this.lastQuest = questMessage;
      this.questText.textContent = questMessage;
    }
  }

  /** 解放時の1行豆知識トーストを3.4秒間表示（操作は一切ブロックしない） */
  public showTriviaToast(text: string): void {
    this.triviaToastText.textContent = text;
    this.triviaToast.hidden = false;
    // アニメーション再トリガー
    this.triviaToast.style.animation = 'none';
    void this.triviaToast.offsetHeight;
    this.triviaToast.style.animation = '';

    if (this.triviaHideTimer !== null) {
      window.clearTimeout(this.triviaHideTimer);
    }
    this.triviaHideTimer = window.setTimeout(() => {
      this.triviaToast.hidden = true;
      this.triviaHideTimer = null;
    }, 3600);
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

