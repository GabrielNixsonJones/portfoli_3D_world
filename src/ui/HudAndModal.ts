import * as THREE from 'three';
import { LandmarkDef } from '../data/landmarks';
import { PreviewInfo } from '../world/PlayerController';
import { FreeCamInfo } from '../world/CameraRig';
import { MapBounds, WORLD_MAP_BOUNDS, type CharacterId } from '../world/WorldApp';
import { QualityTier } from '../world/PerformanceGovernor';
import { formatTimeOfDay, getTimePhaseLabel } from '../world/dayNightCycle';

export interface HudActions {
  onReturnToPortfolio?: () => void;
  onTeleport: (lm: LandmarkDef) => void;
  onInspectLandmark: (lm: LandmarkDef) => void;
  onToggleWorldMap: (open: boolean) => void;
  onCloseCard: () => void;
  onToggleOverview: (enabled: boolean) => void;
  onToggleFreeCam: (enabled: boolean) => void;
  onCycleQuality?: () => void;
  onSetQuality?: (tier: QualityTier) => void;
  onSetTimeOfDay: (hour: number) => void;
  onToggleAutoCycleTime: (enabled: boolean) => void;
  onEmote: () => void;
  onJump: () => void;
  onVirtualMove: (x: number, y: number, run: boolean) => void;
  onToggleAnimPreview: (enabled: boolean) => void;
  onSelectAnimClip: (clipName: string) => void;
  onSetAnimPaused: (paused: boolean) => void;
  onSetAnimSpeed: (speed: number) => void;
  onScrubAnim: (ratio: number) => void;
  onSetCharacter: (id: CharacterId) => Promise<boolean>;
}

export class HudAndModal {
  private readonly preloader: HTMLElement;
  private readonly progressFill: HTMLElement;
  private readonly progressLabel: HTMLElement;
  private readonly discoveredEl: HTMLElement;
  private readonly discoveredProgressEl: HTMLElement;
  private readonly promptBanner: HTMLElement;
  private readonly modalCard: HTMLElement;
  private readonly minimapWrap: HTMLElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D;
  private readonly worldMapBtn: HTMLButtonElement;
  private readonly worldMapModal: HTMLElement;
  private readonly worldMapCanvas: HTMLCanvasElement;
  private readonly worldMapCtx: CanvasRenderingContext2D;
  private readonly worldMapZoomLabel: HTMLElement;
  private readonly worldMapCoordsLabel: HTMLElement;
  private readonly worldMapCard: HTMLElement;
  private readonly worldMapDiscoveredEl: HTMLElement;
  private readonly drawer: HTMLElement;
  private readonly drawerBtn: HTMLButtonElement;
  private readonly timeBtn: HTMLButtonElement;
  private readonly timePopover: HTMLElement;
  private readonly timeKanjiEl: HTMLElement;
  private readonly timeClockEl: HTMLElement;
  private readonly studioBtn: HTMLButtonElement;
  private readonly studioPopover: HTMLElement;
  private readonly camModeGroup: HTMLElement;
  private readonly qualitySegGroup: HTMLElement;
  private readonly freeCamHud: HTMLElement;
  private readonly controlsPill: HTMLElement;
  private readonly timeSlider: HTMLInputElement;
  private readonly timeReadout: HTMLElement;
  private readonly timeAutoBtn: HTMLButtonElement;
  private readonly timePresetsEl: HTMLElement;
  private isDraggingTime = false;
  private timePopoverOpen = false;
  private studioPopoverOpen = false;
  private zenMode = false;

  // Dev animation previewer elements
  private readonly animPanel: HTMLElement;
  private readonly animBtn: HTMLButtonElement;
  private readonly animListEl: HTMLElement;
  private readonly animSearchEl: HTMLInputElement;
  private readonly animCurrentEl: HTMLElement;
  private readonly animTimeEl: HTMLElement;
  private readonly animScrubEl: HTMLInputElement;
  private readonly animPlayBtn: HTMLButtonElement;

  private readonly landmarks: LandmarkDef[];
  private readonly actions: HudActions;
  private overviewEnabled = false;
  private freeCamEnabled = false;
  private drawerOpen = false;
  private animPanelOpen = false;
  private worldMapOpen = false;
  private mapSnapshot: HTMLCanvasElement | null = null;
  private mapBounds: MapBounds = WORLD_MAP_BOUNDS;
  private mapZoom = 1.12;
  private mapPanX = 0;
  private mapPanY = 0;
  private mapDragging = false;
  private mapDragMoved = false;
  private mapDragLastX = 0;
  private mapDragLastY = 0;
  private hoveredLandmark: LandmarkDef | null = null;
  private selectedMapLandmark: LandmarkDef | null = null;
  private lastPlayerPos = new THREE.Vector3();
  private lastPlayerHeading = Math.PI;
  private lastDiscovered = new Set<string>();
  private clipEntries: { name: string; duration: number }[] = [];
  private currentPreviewClip = 'Idle';
  private isScrubbing = false;

  constructor(root: HTMLElement, landmarks: LandmarkDef[], actions: HudActions) {
    this.landmarks = landmarks;
    this.actions = actions;

    root.innerHTML = `
      <div class="preloader" id="preloader">
        <div class="preloader-card">
          <div class="preloader-badge">3D ARCHIPELAGO</div>
          <h1>Coastal Samurai Island</h1>
          <p id="preloader-label">Preparing island assets...</p>
          <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
        </div>
      </div>

      <button class="zen-restore-btn" id="btn-zen-restore" type="button" title="Restore Interface (H)">
        <span>Show HUD</span>
        <span class="hud-kbd">H</span>
      </button>

      <header class="top-bar">
        <div class="hud-capsule">
          <button class="hud-portfolio-btn" id="btn-back-portfolio" type="button" title="Return to Gabriel Nixson Portfolio">&larr; Portfolio</button>
          <span class="hud-divider"></span>
          <div class="hud-brand">
            <span class="hud-hanko" aria-hidden="true">島</span>
            <div class="hud-brand-text">
              <span class="hud-brand-title">Coastal Samurai Island</span>
              <span class="hud-brand-sub">Interactive 3D Sanctuary</span>
            </div>
          </div>
        </div>

        <nav class="hud-capsule" aria-label="World Controls">
          <button class="hud-nav-btn hud-progress-btn" id="btn-map-drawer" type="button" title="Browse & Fast-Travel Landmarks">
            <span id="discovered-count">0 / ${landmarks.length}</span>
            <span class="hud-progress-bar"><span class="hud-progress-fill" id="discovered-progress"></span></span>
          </button>

          <span class="hud-divider"></span>

          <button class="hud-nav-btn" id="btn-world-map" type="button" title="Open Full Island Atlas (M)">
            <span class="hud-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21 3 6"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>
            </span>
            <span>Map</span>
            <span class="hud-kbd">M</span>
          </button>

          <button class="hud-nav-btn" id="btn-time-toggle" type="button" title="Time of Day & Sky Cycle">
            <span class="hud-time-kanji" id="hud-time-kanji">月</span>
            <span class="hud-time-clock" id="hud-time-clock">22:00</span>
          </button>

          <span class="hud-divider"></span>

          <button class="hud-nav-btn is-icon-only" id="btn-studio-toggle" type="button" title="Camera, Quality & Studio Settings" aria-label="Camera, Quality & Studio Settings">
            <span class="hud-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>
            </span>
          </button>
        </nav>
      </header>

      <section class="hud-popover" id="time-popover" aria-hidden="true">
        <div class="popover-head">
          <div>
            <div class="popover-eyebrow">Atmosphere</div>
            <div class="time-readout" id="time-readout">Night &bull; 22:00</div>
          </div>
          <button class="time-auto-btn" id="btn-time-auto" type="button">Auto Cycle</button>
        </div>
        <input class="time-slider" id="time-slider" type="range" min="0" max="24" step="0.05" value="22" aria-label="Time of Day" />
        <div class="segmented-row cols-4" id="time-presets">
          <button class="seg-btn time-preset-btn" data-hour="6.25" type="button">Dawn</button>
          <button class="seg-btn time-preset-btn" data-hour="12.5" type="button">Day</button>
          <button class="seg-btn time-preset-btn" data-hour="18.25" type="button">Sunset</button>
          <button class="seg-btn time-preset-btn is-active" data-hour="22" type="button">Night</button>
        </div>
      </section>

      <section class="hud-popover" id="studio-popover" aria-hidden="true">
        <div class="popover-head">
          <div>
            <div class="popover-eyebrow">World Controls</div>
            <div class="popover-title">Camera &amp; Studio</div>
          </div>
          <button class="icon-close" id="btn-studio-close" type="button" aria-label="Close">&times;</button>
        </div>

        <div class="popover-section">
          <div class="popover-label-row">
            <span>Camera Mode</span>
            <span class="hud-kbd">C</span>
          </div>
          <div class="segmented-row cols-3" id="cam-mode-group">
            <button class="seg-btn is-active" data-cam="follow" type="button">Follow</button>
            <button class="seg-btn" data-cam="sky" type="button">Sky View</button>
            <button class="seg-btn" data-cam="free" type="button">Free Cam</button>
          </div>
        </div>

        <div class="popover-section">
          <div class="popover-label-row">
            <span>Graphics Quality</span>
            <span style="font-size:10px;opacity:0.75;">60 FPS Cap</span>
          </div>
          <div class="segmented-row cols-3" id="quality-seg-group">
            <button class="seg-btn" data-quality="high" type="button">High</button>
            <button class="seg-btn is-active" data-quality="balanced" type="button">Balanced</button>
            <button class="seg-btn" data-quality="lite" type="button">Lite</button>
          </div>
        </div>

        <div class="popover-section">
          <div class="popover-label-row"><label for="character-select">Character</label></div>
          <select id="character-select" class="character-select" disabled>
            <option value="original">Original Samurai</option>
            <option value="mixamo">New Samurai</option>
          </select>
          <span id="character-status" class="character-status" role="status"></span>
        </div>

        <div class="popover-section">
          <div class="popover-label-row"><span>Character Actions</span></div>
          <div class="studio-action-grid">
            <button class="studio-action-btn" id="btn-emote" type="button">Emote <span class="hud-kbd">F</span></button>
            <button class="studio-action-btn" id="btn-anim-dev" type="button">Anim Studio <span class="hud-kbd">P</span></button>
          </div>
        </div>

        <button class="studio-zen-btn" id="btn-zen-mode" type="button">
          <span>Hide Interface (Cinema Mode)</span>
          <span class="hud-kbd">H</span>
        </button>
      </section>

      <aside class="anim-dev-panel" id="anim-dev-panel" aria-hidden="true">
        <div class="drawer-header">
          <h3 id="anim-dev-heading">Animations</h3>
          <button class="icon-close" id="btn-anim-close" type="button">&times;</button>
        </div>
        <div class="anim-now-playing" id="anim-current-name">Idle</div>
        <div class="anim-transport">
          <button class="anim-ctrl-btn" id="btn-anim-prev" type="button" title="Previous clip">&lsaquo;</button>
          <button class="anim-ctrl-btn is-primary" id="btn-anim-play" type="button">Pause</button>
          <button class="anim-ctrl-btn" id="btn-anim-next" type="button" title="Next clip">&rsaquo;</button>
          <span class="anim-time" id="anim-time-label">0.00s / 0.00s</span>
        </div>
        <input class="anim-scrubber" id="anim-scrubber" type="range" min="0" max="1000" value="0" />
        <div class="anim-speeds" id="anim-speeds">
          <button class="speed-pill" data-speed="0.25" type="button">0.25&times;</button>
          <button class="speed-pill" data-speed="0.5" type="button">0.5&times;</button>
          <button class="speed-pill is-active" data-speed="1" type="button">1&times;</button>
          <button class="speed-pill" data-speed="1.5" type="button">1.5&times;</button>
        </div>
        <input class="anim-search" id="anim-search" type="search" placeholder="Filter clips (walk, melee, jump...)" />
        <div class="anim-list" id="anim-list"></div>
      </aside>

      <aside class="locations-drawer" id="locations-drawer">
        <div class="drawer-header">
          <div>
            <div class="popover-eyebrow">Fast Travel</div>
            <h3>Island Landmarks</h3>
          </div>
          <button class="icon-close" id="btn-drawer-close" type="button">&times;</button>
        </div>
        <div class="drawer-list" id="drawer-list"></div>
      </aside>

      <div class="proximity-prompt" id="proximity-prompt"></div>

      <section class="landmark-modal" id="landmark-modal" aria-hidden="true">
        <div class="modal-badge" id="modal-zone"></div>
        <h2 id="modal-title"></h2>
        <p class="modal-subtitle" id="modal-subtitle"></p>
        <p class="modal-desc" id="modal-desc"></p>
        <div class="modal-footer">
          <button class="primary-btn" id="btn-modal-close" type="button">Continue Exploring (Esc)</button>
        </div>
      </section>

      <div class="free-cam-hud" id="free-cam-hud" aria-hidden="true"></div>

      <div class="controls-pill" id="controls-pill">
        <span><kbd>WASD</kbd> / <kbd>Click</kbd> Move</span>
        <span><kbd>Shift</kbd> Run</span>
        <span><kbd>Space</kbd> Jump</span>
        <span><kbd>Drag</kbd> Orbit</span>
        <span><kbd>M</kbd> Map</span>
        <span><kbd>H</kbd> Hide UI</span>
      </div>

      <button class="minimap-wrap" id="minimap-wrap" type="button" title="Open Full Island Atlas (M)" aria-label="Open Full Island Atlas">
        <span class="minimap-compass-n">N</span>
        <canvas id="minimap-canvas" width="328" height="328"></canvas>
        <span class="minimap-expand-badge">Atlas &bull; M</span>
      </button>

      <div class="world-map-modal" id="world-map-modal" aria-hidden="true">
        <div class="world-map-backdrop" id="world-map-backdrop"></div>
        <div class="world-map-shell">
          <div class="world-map-header">
            <div class="world-map-title-group">
              <span class="modal-badge">ISLAND ATLAS</span>
              <h2>Coastal Samurai Island</h2>
              <span class="world-map-discovered" id="world-map-discovered">0 / ${landmarks.length} Discovered</span>
            </div>
            <div class="world-map-toolbar">
              <button class="map-tool-btn" id="btn-map-zoom-out" type="button" title="Zoom Out">&minus;</button>
              <span class="map-zoom-readout" id="world-map-zoom">112%</span>
              <button class="map-tool-btn" id="btn-map-zoom-in" type="button" title="Zoom In">+</button>
              <button class="map-tool-btn" id="btn-map-center" type="button" title="Center on Samurai">You</button>
              <button class="map-tool-btn" id="btn-map-reset" type="button" title="Reset Map View">Reset</button>
              <button class="icon-close map-close-btn" id="btn-world-map-close" type="button" aria-label="Close Map">&times;</button>
            </div>
          </div>

          <div class="world-map-stage">
            <canvas id="world-map-canvas"></canvas>

            <div class="world-map-legend">
              <span><i class="legend-dot is-you"></i>Samurai</span>
              <span><i class="legend-dot is-visited"></i>Discovered</span>
              <span><i class="legend-dot is-new"></i>Undiscovered</span>
            </div>

            <div class="world-map-card" id="world-map-card" aria-hidden="true">
              <div class="world-map-card-head">
                <span class="modal-badge" id="map-card-zone"></span>
                <button class="icon-close" id="btn-map-card-close" type="button">&times;</button>
              </div>
              <h3 id="map-card-title"></h3>
              <p class="world-map-card-sub" id="map-card-subtitle"></p>
              <p class="world-map-card-desc" id="map-card-desc"></p>
              <div class="world-map-card-actions">
                <button class="primary-btn" id="btn-map-teleport" type="button">Teleport Here</button>
                <button class="secondary-btn" id="btn-map-inspect" type="button">Inspect</button>
              </div>
            </div>
          </div>

          <div class="world-map-footer">
            <span class="world-map-hint">Click a landmark pin to inspect or teleport &bull; Double-click to fast travel &bull; Scroll to zoom &bull; Drag to pan</span>
            <span class="world-map-coords" id="world-map-coords">X 0.0 &nbsp; Z 0.0</span>
          </div>
        </div>
      </div>

      <div class="touch-controls" id="touch-controls">
        <div class="joystick-base" id="joystick-base">
          <div class="joystick-knob" id="joystick-knob"></div>
        </div>
        <button class="touch-jump-btn" id="touch-jump-btn" type="button">JUMP</button>
      </div>
    `;

    this.preloader = root.querySelector('#preloader')!;
    this.progressFill = root.querySelector('#progress-fill')!;
    this.progressLabel = root.querySelector('#preloader-label')!;
    this.discoveredEl = root.querySelector('#discovered-count')!;
    this.discoveredProgressEl = root.querySelector('#discovered-progress')!;
    this.promptBanner = root.querySelector('#proximity-prompt')!;
    this.modalCard = root.querySelector('#landmark-modal')!;
    this.drawer = root.querySelector('#locations-drawer')!;
    this.drawerBtn = root.querySelector('#btn-map-drawer')!;
    this.timeBtn = root.querySelector('#btn-time-toggle')!;
    this.timePopover = root.querySelector('#time-popover')!;
    this.timeKanjiEl = root.querySelector('#hud-time-kanji')!;
    this.timeClockEl = root.querySelector('#hud-time-clock')!;
    this.studioBtn = root.querySelector('#btn-studio-toggle')!;
    this.studioPopover = root.querySelector('#studio-popover')!;
    this.camModeGroup = root.querySelector('#cam-mode-group')!;
    this.qualitySegGroup = root.querySelector('#quality-seg-group')!;
    this.freeCamHud = root.querySelector('#free-cam-hud')!;
    this.controlsPill = root.querySelector('#controls-pill')!;
    this.timeSlider = root.querySelector('#time-slider')!;
    this.timeReadout = root.querySelector('#time-readout')!;
    this.timeAutoBtn = root.querySelector('#btn-time-auto')!;
    this.timePresetsEl = root.querySelector('#time-presets')!;
    this.minimapWrap = root.querySelector('#minimap-wrap')!;
    this.minimapCanvas = root.querySelector('#minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.worldMapBtn = root.querySelector('#btn-world-map')!;
    this.worldMapModal = root.querySelector('#world-map-modal')!;
    this.worldMapCanvas = root.querySelector('#world-map-canvas')!;
    this.worldMapCtx = this.worldMapCanvas.getContext('2d')!;
    this.worldMapZoomLabel = root.querySelector('#world-map-zoom')!;
    this.worldMapCoordsLabel = root.querySelector('#world-map-coords')!;
    this.worldMapCard = root.querySelector('#world-map-card')!;
    this.worldMapDiscoveredEl = root.querySelector('#world-map-discovered')!;

    this.animPanel = root.querySelector('#anim-dev-panel')!;
    this.animBtn = root.querySelector('#btn-anim-dev')!;
    this.animListEl = root.querySelector('#anim-list')!;
    this.animSearchEl = root.querySelector('#anim-search')!;
    this.animCurrentEl = root.querySelector('#anim-current-name')!;
    this.animTimeEl = root.querySelector('#anim-time-label')!;
    this.animScrubEl = root.querySelector('#anim-scrubber')!;
    this.animPlayBtn = root.querySelector('#btn-anim-play')!;

    this.populateDrawer(root.querySelector('#drawer-list')!, new Set());
    this.bindUi(root);
    this.bindWorldMapUi(root);
    this.bindAnimDevUi(root);
    this.bindTouchJoystick(root);
  }

  public get isWorldMapOpen(): boolean {
    return this.worldMapOpen;
  }

  public setWorldMapTexture(snapshot: HTMLCanvasElement, bounds: MapBounds): void {
    this.mapSnapshot = snapshot;
    this.mapBounds = bounds;
    this.renderFullWorldMap();
  }

  public toggleWorldMap(force?: boolean): void {
    const next = force !== undefined ? force : !this.worldMapOpen;
    if (next === this.worldMapOpen) return;
    this.worldMapOpen = next;
    this.worldMapModal.classList.toggle('is-open', next);
    this.worldMapModal.setAttribute('aria-hidden', next ? 'false' : 'true');
    this.worldMapBtn.classList.toggle('is-active', next);
    if (next) {
      this.closePopovers();
      this.resizeFullMapCanvas();
      this.renderFullWorldMap();
    } else {
      this.selectMapLandmark(null);
    }
    this.actions.onToggleWorldMap(next);
  }

  public setAnimationClips(clips: { name: string; duration: number }[]): void {
    this.clipEntries = clips;
    const heading = this.animPanel.querySelector('#anim-dev-heading');
    if (heading) heading.textContent = `Animations (${clips.length})`;
    this.renderAnimList();
  }

  public enableCharacterSelection(): void {
    const select = document.querySelector<HTMLSelectElement>('#character-select');
    if (select) select.disabled = false;
  }

  public toggleAnimPanel(force?: boolean): void {
    const next = force !== undefined ? force : !this.animPanelOpen;
    this.animPanelOpen = next;
    if (next) this.closePopovers();
    this.animPanel.classList.toggle('is-open', next);
    this.animPanel.setAttribute('aria-hidden', next ? 'false' : 'true');
    this.animBtn.classList.toggle('is-active', next);
    this.actions.onToggleAnimPreview(next);
  }

  private closePopovers(except?: 'drawer' | 'time' | 'studio'): void {
    if (except !== 'drawer' && this.drawerOpen) {
      this.drawerOpen = false;
      this.drawer.classList.remove('is-open');
      this.drawerBtn.classList.remove('is-active');
    }
    if (except !== 'time' && this.timePopoverOpen) {
      this.timePopoverOpen = false;
      this.timePopover.classList.remove('is-open');
      this.timePopover.setAttribute('aria-hidden', 'true');
      this.timeBtn.classList.remove('is-active');
    }
    if (except !== 'studio' && this.studioPopoverOpen) {
      this.studioPopoverOpen = false;
      this.studioPopover.classList.remove('is-open');
      this.studioPopover.setAttribute('aria-hidden', 'true');
      this.studioBtn.classList.remove('is-active');
    }
  }

  private syncCamModeButtons(): void {
    const activeMode = this.freeCamEnabled ? 'free' : this.overviewEnabled ? 'sky' : 'follow';
    this.camModeGroup.querySelectorAll<HTMLButtonElement>('.seg-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.cam === activeMode);
    });
  }

  public toggleZenMode(force?: boolean): void {
    const next = force !== undefined ? force : !this.zenMode;
    this.zenMode = next;
    document.body.classList.toggle('is-hud-zen', next);
    if (next) {
      this.closePopovers();
    }
  }

  public toggleFreeCam(force?: boolean): void {
    const next = force !== undefined ? force : !this.freeCamEnabled;
    if (next === this.freeCamEnabled) return;
    this.freeCamEnabled = next;
    if (next && this.overviewEnabled) {
      this.overviewEnabled = false;
      this.actions.onToggleOverview(false);
    }
    this.syncCamModeButtons();
    this.freeCamHud.classList.toggle('is-visible', next);
    this.freeCamHud.setAttribute('aria-hidden', next ? 'false' : 'true');
    this.controlsPill.innerHTML = next
      ? `
        <span><kbd>Drag</kbd> Look</span>
        <span><kbd>WASD</kbd> Fly</span>
        <span><kbd>E/Space</kbd> Up</span>
        <span><kbd>Q/Ctrl</kbd> Down</span>
        <span><kbd>Shift</kbd> Boost</span>
        <span><kbd>Wheel</kbd> Speed</span>
        <span><kbd>C</kbd> Exit</span>
      `
      : `
        <span><kbd>WASD</kbd> / <kbd>Click</kbd> Move</span>
        <span><kbd>Shift</kbd> Run</span>
        <span><kbd>Space</kbd> Jump</span>
        <span><kbd>Drag</kbd> Orbit</span>
        <span><kbd>M</kbd> Map</span>
        <span><kbd>H</kbd> Hide UI</span>
      `;
    this.actions.onToggleFreeCam(next);
  }

  public updateFreeCam(info: FreeCamInfo): void {
    if (!info.active) return;
    this.freeCamHud.textContent = `FREE CAM  |  X ${info.x.toFixed(1)}  Y ${info.y.toFixed(1)}  Z ${info.z.toFixed(1)}  |  ${Math.round(info.speed)} m/s`;
  }

  public setTimeDisplay(hour: number, autoCycle: boolean): void {
    const phase = getTimePhaseLabel(hour);
    const formatted = formatTimeOfDay(hour);
    this.timeReadout.textContent = `${phase} \u2022 ${formatted}`;
    this.timeClockEl.textContent = formatted;
    this.timeKanjiEl.textContent =
      phase === 'Day' ? '日' : phase === 'Dawn' ? '暁' : phase === 'Sunset' ? '夕' : '月';
    if (!this.isDraggingTime) {
      this.timeSlider.value = hour.toFixed(2);
    }
    this.timeAutoBtn.classList.toggle('is-active', autoCycle);
    this.timePresetsEl.querySelectorAll<HTMLButtonElement>('.time-preset-btn').forEach((btn) => {
      const match = btn.textContent?.trim() === phase;
      btn.classList.toggle('is-active', match);
    });
  }

  public updateAnimPreview(info: PreviewInfo): void {
    if (!info.active) return;
    if (this.currentPreviewClip !== info.clip) {
      this.currentPreviewClip = info.clip;
      this.animCurrentEl.textContent = info.clip;
      this.renderAnimList();
    }
    this.animPlayBtn.textContent = info.paused ? 'Play' : 'Pause';
    this.animTimeEl.textContent = `${info.time.toFixed(2)}s / ${info.duration.toFixed(2)}s`;
    if (!this.isScrubbing && info.duration > 0) {
      this.animScrubEl.value = String(Math.round((info.time / info.duration) * 1000));
    }
  }

  public setQualityLabel(label: string): void {
    const lower = label.toLowerCase();
    this.qualitySegGroup.querySelectorAll<HTMLButtonElement>('.seg-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.quality === lower);
    });
  }

  public setProgress(ratio: number, label: string): void {
    this.progressFill.style.width = `${Math.round(ratio * 100)}%`;
    this.progressLabel.textContent = label;
  }

  public hidePreloader(): void {
    this.preloader.classList.add('is-hidden');
  }

  public updateProximity(landmark: LandmarkDef | null): void {
    if (!landmark) {
      this.promptBanner.classList.remove('is-visible');
      return;
    }
    this.promptBanner.innerHTML = `<kbd>E</kbd><span>Inspect <strong>${landmark.title}</strong></span>`;
    this.promptBanner.classList.add('is-visible');
  }

  public openModal(landmark: LandmarkDef, discovered: Set<string>): void {
    this.modalCard.querySelector('#modal-zone')!.textContent = landmark.zone;
    this.modalCard.querySelector('#modal-title')!.textContent = landmark.title;
    this.modalCard.querySelector('#modal-subtitle')!.textContent = landmark.subtitle;
    this.modalCard.querySelector('#modal-desc')!.textContent = landmark.description;
    this.modalCard.classList.add('is-open');
    this.modalCard.setAttribute('aria-hidden', 'false');
    this.updateDiscoveryUI(discovered);
  }

  public closeModal(): void {
    this.modalCard.classList.remove('is-open');
    this.modalCard.setAttribute('aria-hidden', 'true');
  }

  public updateDiscoveryUI(discovered: Set<string>): void {
    const compact = `${discovered.size} / ${this.landmarks.length}`;
    this.discoveredEl.textContent = compact;
    this.discoveredProgressEl.style.width = `${Math.round((discovered.size / Math.max(1, this.landmarks.length)) * 100)}%`;
    this.worldMapDiscoveredEl.textContent = `${compact} Discovered`;
    const list = this.drawer.querySelector('#drawer-list');
    if (list) this.populateDrawer(list as HTMLElement, discovered);
  }

  public updateMinimap(playerPos: THREE.Vector3, playerHeading: number, discovered: Set<string>): void {
    this.lastPlayerPos.copy(playerPos);
    this.lastPlayerHeading = playerHeading;
    this.lastDiscovered = discovered;

    const ctx = this.minimapCtx;
    const size = this.minimapCanvas.width;
    ctx.clearRect(0, 0, size, size);

    // Ocean base fallback while assets load
    ctx.fillStyle = '#0d4776';
    ctx.fillRect(0, 0, size, size);

    const spanX = this.mapBounds.maxX - this.mapBounds.minX;
    const spanZ = this.mapBounds.maxZ - this.mapBounds.minZ;

    // Live zoomed local window (~132m across) centered smoothly on the Samurai, clamped to island bounds
    const viewSpan = 132;
    const halfView = viewSpan * 0.5;
    const cx = THREE.MathUtils.clamp(
      playerPos.x,
      this.mapBounds.minX + halfView,
      this.mapBounds.maxX - halfView
    );
    const cz = THREE.MathUtils.clamp(
      playerPos.z,
      this.mapBounds.minZ + halfView,
      this.mapBounds.maxZ - halfView
    );

    if (this.mapSnapshot) {
      const imgW = this.mapSnapshot.width;
      const imgH = this.mapSnapshot.height;
      const sx = ((cx - halfView - this.mapBounds.minX) / spanX) * imgW;
      const sy = ((cz - halfView - this.mapBounds.minZ) / spanZ) * imgH;
      const sw = (viewSpan / spanX) * imgW;
      const sh = (viewSpan / spanZ) * imgH;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.mapSnapshot, sx, sy, sw, sh, 0, 0, size, size);
    }

    // Subtle radial vignette for crisp cartographic legibility
    const vig = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.32, size * 0.5, size * 0.5, size * 0.62);
    vig.addColorStop(0, 'rgba(10, 26, 48, 0)');
    vig.addColorStop(1, 'rgba(8, 22, 42, 0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, size, size);

    const toMini = (wx: number, wz: number): [number, number] => [
      ((wx - (cx - halfView)) / viewSpan) * size,
      ((wz - (cz - halfView)) / viewSpan) * size,
    ];

    // Landmarks (pinched cleanly inside radar rim if just off-screen? Keep in-view pins crisp)
    for (const lm of this.landmarks) {
      const [lx, ly] = toMini(lm.position[0], lm.position[2]);
      if (lx < -12 || lx > size + 12 || ly < -12 || ly > size + 12) continue;
      const isDisc = discovered.has(lm.id);
      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, ly, 9.5, 0, Math.PI * 2);
      ctx.fillStyle = isDisc ? 'rgba(67, 232, 155, 0.26)' : 'rgba(255, 224, 125, 0.30)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(lx, ly, 5.8, 0, Math.PI * 2);
      ctx.fillStyle = isDisc ? '#3ce896' : '#ffe07d';
      ctx.fill();
      ctx.strokeStyle = '#102032';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }

    // Samurai directional heading cone + crimson arrow chevron
    const [px, py] = toMini(playerPos.x, playerPos.z);
    this.drawPlayerMarker(ctx, px, py, playerHeading, 1.0);

    if (this.worldMapOpen) {
      this.renderFullWorldMap();
    }
  }

  private drawPlayerMarker(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    heading: number,
    scale: number
  ): void {
    const dirAngle = Math.atan2(Math.cos(heading), Math.sin(heading));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(dirAngle);

    // Translucent forward vision cone
    const coneLen = 30 * scale;
    const coneGrad = ctx.createRadialGradient(0, 0, 2 * scale, 0, 0, coneLen);
    coneGrad.addColorStop(0, 'rgba(255, 92, 92, 0.45)');
    coneGrad.addColorStop(1, 'rgba(255, 92, 92, 0.0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, coneLen, -0.52, 0.52);
    ctx.closePath();
    ctx.fill();

    // Directional crimson chevron with crisp white outline
    const r = 10.5 * scale;
    ctx.beginPath();
    ctx.moveTo(r * 1.25, 0);
    ctx.lineTo(-r * 0.85, -r * 0.78);
    ctx.lineTo(-r * 0.42, 0);
    ctx.lineTo(-r * 0.85, r * 0.78);
    ctx.closePath();
    ctx.fillStyle = '#ff4b55';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.6 * scale;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  private resizeFullMapCanvas(): void {
    const stage = this.worldMapCanvas.parentElement;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(260, Math.round(rect.height));
    if (this.worldMapCanvas.width !== Math.round(w * dpr) || this.worldMapCanvas.height !== Math.round(h * dpr)) {
      this.worldMapCanvas.width = Math.round(w * dpr);
      this.worldMapCanvas.height = Math.round(h * dpr);
    }
  }

  private getFullMapTransform(): { drawSize: number; originX: number; originY: number; w: number; h: number } {
    const w = this.worldMapCanvas.width;
    const h = this.worldMapCanvas.height;
    const baseSize = Math.min(w, h) * 1.06;
    const drawSize = baseSize * this.mapZoom;
    const maxPanX = Math.max(0, (drawSize - w) * 0.5 + baseSize * 0.25);
    const maxPanY = Math.max(0, (drawSize - h) * 0.5 + baseSize * 0.25);
    this.mapPanX = THREE.MathUtils.clamp(this.mapPanX, -maxPanX, maxPanX);
    this.mapPanY = THREE.MathUtils.clamp(this.mapPanY, -maxPanY, maxPanY);
    const originX = (w - drawSize) * 0.5 + this.mapPanX;
    const originY = (h - drawSize) * 0.5 + this.mapPanY;
    return { drawSize, originX, originY, w, h };
  }

  private worldToFullMap(wx: number, wz: number): [number, number] {
    const { drawSize, originX, originY } = this.getFullMapTransform();
    const nx = (wx - this.mapBounds.minX) / (this.mapBounds.maxX - this.mapBounds.minX);
    const nz = (wz - this.mapBounds.minZ) / (this.mapBounds.maxZ - this.mapBounds.minZ);
    return [originX + nx * drawSize, originY + nz * drawSize];
  }

  private fullMapToWorld(px: number, py: number): [number, number] {
    const { drawSize, originX, originY } = this.getFullMapTransform();
    const nx = (px - originX) / drawSize;
    const nz = (py - originY) / drawSize;
    return [
      this.mapBounds.minX + nx * (this.mapBounds.maxX - this.mapBounds.minX),
      this.mapBounds.minZ + nz * (this.mapBounds.maxZ - this.mapBounds.minZ),
    ];
  }

  private renderFullWorldMap(): void {
    if (!this.worldMapOpen) return;
    this.resizeFullMapCanvas();
    const ctx = this.worldMapCtx;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { drawSize, originX, originY, w, h } = this.getFullMapTransform();

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0c5c87';
    ctx.fillRect(0, 0, w, h);

    if (this.mapSnapshot) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.mapSnapshot, originX, originY, drawSize, drawSize);
    }

    // Subtle cartographic lat/lon grid lines
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1 * dpr;
    for (let gx = -100; gx <= 100; gx += 40) {
      const [sx] = this.worldToFullMap(gx, 0);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }
    for (let gz = -120; gz <= 80; gz += 40) {
      const [, sy] = this.worldToFullMap(0, gz);
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
    }
    ctx.restore();

    // Landmark pins + crisp pill labels
    for (const lm of this.landmarks) {
      const [lx, ly] = this.worldToFullMap(lm.position[0], lm.position[2]);
      const isDisc = this.lastDiscovered.has(lm.id);
      const isHovered = this.hoveredLandmark?.id === lm.id;
      const isSelected = this.selectedMapLandmark?.id === lm.id;
      const pinR = (isSelected || isHovered ? 9.5 : 7.5) * dpr;

      ctx.save();
      if (isSelected || isHovered) {
        ctx.beginPath();
        ctx.arc(lx, ly, pinR + 7 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = isSelected ? 'rgba(255, 93, 85, 0.32)' : 'rgba(255, 255, 255, 0.30)';
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(lx, ly, pinR, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? '#ff5d55' : isDisc ? '#3ce896' : '#ffe07d';
      ctx.fill();
      ctx.strokeStyle = '#132234';
      ctx.lineWidth = 2.4 * dpr;
      ctx.stroke();

      // Readable floating label pill above each pin
      ctx.font = `600 ${Math.round(11.5 * dpr)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const text = lm.title;
      const tw = ctx.measureText(text).width;
      const padX = 7 * dpr;
      const pillH = 20 * dpr;
      const pillW = tw + padX * 2;
      const px = lx - pillW * 0.5;
      const py = ly - pinR - pillH - 5 * dpr;

      ctx.fillStyle = isSelected ? 'rgba(24, 39, 56, 0.96)' : 'rgba(255, 252, 245, 0.92)';
      ctx.strokeStyle = isSelected ? '#ff5d55' : 'rgba(24, 39, 56, 0.25)';
      ctx.lineWidth = 1.4 * dpr;
      ctx.beginPath();
      ctx.roundRect(px, py, pillW, pillH, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isSelected ? '#ffffff' : '#182738';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx, py + pillH * 0.5 + 0.5 * dpr);
      ctx.restore();
    }

    // Live Samurai marker on full map
    const [spx, spy] = this.worldToFullMap(this.lastPlayerPos.x, this.lastPlayerPos.z);
    this.drawPlayerMarker(ctx, spx, spy, this.lastPlayerHeading, 0.95 * dpr);

    // Cartographic Compass Rose in top-right corner of the map canvas
    this.drawCompassRose(ctx, w - 42 * dpr, 42 * dpr, 24 * dpr, dpr);
  }

  private drawCompassRose(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    dpr: number
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.arc(0, 0, r + 6 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 32, 52, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();

    // North crimson needle & South pale needle
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.72);
    ctx.lineTo(r * 0.24, 0);
    ctx.lineTo(-r * 0.24, 0);
    ctx.closePath();
    ctx.fillStyle = '#ff5d55';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, r * 0.72);
    ctx.lineTo(r * 0.24, 0);
    ctx.lineTo(-r * 0.24, 0);
    ctx.closePath();
    ctx.fillStyle = '#dce9f5';
    ctx.fill();

    ctx.font = `700 ${Math.round(10 * dpr)}px "Fredoka", system-ui, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, -r * 0.96);
    ctx.restore();
  }

  private selectMapLandmark(lm: LandmarkDef | null): void {
    this.selectedMapLandmark = lm;
    if (!lm) {
      this.worldMapCard.classList.remove('is-visible');
      this.worldMapCard.setAttribute('aria-hidden', 'true');
      return;
    }
    this.worldMapCard.querySelector('#map-card-zone')!.textContent = lm.zone;
    this.worldMapCard.querySelector('#map-card-title')!.textContent = lm.title;
    this.worldMapCard.querySelector('#map-card-subtitle')!.textContent = lm.subtitle;
    this.worldMapCard.querySelector('#map-card-desc')!.textContent = lm.description;
    this.worldMapCard.classList.add('is-visible');
    this.worldMapCard.setAttribute('aria-hidden', 'false');
    this.renderFullWorldMap();
  }

  private hitTestMapLandmark(canvasX: number, canvasY: number): LandmarkDef | null {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const hitRadius = 20 * dpr;
    let best: LandmarkDef | null = null;
    let bestD = hitRadius;
    for (const lm of this.landmarks) {
      const [lx, ly] = this.worldToFullMap(lm.position[0], lm.position[2]);
      const d = Math.hypot(canvasX - lx, canvasY - ly);
      if (d < bestD) {
        best = lm;
        bestD = d;
      }
    }
    return best;
  }

  private bindWorldMapUi(root: HTMLElement): void {
    const openMap = () => this.toggleWorldMap(true);
    const closeMap = () => this.toggleWorldMap(false);

    this.minimapWrap.addEventListener('click', openMap);
    this.worldMapBtn.addEventListener('click', () => this.toggleWorldMap());
    root.querySelector('#btn-world-map-close')!.addEventListener('click', closeMap);
    root.querySelector('#world-map-backdrop')!.addEventListener('click', closeMap);
    root.querySelector('#btn-map-card-close')!.addEventListener('click', () => this.selectMapLandmark(null));

    root.querySelector('#btn-map-teleport')!.addEventListener('click', () => {
      if (!this.selectedMapLandmark) return;
      const lm = this.selectedMapLandmark;
      this.toggleWorldMap(false);
      this.actions.onTeleport(lm);
    });
    root.querySelector('#btn-map-inspect')!.addEventListener('click', () => {
      if (!this.selectedMapLandmark) return;
      const lm = this.selectedMapLandmark;
      this.toggleWorldMap(false);
      this.actions.onInspectLandmark(lm);
    });

    const applyZoom = (nextZoom: number) => {
      this.mapZoom = THREE.MathUtils.clamp(nextZoom, 0.95, 3.2);
      this.worldMapZoomLabel.textContent = `${Math.round(this.mapZoom * 100)}%`;
      this.renderFullWorldMap();
    };

    root.querySelector('#btn-map-zoom-in')!.addEventListener('click', () => applyZoom(this.mapZoom * 1.25));
    root.querySelector('#btn-map-zoom-out')!.addEventListener('click', () => applyZoom(this.mapZoom / 1.25));
    root.querySelector('#btn-map-reset')!.addEventListener('click', () => {
      this.mapPanX = 0;
      this.mapPanY = 0;
      applyZoom(1.12);
    });
    root.querySelector('#btn-map-center')!.addEventListener('click', () => {
      const targetZoom = Math.max(this.mapZoom, 1.85);
      this.mapZoom = targetZoom;
      this.worldMapZoomLabel.textContent = `${Math.round(this.mapZoom * 100)}%`;
      const { drawSize } = this.getFullMapTransform();
      const nx = (this.lastPlayerPos.x - this.mapBounds.minX) / (this.mapBounds.maxX - this.mapBounds.minX);
      const nz = (this.lastPlayerPos.z - this.mapBounds.minZ) / (this.mapBounds.maxZ - this.mapBounds.minZ);
      this.mapPanX = (0.5 - nx) * drawSize;
      this.mapPanY = (0.5 - nz) * drawSize;
      this.renderFullWorldMap();
    });

    const toCanvasCoords = (e: PointerEvent | MouseEvent | WheelEvent): [number, number] => {
      const rect = this.worldMapCanvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      return [(e.clientX - rect.left) * dpr, (e.clientY - rect.top) * dpr];
    };

    this.worldMapCanvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        applyZoom(this.mapZoom * factor);
      },
      { passive: false }
    );

    this.worldMapCanvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.mapDragging = true;
      this.mapDragMoved = false;
      this.mapDragLastX = e.clientX;
      this.mapDragLastY = e.clientY;
      this.worldMapCanvas.setPointerCapture(e.pointerId);
    });

    this.worldMapCanvas.addEventListener('pointermove', (e) => {
      const [cx, cy] = toCanvasCoords(e);
      const [wx, wz] = this.fullMapToWorld(cx, cy);
      this.worldMapCoordsLabel.textContent = `X ${wx.toFixed(1)}   Z ${wz.toFixed(1)}`;

      if (this.mapDragging) {
        const dx = e.clientX - this.mapDragLastX;
        const dy = e.clientY - this.mapDragLastY;
        if (Math.hypot(dx, dy) > 3) this.mapDragMoved = true;
        this.mapDragLastX = e.clientX;
        this.mapDragLastY = e.clientY;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.mapPanX += dx * dpr;
        this.mapPanY += dy * dpr;
        this.renderFullWorldMap();
        return;
      }

      const hit = this.hitTestMapLandmark(cx, cy);
      if (hit?.id !== this.hoveredLandmark?.id) {
        this.hoveredLandmark = hit;
        this.worldMapCanvas.style.cursor = hit ? 'pointer' : 'grab';
        this.renderFullWorldMap();
      }
    });

    this.worldMapCanvas.addEventListener('pointerup', (e) => {
      if (!this.mapDragging) return;
      this.mapDragging = false;
      if (!this.mapDragMoved) {
        const [cx, cy] = toCanvasCoords(e);
        const hit = this.hitTestMapLandmark(cx, cy);
        this.selectMapLandmark(hit);
      }
    });

    this.worldMapCanvas.addEventListener('dblclick', (e) => {
      const [cx, cy] = toCanvasCoords(e);
      const hit = this.hitTestMapLandmark(cx, cy);
      if (hit) {
        this.toggleWorldMap(false);
        this.actions.onTeleport(hit);
      }
    });

    window.addEventListener('resize', () => {
      if (this.worldMapOpen) {
        this.renderFullWorldMap();
      }
    });
  }

  private populateDrawer(container: HTMLElement, discovered: Set<string>): void {
    container.innerHTML = '';
    for (const lm of this.landmarks) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `drawer-item ${discovered.has(lm.id) ? 'is-discovered' : ''}`;
      item.innerHTML = `
        <div>
          <div class="drawer-zone">${lm.zone}</div>
          <div class="drawer-title">${lm.title}</div>
        </div>
        <span class="drawer-tag">${discovered.has(lm.id) ? 'Visited' : 'Go'}</span>
      `;
      item.addEventListener('click', () => {
        this.closePopovers();
        this.actions.onTeleport(lm);
      });
      container.appendChild(item);
    }
  }

  private bindUi(root: HTMLElement): void {
    const characterSelect = root.querySelector<HTMLSelectElement>('#character-select')!;
    const characterStatus = root.querySelector<HTMLElement>('#character-status')!;
    let selectedCharacter: CharacterId = 'original';
    characterSelect.addEventListener('change', async () => {
      const next = characterSelect.value as CharacterId;
      if (this.animPanelOpen) this.toggleAnimPanel(false);
      characterSelect.disabled = true;
      characterStatus.textContent = 'Loading character…';
      try {
        if (await this.actions.onSetCharacter(next)) {
          selectedCharacter = next;
          characterStatus.textContent = '';
        } else {
          characterSelect.value = selectedCharacter;
          characterStatus.textContent = 'Could not load character. Please try again.';
        }
      } catch {
        characterSelect.value = selectedCharacter;
        characterStatus.textContent = 'Could not load character. Please try again.';
      } finally {
        characterSelect.disabled = false;
      }
    });
    const btnBackPortfolio = root.querySelector('#btn-back-portfolio');
    btnBackPortfolio?.addEventListener('click', () => {
      if (this.worldMapOpen) this.toggleWorldMap(false);
      this.closePopovers();
      if (this.zenMode) this.toggleZenMode(false);
      if (this.animPanelOpen) this.toggleAnimPanel(false);
      if (this.freeCamEnabled) this.toggleFreeCam(false);
      this.closeModal();
      this.actions.onReturnToPortfolio?.();
    });

    const btnDrawerClose = root.querySelector('#btn-drawer-close')!;
    const btnStudioClose = root.querySelector('#btn-studio-close')!;
    const btnZenMode = root.querySelector('#btn-zen-mode')!;
    const btnZenRestore = root.querySelector('#btn-zen-restore')!;
    const btnEmote = root.querySelector('#btn-emote')!;
    const btnModalClose = root.querySelector('#btn-modal-close')!;

    this.drawerBtn.addEventListener('click', () => {
      const next = !this.drawerOpen;
      this.closePopovers(next ? 'drawer' : undefined);
      this.drawerOpen = next;
      this.drawer.classList.toggle('is-open', next);
      this.drawerBtn.classList.toggle('is-active', next);
    });
    btnDrawerClose.addEventListener('click', () => this.closePopovers());

    this.timeBtn.addEventListener('click', () => {
      const next = !this.timePopoverOpen;
      this.closePopovers(next ? 'time' : undefined);
      this.timePopoverOpen = next;
      this.timePopover.classList.toggle('is-open', next);
      this.timePopover.setAttribute('aria-hidden', next ? 'false' : 'true');
      this.timeBtn.classList.toggle('is-active', next);
    });

    this.studioBtn.addEventListener('click', () => {
      const next = !this.studioPopoverOpen;
      this.closePopovers(next ? 'studio' : undefined);
      this.studioPopoverOpen = next;
      this.studioPopover.classList.toggle('is-open', next);
      this.studioPopover.setAttribute('aria-hidden', next ? 'false' : 'true');
      this.studioBtn.classList.toggle('is-active', next);
    });
    btnStudioClose.addEventListener('click', () => this.closePopovers());

    this.camModeGroup.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('.seg-btn') as HTMLButtonElement | null;
      if (!btn) return;
      const mode = btn.dataset.cam;
      if (mode === 'follow') {
        if (this.freeCamEnabled) this.toggleFreeCam(false);
        if (this.overviewEnabled) {
          this.overviewEnabled = false;
          this.actions.onToggleOverview(false);
        }
      } else if (mode === 'sky') {
        if (this.freeCamEnabled) this.toggleFreeCam(false);
        if (!this.overviewEnabled) {
          this.overviewEnabled = true;
          this.actions.onToggleOverview(true);
        }
      } else if (mode === 'free') {
        if (!this.freeCamEnabled) this.toggleFreeCam(true);
      }
      this.syncCamModeButtons();
    });

    this.qualitySegGroup.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('.seg-btn') as HTMLButtonElement | null;
      if (!btn) return;
      const tier = btn.dataset.quality as QualityTier | undefined;
      if (!tier) return;
      this.setQualityLabel(tier);
      this.actions.onSetQuality?.(tier);
    });

    btnZenMode.addEventListener('click', () => this.toggleZenMode(true));
    btnZenRestore.addEventListener('click', () => this.toggleZenMode(false));

    // Clicking anywhere on the 3D canvas dismisses open popovers cleanly
    window.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest('.hud-popover') ||
        target.closest('.locations-drawer') ||
        target.closest('.top-bar')
      ) {
        return;
      }
      if (this.drawerOpen || this.timePopoverOpen || this.studioPopoverOpen) {
        this.closePopovers();
      }
    });

    this.timeSlider.addEventListener('pointerdown', () => {
      this.isDraggingTime = true;
    });
    const endTimeDrag = () => {
      this.isDraggingTime = false;
    };
    window.addEventListener('pointerup', endTimeDrag);
    this.timeSlider.addEventListener('input', () => {
      const hour = Number(this.timeSlider.value);
      this.actions.onSetTimeOfDay(hour);
      this.setTimeDisplay(hour, this.timeAutoBtn.classList.contains('is-active'));
    });

    this.timeAutoBtn.addEventListener('click', () => {
      const next = !this.timeAutoBtn.classList.contains('is-active');
      this.timeAutoBtn.classList.toggle('is-active', next);
      this.actions.onToggleAutoCycleTime(next);
    });

    this.timePresetsEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('.time-preset-btn') as HTMLButtonElement | null;
      if (!btn) return;
      const hour = Number(btn.dataset.hour ?? '22');
      this.actions.onToggleAutoCycleTime(false);
      this.actions.onSetTimeOfDay(hour);
      this.setTimeDisplay(hour, false);
    });

    btnEmote.addEventListener('click', () => this.actions.onEmote());
    btnModalClose.addEventListener('click', () => {
      this.closeModal();
      this.actions.onCloseCard();
    });
  }

  private renderAnimList(): void {
    const q = this.animSearchEl.value.trim().toLowerCase();
    this.animListEl.innerHTML = '';
    const filtered = q
      ? this.clipEntries.filter((c) => c.name.toLowerCase().includes(q))
      : this.clipEntries;

    for (const c of filtered) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `anim-item ${c.name === this.currentPreviewClip ? 'is-active' : ''}`;
      btn.innerHTML = `
        <span class="anim-item-name">${c.name}</span>
        <span class="anim-item-dur">${c.duration.toFixed(2)}s</span>
      `;
      btn.addEventListener('click', () => {
        this.currentPreviewClip = c.name;
        this.animCurrentEl.textContent = c.name;
        this.actions.onSelectAnimClip(c.name);
        this.renderAnimList();
      });
      this.animListEl.appendChild(btn);
    }
  }

  private bindAnimDevUi(root: HTMLElement): void {
    this.animBtn.addEventListener('click', () => this.toggleAnimPanel());
    root.querySelector('#btn-anim-close')!.addEventListener('click', () => this.toggleAnimPanel(false));

    this.animSearchEl.addEventListener('input', () => this.renderAnimList());

    this.animPlayBtn.addEventListener('click', () => {
      const paused = this.animPlayBtn.textContent === 'Pause';
      this.actions.onSetAnimPaused(paused);
    });

    const stepClip = (delta: number) => {
      if (this.clipEntries.length === 0) return;
      const idx = Math.max(0, this.clipEntries.findIndex((c) => c.name === this.currentPreviewClip));
      const nextIdx = (idx + delta + this.clipEntries.length) % this.clipEntries.length;
      const next = this.clipEntries[nextIdx].name;
      this.currentPreviewClip = next;
      this.animCurrentEl.textContent = next;
      this.actions.onSelectAnimClip(next);
      this.renderAnimList();
    };

    root.querySelector('#btn-anim-prev')!.addEventListener('click', () => stepClip(-1));
    root.querySelector('#btn-anim-next')!.addEventListener('click', () => stepClip(1));

    this.animScrubEl.addEventListener('pointerdown', () => {
      this.isScrubbing = true;
    });
    this.animScrubEl.addEventListener('input', () => {
      this.actions.onScrubAnim(Number(this.animScrubEl.value) / 1000);
    });
    const endScrub = () => {
      this.isScrubbing = false;
    };
    this.animScrubEl.addEventListener('pointerup', endScrub);
    this.animScrubEl.addEventListener('change', endScrub);

    const speedWrap = root.querySelector('#anim-speeds')!;
    speedWrap.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('.speed-pill') as HTMLButtonElement | null;
      if (!btn) return;
      speedWrap.querySelectorAll('.speed-pill').forEach((el) => el.classList.remove('is-active'));
      btn.classList.add('is-active');
      this.actions.onSetAnimSpeed(Number(btn.dataset.speed ?? '1'));
    });

    window.addEventListener('keydown', (e) => {
      if (document.body.classList.contains('is-portfolio-mode')) return;
      if (document.activeElement === this.animSearchEl) return;
      if (e.code === 'KeyP') {
        this.toggleAnimPanel();
      } else if (e.code === 'KeyC') {
        this.toggleFreeCam();
      } else if (e.code === 'KeyM') {
        this.toggleWorldMap();
      } else if (e.code === 'KeyH') {
        this.toggleZenMode();
      }
    });
  }

  private bindTouchJoystick(root: HTMLElement): void {
    const base = root.querySelector('#joystick-base') as HTMLElement;
    const knob = root.querySelector('#joystick-knob') as HTMLElement;
    const jumpBtn = root.querySelector('#touch-jump-btn') as HTMLElement;

    let activeTouch = false;
    const maxR = 36;

    const updateStick = (clientX: number, clientY: number) => {
      const rect = base.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.actions.onVirtualMove(dx / maxR, dy / maxR, dist > maxR * 0.8);
    };

    base.addEventListener('pointerdown', (e) => {
      activeTouch = true;
      base.setPointerCapture(e.pointerId);
      updateStick(e.clientX, e.clientY);
    });
    base.addEventListener('pointermove', (e) => {
      if (activeTouch) updateStick(e.clientX, e.clientY);
    });
    const reset = () => {
      activeTouch = false;
      knob.style.transform = 'translate(0px, 0px)';
      this.actions.onVirtualMove(0, 0, false);
    };
    base.addEventListener('pointerup', reset);
    base.addEventListener('pointercancel', reset);

    jumpBtn.addEventListener('click', () => this.actions.onJump());
  }
}
