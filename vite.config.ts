import { defineConfig } from 'vite';

// Vite設定：モバイル実機検証およびCapacitorビルド向けに相対パス出力を有効化
export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});

