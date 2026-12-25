import {
  CRAFT_PILLARS,
  FEATURED_WORKS,
  JOURNEY_MILESTONES,
  PORTFOLIO_PROFILE,
} from '../data/portfolioContent';

export type ThemeMode = 'dark' | 'light';

export interface PortfolioCallbacks {
  onPortalProgress: (progress: number) => void;
  onShowcasePointer: (nx: number, ny: number) => void;
  onSamuraiAwaken: () => void;
  onToggleTheme: (theme: ThemeMode, durationMs: number) => void;
  onEnterWorld: (landmarkId?: string) => void;
}

interface Petal2D {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  rotSpeed: number;
  swayPhase: number;
  swayFreq: number;
  swayAmp: number;
  alpha: number;
  stampIdx: number;
  delay: number;
  life: number;
  age: number;
  scaleX: number;
  tumblePhase: number;
  tumbleSpeed: number;
}

interface WashPuff {
  tOffset: number;
  perpNorm: number;
  rxFactor: number;
  ryFactor: number;
  wobblePhase: number;
}

function parseEnvMs(raw: string | undefined, fallbackMs: number, minMs = 0, maxMs = 60000): number {
  if (!raw) return fallbackMs;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallbackMs;
  return Math.min(maxMs, Math.max(minMs, parsed));
}

const INTRO_LIFT_MS = parseEnvMs(import.meta.env.VITE_HERO_INTRO_LIFT_MS, 380, 0, 10000);
const SAKURA_REVEAL_DELAY_MS = parseEnvMs(import.meta.env.VITE_SAKURA_REVEAL_DELAY_MS, 2800, 0, 30000);
const SAKURA_REVEAL_DURATION_S = parseEnvMs(import.meta.env.VITE_SAKURA_REVEAL_DURATION_MS, 3400, 300, 30000) / 1000;
const SAKURA_REPLAY_DELAY_MS = parseEnvMs(import.meta.env.VITE_SAKURA_REPLAY_DELAY_MS, 650, 0, 15000);
const SAKURA_TYPO_MORPH_MS = parseEnvMs(import.meta.env.VITE_SAKURA_TYPOGRAPHY_MORPH_MS, 1500, 100, 15000);
const THEME_TRANSITION_MS = parseEnvMs(import.meta.env.VITE_THEME_TRANSITION_MS, 1150, 300, 10000);

export class PortfolioExperience {
  private readonly root: HTMLElement;
  private readonly callbacks: PortfolioCallbacks;

  private readonly scroller: HTMLElement;
  private readonly navEl: HTMLElement;
  private readonly navProgressFill: HTMLElement;
  private readonly navLinks: NodeListOf<HTMLButtonElement>;
  private readonly enterButtons: NodeListOf<HTMLButtonElement>;
  private readonly themeToggleBtn: HTMLButtonElement;
  private readonly themeWaveEl: HTMLElement;
  private readonly replayBtn: HTMLButtonElement;
  private readonly heroStage: HTMLElement;
  private readonly heroCanvas: HTMLCanvasElement;
  private readonly heroCtx: CanvasRenderingContext2D;
  private readonly heroContent: HTMLElement;
  private readonly craftCrest: HTMLElement;
  private readonly worksCurtain: HTMLElement;
  private readonly journeyLineFill: HTMLElement;
  private readonly journeyCounter: HTMLElement;
  private readonly milestoneCards: NodeListOf<HTMLElement>;
  private readonly revealItems: NodeListOf<HTMLElement>;
  private readonly portalSection: HTMLElement;
  private readonly portalHoleCircle: SVGCircleElement;
  private readonly portalRimRing: HTMLElement;
  private readonly portalCopy: HTMLElement;
  private readonly portalRingProgress: SVGCircleElement;
  private readonly portalPctEl: HTMLElement;
  private readonly transitionCurtain: HTMLElement;
  private readonly introVeil: HTMLElement;
  private readonly petalCanvas: HTMLCanvasElement;
  private readonly petalCtx: CanvasRenderingContext2D;

  private readonly heroImg = new Image();
  private heroImgLoaded = false;

  private readonly ambientPetals: Petal2D[] = [];
  private readonly stormPetals: Petal2D[] = [];
  private readonly washPuffs: WashPuff[] = [];
  private readonly petalStamps: HTMLCanvasElement[] = [];
  private readonly maskCanvas: HTMLCanvasElement;
  private readonly maskCtx: CanvasRenderingContext2D;

  private active = true;
  private theme: ThemeMode = 'dark';
  private themeSwitchTimer: number | null = null;
  private themeWaveEndTimer: number | null = null;
  private worldReady = false;
  private worldLoadRatio = 0;
  private pendingEnterLandmark: string | null | undefined = undefined;
  private isTransitioning = false;
  private portalAutoTriggered = false;

  // Mysterious Sakura Wash-Away state (0 = intact sumi-e painting, 1 = completely washed away -> live 3D samurai)
  private washState: 'painting' | 'washing' | 'awakened' = 'painting';
  private washElapsed = 0;
  private readonly washDuration = SAKURA_REVEAL_DURATION_S;
  private washProgress = 0;
  private didTrigger3DAwaken = false;
  private autoAwakenTimer: number | null = null;

  private smoothScrollY = 0;
  private lastScrollY = 0;
  private scrollVelocity = 0;
  private pointerX = 0;
  private pointerY = 0;
  private smoothPointerX = 0;
  private smoothPointerY = 0;
  private lastTime = performance.now();
  private rafId = 0;

  constructor(root: HTMLElement, callbacks: PortfolioCallbacks) {
    this.root = root;
    this.callbacks = callbacks;

    this.root.innerHTML = this.renderMarkup();

    this.scroller = this.root.querySelector('#pf-scroller') as HTMLElement;
    this.navEl = this.root.querySelector('#pf-nav') as HTMLElement;
    this.navProgressFill = this.root.querySelector('#pf-nav-progress') as HTMLElement;
    this.navLinks = this.root.querySelectorAll<HTMLButtonElement>('.pf-nav-link');
    this.enterButtons = this.root.querySelectorAll<HTMLButtonElement>('[data-enter-world]');
    this.themeToggleBtn = this.root.querySelector('#pf-theme-toggle') as HTMLButtonElement;
    this.themeWaveEl = this.root.querySelector('#pf-theme-wave') as HTMLElement;
    this.replayBtn = this.root.querySelector('#pf-replay-reveal') as HTMLButtonElement;
    this.heroStage = this.root.querySelector('#pf-hero-stage') as HTMLElement;
    this.heroCanvas = this.root.querySelector('#pf-hero-painting-canvas') as HTMLCanvasElement;
    this.heroCtx = this.heroCanvas.getContext('2d')!;
    this.heroContent = this.root.querySelector('#pf-hero-content') as HTMLElement;
    this.craftCrest = this.root.querySelector('#pf-craft-crest') as HTMLElement;
    this.worksCurtain = this.root.querySelector('#pf-works-curtain') as HTMLElement;
    this.journeyLineFill = this.root.querySelector('#pf-journey-line-fill') as HTMLElement;
    this.journeyCounter = this.root.querySelector('#pf-journey-counter') as HTMLElement;
    this.milestoneCards = this.root.querySelectorAll<HTMLElement>('.pf-milestone');
    this.revealItems = this.root.querySelectorAll<HTMLElement>('[data-reveal]');
    this.portalSection = this.root.querySelector('#pf-portal') as HTMLElement;
    this.portalHoleCircle = this.root.querySelector('#pf-portal-hole') as unknown as SVGCircleElement;
    this.portalRimRing = this.root.querySelector('#pf-portal-rim') as HTMLElement;
    this.portalCopy = this.root.querySelector('#pf-portal-copy') as HTMLElement;
    this.portalRingProgress = this.root.querySelector('#pf-portal-ring-progress') as unknown as SVGCircleElement;
    this.portalPctEl = this.root.querySelector('#pf-portal-pct') as HTMLElement;
    this.transitionCurtain = this.root.querySelector('#pf-transition-curtain') as HTMLElement;
    this.introVeil = this.root.querySelector('#pf-intro-veil') as HTMLElement;
    this.petalCanvas = this.root.querySelector('#pf-petals-canvas') as HTMLCanvasElement;
    this.petalCtx = this.petalCanvas.getContext('2d')!;

    // Lightweight offscreen alpha mask canvas (bilinearly upscaled -> ultra-feathery 60fps mist dissolve!)
    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = 256;
    this.maskCanvas.height = 144;
    this.maskCtx = this.maskCanvas.getContext('2d')!;

    this.heroImg.src = './images/hero-samurai.jpg';
    this.heroImg.onload = () => {
      this.heroImgLoaded = true;
      this.renderHeroPainting(this.washProgress);
    };

    this.buildPetalStamps();
    this.initWashPuffs();
    this.initAmbientPetals();
    this.bindEvents();
    this.resizeCanvases();

    this.heroStage.style.setProperty('--pf-typo-morph-ms', `${SAKURA_TYPO_MORPH_MS}ms`);
    this.root.style.setProperty('--pf-theme-ms', `${THEME_TRANSITION_MS}ms`);
    this.applyThemeDom(this.theme);

    // Smooth Sougen-style intro veil lift
    window.setTimeout(() => {
      this.introVeil.classList.add('is-lifted');
      this.root.classList.add('is-entered');
    }, INTRO_LIFT_MS);

    this.rafId = requestAnimationFrame(this.loop);
  }

  public get isActive(): boolean {
    return this.active;
  }

  public get currentTheme(): ThemeMode {
    return this.theme;
  }

  public syncTheme(theme: ThemeMode): void {
    if (theme === this.theme) return;
    this.theme = theme;
    this.applyThemeDom(theme);
  }

  public toggleThemeWithSakura(targetTheme?: ThemeMode): void {
    const next: ThemeMode = targetTheme ?? (this.theme === 'dark' ? 'light' : 'dark');
    if (next === this.theme) return;

    if (this.themeSwitchTimer !== null) window.clearTimeout(this.themeSwitchTimer);
    if (this.themeWaveEndTimer !== null) window.clearTimeout(this.themeWaveEndTimer);

    // 1. Trigger synchronized 3D World sunrise/sunset glide immediately
    this.callbacks.onToggleTheme(next, THEME_TRANSITION_MS);

    // 2. Launch lush diagonal sakura petal gust & translucent mist ribbon across the screen
    this.spawnThemeSakuraBurst(next);
    this.themeWaveEl.classList.remove('is-sweeping', 'to-light', 'to-dark');
    void this.themeWaveEl.offsetWidth; // restart wave cleanly on rapid clicks
    this.themeWaveEl.classList.add('is-sweeping', next === 'light' ? 'to-light' : 'to-dark');

    // 3. Flip portfolio light/dark tokens right as the sakura wave crests across center viewport
    this.themeSwitchTimer = window.setTimeout(() => {
      this.theme = next;
      this.applyThemeDom(next);
    }, Math.round(THEME_TRANSITION_MS * 0.34));

    this.themeWaveEndTimer = window.setTimeout(() => {
      this.themeWaveEl.classList.remove('is-sweeping', 'to-light', 'to-dark');
    }, THEME_TRANSITION_MS + 180);
  }

  private applyThemeDom(theme: ThemeMode): void {
    document.body.dataset.theme = theme;
    this.root.dataset.theme = theme;
    const kanjiEl = this.themeToggleBtn.querySelector<HTMLElement>('.pf-theme-kanji');
    const labelEl = this.themeToggleBtn.querySelector<HTMLElement>('.pf-theme-label');
    if (kanjiEl) kanjiEl.textContent = theme === 'light' ? '日' : '月';
    if (labelEl) labelEl.textContent = theme === 'light' ? 'Day' : 'Night';
    this.themeToggleBtn.setAttribute(
      'aria-label',
      theme === 'light' ? 'Switch to Dark Mode (Night World)' : 'Switch to Light Mode (Day World)'
    );
    this.themeToggleBtn.setAttribute(
      'title',
      theme === 'light' ? 'Switch to Dark Mode (Night 22:00)' : 'Switch to Light Mode (Day 12:30)'
    );
  }

  private spawnThemeSakuraBurst(targetTheme: ThemeMode): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const count = 185;
    const durSec = THEME_TRANSITION_MS / 1000;

    for (let i = 0; i < count; i++) {
      const isMote = i % (targetTheme === 'light' ? 5 : 7) === 0;
      const u = i / (count - 1);
      const delay = u * (durSec * 0.42) + Math.random() * 0.08;
      // Sweep from right/top-right -> left for Day (sunrise), or left/top-left -> right for Night (moonrise)!
      const toLight = targetTheme === 'light';
      const startX = toLight ? w * (0.96 + Math.random() * 0.14) : w * (-0.14 + Math.random() * 0.16);
      const startY = h * (-0.16 + Math.random() * 1.15);
      const speed = 0.85 + Math.random() * 0.72;
      const vxMag = (w * 0.88 + Math.random() * w * 0.44) * speed;

      this.stormPetals.push({
        x: startX,
        y: startY,
        vx: toLight ? -vxMag : vxMag,
        vy: (h * 0.08 + Math.random() * h * 0.24) * speed,
        size: isMote ? 11 + Math.random() * 10 : 14 + Math.random() * 20,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 4.4,
        swayPhase: Math.random() * Math.PI * 2,
        swayFreq: 2.6 + Math.random() * 2.2,
        swayAmp: 36 + Math.random() * 72,
        alpha: isMote ? 0.88 : 0.64 + Math.random() * 0.32,
        stampIdx: isMote ? 4 : toLight ? (i % 3 === 0 ? 3 : i % 4) : i % 4,
        delay,
        life: Math.max(1.25, durSec * 1.15) + Math.random() * 0.75,
        age: 0,
        scaleX: 1,
        tumblePhase: Math.random() * Math.PI * 2,
        tumbleSpeed: 2.5 + Math.random() * 2.8,
      });
    }
  }

  public setWorldProgress(ratio: number, _label: string): void {
    this.worldLoadRatio = Math.max(0, Math.min(1, ratio));
    const pct = Math.round(this.worldLoadRatio * 100);
    this.enterButtons.forEach((btn) => {
      const badge = btn.querySelector<HTMLElement>('.pf-load-pill');
      if (badge) {
        badge.textContent = this.worldReady ? 'LIVE 3D' : `${pct}%`;
      }
    });
  }

  public markWorldReady(): void {
    this.worldReady = true;
    this.worldLoadRatio = 1;
    this.enterButtons.forEach((btn) => {
      btn.classList.add('is-world-ready');
      const badge = btn.querySelector<HTMLElement>('.pf-load-pill');
      if (badge) badge.textContent = 'LIVE 3D';
    });

    if (this.pendingEnterLandmark !== undefined) {
      const lm = this.pendingEnterLandmark;
      this.pendingEnterLandmark = undefined;
      this.triggerEnterWorld(lm ?? undefined, false);
      return;
    }

    // Hold the gorgeous sumi-e painting for the configured delay before sakura washes it away
    if (this.washState === 'painting' && this.active) {
      if (this.autoAwakenTimer !== null) window.clearTimeout(this.autoAwakenTimer);
      this.autoAwakenTimer = window.setTimeout(() => {
        if (this.active && this.washState === 'painting') {
          this.startSakuraWashAway();
        }
      }, SAKURA_REVEAL_DELAY_MS);
    }
  }

  public startSakuraWashAway(): void {
    if (!this.worldReady) return;
    if (this.autoAwakenTimer !== null) {
      window.clearTimeout(this.autoAwakenTimer);
      this.autoAwakenTimer = null;
    }
    this.washState = 'washing';
    this.washElapsed = 0;
    this.washProgress = 0;
    this.didTrigger3DAwaken = false;
    this.heroStage.style.setProperty('--wash-t', '0');
    this.heroStage.classList.remove('is-awakened');
    this.heroStage.classList.add('is-washing');
    this.spawnSakuraStormWave();
  }

  public showFromWorld(): void {
    this.active = true;
    this.isTransitioning = false;
    this.portalAutoTriggered = false;
    this.pendingEnterLandmark = undefined;

    this.root.classList.remove('is-world-active', 'is-exiting');
    this.root.setAttribute('aria-hidden', 'false');

    this.scroller.scrollTop = 0;
    this.smoothScrollY = 0;
    this.lastScrollY = 0;
    this.callbacks.onPortalProgress(0);

    // Return straight into the awakened live 3D samurai hero (with Replay Reveal available)
    this.washState = 'awakened';
    this.washProgress = 1;
    this.heroStage.style.setProperty('--wash-t', '1');
    this.heroStage.classList.remove('is-washing');
    this.heroStage.classList.add('is-awakened');
    this.renderHeroPainting(1);

    this.transitionCurtain.classList.add('is-returning');
    window.setTimeout(() => {
      this.transitionCurtain.classList.remove('is-returning');
    }, 640);
  }

  public triggerEnterWorld(landmarkId?: string, fromPortalScroll = false): void {
    if (!this.active || this.isTransitioning) return;

    if (!this.worldReady) {
      this.pendingEnterLandmark = landmarkId ?? null;
      this.transitionCurtain.classList.add('is-waiting');
      return;
    }

    this.isTransitioning = true;
    this.transitionCurtain.classList.remove('is-waiting');

    if (fromPortalScroll) {
      // Seamless zero-cut dissolve straight into third-person Samurai exploration!
      this.root.classList.add('is-exiting');
      this.callbacks.onEnterWorld(landmarkId);
      window.setTimeout(() => {
        this.active = false;
        this.isTransitioning = false;
        this.root.classList.add('is-world-active');
        this.root.classList.remove('is-exiting');
        this.root.setAttribute('aria-hidden', 'true');
      }, 600);
      return;
    }

    // Direct button click: majestic sakura gust + smooth 3D camera swoop (no harsh opaque block!)
    this.spawnSakuraStormWave();
    this.root.classList.add('is-exiting');
    this.callbacks.onEnterWorld(landmarkId);
    window.setTimeout(() => {
      this.active = false;
      this.isTransitioning = false;
      this.root.classList.add('is-world-active');
      this.root.classList.remove('is-exiting');
      this.root.setAttribute('aria-hidden', 'true');
    }, 680);
  }

  private buildPetalStamps(): void {
    // Pre-bake GPU-friendly soft sakura petals & luminous golden chi motes once (eliminates CPU shadowBlur!)
    const configs: Array<{ base: string; tip: string; isMote?: boolean; halo?: string }> = [
      { base: '#f0627c', tip: '#ffdce6', halo: 'rgba(255, 160, 192, 0.36)' },
      { base: '#ff9cb8', tip: '#fff4f8', halo: 'rgba(255, 188, 212, 0.34)' },
      { base: '#d9384a', tip: '#ffb0c4', halo: 'rgba(220, 62, 82, 0.32)' },
      { base: '#ffd4e2', tip: '#ffffff', halo: 'rgba(255, 224, 236, 0.38)' },
      { base: '#ffe29c', tip: '#fff7de', isMote: true, halo: 'rgba(255, 220, 140, 0.55)' },
    ];
    this.petalStamps.length = 0;

    for (const cfg of configs) {
      const c = document.createElement('canvas');
      c.width = 48;
      c.height = 48;
      const g = c.getContext('2d')!;
      const cx = 24;
      const cy = 24;

      if (cfg.halo) {
        const rg = g.createRadialGradient(cx, cy, 2, cx, cy, 22);
        rg.addColorStop(0, cfg.halo);
        rg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        g.fillStyle = rg;
        g.beginPath();
        g.arc(cx, cy, 22, 0, Math.PI * 2);
        g.fill();
      }

      if (cfg.isMote) {
        const mg = g.createRadialGradient(cx, cy, 0, cx, cy, 10);
        mg.addColorStop(0, '#ffffff');
        mg.addColorStop(0.45, cfg.base);
        mg.addColorStop(1, 'rgba(255, 226, 156, 0)');
        g.fillStyle = mg;
        g.beginPath();
        g.arc(cx, cy, 10, 0, Math.PI * 2);
        g.fill();
      } else {
        const lg = g.createLinearGradient(cx, cy - 13, cx, cy + 13);
        lg.addColorStop(0, cfg.tip);
        lg.addColorStop(1, cfg.base);
        g.fillStyle = lg;
        g.beginPath();
        g.moveTo(cx, cy - 13);
        g.bezierCurveTo(cx + 12, cy - 8, cx + 11, cy + 8, cx + 2.5, cy + 12.5);
        g.lineTo(cx, cy + 9.2);
        g.lineTo(cx - 2.5, cy + 12.5);
        g.bezierCurveTo(cx - 11, cy + 8, cx - 12, cy - 8, cx, cy - 13);
        g.closePath();
        g.fill();
      }
      this.petalStamps.push(c);
    }
  }

  private initWashPuffs(): void {
    // 14 broad, overlapping organic mist clouds along the diagonal dissolve ribbon (feather-soft when upscaled!)
    this.washPuffs.length = 0;
    for (let i = 0; i < 14; i++) {
      const f = i / 13;
      this.washPuffs.push({
        tOffset: Math.sin(i * 2.9) * 0.085,
        perpNorm: -0.18 + f * 1.36 + Math.cos(i * 2.1) * 0.05,
        rxFactor: 0.24 + (Math.sin(i * 1.7) * 0.5 + 0.5) * 0.14,
        ryFactor: 0.20 + (Math.cos(i * 2.3) * 0.5 + 0.5) * 0.12,
        wobblePhase: i * 1.15,
      });
    }
  }

  private initAmbientPetals(): void {
    this.ambientPetals.length = 0;
    for (let i = 0; i < 28; i++) {
      const isGoldMote = i % 6 === 0;
      this.ambientPetals.push({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        vx: -26 - Math.random() * 34,
        vy: 22 + Math.random() * 36,
        size: isGoldMote ? 10 + Math.random() * 7 : 13 + Math.random() * 14,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 1.6,
        swayPhase: Math.random() * Math.PI * 2,
        swayFreq: 1.4 + Math.random() * 1.2,
        swayAmp: 16 + Math.random() * 24,
        alpha: isGoldMote ? 0.55 + Math.random() * 0.25 : 0.48 + Math.random() * 0.36,
        stampIdx: isGoldMote ? 4 : i % 4,
        delay: 0,
        life: 999,
        age: 0,
        scaleX: 1,
        tumblePhase: Math.random() * Math.PI * 2,
        tumbleSpeed: 1.5 + Math.random() * 1.8,
      });
    }
  }

  private spawnSakuraStormWave(): void {
    // 220 silky, staggered sakura petals & golden spirit embers flowing along a graceful curved wind ribbon
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.stormPetals.length = 0;

    for (let i = 0; i < 220; i++) {
      const isEmber = i % 8 === 0;
      // Bell-curved release schedule (0.0s .. 1.9s) so the gale swells smoothly, peaks across center, and trails softly
      const u = i / 219;
      const delay = u * 1.85 + Math.random() * 0.22;
      const band = Math.random();
      const startX = w * (0.94 + Math.random() * 0.16);
      const startY = h * (-0.18 + band * 1.05);
      const speed = 0.72 + Math.random() * 0.65;

      this.stormPetals.push({
        x: startX,
        y: startY,
        vx: -(w * 0.46 + Math.random() * w * 0.28) * speed,
        vy: (h * 0.10 + Math.random() * h * 0.22) * speed,
        size: isEmber ? 11 + Math.random() * 9 : 14 + Math.random() * 22,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 3.8,
        swayPhase: Math.random() * Math.PI * 2,
        swayFreq: 2.2 + Math.random() * 2.0,
        swayAmp: 34 + Math.random() * 72,
        alpha: isEmber ? 0.85 : 0.62 + Math.random() * 0.34,
        stampIdx: isEmber ? 4 : i % 4,
        delay,
        life: 2.3 + Math.random() * 1.4,
        age: 0,
        scaleX: 1,
        tumblePhase: Math.random() * Math.PI * 2,
        tumbleSpeed: 2.2 + Math.random() * 2.8,
      });
    }
  }

  private renderMarkup(): string {
    const disciplinesHtml = PORTFOLIO_PROFILE.disciplines
      .map(
        (d, idx) =>
          `<span>${d}</span>${idx < PORTFOLIO_PROFILE.disciplines.length - 1 ? '<i class="pf-dot" aria-hidden="true"></i>' : ''}`
      )
      .join('');

    const socialsHtml = PORTFOLIO_PROFILE.socials
      .map(
        (s) => `
          <a class="pf-social-ring" href="${s.href}" target="_blank" rel="noopener noreferrer" aria-label="${s.label}" title="${s.label}">
            <svg class="pf-ink-circle" viewBox="0 0 64 64" aria-hidden="true">
              <path d="M32 4 C48 3, 60 15, 60 32 C61 48, 47 60, 31 60 C15 60, 4 49, 4 32 C4 16, 16 5, 32 4 Z" />
            </svg>
            ${this.renderSocialIcon(s.id)}
          </a>
        `
      )
      .join('');

    const craftCardsHtml = CRAFT_PILLARS.map(
      (p, idx) => `
        <article class="pf-craft-card" data-reveal style="--reveal-delay: ${idx * 90}ms">
          <div class="pf-craft-card-top">
            <span class="pf-craft-idx">${p.index}</span>
            <span class="pf-craft-tag">${p.tag}</span>
            <span class="pf-craft-kanji" aria-hidden="true">${p.kanji}</span>
          </div>
          <h3>${p.title}</h3>
          <p>${p.summary}</p>
          <div class="pf-chip-row">
            ${p.highlights.map((h) => `<span class="pf-chip">${h}</span>`).join('')}
          </div>
        </article>
      `
    ).join('');

    const worksHtml = FEATURED_WORKS.map(
      (w, idx) => `
        <article class="pf-work-card" data-reveal style="--work-accent: ${w.accent}; --reveal-delay: ${idx * 100}ms">
          <div class="pf-work-aside">
            <div class="pf-work-num">${w.number}</div>
            <div class="pf-work-kanji" aria-hidden="true">${w.kanji}</div>
          </div>
          <div class="pf-work-body">
            <div class="pf-work-cat">${w.category}</div>
            <h3>${w.title}</h3>
            <p class="pf-work-sub">${w.subtitle}</p>
            <p class="pf-work-desc">${w.description}</p>
            <div class="pf-work-metrics">
              ${w.metrics.map((m) => `<span>${m}</span>`).join('')}
            </div>
            <div class="pf-work-footer">
              <div class="pf-work-stack">
                ${w.stack.map((st) => `<span>${st}</span>`).join('')}
              </div>
              <button class="pf-work-enter-btn" type="button" data-enter-world="${w.landmarkId}">
                <span>${w.landmarkLabel}</span>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11m-4-5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>
          </div>
        </article>
      `
    ).join('');

    const milestonesHtml = JOURNEY_MILESTONES.map(
      (m, idx) => `
        <article class="pf-milestone" data-milestone-index="${idx}">
          <div class="pf-milestone-head">
            <span class="pf-milestone-phase">${m.phase}</span>
            <span class="pf-milestone-period">${m.period}</span>
            <span class="pf-milestone-kanji" aria-hidden="true">${m.kanji}</span>
          </div>
          <div class="pf-milestone-role">${m.role}</div>
          <h3>${m.title}</h3>
          <p>${m.description}</p>
          <div class="pf-chip-row">
            ${m.tags.map((t) => `<span class="pf-chip">${t}</span>`).join('')}
          </div>
        </article>
      `
    ).join('');

    return `
      <!-- Fast Sougen-Style Intro Veil -->
      <div class="pf-intro-veil" id="pf-intro-veil" aria-hidden="true">
        <div class="pf-intro-inner">
          <div class="pf-intro-seal">${PORTFOLIO_PROFILE.seal}</div>
          <div class="pf-intro-bar"><span></span></div>
        </div>
      </div>

      <!-- Waiting Curtain (only visible if Enter 3D World is clicked before assets finish streaming) -->
      <div class="pf-transition-curtain" id="pf-transition-curtain" aria-hidden="true">
        <div class="pf-curtain-seal">
          <span>参</span>
          <small>AWAKENING COASTAL SAMURAI ISLAND</small>
        </div>
      </div>

      <!-- Soft Diagonal Sakura Mist Wave for Dark/Light Mode Transitions -->
      <div class="pf-theme-wave" id="pf-theme-wave" aria-hidden="true"></div>

      <!-- Live 2D Sakura Storm & Ambient Petal Canvas Overlay -->
      <canvas id="pf-petals-canvas" aria-hidden="true"></canvas>

      <!-- Floating Top Navigation Bar -->
      <header class="pf-nav" id="pf-nav">
        <div class="pf-nav-inner">
          <button class="pf-nav-brand" type="button" data-scroll-to="pf-hero">
            <span class="pf-nav-seal">${PORTFOLIO_PROFILE.seal}</span>
            <span class="pf-nav-name">GABRIEL NIXSON</span>
          </button>

          <nav class="pf-nav-links" aria-label="Portfolio chapters">
            <button class="pf-nav-link is-active" type="button" data-scroll-to="pf-hero">01 Origin</button>
            <button class="pf-nav-link" type="button" data-scroll-to="pf-craft">02 Craft</button>
            <button class="pf-nav-link" type="button" data-scroll-to="pf-works">03 Works</button>
            <button class="pf-nav-link" type="button" data-scroll-to="pf-journey">04 Journey</button>
            <button class="pf-nav-link" type="button" data-scroll-to="pf-portal">05 Realm</button>
          </nav>

          <div class="pf-nav-right">
            <button class="pf-theme-toggle" id="pf-theme-toggle" type="button" aria-label="Toggle Light and Dark Mode">
              <span class="pf-theme-kanji" aria-hidden="true">月</span>
              <span class="pf-theme-label">Night</span>
            </button>

            <button class="pf-enter-cta" type="button" data-enter-world="">
              <span class="pf-enter-cta-dot" aria-hidden="true"></span>
              <span class="pf-enter-cta-text">Enter 3D World</span>
              <span class="pf-load-pill">0%</span>
              <svg class="pf-enter-cta-arrow" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M4 10h11m-4-5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
          </div>
        </div>
        <div class="pf-nav-progress-track">
          <div class="pf-nav-progress-fill" id="pf-nav-progress"></div>
        </div>
      </header>

      <!-- Main Scroll Container (transparent so the live 3D Samurai & Island shine continuously behind!) -->
      <div class="pf-scroller" id="pf-scroller">
        <!-- CHAPTER 01: HERO (Sumi-e Painting Washed Away by Sakura Petals -> Live 3D Cursor-Tracking Samurai!) -->
        <section class="pf-section pf-hero" id="pf-hero" data-chapter="0">
          <div class="pf-hero-stage" id="pf-hero-stage">
            <!-- Soft atmospheric left scrim that gently fades in once the 3D moonlit world is revealed -->
            <div class="pf-hero-live-scrim" aria-hidden="true"></div>

            <!-- Interactive Sumi-e Painting Canvas that dissolves organically along the sweeping sakura wind -->
            <canvas class="pf-hero-painting-canvas" id="pf-hero-painting-canvas" aria-hidden="true"></canvas>

            <div class="pf-hero-content" id="pf-hero-content">
              <div class="pf-hero-seal-col">
                <div class="pf-hanko-seal" aria-label="Portfolio Collection">${PORTFOLIO_PROFILE.seal}</div>
                <span class="pf-seal-stem" aria-hidden="true"></span>
              </div>

              <div class="pf-hero-main-col">
                <div class="pf-hero-eyebrow">
                  <span>${PORTFOLIO_PROFILE.eyebrow}</span>
                  <i class="pf-eyebrow-rule" aria-hidden="true"></i>
                </div>

                <h1 class="pf-hero-title">
                  <span class="pf-title-line pf-title-first">${PORTFOLIO_PROFILE.nameFirst}</span>
                  <span class="pf-title-line pf-title-last">
                    ${PORTFOLIO_PROFILE.nameLast}
                    <svg class="pf-brush-slash" viewBox="0 0 280 56" aria-hidden="true">
                      <path d="M12 46 C76 37, 152 24, 266 6 C220 20, 146 35, 34 50 Z" />
                      <path d="M74 44 C138 33, 206 18, 274 3 C232 16, 162 32, 92 46 Z" opacity="0.68" />
                    </svg>
                  </span>
                </h1>

                <div class="pf-hero-disciplines">${disciplinesHtml}</div>

                <div class="pf-hero-actions">
                  <div class="pf-socials">${socialsHtml}</div>

                  <button class="pf-hero-world-btn" type="button" data-enter-world="">
                    <span class="pf-btn-kanji" aria-hidden="true">入</span>
                    <span class="pf-btn-copy">
                      <strong>Enter 3D World</strong>
                      <small>Take Control of the Samurai</small>
                    </span>
                    <span class="pf-load-pill">0%</span>
                  </button>
                </div>
              </div>
            </div>

            <button class="pf-replay-reveal-btn" id="pf-replay-reveal" type="button" title="Replay the Sakura Wash-Away Reveal">
              <span aria-hidden="true">&#x21BB;</span>
              <span>Replay Sakura Reveal</span>
            </button>

            <button class="pf-scroll-cue" type="button" data-scroll-to="pf-craft">
              <span>Scroll to Journey</span>
              <span class="pf-scroll-line" aria-hidden="true"><i></i></span>
            </button>
          </div>
        </section>

        <!-- CHAPTER 02: THE CRAFT (Sougen Translucent Split Over Live Orbiting 3D Samurai) -->
        <section class="pf-section pf-craft" id="pf-craft" data-chapter="1">
          <div class="pf-container pf-craft-grid">
            <div class="pf-craft-sticky">
              <div class="pf-craft-crest" id="pf-craft-crest" aria-hidden="true">
                <svg viewBox="0 0 240 240">
                  <circle cx="120" cy="120" r="108" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="4 7" />
                  <circle cx="120" cy="120" r="82" fill="none" stroke="currentColor" stroke-width="1.2" opacity="0.55" />
                  <circle cx="120" cy="120" r="44" fill="none" stroke="currentColor" stroke-width="1" opacity="0.4" />
                  <path d="M120 12 L128 96 L228 120 L128 144 L120 228 L112 144 L12 120 L112 96 Z" fill="none" stroke="currentColor" stroke-width="1" opacity="0.35" />
                </svg>
              </div>

              <div class="pf-chapter-kicker pf-kicker-light">
                <span class="pf-chapter-kanji">壱</span>
                <span>CHAPTER 02 &mdash; THE CRAFT</span>
              </div>
              <h2 class="pf-section-heading pf-heading-light">
                Engineering <em>Living</em><br />Digital Realms
              </h2>
              <p class="pf-section-lead pf-lead-light">
                ${PORTFOLIO_PROFILE.tagline}
              </p>

              <div class="pf-craft-stats">
                <div>
                  <strong>60 FPS</strong>
                  <span>Real-Time WebGL</span>
                </div>
                <div>
                  <strong>AI + 3D</strong>
                  <span>End-to-End Stack</span>
                </div>
                <div>
                  <strong>9 Zones</strong>
                  <span>Playable Island</span>
                </div>
              </div>
            </div>

            <div class="pf-craft-cards">
              ${craftCardsHtml}
            </div>
          </div>
        </section>

        <!-- CHAPTER 03: SELECTED WORKS (Atmospheric Sumi-Glass Showcase Over Harbor Torii Vista) -->
        <section class="pf-section pf-works" id="pf-works" data-chapter="2">
          <div class="pf-works-curtain" id="pf-works-curtain">
            <div class="pf-container">
              <div class="pf-works-header" data-reveal>
                <div class="pf-chapter-kicker pf-kicker-light">
                  <span class="pf-chapter-kanji">弐</span>
                  <span>CHAPTER 03 &mdash; SELECTED WORKS</span>
                </div>
                <div class="pf-works-header-row">
                  <h2 class="pf-section-heading pf-heading-light">
                    Featured <em>Creations</em>
                  </h2>
                  <p class="pf-works-intro">
                    Every pillar of my work is embodied inside the live 3D island behind these cards. Inspect a project here or step straight into its landmark.
                  </p>
                </div>
              </div>

              <div class="pf-works-list">
                ${worksHtml}
              </div>
            </div>
          </div>
        </section>

        <!-- CHAPTER 04: JOURNEY & MILESTONES (Sougen Sticky Two-Column Timeline Over Panoramic Island) -->
        <section class="pf-section pf-journey" id="pf-journey" data-chapter="3">
          <div class="pf-container pf-journey-grid">
            <div class="pf-journey-sticky">
              <div class="pf-chapter-kicker pf-kicker-light">
                <span class="pf-chapter-kanji">参</span>
                <span>CHAPTER 04 &mdash; JOURNEY</span>
              </div>
              <h2 class="pf-section-heading pf-heading-light">
                Path of the <em>Builder</em>
              </h2>
              <p class="pf-section-lead pf-lead-light">
                From web craftsmanship and procedural 3D engines to autonomous AI agent systems—every chapter builds toward worlds that think and feel alive.
              </p>

              <div class="pf-journey-meter">
                <div class="pf-journey-counter" id="pf-journey-counter">01 / 04</div>
                <div class="pf-journey-track">
                  <div class="pf-journey-fill" id="pf-journey-line-fill"></div>
                </div>
              </div>

              <button class="pf-inline-world-btn" type="button" data-enter-world="">
                <span>Enter the Island Directly</span>
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M4 10h11m-4-5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
            </div>

            <div class="pf-journey-list">
              ${milestonesHtml}
            </div>
          </div>
        </section>

        <!-- CHAPTER 05: THE TORII PORTAL (Scroll-Driven Final Descent Into Direct Samurai Control!) -->
        <section class="pf-section pf-portal" id="pf-portal" data-chapter="4">
          <div class="pf-portal-sticky">
            <svg class="pf-portal-mask-svg" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <defs>
                <mask id="pf-portal-cutout-mask">
                  <rect width="1000" height="1000" fill="white" />
                  <circle id="pf-portal-hole" cx="500" cy="500" r="240" fill="black" />
                </mask>
                <radialGradient id="pf-portal-veil-grad" cx="50%" cy="50%" r="72%">
                  <stop offset="0%" stop-color="rgba(16, 20, 32, 0.72)" />
                  <stop offset="60%" stop-color="rgba(10, 14, 24, 0.86)" />
                  <stop offset="100%" stop-color="rgba(6, 9, 16, 0.94)" />
                </radialGradient>
              </defs>
              <rect width="1000" height="1000" fill="url(#pf-portal-veil-grad)" mask="url(#pf-portal-cutout-mask)" />
            </svg>

            <div class="pf-portal-rim" id="pf-portal-rim" aria-hidden="true">
              <svg class="pf-portal-ring-svg" viewBox="0 0 260 260">
                <circle cx="130" cy="130" r="122" class="pf-ring-track" />
                <circle cx="130" cy="130" r="122" class="pf-ring-progress" id="pf-portal-ring-progress" />
              </svg>
            </div>

            <div class="pf-portal-copy" id="pf-portal-copy">
              <div class="pf-portal-kicker">
                <span class="pf-chapter-kanji">肆</span>
                <span>THE COASTAL SAMURAI REALM</span>
              </div>
              <h2 class="pf-portal-title">Step Beyond the Ink</h2>
              <p class="pf-portal-sub">
                Keep scrolling to glide behind the Samurai and cross the Harbor Torii—or take control right now.
              </p>
              <div class="pf-portal-actions">
                <button class="pf-portal-enter-btn" type="button" data-enter-world="">
                  <span>Enter 3D World Now</span>
                  <span class="pf-load-pill">0%</span>
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M4 10h11m-4-5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                </button>
              </div>
              <div class="pf-portal-meter">
                <span>SCROLL TO TAKE CONTROL</span>
                <strong id="pf-portal-pct">0%</strong>
              </div>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  private renderSocialIcon(id: string): string {
    if (id === 'instagram') {
      return `<svg class="pf-social-glyph" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.2" cy="6.8" r="1.2" fill="currentColor"/></svg>`;
    }
    if (id === 'linkedin') {
      return `<svg class="pf-social-glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.94 8.5H4.1V19h2.84V8.5zM5.52 4.2a1.65 1.65 0 1 0 0 3.3 1.65 1.65 0 0 0 0-3.3zM19.9 12.6c0-2.78-1.48-4.3-3.82-4.3-1.76 0-2.55.97-2.99 1.65V8.5h-2.84c.04.8 0 10.5 0 10.5h2.84v-5.86c0-.31.02-.63.11-.85.25-.63.82-1.28 1.78-1.28 1.26 0 1.76.96 1.76 2.37V19h2.84l.32-6.4z" fill="currentColor"/></svg>`;
    }
    return `<svg class="pf-social-glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5a9.5 9.5 0 0 0-3 18.52c.48.09.65-.21.65-.46v-1.63c-2.66.58-3.22-1.28-3.22-1.28-.44-1.1-1.06-1.4-1.06-1.4-.87-.6.07-.59.07-.59.96.07 1.47.99 1.47.99.85 1.46 2.24 1.04 2.79.79.09-.62.33-1.04.6-1.28-2.12-.24-4.36-1.06-4.36-4.73 0-1.04.37-1.9.99-2.57-.1-.24-.43-1.22.09-2.53 0 0 .8-.26 2.63.98a9.1 9.1 0 0 1 4.78 0c1.82-1.24 2.62-.98 2.62-.98.52 1.31.19 2.29.1 2.53.62.67.99 1.53.99 2.57 0 3.68-2.24 4.49-4.38 4.72.34.3.65.88.65 1.78v2.64c0 .25.17.55.66.46A9.5 9.5 0 0 0 12 2.5z" fill="currentColor"/></svg>`;
  }

  private bindEvents(): void {
    this.root.querySelectorAll<HTMLElement>('[data-scroll-to]').forEach((el) => {
      el.addEventListener('click', () => {
        const targetId = el.dataset.scrollTo;
        if (!targetId) return;
        const target = this.root.querySelector(`#${targetId}`) as HTMLElement | null;
        if (target) {
          if (targetId !== 'pf-hero' && this.washState === 'painting' && this.worldReady) {
            this.startSakuraWashAway();
          }
          this.scroller.scrollTo({ top: target.offsetTop, behavior: 'smooth' });
        }
      });
    });

    this.enterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const lmId = btn.dataset.enterWorld || undefined;
        this.triggerEnterWorld(lmId, false);
      });
    });

    this.themeToggleBtn.addEventListener('click', () => {
      this.toggleThemeWithSakura();
    });

    this.replayBtn.addEventListener('click', () => {
      if (!this.worldReady) return;
      this.scroller.scrollTo({ top: 0, behavior: 'smooth' });
      this.washState = 'painting';
      this.washProgress = 0;
      this.heroStage.style.setProperty('--wash-t', '0');
      this.heroStage.classList.remove('is-awakened', 'is-washing');
      this.renderHeroPainting(0);
      window.setTimeout(() => {
        this.startSakuraWashAway();
      }, SAKURA_REPLAY_DELAY_MS);
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      this.pointerX = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointerY = (e.clientY / window.innerHeight) * 2 - 1;
    });

    window.addEventListener('resize', () => {
      this.resizeCanvases();
      this.renderHeroPainting(this.washProgress);
    });
  }

  private resizeCanvases(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth;
    const h = window.innerHeight;

    this.petalCanvas.width = Math.floor(w * dpr);
    this.petalCanvas.height = Math.floor(h * dpr);
    this.petalCanvas.style.width = `${w}px`;
    this.petalCanvas.style.height = `${h}px`;
    this.petalCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Render hero painting canvas at native 1x CSS pixels for locked 60fps alpha-mask compositing
    this.heroCanvas.width = Math.max(1, Math.floor(w));
    this.heroCanvas.height = Math.max(1, Math.floor(h));
    this.heroCanvas.style.width = `${w}px`;
    this.heroCanvas.style.height = `${h}px`;
    this.heroCtx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /**
   * Renders the Sumi-e Samurai Painting (`hero-samurai.jpg`) and dissolves it with a silky,
   * bilinearly-feathered organic sakura-mist mask rendered on a fast offscreen buffer (60 FPS locked).
   */
  private renderHeroPainting(progress: number): void {
    const ctx = this.heroCtx;
    const w = this.heroCanvas.width;
    const h = this.heroCanvas.height;

    ctx.clearRect(0, 0, w, h);
    if (progress >= 0.998) return;

    // Gentle global fade-out across the very last 22% so there is zero pop when finishing
    const tailFade = progress > 0.78 ? Math.max(0, 1 - (progress - 0.78) / 0.22) : 1;
    const smoothTail = tailFade * tailFade * (3 - 2 * tailFade);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = smoothTail;
    if (this.heroImgLoaded) {
      const imgAspect = this.heroImg.naturalWidth / Math.max(1, this.heroImg.naturalHeight);
      const viewAspect = w / Math.max(1, h);
      const bleed = 1.04;
      let drawW = w * bleed;
      let drawH = h * bleed;
      if (viewAspect > imgAspect) {
        drawH = drawW / imgAspect;
      } else {
        drawW = drawH * imgAspect;
      }
      const px = this.smoothPointerX * -12;
      const py = this.smoothPointerY * -8;
      const dx = (w - drawW) * 0.62 + px;
      const dy = (h - drawH) * 0.5 + py;
      ctx.drawImage(this.heroImg, dx, dy, drawW, drawH);
    } else {
      ctx.fillStyle = '#f2ede2';
      ctx.fillRect(0, 0, w, h);
    }

    if (progress > 0.002) {
      // Quintic smootherstep for buttery acceleration & deceleration
      const p = Math.min(1, Math.max(0, progress));
      const ease = p * p * p * (p * (p * 6 - 15) + 10);
      const front = -0.34 + ease * 1.72;

      // Paint ultra-feathered diagonal mist mask onto tiny 256x144 offscreen canvas
      const mw = this.maskCanvas.width;
      const mh = this.maskCanvas.height;
      const mctx = this.maskCtx;
      mctx.clearRect(0, 0, mw, mh);

      const axisX = -mw;
      const axisY = mh;
      const perpX = mh * 0.55;
      const perpY = mw * 0.55;
      const diag = Math.hypot(mw, mh);

      // Generous wide feather band (0.52 diagonal width) -> pure sumi-e ink-wash mist melt
      const gx0 = mw + axisX * (front - 0.42);
      const gy0 = 0 + axisY * (front - 0.42);
      const gx1 = mw + axisX * (front + 0.24);
      const gy1 = 0 + axisY * (front + 0.24);
      const sweep = mctx.createLinearGradient(gx0, gy0, gx1, gy1);
      sweep.addColorStop(0, 'rgba(0,0,0,1)');
      sweep.addColorStop(0.45, 'rgba(0,0,0,0.88)');
      sweep.addColorStop(0.78, 'rgba(0,0,0,0.34)');
      sweep.addColorStop(1, 'rgba(0,0,0,0)');
      mctx.fillStyle = sweep;
      mctx.fillRect(0, 0, mw, mh);

      // 14 billowing soft mist lobes breaking up the leading edge organically
      const now = performance.now() * 0.0012;
      for (const puff of this.washPuffs) {
        const wobble = Math.sin(now + puff.wobblePhase) * 0.022;
        const t = front + puff.tOffset + wobble;
        const cx = mw + axisX * t + (puff.perpNorm - 0.5) * perpX;
        const cy = 0 + axisY * t + (puff.perpNorm - 0.5) * perpY;
        const r = diag * puff.rxFactor;
        const rg = mctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
        rg.addColorStop(0, 'rgba(0,0,0,0.92)');
        rg.addColorStop(0.5, 'rgba(0,0,0,0.45)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        mctx.fillStyle = rg;
        mctx.beginPath();
        mctx.arc(cx, cy, r, 0, Math.PI * 2);
        mctx.fill();
      }

      // Apply soft crimson-pink mist shimmer subtly along the moving wash front
      const glowAlpha = Math.sin(p * Math.PI) * 0.26;
      if (glowAlpha > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.globalAlpha = 1;
        const sg0x = w + (-w) * (front - 0.06);
        const sg0y = h * (front - 0.06);
        const sg1x = w + (-w) * (front + 0.28);
        const sg1y = h * (front + 0.28);
        const mistGrad = ctx.createLinearGradient(sg0x, sg0y, sg1x, sg1y);
        mistGrad.addColorStop(0, 'rgba(255, 175, 200, 0)');
        mistGrad.addColorStop(0.45, `rgba(255, 172, 198, ${glowAlpha.toFixed(3)})`);
        mistGrad.addColorStop(1, 'rgba(255, 175, 200, 0)');
        ctx.fillStyle = mistGrad;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }

      // Single GPU-accelerated bilinearly-smoothed destination-out composite!
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.maskCanvas, 0, 0, w, h);
    }

    ctx.restore();
  }

  private loop = (nowMs = performance.now()): void => {
    this.rafId = requestAnimationFrame(this.loop);
    if (!this.active) return;

    const elapsedMs = nowMs - this.lastTime;
    if (elapsedMs < 1000 / 60 - 1.5) return;
    const dt = Math.min(0.05, Math.max(0.001, elapsedMs * 0.001));
    this.lastTime = nowMs;

    const vh = window.innerHeight || 1;
    const rawY = this.scroller.scrollTop;
    const maxScroll = Math.max(1, this.scroller.scrollHeight - vh);

    this.smoothScrollY += (rawY - this.smoothScrollY) * 0.14;
    this.scrollVelocity = rawY - this.lastScrollY;
    this.lastScrollY = rawY;

    this.smoothPointerX += (this.pointerX - this.smoothPointerX) * 0.08;
    this.smoothPointerY += (this.pointerY - this.smoothPointerY) * 0.08;

    // Feed cursor directly to 3D Samurai head/stance tracking + camera parallax!
    this.callbacks.onShowcasePointer(this.smoothPointerX, this.smoothPointerY);

    // If visitor starts scrolling before auto-awakening fires, kick off the sakura wash-away immediately!
    if (rawY > 36 && this.washState === 'painting' && this.worldReady) {
      this.startSakuraWashAway();
    }

    // Advance the Mysterious Sakura Wash-Away Reveal
    if (this.washState === 'washing') {
      this.washElapsed += dt;
      this.washProgress = Math.min(1, this.washElapsed / this.washDuration);

      // Continuous scrim & lighting blend tied smoothly to washProgress (zero sudden jump!)
      const scrimBlend = Math.min(1, Math.max(0, (this.washProgress - 0.18) / 0.65));
      const smoothScrim = scrimBlend * scrimBlend * (3 - 2 * scrimBlend);
      this.heroStage.style.setProperty('--wash-t', smoothScrim.toFixed(4));

      // Trigger the 3D Samurai awakening swirl right as the sakura breeze uncovers him on the right
      if (!this.didTrigger3DAwaken && this.washProgress >= 0.22) {
        this.didTrigger3DAwaken = true;
        this.callbacks.onSamuraiAwaken();
      }

      if (this.washProgress >= 0.48) {
        this.heroStage.classList.add('is-awakened');
      }

      this.renderHeroPainting(this.washProgress);

      if (this.washProgress >= 1) {
        this.washState = 'awakened';
        this.heroStage.style.setProperty('--wash-t', '1');
        this.heroStage.classList.remove('is-washing');
        this.heroStage.classList.add('is-awakened');
      }
    } else if (this.washState === 'painting') {
      // Keep gentle cursor parallax live on the intact painting before wash-away begins
      this.renderHeroPainting(0);
    }

    const globalProgress = Math.max(0, Math.min(1, this.smoothScrollY / maxScroll));
    this.navProgressFill.style.transform = `scaleX(${globalProgress.toFixed(4)})`;

    // Drive continuous 5-chapter 3D Sougen camera spline & Samurai turn directly from global scroll!
    this.callbacks.onPortalProgress(globalProgress);

    // Navbar tone: always warm frosted parchment in Light/Day mode; dark translucent sumi in Dark/Night mode once awakened
    const isDarkNav = this.theme === 'dark' && (this.washProgress >= 0.44 || this.smoothScrollY > 60);
    this.navEl.classList.toggle('is-scrolled', this.smoothScrollY > 40);
    this.navEl.classList.toggle('is-dark', isDarkNav);

    // 1. Hero content gentle scroll-out lift
    const heroRatio = Math.max(0, Math.min(1.2, this.smoothScrollY / vh));
    const px = this.smoothPointerX * -10;
    this.heroContent.style.transform = `translate3d(${(px * -0.35).toFixed(1)}px, ${(-heroRatio * 70).toFixed(1)}px, 0)`;
    this.heroContent.style.opacity = `${Math.max(0, 1 - heroRatio * 1.25).toFixed(3)}`;

    // 2. Rotating Kamon crest in Chapter 02
    this.craftCrest.style.transform = `rotate(${(this.smoothScrollY * 0.065).toFixed(2)}deg)`;

    // 3. Chapter 03 subtle clip-path entrance polish
    const worksRect = this.worksCurtain.getBoundingClientRect();
    const worksEnter = Math.max(0, Math.min(1, (vh * 0.96 - worksRect.top) / (vh * 0.55)));
    const insetSide = (1 - worksEnter) * 3.5;
    const radius = (1 - worksEnter) * 34;
    this.worksCurtain.style.clipPath = `inset(0% ${insetSide.toFixed(2)}% 0% ${insetSide.toFixed(2)}% round ${radius.toFixed(1)}px)`;

    // 4. Staggered reveal items
    this.revealItems.forEach((el) => {
      if (el.classList.contains('is-visible')) return;
      const r = el.getBoundingClientRect();
      if (r.top < vh * 0.88) {
        el.classList.add('is-visible');
      }
    });

    // 5. Chapter 04 Sticky Milestone Timeline illumination
    let activeMilestone = 0;
    this.milestoneCards.forEach((card, idx) => {
      const r = card.getBoundingClientRect();
      const centerDist = Math.abs(r.top + r.height * 0.5 - vh * 0.48);
      const isFocused = centerDist < vh * 0.28;
      card.classList.toggle('is-active', isFocused);
      if (r.top < vh * 0.56) {
        activeMilestone = idx;
      }
    });
    const journeyRatio = (activeMilestone + 1) / Math.max(1, this.milestoneCards.length);
    this.journeyLineFill.style.transform = `scaleY(${journeyRatio.toFixed(3)})`;
    this.journeyCounter.textContent = `${String(activeMilestone + 1).padStart(2, '0')} / ${String(
      this.milestoneCards.length
    ).padStart(2, '0')}`;

    // 6. Active chapter nav highlight
    const sections = this.root.querySelectorAll<HTMLElement>('.pf-section');
    let currentChapter = 0;
    sections.forEach((sec, idx) => {
      const r = sec.getBoundingClientRect();
      if (r.top <= vh * 0.42) currentChapter = idx;
    });
    this.navLinks.forEach((link, idx) => {
      link.classList.toggle('is-active', idx === currentChapter);
    });

    // 7. Chapter 05 — THE TORII PORTAL FINALE (expands smoothly into direct Samurai gameplay)
    const portalTop = this.portalSection.offsetTop;
    const portalScrollSpan = Math.max(1, this.portalSection.offsetHeight - vh);
    const portalProgress = Math.max(0, Math.min(1, (this.smoothScrollY - portalTop) / portalScrollSpan));

    const easedOpen =
      portalProgress < 0.5
        ? 2 * portalProgress * portalProgress
        : 1 - Math.pow(-2 * portalProgress + 2, 2) / 2;
    const holeRadius = 210 + easedOpen * 650;
    this.portalHoleCircle.setAttribute('r', holeRadius.toFixed(1));

    const rimScale = 1.0 + easedOpen * 3.4;
    const rimOpacity = Math.max(0, 1 - Math.max(0, (portalProgress - 0.58) / 0.36));
    this.portalRimRing.style.transform = `translate(-50%, -50%) scale(${rimScale.toFixed(3)})`;
    this.portalRimRing.style.opacity = rimOpacity.toFixed(3);

    const circumference = 2 * Math.PI * 122;
    this.portalRingProgress.style.strokeDasharray = `${circumference}`;
    this.portalRingProgress.style.strokeDashoffset = `${circumference * (1 - portalProgress)}`;
    this.portalPctEl.textContent = `${Math.round(portalProgress * 100)}%`;

    const copyFade = Math.max(0, 1 - Math.max(0, (portalProgress - 0.30) / 0.38));
    this.portalCopy.style.opacity = copyFade.toFixed(3);
    this.portalCopy.style.transform = `translate3d(0, ${(-portalProgress * 44).toFixed(1)}px, 0) scale(${(
      1 +
      portalProgress * 0.07
    ).toFixed(3)})`;
    this.portalCopy.style.pointerEvents = copyFade < 0.15 ? 'none' : 'auto';

    if (portalProgress >= 0.955 && !this.portalAutoTriggered) {
      this.portalAutoTriggered = true;
      this.triggerEnterWorld(undefined, true);
    } else if (portalProgress < 0.8) {
      this.portalAutoTriggered = false;
    }

    // 8. Render ambient + storm sakura petals
    this.renderPetals(dt, portalProgress);
  };

  private renderPetals(dt: number, portalProgress: number): void {
    const ctx = this.petalCtx;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    const globalAlpha = Math.max(0, 1 - Math.max(0, (portalProgress - 0.72) / 0.28));
    const now = performance.now() * 0.0014;
    const scrollWind = Math.max(-220, Math.min(220, this.scrollVelocity * 1.8));

    // Ambient slow drifting blossoms (dt-normalized & GPU stamp drawn)
    if (globalAlpha > 0.02) {
      for (const p of this.ambientPetals) {
        p.x += (p.vx + Math.sin(now * p.swayFreq + p.swayPhase) * p.swayAmp) * dt;
        p.y += (p.vy - scrollWind * 0.35) * dt;
        p.rot += p.rotSpeed * dt;
        p.tumblePhase += p.tumbleSpeed * dt;
        p.scaleX = 0.45 + 0.55 * Math.abs(Math.cos(p.tumblePhase));

        if (p.x < -36) p.x = w + 28;
        if (p.x > w + 36) p.x = -28;
        if (p.y > h + 36) {
          p.y = -28;
          p.x = Math.random() * w;
        } else if (p.y < -36) {
          p.y = h + 28;
        }

        this.drawStampedPetal(ctx, p, p.alpha * globalAlpha);
      }
    }

    // Sweeping Sakura Storm Wave petals (staggered graceful release + 3D-like tumble foreshortening)
    for (let i = this.stormPetals.length - 1; i >= 0; i--) {
      const p = this.stormPetals[i];
      p.age += dt;
      if (p.age < p.delay) continue;
      const activeAge = p.age - p.delay;
      if (activeAge >= p.life) {
        this.stormPetals.splice(i, 1);
        continue;
      }

      // Gentle aerodynamic deceleration so petals glide organically rather than flying like rigid darts
      const drag = Math.exp(-0.22 * dt);
      p.vx *= drag;
      const sway = Math.sin(now * p.swayFreq + p.swayPhase) * p.swayAmp;
      p.x += p.vx * dt;
      p.y += (p.vy + sway) * dt;
      p.rot += p.rotSpeed * dt;
      p.tumblePhase += p.tumbleSpeed * dt;
      p.scaleX = 0.35 + 0.65 * Math.abs(Math.cos(p.tumblePhase));

      const fadeIn = Math.min(1, activeAge / 0.28);
      const fadeOut = activeAge > p.life - 0.72 ? Math.max(0, (p.life - activeAge) / 0.72) : 1;
      const a = p.alpha * fadeIn * fadeIn * fadeOut;
      if (a > 0.01 && p.x > -48 && p.x < w + 64 && p.y > -64 && p.y < h + 64) {
        this.drawStampedPetal(ctx, p, a);
      }
    }
  }

  private drawStampedPetal(ctx: CanvasRenderingContext2D, p: Petal2D, alpha: number): void {
    const stamp = this.petalStamps[p.stampIdx];
    if (!stamp) return;
    const half = p.size * 0.5;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.scale(p.scaleX, 1);
    ctx.globalAlpha = alpha;
    ctx.drawImage(stamp, -half, -half, p.size, p.size);
    ctx.restore();
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    if (this.autoAwakenTimer !== null) window.clearTimeout(this.autoAwakenTimer);
    if (this.themeSwitchTimer !== null) window.clearTimeout(this.themeSwitchTimer);
    if (this.themeWaveEndTimer !== null) window.clearTimeout(this.themeWaveEndTimer);
  }
}
