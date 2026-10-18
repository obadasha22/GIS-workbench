# منصة خرائط دمشق — Damascus Platform

منصة خرائط ويب خاصة بالجمعية السورية للذكاء الاصطناعي، لخريطة دمشق وريف دمشق.
المرجع الكامل للمتطلبات والقرارات: [`docs/PROJECT_BRIEF.md`](docs/PROJECT_BRIEF.md).

## الحالة

معاينة مستضافة: https://damascus-gis-preview.double-h-design.workers.dev

خريطة الأساس متاحة مباشرة دون حساب، مع تسجيل دخول Neon ومحرّر أولي للأعضاء.
الحفظ المشترك لم يُفعّل بعد: ترحيل PostGIS وإعداد صلاحيات الفريق ينتظران موافقة المسؤول.
التفاصيل والحدود الحالية في [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

الاستضافة Cloudflare + Neon فقط؛ لا حاجة إلى Docker أو خادم محلي لزيارة المشروع.

## المعمارية (مُدارة بالكامل، بلا استضافة ذاتية)

| الجزء            | التقنية                                          |
| ---------------- | ------------------------------------------------ |
| الواجهة          | React + TypeScript + Vite → Cloudflare Pages     |
| الخادم           | Hono → Cloudflare Workers                        |
| قاعدة البيانات   | Neon Postgres + PostGIS                          |
| الملفات والخريطة | Cloudflare R2                                    |
| المصادقة         | Better Auth (البيانات في Postgres الخاص بالمنصة) |
| النشر            | GitHub Actions                                   |

## البنية

- `apps/web` — الواجهة (React/Vite)
- `apps/api` — الخادم (Hono على Workers)
- `packages/shared` — الأنواع ومخططات التحقق المشتركة
- `docs/` — التوثيق (الموجز، سجل القرارات)

## التطوير

```bash
pnpm install
pnpm dev       # الواجهة على http://127.0.0.1:5173
pnpm test      # اختبارات الوحدات
pnpm e2e       # اختبارات قبول شاملة (E2E) بـ Playwright
pnpm build     # بناء كل الحزم
```

- لا حزم مدفوعة ولا خدمات مدفوعة في هذا المشروع.

## AI handoffs and prototype reference

Read [`HANDOFF.md`](HANDOFF.md) and `AGENTS.md` before editing. Each push needs a
fresh record under `docs/handoffs/` and a summary update in its final commit.
`pnpm install` installs the push hook; GitHub CI checks handoffs and local tests.
See [hook instructions](.githooks/README.md) for scope and owner-approved main pushes.

The earlier standalone app is preserved under
[`prototypes/damascus-gis`](prototypes/damascus-gis/README.md). It is independent
of the production platform; follow `docs/PROJECT_BRIEF.md` for selective reuse.
The existing API, authentication, translation files and workspace remain in place.
