import { THUMB_LONGEST_SIDE } from "@damascus/shared";
import type { BackOffice } from "./data/store";

// Photos are shrunk in the browser before upload (plan: about 200 KB WebP each), so R2 and the
// portal never carry camera-sized files.

/** Longest side of an uploaded photo, in pixels. */
export const PHOTO_LONGEST_SIDE = 1600;
const TARGET_BYTES = 200_000;
const QUALITIES = [0.82, 0.72, 0.62, 0.5];

/** Size that fits within `longest` on both sides, keeping the aspect ratio; never enlarged. */
export function fitWithin(width: number, height: number, longest = PHOTO_LONGEST_SIDE) {
  const scale = Math.min(1, longest / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** The small copy lists, cards and the map show: about 25 KB. */
const THUMB_TARGET_BYTES = 30_000;

/**
 * The photo as WebP at most PHOTO_LONGEST_SIDE across, at the best quality near TARGET_BYTES,
 * and its small copy at most THUMB_LONGEST_SIDE across, of the same type. Browsers that cannot
 * write WebP (older Safari) get JPEG, which the contract also accepts.
 */
export async function shrinkPhoto(
  file: Blob,
): Promise<{ blob: Blob; width: number; height: number; thumb: Blob }> {
  const bitmap = await createImageBitmap(file);
  try {
    const full = await encodeWithin(bitmap, PHOTO_LONGEST_SIDE, TARGET_BYTES);
    const small = await encodeWithin(
      bitmap,
      THUMB_LONGEST_SIDE,
      THUMB_TARGET_BYTES,
      full.blob.type,
    );
    return { ...full, thumb: small.blob };
  } finally {
    bitmap.close();
  }
}

/** Draws `bitmap` within `longest` and encodes it at the best quality near `target` bytes. */
async function encodeWithin(
  bitmap: ImageBitmap,
  longest: number,
  target: number,
  type?: string,
): Promise<{ blob: Blob; width: number; height: number }> {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, longest);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  let blob: Blob | null = null;
  for (const quality of QUALITIES) {
    blob = await encode(canvas, type ?? "image/webp", quality);
    if (!type && blob.type !== "image/webp") blob = await encode(canvas, "image/jpeg", quality);
    if (blob.size <= target) break;
  }
  return { blob: blob!, width, height };
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("encode_failed"))),
      type,
      quality,
    ),
  );
}

/** Photos one listing or parcel can hold (the API's MEDIA_PER_OWNER). */
export const MEDIA_PER_GALLERY = 100;

/**
 * Shrinks and uploads `files` in order after the `start` photos already stored, reporting each
 * one done. Stops at MEDIA_PER_GALLERY; an unreadable file throws "encode_failed".
 */
export async function uploadPhotos(
  data: Pick<BackOffice, "uploadMedia">,
  owner: { type: "listing" | "parcel"; id: string },
  files: File[],
  start: number,
  progress?: (done: number) => void,
): Promise<void> {
  let position = start;
  for (const [done, file] of files.entries()) {
    if (position >= MEDIA_PER_GALLERY) break;
    const photo = await shrinkPhoto(file).catch(() => {
      throw new Error("encode_failed");
    });
    await data.uploadMedia(
      photo.blob,
      {
        ownerType: owner.type,
        ownerId: owner.id,
        kind: "photo",
        position: position++,
        visibility: "public",
      },
      { width: photo.width, height: photo.height },
      photo.thumb,
    );
    progress?.(done + 1);
  }
}
