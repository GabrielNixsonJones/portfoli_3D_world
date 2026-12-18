import './style.css';
import * as THREE from 'three';
import { WORLD_MANIFEST, LandmarkDef } from './data/landmarks';
import { WorldApp } from './world/WorldApp';
import { MarkersOverlay } from './ui/MarkersOverlay';
import { HudAndModal } from './ui/HudAndModal';

const canvas = document.getElementById('world-canvas') as HTMLCanvasElement;
const markersLayer = document.getElementById('markers-layer') as HTMLElement;
const hudLayer = document.getElementById('hud-layer') as HTMLElement;

const discovered = new Set<string>();
let currentProximity: LandmarkDef | null = null;
let isModalOpen = false;
let latestPlayerPos = new THREE.Vector3(...WORLD_MANIFEST.spawn.position);

const hud = new HudAndModal(hudLayer, WORLD_MANIFEST.landmarks, {
  onTeleport: (lm) => {
    world.teleportToLandmark(lm);
  },
  onCloseCard: () => {
    isModalOpen = false;
    world.closeInspection();
  },
  onToggleOverview: (enabled) => {
    world.setOverviewMode(enabled);
  },
  onToggleFreeCam: (enabled) => {
    world.setFreeCamMode(enabled);
  },
  onSetTimeOfDay: (hour) => {
    world.setTimeOfDay(hour);
  },
  onToggleAutoCycleTime: (enabled) => {
    world.setAutoCycleTime(enabled);
  },
  onEmote: () => {
    world.playerController?.triggerEmote();
  },
  onJump: () => {
    world.playerController?.triggerJump();
  },
  onVirtualMove: (x, y, run) => {
    world.playerController?.setVirtualInput(x, y, run);
  },
  onToggleAnimPreview: (enabled) => {
    world.setAnimPreviewMode(enabled);
  },
  onSelectAnimClip: (clipName) => {
    world.playerController?.startPreview(clipName);
  },
  onSetAnimPaused: (paused) => {
    world.playerController?.setPreviewPaused(paused);
  },
  onSetAnimSpeed: (speed) => {
    world.playerController?.setPreviewSpeed(speed);
  },
  onScrubAnim: (ratio) => {
    world.playerController?.scrubPreview(ratio);
  },
});

const world = new WorldApp(canvas, {
  onProgress: (ratio, label) => {
    hud.setProgress(ratio, label);
  },
  onReady: (clipNames) => {
    const pc = world.playerController;
    if (pc) {
      hud.setAnimationClips(
        clipNames.map((name) => ({ name, duration: pc.getClipDuration(name) }))
      );
    }
    hud.hidePreloader();
  },
  onProximityChange: (landmark, playerPos) => {
    currentProximity = landmark;
    latestPlayerPos.copy(playerPos);
    if (!isModalOpen) {
      hud.updateProximity(landmark);
    } else {
      hud.updateProximity(null);
    }
  },
  onLandmarkSelect: (lm) => {
    isModalOpen = true;
    discovered.add(lm.id);
    hud.openModal(lm, discovered);
  },
});

const markers = new MarkersOverlay(markersLayer, WORLD_MANIFEST.landmarks, (lm) => {
  if (world.getFreeCamInfo().active) {
    hud.toggleFreeCam(false);
  }
  world.inspectLandmark(lm);
});

hud.setTimeDisplay(world.getTimeOfDay(), world.getAutoCycleTime());

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && isModalOpen) {
    isModalOpen = false;
    hud.closeModal();
  }
});

function uiLoop(): void {
  requestAnimationFrame(uiLoop);
  const preview = world.playerController?.getPreviewInfo();
  const freeCam = world.getFreeCamInfo();
  markers.update(
    world.camera,
    currentProximity?.id ?? null,
    discovered,
    isModalOpen || Boolean(preview?.active)
  );
  if (preview?.active) {
    hud.updateAnimPreview(preview);
  }
  if (freeCam.active) {
    hud.updateFreeCam(freeCam);
  }
  if (world.getAutoCycleTime()) {
    hud.setTimeDisplay(world.getTimeOfDay(), true);
  }
  hud.updateMinimap(latestPlayerPos, discovered);
}

uiLoop();
