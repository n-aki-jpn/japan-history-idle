import type { ItemId } from '../types/game';

/** 運搬・加工・建設資材アイテムの静的定義 */
export interface ItemDefinition {
  id: ItemId;
  name: string;
  icon: string;
  primaryColor: number;
  secondaryColor: number;
  stackHeight: number;
}

/** 全アイテムID一覧（InstancedMesh プール生成順） */
export const ALL_ITEM_IDS: readonly ItemId[] = [
  'raw_meat',
  'cooked_meat',
  'log',
  'lumber',
  'fish',
  'iron_ore',
  'charcoal',
  'katana',
  'raw_stone',
  'roof_tile',
  'cocoon',
  'coal',
  'raw_silk',
  'brick_steel',
  'rare_metal',
  'energy_cell',
  'ai_chip',
  'smart_ev',
  'precision_unit',
  'crop',
] as const;

/** アイテムIDごとの定義テーブル（全4時代・20種） */
export const ITEM_DEFS: Record<ItemId, ItemDefinition> = {
  raw_meat: {
    id: 'raw_meat',
    name: '生肉',
    icon: '🥩',
    primaryColor: 0xd9383a,
    secondaryColor: 0xfff0e5,
    stackHeight: 0.15,
  },
  cooked_meat: {
    id: 'cooked_meat',
    name: '焼き肉',
    icon: '🍖',
    primaryColor: 0xb85a1e,
    secondaryColor: 0xf7efe0,
    stackHeight: 0.16,
  },
  log: {
    id: 'log',
    name: '丸太',
    icon: '🪵',
    primaryColor: 0x6e4726,
    secondaryColor: 0xd9b578,
    stackHeight: 0.16,
  },
  lumber: {
    id: 'lumber',
    name: '木材',
    icon: '🧱',
    primaryColor: 0xe6c387,
    secondaryColor: 0x6b4223,
    stackHeight: 0.13,
  },
  fish: {
    id: 'fish',
    name: '鮮魚',
    icon: '🐟',
    primaryColor: 0x3b8fd4,
    secondaryColor: 0xe6f4ff,
    stackHeight: 0.13,
  },
  iron_ore: {
    id: 'iron_ore',
    name: '鉄鉱石',
    icon: '⛏️',
    primaryColor: 0x5b6470,
    secondaryColor: 0xc26e3a,
    stackHeight: 0.15,
  },
  charcoal: {
    id: 'charcoal',
    name: '木炭',
    icon: '🔥',
    primaryColor: 0x2b292c,
    secondaryColor: 0xff6b2b,
    stackHeight: 0.14,
  },
  katana: {
    id: 'katana',
    name: '日本刀',
    icon: '⚔️',
    primaryColor: 0xdde6ee,
    secondaryColor: 0xc92c2c,
    stackHeight: 0.12,
  },
  raw_stone: {
    id: 'raw_stone',
    name: '原石',
    icon: '🪨',
    primaryColor: 0x8b949e,
    secondaryColor: 0xcbd3db,
    stackHeight: 0.16,
  },
  roof_tile: {
    id: 'roof_tile',
    name: '石材・瓦',
    icon: '🏯',
    primaryColor: 0x3d4854,
    secondaryColor: 0xa5b1bd,
    stackHeight: 0.14,
  },
  cocoon: {
    id: 'cocoon',
    name: '繭',
    icon: '🐛',
    primaryColor: 0xfaf6ec,
    secondaryColor: 0xc89d66,
    stackHeight: 0.13,
  },
  coal: {
    id: 'coal',
    name: '石炭',
    icon: '🪨',
    primaryColor: 0x1e2229,
    secondaryColor: 0x4f5a6b,
    stackHeight: 0.15,
  },
  raw_silk: {
    id: 'raw_silk',
    name: '高品質生糸',
    icon: '🧵',
    primaryColor: 0xf7ebd2,
    secondaryColor: 0xc93b3b,
    stackHeight: 0.14,
  },
  brick_steel: {
    id: 'brick_steel',
    name: '赤レンガ・鋼鉄',
    icon: '🧱',
    primaryColor: 0xb84635,
    secondaryColor: 0x7c8a99,
    stackHeight: 0.15,
  },
  rare_metal: {
    id: 'rare_metal',
    name: 'レアメタル',
    icon: '💎',
    primaryColor: 0x3ee8ff,
    secondaryColor: 0x9c5cff,
    stackHeight: 0.15,
  },
  energy_cell: {
    id: 'energy_cell',
    name: 'エネルギーセル',
    icon: '🔋',
    primaryColor: 0x2eff9b,
    secondaryColor: 0x22364a,
    stackHeight: 0.14,
  },
  ai_chip: {
    id: 'ai_chip',
    name: 'AIチップ',
    icon: '🖥️',
    primaryColor: 0x16a370,
    secondaryColor: 0xffcf48,
    stackHeight: 0.12,
  },
  smart_ev: {
    id: 'smart_ev',
    name: '家電・EV',
    icon: '🚗',
    primaryColor: 0xf2f7ff,
    secondaryColor: 0x2cd8ff,
    stackHeight: 0.16,
  },
  precision_unit: {
    id: 'precision_unit',
    name: '精密ユニット',
    icon: '⚙️',
    primaryColor: 0xc7d6e6,
    secondaryColor: 0x29d4ff,
    stackHeight: 0.14,
  },
  crop: {
    id: 'crop',
    name: '収穫物',
    icon: '📦',
    primaryColor: 0xf3c64f,
    secondaryColor: 0x7b4f2c,
    stackHeight: 0.14,
  },
};
