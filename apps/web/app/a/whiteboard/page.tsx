"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Reveal } from "@/components/motion/Reveal";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { apiFetch, apiFetchBlob } from "@/lib/api";
import { cn } from "@/lib/cn";
import { errorMessage, formatDate, formatNumber } from "@/lib/format";
import { useLocale, useMessages } from "@/lib/locale-context";
import type { WhiteboardRecord, WhiteboardScene, WhiteboardStroke } from "@/lib/types";

/**
 * تخته سفید (فاز ۶، سند ۰۱ §۳.۳): بوم نقاشی با قلم/پاک‌کن/متن روی بوم ثابت
 * ۱۲۰۰×۷۰۰. صحنه (ضربه‌ها با زمان شروع هر ضربه) و تصویر PNG از بوم ذخیره
 * می‌شوند؛ بازپخش همان صحنه را با زمان‌بندی ضربه‌ها از اول می‌کشد.
 */

const BOARD_WIDTH = 1200;
const BOARD_HEIGHT = 700;
const COLORS = ["#111827", "#dc2626", "#2563eb", "#16a34a", "#f59e0b", "#7c3aed"];
const EMPTY_SCENE: WhiteboardScene = { version: 1, width: BOARD_WIDTH, height: BOARD_HEIGHT, strokes: [], texts: [] };
const MS_PER_POINT = 18;

function strokeStyle(stroke: WhiteboardStroke): string {
  return stroke.tool === "eraser" ? "#ffffff" : (stroke.color ?? "#111827");
}

function strokeWidth(stroke: WhiteboardStroke): number {
  return stroke.tool === "eraser" ? stroke.width * 3 : stroke.width;
}

function drawStrokePoints(
  ctx: CanvasRenderingContext2D,
  stroke: WhiteboardStroke,
  pointCount: number,
): void {
  const points = stroke.points.slice(0, Math.max(1, pointCount));
  ctx.strokeStyle = strokeStyle(stroke);
  ctx.fillStyle = strokeStyle(stroke);
  ctx.lineWidth = strokeWidth(stroke);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (points.length === 1) {
    const [x, y] = points[0]!;
    ctx.beginPath();
    ctx.arc(x, y, strokeWidth(stroke) / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  points.forEach(([x, y], index) => {
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  scene: WhiteboardScene,
  options: { uptoMs?: number; showTexts?: boolean } = {},
): void {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);
  for (const stroke of scene.strokes) {
    if (options.uptoMs !== undefined) {
      const elapsed = options.uptoMs - stroke.startMs;
      if (elapsed < 0) continue;
      const count = Math.min(stroke.points.length, Math.max(1, Math.floor(elapsed / MS_PER_POINT) + 1));
      drawStrokePoints(ctx, stroke, count);
    } else {
      drawStrokePoints(ctx, stroke, stroke.points.length);
    }
  }
  if (options.showTexts ?? options.uptoMs === undefined) {
    for (const text of scene.texts) {
      ctx.fillStyle = text.color ?? "#111827";
      ctx.font = `600 ${text.size ?? 24}px system-ui, sans-serif`;
      ctx.fillText(text.text, text.x, text.y);
    }
  }
}

function replayTotalMs(scene: WhiteboardScene): number {
  let total = 0;
  for (const stroke of scene.strokes) {
    total = Math.max(total, stroke.startMs + stroke.points.length * MS_PER_POINT);
  }
  return total;
}

export default function WhiteboardPage() {
  const m = useMessages();
  const locale = useLocale();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sessionStartRef = useRef<number>(Date.now());
  const drawingRef = useRef<WhiteboardStroke | null>(null);
  const replayFrameRef = useRef<number | null>(null);

  const [boards, setBoards] = useState<WhiteboardRecord[]>([]);
  const [loadingBoards, setLoadingBoards] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hasPng, setHasPng] = useState(false);
  const [title, setTitle] = useState("");
  const [scene, setScene] = useState<WhiteboardScene>(EMPTY_SCENE);
  const [tool, setTool] = useState<"pen" | "eraser" | "text">("pen");
  const [color, setColor] = useState(COLORS[0]!);
  const [penWidth, setPenWidth] = useState(4);
  const [textDraft, setTextDraft] = useState("");
  const [pendingTextPoint, setPendingTextPoint] = useState<[number, number] | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const redraw = useCallback((next: WhiteboardScene) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== BOARD_WIDTH * dpr) {
      canvas.width = BOARD_WIDTH * dpr;
      canvas.height = BOARD_HEIGHT * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScene(ctx, next);
  }, []);

  const loadBoards = useCallback(async () => {
    try {
      setBoards(await apiFetch<WhiteboardRecord[]>("/whiteboards"));
      setError(null);
    } catch (loadError) {
      setError(errorMessage(loadError, m.whiteboard.errorLoad));
    } finally {
      setLoadingBoards(false);
    }
  }, [m.whiteboard.errorLoad]);

  useEffect(() => {
    void loadBoards();
    // یک‌بار در mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!replaying) redraw(scene);
  }, [scene, replaying, redraw]);

  useEffect(() => {
    return () => {
      if (replayFrameRef.current !== null) cancelAnimationFrame(replayFrameRef.current);
    };
  }, []);

  function stopReplay() {
    if (replayFrameRef.current !== null) {
      cancelAnimationFrame(replayFrameRef.current);
      replayFrameRef.current = null;
    }
    setReplaying(false);
  }

  function startReplay() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || scene.strokes.length === 0) return;
    const total = replayTotalMs(scene);
    const startedAt = performance.now();
    setReplaying(true);
    const frame = (now: number) => {
      const elapsed = now - startedAt;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (elapsed >= total) {
        drawScene(ctx, scene);
        replayFrameRef.current = null;
        setReplaying(false);
        return;
      }
      drawScene(ctx, scene, { uptoMs: elapsed, showTexts: false });
      replayFrameRef.current = requestAnimationFrame(frame);
    };
    replayFrameRef.current = requestAnimationFrame(frame);
  }

  function pointFromEvent(event: ReactPointerEvent<HTMLCanvasElement>): [number, number] {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * BOARD_WIDTH;
    const y = ((event.clientY - rect.top) / rect.height) * BOARD_HEIGHT;
    return [Math.round(x), Math.round(y)];
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (saving) return;
    stopReplay();
    const point = pointFromEvent(event);
    if (tool === "text") {
      setPendingTextPoint(point);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = {
      tool,
      color,
      width: penWidth,
      points: [point],
      startMs: Date.now() - sessionStartRef.current,
    };
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) drawStrokePoints(ctx, drawingRef.current, 1);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const stroke = drawingRef.current;
    if (!stroke) return;
    const point = pointFromEvent(event);
    const last = stroke.points[stroke.points.length - 1]!;
    if (Math.abs(point[0] - last[0]) < 2 && Math.abs(point[1] - last[1]) < 2) return;
    stroke.points.push(point);
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.strokeStyle = strokeStyle(stroke);
    ctx.lineWidth = strokeWidth(stroke);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(last[0], last[1]);
    ctx.lineTo(point[0], point[1]);
    ctx.stroke();
  }

  function handlePointerUp() {
    const stroke = drawingRef.current;
    drawingRef.current = null;
    if (!stroke) return;
    setScene((current) => ({ ...current, strokes: [...current.strokes, stroke] }));
    setSavedNote(null);
  }

  function undoLast() {
    stopReplay();
    setScene((current) => ({ ...current, strokes: current.strokes.slice(0, -1) }));
  }

  function clearBoard() {
    stopReplay();
    drawingRef.current = null;
    setScene({ ...EMPTY_SCENE });
    setPendingTextPoint(null);
    setTextDraft("");
  }

  function addText() {
    const text = textDraft.trim();
    if (!text || !pendingTextPoint) return;
    stopReplay();
    setScene((current) => ({
      ...current,
      texts: [...current.texts, { text, x: pendingTextPoint[0], y: pendingTextPoint[1], color, size: 24 }],
    }));
    setTextDraft("");
    setPendingTextPoint(null);
    setSavedNote(null);
  }

  function newBoard() {
    stopReplay();
    setActiveId(null);
    setHasPng(false);
    setTitle("");
    setScene({ ...EMPTY_SCENE });
    setPendingTextPoint(null);
    setTextDraft("");
    setSavedNote(null);
    setError(null);
    sessionStartRef.current = Date.now();
  }

  async function openBoard(id: string) {
    stopReplay();
    setError(null);
    try {
      const board = await apiFetch<WhiteboardRecord>(`/whiteboards/${id}`);
      setActiveId(board.id);
      setHasPng(board.hasPng);
      setTitle(board.title);
      setScene({
        version: 1,
        width: board.scene.width ?? BOARD_WIDTH,
        height: board.scene.height ?? BOARD_HEIGHT,
        strokes: board.scene.strokes ?? [],
        texts: board.scene.texts ?? [],
      });
      setSavedNote(null);
    } catch (openError) {
      setError(errorMessage(openError, m.whiteboard.errorLoad));
    }
  }

  async function saveBoard() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    stopReplay();
    redraw(scene);
    setSaving(true);
    setError(null);
    setSavedNote(null);
    try {
      const payload = {
        title: title.trim() ? title.trim() : undefined,
        scene,
        pngDataUrl: canvas.toDataURL("image/png"),
      };
      const saved = activeId
        ? await apiFetch<WhiteboardRecord>(`/whiteboards/${activeId}`, { method: "PUT", body: payload })
        : await apiFetch<WhiteboardRecord>("/whiteboards", { method: "POST", body: payload });
      setActiveId(saved.id);
      setHasPng(saved.hasPng);
      setTitle(saved.title);
      setBoards((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
      setSavedNote(m.whiteboard.saved);
    } catch (saveError) {
      setError(errorMessage(saveError, m.whiteboard.errorSave));
    } finally {
      setSaving(false);
    }
  }

  async function deleteBoard(id: string) {
    setError(null);
    try {
      await apiFetch<void>(`/whiteboards/${id}`, { method: "DELETE" });
      setBoards((current) => current.filter((item) => item.id !== id));
      setDeletingId(null);
      if (activeId === id) newBoard();
    } catch (deleteError) {
      setError(errorMessage(deleteError, m.whiteboard.errorDelete));
    }
  }

  async function downloadPng() {
    if (!activeId) return;
    setDownloading(true);
    setError(null);
    try {
      const blob = await apiFetchBlob(`/whiteboards/${activeId}/png`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${title.trim() || "whiteboard"}.png`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(errorMessage(downloadError, m.whiteboard.errorPng));
    } finally {
      setDownloading(false);
    }
  }

  const toolOptions: Array<{ value: "pen" | "eraser" | "text"; label: string; icon: IconName }> = [
    { value: "pen", label: m.whiteboard.pen, icon: "edit" },
    { value: "eraser", label: m.whiteboard.eraser, icon: "eraser" },
    { value: "text", label: m.whiteboard.textTool, icon: "type" },
  ];
  const activeBoard = boards.find((board) => board.id === activeId) ?? null;
  const isEmptyBoard = scene.strokes.length === 0 && scene.texts.length === 0;

  return (
    <div className="page-container">
      <PageHeader icon="board" title={m.whiteboard.title} description={m.whiteboard.subtitle} />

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
        {savedNote ? (
          <motion.div
            key="saved"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-4"
          >
            <Alert tone="success">{savedNote}</Alert>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Reveal y={12} className="min-w-0">
          <section className="surface-card relative overflow-hidden p-3 sm:p-5">
            <div
              aria-hidden
              className="pointer-events-none absolute -start-16 -top-24 h-56 w-56 rounded-full bg-primary/12 blur-3xl"
            />

            <div className="relative flex flex-col gap-3">
              <div
                role="toolbar"
                aria-label={m.whiteboard.toolsAria}
                className="flex flex-col gap-3 rounded-[16px] border border-border/80 bg-surface-2/60 p-2.5 sm:p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label={m.whiteboard.toolsAria}
                    className="flex items-center gap-1 rounded-full border border-border bg-surface p-1"
                  >
                    {toolOptions.map((option) => {
                      const active = tool === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setTool(option.value)}
                          className={cn(
                            "inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all active:scale-95 sm:h-9",
                            active
                              ? "bg-gradient-to-br from-primary to-iris text-white shadow-sm"
                              : "text-text-muted hover:bg-surface-2 hover:text-text",
                          )}
                        >
                          <Icon name={option.icon} size={15} />
                          {option.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mx-1 hidden h-7 w-px bg-border sm:block" aria-hidden />

                  <div className="flex items-center gap-1.5" role="group" aria-label={m.whiteboard.pen}>
                    {COLORS.map((item) => {
                      const selected = color === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          aria-label={item}
                          aria-pressed={selected}
                          onClick={() => setColor(item)}
                          className={cn(
                            "grid h-11 w-11 place-items-center rounded-full border-2 border-transparent transition-transform active:scale-90 sm:h-8 sm:w-8",
                            selected && "border-primary ring-2 ring-primary/25",
                          )}
                        >
                          <span
                            className="block h-5 w-5 rounded-full shadow-inner"
                            style={{ backgroundColor: item }}
                          />
                        </button>
                      );
                    })}
                  </div>

                  <div className="mx-1 hidden h-7 w-px bg-border sm:block" aria-hidden />

                  <div
                    role="group"
                    aria-label={m.whiteboard.pen}
                    className="flex items-center gap-1 rounded-full border border-border bg-surface p-1"
                  >
                    {[2, 4, 8].map((value) => {
                      const selected = penWidth === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={selected}
                          aria-label={`${m.whiteboard.pen} ${formatNumber(value, locale)}`}
                          onClick={() => setPenWidth(value)}
                          className={cn(
                            "grid h-11 w-11 place-items-center rounded-full transition-colors sm:h-9 sm:w-9",
                            selected ? "bg-primary-soft text-link" : "text-text-muted hover:bg-surface-2",
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "block rounded-full bg-current",
                              value === 2 ? "h-1.5 w-1.5" : value === 4 ? "h-2.5 w-2.5" : "h-4 w-4",
                            )}
                          />
                        </button>
                      );
                    })}
                  </div>

                  <span className="flex-1" />

                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={undoLast}
                      disabled={scene.strokes.length === 0 || replaying}
                      icon={<Icon name="rewind" size={14} />}
                      className="h-11 min-w-11 px-2.5 sm:h-9 sm:min-w-0 sm:px-3.5"
                    >
                      <span className="hidden sm:inline">{m.whiteboard.undo}</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={clearBoard}
                      disabled={isEmptyBoard || replaying}
                      icon={<Icon name="trash" size={14} />}
                      className="h-11 min-w-11 px-2.5 sm:h-9 sm:min-w-0 sm:px-3.5"
                    >
                      <span className="hidden sm:inline">{m.whiteboard.clear}</span>
                    </Button>
                    {replaying ? (
                      <Button variant="secondary" size="sm" onClick={stopReplay} icon={<Icon name="stop" size={14} />} className="h-11 px-2.5 sm:h-9 sm:px-3.5">
                        {m.whiteboard.stopReplay}
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={startReplay}
                        disabled={scene.strokes.length === 0}
                        icon={<Icon name="play" size={14} />}
                        className="h-11 px-2.5 sm:h-9 sm:px-3.5"
                      >
                        {m.whiteboard.replay}
                      </Button>
                    )}
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {tool === "text" ? (
                    <motion.div
                      key="text-tool"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="flex flex-col gap-2 border-t border-border/70 pt-3 sm:flex-row sm:items-end">
                        <Input
                          label={m.whiteboard.textTool}
                          value={textDraft}
                          onChange={(event) => setTextDraft(event.target.value)}
                          placeholder={m.whiteboard.textPlaceholder}
                          maxLength={200}
                          className="min-w-0 flex-1"
                        />
                        <Button
                          size="md"
                          onClick={addText}
                          disabled={!textDraft.trim() || !pendingTextPoint}
                          icon={<Icon name="plus" size={15} />}
                        >
                          {m.whiteboard.addText}
                        </Button>
                      </div>
                      <p className="mt-2 text-[11px] leading-5 text-text-muted">
                        {pendingTextPoint ? (
                          <span className="text-aqua">
                            {formatNumber(pendingTextPoint[0], locale)} × {formatNumber(pendingTextPoint[1], locale)}
                          </span>
                        ) : (
                          m.whiteboard.textHint
                        )}
                      </p>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>

              <div className="relative overflow-hidden rounded-[18px] border border-border-strong/60 bg-white shadow-[0_18px_50px_-24px_rgba(15,23,42,0.45)]">
                <canvas
                  ref={canvasRef}
                  width={BOARD_WIDTH}
                  height={BOARD_HEIGHT}
                  role="img"
                  aria-label={m.whiteboard.title}
                  className={cn(
                    "block h-auto w-full touch-none select-none bg-white",
                    tool === "text" ? "cursor-text" : tool === "eraser" ? "cursor-cell" : "cursor-crosshair",
                  )}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                />

                {isEmptyBoard && !replaying ? (
                  <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
                    <div className="flex max-w-xs flex-col items-center gap-2 rounded-[16px] border border-slate-200 bg-white/85 px-5 py-4 text-center text-slate-500 shadow-sm backdrop-blur-sm">
                      <span className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-500">
                        <Icon name="board" size={20} />
                      </span>
                      <p className="text-xs font-semibold leading-6 text-slate-600">{m.whiteboard.drawHint}</p>
                    </div>
                  </div>
                ) : null}

                {replaying ? (
                  <div className="pointer-events-none absolute start-3 top-3 inline-flex items-center gap-2 rounded-full bg-slate-900/80 px-3 py-1.5 text-[11px] font-bold text-white shadow-lg">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-aqua" />
                    {m.whiteboard.replaying}
                  </div>
                ) : null}

                {pendingTextPoint && tool === "text" ? (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-primary/20"
                    style={{
                      left: `${(pendingTextPoint[0] / BOARD_WIDTH) * 100}%`,
                      top: `${(pendingTextPoint[1] / BOARD_HEIGHT) * 100}%`,
                    }}
                  />
                ) : null}
              </div>

              <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
                <Input
                  label={m.whiteboard.titleLabel}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder={m.whiteboard.titlePlaceholder}
                  maxLength={200}
                  className="min-w-0 flex-1"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button loading={saving} onClick={() => void saveBoard()} icon={<Icon name="check" size={16} />}>
                    {saving ? m.whiteboard.saving : m.whiteboard.save}
                  </Button>
                  <Button variant="secondary" onClick={newBoard} icon={<Icon name="plus" size={15} />}>
                    {m.whiteboard.newBoard}
                  </Button>
                  {activeId && hasPng ? (
                    <Button
                      variant="ghost"
                      loading={downloading}
                      onClick={() => void downloadPng()}
                      icon={<Icon name="download" size={15} />}
                    >
                      {m.whiteboard.downloadPng}
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 pt-3 text-[11px] text-text-muted">
                <Badge tone="neutral">
                  {m.whiteboard.strokesCount.replace("{count}", formatNumber(scene.strokes.length, locale))}
                </Badge>
                {scene.texts.length > 0 ? (
                  <span className="tabular-nums">
                    {formatNumber(scene.texts.length, locale)} · {m.whiteboard.textTool}
                  </span>
                ) : null}
                {!savedNote && activeBoard ? <span>{m.whiteboard.unsavedHint}</span> : null}
              </div>
            </div>
          </section>
        </Reveal>

        <Reveal y={12} delay={0.06} className="min-w-0">
          <section className="surface-card relative p-4 sm:p-5 xl:sticky xl:top-24">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-text">
                <Icon name="layers" size={17} className="text-link" />
                {m.whiteboard.boardsTitle}
                <Badge tone="primary">{formatNumber(boards.length, locale)}</Badge>
              </h2>
              <button
                type="button"
                aria-label={m.common.retry}
                onClick={() => void loadBoards()}
                className="grid h-11 w-11 place-items-center rounded-full border border-border bg-surface text-text-muted transition-colors hover:border-primary/40 hover:text-text sm:h-8 sm:w-8"
              >
                <Icon name="refresh" size={14} />
              </button>
            </div>
            <p className="sr-only">{m.whiteboard.boardList}</p>

            {loadingBoards ? (
              <div className="mt-4 flex flex-col gap-2">
                {Array.from({ length: 3 }, (_, index) => (
                  <div key={index} className="h-16 animate-pulse rounded-[14px] bg-surface-2" />
                ))}
              </div>
            ) : boards.length === 0 ? (
              <div className="mt-4 rounded-[14px] border border-dashed border-border-strong/70 px-4 py-6 text-center">
                <span className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-surface-2 text-text-muted">
                  <Icon name="board" size={18} />
                </span>
                <p className="mt-2 text-xs leading-6 text-text-muted">{m.whiteboard.emptyBoards}</p>
              </div>
            ) : (
              <ul className="mt-4 flex max-h-[420px] flex-col gap-2 overflow-y-auto pe-1 xl:max-h-[calc(100dvh-280px)]">
                {boards.map((board) => {
                  const active = activeId === board.id;
                  return (
                    <li key={board.id}>
                      <div
                        className={cn(
                          "group flex items-start gap-2 rounded-[14px] border p-3 transition-all",
                          active
                            ? "border-primary/40 bg-primary-soft/60 shadow-sm"
                            : "border-border bg-surface-2/40 hover:border-primary/30",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => void openBoard(board.id)}
                          className="min-w-0 flex-1 text-start"
                        >
                          <span className="flex items-center gap-1.5">
                            <Icon
                              name="board"
                              size={14}
                              className={active ? "shrink-0 text-link" : "shrink-0 text-text-muted"}
                            />
                            <span className="truncate text-xs font-bold text-text">{board.title}</span>
                          </span>
                          <span className="mt-1 block text-[10px] text-text-muted">
                            {formatDate(board.updatedAt, locale)} ·{" "}
                            {m.whiteboard.strokesCount.replace(
                              "{count}",
                              formatNumber(board.scene.strokes?.length ?? 0, locale),
                            )}
                          </span>
                        </button>
                        {deletingId === board.id ? (
                          <div className="flex shrink-0 flex-col items-end gap-1.5">
                            <span className="text-[10px] font-semibold text-danger">{m.whiteboard.deleteConfirm}</span>
                            <span className="flex items-center gap-1">
                              <Button variant="danger" size="sm" onClick={() => void deleteBoard(board.id)}>
                                {m.whiteboard.yes}
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => setDeletingId(null)}>
                                {m.whiteboard.no}
                              </Button>
                            </span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={m.whiteboard.deleteBoard}
                            onClick={() => setDeletingId(board.id)}
                            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-text-muted transition-colors hover:bg-danger/10 hover:text-danger sm:h-8 sm:w-8"
                          >
                            <Icon name="trash" size={15} />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </Reveal>
      </div>
    </div>
  );
}
