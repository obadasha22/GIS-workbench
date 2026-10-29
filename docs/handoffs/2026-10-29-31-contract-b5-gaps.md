# Handoff: 2026-10-29 Contract change: uploads, media routes, Web Push deferred, interpreted filters

Branch: `contract/b5-gaps` (from `main` `a5e3825`). Author/agent: Claude Opus 5.5 (Claude
Code) for yousef sabbagh.

## Changes

Five contract commits, one per item, agreed by the owner in chat on 2026-10-29. They close the
gaps Track B listed in record 30 (`track/api`) while building R2 uploads, the daily job and
the smart search. Only `docs/api/realestate.md` and `packages/shared/src/realestate/` change;
no tables, migrations or app code.

- `259ea71`, uploads: a new "Uploads" section in the contract. `POST /uploads/id` takes one
  part, `file` (WebP, JPEG or PNG, at most `ID_IMAGE_MAX_BYTES` = 2 MB, at most
  `RATE_LIMITS.idUploads` = 10 a day); `POST /manage/media` takes `file` and `input` (JSON,
  `mediaInputSchema`). The server reads the type from the file's first bytes and makes the
  key. It also states the media reach rules the API already applies (author or creator, data
  entry and up; a public change on a live listing sends it back to review) and that
  `documents/:n` counts from 1. `ID_IMAGE_MAX_BYTES` and `RATE_LIMITS.idUploads` are new in
  `api.ts`, so the apps can check a file before sending it.
- `1daf97f`, `GET /manage/media/:id/file` (agent, same reach as the upload): streams a
  staff-only item from the private bucket with `private, no-store`. A public item answers 404
  there, since it is read from `MEDIA_BASE_URL` at no Worker cost.
- `ac1c968`, `PUT /manage/media/:id` with `mediaUpdateSchema` (`caption`, `position`,
  `version` ≥ 1; never creates). File, kind and visibility stay; a change to a public item
  follows the same rules as adding one. Before it, reordering a gallery meant deleting and
  uploading again.
- `c7cd7d6`, Web Push deferred: the scheduled job sends saved-search alerts to the in-app inbox
  only, `instant` alerts go out with the daily run, and push (subscription table,
  `PUT`/`DELETE /me/push-subscriptions`, VAPID settings) needs a later contract change.
- `5c6a2a2`, `interpreted` in `listingSearchResultSchema`: defined without `q`, `sort`,
  `page` and `pageSize` and with an optional `currency`, so parsing a result no longer adds the
  query defaults. It matches the API's `Interpreted` type.
- Tests in `packages/shared/src/realestate/realestate.test.ts` for `mediaUpdateSchema` and
  `interpreted`.

## Verification

Run on Windows on 2026-10-29 at `5c6a2a2`, in a separate worktree of the shallow clone
(dependencies installed with `pnpm install --offline`):

- `pnpm test`: shared 46 (two new), API 11, web 71 passed.
- `pnpm typecheck` (API and web, which import shared) and `pnpm build` passed.
- Prettier passes on `docs/api/realestate.md` and the changed shared files;
  `pnpm run test:handoff` and `pnpm run format:handoff` passed with this record.
- Not run: `track/api` against this contract (it does not merge here), Neon, E2E, any
  deployment.

## Risks and next steps

- After the merge into `main`, `track/api` merges `main` and: adds `PUT /manage/media/:id` and
  `GET /manage/media/:id/file`, uses `ID_IMAGE_MAX_BYTES` and `RATE_LIMITS.idUploads` from
  shared instead of its own constants in `src/v1/media.ts`. Its `Interpreted` type already
  fits the new `interpreted`.
- Pull request #8 (`contract/listing-shares`) also changes `HANDOFF.md`, the search rules in
  `docs/api/realestate.md`, `search.ts` and the shared tests: whichever merges second needs a
  small conflict fix, at least in `HANDOFF.md`.
- Two gallery items may share a position; the contract neither forbids it nor says how ties
  are ordered.
- Web Push stays open: `instant` alerts are daily until a contract change adds it.
- Merging the pull request into `main` needs the repository owner (عبادة) or an explicit
  approval in chat.
