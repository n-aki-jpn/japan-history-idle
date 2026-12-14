import type { EraId } from '../types/game';

/** 歴史のひらめきカード レアリティ */
export type PolicyRarity = 'rare' | 'epic' | 'legendary';

/** 歴史のひらめきカードがゲーム全体へ与える恒久ボーナス定義 */
export interface PolicyEffect {
  incomeMultBonus?: number;
  processSpeedBonus?: number;
  playerSpeedBonus?: number;
  gatherPowerBonus?: number;
  extraPlayerCarry?: number;
  staffSpeedBonus?: number;
  extraStaffCarry?: number;
  dashCooldownReduction?: number;
  dashRadiusBonus?: number;
  critChanceBonus?: number;
  superCritMultBonus?: number;
  rushDurationBonusSec?: number;
  comboTimerBonusSec?: number;
  rushChargeBonus?: number;
  rushIncomeBonus?: number;
}

/** 歴史のひらめき（ローグライト政策カード）1枚のマスタ定義 */
export interface PolicyCardDef {
  id: string;
  eraId: EraId;
  rarity: PolicyRarity;
  icon: string;
  title: string;
  effectSummary: string;
  historyNote: string;
  effect: PolicyEffect;
}

/** 選択済みカードすべてを合算したゲームプレイ補正値 */
export interface AggregatedPolicyBuffs {
  incomeMult: number;
  processSpeedMult: number;
  playerSpeedMult: number;
  gatherPowerMult: number;
  extraPlayerCarry: number;
  staffSpeedMult: number;
  extraStaffCarry: number;
  dashCooldownMult: number;
  dashRadiusMult: number;
  critChanceBonus: number;
  superCritMult: number;
  rushDurationBonusSec: number;
  comboTimerBonusSec: number;
  rushChargeMult: number;
  rushIncomeBonus: number;
}

/** 全4時代 × 各4枚 = 16種類の歴史のひらめきカード */
export const ALL_POLICY_CARDS: readonly PolicyCardDef[] = [
  // --- 時代1：縄文・弥生 ---
  {
    id: 'jomon_pottery',
    eraId: 'jomon',
    rarity: 'rare',
    icon: '🔥',
    title: '縄文土器クッキング',
    effectSummary: '加工速度 +45%',
    historyNote: '土器での煮炊き革命により、食料や資材の調理・加工効率が飛躍！',
    effect: { processSpeedBonus: 0.45 },
  },
  {
    id: 'jomon_obsidian',
    eraId: 'jomon',
    rarity: 'epic',
    icon: '🏹',
    title: '黒曜石の鋭いヤジリ',
    effectSummary: '会心率 +18% ＆ 採取パワー +35%',
    historyNote: '黒曜石の石器交易が広まり、一撃の狩猟・採掘力が鋭く向上！',
    effect: { critChanceBonus: 0.18, gatherPowerBonus: 0.35 },
  },
  {
    id: 'jomon_drum',
    eraId: 'jomon',
    rarity: 'epic',
    icon: '🥁',
    title: '豊穣の祭りの太鼓',
    effectSummary: '歴史ラッシュ +6秒 ＆ コンボ猶予 +2.5秒',
    historyNote: '集落の祭りが人々の士気を高め、熱狂のフィーバーが長く続く！',
    effect: { rushDurationBonusSec: 6, comboTimerBonusSec: 2.5 },
  },
  {
    id: 'jomon_basket',
    eraId: 'jomon',
    rarity: 'rare',
    icon: '🧺',
    title: '編みカゴ大増量',
    effectSummary: '自分＆スタッフ運搬上限 +4',
    historyNote: '丈夫な植物編みの背負子により、一度に運べる荷物量が大きく増加！',
    effect: { extraPlayerCarry: 4, extraStaffCarry: 4 },
  },

  // --- 時代2：戦国・江戸 ---
  {
    id: 'edo_rakuichi',
    eraId: 'edo',
    rarity: 'epic',
    icon: '🏮',
    title: '楽市楽座の商才',
    effectSummary: '全通貨収益 +35%',
    historyNote: '市場の関税や座の規制を撤廃し、城下町の商業と利益が一気に活性化！',
    effect: { incomeMultBonus: 0.35 },
  },
  {
    id: 'edo_hikyaku',
    eraId: 'edo',
    rarity: 'epic',
    icon: '⚡',
    title: '韋駄天飛脚ルート',
    effectSummary: '移動＆スタッフ速度 +25% ＆ ダッシュCT -30%',
    historyNote: '五街道と継飛脚ネットワークの整備により、島中の機動力と連携が加速！',
    effect: { playerSpeedBonus: 0.25, staffSpeedBonus: 0.25, dashCooldownReduction: 0.3 },
  },
  {
    id: 'edo_tatara',
    eraId: 'edo',
    rarity: 'rare',
    icon: '⚒️',
    title: 'たたら製鉄の極意',
    effectSummary: '加工速度 +50% ＆ 会心率 +12%',
    historyNote: '足踏みふいごによる高温炉が、名刀や瓦などの精錬・加工を高速化！',
    effect: { processSpeedBonus: 0.5, critChanceBonus: 0.12 },
  },
  {
    id: 'edo_kitchen',
    eraId: 'edo',
    rarity: 'legendary',
    icon: '🚢',
    title: '天下の台所・大口交易',
    effectSummary: '全通貨収益 +40% ＆ ラッシュ充電 +35%',
    historyNote: '北前船と問屋網が列島を結び、莫大な富と交易リズムを生み出す！',
    effect: { incomeMultBonus: 0.4, rushChargeBonus: 0.35 },
  },

  // --- 時代3：明治・大正 ---
  {
    id: 'meiji_steam',
    eraId: 'meiji',
    rarity: 'epic',
    icon: '🚂',
    title: '蒸気ターボ機関',
    effectSummary: '加工速度 +45% ＆ ダッシュCT -35%',
    historyNote: '高圧ボイラーと蒸気タービンが、工場の稼働と移動スピードを革新！',
    effect: { processSpeedBonus: 0.45, dashCooldownReduction: 0.35 },
  },
  {
    id: 'meiji_shibusawa',
    eraId: 'meiji',
    rarity: 'legendary',
    icon: '💴',
    title: '渋沢流・合本主義',
    effectSummary: '全通貨収益 +45%',
    historyNote: '株式会社と近代銀行の仕組みが広がり、産業資本の生み出す利益が倍増！',
    effect: { incomeMultBonus: 0.45 },
  },
  {
    id: 'meiji_toyoda',
    eraId: 'meiji',
    rarity: 'rare',
    icon: '⚙️',
    title: '豊田式・自動停止機構',
    effectSummary: 'スタッフ運搬上限 +5 ＆ スタッフ速度 +30%',
    historyNote: '異常を自動検知するニンベンの付いた自動化思想がスタッフの働きを一新！',
    effect: { extraStaffCarry: 5, staffSpeedBonus: 0.3 },
  },
  {
    id: 'meiji_kaika',
    eraId: 'meiji',
    rarity: 'epic',
    icon: '✨',
    title: '文明開化フィーバー',
    effectSummary: 'ラッシュ収益倍率 +0.5倍 ＆ 充電 +25%',
    historyNote: 'ガス灯が照らす夜の繁華街が、ラッシュ中の爆発的な景気を後押し！',
    effect: { rushIncomeBonus: 0.5, rushChargeBonus: 0.25 },
  },

  // --- 時代4：昭和・令和・未来 ---
  {
    id: 'reiwa_quantum',
    eraId: 'reiwa',
    rarity: 'epic',
    icon: '🤖',
    title: '量子最適化アルゴリズム',
    effectSummary: '加工速度 +55%',
    historyNote: '生産ラインのスケジューリングを量子計算で瞬時に最適化し、ロスをゼロへ！',
    effect: { processSpeedBonus: 0.55 },
  },
  {
    id: 'reiwa_maglev',
    eraId: 'reiwa',
    rarity: 'epic',
    icon: '🧲',
    title: '超電導リニアマグネット',
    effectSummary: 'ダッシュ＆吸引範囲 +65% ＆ 移動速度 +22%',
    historyNote: '強磁場リニア技術の応用で、衝撃波と通貨回収の磁場範囲が大幅拡大！',
    effect: { dashRadiusBonus: 0.65, playerSpeedBonus: 0.22 },
  },
  {
    id: 'reiwa_blockchain',
    eraId: 'reiwa',
    rarity: 'legendary',
    icon: '💎',
    title: 'ブロックチェーン配当',
    effectSummary: '全通貨収益 +45% ＆ 超大漁×3発生率 2倍',
    historyNote: '分散型スマート決済により、取引利益と大当たり確率が劇的にアップ！',
    effect: { incomeMultBonus: 0.45, superCritMultBonus: 1.0 },
  },
  {
    id: 'reiwa_edge',
    eraId: 'reiwa',
    rarity: 'legendary',
    icon: '⚡',
    title: 'ゼロ遅延エッジ処理',
    effectSummary: 'ダッシュCT -40% ＆ ラッシュ持続 +7秒',
    historyNote: '超高速光通信とエッジAIが、一瞬の隙もない連続ハイスピード行動を実現！',
    effect: { dashCooldownReduction: 0.4, rushDurationBonusSec: 7 },
  },
];

const POLICY_CARD_MAP = new Map<string, PolicyCardDef>(
  ALL_POLICY_CARDS.map((card) => [card.id, card])
);

/** IDから政策カード定義を取得 */
export function getPolicyCardById(id: string): PolicyCardDef | undefined {
  return POLICY_CARD_MAP.get(id);
}

/** 習得済みカード集合からゲーム内の全補正倍率を集計 */
export function computePolicyBuffs(selectedIds: ReadonlySet<string>): AggregatedPolicyBuffs {
  let incomeMultBonus = 0;
  let processSpeedBonus = 0;
  let playerSpeedBonus = 0;
  let gatherPowerBonus = 0;
  let extraPlayerCarry = 0;
  let staffSpeedBonus = 0;
  let extraStaffCarry = 0;
  let dashCooldownReduction = 0;
  let dashRadiusBonus = 0;
  let critChanceBonus = 0;
  let superCritMultBonus = 0;
  let rushDurationBonusSec = 0;
  let comboTimerBonusSec = 0;
  let rushChargeBonus = 0;
  let rushIncomeBonus = 0;

  selectedIds.forEach((id) => {
    const card = POLICY_CARD_MAP.get(id);
    if (!card) return;
    const fx = card.effect;
    if (fx.incomeMultBonus) incomeMultBonus += fx.incomeMultBonus;
    if (fx.processSpeedBonus) processSpeedBonus += fx.processSpeedBonus;
    if (fx.playerSpeedBonus) playerSpeedBonus += fx.playerSpeedBonus;
    if (fx.gatherPowerBonus) gatherPowerBonus += fx.gatherPowerBonus;
    if (fx.extraPlayerCarry) extraPlayerCarry += fx.extraPlayerCarry;
    if (fx.staffSpeedBonus) staffSpeedBonus += fx.staffSpeedBonus;
    if (fx.extraStaffCarry) extraStaffCarry += fx.extraStaffCarry;
    if (fx.dashCooldownReduction) dashCooldownReduction += fx.dashCooldownReduction;
    if (fx.dashRadiusBonus) dashRadiusBonus += fx.dashRadiusBonus;
    if (fx.critChanceBonus) critChanceBonus += fx.critChanceBonus;
    if (fx.superCritMultBonus) superCritMultBonus += fx.superCritMultBonus;
    if (fx.rushDurationBonusSec) rushDurationBonusSec += fx.rushDurationBonusSec;
    if (fx.comboTimerBonusSec) comboTimerBonusSec += fx.comboTimerBonusSec;
    if (fx.rushChargeBonus) rushChargeBonus += fx.rushChargeBonus;
    if (fx.rushIncomeBonus) rushIncomeBonus += fx.rushIncomeBonus;
  });

  return {
    incomeMult: 1 + incomeMultBonus,
    processSpeedMult: 1 + processSpeedBonus,
    playerSpeedMult: 1 + playerSpeedBonus,
    gatherPowerMult: 1 + gatherPowerBonus,
    extraPlayerCarry,
    staffSpeedMult: 1 + staffSpeedBonus,
    extraStaffCarry,
    dashCooldownMult: Math.max(0.35, 1 - dashCooldownReduction),
    dashRadiusMult: 1 + dashRadiusBonus,
    critChanceBonus,
    superCritMult: 1 + superCritMultBonus,
    rushDurationBonusSec,
    comboTimerBonusSec,
    rushChargeMult: 1 + rushChargeBonus,
    rushIncomeBonus,
  };
}

function shuffleInPlace<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    const swap = arr[j];
    if (tmp !== undefined && swap !== undefined) {
      arr[i] = swap;
      arr[j] = tmp;
    }
  }
}

/** 未習得のカードから現在時代を優先して最大3枚を抽選 */
export function rollPolicyChoices(
  eraId: EraId,
  selectedIds: ReadonlySet<string>,
  count = 3
): PolicyCardDef[] {
  const eraPool: PolicyCardDef[] = [];
  const otherPool: PolicyCardDef[] = [];

  for (let i = 0; i < ALL_POLICY_CARDS.length; i++) {
    const card = ALL_POLICY_CARDS[i];
    if (!card || selectedIds.has(card.id)) continue;
    if (card.eraId === eraId) {
      eraPool.push(card);
    } else {
      otherPool.push(card);
    }
  }

  shuffleInPlace(eraPool);
  shuffleInPlace(otherPool);

  const picked: PolicyCardDef[] = [];
  for (let i = 0; i < eraPool.length && picked.length < count; i++) {
    const card = eraPool[i];
    if (card) picked.push(card);
  }
  for (let i = 0; i < otherPool.length && picked.length < count; i++) {
    const card = otherPool[i];
    if (card) picked.push(card);
  }
  return picked;
}
