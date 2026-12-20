"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import { motion } from "motion/react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Card, CardDescription, CardTitle } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { apiFetch, uploadMaterialFile, type UploadProgress } from "@/lib/api";
import { errorMessage, formatBytes, formatDate, formatNumber, formatPercent, uploadPercent } from "@/lib/format";
import { useMessages, useLocale } from "@/lib/locale-context";
import { useHydrated } from "@/lib/use-hydrated";
import type { Material, MaterialStatus, Paged } from "@/lib/types";

const ACCEPT = ".txt,.md,.markdown,.pdf,.docx,image/jpeg,image/png,image/webp";
const ALLOWED_EXTENSION = /\.(txt|md|markdown|pdf|docx|jpe?g|png|webp)$/i;
const MAX_SIZE = 20 * 1024 * 1024;

const statusTone: Record<MaterialStatus, BadgeTone> = {
  uploaded: "neutral",
  processing: "warning",
  ready: "success",
  failed: "danger",
};

export default function MaterialsPage() {
  const m = useMessages();
  const locale = useLocale();
  const hydrated = useHydrated();
  const { toast } = useToast();
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  const [progressEnabled, setProgressEnabled] = useState(true);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editText, setEditText] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | MaterialStatus>("all");
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const highlight = params.get("highlight");
    if (highlight) setHighlightId(highlight);
  }, []);

  async function loadMaterials() {
    setLoading(true);
    setLoadError(null);
    try {
      const page = await apiFetch<Paged<Material>>("/materials?limit=50");
      setMaterials(page.items);
    } catch (loadError) {
      setLoadError(errorMessage(loadError, m.materials.errorLoad));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadMaterials();
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // تا وقتی فایلی در صف یا در حال پردازش است، فهرست هر چند ثانیه بی‌صدا تازه می‌شود.
  useEffect(() => {
    const hasPending = materials.some(
      (material) => material.status === "uploaded" || material.status === "processing",
    );
    if (!hasPending) return;
    const timer = setInterval(() => {
      void (async () => {
        try {
          const page = await apiFetch<Paged<Material>>("/materials?limit=50");
          setMaterials(page.items);
        } catch {
          // خطای گذرای تازه‌سازی نباید صفحه را خالی کند؛ دور بعدی تلاش می‌شود.
        }
      })();
    }, 3000);
    return () => clearInterval(timer);
  }, [materials]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ progressEnabled: boolean }>("/meta/materials-upload", { auth: false })
      .then((settings) => {
        if (!cancelled && typeof settings.progressEnabled === "boolean") {
          setProgressEnabled(settings.progressEnabled);
        }
      })
      .catch(() => {
        // خطای خواندن تنظیم نباید آپلود را ببندد؛ پیش‌فرض روشن می‌ماند.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function selectFile(file: File | null) {
    if (uploading) return;
    setUploadError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!ALLOWED_EXTENSION.test(file.name)) {
      setUploadError(m.materials.unsupported);
      setSelectedFile(null);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    if (file.size > MAX_SIZE) {
      setUploadError(m.materials.tooLarge);
      setSelectedFile(null);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setSelectedFile(file);
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    selectFile(event.target.files?.[0] ?? null);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    selectFile(event.dataTransfer.files?.[0] ?? null);
  }

  async function handleUpload(event: FormEvent) {
    event.preventDefault();
    if (!selectedFile) {
      setUploadError(m.materials.fileRequired);
      return;
    }
    setUploading(true);
    setUploadError(null);
    setUploadProgress(
      progressEnabled
        ? { loaded: 0, total: selectedFile.size, lengthComputable: true }
        : null,
    );
    try {
      // مسیر مشترک آپلود ماده (lib/api.ts): presigned یا multipart با همان
      // قرارداد پیشرفت؛ پیوست چت هم از همین مسیر می‌رود.
      const material = await uploadMaterialFile(selectedFile, {
        title: title.trim() ? title.trim() : undefined,
        onProgress: progressEnabled ? setUploadProgress : undefined,
      });
      setMaterials((current) => [material, ...current.filter((item) => item.id !== material.id)]);
      setSelectedFile(null);
      setTitle("");
      if (fileRef.current) fileRef.current.value = "";
      toast(material.status === "ready" ? m.materials.uploaded : m.materials.queued, "success");
    } catch (uploadFailure) {
      setUploadError(errorMessage(uploadFailure, m.common.error));
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  }

  async function handleRetry(material: Material) {
    setRetryingId(material.id);
    try {
      const updated = await apiFetch<Material>(`/materials/${material.id}/complete`, {
        method: "POST",
        body: {},
      });
      setMaterials((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    } catch (retryFailure) {
      toast(errorMessage(retryFailure, m.common.error), "error");
      void loadMaterials();
    } finally {
      setRetryingId(null);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      await apiFetch<void>(`/materials/${id}`, { method: "DELETE" });
      setMaterials((current) => current.filter((material) => material.id !== id));
      setConfirmId(null);
      toast(m.materials.deleted, "success");
    } catch (deleteError) {
      toast(errorMessage(deleteError, m.materials.deleteError), "error");
    } finally {
      setDeletingId(null);
    }
  }

  async function openEditor(material: Material) {
    setEditingId(material.id);
    setEditError(null);
    setEditLoading(true);
    setEditTitle(material.title);
    setEditText("");
    try {
      const full = await apiFetch<Material & { text: string }>(`/materials/${material.id}`);
      setEditTitle(full.title ?? "");
      setEditText(full.text ?? "");
    } catch (loadFailure) {
      setEditError(errorMessage(loadFailure, m.materials.loadTextError));
    } finally {
      setEditLoading(false);
    }
  }

  function closeEditor() {
    setEditingId(null);
    setEditError(null);
  }

  async function saveEditor(material: Material) {
    if (!editText.trim()) {
      setEditError(m.materials.editTextError);
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      await apiFetch(`/materials/${material.id}`, {
        method: "PATCH",
        body: {
          title: editTitle.trim() || undefined,
          text: editText,
        },
      });
      toast(m.materials.textSaved, "success");
      closeEditor();
      void loadMaterials();
    } catch (saveFailure) {
      setEditError(errorMessage(saveFailure, m.materials.editTextError));
    } finally {
      setEditSaving(false);
    }
  }

  const percent = uploadProgress
    ? uploadPercent(uploadProgress.loaded, uploadProgress.total, uploadProgress.lengthComputable)
    : null;
  const uploadSent = percent === 100;
  const progressText = uploadProgress
    ? percent === null
      ? m.materials.uploadProgressLoadedOnly.replace(
          "{loaded}",
          formatBytes(uploadProgress.loaded, locale),
        )
      : `${m.materials.uploadProgressText
          .replace("{loaded}", formatBytes(uploadProgress.loaded, locale))
          .replace("{total}", formatBytes(uploadProgress.total, locale))} · ${formatPercent(percent, 0, locale)}`
    : "";

  const visibleMaterials = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return materials.filter((material) => {
      const matchesStatus = statusFilter === "all" || material.status === statusFilter;
      const title = (material.title || m.materials.noTitle).toLowerCase();
      return matchesStatus && (!needle || title.includes(needle));
    });
  }, [materials, query, statusFilter, m.materials.noTitle]);

  const filterOptions: Array<{ value: "all" | MaterialStatus; label: string }> = [
    { value: "all", label: m.materials.filterAll },
    { value: "ready", label: m.materials.status.ready },
    { value: "processing", label: m.materials.status.processing },
    { value: "uploaded", label: m.materials.status.uploaded },
    { value: "failed", label: m.materials.status.failed },
  ];
  const counts = materials.reduce<Record<string, number>>((acc, item) => {
    acc[item.status] = (acc[item.status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="page-container">
      <PageHeader
        icon="book"
        title={m.materials.title}
        description={m.materials.subtitle}
        actions={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void loadMaterials()}
            loading={loading}
            icon={<Icon name="refresh" size={14} />}
          >
            {m.materials.refresh}
          </Button>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[0.92fr_1.08fr]">
        <Reveal y={12}>
          <section className="surface-card relative overflow-hidden p-5 sm:p-6">
            <div
              aria-hidden
              className="pointer-events-none absolute -end-16 -top-20 h-48 w-48 rounded-full bg-primary/15 blur-3xl"
            />
            <div className="relative flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-gradient-to-br from-primary to-iris text-white shadow-glow">
                <Icon name="upload" size={20} />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-text">{m.materials.uploadTitle}</h2>
                <p className="mt-1 text-xs leading-6 text-text-muted">{m.materials.uploadBody}</p>
              </div>
            </div>

            <form onSubmit={handleUpload} className="relative mt-5 flex flex-col gap-4">
              <input
                ref={fileRef}
                id="material-file"
                type="file"
                accept={ACCEPT}
                onChange={handleFileChange}
                disabled={uploading}
                className="sr-only"
              />
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!uploading) setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={cnMaterials(
                  "relative flex min-h-[132px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-all",
                  dragActive
                    ? "border-primary bg-primary-soft/70 scale-[1.01]"
                    : "border-border-strong/70 bg-surface-2/40 hover:border-primary/50 hover:bg-primary-soft/30",
                )}
              >
                <span className="grid h-11 w-11 place-items-center rounded-full border border-primary/20 bg-surface text-link shadow-sm">
                  <Icon name={dragActive ? "download" : "upload"} size={20} />
                </span>
                <p className="text-xs font-semibold text-text">
                  {dragActive ? m.materials.dropActive : m.materials.dropHint}
                </p>
                <label
                  htmlFor="material-file"
                  className={buttonClasses({
                    variant: "secondary",
                    size: "sm",
                    className: "mt-1 cursor-pointer",
                  })}
                >
                  {m.materials.chooseFile}
                </label>
                {selectedFile ? (
                  <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full border border-aqua/30 bg-aqua-soft px-3 py-1 text-[11px] font-semibold text-text">
                    <Icon name="file" size={13} className="shrink-0 text-aqua" />
                    <span className="truncate">
                      {selectedFile.name} · {formatBytes(selectedFile.size, locale)}
                    </span>
                  </span>
                ) : (
                  <span className="text-[11px] text-text-muted">{m.materials.noFile}</span>
                )}
              </div>

              <Input
                label={m.materials.titleLabel}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={m.materials.titlePlaceholder}
                maxLength={120}
                disabled={uploading}
              />

              {uploading && progressEnabled && uploadProgress ? (
                <div className="flex flex-col gap-1.5 rounded-[14px] border border-primary/20 bg-primary-soft/40 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                    <span id="upload-progress-label" className="font-semibold text-text">
                      {uploadSent ? m.materials.uploadSentProcessing : m.materials.uploadProgressLabel}
                    </span>
                    <span className="tabular-nums">{progressText}</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-labelledby="upload-progress-label"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    {...(percent !== null ? { "aria-valuenow": percent } : {})}
                    className="h-2.5 overflow-hidden rounded-full bg-surface-3"
                  >
                    <div
                      className={cnMaterials(
                        "h-full rounded-full transition-[width] duration-150",
                        uploadSent
                          ? "animate-pulse bg-gradient-to-r from-iris to-aqua"
                          : "bg-gradient-to-r from-primary to-iris",
                        percent === null && "w-1/3 animate-pulse",
                      )}
                      style={percent !== null ? { width: `${percent}%` } : undefined}
                    />
                  </div>
                  {uploadSent ? (
                    <p className="flex items-center gap-1.5 text-[11px] text-iris">
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-iris/40 border-t-iris" />
                      {m.materials.uploadSentProcessing}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {uploadError ? <Alert tone="error">{uploadError}</Alert> : null}

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  size="lg"
                  loading={uploading}
                  disabled={!selectedFile || !hydrated}
                  className="flex-1 sm:flex-none"
                >
                  {uploading ? m.materials.uploading : m.materials.upload}
                </Button>
                <span className="text-[11px] leading-5 text-text-muted">{m.materials.accepted}</span>
              </div>
            </form>
          </section>
        </Reveal>

        <Reveal y={12} delay={0.06} className="min-w-0">
          <div className="mb-3 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-text">
                {m.materials.listTitle}
                <Badge tone="primary">{formatNumber(materials.length, locale)}</Badge>
              </h2>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1">
                <Icon
                  name="search"
                  size={15}
                  className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-text-muted"
                />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={m.materials.searchPlaceholder}
                  aria-label={m.materials.searchPlaceholder}
                  className="h-10 w-full rounded-[12px] border border-border bg-surface ps-9 pe-3 text-xs text-text placeholder:text-text-muted/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div className="flex flex-nowrap gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                {filterOptions.map((option) => {
                  const active = statusFilter === option.value;
                  const count = option.value === "all" ? materials.length : (counts[option.value] ?? 0);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setStatusFilter(option.value)}
                      aria-pressed={active}
                      className={cnMaterials(
                        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors",
                        active
                          ? "border-primary/35 bg-primary-soft text-link"
                          : "border-border bg-surface text-text-muted hover:text-text",
                      )}
                    >
                      {option.label}
                      <span className="tabular text-[10px] opacity-70">
                        {formatNumber(count, locale)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            {loading ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {Array.from({ length: 4 }, (_, index) => (
                  <div key={index} className="surface-card p-4">
                    <SkeletonRows rows={2} />
                  </div>
                ))}
              </div>
            ) : loadError ? (
              <Alert
                tone="error"
                action={
                  <Button size="sm" variant="ghost" onClick={() => void loadMaterials()}>
                    {m.common.retry}
                  </Button>
                }
              >
                {loadError}
              </Alert>
            ) : materials.length === 0 ? (
              <EmptyState
                icon="book"
                title={m.materials.emptyTitle}
                description={m.materials.emptyBody}
                action={
                  <Button size="sm" onClick={() => fileRef.current?.click()}>
                    {m.materials.emptyCta}
                  </Button>
                }
              />
            ) : visibleMaterials.length === 0 ? (
              <EmptyState icon="search" title={m.materials.noResults} />
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {visibleMaterials.map((material) => {
                  const editing = editingId === material.id;
                  const highlighted = highlightId === material.id;
                  return (
                    <motion.li
                      key={material.id}
                      layout
                      className={cnMaterials(
                        "surface-card surface-card-hover relative overflow-hidden p-4",
                        editing && "sm:col-span-2 border-primary/40",
                        highlighted && "border-accent/60 ring-2 ring-accent/20",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className={cnMaterials(
                            "grid h-11 w-11 shrink-0 place-items-center rounded-[13px]",
                            material.status === "ready"
                              ? "bg-primary-soft text-link"
                              : material.status === "failed"
                                ? "bg-danger/10 text-danger"
                                : "bg-gold-soft text-accent",
                          )}
                        >
                          <Icon name={material.mime.includes("pdf") ? "file" : material.mime.startsWith("image/") ? "grid" : "book"} size={20} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-text">
                            {material.title || m.materials.noTitle}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-text-muted">
                            {formatBytes(material.sizeBytes, locale)} · {formatDate(material.createdAt, locale)}
                          </p>
                        </div>
                        <Badge tone={statusTone[material.status]}>{m.materials.status[material.status]}</Badge>
                      </div>

                      {material.status === "failed" && material.error ? (
                        <p className="mt-2 rounded-[10px] bg-danger/8 px-2.5 py-1.5 text-[11px] leading-5 text-danger">
                          {material.error}
                        </p>
                      ) : null}

                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3">
                        {editingId !== material.id && material.status === "ready" ? (
                          <Button
                            size="sm"
                            variant="soft"
                            onClick={() => void openEditor(material)}
                            aria-label={m.materials.editText}
                          >
                            <Icon name="edit" size={14} />
                            {m.materials.details}
                          </Button>
                        ) : null}
                        {material.status === "failed" || material.status === "uploaded" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleRetry(material)}
                            loading={retryingId === material.id}
                            aria-label={m.materials.retryProcessing}
                          >
                            <Icon name="refresh" size={14} />
                            {m.materials.retryProcessing}
                          </Button>
                        ) : null}
                        <span className="flex-1" />
                        {confirmId === material.id ? (
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="danger"
                              loading={deletingId === material.id}
                              onClick={() => void handleDelete(material.id)}
                            >
                              {m.materials.deleteYes}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                              {m.common.cancel}
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setConfirmId(material.id)}
                            aria-label={m.common.delete}
                            title={m.common.delete}
                          >
                            <Icon name="trash" size={14} />
                          </Button>
                        )}
                      </div>

                      {confirmId === material.id ? (
                        <p className="mt-1 text-[11px] text-text-muted">{m.materials.deleteConfirm}</p>
                      ) : null}

                      {editing ? (
                        <div className="mt-4 flex flex-col gap-3 border-t border-border/70 pt-4">
                          <p className="text-xs leading-6 text-text-muted">{m.materials.editTextHint}</p>
                          <Input
                            label={m.materials.titleLabel}
                            value={editTitle}
                            onChange={(event) => setEditTitle(event.target.value)}
                            maxLength={200}
                            disabled={editSaving || editLoading}
                          />
                          <div className="flex flex-col gap-1.5">
                            <label
                              htmlFor={`material-text-${material.id}`}
                              className="text-xs font-semibold text-text"
                            >
                              {m.materials.editText}
                            </label>
                            {editLoading ? (
                              <div className="rounded-xl border border-border bg-surface-2/60 p-3">
                                <SkeletonRows rows={4} />
                              </div>
                            ) : (
                              <textarea
                                id={`material-text-${material.id}`}
                                rows={9}
                                value={editText}
                                onChange={(event) => setEditText(event.target.value)}
                                disabled={editSaving || editLoading}
                                className="w-full rounded-xl border border-border bg-surface-2/50 px-3.5 py-2.5 text-sm leading-7 transition-colors placeholder:text-text-muted/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
                              />
                            )}
                          </div>
                          {editError ? <Alert tone="error">{editError}</Alert> : null}
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              loading={editSaving}
                              disabled={editLoading || !editText.trim()}
                              onClick={() => void saveEditor(material)}
                            >
                              {m.materials.saveText}
                            </Button>
                            <Button size="sm" variant="ghost" disabled={editSaving} onClick={closeEditor}>
                              {m.common.cancel}
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </motion.li>
                  );
                })}
              </ul>
            )}
          </div>
        </Reveal>
      </div>
    </div>
  );
}

function cnMaterials(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}
