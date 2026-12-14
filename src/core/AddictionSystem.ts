import type { EraConfig } from '../types/game';

/** コンボ・ラッシュ・プチミッションに連動する行動種別 */
export type GameplayActionKind =
  | 'gather'
  | 'process_in'
  | 'process_out'
  | 'sell'
  | 'collect'
  | 'invest'
  | 'unlock'
  | 'upgrade'
  | 'treasure'
  | 'dash'
  | 'rare_defeat';

/** 連続プチミッション（Micro-Bounty）の判定種別 */
export type MicroMissionKind =
  | 'gather'
  | 'process'
  | 'sell'
  | 'earn'
  | 'upgrade'
  | 'combo'
  | 'invest'
  | 'treasure';

export interface AddictionActionResult {
  comboCount: number;
  comboTier: number;
  comboMult: number;
  tierLabel: string;
  tierUp: boolean;
  rushTriggered: boolean;
  rushCharge: number;
}

export interface MicroMissionClearResult {
  cleared: boolean;
  reward: number;
  streak: number;
  clearedLabel: string;
}

export interface MicroMissionHudSnapshot {
  text: string;
  progressRatio: number;
  rewardText: string;
  streak: number;
  justCleared: boolean;
}

export interface ComboRushHudSnapshot {
  visible: boolean;
  comboCount: number;
  comboMult: number;
  tierLabel: string;
  rushCharge: number;
  rushActive: boolean;
  rushRemainingSec: number;
}

interface MissionTemplate {
  kind: MicroMissionKind;
  target: number;
  baseReward: number;
  labelByEra: Record<EraConfig['id'], string>;
}

const COMBO_MAX_TIMER_SEC = 5.5;
const RUSH_DURATION_SEC = 12.0;
const LUCKY_SPEED_DURATION_SEC = 6.0;
const IDLE_DECAY_GRACE_SEC = 6.0;

const MISSION_TEMPLATES: readonly MissionTemplate[] = [
  {
    kind: 'gather',
    target: 3,
    baseReward: 12,
    labelByEra: {
      jomon: '獲物・木を採取',
      edo: '魚・鉱石を採取',
      meiji: '繭・石炭を採取',
      reiwa: '鉱床・電力を採取',
    },
  },
  {
    kind: 'process',
    target: 2,
    baseReward: 15,
    labelByEra: {
      jomon: '焚き火・製材で加工',
      edo: '鍛冶屋・瓦窯で加工',
      meiji: '製糸場・高炉で加工',
      reiwa: '半導体・精密機で加工',
    },
  },
  {
    kind: 'sell',
    target: 3,
    baseReward: 18,
    labelByEra: {
      jomon: '交換所で焼き肉販売',
      edo: '屋台・北前船へ出荷',
      meiji: '取引所・SLへ出荷',
      reiwa: '自販機・新幹線へ出荷',
    },
  },
  {
    kind: 'earn',
    target: 24,
    baseReward: 20,
    labelByEra: {
      jomon: 'お米を集める',
      edo: '小判を集める',
      meiji: '円を集める',
      reiwa: '電子マネーを集める',
    },
  },
  {
    kind: 'invest',
    target: 4,
    baseReward: 22,
    labelByEra: {
      jomon: '拡張パッドへ投入',
      edo: '城下町パッドへ投入',
      meiji: '近代化パッドへ投入',
      reiwa: '未来都市パッドへ投入',
    },
  },
  {
    kind: 'combo',
    target: 12,
    baseReward: 24,
    labelByEra: {
      jomon: '12コンボを達成',
      edo: '12コンボを達成',
      meiji: '12コンボを達成',
      reiwa: '12コンボを達成',
    },
  },
  {
    kind: 'upgrade',
    target: 1,
    baseReward: 26,
    labelByEra: {
      jomon: '強化を1回する',
      edo: '強化を1回する',
      meiji: '強化を1回する',
      reiwa: '強化を1回する',
    },
  },
  {
    kind: 'treasure',
    target: 1,
    baseReward: 32,
    labelByEra: {
      jomon: '黄金のお宝を回収',
      edo: '黄金の千両箱を回収',
      meiji: '黄金トランクを回収',
      reiwa: '量子お宝を回収',
    },
  },
];

function computeTierInfo(comboCount: number): { tier: number; mult: number; label: string } {
  if (comboCount >= 40) return { tier: 4, mult: 2.5, label: '神業!' };
  if (comboCount >= 25) return { tier: 3, mult: 2.0, label: 'SUPER!' };
  if (comboCount >= 12) return { tier: 2, mult: 1.5, label: 'GREAT!' };
  if (comboCount >= 5) return { tier: 1, mult: 1.2, label: 'NICE!' };
  return { tier: 0, mult: 1.0, label: '' };
}

/**
 * 中毒性ループ（コンボ倍率・歴史ラッシュ・ラッキーブースト・連続プチミッション）の中核ステート管理
 * - 全4時代で共通動作し、毎フレーム新規オブジェクト生成ゼロでHUDスナップショットを同期する
 */
export class AddictionSystem {
  private comboCount = 0;
  private comboTimer = 0;
  private comboTier = 0;
  private comboMult = 1.0;
  private comboTierLabel = '';

  private rushCharge = 0; // 0..100
  private rushRemainingSec = 0;
  private luckySpeedRemainingSec = 0;
  private idleSinceActionSec = 0;

  private collectThrottleSec = 0;
  private investThrottleSec = 0;

  // 歴史のひらめきカード＆天候イベントによる外部バフ補正（ゼロGC）
  private rushDurationBonusSec = 0;
  private comboTimerBonusSec = 0;
  private rushChargeMult = 1;
  private rushIncomeBonus = 0;
  private critChanceBonus = 0;
  private superCritMult = 1;
  private weatherRushChargeMult = 1;
  private weatherCritBonus = 0;

  private missionIndex = 0;
  private missionProgress = 0;
  private missionStreak = 0;
  private missionClearFlashTimer = 0;

  private readonly actionResultScratch: AddictionActionResult = {
    comboCount: 0,
    comboTier: 0,
    comboMult: 1.0,
    tierLabel: '',
    tierUp: false,
    rushTriggered: false,
    rushCharge: 0,
  };

  private readonly missionClearScratch: MicroMissionClearResult = {
    cleared: false,
    reward: 0,
    streak: 0,
    clearedLabel: '',
  };

  private readonly missionHudScratch: MicroMissionHudSnapshot = {
    text: '',
    progressRatio: 0,
    rewardText: '',
    streak: 0,
    justCleared: false,
  };

  private readonly comboRushHudScratch: ComboRushHudSnapshot = {
    visible: false,
    comboCount: 0,
    comboMult: 1.0,
    tierLabel: '',
    rushCharge: 0,
    rushActive: false,
    rushRemainingSec: 0,
  };

  /** 毎フレームのタイマー減衰・ラッシュ経過更新 */
  public update(dt: number): void {
    this.collectThrottleSec = Math.max(0, this.collectThrottleSec - dt);
    this.investThrottleSec = Math.max(0, this.investThrottleSec - dt);
    this.missionClearFlashTimer = Math.max(0, this.missionClearFlashTimer - dt);

    if (this.luckySpeedRemainingSec > 0) {
      this.luckySpeedRemainingSec = Math.max(0, this.luckySpeedRemainingSec - dt);
    }

    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer <= 0 && !this.isRushActive()) {
        this.comboCount = 0;
        this.comboTier = 0;
        this.comboMult = 1.0;
        this.comboTierLabel = '';
      }
    }

    if (this.rushRemainingSec > 0) {
      this.rushRemainingSec = Math.max(0, this.rushRemainingSec - dt);
      if (this.rushRemainingSec <= 0 && this.comboTimer <= 0) {
        this.comboCount = 0;
        this.comboTier = 0;
        this.comboMult = 1.0;
        this.comboTierLabel = '';
      }
    } else {
      this.idleSinceActionSec += dt;
      if (this.idleSinceActionSec > IDLE_DECAY_GRACE_SEC && this.rushCharge > 0) {
        this.rushCharge = Math.max(0, this.rushCharge - 1.2 * dt);
      }
    }
  }

  /** アクション発生時のコンボ加算・ラッシュゲージ充填・ティアアップ/ラッシュ発動判定 */
  public registerAction(
    kind: GameplayActionKind,
    amount = 1,
    chargeGain?: number
  ): AddictionActionResult {
    const res = this.actionResultScratch;
    res.tierUp = false;
    res.rushTriggered = false;

    // 連続フレームでの過剰カウント防止（ただし売上・獲得やミッション進捗用とは別にコンボ側をスロットル）
    let allowComboStep = true;
    if (kind === 'collect') {
      if (this.collectThrottleSec > 0) {
        allowComboStep = false;
      } else {
        this.collectThrottleSec = 0.14;
      }
    } else if (kind === 'invest') {
      if (this.investThrottleSec > 0) {
        allowComboStep = false;
      } else {
        this.investThrottleSec = 0.2;
      }
    }

    const defaultCharge = this.getDefaultChargeGain(kind);
    const rawGain = chargeGain ?? defaultCharge;
    const gain = rawGain * this.rushChargeMult * this.weatherRushChargeMult;
    const maxComboTimer = COMBO_MAX_TIMER_SEC + this.comboTimerBonusSec;
    const rushDuration = RUSH_DURATION_SEC + this.rushDurationBonusSec;
    this.idleSinceActionSec = 0;

    if (allowComboStep) {
      const step = kind === 'treasure' || kind === 'unlock' ? Math.max(2, Math.min(3, Math.floor(amount))) : 1;
      const prevTier = this.comboTier;
      this.comboCount += step;
      this.comboTimer = maxComboTimer;

      const info = computeTierInfo(this.comboCount);
      this.comboTier = info.tier;
      this.comboMult = info.mult;
      this.comboTierLabel = info.label;
      if (info.tier > prevTier) {
        res.tierUp = true;
      }
    }

    if (this.rushRemainingSec <= 0 && gain > 0) {
      this.rushCharge = Math.min(100, this.rushCharge + gain);
      if (this.rushCharge >= 100) {
        this.rushCharge = 0;
        this.rushRemainingSec = rushDuration;
        this.comboTimer = Math.max(this.comboTimer, maxComboTimer);
        res.rushTriggered = true;
      }
    }

    res.comboCount = this.comboCount;
    res.comboTier = this.comboTier;
    res.comboMult = this.comboMult;
    res.tierLabel = this.comboTierLabel;
    res.rushCharge = this.rushCharge;
    return res;
  }

  /** 歴史のひらめきカード＆天候イベントからの外部バフ補正を設定 */
  public setExternalModifiers(opts: {
    rushDurationBonusSec: number;
    comboTimerBonusSec: number;
    rushChargeMult: number;
    rushIncomeBonus: number;
    critChanceBonus: number;
    superCritMult: number;
    weatherRushChargeMult?: number;
    weatherCritBonus?: number;
  }): void {
    this.rushDurationBonusSec = Math.max(0, opts.rushDurationBonusSec);
    this.comboTimerBonusSec = Math.max(0, opts.comboTimerBonusSec);
    this.rushChargeMult = Math.max(0.5, opts.rushChargeMult);
    this.rushIncomeBonus = Math.max(0, opts.rushIncomeBonus);
    this.critChanceBonus = Math.max(0, opts.critChanceBonus);
    this.superCritMult = Math.max(1, opts.superCritMult);
    this.weatherRushChargeMult = Math.max(0.5, opts.weatherRushChargeMult ?? 1);
    this.weatherCritBonus = Math.max(0, opts.weatherCritBonus ?? 0);
  }

  /** ラッシュゲージのみ直接加算（ミッション達成や特別ボーナス用） */
  public addRushCharge(gain: number): boolean {
    if (this.rushRemainingSec > 0 || gain <= 0) return false;
    this.idleSinceActionSec = 0;
    this.rushCharge = Math.min(100, this.rushCharge + gain);
    if (this.rushCharge >= 100) {
      this.rushCharge = 0;
      this.rushRemainingSec = RUSH_DURATION_SEC + this.rushDurationBonusSec;
      this.comboTimer = Math.max(this.comboTimer, COMBO_MAX_TIMER_SEC + this.comboTimerBonusSec);
      return true;
    }
    return false;
  }

  /** 黄金のお宝取得時の一時スピードブーストを起動 */
  public grantLuckySpeedBoost(durationSec = LUCKY_SPEED_DURATION_SEC): void {
    this.luckySpeedRemainingSec = Math.max(this.luckySpeedRemainingSec, durationSec);
  }

  /** デバッグメニュー用：18コンボ＋歴史ラッシュを即座に発動 */
  public forceTriggerRush(): void {
    this.idleSinceActionSec = 0;
    this.comboCount = Math.max(this.comboCount, 18);
    this.comboTimer = COMBO_MAX_TIMER_SEC + this.comboTimerBonusSec;
    const info = computeTierInfo(this.comboCount);
    this.comboTier = info.tier;
    this.comboMult = info.mult;
    this.comboTierLabel = info.label;
    this.rushCharge = 0;
    this.rushRemainingSec = RUSH_DURATION_SEC + this.rushDurationBonusSec;
    this.luckySpeedRemainingSec = Math.max(this.luckySpeedRemainingSec, LUCKY_SPEED_DURATION_SEC);
  }

  /** 連続プチミッションの進捗を加算し、達成したら報酬を計算して即座に次のミッションへ遷移 */
  public recordMissionProgress(
    kind: MicroMissionKind,
    delta: number,
    era: EraConfig,
    unlockedCount: number
  ): MicroMissionClearResult {
    const out = this.missionClearScratch;
    out.cleared = false;
    out.reward = 0;
    out.streak = this.missionStreak;
    out.clearedLabel = '';

    if (delta <= 0) return out;
    const tpl = this.getActiveTemplate();
    if (tpl.kind !== kind) return out;

    const scaledTarget = this.getScaledTarget(tpl, era, unlockedCount);
    if (kind === 'combo') {
      this.missionProgress = Math.max(this.missionProgress, this.comboCount);
    } else {
      this.missionProgress += delta;
    }

    if (this.missionProgress >= scaledTarget) {
      const reward = this.computeMissionReward(tpl, era, unlockedCount, this.missionStreak);
      const clearedLabel = tpl.labelByEra[era.id];
      this.missionStreak += 1;
      this.missionIndex = (this.missionIndex + 1) % MISSION_TEMPLATES.length;
      this.missionProgress = 0;
      this.missionClearFlashTimer = 0.7;

      // 次のミッションが 'combo' で既に条件付近にいた場合の初期値調整
      const nextTpl = this.getActiveTemplate();
      if (nextTpl.kind === 'combo' && this.comboCount > 0) {
        this.missionProgress = Math.min(
          this.getScaledTarget(nextTpl, era, unlockedCount) - 1,
          this.comboCount
        );
      }

      out.cleared = true;
      out.reward = reward;
      out.streak = this.missionStreak;
      out.clearedLabel = clearedLabel;
    }

    return out;
  }

  /** 時代変更時のリセット（コンボ・一時バフを切り替え、進行中ミッションの整合性を保つ） */
  public onEraChanged(era: EraConfig): void {
    this.comboCount = 0;
    this.comboTimer = 0;
    this.comboTier = 0;
    this.comboMult = 1.0;
    this.comboTierLabel = '';
    this.rushCharge = 0;
    this.rushRemainingSec = 0;
    this.luckySpeedRemainingSec = 0;
    this.idleSinceActionSec = 0;
    this.missionProgress = 0;
    this.missionIndex = ((this.missionIndex % MISSION_TEMPLATES.length) + MISSION_TEMPLATES.length) % MISSION_TEMPLATES.length;
    void era;
  }

  public restoreMissionState(index?: number, streak?: number): void {
    if (typeof index === 'number' && Number.isFinite(index) && index >= 0) {
      this.missionIndex = Math.floor(index) % MISSION_TEMPLATES.length;
    } else {
      this.missionIndex = 0;
    }
    if (typeof streak === 'number' && Number.isFinite(streak) && streak >= 0) {
      this.missionStreak = Math.min(999, Math.floor(streak));
    } else {
      this.missionStreak = 0;
    }
    this.missionProgress = 0;
  }

  public getMissionSaveState(): { microMissionIndex: number; microMissionStreak: number } {
    return {
      microMissionIndex: this.missionIndex,
      microMissionStreak: this.missionStreak,
    };
  }

  public isRushActive(): boolean {
    return this.rushRemainingSec > 0;
  }

  public isLuckySpeedActive(): boolean {
    return this.luckySpeedRemainingSec > 0;
  }

  public getComboCount(): number {
    return this.comboCount;
  }

  public getComboMultiplier(): number {
    return this.comboMult;
  }

  public getRushIncomeMultiplier(): number {
    return this.rushRemainingSec > 0 ? 2.0 + this.rushIncomeBonus : 1.0;
  }

  public getPlayerSpeedMultiplier(): number {
    let mult = 1.0;
    if (this.rushRemainingSec > 0) mult *= 1.42;
    if (this.luckySpeedRemainingSec > 0) mult *= 1.25;
    return Math.min(1.65, mult);
  }

  public getSwingSpeedMultiplier(): number {
    return this.rushRemainingSec > 0 ? 1.65 : 1.0;
  }

  public getMagnetRadiusMultiplier(): number {
    return this.rushRemainingSec > 0 ? 1.85 : 1.0;
  }

  public getAuraIntensity(): number {
    if (this.rushRemainingSec > 0) return 1.0;
    if (this.comboCount <= 0) return 0;
    return Math.min(0.85, 0.22 + this.comboTier * 0.16);
  }

  public getCritRates(): { critChance: number; superCritChance: number } {
    if (this.rushRemainingSec > 0) {
      return {
        critChance: 1.0,
        superCritChance: Math.min(0.45, 0.15 * this.superCritMult),
      };
    }
    const comboBonus = Math.min(0.08, this.comboTier * 0.02);
    return {
      critChance: Math.min(1.0, 0.22 + comboBonus + this.critChanceBonus + this.weatherCritBonus),
      superCritChance: Math.min(0.45, 0.05 * this.superCritMult),
    };
  }

  /** 毎フレームゼロGCで連続プチミッションのHUD表示スナップショットを返す */
  public getMicroMissionSnapshot(era: EraConfig, unlockedCount: number): MicroMissionHudSnapshot {
    const tpl = this.getActiveTemplate();
    const target = this.getScaledTarget(tpl, era, unlockedCount);
    const cur =
      tpl.kind === 'combo'
        ? Math.min(target, Math.max(this.missionProgress, this.comboCount))
        : Math.min(target, Math.floor(this.missionProgress));
    const reward = this.computeMissionReward(tpl, era, unlockedCount, this.missionStreak);
    const label = tpl.labelByEra[era.id];
    const streakPrefix = this.missionStreak > 0 ? `連続${this.missionStreak} ` : '';

    const snap = this.missionHudScratch;
    snap.text = `${streakPrefix}${label} (${cur}/${target})`;
    snap.progressRatio = target > 0 ? Math.min(1, cur / target) : 0;
    snap.rewardText = `🎁+${reward.toLocaleString('ja-JP')}${era.currencyUnit}`;
    snap.streak = this.missionStreak;
    snap.justCleared = this.missionClearFlashTimer > 0;
    return snap;
  }

  /** 毎フレームゼロGCでコンボ＆ラッシュピルのHUD表示スナップショットを返す */
  public getComboRushSnapshot(): ComboRushHudSnapshot {
    const rushActive = this.rushRemainingSec > 0;
    const visible = rushActive || this.comboCount >= 2 || this.rushCharge >= 15;
    const snap = this.comboRushHudScratch;
    snap.visible = visible;
    snap.comboCount = this.comboCount;
    snap.comboMult = this.comboMult;
    snap.tierLabel = this.comboTierLabel;
    const rushDuration = Math.max(1, RUSH_DURATION_SEC + this.rushDurationBonusSec);
    snap.rushCharge = rushActive
      ? (this.rushRemainingSec / rushDuration) * 100
      : this.rushCharge;
    snap.rushActive = rushActive;
    snap.rushRemainingSec = this.rushRemainingSec;
    return snap;
  }

  private getActiveTemplate(): MissionTemplate {
    return MISSION_TEMPLATES[this.missionIndex] ?? MISSION_TEMPLATES[0]!;
  }

  private getScaledTarget(tpl: MissionTemplate, era: EraConfig, unlockedCount: number): number {
    if (tpl.kind === 'earn') {
      const mult = Math.max(1, Math.round(era.costScale * (1 + unlockedCount * 0.25)));
      return tpl.target * mult;
    }
    return tpl.target;
  }

  private computeMissionReward(
    tpl: MissionTemplate,
    era: EraConfig,
    unlockedCount: number,
    streak: number
  ): number {
    const streakMult = 1 + Math.min(streak, 10) * 0.1;
    const growthMult = 1 + unlockedCount * 0.28;
    return Math.max(8, Math.round(tpl.baseReward * era.costScale * growthMult * streakMult));
  }

  private getDefaultChargeGain(kind: GameplayActionKind): number {
    switch (kind) {
      case 'gather':
        return 6;
      case 'process_in':
        return 5;
      case 'process_out':
        return 6;
      case 'sell':
        return 8;
      case 'collect':
        return 4;
      case 'invest':
        return 6;
      case 'unlock':
        return 22;
      case 'upgrade':
        return 12;
      case 'treasure':
        return 35;
      case 'dash':
        return 6;
      case 'rare_defeat':
        return 45;
    }
  }
}
