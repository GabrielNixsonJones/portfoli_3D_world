import * as THREE from 'three';
import { AtmosphereState } from './dayNightCycle';

/**
 * Stylized Coastal-World-inspired ocean surface with gentle vertex swells,
 * dynamic sun/moon specular glints, and animated foam ripples near the shoreline.
 */
export class OceanSystem {
  public readonly mesh: THREE.Mesh;
  private readonly uniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uShallowColor: { value: THREE.Color };
    uDeepColor: { value: THREE.Color };
    uFoamColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSpecColor: { value: THREE.Color };
    uSpecStrength: { value: number };
  };

  constructor(waterLevel: number, sunDirection: THREE.Vector3) {
    const geo = new THREE.PlaneGeometry(880, 880, 160, 160);
    geo.rotateX(-Math.PI / 2);

    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: sunDirection.clone().normalize() },
      uShallowColor: { value: new THREE.Color('#1f90aa') },
      uDeepColor: { value: new THREE.Color('#0c2f57') },
      uFoamColor: { value: new THREE.Color('#dff7ff') },
      uHorizonColor: { value: new THREE.Color('#193660') },
      uSpecColor: { value: new THREE.Color('#f5f1d4') },
      uSpecStrength: { value: 0.52 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vWave;

        void main() {
          vec3 pos = position;
          float w1 = sin(pos.x * 0.14 + uTime * 1.35) * cos(pos.z * 0.12 + uTime * 1.05) * 0.22;
          float w2 = sin((pos.x + pos.z) * 0.26 - uTime * 1.8) * 0.10;
          pos.y += w1 + w2;
          vWave = w1 + w2;
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uShallowColor;
        uniform vec3 uDeepColor;
        uniform vec3 uFoamColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSpecColor;
        uniform float uSpecStrength;
        varying vec3 vWorldPos;
        varying float vWave;

        void main() {
          // Organic island distance field matching coastal bays, headlands, NW/NE capes, pier & North Imperial Garden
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

          float shallowFactor = 1.0 - smoothstep(0.76, 1.38, coastDist);
          vec3 col = mix(uDeepColor, uShallowColor, shallowFactor);

          // Waterfall plunge pool aerated turquoise glow & churning foam across all 3 waterfalls
          float dSplash1 = length(vWorldPos.xz - vec2(30.5, 2.0));
          float dSplash2 = length(vWorldPos.xz - vec2(-46.5, -80.5));
          float dSplash3 = length(vWorldPos.xz - vec2(45.5, -80.5));
          float dSplash = min(dSplash1, min(dSplash2, dSplash3));
          float waterfallFoam = (1.0 - smoothstep(2.0, 12.5, dSplash)) * (0.55 + 0.35 * sin(dSplash * 1.4 - uTime * 4.2));
          col = mix(col, vec3(0.45, 0.92, 1.0), (1.0 - smoothstep(3.0, 17.0, dSplash)) * 0.42);

          // Stylized shoreline & wave crest shimmer
          float ringWave = sin(coastDist * 38.0 - uTime * 2.4);
          float shoreFoam = smoothstep(0.95, 1.03, 1.0 - abs(coastDist - 0.92) * 3.0) * step(0.15, ringWave);
          float crestFoam = smoothstep(0.22, 0.31, vWave) * 0.38;
          col = mix(col, uFoamColor, clamp(shoreFoam * 0.65 + crestFoam + waterfallFoam * 0.72, 0.0, 0.88));

          // Celestial glitter path across waves
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 halfVec = normalize(uSunDir + viewDir);
          float spec = pow(max(dot(vec3(0.0, 1.0, 0.0), halfVec), 0.0), 36.0);
          float glint = smoothstep(0.22, 0.55, spec + vWave * 0.45);
          col += uSpecColor * glint * uSpecStrength;

          // Fade cleanly into atmospheric horizon fog color
          float dist = length(vWorldPos.xz);
          float alpha = mix(0.92, 0.98, 1.0 - shallowFactor);
          float horizonFade = smoothstep(250.0, 390.0, dist);
          col = mix(col, uHorizonColor, horizonFade);

          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.y = waterLevel;
    this.mesh.receiveShadow = false;
  }

  public applyAtmosphere(atmo: AtmosphereState): void {
    this.uniforms.uSunDir.value.copy(atmo.keyLightPos).normalize();
    this.uniforms.uShallowColor.value.copy(atmo.oceanShallow);
    this.uniforms.uDeepColor.value.copy(atmo.oceanDeep);
    this.uniforms.uFoamColor.value.copy(atmo.oceanFoam);
    this.uniforms.uHorizonColor.value.copy(atmo.fogColor);
    this.uniforms.uSpecColor.value.copy(atmo.oceanSpecColor);
    this.uniforms.uSpecStrength.value = atmo.oceanSpecStrength;
  }

  public update(elapsed: number): void {
    this.uniforms.uTime.value = elapsed;
  }
}
