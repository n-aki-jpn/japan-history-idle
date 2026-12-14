import { Haptics, ImpactStyle } from '@capacitor/haptics';

/**
 * 手触り演出（Juice）管理：
 * - Capacitor Haptics による端末振動（Light / Medium / Heavy、Web環境では安全にフォールバック）
 * - Web Audio API による軽量プロシージャル効果音（連続通貨回収でのピッチ上昇SE対応）
 */
export class JuiceSystem {
  private audioCtx: AudioContext | null = null;
  private pickupCombo = 0;
  private lastPickupTime = 0;
  private lastLightHapticTime = 0;
  private soundEnabled = true;
  private hapticsEnabled = true;

  /** 効果音ON/OFFを設定 */
  public setSoundEnabled(v: boolean): void {
    this.soundEnabled = v;
  }

  /** 効果音が有効かどうかを返す */
  public isSoundEnabled(): boolean {
    return this.soundEnabled;
  }

  /** ハプティクス振動ON/OFFを設定 */
  public setHapticsEnabled(v: boolean): void {
    this.hapticsEnabled = v;
  }

  /** ハプティクス振動が有効かどうかを返す */
  public isHapticsEnabled(): boolean {
    return this.hapticsEnabled;
  }

  /** Web環境でユーザー操作前の自動AudioContext/Vibrate警告・介入を防ぐ判定 */
  private canTriggerWebFeedback(): boolean {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (cap?.isNativePlatform?.()) return true;
    const ua = (navigator as unknown as { userActivation?: { hasBeenActive?: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive) return false;
    return true;
  }

  /** ユーザー初回タッチ時に AudioContext をアンロック */
  public unlockAudio(): void {
    if (!this.canTriggerWebFeedback()) return;
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        this.audioCtx = new Ctx();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => { });
    }
  }

  /** ハプティクス振動（連打過負荷を防ぐスロットル付き） */
  public haptic(level: 'light' | 'medium' | 'heavy'): void {
    if (!this.hapticsEnabled || !this.canTriggerWebFeedback()) return;
    const now = performance.now();
    if (level === 'light' && now - this.lastLightHapticTime < 45) {
      return;
    }
    if (level === 'light') {
      this.lastLightHapticTime = now;
    }

    const style =
      level === 'heavy'
        ? ImpactStyle.Heavy
        : level === 'medium'
          ? ImpactStyle.Medium
          : ImpactStyle.Light;

    void Haptics.impact({ style }).catch(() => {
      // ブラウザ非対応時は例外を握りつぶして無停止で動作
    });
  }

  /** 収穫時の軽快なポップ音 */
  public playHarvest(): void {
    this.haptic('light');
    this.playTone(390, 560, 0.065, 'triangle', 0.09);
  }

  /** 倉庫への納品音 */
  public playDeliver(): void {
    this.haptic('light');
    this.playTone(280, 420, 0.075, 'sine', 0.1);
  }

  /** 通貨（米俵）マグネット回収音：連続取得するほどピッチが段階的に上昇！ */
  public playCurrencyCollect(): void {
    const now = performance.now();
    if (now - this.lastPickupTime < 550) {
      this.pickupCombo = Math.min(this.pickupCombo + 1, 16);
    } else {
      this.pickupCombo = 0;
    }
    this.lastPickupTime = now;

    this.haptic('light');
    // 半音ずつ心地よくピッチアップ（523Hz C5 〜）
    const baseFreq = 523.25 * Math.pow(2, this.pickupCombo / 14);
    this.playTone(baseFreq, baseFreq * 1.25, 0.09, 'sine', 0.11);
  }

  /** 拡張パッドへの資金投入音 */
  public playPadInvest(progressRatio: number): void {
    this.haptic('light');
    const freq = 340 + progressRatio * 320;
    this.playTone(freq, freq * 1.12, 0.055, 'triangle', 0.08);
  }

  /** 領地拡張完了（「ボコンッ！」＋和風ペンタトニック祝福ファンファーレ） */
  public playPlotUnlock(): void {
    this.haptic('heavy');
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    // 陽音階（D5 - E5 - G5 - A5 - D6）のきらめくアルペジオ
    const notes = [587.33, 659.25, 783.99, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      const startOffset = idx * 0.055;
      this.playScheduledTone(freq, freq * 1.02, startOffset, 0.22, 'triangle', 0.13);
    });
  }

  /** 歴史の壁発生時の警告SE（ドラマチックな2連警鐘・太鼓＋強ハプティクス） */
  public playWallWarning(): void {
    this.haptic('heavy');
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    // 2連の重い太鼓ドン＋不穏な低〜中音警告チャイム
    for (let i = 0; i < 2; i++) {
      const offset = i * 0.22;
      this.playScheduledTone(145, 58, offset, 0.2, 'sine', 0.18);
      this.playScheduledTone(440, 392, offset, 0.19, 'sawtooth', 0.08);
      this.playScheduledTone(622.25, 587.33, offset + 0.02, 0.17, 'triangle', 0.1);
    }
  }

  /** 時代進化連打タップ音（ステップ進行に応じて音階と和音が上昇、最終ステップでHeavy振動） */
  public playEvolutionTap(step: number, total: number): void {
    const safeTotal = Math.max(1, total);
    const clampedStep = Math.max(1, Math.min(safeTotal, step));
    this.haptic(clampedStep >= safeTotal ? 'heavy' : 'medium');

    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    const progress = (clampedStep - 1) / Math.max(1, safeTotal - 1);
    // ペンタトニック基音を段階的に上昇させる
    const baseFreq = 392.0 * Math.pow(2, progress * 0.75);
    this.playScheduledTone(baseFreq, baseFreq * 1.04, 0, 0.18, 'triangle', 0.14);
    this.playScheduledTone(baseFreq * 1.25, baseFreq * 1.28, 0.015, 0.18, 'sine', 0.11);
    this.playScheduledTone(baseFreq * 1.5, baseFreq * 1.55, 0.03, 0.2, 'triangle', 0.1);
  }

  /** 時代進化完了の壮大な6音ペンタトニックファンファーレ */
  public playEraEvolutionComplete(): void {
    this.haptic('heavy');
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    // 壮大な6音和風ペンタトニック（D5 - E5 - G5 - A5 - B5 - D6）＋締めの和音
    const notes = [587.33, 659.25, 783.99, 880.0, 987.77, 1174.66];
    notes.forEach((freq, idx) => {
      const startOffset = idx * 0.065;
      const isLast = idx === notes.length - 1;
      this.playScheduledTone(
        freq,
        freq * 1.015,
        startOffset,
        isLast ? 0.45 : 0.24,
        'triangle',
        isLast ? 0.16 : 0.13
      );
    });
    // 重厚な低音ルート和音
    this.playScheduledTone(293.66, 293.66, 0.32, 0.48, 'sine', 0.13);
  }

  /** VIP偉人出現時のきらめきチャイム */
  public playVipAppear(): void {
    this.haptic('medium');
    const notes = [659.25, 880.0, 1046.5, 1318.51];
    notes.forEach((freq, idx) => {
      this.playScheduledTone(freq, freq * 1.02, idx * 0.055, 0.2, 'triangle', 0.12);
    });
  }

  /** VIPクイズ正解時：3倍フィーバー突入ファンファーレ */
  public playQuizCorrect(): void {
    this.haptic('heavy');
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, idx) => {
      const isLast = idx === notes.length - 1;
      this.playScheduledTone(
        freq,
        freq * 1.02,
        idx * 0.05,
        isLast ? 0.36 : 0.18,
        'triangle',
        isLast ? 0.15 : 0.12
      );
    });
  }

  /** VIPクイズ不正解時（解説＋チップ受取のやさしいチャイム） */
  public playQuizTip(): void {
    this.haptic('light');
    this.playScheduledTone(440.0, 493.88, 0, 0.14, 'sine', 0.1);
    this.playScheduledTone(587.33, 659.25, 0.08, 0.18, 'sine', 0.1);
  }

  /** キャラ＆スタッフ強化時のレベルアップ演出音（連続購入時ストリークに応じてピッチ上昇） */
  public playLevelUp(streak = 0): void {
    this.haptic('medium');
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    const pitchShift = Math.pow(2, Math.min(Math.max(0, streak), 10) / 16);
    // 明るい上昇アルペジオ（C5 - E5 - G5 - C6 - E6）
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, idx) => {
      const f = freq * pitchShift;
      const startOffset = idx * 0.045;
      const isLast = idx === notes.length - 1;
      this.playScheduledTone(
        f,
        f * 1.015,
        startOffset,
        isLast ? 0.34 : 0.16,
        'triangle',
        isLast ? 0.14 : 0.11
      );
    });
    // きらめく高音倍音シマー
    this.playScheduledTone(1567.98 * pitchShift, 2093.0 * pitchShift, 0.13, 0.28, 'sine', 0.075);
    this.playScheduledTone(2093.0 * pitchShift, 2637.02 * pitchShift, 0.19, 0.26, 'sine', 0.055);
  }

  /** 会心ドロップ発生時のきらめくヒットチャイム */
  public playCritDrop(isSuper: boolean): void {
    this.haptic(isSuper ? 'medium' : 'light');
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    this.playScheduledTone(783.99, 1174.66, 0, 0.12, 'triangle', 0.12);
    this.playScheduledTone(1046.5, 1567.98, 0.045, 0.14, 'sine', 0.11);
    if (isSuper) {
      this.playScheduledTone(1567.98, 2349.32, 0.09, 0.22, 'sine', 0.12);
      this.playScheduledTone(2093.0, 2637.02, 0.14, 0.22, 'triangle', 0.085);
    }
  }

  /** コンボ倍率ティア上昇時の軽快な和風ペンタトニック上昇音 */
  public playComboTier(tier: number): void {
    this.haptic('light');
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    const shift = Math.pow(2, Math.max(0, Math.min(4, tier - 1)) * 0.18);
    this.playScheduledTone(587.33 * shift, 783.99 * shift, 0, 0.11, 'triangle', 0.1);
    this.playScheduledTone(880.0 * shift, 1174.66 * shift, 0.04, 0.16, 'sine', 0.11);
  }

  /** 歴史ラッシュ・フィーバー突入時の高揚ファンファーレ */
  public playRushFeverStart(): void {
    this.haptic('heavy');
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    // 低音ドラムアタック
    this.playScheduledTone(150, 52, 0, 0.24, 'sine', 0.2);
    // 6音高速上昇ファンファーレ
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((freq, idx) => {
      const isLast = idx === notes.length - 1;
      this.playScheduledTone(
        freq,
        freq * 1.03,
        idx * 0.042,
        isLast ? 0.42 : 0.18,
        'triangle',
        isLast ? 0.16 : 0.12
      );
    });
    this.playScheduledTone(2093.0, 2637.02, 0.22, 0.36, 'sine', 0.09);
  }

  /** 黄金のお宝回収時の大当たり（ジャックポット）連打アルペジオ */
  public playJackpot(): void {
    this.haptic('heavy');
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    const notes = [659.25, 783.99, 987.77, 1318.51, 1567.98, 1975.53, 2637.02];
    notes.forEach((freq, idx) => {
      const isLast = idx === notes.length - 1;
      this.playScheduledTone(
        freq,
        freq * 1.02,
        idx * 0.036,
        isLast ? 0.38 : 0.16,
        'sine',
        isLast ? 0.15 : 0.11
      );
    });
  }

  /** 連続プチミッション達成時の爽快3音ベル */
  public playMissionComplete(): void {
    this.haptic('medium');
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    this.playScheduledTone(659.25, 680, 0, 0.13, 'triangle', 0.12);
    this.playScheduledTone(880.0, 900, 0.055, 0.14, 'triangle', 0.12);
    this.playScheduledTone(1318.51, 1350, 0.11, 0.28, 'sine', 0.14);
  }

  /** オフライン放置収益受取時の祝福チャイム */
  public playOfflineClaim(): void {
    this.haptic('medium');
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playScheduledTone(freq, freq * 1.015, idx * 0.06, 0.24, 'triangle', 0.13);
    });
  }

  /** 石斧の伐採ヒット音（乾いた木質ノック＋Light振動） */
  public playAxeChopHit(): void {
    this.haptic('light');
    this.playScheduledTone(210, 95, 0, 0.065, 'triangle', 0.13);
    this.playScheduledTone(520, 260, 0, 0.032, 'sine', 0.06);
  }

  /** 伐採完了で木が倒れる音（きしみ降下＋地響き＋Medium振動） */
  public playTreeFall(): void {
    this.haptic('medium');
    this.playScheduledTone(340, 130, 0, 0.22, 'sawtooth', 0.055);
    this.playScheduledTone(120, 45, 0.14, 0.16, 'sine', 0.16);
  }

  /** 槍での狩猟ヒット音（鋭い突き＋Light振動） */
  public playSpearHit(): void {
    this.haptic('light');
    this.playScheduledTone(680, 220, 0, 0.06, 'triangle', 0.11);
    this.playScheduledTone(190, 85, 0.01, 0.055, 'sine', 0.12);
  }

  /** イノシシ討伐完了のコミカルで弾むポップ音（Medium振動） */
  public playBoarDefeat(): void {
    this.haptic('medium');
    this.playScheduledTone(320, 660, 0, 0.085, 'triangle', 0.12);
    this.playScheduledTone(540, 880, 0.055, 0.11, 'sine', 0.13);
  }

  /** ツルハシ採掘ヒット音（硬質な金属クリンク＋Light振動） */
  public playPickaxeHit(): void {
    this.haptic('light');
    this.playScheduledTone(1480, 920, 0, 0.055, 'triangle', 0.11);
    this.playScheduledTone(2280, 1860, 0.008, 0.075, 'sine', 0.075);
    this.playScheduledTone(260, 110, 0, 0.045, 'triangle', 0.1);
  }

  /** 鉱石・岩塊の破砕完了音（ザクッとした砕け音＋Medium振動） */
  public playRockBreak(): void {
    this.haptic('medium');
    this.playScheduledTone(170, 52, 0, 0.16, 'sine', 0.15);
    this.playScheduledTone(420, 140, 0, 0.09, 'sawtooth', 0.07);
    this.playScheduledTone(310, 110, 0.04, 0.1, 'triangle', 0.1);
    this.playScheduledTone(560, 210, 0.075, 0.085, 'triangle', 0.085);
  }

  /** 鮮魚釣り上げ完了音（水しぶきの泡＋明るいチャイム＋Medium振動） */
  public playFishCatch(): void {
    this.haptic('medium');
    this.playScheduledTone(340, 620, 0, 0.06, 'sine', 0.1);
    this.playScheduledTone(480, 860, 0.045, 0.07, 'sine', 0.1);
    this.playScheduledTone(783.99, 1046.5, 0.09, 0.13, 'triangle', 0.12);
    this.playScheduledTone(1046.5, 1318.51, 0.14, 0.16, 'sine', 0.11);
  }

  /** 令和レーザー採掘パルス音（SFビーム照射＋Light振動） */
  public playLaserZap(): void {
    this.haptic('light');
    this.playScheduledTone(1320, 420, 0, 0.075, 'sawtooth', 0.065);
    this.playScheduledTone(1980, 880, 0.005, 0.065, 'sine', 0.085);
  }

  /** 交易船・蒸気機関車・スマート便の出荷発進SE（祝祭汽笛・チャイム＋Heavy振動） */
  public playShipmentDepart(): void {
    this.haptic('heavy');
    this.playScheduledTone(220, 224, 0, 0.32, 'triangle', 0.14);
    this.playScheduledTone(330, 336, 0.015, 0.30, 'sawtooth', 0.06);
    this.playScheduledTone(587.33, 596, 0.14, 0.22, 'triangle', 0.12);
    this.playScheduledTone(880, 892, 0.21, 0.28, 'sine', 0.12);
  }

  /** 疾風ダッシュ発動SE（急上昇風切り＋きらめきバースト） */
  public playDashBurst(): void {
    this.haptic('medium');
    this.playScheduledTone(240, 880, 0, 0.13, 'triangle', 0.13);
    this.playScheduledTone(980, 1480, 0.025, 0.1, 'sine', 0.09);
  }

  /** レア珍獣・レアキャラ出現時のいたずらチャイム */
  public playRareAppear(): void {
    this.haptic('medium');
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      this.playScheduledTone(freq, freq * 1.03, idx * 0.05, 0.16, 'triangle', 0.11);
    });
  }

  /** レア珍獣・レアキャラへの打撃ヒットSE（残りHP減少に応じてピッチ上昇） */
  public playRareHit(remainingHp: number): void {
    this.haptic('medium');
    const pitchBoost = 1 + Math.max(0, 3 - remainingHp) * 0.22;
    this.playScheduledTone(180, 75, 0, 0.1, 'triangle', 0.14);
    this.playScheduledTone(660 * pitchBoost, 990 * pitchBoost, 0.01, 0.12, 'sine', 0.12);
  }

  /** 歴史のひらめきカード選択時の祝福和音ファンファーレ */
  public playPolicyPick(): void {
    this.haptic('heavy');
    const notes = [523.25, 659.25, 783.99, 1046.5, 1567.98];
    notes.forEach((freq, idx) => {
      const isLast = idx === notes.length - 1;
      this.playScheduledTone(
        freq,
        freq * 1.015,
        idx * 0.048,
        isLast ? 0.36 : 0.18,
        'triangle',
        isLast ? 0.14 : 0.11
      );
    });
  }

  /** 天候イベント発生時のやさしいウインドチャイム */
  public playWeatherShift(): void {
    this.haptic('light');
    const notes = [880.0, 1174.66, 1318.51];
    notes.forEach((freq, idx) => {
      this.playScheduledTone(freq, freq * 1.01, idx * 0.07, 0.24, 'sine', 0.07);
    });
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number
  ): void {
    this.playScheduledTone(startFreq, endFreq, 0, duration, type, gainPeak);
  }

  private playScheduledTone(
    startFreq: number,
    endFreq: number,
    delaySec: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number
  ): void {
    if (!this.soundEnabled) return;
    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== 'running') return;

    const startTime = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }
}

