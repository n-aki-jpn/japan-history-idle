import * as THREE from 'three';
import type { EraConfig } from '../types/game';

export type WeatherKind = 'sunny' | 'sakura' | 'sunset' | 'rain' | 'aurora';

export interface WeatherBuffs {
  incomeMult: number;
  playerSpeedMult: number;
  swingSpeedMult: number;
  regrowMult: number;
  rushChargeMult: number;
  critBonus: number;
}

export interface WeatherHudSnapshot {
  active: boolean;
  kind: WeatherKind;
  badgeText: string;
  remainingSec: number;
}

interface WeatherVisualSpec {
  skyHex: number;
  sunHex: number;
  sunIntensity: number;
  fogDensity: number;
  particleHex: number;
  particleOpacity: number;
  badgeLabel: string;
  toastText: string;
  buffs: WeatherBuffs;
}

const WEATHER_ORDER: readonly Exclude<WeatherKind, 'sunny'>[] = ['sakura', 'sunset', 'rain', 'aurora'];
const PARTICLE_COUNT = 48;
const EVENT_DURATION_SEC = 28.0;
const FADE_SEC = 1.8;
const AREA_SPAN = 36.0;
const HALF_SPAN = AREA_SPAN * 0.5;
const HEIGHT_SPAN = 14.5;

const WEATHER_SPECS: Record<Exclude<WeatherKind, 'sunny'>, WeatherVisualSpec> = {
  sakura: {
    skyHex: 0xffe4f0,
    sunHex: 0xfff3f6,
    sunIntensity: 1.44,
    fogDensity: 0.0024,
    particleHex: 0xffb7d5,
    particleOpacity: 0.9,
    badgeLabel: '🌸 桜吹雪 速度+25%',
    toastText: '🌸 天候変化「桜吹雪」！移動＆作業速度 +25%！',
    buffs: {
      incomeMult: 1,
      playerSpeedMult: 1.25,
      swingSpeedMult: 1.25,
      regrowMult: 1,
      rushChargeMult: 1.2,
      critBonus: 0,
    },
  },
  sunset: {
    skyHex: 0xffa65c,
    sunHex: 0xffd08a,
    sunIntensity: 1.55,
    fogDensity: 0.0026,
    particleHex: 0xffe37a,
    particleOpacity: 0.88,
    badgeLabel: '🌅 黄金の夕焼け 収益×1.5',
    toastText: '🌅 天候変化「黄金の夕焼け」！全通貨の収益が 1.5倍！',
    buffs: {
      incomeMult: 1.5,
      playerSpeedMult: 1,
      swingSpeedMult: 1,
      regrowMult: 1,
      rushChargeMult: 1.3,
      critBonus: 0,
    },
  },
  rain: {
    skyHex: 0x5c9ec2,
    sunHex: 0xdcf2ff,
    sunIntensity: 1.15,
    fogDensity: 0.0036,
    particleHex: 0xcdf6ff,
    particleOpacity: 0.82,
    badgeLabel: '🌧️ 恵みの雨 再生×2.5',
    toastText: '🌧️ 天候変化「恵みの雨」！資源の回復・再生速度が 2.5倍！',
    buffs: {
      incomeMult: 1,
      playerSpeedMult: 1,
      swingSpeedMult: 1,
      regrowMult: 2.5,
      rushChargeMult: 1.15,
      critBonus: 0,
    },
  },
  aurora: {
    skyHex: 0x263f78,
    sunHex: 0xb4e8ff,
    sunIntensity: 1.22,
    fogDensity: 0.0032,
    particleHex: 0x66ffe0,
    particleOpacity: 0.86,
    badgeLabel: '🌌 オーロラ 会心+20%',
    toastText: '🌌 天候変化「オーロラの奇跡」！会心率 +20% ＆ 収益 +25%！',
    buffs: {
      incomeMult: 1.25,
      playerSpeedMult: 1.15,
      swingSpeedMult: 1.15,
      regrowMult: 1,
      rushChargeMult: 1.35,
      critBonus: 0.2,
    },
  },
};

const SUNNY_BUFFS: WeatherBuffs = {
  incomeMult: 1,
  playerSpeedMult: 1,
  swingSpeedMult: 1,
  regrowMult: 1,
  rushChargeMult: 1,
  critBonus: 0,
};

function positiveMod(val: number, mod: number): number {
  const r = val % mod;
  return r < 0 ? r + mod : r;
}

/**
 * 全4時代対応「天の恵み：ダイナミック3D天候イベント」システム
 * - 桜吹雪・黄金の夕焼け・恵みの雨・オーロラの4種が定期的に発生し、3D背景色・太陽光・フォグ・48個の立体パーティクルが滑らかに変化する
 * - フレーム中の新規アロケーションゼロで 60fps を維持し、dispose() で全リソースを破棄する
 */
export class WeatherEventSystem {
  public readonly group = new THREE.Group();

  private readonly baseSkyColor: THREE.Color;
  private readonly targetSkyColor: THREE.Color;
  private readonly curSkyColor: THREE.Color;
  private readonly baseSunColor = new THREE.Color(0xfff8e6);
  private readonly targetSunColor = new THREE.Color(0xfff8e6);
  private readonly curSunColor = new THREE.Color(0xfff8e6);
  private readonly baseFogDensity = 0.0022;
  private readonly baseSunIntensity = 1.38;

  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMat: THREE.MeshBasicMaterial;
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly seedX = new Float32Array(PARTICLE_COUNT);
  private readonly seedY = new Float32Array(PARTICLE_COUNT);
  private readonly seedZ = new Float32Array(PARTICLE_COUNT);
  private readonly seedPhase = new Float32Array(PARTICLE_COUNT);
  private readonly seedScale = new Float32Array(PARTICLE_COUNT);

  private readonly dummyObj = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  private currentKind: WeatherKind = 'sunny';
  private activeVisualKind: Exclude<WeatherKind, 'sunny'> = 'sakura';
  private lastTriggeredIdx = -1;
  private remainingSec = 0;
  private cooldownSec = 50;
  private blend = 0;
  private prevVisible = false;

  private readonly hudScratch: WeatherHudSnapshot = {
    active: false,
    kind: 'sunny',
    badgeText: '',
    remainingSec: 0,
  };
  private readonly updateOutScratch = { startedNow: false, label: '' };

  constructor(era: EraConfig) {
    this.baseSkyColor = new THREE.Color(era.skyColor);
    this.targetSkyColor = new THREE.Color(era.skyColor);
    this.curSkyColor = new THREE.Color(era.skyColor);
    this.cooldownSec = 50;

    this.particleGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    this.particleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(this.particleGeo, this.particleMat, PARTICLE_COUNT);
    this.particleMesh.frustumCulled = false;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.seedX[i] = Math.random() * AREA_SPAN;
      this.seedY[i] = Math.random() * HEIGHT_SPAN;
      this.seedZ[i] = Math.random() * AREA_SPAN;
      this.seedPhase[i] = Math.random() * Math.PI * 2;
      this.seedScale[i] = 0.72 + Math.random() * 0.56;
      this.particleMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.particleMesh);
  }

  /** デバッグメニュー用：次の天候イベントを即座に起動 */
  public forceTriggerNext(): string {
    return this.startNextWeather();
  }

  public getActiveBuffs(): WeatherBuffs {
    if (this.currentKind === 'sunny') return SUNNY_BUFFS;
    return WEATHER_SPECS[this.currentKind].buffs;
  }

  public getHudSnapshot(): WeatherHudSnapshot {
    const out = this.hudScratch;
    if (this.currentKind === 'sunny') {
      out.active = false;
      out.kind = 'sunny';
      out.badgeText = '';
      out.remainingSec = 0;
    } else {
      out.active = true;
      out.kind = this.currentKind;
      out.badgeText = WEATHER_SPECS[this.currentKind].badgeLabel;
      out.remainingSec = Math.max(1, Math.ceil(this.remainingSec));
    }
    return out;
  }

  public update(
    dt: number,
    elapsedSec: number,
    playerX: number,
    playerZ: number,
    scene: THREE.Scene,
    sunLight: THREE.DirectionalLight
  ): { startedNow: boolean; label: string } {
    const out = this.updateOutScratch;
    out.startedNow = false;
    out.label = '';

    if (this.currentKind === 'sunny') {
      this.cooldownSec -= dt;
      if (this.cooldownSec <= 0) {
        out.startedNow = true;
        out.label = this.startNextWeather();
      } else if (this.blend > 0) {
        this.blend = Math.max(0, this.blend - dt / FADE_SEC);
      }
    } else {
      this.remainingSec -= dt;
      if (this.remainingSec <= 0) {
        this.currentKind = 'sunny';
        this.remainingSec = 0;
        this.cooldownSec = 72 + Math.random() * 26;
      } else {
        this.blend = Math.min(1, this.blend + dt / FADE_SEC);
      }
    }

    const spec = WEATHER_SPECS[this.activeVisualKind];

    // 環境光・空・フォグの補間更新（フレーム中 new ゼロ）
    if (this.blend > 0.001) {
      this.curSkyColor.copy(this.baseSkyColor).lerp(this.targetSkyColor, this.blend);
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(this.curSkyColor);
      }
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(this.curSkyColor);
        scene.fog.density = THREE.MathUtils.lerp(this.baseFogDensity, spec.fogDensity, this.blend);
      }
      this.curSunColor.copy(this.baseSunColor).lerp(this.targetSunColor, this.blend);
      sunLight.color.copy(this.curSunColor);
      sunLight.intensity = THREE.MathUtils.lerp(this.baseSunIntensity, spec.sunIntensity, this.blend);
    } else if (this.prevVisible) {
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(this.baseSkyColor);
      }
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(this.baseSkyColor);
        scene.fog.density = this.baseFogDensity;
      }
      sunLight.color.copy(this.baseSunColor);
      sunLight.intensity = this.baseSunIntensity;
    }

    // 48粒の立体天候パーティクル更新（プレイヤー周辺にラップ配置）
    if (this.blend > 0.01) {
      this.prevVisible = true;
      this.particleMat.opacity = spec.particleOpacity * this.blend;

      const kind = this.activeVisualKind;
      const fallSpeed = kind === 'rain' ? 14.5 : kind === 'sakura' ? 1.9 : kind === 'aurora' ? -0.8 : -0.55;
      const windX = kind === 'rain' ? 2.4 : kind === 'sakura' ? 1.85 : 0.45;
      const windZ = kind === 'rain' ? 1.1 : kind === 'sakura' ? 1.15 : 0.25;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const sx = this.seedX[i] ?? 0;
        const sy = this.seedY[i] ?? 0;
        const sz = this.seedZ[i] ?? 0;
        const ph = this.seedPhase[i] ?? 0;
        const sc = this.seedScale[i] ?? 1;

        const wx =
          playerX -
          HALF_SPAN +
          positiveMod(sx + elapsedSec * windX + Math.sin(elapsedSec * 1.4 + ph) * 0.7, AREA_SPAN);
        const wy = 0.5 + positiveMod(sy - elapsedSec * fallSpeed, HEIGHT_SPAN);
        const wz =
          playerZ -
          HALF_SPAN +
          positiveMod(sz + elapsedSec * windZ + Math.cos(elapsedSec * 1.2 + ph) * 0.7, AREA_SPAN);

        this.dummyObj.position.set(wx, wy, wz);
        if (kind === 'rain') {
          this.dummyObj.rotation.set(0.12, 0, -0.22);
          this.dummyObj.scale.set(0.35 * sc, 4.2 * sc, 0.35 * sc);
        } else if (kind === 'aurora') {
          this.dummyObj.rotation.set(0, elapsedSec * 1.1 + ph, Math.sin(elapsedSec * 2 + ph) * 0.15);
          this.dummyObj.scale.set(0.9 * sc, 3.4 * sc, 0.9 * sc);
        } else if (kind === 'sakura') {
          this.dummyObj.rotation.set(elapsedSec * 2.4 + ph, elapsedSec * 1.8 + ph, elapsedSec * 2.1);
          this.dummyObj.scale.set(1.25 * sc, 0.25 * sc, 0.95 * sc);
        } else {
          // sunset: 黄金の光塵
          this.dummyObj.rotation.set(elapsedSec * 1.4 + ph, elapsedSec * 2.0, ph);
          const pulse = 0.8 + Math.sin(elapsedSec * 3.5 + ph) * 0.35;
          this.dummyObj.scale.setScalar(1.05 * sc * pulse);
        }
        this.dummyObj.updateMatrix();
        this.particleMesh.setMatrixAt(i, this.dummyObj.matrix);
      }
      this.particleMesh.instanceMatrix.needsUpdate = true;
    } else if (this.prevVisible) {
      this.prevVisible = false;
      this.particleMat.opacity = 0;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        this.particleMesh.setMatrixAt(i, this.hiddenMatrix);
      }
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    return out;
  }

  private startNextWeather(): string {
    let nextIdx = Math.floor(Math.random() * WEATHER_ORDER.length);
    if (nextIdx === this.lastTriggeredIdx) {
      nextIdx = (nextIdx + 1) % WEATHER_ORDER.length;
    }
    this.lastTriggeredIdx = nextIdx;
    const chosen = WEATHER_ORDER[nextIdx] ?? 'sakura';

    this.currentKind = chosen;
    this.activeVisualKind = chosen;
    this.remainingSec = EVENT_DURATION_SEC;

    const spec = WEATHER_SPECS[chosen];
    this.targetSkyColor.setHex(spec.skyHex);
    this.targetSunColor.setHex(spec.sunHex);
    this.particleMat.color.setHex(spec.particleHex);
    return spec.toastText;
  }

  /** 時代進化時の完全リソース破棄 */
  public dispose(): void {
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.particleMesh.dispose();
    this.group.clear();
  }
}
