"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { ChatActionButton, ChatBubble } from "@/components/chat/ChatBubble";
import { SchoolImage } from "@/components/school/SchoolImage";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { Composer } from "@/components/chat/Composer";
import { MessageFeedback } from "@/components/chat/MessageFeedback";
import { ThreadsPanel } from "@/components/chat/ThreadsPanel";
import { WelcomePanel } from "@/components/chat/WelcomePanel";
import { ApiError, apiFetch, apiStream, apiUploadForm, uploadMaterialFile, type UploadProgress } from "@/lib/api";
import { parseEventMessage, parseUsage, type ChatUsage } from "@/lib/chat-stream";
import { cn } from "@/lib/cn";
import { errorMessage, formatBytes, formatPercent, uploadPercent } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import { extractTokenText, readSse } from "@/lib/sse";
import type { ChatSource, ChatThread, Material } from "@/lib/types";
import type {
  SchoolChatMessage,
  SchoolChatResponse,
  SchoolChatSource,
  SchoolTeachingStyle,
  SchoolThreadSummary,
} from "@/lib/school-types";

const STYLES: SchoolTeachingStyle[] = ["simple", "complete", "concise", "example", "socratic"];

const selectClass =
  "h-12 rounded-[11px] border border-border bg-surface-2/45 px-3 text-xs text-text focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/12 sm:h-9";

interface SchoolDonePayload {
  messageId?: string;
  userMessageId?: string;
  sources?: SchoolChatSource[];
  notFound?: boolean;
  outsideOffered?: boolean;
  outsideBook?: boolean;
  style?: SchoolTeachingStyle;
  suggestedStyle?: { style: SchoolTeachingStyle; reason: string } | null;
}

function parseDonePayload(data: string): SchoolDonePayload {
  try {
    const parsed = JSON.parse(data) as SchoolDonePayload;
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function toChatSources(sources: SchoolChatSource[]): ChatSource[] {
  return sources
    .filter((source) => source.type !== "image" && source.index !== undefined)
    .map((source) => ({
      index: source.index ?? 0,
      materialId: source.lessonId || source.bookId,
      title: source.lessonTitle ? `${source.bookTitle ?? ""} — ${source.lessonTitle}` : (source.bookTitle ?? ""),
      ...(source.page ? { page: source.page } : {}),
    }));
}

/** تصاویر مرتبط با منابع پاسخ؛ فقط تصویرهای درس‌های بازیابی‌شده که API برگردانده است. */
function SchoolSourceImages({ sources }: { sources: SchoolChatSource[] }) {
  const images = sources.filter((source) => source.type === "image" && source.assetId && source.contentUrl);
  if (images.length === 0) return null;
  const seen = new Set<string>();
  const unique = images.filter((image) => {
    if (seen.has(image.assetId!)) return false;
    seen.add(image.assetId!);
    return true;
  });
  return (
    <div className="mt-2 flex flex-wrap gap-3">
      {unique.map((image) => (
        <SchoolImage
          key={image.assetId}
          src={image.contentUrl!}
          alt={image.alt ?? ""}
          caption={image.caption}
          className="max-w-[220px]"
        />
      ))}
    </div>
  );
}

export default function SchoolChatPage() {
  const m = useMessages();
  const locale = useLocale();
  const t = m.school;
  const router = useRouter();
  const { toast } = useToast();
  const params = useParams<{ threadId: string }>();
  const threadId = params?.threadId ?? "";

  const [threads, setThreads] = useState<SchoolThreadSummary[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [creatingThread, setCreatingThread] = useState(false);
  const [threadsOpen, setThreadsOpen] = useState(false);

  const [thread, setThread] = useState<SchoolThreadSummary | null>(null);
  const [messages, setMessages] = useState<SchoolChatMessage[]>([]);
  const [style, setStyle] = useState<SchoolTeachingStyle>("simple");
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [pendingUserMaterials, setPendingUserMaterials] = useState<{ id: string; title: string }[] | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<{ id: string; title: string } | null>(null);
  const [attachUploading, setAttachUploading] = useState(false);
  const [attachProgress, setAttachProgress] = useState<UploadProgress | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [mediaProgressEnabled, setMediaProgressEnabled] = useState(true);
  const [voiceInputEnabled, setVoiceInputEnabled] = useState(false);
  const [usage, setUsage] = useState<ChatUsage | null>(null);
  const [outsidePermissionFor, setOutsidePermissionFor] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<{ style: SchoolTeachingStyle; reason: string } | null>(null);
  const [styleBusy, setStyleBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [showJump, setShowJump] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  const threadIdRef = useRef<string>(threadId);
  const skipLoadRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const autoScrollLockUntilRef = useRef(0);

  const styleLabels: Record<SchoolTeachingStyle, string> = {
    simple: t.styleSimple,
    complete: t.styleComplete,
    concise: t.styleConcise,
    example: t.styleExample,
    socratic: t.styleSocratic,
  };

  function lockAutoScroll(ms: number) {
    autoScrollLockUntilRef.current = Math.max(autoScrollLockUntilRef.current, Date.now() + ms);
  }

  useEffect(() => {
    threadIdRef.current = threadId;
  }, [threadId]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ mediaProgressEnabled?: boolean }>("/meta/materials-upload", { auth: false })
      .then((settings) => {
        if (!cancelled && typeof settings.mediaProgressEnabled === "boolean") {
          setMediaProgressEnabled(settings.mediaProgressEnabled);
        }
      })
      .catch(() => {
        // پیش‌فرض روشن می‌ماند.
      });
    apiFetch<{ voiceInputEnabled?: boolean }>("/meta/chat", { auth: false })
      .then((settings) => {
        if (!cancelled) setVoiceInputEnabled(settings.voiceInputEnabled === true);
      })
      .catch(() => {
        // بی‌خبری از تنظیم یعنی دکمهٔ صدا نمایش داده نمی‌شود.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!threadsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setThreadsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [threadsOpen]);

  async function transcribeVoice(blob: Blob): Promise<string> {
    const type = blob.type.toLowerCase();
    const extension = type.includes("mp4") || type.includes("m4a")
      ? "m4a"
      : type.includes("ogg")
        ? "ogg"
        : type.includes("wav")
          ? "wav"
          : "webm";
    const form = new FormData();
    form.append("file", blob, `voice.${extension}`);
    const result = await apiUploadForm<{ text: string }>("/chat/transcribe", form);
    return result.text;
  }

  async function handleAttachFile(file: File) {
    if (attachUploading || streaming) return;
    setAttachError(null);
    setAttachUploading(true);
    if (mediaProgressEnabled) {
      setAttachProgress({ loaded: 0, total: file.size, lengthComputable: true });
    }
    try {
      let material = await uploadMaterialFile(file, {
        onProgress: mediaProgressEnabled ? setAttachProgress : undefined,
      });
      for (let attempt = 0; attempt < 45 && material.status !== "ready" && material.status !== "failed"; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        material = await apiFetch<Material>(`/materials/${material.id}`);
      }
      if (material.status === "ready") {
        setPendingAttachment({ id: material.id, title: material.title });
      } else {
        setAttachError(m.chat.attachFailed);
      }
    } catch (attachFailure) {
      setAttachError(errorMessage(attachFailure, m.chat.attachFailed));
    } finally {
      setAttachUploading(false);
      setAttachProgress(null);
    }
  }

  async function loadThreads(searchQuery = "") {
    setThreadsLoading(true);
    setThreadsError(null);
    try {
      const q = searchQuery.trim();
      const result = await apiFetch<{ items: SchoolThreadSummary[] }>(
        `/school/threads${q ? `?q=${encodeURIComponent(q)}` : ""}`,
      );
      setThreads(result.items);
    } catch (loadError) {
      setThreadsError(errorMessage(loadError, m.chat.errorThreads));
    } finally {
      setThreadsLoading(false);
    }
  }

  useEffect(() => {
    void loadThreads();
    // فقط یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const skipSearchLoadRef = useRef(true);
  useEffect(() => {
    if (skipSearchLoadRef.current) {
      skipSearchLoadRef.current = false;
      return;
    }
    const timer = setTimeout(() => void loadThreads(search), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    if (!threadId) return;
    if (streaming) {
      abortRef.current?.abort();
      setStreaming(false);
      setStreamText("");
      setPendingUser(null);
      setPendingUserMaterials(null);
    }
    if (skipLoadRef.current === threadId) {
      skipLoadRef.current = null;
    }
    let cancelled = false;
    setMessagesLoading(true);
    setError(null);
    setMessages([]);
    setOutsidePermissionFor(null);
    setSuggestion(null);
    apiFetch<SchoolChatResponse>(`/school/threads/${threadId}/messages`)
      .then((data) => {
        if (cancelled) return;
        setThread(data.thread);
        setMessages(data.messages);
        setStyle(data.thread.teachingStyle ?? "simple");
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(errorMessage(loadError, t.threadNotFound));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setMessagesLoading(false);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // streaming عمداً در وابستگی نیست تا تغییر وضعیت ارسال، گفتگو را دوباره نخواند.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId, reloadKey]);

  useEffect(() => {
    nearBottomRef.current = true;
    setShowJump(false);
    lockAutoScroll(250);
  }, [threadId]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (messagesLoading) {
      lockAutoScroll(300);
      return;
    }
    if (messages.length === 0 && !pendingUser && !streaming) {
      element.scrollTop = 0;
      return;
    }
    if (!nearBottomRef.current) return;
    element.scrollTop = element.scrollHeight;
  }, [threadId, messages.length, messagesLoading, pendingUser, streaming, streamText]);

  function handleScroll() {
    if (Date.now() < autoScrollLockUntilRef.current) return;
    const element = scrollRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    const near = distance < 120;
    nearBottomRef.current = near;
    setShowJump((current) => (current === !near ? current : !near));
  }

  function scrollToLatest() {
    const element = scrollRef.current;
    if (!element) return;
    nearBottomRef.current = true;
    setShowJump(false);
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    lockAutoScroll(reduced ? 100 : 600);
    element.scrollTo({ top: element.scrollHeight, behavior: reduced ? "auto" : "smooth" });
  }

  async function changeStyle(next: SchoolTeachingStyle) {
    setStyleBusy(true);
    setSendError(null);
    try {
      await apiFetch(`/school/threads/${threadId}/context`, {
        method: "PATCH",
        body: { teachingStyle: next },
      });
      setStyle(next);
      setSuggestion(null);
    } catch (changeError) {
      setSendError(errorMessage(changeError, m.common.error));
    } finally {
      setStyleBusy(false);
    }
  }

  async function renameThread(id: string, title: string): Promise<boolean> {
    try {
      const updated = await apiFetch<{ title: string }>(`/school/threads/${id}/context`, {
        method: "PATCH",
        body: { title },
      });
      setThreads((current) => current.map((item) => (item.id === id ? { ...item, title: updated.title } : item)));
      setThread((current) => (current && current.id === id ? { ...current, title: updated.title } : current));
      return true;
    } catch (renameError) {
      toast(errorMessage(renameError, m.chat.renameThreadError), "error");
      return false;
    }
  }

  async function toggleThreadPin(id: string, pinned: boolean): Promise<boolean> {
    try {
      const updated = await apiFetch<{ pinned: boolean; pinnedAt: string | null }>(`/school/threads/${id}/context`, {
        method: "PATCH",
        body: { pinned },
      });
      setThreads((current) => {
        const next = current.map((item) =>
          item.id === id ? { ...item, pinned: updated.pinned, pinnedAt: updated.pinnedAt } : item,
        );
        return [...next.filter((item) => item.pinned), ...next.filter((item) => !item.pinned)];
      });
      return true;
    } catch (pinError) {
      toast(errorMessage(pinError, m.chat.pinThreadError), "error");
      return false;
    }
  }

  async function deleteThread(id: string): Promise<boolean> {
    try {
      await apiFetch<void>(`/school/threads/${id}`, { method: "DELETE" });
      setThreads((current) => current.filter((item) => item.id !== id));
      if (threadIdRef.current === id) {
        if (streaming) abortRef.current?.abort();
        setStreaming(false);
        setStreamText("");
        setPendingUser(null);
        setMessages([]);
        const next = threads.find((item) => item.id !== id);
        router.push(next ? `/a/school/chat/${next.id}` : "/a/school");
      }
      return true;
    } catch (deleteError) {
      toast(errorMessage(deleteError, m.chat.deleteThreadError), "error");
      return false;
    }
  }

  function selectThread(id: string) {
    setThreadsOpen(false);
    if (id === threadIdRef.current) return;
    if (streaming) abortRef.current?.abort();
    router.push(`/a/school/chat/${id}`);
  }

  async function createThread(): Promise<void> {
    const bookId = thread?.bookId;
    if (!bookId) {
      setSendError(t.threadNotFound);
      return;
    }
    setCreatingThread(true);
    setSendError(null);
    try {
      const created = await apiFetch<{ id: string }>("/school/threads", {
        method: "POST",
        body: { bookId, teachingStyle: style, title: t.newThread },
      });
      skipLoadRef.current = created.id;
      await loadThreads(search);
      setThreadsOpen(false);
      setDraft("");
      setPendingAttachment(null);
      setOutsidePermissionFor(null);
      setSuggestion(null);
      router.push(`/a/school/chat/${created.id}`);
    } catch (createError) {
      setSendError(errorMessage(createError, m.common.error));
    } finally {
      setCreatingThread(false);
    }
  }

  async function copyMessage(content: string) {
    try {
      await navigator.clipboard.writeText(content);
      toast(m.chat.copied, "success");
    } catch {
      toast(m.common.error, "error");
    }
  }

  async function sendMessage(rawContent?: string, outside = false) {
    const activeId = threadIdRef.current;
    const attachment = pendingAttachment;
    let content = (rawContent ?? draft).trim();
    if (!content && attachment) content = m.chat.attachDefaultQuestion;
    if (!content || streaming || !activeId) return;
    setSendError(null);
    setError(null);
    setOutsidePermissionFor(null);
    setSuggestion(null);

    if (rawContent === undefined) setDraft("");
    setPendingAttachment(null);
    setPendingUser(content);
    setPendingUserMaterials(attachment ? [attachment] : null);
    setStreaming(true);
    setStreamText("");
    stopRequestedRef.current = false;
    nearBottomRef.current = true;
    setShowJump(false);

    const controller = new AbortController();
    abortRef.current = controller;
    let full = "";
    let failed = false;
    let donePayload: SchoolDonePayload | null = null;

    try {
      const response = await apiStream(
        `/school/threads/${activeId}/messages/stream`,
        {
          content,
          outside,
          ...(attachment ? { materialIds: [attachment.id] } : {}),
        },
        controller.signal,
      );
      for await (const event of readSse(response)) {
        if (event.event === "token") {
          const text = extractTokenText(event.data);
          if (text) {
            full += text;
            setStreamText(full);
          }
        } else if (event.event === "usage") {
          const parsed = parseUsage(event.data);
          if (parsed) setUsage(parsed);
        } else if (event.event === "error") {
          if (stopRequestedRef.current) break;
          throw new Error(parseEventMessage(event.data) ?? m.chat.errorStream);
        } else if (event.event === "done") {
          donePayload = parseDonePayload(event.data);
          if (!full && donePayload.messageId) {
            // متن نهایی در رویداد done نیست؛ متن جریان‌یافته تا اینجا نمایش داده شده است.
          }
          break;
        } else if (event.event === "message") {
          if (event.data === "[DONE]") break;
          const text = extractTokenText(event.data);
          if (text) {
            full += text;
            setStreamText(full);
          }
        }
      }
    } catch (sendFailure) {
      if (!controller.signal.aborted && !stopRequestedRef.current) {
        failed = true;
        setSendError(
          sendFailure instanceof ApiError && sendFailure.status === 429
            ? m.chat.limitReached
            : errorMessage(sendFailure, m.chat.errorSend),
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      if (failed) {
        if (rawContent === undefined) setDraft(content);
        if (attachment) setPendingAttachment(attachment);
        setPendingUser(null);
        setPendingUserMaterials(null);
        setStreamText("");
      } else if (threadIdRef.current === activeId) {
        const now = new Date().toISOString();
        const stopped = stopRequestedRef.current;
        const sources = donePayload?.sources ?? [];
        const meta = {
          ...(donePayload?.notFound ? { notFound: true } : {}),
          ...(donePayload?.outsideOffered ? { outsideOffered: true } : {}),
          ...(donePayload?.outsideBook ? { outsideBook: true } : {}),
          ...(donePayload?.style ? { style: donePayload.style } : {}),
        };
        setMessages((current) => [
          ...current,
          {
            id: donePayload?.userMessageId || `local-user-${now}`,
            role: "user",
            content,
            createdAt: now,
            meta: {},
            sources: [],
            ...(attachment ? { materials: [attachment] } : {}),
          },
          ...(full || stopped
            ? [
                {
                  id: donePayload?.messageId || `local-ai-${now}`,
                  role: "assistant" as const,
                  content: full,
                  createdAt: now,
                  meta,
                  sources,
                  ...(stopped ? { partial: true } : {}),
                },
              ]
            : []),
        ]);
        setPendingUser(null);
        setPendingUserMaterials(null);
        setStreamText("");
        if (!stopped) {
          setOutsidePermissionFor(donePayload?.outsideOffered && !outside ? content : null);
          const suggested = donePayload?.suggestedStyle ?? null;
          if (suggested && suggested.style !== style) setSuggestion(suggested);
        }
      }
    }
  }

  async function stopStreaming() {
    stopRequestedRef.current = true;
    const activeId = threadIdRef.current;
    if (activeId) {
      try {
        await apiFetch(`/school/threads/${activeId}/stop`, { method: "POST", body: {} });
      } catch {
        // اگر اعلام توقف نرسد، قطع محلی در هر حال انجام می‌شود.
      }
    }
    abortRef.current?.abort();
  }

  const chatThreads: ChatThread[] = threads.map((item) => ({
    id: item.id,
    title: item.title,
    createdAt: item.createdAt ?? "",
    lastMessageAt: item.lastMessageAt ?? item.updatedAt,
    pinned: Boolean(item.pinned),
    pinnedAt: item.pinnedAt ?? null,
  }));

  const panelProps = {
    threads: chatThreads,
    activeId: threadId,
    loading: threadsLoading,
    error: threadsError,
    creating: creatingThread,
    search,
    onSearch: setSearch,
    onSelect: selectThread,
    onNew: () => void createThread(),
    onRetry: () => void loadThreads(search),
    onRename: renameThread,
    onDelete: deleteThread,
    onTogglePin: toggleThreadPin,
  };

  const showWelcome = !messagesLoading && !pendingUser && !streaming && messages.length === 0 && !error;
  const hasConversation = Boolean(pendingUser || streaming || messages.length > 0);

  if (loading && !thread && !error) {
    return (
      <div className="page-container">
        <SkeletonRows rows={5} />
      </div>
    );
  }

  return (
    <div className="chat-shell flex min-w-0 gap-3 overflow-hidden p-1.5 sm:p-3">
      <aside className="hidden w-[240px] min-w-0 shrink-0 overflow-hidden rounded-[22px] border border-border/70 bg-surface/35 shadow-card backdrop-blur-xl md:flex xl:w-[260px]">
        <ThreadsPanel {...panelProps} />
      </aside>

      <AnimatePresence>
        {threadsOpen ? (
          <motion.div
            key="school-threads-drawer"
            className="fixed inset-0 z-[60] md:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <button
              type="button"
              aria-label={m.common.close}
              onClick={() => setThreadsOpen(false)}
              className="absolute inset-0 bg-overlay/65 backdrop-blur-sm"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={m.chat.threads}
              initial={{ x: -56, opacity: 0.6 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -56, opacity: 0 }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
              className="absolute inset-y-0 end-0 flex w-[min(280px,84vw)] flex-col border-s border-border bg-bg shadow-2xl"
            >
              <div className="min-h-0 flex-1">
                <ThreadsPanel {...panelProps} onClose={() => setThreadsOpen(false)} />
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <section className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[22px] border border-border/70 bg-surface/35 bg-chat-canvas shadow-card">
          <ChatHeader
            hint={m.chat.hint}
            threadTitle={thread?.title ?? null}
            hasActiveThread={Boolean(thread)}
            streaming={streaming}
            usage={usage}
            threadCount={threads.length}
            creatingThread={creatingThread}
            threadsOpen={threadsOpen}
            onOpenThreads={() => setThreadsOpen(true)}
            onNewThread={() => void createThread()}
          />

          <div className="flex flex-nowrap items-center justify-between gap-2 border-b border-border/70 px-4 py-1.5 sm:flex-wrap sm:px-5 sm:py-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap sm:flex-initial sm:flex-wrap sm:overflow-visible sm:whitespace-normal">
              <Badge tone="primary">{t.chatTitle}</Badge>
              {thread ? (
                <>
                  <Badge>{thread.bookTitle ?? "—"}</Badge>
                  {thread.chapterTitle ? <Badge>{thread.chapterTitle}</Badge> : null}
                  {thread.lessonTitle ? <Badge>{thread.lessonTitle}</Badge> : null}
                  <Badge className="hidden sm:inline-flex">{t.adminEdition} {thread.edition ?? "—"}</Badge>
                </>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2 sm:flex-wrap sm:shrink">
              {thread?.bookId ? (
                <Link href={`/a/school/books/${thread.bookId}`} className={buttonClasses({ variant: "ghost", size: "sm", className: "h-12 sm:h-9" })}>
                  {t.chatBack}
                </Link>
              ) : null}
              <label className="flex items-center gap-1.5 text-xs text-text-muted">
                <span>{t.style}</span>
                <select
                  aria-label={t.style}
                  value={style}
                  disabled={styleBusy || streaming}
                  onChange={(event) => void changeStyle(event.target.value as SchoolTeachingStyle)}
                  className={selectClass}
                >
                  {STYLES.map((item) => (
                    <option key={item} value={item}>
                      {styleLabels[item]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="relative min-h-0 flex-1">
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="h-full overflow-y-auto px-3 py-3 sm:px-6 sm:py-7"
              role="log"
              aria-live="polite"
              aria-busy={streaming}
            >
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 sm:gap-6">
                {messagesLoading ? (
                  <div className="space-y-6" role="status" aria-label={m.common.loading}>
                    <div className="flex items-start gap-3">
                      <span className="h-9 w-9 animate-pulse rounded-[11px] bg-surface-2" />
                      <span className="h-24 w-[72%] animate-pulse rounded-[18px] bg-surface-2" />
                    </div>
                    <div className="flex flex-row-reverse items-start gap-3">
                      <span className="h-9 w-9 animate-pulse rounded-[11px] bg-surface-2" />
                      <span className="h-14 w-[52%] animate-pulse rounded-[18px] bg-surface-2" />
                    </div>
                  </div>
                ) : error ? (
                  <Alert
                    tone="error"
                    action={
                      <Button size="sm" variant="ghost" onClick={() => setReloadKey((key) => key + 1)}>
                        {m.common.retry}
                      </Button>
                    }
                  >
                    {error}
                  </Alert>
                ) : showWelcome ? (
                  <WelcomePanel onSuggestion={(text) => void sendMessage(text)} />
                ) : (
                  <>
                    {messages.map((message) => {
                      const isUser = message.role === "user";
                      return (
                        <div key={message.id}>
                        <ChatBubble
                          key={message.id}
                          role={isUser ? "user" : "assistant"}
                          content={message.content}
                          createdAt={message.createdAt}
                          partial={message.partial ?? false}
                          sources={!isUser ? toChatSources(message.sources) : undefined}
                          materials={message.materials}
                          name={isUser ? m.chat.you : m.chat.teacher}
                          banner={
                            !isUser && (message.meta.outsideBook || message.meta.notFound) ? (
                              <>
                                {message.meta.outsideBook ? (
                                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-warning">
                                    <Icon name="alert" size={14} />
                                    {t.outsideUsed}
                                  </div>
                                ) : null}
                                {message.meta.notFound ? (
                                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-warning">
                                    <Icon name="info" size={14} />
                                    {t.notFoundNotice}
                                  </div>
                                ) : null}
                              </>
                            ) : undefined
                          }
                          actions={
                            !isUser ? (
                              <>
                                <ChatActionButton icon="copy" onClick={() => void copyMessage(message.content)}>
                                  {m.common.copy}
                                </ChatActionButton>
                                <ChatActionButton
                                  icon="spark"
                                  disabled={streaming || creatingThread}
                                  onClick={() => void sendMessage(m.chat.moreExplain)}
                                >
                                  {m.chat.moreExplain}
                                </ChatActionButton>
                                <ChatActionButton
                                  icon="refresh"
                                  disabled={streaming || creatingThread}
                                  onClick={() => void sendMessage(m.chat.similarExample)}
                                >
                                  {m.chat.similarExample}
                                </ChatActionButton>
                                <MessageFeedback
                                  messageId={message.id}
                                  initial={message.feedback ?? null}
                                  disabled={streaming || creatingThread}
                                />
                              </>
                            ) : undefined
                          }
                        />
                        {!isUser ? <SchoolSourceImages sources={message.sources} /> : null}
                        </div>
                      );
                    })}

                    {pendingUser ? (
                      <ChatBubble
                        role="user"
                        content={pendingUser}
                        materials={pendingUserMaterials ?? undefined}
                        name={m.chat.you}
                      />
                    ) : null}

                    {streaming ? (
                      <ChatBubble role="assistant" content={streamText} name={m.chat.teacher} streaming />
                    ) : null}
                  </>
                )}
              </div>
            </div>

            <AnimatePresence>
              {showJump && hasConversation ? (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={{ duration: 0.18 }}
                  className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-end px-4"
                >
                  <button
                    type="button"
                    onClick={scrollToLatest}
                    className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface/95 px-3.5 text-[11px] font-bold text-text shadow-[0_14px_34px_-18px_rgb(var(--overlay)/0.5)] backdrop-blur transition-all hover:border-primary/40 hover:text-link active:scale-95"
                  >
                    <Icon name="arrow" size={14} className="-rotate-90" />
                    {m.chat.scrollToLatest}
                  </button>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </div>

        <footer className="relative z-10 shrink-0">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-1.5">
            <AnimatePresence initial={false}>
              {sendError ? (
                <motion.div
                  key="school-chat-error"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                >
                  <Alert
                    tone="error"
                    action={
                      <button
                        type="button"
                        onClick={() => setSendError(null)}
                        className="rounded-full p-1 text-text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                        aria-label={m.common.close}
                      >
                        <Icon name="close" size={14} />
                      </button>
                    }
                  >
                    {sendError}
                  </Alert>
                </motion.div>
              ) : null}
            </AnimatePresence>

            {suggestion ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[13px] border border-primary/25 bg-primary-soft/50 px-3.5 py-2.5 text-xs">
                <span>
                  <span className="font-bold">{t.suggestion}: </span>
                  {styleLabels[suggestion.style]} — {suggestion.reason}
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={styleBusy} onClick={() => void changeStyle(suggestion.style)}>
                    {t.acceptSuggestion}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSuggestion(null)}>
                    {t.dismiss}
                  </Button>
                </span>
              </div>
            ) : null}

            {outsidePermissionFor ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[13px] border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs leading-6">
                <span>{t.outsideOffer}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={streaming}
                  onClick={() => void sendMessage(outsidePermissionFor, true)}
                >
                  {t.outsideAsk}
                </Button>
              </div>
            ) : null}

            {attachUploading ? (
              <div className="flex flex-col gap-2 rounded-[16px] border border-primary/25 bg-primary-soft/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                  <span className="inline-flex items-center gap-2 font-semibold text-text">
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
                    {m.chat.attachUploading}
                  </span>
                  {mediaProgressEnabled && attachProgress ? (
                    <span className="tabular-nums">
                      {`${formatBytes(attachProgress.loaded, locale)} · ${formatPercent(uploadPercent(attachProgress.loaded, attachProgress.total, attachProgress.lengthComputable) ?? 0, 0, locale)}`}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}

            {attachError ? (
              <Alert
                tone="error"
                action={
                  <button
                    type="button"
                    onClick={() => setAttachError(null)}
                    className="rounded-full p-1 text-text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                    aria-label={m.common.close}
                  >
                    <Icon name="close" size={14} />
                  </button>
                }
              >
                {attachError}
              </Alert>
            ) : null}

            {pendingAttachment ? (
              <div className="flex items-center gap-2 rounded-[14px] border border-aqua/25 bg-aqua-soft/60 px-3 py-2 text-xs">
                <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-surface/70 text-aqua">
                  <Icon name="file" size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-text">{pendingAttachment.title}</span>
                  <span className="block text-[10px] font-semibold text-text-muted">{m.chat.attachReadyShort}</span>
                </span>
                <span className="sr-only">
                  {fill(m.chat.attachReady, { title: pendingAttachment.title })}
                </span>
                <button
                  type="button"
                  onClick={() => setPendingAttachment(null)}
                  aria-label={m.chat.attachRemove}
                  title={m.chat.attachRemove}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
            ) : null}

            <Composer
              value={draft}
              onChange={setDraft}
              onSend={() => void sendMessage()}
              onStop={() => void stopStreaming()}
              streaming={streaming}
              placeholder={t.messagePlaceholder}
              hint={m.chat.hint}
              onAttachFile={(file) => void handleAttachFile(file)}
              attachDisabled={attachUploading}
              hasAttachment={Boolean(pendingAttachment)}
              onTranscribe={voiceInputEnabled ? transcribeVoice : undefined}
            />
          </div>
        </footer>
      </section>
    </div>
  );
}
