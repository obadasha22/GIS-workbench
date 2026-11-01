import type { MediaPublic } from "@damascus/shared";

/**
 * Where public media are served from (an R2 bucket's public address), set at build time by
 * `VITE_MEDIA_BASE_URL`. Empty means no photo can be shown: pages show a placeholder.
 */
export const MEDIA_BASE = String(import.meta.env.VITE_MEDIA_BASE_URL ?? "").replace(/\/+$/, "");

export function mediaUrl(key: string, base = MEDIA_BASE): string | null {
  return base ? `${base}/${key.split("/").map(encodeURIComponent).join("/")}` : null;
}

/** The listing's images in `position` order; none without a media address. */
export function galleryMedia(media: MediaPublic[], base = MEDIA_BASE): MediaPublic[] {
  if (!base) return [];
  return media
    .filter((item) => item.contentType.startsWith("image/"))
    .sort((a, b) => a.position - b.position);
}
