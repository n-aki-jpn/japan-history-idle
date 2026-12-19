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
export type WorkerRole =
  | 'villager'
  | 'hunter'
  | 'lumberjack'
  | 'vendor'
  | 'edo_fisher'
  | 'edo_miner'
  | 'edo_mason'
  | 'hikyaku'
  | 'meiji_harvester'
  | 'meiji_miner'
  | 'engineer'
  | 'reiwa_harvester'
  | 'reiwa_fabricator'
  | 'drone';

/** プレイヤー・NPCが運搬／加工するアイテム種別（全4時代・29種対応） */
export type ItemId =
  | 'raw_meat'
  | 'cooked_meat'
  | 'log'
  | 'lumber'
  | 'clay_pot'
  | 'obsidian'
  | 'jade_magatama'
  | 'fish'
  | 'iron_ore'
  | 'charcoal'
  | 'katana'
  | 'raw_stone'
  | 'roof_tile'
  | 'tea_leaf'
  | 'ukiyoe_scroll'
  | 'cocoon'
  | 'coal'
  | 'raw_silk'
  | 'brick_steel'
  | 'steam_gear'
  | 'gas_lamp'
  | 'rare_metal'
  | 'energy_cell'
  | 'ai_chip'
  | 'smart_ev'
  | 'precision_unit'
  | 'solar_crystal'
  | 'quantum_core'
  | 'crop';

/** 建設パッド・関所ミッションの資材コスト1項目 */
export interface MaterialCostItem {
  itemId: ItemId;
  amount: number;
  /** 採取元エリア番号（1..9、バックトラック案内HUD用・任意） */
  sourceAreaIndex?: FrontierAreaIndex;
}

/** 通貨＋資材のハイブリッド建設コスト */
export interface BuildPadCost {
  currency: number;
  materials?: MaterialCostItem[];
}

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
  // --- 縄文サバイバル＆ハイブリッド建設拡張 ---
  cost?: BuildPadCost;           // 通貨＋資材コスト（未指定時は unlockCost のみ）
  jomonSubKind?: 'boar_ground' | 'cedar_forest'; // 縄文追加リソース区画の種別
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
  | 'plaza'               // (0, 0) 中央広場・道
  | 'starter_paddy'       // (-1, 0), (-1, -1) 初期の収穫場（水田／商店／工房／ラボ）
  | 'granary'             // (1, 0) 納品ハブ（高床倉庫／白壁の蔵／銀行／スマートハブ）
  | 'currency_pad'        // (1, 1) 通貨タワー置き場
  | 'sakura'              // (0, -1) シンボル（桜／松／時計塔／ホログラム樹）
  | 'waterfall'           // (0, 1) 水景（滝／堀／運河／LED滝）
  | 'campfire'            // (-1, 1) 炉／火の見櫓／ガス灯／ソーラー塔
  | 'grove'               // (1, -1) 木の実／竹林／植え込み／ポッド
  | 'hunting_ground'      // 縄文: 狩場（イノシシ生息地）
  | 'campfire_processor'  // 縄文: 焚き火（生肉→焼き肉加工）
  | 'trading_post'        // 縄文: 交換所（顧客行列・焼き肉販売）
  | 'logging_grove'       // 縄文: 伐採林（原木切り出し）
  | 'sawmill_processor'   // 縄文: 作業台（丸太→木材加工）
  | 'dirt_road'           // 縄文: 土の道（ゾーン間の連絡路）
  | 'upgrade_tent'        // 強化テント（プレイヤー＆スタッフ能力強化）
  // --- 江戸時代タイル ---
  | 'edo_pier'            // 江戸: 桟橋・漁場
  | 'edo_mine'            // 江戸: 鉄山・鉱脈
  | 'edo_quarry'          // 江戸: 石切場
  | 'edo_forge'           // 江戸: 鍛冶場（鉄鉱石＋木炭→日本刀）
  | 'edo_kiln'            // 江戸: 瓦窯・炭焼き窯
  | 'edo_sushi'           // 江戸: 寿司屋台・魚市場
  | 'edo_road'            // 江戸: 石畳の街道
  // --- 明治時代タイル ---
  | 'meiji_mulberry'      // 明治: 桑畑・養蚕場
  | 'meiji_coal'          // 明治: 炭鉱
  | 'meiji_iron'          // 明治: 鉄鉱床
  | 'meiji_mill'          // 明治: 富岡製糸場（繭→高品質生糸）
  | 'meiji_furnace'       // 明治: 高炉・レンガ工場（鉄鉱石＋石炭→赤レンガ・鋼鉄）
  | 'meiji_bank'          // 明治: 近代銀行・取引所
  | 'meiji_station'       // 明治: 蒸気機関車駅
  | 'meiji_road'          // 明治: レンガ舗装通り
  // --- 令和時代タイル ---
  | 'reiwa_metal'         // 令和: レアメタル採掘リグ
  | 'reiwa_energy'        // 令和: クリーンエネルギー発電所
  | 'reiwa_semicon'       // 令和: 半導体クリーンルーム（レアメタル＋エネルギー→AIチップ）
  | 'reiwa_robot'         // 令和: ロボット組立ライン（家電・EV）
  | 'reiwa_fab'           // 令和: 精密ファブ（精密ユニット）
  | 'reiwa_vending'       // 令和: スマート自販機ストリート
  | 'reiwa_station'       // 令和: リニア・スマート物流ステーション
  | 'reiwa_road';         // 令和: LEDスマート道路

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
  worldScale: number;            // 時代ごとのワールド広がり倍率
  mapHalfExtentTiles: number;    // 初期島の中心からの半幅タイル数（例: 9×9なら4）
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

// --- RPGフロンティア開拓システム定義（全4時代 × 3×3グリッド9エリア = 36エリア） ---

/** 時代ごとのエリア番号（1=中央拠点(0,0), 2..9=周囲8マスを渦巻き順に解放） */
export type FrontierAreaIndex = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** 3×3オーバーワールドのグリッド座標（列・行ともに -1, 0, +1） */
export type FrontierGridCoord = -1 | 0 | 1;

/** 各エリアの関所ゲート配置辺（エリア9は時代ワープ大祭壇 'altar'） */
export type FrontierGateEdge = 'east' | 'west' | 'north' | 'south' | 'altar';

/** エリア内加工ステーションの3D外観スタイル */
export type FrontierProcessorStyle =
  | 'campfire'
  | 'sawmill'
  | 'forge'
  | 'kiln'
  | 'mill'
  | 'furnace'
  | 'semicon'
  | 'robot';

/** エリア固有の3D加工ステーション定義（座標はゾーン中心からのワールド相対メートル） */
export interface FrontierProcessorDef {
  id: string;
  label: string;
  inputItemId: ItemId;
  outputItemId: ItemId;
  processSeconds: number;
  style: FrontierProcessorStyle;
  localX: number;
  localZ: number;
}

/** フロンティア関所ミッションの種別 */
export type FrontierMissionKind = 'deliver' | 'gather_and_deliver';

/** 各エリアに配置される歴史RPG村人NPC定義 */
export interface FrontierVillagerConfig {
  id: string;
  name: string;
  role: string;
  icon: string;
  robeColor: number;
  accentColor: number;
  localX: number;
  localZ: number;
  introLines: [string, string] | [string, string, string];
  reminderLine: string;
  solvedLines: [string, string];
}

/** フロンティア関所解放ミッション定義 */
export interface FrontierMissionConfig {
  kind: FrontierMissionKind;
  requireTalkToVillager: boolean;
  currencyCost: number;
  materials?: MaterialCostItem[];
  requiredGatheredCount?: number;
  requiredUnlockedPlots?: number;
  objectiveLabel: string;
}

/** フロンティア区画内の宝箱定義（座標はゾーン中心からのワールド相対メートル） */
export interface FrontierChestDef {
  id: string;
  localX: number;
  localZ: number;
  rewardCurrency: number;
  rewardMaterial?: MaterialCostItem;
  label: string;
}

/** フロンティア高価値採取ノードの見た目種別 */
export type FrontierNodeKind =
  | 'wild_hunt'
  | 'ancient_tree'
  | 'rich_ore'
  | 'crystal_vein'
  | 'relic_crate';

/** フロンティア区画内の高価値採取ノード定義（座標はゾーン中心からのワールド相対メートル） */
export interface FrontierNodeDef {
  id: string;
  localX: number;
  localZ: number;
  itemId: ItemId;
  rewardMultiplier: number;
  kind: FrontierNodeKind;
}

/** フロンティア祠・拠点バフの種別 */
export type FrontierBuffKind = 'speed' | 'gather' | 'income';

/** フロンティア区画内のバフ祠・キャンプ定義（座標はゾーン中心からのワールド相対メートル） */
export interface FrontierShrineDef {
  id: string;
  localX: number;
  localZ: number;
  buffKind: FrontierBuffKind;
  durationSec: number;
  label: string;
}

/** 時代×区画ごとの3D関所ゲート外観スタイル */
export type FrontierGateStyle =
  | 'jomon_torii'
  | 'jomon_megalith'
  | 'jomon_sanctuary'
  | 'edo_kido'
  | 'edo_sekisho'
  | 'edo_otemon'
  | 'meiji_brick_arch'
  | 'meiji_iron_gate'
  | 'meiji_dome_gate'
  | 'reiwa_holo_gate'
  | 'reiwa_laser_gate'
  | 'reiwa_stargate';

/** 3×3グリッド・RPGフロンティア区画の静的マスタ定義（1時代につき縦横3マス＝9エリア） */
export interface FrontierZoneConfig {
  id: string;
  eraId: EraId;
  zoneIndex: FrontierAreaIndex;
  /** 3×3グリッド列座標（-1=西, 0=中央, +1=東） */
  gridCol: FrontierGridCoord;
  /** 3×3グリッド行座標（-1=北, 0=中央, +1=南） */
  gridRow: FrontierGridCoord;
  /** 次エリアへの関所ゲート配置辺（エリア9は 'altar'） */
  gateEdge: FrontierGateEdge;
  name: string;
  subtitle: string;
  /** このエリアで「これだけができる」短い1行要約（例: 「お米のみ採取」「イノシシ狩り＆焼き肉」） */
  specialtySummary: string;
  /** 歴史イベント見出し（例: 「冬の飢えを救う肉料理」） */
  incidentTitle: string;
  /** 歴史イベントの短い1行要約 */
  incidentSummary: string;
  /** このエリア固有の単一採取リソース */
  signatureResource: ItemId;
  /** 採取場所の短い案内（例: 「エリア3で採取」） */
  signatureResourceAreaHint: string;
  /** このエリア専用の加工ステーション定義（加工エリアのみ設定） */
  processor?: FrontierProcessorDef;
  /** このエリアの村人NPC定義 */
  villager: FrontierVillagerConfig;
  /** 後方互換用ガイド名（villager.name と同値） */
  guideName: string;
  /** 後方互換用ガイド台詞（villager.introLines[0] と同値） */
  guideLine: string;
  /** 後方互換用クリア台詞（villager.solvedLines[0] と同値） */
  clearLine: string;
  gateStyle: FrontierGateStyle;
  mission: FrontierMissionConfig;
  rewardCurrency: number;
  groundColor: number;
  roadColor: number;
  accentColor: number;
  chests: FrontierChestDef[];
  nodes: FrontierNodeDef[];
  shrine: FrontierShrineDef;
}

/** 目標フレームレート設定 */
export type TargetFps = 30 | 60;

/** タイトル画面・設定画面で永続化するアプリ設定 */
export interface AppSettings {
  targetFps: TargetFps;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
}

/** タイトル画面の「続きから始める」向け要約情報 */
export interface SaveSummary {
  eraIndex: number;
  clearedAreas: number;
  currency: number;
}

/** フロンティア進行状態のセーブデータ構造 */
export interface FrontierSaveState {
  clearedZonesByEra?: Partial<Record<EraId, number>>;
  talkedVillagerZoneIds?: string[];
  gateRemainingCurrency?: Record<string, number>;
  gateRemainingMaterials?: Record<string, Record<string, number>>;
  openedChestIds?: string[];
  unlockedEraIndices?: number[];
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
  playerGatherPowerLevel?: number;
  staffAbilityLevel?: number;
  wallTriggeredInCurrentEra: boolean;
  unlockedTriviaIds: string[];
  aiAutoUpgradeEnabled: boolean;
  lastSavedTimestamp: number;
  // --- 縄文サバイバル＆ハイブリッド建設拡張 ---
  plotRemainingMaterials?: Record<string, Record<string, number>>;
  stationStates?: Record<string, { input: number; output: number; secondaryInput?: number }>;
  playerCarriedItems?: ItemId[];
  // --- RPGフロンティア進行データ ---
  frontier?: FrontierSaveState;
}
