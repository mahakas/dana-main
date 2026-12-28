"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/format";
import { useMessages } from "@/lib/locale-context";
import type { DiagnosticCreateResponse, Material, Paged } from "@/lib/types";

/** ارزیابی تشخیصی کوتاه: انتخاب مواد، ساخت کوییز ۱۰ سؤالی و رفتن به مسیر کوییز. */
export default function DiagnosticPage() {
  const m = useMessages();
  const router = useRouter();
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [examDate, setExamDate] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        const page = await apiFetch<Paged<Material>>("/materials?limit=50");
        if (!cancelled) setMaterials(page.items.filter((item) => item.status === "ready"));
      } catch (loadFailure) {
        if (!cancelled) setLoadError(errorMessage(loadFailure, m.diagnostic.errorLoad));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [m.diagnostic.errorLoad]);

  function toggleMaterial(id: string) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  async function start() {
    setError(null);
    if (selectedIds.length === 0) {
      setError(m.diagnostic.selectAtLeastOne);
      return;
    }
    setCreating(true);
    try {
      const created = await apiFetch<DiagnosticCreateResponse>("/diagnostics", {
        method: "POST",
        body: { materialIds: selectedIds, ...(examDate ? { examDate } : {}) },
      });
      router.push(`/a/quiz?quizId=${created.quizId}&diagnosticId=${created.id}`);
    } catch (createError) {
      setError(errorMessage(createError, m.diagnostic.errorCreate));
      setCreating(false);
    }
  }

  return (
    <div className="page-container">
      <PageHeader icon="target" title={m.diagnostic.title} description={m.diagnostic.subtitle} />

      <div className="mx-auto max-w-3xl">
        {error ? (
          <Alert tone="error" className="mb-4">
            {error}
          </Alert>
        ) : null}

        <section className="surface-card p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-primary-soft text-link">
              <Icon name="target" size={19} />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-text">{m.diagnostic.setupTitle}</h2>
              <p className="mt-1 text-xs leading-6 text-text-muted">{m.diagnostic.materialsLabel}</p>
            </div>
          </div>

          {loading ? (
            <div className="mt-5">
              <SkeletonRows rows={4} />
            </div>
          ) : loadError ? (
            <Alert tone="error" className="mt-4">
              {loadError}
            </Alert>
          ) : materials.length === 0 ? (
            <EmptyState
              icon="book"
              className="mt-4"
              title={m.diagnostic.noMaterials}
              description={m.diagnostic.noMaterialsBody}
              action={
                <Link href="/a/materials" className={buttonClasses({ size: "sm" })}>
                  {m.diagnostic.goMaterials}
                </Link>
              }
            />
          ) : (
            <>
              <ul className="mt-4 flex max-h-[320px] flex-col gap-2 overflow-y-auto pe-1">
                {materials.map((material) => {
                  const selected = selectedIds.includes(material.id);
                  return (
                    <li key={material.id}>
                      <label
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded-[13px] border px-3.5 py-3 text-xs transition-all",
                          selected
                            ? "border-primary/45 bg-primary-soft/70 text-text"
                            : "border-border bg-surface-2/40 text-text-muted hover:border-primary/30 hover:text-text",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleMaterial(material.id)}
                          className="h-4 w-4 shrink-0 accent-primary"
                        />
                        <Icon name="file" size={15} className={cn("shrink-0", selected ? "text-link" : "text-text-muted")} />
                        <span className="min-w-0 flex-1 truncate font-semibold">
                          {material.title || m.materials.noTitle}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-text-muted">
                  {m.diagnostic.examDateLabel}
                  <input
                    type="date"
                    value={examDate}
                    onChange={(event) => setExamDate(event.target.value)}
                    className="h-12 rounded-[14px] border border-border bg-surface-2/50 px-4 text-sm text-text focus:border-primary focus:bg-surface focus:outline-none focus:ring-4 focus:ring-primary/10"
                  />
                </label>
                <Button size="lg" loading={creating} disabled={selectedIds.length === 0} onClick={() => void start()}>
                  {creating ? m.diagnostic.starting : m.diagnostic.start}
                </Button>
              </div>
            </>
          )}

          <p className="mt-4 rounded-[12px] border border-border bg-surface-2/50 p-3 text-xs leading-6 text-text-muted">
            <Icon name="info" size={13} className="me-1 inline text-iris" />
            {m.diagnostic.tip}
          </p>
        </section>
      </div>
    </div>
  );
}
