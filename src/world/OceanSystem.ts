import * as THREE from 'three';

/**
 * Stylized Coastal-World-inspired ocean surface with gentle vertex swells,
 * sun specular glints, and animated foam ripples near the shoreline.
 */
export class OceanSystem {
  public readonly mesh: THREE.Mesh;
  private readonly uniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uShallowColor: { value: THREE.Color };
    uDeepColor: { value: THREE.Color };
    uFoamColor: { value: THREE.Color };
  };

  constructor(waterLevel: number, sunDirection: THREE.Vector3) {
    const geo = new THREE.PlaneGeometry(760, 760, 150, 150);
    geo.rotateX(-Math.PI / 2);

    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: sunDirection.clone().normalize() },
      uShallowColor: { value: new THREE.Color('#38d2d8') },
      uDeepColor: { value: new THREE.Color('#0c77a8') },
      uFoamColor: { value: new THREE.Color('#f4fcff') },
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
        varying vec3 vWorldPos;
        varying float vWave;

        void main() {
          // Approximate distance from walled island core, East Shrine Islet, & South Sanctuary Cove
          float dMain = length(max(abs(vWorldPos.xz) - vec2(73.5, 69.8), 0.0)) / 32.0 + 0.65;
          float dIslet = length((vWorldPos.xz - vec2(119.04, -13.20)) / vec2(18.0, 17.0));
          float dCove = length((vWorldPos.xz - vec2(0.0, 104.27)) / vec2(21.0, 19.0));
          float coastDist = min(min(dMain, dIslet), dCove);

          float shallowFactor = 1.0 - smoothstep(0.75, 1.35, coastDist);
          vec3 col = mix(uDeepColor, uShallowColor, shallowFactor);

          // Stylized shoreline & wave crest shimmer
          float ringWave = sin(coastDist * 38.0 - uTime * 2.4);
          float shoreFoam = smoothstep(0.95, 1.03, 1.0 - abs(coastDist - 0.92) * 3.0) * step(0.15, ringWave);
          float crestFoam = smoothstep(0.24, 0.31, vWave) * 0.45;
          col = mix(col, uFoamColor, clamp(shoreFoam * 0.72 + crestFoam, 0.0, 0.85));

          // Crisp stylized sun sparkle
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 halfVec = normalize(uSunDir + viewDir);
          float spec = pow(max(dot(vec3(0.0, 1.0, 0.0), halfVec), 0.0), 48.0);
          col += vec3(1.0, 0.96, 0.85) * step(0.38, spec) * 0.42;

          // Fade cleanly into atmospheric horizon
          float dist = length(vWorldPos.xz);
          float alpha = mix(0.92, 0.98, 1.0 - shallowFactor);
          float horizonFade = smoothstep(230.0, 310.0, dist);
          col = mix(col, vec3(0.74, 0.90, 0.97), horizonFade);

          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.y = waterLevel;
    this.mesh.receiveShadow = false;
  }

  public update(elapsed: number): void {
    this.uniforms.uTime.value = elapsed;
  }
}
