import * as THREE from 'three';
import type { AssetManager, HybridSpriteHandle } from '../core/AssetManager';
import type { ToonMaterialPalette } from '../core/ToonMaterials';
import { ITEM_DEFS } from '../data/items';
import type { EraId, ItemId } from '../types/game';
import type { MultiItemInstancedPool } from './ItemStackRenderer';

export type ProcessorVisualKind =
  | 'campfire'
  | 'sawmill'
  | 'blacksmith'
  | 'kiln'
  | 'silk_factory'
  | 'blast_furnace'
  | 'semicon_fab'
  | 'robot_line'
  | 'hightech_fab'
  | 'generic';

export interface ProcessorStationConfig {
  id: string;
  name: string;
  inputItem: ItemId;
  outputItem: ItemId;
  processDuration: number;
  maxInputStack: number;
  maxOutputStack: number;
  inputZonePos: THREE.Vector3;
  stationPos: THREE.Vector3;
  outputZonePos: THREE.Vector3;
  inputLabel: string;
  outputLabel: string;
  visualKind: ProcessorVisualKind;
  outputCols?: number;
  outputRows?: number;
  /** 2素材合成ステーション用の第2入力アイテム（未指定時は1素材加工） */
  secondaryInputItem?: ItemId;
  /** 第2入力ゾーンのワールド座標 */
  secondaryInputZonePos?: THREE.Vector3;
  /** 第2入力ゾーンの看板ラベル */
  secondaryInputLabel?: string;
}

interface StationParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  scale: number;
}

const PARTICLE_COUNT = 12;
const SMOKE_COUNT = 10;

/**
 * 入力アイテムを加工して出力アイテムを積み上げる汎用3D加工ステーション。
 * - 時代をまたいで再利用可能な設計（焚き火調理場・製材所・汎用工房など）
 * - 入力/出力ゾーンの光るリング・看板・3D進行ゲージ・アニメーション＆パーティクルを内蔵
 * - アイテム本体は呼び出し側の MultiItemInstancedPool にゼロ割り当てで描画登録する
 */
export class ProcessorStation {
  public readonly group = new THREE.Group();
  public readonly config: ProcessorStationConfig;

  private readonly palette: ToonMaterialPalette;
  private readonly eraId?: EraId;
  private readonly assetManager?: AssetManager;
  private hybridSprite: HybridSpriteHandle | null = null;
  private readonly outputCols: number;
  private readonly outputRows: number;
  private readonly outputBaseYOffset: number;

  private inputCount = 0;
  private secondaryInputCount = 0;
  private outputCount = 0;
  private processing = false;
  private processElapsed = 0;

  // --- 自前リソース管理（100% dispose 用） ---
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly instancedMeshes: THREE.InstancedMesh[] = [];

  // --- ゾーンリング・進行ゲージ・レシピバッジ ---
  private inputRingGroup!: THREE.Group;
  private secondaryRingGroup: THREE.Group | null = null;
  private outputRingGroup!: THREE.Group;
  private recipeBadgeSprite!: THREE.Sprite;
  private recipeBadgeBaseY = 0;
  private progressGroup!: THREE.Group;
  private progressFillMesh!: THREE.Mesh;

  // --- 加工機別の可動パーツ ---
  private outerFlameMesh: THREE.Mesh | null = null;
  private innerFlameMesh: THREE.Mesh | null = null;
  private spitPivotGroup: THREE.Group | null = null;
  private activeRoastGroup: THREE.Group | null = null;

  private sawArmPivot: THREE.Group | null = null;
  private activeSawLogGroup: THREE.Group | null = null;

  private smithHammerPivot: THREE.Group | null = null;
  private smithHearthGlow: THREE.Mesh | null = null;
  private smithActiveBlade: THREE.Mesh | null = null;

  private kilnFireMesh: THREE.Mesh | null = null;
  private kilnActiveTile: THREE.Mesh | null = null;

  private readonly silkReels: THREE.Group[] = [];
  private silkActiveSpool: THREE.Mesh | null = null;

  private furnaceCoreMesh: THREE.Mesh | null = null;
  private furnaceActiveIngot: THREE.Mesh | null = null;

  private semiconArmPivot: THREE.Group | null = null;
  private semiconWaferMesh: THREE.Mesh | null = null;

  private robotArmLeft: THREE.Group | null = null;
  private robotArmRight: THREE.Group | null = null;
  private robotActivePart: THREE.Mesh | null = null;

  private hightechRingMesh: THREE.Mesh | null = null;
  private hightechCoreMesh: THREE.Mesh | null = null;

  private genericWorkArm: THREE.Group | null = null;
  private genericActiveItem: THREE.Mesh | null = null;

  // --- 加工中パーティクル（焚き火の火の粉／製材の木くず＋立ち昇る白い煙・湯気） ---
  private particleMesh!: THREE.InstancedMesh;
  private readonly particles: StationParticle[] = [];
  private particleSpawnTimer = 0;
  private smokeMesh!: THREE.InstancedMesh;
  private readonly smokeParticles: StationParticle[] = [];
  private smokeSpawnTimer = 0;
  private particleSeed = 1;

  // --- 毎フレーム使い回すスクラッチ領域（GCスパイク防止） ---
  private readonly scratchObj = new THREE.Object3D();
  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(
    config: ProcessorStationConfig,
    palette: ToonMaterialPalette,
    eraId?: EraId,
    assetManager?: AssetManager
  ) {
    this.config = config;
    this.palette = palette;
    this.eraId = eraId;
    this.assetManager = assetManager;
    this.outputCols = Math.max(1, config.outputCols ?? 2);
    this.outputRows = Math.max(1, config.outputRows ?? 2);
    const hasPallet = config.visualKind === 'sawmill' || config.visualKind === 'generic';
    this.outputBaseYOffset = hasPallet ? 0.11 : 0.06;

    this.buildZones();
    this.buildCenterpiece();
    this.buildProgressGauge();
    this.buildRecipeBadge();
    this.buildParticles();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private toon(key: string, color: number, emissive?: number, emissiveIntensity = 0): THREE.MeshToonMaterial {
    return this.palette.toon(`proc_${key}`, color, emissive, emissiveIntensity);
  }

  private basic(key: string, params: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
    return this.palette.basic(`proc_${key}`, params);
  }

  /** 吹き出し看板スプライト生成（PropBuilders と同等の高コントラスト・太縁ピル型デザイン） */
  private createPillLabel(text: string, borderColor: string, width = 300): THREE.Sprite {
    const cw = Math.round(width * 1.35);
    const ch = 104;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);

    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    this.ownedMaterials.push(mat);

    const c = canvas.getContext('2d');
    if (c) {
      c.clearRect(0, 0, cw, ch);
      c.fillStyle = 'rgba(14, 22, 34, 0.94)';
      c.strokeStyle = borderColor;
      c.lineWidth = 6;
      c.beginPath();
      c.roundRect(10, 10, cw - 20, ch - 20, 38);
      c.fill();
      c.stroke();

      let size = 38;
      c.font = `900 ${size}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      const measured = c.measureText(text).width;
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
      c.strokeText(text, cw / 2, ch / 2 + 1);
      c.shadowColor = 'transparent';
      c.fillStyle = '#ffffff';
      c.fillText(text, cw / 2, ch / 2 + 1);
      tex.needsUpdate = true;
    }

    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 12;
    // フィールドの視認性を優先し、投入・受取の常時テキストラベルは非表示にする
    sprite.visible = false;
    return sprite;
  }

  /** 投入ゾーン・完成品ストックゾーンを構築（白＋水色＝投入、緑＋金＝受取で直感的に識別） */
  private buildZones(): void {
    const { inputZonePos, outputZonePos, inputLabel, outputLabel, visualKind } = this.config;

    // 入力ゾーン（投入ゾーン）：白外輪 + 水色内輪 + 半透明水色パッド
    this.inputRingGroup = new THREE.Group();
    this.inputRingGroup.position.copy(inputZonePos);
    this.group.add(this.inputRingGroup);

    const inInnerRingGeo = this.trackGeo(new THREE.RingGeometry(0.4, 0.49, 28));
    inInnerRingGeo.rotateX(-Math.PI / 2);
    const inInnerRing = new THREE.Mesh(
      inInnerRingGeo,
      this.basic('in_ring_inner', {
        color: 0x4fc3f7,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.inputRingGroup.add(inInnerRing);

    const inOuterRingGeo = this.trackGeo(new THREE.RingGeometry(0.495, 0.585, 28));
    inOuterRingGeo.rotateX(-Math.PI / 2);
    const inOuterRing = new THREE.Mesh(
      inOuterRingGeo,
      this.basic('in_ring_outer', {
        color: 0xffffff,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    inOuterRing.position.y = 0.001;
    this.inputRingGroup.add(inOuterRing);

    const inDiscGeo = this.trackGeo(new THREE.CircleGeometry(0.4, 24));
    inDiscGeo.rotateX(-Math.PI / 2);
    const inDisc = new THREE.Mesh(
      inDiscGeo,
      this.basic('in_disc', { color: 0x4fc3f7, transparent: true, opacity: 0.24, depthWrite: false })
    );
    inDisc.position.set(inputZonePos.x, inputZonePos.y - 0.005, inputZonePos.z);
    this.group.add(inDisc);

    const inSprite = this.createPillLabel(inputLabel, '#4fc3f7', 310);
    inSprite.scale.set(2.18, 0.56, 1);
    inSprite.position.set(inputZonePos.x, inputZonePos.y + 1.05, inputZonePos.z);
    this.group.add(inSprite);

    // 第2入力ゾーン（2素材合成用）：白外輪 + 琥珀オレンジ内輪 + 半透明アンバーパッド
    const { secondaryInputItem, secondaryInputZonePos, secondaryInputLabel } = this.config;
    if (secondaryInputItem && secondaryInputZonePos) {
      this.secondaryRingGroup = new THREE.Group();
      this.secondaryRingGroup.position.copy(secondaryInputZonePos);
      this.group.add(this.secondaryRingGroup);

      const secInnerRingGeo = this.trackGeo(new THREE.RingGeometry(0.4, 0.49, 28));
      secInnerRingGeo.rotateX(-Math.PI / 2);
      const secInnerRing = new THREE.Mesh(
        secInnerRingGeo,
        this.basic('sec_ring_inner', {
          color: 0xffa726,
          transparent: true,
          opacity: 0.94,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      this.secondaryRingGroup.add(secInnerRing);

      const secOuterRingGeo = this.trackGeo(new THREE.RingGeometry(0.495, 0.585, 28));
      secOuterRingGeo.rotateX(-Math.PI / 2);
      const secOuterRing = new THREE.Mesh(
        secOuterRingGeo,
        this.basic('sec_ring_outer', {
          color: 0xffffff,
          transparent: true,
          opacity: 0.96,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      secOuterRing.position.y = 0.001;
      this.secondaryRingGroup.add(secOuterRing);

      const secDiscGeo = this.trackGeo(new THREE.CircleGeometry(0.4, 24));
      secDiscGeo.rotateX(-Math.PI / 2);
      const secDisc = new THREE.Mesh(
        secDiscGeo,
        this.basic('sec_disc', { color: 0xff9800, transparent: true, opacity: 0.25, depthWrite: false })
      );
      secDisc.position.set(secondaryInputZonePos.x, secondaryInputZonePos.y - 0.005, secondaryInputZonePos.z);
      this.group.add(secDisc);

      const secText =
        secondaryInputLabel ?? `${ITEM_DEFS[secondaryInputItem].icon} ${ITEM_DEFS[secondaryInputItem].name}投入`;
      const secSprite = this.createPillLabel(secText, '#ffab40', 310);
      secSprite.scale.set(2.18, 0.56, 1);
      secSprite.position.set(secondaryInputZonePos.x, secondaryInputZonePos.y + 1.05, secondaryInputZonePos.z);
      this.group.add(secSprite);
    }

    // 出力ゾーン（製材所・汎用では木製パレット台座を設置）
    if (visualKind === 'sawmill' || visualKind === 'generic') {
      const palletW = Math.max(0.92, this.outputCols * 0.42 + 0.14);
      const palletD = Math.max(0.84, this.outputRows * 0.38 + 0.14);
      const beamGeo = this.trackGeo(new THREE.BoxGeometry(palletW, 0.035, 0.09));
      const beamMat = this.toon('pallet_beam', 0x5c381c);
      for (const bz of [-palletD * 0.32, palletD * 0.32]) {
        const beam = new THREE.Mesh(beamGeo, beamMat);
        beam.position.set(outputZonePos.x, outputZonePos.y + 0.015, outputZonePos.z + bz);
        beam.receiveShadow = true;
        this.group.add(beam);
      }

      const plankGeo = this.trackGeo(new THREE.BoxGeometry(palletW, 0.028, palletD / 4.2));
      const plankMat = this.toon('pallet_plank', 0xb6864c);
      for (let i = 0; i < 3; i++) {
        const zOff = (i - 1) * (palletD * 0.3);
        const plank = new THREE.Mesh(plankGeo, plankMat);
        plank.position.set(outputZonePos.x, outputZonePos.y + 0.045, outputZonePos.z + zOff);
        plank.receiveShadow = true;
        plank.castShadow = true;
        this.group.add(plank);
      }
    }

    // 出力ゾーン（受取ゾーン）：エメラルド緑外輪 + 温かみのある金内輪 + 半透明緑金パッド
    const outPadR = this.outputCols > 2 ? 0.55 : 0.43;
    const outMidR = this.outputCols > 2 ? 0.63 : 0.51;
    const outOuterR = this.outputCols > 2 ? 0.72 : 0.6;

    const outDiscGeo = this.trackGeo(new THREE.CircleGeometry(outPadR, 28));
    outDiscGeo.rotateX(-Math.PI / 2);
    const outDisc = new THREE.Mesh(
      outDiscGeo,
      this.basic('out_disc', { color: 0x66e888, transparent: true, opacity: 0.24, depthWrite: false })
    );
    outDisc.position.set(outputZonePos.x, outputZonePos.y - 0.002, outputZonePos.z);
    this.group.add(outDisc);

    this.outputRingGroup = new THREE.Group();
    this.outputRingGroup.position.set(outputZonePos.x, outputZonePos.y + 0.004, outputZonePos.z);
    this.group.add(this.outputRingGroup);

    const outInnerRingGeo = this.trackGeo(new THREE.RingGeometry(outPadR, outMidR, 28));
    outInnerRingGeo.rotateX(-Math.PI / 2);
    const outInnerRing = new THREE.Mesh(
      outInnerRingGeo,
      this.basic('out_ring_inner', {
        color: 0xffd54f,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.outputRingGroup.add(outInnerRing);

    const outOuterRingGeo = this.trackGeo(new THREE.RingGeometry(outMidR + 0.005, outOuterR, 28));
    outOuterRingGeo.rotateX(-Math.PI / 2);
    const outOuterRing = new THREE.Mesh(
      outOuterRingGeo,
      this.basic('out_ring_outer', {
        color: 0x5ce67a,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    outOuterRing.position.y = 0.001;
    this.outputRingGroup.add(outOuterRing);

    const outSprite = this.createPillLabel(outputLabel, '#69f08c', 330);
    outSprite.scale.set(2.42, 0.59, 1);
    outSprite.position.set(outputZonePos.x, outputZonePos.y + 1.15, outputZonePos.z);
    this.group.add(outSprite);
  }

  /** ステーション本体（時代別の軽量ローポリ3D加工機＋ハイブリッド2Dイラスト差し替え対応）を構築 */
  private buildCenterpiece(): void {
    const root = new THREE.Group();
    root.position.copy(this.config.stationPos);
    this.group.add(root);

    const fallbackGroup = new THREE.Group();
    root.add(fallbackGroup);

    switch (this.config.visualKind) {
      case 'campfire':
        this.buildCampfireMesh(fallbackGroup);
        break;
      case 'sawmill':
        this.buildSawmillMesh(fallbackGroup);
        break;
      case 'blacksmith':
        this.buildBlacksmithMesh(fallbackGroup);
        break;
      case 'kiln':
        this.buildKilnMesh(fallbackGroup);
        break;
      case 'silk_factory':
        this.buildSilkFactoryMesh(fallbackGroup);
        break;
      case 'blast_furnace':
        this.buildBlastFurnaceMesh(fallbackGroup);
        break;
      case 'semicon_fab':
        this.buildSemiconFabMesh(fallbackGroup);
        break;
      case 'robot_line':
        this.buildRobotLineMesh(fallbackGroup);
        break;
      case 'hightech_fab':
        this.buildHightechFabMesh(fallbackGroup);
        break;
      default:
        this.buildGenericMesh(fallbackGroup);
        break;
    }

    if (this.eraId && this.assetManager) {
      const isLargeJomonStation =
        this.config.visualKind === 'campfire' || this.config.visualKind === 'sawmill';
      const spriteSize = isLargeJomonStation ? 2.35 : 2.25;
      this.hybridSprite = this.assetManager.attachHybridSprite({
        parent: root,
        fallbackObj: fallbackGroup,
        era: this.eraId,
        id: `station_${this.config.visualKind}`,
        width: spriteSize,
        height: spriteSize,
        shadowRadius: 0.88,
        category: 'station',
      });
    }
  }

  private buildCampfireMesh(root: THREE.Group): void {
    // 炭床と囲い石
    const ash = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.42, 0.48, 0.06, 14)),
      this.toon('cf_ash', 0x2d2725)
    );
    ash.position.y = 0.03;
    ash.receiveShadow = true;
    root.add(ash);

    const stoneGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.115, 0));
    const stoneMat = this.toon('cf_stone', 0x7f7b74);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const st = new THREE.Mesh(stoneGeo, stoneMat);
      st.position.set(Math.cos(a) * 0.42, 0.09, Math.sin(a) * 0.42);
      st.rotation.set(i * 0.6, i * 1.1, 0);
      st.castShadow = true;
      root.add(st);
    }

    // 薪と赤く光る熾火（おきび）
    const logGeo = this.trackGeo(new THREE.CylinderGeometry(0.055, 0.06, 0.56, 7));
    const logMat = this.toon('cf_log', 0x5c381c);
    for (let i = 0; i < 3; i++) {
      const lg = new THREE.Mesh(logGeo, logMat);
      lg.position.set(0, 0.09, 0);
      lg.rotation.set(Math.PI / 2, (i / 3) * Math.PI, 0.14);
      root.add(lg);
    }

    const emberGeo = this.trackGeo(new THREE.SphereGeometry(0.06, 7, 6));
    const emberMat = this.toon('cf_ember', 0xff5a1f, 0xff4500, 0.85);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const em = new THREE.Mesh(emberGeo, emberMat);
      em.position.set(Math.cos(a) * 0.14, 0.08, Math.sin(a) * 0.14);
      root.add(em);
    }

    // ゆらめく炎（外炎・内炎）
    const outerGeo = this.trackGeo(new THREE.ConeGeometry(0.22, 0.52, 7));
    this.outerFlameMesh = new THREE.Mesh(
      outerGeo,
      this.basic('cf_flame_out', { color: 0xff7b29 })
    );
    this.outerFlameMesh.position.y = 0.3;
    root.add(this.outerFlameMesh);

    const innerGeo = this.trackGeo(new THREE.ConeGeometry(0.12, 0.34, 6));
    this.innerFlameMesh = new THREE.Mesh(
      innerGeo,
      this.basic('cf_flame_in', { color: 0xffe46b })
    );
    this.innerFlameMesh.position.y = 0.24;
    root.add(this.innerFlameMesh);

    // 二股の木の支柱と回転する丸焼き串
    const postMat = this.toon('cf_post', 0x7b4f2c);
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.04, 0.05, 0.72, 7));
    const branchGeo = this.trackGeo(new THREE.CylinderGeometry(0.025, 0.03, 0.16, 6));
    for (const side of [-1, 1]) {
      const px = side * 0.46;
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, 0.36, 0);
      post.castShadow = true;
      root.add(post);

      const b1 = new THREE.Mesh(branchGeo, postMat);
      b1.position.set(px, 0.72, 0.05);
      b1.rotation.x = 0.55;
      root.add(b1);

      const b2 = new THREE.Mesh(branchGeo, postMat);
      b2.position.set(px, 0.72, -0.05);
      b2.rotation.x = -0.55;
      root.add(b2);
    }

    this.spitPivotGroup = new THREE.Group();
    this.spitPivotGroup.position.set(0, 0.68, 0);
    root.add(this.spitPivotGroup);

    const spitGeo = this.trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 1.08, 8));
    spitGeo.rotateZ(Math.PI / 2);
    const spitMesh = new THREE.Mesh(spitGeo, this.toon('cf_spit', 0xa87644));
    spitMesh.castShadow = true;
    this.spitPivotGroup.add(spitMesh);

    // 加工中だけ表示される串焼きの肉
    this.activeRoastGroup = new THREE.Group();
    this.activeRoastGroup.visible = false;
    this.spitPivotGroup.add(this.activeRoastGroup);

    const meatGeo = this.trackGeo(new THREE.CylinderGeometry(0.125, 0.125, 0.34, 10));
    meatGeo.rotateZ(Math.PI / 2);
    const meatMesh = new THREE.Mesh(meatGeo, this.toon('cf_active_meat', 0xc86428, 0x4a1d00, 0.18));
    meatMesh.castShadow = true;
    this.activeRoastGroup.add(meatMesh);

    const boneGeo = this.trackGeo(new THREE.SphereGeometry(0.055, 8, 8));
    const boneMat = this.toon('cf_active_bone', 0xf7efe0);
    for (const bx of [-0.2, 0.2]) {
      const bone = new THREE.Mesh(boneGeo, boneMat);
      bone.position.set(bx, 0, 0);
      this.activeRoastGroup.add(bone);
    }
  }

  private buildSawmillMesh(root: THREE.Group): void {
    const darkWood = this.toon('sm_dark', 0x5c381c);
    const plankWood = this.toon('sm_plank', 0xa3713e);
    const paleWood = this.toon('sm_pale', 0xe6c387);
    const stoneBlade = this.toon('sm_blade', 0x9aa4ad, 0x222a30, 0.1);

    // 馬台（ソーホース）作業台
    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.52, 0.08));
    const legPos: [number, number, number, number][] = [
      [-0.38, -0.22, 0.15, 0.12],
      [0.38, -0.22, -0.15, 0.12],
      [-0.38, 0.22, 0.15, -0.12],
      [0.38, 0.22, -0.15, -0.12],
    ];
    for (const [lx, lz, rz, rx] of legPos) {
      const leg = new THREE.Mesh(legGeo, darkWood);
      leg.position.set(lx, 0.24, lz);
      leg.rotation.set(rx, 0, rz);
      leg.castShadow = true;
      root.add(leg);
    }

    const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.96, 0.09, 0.64)), plankWood);
    deck.position.set(0, 0.48, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    root.add(deck);

    // ガイド支柱
    const guidePost = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.11, 0.56, 0.11)), darkWood);
    guidePost.position.set(-0.36, 0.74, -0.22);
    guidePost.castShadow = true;
    root.add(guidePost);

    // 加工中だけ台上に現れる丸太／製材ピース
    this.activeSawLogGroup = new THREE.Group();
    this.activeSawLogGroup.position.set(0.06, 0.64, 0.02);
    this.activeSawLogGroup.visible = false;
    root.add(this.activeSawLogGroup);

    const activeLogGeo = this.trackGeo(new THREE.CylinderGeometry(0.115, 0.115, 0.54, 10));
    activeLogGeo.rotateZ(Math.PI / 2);
    const activeLog = new THREE.Mesh(activeLogGeo, this.toon('sm_act_log', 0x6e4726));
    activeLog.castShadow = true;
    this.activeSawLogGroup.add(activeLog);

    const endCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.55, 10));
    endCapGeo.rotateZ(Math.PI / 2);
    const endCap = new THREE.Mesh(endCapGeo, paleWood);
    this.activeSawLogGroup.add(endCap);

    // 往復運動する石・青銅の鋸アーム
    this.sawArmPivot = new THREE.Group();
    this.sawArmPivot.position.set(-0.32, 0.88, -0.02);
    root.add(this.sawArmPivot);

    const armBeam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.76, 0.07, 0.07)), darkWood);
    armBeam.position.set(0.32, 0.06, 0);
    armBeam.castShadow = true;
    this.sawArmPivot.add(armBeam);

    const blade = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.56, 0.12, 0.028)), stoneBlade);
    blade.position.set(0.36, -0.06, 0);
    blade.castShadow = true;
    this.sawArmPivot.add(blade);

    const handle = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.16, 8)), plankWood);
    handle.position.set(0.7, 0.06, 0);
    this.sawArmPivot.add(handle);

    // 脇に立てかけた角材（装飾）
    const sparePlank = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.16, 0.54, 0.06)), paleWood);
    sparePlank.position.set(0.54, 0.25, -0.22);
    sparePlank.rotation.z = 0.24;
    sparePlank.castShadow = true;
    root.add(sparePlank);
  }

  /** 江戸：鍛冶屋（木組み炉＋真っ赤な炭火床＋鉄の金床＋振り下ろす鍛冶槌） */
  private buildBlacksmithMesh(root: THREE.Group): void {
    const wood = this.toon('bs_wood', 0x6b4223);
    const stone = this.toon('bs_stone', 0x5c6066);
    const iron = this.toon('bs_iron', 0x2b303a);
    const tile = this.toon('bs_tile', 0x353b45);
    const emberMat = this.toon('bs_ember', 0xff4d1a, 0xff3300, 0.95);

    // 炉台と赤熱する炭火床
    const hearth = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.92, 0.42, 0.72)), stone);
    hearth.position.set(-0.18, 0.21, -0.14);
    hearth.castShadow = true;
    hearth.receiveShadow = true;
    root.add(hearth);

    const hood = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.56, 0.52, 4)), tile);
    hood.rotation.y = Math.PI / 4;
    hood.position.set(-0.18, 1.18, -0.14);
    hood.castShadow = true;
    root.add(hood);

    const postGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.96, 0.08));
    for (const [px, pz] of [[-0.56, -0.44], [0.2, -0.44], [-0.56, 0.16], [0.2, 0.16]] as [number, number][]) {
      const p = new THREE.Mesh(postGeo, wood);
      p.position.set(px, 0.48, pz);
      p.castShadow = true;
      root.add(p);
    }

    this.smithHearthGlow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.58, 0.1, 0.42)), emberMat);
    this.smithHearthGlow.position.set(-0.18, 0.44, -0.14);
    root.add(this.smithHearthGlow);

    // 鉄の金床（アンビル）＋丸太台
    const stump = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.2, 0.23, 0.34, 8)), wood);
    stump.position.set(0.46, 0.17, 0.18);
    stump.castShadow = true;
    root.add(stump);

    const anvilBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.16, 0.22)), iron);
    anvilBase.position.set(0.46, 0.42, 0.18);
    anvilBase.castShadow = true;
    root.add(anvilBase);

    const anvilTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.48, 0.1, 0.22)), iron);
    anvilTop.position.set(0.46, 0.54, 0.18);
    anvilTop.castShadow = true;
    root.add(anvilTop);

    // 加工中に赤熱する刀身
    this.smithActiveBlade = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.44, 0.04, 0.07)),
      this.toon('bs_blade_hot', 0xff9b3d, 0xff5a1f, 0.85)
    );
    this.smithActiveBlade.position.set(0.46, 0.61, 0.18);
    this.smithActiveBlade.visible = false;
    root.add(this.smithActiveBlade);

    // スイングする鍛冶ハンマー
    this.smithHammerPivot = new THREE.Group();
    this.smithHammerPivot.position.set(0.14, 0.72, 0.18);
    root.add(this.smithHammerPivot);

    const shaft = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.44, 0.055, 0.055)), wood);
    shaft.position.set(0.18, 0, 0);
    shaft.castShadow = true;
    const head = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.24, 0.14)), iron);
    head.position.set(0.36, -0.02, 0);
    head.castShadow = true;
    this.smithHammerPivot.add(shaft, head);
  }

  /** 江戸：瓦窯（アーチ型の土・粘土ドーム窯＋炎の焚口＋煙突） */
  private buildKilnMesh(root: THREE.Group): void {
    const clay = this.toon('kl_clay', 0xa66f4c);
    const darkClay = this.toon('kl_dark', 0x6b4530);
    const slate = this.toon('kl_slate', 0x3d4854);
    const fireMat = this.basic('kl_fire', { color: 0xff7b29 });

    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.12, 0.14, 0.96)), darkClay);
    base.position.set(0, 0.07, 0);
    base.receiveShadow = true;
    root.add(base);

    // アーチ型ドーム窯本体
    const domeGeo = this.trackGeo(new THREE.CylinderGeometry(0.48, 0.52, 0.86, 12, 1, false, 0, Math.PI));
    domeGeo.rotateZ(Math.PI / 2);
    domeGeo.rotateY(Math.PI / 2);
    const dome = new THREE.Mesh(domeGeo, clay);
    dome.position.set(0, 0.14, -0.04);
    dome.scale.set(1.05, 1.32, 1.0);
    dome.castShadow = true;
    root.add(dome);

    // 煙突
    const chimney = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.14, 0.19, 0.88, 10)), darkClay);
    chimney.position.set(0, 0.92, -0.32);
    chimney.castShadow = true;
    root.add(chimney);

    // 焚き口の枠とゆらめく炎
    const archRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.56, 0.44, 0.12)), darkClay);
    archRim.position.set(0, 0.34, 0.4);
    root.add(archRim);

    this.kilnFireMesh = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.36, 0.3, 0.14)), fireMat);
    this.kilnFireMesh.position.set(0, 0.3, 0.41);
    root.add(this.kilnFireMesh);

    // 焼成中の瓦スタック
    this.kilnActiveTile = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.24)),
      this.toon('kl_tile_hot', 0x4f5d6b, 0xff5a1f, 0.45)
    );
    this.kilnActiveTile.position.set(0, 0.26, 0.58);
    this.kilnActiveTile.visible = false;
    root.add(this.kilnActiveTile);

    // 脇に並んだ焼き上がり瓦装飾
    const sampleTile = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 0.1, 0.28)), slate);
    sampleTile.position.set(0.56, 0.16, 0.22);
    sampleTile.castShadow = true;
    root.add(sampleTile);
  }

  /** 明治：赤レンガ製糸場（赤レンガ工場＋回転する真鍮糸車リール＋煙突） */
  private buildSilkFactoryMesh(root: THREE.Group): void {
    const brick = this.toon('sf_brick', 0xb04838);
    const slate = this.toon('sf_slate', 0x3b4452);
    const brass = this.toon('sf_brass', 0xe0b548, 0x6b4a00, 0.18);
    const silkWhite = this.toon('sf_silk', 0xfaf4e6);
    const winGlow = this.basic('sf_win', { color: 0xffe49c });

    const body = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.16, 0.66, 0.82)), brick);
    body.position.set(0, 0.33, -0.08);
    body.castShadow = true;
    body.receiveShadow = true;
    root.add(body);

    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.86, 0.36, 4)), slate);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.22, 1, 0.92);
    roof.position.set(0, 0.84, -0.08);
    roof.castShadow = true;
    root.add(roof);

    // 赤レンガ煙突
    const stack = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.15, 1.42, 10)), brick);
    stack.position.set(-0.44, 0.71, -0.38);
    stack.castShadow = true;
    root.add(stack);

    // 明るい工場窓
    const winGeo = this.trackGeo(new THREE.BoxGeometry(0.2, 0.22, 0.03));
    for (const wx of [-0.32, 0, 0.32]) {
      const w = new THREE.Mesh(winGeo, winGlow);
      w.position.set(wx, 0.38, 0.34);
      root.add(w);
    }

    // 正面の回転する真鍮糸車リール（2基）
    const reelRingGeo = this.trackGeo(new THREE.TorusGeometry(0.18, 0.032, 8, 16));
    const spokeGeo = this.trackGeo(new THREE.BoxGeometry(0.34, 0.035, 0.035));
    for (const rx of [-0.26, 0.26]) {
      const reelGroup = new THREE.Group();
      reelGroup.position.set(rx, 0.32, 0.48);
      const ring = new THREE.Mesh(reelRingGeo, brass);
      const sp1 = new THREE.Mesh(spokeGeo, brass);
      const sp2 = new THREE.Mesh(spokeGeo, brass);
      sp2.rotation.z = Math.PI / 2;
      reelGroup.add(ring, sp1, sp2);
      root.add(reelGroup);
      this.silkReels.push(reelGroup);
    }

    // 加工中の生糸ボビン
    this.silkActiveSpool = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.36, 10)),
      silkWhite
    );
    this.silkActiveSpool.rotation.z = Math.PI / 2;
    this.silkActiveSpool.position.set(0, 0.56, 0.44);
    this.silkActiveSpool.visible = false;
    root.add(this.silkActiveSpool);
  }

  /** 明治：溶鉱炉・高炉（そびえる赤レンガ＆鉄骨炉＋白熱溶鉄コア＋熱風管） */
  private buildBlastFurnaceMesh(root: THREE.Group): void {
    const brick = this.toon('bf_brick', 0x9e3f32);
    const iron = this.toon('bf_iron', 0x353c47);
    const molten = this.toon('bf_molten', 0xff7b24, 0xff4500, 1.0);

    const plinth = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.16, 0.2, 1.02)), iron);
    plinth.position.set(0, 0.1, 0);
    plinth.receiveShadow = true;
    root.add(plinth);

    const tower = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.32, 0.46, 1.28, 12)), brick);
    tower.position.set(-0.08, 0.82, -0.06);
    tower.castShadow = true;
    root.add(tower);

    const bandGeo = this.trackGeo(new THREE.TorusGeometry(0.41, 0.045, 8, 18));
    bandGeo.rotateX(Math.PI / 2);
    for (const by of [0.46, 0.86, 1.24]) {
      const band = new THREE.Mesh(bandGeo, iron);
      band.position.set(-0.08, by, -0.06);
      band.scale.setScalar(1.06 - (by - 0.46) * 0.24);
      root.add(band);
    }

    // 側面の熱風ダクト管
    const pipeV = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 1.0, 8)), iron);
    pipeV.position.set(0.44, 0.72, -0.06);
    pipeV.castShadow = true;
    root.add(pipeV);

    const pipeTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.56, 0.16, 0.16)), iron);
    pipeTop.position.set(0.18, 1.24, -0.06);
    root.add(pipeTop);

    // 灼熱の溶鉄コア窓
    this.furnaceCoreMesh = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.36, 0.28, 0.14)), molten);
    this.furnaceCoreMesh.position.set(-0.08, 0.42, 0.36);
    root.add(this.furnaceCoreMesh);

    // 加工中に現れる赤熱鋼材
    this.furnaceActiveIngot = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.34, 0.12, 0.22)), molten);
    this.furnaceActiveIngot.position.set(0.2, 0.26, 0.44);
    this.furnaceActiveIngot.visible = false;
    root.add(this.furnaceActiveIngot);
  }

  /** 令和：半導体クリーンルーム（白＆ガラスのクリーンポッド＋発光シアンウェハー台＋スキャンアーム） */
  private buildSemiconFabMesh(root: THREE.Group): void {
    const white = this.toon('sc_white', 0xf2f7ff);
    const dark = this.toon('sc_dark', 0x1b2636);
    const glass = this.toon('sc_glass', 0x8ae8ff, 0x1e88a8, 0.35);
    const cyan = this.basic('sc_cyan', { color: 0x38e8ff });

    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.16, 0.2, 0.96)), dark);
    base.position.set(0, 0.1, 0);
    base.receiveShadow = true;
    root.add(base);

    // クリーンルーム筐体＋ガラス窓
    const frame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.06, 0.14, 0.86)), white);
    frame.position.set(0, 1.12, 0);
    frame.castShadow = true;
    root.add(frame);

    const pillarGeo = this.trackGeo(new THREE.BoxGeometry(0.09, 0.94, 0.09));
    for (const [px, pz] of [[-0.48, -0.38], [0.48, -0.38], [-0.48, 0.38], [0.48, 0.38]] as [number, number][]) {
      const p = new THREE.Mesh(pillarGeo, white);
      p.position.set(px, 0.62, pz);
      root.add(p);
    }

    const glassCore = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.92, 0.82, 0.72)), glass);
    glassCore.position.set(0, 0.62, 0);
    root.add(glassCore);

    // 発光シアンウェハーテーブル
    const table = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 0.1, 16)), dark);
    table.position.set(0, 0.25, 0);
    root.add(table);

    this.semiconWaferMesh = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 16)), cyan);
    this.semiconWaferMesh.position.set(0, 0.32, 0);
    root.add(this.semiconWaferMesh);

    // 露光スキャンアーム
    this.semiconArmPivot = new THREE.Group();
    this.semiconArmPivot.position.set(0, 0.92, 0);
    root.add(this.semiconArmPivot);

    const bar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.76, 0.08, 0.1)), white);
    const laserHead = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.03, 0.28, 8)), cyan);
    laserHead.position.set(0, -0.18, 0);
    this.semiconArmPivot.add(bar, laserHead);
  }

  /** 令和：ロボット組立ライン（双腕オレンジ＆白ロボアーム＋発光シアン組立ベルト） */
  private buildRobotLineMesh(root: THREE.Group): void {
    const dark = this.toon('rl_dark', 0x1c2735);
    const white = this.toon('rl_white', 0xf2f6fc);
    const orange = this.toon('rl_orange', 0xff8f1f);
    const cyan = this.basic('rl_cyan', { color: 0x38e8ff });

    // 発光コンベアベルト台
    const belt = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.24, 0.24, 0.56)), dark);
    belt.position.set(0, 0.14, 0.12);
    belt.castShadow = true;
    belt.receiveShadow = true;
    root.add(belt);

    const railGeo = this.trackGeo(new THREE.BoxGeometry(1.26, 0.04, 0.045));
    for (const rz of [-0.14, 0.38]) {
      const rail = new THREE.Mesh(railGeo, cyan);
      rail.position.set(0, 0.27, rz);
      root.add(rail);
    }

    // 組立中の製品ボディ
    this.robotActivePart = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.38, 0.2, 0.26)),
      white
    );
    this.robotActivePart.position.set(0, 0.36, 0.12);
    this.robotActivePart.visible = false;
    root.add(this.robotActivePart);

    // 双腕ロボットアーム（左右2基）
    const baseGeo = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.2, 0.2, 10));
    const upperGeo = this.trackGeo(new THREE.BoxGeometry(0.12, 0.46, 0.12));
    const foreGeo = this.trackGeo(new THREE.BoxGeometry(0.1, 0.1, 0.42));

    const buildArm = (x: number): THREE.Group => {
      const base = new THREE.Mesh(baseGeo, white);
      base.position.set(x, 0.1, -0.34);
      root.add(base);

      const pivot = new THREE.Group();
      pivot.position.set(x, 0.24, -0.34);
      const upper = new THREE.Mesh(upperGeo, orange);
      upper.position.set(0, 0.23, 0);
      upper.castShadow = true;
      const fore = new THREE.Mesh(foreGeo, white);
      fore.position.set(0, 0.44, 0.18);
      const tip = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.08, 0.1)), cyan);
      tip.position.set(0, 0.42, 0.4);
      pivot.add(upper, fore, tip);
      root.add(pivot);
      return pivot;
    };

    this.robotArmLeft = buildArm(-0.36);
    this.robotArmRight = buildArm(0.36);
  }

  /** 令和：ハイテク加工機（ダークチタン合成リング＋回転ネオンシアン・ホログラムトーラス） */
  private buildHightechFabMesh(root: THREE.Group): void {
    const titanium = this.toon('ht_titanium', 0x222c3c);
    const silver = this.toon('ht_silver', 0xc7d6e6);
    const cyanGlow = this.basic('ht_cyan', { color: 0x38e8ff });
    const mintGlow = this.toon('ht_mint', 0x38e8ff, 0x2effc4, 0.9);

    const base = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.56, 0.64, 0.2, 16)), titanium);
    base.position.set(0, 0.1, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);

    // 合成アーチリング（ダークチタン外枠）
    const archGeo = this.trackGeo(new THREE.TorusGeometry(0.46, 0.065, 8, 24));
    const arch = new THREE.Mesh(archGeo, titanium);
    arch.position.set(0, 0.72, 0);
    arch.castShadow = true;
    root.add(arch);

    // 両サイドのチタン支柱
    const strutGeo = this.trackGeo(new THREE.BoxGeometry(0.1, 0.64, 0.12));
    for (const sx of [-0.46, 0.46]) {
      const st = new THREE.Mesh(strutGeo, silver);
      st.position.set(sx, 0.44, 0);
      root.add(st);
    }

    // 回転するネオンシアン・ホログラムトーラス
    const holoGeo = this.trackGeo(new THREE.TorusGeometry(0.34, 0.032, 8, 24));
    this.hightechRingMesh = new THREE.Mesh(holoGeo, cyanGlow);
    this.hightechRingMesh.position.set(0, 0.72, 0);
    root.add(this.hightechRingMesh);

    // 浮遊する精密エネルギーコア
    this.hightechCoreMesh = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.16, 0)), mintGlow);
    this.hightechCoreMesh.position.set(0, 0.72, 0);
    root.add(this.hightechCoreMesh);
  }

  private buildGenericMesh(root: THREE.Group): void {
    const baseMat = this.toon('gen_base', 0x7a6d62);
    const woodMat = this.toon('gen_wood', 0x8d5b34);
    const accentMat = this.toon('gen_acc', 0xe0b040);

    const pedestal = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.88, 0.44, 0.72)), baseMat);
    pedestal.position.y = 0.22;
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    root.add(pedestal);

    const topPlate = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.96, 0.08, 0.78)), woodMat);
    topPlate.position.y = 0.48;
    topPlate.castShadow = true;
    root.add(topPlate);

    this.genericActiveItem = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.28, 0.18, 0.28)),
      accentMat
    );
    this.genericActiveItem.position.set(0, 0.61, 0);
    this.genericActiveItem.visible = false;
    root.add(this.genericActiveItem);

    this.genericWorkArm = new THREE.Group();
    this.genericWorkArm.position.set(-0.32, 0.66, 0);
    root.add(this.genericWorkArm);

    const arm = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 0.07, 0.07)), woodMat);
    arm.position.set(0.22, 0, 0);
    const head = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.16, 0.22, 0.16)), baseMat);
    head.position.set(0.42, -0.06, 0);
    this.genericWorkArm.add(arm, head);
  }

  /** ステーション上空（y = 1.65）に浮かぶ 3D プログレスゲージを構築 */
  private buildProgressGauge(): void {
    const { stationPos } = this.config;
    this.progressGroup = new THREE.Group();
    this.progressGroup.position.set(stationPos.x, stationPos.y + 1.65, stationPos.z);
    // カメラ方向 (+X, +Y, +Z) へ正面を向ける
    this.progressGroup.rotation.order = 'YXZ';
    this.progressGroup.rotation.y = Math.PI / 4;
    this.progressGroup.rotation.x = -0.34;
    this.progressGroup.visible = false;
    this.group.add(this.progressGroup);

    const bgMat = this.basic('pg_bg', { color: 0x162028 });
    const bgBar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.98, 0.16, 0.06)), bgMat);
    this.progressGroup.add(bgBar);

    const capGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10));
    capGeo.rotateX(Math.PI / 2);
    for (const cx of [-0.49, 0.49]) {
      const cap = new THREE.Mesh(capGeo, bgMat);
      cap.position.x = cx;
      this.progressGroup.add(cap);
    }

    // 左端基準で 0..1 スケールするためジオメトリを +0.46 ずらす
    const fillGeo = this.trackGeo(new THREE.BoxGeometry(0.92, 0.095, 0.075));
    fillGeo.translate(0.46, 0, 0);
    const fillMat = this.basic('pg_fill', { color: 0x9cf056 });
    this.progressFillMesh = new THREE.Mesh(fillGeo, fillMat);
    this.progressFillMesh.position.set(-0.46, 0, 0.01);
    this.progressFillMesh.scale.x = 0.001;
    this.progressGroup.add(this.progressFillMesh);
  }

  /** ステーション上空に浮かぶ「入力アイコン → 出力アイコン」（2素材時は A+B → C）レシピピル看板を構築 */
  private buildRecipeBadge(): void {
    const { stationPos, inputItem, outputItem, secondaryInputItem, secondaryInputZonePos } = this.config;
    const isDual = Boolean(secondaryInputItem && secondaryInputZonePos);
    const width = isDual ? 500 : 420;
    const height = 114;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);

    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    this.ownedMaterials.push(mat);

    const c = canvas.getContext('2d');
    if (c) {
      c.clearRect(0, 0, width, height);
      c.fillStyle = 'rgba(14, 22, 34, 0.95)';
      c.strokeStyle = isDual ? '#ffd54f' : '#ffebb3';
      c.lineWidth = 6;
      c.beginPath();
      c.roundRect(10, 10, width - 20, height - 20, 44);
      c.fill();
      c.stroke();

      const label =
        isDual && secondaryInputItem
          ? `${ITEM_DEFS[inputItem].icon}+${ITEM_DEFS[secondaryInputItem].icon} → ${ITEM_DEFS[outputItem].icon}`
          : `${ITEM_DEFS[inputItem].icon} → ${ITEM_DEFS[outputItem].icon}`;
      let fontSize = isDual ? 46 : 52;
      c.font = `900 ${fontSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
      const measured = c.measureText(label).width;
      if (measured > width - 56) {
        fontSize = Math.max(26, Math.floor((fontSize * (width - 56)) / measured));
        c.font = `900 ${fontSize}px "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif`;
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
      c.strokeText(label, width / 2, height / 2 + 2);
      c.shadowColor = 'transparent';
      c.fillStyle = '#ffffff';
      c.fillText(label, width / 2, height / 2 + 2);
      tex.needsUpdate = true;
    }

    this.recipeBadgeBaseY = stationPos.y + 2.25;
    this.recipeBadgeSprite = new THREE.Sprite(mat);
    this.recipeBadgeSprite.renderOrder = 14;
    this.recipeBadgeSprite.scale.set(isDual ? 1.85 : 1.52, 0.42, 1);
    this.recipeBadgeSprite.position.set(stationPos.x, this.recipeBadgeBaseY, stationPos.z);
    this.group.add(this.recipeBadgeSprite);
  }

  /** 加工中パーティクル（火の粉／木くず／蒸気／ネオン粒子）プールを初期化 */
  private buildParticles(): void {
    const kind = this.config.visualKind;
    const isSawmill = kind === 'sawmill';
    const isCyber = kind === 'semicon_fab' || kind === 'robot_line' || kind === 'hightech_fab';
    const isSteam = kind === 'silk_factory';
    const geo = this.trackGeo(
      isSawmill
        ? new THREE.BoxGeometry(0.065, 0.045, 0.065)
        : new THREE.OctahedronGeometry(0.055, 0)
    );
    const ptKey = isSawmill ? 'sawdust_pt' : isCyber ? 'cyber_pt' : isSteam ? 'steam_pt' : 'ember_pt';
    const ptColor = isSawmill ? 0xf0d296 : isCyber ? 0x38e8ff : isSteam ? 0xf5f0e0 : 0xffb347;
    const mat = this.basic(ptKey, { color: ptColor });
    this.particleMesh = new THREE.InstancedMesh(geo, mat, PARTICLE_COUNT);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.renderOrder = 6;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.55,
        scale: 1,
      });
      this.particleMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.particleMesh);
    this.instancedMeshes.push(this.particleMesh);

    // 2Dステーションスプライト手前で立ち昇る柔らかい白煙・湯気プール（ゼロ割り当て）
    const smokeGeo = this.trackGeo(new THREE.SphereGeometry(0.14, 8, 6));
    const smokeMat = this.basic('station_smoke', {
      color: 0xf8fbff,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, SMOKE_COUNT);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.renderOrder = 6;
    for (let i = 0; i < SMOKE_COUNT; i++) {
      this.smokeParticles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.95,
        scale: 1,
      });
      this.smokeMesh.setMatrixAt(i, this.hiddenMatrix);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.smokeMesh);
    this.instancedMeshes.push(this.smokeMesh);
  }

  private nextRand(): number {
    this.particleSeed = (this.particleSeed * 1664525 + 1013904223) >>> 0;
    return this.particleSeed / 4294967296;
  }

  private spawnStationParticle(): void {
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p || p.active) continue;
      p.active = true;
      p.age = 0;
      // 2Dステーションスプライトよりカメラ手前側へ少しオフセットして視認性を確保
      const sx = this.config.stationPos.x + 0.32;
      const sy = this.config.stationPos.y;
      const sz = this.config.stationPos.z + 0.32;
      const rx = (this.nextRand() - 0.5) * 0.34;
      const rz = (this.nextRand() - 0.5) * 0.34;

      if (this.config.visualKind === 'sawmill') {
        p.x = sx + 0.05 + rx * 0.6;
        p.y = sy + 0.65;
        p.z = sz + rz * 0.6;
        p.vx = (this.nextRand() - 0.5) * 1.4;
        p.vy = 1.05 + this.nextRand() * 0.7;
        p.vz = (this.nextRand() - 0.5) * 1.4;
        p.maxAge = 0.46 + this.nextRand() * 0.18;
      } else {
        p.x = sx + rx * 0.8;
        p.y = sy + 0.42;
        p.z = sz + rz * 0.8;
        p.vx = (this.nextRand() - 0.5) * 0.35;
        p.vy = 0.9 + this.nextRand() * 0.7;
        p.vz = (this.nextRand() - 0.5) * 0.35;
        p.maxAge = 0.55 + this.nextRand() * 0.25;
      }
      p.scale = 0.75 + this.nextRand() * 0.55;
      return;
    }
  }

  /** ステーション手前側から立ち昇る柔らかい白煙・湯気パーティクルを1粒発生 */
  private spawnSmokeParticle(): void {
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const p = this.smokeParticles[i];
      if (!p || p.active) continue;
      p.active = true;
      p.age = 0;
      const sx = this.config.stationPos.x + 0.36;
      const sy = this.config.stationPos.y + 0.72;
      const sz = this.config.stationPos.z + 0.36;
      p.x = sx + (this.nextRand() - 0.5) * 0.28;
      p.y = sy + this.nextRand() * 0.14;
      p.z = sz + (this.nextRand() - 0.5) * 0.28;
      p.vx = (this.nextRand() - 0.5) * 0.22;
      p.vy = (this.processing ? 0.88 : 0.58) + this.nextRand() * 0.32;
      p.vz = (this.nextRand() - 0.5) * 0.22;
      p.maxAge = 0.85 + this.nextRand() * 0.4;
      p.scale = (this.processing ? 0.9 : 0.64) + this.nextRand() * 0.36;
      return;
    }
  }

  // -------------------------------------------------------------------------
  // 公開 API
  // -------------------------------------------------------------------------
  public canAcceptInput(): boolean {
    return this.inputCount < this.config.maxInputStack;
  }

  public addInput(count = 1): boolean {
    if (count <= 0) return false;
    const space = this.config.maxInputStack - this.inputCount;
    if (space <= 0) return false;
    this.inputCount += Math.min(count, space);
    return true;
  }

  public hasOutput(): boolean {
    return this.outputCount > 0;
  }

  public popOutput(): boolean {
    if (this.outputCount <= 0) return false;
    this.outputCount -= 1;
    return true;
  }

  public getInputCount(): number {
    return this.inputCount;
  }

  public getOutputCount(): number {
    return this.outputCount;
  }

  public getProgress(): number {
    if (!this.processing || this.config.processDuration <= 0) return 0;
    return Math.min(1, Math.max(0, this.processElapsed / this.config.processDuration));
  }

  public isProcessing(): boolean {
    return this.processing;
  }

  public getTopInputWorldPos(out: THREE.Vector3): THREE.Vector3 {
    const idx = Math.max(0, this.inputCount - 1);
    const col = idx % 2;
    const row = Math.floor(idx / 2) % 2;
    const layer = Math.floor(idx / 4);
    const h = ITEM_DEFS[this.config.inputItem].stackHeight;
    out.set(
      this.config.inputZonePos.x + (col - 0.5) * 0.34,
      this.config.inputZonePos.y + 0.08 + layer * h,
      this.config.inputZonePos.z + (row - 0.5) * 0.34
    );
    return out;
  }

  public getTopOutputWorldPos(out: THREE.Vector3): THREE.Vector3 {
    const idx = Math.max(0, this.outputCount - 1);
    const perLayer = this.outputCols * this.outputRows;
    const inLayer = idx % perLayer;
    const col = inLayer % this.outputCols;
    const row = Math.floor(inLayer / this.outputCols);
    const layer = Math.floor(idx / perLayer);
    const h = ITEM_DEFS[this.config.outputItem].stackHeight;
    out.set(
      this.config.outputZonePos.x + (col - (this.outputCols - 1) * 0.5) * 0.37,
      this.config.outputZonePos.y + this.outputBaseYOffset + layer * h,
      this.config.outputZonePos.z + (row - (this.outputRows - 1) * 0.5) * 0.34
    );
    return out;
  }

  public hasSecondaryInput(): boolean {
    return Boolean(this.config.secondaryInputItem && this.config.secondaryInputZonePos);
  }

  public canAcceptSecondaryInput(): boolean {
    if (!this.hasSecondaryInput()) return false;
    return this.secondaryInputCount < this.config.maxInputStack;
  }

  public addSecondaryInput(count = 1): boolean {
    if (!this.hasSecondaryInput() || count <= 0) return false;
    const space = this.config.maxInputStack - this.secondaryInputCount;
    if (space <= 0) return false;
    this.secondaryInputCount += Math.min(count, space);
    return true;
  }

  public getSecondaryInputCount(): number {
    return this.secondaryInputCount;
  }

  public getTopSecondaryInputWorldPos(out: THREE.Vector3): THREE.Vector3 {
    const secPos = this.config.secondaryInputZonePos ?? this.config.inputZonePos;
    const secItem = this.config.secondaryInputItem ?? this.config.inputItem;
    const idx = Math.max(0, this.secondaryInputCount - 1);
    const col = idx % 2;
    const row = Math.floor(idx / 2) % 2;
    const layer = Math.floor(idx / 4);
    const h = ITEM_DEFS[secItem].stackHeight;
    out.set(
      secPos.x + (col - 0.5) * 0.34,
      secPos.y + 0.08 + layer * h,
      secPos.z + (row - 0.5) * 0.34
    );
    return out;
  }

  public restoreCounts(input: number, output: number, secondaryInput = 0): void {
    this.inputCount = Math.max(0, Math.min(this.config.maxInputStack, Math.floor(input)));
    this.outputCount = Math.max(0, Math.min(this.config.maxOutputStack, Math.floor(output)));
    this.secondaryInputCount = this.hasSecondaryInput()
      ? Math.max(0, Math.min(this.config.maxInputStack, Math.floor(secondaryInput)))
      : 0;
    this.processing = false;
    this.processElapsed = 0;
  }

  public update(
    dt: number,
    elapsedSec: number,
    speedMult: number,
    itemPool: MultiItemInstancedPool
  ): void {
    const hasSecondary = this.hasSecondaryInput();

    // 1. 加工サイクル進行（2素材合成時は両入力が1以上揃って初めて1個ずつ消費）
    if (
      !this.processing &&
      this.inputCount > 0 &&
      (!hasSecondary || this.secondaryInputCount > 0) &&
      this.outputCount < this.config.maxOutputStack
    ) {
      this.inputCount -= 1;
      if (hasSecondary) {
        this.secondaryInputCount -= 1;
      }
      this.processing = true;
      this.processElapsed = 0;
    }

    if (this.processing) {
      const rate = Math.max(0.1, speedMult);
      this.processElapsed += dt * rate;
      while (this.processing && this.processElapsed >= this.config.processDuration) {
        if (this.outputCount < this.config.maxOutputStack) {
          this.outputCount += 1;
          this.processElapsed -= this.config.processDuration;
          if (
            this.inputCount > 0 &&
            (!hasSecondary || this.secondaryInputCount > 0) &&
            this.outputCount < this.config.maxOutputStack
          ) {
            this.inputCount -= 1;
            if (hasSecondary) {
              this.secondaryInputCount -= 1;
            }
          } else {
            this.processing = false;
            this.processElapsed = 0;
          }
        } else {
          this.processElapsed = this.config.processDuration;
          break;
        }
      }
    }

    // 2. リング脈動＆プログレスゲージ＆レシピ看板ボビング
    const inPulse = 1 + Math.sin(elapsedSec * 4.2) * 0.05;
    this.inputRingGroup.scale.set(inPulse, 1, inPulse);
    if (this.secondaryRingGroup) {
      const secPulse = 1 + Math.sin(elapsedSec * 4.2 + 0.7) * 0.05;
      this.secondaryRingGroup.scale.set(secPulse, 1, secPulse);
    }
    const outPulse = 1 + Math.sin(elapsedSec * 4.2 + 1.4) * (this.outputCount > 0 ? 0.08 : 0.04);
    this.outputRingGroup.scale.set(outPulse, 1, outPulse);

    const badgePhase = this.config.visualKind === 'sawmill' ? 1.3 : 0;
    this.recipeBadgeSprite.position.y =
      this.recipeBadgeBaseY + Math.sin(elapsedSec * 2.5 + badgePhase) * 0.055;

    if (this.processing) {
      this.progressGroup.visible = true;
      this.progressFillMesh.scale.x = Math.max(0.02, this.getProgress());
    } else {
      this.progressGroup.visible = false;
    }

    // 3. 加工機の3Dアニメーション
    switch (this.config.visualKind) {
      case 'campfire': {
        const flicker = 0.9 + Math.sin(elapsedSec * 14.5) * 0.12 + Math.cos(elapsedSec * 23) * 0.06;
        const power = this.processing ? 1.15 : 0.72;
        if (this.outerFlameMesh) {
          this.outerFlameMesh.scale.set(power * (0.94 + flicker * 0.08), power * flicker, power);
        }
        if (this.innerFlameMesh) {
          this.innerFlameMesh.scale.set(power, power * (1.06 - flicker * 0.08), power);
        }
        if (this.activeRoastGroup) {
          this.activeRoastGroup.visible = this.processing;
        }
        if (this.spitPivotGroup && this.processing) {
          this.spitPivotGroup.rotation.x += dt * 4.6;
        }
        break;
      }
      case 'sawmill': {
        if (this.activeSawLogGroup) {
          this.activeSawLogGroup.visible = this.processing;
          if (this.processing) {
            this.activeSawLogGroup.rotation.x += dt * 2.4;
          }
        }
        if (this.sawArmPivot) {
          if (this.processing) {
            const stroke = Math.sin(elapsedSec * 14);
            this.sawArmPivot.position.x = -0.32 + stroke * 0.1;
            this.sawArmPivot.rotation.z = -0.1 + Math.cos(elapsedSec * 14) * 0.08;
          } else {
            this.sawArmPivot.position.x = -0.32;
            this.sawArmPivot.rotation.z = 0.18;
          }
        }
        break;
      }
      case 'blacksmith': {
        if (this.smithHearthGlow) {
          const glowScale = this.processing
            ? 1.0 + Math.sin(elapsedSec * 13) * 0.08
            : 0.9 + Math.sin(elapsedSec * 4) * 0.04;
          this.smithHearthGlow.scale.set(glowScale, glowScale, glowScale);
        }
        if (this.smithActiveBlade) {
          this.smithActiveBlade.visible = this.processing;
        }
        if (this.smithHammerPivot) {
          this.smithHammerPivot.rotation.z = this.processing
            ? -0.25 + Math.abs(Math.sin(elapsedSec * 11)) * 0.85
            : 0.42;
        }
        break;
      }
      case 'kiln': {
        if (this.kilnFireMesh) {
          const pulse = this.processing
            ? 1.02 + Math.sin(elapsedSec * 14) * 0.12
            : 0.78 + Math.sin(elapsedSec * 5) * 0.06;
          this.kilnFireMesh.scale.set(pulse, pulse, 1);
        }
        if (this.kilnActiveTile) {
          this.kilnActiveTile.visible = this.processing;
        }
        break;
      }
      case 'silk_factory': {
        const reelSpeed = this.processing ? 6.4 : 1.1;
        for (let i = 0; i < this.silkReels.length; i++) {
          const reel = this.silkReels[i];
          if (!reel) continue;
          reel.rotation.z += dt * reelSpeed * (i % 2 === 0 ? 1 : -1);
        }
        if (this.silkActiveSpool) {
          this.silkActiveSpool.visible = this.processing;
          if (this.processing) {
            this.silkActiveSpool.rotation.x += dt * 5.0;
          }
        }
        break;
      }
      case 'blast_furnace': {
        if (this.furnaceCoreMesh) {
          const s = this.processing
            ? 1.05 + Math.sin(elapsedSec * 12) * 0.1
            : 0.86 + Math.sin(elapsedSec * 4) * 0.05;
          this.furnaceCoreMesh.scale.set(s, s, 1);
        }
        if (this.furnaceActiveIngot) {
          this.furnaceActiveIngot.visible = this.processing;
        }
        break;
      }
      case 'semicon_fab': {
        if (this.semiconWaferMesh) {
          const s = this.processing ? 1.0 + Math.sin(elapsedSec * 8) * 0.06 : 0.94;
          this.semiconWaferMesh.scale.set(s, 1, s);
        }
        if (this.semiconArmPivot) {
          this.semiconArmPivot.position.z = this.processing ? Math.sin(elapsedSec * 6.5) * 0.24 : 0;
        }
        break;
      }
      case 'robot_line': {
        if (this.robotActivePart) {
          this.robotActivePart.visible = this.processing;
          if (this.processing) {
            this.robotActivePart.position.x = Math.sin(elapsedSec * 3.5) * 0.28;
          }
        }
        if (this.robotArmLeft) {
          this.robotArmLeft.rotation.x = this.processing ? 0.22 + Math.sin(elapsedSec * 8) * 0.34 : 0.08;
        }
        if (this.robotArmRight) {
          this.robotArmRight.rotation.x = this.processing ? 0.22 + Math.cos(elapsedSec * 8) * 0.34 : 0.08;
        }
        break;
      }
      case 'hightech_fab': {
        if (this.hightechRingMesh) {
          const rotSpeed = this.processing ? 4.4 : 1.2;
          this.hightechRingMesh.rotation.y += dt * rotSpeed;
          this.hightechRingMesh.rotation.x = Math.sin(elapsedSec * 2.2) * 0.35;
        }
        if (this.hightechCoreMesh) {
          const coreSpeed = this.processing ? 5.2 : 1.5;
          this.hightechCoreMesh.rotation.y -= dt * coreSpeed;
          this.hightechCoreMesh.position.y = 0.72 + Math.sin(elapsedSec * 4.5) * 0.06;
          const s = this.processing ? 1.15 : 0.85;
          this.hightechCoreMesh.scale.setScalar(s);
        }
        break;
      }
      default: {
        if (this.genericActiveItem) {
          this.genericActiveItem.visible = this.processing;
        }
        if (this.genericWorkArm) {
          this.genericWorkArm.rotation.z = this.processing ? Math.sin(elapsedSec * 12) * 0.35 : 0.25;
        }
        break;
      }
    }

    // 3.5. 2Dハイブリッドスプライトの稼働パルス演出（焚き火は常時ゆらぎ）
    this.hybridSprite?.updateStationPulse(
      dt,
      elapsedSec,
      this.processing || this.config.visualKind === 'campfire'
    );

    // 4. 加工パーティクル＆立ち昇る白煙・湯気更新（ゼロ割り当て）
    if (this.processing) {
      this.particleSpawnTimer += dt;
      while (this.particleSpawnTimer >= 0.075) {
        this.particleSpawnTimer -= 0.075;
        this.spawnStationParticle();
      }
    } else {
      this.particleSpawnTimer = 0;
    }

    let anyParticle = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p) continue;
      if (!p.active) {
        this.particleMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      anyParticle = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.particleMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (this.config.visualKind === 'sawmill') {
        p.vy -= 4.2 * dt;
      }
      const lifeRatio = 1 - p.age / p.maxAge;
      const sc = p.scale * lifeRatio;
      this.scratchObj.position.set(p.x, p.y, p.z);
      this.scratchObj.rotation.set(p.age * 4, p.age * 5, 0);
      this.scratchObj.scale.setScalar(Math.max(0.01, sc));
      this.scratchObj.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.scratchObj.matrix);
    }
    if (anyParticle || this.processing) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    // 焚き火は常時（調理中は強め）、その他の加工機は稼働中のみ白煙・湯気を立ち昇らせる
    const isCampfire = this.config.visualKind === 'campfire';
    const shouldEmitSmoke = isCampfire || this.processing;
    if (shouldEmitSmoke) {
      const smokeInterval = isCampfire ? (this.processing ? 0.14 : 0.3) : 0.18;
      this.smokeSpawnTimer += dt;
      while (this.smokeSpawnTimer >= smokeInterval) {
        this.smokeSpawnTimer -= smokeInterval;
        this.spawnSmokeParticle();
      }
    } else {
      this.smokeSpawnTimer = 0;
    }

    let anySmoke = false;
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const s = this.smokeParticles[i];
      if (!s) continue;
      if (!s.active) {
        this.smokeMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      anySmoke = true;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        this.smokeMesh.setMatrixAt(i, this.hiddenMatrix);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const t = s.age / s.maxAge;
      const sc = s.scale * (0.45 + Math.sin(t * Math.PI) * 1.15) * (1 - t * 0.28);
      this.scratchObj.position.set(s.x, s.y, s.z);
      this.scratchObj.rotation.set(0, 0, 0);
      this.scratchObj.scale.setScalar(Math.max(0.01, sc));
      this.scratchObj.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.scratchObj.matrix);
    }
    if (anySmoke || shouldEmitSmoke) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
    }

    // 5. 入力スタック（2×2グリッド）、第2入力スタック、出力スタック（outputCols×outputRows）をプールへ登録
    const inH = ITEM_DEFS[this.config.inputItem].stackHeight;
    for (let i = 0; i < this.inputCount; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2) % 2;
      const layer = Math.floor(i / 4);
      this.scratchObj.position.set(
        this.config.inputZonePos.x + (col - 0.5) * 0.34,
        this.config.inputZonePos.y + 0.08 + layer * inH,
        this.config.inputZonePos.z + (row - 0.5) * 0.34
      );
      this.scratchObj.rotation.set(0, (layer % 2) * 0.14, 0);
      this.scratchObj.scale.setScalar(1);
      this.scratchObj.updateMatrix();
      itemPool.pushInstance(this.config.inputItem, this.scratchObj.matrix);
    }

    if (hasSecondary && this.config.secondaryInputItem && this.config.secondaryInputZonePos) {
      const secItem = this.config.secondaryInputItem;
      const secPos = this.config.secondaryInputZonePos;
      const secH = ITEM_DEFS[secItem].stackHeight;
      for (let i = 0; i < this.secondaryInputCount; i++) {
        const col = i % 2;
        const row = Math.floor(i / 2) % 2;
        const layer = Math.floor(i / 4);
        this.scratchObj.position.set(
          secPos.x + (col - 0.5) * 0.34,
          secPos.y + 0.08 + layer * secH,
          secPos.z + (row - 0.5) * 0.34
        );
        this.scratchObj.rotation.set(0, (layer % 2) * 0.14, 0);
        this.scratchObj.scale.setScalar(1);
        this.scratchObj.updateMatrix();
        itemPool.pushInstance(secItem, this.scratchObj.matrix);
      }
    }

    const outH = ITEM_DEFS[this.config.outputItem].stackHeight;
    const perLayer = this.outputCols * this.outputRows;
    for (let i = 0; i < this.outputCount; i++) {
      const inLayer = i % perLayer;
      const col = inLayer % this.outputCols;
      const row = Math.floor(inLayer / this.outputCols);
      const layer = Math.floor(i / perLayer);
      this.scratchObj.position.set(
        this.config.outputZonePos.x + (col - (this.outputCols - 1) * 0.5) * 0.37,
        this.config.outputZonePos.y + this.outputBaseYOffset + layer * outH,
        this.config.outputZonePos.z + (row - (this.outputRows - 1) * 0.5) * 0.34
      );
      this.scratchObj.rotation.set(0, (layer % 2) * 0.08, 0);
      this.scratchObj.scale.setScalar(1);
      this.scratchObj.updateMatrix();
      itemPool.pushInstance(this.config.outputItem, this.scratchObj.matrix);
    }
  }

  public dispose(): void {
    this.hybridSprite?.dispose();
    this.hybridSprite = null;

    for (const im of this.instancedMeshes) {
      im.dispose();
    }
    this.instancedMeshes.length = 0;

    for (const g of this.geometries) {
      g.dispose();
    }
    this.geometries.length = 0;

    for (const m of this.ownedMaterials) {
      m.dispose();
    }
    this.ownedMaterials.length = 0;

    for (const t of this.textures) {
      t.dispose();
    }
    this.textures.length = 0;
    this.silkReels.length = 0;
  }
}
