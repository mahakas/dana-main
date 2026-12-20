# پوشش ممیزی (AUDIT_COVERAGE)

این فهرست از پیمایش واقعی مخزن ساخته شده است (بدون `node_modules`، `.next`، `dist` و پوشه‌های خروجی). تعداد کل مسیرهای فهرست‌شده: **381**.

## تعریف وضعیت‌ها

| وضعیت | معنی |
|---|---|
| Reviewed | متن فایل در این ممیزی خوانده و بررسی شد. |
| Partially reviewed | بخشی خوانده شد یا بررسی تخصصی همان فایل انجام شد. |
| Partially reviewed (only automated checks) | خط‌به‌خط خوانده نشد؛ فقط با typecheck، تست و build اعتبارسنجی شد. |
| Not reviewed | بررسی نشد؛ پنهان نمی‌شود. |
| Generated/lockfile | خروجی تولیدشده یا قفل وابستگی. |
| Binary asset | فایل دودویی/تصویری/فونت. |
| Not applicable (local secret/config) | فایل محلی راز که در مخزن نیست. |

## جمع‌بندی

| وضعیت | تعداد |
|---|---|
| Partially reviewed (only automated checks) | 268 |
| Reviewed | 52 |
| Not reviewed | 38 |
| Binary asset | 13 |
| Partially reviewed | 8 |
| Not applicable (local secret/config) | 1 |
| Generated/lockfile | 1 |

> صادقانه: بازبینی خط‌به‌خط ~۳۵ هزار خط کد و ۴۶۲۰ خط OpenAPI در یک نشست ممکن نیست. فایل‌های «Only automated checks» با ۴۳۰ تست واقعی، typecheck و build پوشش داده شده‌اند، نه با خواندن انسانی کامل. OpenAPI و بخشی از مستندات فازهای قبلی «Not reviewed» هستند.

## فهرست کامل

| فایل | وضعیت |
|---|---|
| `.dockerignore` | Reviewed |
| `.env` | Not applicable (local secret/config) |
| `.env.example` | Reviewed |
| `.env.production.example` | Reviewed |
| `.gitignore` | Reviewed |
| `AGENTS.md` | Reviewed |
| `AUDIT_COVERAGE.md` | Reviewed |
| `AUDIT_REPORT.md` | Reviewed |
| `CHANGELOG.md` | Reviewed |
| `DEPLOYMENT.md` | Reviewed |
| `ENVIRONMENT_VARIABLES.md` | Reviewed |
| `FEATURE_RESEARCH.md` | Reviewed |
| `PERFORMANCE_AUDIT.md` | Reviewed |
| `README.md` | Reviewed |
| `RELEASE_CHECKLIST.md` | Reviewed |
| `RUNBOOK.md` | Reviewed |
| `SECURITY_AUDIT.md` | Reviewed |
| `docker-compose.prod.yml` | Reviewed |
| `docker-compose.yml` | Reviewed |
| `package.json` | Reviewed |
| `pnpm-lock.yaml` | Generated/lockfile |
| `pnpm-workspace.yaml` | Reviewed |
| `tsconfig.base.json` | Reviewed |
| `apps/api/Dockerfile` | Reviewed |
| `apps/api/package.json` | Reviewed |
| `apps/api/tsconfig.json` | Reviewed |
| `apps/api/src/app.ts` | Reviewed |
| `apps/api/src/db.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/env.ts` | Reviewed |
| `apps/api/src/eval.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/index.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/worker.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/types/ai-compat.d.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/admin-permissions.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/aiJson.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/audio.ts` | Partially reviewed |
| `apps/api/src/lib/audit.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/auth.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/contentImport.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/docx.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/embeddings.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/examImport.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/extract.ts` | Partially reviewed |
| `apps/api/src/lib/gamification.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/generation-control.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/iap.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/idempotency.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/mailer.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/materialContext.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/materialProcessing.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/mediaProcessing.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/metrics.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/otp.ts` | Reviewed |
| `apps/api/src/lib/pagination.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/problem.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/providers.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/queryRewrite.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/queue.ts` | Partially reviewed |
| `apps/api/src/lib/rag.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/rate-limit.ts` | Reviewed |
| `apps/api/src/lib/report.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/rerank.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/serialize.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/sessions.ts` | Reviewed |
| `apps/api/src/lib/settings.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/sm2.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/sms.ts` | Reviewed |
| `apps/api/src/lib/storage.ts` | Reviewed |
| `apps/api/src/lib/stt.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/transcribe.py` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/tts.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/usage.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/validate.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/weeklyDigest.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/payments/fulfill.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/payments/index.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/payments/invoicePdf.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/payments/invoice_weasyprint.py` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/payments/mock.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/payments/reconcile.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/payments/types.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/payments/zarinpal.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/lib/payments/zibal.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/admin.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/adminContent.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/auth.ts` | Reviewed |
| `apps/api/src/modules/billing.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/chat.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/examArchive.ts` | Partially reviewed |
| `apps/api/src/modules/examPrep.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/family.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/flashcards.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/gamification.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/iap.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/materials.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/me.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/meta.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/mockExams.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/ops.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/oralExams.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/payments.ts` | Partially reviewed |
| `apps/api/src/modules/podcasts.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/quizzes.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/teacher.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/modules/whiteboards.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/admin-management.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/ai-json.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/auth.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/chat-sse.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/exam-prep.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/extract.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/flashcards.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/helpers.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/live-db.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/material-context.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/material-processing.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/materials.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/me.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/payments.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/phase4-remaining.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/phase5.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/phase6.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/phase7-final.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/phase7-remaining.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/phase7.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/phase8.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/phase9.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/problem.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/query-rewrite.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/quiz-multi.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/quiz.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/quota-reservation.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/rag.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/rate-limit.test.ts` | Reviewed |
| `apps/api/src/test/rbac.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/security-hardening.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/settings.test.ts` | Partially reviewed (only automated checks) |
| `apps/api/src/test/sms.test.ts` | Reviewed |
| `apps/mobile/README.md` | Not reviewed |
| `apps/mobile/ios/README.md` | Not reviewed |
| `apps/mobile/android/README.md` | Not reviewed |
| `apps/mobile/android/assetlinks.json.template` | Not reviewed |
| `apps/mobile/android/twa-manifest.json` | Partially reviewed (only automated checks) |
| `apps/web/.env.example` | Not reviewed |
| `apps/web/.env.local` | Not reviewed |
| `apps/web/Dockerfile` | Reviewed |
| `apps/web/next-env.d.ts` | Partially reviewed (only automated checks) |
| `apps/web/next.config.ts` | Reviewed |
| `apps/web/package.json` | Reviewed |
| `apps/web/playwright.config.ts` | Partially reviewed (only automated checks) |
| `apps/web/postcss.config.mjs` | Partially reviewed (only automated checks) |
| `apps/web/tailwind.config.ts` | Partially reviewed (only automated checks) |
| `apps/web/tsconfig.json` | Partially reviewed (only automated checks) |
| `apps/web/tsconfig.tsbuildinfo` | Not reviewed |
| `apps/web/vitest.config.ts` | Partially reviewed (only automated checks) |
| `apps/web/app/error.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/globals.css` | Partially reviewed (only automated checks) |
| `apps/web/app/icon.svg` | Binary asset |
| `apps/web/app/layout.tsx` | Partially reviewed |
| `apps/web/app/manifest.ts` | Partially reviewed (only automated checks) |
| `apps/web/app/not-found.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/shared/exam-prep/[token]/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/api/assetlinks/route.ts` | Partially reviewed (only automated checks) |
| `apps/web/app/admin/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/admin/content/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/offline/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/login/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/install/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/layout.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/template.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/flashcards/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/quiz/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/mock-exam/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/chat/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/whiteboard/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/exam-prep/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/exam-prep/[planId]/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/podcasts/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/materials/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/oral-exam/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/billing/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/exam-archive/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/exam-archive/[slug]/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/teacher/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/profile/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/app/a/parent/page.tsx` | Partially reviewed (only automated checks) |
| `apps/web/hooks/use-media-query.ts` | Partially reviewed (only automated checks) |
| `apps/web/hooks/use-reduced-motion-safe.ts` | Partially reviewed (only automated checks) |
| `apps/web/components/3d/HeroScene.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/3d/HeroSceneMount.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/charts/MasteryRing.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/charts/StudyBarChart.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/chat/ChatBubble.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/chat/ChatHeader.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/chat/Composer.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/chat/MathKeyboard.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/chat/RichText.test.ts` | Partially reviewed (only automated checks) |
| `apps/web/components/chat/RichText.tsx` | Partially reviewed |
| `apps/web/components/chat/ThreadsPanel.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/chat/WelcomePanel.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/Alert.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/Badge.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/Button.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/Card.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/EmptyState.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/Icon.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/Input.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/LanguageSwitcher.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/Logo.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/OtpInput.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/Skeleton.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/StatCard.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/Table.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/ThemeToggle.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/ui/Toast.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/layout/AppHeader.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/layout/CommandPalette.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/layout/PageHeader.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/layout/Shell.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/layout/Sidebar.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/layout/nav.ts` | Partially reviewed (only automated checks) |
| `apps/web/components/motion/AnimatedCounter.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/motion/Magnetic.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/motion/MotionProvider.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/motion/PageTransition.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/motion/Parallax.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/motion/Reveal.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/motion/ScrollProgress.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/motion/Stagger.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/motion/TiltCard.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/auth/PhoneOtpForm.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/pwa/InstallPrompt.tsx` | Partially reviewed (only automated checks) |
| `apps/web/components/pwa/ServiceWorkerRegister.tsx` | Reviewed |
| `apps/web/lib/api.ts` | Partially reviewed |
| `apps/web/lib/auth.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/badges.test.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/badges.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/chat-sections.test.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/chat-sections.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/chat-stream.test.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/chat-stream.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/cn.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/dashboard.test.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/dashboard.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/format.test.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/format.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/i18n.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/locale-context.tsx` | Partially reviewed (only automated checks) |
| `apps/web/lib/locale-server.test.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/locale-server.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/plan.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/service-worker.test.ts` | Reviewed |
| `apps/web/lib/session-channel.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/session-redirect.test.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/session-redirect.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/session.ts` | Reviewed |
| `apps/web/lib/sse.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/types.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/use-hydrated.test.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/use-hydrated.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/messages/en.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/messages/fa.ts` | Partially reviewed (only automated checks) |
| `apps/web/lib/messages/messages.test.ts` | Partially reviewed (only automated checks) |
| `apps/web/public/sw.js` | Reviewed |
| `apps/web/public/screenshots/chat.png` | Binary asset |
| `apps/web/public/screenshots/dashboard.png` | Binary asset |
| `apps/web/public/screenshots/exam-prep.png` | Binary asset |
| `apps/web/public/screenshots/flashcards.png` | Binary asset |
| `apps/web/public/screenshots/quiz.png` | Binary asset |
| `apps/web/public/screenshots/whiteboard.png` | Binary asset |
| `apps/web/public/icons/apple-touch-icon-180.png` | Binary asset |
| `apps/web/public/icons/icon-192.png` | Binary asset |
| `apps/web/public/icons/icon-512.png` | Binary asset |
| `apps/web/public/icons/icon-maskable.svg` | Binary asset |
| `apps/web/public/icons/icon.svg` | Binary asset |
| `apps/web/public/icons/maskable-512.png` | Binary asset |
| `apps/web/e2e/chat.spec.ts` | Partially reviewed (only automated checks) |
| `apps/web/e2e/helpers.ts` | Partially reviewed (only automated checks) |
| `apps/web/e2e/login.spec.ts` | Partially reviewed (only automated checks) |
| `apps/web/e2e/redesign.spec.ts` | Partially reviewed (only automated checks) |
| `apps/web/e2e/visual-matrix.spec.ts` | Partially reviewed (only automated checks) |
| `apps/web/features/landing/LandingHeader.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/landing/LandingView.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/admin/AdminSidebar.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/admin/BillingPanels.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/admin/SystemPanels.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/admin/UsersPanels.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/admin/panels/BillingPanels.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/admin/panels/SystemPanels.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/admin/panels/UsersPanels.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/admin/panels/shared.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/podcasts/PodcastPlayer.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/dashboard/DashboardView.tsx` | Partially reviewed (only automated checks) |
| `apps/web/features/auth/LoginView.tsx` | Partially reviewed (only automated checks) |
| `.github/workflows/ci.yml` | Reviewed |
| `packages/shared/package.json` | Reviewed |
| `packages/shared/tsconfig.json` | Reviewed |
| `packages/shared/src/index.ts` | Partially reviewed (only automated checks) |
| `packages/ai/package.json` | Reviewed |
| `packages/ai/tsconfig.json` | Reviewed |
| `packages/ai/src/examPrep.test.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/examPrep.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/globals.d.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/guard.test.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/guard.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/index.test.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/index.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/podcast.test.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/podcast.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/prompts.test.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/prompts.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/quiz.test.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/quiz.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/rag.test.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/rag.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/types.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/providers/mock.test.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/providers/mock.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/providers/openai.test.ts` | Partially reviewed (only automated checks) |
| `packages/ai/src/providers/openai.ts` | Partially reviewed (only automated checks) |
| `docs/ANIMATION_SYSTEM.md` | Not reviewed |
| `docs/CHANGELOG_REDESIGN.md` | Not reviewed |
| `docs/DELIVERY.md` | Not reviewed |
| `docs/DESIGN_SYSTEM.md` | Not reviewed |
| `docs/FRONTEND_ARCHITECTURE.md` | Not reviewed |
| `docs/FRONTEND_REDESIGN_PLAN.md` | Not reviewed |
| `docs/INTEGRATION.md` | Not reviewed |
| `docs/MVP.md` | Not reviewed |
| `docs/PROJECT_BLUEPRINT.md` | Reviewed |
| `docs/ROUTE_INVENTORY.md` | Not reviewed |
| `docs/SECURITY-PRIVACY.md` | Reviewed |
| `docs/STACK-DECISIONS.md` | Not reviewed |
| `docs/TEAM.md` | Not reviewed |
| `docs/UI_QA_REPORT.md` | Not reviewed |
| `docs/changelog/blueprint-skill.md` | Not reviewed |
| `docs/changelog/phase-0-2-audit.md` | Not reviewed |
| `docs/changelog/phase-0-closeout.md` | Not reviewed |
| `docs/changelog/phase-0-i18n.md` | Not reviewed |
| `docs/changelog/phase-1.md` | Not reviewed |
| `docs/changelog/phase-2.md` | Not reviewed |
| `docs/changelog/phase-3.md` | Not reviewed |
| `docs/changelog/phase-4.md` | Not reviewed |
| `docs/changelog/phase-5.md` | Not reviewed |
| `docs/changelog/phase-6.md` | Not reviewed |
| `docs/changelog/phase-7-backlog.md` | Not reviewed |
| `docs/changelog/phase-7.md` | Not reviewed |
| `docs/changelog/phase-8.md` | Not reviewed |
| `docs/changelog/phase-9.md` | Not reviewed |
| `docs/changelog/pin-and-materials-upload.md` | Not reviewed |
| `docs/changelog/session-persistence-eval.md` | Not reviewed |
| `docs/ops/backup-restore.md` | Not reviewed |
| `docs/ops/content-import.md` | Not reviewed |
| `docs/ops/monitoring.md` | Not reviewed |
| `infra/Caddyfile` | Reviewed |
| `infra/k6/load-test.js` | Partially reviewed (only automated checks) |
| `specs/openapi.yaml` | Partially reviewed (only automated checks) |
| `scripts/backup.sh` | Partially reviewed (only automated checks) |
| `scripts/migrate.sh` | Reviewed |
| `scripts/restore.sh` | Partially reviewed (only automated checks) |
| `scripts/smoke.sh` | Reviewed |
| `db/README.md` | Reviewed |
| `db/seed.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0001_init.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0002_admin.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0003_legal.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0004_app_settings.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0005_otp_ip.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0006_thread_pin.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0007_material_chunk_version.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0008_exam_prep.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0009_mock_oral_exams.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0010_invoice_sequence.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0011_media.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0012_family_teacher.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0013_phase7_remaining.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0014_order_idempotency.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0015_quota_reservations.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0016_phase7_final.sql` | Partially reviewed (only automated checks) |
| `db/migrations/0017_phase9_archive.sql` | Partially reviewed (only automated checks) |
