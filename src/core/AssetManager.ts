import * as THREE from 'three';
import { AVAILABLE_ASSETS } from 'virtual:asset-manifest';
import type { EraId } from '../types/game';

/** 3Dフォールバックメッシュと2Dスプライトのハイブリッド接続オプション */
export interface HybridSpriteOptions {
  parent: THREE.Object3D;
  fallbackObj: THREE.Object3D;
  era: EraId;
  id: string;
  width: number;
  height: number;
  shadowRadius?: number;
  yOffset?: number;
  renderOrder?: number;
}

/** ハイブリッドスプライトの制御・解放ハンドル */
export interface HybridSpriteHandle {
  readonly group: THREE.Group;
  readonly sprite: THREE.Sprite;
  setFacingDirection: (screenDirX: number) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

interface CachedTextureEntry {
  url: string;
  texture: THREE.Texture;
  flippedTexture: THREE.Texture | null;
  status: 'loading' | 'loaded' | 'error';
  onLoadCallbacks: Array<() => void>;
  onErrorCallbacks: Array<() => void>;
}

interface TrackedHandleRecord {
  group: THREE.Group;
  parent: THREE.Object3D;
  material: THREE.SpriteMaterial;
  markDisposed: () => void;
}

/**
 * 3D地形 × 2D透過PNGイラストのハイブリッド描画を管理するアセットマネージャー。
 * - `virtual:asset-manifest` とランタイム登録済みのPNGのみを読み込み、未配置IDは即座に null を返して404ゼロを維持する。
 * - 同一 `"${era}/${id}"` のテクスチャ・反転テクスチャ・接地影ジオメトリをキャッシュ共有し、60fpsと省メモリを両立する。
 */
export class AssetManager {
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly runtimeAssets = new Map<string, string>();
  private readonly textureCache = new Map<string, CachedTextureEntry>();
  private readonly retiredTextures: THREE.Texture[] = [];
  private readonly shadowGeoCache = new Map<string, THREE.CircleGeometry>();
  private readonly activeHandles = new Set<TrackedHandleRecord>();

  private shadowMaterial: THREE.MeshBasicMaterial | null = null;
  private loadedCount = 0;
  private disposeEpoch = 0;

  /** 指定された時代・IDのPNGアセットが利用可能か判定（ネットワーク通信なし） */
  public hasAsset(era: EraId, id: string): boolean {
    const key = `${era}/${id}`;
    return AVAILABLE_ASSETS.has(key) || this.runtimeAssets.has(key);
  }

  /** テストや動的差し替え用にランタイムURLを登録する */
  public registerRuntimeAsset(era: EraId, id: string, url: string): void {
    const key = `${era}/${id}`;
    this.runtimeAssets.set(key, url);

    const existing = this.textureCache.get(key);
    if (existing && existing.url !== url) {
      // 既存スプライトの参照を壊さないよう退避し、dispose() 時にまとめて解放する
      this.retiredTextures.push(existing.texture);
      if (existing.flippedTexture) {
        this.retiredTextures.push(existing.flippedTexture);
      }
      if (existing.status === 'loaded') {
        this.loadedCount = Math.max(0, this.loadedCount - 1);
      }
      this.textureCache.delete(key);
    }
  }

  /**
   * PNGアセットが存在する場合のみ、底辺中央接地・ドロップシャドウ付きの
   * `THREE.Sprite` を `parent` へ自動接続してハンドルを返す。
   * 未配置時は即座に `null` を返し、`fallbackObj` をそのまま表示し続ける。
   */
  public attachHybridSprite(options: HybridSpriteOptions): HybridSpriteHandle | null {
    const { parent, fallbackObj, era, id, width, height, shadowRadius, yOffset, renderOrder } = options;
    if (!this.hasAsset(era, id)) {
      return null;
    }

    const key = `${era}/${id}`;
    const url = this.resolveAssetUrl(era, id, key);
    const entry = this.getOrLoadTextureEntry(key, url);

    const baseWidth = Math.abs(width);
    const baseHeight = Math.abs(height);

    const group = new THREE.Group();
    group.visible = false;

    const material = new THREE.SpriteMaterial({
      map: entry.texture,
      transparent: true,
      alphaTest: 0.5,
    });

    const sprite = new THREE.Sprite(material);
    sprite.center.set(0.5, 0.0);
    sprite.position.set(0, yOffset ?? 0.02, 0);
    sprite.scale.set(baseWidth, baseHeight, 1);
    if (renderOrder !== undefined) {
      sprite.renderOrder = renderOrder;
    }

    // 足元の薄い丸型接地影（ドロップシャドウ）
    const resolvedShadowRadius = shadowRadius ?? baseWidth * 0.34;
    const shadowMesh = new THREE.Mesh(
      this.getOrCreateShadowGeometry(resolvedShadowRadius),
      this.getOrCreateShadowMaterial()
    );
    shadowMesh.position.set(0, 0.025, 0);

    group.add(shadowMesh, sprite);
    parent.add(group);

    let desiredVisible = true;
    let isLoaded = false;
    let isDisposed = false;
    let facingLeft = false;

    const record: TrackedHandleRecord = {
      group,
      parent,
      material,
      markDisposed: () => {
        isDisposed = true;
      },
    };
    this.activeHandles.add(record);

    const applyLoadedState = (): void => {
      if (isDisposed) return;
      isLoaded = true;
      if (facingLeft) {
        material.map = this.getOrCreateFlippedTexture(entry);
        material.needsUpdate = true;
      }
      fallbackObj.visible = false;
      group.visible = desiredVisible;
    };

    const applyErrorState = (): void => {
      if (isDisposed) return;
      isLoaded = false;
      group.visible = false;
      fallbackObj.visible = desiredVisible;
    };

    if (entry.status === 'loaded') {
      applyLoadedState();
    } else if (entry.status === 'error') {
      applyErrorState();
    } else {
      entry.onLoadCallbacks.push(applyLoadedState);
      entry.onErrorCallbacks.push(applyErrorState);
    }

    const handle: HybridSpriteHandle = {
      group,
      sprite,
      setFacingDirection: (screenDirX: number): void => {
        if (isDisposed || Math.abs(screenDirX) <= 0.01) return;
        const wantLeft = screenDirX < 0;
        // scale.x の符号更新に加え、Three.js Sprite シェーダの UV 反転を併用して確実に左右反転する
        sprite.scale.x = wantLeft ? -baseWidth : baseWidth;
        if (wantLeft !== facingLeft) {
          facingLeft = wantLeft;
          if (isLoaded) {
            material.map = wantLeft ? this.getOrCreateFlippedTexture(entry) : entry.texture;
          }
        }
      },
      setVisible: (visible: boolean): void => {
        desiredVisible = visible;
        if (isDisposed) return;
        if (isLoaded) {
          group.visible = visible;
          fallbackObj.visible = false;
        } else {
          group.visible = false;
          fallbackObj.visible = visible;
        }
      },
      dispose: (): void => {
        if (isDisposed) return;
        isDisposed = true;
        this.activeHandles.delete(record);
        parent.remove(group);
        material.dispose();
      },
    };

    return handle;
  }

  /** 読み込み完了済みのPNGテクスチャ数を返す */
  public getLoadedCount(): number {
    return this.loadedCount;
  }

  /** 時代切替時などにキャッシュ済みテクスチャ・マテリアル・影ジオメトリを完全解放する */
  public dispose(): void {
    this.disposeEpoch += 1;

    for (const record of this.activeHandles) {
      record.markDisposed();
      record.parent.remove(record.group);
      record.material.dispose();
    }
    this.activeHandles.clear();

    for (const entry of this.textureCache.values()) {
      entry.onLoadCallbacks.length = 0;
      entry.onErrorCallbacks.length = 0;
      entry.texture.dispose();
      entry.flippedTexture?.dispose();
    }
    this.textureCache.clear();

    for (const tex of this.retiredTextures) {
      tex.dispose();
    }
    this.retiredTextures.length = 0;

    for (const geo of this.shadowGeoCache.values()) {
      geo.dispose();
    }
    this.shadowGeoCache.clear();

    if (this.shadowMaterial) {
      this.shadowMaterial.dispose();
      this.shadowMaterial = null;
    }

    this.runtimeAssets.clear();
    this.loadedCount = 0;
  }

  private resolveAssetUrl(era: EraId, id: string, key: string): string {
    const runtimeUrl = this.runtimeAssets.get(key);
    if (runtimeUrl !== undefined) {
      return runtimeUrl;
    }
    const base = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    return `${base}assets/${era}/${id}.png`;
  }

  private getOrLoadTextureEntry(key: string, url: string): CachedTextureEntry {
    const cached = this.textureCache.get(key);
    if (cached) {
      return cached;
    }

    const epoch = this.disposeEpoch;
    let entry!: CachedTextureEntry;

    const texture = this.textureLoader.load(
      url,
      (loadedTex) => {
        if (epoch !== this.disposeEpoch) {
          loadedTex.dispose();
          return;
        }
        loadedTex.colorSpace = THREE.SRGBColorSpace;
        loadedTex.needsUpdate = true;
        entry.status = 'loaded';
        this.loadedCount += 1;

        const callbacks = entry.onLoadCallbacks.splice(0, entry.onLoadCallbacks.length);
        entry.onErrorCallbacks.length = 0;
        for (let i = 0; i < callbacks.length; i++) {
          callbacks[i]?.();
        }
      },
      undefined,
      () => {
        if (epoch !== this.disposeEpoch) {
          return;
        }
        entry.status = 'error';
        const callbacks = entry.onErrorCallbacks.splice(0, entry.onErrorCallbacks.length);
        entry.onLoadCallbacks.length = 0;
        for (let i = 0; i < callbacks.length; i++) {
          callbacks[i]?.();
        }
      }
    );

    texture.colorSpace = THREE.SRGBColorSpace;
    entry = {
      url,
      texture,
      flippedTexture: null,
      status: 'loading',
      onLoadCallbacks: [],
      onErrorCallbacks: [],
    };
    this.textureCache.set(key, entry);
    return entry;
  }

  private getOrCreateFlippedTexture(entry: CachedTextureEntry): THREE.Texture {
    if (entry.flippedTexture) {
      return entry.flippedTexture;
    }
    const flipped = entry.texture.clone();
    flipped.colorSpace = THREE.SRGBColorSpace;
    flipped.wrapS = THREE.RepeatWrapping;
    flipped.repeat.set(-1, 1);
    flipped.offset.set(1, 0);
    flipped.needsUpdate = true;
    entry.flippedTexture = flipped;
    return flipped;
  }

  private getOrCreateShadowGeometry(radius: number): THREE.CircleGeometry {
    const clampedRadius = Math.max(0.05, radius);
    const cacheKey = clampedRadius.toFixed(3);
    const cached = this.shadowGeoCache.get(cacheKey);
    if (cached) {
      return cached;
    }
    const geo = new THREE.CircleGeometry(clampedRadius, 18);
    geo.rotateX(-Math.PI / 2);
    this.shadowGeoCache.set(cacheKey, geo);
    return geo;
  }

  private getOrCreateShadowMaterial(): THREE.MeshBasicMaterial {
    if (!this.shadowMaterial) {
      this.shadowMaterial = new THREE.MeshBasicMaterial({
        color: 0x0d261c,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
    }
    return this.shadowMaterial;
  }
}
