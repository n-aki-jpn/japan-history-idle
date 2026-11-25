// プレイヤー＆スタッフの基本能力強化定義（全時代共通・永続引継）

/** 強化テント／強化モーダルで扱うコア強化項目ID */
export type CoreUpgradeId =
  | 'player_speed'
  | 'player_carry'
  | 'player_gather_power'
  | 'staff_ability';

/** 全コア強化の最大レベル（全4時代通算） */
export const MAX_CORE_UPGRADE_LEVEL = 16;

/** スタッフの3D背中スタック表示上限 */
export const MAX_STAFF_VISUAL_CARRY = 16;

/** 時代ごとのコア強化レベル上限（縄文:6 / 江戸:10 / 明治:13 / 令和:16） */
export const ERA_CORE_UPGRADE_CAPS: readonly number[] = [6, 10, 13, 16];

/** 指定時代インデックスにおけるコア強化レベル上限を取得 */
export function getEraCoreUpgradeCap(eraIndex: number): number {
  const idx = clampIndex(eraIndex, 0, ERA_CORE_UPGRADE_CAPS.length - 1);
  return ERA_CORE_UPGRADE_CAPS[idx] ?? MAX_CORE_UPGRADE_LEVEL;
}

/** Lv1→2 .. Lv15→16 までのコストテーブル（各15要素・Lv1〜6は縄文序盤テンポを維持） */
const UPGRADE_COST_TABLES: Record<CoreUpgradeId, readonly number[]> = {
  player_speed: [
    4, 10, 22, 46, 92, 180, 340, 640, 1200,
    2200, 4000, 7200, 12800, 22500, 39000,
  ],
  player_carry: [
    5, 12, 26, 54, 108, 210, 400, 750, 1400,
    2600, 4700, 8400, 15000, 26500, 46000,
  ],
  player_gather_power: [
    6, 14, 30, 64, 130, 250, 480, 900, 1650,
    3000, 5400, 9600, 17200, 30500, 53000,
  ],
  staff_ability: [
    8, 18, 38, 80, 160, 310, 580, 1080, 1950,
    3500, 6300, 11200, 20000, 35500, 62000,
  ],
};

/** プレイヤー運搬上限テーブル（Lv1..Lv16、最大72） */
const PLAYER_CARRY_TABLE: readonly number[] = [
  5, 8, 12, 16, 20, 25, 30, 35, 40, 45, 50, 54, 58, 63, 68, 72,
];

/** 採集攻撃力テーブル（Lv1..Lv16、最大24.0） */
const GATHER_POWER_DAMAGE_TABLE: readonly number[] = [
  1.0, 1.5, 2.0, 3.0, 4.0, 5.0, 6.5, 8.0, 10.0, 12.0, 14.0, 16.0, 18.0, 20.0, 22.0, 24.0,
];

/** スタッフ運搬上限テーブル（Lv1..Lv16、最大30） */
const STAFF_CARRY_TABLE: readonly number[] = [
  3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30,
];

function clampIndex(idx: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(idx)));
}

/** 指定強化項目の次レベルへの基本コストを取得（時代倍率適用前） */
export function getUpgradeCost(id: CoreUpgradeId, currentLevel: number): number {
  const table = UPGRADE_COST_TABLES[id];
  const lastIdx = table.length - 1;
  const idx = clampIndex(currentLevel - 1, 0, lastIdx);
  return table[idx] ?? table[lastIdx] ?? 39000;
}

/** プレイヤー移動速度（m/s）を取得 */
export function getPlayerMoveSpeed(level: number): number {
  return 5.2 * (1 + (Math.max(1, level) - 1) * 0.15);
}

/** プレイヤー移動速度ボーナス（%）を取得 */
export function getPlayerSpeedBonusPct(level: number): number {
  return (Math.max(1, level) - 1) * 15;
}

/** プレイヤー最大運搬数を取得 */
export function getPlayerCarryCapacity(level: number): number {
  const idx = clampIndex(level - 1, 0, PLAYER_CARRY_TABLE.length - 1);
  return PLAYER_CARRY_TABLE[idx] ?? 5;
}

/** プレイヤーの採集（狩猟・伐採・採掘・レーザー等）1ヒットあたりダメージを取得 */
export function getGatherPowerDamage(level: number): number {
  const idx = clampIndex(level - 1, 0, GATHER_POWER_DAMAGE_TABLE.length - 1);
  return GATHER_POWER_DAMAGE_TABLE[idx] ?? 1.0;
}

/** プレイヤーの採集スイング速度倍率を取得 */
export function getGatherSwingSpeedMult(level: number): number {
  return 1 + (Math.max(1, level) - 1) * 0.15;
}

/** 全自動スタッフ（NPC）の移動速度倍率を取得 */
export function getStaffSpeedMult(level: number): number {
  return 1 + (Math.max(1, level) - 1) * 0.18;
}

/** 全自動スタッフ（NPC）の最大運搬数を取得 */
export function getStaffCarryCapacity(level: number): number {
  const idx = clampIndex(level - 1, 0, STAFF_CARRY_TABLE.length - 1);
  return STAFF_CARRY_TABLE[idx] ?? 3;
}

/** レベルアップ時の3D演出テキスト＆カラー仕様を取得 */
export function getLevelUpVfxSpec(
  id: CoreUpgradeId,
  newLevel: number
): { text: string; colorHex: number; textColor: string } {
  switch (id) {
    case 'player_speed':
      return { text: '⚡ SPEED UP!', colorHex: 0x38e8ff, textColor: '#7ff3ff' };
    case 'player_carry': {
      const d = getPlayerCarryCapacity(newLevel) - getPlayerCarryCapacity(Math.max(1, newLevel - 1));
      return { text: `🎒 MAX +${d}!`, colorHex: 0xffd15c, textColor: '#ffe07a' };
    }
    case 'player_gather_power':
      return { text: '🪓 POWER UP!', colorHex: 0xff7b47, textColor: '#ffab76' };
    case 'staff_ability':
      return { text: '👥 STAFF UP!', colorHex: 0x58d68d, textColor: '#8dffb8' };
  }
}
