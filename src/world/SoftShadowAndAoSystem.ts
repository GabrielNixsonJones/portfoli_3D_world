import * as THREE from 'three';
import { AtmosphereState } from './dayNightCycle';

let pcssChunkInstalled = false;

/**
 * Upgrade Three.js `SHADOWMAP_TYPE_PCF_SOFT` globally (before materials compile) to an
 * ultra-fast iGPU-friendly Contact-Hardening Soft Shadow filter (PCSS):
 * - Precomputed constant Vogel-disk offsets (ZERO sin/cos/sqrt inside loops!)
 * - 4-tap blocker search with fast early-out for lit open surfaces
 * - Contact-hardening penumbra (razor-sharp grounded contact shadows + soft distant tree/eave shadows)
 * - 8-tap Interleaved-Gradient-Noise (IGN) rotated Vogel-disk PCF (2x faster than 16-tap, virtually identical quality)
 */
export function installContactHardeningShadows(): boolean {
  if (pcssChunkInstalled) return true;

  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const startMarker = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )';
  const endMarker = '#elif defined( SHADOWMAP_TYPE_VSM )';

  const startIdx = chunk.indexOf(startMarker);
  const endIdx = chunk.indexOf(endMarker);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    console.warn('[SoftShadowAndAo] Could not locate PCF_SOFT shadow chunk; keeping default PCFSoftShadowMap.');
    return false;
  }

  const pcssBlock = `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float ignAngle = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
			float sinA = sin( ignAngle );
			float cosA = cos( ignAngle );
			mat2 rotM = mat2( cosA, -sinA, sinA, cosA );
			float baseRad = max( 1.0, shadowRadius );

			// Precomputed golden-angle Vogel disk points (zero trig per tap)
			vec2 vogel8[8];
			vogel8[0] = vec2(  0.2500,  0.0000 );
			vogel8[1] = vec2( -0.3193,  0.2923 );
			vogel8[2] = vec2(  0.0488, -0.5569 );
			vogel8[3] = vec2(  0.4398,  0.4932 );
			vogel8[4] = vec2( -0.7330, -0.1585 );
			vogel8[5] = vec2(  0.6540, -0.5096 );
			vogel8[6] = vec2( -0.1597,  0.8861 );
			vogel8[7] = vec2( -0.5795, -0.7757 );

			// 1. Fast 4-tap blocker search with early-out on sunlit pixels
			float blockerSum = 0.0;
			float blockerCount = 0.0;
			vec2 searchScale = texelSize * ( 4.2 * baseRad );
			for ( int bi = 0; bi < 4; bi++ ) {
				vec2 off = rotM * vogel8[ bi * 2 + 1 ];
				float sd = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + off * searchScale ) );
				if ( sd < shadowCoord.z ) {
					blockerSum += sd;
					blockerCount += 1.0;
				}
			}

			if ( blockerCount < 0.5 ) {
				shadow = 1.0;
			} else {
				// 2. Contact-hardening penumbra scaling
				float avgBlocker = blockerSum / blockerCount;
				float depthGap = max( 0.0, shadowCoord.z - avgBlocker );
				float penumbra = clamp( depthGap * 105.0, 0.85, 4.6 ) * baseRad;
				vec2 filterScale = texelSize * penumbra;

				// 3. 8-tap IGN-rotated Vogel disk PCF filter
				float acc = 0.0;
				for ( int si = 0; si < 8; si++ ) {
					vec2 off = rotM * vogel8[ si ];
					acc += texture2DCompare( shadowMap, shadowCoord.xy + off * filterScale, shadowCoord.z );
				}
				shadow = acc * 0.125;
			}
		`;

  THREE.ShaderChunk.shadowmap_pars_fragment =
    chunk.slice(0, startIdx) + pcssBlock + chunk.slice(endIdx);
  pcssChunkInstalled = true;
  return true;
}

/**
 * Combined Contact-Hardening Soft Shadows (texel-snapped high-density follow frustum) +
 * Fast Adaptive Horizon-Based GTAO + Merged Photographic Vignette composite:
 * - Reuses OceanSystem's hardware DepthTexture (zero extra scene geometry passes)
 * - 6x2 IGN-rotated GTAO + 5-tap depth-aware bilateral cross denoise
 * - Merges the subtle cinematic edge vignette into the SAME multiplicative composite pass
 *   (eliminating an extra full-screen read/write pass on integrated GPUs!)
 */
export class SoftShadowAndAoSystem {
  private aoTarget: THREE.WebGLRenderTarget | null = null;
  private aoWidth = 1;
  private aoHeight = 1;
  private aoScale = 0.45;
  private aoEnabled = true;
  private shadowHalfExtent = 56;

  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quadMesh: THREE.Mesh;

  private readonly gtaoMat: THREE.ShaderMaterial;
  private readonly compositeMat: THREE.ShaderMaterial;

  // Reusable scratch math objects for texel-snapped shadow frustum tracking
  private readonly lightDir = new THREE.Vector3();
  private readonly lightRight = new THREE.Vector3();
  private readonly lightUp = new THREE.Vector3();
  private readonly worldUp = new THREE.Vector3(0, 1, 0);
  private readonly snappedCenter = new THREE.Vector3();
  private currentShadowHalfExtent = 58;

  private readonly invProj = new THREE.Matrix4();

  constructor(waterLevel: number) {
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    // Pass 1: Compact 6-direction x 2-step IGN-rotated Horizon-Based GTAO
    this.gtaoMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDepth: { value: null as THREE.Texture | null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uInvProj: { value: new THREE.Matrix4() },
        uCamWorldMat: { value: new THREE.Matrix4() },
        uCameraNear: { value: 0.25 },
        uCameraFar: { value: 650.0 },
        uWaterLevel: { value: waterLevel },
        uRadiusWorld: { value: 1.75 },
        uIntensity: { value: 1.08 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        #include <packing>

        uniform sampler2D tDepth;
        uniform vec2 uResolution;
        uniform mat4 uInvProj;
        uniform mat4 uCamWorldMat;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uWaterLevel;
        uniform float uRadiusWorld;
        uniform float uIntensity;
        varying vec2 vUv;

        vec3 getViewPos(vec2 uv, float rawDepth) {
          vec4 ndc = vec4(uv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
          vec4 vp = uInvProj * ndc;
          return vp.xyz / vp.w;
        }

        vec3 reconstructViewNormal(vec2 uv, vec3 centerPos, vec2 texel) {
          float dL = texture2D(tDepth, uv - vec2(texel.x, 0.0)).r;
          float dR = texture2D(tDepth, uv + vec2(texel.x, 0.0)).r;
          float dD = texture2D(tDepth, uv - vec2(0.0, texel.y)).r;
          float dU = texture2D(tDepth, uv + vec2(0.0, texel.y)).r;

          vec3 pL = getViewPos(uv - vec2(texel.x, 0.0), dL);
          vec3 pR = getViewPos(uv + vec2(texel.x, 0.0), dR);
          vec3 pD = getViewPos(uv - vec2(0.0, texel.y), dD);
          vec3 pU = getViewPos(uv + vec2(0.0, texel.y), dU);

          vec3 dx = (abs(pR.z - centerPos.z) < abs(pL.z - centerPos.z)) ? (pR - centerPos) : (centerPos - pL);
          vec3 dy = (abs(pU.z - centerPos.z) < abs(pD.z - centerPos.z)) ? (pU - centerPos) : (centerPos - pD);
          return normalize(cross(dx, dy));
        }

        void main() {
          float rawD = texture2D(tDepth, vUv).r;
          if (rawD >= 0.9998) {
            gl_FragColor = vec4(1.0);
            return;
          }

          vec3 viewPos = getViewPos(vUv, rawD);
          float eyeDist = -viewPos.z;
          if (eyeDist > 145.0) {
            gl_FragColor = vec4(1.0);
            return;
          }

          // Skip underwater seabed pixels so AO never darkens the refractive ocean surface
          vec4 worldPos = uCamWorldMat * vec4(viewPos, 1.0);
          if (worldPos.y < uWaterLevel + 0.06) {
            gl_FragColor = vec4(1.0);
            return;
          }

          vec2 texel = 1.0 / uResolution;
          vec3 viewN = reconstructViewNormal(vUv, viewPos, texel);

          float screenRadius = clamp((uRadiusWorld / max(eyeDist, 1.2)) * 0.72, 0.008, 0.052);
          float aspect = uResolution.x / uResolution.y;
          vec2 radXY = vec2(screenRadius / aspect, screenRadius);

          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float rotAngle = ign * 6.2831853;
          float stepJitter = fract(ign * 7.13);

          // 6 directions x 2 horizon steps = 12 depth taps (crisp crevice occlusion at low iGPU cost)
          float occSum = 0.0;
          const int DIRS = 6;
          for (int d = 0; d < DIRS; d++) {
            float ang = rotAngle + (float(d) / float(DIRS)) * 6.2831853;
            vec2 dir = vec2(cos(ang), sin(ang)) * radXY;
            float maxHorizon = 0.0;

            for (int s = 1; s <= 2; s++) {
              float frac = (float(s) - 0.35 + stepJitter * 0.35) * 0.5;
              vec2 sUv = vUv + dir * frac;
              if (sUv.x < 0.002 || sUv.x > 0.998 || sUv.y < 0.002 || sUv.y > 0.998) continue;

              float sRawD = texture2D(tDepth, sUv).r;
              if (sRawD >= 0.9998) continue;

              vec3 sPos = getViewPos(sUv, sRawD);
              vec3 delta = sPos - viewPos;
              float dist = sqrt(max(dot(delta, delta), 1e-5));

              float rangeFalloff = clamp(1.0 - (dist / (uRadiusWorld * 1.45)), 0.0, 1.0);
              rangeFalloff *= rangeFalloff;

              float elev = dot(viewN, delta / dist) - 0.14;
              maxHorizon = max(maxHorizon, max(0.0, elev) * rangeFalloff);
            }
            occSum += maxHorizon;
          }

          float rawOcc = clamp((occSum / float(DIRS)) * uIntensity * 1.65, 0.0, 0.72);
          float distFade = 1.0 - smoothstep(65.0, 142.0, eyeDist);
          float ao = 1.0 - rawOcc * distFade;
          gl_FragColor = vec4(ao, ao, ao, 1.0);
        }
      `,
    });

    // Pass 2: Fast 5-tap depth-aware bilateral cross blur + merged cinematic vignette multiplicative composite
    this.compositeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
      blendEquation: THREE.AddEquation,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
      uniforms: {
        tAo: { value: null as THREE.Texture | null },
        tDepth: { value: null as THREE.Texture | null },
        uTexelSize: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uCameraNear: { value: 0.25 },
        uCameraFar: { value: 650.0 },
        uAoTint: { value: new THREE.Color('#32425c') },
        uAoActive: { value: 1.0 },
        uVignetteStrength: { value: 0.20 },
        uEdgeTint: { value: new THREE.Color('#0e172c') },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        #include <packing>

        uniform sampler2D tAo;
        uniform sampler2D tDepth;
        uniform vec2 uTexelSize;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform vec3 uAoTint;
        uniform float uAoActive;
        uniform float uVignetteStrength;
        uniform vec3 uEdgeTint;
        varying vec2 vUv;

        float linDepth(float rawD) {
          return -perspectiveDepthToViewZ(rawD, uCameraNear, uCameraFar);
        }

        void main() {
          vec3 multColor = vec3(1.0);

          if (uAoActive > 0.5) {
            float centerRawD = texture2D(tDepth, vUv).r;
            if (centerRawD < 0.9998) {
              float centerZ = linDepth(centerRawD);
              float aoSum = texture2D(tAo, vUv).r * 2.0;
              float wSum = 2.0;

              vec2 offsets[4];
              offsets[0] = vec2( 1.25,  0.0);
              offsets[1] = vec2(-1.25,  0.0);
              offsets[2] = vec2( 0.0,  1.25);
              offsets[3] = vec2( 0.0, -1.25);

              float depthScale = 1.8 / max(centerZ * 0.08, 0.35);
              for (int i = 0; i < 4; i++) {
                vec2 sUv = clamp(vUv + offsets[i] * uTexelSize, vec2(0.001), vec2(0.999));
                float sZ = linDepth(texture2D(tDepth, sUv).r);
                float w = exp(-abs(sZ - centerZ) * depthScale);
                aoSum += texture2D(tAo, sUv).r * w;
                wSum += w;
              }
              float smoothAo = clamp(aoSum / wSum, 0.28, 1.0);
              multColor *= mix(uAoTint, vec3(1.0), smoothAo);
            }
          }

          // Merged gentle photographic lens vignette (zero extra full-screen pass!)
          vec2 centered = (vUv - 0.5) * vec2(1.15, 1.0);
          float vig = smoothstep(0.46, 0.98, length(centered)) * uVignetteStrength;
          multColor *= mix(vec3(1.0), mix(vec3(0.42), uEdgeTint, 0.45), vig);

          gl_FragColor = vec4(multColor, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });

    this.quadMesh = new THREE.Mesh(quadGeo, this.gtaoMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  public setQuality(enabled: boolean, scale: number, shadowHalfExtent: number, width: number, height: number): void {
    this.aoEnabled = enabled;
    this.aoScale = scale;
    this.shadowHalfExtent = shadowHalfExtent;
    this.resize(width, height);
  }

  public resize(width: number, height: number): void {
    const w = Math.max(200, Math.round(width * this.aoScale));
    const h = Math.max(140, Math.round(height * this.aoScale));
    if (this.aoTarget && this.aoWidth === w && this.aoHeight === h) return;

    this.aoTarget?.dispose();
    this.aoTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.aoWidth = w;
    this.aoHeight = h;
    this.gtaoMat.uniforms.uResolution.value.set(w, h);
    this.compositeMat.uniforms.uTexelSize.value.set(1 / w, 1 / h);
    this.compositeMat.uniforms.tAo.value = this.aoTarget.texture;
  }

  public applyAtmosphere(atmo: AtmosphereState): void {
    const dayTint = new THREE.Color('#3b4c68');
    const nightTint = new THREE.Color('#1d2842');
    this.compositeMat.uniforms.uAoTint.value.copy(dayTint).lerp(nightTint, atmo.nightFactor);
    this.gtaoMat.uniforms.uIntensity.value = THREE.MathUtils.lerp(1.12, 0.88, atmo.nightFactor);

    this.compositeMat.uniforms.uVignetteStrength.value = THREE.MathUtils.lerp(0.13, 0.24, atmo.nightFactor);
    this.compositeMat.uniforms.uEdgeTint.value.copy(atmo.skyTop).lerp(new THREE.Color('#0a1122'), 0.45);
  }

  public updateShadowFrustum(
    keyLight: THREE.DirectionalLight,
    lightDirectionPos: THREE.Vector3,
    focusPos: THREE.Vector3,
    overviewMode: boolean,
    dt: number
  ): void {
    const targetHalf = overviewMode ? 155 : this.shadowHalfExtent;
    const blend = 1.0 - Math.exp(-5.0 * Math.min(dt, 0.05));
    this.currentShadowHalfExtent += (targetHalf - this.currentShadowHalfExtent) * blend;
    const half = this.currentShadowHalfExtent;

    const cam = keyLight.shadow.camera;
    if (Math.abs(cam.right - half) > 0.25) {
      cam.left = -half;
      cam.right = half;
      cam.top = half;
      cam.bottom = -half;
      cam.updateProjectionMatrix();
    }

    this.lightDir.copy(lightDirectionPos).normalize();
    this.lightRight.crossVectors(this.worldUp, this.lightDir);
    if (this.lightRight.lengthSq() < 1e-4) {
      this.lightRight.set(1, 0, 0);
    } else {
      this.lightRight.normalize();
    }
    this.lightUp.crossVectors(this.lightDir, this.lightRight).normalize();

    const mapSize = keyLight.shadow.mapSize.x || 1024;
    const texelWorld = (half * 2.0) / mapSize;
    const projR = Math.round(focusPos.dot(this.lightRight) / texelWorld) * texelWorld;
    const projU = Math.round(focusPos.dot(this.lightUp) / texelWorld) * texelWorld;
    const projD = focusPos.dot(this.lightDir);

    this.snappedCenter
      .set(0, 0, 0)
      .addScaledVector(this.lightRight, projR)
      .addScaledVector(this.lightUp, projU)
      .addScaledVector(this.lightDir, projD);

    keyLight.target.position.copy(this.snappedCenter);
    keyLight.target.updateMatrixWorld();
    keyLight.position.copy(this.snappedCenter).addScaledVector(this.lightDir, 185);
  }

  public renderAO(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    depthTexture: THREE.Texture | null
  ): void {
    const canRunAo = this.aoEnabled && depthTexture !== null;
    if (canRunAo && !this.aoTarget) {
      this.resize(window.innerWidth, window.innerHeight);
    }

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;

    if (canRunAo && this.aoTarget && depthTexture) {
      this.invProj.copy(camera.projectionMatrixInverse);
      this.gtaoMat.uniforms.tDepth.value = depthTexture;
      this.gtaoMat.uniforms.uInvProj.value.copy(this.invProj);
      this.gtaoMat.uniforms.uCamWorldMat.value.copy(camera.matrixWorld);
      this.gtaoMat.uniforms.uCameraNear.value = camera.near;
      this.gtaoMat.uniforms.uCameraFar.value = camera.far;

      this.compositeMat.uniforms.tDepth.value = depthTexture;
      this.compositeMat.uniforms.uCameraNear.value = camera.near;
      this.compositeMat.uniforms.uCameraFar.value = camera.far;

      // Pass 1: Compact GTAO
      this.quadMesh.material = this.gtaoMat;
      renderer.setRenderTarget(this.aoTarget);
      renderer.autoClear = true;
      renderer.render(this.quadScene, this.quadCamera);
    }

    // Pass 2: Combined bilateral AO + cinematic vignette multiplicative composite
    this.compositeMat.uniforms.uAoActive.value = canRunAo ? 1.0 : 0.0;
    this.quadMesh.material = this.compositeMat;
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = false;
    renderer.render(this.quadScene, this.quadCamera);

    renderer.autoClear = prevAutoClear;
  }
}
