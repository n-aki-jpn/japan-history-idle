import * as THREE from 'three';
import type { AssetManager, HybridSpriteHandle } from '../core/AssetManager';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import type { EraId } from '../types/game';

/**
 * フィールドに出現するVIP歴史クイズキャラクター。
 * 黄金の衣装と王冠をまとい、足元の回転オーラと揺れる吹き出しスプライトで存在を知らせる。
 */
export class VipVisitor {
  private static readonly INTERACT_RADIUS = 1.15;
  private static readonly BUBBLE_BASE_Y = 2.28;
  private static readonly BUBBLE_WIDTH = 3.05;
  private static readonly BUBBLE_HEIGHT = 0.80;

  public readonly group = new THREE.Group();

  private readonly posX: number;
  private readonly posZ: number;
  private readonly bodyPivot = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly auraGroup = new THREE.Group();
  private readonly bubbleSprite: THREE.Sprite;
  private readonly scratchProj = new THREE.Vector3();

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly hybridSprite: HybridSpriteHandle | null = null;
  private fallbackShadowMesh: THREE.Mesh | null = null;

  private active = false;
  private spawnTimer = 0;

  constructor(
    palette: ToonMaterialPalette,
    posX = -1.65,
    posZ = 2.25,
    eraId?: EraId,
    assetManager?: AssetManager
  ) {
    this.posX = posX;
    this.posZ = posZ;
    this.group.position.set(this.posX, 0, this.posZ);
    this.group.visible = false;

    // キャラクター本体はアイソメトリックカメラ方向（南東）へ向ける
    this.bodyPivot.rotation.y = Math.PI * 0.25;
    this.group.add(this.bodyPivot);

    this.buildCharacter(palette);
    if (eraId && assetManager) {
      this.hybridSprite = assetManager.attachHybridSprite({
        parent: this.group,
        fallbackObj: this.bodyPivot,
        era: eraId,
        id: 'vip',
        width: 1.6,
        height: 1.85,
        shadowRadius: 0.46,
      });
    }
    this.buildAuraRing(palette);
    this.bubbleSprite = this.buildSpeechBubble();
    this.group.add(this.bubbleSprite);
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.ownedGeometries.push(g);
    return g;
  }

  private buildCharacter(palette: ToonMaterialPalette): void {
    const skinMat = palette.toon('vip_skin', 0xffd7b5);
    const hairMat = palette.toon('vip_hair', 0x2f241f);
    const eyeMat = palette.basic('vip_eye', { color: 0x1e1815 });
    const robeMat = palette.toon('vip_gold_robe', 0xf4be37, 0x7a5000, 0.16);
    const collarMat = palette.toon('vip_collar', 0xfff6dc);
    const sashMat = palette.toon('vip_sash', 0xc8372d);
    const crownMat = palette.toon('vip_crown', 0xffe048, 0xb8860b, 0.28);
    const gemMat = palette.basic('vip_gem', { color: 0x38e8ff });
    const shadowMat = palette.basic('vip_shadow', {
      color: 0x0b2218,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });

    // 接地影
    const shadowGeo = this.geo(new THREE.CircleGeometry(0.46, 20));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.02;
    this.fallbackShadowMesh = shadowMesh;
    this.group.add(shadowMesh);

    const addPart = (
      geometry: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      cast = true
    ): THREE.Mesh => {
      const m = new THREE.Mesh(this.geo(geometry), mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      this.bodyPivot.add(m);
      return m;
    };

    // 黄金のローブ（胴体＋裾＋襟＋赤い帯）
    addPart(new THREE.CylinderGeometry(0.24, 0.38, 0.54, 14), robeMat, 0, 0.43, 0);
    addPart(new THREE.CylinderGeometry(0.26, 0.28, 0.1, 14), collarMat, 0, 0.68, 0, false);
    addPart(new THREE.CylinderGeometry(0.31, 0.33, 0.1, 14), sashMat, 0, 0.38, 0, false);
    addPart(new THREE.BoxGeometry(0.34, 0.42, 0.08), robeMat, 0, 0.46, -0.22);

    // 脚・履物
    const legGeo = this.geo(new THREE.CapsuleGeometry(0.075, 0.14, 4, 8));
    const leftLeg = new THREE.Mesh(legGeo, collarMat);
    leftLeg.position.set(-0.12, 0.12, 0);
    leftLeg.castShadow = true;
    const rightLeg = new THREE.Mesh(legGeo, collarMat);
    rightLeg.position.set(0.12, 0.12, 0);
    rightLeg.castShadow = true;
    this.bodyPivot.add(leftLeg, rightLeg);

    // 腕（右手は大きく振って呼びかける）
    const armGeo = this.geo(new THREE.CapsuleGeometry(0.072, 0.17, 4, 8));
    const leftArmMesh = new THREE.Mesh(armGeo, robeMat);
    leftArmMesh.position.y = -0.11;
    leftArmMesh.castShadow = true;
    this.leftArm.position.set(-0.33, 0.62, 0);
    this.leftArm.add(leftArmMesh);
    this.bodyPivot.add(this.leftArm);

    const rightArmMesh = new THREE.Mesh(armGeo, robeMat);
    rightArmMesh.position.y = 0.11;
    rightArmMesh.castShadow = true;
    this.rightArm.position.set(0.33, 0.62, 0);
    this.rightArm.add(rightArmMesh);
    this.bodyPivot.add(this.rightArm);

    // 頭部・目・髪
    addPart(new THREE.SphereGeometry(0.31, 16, 14), skinMat, 0, 0.96, 0);
    addPart(new THREE.SphereGeometry(0.042, 8, 8), eyeMat, -0.11, 0.94, 0.28, false);
    addPart(new THREE.SphereGeometry(0.042, 8, 8), eyeMat, 0.11, 0.94, 0.28, false);

    const hairCap = addPart(
      new THREE.SphereGeometry(0.325, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat,
      0,
      0.98,
      0
    );
    hairCap.rotation.x = -0.14;

    // 黄金の王冠・帽
    addPart(new THREE.CylinderGeometry(0.24, 0.21, 0.14, 12), crownMat, 0, 1.29, 0);
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const spike = addPart(
        new THREE.ConeGeometry(0.065, 0.14, 4),
        crownMat,
        Math.cos(angle) * 0.18,
        1.41,
        Math.sin(angle) * 0.18
      );
      spike.rotation.y = -angle;
    }
    addPart(new THREE.OctahedronGeometry(0.06, 0), gemMat, 0, 1.32, 0.22, false);
  }

  private buildAuraRing(palette: ToonMaterialPalette): void {
    const ringMat = palette.basic('vip_aura_ring', {
      color: 0xffe45e,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const accentMat = palette.basic('vip_aura_spark', {
      color: 0xfff8b8,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });

    const ringGeo = this.geo(new THREE.RingGeometry(0.56, 0.72, 28));
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.03;
    this.auraGroup.add(ring);

    const markerGeo = this.geo(new THREE.OctahedronGeometry(0.08, 0));
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2;
      const marker = new THREE.Mesh(markerGeo, accentMat);
      marker.position.set(Math.cos(angle) * 0.76, 0.09, Math.sin(angle) * 0.76);
      this.auraGroup.add(marker);
    }

    this.group.add(this.auraGroup);
  }

  private buildSpeechBubble(): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 580;
    canvas.height = 154;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // 外枠＋吹き出し本体（1.42倍サイズ＋高コントラスト縁取り）
      ctx.fillStyle = 'rgba(20, 16, 8, 0.95)';
      ctx.strokeStyle = '#ffd748';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.roundRect(14, 12, canvas.width - 28, 102, 32);
      ctx.fill();
      ctx.stroke();

      // 下部の吹き出し三角
      ctx.fillStyle = 'rgba(20, 16, 8, 0.95)';
      ctx.beginPath();
      ctx.moveTo(canvas.width * 0.5 - 18, 111);
      ctx.lineTo(canvas.width * 0.5 + 18, 111);
      ctx.lineTo(canvas.width * 0.5, 142);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffd748';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(canvas.width * 0.5 - 18, 113);
      ctx.lineTo(canvas.width * 0.5, 142);
      ctx.lineTo(canvas.width * 0.5 + 18, 113);
      ctx.stroke();

      // 太い黒縁取り＋ドロップシャドウ＋黄金文字で視認性を確保
      ctx.font = '900 40px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#080602';
      ctx.lineWidth = 8;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 4;
      ctx.strokeText('👑 VIP！タップでクイズ', canvas.width * 0.5, 64);

      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = '#ffef8a';
      ctx.fillText('👑 VIP！タップでクイズ', canvas.width * 0.5, 64);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    this.ownedTextures.push(texture);

    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
    });
    this.ownedMaterials.push(material);

    const sprite = new THREE.Sprite(material);
    sprite.position.set(0, VipVisitor.BUBBLE_BASE_Y, 0);
    sprite.scale.set(VipVisitor.BUBBLE_WIDTH, VipVisitor.BUBBLE_HEIGHT, 1);
    sprite.renderOrder = 14;
    return sprite;
  }

  /** VIPキャラをフィールドへポップイン出現させる */
  public spawn(): void {
    this.active = true;
    this.spawnTimer = 0;
    this.group.visible = true;
    this.bodyPivot.scale.setScalar(0.01);
    this.hybridSprite?.setScaleMultiplier(0.01);
    this.auraGroup.scale.setScalar(0.01);
    this.bubbleSprite.scale.set(0.01, 0.01, 1);
  }

  /** VIPキャラを非表示に戻す */
  public dismiss(): void {
    this.active = false;
    this.group.visible = false;
  }

  public isActive(): boolean {
    return this.active;
  }

  /** VIPのワールドXZ座標を取得（デバッグスナップショット用） */
  public getPosition(): { x: number; z: number } {
    return { x: this.posX, z: this.posZ };
  }

  /** 画面上のタップ座標がVIP本体または吹き出しにヒットするか判定（ゼロGC） */
  public hitTestScreen(
    clientX: number,
    clientY: number,
    camera: THREE.Camera,
    viewportW: number,
    viewportH: number
  ): boolean {
    if (!this.active || viewportW <= 0 || viewportH <= 0) return false;

    // 1. VIP本体中心を画面座標へ投影し、半径 52px 以内をヒット判定
    this.scratchProj.set(this.posX, 0.82, this.posZ).project(camera);
    if (this.scratchProj.z >= -1 && this.scratchProj.z <= 1) {
      const bodySx = (this.scratchProj.x * 0.5 + 0.5) * viewportW;
      const bodySy = (-this.scratchProj.y * 0.5 + 0.5) * viewportH;
      const dx = clientX - bodySx;
      const dy = clientY - bodySy;
      if (dx * dx + dy * dy <= 52 * 52) {
        return true;
      }
    }

    // 2. 吹き出し中心を画面座標へ投影し、矩形 (|dx| <= 96, |dy| <= 36) をヒット判定
    this.scratchProj.set(this.posX, this.bubbleSprite.position.y, this.posZ).project(camera);
    if (this.scratchProj.z >= -1 && this.scratchProj.z <= 1) {
      const bubbleSx = (this.scratchProj.x * 0.5 + 0.5) * viewportW;
      const bubbleSy = (-this.scratchProj.y * 0.5 + 0.5) * viewportH;
      if (Math.abs(clientX - bubbleSx) <= 96 && Math.abs(clientY - bubbleSy) <= 36) {
        return true;
      }
    }

    return false;
  }

  /** プレイヤーがVIPキャラの近く（半径 1.15 以内）にいるか判定 */
  public isPlayerNear(px: number, pz: number): boolean {
    if (!this.active) return false;
    return Math.hypot(px - this.posX, pz - this.posZ) <= VipVisitor.INTERACT_RADIUS;
  }

  /** スプリング出現・手振り・オーラ回転・吹き出し上下動（毎フレーム new ゼロ） */
  public update(dt: number, elapsedSec: number): void {
    if (!this.active) return;

    this.spawnTimer += dt;
    let springScale = 1;
    if (this.spawnTimer < 0.5) {
      const t = this.spawnTimer / 0.5;
      springScale = Math.max(0.01, 1 - Math.exp(-t * 7.5) * Math.cos(t * Math.PI * 2.5));
    }

    this.bodyPivot.scale.setScalar(springScale);
    this.bodyPivot.position.y = Math.sin(elapsedSec * 3.0) * 0.035;
    if (this.fallbackShadowMesh !== null) {
      this.fallbackShadowMesh.visible = !(this.hybridSprite?.isSpriteActive() ?? false);
    }
    if (this.hybridSprite !== null) {
      this.hybridSprite.group.position.y = 0;
      this.hybridSprite.setScaleMultiplier(springScale);
      this.hybridSprite.updateActorMotion({ dt, elapsedSec, speed: 0 });
    }

    // 手を振って呼びかける待機モーション
    this.rightArm.rotation.z = -0.35 - Math.sin(elapsedSec * 5.4) * 0.42;
    this.leftArm.rotation.x = Math.sin(elapsedSec * 2.6) * 0.14;

    // 足元の回転オーラ
    const auraPulse = springScale * (1 + Math.sin(elapsedSec * 4.0) * 0.06);
    this.auraGroup.scale.setScalar(auraPulse);
    this.auraGroup.rotation.y = elapsedSec * 1.45;

    // 吹き出しの浮遊ボビング
    this.bubbleSprite.position.y = VipVisitor.BUBBLE_BASE_Y + Math.sin(elapsedSec * 3.4) * 0.09;
    this.bubbleSprite.scale.set(
      VipVisitor.BUBBLE_WIDTH * springScale,
      VipVisitor.BUBBLE_HEIGHT * springScale,
      1
    );
  }

  /** 自前で生成したジオメトリ・非キャッシュマテリアル・CanvasTexture をすべて解放 */
  public dispose(): void {
    this.hybridSprite?.dispose();
    for (const g of this.ownedGeometries) {
      g.dispose();
    }
    this.ownedGeometries.length = 0;

    for (const m of this.ownedMaterials) {
      m.dispose();
    }
    this.ownedMaterials.length = 0;

    for (const t of this.ownedTextures) {
      t.dispose();
    }
    this.ownedTextures.length = 0;
  }
}
