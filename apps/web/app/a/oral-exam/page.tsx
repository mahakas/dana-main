"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MasteryRing } from "@/components/charts/MasteryRing";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { RichText } from "@/components/chat/RichText";
import { apiFetch, apiUploadForm, type UploadProgress } from "@/lib/api";
import { errorMessage, formatBytes, formatNumber, formatPercent, uploadPercent } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { OralExamRecord, OralQuestion } from "@/lib/types";

/**
 * پاسخ گفتاری دو راه دارد و نمره‌دهی هر دو با rubric ذخیره‌شده سرور است:
 * ۱) ضبط واقعی صدا با MediaRecorder (MDN) و فرستادن فایل صوتی؛ سرور با
 * Whisper رونویسی و نمره می‌دهد و وضعیت پردازش با GET دنبال می‌شود.
 * ۲) تشخیص گفتار مرورگر (MDN: SpeechRecognition با دسترس‌پذیری محدود) یا
 * تایپ‌شده برای وقتی ضبط/رونویسی سرور در دسترس نیست.
 */
interface SpeechAlternativeLike {
  transcript: string;
}
interface SpeechResultLike {
  isFinal: boolean;
  0: SpeechAlternativeLike | undefined;
}
interface SpeechResultEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function speechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const candidate = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

export default function OralExamPage() {
  const m = useMessages();
  const locale = useLocale();
  const [topicId, setTopicId] = useState<string | null>(null);
  const [question, setQuestion] = useState<OralQuestion | null>(null);
  const [transcript, setTranscript] = useState("");
  const [result, setResult] = useState<OralExamRecord | null>(null);
  const [past, setPast] = useState<OralExamRecord[]>([]);
  const [pastLoading, setPastLoading] = useState(true);
  const [pastError, setPastError] = useState<string | null>(null);
  const [getting, setGetting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [micSupported, setMicSupported] = useState<boolean | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const transcriptRef = useRef("");
  const [recording, setRecording] = useState(false);
  const [recordSupported, setRecordSupported] = useState<boolean | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [audioProgress, setAudioProgress] = useState<UploadProgress | null>(null);
  const [mediaProgressEnabled, setMediaProgressEnabled] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  async function loadPast() {
    setPastLoading(true);
    setPastError(null);
    try {
      setPast(await apiFetch<OralExamRecord[]>("/oral-exams"));
    } catch (loadError) {
      setPastError(errorMessage(loadError, m.oralExam.errorLoad));
    } finally {
      setPastLoading(false);
    }
  }

  useEffect(() => {
    const topic = new URLSearchParams(window.location.search).get("topicId");
    if (topic) setTopicId(topic);
    setMicSupported(speechRecognitionCtor() !== null);
    setRecordSupported(typeof window.MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia);
    apiFetch<{ mediaProgressEnabled?: boolean }>("/meta/materials-upload", { auth: false })
      .then((settings) => {
        if (typeof settings.mediaProgressEnabled === "boolean") {
          setMediaProgressEnabled(settings.mediaProgressEnabled);
        }
      })
      .catch(() => {
        // خطای خواندن تنظیم نباید ارسال صدا را ببندد؛ پیش‌فرض روشن می‌ماند.
      });
    void loadPast();
    return () => {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      recorderRef.current?.stop();
      recorderRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current);
    };
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // دنبال‌کردن وضعیت پردازش صوتی روی سرور (رونویسی/نمره‌دهی در صف رسانه).
  useEffect(() => {
    if (!processingId) return;
    let cancelled = false;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      void (async () => {
        try {
          const record = await apiFetch<OralExamRecord>(`/oral-exams/${processingId}`);
          if (cancelled) return;
          if (record.status === "graded") {
            setResult(record);
            setQuestion(null);
            setProcessingId(null);
            setRecordedBlob(null);
            setAudioFile(null);
            if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current);
            recordedUrlRef.current = null;
            setRecordedUrl(null);
            void loadPast();
          } else if (record.status === "failed") {
            setError(record.error ?? m.oralExam.audioFailed);
            setQuestion(null);
            setProcessingId(null);
            void loadPast();
          } else if (tries > 40) {
            setError(m.oralExam.processingAudio);
            setProcessingId(null);
          }
        } catch {
          // خطای گذرای تازه‌سازی وضعیت نباید انتظار را بشکند؛ دور بعدی تلاش می‌شود.
        }
      })();
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processingId]);

  async function getQuestion() {
    if (!topicId) return;
    setGetting(true);
    setError(null);
    setNotice(null);
    try {
      const issued = await apiFetch<OralQuestion>("/oral-exams/question", {
        method: "POST",
        body: { topicId },
      });
      setQuestion(issued);
      setTranscript("");
      transcriptRef.current = "";
      setResult(null);
      setProcessingId(null);
      setAudioFile(null);
      clearRecorded();
    } catch (getError) {
      setError(errorMessage(getError, m.oralExam.errorQuestion));
    } finally {
      setGetting(false);
    }
  }

  function stopListening() {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  }

  function toggleListening() {
    if (listening) {
      stopListening();
      return;
    }
    const Ctor = speechRecognitionCtor();
    if (!Ctor) {
      setMicSupported(false);
      return;
    }
    const recognition = new Ctor();
    recognition.lang = locale === "en" ? "en-US" : "fa-IR";
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      let appended = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const item = event.results[i];
        if (item?.isFinal) appended += `${item[0]?.transcript ?? ""} `;
      }
      if (appended.trim().length > 0) {
        const next = `${transcriptRef.current} ${appended}`.trim();
        transcriptRef.current = next;
        setTranscript(next);
      }
    };
    recognition.onerror = (event) => {
      stopListening();
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setNotice(m.oralExam.micDenied);
      }
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
      setNotice(null);
    } catch {
      recognitionRef.current = null;
      setListening(false);
    }
  }

  const RECORD_MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

  function clearRecorded() {
    if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current);
    recordedUrlRef.current = null;
    setRecordedUrl(null);
    setRecordedBlob(null);
  }

  function stopTracks() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setRecording(false);
  }

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    setNotice(null);
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = RECORD_MIME_CANDIDATES.find((candidate) => MediaRecorder.isTypeSupported(candidate));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        chunksRef.current = [];
        clearRecorded();
        const url = URL.createObjectURL(blob);
        recordedUrlRef.current = url;
        setRecordedBlob(blob);
        setRecordedUrl(url);
        setAudioFile(null);
        stopTracks();
      };
      recorder.onerror = () => {
        stopTracks();
        setNotice(m.oralExam.recordDenied);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setRecordSupported(false);
      setNotice(m.oralExam.recordDenied);
    }
  }

  function extensionForAudio(blob: Blob): string {
    if (blob.type.includes("mp4")) return "m4a";
    if (blob.type.includes("ogg")) return "ogg";
    if (blob.type.includes("mpeg")) return "mp3";
    if (blob.type.includes("wav")) return "wav";
    return "webm";
  }

  async function uploadAudioAnswer() {
    if (!question) return;
    const source: File | null =
      audioFile ??
      (recordedBlob ? new File([recordedBlob], `answer.${extensionForAudio(recordedBlob)}`, { type: recordedBlob.type }) : null);
    if (!source) return;
    stopListening();
    setUploadingAudio(true);
    setError(null);
    if (mediaProgressEnabled) {
      setAudioProgress({ loaded: 0, total: source.size, lengthComputable: true });
    }
    try {
      const form = new FormData();
      form.append("audio", source);
      const record = await apiUploadForm<OralExamRecord>(`/oral-exams/${question.id}/audio`, form, {
        onProgress: mediaProgressEnabled ? setAudioProgress : undefined,
      });
      if (record.status === "graded") {
        setResult(record);
        setQuestion(null);
        clearRecorded();
        setAudioFile(null);
        void loadPast();
      } else if (record.status === "failed") {
        setError(record.error ?? m.oralExam.audioFailed);
        setQuestion(null);
        void loadPast();
      } else {
        setProcessingId(question.id);
      }
    } catch (uploadError) {
      setError(errorMessage(uploadError, m.oralExam.errorSubmit));
    } finally {
      setUploadingAudio(false);
      setAudioProgress(null);
    }
  }

  async function submitAnswer() {
    if (!question) return;
    if (transcript.trim().length === 0) {
      setError(m.oralExam.emptyTranscript);
      return;
    }
    stopListening();
    setSubmitting(true);
    setError(null);
    try {
      const graded = await apiFetch<OralExamRecord>(`/oral-exams/${question.id}/answer`, {
        method: "POST",
        body: { transcript: transcript.trim() },
      });
      setResult(graded);
      setQuestion(null);
      clearRecorded();
      setAudioFile(null);
      void loadPast();
    } catch (submitError) {
      setError(errorMessage(submitError, m.oralExam.errorSubmit));
    } finally {
      setSubmitting(false);
    }
  }

  const audioPercent = audioProgress
    ? uploadPercent(audioProgress.loaded, audioProgress.total, audioProgress.lengthComputable)
    : null;
  const audioSent = audioPercent === 100;
  const audioProgressText = audioProgress
    ? audioPercent === null
      ? m.oralExam.audioProgressText
          .replace("{loaded}", formatBytes(audioProgress.loaded, locale))
          .replace("{total}", "…")
      : `${m.oralExam.audioProgressText
          .replace("{loaded}", formatBytes(audioProgress.loaded, locale))
          .replace("{total}", formatBytes(audioProgress.total, locale))} · ${formatPercent(audioPercent, 0, locale)}`
    : "";

  return (
    <div className="page-container">
      <PageHeader icon="mic" title={m.oralExam.title} description={m.oralExam.subtitle} />

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            key="oral-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="error">{error}</Alert>
          </motion.div>
        ) : null}
        {notice ? (
          <motion.div
            key="oral-notice"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="info">{notice}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {!topicId ? (
        <EmptyState icon="mic" className="mt-6" title={m.oralExam.noTopic} />
      ) : !question && !result ? (
        <Reveal y={12}>
          <section className="surface-card relative mx-auto mt-2 max-w-2xl overflow-hidden p-6 text-center sm:p-9">
            <div
              aria-hidden
              className="pointer-events-none absolute -top-24 start-1/2 h-56 w-72 -translate-x-1/2 rounded-full bg-iris/15 blur-3xl rtl:translate-x-1/2"
            />
            <div className="relative">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-[22px] bg-gradient-to-br from-primary via-iris to-aqua text-white shadow-glow ring-4 ring-primary/10">
                <Icon name="mic" size={28} />
              </span>
              <h2 className="mt-4 text-lg font-extrabold text-text">{m.oralExam.questionLabel}</h2>
              <p className="mt-1.5 text-xs leading-6 text-text-muted">{m.oralExam.subtitle}</p>
              <Button
                className="mt-5"
                size="lg"
                loading={getting}
                onClick={() => void getQuestion()}
                icon={<Icon name="spark" size={17} />}
              >
                {getting ? m.oralExam.gettingQuestion : m.oralExam.getQuestion}
              </Button>
            </div>
          </section>
        </Reveal>
      ) : null}

      {question ? (
        <div className="mx-auto mt-2 max-w-3xl">
          <Reveal y={12}>
            <section className="surface-card relative overflow-hidden p-5 sm:p-7">
              <div
                aria-hidden
                className="pointer-events-none absolute -end-20 -top-24 h-56 w-56 rounded-full bg-primary/12 blur-3xl"
              />
              <div className="relative">
                <p className="eyebrow mb-2">
                  <Icon name="mic" size={12} />
                  {m.oralExam.questionLabel}
                </p>
                <div className="text-lg font-extrabold leading-9 text-text sm:text-xl">
                  <RichText content={question.question} />
                </div>
                {question.rubric ? (
                  <div className="mt-4 flex items-start gap-2 rounded-[13px] border border-border bg-surface-2/60 p-3.5 text-xs leading-6 text-text-muted">
                    <Icon name="target" size={14} className="mt-1 shrink-0 text-link" />
                    <p>
                      <span className="font-bold text-text">{m.oralExam.rubricTitle}: </span>
                      {question.rubric}
                    </p>
                  </div>
                ) : null}
                {question.expectedPoints && question.expectedPoints.length > 0 ? (
                  <div className="mt-3 rounded-[13px] border border-accent/25 bg-gold-soft/50 p-3.5">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-text">
                      <Icon name="bulb" size={14} className="text-accent" />
                      {m.oralExam.expectedTitle}
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 ps-5 text-xs leading-6 text-text-muted">
                      {question.expectedPoints.map((point) => (
                        <li key={point}>{point}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </section>
          </Reveal>

          <Reveal y={12} delay={0.05}>
            <section className="surface-card mt-4 p-5 sm:p-6">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-[15px] border border-border bg-surface-2/40 p-4">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-text">
                    <Icon name="mic" size={14} className="text-link" />
                    {m.oralExam.micStart}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      variant={listening ? "danger" : "secondary"}
                      size="sm"
                      onClick={toggleListening}
                      disabled={micSupported === false}
                      icon={<Icon name={listening ? "stop" : "mic"} size={15} />}
                    >
                      {listening ? m.oralExam.micStop : m.oralExam.micStart}
                    </Button>
                    {listening ? (
                      <Badge tone="warning">
                        <span className="me-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
                        {m.oralExam.listening}
                      </Badge>
                    ) : null}
                  </div>
                  {micSupported === false ? (
                    <p className="mt-2.5 text-[11px] leading-5 text-text-muted">{m.oralExam.micUnsupported}</p>
                  ) : null}
                </div>

                <div className="rounded-[15px] border border-border bg-surface-2/40 p-4">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-text">
                    <Icon name="volume" size={14} className="text-iris" />
                    {m.oralExam.recordStart}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      variant={recording ? "danger" : "secondary"}
                      size="sm"
                      onClick={() => void toggleRecording()}
                      disabled={recordSupported === false || uploadingAudio || processingId !== null}
                      icon={<Icon name={recording ? "stop" : "mic"} size={15} />}
                    >
                      {recording ? m.oralExam.recordStop : m.oralExam.recordStart}
                    </Button>
                    {recording ? <Badge tone="danger">{m.oralExam.recording}</Badge> : null}
                  </div>
                  {recordSupported === false ? (
                    <p className="mt-2.5 text-[11px] leading-5 text-text-muted">{m.oralExam.recordUnsupported}</p>
                  ) : null}
                </div>
              </div>

              {processingId === question.id ? (
                <p className="mt-3 flex items-start gap-2 rounded-[13px] border border-accent/25 bg-gold-soft/60 px-3.5 py-3 text-xs font-semibold leading-6 text-text">
                  <span className="mt-1.5 h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
                  {m.oralExam.processingAudio}
                </p>
              ) : null}

              {recordedUrl ? (
                <div className="mt-4 rounded-[15px] border border-aqua/30 bg-aqua-soft/40 p-3.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-text">
                    <Icon name="check" size={14} className="text-aqua" />
                    {m.oralExam.audioReady}
                  </p>
                  <audio
                    controls
                    src={recordedUrl}
                    className="mt-2.5 w-full max-w-md"
                    aria-label={m.oralExam.recordStart}
                  />
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border/70 pt-4">
                <span className="flex items-center gap-1.5 text-xs text-text-muted">
                  <Icon name="upload" size={14} />
                  {m.oralExam.audioFileLabel}
                </span>
                <label
                  className={buttonClasses({
                    variant: "secondary",
                    size: "sm",
                    className: "cursor-pointer",
                  })}
                >
                  <Icon name="upload" size={15} />
                  {m.oralExam.audioFileButton}
                  <input
                    type="file"
                    accept="audio/*,.webm,.mp3,.wav,.m4a,.ogg"
                    className="sr-only"
                    disabled={uploadingAudio || processingId !== null}
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      setAudioFile(file);
                      if (file) clearRecorded();
                      event.target.value = "";
                    }}
                  />
                </label>
                {audioFile ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary-soft px-2.5 py-1 text-[11px] font-semibold text-link">
                    <Icon name="file" size={12} />
                    {audioFile.name}
                  </span>
                ) : null}
              </div>

              {uploadingAudio && mediaProgressEnabled && audioProgress ? (
                <div className="mt-4 flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                    <span id="oral-audio-progress-label">
                      {audioSent ? m.oralExam.audioSentProcessing : m.oralExam.audioProgressLabel}
                    </span>
                    <span className="tabular-nums">{audioProgressText}</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-labelledby="oral-audio-progress-label"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    {...(audioPercent !== null ? { "aria-valuenow": audioPercent } : {})}
                    className="h-2.5 overflow-hidden rounded-full bg-primary-soft"
                  >
                    <div
                      className={`h-full rounded-full bg-gradient-to-r from-primary via-iris to-aqua ${
                        audioPercent === null ? "w-1/3 animate-pulse" : "transition-[width] duration-150"
                      }`}
                      style={audioPercent !== null ? { width: `${audioPercent}%` } : undefined}
                    />
                  </div>
                </div>
              ) : null}
              <div className="mt-4">
                <Button
                  size="lg"
                  fullWidth
                  loading={uploadingAudio}
                  disabled={(!recordedBlob && !audioFile) || processingId !== null}
                  onClick={() => void uploadAudioAnswer()}
                  icon={<Icon name="send" size={16} />}
                >
                  {uploadingAudio ? m.oralExam.sendingAudio : m.oralExam.sendAudio}
                </Button>
              </div>

              <div className="my-5 flex items-center gap-3">
                <span className="h-px flex-1 bg-border" />
                <span className="text-[11px] font-semibold text-text-muted">{m.oralExam.transcriptLabel}</span>
                <span className="h-px flex-1 bg-border" />
              </div>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-text">
                <span className="sr-only">{m.oralExam.transcriptLabel}</span>
                <textarea
                  value={transcript}
                  onChange={(event) => {
                    transcriptRef.current = event.target.value;
                    setTranscript(event.target.value);
                  }}
                  placeholder={m.oralExam.transcriptPlaceholder}
                  rows={5}
                  className="w-full rounded-[15px] border border-border bg-surface-2/40 px-4 py-3 text-sm leading-7 text-text placeholder:text-text-muted/70 transition-colors focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/10"
                />
              </label>
              <Button
                className="mt-4"
                size="lg"
                fullWidth
                loading={submitting}
                onClick={() => void submitAnswer()}
                icon={<Icon name="check" size={16} />}
              >
                {submitting ? m.oralExam.submitting : m.oralExam.submit}
              </Button>
            </section>
          </Reveal>
        </div>
      ) : null}

      {result ? (
        <div className="mx-auto mt-2 max-w-3xl">
          <Reveal y={12}>
            <section className="surface-card relative overflow-hidden p-5 text-center sm:p-8">
              <div
                aria-hidden
                className="pointer-events-none absolute -top-24 start-1/2 h-56 w-72 -translate-x-1/2 rounded-full bg-primary/15 blur-3xl rtl:translate-x-1/2"
              />
              <div className="relative">
                <p className="eyebrow justify-center">
                  <Icon name="award" size={12} />
                  {m.oralExam.scoreTitle}
                </p>
                <div className="mt-4 flex justify-center">
                  <div className="relative">
                    <MasteryRing value={result.score ?? 0} label={m.oralExam.scoreTitle} size={148} stroke={12} />
                    <div className="pointer-events-none absolute inset-0 grid place-items-center">
                      <span className="text-3xl font-extrabold text-text tabular-nums">
                        {formatPercent(result.score ?? 0, 0, locale)}
                      </span>
                    </div>
                  </div>
                </div>
                <p className="mt-5 text-start text-sm font-bold leading-8 text-text">{result.question}</p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  <Button onClick={() => void getQuestion()} icon={<Icon name="refresh" size={15} />}>
                    {m.oralExam.again}
                  </Button>
                  <Link href="/a/exam-prep" className={buttonClasses({ variant: "ghost" })}>
                    {m.oralExam.backToPlan}
                  </Link>
                </div>
              </div>
            </section>
          </Reveal>

          {result.feedback ? (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Reveal y={10}>
                <section className="surface-card h-full p-5">
                  <h2 className="flex items-center gap-2 text-sm font-extrabold text-text">
                    <Icon name="check" size={16} className="text-aqua" />
                    {m.oralExam.strengthsTitle}
                  </h2>
                  {result.feedback.strengths.length > 0 ? (
                    <ul className="mt-3 space-y-1.5 text-xs leading-6 text-text-muted">
                      {result.feedback.strengths.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-aqua" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-text-muted">—</p>
                  )}
                </section>
              </Reveal>
              <Reveal y={10} delay={0.04}>
                <section className="surface-card h-full p-5">
                  <h2 className="flex items-center gap-2 text-sm font-extrabold text-text">
                    <Icon name="target" size={16} className="text-accent" />
                    {m.oralExam.gapsTitle}
                  </h2>
                  {result.feedback.gaps.length > 0 ? (
                    <ul className="mt-3 space-y-1.5 text-xs leading-6 text-text-muted">
                      {result.feedback.gaps.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-text-muted">—</p>
                  )}
                </section>
              </Reveal>
              <Reveal y={10} delay={0.07} className="md:col-span-2">
                <section className="surface-card p-5">
                  <h2 className="flex items-center gap-2 text-sm font-extrabold text-text">
                    <Icon name="bulb" size={16} className="text-iris" />
                    {m.oralExam.feedbackTitle}
                  </h2>
                  <p className="mt-2 text-sm leading-7 text-text">{result.feedback.feedback}</p>
                  {result.feedback.suggestedAnswer ? (
                    <div className="mt-4 rounded-[13px] border border-border bg-surface-2/60 p-3.5">
                      <h3 className="text-xs font-extrabold text-text">{m.oralExam.suggestedTitle}</h3>
                      <p className="mt-1 text-xs leading-6 text-text-muted">{result.feedback.suggestedAnswer}</p>
                    </div>
                  ) : null}
                </section>
              </Reveal>
            </div>
          ) : null}
        </div>
      ) : null}

      <section className="mx-auto mt-8 max-w-3xl">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-text">
          <Icon name="clock" size={18} className="text-link" />
          {m.oralExam.pastTitle}
          {past.length > 0 ? <Badge tone="neutral">{formatNumber(past.length, locale)}</Badge> : null}
        </h2>
        {pastLoading ? (
          <div className="mt-4 grid gap-3">
            {Array.from({ length: 2 }, (_, index) => (
              <div key={index} className="surface-card p-4">
                <SkeletonRows rows={2} />
              </div>
            ))}
          </div>
        ) : pastError ? (
          <Alert tone="error" className="mt-4">
            {pastError}
          </Alert>
        ) : past.length === 0 ? (
          <div className="surface-card mt-4 flex flex-col items-center gap-2 px-5 py-8 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 text-text-muted">
              <Icon name="mic" size={20} />
            </span>
            <p className="text-xs text-text-muted">{m.oralExam.pastEmpty}</p>
          </div>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
            {past.map((item) => (
              <li key={item.id}>
                <article className="surface-card flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-primary-soft text-link">
                      <Icon name="mic" size={16} />
                    </span>
                    <p className="min-w-0 flex-1 text-sm font-bold leading-7 text-text">{item.question}</p>
                  </div>
                  {item.score !== null ? (
                    <Badge tone="success">{formatPercent(item.score, 0, locale)}</Badge>
                  ) : item.status === "transcribing" ? (
                    <Badge tone="warning">{m.oralExam.statusTranscribing}</Badge>
                  ) : item.status === "grading" ? (
                    <Badge tone="warning">{m.oralExam.statusGrading}</Badge>
                  ) : item.status === "failed" ? (
                    <Badge tone="danger">{m.oralExam.statusFailed}</Badge>
                  ) : (
                    <Badge tone="neutral">{formatNumber(0, locale)}</Badge>
                  )}
                  {item.status === "failed" && item.error ? (
                    <p className="w-full text-xs leading-6 text-danger">{item.error}</p>
                  ) : null}
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
