import { ALL_ITEM_IDS } from '../data/items';
import type {
  AppSettings,
  EraId,
  FrontierSaveState,
  ItemId,
  SaveData,
  SaveSummary,
  TargetFps,
} from '../types/game';

/**
 * 拡張セーブデータ（最高到達時代・FPS／サウンド／ハプティクス設定を含む）
 */
export interface ExtendedSaveData extends SaveData {
  highestEraIndex: number;
  targetFps: TargetFps;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  playerGatherPowerLevel: number;
  staffAbilityLevel: number;
  microMissionIndex?: number;
  microMissionStreak?: number;
  selectedPolicyIds?: string[];
  pendingPolicyPicks?: number;
  rareDefeatedCount?: number;
  plotRemainingMaterials?: Record<string, Record<string, number>>;
  stationStates?: Record<string, { input: number; output: number; secondaryInput?: number }>;
  playerCarriedItems?: ItemId[];
}

export type { AppSettings, SaveSummary, TargetFps };

const VALID_ITEM_ID_SET = new Set<string>(ALL_ITEM_IDS);
const VALID_ERA_IDS: readonly EraId[] = ['jomon', 'edo', 'meiji', 'reiwa'];
const VALID_ERA_ID_SET = new Set<string>(VALID_ERA_IDS);
const MAX_ERA_INDEX = VALID_ERA_IDS.length - 1;
const MAX_FRONTIER_AREAS = 9;

const SAVE_STORAGE_KEY = 'japan_history_automation_save_v1';
const SETTINGS_STORAGE_KEY = 'japan_history_settings_v1';
const OFFLINE_MIN_SECONDS = 30;
const OFFLINE_MAX_SECONDS = 28800; // 最大8時間

const DEFAULT_APP_SETTINGS: AppSettings = {
  targetFps: 60,
  soundEnabled: true,
  hapticsEnabled: true,
};

function sanitizeTargetFps(value: unknown, fallback: TargetFps = 60): TargetFps {
  return value === 30 || value === 60 ? value : fallback;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function sanitizeStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    result.push(item);
  }
  return result;
}

function sanitizeNumberRecord(value: unknown): Record<string, number> | null {
  if (!isPlainRecord(value)) return null;
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(value)) {
    if (typeof val !== 'number' || !Number.isFinite(val)) return null;
    result[key] = val;
  }
  return result;
}

function sanitizeNestedNumberRecord(value: unknown): Record<string, Record<string, number>> | undefined {
  if (!isPlainRecord(value)) return undefined;
  const result: Record<string, Record<string, number>> = {};
  for (const [plotId, rawMats] of Object.entries(value)) {
    if (!isPlainRecord(rawMats)) continue;
    const inner: Record<string, number> = {};
    for (const [itemKey, amount] of Object.entries(rawMats)) {
      if (isFiniteNonNegativeNumber(amount)) {
        inner[itemKey] = amount;
      }
    }
    result[plotId] = inner;
  }
  return result;
}

function sanitizeStationStates(
  value: unknown
): Record<string, { input: number; output: number; secondaryInput?: number }> | undefined {
  if (!isPlainRecord(value)) return undefined;
  const result: Record<string, { input: number; output: number; secondaryInput?: number }> = {};
  for (const [stationId, state] of Object.entries(value)) {
    if (
      isPlainRecord(state) &&
      isFiniteNonNegativeNumber(state.input) &&
      isFiniteNonNegativeNumber(state.output)
    ) {
      const entry: { input: number; output: number; secondaryInput?: number } = {
        input: Math.floor(state.input),
        output: Math.floor(state.output),
      };
      if (isFiniteNonNegativeNumber(state.secondaryInput)) {
        entry.secondaryInput = Math.floor(state.secondaryInput);
      }
      result[stationId] = entry;
    }
  }
  return result;
}

function sanitizeItemIdArray(value: unknown): ItemId[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result: ItemId[] = [];
  for (const rawItem of value) {
    if (typeof rawItem === 'string' && VALID_ITEM_ID_SET.has(rawItem)) {
      result.push(rawItem as ItemId);
    }
  }
  return result;
}

/** フロンティア進行データの整合性を検証してサニタイズする（旧セーブ互換・9エリア対応） */
function sanitizeFrontierSaveState(value: unknown): FrontierSaveState | undefined {
  if (!isPlainRecord(value)) return undefined;
  const result: FrontierSaveState = {};

  if (isPlainRecord(value.clearedZonesByEra)) {
    const cleared: Partial<Record<EraId, number>> = {};
    for (const [eraKey, rawCount] of Object.entries(value.clearedZonesByEra)) {
      if (VALID_ERA_ID_SET.has(eraKey) && isFiniteNonNegativeNumber(rawCount)) {
        cleared[eraKey as EraId] = Math.min(MAX_FRONTIER_AREAS, Math.floor(rawCount));
      }
    }
    result.clearedZonesByEra = cleared;
  }

  if (Array.isArray(value.talkedVillagerZoneIds)) {
    const uniqueTalked = new Set<string>();
    for (const rawId of value.talkedVillagerZoneIds) {
      if (typeof rawId === 'string' && rawId.length > 0) {
        uniqueTalked.add(rawId);
      }
    }
    result.talkedVillagerZoneIds = Array.from(uniqueTalked);
  }

  if (isPlainRecord(value.gateRemainingCurrency)) {
    const remainingCurrency: Record<string, number> = {};
    for (const [zoneId, rawVal] of Object.entries(value.gateRemainingCurrency)) {
      if (isFiniteNonNegativeNumber(rawVal)) {
        remainingCurrency[zoneId] = rawVal;
      }
    }
    result.gateRemainingCurrency = remainingCurrency;
  }

  const gateRemainingMaterials = sanitizeNestedNumberRecord(value.gateRemainingMaterials);
  if (gateRemainingMaterials !== undefined) {
    result.gateRemainingMaterials = gateRemainingMaterials;
  }

  if (Array.isArray(value.openedChestIds)) {
    const uniqueChestIds = new Set<string>();
    for (const rawId of value.openedChestIds) {
      if (typeof rawId === 'string' && rawId.length > 0) {
        uniqueChestIds.add(rawId);
      }
    }
    result.openedChestIds = Array.from(uniqueChestIds);
  }

  if (Array.isArray(value.unlockedEraIndices)) {
    const uniqueEras = new Set<number>([0]);
    for (const rawEraIdx of value.unlockedEraIndices) {
      if (typeof rawEraIdx === 'number' && Number.isFinite(rawEraIdx)) {
        const clamped = Math.max(0, Math.min(MAX_ERA_INDEX, Math.floor(rawEraIdx)));
        uniqueEras.add(clamped);
      }
    }
    result.unlockedEraIndices = Array.from(uniqueEras).sort((a, b) => a - b);
  } else {
    // 旧セーブ互換：エリア9クリア済みの時代があれば次時代も解放済みとして復元
    const derived = new Set<number>([0]);
    if (result.clearedZonesByEra) {
      for (let i = 0; i < VALID_ERA_IDS.length; i++) {
        const eraId = VALID_ERA_IDS[i];
        if (!eraId) continue;
        const clearedCount = result.clearedZonesByEra[eraId] ?? 0;
        if (clearedCount >= MAX_FRONTIER_AREAS && i + 1 <= MAX_ERA_INDEX) {
          derived.add(i + 1);
        }
      }
    }
    result.unlockedEraIndices = Array.from(derived).sort((a, b) => a - b);
  }

  return result;
}

/**
 * localStorage による自動セーブ＆オフライン放置収益計算システム
 */
export class SaveSystem {
  /** 独立した設定ストレージ（japan_history_settings_v1）からFPS・サウンド・振動設定を読み込む */
  public static loadSettings(): AppSettings {
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_APP_SETTINGS };
      const parsed: unknown = JSON.parse(raw);
      if (!isPlainRecord(parsed)) return { ...DEFAULT_APP_SETTINGS };
      return {
        targetFps: sanitizeTargetFps(parsed.targetFps, DEFAULT_APP_SETTINGS.targetFps),
        soundEnabled:
          typeof parsed.soundEnabled === 'boolean'
            ? parsed.soundEnabled
            : DEFAULT_APP_SETTINGS.soundEnabled,
        hapticsEnabled:
          typeof parsed.hapticsEnabled === 'boolean'
            ? parsed.hapticsEnabled
            : DEFAULT_APP_SETTINGS.hapticsEnabled,
      };
    } catch {
      return { ...DEFAULT_APP_SETTINGS };
    }
  }

  /** 独立した設定ストレージ（japan_history_settings_v1）へFPS・サウンド・振動設定を保存する */
  public static saveSettings(settings: AppSettings): void {
    try {
      const sanitized: AppSettings = {
        targetFps: sanitizeTargetFps(settings.targetFps, DEFAULT_APP_SETTINGS.targetFps),
        soundEnabled: Boolean(settings.soundEnabled),
        hapticsEnabled: Boolean(settings.hapticsEnabled),
      };
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // 容量上限やプライベートブラウズ制限時は無音でスキップ
    }
  }

  /** 有効なセーブデータが存在するかを判定する（タイトル画面「続きから始める」用） */
  public static hasSavedGame(): boolean {
    return SaveSystem.getSaveSummary() !== null;
  }

  /** タイトル画面向けに現在のセーブデータの要約情報を返す */
  public static getSaveSummary(): SaveSummary | null {
    const saved = new SaveSystem().load();
    if (!saved) return null;
    const eraIndex = Math.max(0, Math.min(MAX_ERA_INDEX, Math.floor(saved.currentEraIndex)));
    const eraId = VALID_ERA_IDS[eraIndex] ?? 'jomon';
    const clearedAreas = Math.max(
      0,
      Math.min(MAX_FRONTIER_AREAS, Math.floor(saved.frontier?.clearedZonesByEra?.[eraId] ?? 0))
    );
    return {
      eraIndex,
      clearedAreas,
      currency: Math.max(0, Math.floor(saved.currency)),
    };
  }

  /** インスタンス経由でも設定読み込み可能にするラッパー */
  public loadSettings(): AppSettings {
    return SaveSystem.loadSettings();
  }

  /** インスタンス経由でも設定保存可能にするラッパー */
  public saveSettings(settings: AppSettings): void {
    SaveSystem.saveSettings(settings);
  }

  /** インスタンス経由でもセーブ存在判定可能にするラッパー */
  public hasSavedGame(): boolean {
    return SaveSystem.hasSavedGame();
  }

  /** インスタンス経由でもセーブ要約取得可能にするラッパー */
  public getSaveSummary(): SaveSummary | null {
    return SaveSystem.getSaveSummary();
  }

  /** セーブデータを読み込み、型・整合性を検証して返す（破損・未保存時は null） */
  public load(): ExtendedSaveData | null {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return null;

      const parsed: unknown = JSON.parse(raw);
      if (!isPlainRecord(parsed)) return null;

      const currentEraIndex = parsed.currentEraIndex;
      const currency = parsed.currency;
      const lastSavedTimestamp = parsed.lastSavedTimestamp;
      const playerCarryCapacityLevel = parsed.playerCarryCapacityLevel;
      const playerMoveSpeedLevel = parsed.playerMoveSpeedLevel;
      const wallTriggeredInCurrentEra = parsed.wallTriggeredInCurrentEra;
      const aiAutoUpgradeEnabled = parsed.aiAutoUpgradeEnabled;

      if (
        !isFiniteNonNegativeNumber(currentEraIndex) ||
        !isFiniteNonNegativeNumber(currency) ||
        !isFiniteNonNegativeNumber(lastSavedTimestamp) ||
        typeof playerCarryCapacityLevel !== 'number' ||
        !Number.isFinite(playerCarryCapacityLevel) ||
        playerCarryCapacityLevel < 1 ||
        typeof playerMoveSpeedLevel !== 'number' ||
        !Number.isFinite(playerMoveSpeedLevel) ||
        playerMoveSpeedLevel < 1 ||
        typeof wallTriggeredInCurrentEra !== 'boolean' ||
        typeof aiAutoUpgradeEnabled !== 'boolean'
      ) {
        return null;
      }

      const unlockedPlotIds = sanitizeStringArray(parsed.unlockedPlotIds);
      const unlockedTriviaIds = sanitizeStringArray(parsed.unlockedTriviaIds);
      const plotRemainingCosts = sanitizeNumberRecord(parsed.plotRemainingCosts);
      const plotLevels = sanitizeNumberRecord(parsed.plotLevels);

      if (!unlockedPlotIds || !unlockedTriviaIds || !plotRemainingCosts || !plotLevels) {
        return null;
      }

      const eraIdx = Math.max(0, Math.min(MAX_ERA_INDEX, Math.floor(currentEraIndex)));
      const rawHighest = parsed.highestEraIndex;
      const highestEraIndex =
        typeof rawHighest === 'number' && Number.isFinite(rawHighest) && rawHighest >= eraIdx
          ? Math.min(MAX_ERA_INDEX, Math.floor(rawHighest))
          : eraIdx;

      const standaloneSettings = SaveSystem.loadSettings();
      const targetFps = sanitizeTargetFps(parsed.targetFps, standaloneSettings.targetFps);
      const soundEnabled =
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : standaloneSettings.soundEnabled;
      const hapticsEnabled =
        typeof parsed.hapticsEnabled === 'boolean'
          ? parsed.hapticsEnabled
          : standaloneSettings.hapticsEnabled;

      // 旧セーブデータとの後方互換のため、未定義や不正値は Lv1 にフォールバック
      const rawGatherPower = parsed.playerGatherPowerLevel;
      const playerGatherPowerLevel =
        typeof rawGatherPower === 'number' && Number.isFinite(rawGatherPower) && rawGatherPower >= 1
          ? Math.floor(rawGatherPower)
          : 1;

      const rawStaffAbility = parsed.staffAbilityLevel;
      const staffAbilityLevel =
        typeof rawStaffAbility === 'number' && Number.isFinite(rawStaffAbility) && rawStaffAbility >= 1
          ? Math.floor(rawStaffAbility)
          : 1;

      const plotRemainingMaterials = sanitizeNestedNumberRecord(parsed.plotRemainingMaterials);
      const stationStates = sanitizeStationStates(parsed.stationStates);
      const playerCarriedItems = sanitizeItemIdArray(parsed.playerCarriedItems);
      const frontier = sanitizeFrontierSaveState(parsed.frontier);

      const microMissionIndex = isFiniteNonNegativeNumber(parsed.microMissionIndex)
        ? Math.floor(parsed.microMissionIndex)
        : undefined;
      const microMissionStreak = isFiniteNonNegativeNumber(parsed.microMissionStreak)
        ? Math.floor(parsed.microMissionStreak)
        : undefined;
      const selectedPolicyIds = sanitizeStringArray(parsed.selectedPolicyIds) ?? undefined;
      const pendingPolicyPicks = isFiniteNonNegativeNumber(parsed.pendingPolicyPicks)
        ? Math.floor(parsed.pendingPolicyPicks)
        : undefined;
      const rareDefeatedCount = isFiniteNonNegativeNumber(parsed.rareDefeatedCount)
        ? Math.floor(parsed.rareDefeatedCount)
        : undefined;

      return {
        currentEraIndex: eraIdx,
        currency,
        unlockedPlotIds,
        plotRemainingCosts,
        plotLevels,
        playerCarryCapacityLevel: Math.floor(playerCarryCapacityLevel),
        playerMoveSpeedLevel: Math.floor(playerMoveSpeedLevel),
        playerGatherPowerLevel,
        staffAbilityLevel,
        wallTriggeredInCurrentEra,
        unlockedTriviaIds,
        aiAutoUpgradeEnabled,
        lastSavedTimestamp,
        highestEraIndex,
        targetFps,
        soundEnabled,
        hapticsEnabled,
        ...(microMissionIndex !== undefined ? { microMissionIndex } : {}),
        ...(microMissionStreak !== undefined ? { microMissionStreak } : {}),
        ...(selectedPolicyIds !== undefined ? { selectedPolicyIds } : {}),
        ...(pendingPolicyPicks !== undefined ? { pendingPolicyPicks } : {}),
        ...(rareDefeatedCount !== undefined ? { rareDefeatedCount } : {}),
        ...(plotRemainingMaterials !== undefined ? { plotRemainingMaterials } : {}),
        ...(stationStates !== undefined ? { stationStates } : {}),
        ...(playerCarriedItems !== undefined ? { playerCarriedItems } : {}),
        ...(frontier !== undefined ? { frontier } : {}),
      };
    } catch {
      return null;
    }
  }

  /** セーブデータを localStorage へ保存 */
  public save(data: ExtendedSaveData): void {
    try {
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
    } catch {
      // 容量上限やプライベートブラウズ制限時は無音でスキップ
    }
  }

  /** セーブデータを削除 */
  public clear(): void {
    try {
      localStorage.removeItem(SAVE_STORAGE_KEY);
    } catch {
      // ストレージ制限時は無視
    }
  }

  /**
   * 前回保存時刻からの経過時間に応じたオフライン放置収益を計算する。
   * - 30秒未満は null
   * - 上限 28,800秒（8時間）でクランプ
   */
  public computeOfflineReward(
    saved: ExtendedSaveData,
    nowMs: number,
    autoIncomePerSec: number,
    eraCostScale: number
  ): { elapsedSec: number; rewardAmount: number } | null {
    if (!Number.isFinite(nowMs) || !Number.isFinite(saved.lastSavedTimestamp)) {
      return null;
    }
    const rawElapsedSec = Math.floor((nowMs - saved.lastSavedTimestamp) / 1000);
    if (!Number.isFinite(rawElapsedSec) || rawElapsedSec < OFFLINE_MIN_SECONDS) {
      return null;
    }

    const clampedSec = Math.min(OFFLINE_MAX_SECONDS, rawElapsedSec);
    const safeIncome = Number.isFinite(autoIncomePerSec) && autoIncomePerSec > 0 ? autoIncomePerSec : 0;
    const safeScale = Number.isFinite(eraCostScale) && eraCostScale > 0 ? eraCostScale : 1;
    const rewardAmount = Math.max(
      5,
      Math.floor(clampedSec * Math.max(0.8 * safeScale, safeIncome * 0.65))
    );

    return {
      elapsedSec: clampedSec,
      rewardAmount,
    };
  }
}
