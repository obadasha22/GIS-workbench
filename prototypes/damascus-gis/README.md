# أطلس دمشق

نسخة أولى محلية لمحرّر خرائط عربي. لا تحتاج مفتاح API أو حساباً مدفوعاً، ولم تُنشر على الإنترنت.

## التشغيل

افتح `start-local.cmd` من هذا المجلد، واترك نافذة الخادم مفتوحة. ثم افتح:

http://127.0.0.1:5173/

يتطلب Node.js 22.12 أو أحدث؛ جرى البناء باستخدام Node.js 24.15. إذا كان المجلد منقولاً دون `node_modules`، شغّل تثبيت الحزم أولاً. الأوامر التالية تعمل من أي مجلد على الجهاز الحالي، كل سطر لوحده:

```powershell
npm --prefix "C:\Users\LENOVO\Documents\Codex\2026-10-17\we-are-wo\outputs\damascus-gis" ci
npm --prefix "C:\Users\LENOVO\Documents\Codex\2026-10-17\we-are-wo\outputs\damascus-gis" run dev
npm --prefix "C:\Users\LENOVO\Documents\Codex\2026-10-17\we-are-wo\outputs\damascus-gis" test
npm --prefix "C:\Users\LENOVO\Documents\Codex\2026-10-17\we-are-wo\outputs\damascus-gis" run build
```

الخادم مربوط بـ127.0.0.1 فقط، ولا يعرض ملفاتك للشبكة المحلية. يستخدم منفذاً ثابتاً ويرفض اختيار منفذ بديل تلقائياً لأن التخزين مرتبط بعنوان الموقع.

## المتاح

- خريطة دمشق من OpenFreeMap وبيانات OSM، مع مصدر OSM بديل عند فشل التحميل.
- رسم نقاط ومضلعات بسيطة، وتحريكها وتعديل رؤوسها، ثم حفظ البيانات.
- طبقات بألوان وأنواع منفصلة، إظهار وإخفاء، تصنيفات وبحث عربي مبسط.
- مساحة مضلعات تقريبية، وإحداثيات للنقاط.
- IndexedDB للحفظ المحلي مع الإبلاغ عن فشله ومنع إغلاق الصفحة دون تنبيه عند وجود تعديل غير محفوظ.
- قفل Web Locks يسمح بنافذة تحرير واحدة؛ النوافذ الأخرى للقراءة وتحتاج إعادة تحميل لتحديث بياناتها.
- تصدير نسخة مشروع كاملة أو GeoJSON. استيراد مع معاينة وفحص وإضافة طبقات جديدة، دون استبدال البيانات الموجودة. تكرار الاستيراد ينشئ نسخاً مستقلة.
- تراجع عن آخر تغيير محفوظ أثناء الجلسة، بما فيه الحذف والاستيراد. لا توجد سلسلة تراجع متعددة الخطوات ولا تراجع بعد إعادة تحميل الصفحة.
- واجهة RTL متجاوبة، فورمات قابلة للوصول بالكيبورد، خطوط عربية محلية، واحترام تفضيل تقليل الحركة.

## حدود النسخة

- البيانات تخص نفس المتصفح والجهاز والعنوان. النسخة الاحتياطية الخارجية ضرورية. لا توجد حسابات أو مزامنة أو حماية بكلمة مرور.
- مصدر الخريطة يحتاج إنترنت ويتلقى طلبات البلاطات المطلوبة للعرض. بيانات الأشكال الخاصة لا تُرسل له. الملفات المستوردة تُقرأ في المتصفح فقط.
- التخزين المحلي لا يعني أن التطبيق والخريطة يعملان بالكامل دون إنترنت.
- الاستيراد يدعم `FeatureCollection` بإحداثيات WGS84: خط الطول أولاً ثم خط العرض. يدعم `Point` و`Polygon` بحلقة واحدة فقط. الملفات ذات الفتحات أو MultiPolygon أو خطوط أو CRS مخصص تُرفض برسالة واضحة.
- حدود حماية أولية: 5 MiB للملف، 2000 عنصر، 50 طبقة، 5000 رأس للمضلع، 100000 رأس للمشروع. هذه حدود قبول وليست ضمان أداء على كل جهاز. لم تُجرَ مقارنة أداء على الحد الأعلى.
- مناطق المشروع ليست حدوداً رسمية إلا إذا كان مصدرها يثبت ذلك. المصدر نص يدخله المستخدم، وليس تحققاً مستقلاً.
- الخريطة تعتمد على WebGL2. فشل المتصفح أو الاتصال يظهر رسالة وإعادة محاولة. لا يوجد محرك عرض بديل للأجهزة التي لا تدعم WebGL2.
- عدم توافر Web Locks يمنع التحرير لتجنب الكتابة المتعارضة. يلزم localhost أو HTTPS ومتصفح حديث.
- لا يوجد بحث عناوين خارجي، حساب مسارات، خطوط، CSV، أو وضع دون اتصال في هذه النسخة.

## البنية

- `src/App.tsx`: مساحة العمل والطبقات والفورمات والنسخ الاحتياطي.
- `src/MapCanvas.tsx`: MapLibre، Terra Draw وأدوات الخريطة.
- `src/model.ts`: البيانات، فحص الأشكال والاستيراد والتصدير.
- `src/storage.ts`: القراءة والكتابة الذرية للمشروع في IndexedDB.
- `src/model.test.ts`: اختبارات حدود الاستيراد وسلامة البيانات.
- `src/styles.css`: واجهة متجاوبة RTL.

## حقوق البيانات

إسناد OpenStreetMap وOpenMapTiles ظاهر داخل الخريطة. لا يوجد تنزيل مسبق أو كشط لبلاطات OSM.

- https://openfreemap.org/
- https://www.openstreetmap.org/copyright
- https://operations.osmfoundation.org/policies/tiles/

نشر التطبيق أو ربط قاعدة بيانات مشتركة خطوة منفصلة تحتاج اختيار الاستضافة وموافقة المستخدم قبل أي نشر أو تكلفة.

## AI handoffs and GitHub pushes

Repository: https://github.com/obadasha22/GIS. This feature branch preserves the
earlier standalone prototype. The newer platform lives on `main` as a separate
pnpm monorepo; its project brief controls future platform implementation. These
branches have independent histories. Do not overwrite the platform with this prototype.

Read `AGENTS.md` and `HANDOFF.md` before editing. Each push requires a fresh
`docs/handoffs/<unique-id>.md` plus an updated `HANDOFF.md` in the final commit.
`npm ci` installs the local hook automatically; run `node scripts/install-hooks.mjs`
if dependencies were already installed. Run `npm run test:handoff` to test the gate.
See `.githooks/README.md` for enforcement scope. GitHub CI checks handoffs, tests,
build and formatting; deployment is a separate owner-approved step.
