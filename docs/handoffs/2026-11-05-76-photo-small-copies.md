# Handoff: 2026-11-05, small photo copies and a year-long cache

Branch: `obada/admin-simple`, on record 75 (`0b4fd18`). Author/agent: Claude Code (Claude Opus
5.5). The owner asked how photos should be stored for the best performance and said "go on" to
the proposal: a small copy, a cache header, no paid service and no migration.

## Changes

- **A small copy of every photo.**
  - At upload the browser makes, from the same image, the photo (at most 1600 px, about 200 KB
    WebP) and a small copy (at most 480 px, about 25 KB, same type).
  - `apps/web/src/admin/photos.ts` (`shrinkPhoto`, `encodeWithin`).
  - The back office sends it as a `thumb` part of `POST /manage/media`.
- **API** (`apps/api/src/v1/media.ts`):
  - The small copy is accepted only for a public photo. It must have the photo's type, be at
    most 480 px and at most `THUMB_MAX_BYTES`.
  - It is stored beside the photo at `thumbKey(key)` (`…/id-480.webp`).
  - A refused row removes both files, and `DELETE /manage/media/:id` deletes both.
  - The upload body limit grows by the small copy's limit.
- **Year-long cache.** Public files are stored with
  `Cache-Control: public, max-age=31536000, immutable`. Keys are unique and never overwritten.
  - The S3 client (`s3-bucket.ts`) sends the header on PUT, so the storage returns it on
    every read.
  - R2 takes it as `httpMetadata.cacheControl`.
  - Staff files stay without it.
- **Shared contract** (`packages/shared/src/realestate/listing.ts`): `THUMB_LONGEST_SIDE`,
  `THUMB_MAX_BYTES`, `MEDIA_CACHE_CONTROL`, `thumbKey`.
- **Viewers use the small copy:**
  - Back office: `MediaImage` in `PhotoGallery.tsx`, used by the gallery tiles, the listings
    list and the home page's latest listings.
  - Clients' map: `Photo.tsx` for result cards, the map hover card and the mini card.
  - Each tries the small copy first, then the photo itself (photos uploaded before this have no
    small copy), then the stand-in.
  - The listing page's large gallery keeps the full photo.
- `docs/api/realestate.md` describes the `thumb` part and the cache header.

## Verification

- `pnpm test`: all pass.
  - Shared: 72, one new (`thumbKey`).
  - Web: 163, one new (thumb part); one test extended (small URL).
  - API: 111, the S3 client test now checks `Cache-Control`.
- `pnpm typecheck` and `pnpm build`: pass.
- DB tests on PGlite + PostGIS, migrations 001–011: 207 pass. Two of them are new: both files
  stored with the cache header and deleted together, and a refused small copy (too large,
  another type, a staff file) leaves no files.

  The 8 failures are the known `catalog.db.test.ts`.

- Browser, back office in sample mode:
  - a 4000×3000 JPEG of 755 KB became a 1600×1200 WebP photo and a WebP small copy (17 KB
    and 4 KB for that flat test image; real photos come out near 200 KB and 25 KB);
  - the gallery tile loaded the 480×360 copy.
- Not run:
  - the clients' map cards in a browser (sample mode has no media address, so cards show
    stand-ins);
  - whether Neon Object Storage returns the stored `Cache-Control` (check on the preview with
    a real upload);
  - the live preview, `pnpm e2e` and a real iPhone.

## Risks and next steps

- Not pushed, not deployed, no migration. Deploying the preview needs the owner's yes. Then:
  - sign in and upload a real photo;
  - in the network panel, check that the list loads `-480` files and that both files answer
    with `Cache-Control: public, max-age=31536000, immutable`.
- If Neon storage ignores the stored header, browsers fall back to their own caching. The
  copies still cut the bytes, and moving to R2 later would also bring the edge cache.
- The pilot has no listings yet, so no photo lacks a small copy. Any that does falls back to
  the full photo.
- Record 75's risks still stand.
