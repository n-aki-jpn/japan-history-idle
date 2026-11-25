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

  // カメラ基準オフセット（北東・南東を見通しやすい王道アイソメ角度）
  private readonly viewOffset = new THREE.Vector3(18, 18.5, 18);
  private readonly currentLookAt = new THREE.Vector3(0, 0, 0);
  private readonly desiredLookAt = new THREE.Vector3(0, 0, 0);

  // 9:16 縦画面で初期3×3浮島＋外周パッドが気持ちよく収まる基準フラスタム半幅
  private readonly baseHalfHeight = 8.4;

  private eraBaseZoom = 1.0;
  private territoryZoomFactor = 1.0; // 領地拡大に応じて縮小（1.0 -> 0.82...）
  private userZoomMultiplier = 1.0;  // ピンチ／手動ズーム補正（0.45 〜 1.65）
  private smoothedZoom = 1.0;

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
      180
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

    // 極端に細長い画面でも最低横幅 9.2 ワールド単位を確保する
    const minHalfWidth = 4.65;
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
    // プレイヤー周辺を見やすく保つため、広大なマップでも引きすぎない下限（0.82）を設定
    const countPenalty = unlockedPlotCount * 0.012;
    const radiusPenalty = Math.max(0, maxGridDist - baseGridDist) * 0.025;
    this.territoryZoomFactor = THREE.MathUtils.clamp(1.0 - countPenalty - radiusPenalty, 0.82, 1.0);
  }

  /** 時代初期化やリセット時に指定座標へカメラを即座にスナップ */
  public snapTo(x: number, z: number): void {
    this.desiredLookAt.set(x, 0, z);
    this.currentLookAt.copy(this.desiredLookAt);
    this.camera.position.set(
      this.currentLookAt.x + this.viewOffset.x,
      this.currentLookAt.y + this.viewOffset.y,
      this.currentLookAt.z + this.viewOffset.z
    );
    this.camera.lookAt(this.currentLookAt);
  }

  /** ユーザーによるピンチ／ホイール補助ズーム倍率変更 */
  public applyUserZoomDelta(scaleFactor: number): void {
    this.userZoomMultiplier = THREE.MathUtils.clamp(
      this.userZoomMultiplier * scaleFactor,
      0.45,
      1.65
    );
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
    // 広い浮島でもプレイヤーを1:1でしっかり追従する
    this.desiredLookAt.set(
      targetPosition.x,
      0,
      targetPosition.z
    );

    const followLerp = 1 - Math.exp(-6.8 * dt);
    this.currentLookAt.lerp(this.desiredLookAt, followLerp);

    const targetZoom = this.eraBaseZoom * this.territoryZoomFactor * this.userZoomMultiplier;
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

