/**
 * フローティング仮想ジョイスティック＋ピンチズーム＋キーボード補助入力
 * - 画面のどこを押しても遅延ゼロで基点が出現（pointerdown / pointermove / pointerup）
 * - 2本指タッチ時は自動的にピンチイン・ピンチアウトへ切替
 * - 2.5D アイソメトリック視点（北西奥・南東手前）に合わせた直感的な移動ベクトルを出力
 */
export interface JoystickVector {
  /** ワールドX方向成分（アイソメ変換済み, 長さ 0..1） */
  worldX: number;
  /** ワールドZ方向成分（アイソメ変換済み, 長さ 0..1） */
  worldZ: number;
  /** 入力強度 0..1 */
  magnitude: number;
  /** アクティブ操作中かどうか */
  active: boolean;
}

export class VirtualJoystick {
  private readonly touchLayer: HTMLElement;
  private readonly containerEl: HTMLElement;
  private readonly knobEl: HTMLElement;
  private readonly maxRadius = 46;

  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private joystickPointerId: number | null = null;
  private originX = 0;
  private originY = 0;
  private screenDx = 0;
  private screenDy = 0;

  private lastPinchDist = 0;
  private readonly pressedKeys = new Set<string>();

  private readonly onFirstInteract?: () => void;
  private readonly onPinchZoom?: (scaleFactor: number) => void;
  private readonly onTap?: (clientX: number, clientY: number) => void;
  private hasInteracted = false;

  // 単指タップ検出用状態（ジョイスティック即応性を一切阻害しない）
  private tapPointerId: number | null = null;
  private tapStartX = 0;
  private tapStartY = 0;
  private tapStartTime = 0;
  private tapMovedDist = 0;

  private readonly output: JoystickVector = {
    worldX: 0,
    worldZ: 0,
    magnitude: 0,
    active: false,
  };

  constructor(options: {
    touchLayer: HTMLElement;
    containerEl: HTMLElement;
    knobEl: HTMLElement;
    onFirstInteract?: () => void;
    onPinchZoom?: (scaleFactor: number) => void;
    onTap?: (clientX: number, clientY: number) => void;
  }) {
    this.touchLayer = options.touchLayer;
    this.containerEl = options.containerEl;
    this.knobEl = options.knobEl;
    this.onFirstInteract = options.onFirstInteract;
    this.onPinchZoom = options.onPinchZoom;
    this.onTap = options.onTap;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.touchLayer.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
    this.touchLayer.addEventListener('wheel', this.handleWheel, { passive: false });

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.resetAll);
  }

  private readonly handlePointerDown = (ev: PointerEvent): void => {
    ev.preventDefault();
    if (!this.hasInteracted) {
      this.hasInteracted = true;
      this.onFirstInteract?.();
    }

    try {
      this.touchLayer.setPointerCapture(ev.pointerId);
    } catch {
      // 合成イベント等でpointerId未対応の場合も安全に継続
    }

    this.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (this.activePointers.size === 1) {
      // 親指1本：押した座標にジョイスティック基点を即座に出現させる（タップ候補も並行記録）
      this.joystickPointerId = ev.pointerId;
      this.originX = ev.clientX;
      this.originY = ev.clientY;
      this.screenDx = 0;
      this.screenDy = 0;
      this.tapPointerId = ev.pointerId;
      this.tapStartX = ev.clientX;
      this.tapStartY = ev.clientY;
      this.tapStartTime = performance.now();
      this.tapMovedDist = 0;
      this.showActiveJoystickAt(this.originX, this.originY, 0, 0);
    } else if (this.activePointers.size >= 2) {
      // 2本指以上：ピンチズームモードへ移行し、タップ候補を無効化
      this.joystickPointerId = null;
      this.tapPointerId = null;
      this.screenDx = 0;
      this.screenDy = 0;
      this.returnJoystickToIdle();
      this.lastPinchDist = this.computeTwoFingerDistance();
    }
  };

  private readonly handlePointerMove = (ev: PointerEvent): void => {
    if (!this.activePointers.has(ev.pointerId)) return;
    this.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (ev.pointerId === this.tapPointerId) {
      this.tapMovedDist = Math.max(
        this.tapMovedDist,
        Math.hypot(ev.clientX - this.tapStartX, ev.clientY - this.tapStartY)
      );
    }

    if (this.activePointers.size >= 2) {
      this.tapPointerId = null;
      const dist = this.computeTwoFingerDistance();
      if (this.lastPinchDist > 8 && dist > 8) {
        const ratio = dist / this.lastPinchDist;
        this.onPinchZoom?.(ratio);
      }
      this.lastPinchDist = dist;
      return;
    }

    if (ev.pointerId !== this.joystickPointerId) return;

    const rawDx = ev.clientX - this.originX;
    const rawDy = ev.clientY - this.originY;
    const dist = Math.hypot(rawDx, rawDy);

    if (dist > this.maxRadius) {
      const inv = this.maxRadius / dist;
      this.screenDx = rawDx * inv;
      this.screenDy = rawDy * inv;
      // 指を大きく動かした際、基点も緩やかに追従させて親指の戻し距離を短縮する
      this.originX = ev.clientX - this.screenDx;
      this.originY = ev.clientY - this.screenDy;
    } else {
      this.screenDx = rawDx;
      this.screenDy = rawDy;
    }

    this.showActiveJoystickAt(this.originX, this.originY, this.screenDx, this.screenDy);
  };

  private finishPointer(ev: PointerEvent, allowTap: boolean): void {
    if (!this.activePointers.has(ev.pointerId)) return;
    this.activePointers.delete(ev.pointerId);

    let shouldFireTap = false;
    if (ev.pointerId === this.tapPointerId) {
      if (allowTap) {
        const finalDist = Math.max(
          this.tapMovedDist,
          Math.hypot(ev.clientX - this.tapStartX, ev.clientY - this.tapStartY)
        );
        const elapsed = performance.now() - this.tapStartTime;
        shouldFireTap = finalDist <= 14 && elapsed <= 380;
      }
      this.tapPointerId = null;
      this.tapMovedDist = 0;
    }

    if (ev.pointerId === this.joystickPointerId || this.activePointers.size === 0) {
      this.joystickPointerId = null;
      this.screenDx = 0;
      this.screenDy = 0;
      this.returnJoystickToIdle();
    }

    if (this.activePointers.size < 2) {
      this.lastPinchDist = 0;
    }

    if (shouldFireTap) {
      this.onTap?.(ev.clientX, ev.clientY);
    }
  }

  private readonly handlePointerUp = (ev: PointerEvent): void => {
    this.finishPointer(ev, true);
  };

  private readonly handlePointerCancel = (ev: PointerEvent): void => {
    this.finishPointer(ev, false);
  };

  private readonly handleWheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.07 : 0.935;
    this.onPinchZoom?.(factor);
  };

  private readonly handleKeyDown = (ev: KeyboardEvent): void => {
    const code = ev.code;
    if (
      code === 'KeyW' ||
      code === 'KeyA' ||
      code === 'KeyS' ||
      code === 'KeyD' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      if (!this.hasInteracted) {
        this.hasInteracted = true;
        this.onFirstInteract?.();
      }
      this.pressedKeys.add(code);
    }
  };

  private readonly handleKeyUp = (ev: KeyboardEvent): void => {
    this.pressedKeys.delete(ev.code);
  };

  private readonly resetAll = (): void => {
    this.activePointers.clear();
    this.pressedKeys.clear();
    this.joystickPointerId = null;
    this.tapPointerId = null;
    this.tapMovedDist = 0;
    this.screenDx = 0;
    this.screenDy = 0;
    this.lastPinchDist = 0;
    this.returnJoystickToIdle();
  };

  private showActiveJoystickAt(cx: number, cy: number, knobX: number, knobY: number): void {
    this.containerEl.classList.remove('joystick-idle');
    this.containerEl.classList.add('joystick-active');
    this.containerEl.style.translate = `${cx - 48}px ${cy - 48}px`;
    this.knobEl.style.translate = `${knobX}px ${knobY}px`;
  }

  private returnJoystickToIdle(): void {
    this.containerEl.classList.remove('joystick-active');
    this.containerEl.classList.add('joystick-idle');
    this.containerEl.style.translate = '-50% 0px';
    this.knobEl.style.translate = '0px 0px';
  }

  private computeTwoFingerDistance(): number {
    const pts = Array.from(this.activePointers.values());
    const p0 = pts[0];
    const p1 = pts[1];
    if (!p0 || !p1) return 0;
    return Math.hypot(p1.x - p0.x, p1.y - p0.y);
  }

  /** 現フレームのアイソメ変換済み入力ベクトルを取得（ゼロアロケーション・3D視点回転対応） */
  public getVector(cameraAzimuthRad = Math.PI * 0.25): JoystickVector {
    let nx = 0;
    let ny = 0;

    if (this.joystickPointerId !== null) {
      nx = this.screenDx / this.maxRadius;
      ny = this.screenDy / this.maxRadius;
    } else if (this.pressedKeys.size > 0) {
      if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) nx -= 1;
      if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) nx += 1;
      if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) ny -= 1;
      if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) ny += 1;
      const keyLen = Math.hypot(nx, ny);
      if (keyLen > 1) {
        nx /= keyLen;
        ny /= keyLen;
      }
      this.knobEl.style.translate = `${nx * 26}px ${ny * 26}px`;
    } else {
      this.knobEl.style.translate = '0px 0px';
    }

    const mag = Math.min(1, Math.hypot(nx, ny));
    if (mag < 0.08) {
      this.output.worldX = 0;
      this.output.worldZ = 0;
      this.output.magnitude = 0;
      this.output.active = false;
      return this.output;
    }

    // カメラ方位角（sin(az), cos(az)）に直交射影し、3D回転後も画面上下左右通りに操作可能にする
    const cosAz = Math.cos(cameraAzimuthRad);
    const sinAz = Math.sin(cameraAzimuthRad);
    const worldX = nx * cosAz + ny * sinAz;
    const worldZ = -nx * sinAz + ny * cosAz;

    this.output.worldX = worldX;
    this.output.worldZ = worldZ;
    this.output.magnitude = mag;
    this.output.active = true;
    return this.output;
  }

  /** モーダル表示時などに入力状態を強制リセット */
  public reset(): void {
    this.resetAll();
  }

  public dispose(): void {
    this.touchLayer.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
    this.touchLayer.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.resetAll);
  }
}

