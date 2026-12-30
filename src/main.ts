import './style.css';
import './portfolio.css';
import * as THREE from 'three';
import { WORLD_MANIFEST, LandmarkDef } from './data/landmarks';
import { WorldApp } from './world/WorldApp';
import { MarkersOverlay } from './ui/MarkersOverlay';
import { HudAndModal } from './ui/HudAndModal';
import { PortfolioExperience, ThemeMode } from './ui/PortfolioExperience';

function themeForHour(hour: number): ThemeMode {
  const h = ((hour % 24) + 24) % 24;
  return h >= 6.8 && h <= 17.6 ? 'light' : 'dark';
}

const canvas = document.getElementById('world-canvas') as HTMLCanvasElement;
const markersLayer = document.getElementById('markers-layer') as HTMLElement;
const hudLayer = document.getElementById('hud-layer') as HTMLElement;
const portfolioLayer = document.getElementById('portfolio-layer') as HTMLElement;

const discovered = new Set<string>();
let currentProximity: LandmarkDef | null = null;
let isModalOpen = false;
let latestPlayerPos = new THREE.Vector3(...WORLD_MANIFEST.spawn.position);

let world: WorldApp | null = null;

const portfolio = new PortfolioExperience(portfolioLayer, {
  onPortalProgress: (progress) => {
    world?.setPortalProgress(progress);
  },
  onShowcasePointer: (nx, ny) => {
    world?.setShowcasePointer(nx, ny);
  },
  onSamuraiAwaken: () => {
    world?.triggerSamuraiAwakening();
  },
  onToggleTheme: (theme, durationMs) => {
    const targetHour = theme === 'light' ? 12.5 : 22.0;
    world?.animateTimeOfDay(targetHour, durationMs, true);
    hud.setTimeDisplay(targetHour, false);
  },
  onEnterWorld: (landmarkId) => {
    document.body.classList.remove('is-portfolio-mode');
    world?.setPortfolioMode(false);
    if (landmarkId) {
      const targetLm = WORLD_MANIFEST.landmarks.find((l) => l.id === landmarkId);
      if (targetLm) {
        window.setTimeout(() => {
          world?.teleportToLandmark(targetLm);
        }, 520);
      }
    }
  },
});

const hud = new HudAndModal(hudLayer, WORLD_MANIFEST.landmarks, {
  onReturnToPortfolio: () => {
    isModalOpen = false;
    world?.closeInspection();
    world?.setPortfolioMode(true);
    document.body.classList.add('is-portfolio-mode');
    portfolio.showFromWorld();
  },
  onTeleport: (lm) => {
    if (world?.getFreeCamInfo().active) {
      hud.toggleFreeCam(false);
    }
    world?.teleportToLandmark(lm);
  },
  onInspectLandmark: (lm) => {
    if (world?.getFreeCamInfo().active) {
      hud.toggleFreeCam(false);
    }
    world?.inspectLandmark(lm);
  },
  onToggleWorldMap: (open) => {
    if (open && isModalOpen) {
      isModalOpen = false;
      hud.closeModal();
    }
    world?.setMapOpen(open);
  },
  onCloseCard: () => {
    isModalOpen = false;
    world?.closeInspection();
  },
  onToggleOverview: (enabled) => {
    world?.setOverviewMode(enabled);
  },
  onToggleFreeCam: (enabled) => {
    world?.setFreeCamMode(enabled);
  },
  onCycleQuality: () => {
    if (!world) return;
    const prof = world.cycleQuality();
    hud.setQualityLabel(prof.label);
  },
  onSetQuality: (tier) => {
    if (!world) return;
    const prof = world.setQualityTier(tier);
    hud.setQualityLabel(prof.label);
  },
  onSetTimeOfDay: (hour) => {
    world?.setTimeOfDay(hour);
    portfolio.syncTheme(themeForHour(hour));
  },
  onToggleAutoCycleTime: (enabled) => {
    world?.setAutoCycleTime(enabled);
  },
  onEmote: () => {
    world?.playerController?.triggerEmote();
  },
  onJump: () => {
    world?.playerController?.triggerJump();
  },
  onVirtualMove: (x, y, run) => {
    world?.playerController?.setVirtualInput(x, y, run);
  },
  onToggleAnimPreview: (enabled) => {
    world?.setAnimPreviewMode(enabled);
  },
  onSelectAnimClip: (clipName) => {
    world?.playerController?.startPreview(clipName);
  },
  onSetAnimPaused: (paused) => {
    world?.playerController?.setPreviewPaused(paused);
  },
  onSetAnimSpeed: (speed) => {
    world?.playerController?.setPreviewSpeed(speed);
  },
  onScrubAnim: (ratio) => {
    world?.playerController?.scrubPreview(ratio);
  },
  onSetCharacter: async (id) => {
    if (!world || !(await world.setCharacter(id))) return false;
    const player = world.playerController;
    if (player) {
      hud.setAnimationClips(player.getClipNames().map((name) => ({
        name, duration: player.getClipDuration(name),
      })));
    }
    return true;
  },
});

world = new WorldApp(canvas, {
  onProgress: (ratio, label) => {
    hud.setProgress(ratio, label);
    portfolio.setWorldProgress(ratio, label);
  },
  onReady: (clipNames, mapSnapshot, mapBounds) => {
    hud.enableCharacterSelection();
    const pc = world?.playerController;
    if (pc) {
      hud.setAnimationClips(
        clipNames.map((name) => ({ name, duration: pc.getClipDuration(name) }))
      );
    }
    hud.setWorldMapTexture(mapSnapshot, mapBounds);
    hud.hidePreloader();
    portfolio.markWorldReady();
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
  onQualityChange: (profile) => {
    hud.setQualityLabel(profile.label);
  },
});

hud.setQualityLabel(world.getQualityProfile().label);

const markers = new MarkersOverlay(markersLayer, WORLD_MANIFEST.landmarks, (lm) => {
  if (world?.getFreeCamInfo().active) {
    hud.toggleFreeCam(false);
  }
  world?.inspectLandmark(lm);
});

hud.setTimeDisplay(world.getTimeOfDay(), world.getAutoCycleTime());
portfolio.syncTheme(themeForHour(world.getTimeOfDay()));

window.addEventListener('keydown', (e) => {
  if (portfolio.isActive) return;
  if (e.code === 'Escape') {
    if (hud.isWorldMapOpen) {
      hud.toggleWorldMap(false);
    } else if (isModalOpen) {
      isModalOpen = false;
      hud.closeModal();
    }
  }
});

const UI_MIN_FRAME_MS = 1000 / 60 - 1.5;
let lastUiFrameMs = 0;

function uiLoop(nowMs = performance.now()): void {
  requestAnimationFrame(uiLoop);
  if (lastUiFrameMs > 0 && nowMs - lastUiFrameMs < UI_MIN_FRAME_MS) return;
  lastUiFrameMs = nowMs;
  if (!world) return;
  const preview = world.playerController?.getPreviewInfo();
  const freeCam = world.getFreeCamInfo();
  const mapOpen = hud.isWorldMapOpen;
  markers.update(
    world.camera,
    currentProximity?.id ?? null,
    discovered,
    portfolio.isActive || isModalOpen || mapOpen || Boolean(preview?.active)
  );
  if (preview?.active) {
    hud.updateAnimPreview(preview);
  }
  if (freeCam.active) {
    hud.updateFreeCam(freeCam);
  }
  if (world.getAutoCycleTime()) {
    const h = world.getTimeOfDay();
    hud.setTimeDisplay(h, true);
    portfolio.syncTheme(themeForHour(h));
  }
  const heading = world.playerController?.heading ?? WORLD_MANIFEST.spawn.rotationY;
  hud.updateMinimap(latestPlayerPos, heading, discovered);
}

uiLoop();
