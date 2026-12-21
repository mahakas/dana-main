"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { Logo } from "@/components/ui/Logo";
import { useToast } from "@/components/ui/Toast";
import { ApiError, apiFetch, apiUploadForm, encodeHeaderValue, refreshAccessToken, type UploadProgress } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatBytes, formatDate, formatNumber, formatPercent, uploadPercent } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import { readToken } from "@/lib/session";
import type {
  AdminMember,
  ContentArchiveRequest,
  ContentExam,
  ContentExamDetail,
  ContentExamQuestion,
  ContentImportJob,
  ContentImportPreview,
  OpsHealth,
} from "@/lib/types";

type AuthStage = "checking" | "member" | "denied" | "guest";
type ContentTab = "exams" | "import" | "requests" | "ops";

interface QuestionDraft {
  prompt: string;
  optionsText: string;
  answer: number;
  explanation: string;
  difficulty: number;
  year: string;
}

function answerIndex(answer: ContentExamQuestion["answer"]): number {
  if (typeof answer === "number") return answer;
  if (answer && typeof answer === "object" && typeof answer.correct === "number") return answer.correct;
  return 0;
}

function questionToDraft(question: ContentExamQuestion): QuestionDraft {
  return {
    prompt: question.prompt,
    optionsText: question.options.join("\n"),
    answer: answerIndex(question.answer),
    explanation: question.explanation ?? "",
    difficulty: question.difficulty ?? 2,
    year: question.year === null || question.year === undefined ? "" : String(question.year),
  };
}

function draftToPayload(draft: QuestionDraft) {
  const options = draft.optionsText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const yearNumber = Number.parseInt(draft.year, 10);
  return {
    prompt: draft.prompt.trim(),
    options,
    answer: draft.answer,
    explanation: draft.explanation.trim() || null,
    difficulty: draft.difficulty,
    year: Number.isFinite(yearNumber) ? yearNumber : null,
  };
}

const jobTone: Record<ContentImportJob["status"], BadgeTone> = {
  preview: "neutral",
  queued: "primary",
  processing: "primary",
  completed: "success",
  failed: "danger",
  cancelled: "neutral",
};

export default function AdminContentPage() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();

  const [authStage, setAuthStage] = useState<AuthStage>("checking");
  const [member, setMember] = useState<AdminMember | null>(null);
  const [tab, setTab] = useState<ContentTab>("exams");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [exams, setExams] = useState<ContentExam[]>([]);
  const [examsLoading, setExamsLoading] = useState(false);
  const [examSearch, setExamSearch] = useState("");
  const [editing, setEditing] = useState<ContentExamDetail | null>(null);
  const [editQuestions, setEditQuestions] = useState<QuestionDraft[]>([]);
  const [editForm, setEditForm] = useState({
    nameFa: "",
    nameEn: "",
    country: "",
    grade: "",
    examType: "",
    durationMinutes: 60,
    description: "",
    instructions: "",
    topicsText: "",
    isActive: true,
  });
  const [savingExam, setSavingExam] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [jobs, setJobs] = useState<ContentImportJob[]>([]);
  const [requests, setRequests] = useState<ContentArchiveRequest[]>([]);
  const [ops, setOps] = useState<OpsHealth | null>(null);
  const [opsDenied, setOpsDenied] = useState(false);
  const [meta, setMeta] = useState<{ importProgressEnabled: boolean; importMaxMb: number } | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importFormat, setImportFormat] = useState<"json" | "markdown">("json");
  const [uploadPhase, setUploadPhase] = useState<"idle" | "uploading" | "processing">("idle");
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  const [preview, setPreview] = useState<ContentImportPreview | null>(null);
  const [previewJobId, setPreviewJobId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    async function check() {
      if (!readToken()) {
        const refreshed = await refreshAccessToken();
        if (!refreshed) {
          setAuthStage("guest");
          return;
        }
      }
      try {
        const me = await apiFetch<AdminMember>("/admin/me");
        setMember(me);
        setAuthStage("member");
      } catch (authError) {
        setAuthStage(authError instanceof ApiError && authError.status === 403 ? "denied" : "guest");
      }
    }
    void check();
  }, []);

  const loadExams = useCallback(async () => {
    setExamsLoading(true);
    try {
      const result = await apiFetch<{ items: ContentExam[] }>("/admin/content/exams");
      setExams(result.items);
    } catch (loadError) {
      setError(errorMessage(loadError, m.contentAdmin.loadError));
    } finally {
      setExamsLoading(false);
    }
  }, [m.contentAdmin.loadError]);

  const loadJobs = useCallback(async () => {
    try {
      const result = await apiFetch<{ items: ContentImportJob[] }>("/admin/content/exams/import");
      setJobs(result.items);
    } catch {
      // فهرست کارها اختیاری است؛ خطای اصلی در بارگیری امتحانات نمایش داده می‌شود.
    }
  }, []);

  const loadRequests = useCallback(async () => {
    try {
      const result = await apiFetch<{ items: ContentArchiveRequest[] }>("/admin/content/exams/archive-requests");
      setRequests(result.items);
    } catch {
      // ممکن است نقش فعلی فقط content.read نداشته باشد؛ در تب مربوطه خطا نشان داده می‌شود.
    }
  }, []);

  const loadOps = useCallback(async () => {
    setOpsDenied(false);
    try {
      const result = await apiFetch<OpsHealth>("/admin/ops/health");
      setOps(result);
    } catch (opsError) {
      if (opsError instanceof ApiError && opsError.status === 403) {
        setOpsDenied(true);
        setOps(null);
      }
    }
  }, []);

  useEffect(() => {
    if (authStage !== "member") return;
    void loadExams();
    void loadJobs();
    void loadRequests();
    void loadOps();
    void (async () => {
      try {
        const result = await apiFetch<{ importProgressEnabled: boolean; importMaxMb: number }>(
          "/meta/exam-archive",
          { auth: false },
        );
        setMeta({ importProgressEnabled: result.importProgressEnabled, importMaxMb: result.importMaxMb });
      } catch {
        setMeta({ importProgressEnabled: true, importMaxMb: 2 });
      }
    })();
  }, [authStage, loadExams, loadJobs, loadRequests, loadOps]);

  function requireReason(): string | null {
    if (reason.trim().length < 5) {
      setError(m.contentAdmin.reasonRequired);
      return null;
    }
    setError(null);
    setNotice(null);
    return reason.trim();
  }

  function reasonHeader(value: string): Record<string, string> {
    return { "X-Admin-Reason": encodeHeaderValue(value) };
  }

  const editOpen = editing !== null;

  async function openEditor(exam: ContentExam) {
    setBusyId(exam.id);
    setError(null);
    try {
      const detail = await apiFetch<ContentExamDetail>(`/admin/content/exams/${exam.id}`);
      setEditing(detail);
      setEditQuestions(detail.questions.map(questionToDraft));
      setEditForm({
        nameFa: detail.exam.nameFa,
        nameEn: detail.exam.nameEn ?? "",
        country: detail.exam.country ?? "",
        grade: detail.exam.grade ?? "",
        examType: detail.exam.examType ?? "",
        durationMinutes: detail.exam.durationMinutes,
        description: detail.exam.description ?? "",
        instructions: detail.exam.instructions ?? "",
        topicsText: detail.exam.topics.join("، "),
        isActive: detail.exam.isActive,
      });
    } catch (loadError) {
      setError(errorMessage(loadError, m.contentAdmin.loadError));
    } finally {
      setBusyId(null);
    }
  }

  async function refreshEditing(id: string) {
    const detail = await apiFetch<ContentExamDetail>(`/admin/content/exams/${id}`);
    setEditing(detail);
    setEditQuestions(detail.questions.map(questionToDraft));
  }

  async function saveExam() {
    if (!editing) return;
    const cleanReason = requireReason();
    if (!cleanReason) return;
    if (editQuestions.some((question) => question.optionsText.split(/\r?\n/).filter((line) => line.trim()).length < 2)) {
      setError("هر سؤال باید حداقل دو گزینه داشته باشد.");
      return;
    }
    setSavingExam(true);
    try {
      const topics = editForm.topicsText
        .split(/[,،]/)
        .map((topic) => topic.trim())
        .filter(Boolean);
      await apiFetch<{ exam: ContentExam }>(`/admin/content/exams/${editing.exam.id}`, {
        method: "PATCH",
        headers: reasonHeader(cleanReason),
        body: {
          nameFa: editForm.nameFa.trim(),
          nameEn: editForm.nameEn.trim() || null,
          country: editForm.country.trim() || null,
          grade: editForm.grade.trim() || null,
          examType: editForm.examType.trim() || null,
          description: editForm.description.trim() || null,
          instructions: editForm.instructions.trim() || null,
          durationMinutes: Number(editForm.durationMinutes),
          topics,
          isActive: editForm.isActive,
          questions: editQuestions.map(draftToPayload),
        },
      });
      toast(m.contentAdmin.saved, "success");
      await refreshEditing(editing.exam.id);
      await loadExams();
    } catch (saveError) {
      setError(errorMessage(saveError, m.common.error));
    } finally {
      setSavingExam(false);
    }
  }

  async function restoreVersion(version: number) {
    if (!editing) return;
    const cleanReason = requireReason();
    if (!cleanReason) return;
    setBusyId(`version-${version}`);
    try {
      await apiFetch(`/admin/content/exams/${editing.exam.id}/versions/${version}/restore`, {
        method: "POST",
        headers: reasonHeader(cleanReason),
      });
      toast(m.contentAdmin.saved, "success");
      await refreshEditing(editing.exam.id);
      await loadExams();
    } catch (restoreError) {
      setError(errorMessage(restoreError, m.common.error));
    } finally {
      setBusyId(null);
    }
  }

  async function requestArchive(exam: ContentExam) {
    const cleanReason = requireReason();
    if (!cleanReason) return;
    setBusyId(exam.id);
    try {
      await apiFetch(`/admin/content/exams/${exam.id}/archive-request`, {
        method: "POST",
        headers: reasonHeader(cleanReason),
        body: { reason: cleanReason },
      });
      setNotice(m.contentAdmin.archiveRequested);
      toast(m.contentAdmin.archiveRequested, "success");
      await Promise.all([loadExams(), loadRequests()]);
    } catch (archiveError) {
      setError(errorMessage(archiveError, m.common.error));
    } finally {
      setBusyId(null);
    }
  }

  async function restoreExam(exam: ContentExam) {
    const cleanReason = requireReason();
    if (!cleanReason) return;
    setBusyId(exam.id);
    try {
      await apiFetch(`/admin/content/exams/${exam.id}/restore`, {
        method: "POST",
        headers: reasonHeader(cleanReason),
        body: { reason: cleanReason },
      });
      toast(m.contentAdmin.saved, "success");
      await loadExams();
    } catch (restoreError) {
      setError(errorMessage(restoreError, m.common.error));
    } finally {
      setBusyId(null);
    }
  }

  async function decideRequest(request: ContentArchiveRequest, decision: "approve" | "reject") {
    const cleanReason = requireReason();
    if (!cleanReason) return;
    setBusyId(request.id);
    try {
      await apiFetch(`/admin/content/exams/archive-requests/${request.id}/decide`, {
        method: "POST",
        headers: reasonHeader(cleanReason),
        body: { decision },
      });
      toast(m.contentAdmin.saved, "success");
      await Promise.all([loadRequests(), loadExams()]);
    } catch (decideError) {
      setError(errorMessage(decideError, m.common.error));
    } finally {
      setBusyId(null);
    }
  }

  const percent = uploadProgress
    ? uploadPercent(uploadProgress.loaded, uploadProgress.total, uploadProgress.lengthComputable)
    : null;
  const uploadText = uploadProgress
    ? percent === null
      ? `${formatBytes(uploadProgress.loaded, locale)}`
      : `${fill(m.contentAdmin.importUploaded, {
          loaded: formatBytes(uploadProgress.loaded, locale),
          total: formatBytes(uploadProgress.total, locale),
        })} · ${formatPercent(percent, 0, locale)}`
    : "";

  async function submitImport() {
    if (!importFile) {
      setError(m.contentAdmin.importNeedFile);
      return;
    }
    const cleanReason = requireReason();
    if (!cleanReason) return;
    if (meta && importFile.size > meta.importMaxMb * 1024 * 1024) {
      setError(`حجم فایل بیشتر از سقف ${meta.importMaxMb} مگابایت است.`);
      return;
    }
    setPreview(null);
    setPreviewJobId(null);
    setUploadPhase("uploading");
    setUploadProgress({ loaded: 0, total: importFile.size, lengthComputable: true });
    const form = new FormData();
    form.append("file", importFile);
    try {
      const result = await apiUploadForm<{ jobId: string; preview: ContentImportPreview }>(
        `/admin/content/exams/import/preview?format=${importFormat}`,
        form,
        {
          headers: reasonHeader(cleanReason),
          onProgress: (progress) => {
            setUploadProgress(progress);
            const pct = uploadPercent(progress.loaded, progress.total, progress.lengthComputable);
            if (pct === 100) setUploadPhase("processing");
          },
        },
      );
      // پس از دریافت پاسخ، پیش‌نمایش آماده است.
      setPreview(result.preview);
      setPreviewJobId(result.jobId);
      await loadJobs();
    } catch (uploadError) {
      setError(errorMessage(uploadError, m.common.error));
    } finally {
      setUploadPhase("idle");
      setUploadProgress(null);
    }
  }

  async function confirmImport() {
    if (!previewJobId) return;
    const cleanReason = requireReason();
    if (!cleanReason) return;
    setConfirming(true);
    try {
      await apiFetch(`/admin/content/exams/import/${previewJobId}/confirm`, {
        method: "POST",
        headers: reasonHeader(cleanReason),
      });
      setNotice(m.contentAdmin.confirmed);
      toast(m.contentAdmin.confirmed, "success");
      setPreview(null);
      setPreviewJobId(null);
      await loadJobs();
    } catch (confirmError) {
      setError(errorMessage(confirmError, m.common.error));
    } finally {
      setConfirming(false);
    }
  }

  async function refreshJob(job: ContentImportJob) {
    try {
      const fresh = await apiFetch<ContentImportJob>(`/admin/content/exams/import/${job.id}`);
      setJobs((current) =>
        current.map((entry) => (entry.id === job.id ? { ...entry, ...fresh, createdAt: fresh.createdAt ?? entry.createdAt } : entry)),
      );
    } catch (refreshError) {
      setError(errorMessage(refreshError, m.common.error));
    }
  }

  async function downloadReport(job: ContentImportJob) {
    try {
      const report = await apiFetch<unknown>(`/admin/content/exams/import/${job.id}/report`);
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `dana-import-report-${job.id}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(errorMessage(downloadError, m.common.error));
    }
  }

  const tabs = useMemo(
    () =>
      [
        { value: "exams" as const, label: m.contentAdmin.tabExams },
        { value: "import" as const, label: m.contentAdmin.tabImport },
        { value: "requests" as const, label: m.contentAdmin.tabRequests },
        { value: "ops" as const, label: m.contentAdmin.tabOps },
      ] satisfies Array<{ value: ContentTab; label: string }>,
    [m.contentAdmin.tabExams, m.contentAdmin.tabImport, m.contentAdmin.tabRequests, m.contentAdmin.tabOps],
  );

  const normalizedExamSearch = examSearch.trim().toLowerCase();
  const filteredExams = normalizedExamSearch
    ? exams.filter((exam) =>
        [exam.nameFa, exam.slug, exam.country, exam.grade, exam.examType]
          .filter(Boolean)
          .some((text) => String(text).toLowerCase().includes(normalizedExamSearch)),
      )
    : exams;

  if (authStage === "checking") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 text-text-muted" role="status">
        <span aria-hidden className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <span className="text-sm">{m.common.loading}</span>
      </div>
    );
  }

  if (authStage !== "member") {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
        <div className="flex justify-center">
          <Logo showTagline />
        </div>
        <Card className="mt-6 p-6 text-center">
          <h1 className="text-lg font-extrabold text-text">{m.contentAdmin.title}</h1>
          <Alert tone="error" className="mt-4">
            {authStage === "denied" ? m.contentAdmin.forbidden : m.auth.adminNote}
          </Alert>
          <Link href="/admin" className={buttonClasses({ className: "mt-4" })}>
            {m.contentAdmin.backToAdmin}
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="relative min-h-dvh overflow-hidden bg-bg">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-app-glow opacity-80" />
      <header className="sticky top-0 z-30 border-b border-border/70 bg-bg/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex items-center gap-3">
            <Logo />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-iris/25 bg-iris-soft px-3 py-0.5 text-[11px] font-semibold text-text">
              <Icon name="shield" size={12} className="text-iris" />
              {m.contentAdmin.title}
            </span>
            {member ? <Badge tone="primary">{m.labels.roles[member.role]}</Badge> : null}
          </div>
          <Link href="/admin" className={buttonClasses({ variant: "ghost", size: "sm" })}>
            <Icon name="arrow" size={14} className="rtl:rotate-180" />
            {m.contentAdmin.backToAdmin}
          </Link>
        </div>
      </header>

      <main className="relative mx-auto w-full max-w-6xl px-4 pb-12 pt-6 sm:px-6">
        <PageHeader icon="book" eyebrow={m.labels.roles[member?.role ?? "admin"]} title={m.contentAdmin.title} description={m.contentAdmin.subtitle} />

        <Reveal y={10}>
          <Card className="relative overflow-hidden">
            <div
              aria-hidden
              className="pointer-events-none absolute -end-16 -top-20 h-40 w-40 rounded-full bg-gold/12 blur-3xl"
            />
            <div className="relative flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-gold-soft text-accent">
                <Icon name="shield" size={17} />
              </span>
              <div className="min-w-0 flex-1">
                <Input
                  label={m.contentAdmin.reason}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder={m.contentAdmin.reasonPlaceholder}
                  maxLength={500}
                />
              </div>
            </div>
          </Card>
        </Reveal>

        <AnimatePresence initial={false}>
          {error ? (
            <motion.div
              key="content-admin-error"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mt-4"
            >
              <Alert tone="error">{error}</Alert>
            </motion.div>
          ) : null}
          {notice ? (
            <motion.div
              key="content-admin-notice"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mt-4"
            >
              <Alert tone="info">{notice}</Alert>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div
          className="no-scrollbar mt-6 flex gap-1.5 overflow-x-auto rounded-[15px] border border-border bg-surface-2/50 p-1.5"
          role="tablist"
          aria-label={m.contentAdmin.title}
        >
          {tabs.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              onClick={() => {
                setTab(item.value);
                setError(null);
                setNotice(null);
              }}
              className={cn(
                "shrink-0 rounded-[11px] border px-3.5 py-2 text-sm transition-all",
                tab === item.value
                  ? "border-primary/40 bg-gradient-to-br from-primary to-iris font-bold text-white shadow-[0_10px_24px_-14px_rgb(var(--primary)/0.8)]"
                  : "border-transparent text-text-muted hover:bg-surface hover:text-text",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === "exams" ? (
          <section className="mt-5 grid gap-4">
            <Input
              type="search"
              value={examSearch}
              onChange={(event) => setExamSearch(event.target.value)}
              placeholder={m.contentAdmin.searchExams}
              aria-label={m.contentAdmin.searchExams}
              className="h-10 text-xs"
            />
            {examsLoading ? (
              <p className="text-sm text-text-muted" role="status">
                {m.common.loading}
              </p>
            ) : filteredExams.length === 0 ? (
              <EmptyState
                icon="book"
                title={normalizedExamSearch ? m.contentAdmin.examsFilteredEmpty : m.contentAdmin.examsEmpty}
              />
            ) : (
              filteredExams.map((exam) => (
                <Card key={exam.id} className="surface-card-hover relative overflow-hidden">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-base">{exam.nameFa}</CardTitle>
                        {exam.deletedAt ? (
                          <Badge tone="danger">{m.contentAdmin.archived}</Badge>
                        ) : exam.isActive ? (
                          <Badge tone="success">{m.contentAdmin.active}</Badge>
                        ) : (
                          <Badge tone="neutral">{m.contentAdmin.inactive}</Badge>
                        )}
                        <Badge tone="neutral">
                          {m.contentAdmin.version}: {formatNumber(exam.version, locale)}
                        </Badge>
                        <Badge tone="neutral">
                          {formatNumber(exam.questionCount, locale)} {m.contentAdmin.questions}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-text-muted" dir="ltr">
                        {exam.slug} · {exam.country ?? "—"} · {exam.grade ?? "—"} · {exam.examType ?? "—"} ·{" "}
                        {exam.durationMinutes} min
                      </p>
                      {exam.archiveReason ? (
                        <p className="mt-1 text-xs text-text-muted">{exam.archiveReason}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!exam.deletedAt ? (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={busyId === exam.id && !editOpen}
                            onClick={() => void openEditor(exam)}
                          >
                            {m.contentAdmin.edit}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyId === exam.id}
                            onClick={() => void requestArchive(exam)}
                          >
                            {m.contentAdmin.requestArchive}
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busyId === exam.id}
                          onClick={() => void restoreExam(exam)}
                        >
                          {m.contentAdmin.restore}
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              ))
            )}
          </section>
        ) : null}

        {tab === "exams" && editing ? (
          <Card className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">
                {m.contentAdmin.edit}: {editing.exam.nameFa}
              </CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditing(null);
                  setEditQuestions([]);
                }}
              >
                {m.contentAdmin.cancel}
              </Button>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <Input
                label={m.contentAdmin.nameFa}
                value={editForm.nameFa}
                onChange={(event) => setEditForm((form) => ({ ...form, nameFa: event.target.value }))}
                maxLength={200}
              />
              <Input
                label={m.contentAdmin.nameEn}
                value={editForm.nameEn}
                onChange={(event) => setEditForm((form) => ({ ...form, nameEn: event.target.value }))}
                maxLength={200}
                dir="ltr"
              />
              <Input
                label={m.contentAdmin.country}
                value={editForm.country}
                onChange={(event) => setEditForm((form) => ({ ...form, country: event.target.value }))}
                maxLength={80}
              />
              <Input
                label={m.contentAdmin.grade}
                value={editForm.grade}
                onChange={(event) => setEditForm((form) => ({ ...form, grade: event.target.value }))}
                maxLength={80}
              />
              <Input
                label={m.contentAdmin.examType}
                value={editForm.examType}
                onChange={(event) => setEditForm((form) => ({ ...form, examType: event.target.value }))}
                maxLength={80}
              />
              <Input
                label={m.contentAdmin.durationMinutes}
                type="number"
                min={5}
                max={600}
                value={String(editForm.durationMinutes)}
                onChange={(event) =>
                  setEditForm((form) => ({ ...form, durationMinutes: Number(event.target.value) || 0 }))
                }
              />
              <div className="md:col-span-2">
                <Input
                  label={m.contentAdmin.topics}
                  value={editForm.topicsText}
                  onChange={(event) => setEditForm((form) => ({ ...form, topicsText: event.target.value }))}
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs text-text-muted" htmlFor="content-edit-description">
                  {m.contentAdmin.description}
                </label>
                <textarea
                  id="content-edit-description"
                  rows={3}
                  value={editForm.description}
                  onChange={(event) => setEditForm((form) => ({ ...form, description: event.target.value }))}
                  className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs text-text-muted" htmlFor="content-edit-instructions">
                  {m.contentAdmin.instructions}
                </label>
                <textarea
                  id="content-edit-instructions"
                  rows={2}
                  value={editForm.instructions}
                  onChange={(event) => setEditForm((form) => ({ ...form, instructions: event.target.value }))}
                  className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={editForm.isActive}
                  onChange={(event) => setEditForm((form) => ({ ...form, isActive: event.target.checked }))}
                />
                {m.contentAdmin.published}
              </label>
            </div>

            <h3 className="mt-5 text-sm font-extrabold text-text">{m.contentAdmin.questionsEditor}</h3>
            <div className="mt-2 grid gap-3">
              {editQuestions.map((question, questionIndex) => (
                <div key={questionIndex} className="rounded-md border border-border p-3">
                  <p className="mb-2 text-xs font-bold text-text-muted">
                    {formatNumber(questionIndex + 1, locale)}
                  </p>
                  <label className="mb-1 block text-xs text-text-muted" htmlFor={`q-prompt-${questionIndex}`}>
                    {m.contentAdmin.questionPrompt}
                  </label>
                  <textarea
                    id={`q-prompt-${questionIndex}`}
                    rows={2}
                    value={question.prompt}
                    onChange={(event) =>
                      setEditQuestions((current) =>
                        current.map((entry, i) =>
                          i === questionIndex ? { ...entry, prompt: event.target.value } : entry,
                        ),
                      )
                    }
                    className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                  />
                  <div className="mt-2 grid gap-3 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-text-muted" htmlFor={`q-options-${questionIndex}`}>
                        {m.contentAdmin.questionOptions}
                      </label>
                      <textarea
                        id={`q-options-${questionIndex}`}
                        rows={4}
                        value={question.optionsText}
                        onChange={(event) =>
                          setEditQuestions((current) =>
                            current.map((entry, i) =>
                              i === questionIndex ? { ...entry, optionsText: event.target.value } : entry,
                            ),
                          )
                        }
                        className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                      />
                    </div>
                    <div className="grid gap-2">
                      <Input
                        label={m.contentAdmin.questionAnswer}
                        type="number"
                        min={0}
                        max={5}
                        value={String(question.answer)}
                        onChange={(event) =>
                          setEditQuestions((current) =>
                            current.map((entry, i) =>
                              i === questionIndex
                                ? { ...entry, answer: Math.max(0, Number.parseInt(event.target.value, 10) || 0) }
                                : entry,
                            ),
                          )
                        }
                      />
                      <div>
                        <label className="mb-1 block text-xs text-text-muted" htmlFor={`q-explanation-${questionIndex}`}>
                          {m.contentAdmin.questionExplanation}
                        </label>
                        <textarea
                          id={`q-explanation-${questionIndex}`}
                          rows={2}
                          value={question.explanation}
                          onChange={(event) =>
                            setEditQuestions((current) =>
                              current.map((entry, i) =>
                                i === questionIndex ? { ...entry, explanation: event.target.value } : entry,
                              ),
                            )
                          }
                          className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button onClick={() => void saveExam()} loading={savingExam} disabled={savingExam}>
                {savingExam ? m.contentAdmin.saving : m.contentAdmin.save}
              </Button>
            </div>

            <div className="mt-5 border-t border-border pt-4">
              <h3 className="text-sm font-extrabold text-text">{m.contentAdmin.versionsTitle}</h3>
              {editing.versions.length === 0 ? (
                <p className="mt-2 text-xs text-text-muted">{m.contentAdmin.versionsEmpty}</p>
              ) : (
                <ul className="mt-2 grid gap-2">
                  {editing.versions.map((version) => (
                    <li
                      key={version.version}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs"
                    >
                      <span className="text-text-muted">
                        v{formatNumber(version.version, locale)} · {version.reason ?? "—"} ·{" "}
                        {formatDate(version.created_at, locale)}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === `version-${version.version}`}
                        onClick={() => void restoreVersion(version.version)}
                      >
                        {m.contentAdmin.restoreVersion}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        ) : null}

        {tab === "import" ? (
          <section className="mt-4 grid gap-4">
            <Card>
              <CardTitle className="text-base">{m.contentAdmin.importTitle}</CardTitle>
              <CardDescription>{m.contentAdmin.importHint}</CardDescription>
              {meta ? (
                <p className="mt-1 text-[11px] text-text-muted">
                  {m.contentAdmin.importFormat}: JSON / Markdown · max {meta.importMaxMb} MB
                </p>
              ) : null}
              <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={fileRef}
                    id="content-import-file"
                    type="file"
                    accept=".json,.md,.markdown,application/json,text/markdown,text/plain"
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      setImportFile(file);
                      if (file) {
                        const lower = file.name.toLowerCase();
                        if (lower.endsWith(".json")) setImportFormat("json");
                        else if (lower.endsWith(".md") || lower.endsWith(".markdown")) setImportFormat("markdown");
                      }
                    }}
                    disabled={uploadPhase !== "idle"}
                    className="sr-only"
                  />
                  <label
                    htmlFor="content-import-file"
                    className={buttonClasses({ variant: "secondary", size: "sm", className: "cursor-pointer" })}
                  >
                    <Icon name="upload" size={15} />
                    {m.contentAdmin.importFile}
                  </label>
                  <span className="min-w-0 truncate text-xs text-text-muted">
                    {importFile ? `${importFile.name} · ${formatBytes(importFile.size, locale)}` : "—"}
                  </span>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-muted" htmlFor="content-import-format">
                    {m.contentAdmin.importFormat}
                  </label>
                  <select
                    id="content-import-format"
                    value={importFormat}
                    onChange={(event) => setImportFormat(event.target.value === "markdown" ? "markdown" : "json")}
                    disabled={uploadPhase !== "idle"}
                    className="h-10 w-full rounded-md border border-border bg-bg px-3 text-sm text-text focus:border-primary focus:outline-none"
                  >
                    <option value="json">JSON</option>
                    <option value="markdown">Markdown</option>
                  </select>
                </div>
              </div>

              {uploadPhase !== "idle" ? (
                <div className="mt-4 flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                    <span id="content-import-progress-label">
                      {uploadPhase === "processing" ? m.contentAdmin.importProcessing : m.contentAdmin.importUploading}
                    </span>
                    <span className="tabular-nums">{uploadText}</span>
                  </div>
                  {meta?.importProgressEnabled !== false ? (
                    <div
                      role="progressbar"
                      aria-labelledby="content-import-progress-label"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      {...(percent !== null ? { "aria-valuenow": percent } : {})}
                      className="h-2.5 overflow-hidden rounded-full bg-primary-soft"
                    >
                      <div
                        className={cn(
                          "h-full rounded-full bg-primary",
                          uploadPhase === "processing"
                            ? "w-full animate-pulse"
                            : percent === null
                              ? "w-1/3 animate-pulse"
                              : "transition-[width] duration-150",
                        )}
                        style={
                          uploadPhase === "processing"
                            ? undefined
                            : percent !== null
                              ? { width: `${percent}%` }
                              : undefined
                        }
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-4">
                <Button
                  onClick={() => void submitImport()}
                  loading={uploadPhase !== "idle"}
                  disabled={!importFile || uploadPhase !== "idle"}
                >
                  {uploadPhase !== "idle" ? m.contentAdmin.importUploading : m.contentAdmin.importStart}
                </Button>
              </div>
            </Card>

            {preview ? (
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base">{m.contentAdmin.previewTitle}</CardTitle>
                  <Badge tone={preview.summary.errors > 0 ? "danger" : "success"}>
                    {fill(m.contentAdmin.previewSummary, {
                      create: formatNumber(preview.summary.create, locale),
                      update: formatNumber(preview.summary.update, locale),
                      errors: formatNumber(preview.summary.errors, locale),
                      questions: formatNumber(preview.summary.totalQuestions, locale),
                    })}
                  </Badge>
                </div>

                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <div>
                    <h3 className="text-xs font-extrabold text-text">{m.contentAdmin.previewCreate}</h3>
                    {preview.create.length === 0 ? (
                      <p className="mt-1 text-xs text-text-muted">{m.contentAdmin.previewEmptyCreate}</p>
                    ) : (
                      <ul className="mt-1 grid gap-1 text-xs text-text-muted">
                        {preview.create.map((row) => (
                          <li key={row.slug}>
                            {row.nameFa} (<span dir="ltr">{row.slug}</span>) · {formatNumber(row.questionCount, locale)}{" "}
                            {m.contentAdmin.questions}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h3 className="text-xs font-extrabold text-text">{m.contentAdmin.previewUpdate}</h3>
                    {preview.update.length === 0 ? (
                      <p className="mt-1 text-xs text-text-muted">{m.contentAdmin.previewEmptyUpdate}</p>
                    ) : (
                      <ul className="mt-1 grid gap-1 text-xs text-text-muted">
                        {preview.update.map((row) => (
                          <li key={row.slug}>
                            {row.nameFa} (<span dir="ltr">{row.slug}</span>) · {row.changes.join("، ")}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {preview.errors.length > 0 ? (
                  <div className="mt-3">
                    <h3 className="text-xs font-extrabold text-danger">{m.contentAdmin.previewErrors}</h3>
                    <ul className="mt-1 grid gap-1 text-xs text-text-muted">
                      {preview.errors.map((issue, index) => (
                        <li key={`${issue.path}-${index}`}>
                          <span dir="ltr">{issue.path}</span>: {issue.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Button
                    onClick={() => void confirmImport()}
                    loading={confirming}
                    disabled={confirming || preview.summary.errors > 0 || preview.summary.create + preview.summary.update === 0}
                  >
                    {confirming ? m.contentAdmin.confirming : m.contentAdmin.confirmImport}
                  </Button>
                  {preview.summary.errors > 0 ? (
                    <span className="text-xs text-danger">{m.contentAdmin.cannotConfirmErrors}</span>
                  ) : null}
                </div>
              </Card>
            ) : null}

            <Card>
              <CardTitle className="text-base">{m.contentAdmin.jobsTitle}</CardTitle>
              {jobs.length === 0 ? (
                <p className="mt-2 text-xs text-text-muted">{m.contentAdmin.jobsEmpty}</p>
              ) : (
                <ul className="mt-3 grid gap-2">
                  {jobs.map((job) => (
                    <li key={job.id} className="rounded-md border border-border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 text-xs">
                          <span className="font-bold text-text">{job.filename ?? job.format}</span>
                          <span className="ms-2 text-text-muted">
                            {formatDate(job.createdAt, locale)} · <span dir="ltr">{job.id.slice(0, 8)}</span>
                          </span>
                        </div>
                        <Badge tone={jobTone[job.status]}>{m.contentAdmin.jobStatus[job.status]}</Badge>
                      </div>
                      {job.previewSummary ? (
                        <p className="mt-1 text-[11px] text-text-muted">
                          {fill(m.contentAdmin.previewSummary, {
                            create: formatNumber(job.previewSummary.create ?? 0, locale),
                            update: formatNumber(job.previewSummary.update ?? 0, locale),
                            errors: formatNumber(job.previewSummary.errors ?? 0, locale),
                            questions: formatNumber(job.previewSummary.totalQuestions ?? 0, locale),
                          })}
                        </p>
                      ) : null}
                      {job.report?.summary ? (
                        <p className="mt-1 text-[11px] text-text-muted">
                          created: {formatNumber(job.report.summary.created, locale)} · updated:{" "}
                          {formatNumber(job.report.summary.updated, locale)} · skipped:{" "}
                          {formatNumber(job.report.summary.skipped, locale)} · failed:{" "}
                          {formatNumber(job.report.summary.failed, locale)} · questions:{" "}
                          {formatNumber(job.report.summary.questions, locale)}
                        </p>
                      ) : null}
                      {job.error ? <p className="mt-1 text-[11px] text-danger">{job.error}</p> : null}
                      <div className="mt-2 flex flex-wrap gap-2">
                        {["preview", "queued", "processing", "failed"].includes(job.status) ? (
                          <Button variant="ghost" size="sm" onClick={() => void refreshJob(job)}>
                            {m.contentAdmin.refreshJob}
                          </Button>
                        ) : null}
                        {job.status === "completed" || job.status === "failed" ? (
                          <Button variant="ghost" size="sm" onClick={() => void downloadReport(job)}>
                            {m.contentAdmin.downloadReport}
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>
        ) : null}

        {tab === "requests" ? (
          <section className="mt-4">
            <Card>
              {requests.length === 0 ? (
                <p className="text-sm text-text-muted">{m.contentAdmin.requestsEmpty}</p>
              ) : (
                <ul className="grid gap-2">
                  {requests.map((request) => (
                    <li
                      key={request.id}
                      className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border p-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-text">{request.name_fa}</p>
                        <p className="mt-1 text-xs text-text-muted" dir="ltr">
                          {request.slug}
                        </p>
                        <p className="mt-1 text-xs leading-6 text-text-muted">{request.reason}</p>
                        <p className="mt-1 text-[11px] text-text-muted">
                          {formatDate(request.created_at, locale)} ·{" "}
                          <span dir="ltr">{request.requested_by.slice(0, 8)}</span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={
                            request.status === "executed"
                              ? "success"
                              : request.status === "pending"
                                ? "warning"
                                : request.status === "rejected"
                                  ? "danger"
                                  : "neutral"
                          }
                        >
                          {m.contentAdmin.requestStatus[request.status]}
                        </Badge>
                        {request.status === "pending" ? (
                          <>
                            <Button
                              size="sm"
                              disabled={busyId === request.id}
                              onClick={() => void decideRequest(request, "approve")}
                            >
                              {m.contentAdmin.approve}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busyId === request.id}
                              onClick={() => void decideRequest(request, "reject")}
                            >
                              {m.contentAdmin.reject}
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>
        ) : null}

        {tab === "ops" ? (
          <section className="mt-4">
            <Card>
              <CardTitle className="text-base">{m.contentAdmin.opsTitle}</CardTitle>
              <CardDescription>{m.contentAdmin.opsHint}</CardDescription>
              {opsDenied ? (
                <Alert tone="error" className="mt-3">
                  {m.contentAdmin.opsUnavailable}
                </Alert>
              ) : !ops ? (
                <p className="mt-3 text-sm text-text-muted" role="status">
                  {m.common.loading}
                </p>
              ) : (
                <div className="mt-4 grid gap-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={ops.status === "ok" ? "success" : "danger"}>{ops.status}</Badge>
                    <span className="text-xs text-text-muted">
                      {m.contentAdmin.opsDb}: {ops.db.ok ? "OK" : "DOWN"} · {m.contentAdmin.opsLatency}:{" "}
                      {formatNumber(Math.round(ops.db.latencyMs), locale)}ms · {m.contentAdmin.opsUptime}:{" "}
                      {formatNumber(Math.round(ops.process.uptimeSeconds / 60), locale)}m
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md border border-border p-3 text-xs leading-7 text-text-muted">
                      <p className="font-bold text-text">{m.contentAdmin.opsArchive}</p>
                      {formatNumber(ops.archive.activeExams, locale)} {m.contentAdmin.opsActiveExams} ·{" "}
                      {formatNumber(ops.archive.archivedExams, locale)} {m.contentAdmin.opsArchivedExams} ·{" "}
                      {formatNumber(ops.archive.pendingArchiveRequests, locale)} {m.contentAdmin.opsPendingRequests}
                    </div>
                    <div className="rounded-md border border-border p-3 text-xs leading-7 text-text-muted">
                      <p className="font-bold text-text">{m.contentAdmin.opsPayments}</p>
                      {formatNumber(ops.payments.pending, locale)} {m.contentAdmin.opsPendingPayments} ·{" "}
                      {formatNumber(ops.payments.activeSubscriptions, locale)} active
                    </div>
                    <div className="rounded-md border border-border p-3 text-xs leading-7 text-text-muted">
                      <p className="font-bold text-text">{m.contentAdmin.opsImports}</p>
                      {formatNumber(ops.imports.pending, locale)} {m.contentAdmin.opsPendingImports} ·{" "}
                      {formatNumber(ops.imports.failed, locale)} {m.contentAdmin.opsFailedImports} ·{" "}
                      {formatNumber(ops.notifications.outboxPending, locale)} {m.contentAdmin.opsOutbox}
                    </div>
                    <div className="rounded-md border border-border p-3 text-xs leading-7 text-text-muted">
                      <p className="font-bold text-text">{m.contentAdmin.opsQueues}</p>
                      <span dir="ltr">{ops.queues.names.join(", ")}</span>
                    </div>
                  </div>
                  <div>
                    <Button variant="ghost" size="sm" onClick={() => void loadOps()}>
                      {m.contentAdmin.refreshJob}
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </section>
        ) : null}
      </main>
    </div>
  );
}
