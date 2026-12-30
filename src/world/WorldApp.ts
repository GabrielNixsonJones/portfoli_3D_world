import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { WORLD_MANIFEST, LandmarkDef } from '../data/landmarks';
import { OceanSystem } from './OceanSystem';
import { CameraRig, FreeCamInfo } from './CameraRig';
import { AmbientLife } from './AmbientLife';
import { PlayerController } from './PlayerController';
import { TeleportEffect } from './TeleportEffect';
import { PbrMaterialSystem } from './PbrMaterialSystem';
import { InstancingSystem } from './InstancingSystem';
import { TranslucencyAndLanternSystem, DistrictLightDef } from './TranslucencyAndLanterns';
import {
  SoftShadowAndAoSystem,
  installContactHardeningShadows,
} from './SoftShadowAndAoSystem';
import { CinematicFinishSystem } from './CinematicFinishSystem';
import { PerformanceGovernor, QualityProfile, QualityTier } from './PerformanceGovernor';
import { normalizeHour, parseDefaultTimeOfDay, sampleAtmosphere } from './dayNightCycle';

THREE.Mesh.prototype.raycast = acceleratedRaycast;

export interface MapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type CharacterId = 'original' | 'mixamo';
const CHARACTER_MODELS: Record<CharacterId, string> = {
  original: './models/samurai.glb',
  mixamo: './models/samurai_rigged.glb',
};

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
  onQualityChange?: (profile: QualityProfile) => void;
}

export class WorldApp {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraRig: CameraRig;
  private readonly ocean: OceanSystem;
  private readonly ambient: AmbientLife;
  private readonly teleportEffect: TeleportEffect;
  private readonly pbrMaterials: PbrMaterialSystem;
  private readonly instancing: InstancingSystem;
  private readonly translucencyAndLanterns: TranslucencyAndLanternSystem;
  private readonly softShadowAndAo: SoftShadowAndAoSystem;
  private readonly cinematicFinish: CinematicFinishSystem;
  private readonly perfGovernor: PerformanceGovernor;
  private readonly raycaster = new THREE.Raycaster();
  private readonly clock = new THREE.Clock();
  private lastRenderTimeMs = 0;
  private readonly minFrameMs = 1000 / 60 - 1.5; // Locked 60 FPS cap with vsync jitter tolerance
  private readonly refractionSkipList: THREE.Object3D[] = [];

  private player: PlayerController | null = null;
  private characterLoader: GLTFLoader | null = null;
  private readonly characterModels = new Map<CharacterId, Promise<GLTF>>();
  private activeCharacter: CharacterId = 'original';
  private characterRequest = 0;
  private walkMeshes: THREE.Mesh[] = [];
  private activeLandmark: LandmarkDef | null = null;
  private inspectedLandmark: LandmarkDef | null = null;
  private freeCamMode = false;
  private overviewMode = false;
  private mapOpen = false;
  private portfolioMode = true;
  private isWorldReady = false;
  private readonly keyLightDirPos = new THREE.Vector3(-85, 112, -135);

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly heroKeyLight: THREE.PointLight;
  private readonly heroRimLight: THREE.PointLight;
  private heroLightIntensity = 1.0;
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

    // Upgrade PCFSoftShadowMap to IGN-rotated 16-tap Vogel-disk Contact-Hardening Soft Shadows (PCSS)
    // before any WebGL shaders are compiled.
    installContactHardeningShadows();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.perfGovernor = new PerformanceGovernor(this.renderer, (profile, reason) => {
      this.applyQualityProfile(profile, reason);
    });
    const initialProfile = this.perfGovernor.profile;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, initialProfile.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#13294b');
    this.scene.fog = new THREE.Fog('#193660', 120, 340);

    // Procedural PBR Material System + lightweight sky/sun PMREM IBL for metallic gold, roof glaze & samurai armor
    this.pbrMaterials = new PbrMaterialSystem(this.renderer, initialProfile.pbrHighRes);
    this.scene.environment = this.pbrMaterials.createProceduralIBL(this.renderer);
    this.scene.environmentIntensity = 0.62;
    this.instancing = new InstancingSystem();
    this.translucencyAndLanterns = new TranslucencyAndLanternSystem(this.scene, 6);
    this.softShadowAndAo = new SoftShadowAndAoSystem(WORLD_MANIFEST.waterLevel);
    this.cinematicFinish = new CinematicFinishSystem(this.scene);

    this.cameraRig = new CameraRig(window.innerWidth / window.innerHeight, canvas);

    // Dynamic Day-Night Cycle lighting
    this.hemiLight = new THREE.HemisphereLight('#85b6ff', '#1b2b46', 1.05);
    this.scene.add(this.hemiLight);

    const moonDir = new THREE.Vector3(-85, 112, -135);
    this.keyLight = new THREE.DirectionalLight('#fff2d6', 2.25);
    this.keyLight.position.copy(moonDir);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(initialProfile.shadowMapSize, initialProfile.shadowMapSize);
    this.keyLight.shadow.camera.near = 10;
    this.keyLight.shadow.camera.far = 380;
    this.keyLight.shadow.camera.left = -155;
    this.keyLight.shadow.camera.right = 155;
    this.keyLight.shadow.camera.top = 155;
    this.keyLight.shadow.camera.bottom = -155;
    this.keyLight.shadow.bias = -0.00025;
    this.keyLight.shadow.normalBias = 0.032;
    this.keyLight.shadow.radius = 1.35;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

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

    this.ocean = new OceanSystem(WORLD_MANIFEST.waterLevel, moonDir);
    this.scene.add(this.ocean.mesh);

    this.ambient = new AmbientLife(
      WORLD_MANIFEST.landmarks.map((l) => l.position),
      WORLD_MANIFEST.spawn.position
    );
    this.scene.add(this.ambient.group);
    this.teleportEffect = new TeleportEffect(this.scene);

    // Apply initial GPU-detected quality profile across Ocean, GTAO, God-Rays, Shadows & Petals
    this.applyQualityProfile(initialProfile, `detected:${this.perfGovernor.gpuName}`);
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

  private loadCharacter(id: CharacterId): Promise<GLTF> {
    const cached = this.characterModels.get(id);
    if (cached) return cached;
    if (!this.characterLoader) return Promise.reject(new Error('Character loader is unavailable'));
    const pending = this.characterLoader.loadAsync(CHARACTER_MODELS[id]).catch((error: unknown) => {
      this.characterModels.delete(id);
      throw error;
    });
    this.characterModels.set(id, pending);
    return pending;
  }

  public async setCharacter(id: CharacterId): Promise<boolean> {
    if (!this.player) return false;
    const request = ++this.characterRequest;
    if (id === this.activeCharacter) return true;
    try {
      const model = await this.loadCharacter(id);
      if (request !== this.characterRequest || !this.player) return false;
      this.player.setCharacter(cloneSkeleton(model.scene), model.animations);
      this.activeCharacter = id;
      return true;
    } catch (error) {
      console.error('Could not load character', error);
      return false;
    }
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
    this.overviewMode = enabled;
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

  public getQualityProfile(): QualityProfile {
    return this.perfGovernor.profile;
  }

  public cycleQuality(): QualityProfile {
    return this.perfGovernor.cycleTier();
  }

  public setQualityTier(tier: QualityTier): QualityProfile {
    this.perfGovernor.setManualTier(tier);
    return this.perfGovernor.profile;
  }

  private applyQualityProfile(profile: QualityProfile, reason: string): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, profile.maxPixelRatio));
    this.renderer.setSize(w, h, false);

    if (this.keyLight.shadow.mapSize.x !== profile.shadowMapSize) {
      this.keyLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }

    this.ocean.setQuality(this.renderer, profile.refractionEnabled, profile.refractionScale, w, h);
    this.softShadowAndAo.setQuality(profile.aoEnabled, profile.aoScale, profile.shadowHalfExtent, w, h);
    this.cinematicFinish.setQuality(profile.godRaysEnabled, profile.godRayScale, w, h);
    this.ambient.setPetalCount(profile.petalCount);

    console.info(
      `[WorldApp] Quality -> ${profile.label} (${reason}) | dpr<=${profile.maxPixelRatio} | shadow=${profile.shadowMapSize} | refraction=${profile.refractionEnabled ? profile.refractionScale : 'analytic'} | AO=${profile.aoEnabled} | godRays=${profile.godRaysEnabled}`
    );
    this.callbacks.onQualityChange?.(profile);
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
    this.keyLightDirPos.copy(atmo.keyLightPos);
    this.keyLight.position.copy(atmo.keyLightPos);

    this.rimLight.color.copy(atmo.rimLightColor);
    this.rimLight.intensity = atmo.rimLightIntensity;

    this.ocean.applyAtmosphere(atmo);
    this.ambient.applyAtmosphere(atmo);
    this.translucencyAndLanterns.applyAtmosphere(atmo);
    this.softShadowAndAo.applyAtmosphere(atmo);
    this.cinematicFinish.applyAtmosphere(atmo);

    const glowWeight = atmo.nightFactor;
    this.scene.environmentIntensity = 0.88 - 0.48 * glowWeight;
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
    this.characterLoader = loader;

    this.callbacks.onProgress(0.15, 'Sculpting the Coastal Island...');
    const worldGltf = await loader.loadAsync('./models/island_world.glb');

    this.callbacks.onProgress(0.32, 'Synthesizing PBR textures & GPU instancing...');
    const pbrStats = this.pbrMaterials.applyToWorld(worldGltf.scene);

    const cameraOccluders: THREE.Mesh[] = [];
    const skipCamMat = new Set([
      'leaf',
      'foliage_sakura',
      'foliage_pine',
      'lantern_glow',
      'shoji_warm_glow',
      'spirit_jade',
      'AnimeSakuraBlossomMat',
      'jabami_tronc_mat',
      'Nature | face colors',
      'bamboo_fence_green',
    ]);

    // Convert repeated nature/tree/rock/shrub/flower meshes into true GPU InstancedMesh batches
    const instStats = this.instancing.consolidateRepeatedMeshes(
      worldGltf.scene,
      skipCamMat,
      cameraOccluders
    );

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
            std.roughness = 0.86;
            std.side = THREE.DoubleSide;
            std.emissive.set('#ff8ec0');
            std.emissiveIntensity = 0.14;
            std.needsUpdate = true;
            if (!this.sakuraMats.includes(std)) this.sakuraMats.push(std);
          } else if (m && m.name === 'jabami_tronc_mat' && 'color' in m) {
            const trunk = m as THREE.MeshStandardMaterial;
            trunk.color.set('#ffffff');
            trunk.roughness = 0.90;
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

        if (!(mesh as THREE.InstancedMesh).isInstancedMesh && !skipCamMat.has(matName)) {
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

    // Scatter GPU-instanced wind-swaying grass tufts & fallen sakura wildflowers across grassy slopes (2 draw calls total!)
    const prof = this.perfGovernor.profile;
    const meadowStats = this.instancing.populateMeadowFoliage(
      worldGltf.scene,
      WORLD_MANIFEST.waterLevel,
      walkBvh,
      obsBvh,
      prof.meadowGrassCount,
      prof.meadowFlowerCount
    );
    this.scene.add(this.instancing.meadowGroup);

    // Unified dynamic PointLight pool: merges all extracted lanterns + district accent glows (slashes PointLights 21 -> 10!)
    const districtLights: DistrictLightDef[] = [
      { color: '#4ef5dc', intensity: 8.5, distance: 22, position: [0, 3.0, 78] },       // Moonstone Pier Dais
      { color: '#ffae52', intensity: 6.4, distance: 26, position: [0, 3.8, 68.5] },     // Pier Torii
      { color: '#ffb660', intensity: 6.8, distance: 32, position: [0, 5.5, 34.0] },     // Lower Market Square
      { color: '#ffb660', intensity: 6.8, distance: 34, position: [0, 10.5, -4.0] },    // Mid Village Terrace
      { color: '#58e6ff', intensity: 7.5, distance: 28, position: [30.5, 5.0, 14.0] },  // Waterfall Lagoon Mist
      { color: '#ffd184', intensity: 7.5, distance: 36, position: [0, 19.5, -40.0] },   // Summit Sanctuary Keep
      { color: '#ffba66', intensity: 7.0, distance: 32, position: [0, 14.5, -106.5] },  // Imperial Red Pavilion
      { color: '#58e6ff', intensity: 6.5, distance: 26, position: [45.5, 4.5, -80.5] }, // NE Garden Waterfall Mist
      { color: '#58e6ff', intensity: 6.5, distance: 26, position: [-46.5, 4.5, -80.5] },// NW Garden Waterfall Mist
    ];

    // Attach thin-surface Subsurface Scattering (SSS), living candle washi flicker, volumetric halos & dynamic lantern lights
    const sssStats = this.translucencyAndLanterns.setupWorld(
      worldGltf.scene,
      [this.instancing.meadowGroup],
      districtLights
    );
    const inlandWaterCount = this.ocean.enhanceInlandWater(worldGltf.scene);
    this.applyAtmosphere(this.timeOfDay);

    console.info(
      `[WorldApp] Optimized Engine Ready (${prof.label}, ${this.perfGovernor.gpuName}) — ${pbrStats.upgradedMaterials} PBR materials, ` +
        `${instStats.originalMeshCount} props -> ${instStats.instancedBatchCount} InstancedMesh (-${instStats.drawCallsSaved} draw calls), ` +
        `+${meadowStats.meadowGrassCount} grass & +${meadowStats.meadowFlowerCount} wildflowers, ` +
        `${sssStats.sssMaterials} SSS/washi shaders, ${sssStats.extractedLanterns} volumetric lanterns (${sssStats.dynamicLightPoolSize} unified dynamic lights), ` +
        `adaptive refractive ocean + ${inlandWaterCount} flowing water shaders.`
    );

    this.callbacks.onProgress(0.82, 'Awakening the Samurai...');
    const samuraiGltf = await this.loadCharacter('original');

    this.player = new PlayerController(
      cloneSkeleton(samuraiGltf.scene),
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

    // Build reusable list of above-water particle/foliage groups to skip during underwater refraction pre-pass
    // (keep player.group visible so the Samurai receives crisp GTAO & cleanly occludes volumetric god-rays!)
    this.refractionSkipList.length = 0;
    this.refractionSkipList.push(
      this.ambient.group,
      this.instancing.meadowGroup,
      this.translucencyAndLanterns.haloGroup,
      this.cinematicFinish.shaftGroup,
      this.teleportEffect.group
    );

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
    const prevHaloVis = this.translucencyAndLanterns.haloGroup.visible;
    const prevShaftVis = this.cinematicFinish.shaftGroup.visible;
    const prevPlayerVis = this.player ? this.player.group.visible : false;

    // Use crisp sunlit cartographic lighting & full-island shadow coverage so every roof, stair, bridge & boat reads cleanly
    this.scene.fog = null;
    this.ambient.group.visible = false;
    this.translucencyAndLanterns.haloGroup.visible = false;
    this.cinematicFinish.shaftGroup.visible = false;
    this.ocean.setRefractionEnabled(false);
    if (this.player) this.player.group.visible = false;
    this.applyAtmosphere(11.6);
    this.keyLight.target.position.set(0, 0, -20);
    this.keyLight.target.updateMatrixWorld();
    this.keyLight.shadow.camera.left = -155;
    this.keyLight.shadow.camera.right = 155;
    this.keyLight.shadow.camera.top = 155;
    this.keyLight.shadow.camera.bottom = -155;
    this.keyLight.shadow.camera.updateProjectionMatrix();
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
    this.translucencyAndLanterns.haloGroup.visible = prevHaloVis;
    this.cinematicFinish.shaftGroup.visible = prevShaftVis;
    this.ocean.setRefractionEnabled(true);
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
      this.ocean.resize(this.renderer, window.innerWidth, window.innerHeight);
      this.softShadowAndAo.resize(window.innerWidth, window.innerHeight);
      this.cinematicFinish.resize(window.innerWidth, window.innerHeight);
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

  private animate = (nowMs = performance.now()): void => {
    requestAnimationFrame(this.animate);
    if (this.lastRenderTimeMs > 0 && nowMs - this.lastRenderTimeMs < this.minFrameMs) {
      return;
    }
    this.lastRenderTimeMs = nowMs;

    const dt = this.clock.getDelta();
    const elapsed = this.clock.elapsedTime;
    this.perfGovernor.tick(dt);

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
    this.instancing.update(elapsed);
    this.cinematicFinish.update(elapsed, dt);

    const activeFocus = this.player
      ? this.freeCamMode
        ? this.cameraRig.camera.position
        : this.player.position
      : undefined;
    this.ambient.update(elapsed, dt, activeFocus);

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
      const teleportCamTarget = this.teleportEffect.cameraTarget;
      this.cameraRig.update(
        teleportCamTarget ?? this.player.position,
        dt,
        teleportCamTarget !== null
      );
      const focusPos = activeFocus ?? this.player.position;
      this.translucencyAndLanterns.update(elapsed, dt, focusPos);
      this.softShadowAndAo.updateShadowFrustum(
        this.keyLight,
        this.keyLightDirPos,
        focusPos,
        this.overviewMode,
        dt
      );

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

    this.ocean.renderRefractionPass(
      this.renderer,
      this.scene,
      this.cameraRig.camera,
      this.refractionSkipList
    );
    this.renderer.render(this.scene, this.cameraRig.camera);
    const sceneDepthTex = this.ocean.getDepthTexture();
    this.softShadowAndAo.renderAO(this.renderer, this.cameraRig.camera, sceneDepthTex);
    this.cinematicFinish.render(this.renderer, this.cameraRig.camera, sceneDepthTex);
  };
}
