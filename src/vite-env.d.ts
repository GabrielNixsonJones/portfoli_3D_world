/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEFAULT_TIME_OF_DAY?: string;
  readonly VITE_HERO_INTRO_LIFT_MS?: string;
  readonly VITE_SAKURA_REVEAL_DELAY_MS?: string;
  readonly VITE_SAKURA_REVEAL_DURATION_MS?: string;
  readonly VITE_SAKURA_REPLAY_DELAY_MS?: string;
  readonly VITE_SAKURA_TYPOGRAPHY_MORPH_MS?: string;
  readonly VITE_WORLD_ENTRY_SWOOP_MS?: string;
  readonly VITE_THEME_TRANSITION_MS?: string;
  readonly VITE_SAMURAI_EYE_COLOR?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
