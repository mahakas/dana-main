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
import { apiFetch, encodeHeaderValue } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/format";
import { useMessages } from "@/lib/locale-context";
import { periodForGradeSchool } from "@/lib/school-types";
import type { SchoolBook } from "@/lib/school-types";

interface AdminSchoolOverview {
  counts: {
    books_total: number;
    draft: number;
    published: number;
    archived: number;
    chapters: number;
    lessons: number;
    chunks: number;
    embedded_chunks: number;
    selected_learners: number;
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

interface AdminSchoolDetail {
  book: SchoolBook;
  chapters: Array<{
    id: string;
    title: string;
    orderIndex: number;
    archivedAt: string | null;
    lessons: Array<{
      id: string;
      chapterId: string;
      title: string;
      orderIndex: number;
      content: string;
      archivedAt: string | null;
      chunkCount: number;
      embeddedCount: number;
    }>;
  }>;
  versions: Array<{
    version: number;
    reason: string;
    createdAt: string | null;
    createdByName: string | null;
  }>;
}

const selectClass =
  "h-10 w-full rounded-[11px] border border-border bg-surface-2/45 px-3 text-xs text-text focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12";

const statusTone: Record<string, BadgeTone> = {
  draft: "warning",
  published: "success",
  archived: "neutral",
};

export function SchoolPanel() {
  const m = useMessages();
  const t = m.school;
  const { toast } = useToast();
  const [overview, setOverview] = useState<AdminSchoolOverview | null>(null);
  const [books, setBooks] = useState<SchoolBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminSchoolDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);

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
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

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
      const [ov, list] = await Promise.all([
        apiFetch<AdminSchoolOverview>("/admin/school/overview"),
        apiFetch<{ items: SchoolBook[] }>(`/admin/school/books?${params.toString()}`),
      ]);
      setOverview(ov);
      setBooks(list.items);
    } catch (loadError) {
      setError(errorMessage(loadError, m.common.error));
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(id: string) {
    setDetailLoading(true);
    setError(null);
    try {
      const data = await apiFetch<AdminSchoolDetail>(`/admin/school/books/${id}`);
      setDetail(data);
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
    } catch (detailError) {
      setError(errorMessage(detailError, m.common.error));
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  async function selectBook(id: string) {
    setSelectedId(id);
    setEditingLesson(null);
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
      const created = await apiFetch<{ book: SchoolBook }>("/admin/school/books", {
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

  async function importIntoBook() {
    if (!selectedId || !requireReason()) return;
    if (!importFile) {
      setError(t.adminImportPick);
      return;
    }
    setImportBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", importFile);
      const result = await apiFetch<{ chapters: number; lessons: number; chunks: number }>(
        `/admin/school/books/${selectedId}/import`,
        { method: "POST", headers: headers(), form },
      );
      setImportFile(null);
      if (importInputRef.current) importInputRef.current.value = "";
      toast(
        t.adminImportDone
          .replace("{chapters}", String(result.chapters))
          .replace("{lessons}", String(result.lessons)),
        "success",
      );
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (importError) {
      setError(errorMessage(importError, m.common.error));
    } finally {
      setImportBusy(false);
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
    } catch (lessonError) {
      setError(errorMessage(lessonError, m.common.error));
    } finally {
      setBusy(false);
    }
  }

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
              className="!mt-1 !h-10"
            />
          </label>
          <Button variant="secondary" loading={loading} onClick={() => void loadList()}>
            <Icon name="refresh" size={15} />
            {t.adminRefresh}
          </Button>
          <Button onClick={() => setShowCreate((current) => !current)}>
            <Icon name="plus" size={15} />
            {t.adminNewBook}
          </Button>
        </div>
      </Card>

      {error ? <Alert tone="error">{error}</Alert> : null}

      {overview ? (
        <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {[
            ["کل کتاب‌ها", overview.counts.books_total],
            [t.adminPublished, overview.counts.published],
            [t.adminDraft, overview.counts.draft],
            [t.adminChunks, `${overview.counts.embedded_chunks}/${overview.counts.chunks}`],
            ["درس‌ها", overview.counts.lessons],
            ["دانش‌آموزان با کتاب", overview.counts.selected_learners],
          ].map(([label, value]) => (
            <Card key={String(label)} className="p-3.5">
              <p className="text-[11px] text-text-muted">{label}</p>
              <p className="mt-1.5 text-xl font-extrabold tabular-nums text-text">{value}</p>
            </Card>
          ))}
        </div>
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
                {["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"].map((g) => (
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
              className="!h-10"
              onKeyDown={(event) => {
                if (event.key === "Enter") void loadList();
              }}
            />
            <select value={status} onChange={(event) => setStatus(event.target.value)} className={cn(selectClass, "!w-28 !h-10")}>
              <option value="all">{m.common.all}</option>
              <option value="draft">{t.adminDraft}</option>
              <option value="published">{t.adminPublished}</option>
              <option value="archived">{t.adminArchived}</option>
            </select>
            <Button variant="secondary" size="sm" loading={loading} onClick={() => void loadList()}>
              <Icon name="search" size={15} />
            </Button>
          </div>
          {loading && books.length === 0 ? (
            <div className="mt-4"><SkeletonRows rows={4} /></div>
          ) : books.length === 0 ? (
            <EmptyState icon="book" className="mt-4" title={t.adminNoBooks} />
          ) : (
            <ul className="mt-4 max-h-[70dvh] space-y-2 overflow-y-auto">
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
                      <Badge tone={statusTone[book.status] ?? "neutral"}>
                        {book.status === "draft" ? t.adminDraft : book.status === "published" ? t.adminPublished : t.adminArchived}
                      </Badge>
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

        <Card className="min-w-0 p-4 sm:p-5">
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
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  {detail.book.status === "draft" ? (
                    <Button size="sm" loading={busy} onClick={() => void bookAction("publish")}>
                      <Icon name="check" size={15} />
                      {t.adminPublish}
                    </Button>
                  ) : null}
                  {detail.book.status !== "archived" ? (
                    <Button size="sm" variant="ghost" loading={busy} onClick={() => void bookAction("archive")}>
                      {t.adminArchive}
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" loading={busy} onClick={() => void bookAction("restore")}>
                      {t.adminRestore}
                    </Button>
                  )}
                </div>
              </div>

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
                      {["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"].map((g) => (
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
                        <p className="text-xs font-bold text-text">{chapter.title}</p>
                        <span className="text-[10px] text-text-muted">{chapter.lessons.length} درس</span>
                      </div>
                      <ul className="mt-2.5 space-y-2">
                        {chapter.lessons.map((lesson) => (
                          <li key={lesson.id} className="rounded-[11px] border border-border bg-surface px-3 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-text">{lesson.title}</span>
                              <span className="flex items-center gap-2 text-[10px] text-text-muted">
                                {lesson.chunkCount} {t.adminChunks} ({lesson.embeddedCount} embed)
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setEditingLesson({ id: lesson.id, title: lesson.title, content: lesson.content })}
                                >
                                  <Icon name="edit" size={13} />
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
                <h3 className="text-sm font-extrabold text-text">{t.adminImportTitle}</h3>
                <p className="mt-1 text-[11px] text-text-muted">{t.adminImportHint}</p>
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <label className="min-w-[240px] flex-1 text-sm font-semibold text-text">
                    {t.adminImportFileLabel}
                    <input
                      ref={importInputRef}
                      type="file"
                      accept=".pdf,.json,.md,.markdown,.html,.htm,application/pdf,application/json,text/markdown,text/html"
                      onChange={(event) => setImportFile(event.target.files?.[0] ?? null)}
                      className="mt-1.5 block w-full cursor-pointer rounded-[11px] border border-border bg-surface-2/45 px-3 py-2 text-xs text-text file:me-3 file:rounded-lg file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary focus:border-primary focus:outline-none"
                    />
                  </label>
                  <Button size="sm" loading={importBusy} onClick={() => void importIntoBook()}>
                    <Icon name="upload" size={14} />
                    {t.adminImportButton}
                  </Button>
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
                <h3 className="text-sm font-extrabold text-text">{t.adminVersions}</h3>
                {detail.versions.length === 0 ? (
                  <p className="mt-2 text-xs text-text-muted">—</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {detail.versions.map((version) => (
                      <li key={version.version} className="rounded-[11px] border border-border bg-surface-2/30 px-3 py-2 text-[11px] text-text-muted">
                        <span className="font-bold text-text">v{version.version}</span> · {version.reason} · {version.createdByName ?? "—"}
                      </li>
                    ))}
                  </ul>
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
