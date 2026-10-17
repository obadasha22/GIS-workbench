# منصة خرائط دمشق — Damascus Platform

منصة خرائط ويب خاصة بالجمعية السورية للذكاء الاصطناعي، لخريطة دمشق وريف دمشق.
المرجع الكامل للمتطلبات والقرارات: [`docs/PROJECT_BRIEF.md`](docs/PROJECT_BRIEF.md).

## الحالة

المرحلة 0 — التأسيس (قيد التنفيذ).

## المعمارية (مُدارة بالكامل، بلا استضافة ذاتية)

| الجزء | التقنية |
|---|---|
| الواجهة | React + TypeScript + Vite → Cloudflare Pages |
| الخادم | Hono → Cloudflare Workers |
| قاعدة البيانات | Neon Postgres + PostGIS |
| الملفات والخريطة | Cloudflare R2 |
| المصادقة | Better Auth (البيانات في Postgres الخاص بالمنصة) |
| النشر | GitHub Actions |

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
