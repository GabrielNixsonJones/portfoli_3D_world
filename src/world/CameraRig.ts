import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export interface FreeCamInfo {
  active: boolean;
  x: number;
  y: number;
  z: number;
  speed: number;
}

/**
 * Smooth Coastal-World-style follow camera with gentle drag orbit,
 * scroll zoom, automatic landmark focus framing, and a 6-DOF dev Free Camera.
 */
export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private yaw = 0.34;
  private pitch = 0.33;
  private distance = 13.5;
  private targetYaw = 0.34;
  private targetPitch = 0.33;
  private targetDistance = 13.5;
  private clampedDistance = 13.5;

  private readonly currentTarget = new THREE.Vector3();
  private readonly desiredTarget = new THREE.Vector3();
  private readonly focusPos = new THREE.Vector3();
  private readonly focusOffset = new THREE.Vector3();
  private isFocused = false;
  private overviewMode = false;
  private previewMode = false;
  private freeCamMode = false;
  private portalMode = true;
  private portalProgress = 0;
  private portalTargetProgress = 0;
  private showcasePointerX = 0;
  private showcasePointerY = 0;
  private smoothShowcasePtrX = 0;
  private smoothShowcasePtrY = 0;
  private entrySwoopActive = false;
  private entrySwoopElapsed = 0;
  private readonly entrySwoopDuration = (() => {
    const raw = Number(import.meta.env.VITE_WORLD_ENTRY_SWOOP_MS);
    return Number.isFinite(raw) && raw >= 150 && raw <= 10000 ? raw / 1000 : 0.95;
  })();
  private readonly entryStartPos = new THREE.Vector3();
  private readonly entryStartLook = new THREE.Vector3();
  private readonly portalCamPos = new THREE.Vector3(-1.05, 2.08, 82.45);
  private readonly portalLookAt = new THREE.Vector3(-1.12, 1.74, 78.0);
  // Continuous 5-chapter Sougen-style spline:
  // 0.00 Hero Portrait (Samurai on right third) -> 0.25 Craft Orbit (Samurai on left)
  // -> 0.50 Selected Works (Torii wide twilight) -> 0.74 Journey Panorama -> 0.90 Portal Dive -> 1.00 Gameplay Follow
  private readonly portalPosCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.05, 2.08, 82.45),
    new THREE.Vector3(2.85, 2.28, 81.85),
    new THREE.Vector3(-6.8, 4.95, 85.8),
    new THREE.Vector3(22.0, 22.5, 106.5),
    new THREE.Vector3(7.4, 10.6, 96.4),
    new THREE.Vector3(4.26, 6.50, 90.04),
  ]);
  private readonly portalLookCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.12, 1.74, 78.0),
    new THREE.Vector3(1.32, 1.76, 76.2),
    new THREE.Vector3(0.4, 3.85, 56.0),
    new THREE.Vector3(0.0, 6.2, 34.0),
    new THREE.Vector3(0.0, 2.55, 74.0),
    new THREE.Vector3(0.0, 2.13, 78.0),
  ]);
  private readonly tmpPortalPos = new THREE.Vector3();
  private readonly tmpPortalLook = new THREE.Vector3();
  private readonly tmpGameplayPos = new THREE.Vector3();
  private readonly tmpGameplayLook = new THREE.Vector3();

  private readonly freePos = new THREE.Vector3();
  private readonly freeVel = new THREE.Vector3();
  private freeYaw = 0;
  private freePitch = 0;
  private freeTargetYaw = 0;
  private freeTargetPitch = 0;
  private freeSpeed = 24;
  private readonly freeKeys = new Set<string>();
  private readonly freeForward = new THREE.Vector3();
  private readonly freeRight = new THREE.Vector3();
  private readonly freeMove = new THREE.Vector3();
  private readonly worldUp = new THREE.Vector3(0, 1, 0);

  private occluders: THREE.Mesh[] = [];
  private readonly tmpCamDir = new THREE.Vector3();
  private readonly tmpWorldRay = new THREE.Ray();
  private readonly tmpLocalRay = new THREE.Ray();
  private readonly tmpInvMat = new THREE.Matrix4();
  private readonly tmpInstMat = new THREE.Matrix4();
  private readonly tmpInstWorldMat = new THREE.Matrix4();

  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  public dragDelta = 0;

  constructor(aspect: number, domElement: HTMLElement) {
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.3, 900);
    this.attachEvents(domElement);
  }

  public setOccluders(meshes: THREE.Mesh[]): void {
    this.occluders = meshes;
  }

  public get azimuth(): number {
    return this.yaw;
  }

  public snapTo(target: THREE.Vector3): void {
    this.currentTarget.copy(target);
    this.desiredTarget.copy(target);
    this.updateCameraTransform(1.0);
  }

  public setFocus(targetPos: THREE.Vector3, offset: [number, number, number]): void {
    this.isFocused = true;
    this.focusPos.copy(targetPos);
    this.focusOffset.set(offset[0], offset[1], offset[2]);
  }

  public clearFocus(): void {
    this.isFocused = false;
  }

  public setPortalMode(enabled: boolean): void {
    this.portalMode = enabled;
    this.entrySwoopActive = false;
    if (enabled) {
      this.isDragging = false;
      this.freeCamMode = false;
      this.isFocused = false;
    }
  }

  public setPortalProgress(progress: number): void {
    this.portalTargetProgress = THREE.MathUtils.clamp(progress, 0, 1);
  }

  public setShowcasePointer(nx: number, ny: number): void {
    this.showcasePointerX = THREE.MathUtils.clamp(nx, -1, 1);
    this.showcasePointerY = THREE.MathUtils.clamp(ny, -1, 1);
  }

  public startWorldEntrySwoop(): void {
    this.entryStartPos.copy(this.camera.position);
    this.entryStartLook.copy(this.portalLookAt);
    this.portalMode = false;
    this.entrySwoopActive = true;
    this.entrySwoopElapsed = 0;
    this.targetYaw = 0.34;
    this.targetPitch = 0.33;
    this.targetDistance = 13.5;
    this.yaw = 0.34;
    this.pitch = 0.33;
    this.distance = 13.5;
    this.clampedDistance = 13.5;
  }

  public get isFreeCam(): boolean {
    return this.freeCamMode;
  }

  public getFreeCamInfo(): FreeCamInfo {
    return {
      active: this.freeCamMode,
      x: this.camera.position.x,
      y: this.camera.position.y,
      z: this.camera.position.z,
      speed: this.freeSpeed,
    };
  }

  public setFreeCam(enabled: boolean): void {
    if (enabled === this.freeCamMode) return;
    this.freeCamMode = enabled;
    this.freeKeys.clear();
    this.freeVel.set(0, 0, 0);

    if (enabled) {
      this.freePos.copy(this.camera.position);
      this.camera.getWorldDirection(this.tmpCamDir);
      this.freePitch = Math.asin(THREE.MathUtils.clamp(this.tmpCamDir.y, -0.999, 0.999));
      this.freeYaw = Math.atan2(-this.tmpCamDir.x, -this.tmpCamDir.z);
      this.freeTargetYaw = this.freeYaw;
      this.freeTargetPitch = this.freePitch;
    }
  }

  public setOverviewMode(enabled: boolean): void {
    this.overviewMode = enabled;
    if (this.previewMode) return;
    if (enabled) {
      this.targetDistance = 66;
      this.targetPitch = 0.56;
    } else {
      this.targetDistance = 18;
      this.targetPitch = 0.54;
    }
  }

  public setPreviewCamera(enabled: boolean, playerYaw?: number): void {
    this.previewMode = enabled;
    if (enabled) {
      this.targetDistance = 4.6;
      this.targetPitch = 0.22;
      if (playerYaw !== undefined) {
        this.targetYaw = playerYaw + 0.45;
      }
    } else {
      this.setOverviewMode(this.overviewMode);
    }
  }

  public update(playerPos: THREE.Vector3, dt: number, suppressOcclusion = false): void {
    const safeDt = Math.min(dt, 0.05);

    if (this.portalMode) {
      // Smoothly scrub camera along 5-chapter Sougen spline + subtle cursor parallax on Hero
      const scrubSmooth = 1.0 - Math.exp(-6.5 * safeDt);
      this.portalProgress += (this.portalTargetProgress - this.portalProgress) * scrubSmooth;
      const ptrSmooth = 1.0 - Math.exp(-5.0 * safeDt);
      this.smoothShowcasePtrX += (this.showcasePointerX - this.smoothShowcasePtrX) * ptrSmooth;
      this.smoothShowcasePtrY += (this.showcasePointerY - this.smoothShowcasePtrY) * ptrSmooth;

      const t = THREE.MathUtils.clamp(this.portalProgress, 0, 1);
      this.portalPosCurve.getPoint(t, this.tmpPortalPos);
      this.portalLookCurve.getPoint(t, this.tmpPortalLook);

      const heroWeight = Math.max(0, 1 - t * 2.2);
      const now = performance.now() * 0.001;
      // Mysterious breathing sway + cursor-reactive parallax
      this.tmpPortalPos.x += this.smoothShowcasePtrX * 0.34 * heroWeight + Math.sin(now * 0.55) * 0.14;
      this.tmpPortalPos.y += -this.smoothShowcasePtrY * 0.16 * heroWeight + Math.cos(now * 0.42) * 0.08;

      this.portalCamPos.lerp(this.tmpPortalPos, 1.0 - Math.exp(-8.5 * safeDt));
      this.portalLookAt.lerp(this.tmpPortalLook, 1.0 - Math.exp(-8.5 * safeDt));
      this.camera.position.copy(this.portalCamPos);
      this.camera.lookAt(this.portalLookAt);
      return;
    }

    if (this.entrySwoopActive) {
      this.entrySwoopElapsed += safeDt;
      const u = THREE.MathUtils.clamp(this.entrySwoopElapsed / this.entrySwoopDuration, 0, 1);
      // Silky quintic ease-out into exact gameplay follow framing
      const ease = 1 - Math.pow(1 - u, 4);

      this.tmpGameplayLook.set(playerPos.x, playerPos.y + 1.45, playerPos.z);
      const horiz = Math.cos(this.pitch) * this.distance;
      const vert = Math.sin(this.pitch) * this.distance;
      this.tmpGameplayPos.set(
        this.tmpGameplayLook.x + Math.sin(this.yaw) * horiz,
        this.tmpGameplayLook.y + vert,
        this.tmpGameplayLook.z + Math.cos(this.yaw) * horiz
      );

      this.camera.position.lerpVectors(this.entryStartPos, this.tmpGameplayPos, ease);
      this.currentTarget.lerpVectors(this.entryStartLook, this.tmpGameplayLook, ease);
      this.camera.lookAt(this.currentTarget);

      if (u >= 1) {
        this.entrySwoopActive = false;
        this.desiredTarget.copy(this.tmpGameplayLook);
        this.currentTarget.copy(this.tmpGameplayLook);
      }
      return;
    }

    if (this.freeCamMode) {
      this.updateFreeCam(safeDt);
      return;
    }

    const smooth = 1.0 - Math.exp(-7.5 * safeDt);
    if (this.isFocused) {
      this.desiredTarget.copy(this.focusPos).add(new THREE.Vector3(0, 2.2, 0));
      this.currentTarget.lerp(this.desiredTarget, smooth);

      const desiredCamPos = this.focusPos.clone().add(this.focusOffset);
      this.camera.position.lerp(desiredCamPos, smooth);
      this.camera.lookAt(this.currentTarget);
      return;
    }

    this.yaw += (this.targetYaw - this.yaw) * smooth;
    this.pitch += (this.targetPitch - this.pitch) * smooth;
    this.distance += (this.targetDistance - this.distance) * smooth;

    this.desiredTarget.set(playerPos.x, playerPos.y + (this.previewMode ? 1.0 : 1.45), playerPos.z);
    this.currentTarget.lerp(this.desiredTarget, smooth);

    // Spring-arm raycast (DoubleSide BVH) so camera never clips inside gates, roofs, or walls
    // Suppressed during rapid high-arc teleport flights so camera glides smoothly without snapping over roofs
    let desiredDist = this.distance;
    if (!this.overviewMode && !suppressOcclusion && this.occluders.length > 0) {
      const horiz = Math.cos(this.pitch) * this.distance;
      const vert = Math.sin(this.pitch) * this.distance;
      this.tmpCamDir.set(
        Math.sin(this.yaw) * horiz,
        vert,
        Math.cos(this.yaw) * horiz
      ).normalize();

      this.tmpWorldRay.set(this.currentTarget, this.tmpCamDir);
      let minHitDist = this.distance;

      for (const mesh of this.occluders) {
        const bvh = (mesh.geometry as THREE.BufferGeometry & { boundsTree?: MeshBVH }).boundsTree;
        if (!bvh) continue;

        if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
          const inst = mesh as THREE.InstancedMesh;
          for (let i = 0; i < inst.count; i++) {
            inst.getMatrixAt(i, this.tmpInstMat);
            this.tmpInstWorldMat.multiplyMatrices(inst.matrixWorld, this.tmpInstMat);
            this.tmpInvMat.copy(this.tmpInstWorldMat).invert();
            this.tmpLocalRay.copy(this.tmpWorldRay).applyMatrix4(this.tmpInvMat);
            const localDirLen = this.tmpLocalRay.direction.length();
            if (localDirLen < 1e-6) continue;
            this.tmpLocalRay.direction.divideScalar(localDirLen);
            const hit = bvh.raycastFirst(
              this.tmpLocalRay,
              THREE.DoubleSide,
              0.25 * localDirLen,
              minHitDist * localDirLen
            );
            if (hit) {
              const worldDist = hit.distance / localDirLen;
              if (worldDist < minHitDist) {
                minHitDist = worldDist;
              }
            }
          }
        } else {
          this.tmpInvMat.copy(mesh.matrixWorld).invert();
          this.tmpLocalRay.copy(this.tmpWorldRay).applyMatrix4(this.tmpInvMat);
          const hit = bvh.raycastFirst(this.tmpLocalRay, THREE.DoubleSide, 0.25, minHitDist);
          if (hit && hit.distance < minHitDist) {
            minHitDist = hit.distance;
          }
        }
      }

      if (minHitDist < this.distance) {
        desiredDist = Math.max(2.0, minHitDist - 0.55);
      }
    }

    // Pull in smoothly when occluded; glide back out smoothly when clear
    const armRate = desiredDist < this.clampedDistance ? 16.0 : 5.5;
    this.clampedDistance += (desiredDist - this.clampedDistance) * (1.0 - Math.exp(-armRate * safeDt));

    this.updateCameraTransform(1.0);
  }

  private updateCameraTransform(_smooth: number): void {
    const d = this.clampedDistance;
    const horiz = Math.cos(this.pitch) * d;
    const vert = Math.sin(this.pitch) * d;
    this.camera.position.set(
      this.currentTarget.x + Math.sin(this.yaw) * horiz,
      this.currentTarget.y + vert,
      this.currentTarget.z + Math.cos(this.yaw) * horiz
    );
    this.camera.lookAt(this.currentTarget);
  }

  private updateFreeCam(dt: number): void {
    const rotSmooth = 1.0 - Math.exp(-20.0 * dt);
    this.freeYaw += (this.freeTargetYaw - this.freeYaw) * rotSmooth;
    this.freePitch += (this.freeTargetPitch - this.freePitch) * rotSmooth;

    this.camera.rotation.set(this.freePitch, this.freeYaw, 0, 'YXZ');
    this.camera.getWorldDirection(this.freeForward).normalize();
    this.freeRight.crossVectors(this.freeForward, this.worldUp).normalize();

    this.freeMove.set(0, 0, 0);
    if (this.freeKeys.has('KeyW') || this.freeKeys.has('ArrowUp')) {
      this.freeMove.add(this.freeForward);
    }
    if (this.freeKeys.has('KeyS') || this.freeKeys.has('ArrowDown')) {
      this.freeMove.sub(this.freeForward);
    }
    if (this.freeKeys.has('KeyD') || this.freeKeys.has('ArrowRight')) {
      this.freeMove.add(this.freeRight);
    }
    if (this.freeKeys.has('KeyA') || this.freeKeys.has('ArrowLeft')) {
      this.freeMove.sub(this.freeRight);
    }
    if (this.freeKeys.has('Space') || this.freeKeys.has('KeyE')) {
      this.freeMove.y += 1;
    }
    if (
      this.freeKeys.has('KeyQ') ||
      this.freeKeys.has('ControlLeft') ||
      this.freeKeys.has('ControlRight')
    ) {
      this.freeMove.y -= 1;
    }

    const boost =
      this.freeKeys.has('ShiftLeft') || this.freeKeys.has('ShiftRight') ? 2.8 : 1.0;

    if (this.freeMove.lengthSq() > 0) {
      this.freeMove.normalize().multiplyScalar(this.freeSpeed * boost);
    }

    const moveSmooth = 1.0 - Math.exp(-12.0 * dt);
    this.freeVel.lerp(this.freeMove, moveSmooth);
    this.freePos.addScaledVector(this.freeVel, dt);
    this.freePos.y = THREE.MathUtils.clamp(this.freePos.y, -4, 240);

    this.camera.position.copy(this.freePos);
  }

  private attachEvents(el: HTMLElement): void {
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    el.addEventListener('pointerdown', (e) => {
      if (this.portalMode || this.entrySwoopActive) return;
      if (e.button === 0 || e.button === 2) {
        this.isDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.dragDelta = 0;
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      if (!this.freeCamMode && this.isFocused) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.dragDelta += Math.hypot(dx, dy);

      if (this.freeCamMode) {
        this.freeTargetYaw -= dx * 0.0045;
        this.freeTargetPitch = THREE.MathUtils.clamp(
          this.freeTargetPitch - dy * 0.0045,
          -1.48,
          1.48
        );
      } else {
        this.targetYaw -= dx * 0.0055;
        this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dy * 0.004, 0.25, 1.15);
      }
    });

    window.addEventListener('pointerup', () => {
      this.isDragging = false;
    });

    el.addEventListener(
      'wheel',
      (e) => {
        if (this.portalMode || this.entrySwoopActive) return;
        if (this.freeCamMode) {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
          this.freeSpeed = THREE.MathUtils.clamp(this.freeSpeed * factor, 2, 120);
          return;
        }
        if (this.isFocused) return;
        e.preventDefault();
        const minD = this.previewMode ? 2.4 : 10;
        this.targetDistance = THREE.MathUtils.clamp(this.targetDistance + e.deltaY * 0.022, minD, 95);
      },
      { passive: false }
    );

    window.addEventListener('keydown', (e) => {
      if (!this.freeCamMode) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      this.freeKeys.add(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow')) {
        e.preventDefault();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.freeKeys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.isDragging = false;
      this.freeKeys.clear();
    });
  }
}
