/// <reference types="vite/client" />

declare module 'virtual:asset-manifest' {
  /** public/assets/{era}/{id}.png として配置済みのアセットキー一覧（例: "meiji/player"） */
  export const AVAILABLE_ASSETS: ReadonlySet<string>;
}
