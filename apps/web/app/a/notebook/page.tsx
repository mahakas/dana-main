"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { apiFetch, apiFetchBlob } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDateTime, formatNumber } from "@/lib/format";
import { fill } from "@/lib/i18n";
import { useLocale, useMessages } from "@/lib/locale-context";
import type {
  NotebookFolder,
  NotebookNote,
  NotebookNoteDetail,
  NotebookNotePage,
  NotebookTag,
} from "@/lib/types";

/** برچسب‌ها با ویرگول فارسی یا لاتین جدا می‌شوند؛ تکرارها یکتا می‌شوند. */
function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[،,]/)) {
    const tag = part.trim();
    if (!tag) continue;
    const key = tag.toLocaleLowerCase("fa");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

interface DraftState {
  id: string | null;
  title: string;
  body: string;
  tags: string;
  folderId: string | null;
}

const EMPTY_DRAFT: DraftState = { id: null, title: "", body: "", tags: "", folderId: null };

export default function NotebookPage() {
  const m = useMessages();
  const locale = useLocale();

  const [folders, setFolders] = useState<NotebookFolder[]>([]);
  const [notes, setNotes] = useState<NotebookNote[]>([]);
  const [tags, setTags] = useState<NotebookTag[]>([]);
  const [detail, setDetail] = useState<NotebookNoteDetail | null>(null);

  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  const [draft, setDraft] = useState<DraftState>(EMPTY_DRAFT);
  const [newFolderName, setNewFolderName] = useState("");
  const [attachmentLabel, setAttachmentLabel] = useState("");
  const [attachmentText, setAttachmentText] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);

  const loadNotes = useCallback(async () => {
    const params = new URLSearchParams({ limit: "50" });
    if (activeFolder) params.set("folderId", activeFolder);
    if (activeTag) params.set("tag", activeTag);
    if (pinnedOnly) params.set("pinnedOnly", "true");
    if (appliedSearch) params.set("q", appliedSearch);
    const page = await apiFetch<NotebookNotePage>(`/notebook/notes?${params.toString()}`);
    setNotes(page.items);
  }, [activeFolder, activeTag, pinnedOnly, appliedSearch]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [folderList, tagList] = await Promise.all([
        apiFetch<NotebookFolder[]>("/notebook/folders"),
        apiFetch<NotebookTag[]>("/notebook/tags"),
      ]);
      setFolders(folderList);
      setTags(tagList);
      await loadNotes();
    } catch (loadError) {
      setError(errorMessage(loadError, m.notebook.errorLoad));
    } finally {
      setLoading(false);
    }
  }, [loadNotes, m.notebook.errorLoad]);

  useEffect(() => {
    void loadAll();
    // فقط در mount؛ فیلترها با هندلر خودشان بارگذاری می‌کنند.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (loading) return;
    void loadNotes().catch((loadError: unknown) => {
      setError(errorMessage(loadError, m.notebook.errorLoad));
    });
    // بارگذاری مجدد با تغییر فیلترها
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFolder, activeTag, pinnedOnly, appliedSearch]);

  const folderName = useMemo(() => {
    const map = new Map(folders.map((folder) => [folder.id, folder.name]));
    return (id: string | null) => (id ? (map.get(id) ?? null) : null);
  }, [folders]);

  async function openNote(id: string) {
    setError(null);
    try {
      const note = await apiFetch<NotebookNoteDetail>(`/notebook/notes/${id}`);
      setDetail(note);
      setDraft({
        id: note.id,
        title: note.title,
        body: note.body,
        tags: note.tags.join("، "),
        folderId: note.folderId,
      });
    } catch (loadError) {
      setError(errorMessage(loadError, m.notebook.errorLoad));
    }
  }

  function startNew() {
    setDetail(null);
    setAttachmentLabel("");
    setAttachmentText("");
    setDraft({ ...EMPTY_DRAFT, folderId: activeFolder });
  }

  async function saveNote() {
    setError(null);
    setNotice(null);
    if (!draft.title.trim() && !draft.body.trim()) {
      setError(m.notebook.titleRequired);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: draft.title.trim(),
        body: draft.body,
        tags: parseTags(draft.tags),
        folderId: draft.folderId,
      };
      const saved = draft.id
        ? await apiFetch<NotebookNote>(`/notebook/notes/${draft.id}`, { method: "PATCH", body: payload })
        : await apiFetch<NotebookNote>("/notebook/notes", { method: "POST", body: payload });
      setDraft((previous) => ({ ...previous, id: saved.id, title: saved.title, tags: saved.tags.join("، ") }));
      setNotice(m.notebook.saved);
      setDisabled(false);
      await Promise.all([loadNotes(), apiFetch<NotebookTag[]>("/notebook/tags").then(setTags)]);
      await openNote(saved.id);
    } catch (saveError) {
      const message = errorMessage(saveError, m.notebook.errorSave);
      if (message.includes("غیرفعال")) setDisabled(true);
      setError(message);
    } finally {
      setSaving(false);
    }
  }

  async function removeNote() {
    if (!draft.id) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/notebook/notes/${draft.id}`, { method: "DELETE" });
      setNotice(m.notebook.deleted);
      setDetail(null);
      setDraft({ ...EMPTY_DRAFT, folderId: activeFolder });
      await loadNotes();
    } catch (deleteError) {
      setError(errorMessage(deleteError, m.notebook.errorDelete));
    } finally {
      setBusy(false);
    }
  }

  async function togglePin(note: NotebookNote) {
    setError(null);
    try {
      await apiFetch(`/notebook/notes/${note.id}`, {
        method: "PATCH",
        body: { isPinned: !note.isPinned },
      });
      await loadNotes();
    } catch (pinError) {
      setError(errorMessage(pinError, m.notebook.errorSave));
    }
  }

  async function createFolder() {
    const name = newFolderName.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    try {
      const folder = await apiFetch<NotebookFolder>("/notebook/folders", {
        method: "POST",
        body: { name, parentId: activeFolder },
      });
      setNewFolderName("");
      setFolders((previous) => [...previous, folder]);
      setActiveFolder(folder.id);
    } catch (folderError) {
      setError(errorMessage(folderError, m.notebook.errorFolder));
    } finally {
      setBusy(false);
    }
  }

  async function deleteFolder(id: string) {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/notebook/folders/${id}`, { method: "DELETE" });
      setFolders((previous) => previous.filter((folder) => folder.id !== id));
      if (activeFolder === id) setActiveFolder(null);
      await loadNotes();
    } catch (folderError) {
      setError(errorMessage(folderError, m.notebook.errorFolder));
    } finally {
      setBusy(false);
    }
  }

  async function addAttachment(kind: "text" | "url") {
    if (!draft.id) return;
    if (!attachmentLabel.trim() || !attachmentText.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/notebook/notes/${draft.id}/attachments`, {
        method: "POST",
        body: { kind, label: attachmentLabel.trim(), content: attachmentText.trim() },
      });
      setAttachmentLabel("");
      setAttachmentText("");
      await openNote(draft.id);
    } catch (attachError) {
      setError(errorMessage(attachError, m.notebook.errorSave));
    } finally {
      setBusy(false);
    }
  }

  async function removeAttachment(id: string) {
    if (!draft.id) return;
    setBusy(true);
    try {
      await apiFetch(`/notebook/attachments/${id}`, { method: "DELETE" });
      await openNote(draft.id);
    } catch (attachError) {
      setError(errorMessage(attachError, m.notebook.errorDelete));
    } finally {
      setBusy(false);
    }
  }

  async function exportNotes() {
    setBusy(true);
    setError(null);
    try {
      const blob = await apiFetchBlob("/notebook/export");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "dana-notebook.md";
      link.click();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(errorMessage(exportError, m.notebook.errorExport));
    } finally {
      setBusy(false);
    }
  }

  const readOnly = disabled;

  return (
    <div className="page-container">
      <PageHeader icon="bookmark" title={m.notebook.title} description={m.notebook.subtitle} />

      <div className="mb-4 flex items-start gap-2.5 rounded-[14px] border border-aqua/25 bg-aqua-soft/40 p-3.5 text-xs leading-6 text-text-muted">
        <Icon name="lock" size={15} className="mt-0.5 shrink-0 text-aqua" />
        <span>{m.notebook.privateNotice}</span>
      </div>

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            key="error"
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
            key="notice"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="success">{notice}</Alert>
          </motion.div>
        ) : null}
        {disabled ? (
          <motion.div key="disabled" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mb-4">
            <Alert tone="warning">{m.notebook.disabledHint}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="grid items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <Reveal y={10}>
          <aside className="surface-card p-4">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-text">
              <Icon name="grid" size={15} className="text-link" />
              {m.notebook.folders}
            </h2>
            <nav className="mt-3 flex flex-col gap-1" aria-label={m.notebook.folders}>
              <button
                type="button"
                onClick={() => {
                  setActiveFolder(null);
                  setActiveTag(null);
                }}
                className={cn(
                  "flex items-center justify-between rounded-[10px] px-3 py-2 text-start text-sm transition-colors",
                  activeFolder === null && !activeTag
                    ? "bg-primary-soft font-bold text-link"
                    : "text-text-muted hover:bg-surface-2",
                )}
              >
                {m.notebook.allNotes}
                <span className="tabular text-[11px]">{formatNumber(notes.length, locale)}</span>
              </button>
              {folders.map((folder) => (
                <div key={folder.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFolder(folder.id);
                      setActiveTag(null);
                    }}
                    className={cn(
                      "flex-1 rounded-[10px] px-3 py-2 text-start text-sm transition-colors",
                      activeFolder === folder.id
                        ? "bg-primary-soft font-bold text-link"
                        : "text-text-muted hover:bg-surface-2",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ background: folder.color ?? "var(--border-strong, #64748b)" }}
                      />
                      <span className="truncate">{folder.name}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteFolder(folder.id)}
                    aria-label={`${m.notebook.deleteFolder}: ${folder.name}`}
                    className="rounded-md p-1 text-text-muted opacity-0 transition-opacity hover:text-danger focus:opacity-100 group-hover:opacity-100"
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              ))}
            </nav>
            <p className="mt-2 text-[11px] leading-5 text-text-muted">{m.notebook.deleteFolderHint}</p>
            <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
              <Input
                label={m.notebook.newFolder}
                value={newFolderName}
                onChange={(event) => setNewFolderName(event.target.value)}
                placeholder={m.notebook.folderName}
                maxLength={120}
                disabled={readOnly}
              />
              <Button
                size="sm"
                variant="soft"
                loading={busy}
                disabled={readOnly || !newFolderName.trim()}
                onClick={() => void createFolder()}
              >
                {m.notebook.newFolder}
              </Button>
            </div>

            {tags.length > 0 ? (
              <div className="mt-4 border-t border-border pt-3">
                <h3 className="text-xs font-bold text-text">{m.notebook.tags}</h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {tags.map((item) => (
                    <button
                      key={item.tag}
                      type="button"
                      onClick={() => setActiveTag(activeTag === item.tag ? null : item.tag)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                        activeTag === item.tag
                          ? "border-primary bg-primary-soft font-bold text-link"
                          : "border-border text-text-muted hover:border-border-strong",
                      )}
                    >
                      {item.tag} · {formatNumber(item.count, locale)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="mt-4 border-t border-border pt-3">
              <Button size="sm" variant="ghost" fullWidth loading={busy} onClick={() => void exportNotes()}>
                <Icon name="download" size={14} />
                {m.notebook.export}
              </Button>
            </div>
          </aside>
        </Reveal>

        <div className="flex flex-col gap-5">
          <Reveal y={10}>
            <section className="surface-card p-4 sm:p-5">
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  setAppliedSearch(search.trim());
                }}
              >
                <div className="min-w-[200px] flex-1">
                  <Input
                    label={m.notebook.search}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={m.notebook.searchPlaceholder}
                    type="search"
                  />
                </div>
                <Button type="submit" size="md" variant="soft">
                  {m.notebook.search}
                </Button>
                <label className="flex items-center gap-2 pb-2 text-xs font-semibold text-text-muted">
                  <input
                    type="checkbox"
                    checked={pinnedOnly}
                    onChange={(event) => setPinnedOnly(event.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  {m.notebook.pinnedOnly}
                </label>
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  onClick={startNew}
                  disabled={readOnly}
                  title={readOnly ? m.notebook.disabledHint : m.notebook.newNote}
                >
                  <Icon name="plus" size={15} />
                  {m.notebook.newNote}
                </Button>
              </form>

              <div className="mt-4">
                {loading ? (
                  <SkeletonRows rows={4} />
                ) : notes.length === 0 ? (
                  <EmptyState
                    icon="bookmark"
                    title={appliedSearch ? m.notebook.noResults : m.notebook.empty}
                    description={m.notebook.emptyBody}
                  />
                ) : (
                  <ul className="divide-y divide-border">
                    {notes.map((note) => (
                      <li key={note.id}>
                        <div className="flex items-start gap-2 py-3">
                          <button
                            type="button"
                            onClick={() => void openNote(note.id)}
                            className="min-w-0 flex-1 text-start"
                          >
                            <p className="truncate text-sm font-extrabold text-text">
                              {note.title || m.notebook.titleLabel}
                            </p>
                            <p className="mt-1 line-clamp-2 text-xs leading-6 text-text-muted">
                              {note.body.slice(0, 200) || m.notebook.emptyBody}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {note.isPinned ? <Badge tone="iris">{m.notebook.pinned}</Badge> : null}
                              {note.folderId ? (
                                <Badge tone="neutral">{folderName(note.folderId) ?? m.notebook.noFolder}</Badge>
                              ) : null}
                              {note.tags.map((tag) => (
                                <Badge key={tag} tone="neutral">
                                  {tag}
                                </Badge>
                              ))}
                              <span className="text-[11px] text-text-muted">
                                {fill(m.notebook.updatedAt, { date: formatDateTime(note.updatedAt, locale) })}
                              </span>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void togglePin(note)}
                            aria-label={note.isPinned ? m.notebook.unpin : m.notebook.pin}
                            className={cn(
                              "rounded-md p-1.5 transition-colors",
                              note.isPinned ? "text-iris" : "text-text-muted hover:text-text",
                            )}
                          >
                            <Icon name="pin" size={15} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </Reveal>

          <Reveal y={10} delay={0.05}>
            <section className="surface-card p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-text">
                  {draft.id ? m.notebook.edit : m.notebook.newNote}
                </h2>
                {draft.id ? (
                  <Button size="sm" variant="danger" loading={busy} onClick={() => void removeNote()}>
                    <Icon name="trash" size={14} />
                    {m.notebook.delete}
                  </Button>
                ) : null}
              </div>

              <div className="mt-4 flex flex-col gap-3">
                <Input
                  label={m.notebook.titleLabel}
                  value={draft.title}
                  onChange={(event) => setDraft((previous) => ({ ...previous, title: event.target.value }))}
                  maxLength={300}
                  disabled={readOnly}
                />
                <Textarea
                  label={m.notebook.bodyLabel}
                  value={draft.body}
                  onChange={(event) => setDraft((previous) => ({ ...previous, body: event.target.value }))}
                  rows={8}
                  disabled={readOnly}
                />
                <Input
                  label={m.notebook.tagsLabel}
                  value={draft.tags}
                  onChange={(event) => setDraft((previous) => ({ ...previous, tags: event.target.value }))}
                  disabled={readOnly}
                />
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-text">
                  {m.notebook.folders}
                  <select
                    value={draft.folderId ?? ""}
                    onChange={(event) =>
                      setDraft((previous) => ({ ...previous, folderId: event.target.value || null }))
                    }
                    disabled={readOnly}
                    className="h-11 w-full rounded-[12px] border border-border bg-surface-2/45 px-3 text-sm text-text focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/12"
                  >
                    <option value="">{m.notebook.noFolder}</option>
                    {folders.map((folder) => (
                      <option key={folder.id} value={folder.id}>
                        {folder.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button loading={saving} disabled={readOnly} onClick={() => void saveNote()}>
                    {saving ? m.notebook.saving : m.notebook.save}
                  </Button>
                  <Button variant="ghost" onClick={startNew}>
                    {m.notebook.cancel}
                  </Button>
                </div>
              </div>

              {detail ? (
                <div className="mt-6 border-t border-border pt-4">
                  <h3 className="text-sm font-extrabold text-text">{m.notebook.attachments}</h3>
                  {detail.attachments.length === 0 ? (
                    <p className="mt-1 text-xs text-text-muted">{m.notebook.addAttachment}</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {detail.attachments.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-start justify-between gap-2 rounded-[10px] border border-border p-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-text">{item.label}</p>
                            <p className="mt-0.5 line-clamp-2 break-words text-[11px] text-text-muted">
                              {item.content}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void removeAttachment(item.id)}
                            aria-label={`${m.notebook.removeAttachment}: ${item.label}`}
                            className="rounded-md p-1 text-text-muted hover:text-danger"
                          >
                            <Icon name="trash" size={13} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <Input
                      label={m.notebook.attachmentLabel}
                      value={attachmentLabel}
                      onChange={(event) => setAttachmentLabel(event.target.value)}
                      maxLength={200}
                      disabled={readOnly}
                    />
                    <Input
                      label={m.notebook.attachmentText}
                      value={attachmentText}
                      onChange={(event) => setAttachmentText(event.target.value)}
                      disabled={readOnly}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="soft"
                      loading={busy}
                      disabled={readOnly || !attachmentLabel.trim() || !attachmentText.trim()}
                      onClick={() => void addAttachment("text")}
                    >
                      {m.notebook.attachmentKindText}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busy}
                      disabled={readOnly || !attachmentLabel.trim() || !attachmentText.trim()}
                      onClick={() => void addAttachment("url")}
                    >
                      {m.notebook.attachmentKindUrl}
                    </Button>
                  </div>

                  {detail.revisions.length > 0 ? (
                    <div className="mt-4">
                      <h4 className="text-xs font-bold text-text">{m.notebook.revisions}</h4>
                      <p className="mt-0.5 text-[11px] text-text-muted">{m.notebook.revisionHint}</p>
                      <ol className="mt-2 space-y-1">
                        {detail.revisions.slice(0, 5).map((revision) => (
                          <li key={revision.version} className="text-[11px] text-text-muted">
                            <span className="tabular font-bold text-text">v{revision.version}</span>{" "}
                            {formatDateTime(revision.createdAt, locale)} ·{" "}
                            {revision.title || m.notebook.titleLabel}
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
          </Reveal>
        </div>
      </div>

      <p className="mt-6 text-center text-[11px] text-text-muted">
        <a href="/a/materials" className={buttonClasses({ variant: "ghost", size: "sm" })}>
          {m.nav.materials}
        </a>
      </p>
    </div>
  );
}
