# تعليمات الوكلاء (AGENTS)

- المرجع الأساسي: `docs/PROJECT_BRIEF.md` — يُقرأ كاملاً قبل أي عمل، ولا تُعاد فتح قرارات فريق مثبّتة.
- لا خدمات مدفوعة ولا استضافة ذاتية. كل شيء على الطبقات المجانية: Cloudflare + Neon.
- الأوامر: `pnpm install` / `pnpm dev` / `pnpm test` / `pnpm typecheck` / `pnpm build`.
- E2E tests run with `pnpm e2e` (Playwright, from the repo root).
- كل خطوة = commit واضح. مسارات التوثيق نسبية دائماً (لا مسارات من أجهزة معيّنة).
- نصوص الواجهة من ملفات الترجمة فقط (ar/en)، لا نصوص ثابتة في الكود.
- عربي أولاً + RTL؛ الكود والتعليقات بالإنجليزية.
