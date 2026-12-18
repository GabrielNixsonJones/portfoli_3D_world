import * as THREE from 'three';
import { LandmarkDef } from '../data/landmarks';
import { PreviewInfo } from '../world/PlayerController';
import { FreeCamInfo } from '../world/CameraRig';
import { formatTimeOfDay, getTimePhaseLabel } from '../world/dayNightCycle';

export interface HudActions {
  onTeleport: (lm: LandmarkDef) => void;
  onCloseCard: () => void;
  onToggleOverview: (enabled: boolean) => void;
  onToggleFreeCam: (enabled: boolean) => void;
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
}

export class HudAndModal {
  private readonly preloader: HTMLElement;
  private readonly progressFill: HTMLElement;
  private readonly progressLabel: HTMLElement;
  private readonly discoveredEl: HTMLElement;
  private readonly promptBanner: HTMLElement;
  private readonly modalCard: HTMLElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D;
  private readonly drawer: HTMLElement;
  private readonly freeCamBtn: HTMLButtonElement;
  private readonly freeCamHud: HTMLElement;
  private readonly controlsPill: HTMLElement;
  private readonly timeSlider: HTMLInputElement;
  private readonly timeReadout: HTMLElement;
  private readonly timeAutoBtn: HTMLButtonElement;
  private readonly timePresetsEl: HTMLElement;
  private isDraggingTime = false;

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

      <header class="top-bar">
        <div class="brand-pill">
          <span class="brand-dot"></span>
          <span>Coastal Samurai Island</span>
        </div>
        <div class="top-actions">
          <div class="stat-pill" id="discovered-count">0 / ${landmarks.length} Discovered</div>
          <button class="hud-btn" id="btn-map-drawer" type="button">Locations</button>
          <button class="hud-btn" id="btn-overview" type="button">Sky View</button>
          <button class="hud-btn" id="btn-free-cam" type="button">Free Cam (C)</button>
          <button class="hud-btn" id="btn-emote" type="button">Emote (F)</button>
          <button class="hud-btn" id="btn-anim-dev" type="button">Anim Dev (P)</button>
        </div>
      </header>

      <div class="time-pill" id="time-pill">
        <div class="time-pill-head">
          <span class="time-readout" id="time-readout">Night &bull; 22:00</span>
          <button class="time-auto-btn" id="btn-time-auto" type="button">Auto</button>
        </div>
        <input class="time-slider" id="time-slider" type="range" min="0" max="24" step="0.05" value="22" aria-label="Time of Day" />
        <div class="time-presets" id="time-presets">
          <button class="time-preset-btn" data-hour="6.25" type="button">Dawn</button>
          <button class="time-preset-btn" data-hour="12.5" type="button">Day</button>
          <button class="time-preset-btn" data-hour="18.25" type="button">Sunset</button>
          <button class="time-preset-btn is-active" data-hour="22" type="button">Night</button>
        </div>
      </div>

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
          <h3>Island Landmarks</h3>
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
        <span><strong>WASD</strong> / <strong>Click</strong> Move</span>
        <span><strong>Shift</strong> Run</span>
        <span><strong>Space</strong> Jump</span>
        <span><strong>Drag</strong> Orbit</span>
      </div>

      <div class="minimap-wrap">
        <canvas id="minimap-canvas" width="164" height="164"></canvas>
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
    this.promptBanner = root.querySelector('#proximity-prompt')!;
    this.modalCard = root.querySelector('#landmark-modal')!;
    this.drawer = root.querySelector('#locations-drawer')!;
    this.freeCamBtn = root.querySelector('#btn-free-cam')!;
    this.freeCamHud = root.querySelector('#free-cam-hud')!;
    this.controlsPill = root.querySelector('#controls-pill')!;
    this.timeSlider = root.querySelector('#time-slider')!;
    this.timeReadout = root.querySelector('#time-readout')!;
    this.timeAutoBtn = root.querySelector('#btn-time-auto')!;
    this.timePresetsEl = root.querySelector('#time-presets')!;
    this.minimapCanvas = root.querySelector('#minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;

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
    this.bindAnimDevUi(root);
    this.bindTouchJoystick(root);
  }

  public setAnimationClips(clips: { name: string; duration: number }[]): void {
    this.clipEntries = clips;
    const heading = this.animPanel.querySelector('#anim-dev-heading');
    if (heading) heading.textContent = `Animations (${clips.length})`;
    this.renderAnimList();
  }

  public toggleAnimPanel(force?: boolean): void {
    const next = force !== undefined ? force : !this.animPanelOpen;
    this.animPanelOpen = next;
    this.animPanel.classList.toggle('is-open', next);
    this.animPanel.setAttribute('aria-hidden', next ? 'false' : 'true');
    this.animBtn.classList.toggle('is-active', next);
    this.actions.onToggleAnimPreview(next);
  }

  public toggleFreeCam(force?: boolean): void {
    const next = force !== undefined ? force : !this.freeCamEnabled;
    if (next === this.freeCamEnabled) return;
    this.freeCamEnabled = next;
    this.freeCamBtn.classList.toggle('is-active', next);
    this.freeCamBtn.textContent = next ? 'Exit Free Cam (C)' : 'Free Cam (C)';
    this.freeCamHud.classList.toggle('is-visible', next);
    this.freeCamHud.setAttribute('aria-hidden', next ? 'false' : 'true');
    this.controlsPill.innerHTML = next
      ? `
        <span><strong>Drag</strong> Look</span>
        <span><strong>WASD</strong> Fly</span>
        <span><strong>E/Space</strong> Up</span>
        <span><strong>Q/Ctrl</strong> Down</span>
        <span><strong>Shift</strong> Boost</span>
        <span><strong>Wheel</strong> Speed</span>
      `
      : `
        <span><strong>WASD</strong> / <strong>Click</strong> Move</span>
        <span><strong>Shift</strong> Run</span>
        <span><strong>Space</strong> Jump</span>
        <span><strong>Drag</strong> Orbit</span>
      `;
    this.actions.onToggleFreeCam(next);
  }

  public updateFreeCam(info: FreeCamInfo): void {
    if (!info.active) return;
    this.freeCamHud.textContent = `FREE CAM  |  X ${info.x.toFixed(1)}  Y ${info.y.toFixed(1)}  Z ${info.z.toFixed(1)}  |  ${Math.round(info.speed)} m/s`;
  }

  public setTimeDisplay(hour: number, autoCycle: boolean): void {
    const phase = getTimePhaseLabel(hour);
    this.timeReadout.textContent = `${phase} \u2022 ${formatTimeOfDay(hour)}`;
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
    this.promptBanner.innerHTML = `Press <strong>E</strong> or click bubble to inspect <strong>${landmark.title}</strong>`;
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
    this.discoveredEl.textContent = `${discovered.size} / ${this.landmarks.length} Discovered`;
    const list = this.drawer.querySelector('#drawer-list');
    if (list) this.populateDrawer(list as HTMLElement, discovered);
  }

  public updateMinimap(playerPos: THREE.Vector3, discovered: Set<string>): void {
    const ctx = this.minimapCtx;
    const size = this.minimapCanvas.width;
    ctx.clearRect(0, 0, size, size);

    // Ocean backdrop
    ctx.fillStyle = '#0d3664';
    ctx.fillRect(0, 0, size, size);

    // World bounds mapped to canvas (Three.js x in [-75..75], z in [-72..90])
    const toMap = (wx: number, wz: number): [number, number] => {
      const nx = (wx + 76) / 152;
      const ny = (wz + 72) / 162;
      return [nx * size, ny * size];
    };

    // Organic Coastal Island beaches & green village plateaus
    ctx.fillStyle = '#d9c287';
    ctx.beginPath();
    const [cx, cy] = toMap(0, 0);
    ctx.ellipse(cx, cy, 56, 52, 0, 0, Math.PI * 2);
    ctx.fill();

    // West bluff & East peninsula silhouettes
    const [wxp, wyp] = toMap(-42, 2);
    ctx.beginPath();
    ctx.ellipse(wxp, wyp, 16, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    const [exp, eyp] = toMap(48, 23);
    ctx.beginPath();
    ctx.ellipse(exp, eyp, 15, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#478b3d';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 48, 44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(wxp, wyp, 13, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(exp, eyp, 12, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Turquoise Waterfall Cove inlet
    const [gx0, gy0] = toMap(23, 0);
    const [gx1, gy1] = toMap(39, 44);
    ctx.fillStyle = '#1d8ba8';
    ctx.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);

    // Arched red bridge & South Pier markers
    const [bx0, by0] = toMap(20, 23);
    const [bx1, by1] = toMap(41, 23);
    ctx.strokeStyle = '#c83a34';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx0, by0);
    ctx.lineTo(bx1, by1);
    ctx.stroke();

    const [px0, py0] = toMap(0, 48);
    const [px1, py1] = toMap(0, 78);
    ctx.strokeStyle = '#8b5a34';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(px0, py0);
    ctx.lineTo(px1, py1);
    ctx.stroke();

    // Landmarks
    for (const lm of this.landmarks) {
      const [lx, ly] = toMap(lm.position[0], lm.position[2]);
      ctx.fillStyle = discovered.has(lm.id) ? '#63f2a1' : '#ffe07d';
      ctx.beginPath();
      ctx.arc(lx, ly, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#182430';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Samurai player dot
    const [px, py] = toMap(playerPos.x, playerPos.z);
    ctx.fillStyle = '#ff4b55';
    ctx.beginPath();
    ctx.arc(px, py, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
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
        this.drawerOpen = false;
        this.drawer.classList.remove('is-open');
        this.actions.onTeleport(lm);
      });
      container.appendChild(item);
    }
  }

  private bindUi(root: HTMLElement): void {
    const btnDrawer = root.querySelector('#btn-map-drawer')!;
    const btnDrawerClose = root.querySelector('#btn-drawer-close')!;
    const btnOverview = root.querySelector('#btn-overview') as HTMLButtonElement;
    const btnEmote = root.querySelector('#btn-emote')!;
    const btnModalClose = root.querySelector('#btn-modal-close')!;

    btnDrawer.addEventListener('click', () => {
      this.drawerOpen = !this.drawerOpen;
      this.drawer.classList.toggle('is-open', this.drawerOpen);
    });
    btnDrawerClose.addEventListener('click', () => {
      this.drawerOpen = false;
      this.drawer.classList.remove('is-open');
    });

    btnOverview.addEventListener('click', () => {
      this.overviewEnabled = !this.overviewEnabled;
      btnOverview.classList.toggle('is-active', this.overviewEnabled);
      btnOverview.textContent = this.overviewEnabled ? 'Follow Cam' : 'Sky View';
      this.actions.onToggleOverview(this.overviewEnabled);
    });

    this.freeCamBtn.addEventListener('click', () => {
      this.toggleFreeCam();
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
      if (document.activeElement === this.animSearchEl) return;
      if (e.code === 'KeyP') {
        this.toggleAnimPanel();
      } else if (e.code === 'KeyC') {
        this.toggleFreeCam();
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
