import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { WORLD_MANIFEST, LandmarkDef } from '../data/landmarks';
import { OceanSystem } from './OceanSystem';
import { CameraRig, FreeCamInfo } from './CameraRig';
import { AmbientLife } from './AmbientLife';
import { PlayerController } from './PlayerController';

THREE.Mesh.prototype.raycast = acceleratedRaycast;

export interface WorldCallbacks {
  onProgress: (ratio: number, label: string) => void;
  onReady: (clipNames: string[]) => void;
  onProximityChange: (landmark: LandmarkDef | null, playerPos: THREE.Vector3) => void;
  onLandmarkSelect: (landmark: LandmarkDef) => void;
}

export class WorldApp {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraRig: CameraRig;
  private readonly ocean: OceanSystem;
  private readonly ambient: AmbientLife;
  private readonly raycaster = new THREE.Raycaster();
  private readonly clock = new THREE.Clock();

  private player: PlayerController | null = null;
  private walkMeshes: THREE.Mesh[] = [];
  private activeLandmark: LandmarkDef | null = null;
  private inspectedLandmark: LandmarkDef | null = null;
  private freeCamMode = false;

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
    this.scene.background = new THREE.Color('#bce5f7');
    this.scene.fog = new THREE.Fog('#bce5f7', 135, 320);

    this.cameraRig = new CameraRig(window.innerWidth / window.innerHeight, canvas);

    // Coastal World warm daylight lighting
    const hemi = new THREE.HemisphereLight('#dff6ff', '#e8c48d', 1.15);
    this.scene.add(hemi);

    const sunDir = new THREE.Vector3(65, 88, 48);
    const sun = new THREE.DirectionalLight('#fff5de', 2.4);
    sun.position.copy(sunDir);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;
    sun.shadow.camera.left = -125;
    sun.shadow.camera.right = 148;
    sun.shadow.camera.top = 125;
    sun.shadow.camera.bottom = -125;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    // Mystical spawn sanctuary atmosphere lights aligned with scaled South Sea Gate cove
    const jadeRim = new THREE.PointLight('#4ef5dc', 8.5, 24, 1.5);
    jadeRim.position.set(0, 3.2, 108.07);
    this.scene.add(jadeRim);

    const toriiGlowA = new THREE.PointLight('#ffae52', 6.5, 20, 1.5);
    toriiGlowA.position.set(0, 2.8, 98.27);
    this.scene.add(toriiGlowA);

    const toriiGlowB = new THREE.PointLight('#ffae52', 5.0, 18, 1.5);
    toriiGlowB.position.set(0, 2.6, 87.77);
    this.scene.add(toriiGlowB);

    this.ocean = new OceanSystem(WORLD_MANIFEST.waterLevel, sunDir);
    this.scene.add(this.ocean.mesh);

    this.ambient = new AmbientLife(
      WORLD_MANIFEST.landmarks.map((l) => l.position),
      WORLD_MANIFEST.spawn.position
    );
    this.scene.add(this.ambient.group);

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
    // Offset slightly in front of landmark center so samurai doesn't spawn inside building collider
    this.player.teleportTo([
      landmark.position[0],
      landmark.position[1],
      landmark.position[2] + Math.min(4.2, landmark.radius * 0.55),
    ]);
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
    this.player?.setInputPaused(enabled);
  }

  public getFreeCamInfo(): FreeCamInfo {
    return this.cameraRig.getFreeCamInfo();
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
    const skipCamMat = new Set(['leaf', 'foliage_sakura', 'foliage_pine', 'lantern_glow', 'spirit_jade', 'AnimeSakuraBlossomMat']);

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
          } else if (m && m.name === 'jabami_tronc_mat' && 'color' in m) {
            const trunk = m as THREE.MeshStandardMaterial;
            trunk.color.set('#e6d8cc');
            trunk.roughness = 0.88;
            trunk.needsUpdate = true;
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
    this.cameraRig.snapTo(this.player.position);

    this.callbacks.onProgress(1.0, 'Ready to explore');
    this.callbacks.onReady(this.player.getClipNames());
    this.animate();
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

    this.ocean.update(elapsed);
    this.ambient.update(elapsed, dt);

    if (this.player) {
      this.player.update(
        dt,
        this.cameraRig.azimuth,
        this.inspectedLandmark !== null || this.freeCamMode
      );
      this.cameraRig.update(this.player.position, dt);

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
      this.callbacks.onProximityChange(this.freeCamMode ? null : closest, this.player.position);
    }

    this.renderer.render(this.scene, this.cameraRig.camera);
  };
}
