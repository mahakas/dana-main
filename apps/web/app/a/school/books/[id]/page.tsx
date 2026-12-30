"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { SchoolImage } from "@/components/school/SchoolImage";
import { errorMessage, formatDate, formatNumber, formatPercent } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { SchoolBookDetail, SchoolImageRef, SchoolMasteryStatus } from "@/lib/school-types";

interface LessonView {
  lesson: {
    id: string;
    bookId: string;
    chapterId: string;
    chapterTitle: string;
    title: string;
    content: string;
    page: number | null;
    orderIndex: number;
  };
  images: SchoolImageRef[];
}

export default function SchoolBookPage() {
  const m = useMessages();
  const t = m.school;
  const locale = useLocale();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const bookId = params?.id ?? "";
  const [detail, setDetail] = useState<SchoolBookDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [viewer, setViewer] = useState<LessonView | null>(null);
  const [viewerLoading, setViewerLoading] = useState<string | null>(null);

  async function load() {
    if (!bookId) return;
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<SchoolBookDetail>(`/school/books/${bookId}`);
      setDetail(result);
    } catch (loadError) {
      setError(errorMessage(loadError, m.common.error));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  function statusLabel(status: SchoolMasteryStatus): string {
    switch (status) {
      case "secure":
        return t.secure;
      case "developing":
        return t.developing;
      case "weak":
        return t.weak;
      case "insufficient":
        return t.insufficient;
      default:
        return t.noEvidence;
    }
  }

  function statusTone(status: SchoolMasteryStatus): "success" | "warning" | "danger" | "primary" | "neutral" {
    if (status === "secure") return "success";
    if (status === "developing") return "primary";
    if (status === "weak") return "danger";
    if (status === "insufficient") return "warning";
    return "neutral";
  }

  async function toggleSelection() {
    if (!detail) return;
    setBusy("select");
    setActionError(null);
    try {
      if (detail.selected) {
        await apiFetch(`/school/books/${bookId}/select`, { method: "DELETE" });
      } else {
        await apiFetch(`/school/books/${bookId}/select`, { method: "POST" });
      }
      await load();
    } catch (selectionError) {
      setActionError(errorMessage(selectionError, m.common.error));
    } finally {
      setBusy(null);
    }
  }

  async function startThread(payload: { chapterId?: string; lessonId?: string; title?: string }) {
    setBusy(payload.lessonId ?? "book-chat");
    setActionError(null);
    try {
      const thread = await apiFetch<{ id: string }>("/school/threads", {
        method: "POST",
        body: { bookId, ...payload },
      });
      router.push(`/a/school/chat/${thread.id}`);
    } catch (threadError) {
      setActionError(errorMessage(threadError, m.common.error));
      setBusy(null);
    }
  }

  async function openLesson(lessonId: string) {
    setViewerLoading(lessonId);
    setActionError(null);
    try {
      const result = await apiFetch<LessonView>(`/school/books/${bookId}/lessons/${lessonId}`);
      setViewer(result);
    } catch (viewError) {
      setActionError(errorMessage(viewError, m.common.error));
    } finally {
      setViewerLoading(null);
    }
  }

  async function createQuiz(chapterId: string, lessonId: string) {
    setBusy(`quiz-${lessonId}`);
    setActionError(null);
    try {
      const created = await apiFetch<{ id: string }>(`/school/books/${bookId}/quizzes`, {
        method: "POST",
        body: { chapterId, lessonId, count: 5 },
      });
      router.push(`/a/quiz?quizId=${created.id}`);
    } catch (quizError) {
      setActionError(errorMessage(quizError, m.common.error));
      setBusy(null);
    }
  }

  if (loading && !detail) {
    return (
      <div className="page-container">
        <Card>
          <SkeletonRows rows={5} />
        </Card>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="page-container">
        <Alert
          tone="error"
          action={
            <Button size="sm" variant="ghost" onClick={() => void load()}>
              {m.common.retry}
            </Button>
          }
        >
          {error ?? m.common.error}
        </Alert>
        <Link href="/a/school" className={buttonClasses({ variant: "ghost", size: "sm", className: "mt-4" })}>
          {t.bookBack}
        </Link>
      </div>
    );
  }

  const { book } = detail;
  return (
    <div className="page-container">
      <PageHeader
        icon="book"
        eyebrow={book.subject || undefined}
        title={book.title}
        description={[book.author ? t.adminAuthor + ": " + book.author : null, book.publisher ? t.adminPublisher + ": " + book.publisher : null, `${t.grade} ${book.gradeLevel}`, `${t.adminEdition} ${book.edition}`, `v${book.version}`]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Link href="/a/school" className={buttonClasses({ variant: "ghost", size: "sm" })}>
              {t.bookBack}
            </Link>
            <Button
              variant={detail.selected ? "ghost" : "secondary"}
              size="sm"
              loading={busy === "select"}
              onClick={() => void toggleSelection()}
            >
              {detail.selected ? t.removeBook : t.selectBook}
            </Button>
            <Button
              size="sm"
              loading={busy === "book-chat"}
              onClick={() => void startThread({ title: book.title })}
            >
              <Icon name="chat" size={15} />
              {t.startTutor}
            </Button>
          </>
        }
      />

      <div className="space-y-4">
        {actionError ? <Alert tone="error">{actionError}</Alert> : null}
        <Alert tone={book.kind === "official" ? "info" : "warning"}>{detail.officialNotice}</Alert>
        {book.description ? (
          <Card className="p-4">
            <p className="text-sm leading-7 text-text-muted">{book.description}</p>
            {book.sourceLabel || book.sourceUrl ? (
              <p className="mt-2 text-xs text-text-muted">
                {t.adminSourceLabel}: {book.sourceLabel || "—"}
                {book.sourceUrl ? (
                  <>
                    {" · "}
                    <a href={book.sourceUrl} target="_blank" rel="noreferrer" className="text-link underline-offset-2 hover:underline">
                      {book.sourceUrl}
                    </a>
                  </>
                ) : null}
              </p>
            ) : null}
          </Card>
        ) : null}

        <Card className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{t.mastery}</CardTitle>
              <CardDescription>{detail.mastery.policy}</CardDescription>
            </div>
            <Badge tone={statusTone(detail.mastery.book.status)}>
              {statusLabel(detail.mastery.book.status)} · {formatPercent(detail.mastery.book.masteryEstimate * 100, 0, locale)}
            </Badge>
          </div>
        </Card>

        {detail.chapters.length === 0 ? (
          <EmptyState icon="book" title={t.noBooks} description={t.noBooksBody} />
        ) : (
          <div className="space-y-4">
            {detail.chapters.map((chapter) => (
              <Card key={chapter.id} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>{chapter.title}</CardTitle>
                    <p className="mt-1 text-xs text-text-muted">
                      {chapter.lessons.length} {t.chapters}
                    </p>
                  </div>
                  <Badge tone={statusTone(chapter.mastery.status)}>{statusLabel(chapter.mastery.status)}</Badge>
                </div>
                <div className="mt-4 space-y-2">
                  {chapter.lessons.map((lesson) => (
                    <div
                      key={lesson.id}
                      className="rounded-[13px] border border-border bg-surface-2/40 p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-text">{lesson.title}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                            <Badge tone={statusTone(lesson.mastery.status)}>{statusLabel(lesson.mastery.status)}</Badge>
                            <span>
                              {t.mastery}: {formatPercent(lesson.mastery.masteryEstimate * 100, 0, locale)} ·{" "}
                              {t.statsEvidence}: {formatNumber(lesson.mastery.evidenceCount, locale)}
                            </span>
                            <span>
                              {t.contentLength}: {formatNumber(lesson.contentLength, locale)}
                            </span>
                            {lesson.progress?.lastStudiedAt ? (
                              <span>
                                {formatDate(lesson.progress.lastStudiedAt, locale)}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={viewerLoading === lesson.id}
                            onClick={() => void openLesson(lesson.id)}
                          >
                            <Icon name="book" size={15} />
                            {t.studentViewLesson}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={busy === lesson.id}
                            onClick={() =>
                              void startThread({
                                chapterId: chapter.id,
                                lessonId: lesson.id,
                                title: `${book.title} — ${lesson.title}`,
                              })
                            }
                          >
                            <Icon name="chat" size={15} />
                            {t.startLessonChat}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busy === `quiz-${lesson.id}`}
                            onClick={() => void createQuiz(chapter.id, lesson.id)}
                          >
                            <Icon name="quiz" size={15} />
                            {t.createQuiz}
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        )}

        {viewer ? (
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle>{viewer.lesson.title}</CardTitle>
                <CardDescription>
                  {viewer.lesson.chapterTitle}
                  {viewer.lesson.page ? ` · ${t.adminOrder}: ${formatNumber(viewer.lesson.page, locale)}` : ""}
                </CardDescription>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setViewer(null)}>
                {t.adminClose}
              </Button>
            </div>
            <div className="mt-4 whitespace-pre-wrap text-sm leading-8 text-text">{viewer.lesson.content}</div>
            {viewer.images.length > 0 ? (
              <div className="mt-5 border-t border-border/70 pt-4">
                <p className="text-xs font-extrabold text-text">{t.studentLessonImages}</p>
                <div className="mt-3 flex flex-wrap gap-4">
                  {viewer.images.map((image) => (
                    <SchoolImage
                      key={image.assetId}
                      src={image.contentUrl}
                      alt={image.alt}
                      caption={image.caption}
                      className="max-w-full sm:max-w-[320px]"
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </Card>
        ) : null}

        {detail.quizzes.length > 0 ? (
          <Card className="p-4 sm:p-5">
            <CardTitle>{m.nav.quiz}</CardTitle>
            <ul className="mt-3 space-y-2">
              {detail.quizzes.map((quiz) => (
                <li key={quiz.id} className="flex items-center justify-between gap-3 rounded-[12px] border border-border bg-surface-2/40 px-3.5 py-2.5 text-xs">
                  <span className="min-w-0 truncate font-semibold text-text">{quiz.title}</span>
                  <Link href={`/a/quiz?quizId=${quiz.id}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                    {t.startQuiz}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
