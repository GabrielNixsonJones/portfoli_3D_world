import {
  CRAFT_PILLARS,
  FEATURED_WORKS,
  JOURNEY_MILESTONES,
  PORTFOLIO_PROFILE,
} from '../data/portfolioContent';

export interface PortfolioCallbacks {
  onPortalProgress: (progress: number) => void;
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
  swayAmp: number;
  alpha: number;
  tint: string;
}

export class PortfolioExperience {
  private readonly root: HTMLElement;
  private readonly callbacks: PortfolioCallbacks;

  private readonly scroller: HTMLElement;
  private readonly navEl: HTMLElement;
  private readonly navProgressFill: HTMLElement;
  private readonly navLinks: NodeListOf<HTMLButtonElement>;
  private readonly enterButtons: NodeListOf<HTMLButtonElement>;
  private readonly heroBgLayer: HTMLElement;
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

  private readonly petals: Petal2D[] = [];
  private active = true;
  private worldReady = false;
  private worldLoadRatio = 0;
  private pendingEnterLandmark: string | null | undefined = undefined;
  private isTransitioning = false;
  private portalAutoTriggered = false;

  private smoothScrollY = 0;
  private lastScrollY = 0;
  private scrollVelocity = 0;
  private pointerX = 0;
  private pointerY = 0;
  private smoothPointerX = 0;
  private smoothPointerY = 0;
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
    this.heroBgLayer = this.root.querySelector('#pf-hero-bg') as HTMLElement;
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

    this.initPetals();
    this.bindEvents();
    this.resizeCanvas();

    // Smooth Sougen-style intro veil lift
    window.setTimeout(() => {
      this.introVeil.classList.add('is-lifted');
      this.root.classList.add('is-entered');
    }, 420);

    this.rafId = requestAnimationFrame(this.loop);
  }

  public get isActive(): boolean {
    return this.active;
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
    }
  }

  public showFromWorld(): void {
    this.active = true;
    this.isTransitioning = false;
    this.portalAutoTriggered = false;
    this.pendingEnterLandmark = undefined;

    this.root.classList.remove('is-world-active', 'is-exiting');
    this.root.setAttribute('aria-hidden', 'false');

    // Scroll cleanly back to the top hero when returning from the 3D world
    this.scroller.scrollTop = 0;
    this.smoothScrollY = 0;
    this.lastScrollY = 0;
    this.callbacks.onPortalProgress(0);

    // Subtle ink-curtain reveal back into the portfolio
    this.transitionCurtain.classList.add('is-returning');
    window.setTimeout(() => {
      this.transitionCurtain.classList.remove('is-returning');
    }, 680);
  }

  public triggerEnterWorld(landmarkId?: string, fromPortalScroll = false): void {
    if (!this.active || this.isTransitioning) return;

    if (!this.worldReady) {
      // Queue seamless transition as soon as the 3D island finishes streaming
      this.pendingEnterLandmark = landmarkId ?? null;
      this.transitionCurtain.classList.add('is-waiting');
      return;
    }

    this.isTransitioning = true;
    this.transitionCurtain.classList.remove('is-waiting');

    if (fromPortalScroll) {
      // Already zoomed smoothly through the circular portal — crossfade directly into gameplay!
      this.root.classList.add('is-exiting');
      this.callbacks.onEnterWorld(landmarkId);
      window.setTimeout(() => {
        this.active = false;
        this.isTransitioning = false;
        this.root.classList.add('is-world-active');
        this.root.classList.remove('is-exiting');
        this.root.setAttribute('aria-hidden', 'true');
      }, 620);
      return;
    }

    // Direct button click ("Enter 3D World" / "Visit Landmark"): dramatic crimson-sakura aperture sweep
    this.transitionCurtain.classList.add('is-sweeping');
    window.setTimeout(() => {
      this.callbacks.onEnterWorld(landmarkId);
      this.root.classList.add('is-world-active');
      this.root.setAttribute('aria-hidden', 'true');
    }, 340);
    window.setTimeout(() => {
      this.active = false;
      this.isTransitioning = false;
      this.transitionCurtain.classList.remove('is-sweeping');
    }, 920);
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
      <!-- Subtle Intro Veil (fast Sougen-style thin progress lift) -->
      <div class="pf-intro-veil" id="pf-intro-veil" aria-hidden="true">
        <div class="pf-intro-inner">
          <div class="pf-intro-seal">${PORTFOLIO_PROFILE.seal}</div>
          <div class="pf-intro-bar"><span></span></div>
        </div>
      </div>

      <!-- Direct World-Entry Crimson/Ink Aperture Sweep -->
      <div class="pf-transition-curtain" id="pf-transition-curtain" aria-hidden="true">
        <div class="pf-curtain-seal">
          <span>参</span>
          <small>ENTERING COASTAL SAMURAI ISLAND</small>
        </div>
      </div>

      <!-- Live 2D Sakura Petal & Ink Dust Canvas Overlay -->
      <canvas id="pf-petals-canvas" aria-hidden="true"></canvas>

      <!-- Floating Top Navigation Bar -->
      <header class="pf-nav" id="pf-nav">
        <div class="pf-nav-inner">
          <button class="pf-nav-brand" type="button" data-scroll-to="pf-hero">
            <span class="pf-nav-seal">${PORTFOLIO_PROFILE.seal}</span>
            <span class="pf-nav-name">GABRIEL NIXON</span>
          </button>

          <nav class="pf-nav-links" aria-label="Portfolio chapters">
            <button class="pf-nav-link is-active" type="button" data-scroll-to="pf-hero">01 Origin</button>
            <button class="pf-nav-link" type="button" data-scroll-to="pf-craft">02 Craft</button>
            <button class="pf-nav-link" type="button" data-scroll-to="pf-works">03 Works</button>
            <button class="pf-nav-link" type="button" data-scroll-to="pf-journey">04 Journey</button>
            <button class="pf-nav-link" type="button" data-scroll-to="pf-portal">05 Realm</button>
          </nav>

          <button class="pf-enter-cta" type="button" data-enter-world="">
            <span class="pf-enter-cta-dot" aria-hidden="true"></span>
            <span class="pf-enter-cta-text">Enter 3D World</span>
            <span class="pf-load-pill">0%</span>
            <svg class="pf-enter-cta-arrow" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M4 10h11m-4-5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
        <div class="pf-nav-progress-track">
          <div class="pf-nav-progress-fill" id="pf-nav-progress"></div>
        </div>
      </header>

      <!-- Main Scroll Container -->
      <div class="pf-scroller" id="pf-scroller">
        <!-- CHAPTER 01: HERO (Faithful to Gabriel's Sumi-e Reference Design) -->
        <section class="pf-section pf-hero" id="pf-hero" data-chapter="0">
          <div class="pf-hero-stage">
            <div class="pf-hero-bg" id="pf-hero-bg">
              <img src="./images/hero-samurai.jpg" alt="Crimson & Gold Mecha Samurai Sumi-e Illustration" draggable="false" />
              <div class="pf-hero-paper-vignette"></div>
            </div>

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
                      <small>Explore the Samurai Island</small>
                    </span>
                    <span class="pf-load-pill">0%</span>
                  </button>
                </div>
              </div>
            </div>

            <button class="pf-scroll-cue" type="button" data-scroll-to="pf-craft">
              <span>Scroll to Journey</span>
              <span class="pf-scroll-line" aria-hidden="true"><i></i></span>
            </button>
          </div>
        </section>

        <!-- CHAPTER 02: THE CRAFT (Sougen Sticky Split Ecosystem Grid) -->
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

              <div class="pf-chapter-kicker">
                <span class="pf-chapter-kanji">壱</span>
                <span>CHAPTER 02 &mdash; THE CRAFT</span>
              </div>
              <h2 class="pf-section-heading">
                Engineering <em>Living</em><br />Digital Realms
              </h2>
              <p class="pf-section-lead">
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

        <!-- CHAPTER 03: SELECTED WORKS (Sougen High-Contrast Sumi Curtain Reveal) -->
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
                    Each discipline comes alive inside the interactive island below. Inspect a project here or step directly into its landmark in the 3D world.
                  </p>
                </div>
              </div>

              <div class="pf-works-list">
                ${worksHtml}
              </div>
            </div>
          </div>
        </section>

        <!-- CHAPTER 04: JOURNEY & MILESTONES (Sougen Sticky Two-Column Timeline) -->
        <section class="pf-section pf-journey" id="pf-journey" data-chapter="3">
          <div class="pf-container pf-journey-grid">
            <div class="pf-journey-sticky">
              <div class="pf-chapter-kicker">
                <span class="pf-chapter-kanji">参</span>
                <span>CHAPTER 04 &mdash; JOURNEY</span>
              </div>
              <h2 class="pf-section-heading">
                Path of the <em>Builder</em>
              </h2>
              <p class="pf-section-lead">
                From web craftsmanship and procedural 3D engines to autonomous AI agent systems—every chapter builds toward worlds that think and feel alive.
              </p>

              <div class="pf-journey-meter">
                <div class="pf-journey-counter" id="pf-journey-counter">01 / 04</div>
                <div class="pf-journey-track">
                  <div class="pf-journey-fill" id="pf-journey-line-fill"></div>
                </div>
              </div>

              <button class="pf-inline-world-btn" type="button" data-enter-world="">
                <span>Skip Straight to the Island</span>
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

        <!-- CHAPTER 05: THE TORII PORTAL (Scroll-Driven Aperture Into the Live 3D World!) -->
        <section class="pf-section pf-portal" id="pf-portal" data-chapter="4">
          <div class="pf-portal-sticky">
            <!-- Full-viewport parchment/indigo veil with a LIVE circular hole revealing the 3D Three.js canvas behind -->
            <svg class="pf-portal-mask-svg" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <defs>
                <mask id="pf-portal-cutout-mask">
                  <rect width="1000" height="1000" fill="white" />
                  <circle id="pf-portal-hole" cx="500" cy="500" r="175" fill="black" />
                </mask>
                <radialGradient id="pf-portal-veil-grad" cx="50%" cy="50%" r="72%">
                  <stop offset="0%" stop-color="#171b26" />
                  <stop offset="58%" stop-color="#111520" />
                  <stop offset="100%" stop-color="#090c14" />
                </radialGradient>
              </defs>
              <rect width="1000" height="1000" fill="url(#pf-portal-veil-grad)" mask="url(#pf-portal-cutout-mask)" />
            </svg>

            <!-- Glowing Crimson & Gold Portal Ring framing the live 3D island preview -->
            <div class="pf-portal-rim" id="pf-portal-rim" aria-hidden="true">
              <svg class="pf-portal-ring-svg" viewBox="0 0 260 260">
                <circle cx="130" cy="130" r="122" class="pf-ring-track" />
                <circle cx="130" cy="130" r="122" class="pf-ring-progress" id="pf-portal-ring-progress" />
              </svg>
            </div>

            <!-- Centered Portal Copy & Direct Entry Trigger -->
            <div class="pf-portal-copy" id="pf-portal-copy">
              <div class="pf-portal-kicker">
                <span class="pf-chapter-kanji">肆</span>
                <span>THE COASTAL SAMURAI REALM</span>
              </div>
              <h2 class="pf-portal-title">Step Beyond the Ink</h2>
              <p class="pf-portal-sub">
                Keep scrolling to glide through the Torii gate into the live 3D island—or enter immediately.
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
                <span>SCROLL TO CROSS THE PORTAL</span>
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
    // Smooth anchor navigation
    this.root.querySelectorAll<HTMLElement>('[data-scroll-to]').forEach((el) => {
      el.addEventListener('click', () => {
        const targetId = el.dataset.scrollTo;
        if (!targetId) return;
        const target = this.root.querySelector(`#${targetId}`) as HTMLElement | null;
        if (target) {
          this.scroller.scrollTo({ top: target.offsetTop, behavior: 'smooth' });
        }
      });
    });

    // Direct "Enter 3D World" triggers (top bar, hero, journey, portal, & project landmark jumps)
    this.enterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const lmId = btn.dataset.enterWorld || undefined;
        this.triggerEnterWorld(lmId, false);
      });
    });

    // Subtle cursor-tracking parallax on hero & craft cards
    window.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      this.pointerX = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointerY = (e.clientY / window.innerHeight) * 2 - 1;
    });

    window.addEventListener('resize', () => {
      this.resizeCanvas();
    });
  }

  private initPetals(): void {
    const tints = ['#d9464a', '#e86f7c', '#f5a5b2', '#c22929', '#2b2623'];
    this.petals.length = 0;
    for (let i = 0; i < 34; i++) {
      const isInkMote = i % 7 === 0;
      this.petals.push({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        vx: -0.35 - Math.random() * 0.55,
        vy: 0.45 + Math.random() * 0.75,
        size: isInkMote ? 2.6 + Math.random() * 2.2 : 5.5 + Math.random() * 6.5,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.032,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 0.35 + Math.random() * 0.65,
        alpha: isInkMote ? 0.22 + Math.random() * 0.18 : 0.42 + Math.random() * 0.42,
        tint: isInkMote ? tints[4] : tints[i % 4],
      });
    }
  }

  private resizeCanvas(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.petalCanvas.width = Math.floor(window.innerWidth * dpr);
    this.petalCanvas.height = Math.floor(window.innerHeight * dpr);
    this.petalCanvas.style.width = `${window.innerWidth}px`;
    this.petalCanvas.style.height = `${window.innerHeight}px`;
    this.petalCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private loop = (): void => {
    this.rafId = requestAnimationFrame(this.loop);
    if (!this.active) return;

    const vh = window.innerHeight || 1;
    const rawY = this.scroller.scrollTop;
    const maxScroll = Math.max(1, this.scroller.scrollHeight - vh);

    // Silky inertial interpolation for all scroll-driven choreography
    this.smoothScrollY += (rawY - this.smoothScrollY) * 0.14;
    this.scrollVelocity = rawY - this.lastScrollY;
    this.lastScrollY = rawY;

    this.smoothPointerX += (this.pointerX - this.smoothPointerX) * 0.08;
    this.smoothPointerY += (this.pointerY - this.smoothPointerY) * 0.08;

    const globalProgress = Math.max(0, Math.min(1, this.smoothScrollY / maxScroll));
    this.navProgressFill.style.transform = `scaleX(${globalProgress.toFixed(4)})`;

    // Navbar tone transition (transparent over Hero, frosted parchment/dark over deeper sections)
    this.navEl.classList.toggle('is-scrolled', this.smoothScrollY > 40);

    // 1. Hero parallax & scroll-out zoom peel
    const heroRatio = Math.max(0, Math.min(1.2, this.smoothScrollY / vh));
    const px = this.smoothPointerX * -14;
    const py = this.smoothPointerY * -9;
    const heroScale = 1.03 + heroRatio * 0.11;
    this.heroBgLayer.style.transform = `translate3d(${px.toFixed(1)}px, ${(py + heroRatio * 42).toFixed(1)}px, 0) scale(${heroScale.toFixed(4)})`;
    this.heroContent.style.transform = `translate3d(${(px * -0.35).toFixed(1)}px, ${(-heroRatio * 74).toFixed(1)}px, 0)`;
    this.heroContent.style.opacity = `${Math.max(0, 1 - heroRatio * 1.18).toFixed(3)}`;

    // 2. Rotating background Kamon crest in Chapter 02
    this.craftCrest.style.transform = `rotate(${(this.smoothScrollY * 0.065).toFixed(2)}deg)`;

    // 3. Chapter 03 High-Contrast Curtain clip-path wipe & dark navbar toggle
    const worksRect = this.worksCurtain.getBoundingClientRect();
    const worksEnter = Math.max(0, Math.min(1, (vh * 0.96 - worksRect.top) / (vh * 0.55)));
    const insetSide = (1 - worksEnter) * 4.5;
    const radius = (1 - worksEnter) * 42;
    this.worksCurtain.style.clipPath = `inset(0% ${insetSide.toFixed(2)}% 0% ${insetSide.toFixed(2)}% round ${radius.toFixed(1)}px)`;

    const inDarkZone =
      (worksRect.top < 72 && worksRect.bottom > 72) ||
      this.portalSection.getBoundingClientRect().top < 80;
    this.navEl.classList.toggle('is-dark', inDarkZone);

    // 4. Generic scroll-triggered staggered reveals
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

    // 6. Active Chapter nav pill highlight
    const sections = this.root.querySelectorAll<HTMLElement>('.pf-section');
    let currentChapter = 0;
    sections.forEach((sec, idx) => {
      const r = sec.getBoundingClientRect();
      if (r.top <= vh * 0.42) currentChapter = idx;
    });
    this.navLinks.forEach((link, idx) => {
      link.classList.toggle('is-active', idx === currentChapter);
    });

    // 7. Chapter 05 — THE TORII PORTAL (Scroll-scrubbed live 3D camera + expanding aperture!)
    const portalTop = this.portalSection.offsetTop;
    const portalScrollSpan = Math.max(1, this.portalSection.offsetHeight - vh);
    const portalProgress = Math.max(0, Math.min(1, (this.smoothScrollY - portalTop) / portalScrollSpan));

    // Feed continuous scroll progress directly into Three.js CameraRig spline!
    this.callbacks.onPortalProgress(portalProgress);

    // Smooth non-linear aperture opening: small glowing moon window -> full-screen 3D world dive
    const easedOpen =
      portalProgress < 0.5
        ? 2 * portalProgress * portalProgress
        : 1 - Math.pow(-2 * portalProgress + 2, 2) / 2;
    const holeRadius = 155 + easedOpen * 690; // 155 -> 845 in 1000x1000 SVG space
    this.portalHoleCircle.setAttribute('r', holeRadius.toFixed(1));

    // Scale crimson-gold rim ring in lockstep with aperture & fade out near completion
    const rimScale = 1.0 + easedOpen * 3.85;
    const rimOpacity = Math.max(0, 1 - Math.max(0, (portalProgress - 0.62) / 0.34));
    this.portalRimRing.style.transform = `translate(-50%, -50%) scale(${rimScale.toFixed(3)})`;
    this.portalRimRing.style.opacity = rimOpacity.toFixed(3);

    // Update circular charge ring around the portal
    const circumference = 2 * Math.PI * 122;
    this.portalRingProgress.style.strokeDasharray = `${circumference}`;
    this.portalRingProgress.style.strokeDashoffset = `${circumference * (1 - portalProgress)}`;
    this.portalPctEl.textContent = `${Math.round(portalProgress * 100)}%`;

    // Lift and dissolve portal copy cleanly as the aperture widens around it
    const copyFade = Math.max(0, 1 - Math.max(0, (portalProgress - 0.34) / 0.38));
    this.portalCopy.style.opacity = copyFade.toFixed(3);
    this.portalCopy.style.transform = `translate3d(0, ${(-portalProgress * 46).toFixed(1)}px, 0) scale(${(
      1 +
      portalProgress * 0.08
    ).toFixed(3)})`;
    this.portalCopy.style.pointerEvents = copyFade < 0.15 ? 'none' : 'auto';

    // Automatic seamless entry into the 3D world at the end of the scroll!
    if (portalProgress >= 0.955 && !this.portalAutoTriggered) {
      this.portalAutoTriggered = true;
      this.triggerEnterWorld(undefined, true);
    } else if (portalProgress < 0.8) {
      this.portalAutoTriggered = false;
    }

    // 8. Animate ambient 2D drifting sakura petals
    this.renderPetals(portalProgress);
  };

  private renderPetals(portalProgress: number): void {
    const ctx = this.petalCtx;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    // Fade petals smoothly during final portal dive
    const globalAlpha = Math.max(0, 1 - Math.max(0, (portalProgress - 0.65) / 0.35));
    if (globalAlpha <= 0.02) return;

    const now = performance.now() * 0.0014;
    const scrollWind = Math.max(-6, Math.min(6, this.scrollVelocity * 0.06));

    for (const p of this.petals) {
      p.x += p.vx + Math.sin(now + p.swayPhase) * p.swayAmp;
      p.y += p.vy - scrollWind * 0.45;
      p.rot += p.rotSpeed;

      if (p.x < -30) p.x = w + 24;
      if (p.x > w + 30) p.x = -24;
      if (p.y > h + 30) {
        p.y = -24;
        p.x = Math.random() * w;
      } else if (p.y < -30) {
        p.y = h + 24;
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = p.alpha * globalAlpha;
      ctx.fillStyle = p.tint;

      if (p.size < 4.8) {
        // Subtle sumi ink ember mote
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Tapered sakura petal silhouette
        const s = p.size;
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.72);
        ctx.bezierCurveTo(s * 0.68, -s * 0.42, s * 0.56, s * 0.52, 0, s * 0.72);
        ctx.bezierCurveTo(-s * 0.56, s * 0.52, -s * 0.68, -s * 0.42, 0, -s * 0.72);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
  }
}
