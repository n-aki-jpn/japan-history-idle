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

  /** ユーザー初回タッチ時に AudioContext をアンロック */
  public unlockAudio(): void {
    if (typeof window === 'undefined') return;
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

