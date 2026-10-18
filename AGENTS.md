# تعليمات الوكلاء (AGENTS)

- المرجع الأساسي: `docs/PROJECT_BRIEF.md` — يُقرأ كاملاً قبل أي عمل، ولا تُعاد فتح قرارات فريق مثبّتة.
- لا خدمات مدفوعة ولا استضافة ذاتية. كل شيء على الطبقات المجانية: Cloudflare + Neon.
- الأوامر: `pnpm install` / `pnpm dev` / `pnpm test` / `pnpm typecheck` / `pnpm build`.
- E2E tests run with `pnpm e2e` (Playwright, from the repo root).
- كل خطوة = commit واضح. مسارات التوثيق نسبية دائماً (لا مسارات من أجهزة معيّنة).
- نصوص الواجهة من ملفات الترجمة فقط (ar/en)، لا نصوص ثابتة في الكود.
- عربي أولاً + RTL؛ الكود والتعليقات بالإنجليزية.

## Mandatory handoff for every AI push

- Read `HANDOFF.md` and its latest linked record before changing anything. Check
  the folder, branch, remote and status; preserve teammates' work.
- `pnpm install` installs `.githooks/pre-push`; with existing dependencies run
  `node scripts/install-hooks.mjs`. Never bypass or weaken the checks.
- Every push must end in a commit that updates `HANDOFF.md` and adds exactly one
  new `docs/handoffs/<unique-id>.md`, linked from that summary. Use
  `docs/HANDOFF_TEMPLATE.md`; describe changes, actual verification, risks and next
  steps. Earlier records are immutable. Documentation-only pushes also need one.
- Run `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm run test:handoff` and
  `pnpm run format:handoff`. For prototype changes, also run its npm tests/build/
  formatting. Report unavailable credentials, E2E and real-device checks honestly.
- Push only with the owner's authorization. Never push/merge main or master
  without an explicit yes in chat. A permitted main push needs a local
  `handoff.approvedMainCommit` matching the exact commit SHA; remove it immediately
  after the attempt. All handoff and ancestry checks still apply. CI checks
  main handoffs too. See `.githooks/README.md` for the approval mechanism.
- No deployment, live SQL, data deletion or paid credits without separate owner approval.
- `prototypes/damascus-gis` preserves the earlier standalone app for reference.
  Platform development stays in `apps/*` and `packages/*` under the project brief.
  Do not replace the platform's authentication, API or i18n with the prototype.
- Local hooks require installation per clone and can be bypassed; GitHub CI flags
  invalid pushes after receipt. No server-side rejection is configured.
