# Handoff: 2026-11-05, photos that work, and a simpler back office

Branch: `obada/admin-simple`, from `main` at `56802a5`. Author/agent: Claude Code
(Claude Opus 5.5). The owner asked to simplify the back office, make it customizable and add
photos, and answered "Yes, start" to the plan.

## Changes

- **Photos were broken against the API.** The back office showed photos from
  `/api/v1/media/:id` and reordered them with `PUT /manage/media/:id`; neither route existed,
  so on the live preview uploaded photos would not show and could not be reordered.
  - The admin now reads public photos from the public bucket (`VITE_MEDIA_BASE_URL` + key, as
    the portal does) in `apps/web/src/admin/data/api.ts`. Staff-only files point at the
    contract's `GET /manage/media/:id/file`, which is still not built (see risks).
  - `PUT /manage/media/:id` is built as the contract describes (`apps/api/src/v1/media.ts`):
    caption and position only, the version read, history, a closed listing refused, and an
    agent's live listing sent back to review for a public item, as an upload does.
- **Photo gallery** (`apps/web/src/admin/PhotoGallery.tsx`, replacing `ListingPhotos.tsx`):
  - a drop zone that is also the picker (several files, the camera on phones);
  - "uploading 2 of 5" while it works;
  - drag to reorder on a computer, arrows that follow the reading direction, and a star to
    make a photo the cover.
  - **A new listing takes photos before its first save.** They wait in the page
    (`PhotoQueue`) and upload right after the save.
  - The upload loop moved to `uploadPhotos` in `photos.ts`.
- **Parcel photos:**
  - new `GET /manage/parcels/:id/media` (staff_read);
  - the gallery under a saved parcel at `/admin/parcels`, editable from data entry up and
    read-only for observers.
  - The API already accepted parcel uploads. The sample store now checks the same roles.
- **Listings list** (`ListingsPage.tsx`):
  - a cover thumbnail on each row;
  - search over title and description (folded Arabic, so المزه finds المزة);
  - a category filter, with a "no match" message and an error message.
  - API: `GET /manage/listings` takes `q` and `category` and returns each item with `cover`.
  - The shared contract gains `listingRowSchema` (`packages/shared/src/realestate/listing.ts`).
- **Grouped menu** (`AdminLayout.tsx`, `pages.ts`): four groups, each shown only when the role
  opens something in it.
  - Listings: listings, review, interested.
  - Map and land: map, parcels, areas.
  - Clients and team: requests, invitations, access, users.
  - Setup: categories, settings.
- **Home as a work page** (`Dashboard.tsx`):
  - shortcuts by role: new listing, draw on the map, new parcel, invite, client access;
  - "waiting for you", the old counters;
  - the five latest listings with covers.
- **Customizable per person:**
  - "Customize your back office" on home pins pages to a "Pinned" group, hides pages, and
    turns home sections on or off, with a reset.
  - It is saved in the browser per user (`prefs.ts`), so it needs no migration.
  - A hidden page still shows while it is open, and home lists every page.
- UI text in `ar.json` / `en.json` only; the unused `admin.photos.afterSave` is removed.
- `docs/api/realestate.md` lists the new route and the list parameters.

## Verification

- `pnpm test`: all pass. Web 162, +5 new:
  - menu and prefs;
  - list filters and cover;
  - parcel photo roles;
  - media URLs;
  - list query.
- `pnpm typecheck` and `pnpm build`: pass.
- DB tests on PGlite + PostGIS, migrations 001–011: 205 pass. Four of them are new:
  - `PUT /manage/media/:id`: history, version conflict, review, closed listing, bad input;
  - parcel reorder and `GET /manage/parcels/:id/media`;
  - listing search, category and cover.

  The 8 failures are the known `catalog.db.test.ts`, which needs concurrent connections.

- Browser, sample mode, dev server:
  - **Arabic, 375 px:**
    - home with shortcuts, waiting and latest;
    - pinned "named areas" and hid "users", and the menu changed at once;
    - searched المزه and got the two المزة listings;
    - uploaded three photos to a listing and starred the third, which became the cover with
      the arrows mirrored;
    - the list showed the cover thumbnail.
  - **English, 375 px:** home and the listings list.
  - **New listing:** chose two photos before saving, saved, and both were uploaded with the
    first as cover.
  - **Data editor:** added a photo to a parcel.
  - **Desktop:** the grouped menu for the data editor.
- Console: no new errors. The only entries came from hot reloads during the work, plus a
  "setState in render" warning from `OfferFields.tsx`, which this change does not touch.
- Not run:
  - the live preview, signed in, and a real upload to Neon storage through the Worker;
  - `pnpm e2e`;
  - a real iPhone.
- Sample mode keeps photos as in-memory blob links, so they vanish after a full reload. This
  is a sample limitation and not a bug in API mode.

## Risks and next steps

- Not deployed and not in `main`. It needs no migration. A preview deploy needs the owner's
  yes. Then sign in and upload a real photo, reorder it, and check the list thumbnail and the
  client map's photo.
- An agent who reorders photos of a live listing sends it back to review, as the contract
  says for any public media change. If that is too strict for reordering, decide before
  agents use it.
- `GET /manage/media/:id/file` (staff-only files such as the agent's authority document on
  the review page) is still missing on the API. That link 404s until it is built.
- Menu and home choices live in one browser. A team-wide default set by the admin would need
  a setting.
- Named-area (development) photos need a migration (`media.owner_type`), not done.
- Earlier risks stand: browser cache of member answers (up to 5 minutes), and public photo
  links for hidden listings.
