# Handoff — أطلس دمشق (damascus-gis)

> Archived standalone snapshot from `a78b50a`. Read the current platform handoff
> at `../../HANDOFF.md` and instructions at `../../AGENTS.md`. The following
> describes the earlier standalone branch; it is historical context.

> Current handoff: 2026-10-18. Read `AGENTS.md` before making changes.
> Latest push record: [Correct destination to existing GIS repository](docs/handoffs/2026-10-18-02-existing-gis-repository.md).
> Repository: https://github.com/obadasha22/GIS (private).
> Branch: `feat/damascus-platform`. No deployment configured or authorized.

## Current delivery and push policy

- The standalone prototype is pushed to `feat/damascus-platform` in the existing GIS repository.
- `GIS/main` is a separate, newer pnpm monorepo with authentication and its own
  `AGENTS.md` and `docs/PROJECT_BRIEF.md`. Its history and files are preserved.
  This prototype branch has independent history: do not replace or blindly merge
  it over main. Continue platform development from main and selectively port only
  the pieces permitted by its project brief.
- The earlier `damascus-gis` repository was the wrong destination. It remains as
  an untouched backup; `origin` now targets GIS and `prototype-backup` targets `damascus-gis`.
- Every future push needs a NEW record in `docs/handoffs/` and an updated link here,
  both in the final commit. Previous records are immutable.
- `npm ci` installs `.githooks/pre-push`; existing installations can run
  `node scripts/install-hooks.mjs`. GitHub CI runs the same handoff check plus
  application tests, hook tests, build and formatting.
- Hooks refuse missing handoffs, dirty working trees, branch deletion, history
  rewrites and main/master pushes. Never bypass them. CI reports violations after
  a push; GitHub server-side rejection is not configured.
- Current local verification and limitations are recorded in the latest linked record.
- The remaining Arabic notes describe application behavior and the previous
  session's browser verification; those historical checks were not repeated here.

## ما هو المشروع

نسخة أولى محلية بالكامل (بلا سيرفر، بلا خدمات مدفوعة) من مساحة عمل جغرافية لدمشق:
خريطة OpenStreetMap عبر OpenFreeMap + رسم وتعديل المناطق (مضلعات) والمواقع (نقاط)،
مع طبقات وتصنيفات وألوان وبحث عربي، وحفظ محلي في المتصفح (IndexedDB)، وتصدير/استيراد.

## ما أُنجز وتم التحقق منه في الجلسة السابقة (2026-10-17)

- `npm run build` ينجح، و`npm test` يمرّ بـ 9 اختبارات وحدة في model.test.ts.
- فحص يدوي كامل عبر المتصفح: رسم منطقة، إضافة نقطة، تعديل، حذف مع تراجع، بحث عربي،
  إخفاء/إظهار طبقات، تصدير نسخة احتياطية، إعادة استيرادها، عرض هاتف 390px بلا تمدد أفقي،
  وقفل النافذة الثانية للقراءة فقط (Web Locks).
- فحص الاعتماديات بلا ثغرات معروفة (بعد تحديث vitest).

## التقنيات

- React 19 + Vite 7 + TypeScript
- MapLibre GL JS 6.14 (العرض) + Terra Draw 1.37 (الرسم والتعديل)
- خريطة الأساس: OpenFreeMap، مع بديل OSM Raster عند فشل التحميل
- IndexedDB عبر مكتبة idb (قاعدة damascus-atlas، المفتاح main)
- @turf للتحقق الهندسي، خط Noto Sans Arabic، واجهة RTL

## التشغيل

1. شغّل `start-local.cmd` (يفحص node_modules ثم يشغّل `npm run dev`).
2. افتح `http://127.0.0.1:5173/`.

- الأوامر: `npm ci` ثم: `npm run dev` / `npm test` / `npm run build` / `npm run preview` / `npm run format:check`
- يتطلب Node.js 22.12 أو أحدث.

## الملفات الأساسية (src)

- model.ts — نموذج البيانات والتحقق والاستيراد/التصدير والبحث العربي
- storage.ts — حفظ/تحميل IndexedDB
- MapCanvas.tsx — تكامل MapLibre + Terra Draw
- App.tsx — الواجهة كاملة (طبقات، فورمات، استيراد/تصدير، Web Locks، حفظ تلقائي)
- styles.css — تنسيق RTL متجاوب
- model.test.ts — 9 اختبارات وحدة

## نقاط عالقة يجب الانتباه لها

1. git: راجع رابط سجل التسليم الجديد في أعلى الملف لحالة GitHub وقواعد الدفع.
2. بيانات اختبار: آخر لقطة من جلسة Codex تُظهر عنصرين تجريبيين («نقطة اختبار الهاتف»،
   «منطقة اختبار مؤقتة») محفوظين في تخزين المتصفح المستخدم للاختبار. إن ظهرا عندك،
   احذفهما من الواجهة (تحديد العنصر ← حذف العنصر المحدد).
3. نسخة احتياطية تجريبية في `C:\Users\LENOVO\Downloads\damascus-atlas-2026-10-17.json`
   (تحتوي عناصر الاختبار) — للمرجع فقط.
4. `.gitignore` يذكر مجلدات Playwright لكن الحزمة غير مثبتة — اختبارات E2E غير منفذة.
5. لا linter ولا LICENSE. أضيف GitHub CI لاختبارات التطبيق والتسليم والبناء والتنسيق.

## حدود النسخة الحالية (مقصودة)

- تراجع بخطوة واحدة وأثناء الجلسة فقط (لا تراجع بعد إعادة التحميل).
- الطبقات: إضافة/إظهار/إخفاء فقط (لا حذف/إعادة تسمية/تعديل لون).
- استيراد GeoJSON فقط: Point/Polygon بحلقة واحدة مغلقة WGS84 (لا فتحات، لا MultiPolygon، لا CRS آخر، لا CSV ولا خطوط).
- الحدود: ملف ≤ 5 م.ب، ≤ 2000 عنصر، ≤ 50 طبقة، ≤ 5000 رأس للمضلع الواحد.
- الخريطة تحتاج إنترنت، WebGL2 مطلوب، لا مزامنة/حسابات، ولا نشر بعد.

## الخطوات التالية المقترحة (بالترتيب)

1. اقرأ AGENTS.md وأحدث سجل تسليم قبل أي تعديل أو push.
2. تنظيف بيانات الاختبار من واجهة التطبيق.
3. اختياري: Playwright للاختبارات الشاملة + ESLint + LICENSE.
4. ميزات: تراجع متعدد الخطوات، إدارة طبقات كاملة، استيراد CSV.
5. لاحقاً (مرحلة منفصلة): قاعدة بيانات مشتركة PostgreSQL/PostGIS ثم PMTiles لدمشق.

## مرجع

- README.md في جذر المشروع يشرح البنية والحدود وطريقة التشغيل بالتفصيل.
