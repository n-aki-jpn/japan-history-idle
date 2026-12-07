import * as THREE from 'three';
import { AVAILABLE_ASSETS } from 'virtual:asset-manifest';
import type { EraId } from '../types/game';

/** 2Dハイブリッドスプライトの種別（接地アンカー・影サイズ・地面馴染みパッチの既定値を決定） */
export type SpriteCategory =
  | 'character'
  | 'animal'
  | 'building'
  | 'station'
  | 'tree'
  | 'currency'
  | 'vehicle'
  | 'node';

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
  category?: SpriteCategory;
  anchorY?: number;
  groundPatchTone?: 'dirt' | 'grass' | 'none';
}

/** キャラクター・動物・乗り物向けプロシージャルモーション更新パラメータ */
export interface ActorMotionParams {
  dt: number;
  elapsedSec: number;
  speed: number;
  maxSpeed?: number;
  /** ToolAction実行中は 0..1、非アクティブ時は < 0 または undefined */
  lungePhase?: number;
  /** アイソメトリック画面上の横方向（+右 / -左） */
  lungeDirScreenX?: number;
}

/** ハイブリッドスプライトの制御・プロシージャルアニメ・解放ハンドル */
export interface HybridSpriteHandle {
  readonly group: THREE.Group;
  readonly sprite: THREE.Sprite;
  setFacingDirection: (screenDirX: number) => void;
  updateActorMotion: (params: ActorMotionParams) => void;
  updateTreeMotion: (dt: number, elapsedSec: number, phaseOffset: number, hitShakeRatio?: number) => void;
  updateStationPulse: (dt: number, elapsedSec: number, isWorking: boolean) => void;
  triggerImpact: (strength?: number, dirScreenX?: number) => void;
  setScaleMultiplier: (scale: number) => void;
  isSpriteActive: () => boolean;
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
  dynamicShadowMat: THREE.MeshBasicMaterial | null;
  stepImpact: (dt: number) => boolean;
  markDisposed: () => void;
}

const IMPACT_DURATION = 0.11;

/** アセットIDからスプライトカテゴリを自動推定する */
function inferSpriteCategory(id: string): SpriteCategory {
  if (
    id === 'player' ||
    id === 'vip' ||
    id.startsWith('worker_') ||
    id.startsWith('customer_')
  ) {
    return 'character';
  }
  if (id === 'boar') {
    return 'animal';
  }
  if (id.startsWith('station_')) {
    return 'station';
  }
  if (
    id === 'trading_post' ||
    id === 'edo_sushi' ||
    id === 'meiji_bank' ||
    id === 'reiwa_vending' ||
    id === 'upgrade_tent' ||
    id.startsWith('plot_')
  ) {
    return 'building';
  }
  if (id === 'tree' || id === 'giant_tree' || id === 'sakura') {
    return 'tree';
  }
  if (id === 'currency_stack') {
    return 'currency';
  }
  if (id.startsWith('vehicle_')) {
    return 'vehicle';
  }
  return 'node';
}

const ISO_CAM_SIN_ELEV = 18.5 / Math.hypot(18, 18.5, 18);

/** 全スプライト共通の底辺基準アンカーY（0.0 で下端切断をゼロにする） */
function defaultAnchorYForCategory(_category: SpriteCategory): number {
  return 0.0;
}

/** カテゴリ別のベースY座標（全地面・藁マット・Era2〜4床 y=0.050 および影 y=0.056 より上） */
function defaultBaseYForCategory(_category: SpriteCategory): number {
  return 0.06;
}

/** アイソメイラストの視覚的な底面中心が画像下端から何割上にあるか */
function defaultBaseCenterFracForCategory(category: SpriteCategory): number {
  switch (category) {
    case 'character':
      return 0.035;
    case 'animal':
      return 0.065;
    case 'tree':
      return 0.075;
    case 'building':
      return 0.145;
    case 'station':
      return 0.15;
    case 'currency':
      return 0.15;
    case 'vehicle':
    case 'node':
    default:
      return 0.10;
  }
}

/** カテゴリ別の地面馴染みパッチ既定トーン */
function defaultGroundPatchTone(category: SpriteCategory): 'dirt' | 'grass' | 'none' {
  switch (category) {
    case 'tree':
    case 'node':
      return 'grass';
    case 'building':
    case 'station':
      return 'dirt';
    case 'currency':
    case 'character':
    case 'animal':
    case 'vehicle':
    default:
      return 'none';
  }
}

/** 動的アクターカテゴリ（ジャンプ連動で影の濃さを個別変化させる対象） */
function isDynamicShadowCategory(category: SpriteCategory): boolean {
  return category === 'character' || category === 'animal' || category === 'vehicle';
}

/** 128×128 の柔らかい放射グラデーション CanvasTexture を生成 */
function createRadialCanvasTexture(stops: ReadonlyArray<readonly [number, string]>): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];
      if (stop) {
        grad.addColorStop(stop[0], stop[1]);
      }
    }
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 3D地形 × 2D透過PNGイラストのハイブリッド描画・接地表現・プロシージャルアニメーションを管理するアセットマネージャー。
 * - `virtual:asset-manifest` とランタイム登録済みのPNGのみを読み込み、未配置IDは即座に null を返して404ゼロを維持する。
 * - 同一 `"${era}/${id}"` のテクスチャ・反転テクスチャ・接地影・地面馴染みパッチを共有キャッシュし、60fpsとゼロGCを両立する。
 */
export class AssetManager {
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly runtimeAssets = new Map<string, string>();
  private readonly textureCache = new Map<string, CachedTextureEntry>();
  private readonly retiredTextures: THREE.Texture[] = [];
  private readonly activeHandles = new Set<TrackedHandleRecord>();
  private readonly selfDrivenImpacts = new Set<(dt: number) => boolean>();

  private sharedUnitPlaneGeo: THREE.PlaneGeometry | null = null;
  private sharedShadowTexture: THREE.CanvasTexture | null = null;
  private sharedDirtPatchTexture: THREE.CanvasTexture | null = null;
  private sharedGrassPatchTexture: THREE.CanvasTexture | null = null;
  private sharedStaticShadowMat: THREE.MeshBasicMaterial | null = null;
  private sharedDirtPatchMat: THREE.MeshBasicMaterial | null = null;
  private sharedGrassPatchMat: THREE.MeshBasicMaterial | null = null;

  private loadedCount = 0;
  private disposeEpoch = 0;
  private nextHandleSeed = 1;
  private impactRafId: number | null = null;
  private lastImpactRafMs = 0;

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
   * PNGアセットが存在する場合のみ、カテゴリ別接地アンカー・放射グラデ楕円影・地面馴染みパッチ・
   * プロシージャルアニメーション付きの `THREE.Sprite` を `parent` へ自動接続してハンドルを返す。
   * 未配置時は即座に `null` を返し、`fallbackObj` をそのまま表示し続ける。
   */
  public attachHybridSprite(options: HybridSpriteOptions): HybridSpriteHandle | null {
    const {
      parent,
      fallbackObj,
      era,
      id,
      width,
      height,
      shadowRadius,
      yOffset,
      renderOrder,
      category: explicitCategory,
      anchorY: explicitAnchorY,
      groundPatchTone: explicitGroundPatchTone,
    } = options;

    if (!this.hasAsset(era, id)) {
      return null;
    }

    const key = `${era}/${id}`;
    const url = this.resolveAssetUrl(era, id, key);
    const entry = this.getOrLoadTextureEntry(key, url);

    const category = explicitCategory ?? inferSpriteCategory(id);
    const resolvedAnchorY = explicitAnchorY ?? defaultAnchorYForCategory(category);
    const hasShadow = shadowRadius !== 0;
    const patchTone = hasShadow ? (explicitGroundPatchTone ?? defaultGroundPatchTone(category)) : 'none';
    const baseWidth = Math.max(0.05, Math.abs(width));
    const baseHeight = Math.max(0.05, Math.abs(height));
    const baseY = hasShadow
      ? (yOffset !== undefined ? Math.max(0.06, yOffset) : defaultBaseYForCategory(category))
      : (yOffset ?? 0.0);

    const baseCenterFrac = hasShadow ? defaultBaseCenterFracForCategory(category) : 0;
    const baseForwardDist = hasShadow ? (baseHeight * baseCenterFrac) / ISO_CAM_SIN_ELEV : 0;
    const baseForwardX = baseForwardDist * Math.SQRT1_2;
    const baseForwardZ = baseForwardDist * Math.SQRT1_2;

    const group = new THREE.Group();
    group.visible = false;

    const material = new THREE.SpriteMaterial({
      map: entry.texture,
      transparent: true,
      alphaTest: 0.5,
    });

    const sprite = new THREE.Sprite(material);
    sprite.center.set(0.5, resolvedAnchorY);
    sprite.position.set(baseForwardX, baseY, baseForwardZ);
    sprite.scale.set(baseWidth, baseHeight, 1);
    sprite.renderOrder = renderOrder ?? 3;

    // 楕円ドロップシャドウの半径をカテゴリとスプライト幅に合わせて算出
    let shadowRx = 0.08;
    let shadowRz = 0.06;
    if (category === 'character') {
      shadowRx = Math.max(0.18, shadowRadius ?? baseWidth * 0.36);
      shadowRz = shadowRx * 0.62;
    } else if (category === 'animal') {
      shadowRx = Math.max(0.22, shadowRadius ?? baseWidth * 0.44);
      shadowRz = shadowRx * 0.64;
    } else if (category === 'tree') {
      shadowRx = Math.max(0.35, baseWidth * 0.42);
      shadowRz = shadowRx * 0.66;
    } else if (category === 'currency') {
      shadowRx = Math.max(0.45, baseWidth * 0.50);
      shadowRz = shadowRx * 0.68;
    } else if (category === 'building' || category === 'station') {
      shadowRx = Math.max(shadowRadius ?? 0, baseWidth * 0.54);
      shadowRz = shadowRx * 0.72;
    } else {
      shadowRx = Math.max(shadowRadius ?? 0, baseWidth * 0.48);
      shadowRz = shadowRx * 0.70;
    }

    const planeGeo = this.getOrCreateUnitPlaneGeometry();

    // 地面馴染み用の柔らかいベースパッチ（全床面 y=0.050 より上の y=0.053 に配置）
    let patchMesh: THREE.Mesh | null = null;
    if (patchTone !== 'none') {
      const patchMat = this.getOrCreateGroundPatchMaterial(patchTone);
      patchMesh = new THREE.Mesh(planeGeo, patchMat);
      patchMesh.position.set(0, 0.053, 0);
      patchMesh.rotation.y = Math.PI * 0.25;
      patchMesh.scale.set(shadowRx * 1.26, 1, shadowRz * 1.26);
      patchMesh.renderOrder = 1;
      group.add(patchMesh);
    }

    // 放射グラデーション楕円ドロップシャドウ（y=0.056・スプライトの真下中心に配置）
    const dynamicShadowMat = isDynamicShadowCategory(category)
      ? new THREE.MeshBasicMaterial({
          map: this.getOrCreateShadowTexture(),
          transparent: true,
          opacity: 1.0,
          depthWrite: false,
        })
      : null;
    const shadowMat = dynamicShadowMat ?? this.getOrCreateStaticShadowMaterial();
    const shadowMesh = new THREE.Mesh(planeGeo, shadowMat);
    shadowMesh.position.set(0, 0.056, 0);
    shadowMesh.rotation.y = Math.PI * 0.25;
    shadowMesh.scale.set(shadowRx, 1, shadowRz);
    shadowMesh.renderOrder = 2;
    shadowMesh.visible = hasShadow;

    group.add(shadowMesh, sprite);
    parent.add(group);

    // ハンドル内部状態（プリミティブのみでゼロGC維持）
    const idleSeed = ((this.nextHandleSeed++ * 1.6180339887) % 1) * Math.PI * 2;
    let desiredVisible = true;
    let isLoaded = false;
    let isDisposed = false;
    let facingLeft = false;
    let hasBeenDrivenByUpdate = false;

    let scaleMultiplier = 1.0;
    let walkPhase = idleSeed;
    let currentHopY = 0;
    let currentOffsetX = 0;
    let currentOffsetZ = 0;
    let currentRot = 0;
    let currentShadowScale = 1.0;
    let currentShadowOpacity = 1.0;

    let impactTimer = 0;
    let impactStrength = 0;

    const applyVisualTransform = (): void => {
      if (isDisposed) return;

      // 叩かれた瞬間だけ0.1秒ほど横に小さく震えるリアクション（スケール伸縮は一切なし）
      let impactShakeX = 0;
      let impactShakeZ = 0;
      if (impactTimer > 0 && (category === 'tree' || category === 'node' || category === 'animal')) {
        const u = impactTimer / IMPACT_DURATION;
        const p = 1 - u;
        const shiver = Math.sin(p * Math.PI * 4.0) * u * impactStrength * 0.055;
        impactShakeX = shiver * Math.SQRT1_2;
        impactShakeZ = -shiver * Math.SQRT1_2;
      }

      const sx = Math.max(0.001, baseWidth * scaleMultiplier);
      const sy = Math.max(0.001, baseHeight * scaleMultiplier);
      sprite.scale.set(sx, sy, 1);
      sprite.position.set(
        baseForwardX * scaleMultiplier + currentOffsetX + impactShakeX,
        baseY + currentHopY * scaleMultiplier,
        baseForwardZ * scaleMultiplier + currentOffsetZ + impactShakeZ
      );
      material.rotation = currentRot;

      const shScale = Math.max(0.001, scaleMultiplier * currentShadowScale);
      shadowMesh.scale.set(shadowRx * shScale, 1, shadowRz * shScale);
      if (dynamicShadowMat !== null) {
        dynamicShadowMat.opacity = Math.max(0.35, Math.min(1.0, currentShadowOpacity));
      }
      if (patchMesh !== null) {
        const pScale = Math.max(0.001, scaleMultiplier);
        patchMesh.scale.set(shadowRx * 1.26 * pScale, 1, shadowRz * 1.26 * pScale);
      }
    };

    const stepImpact = (dt: number): boolean => {
      if (isDisposed || hasBeenDrivenByUpdate) return false;
      if (impactTimer > 0) {
        impactTimer = Math.max(0, impactTimer - dt);
      }
      applyVisualTransform();
      return impactTimer > 0;
    };

    const setFacingDirection = (screenDirX: number): void => {
      if (isDisposed || Math.abs(screenDirX) <= 0.01) return;
      const wantLeft = screenDirX < 0;
      if (wantLeft !== facingLeft) {
        facingLeft = wantLeft;
        // 弾ませずスパッとUV反転のみで切り替える
        if (isLoaded) {
          material.map = wantLeft ? this.getOrCreateFlippedTexture(entry) : entry.texture;
          material.needsUpdate = true;
        }
        applyVisualTransform();
      }
    };

    const record: TrackedHandleRecord = {
      group,
      parent,
      material,
      dynamicShadowMat,
      stepImpact,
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
      applyVisualTransform();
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
      setFacingDirection,

      updateActorMotion: (params: ActorMotionParams): void => {
        if (isDisposed) return;
        if (!hasBeenDrivenByUpdate) {
          hasBeenDrivenByUpdate = true;
          this.selfDrivenImpacts.delete(stepImpact);
        }

        const dt = params.dt > 0 ? Math.min(0.1, params.dt) : 0;
        const speed = params.speed;
        const maxSpeed = params.maxSpeed ?? 5.2;
        const lungePhase = params.lungePhase ?? -1;
        const lungeDirScreenX = params.lungeDirScreenX;
        const isLunging = lungePhase >= 0;

        if (impactTimer > 0) {
          impactTimer = Math.max(0, impactTimer - dt);
        }

        if (isLunging && lungeDirScreenX !== undefined && Math.abs(lungeDirScreenX) > 0.01) {
          setFacingDirection(lungeDirScreenX);
        }

        const relax = 1 - Math.exp(-16 * dt);

        if (speed > 0.15) {
          const speedRatio = Math.max(0.25, Math.min(1.6, speed / Math.max(0.5, maxSpeed)));
          walkPhase += dt * (7.5 + speedRatio * 5.5);
          // スケール1.0固定・ごく控えめな上下ステップ（0.07）とわずかな傾き（±0.032 rad）のみ
          currentHopY = Math.abs(Math.sin(walkPhase)) * 0.07;
          currentRot = Math.sin(walkPhase) * 0.032;
        } else {
          // 待機時は完全静止
          currentHopY = THREE.MathUtils.lerp(currentHopY, 0, relax);
          currentRot = THREE.MathUtils.lerp(currentRot, 0, relax);
        }

        if (isLunging) {
          // ToolAction はキャラ本体を伸縮させず、対象へ軽く踏み込む位置スライドのみ
          const p = lungePhase < 0 ? 0 : lungePhase > 1 ? 1 : lungePhase;
          const dir =
            lungeDirScreenX !== undefined && Math.abs(lungeDirScreenX) > 0.01
              ? lungeDirScreenX >= 0
                ? 1
                : -1
              : facingLeft
                ? -1
                : 1;

          let lungeForward = 0;
          if (p < 0.35) {
            const u = p / 0.35;
            lungeForward = -0.03 * u;
          } else if (p < 0.68) {
            const u = (p - 0.35) / 0.33;
            lungeForward = -0.03 + 0.14 * (1 - Math.pow(1 - u, 2));
          } else {
            const u = (p - 0.68) / 0.32;
            lungeForward = 0.11 * (1 - u);
          }

          const screenShift = dir * lungeForward;
          currentOffsetX = screenShift * Math.SQRT1_2;
          currentOffsetZ = -screenShift * Math.SQRT1_2;
        } else {
          currentOffsetX = THREE.MathUtils.lerp(currentOffsetX, 0, relax);
          currentOffsetZ = THREE.MathUtils.lerp(currentOffsetZ, 0, relax);
        }

        // 控えめなステップに合わせた影の微調整
        currentShadowScale = Math.max(0.88, 1 - currentHopY * 1.1);
        currentShadowOpacity = Math.max(0.82, 1 - currentHopY * 1.4);

        applyVisualTransform();
      },

      updateTreeMotion: (dt: number, elapsedSec: number, phaseOffset: number, hitShakeRatio = 0): void => {
        if (isDisposed) return;
        if (!hasBeenDrivenByUpdate) {
          hasBeenDrivenByUpdate = true;
          this.selfDrivenImpacts.delete(stepImpact);
        }

        const safeDt = dt > 0 ? Math.min(0.1, dt) : 0;
        if (impactTimer > 0) {
          impactTimer = Math.max(0, impactTimer - safeDt);
        }

        // 通常時は完全静止。叩かれた瞬間だけ横に小さく震えるリアクションのみ
        const hr = hitShakeRatio > 0 ? Math.min(1, hitShakeRatio) : 0;
        if (hr > 0) {
          const shiver = Math.sin(elapsedSec * 52 + phaseOffset * 3.0) * hr * 0.045;
          currentOffsetX = shiver * Math.SQRT1_2;
          currentOffsetZ = -shiver * Math.SQRT1_2;
        } else {
          currentOffsetX = 0;
          currentOffsetZ = 0;
        }

        currentRot = 0;
        currentHopY = 0;
        currentShadowScale = 1.0;
        currentShadowOpacity = 1.0;
        applyVisualTransform();
      },

      updateStationPulse: (dt: number, _elapsedSec: number, _isWorking: boolean): void => {
        if (isDisposed) return;
        if (!hasBeenDrivenByUpdate) {
          hasBeenDrivenByUpdate = true;
          this.selfDrivenImpacts.delete(stepImpact);
        }

        const safeDt = dt > 0 ? Math.min(0.1, dt) : 0;
        if (impactTimer > 0) {
          impactTimer = Math.max(0, impactTimer - safeDt);
        }

        // 建物・ステーションは通常時完全静止（稼働感は炎・火の粉・煙パーティクルのみで表現）
        currentRot = 0;
        currentHopY = 0;
        currentOffsetX = 0;
        currentOffsetZ = 0;
        currentShadowScale = 1.0;
        currentShadowOpacity = 1.0;
        applyVisualTransform();
      },

      triggerImpact: (strength = 1.0, _dirScreenX = 1.0): void => {
        if (isDisposed) return;
        if (category !== 'tree' && category !== 'node' && category !== 'animal') return;
        impactTimer = IMPACT_DURATION;
        impactStrength = Math.max(0.1, Math.min(1.5, Number.isFinite(strength) ? strength : 1.0));
        if (!hasBeenDrivenByUpdate) {
          this.enqueueSelfDrivenImpact(stepImpact);
        }
        applyVisualTransform();
      },

      setScaleMultiplier: (scale: number): void => {
        if (isDisposed) return;
        scaleMultiplier = Math.max(0.001, Number.isFinite(scale) ? scale : 1.0);
        applyVisualTransform();
      },

      isSpriteActive: (): boolean => {
        return !isDisposed && isLoaded;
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
        this.selfDrivenImpacts.delete(stepImpact);
        this.activeHandles.delete(record);
        parent.remove(group);
        material.dispose();
        dynamicShadowMat?.dispose();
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

    if (this.impactRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.impactRafId);
      this.impactRafId = null;
    }
    this.selfDrivenImpacts.clear();

    for (const record of this.activeHandles) {
      record.markDisposed();
      record.parent.remove(record.group);
      record.material.dispose();
      record.dynamicShadowMat?.dispose();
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

    if (this.sharedUnitPlaneGeo) {
      this.sharedUnitPlaneGeo.dispose();
      this.sharedUnitPlaneGeo = null;
    }
    if (this.sharedStaticShadowMat) {
      this.sharedStaticShadowMat.dispose();
      this.sharedStaticShadowMat = null;
    }
    if (this.sharedDirtPatchMat) {
      this.sharedDirtPatchMat.dispose();
      this.sharedDirtPatchMat = null;
    }
    if (this.sharedGrassPatchMat) {
      this.sharedGrassPatchMat.dispose();
      this.sharedGrassPatchMat = null;
    }
    if (this.sharedShadowTexture) {
      this.sharedShadowTexture.dispose();
      this.sharedShadowTexture = null;
    }
    if (this.sharedDirtPatchTexture) {
      this.sharedDirtPatchTexture.dispose();
      this.sharedDirtPatchTexture = null;
    }
    if (this.sharedGrassPatchTexture) {
      this.sharedGrassPatchTexture.dispose();
      this.sharedGrassPatchTexture = null;
    }

    this.runtimeAssets.clear();
    this.loadedCount = 0;
  }

  /** 毎フレーム update* を呼ばない静的オブジェクトの単発インパクト演出を自動減衰させる */
  private enqueueSelfDrivenImpact(stepFn: (dt: number) => boolean): void {
    this.selfDrivenImpacts.add(stepFn);
    if (this.impactRafId !== null || typeof requestAnimationFrame !== 'function') {
      return;
    }
    this.lastImpactRafMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.impactRafId = requestAnimationFrame(this.stepSelfDrivenImpactLoop);
  }

  private readonly stepSelfDrivenImpactLoop = (nowMs: number): void => {
    this.impactRafId = null;
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastImpactRafMs) * 0.001));
    this.lastImpactRafMs = nowMs;

    for (const fn of this.selfDrivenImpacts) {
      if (!fn(dt)) {
        this.selfDrivenImpacts.delete(fn);
      }
    }
    if (this.selfDrivenImpacts.size > 0 && typeof requestAnimationFrame === 'function') {
      this.impactRafId = requestAnimationFrame(this.stepSelfDrivenImpactLoop);
    }
  };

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

  private getOrCreateUnitPlaneGeometry(): THREE.PlaneGeometry {
    if (!this.sharedUnitPlaneGeo) {
      this.sharedUnitPlaneGeo = new THREE.PlaneGeometry(2, 2);
      this.sharedUnitPlaneGeo.rotateX(-Math.PI / 2);
    }
    return this.sharedUnitPlaneGeo;
  }

  private getOrCreateShadowTexture(): THREE.CanvasTexture {
    if (!this.sharedShadowTexture) {
      this.sharedShadowTexture = createRadialCanvasTexture([
        [0.0, 'rgba(24, 15, 8, 0.60)'],
        [0.42, 'rgba(24, 15, 8, 0.44)'],
        [0.76, 'rgba(24, 15, 8, 0.16)'],
        [1.0, 'rgba(24, 15, 8, 0.0)'],
      ]);
    }
    return this.sharedShadowTexture;
  }

  private getOrCreateStaticShadowMaterial(): THREE.MeshBasicMaterial {
    if (!this.sharedStaticShadowMat) {
      this.sharedStaticShadowMat = new THREE.MeshBasicMaterial({
        map: this.getOrCreateShadowTexture(),
        transparent: true,
        depthWrite: false,
      });
    }
    return this.sharedStaticShadowMat;
  }

  private getOrCreateGroundPatchMaterial(tone: 'dirt' | 'grass'): THREE.MeshBasicMaterial {
    if (tone === 'dirt') {
      if (!this.sharedDirtPatchTexture) {
        this.sharedDirtPatchTexture = createRadialCanvasTexture([
          [0.0, 'rgba(132, 92, 50, 0.36)'],
          [0.55, 'rgba(132, 92, 50, 0.22)'],
          [0.85, 'rgba(132, 92, 50, 0.06)'],
          [1.0, 'rgba(132, 92, 50, 0.0)'],
        ]);
      }
      if (!this.sharedDirtPatchMat) {
        this.sharedDirtPatchMat = new THREE.MeshBasicMaterial({
          map: this.sharedDirtPatchTexture,
          transparent: true,
          depthWrite: false,
        });
      }
      return this.sharedDirtPatchMat;
    }

    if (!this.sharedGrassPatchTexture) {
      this.sharedGrassPatchTexture = createRadialCanvasTexture([
        [0.0, 'rgba(34, 82, 26, 0.36)'],
        [0.55, 'rgba(34, 82, 26, 0.22)'],
        [0.85, 'rgba(34, 82, 26, 0.06)'],
        [1.0, 'rgba(34, 82, 26, 0.0)'],
      ]);
    }
    if (!this.sharedGrassPatchMat) {
      this.sharedGrassPatchMat = new THREE.MeshBasicMaterial({
        map: this.sharedGrassPatchTexture,
        transparent: true,
        depthWrite: false,
      });
    }
    return this.sharedGrassPatchMat;
  }
}
