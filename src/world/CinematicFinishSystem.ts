import * as THREE from 'three';
import { AtmosphereState } from './dayNightCycle';

/**
 * Volumetric Light + Cinematic Finish System:
 * 1. Real-time Screen-Space Depth-Occluded Volumetric Sun / Moon God-Rays (Crepuscular Light Shafts):
 *    - Reuses OceanSystem's hardware DepthTexture (zero extra scene geometry passes!)
 *    - 24-tap IGN-jittered radial ray march streaming golden sunbeams (Day/Dawn/Sunset) or
 *      ethereal silver-blue moonbeams (Night) around Torii gates, pagoda eaves, and Sakura boughs
 * 2. Subtle 3D World-Space Fresnel-Faded Sanctuary Volumetric Light Beams at key landmarks
 *    (Moonstone Pier Dais, Mooncrest Summit Sanctuary, Imperial Red Pavilion)
 * 3. Smooth Additive God-Ray + Atmospheric Scatter Composite & Subtle Filmic Lens Vignette
 *    rendered directly onto the native MSAA framebuffer without disturbing MSAA clarity.
 */
export class CinematicFinishSystem {
  public readonly shaftGroup = new THREE.Group();

  private godRayTarget: THREE.WebGLRenderTarget | null = null;
  private grWidth = 1;
  private grHeight = 1;
  private godRayScale = 0.40;
  private godRaysEnabled = true;
  private godRayFade = 1.0;

  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quadMesh: THREE.Mesh;

  private readonly rayMarchMat: THREE.ShaderMaterial;
  private readonly additiveFinishMat: THREE.ShaderMaterial;

  private readonly shaftMat: THREE.ShaderMaterial;
  private readonly shaftMeshes: { mesh: THREE.Mesh; basePos: THREE.Vector3; height: number }[] = [];

  private readonly celestialWorldPos = new THREE.Vector3(-92, 118, -210);
  private readonly celestialDir = new THREE.Vector3(-0.4, 0.6, -0.7).normalize();
  private readonly rayColor = new THREE.Color('#ffdba4');
  private celestialStrength = 0.72;
  private nightFactor = 1.0;

  // Scratch vectors to avoid per-frame allocations
  private readonly tmpNdc = new THREE.Vector3();
  private readonly tmpCamDir = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpQuat = new THREE.Quaternion();

  constructor(scene: THREE.Scene) {
    this.shaftGroup.name = 'SanctuaryVolumetricShafts';
    scene.add(this.shaftGroup);

    const quadGeo = new THREE.PlaneGeometry(2, 2);

    // Pass 1: Half-resolution 24-tap IGN-jittered radial crepuscular light shaft march
    this.rayMarchMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDepth: { value: null as THREE.Texture | null },
        uLightScreen: { value: new THREE.Vector2(0.5, 0.8) },
        uRayStrength: { value: 0.0 },
        uTime: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDepth;
        uniform vec2 uLightScreen;
        uniform float uRayStrength;
        uniform float uTime;
        varying vec2 vUv;

        void main() {
          if (uRayStrength <= 0.002) {
            gl_FragColor = vec4(0.0);
            return;
          }

          vec2 toLight = uLightScreen - vUv;
          float distToLight = length(toLight);
          // Focused radial spotlight cone around sun/moon so the surrounding midnight sky stays rich & deep
          float radialFalloff = exp(-distToLight * 2.35);
          if (radialFalloff < 0.015) {
            gl_FragColor = vec4(0.0);
            return;
          }

          // Clamp max march length so off-screen light rays still look cohesive & silky
          float marchLen = min(distToLight, 0.88);
          vec2 deltaUv = (toLight / max(distToLight, 1e-4)) * (marchLen / 14.0);

          // Interleaved Gradient Noise jitters each pixel's march start to erase banding
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec2 sampleUv = vUv + deltaUv * jitter;

          float illum = 0.0;
          float decay = 1.0;
          for (int i = 0; i < 14; i++) {
            if (sampleUv.x >= 0.0 && sampleUv.x <= 1.0 && sampleUv.y >= 0.0 && sampleUv.y <= 1.0) {
              float d = texture2D(tDepth, sampleUv).r;
              float skyOpen = smoothstep(0.9985, 0.9999, d);
              illum += skyOpen * decay;
            }
            sampleUv += deltaUv;
            decay *= 0.90;
          }

          float shimmer = 0.94 + 0.06 * sin(uTime * 0.75 + vUv.x * 4.0);
          float rayVal = (illum / 8.2) * radialFalloff * uRayStrength * shimmer;
          gl_FragColor = vec4(rayVal, rayVal, rayVal, 1.0);
        }
      `,
    });

    // Pass 2: Soft 5-tap denoised additive god-rays + warm/cool directional atmospheric scatter glow
    this.additiveFinishMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        tGodRay: { value: null as THREE.Texture | null },
        uTexelSize: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uRayColor: { value: new THREE.Color('#ffd89c') },
        uLightScreen: { value: new THREE.Vector2(0.5, 0.8) },
        uScatterStrength: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tGodRay;
        uniform vec2 uTexelSize;
        uniform vec3 uRayColor;
        uniform vec2 uLightScreen;
        uniform float uScatterStrength;
        varying vec2 vUv;

        void main() {
          vec2 t = uTexelSize * 1.65;
          float r = texture2D(tGodRay, vUv).r * 0.36
                  + texture2D(tGodRay, vUv + vec2( t.x,  t.y)).r * 0.16
                  + texture2D(tGodRay, vUv + vec2(-t.x,  t.y)).r * 0.16
                  + texture2D(tGodRay, vUv + vec2( t.x, -t.y)).r * 0.16
                  + texture2D(tGodRay, vUv + vec2(-t.x, -t.y)).r * 0.16;

          // Subtle localized Mie scatter right around the sun/moon disc (NO gamma blow-out on AdditiveBlending!)
          float dSun = length(vUv - uLightScreen);
          float mieHalo = exp(-dSun * 4.2) * uScatterStrength * 0.075;

          vec3 col = uRayColor * (r * 0.22 + mieHalo);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.quadMesh = new THREE.Mesh(quadGeo, this.rayMarchMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);

    // 3D World-Space Fresnel-Faded Sanctuary Volumetric Light Beams
    this.shaftMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0.0 },
        uColor: { value: new THREE.Color('#9ecbff') },
        uOpacity: { value: 0.10 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 N = normalize(vWorldNormal);
          // Soft cylindrical edge falloff (brightest in beam core, zero hard edge silhouette!)
          float edgeSoft = pow(clamp(abs(dot(N, V)), 0.0, 1.0), 2.1);
          // Smooth fade at top and bottom of light column
          float vertFade = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.58, 1.0, vUv.y));
          // Fade away if camera flies directly inside the beam
          float camFade = smoothstep(4.5, 14.0, length(cameraPosition - vWorldPos));
          // Gentle drifting dust-mote shimmer bands inside the light shaft
          float streak = 0.78 + 0.22 * sin(vUv.x * 18.8495 + uTime * 0.45) * cos(vUv.y * 6.0 - uTime * 0.35);

          float alpha = edgeSoft * vertFade * camFade * streak * uOpacity;
          if (alpha < 0.002) discard;
          gl_FragColor = vec4(uColor * alpha, alpha);
        }
      `,
    });

    this.buildSanctuaryLightShafts();
  }

  private buildSanctuaryLightShafts(): void {
    const spots: { pos: [number, number, number]; topR: number; botR: number; h: number }[] = [
      // Moonstone Pier Dais arrival beam
      { pos: [0.0, 0.8, 78.0], topR: 2.2, botR: 6.2, h: 28.0 },
      // Mooncrest Summit Keep sacred courtyard shaft
      { pos: [0.0, 14.2, -37.0], topR: 3.4, botR: 9.2, h: 36.0 },
      // Northern Imperial Sakura Garden Red Pavilion shaft
      { pos: [0.0, 10.6, -106.5], topR: 2.8, botR: 7.5, h: 30.0 },
    ];

    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const geo = new THREE.CylinderGeometry(s.topR, s.botR, s.h, 24, 1, true);
      geo.translate(0, s.h * 0.5, 0);
      const mesh = new THREE.Mesh(geo, this.shaftMat);
      const basePos = new THREE.Vector3(...s.pos);
      mesh.position.copy(basePos);
      mesh.renderOrder = 10;
      this.shaftGroup.add(mesh);
      this.shaftMeshes.push({ mesh, basePos, height: s.h });
    }
  }

  public setQuality(enabled: boolean, scale: number, width: number, height: number): void {
    this.godRaysEnabled = enabled;
    this.godRayScale = scale;
    this.resize(width, height);
  }

  public resize(width: number, height: number): void {
    const w = Math.max(180, Math.round(width * this.godRayScale));
    const h = Math.max(120, Math.round(height * this.godRayScale));
    if (this.godRayTarget && this.grWidth === w && this.grHeight === h) return;

    this.godRayTarget?.dispose();
    this.godRayTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.grWidth = w;
    this.grHeight = h;
    this.additiveFinishMat.uniforms.tGodRay.value = this.godRayTarget.texture;
    this.additiveFinishMat.uniforms.uTexelSize.value.set(1 / w, 1 / h);
  }

  public applyAtmosphere(atmo: AtmosphereState): void {
    this.nightFactor = atmo.nightFactor;

    const useSun = atmo.sunOpacity >= atmo.moonOpacity && atmo.sunPos.y > -12;
    if (useSun) {
      this.celestialWorldPos.copy(atmo.sunPos);
      this.celestialDir.copy(atmo.sunPos).normalize();
      // Golden-amber rays at sunrise/sunset, warm pale-gold rays at midday
      const goldenHour = 1.0 - THREE.MathUtils.clamp((atmo.sunPos.y - 35) / 95, 0, 1);
      this.rayColor.set('#ffe7ba').lerp(new THREE.Color('#ffaa5c'), goldenHour * 0.85);
      this.celestialStrength = THREE.MathUtils.lerp(0.62, 1.05, goldenHour) * atmo.sunOpacity;
    } else {
      this.celestialWorldPos.copy(atmo.moonPos);
      this.celestialDir.copy(atmo.moonPos).normalize();
      this.rayColor.set('#9ec6ff').lerp(new THREE.Color('#ffe8c4'), 0.18);
      this.celestialStrength = 0.42 * Math.max(atmo.moonOpacity, 0.35);
    }

    this.additiveFinishMat.uniforms.uRayColor.value.copy(this.rayColor);

    // Orient 3D sanctuary light shafts gently along the live sun/moon angle (clamped so they stay gracefully diagonal)
    const tiltDir = this.celestialDir.clone();
    tiltDir.y = Math.max(tiltDir.y, 0.68);
    tiltDir.normalize();
    this.tmpQuat.setFromUnitVectors(this.tmpUp, tiltDir);
    for (const item of this.shaftMeshes) {
      item.mesh.quaternion.copy(this.tmpQuat);
    }

    this.shaftMat.uniforms.uColor.value.copy(this.rayColor);
    // Subtle translucent mist beams: strongest at golden hour & twilight moonrise, whisper-soft at noon
    const goldenBoost = Math.sin(THREE.MathUtils.clamp(atmo.nightFactor, 0, 1) * Math.PI);
    this.shaftMat.uniforms.uOpacity.value = 0.048 + goldenBoost * 0.042 + atmo.nightFactor * 0.028;
  }

  public update(elapsed: number, dt = 0.016): void {
    this.rayMarchMat.uniforms.uTime.value = elapsed;
    this.shaftMat.uniforms.uTime.value = elapsed;
    const targetFade = this.godRaysEnabled ? 1.0 : 0.0;
    this.godRayFade += (targetFade - this.godRayFade) * (1.0 - Math.exp(-3.2 * Math.min(dt, 0.05)));
  }

  /**
   * Render depth-occluded volumetric sun/moon god-rays directly onto the native MSAA framebuffer
   * (zero extra scene geometry passes, smoothly faded when toggling quality tiers).
   */
  public render(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    depthTexture: THREE.Texture | null
  ): void {
    if (this.godRayFade <= 0.005 || !depthTexture) return;
    if (!this.godRayTarget) {
      this.resize(window.innerWidth, window.innerHeight);
    }
    if (!this.godRayTarget) return;

    camera.getWorldDirection(this.tmpCamDir);
    const facingLight = this.tmpCamDir.dot(this.celestialDir);
    const angularVis = THREE.MathUtils.smoothstep(facingLight, -0.05, 0.58);

    this.tmpNdc.copy(this.celestialWorldPos).project(camera);
    const screenX = this.tmpNdc.x * 0.5 + 0.5;
    const screenY = this.tmpNdc.y * 0.5 + 0.5;
    const activeStrength =
      angularVis * this.celestialStrength * this.godRayFade * (this.tmpNdc.z < 1.0 ? 1.0 : 0.0);
    if (activeStrength <= 0.004) return;

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;

    this.rayMarchMat.uniforms.tDepth.value = depthTexture;
    this.rayMarchMat.uniforms.uLightScreen.value.set(screenX, screenY);
    this.rayMarchMat.uniforms.uRayStrength.value = activeStrength;

    // Pass 1: Radial depth-occluded ray march at compact resolution
    this.quadMesh.material = this.rayMarchMat;
    renderer.setRenderTarget(this.godRayTarget);
    renderer.autoClear = true;
    renderer.render(this.quadScene, this.quadCamera);

    // Pass 2: Soft additive volumetric light composite onto native MSAA canvas
    this.additiveFinishMat.uniforms.uLightScreen.value.set(screenX, screenY);
    this.additiveFinishMat.uniforms.uScatterStrength.value = activeStrength * (1.0 - this.nightFactor * 0.25);
    this.quadMesh.material = this.additiveFinishMat;
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = false;
    renderer.render(this.quadScene, this.quadCamera);

    renderer.autoClear = prevAutoClear;
  }
}
