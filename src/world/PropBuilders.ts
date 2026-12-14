import * as THREE from 'three';
import type { AssetManager, HybridSpriteHandle, SpriteCategory } from '../core/AssetManager';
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
  assetManager?: AssetManager;
  hybridSprites: HybridSpriteHandle[];
  animatedTrees: Array<{ handle: HybridSpriteHandle; phase: number }>;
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
  upgradeRing?: THREE.Mesh;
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

/** 2DイラストPNGが存在する場合にスプライトへ自動差し替えし、ハンドルを ctx に登録する */
function attachHybrid(
  ctx: PropContext,
  parent: THREE.Object3D,
  fallbackObj: THREE.Object3D,
  id: string,
  width: number,
  height: number,
  shadowRadius?: number,
  yOffset = 0,
  category?: SpriteCategory
): HybridSpriteHandle | null {
  if (!ctx.assetManager) return null;
  const handle = ctx.assetManager.attachHybridSprite({
    parent,
    fallbackObj,
    era: ctx.era.id,
    id,
    width,
    height,
    shadowRadius,
    yOffset,
    category,
  });
  if (handle) {
    ctx.hybridSprites.push(handle);
    if (category === 'tree' || id === 'sakura' || id === 'tree' || id === 'giant_tree') {
      const phase = ctx.animatedTrees.length * 1.37 + 0.4;
      ctx.animatedTrees.push({ handle, phase });
    }
  }
  return handle;
}

/** 文字入りの吹き出しラベル（Canvasテクスチャ）を生成。テクスチャ・マテリアルは ctx に追跡される */
export function createLabel(ctx: PropContext, text: string, borderColor: string, width = 300): LabelHandle {
  const cw = Math.round(width * 1.35);
  const ch = 104;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  ctx.textures.push(tex);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  ctx.materials.push(mat);
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 11;
  // フィールドの文字情報を削減し、施設名の常時テキスト看板を非表示にする
  sprite.visible = false;

  const draw = (t: string): void => {
    const c = canvas.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, cw, ch);
    c.fillStyle = 'rgba(14, 22, 34, 0.94)';
    c.strokeStyle = borderColor;
    c.lineWidth = 6;
    c.beginPath();
    c.roundRect(10, 10, cw - 20, ch - 20, 38);
    c.fill();
    c.stroke();
    // 長い名前は幅に合わせて自動縮小
    let size = 38;
    c.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
    const measured = c.measureText(t).width;
    if (measured > cw - 56) {
      size = Math.max(18, Math.floor((size * (cw - 56)) / measured));
      c.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.miterLimit = 2;
    c.shadowColor = 'rgba(0, 0, 0, 0.65)';
    c.shadowBlur = 6;
    c.shadowOffsetX = 0;
    c.shadowOffsetY = 3;
    c.strokeStyle = '#071018';
    c.lineWidth = 8;
    c.strokeText(t, cw / 2, ch / 2 + 1);
    c.shadowColor = 'transparent';
    c.fillStyle = '#ffffff';
    c.fillText(t, cw / 2, ch / 2 + 1);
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
      box(ctx, parent, toon(ctx, 'reiwa_floor', 0xdce8f4), size, 0.04, size, 0, 0.03, 0, false);
      const edge = glow(ctx, 'reiwa_edge_glow', 0x4ceeff);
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
      // 広々とした13×13〜19×19マップでは各時代とも障害物を置かず軽量＆快適に歩ける広場にする
      if (id === 'jomon') {
        box(ctx, g, road, TILE_SIZE, 0.03, 0.88, 0, 0.02, 0, false);
        box(ctx, g, road, 0.88, 0.03, TILE_SIZE, 0, 0.021, 0, false);
      } else if (id === 'reiwa') {
        const trim = toon(ctx, 'reiwa_plaza_trim', 0xd6e6f5);
        box(ctx, g, trim, TILE_SIZE * 0.92, 0.012, TILE_SIZE * 0.92, 0, 0.022, 0, false);
      }
      break;
    }
    case 'starter_paddy':
      // 収穫スポットは IslandWorld 側で生成（足元のみここでは扱わない）
      break;
    case 'granary': {
      box(ctx, g, road, 1.2, 0.03, 0.9, -0.7, 0.02, 0.15, false);
      const hub = new THREE.Group();
      const hubFallback = new THREE.Group();
      hub.add(hubFallback);
      if (id === 'jomon') {
        hubFallback.add(raisedGranary(ctx, 1.0));
      } else if (id === 'edo') {
        const dark = toon(ctx, 'kura_dark', 0x2b2f38);
        const white = toon(ctx, 'kura_white', 0xf4f1e8);
        const tile = toon(ctx, 'kura_tile', 0x3a3f4a);
        box(ctx, hubFallback, dark, 1.24, 0.3, 0.98, 0, 0.15, 0);
        box(ctx, hubFallback, white, 1.2, 0.8, 0.95, 0, 0.7, 0);
        const roof = cone(ctx, hubFallback, tile, 1.0, 0.55, 4, 0, 1.37, 0, Math.PI / 4);
        roof.scale.set(1.25, 1, 1.0);
        box(ctx, hubFallback, toon(ctx, 'kura_door', 0x7a4a2a), 0.34, 0.5, 0.05, 0, 0.55, 0.49, false);
        sph(ctx, hubFallback, toon(ctx, 'kura_gold', 0xf2c230), 0.08, 0, 1.7, 0, false);
      } else if (id === 'meiji') {
        const stone = toon(ctx, 'bank_stone', 0xe2d6bd);
        const pillar = toon(ctx, 'bank_pillar', 0xfafafa);
        const copper = toon(ctx, 'bank_copper', 0x4fa88a);
        box(ctx, hubFallback, stone, 1.4, 0.12, 1.1, 0, 0.06, 0.05);
        box(ctx, hubFallback, stone, 1.3, 0.72, 0.98, 0, 0.5, -0.05);
        for (const px of [-0.5, -0.17, 0.17, 0.5]) cyl(ctx, hubFallback, pillar, 0.07, 0.07, 0.72, px, 0.5, 0.52, 10);
        cone(ctx, hubFallback, stone, 0.86, 0.32, 3, 0, 1.02, 0.35, Math.PI / 2 + 0.0).scale.set(1.0, 1.0, 0.4);
        const dome = sph(ctx, hubFallback, copper, 0.4, 0, 1.25, -0.1);
        dome.scale.set(0.4, 0.34, 0.4);
        cyl(ctx, hubFallback, toon(ctx, 'bank_gold', 0xc9a227), 0.03, 0.03, 0.3, 0, 1.55, -0.1, 6, false);
      } else {
        const glass = toon(ctx, 'hub_glass', 0x9fe8ff, 0x1a6c8c, 0.35);
        box(ctx, hubFallback, toon(ctx, 'hub_base', 0xd8e4f2), 1.3, 0.1, 1.1, 0, 0.05, 0);
        box(ctx, hubFallback, glass, 0.9, 1.9, 0.8, 0, 1.0, 0);
        const ring = torus(ctx, hubFallback, glow(ctx, 'hub_ring', 0x4ceeff), 0.62, 0.035, 0, 1.3, 0);
        spin(ctx, ring, 'y', 1.4);
        sph(ctx, hubFallback, glow(ctx, 'hub_top', 0x4ceeff), 0.1, 0, 2.05, 0, false);
      }
      const hubSpriteId =
        id === 'jomon' ? 'trading_post' : id === 'edo' ? 'edo_sushi' : id === 'meiji' ? 'meiji_bank' : 'reiwa_vending';
      const hubSize = hubSpriteId === 'trading_post' ? 3.25 : 2.7;
      attachHybrid(ctx, hub, hubFallback, hubSpriteId, hubSize, hubSize, 1.08, 0, 'building');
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
      const sakuraFallback = new THREE.Group();
      g.add(sakuraFallback);
      if (id === 'jomon') {
        const trunk = cyl(ctx, sakuraFallback, toon(ctx, 'sakura_trunk', 0x6b4433), 0.14, 0.24, 1.05, 0, 0.5, -0.1, 9);
        trunk.rotation.z = 0.08;
        const blossom = toon(ctx, 'sakura_blossom', 0xff9ec4, 0x5c1632, 0.12);
        const puffs: [number, number, number, number][] = [
          [0, 1.32, -0.1, 0.62], [-0.45, 1.14, 0.08, 0.46], [0.46, 1.18, -0.05, 0.48], [0.08, 1.12, 0.34, 0.42],
        ];
        for (const [px, py, pz, r] of puffs) {
          const p = new THREE.Mesh(geo(ctx, `dode_${r}`, () => new THREE.DodecahedronGeometry(r, 1)), blossom);
          p.position.set(px, py, pz);
          p.castShadow = true;
          sakuraFallback.add(p);
        }
      } else if (id === 'edo') {
        simpleTree(ctx, sakuraFallback, 0, -0.1, 0x6b4433, 0x2f6b3a, 1.15);
        stoneLantern(ctx, sakuraFallback, 0.85, 0.65);
      } else if (id === 'meiji') {
        const brick = toon(ctx, 'clock_brick', 0xb85846);
        box(ctx, sakuraFallback, brick, 0.7, 0.2, 0.7, 0, 0.1, 0);
        box(ctx, sakuraFallback, brick, 0.52, 1.5, 0.52, 0, 0.95, 0);
        cone(ctx, sakuraFallback, toon(ctx, 'clock_roof', 0x3b5268), 0.5, 0.5, 4, 0, 2.0, 0, Math.PI / 4);
        const face = cyl(ctx, sakuraFallback, glow(ctx, 'clock_face', 0xffffff), 0.2, 0.2, 0.04, 0, 1.55, 0.27, 16, false);
        face.rotation.x = Math.PI / 2;
        const hand = box(ctx, sakuraFallback, toon(ctx, 'clock_hand', 0x222222), 0.03, 0.15, 0.02, 0, 1.58, 0.3, false);
        spin(ctx, hand, 'z', -0.3);
      } else {
        cyl(ctx, sakuraFallback, toon(ctx, 'holo_trunk', 0x8a5b44), 0.09, 0.15, 1.1, 0, 0.55, 0, 8, true);
        const pink = toon(ctx, 'holo_leaf', 0xff9ad5, 0xff5cd2, 0.35);
        sph(ctx, sakuraFallback, pink, 0.55, 0, 1.45, 0);
        sph(ctx, sakuraFallback, pink, 0.36, 0.42, 1.18, 0.1);
        sph(ctx, sakuraFallback, pink, 0.34, -0.4, 1.22, -0.1);
        const ring = torus(ctx, sakuraFallback, glow(ctx, 'holo_ring', 0x6ef2ff, 0.85), 0.75, 0.025, 0, 1.45, 0);
        spin(ctx, ring, 'y', 1.1);
      }
      sakuraFallback.scale.setScalar(1.22);
      attachHybrid(ctx, g, sakuraFallback, 'sakura', 3.45, 3.45, 1.08, 0, 'tree');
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
    case 'hunting_ground': {
      // 広々とした草原が隣タイルと自然につながるように木柵は置かず、外縁のみに控えめな草むらを配置
      const grassMat = toon(ctx, 'hunt_grass', 0x56b647);
      for (const [gx, gz] of [[-1.16, 0.52], [1.16, -0.58], [-0.52, -1.16]] as [number, number][]) {
        cone(ctx, g, grassMat, 0.1, 0.19, 5, gx, 0.095, gz);
        cone(ctx, g, grassMat, 0.075, 0.14, 5, gx + 0.08, 0.07, gz + 0.05);
      }
      break;
    }
    case 'campfire_processor': {
      // 中央の焚き火調理ステーションと搬出入ゾーンを妨げない低プロファイルの円形石畳＆土間トリム（z-fighting防止）
      const earthMat = toon(ctx, 'campfire_earth', 0xc29e69);
      const stoneMat = toon(ctx, 'campfire_rim_stone', 0x8d887e);
      cyl(ctx, g, earthMat, 1.08, 1.12, 0.012, 0, 0.026, 0, 20, false);
      for (const [rx, rz] of [[-1.14, -1.12], [1.14, -1.12], [-1.12, 1.14], [1.12, 1.14]] as [number, number][]) {
        const pebble = new THREE.Mesh(geo(ctx, 'rock14', () => new THREE.DodecahedronGeometry(0.14, 0)), stoneMat);
        pebble.scale.set(1, 0.65, 1);
        pebble.position.set(rx, 0.06, rz);
        g.add(pebble);
      }
      break;
    }
    case 'trading_post': {
      // 交換所のカウンター・接客リング・客列と干渉しない明るい広場トリム
      box(ctx, g, road, TILE_SIZE * 0.94, 0.012, TILE_SIZE * 0.94, 0, 0.026, 0, false);
      const curbWood = toon(ctx, 'market_curb_wood', 0x8c5a32);
      box(ctx, g, curbWood, TILE_SIZE * 0.9, 0.02, 0.06, 0, 0.032, -1.18, false);
      box(ctx, g, curbWood, TILE_SIZE * 0.9, 0.02, 0.06, 0, 0.032, 1.18, false);
      break;
    }
    case 'logging_grove': {
      // 伐採の森の外縁のみに控えめな苔岩・シダを配置し、内側8本の伐採木と干渉させない
      const mossRock = toon(ctx, 'grove_moss_rock', 0x6c7c6a);
      const fernMat = toon(ctx, 'grove_fern', 0x357a3a);
      for (const [rx, rz] of [[-1.18, -1.14], [1.18, 1.14], [-1.18, 1.14]] as [number, number][]) {
        const r = new THREE.Mesh(geo(ctx, 'rock14', () => new THREE.DodecahedronGeometry(0.14, 0)), mossRock);
        r.scale.set(1, 0.68, 1);
        r.position.set(rx, 0.065, rz);
        r.castShadow = true;
        g.add(r);
      }
      for (const [fx, fz] of [[1.18, -1.14], [-1.18, 0.08], [1.18, -0.1]] as [number, number][]) {
        cone(ctx, g, fernMat, 0.11, 0.18, 6, fx, 0.09, fz);
      }
      break;
    }
    case 'sawmill_processor': {
      // 製材台・木材ストック場が隣接2タイルで一体化する控えめな土間トリム＆四隅の木杭（z-fighting防止）
      const padEarth = toon(ctx, 'sawmill_pad_earth', 0xc6a16b);
      const plankTrim = toon(ctx, 'sawmill_plank_trim', 0x8c5a32);
      box(ctx, g, padEarth, TILE_SIZE * 0.92, 0.012, TILE_SIZE * 0.92, 0, 0.026, 0, false);
      box(ctx, g, plankTrim, 0.06, 0.022, TILE_SIZE * 0.92, -1.18, 0.031, 0, false);
      box(ctx, g, plankTrim, 0.06, 0.022, TILE_SIZE * 0.92, 1.18, 0.031, 0, false);
      for (const [sx, sz] of [[-1.18, -1.18], [1.18, -1.18], [-1.18, 1.18], [1.18, 1.18]] as [number, number][]) {
        cyl(ctx, g, plankTrim, 0.045, 0.055, 0.14, sx, 0.07, sz, 6);
      }
      break;
    }
    case 'dirt_road': {
      // ゾーン間をつなぐ踏み固められた土の道（中央は完全歩行可能、リングと干渉しない外縁隅に低小石のみ）
      box(ctx, g, road, TILE_SIZE * 0.96, 0.012, TILE_SIZE * 0.96, 0, 0.024, 0, false);
      const edgeStone = toon(ctx, 'dirt_road_edge_stone', 0x9b9284);
      for (const [sx, sz] of [[-1.22, -1.22], [1.22, -1.22], [-1.22, 1.22], [1.22, 1.22]] as [number, number][]) {
        const pebble = new THREE.Mesh(geo(ctx, 'rock09', () => new THREE.DodecahedronGeometry(0.085, 0)), edgeStone);
        pebble.scale.set(1.05, 0.42, 0.9);
        pebble.position.set(sx, 0.032, sz);
        g.add(pebble);
      }
      break;
    }
    case 'upgrade_tent': {
      // 時代ごとに100%異なる外観の強化施設（縄文:強化テント / 江戸:強化道場 / 明治:技師強化所 / 令和:テック強化ラボ）
      let labelText = '⬆️ 強化テント';
      let labelBorder = '#7ff3ff';
      const tentFallback = new THREE.Group();
      g.add(tentFallback);

      if (id === 'jomon') {
        const woodMat = toon(ctx, 'upgrade_tent_wood', 0x7b4f2c);
        const darkWoodMat = toon(ctx, 'upgrade_tent_dark_wood', 0x4f321c);
        const canvasWarmMat = toon(ctx, 'upgrade_tent_canvas', 0xe89b4b);
        const canvasStripeMat = toon(ctx, 'upgrade_tent_stripe', 0xfff0d4);
        const ironMat = toon(ctx, 'upgrade_tent_iron', 0x3b424d);
        const flagMat = toon(ctx, 'upgrade_tent_flag', 0xd9383a);

        box(ctx, tentFallback, toon(ctx, 'upgrade_tent_mat', 0xc9a36b), 1.65, 0.03, 1.45, 0, 0.02, -0.05, false);
        for (const [px, pz] of [[-0.58, -0.52], [0.58, -0.52], [-0.58, 0.22], [0.58, 0.22]] as [number, number][]) {
          cyl(ctx, tentFallback, woodMat, 0.045, 0.055, 0.96, px, 0.48, pz, 7);
        }
        const leftSlope = box(ctx, tentFallback, canvasWarmMat, 0.86, 0.06, 1.04, -0.34, 1.12, -0.15);
        leftSlope.rotation.z = 0.58;
        const rightSlope = box(ctx, tentFallback, canvasWarmMat, 0.86, 0.06, 1.04, 0.34, 1.12, -0.15);
        rightSlope.rotation.z = -0.58;
        const ridge = cyl(ctx, tentFallback, darkWoodMat, 0.04, 0.04, 1.12, 0, 1.36, -0.15, 7);
        ridge.rotation.x = Math.PI / 2;
        box(ctx, tentFallback, canvasStripeMat, 1.24, 0.14, 0.04, 0, 0.9, 0.35, false);
        cyl(ctx, tentFallback, darkWoodMat, 0.03, 0.035, 1.62, 0.72, 0.81, 0.25, 6);
        const banner = box(ctx, tentFallback, flagMat, 0.38, 0.26, 0.03, 0.91, 1.44, 0.25, false);
        swing(ctx, banner, 'rot', 'y', 2.2, 0.22);
        box(ctx, tentFallback, woodMat, 0.62, 0.32, 0.38, -0.18, 0.17, -0.06);
        box(ctx, tentFallback, ironMat, 0.28, 0.16, 0.18, -0.18, 0.41, -0.06);
        box(ctx, tentFallback, ironMat, 0.38, 0.09, 0.14, -0.18, 0.51, -0.06);
        box(ctx, tentFallback, darkWoodMat, 0.16, 0.24, 0.24, 0.32, 0.13, -0.12);
      } else if (id === 'edo') {
        labelText = '⬆️ 強化道場';
        labelBorder = '#ffd54f';
        const timber = toon(ctx, 'edo_dojo_timber', 0x6b4223);
        const plaster = toon(ctx, 'edo_dojo_plaster', 0xf4efe2);
        const kawara = toon(ctx, 'edo_dojo_tile', 0x2f3640);
        const noren = toon(ctx, 'edo_dojo_noren', 0xc9302c);
        const gold = toon(ctx, 'edo_dojo_gold', 0xf2c230, 0x705100, 0.25);

        box(ctx, tentFallback, toon(ctx, 'edo_dojo_stone', 0x9aa0a6), 1.68, 0.12, 1.38, 0, 0.06, -0.12, false);
        box(ctx, tentFallback, plaster, 1.32, 0.76, 0.94, 0, 0.5, -0.2);
        for (const px of [-0.66, 0.66]) {
          box(ctx, tentFallback, timber, 0.09, 0.8, 0.98, px, 0.5, -0.2, false);
        }
        const roof = cone(ctx, tentFallback, kawara, 1.16, 0.54, 4, 0, 1.15, -0.2, Math.PI / 4);
        roof.scale.set(1.24, 1, 0.92);
        box(ctx, tentFallback, gold, 0.24, 0.14, 0.06, 0, 0.94, 0.28, false);
        const curtain = box(ctx, tentFallback, noren, 0.62, 0.32, 0.04, 0, 0.62, 0.3, false);
        swing(ctx, curtain, 'rot', 'x', 1.8, 0.08);
        stoneLantern(ctx, tentFallback, 0.84, 0.28);
      } else if (id === 'meiji') {
        labelText = '⬆️ 技師強化所';
        labelBorder = '#ffab76';
        const brick = toon(ctx, 'meiji_acad_brick', 0xb85040);
        const trim = toon(ctx, 'meiji_acad_trim', 0xf2ead6);
        const slate = toon(ctx, 'meiji_acad_slate', 0x394452);
        const brass = toon(ctx, 'meiji_acad_brass', 0xe0b548, 0x6b4a00, 0.25);
        const winGlow = glow(ctx, 'meiji_acad_win', 0xffe49c);

        box(ctx, tentFallback, trim, 1.64, 0.12, 1.32, 0, 0.06, -0.14, false);
        box(ctx, tentFallback, brick, 1.4, 0.88, 0.98, 0, 0.56, -0.18);
        box(ctx, tentFallback, trim, 1.46, 0.09, 1.04, 0, 1.0, -0.18, false);
        const roof = cone(ctx, tentFallback, slate, 1.1, 0.48, 4, 0, 1.28, -0.18, Math.PI / 4);
        roof.scale.set(1.26, 1, 0.94);
        for (const wx of [-0.4, 0, 0.4]) {
          box(ctx, tentFallback, winGlow, 0.22, 0.32, 0.04, wx, 0.56, 0.32, false);
        }
        const gear = torus(ctx, tentFallback, brass, 0.2, 0.05, 0, 1.24, 0.36, false);
        spin(ctx, gear, 'z', 1.5);
      } else {
        labelText = '⬆️ テック強化ラボ';
        labelBorder = '#38e8ff';
        const dark = toon(ctx, 'reiwa_lab_dark', 0x5c728a);
        const white = toon(ctx, 'reiwa_lab_white', 0xf6fbff);
        const glass = toon(ctx, 'reiwa_lab_glass', 0x8ae8ff, 0x1e88a8, 0.45);
        const cyan = glow(ctx, 'reiwa_lab_cyan', 0x4ceeff);

        cyl(ctx, tentFallback, dark, 0.82, 0.9, 0.14, 0, 0.07, -0.14, 16, false);
        cyl(ctx, tentFallback, white, 0.64, 0.7, 0.72, 0, 0.5, -0.14, 14);
        const dome = sph(ctx, tentFallback, glass, 0.62, 0, 0.86, -0.14);
        dome.scale.set(0.62, 0.48, 0.62);
        const holoRing = torus(ctx, tentFallback, cyan, 0.78, 0.032, 0, 0.92, -0.14);
        spin(ctx, holoRing, 'y', 1.8);
        sph(ctx, tentFallback, cyan, 0.14, 0, 1.48, -0.14, false);
      }
      attachHybrid(ctx, g, tentFallback, 'upgrade_tent', 2.2, 2.2, 0.8);

      // 地面のインタラクト発光リング（全時代共通座標 (0, 0.038, 0.54)）
      const ringGeo = geo(ctx, 'upgrade_tent_ring', () => {
        const rg = new THREE.RingGeometry(0.62, 0.8, 28);
        rg.rotateX(-Math.PI / 2);
        return rg;
      });
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      ctx.materials.push(ringMat);
      const upgradeRing = new THREE.Mesh(ringGeo, ringMat);
      upgradeRing.position.set(0, 0.038, 0.54);
      g.add(upgradeRing);
      result.upgradeRing = upgradeRing;

      // 頭上の拡大・太縁ピルラベル
      const tentLabel = createLabel(ctx, labelText, labelBorder, 300);
      tentLabel.sprite.scale.set(2.25, 0.58, 1);
      tentLabel.sprite.position.set(0, 2.08, -0.1);
      g.add(tentLabel.sprite);
      break;
    }

    // --- 江戸時代の超軽量タイル装飾（60fps維持のためキャッシュジオメトリ1〜3個に抑制） ---
    case 'edo_pier': {
      const plankTrim = toon(ctx, 'edo_pier_plank_trim', 0x734a26);
      box(ctx, g, plankTrim, TILE_SIZE * 0.94, 0.015, 0.08, 0, 0.028, -1.16, false);
      box(ctx, g, plankTrim, TILE_SIZE * 0.94, 0.015, 0.08, 0, 0.028, 1.16, false);
      break;
    }
    case 'edo_mine': {
      const rockMat = toon(ctx, 'edo_mine_pebble', 0x554840);
      const r1 = new THREE.Mesh(geo(ctx, 'rock14', () => new THREE.DodecahedronGeometry(0.14, 0)), rockMat);
      r1.scale.set(1.1, 0.55, 1.0);
      r1.position.set(-1.14, 0.05, -1.14);
      g.add(r1);
      break;
    }
    case 'edo_quarry': {
      const slateMat = toon(ctx, 'edo_quarry_pebble', 0x707982);
      box(ctx, g, slateMat, 0.24, 0.08, 0.22, 1.12, 0.04, -1.12, false);
      break;
    }
    case 'edo_forge': {
      const borderMat = toon(ctx, 'edo_forge_border', 0x5c422c);
      box(ctx, g, borderMat, TILE_SIZE * 0.94, 0.015, 0.07, 0, 0.028, -1.18, false);
      box(ctx, g, borderMat, TILE_SIZE * 0.94, 0.015, 0.07, 0, 0.028, 1.18, false);
      break;
    }
    case 'edo_kiln': {
      const clayTrim = toon(ctx, 'edo_kiln_trim', 0x8a5638);
      box(ctx, g, clayTrim, 0.07, 0.018, TILE_SIZE * 0.92, -1.18, 0.028, 0, false);
      box(ctx, g, clayTrim, 0.07, 0.018, TILE_SIZE * 0.92, 1.18, 0.028, 0, false);
      break;
    }
    case 'edo_sushi': {
      const curb = toon(ctx, 'edo_sushi_curb', 0x7a4f2c);
      box(ctx, g, curb, TILE_SIZE * 0.92, 0.018, 0.06, 0, 0.028, -1.18, false);
      box(ctx, g, curb, TILE_SIZE * 0.92, 0.018, 0.06, 0, 0.028, 1.18, false);
      break;
    }
    case 'edo_road': {
      const paver = toon(ctx, 'edo_road_paver', 0xc7c2b6);
      box(ctx, g, paver, TILE_SIZE * 0.94, 0.012, TILE_SIZE * 0.94, 0, 0.024, 0, false);
      break;
    }

    // --- 明治時代の超軽量タイル装飾 ---
    case 'meiji_mulberry': {
      const leafMat = toon(ctx, 'meiji_mulb_bush', 0x45873e);
      cone(ctx, g, leafMat, 0.12, 0.18, 5, -1.16, 0.09, -1.16);
      break;
    }
    case 'meiji_coal': {
      const coalMat = toon(ctx, 'meiji_coal_chunk', 0x262a33);
      box(ctx, g, coalMat, 0.22, 0.07, 0.2, 1.14, 0.035, -1.14, false);
      break;
    }
    case 'meiji_iron': {
      const oreMat = toon(ctx, 'meiji_iron_chunk', 0x8a4e38);
      box(ctx, g, oreMat, 0.22, 0.07, 0.2, -1.14, 0.035, 1.14, false);
      break;
    }
    case 'meiji_mill':
    case 'meiji_furnace': {
      const brickTrim = toon(ctx, 'meiji_yard_trim', 0x8c3a2d);
      box(ctx, g, brickTrim, TILE_SIZE * 0.94, 0.016, 0.07, 0, 0.028, -1.18, false);
      box(ctx, g, brickTrim, TILE_SIZE * 0.94, 0.016, 0.07, 0, 0.028, 1.18, false);
      break;
    }
    case 'meiji_bank': {
      const marble = toon(ctx, 'meiji_bank_trim', 0xe6decb);
      box(ctx, g, marble, TILE_SIZE * 0.94, 0.016, 0.07, 0, 0.028, -1.18, false);
      box(ctx, g, marble, TILE_SIZE * 0.94, 0.016, 0.07, 0, 0.028, 1.18, false);
      break;
    }
    case 'meiji_station': {
      const railMat = toon(ctx, 'meiji_station_rail', 0x4a5059);
      box(ctx, g, railMat, TILE_SIZE * 0.94, 0.02, 0.06, 0, 0.03, 1.14, false);
      break;
    }
    case 'meiji_road': {
      const cobble = toon(ctx, 'meiji_road_cobble', 0xa69b90);
      box(ctx, g, cobble, TILE_SIZE * 0.94, 0.012, TILE_SIZE * 0.94, 0, 0.024, 0, false);
      break;
    }

    // --- 令和時代の超軽量タイル装飾（361タイルでも60fpsを維持するため極小コスト） ---
    case 'reiwa_metal': {
      const crystalTrim = glow(ctx, 'reiwa_metal_trim', 0x7b6dff, 0.7);
      box(ctx, g, crystalTrim, 0.26, 0.016, 0.06, -1.08, 0.028, -1.16, false);
      break;
    }
    case 'reiwa_energy': {
      const solarLine = glow(ctx, 'reiwa_solar_line', 0x2eff9b, 0.65);
      box(ctx, g, solarLine, 0.28, 0.016, 0.06, 1.08, 0.028, -1.16, false);
      break;
    }
    case 'reiwa_semicon':
    case 'reiwa_robot':
    case 'reiwa_fab':
    case 'reiwa_vending':
    case 'reiwa_station': {
      const cyanTrim = glow(ctx, 'reiwa_zone_cyan', 0x38e8ff, 0.78);
      box(ctx, g, cyanTrim, TILE_SIZE * 0.9, 0.015, 0.05, 0, 0.028, -1.18, false);
      box(ctx, g, cyanTrim, TILE_SIZE * 0.9, 0.015, 0.05, 0, 0.028, 1.18, false);
      break;
    }
    case 'reiwa_road': {
      const neonLine = glow(ctx, 'reiwa_road_neon', 0x4ceeff, 0.72);
      box(ctx, g, neonLine, 0.08, 0.014, TILE_SIZE * 0.88, 0, 0.026, 0, false);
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
    g.add(raisedGranary(ctx, 1.48));
  } else if (id === 'edo') {
    const castle = new THREE.Group();
    const stone = toon(ctx, 'tenshu_stone', 0x9aa0a6);
    const white = toon(ctx, 'tenshu_white', 0xf4f1e8);
    const roofMat = toon(ctx, 'tenshu_roof', 0x2f343d);
    box(ctx, castle, stone, 2.0, 0.56, 2.0, 0, 0.28, 0);
    const tiers: [number, number][] = [[1.36, 0.56], [1.02, 0.50], [0.74, 0.44], [0.50, 0.36]];
    let y = 0.56;
    for (const [w, h] of tiers) {
      box(ctx, castle, white, w, h, w, 0, y + h / 2, 0);
      const r = cone(ctx, castle, roofMat, w * 0.95, 0.3, 4, 0, y + h + 0.13, 0, Math.PI / 4);
      r.scale.set(1.18, 1, 1.18);
      y += h + 0.22;
    }
    const gold = toon(ctx, 'tenshu_gold', 0xf2c230, 0xf2c230, 0.4);
    cone(ctx, castle, gold, 0.09, 0.38, 6, 0.32, y + 0.15, 0);
    cone(ctx, castle, gold, 0.09, 0.38, 6, -0.32, y + 0.15, 0);
    castle.scale.setScalar(1.38);
    g.add(castle);
  } else if (id === 'meiji') {
    const exGroup = new THREE.Group();
    const brick = toon(ctx, 'ex_brick', 0xa84a3a);
    const trim = toon(ctx, 'ex_trim', 0xf0e8d6);
    box(ctx, exGroup, brick, 2.0, 1.1, 1.5, 0, 0.55, 0);
    box(ctx, exGroup, trim, 2.06, 0.12, 1.56, 0, 1.12, 0);
    for (const px of [-0.72, -0.36, 0, 0.36, 0.72]) cyl(ctx, exGroup, trim, 0.075, 0.075, 1.04, px, 0.56, 0.78, 10);
    const dome = sph(ctx, exGroup, toon(ctx, 'ex_dome', 0x4fa88a), 0.65, 0, 1.35, 0);
    dome.scale.set(0.65, 0.52, 0.65);
    cyl(ctx, exGroup, toon(ctx, 'ex_gold', 0xc9a227), 0.05, 0.05, 0.55, 0, 1.92, 0, 6, false);
    exGroup.scale.setScalar(1.35);
    g.add(exGroup);
  } else if (plot.enablesAiAutoMode) {
    // AIコア：多段ガラス超高層＋発光コア＋軌道リング＋スカイビーコン
    const aiTower = new THREE.Group();
    const glass = toon(ctx, 'ai_glass', 0x9fe8ff, 0x1a6c8c, 0.4);
    const tiers: [number, number][] = [[1.45, 1.2], [1.15, 1.1], [0.85, 1.0], [0.58, 0.85]];
    let y = 0.1;
    for (const [w, h] of tiers) {
      box(ctx, aiTower, glass, w, h, w, 0, y + h / 2, 0);
      y += h;
    }
    const core = sph(ctx, aiTower, toon(ctx, 'ai_core', 0x38e8ff, 0x38e8ff, 1.0), 0.32, 0, y + 0.5, 0, false);
    swing(ctx, core, 'pos', 'y', 2.0, 0.08);
    const r1 = torus(ctx, aiTower, glow(ctx, 'ai_ring1', 0x7ff3ff, 0.85), 0.72, 0.035, 0, y + 0.5, 0);
    const r2 = torus(ctx, aiTower, glow(ctx, 'ai_ring2', 0xff5cd2, 0.85), 0.92, 0.035, 0, y + 0.5, 0, false);
    r2.rotation.x = 0.8;
    const beam = cyl(ctx, aiTower, glow(ctx, 'ai_sky_beam', 0x7ff3ff, 0.32), 0.08, 0.14, 3.8, 0, y + 2.4, 0, 10, false);
    spin(ctx, r1, 'y', 1.8);
    spin(ctx, r2, 'z', -1.3);
    spin(ctx, beam, 'y', 0.8);
    aiTower.scale.setScalar(1.42);
    g.add(aiTower);
  } else {
    // フュージョン塔
    const fusion = new THREE.Group();
    box(ctx, fusion, toon(ctx, 'fusion_base', 0x1c2733), 1.6, 0.18, 1.6, 0, 0.09, 0);
    cyl(ctx, fusion, toon(ctx, 'fusion_body', 0xf4f8ff), 0.55, 0.68, 2.2, 0, 1.18, 0, 16);
    cyl(ctx, fusion, glow(ctx, 'fusion_core', 0x38e8ff, 0.9), 0.24, 0.24, 2.4, 0, 1.28, 0, 12, false);
    const r1 = torus(ctx, fusion, glow(ctx, 'fusion_ring', 0xffd15c, 0.9), 0.86, 0.045, 0, 1.1, 0);
    const r2 = torus(ctx, fusion, glow(ctx, 'fusion_ring', 0xffd15c, 0.9), 0.86, 0.045, 0, 1.8, 0);
    spin(ctx, r1, 'y', 1.5);
    spin(ctx, r2, 'y', -1.9);
    fusion.scale.setScalar(1.38);
    g.add(fusion);
  }
}

function buildWorkerHut(ctx: PropContext, g: THREE.Group, plot: PlotConfig): void {
  switch (plot.workerRole) {
    case 'hunter': {
      // 縄文・狩人の竪穴小屋＋肉の干し棚
      const thatch = toon(ctx, 'pit_dwelling_roof', 0xcda35b);
      const wood = toon(ctx, 'jomon_hut_wood', 0x7b4f2c);
      const dark = toon(ctx, 'jomon_hut_entry', 0x3b2618);
      cone(ctx, g, thatch, 0.9, 0.96, 8, -0.15, 0.48, -0.35);
      box(ctx, g, dark, 0.28, 0.38, 0.12, -0.15, 0.2, 0.22, false);
      // 肉の干し棚
      cyl(ctx, g, wood, 0.045, 0.05, 0.72, 0.42, 0.36, 0.48, 6);
      cyl(ctx, g, wood, 0.045, 0.05, 0.72, 0.98, 0.36, 0.48, 6);
      const bar = cyl(ctx, g, wood, 0.035, 0.035, 0.68, 0.7, 0.68, 0.48, 6);
      bar.rotation.z = Math.PI / 2;
      const meat = toon(ctx, 'drying_meat', 0xc93b3b);
      for (const mx of [0.54, 0.7, 0.86]) {
        box(ctx, g, meat, 0.1, 0.22, 0.05, mx, 0.52, 0.48);
      }
      break;
    }
    case 'lumberjack': {
      // 縄文・木こりの竪穴小屋＋薪積み＆切り株
      const thatch = toon(ctx, 'pit_dwelling_roof', 0xcda35b);
      const bark = toon(ctx, 'log_bark_wood', 0x6e4726);
      const innerWood = toon(ctx, 'log_inner_wood', 0xd9b578);
      cone(ctx, g, thatch, 0.88, 0.92, 8, -0.1, 0.46, -0.35);
      // 積まれた薪・丸太
      for (const [lx, ly, lz] of [
        [0.58, 0.12, 0.42],
        [0.78, 0.12, 0.42],
        [0.68, 0.28, 0.42],
      ] as [number, number, number][]) {
        const logMesh = cyl(ctx, g, bark, 0.09, 0.09, 0.46, lx, ly, lz, 8);
        logMesh.rotation.x = Math.PI / 2;
      }
      // 作業用切り株
      cyl(ctx, g, bark, 0.2, 0.24, 0.28, -0.75, 0.14, 0.5, 10);
      cyl(ctx, g, innerWood, 0.19, 0.19, 0.02, -0.75, 0.285, 0.5, 10, false);
      break;
    }
    case 'vendor': {
      // 縄文・販売員の露店小屋＋赤い暖簾布
      const thatch = toon(ctx, 'pit_dwelling_roof', 0xcda35b);
      const wood = toon(ctx, 'stall_wood', 0x7b4f2c);
      const cloth = toon(ctx, 'vendor_cloth_red', 0xd9383a);
      const trim = toon(ctx, 'vendor_cloth_trim', 0xfff0d4);
      for (const [px, pz] of [[-0.55, -0.5], [0.55, -0.5], [-0.55, 0.2], [0.55, 0.2]] as [number, number][]) {
        cyl(ctx, g, wood, 0.05, 0.06, 0.85, px, 0.42, pz, 6);
      }
      const roof = cone(ctx, g, thatch, 0.96, 0.55, 4, 0, 1.06, -0.15, Math.PI / 4);
      roof.scale.set(1.2, 1, 0.95);
      // 販売台カウンター
      box(ctx, g, wood, 1.15, 0.34, 0.34, 0, 0.17, 0.25);
      // 軒先の赤い垂れ布（のれん）
      const banner = box(ctx, g, cloth, 0.95, 0.32, 0.03, 0, 0.72, 0.24, false);
      box(ctx, banner, trim, 0.72, 0.06, 0.04, 0, -0.08, 0, false);
      swing(ctx, banner, 'rot', 'x', 1.6, 0.08);
      break;
    }
    case 'edo_fisher': {
      // 江戸・漁師の番屋（木造番屋＋青い暖簾＋干物棚）
      const wood = toon(ctx, 'edo_fisher_wood', 0x7b4f2c);
      const tile = toon(ctx, 'edo_fisher_tile', 0x38424d);
      const blue = toon(ctx, 'edo_fisher_blue', 0x2e6db4);
      box(ctx, g, wood, 1.28, 0.64, 0.9, -0.08, 0.32, -0.32);
      const roof = cone(ctx, g, tile, 0.96, 0.44, 4, -0.08, 0.84, -0.32, Math.PI / 4);
      roof.scale.set(1.24, 1, 0.9);
      const noren = box(ctx, g, blue, 0.56, 0.28, 0.04, -0.08, 0.48, 0.16, false);
      swing(ctx, noren, 'rot', 'x', 1.8, 0.08);
      cyl(ctx, g, wood, 0.16, 0.18, 0.3, 0.72, 0.15, 0.28, 10);
      break;
    }
    case 'edo_miner': {
      // 江戸・鍛冶職人の長屋（黒板塀＋瓦屋根＋金床＆炭俵）
      const darkWood = toon(ctx, 'edo_miner_wood', 0x4f3524);
      const tile = toon(ctx, 'edo_miner_tile', 0x2f343d);
      const iron = toon(ctx, 'edo_miner_iron', 0x3b424d);
      box(ctx, g, darkWood, 1.32, 0.68, 0.92, 0, 0.34, -0.32);
      const roof = cone(ctx, g, tile, 1.0, 0.46, 4, 0, 0.88, -0.32, Math.PI / 4);
      roof.scale.set(1.26, 1, 0.9);
      box(ctx, g, iron, 0.34, 0.22, 0.22, 0.62, 0.16, 0.34);
      sph(ctx, g, glow(ctx, 'edo_forge_glow', 0xff6b2b), 0.12, -0.58, 0.3, 0.22, false);
      break;
    }
    case 'edo_mason': {
      // 江戸・石工＆瓦職人の小屋（白壁小屋＋瓦積み＋石材ブロック）
      const white = toon(ctx, 'edo_mason_white', 0xf0eadc);
      const tile = toon(ctx, 'edo_mason_tile', 0x3d4854);
      const stone = toon(ctx, 'edo_mason_stone', 0x8d959e);
      box(ctx, g, white, 1.24, 0.66, 0.88, -0.1, 0.33, -0.32);
      const roof = cone(ctx, g, tile, 0.94, 0.44, 4, -0.1, 0.86, -0.32, Math.PI / 4);
      roof.scale.set(1.22, 1, 0.9);
      box(ctx, g, stone, 0.38, 0.26, 0.32, 0.68, 0.13, 0.3);
      box(ctx, g, tile, 0.32, 0.16, 0.26, 0.68, 0.34, 0.3);
      break;
    }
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
    case 'meiji_harvester': {
      // 明治・製糸工女の宿舎（赤レンガ寮＋白窓トリム＋糸車シンボル）
      const brick = toon(ctx, 'meiji_silk_dorm_brick', 0xb34f3d);
      const roofMat = toon(ctx, 'meiji_silk_dorm_roof', 0x3f4a59);
      const win = glow(ctx, 'meiji_silk_dorm_win', 0xffe6a3);
      box(ctx, g, brick, 1.38, 0.86, 0.92, 0, 0.43, -0.3);
      const roof = cone(ctx, g, roofMat, 1.0, 0.48, 4, 0, 1.1, -0.3, Math.PI / 4);
      roof.scale.set(1.28, 1, 0.9);
      for (const wx of [-0.42, 0, 0.42]) box(ctx, g, win, 0.2, 0.24, 0.03, wx, 0.48, 0.18, false);
      const reel = torus(ctx, g, toon(ctx, 'meiji_silk_reel', 0xe0b548), 0.22, 0.04, 0.74, 0.36, 0.32, false);
      spin(ctx, reel, 'z', 2.0);
      break;
    }
    case 'meiji_miner': {
      // 明治・製鉄＆レンガ工員宿舎（赤レンガ舎＋小型煙突＋鋼鉄積み）
      const brick = toon(ctx, 'meiji_miner_brick', 0x9c3f32);
      const iron = toon(ctx, 'meiji_miner_iron', 0x3b424d);
      const win = glow(ctx, 'meiji_miner_win', 0xffcf70);
      box(ctx, g, brick, 1.36, 0.82, 0.9, -0.06, 0.41, -0.3);
      box(ctx, g, iron, 1.44, 0.12, 0.98, -0.06, 0.86, -0.3);
      cyl(ctx, g, brick, 0.12, 0.16, 1.25, -0.52, 0.92, -0.5, 8);
      for (const wx of [-0.36, 0.24]) box(ctx, g, win, 0.22, 0.22, 0.03, wx, 0.44, 0.17, false);
      box(ctx, g, iron, 0.42, 0.22, 0.3, 0.66, 0.11, 0.34);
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
    case 'reiwa_harvester': {
      // 令和・半導体搬送ロボ基地（ホワイト＆バイオレット発光の自律ボット充電ベイ）
      const dark = toon(ctx, 'reiwa_harv_dark', 0x1b2636);
      const white = toon(ctx, 'reiwa_harv_white', 0xf2f7ff);
      const accent = glow(ctx, 'reiwa_harv_glow', 0x9c5cff);
      box(ctx, g, dark, 1.48, 0.16, 1.24, 0, 0.08, -0.1, false);
      box(ctx, g, white, 1.18, 0.72, 0.76, 0, 0.5, -0.32);
      box(ctx, g, accent, 1.22, 0.06, 0.8, 0, 0.88, -0.32, false);
      const ring = torus(ctx, g, accent, 0.42, 0.03, 0, 0.18, 0.34);
      spin(ctx, ring, 'y', 1.4);
      break;
    }
    case 'reiwa_fabricator': {
      // 令和・自律資材ロボ基地（チタン＆エメラルド発光のロボハブ）
      const dark = toon(ctx, 'reiwa_fab_dark', 0x1b2636);
      const silver = toon(ctx, 'reiwa_fab_silver', 0xc7d6e6);
      const accent = glow(ctx, 'reiwa_fab_glow', 0x2eff9b);
      box(ctx, g, dark, 1.48, 0.16, 1.24, 0, 0.08, -0.1, false);
      cyl(ctx, g, silver, 0.52, 0.62, 0.82, 0, 0.52, -0.28, 12);
      const ring = torus(ctx, g, accent, 0.64, 0.032, 0, 0.78, -0.28);
      spin(ctx, ring, 'y', -1.6);
      sph(ctx, g, accent, 0.14, 0, 1.06, -0.28, false);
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

/** 解放済みプロットの施設モデルをタイルグループへ配置（PNGイラストがあれば自動差し替え） */
export function buildPlotFacility(ctx: PropContext, g: THREE.Group, plot: PlotConfig): void {
  const fallbackGroup = new THREE.Group();
  g.add(fallbackGroup);

  let spriteW = 2.75;
  let spriteH = 2.7;
  let shadowR = 0.95;

  switch (plot.type) {
    case 'generator':
      spriteW = 2.65;
      spriteH = 2.5;
      shadowR = 0.9;
      if (plot.jomonSubKind === 'boar_ground') {
        // 奥山のイノシシ猟場：外周の木柵と狩猟トーテム（中央はイノシシ用に開放）
        const fenceWood = toon(ctx, 'pasture_fence_wood', 0x7b4f2c);
        const railWood = toon(ctx, 'pasture_rail_wood', 0x9b6a3a);
        for (const [fx, fz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]] as [number, number][]) {
          cyl(ctx, fallbackGroup, fenceWood, 0.05, 0.06, 0.42, fx, 0.21, fz, 6);
        }
        box(ctx, fallbackGroup, railWood, 2.2, 0.05, 0.05, 0, 0.3, -1.1, false);
        box(ctx, fallbackGroup, railWood, 2.2, 0.05, 0.05, 0, 0.3, 1.1, false);
        box(ctx, fallbackGroup, railWood, 0.05, 0.05, 2.2, -1.1, 0.3, 0, false);
        // 狩猟トーテム（北西隅）
        cyl(ctx, fallbackGroup, fenceWood, 0.07, 0.09, 1.05, -1.04, 0.52, -1.04, 8);
        box(ctx, fallbackGroup, toon(ctx, 'totem_crest', 0xe8d5b7), 0.36, 0.14, 0.08, -1.04, 0.88, -1.04);
        cone(ctx, fallbackGroup, toon(ctx, 'totem_accent', 0xd9383a), 0.09, 0.22, 4, -1.04, 1.12, -1.04);
      } else if (plot.jomonSubKind === 'cedar_forest') {
        // 巨木杉の伐採林：外周の苔むした大岩とシダ草（中央は巨木杉用に開放）
        const boulderMat = toon(ctx, 'cedar_moss_boulder', 0x718070);
        const fernMat = toon(ctx, 'cedar_edge_fern', 0x357a3a);
        for (const [bx, bz, r] of [
          [-1.12, -1.08, 0.22],
          [1.12, -1.06, 0.2],
          [-1.1, 1.1, 0.18],
          [1.12, 1.1, 0.21],
        ] as [number, number, number][]) {
          const rock = new THREE.Mesh(geo(ctx, `rock_${r}`, () => new THREE.DodecahedronGeometry(r, 0)), boulderMat);
          rock.position.set(bx, r * 0.55, bz);
          rock.castShadow = true;
          fallbackGroup.add(rock);
        }
        for (const [fx, fz] of [[-1.12, 0.2], [1.12, -0.25], [0.25, -1.12]] as [number, number][]) {
          cone(ctx, fallbackGroup, fernMat, 0.14, 0.24, 6, fx, 0.12, fz);
        }
      }
      break;
    case 'landmark':
      spriteW = 3.25;
      spriteH = 3.55;
      shadowR = 1.12;
      buildLandmark(ctx, fallbackGroup, plot);
      break;
    case 'worker_hut':
      spriteW = 2.65;
      spriteH = 2.6;
      shadowR = 0.95;
      buildWorkerHut(ctx, fallbackGroup, plot);
      fallbackGroup.scale.setScalar(1.18);
      break;
    case 'automation_machine':
      spriteW = 2.9;
      spriteH = 2.8;
      shadowR = 1.02;
      buildMachine(ctx, fallbackGroup, plot);
      fallbackGroup.scale.setScalar(1.18);
      break;
    case 'transport':
      spriteW = 2.95;
      spriteH = 2.75;
      shadowR = 1.04;
      buildTransportStation(ctx, fallbackGroup, plot);
      fallbackGroup.scale.setScalar(1.18);
      break;
    case 'manager':
      spriteW = 2.35;
      spriteH = 2.6;
      shadowR = 0.84;
      if (plot.manager) buildGreatPerson(ctx, fallbackGroup, plot.manager);
      fallbackGroup.scale.setScalar(1.18);
      break;
    default:
      break;
  }

  attachHybrid(ctx, g, fallbackGroup, `plot_${plot.id}`, spriteW, spriteH, shadowR);
}
