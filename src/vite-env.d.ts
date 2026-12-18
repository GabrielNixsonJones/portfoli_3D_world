/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEFAULT_TIME_OF_DAY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
