# Demo data for the pilot

Sample listings, parcels, a project, users, requests, map areas, a team layer and an access
package, with photos of Damascus and Syria, so the platform can be shown and filmed with
something in it. Every row is demo data and comes out in one step.

- Ids start with `00000000-0000-4000-8000-`; users are `demo-*` with `@example.org` emails.
- Titles end in "(تجريبي)" / "(demo)"; photo captions say "صورة توضيحية (تجريبي)" and name the
  photographer and licence where the licence asks for it.
- No demo admin or supervisor: an extra active admin would change who approves admin invitations.

`docs/PILOT_DATA.md` keeps sample fixtures out of real data. Remove the demo before real listings
are entered.

## Photos

`photo-sources.json` lists each photo by theme (the listing subtype), with its source page,
licence and author. The files were taken from those pages (Wikimedia Commons and Flickr, CC0,
public domain, CC BY or CC BY-SA), resized to 1280 px and a 480 px copy. Photos with faces in
focus, religious sites and political imagery were left out.

## Build

```bash
node scripts/demo/build-demo-sql.mjs scripts/demo/photo-sources.json <out dir>
```

Writes `demo-seed.sql`, `demo-remove.sql` (each one transaction) and `demo-media.json` (the
storage keys).

## Load (owner approval needed)

1. Upload the photos: `node <repo>/scripts/demo/demo-photos.mjs upload <out>/demo-media.json
<repo>/apps/api`, run from the folder that holds the resized files (their names in
   `demo-media.json` resolve from there). The storage keys come from `apps/api/.dev.vars` and are
   never printed.
2. Run `demo-seed.sql` against the pilot database.

## Remove (owner approval needed)

1. Run `demo-remove.sql` against the pilot database. It lifts the append-only guards on the audit
   tables only inside its own transaction.
2. `node scripts/demo/demo-photos.mjs delete <out>/demo-media.json apps/api` deletes every photo
   and its small copy. Deletion needs only the keys, not the files.
