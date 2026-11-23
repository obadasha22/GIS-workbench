# Handoff: 2026-11-23, Marota alignment deployed to the GIS preview

Branch: `obada/marota-reference-match`. Author: Codex.

## Changes

- On the owner's explicit approval, deployed `15ffcda` to `damascus-gis-preview` on the SAAE
  account. Cloudflare reported Worker version `8d68c1de-165e-44f4-a3d5-18f35194ac9f`, tag
  `git-15ffcda`. The prior active version was `b2394fe9-ed73-4e50-89ba-962ee9301e62`, tag
  `git-a782d17`, so the release adds only the Marota fix.
- Built with the existing public media URL and deployed with the `preview` environment and
  `--keep-vars`. The current Worker bindings and scheduled trigger were preserved.

## Verification

- `pnpm build:preview` and the Wrangler dry run passed. The served admin bundle matched the
  local build by SHA-256. `/healthz` returned healthy and unauthenticated zoning returned 403.
- In a signed-in Chrome tab on the deployed map, all 910 records and 15 layers loaded. With
  zoning enabled, SA183–SA186 and the H31 block drew a single set of existing plan outlines.
  With zoning disabled, the aligned CAD fallback was visible. Enabled zoning and left the
  checked view open. The console's only error came from a browser extension.

## Risks and next steps

- Plan 101 retains its draft status. The deployment did not write shared features, run SQL,
  or change GitHub branches. Hosted verification was in desktop Chrome.
