# Handoff: 2026-11-04, admin choice of named-area display

Branch: `codex/named-area-display`, from `main` at `01bcafc`. Author/agent: Codex.

## Changes

- `apps/web/src/admin/NamedAreasPage.tsx`: adds a display selector to each area's style
  editor. "Name only" clears fill and outline and shows the name. "Boundary and name"
  enables a solid outline when needed, uses a 15% fill when none exists, and shows the name.
  Existing colour, width and visible outline settings are retained. Existing nonmatching
  styles are displayed as "Custom style" without changing them on load.
- Arabic and English labels are in the existing locale files. The selector uses the existing
  disabled fieldset, draft, version checks and save path. Both maps already consume this
  style; no API, permissions or database changes were needed.
- The chosen area's editing highlight still shows its edge in the editor. Going back to the
  list shows the saved name-only appearance without that highlight.

## Verification

- `pnpm typecheck`: pass.
- `pnpm test`: 382 tests pass (ui 4, shared 62, portal 49, api 117, web 150).
  The first attempt lacked public data in the sparse checkout; restored it before rerunning.
- `pnpm build`: pass, with the existing bundle-size warnings. The first attempt collided with
  the development tile unpacker; the serial retry passed after unpacking finished.
- `pnpm run test:handoff`, `pnpm run format:handoff`: pass before the documentation update;
  formatting is checked again for the completed handoff.
- Local in-app Chromium at port 5183, sample mode: drew a disposable test polygon, selected
  and saved both modes, reloaded and reopened it, and verified the name-only view without an
  editing selection. Verified Arabic and English labels. At 390 x 844 the selector operates,
  the form fits the viewport, and document width equals scroll width. Browser console had
  no captured warnings or errors during the final check.
- Not run: full E2E, live API/database persistence, public-map browser verification with this
  saved area, or Safari/real iPhone. The existing public renderer was inspected and already
  uses the saved fill, outline and label fields.

## Risks and next steps

- No new security or data risks identified. No migration, live SQL, paid services, push or
  deployment performed. The existing public API cache may delay visible updates by five minutes.
- Owner authorization is required before pushing or deploying. After deployment, verify a real
  area's saved choice on the signed-in client map and on a real iPhone.
