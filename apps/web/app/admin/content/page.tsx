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
  ContentArchiveRequestListResponse,
  ContentExam,
  ContentExamDetail,
  ContentExamListResponse,
  ContentExamQuestion,
  ContentImportJob,
  ContentImportPreview,
  OpsHealth,
} from "@/lib/types";

const EXAM_PAGE_SIZE = 30;
const REQUEST_PAGE_SIZE = 30;

type ExamStatusFilter = "all" | "active" | "inactive" | "archived";
type RequestStatusFilter = "all" | "pending" | "executed" | "rejected";

function editorSignature(
  form: {
    nameFa: string;
    nameEn: string;
    country: string;
    grade: string;
    examType: string;
    durationMinutes: number;
    description: string;
    instructions: string;
    topicsText: string;
    isActive: boolean;
  },
  questions: QuestionDraft[],
): string {
  return JSON.stringify({ form, questions });
}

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
  const [examStatus, setExamStatus] = useState<ExamStatusFilter>("all");
  const [examTotal, setExamTotal] = useState(0);
  const [examCounts, setExamCounts] = useState<ContentExamListResponse["counts"]>({
    all: 0,
    active: 0,
    inactive: 0,
    archived: 0,
    questions: 0,
  });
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
  const [armed, setArmed] = useState<string | null>(null);
  const [cancelArmed, setCancelArmed] = useState(false);
  const [saveArmed, setSaveArmed] = useState(false);
  const baselineRef = useRef("");

  const [jobs, setJobs] = useState<ContentImportJob[]>([]);
  const [jobDetails, setJobDetails] = useState<string | null>(null);
  const [requests, setRequests] = useState<ContentArchiveRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestStatus, setRequestStatus] = useState<RequestStatusFilter>("all");
  const [requestSearch, setRequestSearch] = useState("");
  const [requestCounts, setRequestCounts] = useState<ContentArchiveRequestListResponse["counts"]>({
    all: 0,
    pending: 0,
    executed: 0,
    rejected: 0,
  });
  const [requestTotal, setRequestTotal] = useState(0);
  const [requestNote, setRequestNote] = useState("");
  const [ops, setOps] = useState<OpsHealth | null>(null);
  const [opsDenied, setOpsDenied] = useState(false);
  const [opsUpdatedAt, setOpsUpdatedAt] = useState<Date | null>(null);
  const [meta, setMeta] = useState<{ importProgressEnabled: boolean; importMaxMb: number } | null>(null);
  const [dropActive, setDropActive] = useState(false);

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

  const fetchExams = useCallback(
    async (offset = 0, append = false) => {
      setExamsLoading(true);
      try {
        const params = new URLSearchParams();
        if (examSearch.trim()) params.set("q", examSearch.trim());
        if (examStatus !== "all") params.set("status", examStatus);
        params.set("limit", String(EXAM_PAGE_SIZE));
        params.set("offset", String(offset));
        const result = await apiFetch<ContentExamListResponse>(`/admin/content/exams?${params.toString()}`);
        setExams((current) =>
          append ? [...current, ...result.items.filter((item) => !current.some((entry) => entry.id === item.id))] : result.items,
        );
        setExamTotal(result.total);
        setExamCounts(result.counts);
      } catch (loadError) {
        setError(errorMessage(loadError, m.contentAdmin.loadError));
      } finally {
        setExamsLoading(false);
      }
    },
    [examSearch, examStatus, m.contentAdmin.loadError],
  );

  const loadJobs = useCallback(async () => {
    try {
      const result = await apiFetch<{ items: ContentImportJob[] }>("/admin/content/exams/import");
      setJobs(result.items);
    } catch {
      // فهرست کارها اختیاری است؛ خطای اصلی در بارگیری امتحانات نمایش داده می‌شود.
    }
  }, []);

  const fetchRequests = useCallback(
    async (offset = 0, append = false) => {
      setRequestsLoading(true);
      try {
        const params = new URLSearchParams();
        if (requestSearch.trim()) params.set("q", requestSearch.trim());
        if (requestStatus !== "all") params.set("status", requestStatus);
        params.set("limit", String(REQUEST_PAGE_SIZE));
        params.set("offset", String(offset));
        const result = await apiFetch<ContentArchiveRequestListResponse>(
          `/admin/content/exams/archive-requests?${params.toString()}`,
        );
        setRequests((current) =>
          append ? [...current, ...result.items.filter((item) => !current.some((entry) => entry.id === item.id))] : result.items,
        );
        setRequestCounts(result.counts);
        setRequestTotal(result.total);
      } catch {
        // ممکن است نقش فعلی مجوز content.read نداشته باشد؛ در تب مربوطه بنر دسترسی نشان داده می‌شود.
      } finally {
        setRequestsLoading(false);
      }
    },
    [requestSearch, requestStatus],
  );

  const loadOps = useCallback(async () => {
    setOpsDenied(false);
    try {
      const result = await apiFetch<OpsHealth>("/admin/ops/health");
      setOps(result);
      setOpsUpdatedAt(new Date());
    } catch (opsError) {
      if (opsError instanceof ApiError && opsError.status === 403) {
        setOpsDenied(true);
        setOps(null);
      }
    }
  }, []);

  useEffect(() => {
    if (authStage !== "member") return;
    void loadJobs();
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
  }, [authStage, loadJobs, loadOps]);

  // جست‌وجو و فیلتر سمت سرور با کمی تأخیر تا هر کلید یک درخواست نسازد.
  useEffect(() => {
    if (authStage !== "member") return;
    const timer = setTimeout(() => void fetchExams(0, false), 300);
    return () => clearTimeout(timer);
  }, [authStage, fetchExams]);

  useEffect(() => {
    if (authStage !== "member") return;
    const timer = setTimeout(() => void fetchRequests(0, false), 300);
    return () => clearTimeout(timer);
  }, [authStage, fetchRequests]);

  // کارهای در صف/پردازش هر چند ثانیه خودکار تازه می‌شوند تا وضعیت کهنه نماند.
  useEffect(() => {
    const active = jobs.filter((job) => job.status === "queued" || job.status === "processing");
    if (active.length === 0) return;
    const timer = setInterval(() => {
      for (const job of active) void refreshJob(job, true);
    }, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs]);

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

  function applyDetail(detail: ContentExamDetail) {
    const drafts = detail.questions.map(questionToDraft);
    const form = {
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
    };
    setEditing(detail);
    setEditQuestions(drafts);
    setEditForm(form);
    baselineRef.current = editorSignature(form, drafts);
    setSaveArmed(false);
    setCancelArmed(false);
  }

  async function openEditor(exam: ContentExam) {
    setBusyId(exam.id);
    setError(null);
    try {
      const detail = await apiFetch<ContentExamDetail>(`/admin/content/exams/${exam.id}`);
      applyDetail(detail);
    } catch (loadError) {
      setError(errorMessage(loadError, m.contentAdmin.loadError));
    } finally {
      setBusyId(null);
    }
  }

  async function refreshEditing(id: string) {
    const detail = await apiFetch<ContentExamDetail>(`/admin/content/exams/${id}`);
    applyDetail(detail);
  }

  const editorDirty = editing !== null && editorSignature(editForm, editQuestions) !== baselineRef.current;

  useEffect(() => {
    if (!editorDirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [editorDirty]);

  function closeEditor() {
    if (editorDirty && !cancelArmed) {
      setCancelArmed(true);
      return;
    }
    setEditing(null);
    setEditQuestions([]);
    setCancelArmed(false);
    setSaveArmed(false);
  }

  function updateQuestion(index: number, patch: Partial<QuestionDraft>) {
    setEditQuestions((current) => current.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  }

  function addQuestion() {
    setEditQuestions((current) => [
      ...current,
      { prompt: "", optionsText: "", answer: 0, explanation: "", difficulty: 2, year: "" },
    ]);
  }

  function removeQuestion(index: number) {
    setEditQuestions((current) => current.filter((_, i) => i !== index));
  }

  function moveQuestion(index: number, direction: -1 | 1) {
    setEditQuestions((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const [item] = next.splice(index, 1);
      if (item) next.splice(target, 0, item);
      return next;
    });
  }

  function questionIssues(question: QuestionDraft): string[] {
    const options = question.optionsText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const issues: string[] = [];
    if (!question.prompt.trim()) issues.push(m.contentAdmin.questionNeedsPrompt);
    if (options.length < 2) issues.push(m.contentAdmin.questionNeedsOptions);
    if (question.answer < 0 || question.answer >= options.length) issues.push(m.contentAdmin.questionAnswerOutOfRange);
    return issues;
  }

  const editIssues = editQuestions.map((question) => questionIssues(question));
  const hasEditIssues = editIssues.some((issues) => issues.length > 0);
  const firstIssueIndex = editIssues.findIndex((issues) => issues.length > 0);
  const changedFieldCount = editing
    ? [
        editForm.nameFa !== editing.exam.nameFa,
        editForm.nameEn !== (editing.exam.nameEn ?? ""),
        editForm.country !== (editing.exam.country ?? ""),
        editForm.grade !== (editing.exam.grade ?? ""),
        editForm.examType !== (editing.exam.examType ?? ""),
        editForm.durationMinutes !== editing.exam.durationMinutes,
        editForm.description !== (editing.exam.description ?? ""),
        editForm.instructions !== (editing.exam.instructions ?? ""),
        editForm.topicsText !== editing.exam.topics.join("، "),
        editForm.isActive !== editing.exam.isActive,
      ].filter(Boolean).length
    : 0;
  const questionDelta = editing ? editQuestions.length - editing.questions.length : 0;

  function requestSave() {
    if (!editing) return;
    if (!requireReason()) return;
    if (hasEditIssues) {
      setError(
        editIssues
          .map((issues, index) =>
            issues.length > 0 ? fill(m.contentAdmin.questionInvalid, { n: index + 1, message: issues[0] ?? "" }) : null,
          )
          .filter(Boolean)
          .join(" · "),
      );
      return;
    }
    if (!editorDirty) {
      setNotice(m.contentAdmin.noChanges);
      return;
    }
    setSaveArmed(true);
  }

  async function saveExam() {
    if (!editing) return;
    const cleanReason = requireReason();
    if (!cleanReason) return;
    if (hasEditIssues) return;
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
      await fetchExams(0, false);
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
      setArmed(null);
      await refreshEditing(editing.exam.id);
      await fetchExams(0, false);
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
      setArmed(null);
      await Promise.all([fetchExams(0, false), fetchRequests(0, false)]);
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
      setArmed(null);
      await fetchExams(0, false);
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
        body: { decision, note: requestNote.trim() || undefined },
      });
      toast(m.contentAdmin.saved, "success");
      setArmed(null);
      setRequestNote("");
      await Promise.all([fetchRequests(0, false), fetchExams(0, false)]);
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

  async function refreshJob(job: ContentImportJob, silent = false) {
    try {
      const fresh = await apiFetch<ContentImportJob>(`/admin/content/exams/import/${job.id}`);
      setJobs((current) =>
        current.map((entry) => (entry.id === job.id ? { ...entry, ...fresh, createdAt: fresh.createdAt ?? entry.createdAt } : entry)),
      );
    } catch (refreshError) {
      if (!silent) setError(errorMessage(refreshError, m.common.error));
    }
  }

  // اجرای فوری کار گیرکرده در صف؛ همان مسیر سرور با audit.
  async function processJob(job: ContentImportJob) {
    const cleanReason = requireReason();
    if (!cleanReason) return;
    setBusyId(job.id);
    try {
      const result = await apiFetch<{ jobId: string; report: ContentImportJob["report"] }>(
        `/admin/content/exams/import/${job.id}/process`,
        { method: "POST", headers: reasonHeader(cleanReason) },
      );
      toast(m.contentAdmin.saved, "success");
      if (result.report) setJobDetails(job.id);
      await loadJobs();
    } catch (processError) {
      setError(errorMessage(processError, m.common.error));
    } finally {
      setBusyId(null);
    }
  }

  function pickFile(file: File | null) {
    setImportFile(file);
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".json")) setImportFormat("json");
    else if (lower.endsWith(".md") || lower.endsWith(".markdown")) setImportFormat("markdown");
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
    <div className="admin-scope relative min-h-dvh overflow-hidden bg-bg">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-app-glow opacity-80" />
      <header className="sticky top-0 z-30 border-b border-border/70 bg-bg/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex items-center gap-3">
            <Logo className="min-h-12" />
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
                "inline-flex min-h-12 shrink-0 items-center rounded-[11px] border px-3.5 py-2 text-sm transition-all sm:min-h-0",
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
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
              <span>
                {fill(m.contentAdmin.examListSummary, {
                  exams: formatNumber(examCounts.all, locale),
                  questions: formatNumber(examCounts.questions, locale),
                })}
              </span>
              {examsLoading ? <span role="status">{m.common.loading}</span> : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { value: "all", label: m.common.all, count: examCounts.all },
                  { value: "active", label: m.contentAdmin.active, count: examCounts.active },
                  { value: "inactive", label: m.contentAdmin.inactive, count: examCounts.inactive },
                  { value: "archived", label: m.contentAdmin.archived, count: examCounts.archived },
                ] satisfies Array<{ value: ExamStatusFilter; label: string; count: number }>
              ).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={examStatus === item.value}
                  onClick={() => setExamStatus(item.value)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-full border px-3.5 py-1 text-xs transition-colors sm:min-h-0 sm:px-3",
                    examStatus === item.value
                      ? "border-primary/40 bg-primary-soft font-bold text-text"
                      : "border-border text-text-muted hover:text-text",
                  )}
                >
                  {item.label} <span className="tabular-nums opacity-70">({formatNumber(item.count, locale)})</span>
                </button>
              ))}
            </div>
            <Input
              type="search"
              value={examSearch}
              onChange={(event) => setExamSearch(event.target.value)}
              placeholder={m.contentAdmin.searchExams}
              aria-label={m.contentAdmin.searchExams}
              className="h-10 text-xs"
            />
            {exams.length === 0 ? (
              examsLoading ? (
                <p className="text-sm text-text-muted" role="status">
                  {m.common.loading}
                </p>
              ) : (
                <EmptyState
                  icon="book"
                  title={examSearch.trim() ? m.contentAdmin.examsFilteredEmpty : m.contentAdmin.examsEmpty}
                />
              )
            ) : (
              exams.map((exam) => (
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
                      <p className="mt-1 text-[11px] text-text-muted">
                        {m.contentAdmin.examUpdatedAt}: {formatDate(exam.updatedAt, locale)}
                      </p>
                      {exam.archiveReason ? <p className="mt-1 text-xs text-text-muted">{exam.archiveReason}</p> : null}
                      {exam.deletedAt ? (
                        <p className="mt-1 text-[11px] text-text-muted">{m.contentAdmin.examArchivedHint}</p>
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
                          {armed === `archive-${exam.id}` ? (
                            <div className="flex w-full flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-warning/5 p-2">
                              <p className="w-full text-[11px] text-text-muted">
                                {fill(m.contentAdmin.archiveConfirm, { name: exam.nameFa })}
                              </p>
                              <Button
                                size="sm"
                                disabled={busyId === exam.id}
                                onClick={() => void requestArchive(exam)}
                              >
                                {m.contentAdmin.archiveConfirmAction}
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => setArmed(null)}>
                                {m.common.cancel}
                              </Button>
                            </div>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busyId === exam.id}
                              onClick={() => setArmed(`archive-${exam.id}`)}
                            >
                              {m.contentAdmin.requestArchive}
                            </Button>
                          )}
                        </>
                      ) : armed === `restore-${exam.id}` ? (
                        <div className="flex w-full flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary-soft/40 p-2">
                          <p className="w-full text-[11px] text-text-muted">
                            {fill(m.contentAdmin.restoreExamConfirm, { name: exam.nameFa })}
                          </p>
                          <Button size="sm" disabled={busyId === exam.id} onClick={() => void restoreExam(exam)}>
                            {m.contentAdmin.restoreExamConfirmAction}
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setArmed(null)}>
                            {m.common.cancel}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busyId === exam.id}
                          onClick={() => setArmed(`restore-${exam.id}`)}
                        >
                          {m.contentAdmin.restore}
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              ))
            )}
            {exams.length > 0 && exams.length < examTotal ? (
              <Button
                variant="secondary"
                size="sm"
                loading={examsLoading}
                onClick={() => void fetchExams(exams.length, true)}
              >
                {m.contentAdmin.loadMore} ·{" "}
                {fill(m.contentAdmin.shownOf, {
                  shown: formatNumber(exams.length, locale),
                  total: formatNumber(examTotal, locale),
                })}
              </Button>
            ) : null}
          </section>
        ) : null}

        {tab === "exams" && editing ? (
          <Card className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">
                  {m.contentAdmin.edit}: {editing.exam.nameFa}
                </CardTitle>
                {editorDirty ? <Badge tone="warning">{m.contentAdmin.unsavedChanges}</Badge> : null}
              </div>
              <Button variant="ghost" size="sm" onClick={closeEditor}>
                {m.contentAdmin.cancel}
              </Button>
            </div>
            {cancelArmed ? (
              <Alert
                tone="warning"
                className="mt-3"
                action={
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setCancelArmed(false)}>
                      {m.contentAdmin.keepEditing}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setCancelArmed(false);
                        setSaveArmed(false);
                        setEditing(null);
                        setEditQuestions([]);
                      }}
                    >
                      {m.contentAdmin.discardConfirm}
                    </Button>
                  </div>
                }
              >
                <strong>{m.contentAdmin.discardTitle}.</strong> {m.contentAdmin.discardBody}
              </Alert>
            ) : null}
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
              {editQuestions.map((question, questionIndex) => {
                const options = question.optionsText
                  .split(/\r?\n/)
                  .map((line) => line.trim())
                  .filter(Boolean);
                const issues = editIssues[questionIndex] ?? [];
                return (
                  <div
                    key={questionIndex}
                    className={cn(
                      "rounded-md border p-3",
                      issues.length > 0 ? "border-danger/50 bg-danger/5" : "border-border",
                    )}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-text-muted">
                        {formatNumber(questionIndex + 1, locale)}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={questionIndex === 0}
                          onClick={() => moveQuestion(questionIndex, -1)}
                        >
                          {m.contentAdmin.moveUp}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={questionIndex === editQuestions.length - 1}
                          onClick={() => moveQuestion(questionIndex, 1)}
                        >
                          {m.contentAdmin.moveDown}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => removeQuestion(questionIndex)}>
                          {m.contentAdmin.removeQuestion}
                        </Button>
                      </div>
                    </div>
                    <label className="mb-1 block text-xs text-text-muted" htmlFor={`q-prompt-${questionIndex}`}>
                      {m.contentAdmin.questionPrompt}
                    </label>
                    <textarea
                      id={`q-prompt-${questionIndex}`}
                      rows={2}
                      value={question.prompt}
                      onChange={(event) => updateQuestion(questionIndex, { prompt: event.target.value })}
                      className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                    />
                    <div className="mt-2 grid gap-3 md:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs text-text-muted" htmlFor={`q-options-${questionIndex}`}>
                          {m.contentAdmin.questionOptions}
                        </label>
                        <textarea
                          id={`q-options-${questionIndex}`}
                          rows={5}
                          value={question.optionsText}
                          onChange={(event) => {
                            const nextOptions = event.target.value;
                            const count = nextOptions
                              .split(/\r?\n/)
                              .map((line) => line.trim())
                              .filter(Boolean).length;
                            updateQuestion(questionIndex, {
                              optionsText: nextOptions,
                              answer: Math.min(question.answer, Math.max(0, count - 1)),
                            });
                          }}
                          className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                        />
                      </div>
                      <div className="grid gap-2">
                        <div>
                          <label className="mb-1 block text-xs text-text-muted" htmlFor={`q-answer-${questionIndex}`}>
                            {m.contentAdmin.answerOption}
                          </label>
                          <select
                            id={`q-answer-${questionIndex}`}
                            value={String(question.answer)}
                            onChange={(event) =>
                              updateQuestion(questionIndex, { answer: Number(event.target.value) || 0 })
                            }
                            className="h-10 w-full rounded-md border border-border bg-bg px-3 text-sm text-text focus:border-primary focus:outline-none"
                          >
                            {options.length === 0 ? <option value="0">—</option> : null}
                            {options.map((option, optionIndex) => (
                              <option key={optionIndex} value={optionIndex}>
                                {formatNumber(optionIndex + 1, locale)}. {option}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            label={m.contentAdmin.questionDifficulty}
                            type="number"
                            min={1}
                            max={5}
                            value={String(question.difficulty)}
                            onChange={(event) =>
                              updateQuestion(questionIndex, {
                                difficulty: Math.min(5, Math.max(1, Number.parseInt(event.target.value, 10) || 1)),
                              })
                            }
                          />
                          <Input
                            label={m.contentAdmin.questionYear}
                            type="number"
                            min={1300}
                            max={2200}
                            value={question.year}
                            onChange={(event) => updateQuestion(questionIndex, { year: event.target.value })}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-text-muted" htmlFor={`q-explanation-${questionIndex}`}>
                            {m.contentAdmin.questionExplanation}
                          </label>
                          <textarea
                            id={`q-explanation-${questionIndex}`}
                            rows={2}
                            value={question.explanation}
                            onChange={(event) => updateQuestion(questionIndex, { explanation: event.target.value })}
                            className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                    {issues.length > 0 ? (
                      <ul className="mt-2 grid gap-1 text-[11px] text-danger">
                        {issues.map((issue, index) => (
                          <li key={index}>{issue}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <div className="mt-3">
              <Button variant="secondary" size="sm" onClick={addQuestion}>
                + {m.contentAdmin.addQuestion}
              </Button>
            </div>

            <div className="mt-4 grid gap-3">
              {saveArmed ? (
                <div className="rounded-md border border-primary/30 bg-primary-soft/30 p-3">
                  <p className="text-sm font-bold text-text">{m.contentAdmin.confirmSaveTitle}</p>
                  <p className="mt-1 text-xs text-text-muted">{m.contentAdmin.confirmSaveBody}</p>
                  <ul className="mt-2 grid gap-1 text-xs text-text-muted">
                    <li>{fill(m.contentAdmin.changedFields, { count: formatNumber(changedFieldCount, locale) })}</li>
                    <li>
                      {fill(m.contentAdmin.questionDelta, {
                        from: formatNumber(editing.questions.length, locale),
                        to: formatNumber(editQuestions.length, locale),
                      })}
                    </li>
                  </ul>
                  <p className="mt-2 text-[11px] text-text-muted">
                    {m.contentAdmin.reason}: {reason.trim() || "—"}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button onClick={() => void saveExam()} loading={savingExam} disabled={savingExam}>
                      {savingExam ? m.contentAdmin.saving : m.contentAdmin.confirmSave}
                    </Button>
                    <Button variant="ghost" disabled={savingExam} onClick={() => setSaveArmed(false)}>
                      {m.common.cancel}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <Button onClick={requestSave} disabled={savingExam || hasEditIssues || !editorDirty}>
                    {m.contentAdmin.save}
                  </Button>
                  {hasEditIssues && firstIssueIndex >= 0 ? (
                    <span className="text-xs text-danger">
                      {fill(m.contentAdmin.questionInvalid, {
                        n: formatNumber(firstIssueIndex + 1, locale),
                        message: editIssues[firstIssueIndex]?.[0] ?? "",
                      })}
                    </span>
                  ) : null}
                </div>
              )}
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
                        {version.created_by_name
                          ? ` · ${m.contentAdmin.versionsAuthor} ${version.created_by_name}`
                          : ""}
                      </span>
                      {armed === `version-${version.version}` ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] text-text-muted">
                            {fill(m.contentAdmin.restoreVersionConfirm, {
                              version: formatNumber(version.version, locale),
                            })}
                          </span>
                          <Button
                            size="sm"
                            disabled={busyId === `version-${version.version}`}
                            onClick={() => void restoreVersion(version.version)}
                          >
                            {fill(m.contentAdmin.restoreVersionArmed, {
                              version: formatNumber(version.version, locale),
                            })}
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setArmed(null)}>
                            {m.common.cancel}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyId === `version-${version.version}`}
                          onClick={() => setArmed(`version-${version.version}`)}
                        >
                          {m.contentAdmin.restoreVersion}
                        </Button>
                      )}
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
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  if (uploadPhase === "idle") setDropActive(true);
                }}
                onDragLeave={() => setDropActive(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDropActive(false);
                  if (uploadPhase !== "idle") return;
                  pickFile(event.dataTransfer.files?.[0] ?? null);
                }}
                className={cn(
                  "mt-4 rounded-lg border border-dashed p-3 transition-colors",
                  dropActive ? "border-primary bg-primary-soft/40" : "border-border",
                )}
              >
                <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      ref={fileRef}
                      id="content-import-file"
                      type="file"
                      accept=".json,.md,.markdown,application/json,text/markdown,text/plain"
                      onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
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
                      {importFile
                        ? `${importFile.name} · ${formatBytes(importFile.size, locale)}`
                        : m.contentAdmin.importDrop}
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
                {dropActive ? (
                  <p className="mt-2 text-center text-xs font-bold text-text">{m.contentAdmin.importDropActive}</p>
                ) : null}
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
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {["preview", "queued", "processing", "failed"].includes(job.status) ? (
                          <Button variant="ghost" size="sm" onClick={() => void refreshJob(job)}>
                            {m.contentAdmin.refreshJob}
                          </Button>
                        ) : null}
                        {job.status === "queued" || job.status === "processing" ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            loading={busyId === job.id}
                            disabled={busyId === job.id}
                            onClick={() => void processJob(job)}
                          >
                            {m.contentAdmin.processNow}
                          </Button>
                        ) : null}
                        {job.status === "completed" || job.status === "failed" ? (
                          <Button variant="ghost" size="sm" onClick={() => void downloadReport(job)}>
                            {m.contentAdmin.downloadReport}
                          </Button>
                        ) : null}
                        {job.report?.rows?.length || job.report?.errors?.length ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setJobDetails(jobDetails === job.id ? null : job.id)}
                          >
                            {jobDetails === job.id ? m.contentAdmin.jobHideDetails : m.contentAdmin.jobDetails}
                          </Button>
                        ) : null}
                      </div>
                      {job.status === "queued" || job.status === "processing" ? (
                        <p className="mt-1 text-[11px] text-text-muted">{m.contentAdmin.processHint}</p>
                      ) : null}
                      {jobDetails === job.id ? (
                        <div className="mt-2 grid gap-2 rounded-md bg-surface-2/40 p-2 text-[11px] text-text-muted">
                          {job.report?.rows?.length ? (
                            <div>
                              <p className="font-bold text-text">{m.contentAdmin.jobRows}</p>
                              <ul className="mt-1 grid gap-1">
                                {job.report.rows.map((row, index) => (
                                  <li key={`${row.slug}-${index}`} className="flex flex-wrap gap-2">
                                    <span dir="ltr" className="font-semibold text-text">
                                      {row.slug}
                                    </span>
                                    <span>{row.status}</span>
                                    {row.questionCount !== undefined ? (
                                      <span>
                                        {formatNumber(row.questionCount, locale)} {m.contentAdmin.questions}
                                      </span>
                                    ) : null}
                                    {row.message ? <span className="text-danger">{row.message}</span> : null}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                          {job.report?.errors?.length ? (
                            <div>
                              <p className="font-bold text-danger">{m.contentAdmin.jobErrors}</p>
                              <ul className="mt-1 grid gap-1">
                                {job.report.errors.map((issue, index) => (
                                  <li key={`${issue.path}-${index}`}>
                                    <span dir="ltr">{issue.path}</span>: {issue.message}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>
        ) : null}

        {tab === "requests" ? (
          <section className="mt-4 grid gap-4">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { value: "all", label: m.common.all, count: requestCounts.all },
                  { value: "pending", label: m.contentAdmin.requestStatus.pending, count: requestCounts.pending },
                  { value: "executed", label: m.contentAdmin.requestStatus.executed, count: requestCounts.executed },
                  { value: "rejected", label: m.contentAdmin.requestStatus.rejected, count: requestCounts.rejected },
                ] satisfies Array<{ value: RequestStatusFilter; label: string; count: number }>
              ).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={requestStatus === item.value}
                  onClick={() => setRequestStatus(item.value)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-full border px-3.5 py-1 text-xs transition-colors sm:min-h-0 sm:px-3",
                    requestStatus === item.value
                      ? "border-primary/40 bg-primary-soft font-bold text-text"
                      : "border-border text-text-muted hover:text-text",
                  )}
                >
                  {item.label} <span className="tabular-nums opacity-70">({formatNumber(item.count, locale)})</span>
                </button>
              ))}
            </div>
            <Input
              type="search"
              value={requestSearch}
              onChange={(event) => setRequestSearch(event.target.value)}
              placeholder={m.contentAdmin.requestSearch}
              aria-label={m.contentAdmin.requestSearch}
              className="h-10 text-xs"
            />
            <Card>
              {requestsLoading && requests.length === 0 ? (
                <p className="text-sm text-text-muted" role="status">
                  {m.common.loading}
                </p>
              ) : requests.length === 0 ? (
                <p className="text-sm text-text-muted">
                  {requestSearch.trim() ? m.contentAdmin.examsFilteredEmpty : m.contentAdmin.requestsEmpty}
                </p>
              ) : (
                <ul className="grid gap-2">
                  {requests.map((request) => {
                    const approveKey = `request-${request.id}-approve`;
                    const rejectKey = `request-${request.id}-reject`;
                    return (
                      <li key={request.id} className="rounded-md border border-border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-text">{request.name_fa}</p>
                            <p className="mt-1 text-xs text-text-muted" dir="ltr">
                              {request.slug}
                            </p>
                            <p className="mt-1 text-xs leading-6 text-text-muted">{request.reason}</p>
                            <p className="mt-1 text-[11px] text-text-muted">
                              {m.contentAdmin.requestedBy}:{" "}
                              {request.requested_by_name ?? (
                                <span dir="ltr">{request.requested_by.slice(0, 8)}</span>
                              )}
                              {request.requested_by_phone ? ` · ${request.requested_by_phone}` : ""} ·{" "}
                              {formatDate(request.created_at, locale)}
                            </p>
                            {request.decided_at ? (
                              <p className="mt-1 text-[11px] text-text-muted">
                                {m.contentAdmin.decisionBy}:{" "}
                                {request.decided_by_name ?? (
                                  <span dir="ltr">{request.decided_by?.slice(0, 8) ?? "—"}</span>
                                )}{" "}
                                · {m.contentAdmin.decisionAt}: {formatDate(request.decided_at, locale)}
                              </p>
                            ) : null}
                          </div>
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
                        </div>
                        {request.status === "pending" ? (
                          armed === approveKey || armed === rejectKey ? (
                            <div className="mt-3 grid gap-2 rounded-md border border-primary/30 bg-primary-soft/30 p-3">
                              <p className="text-xs text-text-muted">
                                {fill(
                                  armed === approveKey
                                    ? m.contentAdmin.requestApproveConfirm
                                    : m.contentAdmin.requestRejectConfirm,
                                  { name: request.name_fa },
                                )}
                              </p>
                              <Input
                                label={m.contentAdmin.requestDecisionNote}
                                value={requestNote}
                                onChange={(event) => setRequestNote(event.target.value)}
                                maxLength={1000}
                              />
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  size="sm"
                                  disabled={busyId === request.id}
                                  onClick={() =>
                                    void decideRequest(request, armed === approveKey ? "approve" : "reject")
                                  }
                                >
                                  {armed === approveKey
                                    ? m.contentAdmin.requestApproveAction
                                    : m.contentAdmin.requestRejectAction}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setArmed(null);
                                    setRequestNote("");
                                  }}
                                >
                                  {m.common.cancel}
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-3 flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                disabled={busyId === request.id}
                                onClick={() => {
                                  setArmed(approveKey);
                                  setRequestNote("");
                                }}
                              >
                                {m.contentAdmin.approve}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyId === request.id}
                                onClick={() => {
                                  setArmed(rejectKey);
                                  setRequestNote("");
                                }}
                              >
                                {m.contentAdmin.reject}
                              </Button>
                            </div>
                          )
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
            {requests.length > 0 && requests.length < requestTotal ? (
              <Button
                variant="secondary"
                size="sm"
                loading={requestsLoading}
                onClick={() => void fetchRequests(requests.length, true)}
              >
                {m.contentAdmin.loadMore} ·{" "}
                {fill(m.contentAdmin.shownOf, {
                  shown: formatNumber(requests.length, locale),
                  total: formatNumber(requestTotal, locale),
                })}
              </Button>
            ) : null}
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
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={() => void loadOps()}>
                      {m.contentAdmin.refresh}
                    </Button>
                    {opsUpdatedAt ? (
                      <span className="text-[11px] text-text-muted">
                        {m.contentAdmin.opsUpdatedAt}:{" "}
                        {new Intl.DateTimeFormat(locale === "fa" ? "fa-IR" : "en-US", {
                          dateStyle: "short",
                          timeStyle: "medium",
                        }).format(opsUpdatedAt)}
                      </span>
                    ) : null}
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
