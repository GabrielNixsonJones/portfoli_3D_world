import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export interface InstancingStats {
  originalMeshCount: number;
  instancedBatchCount: number;
  drawCallsSaved: number;
  meadowGrassCount: number;
  meadowFlowerCount: number;
}

interface WindUniformRef {
  value: number;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Build a crisp stylized 3-crossed-blade grass tuft BufferGeometry with darker root-to-bright-tip vertex colors.
 * Rendered across the island in 1 single GPU InstancedMesh draw call.
 */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const bladeCount = 5;
  const baseCol = new THREE.Color('#275425');
  const midCol = new THREE.Color('#478936');
  const tipCol = new THREE.Color('#83ba4f');

  let vOffset = 0;
  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2 + (i % 2) * 0.28;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const tx = -sa;
    const tz = ca;

    const rOff = 0.05 + (i % 3) * 0.045;
    const ox = ca * rOff;
    const oz = sa * rOff;
    const h = 0.34 + (i % 3) * 0.09;
    const lean = 0.12 + (i % 2) * 0.06;
    const hw = 0.055;

    // 5 vertices per curved tapering grass blade: bottom L/R, mid L/R, pointed tip
    const verts: [number, number, number, THREE.Color][] = [
      [ox - tx * hw, 0.0, oz - tz * hw, baseCol],
      [ox + tx * hw, 0.0, oz + tz * hw, baseCol],
      [ox + ca * (lean * 0.42) - tx * (hw * 0.65), h * 0.54, oz + sa * (lean * 0.42) - tz * (hw * 0.65), midCol],
      [ox + ca * (lean * 0.42) + tx * (hw * 0.65), h * 0.54, oz + sa * (lean * 0.42) + tz * (hw * 0.65), midCol],
      [ox + ca * lean, h, oz + sa * lean, tipCol],
    ];

    for (const [vx, vy, vz, col] of verts) {
      positions.push(vx, vy, vz);
      // Upward-biased normal for soft stylized cel/PBR grass shading
      normals.push(ca * 0.28, 0.92, sa * 0.28);
      colors.push(col.r, col.g, col.b);
    }

    indices.push(
      vOffset + 0, vOffset + 1, vOffset + 2,
      vOffset + 1, vOffset + 3, vOffset + 2,
      vOffset + 2, vOffset + 3, vOffset + 4
    );
    vOffset += 5;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Build a crisp 5-petal fallen sakura & alpine wildflower cluster BufferGeometry for GPU-instanced meadow scatter.
 */
function createWildflowerClusterGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const innerCol = new THREE.Color('#ff8db8');
  const outerCol = new THREE.Color('#ffe5ef');

  const blooms = [
    { x: 0.0, y: 0.09, z: 0.0, s: 0.13, tilt: 0.12 },
    { x: 0.16, y: 0.07, z: 0.11, s: 0.10, tilt: -0.18 },
    { x: -0.14, y: 0.08, z: 0.09, s: 0.11, tilt: 0.22 },
  ];

  let vOffset = 0;
  for (const b of blooms) {
    // Center vertex
    positions.push(b.x, b.y, b.z);
    normals.push(0, 1, 0);
    colors.push(innerCol.r, innerCol.g, innerCol.b);
    const centerIdx = vOffset++;

    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      const aL = a - 0.36;
      const aR = a + 0.36;
      const rMid = b.s * 0.72;
      const rTip = b.s * 1.05;

      const xL = b.x + Math.cos(aL) * rMid;
      const zL = b.z + Math.sin(aL) * rMid;
      const xTip = b.x + Math.cos(a) * rTip;
      const zTip = b.z + Math.sin(a) * rTip;
      const xR = b.x + Math.cos(aR) * rMid;
      const zR = b.z + Math.sin(aR) * rMid;

      const yLift = b.y + 0.025 + Math.sin(a) * b.tilt * 0.04;
      positions.push(xL, yLift, zL, xTip, yLift + 0.015, zTip, xR, yLift, zR);
      normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      colors.push(
        outerCol.r, outerCol.g, outerCol.b,
        outerCol.r, outerCol.g, outerCol.b,
        outerCol.r, outerCol.g, outerCol.b
      );

      indices.push(
        centerIdx, vOffset, vOffset + 1,
        centerIdx, vOffset + 1, vOffset + 2
      );
      vOffset += 3;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Inject gentle GPU wind sway into an InstancedMesh MeshStandardMaterial using world-space phase & vertex height.
 */
function attachWindSway(
  mat: THREE.MeshStandardMaterial,
  timeUniform: WindUniformRef,
  amplitude: number,
  speed: number,
  heightStart: number,
  heightScale = 2.0
): void {
  const key = `wind_${amplitude.toFixed(3)}_${speed.toFixed(2)}_${heightStart.toFixed(2)}_${heightScale.toFixed(2)}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float swayMask = clamp((position.y - ${heightStart.toFixed(3)}) * ${heightScale.toFixed(3)}, 0.0, 1.0);
          vec3 instPos = vec3(0.0);
          #ifdef USE_INSTANCING
            instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #endif
          float phase = uWindTime * ${speed.toFixed(3)} + instPos.x * 0.19 + instPos.z * 0.23;
          transformed.x += sin(phase) * swayMask * ${amplitude.toFixed(4)};
          transformed.z += cos(phase * 0.83 + 1.1) * swayMask * ${(amplitude * 0.72).toFixed(4)};
        }`
      );
  };
  mat.needsUpdate = true;
}

export class InstancingSystem {
  public readonly windTime: WindUniformRef = { value: 0 };
  public readonly meadowGroup = new THREE.Group();
  private readonly animatedMats = new Set<THREE.MeshStandardMaterial>();

  constructor() {
    this.meadowGroup.name = 'GPUInstancedMeadow';
  }

  /**
   * Automatically batch every repeated (BufferGeometry, Material) mesh group inside `worldRoot`
   * (Space Colonization Sakura trees, spruces, shrubs, coastal rocks, shoreline reeds & flowers)
   * into true GPU `THREE.InstancedMesh` batches with subtle per-instance color variation & breeze sway.
   */
  public consolidateRepeatedMeshes(
    worldRoot: THREE.Object3D,
    skipCamMat: Set<string>,
    cameraOccluders: THREE.Mesh[]
  ): { originalMeshCount: number; instancedBatchCount: number; drawCallsSaved: number } {
    worldRoot.updateMatrixWorld(true);

    const groups = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material; meshes: THREE.Mesh[] }>();
    const matIds = new WeakMap<THREE.Material, number>();
    const geoIds = new WeakMap<THREE.BufferGeometry, number>();
    let nextId = 1;

    const getId = <T extends object>(map: WeakMap<T, number>, obj: T): number => {
      let id = map.get(obj);
      if (!id) {
        id = nextId++;
        map.set(obj, id);
      }
      return id;
    };

    worldRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || (obj as THREE.InstancedMesh).isInstancedMesh) return;
      const mesh = obj as THREE.Mesh;
      if (Array.isArray(mesh.material) || !mesh.material) return;
      const key = `${getId(geoIds, mesh.geometry)}_${getId(matIds, mesh.material)}`;
      let entry = groups.get(key);
      if (!entry) {
        entry = { geo: mesh.geometry, mat: mesh.material, meshes: [] };
        groups.set(key, entry);
      }
      entry.meshes.push(mesh);
    });

    const instancedContainer = new THREE.Group();
    instancedContainer.name = 'GPUInstancedProps';

    let originalMeshCount = 0;
    let instancedBatchCount = 0;
    const rng = seededRand(20261225);
    const tint = new THREE.Color();

    for (const { geo, mat, meshes } of groups.values()) {
      if (meshes.length < 2) continue;

      originalMeshCount += meshes.length;
      instancedBatchCount++;

      const inst = new THREE.InstancedMesh(geo, mat, meshes.length);
      inst.name = `Instanced_${meshes[0].name}_${meshes.length}x`;
      const baseNameLower = meshes[0].name.toLowerCase();
      const isTinyClutter =
        baseNameLower.includes('flower') ||
        baseNameLower.includes('grass') ||
        baseNameLower.includes('reed') ||
        baseNameLower.includes('mushroom') ||
        baseNameLower.includes('shrub');
      inst.castShadow = !isTinyClutter;
      inst.receiveShadow = true;
      inst.frustumCulled = false;

      const matName = mat.name || '';
      const isSakuraCanopy = matName === 'AnimeSakuraBlossomMat';
      const isNature = matName === 'Nature | face colors';

      for (let i = 0; i < meshes.length; i++) {
        const m = meshes[i];
        inst.setMatrixAt(i, m.matrixWorld);

        // Subtle organic per-instance color variation (centered near 1.0 to preserve authored palette)
        if (isSakuraCanopy) {
          const shift = (rng() - 0.5) * 0.14;
          tint.setRGB(1.0 + shift * 0.4, 0.96 - shift * 0.35, 0.99 + shift * 0.25);
        } else if (isNature) {
          const shift = (rng() - 0.5) * 0.16;
          tint.setRGB(0.97 + shift * 0.45, 0.99 + shift * 0.55, 0.96 - shift * 0.25);
        } else {
          const shift = (rng() - 0.5) * 0.10;
          tint.setRGB(0.98 + shift, 0.98 + shift, 0.98 + shift);
        }
        inst.setColorAt(i, tint);

        // Remove individual mesh from glTF scene graph (now rendered inside `inst`)
        m.parent?.remove(m);
      }

      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

      // Gentle breeze sway on GPU-instanced Space Colonization Sakura blossom canopies
      if (isSakuraCanopy && mat instanceof THREE.MeshStandardMaterial && !this.animatedMats.has(mat)) {
        attachWindSway(mat, this.windTime, 0.065, 1.35, 2.0, 0.35);
        this.animatedMats.add(mat);
      }

      // Preserve BVH camera occlusion raycasting for solid instanced props (rocks, trunks)
      if (!skipCamMat.has(matName)) {
        const bvhGeo = geo as THREE.BufferGeometry & { boundsTree?: MeshBVH };
        if (!bvhGeo.boundsTree) {
          bvhGeo.boundsTree = new MeshBVH(bvhGeo);
        }
        cameraOccluders.push(inst);
      }

      instancedContainer.add(inst);
    }

    worldRoot.add(instancedContainer);

    return {
      originalMeshCount,
      instancedBatchCount,
      drawCallsSaved: Math.max(0, originalMeshCount - instancedBatchCount),
    };
  }

  /**
   * Scatter GPU-instanced wind-swaying grass tufts & fallen sakura wildflower clusters organically across
   * the green grassy terraces of the island (sampled directly from terrain triangles — zero grass on roads/plazas!).
   */
  public populateMeadowFoliage(
    worldRoot: THREE.Object3D,
    waterLevel: number,
    walkBvh: MeshBVH | null = null,
    obsBvh: MeshBVH | null = null,
    targetGrass = 1550,
    targetFlowers = 280
  ): { meadowGrassCount: number; meadowFlowerCount: number } {
    worldRoot.updateMatrixWorld(true);

    // Find the vertex-colored island terrain mesh
    let terrainMesh: THREE.Mesh | null = null;
    worldRoot.traverse((obj) => {
      if (terrainMesh || !(obj as THREE.Mesh).isMesh) return;
      const m = obj as THREE.Mesh;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (mat && mat.name === 'VillageTerrainMat') {
        terrainMesh = m;
      }
    });

    if (!terrainMesh) {
      return { meadowGrassCount: 0, meadowFlowerCount: 0 };
    }

    const tMesh = terrainMesh as THREE.Mesh;
    const geo = tMesh.geometry;
    const posAttr = geo.getAttribute('position');
    const colAttr = geo.getAttribute('color');
    if (!posAttr || !colAttr) {
      return { meadowGrassCount: 0, meadowFlowerCount: 0 };
    }

    const idxAttr = geo.getIndex();
    const triCount = idxAttr ? idxAttr.count / 3 : posAttr.count / 3;
    const worldMat = tMesh.matrixWorld;

    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const p2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const fn = new THREE.Vector3();
    const c0 = new THREE.Color();
    const c1 = new THREE.Color();
    const c2 = new THREE.Color();

    // Collect valid grassy triangle centers & areas for area-weighted sampling
    interface GrassTri {
      a: THREE.Vector3;
      b: THREE.Vector3;
      c: THREE.Vector3;
      area: number;
    }
    const candidates: GrassTri[] = [];
    let totalArea = 0;

    // Keep major plazas, stairs, and pier clear of wild grass
    const isClearedZone = (x: number, z: number): boolean => {
      // Pier & harbor plaza (Blender y in [-82, -22] -> Three z in [22, 82])
      if (Math.abs(x) < 13.0 && z > 21.5 && z < 82.0) return true;
      // Central grand stair corridor & mid plaza (Blender y in [-22, 22] -> Three z in [-22, 22])
      if (Math.abs(x) < 14.5 && z > -18.0 && z < 11.0) return true;
      // Summit sanctuary court (Blender y in [27, 56] -> Three z in [-56, -27])
      if (Math.abs(x) < 20.0 && z > -56.0 && z < -26.5) return true;
      // Northern imperial garden stone courts & canals
      if (Math.abs(x) < 30.0 && z > -114.0 && z < -68.0) return true;
      // West bluff plaza & East cape plaza
      if (Math.hypot(x + 42.0, z + 2.0) < 10.5) return true;
      if (Math.hypot(x - 48.0, z - 23.0) < 10.5) return true;
      if (Math.hypot(x + 23.0, z + 30.0) < 9.5) return true;
      return false;
    };

    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

      p0.fromBufferAttribute(posAttr, i0).applyMatrix4(worldMat);
      p1.fromBufferAttribute(posAttr, i1).applyMatrix4(worldMat);
      p2.fromBufferAttribute(posAttr, i2).applyMatrix4(worldMat);

      const avgY = (p0.y + p1.y + p2.y) / 3;
      if (avgY < waterLevel + 1.55) continue;

      const avgX = (p0.x + p1.x + p2.x) / 3;
      const avgZ = (p0.z + p1.z + p2.z) / 3;
      if (isClearedZone(avgX, avgZ)) continue;

      e1.subVectors(p1, p0);
      e2.subVectors(p2, p0);
      fn.crossVectors(e1, e2);
      const area = fn.length() * 0.5;
      if (area < 0.08) continue;
      fn.normalize();
      if (fn.y < 0.72) continue;

      c0.fromBufferAttribute(colAttr, i0);
      c1.fromBufferAttribute(colAttr, i1);
      c2.fromBufferAttribute(colAttr, i2);
      const avgR = (c0.r + c1.r + c2.r) / 3;
      const avgG = (c0.g + c1.g + c2.g) / 3;
      const avgB = (c0.b + c1.b + c2.b) / 3;

      // Strictly green grassy slopes (exclude sandy beaches & slate cliffs)
      if (avgG < 0.14 || avgG < avgR * 1.18 || avgG < avgB * 1.25) continue;

      totalArea += area;
      candidates.push({ a: p0.clone(), b: p1.clone(), c: p2.clone(), area: totalArea });
    }

    if (candidates.length === 0) {
      return { meadowGrassCount: 0, meadowFlowerCount: 0 };
    }

    const rng = seededRand(884213);
    const pickRandomPoint = (out: THREE.Vector3): void => {
      const target = rng() * totalArea;
      // Binary search cumulative area
      let lo = 0;
      let hi = candidates.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (candidates[mid].area < target) lo = mid + 1;
        else hi = mid;
      }
      const tri = candidates[lo];
      let r1 = rng();
      let r2 = rng();
      if (r1 + r2 > 1) {
        r1 = 1 - r1;
        r2 = 1 - r2;
      }
      out.copy(tri.a)
        .addScaledVector(e1.subVectors(tri.b, tri.a), r1)
        .addScaledVector(e2.subVectors(tri.c, tri.a), r2);
    };

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    const pos = new THREE.Vector3();
    const downDir = new THREE.Vector3(0, -1, 0);
    const probeRay = new THREE.Ray(new THREE.Vector3(), downDir);

    const isSurfaceClear = (p: THREE.Vector3): boolean => {
      // Skip if any elevated walkable plaza, stair, bridge, or building deck covers this terrain point
      if (walkBvh) {
        probeRay.origin.set(p.x, p.y + 8.0, p.z);
        const wHit = walkBvh.raycastFirst(probeRay, THREE.DoubleSide);
        if (wHit && wHit.point.y > p.y + 0.14) return false;
      }
      // Skip if inside/under any building plinth, wall, rock, or tree-trunk obstacle collider
      if (obsBvh) {
        probeRay.origin.set(p.x, p.y + 6.0, p.z);
        const oHit = obsBvh.raycastFirst(probeRay, THREE.DoubleSide);
        if (oHit && oHit.point.y >= p.y - 0.35) return false;
      }
      return true;
    };

    const pickClearPoint = (out: THREE.Vector3): boolean => {
      for (let attempt = 0; attempt < 10; attempt++) {
        pickRandomPoint(out);
        if (isSurfaceClear(out)) return true;
      }
      return false;
    };

    // 1. GPU-instanced wind-swaying meadow grass tufts (1 draw call!)
    const grassGeo = createGrassTuftGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    attachWindSway(grassMat, this.windTime, 0.13, 2.2, 0.04, 2.4);
    this.animatedMats.add(grassMat);

    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, targetGrass);
    grassInst.name = `InstancedMeadowGrass_${targetGrass}x`;
    grassInst.castShadow = false;
    grassInst.receiveShadow = true;
    grassInst.frustumCulled = false;

    let actualGrass = 0;
    for (let i = 0; i < targetGrass; i++) {
      if (!pickClearPoint(pos)) continue;
      dummy.position.set(pos.x, pos.y - 0.04, pos.z);
      dummy.rotation.set(
        (rng() - 0.5) * 0.18,
        rng() * Math.PI * 2,
        (rng() - 0.5) * 0.18
      );
      const sx = 0.82 + rng() * 0.65;
      const sy = 0.78 + rng() * 0.78;
      dummy.scale.set(sx, sy, sx);
      dummy.updateMatrix();
      grassInst.setMatrixAt(actualGrass, dummy.matrix);

      const gVar = (rng() - 0.5) * 0.22;
      tint.setRGB(0.92 + gVar * 0.5, 1.0 + gVar * 0.45, 0.88 - gVar * 0.3);
      grassInst.setColorAt(actualGrass, tint);
      actualGrass++;
    }
    grassInst.count = actualGrass;
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    this.meadowGroup.add(grassInst);

    // 2. GPU-instanced fallen sakura & wildflower meadow clusters (1 draw call!)
    const flowerGeo = createWildflowerClusterGeometry();
    const flowerMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.0,
      emissive: new THREE.Color('#ff8fbe'),
      emissiveIntensity: 0.08,
      side: THREE.DoubleSide,
    });
    attachWindSway(flowerMat, this.windTime, 0.045, 1.85, 0.03, 4.0);
    this.animatedMats.add(flowerMat);

    const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, targetFlowers);
    flowerInst.name = `InstancedMeadowFlowers_${targetFlowers}x`;
    flowerInst.castShadow = false;
    flowerInst.receiveShadow = true;
    flowerInst.frustumCulled = false;

    const palette = [
      new THREE.Color('#ffbdd8'), // Sakura blush
      new THREE.Color('#ffe8f2'), // Pearl petal
      new THREE.Color('#fff1a8'), // Warm alpine buttercup
      new THREE.Color('#d9c8ff'), // Soft coastal iris
    ];

    let actualFlowers = 0;
    for (let i = 0; i < targetFlowers; i++) {
      if (!pickClearPoint(pos)) continue;
      dummy.position.set(pos.x, pos.y + 0.01, pos.z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      const s = 0.8 + rng() * 0.65;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      flowerInst.setMatrixAt(actualFlowers, dummy.matrix);

      // 70% sakura pinks, 30% alpine cream/lavender
      const pIdx = rng() < 0.72 ? (rng() < 0.55 ? 0 : 1) : (rng() < 0.5 ? 2 : 3);
      flowerInst.setColorAt(actualFlowers, palette[pIdx]);
      actualFlowers++;
    }
    flowerInst.count = actualFlowers;
    flowerInst.instanceMatrix.needsUpdate = true;
    if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
    this.meadowGroup.add(flowerInst);

    return {
      meadowGrassCount: actualGrass,
      meadowFlowerCount: actualFlowers,
    };
  }

  public update(elapsed: number): void {
    this.windTime.value = elapsed;
  }
}
