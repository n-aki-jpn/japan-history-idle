import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const VIRTUAL_MANIFEST_ID = 'virtual:asset-manifest';
const RESOLVED_VIRTUAL_MANIFEST_ID = `\0${VIRTUAL_MANIFEST_ID}`;

/**
 * public/assets/{era}/{id}.png を再帰スキャンして
 * `"${era}/${id}"` 形式のキー配列を返す（ディレクトリ未作成時は空配列）。
 */
function scanAvailableAssets(assetsRootDir: string): string[] {
  if (!fs.existsSync(assetsRootDir)) {
    return [];
  }

  const results: string[] = [];

  const walk = (currentDir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.png')) {
        const relative = path.relative(assetsRootDir, fullPath).replace(/\\/g, '/');
        const key = relative.replace(/\.png$/i, '');
        if (key.length > 0) {
          results.push(key);
        }
      }
    }
  };

  walk(assetsRootDir);
  results.sort();
  return results;
}

/**
 * 配置済みのPNGスプライト一覧を `virtual:asset-manifest` として公開する軽量Viteプラグイン。
 * 未配置アセットへの無駄な404ネットワークリクエストを構造的に防ぐ。
 */
function assetManifestPlugin(): Plugin {
  let publicDir = path.resolve(process.cwd(), 'public');
  let assetsDir = path.join(publicDir, 'assets');

  return {
    name: 'japan-history-asset-manifest',
    configResolved(config) {
      publicDir = config.publicDir || path.resolve(config.root, 'public');
      assetsDir = path.join(publicDir, 'assets');
    },
    resolveId(id) {
      if (id === VIRTUAL_MANIFEST_ID) {
        return RESOLVED_VIRTUAL_MANIFEST_ID;
      }
      return null;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_MANIFEST_ID) {
        const entries = scanAvailableAssets(assetsDir);
        return `export const AVAILABLE_ASSETS = new Set(${JSON.stringify(entries)});\n`;
      }
      return null;
    },
    configureServer(server) {
      // public/assets が後から作成された場合も検知できるよう publicDir を監視対象に追加
      if (fs.existsSync(publicDir)) {
        server.watcher.add(publicDir);
      }

      const normalizedAssetsPrefix = `${path.resolve(assetsDir).toLowerCase()}${path.sep}`;
      const handleAssetChange = (filePath: string): void => {
        const normalized = path.resolve(filePath).toLowerCase();
        if (!normalized.startsWith(normalizedAssetsPrefix) || !normalized.endsWith('.png')) {
          return;
        }
        const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_MANIFEST_ID);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }
        server.ws.send({ type: 'full-reload' });
      };

      server.watcher.on('add', handleAssetChange);
      server.watcher.on('unlink', handleAssetChange);
    },
  };
}

// Vite設定：モバイル実機検証およびCapacitorビルド向けに相対パス出力を有効化
export default defineConfig({
  base: './',
  plugins: [assetManifestPlugin()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});

