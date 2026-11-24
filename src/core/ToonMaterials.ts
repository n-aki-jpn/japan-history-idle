import * as THREE from 'three';

/**
 * プロシージャルなトゥーン調マテリアル管理クラス
 * 外部テクスチャ読み込み待ちをゼロにし、時代進化時の一括 dispose() にも対応する。
 */
export class ToonMaterialPalette {
  private readonly gradientMap: THREE.DataTexture;
  private readonly materials = new Map<string, THREE.Material>();

  constructor() {
    // くっきりしつつ柔らかい4階調のトゥーンシェーディング用グラデーションマップ
    const shades = new Uint8Array([
      138, 138, 148, 255,
      188, 188, 196, 255,
      232, 232, 236, 255,
      255, 255, 255, 255,
    ]);
    this.gradientMap = new THREE.DataTexture(shades, 4, 1, THREE.RGBAFormat);
    this.gradientMap.minFilter = THREE.NearestFilter;
    this.gradientMap.magFilter = THREE.NearestFilter;
    this.gradientMap.generateMipmaps = false;
    this.gradientMap.needsUpdate = true;
  }

  /** 指定カラーの MeshToonMaterial をキャッシュ付きで取得 */
  public toon(key: string, hexColor: number | string, emissiveHex?: number | string, emissiveIntensity = 0): THREE.MeshToonMaterial {
    const cacheKey = `toon_${key}_${String(hexColor)}_${String(emissiveHex ?? '')}_${emissiveIntensity}`;
    const existing = this.materials.get(cacheKey);
    if (existing instanceof THREE.MeshToonMaterial) {
      return existing;
    }

    const mat = new THREE.MeshToonMaterial({
      color: new THREE.Color(hexColor),
      gradientMap: this.gradientMap,
      emissive: emissiveHex !== undefined ? new THREE.Color(emissiveHex) : new THREE.Color(0x000000),
      emissiveIntensity,
    });
    this.materials.set(cacheKey, mat);
    return mat;
  }

  /** 半透明や発光エフェクト用の Basic / Standard マテリアルをキャッシュ付きで取得 */
  public basic(
    key: string,
    params: THREE.MeshBasicMaterialParameters
  ): THREE.MeshBasicMaterial {
    const cacheKey = `basic_${key}_${String(params.color ?? '')}_${String(params.opacity ?? 1)}`;
    const existing = this.materials.get(cacheKey);
    if (existing instanceof THREE.MeshBasicMaterial) {
      return existing;
    }
    const mat = new THREE.MeshBasicMaterial(params);
    this.materials.set(cacheKey, mat);
    return mat;
  }

  /** 全マテリアルとグラデーションテクスチャを確実に解放 */
  public dispose(): void {
    for (const mat of this.materials.values()) {
      mat.dispose();
    }
    this.materials.clear();
    this.gradientMap.dispose();
  }
}

