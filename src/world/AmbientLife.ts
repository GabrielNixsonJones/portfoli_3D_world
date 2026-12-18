import * as THREE from 'three';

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
  private readonly petalData: { pos: THREE.Vector3; speed: number; phase: number; rot: number }[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly beacons: THREE.Mesh[] = [];

  private readonly spawnSealOuter: THREE.Mesh | null = null;
  private readonly spawnSealInner: THREE.Mesh | null = null;
  private readonly mistLayers: { mesh: THREE.Mesh; baseX: number; baseZ: number; phase: number; speed: number; baseOpacity: number }[] = [];
  private readonly wisps: THREE.InstancedMesh | null = null;
  private readonly wispData: { center: THREE.Vector3; radius: number; phase: number; speed: number; bobAmp: number }[] = [];

  constructor(landmarkPositions: [number, number, number][], spawnPos?: [number, number, number]) {
    this.buildClouds();
    this.petals = this.buildPetals();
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

  private buildClouds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.92,
      metalness: 0.0,
    });
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);

    const configs = [
      { x: -60, y: 36, z: 45, s: 3.2, sp: 1.4 },
      { x: 20, y: 42, z: 68, s: 3.8, sp: 1.1 },
      { x: 75, y: 34, z: -20, s: 2.9, sp: 1.6 },
      { x: -30, y: 40, z: -65, s: 3.5, sp: 1.25 },
      { x: 48, y: 38, z: 25, s: 2.6, sp: 1.5 },
    ];

    for (const cfg of configs) {
      const g = new THREE.Group();
      const offsets: [number, number, number, number][] = [
        [0, 0, 0, 1.3],
        [1.2, -0.2, 0.2, 0.95],
        [-1.15, -0.15, -0.1, 1.0],
        [0.3, 0.25, 0.85, 0.85],
      ];
      for (const [ox, oy, oz, r] of offsets) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        m.position.set(ox, oy, oz);
        m.scale.setScalar(r);
        g.add(m);
      }
      g.position.set(cfg.x, cfg.y, cfg.z);
      g.scale.setScalar(cfg.s);
      this.group.add(g);
      this.clouds.push({ group: g, speed: cfg.sp, limit: 150 });
    }
  }

  private buildPetals(): THREE.InstancedMesh {
    const count = 90;
    const geo = new THREE.PlaneGeometry(0.24, 0.16);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffb7cb',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    for (let i = 0; i < count; i++) {
      this.petalData.push({
        pos: new THREE.Vector3((Math.random() - 0.5) * 180, 2 + Math.random() * 18, (Math.random() - 0.5) * 180),
        speed: 0.7 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI,
      });
    }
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

  public update(elapsed: number, dt: number): void {
    for (const c of this.clouds) {
      c.group.position.x += c.speed * dt;
      if (c.group.position.x > c.limit) c.group.position.x = -c.limit;
    }

    for (let i = 0; i < this.petalData.length; i++) {
      const p = this.petalData[i];
      p.pos.y -= p.speed * dt;
      p.pos.x += Math.sin(elapsed * 0.9 + p.phase) * 0.75 * dt;
      p.pos.z += Math.cos(elapsed * 0.7 + p.phase) * 0.5 * dt;
      if (p.pos.y < 0.2) {
        p.pos.y = 18 + Math.random() * 4;
      }
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(elapsed + p.rot, elapsed * 0.8 + p.phase, p.rot);
      this.dummy.updateMatrix();
      this.petals.setMatrixAt(i, this.dummy.matrix);
    }
    this.petals.instanceMatrix.needsUpdate = true;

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
