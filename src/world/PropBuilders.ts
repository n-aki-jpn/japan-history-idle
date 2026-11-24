import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { TILE_SIZE } from '../data/eras';
import type { EraConfig, ManagerConfig, PlotConfig, StarterTileKind } from '../types/game';

/**
 * 時代別プロシージャル3Dローポリ生成モジュール。
 * 時代ごとに「初期島・施設・偉人・作物」を100%別アセットとして生成し、
 * 生成した Geometry / Material / Texture は PropContext 経由で追跡して一括 dispose() できる。
 */

export interface Spinner {
  obj: THREE.Object3D;
  axis: 'x' | 'y' | 'z';
  speed: number;
}

export interface Swinger {
  obj: THREE.Object3D;
  mode: 'rot' | 'pos';
  axis: 'x' | 'y' | 'z';
  freq: number;
  amp: number;
  phase: number;
  base: number;
}

export interface PropContext {
  palette: ToonMaterialPalette;
  era: EraConfig;
  geoCache: Map<string, THREE.BufferGeometry>;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  textures: THREE.Texture[];
  spinners: Spinner[];
  swingers: Swinger[];
}

export interface StarterResult {
  hub?: THREE.Group;
  flame?: THREE.Mesh;
}

export interface LabelHandle {
  sprite: THREE.Sprite;
  setText: (text: string) => void;
}

// ---------------------------------------------------------------------------
// 共通ヘルパー（ジオメトリはキー単位でキャッシュ共有して生成数を抑える）
// ---------------------------------------------------------------------------
function geo<T extends THREE.BufferGeometry>(ctx: PropContext, key: string, make: () => T): T {
  const hit = ctx.geoCache.get(key);
  if (hit) return hit as T;
  const g = make();
  ctx.geometries.push(g);
  ctx.geoCache.set(key, g);
  return g;
}

function toon(ctx: PropContext, key: string, color: number, emissive?: number, ei = 0): THREE.MeshToonMaterial {
  return ctx.palette.toon(key, color, emissive, ei);
}

function glow(ctx: PropContext, key: string, color: number, opacity = 1): THREE.MeshBasicMaterial {
  return ctx.palette.basic(key, opacity < 1 ? { color, transparent: true, opacity } : { color });
}

function box(
  ctx: PropContext, parent: THREE.Object3D, mat: THREE.Material,
  w: number, h: number, d: number, x: number, y: number, z: number, shadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(geo(ctx, 'ubox', () => new THREE.BoxGeometry(1, 1, 1)), mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  parent.add(m);
  return m;
}

function cyl(
  ctx: PropContext, parent: THREE.Object3D, mat: THREE.Material,
  rTop: number, rBot: number, h: number, x: number, y: number, z: number, seg = 10, shadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(
    geo(ctx, `cyl_${rTop}_${rBot}_${h}_${seg}`, () => new THREE.CylinderGeometry(rTop, rBot, h, seg)),
    mat
  );
  m.position.set(x, y, z);
  m.castShadow = shadow;
  parent.add(m);
  return m;
}

function cone(
  ctx: PropContext, parent: THREE.Object3D, mat: THREE.Material,
  r: number, h: number, seg: number, x: number, y: number, z: number, rotY = 0
): THREE.Mesh {
  const m = new THREE.Mesh(
    geo(ctx, `cone_${r}_${h}_${seg}_${rotY}`, () => {
      const g = new THREE.ConeGeometry(r, h, seg);
      g.rotateY(rotY);
      return g;
    }),
    mat
  );
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function sph(
  ctx: PropContext, parent: THREE.Object3D, mat: THREE.Material,
  r: number, x: number, y: number, z: number, shadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(geo(ctx, 'usph', () => new THREE.SphereGeometry(1, 14, 12)), mat);
  m.scale.setScalar(r);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  parent.add(m);
  return m;
}

function torus(
  ctx: PropContext, parent: THREE.Object3D, mat: THREE.Material,
  r: number, tube: number, x: number, y: number, z: number, flat = true
): THREE.Mesh {
  const m = new THREE.Mesh(
    geo(ctx, `tor_${r}_${tube}_${flat}`, () => {
      const g = new THREE.TorusGeometry(r, tube, 8, 28);
      if (flat) g.rotateX(Math.PI / 2);
      return g;
    }),
    mat
  );
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function spin(ctx: PropContext, obj: THREE.Object3D, axis: 'x' | 'y' | 'z', speed: number): void {
  ctx.spinners.push({ obj, axis, speed });
}

function swing(
  ctx: PropContext, obj: THREE.Object3D, mode: 'rot' | 'pos', axis: 'x' | 'y' | 'z',
  freq: number, amp: number, phase = 0
): void {
  const base = mode === 'rot' ? obj.rotation[axis] : obj.position[axis];
  ctx.swingers.push({ obj, mode, axis, freq, amp, phase, base });
}

/** 文字入りの吹き出しラベル（Canvasテクスチャ）を生成。テクスチャ・マテリアルは ctx に追跡される */
export function createLabel(ctx: PropContext, text: string, borderColor: string, width = 300): LabelHandle {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 76;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  ctx.textures.push(tex);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  ctx.materials.push(mat);
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 11;

  const draw = (t: string): void => {
    const c = canvas.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, width, 76);
    c.fillStyle = 'rgba(20, 30, 36, 0.86)';
    c.strokeStyle = borderColor;
    c.lineWidth = 4;
    c.beginPath();
    c.roundRect(8, 8, width - 16, 60, 28);
    c.fill();
    c.stroke();
    // 長い名前は幅に合わせて自動縮小
    let size = 27;
    c.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
    const measured = c.measureText(t).width;
    if (measured > width - 40) {
      size = Math.max(14, Math.floor((size * (width - 40)) / measured));
      c.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
    }
    c.fillStyle = '#ffffff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(t, width / 2, 39);
    tex.needsUpdate = true;
  };
  draw(text);
  return { sprite, setText: draw };
}

// ---------------------------------------------------------------------------
// 作物（時代ごとに「稲穂 → 反物 → 生糸クレート → データキューブ」へ完全刷新）
// ---------------------------------------------------------------------------
export function createCropClump(ctx: PropContext): THREE.Group {
  const g = new THREE.Group();
  switch (ctx.era.id) {
    case 'jomon': {
      const leafMat = toon(ctx, 'rice_leaf_green', 0x68b836);
      const goldMat = toon(ctx, 'rice_stalk_gold', 0xeec643, 0x4d3800, 0.1);
      const leaf = cone(ctx, g, leafMat, 0.11, 0.56, 6, 0, 0.22, 0);
      leaf.scale.set(1.1, 0.75, 1.1);
      for (let s = -1; s <= 1; s++) {
        const stalk = cone(ctx, g, goldMat, 0.11, 0.56, 6, s * 0.08, 0.28, (s % 2) * 0.05);
        stalk.rotation.z = s * 0.18;
        const ear = sph(ctx, g, goldMat, 0.1, s * 0.13, 0.52, 0.04);
        ear.scale.set(0.12, 0.085, 0.085);
      }
      break;
    }
    case 'edo': {
      const crate = toon(ctx, 'edo_crate', 0x9b6a3a);
      const indigo = toon(ctx, 'edo_cloth_indigo', 0x2e4a8a);
      const tea = toon(ctx, 'edo_cloth_green', 0x6aa84f);
      box(ctx, g, crate, 0.46, 0.2, 0.46, 0, 0.12, 0);
      cyl(ctx, g, indigo, 0.1, 0.1, 0.34, -0.1, 0.4, 0, 10);
      cyl(ctx, g, tea, 0.09, 0.09, 0.3, 0.12, 0.38, 0.04, 10);
      break;
    }
    case 'meiji': {
      const crate = toon(ctx, 'meiji_crate', 0xf2ead3);
      const spool = toon(ctx, 'meiji_spool', 0xffffff);
      const label = toon(ctx, 'meiji_label', 0xc0392b);
      box(ctx, g, crate, 0.46, 0.28, 0.46, 0, 0.16, 0);
      cyl(ctx, g, spool, 0.13, 0.13, 0.2, 0, 0.42, 0, 12);
      box(ctx, g, label, 0.2, 0.08, 0.02, 0, 0.18, 0.24, false);
      break;
    }
    case 'reiwa': {
      const base = toon(ctx, 'reiwa_cube_base', 0x1c2733);
      const cube = toon(ctx, 'reiwa_data_cube', 0x38e8ff, 0x38e8ff, 0.85);
      cyl(ctx, g, base, 0.24, 0.28, 0.1, 0, 0.08, 0, 12);
      const c = box(ctx, g, cube, 0.3, 0.3, 0.3, 0, 0.5, 0);
      c.rotation.set(0.5, 0.6, 0);
      break;
    }
  }
  return g;
}

/** 収穫場の足元（水田の水面／石畳／レンガ床／ハイテク床） */
export function createCropFloor(ctx: PropContext, parent: THREE.Object3D): void {
  const size = TILE_SIZE * 0.84;
  switch (ctx.era.id) {
    case 'jomon':
      box(ctx, parent, glow(ctx, 'paddy_water', 0x62c8e8, 0.72), size, 0.03, size, 0, 0.02, 0, false);
      break;
    case 'edo':
      box(ctx, parent, toon(ctx, 'edo_floor', 0xcfc6b0), size, 0.04, size, 0, 0.03, 0, false);
      box(ctx, parent, toon(ctx, 'edo_floor_border', 0x7a5a3a), size + 0.08, 0.03, 0.08, 0, 0.04, size / 2, false);
      break;
    case 'meiji':
      box(ctx, parent, toon(ctx, 'meiji_floor', 0xa0584a), size, 0.04, size, 0, 0.03, 0, false);
      box(ctx, parent, toon(ctx, 'meiji_floor_trim', 0xd9d0bd), size + 0.08, 0.03, 0.08, 0, 0.04, size / 2, false);
      break;
    case 'reiwa': {
      box(ctx, parent, toon(ctx, 'reiwa_floor', 0x1c2733), size, 0.04, size, 0, 0.03, 0, false);
      const edge = glow(ctx, 'reiwa_edge_glow', 0x38e8ff);
      box(ctx, parent, edge, size, 0.03, 0.05, 0, 0.06, size / 2, false);
      box(ctx, parent, edge, size, 0.03, 0.05, 0, 0.06, -size / 2, false);
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// 共通パーツ
// ---------------------------------------------------------------------------
function raisedGranary(ctx: PropContext, scale: number): THREE.Group {
  const g = new THREE.Group();
  const wood = toon(ctx, 'granary_wood', 0x8d5b34);
  const thatch = toon(ctx, 'granary_thatch', 0xd6ae63);
  const dark = toon(ctx, 'granary_dark_wood', 0x5c381c);
  const offs: [number, number][] = [[-0.48, -0.36], [0.48, -0.36], [-0.48, 0.36], [0.48, 0.36]];
  for (const [px, pz] of offs) {
    cyl(ctx, g, dark, 0.075, 0.085, 0.62, px, 0.31, pz, 8);
    cyl(ctx, g, wood, 0.15, 0.15, 0.04, px, 0.54, pz, 10, false);
  }
  box(ctx, g, wood, 1.22, 0.56, 0.96, 0, 0.86, 0);
  const roof = cone(ctx, g, thatch, 1.08, 0.78, 4, 0, 1.48, 0, Math.PI / 4);
  roof.scale.set(1.18, 1, 0.95);
  const ridge = cyl(ctx, g, dark, 0.06, 0.06, 1.15, 0, 1.82, 0, 8);
  ridge.rotation.z = Math.PI / 2;
  const ladder = box(ctx, g, thatch, 0.24, 0.72, 0.05, -0.2, 0.34, 0.56);
  ladder.rotation.x = -0.38;
  g.scale.setScalar(scale);
  return g;
}

function stoneLantern(ctx: PropContext, parent: THREE.Object3D, x: number, z: number): void {
  const stone = toon(ctx, 'stone_lantern', 0xa8a69c);
  cyl(ctx, parent, stone, 0.1, 0.14, 0.4, x, 0.2, z, 8);
  box(ctx, parent, stone, 0.3, 0.2, 0.3, x, 0.5, z);
  box(ctx, parent, glow(ctx, 'lantern_glow', 0xffd36a), 0.16, 0.12, 0.16, x, 0.5, z, false);
  cone(ctx, parent, stone, 0.26, 0.2, 4, x, 0.72, z, Math.PI / 4);
}

function gasLamp(ctx: PropContext, parent: THREE.Object3D, x: number, z: number): THREE.Mesh {
  const iron = toon(ctx, 'gas_lamp_iron', 0x2b2e33);
  cyl(ctx, parent, iron, 0.04, 0.07, 1.1, x, 0.55, z, 8);
  const bulb = sph(ctx, parent, glow(ctx, 'gas_lamp_glow', 0xffd36a), 0.13, x, 1.18, z, false);
  cone(ctx, parent, iron, 0.17, 0.12, 6, x, 1.36, z);
  return bulb;
}

function simpleTree(
  ctx: PropContext, parent: THREE.Object3D, x: number, z: number, trunkColor: number, leafColor: number, s = 1
): void {
  cyl(ctx, parent, toon(ctx, `tree_trunk_${trunkColor}`, trunkColor), 0.1 * s, 0.14 * s, 0.7 * s, x, 0.35 * s, z, 8);
  const leaf = toon(ctx, `tree_leaf_${leafColor}`, leafColor);
  cone(ctx, parent, leaf, 0.55 * s, 0.75 * s, 7, x, 0.95 * s, z);
  cone(ctx, parent, leaf, 0.42 * s, 0.6 * s, 7, x, 1.35 * s, z);
  cone(ctx, parent, leaf, 0.28 * s, 0.5 * s, 7, x, 1.7 * s, z);
}

// ---------------------------------------------------------------------------
// 初期 3×3 島の各マス（時代ごとに完全に別アセット）
// ---------------------------------------------------------------------------
export function buildStarterProps(
  ctx: PropContext, g: THREE.Group, kind: StarterTileKind
): StarterResult {
  const era = ctx.era;
  const id = era.id;
  const result: StarterResult = {};
  const road = toon(ctx, 'road_surface', era.roadColor);

  switch (kind) {
    case 'plaza': {
      box(ctx, g, road, TILE_SIZE, 0.03, 0.88, 0, 0.02, 0, false);
      box(ctx, g, road, 0.88, 0.03, TILE_SIZE, 0, 0.021, 0, false);
      if (id === 'edo') stoneLantern(ctx, g, 0.95, 0.95);
      if (id === 'meiji') gasLamp(ctx, g, 0.95, -0.95);
      if (id === 'reiwa') {
        const led = glow(ctx, 'led_strip', 0x38e8ff);
        box(ctx, g, led, TILE_SIZE, 0.02, 0.05, 0, 0.045, 0.3, false);
        box(ctx, g, led, TILE_SIZE, 0.02, 0.05, 0, 0.045, -0.3, false);
        box(ctx, g, led, 0.05, 0.02, TILE_SIZE, 0.3, 0.046, 0, false);
        box(ctx, g, led, 0.05, 0.02, TILE_SIZE, -0.3, 0.046, 0, false);
      }
      break;
    }
    case 'starter_paddy':
      // 収穫スポットは IslandWorld 側で生成（足元のみここでは扱わない）
      break;
    case 'granary': {
      box(ctx, g, road, 1.2, 0.03, 0.9, -0.7, 0.02, 0.15, false);
      let hub: THREE.Group;
      if (id === 'jomon') {
        hub = raisedGranary(ctx, 1.0);
      } else if (id === 'edo') {
        hub = new THREE.Group();
        const dark = toon(ctx, 'kura_dark', 0x2b2f38);
        const white = toon(ctx, 'kura_white', 0xf4f1e8);
        const tile = toon(ctx, 'kura_tile', 0x3a3f4a);
        box(ctx, hub, dark, 1.24, 0.3, 0.98, 0, 0.15, 0);
        box(ctx, hub, white, 1.2, 0.8, 0.95, 0, 0.7, 0);
        const roof = cone(ctx, hub, tile, 1.0, 0.55, 4, 0, 1.37, 0, Math.PI / 4);
        roof.scale.set(1.25, 1, 1.0);
        box(ctx, hub, toon(ctx, 'kura_door', 0x7a4a2a), 0.34, 0.5, 0.05, 0, 0.55, 0.49, false);
        sph(ctx, hub, toon(ctx, 'kura_gold', 0xf2c230), 0.08, 0, 1.7, 0, false);
      } else if (id === 'meiji') {
        hub = new THREE.Group();
        const stone = toon(ctx, 'bank_stone', 0xe2d6bd);
        const pillar = toon(ctx, 'bank_pillar', 0xfafafa);
        const copper = toon(ctx, 'bank_copper', 0x4fa88a);
        box(ctx, hub, stone, 1.4, 0.12, 1.1, 0, 0.06, 0.05);
        box(ctx, hub, stone, 1.3, 0.72, 0.98, 0, 0.5, -0.05);
        for (const px of [-0.5, -0.17, 0.17, 0.5]) cyl(ctx, hub, pillar, 0.07, 0.07, 0.72, px, 0.5, 0.52, 10);
        cone(ctx, hub, stone, 0.86, 0.32, 3, 0, 1.02, 0.35, Math.PI / 2 + 0.0).scale.set(1.0, 1.0, 0.4);
        const dome = sph(ctx, hub, copper, 0.4, 0, 1.25, -0.1);
        dome.scale.set(0.4, 0.34, 0.4);
        cyl(ctx, hub, toon(ctx, 'bank_gold', 0xc9a227), 0.03, 0.03, 0.3, 0, 1.55, -0.1, 6, false);
      } else {
        hub = new THREE.Group();
        const glass = toon(ctx, 'hub_glass', 0x9fe8ff, 0x1a6c8c, 0.35);
        box(ctx, hub, toon(ctx, 'hub_base', 0x1c2733), 1.3, 0.1, 1.1, 0, 0.05, 0);
        box(ctx, hub, glass, 0.9, 1.9, 0.8, 0, 1.0, 0);
        const ring = torus(ctx, hub, glow(ctx, 'hub_ring', 0x38e8ff), 0.62, 0.035, 0, 1.3, 0);
        spin(ctx, ring, 'y', 1.4);
        sph(ctx, hub, glow(ctx, 'hub_top', 0x38e8ff), 0.1, 0, 2.05, 0, false);
      }
      hub.position.set(0.32, 0, -0.24);
      g.add(hub);
      result.hub = hub;
      break;
    }
    case 'currency_pad': {
      if (id === 'jomon') {
        box(ctx, g, toon(ctx, 'straw_mat', 0xd9b468), 1.85, 0.05, 1.55, 0, 0.025, 0, false);
        const wood = toon(ctx, 'wood_post', 0x7b4f2c);
        for (const [cx, cz] of [[-0.88, -0.72], [0.88, -0.72], [-0.88, 0.72], [0.88, 0.72]] as [number, number][]) {
          cyl(ctx, g, wood, 0.06, 0.07, 0.34, cx, 0.17, cz, 8);
        }
      } else if (id === 'edo') {
        box(ctx, g, toon(ctx, 'edo_stage', 0x8a5a36), 1.9, 0.16, 1.6, 0, 0.08, 0);
        const red = toon(ctx, 'edo_red_post', 0xc0392b);
        for (const [cx, cz] of [[-0.88, -0.72], [0.88, -0.72], [-0.88, 0.72], [0.88, 0.72]] as [number, number][]) {
          cyl(ctx, g, red, 0.06, 0.07, 0.4, cx, 0.3, cz, 8);
        }
      } else if (id === 'meiji') {
        box(ctx, g, toon(ctx, 'meiji_vault', 0xc9c2b2), 1.9, 0.12, 1.6, 0, 0.06, 0);
        const iron = toon(ctx, 'meiji_fence', 0x2b2e33);
        for (const [cx, cz] of [[-0.88, -0.72], [0.88, -0.72], [-0.88, 0.72], [0.88, 0.72]] as [number, number][]) {
          cyl(ctx, g, iron, 0.05, 0.06, 0.42, cx, 0.3, cz, 8);
        }
      } else {
        box(ctx, g, toon(ctx, 'reiwa_pad', 0x16202c), 1.9, 0.1, 1.6, 0, 0.05, 0);
        const ring = torus(ctx, g, glow(ctx, 'reiwa_pad_ring', 0x38e8ff), 0.95, 0.03, 0, 0.12, 0);
        spin(ctx, ring, 'y', 0.6);
      }
      break;
    }
    case 'sakura': {
      if (id === 'jomon') {
        const trunk = cyl(ctx, g, toon(ctx, 'sakura_trunk', 0x6b4433), 0.14, 0.24, 1.05, 0, 0.5, -0.1, 9);
        trunk.rotation.z = 0.08;
        const blossom = toon(ctx, 'sakura_blossom', 0xff9ec4, 0x5c1632, 0.12);
        const puffs: [number, number, number, number][] = [
          [0, 1.32, -0.1, 0.62], [-0.45, 1.14, 0.08, 0.46], [0.46, 1.18, -0.05, 0.48], [0.08, 1.12, 0.34, 0.42],
        ];
        for (const [px, py, pz, r] of puffs) {
          const p = new THREE.Mesh(geo(ctx, `dode_${r}`, () => new THREE.DodecahedronGeometry(r, 1)), blossom);
          p.position.set(px, py, pz);
          p.castShadow = true;
          g.add(p);
        }
      } else if (id === 'edo') {
        simpleTree(ctx, g, 0, -0.1, 0x6b4433, 0x2f6b3a, 1.15);
        stoneLantern(ctx, g, 0.85, 0.65);
      } else if (id === 'meiji') {
        const brick = toon(ctx, 'clock_brick', 0xa84a3a);
        box(ctx, g, brick, 0.7, 0.2, 0.7, 0, 0.1, 0);
        box(ctx, g, brick, 0.52, 1.5, 0.52, 0, 0.95, 0);
        cone(ctx, g, toon(ctx, 'clock_roof', 0x34495e), 0.5, 0.5, 4, 0, 2.0, 0, Math.PI / 4);
        const face = cyl(ctx, g, glow(ctx, 'clock_face', 0xffffff), 0.2, 0.2, 0.04, 0, 1.55, 0.27, 16, false);
        face.rotation.x = Math.PI / 2;
        const hand = box(ctx, g, toon(ctx, 'clock_hand', 0x222222), 0.03, 0.15, 0.02, 0, 1.58, 0.3, false);
        spin(ctx, hand, 'z', -0.3);
      } else {
        cyl(ctx, g, glow(ctx, 'holo_trunk', 0x38e8ff, 0.8), 0.05, 0.09, 1.2, 0, 0.6, 0, 8, false);
        const pink = toon(ctx, 'holo_leaf', 0xff5cd2, 0xff5cd2, 0.8);
        sph(ctx, g, pink, 0.5, 0, 1.45, 0);
        sph(ctx, g, pink, 0.32, 0.4, 1.15, 0.1);
        sph(ctx, g, pink, 0.3, -0.38, 1.2, -0.1);
        const ring = torus(ctx, g, glow(ctx, 'holo_ring', 0x7ff3ff, 0.8), 0.75, 0.025, 0, 1.45, 0);
        spin(ctx, ring, 'y', 1.1);
      }
      break;
    }
    case 'waterfall': {
      const waterColor = id === 'reiwa' ? 0x58f0ff : 0x6fe3ff;
      const water = glow(ctx, 'stream_water', waterColor, 0.9);
      box(ctx, g, water, 0.76, 0.04, TILE_SIZE * 0.72, 0, 0.025, 0.32, false);
      box(ctx, g, water, 0.74, 0.66, 0.1, 0, -0.26, TILE_SIZE * 0.5, false);
      if (id === 'jomon') {
        const rock = toon(ctx, 'moss_rock', 0x798478);
        const r1 = new THREE.Mesh(geo(ctx, 'rock28', () => new THREE.DodecahedronGeometry(0.28, 0)), rock);
        r1.position.set(-0.55, 0.16, 0.68);
        const r2 = r1.clone();
        r2.position.set(0.55, 0.14, 0.72);
        g.add(r1, r2);
      } else if (id === 'edo') {
        const wall = toon(ctx, 'moat_wall', 0xb8b2a2);
        box(ctx, g, wall, 0.5, 0.45, 2.0, -0.62, 0.22, 0.2);
        box(ctx, g, wall, 0.5, 0.45, 2.0, 0.62, 0.22, 0.2);
      } else if (id === 'meiji') {
        const brick = toon(ctx, 'canal_brick', 0xa84a3a);
        box(ctx, g, brick, 0.5, 0.4, 2.0, -0.62, 0.2, 0.2);
        box(ctx, g, brick, 0.5, 0.4, 2.0, 0.62, 0.2, 0.2);
        box(ctx, g, toon(ctx, 'canal_gate', 0x2b2e33), 0.8, 0.5, 0.1, 0, 0.3, -0.5);
      } else {
        const led = glow(ctx, 'led_waterfall', 0x38e8ff);
        box(ctx, g, led, 0.05, 0.03, 2.0, -0.45, 0.06, 0.2, false);
        box(ctx, g, led, 0.05, 0.03, 2.0, 0.45, 0.06, 0.2, false);
        box(ctx, g, toon(ctx, 'led_wall', 0x1c2733), 0.3, 0.4, 2.0, -0.65, 0.2, 0.2);
        box(ctx, g, toon(ctx, 'led_wall', 0x1c2733), 0.3, 0.4, 2.0, 0.65, 0.2, 0.2);
      }
      break;
    }
    case 'campfire': {
      if (id === 'jomon') {
        const stone = toon(ctx, 'fire_stone', 0x7c7872);
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          const st = new THREE.Mesh(geo(ctx, 'rock12', () => new THREE.DodecahedronGeometry(0.12, 0)), stone);
          st.position.set(Math.cos(a) * 0.34, 0.08, Math.sin(a) * 0.34);
          g.add(st);
        }
        result.flame = cone(ctx, g, glow(ctx, 'campfire_flame', 0xff7b29), 0.22, 0.52, 7, 0, 0.28, 0);
        cyl(ctx, g, toon(ctx, 'jomon_pot', 0xb65d3a), 0.2, 0.11, 0.38, -0.62, 0.19, -0.45, 10);
      } else if (id === 'edo') {
        const wood = toon(ctx, 'tower_wood', 0x7a4f2c);
        for (const [px, pz] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]] as [number, number][]) {
          cyl(ctx, g, wood, 0.05, 0.07, 1.5, px, 0.75, pz, 6);
        }
        box(ctx, g, wood, 0.7, 0.08, 0.7, 0, 1.5, 0);
        box(ctx, g, toon(ctx, 'tower_wall', 0xf0e6d0), 0.55, 0.3, 0.55, 0, 1.7, 0);
        cone(ctx, g, toon(ctx, 'tower_roof', 0x3a3f4a), 0.55, 0.3, 4, 0, 2.0, 0, Math.PI / 4);
        result.flame = sph(ctx, g, glow(ctx, 'tower_lantern', 0xff4b3a), 0.1, 0.38, 1.4, 0.38, false);
      } else if (id === 'meiji') {
        gasLamp(ctx, g, -0.5, -0.5);
        gasLamp(ctx, g, 0.5, 0.5);
        result.flame = gasLamp(ctx, g, 0.5, -0.5);
        box(ctx, g, toon(ctx, 'meiji_bench', 0x5c381c), 0.8, 0.1, 0.25, -0.1, 0.25, 0.7);
      } else {
        cyl(ctx, g, toon(ctx, 'solar_pole', 0xd9dde3), 0.06, 0.1, 1.6, 0, 0.8, 0, 8);
        const panel = box(ctx, g, toon(ctx, 'solar_panel', 0x17407a, 0x2a6fd6, 0.4), 0.9, 0.05, 0.6, 0, 1.7, 0);
        panel.rotation.x = -0.45;
        result.flame = sph(ctx, g, glow(ctx, 'solar_core', 0x7ff3ff), 0.1, 0, 1.95, 0, false);
      }
      break;
    }
    case 'grove': {
      if (id === 'jomon') {
        const bushMat = toon(ctx, 'grove_bush', 0x439946);
        const berryMat = toon(ctx, 'grove_berry', 0xe84855);
        for (const [bx, bz] of [[-0.45, -0.4], [0.45, -0.35]] as [number, number][]) {
          const b = new THREE.Mesh(geo(ctx, 'dode38', () => new THREE.DodecahedronGeometry(0.38, 1)), bushMat);
          b.position.set(bx, 0.28, bz);
          b.castShadow = true;
          g.add(b);
          sph(ctx, g, berryMat, 0.065, bx + 0.18, 0.45, bz + 0.22, false);
        }
      } else if (id === 'edo') {
        const bamboo = toon(ctx, 'bamboo', 0x6fb548);
        for (let i = 0; i < 6; i++) {
          cyl(ctx, g, bamboo, 0.045, 0.05, 1.5 + (i % 3) * 0.2, -0.5 + i * 0.2, 0.8, -0.4 + (i % 2) * 0.3, 6);
        }
        sph(ctx, g, toon(ctx, 'camellia', 0xd6406a), 0.22, 0.5, 0.25, 0.4);
      } else if (id === 'meiji') {
        const hedge = toon(ctx, 'topiary', 0x3f8a46);
        for (const [bx, bz] of [[-0.5, -0.4], [0.5, 0.2]] as [number, number][]) {
          sph(ctx, g, hedge, 0.4, bx, 0.45, bz);
          cone(ctx, g, hedge, 0.22, 0.4, 8, bx, 0.98, bz);
        }
        box(ctx, g, toon(ctx, 'topiary_pot', 0xa84a3a), 0.5, 0.2, 0.5, -0.5, 0.1, -0.4, false);
      } else {
        const pod = toon(ctx, 'pod_white', 0xf4f8ff);
        for (const [bx, bz] of [[-0.45, -0.3], [0.5, 0.3]] as [number, number][]) {
          const c = new THREE.Mesh(geo(ctx, 'pod_cap', () => new THREE.CapsuleGeometry(0.26, 0.5, 4, 10)), pod);
          c.position.set(bx, 0.5, bz);
          c.castShadow = true;
          g.add(c);
          torus(ctx, g, glow(ctx, 'pod_ring', 0x38e8ff), 0.3, 0.025, bx, 0.28, bz);
        }
      }
      break;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// 偉人マネージャー（3Dちびキャラ）
// ---------------------------------------------------------------------------
function buildGreatPerson(ctx: PropContext, parent: THREE.Object3D, cfg: ManagerConfig): void {
  const robe = toon(ctx, `mgr_robe_${cfg.personName}`, cfg.robeColor);
  const accent = toon(ctx, `mgr_acc_${cfg.personName}`, cfg.accentColor);
  const skin = toon(ctx, 'mgr_skin', 0xffd7b5);
  const dark = toon(ctx, 'mgr_dark', 0x241c18);

  cyl(ctx, parent, toon(ctx, 'mgr_pedestal', 0xb8b2a4), 0.72, 0.8, 0.22, 0, 0.11, 0, 16);
  cyl(ctx, parent, robe, 0.22, 0.32, 0.64, 0, 0.54, 0, 12);
  cyl(ctx, parent, accent, 0.33, 0.33, 0.08, 0, 0.42, 0, 12, false);
  sph(ctx, parent, skin, 0.27, 0, 1.1, 0);
  sph(ctx, parent, dark, 0.03, -0.09, 1.12, 0.25, false);
  sph(ctx, parent, dark, 0.03, 0.09, 1.12, 0.25, false);

  switch (cfg.figureStyle) {
    case 'miko': {
      const hair = box(ctx, parent, dark, 0.52, 0.8, 0.12, 0, 0.95, -0.2);
      hair.rotation.x = 0.05;
      const crown = torus(ctx, parent, toon(ctx, 'crown_gold', 0xe0b040, 0xe0b040, 0.4), 0.24, 0.04, 0, 1.36, 0);
      crown.rotation.z = 0.05;
      sph(ctx, parent, toon(ctx, 'crown_gem', 0xd6406a, 0xd6406a, 0.5), 0.05, 0, 1.4, 0.24, false);
      break;
    }
    case 'samurai': {
      cyl(ctx, parent, dark, 0.2, 0.26, 0.2, 0, 1.38, 0, 8);
      const knot = cyl(ctx, parent, dark, 0.04, 0.04, 0.22, 0, 1.5, -0.1, 6, false);
      knot.rotation.x = -0.9;
      box(ctx, parent, accent, 0.5, 0.06, 0.06, 0, 0.7, 0.28, false);
      break;
    }
    case 'inventor': {
      sph(ctx, parent, toon(ctx, 'inv_hair', 0x6b4a2a), 0.29, 0, 1.22, -0.03);
      torus(ctx, parent, glow(ctx, 'inv_glass', 0xd9a441), 0.08, 0.015, -0.1, 1.12, 0.26, false);
      torus(ctx, parent, glow(ctx, 'inv_glass', 0xd9a441), 0.08, 0.015, 0.1, 1.12, 0.26, false);
      break;
    }
    case 'tophat': {
      cyl(ctx, parent, dark, 0.2, 0.2, 0.34, 0, 1.55, 0, 12);
      cyl(ctx, parent, dark, 0.34, 0.34, 0.05, 0, 1.38, 0, 14, false);
      box(ctx, parent, dark, 0.22, 0.05, 0.05, 0, 1.0, 0.27, false);
      break;
    }
    case 'loom': {
      cyl(ctx, parent, accent, 0.3, 0.3, 0.08, 0, 1.34, 0, 12, false);
      cyl(ctx, parent, accent, 0.2, 0.22, 0.14, 0, 1.42, 0, 12);
      box(ctx, parent, toon(ctx, 'loom_frame', 0x5c381c), 0.5, 0.5, 0.06, 0.6, 0.5, 0);
      break;
    }
    case 'tech': {
      sph(ctx, parent, toon(ctx, 'tech_hair', 0xdcdcdc), 0.28, 0, 1.2, -0.03);
      torus(ctx, parent, glow(ctx, 'tech_head', 0x6fe3ff), 0.3, 0.025, 0, 1.12, 0, false).rotation.y = Math.PI / 2;
      box(ctx, parent, glow(ctx, 'tech_visor', 0x6fe3ff, 0.8), 0.4, 0.09, 0.05, 0, 1.12, 0.27, false);
      break;
    }
    case 'mobility': {
      cyl(ctx, parent, accent, 0.29, 0.29, 0.12, 0, 1.36, 0, 12, false);
      box(ctx, parent, accent, 0.5, 0.05, 0.08, 0, 1.3, 0.3, false);
      const wheel = torus(ctx, parent, dark, 0.2, 0.06, 0.62, 0.34, 0, false);
      wheel.rotation.y = Math.PI / 2;
      spin(ctx, wheel, 'x', 3);
      break;
    }
  }

  // バフの輪（足元でくるくる回る黄金リング）
  const ring = torus(ctx, parent, glow(ctx, 'buff_ring', 0xffd15c, 0.9), 0.95, 0.045, 0, 0.3, 0);
  spin(ctx, ring, 'y', 1.6);
}

// ---------------------------------------------------------------------------
// 解放プロットの施設
// ---------------------------------------------------------------------------
function buildLandmark(ctx: PropContext, g: THREE.Group, plot: PlotConfig): void {
  const id = ctx.era.id;
  if (id === 'jomon') {
    g.add(raisedGranary(ctx, 1.18));
  } else if (id === 'edo') {
    const stone = toon(ctx, 'tenshu_stone', 0x9aa0a6);
    const white = toon(ctx, 'tenshu_white', 0xf4f1e8);
    const roofMat = toon(ctx, 'tenshu_roof', 0x2f343d);
    box(ctx, g, stone, 1.7, 0.45, 1.7, 0, 0.22, 0);
    const tiers: [number, number][] = [[1.15, 0.5], [0.85, 0.46], [0.58, 0.42]];
    let y = 0.45;
    for (const [w, h] of tiers) {
      box(ctx, g, white, w, h, w, 0, y + h / 2, 0);
      const r = cone(ctx, g, roofMat, w * 0.95, 0.28, 4, 0, y + h + 0.12, 0, Math.PI / 4);
      r.scale.set(1.15, 1, 1.15);
      y += h + 0.2;
    }
    const gold = toon(ctx, 'tenshu_gold', 0xf2c230, 0xf2c230, 0.4);
    cone(ctx, g, gold, 0.08, 0.34, 6, 0.3, y + 0.14, 0);
    cone(ctx, g, gold, 0.08, 0.34, 6, -0.3, y + 0.14, 0);
  } else if (id === 'meiji') {
    const brick = toon(ctx, 'ex_brick', 0xa84a3a);
    const trim = toon(ctx, 'ex_trim', 0xf0e8d6);
    box(ctx, g, brick, 1.9, 0.95, 1.4, 0, 0.5, 0);
    box(ctx, g, trim, 1.94, 0.1, 1.44, 0, 1.0, 0);
    for (const px of [-0.7, -0.35, 0, 0.35, 0.7]) cyl(ctx, g, trim, 0.07, 0.07, 0.9, px, 0.5, 0.74, 10);
    const dome = sph(ctx, g, toon(ctx, 'ex_dome', 0x4fa88a), 0.55, 0, 1.15, 0);
    dome.scale.set(0.55, 0.45, 0.55);
    cyl(ctx, g, toon(ctx, 'ex_gold', 0xc9a227), 0.04, 0.04, 0.4, 0, 1.6, 0, 6, false);
  } else if (plot.enablesAiAutoMode) {
    // AIコア：多段ガラス超高層＋発光コア＋軌道リング
    const glass = toon(ctx, 'ai_glass', 0x9fe8ff, 0x1a6c8c, 0.4);
    const tiers: [number, number][] = [[1.3, 1.1], [1.0, 1.0], [0.7, 0.9]];
    let y = 0.1;
    for (const [w, h] of tiers) {
      box(ctx, g, glass, w, h, w, 0, y + h / 2, 0);
      y += h;
    }
    const core = sph(ctx, g, toon(ctx, 'ai_core', 0x38e8ff, 0x38e8ff, 1.0), 0.28, 0, y + 0.45, 0, false);
    swing(ctx, core, 'pos', 'y', 2.0, 0.08);
    const r1 = torus(ctx, g, glow(ctx, 'ai_ring1', 0x7ff3ff, 0.85), 0.62, 0.03, 0, y + 0.45, 0);
    const r2 = torus(ctx, g, glow(ctx, 'ai_ring2', 0xff5cd2, 0.85), 0.78, 0.03, 0, y + 0.45, 0, false);
    r2.rotation.x = 0.8;
    spin(ctx, r1, 'y', 1.8);
    spin(ctx, r2, 'z', -1.3);
  } else {
    // フュージョン塔
    box(ctx, g, toon(ctx, 'fusion_base', 0x1c2733), 1.5, 0.15, 1.5, 0, 0.08, 0);
    cyl(ctx, g, toon(ctx, 'fusion_body', 0xf4f8ff), 0.5, 0.6, 1.9, 0, 1.05, 0, 16);
    cyl(ctx, g, glow(ctx, 'fusion_core', 0x38e8ff, 0.9), 0.22, 0.22, 2.1, 0, 1.15, 0, 12, false);
    const r1 = torus(ctx, g, glow(ctx, 'fusion_ring', 0xffd15c, 0.9), 0.78, 0.04, 0, 1.0, 0);
    const r2 = torus(ctx, g, glow(ctx, 'fusion_ring', 0xffd15c, 0.9), 0.78, 0.04, 0, 1.6, 0);
    spin(ctx, r1, 'y', 1.5);
    spin(ctx, r2, 'y', -1.9);
  }
}

function buildWorkerHut(ctx: PropContext, g: THREE.Group, plot: PlotConfig): void {
  switch (plot.workerRole) {
    case 'hikyaku': {
      const wood = toon(ctx, 'hikyaku_wood', 0x8a5a36);
      box(ctx, g, wood, 1.3, 0.6, 0.9, 0, 0.3, -0.4);
      const roof = cone(ctx, g, toon(ctx, 'hikyaku_roof', 0x3a3f4a), 0.95, 0.45, 4, 0, 0.82, -0.4, Math.PI / 4);
      roof.scale.set(1.25, 1, 0.9);
      cyl(ctx, g, toon(ctx, 'hikyaku_pole', 0x5c381c), 0.04, 0.04, 1.3, 0.75, 0.65, 0.35, 6);
      const flag = box(ctx, g, toon(ctx, 'hikyaku_flag', 0xc0392b), 0.42, 0.28, 0.02, 0.97, 1.1, 0.35, false);
      swing(ctx, flag, 'rot', 'y', 2.4, 0.25);
      sph(ctx, g, glow(ctx, 'lantern_glow', 0xffd36a), 0.1, -0.6, 0.7, 0.1, false);
      break;
    }
    case 'engineer': {
      const brick = toon(ctx, 'dorm_brick', 0xa84a3a);
      box(ctx, g, brick, 1.4, 0.9, 0.95, 0, 0.45, -0.3);
      const roof = cone(ctx, g, toon(ctx, 'dorm_roof', 0x4a5360), 1.0, 0.5, 4, 0, 1.15, -0.3, Math.PI / 4);
      roof.scale.set(1.3, 1, 0.9);
      box(ctx, g, brick, 0.2, 0.5, 0.2, 0.45, 1.35, -0.3);
      const win = glow(ctx, 'dorm_window', 0xffe08a);
      for (const wx of [-0.45, 0, 0.45]) box(ctx, g, win, 0.2, 0.22, 0.03, wx, 0.5, 0.19, false);
      break;
    }
    case 'drone': {
      cyl(ctx, g, toon(ctx, 'drone_pad', 0x16202c), 0.95, 1.0, 0.12, 0, 0.06, 0.1, 20);
      torus(ctx, g, glow(ctx, 'drone_pad_ring', 0x38e8ff), 0.7, 0.03, 0, 0.14, 0.1);
      cyl(ctx, g, toon(ctx, 'drone_tower', 0xf4f8ff), 0.16, 0.22, 1.6, -0.6, 0.85, -0.55, 10);
      sph(ctx, g, glow(ctx, 'drone_tower_top', 0x38e8ff), 0.14, -0.6, 1.72, -0.55, false);
      const dish = cyl(ctx, g, toon(ctx, 'drone_dish', 0xdcdcdc), 0.28, 0.05, 0.1, -0.6, 1.5, -0.55, 12, false);
      swing(ctx, dish, 'rot', 'y', 0.8, 1.2);
      break;
    }
    default: {
      const hut = cone(ctx, g, toon(ctx, 'pit_dwelling_roof', 0xcda35b), 0.88, 0.95, 8, 0, 0.46, -0.45);
      hut.castShadow = true;
      cone(ctx, g, toon(ctx, 'pit_dwelling_roof', 0xcda35b), 0.6, 0.7, 8, 0.7, 0.34, 0.45);
    }
  }
}

function buildMachine(ctx: PropContext, g: THREE.Group, plot: PlotConfig): void {
  switch (plot.machineKind) {
    case 'waterwheel_karakuri': {
      const wood = toon(ctx, 'ww_wood', 0x8a5a36);
      const gold = toon(ctx, 'ww_gold', 0xe0b040, 0xe0b040, 0.25);
      box(ctx, g, wood, 1.8, 0.12, 0.6, 0, 0.1, 0.4);
      box(ctx, g, glow(ctx, 'ww_water', 0x6fe3ff, 0.85), 1.8, 0.04, 0.4, 0, 0.18, 0.4, false);
      box(ctx, g, wood, 0.12, 1.3, 0.12, -0.45, 0.65, -0.1);
      box(ctx, g, wood, 0.12, 1.3, 0.12, 0.45, 0.65, -0.1);
      const wheel = new THREE.Group();
      wheel.position.set(0, 0.8, -0.1);
      g.add(wheel);
      const rim = torus(ctx, wheel, wood, 0.62, 0.05, 0, 0, 0, false);
      rim.rotation.set(0, 0, 0);
      for (let i = 0; i < 8; i++) {
        const spoke = box(ctx, wheel, wood, 0.06, 1.2, 0.06, 0, 0, 0);
        spoke.rotation.z = (i / 8) * Math.PI;
        const a = (i / 8) * Math.PI * 2;
        box(ctx, wheel, wood, 0.22, 0.1, 0.3, Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0, false).rotation.z = a;
      }
      spin(ctx, wheel, 'z', -0.9);
      for (const [gx, gy, sp] of [[0.95, 0.9, 1.4], [1.4, 0.9, -1.4]] as [number, number, number][]) {
        const gear = new THREE.Group();
        gear.position.set(gx, gy, -0.1);
        g.add(gear);
        const body = cyl(ctx, gear, gold, 0.28, 0.28, 0.1, 0, 0, 0, 14, false);
        body.rotation.x = Math.PI / 2;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          box(ctx, gear, gold, 0.1, 0.1, 0.1, Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0, false);
        }
        spin(ctx, gear, 'z', sp);
      }
      break;
    }
    case 'silk_mill': {
      const brick = toon(ctx, 'mill_brick', 0xa84a3a);
      const roofMat = toon(ctx, 'mill_roof', 0x4a5360);
      box(ctx, g, brick, 1.6, 0.9, 1.1, 0, 0.45, 0);
      for (let i = -1; i <= 1; i++) {
        const r = box(ctx, g, roofMat, 0.5, 0.3, 1.14, i * 0.52, 1.02, 0);
        r.rotation.z = 0.35;
      }
      cyl(ctx, g, brick, 0.15, 0.2, 1.9, -0.55, 0.95, -0.35, 10);
      cyl(ctx, g, toon(ctx, 'mill_chimney_top', 0x2b2e33), 0.2, 0.17, 0.12, -0.55, 1.95, -0.35, 10, false);
      const win = glow(ctx, 'mill_window', 0xffe08a);
      for (const wx of [-0.45, 0.1, 0.55]) box(ctx, g, win, 0.22, 0.24, 0.03, wx, 0.5, 0.56, false);
      const fly = new THREE.Group();
      fly.position.set(1.0, 0.65, 0.2);
      g.add(fly);
      torus(ctx, fly, toon(ctx, 'mill_flywheel', 0x2b2e33), 0.38, 0.06, 0, 0, 0, false).rotation.y = Math.PI / 2;
      for (let i = 0; i < 4; i++) {
        const sp = box(ctx, fly, toon(ctx, 'mill_flywheel', 0x2b2e33), 0.05, 0.75, 0.05, 0, 0, 0);
        sp.rotation.x = (i / 4) * Math.PI;
      }
      spin(ctx, fly, 'x', 2.2);
      break;
    }
    case 'conveyor_robot': {
      const dark = toon(ctx, 'conv_dark', 0x1c2733);
      box(ctx, g, dark, 2.0, 0.22, 0.6, 0, 0.18, 0.5);
      const strip = glow(ctx, 'conv_strip', 0x38e8ff);
      box(ctx, g, strip, 2.0, 0.03, 0.04, 0, 0.31, 0.25, false);
      box(ctx, g, strip, 2.0, 0.03, 0.04, 0, 0.31, 0.75, false);
      for (let i = 0; i < 3; i++) {
        const item = box(ctx, g, toon(ctx, 'conv_item', 0xffd15c, 0xffd15c, 0.4), 0.26, 0.26, 0.26, -0.7 + i * 0.7, 0.45, 0.5);
        swing(ctx, item, 'pos', 'x', 0.45, 0.35, i * 2.1);
      }
      const baseMat = toon(ctx, 'robot_base', 0xf4f8ff);
      const armMat = toon(ctx, 'robot_arm', 0xffc107);
      cyl(ctx, g, baseMat, 0.3, 0.36, 0.2, 0, 0.1, -0.45, 12);
      const shoulder = new THREE.Group();
      shoulder.position.set(0, 0.3, -0.45);
      g.add(shoulder);
      box(ctx, shoulder, armMat, 0.18, 0.8, 0.18, 0, 0.4, 0);
      const elbow = new THREE.Group();
      elbow.position.set(0, 0.8, 0);
      shoulder.add(elbow);
      box(ctx, elbow, armMat, 0.15, 0.15, 0.7, 0, 0, 0.3);
      box(ctx, elbow, dark, 0.22, 0.1, 0.12, 0, -0.08, 0.66);
      swing(ctx, shoulder, 'rot', 'x', 0.9, 0.35);
      swing(ctx, elbow, 'rot', 'x', 1.3, 0.3, 1.0);
      break;
    }
    case 'vending_street': {
      const colors = [0xe0463a, 0x2f7be0, 0xf2f6fa];
      for (let i = 0; i < 3; i++) {
        const c = colors[i] ?? 0xffffff;
        const x = -0.7 + i * 0.7;
        box(ctx, g, toon(ctx, `vend_body_${i}`, c), 0.55, 1.05, 0.5, x, 0.55, -0.1);
        box(ctx, g, glow(ctx, 'vend_panel', 0xfff3b0), 0.4, 0.6, 0.03, x, 0.7, 0.16, false);
        box(ctx, g, toon(ctx, 'vend_slot', 0x222222), 0.3, 0.1, 0.03, x, 0.2, 0.16, false);
      }
      box(ctx, g, toon(ctx, 'vend_floor', 0x2b3442), 2.3, 0.05, 1.2, 0, 0.03, 0.2, false);
      break;
    }
    default: {
      // 灌漑水路（木の樋）
      box(ctx, g, toon(ctx, 'canal_wood', 0x8a5a36), TILE_SIZE * 0.9, 0.18, 0.34, 0, 0.14, -0.78);
      box(ctx, g, glow(ctx, 'canal_water', 0x6fe3ff, 0.85), TILE_SIZE * 0.88, 0.04, 0.22, 0, 0.24, -0.78, false);
    }
  }
}

function buildTransportStation(ctx: PropContext, g: THREE.Group, plot: PlotConfig): void {
  switch (plot.transportKind) {
    case 'canoe': {
      box(ctx, g, toon(ctx, 'dock_wood', 0x7a4f2c), 1.4, 0.1, 0.5, 0.3, 0.14, 0.7);
      for (const px of [-0.3, 0.9]) cyl(ctx, g, toon(ctx, 'dock_post', 0x5c381c), 0.06, 0.06, 0.5, px, 0.1, 0.95, 6);
      const boat = new THREE.Mesh(
        geo(ctx, 'canoe_static', () => {
          const c = new THREE.CapsuleGeometry(0.2, 0.9, 4, 10);
          c.rotateZ(Math.PI / 2);
          return c;
        }),
        toon(ctx, 'dugout_canoe', 0x7c4e29)
      );
      boat.position.set(0.35, -0.05, 1.1);
      g.add(boat);
      break;
    }
    case 'kitamaebune': {
      box(ctx, g, toon(ctx, 'pier_wood', 0x7a4f2c), 2.0, 0.12, 0.5, 0.2, 0.14, 0.8);
      const ware = box(ctx, g, toon(ctx, 'pier_ware', 0xf4f1e8), 0.9, 0.6, 0.7, -0.3, 0.45, -0.4);
      ware.castShadow = true;
      cone(ctx, g, toon(ctx, 'pier_roof', 0x3a3f4a), 0.7, 0.36, 4, -0.3, 0.93, -0.4, Math.PI / 4);
      for (const bx of [0.5, 0.8]) cyl(ctx, g, toon(ctx, 'barrel', 0x9b6a3a), 0.16, 0.16, 0.3, bx, 0.3, 0.1, 10);
      break;
    }
    case 'steam_locomotive': {
      box(ctx, g, toon(ctx, 'platform', 0xc9c2b2), 1.9, 0.18, 0.7, 0, 0.09, 0.7);
      const brick = toon(ctx, 'station_brick', 0xa84a3a);
      box(ctx, g, brick, 1.1, 0.7, 0.8, -0.3, 0.5, -0.45);
      cone(ctx, g, toon(ctx, 'station_roof', 0x34495e), 0.9, 0.4, 4, -0.3, 1.05, -0.45, Math.PI / 4).scale.set(1.2, 1, 0.9);
      for (const px of [0.5, 0.95]) cyl(ctx, g, toon(ctx, 'canopy_post', 0x2b2e33), 0.04, 0.04, 0.8, px, 0.55, 0.75, 6);
      box(ctx, g, toon(ctx, 'canopy', 0x34495e), 0.9, 0.06, 0.7, 0.72, 0.97, 0.7);
      break;
    }
    case 'shinkansen': {
      box(ctx, g, toon(ctx, 'term_base', 0x16202c), 2.0, 0.12, 1.5, 0, 0.06, 0);
      box(ctx, g, toon(ctx, 'term_glass', 0x9fe8ff, 0x1a6c8c, 0.35), 1.6, 0.8, 1.0, 0, 0.55, -0.1);
      box(ctx, g, toon(ctx, 'term_roof', 0xf4f8ff), 1.8, 0.1, 1.2, 0, 1.0, -0.1);
      box(ctx, g, glow(ctx, 'term_stripe', 0x38e8ff), 1.82, 0.04, 1.22, 0, 0.93, -0.1, false);
      break;
    }
    default:
      break;
  }
}

/** 解放済みプロットの施設モデルをタイルグループへ配置 */
export function buildPlotFacility(ctx: PropContext, g: THREE.Group, plot: PlotConfig): void {
  switch (plot.type) {
    case 'landmark':
      buildLandmark(ctx, g, plot);
      break;
    case 'worker_hut':
      buildWorkerHut(ctx, g, plot);
      break;
    case 'automation_machine':
      buildMachine(ctx, g, plot);
      break;
    case 'transport':
      buildTransportStation(ctx, g, plot);
      break;
    case 'manager':
      if (plot.manager) buildGreatPerson(ctx, g, plot.manager);
      break;
    default:
      break;
  }
}
