# CLAUDE.md — شجرة العائلة

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

تطبيق شجرة عائلة **متعدد المستأجرين** موجَّه للعائلات العربية في المهجر. ويب + PWA
من مصدر واحد. الحالة الكاملة والقرارات في
[`docs/superpowers/specs/2026-09-10-family-tree-redesign-design.md`](docs/superpowers/specs/2026-09-10-family-tree-redesign-design.md).

## الثوابت — لا تُكسَر بلا نقاش صريح

هذه قرارات كلّفت جلسة تصميم كاملة، وكسرها بحسن نية يُبطلها. صُممت لتبقى صحيحة
عبر كل إعادة هيكلة:

1. **`personId` ثابت أبدي** — لا يُعاد توليده في أي استيراد أو ترحيل. الروابط بين
   الشجرات إشارات إلى معرّفات؛ تغييرها يكسرها بلا إصلاح.
2. **`name` دائماً `{ar, en}`** — لا نص مفرد أبداً. الأسماء الإنجليزية إلزامية
   (نقل حرفي مقترح قابل للتعديل).
3. **`t()` هو الطريق الوحيد لإخراج أي نص** — يستحيل نصٌّ غير مترجم بنيوياً.
4. **مصدر الصلاحية `trees/{treeId}/members/{uid}` فقط** — لا `users/{uid}` أبداً
   (قابل للكتابة من صاحبه). لا تُمنح `owner` عبر دعوة.
5. **`lang` تفضيل شخصي** في `users/{uid}` — لا يُكتب في مستند الشجرة المشترك.
6. **حذف الشجرة ممنوع على الخادم** (`allow delete: if false`).
7. **النسب والتقويم الهجري افتراضات** لا إعدادات — الجمهور عربي بالكامل.

## الشكل العام — توجيه دائم من المالك

المظهر **أولوية مستمرة**، لا لمسة أخيرة. التطبيق يجب أن يكون **جذاباً**، بـ**كروت
ملونة هادئة** على غرار التطبيقات الشقيقة في مجلد `GitHub/`. عند أي عمل على الواجهة:
استخدم مهارتَي `frontend-design` و `design`، واعتمد لوحة الألوان الترابية الحالية
(`--paper`, `--emerald`, `--gold`) أساساً. لا تصميم يبدو قالبياً افتراضياً.

## الأمن — قاعدة المؤسسة ٢

أي تغيير أمني (قواعد، مصادقة، صلاحيات، دعوات) يُراجَع بوكيل **مختلف** عن كاتبه
(`pr-review-toolkit:code-reviewer` + `pr-review-toolkit:silent-failure-hunter`) قبل
إعلان الانتهاء. النتائج ≥85% ثقة تُصلَح الآن.

## النشر و CI

- **GitHub Pages عبر workflow** (`.github/workflows/pages.yml`، `build_type: workflow`) — أي `git push`
  إلى `main` يُنشَر. الـ workflow يحقن `apiKey` من سر المستودع `FIREBASE_API_KEY` مكان
  `__FIREBASE_API_KEY__` في `cloud.js` ويرفع نسخة `_site` فقط. المستودع عام وrunner لينكس = لا تكلفة.
  **التشغيل المحلي** يتطلب استبدال العنصر النائب بالمفتاح في نسخة مؤقتة (لا تلتزم به أبداً)؛ أي ملف جديد
  يجب نسخه ضمن خطوة `cp` في الـ workflow وإلا لن يُنشَر.
- **القواعد:** `firebase deploy --only firestore:rules --project family-tree-app-d9238`.
  تُختبر أولاً بـ `npm run test:rules` (محاكي Firestore).
- المستودع **عام** — دقّق قبل رفع أي شيء.

## Firebase

مشروع `family-tree-app-d9238`. مفتاح Web (`apiKey`) لم يعد في المستودع — يُحقن من سر GitHub عند النشر،
لكنه يصل لكل متصفح بطبيعته، فالحماية الحقيقية في `firestore.rules` وتقييد المفتاح بالـ referrer في GCP.

## أوامر

- اختبار القواعد: `npm run test:rules`
- اختبار وحدة منطقية واحدة (لا يوجد سكربت npm لها): `node scripts/kinship.test.cjs` — كل `scripts/*.test.cjs` ملف مستقل يُشغَّل بـ node مباشرة؛ الكل: `for f in scripts/*.test.cjs; do node "$f" || break; done`
- معاينة محلية: `python -m http.server 5599` (أو إعداد `.claude/launch.json`)
- لا بناء ولا lint ولا bundler: ملفات JS تُخدَم كما هي.

## البنية المعمارية

**لا أدوات بناء — سكربتات عادية تُحمَّل من `index.html`** (مع `?t=Date.now()` لكسر كاش GitHub Pages)
بهذا الترتيب: محرّكات نقية بالتوازي → `app.js` → `cloud.js` (ES module). أي ملف محرّك جديد
يجب إضافته إلى مصفوفة `engines` في `index.html`.

- **المحرّكات النقية** (`kinship`, `stats`, `occasions`, `duplicates`, `completeness`, `timeline`,
  `translit`, `places`, `links`, `membership`, `fan`, `photo-paths`): بلا DOM ولا Firebase، تتصدّر
  بنمط `module.exports` + `global.ftXxx` معاً، ولكلٍّ اختبار node في `scripts/`. ضع المنطق هنا لا في
  `app.js` كي يبقى قابلاً للاختبار. (`app.js` نفسه يكشف بعض الدوال النقية لـ node عبر فرع
  `typeof document === 'undefined'` في أوله.)
- **`app.js`** (~3400 سطر، IIFE واحد): الواجهة والحالة (`state`) و`t()` وكل الرسم. لا يتصل بـ Firebase.
- **`cloud.js`** (ES module، Firebase v10 من CDN): المصادقة والمزامنة والدعوات والروابط بين الشجرات
  والصور (Storage عبر `photos.js`). **الجسر بين الاثنين نوافذ عامة `window.__ft*`**: `app.js` يكشف
  (`__ftT`, `__ftGetState`, `__ftApplyRemote`, `__ftSetActiveTree`…) و`cloud.js` يكشف `__ftCloud` — لأن
  الـ module لا يرى نطاق الـ IIFE. أي تواصل جديد بينهما يمرّ من هنا.
- **`sw.js`**: network-first عمداً (كاش احتياطي للأوفلاين فقط)؛ لا تجعله cache-first وإلا عاد الكود
  القديم. ارفع `CACHE` (`family-tree-vNN`) عند تغيير قائمة `SHELL`.
- **`firestore.rules`** + `scripts/verify-rules.mjs` (محاكي Firestore): الحماية الفعلية. الشجرة تحت
  `trees/{treeId}` وأعضاؤها تحت `members/{uid}`.
- **الوثائق:** كل ميزة كبيرة لها `specs/…-design.md` و`plans/…md` في `docs/superpowers/` — اقرأ
  المواصفة قبل تعديل ميزة متعددة الشجرات أو الروابط أو الصور.

<!-- BEGIN firebase-access pointer -->

## Firebase access

Before asking which Firebase project this is, where its credentials are, or what
its environment variables are called, run:

```bash
node ~/.claude/skills/firebase-access/scripts/fbctl.mjs resolve
```

It answers from a machine-local registry — project id, platform, env var naming,
and whether credentials are stored — so none of that needs asking again. Use
`fbctl env <alias> --platform=<p>` for a filled `.env`, and `fbctl scaffold` for
the house client file.

Three rules that matter wherever Firebase is touched:

- **Never put a credential on a command line.** Use `fbctl exec <alias> -- <cmd>`,
  which injects it into the child's environment. Agent harnesses record an
  approved command verbatim, so a key inside one becomes permanent plaintext.
- **A web `apiKey` is public by design** — it ships in every client bundle.
  `firestore.rules` is the real access control, so fix rules, not keys.
- **If `resolve` refuses** because evidence "could not be read", fix the file it
  names rather than working around it. It means this folder's Firebase identity
  is unreadable, and guessing past it can point the session at another project.

Full rules live in the org's internal standards repo, installed locally at
`~/.claude/skills/firebase-access/` — `SKILL.md` for Claude Code, `AGENTS.md`
for any other assistant.

<!-- END firebase-access pointer -->
