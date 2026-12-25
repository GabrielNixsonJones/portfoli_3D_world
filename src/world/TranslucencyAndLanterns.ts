import * as THREE from 'three';
import { AtmosphereState } from './dayNightCycle';

export interface LanternNode {
  position: THREE.Vector3;
  radius: number;
  phase: number;
  flickerSpeed: number;
  color: THREE.Color;
  baseIntensity: number;
  distance: number;
  isDistrictAccent?: boolean;
}

export interface DistrictLightDef {
  color: string;
  intensity: number;
  distance: number;
  position: [number, number, number];
}

export interface TranslucencyStats {
  sssMaterials: number;
  extractedLanterns: number;
  dynamicLightPoolSize: number;
}

interface SssProfile {
  tint: THREE.Color;
  lanternTint: THREE.Color;
  strength: number;
  distortion: number;
  power: number;
  wrap: number;
  rim: number;
}

/**
 * Safely chain a new `onBeforeCompile` shader patch onto any MeshStandardMaterial
 * without overwriting earlier injections (such as GPU wind sway in InstancingSystem).
 */
function chainBeforeCompile(
  mat: THREE.MeshStandardMaterial,
  keySuffix: string,
  patch: (shader: THREE.WebGLProgramParametersWithUniforms) => void
): void {
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;

  mat.customProgramCacheKey = () => {
    const base = prevKey ? prevKey.call(mat) : '';
    return base ? `${base}_${keySuffix}` : keySuffix;
  };

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile.call(mat, shader, renderer);
    }
    patch(shader);
  };
  mat.needsUpdate = true;
}

/**
 * Create a silky radial volumetric halo texture for additive lantern glow sprites.
 */
function createLanternHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 248, 224, 1.0)');
  grad.addColorStop(0.16, 'rgba(255, 214, 132, 0.82)');
  grad.addColorStop(0.40, 'rgba(255, 162, 72, 0.34)');
  grad.addColorStop(0.70, 'rgba(255, 118, 42, 0.09)');
  grad.addColorStop(1.0, 'rgba(255, 96, 30, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Automatically extract the 3D world center & radius of every stone lantern, hanging house lantern,
 * torii lantern, bridge lantern, and market stall lantern from the merged `lantern_glow` geometry.
 */
function extractLanternNodes(worldRoot: THREE.Object3D): LanternNode[] {
  worldRoot.updateMatrixWorld(true);

  interface Cluster {
    sumX: number;
    sumY: number;
    sumZ: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
    count: number;
  }

  const clusters: Cluster[] = [];
  const mergeDistSq = 1.35 * 1.35;
  const p = new THREE.Vector3();

  worldRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const hasLanternMat = mats.some((m) => m && m.name === 'lantern_glow');
    if (!hasLanternMat) return;

    const posAttr = mesh.geometry.getAttribute('position');
    if (!posAttr) return;
    const wm = mesh.matrixWorld;

    for (let i = 0; i < posAttr.count; i++) {
      p.fromBufferAttribute(posAttr, i).applyMatrix4(wm);
      let matched: Cluster | null = null;
      for (let c = 0; c < clusters.length; c++) {
        const cl = clusters[c];
        const cx = cl.sumX / cl.count;
        const cy = cl.sumY / cl.count;
        const cz = cl.sumZ / cl.count;
        const dx = p.x - cx;
        const dy = p.y - cy;
        const dz = p.z - cz;
        if (dx * dx + dy * dy + dz * dz <= mergeDistSq) {
          matched = cl;
          break;
        }
      }
      if (matched) {
        matched.sumX += p.x;
        matched.sumY += p.y;
        matched.sumZ += p.z;
        matched.minX = Math.min(matched.minX, p.x);
        matched.maxX = Math.max(matched.maxX, p.x);
        matched.minY = Math.min(matched.minY, p.y);
        matched.maxY = Math.max(matched.maxY, p.y);
        matched.minZ = Math.min(matched.minZ, p.z);
        matched.maxZ = Math.max(matched.maxZ, p.z);
        matched.count++;
      } else {
        clusters.push({
          sumX: p.x,
          sumY: p.y,
          sumZ: p.z,
          minX: p.x,
          maxX: p.x,
          minY: p.y,
          maxY: p.y,
          minZ: p.z,
          maxZ: p.z,
          count: 1,
        });
      }
    }
  });

  return clusters.map((cl, idx) => {
    const cx = cl.sumX / cl.count;
    const cy = cl.sumY / cl.count;
    const cz = cl.sumZ / cl.count;
    const span = Math.max(cl.maxX - cl.minX, cl.maxY - cl.minY, cl.maxZ - cl.minZ);
    // Deterministic organic candle phase per lantern position
    const hash = Math.abs(Math.sin(cx * 12.9898 + cy * 78.233 + cz * 37.719 + idx * 1.37) * 43758.5453);
    const frac = hash - Math.floor(hash);
    const warmCandle = new THREE.Color('#ffb054');
    return {
      position: new THREE.Vector3(cx, cy, cz),
      radius: THREE.MathUtils.clamp(span * 0.5, 0.16, 0.55),
      phase: frac * Math.PI * 2,
      flickerSpeed: 2.4 + (frac * 1.7),
      color: warmCandle,
      baseIntensity: 6.4,
      distance: 16.5,
    };
  });
}

interface PooledLightSlot {
  light: THREE.PointLight;
  assignedIdx: number;
  currentIntensity: number;
}

/**
 * Real-time Subsurface Scattering (SSS) Translucency + Dynamic Island Lantern Lighting System:
 * - Backlit thin-surface SSS on 3D Sakura blossoms, instanced meadow grass/wildflowers, sails & noren awnings
 * - Living candlelight flicker & warm washi translucency on all shoji windows & paper lanterns
 * - Volumetric additive glow halos around every lantern on the island (1 draw call)
 * - 6 permanent pooled PointLights smoothly tracking the nearest lanterns around the player/camera
 *   (zero runtime shader recompilation!) and feeding local lantern SSS into overhanging sakura canopies.
 */
export class TranslucencyAndLanternSystem {
  public readonly haloGroup = new THREE.Group();

  private readonly sharedUniforms = {
    uSssLightDir: { value: new THREE.Vector3(-0.4, 0.65, -0.64).normalize() },
    uSssLightColor: { value: new THREE.Color('#fff2d6') },
    uSssNightFactor: { value: 1.0 },
    uSssTime: { value: 0.0 },
    uSssNearestLanterns: {
      value: [
        new THREE.Vector4(0, -100, 0, 0),
        new THREE.Vector4(0, -100, 0, 0),
        new THREE.Vector4(0, -100, 0, 0),
        new THREE.Vector4(0, -100, 0, 0),
      ],
    },
  };

  private readonly haloUniforms = {
    uTime: { value: 0.0 },
    uNightGlow: { value: 1.0 },
    uMap: { value: createLanternHaloTexture() },
  };

  private readonly lightPool: PooledLightSlot[] = [];
  private lanterns: LanternNode[] = [];
  private lightNodes: LanternNode[] = [];
  private readonly patchedMaterials = new WeakSet<THREE.Material>();
  private readonly rankBuffer: { idx: number; distSq: number }[] = [];

  constructor(scene: THREE.Scene, poolSize = 6) {
    this.haloGroup.name = 'VolumetricLanternHalos';
    scene.add(this.haloGroup);

    // Pre-allocate pooled PointLights permanently on `scene` so WebGL programs compile ONCE at load
    for (let i = 0; i < poolSize; i++) {
      const pt = new THREE.PointLight('#ffb054', 0, 15.5, 1.65);
      pt.position.set(0, -50, 0);
      scene.add(pt);
      this.lightPool.push({
        light: pt,
        assignedIdx: -1,
        currentIntensity: 0,
      });
    }
  }

  /**
   * Inject subsurface scattering translucency onto thin foliage/cloth materials, living candlelight
   * flicker onto shoji/lantern paper, and build the 1-draw-call volumetric lantern halo system.
   */
  public setupWorld(
    worldRoot: THREE.Object3D,
    extraRoots: THREE.Object3D[] = [],
    districtLights: DistrictLightDef[] = []
  ): TranslucencyStats {
    const sssProfiles: Record<string, SssProfile> = {
      AnimeSakuraBlossomMat: {
        tint: new THREE.Color('#ff84ba'),
        lanternTint: new THREE.Color('#ffb870'),
        strength: 0.62,
        distortion: 0.42,
        power: 2.6,
        wrap: 0.20,
        rim: 0.16,
      },
      sail_canvas: {
        tint: new THREE.Color('#ffe8c4'),
        lanternTint: new THREE.Color('#ffbe70'),
        strength: 0.34,
        distortion: 0.35,
        power: 3.0,
        wrap: 0.10,
        rim: 0.08,
      },
      market_awning_red: {
        tint: new THREE.Color('#ff6e54'),
        lanternTint: new THREE.Color('#ffaa58'),
        strength: 0.36,
        distortion: 0.35,
        power: 2.8,
        wrap: 0.10,
        rim: 0.08,
      },
      market_awning_teal: {
        tint: new THREE.Color('#58d4d8'),
        lanternTint: new THREE.Color('#ffd08a'),
        strength: 0.32,
        distortion: 0.35,
        power: 2.8,
        wrap: 0.10,
        rim: 0.08,
      },
    };

    const meadowGrassProfile: SssProfile = {
      tint: new THREE.Color('#9be04e'),
      lanternTint: new THREE.Color('#ffcb72'),
      strength: 0.48,
      distortion: 0.45,
      power: 2.8,
      wrap: 0.16,
      rim: 0.12,
    };

    const meadowFlowerProfile: SssProfile = {
      tint: new THREE.Color('#ff9cc8'),
      lanternTint: new THREE.Color('#ffc478'),
      strength: 0.56,
      distortion: 0.42,
      power: 2.5,
      wrap: 0.18,
      rim: 0.14,
    };

    let sssMaterials = 0;

    const visitRoot = (root: THREE.Object3D): void => {
      root.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

        for (const m of mats) {
          if (!m || !(m instanceof THREE.MeshStandardMaterial) || this.patchedMaterials.has(m)) continue;

          if (m.name && sssProfiles[m.name]) {
            this.patchSssMaterial(m, sssProfiles[m.name], `sss_${m.name}`);
            this.patchedMaterials.add(m);
            sssMaterials++;
          } else if (mesh.name.startsWith('InstancedMeadowGrass')) {
            this.patchSssMaterial(m, meadowGrassProfile, 'sss_meadow_grass');
            this.patchedMaterials.add(m);
            sssMaterials++;
          } else if (mesh.name.startsWith('InstancedMeadowFlowers')) {
            this.patchSssMaterial(m, meadowFlowerProfile, 'sss_meadow_flowers');
            this.patchedMaterials.add(m);
            sssMaterials++;
          } else if (m.name === 'lantern_glow' || m.name === 'shoji_warm_glow') {
            this.patchWashiPaperGlow(m, m.name === 'lantern_glow');
            this.patchedMaterials.add(m);
            sssMaterials++;
          }
        }
      });
    };

    visitRoot(worldRoot);
    for (const r of extraRoots) {
      visitRoot(r);
    }

    // Extract every lantern's exact 3D position and spawn 1-draw-call volumetric billboard halos
    this.lanterns = extractLanternNodes(worldRoot);
    this.buildVolumetricHalos(this.lanterns);

    // Combine physical lanterns + landmark/waterfall district accent lights into ONE unified
    // dynamic PointLight pool (eliminates 11 always-on distant PointLights from every fragment shader!)
    const districtNodes: LanternNode[] = districtLights.map((d, idx) => ({
      position: new THREE.Vector3(...d.position),
      radius: 0.4,
      phase: idx * 1.37,
      flickerSpeed: 1.3,
      color: new THREE.Color(d.color),
      baseIntensity: d.intensity,
      distance: d.distance,
      isDistrictAccent: true,
    }));
    this.lightNodes = [...this.lanterns, ...districtNodes];

    return {
      sssMaterials,
      extractedLanterns: this.lanterns.length,
      dynamicLightPoolSize: this.lightPool.length,
    };
  }

  private patchSssMaterial(mat: THREE.MeshStandardMaterial, profile: SssProfile, keySuffix: string): void {
    const uTint = { value: profile.tint.clone() };
    const uLanternTint = { value: profile.lanternTint.clone() };
    const shared = this.sharedUniforms;

    chainBeforeCompile(mat, keySuffix, (shader) => {
      shader.uniforms.uSssLightDir = shared.uSssLightDir;
      shader.uniforms.uSssLightColor = shared.uSssLightColor;
      shader.uniforms.uSssNightFactor = shared.uSssNightFactor;
      shader.uniforms.uSssNearestLanterns = shared.uSssNearestLanterns;
      shader.uniforms.uSssTint = uTint;
      shader.uniforms.uSssLanternTint = uLanternTint;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vSssWorldPos;
          varying vec3 vSssWorldNormal;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          {
            vec4 sssWp = vec4(transformed, 1.0);
            vec3 sssWn = objectNormal;
            #ifdef USE_INSTANCING
              sssWp = instanceMatrix * sssWp;
              sssWn = mat3(instanceMatrix) * sssWn;
            #endif
            sssWp = modelMatrix * sssWp;
            vSssWorldPos = sssWp.xyz;
            vSssWorldNormal = normalize(mat3(modelMatrix) * sssWn);
          }`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec3 uSssLightDir;
          uniform vec3 uSssLightColor;
          uniform float uSssNightFactor;
          uniform vec4 uSssNearestLanterns[4];
          uniform vec3 uSssTint;
          uniform vec3 uSssLanternTint;
          varying vec3 vSssWorldPos;
          varying vec3 vSssWorldNormal;`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            vec3 sssV = normalize(cameraPosition - vSssWorldPos);
            vec3 sssN = normalize(vSssWorldNormal);
            if (!gl_FrontFacing) sssN = -sssN;

            // Directional Sun / Moon thin-petal backlit subsurface translucency
            vec3 sssH = normalize(uSssLightDir + sssN * ${profile.distortion.toFixed(3)});
            float backScatter = pow(clamp(dot(sssV, -sssH), 0.0, 1.0), ${profile.power.toFixed(3)});
            float wrapDiff = clamp((dot(sssN, uSssLightDir) + 0.58) / 1.58, 0.0, 1.0);
            float rimTrans = pow(1.0 - clamp(dot(sssN, sssV), 0.0, 1.0), 2.5);

            // Stronger warm backlit glow in daylight/sunset; delicate lunar translucency at night
            float dirWeight = mix(1.0, 0.42, uSssNightFactor);
            vec3 sssRadiance = uSssTint * uSssLightColor * dirWeight * (
              backScatter * ${profile.strength.toFixed(3)} +
              wrapDiff * ${profile.wrap.toFixed(3)} +
              rimTrans * ${profile.rim.toFixed(3)}
            );

            // Local warm lantern subsurface transmission through overhanging blossoms & foliage
            for (int li = 0; li < 4; li++) {
              vec4 lan = uSssNearestLanterns[li];
              if (lan.w > 0.002) {
                vec3 toLan = lan.xyz - vSssWorldPos;
                float d2 = dot(toLan, toLan);
                float atten = lan.w / (1.0 + d2 * 0.068);
                vec3 lDir = toLan * inversesqrt(max(d2, 0.001));
                float lanBack = pow(clamp(dot(sssV, -normalize(lDir + sssN * 0.44)), 0.0, 1.0), 2.1);
                float lanWrap = clamp((dot(sssN, lDir) + 0.65) / 1.65, 0.0, 1.0);
                sssRadiance += uSssLanternTint * atten * (lanBack * 0.52 + lanWrap * 0.28);
              }
            }

            totalEmissiveRadiance += sssRadiance;
          }`
        );
    });
  }

  /**
   * Give shoji windows & paper lanterns living organic candlelight pulse + warm inner-core
   * paper translucency so every lantern breathes naturally at twilight & night.
   */
  private patchWashiPaperGlow(mat: THREE.MeshStandardMaterial, isLantern: boolean): void {
    const shared = this.sharedUniforms;
    const flickerAmp = isLantern ? 0.12 : 0.055;
    const coreBoost = isLantern ? 0.34 : 0.20;

    chainBeforeCompile(mat, isLantern ? 'washi_lantern' : 'washi_shoji', (shader) => {
      shader.uniforms.uSssTime = shared.uSssTime;
      shader.uniforms.uSssNightFactor = shared.uSssNightFactor;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWashiWorldPos;
          varying vec3 vWashiWorldNormal;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          {
            vec4 wp = modelMatrix * vec4(transformed, 1.0);
            vWashiWorldPos = wp.xyz;
            vWashiWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
          }`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uSssTime;
          uniform float uSssNightFactor;
          varying vec3 vWashiWorldPos;
          varying vec3 vWashiWorldNormal;`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            vec3 cell = floor(vWashiWorldPos * 0.65);
            float seed = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            float t = uSssTime * (2.6 + seed * 1.9) + seed * 6.2831;
            float flicker = 1.0 + (sin(t) * 0.62 + sin(t * 2.31 + 1.4) * 0.38) * ${flickerAmp.toFixed(4)} * uSssNightFactor;

            // Warm candle-core facing brightness & rich amber edge translucency
            vec3 wV = normalize(cameraPosition - vWashiWorldPos);
            vec3 wN = normalize(vWashiWorldNormal);
            float facing = clamp(abs(dot(wN, wV)), 0.0, 1.0);
            vec3 coreTint = mix(vec3(1.0, 0.78, 0.48), vec3(1.08, 0.98, 0.82), pow(facing, 1.6));
            totalEmissiveRadiance = totalEmissiveRadiance * coreTint * flicker * (1.0 + facing * ${coreBoost.toFixed(3)} * uSssNightFactor);
          }`
        );
    });
  }

  /**
   * Build 1 single GPU draw call of camera-facing additive volumetric glow halos positioned at
   * every extracted lantern across the island.
   */
  private buildVolumetricHalos(lanterns: LanternNode[]): void {
    this.haloGroup.clear();
    if (lanterns.length === 0) return;

    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = baseQuad.index;
    instGeo.attributes.position = baseQuad.attributes.position;
    instGeo.attributes.uv = baseQuad.attributes.uv;
    baseQuad.dispose();

    const count = lanterns.length;
    const centers = new Float32Array(count * 3);
    const params = new Float32Array(count * 3); // x = haloSize, y = phase, z = flickerSpeed

    for (let i = 0; i < count; i++) {
      const l = lanterns[i];
      centers[i * 3] = l.position.x;
      centers[i * 3 + 1] = l.position.y;
      centers[i * 3 + 2] = l.position.z;
      // Scale halo gently proportional to physical lantern chamber size (1.8m .. 3.4m soft glow bloom)
      params[i * 3] = THREE.MathUtils.clamp(l.radius * 6.4, 1.75, 3.35);
      params[i * 3 + 1] = l.phase;
      params[i * 3 + 2] = l.flickerSpeed;
    }

    instGeo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
    instGeo.setAttribute('aParam', new THREE.InstancedBufferAttribute(params, 3));
    instGeo.instanceCount = count;

    const haloMat = new THREE.ShaderMaterial({
      uniforms: this.haloUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aCenter;
        attribute vec3 aParam;
        uniform float uTime;
        uniform float uNightGlow;
        varying vec2 vUv;
        varying float vAlpha;

        void main() {
          vUv = uv;
          float baseSize = aParam.x;
          float phase = aParam.y;
          float spd = aParam.z;

          float pulse = 1.0 + (sin(uTime * spd + phase) * 0.65 + sin(uTime * spd * 2.17 + phase * 1.9) * 0.35) * 0.095;
          float scale = baseSize * pulse * mix(0.55, 1.0, uNightGlow);

          // Camera-facing view-space billboard offset slightly toward camera so halo doesn't clip lantern housing
          vec4 mvCenter = modelViewMatrix * vec4(aCenter, 1.0);
          mvCenter.z += 0.28;
          mvCenter.xy += position.xy * scale;
          gl_Position = projectionMatrix * mvCenter;

          // Fade softly at very far distance so distant skyline stays clean and crisp
          float dist = -mvCenter.z;
          float farFade = 1.0 - smoothstep(85.0, 185.0, dist);
          float nearFade = smoothstep(1.2, 3.0, dist);
          vAlpha = uNightGlow * pulse * farFade * nearFade * 0.62;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec2 vUv;
        varying float vAlpha;

        void main() {
          if (vAlpha <= 0.002) discard;
          vec4 tex = texture2D(uMap, vUv);
          gl_FragColor = vec4(tex.rgb, tex.a * vAlpha);
        }
      `,
    });

    const haloMesh = new THREE.Mesh(instGeo, haloMat);
    haloMesh.name = `VolumetricLanternHalos_${count}x`;
    haloMesh.frustumCulled = false;
    haloMesh.renderOrder = 12;
    this.haloGroup.add(haloMesh);
  }

  public applyAtmosphere(atmo: AtmosphereState): void {
    this.sharedUniforms.uSssLightDir.value.copy(atmo.keyLightPos).normalize();
    this.sharedUniforms.uSssLightColor.value.copy(atmo.keyLightColor);
    this.sharedUniforms.uSssNightFactor.value = atmo.nightFactor;

    // Halos glow softly at dusk/dawn and reach full golden bloom at twilight & night
    this.haloUniforms.uNightGlow.value = THREE.MathUtils.clamp(0.06 + atmo.nightFactor * 0.94, 0, 1);
  }

  public update(elapsed: number, dt: number, focusPos: THREE.Vector3): void {
    this.sharedUniforms.uSssTime.value = elapsed;
    this.haloUniforms.uTime.value = elapsed;

    if (this.lightNodes.length === 0) return;

    const nightFactor = this.sharedUniforms.uSssNightFactor.value;
    const nightWeight = THREE.MathUtils.clamp(0.04 + nightFactor * 0.96, 0, 1);

    // Rank all lanterns + district accent nodes by weighted proximity to current focus position
    this.rankBuffer.length = this.lightNodes.length;
    for (let i = 0; i < this.lightNodes.length; i++) {
      const node = this.lightNodes[i];
      const dSq = node.position.distanceToSquared(focusPos);
      // Slight priority boost for district accents (Moonstone Pier jade, Waterfall cyan mist) when nearby
      this.rankBuffer[i] = {
        idx: i,
        distSq: node.isDistrictAccent ? dSq * 0.72 : dSq,
      };
    }
    this.rankBuffer.sort((a, b) => a.distSq - b.distSq);

    const poolCount = this.lightPool.length;
    const chosen = new Set<number>();
    for (let k = 0; k < Math.min(poolCount, this.rankBuffer.length); k++) {
      const node = this.lightNodes[this.rankBuffer[k].idx];
      const maxRange = node.isDistrictAccent ? 44 : 34;
      if (node.position.distanceToSquared(focusPos) <= maxRange * maxRange) {
        chosen.add(this.rankBuffer[k].idx);
      }
    }

    const usedChosen = new Set<number>();
    for (const slot of this.lightPool) {
      if (slot.assignedIdx >= 0 && chosen.has(slot.assignedIdx)) {
        usedChosen.add(slot.assignedIdx);
      } else {
        slot.assignedIdx = -1;
      }
    }

    for (const idx of chosen) {
      if (usedChosen.has(idx)) continue;
      const freeSlot = this.lightPool.find((s) => s.assignedIdx === -1);
      if (!freeSlot) break;
      const node = this.lightNodes[idx];
      freeSlot.assignedIdx = idx;
      freeSlot.light.position.copy(node.position);
      freeSlot.light.color.copy(node.color);
      freeSlot.light.distance = node.distance;
      freeSlot.currentIntensity = 0;
      usedChosen.add(idx);
    }

    const blend = 1.0 - Math.exp(-6.5 * Math.min(dt, 0.05));
    const sssLanterns = this.sharedUniforms.uSssNearestLanterns.value;
    let sssSlot = 0;

    for (let s = 0; s < poolCount; s++) {
      const slot = this.lightPool[s];
      let targetIntensity = 0;

      if (slot.assignedIdx >= 0) {
        const l = this.lightNodes[slot.assignedIdx];
        slot.light.position.copy(l.position);
        slot.light.color.copy(l.color);
        slot.light.distance = l.distance;
        const dist = l.position.distanceTo(focusPos);
        const maxRange = l.isDistrictAccent ? 44.0 : 34.0;
        const distFade = 1.0 - THREE.MathUtils.smoothstep(dist, 14.0, maxRange);
        const t = elapsed * l.flickerSpeed + l.phase;
        const flickerAmp = l.isDistrictAccent ? 0.035 : 0.11;
        const flicker = 1.0 + (Math.sin(t) * 0.62 + Math.sin(t * 2.27 + 1.3) * 0.38) * flickerAmp;
        targetIntensity = l.baseIntensity * nightWeight * distFade * flicker;
      }

      slot.currentIntensity += (targetIntensity - slot.currentIntensity) * blend;
      slot.light.intensity = slot.currentIntensity;

      // Feed the 4 nearest warm lantern lights into the subsurface scattering uniform array
      if (sssSlot < 4 && slot.assignedIdx >= 0 && slot.currentIntensity > 0.02 && !this.lightNodes[slot.assignedIdx].isDistrictAccent) {
        const lp = slot.light.position;
        sssLanterns[sssSlot].set(lp.x, lp.y, lp.z, slot.currentIntensity * 0.24);
        sssSlot++;
      }
    }
    while (sssSlot < 4) {
      sssLanterns[sssSlot].set(0, -100, 0, 0);
      sssSlot++;
    }
  }
}
