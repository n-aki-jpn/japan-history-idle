// SPEC.md セクション6 準拠のデータ構造定義（厳格型定義）＋ Phase 2 自動化拡張

export type EraId = 'jomon' | 'edo' | 'meiji' | 'reiwa';

export type PlotFacilityType =
  | 'generator'
  | 'worker_hut'
  | 'automation_machine'
  | 'transport'
  | 'manager'
  | 'landmark';

/** 自動で働くNPCの種別（時代ごとに「他人を雇う」から「完全自律」へ進化） */
export type WorkerRole = 'villager' | 'hikyaku' | 'engineer' | 'drone';

/** 自動生産施設の見た目種別 */
export type MachineVisualKind =
  | 'irrigation_canal'
  | 'waterwheel_karakuri'
  | 'silk_mill'
  | 'conveyor_robot'
  | 'vending_street';

/** 輸送機関の種別 */
export type TransportKind = 'canoe' | 'kitamaebune' | 'steam_locomotive' | 'shinkansen';

/** 偉人マネージャーのバフ種別 */
export type ManagerBuffKind =
  | 'harvest_and_growth'
  | 'delivery_value'
  | 'automation_speed'
  | 'all_income'
  | 'vehicle_and_machine_speed';

/** 時代ごとに入れ替わる通貨の立体形状 */
export type CurrencyShapeKind = 'rice_bale' | 'koban' | 'yen_bundle' | 'cyber_cube';

/** 偉人3Dちびキャラの外見スタイル */
export type FigureStyle = 'miko' | 'samurai' | 'inventor' | 'tophat' | 'loom' | 'tech' | 'mobility';

// 偉人マネージャー定義
export interface ManagerConfig {
  personName: string;
  roleLabel: string;
  buffKind: ManagerBuffKind;
  multiplier: number;
  robeColor: number;
  accentColor: number;
  figureStyle: FigureStyle;
}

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
  // --- Phase 2 拡張 ---
  upgradeBaseCost?: number;      // 施設レベルアップの基本コスト
  workerRole?: WorkerRole;       // worker_hut が雇うNPC種別
  initialWorkers?: number;       // 解放時に働き始める人数（ドローンなら機数）
  machineKind?: MachineVisualKind;
  transportKind?: TransportKind;
  manager?: ManagerConfig;
  enablesAiAutoMode?: boolean;   // AIコア：全自動経営モードを解放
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

// 初期3×3浮島を構成するベースタイル種別（時代ごとに100%別の3Dアセットで描画される）
export type StarterTileKind =
  | 'plaza'          // (0, 0) 中央広場・道
  | 'starter_paddy'  // (-1, 0), (-1, -1) 初期の収穫場（水田／商店／工房／ラボ）
  | 'granary'        // (1, 0) 納品ハブ（高床倉庫／白壁の蔵／銀行／スマートハブ）
  | 'currency_pad'   // (1, 1) 通貨タワー置き場
  | 'sakura'         // (0, -1) シンボル（桜／松／時計塔／ホログラム樹）
  | 'waterfall'      // (0, 1) 水景（滝／堀／運河／LED滝）
  | 'campfire'       // (-1, 1) 炉／火の見櫓／ガス灯／ソーラー塔
  | 'grove';         // (1, -1) 木の実／竹林／植え込み／ポッド

export interface StarterTileDef {
  gridX: number;
  gridY: number;
  kind: StarterTileKind;
  label?: string;
}

// 時代マスタ定義
export interface EraConfig {
  id: EraId;
  index: number;
  name: string;
  shortName: string;             // HUD用の短い時代名
  currencyName: string;
  currencyUnit: string;
  currencyIcon: string;
  resourceName: string;
  resourceIcon: string;
  themeColor: string;
  cameraBaseZoom: number;        // 時代が進むほど引きになる（例: 1.0 -> 0.85 -> 0.72 -> 0.62）
  gridRadius: number;            // 領地の最大広がりサイズ
  assetSetId: string;            // 時代切替時に100%スワップする建物・地面・衣装セットID
  plots: PlotConfig[];           // 拡張可能な領地タイル＆施設リスト
  wallEvent: WallEventConfig;    // 進捗70%で発生する歴史の壁＆転換ドラマ定義
  // --- Phase 2 拡張（ビジュアル・バランス） ---
  skyColor: number;
  oceanColor: number;
  groundColor: number;
  paddySurfaceColor: number;
  roadColor: number;
  cliffSoilColor: number;
  currencyShape: CurrencyShapeKind;
  currencyColor: number;
  cargoColor: number;            // 背中の荷物・NPC荷物の色
  ambientFxColor: number;        // 環境パーティクル（花びら・火の粉・データ粒）の色
  deliveryHubLabel: string;
  starterTiles: StarterTileDef[];
  starterBales: number;          // 開始時に通貨タワーに積まれている通貨数
  starterCropValue: number;      // 初期収穫場の1束あたり価値
  costScale: number;             // プレイヤー強化コストの時代倍率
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
