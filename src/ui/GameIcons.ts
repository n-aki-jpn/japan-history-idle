import type { EraId } from '../types/game';

/** 縄文のお米俵アイコン */
const SVG_CURRENCY_JOMON = `<svg viewBox="0 0 36 36" width="22" height="22" aria-hidden="true">
  <ellipse cx="18" cy="24" rx="11" ry="6.5" fill="#d99a2b" stroke="#5a2e08" stroke-width="2.2"/>
  <ellipse cx="18" cy="18" rx="11" ry="6.5" fill="#f7c852" stroke="#5a2e08" stroke-width="2.2"/>
  <ellipse cx="18" cy="12" rx="10" ry="5.5" fill="#ffe17d" stroke="#5a2e08" stroke-width="2.2"/>
  <path d="M12 10v16M24 10v16" stroke="#7a4210" stroke-width="2" stroke-linecap="round"/>
</svg>`;

/** 江戸の小判アイコン */
const SVG_CURRENCY_EDO = `<svg viewBox="0 0 36 36" width="22" height="22" aria-hidden="true">
  <rect x="9" y="5" width="18" height="26" rx="9" fill="#ffd94a" stroke="#5a3204" stroke-width="2.4"/>
  <rect x="12.5" y="9" width="11" height="18" rx="5.5" fill="none" stroke="#c87e0c" stroke-width="1.6"/>
  <path d="M14 14h8M14 22h8M18 11v14" stroke="#945504" stroke-width="1.8" stroke-linecap="round"/>
</svg>`;

/** 明治の札束アイコン */
const SVG_CURRENCY_MEIJI = `<svg viewBox="0 0 36 36" width="22" height="22" aria-hidden="true">
  <rect x="5" y="13" width="26" height="16" rx="3.5" fill="#59b86c" stroke="#184a26" stroke-width="2.2"/>
  <rect x="5" y="8" width="26" height="15" rx="3.5" fill="#82dc92" stroke="#184a26" stroke-width="2.2"/>
  <circle cx="18" cy="15.5" r="4" fill="#d9fbe0" stroke="#184a26" stroke-width="1.6"/>
  <rect x="15" y="8" width="6" height="21" fill="#f7e3a1" stroke="#5a3d10" stroke-width="1.6"/>
</svg>`;

/** 令和・未来のサイバーキューブ通貨アイコン */
const SVG_CURRENCY_REIWA = `<svg viewBox="0 0 36 36" width="22" height="22" aria-hidden="true">
  <polygon points="18,4 30,11 30,25 18,32 6,25 6,11" fill="#3be8ff" stroke="#0d3d66" stroke-width="2.2" stroke-linejoin="round"/>
  <polygon points="18,4 30,11 18,18 6,11" fill="#aef8ff"/>
  <polygon points="18,18 30,11 30,25 18,32" fill="#18b4e8"/>
  <path d="M18 18v14M6 11l12 7 12-7" fill="none" stroke="#0d3d66" stroke-width="1.8" stroke-linejoin="round"/>
</svg>`;

/** 背中リュック／運搬アイコン */
const SVG_CARRY_TRADITIONAL = `<svg viewBox="0 0 36 36" width="22" height="22" aria-hidden="true">
  <path d="M11 12c0-4 3-6 7-6s7 2 7 6" fill="none" stroke="#5a2e08" stroke-width="2.4" stroke-linecap="round"/>
  <rect x="7" y="11" width="22" height="19" rx="5.5" fill="#f0b254" stroke="#5a2e08" stroke-width="2.2"/>
  <path d="M7 17h22M13 11v19M23 11v19" stroke="#8a4c14" stroke-width="1.8"/>
  <rect x="14.5" y="14.5" width="7" height="5" rx="2" fill="#ffe68a" stroke="#5a2e08" stroke-width="1.6"/>
</svg>`;

const SVG_CARRY_REIWA = `<svg viewBox="0 0 36 36" width="22" height="22" aria-hidden="true">
  <rect x="7" y="9" width="22" height="21" rx="6" fill="#5ce8ff" stroke="#103b66" stroke-width="2.2"/>
  <rect x="11" y="13" width="14" height="6" rx="3" fill="#e6fcff" stroke="#103b66" stroke-width="1.5"/>
  <circle cx="18" cy="24" r="2.6" fill="#0e7490"/>
</svg>`;

export const ICON_UPGRADE_SVG = `<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
  <path d="M16 5l9 9h-5v5h-8v-5H7l9-9z" fill="#ffffff" stroke="#0c4d26" stroke-width="2.2" stroke-linejoin="round"/>
  <path d="M10 23h12M12 27h8" stroke="#fff7c2" stroke-width="2.8" stroke-linecap="round"/>
</svg>`;

export const ICON_QUEST_SVG = `<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
  <rect x="7" y="5" width="18" height="22" rx="3.5" fill="#fff7e2" stroke="#5a2c04" stroke-width="2.2"/>
  <path d="M11 11h10M11 16h10M11 21h6" stroke="#b86014" stroke-width="2.2" stroke-linecap="round"/>
  <circle cx="23" cy="23" r="4.5" fill="#ff5e4d" stroke="#5a2c04" stroke-width="1.8"/>
</svg>`;

export const ICON_SETTINGS_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
  <path fill="#ffffff" stroke="#0e3b6e" stroke-width="1.2" d="M19.4 13a7.9 7.9 0 0 0 .1-1 7.9 7.9 0 0 0-.1-1l2-1.6a.5.5 0 0 0 .1-.6l-1.9-3.3a.5.5 0 0 0-.6-.2l-2.4 1a7.4 7.4 0 0 0-1.7-1l-.4-2.5a.5.5 0 0 0-.5-.4h-3.8a.5.5 0 0 0-.5.4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1a.5.5 0 0 0-.6.2L2.5 8.8a.5.5 0 0 0 .1.6l2 1.6a7.9 7.9 0 0 0-.1 1 7.9 7.9 0 0 0 .1 1l-2 1.6a.5.5 0 0 0-.1.6l1.9 3.3a.5.5 0 0 0 .6.2l2.4-1c.5.4 1.1.7 1.7 1l.4 2.5a.5.5 0 0 0 .5.4h3.8a.5.5 0 0 0 .5-.4l.4-2.5c.6-.3 1.2-.6 1.7-1l2.4 1a.5.5 0 0 0 .6-.2l1.9-3.3a.5.5 0 0 0-.1-.6l-2-1.6ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z"/>
</svg>`;

export const ICON_PLUS_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
</svg>`;

export const ICON_MINUS_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <path d="M5 12h14" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
</svg>`;

export const ICON_OVERVIEW_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <polygon points="12,8 17,12 12,16 7,12" fill="currentColor"/>
</svg>`;

export const ICON_FOLLOW_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <circle cx="12" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="2.4"/>
  <circle cx="12" cy="12" r="2" fill="currentColor"/>
  <path d="M12 3v3M12 18v3M3 12h3M18 12h3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
</svg>`;

export const ICON_ROTATE_3D_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
  <polygon points="20,4 20.5,9.2 15.3,8.7" fill="currentColor"/>
  <path d="M9 12.5l3 1.7 3-1.7v-3l-3-1.7-3 1.7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
</svg>`;

export const ICON_CLOSE_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
  <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
</svg>`;

export const ICON_DASH_SVG = `<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
  <path d="M18 3L7 17h8l-2 12 12-15h-8l1-11z" fill="#ffffff" stroke="#0c4478" stroke-width="2" stroke-linejoin="round"/>
  <path d="M3 10h6M2 22h7" stroke="#c8f7ff" stroke-width="2.4" stroke-linecap="round"/>
</svg>`;

export function getEraCurrencySvg(eraId: EraId): string {
  switch (eraId) {
    case 'edo':
      return SVG_CURRENCY_EDO;
    case 'meiji':
      return SVG_CURRENCY_MEIJI;
    case 'reiwa':
      return SVG_CURRENCY_REIWA;
    case 'jomon':
    default:
      return SVG_CURRENCY_JOMON;
  }
}

export function getCarryBagSvg(eraId: EraId): string {
  return eraId === 'reiwa' ? SVG_CARRY_REIWA : SVG_CARRY_TRADITIONAL;
}
