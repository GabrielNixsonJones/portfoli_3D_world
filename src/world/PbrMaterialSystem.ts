import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

type MaterialFamily =
  | 'kawara_roof'
  | 'ishigaki_masonry'
  | 'flagstone_cobble'
  | 'shikkui_plaster'
  | 'japanese_wood'
  | 'urushi_lacquer'
  | 'hammered_gold'
  | 'washi_paper'
  | 'karesansui_gravel'
  | 'woven_cloth'
  | 'terrain_meadow'
  | 'cliff_strata'
  | 'sakura_bark';

interface MaterialRecipe {
  family: MaterialFamily;
  uvScale: number;
  normalScale: number;
  roughness: number;
  metalness?: number;
  envMapIntensity?: number;
  useSlopeAlignedUV: boolean;
  nonIndexedUV?: boolean;
}

const MATERIAL_RECIPES: Record<string, MaterialRecipe> = {
  slate_tile_roof: {
    family: 'kawara_roof',
    uvScale: 0.42,
    normalScale: 0.82,
    roughness: 0.72,
    metalness: 0.14,
    envMapIntensity: 1.15,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  teal_tile_roof: {
    family: 'kawara_roof',
    uvScale: 0.42,
    normalScale: 0.82,
    roughness: 0.68,
    metalness: 0.14,
    envMapIntensity: 1.2,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  roof_ridge_trim: {
    family: 'kawara_roof',
    uvScale: 0.55,
    normalScale: 0.55,
    roughness: 0.62,
    metalness: 0.18,
    envMapIntensity: 1.15,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  ishigaki_stone: {
    family: 'ishigaki_masonry',
    uvScale: 0.28,
    normalScale: 0.95,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.75,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  sanctuary_moss_stone: {
    family: 'ishigaki_masonry',
    uvScale: 0.3,
    normalScale: 0.9,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.7,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  cobble_path: {
    family: 'flagstone_cobble',
    uvScale: 0.32,
    normalScale: 0.72,
    roughness: 0.85,
    metalness: 0.03,
    envMapIntensity: 0.85,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  stair_stone: {
    family: 'flagstone_cobble',
    uvScale: 0.36,
    normalScale: 0.7,
    roughness: 0.82,
    metalness: 0.03,
    envMapIntensity: 0.85,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  sanctuary_slate: {
    family: 'flagstone_cobble',
    uvScale: 0.34,
    normalScale: 0.65,
    roughness: 0.72,
    metalness: 0.1,
    envMapIntensity: 1.0,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  shikkui_plaster: {
    family: 'shikkui_plaster',
    uvScale: 0.34,
    normalScale: 0.38,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.7,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  warm_cedar: {
    family: 'japanese_wood',
    uvScale: 0.45,
    normalScale: 0.64,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.85,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  dark_timber: {
    family: 'japanese_wood',
    uvScale: 0.48,
    normalScale: 0.62,
    roughness: 0.74,
    metalness: 0.03,
    envMapIntensity: 0.9,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  lacquer_crimson: {
    family: 'urushi_lacquer',
    uvScale: 0.48,
    normalScale: 0.24,
    roughness: 0.44,
    metalness: 0.08,
    envMapIntensity: 1.3,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  temple_gold: {
    family: 'hammered_gold',
    uvScale: 0.85,
    normalScale: 0.42,
    roughness: 0.34,
    metalness: 0.86,
    envMapIntensity: 1.65,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  sanctuary_obsidian: {
    family: 'hammered_gold',
    uvScale: 0.4,
    normalScale: 0.35,
    roughness: 0.42,
    metalness: 0.3,
    envMapIntensity: 1.35,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  shoji_warm_glow: {
    family: 'washi_paper',
    uvScale: 0.75,
    normalScale: 0.22,
    roughness: 0.55,
    metalness: 0.0,
    envMapIntensity: 0.4,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  lantern_glow: {
    family: 'washi_paper',
    uvScale: 0.95,
    normalScale: 0.2,
    roughness: 0.45,
    metalness: 0.0,
    envMapIntensity: 0.4,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  karesansui_gravel: {
    family: 'karesansui_gravel',
    uvScale: 0.38,
    normalScale: 0.85,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.65,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  sail_canvas: {
    family: 'woven_cloth',
    uvScale: 0.9,
    normalScale: 0.34,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.65,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  market_awning_red: {
    family: 'woven_cloth',
    uvScale: 0.9,
    normalScale: 0.34,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.7,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  market_awning_teal: {
    family: 'woven_cloth',
    uvScale: 0.9,
    normalScale: 0.34,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.7,
    useSlopeAlignedUV: true,
    nonIndexedUV: true,
  },
  VillageTerrainMat: {
    family: 'terrain_meadow',
    uvScale: 0.14,
    normalScale: 0.55,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.65,
    useSlopeAlignedUV: false,
    nonIndexedUV: false,
  },
  coastal_cliff_rock: {
    family: 'cliff_strata',
    uvScale: 0.22,
    normalScale: 0.92,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.7,
    useSlopeAlignedUV: true,
    nonIndexedUV: false,
  },
  jabami_tronc_mat: {
    family: 'sakura_bark',
    uvScale: 0.6,
    normalScale: 0.68,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.6,
    useSlopeAlignedUV: false,
    nonIndexedUV: false,
  },
};

// Fast deterministic periodic hash & 2D tileable value noise
function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileNoise(u: number, v: number, freq: number, seed: number): number {
  const fx = u * freq;
  const fy = v * freq;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const n00 = hash2(x0, y0, freq, seed);
  const n10 = hash2(x0 + 1, y0, freq, seed);
  const n01 = hash2(x0, y0 + 1, freq, seed);
  const n11 = hash2(x0 + 1, y0 + 1, freq, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbmTile(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function makeCanvasTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  anisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = colorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Synthesize a seamless tileable PBR texture trio (albedo modulation, Sobel normal map, roughness map)
 * for a given Japanese architectural/natural surface family.
 */
function buildPbrTextureSet(family: MaterialFamily, size: number, anisotropy: number): PbrTextureSet {
  const height = new Float32Array(size * size);
  const albedoCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  const normalCanvas = document.createElement('canvas');
  albedoCanvas.width = roughCanvas.width = normalCanvas.width = size;
  albedoCanvas.height = roughCanvas.height = normalCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const nCtx = normalCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const nImg = nCtx.createImageData(size, size);

  let normalStrength = 3.2;

  for (let py = 0; py < size; py++) {
    const v = py / size;
    for (let px = 0; px < size; px++) {
      const u = px / size;
      const idx = py * size + px;
      const p4 = idx * 4;

      let h = 0.5;
      let ar = 1.0;
      let ag = 1.0;
      let ab = 1.0;
      let rough = 0.8;

      switch (family) {
        case 'kawara_roof': {
          // Scalloped vertical Japanese kawara tile ribs + overlapping horizontal eaves courses
          normalStrength = 4.5;
          const cols = 10;
          const rows = 6;
          const cu = (u * cols) % 1;
          const rv = (v * rows) % 1;
          const colId = Math.floor(u * cols);
          const rowId = Math.floor(v * rows);
          // Raised half-cylinder rib at edges, concave pan channel in middle
          const rib = Math.pow(Math.abs(Math.cos(cu * Math.PI)), 1.6);
          const overlapStep = rv < 0.08 ? rv / 0.08 : 1.0 - (rv - 0.08) * 0.24;
          const tileJitter = (hash2(colId, rowId, 32, 11) - 0.5) * 0.14;
          const micro = fbmTile(u, v, 16, 3, 19);
          h = clamp01(0.28 + rib * 0.44 + overlapStep * 0.22 + (micro - 0.5) * 0.08);
          const seamDark = rv < 0.075 ? 0.72 : 1.0;
          const shade = clamp01((0.88 + rib * 0.14 + tileJitter + (micro - 0.5) * 0.08) * seamDark);
          ar = shade * 0.98;
          ag = shade * 0.99;
          ab = shade * 1.02;
          rough = clamp01(0.55 - rib * 0.18 + (rv < 0.08 ? 0.34 : 0) + (micro - 0.5) * 0.14);
          break;
        }

        case 'ishigaki_masonry': {
          // Coursed Japanese castle stone blocks with recessed dark mortar joints & chiseled faces
          normalStrength = 4.8;
          const rows = 5;
          const rowId = Math.floor(v * rows);
          const rv = (v * rows) % 1;
          const rowShift = (rowId % 2) * 0.47 + (hash2(rowId, 0, rows, 71) - 0.5) * 0.22;
          const cols = 4;
          const uShifted = (u + rowShift + 2) % 1;
          const colId = Math.floor(uShifted * cols);
          const cu = (uShifted * cols) % 1;

          // Slightly organic mortar line wobble
          const wobble = (fbmTile(u, v, 8, 2, 41) - 0.5) * 0.045;
          const edgeU = Math.min(cu, 1 - cu) + wobble;
          const edgeV = Math.min(rv, 1 - rv) + wobble * 0.8;
          const edge = Math.min(edgeU, edgeV);
          const bevel = clamp01((edge - 0.025) / 0.075);

          const blockVar = hash2(colId, rowId, 16, 83);
          const grain = fbmTile(u, v, 16, 4, 97);
          h = clamp01(bevel * (0.62 + (blockVar - 0.5) * 0.16 + (grain - 0.5) * 0.26));

          // Subtle moss tint inside deep crevices
          const mortarMask = 1.0 - bevel;
          const shade = 0.56 + bevel * (0.34 + blockVar * 0.16) + (grain - 0.5) * 0.1;
          ar = clamp01(shade - mortarMask * 0.05);
          ag = clamp01(shade + mortarMask * 0.04);
          ab = clamp01(shade - mortarMask * 0.04);
          rough = clamp01(0.76 + mortarMask * 0.2 + (grain - 0.5) * 0.14);
          break;
        }

        case 'flagstone_cobble': {
          // Dressed granite courtyard paving slabs with clean beveled seams & mineral speckle
          normalStrength = 3.8;
          const rows = 4;
          const cols = 4;
          const rowId = Math.floor(v * rows);
          const rv = (v * rows) % 1;
          const uOff = (u + (rowId % 2) * 0.5) % 1;
          const colId = Math.floor(uOff * cols);
          const cu = (uOff * cols) % 1;

          const edge = Math.min(Math.min(cu, 1 - cu), Math.min(rv, 1 - rv));
          const bevel = clamp01((edge - 0.018) / 0.055);
          const slabTint = (hash2(colId, rowId, 16, 23) - 0.5) * 0.12;
          const speckle = fbmTile(u, v, 24, 3, 29);

          h = clamp01(0.18 + bevel * 0.68 + (speckle - 0.5) * 0.14);
          const shade = clamp01((0.72 + bevel * 0.26) + slabTint + (speckle - 0.5) * 0.09);
          ar = shade;
          ag = shade;
          ab = shade * 1.01;
          rough = clamp01(0.68 + (1 - bevel) * 0.24 + (speckle - 0.5) * 0.16);
          break;
        }

        case 'shikkui_plaster': {
          // Hand-troweled Edo white stucco with gentle organic trowel swells & mineral micro-grain
          normalStrength = 2.0;
          const sweep = fbmTile(u, v, 6, 3, 53);
          const fine = fbmTile(u, v, 24, 3, 61);
          const arc = Math.sin((u * 3 + sweep * 1.4) * Math.PI * 2) * 0.5 + 0.5;
          h = clamp01(0.45 + (sweep - 0.5) * 0.34 + (fine - 0.5) * 0.16 + (arc - 0.5) * 0.08);
          const shade = clamp01(0.95 + (sweep - 0.5) * 0.07 + (fine - 0.5) * 0.04);
          ar = shade;
          ag = shade * 0.995;
          ab = shade * 0.985;
          rough = clamp01(0.78 + (fine - 0.5) * 0.16);
          break;
        }

        case 'japanese_wood': {
          // Cedar timber grain fibers + subtle vertical plank grooves
          normalStrength = 3.2;
          const planks = 4;
          const pu = (u * planks) % 1;
          const plankId = Math.floor(u * planks);
          const groove = clamp01((Math.min(pu, 1 - pu) - 0.012) / 0.032);
          const warp = fbmTile(u, v, 4, 3, 107) * 0.18;
          const fiber = Math.sin((u * 26 + warp * 14) * Math.PI * 2) * 0.5 + 0.5;
          const streak = fbmTile(u * 3, v * 0.5, 8, 3, 113);
          const plankVar = (hash2(plankId, 0, planks, 127) - 0.5) * 0.14;
          h = clamp01(0.24 + groove * (0.48 + fiber * 0.18 + (streak - 0.5) * 0.16));
          const shade = clamp01((0.76 + groove * 0.22) * (0.9 + fiber * 0.12 + plankVar));
          ar = shade * 1.02;
          ag = shade * 0.98;
          ab = shade * 0.94;
          rough = clamp01(0.66 + (1 - groove) * 0.24 + (1 - fiber) * 0.14);
          break;
        }

        case 'urushi_lacquer': {
          // Satin Japanese vermilion lacquer with subtle brushed wood undertone
          normalStrength = 1.6;
          const brush = fbmTile(u * 2, v * 0.5, 12, 3, 131);
          const sheen = fbmTile(u, v, 8, 2, 137);
          h = clamp01(0.48 + (brush - 0.5) * 0.2 + (sheen - 0.5) * 0.1);
          const shade = clamp01(0.94 + (brush - 0.5) * 0.08);
          ar = shade;
          ag = shade * 0.99;
          ab = shade * 0.99;
          rough = clamp01(0.32 + (brush - 0.5) * 0.14);
          break;
        }

        case 'hammered_gold': {
          // Hand-hammered temple gold leaf micro-dimples
          normalStrength = 2.6;
          const dimple = fbmTile(u, v, 14, 3, 149);
          const fine = fbmTile(u, v, 32, 2, 151);
          h = clamp01(0.5 + (dimple - 0.5) * 0.42 + (fine - 0.5) * 0.14);
          const shade = clamp01(0.94 + (dimple - 0.5) * 0.1);
          ar = shade;
          ag = shade * 0.99;
          ab = shade * 0.96;
          rough = clamp01(0.26 + (dimple - 0.5) * 0.18);
          break;
        }

        case 'washi_paper': {
          // Handmade mulberry fiber washi rice paper for glowing shoji windows & lanterns
          normalStrength = 1.5;
          const cloud = fbmTile(u, v, 8, 3, 163);
          const fiberA = fbmTile(u * 4, v, 8, 2, 167);
          const fiberB = fbmTile(u, v * 4, 8, 2, 173);
          const fibers = (fiberA + fiberB) * 0.5;
          h = clamp01(0.45 + (cloud - 0.5) * 0.24 + (fibers - 0.5) * 0.2);
          const shade = clamp01(0.94 + (cloud - 0.5) * 0.1 + (fibers - 0.5) * 0.06);
          ar = shade;
          ag = shade * 0.99;
          ab = shade * 0.96;
          rough = clamp01(0.68 + (cloud - 0.5) * 0.14);
          break;
        }

        case 'karesansui_gravel': {
          // Parallel raked Zen garden gravel ridges + fine quartz mineral grit
          normalStrength = 4.2;
          const grooves = 14;
          const wave = Math.sin(v * grooves * Math.PI * 2) * 0.5 + 0.5;
          const grit = fbmTile(u, v, 32, 3, 181);
          h = clamp01(0.2 + wave * 0.58 + (grit - 0.5) * 0.22);
          const shade = clamp01(0.86 + wave * 0.14 + (grit - 0.5) * 0.12);
          ar = shade;
          ag = shade;
          ab = shade * 0.99;
          rough = clamp01(0.84 + (grit - 0.5) * 0.14);
          break;
        }

        case 'woven_cloth': {
          // Fine linen/canvas cross-weave for sails & noren shop curtains
          normalStrength = 2.2;
          const warp = Math.sin(u * 48 * Math.PI * 2) * 0.5 + 0.5;
          const weft = Math.sin(v * 48 * Math.PI * 2) * 0.5 + 0.5;
          const fold = fbmTile(u, v, 4, 2, 191);
          h = clamp01(0.35 + (warp * 0.5 + weft * 0.5) * 0.35 + (fold - 0.5) * 0.2);
          const shade = clamp01(0.92 + (warp * 0.5 + weft * 0.5) * 0.08 + (fold - 0.5) * 0.08);
          ar = shade;
          ag = shade;
          ab = shade;
          rough = clamp01(0.84 + (fold - 0.5) * 0.1);
          break;
        }

        case 'terrain_meadow': {
          // Soft organic moss/grass/soil micro-detail preserving vertex colors
          normalStrength = 3.0;
          const patch = fbmTile(u, v, 8, 4, 211);
          const blades = fbmTile(u, v, 32, 3, 223);
          h = clamp01(0.25 + patch * 0.45 + blades * 0.3);
          const shade = clamp01(0.9 + (patch - 0.5) * 0.16 + (blades - 0.5) * 0.1);
          ar = shade * 0.99;
          ag = shade * 1.02;
          ab = shade * 0.97;
          rough = clamp01(0.86 + (patch - 0.5) * 0.14);
          break;
        }

        case 'cliff_strata': {
          // Layered horizontal coastal slate strata & angular fracture lines
          normalStrength = 5.0;
          const warp = fbmTile(u, v, 4, 3, 227) * 0.12;
          const strata = fbmTile(u * 0.5, (v + warp) * 3.0, 6, 4, 229);
          const crack = Math.abs(fbmTile(u, v, 12, 3, 233) - 0.5) * 2.0;
          h = clamp01(strata * 0.65 + crack * 0.35);
          const shade = clamp01(0.82 + strata * 0.22 - (1 - crack) * 0.12);
          ar = shade;
          ag = shade * 1.01;
          ab = shade * 1.03;
          rough = clamp01(0.84 + (1 - strata) * 0.14);
          break;
        }

        case 'sakura_bark': {
          // Authentic cherry-tree bark with horizontal lenticel bands & vertical fissures
          normalStrength = 3.8;
          const lenticel = fbmTile(u * 0.5, v * 4.0, 8, 3, 241);
          const fissure = fbmTile(u * 2.0, v * 0.5, 8, 3, 251);
          const band = Math.pow(lenticel, 2.0);
          h = clamp01(0.32 + fissure * 0.42 + band * 0.26);
          const shade = clamp01(0.84 + fissure * 0.18 + band * 0.14);
          ar = shade * 1.02;
          ag = shade * 0.99;
          ab = shade * 0.98;
          rough = clamp01(0.84 + (1 - band) * 0.12);
          break;
        }
      }

      height[idx] = h;
      aImg.data[p4] = Math.round(clamp01(ar) * 255);
      aImg.data[p4 + 1] = Math.round(clamp01(ag) * 255);
      aImg.data[p4 + 2] = Math.round(clamp01(ab) * 255);
      aImg.data[p4 + 3] = 255;

      const rvByte = Math.round(clamp01(rough) * 255);
      rImg.data[p4] = rvByte;
      rImg.data[p4 + 1] = rvByte;
      rImg.data[p4 + 2] = rvByte;
      rImg.data[p4 + 3] = 255;
    }
  }

  // Sobel 3x3 height-to-normal conversion (seamless wrap-around)
  for (let py = 0; py < size; py++) {
    const ym = (py - 1 + size) % size;
    const yp = (py + 1) % size;
    for (let px = 0; px < size; px++) {
      const xm = (px - 1 + size) % size;
      const xp = (px + 1) % size;

      const tl = height[ym * size + xm];
      const t = height[ym * size + px];
      const tr = height[ym * size + xp];
      const l = height[py * size + xm];
      const r = height[py * size + xp];
      const bl = height[yp * size + xm];
      const b = height[yp * size + px];
      const br = height[yp * size + xp];

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * normalStrength;
      let ny = -dy * normalStrength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const p4 = (py * size + px) * 4;
      nImg.data[p4] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[p4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[p4 + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  return {
    map: makeCanvasTexture(albedoCanvas, THREE.SRGBColorSpace, anisotropy),
    normalMap: makeCanvasTexture(normalCanvas, THREE.NoColorSpace, anisotropy),
    roughnessMap: makeCanvasTexture(roughCanvas, THREE.NoColorSpace, anisotropy),
  };
}

/**
 * Compute world-space slope- & wall-aligned UVs directly on a BufferGeometry so every architectural wall,
 * sloped hipped roof, gable, stair, and stone plinth has uniform meter-scaled texel density with ZERO stretching.
 */
function applyWorldSpaceUVs(mesh: THREE.Mesh, uvScale: number, slopeAligned: boolean, forceNonIndexed: boolean): void {
  mesh.updateWorldMatrix(true, false);
  const worldMat = mesh.matrixWorld;
  const normalMat = new THREE.Matrix3().getNormalMatrix(worldMat);

  let geo = mesh.geometry;
  if (forceNonIndexed && geo.index) {
    const oldGeo = geo;
    geo = geo.toNonIndexed();
    mesh.geometry = geo;
    oldGeo.dispose();
  }

  const posAttr = geo.getAttribute('position');
  if (!posAttr) return;
  const count = posAttr.count;
  const uvs = new Float32Array(count * 2);

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();
  const tAxis = new THREE.Vector3();
  const bAxis = new THREE.Vector3();

  if (slopeAligned && !geo.index) {
    for (let i = 0; i + 2 < count; i += 3) {
      p0.fromBufferAttribute(posAttr, i).applyMatrix4(worldMat);
      p1.fromBufferAttribute(posAttr, i + 1).applyMatrix4(worldMat);
      p2.fromBufferAttribute(posAttr, i + 2).applyMatrix4(worldMat);

      e1.subVectors(p1, p0);
      e2.subVectors(p2, p0);
      fn.crossVectors(e1, e2);
      const len = fn.length();
      if (len < 1e-8) {
        fn.set(0, 1, 0);
      } else {
        fn.multiplyScalar(1 / len);
      }

      if (Math.abs(fn.y) >= 0.96) {
        // Horizontal surface (plaza, deck, flat ridge cap): clean top-down (x, z)
        uvs[i * 2] = p0.x * uvScale;
        uvs[i * 2 + 1] = p0.z * uvScale;
        uvs[(i + 1) * 2] = p1.x * uvScale;
        uvs[(i + 1) * 2 + 1] = p1.z * uvScale;
        uvs[(i + 2) * 2] = p2.x * uvScale;
        uvs[(i + 2) * 2 + 1] = p2.z * uvScale;
      } else {
        // Vertical wall OR sloped roof/gable at ANY rotation angle:
        // tAxis runs strictly horizontal along the wall/eave; bAxis runs cleanly up the wall/roof slope!
        tAxis.set(fn.z, 0, -fn.x).normalize();
        bAxis.crossVectors(fn, tAxis).normalize();

        uvs[i * 2] = p0.dot(tAxis) * uvScale;
        uvs[i * 2 + 1] = p0.dot(bAxis) * uvScale;
        uvs[(i + 1) * 2] = p1.dot(tAxis) * uvScale;
        uvs[(i + 1) * 2 + 1] = p1.dot(bAxis) * uvScale;
        uvs[(i + 2) * 2] = p2.dot(tAxis) * uvScale;
        uvs[(i + 2) * 2 + 1] = p2.dot(bAxis) * uvScale;
      }
    }
  } else {
    // Indexed smooth terrain/bark: seamless world-space top-down or triplanar dominant-axis UVs
    const normAttr = geo.getAttribute('normal');
    for (let i = 0; i < count; i++) {
      p0.fromBufferAttribute(posAttr, i).applyMatrix4(worldMat);
      if (slopeAligned && normAttr) {
        fn.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
        const ax = Math.abs(fn.x);
        const ay = Math.abs(fn.y);
        const az = Math.abs(fn.z);
        if (ay >= ax && ay >= az) {
          uvs[i * 2] = p0.x * uvScale;
          uvs[i * 2 + 1] = p0.z * uvScale;
        } else if (ax >= az) {
          uvs[i * 2] = p0.z * uvScale;
          uvs[i * 2 + 1] = p0.y * uvScale;
        } else {
          uvs[i * 2] = p0.x * uvScale;
          uvs[i * 2 + 1] = p0.y * uvScale;
        }
      } else {
        uvs[i * 2] = p0.x * uvScale;
        uvs[i * 2 + 1] = p0.z * uvScale;
      }
    }
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

export class PbrMaterialSystem {
  private readonly textureCache = new Map<MaterialFamily, PbrTextureSet>();
  private readonly anisotropy: number;
  private readonly highRes: boolean;

  constructor(renderer: THREE.WebGLRenderer, highRes = true) {
    this.highRes = highRes;
    this.anisotropy = Math.min(highRes ? 4 : 2, renderer.capabilities.getMaxAnisotropy());
  }

  /**
   * Build a lightweight procedural sky/ocean/warm-horizon PMREM environment map so PBR metallic
   * gold finials, glazed kawara roof tiles, crimson lacquer, and the Samurai's armor glint realistically.
   */
  public createProceduralIBL(renderer: THREE.WebGLRenderer): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const skyGeo = new THREE.SphereGeometry(20, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 zenith = vec3(0.28, 0.46, 0.78);
          vec3 horizon = vec3(0.86, 0.89, 0.96);
          vec3 ground = vec3(0.16, 0.22, 0.28);
          vec3 col = y >= 0.0
            ? mix(horizon, zenith, pow(clamp(y, 0.0, 1.0), 0.58))
            : mix(horizon * 0.55, ground, pow(clamp(-y, 0.0, 1.0), 0.55));

          // Soft warm sun/lantern specular lobe + cool coastal rim bounce
          float sunLobe = pow(max(dot(vDir, normalize(vec3(-0.48, 0.62, -0.62))), 0.0), 18.0);
          float rimLobe = pow(max(dot(vDir, normalize(vec3(0.60, 0.35, 0.72))), 0.0), 10.0);
          col += vec3(1.45, 1.28, 1.02) * sunLobe;
          col += vec3(0.45, 0.68, 0.95) * rimLobe;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(skyGeo, skyMat));

    const rt = pmrem.fromScene(envScene, 0.035);
    skyGeo.dispose();
    skyMat.dispose();
    pmrem.dispose();
    return rt.texture;
  }

  private getTextures(family: MaterialFamily): PbrTextureSet {
    let set = this.textureCache.get(family);
    if (!set) {
      // High-detail geometric patterns get 512px on dedicated GPUs; 256px on iGPUs/smooth surfaces
      // cuts startup synthesis time & GPU memory bandwidth by 4x with virtually identical visual crispness!
      const sharpPattern =
        family === 'kawara_roof' ||
        family === 'ishigaki_masonry' ||
        family === 'flagstone_cobble' ||
        family === 'japanese_wood' ||
        family === 'karesansui_gravel';
      const texSize = this.highRes && sharpPattern ? 512 : 256;
      set = buildPbrTextureSet(family, texSize, this.anisotropy);
      this.textureCache.set(family, set);
    }
    return set;
  }

  /**
   * Upgrade all architectural, terrain, and natural materials inside the loaded island world GLB
   * with procedural PBR Albedo + Normal + Roughness maps and crisp meter-scaled world-space UVs.
   */
  public applyToWorld(worldRoot: THREE.Object3D): { upgradedMaterials: number; uvProjectedMeshes: number } {
    const upgradedMats = new Set<THREE.Material>();
    const projectedGeos = new Set<THREE.BufferGeometry>();
    let uvProjectedMeshes = 0;

    worldRoot.updateMatrixWorld(true);

    worldRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

      for (const m of mats) {
        if (!m || !(m instanceof THREE.MeshStandardMaterial)) continue;
        const recipe = MATERIAL_RECIPES[m.name];
        if (!recipe) continue;

        // Upgrade material maps once per shared material instance
        if (!upgradedMats.has(m)) {
          const tex = this.getTextures(recipe.family);
          // Only attach albedo map if the material doesn't already have an authored texture map
          if (!m.map) {
            m.map = tex.map;
          }
          if (recipe.family === 'washi_paper' && !m.emissiveMap) {
            m.emissiveMap = tex.map;
          }
          m.normalMap = tex.normalMap;
          m.normalScale.set(recipe.normalScale, recipe.normalScale);
          m.roughnessMap = tex.roughnessMap;
          // roughnessMap already encodes exact calibrated physical roughness per texel; use 1.0 multiplier
          m.roughness = 1.0;
          if (recipe.metalness !== undefined) {
            m.metalness = recipe.metalness;
          }
          if (recipe.envMapIntensity !== undefined) {
            m.envMapIntensity = recipe.envMapIntensity;
          }
          m.needsUpdate = true;
          upgradedMats.add(m);
        }

        // Generate clean world-space UVs for merged static geometry (skip instanced shared tree trunks
        // if already UV'd or handle per-geometry once so repeated nature props keep local UVs!)
        if (!projectedGeos.has(mesh.geometry)) {
          if (recipe.family === 'sakura_bark') {
            // Cylindrical local-space UVs for Space Colonization Sakura trunks (shared across instances!)
            applyCylindricalLocalUVs(mesh.geometry, recipe.uvScale);
            projectedGeos.add(mesh.geometry);
            uvProjectedMeshes++;
          } else {
            applyWorldSpaceUVs(mesh, recipe.uvScale, recipe.useSlopeAlignedUV, Boolean(recipe.nonIndexedUV));
            projectedGeos.add(mesh.geometry);
            uvProjectedMeshes++;
          }
        }
      }
    });

    return { upgradedMaterials: upgradedMats.size, uvProjectedMeshes };
  }
}

/** Local cylindrical/triplanar UVs for reusable instanced tree trunks so all instances share one BufferGeometry cleanly. */
function applyCylindricalLocalUVs(geo: THREE.BufferGeometry, uvScale: number): void {
  const posAttr = geo.getAttribute('position');
  if (!posAttr) return;
  const count = posAttr.count;
  const uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const ang = Math.atan2(z, x) / (Math.PI * 2) + 0.5;
    uvs[i * 2] = ang * 2.0;
    uvs[i * 2 + 1] = y * uvScale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}
