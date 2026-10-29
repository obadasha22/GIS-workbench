// The smallest file headers the upload checks read, for the tests. Never used by the Worker.

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === "string" ? [...part].map((ch) => ch.charCodeAt(0)) : part,
    ),
  );
const u32be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16be = (n: number) => [(n >> 8) & 255, n & 255];
const u24le = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];

export const png = (width: number, height: number) =>
  bytes("\x89PNG\r\n\x1a\n", u32be(13), "IHDR", u32be(width), u32be(height), [8, 6, 0, 0, 0]);

export const jpeg = (width: number, height: number) =>
  bytes(
    [0xff, 0xd8],
    [0xff, 0xe0, 0, 16],
    "JFIF\0",
    [1, 1, 0, 0, 1, 0, 1, 0, 0],
    [0xff, 0xc0, 0, 17, 8],
    u16be(height),
    u16be(width),
    [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1],
  );

/** Extended WebP (VP8X) with a canvas size. */
export const webp = (width: number, height: number) =>
  bytes(
    "RIFF",
    [30, 0, 0, 0],
    "WEBPVP8X",
    [10, 0, 0, 0],
    [0, 0, 0, 0],
    u24le(width - 1),
    u24le(height - 1),
  );

/** Lossy WebP (VP8). */
export const webpLossy = (width: number, height: number) =>
  bytes(
    "RIFF",
    [30, 0, 0, 0],
    "WEBPVP8 ",
    [10, 0, 0, 0],
    [0, 0, 0, 0x9d, 0x01, 0x2a],
    [width & 255, width >> 8, height & 255, height >> 8],
  );

/** Lossless WebP (VP8L). */
export const webpLossless = (width: number, height: number) => {
  const bits = (width - 1) | ((height - 1) << 14);
  return bytes(
    "RIFF",
    [30, 0, 0, 0],
    "WEBPVP8L",
    [10, 0, 0, 0],
    [0x2f],
    [bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255],
    [0, 0, 0, 0, 0],
  );
};

export const pdf = () => bytes("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n");
export const mp4 = () => bytes([0, 0, 0, 24], "ftypisom", [0, 0, 2, 0], "isomiso2");
