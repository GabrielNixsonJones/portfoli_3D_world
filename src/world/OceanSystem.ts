import * as THREE from 'three';
import { AtmosphereState } from './dayNightCycle';

/**
 * Real-time Screen-Space Refractive & Depth-Aware Optical Ocean System:
 * - Offscreen scene + hardware DepthTexture refraction pre-pass (zero double-shadow-map overhead)
 * - Depth-validated screen-space refraction (eliminates foreground halo bleeding around pier/boats)
 * - Physical Beer-Lambert spectral absorption (crystal emerald shallows -> deep coastal indigo)
 * - Animated seabed refracted caustics on shallow coastal shelves & pier pilings
 * - Real 3D shoreline contact foam derived directly from water depth + 3 waterfall plunge pools
 * - Physical Schlick Fresnel (F0 = 0.02) sky-gradient reflection + multi-scale wave specular glints
 * - Animated flowing normal ripples for inland waterfalls & reflecting garden canals
 */
export class OceanSystem {
  public readonly mesh: THREE.Mesh;

  private renderTarget: THREE.WebGLRenderTarget | null = null;
  private readonly fallbackTex: THREE.DataTexture;
  private rtWidth = 1;
  private rtHeight = 1;
  private refractionScale = 0.45;
  private refractionEnabled = true;

  private readonly uniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uShallowColor: { value: THREE.Color };
    uDeepColor: { value: THREE.Color };
    uFoamColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSkyTopColor: { value: THREE.Color };
    uSpecColor: { value: THREE.Color };
    uSpecStrength: { value: number };
    uNightFactor: { value: number };
    tSceneColor: { value: THREE.Texture };
    tSceneDepth: { value: THREE.Texture };
    uResolution: { value: THREE.Vector2 };
    uCameraNear: { value: number };
    uCameraFar: { value: number };
    uHasRefraction: { value: number };
  };

  private readonly inlandTimeUniform = { value: 0 };

  constructor(waterLevel: number, sunDirection: THREE.Vector3) {
    // 96x96 smooth swell grid (3.5x fewer ocean vertices than 180x180 with identical wave silhouette)
    const geo = new THREE.PlaneGeometry(880, 880, 96, 96);
    geo.rotateX(-Math.PI / 2);

    this.fallbackTex = new THREE.DataTexture(new Uint8Array([16, 48, 84, 255]), 1, 1);
    this.fallbackTex.needsUpdate = true;

    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: sunDirection.clone().normalize() },
      uShallowColor: { value: new THREE.Color('#1f90aa') },
      uDeepColor: { value: new THREE.Color('#0c2f57') },
      uFoamColor: { value: new THREE.Color('#dff7ff') },
      uHorizonColor: { value: new THREE.Color('#193660') },
      uSkyTopColor: { value: new THREE.Color('#0b1736') },
      uSpecColor: { value: new THREE.Color('#f5f1d4') },
      uSpecStrength: { value: 0.58 },
      uNightFactor: { value: 1.0 },
      tSceneColor: { value: this.fallbackTex },
      tSceneDepth: { value: this.fallbackTex },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uCameraNear: { value: 0.25 },
      uCameraFar: { value: 650.0 },
      uHasRefraction: { value: 0.0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: true,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying vec4 vClipPos;
        varying float vWave;
        varying vec3 vWaveNormal;

        // Analytic sum of directional Gerstner-inspired surface swells + exact partial derivatives
        void evalSwell(vec2 p, float t, out float h, out vec2 grad) {
          float p1 = p.x * 0.145 + p.y * 0.065 + t * 1.25;
          float p2 = -p.x * 0.115 + p.y * 0.155 + t * 1.02;
          float p3 = (p.x + p.y) * 0.245 - t * 1.72;
          float p4 = (p.x * 0.31 - p.y * 0.22) + t * 2.05;

          h = sin(p1) * 0.14 + sin(p2) * 0.11 + sin(p3) * 0.065 + sin(p4) * 0.032;

          float dx = cos(p1) * 0.14 * 0.145
                   - cos(p2) * 0.11 * 0.115
                   + cos(p3) * 0.065 * 0.245
                   + cos(p4) * 0.032 * 0.31;
          float dz = cos(p1) * 0.14 * 0.065
                   + cos(p2) * 0.11 * 0.155
                   + cos(p3) * 0.065 * 0.245
                   - cos(p4) * 0.032 * 0.22;
          grad = vec2(dx, dz);
        }

        void main() {
          vec3 pos = position;
          float h;
          vec2 grad;
          evalSwell(pos.xz, uTime, h, grad);

          // Attenuate vertical swell slightly in the far ocean horizon so sky seam stays razor clean
          float farDamp = 1.0 - smoothstep(140.0, 320.0, length(pos.xz));
          pos.y += h * (0.45 + 0.55 * farDamp);
          vWave = h;
          vWaveNormal = normalize(vec3(-grad.x, 1.0, -grad.y));

          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vWorldPos = wp.xyz;
          vClipPos = projectionMatrix * viewMatrix * wp;
          gl_Position = vClipPos;
        }
      `,
      fragmentShader: /* glsl */ `
        #include <packing>

        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uShallowColor;
        uniform vec3 uDeepColor;
        uniform vec3 uFoamColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSkyTopColor;
        uniform vec3 uSpecColor;
        uniform float uSpecStrength;
        uniform float uNightFactor;
        uniform sampler2D tSceneColor;
        uniform sampler2D tSceneDepth;
        uniform vec2 uResolution;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uHasRefraction;

        varying vec3 vWorldPos;
        varying vec4 vClipPos;
        varying float vWave;
        varying vec3 vWaveNormal;

        // Smooth value noise for micro-ripples, shoreline foam lace & underwater caustics
        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        // Dual-layer counter-scrolling fine capillary wave normal perturbation
        vec3 sampleMicroNormal(vec2 xz, float t) {
          vec2 uvA = xz * 0.42 + vec2(t * 0.24, t * 0.16);
          vec2 uvB = xz * 0.78 + vec2(-t * 0.21, t * 0.28);
          float eps = 0.09;

          float nA = vnoise(uvA);
          float nAx = vnoise(uvA + vec2(eps, 0.0)) - nA;
          float nAz = vnoise(uvA + vec2(0.0, eps)) - nA;

          float nB = vnoise(uvB);
          float nBx = vnoise(uvB + vec2(eps, 0.0)) - nB;
          float nBz = vnoise(uvB + vec2(0.0, eps)) - nB;

          vec2 slope = (vec2(nAx, nAz) * 0.65 + vec2(nBx, nBz) * 0.48) / eps;
          return normalize(vec3(-slope.x * 0.16, 1.0, -slope.y * 0.16));
        }

        // Shimmering Voronoi-like interference caustics pattern on shallow seabed
        float causticPattern(vec2 p, float t) {
          vec2 p1 = p * 0.68 + vec2(t * 0.28, -t * 0.21);
          vec2 p2 = p * 0.92 + vec2(-t * 0.24, t * 0.31);
          float c1 = abs(sin(p1.x + sin(p1.y * 1.3 + t * 0.7)) * cos(p1.y + cos(p1.x * 1.2 - t * 0.6)));
          float c2 = abs(sin(p2.x - cos(p2.y * 1.1 - t * 0.8)) * cos(p2.y + sin(p2.x * 1.3 + t * 0.5)));
          float ridge = pow(1.0 - min(c1, c2), 4.2);
          return clamp(ridge, 0.0, 1.0);
        }

        float linearEyeDepth(float rawDepth) {
          return -perspectiveDepthToViewZ(rawDepth, uCameraNear, uCameraFar);
        }

        void main() {
          vec2 screenUv = (vClipPos.xy / vClipPos.w) * 0.5 + 0.5;
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float camDist = length(cameraPosition - vWorldPos);

          // Combine large Gerstner wave normal with fine animated capillary ripples
          vec3 microN = sampleMicroNormal(vWorldPos.xz, uTime);
          float detailFade = 1.0 - smoothstep(65.0, 220.0, camDist);
          vec3 N = normalize(vWaveNormal + vec3(microN.x, 0.0, microN.z) * (0.45 + 0.75 * detailFade));

          // Analytic coastal distance field (used for distant ocean tint + fallback in ortho minimap)
          float dMain = length((vWorldPos.xz - vec2(0.0, 2.0)) / vec2(74.0, 70.0));
          float dNorthGarden = length((vWorldPos.xz - vec2(0.0, -88.0)) / vec2(46.0, 40.0));
          float dWest = length((vWorldPos.xz - vec2(-42.0, -2.0)) / vec2(20.0, 20.0));
          float dEastPen = length((vWorldPos.xz - vec2(48.0, 23.0)) / vec2(17.5, 17.0));
          float dNWCape = length((vWorldPos.xz - vec2(-36.0, -52.0)) / vec2(21.0, 19.0));
          float dNECape = length((vWorldPos.xz - vec2(36.0, -48.0)) / vec2(21.0, 19.0));
          float dPier = length((vWorldPos.xz - vec2(0.0, 78.0)) / vec2(12.5, 12.5));
          float dGorgeBay = length((vWorldPos.xz - vec2(30.5, 14.0)) / vec2(10.0, 22.0));
          float coastDist = min(min(min(min(dMain, dNorthGarden), dWest), min(dEastPen, dPier)), min(dNWCape, dNECape));
          coastDist = max(coastDist, 1.05 - smoothstep(0.0, 1.15, dGorgeBay) * 0.25);
          float analyticShallow = 1.0 - smoothstep(0.76, 1.38, coastDist);

          vec3 waterBodyColor = mix(uDeepColor, uShallowColor, analyticShallow);
          float waterThickness = mix(14.0, 1.6, analyticShallow);
          float contactFoam = 0.0;
          vec3 refractedColor = waterBodyColor;

          if (uHasRefraction > 0.5) {
            float surfaceLinearZ = linearEyeDepth(gl_FragCoord.z);
            float rawSceneD = texture2D(tSceneDepth, screenUv).r;
            float sceneLinearZ = rawSceneD >= 0.9999 ? uCameraFar : linearEyeDepth(rawSceneD);
            float rawThickness = max(0.0, sceneLinearZ - surfaceLinearZ);

            // Screen-space refraction offset scaled by wave normal & attenuated at shallow shoreline edge
            float refractAmp = 0.026 * smoothstep(0.0, 2.2, rawThickness) * (1.0 - smoothstep(80.0, 240.0, camDist));
            vec2 refractUv = clamp(screenUv + N.xz * refractAmp, vec2(0.002), vec2(0.998));

            // Depth-validate refracted sample so foreground piers, boats & rocks NEVER bleed into water!
            float refRawD = texture2D(tSceneDepth, refractUv).r;
            float refSceneZ = refRawD >= 0.9999 ? uCameraFar : linearEyeDepth(refRawD);
            float refThickness = refSceneZ - surfaceLinearZ;
            if (refThickness < 0.02) {
              refractUv = screenUv;
              refThickness = rawThickness;
            }
            waterThickness = max(0.0, refThickness);

            // Sample underwater scene & apply physical Beer-Lambert spectral light absorption
            vec3 underScene = texture2D(tSceneColor, refractUv).rgb;
            // Approximate vertical depth from view-ray thickness so grazing angles don't over-darken shallows
            float verticalDepth = waterThickness * clamp(abs(viewDir.y) + 0.35, 0.35, 1.0);
            vec3 transmittance = exp(-verticalDepth * vec3(0.46, 0.17, 0.10));

            // Underwater animated sun/moon caustics dancing on submerged seabed, rocks & pier pilings
            vec2 seabedXZ = vWorldPos.xz - viewDir.xz * (waterThickness * 0.55) + N.xz * 0.75;
            float caustic = causticPattern(seabedXZ, uTime);
            float causticMask = smoothstep(7.2, 0.35, verticalDepth) * smoothstep(0.02, 0.35, verticalDepth);
            float causticBright = mix(0.42, 0.16, uNightFactor);
            underScene += uSpecColor * caustic * causticMask * causticBright;

            // Blend deep pelagic scatter with Beer-Lambert absorbed underwater terrain/boats/pilings
            vec3 scatterCol = mix(uDeepColor, uShallowColor, exp(-verticalDepth * 0.24));
            refractedColor = mix(scatterCol, underScene * transmittance + scatterCol * (1.0 - transmittance) * 0.35, clamp(transmittance.b, 0.0, 1.0));

            // True 3D shoreline contact foam hugging every rock, sandy cove, pier piling & boat hull!
            float foamNoise = vnoise(vWorldPos.xz * 0.85 + vec2(uTime * 0.22, -uTime * 0.18));
            float foamWave = sin(verticalDepth * 7.5 - uTime * 3.1 + foamNoise * 3.2) * 0.5 + 0.5;
            float tightEdge = 1.0 - smoothstep(0.0, 0.36, verticalDepth);
            float lappingBand = (1.0 - smoothstep(0.18, 1.45, verticalDepth)) * smoothstep(0.52, 0.82, foamWave * (0.65 + 0.55 * foamNoise));
            contactFoam = clamp(tightEdge * 0.88 + lappingBand * 0.62, 0.0, 0.92);
          } else {
            // Crisp analytic shallow caustics + shoreline foam fallback (Lite mode & orthographic minimap)
            float ringWave = sin(coastDist * 38.0 - uTime * 2.4);
            contactFoam = smoothstep(0.95, 1.03, 1.0 - abs(coastDist - 0.92) * 3.0) * step(0.15, ringWave) * 0.65;
            float shallowCaustic = causticPattern(vWorldPos.xz + N.xz * 0.5, uTime) * analyticShallow * mix(0.28, 0.11, uNightFactor);
            refractedColor = waterBodyColor + uSpecColor * shallowCaustic;
          }

          // Physical Schlick Fresnel (F0 = 0.02 for water) blending refracted depths -> sky reflection
          float NdotV = clamp(dot(N, viewDir), 0.0, 1.0);
          float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 4.6);

          // Procedural atmospheric reflection gradient along reflected ray
          vec3 reflDir = reflect(-viewDir, N);
          float reflElev = clamp(reflDir.y, 0.0, 1.0);
          vec3 skyRefl = mix(uHorizonColor, uSkyTopColor, pow(reflElev, 0.55));
          // Subtle warm sun/moon atmospheric reflection glow near reflection direction
          float reflSun = pow(max(dot(reflDir, uSunDir), 0.0), 12.0);
          skyRefl += uSpecColor * reflSun * (0.32 + 0.35 * uSpecStrength);

          vec3 col = mix(refractedColor, skyRefl, clamp(fresnel * 0.86, 0.0, 0.88));

          // Aerated turquoise glow & churning foam around all 3 island waterfalls
          float dSplash1 = length(vWorldPos.xz - vec2(30.5, 2.0));
          float dSplash2 = length(vWorldPos.xz - vec2(-46.5, -80.5));
          float dSplash3 = length(vWorldPos.xz - vec2(45.5, -80.5));
          float dSplash = min(dSplash1, min(dSplash2, dSplash3));
          float wfRipple = 0.55 + 0.45 * sin(dSplash * 1.55 - uTime * 4.4);
          float waterfallFoam = (1.0 - smoothstep(1.8, 12.0, dSplash)) * wfRipple;
          col = mix(col, vec3(0.32, 0.88, 1.0), (1.0 - smoothstep(2.5, 16.5, dSplash)) * 0.38);

          // Subtle wave-crest sparkle foam on open swells
          float crestFoam = smoothstep(0.20, 0.30, vWave) * 0.28;
          float totalFoam = clamp(contactFoam + crestFoam + waterfallFoam * 0.78, 0.0, 0.92);
          col = mix(col, uFoamColor, totalFoam);

          // Crisp dual-lobe sun/moon specular glitter path across rippled waves
          vec3 halfVec = normalize(uSunDir + viewDir);
          float specBroad = pow(max(dot(N, halfVec), 0.0), 64.0) * 0.48;
          float specSharp = pow(max(dot(N, halfVec), 0.0), 340.0) * 1.65;
          float glitter = (specBroad + specSharp) * (1.0 - totalFoam * 0.65);
          col += uSpecColor * glitter * uSpecStrength;

          // Seamless atmospheric horizon mist fade
          float horizonFade = smoothstep(235.0, 385.0, length(vWorldPos.xz));
          col = mix(col, uHorizonColor, horizonFade);

          // Feather ultra-thin shoreline edge (< 8cm) for crystal-smooth wet-sand beach transition
          float edgeAlpha = uHasRefraction > 0.5 ? smoothstep(0.0, 0.09, waterThickness) : 0.95;
          gl_FragColor = vec4(col, clamp(edgeAlpha, 0.0, 1.0));

          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.y = waterLevel;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 2;
  }

  public setQuality(
    renderer: THREE.WebGLRenderer,
    enabled: boolean,
    scale: number,
    width: number,
    height: number
  ): void {
    this.refractionEnabled = enabled;
    this.refractionScale = scale;
    if (enabled) {
      this.initRefractionTarget(renderer, width, height);
    } else {
      this.uniforms.uHasRefraction.value = 0.0;
    }
  }

  /**
   * Allocate or resize the offscreen adaptive-resolution refraction + hardware depth buffer target.
   */
  public initRefractionTarget(renderer: THREE.WebGLRenderer, width: number, height: number): void {
    const w = Math.max(200, Math.round(width * this.refractionScale));
    const h = Math.max(140, Math.round(height * this.refractionScale));
    if (this.renderTarget && this.rtWidth === w && this.rtHeight === h) {
      this.uniforms.uResolution.value.set(width, height);
      return;
    }

    if (this.renderTarget) {
      this.renderTarget.depthTexture?.dispose();
      this.renderTarget.dispose();
    }

    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.format = THREE.DepthFormat;

    const supportsHalfFloat =
      renderer.capabilities.isWebGL2 &&
      (renderer.extensions.has('EXT_color_buffer_half_float') ||
        renderer.extensions.has('EXT_color_buffer_float'));

    this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      depthTexture,
    });

    this.rtWidth = w;
    this.rtHeight = h;
    this.uniforms.tSceneColor.value = this.renderTarget.texture;
    this.uniforms.tSceneDepth.value = depthTexture;
    this.uniforms.uResolution.value.set(width, height);
  }

  public resize(renderer: THREE.WebGLRenderer, width: number, height: number): void {
    this.initRefractionTarget(renderer, width, height);
  }

  /**
   * Capture the underwater scene + depth buffer prior to rendering the refractive ocean pass.
   * Shadow maps are NOT re-rendered during this pass so GPU cost stays minimal.
   */
  public renderRefractionPass(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    skipObjects: THREE.Object3D[] = []
  ): void {
    if (!this.refractionEnabled) {
      this.uniforms.uHasRefraction.value = 0.0;
      return;
    }
    if (!this.renderTarget) {
      this.initRefractionTarget(renderer, window.innerWidth, window.innerHeight);
    }
    if (!this.renderTarget) return;

    this.uniforms.uCameraNear.value = camera.near;
    this.uniforms.uCameraFar.value = camera.far;
    this.uniforms.uHasRefraction.value = 1.0;

    const prevVis = this.mesh.visible;
    const prevSkipVis = skipObjects.map((o) => o.visible);
    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;

    // Hide above-water foliage/clouds/petals/halos/shafts during refraction pre-pass (~60% faster + cleaner underwater refraction!)
    this.mesh.visible = false;
    for (const o of skipObjects) o.visible = false;

    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    this.mesh.visible = prevVis;
    for (let i = 0; i < skipObjects.length; i++) {
      skipObjects[i].visible = prevSkipVis[i];
    }
  }

  public setRefractionEnabled(enabled: boolean): void {
    this.uniforms.uHasRefraction.value = enabled && this.refractionEnabled && this.renderTarget ? 1.0 : 0.0;
  }

  public getDepthTexture(): THREE.Texture | null {
    return this.refractionEnabled ? (this.renderTarget?.depthTexture ?? null) : null;
  }

  /**
   * Upgrade inland waterfalls & sunken reflecting canals (`WaterfallMat`, `WaterfallStreamMat`)
   * with animated flowing surface ripples, sparkling foam streaks, and glossy Fresnel water sheen.
   */
  public enhanceInlandWater(worldRoot: THREE.Object3D): number {
    const timeU = this.inlandTimeUniform;
    const patched = new WeakSet<THREE.Material>();
    let count = 0;

    worldRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

      for (const m of mats) {
        if (!m || !(m instanceof THREE.MeshStandardMaterial) || patched.has(m)) continue;
        if (m.name !== 'WaterfallMat' && m.name !== 'WaterfallStreamMat') continue;

        const isStream = m.name === 'WaterfallStreamMat';
        m.roughness = isStream ? 0.14 : 0.18;
        m.metalness = 0.08;
        m.envMapIntensity = 1.45;
        m.customProgramCacheKey = () => (isStream ? 'inland_stream_flow' : 'inland_waterfall_flow');
        m.onBeforeCompile = (shader) => {
          shader.uniforms.uFlowTime = timeU;
          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
              varying vec3 vFlowWorldPos;
              varying vec3 vFlowWorldNormal;`
            )
            .replace(
              '#include <project_vertex>',
              `#include <project_vertex>
              {
                vec4 wp = modelMatrix * vec4(transformed, 1.0);
                vFlowWorldPos = wp.xyz;
                vFlowWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
              }`
            );
          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
              uniform float uFlowTime;
              varying vec3 vFlowWorldPos;
              varying vec3 vFlowWorldNormal;`
            )
            .replace(
              '#include <emissivemap_fragment>',
              `#include <emissivemap_fragment>
              {
                vec3 fN = normalize(vFlowWorldNormal);
                vec3 fV = normalize(cameraPosition - vFlowWorldPos);
                float fresnel = pow(1.0 - clamp(abs(dot(fN, fV)), 0.0, 1.0), 3.0);
                // Vertical cascading foam ribbons on steep waterfall faces; rippling currents on flat streams/canals
                float isCascade = 1.0 - smoothstep(0.35, 0.78, abs(fN.y));
                float cascadeWave = sin(vFlowWorldPos.y * 2.8 + uFlowTime * 6.5 + sin(vFlowWorldPos.x * 1.9 + vFlowWorldPos.z * 1.9) * 1.6) * 0.5 + 0.5;
                float streamWave = sin((vFlowWorldPos.x * 1.1 + vFlowWorldPos.z * 1.3) - uFlowTime * 3.1) * cos((vFlowWorldPos.x * 0.9 - vFlowWorldPos.z * 1.4) + uFlowTime * 2.4) * 0.5 + 0.5;
                float foamRibbon = mix(pow(streamWave, 3.0) * 0.35, pow(cascadeWave, 2.2) * 0.65, isCascade);
                totalEmissiveRadiance += vec3(0.68, 0.96, 1.0) * (foamRibbon + fresnel * 0.28);
              }`
            );
        };
        m.needsUpdate = true;
        patched.add(m);
        count++;
      }
    });

    return count;
  }

  public applyAtmosphere(atmo: AtmosphereState): void {
    this.uniforms.uSunDir.value.copy(atmo.keyLightPos).normalize();
    this.uniforms.uShallowColor.value.copy(atmo.oceanShallow);
    this.uniforms.uDeepColor.value.copy(atmo.oceanDeep);
    this.uniforms.uFoamColor.value.copy(atmo.oceanFoam);
    this.uniforms.uHorizonColor.value.copy(atmo.fogColor);
    this.uniforms.uSkyTopColor.value.copy(atmo.skyTop);
    this.uniforms.uSpecColor.value.copy(atmo.oceanSpecColor);
    this.uniforms.uSpecStrength.value = atmo.oceanSpecStrength;
    this.uniforms.uNightFactor.value = atmo.nightFactor;
  }

  public update(elapsed: number): void {
    this.uniforms.uTime.value = elapsed;
    this.inlandTimeUniform.value = elapsed;
  }
}
