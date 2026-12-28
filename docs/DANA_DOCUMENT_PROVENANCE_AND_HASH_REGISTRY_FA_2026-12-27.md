# رجیستری Provenance، منابع بازیابی‌شده و هش SHA-256 اسناد/شواهد School

- **تاریخ ثبت:** 2026-12-27
- **هدف:** حفظ قابلیت ردیابی منابع Handoff، اسناد تاریخی، فایل‌های تحویل و شواهد اجرا بدون بازنویسی تاریخ یا ورود راز.
- **مبنا:** مخزن `/data/workspace/dana`، شاخهٔ `test/final-verification`، Commit پایه `89862229cc1ff5ff5426a23569fc049199e04e45`.
- **قاعده:** همهٔ گزارش‌های این مرحله با تاریخ 2026-12-27 و نام‌های جدید اضافه شدند؛ اسناد قبلی `docs/` (از جمله گزارش تاریخی `FINAL_VERIFICATION_REPORT_FA.md` متعلق به 2026-12-26 با ۲۵ مایگریشن/۴۵۲ تست API) **بازنویسی یا حذف نشدند**. هش این سند Provenance در خودش نمی‌آید (self-hash ممکن نیست)؛ بقیهٔ هش‌ها با `sha256sum` بعد از نهایی‌شدن محتوا محاسبه شده‌اند.

## ۱. منابع بازیابی‌شده از Handoff

مسیر مبنا: `/data/workspace/dana-handoff/dana-master-handoff/` (۲۳ فایل؛ `SHA256SUMS.txt` خودش هش `c7b737c4ba1a8d883fb8580ffd79762169884cdddbe2f7fad1480041ee9472fc` دارد).

| فایل / بسته | SHA-256 |
|---|---|
| `START_HERE_FA.md` | `fb4db6f6f2a0f9873502bae22e46934e4e9bea0127052c2f5bccc1aa80266238` |
| `MASTER_AGENT_INSTRUCTIONS_FA.md` | `1aa9dcb0a4dcdbcf078d4346d2b1694c6faee4afed33343865642e99ce54f715` |
| `MASTER_EXECUTION_PROGRAM_FA.md` | `cf0e06272e1ad3343f47b7aa046bea1019d9578f3bc7068d1ab032c5dc8eec03` |
| `DECISION_REGISTER_FA.md` | `2ca6c9af382e6639e37459d27eb95877235ff9cb79874b918b6125260185e1a2` |
| `PACKAGE_CONTENTS.md` | `c86f60fff2c86768c9e166913eaa9ca20ce8b1abccdd828b558df5a0713c64a3` |
| `PACKAGE_MANIFEST.json` | `f70bd5c3878b17ebf9234373d58bcae395470363de585ee14cb36cb8a71eadc7` |
| `docs/DANA_Living_Product_Architecture_Document_v7.6.md` | `c16e7698fd7b51c2fb083d7852c0d4e3fd931b43409619af4c7d0ffcba93dc6d` |
| `docs/DANA_Whole_Project_Audit_Roadmap_v7.2.md` | `3e0d7d11071d517dd34af0192b65e7aac26ba5aa4d479aa23f590539c33b004a` |
| `docs/DANA_Unified_Finding_Register_v4.4.md` | `e3d62a0f2f93818d3729ec92d4ebd170b9552ad747359fa74711b9587ca52cf7` |
| `docs/DANA_Coding_Agent_Implementation_Plan_Pass42_v0.1.md` | `8d91c5c431174a0bf9132e90a20696d2b74ca3181c82892072e0f9f92d3d60a0` |
| `reference_packages/DANA_Complete_Learning_Plan_Coding_Agent_Handoff_Pass42_v0.1.zip` | `e50b1a95924d34d15e64e22fe2aeaf74a1741711df85c0ccc5a8afbc18c21d20` |
| `source_packages/dana-main-main.zip` | `c264b6499dfb682707a96990fc2995ff46ff379da33a2f04b2750795b242bc6c` |

سایر بسته‌های مرجع Pass36 تا Pass41 نیز در `SHA256SUMS.txt` منبع ثبت‌اند و تغییر نکرده‌اند.

## ۲. سند تاریخی حفاظت‌شده و Baseline

- گزارش تاریخی (untracked از قبل، حفظ‌شده بدون تغییر): `docs/FINAL_VERIFICATION_REPORT_FA.md`
  - SHA-256: `926b5427af53c667d0a7cd6f47ebfede18b1d664a18053bf8d6ee80ca26b623d`
  - تاریخ: 2026-12-26؛ شامل ۲۵ مایگریشن و ۴۵۲ تست API pass / ۲۲ skip. این اعداد **متعلق به مرحلهٔ قبل** هستند و در گزارش‌های 2026-12-27 بازاستفاده نشدند.
- Commit پایه: `89862229cc1ff5ff5426a23569fc049199e04e45` (`chore: import dana-hardened-complete baseline`).
- مشخصات کامل تغییرات: `docs/DANA_SCHOOL_BASELINE_MANIFEST_AND_CHANGED_FILES_FA_2026-12-27.md`.
- هیچ Commit/Push جدیدی ساخته نشد؛ همه‌چیز در working tree است.

## ۳. هش گزارش‌ها و اسناد جدید (۶ سند دیگر)

| فایل | SHA-256 |
|---|---|
| `docs/DANA_SCHOOL_MASTER_DELIVERY_REPORT_FA_2026-12-27.md` | `7763bec1e02f4d26d406814e57b6b788421e22980493de85ef1cd625a6a83879` |
| `docs/DANA_SCHOOL_REQUIREMENTS_STATUS_REGISTER_FA_2026-12-27.md` | `ed83298102e761e3b1ac6f41b283d97a88b53b0c85a56edb5145aa38f88778f3` |
| `docs/DANA_SCHOOL_SECURITY_PRIVACY_ADMIN_REPORT_FA_2026-12-27.md` | `892dcf3a6ab3e280a221b261a269f1962027c5970da7655476bede33af651eca` |
| `docs/DANA_SCHOOL_DATABASE_MIGRATION_ROLLBACK_REPORT_FA_2026-12-27.md` | `2f0ca246775cc27eeaa51030c615faf4f9d264c18cafee887c08302d773637bb` |
| `docs/DANA_SCHOOL_TEST_LIVE_EVIDENCE_REPORT_FA_2026-12-27.md` | `226cf56d40dbe986cd3e19d501438e049133a0ca96dd11b3a78e9cc08d8b0002` |
| `docs/DANA_SCHOOL_BASELINE_MANIFEST_AND_CHANGED_FILES_FA_2026-12-27.md` | `150473b3237e27b64472b43cb685e7128b18e78659489123b41368fb043be8d5` |

## ۴. هش فایل‌های اصلی کد و مایگریشن

| فایل | SHA-256 |
|---|---|
| `db/migrations/0026_school_learning.sql` | `13acf1b3e792b354b61657bb7f10794d73660b9fd67d8463bc3e5a0055ad56a2` |
| `apps/api/src/modules/school.ts` | `8209444d0f8a23d92855c50df11aaf8a839893a946aa903e57a36a7f9130f77a` |
| `apps/api/src/modules/schoolAdmin.ts` | `ed4cf6da26949183b890a08a25456568eb15ea1592c6eb78cd96750d4ee25e58` |
| `apps/api/src/lib/schoolValidation.ts` | `71ec1fcbf912b9368ea8903729a41439b2f6842b34eaf46f0b6edae26166a246` |
| `apps/api/src/lib/schoolLearning.ts` | `e696373eb90ef3da53f5242e39b359021a13451516bf1756f7bad302052eb887` |
| `apps/api/src/lib/schoolPlanner.ts` | `af3b706068243bc8456758124eaf95093e777bae6241f0ce935db150cbbf21f8` |
| `apps/api/src/lib/schoolTutor.ts` | `90d5b12500d4ff3036fd3b5ff0c77559def4cf8800b97193511e6e9f80e8f8b0` |
| `apps/api/src/test/school.test.ts` | `fef748a4659d32341cb26cd7e9d35236ed0a21a46821c8b61622b2b36fc85c40` |
| `apps/web/app/a/school/page.tsx` | `b782339496e13ffdf735c10656fb0af95ae794f6d58845ffcbd7ab88c63d3c2f` |
| `apps/web/app/a/school/books/[id]/page.tsx` | `4f4c2aeee0459f5679513346325e8a93346691a624422a00b1f8e0c32fdf6920` |
| `apps/web/app/a/school/chat/[threadId]/page.tsx` | `6463038ce45fbe09e7ad8acb23b06df88134bf580737877cd18563703bb3943b` |
| `apps/web/components/school/AcademicProfileForm.tsx` | `86a461091904d2d470fdb040c41b2a4e974a5f48369a2e469cac4938d0e6beda` |
| `apps/web/features/admin/panels/SchoolPanel.tsx` | `4c910701a3c673f157817b33fecc99555c94705dc51a87c964bd7b6c6bfb25e3` |
| `apps/web/lib/school-types.ts` | `6b6bff09979a523228cded01f3bb79c4936bed5b96d5058afe4fdd06c8ab6fa1` |

## ۵. هش شواهد خام (`docs/evidence/2026-12-27-school/`)

| شاهد | SHA-256 |
|---|---|
| `admin-school.png` | `dacd9b519ad1baf04a4219c0dd358c3fd69bc492abb21afbf65a595a44d5007d` |
| `school-book.png` | `49c3c3e705280309f1fa3f0f1118b1efb8b18f213bb3e502b9191baa592b1f7d` |
| `school-chat.png` | `8a4e24548d47cb54a40f855880b53c6fd054e6755246a3f9c32a5f4b67ceb398` |
| `school-dashboard.png` | `5c845234e85f96c6b5e0d8a8cf5008df734136c40851daba0e4bf36aff5a69c5` |
| `school-quiz.png` | `98cc58b2af44166cf48bfb2d12a599b2f426147da12b5790f4681dfe5180016a` |
| `school-e2e-result.json` | `1a23fb8eaf36b4bdb24cc9665dae801836977fc877a3b37e4f3880cfaf005324` |
| `school-quiz-e2e-result.json` | `7bb1c32b3ac21a9edab2bcfcd97eff83049ede5ccee5d7f54d251fb92f032995` |
| `final-api-test.log` | `bca01bef1e1e97758fc6173074d0298247d05c88f612cf904f5c3228141073a9` |
| `final-web-test.log` | `b5e185ef64e0bfecbbf53b824b3dd425b00dc94177b5534493eb7b3a7ebee0a7` |
| `final-pg16-test.log` | `76eb96e7a6716e589f96c3fa80393563843e2b8612b1ed69eec432cda5a37436` |
| `final-api-typecheck.log` | `8366207267355d3e3d5bf3bf6e8c94c5f93f6078c34f08973fa2b38cdda6cc92` |
| `final-web-typecheck.log` | `8366207267355d3e3d5bf3bf6e8c94c5f93f6078c34f08973fa2b38cdda6cc92` |

## ۶. هش پشتیبان اسکیمای پیش از مایگریشن

- `/data/tmp/opencode/dana-backups/schema-before-0026.sql` (خارج مخزن؛ backup DDL، نه dump کامل داده)
  - SHA-256: `38c884e313e80665574793279856004a9b3dce186d7effd944f012f36eef25d3`

## ۷. روش بازبینی

- بازمحاسبهٔ هش گزارش‌های جدید: `cd /data/workspace/dana && sha256sum docs/DANA_SCHOOL_*_2026-12-27.md docs/FINAL_VERIFICATION_REPORT_FA.md`
- بازمحاسبهٔ هش کد/مایگریشن: `sha256sum db/migrations/0026_school_learning.sql apps/api/src/modules/school.ts ...`
- اسکن اسرار: الگوهای JWT (`eyJ...`)، کلیدهای `ibp_...`/`sk-...`، `PRIVATE KEY` و `DATABASE_URL` در گزارش‌ها و شواهد School یافت نشد. توکن‌های زنده و URL دارای توکن در مخزن/گزارش‌ها ثبت نشده‌اند.

---

## به‌روزرسانی 2026-12-28 — هش اسناد، کد و شواهد فازهای ۲۰ تا ۲۲

- محدوده: سه قابلیت `DANA-COUNSEL-20`، `DANA-VIDEO-LIB-21` و `DANA-VIDEO-AI-22` و شواهد اجرا در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/`.
- قاعده: رکوردهای تاریخی بالا بازنویسی نشدند؛ این بخش فقط افزوده شده است. هش خود این سند (Provenance) طبق قاعده در خودش ثبت نمی‌شود.
- هیچ راز، توکن یا URL دارای توکن در این بخش یا شواهد ثبت نشده است.

### اسناد الزامی v2

| فایل | SHA-256 |
| --- | --- |
| `docs/DANA_MASTER_IMPLEMENTATION_MANIFEST.md` | `a52a584e0c28aa75f9fc472e7e715db977219c43474859a4cdd767dbb40279fd` |
| `docs/DANA_CAPABILITY_TRACEABILITY_MATRIX.csv` | `dfb18da76c15e955a4f13c04c36d29e7446a2e51db17849838e7d14e82985590` |
| `docs/DANA_WORK_PACKAGE_BACKLOG.md` | `218c35ef5d8e376912431bea96e0fdc023a8535a7eeb616ab695babe2915f625` |
| `docs/DANA_DECISION_REGISTER.md` | `27cc9b8379b1722963b952cc4944fa5ecf3de586e1eb9cb6462e4cc1f2bcc601` |
| `docs/DANA_DOCUMENT_REGISTRY.md` | `97a80d26e5fd05825dcb8e956876e63982fa1e7625ee4d818a1e5c3241263d2f` |
| `docs/DANA_RESEARCH_LOG.md` | `650d50a0e427b931d831c1f56ce033cd02505b7eb5a7ece3d7cbf272e729a802` |
| `docs/DANA_TEST_EVIDENCE_REGISTER.md` | `1220f276c934efd1a6eccbeff727c3a7625a66c71afdfcb2206c616ec97d4575` |
| `docs/DANA_MIGRATION_ROLLBACK_REGISTER.md` | `a6475488be24be9cdebe5bfedd26f0dab9f3706cffb2e031108f8493d89209d8` |
| `docs/DANA_RELEASE_ACCEPTANCE_REPORT.md` | `dde60599b3f787b292514019d5921af81ff01646ad612373b920add264435c72` |

### کد، مهاجرت‌ها و تست‌های اصلی

| فایل | SHA-256 |
| --- | --- |
| `db/migrations/0036_counsel_admission_support.sql` | `1da4538fe90da51b73f65fdef7e6d4e9affda2a1472eb3e000db09c78cab08fa` |
| `db/migrations/0037_video_library.sql` | `fb9a0dbed4eded56573fa6fb6acea2bc160025513e099c9c1c0cfd8a1bff771f` |
| `db/migrations/0038_video_ai_generation.sql` | `2872c01d126f1387bc695260fb8eaffb85616d25c55f5940743a576d863f1d3c` |
| `apps/api/src/modules/counsel.ts` | `1d59e164bc612e30d265632676e5504d7de8a0fb50ab04f6c26c410e78cf88a2` |
| `apps/api/src/modules/videoLibrary.ts` | `d50c0507709ce02b9147faab365f96b33cb605b4aadbebd6673a3baa9f689a6b` |
| `apps/api/src/modules/videoAi.ts` | `7a213aa25af2190bb2a08bcfc1dfc0635ca7a52c32569fb40e7c4d738b7ec548` |
| `apps/api/src/lib/videoAiPipeline.ts` | `43304b17e0a9068c2221bfd451edc5f0f9c98eb2d87259ece74ddcd6fb4b4506` |
| `apps/api/src/lib/settings.ts` | `347cc21c224e4106a99c3f3e13951b1d3cfef5590ffbacc99fc6dafb6ce51289` |
| `apps/api/src/app.ts` | `5128dc2ab1b2ab5c169c7733697a0a8d95cdb4dd06cf82415f238e9738144769` |
| `apps/api/src/test/phase20_22.pg.test.ts` | `9cce1274155656f41033dea92d5bfa7432e5bc97d1c4d2817802ddaa6404ec09` |
| `apps/api/src/test/phase20_22.unit.test.ts` | `09a3d1b7b907c70a92cc264c68a9b74ce4f0039c94b991fd95f231c61f28954a` |
| `apps/web/features/admin/panels/CounselPanel.tsx` | `bb7b74e5a0818d45f85eb1e2595d9db920902f0c3dcc665d2b812848ac293cf4` |
| `apps/web/features/admin/panels/VideoLibraryPanel.tsx` | `0cc12222438faab944b24883e957afcf815de74782f882ccb33231b42b965d53` |
| `apps/web/features/admin/panels/VideoAiPanel.tsx` | `47c8bdabba810032fe7eda4f64ae1b09ba7d68bca5b2bdecf6f15cc37396d70d` |
| `apps/web/app/a/counsel/page.tsx` | `5633e752b1b7576e7b028b92acaa4136a41f9e46d1474ff54d7de58f766519bd` |
| `apps/web/app/a/videos/page.tsx` | `9f7bde6cb89e5a78a94bbba1f9f31b818daaa52e46bc7676ce6ecb49807e82f5` |
| `apps/web/e2e/phase20_22.spec.ts` | `41d782bd0df24497951deaf944ccf8db9f858821bdffa4fc7c8511fa6c194569` |

### شواهد خام اجرا

| شاهد | SHA-256 |
| --- | --- |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/build-api.log` | `0f3820f6ee1d45378b38dcceb1063b41150ac14bec9792fab73334078fc2c203` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/build-web.log` | `27b0bafd6f17f5089b9fd240fa0ba36fe64528254c949a21bcbc39db450106c8` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/e2e-konkur-regression.log` | `959940ddd6847aba0d7813bb9ab94e66e9b017732bcdfca71f89c14a63377a23` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/e2e-phase20-22.log` | `899ba66a04e9ccbe69419b8d792e2a060c98ad94137e8ddd472b4ab1eabb27fd` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/live-verification.md` | `220d51cceeff70c637abca237f7c706fe4a05a9a536774ddd1d68b53b35dc4c6` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/migration-rollback.log` | `3388d433befe6356bda6f8ace39dd027a4a1643f0d647ff4a02c63df11ca5f36` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/pg-test.log` | `d4cf8a2ba540873f1e626e77ac55ad468d2936a8708673e2da833e2df14e198a` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/phase2022-counsel-admin.png` | `83422f8a831e20ea9fe10654c029f132d879db4952cf2eb3b693eb50b21f4a7c` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/phase2022-counsel-student.png` | `2f9c53bc9be42b3471e0843d57865afee92127fb3509b98e3424d95cba09f784` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/phase2022-video-ai-admin.png` | `b5626967e2b1bef384d9662ebd1cde0dfec6124f76e4b69372a12775242a2569` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/phase2022-videos-admin.png` | `38c96d2db9cf3ba7e35b11bac0ab0c8c5077b7a22e05c50cd82d8412a7af5b67` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/phase2022-videos-student.png` | `a4eaa3d7e52f72d6fd01e8d88f57756f89ace007ba2d1e772399d0ec96c32c14` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/typecheck-api.log` | `bde294368bfed77c2cddf8cec271d398aee9cdbab3b26e1059281bd33adb0120` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/typecheck-web.log` | `bde294368bfed77c2cddf8cec271d398aee9cdbab3b26e1059281bd33adb0120` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/unit-api-full.log` | `ea9d1331dfc5c4b68509cabc5983322f17d2d6ca39b333a8adc24c879b2c6339` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/unit-api-rerun-materials.log` | `d56d0c44ff6f54122bd88fb2a701ea01be7eaca2310d650f2fb1e7aea9240566` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/unit-api.log` | `e1bfddf469dc1c42e1e17538766483c8d53b12a9eb005cef4c2eb061898a8d79` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/unit-web-full.log` | `5ed0c7f343b01e2b9421a81bf005f7b05dc79d6ce28760412d7679bca0afb8d8` |
| `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/unit-web.log` | `11db388421ec4ad0d13394983198b3465787e9125dfef73bf1a97bd522a7456f` |

### روش بازبینی

- بازمحاسبهٔ هش: `cd /data/workspace/dana && sha256sum <فایل>`
- بازتولید: `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/live-verification.md` روش اجرای هر مجموعه را ثبت کرده است.
