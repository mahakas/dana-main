# DANA — Document Registry

- تاریخ: 2026-12-27
- قاعده: نسخه‌های تاریخی بازنویسی نمی‌شوند؛ هر سند تازه نام تاریخ‌دار می‌گیرد.

## اسناد الزامی v2 (این چرخه)

| سند | مسیر | وضعیت |
| --- | --- | --- |
| Manifest اجرا | `docs/DANA_MASTER_IMPLEMENTATION_MANIFEST.md` | نوشته شد |
| ماتریس ردیابی قابلیت | `docs/DANA_CAPABILITY_TRACEABILITY_MATRIX.csv` | نوشته شد (۲۹ ردیف) |
| Backlog کارها | `docs/DANA_WORK_PACKAGE_BACKLOG.md` | نوشته شد (۲۹ WP) |
| رجیستر تصمیم | `docs/DANA_DECISION_REGISTER.md` | نوشته شد (۱۲ تصمیم) |
| رجیستر سند | `docs/DANA_DOCUMENT_REGISTRY.md` | همین فایل |
| گزارش پژوهش | `docs/DANA_RESEARCH_LOG.md` | نوشته شد |
| رجیستر شاهد تست | `docs/DANA_TEST_EVIDENCE_REGISTER.md` | نوشته شد |
| رجیستر مهاجرت و rollback | `docs/DANA_MIGRATION_ROLLBACK_REGISTER.md` | نوشته شد |
| گزارش پذیرش انتشار | `docs/DANA_RELEASE_ACCEPTANCE_REPORT.md` | نوشته شد |

## پوشهٔ شاهد زنده

`docs/DANA_LIVE_VERIFICATION_EVIDENCE/`

| پوشه | موضوع | تاریخ |
| --- | --- | --- |
| `2026-12-27-notebook/` | تأیید زندهٔ دفترچه و آمار ادمین روی لینک عمومی | 2026-12-27 |
| `2026-12-27-konkur/` | تأیید کنکور: PG واقعی، E2E مرورگر، اسکرین‌شات‌ها | 2026-12-27 |
| `2026-12-28-phase20-22/` | تأیید فازهای ۲۰–۲۲: PG واقعی ۵/۵، واحد، E2E مرورگر، Rollback مهاجرت‌ها و CI | 2026-12-28 |

## اسناد تاریخی (بدون تغییر)

این فایل‌ها پیش از شروع v2 نوشته شده‌اند و نباید بازنویسی شوند:

- `docs/FINAL_VERIFICATION_REPORT_FA.md`
- `docs/DANA_DOCUMENT_PROVENANCE_AND_HASH_REGISTRY_FA_2026-12-27.md`
- `docs/DANA_SCHOOL_BASELINE_MANIFEST_AND_CHANGED_FILES_FA_2026-12-27.md`
- `docs/DANA_SCHOOL_DATABASE_MIGRATION_ROLLBACK_REPORT_FA_2026-12-27.md`
- `docs/DANA_SCHOOL_MASTER_DELIVERY_REPORT_FA_2026-12-27.md`
- `docs/DANA_SCHOOL_REQUIREMENTS_STATUS_REGISTER_FA_2026-12-27.md`
- `docs/DANA_SCHOOL_SECURITY_PRIVACY_ADMIN_REPORT_FA_2026-12-27.md`
- `docs/DANA_SCHOOL_TEST_LIVE_EVIDENCE_REPORT_FA_2026-12-27.md`
- `docs/evidence/2026-12-27-school/` (شاهد مدرسه، مربوط به پیش از v2)

## قاعدهٔ provenance

برای هر سند v2، هش SHA-256 در `docs/DANA_DOCUMENT_PROVENANCE_AND_HASH_REGISTRY_FA_2026-12-27.md` فقط با افزودن رکورد تازه ثبت می‌شود، نه با تغییر رکوردهای قبلی.


---

## به‌روزرسانی 2026-12-28 (فازهای ۲۰ تا ۲۲)

هر نُه سند الزامی v2 با بخش تاریخ‌دار تازه به‌روزرسانی شدند (بخش‌های تاریخی بازنویسی نشدند):

- `docs/DANA_MASTER_IMPLEMENTATION_MANIFEST.md`
- `docs/DANA_CAPABILITY_TRACEABILITY_MATRIX.csv` (وضعیت `CAP-COUNSEL`، `CAP-VIDEO-LIB`، `CAP-VIDEO-AI` و ردیف مشاورهٔ `CAP-KONKUR` به `TESTED` رسید)
- `docs/DANA_WORK_PACKAGE_BACKLOG.md`
- `docs/DANA_DECISION_REGISTER.md` (تصمیم‌های D-035 تا D-040)
- `docs/DANA_DOCUMENT_REGISTRY.md` (همین فایل)
- `docs/DANA_RESEARCH_LOG.md` (یافته‌های R-007 تا R-010)
- `docs/DANA_TEST_EVIDENCE_REGISTER.md`
- `docs/DANA_MIGRATION_ROLLBACK_REGISTER.md`
- `docs/DANA_RELEASE_ACCEPTANCE_REPORT.md`

شاهدهای خام تازه در `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-phase20-22/` ثبت شدند.

---

## به‌روزرسانی 2026-12-28 (DANA-FINAL-VERIFY-30)

- پوشهٔ شاهد تازه: `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-final-verification/` — شامل `README.md` (گزارش، نتیجهٔ CI، نتیجهٔ OCR، دادهٔ باقی‌مانده، گیت‌های Release-29)، ۳۵ فایل شاهد خام با SHA-256.
- هر ۹ سند الزامی v2 با بخش تاریخ‌دار تازه به‌روز شدند؛ بخش‌های قبلی بازنویسی نشدند.
- وضعیت مأموریت: `FINAL_VERIFICATION_PASSED_WITH_LIMITATIONS`؛ `DANA-RELEASE-29` همچنان `BLOCKED_BY_OWNER_APPROVAL`.

## به‌روزرسانی 2026-12-28 (نسل بعدی — DANA-MISTAKE-23)

- پوشهٔ شاهد تازه: `docs/DANA_LIVE_VERIFICATION_EVIDENCE/2026-12-28-mistake-notebook/` — لاگ تست‌ها، typecheck و Dry-Run مهاجرت ۰۰۳۹.
- هر ۹ سند الزامی با بخش تاریخ‌دار نسل بعدی به‌روز شد؛ بخش‌های قبلی بازنویسی نشدند.
- بقیهٔ Roadmap (ارزیابی تشخیصی، بازخورد مرحله‌ای، بستهٔ آفلاین، گزارش کلاس) همچنان `NOT_STARTED`.
