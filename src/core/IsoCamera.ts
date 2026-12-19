import * as THREE from 'three';

/**
 * 2.5D アイソメトリック平行投影カメラ管理
 * - 斜め見下ろし約45度（平行投影 OrthographicCamera）
 * - プレイヤーの滑らかな自動追従
 * - 領地拡大に応じた段階的自動ズームアウト
 * - ピンチイン／アウト＆マウスホイールによる補助ズーム操作
 */
export class IsoCameraController {
  public readonly camera: THREE.OrthographicCamera;

  // カメラ基準オフセット（方位角 45度から90度ずつ3Dオービット回転可能・30度見下ろしで高層建築を強調）
  private readonly orbitRadius = Math.hypot(110, 110);
  private readonly baseHeight = 89.375;
  private targetAzimuth = Math.PI * 0.25;
  private currentAzimuth = Math.PI * 0.25;
  private smoothedHeight = 89.375;
  private readonly viewOffset = new THREE.Vector3(110, 89.375, 110);
  private readonly currentLookAt = new THREE.Vector3(0, 0, 0);
  private readonly desiredLookAt = new THREE.Vector3(0, 0, 0);

  // 9:16 縦画面で広い浮島・周囲の海と離島・ランドマーク群が気持ちよく収まる基準フラスタム半幅
  private readonly baseHalfHeight = 13.4;

  private eraBaseZoom = 1.0;
  private territoryZoomFactor = 1.0; // 領地拡大に応じて縮小（1.0 -> 0.66...）
  private userZoomMultiplier = 1.0;  // ピンチ／手動ズーム補正（0.32 〜 1.80）
  private smoothedZoom = 1.0;
  private dashZoomTarget = 1.0;
  private smoothedDashZoom = 1.0;
  private overviewMode = false;
  private overviewZoom = 0.34;

  // 画面シェイク用オフセット（拡張完了などの手触り演出）
  private shakeTimer = 0;
  private shakeIntensity = 0;

  constructor(aspect: number) {
    this.camera = new THREE.OrthographicCamera(
      -this.baseHalfHeight * aspect,
      this.baseHalfHeight * aspect,
      this.baseHalfHeight,
      -this.baseHalfHeight,
      0.5,
      800
    );
    this.camera.position.copy(this.viewOffset);
    this.camera.lookAt(this.currentLookAt);
    this.camera.zoom = 1.0;
    this.camera.updateProjectionMatrix();
  }

  /** 画面リサイズ時のフラスタム再計算（縦長でも横幅が切れないよう自動補正） */
  public resize(width: number, height: number): void {
    const safeH = Math.max(1, height);
    const aspect = width / safeH;

    // 極端に細長い画面でも最低横幅 15.2 ワールド単位を確保する
    const minHalfWidth = 7.6;
    let halfH = this.baseHalfHeight;
    let halfW = halfH * aspect;
    if (halfW < minHalfWidth) {
      halfW = minHalfWidth;
      halfH = halfW / Math.max(0.25, aspect);
    }

    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  /** 時代基準ズームと解放済み領地の広がりから目標自動ズームアウト値を更新 */
  public updateTerritoryScale(
    eraBaseZoom: number,
    unlockedPlotCount: number,
    maxGridDist: number,
    baseGridDist = 1.4
  ): void {
    this.eraBaseZoom = eraBaseZoom;
    // 広い島と拡張先・周辺風景を見渡せるよう段階的にズームアウト（下限 0.66）
    const countPenalty = unlockedPlotCount * 0.014;
    const radiusPenalty = Math.max(0, maxGridDist - baseGridDist) * 0.028;
    this.territoryZoomFactor = THREE.MathUtils.clamp(1.0 - countPenalty - radiusPenalty, 0.66, 1.0);
  }

  /** 時代ごとの全景モード（鳥瞰パノラマ）ズーム倍率を設定（3×3グリッド ±35.1m を一望） */
  public setOverviewZoomForEra(mapHalfExtentTiles: number): void {
    this.overviewZoom = THREE.MathUtils.clamp(2.85 / Math.max(13.5, mapHalfExtentTiles), 0.18, 0.26);
  }

  /** 鳥瞰全景モードを切り替え */
  public toggleOverviewMode(): boolean {
    this.overviewMode = !this.overviewMode;
    return this.overviewMode;
  }

  /** 鳥瞰全景モードを明示設定 */
  public setOverviewMode(enabled: boolean): void {
    this.overviewMode = enabled;
  }

  /** 鳥瞰全景モードが有効か */
  public isOverviewMode(): boolean {
    return this.overviewMode;
  }

  /** 3Dカメラを反時計回りに90度滑らか回転 */
  public rotate90(): void {
    this.targetAzimuth += Math.PI * 0.5;
  }

  /** 現在のカメラ方位角（ラジアン）を取得 */
  public getCurrentAzimuth(): number {
    return this.currentAzimuth;
  }

  /** カメラ方位角を初期45度へ戻す */
  public resetAzimuth(): void {
    this.targetAzimuth = Math.PI * 0.25;
    this.currentAzimuth = Math.PI * 0.25;
  }

  /** 時代初期化やリセット時に指定座標へカメラを即座にスナップ */
  public snapTo(x: number, z: number): void {
    const lookAheadX = -Math.sin(this.currentAzimuth) * 1.15;
    const lookAheadZ = -Math.cos(this.currentAzimuth) * 1.15;
    this.desiredLookAt.set(x + lookAheadX, 0, z + lookAheadZ);
    this.currentLookAt.copy(this.desiredLookAt);
    this.viewOffset.set(
      Math.sin(this.currentAzimuth) * this.orbitRadius,
      this.smoothedHeight,
      Math.cos(this.currentAzimuth) * this.orbitRadius
    );
    this.camera.position.set(
      this.currentLookAt.x + this.viewOffset.x,
      this.currentLookAt.y + this.viewOffset.y,
      this.currentLookAt.z + this.viewOffset.z
    );
    this.camera.lookAt(this.currentLookAt);
  }

  /** ユーザーによるピンチ／ホイール補助ズーム倍率変更 */
  public applyUserZoomDelta(scaleFactor: number): void {
    if (this.overviewMode) {
      this.overviewMode = false;
    }
    this.userZoomMultiplier = THREE.MathUtils.clamp(
      this.userZoomMultiplier * scaleFactor,
      0.32,
      1.80
    );
  }

  /** 疾風ダッシュ中のダイナミック・ズームアウト制御 */
  public setDashZoomActive(active: boolean): void {
    this.dashZoomTarget = active ? 0.90 : 1.0;
  }

  /** 現在のユーザー手動ズーム倍率を取得 */
  public getUserZoomMultiplier(): number {
    return this.userZoomMultiplier;
  }

  /** 心地よい短時間カメラシェイクを発生 */
  public triggerShake(intensity = 0.16, duration = 0.22): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  /** 毎フレーム更新（ゼロアロケーション） */
  public update(dt: number, targetPosition: THREE.Vector3): void {
    // パノラマ全景モード時は島の中心を見渡す（通常時は奥側地平線へ軽く先読みオフセット）
    if (this.overviewMode) {
      this.desiredLookAt.set(0, 0, 0);
    } else {
      const lookAheadX = -Math.sin(this.currentAzimuth) * 1.15;
      const lookAheadZ = -Math.cos(this.currentAzimuth) * 1.15;
      this.desiredLookAt.set(
        targetPosition.x + lookAheadX,
        0,
        targetPosition.z + lookAheadZ
      );
    }

    const followLerp = 1 - Math.exp(-6.8 * dt);
    this.currentLookAt.lerp(this.desiredLookAt, followLerp);

    const orbitLerp = 1 - Math.exp(-7.5 * dt);
    this.currentAzimuth = THREE.MathUtils.lerp(this.currentAzimuth, this.targetAzimuth, orbitLerp);
    const targetHeight = this.overviewMode ? 112.3 : this.baseHeight;
    this.smoothedHeight = THREE.MathUtils.lerp(this.smoothedHeight, targetHeight, orbitLerp);
    this.viewOffset.set(
      Math.sin(this.currentAzimuth) * this.orbitRadius,
      this.smoothedHeight,
      Math.cos(this.currentAzimuth) * this.orbitRadius
    );

    this.smoothedDashZoom = THREE.MathUtils.lerp(
      this.smoothedDashZoom,
      this.dashZoomTarget,
      1 - Math.exp(-5.5 * dt)
    );
    const targetZoom = this.overviewMode
      ? this.overviewZoom
      : this.eraBaseZoom * this.territoryZoomFactor * this.userZoomMultiplier * this.smoothedDashZoom;
    const zoomLerp = 1 - Math.exp(-3.8 * dt);
    if (Math.abs(this.smoothedZoom - targetZoom) > 0.0005) {
      this.smoothedZoom = THREE.MathUtils.lerp(this.smoothedZoom, targetZoom, zoomLerp);
      this.camera.zoom = this.smoothedZoom;
      this.camera.updateProjectionMatrix();
    }

    let shakeX = 0;
    let shakeZ = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeTimer * 4.5;
      shakeX = (Math.random() - 0.5) * 2 * this.shakeIntensity * Math.min(1, decay);
      shakeZ = (Math.random() - 0.5) * 2 * this.shakeIntensity * Math.min(1, decay);
      if (this.shakeTimer === 0) {
        this.shakeIntensity = 0;
      }
    }

    this.camera.position.set(
      this.currentLookAt.x + this.viewOffset.x + shakeX,
      this.currentLookAt.y + this.viewOffset.y,
      this.currentLookAt.z + this.viewOffset.z + shakeZ
    );
    this.camera.lookAt(
      this.currentLookAt.x + shakeX * 0.5,
      this.currentLookAt.y,
      this.currentLookAt.z + shakeZ * 0.5
    );
  }

  /** 現在の自動＋手動ズーム倍率を取得（テスト・デバッグ確認用） */
  public getCurrentZoom(): number {
    return this.smoothedZoom;
  }
}

