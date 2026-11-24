import type { CapacitorConfig } from '@capacitor/cli';

// Capacitor構成（iOS / Android 両対応・縦画面モバイルゲーム想定）
const config: CapacitorConfig = {
  appId: 'jp.history.automation',
  appName: '日本史オートメーション',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
  },
};

export default config;

