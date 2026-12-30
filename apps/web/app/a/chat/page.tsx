"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { ChatActionButton, ChatBubble } from "@/components/chat/ChatBubble";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { Composer } from "@/components/chat/Composer";
import { MessageFeedback } from "@/components/chat/MessageFeedback";
import { ThreadsPanel } from "@/components/chat/ThreadsPanel";
import { WelcomePanel } from "@/components/chat/WelcomePanel";
import { ApiError, apiFetch, apiStream, apiUploadForm, uploadMaterialFile, type UploadProgress } from "@/lib/api";
import {
  extractDoneText,
  parseDoneMessageId,
  parseDoneSources,
  parseEventMessage,
  parseUsage,
  pinnedFirst,
  type ChatUsage,
} from "@/lib/chat-stream";
import { errorMessage, formatBytes, formatPercent, uploadPercent } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useMessages, useLocale } from "@/lib/locale-context";
import { extractTokenText, readSse } from "@/lib/sse";
import type {
  ChatMessage,
  ChatMode,
  ChatSource,
  ChatThread,
  Material,
  Paged,
} from "@/lib/types";

export default function ChatPage() {
  const m = useMessages();
  const locale = useLocale();
  const { toast } = useToast();
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<ChatMode>("step");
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
  const [error, setError] = useState<string | null>(null);
  const [usage, setUsage] = useState<ChatUsage | null>(null);
  const [search, setSearch] = useState("");
  const [creatingThread, setCreatingThread] = useState(false);
  const [threadsOpen, setThreadsOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [showJump, setShowJump] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  const activeThreadRef = useRef<string | null>(null);
  const skipLoadRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  // تا زمانی که اسکرول برنامه‌ای/بارگذاری در جریان است، رویدادهای اسکرول ناشی از
  // تغییر ارتفاع (مثلاً خالی‌شدن پیام‌ها هنگام تعویض گفتگو) نباید «کاربر بالا رفته» تلقی شوند.
  const autoScrollLockUntilRef = useRef(0);

  function lockAutoScroll(ms: number) {
    autoScrollLockUntilRef.current = Math.max(autoScrollLockUntilRef.current, Date.now() + ms);
  }

  const activeThread =
    threads.find((thread) => thread.id === activeThreadId) ?? null;

  useEffect(() => {
    activeThreadRef.current = activeThreadId;
  }, [activeThreadId]);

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
        // خطای خواندن تنظیم نباید پیوست را ببندد؛ پیش‌فرض روشن می‌ماند.
      });
    // دکمهٔ میکروفون فقط وقتی نشان داده می‌شود که رونویسی سرور از پنل ادمین باز باشد.
    apiFetch<{ voiceInputEnabled?: boolean }>("/meta/chat", { auth: false })
      .then((settings) => {
        if (!cancelled) setVoiceInputEnabled(settings.voiceInputEnabled === true);
      })
      .catch(() => {
        // بی‌خبری از تنظیم یعنی دکمهٔ صدا نمایش داده نمی‌شود و تایپ دست‌نخورده می‌ماند.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // بستن کشوی گفتگوهای موبایل با Escape.
  useEffect(() => {
    if (!threadsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setThreadsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [threadsOpen]);

  /**
   * صدای ضبط‌شده در باکس پیام را برای رونویسی می‌فرستد؛ متن را برمی‌گرداند.
   * سرور خودش فرمت واقعی فایل را از امضای بایت‌ها تشخیص می‌دهد.
   */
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
      const page = await apiFetch<Paged<ChatThread>>(
        `/chat/threads?limit=50${q ? `&q=${encodeURIComponent(q)}` : ""}`,
      );
      setThreads(pinnedFirst(page.items));
      setActiveThreadId((current) => current ?? page.items[0]?.id ?? null);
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
    // بارگذاری اولیه جدا انجام شده؛ جستجو با کمی مکث از سرور می‌خواند.
    if (skipSearchLoadRef.current) {
      skipSearchLoadRef.current = false;
      return;
    }
    const timer = setTimeout(() => void loadThreads(search), 300);
    return () => clearTimeout(timer);
    // loadThreads تابع پایدار موقت صفحه است
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  async function renameThread(id: string, title: string): Promise<boolean> {
    try {
      const updated = await apiFetch<ChatThread>(`/chat/threads/${id}`, {
        method: "PATCH",
        body: { title },
      });
      setThreads((current) =>
        pinnedFirst(current.map((thread) => (thread.id === id ? updated : thread))),
      );
      return true;
    } catch (renameError) {
      toast(errorMessage(renameError, m.chat.renameThreadError), "error");
      return false;
    }
  }

  async function toggleThreadPin(id: string, pinned: boolean): Promise<boolean> {
    try {
      const updated = await apiFetch<ChatThread>(`/chat/threads/${id}`, {
        method: "PATCH",
        body: { pinned },
      });
      setThreads((current) =>
        pinnedFirst([updated, ...current.filter((thread) => thread.id !== id)]),
      );
      return true;
    } catch (pinError) {
      toast(errorMessage(pinError, m.chat.pinThreadError), "error");
      return false;
    }
  }

  async function deleteThread(id: string): Promise<boolean> {
    try {
      await apiFetch<void>(`/chat/threads/${id}`, { method: "DELETE" });
      const remaining = threads.filter((thread) => thread.id !== id);
      setThreads(remaining);
      if (activeThreadRef.current === id) {
        if (streaming) abortRef.current?.abort();
        setStreaming(false);
        setStreamText("");
        setPendingUser(null);
        setMessages([]);
        const nextId = remaining[0]?.id ?? null;
        activeThreadRef.current = nextId;
        setActiveThreadId(nextId);
      }
      return true;
    } catch (deleteError) {
      toast(errorMessage(deleteError, m.chat.deleteThreadError), "error");
      return false;
    }
  }

  useEffect(() => {
    if (!activeThreadId) {
      setMessages([]);
      return;
    }
    if (skipLoadRef.current === activeThreadId) {
      skipLoadRef.current = null;
      return;
    }
    let cancelled = false;
    setMessagesLoading(true);
    setMessagesError(null);
    setMessages([]);
    apiFetch<Paged<ChatMessage>>(
      `/chat/threads/${activeThreadId}/messages?limit=100`,
    )
      .then((page) => {
        if (!cancelled) setMessages(page.items);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setMessagesError(errorMessage(loadError, m.chat.errorMessages));
        }
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeThreadId, reloadKey]);

  // با عوض‌شدن گفتگو، حالت اسکرول به پایینترین پیام برمی‌گردد.
  useEffect(() => {
    nearBottomRef.current = true;
    setShowJump(false);
    lockAutoScroll(200);
  }, [activeThreadId]);

  // اسکرول هوشمند: فقط وقتی کاربر پایین گفتگو است، پیام‌های تازه را دنبال کن.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (messagesLoading) {
      // هنگام بارگذاری، پیام‌ها خالی و سپس پر می‌شوند؛ رویداد اسکرول این بازه نادیده گرفته می‌شود.
      lockAutoScroll(300);
      return;
    }
    // خوش‌آمدگویی خالی باید از ابتدای پنل دیده شود، نه از انتهای محتوای اسکرول‌پذیر.
    if (messages.length === 0 && !pendingUser && !streaming) {
      element.scrollTop = 0;
      return;
    }
    if (!nearBottomRef.current) return;
    element.scrollTop = element.scrollHeight;
  }, [activeThreadId, messages.length, messagesLoading, pendingUser, streaming, streamText]);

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

  function selectThread(id: string) {
    setThreadsOpen(false);
    if (id === activeThreadId) return;
    if (streaming) abortRef.current?.abort();
    activeThreadRef.current = id;
    setActiveThreadId(id);
  }

  async function createThread(title?: string): Promise<ChatThread | null> {
    setCreatingThread(true);
    setError(null);
    try {
      const thread = await apiFetch<ChatThread>("/chat/threads", {
        method: "POST",
        body: { title: title ?? m.chat.newThreadTitle },
      });
      skipLoadRef.current = thread.id;
      activeThreadRef.current = thread.id;
      setThreads((current) => pinnedFirst([thread, ...current]));
      setActiveThreadId(thread.id);
      setThreadsOpen(false);
      setMessages([]);
      return thread;
    } catch (createError) {
      setError(errorMessage(createError, m.chat.errorSend));
      return null;
    } finally {
      setCreatingThread(false);
    }
  }

  function commitMessages(
    threadId: string,
    userContent: string,
    assistantContent: string,
    assistantPartial = false,
    assistantSources?: ChatSource[],
    userMaterials?: { id: string; title: string }[],
    assistantId?: string | null,
  ) {
    if (activeThreadRef.current !== threadId) return;
    const now = new Date().toISOString();
    setMessages((current) => [
      ...current,
      {
        id: `local-user-${now}`,
        role: "user",
        content: userContent,
        createdAt: now,
        ...(userMaterials && userMaterials.length > 0 ? { materials: userMaterials } : {}),
      },
      ...(assistantContent
        ? [
            {
              id: assistantId ?? `local-ai-${now}`,
              role: "assistant" as const,
              content: assistantContent,
              createdAt: now,
              ...(assistantPartial ? { partial: true } : {}),
              ...(assistantSources && assistantSources.length > 0
                ? { sources: assistantSources }
                : {}),
            },
          ]
        : []),
    ]);
    setPendingUser(null);
    setStreamText("");
    setThreads((current) => {
      const target = current.find((thread) => thread.id === threadId);
      if (!target) return current;
      // عنوان پیش‌فرض با متن اولین پیام جایگزین می‌شود (سرور هم همین کار را می‌کند).
      const isDefaultTitle = !target.title || target.title === m.chat.newThreadTitle;
      const updated: ChatThread = {
        ...target,
        title: isDefaultTitle ? userContent.slice(0, 60) : target.title,
        lastMessageAt: now,
      };
      return pinnedFirst([updated, ...current.filter((thread) => thread.id !== threadId)]);
    });
  }

  async function sendMessage(rawContent?: string) {
    const attachment = pendingAttachment;
    let content = (rawContent ?? input).trim();
    if (!content && attachment) content = m.chat.attachDefaultQuestion;
    if (!content || streaming) return;
    setError(null);

    let threadId = activeThreadId;
    if (!threadId) {
      const thread = await createThread(content.slice(0, 60));
      if (!thread) return;
      threadId = thread.id;
    }

    setInput("");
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
    let doneSources: ChatSource[] | undefined;
    let doneMessageId: string | null = null;

    try {
      const response = await apiStream(
        `/chat/threads/${threadId}/messages`,
        { content, mode, ...(attachment ? { materialIds: [attachment.id] } : {}) },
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
          throw new Error(parseEventMessage(event.data) ?? m.chat.errorStream);
        } else if (event.event === "done") {
          doneSources = parseDoneSources(event.data);
          doneMessageId = parseDoneMessageId(event.data);
          if (!full) {
            const doneText = extractDoneText(event.data);
            if (doneText) {
              full = doneText;
              setStreamText(full);
            }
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
    } catch (sendError) {
      if (!controller.signal.aborted) {
        failed = true;
        setError(
          sendError instanceof ApiError && sendError.status === 429
            ? m.chat.limitReached
            : errorMessage(sendError, m.chat.errorSend),
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      if (failed) {
        setInput(content);
        if (attachment) setPendingAttachment(attachment);
        setPendingUser(null);
        setPendingUserMaterials(null);
        setStreamText("");
      } else {
        commitMessages(
          threadId,
          content,
          full,
          stopRequestedRef.current,
          doneSources,
          attachment ? [attachment] : undefined,
          doneMessageId,
        );
        setPendingUser(null);
        setPendingUserMaterials(null);
        setStreamText("");
      }
    }
  }

  async function stopStreaming() {
    // اول توقف صریح به سرور اعلام می‌شود تا تولید بین تکه‌ها متوقف و بخش
    // تولیدشده با پرچم ناتمام ذخیره شود؛ بعد نمایش محلی قطع می‌شود.
    // (قطع معمولی اتصال، مثل بستن تب، این مسیر را نمی‌رود و پاسخ کامل ذخیره می‌شود.)
    stopRequestedRef.current = true;
    const threadId = activeThreadRef.current;
    if (threadId) {
      try {
        await apiFetch(`/chat/threads/${threadId}/stop`, { method: "POST", body: {} });
      } catch {
        // اگر اعلام توقف نرسد، قطع محلی در هر حال انجام می‌شود.
      }
    }
    abortRef.current?.abort();
  }

  async function copyMessage(content: string) {
    try {
      await navigator.clipboard.writeText(content);
      toast(m.chat.copied, "success");
    } catch {
      toast(m.common.error, "error");
    }
  }

  const showWelcome =
    !messagesLoading &&
    !pendingUser &&
    !streaming &&
    messages.length === 0 &&
    !messagesError;
  const hasConversation = Boolean(pendingUser || streaming || messages.length > 0);

  const panelProps = {
    threads,
    activeId: activeThreadId,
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

  return (
    <div className="chat-shell flex min-w-0 gap-3 overflow-hidden p-1.5 sm:p-3">
      <aside className="hidden w-[240px] min-w-0 shrink-0 overflow-hidden rounded-[22px] border border-border/70 bg-surface/35 shadow-card backdrop-blur-xl md:flex xl:w-[260px]">
        <ThreadsPanel {...panelProps} />
      </aside>

      <AnimatePresence>
        {threadsOpen ? (
          <motion.div
            key="threads-drawer"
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
              initial={{ x: locale === "fa" ? -56 : 56, opacity: 0.6 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: locale === "fa" ? -56 : 56, opacity: 0 }}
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
          threadTitle={activeThread?.title ?? null}
          hasActiveThread={Boolean(activeThread)}
          streaming={streaming}
          usage={usage}
          threadCount={threads.length}
          creatingThread={creatingThread}
          threadsOpen={threadsOpen}
          onOpenThreads={() => setThreadsOpen(true)}
          onNewThread={() => void createThread()}
        />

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
                  <div className="flex items-start gap-3">
                    <span className="h-9 w-9 animate-pulse rounded-[11px] bg-surface-2" />
                    <span className="h-32 w-[80%] animate-pulse rounded-[18px] bg-surface-2" />
                  </div>
                </div>
              ) : messagesError ? (
                <Alert
                  tone="error"
                  action={
                    <Button size="sm" variant="ghost" onClick={() => setReloadKey((key) => key + 1)}>
                      {m.common.retry}
                    </Button>
                  }
                >
                  {messagesError}
                </Alert>
              ) : showWelcome ? (
                <WelcomePanel onSuggestion={(text) => void sendMessage(text)} />
              ) : (
                <>
                  {messages
                    .filter((message) => message.role !== "system")
                    .map((message) => (
                      <ChatBubble
                        key={message.id}
                        role={message.role === "user" ? "user" : "assistant"}
                        content={message.content}
                        createdAt={message.createdAt}
                        partial={message.partial ?? false}
                        sources={message.sources}
                        materials={message.materials}
                        name={message.role === "user" ? m.chat.you : m.chat.teacher}
                        actions={
                          message.role === "assistant" ? (
                            <>
                              <ChatActionButton
                                icon="copy"
                                onClick={() => void copyMessage(message.content)}
                              >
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
                    ))}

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
              {error ? (
                <motion.div
                  key="chat-error"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                >
                  <Alert
                    tone="error"
                    action={
                      <button
                        type="button"
                        onClick={() => setError(null)}
                        className="rounded-full p-1 text-text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                        aria-label={m.common.close}
                      >
                        <Icon name="close" size={14} />
                      </button>
                    }
                  >
                    {error}
                  </Alert>
                </motion.div>
              ) : null}
            </AnimatePresence>

            {attachUploading ? (
              <div className="flex flex-col gap-2 rounded-[16px] border border-primary/25 bg-primary-soft/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                  <span id="chat-attach-progress-label" className="inline-flex items-center gap-2 font-semibold text-text">
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
                    {m.chat.attachUploading}
                  </span>
                  {mediaProgressEnabled && attachProgress ? (
                    <span className="tabular-nums">
                      {`${formatBytes(attachProgress.loaded, locale)} · ${formatPercent(uploadPercent(attachProgress.loaded, attachProgress.total, attachProgress.lengthComputable) ?? 0, 0, locale)}`}
                    </span>
                  ) : null}
                </div>
                {mediaProgressEnabled && attachProgress ? (
                  <div
                    role="progressbar"
                    aria-labelledby="chat-attach-progress-label"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={
                      uploadPercent(attachProgress.loaded, attachProgress.total, attachProgress.lengthComputable) ??
                      undefined
                    }
                    className="h-2 overflow-hidden rounded-full bg-surface-3"
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-primary to-iris transition-[width] duration-150"
                      style={{
                        width: `${uploadPercent(attachProgress.loaded, attachProgress.total, attachProgress.lengthComputable) ?? 0}%`,
                      }}
                    />
                  </div>
                ) : null}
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
                <span
                  aria-hidden
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-surface/70 text-aqua"
                >
                  <Icon name="file" size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-text">{pendingAttachment.title}</span>
                  <span className="block text-[10px] font-semibold text-text-muted">
                    {m.chat.attachReadyShort}
                  </span>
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
              value={input}
              onChange={setInput}
              onSend={() => void sendMessage()}
              onStop={stopStreaming}
              streaming={streaming}
              mode={mode}
              onModeChange={setMode}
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
