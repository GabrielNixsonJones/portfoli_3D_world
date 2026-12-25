import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { WORLD_MANIFEST, LandmarkDef } from '../data/landmarks';
import { OceanSystem } from './OceanSystem';
import { CameraRig, FreeCamInfo } from './CameraRig';
import { AmbientLife } from './AmbientLife';
import { PlayerController } from './PlayerController';
import { TeleportEffect } from './TeleportEffect';
import { normalizeHour, parseDefaultTimeOfDay, sampleAtmosphere } from './dayNightCycle';

THREE.Mesh.prototype.raycast = acceleratedRaycast;

export interface MapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const WORLD_MAP_BOUNDS: MapBounds = {
  minX: -118,
  maxX: 118,
  minZ: -138,
  maxZ: 98,
};

export interface WorldCallbacks {
  onProgress: (ratio: number, label: string) => void;
  onReady: (clipNames: string[], mapSnapshot: HTMLCanvasElement, mapBounds: MapBounds) => void;
  onProximityChange: (landmark: LandmarkDef | null, playerPos: THREE.Vector3) => void;
  onLandmarkSelect: (landmark: LandmarkDef) => void;
}

export class WorldApp {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraRig: CameraRig;
  private readonly ocean: OceanSystem;
  private readonly ambient: AmbientLife;
  private readonly teleportEffect: TeleportEffect;
  private readonly raycaster = new THREE.Raycaster();
  private readonly clock = new THREE.Clock();

  private player: PlayerController | null = null;
  private walkMeshes: THREE.Mesh[] = [];
  private activeLandmark: LandmarkDef | null = null;
  private inspectedLandmark: LandmarkDef | null = null;
  private freeCamMode = false;
  private mapOpen = false;
  private portfolioMode = true;
  private isWorldReady = false;

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly heroKeyLight: THREE.PointLight;
  private readonly heroRimLight: THREE.PointLight;
  private heroLightIntensity = 1.0;
  private readonly villageGlows: { light: THREE.PointLight; baseIntensity: number }[] = [];
  private readonly shojiMats: THREE.MeshStandardMaterial[] = [];
  private readonly lanternMats: THREE.MeshStandardMaterial[] = [];
  private readonly sakuraMats: THREE.MeshStandardMaterial[] = [];
  private readonly waterfallMats: THREE.MeshStandardMaterial[] = [];
  private timeOfDay = parseDefaultTimeOfDay(import.meta.env.VITE_DEFAULT_TIME_OF_DAY);
  private autoCycleTime = false;
  private timeTween: {
    startHour: number;
    deltaHours: number;
    elapsed: number;
    duration: number;
  } | null = null;

  private readonly callbacks: WorldCallbacks;

  constructor(canvas: HTMLCanvasElement, callbacks: WorldCallbacks) {
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#13294b');
    this.scene.fog = new THREE.Fog('#193660', 120, 340);

    this.cameraRig = new CameraRig(window.innerWidth / window.innerHeight, canvas);

    // Dynamic Day-Night Cycle lighting + warm village hearth glow
    this.hemiLight = new THREE.HemisphereLight('#85b6ff', '#1b2b46', 1.05);
    this.scene.add(this.hemiLight);

    const moonDir = new THREE.Vector3(-85, 112, -135);
    this.keyLight = new THREE.DirectionalLight('#fff2d6', 2.25);
    this.keyLight.position.copy(moonDir);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 20;
    this.keyLight.shadow.camera.far = 420;
    this.keyLight.shadow.camera.left = -155;
    this.keyLight.shadow.camera.right = 155;
    this.keyLight.shadow.camera.top = 155;
    this.keyLight.shadow.camera.bottom = -155;
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight('#62a8ff', 0.55);
    this.rimLight.position.set(85, 45, 95);
    this.scene.add(this.rimLight);

    // Majestic showcase lights framing the 3D Samurai on the Moonstone Pier Dais during Hero Awakening
    this.heroKeyLight = new THREE.PointLight('#ffd28c', 9.5, 16, 1.35);
    this.heroKeyLight.position.set(-1.7, 3.1, 81.4);
    this.scene.add(this.heroKeyLight);

    this.heroRimLight = new THREE.PointLight('#ff5670', 7.2, 14, 1.45);
    this.heroRimLight.position.set(1.9, 2.7, 75.8);
    this.scene.add(this.heroRimLight);

    const addGlow = (col: string, intensity: number, dist: number, x: number, y: number, z: number) => {
      const pt = new THREE.PointLight(col, intensity, dist, 1.5);
      pt.position.set(x, y, z);
      this.scene.add(pt);
      this.villageGlows.push({ light: pt, baseIntensity: intensity });
    };
    addGlow('#4ef5dc', 8.5, 22, 0, 3.0, 78);      // Moonstone Pier Dais
    addGlow('#ffae52', 7.5, 26, 0, 3.8, 68.5);    // Pier Torii
    addGlow('#ffb660', 8.0, 32, 0, 5.5, 34.0);    // Lower Market Square
    addGlow('#ffb660', 8.0, 34, 0, 10.5, -4.0);   // Mid Village Terrace
    addGlow('#58e6ff', 7.5, 28, 30.5, 5.0, 14.0); // Waterfall Lagoon Mist Glow
    addGlow('#ffd184', 9.0, 38, 0, 19.5, -40.0);  // Summit Sanctuary Keep
    addGlow('#ffba66', 9.0, 34, 0, 14.5, -106.5); // Imperial Red Pavilion
    addGlow('#ffb660', 7.0, 26, -23.5, 11.8, -97.5); // Garden West Torii
    addGlow('#ffb660', 6.5, 26, 24.5, 11.8, -100.5); // Garden East Zen Court
    addGlow('#58e6ff', 6.5, 26, 45.5, 4.5, -80.5);  // NE Garden Waterfall Mist Glow
    addGlow('#58e6ff', 6.5, 26, -46.5, 4.5, -80.5); // NW Garden Waterfall Mist Glow

    this.ocean = new OceanSystem(WORLD_MANIFEST.waterLevel, moonDir);
    this.scene.add(this.ocean.mesh);

    this.ambient = new AmbientLife(
      WORLD_MANIFEST.landmarks.map((l) => l.position),
      WORLD_MANIFEST.spawn.position
    );
    this.scene.add(this.ambient.group);
    this.teleportEffect = new TeleportEffect(this.scene);
    this.applyAtmosphere(this.timeOfDay);

    this.bindEvents(canvas);
    void this.loadAssets();
  }

  public get camera(): THREE.PerspectiveCamera {
    return this.cameraRig.camera;
  }

  public get playerController(): PlayerController | null {
    return this.player;
  }

  public inspectLandmark(landmark: LandmarkDef): void {
    this.inspectedLandmark = landmark;
    this.cameraRig.setFocus(
      new THREE.Vector3(...landmark.position),
      landmark.cameraOffset
    );
    this.callbacks.onLandmarkSelect(landmark);
  }

  public closeInspection(): void {
    this.inspectedLandmark = null;
    this.cameraRig.clearFocus();
  }

  public teleportToLandmark(landmark: LandmarkDef): void {
    this.closeInspection();
    if (!this.player) return;

    const toPos = this.player.findSafeLanding(
      landmark.position[0],
      landmark.position[1],
      landmark.position[2]
    );
    const fromPos = this.player.position.clone();

    this.teleportEffect.start(fromPos, toPos, () => {
      this.player?.teleportTo([toPos.x, toPos.y, toPos.z]);
    });
  }

  public setOverviewMode(enabled: boolean): void {
    this.cameraRig.setOverviewMode(enabled);
  }

  public setFreeCamMode(enabled: boolean): void {
    this.freeCamMode = enabled;
    if (enabled && this.inspectedLandmark) {
      this.closeInspection();
    }
    this.cameraRig.setFreeCam(enabled);
    this.player?.setInputPaused(enabled || this.mapOpen);
  }

  public setMapOpen(open: boolean): void {
    this.mapOpen = open;
    if (open && this.inspectedLandmark) {
      this.closeInspection();
    }
    this.player?.setInputPaused(open || this.freeCamMode || this.portfolioMode);
  }

  public get isReady(): boolean {
    return this.isWorldReady;
  }

  public get isPortfolioMode(): boolean {
    return this.portfolioMode;
  }

  public setPortalProgress(progress: number): void {
    this.cameraRig.setPortalProgress(progress);
    this.player?.setShowcaseScroll(progress);
  }

  public setShowcasePointer(nx: number, ny: number): void {
    this.cameraRig.setShowcasePointer(nx, ny);
    this.player?.setShowcasePointer(nx, ny);
  }

  public triggerSamuraiAwakening(): void {
    if (!this.player || !this.portfolioMode) return;
    this.player.playAwakeningPose();
    this.teleportEffect.playAwakeningSwirl(this.player.position);
  }

  public setPortfolioMode(enabled: boolean): void {
    this.portfolioMode = enabled;
    if (enabled) {
      this.closeInspection();
      if (this.freeCamMode) {
        this.freeCamMode = false;
        this.cameraRig.setFreeCam(false);
      }
      this.cameraRig.setPortalMode(true);
      this.player?.setInputPaused(true);
      this.player?.setShowcaseMode(true, true);
    } else {
      this.player?.setShowcaseMode(false);
      this.cameraRig.startWorldEntrySwoop();
      this.player?.setInputPaused(this.mapOpen || this.freeCamMode);
    }
  }

  public getFreeCamInfo(): FreeCamInfo {
    return this.cameraRig.getFreeCamInfo();
  }

  public getTimeOfDay(): number {
    return this.timeOfDay;
  }

  public setTimeOfDay(hour: number): void {
    this.timeTween = null;
    this.timeOfDay = normalizeHour(hour);
    this.applyAtmosphere(this.timeOfDay);
  }

  public animateTimeOfDay(targetHour: number, durationMs = 1150, withSakuraSwirl = false): void {
    const start = normalizeHour(this.timeOfDay);
    const target = normalizeHour(targetHour);
    let delta = ((target - start + 36) % 24) - 12;
    if (Math.abs(delta) < 0.05) {
      this.setTimeOfDay(target);
      return;
    }
    this.autoCycleTime = false;
    this.timeTween = {
      startHour: start,
      deltaHours: delta,
      elapsed: 0,
      duration: Math.max(0.25, durationMs / 1000),
    };
    if (withSakuraSwirl && this.player && this.portfolioMode) {
      this.teleportEffect.playAwakeningSwirl(this.player.position);
    }
  }

  public setAutoCycleTime(enabled: boolean): void {
    if (enabled) this.timeTween = null;
    this.autoCycleTime = enabled;
  }

  public getAutoCycleTime(): boolean {
    return this.autoCycleTime;
  }

  private applyAtmosphere(hour: number): void {
    const atmo = sampleAtmosphere(hour);
    this.scene.background = atmo.fogColor.clone();
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(atmo.fogColor);
    }

    this.hemiLight.color.copy(atmo.hemiSky);
    this.hemiLight.groundColor.copy(atmo.hemiGround);
    this.hemiLight.intensity = atmo.hemiIntensity;

    this.keyLight.color.copy(atmo.keyLightColor);
    this.keyLight.intensity = atmo.keyLightIntensity;
    this.keyLight.position.copy(atmo.keyLightPos);

    this.rimLight.color.copy(atmo.rimLightColor);
    this.rimLight.intensity = atmo.rimLightIntensity;

    this.ocean.applyAtmosphere(atmo);
    this.ambient.applyAtmosphere(atmo);

    const glowWeight = atmo.nightFactor;
    for (const item of this.villageGlows) {
      item.light.intensity = item.baseIntensity * glowWeight;
    }
    for (const m of this.shojiMats) {
      m.emissiveIntensity = 0.08 + 1.42 * glowWeight;
    }
    for (const m of this.lanternMats) {
      m.emissiveIntensity = 0.14 + 1.86 * glowWeight;
    }
    for (const m of this.sakuraMats) {
      m.emissiveIntensity = 0.05 + 0.13 * glowWeight;
    }
    for (const m of this.waterfallMats) {
      m.emissiveIntensity = 0.12 + 0.44 * glowWeight;
    }
  }

  public setAnimPreviewMode(enabled: boolean): void {
    if (!this.player) return;
    if (enabled) {
      this.closeInspection();
      this.cameraRig.setPreviewCamera(true, this.player.group.rotation.y);
      this.player.startPreview(this.player.getPreviewInfo().clip);
    } else {
      this.player.stopPreview();
      this.cameraRig.setPreviewCamera(false);
    }
  }

  private async loadAssets(): Promise<void> {
    const draco = new DRACOLoader();
    draco.setDecoderPath('./draco/');

    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);

    this.callbacks.onProgress(0.15, 'Sculpting the Coastal Island...');
    const worldGltf = await loader.loadAsync('./models/island_world.glb');

    const cameraOccluders: THREE.Mesh[] = [];
    const skipCamMat = new Set([
      'leaf',
      'foliage_sakura',
      'foliage_pine',
      'lantern_glow',
      'shoji_warm_glow',
      'spirit_jade',
      'AnimeSakuraBlossomMat',
      'Nature | face colors',
      'bamboo_fence_green',
    ]);

    worldGltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const matName = mats[0]?.name ?? '';

        for (const m of mats) {
          if (m && m.name === 'AnimeSakuraBlossomMat' && 'roughness' in m) {
            const std = m as THREE.MeshStandardMaterial;
            std.roughness = 0.88;
            std.emissive.set('#ff9fc5');
            std.emissiveIntensity = 0.16;
            std.needsUpdate = true;
            if (!this.sakuraMats.includes(std)) this.sakuraMats.push(std);
          } else if (m && m.name === 'jabami_tronc_mat' && 'color' in m) {
            const trunk = m as THREE.MeshStandardMaterial;
            trunk.color.set('#e6d8cc');
            trunk.roughness = 0.88;
            trunk.needsUpdate = true;
          } else if (m && m.name === 'shoji_warm_glow' && 'emissiveIntensity' in m) {
            const std = m as THREE.MeshStandardMaterial;
            if (!this.shojiMats.includes(std)) this.shojiMats.push(std);
          } else if (m && m.name === 'lantern_glow' && 'emissiveIntensity' in m) {
            const std = m as THREE.MeshStandardMaterial;
            if (!this.lanternMats.includes(std)) this.lanternMats.push(std);
          } else if (m && (m.name === 'WaterfallMat' || m.name === 'WaterfallStreamMat') && 'emissiveIntensity' in m) {
            const std = m as THREE.MeshStandardMaterial;
            if (!this.waterfallMats.includes(std)) this.waterfallMats.push(std);
          }
        }

        if (!skipCamMat.has(matName)) {
          const geo = mesh.geometry as THREE.BufferGeometry & { boundsTree?: MeshBVH };
          if (!geo.boundsTree) {
            geo.boundsTree = new MeshBVH(geo);
          }
          cameraOccluders.push(mesh);
        }
      }
    });
    this.cameraRig.setOccluders(cameraOccluders);
    this.scene.add(worldGltf.scene);
    this.applyAtmosphere(this.timeOfDay);

    this.callbacks.onProgress(0.55, 'Preparing island walkways & colliders...');
    const colGltf = await loader.loadAsync('./models/island_colliders.glb');

    let walkBvh: MeshBVH | null = null;
    let obsBvh: MeshBVH | null = null;
    colGltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const bvh = new MeshBVH(mesh.geometry);
        (mesh.geometry as THREE.BufferGeometry & { boundsTree?: MeshBVH }).boundsTree = bvh;
        if (obj.name.startsWith('WalkableSurface')) {
          walkBvh = bvh;
          this.walkMeshes.push(mesh);
        } else if (obj.name.startsWith('ObstacleColliders')) {
          obsBvh = bvh;
        }
      }
    });

    if (!walkBvh || !obsBvh) {
      throw new Error('Collider meshes missing');
    }

    this.callbacks.onProgress(0.82, 'Awakening the Samurai...');
    const samuraiGltf = await loader.loadAsync('./models/samurai.glb');

    this.player = new PlayerController(
      samuraiGltf.scene,
      samuraiGltf.animations,
      walkBvh,
      obsBvh,
      WORLD_MANIFEST.spawn.position,
      WORLD_MANIFEST.spawn.rotationY,
      WORLD_MANIFEST.waterLevel,
      this.scene
    );
    this.player.setInputPaused(this.portfolioMode);
    if (this.portfolioMode) {
      this.player.setShowcaseMode(true, true);
      this.cameraRig.setPortalMode(true);
    } else {
      this.cameraRig.snapTo(this.player.position);
    }

    // Capture a crisp 1024x1024 top-down orthographic replica of the actual 3D island while preloader is still up
    this.callbacks.onProgress(0.94, 'Charting the Island Map...');
    const mapSnapshot = this.captureTopDownMap();

    // Pre-compile all 3D sakura awakening & teleport shaders now (behind the painting) so wash-away has ZERO frame hitch
    this.teleportEffect.prewarm(this.renderer, this.scene, this.cameraRig.camera, this.player.group);

    this.isWorldReady = true;
    this.callbacks.onProgress(1.0, 'Ready to explore');
    this.callbacks.onReady(this.player.getClipNames(), mapSnapshot, WORLD_MAP_BOUNDS);
    this.animate();
  }

  private captureTopDownMap(): HTMLCanvasElement {
    const mapSize = 1024;
    const prevW = window.innerWidth;
    const prevH = window.innerHeight;
    const prevPR = this.renderer.getPixelRatio();
    const prevFog = this.scene.fog;
    const prevAmbientVis = this.ambient.group.visible;
    const prevPlayerVis = this.player ? this.player.group.visible : false;

    // Use crisp sunlit cartographic lighting & hide sky/clouds/player so every roof, stair, bridge & boat reads cleanly
    this.scene.fog = null;
    this.ambient.group.visible = false;
    if (this.player) this.player.group.visible = false;
    this.applyAtmosphere(11.6);
    this.ocean.update(0);

    const cx = (WORLD_MAP_BOUNDS.minX + WORLD_MAP_BOUNDS.maxX) * 0.5;
    const cz = (WORLD_MAP_BOUNDS.minZ + WORLD_MAP_BOUNDS.maxZ) * 0.5;
    const halfW = (WORLD_MAP_BOUNDS.maxX - WORLD_MAP_BOUNDS.minX) * 0.5;
    const halfH = (WORLD_MAP_BOUNDS.maxZ - WORLD_MAP_BOUNDS.minZ) * 0.5;

    const ortho = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 1, 500);
    ortho.position.set(cx, 220, cz);
    ortho.up.set(0, 0, -1);
    ortho.lookAt(cx, 0, cz);
    ortho.updateMatrixWorld();

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(mapSize, mapSize, false);
    this.renderer.render(this.scene, ortho);

    const out = document.createElement('canvas');
    out.width = mapSize;
    out.height = mapSize;
    const ctx = out.getContext('2d')!;
    ctx.drawImage(this.renderer.domElement, 0, 0, mapSize, mapSize);

    // Restore live runtime lighting, visibility, and viewport size immediately
    this.scene.fog = prevFog;
    this.ambient.group.visible = prevAmbientVis;
    if (this.player) this.player.group.visible = prevPlayerVis;
    this.applyAtmosphere(this.timeOfDay);
    this.renderer.setPixelRatio(prevPR);
    this.renderer.setSize(prevW, prevH, false);

    return out;
  }

  private bindEvents(canvas: HTMLCanvasElement): void {
    window.addEventListener('resize', () => {
      this.cameraRig.camera.aspect = window.innerWidth / window.innerHeight;
      this.cameraRig.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Click-to-move on walkable island surfaces
    canvas.addEventListener('pointerup', (e) => {
      if (
        e.button !== 0 ||
        this.portfolioMode ||
        this.cameraRig.dragDelta > 8 ||
        this.inspectedLandmark ||
        this.freeCamMode ||
        !this.player ||
        this.walkMeshes.length === 0 ||
        this.player.getPreviewInfo().active
      ) {
        return;
      }
      const ndc = new THREE.Vector2(
        (e.clientX / window.innerWidth) * 2 - 1,
        -(e.clientY / window.innerHeight) * 2 + 1
      );
      this.raycaster.setFromCamera(ndc, this.cameraRig.camera);
      (this.raycaster as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
      const hits = this.raycaster.intersectObjects(this.walkMeshes, false);
      if (hits.length > 0 && hits[0].point.y > WORLD_MANIFEST.waterLevel + 0.15) {
        this.player.setClickTarget(hits[0].point);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (this.portfolioMode) return;
      if (e.code === 'KeyE' && this.activeLandmark && !this.inspectedLandmark && !this.freeCamMode) {
        this.inspectLandmark(this.activeLandmark);
      } else if (e.code === 'Escape' && this.inspectedLandmark) {
        this.closeInspection();
      }
    });
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    const dt = this.clock.getDelta();
    const elapsed = this.clock.elapsedTime;

    if (this.timeTween) {
      this.timeTween.elapsed += Math.min(dt, 0.05);
      const u = THREE.MathUtils.clamp(this.timeTween.elapsed / this.timeTween.duration, 0, 1);
      // Quintic smootherstep for silky sunrise/sunset sky glide
      const ease = u * u * u * (u * (u * 6 - 15) + 10);
      this.timeOfDay = normalizeHour(this.timeTween.startHour + this.timeTween.deltaHours * ease);
      this.applyAtmosphere(this.timeOfDay);
      if (u >= 1) {
        this.timeTween = null;
      }
    } else if (this.autoCycleTime) {
      this.timeOfDay = normalizeHour(this.timeOfDay + dt * 0.45);
      this.applyAtmosphere(this.timeOfDay);
    }

    this.ocean.update(elapsed);
    this.ambient.update(elapsed, dt);

    // Smoothly blend hero showcase armor lights (dramatic rim/key at night, subtle natural fill by day)
    const nightBoost = 0.25 + 0.75 * sampleAtmosphere(this.timeOfDay).nightFactor;
    const targetHeroGlow = (this.portfolioMode ? 1.0 : 0.14) * nightBoost;
    this.heroLightIntensity += (targetHeroGlow - this.heroLightIntensity) * (1.0 - Math.exp(-4.0 * Math.min(dt, 0.05)));
    this.heroKeyLight.intensity = 9.5 * this.heroLightIntensity;
    this.heroRimLight.intensity = 7.2 * this.heroLightIntensity;

    if (this.player) {
      this.teleportEffect.update(dt, this.player.group);
      this.player.update(
        dt,
        this.cameraRig.azimuth,
        this.portfolioMode ||
          this.inspectedLandmark !== null ||
          this.freeCamMode ||
          this.mapOpen ||
          this.teleportEffect.isBlockingInput
      );
      this.cameraRig.update(this.teleportEffect.cameraTarget ?? this.player.position, dt);

      // Proximity check to landmarks
      let closest: LandmarkDef | null = null;
      let closestDist = Infinity;
      for (const lm of WORLD_MANIFEST.landmarks) {
        const d = Math.hypot(
          this.player.position.x - lm.position[0],
          this.player.position.z - lm.position[2]
        );
        if (d <= lm.radius && d < closestDist) {
          closest = lm;
          closestDist = d;
        }
      }
      this.activeLandmark = closest;
      this.callbacks.onProximityChange(
        this.portfolioMode || this.freeCamMode ? null : closest,
        this.player.position
      );
    }

    this.renderer.render(this.scene, this.cameraRig.camera);
  };
}
