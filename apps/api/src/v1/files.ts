import { MEDIA_TYPES, type Media } from "@damascus/shared";

// Uploaded files are known by their first bytes, never by the type the browser declares.

export type MediaType = (typeof MEDIA_TYPES)[number];
const IMAGES: MediaType[] = ["image/webp", "image/jpeg", "image/png"];

/** The types each media kind accepts. */
export const KIND_TYPES: Record<Media["kind"], MediaType[]> = {
  photo: IMAGES,
  drone: IMAGES,
  floor_plan: [...IMAGES, "application/pdf"],
  document: [...IMAGES, "application/pdf"],
  video: ["video/mp4"],
};
export const ID_IMAGE_TYPES = IMAGES;

export const EXTENSIONS: Record<MediaType, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/pdf": "pdf",
  "video/mp4": "mp4",
};

const ascii = (bytes: Uint8Array, from: number, length: number) =>
  String.fromCharCode(...bytes.subarray(from, from + length));

/** The file's type from its signature, or null when it is none of `MEDIA_TYPES`. */
export function sniff(bytes: Uint8Array): MediaType | null {
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP")
    return "image/webp";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  if (bytes.length >= 8 && ascii(bytes, 0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (bytes.length >= 5 && ascii(bytes, 0, 5) === "%PDF-") return "application/pdf";
  if (bytes.length >= 8 && ascii(bytes, 4, 4) === "ftyp") return "video/mp4";
  return null;
}

type Size = { width: number; height: number };
const MAX_SIDE = 20_000;

/** Width and height read from an image header; null for other types or a header it cannot read. */
export function imageSize(bytes: Uint8Array, type: MediaType): Size | null {
  const size =
    type === "image/png"
      ? pngSize(bytes)
      : type === "image/webp"
        ? webpSize(bytes)
        : type === "image/jpeg"
          ? jpegSize(bytes)
          : null;
  if (!size) return null;
  const fits = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_SIDE;
  return fits(size.width) && fits(size.height) ? size : null;
}

const u16be = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const u24le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);

function pngSize(b: Uint8Array): Size | null {
  if (b.length < 24 || ascii(b, 12, 4) !== "IHDR") return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function webpSize(b: Uint8Array): Size | null {
  if (b.length < 30) return null;
  switch (ascii(b, 12, 4)) {
    case "VP8 ": // lossy: 14-bit sizes after the frame tag and start code
      return {
        width: (b[26]! | (b[27]! << 8)) & 0x3fff,
        height: (b[28]! | (b[29]! << 8)) & 0x3fff,
      };
    case "VP8L": // lossless: two 14-bit sizes minus one, packed after the signature byte
      return {
        width: 1 + (((b[22]! & 0x3f) << 8) | b[21]!),
        height: 1 + (((b[24]! & 0x0f) << 10) | (b[23]! << 2) | ((b[22]! & 0xc0) >> 6)),
      };
    case "VP8X": // extended: 24-bit canvas sizes minus one
      return { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
    default:
      return null;
  }
}

function jpegSize(b: Uint8Array): Size | null {
  let i = 2;
  while (i + 9 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2;
      continue;
    }
    // Start of frame: every SOFn except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { height: u16be(b, i + 5), width: u16be(b, i + 7) };
    i += 2 + u16be(b, i + 2);
  }
  return null;
}
