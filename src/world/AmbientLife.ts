import * as THREE from 'three';
import { AtmosphereState } from './dayNightCycle';

interface CloudCluster {
  group: THREE.Group;
  speed: number;
  limit: number;
}

/**
 * Adds Coastal-World-style toy clouds, drifting sakura blossom petals,
 * glowing floor beacons around landmarks, and a mystical arrival cove
 * atmosphere (rune seal, drifting low mist, and floating spirit wisps).
 */
export class AmbientLife {
  public readonly group = new THREE.Group();
  private readonly clouds: CloudCluster[] = [];
  private readonly petals: THREE.InstancedMesh;
  private readonly petalData: {
    pos: THREE.Vector3;
    fallSpeed: number;
    driftSpeed: number;
    phase: number;
    rotSpeed: THREE.Vector3;
    scale: number;
    localHero: boolean;
  }[] = [];
  private readonly fireflies: THREE.InstancedMesh;
  private readonly fireflyMat: THREE.MeshBasicMaterial;
  private readonly fireflyData: {
    center: THREE.Vector3;
    radius: number;
    phase: number;
    speed: number;
    bobAmp: number;
  }[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly beacons: THREE.Mesh[] = [];

  private skyUniforms!: {
    uSkyTop: { value: THREE.Color };
    uSkyMid: { value: THREE.Color };
    uSkyHorizon: { value: THREE.Color };
  };
  private moonMesh!: THREE.Mesh;
  private moonMat!: THREE.MeshBasicMaterial;
  private moonHalo!: THREE.Sprite;
  private sunMesh!: THREE.Mesh;
  private sunMat!: THREE.MeshBasicMaterial;
  private sunHalo!: THREE.Sprite;
  private starMat!: THREE.PointsMaterial;
  private cloudMat!: THREE.MeshStandardMaterial;

  private readonly spawnSealOuter: THREE.Mesh | null = null;
  private readonly spawnSealInner: THREE.Mesh | null = null;
  private readonly mistLayers: { mesh: THREE.Mesh; baseX: number; baseZ: number; phase: number; speed: number; baseOpacity: number }[] = [];
  private readonly wisps: THREE.InstancedMesh | null = null;
  private readonly wispData: { center: THREE.Vector3; radius: number; phase: number; speed: number; bobAmp: number }[] = [];

  constructor(landmarkPositions: [number, number, number][], spawnPos?: [number, number, number]) {
    this.buildSkyAndMoon();
    this.buildClouds();
    this.buildWaterfallMist();
    this.petals = this.buildPetals();
    this.fireflies = this.buildIslandFireflies(landmarkPositions);
    this.fireflyMat = this.fireflies.material as THREE.MeshBasicMaterial;
    this.buildLandmarkBeacons(landmarkPositions);
    if (spawnPos) {
      const origin = new THREE.Vector3(...spawnPos);
      const seals = this.buildSpawnSeal(origin);
      this.spawnSealOuter = seals.outer;
      this.spawnSealInner = seals.inner;
      this.buildSpawnMist(origin);
      this.wisps = this.buildSpiritWisps(origin);
    }
  }

  private buildSkyAndMoon(): void {
    this.skyUniforms = {
      uSkyTop: { value: new THREE.Color('#0b1838') },
      uSkyMid: { value: new THREE.Color('#173262') },
      uSkyHorizon: { value: new THREE.Color('#193660') },
    };

    const skyGeo = new THREE.SphereGeometry(420, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSkyTop;
        uniform vec3 uSkyMid;
        uniform vec3 uSkyHorizon;
        varying vec3 vLocalPos;
        void main() {
          float h = clamp(normalize(vLocalPos).y, 0.0, 1.0);
          vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.28, h));
          col = mix(col, uSkyTop, smoothstep(0.28, 0.85, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.group.add(new THREE.Mesh(skyGeo, skyMat));

    const makeHaloTex = (inner: string, mid: string) => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
      g.addColorStop(0.0, inner);
      g.addColorStop(0.42, mid);
      g.addColorStop(1.0, 'rgba(120, 160, 230, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      return new THREE.CanvasTexture(c);
    };

    // Full Moon + Halo
    const moonPos = new THREE.Vector3(-92, 118, -210);
    this.moonMat = new THREE.MeshBasicMaterial({ color: '#fff3cf', transparent: true, opacity: 1.0, fog: false });
    this.moonMesh = new THREE.Mesh(new THREE.SphereGeometry(15.5, 28, 28), this.moonMat);
    this.moonMesh.position.copy(moonPos);
    this.group.add(this.moonMesh);

    this.moonHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeHaloTex('rgba(255, 240, 195, 0.52)', 'rgba(210, 224, 255, 0.18)'),
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    this.moonHalo.position.copy(moonPos);
    this.moonHalo.scale.set(78, 78, 1);
    this.group.add(this.moonHalo);

    // Sun + Warm Corona Halo
    this.sunMat = new THREE.MeshBasicMaterial({ color: '#fff2ba', transparent: true, opacity: 0.0, fog: false });
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(13.5, 24, 24), this.sunMat);
    this.sunMesh.visible = false;
    this.group.add(this.sunMesh);

    this.sunHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeHaloTex('rgba(255, 230, 150, 0.65)', 'rgba(255, 178, 95, 0.22)'),
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    this.sunHalo.scale.set(84, 84, 1);
    this.sunHalo.visible = false;
    this.group.add(this.sunHalo);

    // Overhead twinkling starfield
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.44;
      const r = 385;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: '#dce9ff',
      size: 1.5,
      transparent: true,
      opacity: 0.82,
      fog: false,
    });
    this.group.add(new THREE.Points(starGeo, this.starMat));
  }

  public applyAtmosphere(atmo: AtmosphereState): void {
    this.skyUniforms.uSkyTop.value.copy(atmo.skyTop);
    this.skyUniforms.uSkyMid.value.copy(atmo.skyMid);
    this.skyUniforms.uSkyHorizon.value.copy(atmo.skyHorizon);

    this.cloudMat.color.copy(atmo.cloudColor);

    this.starMat.opacity = atmo.starOpacity;
    this.starMat.visible = atmo.starOpacity > 0.02;

    // Island twilight fireflies glow softly at dusk/night and rest unseen during midday
    const fireflyOp = THREE.MathUtils.clamp((atmo.nightFactor - 0.12) / 0.65, 0, 1) * 0.9;
    this.fireflyMat.opacity = fireflyOp;
    this.fireflies.visible = fireflyOp > 0.02;

    const showMoon = atmo.moonOpacity > 0.02 && atmo.moonPos.y > -25;
    this.moonMesh.visible = showMoon;
    this.moonHalo.visible = showMoon;
    if (showMoon) {
      this.moonMesh.position.copy(atmo.moonPos);
      this.moonHalo.position.copy(atmo.moonPos);
      this.moonMat.opacity = atmo.moonOpacity;
      (this.moonHalo.material as THREE.SpriteMaterial).opacity = atmo.moonOpacity;
    }

    const showSun = atmo.sunOpacity > 0.02 && atmo.sunPos.y > -18;
    this.sunMesh.visible = showSun;
    this.sunHalo.visible = showSun;
    if (showSun) {
      this.sunMesh.position.copy(atmo.sunPos);
      this.sunHalo.position.copy(atmo.sunPos);
      this.sunMat.opacity = atmo.sunOpacity;
      (this.sunHalo.material as THREE.SpriteMaterial).opacity = atmo.sunOpacity;
    }
  }

  private buildWaterfallMist(): void {
    const mistTex = this.createMistTexture();
    const spots = [
      // East Gorge Waterfall
      { x: 30.5, y: -0.6, z: 1.8, s: 15.0, op: 0.44 },
      { x: 27.8, y: -0.5, z: 4.5, s: 13.0, op: 0.36 },
      { x: 33.2, y: -0.5, z: 4.2, s: 13.0, op: 0.36 },
      { x: 30.5, y: 1.2, z: 0.6, s: 11.5, op: 0.32 },
      // North-West Garden Waterfall Splash Mist
      { x: -46.5, y: -0.6, z: -80.5, s: 13.5, op: 0.42 },
      { x: -46.5, y: 0.9, z: -80.5, s: 10.5, op: 0.30 },
      // North-East Garden Waterfall Splash Mist
      { x: 45.5, y: -0.6, z: -80.5, s: 13.5, op: 0.42 },
      { x: 45.5, y: 0.9, z: -80.5, s: 10.5, op: 0.30 },
    ];
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      const geo = new THREE.PlaneGeometry(sp.s, sp.s);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        map: mistTex,
        transparent: true,
        opacity: sp.op,
        depthWrite: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(sp.x, sp.y, sp.z);
      this.group.add(m);
      this.mistLayers.push({
        mesh: m,
        baseX: sp.x,
        baseZ: sp.z,
        phase: i * 1.1,
        speed: 0.45 + i * 0.08,
        baseOpacity: sp.op,
      });
    }
  }

  private buildClouds(): void {
    this.cloudMat = new THREE.MeshStandardMaterial({
      color: '#d8e3f5',
      roughness: 0.92,
      metalness: 0.0,
      fog: false,
    });
    const cloudMat = this.cloudMat;
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);

    const configs = [
      { x: -115, y: 66, z: -135, s: 6.2, sp: 0.9 },
      { x: -42, y: 78, z: -155, s: 4.8, sp: 0.7 },
      { x: 96, y: 68, z: -130, s: 6.8, sp: 1.1 },
      { x: 30, y: 74, z: -165, s: 4.2, sp: 0.8 },
      { x: -78, y: 62, z: 55, s: 4.6, sp: 1.0 },
    ];

    for (const cfg of configs) {
      const g = new THREE.Group();
      const offsets: [number, number, number, number, number][] = [
        [0, 0.15, 0, 1.35, 0.82],
        [1.25, -0.18, 0.15, 1.0, 0.72],
        [-1.2, -0.15, -0.1, 1.05, 0.72],
        [0.35, 0.25, 0.65, 0.85, 0.75],
      ];
      for (const [ox, oy, oz, r, sy] of offsets) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        m.position.set(ox, oy, oz);
        m.scale.set(r, r * sy, r * 0.85);
        g.add(m);
      }
      g.position.set(cfg.x, cfg.y, cfg.z);
      g.scale.setScalar(cfg.s);
      this.group.add(g);
      this.clouds.push({ group: g, speed: cfg.sp, limit: 200 });
    }
  }

  private buildPetals(): THREE.InstancedMesh {
    // Sculpted, gently cupped, heart-notched 3D sakura petal geometry with blush-to-pearl gradient
    const positions = new Float32Array([
      // Base claw (0), left cheek (1), right cheek (2), left tip lobe (3), center notch (4), right tip lobe (5), mid-cup (6)
       0.00,  0.012, -0.105,
      -0.082, 0.028, -0.015,
       0.082, 0.028, -0.015,
      -0.056, 0.008,  0.105,
       0.00, -0.006,  0.072,
       0.056, 0.008,  0.105,
       0.00, -0.014,  0.002,
    ]);
    const indices = [
      0, 6, 1,
      0, 2, 6,
      1, 6, 3,
      6, 4, 3,
      6, 2, 5,
      6, 5, 4,
    ];
    const baseCol = new THREE.Color('#ff84b5');
    const midCol = new THREE.Color('#ffc4dc');
    const tipCol = new THREE.Color('#fff1f7');
    const colArr = [baseCol, midCol, midCol, tipCol, midCol, tipCol, midCol];
    const colors = new Float32Array(colArr.length * 3);
    for (let i = 0; i < colArr.length; i++) {
      colors[i * 3] = colArr[i].r;
      colors[i * 3 + 1] = colArr[i].g;
      colors[i * 3 + 2] = colArr[i].b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.0,
      emissive: new THREE.Color('#ff8ebe'),
      emissiveIntensity: 0.24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
    });

    const totalCount = 460;
    const localHeroCount = 140; // Lush foreground petal stream drifting around the Samurai / camera!
    const mesh = new THREE.InstancedMesh(geo, mat, totalCount);
    mesh.frustumCulled = false;

    const tints = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#ffdce9'),
      new THREE.Color('#ffb8d4'),
      new THREE.Color('#fff5f9'),
    ];

    for (let i = 0; i < totalCount; i++) {
      const localHero = i < localHeroCount;
      const px = localHero ? (Math.random() - 0.5) * 32 : (Math.random() - 0.5) * 145;
      const py = localHero ? 0.6 + Math.random() * 14 : 1.5 + Math.random() * 28;
      const pz = localHero ? 78 + (Math.random() - 0.5) * 32 : -125 + Math.random() * 220;

      this.petalData.push({
        pos: new THREE.Vector3(px, py, pz),
        fallSpeed: 0.55 + Math.random() * 0.85,
        driftSpeed: 1.05 + Math.random() * 1.45,
        phase: Math.random() * Math.PI * 2,
        rotSpeed: new THREE.Vector3(
          1.1 + Math.random() * 2.1,
          0.9 + Math.random() * 1.8,
          1.3 + Math.random() * 2.2
        ),
        scale: localHero ? 0.85 + Math.random() * 0.65 : 0.95 + Math.random() * 0.85,
        localHero,
      });
      mesh.setColorAt(i, tints[i % tints.length]);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
    return mesh;
  }

  private buildIslandFireflies(landmarkPositions: [number, number, number][]): THREE.InstancedMesh {
    const count = 110;
    const geo = new THREE.IcosahedronGeometry(0.068, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;

    const warmGold = new THREE.Color('#ffd873');
    const softJade = new THREE.Color('#78ffe0');
    const sakuraPink = new THREE.Color('#ffb2d4');

    for (let i = 0; i < count; i++) {
      const anchor = landmarkPositions[i % landmarkPositions.length];
      const angle = (i * 2.39996) % (Math.PI * 2);
      const dist = 3.2 + (i % 7) * 2.45;
      const cx = anchor[0] + Math.cos(angle) * dist;
      const cz = anchor[2] + Math.sin(angle) * dist;
      const cy = anchor[1] + 0.9 + (i % 5) * 0.85;

      this.fireflyData.push({
        center: new THREE.Vector3(cx, cy, cz),
        radius: 0.8 + (i % 5) * 0.45,
        phase: i * 1.17,
        speed: 0.45 + (i % 6) * 0.16,
        bobAmp: 0.35 + (i % 4) * 0.22,
      });

      const c = i % 5 === 0 ? softJade : i % 7 === 0 ? sakuraPink : warmGold;
      mesh.setColorAt(i, c);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
    return mesh;
  }

  private buildLandmarkBeacons(positions: [number, number, number][]): void {
    const ringGeo = new THREE.RingGeometry(1.7, 2.05, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffe07d',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
    });

    for (const [x, y, z] of positions) {
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(x, y + 0.12, z);
      this.group.add(ring);
      this.beacons.push(ring);
    }
  }

  private createSealTexture(accent: string, spokes: number): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const cx = 256;
    const cy = 256;

    ctx.clearRect(0, 0, 512, 512);
    ctx.strokeStyle = accent;

    // Soft radial aura
    const grad = ctx.createRadialGradient(cx, cy, 40, cx, cy, 240);
    grad.addColorStop(0, 'rgba(72, 248, 218, 0.20)');
    grad.addColorStop(0.65, 'rgba(72, 248, 218, 0.08)');
    grad.addColorStop(1, 'rgba(72, 248, 218, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 240, 0, Math.PI * 2);
    ctx.fill();

    // Concentric dashed/solid sacred geometry circles
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2.5;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(cx, cy, 198, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 152, 0, Math.PI * 2);
    ctx.stroke();

    // Octagonal / polygonal inscribed spirit star & rune ticks
    ctx.lineWidth = 2;
    for (let i = 0; i < spokes; i++) {
      const a = (i * Math.PI * 2) / spokes;
      const b = ((i + 2) * Math.PI * 2) / spokes;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 198, cy + Math.sin(a) * 198);
      ctx.lineTo(cx + Math.cos(b) * 198, cy + Math.sin(b) * 198);
      ctx.stroke();

      // Rune glyph notch between rings
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 204, cy + Math.sin(a) * 204);
      ctx.lineTo(cx + Math.cos(a) * 222, cy + Math.sin(a) * 222);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  private buildSpawnSeal(origin: THREE.Vector3): { outer: THREE.Mesh; inner: THREE.Mesh } {
    const outerGeo = new THREE.PlaneGeometry(7.2, 7.2);
    outerGeo.rotateX(-Math.PI / 2);
    const outerMat = new THREE.MeshBasicMaterial({
      map: this.createSealTexture('#66ffe4', 8),
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const outer = new THREE.Mesh(outerGeo, outerMat);
    outer.position.set(origin.x, origin.y + 0.015, origin.z);
    this.group.add(outer);

    const innerGeo = new THREE.PlaneGeometry(4.6, 4.6);
    innerGeo.rotateX(-Math.PI / 2);
    const innerMat = new THREE.MeshBasicMaterial({
      map: this.createSealTexture('#ffe28a', 6),
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const inner = new THREE.Mesh(innerGeo, innerMat);
    inner.position.set(origin.x, origin.y + 0.025, origin.z);
    this.group.add(inner);

    return { outer, inner };
  }

  private createMistTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(128, 128, 6, 128, 128, 108);
    grad.addColorStop(0.0, 'rgba(210, 246, 255, 0.34)');
    grad.addColorStop(0.45, 'rgba(176, 232, 242, 0.16)');
    grad.addColorStop(0.80, 'rgba(165, 228, 240, 0.04)');
    grad.addColorStop(1.0, 'rgba(160, 224, 238, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  private buildSpawnMist(origin: THREE.Vector3): void {
    const mistTex = this.createMistTexture();
    const configs = [
      { dx: -5.5, dy: -0.95, dz: 3.5, s: 13.0, op: 0.42 },
      { dx: 5.5, dy: -0.90, dz: 2.5, s: 12.5, op: 0.40 },
      { dx: 0.0, dy: -0.10, dz: 4.5, s: 10.5, op: 0.30 },
      { dx: -7.5, dy: -0.45, dz: -3.5, s: 12.0, op: 0.38 },
      { dx: 7.5, dy: -0.45, dz: -4.0, s: 12.0, op: 0.38 },
      { dx: 0.0, dy: -0.25, dz: -6.5, s: 11.0, op: 0.28 },
      { dx: -4.5, dy: -0.50, dz: -13.5, s: 11.0, op: 0.32 },
      { dx: 4.5, dy: -0.50, dz: -14.5, s: 11.0, op: 0.32 },
      { dx: 0.0, dy: -0.60, dz: -20.0, s: 12.0, op: 0.24 },
      { dx: -10.0, dy: -0.95, dz: -9.0, s: 14.0, op: 0.36 },
      { dx: 10.0, dy: -0.95, dz: -9.5, s: 14.0, op: 0.36 },
      { dx: 0.0, dy: 0.15, dz: 0.2, s: 8.5, op: 0.22 },
    ];

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const geo = new THREE.PlaneGeometry(cfg.s, cfg.s);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        map: mistTex,
        transparent: true,
        opacity: cfg.op,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const bx = origin.x + cfg.dx;
      const bz = origin.z + cfg.dz;
      mesh.position.set(bx, origin.y + cfg.dy, bz);
      this.group.add(mesh);
      this.mistLayers.push({
        mesh,
        baseX: bx,
        baseZ: bz,
        phase: i * 0.85,
        speed: 0.25 + (i % 3) * 0.09,
        baseOpacity: cfg.op,
      });
    }
  }

  private buildSpiritWisps(origin: THREE.Vector3): THREE.InstancedMesh {
    const count = 36;
    const geo = new THREE.IcosahedronGeometry(0.095, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const colJade = new THREE.Color('#66ffe4');
    const colAmber = new THREE.Color('#ffd073');

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (i % 5) * 0.4;
      const isCauseway = i >= 22;
      const cx = isCauseway ? (i % 2 === 0 ? -3.4 : 3.4) : origin.x + Math.cos(angle) * (4.8 + (i % 4) * 1.4);
      const cz = isCauseway ? origin.z - 5.5 - (i - 22) * 1.25 : origin.z + Math.sin(angle) * (4.8 + (i % 4) * 1.4);
      const cy = origin.y + 0.55 + (i % 6) * 0.55;

      this.wispData.push({
        center: new THREE.Vector3(cx, cy, cz),
        radius: 0.35 + (i % 4) * 0.22,
        phase: i * 0.71,
        speed: 0.75 + (i % 5) * 0.22,
        bobAmp: 0.28 + (i % 3) * 0.14,
      });
      mesh.setColorAt(i, i % 3 === 0 ? colAmber : colJade);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
    return mesh;
  }

  public setPetalCount(count: number): void {
    this.petals.count = Math.max(60, Math.min(count, this.petalData.length));
  }

  public update(elapsed: number, dt: number, focusPos?: THREE.Vector3): void {
    const safeDt = Math.min(dt, 0.05);
    for (const c of this.clouds) {
      c.group.position.x += c.speed * safeDt;
      if (c.group.position.x > c.limit) c.group.position.x = -c.limit;
    }

    // Periodic coastal sakura wind-gust wave carrying sculpted petals gracefully across the island
    const gust = 0.65 + 0.55 * Math.sin(elapsed * 0.42) + 0.25 * Math.sin(elapsed * 1.15);
    const fx = focusPos ? focusPos.x : 0;
    const fy = focusPos ? focusPos.y : 1.0;
    const fz = focusPos ? focusPos.z : 78;

    for (let i = 0; i < this.petalData.length; i++) {
      const p = this.petalData[i];
      const sway = Math.sin(elapsed * 1.35 + p.phase);
      const lift = Math.cos(elapsed * 0.92 + p.phase * 1.4);

      p.pos.y -= (p.fallSpeed - lift * 0.22) * safeDt;
      p.pos.x += (p.driftSpeed * gust + sway * 0.85) * safeDt;
      p.pos.z += (p.driftSpeed * 0.42 * gust + lift * 0.65) * safeDt;

      if (p.localHero) {
        // Wrap hero foreground petals smoothly inside a 34m box tracking the Samurai/camera
        if (p.pos.y < fy - 1.5 || p.pos.y > fy + 16.5) p.pos.y = fy + 9.5 + Math.random() * 6.5;
        if (p.pos.x > fx + 17) p.pos.x -= 34;
        if (p.pos.x < fx - 17) p.pos.x += 34;
        if (p.pos.z > fz + 17) p.pos.z -= 34;
        if (p.pos.z < fz - 17) p.pos.z += 34;
      } else {
        if (p.pos.y < 0.2) p.pos.y = 24 + Math.random() * 7;
        if (p.pos.x > 75) p.pos.x = -75;
        if (p.pos.z > 98) p.pos.z = -125;
      }

      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(
        elapsed * p.rotSpeed.x + p.phase,
        elapsed * p.rotSpeed.y + p.phase * 0.7,
        Math.sin(elapsed * p.rotSpeed.z + p.phase) * 0.9
      );
      this.dummy.scale.setScalar(p.scale);
      this.dummy.updateMatrix();
      this.petals.setMatrixAt(i, this.dummy.matrix);
    }
    this.petals.instanceMatrix.needsUpdate = true;

    if (this.fireflies.visible) {
      for (let i = 0; i < this.fireflyData.length; i++) {
        const f = this.fireflyData[i];
        const a = elapsed * f.speed + f.phase;
        this.dummy.position.set(
          f.center.x + Math.cos(a) * f.radius,
          f.center.y + Math.sin(a * 1.45 + f.phase) * f.bobAmp,
          f.center.z + Math.sin(a * 0.85) * f.radius
        );
        const blink = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * 2.4 + f.phase * 2.1), 2.0);
        this.dummy.scale.setScalar(blink);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.fireflies.setMatrixAt(i, this.dummy.matrix);
      }
      this.fireflies.instanceMatrix.needsUpdate = true;
    }

    const pulse = 1.0 + Math.sin(elapsed * 3.0) * 0.08;
    for (const b of this.beacons) {
      b.scale.setScalar(pulse);
    }

    if (this.spawnSealOuter && this.spawnSealInner) {
      this.spawnSealOuter.rotation.y = elapsed * 0.14;
      this.spawnSealInner.rotation.y = -elapsed * 0.24;
      const sealPulse = 1.0 + Math.sin(elapsed * 1.7) * 0.025;
      this.spawnSealOuter.scale.setScalar(sealPulse);
      (this.spawnSealOuter.material as THREE.MeshBasicMaterial).opacity = 0.48 + Math.sin(elapsed * 1.7) * 0.10;
    }

    for (const m of this.mistLayers) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 1.4;
      m.mesh.position.z = m.baseZ + Math.cos(elapsed * m.speed * 0.8 + m.phase) * 1.1;
      m.mesh.rotation.y = elapsed * 0.06 * (m.phase % 2 > 1 ? 1 : -1);
      (m.mesh.material as THREE.MeshBasicMaterial).opacity =
        m.baseOpacity * (0.78 + 0.22 * Math.sin(elapsed * 0.9 + m.phase));
    }

    if (this.wisps) {
      for (let i = 0; i < this.wispData.length; i++) {
        const w = this.wispData[i];
        const a = elapsed * w.speed + w.phase;
        this.dummy.position.set(
          w.center.x + Math.cos(a) * w.radius,
          w.center.y + Math.sin(a * 1.3) * w.bobAmp,
          w.center.z + Math.sin(a) * w.radius
        );
        const s = 0.72 + 0.38 * Math.sin(elapsed * 3.1 + w.phase);
        this.dummy.scale.setScalar(s);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.wisps.setMatrixAt(i, this.dummy.matrix);
      }
      this.wisps.instanceMatrix.needsUpdate = true;
    }
  }
}
