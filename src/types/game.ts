// SPEC.md セクション6 準拠のデータ構造定義（厳格型定義）

export type EraId = 'jomon' | 'edo' | 'meiji' | 'reiwa';

export type PlotFacilityType =
  | 'generator'
  | 'worker_hut'
  | 'automation_machine'
  | 'transport'
  | 'manager'
  | 'landmark';

// 領地拡張・施設ノード定義
export interface PlotConfig {
  id: string;
  gridX: number;
  gridY: number;
  unlockCost: number;
  prerequisitePlotIds: string[]; // 隣接タイル解放順の制御
  type: PlotFacilityType;
  name: string;
  maxLevel: number;
  baseIncomePerSec: number;
  cropCount?: number;            // 収穫スポット数（generator用）
  cropValue?: number;            // 1束あたりの納品通貨価値
  regrowSeconds?: number;        // 再生時間（秒）
  triviaToast: string;           // 解放時に表示する1行豆知識
}

// 歴史の壁＆転換ドラマ定義（Phase 3で使用、スキーマ先行定義）
export interface WallEventConfig {
  triggerProgressRatio: number;  // 例: 0.7 (70%)
  warningTitle: string;          // 例: "関所渋滞が発生！"
  visualBottleneckId: string;    // フィールドに出現させる異変オブジェクトID
  causeText: string;             // ステップ1: なぜ限界が来たか
  decisionTitle: string;         // ステップ2: 5連打ボタンのタイトル
  requiredTaps: number;          // デフォルト5回
  resultSummaryText: string;     // ステップ3: 因果まとめ
}

// 時代マスタ定義
export interface EraConfig {
  id: EraId;
  index: number;
  name: string;
  currencyName: string;
  currencyUnit: string;
  currencyIcon: string;
  resourceName: string;
  resourceIcon: string;
  themeColor: string;
  cameraBaseZoom: number;        // 時代が進むほど引きになる（例: 1.0 -> 0.85 -> 0.72 -> 0.6）
  gridRadius: number;            // 領地の最大広がりサイズ
  assetSetId: string;            // 時代切替時に100%スワップする建物・地面・衣装セットID
  plots: PlotConfig[];           // 拡張可能な領地タイル＆施設リスト
  wallEvent: WallEventConfig;    // 進捗70%で発生する歴史の壁＆転換ドラマ定義
}

// 歴史2択クイズ定義（Phase 4用スキーマ）
export interface QuizItem {
  id: string;
  eraId: EraId;
  question: string;
  choices: [string, string];
  correctIndex: 0 | 1;
  explanation: string;
}

// セーブデータ構造
export interface SaveData {
  currentEraIndex: number;
  currency: number;
  unlockedPlotIds: string[];
  plotRemainingCosts: Record<string, number>;
  plotLevels: Record<string, number>;
  playerCarryCapacityLevel: number;
  playerMoveSpeedLevel: number;
  wallTriggeredInCurrentEra: boolean;
  unlockedTriviaIds: string[];
  aiAutoUpgradeEnabled: boolean;
  lastSavedTimestamp: number;
}

// 初期3×3浮島を構成するベースタイル種別
export type StarterTileKind =
  | 'plaza'          // (0, 0) 中央広場・土の道
  | 'starter_paddy'  // (-1, 0), (-1, -1) 初期水田
  | 'granary'        // (1, 0) 高床倉庫（納品拠点）
  | 'currency_pad'   // (1, 1) 米俵ストック場（立体通貨タワー）
  | 'sakura'         // (0, -1) 桜の聖木
  | 'waterfall'      // (0, 1) 小さな滝のある崖
  | 'campfire'       // (-1, 1) 縄文の焚き火広場
  | 'grove';         // (1, -1) 木の実の茂み・石畳

export interface StarterTileDef {
  gridX: number;
  gridY: number;
  kind: StarterTileKind;
  label?: string;
}

