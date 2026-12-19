# إعادة بناء التطبيق من غير مساعدة

الريبو ده فيه كل حاجة: الموقع (ستاتيك) + سيرفر الـAPI + الأيقونات + الـAPK.

## 1) الموقع (Static Site على Render)
- نوع الخدمة: Static Site، نفس الريبو، branch main.
- Build Command: فاضي.
- Publish Directory: `.`
- مفيش أي متغيرات بيئة مطلوبة للموقع نفسه.

## 2) سيرفر الـAPI (Web Service على Render)
- نوع الخدمة: Web Service، نفس الريبو، branch main، Runtime: Node.
- Build Command: `npm install --omit=dev`
- Start Command: `node server.js`
- الخطة: Free.
- متغيرات البيئة المطلوبة:
  - `GEMINI_API_KEY` — مفتاح Gemini (في الـvault باسم "Gemini API key - أدوات الذكاء (adawat-ai-app)").
  - `HF_TOKEN` — توكن Hugging Face (في الـvault باسم "Hugging Face access token - أدوات الذكاء").
  - `GEMINI_MODEL` (اختياري) — الافتراضي `gemini-3.5-flash-lite`.
  - `HF_SPACE` (اختياري) — الافتراضي `upsampler-wan-2-2-14b-text-to-video`.
  - `RL_PER_MIN` / `RL_PER_HOUR` / `RL_GLOBAL_DAY` (اختياري) — حدود الاستخدام.

## 3) ملفات مهمة
- `server.js` + `package.json` — سيرفر الـAPI (محادثة/ترجمة/تلخيص/كود/صور/فيديو/فيديو طويل).
- `index.html`, `app.js`, `ai.js`, `styles.css`, `tools.json`, `manifest.json`, `sw.js`, `icon-*.png` — الموقع.
- `adawat-ai-v1.apk` — نسخة الـAPK المنشورة (نفس اللي على الموقع).
- `README.md` — شرح التعديل والإضافة.

## 4) الـAPK
- Keystore: `adawat-release.jks` (نسخة في Google Drive: مجلد «نسخ احتياطية - تطبيقات»)، وكلمة سرّه في الـvault.
- الحزمة: `com.ibrahim.adawat`، والـAPK بيحمّل `https://adawat-ai.onrender.com`.
- لو غيّرت الدومين، لازم تبني APK جديد (versionCode أعلى) وتوقّعه بنفس الـkeystore.

## 5) نسخ احتياطية
- Google Drive → «نسخ احتياطية - تطبيقات»: الـkeystore + أرشيف المصدر + git bundle بالتاريخ الكامل.
