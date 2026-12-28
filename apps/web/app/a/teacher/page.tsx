"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { apiFetch, apiFetchBlob } from "@/lib/api";
import { errorMessage, formatNumber, normalizeAlphanumericCode } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  Material,
  MyClassMembership,
  Paged,
  ParentTeacherMeta,
  RoleRequest,
  TeacherClassDetail,
  TeacherClassSummary,
  TeacherClassWritingItem,
  TeacherLesson,
  User,
} from "@/lib/types";

/**
 * فضای معلم (فاز ۷، سند ۰۱ §۳٫۱۱ و سند ۰۲ §۶٫۸).
 *
 * ساخت کلاس فقط برای نقش معلمِ تأییدشده است (درخواست کاربر + تأیید ادمین)؛
 * دانش‌آموز با کد کلاس عضو می‌شود و کلاس‌های عضویتش را همین‌جا می‌بیند.
 * کد عضویت فقط لحظه ساخت/بازسازی یک بار نمایش داده می‌شود.
 */

async function downloadReport(path: string, filename: string): Promise<void> {
  const blob = await apiFetchBlob(path);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function TeacherPage() {
  const m = useMessages();
  const locale = useLocale();
  const [meta, setMeta] = useState<ParentTeacherMeta | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [classes, setClasses] = useState<TeacherClassSummary[]>([]);
  const [memberships, setMemberships] = useState<MyClassMembership[]>([]);
  const [roleRequests, setRoleRequests] = useState<RoleRequest[]>([]);
  const [selected, setSelected] = useState<TeacherClassDetail | null>(null);
  const [writings, setWritings] = useState<TeacherClassWritingItem[]>([]);
  const [writingDrafts, setWritingDrafts] = useState<Record<string, { score: string; feedback: string }>>({});
  const [writingBusyId, setWritingBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [className, setClassName] = useState("");
  const [creating, setCreating] = useState(false);
  const [joinCodeShown, setJoinCodeShown] = useState<{ classId: string; code: string } | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [joinInput, setJoinInput] = useState("");
  const [joining, setJoining] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [lessons, setLessons] = useState<TeacherLesson[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [selectedLesson, setSelectedLesson] = useState<TeacherLesson | null>(null);
  const [lessonTitle, setLessonTitle] = useState("");
  const [lessonGrade, setLessonGrade] = useState("");
  const [lessonTopic, setLessonTopic] = useState("");
  const [lessonMaterialId, setLessonMaterialId] = useState("");
  const [lessonText, setLessonText] = useState("");
  const [creatingLesson, setCreatingLesson] = useState(false);
  const [lessonDetailId, setLessonDetailId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [metaResult, meResult, requestsResult] = await Promise.all([
        apiFetch<ParentTeacherMeta>("/meta/parent-teacher").catch(() => null),
        apiFetch<User>("/me"),
        apiFetch<{ items: RoleRequest[] }>("/me/role-requests").catch(() => ({ items: [] })),
      ]);
      setMeta(metaResult);
      setUser(meResult);
      setRoleRequests(requestsResult.items);
      if (meResult.role === "teacher") {
        const result = await apiFetch<{ items: TeacherClassSummary[] }>("/teacher/classes");
        setClasses(result.items);
        const [lessonResult, materialResult] = await Promise.all([
          apiFetch<{ items: TeacherLesson[] }>("/teacher/lessons").catch(() => ({ items: [] })),
          apiFetch<Paged<Material>>("/materials?limit=50").catch(() => ({ items: [], nextCursor: null })),
        ]);
        setLessons(lessonResult.items);
        setMaterials(materialResult.items.filter((material) => material.status === "ready"));
      } else {
        const result = await apiFetch<{ items: MyClassMembership[] }>("/classes/mine");
        setMemberships(result.items);
      }
    } catch (loadError) {
      setError(errorMessage(loadError, m.teacherSpace.loadError));
    } finally {
      setLoading(false);
    }
  }, [m.teacherSpace.loadError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError(null);
    setSuccess(null);
    try {
      const created = await apiFetch<{ id: string; joinCode: string }>("/teacher/classes", {
        method: "POST",
        body: { name: className.trim() },
      });
      setJoinCodeShown({ classId: created.id, code: created.joinCode });
      setClassName("");
      await loadAll();
    } catch (createError) {
      setError(errorMessage(createError, m.teacherSpace.createError));
    } finally {
      setCreating(false);
    }
  }

  async function openDetail(classId: string) {
    setDetailId(classId);
    setError(null);
    try {
      const [detail, writingResult] = await Promise.all([
        apiFetch<TeacherClassDetail>(`/teacher/classes/${classId}`),
        apiFetch<{ items: TeacherClassWritingItem[] }>(`/teacher/classes/${classId}/writing`).catch(() => ({ items: [] })),
      ]);
      setSelected(detail);
      setWritings(writingResult.items);
      setWritingDrafts({});
    } catch (detailError) {
      setError(errorMessage(detailError, m.teacherSpace.detailLoadError));
    } finally {
      setDetailId(null);
    }
  }

  async function submitWritingReview(id: string) {
    const draft = writingDrafts[id];
    if (!draft || draft.feedback.trim().length === 0) {
      setError(m.teacherSpace.writingReviewError);
      return;
    }
    setWritingBusyId(id);
    setError(null);
    setSuccess(null);
    try {
      const rawScore = draft.score.trim();
      const teacherScore = rawScore === "" ? undefined : Number(rawScore);
      const saved = await apiFetch<{
        id: string;
        teacherFeedback: string | null;
        teacherScore: number | null;
        teacherReviewedAt: string | null;
      }>(`/teacher/writing/${id}/review`, {
        method: "POST",
        body: {
          feedback: draft.feedback.trim(),
          ...(teacherScore !== undefined && Number.isFinite(teacherScore) ? { teacherScore } : {}),
        },
      });
      setWritings((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                teacherFeedback: saved.teacherFeedback,
                teacherScore: saved.teacherScore,
                teacherReviewedAt: saved.teacherReviewedAt,
              }
            : item,
        ),
      );
      setSuccess(m.teacherSpace.writingReviewSaved);
    } catch (reviewError) {
      setError(errorMessage(reviewError, m.teacherSpace.writingReviewError));
    } finally {
      setWritingBusyId(null);
    }
  }

  async function regenerate(classId: string) {
    setRegenerating(true);
    setError(null);
    try {
      const result = await apiFetch<{ joinCode: string }>(`/teacher/classes/${classId}/join-code`, {
        method: "POST",
        body: {},
      });
      setJoinCodeShown({ classId, code: result.joinCode });
    } catch (regenError) {
      setError(errorMessage(regenError, m.teacherSpace.detailLoadError));
    } finally {
      setRegenerating(false);
    }
  }

  async function removeMember(classId: string, studentId: string) {
    const key = `${classId}:${studentId}`;
    setBusyKey(key);
    setError(null);
    try {
      await apiFetch(`/teacher/classes/${classId}/members/${studentId}`, { method: "DELETE" });
      setConfirmRemoveKey(null);
      setSuccess(m.teacherSpace.removed);
      await openDetail(classId);
      await loadAll();
    } catch (removeError) {
      setError(errorMessage(removeError, m.teacherSpace.detailLoadError));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDownload(classId: string, format: "pdf" | "docx") {
    setBusyKey(`${classId}:${format}`);
    setError(null);
    try {
      await downloadReport(
        `/teacher/classes/${classId}/report?format=${format}`,
        format === "pdf" ? "class-report.pdf" : "class-report.docx",
      );
    } catch (downloadError) {
      setError(errorMessage(downloadError, m.teacherSpace.detailLoadError));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleJoin(event: FormEvent) {
    event.preventDefault();
    setJoining(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch("/classes/join", {
        method: "POST",
        body: { code: normalizeAlphanumericCode(joinInput) },
      });
      setJoinInput("");
      setSuccess(m.teacherSpace.joined);
      await loadAll();
    } catch (joinError) {
      setError(errorMessage(joinError, m.teacherSpace.joinError));
    } finally {
      setJoining(false);
    }
  }

  async function handleRequestRole() {
    setRequesting(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch("/me/role-requests", { method: "POST", body: { role: "teacher" } });
      setSuccess(m.teacherSpace.requestSent);
      await loadAll();
    } catch (requestError) {
      setError(errorMessage(requestError, m.teacherSpace.requestError));
    } finally {
      setRequesting(false);
    }
  }

  async function handleCreateLesson(event: FormEvent) {
    event.preventDefault();
    setCreatingLesson(true);
    setError(null);
    setSuccess(null);
    try {
      const created = await apiFetch<TeacherLesson>("/teacher/lessons", {
        method: "POST",
        body: {
          title: lessonTitle.trim(),
          ...(lessonGrade.trim() ? { grade: lessonGrade.trim() } : {}),
          ...(lessonTopic.trim() ? { topic: lessonTopic.trim() } : {}),
          ...(lessonMaterialId ? { materialId: lessonMaterialId } : { sourceText: lessonText.trim() }),
        },
      });
      setLessons((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      setSelectedLesson(created);
      setLessonTitle("");
      setLessonGrade("");
      setLessonTopic("");
      setLessonMaterialId("");
      setLessonText("");
      setSuccess(m.teacherSpace.lessonCreated);
    } catch (createError) {
      setError(errorMessage(createError, m.teacherSpace.lessonCreateError));
    } finally {
      setCreatingLesson(false);
    }
  }

  async function openLesson(lessonId: string) {
    setLessonDetailId(lessonId);
    setError(null);
    try {
      const detail = await apiFetch<TeacherLesson>(`/teacher/lessons/${lessonId}`);
      setSelectedLesson(detail);
    } catch (detailError) {
      setError(errorMessage(detailError, m.teacherSpace.lessonLoadError));
    } finally {
      setLessonDetailId(null);
    }
  }

  async function handleLessonDownload(lessonId: string, format: "pdf" | "docx") {
    setBusyKey(`${lessonId}:${format}`);
    setError(null);
    try {
      await downloadReport(
        `/teacher/lessons/${lessonId}/export?format=${format}`,
        format === "pdf" ? "lesson-worksheet.pdf" : "lesson-worksheet.docx",
      );
    } catch (downloadError) {
      setError(errorMessage(downloadError, m.teacherSpace.lessonLoadError));
    } finally {
      setBusyKey(null);
    }
  }

  const teacherDisabled = meta !== null && !meta.teacherEnabled;
  const lessonsDisabled = meta !== null && !meta.teacherLessonsEnabled;
  const isTeacher = user?.role === "teacher";
  const hasPendingTeacherRequest = roleRequests.some(
    (request) => request.role === "teacher" && request.status === "pending",
  );

  return (
    <div className="page-container">
      <PageHeader icon="school" title={m.teacherSpace.title} description={m.teacherSpace.subtitle} />

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            key="teacher-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="error">{error}</Alert>
          </motion.div>
        ) : null}
        {success ? (
          <motion.div
            key="teacher-success"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="success">{success}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {teacherDisabled ? (
        <Reveal y={10}>
          <Card className="mb-5">
            <CardTitle>{m.teacherSpace.disabledTitle}</CardTitle>
            <CardDescription>{m.teacherSpace.disabledBody}</CardDescription>
          </Card>
        </Reveal>
      ) : null}

      {loading ? (
        <p role="status" className="surface-card flex items-center gap-2.5 p-5 text-sm text-text-muted">
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
          {m.common.loading}
        </p>
      ) : selectedLesson && isTeacher ? (
        <Reveal y={12}>
        <Card className="relative overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>{selectedLesson.title}</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setSelectedLesson(null)}>
              {m.teacherSpace.backLessonsButton}
            </Button>
          </div>
          {selectedLesson.grade ? (
            <p className="mt-1 text-sm text-text-muted">
              {m.teacherSpace.lessonGradeLabel}: {selectedLesson.grade}
            </p>
          ) : null}
          {selectedLesson.topic ? (
            <p className="mt-1 text-sm text-text-muted">
              {m.teacherSpace.lessonTopicLabel}: {selectedLesson.topic}
            </p>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={busyKey === `${selectedLesson.id}:pdf`}
              onClick={() => void handleLessonDownload(selectedLesson.id, "pdf")}
            >
              {m.teacherSpace.lessonExportPdf}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={busyKey === `${selectedLesson.id}:docx`}
              onClick={() => void handleLessonDownload(selectedLesson.id, "docx")}
            >
              {m.teacherSpace.lessonExportDocx}
            </Button>
          </div>

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.teacherSpace.objectivesTitle}</h3>
          <ul className="mt-2 list-decimal space-y-1 pe-5 text-sm text-text">
            {selectedLesson.plan.objectives.map((item, index) => (
              <li key={`objective-${index}`}>{item}</li>
            ))}
          </ul>

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.teacherSpace.outlineTitle}</h3>
          <ul className="mt-2 list-decimal space-y-1 pe-5 text-sm text-text">
            {selectedLesson.plan.outline.map((item, index) => (
              <li key={`outline-${index}`}>{item}</li>
            ))}
          </ul>

          {selectedLesson.plan.activities && selectedLesson.plan.activities.length > 0 ? (
            <>
              <h3 className="mt-6 text-sm font-extrabold text-text">{m.teacherSpace.activitiesTitle}</h3>
              <ul className="mt-2 list-decimal space-y-1 pe-5 text-sm text-text">
                {selectedLesson.plan.activities.map((item, index) => (
                  <li key={`activity-${index}`}>{item}</li>
                ))}
              </ul>
            </>
          ) : null}

          {selectedLesson.plan.assessment ? (
            <p className="mt-4 text-sm text-text">
              <span className="font-bold">{m.teacherSpace.assessmentLabel}:</span> {selectedLesson.plan.assessment}
            </p>
          ) : null}

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.teacherSpace.worksheetTitle}</h3>
          <ul className="mt-2 space-y-1.5 pe-5 text-sm text-text">
            {selectedLesson.worksheet.map((item, index) => (
              <li key={`worksheet-${index}`} className="rounded-[12px] bg-surface-2/55 px-3 py-2">
                {formatNumber(index + 1, locale)}. {item.prompt}
              </li>
            ))}
          </ul>

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.teacherSpace.answerKeyTitle}</h3>
          <ul className="mt-2 space-y-1.5 pe-5 text-sm text-text">
            {selectedLesson.worksheet.map((item, index) => (
              <li key={`answer-${index}`} className="rounded-[12px] bg-primary-soft px-3 py-2">
                {formatNumber(index + 1, locale)}. {item.prompt} — {item.answer}
              </li>
            ))}
          </ul>

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.teacherSpace.quizTitle}</h3>
          {selectedLesson.quiz.length === 0 ? (
            <p className="mt-2 text-sm text-text-muted">{m.teacherSpace.lessonQuizEmpty}</p>
          ) : (
            <ol className="mt-2 space-y-3 text-sm text-text">
              {selectedLesson.quiz.map((item, index) => (
                <li key={`quiz-${index}`} className="rounded-[14px] border border-border bg-surface-2/35 px-4 py-3">
                  <p className="font-bold">
                    {formatNumber(index + 1, locale)}. {item.question}
                  </p>
                  <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                    {item.options.map((option, optionIndex) => (
                      <li
                        key={`quiz-${index}-option-${optionIndex}`}
                        className={
                          optionIndex === item.correctIndex
                            ? "rounded-[10px] bg-primary-soft px-3 py-1.5 text-text"
                            : "rounded-[10px] bg-surface-2/55 px-3 py-1.5 text-text"
                        }
                      >
                        {formatNumber(optionIndex + 1, locale)}) {option}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}

          {selectedLesson.quiz.length > 0 ? (
            <>
              <h3 className="mt-6 text-sm font-extrabold text-text">{m.teacherSpace.quizAnswerKeyTitle}</h3>
              <ul className="mt-2 space-y-1.5 pe-5 text-sm text-text">
                {selectedLesson.quiz.map((item, index) => (
                  <li key={`quiz-answer-${index}`} className="rounded-[12px] bg-primary-soft px-3 py-2">
                    {formatNumber(index + 1, locale)}. {m.teacherSpace.quizCorrectOption}: {item.options[item.correctIndex] ?? "—"}
                    {item.explanation ? ` — ${m.teacherSpace.quizExplanationLabel}: ${item.explanation}` : ""}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Card>
        </Reveal>
      ) : selected && isTeacher ? (
        <Reveal y={12}>
        <Card className="relative overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>{selected.name}</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
              {m.teacherSpace.backButton}
            </Button>
          </div>

          {joinCodeShown?.classId === selected.id ? (
            <div className="mt-4 rounded-[14px] border border-primary/25 bg-primary-soft p-4">
              <p className="text-xs text-text-muted">{m.teacherSpace.joinCodeHint}</p>
              <p dir="ltr" className="mt-2 text-2xl font-extrabold tracking-[0.3em] text-primary">
                {joinCodeShown.code}
              </p>
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" loading={regenerating} disabled={teacherDisabled} onClick={() => void regenerate(selected.id)}>
              {m.teacherSpace.regenerateButton}
            </Button>
            <Button variant="secondary" size="sm" loading={busyKey === `${selected.id}:pdf`} onClick={() => void handleDownload(selected.id, "pdf")}>
              {m.teacherSpace.exportPdf}
            </Button>
            <Button variant="secondary" size="sm" loading={busyKey === `${selected.id}:docx`} onClick={() => void handleDownload(selected.id, "docx")}>
              {m.teacherSpace.exportDocx}
            </Button>
          </div>

          <h3 className="mt-6 text-sm font-extrabold text-text">{m.teacherSpace.membersTitle}</h3>
          {selected.members.length === 0 ? (
            <p className="mt-2 text-sm text-text-muted">{m.teacherSpace.noMembers}</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {selected.members.map((member) => {
                const removeKey = `${selected.id}:${member.student.id}`;
                return (
                  <li key={member.student.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-surface-2/35 px-4 py-3">
                    <div>
                      <p className="text-sm font-bold text-text">
                        {member.student.name ?? ""} {member.student.grade ? `· ${member.student.grade}` : ""}
                      </p>
                      <p className="text-xs text-text-muted">
                        <Icon name="flame" size={12} className="inline text-streak" /> {formatNumber(member.streakDays, locale)}{" "}
                        {m.teacherSpace.streakLabel} · {formatNumber(member.masteredCount, locale)}/{formatNumber(member.totalTopics, locale)}{" "}
                        {m.teacherSpace.masteredLabel}
                        {member.lastQuizScore !== null
                          ? ` · ${m.teacherSpace.lastScoreLabel}: ${formatNumber(member.lastQuizScore, locale)}٪`
                          : ""}
                      </p>
                    </div>
                    {confirmRemoveKey === removeKey ? (
                      <span className="flex items-center gap-2">
                        <Button variant="danger" size="sm" loading={busyKey === removeKey} onClick={() => void removeMember(selected.id, member.student.id)}>
                          {m.common.confirm}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirmRemoveKey(null)}>
                          {m.common.cancel}
                        </Button>
                      </span>
                    ) : (
                      <Button variant="ghost" size="sm" disabled={teacherDisabled} onClick={() => setConfirmRemoveKey(removeKey)}>
                        {m.teacherSpace.removeButton}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-6 border-t border-border/70 pt-5">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-text">
              <Icon name="target" size={16} className="text-warning" />
              {m.teacherSpace.weakPointsTitle}
            </h3>
            <p className="mt-1 text-xs leading-6 text-text-muted">{m.teacherSpace.weakPointsHint}</p>
            {selected.weakPoints && !selected.weakPoints.available ? (
              <p className="mt-3 rounded-[12px] border border-dashed border-border bg-surface-2/40 px-3 py-2.5 text-xs text-text-muted">
                {fill(m.teacherSpace.weakPointsNeedMore, {
                  count: formatNumber(selected.weakPoints.minStudents, locale),
                })}
              </p>
            ) : selected.weakPoints && selected.weakPoints.items.length === 0 ? (
              <p className="mt-3 text-xs text-text-muted">{m.teacherSpace.weakPointsEmpty}</p>
            ) : selected.weakPoints ? (
              <ul className="mt-3 space-y-2">
                {selected.weakPoints.items.map((item, index) => (
                  <li
                    key={`weak-${index}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-border bg-surface-2/35 px-3 py-2.5 text-xs"
                  >
                    <span className="min-w-0 flex-1 font-semibold text-text">{item.prompt}</span>
                    <span className="flex shrink-0 flex-wrap gap-1.5 text-[11px] text-text-muted">
                      <span className="rounded-full border border-warning/25 bg-warning/10 px-2 py-0.5">
                        {fill(m.teacherSpace.weakPointsStudents, {
                          count: formatNumber(item.studentsCount, locale),
                        })}
                      </span>
                      <span className="rounded-full border border-border px-2 py-0.5">
                        {fill(m.teacherSpace.weakPointsWrongs, {
                          count: formatNumber(item.wrongTotal, locale),
                        })}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="mt-6 border-t border-border/70 pt-5">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-text">
              <Icon name="edit" size={16} className="text-link" />
              {m.teacherSpace.writingTitle}
            </h3>
            <p className="mt-1 text-xs leading-6 text-text-muted">{m.teacherSpace.writingHint}</p>
            {writings.length === 0 ? (
              <p className="mt-3 text-xs text-text-muted">{m.teacherSpace.writingEmpty}</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {writings.map((item) => {
                  const draft = writingDrafts[item.id] ?? { score: "", feedback: item.teacherFeedback ?? "" };
                  return (
                    <li key={item.id} className="rounded-[14px] border border-border bg-surface-2/35 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-text">
                            {item.studentName ?? "—"} · {item.topic}
                          </p>
                          <p className="mt-0.5 text-[11px] text-text-muted">
                            {m.teacherSpace.writingAiScore}: {formatNumber(item.score, locale)}
                          </p>
                        </div>
                        {item.teacherReviewedAt ? (
                          <span className="rounded-full border border-aqua/30 bg-aqua/10 px-2.5 py-1 text-[11px] font-bold text-aqua">
                            {m.teacherSpace.writingReviewed}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-xs leading-7 text-text-muted">{item.text}</p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-[140px_1fr]">
                        <Input
                          label={m.teacherSpace.writingTeacherScoreLabel}
                          type="number"
                          min={0}
                          max={100}
                          value={draft.score}
                          onChange={(event) =>
                            setWritingDrafts((current) => ({
                              ...current,
                              [item.id]: { ...draft, score: event.target.value },
                            }))
                          }
                        />
                        <label className="flex flex-col gap-1.5 text-xs font-semibold text-text-muted">
                          {m.teacherSpace.writingFeedbackLabel}
                          <textarea
                            value={draft.feedback}
                            onChange={(event) =>
                              setWritingDrafts((current) => ({
                                ...current,
                                [item.id]: { ...draft, feedback: event.target.value },
                              }))
                            }
                            rows={2}
                            placeholder={m.teacherSpace.writingFeedbackPlaceholder}
                            className="w-full rounded-[12px] border border-border bg-surface-2/50 px-3 py-2 text-sm text-text placeholder:text-text-muted/70 focus:border-primary focus:bg-surface focus:outline-none"
                          />
                        </label>
                      </div>
                      <Button
                        className="mt-2"
                        size="sm"
                        loading={writingBusyId === item.id}
                        onClick={() => void submitWritingReview(item.id)}
                      >
                        {m.teacherSpace.writingSubmitReview}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>
        </Reveal>
      ) : isTeacher ? (
        <>
          <Card>
            <CardTitle>{m.teacherSpace.createTitle}</CardTitle>
            <form onSubmit={handleCreate} className="mt-4 flex flex-wrap items-end gap-3" noValidate>
              <Input
                label={m.teacherSpace.classNameLabel}
                placeholder={m.teacherSpace.classNamePlaceholder}
                value={className}
                onChange={(event) => setClassName(event.target.value)}
                maxLength={80}
                required
              />
              <Button type="submit" loading={creating} disabled={teacherDisabled}>
                {m.teacherSpace.createButton}
              </Button>
            </form>
            {joinCodeShown ? (
              <div className="mt-4 rounded-[14px] border border-primary/25 bg-primary-soft p-4">
                <p className="text-xs text-text-muted">{m.teacherSpace.joinCodeHint}</p>
                <p dir="ltr" className="mt-2 text-2xl font-extrabold tracking-[0.3em] text-primary">
                  {joinCodeShown.code}
                </p>
              </div>
            ) : null}
          </Card>

          <Card>
            <CardTitle>{m.teacherSpace.lessonsTitle}</CardTitle>
            <CardDescription>{m.teacherSpace.lessonsSubtitle}</CardDescription>
            <form onSubmit={handleCreateLesson} className="mt-4 space-y-4" noValidate>
              <Input
                label={m.teacherSpace.lessonTitleLabel}
                placeholder={m.teacherSpace.lessonTitlePlaceholder}
                value={lessonTitle}
                onChange={(event) => setLessonTitle(event.target.value)}
                maxLength={120}
                required
              />
              <Input
                label={m.teacherSpace.lessonGradeLabel}
                value={lessonGrade}
                onChange={(event) => setLessonGrade(event.target.value)}
                maxLength={40}
              />
              <Input
                label={m.teacherSpace.lessonTopicLabel}
                value={lessonTopic}
                onChange={(event) => setLessonTopic(event.target.value)}
                maxLength={120}
              />
              <div className="flex flex-col gap-1.5">
                <label htmlFor="lesson-material" className="text-sm font-semibold text-text">
                  {m.teacherSpace.lessonMaterialLabel}
                </label>
                <select
                  id="lesson-material"
                  value={lessonMaterialId}
                  onChange={(event) => setLessonMaterialId(event.target.value)}
                  className="w-full rounded-md border border-border bg-surface px-3.5 py-2.5 text-sm text-text transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="">{m.teacherSpace.lessonMaterialNone}</option>
                  {materials.map((material) => (
                    <option key={material.id} value={material.id}>
                      {material.title}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-text-muted">
                  {lessonMaterialId ? m.teacherSpace.lessonMaterialSelectedHint : m.teacherSpace.lessonMaterialHint}{" "}
                  <Link href="/a/materials" className="font-semibold text-primary underline-offset-2 hover:underline">
                    {m.teacherSpace.lessonUploadLink}
                  </Link>
                </p>
              </div>
              {lessonMaterialId ? null : (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lesson-source-text" className="text-sm font-semibold text-text">
                    {m.teacherSpace.lessonSourceLabel}
                  </label>
                  <textarea
                    id="lesson-source-text"
                    required
                    rows={8}
                    maxLength={12000}
                    placeholder={m.teacherSpace.lessonSourcePlaceholder}
                    value={lessonText}
                    onChange={(event) => setLessonText(event.target.value)}
                    className="w-full rounded-md border border-border bg-surface px-3.5 py-2.5 text-sm leading-7 text-text placeholder:text-text-muted/70 transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>
              )}
              <Button type="submit" loading={creatingLesson} disabled={teacherDisabled || lessonsDisabled}>
                {m.teacherSpace.createLessonButton}
              </Button>
            </form>

            <h3 className="mt-6 text-sm font-extrabold text-text">{m.teacherSpace.lessonsTitle}</h3>
            {lessons.length === 0 ? (
              <CardDescription>{m.teacherSpace.lessonsEmpty}</CardDescription>
            ) : (
              <ul className="mt-3 space-y-2">
                {lessons.map((lesson) => (
                  <li key={lesson.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-border bg-surface-2/35 px-4 py-3">
                    <div>
                      <p className="text-sm font-bold text-text">{lesson.title}</p>
                      {lesson.grade ? <p className="text-xs text-text-muted">{lesson.grade}</p> : null}
                    </div>
                    <Button variant="secondary" size="sm" loading={lessonDetailId === lesson.id} onClick={() => void openLesson(lesson.id)}>
                      {m.teacherSpace.viewLessonButton}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardTitle>{m.teacherSpace.myClassesTitle}</CardTitle>
            {classes.length === 0 ? (
              <CardDescription>{m.teacherSpace.noClasses}</CardDescription>
            ) : (
              <ul className="mt-4 space-y-2">
                {classes.map((klass) => (
                  <li key={klass.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-border bg-surface-2/35 px-4 py-3">
                    <div>
                      <p className="text-sm font-bold text-text">{klass.name}</p>
                      <p className="text-xs text-text-muted">
                        {formatNumber(klass.memberCount, locale)} {m.teacherSpace.memberCountLabel}
                      </p>
                    </div>
                    <Button variant="secondary" size="sm" loading={detailId === klass.id} onClick={() => void openDetail(klass.id)}>
                      {m.teacherSpace.viewButton}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      ) : (
        <>
          <Card>
            <CardTitle>{m.teacherSpace.notTeacherTitle}</CardTitle>
            <CardDescription>{m.teacherSpace.notTeacherBody}</CardDescription>
            {hasPendingTeacherRequest ? (
              <Alert tone="info">{m.teacherSpace.requestPending}</Alert>
            ) : (
              <div className="mt-4">
                <Button variant="secondary" loading={requesting} disabled={teacherDisabled} onClick={() => void handleRequestRole()}>
                  {m.teacherSpace.requestButton}
                </Button>
              </div>
            )}
          </Card>

          <Card>
            <CardTitle>{m.teacherSpace.joinTitle}</CardTitle>
            <CardDescription>{m.teacherSpace.joinHint}</CardDescription>
            <form onSubmit={handleJoin} className="mt-4 flex flex-wrap items-end gap-3" noValidate>
              <Input
                label={m.teacherSpace.joinCodeInputLabel}
                dir="ltr"
                value={joinInput}
                onChange={(event) => setJoinInput(event.target.value.toUpperCase())}
                maxLength={6}
                required
              />
              <Button type="submit" loading={joining} disabled={teacherDisabled}>
                {m.teacherSpace.joinButton}
              </Button>
            </form>
          </Card>

          <Card>
            <CardTitle>{m.teacherSpace.myMembershipsTitle}</CardTitle>
            {memberships.length === 0 ? (
              <CardDescription>{m.teacherSpace.noMemberships}</CardDescription>
            ) : (
              <ul className="mt-2 space-y-2 text-sm">
                {memberships.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-surface-2/55 px-3 py-2">
                    <span className="font-bold text-text">{entry.name}</span>
                    <span className="text-text-muted">
                      {m.teacherSpace.teacherLabel}: {entry.teacherName ?? ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
