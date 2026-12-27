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
