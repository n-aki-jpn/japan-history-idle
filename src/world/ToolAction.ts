import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';

/** 時代やアクターをまたいで再利用するツールアクション種別 */
export type ToolActionKind =
  | 'none'
  | 'axe_chop'
  | 'spear_hunt'
  | 'pickaxe_mine'
  | 'fishing_rod'
  | 'sickle_harvest'
  | 'laser_beam';

/** 各ツールの周期・ヒット発生タイミング・到達半径プロファイル */
export const TOOL_ACTION_PROFILES: Record<
  Exclude<ToolActionKind, 'none'>,
  { cycleDuration: number; hitNormalizedTime: number; reachRadius: number }
> = {
  axe_chop: { cycleDuration: 0.42, hitNormalizedTime: 0.50, reachRadius: 1.52 },
  spear_hunt: { cycleDuration: 0.38, hitNormalizedTime: 0.48, reachRadius: 1.65 },
  pickaxe_mine: { cycleDuration: 0.44, hitNormalizedTime: 0.50, reachRadius: 1.50 },
  fishing_rod: { cycleDuration: 0.85, hitNormalizedTime: 0.55, reachRadius: 2.20 },
  sickle_harvest: { cycleDuration: 0.40, hitNormalizedTime: 0.50, reachRadius: 1.55 },
  laser_beam: { cycleDuration: 0.36, hitNormalizedTime: 0.50, reachRadius: 2.35 },
};

/** キャラクターの右手ソケットに装着するプロシージャル3Dツールリグ */
export interface ToolRig {
  root: THREE.Group;
  setVisibleTool: (kind: ToolActionKind) => void;
  setThrustOffset: (z: number) => void;
  setBeamLength: (length: number) => void;
}

/** ツールアクションコントローラが出力する毎フレームのポーズ（内部バッファ再利用） */
export interface ToolPoseOutput {
  active: boolean;
  visibleTool: ToolActionKind;
  hitTriggered: boolean;
  desiredFacingAngle: number | null;
  rightArmRotX: number;
  rightArmRotZ: number;
  torsoTwistY: number;
  bodyLeanX: number;
  toolOffsetZ: number;
}

const HAND_SOCKET_Y = -0.22;
const HAND_SOCKET_Z = 0.08;
const LINGER_DURATION = 0.22;

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * キャラクターの rightArm 手首ソケット `(0, -0.22, 0.08)` に取り付ける
 * プロシージャル・ローポリツール群を構築する。
 */
export function createToolRig(
  palette: ToonMaterialPalette,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): ToolRig {
  const root = new THREE.Group();
  root.position.set(0, HAND_SOCKET_Y, HAND_SOCKET_Z);

  const woodMat = palette.toon('tool_wood', 0x7c4f2b);
  const darkGripMat = palette.toon('tool_grip_dark', 0x2b221e);
  const redGripMat = palette.toon('tool_grip_red', 0xd64038);
  const stoneHeadMat = palette.toon('tool_stone_head', 0xb8c2c8);
  const stoneEdgeMat = palette.toon('tool_stone_edge', 0x7c868e);
  const obsidianMat = palette.toon('tool_obsidian', 0x3b444c);
  const metalMat = palette.toon('tool_metal', 0x9aa7b2);
  const brightSilverMat = palette.toon('tool_silver', 0xdbe6f0);
  const bobberMat = palette.toon('tool_bobber', 0xe84b3c);
  const techWhiteMat = palette.toon('tool_laser_body', 0xeff6ff);
  const techAccentMat = palette.toon('tool_laser_accent', 0x223850);
  const laserCoreMat = palette.basic('tool_laser_core', { color: 0xe6ffff });
  const laserOuterMat = palette.basic('tool_laser_outer', {
    color: 0x38e8ff,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });

  // 1. 石斧 (axe_chop): 振り下ろし時に -Y 側の刃が目標へ食い込む構成
  const axeGroup = new THREE.Group();
  axeGroup.visible = false;
  root.add(axeGroup);

  const axeHandleGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.042, 0.64, 8));
  axeHandleGeo.rotateX(Math.PI / 2);
  const axeHandle = new THREE.Mesh(axeHandleGeo, woodMat);
  axeHandle.position.set(0, 0, 0.22);
  axeHandle.castShadow = true;
  axeGroup.add(axeHandle);

  const axeGripGeo = trackGeo(new THREE.CylinderGeometry(0.046, 0.046, 0.14, 8));
  axeGripGeo.rotateX(Math.PI / 2);
  const axeGrip = new THREE.Mesh(axeGripGeo, darkGripMat);
  axeGrip.position.set(0, 0, 0.02);
  axeGroup.add(axeGrip);

  const axeHeadGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.24, 0.34));
  const axeHead = new THREE.Mesh(axeHeadGeo, stoneHeadMat);
  axeHead.position.set(0, -0.05, 0.42);
  axeHead.castShadow = true;
  axeGroup.add(axeHead);

  const axeEdgeGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.11, 0.32));
  const axeEdge = new THREE.Mesh(axeEdgeGeo, stoneEdgeMat);
  axeEdge.position.set(0, -0.15, 0.43);
  axeEdge.castShadow = true;
  axeGroup.add(axeEdge);

  const axeLashGeo = trackGeo(new THREE.BoxGeometry(0.135, 0.09, 0.12));
  const axeLash = new THREE.Mesh(axeLashGeo, darkGripMat);
  axeLash.position.set(0, 0.01, 0.42);
  axeGroup.add(axeLash);

  // 2. 狩猟槍 (spear_hunt): +Z 方向へ伸びる長柄＋黒曜石槍先。
  // rightArm.rotation.x が -1.35〜-1.55（腕を前へ構える）とき、槍先が正面(+Z)へ向くよう X軸 +90°回転して配置
  const spearGroup = new THREE.Group();
  spearGroup.visible = false;
  spearGroup.rotation.x = Math.PI / 2;
  root.add(spearGroup);

  const spearShaftGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.032, 1.26, 8));
  spearShaftGeo.rotateX(Math.PI / 2);
  const spearShaft = new THREE.Mesh(spearShaftGeo, woodMat);
  spearShaft.position.set(0, 0, 0.35);
  spearShaft.castShadow = true;
  spearGroup.add(spearShaft);

  const spearGripGeo = trackGeo(new THREE.CylinderGeometry(0.038, 0.038, 0.18, 8));
  spearGripGeo.rotateX(Math.PI / 2);
  const spearGrip = new THREE.Mesh(spearGripGeo, redGripMat);
  spearGrip.position.set(0, 0, 0.02);
  spearGroup.add(spearGrip);

  const spearCollarGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.036, 0.08, 8));
  spearCollarGeo.rotateX(Math.PI / 2);
  const spearCollar = new THREE.Mesh(spearCollarGeo, darkGripMat);
  spearCollar.position.set(0, 0, 0.96);
  spearGroup.add(spearCollar);

  const spearTipGeo = trackGeo(new THREE.ConeGeometry(0.085, 0.28, 6));
  spearTipGeo.rotateX(Math.PI / 2);
  const spearTip = new THREE.Mesh(spearTipGeo, obsidianMat);
  spearTip.position.set(0, 0, 1.12);
  spearTip.castShadow = true;
  spearGroup.add(spearTip);

  // 3. ツルハシ (pickaxe_mine): 江戸・明治向け鉱石採掘ツール
  const pickaxeGroup = new THREE.Group();
  pickaxeGroup.visible = false;
  root.add(pickaxeGroup);

  const pickHandleGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.036, 0.62, 8));
  pickHandleGeo.rotateX(Math.PI / 2);
  const pickHandle = new THREE.Mesh(pickHandleGeo, woodMat);
  pickHandle.position.set(0, 0, 0.21);
  pickHandle.castShadow = true;
  pickaxeGroup.add(pickHandle);

  const pickHeadGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.38, 0.09));
  const pickHead = new THREE.Mesh(pickHeadGeo, metalMat);
  pickHead.position.set(0, -0.02, 0.48);
  pickHead.castShadow = true;
  pickaxeGroup.add(pickHead);

  const pickTipGeo = trackGeo(new THREE.ConeGeometry(0.048, 0.14, 4));
  pickTipGeo.rotateX(Math.PI);
  const pickTip = new THREE.Mesh(pickTipGeo, stoneEdgeMat);
  pickTip.position.set(0, -0.26, 0.48);
  pickaxeGroup.add(pickTip);

  // 4. 釣り竿 (fishing_rod): 江戸向け漁労ツール
  const rodGroup = new THREE.Group();
  rodGroup.visible = false;
  root.add(rodGroup);

  const rodPoleGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.026, 1.15, 7));
  rodPoleGeo.rotateX(Math.PI / 2);
  const rodPole = new THREE.Mesh(rodPoleGeo, woodMat);
  rodPole.position.set(0, 0, 0.50);
  rodPole.castShadow = true;
  rodGroup.add(rodPole);

  const rodGripGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.16, 7));
  rodGripGeo.rotateX(Math.PI / 2);
  const rodGrip = new THREE.Mesh(rodGripGeo, darkGripMat);
  rodGrip.position.set(0, 0, 0.02);
  rodGroup.add(rodGrip);

  const bobberGeo = trackGeo(new THREE.SphereGeometry(0.045, 8, 8));
  const bobber = new THREE.Mesh(bobberGeo, bobberMat);
  bobber.position.set(0, -0.18, 1.08);
  rodGroup.add(bobber);

  // 5. 収穫鎌 (sickle_harvest): 明治の桑摘み・収穫用三日月鎌
  const sickleGroup = new THREE.Group();
  sickleGroup.visible = false;
  root.add(sickleGroup);

  const sickleHandleGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.034, 0.44, 8));
  sickleHandleGeo.rotateX(Math.PI / 2);
  const sickleHandle = new THREE.Mesh(sickleHandleGeo, woodMat);
  sickleHandle.position.set(0, 0, 0.16);
  sickleHandle.castShadow = true;
  sickleGroup.add(sickleHandle);

  const sickleCollarGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.06, 8));
  sickleCollarGeo.rotateX(Math.PI / 2);
  const sickleCollar = new THREE.Mesh(sickleCollarGeo, darkGripMat);
  sickleCollar.position.set(0, 0, 0.36);
  sickleGroup.add(sickleCollar);

  // 湾曲した銀色の三日月刃（XY平面から前方へカーブ）
  const sickleBladeArcGeo = trackGeo(new THREE.TorusGeometry(0.21, 0.032, 6, 12, Math.PI * 0.92));
  sickleBladeArcGeo.scale(1.0, 0.72, 0.45);
  const sickleBladeArc = new THREE.Mesh(sickleBladeArcGeo, brightSilverMat);
  sickleBladeArc.position.set(-0.18, 0.0, 0.43);
  sickleBladeArc.rotation.set(Math.PI / 2, 0, -0.35);
  sickleBladeArc.castShadow = true;
  sickleGroup.add(sickleBladeArc);

  const sickleBladeSpineGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.022, 0.055));
  const sickleBladeSpine = new THREE.Mesh(sickleBladeSpineGeo, metalMat);
  sickleBladeSpine.position.set(-0.07, 0.0, 0.39);
  sickleBladeSpine.rotation.y = 0.25;
  sickleGroup.add(sickleBladeSpine);

  // 6. レーザーエミッター (laser_beam): 令和向けクリーン採掘ビーム
  // rightArm.rotation.x = -1.45 時にビームが正面(+Z)へ伸びるよう X軸 +90°回転して配置
  const laserGroup = new THREE.Group();
  laserGroup.visible = false;
  laserGroup.rotation.x = Math.PI / 2;
  root.add(laserGroup);

  const laserBodyGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.11, 0.34));
  const laserBody = new THREE.Mesh(laserBodyGeo, techWhiteMat);
  laserBody.position.set(0, 0, 0.12);
  laserBody.castShadow = true;
  laserGroup.add(laserBody);

  const laserRailGeo = trackGeo(new THREE.BoxGeometry(0.13, 0.045, 0.24));
  const laserRail = new THREE.Mesh(laserRailGeo, techAccentMat);
  laserRail.position.set(0, 0.035, 0.14);
  laserGroup.add(laserRail);

  const laserNozzleGeo = trackGeo(new THREE.CylinderGeometry(0.034, 0.048, 0.11, 8));
  laserNozzleGeo.rotateX(Math.PI / 2);
  const laserNozzle = new THREE.Mesh(laserNozzleGeo, techAccentMat);
  laserNozzle.position.set(0, 0, 0.32);
  laserGroup.add(laserNozzle);

  const laserRingGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.03, 10));
  laserRingGeo.rotateX(Math.PI / 2);
  const laserRing = new THREE.Mesh(laserRingGeo, laserCoreMat);
  laserRing.position.set(0, 0, 0.37);
  laserGroup.add(laserRing);

  // ノズル先端を原点とし、+Z方向へ長さ1.0のビームを配置（setBeamLength で scale.z を変更）
  const beamPivot = new THREE.Group();
  beamPivot.position.set(0, 0, 0.37);
  laserGroup.add(beamPivot);

  const coreBeamGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 1.0, 8));
  coreBeamGeo.rotateX(Math.PI / 2);
  coreBeamGeo.translate(0, 0, 0.5);
  const coreBeam = new THREE.Mesh(coreBeamGeo, laserCoreMat);
  beamPivot.add(coreBeam);

  const outerBeamGeo = trackGeo(new THREE.CylinderGeometry(0.062, 0.072, 1.0, 10));
  outerBeamGeo.rotateX(Math.PI / 2);
  outerBeamGeo.translate(0, 0, 0.5);
  const outerBeam = new THREE.Mesh(outerBeamGeo, laserOuterMat);
  beamPivot.add(outerBeam);

  let currentVisible: ToolActionKind = 'none';
  let currentBeamLength = 1.2;

  const setVisibleTool = (kind: ToolActionKind): void => {
    if (currentVisible === kind) return;
    currentVisible = kind;
    axeGroup.visible = kind === 'axe_chop';
    spearGroup.visible = kind === 'spear_hunt';
    pickaxeGroup.visible = kind === 'pickaxe_mine';
    rodGroup.visible = kind === 'fishing_rod';
    sickleGroup.visible = kind === 'sickle_harvest';
    laserGroup.visible = kind === 'laser_beam';
  };

  const setThrustOffset = (z: number): void => {
    root.position.z = HAND_SOCKET_Z + z;
    // 腕を前に伸ばした状態で root.position.z が上方向へ逃げる分を打ち消し、腕軸前方へ突き出す
    spearGroup.position.set(0, -z, -z);
    laserGroup.position.set(0, -z, -z);
  };

  const setBeamLength = (length: number): void => {
    const safeLen = Number.isFinite(length) ? Math.max(0.3, Math.min(3.0, length)) : 1.2;
    if (Math.abs(safeLen - currentBeamLength) < 0.002) return;
    currentBeamLength = safeLen;
    beamPivot.scale.set(1, 1, safeLen);
  };

  beamPivot.scale.set(1, 1, currentBeamLength);

  return {
    root,
    setVisibleTool,
    setThrustOffset,
    setBeamLength,
  };
}

/** ツールアクションのヒット瞬間に前面へ閃く斬撃・衝撃エフェクトリグ（ゼロGC） */
export interface SlashEffectRig {
  root: THREE.Group;
  trigger: (facingAngle: number, colorHex?: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

/**
 * 2Dスプライトおよび3Dキャラの手前（renderOrder=9, depthTest=false）に
 * 鮮やかな三日月スラッシュ＋白金ヒットバーストを描画する軽量エフェクトリグを生成する。
 */
export function createSlashEffectRig(): SlashEffectRig {
  const root = new THREE.Group();
  root.visible = false;

  const arcPivot = new THREE.Group();
  arcPivot.position.set(0, 0.68, 0.26);
  arcPivot.rotation.set(0.24, 0, -0.22);
  root.add(arcPivot);

  const arcGeo = new THREE.RingGeometry(0.32, 0.56, 16, 1, -Math.PI * 0.42, Math.PI * 0.84);
  arcGeo.rotateX(-Math.PI / 2);
  arcGeo.rotateY(-Math.PI / 2);
  const arcMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const arcMesh = new THREE.Mesh(arcGeo, arcMat);
  arcMesh.renderOrder = 9;
  arcPivot.add(arcMesh);

  const burstGroup = new THREE.Group();
  burstGroup.position.set(0, 0.70, 0.68);
  root.add(burstGroup);

  const burstMat = new THREE.MeshBasicMaterial({
    color: 0xfff2b2,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });

  const coreGeo = new THREE.OctahedronGeometry(0.11, 0);
  const coreMesh = new THREE.Mesh(coreGeo, burstMat);
  coreMesh.renderOrder = 9;
  burstGroup.add(coreMesh);

  const rayGeo = new THREE.PlaneGeometry(0.46, 0.085);
  const rayA = new THREE.Mesh(rayGeo, burstMat);
  rayA.renderOrder = 9;
  const rayB = new THREE.Mesh(rayGeo, burstMat);
  rayB.rotation.z = Math.PI * 0.5;
  rayB.renderOrder = 9;
  const rayC = new THREE.Mesh(rayGeo, burstMat);
  rayC.rotation.y = Math.PI * 0.5;
  rayC.rotation.z = Math.PI * 0.25;
  rayC.renderOrder = 9;
  burstGroup.add(rayA, rayB, rayC);

  const SLASH_DURATION = 0.17;
  let active = false;
  let elapsed = 0;

  const trigger = (facingAngle: number, colorHex = 0xffffff): void => {
    active = true;
    elapsed = 0;
    root.visible = true;
    root.rotation.y = facingAngle;
    arcMat.color.setHex(colorHex);
    arcMat.opacity = 0.96;
    burstMat.opacity = 1.0;
    arcPivot.scale.setScalar(0.65);
    arcPivot.rotation.y = -0.45;
    burstGroup.scale.setScalar(0.6);
    burstGroup.rotation.z = (facingAngle * 1.7) % Math.PI;
  };

  const update = (dt: number): void => {
    if (!active) return;
    elapsed += dt;
    const t = elapsed / SLASH_DURATION;
    if (t >= 1) {
      active = false;
      root.visible = false;
      arcMat.opacity = 0;
      burstMat.opacity = 0;
      return;
    }

    const ease = 1 - (1 - t) * (1 - t);
    const arcScale = 0.65 + ease * 0.70;
    arcPivot.scale.setScalar(arcScale);
    arcPivot.rotation.y = -0.45 + ease * 0.95;
    arcMat.opacity = (1 - t) * (1 - t * 0.35) * 0.96;

    const burstScale = t < 0.35 ? 0.6 + (t / 0.35) * 0.72 : 1.32 - ((t - 0.35) / 0.65) * 0.85;
    burstGroup.scale.setScalar(Math.max(0.05, burstScale));
    burstGroup.rotation.z += dt * 7.5;
    burstMat.opacity = Math.max(0, 1 - t * 1.12);
  };

  const dispose = (): void => {
    active = false;
    root.visible = false;
    arcGeo.dispose();
    coreGeo.dispose();
    rayGeo.dispose();
    arcMat.dispose();
    burstMat.dispose();
    root.clear();
  };

  return {
    root,
    trigger,
    update,
    dispose,
  };
}

/**
 * 伐採・狩猟・採掘・釣り・収穫・レーザー採掘などのツールアクションの周期アニメーションと
 * ヒットタイミング判定をゼロアロケーションで制御するコントローラ。
 */
export class ToolActionController {
  private activeKind: ToolActionKind = 'none';
  private lingerTool: ToolActionKind = 'none';
  private lingerTimer = 0;
  private targetX = 0;
  private targetZ = 0;
  private phase = 0;
  private speedMult = 1.0;
  private hitFiredInCycle = false;

  private readonly poseOut: ToolPoseOutput = {
    active: false,
    visibleTool: 'none',
    hitTriggered: false,
    desiredFacingAngle: null,
    rightArmRotX: 0,
    rightArmRotZ: 0,
    torsoTwistY: 0,
    bodyLeanX: 0,
    toolOffsetZ: 0,
  };

  /** ツール使用対象を設定（同一種別の継続中ならスイング位相を維持） */
  public setTarget(kind: ToolActionKind, targetX: number, targetZ: number): void {
    if (kind === 'none') {
      this.clearTarget();
      return;
    }
    this.targetX = targetX;
    this.targetZ = targetZ;
    this.lingerTimer = 0;
    this.lingerTool = kind;

    if (this.activeKind !== kind) {
      this.activeKind = kind;
      this.phase = 0;
      this.hitFiredInCycle = false;
    }
  }

  /** 対象を解除（0.22秒の余韻表示後にツールを収納） */
  public clearTarget(): void {
    if (this.activeKind !== 'none') {
      this.lingerTool = this.activeKind;
      this.lingerTimer = LINGER_DURATION;
      this.activeKind = 'none';
    }
  }

  public getActiveKind(): ToolActionKind {
    return this.activeKind;
  }

  /** 現在のツールアクション進行位相（0..1）。非アクティブ時は -1 を返す */
  public getPhase(): number {
    return this.activeKind !== 'none' ? this.phase : -1;
  }

  /** ツールスイング速度倍率を設定（0.5〜3.0 にクランプ） */
  public setSpeedMultiplier(mult: number): void {
    const safe = Number.isFinite(mult) ? mult : 1.0;
    this.speedMult = Math.max(0.5, Math.min(3.0, safe));
  }

  /** 毎フレーム更新（戻り値は内部インスタンスを再利用） */
  public update(dt: number, actorX: number, actorZ: number): ToolPoseOutput {
    const out = this.poseOut;
    out.hitTriggered = false;

    if (this.activeKind === 'none') {
      out.active = false;
      out.desiredFacingAngle = null;
      out.rightArmRotX = 0;
      out.rightArmRotZ = 0;
      out.torsoTwistY = 0;
      out.bodyLeanX = 0;
      out.toolOffsetZ = 0;

      if (this.lingerTimer > 0) {
        this.lingerTimer = Math.max(0, this.lingerTimer - dt);
        if (this.lingerTimer > 0) {
          out.visibleTool = this.lingerTool;
          return out;
        }
      }
      this.lingerTool = 'none';
      out.visibleTool = 'none';
      return out;
    }

    const kind = this.activeKind;
    const profile = TOOL_ACTION_PROFILES[kind];
    const prevPhase = this.phase;
    this.phase += (dt * this.speedMult) / profile.cycleDuration;

    if (this.phase >= 1) {
      if (!this.hitFiredInCycle && prevPhase < profile.hitNormalizedTime) {
        out.hitTriggered = true;
      }
      this.phase = this.phase % 1;
      this.hitFiredInCycle = false;
    }
    if (!this.hitFiredInCycle && this.phase >= profile.hitNormalizedTime) {
      out.hitTriggered = true;
      this.hitFiredInCycle = true;
    }

    const dx = this.targetX - actorX;
    const dz = this.targetZ - actorZ;
    out.desiredFacingAngle = dx * dx + dz * dz > 0.0001 ? Math.atan2(dx, dz) : null;
    out.active = true;
    out.visibleTool = kind;

    const t = this.phase;

    if (kind === 'axe_chop' || kind === 'pickaxe_mine') {
      if (t < 0.28) {
        const u = smoothstep01(t / 0.28);
        out.rightArmRotX = lerp(-1.2, -2.4, u);
        out.torsoTwistY = lerp(-0.15, -0.35, u);
        out.bodyLeanX = lerp(-0.04, -0.1, u);
      } else if (t < 0.62) {
        const p = (t - 0.28) / 0.34;
        const u = Math.pow(p, 1.3);
        out.rightArmRotX = lerp(-2.4, 0.9, u);
        out.torsoTwistY = lerp(-0.35, 0.32, u);
        out.bodyLeanX = lerp(-0.1, 0.2, u);
      } else {
        const u = smoothstep01((t - 0.62) / 0.38);
        out.rightArmRotX = lerp(0.9, -1.2, u);
        out.torsoTwistY = lerp(0.32, -0.15, u);
        out.bodyLeanX = lerp(0.2, -0.04, u);
      }
      out.rightArmRotZ = -0.18;
      out.toolOffsetZ = 0;
    } else if (kind === 'spear_hunt') {
      if (t < 0.3) {
        const u = smoothstep01(t / 0.3);
        out.rightArmRotX = lerp(-1.42, -1.35, u);
        out.toolOffsetZ = lerp(0, -0.22, u);
        out.torsoTwistY = lerp(0.08, 0.28, u);
        out.bodyLeanX = lerp(0.04, -0.06, u);
      } else if (t < 0.54) {
        const p = (t - 0.3) / 0.24;
        const u = 1 - Math.pow(1 - p, 2.2);
        out.rightArmRotX = lerp(-1.35, -1.55, u);
        out.toolOffsetZ = lerp(-0.22, 0.46, u);
        out.torsoTwistY = lerp(0.28, -0.22, u);
        out.bodyLeanX = lerp(-0.06, 0.26, u);
      } else {
        const u = smoothstep01((t - 0.54) / 0.46);
        out.rightArmRotX = lerp(-1.55, -1.42, u);
        out.toolOffsetZ = lerp(0.46, 0, u);
        out.torsoTwistY = lerp(-0.22, 0.08, u);
        out.bodyLeanX = lerp(0.26, 0.04, u);
      }
      out.rightArmRotZ = -0.08;
    } else if (kind === 'sickle_harvest') {
      // 鎌の素早い横薙ぎ収穫モーション
      if (t < 0.26) {
        const u = smoothstep01(t / 0.26);
        out.rightArmRotX = lerp(-0.92, -1.42, u);
        out.rightArmRotZ = lerp(-0.18, -0.78, u);
        out.torsoTwistY = lerp(0.08, -0.36, u);
        out.bodyLeanX = lerp(0.04, -0.05, u);
      } else if (t < 0.60) {
        const p = (t - 0.26) / 0.34;
        const u = 1 - Math.pow(1 - p, 1.8);
        out.rightArmRotX = lerp(-1.42, -0.52, u);
        out.rightArmRotZ = lerp(-0.78, 0.54, u);
        out.torsoTwistY = lerp(-0.36, 0.38, u);
        out.bodyLeanX = lerp(-0.05, 0.18, u);
      } else {
        const u = smoothstep01((t - 0.60) / 0.40);
        out.rightArmRotX = lerp(-0.52, -0.92, u);
        out.rightArmRotZ = lerp(0.54, -0.18, u);
        out.torsoTwistY = lerp(0.38, 0.08, u);
        out.bodyLeanX = lerp(0.18, 0.04, u);
      }
      out.toolOffsetZ = 0;
    } else if (kind === 'laser_beam') {
      // 腕を正面(-1.45)に構え、ヒット瞬間の微細なパルス＆リコイルを付与
      const pulse = Math.sin(t * Math.PI * 2);
      const recoil = t >= 0.48 && t < 0.72 ? Math.sin(((t - 0.48) / 0.24) * Math.PI) : 0;
      out.rightArmRotX = -1.45 - recoil * 0.08 + pulse * 0.025;
      out.rightArmRotZ = -0.06;
      out.torsoTwistY = -0.10 + pulse * 0.025;
      out.bodyLeanX = 0.06 - recoil * 0.04;
      out.toolOffsetZ = -recoil * 0.06;
    } else {
      // fishing_rod: 穏やかな竿振りと引き上げ
      const wave = Math.sin(t * Math.PI * 2);
      out.rightArmRotX = -1.18 + wave * 0.22;
      out.rightArmRotZ = -0.1;
      out.torsoTwistY = wave * 0.08;
      out.bodyLeanX = wave * 0.05;
      out.toolOffsetZ = 0;
    }

    return out;
  }
}
