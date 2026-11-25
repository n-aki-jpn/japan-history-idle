import * as THREE from 'three';

export interface GuideTarget {
  id: string;
  worldX: number;
  worldZ: number;
  icon: string;
  label: string;
  accentColor: string;
}

export interface ActiveIndicatorSnapshot {
  id: string;
  label: string;
  distM: number;
  screenX: number;
  screenY: number;
}

interface IndicatorSlot {
  root: HTMLDivElement;
  arrow: HTMLSpanElement;
  icon: HTMLSpanElement;
  label: HTMLSpanElement;
  dist: HTMLSpanElement;
  visible: boolean;
  lastIcon: string;
  lastLabel: string;
  lastDistText: string;
  lastAccent: string;
  lastTranslate: string;
  lastRotate: string;
}

const MAX_INDICATORS = 2;
const INNER_MARGIN_X = 42;
const INNER_TOP = 166;
const INNER_BOTTOM_OFFSET = 160;
const EDGE_MARGIN_X = 104;
const EDGE_TOP = 172;
const EDGE_BOTTOM_OFFSET = 166;

/**
 * 画面外ターゲットへの方向・距離インジケーター管理
 * - 最大2つのピルDOMを事前生成し、毎フレームのDOM生成・GCスパイクをゼロにする
 * - テキスト・色・座標が変化した場合のみDOMプロパティを書き換える
 */
export class OffscreenIndicatorController {
  private readonly container: HTMLElement | null;
  private readonly slots: IndicatorSlot[] = [];
  private readonly projVec = new THREE.Vector3();
  private readonly activeSnapshots: ActiveIndicatorSnapshot[] = [];

  constructor() {
    this.container = document.getElementById('offscreen-indicators');
    if (!this.container) return;

    for (let i = 0; i < MAX_INDICATORS; i++) {
      const root = document.createElement('div');
      root.className = 'offscreen-pill';
      root.hidden = true;

      const arrow = document.createElement('span');
      arrow.className = 'offscreen-arrow';
      arrow.innerHTML =
        '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 1.5L10.5 6L2 10.5Z" fill="currentColor"/></svg>';

      const icon = document.createElement('span');
      icon.className = 'offscreen-icon';

      const label = document.createElement('span');
      label.className = 'offscreen-label';

      const dist = document.createElement('span');
      dist.className = 'offscreen-dist';

      root.append(arrow, icon, label, dist);
      this.container.appendChild(root);

      this.slots.push({
        root,
        arrow,
        icon,
        label,
        dist,
        visible: false,
        lastIcon: '',
        lastLabel: '',
        lastDistText: '',
        lastAccent: '',
        lastTranslate: '',
        lastRotate: '',
      });
    }
  }

  public update(
    targets: readonly GuideTarget[],
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    viewportW: number,
    viewportH: number
  ): void {
    this.activeSnapshots.length = 0;

    if (this.slots.length === 0 || viewportW <= 0 || viewportH <= 0) {
      this.hideAll();
      return;
    }

    const innerRight = viewportW - INNER_MARGIN_X;
    const innerBottom = viewportH - INNER_BOTTOM_OFFSET;
    const edgeLeft = EDGE_MARGIN_X;
    const edgeRight = Math.max(EDGE_MARGIN_X, viewportW - EDGE_MARGIN_X);
    const edgeTop = EDGE_TOP;
    const edgeBottom = Math.max(EDGE_TOP, viewportH - EDGE_BOTTOM_OFFSET);
    const centerX = viewportW * 0.5;
    const centerY = viewportH * 0.5;

    let slotIdx = 0;
    for (let i = 0; i < targets.length && slotIdx < this.slots.length; i++) {
      const target = targets[i];
      if (!target) continue;

      this.projVec.set(target.worldX, 0.8, target.worldZ).project(camera);
      const isBehind = this.projVec.z > 1;
      if (isBehind) {
        this.projVec.x = -this.projVec.x;
        this.projVec.y = -this.projVec.y;
      }

      const sx = (this.projVec.x * 0.5 + 0.5) * viewportW;
      const sy = (-this.projVec.y * 0.5 + 0.5) * viewportH;

      // 画面内セーフ領域に収まっているターゲットは表示不要
      if (
        !isBehind &&
        sx >= INNER_MARGIN_X &&
        sx <= innerRight &&
        sy >= INNER_TOP &&
        sy <= innerBottom
      ) {
        continue;
      }

      const dx = sx - centerX;
      let dy = sy - centerY;
      if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) {
        dy = 1;
      }

      // 画面中心からターゲット方向へのレイとセーフ外枠ボックスの交点を求める
      let t = Infinity;
      if (dx > 1e-5) {
        t = Math.min(t, (edgeRight - centerX) / dx);
      } else if (dx < -1e-5) {
        t = Math.min(t, (edgeLeft - centerX) / dx);
      }
      if (dy > 1e-5) {
        t = Math.min(t, (edgeBottom - centerY) / dy);
      } else if (dy < -1e-5) {
        t = Math.min(t, (edgeTop - centerY) / dy);
      }
      if (!Number.isFinite(t) || t <= 0) {
        t = 1;
      }

      const screenX = Math.round(Math.max(edgeLeft, Math.min(edgeRight, centerX + dx * t)));
      const screenY = Math.round(Math.max(edgeTop, Math.min(edgeBottom, centerY + dy * t)));
      const angleDeg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
      const distM = Math.max(
        1,
        Math.round(Math.hypot(target.worldX - playerPos.x, target.worldZ - playerPos.z))
      );

      const slot = this.slots[slotIdx];
      if (!slot) break;
      slotIdx++;

      this.applySlot(slot, target, distM, screenX, screenY, angleDeg);
      this.activeSnapshots.push({
        id: target.id,
        label: target.label,
        distM,
        screenX,
        screenY,
      });
    }

    for (let i = slotIdx; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot && slot.visible) {
        slot.visible = false;
        slot.root.hidden = true;
      }
    }
  }

  public getActiveSnapshot(): ActiveIndicatorSnapshot[] {
    return this.activeSnapshots.map((item) => ({ ...item }));
  }

  public hideAll(): void {
    this.activeSnapshots.length = 0;
    for (const slot of this.slots) {
      if (slot.visible) {
        slot.visible = false;
        slot.root.hidden = true;
      }
    }
  }

  private applySlot(
    slot: IndicatorSlot,
    target: GuideTarget,
    distM: number,
    screenX: number,
    screenY: number,
    angleDeg: number
  ): void {
    if (!slot.visible) {
      slot.visible = true;
      slot.root.hidden = false;
    }

    if (target.icon !== slot.lastIcon) {
      slot.lastIcon = target.icon;
      slot.icon.textContent = target.icon;
    }

    if (target.label !== slot.lastLabel) {
      slot.lastLabel = target.label;
      slot.label.textContent = target.label;
    }

    const distText = `${distM}m`;
    if (distText !== slot.lastDistText) {
      slot.lastDistText = distText;
      slot.dist.textContent = distText;
    }

    if (target.accentColor !== slot.lastAccent) {
      slot.lastAccent = target.accentColor;
      slot.root.style.setProperty('--pill-accent', target.accentColor);
    }

    const translateVal = `${screenX}px ${screenY}px`;
    if (translateVal !== slot.lastTranslate) {
      slot.lastTranslate = translateVal;
      slot.root.style.translate = translateVal;
    }

    const rotateVal = `rotate(${angleDeg}deg)`;
    if (rotateVal !== slot.lastRotate) {
      slot.lastRotate = rotateVal;
      slot.arrow.style.transform = rotateVal;
    }
  }
}
