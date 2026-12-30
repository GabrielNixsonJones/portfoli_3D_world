import * as THREE from 'three';

export type QualityTier = 'high' | 'balanced' | 'lite';

export interface QualityProfile {
  tier: QualityTier;
  label: string;
  maxPixelRatio: number;
  shadowMapSize: number;
  shadowHalfExtent: number;
  refractionEnabled: boolean;
  refractionScale: number;
  aoEnabled: boolean;
  aoScale: number;
  godRaysEnabled: boolean;
  godRayScale: number;
  pbrHighRes: boolean;
  meadowGrassCount: number;
  meadowFlowerCount: number;
  petalCount: number;
}

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    tier: 'high',
    label: 'High',
    maxPixelRatio: 1.5,
    shadowMapSize: 2048,
    shadowHalfExtent: 58,
    refractionEnabled: true,
    refractionScale: 0.52,
    aoEnabled: true,
    aoScale: 0.52,
    godRaysEnabled: true,
    godRayScale: 0.45,
    pbrHighRes: true,
    meadowGrassCount: 1350,
    meadowFlowerCount: 240,
    petalCount: 420,
  },
  balanced: {
    tier: 'balanced',
    label: 'Balanced',
    maxPixelRatio: 1.0,
    shadowMapSize: 1024,
    shadowHalfExtent: 54,
    refractionEnabled: true,
    refractionScale: 0.38,
    aoEnabled: true,
    aoScale: 0.40,
    godRaysEnabled: true,
    godRayScale: 0.35,
    pbrHighRes: false,
    meadowGrassCount: 920,
    meadowFlowerCount: 180,
    petalCount: 300,
  },
  lite: {
    tier: 'lite',
    label: 'Lite',
    maxPixelRatio: 0.85,
    shadowMapSize: 1024,
    shadowHalfExtent: 48,
    refractionEnabled: false,
    refractionScale: 0.32,
    aoEnabled: false,
    aoScale: 0.35,
    godRaysEnabled: false,
    godRayScale: 0.32,
    pbrHighRes: false,
    meadowGrassCount: 650,
    meadowFlowerCount: 130,
    petalCount: 220,
  },
};

/**
 * Inspect WebGL renderer string to choose an optimal initial quality tier automatically:
 * - Dedicated GPUs (NVIDIA RTX/GTX, AMD RX, Apple M-series) -> 'high'
 * - Integrated GPUs (Intel UHD/Iris/HD, AMD Vega/Radeon Graphics, mobile) -> 'balanced'
 * - Software rasterizers (SwiftShader, llvmpipe, Microsoft Basic) -> 'lite'
 */
export function detectInitialQualityTier(renderer: THREE.WebGLRenderer): {
  tier: QualityTier;
  gpuName: string;
} {
  const gl = renderer.getContext();
  let gpuName = 'Unknown GPU';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const raw = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (typeof raw === 'string' && raw.trim()) {
        gpuName = raw.trim();
      }
    }
  } catch {
    // Ignore restricted contexts
  }

  const lower = gpuName.toLowerCase();
  const isSoftware =
    lower.includes('swiftshader') ||
    lower.includes('llvmpipe') ||
    lower.includes('microsoft basic') ||
    lower.includes('software');
  if (isSoftware) {
    return { tier: 'lite', gpuName };
  }

  const isDedicated =
    /\b(rtx|gtx|quadro|titan|radeon\s+rx|rx\s*\d{3,4}|arc\s+a\d|geforce|apple\s+m[1-9])\b/i.test(gpuName);
  if (isDedicated) {
    return { tier: 'high', gpuName };
  }

  const isIntegrated =
    lower.includes('intel') ||
    lower.includes('uhd') ||
    lower.includes('iris') ||
    lower.includes('hd graphics') ||
    lower.includes('vega') ||
    lower.includes('radeon(tm) graphics') ||
    lower.includes('amd radeon graphics') ||
    lower.includes('adreno') ||
    lower.includes('mali');

  if (isIntegrated || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 6)) {
    return { tier: 'balanced', gpuName };
  }

  return { tier: 'balanced', gpuName };
}

/**
 * Adaptive frame-time governor with hysteresis:
 * Automatically steps down quality if sustained FPS drops below 27 FPS on an integrated GPU,
 * and allows manual overrides (`high` / `balanced` / `lite`) from the HUD.
 */
export class PerformanceGovernor {
  public readonly gpuName: string;
  private currentTier: QualityTier;
  private autoMode = true;
  private emaFrameMs = 16.6;
  private lowFpsSeconds = 0;
  private highFpsSeconds = 0;
  // Wait until after the opening sakura reveal finishes (~8s) before any auto step-down so the intro never shifts mid-reveal
  private warmupSeconds = 8.5;

  private readonly onChange: (profile: QualityProfile, reason: string) => void;

  constructor(
    renderer: THREE.WebGLRenderer,
    onChange: (profile: QualityProfile, reason: string) => void
  ) {
    const detected = detectInitialQualityTier(renderer);
    this.gpuName = detected.gpuName;
    this.currentTier = detected.tier;
    this.onChange = onChange;
  }

  public get profile(): QualityProfile {
    return QUALITY_PROFILES[this.currentTier];
  }

  public get tier(): QualityTier {
    return this.currentTier;
  }

  public get isAuto(): boolean {
    return this.autoMode;
  }

  public get fps(): number {
    return Math.round(1000 / Math.max(this.emaFrameMs, 4));
  }

  public setManualTier(tier: QualityTier): void {
    this.autoMode = false;
    this.applyTier(tier, 'manual');
  }

  public cycleTier(): QualityProfile {
    const order: QualityTier[] = ['high', 'balanced', 'lite'];
    const next = order[(order.indexOf(this.currentTier) + 1) % order.length];
    this.setManualTier(next);
    return this.profile;
  }

  private applyTier(tier: QualityTier, reason: string): void {
    if (tier === this.currentTier) return;
    this.currentTier = tier;
    this.lowFpsSeconds = 0;
    this.highFpsSeconds = 0;
    this.onChange(QUALITY_PROFILES[tier], reason);
  }

  public tick(dt: number): void {
    if (dt <= 0 || dt > 0.25) return;
    const ms = dt * 1000;
    this.emaFrameMs = this.emaFrameMs * 0.92 + ms * 0.08;

    if (!this.autoMode) return;
    if (this.warmupSeconds > 0) {
      this.warmupSeconds -= dt;
      return;
    }

    // Step down if sustained FPS < 27 FPS (~37ms/frame) for 2.2 seconds
    if (this.emaFrameMs > 37.0) {
      this.lowFpsSeconds += dt;
      this.highFpsSeconds = 0;
      if (this.lowFpsSeconds > 2.2) {
        if (this.currentTier === 'high') {
          this.applyTier('balanced', 'auto-governor');
        } else if (this.currentTier === 'balanced') {
          this.applyTier('lite', 'auto-governor');
        }
      }
    } else if (this.emaFrameMs < 19.0) {
      // Gently allow stepping back up from lite -> balanced if machine runs > 52 FPS comfortably for 8s
      this.lowFpsSeconds = Math.max(0, this.lowFpsSeconds - dt * 2);
      if (this.currentTier === 'lite') {
        this.highFpsSeconds += dt;
        if (this.highFpsSeconds > 8.0) {
          this.applyTier('balanced', 'auto-recover');
        }
      }
    } else {
      this.lowFpsSeconds = Math.max(0, this.lowFpsSeconds - dt);
      this.highFpsSeconds = 0;
    }
  }
}
