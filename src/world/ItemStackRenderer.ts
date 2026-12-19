import * as THREE from 'three';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { ALL_ITEM_IDS, ITEM_DEFS } from '../data/items';
import type { ItemId } from '../types/game';

interface ColoredSubGeometry {
  geometry: THREE.BufferGeometry;
  color: number;
}

/**
 * 複数のサブジオメトリを頂点カラー付き非インデックス BufferGeometry へ結合し、
 * 中間ジオメトリをすべて dispose() する。
 */
function mergeColoredGeometries(parts: ColoredSubGeometry[]): THREE.BufferGeometry {
  const prepared: { nonIndexed: THREE.BufferGeometry; color: THREE.Color; count: number }[] = [];
  let totalVertices = 0;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    const src = part.geometry;
    const nonIndexed = src.index ? src.toNonIndexed() : src;
    if (nonIndexed !== src) {
      src.dispose();
    }
    if (!nonIndexed.getAttribute('normal')) {
      nonIndexed.computeVertexNormals();
    }
    const posAttr = nonIndexed.getAttribute('position');
    const count = posAttr ? posAttr.count : 0;
    if (count > 0) {
      prepared.push({
        nonIndexed,
        color: new THREE.Color(part.color),
        count,
      });
      totalVertices += count;
    } else {
      nonIndexed.dispose();
    }
  }

  const positions = new Float32Array(totalVertices * 3);
  const normals = new Float32Array(totalVertices * 3);
  const colors = new Float32Array(totalVertices * 3);

  let offset = 0;
  for (let i = 0; i < prepared.length; i++) {
    const entry = prepared[i];
    if (!entry) continue;
    const posAttr = entry.nonIndexed.getAttribute('position');
    const normAttr = entry.nonIndexed.getAttribute('normal');
    const { r, g, b } = entry.color;

    for (let v = 0; v < entry.count; v++) {
      const idx = (offset + v) * 3;
      if (posAttr) {
        positions[idx] = posAttr.getX(v);
        positions[idx + 1] = posAttr.getY(v);
        positions[idx + 2] = posAttr.getZ(v);
      }
      if (normAttr) {
        normals[idx] = normAttr.getX(v);
        normals[idx + 1] = normAttr.getY(v);
        normals[idx + 2] = normAttr.getZ(v);
      } else {
        normals[idx] = 0;
        normals[idx + 1] = 1;
        normals[idx + 2] = 0;
      }
      colors[idx] = r;
      colors[idx + 1] = g;
      colors[idx + 2] = b;
    }

    offset += entry.count;
    entry.nonIndexed.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * アイテム種別ごとのプロシージャル・ローポリ3Dジオメトリを生成する。
 * テクスチャ読み込みなしで視認性の高い頂点カラー形状を返す（全29種対応）。
 */
export function createTypedItemGeometry(
  itemId: ItemId,
  fallbackCropColor?: number
): THREE.BufferGeometry {
  const def = ITEM_DEFS[itemId];
  const parts: ColoredSubGeometry[] = [];

  switch (itemId) {
    case 'raw_meat': {
      // ふっくらした赤身の塊＋白い脂身・サシの帯
      const base = new THREE.BoxGeometry(0.35, 0.115, 0.24);
      const plump = new THREE.BoxGeometry(0.39, 0.085, 0.20);
      const crown = new THREE.BoxGeometry(0.30, 0.135, 0.20);
      const fatCap = new THREE.BoxGeometry(0.36, 0.032, 0.055);
      fatCap.translate(0, 0.056, 0.055);
      const marbling = new THREE.BoxGeometry(0.058, 0.032, 0.21);
      marbling.translate(-0.075, 0.058, -0.005);

      parts.push(
        { geometry: base, color: def.primaryColor },
        { geometry: plump, color: def.primaryColor },
        { geometry: crown, color: def.primaryColor },
        { geometry: fatCap, color: def.secondaryColor },
        { geometry: marbling, color: def.secondaryColor }
      );
      break;
    }

    case 'cooked_meat': {
      // こんがり焼いた骨付き肉の塊＋両端から突き出す白い骨
      const roast = new THREE.CylinderGeometry(0.085, 0.092, 0.27, 10);
      roast.rotateZ(Math.PI / 2);
      roast.scale(1, 0.88, 1.08);

      const searBand = new THREE.CylinderGeometry(0.09, 0.09, 0.06, 10);
      searBand.rotateZ(Math.PI / 2);
      searBand.scale(1, 0.9, 1.1);

      const boneShaft = new THREE.CylinderGeometry(0.024, 0.024, 0.42, 8);
      boneShaft.rotateZ(Math.PI / 2);

      parts.push(
        { geometry: roast, color: def.primaryColor },
        { geometry: searBand, color: 0x8f3f12 },
        { geometry: boneShaft, color: def.secondaryColor }
      );

      const knobOffsets: [number, number][] = [
        [-0.21, -0.022],
        [-0.21, 0.022],
        [0.21, -0.022],
        [0.21, 0.022],
      ];
      for (let i = 0; i < knobOffsets.length; i++) {
        const pair = knobOffsets[i];
        if (!pair) continue;
        const knob = new THREE.SphereGeometry(0.033, 7, 6);
        knob.translate(pair[0], 0, pair[1]);
        parts.push({ geometry: knob, color: def.secondaryColor });
      }
      break;
    }

    case 'log': {
      // 樹皮の丸太本体＋切り口の年輪断面（両端）
      const bark = new THREE.CylinderGeometry(0.082, 0.086, 0.40, 10);
      bark.rotateZ(Math.PI / 2);

      const innerWood = new THREE.CylinderGeometry(0.068, 0.072, 0.412, 10);
      innerWood.rotateZ(Math.PI / 2);

      parts.push(
        { geometry: bark, color: def.primaryColor },
        { geometry: innerWood, color: def.secondaryColor }
      );
      break;
    }

    case 'lumber': {
      // 製材された平らな板材の束（2×2段）＋焦げ茶の結束バンド
      const plankOffsets: [number, number][] = [
        [-0.03, -0.068],
        [-0.03, 0.068],
        [0.03, -0.068],
        [0.03, 0.068],
      ];
      for (let i = 0; i < plankOffsets.length; i++) {
        const pair = plankOffsets[i];
        if (!pair) continue;
        const plank = new THREE.BoxGeometry(0.40, 0.052, 0.122);
        plank.translate(0, pair[0], pair[1]);
        parts.push({ geometry: plank, color: def.primaryColor });
      }
      const strapPositions = [-0.11, 0.11];
      for (let i = 0; i < strapPositions.length; i++) {
        const sx = strapPositions[i] ?? 0;
        const strap = new THREE.BoxGeometry(0.034, 0.122, 0.27);
        strap.translate(sx, 0, 0);
        parts.push({ geometry: strap, color: def.secondaryColor });
      }
      break;
    }

    case 'fish': {
      // 鮮魚：青い魚体＋白い腹部＋尾びれ・背びれ＋目
      const body = new THREE.OctahedronGeometry(0.14, 1);
      body.scale(1.45, 0.46, 0.72);
      body.translate(0.02, 0.008, 0);

      const belly = new THREE.BoxGeometry(0.24, 0.045, 0.12);
      belly.translate(0.03, -0.025, 0);

      const tail = new THREE.ConeGeometry(0.078, 0.14, 4);
      tail.rotateZ(-Math.PI / 2);
      tail.scale(1.0, 0.48, 1.15);
      tail.translate(-0.19, 0, 0);

      const fin = new THREE.BoxGeometry(0.11, 0.028, 0.045);
      fin.translate(0.0, 0.048, -0.02);

      const eye = new THREE.SphereGeometry(0.018, 6, 5);
      eye.translate(0.15, 0.026, 0.045);

      parts.push(
        { geometry: body, color: def.primaryColor },
        { geometry: belly, color: def.secondaryColor },
        { geometry: tail, color: 0x266aa8 },
        { geometry: fin, color: 0x266aa8 },
        { geometry: eye, color: 0x161b22 }
      );
      break;
    }

    case 'iron_ore': {
      // 鉄鉱石：多面体の母岩に赤錆色の鉄脈が覗く塊
      const mainRock = new THREE.DodecahedronGeometry(0.145, 0);
      mainRock.scale(1.25, 0.62, 1.0);
      mainRock.translate(-0.02, 0, 0);

      const sideRock = new THREE.OctahedronGeometry(0.105, 0);
      sideRock.scale(1.1, 0.68, 0.9);
      sideRock.translate(0.11, -0.01, 0.04);

      const veinA = new THREE.BoxGeometry(0.10, 0.08, 0.08);
      veinA.rotateY(0.5);
      veinA.translate(-0.05, 0.035, 0.05);

      const veinB = new THREE.OctahedronGeometry(0.065, 0);
      veinB.translate(0.08, 0.035, -0.04);

      parts.push(
        { geometry: mainRock, color: def.primaryColor },
        { geometry: sideRock, color: 0x454d58 },
        { geometry: veinA, color: def.secondaryColor },
        { geometry: veinB, color: 0xd98a4e }
      );
      break;
    }

    case 'charcoal': {
      // 木炭：黒炭の丸棒束＋結束紐＋ほのかな赤熾きの断面
      const offsets: [number, number][] = [
        [-0.025, -0.055],
        [-0.025, 0.055],
        [0.032, 0.0],
      ];
      for (let i = 0; i < offsets.length; i++) {
        const pair = offsets[i];
        if (!pair) continue;
        const stick = new THREE.CylinderGeometry(0.046, 0.048, 0.36, 7);
        stick.rotateZ(Math.PI / 2);
        stick.translate(0, pair[0], pair[1]);
        parts.push({ geometry: stick, color: def.primaryColor });
      }
      const ember = new THREE.CylinderGeometry(0.032, 0.032, 0.372, 7);
      ember.rotateZ(Math.PI / 2);
      ember.translate(0, 0.032, 0);

      const rope = new THREE.BoxGeometry(0.042, 0.125, 0.21);
      parts.push(
        { geometry: ember, color: def.secondaryColor },
        { geometry: rope, color: 0xc29b62 }
      );
      break;
    }

    case 'katana': {
      // 日本刀：銀色の細身刀身＋金鍔＋赤柄巻き＋黒鞘ベース
      const blade = new THREE.BoxGeometry(0.32, 0.022, 0.052);
      blade.translate(0.07, 0.022, -0.015);

      const tip = new THREE.ConeGeometry(0.03, 0.075, 4);
      tip.rotateZ(-Math.PI / 2);
      tip.scale(1.0, 0.45, 0.9);
      tip.translate(0.255, 0.022, -0.015);

      const guard = new THREE.CylinderGeometry(0.045, 0.045, 0.022, 8);
      guard.rotateZ(Math.PI / 2);
      guard.translate(-0.095, 0.022, -0.015);

      const hilt = new THREE.BoxGeometry(0.12, 0.034, 0.044);
      hilt.translate(-0.165, 0.022, -0.015);

      const scabbard = new THREE.BoxGeometry(0.38, 0.038, 0.068);
      scabbard.translate(0.01, -0.028, 0.042);

      parts.push(
        { geometry: blade, color: def.primaryColor },
        { geometry: tip, color: 0xf4f9ff },
        { geometry: guard, color: 0xe6b843 },
        { geometry: hilt, color: def.secondaryColor },
        { geometry: scabbard, color: 0x222630 }
      );
      break;
    }

    case 'raw_stone': {
      // 原石：切り出された花崗岩ブロック＋角の荒削りハイライト
      const block = new THREE.BoxGeometry(0.34, 0.135, 0.24);
      const topFacet = new THREE.BoxGeometry(0.27, 0.035, 0.18);
      topFacet.translate(-0.02, 0.068, 0.01);
      const chip = new THREE.DodecahedronGeometry(0.085, 0);
      chip.scale(1.2, 0.7, 0.9);
      chip.translate(0.12, 0.01, -0.05);

      parts.push(
        { geometry: block, color: def.primaryColor },
        { geometry: topFacet, color: def.secondaryColor },
        { geometry: chip, color: 0x717b86 }
      );
      break;
    }

    case 'roof_tile': {
      // 石材・瓦：重なり合ういぶし銀の曲線瓦スタック＋丸瓦端
      const bottomTile = new THREE.BoxGeometry(0.38, 0.042, 0.25);
      bottomTile.translate(0, -0.032, 0);

      const midTile = new THREE.BoxGeometry(0.36, 0.038, 0.23);
      midTile.translate(0, 0.012, 0);

      const ridgeL = new THREE.CylinderGeometry(0.036, 0.036, 0.37, 8);
      ridgeL.rotateZ(Math.PI / 2);
      ridgeL.translate(0, 0.042, -0.075);

      const ridgeR = new THREE.CylinderGeometry(0.036, 0.036, 0.37, 8);
      ridgeR.rotateZ(Math.PI / 2);
      ridgeR.translate(0, 0.042, 0.075);

      const cap = new THREE.CylinderGeometry(0.032, 0.032, 0.035, 8);
      cap.rotateZ(Math.PI / 2);
      cap.translate(0.185, 0.042, 0);

      parts.push(
        { geometry: bottomTile, color: def.primaryColor },
        { geometry: midTile, color: 0x52606e },
        { geometry: ridgeL, color: def.primaryColor },
        { geometry: ridgeR, color: def.primaryColor },
        { geometry: cap, color: def.secondaryColor }
      );
      break;
    }

    case 'cocoon': {
      // 繭：浅い木製トレイに並んだ純白の楕円繭
      const tray = new THREE.BoxGeometry(0.38, 0.036, 0.26);
      tray.translate(0, -0.038, 0);

      const rimL = new THREE.BoxGeometry(0.38, 0.055, 0.022);
      rimL.translate(0, -0.022, -0.12);
      const rimR = new THREE.BoxGeometry(0.38, 0.055, 0.022);
      rimR.translate(0, -0.022, 0.12);

      parts.push(
        { geometry: tray, color: def.secondaryColor },
        { geometry: rimL, color: 0xa67c46 },
        { geometry: rimR, color: 0xa67c46 }
      );

      const cocoonPos: [number, number][] = [
        [-0.10, -0.05],
        [0.0, -0.05],
        [0.10, -0.05],
        [-0.06, 0.05],
        [0.06, 0.05],
      ];
      for (let i = 0; i < cocoonPos.length; i++) {
        const pair = cocoonPos[i];
        if (!pair) continue;
        const egg = new THREE.SphereGeometry(0.052, 8, 6);
        egg.scale(1.15, 0.85, 0.85);
        egg.translate(pair[0], 0.015, pair[1]);
        parts.push({ geometry: egg, color: def.primaryColor });
      }
      break;
    }

    case 'coal': {
      // 石炭：艶のある漆黒の角ばった炭塊クラスター
      const chunkA = new THREE.DodecahedronGeometry(0.125, 0);
      chunkA.scale(1.2, 0.65, 1.0);
      chunkA.translate(-0.06, 0, -0.02);

      const chunkB = new THREE.OctahedronGeometry(0.11, 0);
      chunkB.scale(1.15, 0.72, 0.95);
      chunkB.translate(0.09, 0.01, 0.03);

      const chunkC = new THREE.BoxGeometry(0.13, 0.09, 0.11);
      chunkC.rotateY(0.6);
      chunkC.translate(0.01, 0.03, -0.04);

      const sheen = new THREE.BoxGeometry(0.09, 0.03, 0.08);
      sheen.rotateY(0.35);
      sheen.translate(-0.05, 0.06, 0.01);

      parts.push(
        { geometry: chunkA, color: def.primaryColor },
        { geometry: chunkB, color: 0x2c323d },
        { geometry: chunkC, color: def.primaryColor },
        { geometry: sheen, color: def.secondaryColor }
      );
      break;
    }

    case 'raw_silk': {
      // 高品質生糸：光沢あるクリーム色の生糸束＋紅色の帯締め
      const skeinOffsets = [-0.072, 0, 0.072];
      for (let i = 0; i < skeinOffsets.length; i++) {
        const oz = skeinOffsets[i] ?? 0;
        const skein = new THREE.CylinderGeometry(0.046, 0.046, 0.38, 8);
        skein.rotateZ(Math.PI / 2);
        skein.scale(1.0, 0.88, 1.0);
        skein.translate(0, 0, oz);
        parts.push({ geometry: skein, color: def.primaryColor });
      }
      const band = new THREE.BoxGeometry(0.075, 0.098, 0.245);
      const goldTrim = new THREE.BoxGeometry(0.022, 0.104, 0.252);
      parts.push(
        { geometry: band, color: def.secondaryColor },
        { geometry: goldTrim, color: 0xf2c94c }
      );
      break;
    }

    case 'brick_steel': {
      // 赤レンガ・鋼鉄：赤レンガ2段＋上面に鋼鉄インゴットバー
      const brickA = new THREE.BoxGeometry(0.36, 0.062, 0.11);
      brickA.translate(0, -0.032, -0.062);

      const brickB = new THREE.BoxGeometry(0.36, 0.062, 0.11);
      brickB.translate(0, -0.032, 0.062);

      const steelBar = new THREE.BoxGeometry(0.38, 0.054, 0.11);
      steelBar.translate(0, 0.032, 0);

      const steelFlange = new THREE.BoxGeometry(0.38, 0.018, 0.155);
      steelFlange.translate(0, 0.055, 0);

      parts.push(
        { geometry: brickA, color: def.primaryColor },
        { geometry: brickB, color: 0xa33a2b },
        { geometry: steelBar, color: def.secondaryColor },
        { geometry: steelFlange, color: 0xa8b6c4 }
      );
      break;
    }

    case 'rare_metal': {
      // レアメタル：ダーク鉱床から生えるシアン＆バイオレットの結晶クラスター
      const base = new THREE.CylinderGeometry(0.15, 0.17, 0.045, 6);
      base.translate(0, -0.048, 0);

      const spireMain = new THREE.OctahedronGeometry(0.095, 0);
      spireMain.scale(0.75, 1.35, 0.75);
      spireMain.translate(-0.02, 0.03, 0);

      const spireLeft = new THREE.OctahedronGeometry(0.075, 0);
      spireLeft.scale(0.65, 1.15, 0.65);
      spireLeft.rotateZ(0.32);
      spireLeft.translate(-0.11, 0.01, 0.04);

      const spireRight = new THREE.OctahedronGeometry(0.08, 0);
      spireRight.scale(0.68, 1.2, 0.68);
      spireRight.rotateZ(-0.28);
      spireRight.translate(0.10, 0.02, -0.03);

      parts.push(
        { geometry: base, color: 0x262d3d },
        { geometry: spireMain, color: def.primaryColor },
        { geometry: spireLeft, color: def.secondaryColor },
        { geometry: spireRight, color: 0x62f2ff }
      );
      break;
    }

    case 'energy_cell': {
      // エネルギーセル：ダークチタン両端キャップ＋ネオングリーン／シアンの発光コア筒
      const core = new THREE.CylinderGeometry(0.068, 0.068, 0.28, 10);
      core.rotateZ(Math.PI / 2);

      const capL = new THREE.CylinderGeometry(0.078, 0.078, 0.065, 10);
      capL.rotateZ(Math.PI / 2);
      capL.translate(-0.16, 0, 0);

      const capR = new THREE.CylinderGeometry(0.078, 0.078, 0.065, 10);
      capR.rotateZ(Math.PI / 2);
      capR.translate(0.16, 0, 0);

      const ringMid = new THREE.CylinderGeometry(0.076, 0.076, 0.032, 10);
      ringMid.rotateZ(Math.PI / 2);

      const terminal = new THREE.CylinderGeometry(0.035, 0.035, 0.04, 8);
      terminal.rotateZ(Math.PI / 2);
      terminal.translate(0.205, 0, 0);

      parts.push(
        { geometry: core, color: def.primaryColor },
        { geometry: capL, color: def.secondaryColor },
        { geometry: capR, color: def.secondaryColor },
        { geometry: ringMid, color: 0x38e8ff },
        { geometry: terminal, color: 0xdbe7f3 }
      );
      break;
    }

    case 'ai_chip': {
      // AIチップ：エメラルド基板＋金ピン列＋中央ダークシリコン＆金ライン
      const board = new THREE.BoxGeometry(0.32, 0.038, 0.26);
      const die = new THREE.BoxGeometry(0.15, 0.044, 0.13);
      die.translate(0, 0.018, 0);

      const goldTrace = new THREE.BoxGeometry(0.07, 0.012, 0.07);
      goldTrace.translate(0, 0.042, 0);

      const pinsN = new THREE.BoxGeometry(0.24, 0.022, 0.026);
      pinsN.translate(0, -0.004, -0.14);
      const pinsS = new THREE.BoxGeometry(0.24, 0.022, 0.026);
      pinsS.translate(0, -0.004, 0.14);
      const pinsW = new THREE.BoxGeometry(0.026, 0.022, 0.18);
      pinsW.translate(-0.17, -0.004, 0);
      const pinsE = new THREE.BoxGeometry(0.026, 0.022, 0.18);
      pinsE.translate(0.17, -0.004, 0);

      parts.push(
        { geometry: board, color: def.primaryColor },
        { geometry: die, color: 0x1b2430 },
        { geometry: goldTrace, color: def.secondaryColor },
        { geometry: pinsN, color: def.secondaryColor },
        { geometry: pinsS, color: def.secondaryColor },
        { geometry: pinsW, color: def.secondaryColor },
        { geometry: pinsE, color: def.secondaryColor }
      );
      break;
    }

    case 'smart_ev': {
      // 家電・EV：流線型の白×シアン小型EVモジュール＋4輪
      const chassis = new THREE.BoxGeometry(0.36, 0.068, 0.21);
      chassis.translate(0, -0.01, 0);

      const cabin = new THREE.BoxGeometry(0.20, 0.056, 0.17);
      cabin.translate(-0.01, 0.044, 0);

      const lightBar = new THREE.BoxGeometry(0.026, 0.024, 0.19);
      lightBar.translate(0.175, 0.005, 0);

      parts.push(
        { geometry: chassis, color: def.primaryColor },
        { geometry: cabin, color: def.secondaryColor },
        { geometry: lightBar, color: 0x7ff6ff }
      );

      const wheelCoords: [number, number][] = [
        [-0.11, -0.105],
        [0.11, -0.105],
        [-0.11, 0.105],
        [0.11, 0.105],
      ];
      for (let i = 0; i < wheelCoords.length; i++) {
        const pair = wheelCoords[i];
        if (!pair) continue;
        const wheel = new THREE.CylinderGeometry(0.036, 0.036, 0.028, 8);
        wheel.rotateX(Math.PI / 2);
        wheel.translate(pair[0], -0.042, pair[1]);
        parts.push({ geometry: wheel, color: 0x222a36 });
      }
      break;
    }

    case 'precision_unit': {
      // 精密ユニット：チタン外装フレーム＋中央シアンホログラムコア＋ギア突起
      const frame = new THREE.BoxGeometry(0.32, 0.095, 0.24);
      const coreRing = new THREE.CylinderGeometry(0.075, 0.075, 0.112, 10);
      const hub = new THREE.CylinderGeometry(0.042, 0.042, 0.124, 8);

      const sidePodL = new THREE.BoxGeometry(0.055, 0.07, 0.14);
      sidePodL.translate(-0.175, 0, 0);
      const sidePodR = new THREE.BoxGeometry(0.055, 0.07, 0.14);
      sidePodR.translate(0.175, 0, 0);

      parts.push(
        { geometry: frame, color: def.primaryColor },
        { geometry: coreRing, color: def.secondaryColor },
        { geometry: hub, color: 0x243447 },
        { geometry: sidePodL, color: 0x7e92a8 },
        { geometry: sidePodR, color: 0x7e92a8 }
      );
      break;
    }

    case 'clay_pot': {
      // 縄文粘土・土器：くびれのある赤土の深鉢＋縄目模様の帯＋耳飾り
      const body = new THREE.CylinderGeometry(0.115, 0.082, 0.145, 9);
      const rim = new THREE.CylinderGeometry(0.135, 0.112, 0.042, 9);
      rim.translate(0, 0.072, 0);
      const cordBand = new THREE.CylinderGeometry(0.118, 0.112, 0.032, 9);
      cordBand.translate(0, 0.012, 0);
      const handleL = new THREE.BoxGeometry(0.036, 0.052, 0.036);
      handleL.translate(-0.125, 0.072, 0);
      const handleR = new THREE.BoxGeometry(0.036, 0.052, 0.036);
      handleR.translate(0.125, 0.072, 0);

      parts.push(
        { geometry: body, color: def.primaryColor },
        { geometry: rim, color: 0xd98c5b },
        { geometry: cordBand, color: def.secondaryColor },
        { geometry: handleL, color: def.secondaryColor },
        { geometry: handleR, color: def.secondaryColor }
      );
      break;
    }

    case 'obsidian': {
      // 黒曜石：漆黒の鋭利な火山ガラス片クラスター＋青灰色の光沢エッジ
      const base = new THREE.DodecahedronGeometry(0.115, 0);
      base.scale(1.25, 0.45, 1.0);
      base.translate(0, -0.025, 0);

      const bladeMain = new THREE.OctahedronGeometry(0.105, 0);
      bladeMain.scale(0.65, 1.15, 0.45);
      bladeMain.rotateZ(-0.22);
      bladeMain.translate(-0.02, 0.035, 0);

      const bladeSide = new THREE.OctahedronGeometry(0.085, 0);
      bladeSide.scale(0.6, 1.0, 0.42);
      bladeSide.rotateZ(0.35);
      bladeSide.translate(0.095, 0.015, 0.03);

      const edgeHighlight = new THREE.BoxGeometry(0.035, 0.11, 0.025);
      edgeHighlight.rotateZ(-0.22);
      edgeHighlight.translate(-0.045, 0.045, 0.028);

      parts.push(
        { geometry: base, color: 0x1a1d26 },
        { geometry: bladeMain, color: def.primaryColor },
        { geometry: bladeSide, color: 0x33394c },
        { geometry: edgeHighlight, color: def.secondaryColor }
      );
      break;
    }

    case 'jade_magatama': {
      // 翡翠の勾玉：麻布台座の上で輝くエメラルド色の湾曲勾玉＋穿孔ハイライト
      const cloth = new THREE.BoxGeometry(0.34, 0.032, 0.24);
      cloth.translate(0, -0.045, 0);

      const head = new THREE.SphereGeometry(0.072, 8, 6);
      head.scale(1.15, 0.72, 1.05);
      head.translate(-0.055, 0.008, -0.015);

      const curve = new THREE.SphereGeometry(0.056, 8, 6);
      curve.scale(1.25, 0.68, 0.9);
      curve.translate(0.035, 0.006, 0.025);

      const tail = new THREE.ConeGeometry(0.042, 0.11, 6);
      tail.rotateZ(-Math.PI / 2 - 0.35);
      tail.scale(1.0, 0.68, 0.9);
      tail.translate(0.11, 0.004, -0.015);

      const beadHole = new THREE.CylinderGeometry(0.022, 0.022, 0.068, 8);
      beadHole.translate(-0.058, 0.015, -0.015);

      parts.push(
        { geometry: cloth, color: 0xe9dec7 },
        { geometry: head, color: def.primaryColor },
        { geometry: curve, color: 0x25b562 },
        { geometry: tail, color: def.primaryColor },
        { geometry: beadHole, color: def.secondaryColor }
      );
      break;
    }

    case 'tea_leaf': {
      // 宇治茶葉：竹籠トレイにこんもり盛られた新緑の茶葉束＋和紙の帯紐
      const basket = new THREE.BoxGeometry(0.36, 0.042, 0.24);
      basket.translate(0, -0.038, 0);

      const moundA = new THREE.DodecahedronGeometry(0.105, 0);
      moundA.scale(1.35, 0.56, 1.05);
      moundA.translate(-0.04, 0.015, 0);

      const moundB = new THREE.DodecahedronGeometry(0.09, 0);
      moundB.scale(1.2, 0.58, 0.95);
      moundB.translate(0.085, 0.012, 0.02);

      const budAccent = new THREE.BoxGeometry(0.14, 0.026, 0.085);
      budAccent.rotateY(0.4);
      budAccent.translate(0.0, 0.056, -0.01);

      parts.push(
        { geometry: basket, color: 0xb88b4a },
        { geometry: moundA, color: def.primaryColor },
        { geometry: moundB, color: 0x3b8a24 },
        { geometry: budAccent, color: def.secondaryColor }
      );
      break;
    }

    case 'ukiyoe_scroll': {
      // 浮世絵版木：桜材の彫刻版木＋広げた和紙巻物＋藍色波模様＋軸棒
      const woodBlock = new THREE.BoxGeometry(0.36, 0.052, 0.24);
      woodBlock.translate(0, -0.028, 0);

      const paper = new THREE.BoxGeometry(0.30, 0.018, 0.19);
      paper.translate(0, 0.008, 0);

      const waveInk = new THREE.BoxGeometry(0.22, 0.014, 0.11);
      waveInk.translate(0.01, 0.018, 0.01);

      const redSeal = new THREE.BoxGeometry(0.042, 0.016, 0.042);
      redSeal.translate(-0.10, 0.019, -0.05);

      const scrollRoll = new THREE.CylinderGeometry(0.036, 0.036, 0.24, 8);
      scrollRoll.rotateX(Math.PI / 2);
      scrollRoll.translate(-0.155, 0.025, 0);

      parts.push(
        { geometry: woodBlock, color: 0x9c6638 },
        { geometry: paper, color: def.primaryColor },
        { geometry: waveInk, color: def.secondaryColor },
        { geometry: redSeal, color: 0xd9383a },
        { geometry: scrollRoll, color: 0xe6cfa8 }
      );
      break;
    }

    case 'steam_gear': {
      // 蒸気歯車：真鍮の円盤＋放射状の6枚歯＋鋼鉄の軸ハブ
      const wheel = new THREE.CylinderGeometry(0.135, 0.135, 0.068, 12);
      const hub = new THREE.CylinderGeometry(0.055, 0.055, 0.105, 8);
      parts.push(
        { geometry: wheel, color: def.primaryColor },
        { geometry: hub, color: def.secondaryColor }
      );
      for (let t = 0; t < 3; t++) {
        const bar = new THREE.BoxGeometry(0.35, 0.058, 0.058);
        bar.rotateY((t * Math.PI) / 3);
        parts.push({ geometry: bar, color: 0xe0ac4a });
      }
      break;
    }

    case 'gas_lamp': {
      // ガス灯硝子：鋳鉄の台座と笠＋暖色に輝く硝子グローブ
      const base = new THREE.CylinderGeometry(0.11, 0.13, 0.038, 8);
      base.translate(0, -0.055, 0);

      const globe = new THREE.CylinderGeometry(0.095, 0.085, 0.105, 8);
      globe.translate(0, 0.01, 0);

      const cap = new THREE.ConeGeometry(0.115, 0.052, 8);
      cap.translate(0, 0.082, 0);

      const ribA = new THREE.BoxGeometry(0.21, 0.105, 0.022);
      ribA.translate(0, 0.01, 0);
      const ribB = new THREE.BoxGeometry(0.022, 0.105, 0.21);
      ribB.translate(0, 0.01, 0);

      parts.push(
        { geometry: base, color: def.secondaryColor },
        { geometry: globe, color: def.primaryColor },
        { geometry: cap, color: def.secondaryColor },
        { geometry: ribA, color: 0x263240 },
        { geometry: ribB, color: 0x263240 }
      );
      break;
    }

    case 'solar_crystal': {
      // 太陽結晶：シアン枠の六角ベース＋黄金に輝く太陽光結晶プリズム群
      const frame = new THREE.CylinderGeometry(0.16, 0.17, 0.042, 6);
      frame.translate(0, -0.045, 0);

      const mainPrism = new THREE.OctahedronGeometry(0.095, 0);
      mainPrism.scale(0.9, 1.15, 0.9);
      mainPrism.translate(0, 0.032, 0);

      const sidePrismL = new THREE.OctahedronGeometry(0.068, 0);
      sidePrismL.scale(0.8, 1.0, 0.8);
      sidePrismL.rotateZ(0.32);
      sidePrismL.translate(-0.10, 0.01, 0.02);

      const sidePrismR = new THREE.OctahedronGeometry(0.068, 0);
      sidePrismR.scale(0.8, 1.0, 0.8);
      sidePrismR.rotateZ(-0.32);
      sidePrismR.translate(0.10, 0.01, -0.02);

      parts.push(
        { geometry: frame, color: def.secondaryColor },
        { geometry: mainPrism, color: def.primaryColor },
        { geometry: sidePrismL, color: 0xffd95a },
        { geometry: sidePrismR, color: 0xff9f1c }
      );
      break;
    }

    case 'quantum_core': {
      // 量子コア：ダークベース＋中央バイオレット八面体＋交差するネオンミント制御リング
      const pedestal = new THREE.CylinderGeometry(0.135, 0.15, 0.038, 8);
      pedestal.translate(0, -0.055, 0);

      const core = new THREE.OctahedronGeometry(0.082, 0);
      core.translate(0, 0.022, 0);

      const ringA = new THREE.TorusGeometry(0.115, 0.016, 6, 12);
      ringA.rotateX(Math.PI / 3);
      ringA.translate(0, 0.022, 0);

      const ringB = new THREE.TorusGeometry(0.115, 0.016, 6, 12);
      ringB.rotateY(Math.PI / 3);
      ringB.rotateX(-Math.PI / 4);
      ringB.translate(0, 0.022, 0);

      parts.push(
        { geometry: pedestal, color: 0x202738 },
        { geometry: core, color: def.primaryColor },
        { geometry: ringA, color: def.secondaryColor },
        { geometry: ringB, color: 0x62f2ff }
      );
      break;
    }

    case 'crop':
    default: {
      // 収穫物・汎用物資の木箱／束＋補強バンド
      const bodyColor = fallbackCropColor ?? def.primaryColor;
      const crate = new THREE.BoxGeometry(0.40, 0.13, 0.26);
      const strapL = new THREE.BoxGeometry(0.048, 0.138, 0.27);
      strapL.translate(-0.095, 0, 0);
      const strapR = new THREE.BoxGeometry(0.048, 0.138, 0.27);
      strapR.translate(0.095, 0, 0);

      parts.push(
        { geometry: crate, color: bodyColor },
        { geometry: strapL, color: def.secondaryColor },
        { geometry: strapR, color: def.secondaryColor }
      );
      break;
    }
  }

  return mergeColoredGeometries(parts);
}

/**
 * 全アイテム種別を1セットで描画するマルチ InstancedMesh プール。
 * フレーム毎のオブジェクト生成を一切行わず、余剰スロットのみゼロスケールで隠蔽し、
 * 未使用時代のアイテムは visible=false にしてドローコールを完全削減する。
 */
export class MultiItemInstancedPool {
  public readonly group = new THREE.Group();

  private readonly maxInstancesPerItem: number;
  private readonly material: THREE.MeshToonMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly meshes: Record<ItemId, THREE.InstancedMesh>;
  private readonly activeCounts: Record<ItemId, number>;
  private readonly prevCounts: Record<ItemId, number>;
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(
    palette: ToonMaterialPalette,
    maxInstancesPerItem: number,
    fallbackCropColor?: number,
    castShadow = true
  ) {
    this.maxInstancesPerItem = Math.max(1, maxInstancesPerItem);
    const refMat = palette.toon('__item_pool_grad_ref__', 0xffffff);
    this.material = new THREE.MeshToonMaterial({
      color: 0xffffff,
      vertexColors: true,
      gradientMap: refMat.gradientMap,
      emissive: new THREE.Color(0x1f1f1f),
      emissiveIntensity: 0.12,
    });

    const created = {} as Record<ItemId, THREE.InstancedMesh>;
    const active = {} as Record<ItemId, number>;
    const prev = {} as Record<ItemId, number>;
    for (let i = 0; i < ALL_ITEM_IDS.length; i++) {
      const itemId = ALL_ITEM_IDS[i];
      if (!itemId) continue;
      const geo = createTypedItemGeometry(itemId, fallbackCropColor);
      this.geometries.push(geo);

      const mesh = new THREE.InstancedMesh(geo, this.material, this.maxInstancesPerItem);
      mesh.castShadow = castShadow;
      mesh.frustumCulled = false;
      mesh.visible = false;
      for (let slot = 0; slot < this.maxInstancesPerItem; slot++) {
        mesh.setMatrixAt(slot, this.hiddenMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      created[itemId] = mesh;
      active[itemId] = 0;
      prev[itemId] = 0;
      this.group.add(mesh);
    }
    this.meshes = created;
    this.activeCounts = active;
    this.prevCounts = prev;
  }

  /** フレーム描画の開始（各アイテムのアクティブ数をリセット） */
  public beginFrame(): void {
    for (let i = 0; i < ALL_ITEM_IDS.length; i++) {
      const itemId = ALL_ITEM_IDS[i];
      if (!itemId) continue;
      this.activeCounts[itemId] = 0;
    }
  }

  /** 指定アイテムの変換行列をプールへ積む */
  public pushInstance(itemId: ItemId, matrix: THREE.Matrix4): void {
    const idx = this.activeCounts[itemId];
    if (idx >= this.maxInstancesPerItem) return;
    this.meshes[itemId].setMatrixAt(idx, matrix);
    this.activeCounts[itemId] = idx + 1;
  }

  /** フレーム描画の確定（余剰スロットのみ隠し、非アクティブ種別は visible=false でドローコール0に抑える） */
  public endFrame(): void {
    for (let i = 0; i < ALL_ITEM_IDS.length; i++) {
      const itemId = ALL_ITEM_IDS[i];
      if (!itemId) continue;
      const curr = this.activeCounts[itemId];
      const prev = this.prevCounts[itemId];
      const mesh = this.meshes[itemId];

      for (let slot = curr; slot < prev; slot++) {
        mesh.setMatrixAt(slot, this.hiddenMatrix);
      }
      mesh.visible = curr > 0;
      if (curr > 0 || prev > 0) {
        mesh.instanceMatrix.needsUpdate = true;
      }
      this.prevCounts[itemId] = curr;
    }
  }

  /** 全ジオメトリ・マテリアル・InstancedMesh を破棄 */
  public dispose(): void {
    for (let i = 0; i < ALL_ITEM_IDS.length; i++) {
      const itemId = ALL_ITEM_IDS[i];
      if (!itemId) continue;
      this.meshes[itemId].dispose();
    }
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i]?.dispose();
    }
    this.geometries.length = 0;
    this.material.dispose();
  }
}
