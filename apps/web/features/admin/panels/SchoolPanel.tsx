"use client";

import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { SchoolImage } from "@/components/school/SchoolImage";
import { apiFetch, apiFetchBlob, encodeHeaderValue } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/format";
import { useMessages } from "@/lib/locale-context";
import { periodForGradeSchool } from "@/lib/school-types";
import type { SchoolBook } from "@/lib/school-types";

interface AdminBook extends SchoolBook {
  isActive?: boolean;
}

interface AdminSchoolOverview {
  counts: {
    books_total: number;
    draft: number;
    published: number;
    archived: number;
    inactive_books: number;
    chapters: number;
    lessons: number;
    chunks: number;
    embedded_chunks: number;
    selected_learners: number;
    assets_count: number;
    pending_imports: number;
  };
  storage: {
    assetsCount: number;
    assetBytes: number;
    tempImportBytes: number;
    storageUsedBytes: number;
    quotaBytes: number;
    quotaPercent: number;
    nearQuota: boolean;
    estimated: {
      contentBytes: number;
      chunksBytes: number;
      versionsBytes: number;
      embeddingBytes: number;
    };
    note: string;
  };
  recentAudit: Array<{
    id: string;
    actor_id: string | null;
    action: string;
    entity_id: string | null;
    diff: unknown;
    created_at: string;
    actor_name: string | null;
  }>;
}

interface AdminLessonAsset {
  id: string;
  originalPath: string;
  linkPath: string;
  alt: string;
  caption: string;
  page: number | null;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  sha256: string;
  contentUrl: string;
}

interface AdminLesson {
  id: string;
  chapterId: string;
  title: string;
  orderIndex: number;
  content: string;
  page: number | null;
  archivedAt: string | null;
  isActive: boolean;
  chunkCount: number;
  embeddedCount: number;
  assets: AdminLessonAsset[];
}

interface AdminChapter {
  id: string;
  title: string;
  orderIndex: number;
  archivedAt: string | null;
  isActive: boolean;
  lessons: AdminLesson[];
}

interface AdminVersion {
  version: number;
  reason: string;
  createdAt: string | null;
  createdByName: string | null;
  protected: boolean;
  source: string | null;
  sizeBytes: number;
}

interface AdminSchoolDetail {
  book: AdminBook;
  chapters: AdminChapter[];
  versions: AdminVersion[];
}

interface AdminLessonView {
  lesson: {
    id: string;
    bookId: string;
    chapterId: string;
    chapterTitle: string;
    title: string;
    content: string;
    page: number | null;
    orderIndex: number;
    isActive: boolean;
  };
  assets: AdminLessonAsset[];
}

interface ImportPreview {
  format: string;
  contentFile: string | null;
  contentCandidates: string[];
  needsContentSelection: boolean;
  metadata: {
    title: string | null;
    gradeLevel: string | null;
    educationPeriod: string | null;
    subject: string | null;
    kind: string | null;
    studyBranch: string | null;
    studyField: string | null;
    edition: string | null;
    author: string | null;
    publisher: string | null;
    sourceLabel: string;
    sourceUrl: string | null;
    licenseNote: string;
    description: string;
    source: string;
  };
  stats: {
    chapters: number;
    lessons: number;
    images: number;
    validImages: number;
    files: number;
    contentBytes: number;
    sourceBytes: number;
    sourceSha256: string;
    contentHash: string;
  };
  outline: Array<{
    title: string;
    lessons: Array<{
      title: string;
      contentPreview: string;
      contentLength: number;
      page: number | null;
      images: Array<{ path: string; alt: string; status: string }>;
    }>;
  }>;
  images: Array<{
    path: string;
    mime: string;
    bytes: number;
    width: number;
    height: number;
    sha256: string;
    status: string;
  }>;
  missingImages: Array<{ path: string; lessonTitle: string }>;
  externalImages: Array<{ path: string; lessonTitle: string }>;
  unusedFiles: string[];
  errors: Array<{ code: string; message: string; path?: string }>;
  warnings: Array<{ code: string; message: string; path?: string }>;
  duplicate: {
    job: { id: string; status: string; createdAt: string | null; bookId: string | null } | null;
    contentJob: { id: string; status: string; createdAt: string | null } | null;
    existingBooks: Array<{ id: string; title: string; status: string; version: number; edition: string }>;
  };
  diff: {
    bookId: string;
    chaptersAdded: number;
    chaptersRemoved: number;
    chaptersChanged: number;
    chaptersUnchanged: number;
    lessonsAdded: number;
    lessonsRemoved: number;
    lessonsChanged: number;
    lessonsUnchanged: number;
    imagesAdded: number;
    imagesUnchanged: number;
    imagesRemoved: number;
    details: {
      addedLessons: string[];
      changedLessons: string[];
      removedLessons: string[];
    };
  } | null;
}

interface ImportJob {
  id: string;
  bookId: string | null;
  targetMode: "new_book" | "replace";
  status: string;
  filename: string;
  format: string;
  sourceBytes: number;
  metadata: Record<string, unknown>;
  preview: ImportPreview | null;
  report: Record<string, unknown> | null;
  progress: Record<string, unknown>;
  error: string | null;
  reason: string | null;
  cancelRequested: boolean;
  cleanupStatus: string;
  createdAt: string | null;
  updatedAt: string | null;
  confirmedAt: string | null;
  completedAt: string | null;
}

interface VersionCompareResult {
  from: number;
  to: number;
  metadataChanges: Array<{ field: string; before: unknown; after: unknown }>;
  chapters: { added: string[]; removed: string[] };
  lessons: { added: string[]; removed: string[]; changed: string[]; unchanged: number };
  assets: { added: number; removed: number };
}

interface QaResult {
  bookId: string;
  bookTitle: string;
  edition: string;
  question: string;
  sources: Array<{
    index: number;
    chunkId: string;
    chapterTitle: string;
    lessonTitle: string;
    page: number | null;
    content: string;
    images: Array<{ assetId: string; contentUrl: string; alt: string; caption: string }>;
  }>;
  answer: string | null;
  notFound: boolean;
  note: string;
}

interface BookUsage {
  evidence_events: number;
  selected_learners: number;
  quizzes: number;
  chat_threads: number;
  mastered_lessons: number;
  progress_learners: number;
}

const GRADES = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

const selectClass =
  "h-10 w-full rounded-[11px] border border-border bg-surface-2/45 px-3 text-xs text-text focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12";

const statusTone: Record<string, BadgeTone> = {
  draft: "warning",
  published: "success",
  archived: "neutral",
};

const importStatusLabel: Record<string, string> = {
  uploaded: "بارگذاری‌شده",
  validating: "اعتبارسنجی",
  preview_ready: "پیش‌نمایش آماده",
  awaiting_approval: "در انتظار تأیید",
  queued: "در صف",
  processing: "در حال پردازش",
  activating: "در حال فعال‌سازی",
  completed: "تکمیل‌شده",
  failed: "ناموفق",
  cancelled: "لغوشده",
  cleanup_pending: "در انتظار پاک‌سازی",
};

const importStatusTone: Record<string, BadgeTone> = {
  preview_ready: "primary",
  awaiting_approval: "warning",
  queued: "primary",
  processing: "primary",
  activating: "primary",
  completed: "success",
  failed: "danger",
  cancelled: "neutral",
};

function isJobActive(status: string): boolean {
  return ["queued", "processing", "activating"].includes(status);
}

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function statusLabel(status: string): string {
  return importStatusLabel[status] ?? status;
}

function progressPercent(progress: Record<string, unknown>): number | null {
  const value = progress.percent;
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.min(100, Math.round(value)));
  return null;
}

function progressStage(progress: Record<string, unknown>): string | null {
  const value = progress.stage;
  return typeof value === "string" ? value : null;
}

interface ImportMetaDraft {
  title: string;
  author: string;
  publisher: string;
  subject: string;
  kind: string;
  gradeLevel: string;
  studyBranch: string;
  studyField: string;
  edition: string;
  sourceLabel: string;
  sourceUrl: string;
  licenseNote: string;
  description: string;
}

function metaDraftFrom(job: ImportJob): ImportMetaDraft {
  const meta = job.preview?.metadata;
  return {
    title: meta?.title ?? "",
    author: meta?.author ?? "",
    publisher: meta?.publisher ?? "",
    subject: meta?.subject ?? "",
    kind: meta?.kind ?? "supplementary",
    gradeLevel: meta?.gradeLevel ?? "10",
    studyBranch: meta?.studyBranch ?? "",
    studyField: meta?.studyField ?? "",
    edition: meta?.edition ?? "1",
    sourceLabel: meta?.sourceLabel ?? "",
    sourceUrl: meta?.sourceUrl ?? "",
    licenseNote: meta?.licenseNote ?? "",
    description: meta?.description ?? "",
  };
}

export function SchoolPanel() {
  const m = useMessages();
  const t = m.school;
  const { toast } = useToast();
  const [overview, setOverview] = useState<AdminSchoolOverview | null>(null);
  const [books, setBooks] = useState<AdminBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [gradeLevel, setGradeLevel] = useState("all");
  const [educationPeriod, setEducationPeriod] = useState("all");
  const [studyBranch, setStudyBranch] = useState("all");
  const [active, setActive] = useState("all");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminSchoolDetail | null>(null);
  const [usage, setUsage] = useState<BookUsage | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [newBook, setNewBook] = useState({
    title: "",
    author: "",
    publisher: "",
    subject: "",
    kind: "supplementary",
    gradeLevel: "10",
    edition: "1",
    sourceLabel: "",
    sourceUrl: "",
    licenseNote: "",
    description: "",
  });

  const [bookDraft, setBookDraft] = useState({
    title: "",
    author: "",
    publisher: "",
    subject: "",
    kind: "supplementary",
    gradeLevel: "10",
    edition: "1",
    sourceLabel: "",
    sourceUrl: "",
    licenseNote: "",
    description: "",
  });
  const [chapterTitle, setChapterTitle] = useState("");
  const [lessonDraft, setLessonDraft] = useState({ chapterId: "", title: "", content: "" });
  const [editingLesson, setEditingLesson] = useState<{ id: string; title: string; content: string } | null>(null);

  const [view, setView] = useState<AdminLessonView | null>(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [viewLessonId, setViewLessonId] = useState<string | null>(null);
  const [assetEdits, setAssetEdits] = useState<Record<string, { alt: string; caption: string; page: string }>>({});
  const [assetUpload, setAssetUpload] = useState({ alt: "", caption: "", page: "", file: null as File | null });
  const assetInputRef = useRef<HTMLInputElement | null>(null);

  const [compareFrom, setCompareFrom] = useState("");
  const [compareTo, setCompareTo] = useState("");
  const [compareResult, setCompareResult] = useState<VersionCompareResult | null>(null);
  const [compareBusy, setCompareBusy] = useState(false);
  const [keepCount, setKeepCount] = useState("10");
  const [exportBusy, setExportBusy] = useState(false);

  const [qaChapterId, setQaChapterId] = useState("");
  const [qaLessonId, setQaLessonId] = useState("");
  const [qaQuestion, setQaQuestion] = useState("");
  const [qaBusy, setQaBusy] = useState(false);
  const [qaResult, setQaResult] = useState<QaResult | null>(null);

  function headers(extra: Record<string, string> = {}): Record<string, string> {
    return { "X-Admin-Reason": encodeHeaderValue(reason.trim()), ...extra };
  }

  function requireReason(): boolean {
    if (reason.trim().length < 5) {
      setError(t.adminReason);
      return false;
    }
    return true;
  }

  async function loadList() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ status, limit: "100" });
      if (query.trim()) params.set("q", query.trim());
      if (gradeLevel !== "all") params.set("gradeLevel", gradeLevel);
      if (educationPeriod !== "all") params.set("educationPeriod", educationPeriod);
      if (studyBranch !== "all") params.set("studyBranch", studyBranch);
      if (active !== "all") params.set("active", active);
      if (subjectFilter.trim()) params.set("subject", subjectFilter.trim());
      const [ov, list] = await Promise.all([
        apiFetch<AdminSchoolOverview>("/admin/school/overview"),
        apiFetch<{ items: AdminBook[] }>(`/admin/school/books?${params.toString()}`),
      ]);
      setOverview(ov);
      setBooks(list.items);
    } catch (loadError) {
      setError(errorMessage(loadError, m.common.error));
    } finally {
      setLoading(false);
    }
  }

  async function loadView(bookId: string, lessonId: string) {
    setViewLoading(true);
    try {
      const data = await apiFetch<AdminLessonView>(`/admin/school/books/${bookId}/lessons/${lessonId}/view`);
      setView(data);
      const edits: Record<string, { alt: string; caption: string; page: string }> = {};
      for (const asset of data.assets) {
        edits[asset.id] = { alt: asset.alt, caption: asset.caption, page: asset.page === null ? "" : String(asset.page) };
      }
      setAssetEdits(edits);
    } catch (viewError) {
      setError(errorMessage(viewError, m.common.error));
    } finally {
      setViewLoading(false);
    }
  }

  async function loadDetail(id: string) {
    setDetailLoading(true);
    setError(null);
    try {
      const [data, usageData] = await Promise.all([
        apiFetch<AdminSchoolDetail>(`/admin/school/books/${id}`),
        apiFetch<{ usage: BookUsage }>(`/admin/school/books/${id}/usage`).catch(() => null),
      ]);
      setDetail(data);
      setUsage(usageData?.usage ?? null);
      setCompareResult(null);
      setQaResult(null);
      const b = data.book;
      setBookDraft({
        title: b.title,
        author: b.author ?? "",
        publisher: b.publisher ?? "",
        subject: b.subject,
        kind: b.kind,
        gradeLevel: b.gradeLevel,
        edition: b.edition,
        sourceLabel: b.sourceLabel,
        sourceUrl: b.sourceUrl ?? "",
        licenseNote: b.licenseNote,
        description: b.description,
      });
      setLessonDraft((current) => ({
        ...current,
        chapterId: current.chapterId || data.chapters[0]?.id || "",
      }));
      const versions = data.versions;
      if (versions.length >= 2) {
        setCompareTo(String(versions[0]!.version));
        setCompareFrom(String(versions[1]!.version));
      } else if (versions.length === 1) {
        setCompareFrom(String(versions[0]!.version));
        setCompareTo(String(versions[0]!.version));
      }
    } catch (detailError) {
      setError(errorMessage(detailError, m.common.error));
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, gradeLevel, educationPeriod, studyBranch, active]);

  async function selectBook(id: string) {
    setSelectedId(id);
    setEditingLesson(null);
    setView(null);
    setViewLessonId(null);
    await loadDetail(id);
  }

  async function createBook() {
    if (!requireReason()) return;
    if (newBook.title.trim().length < 2) {
      setError(t.adminTitle);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const grade = newBook.gradeLevel;
      const created = await apiFetch<{ book: AdminBook }>("/admin/school/books", {
        method: "POST",
        headers: headers(),
        body: {
          title: newBook.title.trim(),
          author: newBook.author.trim() || null,
          publisher: newBook.publisher.trim() || null,
          subject: newBook.subject.trim(),
          kind: newBook.kind,
          educationPeriod: periodForGradeSchool(grade),
          gradeLevel: grade,
          edition: newBook.edition.trim() || "1",
          sourceLabel: newBook.sourceLabel.trim(),
          sourceUrl: newBook.sourceUrl.trim() || null,
          licenseNote: newBook.licenseNote.trim(),
          description: newBook.description.trim(),
        },
      });
      toast(t.adminUpdated, "success");
      setShowCreate(false);
      setNewBook({ ...newBook, title: "", author: "", publisher: "", subject: "", sourceLabel: "", sourceUrl: "", licenseNote: "", description: "" });
      await loadList();
      await selectBook(created.book.id);
    } catch (createError) {
      setError(errorMessage(createError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function saveBook() {
    if (!selectedId || !requireReason()) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/books/${selectedId}`, {
        method: "PATCH",
        headers: headers(),
        body: {
          title: bookDraft.title.trim(),
          author: bookDraft.author.trim() || null,
          publisher: bookDraft.publisher.trim() || null,
          subject: bookDraft.subject.trim(),
          kind: bookDraft.kind,
          gradeLevel: bookDraft.gradeLevel,
          educationPeriod: periodForGradeSchool(bookDraft.gradeLevel),
          edition: bookDraft.edition.trim() || "1",
          sourceLabel: bookDraft.sourceLabel.trim(),
          sourceUrl: bookDraft.sourceUrl.trim() || null,
          licenseNote: bookDraft.licenseNote.trim(),
          description: bookDraft.description.trim(),
        },
      });
      toast(t.adminUpdated, "success");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (saveError) {
      setError(errorMessage(saveError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function bookAction(action: "publish" | "archive" | "restore") {
    if (!selectedId || !requireReason()) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/books/${selectedId}/${action}`, {
        method: "POST",
        headers: headers(),
        body: { reason: reason.trim() },
      });
      toast(t.adminUpdated, "success");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (actionError) {
      setError(errorMessage(actionError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function deleteBook() {
    if (!selectedId || !requireReason()) return;
    if (!window.confirm(t.adminDeleteConfirm)) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/books/${selectedId}`, {
        method: "DELETE",
        headers: headers(),
        body: { reason: reason.trim() },
      });
      toast(t.adminUpdated, "success");
      setSelectedId(null);
      setDetail(null);
      setUsage(null);
      setView(null);
      setViewLessonId(null);
      await loadList();
    } catch (deleteError) {
      setError(errorMessage(deleteError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function deleteChapter(chapterId: string) {
    if (!selectedId || !requireReason()) return;
    if (!window.confirm(t.adminDeleteConfirm)) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/chapters/${chapterId}`, {
        method: "DELETE",
        headers: headers(),
      });
      toast(t.adminUpdated, "success");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (deleteError) {
      setError(errorMessage(deleteError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function deleteLesson(lessonId: string) {
    if (!selectedId || !requireReason()) return;
    if (!window.confirm(t.adminDeleteConfirm)) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/lessons/${lessonId}`, {
        method: "DELETE",
        headers: headers(),
      });
      toast(t.adminUpdated, "success");
      if (editingLesson?.id === lessonId) setEditingLesson(null);
      if (viewLessonId === lessonId) {
        setViewLessonId(null);
        setView(null);
      }
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (deleteError) {
      setError(errorMessage(deleteError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function setAvailability(
    type: "book" | "chapter" | "lesson",
    id: string,
    isActive: boolean,
    reloadView = false,
  ) {
    if (!requireReason()) return;
    setBusy(true);
    setError(null);
    try {
      const path =
        type === "book"
          ? `/admin/school/books/${id}/availability`
          : type === "chapter"
            ? `/admin/school/chapters/${id}/availability`
            : `/admin/school/lessons/${id}/availability`;
      await apiFetch(path, {
        method: "POST",
        headers: headers(),
        body: { isActive, reason: reason.trim() },
      });
      toast(t.adminUpdated, "success");
      await loadList();
      if (selectedId) {
        await loadDetail(selectedId);
        if (reloadView && selectedId && viewLessonId) await loadView(selectedId, viewLessonId);
      }
    } catch (availabilityError) {
      setError(errorMessage(availabilityError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function addChapter() {
    if (!selectedId || !requireReason()) return;
    if (chapterTitle.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/books/${selectedId}/chapters`, {
        method: "POST",
        headers: headers(),
        body: { title: chapterTitle.trim() },
      });
      setChapterTitle("");
      toast(t.adminUpdated, "success");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (chapterError) {
      setError(errorMessage(chapterError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function addLesson() {
    if (!selectedId || !requireReason()) return;
    if (!lessonDraft.chapterId || lessonDraft.title.trim().length < 2 || lessonDraft.content.trim().length < 1) {
      setError(t.adminContent);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/books/${selectedId}/lessons`, {
        method: "POST",
        headers: headers(),
        body: {
          chapterId: lessonDraft.chapterId,
          title: lessonDraft.title.trim(),
          content: lessonDraft.content.trim(),
        },
      });
      setLessonDraft({ ...lessonDraft, title: "", content: "" });
      toast(t.adminUpdated, "success");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (lessonError) {
      setError(errorMessage(lessonError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function saveLesson() {
    if (!selectedId || !editingLesson || !requireReason()) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/books/${selectedId}/lessons/${editingLesson.id}`, {
        method: "PATCH",
        headers: headers(),
        body: { title: editingLesson.title.trim(), content: editingLesson.content.trim() },
      });
      setEditingLesson(null);
      toast(t.adminUpdated, "success");
      await Promise.all([loadList(), loadDetail(selectedId)]);
      if (viewLessonId === editingLesson.id) await loadView(selectedId, editingLesson.id);
    } catch (lessonError) {
      setError(errorMessage(lessonError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleLessonView(lessonId: string) {
    if (!selectedId) return;
    if (viewLessonId === lessonId) {
      setViewLessonId(null);
      setView(null);
      return;
    }
    setViewLessonId(lessonId);
    setView(null);
    setAssetUpload({ alt: "", caption: "", page: "", file: null });
    if (assetInputRef.current) assetInputRef.current.value = "";
    await loadView(selectedId, lessonId);
  }

  async function uploadAsset(lessonId: string) {
    if (!selectedId || !requireReason()) return;
    if (!assetUpload.file) {
      setError(t.adminAssetAltRequired);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (assetUpload.alt.trim()) params.set("alt", assetUpload.alt.trim());
      if (assetUpload.caption.trim()) params.set("caption", assetUpload.caption.trim());
      if (assetUpload.page.trim()) params.set("page", assetUpload.page.trim());
      const qs = params.toString();
      const form = new FormData();
      form.append("file", assetUpload.file);
      await apiFetch(`/admin/school/books/${selectedId}/lessons/${lessonId}/assets${qs ? `?${qs}` : ""}`, {
        method: "POST",
        headers: headers(),
        form,
      });
      setAssetUpload({ alt: "", caption: "", page: "", file: null });
      if (assetInputRef.current) assetInputRef.current.value = "";
      toast(t.adminAssetSaved, "success");
      await loadView(selectedId, lessonId);
      await loadDetail(selectedId);
    } catch (uploadError) {
      setError(errorMessage(uploadError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function saveAsset(assetId: string, lessonId: string) {
    if (!selectedId || !requireReason()) return;
    const edit = assetEdits[assetId];
    if (!edit) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/assets/${assetId}`, {
        method: "PATCH",
        headers: headers(),
        body: {
          alt: edit.alt.trim(),
          caption: edit.caption.trim(),
          page: edit.page.trim() ? Number(edit.page) : null,
        },
      });
      toast(t.adminAssetSaved, "success");
      if (viewLessonId) await loadView(selectedId, lessonId);
    } catch (assetError) {
      setError(errorMessage(assetError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function replaceAsset(lessonId: string, assetId: string, file: File | null) {
    if (!selectedId || !file || !requireReason()) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      await apiFetch(`/admin/school/books/${selectedId}/lessons/${lessonId}/assets/${assetId}/replace`, {
        method: "POST",
        headers: headers(),
        form,
      });
      toast(t.adminAssetSaved, "success");
      await loadView(selectedId, lessonId);
      await loadDetail(selectedId);
    } catch (replaceError) {
      setError(errorMessage(replaceError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function deleteAsset(lessonId: string, assetId: string) {
    if (!selectedId || !requireReason()) return;
    if (!window.confirm(t.adminAssetDelete)) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/books/${selectedId}/lessons/${lessonId}/assets/${assetId}`, {
        method: "DELETE",
        headers: headers(),
      });
      toast(t.adminUpdated, "success");
      await loadView(selectedId, lessonId);
      await loadDetail(selectedId);
    } catch (deleteError) {
      setError(errorMessage(deleteError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function exportBook() {
    if (!selectedId) return;
    setExportBusy(true);
    setError(null);
    try {
      const blob = await apiFetchBlob(`/admin/school/books/${selectedId}/export`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `school-book-${selectedId.slice(0, 8)}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast(t.adminUpdated, "success");
    } catch (exportError) {
      setError(errorMessage(exportError, m.common.error));
    } finally {
      setExportBusy(false);
    }
  }

  async function compareVersions() {
    if (!selectedId) return;
    const from = Number(compareFrom);
    const to = Number(compareTo);
    if (!Number.isFinite(from) || !Number.isFinite(to)) {
      setError(t.adminCompareFrom);
      return;
    }
    setCompareBusy(true);
    setError(null);
    try {
      const result = await apiFetch<VersionCompareResult>(
        `/admin/school/books/${selectedId}/versions/compare?from=${from}&to=${to}`,
      );
      setCompareResult(result);
    } catch (compareError) {
      setError(errorMessage(compareError, m.common.error));
    } finally {
      setCompareBusy(false);
    }
  }

  async function rollbackVersion(version: number) {
    if (!selectedId || !requireReason()) return;
    if (!window.confirm(t.adminRollbackConfirm)) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/books/${selectedId}/versions/${version}/rollback`, {
        method: "POST",
        headers: headers(),
        body: { reason: reason.trim() },
      });
      toast(t.adminUpdated, "success");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (rollbackError) {
      setError(errorMessage(rollbackError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleProtect(version: number, currentProtected: boolean) {
    if (!selectedId || !requireReason()) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/books/${selectedId}/versions/${version}/protect`, {
        method: "POST",
        headers: headers(),
        body: { protected: !currentProtected, reason: reason.trim() },
      });
      toast(t.adminUpdated, "success");
      await loadDetail(selectedId);
    } catch (protectError) {
      setError(errorMessage(protectError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function runRetention() {
    if (!selectedId || !requireReason()) return;
    const keep = Number(keepCount);
    if (!Number.isFinite(keep) || keep < 1) {
      setError(t.adminKeep);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/school/books/${selectedId}/versions/retention`, {
        method: "POST",
        headers: headers(),
        body: { keep: Math.floor(keep), reason: reason.trim() },
      });
      toast(t.adminUpdated, "success");
      await loadDetail(selectedId);
    } catch (retentionError) {
      setError(errorMessage(retentionError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

  async function runQa() {
    if (!selectedId) return;
    if (qaQuestion.trim().length < 2) {
      setError(t.adminQaQuestion);
      return;
    }
    setQaBusy(true);
    setError(null);
    try {
      const result = await apiFetch<QaResult>("/admin/school/qa", {
        method: "POST",
        body: {
          bookId: selectedId,
          chapterId: qaChapterId || undefined,
          lessonId: qaLessonId || undefined,
          question: qaQuestion.trim(),
        },
      });
      setQaResult(result);
    } catch (qaError) {
      setError(errorMessage(qaError, m.common.error));
    } finally {
      setQaBusy(false);
    }
  }

  const viewLessons = detail?.chapters.flatMap((chapter) => chapter.lessons) ?? [];

  return (
    <div className="space-y-5">
      <Card className="p-4 sm:p-5">
        <div className="mb-4">
          <CardTitle>{t.adminTitle}</CardTitle>
          <CardDescription>{t.adminHint}</CardDescription>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[240px] flex-1 text-xs font-semibold text-text-muted">
            {t.adminReason}
            <Input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={t.adminReason}
              className="!mt-1 !h-11 sm:!h-10"
            />
          </label>
          <Button variant="secondary" loading={loading} onClick={() => void loadList()}>
            <Icon name="refresh" size={15} />
            {t.adminRefresh}
          </Button>
          <Button variant="secondary" onClick={() => setShowImport((current) => !current)}>
            <Icon name="upload" size={15} />
            {t.importTitle}
          </Button>
          <Button onClick={() => setShowCreate((current) => !current)}>
            <Icon name="plus" size={15} />
            {t.adminNewBook}
          </Button>
        </div>
      </Card>

      {error ? <Alert tone="error">{error}</Alert> : null}

      {overview ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {[
              ["کل کتاب‌ها", overview.counts.books_total],
              [t.adminPublished, overview.counts.published],
              [t.adminDraft, overview.counts.draft],
              [t.adminChunks, `${overview.counts.embedded_chunks}/${overview.counts.chunks}`],
              ["درس‌ها", overview.counts.lessons],
              ["دانش‌آموزان با کتاب", overview.counts.selected_learners],
              [t.adminInactive, overview.counts.inactive_books],
              [t.adminStorageAssets, overview.counts.assets_count],
              ["ایمپورت‌های در جریان", overview.counts.pending_imports],
            ].map(([label, value]) => (
              <Card key={String(label)} className="p-3.5">
                <p className="text-[11px] text-text-muted">{label}</p>
                <p className="mt-1.5 text-xl font-extrabold tabular-nums text-text">{value}</p>
              </Card>
            ))}
          </div>
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{t.adminStorage}</CardTitle>
              {overview.storage.nearQuota ? <Badge tone="danger">{t.adminStorageNearQuota}</Badge> : null}
            </div>
            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className={cn("h-full rounded-full", overview.storage.nearQuota ? "bg-danger" : "bg-primary")}
                style={{ width: `${Math.max(0, Math.min(100, overview.storage.quotaPercent))}%` }}
              />
            </div>
            <div className="mt-3 grid gap-2 text-[11px] text-text-muted sm:grid-cols-3 xl:grid-cols-6">
              <span>
                {t.adminStorageAssets}: <b className="text-text">{formatBytes(overview.storage.assetBytes)}</b> ({overview.storage.assetsCount})
              </span>
              <span>
                {t.adminStorageTemp}: <b className="text-text">{formatBytes(overview.storage.tempImportBytes)}</b>
              </span>
              <span>
                {t.adminStorageQuota}: <b className="text-text">{formatBytes(overview.storage.quotaBytes)}</b> ({overview.storage.quotaPercent}%)
              </span>
              <span>
                {t.adminStorageEstimate}: <b className="text-text">{formatBytes(overview.storage.estimated.contentBytes)}</b> متن
              </span>
              <span>
                تکه‌ها: <b className="text-text">{formatBytes(overview.storage.estimated.chunksBytes)}</b> · embedding:{" "}
                <b className="text-text">{formatBytes(overview.storage.estimated.embeddingBytes)}</b>
              </span>
              <span>
                نسخه‌ها: <b className="text-text">{formatBytes(overview.storage.estimated.versionsBytes)}</b>
              </span>
            </div>
            <p className="mt-2 text-[10px] text-text-muted">{overview.storage.note}</p>
          </Card>
        </>
      ) : null}

      {showImport ? (
        <ImportWizard
          reason={reason}
          selectedBookId={selectedId}
          books={books}
          headers={headers}
          requireReason={requireReason}
          onError={setError}
          onChanged={async (bookId) => {
            await loadList();
            if (bookId) await selectBook(bookId);
            else if (selectedId) await loadDetail(selectedId);
          }}
        />
      ) : null}

      {showCreate ? (
        <Card className="p-4 sm:p-5">
          <CardTitle>{t.adminNewBook}</CardTitle>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <Input label={t.adminTitle} value={newBook.title} onChange={(e) => setNewBook({ ...newBook, title: e.target.value })} className="!h-10" />
            <Input label={t.adminAuthor} value={newBook.author} onChange={(e) => setNewBook({ ...newBook, author: e.target.value })} className="!h-10" />
            <Input label={t.adminPublisher} value={newBook.publisher} onChange={(e) => setNewBook({ ...newBook, publisher: e.target.value })} className="!h-10" />
            <Input label={t.adminSubject} value={newBook.subject} onChange={(e) => setNewBook({ ...newBook, subject: e.target.value })} className="!h-10" />
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
              {t.adminKind}
              <select value={newBook.kind} onChange={(e) => setNewBook({ ...newBook, kind: e.target.value })} className={cn(selectClass, "!h-10")}>
                <option value="supplementary">{t.supplementary}</option>
                <option value="official">{t.official}</option>
                <option value="handout">handout</option>
                <option value="other">other</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
              {t.grade}
              <select value={newBook.gradeLevel} onChange={(e) => setNewBook({ ...newBook, gradeLevel: e.target.value })} className={cn(selectClass, "!h-10")}>
                {GRADES.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </label>
            <Input label={t.adminEdition} value={newBook.edition} onChange={(e) => setNewBook({ ...newBook, edition: e.target.value })} className="!h-10" />
            <Input label={t.adminSourceLabel} value={newBook.sourceLabel} onChange={(e) => setNewBook({ ...newBook, sourceLabel: e.target.value })} className="!h-10" />
            <Input label={t.adminSourceUrl} value={newBook.sourceUrl} onChange={(e) => setNewBook({ ...newBook, sourceUrl: e.target.value })} className="!h-10" />
            <Input label={t.adminLicense} value={newBook.licenseNote} onChange={(e) => setNewBook({ ...newBook, licenseNote: e.target.value })} className="!h-10" />
            <div className="md:col-span-3">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                {t.adminDescription}
                <textarea
                  value={newBook.description}
                  onChange={(e) => setNewBook({ ...newBook, description: e.target.value })}
                  rows={2}
                  className="rounded-[11px] border border-border bg-surface-2/45 px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                />
              </label>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setShowCreate(false)}>{t.adminClose}</Button>
            <Button size="sm" loading={busy} onClick={() => void createBook()}>{t.adminCreate}</Button>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[380px_1fr]">
        <Card className="p-4 sm:p-5">
          <div className="flex gap-2">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.adminSearch}
              className="!h-11 sm:!h-10"
              onKeyDown={(event) => {
                if (event.key === "Enter") void loadList();
              }}
            />
            <Button variant="secondary" size="sm" loading={loading} onClick={() => void loadList()}>
              <Icon name="search" size={15} />
            </Button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <select value={status} onChange={(event) => setStatus(event.target.value)} className={cn(selectClass, "!h-11 sm:!h-9")} aria-label={t.adminFilterStatus}>
              <option value="all">{t.adminFilterStatus}: {t.adminAll}</option>
              <option value="draft">{t.adminDraft}</option>
              <option value="published">{t.adminPublished}</option>
              <option value="archived">{t.adminArchived}</option>
            </select>
            <select value={active} onChange={(event) => setActive(event.target.value)} className={cn(selectClass, "!h-11 sm:!h-9")} aria-label={t.adminAvailability}>
              <option value="all">{t.adminAvailability}: {t.adminAll}</option>
              <option value="active">{t.adminFilterActive}</option>
              <option value="inactive">{t.adminFilterInactive}</option>
            </select>
            <select value={gradeLevel} onChange={(event) => setGradeLevel(event.target.value)} className={cn(selectClass, "!h-11 sm:!h-9")} aria-label={t.adminFilterGrade}>
              <option value="all">{t.adminFilterGrade}: {t.adminAll}</option>
              {GRADES.map((g) => (
                <option key={g} value={g}>{t.grade} {g}</option>
              ))}
            </select>
            <select value={educationPeriod} onChange={(event) => setEducationPeriod(event.target.value)} className={cn(selectClass, "!h-11 sm:!h-9")} aria-label={t.adminFilterPeriod}>
              <option value="all">{t.adminFilterPeriod}: {t.adminAll}</option>
              <option value="primary">{t.periodPrimary}</option>
              <option value="lower_secondary">{t.periodLower}</option>
              <option value="upper_secondary">{t.periodUpper}</option>
            </select>
            <select value={studyBranch} onChange={(event) => setStudyBranch(event.target.value)} className={cn(selectClass, "!h-11 sm:!h-9")} aria-label={t.adminFilterBranch}>
              <option value="all">{t.adminFilterBranch}: {t.adminAll}</option>
              <option value="theoretical">{t.branchTheoretical}</option>
              <option value="technical_vocational">{t.branchTechnical}</option>
              <option value="kar_danesh">{t.branchKar}</option>
            </select>
            <Input
              value={subjectFilter}
              onChange={(event) => setSubjectFilter(event.target.value)}
              placeholder={t.adminFilterSubject}
              className="!h-11 sm:!h-9"
              onKeyDown={(event) => {
                if (event.key === "Enter") void loadList();
              }}
            />
          </div>
          {loading && books.length === 0 ? (
            <div className="mt-4"><SkeletonRows rows={4} /></div>
          ) : books.length === 0 ? (
            <EmptyState icon="book" className="mt-4" title={t.adminNoBooks} />
          ) : (
            <ul className="mt-4 space-y-2 sm:max-h-[70dvh] sm:overflow-y-auto">
              {books.map((book) => (
                <li key={book.id}>
                  <button
                    type="button"
                    onClick={() => void selectBook(book.id)}
                    className={cn(
                      "w-full rounded-[12px] border px-3.5 py-2.5 text-start transition-colors",
                      selectedId === book.id
                        ? "border-primary/40 bg-primary-soft/50"
                        : "border-border bg-surface-2/35 hover:border-primary/25",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold text-text">{book.title}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {book.isActive === false ? <Badge tone="danger">{t.adminInactive}</Badge> : null}
                        <Badge tone={statusTone[book.status] ?? "neutral"}>
                          {book.status === "draft" ? t.adminDraft : book.status === "published" ? t.adminPublished : t.adminArchived}
                        </Badge>
                      </span>
                    </span>
                    <span className="mt-1 block text-[10px] text-text-muted">
                      {book.gradeLevel} · {book.edition} · v{book.version} · {book.lessonCount} درس · {book.chunkCount} {t.adminChunks}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className={cn("min-w-0 p-4 sm:p-5", !selectedId && "hidden lg:block")}>
          {!selectedId ? (
            <EmptyState icon="book" title={t.adminEmptyDetail} />
          ) : detailLoading && !detail ? (
            <SkeletonRows rows={5} />
          ) : detail ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle>{detail.book.title}</CardTitle>
                  <CardDescription>
                    {detail.book.slug} · v{detail.book.version} · {detail.book.edition} · {detail.book.kind}
                    {detail.book.isActive === false ? ` · ${t.adminInactive}` : ""}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  {detail.book.status === "draft" ? (
                    <Button size="sm" loading={busy} onClick={() => void bookAction("publish")}>
                      <Icon name="check" size={15} />
                      {t.adminPublish}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busy}
                    disabled={detail.book.status === "archived"}
                    onClick={() => void setAvailability("book", detail.book.id, detail.book.isActive === false)}
                  >
                    <Icon name="edit" size={13} />
                    {detail.book.isActive === false ? t.adminActive : t.adminInactive}
                  </Button>
                  <Button size="sm" variant="secondary" loading={exportBusy} onClick={() => void exportBook()}>
                    {t.adminExport}
                  </Button>
                  {detail.book.status !== "archived" ? (
                    <Button size="sm" variant="ghost" loading={busy} onClick={() => void deleteBook()}>
                      {t.adminDelete}
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" loading={busy} onClick={() => void bookAction("restore")}>
                      {t.adminRestore}
                    </Button>
                  )}
                </div>
              </div>

              {usage ? (
                <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
                  {[
                    ["شواهد یادگیری", usage.evidence_events],
                    ["دانش‌آموزان انتخاب‌کننده", usage.selected_learners],
                    ["آزمون‌ها", usage.quizzes],
                    ["گفتگوها", usage.chat_threads],
                    ["درس‌های مطمئن", usage.mastered_lessons],
                    ["پیشرفت ثبت‌شده", usage.progress_learners],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="rounded-[11px] border border-border bg-surface-2/30 px-3 py-2">
                      <p className="text-[10px] text-text-muted">{label}</p>
                      <p className="mt-0.5 text-base font-extrabold tabular-nums text-text">{value}</p>
                    </div>
                  ))}
                </div>
              ) : null}

              <section>
                <h3 className="text-sm font-extrabold text-text">{t.adminBookFields}</h3>
                <div className="mt-3 grid gap-3 md:grid-cols-3">
                  <Input label={t.adminTitle} value={bookDraft.title} onChange={(e) => setBookDraft({ ...bookDraft, title: e.target.value })} className="!h-10" />
                  <Input label={t.adminAuthor} value={bookDraft.author} onChange={(e) => setBookDraft({ ...bookDraft, author: e.target.value })} className="!h-10" />
                  <Input label={t.adminPublisher} value={bookDraft.publisher} onChange={(e) => setBookDraft({ ...bookDraft, publisher: e.target.value })} className="!h-10" />
                  <Input label={t.adminSubject} value={bookDraft.subject} onChange={(e) => setBookDraft({ ...bookDraft, subject: e.target.value })} className="!h-10" />
                  <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                    {t.adminKind}
                    <select value={bookDraft.kind} onChange={(e) => setBookDraft({ ...bookDraft, kind: e.target.value })} className={cn(selectClass, "!h-10")}>
                      <option value="supplementary">{t.supplementary}</option>
                      <option value="official">{t.official}</option>
                      <option value="handout">handout</option>
                      <option value="other">other</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                    {t.grade}
                    <select value={bookDraft.gradeLevel} onChange={(e) => setBookDraft({ ...bookDraft, gradeLevel: e.target.value })} className={cn(selectClass, "!h-10")}>
                      {GRADES.map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  </label>
                  <Input label={t.adminEdition} value={bookDraft.edition} onChange={(e) => setBookDraft({ ...bookDraft, edition: e.target.value })} className="!h-10" />
                  <Input label={t.adminSourceLabel} value={bookDraft.sourceLabel} onChange={(e) => setBookDraft({ ...bookDraft, sourceLabel: e.target.value })} className="!h-10" />
                  <Input label={t.adminSourceUrl} value={bookDraft.sourceUrl} onChange={(e) => setBookDraft({ ...bookDraft, sourceUrl: e.target.value })} className="!h-10" />
                  <Input label={t.adminLicense} value={bookDraft.licenseNote} onChange={(e) => setBookDraft({ ...bookDraft, licenseNote: e.target.value })} className="!h-10" />
                  <div className="md:col-span-2">
                    <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                      {t.adminDescription}
                      <textarea
                        value={bookDraft.description}
                        onChange={(e) => setBookDraft({ ...bookDraft, description: e.target.value })}
                        rows={2}
                        className="rounded-[11px] border border-border bg-surface-2/45 px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                      />
                    </label>
                  </div>
                </div>
                <div className="mt-3 flex justify-end">
                  <Button size="sm" variant="secondary" loading={busy} onClick={() => void saveBook()}>
                    {t.adminSave}
                  </Button>
                </div>
              </section>

              <section className="border-t border-border/70 pt-4">
                <h3 className="text-sm font-extrabold text-text">{t.chapters}</h3>
                <div className="mt-3 space-y-3">
                  {detail.chapters.map((chapter) => (
                    <div key={chapter.id} className="rounded-[13px] border border-border bg-surface-2/30 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-text">
                          {chapter.title}
                          {chapter.isActive === false ? (
                            <span className="ms-2"><Badge tone="danger">{t.adminInactive}</Badge></span>
                          ) : null}
                        </p>
                        <span className="flex items-center gap-2 text-[10px] text-text-muted">
                          {chapter.lessons.length} درس
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busy}
                            disabled={detail.book.status === "archived"}
                            onClick={() => void setAvailability("chapter", chapter.id, chapter.isActive === false)}
                          >
                            {chapter.isActive === false ? t.adminActive : t.adminInactive}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busy}
                            disabled={detail.book.status === "archived"}
                            onClick={() => void deleteChapter(chapter.id)}
                          >
                            {t.adminDelete}
                          </Button>
                        </span>
                      </div>
                      <ul className="mt-2.5 space-y-2">
                        {chapter.lessons.map((lesson) => (
                          <li key={lesson.id} className="rounded-[11px] border border-border bg-surface px-3 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-text">
                                {lesson.title}
                                {lesson.isActive === false ? (
                                  <span className="ms-2"><Badge tone="danger">{t.adminInactive}</Badge></span>
                                ) : null}
                                {lesson.assets.length > 0 ? (
                                  <span className="ms-2 text-[10px] text-text-muted">{lesson.assets.length} تصویر</span>
                                ) : null}
                              </span>
                              <span className="flex flex-wrap items-center gap-1 text-[10px] text-text-muted">
                                {lesson.chunkCount} {t.adminChunks} ({lesson.embeddedCount} embed)
                                <Button size="sm" variant="ghost" disabled={detail.book.status === "archived"} loading={busy} onClick={() => void setAvailability("lesson", lesson.id, lesson.isActive === false, viewLessonId === lesson.id)}>
                                  {lesson.isActive === false ? t.adminActive : t.adminInactive}
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => void toggleLessonView(lesson.id)}>
                                  {t.adminViewLesson}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setEditingLesson({ id: lesson.id, title: lesson.title, content: lesson.content })}
                                >
                                  <Icon name="edit" size={13} />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={detail.book.status === "archived"}
                                  loading={busy}
                                  onClick={() => void deleteLesson(lesson.id)}
                                >
                                  {t.adminDelete}
                                </Button>
                              </span>
                            </div>
                            {editingLesson?.id === lesson.id ? (
                              <div className="mt-3 space-y-2">
                                <Input value={editingLesson.title} onChange={(e) => setEditingLesson({ ...editingLesson, title: e.target.value })} className="!h-10" />
                                <textarea
                                  value={editingLesson.content}
                                  onChange={(e) => setEditingLesson({ ...editingLesson, content: e.target.value })}
                                  rows={8}
                                  className="w-full rounded-[11px] border border-border bg-surface-2/45 px-3 py-2 text-xs leading-7 text-text focus:border-primary focus:outline-none"
                                />
                                <div className="flex justify-end gap-2">
                                  <Button size="sm" variant="ghost" onClick={() => setEditingLesson(null)}>{t.adminClose}</Button>
                                  <Button size="sm" loading={busy} onClick={() => void saveLesson()}>{t.adminSave}</Button>
                                </div>
                              </div>
                            ) : null}
                            {viewLessonId === lesson.id ? (
                              <div className="mt-3 space-y-3 rounded-[11px] border border-primary/25 bg-surface-2/30 p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-extrabold text-text">{t.adminViewerTitle}</p>
                                  <Button size="sm" variant="ghost" onClick={() => void toggleLessonView(lesson.id)}>{t.adminClose}</Button>
                                </div>
                                {viewLoading && !view ? (
                                  <SkeletonRows rows={2} />
                                ) : view ? (
                                  <>
                                    <p className="text-[11px] text-text-muted">
                                      {view.lesson.chapterTitle} / {view.lesson.title}
                                      {view.lesson.page ? ` · صفحهٔ ${view.lesson.page}` : ""}
                                    </p>
                                    <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-[10px] border border-border bg-surface px-3 py-2 text-xs leading-7 text-text">
                                      {view.lesson.content}
                                    </div>
                                    <div>
                                      <p className="mb-2 text-xs font-bold text-text">{t.adminAssets}</p>
                                      {view.assets.length === 0 ? (
                                        <p className="text-[11px] text-text-muted">{t.adminAssetsNone}</p>
                                      ) : (
                                        <ul className="space-y-3">
                                          {view.assets.map((asset) => {
                                            const edit = assetEdits[asset.id] ?? { alt: asset.alt, caption: asset.caption, page: asset.page === null ? "" : String(asset.page) };
                                            return (
                                              <li key={asset.id} className="rounded-[10px] border border-border bg-surface p-2.5">
                                                <SchoolImage src={asset.contentUrl} alt={asset.alt} caption={asset.caption} />
                                                <p className="mt-1 text-[10px] text-text-muted">
                                                  {asset.originalPath} · {asset.mimeType} · {formatBytes(asset.sizeBytes)}
                                                  {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ""}
                                                </p>
                                                <div className="mt-2 grid gap-2 md:grid-cols-3">
                                                  <Input
                                                    label={t.adminAssetAlt}
                                                    value={edit.alt}
                                                    onChange={(e) => setAssetEdits({ ...assetEdits, [asset.id]: { ...edit, alt: e.target.value } })}
                                                    className="!h-9"
                                                  />
                                                  <Input
                                                    label={t.adminAssetCaption}
                                                    value={edit.caption}
                                                    onChange={(e) => setAssetEdits({ ...assetEdits, [asset.id]: { ...edit, caption: e.target.value } })}
                                                    className="!h-9"
                                                  />
                                                  <Input
                                                    label={t.adminAssetPage}
                                                    value={edit.page}
                                                    onChange={(e) => setAssetEdits({ ...assetEdits, [asset.id]: { ...edit, page: e.target.value } })}
                                                    className="!h-9"
                                                  />
                                                </div>
                                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                                  <Button size="sm" variant="secondary" loading={busy} onClick={() => void saveAsset(asset.id, lesson.id)}>
                                                    {t.adminSave}
                                                  </Button>
                                                  <label className="cursor-pointer rounded-lg border border-border bg-surface-2/40 px-2.5 py-1.5 text-[11px] font-semibold text-text hover:border-primary/30">
                                                    {t.adminAssetReplace}
                                                    <input
                                                      type="file"
                                                      accept="image/png,image/jpeg,image/webp"
                                                      className="hidden"
                                                      onChange={(e) => {
                                                        const file = e.target.files?.[0] ?? null;
                                                        e.target.value = "";
                                                        void replaceAsset(lesson.id, asset.id, file);
                                                      }}
                                                    />
                                                  </label>
                                                  <Button size="sm" variant="ghost" loading={busy} onClick={() => void deleteAsset(lesson.id, asset.id)}>
                                                    {t.adminAssetDelete}
                                                  </Button>
                                                </div>
                                              </li>
                                            );
                                          })}
                                        </ul>
                                      )}
                                      <div className="mt-3 rounded-[10px] border border-dashed border-border p-2.5">
                                        <p className="mb-2 text-[11px] font-bold text-text">{t.adminAssetUpload}</p>
                                        <div className="grid gap-2 md:grid-cols-3">
                                          <Input label={t.adminAssetAlt} value={assetUpload.alt} onChange={(e) => setAssetUpload({ ...assetUpload, alt: e.target.value })} className="!h-9" />
                                          <Input label={t.adminAssetCaption} value={assetUpload.caption} onChange={(e) => setAssetUpload({ ...assetUpload, caption: e.target.value })} className="!h-9" />
                                          <Input label={t.adminAssetPage} value={assetUpload.page} onChange={(e) => setAssetUpload({ ...assetUpload, page: e.target.value })} className="!h-9" />
                                        </div>
                                        <div className="mt-2 flex flex-wrap items-center gap-2">
                                          <input
                                            ref={assetInputRef}
                                            type="file"
                                            accept="image/png,image/jpeg,image/webp"
                                            onChange={(e) => setAssetUpload({ ...assetUpload, file: e.target.files?.[0] ?? null })}
                                            className="block max-w-full cursor-pointer rounded-[10px] border border-border bg-surface-2/45 px-2.5 py-1.5 text-[11px] text-text file:me-2 file:rounded-md file:border-0 file:bg-primary-soft file:px-2 file:py-1 file:text-[10px] file:font-semibold file:text-primary"
                                          />
                                          <Button size="sm" loading={busy} onClick={() => void uploadAsset(lesson.id)}>
                                            <Icon name="upload" size={13} />
                                            {t.adminAssetUpload}
                                          </Button>
                                        </div>
                                      </div>
                                    </div>
                                  </>
                                ) : (
                                  <p className="text-[11px] text-text-muted">{t.adminAssetsNone}</p>
                                )}
                              </div>
                            ) : null}
                          </li>
                        ))}
                        {chapter.lessons.length === 0 ? <li className="text-[11px] text-text-muted">—</li> : null}
                      </ul>
                    </div>
                  ))}
                </div>

                <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
                  <Input label={t.adminChapterTitle} value={chapterTitle} onChange={(e) => setChapterTitle(e.target.value)} className="!h-10" />
                  <div className="flex items-end">
                    <Button size="sm" variant="secondary" loading={busy} onClick={() => void addChapter()}>
                      <Icon name="plus" size={14} />
                      {t.adminAddChapter}
                    </Button>
                  </div>
                </div>
              </section>

              <section className="border-t border-border/70 pt-4">
                <h3 className="text-sm font-extrabold text-text">{t.adminAddLesson}</h3>
                <p className="mt-1 text-[11px] text-text-muted">{t.adminContentSensitive}</p>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                    فصل
                    <select
                      value={lessonDraft.chapterId}
                      onChange={(e) => setLessonDraft({ ...lessonDraft, chapterId: e.target.value })}
                      className={cn(selectClass, "!h-10")}
                    >
                      <option value="">—</option>
                      {detail.chapters.map((chapter) => (
                        <option key={chapter.id} value={chapter.id}>{chapter.title}</option>
                      ))}
                    </select>
                  </label>
                  <Input label={t.adminLessonTitle} value={lessonDraft.title} onChange={(e) => setLessonDraft({ ...lessonDraft, title: e.target.value })} className="!h-10" />
                </div>
                <label className="mt-3 flex flex-col gap-1.5 text-sm font-semibold text-text">
                  {t.adminContent}
                  <textarea
                    value={lessonDraft.content}
                    onChange={(e) => setLessonDraft({ ...lessonDraft, content: e.target.value })}
                    rows={8}
                    className="w-full rounded-[11px] border border-border bg-surface-2/45 px-3 py-2 text-sm leading-7 text-text focus:border-primary focus:outline-none"
                  />
                </label>
                <div className="mt-3 flex justify-end">
                  <Button size="sm" loading={busy} onClick={() => void addLesson()}>
                    <Icon name="plus" size={14} />
                    {t.adminAddLesson}
                  </Button>
                </div>
              </section>

              <section className="border-t border-border/70 pt-4">
                <h3 className="text-sm font-extrabold text-text">{t.adminQa}</h3>
                <p className="mt-1 text-[11px] text-text-muted">{t.adminQaNote}</p>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                    فصل (اختیاری)
                    <select
                      value={qaChapterId}
                      onChange={(e) => {
                        setQaChapterId(e.target.value);
                        setQaLessonId("");
                      }}
                      className={cn(selectClass, "!h-10")}
                    >
                      <option value="">{t.adminAll}</option>
                      {detail.chapters.map((chapter) => (
                        <option key={chapter.id} value={chapter.id}>{chapter.title}</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                    درس (اختیاری)
                    <select value={qaLessonId} onChange={(e) => setQaLessonId(e.target.value)} className={cn(selectClass, "!h-10")}>
                      <option value="">{t.adminAll}</option>
                      {viewLessons
                        .filter((lesson) => !qaChapterId || lesson.chapterId === qaChapterId)
                        .map((lesson) => (
                          <option key={lesson.id} value={lesson.id}>{lesson.title}</option>
                        ))}
                    </select>
                  </label>
                </div>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="min-w-[240px] flex-1 text-sm font-semibold text-text">
                    {t.adminQaQuestion}
                    <Input value={qaQuestion} onChange={(e) => setQaQuestion(e.target.value)} className="!mt-1.5 !h-10" />
                  </label>
                  <Button size="sm" loading={qaBusy} onClick={() => void runQa()}>
                    <Icon name="search" size={14} />
                    {t.adminQaRun}
                  </Button>
                </div>
                {qaResult ? (
                  <div className="mt-3 space-y-2 rounded-[12px] border border-border bg-surface-2/30 p-3">
                    <p className="text-[11px] text-text-muted">{qaResult.note}</p>
                    {qaResult.notFound ? (
                      <Alert tone="warning">{t.adminQaNoSources}</Alert>
                    ) : (
                      <>
                        <p className="text-xs font-bold text-text">{t.adminQaSources}</p>
                        <ul className="space-y-2">
                          {qaResult.sources.map((source) => (
                            <li key={source.chunkId} className="rounded-[10px] border border-border bg-surface px-3 py-2 text-[11px] text-text-muted">
                              <p className="font-bold text-text">
                                [{source.index}] {source.chapterTitle} / {source.lessonTitle}
                                {source.page ? ` · صفحهٔ ${source.page}` : ""}
                              </p>
                              <p className="mt-1 whitespace-pre-wrap leading-6">{source.content}</p>
                              {source.images.length > 0 ? (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {source.images.map((image) => (
                                    <SchoolImage key={image.assetId} src={image.contentUrl} alt={image.alt} caption={image.caption} className="w-28" />
                                  ))}
                                </div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    {qaResult.answer ? (
                      <div>
                        <p className="text-xs font-bold text-text">{t.adminQaAnswer}</p>
                        <p className="mt-1 whitespace-pre-wrap rounded-[10px] border border-border bg-surface px-3 py-2 text-xs leading-7 text-text">{qaResult.answer}</p>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </section>

              <section className="border-t border-border/70 pt-4">
                <h3 className="text-sm font-extrabold text-text">{t.adminVersions}</h3>
                {detail.versions.length === 0 ? (
                  <p className="mt-2 text-xs text-text-muted">—</p>
                ) : (
                  <>
                    <ul className="mt-2 space-y-1.5">
                      {detail.versions.map((version) => (
                        <li key={version.version} className="rounded-[11px] border border-border bg-surface-2/30 px-3 py-2 text-[11px] text-text-muted">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              <span className="font-bold text-text">v{version.version}</span> · {version.reason} · {version.createdByName ?? "—"}
                              {version.source ? ` · ${version.source}` : ""} · {t.adminVersionSize}: {formatBytes(version.sizeBytes)}
                              {version.protected ? (
                                <span className="ms-2"><Badge tone="primary">{t.adminProtected}</Badge></span>
                              ) : null}
                            </span>
                            <span className="flex flex-wrap items-center gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={busy}
                                disabled={detail.book.status === "archived"}
                                onClick={() => void toggleProtect(version.version, version.protected)}
                              >
                                {version.protected ? t.adminUnprotect : t.adminProtect}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={busy}
                                disabled={detail.book.status === "archived"}
                                onClick={() => void rollbackVersion(version.version)}
                              >
                                {t.adminRollback}
                              </Button>
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 flex flex-wrap items-end gap-2 rounded-[12px] border border-border bg-surface-2/30 p-3">
                      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-text-muted">
                        {t.adminCompareFrom}
                        <select value={compareFrom} onChange={(e) => setCompareFrom(e.target.value)} className={cn(selectClass, "!h-9 !w-28")}>
                          {detail.versions.map((version) => (
                            <option key={version.version} value={String(version.version)}>v{version.version}</option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-text-muted">
                        {t.adminCompareTo}
                        <select value={compareTo} onChange={(e) => setCompareTo(e.target.value)} className={cn(selectClass, "!h-9 !w-28")}>
                          {detail.versions.map((version) => (
                            <option key={version.version} value={String(version.version)}>v{version.version}</option>
                          ))}
                        </select>
                      </label>
                      <Button size="sm" variant="secondary" loading={compareBusy} onClick={() => void compareVersions()}>
                        {t.adminCompareRun}
                      </Button>
                      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-text-muted">
                        {t.adminKeep}
                        <Input value={keepCount} onChange={(e) => setKeepCount(e.target.value)} className="!h-9 !w-24" />
                      </label>
                      <Button size="sm" variant="ghost" loading={busy} onClick={() => void runRetention()}>
                        {t.adminRetentionRun}
                      </Button>
                    </div>
                    {compareResult ? (
                      <div className="mt-3 space-y-2 rounded-[12px] border border-border bg-surface-2/30 p-3 text-[11px] text-text-muted">
                        <p className="text-xs font-bold text-text">
                          {t.adminCompare}: v{compareResult.from} → v{compareResult.to}
                        </p>
                        <div>
                          <p className="font-bold text-text">{t.adminCompareMeta}</p>
                          {compareResult.metadataChanges.length === 0 ? (
                            <p>—</p>
                          ) : (
                            <ul className="list-disc ps-4">
                              {compareResult.metadataChanges.map((change) => (
                                <li key={change.field}>
                                  {change.field}: {String(change.before ?? "—")} → {String(change.after ?? "—")}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div>
                          <p className="font-bold text-text">{t.adminCompareChapters}</p>
                          <p>افزوده: {compareResult.chapters.added.join("، ") || "—"}</p>
                          <p>حذف‌شده: {compareResult.chapters.removed.join("، ") || "—"}</p>
                        </div>
                        <div>
                          <p className="font-bold text-text">{t.adminCompareLessons}</p>
                          <p>
                            افزوده {compareResult.lessons.added.length} · حذف‌شده {compareResult.lessons.removed.length} · تغییر‌یافته{" "}
                            {compareResult.lessons.changed.length} · بی‌تغییر {compareResult.lessons.unchanged}
                          </p>
                          {compareResult.lessons.added.length > 0 ? <p>افزوده: {compareResult.lessons.added.join("، ")}</p> : null}
                          {compareResult.lessons.removed.length > 0 ? <p>حذف‌شده: {compareResult.lessons.removed.join("، ")}</p> : null}
                          {compareResult.lessons.changed.length > 0 ? <p>تغییر‌یافته: {compareResult.lessons.changed.join("، ")}</p> : null}
                        </div>
                        <div>
                          <p className="font-bold text-text">{t.adminCompareAssets}</p>
                          <p>افزوده {compareResult.assets.added} · حذف‌شده {compareResult.assets.removed}</p>
                        </div>
                      </div>
                    ) : null}
                  </>
                )}
              </section>
            </div>
          ) : (
            <EmptyState icon="book" title={t.adminEmptyDetail} />
          )}
        </Card>
      </div>
    </div>
  );
}

function ImportWizard({
  reason,
  selectedBookId,
  books,
  headers,
  requireReason,
  onError,
  onChanged,
}: {
  reason: string;
  selectedBookId: string | null;
  books: AdminBook[];
  headers: (extra?: Record<string, string>) => Record<string, string>;
  requireReason: () => boolean;
  onError: (message: string | null) => void;
  onChanged: (bookId?: string) => Promise<void>;
}) {
  const m = useMessages();
  const t = m.school;
  const { toast } = useToast();
  const [jobs, setJobs] = useState<ImportJob[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTarget, setUploadTarget] = useState<"new" | "replace">("new");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [approveMode, setApproveMode] = useState<"new_book" | "replace">("new_book");
  const [approveBookId, setApproveBookId] = useState("");
  const [approveContentFile, setApproveContentFile] = useState("");
  const [metaDraft, setMetaDraft] = useState<ImportMetaDraft>({
    title: "",
    author: "",
    publisher: "",
    subject: "",
    kind: "supplementary",
    gradeLevel: "10",
    studyBranch: "",
    studyField: "",
    edition: "1",
    sourceLabel: "",
    sourceUrl: "",
    licenseNote: "",
    description: "",
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedJob = jobs.find((job) => job.id === selectedJobId) ?? null;

  async function loadJobs() {
    setJobsLoading(true);
    try {
      const data = await apiFetch<{ items: ImportJob[] }>("/admin/school/imports?limit=50");
      setJobs(data.items);
    } catch (loadError) {
      onError(errorMessage(loadError, m.common.error));
    } finally {
      setJobsLoading(false);
    }
  }

  useEffect(() => {
    void loadJobs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!jobs.some((job) => isJobActive(job.status))) return;
    const timer = window.setInterval(() => {
      void loadJobs();
    }, 4000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs]);

  useEffect(() => {
    if (selectedJobId && !jobs.some((job) => job.id === selectedJobId)) {
      setSelectedJobId(null);
    }
  }, [jobs, selectedJobId]);

  function selectJob(job: ImportJob) {
    setSelectedJobId(job.id);
    setMetaDraft(metaDraftFrom(job));
    setApproveMode(job.targetMode === "replace" ? "replace" : "new_book");
    setApproveBookId(job.bookId ?? selectedBookId ?? "");
    setApproveContentFile(job.preview?.contentFile ?? "");
  }

  async function refreshSelected(job: ImportJob) {
    setJobs((current) => current.map((item) => (item.id === job.id ? job : item)));
    selectJob(job);
  }

  async function upload() {
    if (!requireReason()) return;
    if (!uploadFile) {
      onError(t.importFileLabel);
      return;
    }
    setUploadBusy(true);
    onError(null);
    try {
      const params = new URLSearchParams();
      if (uploadTarget === "replace" && selectedBookId) params.set("targetBookId", selectedBookId);
      const qs = params.toString();
      const form = new FormData();
      form.append("file", uploadFile);
      const result = await apiFetch<{ job: ImportJob; duplicate: boolean }>(`/admin/school/imports${qs ? `?${qs}` : ""}`, {
        method: "POST",
        headers: headers(),
        form,
      });
      setUploadFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      selectJob(result.job);
      setJobs((current) => [result.job, ...current.filter((item) => item.id !== result.job.id)]);
      toast(t.importSummary, "success");
      await loadJobs();
      await onChanged();
    } catch (uploadError) {
      onError(errorMessage(uploadError, m.common.error));
    } finally {
      setUploadBusy(false);
    }
  }

  async function reparse() {
    if (!selectedJob || !approveContentFile) return;
    setActionBusy(true);
    onError(null);
    try {
      const result = await apiFetch<{ job: ImportJob }>(`/admin/school/imports/${selectedJob.id}/reparse`, {
        method: "POST",
        headers: headers(),
        body: { contentFile: approveContentFile },
      });
      await refreshSelected(result.job);
      toast(t.adminUpdated, "success");
    } catch (reparseError) {
      onError(errorMessage(reparseError, m.common.error));
    } finally {
      setActionBusy(false);
    }
  }

  async function approve() {
    if (!selectedJob || !requireReason()) return;
    if (reason.trim().length < 5) {
      onError(t.importApproveNeedReason);
      return;
    }
    if (metaDraft.title.trim().length < 2) {
      onError(t.adminTitle);
      return;
    }
    if (approveMode === "replace" && !approveBookId) {
      onError(t.importCurrentBook);
      return;
    }
    setActionBusy(true);
    onError(null);
    try {
      const grade = metaDraft.gradeLevel;
      const result = await apiFetch<{ job: ImportJob; duplicate: boolean }>(`/admin/school/imports/${selectedJob.id}/approve`, {
        method: "POST",
        headers: headers(),
        body: {
          targetMode: approveMode,
          bookId: approveMode === "replace" ? approveBookId : undefined,
          contentFile: approveContentFile || undefined,
          reason: reason.trim(),
          metadata: {
            title: metaDraft.title.trim(),
            author: metaDraft.author.trim() || null,
            publisher: metaDraft.publisher.trim() || null,
            subject: metaDraft.subject.trim(),
            kind: metaDraft.kind,
            gradeLevel: grade,
            educationPeriod: periodForGradeSchool(grade),
            studyBranch: metaDraft.studyBranch || null,
            studyField: metaDraft.studyField.trim() || null,
            edition: metaDraft.edition.trim() || "1",
            sourceLabel: metaDraft.sourceLabel.trim(),
            sourceUrl: metaDraft.sourceUrl.trim() || null,
            licenseNote: metaDraft.licenseNote.trim(),
            description: metaDraft.description.trim(),
          },
        },
      });
      await refreshSelected(result.job);
      toast(t.importCreated, "success");
      await loadJobs();
      await onChanged(result.job.bookId ?? undefined);
    } catch (approveError) {
      onError(errorMessage(approveError, m.common.error));
    } finally {
      setActionBusy(false);
    }
  }

  async function cancelJob() {
    if (!selectedJob || !requireReason()) return;
    setActionBusy(true);
    onError(null);
    try {
      const result = await apiFetch<{ job: ImportJob }>(`/admin/school/imports/${selectedJob.id}/cancel`, {
        method: "POST",
        headers: headers(),
        body: { reason: reason.trim() },
      });
      await refreshSelected(result.job);
      toast(t.adminUpdated, "success");
      await loadJobs();
    } catch (cancelError) {
      onError(errorMessage(cancelError, m.common.error));
    } finally {
      setActionBusy(false);
    }
  }

  async function retryJob() {
    if (!selectedJob || !requireReason()) return;
    setActionBusy(true);
    onError(null);
    try {
      const result = await apiFetch<{ job: ImportJob }>(`/admin/school/imports/${selectedJob.id}/retry`, {
        method: "POST",
        headers: headers(),
        body: { reason: reason.trim() },
      });
      await refreshSelected(result.job);
      toast(t.adminUpdated, "success");
      await loadJobs();
    } catch (retryError) {
      onError(errorMessage(retryError, m.common.error));
    } finally {
      setActionBusy(false);
    }
  }

  async function cleanupJob() {
    if (!selectedJob || !requireReason()) return;
    setActionBusy(true);
    onError(null);
    try {
      const result = await apiFetch<{ job: ImportJob }>(`/admin/school/imports/${selectedJob.id}/cleanup`, {
        method: "POST",
        headers: headers(),
      });
      await refreshSelected(result.job);
      toast(t.adminUpdated, "success");
      await loadJobs();
    } catch (cleanupError) {
      onError(errorMessage(cleanupError, m.common.error));
    } finally {
      setActionBusy(false);
    }
  }

  const preview = selectedJob?.preview ?? null;
  const percent = selectedJob ? progressPercent(selectedJob.progress) : null;
  const stage = selectedJob ? progressStage(selectedJob.progress) : null;
  const canApprove =
    selectedJob &&
    ["preview_ready", "awaiting_approval"].includes(selectedJob.status) &&
    preview &&
    preview.errors.length === 0 &&
    !preview.needsContentSelection;

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t.importTitle}</CardTitle>
          <CardDescription>{t.importHint}</CardDescription>
        </div>
        <Button size="sm" variant="secondary" loading={jobsLoading} onClick={() => void loadJobs()}>
          <Icon name="refresh" size={14} />
          {t.adminRefresh}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3 rounded-[12px] border border-border bg-surface-2/30 p-3">
        <label className="min-w-[240px] flex-1 text-sm font-semibold text-text">
          {t.importFileLabel}
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,.md,.markdown,.json,.html,.htm,.pdf,application/zip,application/json,text/markdown,text/html,application/pdf"
            onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
            className="mt-1.5 block w-full cursor-pointer rounded-[11px] border border-border bg-surface-2/45 px-3 py-2 text-xs text-text file:me-3 file:rounded-lg file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary focus:border-primary focus:outline-none"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-text-muted">
          {t.importTarget}
          <select value={uploadTarget} onChange={(event) => setUploadTarget(event.target.value === "replace" ? "replace" : "new")} className={cn(selectClass, "!h-10 !w-56")}>
            <option value="new">{t.importTargetNew}</option>
            <option value="replace" disabled={!selectedBookId}>{t.importTargetReplace}</option>
          </select>
        </label>
        <Button size="sm" loading={uploadBusy} onClick={() => void upload()}>
          <Icon name="upload" size={14} />
          {t.importUpload}
        </Button>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[320px_1fr]">
        <div>
          <p className="mb-2 text-xs font-extrabold text-text">{t.importJobs}</p>
          {jobs.length === 0 ? (
            <p className="text-[11px] text-text-muted">{t.importNoJobs}</p>
          ) : (
            <ul className="max-h-[420px] space-y-2 overflow-y-auto">
              {jobs.map((job) => (
                <li key={job.id}>
                  <button
                    type="button"
                    onClick={() => selectJob(job)}
                    className={cn(
                      "w-full rounded-[11px] border px-3 py-2 text-start transition-colors",
                      selectedJobId === job.id
                        ? "border-primary/40 bg-primary-soft/50"
                        : "border-border bg-surface-2/30 hover:border-primary/25",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[11px] font-bold text-text">{job.filename}</span>
                      <Badge tone={importStatusTone[job.status] ?? "neutral"}>{statusLabel(job.status)}</Badge>
                    </span>
                    <span className="mt-1 block text-[10px] text-text-muted">
                      {job.format} · {formatBytes(job.sourceBytes)} · {job.targetMode === "replace" ? t.importTargetReplace : t.importTargetNew}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="min-w-0">
          {!selectedJob ? (
            <p className="text-[11px] text-text-muted">{t.importSelectJob}</p>
          ) : (
            <div className="space-y-3 rounded-[12px] border border-border bg-surface-2/30 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-text">
                  {selectedJob.filename} · <span className="font-normal text-text-muted">{selectedJob.format}</span>
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  <Badge tone={importStatusTone[selectedJob.status] ?? "neutral"}>{statusLabel(selectedJob.status)}</Badge>
                  {selectedJob.cancelRequested ? <Badge tone="warning">لغو در صف</Badge> : null}
                  {selectedJob.cleanupStatus !== "none" ? <Badge tone="neutral">{selectedJob.cleanupStatus}</Badge> : null}
                </div>
              </div>

              {selectedJob.error ? <Alert tone="error">{selectedJob.error}</Alert> : null}

              <div className="text-[11px] text-text-muted">
                <p>
                  {t.importProgress}: {stage ? `مرحلهٔ ${stage}` : "—"}
                  {percent !== null ? ` · ${percent}%` : ""}
                </p>
                {percent !== null ? (
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
                  </div>
                ) : null}
              </div>

              {preview ? (
                <>
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    {[
                      ["فصل‌ها", preview.stats.chapters],
                      ["درس‌ها", preview.stats.lessons],
                      ["تصاویر", `${preview.stats.validImages}/${preview.stats.images}`],
                      ["حجم محتوا", formatBytes(preview.stats.contentBytes)],
                    ].map(([label, value]) => (
                      <div key={String(label)} className="rounded-[10px] border border-border bg-surface px-2.5 py-2">
                        <p className="text-[10px] text-text-muted">{label}</p>
                        <p className="text-sm font-extrabold text-text">{value}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-[10px] text-text-muted">
                    محتوای انتخابی: {preview.contentFile ?? "—"}
                    {preview.contentCandidates.length > 0 ? ` · گزینه‌ها: ${preview.contentCandidates.join("، ")}` : ""}
                  </p>

                  {preview.errors.length > 0 ? (
                    <Alert tone="error">
                      <p className="mb-1 font-bold">{t.importErrors}</p>
                      <ul className="list-disc space-y-1 ps-4">
                        {preview.errors.map((item, index) => (
                          <li key={`${item.code}-${index}`}>
                            {item.message}
                            {item.path ? ` (${item.path})` : ""}
                          </li>
                        ))}
                      </ul>
                    </Alert>
                  ) : null}
                  {preview.warnings.length > 0 ? (
                    <Alert tone="warning">
                      <p className="mb-1 font-bold">{t.importWarnings}</p>
                      <ul className="list-disc space-y-1 ps-4">
                        {preview.warnings.map((item, index) => (
                          <li key={`${item.code}-${index}`}>
                            {item.message}
                            {item.path ? ` (${item.path})` : ""}
                          </li>
                        ))}
                      </ul>
                    </Alert>
                  ) : null}

                  {preview.diff ? (
                    <div className="rounded-[10px] border border-border bg-surface px-3 py-2 text-[11px] text-text-muted">
                      <p className="font-bold text-text">{t.importDiff}</p>
                      <p className="mt-1">
                        فصل‌ها: +{preview.diff.chaptersAdded} / −{preview.diff.chaptersRemoved} / ~{preview.diff.chaptersChanged} / ={preview.diff.chaptersUnchanged}
                      </p>
                      <p>
                        درس‌ها: +{preview.diff.lessonsAdded} / −{preview.diff.lessonsRemoved} / ~{preview.diff.lessonsChanged} / ={preview.diff.lessonsUnchanged}
                      </p>
                      <p>
                        تصاویر: +{preview.diff.imagesAdded} / −{preview.diff.imagesRemoved} / ={preview.diff.imagesUnchanged}
                      </p>
                      {preview.diff.details.changedLessons.length > 0 ? (
                        <p>درس‌های تغییر‌یافته: {preview.diff.details.changedLessons.join("، ")}</p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-[11px] text-text-muted">{t.importNoDiff}</p>
                  )}

                  <details className="rounded-[10px] border border-border bg-surface px-3 py-2 text-[11px] text-text-muted">
                    <summary className="cursor-pointer font-bold text-text">{t.importSummary}</summary>
                    <div className="mt-2 space-y-2">
                      {preview.outline.map((chapter, chapterIndex) => (
                        <div key={`${chapter.title}-${chapterIndex}`}>
                          <p className="font-bold text-text">{chapter.title}</p>
                          <ul className="list-disc space-y-0.5 ps-4">
                            {chapter.lessons.map((lesson, lessonIndex) => (
                              <li key={`${lesson.title}-${lessonIndex}`}>
                                {lesson.title} · {lesson.contentLength} نویسه
                                {lesson.page ? ` · صفحهٔ ${lesson.page}` : ""}
                                {lesson.images.length > 0 ? ` · ${lesson.images.length} تصویر` : ""}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                      {preview.images.length > 0 ? (
                        <div>
                          <p className="font-bold text-text">تصاویر بسته</p>
                          <ul className="list-disc space-y-0.5 ps-4">
                            {preview.images.map((image) => (
                              <li key={image.path}>
                                {image.path} · {image.mime} · {formatBytes(image.bytes)} · {image.width}×{image.height}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {preview.missingImages.length > 0 ? (
                        <p>تصاویر گم‌شده: {preview.missingImages.map((item) => item.path).join("، ")}</p>
                      ) : null}
                      {preview.externalImages.length > 0 ? (
                        <p>تصاویر بیرونی ردشده: {preview.externalImages.map((item) => item.path).join("، ")}</p>
                      ) : null}
                      {preview.unusedFiles.length > 0 ? <p>فایل‌های استفاده‌نشده: {preview.unusedFiles.join("، ")}</p> : null}
                    </div>
                  </details>

                  {selectedJob && ["preview_ready", "awaiting_approval"].includes(selectedJob.status) ? (
                    <div className="space-y-3 rounded-[10px] border border-primary/25 bg-surface p-3">
                      <p className="text-xs font-extrabold text-text">{t.importTarget}</p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant={approveMode === "new_book" ? "primary" : "secondary"}
                          onClick={() => setApproveMode("new_book")}
                        >
                          {t.importTargetNew}
                        </Button>
                        <Button
                          size="sm"
                          variant={approveMode === "replace" ? "primary" : "secondary"}
                          disabled={!selectedBookId && !approveBookId}
                          onClick={() => {
                            setApproveMode("replace");
                            if (!approveBookId && selectedBookId) setApproveBookId(selectedBookId);
                          }}
                        >
                          {t.importTargetReplace}
                        </Button>
                      </div>
                      {approveMode === "replace" ? (
                        <>
                          <Alert tone="warning">{t.importReplacedNote}</Alert>
                          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-text-muted">
                            {t.importCurrentBook}
                            <select value={approveBookId} onChange={(event) => setApproveBookId(event.target.value)} className={cn(selectClass, "!h-10")}>
                              <option value="">—</option>
                              {books
                                .filter((book) => book.status !== "archived")
                                .map((book) => (
                                  <option key={book.id} value={book.id}>
                                    {book.title} (v{book.version} · {book.edition})
                                  </option>
                                ))}
                            </select>
                          </label>
                        </>
                      ) : null}

                      {preview.needsContentSelection || preview.contentCandidates.length > 1 ? (
                        <div className="flex flex-wrap items-end gap-2">
                          <label className="min-w-[200px] flex-1 text-[11px] font-semibold text-text-muted">
                            {t.importContentFile}
                            <select value={approveContentFile} onChange={(event) => setApproveContentFile(event.target.value)} className={cn(selectClass, "!h-10")}>
                              <option value="">—</option>
                              {preview.contentCandidates.map((candidate) => (
                                <option key={candidate} value={candidate}>{candidate}</option>
                              ))}
                            </select>
                          </label>
                          <Button size="sm" variant="secondary" loading={actionBusy} disabled={!approveContentFile} onClick={() => void reparse()}>
                            بازخوانی پیش‌نمایش
                          </Button>
                        </div>
                      ) : null}

                      <div className="grid gap-3 md:grid-cols-3">
                        <Input label={t.adminTitle} value={metaDraft.title} onChange={(e) => setMetaDraft({ ...metaDraft, title: e.target.value })} className="!h-10" />
                        <Input label={t.adminSubject} value={metaDraft.subject} onChange={(e) => setMetaDraft({ ...metaDraft, subject: e.target.value })} className="!h-10" />
                        <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                          {t.grade}
                          <select value={metaDraft.gradeLevel} onChange={(e) => setMetaDraft({ ...metaDraft, gradeLevel: e.target.value })} className={cn(selectClass, "!h-10")}>
                            {GRADES.map((g) => (
                              <option key={g} value={g}>{g}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                          {t.adminKind}
                          <select value={metaDraft.kind} onChange={(e) => setMetaDraft({ ...metaDraft, kind: e.target.value })} className={cn(selectClass, "!h-10")}>
                            <option value="supplementary">{t.supplementary}</option>
                            <option value="official">{t.official}</option>
                            <option value="handout">handout</option>
                            <option value="other">other</option>
                          </select>
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                          {t.branch}
                          <select value={metaDraft.studyBranch} onChange={(e) => setMetaDraft({ ...metaDraft, studyBranch: e.target.value })} className={cn(selectClass, "!h-10")}>
                            <option value="">—</option>
                            <option value="theoretical">{t.branchTheoretical}</option>
                            <option value="technical_vocational">{t.branchTechnical}</option>
                            <option value="kar_danesh">{t.branchKar}</option>
                          </select>
                        </label>
                        <Input label={t.adminEdition} value={metaDraft.edition} onChange={(e) => setMetaDraft({ ...metaDraft, edition: e.target.value })} className="!h-10" />
                        <Input label={t.adminAuthor} value={metaDraft.author} onChange={(e) => setMetaDraft({ ...metaDraft, author: e.target.value })} className="!h-10" />
                        <Input label={t.adminPublisher} value={metaDraft.publisher} onChange={(e) => setMetaDraft({ ...metaDraft, publisher: e.target.value })} className="!h-10" />
                        <Input label={t.field} value={metaDraft.studyField} onChange={(e) => setMetaDraft({ ...metaDraft, studyField: e.target.value })} className="!h-10" />
                        <Input label={t.adminSourceLabel} value={metaDraft.sourceLabel} onChange={(e) => setMetaDraft({ ...metaDraft, sourceLabel: e.target.value })} className="!h-10" />
                        <Input label={t.adminSourceUrl} value={metaDraft.sourceUrl} onChange={(e) => setMetaDraft({ ...metaDraft, sourceUrl: e.target.value })} className="!h-10" />
                        <Input label={t.adminLicense} value={metaDraft.licenseNote} onChange={(e) => setMetaDraft({ ...metaDraft, licenseNote: e.target.value })} className="!h-10" />
                        <div className="md:col-span-3">
                          <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                            {t.adminDescription}
                            <textarea
                              value={metaDraft.description}
                              onChange={(e) => setMetaDraft({ ...metaDraft, description: e.target.value })}
                              rows={2}
                              className="rounded-[11px] border border-border bg-surface-2/45 px-3 py-2 text-sm text-text focus:border-primary focus:outline-none"
                            />
                          </label>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] text-text-muted">{t.importApproveConfirm}</p>
                        <Button size="sm" loading={actionBusy} disabled={!canApprove} onClick={() => void approve()}>
                          <Icon name="check" size={14} />
                          {t.importApprove}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="text-[11px] text-text-muted">{t.importSelectJob}</p>
              )}

              <div className="flex flex-wrap gap-2">
                {!["completed", "cancelled"].includes(selectedJob.status) ? (
                  <Button size="sm" variant="ghost" loading={actionBusy} onClick={() => void cancelJob()}>
                    {t.importCancel}
                  </Button>
                ) : null}
                {["failed", "cancelled"].includes(selectedJob.status) ? (
                  <>
                    <Button size="sm" variant="secondary" loading={actionBusy} onClick={() => void retryJob()}>
                      {t.importRetry}
                    </Button>
                    <Button size="sm" variant="ghost" loading={actionBusy} onClick={() => void cleanupJob()}>
                      {t.importCleanup}
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
