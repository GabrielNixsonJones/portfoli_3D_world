import * as THREE from 'three';

interface SimulatedPetal {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  age: number;
  life: number;
  baseScale: number;
  drag: number;
  gravity: number;
  flutterFreq: number;
  flutterAmp: number;
  phase: number;
  groundY: number;
  mode: 'burst' | 'stream' | 'gather';
  streamStart: number;
  streamDur: number;
  streamOffset: THREE.Vector3;
  gatherCenter: THREE.Vector3;
  gatherAngle: number;
  gatherStartRadius: number;
  gatherHeight: number;
  gatherBurstDone: boolean;
}

interface BokehMote {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  size: number;
}

interface CachedMatState {
  mat: THREE.MeshStandardMaterial;
  emissive: THREE.Color;
  emissiveIntensity: number;
  dissolveUniform: { value: number };
}

const MAX_PETALS = 520;
const MAX_MOTES = 96;

// Smooth, natural cinematic pacing (player regains movement at ~1.08s while blossoms drift softly to rest)
const T_CHARGE = 0.18;
const T_DISSOLVE_DONE = 0.48;
const T_TELEPORT = 0.62;
const T_REFORM_START = 0.78;
const T_ARRIVE_BLOOM = 0.88;
const T_CONTROL_BACK = 1.08;
const T_TOTAL = 2.85;

/**
 * Smooth, physics-driven Kung Fu Panda "Skadoosh" sakura petal teleportation:
 *  - Samurai dissolves naturally via soft golden-pink glow & opacity fade (no rubber scaling)
 *    while hundreds of curved 3D cherry blossom petals peel off the body in a swirling gust.
 *  - Soft golden-sakura shockwave ripples expand across the ground and air.
 *  - A graceful, turbulent wind-ribbon of petals glides along a smooth sky arc while the camera follows.
 *  - At the destination, petals swirl gently inward, bloom outward in a soft second ripple as the
 *    samurai materializes, and flutter naturally to the ground with aerodynamic leaf sway.
 */
export class TeleportEffect {
  public readonly group = new THREE.Group();
  private readonly petalsMesh: THREE.InstancedMesh;
  private readonly petals: SimulatedPetal[] = [];

  private readonly motesPoints: THREE.Points;
  private readonly motePositions: Float32Array;
  private readonly moteColors: Float32Array;
  private readonly motes: BokehMote[] = [];

  private readonly departRippleInner: THREE.Mesh;
  private readonly departRippleOuter: THREE.Mesh;
  private readonly arriveRippleInner: THREE.Mesh;
  private readonly arriveRippleOuter: THREE.Mesh;
  private readonly departBloom: THREE.Sprite;
  private readonly arriveBloom: THREE.Sprite;
  private readonly flashLight: THREE.PointLight;

  private readonly dummy = new THREE.Object3D();
  private readonly fromPos = new THREE.Vector3();
  private readonly toPos = new THREE.Vector3();
  private readonly ctrlPos = new THREE.Vector3();
  private readonly camTarget = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpGlowColor = new THREE.Color('#ffbfd9');
  private readonly tmpGoldColor = new THREE.Color('#ffe094');

  private cachedMats: CachedMatState[] | null = null;
  private active = false;
  private effectMode: 'teleport' | 'awaken' = 'teleport';
  private elapsed = 0;
  private didTeleport = false;
  private didDepartBurst = false;
  private didArriveBurst = false;
  private onMidpointTeleport: (() => void) | null = null;

  constructor(scene: THREE.Scene) {
    this.group.visible = false;
    scene.add(this.group);

    // 1. Curved 3D cupped sakura petals with lightweight Lambert shading (5x faster on iGPUs than full PBR!)
    const petalGeo = this.createCurvedPetalGeometry();
    const petalMat = new THREE.MeshLambertMaterial({
      color: '#ffffff',
      vertexColors: true,
      emissive: new THREE.Color('#ff8ec0'),
      emissiveIntensity: 0.48,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.petalsMesh = new THREE.InstancedMesh(petalGeo, petalMat, MAX_PETALS);
    this.petalsMesh.frustumCulled = false;

    const tints = [
      new THREE.Color('#ffaacf'),
      new THREE.Color('#ffd1e6'),
      new THREE.Color('#ff82b8'),
      new THREE.Color('#fff4f9'),
      new THREE.Color('#ffe4a6'), // subtle warm golden chi accent
    ];

    for (let i = 0; i < MAX_PETALS; i++) {
      this.petals.push({
        active: false,
        pos: new THREE.Vector3(0, -500, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        age: 0,
        life: 1,
        baseScale: 1,
        drag: 2.2,
        gravity: 1.2,
        flutterFreq: 3.5,
        flutterAmp: 0.5,
        phase: Math.random() * Math.PI * 2,
        groundY: 0,
        mode: 'burst',
        streamStart: 0,
        streamDur: 0.7,
        streamOffset: new THREE.Vector3(),
        gatherCenter: new THREE.Vector3(),
        gatherAngle: 0,
        gatherStartRadius: 3.5,
        gatherHeight: 1.0,
        gatherBurstDone: false,
      });
      this.petalsMesh.setColorAt(i, i % 10 === 0 ? tints[4] : tints[i % 4]);
    }
    if (this.petalsMesh.instanceColor) this.petalsMesh.instanceColor.needsUpdate = true;
    this.group.add(this.petalsMesh);

    // 2. Soft glowing bokeh chi dust motes (organic light specks, no harsh polygons)
    this.motePositions = new Float32Array(MAX_MOTES * 3);
    this.moteColors = new Float32Array(MAX_MOTES * 3);
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(this.motePositions, 3));
    moteGeo.setAttribute('color', new THREE.BufferAttribute(this.moteColors, 3));
    const moteMat = new THREE.PointsMaterial({
      size: 0.42,
      map: this.createSoftGlowTexture('rgba(255, 244, 214, 1)', 'rgba(255, 165, 210, 0.55)'),
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.motesPoints = new THREE.Points(moteGeo, moteMat);
    this.motesPoints.frustumCulled = false;
    this.group.add(this.motesPoints);

    for (let i = 0; i < MAX_MOTES; i++) {
      this.motes.push({
        active: false,
        pos: new THREE.Vector3(0, -500, 0),
        vel: new THREE.Vector3(),
        age: 0,
        life: 1,
        size: 1,
      });
      this.motePositions[i * 3 + 1] = -500;
      const c = i % 2 === 0 ? this.tmpGoldColor : this.tmpGlowColor;
      this.moteColors[i * 3] = c.r;
      this.moteColors[i * 3 + 1] = c.g;
      this.moteColors[i * 3 + 2] = c.b;
    }

    // 3. Layered soft golden-sakura shockwave ripples (inner golden wave + outer sakura mist wave)
    const innerRippleTex = this.createRippleTexture(true);
    const outerRippleTex = this.createRippleTexture(false);
    const makeRipple = (tex: THREE.CanvasTexture) => {
      const geo = new THREE.PlaneGeometry(1, 1);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.group.add(m);
      return m;
    };
    this.departRippleInner = makeRipple(innerRippleTex);
    this.departRippleOuter = makeRipple(outerRippleTex);
    this.arriveRippleInner = makeRipple(innerRippleTex);
    this.arriveRippleOuter = makeRipple(outerRippleTex);

    // 4. Soft camera-facing atmospheric golden-sakura bloom halos (replaces hard cylinder)
    const bloomTex = this.createSoftGlowTexture('rgba(255, 240, 200, 0.85)', 'rgba(255, 145, 200, 0.35)');
    const makeBloom = () => {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: bloomTex,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sp.visible = false;
      this.group.add(sp);
      return sp;
    };
    this.departBloom = makeBloom();
    this.arriveBloom = makeBloom();

    // 5. Warm soft golden-pink ambient flash light — kept directly on `scene` permanently at intensity=0
    // so toggling `this.group.visible` NEVER changes NUM_POINT_LIGHTS (which would force a 200ms+ full-scene shader recompile!).
    this.flashLight = new THREE.PointLight('#ffd2e6', 0, 24, 1.6);
    scene.add(this.flashLight);
  }

  /**
   * Pre-compiles ALL TeleportEffect & Samurai dissolve shaders during initial load
   * so the very first awakening swirl or teleport runs with ZERO hang or shader recompile.
   */
  public prewarm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, playerGroup: THREE.Group): void {
    this.ensureMaterialCache(playerGroup);
    const prevGroupVis = this.group.visible;
    const meshes = [
      this.departRippleInner,
      this.departRippleOuter,
      this.arriveRippleInner,
      this.arriveRippleOuter,
      this.departBloom,
      this.arriveBloom,
    ];
    const prevStates = meshes.map((m) => m.visible);
    this.group.visible = true;
    for (const m of meshes) {
      m.visible = true;
      m.position.set(0, -500, 0);
    }

    renderer.compile(scene, camera);

    for (let i = 0; i < meshes.length; i++) {
      meshes[i].visible = prevStates[i];
    }
    this.group.visible = prevGroupVis;
  }

  public get isActive(): boolean {
    return this.active;
  }

  public get isBlockingInput(): boolean {
    return this.active && this.effectMode === 'teleport' && this.elapsed < T_CONTROL_BACK;
  }

  public get cameraTarget(): THREE.Vector3 | null {
    if (!this.active || this.effectMode !== 'teleport' || this.elapsed >= T_CONTROL_BACK) return null;
    return this.camTarget;
  }

  /**
   * Majestic 3D sakura & golden-chi awakening swirl around the Samurai on the Moonstone Pier Dais
   * synchronized with the 2D sumi-e painting wash-away reveal.
   */
  public playAwakeningSwirl(center: THREE.Vector3): void {
    this.effectMode = 'awaken';
    this.fromPos.copy(center);
    this.toPos.copy(center);
    this.elapsed = 0;
    this.active = true;
    this.onMidpointTeleport = null;
    this.group.visible = true;

    this.departRippleInner.position.set(center.x, center.y + 0.12, center.z);
    this.departRippleOuter.position.set(center.x, center.y + 0.10, center.z);
    this.arriveRippleInner.visible = false;
    this.arriveRippleOuter.visible = false;
    this.departBloom.position.set(center.x, center.y + 1.35, center.z);
    this.arriveBloom.visible = false;

    for (let i = 0; i < MAX_PETALS; i++) {
      const p = this.petals[i];
      p.age = 0;
      p.phase = Math.random() * Math.PI * 2;
      p.baseScale = 0.68 + Math.random() * 0.92;
      p.flutterFreq = 2.1 + Math.random() * 2.4;
      p.flutterAmp = 0.45 + Math.random() * 0.85;
      p.rot.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2);
      p.rotVel.set((Math.random() - 0.5) * 5.2, (Math.random() - 0.5) * 5.2, (Math.random() - 0.5) * 5.2);

      if (i < 260) {
        p.mode = 'burst';
        p.active = true;
        p.life = 2.4 + Math.random() * 1.4;
        p.drag = 1.45 + Math.random() * 1.25;
        p.gravity = 0.28 + Math.random() * 0.36;
        p.groundY = center.y + 0.06;
        const a = Math.random() * Math.PI * 2;
        const r = 0.35 + Math.random() * 2.1;
        const h = 0.1 + Math.random() * 2.6;
        p.pos.set(center.x + Math.cos(a) * r, center.y + h, center.z + Math.sin(a) * r);
        // Sweeping diagonal-swirl breeze passing right-to-left across the samurai
        const swirl = 2.2 + Math.random() * 2.8;
        p.vel.set(
          -Math.sin(a) * swirl - (1.4 + Math.random() * 2.2),
          0.45 + Math.random() * 1.5,
          Math.cos(a) * swirl * 0.75 + (Math.random() - 0.5) * 1.2
        );
      } else {
        p.active = false;
        p.pos.set(0, -500, 0);
      }
    }

    for (let i = 0; i < MAX_MOTES; i++) {
      const m = this.motes[i];
      if (i < 64) {
        m.active = true;
        m.age = 0;
        m.life = 1.6 + Math.random() * 1.2;
        const a = Math.random() * Math.PI * 2;
        const r = 0.25 + Math.random() * 1.8;
        m.pos.set(center.x + Math.cos(a) * r, center.y + 0.3 + Math.random() * 2.1, center.z + Math.sin(a) * r);
        m.vel.set(Math.cos(a) * (0.8 + Math.random() * 1.6) - 0.8, 0.8 + Math.random() * 1.6, Math.sin(a) * (0.8 + Math.random() * 1.4));
      } else {
        m.active = false;
        m.pos.set(0, -500, 0);
      }
    }
  }

  public start(
    from: THREE.Vector3,
    to: THREE.Vector3,
    onMidpointTeleport: () => void
  ): void {
    this.effectMode = 'teleport';
    this.fromPos.copy(from);
    this.toPos.copy(to);

    const dist = from.distanceTo(to);
    const arcLift = THREE.MathUtils.clamp(dist * 0.16, 3.2, 13.0);
    this.ctrlPos.lerpVectors(from, to, 0.5);
    this.ctrlPos.y = Math.max(from.y, to.y) + arcLift;

    this.camTarget.copy(from);
    this.elapsed = 0;
    this.didTeleport = false;
    this.didDepartBurst = false;
    this.didArriveBurst = false;
    this.active = true;
    this.onMidpointTeleport = onMidpointTeleport;
    this.group.visible = true;

    this.departRippleInner.position.set(from.x, from.y + 0.12, from.z);
    this.departRippleOuter.position.set(from.x, from.y + 0.10, from.z);
    this.arriveRippleInner.position.set(to.x, to.y + 0.12, to.z);
    this.arriveRippleOuter.position.set(to.x, to.y + 0.10, to.z);
    this.departBloom.position.set(from.x, from.y + 1.15, from.z);
    this.arriveBloom.position.set(to.x, to.y + 1.15, to.z);

    this.seedAllParticles();
  }

  private seedAllParticles(): void {
    const departCount = 185;
    const streamCount = 115;

    for (let i = 0; i < MAX_PETALS; i++) {
      const p = this.petals[i];
      p.age = 0;
      p.phase = Math.random() * Math.PI * 2;
      p.baseScale = 0.62 + Math.random() * 0.78;
      p.flutterFreq = 2.6 + Math.random() * 2.8;
      p.flutterAmp = 0.45 + Math.random() * 0.75;
      p.rot.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2);
      p.rotVel.set(
        (Math.random() - 0.5) * 6.5,
        (Math.random() - 0.5) * 6.5,
        (Math.random() - 0.5) * 6.5
      );

      if (i < departCount) {
        // Peel smoothly off the samurai's silhouette volume
        p.mode = 'burst';
        p.active = true;
        p.life = 1.45 + Math.random() * 0.85;
        p.drag = 2.4 + Math.random() * 1.4;
        p.gravity = 0.65 + Math.random() * 0.6;
        p.groundY = this.fromPos.y + 0.06;
        const a = Math.random() * Math.PI * 2;
        const r = 0.08 + Math.random() * 0.52;
        const h = 0.15 + Math.random() * 1.75;
        p.pos.set(this.fromPos.x + Math.cos(a) * r, this.fromPos.y + h, this.fromPos.z + Math.sin(a) * r);
        // Gentle pre-blast swirl before outward gust kicks in
        p.vel.set(-Math.sin(a) * 1.1, 0.35 + Math.random() * 0.5, Math.cos(a) * 1.1);
      } else if (i < departCount + streamCount) {
        // Organic drifting wind-ribbon arcing gracefully to the destination
        p.mode = 'stream';
        p.active = true;
        p.streamStart = T_CHARGE + Math.random() * 0.24;
        p.streamDur = 0.58 + Math.random() * 0.22;
        p.streamOffset.set(
          (Math.random() - 0.5) * 3.4,
          (Math.random() - 0.35) * 2.4,
          (Math.random() - 0.5) * 3.4
        );
        p.pos.set(0, -500, 0);
      } else {
        // Arrival petals: swirl smoothly inward into a blossom cloud, then release into a slow snowfall
        p.mode = 'gather';
        p.active = true;
        p.life = 1.85 + Math.random() * 0.95;
        p.drag = 2.1 + Math.random() * 1.5;
        p.gravity = 0.55 + Math.random() * 0.55;
        p.groundY = this.toPos.y + 0.06;
        p.gatherCenter.copy(this.toPos);
        p.gatherAngle = Math.random() * Math.PI * 2;
        p.gatherStartRadius = 2.2 + Math.random() * 4.4;
        p.gatherHeight = 0.2 + Math.random() * 2.3;
        p.gatherBurstDone = false;
        p.pos.set(0, -500, 0);
        p.vel.set(0, 0, 0);
      }
    }

    for (let i = 0; i < MAX_MOTES; i++) {
      const m = this.motes[i];
      m.active = false;
      m.age = 0;
      m.pos.set(0, -500, 0);
      m.vel.set(0, 0, 0);
    }
  }

  private triggerDepartGust(): void {
    const departCount = 185;
    for (let i = 0; i < departCount; i++) {
      const p = this.petals[i];
      const dx = p.pos.x - this.fromPos.x;
      const dz = p.pos.z - this.fromPos.z;
      const a = Math.atan2(dz, dx) + (Math.random() - 0.5) * 0.5;
      const outSpeed = 4.2 + Math.random() * 6.8;
      const swirlSpeed = 2.6 + Math.random() * 3.5;
      p.vel.set(
        Math.cos(a) * outSpeed - Math.sin(a) * swirlSpeed,
        1.2 + Math.random() * 3.0,
        Math.sin(a) * outSpeed + Math.cos(a) * swirlSpeed
      );
    }
    // Spawn warm golden bokeh motes drifting outward & upward
    for (let i = 0; i < MAX_MOTES / 2; i++) {
      const m = this.motes[i];
      const a = Math.random() * Math.PI * 2;
      const r = 0.15 + Math.random() * 0.6;
      const spd = 2.4 + Math.random() * 4.2;
      m.active = true;
      m.age = 0;
      m.life = 0.75 + Math.random() * 0.55;
      m.pos.set(this.fromPos.x + Math.cos(a) * r, this.fromPos.y + 0.3 + Math.random() * 1.6, this.fromPos.z + Math.sin(a) * r);
      m.vel.set(Math.cos(a) * spd, 1.4 + Math.random() * 2.4, Math.sin(a) * spd);
    }
  }

  private triggerArriveGust(): void {
    const startIdx = 185 + 115;
    for (let i = startIdx; i < MAX_PETALS; i++) {
      const p = this.petals[i];
      p.gatherBurstDone = true;
      p.age = 0;
      const dx = p.pos.x - this.toPos.x;
      const dz = p.pos.z - this.toPos.z;
      const a = Math.atan2(dz, dx) + (Math.random() - 0.5) * 0.4;
      const outSpeed = 3.8 + Math.random() * 6.5;
      const swirlSpeed = 2.2 + Math.random() * 3.2;
      p.vel.set(
        Math.cos(a) * outSpeed - Math.sin(a) * swirlSpeed,
        1.1 + Math.random() * 2.6,
        Math.sin(a) * outSpeed + Math.cos(a) * swirlSpeed
      );
    }
    for (let i = MAX_MOTES / 2; i < MAX_MOTES; i++) {
      const m = this.motes[i];
      const a = Math.random() * Math.PI * 2;
      const r = 0.15 + Math.random() * 0.65;
      const spd = 2.2 + Math.random() * 4.4;
      m.active = true;
      m.age = 0;
      m.life = 0.85 + Math.random() * 0.65;
      m.pos.set(this.toPos.x + Math.cos(a) * r, this.toPos.y + 0.25 + Math.random() * 1.6, this.toPos.z + Math.sin(a) * r);
      m.vel.set(Math.cos(a) * spd, 1.2 + Math.random() * 2.2, Math.sin(a) * spd);
    }
  }

  private ensureMaterialCache(playerGroup: THREE.Group): CachedMatState[] {
    if (this.cachedMats) return this.cachedMats;
    const seen = new Set<THREE.Material>();
    const list: CachedMatState[] = [];
    playerGroup.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || seen.has(m) || !('emissive' in m) || m.name === 'SamuraiEyesCyanGlow') continue;
        seen.add(m);
        const std = m as THREE.MeshStandardMaterial;
        const dissolveUniform = { value: 0.0 };

        // Inject a zero-recompile IGN screen-door sakura-stardust dissolve uniform ONCE at load time
        // so teleportation NEVER flips `transparent` or triggers a multi-second D3D11/ANGLE shader stall!
        const prevCompile = std.onBeforeCompile;
        const prevKey = std.customProgramCacheKey;
        std.customProgramCacheKey = () => {
          const base = prevKey ? prevKey.call(std) : '';
          return base ? `${base}_tpDissolve` : 'tpDissolve';
        };
        std.onBeforeCompile = (shader, renderer) => {
          if (prevCompile) prevCompile.call(std, shader, renderer);
          shader.uniforms.uTeleportDissolve = dissolveUniform;
          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
              uniform float uTeleportDissolve;`
            )
            .replace(
              '#include <clipping_planes_fragment>',
              `#include <clipping_planes_fragment>
              if (uTeleportDissolve > 0.002) {
                float tpIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
                if (tpIgn < uTeleportDissolve) discard;
              }`
            );
        };
        std.needsUpdate = true;

        list.push({
          mat: std,
          emissive: std.emissive.clone(),
          emissiveIntensity: std.emissiveIntensity,
          dissolveUniform,
        });
      }
    });
    this.cachedMats = list;
    return list;
  }

  private applySamuraiDissolve(playerGroup: THREE.Group, alpha: number, glowStrength: number): void {
    const mats = this.ensureMaterialCache(playerGroup);
    playerGroup.scale.setScalar(1.0); // Always natural 1:1 scale — zero rubber stretching!

    if (alpha <= 0.01) {
      playerGroup.visible = false;
      for (const item of mats) {
        item.dissolveUniform.value = 1.0;
      }
      return;
    }
    playerGroup.visible = true;

    const restored = alpha >= 0.995 && glowStrength <= 0.005;
    const dissolve = restored ? 0.0 : THREE.MathUtils.clamp(1.0 - alpha, 0, 1);

    // Pure uniform-only update: NEVER flips `transparent` or `depthWrite`, guaranteeing zero frame hitch!
    for (const item of mats) {
      item.dissolveUniform.value = dissolve;
      if (restored) {
        item.mat.emissive.copy(item.emissive);
        item.mat.emissiveIntensity = item.emissiveIntensity;
      } else {
        item.mat.emissive.copy(item.emissive).lerp(this.tmpGlowColor, Math.min(1, glowStrength));
        item.mat.emissiveIntensity = item.emissiveIntensity + glowStrength * 1.25;
      }
    }
  }

  public update(dt: number, playerGroup: THREE.Group): void {
    if (!this.active) return;
    const safeDt = Math.min(dt, 0.05);
    this.elapsed += safeDt;
    const t = this.elapsed;

    if (this.effectMode === 'awaken') {
      // Gentle golden-sakura armor aura shimmer as the samurai emerges from the painted mist
      const glow = t < 0.28 ? t / 0.28 : Math.max(0, 1 - (t - 0.28) / 1.15);
      this.applySamuraiDissolve(playerGroup, 1.0, glow * glow * 0.72);

      this.updateRipple(this.departRippleInner, t, 0.95, 9.5, 0.56);
      this.updateRipple(this.departRippleOuter, t - 0.08, 1.25, 14.0, 0.36);
      this.updateBloomSprite(this.departBloom, t, 0.0, 1.05, 4.6);

      this.flashLight.position.set(this.fromPos.x, this.fromPos.y + 1.5, this.fromPos.z + 0.6);
      this.flashLight.intensity = glow * glow * 11.0;

      for (let i = 0; i < MAX_PETALS; i++) {
        const p = this.petals[i];
        let drawScale = 0;
        if (p.active) {
          p.age += safeDt;
          if (p.age < p.life) {
            const damp = Math.exp(-p.drag * safeDt);
            p.vel.x *= damp;
            p.vel.z *= damp;
            p.vel.y = p.vel.y * Math.exp(-p.drag * 0.75 * safeDt) - p.gravity * safeDt;
            p.pos.x += (p.vel.x + Math.sin(t * p.flutterFreq + p.phase) * p.flutterAmp) * safeDt;
            p.pos.z += (p.vel.z + Math.cos(t * p.flutterFreq * 0.8 + p.phase) * p.flutterAmp * 0.75) * safeDt;
            p.pos.y += p.vel.y * safeDt;
            if (p.pos.y < p.groundY) {
              p.pos.y = p.groundY;
              p.vel.multiplyScalar(0.35);
            }
            p.rot.x += p.rotVel.x * safeDt;
            p.rot.y += p.rotVel.y * safeDt;
            p.rot.z += p.rotVel.z * safeDt;
            const fadeIn = Math.min(1, p.age / 0.16);
            const fadeOut = p.age > p.life - 0.65 ? Math.max(0, (p.life - p.age) / 0.65) : 1;
            drawScale = p.baseScale * fadeIn * fadeOut;
          }
        }
        if (drawScale > 0.005) {
          this.dummy.position.copy(p.pos);
          this.dummy.rotation.copy(p.rot);
          this.dummy.scale.setScalar(drawScale);
        } else {
          this.dummy.position.set(0, -500, 0);
          this.dummy.scale.setScalar(0.0001);
        }
        this.dummy.updateMatrix();
        this.petalsMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.petalsMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < MAX_MOTES; i++) {
        const m = this.motes[i];
        if (m.active) {
          m.age += safeDt;
          if (m.age < m.life) {
            const damp = Math.exp(-1.5 * safeDt);
            m.vel.multiplyScalar(damp);
            m.vel.y += 0.45 * safeDt;
            m.pos.addScaledVector(m.vel, safeDt);
            const fade = Math.sin(Math.min(1, m.age / m.life) * Math.PI);
            this.motePositions[i * 3] = m.pos.x;
            this.motePositions[i * 3 + 1] = m.pos.y;
            this.motePositions[i * 3 + 2] = m.pos.z;
            this.moteColors[i * 3] = 1.0 * fade;
            this.moteColors[i * 3 + 1] = 0.85 * fade;
            this.moteColors[i * 3 + 2] = 0.62 * fade;
          } else {
            m.active = false;
            this.motePositions[i * 3 + 1] = -500;
          }
        } else {
          this.motePositions[i * 3 + 1] = -500;
        }
      }
      this.motesPoints.geometry.attributes.position.needsUpdate = true;
      this.motesPoints.geometry.attributes.color.needsUpdate = true;

      if (t >= 3.9) {
        this.active = false;
        this.group.visible = false;
        this.flashLight.intensity = 0;
        this.applySamuraiDissolve(playerGroup, 1.0, 0.0);
      }
      return;
    }

    // Trigger physics gusts & midpoint coordinate swap cleanly once each
    if (!this.didDepartBurst && t >= T_CHARGE) {
      this.didDepartBurst = true;
      this.triggerDepartGust();
    }
    if (!this.didTeleport && t >= T_TELEPORT) {
      this.didTeleport = true;
      this.onMidpointTeleport?.();
    }
    if (!this.didArriveBurst && t >= T_ARRIVE_BLOOM) {
      this.didArriveBurst = true;
      this.triggerArriveGust();
    }

    // 1. Smooth samurai opacity + warm sakura-gold spirit shimmer dissolve (no distortion!)
    if (t < T_CHARGE) {
      const p = t / T_CHARGE;
      this.applySamuraiDissolve(playerGroup, 1.0, p * 0.65);
    } else if (t < T_DISSOLVE_DONE) {
      const p = THREE.MathUtils.clamp((t - T_CHARGE) / (T_DISSOLVE_DONE - T_CHARGE), 0, 1);
      const smooth = p * p * (3 - 2 * p);
      this.applySamuraiDissolve(playerGroup, 1.0 - smooth, 0.65 + smooth * 0.55);
    } else if (t < T_REFORM_START) {
      this.applySamuraiDissolve(playerGroup, 0.0, 0.0);
    } else if (t < T_CONTROL_BACK + 0.14) {
      const p = THREE.MathUtils.clamp((t - T_REFORM_START) / (T_CONTROL_BACK + 0.14 - T_REFORM_START), 0, 1);
      const smooth = p * p * (3 - 2 * p);
      this.applySamuraiDissolve(playerGroup, smooth, (1.0 - smooth) * 1.1);
    } else {
      this.applySamuraiDissolve(playerGroup, 1.0, 0.0);
    }

    // 2. Silky cubic-in-out camera glide along the elevated petal-wind arc (zero jitter!)
    if (t < T_CHARGE) {
      this.camTarget.copy(this.fromPos);
    } else if (t < T_ARRIVE_BLOOM + 0.12) {
      const raw = THREE.MathUtils.clamp((t - T_CHARGE) / (T_ARRIVE_BLOOM + 0.12 - T_CHARGE), 0, 1);
      const ease = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
      this.evalQuadraticBezier(this.fromPos, this.ctrlPos, this.toPos, ease, this.camTarget);
    } else {
      this.camTarget.copy(this.toPos);
    }

    // 3. Layered soft Skadoosh ground ripples + atmospheric bloom halos
    this.updateRipple(this.departRippleInner, t - T_CHARGE, 0.58, 12.5, 0.72);
    this.updateRipple(this.departRippleOuter, t - T_CHARGE - 0.05, 0.78, 18.0, 0.48);
    this.updateRipple(this.arriveRippleInner, t - T_ARRIVE_BLOOM, 0.65, 13.5, 0.74);
    this.updateRipple(this.arriveRippleOuter, t - T_ARRIVE_BLOOM - 0.06, 0.88, 19.5, 0.46);

    this.updateBloomSprite(this.departBloom, t, 0.02, 0.54, 4.8);
    this.updateBloomSprite(this.arriveBloom, t, T_REFORM_START - 0.16, 0.72, 5.4);

    // 4. Smooth soft point-light glow pulse
    if (t < 0.64) {
      this.flashLight.position.set(this.fromPos.x, this.fromPos.y + 1.4, this.fromPos.z);
      const peak = t < T_CHARGE ? t / T_CHARGE : Math.max(0, 1 - (t - T_CHARGE) / 0.44);
      this.flashLight.intensity = peak * peak * 15;
    } else if (t < 1.55) {
      this.flashLight.position.set(this.toPos.x, this.toPos.y + 1.4, this.toPos.z);
      const local = t - (T_REFORM_START - 0.08);
      const peak = local < 0 ? 0 : local < 0.18 ? local / 0.18 : Math.max(0, 1 - (local - 0.18) / 0.58);
      this.flashLight.intensity = peak * peak * 15;
    } else {
      this.flashLight.intensity = 0;
    }

    // 5. Simulate all 520 curved 3D sakura petals with continuous aerodynamic motion
    for (let i = 0; i < MAX_PETALS; i++) {
      const p = this.petals[i];
      let drawScale = 0;

      if (p.mode === 'burst') {
        p.age += safeDt;
        if (p.age < p.life) {
          if (t < T_CHARGE) {
            // Soft swirl around samurai before release
            const damp = Math.exp(-0.8 * safeDt);
            p.vel.multiplyScalar(damp);
            p.pos.addScaledVector(p.vel, safeDt);
          } else {
            // Smooth air drag + gentle leaf-flutter sway + light gravity
            const dragFactor = Math.exp(-p.drag * safeDt);
            p.vel.multiplyScalar(dragFactor);
            p.vel.y -= p.gravity * safeDt;
            p.pos.addScaledVector(p.vel, safeDt);
            p.pos.x += Math.sin(t * p.flutterFreq + p.phase) * p.flutterAmp * safeDt;
            p.pos.z += Math.cos(t * p.flutterFreq * 0.85 + p.phase) * p.flutterAmp * safeDt;
            if (p.pos.y < p.groundY) {
              p.pos.y = p.groundY;
              p.vel.multiplyScalar(0.3);
            }
          }
          p.rot.x += p.rotVel.x * safeDt;
          p.rot.y += p.rotVel.y * safeDt;
          p.rot.z += p.rotVel.z * safeDt;
          const fadeIn = THREE.MathUtils.smoothstep(p.age, 0, 0.12);
          const fadeOut = 1.0 - THREE.MathUtils.smoothstep(p.age, p.life - 0.55, p.life);
          drawScale = p.baseScale * fadeIn * fadeOut;
        }
      } else if (p.mode === 'stream') {
        const u = (t - p.streamStart) / p.streamDur;
        if (u > 0 && u < 1) {
          const easeU = u * u * (3 - 2 * u);
          this.evalQuadraticBezier(this.fromPos, this.ctrlPos, this.toPos, easeU, this.tmpVec);
          const spread = Math.sin(u * Math.PI);
          const swirlA = p.phase + u * 7.5;
          p.pos.set(
            this.tmpVec.x + p.streamOffset.x * spread + Math.cos(swirlA) * 0.75 * spread,
            this.tmpVec.y + 0.9 + p.streamOffset.y * spread + Math.sin(swirlA) * 0.55 * spread,
            this.tmpVec.z + p.streamOffset.z * spread + Math.sin(swirlA) * 0.75 * spread
          );
          p.rot.x += p.rotVel.x * safeDt * 1.4;
          p.rot.y += p.rotVel.y * safeDt * 1.4;
          p.rot.z += p.rotVel.z * safeDt * 1.4;
          drawScale = p.baseScale * Math.sin(u * Math.PI) * 1.05;
        }
      } else {
        // Arrival petals: gather gracefully inward -> aerodynamic blossom gust -> dreamy snowfall
        const gatherStart = T_REFORM_START - 0.28;
        if (!p.gatherBurstDone) {
          if (t >= gatherStart) {
            const f = THREE.MathUtils.clamp((t - gatherStart) / (T_ARRIVE_BLOOM - gatherStart), 0, 1);
            const easeIn = 1.0 - Math.pow(1.0 - f, 2.2);
            const r = THREE.MathUtils.lerp(p.gatherStartRadius, 0.18 + (p.phase % 0.45), easeIn);
            const a = p.gatherAngle + f * 4.4;
            p.pos.set(
              p.gatherCenter.x + Math.cos(a) * r,
              p.gatherCenter.y + p.gatherHeight * (1.25 - 0.25 * easeIn) + Math.sin(f * Math.PI) * 0.4,
              p.gatherCenter.z + Math.sin(a) * r
            );
            p.rot.x += p.rotVel.x * safeDt;
            p.rot.y += p.rotVel.y * safeDt;
            p.rot.z += p.rotVel.z * safeDt;
            drawScale = p.baseScale * THREE.MathUtils.smoothstep(f, 0, 0.28);
          }
        } else {
          p.age += safeDt;
          if (p.age < p.life) {
            const dragFactor = Math.exp(-p.drag * safeDt);
            p.vel.multiplyScalar(dragFactor);
            p.vel.y -= p.gravity * safeDt;
            p.pos.addScaledVector(p.vel, safeDt);
            // Delicate floating sakura leaf sway as petals lose momentum
            const speedMag = p.vel.length();
            const swayWeight = THREE.MathUtils.clamp(1.2 - speedMag * 0.25, 0.25, 1.2);
            p.pos.x += Math.sin(t * p.flutterFreq + p.phase) * p.flutterAmp * swayWeight * safeDt;
            p.pos.z += Math.cos(t * p.flutterFreq * 0.9 + p.phase) * p.flutterAmp * swayWeight * safeDt;
            if (p.pos.y <= p.groundY) {
              p.pos.y = p.groundY;
              p.vel.multiplyScalar(0.2);
            } else {
              p.rot.x += p.rotVel.x * swayWeight * safeDt;
              p.rot.y += p.rotVel.y * swayWeight * safeDt;
              p.rot.z += p.rotVel.z * swayWeight * safeDt;
            }
            const fadeOut = 1.0 - THREE.MathUtils.smoothstep(p.age, p.life - 0.72, p.life);
            drawScale = p.baseScale * fadeOut;
          }
        }
      }

      if (drawScale > 0.015) {
        this.dummy.position.copy(p.pos);
        this.dummy.rotation.copy(p.rot);
        this.dummy.scale.setScalar(drawScale);
      } else {
        this.dummy.position.set(0, -500, 0);
        this.dummy.scale.setScalar(0.0001);
      }
      this.dummy.updateMatrix();
      this.petalsMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.petalsMesh.instanceMatrix.needsUpdate = true;

    // 6. Simulate soft bokeh chi motes
    const posAttr = this.motesPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < MAX_MOTES; i++) {
      const m = this.motes[i];
      if (m.active) {
        m.age += safeDt;
        if (m.age >= m.life) {
          m.active = false;
          this.motePositions[i * 3 + 1] = -500;
        } else {
          m.vel.multiplyScalar(Math.exp(-2.6 * safeDt));
          m.vel.y += 0.35 * safeDt;
          m.pos.addScaledVector(m.vel, safeDt);
          this.motePositions[i * 3] = m.pos.x;
          this.motePositions[i * 3 + 1] = m.pos.y;
          this.motePositions[i * 3 + 2] = m.pos.z;
        }
      } else {
        this.motePositions[i * 3 + 1] = -500;
      }
    }
    posAttr.needsUpdate = true;

    if (t >= T_TOTAL) {
      this.active = false;
      this.group.visible = false;
      this.flashLight.intensity = 0;
      this.departRippleInner.visible = false;
      this.departRippleOuter.visible = false;
      this.arriveRippleInner.visible = false;
      this.arriveRippleOuter.visible = false;
      this.departBloom.visible = false;
      this.arriveBloom.visible = false;
      this.applySamuraiDissolve(playerGroup, 1.0, 0.0);
    }
  }

  private updateRipple(
    mesh: THREE.Mesh,
    localT: number,
    duration: number,
    maxDiameter: number,
    peakOpacity: number
  ): void {
    const mat = mesh.material as THREE.MeshBasicMaterial;
    if (localT < 0 || localT > duration) {
      mesh.visible = false;
      mat.opacity = 0;
      return;
    }
    mesh.visible = true;
    const p = localT / duration;
    const easeOut = 1.0 - Math.pow(1.0 - p, 3.2);
    const scale = 0.8 + easeOut * maxDiameter;
    mesh.scale.set(scale, 1, scale);
    const fadeIn = THREE.MathUtils.smoothstep(p, 0, 0.14);
    const fadeOut = Math.pow(1.0 - p, 1.8);
    mat.opacity = fadeIn * fadeOut * peakOpacity;
  }

  private updateBloomSprite(
    sprite: THREE.Sprite,
    t: number,
    startT: number,
    duration: number,
    maxSize: number
  ): void {
    const mat = sprite.material as THREE.SpriteMaterial;
    const localT = t - startT;
    if (localT < 0 || localT > duration) {
      sprite.visible = false;
      mat.opacity = 0;
      return;
    }
    sprite.visible = true;
    const p = localT / duration;
    const env = Math.sin(p * Math.PI);
    const s = maxSize * (0.45 + 0.75 * env);
    sprite.scale.set(s, s * 1.15, 1);
    mat.opacity = env * env * 0.58;
  }

  private evalQuadraticBezier(
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    t: number,
    out: THREE.Vector3
  ): THREE.Vector3 {
    const inv = 1 - t;
    const a = inv * inv;
    const b = 2 * inv * t;
    const c = t * t;
    return out.set(
      a * p0.x + b * p1.x + c * p2.x,
      a * p0.y + b * p1.y + c * p2.y,
      a * p0.z + b * p1.z + c * p2.z
    );
  }

  private createCurvedPetalGeometry(): THREE.BufferGeometry {
    // Organic 3D cupped cherry blossom petal with notched tip & rosy-base-to-white-tip vertex colors
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.11);
    shape.bezierCurveTo(0.085, -0.075, 0.115, 0.035, 0.058, 0.11);
    shape.lineTo(0.0, 0.072);
    shape.lineTo(-0.058, 0.11);
    shape.bezierCurveTo(-0.115, 0.035, -0.085, -0.075, 0, -0.11);

    const geo = new THREE.ShapeGeometry(shape, 4);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const baseCol = new THREE.Color('#ff7bb4');
    const tipCol = new THREE.Color('#fff5fa');
    const tmpC = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      // Gentle natural 3D cupping along both axes so tumbling petals catch light organically
      const zCup = (x * x) * 2.1 - (y * y) * 1.1;
      pos.setZ(i, zCup);

      const t = THREE.MathUtils.clamp((y + 0.11) / 0.22, 0, 1);
      tmpC.copy(baseCol).lerp(tipCol, t * 0.78);
      colors[i * 3] = tmpC.r;
      colors[i * 3 + 1] = tmpC.g;
      colors[i * 3 + 2] = tmpC.b;
    }
    pos.needsUpdate = true;
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  private createRippleTexture(isInnerGold: boolean): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const cx = 128;
    const cy = 128;
    ctx.clearRect(0, 0, 256, 256);

    const g = ctx.createRadialGradient(cx, cy, 48, cx, cy, 126);
    if (isInnerGold) {
      g.addColorStop(0.0, 'rgba(255, 232, 165, 0.0)');
      g.addColorStop(0.66, 'rgba(255, 224, 150, 0.06)');
      g.addColorStop(0.80, 'rgba(255, 240, 185, 0.78)');
      g.addColorStop(0.89, 'rgba(255, 175, 212, 0.45)');
      g.addColorStop(1.0, 'rgba(255, 160, 205, 0.0)');
    } else {
      g.addColorStop(0.0, 'rgba(255, 180, 218, 0.0)');
      g.addColorStop(0.45, 'rgba(255, 180, 218, 0.08)');
      g.addColorStop(0.74, 'rgba(255, 150, 204, 0.42)');
      g.addColorStop(0.88, 'rgba(255, 215, 155, 0.28)');
      g.addColorStop(1.0, 'rgba(255, 140, 198, 0.0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 126, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  private createSoftGlowTexture(inner: string, mid: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0.0, inner);
    g.addColorStop(0.42, mid);
    g.addColorStop(1.0, 'rgba(255, 180, 215, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }
}
