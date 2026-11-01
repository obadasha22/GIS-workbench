/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public media address (the R2 bucket's public URL); empty shows placeholders. */
  readonly VITE_MEDIA_BASE_URL?: string;
}
