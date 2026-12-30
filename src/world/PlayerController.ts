import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

export type AnimState = string;

interface EyeColorPalette {
  core: string;
  main: string;
  outer: string;
  spriteTint: string;
  light: string;
}

function resolveSamuraiEyePalette(raw: string | undefined): EyeColorPalette {
  const key = (raw ?? 'cyan').trim().toLowerCase();
  if (key === 'amber' || key === 'gold' || key === 'orange' || key === 'image') {
    // Warm glowing amber-gold matching the mecha-samurai eyes in the reference artwork
    return {
      core: '#fff5d1',
      main: '#ffae24',
      outer: '#ff6a00',
      spriteTint: '#ffbe45',
      light: '#ff9d1c',
    };
  }
  if (key === 'cyan' || key === 'blue' || key === 'cyan-blue' || key === '') {
    return {
      core: '#dcffff',
      main: '#00eeff',
      outer: '#0096ff',
      spriteTint: '#4cf4ff',
      light: '#00e8ff',
    };
  }
  // Custom hex / CSS color support: derive harmonious bright core + deep outer halo
  const base = new THREE.Color();
  try {
    base.set(key);
  } catch {
    return resolveSamuraiEyePalette('cyan');
  }
  const core = base.clone().lerp(new THREE.Color('#ffffff'), 0.78);
  const outer = base.clone().multiplyScalar(0.68);
  const spriteTint = base.clone().lerp(new THREE.Color('#ffffff'), 0.25);
  return {
    core: `#${core.getHexString()}`,
    main: `#${base.getHexString()}`,
    outer: `#${outer.getHexString()}`,
    spriteTint: `#${spriteTint.getHexString()}`,
    light: `#${base.getHexString()}`,
  };
}

const CORE_CLIPS = ['Idle', 'IdleLook', 'Walk', 'Run', 'Jump', 'JumpRun', 'Emote'];

export interface PreviewInfo {
  active: boolean;
  clip: string;
  time: number;
  duration: number;
  paused: boolean;
  speed: number;
}

export class PlayerController {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3();
  private mixer!: THREE.AnimationMixer;
  private characterRoot: THREE.Object3D | null = null;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly clipOrder: string[] = [];
  private currentAnim: string = 'Idle';
  private idleTimer = 0;

  // Dev animation preview state
  private previewMode = false;
  private previewClip = 'Idle';
  private previewPaused = false;
  private previewSpeed = 1.0;

  private readonly keys = new Set<string>();
  private virtualMove = new THREE.Vector2(0, 0);
  private virtualRun = false;

  private clickTarget: THREE.Vector3 | null = null;
  private readonly clickMarker: THREE.Mesh;
  private clickMarkerLife = 0;

  private yaw = 0;
  private currentSpeed = 0;
  private smoothedAnimSpeed = 0;
  private sprintLean = 0;
  private turnBank = 0;
  private readonly lastMoveDir = new THREE.Vector3(0, 0, 1);
  private verticalVel = 0;
  private isGrounded = true;
  private jumpLockTimer = 0;
  private emoteLockTimer = 0;
  private inputPaused = false;
  private showcaseMode = false;
  private showcasePointerX = 0;
  private showcasePointerY = 0;
  private showcaseScrollProgress = 0;
  private showcaseSmoothPointerX = 0;
  private showcaseSmoothPointerY = 0;
  private headBone: THREE.Object3D | null = null;
  private spineBone: THREE.Object3D | null = null;
  private eyeGlowMat: THREE.MeshStandardMaterial | null = null;
  private readonly eyePalette: EyeColorPalette = resolveSamuraiEyePalette(import.meta.env.VITE_SAMURAI_EYE_COLOR);
  private readonly eyeFlareSprites: { sprite: THREE.Sprite; baseScaleX: number; baseScaleY: number }[] = [];
  private eyeLight: THREE.PointLight | null = null;
  private readonly spawnPosition = new THREE.Vector3();
  private readonly spawnYaw: number;

  private readonly walkBvh: MeshBVH;
  private readonly obsBvh: MeshBVH;
  private readonly waterLevel: number;
  private readonly radius = 0.38;
  private readonly walkSpeed = 1.85;
  private readonly runSpeed = 4.85;
  private readonly baseWalkStrideSpeed = 1.65;
  private readonly baseRunStrideSpeed = 4.35;

  private readonly tmpRay = new THREE.Ray();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpClosest = new THREE.Vector3();
  private readonly tmpSphere = new THREE.Sphere();

  constructor(
    samuraiScene: THREE.Object3D,
    animations: THREE.AnimationClip[],
    walkBvh: MeshBVH,
    obsBvh: MeshBVH,
    spawnPos: [number, number, number],
    spawnYaw: number,
    waterLevel: number,
    scene: THREE.Scene
  ) {
    this.walkBvh = walkBvh;
    this.obsBvh = obsBvh;
    this.waterLevel = waterLevel;
    this.yaw = spawnYaw;
    this.spawnYaw = spawnYaw;
    this.spawnPosition.set(spawnPos[0], spawnPos[1], spawnPos[2]);

    this.position.set(spawnPos[0], spawnPos[2] !== undefined ? spawnPos[1] : 1.0, spawnPos[2]);
    this.group.position.copy(this.position);
    scene.add(this.group);

    // Click-to-move ground ripple ring
    const ringGeo = new THREE.RingGeometry(0.38, 0.54, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
    });
    this.clickMarker = new THREE.Mesh(ringGeo, ringMat);
    scene.add(this.clickMarker);

    this.setCharacter(samuraiScene, animations);
    this.snapToGround();
    this.attachKeyboard();
  }

  public setCharacter(samuraiScene: THREE.Object3D, animations: THREE.AnimationClip[]): void {
    if (this.characterRoot) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.characterRoot);
      this.group.remove(this.characterRoot);
    }
    this.characterRoot = samuraiScene;
    this.headBone = null;
    this.spineBone = null;
    this.eyeGlowMat = null;
    this.eyeLight = null;
    this.eyeFlareSprites.length = 0;
    this.actions.clear();
    this.clipOrder.length = 0;
    this.previewMode = false;
    this.currentAnim = 'Idle';
    this.idleTimer = 0;
    let eyeMesh: THREE.Mesh | null = null;
    samuraiScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && m.name === 'SamuraiEyesCyanGlow' && 'emissive' in m) {
            const std = m as THREE.MeshStandardMaterial;
            std.color.set(this.eyePalette.core);
            std.emissive.set(this.eyePalette.main);
            std.emissiveIntensity = 3.8;
            std.roughness = 0.08;
            std.metalness = 0.0;
            std.toneMapped = false;
            std.needsUpdate = true;
            this.eyeGlowMat = std;
            eyeMesh = mesh;
          }
        }
      }
      const lower = child.name.toLowerCase();
      if (!this.headBone && (lower === 'head' || lower.endsWith('head') || lower.includes('head_')) && !lower.includes('headtop') && !lower.includes('end')) {
        this.headBone = child;
      } else if (!this.spineBone && (lower.includes('spine2') || lower.includes('chest') || lower.includes('upperchest'))) {
        this.spineBone = child;
      }
    });

    this.group.add(samuraiScene);
    if (eyeMesh) this.attachCyanEyeGlowRig(eyeMesh);
    this.mixer = new THREE.AnimationMixer(samuraiScene);
    const seenNames: string[] = [];
    for (const clip of animations) {
      const name = clip.name;
      seenNames.push(name);
      const act = this.mixer.clipAction(clip);
      if (name === 'Jump' || name === 'JumpRun' || name === 'Emote' || name === 'IdleLook') {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
      } else {
        act.setLoop(THREE.LoopRepeat, Infinity);
      }
      this.actions.set(name, act);
    }

    const coreSet = new Set(CORE_CLIPS);
    const coreSorted = CORE_CLIPS.filter((c) => this.actions.has(c));
    const extraSorted = seenNames.filter((n) => !coreSet.has(n)).sort((a, b) => a.localeCompare(b));
    this.clipOrder.push(...coreSorted, ...extraSorted);

    this.mixer.addEventListener('finished', (e) => {
      if (!this.previewMode && e.action === this.actions.get('IdleLook')) {
        this.transitionTo(this.showcaseMode ? 'Idle' : this.gameplayIdleClip, 0.35);
      }
    });

    this.transitionTo('Idle', 0.0);
  }

  public getClipNames(): string[] {
    return this.clipOrder;
  }

  public get heading(): number {
    return this.yaw;
  }

  public getGroundHeightAt(x: number, yHint: number, z: number): number {
    const hit = this.sampleGroundHeight(x, yHint + 8.0, z);
    return hit !== null ? hit : yHint;
  }

  /**
   * Finds the nearest dry, walkable, obstacle-free landing position around a target point
   * (checking exact center first so narrow bridges, piers, and open pavilions land dead-center,
   * while solid buildings/pagodas automatically step onto their adjacent open plaza).
   */
  public findSafeLanding(targetX: number, targetY: number, targetZ: number): THREE.Vector3 {
    const exactY = this.checkSafeLandingSpot(targetX, targetY, targetZ);
    if (exactY !== null) {
      return new THREE.Vector3(targetX, exactY, targetZ);
    }

    const dirs: Array<[number, number]> = [
      [0, 1],
      [-1, 0],
      [1, 0],
      [0, -1],
      [-0.707, 0.707],
      [0.707, 0.707],
      [-0.707, -0.707],
      [0.707, -0.707],
    ];
    for (const r of [2.6, 3.8, 5.0, 5.8, 6.8]) {
      for (const [dx, dz] of dirs) {
        const cx = targetX + dx * r;
        const cz = targetZ + dz * r;
        const gy = this.checkSafeLandingSpot(cx, targetY, cz);
        if (gy !== null) {
          return new THREE.Vector3(cx, gy, cz);
        }
      }
    }

    return new THREE.Vector3(targetX, this.getGroundHeightAt(targetX, targetY, targetZ), targetZ);
  }

  private checkSafeLandingSpot(x: number, yHint: number, z: number): number | null {
    // 1. Must hit a dry walkable surface close to the landmark elevation (never drop off a bridge/cliff into water)
    const groundY = this.sampleGroundHeight(x, yHint + 3.5, z);
    if (groundY === null) return null;
    if (groundY <= this.waterLevel + 0.45) return null;
    if (Math.abs(groundY - yHint) > 2.6) return null;

    // 2. Verify surrounding footing so we don't spawn perched on a railing edge or cliff rim
    const pad = 0.45;
    for (const [ox, oz] of [
      [pad, 0],
      [-pad, 0],
      [0, pad],
      [0, -pad],
    ]) {
      const ng = this.sampleGroundHeight(x + ox, groundY + 1.5, z + oz);
      if (ng === null || ng <= this.waterLevel + 0.35 || Math.abs(ng - groundY) > 0.85) {
        return null;
      }
    }

    // 3. Reject if inside or underneath a solid obstacle box (e.g., pagoda base plinth or building body)
    this.tmpRay.origin.set(x, groundY + 9.0, z);
    this.tmpRay.direction.set(0, -1, 0);
    const obsTopHit = this.obsBvh.raycastFirst(this.tmpRay, THREE.DoubleSide, 0, 8.85);
    if (obsTopHit && obsTopHit.point.y >= groundY + 0.15) {
      return null;
    }

    // 4. Horizontal clearance sphere against walls, rails, pillars, and trees
    const checkR = this.radius + 0.32;
    this.tmpSphere.center.set(x, groundY + 0.78, z);
    this.tmpSphere.radius = checkR;
    let blocked = false;
    this.obsBvh.shapecast({
      intersectsBounds: (box) => !blocked && box.intersectsSphere(this.tmpSphere),
      intersectsTriangle: (tri) => {
        if (blocked) return true;
        tri.closestPointToPoint(this.tmpSphere.center, this.tmpClosest);
        if (this.tmpSphere.center.distanceTo(this.tmpClosest) < checkR) {
          blocked = true;
          return true;
        }
        return false;
      },
    });
    if (blocked) return null;

    return groundY;
  }

  public getClipDuration(name: string): number {
    return this.actions.get(name)?.getClip().duration ?? 0;
  }

  public startPreview(clipName: string): void {
    const act = this.actions.get(clipName);
    if (!act) return;
    this.previewMode = true;
    this.previewClip = clipName;
    this.clickTarget = null;
    this.idleTimer = 0;

    // Loop continuously while previewing in dev mode
    act.setLoop(THREE.LoopRepeat, Infinity);
    act.clampWhenFinished = false;

    const prevAct = this.actions.get(this.currentAnim);
    this.currentAnim = clipName;
    act.reset().setEffectiveTimeScale(this.previewPaused ? 0 : this.previewSpeed).setEffectiveWeight(1).play();
    if (prevAct && prevAct !== act) {
      prevAct.crossFadeTo(act, 0.16, true);
    }
  }

  public stopPreview(): void {
    if (!this.previewMode) return;
    this.previewMode = false;
    this.previewPaused = false;
    this.previewSpeed = 1.0;

    // Restore LoopOnce rules on one-shot gameplay clips
    for (const oneShot of ['Jump', 'JumpRun', 'Emote', 'IdleLook']) {
      const act = this.actions.get(oneShot);
      if (act) {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
        act.setEffectiveTimeScale(1);
      }
    }
    this.transitionTo(this.showcaseMode ? 'Idle' : this.gameplayIdleClip, 0.25);
  }

  private get gameplayIdleClip(): string {
    return this.actions.has('IdleAlt') ? 'IdleAlt' : 'Idle';
  }

  public setPreviewPaused(paused: boolean): void {
    this.previewPaused = paused;
    const act = this.actions.get(this.previewClip);
    if (act && this.previewMode) {
      act.setEffectiveTimeScale(paused ? 0 : this.previewSpeed);
    }
  }

  public setPreviewSpeed(speed: number): void {
    this.previewSpeed = speed;
    const act = this.actions.get(this.previewClip);
    if (act && this.previewMode && !this.previewPaused) {
      act.setEffectiveTimeScale(speed);
    }
  }

  public scrubPreview(ratio: number): void {
    if (!this.previewMode) return;
    const act = this.actions.get(this.previewClip);
    if (!act) return;
    const dur = Math.max(act.getClip().duration, 0.001);
    act.time = THREE.MathUtils.clamp(ratio, 0, 1) * dur;
    this.mixer.update(0);
  }

  public getPreviewInfo(): PreviewInfo {
    const act = this.actions.get(this.previewClip);
    const dur = act ? act.getClip().duration : 0;
    const t = act ? (dur > 0 ? act.time % dur : 0) : 0;
    return {
      active: this.previewMode,
      clip: this.previewClip,
      time: t,
      duration: dur,
      paused: this.previewPaused,
      speed: this.previewSpeed,
    };
  }

  public setVirtualInput(x: number, y: number, running: boolean): void {
    this.virtualMove.set(x, y);
    this.virtualRun = running;
    if (Math.hypot(x, y) > 0.1) {
      this.clickTarget = null;
    }
  }

  public setClickTarget(worldPoint: THREE.Vector3): void {
    this.clickTarget = worldPoint.clone();
    this.clickMarker.position.set(worldPoint.x, worldPoint.y + 0.08, worldPoint.z);
    this.clickMarkerLife = 0.85;
  }

  public setInputPaused(paused: boolean): void {
    this.inputPaused = paused;
    if (paused) {
      this.keys.clear();
      this.clickTarget = null;
    }
  }

  public setShowcaseMode(enabled: boolean, resetToDais = false): void {
    this.showcaseMode = enabled;
    if (enabled) {
      this.clickTarget = null;
      this.currentSpeed = 0;
      this.verticalVel = 0;
      this.isGrounded = true;
      if (resetToDais) {
        this.position.copy(this.spawnPosition);
        this.snapToGround();
        this.group.position.copy(this.position);
      }
      // Face slightly toward viewer's left (toward the hero title) like the sumi-e samurai painting
      this.yaw = -0.52;
      this.group.rotation.set(0, this.yaw, 0, 'YXZ');
      this.transitionTo('Idle', 0.25);
    } else {
      // Smoothly face North toward the Harbor Torii & relax into the exploration standing idle (IdleAlt)
      this.yaw = this.spawnYaw;
      this.group.rotation.set(0, this.yaw, 0, 'YXZ');
      this.idleTimer = 0;
      this.transitionTo(this.gameplayIdleClip, 0.55);
    }
  }

  public setShowcasePointer(nx: number, ny: number): void {
    this.showcasePointerX = THREE.MathUtils.clamp(nx, -1, 1);
    this.showcasePointerY = THREE.MathUtils.clamp(ny, -1, 1);
  }

  public setShowcaseScroll(progress: number): void {
    this.showcaseScrollProgress = THREE.MathUtils.clamp(progress, 0, 1);
  }

  public playAwakeningPose(): void {
    if (!this.showcaseMode) return;
    // Stay proudly in the folded-arms Idle loop during the majestic Hero Awakening
    this.idleTimer = 0;
    this.transitionTo('Idle', 0.25);
  }

  public triggerJump(): void {
    if (this.inputPaused || this.previewMode) return;
    if (!this.isGrounded || this.jumpLockTimer > 0) return;
    this.isGrounded = false;
    this.verticalVel = 7.4;
    this.jumpLockTimer = 0.72;
    this.emoteLockTimer = 0;
    this.idleTimer = 0;
    const isMoving = this.keys.size > 0 || this.clickTarget !== null || this.virtualMove.length() > 0.1;
    this.transitionTo(isMoving && this.actions.has('JumpRun') ? 'JumpRun' : 'Jump', 0.12);
  }

  public triggerEmote(): void {
    if (this.inputPaused || this.previewMode) return;
    if (!this.isGrounded || this.emoteLockTimer > 0) return;
    if (this.actions.has('Emote')) {
      this.emoteLockTimer = 1.4;
      this.idleTimer = 0;
      this.clickTarget = null;
      this.transitionTo('Emote', 0.18);
    }
  }

  public teleportTo(pos: [number, number, number]): void {
    this.clickTarget = null;
    this.currentSpeed = 0;
    this.sprintLean = 0;
    this.verticalVel = 0;
    this.isGrounded = true;
    this.position.set(pos[0], pos[1] + 1.5, pos[2]);
    this.snapToGround();
    this.group.position.copy(this.position);
  }

  public update(dt: number, cameraAzimuth: number, paused: boolean): void {
    const safeDt = Math.min(dt, 0.05);

    // Subtle living cyan-blue sovereign eye pulse across all modes (Showcase, Gameplay, Preview)
    const eyePulse = 0.88 + 0.14 * Math.sin(performance.now() * 0.0022);
    if (this.eyeGlowMat) {
      this.eyeGlowMat.emissiveIntensity = 3.6 * eyePulse;
    }
    for (const item of this.eyeFlareSprites) {
      item.sprite.scale.set(item.baseScaleX * (0.94 + 0.08 * eyePulse), item.baseScaleY * (0.94 + 0.08 * eyePulse), 1);
      (item.sprite.material as THREE.SpriteMaterial).opacity = 0.78 * eyePulse;
    }
    if (this.eyeLight) {
      this.eyeLight.intensity = 1.45 * eyePulse;
    }

    if (this.previewMode) {
      this.mixer.update(safeDt);
      this.group.position.copy(this.position);
      this.group.rotation.y = this.yaw;
      return;
    }

    if (this.showcaseMode) {
      const lookSmooth = 1.0 - Math.exp(-5.5 * safeDt);
      this.showcaseSmoothPointerX += (this.showcasePointerX - this.showcaseSmoothPointerX) * lookSmooth;
      this.showcaseSmoothPointerY += (this.showcasePointerY - this.showcaseSmoothPointerY) * lookSmooth;

      // Face visitor with three-quarter poise during Hero/Craft/Works, then gracefully turn toward Torii Gate at Portal end
      const turnT = THREE.MathUtils.smoothstep(this.showcaseScrollProgress, 0.78, 0.99);
      const heroBaseYaw = -0.52 + this.showcaseSmoothPointerX * 0.24;
      const desiredYaw = THREE.MathUtils.lerp(heroBaseYaw, this.spawnYaw, turnT);
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * (1.0 - Math.exp(-6.0 * safeDt));

      this.transitionTo('Idle', 0.3);
      this.mixer.update(safeDt);

      // Subtle Sougen-style head & upper-torso cursor tracking (fades out as samurai turns toward Torii)
      const trackWeight = 1.0 - turnT;
      if (this.headBone && trackWeight > 0.01) {
        this.headBone.rotation.y += this.showcaseSmoothPointerX * 0.32 * trackWeight;
        this.headBone.rotation.x += this.showcaseSmoothPointerY * 0.14 * trackWeight;
      }
      if (this.spineBone && trackWeight > 0.01) {
        this.spineBone.rotation.y += this.showcaseSmoothPointerX * 0.12 * trackWeight;
      }

      this.group.position.copy(this.position);
      this.group.rotation.set(0, this.yaw, 0, 'YXZ');
      return;
    }

    if (this.clickMarkerLife > 0) {
      this.clickMarkerLife = Math.max(0, this.clickMarkerLife - safeDt);
      const t = 1 - this.clickMarkerLife / 0.85;
      this.clickMarker.scale.setScalar(0.7 + t * 1.1);
      (this.clickMarker.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
    }

    if (this.jumpLockTimer > 0) this.jumpLockTimer -= safeDt;
    if (this.emoteLockTimer > 0) this.emoteLockTimer -= safeDt;

    let moveX = 0;
    let moveZ = 0;
    let wantRun = this.virtualRun || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    if (!paused) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;

      if (this.virtualMove.lengthSq() > 0.01) {
        moveX += this.virtualMove.x;
        moveZ += this.virtualMove.y;
      }
    }

    const dir = new THREE.Vector3();
    if (Math.hypot(moveX, moveZ) > 0.05) {
      this.clickTarget = null;
      this.emoteLockTimer = 0;
      const inputAngle = Math.atan2(moveX, moveZ);
      const worldAngle = inputAngle + cameraAzimuth;
      dir.set(Math.sin(worldAngle), 0, Math.cos(worldAngle)).normalize();
    } else if (!paused && this.clickTarget) {
      const dx = this.clickTarget.x - this.position.x;
      const dz = this.clickTarget.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.55) {
        this.clickTarget = null;
      } else {
        dir.set(dx / dist, 0, dz / dist);
        if (dist > 11) wantRun = true;
      }
    }

    const moving = dir.lengthSq() > 0.01;
    const prevX = this.position.x;
    const prevZ = this.position.z;

    if (moving) {
      this.lastMoveDir.copy(dir);
    }

    const targetSpeed = moving ? (wantRun ? this.runSpeed : this.walkSpeed) : 0;
    const accelRate = targetSpeed > this.currentSpeed ? 12.5 : 16.5;
    this.currentSpeed += (targetSpeed - this.currentSpeed) * (1.0 - Math.exp(-accelRate * safeDt));
    if (!moving && this.currentSpeed < 0.05) {
      this.currentSpeed = 0;
    }

    let yawDelta = 0;
    if (this.currentSpeed > 0.05) {
      const moveVec = moving ? dir : this.lastMoveDir;
      const nextX = this.position.x + moveVec.x * this.currentSpeed * safeDt;
      const nextZ = this.position.z + moveVec.z * this.currentSpeed * safeDt;

      // Probe terrain height ahead so player stays on walkable land and cannot step off steep cliffs
      const canStepTo = (tx: number, tz: number): boolean => {
        const g = this.sampleGroundHeight(tx, this.position.y + 2.2, tz);
        if (g === null || g <= this.waterLevel + 0.15) return false;
        if (this.isGrounded) {
          if (this.position.y - g > 1.35) return false;
          if (g - this.position.y > 0.95) return false;
        }
        return true;
      };

      const lookX = nextX + moveVec.x * 0.35;
      const lookZ = nextZ + moveVec.z * 0.35;
      if (canStepTo(nextX, nextZ) && canStepTo(lookX, lookZ)) {
        this.position.x = nextX;
        this.position.z = nextZ;
      } else if (
        canStepTo(nextX, this.position.z) &&
        canStepTo(nextX + Math.sign(moveVec.x) * 0.35, this.position.z)
      ) {
        this.position.x = nextX;
      } else if (
        canStepTo(this.position.x, nextZ) &&
        canStepTo(this.position.x, nextZ + Math.sign(moveVec.z) * 0.35)
      ) {
        this.position.z = nextZ;
      } else {
        this.clickTarget = null;
        this.currentSpeed = 0;
      }

      this.resolveObstacles();

      if (moving) {
        const targetYaw = Math.atan2(dir.x, dir.z);
        let diff = targetYaw - this.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const turnRate = wantRun ? 11.0 : 13.5;
        const step = diff * (1.0 - Math.exp(-turnRate * safeDt));
        this.yaw += step;
        yawDelta = safeDt > 1e-4 ? step / safeDt : 0;
      }
    }

    const actualMoveDist = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
    const actualSpeed = safeDt > 1e-5 ? actualMoveDist / safeDt : 0;
    this.smoothedAnimSpeed += (actualSpeed - this.smoothedAnimSpeed) * (1.0 - Math.exp(-12.0 * safeDt));
    if (actualSpeed < 0.04 && !moving) {
      this.smoothedAnimSpeed *= Math.exp(-16.0 * safeDt);
    }

    // Vertical physics + ramp/bridge snapping
    const groundY = this.sampleGroundHeight(this.position.x, this.position.y + 2.5, this.position.z);
    if (!this.isGrounded) {
      this.verticalVel -= 20.0 * safeDt;
      this.position.y += this.verticalVel * safeDt;
      if (groundY !== null && this.position.y <= groundY) {
        this.position.y = groundY;
        this.verticalVel = 0;
        this.isGrounded = true;
      }
    } else if (groundY !== null) {
      const diffY = groundY - this.position.y;
      if (diffY >= 0 && diffY < 1.6) {
        const nextY = THREE.MathUtils.lerp(this.position.y, groundY, 1.0 - Math.exp(-32.0 * safeDt));
        this.position.y = Math.max(nextY, groundY - 0.03);
      } else if (diffY < 0 && diffY > -1.6) {
        this.position.y = THREE.MathUtils.lerp(this.position.y, groundY, 1.0 - Math.exp(-22.0 * safeDt));
      } else if (diffY <= -1.6) {
        this.isGrounded = false;
        this.verticalVel = 0;
      }
    }

    // Smooth locomotion state machine with speed hysteresis, matched foot cadence, and subtle turn banking
    const targetLean = 0.0;
    this.sprintLean += (targetLean - this.sprintLean) * (1.0 - Math.exp(-8.0 * safeDt));
    const runRatio = THREE.MathUtils.clamp((this.smoothedAnimSpeed - 1.8) / 3.0, 0, 1);
    const targetBank = THREE.MathUtils.clamp(-yawDelta * 0.022 * runRatio, -0.085, 0.085);
    this.turnBank += (targetBank - this.turnBank) * (1.0 - Math.exp(-10.0 * safeDt));

    if (this.isGrounded && this.jumpLockTimer <= 0 && this.emoteLockTimer <= 0) {
      if (this.smoothedAnimSpeed > 0.18 || (moving && actualSpeed > 0.12)) {
        this.idleTimer = 0;
        const wasRunning = this.currentAnim === 'Run';
        const nextState = wasRunning
          ? this.smoothedAnimSpeed > 2.25
            ? 'Run'
            : 'Walk'
          : this.smoothedAnimSpeed > 2.65
            ? 'Run'
            : 'Walk';

        const fadeDur =
          (this.currentAnim === 'Walk' && nextState === 'Run') ||
          (this.currentAnim === 'Run' && nextState === 'Walk')
            ? 0.28
            : 0.22;
        this.transitionTo(nextState, fadeDur);
        const activeAct = this.actions.get(nextState);
        if (activeAct) {
          if (nextState === 'Run') {
            activeAct.setEffectiveTimeScale(
              THREE.MathUtils.clamp(this.smoothedAnimSpeed / this.baseRunStrideSpeed, 0.80, 1.18)
            );
          } else {
            activeAct.setEffectiveTimeScale(
              THREE.MathUtils.clamp(this.smoothedAnimSpeed / this.baseWalkStrideSpeed, 0.65, 1.25)
            );
          }
        }
      } else {
        this.idleTimer += safeDt;
        // Normal exploration standing idle first; after standing still for 8s, cross arms into the Sovereign King Idle
        if (this.idleTimer >= 8.0 && this.actions.has('Idle')) {
          this.transitionTo('Idle', 0.75);
        } else {
          const stopFade = this.currentAnim === 'Run' ? 0.34 : 0.26;
          this.transitionTo(this.gameplayIdleClip, stopFade);
        }
      }
    }

    this.mixer.update(safeDt);
    this.group.position.copy(this.position);
    this.group.rotation.set(this.sprintLean, this.yaw, this.turnBank, 'YXZ');
  }

  private attachCyanEyeGlowRig(eyeMesh: THREE.Mesh | null): void {
    if (!this.headBone) return;
    this.group.updateMatrixWorld(true);

    // Derive exact world-space Left/Right eye centers directly from the exported SamuraiEyesCyanGlow vertices
    const leftSum = new THREE.Vector3();
    const rightSum = new THREE.Vector3();
    let leftCount = 0;
    let rightCount = 0;

    if (eyeMesh && eyeMesh.geometry.attributes.position) {
      const posAttr = eyeMesh.geometry.attributes.position;
      const vLocal = new THREE.Vector3();
      const vWorld = new THREE.Vector3();
      const groupInv = this.group.matrixWorld.clone().invert();
      for (let i = 0; i < posAttr.count; i++) {
        vLocal.fromBufferAttribute(posAttr, i);
        vWorld.copy(vLocal).applyMatrix4(eyeMesh.matrixWorld);
        const rel = vWorld.clone().applyMatrix4(groupInv);
        if (rel.x >= 0) {
          leftSum.add(vWorld);
          leftCount++;
        } else {
          rightSum.add(vWorld);
          rightCount++;
        }
      }
    }

    const headWorldScale = new THREE.Vector3();
    this.headBone.getWorldScale(headWorldScale);
    const invScale = 1 / Math.max(0.001, (headWorldScale.x + headWorldScale.y + headWorldScale.z) / 3);

    // Compute eye positions in headBone local space (fallback to measured Blender coordinates if needed)
    let leftHeadLocal: THREE.Vector3;
    let rightHeadLocal: THREE.Vector3;
    if (leftCount > 0 && rightCount > 0) {
      leftSum.divideScalar(leftCount);
      rightSum.divideScalar(rightCount);
      // Push 1.4cm forward along face normal (+Z in model/group space) so soft glow sits cleanly over lenses
      const fwdWorld = new THREE.Vector3(0, 0, 0.014).applyQuaternion(this.group.quaternion);
      leftHeadLocal = this.headBone.worldToLocal(leftSum.clone().add(fwdWorld));
      rightHeadLocal = this.headBone.worldToLocal(rightSum.clone().add(fwdWorld));
    } else {
      leftHeadLocal = new THREE.Vector3(0.036 * invScale, 0.105 * invScale, 0.115 * invScale);
      rightHeadLocal = new THREE.Vector3(-0.036 * invScale, 0.105 * invScale, 0.115 * invScale);
    }

    const glowTex = this.createEyeGlowTexture(this.eyePalette);
    const spriteW = 0.115 * invScale;
    const spriteH = 0.068 * invScale;

    for (const localPos of [leftHeadLocal, rightHeadLocal]) {
      const mat = new THREE.SpriteMaterial({
        map: glowTex,
        color: this.eyePalette.spriteTint,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(localPos);
      sprite.scale.set(spriteW, spriteH, 1);
      sprite.renderOrder = 12;
      this.headBone.add(sprite);
      this.eyeFlareSprites.push({ sprite, baseScaleX: spriteW, baseScaleY: spriteH });
    }

    // Subtle localized reflection light illuminating his golden mask cheeks & kabuto rim
    const midLocal = leftHeadLocal.clone().add(rightHeadLocal).multiplyScalar(0.5);
    const midWorld = this.headBone.localToWorld(midLocal.clone());
    const lightFwd = new THREE.Vector3(0, 0, 0.06).applyQuaternion(this.group.quaternion);
    const lightLocal = this.headBone.worldToLocal(midWorld.add(lightFwd));
    const eyePt = new THREE.PointLight(this.eyePalette.light, 1.45, 1.5, 2.0);
    eyePt.position.copy(lightLocal);
    this.headBone.add(eyePt);
    this.eyeLight = eyePt;
  }

  private createEyeGlowTexture(palette: EyeColorPalette): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);

    const toRgba = (hex: string, a: number): string => {
      const col = new THREE.Color(hex);
      return `rgba(${Math.round(col.r * 255)}, ${Math.round(col.g * 255)}, ${Math.round(col.b * 255)}, ${a})`;
    };

    // Wide soft outer aura
    const outer = ctx.createRadialGradient(64, 64, 2, 64, 64, 60);
    outer.addColorStop(0.0, toRgba(palette.core, 0.96));
    outer.addColorStop(0.24, toRgba(palette.main, 0.74));
    outer.addColorStop(0.54, toRgba(palette.outer, 0.28));
    outer.addColorStop(1.0, toRgba(palette.outer, 0.0));
    ctx.fillStyle = outer;
    ctx.fillRect(0, 0, 128, 128);

    // Crisp horizontal samurai eye-slit flare streak
    ctx.save();
    ctx.translate(64, 64);
    ctx.scale(1.0, 0.34);
    const slit = ctx.createRadialGradient(0, 0, 1, 0, 0, 52);
    slit.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    slit.addColorStop(0.35, toRgba(palette.spriteTint, 0.88));
    slit.addColorStop(1.0, toRgba(palette.main, 0.0));
    ctx.fillStyle = slit;
    ctx.beginPath();
    ctx.arc(0, 0, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private transitionTo(next: AnimState, fadeDuration: number): void {
    const nextAct = this.actions.get(next) || this.actions.get('Idle');
    if (!nextAct) return;
    if (this.currentAnim === next && nextAct.isRunning()) return;

    const prevName = this.currentAnim;
    const prevAct = this.actions.get(prevName);
    this.currentAnim = next;

    const isLocomotionPair =
      (prevName === 'Walk' && next === 'Run') || (prevName === 'Run' && next === 'Walk');

    nextAct.reset().setEffectiveTimeScale(1).setEffectiveWeight(1);
    if (isLocomotionPair && prevAct) {
      const prevDur = Math.max(prevAct.getClip().duration, 0.001);
      const phase = (prevAct.time % prevDur) / prevDur;
      nextAct.time = phase * nextAct.getClip().duration;
    }
    nextAct.play();

    if (prevAct && prevAct !== nextAct) {
      // Only time-warp between Walk <-> Run; never warp Idle/Jump/Emote crossfades (prevents fast limb-whip!)
      prevAct.crossFadeTo(nextAct, fadeDuration, isLocomotionPair);
    }
  }

  private snapToGround(): void {
    const g = this.sampleGroundHeight(this.position.x, this.position.y + 8.0, this.position.z);
    if (g !== null) {
      this.position.y = g;
    }
  }

  private sampleGroundHeight(x: number, fromY: number, z: number): number | null {
    this.tmpRay.origin.set(x, fromY, z);
    this.tmpRay.direction.set(0, -1, 0);
    const hit = this.walkBvh.raycastFirst(this.tmpRay, THREE.DoubleSide, 0, 22);
    return hit ? hit.point.y : null;
  }

  private resolveObstacles(): void {
    const checkY = this.position.y + 0.65;
    this.tmpSphere.center.set(this.position.x, checkY, this.position.z);
    this.tmpSphere.radius = this.radius;

    this.obsBvh.shapecast({
      intersectsBounds: (box) => box.intersectsSphere(this.tmpSphere),
      intersectsTriangle: (tri) => {
        tri.closestPointToPoint(this.tmpSphere.center, this.tmpClosest);
        const dist3D = this.tmpSphere.center.distanceTo(this.tmpClosest);
        if (dist3D >= this.radius) return;

        this.tmpVec.subVectors(this.tmpSphere.center, this.tmpClosest);
        // Ignore overhead ceilings or floor lips whose normal is mostly vertical
        if (Math.abs(this.tmpVec.y) > this.radius * 0.72) return;

        this.tmpVec.y = 0;
        const horizLen = this.tmpVec.length();
        if (horizLen > 1e-4) {
          const push = this.radius - dist3D;
          this.position.x += (this.tmpVec.x / horizLen) * push;
          this.position.z += (this.tmpVec.z / horizLen) * push;
          this.tmpSphere.center.x = this.position.x;
          this.tmpSphere.center.z = this.position.z;
        }
      },
    });
  }

  private attachKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (this.inputPaused) return;
      this.keys.add(e.code);
      if (e.code === 'Space') {
        e.preventDefault();
        this.triggerJump();
      } else if (e.code === 'KeyF') {
        this.triggerEmote();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
    });
  }
}
